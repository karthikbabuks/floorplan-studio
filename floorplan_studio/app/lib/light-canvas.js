/**
 * light-canvas.js — the night and the lamps' light, drawn into a canvas from
 * `scene.light` (plan-scene.js, `opts.light`) with the SVG mask's own maths:
 *
 *   night   the scrim colour at its strength, everywhere;
 *   cuts    each zone group's lamp fields drawn black into a scratch canvas
 *           (A = 1 - prod(1 - a)), kept where the zone's mask Z is, and taken
 *           out of the night: night x (1 - A Z). A cove held to its room is a
 *           clip and a destination-out per band;
 *   spill   tinted glazing's band, then the tints, drawn over.
 *
 * Ellipses are a unit circle under translate, rotate and scale with a unit
 * radial gradient: SVG's objectBoundingBox gradient. No dependencies and no
 * DOM — canvases are handed in — so it runs in Node against a mock.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightCanvas = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* '#rgb', '#rrggbb', 'rgb()' or 'rgba()' -> [r, g, b]. The scene writes hex;
   * the rest is read too so a colour from anywhere never comes out black.
   * Anything else is black, which is what a cut is anyway. */
  function rgbOf(c) {
    const t = String(c || '').trim();
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
    if (m) {
      const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(t);
    if (m) return [m[1], m[2], m[3]].map((v) => clamp(Math.round(+v), 0, 255));
    return [0, 0, 0];
  }
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${+clamp(a, 0, 1).toFixed(4)})`;

  /* ------------------------------------------------------------ geometry */

  function box() { return [Infinity, Infinity, -Infinity, -Infinity]; }
  function grow(b, x0, y0, x1, y1) {
    if (x0 < b[0]) b[0] = x0; if (y0 < b[1]) b[1] = y0;
    if (x1 > b[2]) b[2] = x1; if (y1 > b[3]) b[3] = y1;
    return b;
  }
  function growEllipse(b, e) {
    const c = Math.cos((e.rot || 0) * RAD), s = Math.sin((e.rot || 0) * RAD);
    const ex = Math.hypot(e.rx * c, e.ry * s), ey = Math.hypot(e.rx * s, e.ry * c);
    return grow(b, e.cx - ex, e.cy - ey, e.cx + ex, e.cy + ey);
  }
  function growPts(b, pts, pad) {
    for (const p of pts || []) grow(b, p[0] - pad, p[1] - pad, p[0] + pad, p[1] + pad);
    return b;
  }
  function shapesBox(shapes) {
    const b = box();
    for (const s of shapes) {
      if (s.kind === 'band') growPts(b, s.pts, s.width / 2 + 1);
      else if (s.kind === 'quad') growPts(b, s.pts, 1);
      else growEllipse(b, s);
    }
    return b;
  }
  function zoneBox(z) {
    const b = box();
    for (const pts of z.solid || []) growPts(b, pts, 0);
    for (const l of z.lobes || []) growEllipse(b, l);
    return b;
  }

  /* ------------------------------------------------------------- drawing */

  /* One outline after another into the current path. Each is wound the same
   * way (the scene sees to it), so a clip of several is their union. */
  function trace(g, list) {
    g.beginPath();
    for (const pts of list) {
      if (!pts || pts.length < 2) continue;
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.closePath();
    }
  }

  /* A radial field: the unit circle, its gradient from the stops. */
  function field(g, s, colour) {
    if (!(s.rx > 0) || !(s.ry > 0)) return;
    const rgb = rgbOf(colour || s.colour);
    g.save();
    g.translate(s.cx, s.cy);
    if (s.rot) g.rotate(s.rot * RAD);
    g.scale(s.rx, s.ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [o, a] of s.stops) gr.addColorStop(clamp(o, 0, 1), rgba(rgb, a));
    g.fillStyle = gr;
    g.globalAlpha = s.opacity == null ? 1 : s.opacity;
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.fill();
    g.restore();
  }

  /* A cove's band: its outline stroked at the band's width. */
  function band(g, s, colour) {
    g.save();
    g.globalAlpha = s.opacity == null ? 1 : s.opacity;
    g.lineWidth = s.width;
    g.lineJoin = 'round';
    g.strokeStyle = rgba(rgbOf(colour || s.colour), 1);
    trace(g, [s.pts]);
    g.stroke();
    g.restore();
  }

  /* A polygon filled along a linear gradient (a side light's reach), or
   * flat when it has none. */
  function quad(g, s) {
    const rgb = rgbOf(s.colour);
    let fill = rgba(rgb, 1);
    if (s.from && s.to && s.stops) {
      fill = g.createLinearGradient(s.from[0], s.from[1], s.to[0], s.to[1]);
      for (const [o, a] of s.stops) fill.addColorStop(clamp(o, 0, 1), rgba(rgb, a));
    }
    g.save();
    g.globalAlpha = s.opacity == null ? 1 : clamp(s.opacity, 0, 1);
    g.fillStyle = fill;
    trace(g, [s.pts]);
    g.fill();
    g.restore();
  }

  function shape(g, s, colour) {
    if (s.kind === 'band') band(g, s, colour);
    else if (s.kind === 'quad') quad(g, s);
    else field(g, s, colour);
  }

  /* A zone's mask into `m`: its lobes, each clipped to the rooms either side
   * of its aperture, then its rooms solid white over them. */
  function zoneMask(m, z) {
    for (const l of z.lobes || []) {
      if (l.clip && !l.clip.length) continue;      // clipped to nothing
      m.save();
      if (l.clip) { trace(m, l.clip); m.clip(); }
      field(m, { cx: l.cx, cy: l.cy, rx: l.rx, ry: l.ry, rot: l.rot, stops: l.stops, opacity: 1 }, '#ffffff');
      m.restore();
    }
    /* One path, not one fill per room: two rooms meeting on a fractional
     * line would each be anti-aliased there and leave a faint seam. Wound
     * one way, the path's non-zero fill is their union. */
    m.fillStyle = '#ffffff';
    m.globalAlpha = 1;
    trace(m, z.solid || []);
    m.fill();
  }

  /* `view` maps scene units onto the canvas: canvas px = (scene - x0) * scale,
   * over a canvas `w` x `h`. */
  function sceneTransform(g, view, dx, dy) {
    g.setTransform(view.scale, 0, 0, view.scale, -view.x0 * view.scale - (dx || 0), -view.y0 * view.scale - (dy || 0));
  }

  /* The device-pixel rectangle of a scene box, inside the canvas. */
  function pixelRect(b, view) {
    const X0 = clamp(Math.floor((b[0] - view.x0) * view.scale), 0, view.w);
    const Y0 = clamp(Math.floor((b[1] - view.y0) * view.scale), 0, view.h);
    const X1 = clamp(Math.ceil((b[2] - view.x0) * view.scale), 0, view.w);
    const Y1 = clamp(Math.ceil((b[3] - view.y0) * view.scale), 0, view.h);
    return { X0, Y0, w: X1 - X0, h: Y1 - Y0 };
  }
  const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

  /* A scratch canvas is reused pass after pass, so what it held outside this
   * group's box is cleared too, a pixel wide: a GPU canvas may sample just
   * past the edge of a copied rectangle. It is never resized here — see
   * `scratchPool`. */
  function prepScratch(c, r, view) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, r.w + 1, r.h + 1);
    sceneTransform(g, view, r.X0, r.Y0);
    return g;
  }

  /* The box a masked group needs, in device px. */
  function maskRect(grp, L, view) {
    const zone = L.zones[grp.zone];
    return zone && grp.shapes.length ? pixelRect(meet(shapesBox(grp.shapes), zoneBox(zone)), view) : null;
  }

  /* Scratch canvases, a pair per masked group. One pair reused group after
   * group drew the night wrong on a GPU canvas (Chrome): a deferred copy out
   * of it was made after a later group had redrawn it, and a column of the
   * night came out half cut. So group i has pair i, all sized before the pass
   * draws (resizing swaps a canvas's buffer too); the pool is kept between
   * passes. `make()` answers a new canvas. */
  function scratchPool(make) {
    const pairs = [];
    const fit = (c, w, h) => {
      /* Grown to fit; shrunk once it is four times what this pass needs, so a
       * zoom out or a smaller floor gives the memory back. */
      if (c.width < w || c.height < h || c.width * c.height > 4 * w * h) { c.width = w; c.height = h; }
    };
    return {
      pairs,
      size(i, w, h) {
        while (pairs.length <= i) pairs.push({ a: make(), b: make() });
        fit(pairs[i].a, w, h);
        fit(pairs[i].b, w, h);
        return pairs[i];
      },
      /* Pairs past `count` are emptied (a zero-size canvas holds no pixels). */
      trim(count) {
        for (let i = count; i < pairs.length; i++) for (const c of [pairs[i].a, pairs[i].b]) if (c.width || c.height) { c.width = 0; c.height = 0; }
      },
    };
  }

  /* Every masked group of a pass, with its box and its own scratch pair. */
  function planScratch(pool, groups, L, view) {
    const plan = new Map();
    let i = 0;
    for (const grp of groups) {
      if (grp.hold !== 'mask') continue;
      const r = maskRect(grp, L, view);
      if (!r || !(r.w > 0 && r.h > 0)) continue;
      plan.set(grp, { r, pair: pool.size(i++, r.w + 1, r.h + 1) });
    }
    pool.trim(i);
    return plan;
  }

  /* A group's shapes held by its zone's exact mask, then put on the canvas
   * with `op`: drawn into scratch `a`, the mask into scratch `b`, `a` kept
   * where `b` is (destination-in), `a` onto the canvas. */
  function masked(g, view, shapes, zone, colour, op, slot) {
    if (!slot) return;
    const { r, pair: scratch } = slot;
    const a = prepScratch(scratch.a, r, view), m = prepScratch(scratch.b, r, view);
    for (const s of shapes) shape(a, s, colour);
    zoneMask(m, zone);
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.globalCompositeOperation = 'destination-in';
    a.globalAlpha = 1;
    a.drawImage(scratch.b, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = op;
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = false;          // a 1:1 copy; nothing to smooth
    g.drawImage(scratch.a, 0, 0, r.w, r.h, r.X0, r.Y0, r.w, r.h);
    g.restore();
  }

  /* One group, held the way it says, drawn with `op`. Cuts are black; tints
   * keep their own colours. */
  function group(g, view, L, grp, op, colour, plan) {
    if (!grp.shapes.length) return;
    if (grp.hold === 'mask') {
      const zone = L.zones[grp.zone];
      if (zone) masked(g, view, grp.shapes, zone, colour, op, plan.get(grp));
      return;
    }
    g.save();
    g.globalCompositeOperation = op;
    if (grp.hold === 'solid') { trace(g, (L.zones[grp.zone] || {}).solid || []); g.clip(); }
    else if (grp.hold === 'room') { trace(g, [L.rooms[grp.room] || []]); g.clip(); }
    for (const s of grp.shapes) shape(g, s, colour);
    g.restore();
  }

  /* Tinted glazing's band: its quad, a linear gradient along its reach. */
  function spill(g, sp) {
    const rgb = rgbOf(sp.colour);
    const gr = g.createLinearGradient(sp.from[0], sp.from[1], sp.to[0], sp.to[1]);
    for (const [o, a] of sp.stops) gr.addColorStop(clamp(o, 0, 1), rgba(rgb, a));
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = clamp(sp.opacity, 0, 1);
    g.fillStyle = gr;
    trace(g, [sp.pts]);
    g.fill();
    g.restore();
  }

  /* The whole night pass into `canvas` (sized to view.w x view.h by the
   * caller). `pool` is a scratchPool(), kept by the caller between passes.
   * `part` draws only some of it: 'night' (the night and its cuts) or
   * 'light' (the spill and the tints, on a clear canvas) — blended, those two
   * go on two canvases. Throws if the canvas has no 2D context. */
  function drawNight(canvas, L, view, pool, part) {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2D context');
    const nightOn = part !== 'light', lightOn = part !== 'night';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    if (nightOn && L && L.night && L.night.strength > 0) {
      g.globalCompositeOperation = 'copy';
      g.fillStyle = L.night.colour;
      g.globalAlpha = clamp(L.night.strength, 0, 1);
      g.fillRect(0, 0, view.w, view.h);
      g.globalAlpha = 1;
    } else {
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, view.w, view.h);
    }
    if (!L) return canvas;
    const lit = nightOn && L.night && L.night.strength > 0;
    const plan = planScratch(pool, (lit ? L.cuts : []).concat(lightOn ? L.tints : []), L, view);
    g.globalCompositeOperation = 'source-over';
    sceneTransform(g, view);
    if (lit) {
      for (const grp of L.cuts) group(g, view, L, grp, 'destination-out', '#000000', plan);
    }
    if (lightOn) {
      for (const sp of L.spill) spill(g, sp);
      for (const grp of L.tints) group(g, view, L, grp, 'source-over', null, plan);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    return canvas;
  }

  /* ---------------------------------------------------------------- day */

  /* The softened side light: the SVG blurs the whole group (its zone edges
   * too) with feGaussianBlur. Here the group is drawn small, halved with
   * smoothing, and scaled back up with smoothing — a cell of 1.7σ, which
   * matched the SVG's blur best in the browser comparison (test/
   * light-browser.html; 1.5σ and 2σ were both further off). No filter
   * (ctx.filter is not in every WebKit), and the small drawing costs next to
   * nothing. */
  function soft(g, view, L, it, pools) {
    const sigma = it.softPx * view.scale;
    const f = Math.max(1, 1.7 * sigma);
    const b = box();
    for (const grp of it.groups) for (const sh of grp.shapes) growPts(b, sh.pts, 3 * it.softPx);
    const vb = meet(b, [view.x0, view.y0, view.x0 + view.w / view.scale, view.y0 + view.h / view.scale]);
    if (!(vb[2] > vb[0] && vb[3] > vb[1])) return;
    const lowScale = view.scale / f;
    /* The small drawing's grid is the plan's, not the window's: anchored
     * where the window happens to start, a hard edge came out softer or
     * sharper from one pan to the next, and the card and the editor could
     * disagree. */
    const gx = Math.floor(vb[0] * lowScale) / lowScale, gy = Math.floor(vb[1] * lowScale) / lowScale;
    const lw = Math.max(1, Math.ceil((vb[2] - gx) * lowScale) + 1), lh = Math.max(1, Math.ceil((vb[3] - gy) * lowScale) + 1);
    /* Drawn at half the cell first and halved with smoothing (an even 2x2
     * average), then scaled up: two gentle steps instead of one coarse one,
     * so where an edge falls within a cell matters much less. */
    const lv = { scale: lowScale * 2, x0: gx, y0: gy, w: lw * 2, h: lh * 2 };
    const pair = pools.low.size(0, lv.w, lv.h);
    const fine = pair.a, coarse = pair.b;
    const plan = planScratch(pools.mask, it.groups, L, lv);
    const lg = fine.getContext('2d'), cg = coarse.getContext('2d');
    if (!lg || !cg) throw new Error('no 2D context');
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.globalCompositeOperation = 'source-over';
    lg.globalAlpha = 1;
    lg.clearRect(0, 0, fine.width, fine.height);
    sceneTransform(lg, lv);
    for (const grp of it.groups) group(lg, lv, L, grp, 'source-over', null, plan);
    cg.setTransform(1, 0, 0, 1, 0, 0);
    cg.globalCompositeOperation = 'copy';
    cg.globalAlpha = 1;
    cg.imageSmoothingEnabled = true;
    cg.drawImage(fine, 0, 0, lv.w, lv.h, 0, 0, lw, lh);
    cg.globalCompositeOperation = 'source-over';
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    g.drawImage(coarse, 0, 0, lw, lh, (gx - view.x0) * view.scale, (gy - view.y0) * view.scale, lw * f, lh * f);
    g.restore();
  }

  /* The daylight pass into `canvas`: the sun patches (each held to its
   * room, the far edge faded), the even fills, then the softened side light,
   * in the SVG's order. `pools` is { mask, low }, two scratchPools. `o`
   * (quality.js): `soft: false` draws the side light without softening (its
   * resolution is all the softening it gets), `fade: false` the sun patches
   * without their faded far edge. */
  function drawDay(canvas, L, view, pools, o) {
    const soften = !o || o.soft !== false, fadeOn = !o || o.fade !== false;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2D context');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, view.w, view.h);
    if (!L || !L.day) return canvas;
    sceneTransform(g, view);
    for (const it of L.day.items) {
      if (it.kind === 'patch') {
        g.save();
        const room = L.rooms[it.room];
        if (room) { trace(g, [room]); g.clip(); }
        const fade = fadeOn && it.fade;
        quad(g, { pts: it.pts, colour: it.colour, opacity: it.opacity,
          from: fade && fade.from, to: fade && fade.to, stops: fade ? [[0, 1], [1, 0]] : null });
        g.restore();
      } else if (it.kind === 'fill') {
        g.save();
        g.globalAlpha = clamp(it.opacity, 0, 1);
        g.fillStyle = rgba(rgbOf(it.colour), 1);
        trace(g, it.polys);
        g.fill();
        g.restore();
      } else if (it.kind === 'soft') {
        if (soften) soft(g, view, L, it, pools);
        else {
          const plan = planScratch(pools.mask, it.groups, L, view);
          for (const grp of it.groups) group(g, view, L, grp, 'source-over', null, plan);
        }
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }

  /* ---------------------------------------------------------- resolution */

  /* Where a light canvas goes and how fine it is.
   *
   *   sceneW, sceneH   the scene in scene units
   *   unitPx           device px per scene unit as shown (CSS zoom x dpr)
   *   fraction         of that to draw at (a light is soft; half is plenty)
   *   maxPx            the most pixels one canvas may have
   *   visible          [x0, y0, x1, y1] in scene units, the part on screen
   *
   * The whole scene when it fits the budget; otherwise the visible part plus
   * a quarter of it again each way, clipped to the scene. Then, if even that
   * is over budget, coarser. */
  function viewFor(o) {
    const W = Math.max(1, o.sceneW), H = Math.max(1, o.sceneH);
    let scale = Math.max(1e-3, o.unitPx * (o.fraction == null ? 0.5 : o.fraction));
    const maxPx = o.maxPx || 1.5e6;
    let x0 = 0, y0 = 0, x1 = W, y1 = H;
    if (W * H * scale * scale > maxPx && o.visible) {
      const [vx0, vy0, vx1, vy1] = o.visible;
      const mx = (vx1 - vx0) * 0.25, my = (vy1 - vy0) * 0.25;
      x0 = clamp(vx0 - mx, 0, W); y0 = clamp(vy0 - my, 0, H);
      x1 = clamp(vx1 + mx, 0, W); y1 = clamp(vy1 + my, 0, H);
      if (!(x1 > x0 && y1 > y0)) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area * scale * scale > maxPx) scale = Math.sqrt(maxPx / area);
    const whole = x0 === 0 && y0 === 0 && x1 === W && y1 === H;
    if (!whole) {
      /* A window starts on a whole canvas pixel and spans whole pixels, so
       * the canvas is shown at exactly its own size and its edge lies where
       * the base's hole is cut. */
      x0 = Math.floor(x0 * scale) / scale; y0 = Math.floor(y0 * scale) / scale;
      const w = Math.max(1, Math.ceil((x1 - x0) * scale)), h = Math.max(1, Math.ceil((y1 - y0) * scale));
      return { scale, x0, y0, w, h, sw: w / scale, sh: h / scale };
    }
    return {
      scale, x0, y0,
      w: Math.max(1, Math.ceil((x1 - x0) * scale)), h: Math.max(1, Math.ceil((y1 - y0) * scale)),
      sw: x1 - x0, sh: y1 - y0,
    };
  }

  /* Whether a canvas drawn for `had` still serves `want`: it covers the
   * visible part, and its resolution is within `rezoom` of the ideal. */
  function viewHolds(had, want, visible, rezoom) {
    if (!had) return false;
    if (visible) {
      const e = 1e-6;
      if (visible[0] < had.x0 - e || visible[1] < had.y0 - e
        || visible[2] > had.x0 + had.sw + e || visible[3] > had.y0 + had.sh + e) return false;
    }
    const k = want.scale / had.scale;
    return k <= (rezoom || 1.5) && k >= 1 / (rezoom || 1.5);
  }

  /* ---------------------------------------------------------------- host
   *
   * The light canvases of one plan, for the card and the editor alike:
   *
   *   base   a coarse night over the WHOLE plan (at most `baseMaxPx`), shown
   *          only while the sharp one covers part of it, with a hole cut
   *          where the sharp one is — so a pan or a pinch never shows a
   *          strip of plan with no night until the view settles;
   *   main   the light at the shown resolution, over the plan or the window
   *          of it on screen; at night, flat, the spill and tints too;
   *   tint   blended only: the spill and tints on their own, multiplied into
   *          the plan below (mix-blend-mode), as the SVG multiplies them.
   *
   * `pass` 'day' makes it the daylight's instead (drawDay): a base and a
   * main canvas, screened into the plan when blended, and drawn again only
   * when the daylight changes. Anything else is the night's.
   *
   * `paint(L, o)` draws what changed and answers 'drawn', 'kept' or 'failed'
   * — the last when the browser gave no 2D context (WebKit past its canvas
   * memory) or drawing threw; the caller then falls back to the SVG night.
   * The caller puts `elements` in its stack, in order, inside the box the
   * plan fills; each is placed in percent of it. `make()` answers a canvas;
   * `onRestore()` is called when a lost context comes back. */
  function host(make, onRestore, pass) {
    const day = pass === 'day';
    const els = day ? { base: make(), main: make() } : { base: make(), main: make(), tint: make() };
    const pools = {};
    const fresh = () => { for (const k of Object.keys(els)) pools[k] = day ? { mask: scratchPool(make), low: scratchPool(make) } : scratchPool(make); };
    fresh();
    let sig = null, view = null, baseSig = null, baseView = null;
    for (const [k, c] of Object.entries(els)) {
      /* A new canvas is 300 x 150 pixels until told otherwise: none until used. */
      c.width = 0; c.height = 0;
      c.setAttribute && c.setAttribute('aria-hidden', 'true');
      if (c.style) { c.style.position = 'absolute'; c.style.pointerEvents = 'none'; c.style.display = 'none'; }
      if (c.addEventListener) {
        c.addEventListener('contextlost', (ev) => { ev.preventDefault(); sig = null; baseSig = null; });
        c.addEventListener('contextrestored', () => {
          /* Every canvas, scratch included, may have lost what it held. */
          fresh(); sig = null; baseSig = null; view = null;
          if (onRestore) onRestore();
        });
      }
      c.dataset && (c.dataset.light = `${day ? 'day' : 'night'}-${k}`);
    }
    /* What this pass draws from, as one string: it is drawn again only when
     * that changes. */
    let opt = {};
    /* The daylight's key holds only the zones and rooms its own items use: a
     * lamp lighting a new zone, or a door opening another, changes the
     * night's, not the day's. */
    const dayRefs = (L) => {
      const zones = {}, rooms = {};
      for (const it of (L.day && L.day.items) || []) {
        if (it.room) rooms[it.room] = L.rooms[it.room];
        for (const g of it.groups || []) if (g.zone) zones[g.zone] = L.zones[g.zone];
      }
      return [zones, rooms];
    };
    const sigOf = (L) => JSON.stringify(day ? [L.compositing, L.day, dayRefs(L), opt.soft !== false, opt.fade !== false]
      : [L.compositing, L.night, L.cuts, L.spill, L.tints, L.zones, L.rooms]);
    const drawInto = (c, L, v, pool, part) => (day ? drawDay(c, L, v, pool, opt) : drawNight(c, L, v, pool, part));
    const show = (c, on) => { if (c.style) c.style.display = on ? 'block' : 'none'; };
    const pct = (a, b) => `${(100 * a / b).toFixed(4)}%`;
    const place = (c, v, L) => {
      if (c.width !== v.w) c.width = v.w;
      if (c.height !== v.h) c.height = v.h;
      if (!c.style) return;
      c.style.left = pct(v.x0, L.width); c.style.top = pct(v.y0, L.height);
      c.style.width = pct(v.sw, L.width); c.style.height = pct(v.sh, L.height);
    };
    /* A hidden layer can still hold several screenfuls of scratch pixels.
     * Give them back together when zoom or lighting drops the layer. */
    const release = (key) => {
      const c = els[key], p = pools[key];
      if (c.width || c.height) { c.width = 0; c.height = 0; }
      show(c, false);
      if (day) { p.mask.trim(0); p.low.trim(0); }
      else p.trim(0);
    };
    const api = {
      elements: Object.values(els),
      canvases: els,
      paint(L, o) {
        opt = o || {};
        const tinted = !day && L && (L.spill.length || L.tints.length);
        if (!L || (day ? !L.day : !tinted && !(L.night && L.night.strength > 0))) {
          api.clear();
          return 'kept';
        }
        const blend = L.compositing === 'blend';
        const want = viewFor({ sceneW: L.width, sceneH: L.height, unitPx: o.unitPx, fraction: o.fraction,
          maxPx: o.maxPx, visible: o.visible });
        const s = sigOf(L);
        const holds = viewHolds(view, want, o.visible, o.rezoom || 1.5);
        try {
          if (o.force || s !== sig || !holds) {
            /* The same light at a view that still serves is not redrawn; a
             * new light keeps the canvas where it is, so nothing resizes. */
            const v = holds && !o.force ? view : want;
            place(els.main, v, L);
            drawInto(els.main, L, v, pools.main, blend ? 'night' : 'all');
            /* Blended, daylight screens the plan below, as the SVG does. */
            if (day && els.main.style) els.main.style.mixBlendMode = blend ? 'screen' : '';
            show(els.main, true);
            if (day) { /* no tint canvas */ } else if (blend && tinted) {
              place(els.tint, v, L);
              drawNight(els.tint, L, v, pools.tint, 'light');
              if (els.tint.style) els.tint.style.mixBlendMode = 'multiply';
              show(els.tint, true);
            } else release('tint');
            view = v;
          }
          const windowed = view.sw < L.width - 1e-6 || view.sh < L.height - 1e-6;
          if (windowed) {
            if (s !== baseSig || !baseView) {
              const bv = viewFor({ sceneW: L.width, sceneH: L.height, unitPx: o.unitPx, fraction: o.fraction, maxPx: o.baseMaxPx || 2e5 });
              place(els.base, bv, L);
              drawInto(els.base, L, bv, pools.base, blend ? 'night' : 'all');
              if (day && els.base.style) els.base.style.mixBlendMode = blend ? 'screen' : '';
              baseSig = s; baseView = bv;
            }
            /* The hole the sharp canvas fills, in percent of the plan, edge
             * for edge: overlapping, the two nights doubled into a dark frame
             * round the window (a light one by day). The window is snapped to
             * whole canvas pixels (viewFor), so the sharp canvas is not
             * stretched and its edge is where the hole's is. */
            if (els.base.style) {
              const x0 = pct(view.x0, L.width), y0 = pct(view.y0, L.height);
              const x1 = pct(view.x0 + view.sw, L.width), y1 = pct(view.y0 + view.sh, L.height);
              const clip = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0})`;
              els.base.style.clipPath = clip;
              els.base.style.webkitClipPath = clip;
            }
            show(els.base, true);
          } else if (baseView || els.base.width) { release('base'); baseView = null; baseSig = null; }
          const drew = s !== sig || !holds || o.force;
          sig = s;
          return drew ? 'drawn' : 'kept';
        } catch (e) {
          api.release();
          return 'failed';
        }
      },
      /* Nothing to light (no floor, no daylight at night, no night by day):
       * hidden, its pixels given back, and drawn afresh next time. */
      clear() { api.release(); },
      /* Gone for good (a floor switched, a failure): every pixel given back. */
      release() {
        for (const k of Object.keys(els)) release(k);
        sig = null; baseSig = null; view = null; baseView = null;
      },
      /* Drawn again in full next time (a fresh shell, a new size). */
      reset() { sig = null; view = null; baseSig = null; baseView = null; },
      get view() { return view; },
    };
    return api;
  }

  return { drawNight, drawDay, scratchPool, host, viewFor, viewHolds, rgbOf };
}));
