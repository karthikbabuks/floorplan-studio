/**
 * bench.js — measures how fast THIS device draws a plan (bench.html).
 *
 * Every low-end figure behind the lighting and quality-level work was an
 * estimate taken from a desktop. This page replaces the estimate with the real
 * number: open it on the wall tablet or the phone that will show the
 * dashboard, press Start, and copy the results.
 *
 * It draws INVENTED houses only — the showcase demo house and the five-floor
 * test house — from `bench-houses.json` (tools/make-bench-houses.js), which
 * carries their registries too. It never calls the API and cannot read the
 * project in app/data, and its results hold device facts and timings only:
 * floors are numbered, never named, and no entity id is reported.
 *
 * What it measures, on each house:
 *
 *   build      PlanScene.build per floor, first and repeated, flat and blend,
 *              with the light as data, as the card asks for it
 *   paint      the plan as the card shows it — the SVG below the light, the
 *              light canvas, the SVG above: DOM creation, forced layout, two
 *              frames
 *   toggle     one lamp switched: rebuild (reusing the last scene, as the
 *              card does), patch, the light canvas redrawn, frames
 *   canvas     the night and the lamps' light (light-canvas.js) at 0.33, 0.5
 *              and 1.0 of CSS px (and at the device pixel ratio), checked
 *              against the SVG mask at 0.5
 *   panzoom    frame intervals while the plan is panned and zoomed the way the
 *              card does it (translate3d + scale on the stack)
 *
 * Nothing is sent anywhere. The results are shown on the page and copied to
 * the clipboard as JSON only when the Copy button is pressed.
 *
 * The file is UMD: the measuring helpers that need no DOM (device facts,
 * states, the night moment, build timings, the quality pick, the table) run
 * in Node too, which is how the suite checks them.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.FpsBench = api;
  if (typeof document !== 'undefined' && document.getElementById) {
    const go = () => { if (document.getElementById('benchApp')) api.mountPage(document); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = 2;
  const NS = 'http://www.w3.org/2000/svg';
  const now = () => performance.now();
  const r1 = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 10) / 10 : null);
  const r2 = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : null);

  /* ---------------------------------------------------------- statistics */

  function stats(list) {
    const xs = (list || []).filter((v) => typeof v === 'number' && isFinite(v)).sort((a, b) => a - b);
    if (!xs.length) return { n: 0, min: null, median: null, p95: null, max: null, mean: null };
    const at = (q) => xs[Math.min(xs.length - 1, Math.max(0, Math.ceil(q * xs.length) - 1))];
    const mid = xs.length >> 1;
    const median = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
    return {
      n: xs.length, min: r2(xs[0]), median: r2(median), p95: r2(at(0.95)),
      max: r2(xs[xs.length - 1]), mean: r2(xs.reduce((a, b) => a + b, 0) / xs.length),
    };
  }

  /* Run `fn` at least `min` times and at most `max`, stopping once `budgetMs`
   * has been spent. A slow device gets fewer samples rather than a longer
   * wait, which is what keeps the whole run under about a minute. */
  function repeat(fn, o) {
    o = Object.assign({ min: 3, max: 10, budgetMs: 800 }, o);
    const out = [];
    const start = now();
    while (out.length < o.max && (out.length < o.min || now() - start < o.budgetMs)) {
      const t = now(); fn(out.length); out.push(now() - t);
    }
    return out;
  }

  async function repeatAsync(fn, o) {
    o = Object.assign({ min: 3, max: 10, budgetMs: 800 }, o);
    const out = [];
    const start = now();
    while (out.length < o.max && (out.length < o.min || now() - start < o.budgetMs)) {
      out.push(await fn(out.length));
    }
    return out;
  }

  /* ---------------------------------------------------------- device facts */

  function deviceFacts(nav, win) {
    nav = nav || {}; win = win || {};
    const scr = win.screen || {};
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
    const uad = nav.userAgentData || null;
    const media = (q) => { try { return !!(win.matchMedia && win.matchMedia(q).matches); } catch (e) { return null; } };
    return {
      userAgent: nav.userAgent || null,
      platform: (uad && uad.platform) || nav.platform || null,
      mobile: uad && typeof uad.mobile === 'boolean' ? uad.mobile : null,
      hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      /* Chrome only, and capped at 8 by design; Safari and Firefox answer null. */
      deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
      devicePixelRatio: typeof win.devicePixelRatio === 'number' ? win.devicePixelRatio : null,
      screen: { width: scr.width || null, height: scr.height || null, availWidth: scr.availWidth || null, availHeight: scr.availHeight || null },
      viewport: { width: win.innerWidth || null, height: win.innerHeight || null },
      saveData: conn && typeof conn.saveData === 'boolean' ? conn.saveData : null,
      effectiveType: (conn && conn.effectiveType) || null,
      reducedMotion: media('(prefers-reduced-motion: reduce)'),
      touch: typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : null,
      secureContext: typeof win.isSecureContext === 'boolean' ? win.isSecureContext : null,
    };
  }

  /* ---------------------------------------------------------- the scene inputs */

  /* Every lamp on, at the same colour the showcase uses: the heaviest night a
   * floor can have (one cut per lamp), and the same on every run, so two runs
   * on one device and runs on two devices can be compared. */
  function lampStates(PS, floor) {
    const states = {};
    const lights = [];
    for (const it of PS.lightItems((floor && floor.items) || [])) {
      const id = it && it.entity;
      if (typeof id !== 'string' || id.split('.')[0] !== 'light' || states[id]) continue;
      states[id] = { state: 'on', attributes: { brightness: 220, rgb_color: [255, 200, 130] } };
      lights.push(id);
    }
    return { states, lights };
  }

  /* The darkest hour of the equinox at the house, so the night layer is at
   * full strength. `null` when the house has no sun to set (sun off, or no
   * location): such a plan has no night layer at all, and the night and canvas
   * parts are reported as not applicable rather than guessed. */
  function nightFor(Sun, project, floor) {
    const cfg = Sun.mergeConfig(project.sun, floor && floor.sun);
    if (!cfg || !cfg.enabled) return { when: null, states: {}, note: 'the sun is off for this house, so it has no night layer' };
    const day = Date.UTC(2026, 8, 21);
    if (cfg.source === 'entity') {
      const states = {};
      if (cfg.sunEntity) states[cfg.sunEntity] = { state: 'below_horizon', attributes: { elevation: -30, azimuth: 0 } };
      return { when: new Date(day), states, note: 'sun from an entity: drawn with it 30 degrees below the horizon' };
    }
    const loc = cfg.location || {};
    if (typeof loc.lat !== 'number' || typeof loc.lon !== 'number') return { when: null, states: {}, note: 'the house has no location, so it has no night layer' };
    let best = null;
    for (let m = 0; m < 24 * 60; m += 20) {
      const d = new Date(day + m * 60000);
      const e = Sun.position(loc.lat, loc.lon, d).elevation;
      if (!best || e < best.e) best = { d, e };
    }
    return { when: best.d, states: {}, note: `the darkest moment of the equinox at the house (${best.d.toISOString().slice(11, 16)}Z)` };
  }

  function floorWeight(f) { return ((f && f.rooms) || []).length * 3 + ((f && f.items) || []).length + ((f && f.openings) || []).length; }

  /* One project's inputs, ready to build: the floors, the heaviest one (the
   * floor the browser-only parts measure), states and the moment. */
  function prepare(PS, Sun, src) {
    const project = src.project;
    const floors = (project.floors || []).filter(Boolean);
    const main = floors.slice().sort((a, b) => floorWeight(b) - floorWeight(a))[0] || null;
    const lamps = lampStates(PS, { items: [].concat(...floors.map((f) => f.items || [])) });
    const onMain = new Set(lampStates(PS, main).lights);
    let night;
    if (src.when) night = { when: new Date(src.when), states: {}, note: `fixed at ${new Date(src.when).toISOString().slice(11, 16)}Z` };
    else night = nightFor(Sun, project, main);
    const states = Object.assign({}, lamps.states, night.states, src.states || {});
    return {
      label: src.label, project, floors, main, states, when: night.when, nightNote: night.note,
      /* The lamps on the measured floor that are on: the first is the one
       * the toggle switches. */
      lights: Object.keys(states).filter((k) => onMain.has(k) && states[k].state === 'on'),
      library: src.library, theme: src.theme, boundaries: src.boundaries, flooring: src.flooring,
      motion: src.motion !== false,
    };
  }

  function buildOpts(input, compositing, extra) {
    return Object.assign({
      states: input.states, boundaries: input.boundaries, flooring: input.flooring,
      when: input.when || undefined, motion: input.motion, compositing, light: 'data',
    }, extra || {});
  }

  function build(PS, input, floor, compositing, extra) {
    return PS.build(input.project, floor, input.library, input.theme, buildOpts(input, compositing, extra));
  }

  function countNodes(scene) {
    let n = 0;
    const walk = (list) => { for (const x of list || []) { n++; walk(x.children); } };
    for (const k of Object.keys(scene.layers || {})) walk(scene.layers[k]);
    return n;
  }

  /* PlanScene.build, first and repeated, per floor and per compositing mode. */
  function benchBuilds(PS, input, o) {
    o = Object.assign({ budgetMs: 700, max: 8 }, o);
    return input.floors.map((floor, i) => {
      const row = { floor: i + 1 };
      for (const mode of ['flat', 'blend']) {
        let scene;
        const t = now();
        scene = build(PS, input, floor, mode);
        const first = now() - t;
        const warm = repeat(() => { scene = build(PS, input, floor, mode); }, { min: 3, max: o.max, budgetMs: o.budgetMs });
        row[mode] = { firstMs: r2(first), warm: stats(warm) };
        if (mode === 'flat') {
          row.width = Math.round(scene.width); row.height = Math.round(scene.height);
          row.nodes = countNodes(scene); row.night = !!(scene.light && scene.light.night);
          row.lightKB = scene.light ? r1(JSON.stringify(scene.light).length / 1024) : null;
        }
      }
      return row;
    });
  }

  /* The same lamp, flipped. */
  function flipped(states, id) {
    const out = Object.assign({}, states);
    const on = out[id] && out[id].state === 'on';
    out[id] = on ? { state: 'off', attributes: {} } : { state: 'on', attributes: { brightness: 220, rgb_color: [255, 200, 130] } };
    return out;
  }

  /* ---------------------------------------------------------- the verdict */

  const TIERS = ['low', 'balanced', 'high'];
  const FRACTION = { low: 0.33, balanced: 0.5, high: 1 };

  /* The plan's auto pick (sun-lighting-plan.md, "Quality levels"): device
   * signals first, then first-render timing can step down. A device the
   * signals cannot place (no deviceMemory outside Chrome) may step up to high
   * when the timings are comfortably inside high's budget. */
  function recommend(R) {
    const f = R.facts || {};
    const reasons = [];
    let tier = 'balanced';
    let unplaced = false;
    if (f.saveData === true) { tier = 'low'; reasons.push('Save-Data is on'); }
    else if ((f.deviceMemory != null && f.deviceMemory <= 2) || (f.hardwareConcurrency != null && f.hardwareConcurrency <= 4)) {
      tier = 'low'; reasons.push(`a small device by its signals (${f.hardwareConcurrency ?? '?'} threads, ${f.deviceMemory ?? '?'} GB)`);
    } else if (f.hardwareConcurrency >= 8 && f.deviceMemory >= 8) {
      tier = 'high'; reasons.push(`a large device by its signals (${f.hardwareConcurrency} threads, ${f.deviceMemory} GB)`);
    } else {
      unplaced = f.deviceMemory == null;
      reasons.push(`signals place it in the middle (${f.hardwareConcurrency ?? '?'} threads, ${f.deviceMemory ?? 'unknown'} GB)`);
    }

    /* The worst project decides: a device has to draw the plan it is given. */
    const worst = (pick) => {
      let v = null;
      for (const p of R.projects || []) { const x = pick(p); if (typeof x === 'number' && isFinite(x) && (v == null || x > v)) v = x; }
      return v;
    };
    const mainBuild = (p) => { const row = (p.builds || []).find((b) => b.floor === p.mainFloor); return row && row.flat.warm.median; };
    /* Paint as WORK: DOM + layout, plus whatever the two frames took beyond
     * two refreshes of the display. Waiting for the screen is not cost, and
     * at 60 Hz it alone would be most of the 40 ms budget. */
    const refresh = (R.display && R.display.refreshMs) || 16.7;
    const paint = (p) => {
      const q = p.paint;
      if (!q || !q.warm || q.warm.median == null) return null;
      const work = (q.dom.median || 0) + (q.layout.median || 0);
      return work + Math.max(0, q.warm.median - work - 2 * refresh);
    };
    const light = (t) => (p) => { const c = p.canvas && p.canvas.find((x) => x.fraction === FRACTION[t]); return c && c.median; };
    const pan = (p) => p.panzoom && p.panzoom.frames && p.panzoom.frames.p95;

    const first = (t) => {
      const b = worst(mainBuild), pa = worst(paint), l = worst(light(t));
      return b == null || pa == null ? null : b + pa + (l || 0);
    };
    const step = (why) => { const i = TIERS.indexOf(tier); if (i > 0) { tier = TIERS[i - 1]; reasons.push(why); return true; } return false; };

    const fr = first(tier), lt = worst(light(tier));
    if (fr != null && fr > 40) step(`first render ${r1(fr)} ms at ${tier} is over 40 ms`);
    else if (lt != null && lt > 12) step(`the light pass at ${tier} takes ${r1(lt)} ms, over 12 ms`);
    const p95 = worst(pan);
    if (p95 != null && p95 > 33) step(`pan and zoom drop below 30 fps (p95 frame ${r1(p95)} ms)`);

    if (unplaced && tier === 'balanced') {
      const frHigh = first('high'), ltHigh = worst(light('high'));
      if (frHigh != null && frHigh < 20 && ltHigh != null && ltHigh < 8 && (p95 == null || p95 < 20)) {
        tier = 'high'; reasons.push(`timings fit high comfortably (first render ${r1(frHigh)} ms, light ${r1(ltHigh)} ms)`);
      }
    }
    const struggling = tier === 'low' && ((first('low') || 0) > 80 || (p95 || 0) > 50);
    return {
      tier, reasons,
      refreshMs: r1(refresh), firstRenderMs: r1(first(tier)), lightMs: r1(worst(light(tier))), panP95Ms: r1(p95),
      note: struggling ? 'Even low is over budget here: expect a slow dashboard.' : null,
    };
  }

  /* What the dashboard card itself would pick here (lib/quality.js, auto):
   * the device's signals, then the light canvases' paint at that level —
   * the one cost a level controls — against that level's light budget, one
   * level down if over. The bench's own verdict above also weighs the build,
   * the paint and pan and zoom; this is the card's rule, exactly. */
  function qualityLib() {
    if (typeof Quality !== 'undefined') return Quality;
    try { return typeof require === 'function' ? require('../../lib/quality.js') : null; } catch (e) { return null; }
  }
  function cardPick(R) {
    const Q = qualityLib();
    if (!Q) return null;
    const f = R.facts || {};
    const start = Q.resolve({ saveData: f.saveData, deviceMemory: f.deviceMemory, hardwareConcurrency: f.hardwareConcurrency,
      devicePixelRatio: f.devicePixelRatio }, 'auto');
    /* The light at this level's resolution: the measured row nearest it,
     * on the house where it is slowest. */
    const want = start.fraction;
    let lightMs = null;
    for (const p of R.projects || []) {
      const rows = (p.canvas || []).slice().sort((a, b) => Math.abs(a.fraction - want) - Math.abs(b.fraction - want));
      const x = rows[0] && rows[0].median;
      if (typeof x === 'number' && isFinite(x) && (lightMs == null || x > lightMs)) lightMs = x;
    }
    if (lightMs == null) return { tier: start.tier, why: start.why + '; no light timings to check it against' };
    const over = Q.judge([lightMs], start.tier);
    const down = over ? Q.stepDown(start.tier) : null;
    return { tier: down || start.tier, why: start.why + (over ? `; then ${over}, so ${down ? 'one level down' : 'it stays low'}` : ''),
      lightMs: r1(lightMs) };
  }

  /* ---------------------------------------------------------- the table */

  const ms = (v) => (v == null ? '—' : `${r1(v)} ms`);
  const st = (s) => (!s || s.median == null ? '—' : `${ms(s.median)} (min ${r1(s.min)}, n ${s.n})`);

  function rows(R) {
    const out = [];
    const f = R.facts || {};
    const add = (section, what, value, detail) => out.push({ section, what, value: value == null ? '—' : String(value), detail: detail || '' });
    add('Device', 'Browser', f.userAgent);
    add('Device', 'Threads / memory', `${f.hardwareConcurrency ?? '?'} threads, ${f.deviceMemory == null ? 'memory not reported' : f.deviceMemory + ' GB'}`);
    add('Device', 'Screen', `${f.screen && f.screen.width}×${f.screen && f.screen.height} at ${f.devicePixelRatio}×`, `viewport ${f.viewport && f.viewport.width}×${f.viewport && f.viewport.height}`);
    if (R.display) add('Device', 'Display refresh', ms(R.display.refreshMs), R.display.refreshMs ? `about ${Math.round(1000 / R.display.refreshMs)} Hz, from idle frames` : '');
    add('Device', 'Save-Data / reduced motion', `${f.saveData == null ? 'not reported' : f.saveData ? 'on' : 'off'} / ${f.reducedMotion ? 'on' : 'off'}`);
    for (const p of R.projects || []) {
      const S = p.label;
      if (p.error) { add(S, 'Error', p.error); continue; }
      add(S, 'Plan', `${p.floors} floor(s), ${p.lights} lamp(s) on`, p.nightNote);
      for (const b of p.builds || []) {
        const tag = `build, floor ${b.floor}${b.floor === p.mainFloor ? ' (measured)' : ''}`;
        add(S, tag + ', flat', st(b.flat.warm), `first ${ms(b.flat.firstMs)}; ${b.width}×${b.height}, ${b.nodes} nodes`);
        add(S, tag + ', blend', st(b.blend.warm), `first ${ms(b.blend.firstMs)}`);
      }
      if (p.paint) {
        add(S, 'Paint: DOM', st(p.paint.dom), `${p.paint.elements} elements; first ${ms(p.paint.first && p.paint.first.dom)}`);
        add(S, 'Paint: forced layout', st(p.paint.layout));
        add(S, 'Paint: to second frame', st(p.paint.warm), `first ${ms(p.paint.first && p.paint.first.total)}; includes waiting for the display`);
      }
      if (p.night && p.night.skipped) add(S, 'Night layer', 'none', p.night.skipped);
      if (p.toggle) {
        add(S, 'Lamp toggle: rebuild', st(p.toggle.rebuild), 'reusing the last scene, as the card does');
        add(S, 'Lamp toggle: patch', st(p.toggle.patch), 'the two SVG slices');
        add(S, 'Lamp toggle: light canvas', st(p.toggle.light), 'drawn in the same task as the patch');
        add(S, 'Lamp toggle: to second frame', st(p.toggle.frames), 'from the switch to the new light on screen');
      }
      for (const c of p.canvas || []) {
        add(S, `Canvas light ×${c.fraction}${c.dpr ? ' (dpr)' : ''}`, st(c), `${r2(c.px / 1e6)} MP; first ${ms(c.firstMs)}${c.vsSvg ? `; vs SVG mean ${c.vsSvg.meanAlpha}/255, max ${c.vsSvg.maxAlpha}` : ''}`);
      }
      if (p.canvasSkipped) add(S, 'Canvas light', 'not measured', p.canvasSkipped);
      if (p.panzoom) {
        const z = p.panzoom;
        add(S, 'Pan + zoom frames', `${r1(z.fps)} fps`, `median ${ms(z.frames.median)}, p95 ${ms(z.frames.p95)}, worst ${ms(z.frames.max)}; ${z.over20}% over 20 ms, ${z.over33}% over 33 ms`);
      }
    }
    return out;
  }

  /* ---------------------------------------------------------- browser only below */

  const raf = () => new Promise((res) => requestAnimationFrame(() => res(now())));
  const sleep = (t) => new Promise((res) => setTimeout(res, t));

  function el(tag, attrs, PS) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null) continue;
      if (PS && PS.STYLE_ONLY.has(k)) n.style.setProperty(k, v); else n.setAttribute(k, v);
    }
    return n;
  }
  const toElWith = (PS) => function toEl(n) {
    const e = el(n.tag, n.attrs, PS);
    if (n.text !== undefined) e.textContent = n.text;
    for (const c of n.children || []) e.appendChild(toEl(c));
    return e;
  };

  /* The plan as the card shows it (card-runtime.js, paintPlan): the SVG
   * below the light, the light canvas, the SVG above, each SVG with only the
   * defs it reaches, made and patched with PlanScene.patchChildren. */
  function sliceGroups(PS, scene, slice) {
    const lists = slice.layers.map((k) => scene.layers[k] || []);
    return [['defs', PS.defsFor(scene.layers.defs, lists)]].concat(slice.layers.map((k, i) => [k, lists[i]]));
  }

  function lightView(scene, stackWidth) {
    const L = scene.light;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    return LightCanvas.viewFor({ sceneW: L.width, sceneH: L.height, unitPx: (stackWidth / L.width) * dpr, fraction: 0.5, maxPx: 1.5e6 });
  }

  function drawLight(painted, scene) {
    if (!painted.canvas || !scene.light) return 0;
    const t = now();
    const view = painted.view || (painted.view = lightView(scene, painted.stack.clientWidth || scene.width));
    if (painted.canvas.width !== view.w) painted.canvas.width = view.w;
    if (painted.canvas.height !== view.h) painted.canvas.height = view.h;
    LightCanvas.drawNight(painted.canvas, scene.light, view, painted.pool);
    return now() - t;
  }

  function makeStack(PS, scene) {
    const stack = document.createElement('div');
    stack.className = 'bench-stack';
    stack.style.cssText = 'position:relative;width:100%;height:100%;background:#fff';
    const toEl = toElWith(PS);
    const painted = { stack, slices: {}, pool: LightCanvas.scratchPool(() => document.createElement('canvas')) };
    for (const slice of PS.slicePlan(scene.order, !!scene.light)) {
      if (slice.kind === 'canvas') {
        const c = document.createElement('canvas');
        c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
        stack.appendChild(c);
        painted.canvas = c;
        continue;
      }
      const svg = el('svg', { viewBox: `0 0 ${scene.width} ${scene.height}`, width: '100%', height: '100%', preserveAspectRatio: 'none', class: 'bench-svg' });
      svg.style.cssText = 'position:absolute;left:0;top:0';
      const slots = {};
      for (const [key, nodes] of sliceGroups(PS, scene, slice)) {
        const g = el(key === 'defs' ? 'defs' : 'g', key === 'defs' ? {} : { 'pointer-events': 'none' });
        slots[key] = { g, state: PS.patchChildren(g, nodes, null, toEl) };
        svg.appendChild(g);
      }
      stack.appendChild(svg);
      painted.slices[slice.key] = { slice, slots, svg };
    }
    return painted;
  }

  function patchStack(PS, painted, scene) {
    const toEl = toElWith(PS);
    for (const { slice, slots } of Object.values(painted.slices)) {
      for (const [key, nodes] of sliceGroups(PS, scene, slice)) {
        const slot = slots[key];
        if (slot) slot.state = PS.patchChildren(slot.g, nodes, slot.state, toEl);
      }
    }
  }

  async function paintOnce(PS, scene, stage) {
    const t0 = now();
    const painted = makeStack(PS, scene);
    const t1 = now();
    stage.replaceChildren(painted.stack);
    painted.stack.getBoundingClientRect();
    drawLight(painted, scene);
    const t2 = now();
    await raf();
    const t3 = await raf();
    return { painted, dom: t1 - t0, layout: t2 - t1, total: t3 - t0, elements: painted.stack.getElementsByTagName('*').length };
  }

  async function benchPaint(PS, scene, stage) {
    const first = await paintOnce(PS, scene, stage);
    const runs = await repeatAsync(() => paintOnce(PS, scene, stage), { min: 3, max: 6, budgetMs: 1500 });
    const last = runs[runs.length - 1];
    return {
      result: {
        first: { dom: r2(first.dom), layout: r2(first.layout), total: r2(first.total) },
        dom: stats(runs.map((x) => x.dom)), layout: stats(runs.map((x) => x.layout)), warm: stats(runs.map((x) => x.total)),
        elements: last.elements,
      },
      painted: last.painted,
    };
  }

  /* The display's refresh interval, from idle frames: the floor under every
   * frame time on this page. */
  async function refreshRate() {
    const dts = [];
    let last = await raf();
    for (let i = 0; i < 30; i++) { const t = await raf(); dts.push(t - last); last = t; }
    const s = stats(dts);
    return { refreshMs: s.median, idleFrames: s };
  }

  /* A lamp switched, the way the card handles it: rebuild reusing the last
   * scene, patch the two SVG slices and draw the light canvas in the same
   * task, then the frames until it is on screen. */
  async function benchToggle(PS, input, scene, painted, lampId) {
    const out = { rebuild: [], patch: [], light: [], frames: [] };
    let states = input.states, prev = scene;
    const start = now();
    for (let i = 0; i < 6 && (i < 2 || now() - start < 5000); i++) {
      states = flipped(states, lampId);
      const t0 = now();
      const next = build(PS, Object.assign({}, input, { states }), input.main, 'flat', { reuse: prev });
      const t1 = now();
      patchStack(PS, painted, next);
      const t2 = now();
      out.light.push(drawLight(painted, next));
      await raf();
      const t3 = await raf();
      out.rebuild.push(t1 - t0); out.patch.push(t2 - t1); out.frames.push(t3 - t0);
      prev = next;
    }
    return { rebuild: stats(out.rebuild), patch: stats(out.patch), light: stats(out.light), frames: stats(out.frames) };
  }

  /* The night as the SVG draws it: the scrim under its mask, with the defs it
   * reaches, as a document of its own — the reference the canvas is checked
   * against. */
  function nightSvg(PS, scene) {
    const nodes = scene.layers.scrim || [];
    const defs = PS.defsFor(scene.layers.defs, [nodes]).map(PS.nodeToSvg).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}">`
      + `<defs>${defs}</defs>${nodes.map(PS.nodeToSvg).join('')}</svg>`;
  }

  function svgRaster(text, w, h, scale) {
    return new Promise((resolve, reject) => {
      const W = Math.round(w * scale), H = Math.round(h * scale);
      const sized = text.replace(/^<svg([^>]*?) width="[^"]*" height="[^"]*"/, `<svg$1 width="${W}" height="${H}"`);
      const src = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(img, 0, 0, W, H); URL.revokeObjectURL(src); resolve(c); };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('svg raster')); };
      img.src = src;
    });
  }

  function alphaDiff(a, b) {
    const A = a.getContext('2d').getImageData(0, 0, a.width, a.height).data;
    const B = b.getContext('2d').getImageData(0, 0, b.width, b.height).data;
    let sum = 0, max = 0, over2 = 0;
    const n = Math.min(A.length, B.length) / 4;
    for (let i = 3; i < A.length && i < B.length; i += 4) { const d = Math.abs(A[i] - B[i]); sum += d; if (d > max) max = d; if (d > 2) over2++; }
    return { meanAlpha: r2(sum / n), maxAlpha: max, pctOver2: r2(100 * over2 / n) };
  }

  /* The light canvas alone at each resolution, the night only at 0.5
   * checked against the SVG mask drawn by this browser. */
  async function benchCanvas(PS, input) {
    const scene = build(PS, input, input.main, 'flat');
    const ref = build(PS, input, input.main, 'flat', { light: 'svg' });
    const L = scene.light;
    const canvas = document.createElement('canvas');
    const pool = LightCanvas.scratchPool(() => document.createElement('canvas'));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const plan = [{ fraction: 0.33 }, { fraction: 0.5 }, { fraction: 1 }];
    if (dpr > 1.05) plan.push({ fraction: r2(dpr), dpr: true });
    const out = [];
    for (const p of plan) {
      const view = { scale: p.fraction, x0: 0, y0: 0, w: Math.ceil(L.width * p.fraction), h: Math.ceil(L.height * p.fraction) };
      canvas.width = view.w; canvas.height = view.h;
      /* getImageData of one pixel makes the drawing actually happen before
       * the clock stops; a GPU canvas otherwise defers it to the next frame. */
      const once = () => { LightCanvas.drawNight(canvas, L, view, pool); canvas.getContext('2d').getImageData(0, 0, 1, 1); };
      const t = now(); once(); const first = now() - t;
      const runs = repeat(once, { min: 3, max: 10, budgetMs: 900 });
      const row = Object.assign({ fraction: p.fraction }, p.dpr ? { dpr: true } : {}, stats(runs), { firstMs: r2(first), px: canvas.width * canvas.height });
      if (p.fraction === 0.5 && ref.layers.scrim.length) {
        try {
          const night = document.createElement('canvas');
          night.width = view.w; night.height = view.h;
          LightCanvas.drawNight(night, Object.assign({}, L, { spill: [], tints: [] }), view, pool);
          row.vsSvg = alphaDiff(night, await svgRaster(nightSvg(PS, ref), L.width, L.height, 0.5));
        } catch (e) { row.vsSvg = null; }
      }
      out.push(row);
      await sleep(0);
    }
    return { rows: out, groups: L.cuts.length + L.tints.length, cuts: L.cuts.reduce((n, g) => n + g.shapes.length, 0) };
  }

  /* Pan and zoom the painted plan the way the card does (translate3d + scale
   * on the SVG) and record every frame interval. */
  async function benchPanZoom(viewport, svg, ms) {
    ms = ms || 2500;
    svg.style.transformOrigin = '0 0';
    svg.style.willChange = 'transform';
    const dts = [];
    const start = await raf();
    let last = start;
    for (;;) {
      const t = await raf();
      dts.push(t - last); last = t;
      const u = (t - start) / ms;
      if (u >= 1) break;
      const k = 1 + 1.5 * Math.sin(Math.PI * u);
      const x = (k - 1) * (0.5 + 0.4 * Math.sin(2 * Math.PI * u)) / k;
      const y = (k - 1) * (0.5 + 0.4 * Math.cos(2 * Math.PI * u)) / k;
      svg.style.transform = `translate3d(${(-x * k * 100).toFixed(3)}%, ${(-y * k * 100).toFixed(3)}%, 0) scale(${k.toFixed(4)})`;
    }
    svg.style.transform = ''; svg.style.willChange = '';
    const total = last - start;
    const pct = (lim) => r1(100 * dts.filter((d) => d > lim).length / dts.length);
    return { durationMs: r1(total), frames: stats(dts), fps: r1(1000 * dts.length / total), over20: pct(20), over33: pct(33) };
  }

  async function benchProject(PS, Sun, src, stage, say) {
    const input = prepare(PS, Sun, src);
    const res = {
      label: src.label, floors: input.floors.length, mainFloor: input.floors.indexOf(input.main) + 1,
      lights: input.lights.length, nightNote: input.nightNote, motion: input.motion,
      when: input.when ? input.when.toISOString() : null,
    };
    if (!input.main) { res.error = 'this project has no floors'; return res; }
    say(`${src.label}: building every floor…`);
    await sleep(30);
    res.builds = benchBuilds(PS, input);
    const scene = build(PS, input, input.main, 'flat');
    if (!(scene.light && scene.light.night)) res.night = { skipped: input.nightNote || 'this plan has no night layer' };
    say(`${src.label}: painting…`);
    const p = await benchPaint(PS, scene, stage);
    res.paint = p.result;
    if (input.lights.length) {
      say(`${src.label}: switching a lamp…`);
      res.toggle = await benchToggle(PS, input, scene, p.painted, input.lights[0]);
    }
    if (scene.light) {
      say(`${src.label}: the light canvas…`);
      await sleep(30);
      try { const c = await benchCanvas(PS, input); res.canvas = c.rows; res.canvasGroups = c.groups; res.canvasCuts = c.cuts; } catch (e) { res.canvasSkipped = 'failed: ' + e.message; }
    } else res.canvasSkipped = 'no light canvas in this browser';
    /* The plan back as it was before it is moved. */
    const fresh = await paintOnce(PS, build(PS, input, input.main, 'flat'), stage);
    say(`${src.label}: pan and zoom…`);
    res.panzoom = await benchPanZoom(stage, fresh.painted.stack);
    return res;
  }

  async function run(ctx) {
    const PS = ctx.PlanScene, Sun = ctx.SunModel;
    const t0 = now();
    const R = { bench: VERSION, startedAt: new Date().toISOString(), facts: deviceFacts(navigator, window), projects: [] };
    ctx.say('Measuring the display…');
    R.display = await refreshRate();
    ctx.say('Loading the houses…');
    const doc = await (await fetch('bench-houses.json', { cache: 'no-cache' })).json();
    const motion = !R.facts.reducedMotion;
    const sources = doc.houses.map((h) => Object.assign({ label: h.label, project: h.project, states: h.states, when: h.when, motion,
      theme: doc.theme }, doc.registries));
    for (const src of sources) {
      try { R.projects.push(await benchProject(PS, Sun, src, ctx.stage, ctx.say)); } catch (e) { R.projects.push({ label: src.label, error: String(e && e.message || e) }); }
    }
    R.durationMs = Math.round(now() - t0);
    R.recommendation = recommend(R);
    R.cardPick = cardPick(R);
    return R;
  }

  /* ---------------------------------------------------------- the page */

  function mountPage(doc) {
    const $ = (id) => doc.getElementById(id);
    const start = $('benchStart'), copy = $('benchCopy'), status = $('benchStatus');
    const table = $('benchTable'), summary = $('benchSummary'), json = $('benchJson'), stage = $('benchStage');
    let result = null;
    const say = (t) => { status.textContent = t; };
    const facts = deviceFacts(navigator, window);
    say(`${facts.hardwareConcurrency ?? '?'} threads, ${facts.devicePixelRatio}× pixels. Press Start; it takes under a minute. Keep this screen on and in front.`);

    function show(R) {
      const tb = doc.createElement('tbody');
      let section = null;
      for (const row of rows(R)) {
        if (row.section !== section) {
          section = row.section;
          const tr = doc.createElement('tr'); tr.className = 'bench-section';
          const th = doc.createElement('th'); th.colSpan = 3; th.textContent = section; tr.appendChild(th); tb.appendChild(tr);
        }
        const tr = doc.createElement('tr');
        for (const v of [row.what, row.value, row.detail]) { const td = doc.createElement('td'); td.textContent = v; tr.appendChild(td); }
        tb.appendChild(tr);
      }
      /* Widths on columns, since the first row is a section heading. */
      const cols = doc.createElement('colgroup');
      for (const c of ['bench-c1', 'bench-c2', 'bench-c3']) { const col = doc.createElement('col'); col.className = c; cols.appendChild(col); }
      table.replaceChildren(cols, tb);
      const rec = R.recommendation;
      summary.hidden = false;
      summary.replaceChildren();
      const h = doc.createElement('strong'); h.textContent = `This device looks suited to: ${rec.tier}`;
      const p = doc.createElement('span'); p.textContent = ' — ' + rec.reasons.join('; ') + '.' + (rec.note ? ' ' + rec.note : '');
      summary.append(h, p);
      if (R.cardPick) {
        const c = doc.createElement('div');
        const b = doc.createElement('strong'); b.textContent = `The dashboard card would draw at: ${R.cardPick.tier}`;
        c.append(b, doc.createTextNode(' — ' + R.cardPick.why + '.'));
        summary.append(c);
      }
      json.value = JSON.stringify(R, null, 1);
    }

    start.addEventListener('click', async () => {
      start.disabled = true; copy.disabled = true;
      stage.hidden = false;
      try {
        result = await run({ PlanScene: window.PlanScene, SunModel: window.SunModel, stage, say });
        show(result);
        say(`Done in ${(result.durationMs / 1000).toFixed(1)} s. Press “Copy results” and paste them back.`);
        copy.disabled = false;
      } catch (e) {
        say('The benchmark stopped: ' + (e && e.message || e));
      } finally {
        start.disabled = false; start.textContent = 'Run again';
      }
    });

    copy.addEventListener('click', async () => {
      if (!result) return;
      const text = JSON.stringify(result, null, 1);
      let done = false;
      try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); done = true; } } catch (e) { done = false; }
      if (!done) {
        /* Home Assistant is often plain http on the LAN, where the clipboard
         * API does not exist: select the text and use the old command. */
        json.parentElement.open = true;
        json.focus(); json.select();
        try { done = doc.execCommand('copy'); } catch (e) { done = false; }
      }
      say(done ? 'Copied. Paste the results back into the conversation.' : 'Could not copy on its own: the results are selected below — copy them by hand.');
    });
  }

  return {
    VERSION, stats, repeat, deviceFacts, lampStates, nightFor, prepare, buildOpts, benchBuilds, flipped,
    recommend, cardPick, rows, run, mountPage, TIERS, FRACTION,
  };
}));
