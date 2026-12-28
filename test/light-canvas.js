'use strict';
/* light-canvas.js against a recording 2D context.
 *
 * There is no canvas in Node, so these check the ORDER of operations per kind
 * of group — what is cleared, clipped, filled, and with which compositing
 * operation — which is where the maths lives: night x (1 - A Z) needs the cuts
 * drawn, kept where the zone's mask is (destination-in) and taken out of the
 * night (destination-out), in that order. Whether the pixels then match the
 * SVG is test/light-browser.html's job. */
module.exports = function (ok) {
  const path = require('path');
  const ROOT = path.join(__dirname, '..');
  const APP = path.join(ROOT, 'floorplan_studio', 'app');
  const LC = require(path.join(APP, 'lib', 'light-canvas'));
  const PS = require(path.join(APP, 'lib', 'plan-scene'));
  const S = require(path.join(ROOT, 'tools', 'make-showcase.js'));
  const lib = require(path.join(APP, 'defaults', 'library.json'));
  const themes = require(path.join(APP, 'defaults', 'themes.json'));
  const boundaries = require(path.join(APP, 'defaults', 'boundaries.json'));
  const flooring = require(path.join(APP, 'defaults', 'flooring.json'));

  console.log('\n== light canvas ==');

  /* A canvas whose context records every call and every property set, in
   * one list per canvas, tagged with the canvas's name. */
  const log = [];
  const mockCanvas = (name, w, h, noContext) => {
    const listeners = {};
    const c = { name, style: {}, dataset: {}, attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(k, f) { (listeners[k] = listeners[k] || []).push(f); },
      fire(k) { for (const f of listeners[k] || []) f({ preventDefault() {} }); } };
    let W = w, H = h;
    Object.defineProperty(c, 'width', { get: () => W, set: (v) => { log.push([name, 'resize', 'width', v]); W = v; } });
    Object.defineProperty(c, 'height', { get: () => H, set: (v) => { log.push([name, 'resize', 'height', v]); H = v; } });
    const state = {};
    const ctx = new Proxy(state, {
      get(t, k) {
        if (k in t) return t[k];
        if (k === 'createRadialGradient' || k === 'createLinearGradient') {
          return (...args) => {
            const gr = { kind: k, args, stops: [], addColorStop(o, col) { gr.stops.push([o, col]); } };
            log.push([name, k, ...args]);
            return gr;
          };
        }
        return (...args) => { log.push([name, k, ...args]); };
      },
      set(t, k, v) { log.push([name, 'set', k, v]); t[k] = v; return true; },
    });
    c.getContext = () => (noContext ? null : ctx);
    return c;
  };
  /* The pool's first pair is named a and b, the rest s2, s3, ... */
  const fresh = () => {
    log.length = 0;
    let n = 0;
    const pool = LC.scratchPool(() => { const k = n++; return mockCanvas(k === 0 ? 'a' : k === 1 ? 'b' : `s${k}`, 1, 1); });
    return { main: mockCanvas('main', 200, 100), scratch: pool };
  };
  const VIEW = { scale: 0.5, x0: 0, y0: 0, w: 200, h: 100 };
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  const field = (o) => Object.assign({ kind: 'field', cx: 50, cy: 50, rx: 40, ry: 40, rot: 0, colour: '#000', stops: [[0, 0.8], [0.5, 0.3], [1, 0]], opacity: 1 }, o);
  const base = (o) => Object.assign({ width: 400, height: 200, compositing: 'flat', night: { colour: '#050912', strength: 0.55 },
    cuts: [], spill: [], tints: [], zones: {}, rooms: {} }, o);
  const ops = (name) => log.filter((c) => c[0] === name);
  const idx = (pred, from = 0) => log.findIndex((c, i) => i >= from && pred(c));
  const is = (name, k, ...args) => (c) => c[0] === name && c[1] === k && args.every((a, i) => a === undefined || c[2 + i] === a);

  /* ---- the night alone ---- */
  {
    const { main, scratch } = fresh();
    LC.drawNight(main, base(), VIEW, scratch);
    const m = ops('main').map((c) => c.slice(1));
    const head = JSON.stringify(m.slice(0, 6));
    ok('the night fills the canvas with its colour at its strength, replacing what was there',
      head === JSON.stringify([['setTransform', 1, 0, 0, 1, 0, 0], ['set', 'globalAlpha', 1], ['set', 'globalCompositeOperation', 'copy'],
        ['set', 'fillStyle', '#050912'], ['set', 'globalAlpha', 0.55], ['fillRect', 0, 0, 200, 100]]), head);
    ok('then draws in scene units at the view\'s scale', m.some((c) => JSON.stringify(c) === JSON.stringify(['setTransform', 0.5, 0, 0, 0.5, -0, -0])));
    ok('and touches no scratch canvas when there is nothing to cut', ops('a').length === 0 && ops('b').length === 0);
  }
  {
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ night: null, cuts: [{ hold: null, shapes: [field()] }] }), VIEW, scratch);
    ok('with no night, the canvas is cleared and nothing is cut',
      idx(is('main', 'clearRect', 0, 0, 200, 100)) >= 0 && !log.some((c) => c[2] === 'globalCompositeOperation' && c[3] === 'destination-out')
        && !log.some((c) => c[1] === 'createRadialGradient'));
  }

  /* ---- a group held by its zone's mask ---- */
  {
    const zone = { solid: [sq(10, 10, 100)], lobes: [{ cx: 110, cy: 60, rx: 30, ry: 10, rot: 90, stops: [[0, 1], [0.35, 0.8], [0.65, 0.35], [1, 0]], clip: [sq(110, 10, 100)] }] };
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ zones: { z: zone }, cuts: [{ hold: 'mask', zone: 'z', shapes: [field(), field({ cx: 80, rot: 30, rx: 30, ry: 15 })] }] }), VIEW, scratch);
    const aClear = idx(is('a', 'clearRect'));
    const aFields = log.filter(is('a', 'createRadialGradient')).length;
    const bLobe = idx(is('b', 'createRadialGradient'));
    const bClip = idx(is('b', 'clip'));
    const bSolid = idx((c) => c[0] === 'b' && c[1] === 'set' && c[2] === 'fillStyle' && c[3] === '#ffffff');
    const keep = idx(is('a', 'set', 'globalCompositeOperation', 'destination-in'));
    const keepDraw = idx(is('a', 'drawImage'), keep);
    const out = idx(is('main', 'set', 'globalCompositeOperation', 'destination-out'));
    const outDraw = idx(is('main', 'drawImage'), out);
    ok('a zone group draws its cuts into a cleared scratch canvas', aClear >= 0 && aFields === 2 && aClear < idx(is('a', 'createRadialGradient')));
    ok('draws the zone\'s mask into a second one: the lobe clipped to its rooms, then the rooms solid white',
      bClip >= 0 && bClip < bLobe && bLobe < bSolid, `${bClip} ${bLobe} ${bSolid}`);
    const lobeStops = log.filter(is('b', 'createRadialGradient')).length === 1;
    ok('the lobe is white, fading as the zone fade does', lobeStops);
    ok('keeps the cuts only where the mask is (destination-in), and only after both are drawn',
      keep > bSolid && keep > aClear && log[keepDraw] && log[keepDraw][2] === scratch.pairs[0].b, `${keep} ${keepDraw}`);
    ok('then takes the result out of the night (destination-out)', out > keepDraw && log[outDraw] && log[outDraw][2] === scratch.pairs[0].a);
    const r = log[outDraw].slice(3);
    /* The scratch covers only where the cuts and the zone meet, in device px. */
    ok('over just the box where the cuts and the zone meet', r[4] >= 0 && r[5] >= 0 && r[6] <= 200 && r[7] <= 100 && r[6] < 200 && r[2] === r[6] && r[3] === r[7],
      JSON.stringify(r));
    /* Resized between groups, after being drawn from, a GPU canvas painted
     * an earlier copy from the wrong buffer. */
    const lastResize = log.map((c, i) => (c[1] === 'resize' ? i : -1)).reduce((m, i) => Math.max(m, i), -1);
    const firstDraw = log.findIndex((c) => (c[0] === 'a' || c[0] === 'b') && c[1] !== 'resize');
    ok('the scratch canvases are sized once, before anything is drawn into them',
      lastResize >= 0 && firstDraw > lastResize && scratch.pairs[0].a.width >= r[2] + 1 && scratch.pairs[0].b.height >= r[3] + 1, `${lastResize} ${firstDraw}`);
    const ell = log.findIndex(is('a', 'rotate'));
    ok('an ellipse is a unit circle turned and stretched into place',
      ell > 0 && Math.abs(log[ell][2] - 30 * Math.PI / 180) < 1e-12 && log[ell - 1][1] === 'translate' && log[ell + 1][1] === 'scale'
        && log[ell + 1][2] === 30 && log[ell + 1][3] === 15 && log.some((c) => c[0] === 'a' && c[1] === 'arc' && c[2] === 0 && c[3] === 0 && c[4] === 1));
    const gs = log.filter(is('a', 'createRadialGradient'))[0];
    ok('with a unit radial gradient', JSON.stringify(gs.slice(2)) === JSON.stringify([0, 0, 0, 0, 0, 1]));
  }
  {
    const zone = { solid: [sq(10, 10, 100)], lobes: [{ cx: 110, cy: 60, rx: 30, ry: 10, rot: 0, stops: [[0, 1], [1, 0]], clip: [] }] };
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ zones: { z: zone }, cuts: [{ hold: 'mask', zone: 'z', shapes: [field()] }] }), VIEW, scratch);
    ok('a lobe clipped to no room draws nothing', log.filter(is('b', 'createRadialGradient')).length === 0);
  }

  /* ---- a cove held to its room ---- */
  {
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ rooms: { r: sq(0, 0, 100) }, cuts: [{ hold: 'room', room: 'r', shapes: [
      { kind: 'band', pts: sq(10, 10, 80), width: 12, colour: '#000', opacity: 0.4 },
      { kind: 'band', pts: sq(10, 10, 80), width: 30, colour: '#000', opacity: 0.2 }] }] }), VIEW, scratch);
    const out = idx(is('main', 'set', 'globalCompositeOperation', 'destination-out'));
    const clip = idx(is('main', 'clip'), out);
    const strokes = log.filter(is('main', 'stroke')).length;
    const widths = log.filter((c) => c[0] === 'main' && c[2] === 'lineWidth').map((c) => c[3]);
    ok('a room-held group clips to the room and takes each band out of the night in turn',
      out >= 0 && clip > out && strokes === 2 && JSON.stringify(widths) === '[12,30]' && ops('a').length === 0, JSON.stringify(widths));
    const alphas = log.filter((c) => c[0] === 'main' && c[2] === 'globalAlpha' && (c[3] === 0.4 || c[3] === 0.2)).map((c) => c[3]);
    ok('each band at its own opacity, with round joins', JSON.stringify(alphas) === '[0.4,0.2]'
      && log.some((c) => c[0] === 'main' && c[2] === 'lineJoin' && c[3] === 'round'));
  }

  /* ---- tints ---- */
  {
    const zone = { solid: [sq(10, 10, 100), sq(110, 10, 50)], lobes: [] };
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ zones: { z: zone }, tints: [{ hold: 'solid', zone: 'z', shapes: [field({ colour: '#ffcc88', opacity: 0.3 })] }] }), VIEW, scratch);
    const clip = idx(is('main', 'clip'));
    const moves = log.slice(0, clip).filter(is('main', 'moveTo')).length;
    const grad = log.find(is('main', 'createRadialGradient'));
    const stopCols = log.filter(is('main', 'createRadialGradient')).length && grad;
    ok('a flat tint is clipped to its zone\'s rooms and drawn over at its own opacity',
      clip >= 0 && moves === 2 && !!stopCols && log.some((c) => c[0] === 'main' && c[2] === 'globalAlpha' && c[3] === 0.3)
        && !log.slice(clip).some((c) => c[2] === 'globalCompositeOperation' && c[3] !== 'source-over'));
  }
  {
    const zone = { solid: [sq(10, 10, 100)], lobes: [] };
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ compositing: 'blend', zones: { z: zone }, tints: [{ hold: 'mask', zone: 'z', shapes: [field({ colour: '#ffcc88' })] }] }), VIEW, scratch);
    const put = idx(is('main', 'drawImage'));
    ok('a blended tint is held by the zone\'s whole mask and drawn over (source-over)',
      put > 0 && log.slice(0, put).reverse().find((c) => c[0] === 'main' && c[2] === 'globalCompositeOperation')[3] === 'source-over');
  }

  /* ---- tinted spill ---- */
  {
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ spill: [{ pts: sq(0, 0, 20), from: [0, 10], to: [20, 10], colour: '#88ccff', stops: [[0, 1], [0.35, 0.5], [0.7, 0.15], [1, 0]], opacity: 0.4 }] }), VIEW, scratch);
    const lin = log.find(is('main', 'createLinearGradient'));
    ok('tinted spill is its quad filled along a linear gradient from the glass outward',
      !!lin && JSON.stringify(lin.slice(2)) === '[0,10,20,10]' && log.some((c) => c[0] === 'main' && c[2] === 'globalAlpha' && c[3] === 0.4)
        && log.some(is('main', 'fill')));
  }

  /* A colour written as rgb() — what the scene's colour mixing makes — must
   * not come out black. */
  {
    ok('rgb() and rgba() colours are read, not drawn black',
      JSON.stringify(LC.rgbOf('rgb(120, 200, 255)')) === '[120,200,255]' && JSON.stringify(LC.rgbOf('rgba(1,2,3,0.5)')) === '[1,2,3]'
        && JSON.stringify(LC.rgbOf('#8cf')) === '[136,204,255]');
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ spill: [{ pts: sq(0, 0, 20), from: [0, 10], to: [20, 10], colour: 'rgb(120,200,255)', stops: [[0, 1], [1, 0]], opacity: 0.4 }] }), VIEW, scratch);
    const gr = (log.find((c) => c[0] === 'main' && c[2] === 'fillStyle' && c[3] && c[3].kind === 'createLinearGradient') || [])[3];
    ok('so spill given as rgb() is drawn in its colour', !!gr && gr.stops.length === 2 && gr.stops[0][1] === 'rgba(120,200,255,1)'
      && gr.stops[1][1] === 'rgba(120,200,255,0)', gr ? JSON.stringify(gr.stops) : 'no gradient');
  }

  /* ---- the order: night, cuts, spill, tints ---- */
  {
    const zone = { solid: [sq(10, 10, 100)], lobes: [] };
    const { main, scratch } = fresh();
    LC.drawNight(main, base({ zones: { z: zone }, rooms: { r: sq(0, 0, 50) },
      cuts: [{ hold: 'mask', zone: 'z', shapes: [field()] }],
      spill: [{ pts: sq(0, 0, 20), from: [0, 10], to: [20, 10], colour: '#88ccff', stops: [[0, 1], [1, 0]], opacity: 0.4 }],
      tints: [{ hold: 'room', room: 'r', shapes: [field({ colour: '#ffcc88' })] }] }), VIEW, scratch);
    const a = idx(is('main', 'fillRect')), b = idx(is('main', 'set', 'globalCompositeOperation', 'destination-out'));
    const c = idx(is('main', 'createLinearGradient')), d = idx(is('main', 'createRadialGradient'));
    ok('the night, then the cuts, then the spill, then the tints', a < b && b < c && c < d, `${a} ${b} ${c} ${d}`);
    ok('and the context is left plain', JSON.stringify(log[log.length - 1].slice(1)) === '["set","globalAlpha",1]'
      && main.getContext().globalCompositeOperation === 'source-over');
  }

  /* ---- the demo house, for real data ---- */
  {
    const when = new Date('2026-09-21T21:40:00Z');
    const L = PS.build(S.project, S.floor, lib, themes.themes.frosted.plan,
      { states: S.statesFor(Object.assign({}, S.STILL, { when })), boundaries, flooring, when, compositing: 'flat', light: 'data' }).light;
    const { main, scratch } = fresh();
    let threw = null;
    try { LC.drawNight(main, L, Object.assign({}, VIEW, { scale: 0.5, w: Math.ceil(L.width / 2), h: Math.ceil(L.height / 2) }), scratch); } catch (e) { threw = e; }
    const masks = L.cuts.filter((g) => g.hold === 'mask').length;
    const outs = log.filter((c, i) => c[0] === 'main' && c[1] === 'drawImage'
      && log.slice(0, i).reverse().find((x) => x[0] === 'main' && x[2] === 'globalCompositeOperation')[3] === 'destination-out').length;
    ok('the demo house\'s night draws, one masked pass per zone group', !threw && masks > 3 && outs === masks, threw ? threw.message : `${outs}/${masks}`);
    /* Each masked group has its own scratch pair within a pass: a deferred
     * copy out of a scratch redrawn by a later group came out wrong on a GPU
     * canvas. */
    const sources = log.filter((c) => c[0] === 'main' && c[1] === 'drawImage').map((c) => c[2]);
    ok('and copies out of a different scratch canvas for every group', new Set(sources).size === sources.length && scratch.pairs.length === masks,
      `${new Set(sources).size}/${sources.length}`);
    const again = log.length;
    LC.drawNight(main, L, Object.assign({}, VIEW, { scale: 0.5, w: Math.ceil(L.width / 2), h: Math.ceil(L.height / 2) }), scratch);
    ok('a second pass reuses the same canvases without resizing them', scratch.pairs.length === masks
      && !log.slice(again).some((c) => c[1] === 'resize'));
  }

  /* ---- daylight ---- */
  {
    const room = sq(0, 0, 100);
    const Ld = base({ night: null, rooms: { r: room }, zones: { z: { solid: [room], lobes: [] } }, day: { items: [
      { kind: 'patch', pts: sq(10, 10, 30), room: 'r', colour: '#fff3c4', opacity: 0.4, fade: { from: [10, 30], to: [10, 40] } },
      { kind: 'fill', polys: [sq(0, 0, 50), sq(50, 0, 50)], colour: '#fff6d8', opacity: 0.2 },
      { kind: 'soft', softPx: 20, groups: [{ hold: 'solid', zone: 'z', shapes: [{ kind: 'quad', pts: sq(0, 0, 60), colour: '#fff6d8',
        stops: [[0, 0.5], [1, 0]], from: [0, 0], to: [0, 60], opacity: 0.5 }] }] },
    ] } });
    log.length = 0;
    let k = 0;
    const pools = { mask: LC.scratchPool(() => mockCanvas(`m${k++}`, 0, 0)), low: LC.scratchPool(() => mockCanvas(`low${k++}`, 0, 0)) };
    const day = mockCanvas('day', 200, 100);
    LC.drawDay(day, Ld, VIEW, pools);
    const d = log.filter((c) => c[0] === 'day');
    const first = (k2, from = 0) => d.findIndex((c, i) => i >= from && c[1] === k2);
    const clip = first('clip'), patchGrad = first('createLinearGradient');
    ok('daylight starts from a clear canvas and holds each sun patch to its room, its far edge faded',
      first('clearRect') >= 0 && first('clearRect') < clip && patchGrad > clip && JSON.stringify(d[patchGrad].slice(2)) === '[10,30,10,40]');
    const moves = d.filter((c) => c[1] === 'moveTo').length;
    ok('the even fill is one path of all its pieces', log.some((c) => c[0] === 'day' && c[2] === 'fillStyle' && c[3] === 'rgba(255,246,216,1)')
      && moves === 1 /* room clip */ + 1 /* patch */ + 2 /* fill pieces */);
    const low = log.filter((c) => /^low/.test(c[0]));
    const blit = d.find((c) => c[1] === 'drawImage');
    /* σ = 20 units at 0.5 scale = 10 px, so the small drawing has one pixel
     * per 17 px (1.7σ) and is scaled up by 17 with smoothing on. */
    ok('the side light is drawn small and scaled up smoothly, which softens it like the SVG\'s blur',
      low.some((c) => c[1] === 'createLinearGradient') && !!blit && blit[4] - 0 === 0 && Math.abs(blit[9] / blit[5] - 17) < 1e-9
        && d.some((c) => c[2] === 'imageSmoothingEnabled' && c[3] === true), JSON.stringify(blit && blit.slice(3)));
  }

  /* ---- the soft edge's grid is the plan's ---- */
  {
    const Ls = base({ night: null, rooms: {}, zones: { z: { solid: [sq(0, 0, 400)], lobes: [] } }, day: { items: [
      { kind: 'soft', softPx: 20, groups: [{ hold: 'solid', zone: 'z', shapes: [{ kind: 'quad', pts: sq(0, 0, 300), colour: '#fff6d8',
        stops: [[0, 0.5], [1, 0]], from: [0, 0], to: [0, 300], opacity: 0.5 }] }] }] } });
    const originOf = (x0) => {
      log.length = 0;
      let k = 0;
      LC.drawDay(mockCanvas('day', 400, 400), Ls, { scale: 1, x0, y0: x0 / 2, w: 400, h: 400 },
        { mask: LC.scratchPool(() => mockCanvas(`m${k++}`, 0, 0)), low: LC.scratchPool(() => mockCanvas(`low${k++}`, 0, 0)) });
      const t = log.filter((c) => /^low/.test(c[0]) && c[1] === 'setTransform').pop();
      return [-t[6] / t[2], -t[7] / t[5]];         // the small drawing's origin, in plan units
    };
    /* sigma 20 at scale 1: one small pixel per 34 plan units (1.7 sigma). */
    const origins = [0, 13.7, 52.3, 101].map(originOf);
    ok('the softened side light is drawn on the plan\'s own grid, wherever the window starts',
      origins.every(([x, y]) => Math.abs(x / 34 - Math.round(x / 34)) < 1e-9 && Math.abs(y / 34 - Math.round(y / 34)) < 1e-9), JSON.stringify(origins));
  }

  /* ---- the host: base, blend, failure, memory ---- */
  {
    const made = [];
    const host = LC.host(() => {
      const c = mockCanvas('memory' + made.length, 0, 0);
      made.push(c);
      return c;
    });
    const fieldGroup = { hold: 'mask', zone: 'z', shapes: [field()] };
    const L = base({ compositing: 'blend', zones: { z: { solid: [sq(0, 0, 100)], lobes: [] } },
      cuts: [fieldGroup], tints: [fieldGroup] });
    const whole = { unitPx: 1, fraction: 1, maxPx: 1e5 };
    const zoom = { ...whole, unitPx: 4, visible: [0, 0, 70, 50] };
    const pixels = () => made.reduce((sum, c) => sum + c.width * c.height, 0);
    host.paint({ ...L, night: null, tints: [] }, whole);
    ok('neutral daylight allocates no night or tint pixels', pixels() === 0);
    host.paint(L, zoom);
    const held = pixels();
    host.reset();
    host.paint({ ...L, tints: [] }, whole);
    const main = host.canvases.main;
    ok('zooming out and turning off tints releases the base, tint and their scratch buffers',
      held > 0 && main.width === 400 && made.filter((c) => c.width && c.height).length === 3
        && !host.canvases.base.width && !host.canvases.tint.width);
    host.paint({ ...L, night: null, tints: [] }, whole);
    ok('switching to neutral daylight returns every night pixel, then the same lights can redraw',
      pixels() === 0 && host.paint(L, zoom) === 'drawn' && pixels() === held);
  }
  {
    const zone = { solid: [sq(10, 10, 100)], lobes: [] };
    const L = base({ width: 1000, height: 800, zones: { z: zone }, rooms: { r: sq(0, 0, 50) },
      cuts: [{ hold: 'mask', zone: 'z', shapes: [field()] }],
      spill: [{ pts: sq(0, 0, 20), from: [0, 10], to: [20, 10], colour: '#88ccff', stops: [[0, 1], [1, 0]], opacity: 0.4 }],
      tints: [{ hold: 'room', room: 'r', shapes: [field({ colour: '#ffcc88' })] }] });
    let made = 0, restored = 0;
    const H = LC.host(() => mockCanvas(`c${made++}`, 0, 0), () => { restored++; });
    const { base: bc, main: nc, tint: tc } = H.canvases;
    log.length = 0;
    const whole = H.paint(L, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    ok('the host draws the whole plan at half the shown resolution, flat in one canvas',
      whole === 'drawn' && nc.style.display === 'block' && nc.width === 500 && bc.style.display === 'none' && tc.style.display === 'none'
        && log.some((c) => c[0] === nc.name && c[1] === 'createLinearGradient'));
    ok('and does not draw the same light again', H.paint(L, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] }) === 'kept');
    /* Zoomed past the budget: the sharp canvas covers a window, and a
     * coarse whole-plan night lies under it with a hole where it is. */
    log.length = 0;
    const zoomed = H.paint(L, { unitPx: 6, fraction: 0.5, maxPx: 1.5e6, visible: [400, 300, 600, 450] });
    ok('zoomed in, the sharp canvas covers the window and a coarse whole-plan night lies under it',
      zoomed === 'drawn' && nc.style.left === '35.0000%' && bc.style.display === 'block' && bc.width * bc.height <= 2e5 * 1.02
        && bc.style.left === '0.0000%' && bc.style.width === '100.0000%', `${nc.style.left} ${bc.width}x${bc.height}`);
    /* Edge for edge: overlapping, the two nights doubled into a dark frame
     * round the window. The window is on whole canvas pixels (y from 262.5
     * down to 787/3), so the sharp canvas is not stretched. */
    ok('with a hole cut in it exactly where the sharp canvas is, on whole canvas pixels',
      bc.style.clipPath === 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 35.0000% 32.7917%, 65.0000% 32.7917%, 65.0000% 60.9583%, 35.0000% 60.9583%, 35.0000% 32.7917%)'
        && nc.style.top === '32.7917%' && nc.style.height === '28.1667%' && nc.height === 676,
      `${bc.style.clipPath} ${nc.style.top} ${nc.style.height} ${nc.height}`);
    log.length = 0;
    H.paint(L, { unitPx: 6, fraction: 0.5, maxPx: 1.5e6, visible: [600, 300, 800, 450] });
    ok('panned off the window, the sharp canvas moves but the coarse night is not drawn again',
      nc.style.left === '55.0000%' && !log.some((c) => c[0] === bc.name && c[1] === 'fillRect'));
    H.paint(L, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    ok('and zoomed back out, the coarse night is put away and its pixels given back', bc.style.display === 'none' && bc.width === 0);
    /* Blended: the night drawn normally, the spill and tints on their own
     * canvas, multiplied into the plan. */
    log.length = 0;
    H.paint(Object.assign({}, L, { compositing: 'blend' }), { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    const on = (c, k) => log.some((x) => x[0] === c.name && x[1] === k);
    ok('blended, the night canvas has the night and its cuts but no tints or spill',
      on(nc, 'fillRect') && !on(nc, 'createLinearGradient') && !nc.style.mixBlendMode);
    ok('and the tints and spill are on their own canvas, multiplied',
      tc.style.display === 'block' && tc.style.mixBlendMode === 'multiply' && on(tc, 'createLinearGradient') && !on(tc, 'fillRect'));
    nc.fire('contextrestored');
    ok('a lost context coming back asks for a redraw with fresh scratch canvases',
      restored === 1 && H.paint(L, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] }) === 'drawn');
    H.clear();
    ok('with nothing to light, every canvas is hidden and holds no pixels', [bc, nc, tc].every((c) => c.style.display === 'none' && c.width === 0 && c.height === 0));
    /* A day host redraws for daylight only, and screens it when blended. */
    const D = LC.host(() => mockCanvas(`d${made++}`, 0, 0), null, 'day');
    const Lday = Object.assign({}, L, { day: { items: [{ kind: 'fill', polys: [sq(0, 0, 50)], colour: '#fff6d8', opacity: 0.2 }] } });
    const first2 = D.paint(Lday, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    const lampOff = D.paint(Object.assign({}, Lday, { tints: [] }), { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    ok('a day host has no tint canvas, and is not redrawn when only the lamps change',
      first2 === 'drawn' && lampOff === 'kept' && Object.keys(D.canvases).join() === 'base,main');
    D.paint(Object.assign({}, Lday, { compositing: 'blend' }), { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 1000, 800] });
    ok('and blended, it screens the plan below', D.canvases.main.style.mixBlendMode === 'screen');
    D.paint(Object.assign({}, Lday, { day: null }), { unitPx: 1, fraction: 0.5, maxPx: 1.5e6 });
    ok('and with no daylight it hides', D.canvases.main.style.display === 'none');
    /* By day a lamp switched on changes the night's light — its tint, and a
     * zone it now lights — but not the daylight, which is not drawn again. */
    {
      const S = require(path.join(ROOT, 'tools', 'make-showcase.js'));
      const when = new Date('2026-09-21T15:30:00Z');
      const at = (lamps) => PS.build(S.project, S.floor, lib, themes.themes.frosted.plan, { states: S.statesFor(Object.assign({}, S.STILL, { when, lampsOn: lamps })),
        boundaries, flooring, when, compositing: 'flat', light: 'data' }).light;
      const off = at([]), on = at(['light.demo_study', 'light.demo_bed_main']);
      const Dh = LC.host(() => mockCanvas(`dd${made++}`, 0, 0), null, 'day');
      const o = { unitPx: 1, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, off.width, off.height] };
      const first = Dh.paint(off, o), second = Dh.paint(on, o);
      /* A zone or room only the night uses (a lamp's, a door's) is not the
       * daylight's either. */
      const third = Dh.paint(Object.assign({}, on, { zones: Object.assign({ lampOnly: { solid: [sq(0, 0, 9)], lobes: [] } }, on.zones),
        rooms: Object.assign({ doorOnly: sq(0, 0, 9) }, on.rooms) }), o);
      ok('by day, lamps switched on do not draw the daylight again, nor does a zone only the night uses',
        first === 'drawn' && second === 'kept' && third === 'kept' && JSON.stringify(off.tints) !== JSON.stringify(on.tints), `${first} ${second} ${third}`);
    }
    /* No 2D context — WebKit past its canvas memory: the host says so and
     * gives its pixels back, so the caller can fall back to the SVG night. */
    const dead = LC.host(() => mockCanvas('dead', 0, 0, true));
    const res = dead.paint(L, { unitPx: 1, fraction: 0.5, maxPx: 1.5e6 });
    ok('a canvas with no 2D context fails the paint and holds no pixels', res === 'failed'
      && Object.values(dead.canvases).every((c) => c.width === 0 && c.style.display === 'none'));
  }
  {
    /* Scratch canvases shrink back and empty when a pass needs less. */
    let k = 0;
    const pool = LC.scratchPool(() => mockCanvas(`p${k++}`, 0, 0));
    pool.size(0, 400, 400); pool.size(1, 400, 400);
    pool.size(0, 100, 100); pool.trim(1);
    ok('scratch canvases shrink when a pass needs a quarter of them, and unused ones are emptied',
      pool.pairs[0].a.width === 100 && pool.pairs[1].a.width === 0 && pool.pairs[1].b.height === 0);
    pool.size(0, 80, 80);
    ok('but are not resized for every small change', pool.pairs[0].a.width === 100);
  }

  /* ---- where the canvas goes, and how fine ---- */
  {
    const whole = LC.viewFor({ sceneW: 1000, sceneH: 800, unitPx: 1, fraction: 0.5, maxPx: 1.5e6 });
    ok('a light canvas covers the whole scene at half the shown resolution when that fits',
      whole.x0 === 0 && whole.y0 === 0 && whole.scale === 0.5 && whole.w === 500 && whole.h === 400);
    const zoomed = LC.viewFor({ sceneW: 1000, sceneH: 800, unitPx: 6, fraction: 0.5, maxPx: 1.5e6, visible: [400, 300, 600, 450] });
    ok('zoomed past the budget it covers what is visible plus a quarter each way',
      zoomed.scale === 3 && zoomed.x0 === 350 && Math.abs(zoomed.y0 - 787 / 3) < 1e-9 && zoomed.sw === 300 && zoomed.w === 900 && zoomed.h === 676
        && Math.abs(zoomed.sh - 676 / 3) < 1e-9 && zoomed.w * zoomed.h <= 1.5e6 * 1.01, JSON.stringify(zoomed));
    const huge = LC.viewFor({ sceneW: 1000, sceneH: 800, unitPx: 40, fraction: 0.5, maxPx: 1.5e6, visible: [0, 0, 600, 600] });
    ok('and gets coarser rather than bigger when even that is over', huge.w * huge.h <= 1.5e6 * 1.01 && huge.scale < 20, JSON.stringify(huge));
    ok('a canvas still serves while it covers the view and is within the re-render step',
      LC.viewHolds(zoomed, Object.assign({}, zoomed, { scale: 4 }), [420, 300, 600, 450], 1.5)
        && !LC.viewHolds(zoomed, Object.assign({}, zoomed, { scale: 4.6 }), [420, 300, 600, 450], 1.5)
        && !LC.viewHolds(zoomed, zoomed, [100, 300, 300, 450], 1.5));
  }
};
