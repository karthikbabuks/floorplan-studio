'use strict';
/* Quality levels (lib/quality.js): which level a device gets, what each
 * level means for the light canvases, and that nothing steps back up. */
module.exports = function (ok) {
  const path = require('path');
  const Q = require(path.join(__dirname, '..', 'floorplan_studio', 'app', 'lib', 'quality'));
  console.log('\n== quality levels ==');
  const t = (sig, over) => Q.resolve(sig, over).tier;
  ok('Save-Data, two GB or four threads is low', t({ saveData: true, hardwareConcurrency: 16, deviceMemory: 16 }) === 'low'
    && t({ hardwareConcurrency: 8, deviceMemory: 2 }) === 'low' && t({ hardwareConcurrency: 4, deviceMemory: 8 }) === 'low');
  ok('eight threads and eight GB is high; anything between, or a browser that says little, balanced',
    t({ hardwareConcurrency: 8, deviceMemory: 8 }) === 'high' && t({ hardwareConcurrency: 6, deviceMemory: 4 }) === 'balanced'
      && t({ hardwareConcurrency: 8 }) === 'balanced' && t({}) === 'balanced');
  ok('an override wins, and anything that is not a level is auto', t({ saveData: true }, 'high') === 'high'
    && t({ hardwareConcurrency: 16, deviceMemory: 16 }, 'low') === 'low' && t({ hardwareConcurrency: 16, deviceMemory: 16 }, 'fast') === 'high'
    && Q.resolve({}, 'balanced').auto === false && Q.resolve({}, 'auto').auto === true);
  /* A step-down is kept with when it happened and by which build. */
  const now = Date.UTC(2026, 10, 29, 12), ctx = { now, version: 'v1' };
  const big = { hardwareConcurrency: 16, deviceMemory: 16 };
  const at = (stored, c) => Q.resolve(Object.assign({}, big, { stored }), 'auto', c || ctx).tier;
  ok('auto does not start above a level this device was recently stepped down to, but an explicit level does',
    at(Q.record('balanced', ctx)) === 'balanced' && at(Q.record('low', ctx)) === 'low'
      && Q.resolve(Object.assign({ stored: Q.record('high', ctx) }, { hardwareConcurrency: 6, deviceMemory: 4 }), 'auto', ctx).tier === 'balanced'
      && Q.resolve(Object.assign({}, big, { stored: Q.record('low', ctx) }), 'high', ctx).tier === 'high');
  ok('a day later, or once the dashboard is generated again, auto tries one level up — one step at a time',
    at(Q.record('low', { now: now - Q.HOLD_MS - 1, version: 'v1' })) === 'balanced'
      && at(Q.record('low', { now, version: 'v0' })) === 'balanced'
      && at(Q.record('balanced', { now: now - Q.HOLD_MS - 1, version: 'v1' })) === 'high'
      && at('low') === 'balanced' && at('nonsense') === 'high' && at(null) === 'high');
  const low = Q.settings('low'), bal = Q.settings('balanced'), high = Q.settings('high', { devicePixelRatio: 3 });
  ok('the levels, as the plan sets them',
    low.fraction === 0.33 && low.maxPx === 5e5 && low.rezoom === Infinity && low.stops === 6 && !low.soft && !low.fade && !low.motion && low.clockMs === 300000
      && bal.fraction === 0.5 && bal.maxPx === 1.5e6 && bal.rezoom === 1.5 && bal.stops === 11 && bal.soft && bal.fade && bal.motion && bal.clockMs === 120000
      && Math.abs(high.fraction - 2 / 3) < 1e-12 && Q.settings('high', { devicePixelRatio: 1 }).fraction === 1 && high.maxPx === 4e6 && high.rezoom === 1.25 && high.stops === 16);
  ok('only the light is judged, against its level\'s budget', Q.judge([20], 'balanced') !== null && Q.judge([10], 'balanced') === null
    && Q.judge([500], 'low') === null && Q.stepDown('high') === 'balanced' && Q.stepDown('low') === null && Q.stepUp('high') === 'high');
  {
    /* The first decision is the median of five, so one slow render (the
     * first lamp toggle, a busy start-up) does not decide it. */
    const sm = Q.sampler({ first: 5, window: 8 });
    const first = [80, 5, 6, 5, 7].map((ms) => sm.add(ms, 'balanced'));
    const later = [5, 30, 5, 30, 5, 30, 5, 5].map((ms) => sm.add(ms, 'balanced'));
    const slow = Q.sampler({ first: 5, window: 8 });
    const decided = [20, 15, 30, 9, 25].map((ms) => slow.add(ms, 'balanced'));
    const next = [20, 20, 20, 20].map((ms) => slow.add(ms, 'low'));
    ok('one slow render does not step a device down: the median of the first five decides, then a rolling eight',
      first.every((r) => r === null) && later.every((r) => r === null) && decided.slice(0, 4).every((r) => r === null) && !!decided[4]
        && next.every((r) => r === null), JSON.stringify({ first, later, decided }));
  }
  /* ---- what a level reaches ---- */
  {
    const ROOT = path.join(__dirname, '..'), APP = path.join(ROOT, 'floorplan_studio', 'app');
    const validate = require(path.join(APP, 'lib', 'validate-project'));
    const lib = require(path.join(APP, 'defaults', 'library.json'));
    const S = require(path.join(ROOT, 'tools', 'make-showcase.js'));
    const warned = (q) => validate.validate(Object.assign({}, S.project, { dashboard: { quality: q } }), lib).warnings.some((w) => w.path === 'dashboard.quality');
    ok('the dashboard\'s quality is checked: a level or auto passes, anything else is a warning',
      !warned('low') && !warned('auto') && warned('fast') && !validate.validate(S.project, lib).warnings.some((w) => w.path === 'dashboard.quality'));
    const PS = require(path.join(APP, 'lib', 'plan-scene'));
    const themes = require(path.join(APP, 'defaults', 'themes.json'));
    const when = new Date('2026-09-21T21:40:00Z');
    const opts = { states: S.statesFor(S.STILL), when: S.STILL.when, light: 'data', compositing: 'flat',
      boundaries: require(path.join(APP, 'defaults', 'boundaries.json')), flooring: require(path.join(APP, 'defaults', 'flooring.json')) };
    const draw = (lowDetail, reuse = null) => PS.build(S.project, S.floor, lib, themes.themes.frosted.plan, { ...opts, lowDetail, reuse });
    const normal = draw(false), light = draw(true, normal), restored = draw(false, light);
    const size = nodes => nodes.reduce((sum, n) => sum + 1 + size(n.children || []), 0);
    const nodes = s => size(Object.values(s.layers).flat());
    ok('low detail at least halves the demo scene node count', nodes(light) * 2 < nodes(normal), nodes(light) + ' / ' + nodes(normal));
    ok('quality changes do not affect room counts, tap targets, or simulated light',
      JSON.stringify(normal.roomLevels) === JSON.stringify(light.roomLevels)
      && JSON.stringify(normal.light) === JSON.stringify(light.light)
      && JSON.stringify(PS.hitTargets(S.floor, lib, normal.projector, opts.states, normal.chips))
        === JSON.stringify(PS.hitTargets(S.floor, lib, light.projector, opts.states, light.chips)));
    ok('switching quality restores the same surfaces and repeatable foliage',
      PS.toSvg(normal) === PS.toSvg(restored) && !/fpsCushion|fpsCrown/.test(PS.toSvg(light))
        && /url\(#fpsCushion\)/.test(PS.toSvg(normal)) && /url\(#fpsCrown\)/.test(PS.toSvg(normal)));
    ok('a few granite wall tops do not keep a full slab of hidden speckles', size(normal.layers.boundaries) < 100);
    const hedge = S.floor.items.find(i => i.type === 'hedge');
    const leaves = normal.layers.furniture.filter(n => n.itemId === hedge.id);
    ok('the long hedge uses a bounded set of green paths', leaves.length <= 5 && leaves.some(n => n.attrs.fill === '#527e42'));
    const stopsAt = (n) => {
      const sc = PS.build(S.project, S.floor, lib, themes.themes.frosted.plan, { states: S.statesFor(Object.assign({}, S.STILL, { when })),
        boundaries: require(path.join(APP, 'defaults', 'boundaries.json')), flooring: require(path.join(APP, 'defaults', 'flooring.json')),
        when, compositing: 'flat', light: 'data', lampStops: n });
      return sc.light.cuts.flatMap((g) => g.shapes).filter((x) => x.kind === 'field').map((x) => x.stops.length);
    };
    const low = stopsAt(6), def = stopsAt(undefined), high = stopsAt(16);
    ok('a level\'s lamp stops reach the light: 6, 11 or 16 steps across a pool', low.includes(7) && def.includes(12) && high.includes(17) && !low.includes(12),
      JSON.stringify([low.slice(0, 3), def.slice(0, 3), high.slice(0, 3)]));
    /* Daylight at low: no softening pass, no faded far edge. */
    const LC = require(path.join(APP, 'lib', 'light-canvas'));
    const calls = [];
    const mk = (name) => { const c = { name, width: 0, height: 0 }; const ctx = new Proxy({}, { get(t, k) { if (k in t) return t[k]; return (...a) => { calls.push([name, k]); return { addColorStop() {} }; }; }, set(t, k, v) { t[k] = v; return true; } }); c.getContext = () => ctx; return c; };
    const sq = (x, y, w) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w]];
    const L = { width: 400, height: 200, rooms: { r: sq(0, 0, 100) }, zones: { z: { solid: [sq(0, 0, 100)], lobes: [] } }, cuts: [], tints: [], spill: [],
      day: { items: [{ kind: 'patch', pts: sq(10, 10, 30), room: 'r', colour: '#fff3c4', opacity: 0.4, fade: { from: [10, 30], to: [10, 40] } },
        { kind: 'soft', softPx: 20, groups: [{ hold: 'solid', zone: 'z', shapes: [{ kind: 'quad', pts: sq(0, 0, 60), colour: '#fff6d8', stops: [[0, 0.5], [1, 0]], from: [0, 0], to: [0, 60], opacity: 0.5 }] }] }] } };
    const view = { scale: 0.5, x0: 0, y0: 0, w: 200, h: 100 };
    const run = (o) => { calls.length = 0; LC.drawDay(mk('day'), L, view, { mask: LC.scratchPool(() => mk('m')), low: LC.scratchPool(() => mk('low')) }, o); return calls.slice(); };
    const plain = run({ soft: false, fade: false }), full = run({});
    ok('at low, daylight is drawn without its softening pass or its faded patch edge',
      !plain.some((c) => c[0] === 'low') && plain.filter((c) => c[1] === 'createLinearGradient').length === 1
        && full.some((c) => c[0] === 'low') && full.filter((c) => c[0] === 'day' && c[1] === 'createLinearGradient').length === 1);
  }

  {
    const fs = require('fs');
    const cardRt = fs.readFileSync(path.join(__dirname, '..', 'floorplan_studio', 'app', 'lib', 'card-runtime.js'), 'utf8');
    /* A cold first render (the whole plan from nothing, unoptimised code)
     * took 90 ms on a fast desktop and would have stepped every device down. */
    ok('the card samples only the light\'s paint, of warm renders a person could see, and keeps when and by which build it stepped down',
      /if \(!q\.auto \|\| this\._renders < 2 \|\| !this\._lightDrawn\) return;/.test(cardRt)
        && /if \(this\._offscreen \|\| \(typeof document !== 'undefined' && document\.hidden === true\)\) return;/.test(cardRt)
        && /const why = this\._sampler\.add\(this\._lightMs, q\.tier\);/.test(cardRt)
        && /const stored = Quality\.record\(next, ctx\);/.test(cardRt)
        && /lampStops: q\.stops/.test(cardRt) && /motion: this\._config\.motion !== false && q\.motion/.test(cardRt)
        && /const ms = \(this\._quality && this\._quality\.clockMs\) \|\| 120000;/.test(cardRt));
  }

  const sig = Q.signalsOf({ hardwareConcurrency: 4, deviceMemory: 2, connection: { saveData: true } },
    { devicePixelRatio: 2, matchMedia: () => ({ matches: true }) });
  ok('a browser\'s signals are read, and a browser that reports little is not guessed at',
    sig.saveData && sig.hardwareConcurrency === 4 && sig.deviceMemory === 2 && sig.devicePixelRatio === 2 && sig.reducedMotion
      && Q.signalsOf({}, {}).deviceMemory === null);
};
