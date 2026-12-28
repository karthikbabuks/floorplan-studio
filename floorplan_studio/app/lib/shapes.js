/**
 * shapes.js — how things actually look.
 *
 * Two registries:
 *
 *   FURNITURE  plan-view outlines drawn from the object's real footprint. A bed
 *              gets pillows and a turned-down duvet, a hob gets four burners, a
 *              WC gets a cistern. The point is recognition at a glance without
 *              reading a label.
 *
 *   ICONS      device glyphs as drawn PATHS, never Unicode characters. Inside
 *              an <svg>, characters like ⏻ ⛶ ◈ fall back to tofu boxes on
 *              Windows and Android — that is a real, reported failure in the
 *              hand-written version of this plan, not a theoretical one. A path
 *              renders identically everywhere. Recolouring one must set stroke
 *              AND fill, which is why every icon returns a flat node list rather
 *              than a pre-styled group.
 *
 * Every drawer receives feet and returns scene nodes in pixels. Adding a shape
 * is adding one function and one library entry; nothing else changes.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Shapes = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

  function blossomColour(c) {
    const value = c.p.flowerColor;
    const resolved = typeof value === 'string' && value.startsWith('@') ? (c.t || {})[value.slice(1)] : value;
    return resolved === 'transparent' ? resolved : schemeColour(resolved, '#e88baf');
  }

  // Separate petals and centres stay legible when a flowering crown is small.
  function blossom(nodes, x, y, r, fill) {
    for (let i = 0; i < 5; i++) {
      const a = (i * 72 - 90) * Math.PI / 180;
      nodes.push({ tag: 'circle', attrs: { cx: x + Math.cos(a) * r * 0.53, cy: y + Math.sin(a) * r * 0.53, r: r * 0.48, fill } });
    }
    nodes.push({ tag: 'circle', attrs: { cx: x, cy: y, r: r * 0.28, fill: fill === 'transparent' ? fill : '#f5cf61' } });
  }

  /* ------------------------------------------------------------- furniture */

  /* Draw in a small integer coordinate system. One path per layer keeps
   * groups of trees cheap even when their outlines are quite intricate.
   * The seed comes from the item id so moving a tree preserves its crown. */
  function canopy(c, variant) {
    const rnd = c.random || (() => 0.5);
    const n = [], pine = variant === 'pine';
    const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
    const transform = `translate(${cx} ${cy}) scale(${c.W / 200} ${c.H / 200})`;
    const path = (d, fill, opacity, extra) => n.push({ tag: 'path', attrs: { d, transform, fill, opacity, ...extra } });
    const pt = (x, y, r, a) => `${Math.round(x + r * Math.cos(a))} ${Math.round(y + r * Math.sin(a))}`;
    const spray = (x, y, r, lobes) => {
      const turn = rnd() * 6.28, step = 2 * Math.PI / lobes;
      const start = pt(x, y, r * 0.77, turn);
      let d = 'M' + start;
      for (let i = 0; i < lobes; i++) {
        const a = turn + i * step;
        const tip = pt(x, y, r * (0.89 + rnd() * 0.11), a + step * 0.56);
        const next = i + 1 === lobes ? start : pt(x, y, r * (0.65 + rnd() * 0.2), a + step);
        d += pine ? 'L' + tip + ' ' + next : 'Q' + tip + ' ' + next;
      }
      return d + 'Z';
    };
    const base = spray(0, 0, 100, pine ? 38 : 24);
    if (c.relief) path(base, '#152816', 0.22, { transform: transform + ' translate(6 9)', stroke: '#152816', 'stroke-width': 6 });
    path(base, c.fill, 1, { stroke: c.line, 'stroke-width': 2 });
    path(base, c.relief ? 'url(#fpsCrown)' : c.line, c.relief ? 1 : 0.28);
    if (pine) {
      // Tiered, tapering shoots, with a narrow lit edge on each branch.
      for (const [radius, count] of [[94, 16], [68, 13], [42, 9]]) {
        let branches = '', edges = '';
        for (let i = 0; i < count; i++) {
          const a = (i + rnd() * 0.48) * 2 * Math.PI / count, len = radius * (0.82 + 0.18 * rnd());
          const tip = pt(0, 0, len, a), left = pt(0, 0, len * 0.42, a - 0.45);
          branches += 'M0 0L' + left + ' ' + tip + ' ' + pt(0, 0, len * 0.42, a + 0.45) + 'Z';
          edges += 'M0 0L' + left + ' ' + tip + 'Z';
        }
        path(branches, c.line, 0.68);
        path(edges, '#c8df9e', 0.42);
      }
      return n;
    }
    const count = { broadleaf: 8, spreading: 11, columnar: 5, fruit: 7, weeping: 9 }[variant] || 6;
    let shade = '', tips = '', glints = '';
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / count + rnd() * 0.25;
      const r = (variant === 'spreading' ? 29 : 37) + rnd() * 6;
      const x = variant === 'columnar' ? 0 : Math.cos(a) * (94 - r);
      const y = variant === 'columnar' ? i * 26 - 52 : Math.sin(a) * (94 - r);
      shade += spray(x, y, r, 9);
      tips += spray(x - 4, y - 6, r * 0.76, 9);
      if (c.relief) for (let j = 0; j < 5; j++) {
        const u = pt(x - 7, y - 9, rnd() * r * 0.68, rnd() * 6.28);
        glints += 'M' + u + 'q1 -6 8 -5q-2 6 -8 5Z';
      }
    }
    path(shade, c.fill, 0.85);
    path(tips, '#dded8e', 0.22);
    path(spray(-6, -9, 56, 16), c.fill, 1);
    if (c.relief) {
      path(base, 'url(#fpsCrown)', 0.94);
      path(glints, '#fffbbc', 0.38);
    }
    if (variant === 'weeping') {
      let tendrils = '';
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12;
        tendrils += 'M' + pt(0, 0, 18, a) + 'Q' + pt(0, 0, 62, a + 0.24) + ' ' + pt(0, 0, 87, a);
      }
      path(tendrils, 'none', 0.55, { stroke: c.line, 'stroke-width': 2 });
    }
    if (variant === 'fruit' || variant === 'flowering') {
      const fruit = variant === 'fruit', value = c.p.fruitColor;
      const color = schemeColour(typeof value === 'string' && value.startsWith('@') ? (c.t || {})[value.slice(1)] : value, '#e6a33a');
      const r = Math.min(c.W, c.H) / 2;
      for (let i = 0; i < (fruit ? 13 : 7); i++) {
        const a = i * 2.4, rr = 0.24 + i % 3 * 0.2;
        const x = cx + Math.cos(a) * rr * c.W / 2, y = cy + Math.sin(a) * rr * c.H / 2;
        if (fruit) n.push({ tag: 'circle', attrs: { cx: x, cy: y, r: r * 0.055, fill: color, stroke: c.line, 'stroke-width': 0.7 } });
        else blossom(n, x, y, r * 0.1, blossomColour(c));
      }
    }
    return n;
  }

  function gardenLook(c, tree) {
    const v = c.p.variant, n = [];
    const X = x => c.X + (x + 1) * c.W / 2;
    const Y = y => c.Y + (y + 1) * c.H / 2;
    const R = Math.min(c.W, c.H) / 2;
    const circle = (x, y, r, fill = c.fill, opacity = 1) => n.push({ tag: 'circle', attrs: { cx: X(x), cy: Y(y), r: r * R, fill, stroke: c.line, 'stroke-width': 0.7, opacity } });
    const path = (d, fill = 'none', opacity = 1, width = 0.8) => n.push({ tag: 'path', attrs: { d, fill, stroke: c.line, 'stroke-width': width, opacity, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } });
    const leaf = (x, y, a, len, spread, opacity = 0.9) => {
      const dx = Math.cos(a), dy = Math.sin(a), px = -dy * spread, py = dx * spread;
      path(`M ${X(x)} ${Y(y)} Q ${X(x + dx * len * 0.4 + px)} ${Y(y + dy * len * 0.4 + py)} ${X(x + dx * len)} ${Y(y + dy * len)} Q ${X(x + dx * len * 0.4 - px)} ${Y(y + dy * len * 0.4 - py)} ${X(x)} ${Y(y)} Z`, c.fill, opacity);
      path(`M ${X(x)} ${Y(y)} L ${X(x + dx * len * 0.88)} ${Y(y + dy * len * 0.88)}`, 'none', 0.48, 0.5);
    };
    const crown = (x, y, rx, ry, phase = 0, fill = c.fill, opacity = 1) => {
      const pts = Array.from({ length: 16 }, (_, i) => {
        const a = i * Math.PI / 8, wobble = 0.88 + 0.1 * Math.sin(i * 2.4 + phase);
        return [X(x + Math.cos(a) * rx * wobble), Y(y + Math.sin(a) * ry * wobble)];
      });
      let d = `M ${(pts[15][0] + pts[0][0]) / 2} ${(pts[15][1] + pts[0][1]) / 2}`;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        d += ` Q ${p[0]} ${p[1]} ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2}`;
      }
      path(d + ' Z', fill, opacity);
    };
    if (tree && v === 'bare') {
      for (let i = 0; i < 9; i++) {
        const a = i * 2 * Math.PI / 9, dx = Math.cos(a), dy = Math.sin(a);
        path(`M ${X(0)} ${Y(0)} Q ${X(Math.cos(a + 0.2) * 0.45)} ${Y(Math.sin(a + 0.2) * 0.45)} ${X(dx * 0.91)} ${Y(dy * 0.91)}`, 'none', 1, 1.4);
        for (const sign of [-1, 1]) path(`M ${X(dx * 0.51)} ${Y(dy * 0.51)} L ${X(Math.cos(a + sign * 0.35) * 0.82)} ${Y(Math.sin(a + sign * 0.35) * 0.82)}`, 'none', 0.8);
      }
      circle(0, 0, 0.08, c.line);
      return n;
    }
    if (tree && ['coconut', 'fan_palm', 'banana'].includes(v)) {
      const count = v === 'fan_palm' ? 14 : v === 'banana' ? 7 : 9;
      for (let i = 0; i < count; i++) {
        const a = i * 2 * Math.PI / count;
        if (v === 'fan_palm') {
          const b = a + 0.35;
          path(`M ${X(0)} ${Y(0)} L ${X(Math.cos(a) * 0.88)} ${Y(Math.sin(a) * 0.88)} Q ${X(Math.cos((a + b) / 2) * 0.99)} ${Y(Math.sin((a + b) / 2) * 0.99)} ${X(Math.cos(b) * 0.88)} ${Y(Math.sin(b) * 0.88)} Z`, c.fill, i % 2 ? 0.7 : 0.95);
        } else {
          leaf(0, 0, a, 0.86 + i % 2 * 0.08, v === 'banana' ? 0.3 : 0.15);
          for (let k = 2; k < 7; k++) {
            const r = k * 0.11;
            const s = (v === 'banana' ? 0.12 : 0.09) * Math.sin(r * Math.PI);
            path(`M ${X(Math.cos(a) * r - Math.sin(a) * s)} ${Y(Math.sin(a) * r + Math.cos(a) * s)} L ${X(Math.cos(a) * (r + 0.06))} ${Y(Math.sin(a) * (r + 0.06))} L ${X(Math.cos(a) * r + Math.sin(a) * s)} ${Y(Math.sin(a) * r - Math.cos(a) * s)}`, 'none', 0.6, 0.5);
          }
        }
      }
      if (v === 'coconut') for (let i = 0; i < 3; i++) circle(Math.cos(i * 2.1) * 0.1, Math.sin(i * 2.1) * 0.1, 0.075, '#997347');
      else circle(0, 0, 0.07, c.line);
      return n;
    }
    if (tree && v === 'bamboo') {
      for (let j = 0; j < 7; j++) {
        const a = j * 2.4, x = Math.cos(a) * 0.42, y = Math.sin(a) * 0.42;
        for (let i = 0; i < 5; i++) leaf(x, y, i * 1.25 + j, 0.36, 0.065, 0.7 + j % 2 * 0.2);
        circle(x, y, 0.045, '#b3bd70');
      }
      return n;
    }
    if (!tree && ['aloe', 'snake_plant', 'ornamental_grass'].includes(v)) {
      const count = v === 'ornamental_grass' ? 28 : v === 'aloe' ? 12 : 7;
      for (let i = 0; i < count; i++) {
        const a = i * 2.4, len = 0.5 + i % 4 * 0.14;
        leaf(0, 0, a, len, v === 'ornamental_grass' ? 0.035 : v === 'aloe' ? 0.12 : 0.075, 0.65 + i % 3 * 0.12);
      }
      circle(0, 0, 0.07, c.line);
      return n;
    }
    if (!tree && v === 'cactus') {
      for (const [x,y,r] of [[-0.35,0.3,0.25],[0.38,0.22,0.23],[0,-0.13,0.56]]) {
        circle(x,y,r);
        for (let i = 0; i < 12; i++) {
          const a = i * Math.PI / 6;
          path(`M ${X(x + Math.cos(a) * r * 0.2)} ${Y(y + Math.sin(a) * r * 0.2)} L ${X(x + Math.cos(a) * r * 0.84)} ${Y(y + Math.sin(a) * r * 0.84)}`, 'none', 0.7, 0.6);
        }
        blossom(n, X(x), Y(y), R * r * 0.19, blossomColour(c));
      }
      return n;
    }
    if (!tree && ['hedge', 'flower_bed'].includes(v)) {
      for (let j = 0; j < 2; j++) for (let i = 0; i < 5; i++) {
        const x = -0.73 + i * 0.36, y = j ? 0.34 : -0.34;
        crown(x,y,0.24,0.48,i + j);
        if (v === 'flower_bed') blossom(n,X(x),Y(y),R * 0.16,blossomColour(c));
        else leaf(x,y,i * 1.8,0.2,0.08,0.5);
      }
      return n;
    }
    if (!tree && v === 'lotus') {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26;
        circle(Math.cos(a) * 0.47,Math.sin(a) * 0.47,0.31,c.fill,0.8);
        path(`M ${X(Math.cos(a) * 0.47)} ${Y(Math.sin(a) * 0.47)} L ${X(Math.cos(a) * 0.72)} ${Y(Math.sin(a) * 0.72)}`, 'none',0.65);
      }
      blossom(n,X(0),Y(0),R * 0.37,blossomColour(c));
      blossom(n,X(0),Y(0),R * 0.22,blossomColour(c));
      return n;
    }
    if (!tree && v === 'bonsai') {
      n.push({tag:'rect',attrs:{x:X(-0.7),y:Y(-0.5),width:c.W * 0.7,height:c.H * 0.5,rx:R * 0.16,fill:'#a7876a',stroke:c.line,'stroke-width':1}});
      path(`M ${X(-0.3)} ${Y(0.27)} Q ${X(0.37)} ${Y(0.3)} ${X(0.08)} ${Y(-0.38)}`, 'none',1,3);
      for (const [x,y,rx,ry] of [[-0.35,0.06,0.38,0.3],[0.36,-0.15,0.4,0.35],[-0.08,-0.46,0.38,0.32]]) crown(x,y,rx,ry);
      return n;
    }
    return null;
  }

  /* ctx = { x, y, w, h, P, t (theme), p (props), fill, line, rot } */
  function frame(c, extra) {
    return Object.assign({ x: c.X, y: c.Y, width: c.W, height: c.H, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 }, extra || {});
  }

  // The bowl tint sits over the chosen porcelain. Outline-only plans and
  // thumbnails keep their simple symbols and need no gradient definitions.
  const hasFinish = c => c.relief && c.fill && c.fill !== 'none' && c.fill !== 'transparent';
  const chromeFinish = 'url(#fpsChrome)';
  const bowlFinish = 'url(#fpsBowl)';

  function bathTap(n, c, x, y, reach, r) {
    n.push(
      mk('circle', { cx: x, cy: y, r, fill: chromeFinish, stroke: c.line, 'stroke-width': 0.6 }),
      mk('rect', { x: x - r * 0.52, y: Math.min(y, y + reach) - r * 0.32,
        width: r * 1.04, height: Math.abs(reach) + r * 0.64, rx: r * 0.3,
        fill: chromeFinish, stroke: '#425667', 'stroke-width': r * 0.09 }),
      mk('circle', { cx: x, cy: y, r: r * 0.59, fill: '#eff8ff', opacity: 0.75 })
    );
  }

  function bathWaste(n, c, cx, cy, r) {
    n.push(
      mk('circle', { cx, cy, r, fill: chromeFinish, stroke: c.line, 'stroke-width': 0.5 }),
      mk('circle', { cx, cy, r: r * 0.51, fill: '#384b5a', opacity: 0.82 })
    );
  }

  function bathScreen(n, c, d) {
    const width = Math.min(c.W, c.H) * 0.042;
    const edge = (stroke, weight, opacity) => mk('path', { d, fill: 'none', stroke,
      'stroke-width': width * weight, 'stroke-linecap': 'round', opacity });
    n.push(edge(c.line, 1.32, 0.8), edge('#78c7df', 1, 0.84), edge('#f6ffff', 0.38, 0.9));
  }

  function bathRose(n, c, cx, cy, r, wallX) {
    n.push(
      mk('line', { x1: wallX, y1: cy, x2: cx, y2: cy, stroke: '#849ba8', 'stroke-width': r * 0.52 }),
      mk('circle', { cx, cy, r, fill: chromeFinish, stroke: c.line, 'stroke-width': 0.7 }),
      mk('circle', { cx, cy, r: r * 0.75, fill: '#e7f2f6', opacity: 0.77 }),
      mk('circle', { cx, cy, r: r * 0.51, fill: 'none', stroke: '#516978', 'stroke-width': r * 0.17,
        'stroke-linecap': 'round', 'stroke-dasharray': [r * 0.04, r * 0.36].join(' ') })
    );
  }

  const sofaSeats = c => Math.max(1, Math.min(32, Math.round(num(c.p.seats, (c.p.w || 6) / 2.2))));

  // Position panels in fractions of the casing. Keep radii and stroke widths
  // proportional to the short axis on shallow appliances.
  function furniturePanel(c, x, y, w, h, fill, extra) {
    const u = Math.min(c.W, c.H);
    return mk('rect', { x: c.X + c.W * x, y: c.Y + c.H * y, width: c.W * w, height: c.H * h,
      rx: u * 0.05, fill, stroke: c.line, 'stroke-width': Math.min(1, u * 0.04), ...extra });
  }

  function kitchenGlass(n, c, x, y, w, h) {
    const glass = furniturePanel(c, x, y, w, h, hasFinish(c) ? '#263a47' : 'none');
    n.push(glass);
    if (hasFinish(c)) {
      n.push(mk('rect', { ...glass.attrs, fill: 'url(#fpsLens)', stroke: 'none', opacity: 0.72 }));
      const { x: left, y: top, width, height } = glass.attrs;
      n.push(mk('path', { d: `M${left + width * 0.37} ${top}h${width * 0.22}l${-width * 0.32} ${height}h${-width * 0.2}Z`,
        fill: '#eefbff', opacity: 0.13 }));
    }
  }

  function kitchenBowl(n, c, x, y, width, height) {
    const u = Math.min(width, height), cx = x + width / 2;
    const rim = { x, y, width, height, rx: u * 0.16, stroke: c.line, 'stroke-width': Math.min(1, u * 0.045) };
    if (!hasFinish(c)) {
      n.push(mk('rect', { ...rim, fill: 'none' }), dot(c, cx, y + height * 0.57, u * 0.07, c.line),
        mk('path', { d: `M${cx} ${y - u * 0.12}v${u * 0.34}`, stroke: c.line, 'stroke-width': u * 0.085, 'stroke-linecap': 'round' }));
      return;
    }
    const bowl = { x: x + u * 0.05, y: y + u * 0.05, width: width - u * 0.1,
      height: height - u * 0.1, rx: u * 0.12, stroke: 'none' };
    n.push(mk('rect', { ...rim, fill: chromeFinish }),
      mk('rect', { ...bowl, fill: '#e7f0f3' }), mk('rect', { ...bowl, fill: bowlFinish }));
    bathWaste(n, c, cx, y + height * 0.59, u * 0.095);
    bathTap(n, c, cx, y - u * 0.105, u * 0.36, u * 0.094);
  }

  // A percentage grid keeps the equipment's small fittings aligned when
  // resized. Round details use the shorter side so balls stay circular.
  function leisureParts(c, turn = false) {
    const transform = turn
      ? `translate(${c.X + c.W} ${c.Y}) rotate(90) scale(${c.H / 100} ${c.W / 100})`
      : `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
    const path = (d, fill, stroke = 'none', width = 0, opacity = 1) => mk('path', {
      d, transform, fill, stroke, 'stroke-width': width, opacity, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    });
    const line = (d, stroke, width, opacity) => path(d, 'none', stroke, width, opacity);
    const rect = (x, y, width, height, rx, fill, stroke = 'none') => mk('rect', {
      x, y, width, height, rx, transform, fill, stroke, 'stroke-width': 1.6,
    });
    const circle = (x, y, radius, fill, stroke = 'none') => mk('circle', {
      cx: c.X + c.W * (turn ? 100 - y : x) / 100, cy: c.Y + c.H * (turn ? x : y) / 100,
      r: Math.min(c.W, c.H) * radius / 100, fill, stroke, 'stroke-width': 0.7,
    });
    return { path, line, rect, circle };
  }

  const FURNITURE = {
    rect: (c) => [{ tag: 'rect', attrs: frame(c, { rx: num(c.p.radius, 0) }) }],

    /* Mattress, turned-down duvet, and pillows on the head end. `faces` names
     * the wall the pillows sit against, which is how a bed's orientation is
     * actually described out loud. */
    bed(c) {
      const faces = c.p.faces || 's';
      const vertical = faces === 'n' || faces === 's';
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 4 }) }];
      const w = vertical ? c.W : c.H, h = vertical ? c.H : c.W;
      const angle = { n: 0, w: -90, e: 90, s: 180 }[faces] || 0;
      const transform = `translate(${c.X + c.W / 2} ${c.Y + c.H / 2}) rotate(${angle}) translate(${-w / 2} ${-h / 2})`;
      const fabric = (x, y, width, height, fill, opacity) => n.push({ tag: 'rect', attrs: {
        x, y, width, height, transform, rx: Math.min(width, height) * 0.15, fill, opacity,
      } });
      const pillows = w < c.P.S(4.2) ? 1 : 2;
      const pw = w * 0.9 / pillows;
      for (let i = 0; i < pillows; i++) {
        const x = w * 0.05 + i * pw;
        fabric(x, h * 0.06, pw * 0.96, h * 0.19, c.line, 0.46);
        if (c.relief) {
          fabric(x, h * 0.04, pw * 0.96, h * 0.19, '#fffdf7', 0.74);
          fabric(x, h * 0.04, pw * 0.96, h * 0.19, 'url(#fpsCushion)', 0.9);
        }
      }
      fabric(0, h * 0.27, w, h * 0.12, c.line, 0.36);
      if (c.relief) {
        fabric(0, h * 0.27, w, h * 0.73, 'url(#fpsCushion)', 0.7);
        fabric(0, h * 0.26, w, h * 0.11, 'url(#fpsFold)', 0.95);
        fabric(0, h * 0.72, w, h * 0.2, c.line, 0.54);
        fabric(0, h * 0.72, w, h * 0.2, 'url(#fpsFold)', 0.68);
      }
      return n;
    },

    /* Two mattresses and a ladder, seen from above. Keeping the bunks
     * slightly offset makes the stacked levels readable without pretending
     * this architectural symbol is a side elevation. */
    bunk(c) {
      const gap = Math.min(c.W * 0.08, c.P.S(0.25));
      const mw = (c.W - gap) * 0.58;
      const n = [];
      /* `faces` is the wall the pillows are against — the same word, and the
       * same meaning, as on a single bed. The bunk drawer declared it and put
       * the pillows at the top whatever you said, so a bunk turned to face the
       * other way was drawn head-to-foot. Only the head end moves: which side
       * the ladder is on is a separate thing, and the two mattresses stay
       * side by side because that is the footprint. */
      const faces = c.p.faces || 'n';
      const headAtEnd = faces === 's';
      for (const x of [c.X, c.X + c.W - mw]) {
        n.push({ tag: 'rect', attrs: { x, y: c.Y, width: mw, height: c.H, rx: 3, fill: c.fill, stroke: c.line, 'stroke-width': 1.1 } });
        const py = headAtEnd ? c.Y + c.H * 0.74 : c.Y + c.H * 0.06;
        n.push({ tag: 'rect', attrs: { x: x + mw * 0.12, y: py, width: mw * 0.76, height: c.H * 0.2, rx: 2, fill: c.line, opacity: 0.34 } });
      }
      const lx = c.X + c.W / 2;
      n.push({ tag: 'line', attrs: { x1: lx - gap, y1: c.Y + c.H * 0.2, x2: lx - gap, y2: c.Y + c.H * 0.82, stroke: c.line, 'stroke-width': 1.4 } });
      n.push({ tag: 'line', attrs: { x1: lx + gap, y1: c.Y + c.H * 0.2, x2: lx + gap, y2: c.Y + c.H * 0.82, stroke: c.line, 'stroke-width': 1.4 } });
      for (let i = 1; i < 5; i++) n.push({ tag: 'line', attrs: { x1: lx - gap, y1: c.Y + c.H * (0.2 + i * 0.12), x2: lx + gap, y2: c.Y + c.H * (0.2 + i * 0.12), stroke: c.line, 'stroke-width': 1 } });
      return n;
    },

    /* Back, two arms, seat cushions.
     *
     * `variant` is the SHAPE of the piece, never its size: a bench-seat sofa
     * has one continuous cushion where a straight one has divisions, a
     * chesterfield has rolled arms, a daybed has one arm because it is meant to
     * stand against a wall, and a curved sofa's back is an arc. */
    sofa(c) {
      const v = c.p.variant || 'straight';
      const back = Math.min(c.H * 0.3, c.P.S(0.7));
      const arm = Math.min(c.W * 0.14, c.P.S(0.7));
      const seats = sofaSeats(c);
      const pad = (x, y, w, h, o, rx) => ({ tag: 'rect', attrs: { x, y, width: w, height: h, rx: rx === undefined ? 3 : rx, fill: c.line, opacity: o } });

      if (v === 'curved') {
        /* Two parallel quadratics, one control point apart, so the back reads
         * as a band of even thickness rather than as a crescent. */
        const bow = Math.min(c.H * 0.34, c.P.S(0.9));
        const kx = c.X + c.W / 2, ky = c.Y - bow * 0.5;
        const n = [{ tag: 'path', attrs: { d: `M ${c.X} ${c.Y + c.H} L ${c.X} ${c.Y + bow} Q ${kx} ${ky} ${c.X + c.W} ${c.Y + bow} L ${c.X + c.W} ${c.Y + c.H} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2, 'stroke-linejoin': 'round' } }];
        n.push({ tag: 'path', attrs: { d: `M ${c.X} ${c.Y + bow} Q ${kx} ${ky} ${c.X + c.W} ${c.Y + bow} L ${c.X + c.W} ${c.Y + bow + back} Q ${kx} ${ky + back} ${c.X} ${c.Y + bow + back} Z`, fill: c.line, opacity: 0.3 } });
        for (let i = 1; i < seats; i++) {
          const x = c.X + (c.W * i) / seats;
          n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + bow + back, x2: x, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1 } });
        }
        return n;
      }

      const n = [{ tag: 'rect', attrs: frame(c, { rx: v === 'chesterfield' ? 7 : 4 }) }];
      n.push(pad(c.X, c.Y, c.W, back, 0.32));
      /* A chesterfield's arms are rolled and as tall as its back, which is the
       * whole silhouette; every other sofa's are lower and squarer. */
      const aw = v === 'chesterfield' ? Math.min(c.W * 0.17, c.P.S(0.85)) : arm;
      if (v !== 'armless') {
        n.push(pad(c.X, c.Y, aw, c.H, 0.26, v === 'chesterfield' ? 6 : 3));
        if (v !== 'daybed') n.push(pad(c.X + c.W - aw, c.Y, aw, c.H, 0.26, v === 'chesterfield' ? 6 : 3));
      }
      const inner = v === 'armless' ? 0 : aw;
      const left = c.X + inner;
      const right = c.X + c.W - (v === 'daybed' || v === 'armless' ? 0 : inner);

      if (v === 'bench_seat' || v === 'daybed') {
        /* One cushion, drawn as an outline rather than as divisions: the point
         * of a stretched seat is that there are no seams in it. */
        const g = c.P.S(0.12);
        n.push({ tag: 'rect', attrs: { x: left + g, y: c.Y + back + g, width: Math.max(1, right - left - g * 2), height: Math.max(1, c.H - back - g * 2), rx: 4, fill: 'none', stroke: c.line, 'stroke-width': 1 } });
        /* The bolster a daybed carries against its single arm — it is what
         * tells one from a sofa that has simply lost an arm. */
        if (v === 'daybed' && inner > 0) n.push(pad(left + g, c.Y + back + g * 2, Math.max(1, inner * 0.8), Math.max(1, c.H - back - g * 4), 0.34, 4));
        return n;
      }

      for (let i = 1; i < seats; i++) {
        const x = left + ((right - left) * i) / seats;
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + back, x2: x, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1 } });
      }
      /* Deep buttoning, the other half of a chesterfield's identity. On the
       * seat only, because the back is already a solid band here. */
      if (v === 'chesterfield') {
        const cols = Math.max(2, seats * 2), rows = 2;
        for (let r = 0; r < rows; r++) {
          for (let i = 0; i < cols; i++) {
            n.push({ tag: 'circle', attrs: { cx: left + ((right - left) * (i + 0.5)) / cols, cy: c.Y + back + ((c.H - back) * (r + 0.5)) / rows, r: 1.1, fill: c.line, opacity: 0.5 } });
          }
        }
      }
      return n;
    },

    armchair(c) {
      const back = c.H * 0.3, arm = c.W * 0.18;
      return [
        { tag: 'rect', attrs: frame(c, { rx: 5 }) },
        { tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: back, rx: 3, fill: c.line, opacity: 0.32 } },
        { tag: 'rect', attrs: { x: c.X, y: c.Y, width: arm, height: c.H, rx: 3, fill: c.line, opacity: 0.26 } },
        { tag: 'rect', attrs: { x: c.X + c.W - arm, y: c.Y, width: arm, height: c.H, rx: 3, fill: c.line, opacity: 0.26 } },
      ];
    },

    /* L-shaped seating needs its actual footprint; a straight sofa with a
     * different label is actively misleading when laying out a room.
     *
     * Which way the return goes is the thing a plan has to get right, so it is
     * a look rather than a rotation: furniture `at` is the TOP-LEFT corner, and
     * a rotated L has a bounding box neither the document nor `audit-plan.js`
     * can describe. `l_left` is what this drew before looks existed and stays
     * the fallback for an item that names none. */
    sectional(c) {
      const v = c.p.variant || 'l_left';
      const back = Math.min(c.H * 0.22, c.P.S(0.7));
      const returnW = Math.min(c.W * 0.4, Math.max(c.W * 0.3, c.P.S(2)));
      const runY = c.Y + c.H * 0.48;
      const armW = Math.min(returnW * 0.28, back);
      const seats = Math.min(32, Math.max(2, Math.round(num(c.p.seats, 4))));
      const detailed = hasFinish(c);
      const pad = (x, y, w, h, o) => ({ tag: 'rect', attrs: { x, y, width: w, height: h,
        rx: Math.min(w, h) * 0.23, fill: detailed ? 'url(#fpsFold)' : c.line, opacity: detailed ? 1 : o,
        stroke: detailed ? c.line : 'none', 'stroke-width': 0.65 } });
      const upholstered = n => {
        if (!detailed) return n;
        const modular = v === 'modular', left = !modular && v !== 'l_right', right = v === 'u_shaped' || v === 'l_right';
        const cushion = (x, width, height) => n.push(mk('rect', { x, y: c.Y + back, width, height,
          rx: Math.min(width, height) * 0.17, fill: 'url(#fpsCushion)', stroke: c.line, 'stroke-width': 0.65 }));
        if (left && v !== 'chaise') cushion(c.X + armW, returnW - armW, c.H - back);
        if (right) cushion(c.X + c.W - returnW, returnW - armW, c.H - back);
        const count = Math.max(1, seats - Number(left) - Number(right));
        const width = (c.W - (Number(left) + Number(right)) * returnW) / count;
        for (let i = 0; i < count; i++) cushion(c.X + (left ? returnW : 0) + width * i, width, (modular ? c.H : runY - c.Y) - back);
        return n;
      };
      const seam = (x, y1, y2) => ({ tag: 'line', attrs: { x1: x, y1, x2: x, y2, stroke: c.line, 'stroke-width': 1 } });
      const shell = (d) => ({ tag: 'path', attrs: { d, fill: c.fill, stroke: c.line, 'stroke-width': 1.2, 'stroke-linejoin': 'round' } });

      if (v === 'modular') {
        /* No arms, and module seams the full depth of the piece: a modular run
         * is separate pieces pushed together, and whether they fit as separate
         * pieces is exactly what you are checking when you lay one out. */
        const n = [{ tag: 'rect', attrs: frame(c, { rx: 3 }) }];
        for (let i = 0; i < seats; i++) {
          const x = c.X + (c.W * i) / seats;
          n.push(pad(x, c.Y, c.W / seats, back, 0.3));
          if (i) n.push(seam(x, c.Y, c.Y + c.H));
        }
        return upholstered(n);
      }

      if (v === 'u_shaped') {
        const d = `M ${c.X} ${c.Y} H ${c.X + c.W} V ${c.Y + c.H} H ${c.X + c.W - returnW} V ${runY} H ${c.X + returnW} V ${c.Y + c.H} H ${c.X} Z`;
        const n = [shell(d), pad(c.X, c.Y, c.W, back, 0.3),
          pad(c.X, c.Y, armW, c.H, 0.26), pad(c.X + c.W - armW, c.Y, armW, c.H, 0.26),
          seam(c.X + returnW, c.Y + back, runY), seam(c.X + c.W - returnW, c.Y + back, runY)];
        const middle = Math.max(1, seats - 2);
        for (let i = 1; i < middle; i++) n.push(seam(c.X + returnW + ((c.W - returnW * 2) * i) / middle, c.Y + back, runY));
        return upholstered(n);
      }

      if (v === 'chaise') {
        /* A chaise has no arm at its foot — that open end is what you put your
         * legs on, and it is the only thing that tells a chaise-end sofa from a
         * corner unit once both are flattened into plan. */
        const d = `M ${c.X} ${c.Y} H ${c.X + c.W} V ${runY} H ${c.X + returnW} V ${c.Y + c.H} H ${c.X} Z`;
        const g = Math.min(c.P.S(0.12), returnW * 0.1, back * 0.2);
        const n = [shell(d), pad(c.X, c.Y, c.W, back, 0.3), pad(c.X + c.W - armW, c.Y, armW, runY - c.Y, 0.26),
          { tag: 'rect', attrs: { x: c.X + g, y: c.Y + back + g, width: returnW - g * 2, height: c.H - back - g * 2, rx: 4, fill: detailed ? 'url(#fpsCushion)' : 'none', stroke: c.line, 'stroke-width': 1 } }];
        const onArm = Math.max(1, seats - 1);
        for (let i = 1; i < onArm; i++) n.push(seam(c.X + returnW + ((c.W - returnW) * i) / onArm, c.Y + back, runY));
        return upholstered(n);
      }

      /* `l_left` (the default) and its mirror. One set of coordinates read
       * through `fx`, so the two cannot drift into different drawings. */
      const rightHanded = v === 'l_right';
      const fx = (x) => (rightHanded ? c.X + c.W - (x - c.X) : x);
      const d = rightHanded
        ? `M ${c.X + c.W} ${c.Y} H ${c.X} V ${runY} H ${c.X + c.W - returnW} V ${c.Y + c.H} H ${c.X + c.W} Z`
        : `M ${c.X} ${c.Y} H ${c.X + c.W} V ${runY} H ${c.X + returnW} V ${c.Y + c.H} H ${c.X} Z`;
      const n = [
        shell(d),
        pad(c.X, c.Y, c.W, back, 0.3),
        pad(rightHanded ? c.X + c.W - armW : c.X, c.Y, armW, c.H, 0.26),
        seam(fx(c.X + returnW), c.Y + back, runY),
      ];
      /* Seat divisions along the long run. `seats` counts the WHOLE piece,
       * including the one on the return, which is how a sectional is sold —
       * so the long arm carries the rest. It was declared and drawn as two
       * fixed lines regardless, which made a four-seater and an eight-seater
       * the same picture. */
      const onArm = Math.max(1, seats - 1);
      for (let i = 1; i < onArm; i++) n.push(seam(fx(c.X + returnW + ((c.W - returnW) * i) / onArm), c.Y + back, runY));
      return upholstered(n);
    },

    /* A recliner suite: one to three seats, with or without the drinks
     * consoles between them.
     *
     * The seat count is a LOOK rather than a number, because it changes the
     * footprint and not merely the picture — a three-seat suite is eight feet
     * of wall where a single chair is three and a half, and a console adds most
     * of another seat's width. Each seat draws its own headrest, arms and
     * footrest arc, so neighbouring seats share an arm the way the real
     * furniture does, and a one-seat suite is the chair this drew before. */
    recliner(c) {
      const v = c.p.variant || 'single';
      const seats = v === 'two_seat' || v === 'console_two' ? 2
        : (v === 'three_seat' || v === 'console_three' ? 3 : 1);
      const consoles = v === 'console_two' ? 1 : (v === 'console_three' ? 2 : 0);
      /* A console is a little under half a seat wide, which is what makes a
       * two-seat-plus-console suite nearly as wide as a plain three. */
      const seatW = c.W / (seats + consoles * 0.42);
      const n = [{ tag: 'rect', attrs: frame(c, { rx: Math.min(c.W, c.H) * 0.18 }) }];
      let x = c.X;
      for (let i = 0; i < seats; i++) {
        n.push({ tag: 'rect', attrs: { x: x + seatW * 0.08, y: c.Y + c.H * 0.05, width: seatW * 0.84, height: c.H * 0.3, rx: 4, fill: c.line, opacity: 0.3 } });
        n.push({ tag: 'rect', attrs: { x, y: c.Y + c.H * 0.25, width: seatW * 0.17, height: c.H * 0.5, rx: 3, fill: c.line, opacity: 0.24 } });
        n.push({ tag: 'rect', attrs: { x: x + seatW * 0.83, y: c.Y + c.H * 0.25, width: seatW * 0.17, height: c.H * 0.5, rx: 3, fill: c.line, opacity: 0.24 } });
        n.push({ tag: 'path', attrs: { d: `M ${x + seatW * 0.18} ${c.Y + c.H * 0.7} Q ${x + seatW / 2} ${c.Y + c.H * 0.78} ${x + seatW * 0.82} ${c.Y + c.H * 0.7} L ${x + seatW * 0.75} ${c.Y + c.H * 0.96} H ${x + seatW * 0.25} Z`, fill: 'none', stroke: c.line, 'stroke-width': 1 } });
        x += seatW;
        if (i < consoles) {
          const cw = seatW * 0.42;
          n.push({ tag: 'rect', attrs: { x, y: c.Y + c.H * 0.1, width: cw, height: c.H * 0.72, rx: 3, fill: c.line, opacity: 0.2 } });
          n.push({ tag: 'line', attrs: { x1: x + cw * 0.18, y1: c.Y + c.H * 0.46, x2: x + cw * 0.82, y2: c.Y + c.H * 0.46, stroke: c.line, 'stroke-width': 1 } });
          x += cw;
        }
      }
      return n;
    },

    /* Table with chairs tucked around it — reads as "dining" instantly. */
    table_dining(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 3 }) }];
      const seat = c.P.S(Math.max(0, num(c.p.seatSize, 1.15))), gap = c.P.S(0.18);
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      if (detailed) {
        const edge = u * 0.065;
        n.push(mk('rect', { x: c.X + edge, y: c.Y + edge, width: c.W - edge * 2, height: c.H - edge * 2,
          rx: edge * 0.48, fill: 'none', stroke: c.line, 'stroke-width': 0.85, opacity: 0.5 }));
        for (const x of [0, 1]) for (const y of [0, 1]) n.push(mk('line', {
          x1: c.X + x * c.W, y1: c.Y + y * c.H, x2: c.X + x * c.W + edge * (1 - 2 * x),
          y2: c.Y + y * c.H + edge * (1 - 2 * y), stroke: c.line, opacity: 0.5 }));
      }
      const along = (len) => Math.max(1, Math.floor(len / (seat + gap)));
      // seatsX/seatsY set the count per side explicitly; 0 means "no chairs on
      // that side", which is how a table pushed against a wall is drawn.
      const nx = c.p.seatsX !== undefined ? Math.max(0, num(c.p.seatsX, 0)) : along(c.W);
      const ny = c.p.seatsY !== undefined ? Math.max(0, num(c.p.seatsY, 0)) : along(c.H);
      const chair = (x, y, w, hh) => {
        const shell = { x, y, width: w, height: hh, rx: seat * 0.16 };
        n.push(mk('rect', { ...shell, fill: c.fill, stroke: c.line, 'stroke-width': 1 }));
        if (detailed) {
          n.push(mk('rect', { ...shell, fill: 'url(#fpsCushion)' }));
          const side = w < hh;
          n.push(mk('rect', { x: x + (side && x > c.X ? w * 0.7 : 0), y: y + (!side && y > c.Y ? hh * 0.7 : 0),
            width: side ? w * 0.3 : w, height: side ? hh : hh * 0.3, rx: seat * 0.09, fill: c.line, opacity: 0.63 }));
        }
      };
      for (let i = 0; i < nx; i++) {
        const x = c.X + (c.W * (i + 0.5)) / nx - seat / 2;
        chair(x, c.Y - seat * 0.62, seat, seat * 0.55);
        chair(x, c.Y + c.H + seat * 0.07, seat, seat * 0.55);
      }
      for (let i = 0; i < ny; i++) {
        const y = c.Y + (c.H * (i + 0.5)) / ny - seat / 2;
        chair(c.X - seat * 0.62, y, seat * 0.55, seat);
        chair(c.X + c.W + seat * 0.07, y, seat * 0.55, seat);
      }
      return n;
    },

    table_round(c) {
      const r = Math.min(c.W, c.H) / 2;
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const n = [{ tag: 'circle', attrs: { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } }];
      const seats = Math.max(0, Math.round(num(c.p.seats, 4)));
      for (let i = 0; i < seats; i++) {
        const a = (i / seats) * Math.PI * 2 - Math.PI / 2;
        const sx = cx + Math.cos(a) * (r + c.P.S(0.5)), sy = cy + Math.sin(a) * (r + c.P.S(0.5));
        n.push({ tag: 'circle', attrs: { cx: sx, cy: sy, r: c.P.S(0.5), fill: c.fill, stroke: c.line, 'stroke-width': 1 } });
      }
      return n;
    },

    trampoline(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { circle } = leisureParts(c);
        const r = Math.min(c.W, c.H) / 2;
        return [
          circle(50, 50, 50, c.fill, c.line), circle(50, 50, 50, 'url(#fpsCushion)'),
          mk('circle', { cx: c.X + c.W / 2, cy: c.Y + c.H / 2, r: r * 0.84, fill: 'none',
            stroke: c.line, 'stroke-width': r * 0.17, 'stroke-dasharray': `${r * 0.045} ${r * 0.12}` }),
          circle(50, 50, 39, '#283442', c.line), circle(50, 50, 39, 'url(#fpsBowl)'),
          circle(50, 50, 33, 'none', '#bbc5c9'), circle(50, 50, 5, 'none', '#efb47a'),
        ];
      }
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const n = [
        { tag: 'circle', attrs: { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 2.4 } },
        { tag: 'circle', attrs: { cx, cy, r: r * 0.78, fill: 'none', stroke: c.line, 'stroke-width': 1.1, 'stroke-dasharray': '3 2', opacity: 0.72 } },
      ];
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        n.push({ tag: 'line', attrs: { x1: cx + Math.cos(a) * r * 0.79, y1: cy + Math.sin(a) * r * 0.79, x2: cx + Math.cos(a) * r * 0.96, y2: cy + Math.sin(a) * r * 0.96, stroke: c.line, 'stroke-width': 0.8, opacity: 0.65 } });
      }
      return n;
    },

    fire_pit(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const r = Math.min(c.W, c.H) / 2, cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
        const transform = `translate(${cx} ${cy}) scale(${r / 100})`;
        const disc = (r, fill, stroke = 'none', width = 0) => mk('circle', { transform, r, fill, stroke, 'stroke-width': width });
        // Mortar joints, charred logs and the two colours of the flame.
        let joints = '';
        for (let i = 0; i < 14; i++) {
          const a = i * Math.PI / 7;
          joints += `M${Math.round(68 * Math.cos(a))} ${Math.round(68 * Math.sin(a))}L${Math.round(99 * Math.cos(a))} ${Math.round(99 * Math.sin(a))}`;
        }
        return [
          disc(98, c.fill, c.line, 4), disc(98, 'url(#fpsCushion)'),
          mk('path', { transform, d: joints, stroke: c.line, 'stroke-width': 4, opacity: 0.8 }),
          disc(69, '#32282a', c.line, 4), disc(63, 'url(#fpsBowl)'),
          mk('path', { transform, d: 'M-45 -28L45 28M-45 28L45 -28', stroke: '#241a18', 'stroke-width': 18 }),
          mk('path', { transform, d: 'M-45 -31L45 25M-45 25L45 -31', stroke: '#a56640', 'stroke-width': 9 }),
          mk('path', { transform, d: 'M-20 35Q-44 15 -24 -18Q-25 -1 -14 0Q1 -16 -6 -50Q15 -38 21 -8L31 -21Q50 32 8 39Z', fill: '#f16b2e' }),
          mk('path', { transform, d: 'M-12 32Q-21 16 3 -13Q4 2 16 11Q22 28 5 36Z', fill: '#ffe28b' }),
        ];
      }
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const n = [{ tag: 'circle', attrs: { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1.8 } }, { tag: 'circle', attrs: { cx, cy, r: r * 0.58, fill: c.line, opacity: 0.18, stroke: c.line, 'stroke-width': 1 } }];
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        n.push({ tag: 'ellipse', attrs: { cx: cx + Math.cos(a) * r * 0.79, cy: cy + Math.sin(a) * r * 0.79, rx: r * 0.16, ry: r * 0.1, fill: c.fill, stroke: c.line, 'stroke-width': 0.8, transform: `rotate(${i * 45} ${cx + Math.cos(a) * r * 0.79} ${cy + Math.sin(a) * r * 0.79})` } });
      }
      n.push({ tag: 'path', attrs: { d: `M ${cx} ${cy + r * 0.35} C ${cx - r * 0.28} ${cy + r * 0.08} ${cx - r * 0.02} ${cy - r * 0.14} ${cx} ${cy - r * 0.4} C ${cx + r * 0.34} ${cy - r * 0.12} ${cx + r * 0.3} ${cy + r * 0.22} ${cx} ${cy + r * 0.35} Z`, fill: c.line, opacity: 0.62 } });
      return n;
    },

    parasol(c) {
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const panel = 'M0 0L-38 -92Q0 -82 38 -92Z';
      const n = [];
      for (let i = 0; i < 8; i++) {
        const transform = `translate(${cx} ${cy}) rotate(${i * 45}) scale(${r / 100})`;
        n.push(mk('path', { d: panel, transform, fill: c.fill, stroke: c.line, 'stroke-width': 1.8 }));
        if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
          n.push(mk('path', { d: panel, transform, fill: i % 2 ? '#fff9ea' : 'url(#fpsFold)', opacity: i % 2 ? 0.64 : 0.84 }));
          n.push(mk('path', { d: 'M0 0L-38 -92Q-32 -89 -26 -89Z', transform, fill: '#2b1f24', opacity: 0.14 }));
        }
      }
      n.push(mk('circle', { cx, cy, r: r * 0.085, fill: c.relief ? 'url(#fpsChrome)' : c.line, stroke: c.line, 'stroke-width': 0.8 }));
      return n;
    },

    statue(c) {
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      return [
        { tag: 'rect', attrs: frame(c, { rx: r * 0.12 }) },
        { tag: 'circle', attrs: { cx, cy: cy - r * 0.28, r: r * 0.2, fill: c.line, opacity: 0.7 } },
        { tag: 'path', attrs: { d: `M ${cx - r * 0.35} ${cy + r * 0.38} Q ${cx} ${cy - r * 0.05} ${cx + r * 0.35} ${cy + r * 0.38} Z`, fill: c.line, opacity: 0.52 } },
      ];
    },

    bird_bath(c) {
      if (c.relief) {
        const r = Math.min(c.W, c.H) / 2, cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
        const transform = `translate(${cx} ${cy}) scale(${r / 100})`;
        return [
          mk('circle', { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1 }),
          mk('circle', { cx, cy, r, fill: 'url(#fpsCushion)' }),
          mk('circle', { cx, cy, r: r * 0.79, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1 }),
          mk('circle', { cx, cy, r: r * 0.79, fill: 'url(#fpsWater)' }),
          mk('path', { transform, d: 'M-62 2A62 62 0 0 1 -8 -62M-37 4q16 -12 32 0t32 0M-17 22q16 -12 32 0t32 0',
            fill: 'none', stroke: '#fff', opacity: 0.84, 'stroke-width': 6, 'stroke-linecap': 'round' }),
        ];
      }
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      return [
        { tag: 'circle', attrs: { cx, cy, r, fill: c.t.coolTint, stroke: c.line, 'stroke-width': 1.5 } },
        { tag: 'circle', attrs: { cx, cy, r: r * 0.72, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1 } },
        { tag: 'path', attrs: { d: `M ${cx - r * 0.42} ${cy} q ${r * 0.2} ${-r * 0.16} ${r * 0.4} 0 q ${r * 0.2} ${r * 0.16} ${r * 0.4} 0`, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 0.9, opacity: 0.65 } },
      ];
    },

    desk(c) {
      /* The pedestal on the right, divided into the drawers it actually has —
       * the property existed from the start and drew nothing, so every desk
       * had one anonymous box under it whatever you set. */
      const drawers = Math.max(0, Math.min(6, Math.round(num(c.p.drawers, 3))));
      const px = c.X + c.W * 0.62, pw = c.W * 0.33, py = c.Y + c.H * 0.12, ph = c.H * 0.76;
      const n = [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'rect', attrs: { x: px, y: py, width: pw, height: ph, rx: 2, fill: 'none', stroke: c.line, 'stroke-width': 1 } },
        { tag: 'circle', attrs: { cx: c.X + c.W / 2, cy: c.Y + c.H + c.P.S(0.7), r: c.P.S(0.55), fill: 'none', stroke: c.line, 'stroke-width': 1 } },
      ];
      if (hasFinish(c)) {
        n.push(furniturePanel(c, 0, 0.91, 1, 0.09, 'url(#fpsFold)', { stroke: 'none' }),
          mk('circle', { ...n[2].attrs, fill: c.fill }), mk('circle', { ...n[2].attrs, fill: 'url(#fpsCushion)' }));
        for (let i = 0; i < drawers; i++) {
          const w = pw / drawers;
          n.push(mk('rect', { x: px + w * i, y: py, width: w, height: ph, fill: 'url(#fpsFold)' }),
            mk('rect', { x: px + w * (i + 0.24), y: py + ph * 0.78, width: w * 0.52, height: ph * 0.07, fill: c.line }));
        }
      }
      for (let i = 1; i < drawers; i++) {
        const x = px + (pw * i) / drawers;
        n.push({ tag: 'line', attrs: { x1: x, y1: py, x2: x, y2: py + ph, stroke: c.line, 'stroke-width': 0.8, opacity: 0.75 } });
      }
      return n;
    },

    ironing_board(c) {
      const cx = c.X + c.W / 2;
      if (hasFinish(c)) {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 200} ${c.H / 80})`;
        const path = (d, fill, extra) => mk('path', { d, fill, transform, ...extra });
        return [path('M5 31Q29 0 73 0H184Q200 0 200 16V64Q200 80 184 80H73Q29 80 5 49Q-5 40 5 31Z',
          c.fill, { stroke: c.line, 'stroke-width': 2 }),
          path('M9 34Q31 5 73 5H161V75H73Q31 75 9 46Q3 40 9 34Z', 'url(#fpsCushion)',
            { stroke: c.line, 'stroke-dasharray': '4 3' }),
          furniturePanel(c, 0.83, 0.1, 0.14, 0.8, chromeFinish),
          path('M177 18V62M183 18V62', 'none', { stroke: c.line, 'stroke-width': 3 })];
      }
      return [
        { tag: 'path', attrs: { d: `M ${c.X + c.W * 0.14} ${c.Y} H ${c.X + c.W * 0.86} Q ${c.X + c.W} ${c.Y} ${c.X + c.W} ${c.Y + c.H * 0.16} V ${c.Y + c.H * 0.84} Q ${c.X + c.W} ${c.Y + c.H} ${c.X + c.W * 0.86} ${c.Y + c.H} H ${c.X + c.W * 0.14} L ${c.X} ${c.Y + c.H / 2} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'line', attrs: { x1: cx - c.W * 0.22, y1: c.Y + c.H * 0.22, x2: cx + c.W * 0.22, y2: c.Y + c.H * 0.78, stroke: c.line, 'stroke-width': 1, opacity: 0.55 } },
        { tag: 'line', attrs: { x1: cx + c.W * 0.22, y1: c.Y + c.H * 0.22, x2: cx - c.W * 0.22, y2: c.Y + c.H * 0.78, stroke: c.line, 'stroke-width': 1, opacity: 0.55 } },
      ];
    },

    chair(c) {
      const variant = c.p.variant || 'dining', detailed = hasFinish(c);
      const u = Math.min(c.W, c.H), cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      if (variant === 'stool') {
        return [mk('circle', { cx, cy, r: u / 2, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 }),
          mk('circle', { cx, cy, r: u * 0.42, fill: detailed ? 'url(#fpsCushion)' : 'none', stroke: c.line, 'stroke-width': 0.9 })];
      }
      const office = variant === 'office';
      const n = [mk('rect', frame(c, { rx: u * 0.24 }))];
      if (office) {
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI / 2 + i * Math.PI * 2 / 5;
          const x = cx + Math.cos(a) * c.W * 0.44, y = cy + Math.sin(a) * c.H * 0.44;
          n.push(mk('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: c.line, 'stroke-width': u * 0.05 }),
            dot(c, x, y, u * 0.06, c.line));
        }
      }
      const seat = furniturePanel(c, 0.11, 0.2, 0.78, 0.69, c.fill, { rx: u * 0.18 });
      n.push(seat);
      if (detailed) n.push(mk('rect', { ...seat.attrs, fill: 'url(#fpsCushion)', stroke: 'none' }));
      if (office) for (const x of [0, 0.88]) n.push(furniturePanel(c, x, 0.32, 0.12, 0.4, c.line));
      const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
      n.push(mk('path', { transform, d: 'M4 24Q1 0 50 0T96 24Q95 34 87 30Q50 14 13 30Q5 34 4 24Z',
        fill: detailed ? 'url(#fpsFold)' : c.line, stroke: c.line, 'stroke-width': 3, opacity: detailed ? 1 : 0.65 }));
      return n;
    },

    /* Doors as leaf divisions plus handles. */
    wardrobe(c) {
      const n = [{ tag: 'rect', attrs: frame(c) }];
      const vertical = c.H > c.W;
      const leaves = Math.max(1, Math.round(num(c.p.leaves, (vertical ? c.p.h || 6 : c.p.w || 6) / 2.2)));
      for (let i = 1; i < leaves; i++) {
        const t = i / leaves;
        if (vertical) n.push({ tag: 'line', attrs: { x1: c.X, y1: c.Y + c.H * t, x2: c.X + c.W, y2: c.Y + c.H * t, stroke: c.line, 'stroke-width': 1 } });
        else n.push({ tag: 'line', attrs: { x1: c.X + c.W * t, y1: c.Y, x2: c.X + c.W * t, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1 } });
      }
      // handles down the opening edge
      for (let i = 0; i < leaves; i++) {
        const t = (i + 0.85) / leaves;
        if (hasFinish(c)) {
          const a = (i + 0.08) / leaves, b = 0.84 / leaves;
          n.push(vertical ? furniturePanel(c, 0.09, a, 0.82, b, 'url(#fpsFold)', { opacity: 0.68 })
            : furniturePanel(c, a, 0.09, b, 0.82, 'url(#fpsFold)', { opacity: 0.68 }));
        }
        if (vertical) n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.72, y1: c.Y + c.H * t, x2: c.X + c.W * 0.72, y2: c.Y + c.H * (t - 0.12), stroke: c.line, 'stroke-width': 1.8 } });
        else n.push({ tag: 'line', attrs: { x1: c.X + c.W * t, y1: c.Y + c.H * 0.72, x2: c.X + c.W * (t - 0.12), y2: c.Y + c.H * 0.72, stroke: c.line, 'stroke-width': 1.8 } });
      }
      return n;
    },

    bookshelf(c) {
      const n = [{ tag: 'rect', attrs: frame(c) }];
      const vertical = c.H > c.W;
      const shelves = Math.max(1, Math.round(num(c.p.shelves, (vertical ? c.p.h || 4 : c.p.w || 4) / 1.1)));
      if (hasFinish(c) && c.furnitureType === 'shoe_rack') {
        for (let i = 0; i < shelves; i++) {
          const transform = vertical
            ? `translate(${c.X + c.W} ${c.Y + i * c.H / shelves}) rotate(90) scale(${c.H / shelves / 100} ${c.W / 100})`
            : `translate(${c.X + i * c.W / shelves} ${c.Y}) scale(${c.W / shelves / 100} ${c.H / 100})`;
          n.push(mk('path', { transform, fill: ['#774633', '#284354', '#a46645'][i % 3],
            d: 'M14 68C14 45 1 13 26 10S44 44 44 68Q44 89 29 89T14 68ZM86 68C86 45 99 13 74 10S56 44 56 68Q56 89 71 89T86 68Z' }),
            mk('path', { transform, fill: '#151923', d: 'M20 63Q29 47 38 63V72Q29 92 20 72ZM62 63Q71 47 80 63V72Q71 92 62 72Z' }),
            mk('path', { transform, d: 'M18 37H38M20 46H38M62 37H82M62 46H80', stroke: '#fff5d9', 'stroke-width': 4 }));
        }
      } else if (hasFinish(c)) {
        const colours = ['#994c38', '#2d5c6a', '#c09550', '#465543'];
        const groups = colours.map(() => '');
        for (let i = 0; i < shelves; i++) for (let j = 0; j < 4; j++) {
          const a = (i + 0.07 + 0.21 * j) / shelves, b = 0.18 / shelves;
          const length = 0.47 + ((i + 3 * j) % 5) * 0.072;
          const x = c.X + c.W * (vertical ? 0.88 - length : a), y = c.Y + c.H * (vertical ? a : 0.88 - length);
          const w = c.W * (vertical ? length : b), h = c.H * (vertical ? b : length);
          groups[(i + j) % 4] += `M${x} ${y}h${w}v${h}h${-w}Z`;
        }
        groups.forEach((d, i) => n.push(mk('path', { d, fill: colours[i], opacity: 0.84 })));
      }
      for (let i = 1; i < shelves; i++) {
        const t = i / shelves;
        if (vertical) n.push({ tag: 'line', attrs: { x1: c.X, y1: c.Y + c.H * t, x2: c.X + c.W, y2: c.Y + c.H * t, stroke: c.line, 'stroke-width': 0.9 } });
        else n.push({ tag: 'line', attrs: { x1: c.X + c.W * t, y1: c.Y, x2: c.X + c.W * t, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 0.9 } });
      }
      return n;
    },

    /* Two doors, freezer split, handle. */
    fridge(c) {
      const u = Math.min(c.W, c.H), detailed = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.065 }))];
      const split = Math.max(0.05, Math.min(0.95, num(c.p.freezerAt, 0.34)));
      const single = c.p.doors === 1;
      const panel = (x, y, w, h) => n.push(furniturePanel(c, x, y, w, h,
        detailed ? 'url(#fpsFold)' : 'none', { rx: u * 0.055, 'stroke-width': Math.min(0.85, u * 0.03) }));
      panel(0, 0, 1, split);
      panel(0, split, single ? 1 : 0.5, 1 - split);
      if (!single) panel(0.5, split, 0.5, 1 - split);
      const grip = detailed ? chromeFinish : c.line;
      n.push(furniturePanel(c, 0.28, split * 0.63, 0.44, split * 0.17, grip));
      for (const x of single ? [0.08] : [0.38, 0.55]) {
        n.push(furniturePanel(c, x, split + (1 - split) * 0.14, 0.07, (1 - split) * 0.49, grip));
      }
      return n;
    },

    hob(c) {
      const u = Math.min(c.W, c.H), detailed = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.07 }))];
      const count = Math.min(6, Math.max(1, Math.round(num(c.p.burners, 4))));
      const layouts = [
        [[0.5, 0.5]],
        [[0.5, 0.26], [0.5, 0.74]],
        [[0.25, 0.26], [0.25, 0.74], [0.74, 0.5]],
        [[0.26, 0.26], [0.74, 0.26], [0.26, 0.74], [0.74, 0.74]],
        [[0.21, 0.24], [0.79, 0.24], [0.21, 0.76], [0.79, 0.76], [0.5, 0.5]],
        [[0.18, 0.26], [0.5, 0.26], [0.82, 0.26], [0.18, 0.74], [0.5, 0.74], [0.82, 0.74]],
      ];
      if (detailed) n.push(furniturePanel(c, 0.025, 0.025, 0.95, 0.95, 'url(#fpsSurface)', { stroke: 'none' }));
      let grate = '';
      for (let [fx, fy] of layouts[count - 1]) {
        if ((count === 2 && c.W > c.H) || (count === 6 && c.H > c.W)) [fx, fy] = [fy, fx];
        const cx = c.X + c.W * fx, cy = c.Y + c.H * fy;
        const r = u * (count === 1 ? 0.32 : count >= 5 ? 0.125 : 0.18);
        n.push(mk('circle', { cx, cy, r, fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': r * 0.16 }),
          mk('circle', { cx, cy, r: r * 0.43, fill: detailed ? '#202936' : c.line,
            stroke: detailed ? '#a5bbc6' : 'none', 'stroke-width': r * 0.12 }));
        if (detailed) for (const a of [-1, 1]) {
          grate += `M${cx + a * r * 0.68} ${cy}h${a * r * 0.46}M${cx} ${cy + a * r * 0.68}v${a * r * 0.46}`;
        }
      }
      if (detailed) n.push(mk('path', { d: grate, stroke: '#27323d', 'stroke-linecap': 'round', 'stroke-width': u * 0.033 }));
      return n;
    },

    counter(c) {
      const n = [mk('rect', frame(c))];
      if (hasFinish(c)) n.push(furniturePanel(c, 0, 0.92, 1, 0.08, 'url(#fpsFold)', { rx: 0, stroke: 'none' }));
      if (c.p.sink !== false) {
        const sw = Math.min(c.W * 0.3, c.P.S(1.8)), sh = Math.min(c.H * 0.62, c.P.S(1.4));
        const sx = Math.max(0, Math.min(c.W - sw, c.W * num(c.p.sinkAt, 0.5) - sw / 2));
        kitchenBowl(n, c, c.X + sx, c.Y + (c.H - sh) / 2, sw, sh);
      }
      return n;
    },

    sink(c) {
      const n = [mk('rect', frame(c, { rx: Math.min(c.W, c.H) * 0.11 }))];
      kitchenBowl(n, c, c.X + c.W * 0.08, c.Y + c.H * 0.22, c.W * 0.84, c.H * 0.69);
      return n;
    },

    /* ---- sanitaryware ----
     *
     * These four had one drawing each, and a plan identifies a bathroom fitting
     * almost entirely by its OUTLINE: an alcove tub and a corner tub are not
     * the same object seen from different angles, and a squat pan and a
     * close-coupled WC are not either. One rounded rectangle for every tub in
     * every house threw away the only information the symbol carries.
     *
     * Each variant below is a distinct plan SYMBOL, not a restyling — the way a
     * drawing-office legend distinguishes them — and each keeps its waste or
     * outlet drawn, because that is what tells a reader which way the fitting
     * is used and which wall the plumbing is in.
     */

    /* Bowl + cistern, oriented by `faces` (the wall the cistern is against). */
    wc(c) {
      const variant = c.p.variant || 'close_coupled';
      const cx = c.X + c.W / 2;
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      const n = [];

      /* A squat pan is flush with the floor: an oval trap between two foot
       * pads, and no cistern mass at all. Drawn as a plan symbol rather than a
       * shrunken pedestal WC because that is what it is. */
      if (variant === 'squat') {
        n.push({ tag: 'rect', attrs: frame(c, { rx: 3 }) });
        n.push({ tag: 'ellipse', attrs: { cx, cy: c.Y + c.H * 0.5, rx: c.W * 0.2, ry: c.H * 0.34, fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 1.2 } });
        n.push({ tag: 'circle', attrs: { cx, cy: c.Y + c.H * 0.5, r: Math.max(1.4, Math.min(c.W, c.H) * 0.07), fill: c.line, opacity: 0.55 } });
        for (const side of [0.16, 0.84]) {
          n.push({ tag: 'rect', attrs: { x: c.X + c.W * side - c.W * 0.09, y: c.Y + c.H * 0.28, width: c.W * 0.18, height: c.H * 0.44, rx: 2, fill: 'none', stroke: c.line, 'stroke-width': 0.9, opacity: 0.7 } });
          if (detailed) n.push(mk('line', { x1: c.X + c.W * side, x2: c.X + c.W * side,
            y1: c.Y + c.H * 0.33, y2: c.Y + c.H * 0.69, stroke: c.line, opacity: 0.74,
            'stroke-width': c.W * 0.12, 'stroke-dasharray': [c.H * 0.022, c.H * 0.044].join(' ') }));
        }
        return n;
      }

      /* close_coupled draws the cistern as a solid block; back_to_wall hides it
       * in a duct, drawn as a thinner panel; wall_hung has none at all and
       * shows the bracket line instead. */
      if (variant === 'close_coupled') {
        n.push({ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H * 0.26, rx: 2, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
      } else if (variant === 'back_to_wall') {
        n.push({ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H * 0.16, rx: 1, fill: c.fill, stroke: c.line, 'stroke-width': 1, opacity: 0.75 } });
      } else {
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.16, y1: c.Y + c.H * 0.08, x2: c.X + c.W * 0.84, y2: c.Y + c.H * 0.08, stroke: c.line, 'stroke-width': 1.6, 'stroke-linecap': 'round' } });
      }
      const bowlY = variant === 'close_coupled' ? 0.62 : 0.56;
      const cy = c.Y + c.H * bowlY;
      if (detailed) {
        const back = variant === 'close_coupled' ? 0.26 : variant === 'back_to_wall' ? 0.16 : 0.08;
        if (variant === 'close_coupled') {
          n.push(mk('ellipse', { cx, cy: c.Y + c.H * 0.13, rx: u * 0.105, ry: u * 0.069,
            fill: chromeFinish, stroke: c.line, 'stroke-width': 0.55 }));
        }
        // The deck bridges the bracket (or cistern) to the seat hinges.
        n.push(mk('rect', { x: cx - c.W * 0.32, y: c.Y + back * c.H,
          width: c.W * 0.64, height: (bowlY - back) * c.H, rx: u * 0.067,
          fill: c.fill, stroke: c.line, 'stroke-width': 0.9 }));
        for (const side of [-1, 1]) {
          n.push(mk('rect', { x: cx + side * c.W * 0.2 - u * 0.05, y: cy - c.H * 0.322,
            width: u * 0.1, height: c.H * 0.092, rx: u * 0.026, fill: chromeFinish }));
        }
      }
      const seat = { cx, cy, rx: c.W * 0.38, ry: c.H * 0.32 };
      n.push(mk('ellipse', { ...seat, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 }));
      if (detailed) n.push(mk('ellipse', { ...seat, fill: 'url(#fpsLens)', opacity: 0.72 }));
      n.push(mk('ellipse', { cx, cy, rx: c.W * 0.24, ry: c.H * 0.2,
        fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 0.9 }));
      if (detailed) n.push(mk('ellipse', { cx, cy: cy - c.H * 0.05,
        rx: c.W * 0.135, ry: c.H * 0.088, fill: '#81cbe0', opacity: 0.36 }));
      return n;
    },

    bidet(c) {
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      const n = [
        { tag: 'ellipse', attrs: { cx, cy, rx: c.W * 0.47, ry: c.H * 0.47, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'ellipse', attrs: { cx, cy: cy + c.H * 0.06, rx: c.W * 0.3, ry: c.H * 0.28, fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 0.9 } },
      ];
      if (detailed) {
        bathTap(n, c, cx, c.Y + c.H * 0.15, c.H * 0.2, u * 0.08);
        bathWaste(n, c, cx, cy + c.H * 0.04, u * 0.056);
      } else n.push(mk('circle', { cx, cy: c.Y + c.H * 0.13, r: Math.max(1.5, u * 0.06), fill: c.line }));
      return n;
    },

    basin(c) {
      const variant = c.p.variant || 'counter_top';
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const n = [];
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      const finish = (centre, radius) => {
        if (detailed) {
          n.push(mk('ellipse', { cx, cy: centre, rx: c.W * radius, ry: c.H * 0.24,
            fill: bowlFinish, stroke: c.line, 'stroke-width': 0.66 }));
          bathWaste(n, c, cx, centre + c.H * 0.045, u * 0.061);
          const tapY = c.Y + c.H * (variant === 'wall_hung' ? 0.274 : 0.167);
          bathTap(n, c, cx, tapY, centre - tapY - c.H * 0.135, u * 0.078);
        } else n.push(mk('circle', { cx, cy: c.Y + c.H * 0.18, r: 1.6, fill: c.line, opacity: 0.6 }));
        return n;
      };

      /* A pedestal basin has no counter round it, so drawing one is a lie about
       * how much of the wall it takes: the bowl is the outline, and the
       * pedestal is the narrow rectangle showing through beneath it. */
      if (variant === 'pedestal') {
        n.push({ tag: 'rect', attrs: { x: cx - c.W * 0.14, y: cy, width: c.W * 0.28, height: c.H * 0.5, rx: 2, fill: c.fill, stroke: c.line, 'stroke-width': 0.9, opacity: 0.75 } });
        n.push({ tag: 'ellipse', attrs: { cx, cy: cy - c.H * 0.04, rx: c.W * 0.46, ry: c.H * 0.4, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        return finish(cy - c.H * 0.01, 0.356);
      }
      /* Wall-hung: the bowl and the bracket line it hangs off, nothing else. */
      if (variant === 'wall_hung') {
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.1, y1: c.Y + c.H * 0.1, x2: c.X + c.W * 0.9, y2: c.Y + c.H * 0.1, stroke: c.line, 'stroke-width': 1.6, 'stroke-linecap': 'round' } });
        n.push({ tag: 'ellipse', attrs: { cx, cy: cy + c.H * 0.06, rx: c.W * 0.44, ry: c.H * 0.38, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        return finish(cy + c.H * 0.09, 0.343);
      }
      /* Counter-top and under-counter share a counter and differ only in
       * whether the bowl sits ON it or hangs BELOW — which a plan shows by
       * drawing the hidden one dashed, the ordinary convention for anything
       * under the cut plane. */
      n.push({ tag: 'rect', attrs: frame(c, { rx: 4 }) });
      const under = variant === 'under_counter';
      n.push({
        tag: 'ellipse',
        attrs: {
          cx, cy: cy + c.H * 0.06, rx: c.W * 0.36, ry: c.H * 0.32, fill: detailed && !under ? c.fill : 'none',
          stroke: c.line, 'stroke-width': 1.1,
          'stroke-dasharray': under ? '3 2' : null,
          opacity: under ? 0.75 : 1,
        },
      });
      return finish(cy + c.H * 0.06, under ? 0.325 : 0.302);
    },

    /* Tray, screen line, and a drain. */
    shower(c) {
      const variant = c.p.variant || 'square';
      const n = [];
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      const drainR = u * 0.11;
      const x = f => c.X + f * c.W, y = f => c.Y + f * c.H;
      const drain = (cx, cy) => {
        if (!detailed) {
          n.push(mk('circle', { cx, cy, r: drainR, fill: 'none', stroke: c.line, 'stroke-width': 1.2 }));
          return;
        }
        bathWaste(n, c, cx, cy, drainR * 0.72);
        n.push(mk('circle', { cx, cy, r: drainR * 0.25, fill: '#c5d8df' }));
      };

      /* A quadrant tray's whole point is the curved front that keeps it out of
       * the walking line; squaring it off loses the reason it was chosen. */
      if (variant === 'quadrant') {
        n.push({ tag: 'path', attrs: { d: `M ${c.X} ${c.Y} L ${c.X + c.W} ${c.Y} L ${c.X + c.W} ${c.Y + c.H * 0.25} A ${c.W * 0.75} ${c.H * 0.75} 0 0 1 ${c.X + c.W * 0.25} ${c.Y + c.H} L ${c.X} ${c.Y + c.H} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        if (detailed) {
          n.push(mk('path', { d: n[0].attrs.d, fill: bowlFinish, opacity: 0.78 }));
          bathScreen(n, c, `M ${x(0.96)} ${y(0.25)} A ${c.W * 0.71} ${c.H * 0.71} 0 0 1 ${x(0.25)} ${y(0.96)}`);
          bathRose(n, c, x(0.18), y(0.62), u * 0.103, x(0));
        }
        drain(x(0.3), y(0.3));
        return n;
      }
      /* A wet room has no tray at all — the floor IS the tray. Only the drain
       * and the fall towards it are drawable, so that is all it draws. */
      if (variant === 'wet_room') {
        n.push({ tag: 'rect', attrs: frame(c, { rx: 2, fill: 'none', 'stroke-dasharray': '4 3', opacity: 0.6 }) });
        drain(x(0.5), y(0.5));
        for (const a of [0, 90, 180, 270]) {
          const r = a * Math.PI / 180;
          const ox = Math.cos(r), oy = Math.sin(r);
          n.push({ tag: 'line', attrs: { x1: c.X + c.W / 2 + ox * c.W * 0.4, y1: c.Y + c.H / 2 + oy * c.H * 0.4, x2: c.X + c.W / 2 + ox * drainR * 1.7, y2: c.Y + c.H / 2 + oy * drainR * 1.7, stroke: c.line, 'stroke-width': 0.8, opacity: 0.45 } });
        }
        return n;
      }
      /* Walk-in: open on one side, so three sides are drawn solid, the fourth
       * carries the screen, and the drain is a linear channel rather than a
       * point. */
      if (variant === 'walk_in') {
        n.push({ tag: 'path', attrs: { d: `M ${c.X + c.W} ${c.Y} L ${c.X} ${c.Y} L ${c.X} ${c.Y + c.H} L ${c.X + c.W} ${c.Y + c.H}`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        if (detailed) {
          n.push(mk('path', { d: n[0].attrs.d, fill: bowlFinish, opacity: 0.55 }));
          bathScreen(n, c, `M ${x(0.97)} ${y(0.03)} V ${y(0.55)}`);
          bathRose(n, c, x(0.15), y(0.24), u * 0.104, x(0));
        } else n.push(mk('line', { x1: x(1), y1: y(0), x2: x(1), y2: y(0.55), stroke: c.line,
          'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: 0.8 }));
        n.push(mk('rect', { x: x(0.1), y: y(0.44), width: c.W * 0.8, height: c.H * 0.12, rx: 1.5,
          fill: detailed ? chromeFinish : 'none', stroke: c.line, 'stroke-width': 1.2 }));
        if (detailed) n.push(mk('line', { x1: x(0.125), y1: y(0.5), x2: x(0.875), y2: y(0.5),
          stroke: '#465968', 'stroke-width': u * 0.057, 'stroke-dasharray': [u * 0.02, u * 0.024].join(' ') }));
        return n;
      }
      n.push({ tag: 'rect', attrs: frame(c, { rx: 2 }) });
      if (detailed) n.push(mk('rect', { x: x(0.043), y: y(0.043), width: c.W * 0.914,
        height: c.H * 0.914, rx: u * 0.08, fill: bowlFinish, opacity: 0.83 }));
      n.push({ tag: 'line', attrs: { x1: c.X, y1: c.Y, x2: c.X + c.W, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 0.8, opacity: 0.5 } });
      n.push({ tag: 'line', attrs: { x1: c.X + c.W, y1: c.Y, x2: c.X, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 0.8, opacity: 0.5 } });
      drain(x(0.5), y(0.5));
      if (detailed) {
        bathScreen(n, c, `M ${x(0.043)} ${y(0.96)} H ${x(0.957)}`);
        bathRose(n, c, x(0.186), y(0.5), u * 0.106, x(0));
      }
      return n;
    },

    bathtub(c) {
      const variant = c.p.variant || 'alcove';
      const detailed = hasFinish(c), u = Math.min(c.W, c.H);
      const inset = u * 0.12;
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const n = [];
      /* The waste always sits at the tap end, which is what says which way the
       * tub is used and which wall carries the plumbing. */
      const waste = (x, y) => {
        if (detailed) bathWaste(n, c, x, y, u * 0.044);
        else n.push(mk('circle', { cx: x, cy: y, r: 1.8, fill: c.line, opacity: 0.55 }));
      };

      /* A corner tub is a quarter-round, not a rectangle. Drawn against the
       * top-left of its box, which is the corner it is pushed into. */
      if (variant === 'corner') {
        n.push({ tag: 'path', attrs: { d: `M ${c.X} ${c.Y + c.H} L ${c.X} ${c.Y} L ${c.X + c.W} ${c.Y} A ${c.W} ${c.H} 0 0 1 ${c.X} ${c.Y + c.H} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        n.push({ tag: 'path', attrs: { d: `M ${c.X + inset} ${c.Y + c.H - inset} L ${c.X + inset} ${c.Y + inset} L ${c.X + c.W - inset} ${c.Y + inset} A ${c.W - inset * 2} ${c.H - inset * 2} 0 0 1 ${c.X + inset} ${c.Y + c.H - inset} Z`, fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 1.1 } });
        if (detailed) {
          bathTap(n, c, c.X + c.W * 0.24, c.Y + inset / 2, u * 0.114, u * 0.046);
        }
        waste(c.X + c.W * 0.24, c.Y + c.H * 0.24);
        return n;
      }
      /* Freestanding: an oval standing clear of every wall, and the gap all
       * round is the point — it is why the room had to be big enough. */
      if (variant === 'freestanding') {
        n.push({ tag: 'ellipse', attrs: { cx: c.X + c.W / 2, cy: c.Y + c.H / 2, rx: c.W * 0.46, ry: c.H * 0.46, fill: c.fill, stroke: c.line, 'stroke-width': 1.3 } });
        n.push(mk('ellipse', { cx, cy, rx: c.W * 0.37, ry: c.H * 0.36,
          fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 1 }));
        if (detailed) {
          n.push(mk('ellipse', { cx, cy, rx: c.W * 0.3, ry: c.H * 0.25,
            fill: '#d8f6ff', opacity: 0.21, stroke: '#fff', 'stroke-width': u * 0.016 }));
          bathTap(n, c, cx, c.Y + c.H * 0.91, -u * 0.11, u * 0.044);
        }
        waste(cx, c.Y + c.H * 0.74);
        return n;
      }

      n.push({ tag: 'rect', attrs: frame(c, { rx: 5 }) });
      n.push(mk('rect', { x: c.X + inset, y: c.Y + inset, width: c.W - inset * 2,
        height: c.H - inset * 2, rx: detailed ? u * 0.212 : 6,
        fill: detailed ? bowlFinish : 'none', stroke: c.line, 'stroke-width': 1.1 }));
      if (detailed) {
        n.push(mk('rect', { x: c.X + inset * 2, y: c.Y + inset * 2, width: c.W - inset * 4,
          height: c.H - inset * 4, rx: u * 0.19, fill: '#d8f6ff', opacity: 0.24,
          stroke: '#fff', 'stroke-width': u * 0.016 }));
        bathTap(n, c, cx, c.Y + c.H - inset / 2, -u * 0.114, u * 0.046);
      }
      waste(cx, c.Y + c.H - (detailed ? inset * 2.75 : c.H * 0.18));

      /* A jacuzzi is an alcove tub with jets; a shower-bath is one with a
       * screen across the tap end and a head above it. Both are the same
       * outline plus the thing that makes them different. */
      if (variant === 'jacuzzi') {
        // Leave a gap for the central spout.
        for (const t of detailed ? [0.23, 0.41, 0.59, 0.77] : [0.24, 0.5, 0.76]) {
          for (const side of [inset * 1.7, c.H - inset * 1.7]) {
            if (detailed) bathWaste(n, c, c.X + c.W * t, c.Y + side, u * 0.031);
            else n.push(mk('circle', { cx: c.X + c.W * t, cy: c.Y + side, r: 1.5, fill: 'none',
              stroke: c.line, 'stroke-width': 0.9, opacity: 0.7 }));
          }
        }
      } else if (variant === 'shower_bath') {
        if (detailed) {
          bathScreen(n, c, `M ${c.X + c.W * 0.28} ${c.Y + inset} V ${c.Y + c.H - inset}`);
          bathRose(n, c, c.X + c.W * 0.14, cy, u * 0.1, c.X + inset / 2);
          return n;
        }
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.28, y1: c.Y + inset, x2: c.X + c.W * 0.28, y2: c.Y + c.H - inset, stroke: c.line, 'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: 0.8 } });
        n.push({ tag: 'circle', attrs: { cx: c.X + c.W * 0.14, cy: c.Y + c.H * 0.5, r: Math.min(c.W, c.H) * 0.1, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } });
      }
      return n;
    },

    /* ---- stairs ----
     *
     * A flight is architecture, not a box with lines in it: which way it turns
     * decides how the plan reads, and a spiral is a different object from a
     * straight run rather than the same one squashed. Five variants, each drawn
     * from the same three numbers a real flight has — how many steps, which way
     * you climb, and which axis the treads run across.
     *
     * `lighting` draws what is ON the steps: nothing, a pip each side, a lit
     * nosing, or both. `lightEvery` is the cadence — every step, every second,
     * every fourth — because that is how step lighting is actually installed.
     * When the flight is bound to an entity and that entity is on, the lit parts
     * take the lamp colour. `sequence` says what that looks like: `together`,
     * which is what most step lighting does, or `progressive`, which climbs the
     * flight one step at a time the way a motion-triggered stair light does.
     * Every variant supports optional direction arrows and break lines.
     */
    stairs(c) {
      const variant = c.p.variant || 'straight';
      const steps = Math.max(2, Math.round(num(c.p.steps, 9)));
      const up = c.p.dir !== 'down';
      /* The travel arrow and the floor-cut break lines are drawing convention,
       * not information the UP/DN text doesn't already carry — and on a plan
       * with several flights close together they read as clutter rather than
       * as help. Off by default; the text stays either way. */
      const indicatorsOn = c.p.indicators === true;
      const lighting = c.p.lighting || 'none';
      const every = Math.max(1, Math.round(num(c.p.lightEvery, 1)));
      /* Two things step lighting can do when it comes on, and they are
       * different products: most of it simply lights, and a progressive stair
       * light climbs the flight from the step you are standing on. Neither is
       * the default for the other, so it is asked rather than assumed. */
      const progressive = c.p.sequence === 'progressive';
      const lit = !!c.on;
      const glow = lit ? (c.accent || '#ffc88c') : c.line;
      /* Where the floor plane cuts the flight.
       *
       * A stair on a floor plan is a stair CUT: you are looking at a horizontal
       * slice taken about four feet above this floor, so the treads past that
       * height belong to the storey above and are conventionally shown beyond a
       * break line — faint, or not at all. Drawing every tread solid, which is
       * what this did, says the flight begins and ends on this floor, which is
       * true of almost no stair in a house.
       *
       *   none  one flight, drawn whole — a short stoop, a stage step
       *   cut   what is past the break belongs to the next storey and is
       *         drawn faint. Which way it goes is `dir`, as it always was;
       *         two direction controls that could disagree would be worse
       *         than one
       *   both  an up run and a down run either side of the break, which is
       *         what a plan of any middle floor of a house actually shows
       *
       * `cutAt` is how far along the flight the slice falls. It is a real
       * number rather than a fixed half because where the plane lands depends
       * on the riser height, and a flight of six deep treads is cut much later
       * than a flight of eighteen. */
      const continues = c.p.continues || 'none';
      const cutFrac = Math.max(0.15, Math.min(0.9, num(c.p.cutAt, 0.6)));
      const cutIdx = continues === 'none' ? steps + 1 : Math.max(1, Math.min(steps - 1, Math.round(steps * cutFrac)));
      /* `both` keeps everything solid — both runs are on this floor's plan —
       * where a single cut flight fades what is no longer on it. */
      const fadePast = continues === 'cut';
      const n = [];
      // Keep each layer in one compound path, even on a long flight. The
      // scheme or tread finish shows through the warm highlights and shadows.
      const faces = [], upper = [], shade = [], contact = [], nosing = [], rails = [];
      const visible = i => !fadePast || i < cutIdx;
      const inset = c.relief ? Math.min(c.P.S(0.13), Math.min(c.W, c.H) * 0.025) : 0;
      const box = (x, y, w, h) => `M ${x} ${y} h ${w} v ${h} h ${-w} Z`;
      // The lip catches light and the next riser shades the back of the
      // same tread. Fractions work for both straight and tapered treads.
      const bevel = (band, reversed) => {
        nosing.push(reversed ? band(0.87, 1) : band(0, 0.13));
        shade.push(reversed ? band(0, 0.29) : band(0.71, 1));
        contact.push(reversed ? band(0, 0.12) : band(0.88, 1));
      };
      const finish = () => {
        const layers = [];
        const paint = (paths, fill, opacity) => {
          if (paths.length) layers.push({ tag: 'path', attrs: { d: paths.join(' '), fill, opacity } });
        };
        // Leave the floor visible inside a turn and around a spiral. Keep
        // the above-cut return recognisable even on a small, pale plan.
        const stock = !c.surfacePaths && c.fill === c.t?.furnFill;
        const ink = c.t?.roomLabel || c.line;
        if (variant !== 'straight' || !c.relief) {
          n[0] = { tag: 'path', attrs: { d: faces.concat(upper).join(' '), fill: c.fill,
            ...(!c.relief ? { stroke: ink, 'stroke-opacity': 0.62, 'stroke-width': 1.2 } : {}) } };
        }
        if (!c.relief) {
          if (stock && faces.length) n.splice(1, 0, { tag: 'path', attrs: {
            d: faces.join(' '), fill: '#c28c58', opacity: 0.44 } });
          return n;
        }
        if (upper.length) layers.push({ tag: 'path', attrs: { d: upper.join(' '),
          fill: stock ? '#b98960' : c.fill, 'fill-opacity': 0.14, stroke: ink,
          'stroke-opacity': 0.31, 'stroke-width': inset * 0.86, 'stroke-linejoin': 'round' } });
        if (stock) paint(faces, '#c28c58', 0.57);
        paint(faces, 'url(#fpsSurface)', 0.88);
        paint(shade, '#362435', 0.13);
        paint(contact, '#241820', 0.24);
        paint(nosing, '#fff3d9', 0.48);
        if (rails.length) {
          const d = rails.join(' ');
          const rail = (stroke, width, opacity) => layers.push({ tag: 'path', attrs: {
            d, fill: 'none', stroke, 'stroke-width': inset * width, opacity, 'stroke-linejoin': 'round',
          } });
          rail('#221824', 2.9, 0.19);
          rail(stock ? '#70472f' : c.line, 1.65, 0.88);
          rail('#ffe6bf', 0.65, 0.74);
        }
        // The scene inserts the selected material immediately after the
        // frame. Preserve all linework, lighting and annotations above it.
        n.splice(1, 0, ...layers);
        return n;
      };
      // Collect physical horizontal surfaces from the same geometry as the linework.
      // Above-cut treads remain ghosted; wells and space outside the flights stay empty.
      const surface = (d, index) => {
        (visible(index) ? faces : upper).push(d);
        if (c.surfacePaths) c.surfacePaths.push({ d, opacity: fadePast && index >= cutIdx ? 0.18 : 1 });
      };
      const slab = (x, y, w, h, index) => surface(box(x, y, w, h), index);

      /* One lit step. `i` is its index up the flight, so the chase delay can be
       * proportional and the light appears to climb rather than blink. */
      const stepLight = (x1, y1, x2, y2, i) => {
        if (lighting === 'none') return;
        if (i % every !== 0) return;
        /* The chase only runs when the flight is lit, set to climb, and motion
         * is allowed; `class` (not a bare `cls`) is what the serialiser writes
         * out, the same way every other animated shape in this file declares
         * one. Lit-together steps are the same nodes without the animation, so
         * turning the chase off never dims the flight. */
        const chase = lit && progressive && c.motion ? 'fps-step' : null;
        const style = chase ? `--fps-i:${i}` : null;
        if (lighting === 'edge' || lighting === 'both') {
          n.push({ tag: 'line', attrs: { x1, y1, x2, y2, stroke: glow, 'stroke-width': lit ? 2.2 : 1.2, 'stroke-linecap': 'round', opacity: lit ? 0.95 : 0.5, class: chase, style } });
        }
        if (lighting === 'side' || lighting === 'both') {
          const r = lit ? 1.9 : 1.3;
          n.push({ tag: 'circle', attrs: { cx: x1, cy: y1, r, fill: glow, opacity: lit ? 0.95 : 0.5, class: chase, style } });
          n.push({ tag: 'circle', attrs: { cx: x2, cy: y2, r, fill: glow, opacity: lit ? 0.95 : 0.5, class: chase, style } });
        }
      };

      /* UP / DN the way a drawing says it, laid over the treads with a halo in
       * the floor colour so it stays readable on top of them. Only drawn when
       * the flight is cut: on a single uncut flight the arrow alone is
       * unambiguous, and two letters on a stoop is noise. */
      const label = (x, y, text) => {
        if (!text) return;
        /* Sized in FEET, not in a share of the box: two letters that are a
         * quarter of the shape are fine on a plan and swamp the 36-pixel
         * swatch in the Look picker, which draws the same flight at a third of
         * the scale. Nine inches of lettering is right at both. */
        const size = Math.max(3.2, Math.min(11, c.P.S(0.85)));
        n.push({
          tag: 'text', text,
          attrs: {
            x, y, 'font-size': size, 'font-weight': 600, 'text-anchor': 'middle',
            'dominant-baseline': 'middle', fill: c.t?.roomLabel || c.line, opacity: 0.95,
            'paint-order': 'stroke', stroke: c.fill, 'stroke-width': 2.6, 'stroke-linejoin': 'round',
          },
        });
      };

      const arrow = (x0, y0, x1, y1, text) => {
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len, px = -uy, py = ux;
        if (indicatorsOn) {
          n.push({ tag: 'line', attrs: { x1: x0, y1: y0, x2: x1, y2: y1, stroke: c.line, 'stroke-width': 1.6 } });
          n.push({ tag: 'path', attrs: { d: `M ${x1 - ux * 6 - px * 4} ${y1 - uy * 6 - py * 4} L ${x1} ${y1} L ${x1 - ux * 6 + px * 4} ${y1 - uy * 6 + py * 4}`, fill: 'none', stroke: c.line, 'stroke-width': 1.6 } });
        }
        label(x0 + ux * 7, y0 + uy * 7, text);
      };

      /* The travel arrow along one straight run — or two of them, a down run
       * and an up run either side of the break, which is what a middle floor
       * of a house actually shows. */
      const travelArrow = (x0, y0, x1, y1) => {
        if (continues !== 'both') return arrow(x0, y0, x1, y1, travelLabel);
        const t = cutIdx / steps;
        const mx = x0 + (x1 - x0) * t, my = y0 + (y1 - y0) * t;
        arrow(mx - (x1 - x0) * 0.05, my - (y1 - y0) * 0.05, x0, y0, downWord);
        arrow(mx + (x1 - x0) * 0.05, my + (y1 - y0) * 0.05, x1, y1, upWord);
      };

      /* The floor plane, drawn where a drawing draws it: a pair of parallel
       * lines leaning across the run. Two rather than one, because a single
       * diagonal across a flight of treads reads as another tread. */
      const breakMark = (x, y, w, h, axis, t) => {
        if (continues === 'none' || !indicatorsOn) return;
        /* Both numbers come from the flight's WIDTH, not its length: the mark
         * leans across the treads at a fixed angle, so it reads the same on a
         * six-step stoop and an eighteen-step run. Taken off the length
         * instead, a long flight got a near-horizontal slash indistinguishable
         * from one more tread. */
        const across = axis === 'ns' ? w : h;
        const gap = Math.max(1.5, Math.min(3.5, across * 0.07));
        const lean = across * 0.55;
        for (const o of [-gap, gap]) {
          if (axis === 'ns') {
            const yy = y + h * t + o;
            n.push({ tag: 'line', attrs: { x1: x, y1: yy + lean / 2, x2: x + w, y2: yy - lean / 2, stroke: c.line, 'stroke-width': 1.4 } });
          } else {
            const xx = x + w * t + o;
            n.push({ tag: 'line', attrs: { x1: xx + lean / 2, y1: y, x2: xx - lean / 2, y2: y + h, stroke: c.line, 'stroke-width': 1.4 } });
          }
        }
      };

      /* A straight run of `count` treads filling the given box, treads
       * perpendicular to `axis`. Shared by every variant that is made of
       * straight flights, which is all of them but the spiral.
       *
       * `from` is the index of this run's first tread up the whole flight, so
       * a two-leg stair numbers straight through the turn — which is what lets
       * the cut and the lighting cadence land in the right place on the second
       * leg rather than restarting at it.
       *
       * `reverse` says the climb runs against the box: the treads are drawn
       * top-to-bottom while you walk them bottom-to-top. It has to be told
       * rather than inferred, because a U-switchback climbs its two legs in
       * opposite directions across the page. Getting it wrong put the floor
       * cut — and the progressive lighting chase — at the wrong end of the
       * flight, which is the sort of error that looks like a shading choice. */
      const flight = (x, y, w, h, count, axis, from, reverse) => {
        const stepAt = (slot) => from + (reverse ? count - 1 - slot : slot);
        const ns = axis === 'ns', pitch = (ns ? h : w) / count;
        if (c.relief && visible(from)) {
          const length = pitch * (fadePast ? Math.min(count, cutIdx - from) : count);
          const start = (ns ? y : x) + (reverse ? count * pitch - length : 0);
          for (const side of [inset, (ns ? w : h) - inset]) {
            rails.push(ns ? `M ${x + side} ${start} v ${length}` : `M ${start} ${y + side} h ${length}`);
          }
        }
        for (let i = 0; i < count; i++) {
          if (axis === 'ns') slab(x, y + h * i / count, w, h / count, stepAt(i));
          else slab(x + w * i / count, y, w / count, h, stepAt(i));
          if (c.relief && visible(stepAt(i))) {
            bevel((a, b) => ns
              ? box(x, y + pitch * (i + a), w, pitch * (b - a))
              : box(x + pitch * (i + a), y, pitch * (b - a), h), reverse === up);
          }
        }
        for (let i = 1; i < count; i++) {
          const t = i / count;
          const far = fadePast && Math.min(stepAt(i - 1), stepAt(i)) >= cutIdx;
          const a = { stroke: c.line, 'stroke-width': 1, opacity: far ? 0.38 : 1, 'stroke-dasharray': far ? '3 2.5' : null };
          if (axis === 'ns') n.push({ tag: 'line', attrs: Object.assign({ x1: x, y1: y + h * t, x2: x + w, y2: y + h * t }, a) });
          else n.push({ tag: 'line', attrs: Object.assign({ x1: x + w * t, y1: y, x2: x + w * t, y2: y + h }, a) });
        }
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count;
          if (fadePast && stepAt(i) >= cutIdx) continue;   // past the cut is another storey's lighting
          if (axis === 'ns') stepLight(x, y + h * t, x + w, y + h * t, stepAt(i));
          else stepLight(x + w * t, y, x + w * t, y + h, stepAt(i));
        }
        if (cutIdx > from && cutIdx <= from + count) {
          const along = (cutIdx - from) / count;
          breakMark(x, y, w, h, axis, reverse ? 1 - along : along);
        }
      };

      /* What the arrow says. A cut flight names the direction it goes on past
       * the break; an uncut one says nothing, because there is nothing to
       * disambiguate. */
      const upWord = up ? 'UP' : 'DN', downWord = up ? 'DN' : 'UP';
      const travelLabel = continues === 'none' ? null : upWord;

      n.push({ tag: 'rect', attrs: frame(c) });

      if (variant === 'spiral') {
        const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
        const rOut = Math.min(c.W, c.H) / 2, rIn = rOut * num(c.p.newel, 0.22);
        const sweep = num(c.p.sweep, 330) * (up ? 1 : -1);
        for (let i = 0; i <= steps; i++) {
          const a = ((i / steps) * sweep - 90) * Math.PI / 180;
          const x1 = cx + Math.cos(a) * rIn, y1 = cy + Math.sin(a) * rIn;
          const x2 = cx + Math.cos(a) * rOut, y2 = cy + Math.sin(a) * rOut;
          if (i >= steps) break;
          const b = (((i + 1) / steps) * sweep - 90) * Math.PI / 180;
          const sweepFlag = sweep >= 0 ? 1 : 0;
          const point = (angle, r) => `${cx + Math.cos(angle) * r} ${cy + Math.sin(angle) * r}`;
          const sector = (start, end) => `M ${point(start, rIn)} L ${point(start, rOut)} A ${rOut} ${rOut} 0 0 ${sweepFlag} ${point(end, rOut)} L ${point(end, rIn)} A ${rIn} ${rIn} 0 0 ${1 - sweepFlag} ${point(start, rIn)} Z`;
          surface(sector(a, b), i);
          const far = fadePast && i >= cutIdx;
          if (c.relief && !far) {
            bevel((u, v) => sector(a + (b - a) * u, a + (b - a) * v), !up);
            const r = rOut - inset;
            rails.push(`M ${point(a, r)} A ${r} ${r} 0 0 ${sweepFlag} ${point(b, r)}`);
          }
          n.push({ tag: 'line', attrs: { x1, y1, x2, y2, stroke: c.line, 'stroke-width': 1, opacity: far ? 0.38 : 1, 'stroke-dasharray': far ? '3 2.5' : null } });
          if (!far) stepLight(x1, y1, x2, y2, i);
          /* The break on a spiral runs along a radius, because that is where
           * the floor plane crosses it — the same cut, in polar. */
          if (continues !== 'none' && i === cutIdx) {
            for (const o of [-0.055, 0.055]) {
              const b = a + o;
              n.push({ tag: 'line', attrs: { x1: cx + Math.cos(b) * rIn * 0.9, y1: cy + Math.sin(b) * rIn * 0.9, x2: cx + Math.cos(b) * rOut * 1.04, y2: cy + Math.sin(b) * rOut * 1.04, stroke: c.line, 'stroke-width': 1.3 } });
            }
          }
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: rIn, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        const aEnd = ((0.5 * sweep) - 90) * Math.PI / 180;
        arrow(cx + Math.cos(-Math.PI / 2) * rOut * 0.66, cy + Math.sin(-Math.PI / 2) * rOut * 0.66,
          cx + Math.cos(aEnd) * rOut * 0.66, cy + Math.sin(aEnd) * rOut * 0.66, travelLabel);
        return finish();
      }

      if (variant === 'l_shaped' || variant === 'winder') {
        /* Two runs meeting at a corner. `winder` differs only in that the
         * corner is turned on tapered treads rather than a flat landing,
         * which at plan scale is the fan of lines in the corner square.
         *
         * The arm width is the flight's own walking width, so it is capped
         * against BOTH sides of the box rather than taken off the shorter one:
         * a stairwell drawn 3.5 ft by 10 ft used to get arms 1.5 ft wide with
         * a two-foot leg, and five treads were then packed into that leg. */
        const armW = Math.min(Math.min(c.W, c.H) * 0.45, c.W / 2.2, c.H / 2.2);
        const legA = Math.max(1, c.W - armW), legB = Math.max(1, c.H - armW);
        /* Winders ARE steps — three tapered treads is how the turn is built —
         * so they come out of the flight's own count rather than being drawn
         * on top of it, which used to make a nine-step stair draw twelve. */
        const winders = variant === 'winder' ? Math.min(3, Math.max(0, steps - 2)) : 0;
        const straight = steps - winders;
        /* Treads split by how long each leg really is. Half and half is only
         * right when the legs are equal, and they almost never are. */
        const first = Math.max(1, Math.min(straight - 1, Math.round((straight * legA) / (legA + legB))));
        const second = straight - first;
        flight(c.X, c.Y, legA, armW, first, 'ew', 0, !up);
        flight(c.X + c.W - armW, c.Y + armW, armW, legB, second, 'ns', first + winders, !up);
        const kx = c.X + c.W - armW, ky = c.Y;
        if (c.relief && visible(first)) {
          const turn = winders && fadePast ? Math.min(1, (cutIdx - first) / winders) : 1;
          const span = armW - inset;
          const top = turn >= 0.5 ? span : span * Math.tan(turn * Math.PI / 2);
          const side = turn > 0.5 ? span * (1 - Math.tan((1 - turn) * Math.PI / 2)) : 0;
          rails.push(`M ${kx} ${ky + inset} h ${top} v ${side}`);
        }
        if (winders) {
          // The tapered turn occupies the corner square; partition at its perimeter.
          const perimeter = t => {
            const a = t * Math.PI / 2;
            return t <= .5 ? [kx + Math.tan(a)*armW, ky]
              : [kx + armW, ky + armW - armW/Math.tan(a)];
          };
          const wedge = (start, end) => {
            const a = perimeter(start), b = perimeter(end);
            const corner = start < .5 && end > .5 ? `L ${kx+armW} ${ky}` : '';
            return `M ${kx} ${ky+armW} L ${a[0]} ${a[1]} ${corner} L ${b[0]} ${b[1]} Z`;
          };
          for (let i=0; i<winders; i++) {
            surface(wedge(i / winders, (i + 1) / winders), first + i);
            // The perimeter always goes from the horizontal leg to the vertical one.
            if (c.relief && visible(first + i)) bevel((a, b) => wedge((i + a) / winders, (i + b) / winders), false);
          }
          for (let i = 1; i < winders; i++) {
            const a = (i / winders) * (Math.PI / 2);
            const x2 = kx + Math.sin(a) * armW, y2 = ky + armW - Math.cos(a) * armW;
            const far = fadePast && first + i >= cutIdx;
            n.push({ tag: 'line', attrs: { x1: kx, y1: ky + armW, x2, y2, stroke: c.line, 'stroke-width': 1, opacity: far ? 0.38 : 1, 'stroke-dasharray': far ? '3 2.5' : null } });
            if (!far) stepLight(kx, ky + armW, x2, y2, first + i);
          }
        } else {
          slab(kx, ky, armW, armW, first);
          n.push({ tag: 'rect', attrs: { x: kx, y: ky, width: armW, height: armW, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } });
        }
        /* The travel arrow follows the L rather than cutting the corner off,
         * which is the difference between "these two runs are one stair" and
         * "something is drawn diagonally across a stairwell". */
        const midA = c.Y + armW / 2, midB = c.X + c.W - armW / 2;
        const tail = up ? [c.X + 6, midA] : [midB, c.Y + c.H - 6];
        const head = up ? [midB, c.Y + c.H - 6] : [c.X + 6, midA];
        if (indicatorsOn) n.push({ tag: 'line', attrs: { x1: tail[0], y1: tail[1], x2: midB, y2: midA, stroke: c.line, 'stroke-width': 1.6 } });
        arrow(midB, midA, head[0], head[1], null);
        label(tail[0] + (up ? 7 : 0), tail[1] + (up ? 0 : -7), travelLabel);
        return finish();
      }

      if (variant === 'u_switchback') {
        /* Two parallel flights with a landing across the far end — the shape
         * almost every Indian stairwell actually is. You climb the first, turn
         * through 180° on the landing, and keep climbing back the other way.
         *
         * `axis` is which way the flights RUN, and this variant now reads it
         * instead of assuming north-south. A switchback in a well that is wider
         * than it is deep runs east-west, and drawing it the other way turns a
         * real staircase through ninety degrees — which is what the private
         * house's main shaft (10.5 ft across, 7.875 ft deep, entered from the
         * west) showed. Every other variant already honoured the prop; this one
         * declared it and ignored it.
         *
         * Rotating the ITEM is not the alternative: furniture `at` is its
         * top-left corner, so a rotated flight's real footprint is a box
         * neither the document nor `audit-plan.js` can describe, and the audit
         * reports it as being outside the room it names. */
        const ew = (c.p.axis || 'ns') === 'ew';
        const first = Math.ceil(steps / 2), second = steps - first;
        /* Where the plan shows an up run AND a down run, both of them leave
         * from THIS floor and both arrows point away from it — which is what a
         * stair drawing shows and what the house's own section confirms. The
         * second arrow doubles back only when the two runs are halves of one
         * climb, which is what `none` and `cut` mean. */
        const bothWays = continues === 'both';
        /* `well` widens the gap between the two flights into an open well —
         * the shape a dog-leg stair takes when the two runs are not butted
         * against a shared partition but separated by a void you can see
         * down through, railed on both edges. 0 (the default) keeps today's
         * look: a bare divider line 4px off, unaffected by this prop. Past a
         * few inches the divider stops reading as one line and becomes two
         * rails bounding the opening — a single line drawn that far apart
         * would look like a stray wall, not a gap. */
        const wellFt = Math.max(0, num(c.p.well, 0));
        // A saved well can outgrow the footprint when a flight is resized.
        // Keep room for both flights rather than emitting negative SVG sizes.
        const gapPx = Math.min(Math.max(4, c.P.S(wellFt)), (ew ? c.H : c.W) * .8);
        const hasWell = wellFt > 0.4;
        /* WHICH END the landing goes on follows the direction of travel,
         * because the landing IS the turn and the turn is wherever the first
         * flight ends.
         *
         * `flight` numbers its treads with `reverse`, and the two flights are
         * given `up` and `!up`, so flipping `dir` swaps which end of the well
         * carries the top of flight one and the bottom of flight two. The
         * landing was drawn at a FIXED end regardless — right for `ew`, top
         * for `ns` — so it was correct for `ew` + `down` and `ns` + `up`, and
         * at the opposite end from the actual turn for the other two.
         *
         * Nothing made that visible while treads were bare: the only thing
         * that disagreed was the fade past a floor cut, applied to dashed
         * riser lines at 0.38 opacity. Filling the treads with a material put
         * a solid step at the far end of an otherwise faint flight, marooned
         * across the well from every other solid tread, which is what it looks
         * like when the run's numbering and its landing disagree about where
         * you turn round. */
        if (ew) {
          const half = (c.H - gapPx) / 2;
          const landing = Math.min(c.W * 0.22, half);
          const run = c.W - landing;
          const landX = up ? c.X : c.X + run;
          const runX = up ? c.X + landing : c.X;
          slab(landX, c.Y, landing, c.H, first);
          flight(runX, c.Y, run, half, first, 'ew', 0, up);
          flight(runX, c.Y + half + gapPx, run, half, second, 'ew', first, !up);
          n.push({ tag: 'rect', attrs: { x: landX, y: c.Y, width: landing, height: c.H, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } });
          if (hasWell) {
            n.push({ tag: 'line', attrs: { x1: runX, y1: c.Y + half, x2: runX + run, y2: c.Y + half, stroke: c.line, 'stroke-width': 1.4 } });
            n.push({ tag: 'line', attrs: { x1: runX, y1: c.Y + half + gapPx, x2: runX + run, y2: c.Y + half + gapPx, stroke: c.line, 'stroke-width': 1.4 } });
          } else {
            n.push({ tag: 'line', attrs: { x1: runX, y1: c.Y + half + gapPx / 2, x2: runX + run, y2: c.Y + half + gapPx / 2, stroke: c.line, 'stroke-width': 1.4 } });
          }
          /* The travel arrow points at the landing, so it turns round with it. */
          arrow(up ? runX + run - 6 : runX + 6, c.Y + half / 2, up ? runX + 6 : runX + run - 6, c.Y + half / 2, travelLabel);
          const backY = c.Y + half + gapPx + half / 2;
          const backFrom = bothWays ? (up ? runX + run - 6 : runX + 6) : (up ? runX + 6 : runX + run - 6);
          const backTo = bothWays ? (up ? runX + 6 : runX + run - 6) : (up ? runX + run - 6 : runX + 6);
          arrow(backFrom, backY, backTo, backY, bothWays ? downWord : null);
        } else {
          const half = (c.W - gapPx) / 2;
          const landing = Math.min(c.H * 0.22, half);
          const run = c.H - landing;
          const landY = up ? c.Y : c.Y + run;
          const runY = up ? c.Y + landing : c.Y;
          slab(c.X, landY, c.W, landing, first);
          flight(c.X, runY, half, run, first, 'ns', 0, up);
          flight(c.X + half + gapPx, runY, half, run, second, 'ns', first, !up);
          n.push({ tag: 'rect', attrs: { x: c.X, y: landY, width: c.W, height: landing, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } });
          if (hasWell) {
            n.push({ tag: 'line', attrs: { x1: c.X + half, y1: runY, x2: c.X + half, y2: runY + run, stroke: c.line, 'stroke-width': 1.4 } });
            n.push({ tag: 'line', attrs: { x1: c.X + half + gapPx, y1: runY, x2: c.X + half + gapPx, y2: runY + run, stroke: c.line, 'stroke-width': 1.4 } });
          } else {
            n.push({ tag: 'line', attrs: { x1: c.X + half + gapPx / 2, y1: runY, x2: c.X + half + gapPx / 2, y2: runY + run, stroke: c.line, 'stroke-width': 1.4 } });
          }
          arrow(c.X + half / 2, up ? runY + run - 6 : runY + 6, c.X + half / 2, up ? runY + 6 : runY + run - 6, travelLabel);
          const backX = c.X + half + gapPx + half / 2;
          const backFrom = bothWays ? (up ? runY + run - 6 : runY + 6) : (up ? runY + 6 : runY + run - 6);
          const backTo = bothWays ? (up ? runY + 6 : runY + run - 6) : (up ? runY + run - 6 : runY + 6);
          arrow(backX, backFrom, backX, backTo, bothWays ? downWord : null);
        }
        return finish();
      }

      /* straight — treads across the run, one travel arrow. */
      const axis = c.p.axis || (c.H >= c.W ? 'ns' : 'ew');
      flight(c.X, c.Y, c.W, c.H, steps, axis, 0, up);
      if (axis === 'ns') {
        const x = c.X + c.W / 2;
        travelArrow(x, up ? c.Y + c.H * 0.85 : c.Y + c.H * 0.15, x, up ? c.Y + c.H * 0.15 : c.Y + c.H * 0.85);
      } else {
        const y = c.Y + c.H / 2;
        travelArrow(up ? c.X + c.W * 0.85 : c.X + c.W * 0.15, y, up ? c.X + c.W * 0.15 : c.X + c.W * 0.85, y);
      }
      return finish();
    },

    /* ---- lift ----
     *
     * A shaft on a plan is read by its CAR, and the car is the thing that
     * differs: a traction lift is a rectangle in a rectangle with centre-opening
     * doors, a pneumatic vacuum lift is a cylinder — the shaft IS the tube — and
     * a platform lift has no enclosure to speak of. Drawing all three as one
     * squared-off box lost the only distinction anyone cares about. */
    lift(c) {
      const variant = c.p.variant || 'traction';
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const n = [];

      if (variant === 'vacuum') {
        /* Cylindrical pneumatic lift: the shaft is a sealed tube, so the plan
         * symbol is a circle, not a rectangle inside one. */
        const rOut = Math.min(c.W, c.H) / 2;
        n.push({ tag: 'circle', attrs: { cx, cy, r: rOut, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 } });
        n.push({ tag: 'circle', attrs: { cx, cy, r: rOut * 0.78, fill: 'none', stroke: c.line, 'stroke-width': 0.9, opacity: 0.8 } });
        /* The curved door segment, drawn as a gap in the inner tube. */
        const a0 = -0.55, a1 = 0.55;
        n.push({ tag: 'path', attrs: { d: `M ${cx + Math.cos(a0) * rOut * 0.78} ${cy + Math.sin(a0) * rOut * 0.78} A ${rOut * 0.78} ${rOut * 0.78} 0 0 1 ${cx + Math.cos(a1) * rOut * 0.78} ${cy + Math.sin(a1) * rOut * 0.78}`, fill: 'none', stroke: c.fill, 'stroke-width': 2.6 } });
        n.push({ tag: 'circle', attrs: { cx, cy, r: rOut * 0.16, fill: 'none', stroke: c.line, 'stroke-width': 1 } });
        return n;
      }

      if (variant === 'platform') {
        /* Open platform / wheelchair lift: a deck and its guide rail, no cab. */
        n.push({ tag: 'rect', attrs: frame(c, { rx: 2 }) });
        n.push({ tag: 'line', attrs: { x1: c.X + 2, y1: c.Y + 2, x2: c.X + 2, y2: c.Y + c.H - 2, stroke: c.line, 'stroke-width': 2.4 } });
        for (let i = 1; i < 4; i++) {
          n.push({ tag: 'line', attrs: { x1: c.X + (c.W * i) / 4, y1: c.Y + 3, x2: c.X + (c.W * i) / 4, y2: c.Y + c.H - 3, stroke: c.line, 'stroke-width': 0.7, opacity: 0.6 } });
        }
        return n;
      }

      const inset = Math.min(c.W, c.H) * 0.14;
      n.push({ tag: 'rect', attrs: frame(c) });
      n.push({ tag: 'rect', attrs: { x: c.X + inset, y: c.Y + inset, width: c.W - inset * 2, height: c.H - inset * 2, fill: 'none', stroke: c.line, 'stroke-width': 0.9 } });
      if (variant === 'dumbwaiter') {
        /* Too small to walk into, so it is drawn as a hatch rather than a car —
         * the cross says "not a room you enter". */
        n.push({ tag: 'line', attrs: { x1: c.X + inset, y1: c.Y + inset, x2: c.X + c.W - inset, y2: c.Y + c.H - inset, stroke: c.line, 'stroke-width': 0.8 } });
        n.push({ tag: 'line', attrs: { x1: c.X + c.W - inset, y1: c.Y + inset, x2: c.X + inset, y2: c.Y + c.H - inset, stroke: c.line, 'stroke-width': 0.8 } });
        return n;
      }
      /* traction / hydraulic: centre-opening doors on the long side. */
      if (c.relief) {
        n.push(mk('rect', { x: c.X + inset, y: c.Y + inset, width: c.W - inset * 2,
          height: c.H - inset * 2, fill: 'url(#fpsChrome)', opacity: 0.56 }));
        const x = c.X + c.W - inset / 2, u = inset / 4;
        n.push(mk('path', { d: `M${x - u} ${cy - u}l${u} ${-u}l${u} ${u}M${x - u} ${cy + u}l${u} ${u}l${u} ${-u}`,
          fill: 'none', stroke: c.t?.roomLabel || c.line, 'stroke-width': u * 0.65 }));
      }
      n.push({ tag: 'line', attrs: { x1: cx, y1: c.Y + inset, x2: cx, y2: c.Y + c.H - inset, stroke: c.line, 'stroke-width': 1.1 } });
      return n;
    },

    /* Body, cabin taper, wheels. */
    car(c) {
      const variant = c.p.variant || 'sedan';
      if (hasFinish(c)) {
        const suv = variant === 'suv', truck = variant === 'pickup';
        const n = [mk('rect', frame(c, { rx: Math.min(c.W, c.H) * (suv ? 0.16 : 0.25) }))];
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 200})`;
        const paint = (d, fill, extra) => n.push(mk('path', { transform, d, fill, ...extra }));
        const windshield = 'M10 53Q50 39 90 53L79 79Q50 71 21 79Z';
        const rear = suv ? 'M19 148Q50 153 81 148L89 175Q50 182 11 175Z'
          : 'M21 129Q50 135 79 129L89 154Q50 165 11 154Z';
        const glass = windshield + (truck ? '' : rear);
        paint(glass, '#203743');
        paint(glass, 'url(#fpsLens)');
        paint('M28 49L42 47L26 77L21 79L19 72ZM48 47L52 47L37 76H33Z', '#f2fcff', { opacity: 0.32 });
        const end = truck ? 101 : suv ? 148 : 129;
        paint(`M8 64L16 80V${end}L8 ${end + 10}ZM92 64L84 80V${end}L92 ${end + 10}Z`, '#263746');
        paint(`M21 79Q50 71 79 79V${end}Q50 ${end + 7} 21 ${end}Z`, 'url(#fpsFold)');
        paint('M14 43L22 14Q50 7 78 14L86 43Q50 33 14 43Z', 'url(#fpsSurface)', { stroke: c.line, opacity: 0.6 });
        if (truck) {
          paint('M9 113H91V187H9Z', '#283640');
          paint('M20 119V181M32 119V181M44 119V181M56 119V181M68 119V181M80 119V181', 'none',
            { stroke: '#90a0a4', 'stroke-width': 4, opacity: 0.55 });
        }
        paint('M6 21Q9 5 31 4L26 12ZM94 21Q91 5 69 4L74 12Z', '#fff7ca', { stroke: c.line });
        paint('M8 181L31 190V196Q11 195 8 181ZM92 181L69 190V196Q89 195 92 181Z', '#b23737');
        paint('M0 31H4V53H0ZM96 31H100V53H96ZM0 147H4V169H0ZM96 147H100V169H96Z', '#1d2530');
        return n;
      }
      const n = [];
      n.push({ tag: 'rect', attrs: frame(c, { rx: variant === 'suv' ? Math.min(c.W, c.H) * 0.12 : Math.min(c.W, c.H) * 0.22 }) });
      const inset = c.W * 0.16;
      if (variant === 'pickup') {
        n.push({ tag: 'rect', attrs: { x: c.X + inset, y: c.Y + c.H * 0.13, width: c.W - inset * 2, height: c.H * 0.28, rx: 3, fill: c.line, opacity: 0.22 } });
        n.push({ tag: 'rect', attrs: { x: c.X + c.W * 0.1, y: c.Y + c.H * 0.53, width: c.W * 0.8, height: c.H * 0.34, rx: 2, fill: 'none', stroke: c.line, 'stroke-width': 1.1 } });
      } else {
        n.push({ tag: 'rect', attrs: { x: c.X + inset, y: c.Y + c.H * (variant === 'suv' ? 0.15 : 0.22), width: c.W - inset * 2, height: c.H * (variant === 'suv' ? 0.5 : 0.34), rx: 4, fill: c.line, opacity: 0.22 } });
        n.push({ tag: 'line', attrs: { x1: c.X + inset, y1: c.Y + c.H * 0.42, x2: c.X + c.W - inset, y2: c.Y + c.H * 0.42, stroke: c.line, 'stroke-width': 0.8, opacity: 0.55 } });
      }
      for (const fy of [0.18, 0.82]) for (const fx of [0.0, 1.0]) {
        n.push({ tag: 'rect', attrs: { x: c.X + c.W * fx - c.W * 0.06, y: c.Y + c.H * fy - c.H * 0.055, width: c.W * 0.12, height: c.H * 0.11, rx: 2, fill: c.line, opacity: 0.5 } });
      }
      return n;
    },

    /* Plants are strict plan views. The old version put a flowerpot UNDER the
     * foliage like a side elevation and built the canopy from overlapping
     * circles. That read as clip-art on an architectural plan. These leaves
     * radiate from the crown, and a pot (when present) is a rim seen from
     * above. */
    plant(c) {
      const garden = gardenLook(c, false);
      if (garden) return garden;
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const variant = c.p.variant || 'potted';
      const n = [];
      const leaf = (angle, len, width, offset, opacity) => {
        const y0 = cy - num(offset, 0);
        n.push({ tag: 'path', attrs: {
          d: `M ${cx} ${y0} C ${cx - width} ${y0 - len * 0.28} ${cx - width * 0.72} ${y0 - len * 0.78} ${cx} ${y0 - len} C ${cx + width * 0.72} ${y0 - len * 0.78} ${cx + width} ${y0 - len * 0.28} ${cx} ${y0} Z`,
          fill: c.fill, stroke: c.line, 'stroke-width': 1, opacity: num(opacity, 0.9),
          transform: `rotate(${angle} ${cx} ${cy})`, 'stroke-linejoin': 'round',
        } });
      };
      const vein = (angle, len, offset, opacity) => {
        const y0 = cy - num(offset, 0);
        n.push({ tag: 'line', attrs: {
          x1: cx, y1: y0, x2: cx, y2: y0 - len,
          stroke: c.line, 'stroke-width': 0.65, opacity: num(opacity, 0.55),
          transform: `rotate(${angle} ${cx} ${cy})`, 'stroke-linecap': 'round',
        } });
      };
      if (variant === 'bush') {
        const radii = [0.86, 0.98, 0.88, 1, 0.9, 0.96, 0.84, 1, 0.9, 0.97, 0.86, 0.94];
        const pts = radii.map((rr, i) => {
          const a = (i / radii.length) * Math.PI * 2 - Math.PI / 2;
          return [cx + Math.cos(a) * r * rr, cy + Math.sin(a) * r * rr];
        });
        let d = `M ${(pts[pts.length - 1][0] + pts[0][0]) / 2} ${(pts[pts.length - 1][1] + pts[0][1]) / 2}`;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i], q = pts[(i + 1) % pts.length];
          d += ` Q ${p[0]} ${p[1]} ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2}`;
        }
        d += ' Z';
        n.push({ tag: 'path', attrs: { d, fill: c.fill, stroke: c.line, 'stroke-width': 1.2, 'stroke-linejoin': 'round' } });
        /* Overlapping leaf masses give the crown depth without returning to
         * the old stack-of-circles cartoon. */
        for (let i = 0; i < 9; i++) {
          const a = i * 40 + 8;
          leaf(a, r * (0.5 + (i % 3) * 0.11), r * 0.14, 0, 0.34);
        }
        for (let i = 0; i < 7; i++) {
          const a = i * 360 / 7 + 12;
          vein(a, r * (0.46 + (i % 2) * 0.1), 0, 0.38);
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.11, fill: c.line, opacity: 0.42 } });
        return n;
      }
      if (variant === 'succulent') {
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.78, fill: c.fill, stroke: c.line, 'stroke-width': 1.1, opacity: 0.34 } });
        const leaves = Math.max(6, Math.round(num(c.p.leaves, 10)));
        for (let ring = 0; ring < 2; ring++) {
          const count = ring ? Math.max(5, leaves - 3) : leaves;
          for (let i = 0; i < count; i++) leaf(i * 360 / count + ring * 18, r * (ring ? 0.48 : 0.78), r * (ring ? 0.13 : 0.17), 0, ring ? 0.96 : 0.78);
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.1, fill: c.line, opacity: 0.55 } });
        return n;
      }
      if (variant === 'fern') {
        const fronds = Math.max(6, Math.round(num(c.p.leaves, 8)));
        for (let i = 0; i < fronds; i++) {
          const a = i * 360 / fronds + (i % 2) * 7;
          const len = r * (0.78 + (i % 3) * 0.08);
          leaf(a, len, r * 0.105, 0, 0.42);
          n.push({ tag: 'path', attrs: { d: `M ${cx} ${cy} C ${cx - r * 0.1} ${cy - len * 0.28} ${cx + r * 0.08} ${cy - len * 0.7} ${cx} ${cy - len}`, fill: 'none', stroke: c.line, 'stroke-width': 1.25, transform: `rotate(${a} ${cx} ${cy})`, 'stroke-linecap': 'round' } });
          for (let k = 1; k <= 4; k++) {
            const y = cy - len * k / 5, spread = r * (0.2 - k * 0.026);
            n.push({ tag: 'path', attrs: { d: `M ${cx} ${y} Q ${cx - spread * 0.65} ${y - len * 0.02} ${cx - spread} ${y - len * 0.09} Q ${cx - spread * 0.45} ${y - len * 0.105} ${cx} ${y} M ${cx} ${y} Q ${cx + spread * 0.65} ${y - len * 0.02} ${cx + spread} ${y - len * 0.09} Q ${cx + spread * 0.45} ${y - len * 0.105} ${cx} ${y}`, fill: c.fill, stroke: c.line, 'stroke-width': 0.65, opacity: 0.82, transform: `rotate(${a} ${cx} ${cy})`, 'stroke-linejoin': 'round' } });
          }
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.13, fill: c.line, opacity: 0.5 } });
        return n;
      }
      if (variant === 'flowering') {
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.7, fill: c.fill, stroke: c.line, 'stroke-width': 1, opacity: 0.28 } });
        for (let i = 0; i < 9; i++) leaf(i * 40, r * (0.62 + (i % 2) * 0.15), r * 0.18, 0, 0.82);
        for (let i = 0; i < 5; i++) {
          const a = (i * 72 - 90) * Math.PI / 180;
          blossom(n, cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3, r * 0.15, blossomColour(c));
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.09, fill: c.line, opacity: 0.6 } });
        return n;
      }
      if (variant === 'monstera') {
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.63, fill: c.fill, stroke: c.line, 'stroke-width': 1.1, opacity: 0.3 } });
        for (let i = 0; i < 6; i++) {
          const a = i * 60 + 12;
          leaf(a, r * 0.86, r * 0.29, 0, 0.9);
          vein(a, r * 0.72, 0, 0.65);
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.12, fill: c.line, opacity: 0.5 } });
        return n;
      }
      // Potted broadleaf: circular rim/soil under a crown, all seen from above.
      n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.66, fill: c.fill, stroke: c.line, 'stroke-width': 1.25 } });
      n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.54, fill: c.line, opacity: 0.14 } });
      for (let i = 0; i < 8; i++) {
        const a = i * 45 + (i % 2) * 8;
        leaf(a, r * (0.62 + (i % 3) * 0.1), r * 0.16, 0, 0.88);
        vein(a, r * 0.48, 0, 0.5);
      }
      n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.1, fill: c.line, opacity: 0.55 } });
      return n;
    },

    /* A real tree, top-down, drawn as its own thing rather than a bigger
     * plant() — a conifer's tiered points and a palm's radiating fronds have
     * nothing in common with a houseplant's leaf clumps, and forcing them
     * through the same function would mean every variant fighting the same
     * "clump" shape language instead of looking like what it is. */
    tree(c) {
      const garden = gardenLook(c, true);
      if (garden) return garden;
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const variant = c.p.variant || 'deciduous';
      const n = [];
      if (variant === 'palm') {
        const fronds = Math.max(6, Math.round(num(c.p.fronds, 8)));
        for (let i = 0; i < fronds; i++) {
          const a = i * 360 / fronds + (i % 2) * 5;
          const len = r * (0.82 + (i % 3) * 0.08);
          n.push({ tag: 'path', attrs: {
            d: `M ${cx} ${cy} C ${cx - r * 0.12} ${cy - len * 0.24} ${cx - r * 0.14} ${cy - len * 0.68} ${cx} ${cy - len} C ${cx + r * 0.1} ${cy - len * 0.62} ${cx + r * 0.1} ${cy - len * 0.22} ${cx} ${cy} Z`,
            fill: c.fill, stroke: c.line, 'stroke-width': 0.9, opacity: 0.88,
            transform: `rotate(${a} ${cx} ${cy})`, 'stroke-linejoin': 'round',
          } });
          n.push({ tag: 'line', attrs: { x1: cx, y1: cy, x2: cx, y2: cy - len * 0.9, stroke: c.line, 'stroke-width': 0.65, opacity: 0.65, transform: `rotate(${a} ${cx} ${cy})` } });
        }
        n.push({ tag: 'circle', attrs: { cx, cy, r: r * 0.17, fill: c.line, opacity: 0.55 } });
        return n;
      }
      return canopy(c, variant);
    },

    rug(c) {
      const u = Math.min(c.W, c.H), inset = Math.min(4, u * 0.1);
      if (hasFinish(c)) {
        const border = (f, width, stroke, extra) => mk('rect', { x: c.X + f * u, y: c.Y + f * u,
          width: c.W - 2 * f * u, height: c.H - 2 * f * u, fill: 'none', stroke, 'stroke-width': width * u, ...extra });
        return [mk('rect', frame(c, { opacity: 0.85 })), border(0.068, 0.092, c.line, { opacity: 0.46 }),
          border(0.068, 0.055, '#fff4d3', { 'stroke-dasharray': `${u * 0.024} ${u * 0.042}`, opacity: 0.65 }),
          border(0.14, 0.013, c.line, { opacity: 0.67 })];
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 3, 'stroke-dasharray': '6 3', opacity: 0.75 }) },
        { tag: 'rect', attrs: { x: c.X + inset, y: c.Y + inset, width: c.W - inset * 2, height: c.H - inset * 2, rx: 2, fill: 'none', stroke: c.line, 'stroke-width': 0.8, opacity: 0.6 } },
      ];
    },

    /* The same front-loader as a bound appliance, at furniture scale. */
    washer(c) {
      const shell = mk('rect', frame(c, { rx: Math.min(c.W, c.H) * 0.09 }));
      return [shell, ...washerFace({ ...c, glyph: c.line, cx: c.X + c.W / 2, cy: c.Y + c.H / 2 }, c.W, c.H, false)];
    },

    /* Keys along the front edge. */
    piano(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 3 }) }];
      const keys = Math.min(88, Math.max(3, Math.round(num(c.p.keys, 14))));
      if (hasFinish(c)) {
        n.push(furniturePanel(c, 0.04, 0.08, 0.92, 0.42, 'url(#fpsFold)'),
          furniturePanel(c, 0, 0.62, 1, 0.38, '#fff8e6', { rx: 0 }));
        let blacks = '';
        for (let i = 1; i < keys; i++) if (i % 7 !== 3 && i % 7 !== 0) {
          const w = c.W / keys;
          blacks += `M${c.X + w * (i - 0.32)} ${c.Y + c.H * 0.62}h${w * 0.64}v${c.H * 0.23}h${-w * 0.64}Z`;
        }
        n.push(mk('path', { d: blacks, fill: '#192029' }));
      }
      for (let i = 1; i < keys; i++) {
        const x = c.X + (c.W * i) / keys;
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + c.H * 0.62, x2: x, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 0.8 } });
      }
      return n;
    },

    /* Water body inset by the wall thickness — walls-with-water, not a block. */
    /* ---- water ----
     *
     * Most domestic overhead tanks are cylinders, not boxes, and drawing a
     * Sintex as a rectangle is the same class of error as drawing a vacuum
     * lift as one. `rect` stays the default so nothing already on a plan
     * moves; `cylindrical` is what most houses should pick.
     *
     * The `cls` key this used to carry did nothing at all — the serialiser
     * reads `attrs` only, so a top-level `cls` never reaches the DOM, and
     * nothing in the app or the card ever defined `fps-water` to begin with. */
    water(c) {
      const r = Math.min(c.W, c.H) / 2;
      const wall = Math.max(0, Math.min(r, c.P.S(num(c.p.wall, 0.33))));
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      const round = c.p.variant === 'cylindrical', buried = c.p.variant === 'sump';
      const dash = buried ? { 'stroke-dasharray': '5 3' } : {};
      const outline = round
        ? mk('circle', { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 })
        : mk('rect', frame(c, dash));
      const water = { fill: '#1d4e78', opacity: buried ? 0.55 : 0.75,
        stroke: c.t.levelOk, 'stroke-width': buried ? 1.6 : 2, ...dash };
      const well = round
        ? mk('circle', { cx, cy, r: r - wall, ...water })
        : mk('rect', { x: c.X + wall, y: c.Y + wall, width: c.W - wall * 2, height: c.H - wall * 2, ...water });
      const n = [outline, well];
      if (hasFinish(c)) {
        n.push(mk(well.tag, { ...well.attrs, fill: 'url(#fpsBowl)', stroke: 'none' }));
        if (round) {
          n.push(mk('circle', { cx, cy, r: r * 0.3, fill: 'url(#fpsChrome)' }),
            mk('circle', { cx, cy, r: r * 0.22, fill: c.fill, stroke: c.line, 'stroke-width': 1 }),
            mk('path', { d: 'M-72 -12 A73 73 0 0 1 -18 -71 M72 12 A73 73 0 0 1 18 71 M-12 0H12',
              transform: `translate(${cx} ${cy}) scale(${r / 100})`, fill: 'none', stroke: '#d9faff',
              'stroke-width': 5, 'stroke-linecap': 'round', opacity: 0.72 }));
        } else {
          n.push(waterRipples(well.attrs));
          if (buried) n.push(plantPath(c, 'M23 12V53M30 12V53M23 23H30M23 34H30M23 45H30', '#cedfe5', 2));
        }
      }
      if (round) n.push(mk('circle', { cx, cy, r: r * 0.3, fill: 'none', stroke: c.fill, 'stroke-width': 1.6, opacity: 0.9 }));
      return n;
    },

    /* Panel grid with cell lines, drawn dark because a panel is near-black glass. */
    solar(c) {
      // cols/rows win over the legacy [cols, rows] grid array, which the old
      // specs used. Either says the same thing; the pair is editable.
      const cols = Math.max(1, num(c.p.cols, num(c.p.grid && c.p.grid[0], 1)));
      const rows = Math.max(1, num(c.p.rows, num(c.p.grid && c.p.grid[1], 1)));
      const gap = c.P.S(num(c.p.gap, 0.15));
      const pw = (c.W - gap * (cols - 1)) / cols, ph = (c.H - gap * (rows - 1)) / rows;
      const cells = Math.max(2, Math.round(num(c.p.cells, 3)));
      const n = [];
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = c.X + i * (pw + gap), y = c.Y + j * (ph + gap);
        n.push({ tag: 'rect', attrs: { x, y, width: pw, height: ph, fill: c.p.color || '#16202f', stroke: '#3c4f6b', 'stroke-width': 1.1 } });
        if (hasFinish(c)) {
          const along = Math.max(pw, ph), across = Math.min(pw, ph);
          const strings = Math.min(24, Math.round(cells * along / Math.max(1, across)));
          const nx = pw > ph ? strings : cells, ny = pw > ph ? cells : strings;
          let grid = '';
          for (let k = 1; k < nx; k++) grid += `M${x + pw * k / nx} ${y}v${ph}`;
          for (let k = 1; k < ny; k++) grid += `M${x} ${y + ph * k / ny}h${pw}`;
          n.push(mk('rect', { x, y, width: pw, height: ph, fill: 'url(#fpsSurface)', stroke: '#abc4d7', 'stroke-width': 0.8 }),
            mk('path', { d: grid, fill: 'none', stroke: '#97b4d7', 'stroke-width': 0.65, opacity: 0.74 }),
            mk('path', { d: 'M0 68L46 0H70L0 99ZM12 100L80 0H85L17 100Z',
              transform: `translate(${x} ${y}) scale(${pw / 100} ${ph / 100})`, fill: '#afdfff', opacity: 0.14 }));
          continue;
        }
        // cell lines run along the panel's short axis, which is what a real
        // module looks like from above
        const vertical = ph >= pw;
        for (let k = 1; k < cells; k++) {
          n.push(vertical
            ? { tag: 'line', attrs: { x1: x + (pw * k) / cells, y1: y, x2: x + (pw * k) / cells, y2: y + ph, stroke: '#3c4f6b', 'stroke-width': 0.6, opacity: 0.8 } }
            : { tag: 'line', attrs: { x1: x, y1: y + (ph * k) / cells, x2: x + pw, y2: y + (ph * k) / cells, stroke: '#3c4f6b', 'stroke-width': 0.6, opacity: 0.8 } });
        }
      }
      return n;
    },

    hatch(c) {
      return [
        { tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, fill: 'none', stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'line', attrs: { x1: c.X, y1: c.Y, x2: c.X + c.W, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1.2 } },
      ];
    },

    /* ---- glazing / skylight ----
     *
     * One aperture, not a fitting. Three things were wrong with the four lines
     * this replaces.
     *
     * It painted from `c.t.apertureGlass` — a THEME token — and ignored `c.fill`
     * and `c.line`, which is what a colour scheme resolves into. So every
     * scheme produced an identical picture and the whole feature was dead here.
     * The default is restored through the type's own `render.fill`/`render.line`
     * (both `@apertureGlass` in the library), which is where a default belongs:
     * with no scheme it draws exactly as it always did, and with one it takes
     * the scheme's colours like every other piece of furniture.
     *
     * It also drew an unconditional corner-to-corner diagonal, which on a long
     * thin panel reads as a light fitting rather than as a hole in the roof.
     * A skylight is one whole light; the diagonal is gone.
     *
     * `variant` is what a panel is CUT like — the CNC-cut jaali patterns that
     * are the usual reason a roof light is not plain glass. Every motif is drawn
     * at a PHYSICAL `pitch` in feet rather than as a fraction of the panel, so
     * enlarging the panel adds more of the pattern instead of magnifying it; a
     * pattern that scales with its panel is a picture of a pattern.
     *
     * Nothing here clips. `Shapes.furniture` returns a flat node list with no
     * defs channel, so a `clipPath` is not available and adding one would change
     * the signature every furniture drawer shares. Instead the motif is laid
     * inside a small margin and only whole cells are emitted, which is also what
     * a real cut panel looks like — a pattern inside a frame. */
    glazing(c) {
      const look = c.p.variant || 'plain';
      const ink = { fill: 'none', stroke: c.line, 'stroke-width': 1, opacity: 0.55 };
      const nodes = [{ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, fill: c.fill, opacity: 0.22, stroke: c.line, 'stroke-width': 1.4 } }];
      if (look === 'plain') return nodes;
      if (hasFinish(c)) {
        nodes.push(mk('rect', { ...frame(c), fill: 'url(#fpsLens)', opacity: 0.6 }),
          mk('path', { d: `M${c.X + c.W * 0.08} ${c.Y + c.H}l${c.W * 0.48} ${-c.H}h${c.W * 0.16}l${-c.W * 0.48} ${c.H}Z`,
            fill: '#ffffff', opacity: 0.34 }));
      }
      /* A motif smaller than a few pixels is grey mush at plan scale, and a
       * huge panel at a fine pitch is thousands of nodes nobody can see. Both
       * ends are clamped rather than trusted. */
      const pitch = Math.max(5, c.P.S(num(c.p.pitch, 1)));
      const pad = Math.min(c.W, c.H) * 0.07;
      const x0 = c.X + pad, y0 = c.Y + pad;
      const x1 = c.X + c.W - pad, y1 = c.Y + c.H - pad;
      const iw = x1 - x0, ih = y1 - y0;
      if (iw < 4 || ih < 4) return nodes;
      const MAX = 400;
      const line = (a, b, d, e) => nodes.push({ tag: 'line', attrs: Object.assign({ x1: a, y1: b, x2: d, y2: e }, ink) });
      const path = (d) => nodes.push({ tag: 'path', attrs: Object.assign({ d }, ink) });

      if (look === 'grid') {
        for (let x = x0 + pitch; x < x1 - 0.5 && nodes.length < MAX; x += pitch) line(x, y0, x, y1);
        for (let y = y0 + pitch; y < y1 - 0.5 && nodes.length < MAX; y += pitch) line(x0, y, x1, y);
      } else if (look === 'diagonal') {
        /* A diamond lattice: 45 degrees both ways. Each line is clipped to the
         * panel arithmetically — there is no clip path to lean on. */
        const step = pitch * Math.SQRT2;
        const down = (k) => {
          const ax = Math.max(x0, x0 + k), bx = Math.min(x1, x0 + k + ih);
          if (bx - ax < 1) return;
          line(ax, y0 + (ax - x0 - k), bx, y0 + (bx - x0 - k));
        };
        const up = (k) => {
          const ax = Math.max(x0, x0 + k), bx = Math.min(x1, x0 + k + ih);
          if (bx - ax < 1) return;
          line(ax, y1 - (ax - x0 - k), bx, y1 - (bx - x0 - k));
        };
        for (let k = -ih; k < iw && nodes.length < MAX; k += step) { down(k); up(k); }
      } else if (look === 'chevron') {
        const amp = Math.min(pitch, ih / 3);
        const mid = (x0 + x1) / 2;
        for (let y = y0; y < y1 - amp && nodes.length < MAX; y += pitch) {
          path(`M ${x0} ${y} L ${mid} ${y + amp} L ${x1} ${y}`);
        }
      } else if (look === 'starburst') {
        /* One centred motif rather than a tiling — a rose window reads as a
         * single figure, and repeating it would make it something else. */
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        const rad = Math.min(iw, ih) / 2;
        const spokes = Math.max(8, Math.min(24, Math.round((2 * Math.PI * rad) / pitch)));
        for (let i = 0; i < spokes; i++) {
          const a = (i * 2 * Math.PI) / spokes;
          line(cx, cy, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        }
        for (const f of [0.4, 0.72]) nodes.push({ tag: 'ellipse', attrs: Object.assign({ cx, cy, rx: rad * f, ry: rad * f }, ink) });
      } else {
        /* The tiled motifs share one cell walk, so a hexagon and a quatrefoil
         * are the same loop with a different stamp. Only whole cells are laid. */
        const hex = look === 'hexagon';
        const cw = hex ? pitch * 1.5 : pitch;
        const ch = hex ? pitch * Math.sqrt(3) : pitch;
        const cols = Math.floor(iw / cw), rows = Math.floor(ih / ch);
        if (cols < 1 || rows < 1) return nodes;
        const ox = x0 + (iw - cols * cw) / 2, oy = y0 + (ih - rows * ch) / 2;
        for (let j = 0; j < rows && nodes.length < MAX; j++) {
          for (let i = 0; i < cols && nodes.length < MAX; i++) {
            const cx = ox + cw * (i + 0.5) + (hex && j % 2 ? cw / 2 : 0);
            const cy = oy + ch * (j + 0.5);
            if (hex && cx + pitch / 2 > x1) continue;
            const r = pitch * 0.5;
            if (hex) {
              const pts = [];
              for (let k = 0; k < 6; k++) {
                const a = (k * Math.PI) / 3;
                pts.push(`${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`);
              }
              path(`M ${pts.join(' L ')} Z`);
            } else if (look === 'arabesque') {
              /* Interlocking circles on a square grid — the commonest jaali
               * lattice, and the overlap is what makes it read as woven
               * rather than as a row of rings. */
              nodes.push({ tag: 'circle', attrs: Object.assign({ cx, cy, r: r * 1.18 }, ink) });
            } else {
              /* floral — a four-petal quatrefoil. */
              const q = r * 0.62;
              path(`M ${cx} ${cy - r} Q ${cx + q} ${cy - q} ${cx + r} ${cy}`
                + ` Q ${cx + q} ${cy + q} ${cx} ${cy + r}`
                + ` Q ${cx - q} ${cy + q} ${cx - r} ${cy}`
                + ` Q ${cx - q} ${cy - q} ${cx} ${cy - r} Z`);
            }
          }
        }
      }
      return nodes;
    },

    /* Beams one way, joists the other. */
    pergola(c) {
      const pitch = Math.max(c.W / 160, c.H / 160, c.P.S(num(c.p.pitch, 1)), 0.01);
      const n = [mk('rect', frame(c, { fill: 'none', 'stroke-dasharray': '5 3', opacity: 0.48 }))];
      const width = Math.min(pitch * 0.26, c.P.S(0.21));
      const beams = (d, w) => {
        if (!d) return;
        const slats = (stroke, weight, opacity, offset = 0) => mk('path', { d, stroke, fill: 'none',
          opacity, 'stroke-width': weight, transform: `translate(${offset} ${offset})` });
        if (c.relief) n.push(slats('#231c16', w * 1.12, 0.25, w * 0.56),
          slats(c.line, w, 1), slats(c.fill, w * 0.72, 1), slats('#fff5ce', w * 0.16, 0.52, -w * 0.29));
        else n.push(slats(c.line, 0.9, 0.68));
      };
      let columns = '', rows = '';
      for (let x = pitch; x < c.W; x += pitch) columns += `M${c.X + x} ${c.Y}v${c.H}`;
      if (c.p.cross) for (let y = pitch; y < c.H; y += pitch) rows += `M${c.X} ${c.Y + y}h${c.W}`;
      if (c.relief) beams(`M${c.X} ${c.Y + c.H * 0.09}h${c.W}M${c.X} ${c.Y + c.H * 0.91}h${c.W}`, width * 1.7);
      beams(columns, width);
      beams(rows, width * 0.8);
      return n;
    },

    pooja(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 2 }) }];
      if (hasFinish(c)) {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
        n.push(furniturePanel(c, 0.07, 0.08, 0.86, 0.77, 'url(#fpsFold)'),
          mk('path', { transform, d: 'M27 63V36Q28 24 50 13Q72 24 73 36V63Z', fill: '#853b27', stroke: '#dfaa54', 'stroke-width': 4 }),
          mk('path', { transform, d: 'M50 28Q31 45 50 55Q69 45 50 28ZM13 70H35Q24 88 13 70ZM65 70H87Q76 88 65 70Z', fill: '#ffcb55' }),
          mk('path', { transform, d: 'M24 54Q13 68 24 69Q35 68 24 54ZM76 54Q65 68 76 69Q87 68 76 54Z', fill: '#f47a28' }));
        return n;
      }
      const cx = c.X + c.W / 2;
      n.push({ tag: 'path', attrs: { d: `M ${cx} ${c.Y + c.H * 0.18} L ${c.X + c.W * 0.78} ${c.Y + c.H * 0.5} L ${c.X + c.W * 0.22} ${c.Y + c.H * 0.5} Z`, fill: c.line, opacity: 0.3 } });
      return n;
    },

    oven(c) {
      const u = Math.min(c.W, c.H), metal = hasFinish(c) ? chromeFinish : c.line;
      const n = [mk('rect', frame(c, { rx: u * 0.07 }))];
      kitchenGlass(n, c, 0.08, 0.29, 0.84, 0.63);
      n.push(furniturePanel(c, 0.35, 0.09, 0.3, 0.11, hasFinish(c) ? '#213440' : c.line),
        furniturePanel(c, 0.15, 0.33, 0.7, 0.073, metal));
      for (const f of [0.18, 0.82]) n.push(mk('circle', { cx: c.X + c.W * f, cy: c.Y + c.H * 0.15,
        r: u * 0.073, fill: metal, stroke: c.line, 'stroke-width': u * 0.018 }));
      if (hasFinish(c)) {
        for (const f of [0.64, 0.77]) n.push(furniturePanel(c, 0.18, f, 0.64, 0.023, '#c4d4d9', { stroke: 'none', opacity: 0.65 }));
      }
      return n;
    },

    microwave(c) {
      const u = Math.min(c.W, c.H), detailed = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.09 }))];
      kitchenGlass(n, c, 0.055, 0.105, 0.66, 0.79);
      n.push(furniturePanel(c, 0.635, 0.2, 0.046, 0.6, detailed ? chromeFinish : c.line),
        furniturePanel(c, 0.77, 0.13, 0.17, 0.16, detailed ? '#213440' : c.line),
        mk('circle', { cx: c.X + c.W * 0.855, cy: c.Y + c.H * 0.73, r: u * 0.084,
          fill: detailed ? chromeFinish : c.line, stroke: c.line, 'stroke-width': u * 0.02 }));
      if (detailed) for (const fx of [0.8, 0.9]) for (const fy of [0.4, 0.515]) {
        n.push(dot(c, c.X + c.W * fx, c.Y + c.H * fy, u * 0.034, c.line));
      }
      return n;
    },

    changing_table(c) {
      if (hasFinish(c)) {
        const u = Math.min(c.W, c.H);
        return [mk('rect', frame(c, { rx: u * 0.08 })),
          furniturePanel(c, 0.08, 0.09, 0.84, 0.82, 'url(#fpsCushion)', { rx: u * 0.18 }),
          ...[0.09, 0.74].map(y => furniturePanel(c, 0.15, y, 0.7, 0.17, 'url(#fpsFold)', { rx: u * 0.08 })),
          furniturePanel(c, 0.54, 0.16, 0.07, 0.68, c.line, { opacity: 0.75 }),
          furniturePanel(c, 0.51, 0.42, 0.13, 0.16, chromeFinish)];
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'rect', attrs: { x: c.X + c.W * .1, y: c.Y + c.H * .1, width: c.W * .8, height: c.H * .8, rx: Math.min(c.W,c.H) * .24, fill: 'none', stroke: c.line, 'stroke-width': 1 } },
        { tag: 'line', attrs: { x1: c.X + c.W * .5, y1: c.Y + c.H * .15, x2: c.X + c.W * .5, y2: c.Y + c.H * .85, stroke: c.line, 'stroke-width': .8, opacity: .5 } },
      ];
    },

    dressing_table(c) {
      if (hasFinish(c)) {
        const mirror = { cx: c.X + c.W / 2, cy: c.Y + c.H * 0.3, rx: c.W * 0.3, ry: c.H * 0.24 };
        const n = [mk('rect', frame(c, { rx: 2 })),
          mk('ellipse', { ...mirror, fill: '#aecddc', stroke: c.line, 'stroke-width': 1.3 }),
          mk('ellipse', { ...mirror, fill: 'url(#fpsLens)' })];
        for (const x of [0.07, 0.63]) n.push(furniturePanel(c, x, 0.62, 0.3, 0.29, 'url(#fpsFold)'),
          dot(c, c.X + c.W * (x + 0.15), c.Y + c.H * 0.77, Math.min(c.W, c.H) * 0.055, chromeFinish));
        return n;
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'ellipse', attrs: { cx: c.X + c.W * .5, cy: c.Y + c.H * .25, rx: c.W * .25, ry: c.H * .18, fill: 'none', stroke: c.line, 'stroke-width': 1.1 } },
        { tag: 'rect', attrs: { x: c.X + c.W * .12, y: c.Y + c.H * .58, width: c.W * .25, height: c.H * .26, rx: 1, fill: 'none', stroke: c.line, 'stroke-width': .9 } },
        { tag: 'rect', attrs: { x: c.X + c.W * .63, y: c.Y + c.H * .58, width: c.W * .25, height: c.H * .26, rx: 1, fill: 'none', stroke: c.line, 'stroke-width': .9 } },
      ];
    },

    console_table(c) {
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'line', attrs: { x1: c.X + c.W * .5, y1: c.Y, x2: c.X + c.W * .5, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1 } },
        { tag: 'circle', attrs: { cx: c.X + c.W * .45, cy: c.Y + c.H * .5, r: Math.min(c.W,c.H) * .06, fill: c.line } },
        { tag: 'circle', attrs: { cx: c.X + c.W * .55, cy: c.Y + c.H * .5, r: Math.min(c.W,c.H) * .06, fill: c.line } },
      ];
    },

    bar_counter(c) {
      const u = Math.min(c.W, c.H), detailed = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.09 }))];
      const seats = Math.max(0, Math.min(32, Math.round(num(c.p.seats, Math.max(2, c.W / Math.max(12, c.H))))));
      n.push(furniturePanel(c, 0.035, 0.1, 0.93, 0.15, detailed ? 'url(#fpsFold)' : 'none', { opacity: 0.7 }));
      for (let i = 0; i < seats; i++) {
        const r = Math.min(c.P.S(0.42), c.W * 0.43 / seats, u * 0.55);
        const cx = c.X + c.W * (i + 0.5) / seats, cy = c.Y + c.H + r * 1.31;
        n.push(mk('circle', { cx, cy, r, fill: detailed ? c.fill : 'none', stroke: c.line, 'stroke-width': Math.min(1, r * 0.15) }));
        if (detailed) n.push(mk('circle', { cx, cy, r: r * 0.9, fill: 'url(#fpsCushion)', stroke: c.line, 'stroke-width': r * 0.055 }));
      }
      return n;
    },

    kitchen_trolley(c) {
      const u = Math.min(c.W, c.H), detailed = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.11 })),
        furniturePanel(c, 0.15, 0.1, 0.7, 0.8, detailed ? 'url(#fpsBowl)' : 'none')];
      for (const fx of [0.075, 0.925]) {
        n.push(furniturePanel(c, fx - 0.026, 0.14, 0.052, 0.72, detailed ? chromeFinish : c.line));
        for (const fy of [0.14, 0.86]) n.push(mk('circle', { cx: c.X + c.W * fx, cy: c.Y + c.H * fy,
          r: u * 0.06, fill: detailed ? chromeFinish : c.line, stroke: c.line, 'stroke-width': u * 0.018 }));
      }
      return n;
    },

    workbench(c) {
      return [
        { tag: 'rect', attrs: frame(c, { rx: 1 }) },
        { tag: 'line', attrs: { x1: c.X + c.W * .1, y1: c.Y + c.H * .34, x2: c.X + c.W * .9, y2: c.Y + c.H * .34, stroke: c.line, 'stroke-width': 1 } },
        { tag: 'rect', attrs: { x: c.X + c.W * .14, y: c.Y + c.H * .52, width: c.W * .22, height: c.H * .3, rx: 1, fill: 'none', stroke: c.line, 'stroke-width': .9 } },
        { tag: 'circle', attrs: { cx: c.X + c.W * .75, cy: c.Y + c.H * .66, r: Math.min(c.W,c.H)*.13, fill:'none', stroke:c.line, 'stroke-width':1 } },
      ];
    },

    wine_rack(c) {
      const n = [mk('rect', frame(c, { rx: Math.min(c.W, c.H) * 0.04 }))];
      const rows = Math.max(1, Math.min(8, Math.round(num(c.p.shelves, 3))));
      const cols = Math.max(2, Math.min(14, Math.round(c.W / Math.max(1, c.H) * rows)));
      const w = c.W / cols, h = c.H / rows, r = Math.min(w, h) * 0.36;
      const detailed = hasFinish(c);
      // A row of bottles is one dashed stroke, including in thumbnails.
      // The two colours and the corks cost at most two more paths per rack.
      let red = '', corks = '', shelves = '';
      for (let i = 0; i < rows; i++) {
        const y = c.Y + h * (i + 0.5);
        n.push(mk('path', { d: `M${c.X + w / 2} ${y}h${c.W - w / 2}`,
          stroke: detailed ? '#294539' : c.line, 'stroke-linecap': 'round',
          'stroke-dasharray': `${r * 0.02} ${w - r * 0.02}`, 'stroke-width': 2 * r }));
        if (!detailed) continue;
        if (i) shelves += `M${c.X} ${c.Y + h * i}h${c.W}`;
        for (let j = 0; j < cols; j++) {
          const bottle = `M${c.X + w * (j + 0.5)} ${y}h${r * 0.02}`;
          if ((i + j) % 3 === 0) red += bottle;
          corks += bottle;
        }
      }
      if (detailed) {
        if (shelves) n.push(mk('path', { d: shelves, stroke: c.line, opacity: 0.65, 'stroke-width': r * 0.23 }));
        n.push(mk('path', { d: red, stroke: '#632f40', 'stroke-width': 2 * r, 'stroke-linecap': 'round' }),
          mk('path', { d: corks, stroke: '#dbbc8b', 'stroke-width': r * 0.78, 'stroke-linecap': 'round' }));
      }
      return n;
    },

    filing_cabinet(c) {
      const n=[{tag:'rect',attrs:frame(c,{rx:1})}];
      /* Drawers, from the declared count rather than a hard-coded four — a
       * two-drawer and a five-drawer cabinet are different objects. */
      const d=Math.max(1,Math.min(8,Math.round(num(c.p.shelves,4))));
      for(let i=1;i<d;i++)n.push({tag:'line',attrs:{x1:c.X,y1:c.Y+c.H*i/d,x2:c.X+c.W,y2:c.Y+c.H*i/d,stroke:c.line,'stroke-width':1}});
      for(let i=0;i<d;i++)n.push({tag:'line',attrs:{x1:c.X+c.W*.42,y1:c.Y+c.H*(i+.5)/d,x2:c.X+c.W*.58,y2:c.Y+c.H*(i+.5)/d,stroke:c.line,'stroke-width':1.3}});
      return n;
    },

    generator_set(c) {
      const cx = c.X + c.W * 0.34, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) * 0.24;
      const detail = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: 3 })),
        mk('circle', { cx, cy, r, fill: detail ? '#253443' : 'none', stroke: c.line, 'stroke-width': 1.2 }),
        mk('rect', { x: c.X + c.W * 0.64, y: c.Y + c.H * 0.22, width: c.W * 0.22, height: c.H * 0.56,
          rx: 1, fill: detail ? '#253443' : 'none', stroke: c.line, 'stroke-width': 1 }),
        plantPath(c, 'M10 88H90', c.line, 3)];
      if (detail) {
        // Cooling fan behind its guard and a bank of exhaust louvres.
        for (let a = 0; a < 360; a += 72) n.push(mk('path', {
          d: 'M0 0Q-48 -36 -17 -85Q8 -98 40 -74Q6 -48 13 0Z', fill: 'url(#fpsChrome)',
          transform: `translate(${cx} ${cy}) rotate(${a}) scale(${r / 100})` }));
        n.push(mk('circle', { cx, cy, r: r * 0.24, fill: 'url(#fpsChrome)' }),
          plantPath(c, 'M67 30H83M67 40H83M67 50H83M67 60H83M67 70H83', '#a6b9c8', 3),
          plantPath(c, 'M10 12H90', c.line, 3));
      }
      return n;
    },

    ups_rack(c) {
      const n = [mk('rect', frame(c, { rx: 2 }))];
      const units = Math.max(1, Math.min(8, Math.round(num(c.p.shelves, 3))));
      const pitch = c.H * 0.88 / units, h = pitch * 0.72, detail = hasFinish(c);
      for (let i = 0; i < units; i++) {
        const y = c.Y + c.H * 0.06 + i * pitch;
        n.push(mk('rect', { x: c.X + c.W * 0.12, y, width: c.W * 0.76, height: h, rx: 1,
          fill: detail ? '#243342' : 'none', stroke: c.line, 'stroke-width': 0.9 }),
          mk('circle', { cx: c.X + c.W * 0.78, cy: y + h / 2, r: Math.min(c.W * 0.035, h * 0.26),
            fill: detail ? 'url(#fpsChrome)' : c.line }));
        if (detail) n.push(mk('path', { d: 'M19 25H38V75H19ZM44 25H48V75H44ZM52 25H56V75H52ZM60 25H64V75H60Z',
          transform: `translate(${c.X} ${y}) scale(${c.W / 100} ${h / 100})`, fill: '#93b5ca' }));
      }
      return n;
    },

    boiler_unit(c) {
      const u = Math.min(c.W, c.H), detail = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.18 })),
        mk('ellipse', { cx: c.X + c.W / 2, cy: c.Y + c.H * 0.28, rx: c.W * 0.36, ry: c.H * 0.18,
          fill: detail ? 'url(#fpsBowl)' : 'none', stroke: c.line, 'stroke-width': 1.1 }),
        mk('circle', { cx: c.X + c.W / 2, cy: c.Y + c.H * 0.67, r: u * 0.13,
          fill: detail ? '#ebf3f8' : 'none', stroke: c.line, 'stroke-width': 1 })];
      if (detail) {
        n.push(plantPath(c, 'M24 30H32L38 21L46 35L54 21L62 35L68 26H76', '#b7653f', 5),
          plantPath(c, 'M22 80V90M78 80V90', c.line, 6),
          mk('path', { d: `M${c.X + c.W / 2} ${c.Y + c.H * 0.67}l${u * 0.065} ${-u * 0.065}`, stroke: '#833e2e', 'stroke-width': u * 0.045 }));
      }
      return n;
    },

    softener_unit(c) {
      const n = [];
      for (const [x, w, h] of [[0.3, 0.28, 0.48], [0.72, 0.24, 0.4]]) {
        const tank = { cx: c.X + c.W * x, cy: c.Y + c.H / 2, rx: c.W * w, ry: c.H * h };
        n.push(mk('ellipse', { ...tank, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 }));
        if (hasFinish(c)) n.push(mk('ellipse', { ...tank, fill: 'url(#fpsLens)' }),
          mk('ellipse', { ...tank, rx: tank.rx * 0.58, ry: tank.ry * 0.58, fill: 'url(#fpsFold)', stroke: c.line, 'stroke-width': 1 }));
      }
      const pipe = 'M30 50V16H72V50';
      n.push(plantPath(c, pipe, c.line, 8));
      if (hasFinish(c)) n.push(plantPath(c, pipe, '#dbeaf4', 4), plantPath(c, 'M18 44H42V57H18Z', c.line, 1, '#243342'));
      return n;
    },

    sump(c) {
      const u = Math.min(c.W, c.H), wall = u * 0.1;
      const well = { x: c.X + wall, y: c.Y + wall, width: c.W - wall * 2, height: c.H - wall * 2 };
      const n = [mk('rect', frame(c)), mk('rect', { ...well, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1 })];
      if (hasFinish(c)) n.push(mk('rect', { ...well, fill: 'url(#fpsBowl)' }), waterRipples(well),
        plantPath(c, 'M78 28H94V66', c.line, 6), plantPath(c, 'M78 28H94V66', '#cddfe6', 3));
      n.push(mk('circle', { cx: c.X + c.W * 0.78, cy: c.Y + c.H * 0.28, r: u * 0.09,
        fill: hasFinish(c) ? 'url(#fpsChrome)' : 'none', stroke: c.line, 'stroke-width': 1.2 }));
      return n;
    },

    septic(c) {
      const u = Math.min(c.W, c.H), detail = hasFinish(c);
      const n = [mk('rect', frame(c, { rx: u * 0.28 })), plantPath(c, 'M50 0V100', c.line, 2)];
      if (detail) n.push(plantPath(c, 'M12 22H38M12 78H38M62 22H88M62 78H88', c.line, 3));
      for (const x of [0.25, 0.75]) {
        const cx = c.X + c.W * x, cy = c.Y + c.H / 2;
        n.push(mk('circle', { cx, cy, r: u * 0.1, fill: detail ? 'url(#fpsChrome)' : 'none', stroke: c.line, 'stroke-width': 1 }));
        if (detail) n.push(mk('circle', { cx, cy, r: u * 0.054, fill: c.line }));
      }
      return n;
    },

    appliance: (c) => [{ tag: 'rect', attrs: frame(c, { rx: 2 }) },
      { tag: 'circle', attrs: { cx: c.X + c.W * 0.5, cy: c.Y + c.H * 0.5, r: Math.min(c.W, c.H) * 0.2, fill: 'none', stroke: c.line, 'stroke-width': 1 } }],

    /* ---- tv_unit ----
     *
     * A media console seen from above is a low cabinet with the television
     * standing on the back of it, and the television is what makes the object
     * recognisable — a bare box with a line down the middle could equally be a
     * sideboard, a chest or a radiator. `shelves` is the number of bays across
     * the front, which is what the property has always meant and what nothing
     * used to draw.
     *
     * The back edge is the wall side. Rotation is applied by the caller, so
     * "back" here simply means the top of the unrotated footprint. */
    tv_unit(c) {
      const variant = c.p.variant || 'console';
      const bays = Math.max(0, Math.min(8, Math.round(num(c.p.shelves, 2))));
      const n = [];
      const bodyY = variant === 'floating' ? c.Y + c.H * 0.22 : c.Y;
      const bodyH = variant === 'floating' ? c.H * 0.78 : c.H;

      if (variant === 'floating') {
        /* Wall-hung: the gap under it is the whole point of the look. */
        n.push({ tag: 'line', attrs: { x1: c.X, y1: c.Y + 1, x2: c.X + c.W, y2: c.Y + 1, stroke: c.line, 'stroke-width': 1, opacity: 0.5, 'stroke-dasharray': '4 3' } });
      }
      n.push({
        tag: 'rect',
        attrs: {
          x: c.X, y: bodyY, width: c.W, height: bodyH, rx: 2,
          fill: variant === 'open_shelf' ? 'none' : c.fill, stroke: c.line, 'stroke-width': 1.2,
        },
      });
      for (let i = 1; i < bays; i++) {
        const x = c.X + (c.W * i) / bays;
        n.push({ tag: 'line', attrs: { x1: x, y1: bodyY, x2: x, y2: bodyY + bodyH, stroke: c.line, 'stroke-width': 1 } });
      }
      /* Door pulls, on the variants that have doors. Two short marks either
       * side of a division is how a cabinet elevation reads at this scale. */
      if (variant === 'cabinet' || variant === 'console' || variant === 'floating') {
        for (let i = 0; i < bays; i++) {
          const x = c.X + (c.W * (i + 0.5)) / bays;
          n.push({ tag: 'line', attrs: { x1: x - c.W * 0.03, y1: bodyY + bodyH - 2.5, x2: x + c.W * 0.03, y2: bodyY + bodyH - 2.5, stroke: c.line, 'stroke-width': 1.4, opacity: 0.7 } });
        }
      }
      if (variant === 'open_shelf') {
        n.push({ tag: 'line', attrs: { x1: c.X, y1: bodyY + bodyH * 0.5, x2: c.X + c.W, y2: bodyY + bodyH * 0.5, stroke: c.line, 'stroke-width': 0.9, opacity: 0.6 } });
      }
      /* The set itself, standing on the back edge and slightly wider than the
       * cabinet is deep — which is exactly how a television reads from above. */
      if (variant !== 'cabinet') {
        const panel = Math.max(2, Math.min(bodyH * 0.34, c.P.S(0.32)));
        const tvW = c.W * 0.72;
        n.push({ tag: 'rect', attrs: { x: c.X + (c.W - tvW) / 2, y: bodyY - panel * 0.5, width: tvW, height: panel, rx: panel * 0.3, fill: c.line, opacity: 0.62, stroke: c.line, 'stroke-width': 0.8 } });
        n.push({ tag: 'line', attrs: { x1: c.X + c.W / 2 - tvW * 0.09, y1: bodyY + panel * 0.9, x2: c.X + c.W / 2 + tvW * 0.09, y2: bodyY + panel * 0.9, stroke: c.line, 'stroke-width': 1.3, opacity: 0.7 } });
      }
      return n;
    },

    /* ---- screen ----
     *
     * The set on its own, with no cabinet under it. Four of them, because from
     * above they are genuinely different objects rather than the same slab with
     * different labels: a flat panel is a line, a curved panel is an arc, a CRT
     * is mostly tube and is the one thing here with real depth, and a
     * projection screen is a roller cassette with a sheet hanging off it.
     *
     * A CRT drawn at a flat panel's 5-inch depth is a lie; the Look picker
     * offers this shape's own footprint per variant so choosing one on an
     * untouched item gives it the depth it really has. */
    screen(c) {
      const variant = c.p.variant || 'flat';
      const cx = c.X + c.W / 2;
      const n = [];

      if (variant === 'crt') {
        /* Tube at the back, glass at the front. Front is the BOTTOM of the
         * unrotated footprint — the same way round as the panel on a TV unit,
         * which stands against the wall at the top and faces the room. The
         * cabinet tapers toward the neck, which is the silhouette that says
         * "this is two feet of television" rather than "this is a slab". */
        const faceH = Math.max(2, c.H * 0.22);
        const back = c.Y, front = c.Y + c.H - faceH;
        n.push({
          tag: 'path',
          attrs: {
            d: `M ${c.X + c.W * 0.14} ${back} L ${c.X + c.W * 0.86} ${back} L ${c.X + c.W} ${front} L ${c.X} ${front} Z`,
            fill: c.fill, stroke: c.line, 'stroke-width': 1.2, 'stroke-linejoin': 'round',
          },
        });
        n.push({ tag: 'rect', attrs: { x: c.X, y: front, width: c.W, height: faceH, rx: faceH * 0.35, fill: c.line, opacity: 0.45, stroke: c.line, 'stroke-width': 1 } });
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.36, y1: back + 2, x2: c.X + c.W * 0.64, y2: back + 2, stroke: c.line, 'stroke-width': 1, opacity: 0.6 } });
        return n;
      }

      if (variant === 'curved') {
        const bow = Math.max(2, c.H * 0.9);
        n.push({
          tag: 'path',
          attrs: {
            d: `M ${c.X} ${c.Y + c.H} Q ${cx} ${c.Y + c.H - bow * 2} ${c.X + c.W} ${c.Y + c.H}`,
            fill: 'none', stroke: c.line, 'stroke-width': Math.max(2.4, c.H * 0.7), 'stroke-linecap': 'round', opacity: 0.55,
          },
        });
        n.push({ tag: 'line', attrs: { x1: cx - c.W * 0.07, y1: c.Y + c.H - bow * 0.6, x2: cx + c.W * 0.07, y2: c.Y + c.H - bow * 0.6, stroke: c.line, 'stroke-width': 1.4 } });
        return n;
      }

      if (variant === 'projector') {
        /* Roller cassette across the back, sheet hanging in front of it. The
         * sheet is the wide thin line — that is all a dropped screen is on a
         * plan, and drawing it as a solid slab makes it read as a wall. */
        const cass = Math.max(2, Math.min(c.H, c.P.S(0.32)));
        n.push({ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: cass, rx: cass * 0.45, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
        n.push({ tag: 'circle', attrs: { cx: c.X + cass * 0.5, cy: c.Y + cass * 0.5, r: Math.max(0.8, cass * 0.2), fill: c.line, opacity: 0.55 } });
        n.push({ tag: 'circle', attrs: { cx: c.X + c.W - cass * 0.5, cy: c.Y + cass * 0.5, r: Math.max(0.8, cass * 0.2), fill: c.line, opacity: 0.55 } });
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.02, y1: c.Y + cass + 1.6, x2: c.X + c.W * 0.98, y2: c.Y + cass + 1.6, stroke: c.line, 'stroke-width': 2, opacity: 0.5, 'stroke-linecap': 'round' } });
        return n;
      }

      /* flat — a panel and its pedestal. */
      n.push({ tag: 'rect', attrs: frame(c, { rx: 1.5 }) });
      n.push({ tag: 'rect', attrs: { x: c.X + 2, y: c.Y + 1.5, width: Math.max(1, c.W - 4), height: Math.max(1, c.H - 3), fill: c.line, opacity: 0.35 } });
      n.push({ tag: 'rect', attrs: { x: cx - c.W * 0.09, y: c.Y + c.H, width: c.W * 0.18, height: Math.max(1.4, c.H * 0.55), rx: 1, fill: c.line, opacity: 0.45 } });
      return n;
    },

    bench(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 2 }) }];
      const slats = Math.min(32, Math.max(2, Math.round(num(c.p.slats, 4))));
      if (hasFinish(c)) {
        for (let i = 0; i < slats; i++) n.push(furniturePanel(c, 0, i / slats, 1, 1 / slats,
          'url(#fpsFold)', { stroke: 'none' }));
        for (const x of [0.08, 0.92]) for (const y of [0.5 / slats, 1 - 0.5 / slats]) {
          n.push(dot(c, c.X + c.W * x, c.Y + c.H * y, Math.min(c.W * 0.02, c.H * 0.16 / slats), c.line));
        }
      }
      for (let i = 1; i < slats; i++) {
        const y = c.Y + (c.H * i) / slats;
        n.push({ tag: 'line', attrs: { x1: c.X, y1: y, x2: c.X + c.W, y2: y, stroke: c.line, 'stroke-width': 0.8 } });
      }
      return n;
    },

    mirror(c) {
      if (c.relief) return [
        mk('rect', frame(c, { fill: 'url(#fpsChrome)', rx: Math.min(c.W, c.H) * 0.22 })),
        mk('rect', { x: c.X + c.W * 0.035, y: c.Y + c.H * 0.12, width: c.W * 0.93, height: c.H * 0.76,
          fill: c.t.apertureGlass, opacity: 0.6 }),
      ];
      return [{ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, fill: c.t.apertureGlass, opacity: 0.28, stroke: c.line, 'stroke-width': 1.4 } }];
    },

    curtain(c) {
      const n = [];
      const waves = Math.max(3, Math.min(96, Math.round(c.W / 8)));
      if (c.relief) {
        n.push(mk('rect', frame(c, { fill: 'url(#fpsFold)', rx: c.H * 0.2, opacity: 0.76 })));
      }
      let d = `M ${c.X} ${c.Y}`;
      for (let i = 0; i < waves; i++) {
        const x0 = c.X + (c.W * i) / waves, x1 = c.X + (c.W * (i + 1)) / waves;
        d += ` Q ${(x0 + x1) / 2} ${c.Y + c.H * (i % 2 ? -0.6 : 1.6)} ${x1} ${c.Y}`;
      }
      n.push({ tag: 'path', attrs: { d, fill: 'none', stroke: c.line, 'stroke-width': 1.6, opacity: 0.8 } });
      return n;
    },

    /* ---------------------------------------------------------- outdoors */

    /* Water reads as water: a tinted body with ripple lines across it, and a
     * ladder on the near edge so a pool is not just a blue rectangle. `shape`
     * makes it a kidney or a circle without a second function. */
    pool(c) {
      if (c.relief) {
        const variant = c.p.variant || c.p.shape || 'rectangular';
        const round = variant === 'oval' || variant === 'round', kidney = variant === 'kidney';
        const { X: x, Y: y, W: w, H: h } = c;
        const rim = Math.min(c.P.S(0.7), w * 0.065, h * 0.065);
        const edge = (inset, fill, stroke = 'none', width = 0) => {
          const attrs = { fill, stroke, 'stroke-width': width };
          if (kidney) return mk('path', { ...attrs, 'vector-effect': 'non-scaling-stroke',
            transform: `translate(${x + inset} ${y + inset}) scale(${(w - inset * 2) / 100} ${(h - inset * 2) / 100})`,
            d: 'M0 57C0 15 20 0 36 8C57 20 58 0 78 0C108 0 107 80 75 80C49 80 45 100 24 100C8 100 0 84 0 57Z' });
          if (round) return mk('ellipse', { ...attrs, cx: x + w / 2, cy: y + h / 2, rx: w / 2 - inset, ry: h / 2 - inset });
          return mk('rect', { ...attrs, x: x + inset, y: y + inset, width: w - 2 * inset, height: h - 2 * inset,
            rx: Math.max(0, num(c.p.radius, 6) - inset * 0.5) });
        };
        const transform = `translate(${x} ${y}) scale(${w / 100} ${h / 100})`;
        const n = [
          edge(0, c.fill, c.line, 1.2), edge(0, 'url(#fpsFold)'),
          edge(rim * 0.67, 'none', '#fffcf4', 1.2), edge(rim, c.t.coolTint, c.t.coolRim, 2),
          edge(rim, 'url(#fpsWater)'), edge(rim * 1.26, 'none', '#ffffff80', 0.85),
          mk('path', { transform, d: 'M18 35q4 -3 8 0t8 0t8 0M25 39q4 -3 8 0t8 0M57 54q5 -3 10 0t10 0M63 59q4 -3 8 0t8 0M32 70q4 -3 8 0t8 0',
            fill: 'none', stroke: '#edffff', 'stroke-linecap': 'round', 'stroke-width': 0.85, opacity: 0.67 }),
        ];
        if (c.p.ladder !== false) {
          const s = Math.min(c.P.S(2), w * 0.13, h * 0.2);
          const rails = { d: 'M0 0V100M100 0V100M0 46H100M0 81H100', fill: 'none', 'stroke-linecap': 'round',
            transform: `translate(${x + w * (round ? 0.5 : 0.76) - s / 2} ${y + rim * 0.24}) scale(${s / 100})` };
          n.push(mk('path', { ...rails, stroke: '#254254', 'stroke-width': 14 }),
            mk('path', { ...rails, stroke: 'url(#fpsChrome)', 'stroke-width': 9 }));
        }
        return n;
      }
      const variant = c.p.variant || c.p.shape || 'rectangular';
      const round = variant === 'round' || variant === 'oval';
      const kidney = variant === 'kidney';
      if (kidney) {
        const x = c.X, y = c.Y, w = c.W, h = c.H;
        return [
          { tag: 'path', attrs: { d: `M ${x + w * 0.12} ${y + h * 0.2} C ${x + w * 0.34} ${y - h * 0.08} ${x + w * 0.62} ${y + h * 0.14} ${x + w * 0.78} ${y + h * 0.06} C ${x + w * 1.02} ${y - h * 0.02} ${x + w * 1.07} ${y + h * 0.52} ${x + w * 0.84} ${y + h * 0.74} C ${x + w * 0.66} ${y + h * 0.93} ${x + w * 0.47} ${y + h * 0.7} ${x + w * 0.28} ${y + h * 0.92} C ${x + w * 0.04} ${y + h * 1.07} ${x - w * 0.08} ${y + h * 0.43} ${x + w * 0.12} ${y + h * 0.2} Z`, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.6 } },
          { tag: 'path', attrs: { d: `M ${x + w * 0.2} ${y + h * 0.46} Q ${x + w * 0.36} ${y + h * 0.38} ${x + w * 0.52} ${y + h * 0.46} T ${x + w * 0.82} ${y + h * 0.46}`, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1, opacity: 0.55 } },
        ];
      }
      const n = [{
        tag: round ? 'ellipse' : 'rect',
        attrs: round
          ? { cx: c.X + c.W / 2, cy: c.Y + c.H / 2, rx: c.W / 2, ry: c.H / 2, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.6 }
          : { x: c.X, y: c.Y, width: c.W, height: c.H, rx: num(c.p.radius, 6), fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.6 },
      }];
      const rows = Math.max(2, Math.round(c.H / 26));
      for (let i = 1; i <= rows; i++) {
        const y = c.Y + (c.H * i) / (rows + 1);
        const inset = c.W * 0.12;
        n.push({
          tag: 'path',
          attrs: {
            d: `M ${c.X + inset} ${y} q ${c.W * 0.13} -3 ${c.W * 0.26} 0 q ${c.W * 0.13} 3 ${c.W * 0.26} 0`,
            fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1.1, opacity: 0.5,
          },
        });
      }
      if (c.p.ladder !== false) {
        const lx = c.X + c.W * 0.78, ly = c.Y - 2, lw = Math.min(c.P.S(2), c.W * 0.16);
        n.push({ tag: 'line', attrs: { x1: lx, y1: ly, x2: lx, y2: ly + 8, stroke: c.line, 'stroke-width': 1.4 } });
        n.push({ tag: 'line', attrs: { x1: lx + lw, y1: ly, x2: lx + lw, y2: ly + 8, stroke: c.line, 'stroke-width': 1.4 } });
        n.push({ tag: 'line', attrs: { x1: lx, y1: ly + 4, x2: lx + lw, y2: ly + 4, stroke: c.line, 'stroke-width': 1.2 } });
      }
      return n;
    },

    /* Mown grass. Tufts on a seeded grid rather than randomly, so the lawn does
     * not shimmer on every repaint — the same rule the flooring generators use. */
    lawn(c) {
      const { X: x, Y: y, W: w, H: h } = c;
      const n = [mk('rect', frame(c, { rx: 3, fill: c.t.levelOk, opacity: c.relief ? 0.31 : 0.18, stroke: c.t.levelOk }))];
      if (!c.relief) return n;
      let stripes = '', tufts = '';
      const step = Math.max(12, Math.sqrt(w * h / 360), Math.max(w, h) / 160);
      for (let i = 0; i < 8; i += 2) stripes += `M${x + w * i / 8} ${y}h${w / 8}v${h}h${-w / 8}Z`;
      for (let i = 0; i < Math.floor(w / step); i++) for (let j = 0; j < Math.floor(h / step); j++) {
        const bx = Math.round((i + 0.25 + (i * 5 + j * 7) % 13 / 26) * step);
        const by = Math.round((j + 0.4 + (i * 7 + j * 3) % 11 / 22) * step);
        tufts += `M${bx} ${by}l-2 -3m2 3l1 -4m-1 4l2 -2`;
      }
      n.push(mk('path', { d: stripes, fill: '#d3f187', opacity: 0.19 }),
        mk('path', { d: tufts, transform: `translate(${x} ${y})`, stroke: c.t.levelOk, opacity: 0.43, fill: 'none', 'stroke-width': 0.9 }));
      return n;
    },

    garden_bed(c) {
      if (c.relief && c.fill !== 'transparent' && c.fill !== 'none') {
        const { X: x, Y: y, W: w, H: h } = c, rim = Math.min(w, h) * 0.075;
        const soil = { x: x + rim, y: y + rim, width: w - rim * 2, height: h - rim * 2, rx: 2 };
        const n = [mk('rect', frame(c, { rx: 2 })), mk('rect', frame(c, { rx: 2, fill: 'url(#fpsFold)' })),
          mk('rect', { ...soil, fill: '#523824', opacity: 0.87 }), mk('rect', { ...soil, fill: 'url(#fpsCushion)' })];
        const size = Math.max(Math.min(w, h) / 2, Math.max(w, h) / 12);
        const cols = Math.max(1, Math.round(w / size)), rows = Math.max(1, Math.round(h / size));
        const scale = Math.min(soil.width / cols, soil.height / rows) / 100;
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          const transform = `translate(${soil.x + (i + 0.5) * soil.width / cols} ${soil.y + (j + 0.5) * soil.height / rows}) rotate(${i * 39 + j * 53}) scale(${scale})`;
          n.push(mk('path', { transform, d: 'M0 0Q-41 17 -46 -14Q-23 -30 0 0Q-13 -33 17 -45Q33 -15 0 0Q35 -14 46 16Q23 29 0 0Q18 36 -14 45Q-31 21 0 0', fill: '#608e3b' }),
            mk('path', { transform, d: 'M0 0Q-33 -8 -22 -35Q4 -31 0 0Q16 -31 36 -20Q35 2 0 0Q31 4 21 32Q-6 26 0 0Q-7 30 -32 23Q-31 3 0 0', fill: '#a0c853' }));
        }
        return n;
      }
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 2, 'stroke-width': 2 }) }];
      const rows = Math.max(2, Math.min(6, Math.round(c.H / Math.max(8, c.W * 0.12))));
      for (let i = 0; i < rows; i++) {
        const y = c.Y + c.H * (i + 0.5) / rows;
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.08, y1: y, x2: c.X + c.W * 0.92, y2: y, stroke: c.line, 'stroke-width': 0.9, opacity: 0.65 } });
        for (let j = 1; j < 6; j++) n.push({ tag: 'circle', attrs: { cx: c.X + c.W * j / 6, cy: y, r: Math.max(1, Math.min(c.W, c.H) * 0.035), fill: c.line, opacity: 0.45 } });
      }
      return n;
    },

    hedge(c) {
      const horizontal = c.W >= c.H;
      const w = Math.max(c.W, c.H), h = Math.min(c.W, c.H);
      const transform = horizontal ? `translate(${c.X} ${c.Y})` : `translate(${c.X + c.W} ${c.Y}) rotate(90)`;
      const rnd = c.random || (() => 0.5);
      const steps = Math.max(6, Math.min(180, Math.ceil(w / Math.max(3, h * 0.32))));
      const strip = (top, bottom) => {
        let d = '';
        for (const edge of [0, 1]) for (let i = 0; i <= steps; i++) {
          const x = w * (edge ? steps - i : i) / steps;
          const y = h * (edge ? bottom - rnd() * 0.14 : top + rnd() * 0.14);
          d += (d ? 'L' : 'M') + Math.round(x) + ' ' + Math.round(y);
        }
        return d + 'Z';
      };
      const band = (d, fill, opacity) => ({ tag: 'path', attrs: { d, transform, fill, opacity } });
      const n = [band(strip(0, 1), c.line, 1), band(strip(0, 0.84), c.fill, 1),
        band(strip(0.04, 0.46), '#eff7ab', 0.22)];
      if (c.relief) {
        for (const [color, y] of [[c.line, 0.4], ['#eff7ab', 0.16]]) {
          let leaves = '';
          const size = Math.round(Math.min(w, h) * 0.16);
          for (let i = 0; i < steps * 2; i++) {
            leaves += `M${Math.round(rnd() * (w - size))} ${Math.round(h * (y + rnd() * 0.42))}q0 ${-size} ${size} 0q0 ${size} ${-size} 0Z`;
          }
          n.push(band(leaves, color, 0.31));
        }
      }
      return n;
    },

    pond(c) {
      if (c.relief) {
        const rx = c.W / 2, ry = c.H / 2, cx = c.X + rx, cy = c.Y + ry;
        const edge = { cx, cy, rx, ry };
        const transform = `translate(${cx} ${cy}) scale(${rx / 100} ${ry / 100})`;
        const n = [mk('ellipse', { ...edge, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 2 }),
          mk('ellipse', { ...edge, fill: 'url(#fpsWater)' }), mk('ellipse', { ...edge, fill: 'url(#fpsCrown)', opacity: 0.48 }),
          mk('path', { transform, d: 'M-85 0A85 85 0 0 1 -27 -81M42 74A85 85 0 0 0 84 15M-14 17a23 17 0 1 1 38 4M-4 12a12 8 0 1 1 20 2',
            fill: 'none', stroke: '#f0ffff', opacity: 0.67, 'stroke-width': 2.4 })];
        for (const [x, y, size, angle] of [[-58, 25, 16, 40], [-37, 53, 21, -75], [-58, 47, 11, 190], [45, -37, 24, 60], [14, -48, 13, 120]]) {
          n.push(mk('path', { transform: transform + ` translate(${x} ${y}) rotate(${angle}) scale(${size / 10})`,
            d: 'M0 0L9 -4A10 10 0 1 0 9 4Z', fill: '#82af54', stroke: '#426d45', 'stroke-width': 1 }));
        }
        blossom(n, cx + rx * 0.34, cy - ry * 0.25, Math.min(rx, ry) * 0.16, '#fff0df');
        return n;
      }
      return [
        { tag: 'ellipse', attrs: { cx: c.X + c.W / 2, cy: c.Y + c.H / 2, rx: c.W / 2, ry: c.H / 2, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.4 } },
        { tag: 'ellipse', attrs: { cx: c.X + c.W * 0.42, cy: c.Y + c.H * 0.45, rx: c.W * 0.16, ry: c.H * 0.13, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1, opacity: 0.6 } },
        { tag: 'ellipse', attrs: { cx: c.X + c.W * 0.62, cy: c.Y + c.H * 0.6, rx: c.W * 0.1, ry: c.H * 0.08, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1, opacity: 0.45 } },
      ];
    },

    fountain(c) {
      if (c.relief) {
        const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
        const disc = (size, fill, stroke = 'none') => mk('circle', { cx, cy, r: size * r, fill, stroke, 'stroke-width': 1.2 });
        const n = [disc(1, c.fill, c.line), disc(1, 'url(#fpsCushion)'), disc(0.88, c.t.coolTint, c.t.coolRim),
          disc(0.88, 'url(#fpsWater)'), disc(0.77, 'none', '#d0ffff'), disc(0.37, c.fill, c.line),
          disc(0.37, 'url(#fpsLens)'), disc(0.28, c.t.coolRim), disc(0.28, 'url(#fpsBowl)')];
        for (let i = 0; i < 8; i++) {
          const transform = `translate(${cx} ${cy}) rotate(${i * 45}) scale(${r / 100})`;
          n.push(mk('path', { transform, d: 'M0 -9Q-7 -31 0 -66M-9 -65a9 9 0 1 0 18 0a9 9 0 1 0 -18 0',
            fill: 'none', stroke: '#f5ffff', 'stroke-linecap': 'round', 'stroke-width': 3.5, opacity: 0.88 }));
        }
        n.push(disc(0.14, 'url(#fpsChrome)', c.line));
        return n;
      }
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
      const n = [
        { tag: 'circle', attrs: { cx, cy, r, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.6 } },
        { tag: 'circle', attrs: { cx, cy, r: r * 0.72, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1 } },
        { tag: 'circle', attrs: { cx, cy, r: r * 0.2, fill: c.fill, stroke: c.line, 'stroke-width': 1.1 } },
      ];
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; n.push({ tag: 'path', attrs: { d: `M ${cx + Math.cos(a) * r * 0.23} ${cy + Math.sin(a) * r * 0.23} Q ${cx + Math.cos(a) * r * 0.52} ${cy + Math.sin(a) * r * 0.52} ${cx + Math.cos(a) * r * 0.68} ${cy + Math.sin(a) * r * 0.68}`, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 1, opacity: 0.7 } }); }
      return n;
    },

    gazebo(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const transform = `translate(${c.X + c.W / 2} ${c.Y + c.H / 2}) scale(${c.W / 200} ${c.H / 200})`;
        const d = 'M-41 -100H41L100 -41V41L41 100H-41L-100 41V-41Z';
        const n = [mk('path', { transform, d, fill: c.fill, stroke: c.line, 'stroke-width': 3 })];
        for (let i = 0; i < 8; i++) {
          const facet = transform + ` rotate(${45 * i})`;
          const light = [0.32, 0.18, -0.04, -0.23, -0.32, -0.17, 0.1, 0.36][i];
          n.push(mk('path', { transform: facet, d: 'M0 0L-41 -100H41Z', fill: light > 0 ? '#fff6db' : '#281d20', opacity: Math.abs(light) }),
            mk('path', { transform: facet, d: 'M0 0L-41 -100M-38 -93H38M-32 -78H32M-26 -63H26M-20 -48H20M-14 -33H14',
              fill: 'none', stroke: c.line, 'stroke-width': 1.8, opacity: 0.55 }));
        }
        n.push(mk('path', { transform: transform + ' scale(.25)', d, fill: c.fill, stroke: c.line, 'stroke-width': 11 }),
          mk('path', { transform: transform + ' scale(.25)', d, fill: 'url(#fpsLens)' }));
        return n;
      }
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, rx = c.W / 2, ry = c.H / 2;
      const pts = [];
      for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4; pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
      const polygon = pts.map((p) => p.join(',')).join(' ');
      const n = [{ tag: 'polygon', attrs: { points: polygon, fill: c.fill, 'fill-opacity': 0.35, stroke: c.line, 'stroke-width': 1.5 } }];
      for (let i = 0; i < 8; i++) {
        n.push({ tag: 'line', attrs: { x1: cx, y1: cy, x2: pts[i][0], y2: pts[i][1], stroke: c.line, 'stroke-width': 0.8, opacity: 0.55 } });
        n.push({ tag: 'circle', attrs: { cx: pts[i][0], cy: pts[i][1], r: Math.max(1.5, Math.min(c.W, c.H) * 0.025), fill: c.line } });
      }
      return n;
    },

    deck_chair(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const n = [mk('rect', frame(c, { rx: 4 }))];
        const pad = (left, top, w, h, shade) => {
          const rect = { x: c.X + c.W * left, y: c.Y + c.H * top, width: c.W * w, height: c.H * h, rx: c.W * 0.07 };
          n.push(mk('rect', { ...rect, fill: c.fill, stroke: c.line, 'stroke-width': 0.8 }),
            mk('rect', { ...rect, fill: shade }));
        };
        pad(0.08, 0.37, 0.84, 0.61, 'url(#fpsCushion)');
        pad(0.08, 0.02, 0.84, 0.35, 'url(#fpsFold)');
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
        n.push(mk('path', { transform, d: 'M23 3V96M41 3V96M59 3V96M77 3V96', stroke: '#fff5db', 'stroke-width': 8, opacity: 0.58 }));
        pad(0.17, 0.055, 0.66, 0.12, 'url(#fpsCushion)');
        pad(0, 0.32, 0.1, 0.31, 'url(#fpsFold)');
        pad(0.9, 0.32, 0.1, 0.31, 'url(#fpsFold)');
        return n;
      }
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 4 }) }];
      const split = c.Y + c.H * 0.36;
      n.push({ tag: 'line', attrs: { x1: c.X, y1: split, x2: c.X + c.W, y2: split, stroke: c.line, 'stroke-width': 1.2 } });
      for (let i = 1; i < 5; i++) n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.12, y1: c.Y + c.H * (0.36 + i * 0.11), x2: c.X + c.W * 0.88, y2: c.Y + c.H * (0.36 + i * 0.11), stroke: c.line, 'stroke-width': 0.8, opacity: 0.6 } });
      n.push({ tag: 'rect', attrs: { x: c.X + c.W * 0.1, y: c.Y + c.H * 0.06, width: c.W * 0.8, height: c.H * 0.22, rx: 3, fill: c.line, opacity: 0.28 } });
      return n;
    },

    hammock(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 200} ${c.H / 100})`;
        const d = 'M39 9Q100 29 161 9V91Q100 71 39 91Z';
        const cords = 'M39 10L7 50L39 90M39 30L7 50L39 70M7 50H39';
        const rope = { d: cords, stroke: c.line, 'stroke-width': 1.5, fill: 'none' };
        const post = (cx) => mk('circle', { cx, cy: c.Y + c.H / 2, r: Math.min(c.W * 0.035, c.H * 0.1), fill: c.fill, stroke: c.line, 'stroke-width': 1.5 });
        return [
          mk('path', { transform, ...rope }), mk('path', { transform: transform + ' translate(200 0) scale(-1 1)', ...rope }),
          post(c.X + c.W * 0.035), post(c.X + c.W * 0.965),
          mk('path', { transform, d, fill: c.fill, stroke: c.line, 'stroke-width': 2 }),
          mk('path', { transform, d: 'M39 18Q100 38 161 18M39 28Q100 44 161 28M39 72Q100 56 161 72M39 82Q100 62 161 82',
            fill: 'none', stroke: '#fff6df', opacity: 0.75, 'stroke-width': 5 }),
          mk('path', { transform, d, fill: 'url(#fpsBowl)' }),
          mk('path', { transform, d: 'M39 5V95M161 5V95', stroke: c.line, 'stroke-width': 5, 'stroke-linecap': 'round' }),
        ];
      }
      const cy = c.Y + c.H / 2;
      return [
        { tag: 'circle', attrs: { cx: c.X + c.W * 0.06, cy, r: Math.max(2, c.H * 0.22), fill: c.fill, stroke: c.line, 'stroke-width': 1.4 } },
        { tag: 'circle', attrs: { cx: c.X + c.W * 0.94, cy, r: Math.max(2, c.H * 0.22), fill: c.fill, stroke: c.line, 'stroke-width': 1.4 } },
        { tag: 'path', attrs: { d: `M ${c.X + c.W * 0.1} ${c.Y + c.H * 0.18} Q ${c.X + c.W / 2} ${c.Y + c.H * 0.82} ${c.X + c.W * 0.9} ${c.Y + c.H * 0.18} L ${c.X + c.W * 0.86} ${c.Y + c.H * 0.36} Q ${c.X + c.W / 2} ${c.Y + c.H * 0.98} ${c.X + c.W * 0.14} ${c.Y + c.H * 0.36} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.12, y1: c.Y + c.H * 0.28, x2: c.X + c.W * 0.88, y2: c.Y + c.H * 0.28, stroke: c.line, 'stroke-width': 0.8, 'stroke-dasharray': '3 2', opacity: 0.65 } },
      ];
    },

    swing_set(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, rect } = leisureParts(c);
        const beams = 'M3 95L12 7L19 95M81 95L88 7L97 95M9 7H91';
        const ropes = 'M25 8L27 76M43 8L41 76M57 8L59 76M75 8L73 76';
        const n = [line(beams, c.line, 5), line(beams, c.fill, 3), line(beams, 'url(#fpsFold)', 3),
          line(ropes, '#453a31', 1.9), line(ropes, '#dbcba8', 0.7)];
        for (const x of [23, 55]) {
          n.push(rect(x + 1, 75, 22, 15, 3, '#34324155'), rect(x, 71, 22, 15, 3, c.fill, c.line),
            rect(x, 71, 22, 15, 3, 'url(#fpsFold)'), line(`M${x + 4} 78h14`, c.line, 1.2));
        }
        return n;
      }
      const n = [];
      for (const x of [c.X + c.W * 0.08, c.X + c.W * 0.92]) {
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y, x2: x - c.W * 0.06, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1.6 } });
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y, x2: x + c.W * 0.06, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1.6 } });
      }
      n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.08, y1: c.Y + c.H * 0.08, x2: c.X + c.W * 0.92, y2: c.Y + c.H * 0.08, stroke: c.line, 'stroke-width': 2 } });
      for (const x of [c.X + c.W * 0.38, c.X + c.W * 0.62]) {
        n.push({ tag: 'line', attrs: { x1: x - c.W * 0.045, y1: c.Y + c.H * 0.1, x2: x - c.W * 0.045, y2: c.Y + c.H * 0.66, stroke: c.line, 'stroke-width': 1 } });
        n.push({ tag: 'line', attrs: { x1: x + c.W * 0.045, y1: c.Y + c.H * 0.1, x2: x + c.W * 0.045, y2: c.Y + c.H * 0.66, stroke: c.line, 'stroke-width': 1 } });
        n.push({ tag: 'rect', attrs: { x: x - c.W * 0.08, y: c.Y + c.H * 0.64, width: c.W * 0.16, height: c.H * 0.14, rx: 2, fill: c.fill, stroke: c.line, 'stroke-width': 1 } });
      }
      return n;
    },

    slide(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, path } = leisureParts(c);
        const rail = 'M20 2V50Q20 76 6 95M80 2V50Q80 76 94 95';
        const chute = 'M20 29H80V50Q80 76 94 95Q50 101 6 95Q20 76 20 50Z';
        return [
          line('M20 5H80M20 13H80M20 21H80', c.line, 3),
          path(chute, c.fill, c.line, 2), path(chute, 'url(#fpsBowl)'),
          line('M32 34V50Q32 74 21 91', '#ffffff', 4, 0.64),
          line(rail, c.line, 9), line(rail, c.fill, 5), line(rail, 'url(#fpsFold)', 5),
        ];
      }
      const n = [{ tag: 'path', attrs: { d: `M ${c.X + c.W * 0.18} ${c.Y} H ${c.X + c.W * 0.82} L ${c.X + c.W} ${c.Y + c.H} H ${c.X} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 } }];
      n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.5, y1: c.Y + c.H * 0.08, x2: c.X + c.W * 0.5, y2: c.Y + c.H * 0.9, stroke: c.line, 'stroke-width': 0.9, opacity: 0.5 } });
      for (let i = 1; i < 5; i++) n.push({ tag: 'line', attrs: { x1: c.X + c.W * 0.18, y1: c.Y + c.H * i * 0.1, x2: c.X + c.W * 0.5, y2: c.Y + c.H * i * 0.1, stroke: c.line, 'stroke-width': 0.9 } });
      return n;
    },

    /* A grill: hood, grate lines, and legs. */
    grill(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const round = c.p.variant === 'kamado', r = Math.min(c.W, c.H) / 2;
        const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
        const body = round ? mk('circle', { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 })
          : mk('rect', frame(c, { rx: 3 }));
        const n = [body, mk(body.tag, { ...body.attrs, fill: round ? 'url(#fpsCushion)' : 'url(#fpsFold)' })];
        const transform = `translate(${cx} ${cy}) scale(${round ? r / 100 : c.W / 200} ${round ? r / 100 : c.H / 200})`;
        if (round) {
          n.push(mk('circle', { cx, cy, r: r * 0.77, fill: '#242528', stroke: 'url(#fpsChrome)', 'stroke-width': r * 0.075 }),
            mk('rect', { transform, x: -31, y: 85, width: 62, height: 14, rx: 5, fill: '#614334', stroke: c.line, 'stroke-width': 2 }));
        } else {
          n.push(mk('rect', { transform, x: -72, y: -91, width: 144, height: 139, rx: 6, fill: '#242528', stroke: c.line, 'stroke-width': 3 }),
            mk('rect', { transform, x: -72, y: 48, width: 144, height: 47, rx: 4, fill: 'url(#fpsChrome)' }));
          for (const i of [-1, 0, 1]) {
            const knob = { cx: cx + c.W * i * 0.22, cy: c.Y + c.H * 0.86, r: r * 0.14 };
            n.push(mk('circle', { ...knob, fill: '#202229', stroke: '#e8edf1', 'stroke-width': 0.7 }),
              mk('line', { x1: knob.cx, x2: knob.cx, y1: knob.cy, y2: knob.cy - knob.r, stroke: '#fff', 'stroke-width': 0.9 }));
          }
        }
        let grate = '';
        for (let x = -60; x <= 60; x += 15) {
          const span = Math.round(Math.sqrt(73 * 73 - x * x));
          grate += round ? `M${x} ${-span}V${span}` : `M${x} -85V42`;
        }
        n.push(mk('path', { transform, d: grate, stroke: '#cad4db', 'stroke-width': 5, opacity: 0.86 }));
        return n;
      }
      const variant = c.p.variant || 'cart';
      if (variant === 'kamado') {
        const cx = c.X + c.W / 2, cy = c.Y + c.H / 2, r = Math.min(c.W, c.H) / 2;
        const n = [{ tag: 'circle', attrs: { cx, cy, r, fill: c.fill, stroke: c.line, 'stroke-width': 1.5 } }, { tag: 'circle', attrs: { cx, cy, r: r * 0.68, fill: 'none', stroke: c.line, 'stroke-width': 1 } }];
        for (let i = -2; i <= 2; i++) n.push({ tag: 'line', attrs: { x1: cx + i * r * 0.22, y1: cy - r * 0.55, x2: cx + i * r * 0.22, y2: cy + r * 0.55, stroke: c.line, 'stroke-width': 0.8 } });
        return n;
      }
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 3 }) }];
      const bars = Math.max(3, Math.round(c.W / 7));
      for (let i = 1; i < bars; i++) {
        const x = c.X + (c.W * i) / bars;
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + 2.5, x2: x, y2: c.Y + c.H - 2.5, stroke: c.line, 'stroke-width': 1 } });
      }
      n.push({ tag: 'line', attrs: { x1: c.X + 2, y1: c.Y + c.H, x2: c.X + 2, y2: c.Y + c.H + 4, stroke: c.line, 'stroke-width': 1.3 } });
      n.push({ tag: 'line', attrs: { x1: c.X + c.W - 2, y1: c.Y + c.H, x2: c.X + c.W - 2, y2: c.Y + c.H + 4, stroke: c.line, 'stroke-width': 1.3 } });
      return n;
    },

    /* ------------------------------------------------------------ indoor */

    /* A belt with a console at one end — a treadmill from above. */
    treadmill(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, rect, circle } = leisureParts(c, c.W > c.H);
        return [rect(4, 1, 92, 98, 5, c.fill, c.line), rect(4, 1, 92, 98, 5, 'url(#fpsFold)'),
          rect(17, 22, 66, 72, 2, '#25303a'), rect(17, 22, 66, 72, 2, 'url(#fpsFold)'),
          line('M24 30V90M76 30V90', '#99adbc', 1.6), rect(8, 5, 84, 20, 5, '#364452'),
          rect(28, 8, 44, 9, 1, '#81d4db'), circle(50, 21, 4, '#ec654d'),
          line('M8 17V42M92 17V42', '#334453', 8)];
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'rect', attrs: { x: c.X + 1.5, y: c.Y + c.H * 0.28, width: c.W - 3, height: c.H * 0.62, rx: 2, fill: c.line, opacity: 0.22 } },
        { tag: 'rect', attrs: { x: c.X + 1.5, y: c.Y + 1.5, width: c.W - 3, height: c.H * 0.2, rx: 1.5, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } },
      ];
    },

    /* Cloth, cushions, and the pockets that say which table it is. */
    pool_table(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { rect, circle } = leisureParts(c, c.W < c.H);
        const n = [rect(1, 1, 98, 98, 4, c.fill, c.line), rect(1, 1, 98, 98, 4, 'url(#fpsFold)'),
          rect(5, 9, 90, 82, 3, '#297457', c.line), rect(5, 9, 90, 82, 3, 'url(#fpsCushion)')];
        for (const x of [5, 50, 95]) for (const y of [9, 91]) n.push(circle(x, y, 6, '#211d21'));
        n.push(circle(27, 48, 4, '#fff'), circle(65, 50, 4, '#fac549'), circle(70, 45, 4, '#da4641'),
          circle(70, 55, 4, '#416bc6'), circle(75, 50, 4, '#19232d'));
        return n;
      }
      const n = [
        { tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, rx: 3, fill: c.t.levelOk, opacity: 0.2, stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'rect', attrs: { x: c.X + 3, y: c.Y + 3, width: c.W - 6, height: c.H - 6, rx: 2, fill: 'none', stroke: c.line, 'stroke-width': 0.9, opacity: 0.6 } },
      ];
      for (const [px, py] of [[0, 0], [0.5, 0], [1, 0], [0, 1], [0.5, 1], [1, 1]]) {
        n.push({ tag: 'circle', attrs: { cx: c.X + c.W * px, cy: c.Y + c.H * py, r: 2.1, fill: c.line, opacity: 0.55 } });
      }
      return n;
    },

    table_tennis(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { rect, circle, line } = leisureParts(c, c.W < c.H);
        return [rect(1, 1, 98, 98, 2, c.fill, c.line), rect(1, 1, 98, 98, 2, 'url(#fpsBowl)'),
          rect(4, 5, 92, 90, 1, 'none', '#fff'), line('M4 50H96', '#fff', 1.6),
          line('M50 2V98', '#223849', 4), line('M49 2V98', '#eefaff', 1),
          line('M22 28L14 41M78 72L86 59', '#896747', 4),
          circle(22, 28, 11, '#ba4936'), circle(78, 72, 11, '#243442'), circle(33, 35, 4, '#fff')];
      }
      const n = [{ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, rx: 2, fill: c.fill, stroke: c.line, 'stroke-width': 1.5 } }];
      const vertical = c.W >= c.H;
      if (vertical) n.push({ tag: 'line', attrs: { x1: c.X + c.W / 2, y1: c.Y - 2, x2: c.X + c.W / 2, y2: c.Y + c.H + 2, stroke: c.line, 'stroke-width': 1.6 } });
      else n.push({ tag: 'line', attrs: { x1: c.X - 2, y1: c.Y + c.H / 2, x2: c.X + c.W + 2, y2: c.Y + c.H / 2, stroke: c.line, 'stroke-width': 1.6 } });
      n.push({ tag: 'circle', attrs: { cx: c.X + c.W * 0.25, cy: c.Y + c.H * 0.3, r: Math.max(1.4, Math.min(c.W, c.H) * 0.035), fill: c.line } });
      n.push({ tag: 'circle', attrs: { cx: c.X + c.W * 0.75, cy: c.Y + c.H * 0.7, r: Math.max(1.4, Math.min(c.W, c.H) * 0.035), fill: c.line } });
      return n;
    },

    gym_bench(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, rect } = leisureParts(c, c.W > c.H);
        return [line('M20 12H80M20 90H80M50 12V90', '#596876', 7),
          rect(30, 4, 40, 56, 6, c.fill, c.line), rect(30, 4, 40, 56, 6, 'url(#fpsCushion)'),
          rect(30, 62, 40, 34, 6, c.fill, c.line), rect(30, 62, 40, 34, 6, 'url(#fpsCushion)'),
          rect(1, 22, 98, 4, 1, 'url(#fpsChrome)', c.line),
          line('M9 16V32M18 13V35M82 13V35M91 16V32', '#293440', 7)];
      }
      const n = [
        { tag: 'rect', attrs: { x: c.X + c.W * 0.22, y: c.Y + c.H * 0.08, width: c.W * 0.56, height: c.H * 0.84, rx: 4, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.05, y1: c.Y + c.H * 0.15, x2: c.X + c.W * 0.05, y2: c.Y + c.H * 0.85, stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.95, y1: c.Y + c.H * 0.15, x2: c.X + c.W * 0.95, y2: c.Y + c.H * 0.85, stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'line', attrs: { x1: c.X, y1: c.Y + c.H * 0.26, x2: c.X + c.W, y2: c.Y + c.H * 0.26, stroke: c.line, 'stroke-width': 2 } },
      ];
      for (const x of [c.X + c.W * 0.1, c.X + c.W * 0.9]) n.push({ tag: 'circle', attrs: { cx: x, cy: c.Y + c.H * 0.26, r: Math.min(c.W, c.H) * 0.13, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } });
      return n;
    },

    aquarium(c) {
      if (hasFinish(c)) {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 160} ${c.H / 90})`;
        const path = (d, fill) => mk('path', { transform, d, fill });
        return [mk('rect', frame(c, { rx: 2 })),
          furniturePanel(c, 0.04, 0.07, 0.92, 0.86, '#43bed3', { opacity: 0.65 }),
          path('M19 74Q5 29 23 58Q19 10 32 57Q62 35 35 74ZM137 76Q105 39 131 56Q113 18 139 51Q148 17 147 69Z', '#327c61'),
          path('M49 29Q71 8 90 29Q71 50 49 29L35 40V18ZM107 57Q84 37 64 57Q84 77 107 57L121 46V68Z', '#fa863d'),
          path('M58 23L65 20V38L58 35ZM97 52L90 48V66L97 62Z', '#fff2cc'),
          furniturePanel(c, 0.04, 0.07, 0.92, 0.86, bowlFinish)];
      }
      const n = [
        { tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, rx: 2, fill: c.t.coolTint, stroke: c.t.coolRim, 'stroke-width': 1.6 } },
        { tag: 'rect', attrs: { x: c.X + c.W * 0.08, y: c.Y + c.H * 0.1, width: c.W * 0.84, height: c.H * 0.8, rx: 2, fill: 'none', stroke: c.t.coolRim, 'stroke-width': 0.8, opacity: 0.7 } },
      ];
      for (const [fx, fy] of [[0.25, 0.35], [0.58, 0.62], [0.78, 0.3]]) {
        const x = c.X + c.W * fx, y = c.Y + c.H * fy, s = Math.min(c.W, c.H) * 0.11;
        n.push({ tag: 'path', attrs: { d: `M ${x - s} ${y} Q ${x} ${y - s * 0.7} ${x + s} ${y} Q ${x} ${y + s * 0.7} ${x - s} ${y} M ${x - s} ${y} L ${x - s * 1.55} ${y - s * 0.65} L ${x - s * 1.55} ${y + s * 0.65} Z`, fill: 'none', stroke: c.line, 'stroke-width': 0.9 } });
      }
      return n;
    },

    /* Uprights and shelves — a server rack, a wine rack, a storage bay. */
    rack(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 1.5 }) }];
      const shelves = Math.max(2, Math.round(num(c.p.shelves, 4)));
      for (let i = 1; i < shelves; i++) {
        const y = c.Y + (c.H * i) / shelves;
        n.push({ tag: 'line', attrs: { x1: c.X + 1, y1: y, x2: c.X + c.W - 1, y2: y, stroke: c.line, 'stroke-width': 1 } });
      }
      if (hasFinish(c)) {
        const h = c.H / shelves;
        n.push(plantPath(c, 'M8 0V100M92 0V100', c.line, 5));
        for (let i = 0; i < shelves; i++) n.push(mk('rect', {
          x: c.X + c.W * 0.12, y: c.Y + h * (i + 0.12), width: c.W * 0.76, height: h * 0.76,
          fill: 'url(#fpsFold)', rx: h * 0.1 }));
      }
      return n;
    },

    /* A cot: frame plus the bars that make it one. */
    crib(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 3 }) }];
      const bars = Math.max(3, Math.round(c.W / 6));
      if (hasFinish(c)) {
        let rails = '';
        for (let i = 1; i < Math.min(32, bars); i++) {
          const x = c.X + c.W * i / Math.min(32, bars);
          rails += `M${x} ${c.Y}v${c.H * 0.13}M${x} ${c.Y + c.H}v${-c.H * 0.13}`;
        }
        n.push(furniturePanel(c, 0.065, 0.13, 0.87, 0.74, 'url(#fpsCushion)'),
          furniturePanel(c, 0.12, 0.25, 0.22, 0.5, 'url(#fpsFold)'),
          furniturePanel(c, 0.43, 0.15, 0.48, 0.7, 'url(#fpsFold)'),
          mk('path', { d: rails, stroke: c.line, 'stroke-width': Math.min(2, c.W / bars * 0.32) }));
        return n;
      }
      for (let i = 1; i < bars; i++) {
        const x = c.X + (c.W * i) / bars;
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + 2, x2: x, y2: c.Y + c.H - 2, stroke: c.line, 'stroke-width': 0.9, opacity: 0.75 } });
      }
      return n;
    },

    /* A pitched-roof outline — a shed, a greenhouse, a dog house. */
    shed(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
        return [
          mk('rect', frame(c, { rx: 1.5 })),
          mk('path', { transform, d: 'M0 0H50V100H0Z', fill: '#fff4de', opacity: 0.32 }),
          mk('path', { transform, d: 'M50 0H100V100H50Z', fill: '#201823', opacity: 0.19 }),
          mk('path', { transform, d: 'M10 0V100M20 0V100M30 0V100M40 0V100M60 0V100M70 0V100M80 0V100M90 0V100',
            stroke: c.line, opacity: 0.42, 'stroke-width': 1.2 }),
          mk('path', { transform, d: 'M50 0V100', stroke: c.line, 'stroke-width': 6 }),
          mk('path', { transform, d: 'M49 0V100', stroke: c.fill, 'stroke-width': 3 }),
        ];
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 1.5 }) },
        { tag: 'path', attrs: { d: `M ${c.X} ${c.Y + c.H * 0.34} L ${c.X + c.W / 2} ${c.Y} L ${c.X + c.W} ${c.Y + c.H * 0.34}`, fill: 'none', stroke: c.line, 'stroke-width': 1.3 } },
      ];
    },

    greenhouse(c) {
      if (c.relief) {
        const transform = `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})`;
        const glass = { x: c.X, y: c.Y, width: c.W, height: c.H, rx: 2 };
        const bars = 'M50 0V100M0 25H100M0 50H100M0 75H100';
        return [
          mk('rect', { ...glass, fill: c.t.apertureGlass, 'fill-opacity': 0.35, stroke: c.line, 'stroke-width': 1.5 }),
          mk('path', { transform, d: 'M22 6V94M78 6V94', stroke: '#486e39', 'stroke-width': 26, opacity: 0.48 }),
          mk('rect', { ...glass, fill: 'url(#fpsLens)' }),
          mk('path', { transform, d: 'M4 36L28 2H41L4 55ZM53 79L96 18V28L53 89Z', fill: '#f3fcff', opacity: 0.44 }),
          mk('path', { transform, d: bars, stroke: c.line, 'stroke-width': 2.4 }),
          mk('path', { transform, d: bars, stroke: '#edfaff', 'stroke-width': 1 }),
        ];
      }
      const n = [{ tag: 'rect', attrs: { x: c.X, y: c.Y, width: c.W, height: c.H, rx: 1.5, fill: c.t.apertureGlass, 'fill-opacity': 0.2, stroke: c.line, 'stroke-width': 1.4 } }];
      n.push({ tag: 'line', attrs: { x1: c.X + c.W / 2, y1: c.Y, x2: c.X + c.W / 2, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 1.2 } });
      for (let i = 1; i < 4; i++) n.push({ tag: 'line', attrs: { x1: c.X, y1: c.Y + c.H * i / 4, x2: c.X + c.W, y2: c.Y + c.H * i / 4, stroke: c.line, 'stroke-width': 0.8, opacity: 0.55 } });
      for (let i = 0; i < 3; i++) n.push({ tag: 'circle', attrs: { cx: c.X + c.W * 0.25, cy: c.Y + c.H * (i + 0.5) / 3, r: Math.min(c.W, c.H) * 0.05, fill: c.line, opacity: 0.42 } });
      return n;
    },

    dog_house(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { path, line } = leisureParts(c);
        const roof = 'M2 28L50 3L98 28V98H2Z';
        return [
          path(roof, c.fill, c.line, 2), path(roof, 'url(#fpsFold)'),
          path('M50 3L98 28V98H50Z', '#20151b', 'none', 0, 0.17),
          line('M2 28L50 3L98 28M50 3V54', c.line, 4),
          line('M15 24V96M26 18V96M74 18V96M85 24V96', c.line, 1.5, 0.45),
          path('M32 98V73A18 18 0 0 1 68 73V98Z', '#342c2c', c.line, 3),
        ];
      }
      return [
        { tag: 'path', attrs: { d: `M ${c.X + c.W / 2} ${c.Y} L ${c.X + c.W} ${c.Y + c.H * 0.25} V ${c.Y + c.H} H ${c.X} V ${c.Y + c.H * 0.25} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round' } },
        { tag: 'line', attrs: { x1: c.X + c.W / 2, y1: c.Y, x2: c.X + c.W / 2, y2: c.Y + c.H * 0.72, stroke: c.line, 'stroke-width': 0.9 } },
        { tag: 'path', attrs: { d: `M ${c.X + c.W * 0.34} ${c.Y + c.H} V ${c.Y + c.H * 0.72} A ${c.W * 0.16} ${c.H * 0.16} 0 0 1 ${c.X + c.W * 0.66} ${c.Y + c.H * 0.72} V ${c.Y + c.H}`, fill: 'none', stroke: c.line, 'stroke-width': 1.2 } },
      ];
    },

    /* A bicycle from directly overhead. Wheels are narrow capsules because a
     * tyre seen from above is an edge, never the two side-view circles the old
     * drawing used. The diamond frame, crank, saddle and bars remain legible
     * down to palette size. */
    bike(c) {
      const cx = c.X + c.W / 2, variant = c.p.variant || 'city';
      const sw = Math.max(1, Math.min(c.W, c.H) * 0.035);
      const tyreW = Math.max(2, c.W * 0.12), tyreH = c.H * 0.2;
      const frontY = c.Y + c.H * 0.02, rearY = c.Y + c.H * 0.78;
      const frontAxle = frontY + tyreH * 0.64, rearAxle = rearY + tyreH * 0.38;
      const headY = c.Y + c.H * 0.31, seatY = c.Y + c.H * 0.53, crankY = c.Y + c.H * 0.61;
      const halfFrame = c.W * (variant === 'cargo' ? 0.22 : 0.17);
      const n = [
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: frontY, width: tyreW, height: tyreH, rx: tyreW / 2, fill: c.line, opacity: 0.82 } },
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: rearY, width: tyreW, height: tyreH, rx: tyreW / 2, fill: c.line, opacity: 0.82 } },
        { tag: 'line', attrs: { x1: cx, y1: frontAxle, x2: cx, y2: headY, stroke: c.line, 'stroke-width': sw * 1.15, 'stroke-linecap': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx} ${headY} L ${cx - halfFrame} ${seatY} L ${cx} ${crankY} L ${cx + halfFrame} ${seatY} Z M ${cx - halfFrame} ${seatY} L ${cx} ${rearAxle} M ${cx} ${crankY} L ${cx} ${rearAxle}`, fill: 'none', stroke: c.line, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } },
        { tag: 'circle', attrs: { cx, cy: crankY, r: Math.max(1.5, c.W * 0.09), fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.8 } },
        { tag: 'line', attrs: { x1: cx - c.W * 0.2, y1: crankY, x2: cx + c.W * 0.2, y2: crankY, stroke: c.line, 'stroke-width': sw * 0.8, 'stroke-linecap': 'round' } },
        { tag: 'rect', attrs: { x: cx - c.W * 0.17, y: seatY - c.H * 0.016, width: c.W * 0.34, height: Math.max(2, c.H * 0.055), rx: c.H * 0.025, fill: c.line, opacity: 0.9 } },
      ];
      if (variant === 'road') {
        n.push({ tag: 'path', attrs: { d: `M ${cx - c.W * 0.38} ${c.Y + c.H * 0.235} Q ${cx - c.W * 0.46} ${c.Y + c.H * 0.27} ${cx - c.W * 0.34} ${c.Y + c.H * 0.31} M ${cx + c.W * 0.38} ${c.Y + c.H * 0.235} Q ${cx + c.W * 0.46} ${c.Y + c.H * 0.27} ${cx + c.W * 0.34} ${c.Y + c.H * 0.31} M ${cx - c.W * 0.38} ${c.Y + c.H * 0.235} L ${cx + c.W * 0.38} ${c.Y + c.H * 0.235}`, fill: 'none', stroke: c.line, 'stroke-width': sw * 1.2, 'stroke-linecap': 'round' } });
      } else {
        n.push({ tag: 'path', attrs: { d: `M ${cx - c.W * 0.39} ${c.Y + c.H * 0.25} Q ${cx} ${c.Y + c.H * 0.22} ${cx + c.W * 0.39} ${c.Y + c.H * 0.25}`, fill: 'none', stroke: c.line, 'stroke-width': sw * 1.25, 'stroke-linecap': 'round' } });
      }
      if (variant === 'cargo') {
        n.push({ tag: 'rect', attrs: { x: cx - c.W * 0.34, y: c.Y + c.H * 0.65, width: c.W * 0.68, height: c.H * 0.16, rx: 2, fill: c.fill, stroke: c.line, 'stroke-width': sw } });
        n.push({ tag: 'line', attrs: { x1: cx - c.W * 0.29, y1: c.Y + c.H * 0.69, x2: cx + c.W * 0.29, y2: c.Y + c.H * 0.69, stroke: c.line, 'stroke-width': sw * 0.7, opacity: 0.55 } });
      } else if (variant === 'city') {
        n.push({ tag: 'path', attrs: { d: `M ${cx - c.W * 0.3} ${c.Y + c.H * 0.18} Q ${cx} ${c.Y + c.H * 0.12} ${cx + c.W * 0.3} ${c.Y + c.H * 0.18} L ${cx + c.W * 0.25} ${c.Y + c.H * 0.23} L ${cx - c.W * 0.25} ${c.Y + c.H * 0.23} Z`, fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.8, opacity: 0.78 } });
      }
      return n;
    },

    /* Motor scooter / moped, overhead. The silhouette follows the attached
     * reference: narrow tyres, broad handlebars and front apron, pinched
     * footwell, then a long saddle over the engine and rear wheel. */
    scooter(c) {
      const cx = c.X + c.W / 2, v = c.p.variant || 'classic';
      const sw = Math.max(1, Math.min(c.W, c.H) * 0.035);
      const tyreW = Math.max(2.2, c.W * 0.13);
      const n = [
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: c.Y + c.H * 0.01, width: tyreW, height: c.H * 0.15, rx: tyreW / 2, fill: c.line } },
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: c.Y + c.H * 0.82, width: tyreW, height: c.H * 0.17, rx: tyreW / 2, fill: c.line } },
        { tag: 'path', attrs: { d: `M ${cx - c.W * 0.42} ${c.Y + c.H * 0.21} Q ${cx} ${c.Y + c.H * 0.17} ${cx + c.W * 0.42} ${c.Y + c.H * 0.21}`, fill: 'none', stroke: c.line, 'stroke-width': sw * 1.55, 'stroke-linecap': 'round' } },
        { tag: 'line', attrs: { x1: cx, y1: c.Y + c.H * 0.12, x2: cx, y2: c.Y + c.H * 0.27, stroke: c.line, 'stroke-width': sw * 1.2, 'stroke-linecap': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx} ${c.Y + c.H * 0.24} C ${cx - c.W * 0.36} ${c.Y + c.H * 0.27} ${cx - c.W * 0.39} ${c.Y + c.H * 0.39} ${cx - c.W * 0.25} ${c.Y + c.H * 0.47} C ${cx - c.W * 0.15} ${c.Y + c.H * 0.52} ${cx - c.W * 0.19} ${c.Y + c.H * 0.62} ${cx - c.W * 0.31} ${c.Y + c.H * 0.69} C ${cx - c.W * 0.28} ${c.Y + c.H * 0.79} ${cx - c.W * 0.17} ${c.Y + c.H * 0.87} ${cx} ${c.Y + c.H * 0.9} C ${cx + c.W * 0.17} ${c.Y + c.H * 0.87} ${cx + c.W * 0.28} ${c.Y + c.H * 0.79} ${cx + c.W * 0.31} ${c.Y + c.H * 0.69} C ${cx + c.W * 0.19} ${c.Y + c.H * 0.62} ${cx + c.W * 0.15} ${c.Y + c.H * 0.52} ${cx + c.W * 0.25} ${c.Y + c.H * 0.47} C ${cx + c.W * 0.39} ${c.Y + c.H * 0.39} ${cx + c.W * 0.36} ${c.Y + c.H * 0.27} ${cx} ${c.Y + c.H * 0.24} Z`, fill: c.fill, stroke: c.line, 'stroke-width': sw, 'stroke-linejoin': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx - c.W * 0.17} ${c.Y + c.H * 0.51} Q ${cx} ${c.Y + c.H * 0.46} ${cx + c.W * 0.17} ${c.Y + c.H * 0.51} L ${cx + c.W * 0.2} ${c.Y + c.H * 0.75} Q ${cx} ${c.Y + c.H * 0.81} ${cx - c.W * 0.2} ${c.Y + c.H * 0.75} Z`, fill: c.line, stroke: c.line, 'stroke-width': sw * 0.5, opacity: 0.72 } },
        { tag: 'line', attrs: { x1: cx - c.W * 0.36, y1: c.Y + c.H * 0.43, x2: cx - c.W * 0.49, y2: c.Y + c.H * 0.46, stroke: c.line, 'stroke-width': sw, 'stroke-linecap': 'round' } },
        { tag: 'line', attrs: { x1: cx + c.W * 0.36, y1: c.Y + c.H * 0.43, x2: cx + c.W * 0.49, y2: c.Y + c.H * 0.46, stroke: c.line, 'stroke-width': sw, 'stroke-linecap': 'round' } },
      ];
      if (v === 'maxi') {
        n.push({ tag: 'path', attrs: { d: `M ${cx - c.W * 0.31} ${c.Y + c.H * 0.56} Q ${cx} ${c.Y + c.H * 0.48} ${cx + c.W * 0.31} ${c.Y + c.H * 0.56} L ${cx + c.W * 0.27} ${c.Y + c.H * 0.79} Q ${cx} ${c.Y + c.H * 0.86} ${cx - c.W * 0.27} ${c.Y + c.H * 0.79} Z`, fill: c.line, opacity: 0.32 } });
      } else if (v === 'vintage') {
        n.push({ tag: 'ellipse', attrs: { cx, cy: c.Y + c.H * 0.34, rx: c.W * 0.27, ry: c.H * 0.095, fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.8 } });
      }
      return n;
    },

    /* Motorcycle from above: wheels and forks on the centreline, a sculpted
     * tank and saddle, pegs/exhaust outside the body. Sport and cruiser remain
     * the same class of object without collapsing into one generic lozenge. */
    motorcycle(c) {
      const cx = c.X + c.W / 2, v = c.p.variant || 'standard';
      const sw = Math.max(1, Math.min(c.W, c.H) * 0.035);
      const tyreW = Math.max(2.4, c.W * (v === 'cruiser' ? 0.17 : 0.13));
      const n = [
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: c.Y, width: tyreW, height: c.H * 0.19, rx: tyreW / 2, fill: c.line } },
        { tag: 'rect', attrs: { x: cx - tyreW / 2, y: c.Y + c.H * 0.79, width: tyreW, height: c.H * 0.21, rx: tyreW / 2, fill: c.line } },
        { tag: 'line', attrs: { x1: cx - c.W * 0.11, y1: c.Y + c.H * 0.14, x2: cx - c.W * 0.08, y2: c.Y + c.H * 0.34, stroke: c.line, 'stroke-width': sw, 'stroke-linecap': 'round' } },
        { tag: 'line', attrs: { x1: cx + c.W * 0.11, y1: c.Y + c.H * 0.14, x2: cx + c.W * 0.08, y2: c.Y + c.H * 0.34, stroke: c.line, 'stroke-width': sw, 'stroke-linecap': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx - c.W * (v === 'cruiser' ? 0.46 : 0.39)} ${c.Y + c.H * 0.22} Q ${cx} ${c.Y + c.H * 0.17} ${cx + c.W * (v === 'cruiser' ? 0.46 : 0.39)} ${c.Y + c.H * 0.22}`, fill: 'none', stroke: c.line, 'stroke-width': sw * 1.5, 'stroke-linecap': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx} ${c.Y + c.H * 0.29} C ${cx - c.W * 0.3} ${c.Y + c.H * 0.32} ${cx - c.W * 0.34} ${c.Y + c.H * 0.47} ${cx - c.W * 0.19} ${c.Y + c.H * 0.56} Q ${cx} ${c.Y + c.H * 0.63} ${cx + c.W * 0.19} ${c.Y + c.H * 0.56} C ${cx + c.W * 0.34} ${c.Y + c.H * 0.47} ${cx + c.W * 0.3} ${c.Y + c.H * 0.32} ${cx} ${c.Y + c.H * 0.29} Z`, fill: c.fill, stroke: c.line, 'stroke-width': sw } },
        { tag: 'ellipse', attrs: { cx, cy: c.Y + c.H * 0.44, rx: c.W * 0.2, ry: c.H * 0.12, fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.85 } },
        { tag: 'path', attrs: { d: `M ${cx - c.W * 0.2} ${c.Y + c.H * 0.55} Q ${cx} ${c.Y + c.H * 0.5} ${cx + c.W * 0.2} ${c.Y + c.H * 0.55} L ${cx + c.W * (v === 'sport' ? 0.13 : 0.18)} ${c.Y + c.H * 0.78} Q ${cx} ${c.Y + c.H * 0.82} ${cx - c.W * (v === 'sport' ? 0.13 : 0.18)} ${c.Y + c.H * 0.78} Z`, fill: c.line, opacity: 0.7 } },
        { tag: 'line', attrs: { x1: cx - c.W * 0.38, y1: c.Y + c.H * 0.61, x2: cx + c.W * 0.38, y2: c.Y + c.H * 0.61, stroke: c.line, 'stroke-width': sw, 'stroke-linecap': 'round' } },
        { tag: 'path', attrs: { d: `M ${cx + c.W * 0.22} ${c.Y + c.H * 0.56} Q ${cx + c.W * 0.42} ${c.Y + c.H * 0.68} ${cx + c.W * 0.31} ${c.Y + c.H * 0.84}`, fill: 'none', stroke: c.line, 'stroke-width': sw * 1.3, 'stroke-linecap': 'round' } },
      ];
      if (v === 'sport') n.push({ tag: 'path', attrs: { d: `M ${cx - c.W * 0.22} ${c.Y + c.H * 0.31} Q ${cx} ${c.Y + c.H * 0.22} ${cx + c.W * 0.22} ${c.Y + c.H * 0.31}`, fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.8 } });
      if (v === 'cruiser') n.push({ tag: 'rect', attrs: { x: cx - c.W * 0.29, y: c.Y + c.H * 0.68, width: c.W * 0.58, height: c.H * 0.11, rx: c.H * 0.04, fill: c.fill, stroke: c.line, 'stroke-width': sw * 0.8 } });
      return n;
    },

    /* A flywheel, a frame bar, a handlebar post and a seat post — a
     * stationary bike has no rear wheel to draw, which is the whole
     * difference from `bike` above. */
    exercise_bike(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, path, rect } = leisureParts(c, c.W > c.H);
        return [line('M14 8H86M14 92H86M50 8V92', '#405160', 8),
          rect(34, 14, 32, 50, 10, c.fill, c.line), rect(34, 14, 32, 50, 10, 'url(#fpsCushion)'),
          line('M24 43H40V53H60V63H76', '#516373', 5),
          line('M12 43H27M73 63H88M9 25V13H91V25', '#263341', 8),
          rect(38, 7, 24, 12, 2, '#7bc4d4', c.line),
          path('M43 60Q50 54 57 60L75 80Q50 93 25 80Z', '#28313d')];
      }
      const wheelR = Math.min(c.H, c.W) * 0.42;
      const wcx = c.X + wheelR + 2, wcy = c.Y + c.H / 2;
      const postX = c.X + c.W - Math.max(3, c.W * 0.14);
      const topY = c.Y + c.H * 0.18, botY = c.Y + c.H * 0.86;
      return [
        { tag: 'circle', attrs: { cx: wcx, cy: wcy, r: wheelR, fill: 'none', stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'circle', attrs: { cx: wcx, cy: wcy, r: wheelR * 0.16, fill: c.line } },
        { tag: 'line', attrs: { x1: wcx, y1: wcy, x2: postX, y2: topY, stroke: c.line, 'stroke-width': 1.3 } },
        { tag: 'line', attrs: { x1: wcx, y1: wcy, x2: postX, y2: botY, stroke: c.line, 'stroke-width': 1.3 } },
        { tag: 'line', attrs: { x1: postX - 3, y1: topY, x2: postX + 4, y2: topY, stroke: c.line, 'stroke-width': 1.6, 'stroke-linecap': 'round' } },
        { tag: 'line', attrs: { x1: postX - 3, y1: botY, x2: postX + 4, y2: botY, stroke: c.line, 'stroke-width': 1.6, 'stroke-linecap': 'round' } },
      ];
    },

    /* A single drawer and a knob — the small cousin of `wardrobe`. */
    nightstand(c) {
      if (hasFinish(c)) {
        const n = [mk('rect', frame(c, { rx: Math.min(c.W, c.H) * 0.08 }))];
        for (const y of [0.06, 0.52]) {
          n.push(furniturePanel(c, 0.055, y, 0.89, 0.42, 'url(#fpsFold)'),
            furniturePanel(c, 0.34, y + 0.17, 0.32, 0.085, chromeFinish));
        }
        return n;
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'line', attrs: { x1: c.X, y1: c.Y + c.H * 0.52, x2: c.X + c.W, y2: c.Y + c.H * 0.52, stroke: c.line, 'stroke-width': 1 } },
        { tag: 'circle', attrs: { cx: c.X + c.W / 2, cy: c.Y + c.H * 0.76, r: Math.min(c.W, c.H) * 0.09, fill: c.line, opacity: 0.6 } },
      ];
    },

    /* A glass-topped low table — an inset edge, not a second box like
     * `desk`'s keyboard tray, so it doesn't read as a work surface. */
    coffee_table(c) {
      return [
        { tag: 'rect', attrs: frame(c, { rx: Math.min(c.W, c.H) * 0.22 }) },
        { tag: 'rect', attrs: { x: c.X + c.W * 0.12, y: c.Y + c.H * 0.12, width: c.W * 0.76, height: c.H * 0.76, rx: 3, fill: 'none', stroke: c.line, 'stroke-width': 0.8, opacity: 0.55 } },
      ];
    },

    /* A timber-edged frame with a scatter of sand, not a lawn's solid fill
     * or a rug's dashed border — both already mean something else. */
    sandpit(c) {
      if (c.relief && c.fill !== 'none' && c.fill !== 'transparent') {
        const { line, rect, circle, path } = leisureParts(c);
        let sand = '';
        for (let i = 0; i < 54; i++) sand += `M${12 + i * 43 % 76} ${12 + i * i * 13 % 77}h1`;
        return [
          rect(1, 1, 98, 98, 3, c.fill, c.line), rect(1, 1, 98, 98, 3, 'url(#fpsFold)'),
          rect(8, 8, 84, 84, 1, '#e5c78c', c.line), rect(8, 8, 84, 84, 1, 'url(#fpsCushion)'),
          line(sand, '#805433', 1.7, 0.55), path('M1 25L25 1H1ZM99 75L75 99H99Z', c.fill, c.line, 1.5),
          circle(31, 51, 14, '#b65737'), circle(31, 51, 11, '#f09656'), circle(31, 51, 11, 'url(#fpsBowl)'),
          line('M54 68L75 35', '#82563d', 4), path('M53 56L65 64L57 76Q43 78 45 68Z', '#396887'),
        ];
      }
      const n = [{ tag: 'rect', attrs: frame(c, { rx: 2, 'stroke-width': 2.2 }) }];
      for (const [fx, fy] of [[0.28, 0.32], [0.6, 0.5], [0.4, 0.68], [0.72, 0.28], [0.5, 0.5]]) {
        n.push({ tag: 'circle', attrs: { cx: c.X + c.W * fx, cy: c.Y + c.H * fy, r: Math.min(c.W, c.H) * 0.045, fill: c.line, opacity: 0.4 } });
      }
      return n;
    },

    /* A tapered bin — narrower at the base, the one shape trait that says
     * "bin" rather than "box" at this size. */
    compost(c) {
      const taperTop = c.W * 0.06, taperBot = c.W * 0.16;
      const d = `M ${c.X + taperTop} ${c.Y} L ${c.X + c.W - taperTop} ${c.Y} `
        + `L ${c.X + c.W - taperBot} ${c.Y + c.H} L ${c.X + taperBot} ${c.Y + c.H} Z`;
      return [
        { tag: 'path', attrs: { d, fill: c.fill, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.18, y1: c.Y + c.H * 0.3, x2: c.X + c.W * 0.82, y2: c.Y + c.H * 0.3, stroke: c.line, 'stroke-width': 0.8, opacity: 0.5 } },
      ];
    },

    /* A line between two posts with a few pegs along it, not a bare bar —
     * this is a fixture whose whole footprint IS the line. */
    clothesline(c) {
      const y = c.Y + c.H / 2;
      const n = [
        { tag: 'line', attrs: { x1: c.X, y1: y, x2: c.X + c.W, y2: y, stroke: c.line, 'stroke-width': 1.2 } },
        { tag: 'circle', attrs: { cx: c.X, cy: y, r: 2, fill: c.line } },
        { tag: 'circle', attrs: { cx: c.X + c.W, cy: y, r: 2, fill: c.line } },
      ];
      for (const fx of [0.25, 0.5, 0.75]) {
        n.push({ tag: 'line', attrs: { x1: c.X + c.W * fx, y1: y, x2: c.X + c.W * fx, y2: y + 3, stroke: c.line, 'stroke-width': 1, opacity: 0.6 } });
      }
      return n;
    },

    /* A gate's own leaf: a hinge post, the leaf bar, and its diagonal brace —
     * distinct from `clothesline`'s pegs at the same thin footprint. */
    gate_leaf(c) {
      const y = c.Y + c.H / 2;
      return [
        { tag: 'line', attrs: { x1: c.X, y1: y, x2: c.X + c.W, y2: y, stroke: c.line, 'stroke-width': 1.6 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.1, y1: c.Y, x2: c.X + c.W * 0.9, y2: c.Y + c.H, stroke: c.line, 'stroke-width': 0.8, opacity: 0.55 } },
        { tag: 'circle', attrs: { cx: c.X, cy: y, r: 2.2, fill: c.line } },
      ];
    },

    /* Two crossed lines of stitching, the one detail that separates a padded
     * footstool from a plain low box. */
    ottoman(c) {
      if (hasFinish(c)) {
        const u = Math.min(c.W, c.H), cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
        const n = [mk('rect', frame(c, { rx: u * 0.3 })),
          furniturePanel(c, 0.055, 0.055, 0.89, 0.89, 'url(#fpsCushion)', { rx: u * 0.26 })];
        for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
          n.push(mk('line', { x1: cx, y1: cy, x2: cx + dx * c.W * 0.27, y2: cy + dy * c.H * 0.27,
            stroke: c.line, 'stroke-width': u * 0.035, opacity: 0.34 }));
        }
        n.push(dot(c, cx, cy, u * 0.065, c.line));
        return n;
      }
      return [
        { tag: 'rect', attrs: frame(c, { rx: Math.min(c.W, c.H) * 0.3 }) },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.25, y1: c.Y + c.H * 0.25, x2: c.X + c.W * 0.75, y2: c.Y + c.H * 0.75, stroke: c.line, 'stroke-width': 0.7, opacity: 0.4 } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.75, y1: c.Y + c.H * 0.25, x2: c.X + c.W * 0.25, y2: c.Y + c.H * 0.75, stroke: c.line, 'stroke-width': 0.7, opacity: 0.4 } },
      ];
    },

    /* A recessed dial and a handle bar — small and locked, not just small. */
    safe(c) {
      const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
      return [
        { tag: 'rect', attrs: frame(c, { rx: 2 }) },
        { tag: 'circle', attrs: { cx, cy, r: Math.min(c.W, c.H) * 0.24, fill: 'none', stroke: c.line, 'stroke-width': 1.1 } },
        { tag: 'circle', attrs: { cx, cy, r: Math.min(c.W, c.H) * 0.06, fill: c.line } },
        { tag: 'line', attrs: { x1: c.X + c.W * 0.8, y1: c.Y + c.H * 0.28, x2: c.X + c.W * 0.8, y2: c.Y + c.H * 0.72, stroke: c.line, 'stroke-width': 1.8, 'stroke-linecap': 'round' } },
      ];
    },

    /* Woven uprights, the same idea as `rack`'s shelves turned diagonal so
     * it doesn't read as storage furniture rather than a basket. */
    laundry_basket(c) {
      const n = [{ tag: 'rect', attrs: frame(c, { rx: Math.min(c.W, c.H) * 0.35 }) }];
      if (hasFinish(c)) {
        const u = Math.min(c.W, c.H);
        n.push(furniturePanel(c, 0.1, 0.1, 0.8, 0.8, bowlFinish, { rx: u * 0.29 }),
          furniturePanel(c, 0.14, 0.14, 0.72, 0.72, 'none', { rx: u * 0.24, 'stroke-width': u * 0.085,
            'stroke-dasharray': `${u * 0.048} ${u * 0.06}`, opacity: 0.57 }));
        for (const x of [0.04, 0.895]) n.push(furniturePanel(c, x, 0.36, 0.065, 0.28, c.line));
        return n;
      }
      for (let i = 1; i < 4; i++) {
        const x = c.X + (c.W * i) / 4;
        n.push({ tag: 'line', attrs: { x1: x, y1: c.Y + 1, x2: x, y2: c.Y + c.H - 1, stroke: c.line, 'stroke-width': 0.8, opacity: 0.4 } });
      }
      return n;
    },
  };

  /* ---------------------------------------------------------------- markers */

  /* MARKERS — device marker VARIANTS: the whole body of a marker, not the glyph
   * inside it.
   *
   * A disc with a fan icon in it is a label for a fan. A hub with three blades
   * that turn is a fan. The difference matters on a floor plan, where the point
   * is recognising the room from across it without reading anything — the same
   * argument FURNITURE already makes for a bed having pillows.
   *
   * Organised by FAMILY, because that is the grain at which real objects
   * actually differ. Every device type names a family; a bullet camera and a
   * dome camera are two ways of drawing `camera`, while eleven flavours of
   * binary sensor are one way of drawing `sense`. A type that names no family
   * still gets the old disc-and-icon, which is why this is additive.
   *
   * Each variant receives, and returns flat scene nodes in absolute px:
   *
   *   cx, cy   centre
   *   R        drawn radius — this is what the resize handles change
   *   fill     body fill        line   body stroke
   *   glyph    detail colour    accent the live colour (a running fan's blades)
   *   facing   screen degrees, 0 = up, positive clockwise
   *   on       is it active     pct    0..100 where the domain reports one
   *   spin     animate — state is on AND motion is enabled
   *   p        the item's own props
   *
   * A variant must look right at any R: draw everything in terms of R, never in
   * fixed px, or resizing produces a big circle with a tiny glyph marooned in
   * it. `u = R / 10` is the unit every variant below scales by.
   */

  const MARKERS = {};

  /* Primitives. Terse on purpose — a variant should read as the object it
   * draws, not as a wall of attribute literals. */
  const mk = (tag, attrs) => ({ tag, attrs });
  const body = (c, extra) => mk('circle', Object.assign({ cx: c.cx, cy: c.cy, r: c.R, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }, extra || {}));
  const boxBody = (c, w, h, rx) => mk('rect', {
    x: c.cx - w / 2, y: c.cy - h / 2, width: w, height: h, rx: rx === undefined ? 2 : rx,
    fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2,
  });
  /* Detail stroke: everything drawn INSIDE a body, in the glyph colour. */
  const d = (c, path, w) => mk('path', { d: path, fill: 'none', stroke: c.glyph, 'stroke-width': w || 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const ln = (c, x1, y1, x2, y2, w) => mk('line', { x1, y1, x2, y2, stroke: c.glyph, 'stroke-width': w || 1.3, 'stroke-linecap': 'round' });
  const dot = (c, x, y, r, col) => mk('circle', { cx: x, cy: y, r, fill: col || c.glyph });
  /* A lit bulb, for the lamp families below: opacity carries the dimmer level
   * (`c.bright`, 0.15..1) the same way the room's own glow pool already does,
   * so a fixture dimmed to 20% doesn't draw as fully lit as one at 100% —
   * only the families that pass `bright` (see plan-scene.js) use this; every
   * other caller of `dot` is untouched. A switch that cannot report a level
   * gets `bright` defaulted to 1, matching `lampOutput`'s own "cannot report
   * -> full" rule, so a dumb on/off lamp still reads as fully lit. */
  const bulbDot = (c, x, y, r) => mk('circle', {
    cx: x, cy: y, r, fill: c.on ? c.accent : c.glyph,
    opacity: c.on ? 0.4 + 0.6 * num(c.bright, 1) : 1,
    // A lit housing and its bulb share a colour. A fine socket separates them.
    ...(c.on ? { stroke: c.glyph, 'stroke-width': Math.min(1, r * 0.48), 'stroke-opacity': 0.76 } : {}),
  });
  const rect = (c, x, y, w, h, extra) => mk('rect', Object.assign({ x, y, width: w, height: h, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 }, extra || {}));
  /* Turn a node list about the marker centre, for variants with a front. */
  const face = (c, nodes) => (c.facing % 360 === 0 ? nodes : nodes.map((n) => ({
    tag: n.tag,
    text: n.text,
    children: n.children,
    attrs: Object.assign({}, n.attrs, { transform: `rotate(${c.facing} ${c.cx} ${c.cy})` }),
  })));

  /* ---- fan ----
   * The blades are a group so one CSS animation turns all of them; `facing` is
   * baked into each blade's own angle rather than wrapping the group in a
   * second rotate, because a presentation transform would lose to the spin. */
  function bladeGroup(c, count, shape) {
    const g = { tag: 'g', attrs: { class: c.spin ? 'fps-spin' : null, style: c.spin ? `--fps-o:${c.cx}px ${c.cy}px;--fps-d:${c.period || '1.4s'}` : null, 'pointer-events': 'none' }, children: [] };
    for (let i = 0; i < count; i++) {
      const a = c.facing + (i * 360) / count;
      let d;
      if (shape === 'tapered') {
        d = `M ${c.cx - c.R * 0.065} ${c.cy - c.R * 0.13} C ${c.cx - c.R * 0.09} ${c.cy - c.R * 0.42} ${c.cx - c.R * 0.12} ${c.cy - c.R * 0.83} ${c.cx - c.R * 0.07} ${c.cy - c.R * 0.96} C ${c.cx} ${c.cy - c.R * 1.01} ${c.cx + c.R * 0.09} ${c.cy - c.R * 0.96} ${c.cx + c.R * 0.1} ${c.cy - c.R * 0.83} L ${c.cx + c.R * 0.065} ${c.cy - c.R * 0.13} Z`;
      } else if (shape === 'paddle') {
        /* A broad, nearly straight blade with a softly rounded outer end. */
        d = `M ${c.cx - c.R * 0.085} ${c.cy - c.R * 0.13} L ${c.cx - c.R * 0.18} ${c.cy - c.R * 0.82} Q ${c.cx - c.R * 0.17} ${c.cy - c.R * 1.01} ${c.cx} ${c.cy - c.R * 1.02} Q ${c.cx + c.R * 0.17} ${c.cy - c.R * 1.01} ${c.cx + c.R * 0.18} ${c.cy - c.R * 0.82} L ${c.cx + c.R * 0.085} ${c.cy - c.R * 0.13} Z`;
      } else if (shape === 'scimitar') {
        /* A swept wing: both edges bend to the same side instead of making a
         * symmetric petal, so its direction remains legible while stopped. */
        d = `M ${c.cx - c.R * 0.07} ${c.cy - c.R * 0.13} C ${c.cx - c.R * 0.18} ${c.cy - c.R * 0.4} ${c.cx - c.R * 0.43} ${c.cy - c.R * 0.64} ${c.cx - c.R * 0.5} ${c.cy - c.R * 0.82} C ${c.cx - c.R * 0.55} ${c.cy - c.R * 0.96} ${c.cx - c.R * 0.4} ${c.cy - c.R * 1.04} ${c.cx - c.R * 0.24} ${c.cy - c.R * 0.95} C ${c.cx - c.R * 0.05} ${c.cy - c.R * 0.84} ${c.cx + c.R * 0.07} ${c.cy - c.R * 0.48} ${c.cx + c.R * 0.09} ${c.cy - c.R * 0.13} Z`;
      } else if (shape === 'tropical') {
        /* Leaf fans are intentionally widest through the middle rather than
         * at the tip; this is a plan-view leaf, not a generic fat airfoil. */
        d = `M ${c.cx - c.R * 0.07} ${c.cy - c.R * 0.13} C ${c.cx - c.R * 0.35} ${c.cy - c.R * 0.36} ${c.cx - c.R * 0.43} ${c.cy - c.R * 0.7} ${c.cx - c.R * 0.15} ${c.cy - c.R * 0.96} Q ${c.cx} ${c.cy - c.R * 1.08} ${c.cx + c.R * 0.16} ${c.cy - c.R * 0.95} C ${c.cx + c.R * 0.43} ${c.cy - c.R * 0.69} ${c.cx + c.R * 0.34} ${c.cy - c.R * 0.35} ${c.cx + c.R * 0.07} ${c.cy - c.R * 0.13} Z`;
      } else if (shape === 'broad') {
        /* The wide swept blade of a fan built around a light: the motor is
         * small because the lamp is what hangs below it, and the blades are
         * correspondingly generous. Same reach as the standard airfoil — the
         * sweep is a real measurement in feet and must not drift — but close
         * to half as wide again through its outer third. */
        d = `M ${c.cx - c.R * 0.09} ${c.cy - c.R * 0.13} C ${c.cx - c.R * 0.14} ${c.cy - c.R * 0.36} ${c.cx - c.R * 0.42} ${c.cy - c.R * 0.64} ${c.cx - c.R * 0.31} ${c.cy - c.R * 0.87} C ${c.cx - c.R * 0.23} ${c.cy - c.R * 1.02} ${c.cx + c.R * 0.1} ${c.cy - c.R * 1.02} ${c.cx + c.R * 0.18} ${c.cy - c.R * 0.89} C ${c.cx + c.R * 0.25} ${c.cy - c.R * 0.67} ${c.cx + c.R * 0.1} ${c.cy - c.R * 0.36} ${c.cx + c.R * 0.09} ${c.cy - c.R * 0.13} Z`;
      } else if (shape === 'plank') {
        /* A flat plank with squared corners and almost parallel edges. The
         * BLDC fans that are now the default fitting in new houses here are
         * pressed sheet rather than a moulded aerofoil, and in plan that reads
         * as a straight-sided blade with a cut end, not a petal. */
        d = `M ${c.cx - c.R * 0.09} ${c.cy - c.R * 0.15} L ${c.cx - c.R * 0.125} ${c.cy - c.R * 0.97} L ${c.cx + c.R * 0.125} ${c.cy - c.R * 0.97} L ${c.cx + c.R * 0.09} ${c.cy - c.R * 0.15} Z`;
      } else if (shape === 'industrial') {
        /* Narrow stamped-metal wings, with a slight rake and clipped end. */
        d = `M ${c.cx - c.R * 0.055} ${c.cy - c.R * 0.13} L ${c.cx - c.R * 0.13} ${c.cy - c.R * 0.91} L ${c.cx - c.R * 0.04} ${c.cy - c.R} L ${c.cx + c.R * 0.1} ${c.cy - c.R * 0.94} L ${c.cx + c.R * 0.055} ${c.cy - c.R * 0.13} Z`;
      }
      if (d) {
        g.children.push(mk('path', {
          d,
          fill: c.on ? c.accent : c.glyph, opacity: c.spin ? 0.6 : 0.85,
          transform: `rotate(${a} ${c.cx} ${c.cy})`,
        }));
      } else {
        /* Swept airfoil blade: narrow at the hub, broad through its outer
         * third, rounded at the end. Unlike an ellipse it does not overlap the
         * neighbouring blades into a three-petal cartoon. */
        g.children.push(mk('path', {
          d: `M ${c.cx - c.R * 0.08} ${c.cy - c.R * 0.13} C ${c.cx - c.R * 0.1} ${c.cy - c.R * 0.34} ${c.cx - c.R * 0.31} ${c.cy - c.R * 0.68} ${c.cx - c.R * 0.24} ${c.cy - c.R * 0.88} C ${c.cx - c.R * 0.18} ${c.cy - c.R * 1.01} ${c.cx + c.R * 0.07} ${c.cy - c.R * 1.01} ${c.cx + c.R * 0.13} ${c.cy - c.R * 0.9} C ${c.cx + c.R * 0.18} ${c.cy - c.R * 0.7} ${c.cx + c.R * 0.08} ${c.cy - c.R * 0.36} ${c.cx + c.R * 0.08} ${c.cy - c.R * 0.13} Z`,
          fill: c.on ? c.accent : c.glyph, opacity: c.spin ? 0.6 : 0.85,
          transform: `rotate(${a} ${c.cx} ${c.cy})`,
        }));
      }
    }
    if (c.relief) {
      // A bevel on the original paths keeps the rotor at one node per blade.
      for (const blade of g.children) Object.assign(blade.attrs, {
        stroke: 'url(#fpsChrome)', 'stroke-width': c.R * 0.044, 'stroke-linejoin': 'round',
        opacity: c.spin ? 0.78 : 0.94,
      });
    }
    return g;
  }
  MARKERS.fan = {
    /* Preserve the three-blade default for existing plans. */
    /* A ceiling fan has no full-size circular shell. `body(c)` used to draw
     * one behind the blades; the exposed pieces of its rim were the mysterious
     * extra arcs in the user's screenshot. Only the hub belongs here. */
    blades3: (c) => [bladeGroup(c, 3), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.23, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.1, c.line)],
    blades4: (c) => [bladeGroup(c, 4), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.23, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.1, c.line)],
    blades5: (c) => [bladeGroup(c, 5), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.23, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.1, c.line)],
    /* A DC fan's blades are wide and few, and that is most of how you tell one
     * from a builder's-special three-blade at a glance. */
    slim: (c) => [bladeGroup(c, 2, 'tapered'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.19, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.08, c.line)],
    paddle3: (c) => [bladeGroup(c, 3, 'paddle'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.22, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.09, c.line)],
    scimitar3: (c) => [bladeGroup(c, 3, 'scimitar'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.2, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.08, c.line)],
    tropical3: (c) => [bladeGroup(c, 3, 'tropical'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.24, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.1, c.line)],
    industrial4: (c) => [bladeGroup(c, 4, 'industrial'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.17, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.07, c.line)],
    /* Straight planks and a ring of indicator LEDs under the motor: the BLDC
     * fan almost every new house here is fitted with. The ring is not
     * decoration — it is lit whenever the fan is, so it is drawn in the accent
     * when running and in the glyph colour when it is not, which is also what
     * makes this look read as ON from across a plan. */
    plank3: (c) => {
      const n = [bladeGroup(c, 3, 'plank'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.26, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 })];
      for (let i = 0; i < 6; i++) {
        const a = ((c.facing + i * 60) * Math.PI) / 180;
        const ring = c.lamp ? (c.lamp.on ? c.lamp.colour : c.glyph) : (c.on ? c.accent : c.glyph);
        n.push(dot(c, c.cx + Math.cos(a) * c.R * 0.15, c.cy + Math.sin(a) * c.R * 0.15, c.R * 0.045, ring));
      }
      return n;
    },
    /* A fan with the light built into it, which is a different object from a
     * fan hung beside a separate fitting: one motor, one canopy, and the lamp
     * under the hub rather than next to it. The disc carries `bright` for the
     * same reason a lamp marker's bulbs do — a fan light dimmed to a fifth
     * should not draw as brightly as one at full. */
    lightkit3: (c) => [
      /* Broad blades and a SMALL head. The first cut of this look gave it the
       * largest hub of any ceiling fan here — 0.34R against 0.17–0.26 for
       * every other — which read as a dinner plate with three little wings.
       * It is the wrong way round: a fan built around a light has a compact
       * motor precisely because the lamp is what hangs below it. */
      bladeGroup(c, 3, 'broad'),
      mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.26, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }),
      /* An unlit diffuser is NOT the colour of the housing it sits in — a lens
       * is opal whatever the fitting is made of, which is why you can still
       * see where the light is on a black fan in a dark room. Drawing it in
       * `fill` said the opposite, and a matte-black fan over a night scrim
       * collapsed into one dark disc: a fan that had stopped reading as a fan.
       * `contrastOn` derives it from the housing instead, so it is pale on a
       * dark fan and dark on a pale one and cannot vanish into either. */
      /* With a light bound to it (`c.lamp`) the diffuser is lit by that light
       * in its own colour and level; with none, by the fan, as it always was. */
      ((lit, col, lvl) => mk('circle', {
        cx: c.cx, cy: c.cy, r: c.R * 0.17,
        fill: lit ? col : contrastOn(c.fill, 0.5), stroke: c.line, 'stroke-width': 1.1,
        opacity: lit ? 0.4 + 0.6 * num(lvl, 1) : 1,
      }))(c.lamp ? c.lamp.on : c.on, c.lamp ? c.lamp.colour : c.accent, c.lamp ? c.lamp.bright : c.bright),
      dot(c, c.cx, c.cy, c.R * 0.055, c.line),
    ],
    /* The count field predates the Look grid. Keeping one variable-count look
     * makes that field truthful while the named looks keep recognisable,
     * stable silhouettes. Hand-edited values are clamped where they draw. */
    custom: (c) => [bladeGroup(c, Math.max(2, Math.min(8, Math.round(num(c.p && c.p.blades, 3)))), 'industrial'), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.23, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }), dot(c, c.cx, c.cy, c.R * 0.1, c.line)],
    /* Extractor: blades behind a grille, which is the whole visual difference
     * between a fan you stand under and one in a wall. */
    caged: (c) => {
      const u = c.R / 10;
      const inner = Object.assign({}, c, { R: c.R * 0.7 });
      const n = [body(c), bladeGroup(inner, 5)];
      for (let i = -1; i <= 1; i++) n.push(ln(c, c.cx - c.R * 0.82, c.cy + i * 3.4 * u, c.cx + c.R * 0.82, c.cy + i * 3.4 * u, 1));
      n.push(mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.86, fill: 'none', stroke: c.line, 'stroke-width': 1.1 }));
      return n;
    },
  };

  /* ---- camera ---- the body shape IS the type you bought */
  MARKERS.camera = {
    bullet: (c) => {
      const u = c.R / 10;
      return face(c, [
        rect(c, c.cx - 3.4 * u, c.cy - 2.6 * u, 6.8 * u, 5.2 * u, { rx: 1.4 * u, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 }),
        mk('path', { d: `M ${c.cx + 3.4 * u} ${c.cy - 1.7 * u} L ${c.cx + 6.4 * u} ${c.cy - 3.1 * u} L ${c.cx + 6.4 * u} ${c.cy + 3.1 * u} L ${c.cx + 3.4 * u} ${c.cy + 1.7 * u} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.3 }),
        ln(c, c.cx - 1.4 * u, c.cy + 2.6 * u, c.cx - 1.4 * u, c.cy + 5 * u, 1.4),
      ]);
    },
    dome: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('path', { d: `M ${c.cx - c.R} ${c.cy + 2.2 * u} A ${c.R} ${c.R} 0 0 1 ${c.cx + c.R} ${c.cy + 2.2 * u} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.4 }),
        ln(c, c.cx - c.R, c.cy + 2.2 * u, c.cx + c.R, c.cy + 2.2 * u, 1.4),
        dot(c, c.cx, c.cy - 1 * u, 1.9 * u),
      ]);
    },
    turret(c) {
      const { cx: x, cy: y, R: r } = c;
      const n = [body(c), dot(c, x, y, r * 0.66, c.relief ? '#1e2a3e' : c.glyph),
        dot(c, x, y, r * 0.42, c.relief ? '#316581' : c.fill)];
      if (c.relief) n.push(dot(c, x, y, r * 0.53, 'url(#fpsLens)'),
        dot(c, x - r * 0.2, y - r * 0.22, r * 0.12, '#e2fbff'));
      n.push(dot(c, x, y + r * 0.78, r * 0.105));
      return face(c, n);
    },
    ptz: (c) => {
      const u = c.R / 10;
      return face(c, [
        body(c),
        d(c, `M ${c.cx - 5.6 * u} ${c.cy + 1.4 * u} A ${5.8 * u} ${5.8 * u} 0 0 1 ${c.cx + 5.6 * u} ${c.cy + 1.4 * u}`, 1.2),
        dot(c, c.cx, c.cy - 0.4 * u, 1.8 * u),
        ln(c, c.cx - 3 * u, c.cy + 4.2 * u, c.cx + 3 * u, c.cy + 4.2 * u, 1.4),
      ]);
    },
    cube: (c) => {
      const u = c.R / 10;
      return face(c, [boxBody(c, c.R * 1.7, c.R * 1.7, 1.5 * u), dot(c, c.cx, c.cy, 1.9 * u), ln(c, c.cx, c.cy + 4.6 * u, c.cx, c.cy + 6.4 * u, 1.4)]);
    },
  };

  /* ---- screen ---- */
  MARKERS.screen = {
    /* A flat panel seen FROM ABOVE is a slim bar with a foot sticking back
     * from it — that is the whole shape of the thing on a plan. It used to be
     * drawn 2.3 by 1.4, which from above is a cabinet rather than a screen, and
     * `size` could only grow both halves at once so no amount of dragging made
     * a 55-inch television read as one. `RY` is the depth, so a type declaring
     * a `resize2` draws its real proportion and can be dragged to it. */
    flat: (c) => {
      const u = c.R / 10;
      const dep = (c.RY === undefined ? c.R * 0.7 : c.RY) * 2;
      const half = dep / 2;
      return face(c, [
        boxBody(c, c.R * 2.3, dep, Math.min(1 * u, half)),
        ...(c.relief ? [
          mk('rect', { x: c.cx - c.R, y: c.cy - dep * 0.32, width: c.R * 2, height: dep * 0.64,
            rx: Math.min(0.6 * u, half), fill: '#1b2f48' }),
          mk('path', { d: `M${c.cx - 6 * u} ${c.cy + dep * 0.28}l${u * 4} ${-dep * 0.56}h${4 * u}l${-4 * u} ${dep * 0.56}Z`,
            fill: c.on ? '#87dcff' : '#bcc8d6', opacity: 0.47 }),
        ] : []),
        /* The stand: a spine back from the panel and a foot across it, drawn
         * behind the screen so the depth you set is the PANEL's, not the
         * panel plus its furniture. */
        ln(c, c.cx - 2.4 * u, c.cy + half + 2.6 * u, c.cx + 2.4 * u, c.cy + half + 2.6 * u, 1.4),
        ln(c, c.cx, c.cy + half, c.cx, c.cy + half + 2.6 * u, 1.2),
      ]);
    },
    frame: (c) => {
      const u = c.R / 10;
      const dep = (c.RY === undefined ? c.R * 0.75 : c.RY) * 2;
      return face(c, [boxBody(c, c.R * 2.3, dep, Math.min(0.6 * u, dep / 2)),
        rect(c, c.cx - c.R * 0.94, c.cy - dep * 0.4, c.R * 1.88, dep * 0.8, { rx: 0.4 * u })]);
    },
    projector: (c) => {
      const u = c.R / 10;
      return face(c, [
        boxBody(c, c.R * 1.6, c.R * 1.1, 1.2 * u),
        mk('path', { d: `M ${c.cx + c.R * 0.8} ${c.cy - 2 * u} L ${c.cx + c.R * 1.9} ${c.cy - 4.4 * u} L ${c.cx + c.R * 1.9} ${c.cy + 4.4 * u} L ${c.cx + c.R * 0.8} ${c.cy + 2 * u} Z`, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2, opacity: 0.75 }),
      ]);
    },
    box: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 2, c.R * 0.9, 1 * u), dot(c, c.cx + c.R * 0.66, c.cy, 1.1 * u), ln(c, c.cx - c.R * 0.8, c.cy, c.cx - c.R * 0.1, c.cy, 1.2)];
    },
    /* A CRT is mostly tube: deep, narrower at the back, with a fat bezel round
     * a small glass. Drawn as the same slab as a flat panel it was
     * indistinguishable from one, which is the whole reason to offer it. */
    crt: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('path', {
          d: `M ${c.cx - 8.4 * u} ${c.cy - 6.4 * u} L ${c.cx + 8.4 * u} ${c.cy - 6.4 * u} L ${c.cx + 6 * u} ${c.cy + 6.4 * u} L ${c.cx - 6 * u} ${c.cy + 6.4 * u} Z`,
          fill: c.fill, stroke: c.line, 'stroke-width': 1.3, 'stroke-linejoin': 'round',
        }),
        rect(c, c.cx - 6.2 * u, c.cy - 5.2 * u, 12.4 * u, 7.4 * u, { rx: 1.6 * u }),
        ln(c, c.cx - 2.2 * u, c.cy + 4.6 * u, c.cx + 2.2 * u, c.cy + 4.6 * u, 1.2),
      ]);
    },
    /* A projection screen, rolled down: cassette across the back, sheet under
     * it. Distinct from `projector`, which is the machine throwing at it. */
    drop_screen: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('rect', { x: c.cx - 8 * u, y: c.cy - 5.4 * u, width: 16 * u, height: 2.4 * u, rx: 1 * u, fill: c.fill, stroke: c.line, 'stroke-width': 1.3 }),
        mk('rect', { x: c.cx - 7.2 * u, y: c.cy - 3 * u, width: 14.4 * u, height: 7.4 * u, fill: c.glyph, opacity: 0.22 }),
        ln(c, c.cx - 7.2 * u, c.cy + 4.4 * u, c.cx + 7.2 * u, c.cy + 4.4 * u, 1.5),
      ]);
    },
  };

  /* ---- speaker ---- */
  MARKERS.speaker = {
    /* A cabinet speaker is deeper than it is wide, and that depth is a real
     * measurement worth setting — the drivers move with it so a shallow
     * bookshelf box does not draw its cones overlapping. */
    box: (c) => {
      const u = c.R / 10;
      const dep = (c.RY === undefined ? c.R * 1.05 : c.RY) * 2;
      const n = [boxBody(c, c.R * 1.5, dep, Math.min(1.2 * u, dep / 2))];
      for (const [y, r] of [[c.cy - dep * 0.24, Math.min(2.6 * u, dep * 0.15)],
        [c.cy + dep * 0.17, Math.min(4.5 * u, dep * 0.22)]]) {
        n.push(dot(c, c.cx, y, r, c.relief ? '#24334b' : c.glyph),
          dot(c, c.cx, y, r * 0.57, c.relief ? 'url(#fpsChrome)' : c.fill));
      }
      return n;
    },
    round: (c) => [body(c), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.62, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 }), dot(c, c.cx, c.cy, c.R * 0.2)],
    /* A soundbar has a front — it is aimed at the seating, and on a plan that
     * is most of what saying "soundbar" is for. It drew the same at every
     * angle, so `Facing` was a control that did nothing. */
    bar: (c) => {
      const u = c.R / 10;
      const dep = (c.RY === undefined ? c.R * 0.425 : c.RY) * 2;
      const n = [boxBody(c, c.R * 2.6, dep, Math.min(1.6 * u, dep / 2))];
      const r = Math.min(2 * u, dep * 0.32);
      for (let i = -1; i <= 1; i++) n.push(mk('circle', { cx: c.cx + i * 7.4 * u, cy: c.cy, r, fill: 'none', stroke: c.glyph, 'stroke-width': 1.1 }));
      return face(c, n);
    },
    horn: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('path', { d: `M ${c.cx - 4.6 * u} ${c.cy - 2.2 * u} L ${c.cx - 1.4 * u} ${c.cy - 2.2 * u} L ${c.cx + 4.4 * u} ${c.cy - 5.6 * u} L ${c.cx + 4.4 * u} ${c.cy + 5.6 * u} L ${c.cx - 1.4 * u} ${c.cy + 2.2 * u} L ${c.cx - 4.6 * u} ${c.cy + 2.2 * u} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.3, 'stroke-linejoin': 'round' }),
      ]);
    },
  };

  /* Keep the state-coloured casing visible behind the moulded face.
   * All vents scale with their own axis, even on a very shallow wall unit. */
  function appliance(c, w, h) {
    const shell = boxBody(c, w, h, Math.min(w, h) * 0.13);
    if (!c.relief) return [shell];
    return [shell, mk('rect', { ...shell.attrs, fill: 'url(#fpsFold)', stroke: 'none' })];
  }

  function vent(c, x, y, w, h) {
    return mk('rect', { x, y, width: w, height: h, rx: Math.min(w, h) * 0.32,
      fill: c.relief ? '#203248' : c.glyph });
  }

  function indicator(c, x, y, r) {
    return mk('circle', { cx: x, cy: y, r, fill: c.on ? '#82ffde' : c.glyph,
      stroke: c.on ? '#145661' : 'none', 'stroke-width': r * 0.42 });
  }

  MARKERS.cool = {
    split(c) {
      const w = c.R * 2.4, h = num(c.RY, c.R * 0.525) * 2;
      const x = c.cx - w / 2, y = c.cy, u = Math.min(w / 2, h);
      const n = appliance(c, w, h);
      n.push(vent(c, x + w * 0.055, y + h * 0.09, w * 0.89, h * 0.30),
        indicator(c, x + w * 0.86, y - h * 0.18, u * 0.074));
      if (c.relief) {
        n.push(mk('path', { d: `M${x + w * 0.065} ${y + h * 0.14}h${w * 0.87}l${-w * 0.055} ${h * 0.12}h${-w * 0.76}Z`,
          fill: c.on ? '#88ebff' : '#879bae' }),
        mk('path', { d: `M${x + w * 0.09} ${y - h * 0.35}h${w * 0.82}`, fill: 'none',
          stroke: 'white', opacity: 0.77, 'stroke-width': u * 0.052, 'stroke-linecap': 'round' }),
        ln(c, x + w * 0.44, y - h * 0.14, x + w * 0.56, y - h * 0.14, u * 0.055));
      }
      return n;
    },
    cassette(c) {
      const r = c.R * 0.95, x = c.cx, y = c.cy;
      const n = appliance(c, r * 2, r * 2);
      // Four dark discharge slots around a recessed square return grille.
      let slots = '', grille = '';
      for (const s of [-1, 1]) {
        const a = s * r * 0.84, b = s * r * 0.63, t = r * 0.73, v = r * 0.53;
        slots += `M${x - t} ${y + a}H${x + t}L${x + v} ${y + b}H${x - v}Z`
          + `M${x + a} ${y - t}V${y + t}L${x + b} ${y + v}V${y - v}Z`;
      }
      n.push(mk('path', { d: slots, fill: c.relief ? '#293b50' : c.glyph }),
        mk('rect', { x: x - r * 0.5, y: y - r * 0.5, width: r, height: r, rx: r * 0.08,
          fill: c.relief ? 'url(#fpsBowl)' : c.glyph, opacity: c.relief ? 1 : 0.4 }));
      if (c.relief) {
        for (let i = -2; i <= 2; i++) grille += `M${x - r * 0.38} ${y + r * i * 0.16}h${r * 0.76}`;
        n.push(mk('path', { d: grille, stroke: c.glyph, opacity: 0.62, 'stroke-width': r * 0.08 }));
      }
      return n;
    },
    window(c) {
      const w = c.R * 1.9, h = num(c.RY, c.R * 0.7) * 2;
      const x = c.cx - w / 2, y = c.cy - h / 2, u = Math.min(w, h);
      const n = appliance(c, w, h);
      n.push(vent(c, x + w * 0.09, y + h * 0.14, w * 0.62, h * 0.69),
        indicator(c, x + w * 0.85, y + h * 0.28, u * 0.08));
      const slats = [0.31, 0.49, 0.67].map(t => `M${x + w * 0.14} ${y + h * t}h${w * 0.52}`).join('');
      n.push(mk('path', { d: slats, stroke: c.relief ? '#afc9d7' : c.fill, 'stroke-width': h * 0.075 }));
      if (c.relief) n.push(dot(c, x + w * 0.85, y + h * 0.66, u * 0.1, 'url(#fpsChrome)'));
      return n;
    },
    outdoor(c) {
      const w = c.R * 2, h = num(c.RY, c.R * 0.8) * 2;
      const x = c.cx - w * 0.13, y = c.cy, r = Math.min(w * 0.315, h * 0.415);
      const n = appliance(c, w, h);
      n.push(dot(c, x, y, r, c.relief ? '#213448' : c.glyph));
      let blades = '';
      const at = (angle, radius) => `${x + r * radius * Math.cos(angle)} ${y + r * radius * Math.sin(angle)}`;
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4;
        blades += `M${x} ${y}Q${at(a - 0.26, 0.79)} ${at(a + 0.2, 0.88)}Q${at(a + 0.83, 0.97)} ${at(a + 0.86, 0.54)}Z`;
      }
      n.push(mk('path', { d: blades, fill: c.relief ? '#adc4d2' : c.fill }),
        dot(c, x, y, r * 0.22, c.relief ? 'url(#fpsChrome)' : c.fill),
        indicator(c, c.cx + w * 0.335, y - h * 0.23, Math.min(w, h) * 0.065));
      if (c.relief) {
        const g = c.cx + w * 0.235;
        n.push(mk('circle', { cx: x, cy: y, r: r * 0.69, stroke: '#d4e1eb', fill: 'none', 'stroke-width': r * 0.046 }),
          mk('path', { d: [0, 0.12, 0.24].map(t => `M${g} ${y + t * h}h${w * 0.18}`).join(''),
            stroke: c.glyph, 'stroke-width': h * 0.047 }));
      }
      return n;
    },
    portable(c) {
      const r = c.R, x = c.cx, y = c.cy;
      const n = appliance(c, r * 1.2, r * 2);
      n.push(vent(c, x - r * 0.46, y - r * 0.72, r * 0.92, r * 0.48),
        indicator(c, x, y + r * 0.09, r * 0.12));
      if (c.relief) n.push(mk('path', { d: `M${x - r * 0.37} ${y - r * 0.48}h${r * 0.74}`,
        stroke: '#c6dde7', 'stroke-width': r * 0.1 }), ln(c, x - r * 0.38, y + r * 0.74, x + r * 0.38, y + r * 0.74, r * 0.08));
      return n;
    },
  };

  /* ---- heat ---- */
  // A storage heater may be controlled by its own entity or by a smart
  // outlet. Sharing the Look leaves the entity and its actions untouched.
  function rectangularHeater(c) {
    const w = 2 * c.R, h = 2 * num(c.RY, c.R * 0.64);
    const x = c.cx - w / 2, y = c.cy - h / 2, u = Math.min(w * 0.5, h);
    const n = [mk('rect', { x, y, width: w, height: h * 0.86, rx: u * 0.16,
      fill: c.fill, stroke: c.line, 'stroke-width': Math.min(u * 0.13, c.on ? 1.6 : 1.2) })];
    if (hasFinish(c)) {
      n.push(mk('path', { d: `M${x + w * 0.1} ${y + h * 0.13}h${w * 0.8}`,
        stroke: '#fff', 'stroke-width': u * 0.06, 'stroke-linecap': 'round', opacity: 0.65 }));
    }
    n.push(mk('rect', { x: x + w * 0.044, y: y + h * 0.53, width: w * 0.912, height: h * 0.25,
      rx: u * 0.085, fill: '#202e43' }));
    // Single pilot light, not a simulated temperature reading.
    const panelY = y + h * 0.655;
    n.push(dot(c, c.cx, panelY, u * 0.085, c.on ? '#ffae48' : '#94a5b9'));
    if (hasFinish(c)) {
      n.push(mk('path', { d: `M${c.cx - w * 0.16} ${panelY}h${w * 0.07}m${w * 0.18} 0h${w * 0.07}`,
        stroke: '#d8e6f2', 'stroke-width': u * 0.04, 'stroke-linecap': 'round' }));
    }
    for (const sign of [-1, 1]) {
      const port = c.cx + sign * w * 0.092;
      n.push(mk('rect', { x: port - w * 0.029, y: y + h * 0.87, width: w * 0.058, height: h * 0.13,
        fill: sign < 0 ? '#d75145' : '#408dd8', rx: u * 0.016 }));
    }
    return n;
  }

  MARKERS.heat = {
    radiant: (c) => {
      const u = c.R / 10;
      const n = [body(c)];
      for (let i = -1; i <= 1; i++) n.push(d(c, `M ${c.cx + i * 3.2 * u} ${c.cy + 4 * u} q ${-1.6 * u} ${-2.6 * u} 0 ${-4.4 * u} q ${1.6 * u} ${-2 * u} 0 ${-3.8 * u}`, 1.2));
      return n;
    },
    convector: (c) => {
      const u = c.R / 10;
      const n = [boxBody(c, c.R * 2, c.R * 1.5, 1 * u)];
      for (let i = 0; i < 5; i++) n.push(ln(c, c.cx - c.R * 0.76 + i * c.R * 0.38, c.cy - c.R * 0.55, c.cx - c.R * 0.76 + i * c.R * 0.38, c.cy + c.R * 0.55, 1));
      return n;
    },
    oven: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.9, c.R * 1.9, 1.2 * u), ln(c, c.cx - c.R * 0.9, c.cy - c.R * 0.42, c.cx + c.R * 0.9, c.cy - c.R * 0.42, 1.1), rect(c, c.cx - c.R * 0.6, c.cy - c.R * 0.15, c.R * 1.2, c.R * 0.8, { rx: 0.4 * u }), dot(c, c.cx - c.R * 0.62, c.cy - c.R * 0.7, 0.9 * u)];
    },
    boiler: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.4, c.R * 2, 1.4 * u), mk('circle', { cx: c.cx, cy: c.cy - c.R * 0.4, r: c.R * 0.34, fill: 'none', stroke: c.glyph, 'stroke-width': 1.1 }), ln(c, c.cx - c.R * 0.5, c.cy + c.R * 0.55, c.cx + c.R * 0.5, c.cy + c.R * 0.55, 1.1)];
    },
    element: (c) => {
      const u = c.R / 10;
      return [body(c), d(c, `M ${c.cx - 5 * u} ${c.cy + 2 * u} q ${2.5 * u} ${-5 * u} ${5 * u} 0 q ${2.5 * u} ${5 * u} ${5 * u} 0`, 1.5)];
    },
    rectangular_heater: rectangularHeater,
  };

  /* ---- water ---- */
  // The same droplet look serves air, weather and plumbing sensors. Keep
  // each silhouette legible in one colour at a radius of ten pixels.
  const waterSymbols = {
    humidifier: ['M-6 1H6V4Q6 7 3 7H-3Q-6 7-6 4Z', 'M-3 -2C-6 -4 -1 -5 -3 -7M2 -2C-1 -4 4 -5 2 -7'],
    dehumidifier: ['M-5 -7H5V7H-5Z', 'M-2.5 -4H2.5M-2.5 -1H2.5M-5 2H5M-1 4.5H1'],
    leak: ['M-7 -4H-2L-3 0H-7ZM7 -4H3L2 0H7Z', 'M0 1Q-4 6 0 7Q4 6 0 1Z'],
    humidity: ['M0 -7Q-5 0 -5.5 2A5.5 5 0 0 0 5.5 2Q5 0 0 -7Z', 'M-2 4L2 0M-2 0h.2M2 4h.2'],
    rain_sensor: ['M-5 0A2.6 2.6 0 0 1 -4 -5A4.3 4.3 0 0 1 4 -4Q8 -4 6 0Z', 'M-4 3L-5 5M0 3L-1 7M4 3L3 5'],
    soil_moisture: ['M0 1Q-6 1 -6 -5Q0 -5 0 1Q0 -6 6 -6Q6 0 0 1Z', 'M0 1V6M-6 3H6M-3 6H3'],
    weather_station: ['M-7 -4L-3 -6V-2ZM3 -6L7 -4L3 -2Z', 'M-4 -4H4M0 -4V7M-3 7H3M-4 1H4'],
  };

  // The casing stays fixed around the spinning impeller.
  const pumpCases = {
    pump_borewell: 'M-4 -7V7H4V-7ZM-4 -5H4M-4 5H4',
    pump_sump: 'M-7 -2V5H7V-2M-3 5H3V-4H-3ZM0 -4V-7H5',
    pump_booster: 'M-5 -4L-8 0L-5 4M4 -4L8 0L4 4M-3 -5H2M-3 5H2',
    pump_pool: 'M-6 4Q-4 2 -2 4T2 4T6 4M-4 7Q-2 5 0 7T4 7M-5 -3V-6H5V-3',
  };

  MARKERS.water = {
    drop: (c) => {
      const symbol = waterSymbols[c.device];
      if (Array.isArray(symbol)) return instrument(c, body(c),
        dialPath(c, symbol[0], 1.3, c.relief ? 'url(#fpsBowl)' : 'none'), dialPath(c, symbol[1], 1.6));
      const n = instrument(c, body(c), dialPath(c, 'M0 -6.5C2 -3 5 0 5 2A5 5 0 0 1 -5 2C-5 0 -2 -3 0 -6.5Z',
        1.2, c.relief ? (c.on ? c.accent : 'url(#fpsBowl)') : 'none'));
      if (c.relief) n.push(dialPath(c, 'M-2.5 2Q-2.5 4 -1 4.4', 1.3, 'none', '#e5fbff'));
      return n;
    },
    tank: (c) => {
      const u = c.R / 10;
      const lvl = Math.max(0, Math.min(100, num(c.pct, 60))) / 100;
      const w = c.R * 1.5, h = c.R * 1.9;
      const x = c.cx - w / 2, y = c.cy - h / 2;
      const depth = (h - 3 * u) * lvl;
      // Reserve a dry strip for the treatment equipment or depth scale.
      const treatment = c.device === 'water_softener' || c.device === 'chlorinator';
      const inset = treatment || c.device === 'water_level' ? 7 * u : 1.5 * u;
      let gauge = 'M-6 -4H-4M-6 0H-3M-6 4H-4';
      if (c.device === 'water_level') gauge = 'M-4 -6V6M-6 -4L-4 -6L-2 -4M-6 4L-4 6L-2 4';
      if (c.device === 'water_softener') gauge = 'M-6 -4Q-4 -8 -2 -4V5Q-4 8 -6 5ZM-6 2H-2M-4 -6V-8';
      if (c.device === 'chlorinator') gauge = 'M-6 -4H-1M-3.5 -6.5V-1.5M-6 2H-1V6H-6Z';
      const n = instrument(c, boxBody(c, w, h, 1.6 * u),
        mk('rect', { x: x + inset, y: y + h - depth - 1.5 * u, width: w - inset - 1.5 * u, height: depth,
          fill: c.on ? c.accent : c.glyph, opacity: 0.62, rx: u }),
        dialPath(c, gauge, 1.2));
      if (c.relief && lvl) n.push(ln(c, x + inset + 0.5 * u, c.cy + 8 * u - depth, x + w - 2 * u, c.cy + 8 * u - depth, u));
      return n;
    },
    tap: (c) => {
      if (c.device === 'ro_purifier') return instrument(c, body(c),
        dialPath(c, 'M-6 -3H6V5H-6ZM-2 -3V5M2 -3V5', 1.3, c.relief ? 'url(#fpsChrome)' : 'none'),
        dialPath(c, 'M0 -3V-6H5V-5'));
      if (c.device === 'water_dispenser') return instrument(c, body(c),
        dialPath(c, 'M-4 -7H4V-4H-4ZM0 -4V-2M-4 0H4L3 6H-3Z', 1.4, c.relief ? 'url(#fpsBowl)' : 'none'),
        dialPath(c, 'M-2 3H2', 1.8, 'none', c.on ? c.accent : c.glyph));
      const n = instrument(c, body(c), dialPath(c, 'M-7 -2H2Q6 -2 6 2V3H3V2Q3 1 2 1H-7ZM-2 -2V-5M-5 -5H1M-7 -4V3',
        1.3, c.relief ? 'url(#fpsChrome)' : 'none'));
      if (c.on) n.push(dialPath(c, 'M4.5 4.5Q7 7.5 4.5 7.5Q2 7.5 4.5 4.5Z', 0.6, c.accent));
      return n;
    },
    pump: (c) => {
      const casing = pumpCases[c.device];
      const compact = typeof casing === 'string';
      const u = c.R / 10 * (compact ? 0.53 : 1);
      const g = { tag: 'g', attrs: { class: c.spin ? 'fps-spin' : null, style: c.spin ? `--fps-o:${c.cx}px ${c.cy}px;--fps-d:${c.period || '1.1s'}` : null, 'pointer-events': 'none' }, children: [] };
      for (let i = 0; i < 3; i++) g.children.push(mk('path', { d: `M ${c.cx} ${c.cy} q ${3.4 * u} ${-1.6 * u} ${4.6 * u} ${-3.4 * u}`, fill: 'none', stroke: c.on ? c.accent : c.glyph, 'stroke-width': 1.5, 'stroke-linecap': 'round', transform: `rotate(${i * 120} ${c.cx} ${c.cy})` }));
      const n = instrument(c, body(c));
      if (compact) n.push(dialPath(c, casing, 1.5));
      else if (c.relief) n.push(dialPath(c, 'M0 -6.5H6V-4M0 -6.5A6.5 6.5 0 1 0 0.01 -6.5', 1.1, 'url(#fpsBowl)'));
      n.push(g, dot(c, c.cx, c.cy, 1.5 * u, c.relief ? 'url(#fpsChrome)' : c.line));
      return n;
    },
    meter: (c) => {
      if (c.device === 'water_quality') return instrument(c, body(c),
        dialPath(c, 'M-3 -7H3M-2 -7V-2L-6 5Q-6 6 -4 6H4Q6 6 6 5L2 -2V-7', 1.4,
          c.relief ? 'url(#fpsBowl)' : 'none'), dialPath(c, 'M-4 2H4M0 -1h.1', 1.5));
      if (c.device === 'flow_meter') return instrument(c, body(c),
        dialPath(c, 'M-5 -5H5M-5 5H5M-7 0H7M4 -3L7 0L4 3M-2 -2L0 0L-2 2', 1.5));
      return instrument(c, body(c), dialPath(c, 'M-6.5 2A6.8 6.8 0 1 1 6.5 2M-4 -5L-3 -4M0 -6V-5M4 -5L3 -4M0 1L4 -2M-3 5H3',
        1.25), dot(c, c.cx, c.cy + c.R * 0.1, c.R * 0.14));
    },
  };

  /* ---- motion / presence ---- */
  MARKERS.motion = {
    dome: (c) => {
      const u = c.R / 10;
      return [body(c), dot(c, c.cx, c.cy, 1.9 * u), d(c, `M ${c.cx - 3.6 * u} ${c.cy - 3.6 * u} A ${5.1 * u} ${5.1 * u} 0 0 1 ${c.cx + 3.6 * u} ${c.cy - 3.6 * u}`, 1.3), d(c, `M ${c.cx - 5.6 * u} ${c.cy - 5.6 * u} A ${7.9 * u} ${7.9 * u} 0 0 1 ${c.cx + 5.6 * u} ${c.cy - 5.6 * u}`, 1.1)];
    },
    wall: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('path', { d: `M ${c.cx - 4.4 * u} ${c.cy + 3.6 * u} L ${c.cx - 4.4 * u} ${c.cy - 2 * u} q ${4.4 * u} ${-4 * u} ${8.8 * u} 0 L ${c.cx + 4.4 * u} ${c.cy + 3.6 * u} Z`, fill: c.fill, stroke: c.line, 'stroke-width': 1.3, 'stroke-linejoin': 'round' }),
        dot(c, c.cx, c.cy + 0.4 * u, 1.5 * u),
      ]);
    },
    radar: (c) => {
      const u = c.R / 10;
      const n = [body(c), dot(c, c.cx, c.cy, 1.4 * u)];
      for (let i = 1; i <= 3; i++) n.push(mk('circle', { cx: c.cx, cy: c.cy, r: c.R * (0.3 + i * 0.22), fill: 'none', stroke: c.glyph, 'stroke-width': 1, opacity: 1 - i * 0.22, class: c.spin ? 'fps-breathe' : null }));
      return n;
    },
    vibration: (c) => {
      const u = c.R / 10;
      return [body(c), ln(c, c.cx, c.cy - 4 * u, c.cx, c.cy + 4 * u, 1.5), d(c, `M ${c.cx - 4.4 * u} ${c.cy - 2.4 * u} q ${-1.6 * u} ${2.4 * u} 0 ${4.8 * u}`, 1.1), d(c, `M ${c.cx + 4.4 * u} ${c.cy - 2.4 * u} q ${1.6 * u} ${2.4 * u} 0 ${4.8 * u}`, 1.1)];
    },
  };

  /* ---- contact / openings ---- */
  MARKERS.contact = {
    reed: (c) => {
      const u = c.R / 10;
      return [body(c), rect(c, c.cx - 5.2 * u, c.cy - 3.8 * u, 4.4 * u, 7.6 * u, { rx: 0.8 * u }), rect(c, c.cx + 0.8 * u, c.cy - 3.8 * u, 4.4 * u, 7.6 * u, { rx: 0.8 * u })];
    },
    garage: c => shadeMarker(c, 'garage'),
    gate: (c) => {
      if (c.positionUnknown) return [body(c), unknownReading(c)];
      const gap = Math.max(0, Math.min(100, num(c.pct, 40))) * 0.04;
      let bars = '';
      for (const side of [-1, 1]) {
        const x = side * gap, w = side * (6 - gap);
        bars += `M${x} -4h${w}v8h${-w}ZM${x + w / 2} -4v8`;
      }
      return [body(c), dialPath(c, bars, 1.15)];
    },
  };

  /* ---- lock ---- */
  function unknownReading(c) {
    return dialPath(c, 'M-3-3a3 3 0 1 1 5 2L0 1V2M0 5v.1', 1.75);
  }

  function lockFace(c, padlock) {
    const state = c.lockState;
    // Never draw a secure shackle for an unknown or jammed lock.
    if (state === 'jammed') return [body(c), dialPath(c, 'M0-5V1M0 5v.2', 2.2, 'none', '#d65236')];
    if (state === 'locking' || state === 'unlocking' || state === 'opening') {
      return [body(c), dialPath(c, 'M-5-5H5L-5 5H5Z', 1.55)];
    }
    if (state && !['open', 'unlocked', 'locked'].includes(state)) {
      return [body(c), unknownReading(c)];
    }
    const open = state === 'open' || state === 'unlocked';
    const arc = open ? 'M3-1V-4A3 3 0 0 0-3-4' : 'M-3-1V-3A3 3 0 0 1 3-3V-1';
    const casing = padlock ? 'M-4-1H4V5H-4Z' : 'M-5-1H5V4Q5 6 3 6H-3Q-5 6-5 4Z';
    return [body(c), dialPath(c, arc, 1.7, 'none', open ? '#d66a27' : c.glyph),
      dialPath(c, casing, 1.45, c.relief ? 'url(#fpsChrome)' : 'none'),
      dialPath(c, 'M0 1V3', 1.7, 'none', c.relief ? '#233448' : c.glyph)];
  }
  MARKERS.lock = {
    deadbolt: c => lockFace(c, false),
    padlock: c => lockFace(c, true),
    keypad: (c) => {
      const u = c.R / 10;
      const n = [boxBody(c, c.R * 1.4, c.R * 1.9, 1.4 * u)];
      for (let r = 0; r < 3; r++) for (let k = -1; k <= 1; k++) n.push(dot(c, c.cx + k * 2.2 * u, c.cy - 3.4 * u + r * 2.6 * u, 0.7 * u));
      return n;
    },
  };

  /* ---- alarm ---- */
  MARKERS.alarm = {
    bell: (c) => {
      const u = c.R / 10;
      return [body(c), d(c, `M ${c.cx - 4 * u} ${c.cy + 2 * u} q 0 ${-6.4 * u} ${4 * u} ${-6.4 * u} q ${4 * u} 0 ${4 * u} ${6.4 * u} Z`, 1.3), ln(c, c.cx - 5 * u, c.cy + 2 * u, c.cx + 5 * u, c.cy + 2 * u, 1.2), dot(c, c.cx, c.cy + 3.8 * u, 1.1 * u)];
    },
    horn: (c) => {
      const u = c.R / 10;
      const n = [body(c), mk('path', { d: `M ${c.cx - 4.6 * u} ${c.cy - 2.4 * u} L ${c.cx + 1 * u} ${c.cy - 4.8 * u} L ${c.cx + 1 * u} ${c.cy + 4.8 * u} L ${c.cx - 4.6 * u} ${c.cy + 2.4 * u} Z`, fill: 'none', stroke: c.glyph, 'stroke-width': 1.3, 'stroke-linejoin': 'round' })];
      for (let i = 1; i <= 2; i++) n.push(mk('path', { d: `M ${c.cx + 1.8 * u + i * 1.6 * u} ${c.cy - 2.2 * u} a ${2.6 * u} ${2.6 * u} 0 0 1 0 ${4.4 * u}`, fill: 'none', stroke: c.glyph, 'stroke-width': 1.1, opacity: 1 - i * 0.25, class: c.spin ? 'fps-pulse' : null }));
      return n;
    },
    smoke: (c) => {
      const u = c.R / 10;
      const n = [body(c), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.62, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 })];
      for (let i = 0; i < 6; i++) {
        const a = (i * 60) * Math.PI / 180;
        n.push(ln(c, c.cx + Math.cos(a) * c.R * 0.28, c.cy + Math.sin(a) * c.R * 0.28, c.cx + Math.cos(a) * c.R * 0.54, c.cy + Math.sin(a) * c.R * 0.54, 1));
      }
      return n;
    },
    button: (c) => [body(c), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.55, fill: c.on ? c.accent : 'none', stroke: c.glyph, 'stroke-width': 1.4 })],
  };

  /* ---- plug / socket ---- */
  MARKERS.plug = {
    socket: (c) => {
      const u = c.R / 10;
      return [body(c), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.62, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 }), dot(c, c.cx - 2 * u, c.cy - 0.6 * u, 0.9 * u), dot(c, c.cx + 2 * u, c.cy - 0.6 * u, 0.9 * u)];
    },
    pins3: (c) => {
      const u = c.R / 10;
      return face(c, [body(c), rect(c, c.cx - 3.6 * u, c.cy - 3.4 * u, 7.2 * u, 6.8 * u, { rx: 1.2 * u }), ln(c, c.cx, c.cy - 2.2 * u, c.cx, c.cy - 0.4 * u, 1.4), ln(c, c.cx - 1.9 * u, c.cy + 0.6 * u, c.cx - 1.9 * u, c.cy + 2.2 * u, 1.4), ln(c, c.cx + 1.9 * u, c.cy + 0.6 * u, c.cx + 1.9 * u, c.cy + 2.2 * u, 1.4)]);
    },
    ev: (c) => {
      const u = c.R / 10;
      return face(c, [boxBody(c, c.R * 1.3, c.R * 1.9, 1.4 * u), mk('circle', { cx: c.cx, cy: c.cy - 2 * u, r: 2 * u, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 }), d(c, `M ${c.cx - 2.6 * u} ${c.cy + 2 * u} q ${2.6 * u} ${3.4 * u} ${5.2 * u} 0`, 1.2)]);
    },

    /* A smart plug is a compact BODY on the wall, and the three shapes actually
     * sold are a round puck, a rounded square and a rounded slab. The generic
     * disc above said none of that, so a plan full of them read as a plan full
     * of identical dots.
     *
     * The status light is drawn as a rim or a corner pip rather than by
     * recolouring the whole body: these are the one device class you routinely
     * place several of in a row, and a row of solid blobs cannot say which one
     * is switched. Every variant turns with `facing`, which is what finally
     * makes `device.plug`'s long-declared `rot` mean something.
     *
     * Corner radius is ~0.22R throughout — enough to read as "rounded edges" at
     * plan scale without collapsing into a circle. */
    puck: (c) => face(c, [
      mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.94, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }),
      mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.64, fill: 'none', stroke: c.on ? c.accent : c.glyph, 'stroke-width': 1.5, opacity: c.on ? 0.95 : 0.45 }),
      dot(c, c.cx, c.cy + c.R * 0.4, c.R * 0.13),
    ]),
    square: (c) => face(c, [
      boxBody(c, c.R * 1.72, c.R * 1.72, c.R * 0.22),
      rect(c, c.cx - c.R * 0.46, c.cy - c.R * 0.44, c.R * 0.92, c.R * 0.88, { rx: c.R * 0.1 }),
      ln(c, c.cx, c.cy - c.R * 0.3, c.cx, c.cy - c.R * 0.06, 1.3),
      ln(c, c.cx - c.R * 0.24, c.cy + c.R * 0.08, c.cx - c.R * 0.24, c.cy + c.R * 0.32, 1.3),
      ln(c, c.cx + c.R * 0.24, c.cy + c.R * 0.08, c.cx + c.R * 0.24, c.cy + c.R * 0.32, 1.3),
      dot(c, c.cx + c.R * 0.6, c.cy - c.R * 0.6, c.R * 0.13, c.on ? c.accent : c.glyph),
    ]),
    /* The heavy-duty 15/20 A plug: a rounded rectangle on its long axis, so it
     * takes a SECOND size (`resize2`) and reads as the slab it is rather than
     * as a square. `RY` is the depth; the other looks ignore it. */
    slab: (c) => {
      const w = c.R * 2, h = (c.RY === undefined ? c.R : c.RY) * 2;
      const t = Math.min(w, h);
      return face(c, [
        boxBody(c, w, h, t * 0.24),
        mk('circle', { cx: c.cx - w * 0.2, cy: c.cy, r: t * 0.24, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 }),
        rect(c, c.cx + w * 0.06, c.cy - t * 0.16, w * 0.2, t * 0.32, { rx: t * 0.08 }),
        dot(c, c.cx + w * 0.38, c.cy, t * 0.13, c.on ? c.accent : c.glyph),
      ]);
    },
    usb: (c) => face(c, [
      boxBody(c, c.R * 1.72, c.R * 1.72, c.R * 0.22),
      rect(c, c.cx - c.R * 0.44, c.cy - c.R * 0.54, c.R * 0.88, c.R * 0.6, { rx: c.R * 0.08 }),
      /* Two ports along the near edge — the half of one of these you actually
       * reach for, and what separates it from a plain square at a glance. */
      rect(c, c.cx - c.R * 0.48, c.cy + c.R * 0.26, c.R * 0.38, c.R * 0.17, { rx: c.R * 0.05 }),
      rect(c, c.cx + c.R * 0.1, c.cy + c.R * 0.26, c.R * 0.38, c.R * 0.17, { rx: c.R * 0.05 }),
      dot(c, c.cx + c.R * 0.6, c.cy - c.R * 0.6, c.R * 0.13, c.on ? c.accent : c.glyph),
    ]),
    rectangular_heater: rectangularHeater,
  };

  /* ---- power ---- */
  MARKERS.power = {
    symbol: (c) => {
      const u = c.R / 10;
      return [body(c), d(c, `M ${c.cx - 3.4 * u} ${c.cy - 1.6 * u} A ${4.4 * u} ${4.4 * u} 0 1 0 ${c.cx + 3.4 * u} ${c.cy - 1.6 * u}`, 1.5), ln(c, c.cx, c.cy - 5 * u, c.cx, c.cy - 0.4 * u, 1.5)];
    },
    breaker: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.3, c.R * 1.9, 1 * u), ln(c, c.cx, c.cy - 3 * u, c.cx, c.cy + 1 * u, 1.5), dot(c, c.cx, c.cy + 2.6 * u, 1 * u)];
    },
    module: (c) => {
      const u = c.R / 10;
      const n = [boxBody(c, c.R * 2, c.R * 1.3, 1 * u)];
      for (let i = -1; i <= 1; i++) n.push(ln(c, c.cx + i * 3.4 * u, c.cy - 2.4 * u, c.cx + i * 3.4 * u, c.cy + 2.4 * u, 1.1));
      return n;
    },
  };

  /* ---- switch ----
   *
   * The wall switch is the one device where the interesting number is how many
   * of it there are on one plate. A 3-gang plate by the door is three separate
   * Home Assistant entities behind one piece of plastic, and drawing it as a
   * single disc cannot say WHICH of the three is on — the same argument
   * `device.extension` already makes for a multi-outlet board, which is why
   * this reuses that entry's `channels` machinery rather than inventing a
   * second one.
   *
   * Every variant lays its gangs out through `plateOf` and asks `gangOn(c, i)`
   * for each cell's state, so a 3-gang rocker and a 3-gang keypad are the same
   * object with different buttons on it. Adding a variant means drawing one
   * cell, not re-deriving the plate.
   *
   * `gangOn` degrades on purpose: it reads the item's `channels` (one entity
   * per gang) where they are bound, and falls back to the marker's own single
   * entity where they are not. So a switch is useful the moment it is placed,
   * gets more truthful as you bind gangs to it, and never needs all N entities
   * to exist before it will draw. */
  const SWITCH_MAX_GANGS = 5;

  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /* `c.gangs` is the resolved per-gang state array the renderer supplies for a
   * placed item. `p.gangs` is what the Look picker and the palette swatch have,
   * since those draw a TYPE rather than an item and pass `p: {}` or the type's
   * defaults — hence the 2 here, which makes an unconfigured preview show what
   * ganging looks like instead of a lone cell. */
  const gangCount = (c) => {
    const n = Array.isArray(c.gangs) && c.gangs.length
      ? c.gangs.length
      : Math.round(num(c.p && c.p.gangs, 2));
    return cl(n, 1, SWITCH_MAX_GANGS);
  };
  const gangOn = (c, i) => (Array.isArray(c.gangs) && i < c.gangs.length ? !!c.gangs[i] : !!c.on);
  /* Off gangs stay in the glyph colour rather than vanishing, so an all-off
   * plate still reads as a plate. */
  const gangInk = (c, on) => (on ? c.accent : c.glyph);
  const gln = (col, x1, y1, x2, y2, w) => mk('line', { x1, y1, x2, y2, stroke: col, 'stroke-width': w || 1.2, 'stroke-linecap': 'round' });
  const gdot = (col, x, y, r) => mk('circle', { cx: x, cy: y, r, fill: col });

  /* One plate, N cells, laid out along the long axis. `vertical` turns the
   * plate on its end for the architrave, which is the same switch in a jamb. */
  function plateOf(c, n, vertical) {
    const cell = c.R * 0.58;
    const pad = c.R * 0.24;
    const long = n * cell + pad * 2;
    const short = c.R * 1.34;
    const w = vertical ? short : long;
    const h = vertical ? long : short;
    return {
      w, h, cell, pad, x: c.cx - w / 2, y: c.cy - h / 2,
      cx: (i) => (vertical ? c.cx : c.cx - w / 2 + pad + cell * (i + 0.5)),
      cy: (i) => (vertical ? c.cy - h / 2 + pad + cell * (i + 0.5) : c.cy),
    };
  }
  const switchPlate = (c, pl, rx) => mk('rect', {
    x: pl.x, y: pl.y, width: pl.w, height: pl.h, rx: rx === undefined ? c.R * 0.16 : rx,
    fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2,
  });

  MARKERS.switch = {
    /* Wide UK/EU rocker per gang, split across its middle so it reads as
     * something you press. Which half is depressed carries the state a second
     * time, for a plan printed in mono. */
    rocker: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const rw = pl.cell * 0.72, rh = pl.h * 0.6;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        out.push(mk('rect', {
          x: x - rw / 2, y: c.cy - rh / 2, width: rw, height: rh, rx: c.R * 0.07,
          fill: on ? c.accent : 'none', opacity: on ? 0.8 : 1, stroke: ink, 'stroke-width': 1.1,
        }));
        out.push(gln(on ? c.line : ink, x - rw / 2, c.cy + (on ? -rh * 0.15 : rh * 0.15),
          x + rw / 2, c.cy + (on ? -rh * 0.15 : rh * 0.15), 1));
      }
      return face(c, out);
    },
    /* US toggle: a lever in a slot, up for on. */
    toggle: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const sw = pl.cell * 0.36, sh = pl.h * 0.62;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        out.push(mk('rect', { x: x - sw / 2, y: c.cy - sh / 2, width: sw, height: sh, rx: sw / 2, fill: 'none', stroke: ink, 'stroke-width': 1.1 }));
        out.push(mk('rect', {
          x: x - sw / 2, y: on ? c.cy - sh / 2 : c.cy, width: sw, height: sh / 2, rx: sw / 2,
          fill: ink, opacity: on ? 0.9 : 0.75,
        }));
      }
      return face(c, out);
    },
    /* Momentary push buttons — a scene switch, not a load switch. */
    push: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const r = pl.cell * 0.32;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), ink = gangInk(c, on);
        out.push(mk('circle', { cx: pl.cx(i), cy: c.cy, r, fill: on ? c.accent : 'none', opacity: on ? 0.8 : 1, stroke: ink, 'stroke-width': 1.1 }));
        out.push(gdot(on ? c.line : ink, pl.cx(i), c.cy, r * 0.34));
      }
      return face(c, out);
    },
    /* Modular square pads with a status LED under each — the common Indian and
     * Middle-Eastern plate, and the one where the LED is the state. */
    square: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const s = pl.cell * 0.62;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        out.push(mk('rect', { x: x - s / 2, y: c.cy - s * 0.66, width: s, height: s, rx: c.R * 0.05, fill: 'none', stroke: ink, 'stroke-width': 1.1 }));
        out.push(gdot(ink, x, c.cy + s * 0.62, Math.max(0.7, c.R * 0.075)));
      }
      return face(c, out);
    },
    /* Rocker plus a level track. The knob sits at `pct`, so a plate dimmed to
     * 20% does not draw the same as one at full. */
    dimmer: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const tw = pl.cell * 0.2, th = pl.h * 0.62;
      const level = cl(num(c.pct, 60), 0, 100) / 100;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        out.push(mk('rect', { x: x - tw / 2, y: c.cy - th / 2, width: tw, height: th, rx: tw / 2, fill: 'none', stroke: ink, 'stroke-width': 1 }));
        const ky = on ? c.cy + th / 2 - th * level : c.cy + th * 0.34;
        out.push(mk('rect', { x: x - pl.cell * 0.3, y: ky - c.R * 0.07, width: pl.cell * 0.6, height: c.R * 0.14, rx: c.R * 0.07, fill: ink }));
      }
      return face(c, out);
    },
    /* Rotary dimmer: a knob with a pointer, the pointer angle carrying level. */
    rotary: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [switchPlate(c, pl)];
      const r = pl.cell * 0.34;
      const level = cl(num(c.pct, 60), 0, 100) / 100;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        /* Sweep 240 degrees from bottom-left round to bottom-right, the way a
         * real knob is end-stopped. */
        const a = (-210 + 240 * (on ? level : 0)) * Math.PI / 180;
        out.push(mk('circle', { cx: x, cy: c.cy, r, fill: 'none', stroke: ink, 'stroke-width': 1.1 }));
        out.push(gln(ink, x, c.cy, x + Math.cos(a) * r * 0.85, c.cy + Math.sin(a) * r * 0.85, 1.2));
      }
      return face(c, out);
    },
    /* Flat glass touch panel: no bezel, capacitive rings instead of buttons. */
    touch: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [mk('rect', {
        x: pl.x, y: pl.y, width: pl.w, height: pl.h, rx: c.R * 0.28,
        fill: c.fill, stroke: c.line, 'stroke-width': 1,
      })];
      const r = pl.cell * 0.3;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), ink = gangInk(c, on);
        out.push(mk('circle', { cx: pl.cx(i), cy: c.cy, r, fill: 'none', stroke: ink, 'stroke-width': on ? 1.6 : 1 }));
        if (on) out.push(gdot(c.accent, pl.cx(i), c.cy, r * 0.42));
      }
      return face(c, out);
    },
    /* Scene keypad: wide labelled bars, each with its own indicator. */
    keypad: (c) => {
      const n = gangCount(c), pl = plateOf(c, n, true);
      const out = [switchPlate(c, pl)];
      /* The indicator sits left of its bar, so both have to fit between the
       * plate edges: LED at -0.30w, bar spanning -0.17w to +0.35w. An earlier
       * pass sized the bar off its own width and pushed it against the right
       * bezel. */
      const bw = pl.w * 0.52, bh = pl.cell * 0.52, bx = c.cx - pl.w * 0.17;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), y = pl.cy(i), ink = gangInk(c, on);
        out.push(mk('rect', { x: bx, y: y - bh / 2, width: bw, height: bh, rx: bh / 2, fill: on ? c.accent : 'none', opacity: on ? 0.75 : 1, stroke: ink, 'stroke-width': 1 }));
        out.push(gdot(ink, c.cx - pl.w * 0.30, y, Math.max(0.6, c.R * 0.06)));
      }
      return face(c, out);
    },
    /* Architrave: the narrow plate that fits a door jamb. Same switch, stood on
     * its end, so the gangs stack instead of spreading. */
    architrave: (c) => {
      const n = gangCount(c), pl = plateOf(c, n, true);
      const out = [switchPlate(c, pl, c.R * 0.1)];
      const rw = pl.w * 0.56, rh = pl.cell * 0.66;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), y = pl.cy(i), ink = gangInk(c, on);
        out.push(mk('rect', { x: c.cx - rw / 2, y: y - rh / 2, width: rw, height: rh, rx: c.R * 0.06, fill: on ? c.accent : 'none', opacity: on ? 0.8 : 1, stroke: ink, 'stroke-width': 1.1 }));
      }
      return face(c, out);
    },
    /* Weatherproof / metal-clad: heavier plate, corner fixings, round levers.
     * The screws are what say "outbuilding" at a glance. */
    industrial: (c) => {
      const n = gangCount(c), pl = plateOf(c, n);
      const out = [mk('rect', {
        x: pl.x, y: pl.y, width: pl.w, height: pl.h, rx: c.R * 0.06,
        fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 2 : 1.5,
      })];
      const inset = c.R * 0.14;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        out.push(gdot(c.glyph, c.cx + sx * (pl.w / 2 - inset), c.cy + sy * (pl.h / 2 - inset), Math.max(0.55, c.R * 0.055)));
      }
      const r = pl.cell * 0.28;
      for (let i = 0; i < n; i++) {
        const on = gangOn(c, i), x = pl.cx(i), ink = gangInk(c, on);
        out.push(mk('circle', { cx: x, cy: c.cy, r, fill: 'none', stroke: ink, 'stroke-width': 1.2 }));
        out.push(gln(ink, x, c.cy, x, c.cy + (on ? -r * 0.8 : r * 0.8), 1.4));
      }
      return face(c, out);
    },
  };

  /* ---- network ---- */
  MARKERS.network = {
    router: c => [
      mk('rect', { ...boxBody(c, c.R * 1.92, c.R * 0.94, c.R * 0.16).attrs, y: c.cy - c.R * 0.12 }),
      dialPath(c, 'M-6-1L-8-8M6-1L8-8M-6 5H0', 1.55),
      indicator(c, c.cx + c.R * 0.55, c.cy + c.R * 0.46, c.R * 0.12),
      ...(c.relief ? [dialPath(c, 'M-3-5Q0-8 3-5M-1-3H1', 1.1)] : []),
    ],
    ap: (c) => {
      const u = c.R / 10;
      const n = [body(c), dot(c, c.cx, c.cy + 2 * u, 1.2 * u)];
      for (let i = 1; i <= 3; i++) n.push(d(c, `M ${c.cx - i * 2 * u} ${c.cy + 1 * u} a ${i * 2 * u} ${i * 2 * u} 0 0 1 ${i * 4 * u} 0`, 1.1));
      return n;
    },
    ports: (c) => {
      const u = c.R / 10;
      const n = [boxBody(c, c.R * 2.2, c.R * 1, 0.8 * u)];
      for (let i = -2; i <= 2; i++) n.push(rect(c, c.cx + i * 2.2 * u - 0.8 * u, c.cy - 1.2 * u, 1.6 * u, 2.4 * u, { 'stroke-width': 1 }));
      return n;
    },
    server: (c) => {
      const u = c.R / 10;
      const n = [boxBody(c, c.R * 1.5, c.R * 2, 1 * u)];
      for (let i = -1; i <= 1; i++) { n.push(ln(c, c.cx - c.R * 0.6, c.cy + i * 3.2 * u, c.cx + c.R * 0.35, c.cy + i * 3.2 * u, 1.1)); n.push(dot(c, c.cx + c.R * 0.55, c.cy + i * 3.2 * u, 0.7 * u)); }
      return n;
    },
  };

  /* ---- cover ---- */
  // Draw the fabric in the space still covered. Missing telemetry gets a
  // dashed outline, never the same picture as a known fully closed blind.
  function shadeMarker(c, style) {
    const slats = style === 'venetian', door = style === 'garage', shutter = style === 'shutter';
    const n = [door || shutter ? boxBody(c, c.R * 1.94, c.R * 1.78, c.R * 0.12) : body(c)];
    const span = door || shutter ? 7.6 : 6;
    const depth = door || shutter ? 12 : 9;
    const y = -depth / 2, w = span * 2;
    const known = Number.isFinite(c.pct);
    const drop = known ? depth * (1 - Math.max(0, Math.min(100, c.pct)) / 100) : depth;
    const outline = dialPath(c, `M${-span} ${y}h${w}v${depth}h${-w}Z`, 0.8);
    outline.attrs.opacity = 0.58;
    if (!known) outline.attrs['stroke-dasharray'] = '2 1.4';
    n.push(outline);
    if (c.positionUnknown) {
      n.push(unknownReading(c));
      if (door) n.push(dialPath(c, 'M-8-5L0-8L8-5'));
      return n;
    }
    if (style === 'curtain') {
      const width = 1.3 + drop * 0.49;
      for (const sign of [-1, 1]) {
        const x = span * sign, inner = (span - width) * sign;
        const panel = dialPath(c, `M${x} ${y}H${inner}Q${inner + sign * 1.5} 0 ${inner} ${-y}H${x}Z`, 0.65, c.glyph);
        panel.attrs.opacity = known ? 0.86 : 0.36;
        n.push(panel);
      }
    } else if (drop > 0) {
      const sheet = dialPath(c, `M${-span} ${y}h${w}v${drop}h${-w}Z`, 0.25, c.glyph);
      sheet.attrs.opacity = known ? 0.46 : 0.17;
      n.push(sheet);
      let bands = `M${-span} ${y + drop}h${w}`;
      if (style !== 'roller') {
        for (let k = slats ? 2 : 3; k < drop; k += slats ? 2 : 3) bands += `M${-span} ${y + k}h${w}`;
      }
      n.push(dialPath(c, bands, 0.98));
    }
    n.push(dialPath(c, door ? 'M-8-5L0-8L8-5' : `M${-span - 0.4} ${y}h${w + 0.8}`, 1.45));
    return n;
  }

  MARKERS.cover = {
    curtain: c => shadeMarker(c, 'curtain'),
    roller: c => shadeMarker(c, 'roller'),
    venetian: c => shadeMarker(c, 'venetian'),
    shutter: c => shadeMarker(c, 'shutter'),
    awning(c) {
      if (c.positionUnknown) return [boxBody(c, c.R * 2.1, c.R * 1.35), unknownReading(c)];
      const length = 2 + 10 * Math.max(0, Math.min(100, num(c.pct, 60))) / 100;
      const y = length - 6;
      const n = [boxBody(c, c.R * 2.1, c.R * 1.35, c.R * 0.1)];
      let stripes = '';
      for (const x of [-8, -2, 4]) stripes += `M${x} -6h3l1 ${length}h-3Z`;
      n.push(dialPath(c, stripes, 0.3, c.glyph), dialPath(c, `M-9 ${y}H9`, 1.2));
      return n;
    },
    damper: (c) => {
      const u = c.R / 10;
      return face(c, [boxBody(c, c.R * 2, c.R * 1.25, 1 * u), ln(c, c.cx - c.R * 0.72, c.cy + c.R * 0.45, c.cx + c.R * 0.72, c.cy - c.R * 0.45, 1.8), dot(c, c.cx, c.cy, 1.1 * u)]);
    },
    /* A motorised projection screen is a cover like any other — a cassette
     * with a sheet that runs down out of it — so it belongs in this family
     * rather than beside the television. `pct` drives how far it has dropped,
     * the same way the roller blind reads its own position. */
    projection: (c) => {
      if (c.positionUnknown) return [body(c), unknownReading(c)];
      const u = c.R / 10;
      const pos = Math.max(0, Math.min(100, num(c.pct, 100))) / 100;
      const drop = Math.max(1.2, 8 * u * pos);
      return [
        mk('rect', { x: c.cx - 6 * u, y: c.cy - 5.6 * u, width: 12 * u, height: 2.6 * u, rx: 1.1 * u, fill: c.fill, stroke: c.line, 'stroke-width': 1.3 }),
        mk('rect', { x: c.cx - 5.2 * u, y: c.cy - 3 * u, width: 10.4 * u, height: drop, fill: c.glyph, opacity: 0.26 }),
        ln(c, c.cx - 5.2 * u, c.cy - 3 * u + drop, c.cx + 5.2 * u, c.cy - 3 * u + drop, 1.5),
      ];
    },
  };

  /* ---- laundry ---- */
  /* The bezel and glass stay still. Only the asymmetric reflection from
   * the turning drum moves, and only when motion and detail are enabled. */
  function washerFace(c, w, h, top) {
    const x = c.cx, y = c.cy + h * 0.09, t = c.cy - h * 0.371;
    const r = Math.min(w, h) * (top ? 0.26 : 0.326);
    const n = [vent(c, x - w * 0.39, t - r * 0.108, w * 0.29, r * 0.216),
      indicator(c, x + w * 0.31, t, r * 0.145)];
    if (top) n.push(mk('rect', { x: x - w * 0.416, y: y - h * 0.319, width: w * 0.832,
      height: h * 0.638, rx: r * 0.41, stroke: c.glyph, 'stroke-width': r * 0.12, fill: 'none' }));
    n.push(mk('circle', { cx: x, cy: y, r, fill: c.relief ? 'url(#fpsChrome)' : c.glyph,
      stroke: c.line, 'stroke-width': r * 0.11 }));
    if (!c.relief) {
      n.push(dot(c, x, y, r * 0.69, c.fill), dot(c, x, y, r * 0.42, c.glyph));
      return n;
    }
    n.push(dot(c, x, y, r * 0.79, '#172739'),
      dot(c, x, y, r * 0.67, c.on ? '#307a94' : '#40596f'),
      mk('path', { d: `M${x - r * 0.6} ${y + r * 0.14}q${r * 0.3} ${-r * 0.29} ${r * 0.6} 0t${r * 0.6} 0a${r * 0.62} ${r * 0.62} 0 0 1 ${-r * 1.2} 0Z`,
        fill: c.on ? '#91e6f7' : '#a3becf', opacity: c.on ? 0.95 : 0.48,
        ...(c.spin ? { class: 'fps-spin', style: `--fps-o:${x}px ${y}px;--fps-d:2.4s` } : {}) }),
      dot(c, x, y, r * 0.72, 'url(#fpsLens)'),
      dot(c, x + w * 0.055, t, r * 0.198, 'url(#fpsChrome)'),
      mk('path', { d: `M${x - r * 0.48} ${y - r * 0.18}Q${x - r * 0.4} ${y - r * 0.46} ${x - r * 0.12} ${y - r * 0.52}`,
        stroke: '#f2fbff', 'stroke-width': r * 0.11, 'stroke-linecap': 'round', fill: 'none' }));
    return n;
  }

  function washer(c, top) {
    const w = c.R * (top ? 1.7 : 1.8), h = c.R * (top ? 2 : 1.9);
    return [...appliance(c, w, h), ...washerFace(c, w, h, top)];
  }

  MARKERS.laundry = {
    frontload(c) {
      if (c.device !== 'dryer') return washer(c, false);
      const n = appliance(c, c.R * 1.8, c.R * 1.9);
      n.push(dialPath(c, 'M-6-6h5M4-6h1', 1.6),
        dot(c, c.cx, c.cy + c.R * 0.16, c.R * 0.59, c.relief ? '#392c39' : c.glyph),
        dialPath(c, 'M-3 4q-1-1 0-2t0-2M0 5q-1-2 0-3t0-3M3 4q-1-1 0-2t0-2', 1.2, 'none', c.relief ? '#ffcc86' : c.fill));
      if (c.relief) n.push(dot(c, c.cx, c.cy + c.R * 0.16, c.R * 0.59, 'url(#fpsLens)'));
      return n;
    },
    toploaded: c => washer(c, true),
    dishwasher: (c) => {
      const r = c.R, x = c.cx, y = c.cy;
      const detailed = hasFinish(c);
      const n = detailed ? appliance(c, r * 1.8, r * 1.9) : [boxBody(c, r * 1.8, r * 1.9, r * 0.12)];
      n.push(ln(c, x - r * 0.8, y - r * 0.5, x + r * 0.8, y - r * 0.5, r * 0.095),
        ln(c, x - r * 0.48, y - r * 0.73, x + r * 0.18, y - r * 0.73, r * 0.15),
        detailed ? indicator(c, x + r * 0.58, y - r * 0.73, r * 0.09) : dot(c, x + r * 0.58, y - r * 0.73, r * 0.09));
      // Plates standing in the lower basket.
      for (const f of [-0.42, 0, 0.42]) {
        n.push(mk('ellipse', { cx: x + r * f, cy: y + r * 0.18, rx: r * 0.2, ry: r * 0.42,
          fill: detailed ? '#edf6fc' : 'none', stroke: c.glyph, 'stroke-width': r * 0.095 }));
      }
      n.push(d(c, `M${x - r * 0.71} ${y + r * 0.38}l${r * 0.12} ${r * 0.28}h${r * 1.18}l${r * 0.12} ${-r * 0.28}`, r * 0.13));
      return n;
    },
  };

  /* ---- robot / air ---- */
  MARKERS.robot = {
    round(c) {
      const mop = c.device === 'mop_robot';
      const n = [body(c), dialPath(c, 'M-7-3A7.6 7.6 0 0 1 7-3', 1.6),
        dot(c, c.cx, c.cy - c.R * 0.19, c.R * 0.28, c.relief ? '#23334a' : c.glyph)];
      if (mop) n.push(dialPath(c, 'M-6 3H6Q0 12-6 3Z', 0.9, c.relief ? '#77c9e7' : c.glyph));
      else n.push(dialPath(c, 'M-5 4Q0 7 5 4', 1.55));
      if (c.relief) n.push(dot(c, c.cx, c.cy - c.R * 0.19, c.R * 0.18, 'url(#fpsLens)'));
      return n;
    },
    dock: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.6, c.R * 1.2, 1.2 * u), d(c, `M ${c.cx - 2.2 * u} ${c.cy + 1 * u} l ${2.2 * u} ${-2.4 * u} l ${2.2 * u} ${2.4 * u}`, 1.3), ln(c, c.cx - c.R * 0.7, c.cy + c.R * 0.5, c.cx + c.R * 0.7, c.cy + c.R * 0.5, 1.2)];
    },
    handheld: (c) => {
      const u = c.R / 10;
      return face(c, [body(c), d(c, `M ${c.cx - 4.4 * u} ${c.cy + 3 * u} l ${4 * u} ${-4.4 * u} l ${4.4 * u} 0`, 1.4), rect(c, c.cx + 2.4 * u, c.cy - 3 * u, 3 * u, 3.2 * u, { rx: 0.6 * u })]);
    },
    purifier: c => [
      boxBody(c, c.R * 1.35, c.R * 2, c.R * 0.24),
      dialPath(c, 'M-4-6H4M-4 2H4M-4 5H4', 1.4),
      indicator(c, c.cx, c.cy - c.R * 0.2, c.R * 0.14),
    ],
    mower: (c) => {
      const u = c.R / 10;
      return face(c, [
        mk('path', { d: `M ${c.cx} ${c.cy - c.R} Q ${c.cx + c.R * 0.86} ${c.cy - c.R * 0.7} ${c.cx + c.R * 0.82} ${c.cy + c.R * 0.62} Q ${c.cx} ${c.cy + c.R} ${c.cx - c.R * 0.82} ${c.cy + c.R * 0.62} Q ${c.cx - c.R * 0.86} ${c.cy - c.R * 0.7} ${c.cx} ${c.cy - c.R} Z`, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 }),
        mk('circle', { cx: c.cx, cy: c.cy + c.R * 0.2, r: c.R * 0.43, fill: 'none', stroke: c.glyph, 'stroke-width': 1.1, 'stroke-dasharray': `${2.2 * u} ${1.6 * u}` }),
        ln(c, c.cx - c.R * 0.48, c.cy - c.R * 0.45, c.cx + c.R * 0.48, c.cy - c.R * 0.45, 1.3),
        dot(c, c.cx, c.cy - c.R * 0.64, 1.1 * u),
      ]);
    },
  };

  /* ---- thermostat ---- */
  MARKERS.thermostat = {
    dial: (c) => {
      const u = c.R / 10;
      const n = [body(c), mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.66, fill: 'none', stroke: c.glyph, 'stroke-width': 1.2 })];
      for (let i = 0; i < 8; i++) {
        const a = (i * 45 - 90) * Math.PI / 180;
        n.push(ln(c, c.cx + Math.cos(a) * c.R * 0.74, c.cy + Math.sin(a) * c.R * 0.74, c.cx + Math.cos(a) * c.R * 0.9, c.cy + Math.sin(a) * c.R * 0.9, 1));
      }
      n.push(ln(c, c.cx, c.cy, c.cx + c.R * 0.42, c.cy - c.R * 0.36, 1.4));
      return n;
    },
    wall: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.7, c.R * 1.2, 1.4 * u), ln(c, c.cx - c.R * 0.5, c.cy - c.R * 0.1, c.cx + c.R * 0.1, c.cy - c.R * 0.1, 1.4), ln(c, c.cx - c.R * 0.5, c.cy + c.R * 0.3, c.cx + c.R * 0.35, c.cy + c.R * 0.3, 1.2)];
    },
    probe: (c) => {
      const u = c.R / 10;
      return [body(c), d(c, `M ${c.cx} ${c.cy - 4.4 * u} v ${5.4 * u}`, 1.5), mk('circle', { cx: c.cx, cy: c.cy + 2.8 * u, r: 1.9 * u, fill: c.on ? c.accent : 'none', stroke: c.glyph, 'stroke-width': 1.3 })];
    },
  };

  // Local coordinates for fittings on equipment and symbols on round housings.
  function plantPath(c, path, stroke, width, fill = 'none') {
    return mk('path', { d: path, stroke, 'stroke-width': width, fill, 'stroke-linejoin': 'round',
      transform: `translate(${c.X} ${c.Y}) scale(${c.W / 100} ${c.H / 100})` });
  }

  function waterRipples({ x, y, width, height }) {
    return plantPath({ X: x, Y: y, W: width, H: height },
      'M35 29q7 -5 14 0t14 0t14 0M19 64q8 -5 16 0t16 0t16 0M46 76q8 -5 16 0t16 0', '#acf2fb', 2.5);
  }

  function instrument(c, shell, ...details) {
    const n = [shell];
    if (hasFinish(c)) n.push(mk(shell.tag, { ...shell.attrs, stroke: 'none', 'pointer-events': 'none',
      fill: shell.tag === 'circle' ? 'url(#fpsLens)' : 'url(#fpsFold)' }));
    return n.concat(details);
  }

  function dialPath(c, path, width = 1.4, fill = 'none', stroke = c.glyph) {
    return mk('path', { d: path, fill, stroke, 'stroke-width': width, 'stroke-linejoin': 'round',
      'stroke-linecap': 'round', transform: `translate(${c.cx} ${c.cy}) scale(${c.R / 10})` });
  }

  /* ---- energy ---- */
  MARKERS.energy = {
    bolt(c) {
      return instrument(c, body(c), dialPath(c, 'M2 -6.8L-4 1H0L-2 6.8L4 -1H0Z',
        1.2, c.on ? c.accent : c.glyph));
    },
    meter(c) {
      const u = c.R / 10;
      if (c.device === 'pressure_sensor') return instrument(c, body(c),
        dialPath(c, 'M-5 4A6.4 6.4 0 1 1 5 4M-5 0H-4M5 0H4M0 -5V-4M0 0L-3 -3M-2 4H2V7H-2Z',
          1.25, c.relief ? 'url(#fpsBowl)' : 'none'), dot(c, c.cx, c.cy, u * 1.5));
      const n = instrument(c, boxBody(c, 17 * u, 19 * u, 1.4 * u),
        dialPath(c, 'M-5 0A5 5 0 0 1 5 0ZM0 0L2 -3M-6 3H6V7H-6Z', 1.1));
      if (c.relief) n.push(dialPath(c, 'M-3 4V6M0 4V6M3 4V6', 1.4));
      return n;
    },
    battery(c) {
      const u = c.R / 10;
      const lvl = Math.max(0, Math.min(100, num(c.pct, 70))) / 100;
      const depth = 15 * u * lvl;
      if (c.device === 'ups') return instrument(c, boxBody(c, 17 * u, 18 * u, 1.5 * u),
        dialPath(c, 'M-6 -6H0V-1H-6ZM-6 3H0M-6 6H0', 1.3),
        mk('rect', { x: c.cx + 2 * u, y: c.cy + 7.5 * u - depth, width: 4.5 * u, height: depth,
          fill: c.on ? c.accent : c.glyph, opacity: 0.85, rx: u }));
      const n = instrument(c, boxBody(c, 11 * u, 18 * u, u),
        mk('rect', { x: c.cx - 2 * u, y: c.cy - 11 * u, width: 4 * u, height: 2 * u, rx: 0.5 * u, fill: c.line }),
        mk('rect', { x: c.cx - 4 * u, y: c.cy + 7.5 * u - depth, width: 8 * u, height: depth,
          fill: c.on ? c.accent : c.glyph, opacity: 0.8, rx: 0.8 * u }));
      if (c.relief) n.push(dialPath(c, 'M-4 -3.75H4M-4 0H4M-4 3.75H4', 0.8, 'none', c.fill));
      return n;
    },
    inverter(c) {
      const u = c.R / 10;
      const n = instrument(c, boxBody(c, 16 * u, 19 * u, 1.2 * u),
        dialPath(c, 'M-5 -1Q-2.5 -7 0 -1T5 -1', 1.6));
      if (c.relief) n.push(dialPath(c, 'M-4 4H4M-4 6H4', 1), indicator(c, 4 * u + c.cx, c.cy - 6 * u, u));
      return n;
    },
  };

  /* ---- valve ---- */
  MARKERS.valve = {
    gate(c) {
      const fill = c.relief ? 'url(#fpsChrome)' : 'none';
      return instrument(c, body(c), dialPath(c, 'M-6 -2L6 6V-2L-6 6ZM0 2V-5M-3 -5H3', 1.3, fill));
    },
    ball(c) {
      const n = instrument(c, body(c), dialPath(c, 'M-8 0H8', 3),
        mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.48, fill: c.relief ? 'url(#fpsChrome)' : c.fill,
          stroke: c.glyph, 'stroke-width': c.R * 0.12 }));
      const lever = c.on ? 'M0 0H8' : 'M0 0V-8';
      n.push(dialPath(c, lever, 3.2), dialPath(c, lever, 1.5, 'none', c.on ? c.accent : c.fill));
      return n;
    },
    solenoid(c) {
      if (c.device === 'sprinkler') return instrument(c, body(c),
        dialPath(c, 'M-5 6H5M0 6V1M-2 1H2', 2),
        dialPath(c, 'M-1 -1Q-4 -6 -7 -2M1 -1Q4 -6 7 -2M0 -3V-7', 1.5,
          'none', c.on ? c.accent : c.glyph));
      return instrument(c, body(c), dialPath(c, 'M-7 4H7M0 4V1M-5 -5H5V1H-5Z',
        1.4, c.relief ? 'url(#fpsChrome)' : 'none'), dialPath(c, 'M-4 0L-2 -4M-1 0L1 -4M2 0L4 -4', 1));
    },
  };

  /* ---- solar ---- */
  MARKERS.solar = {
    panel(c) {
      const n = instrument(c, dialPath(c, 'M-10 6.6L-6 -6.6H10L6 6.6Z', 1.3, c.fill, c.line),
        dialPath(c, 'M-4.67 6.6L-0.67 -6.6M0.67 6.6L4.67 -6.6M-8 0H8', 0.9));
      if (c.relief) n.push(dialPath(c, 'M-7 3L-1 -6H2L-6 6H-8Z', 0, '#ffffff40'));
      return n;
    },
    array(c) {
      const n = instrument(c, dialPath(c, 'M-10 -1.2L-7.5 -7.2H10L7.5 -1.2ZM-10 8L-7.5 2H10L7.5 8Z',
        1.2, c.fill, c.line));
      if (c.relief) n.push(dialPath(c, 'M-4 -1.2L-1.5 -7.2M2 -1.2L4.5 -7.2M-4 8L-1.5 2M2 8L4.5 2', 0.9));
      return n;
    },
  };

  /* ---- sense ---- the honest fallback: a disc that carries its type's icon.
   * Every device that has no more specific family still gets variants here, so
   * "pick a look" is never an empty list. */
  MARKERS.sense = {
    disc: c => c.device === 'mosquito_trap'
      ? [boxBody(c, c.R * 1.6, c.R * 2, c.R * 0.18)] : [body(c)],
    tag: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.9, c.R * 1.3, 3 * u)];
    },
    square: (c) => {
      const u = c.R / 10;
      return [boxBody(c, c.R * 1.7, c.R * 1.7, 1.4 * u)];
    },
    diamond: (c) => [mk('path', { d: `M ${c.cx} ${c.cy - c.R} L ${c.cx + c.R} ${c.cy} L ${c.cx} ${c.cy + c.R} L ${c.cx - c.R} ${c.cy} Z`, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2 })],
  };

  // Keep the painted body first. Relief is one shared highlight over its
  // silhouette, leaving the scheme or the emitted colour visible beneath.
  function lampBody(c, shell, ...details) {
    if (!c.relief) return [shell, ...details];
    const lens = mk(shell.tag, { ...shell.attrs, fill: 'url(#fpsLens)', stroke: 'none' });
    return [shell, lens, ...details];
  }
  const lampShade = (c, path) => mk('path', {
    d: path, fill: c.fill, stroke: c.line, 'stroke-width': c.on ? 1.6 : 1.2, 'stroke-linejoin': 'round',
  });
  const lampRim = (c, cx, cy, rx, ry) => mk('ellipse', {
    cx, cy, rx, ry, fill: c.glyph, opacity: 0.72,
  });

  /* ---- chandelier ---- The arm count follows the item just as it does
   * in the lighting model. Batch the glass highlights across all arms. */
  MARKERS.chandelier = {
    classic: (c) => {
      const n = Math.max(3, Math.min(12, Math.round(num(c.p.count, 6))));
      const arm = c.R * 0.79, r = c.R * (n > 10 ? 0.15 : 0.2);
      const nodes = lampBody(c, body(c, { r: c.R * 0.24 }));
      let glints = '';
      for (let i = 0; i < n; i++) {
        const a = (c.facing + (i * 360) / n) * Math.PI / 180;
        const dx = Math.cos(a) * arm, dy = Math.sin(a) * arm;
        const x = c.cx + dx, y = c.cy + dy;
        nodes.push(ln(c, c.cx + dx * 0.3, c.cy + dy * 0.3, x, y, Math.max(0.7, c.R * 0.11)));
        nodes.push(mk('circle', { cx: x, cy: y, r, fill: c.on ? c.accent : c.fill, stroke: c.line, 'stroke-width': 1, opacity: c.on ? 0.4 + 0.6 * num(c.bright, 1) : 1 }));
        if (c.relief) glints += `M${x - r * 0.48} ${y}q0 ${-r * 0.48} ${r * 0.48} ${-r * 0.48}`;
      }
      if (c.relief) nodes.push(mk('path', { d: glints, fill: 'none', stroke: '#fff', 'stroke-width': r * 0.46, 'stroke-linecap': 'round', opacity: 0.64 }));
      return nodes;
    },
    drum: (c) => {
      const n = Math.max(3, Math.min(10, Math.round(num(c.p.count, 5))));
      const { cx: x, cy: y, R: r } = c;
      const nodes = lampBody(c, boxBody(c, r * 1.7, r, r * 0.17));
      if (c.relief) nodes.push(
        d(c, `M${x - r * 0.59} ${y - r * 0.5}L${x} ${y - r * 0.95} ${x + r * 0.59} ${y - r * 0.5}`, r * 0.1),
        lampRim(c, x, y + r * 0.43, r * 0.82, r * 0.16),
      );
      for (let i = 0; i < n; i++) {
        const dx = (i / (n - 1) - 0.5) * r * 1.28;
        nodes.push(bulbDot(c, x + dx, y + r * 0.49, r * Math.min(0.13, 0.58 / (n - 1))));
      }
      return face(c, nodes);
    },
  };

  /* ---- pendant ---- A cord and ferrule suspend each shade. */
  function pendant(c, shade, top, bulbY, radius, rimWidth) {
    const { cx: x, cy: y, R: r } = c;
    const nodes = lampBody(c, shade, ln(c, x, y - r, x, y + r * top, r * 0.12));
    if (c.relief) {
      nodes.push(ln(c, x - r * 0.1, y + r * top, x + r * 0.1, y + r * top, r * 0.2));
      if (rimWidth) nodes.push(lampRim(c, x, y + r * (bulbY - 0.09), rimWidth * r, r * 0.11));
    }
    nodes.push(bulbDot(c, x, y + r * bulbY, radius * r));
    return face(c, nodes);
  }
  MARKERS.pendant = {
    dome: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const shade = lampShade(c, `M${x - r * 0.83} ${y + r * 0.33}a${r * 0.83} ${r * 0.78} 0 0 1 ${r * 1.66} 0Z`);
      return pendant(c, shade, -0.45, 0.42, 0.22, 0.83);
    },
    drum: (c) => pendant(c, boxBody(c, c.R * 1.24, c.R * 0.92, c.R * 0.1), -0.46, 0.55, 0.17, 0.61),
    globe: (c) => pendant(c, body(c, { r: c.R * 0.67 }), -0.67, 0, 0.28),
    // A single rail supports staggered globes. Narrow them to fit a full set.
    cluster: (c) => {
      const n = Math.max(2, Math.min(6, Math.round(num(c.p.count, 3))));
      const nodes = [];
      const span = c.R * 1.5, r = Math.min(c.R * 0.25, span * 0.42 / (n - 1));
      let glints = '';
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = c.cx + span * (t - 0.5), y = c.cy + Math.sin(t * Math.PI) * c.R * 0.45;
        nodes.push(body(c, { cx: x, cy: y, r, 'stroke-width': Math.min(1.2, r * 0.5) }));
        nodes.push(ln(c, x, c.cy - c.R * 0.88, x, y - r, c.R * 0.09));
        nodes.push(bulbDot(c, x, y, r * 0.43));
        if (c.relief) glints += `M${x - r} ${y}a${r} ${r} 0 0 1 ${r * 2} 0Z`;
      }
      if (c.relief) nodes.push(
        ln(c, c.cx - span * 0.6, c.cy - c.R * 0.88, c.cx + span * 0.6, c.cy - c.R * 0.88, c.R * 0.16),
        mk('path', { d: glints, fill: 'url(#fpsLens)' }),
      );
      return face(c, nodes);
    },
  };

  /* ---- floor_lamp ---- A broad upward bowl or a low dome on a swept arm. */
  MARKERS.floor_lamp = {
    torchiere: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const shade = lampShade(c, `M${x - r * 0.68} ${y - r * 0.75}h${r * 1.36}Q${x} ${y + r * 0.32} ${x - r * 0.68} ${y - r * 0.75}Z`);
      return face(c, lampBody(c, shade,
        ln(c, x, y + r * 0.86, x, y - r * 0.22, r * 0.16),
        lampRim(c, x, y + r * 0.86, r * 0.46, r * 0.14),
        ...(c.relief ? [lampRim(c, x, y - r * 0.75, r * 0.68, r * 0.13)] : []),
        bulbDot(c, x, y - r * 0.79, r * 0.18),
      ));
    },
    arc: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const hx = x + r * 0.54, hy = y - r * 0.31;
      const shade = lampShade(c, `M${hx - r * 0.4} ${hy}a${r * 0.4} ${r * 0.46} 0 0 1 ${r * 0.8} 0Z`);
      return face(c, lampBody(c, shade,
        d(c, `M${x - r * 0.5} ${y + r * 0.86}Q${x - r * 0.5} ${y - r * 1.16} ${hx} ${hy - r * 0.46}`, r * 0.16),
        lampRim(c, x - r * 0.5, y + r * 0.86, r * 0.42, r * 0.14),
        ...(c.relief ? [lampRim(c, hx, hy, r * 0.4, r * 0.08)] : []),
        bulbDot(c, hx, hy + r * 0.08, r * 0.16),
      ));
    },
  };

  /* ---- spot ---- Recessed and gimbal lamps have a shadowed reflector
   * around a smaller lens. Keep the outer trim painted in the chosen finish. */
  function reflector(c, y, r) {
    return mk('circle', {
      cx: c.cx, cy: y, r, fill: c.glyph, 'fill-opacity': 0.24,
      stroke: c.glyph, 'stroke-width': c.R * 0.13, 'stroke-opacity': 0.8,
    });
  }
  function glassEdge(c, y, r) {
    return mk('path', {
      d: `M${c.cx - r} ${y}a${r} ${r} 0 0 1 ${r} ${-r}`,
      fill: 'none', stroke: '#fff', opacity: 0.72, 'stroke-width': r * 0.22, 'stroke-linecap': 'round',
    });
  }
  MARKERS.spot = {
    recessed: (c) => lampBody(c, body(c),
      reflector(c, c.cy, c.R * 0.65),
      bulbDot(c, c.cx, c.cy, c.R * 0.34),
      ...(c.relief ? [glassEdge(c, c.cy, c.R * 0.51)] : []),
    ),
    gimbal: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const pivot = y - r * 0.24;
      return face(c, lampBody(c, body(c),
        ...(c.relief ? [d(c, `M${x - r * 0.84} ${pivot}h${r * 0.27}M${x + r * 0.57} ${pivot}h${r * 0.27}`, r * 0.16)] : []),
        reflector(c, pivot, r * 0.54),
        bulbDot(c, x, pivot, r * 0.29),
        ...(c.relief ? [glassEdge(c, pivot, r * 0.42)] : []),
      ));
    },
    /* The surface mount has a broad, proud diffuser and an outer collar. */
    surface: (c) => lampBody(c, body(c, { r: c.R * 0.67 }),
      mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.93, fill: 'none', stroke: c.line, 'stroke-width': c.R * 0.13, opacity: 0.82 }),
      bulbDot(c, c.cx, c.cy, c.R * 0.39),
      ...(c.relief ? [glassEdge(c, c.cy, c.R * 0.51)] : []),
    ),
    /* Deep baffle and a pinpoint aperture on the narrow-beam COB. */
    cob: (c) => lampBody(c, body(c),
      reflector(c, c.cy, c.R * 0.69),
      mk('circle', { cx: c.cx, cy: c.cy, r: c.R * 0.42, fill: c.glyph, opacity: 0.7 }),
      bulbDot(c, c.cx, c.cy, c.R * 0.2),
    ),
  };

  /* ---- bollard ---- A wraparound window or an overhanging cap on a post. */
  MARKERS.bollard = {
    cylinder: (c) => {
      const { cx: x, cy: y, R: r } = c;
      return face(c, lampBody(c, boxBody(c, r * 0.86, r * 1.8, r * 0.19),
        rect(c, x - r * 0.4, y - r * 0.57, r * 0.8, r * 0.46, {
          rx: r * 0.09, fill: c.on ? c.accent : c.glyph, 'stroke-width': r * 0.1,
          opacity: c.on ? 0.4 + 0.45 * num(c.bright, 1) : 0.55,
        }),
        ...(c.relief ? [
          lampRim(c, x, y - r * 0.8, r * 0.37, r * 0.095),
          lampRim(c, x, y + r * 0.81, r * 0.44, r * 0.11),
        ] : []),
      ));
    },
    dome_top: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const cap = lampShade(c, `M${x - r * 0.61} ${y - r * 0.4}a${r * 0.61} ${r * 0.5} 0 0 1 ${r * 1.22} 0Z`);
      return face(c, lampBody(c, cap,
        ln(c, x, y + r * 0.78, x, y - r * 0.06, r * 0.34),
        bulbDot(c, x, y - r * 0.22, r * 0.25),
        ...(c.relief ? [
          ln(c, x - r * 0.34, y, x + r * 0.34, y, r * 0.12),
          lampRim(c, x, y + r * 0.84, r * 0.36, r * 0.11),
        ] : []),
      ));
    },
  };

  /* ---- garden_spike ---- A pivoting head on a stake or a flush well light. */
  MARKERS.garden_spike = {
    spot: (c) => {
      const { cx: x, cy: y, R: r } = c;
      const head = lampShade(c, `M${x - r * 0.5} ${y - r * 0.42}h${r}l${-r * 0.14} ${r * 0.69}q${-r * 0.36} ${r * 0.2} ${-r * 0.72} 0Z`);
      return face(c, lampBody(c, head,
        mk('path', { d: `M${x} ${y + r}l${-r * 0.2} ${-r * 0.67}h${r * 0.4}Z`, fill: c.line }),
        mk('path', {
          d: `M${x - r * 0.38} ${y - r * 0.42}l${-r * 0.32} ${-r * 0.56}h${r * 1.4}l${-r * 0.32} ${r * 0.56}Z`,
          fill: c.on ? c.accent : c.glyph, opacity: c.on ? 0.2 + 0.3 * num(c.bright, 1) : 0.3,
        }),
        bulbDot(c, x, y - r * 0.4, r * 0.2),
        ...(c.relief ? [ln(c, x - r * 0.46, y + r * 0.1, x + r * 0.46, y + r * 0.1, r * 0.15)] : []),
      ));
    },
    well: (c) => {
      const { cx: x, cy: y, R: r } = c;
      return lampBody(c, body(c, { r: r * 0.82 }),
        bulbDot(c, x, y, r * 0.44),
        ...(c.relief ? [
          d(c, `M${x - r * 0.67} ${y}h${r * 0.08}M${x + r * 0.59} ${y}h${r * 0.08}`, r * 0.14),
          glassEdge(c, y, r * 0.31),
        ] : []),
      );
    },
  };

  /* ---- signage ---- R and RY independently size the plaque. Use the short
   * edge for trim, fixings and backlight so a long board keeps a thin rim. */
  function signPanel(c, board) {
    const { cx: x, cy: y } = c;
    const w = c.R * 2, h = (c.RY === undefined ? c.R * (board ? 0.35 : 0.45) : c.RY) * 2;
    const t = Math.min(w, h), radius = t * (board ? 0.12 : 0.18);
    const nodes = lampBody(c, boxBody(c, w, h, radius));
    if (c.on) {
      const halo = t * 0.28;
      nodes.push(rect(c, x - (w + halo) / 2, y - (h + halo) / 2, w + halo, h + halo, {
        rx: radius + halo / 2, stroke: c.accent, 'stroke-width': halo, opacity: 0.12 + 0.2 * num(c.bright, 1),
      }));
    }
    if (c.relief) {
      const offset = w * 0.5 - t * 0.14;
      nodes.push(dot(c, x - offset, y, t * 0.06), dot(c, x + offset, y, t * 0.06));
    }
    if (board) {
      nodes.push(
        ln(c, x - w * 0.29, y - h * 0.16, x + w * 0.29, y - h * 0.16, t * 0.16),
        ln(c, x - w * 0.2, y + h * 0.18, x + w * 0.2, y + h * 0.18, t * 0.1),
      );
    } else {
      nodes.push(
        ln(c, x - w * 0.24, y, x - w * 0.09, y, t * 0.19),
        ln(c, x + w * 0.09, y, x + w * 0.24, y, t * 0.19),
      );
    }
    return face(c, nodes);
  }
  MARKERS.signage = {
    plate: (c) => signPanel(c, false),
    board: (c) => signPanel(c, true),
  };

  /* Which variant a family falls back to when a type or item names none. The
   * first key would do, but object order is a fragile thing to hang a
   * drawing on. */
  const MARKER_DEFAULT = {
    fan: 'blades3', camera: 'turret', screen: 'flat', speaker: 'box', cool: 'split',
    heat: 'radiant', water: 'drop', motion: 'dome', contact: 'reed', lock: 'deadbolt',
    alarm: 'bell', plug: 'socket', power: 'symbol', network: 'router', cover: 'curtain',
    laundry: 'frontload', robot: 'round', thermostat: 'dial', energy: 'bolt',
    valve: 'gate', solar: 'panel', sense: 'disc', switch: 'rocker',
    chandelier: 'classic', pendant: 'dome', floor_lamp: 'torchiere',
    bollard: 'cylinder', garden_spike: 'spot', spot: 'recessed', signage: 'plate',
  };

  /* The variants a family offers, for the editor's picker. */
  function variantsOf(family) {
    return MARKERS[family] ? Object.keys(MARKERS[family]) : [];
  }

  /* Devices that share a controller and a Look can have very different
   * physical forms. Use the stock silhouette only for the matching Look,
   * so a user-selected alternative keeps its own drawing. Paths use a
   * 20-unit square and turn with the rest of the marker. */
  const DEVICE_FACES = {
    'fan.slim': {
      air_curtain: ['M-10-6H10V2H-10Z', 'M-8-3H8V0H-8Z',
        'M-6 5l-1 3M0 5v3M6 5l1 3', 'M-6-2H6'],
    },
    'alarm.smoke': {
      gas: ['M-9-6Q-9-9-6-9H6Q9-9 9-6V6Q9 9 6 9H-6Q-9 9-9 6Z',
        'M0-7C1-3 6-1 5 3A5 5 0 0 1-5 3Q-6-1 0-7Z', 'M0 0Q-4 4 0 5T0 0Z'],
      heat_detector: ['M0-9A9 9 0 1 1-.01-9Z', '', 'M-5 5Q-6 3-4 1T-4-3M0 5Q-2 3 0 0T0-6M4 5Q3 3 5 1T5-3'],
      co_sensor: ['M-9-7H9V7H-9Z', '', 'M-2-3Q-7-6-7 0T-2 3M1 0a2.5 4 0 1 0 5 0a2.5 4 0 1 0-5 0'],
      co2_sensor: ['M-10-7H10V7H-10Z', '', 'M-4-3Q-8-6-8 0T-4 3M-2-1a2.3 3.3 0 1 0 4.6 0a2.3 3.3 0 1 0-4.6 0M5 1Q9-1 8 2L5 5H8'],
    },
    'lock.keypad': {
      alarm_panel: ['M-9-8H9V8H-9Z', 'M-7-6H7V1H-7Z', 'M-5 5h1M0 5h1M5 5h1', 'M-4-3l2 2 4-4'],
    },
    'network.ap': {
      remote_hub: ['M-8-6Q0-10 8-6V6Q0 10-8 6Z', 'M-6-2H6V4H-6Z', 'M-2-5h4', 'M-3 1h.2M0 1h.2M3 1h.2'],
    },
    'power.module': {
      transformer: ['M-9-7H9V7H-9Z', '', 'M-6-4q5 1 0 3q5 1 0 3q5 1 0 3M6-4q-5 1 0 3q-5 1 0 3q-5 1 0 3M0-5V5'],
    },
    'power.symbol': {
      air_compressor: ['M-5-3A5 5 0 0 0-5 7H5A5 5 0 0 0 5-3Z',
        'M-5-3V-8H2V-3Z', 'M-4 7v2M5 7v2M-5 2h9M5-4V-7h2'],
      generator: ['M-10-7H10V7H-10Z', 'M-8-5H0V5H-8Z','M3-3h4M3 0h4M3 3h4', 'M-3-3L-6 1H-2L-5 4'],
    },
    'heat.oven': {
      oven: ['M-8-9H8Q9-9 9-8V8Q9 9 8 9H-8Q-9 9-9 8V-8Q-9-9-8-9Z',
        'M-6-2H6V6H-6Z', 'M-5-5h.5M0-5h.5M5-5h.5M-4 0h8', 'M-4 4h8'],
      microwave: ['M-9-7H9Q10-7 10-6V6Q10 7 9 7H-9Q-10 7-10 6V-6Q-10-7-9-7Z',
        'M-8-5H3V5H-8Z', 'M6-3h1M6 0h1M6 3h1', 'M-6 1l3-4M-4 3l3-4'],
      coffee: ['M-7-8Q-7-10-5-10H5Q7-10 7-8V8H8V10H-8V8H-7Z',
        'M-5-3H5V7H-5Z', 'M-3-7H3M-4 1H2V3Q2 6-1 6T-4 3ZM2 2h1q3 0 0 2', 'M-1-3v2'],
      air_fryer: ['M-7-5Q-7-9 0-9T7-5V6Q7 9 4 9H-4Q-7 9-7 6Z',
        'M-5-6H5V-2H-5Z', 'M-6 1H6M0 1V6', 'M-2-4h4'],
      rice_cooker: ['M-3-6V-9H3V-6Q9-6 9-1V4Q9 8 5 8H-5Q-9 8-9 4V-1Q-9-6-3-6Z',
        'M-4 1H4V6H-4Z', 'M-9-2H9', 'M-1 3h2'],
    },
    'heat.boiler': {
      kettle: ['M-6-5H3L6 4Q7 8 3 8H-5Q-9 8-8 4L-7 0L-10-5Z',
        'M-4-3H0L1 5H-5Z', 'M-4-8H1M5-4Q12-5 8 2L6 4', 'M-4 2h4'],
      geyser: ['M-7-6Q0-10 7-6V6Q0 10-7 6Z', 'M-2-4H2V0H-2Z',
        'M-6 4H6M-3 8v2M3 8v2', 'M0-3v2'],
    },
    'heat.element': {
      induction: ['M-9-8H9V8H-9Z', 'M-5-1a5 5 0 1 0 10 0a5 5 0 1 0-10 0',
        'M-2 6h4', 'M-2-1a2 2 0 1 1 4 0a2 2 0 1 1-4 0'],
      floor_heating: ['M-9-9H9V9H-9Z', '', 'M-6-5H4a2.5 2.5 0 0 1 0 5H-4a2.5 2.5 0 0 0 0 5H6'],
    },
    'heat.convector': {
      towel_rail: ['M-7-9H7V9H-7Z', 'M-4-3H3V7H-4Z', 'M-7-5H7M-7 2h3M3 2h4', 'M-2 5H1'],
    },
    'cool.portable': {
      freezer: ['M-7-9H7V9H-7Z', 'M-7-2H7V0H-7Z', 'M-4-6v1M-4 2v3'],
      wine_cooler: ['M-7-9H7V9H-7Z', 'M-5-6H5V7H-5Z', 'M-4-2H4M-4 2H4', 'M-1-8H1'],
      ice_maker: ['M-8-8H8V8H-8Z', 'M-6-5H6V6H-6Z', 'M-3-2l4-1 1 4-4 1Z', 'M-4 4h8'],
    },
    'network.server': {
      nas: ['M-9-7H9V7H-9Z', 'M-6-5H-2V5H-6ZM0-5H4V5H0Z', 'M7-3v1', 'M-4 3v.1M2 3v.1'],
      nvr: ['M-10-5H10V5H-10Z', 'M-8-2H2V2H-8Z', 'M6-1v2', 'M-6 0h6'],
    },
    'screen.box': {
      console: ['M-9-6H9V6H-9Z', 'M-6-4H2V4H-6Z', 'M5 0h1M-4 0h4M-2-2v4'],
    },
    'contact.reed': {
      glass_break: ['M-8-8H8V8H-8Z', '', 'M3-8L-2-1H2L-3 8M2-1L8-4M-2-1L-8-4'],
    },
  };

  function deviceFace(c, [outline, inset, controls, detail]) {
    const glass = c.relief ? '#213347' : c.glyph;
    const ink = c.on ? '#85f5ea' : '#e8f2ff';
    const nodes = [mk('path', { d: outline, fill: c.fill, stroke: c.line,
      'stroke-linejoin': 'round', 'stroke-width': c.on ? 1.7 : 1.35 })];
    if (hasFinish(c)) nodes.push(mk('path', { d: outline, fill: 'url(#fpsFold)' }));
    if (inset) nodes.push(mk('path', { d: inset, fill: glass, opacity: c.relief ? 1 : 0.55 }));
    nodes.push(d(c, controls, 1.65));
    if (detail && c.relief) nodes.push(mk('path', { d: detail, stroke: ink, fill: 'none',
      'stroke-width': 1.2, 'stroke-linecap': 'round', opacity: 0.84 }));
    return [{ tag: 'g', attrs: { transform: `translate(${c.cx} ${c.cy}) scale(${c.R / 10})` }, children: nodes }];
  }

  // Top view. The flat back of the rail is exactly the rear of the
  // footprint. Keep the canopy translucent above a separately drawn hob.
  function wallHood(c, facing) {
    const w = c.R * 2, h = 2 * num(c.RY, c.R * 0.48);
    const x = c.cx - w / 2, y = c.cy - h / 2, u = Math.min(w / 3, h);
    const detailed = hasFinish(c);
    const metal = detailed ? 'url(#fpsChrome)' : c.fill;
    const rim = c.unbound ? '#526575' : c.line;
    const box = (left, top, width, height, fill, extra) => mk('rect', {
      x: x + w * left, y: y + h * top, width: w * width, height: h * height, fill, ...extra,
    });
    const n = [
      box(0, 0, 1, 1, '#75b7c9', { 'fill-opacity': 0.16, rx: u * 0.12 }),
      mk('path', { d: `M${x} ${y}v${h * 0.84}q0 ${h * 0.14} ${u * 0.14} ${h * 0.14}h${w * 0.085}`
        + `M${x + w} ${y}v${h * 0.84}q0 ${h * 0.14} ${-u * 0.14} ${h * 0.14}h${-w * 0.085}`,
        stroke: rim, fill: 'none', 'stroke-width': u * 0.055 }),
      box(0, 0, 1, 0.19, rim),
      box(0.012, 0.025, 0.976, 0.115, metal),
      box(0.405, 0.025, 0.19, 0.9, metal, {
        stroke: rim, 'stroke-width': u * 0.05, rx: u * 0.07,
      }),
      box(0.421, 0.57, 0.158, 0.28, detailed ? '#223446' : c.glyph, { rx: u * 0.05 }),
    ];
    if (detailed) {
      let vents = '';
      for (const side of [0.044, 0.896]) {
        for (let i = 0; i < 4; i++) vents += `M${x + w * side} ${y + h * (0.34 + i * 0.13)}h${w * 0.06}`;
      }
      n.push(mk('path', { d: vents, stroke: '#324653', opacity: 0.8, 'stroke-width': u * 0.055 }));
    }
    n.push(dot(c, c.cx, y + h * 0.71, u * 0.082, c.on ? '#7dfce1' : detailed ? '#bbceda' : c.fill));
    return face({ ...c, facing }, n);
  }

  /* A single translucent overlay on the housing keeps live colours and
   * schemes visible. Never cover a glyph or add a rim around fan blades. */
  const HOUSINGS = new Set(['fan', 'camera', 'screen', 'speaker', 'heat', 'motion', 'contact',
    'lock', 'alarm', 'plug', 'power', 'switch', 'network', 'cover', 'robot', 'thermostat', 'sense']);

  function finishMarker(family, c, nodes) {
    if (!c.relief || !HOUSINGS.has(family) || c.fill === 'none' || c.fill === 'transparent') return nodes;
    const index = family === 'fan' && nodes[0]?.tag === 'g' ? 1 : 0;
    const shell = nodes[index];
    if (!shell || shell.attrs.fill !== c.fill || !['circle', 'rect', 'path'].includes(shell.tag)) return nodes;
    const finish = shell.tag === 'circle' ? 'fpsLens' : 'fpsFold';
    nodes.splice(index + 1, 0, mk(shell.tag, { ...shell.attrs, fill: `url(#${finish})`,
      stroke: 'none', 'pointer-events': 'none', opacity: 0.72 }));
    return nodes;
  }

  /* Draw one. Falls back family → sense → disc rather than throwing, because a
   * library entry naming a family that has been renamed should degrade to a
   * plain marker, not to a blank plan.
   *
   * Every look turns with the item's facing. Most were drawn upright and never
   * read `c.facing`, so a solar panel, a curtain track or a router set to 90°
   * drew exactly as at 0° — the Facing field and the rotate handle did nothing
   * visible for 67 looks. A look that handles facing itself (a fan's blades, a
   * camera's lens, a split AC's louvre) is left to do so; any other is drawn
   * upright and turned as a whole about its centre. Which kind a look is gets
   * found by drawing it at two facings the first time it is asked for, and
   * remembered — so a look added later cannot forget to turn. */
  const SELF_FACING = new Map();
  function marker(family, variant, c) {
    const fam = MARKERS[family] || MARKERS.sense;
    const name = fam[variant] ? variant : (fam[MARKER_DEFAULT[family]] ? MARKER_DEFAULT[family] : Object.keys(fam)[0]);
    const fn = fam[name];
    if (!fn) return MARKERS.sense.disc(c);
    const facing = (((Number(c.facing) || 0) % 360) + 360) % 360;
    if (c.device?.startsWith('device.')) c = { ...c, device: c.device.slice(7) };
    if (family === 'fan' && name === 'caged' && c.device === 'hood') return wallHood(c, facing);
    const stock = DEVICE_FACES[family + '.' + name];
    const device = c.device;
    if (stock && Object.prototype.hasOwnProperty.call(stock, device)) {
      const nodes = deviceFace(c, stock[device]);
      if (facing) nodes[0].attrs.transform = `rotate(${facing} ${c.cx} ${c.cy}) ` + nodes[0].attrs.transform;
      return nodes;
    }
    if (!facing) return finishMarker(family, c, fn(c));
    const key = (MARKERS[family] ? family : 'sense') + ':' + name;
    if (!SELF_FACING.has(key)) {
      const at = (deg) => JSON.stringify(fn(Object.assign({}, c, { facing: deg })));
      SELF_FACING.set(key, at(0) !== at(90));
    }
    if (SELF_FACING.get(key)) return finishMarker(family, c, fn(c));
    return [{
      tag: 'g',
      attrs: { transform: `rotate(${facing} ${c.cx} ${c.cy})` },
      children: finishMarker(family, c, fn(Object.assign({}, c, { facing: 0 }))),
    }];
  }

  /* ------------------------------------------------------------------ icons */

  /* Each returns nodes drawn inside a box centred on (0,0) roughly 16px across.
   * `col` is applied to BOTH fill and stroke by the caller — see the module
   * header on why that matters. */
  const ICONS = {
    power: () => [
      { tag: 'path', attrs: { d: 'M -4.2 -2.6 A 5.4 5.4 0 1 0 4.2 -2.6', fill: 'none', 'stroke-width': 1.7, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: 0, y1: -6.2, x2: 0, y2: -0.6, 'stroke-width': 1.7, 'stroke-linecap': 'round' } },
    ],
    bulb: () => [
      { tag: 'path', attrs: { d: 'M-2.3 3.6C-2.6 1.1 -5 1 -5 -2.1A5 5 0 0 1 5 -2.1C5 1 2.6 1.1 2.3 3.6ZM-1.6 6.6H1.6', fill: 'none', 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } },
      { tag: 'path', attrs: { d: 'M-1.7 -2.2L0 -0.5L1.7 -2.2M0 -0.5V3.5', fill: 'none', 'stroke-width': 1.4, 'stroke-linecap': 'round' } },
    ],
    fan_light: () => [
      { tag: 'path', attrs: { d: 'M-1.2 -1.8C-4.2 -5.6 -2.6 -8.2 1.3 -7.6C3.6 -7.2 1.7 -5.2 0.7 -2.1Z M2.2 -0.1C6.9 -0.8 8.4 1.8 5.9 4.9C4.4 6.7 3.7 4.1 1.5 1.7Z M-1 1.9C-2.7 6.4 -5.8 6.4 -7.2 2.7C-8 0.5 -5.4 1.1 -2.2 0.4Z', 'stroke-width': 0 } },
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 2.4, fill: 'none', 'stroke-width': 1.6 } },
    ],
    string: () => [
      { tag: 'path', attrs: { d: 'M-7 -4.6Q0 1 7 -4.6M-5.4 -3.5V0M0 -1.8V2.5M5.4 -3.5V0', fill: 'none', 'stroke-width': 1.6, 'stroke-linecap': 'round' } },
      { tag: 'path', attrs: { d: 'M-7.5 1a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0 M-2.1 3.5a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0 M3.3 1a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0', 'stroke-width': 0 } },
    ],
    step_light: () => [
      { tag: 'path', attrs: { d: 'M-6 5H-2V1H2V-3H6', fill: 'none', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: -3.6, cy: -3.7, r: 2.3, 'stroke-width': 0 } },
    ],
    flood: () => [
      { tag: 'path', attrs: { d: 'M-3.4 -6.2H3.4L5.6 -1.4H-5.6Z', 'stroke-width': 1.2, 'stroke-linejoin': 'round' } },
      { tag: 'path', attrs: { d: 'M-3.7 1.7L-6 5M0 1.7V6.8M3.7 1.7L6 5', 'stroke-width': 1.9, 'stroke-linecap': 'round' } },
    ],
    pool_light: () => [
      { tag: 'circle', attrs: { cx: 0, cy: -4, r: 3, 'stroke-width': 0 } },
      { tag: 'path', attrs: { d: 'M-6.5 1.7Q-4.9 3.7 -3.3 1.7T0 1.7T3.3 1.7T6.5 1.7 M-5.2 5.1Q-3.9 7.1 -2.6 5.1T0 5.1T2.6 5.1T5.2 5.1', fill: 'none', 'stroke-width': 1.7, 'stroke-linecap': 'round' } },
    ],
    emergency: () => [
      { tag: 'path', attrs: { d: 'M-5.6 5.5H5.6M-4.2 5.5L-3.7 0.8A3.7 3.7 0 0 1 3.7 0.8L4.2 5.5M0 -5.6V-7.5M-5 -3.2L-6.5 -4.7M5 -3.2L6.5 -4.7M0 0V2.5', fill: 'none', 'stroke-width': 1.8, 'stroke-linecap': 'round' } },
    ],
    snowflake: () => {
      const n = [];
      for (let i = 0; i < 3; i++) {
        const a = (i * 60) * Math.PI / 180;
        const dx = Math.cos(a) * 5.6, dy = Math.sin(a) * 5.6;
        n.push({ tag: 'line', attrs: { x1: -dx, y1: -dy, x2: dx, y2: dy, 'stroke-width': 1.3, 'stroke-linecap': 'round' } });
      }
      return n;
    },
    flame: () => [
      { tag: 'path', attrs: { d: 'M 0 5.4 C -3.6 3.4 -3.2 -0.6 -0.7 -2.2 C -1.1 -4 0 -5.4 1.4 -6 C 0.7 -3.8 2.2 -3.2 2.8 -1.4 C 3.6 1 2.2 4 0 5.4 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
    ],
    screen: () => [
      { tag: 'rect', attrs: { x: -6, y: -4.6, width: 12, height: 8.4, rx: 1.2, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: -3, y1: 6.2, x2: 3, y2: 6.2, 'stroke-width': 1.4, 'stroke-linecap': 'round' } },
    ],
    speaker: () => [
      { tag: 'path', attrs: { d: 'M -4.4 -2.2 L -1.6 -2.2 L 1.6 -5.4 L 1.6 5.4 L -1.6 2.2 L -4.4 2.2 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
      { tag: 'path', attrs: { d: 'M 3.6 -2.6 A 3.6 3.6 0 0 1 3.6 2.6', fill: 'none', 'stroke-width': 1.2 } },
    ],
    gamepad: () => [
      { tag: 'rect', attrs: { x: -6.4, y: -3.4, width: 12.8, height: 6.8, rx: 3.4, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: -3.8, y1: 0, x2: -1.4, y2: 0, 'stroke-width': 1.2 } },
      { tag: 'line', attrs: { x1: -2.6, y1: -1.2, x2: -2.6, y2: 1.2, 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 3, cy: 0, r: 1.1, 'stroke-width': 0 } },
    ],
    motion: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 1.9, 'stroke-width': 0 } },
      { tag: 'path', attrs: { d: 'M -3.6 -3.6 A 5.1 5.1 0 0 1 3.6 -3.6', fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'path', attrs: { d: 'M -5.6 -5.6 A 7.9 7.9 0 0 1 5.6 -5.6', fill: 'none', 'stroke-width': 1.1, opacity: 0.7 } },
    ],
    contact: () => [
      { tag: 'rect', attrs: { x: -5.6, y: -4.2, width: 5, height: 8.4, rx: 1, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'rect', attrs: { x: 0.6, y: -4.2, width: 5, height: 8.4, rx: 1, fill: 'none', 'stroke-width': 1.3 } },
    ],
    camera: () => [
      { tag: 'path', attrs: { d: 'M -5.6 -3 L 1.2 -3 L 1.2 3 L -5.6 3 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
      { tag: 'path', attrs: { d: 'M 1.2 -1 L 5.6 -3.4 L 5.6 3.4 L 1.2 1 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
    ],
    droplet: () => [
      { tag: 'path', attrs: { d: 'M 0 -5.8 C 3.2 -1.8 4.4 0.4 4.4 2.2 A 4.4 4.4 0 0 1 -4.4 2.2 C -4.4 0.4 -3.2 -1.8 0 -5.8 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
    ],
    solar: () => [
      { tag: 'path', attrs: { d: 'M -6 4 L -3.6 -4 L 3.6 -4 L 6 4 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
      { tag: 'line', attrs: { x1: -4.8, y1: 0, x2: 4.8, y2: 0, 'stroke-width': 1 } },
      { tag: 'line', attrs: { x1: 0, y1: -4, x2: 0, y2: 4, 'stroke-width': 1 } },
    ],
    washer: () => [
      { tag: 'rect', attrs: { x: -5.4, y: -5.4, width: 10.8, height: 10.8, rx: 1.6, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'circle', attrs: { cx: 0, cy: 0.8, r: 3.2, fill: 'none', 'stroke-width': 1.2 } },
    ],
    lock: () => [
      { tag: 'rect', attrs: { x: -4.4, y: -1, width: 8.8, height: 6.4, rx: 1.4, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'path', attrs: { d: 'M -2.4 -1 L -2.4 -3.4 A 2.4 2.4 0 0 1 2.4 -3.4 L 2.4 -1', fill: 'none', 'stroke-width': 1.3 } },
    ],
    valve: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 4, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: -6, y1: 0, x2: 6, y2: 0, 'stroke-width': 1.4 } },
    ],
    thermostat: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 5.2, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: 0, y1: 0, x2: 0, y2: -3.4, 'stroke-width': 1.5, 'stroke-linecap': 'round' } },
    ],
    curtain: () => [
      { tag: 'line', attrs: { x1: -6, y1: -4.6, x2: 6, y2: -4.6, 'stroke-width': 1.4 } },
      { tag: 'path', attrs: { d: 'M -4 -4.6 C -4 0 -5.2 3 -4.4 5.4', fill: 'none', 'stroke-width': 1.2 } },
      { tag: 'path', attrs: { d: 'M 4 -4.6 C 4 0 5.2 3 4.4 5.4', fill: 'none', 'stroke-width': 1.2 } },
    ],
    energy: () => [
      { tag: 'path', attrs: { d: 'M 1.4 -6 L -3.6 0.6 L 0 0.6 L -1.4 6 L 3.6 -0.6 L 0 -0.6 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
    ],
    router: () => [
      { tag: 'rect', attrs: { x: -6, y: 0.6, width: 12, height: 4.4, rx: 1.4, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: -2.6, y1: 0.6, x2: -4.4, y2: -4.4, 'stroke-width': 1.2 } },
      { tag: 'line', attrs: { x1: 2.6, y1: 0.6, x2: 4.4, y2: -4.4, 'stroke-width': 1.2 } },
    ],
    bell: () => [
      { tag: 'path', attrs: { d: 'M -4 2.6 C -4 -1 -3.4 -4.6 0 -4.6 C 3.4 -4.6 4 -1 4 2.6 Z', fill: 'none', 'stroke-width': 1.3, 'stroke-linejoin': 'round' } },
      { tag: 'line', attrs: { x1: -5.2, y1: 2.6, x2: 5.2, y2: 2.6, 'stroke-width': 1.3 } },
      { tag: 'circle', attrs: { cx: 0, cy: 4.8, r: 1.1, 'stroke-width': 0 } },
    ],
    vacuum: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 5.4, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: -5.4, y1: -2, x2: 5.4, y2: -2, 'stroke-width': 1.2 } },
    ],
    plug: () => [
      { tag: 'path', attrs: { d: 'M -3 -5.4 L -3 -1.6 A 3 3 0 0 0 3 -1.6 L 3 -5.4', fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: 0, y1: 1.4, x2: 0, y2: 5.4, 'stroke-width': 1.4, 'stroke-linecap': 'round' } },
    ],
    fanBlades: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 1.6, 'stroke-width': 0 } },
    ],
    moon: () => [
      { tag: 'path', attrs: { d: 'M2 -7A7 7 0 1 0 7 3A7 7 0 0 1 2 -7Z', fill: 'none', 'stroke-linejoin': 'round', 'stroke-width': 1.5 } },
    ],
    sun: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 3.6, fill: 'none', 'stroke-width': 1.5 } },
      { tag: 'path', attrs: { d: 'M0 -6V-8M0 6V8M-6 0H-8M6 0H8M4.2 4.2L5.6 5.6M-4.2 -4.2L-5.6 -5.6M4.2 -4.2L5.6 -5.6M-4.2 4.2L-5.6 5.6', 'stroke-linecap': 'round', 'stroke-width': 1.4 } },
    ],
    cloud: () => [
      { tag: 'path', attrs: { d: 'M-4 5A3.5 3.5 0 0 1 -4.6 -2A5 5 0 0 1 5 -1A3 3 0 0 1 5 5Z', fill: 'none', 'stroke-width': 1.5 } },
    ],
    dot: () => [{ tag: 'circle', attrs: { cx: 0, cy: 0, r: 2.4, 'stroke-width': 0 } }],

    /* The logic layer — automations, scenes, helpers. Nothing here is a thing
     * you can point at in a room, so each one has to read as its VERB: a rule
     * that runs, a mood you choose, a value you set. */
    robot: () => [
      { tag: 'rect', attrs: { x: -4.4, y: -3.2, width: 8.8, height: 7, rx: 2, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: 0, y1: -5.8, x2: 0, y2: -3.2, 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: -1.7, cy: -0.6, r: 0.95, 'stroke-width': 0 } },
      { tag: 'circle', attrs: { cx: 1.7, cy: -0.6, r: 0.95, 'stroke-width': 0 } },
      { tag: 'line', attrs: { x1: -1.8, y1: 2, x2: 1.8, y2: 2, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
    ],
    sparkle: () => [
      { tag: 'path', attrs: { d: 'M 0 -6 L 1.5 -1.6 L 5.9 0 L 1.5 1.6 L 0 6 L -1.5 1.6 L -5.9 0 L -1.5 -1.6 Z', 'stroke-width': 1, 'stroke-linejoin': 'round' } },
    ],
    play: () => [
      { tag: 'path', attrs: { d: 'M -2.6 -4.6 L 4.6 0 L -2.6 4.6 Z', 'stroke-width': 1.1, 'stroke-linejoin': 'round' } },
    ],
    toggle: () => [
      { tag: 'rect', attrs: { x: -5.6, y: -3, width: 11.2, height: 6, rx: 3, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'circle', attrs: { cx: 2.5, cy: 0, r: 1.8, 'stroke-width': 0 } },
    ],
    press: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 5.2, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 2.2, 'stroke-width': 0 } },
    ],
    /* Three tracks with their handles at different stops — a set of values, not
     * one. A single slider reads as a dimmer, which is a different thing. */
    slider: () => {
      const n = [];
      const at = [-1.6, 2.2, -2.8];
      for (let i = 0; i < 3; i++) {
        const y = -3.4 + i * 3.4;
        n.push({ tag: 'line', attrs: { x1: -5.4, y1: y, x2: 5.4, y2: y, 'stroke-width': 1.1, 'stroke-linecap': 'round' } });
        n.push({ tag: 'circle', attrs: { cx: at[i], cy: y, r: 1.5, 'stroke-width': 0 } });
      }
      return n;
    },
    list: () => {
      const n = [];
      for (let i = 0; i < 3; i++) {
        const y = -3.4 + i * 3.4;
        n.push({ tag: 'circle', attrs: { cx: -4.2, cy: y, r: 1, 'stroke-width': 0 } });
        n.push({ tag: 'line', attrs: { x1: -1.8, y1: y, x2: 5.2, y2: y, 'stroke-width': 1.2, 'stroke-linecap': 'round' } });
      }
      return n;
    },
    timer: () => [
      { tag: 'circle', attrs: { cx: 0, cy: 0.8, r: 5, fill: 'none', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: 0, y1: 0.8, x2: 0, y2: -2.4, 'stroke-width': 1.3, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: 0, y1: 0.8, x2: 2.6, y2: 0.8, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: -2, y1: -5.6, x2: 2, y2: -5.6, 'stroke-width': 1.3, 'stroke-linecap': 'round' } },
    ],
    counter: () => [
      { tag: 'line', attrs: { x1: -1.9, y1: -5, x2: -3.1, y2: 5, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: 3.1, y1: -5, x2: 1.9, y2: 5, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: -5, y1: -1.9, x2: 5, y2: -1.9, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
      { tag: 'line', attrs: { x1: -5, y1: 1.9, x2: 5, y2: 1.9, 'stroke-width': 1.2, 'stroke-linecap': 'round' } },
    ],
  };

  function icon(name, cx, cy, col, scale) {
    const maker = ICONS[name] || ICONS.dot;
    const s = num(scale, 1);
    return maker().map((n) => ({
      tag: n.tag,
      attrs: Object.assign({}, n.attrs, {
        // Both fill and stroke: a drawn icon recoloured on only one of them
        // half-changes and reads as a rendering bug.
        fill: n.attrs.fill === 'none' ? 'none' : col,
        stroke: col,
        transform: `translate(${cx} ${cy})${s !== 1 ? ` scale(${s})` : ''}`,
      }),
    }));
  }

  /* Neutral highlights sit over the chosen scheme. One set of gradients
   * serves the whole plan, without a filter surface per object. Standalone
   * palette thumbnails and the low tier use the underlying drawing alone. */
  function reliefDefs() {
    const gradient = (id, radial, attrs, stops) => ({
      tag: radial ? 'radialGradient' : 'linearGradient', attrs: { id, ...attrs },
      children: stops.map(([offset, colour, opacity]) => ({ tag: 'stop',
        attrs: { offset, 'stop-color': colour, 'stop-opacity': opacity } })),
    });
    const bright = '#fffaf0', dark = '#191628';
    return [
      gradient('fpsLens', true, { cx: '40%', cy: '33%', r: '68%' },
        [[0, '#ffffff', 0.62], [0.42, '#ffffff', 0.08], [0.77, dark, 0.05], [0.94, dark, 0.23], [1, '#ffffff', 0.65]]),
      gradient('fpsBowl', true, { cx: '54%', cy: '61%', r: '66%' },
        [[0, '#ecfaff', 0.26], [0.43, '#a6d5e6', 0.14], [0.72, '#45778e', 0.18], [0.93, '#244258', 0.35], [1, '#24364c', 0.43]]),
      gradient('fpsWater', false, { x2: '35%', y2: '100%' },
        [[0, '#075e85', 0.59], [0.37, '#16aec4', 0.55], [0.49, '#80ede8', 0.47],
          [0.53, '#35c5d3', 0.41], [0.82, '#218cb6', 0.56], [1, '#15577a', 0.7]]),
      gradient('fpsChrome', false, { x2: '100%', y2: '20%' },
        [[0, '#425667', 1], [0.25, '#c3d8df', 1], [0.4, '#ffffff', 1], [0.52, '#91a8b9', 1], [0.72, '#586d7e', 1], [1, '#e8f2f6', 1]]),
      gradient('fpsCushion', true, { cx: '45%', cy: '39%', r: '66%' },
        [[0, bright, 0.32], [0.56, bright, 0.08], [0.86, dark, 0.1], [1, dark, 0.31]]),
      gradient('fpsFold', false, { x2: '0%', y2: '100%' },
        [[0, bright, 0.44], [0.24, bright, 0.16], [0.8, dark, 0.05], [1, dark, 0.3]]),
      gradient('fpsSurface', false, { x2: '55%', y2: '100%' },
        [[0, bright, 0.26], [0.52, bright, 0.03], [1, dark, 0.16]]),
      gradient('fpsCrown', true, { cx: '35%', cy: '29%', r: '69%' },
        [[0, '#f1ff98', 0.48], [0.45, '#d6ed62', 0.04], [0.79, '#062916', 0.33], [1, '#061e15', 0.7]]),
    ];
  }

  const RAISED = new Set(['bed', 'bunk', 'sofa', 'sectional', 'armchair', 'recliner',
    'lift', 'appliance', 'screen', 'safe', 'filing_cabinet', 'workbench', 'pooja', 'crib',
    'dressing_table', 'changing_table', 'ottoman', 'laundry_basket', 'ironing_board',
    'table_dining', 'table_round', 'coffee_table', 'side_table', 'desk', 'nightstand',
    'wardrobe', 'bookshelf', 'counter', 'island', 'tv_unit', 'console_table',
    'oven', 'microwave', 'kitchen_trolley', 'wine_rack', 'bar_counter', 'bench', 'piano', 'chair',
    'bathtub', 'basin', 'wc', 'bidet', 'fridge', 'washer', 'car', 'deck_chair', 'shed']);

  function furniture(name, c) {
    const fn = FURNITURE[name] || FURNITURE.rect;
    const nodes = fn(c);
    if (!c.relief || !RAISED.has(name) || c.fill === 'transparent' || c.fill === 'none') return nodes;
    const body = nodes[0];
    if (!body || body.attrs.fill !== c.fill || body.attrs.transform || !['rect', 'circle', 'ellipse', 'path'].includes(body.tag)) return nodes;

    const overlay = (fill, extra) => ({ tag: body.tag, attrs: { ...body.attrs, fill, stroke: 'none', ...extra } });
    const d = Math.min(c.P.S(0.14), c.W / 10, c.H / 10);
    /* Counter-rotate the cast offset so the ambient shadow always falls
     * towards the bottom right, including on a turned sofa. */
    const a = -num(c.p.rot, 0) * Math.PI / 180;
    const dx = d * (0.65 * Math.cos(a) - Math.sin(a)), dy = d * (Math.cos(a) + 0.65 * Math.sin(a));
    nodes.unshift({ ...overlay('#181521', { transform: `translate(${dx} ${dy})`, opacity: 0.19,
      stroke: '#181521', 'stroke-width': d, 'stroke-linejoin': 'round' }), shadow: true });
    const padded = name === 'armchair' || name === 'sofa';
    nodes.splice(2, 0, overlay(padded ? 'url(#fpsCushion)' : 'url(#fpsSurface)'));
    if (padded && (!c.p.variant || c.p.variant === 'straight' || c.p.variant === 'chesterfield')) {
      const seats = name === 'armchair' ? 1 : sofaSeats(c);
      const arm = name === 'armchair' ? c.W * 0.18 : c.p.variant === 'chesterfield'
        ? Math.min(c.W * 0.17, c.P.S(0.85)) : Math.min(c.W * 0.14, c.P.S(0.7));
      const w = (c.W - 2 * arm) / seats;
      const back = name === 'armchair' ? c.H * 0.3 : Math.min(c.H * 0.3, c.P.S(0.7));
      for (let i = 0; i < seats; i++) {
        const x = c.X + arm + i * w;
        nodes.splice(3, 0, { tag: 'rect', attrs: { x, y: c.Y + back, width: w,
          height: c.H - back, rx: 4, fill: 'url(#fpsCushion)' } });
        nodes.push({ tag: 'rect', attrs: { x, y: c.Y, width: w, height: back * 1.28,
          rx: 3, fill: 'url(#fpsFold)', stroke: c.line, 'stroke-width': 0.7 } });
      }
    }
    return nodes;
  }

  /* Furniture has no family/variant registry the way MARKERS does — one
   * library shape is one drawing function that branches on `c.p.variant`
   * itself (see `plant`/`tree` above). This is just the list of names each
   * one recognises, so the editor's picker can offer them without a second
   * copy of the list living in the UI layer. */
  const FURNITURE_VARIANTS = {
    chair: ['dining', 'office', 'stool'],
    sofa: ['straight', 'bench_seat', 'chesterfield', 'armless', 'daybed', 'curved'],
    sectional: ['l_left', 'l_right', 'u_shaped', 'chaise', 'modular'],
    recliner: ['single', 'two_seat', 'three_seat', 'console_two', 'console_three'],
    car: ['sedan', 'suv', 'pickup'],
    pool: ['rectangular', 'oval', 'kidney'],
    grill: ['cart', 'kamado'],
    bike: ['city', 'road', 'cargo'],
    scooter: ['classic', 'maxi', 'vintage'],
    motorcycle: ['standard', 'sport', 'cruiser'],
    plant: ['potted', 'bush', 'succulent', 'fern', 'flowering', 'monstera', 'aloe', 'snake_plant', 'ornamental_grass', 'cactus', 'hedge', 'flower_bed', 'lotus', 'bonsai'],
    tree: ['deciduous', 'pine', 'palm', 'flowering', 'broadleaf', 'spreading', 'weeping', 'columnar', 'fruit', 'coconut', 'fan_palm', 'banana', 'bamboo', 'bare'],
    stairs: ['straight', 'l_shaped', 'u_switchback', 'winder', 'spiral'],
    lift: ['traction', 'vacuum', 'platform', 'dumbwaiter'],
    screen: ['flat', 'curved', 'crt', 'projector'],
    tv_unit: ['console', 'cabinet', 'open_shelf', 'floating'],
    water: ['rect', 'cylindrical', 'sump'],
    bathtub: ['alcove', 'corner', 'freestanding', 'jacuzzi', 'shower_bath'],
    wc: ['close_coupled', 'wall_hung', 'back_to_wall', 'squat'],
    basin: ['counter_top', 'under_counter', 'pedestal', 'wall_hung'],
    shower: ['square', 'quadrant', 'walk_in', 'wet_room'],
    /* How the panel is CUT. `plain` is glass; the rest are the CNC-cut jaali
     * patterns a roof light is usually specified with here. */
    glazing: ['plain', 'grid', 'diagonal', 'chevron', 'hexagon', 'arabesque', 'floral', 'starburst'],
  };
  function furnitureVariantsOf(shape) {
    return FURNITURE_VARIANTS[shape] || [];
  }

  /* The footprint a look actually has, in feet, where it differs enough from
   * the type's own default that keeping the old one draws a lie: a CRT is not
   * five inches deep, a projection screen is not four and a half feet wide, and
   * an L-shaped flight does not fit a 3.5 x 10 stairwell — that box is the
   * shape of a straight run and nothing else.
   *
   * The editor applies one only when the item is still at its type's default
   * size, so choosing a look never silently undoes a size somebody set. */
  const FURNITURE_VARIANT_SIZES = {
    plant: {
      potted: [1.5, 1.5], bush: [3, 3], succulent: [1, 1], fern: [2.5, 2.5],
      flowering: [2, 2], monstera: [3, 3], aloe: [2, 2], snake_plant: [1.5, 1.5],
      ornamental_grass: [3, 3], cactus: [2, 2], hedge: [6, 2], flower_bed: [6, 3],
      lotus: [3, 3], bonsai: [2, 1.5],
    },
    tree: {
      deciduous: [6, 6], pine: [6, 6], palm: [8, 8], flowering: [8, 8],
      broadleaf: [12, 12], spreading: [18, 14], weeping: [12, 12], columnar: [4, 4],
      fruit: [8, 8], coconut: [12, 12], fan_palm: [8, 8], banana: [8, 8],
      bamboo: [6, 6], bare: [10, 10],
    },
    screen: { flat: [4.5, 0.4], curved: [5, 0.8], crt: [3.2, 2], projector: [8, 0.6] },
    /* Seating, where the look IS the footprint. A three-seat recliner suite is
     * eight feet of wall and a single chair is three and a half; an L-shaped
     * sectional is six and a half feet deep where the straight run it shares a
     * type with is three. Choosing the look and then having to type the size in
     * is how a plan ends up with a corner sofa drawn as a bench. */
    sofa: {
      straight: [6.5, 3], bench_seat: [6.5, 3], chesterfield: [7, 3.2],
      armless: [5.5, 2.8], daybed: [6.5, 2.8], curved: [7.2, 3.4],
    },
    sectional: {
      l_left: [9, 6.5], l_right: [9, 6.5], u_shaped: [9.5, 8],
      chaise: [8.5, 5.5], modular: [9, 3.4],
    },
    recliner: {
      single: [3.4, 3.4], two_seat: [5.8, 3.4], three_seat: [8.2, 3.4],
      console_two: [6.9, 3.4], console_three: [10, 3.4],
    },
    stairs: {
      straight: [3.5, 10], l_shaped: [7.5, 7.5], u_switchback: [8, 10],
      winder: [7, 7], spiral: [6, 6],
    },
    lift: { traction: [3.5, 4.5], vacuum: [4, 4], platform: [4, 5], dumbwaiter: [2, 2] },
    water: { rect: [4.25, 8.5], cylindrical: [5, 5], sump: [8, 6] },
    /* Sanitaryware is sold in a handful of stock sizes and a plan that draws
     * them all at one size is wrong about the thing that matters most in a
     * bathroom, which is whether it FITS. A corner tub is square, a
     * freestanding one needs its clearance, and a squat pan is a fraction of a
     * close-coupled WC's footprint. */
    bathtub: {
      alcove: [5.5, 2.6], corner: [4.5, 4.5], freestanding: [5.6, 2.9],
      jacuzzi: [6, 3.3], shower_bath: [5.5, 2.8],
    },
    wc: {
      close_coupled: [1.4, 2.5], wall_hung: [1.3, 1.9],
      back_to_wall: [1.4, 2.2], squat: [1.9, 2.6],
    },
    basin: {
      counter_top: [2.5, 1.7], under_counter: [2.5, 1.7],
      pedestal: [1.9, 1.6], wall_hung: [1.8, 1.4],
    },
    shower: {
      square: [3, 3], quadrant: [3, 3], walk_in: [4.5, 3], wet_room: [4, 4],
    },
  };
  function furnitureVariantSize(shape, variant) {
    const m = FURNITURE_VARIANT_SIZES[shape];
    return (m && m[variant]) || null;
  }

  /* ------------------------------------------------------- colour schemes */

  /* A plan drawn entirely in the theme's furniture grey says where everything
   * is and nothing about what any of it is made of. A SCHEME paints one object
   * — a matte-black fan, a teak sideboard, a chrome tap — without touching the
   * theme, which is the plan's own chrome and has to stay consistent.
   *
   * Four colours, and each one answers a different question:
   *
   *   fill    the body: the disc of a marker, the whole footprint of furniture
   *   line    its outline and trim, and the colour every detail drawn AT
   *           reduced opacity inherits (cushions, arms, shelf edges)
   *   glyph   the detail strokes drawn INSIDE a marker, at rest
   *   accent  what it turns when it is live — a BLDC fan's LED ring, the warm
   *           disc of an integrated downlight, an appliance's status light
   *
   * `accent` is not decoration. `plan-scene.js` paints a running marker's rim
   * with it, so a scheme whose accent equalled its line would make ON and OFF
   * the same picture — which is the one thing this plan may never do. The
   * suite pins that for every scheme, default and custom alike.
   *
   * Two rules keep the whole feature honest:
   *
   *   1. A LIT FIXTURE IS NOT PAINTED. Light beats paint: a lamp that is on
   *      still draws in the colour it is emitting, whatever its body is made
   *      of. Same for an unavailable entity, which keeps the dead-entity
   *      styling it needs to read as dead.
   *   2. DEFAULTS LIVE IN THE APP, CUSTOM SCHEMES LIVE IN THE DOCUMENT. These
   *      travel with the renderer, so they reach the editor, the exported SVG
   *      and the generated card identically and are never written into
   *      anyone's project. A scheme somebody makes themselves lives on the
   *      project (`project.schemes`) and travels in the export instead — see
   *      `resolveScheme` below for which of the two wins.
   *
   * The values are read off real fittings and real furniture rather than
   * invented: the greys are the two finishes a BLDC fan is actually sold in,
   * the metals are the tap/handle finishes a bathroom is specified in, and the
   * woods are the ones a carpenter here would name. */
  const SCHEMES = {
    leaf_green: { label: 'Leaf green', group: 'Garden', fill: '#62964d', line: '#2d5637', glyph: '#426b3b', accent: '#e88baf' },
    evergreen: { label: 'Evergreen', group: 'Garden', fill: '#356c51', line: '#203f33', glyph: '#77a277', accent: '#f5cf61' },
    silver_sage: { label: 'Silver sage', group: 'Garden', fill: '#9aaf91', line: '#50684e', glyph: '#748c6c', accent: '#be91ce' },
    autumn_canopy: { label: 'Autumn canopy', group: 'Garden', fill: '#c49743', line: '#795334', glyph: '#e0b862', accent: '#b7523f' },
    /* Additional material palettes are shared by every fixture and furnishing.
     * They remain independent of shape variants and project-owned colours. */
    satin_brass: { label: 'Satin brass', group: 'Finish', fill: '#c3a46a', line: '#857048', glyph: '#a08657', accent: '#efc782' },
    champagne_gold: { label: 'Champagne gold', group: 'Finish', fill: '#d9c398', line: '#948567', glyph: '#b2a07d', accent: '#efc782' },
    rose_gold: { label: 'Rose gold', group: 'Finish', fill: '#c79787', line: '#87675c', glyph: '#a37c6f', accent: '#efc782' },
    gunmetal: { label: 'Gunmetal', group: 'Finish', fill: '#575d63', line: '#3b3f43', glyph: '#474c51', accent: '#efc782' },
    aged_pewter: { label: 'Aged pewter', group: 'Finish', fill: '#92958f', line: '#636561', glyph: '#787a75', accent: '#efc782' },
    blackened_steel: { label: 'Blackened steel', group: 'Finish', fill: '#343b40', line: '#23282c', glyph: '#2b3034', accent: '#efc782' },
    aluminium: { label: 'Satin aluminium', group: 'Finish', fill: '#bfc4c6', line: '#828587', glyph: '#9da1a2', accent: '#efc782' },
    weathered_copper: { label: 'Weathered copper', group: 'Finish', fill: '#739187', line: '#4e635c', glyph: '#5e776f', accent: '#efc782' },
    dark_bronze: { label: 'Dark bronze', group: 'Finish', fill: '#574d3e', line: '#3b342a', glyph: '#473f33', accent: '#efc782' },
    enamel_cream: { label: 'Cream enamel', group: 'Finish', fill: '#e5d9bd', line: '#9c9481', glyph: '#bcb29b', accent: '#efc782' },
    ash: { label: 'Ash', group: 'Wood', fill: '#d3c2a1', line: '#8f846d', glyph: '#ad9f84', accent: '#f5d8a6' },
    maple: { label: 'Maple', group: 'Wood', fill: '#dec49c', line: '#97856a', glyph: '#b6a180', accent: '#f5d8a6' },
    birch: { label: 'Birch', group: 'Wood', fill: '#e2cbae', line: '#9a8a76', glyph: '#b9a68f', accent: '#f5d8a6' },
    cherry: { label: 'Cherry', group: 'Wood', fill: '#aa7050', line: '#744c36', glyph: '#8b5c42', accent: '#f5d8a6' },
    mahogany: { label: 'Mahogany', group: 'Wood', fill: '#864d3a', line: '#5b3427', glyph: '#6e3f30', accent: '#f5d8a6' },
    smoked_oak: { label: 'Smoked oak', group: 'Wood', fill: '#8c7761', line: '#5f5142', glyph: '#736250', accent: '#f5d8a6' },
    bamboo: { label: 'Bamboo', group: 'Wood', fill: '#c9ad79', line: '#897652', glyph: '#a58e63', accent: '#f5d8a6' },
    reclaimed_pine: { label: 'Reclaimed pine', group: 'Wood', fill: '#b49871', line: '#7a674d', glyph: '#947d5d', accent: '#f5d8a6' },
    ivory_boucle: { label: 'Ivory bouclé', group: 'Upholstery', fill: '#e4dfd3', line: '#9b988f', glyph: '#bbb7ad', accent: '#e3cda1' },
    oatmeal_fabric: { label: 'Oatmeal fabric', group: 'Upholstery', fill: '#c5baa7', line: '#867e72', glyph: '#a29989', accent: '#e3cda1' },
    forest_velvet: { label: 'Forest velvet', group: 'Upholstery', fill: '#365c4b', line: '#253f33', glyph: '#2c4b3e', accent: '#e3cda1' },
    teal_velvet: { label: 'Teal velvet', group: 'Upholstery', fill: '#386c71', line: '#26494d', glyph: '#2e595d', accent: '#e3cda1' },
    mustard_fabric: { label: 'Mustard fabric', group: 'Upholstery', fill: '#ba9348', line: '#7e6431', glyph: '#99793b', accent: '#e3cda1' },
    blush_fabric: { label: 'Blush fabric', group: 'Upholstery', fill: '#c89e94', line: '#886b65', glyph: '#a48279', accent: '#e3cda1' },
    terracotta_linen: { label: 'Terracotta linen', group: 'Upholstery', fill: '#b57b62', line: '#7b5443', glyph: '#946550', accent: '#e3cda1' },
    burgundy_velvet: { label: 'Burgundy velvet', group: 'Upholstery', fill: '#6b3847', line: '#492630', glyph: '#582e3a', accent: '#e3cda1' },
    cognac_leather: { label: 'Cognac leather', group: 'Upholstery', fill: '#995e38', line: '#684026', glyph: '#7d4d2e', accent: '#e3cda1' },
    espresso_leather: { label: 'Espresso leather', group: 'Upholstery', fill: '#514036', line: '#372c25', glyph: '#42342c', accent: '#e3cda1' },
    calacatta: { label: 'Calacatta marble', group: 'Stone', fill: '#e9e1cf', line: '#9e998d', glyph: '#bfb9aa', accent: '#8ec8dc' },
    travertine: { label: 'Travertine', group: 'Stone', fill: '#d5c0a0', line: '#91836d', glyph: '#af9d83', accent: '#8ec8dc' },
    limestone: { label: 'Limestone', group: 'Stone', fill: '#ccc5b4', line: '#8b867a', glyph: '#a7a294', accent: '#8ec8dc' },
    slate: { label: 'Slate', group: 'Stone', fill: '#657071', line: '#454c4d', glyph: '#535c5d', accent: '#8ec8dc' },
    soapstone: { label: 'Soapstone', group: 'Stone', fill: '#465958', line: '#303d3c', glyph: '#394948', accent: '#8ec8dc' },
    terrazzo_cream: { label: 'Cream terrazzo', group: 'Stone', fill: '#dcd4c3', line: '#969085', glyph: '#b4aea0', accent: '#8ec8dc' },
    quartz_white: { label: 'White quartz', group: 'Stone', fill: '#e8e9e5', line: '#9e9e9c', glyph: '#bebfbc', accent: '#8ec8dc' },
    concrete_grey: { label: 'Concrete grey', group: 'Stone', fill: '#a5a7a1', line: '#70726d', glyph: '#878984', accent: '#8ec8dc' },
    sage_paint: { label: 'Sage paint', group: 'Paint', fill: '#a3ae99', line: '#6f7668', glyph: '#868f7d', accent: '#e3cda1' },
    olive_paint: { label: 'Olive paint', group: 'Paint', fill: '#82866a', line: '#585b48', glyph: '#6b6e57', accent: '#e3cda1' },
    navy_paint: { label: 'Navy paint', group: 'Paint', fill: '#3e5264', line: '#2a3844', glyph: '#334352', accent: '#e3cda1' },
    petrol_paint: { label: 'Petrol blue paint', group: 'Paint', fill: '#3b686c', line: '#284749', glyph: '#305559', accent: '#e3cda1' },
    clay_paint: { label: 'Clay paint', group: 'Paint', fill: '#b48872', line: '#7a5c4e', glyph: '#94705d', accent: '#e3cda1' },
    mushroom_paint: { label: 'Mushroom paint', group: 'Paint', fill: '#aaa08f', line: '#746d61', glyph: '#8b8375', accent: '#e3cda1' },
    dove_paint: { label: 'Dove grey paint', group: 'Paint', fill: '#c0c3c0', line: '#838583', glyph: '#9da09d', accent: '#e3cda1' },
    ochre_paint: { label: 'Ochre paint', group: 'Paint', fill: '#c3a064', line: '#856d44', glyph: '#a08352', accent: '#e3cda1' },
    rattan: { label: 'Rattan', group: 'Natural fibre', fill: '#bd9b6b', line: '#816949', glyph: '#9b7f58', accent: '#e3cda1' },
    cane: { label: 'Cane', group: 'Natural fibre', fill: '#d3b885', line: '#8f7d5a', glyph: '#ad976d', accent: '#e3cda1' },
    seagrass: { label: 'Seagrass', group: 'Natural fibre', fill: '#a9ac83', line: '#737559', glyph: '#8b8d6b', accent: '#e3cda1' },
    rope: { label: 'Natural rope', group: 'Natural fibre', fill: '#c7b799', line: '#877c68', glyph: '#a3967d', accent: '#e3cda1' },
    /* Painted and metal finishes — fittings, appliances, fans, hardware. */
    matte_black: { label: 'Matte black', group: 'Finish', fill: '#2b2f34', line: '#14171a', glyph: '#79808a', accent: '#45d3c8' },
    graphite: { label: 'Graphite', group: 'Finish', fill: '#4a4f57', line: '#2b2f35', glyph: '#9aa2ad', accent: '#7fd8ff' },
    pearl_white: { label: 'Pearl white', group: 'Finish', fill: '#f2f4f7', line: '#bfc7d1', glyph: '#8d95a1', accent: '#ffb765' },
    ivory: { label: 'Ivory', group: 'Finish', fill: '#efe7d6', line: '#cfc4ac', glyph: '#9b917c', accent: '#e08a2e' },
    /* Cream body, gold trim. Alongside matte black this is one of the two
     * finishes almost every ceiling fan sold in India comes in, and neither
     * `ivory` (cream and khaki) nor `antique_brass` (gold all through) is it —
     * the whole look is the contrast between the two. The blades are the gold
     * rather than the cream, because a cream blade on a light sheet is a blade
     * you cannot see. */
    cream_gold: { label: 'Cream gold', group: 'Finish', fill: '#efe4cd', line: '#a8853f', glyph: '#c9ac6e', accent: '#f2c75c' },
    brushed_nickel: { label: 'Brushed nickel', group: 'Finish', fill: '#c6ccd3', line: '#8c949e', glyph: '#6f7883', accent: '#5fbde8' },
    polished_chrome: { label: 'Polished chrome', group: 'Finish', fill: '#dde5ec', line: '#93a0ac', glyph: '#79848f', accent: '#3fb2ff' },
    antique_brass: { label: 'Antique brass', group: 'Finish', fill: '#c6a463', line: '#8a6d33', glyph: '#7a6330', accent: '#ffd98a' },
    oil_rubbed_bronze: { label: 'Oil-rubbed bronze', group: 'Finish', fill: '#6b5545', line: '#3d2f26', glyph: '#9a8271', accent: '#e8c79b' },
    copper: { label: 'Copper', group: 'Finish', fill: '#c07a4e', line: '#8a5232', glyph: '#7d4a2c', accent: '#ffc79a' },
    stainless: { label: 'Stainless steel', group: 'Finish', fill: '#cfd6dc', line: '#97a1ab', glyph: '#6d757e', accent: '#4fc3f7' },
    sanitary_white: { label: 'Sanitary white', group: 'Finish', fill: '#fbfcfd', line: '#c4ccd6', glyph: '#97a0aa', accent: '#5cc8f5' },

    /* Woods, named the way a carpenter names them rather than by hex. */
    teak: { label: 'Teak', group: 'Wood', fill: '#b57f4b', line: '#7c5227', glyph: '#6d481f', accent: '#ffd7a0' },
    walnut: { label: 'Walnut', group: 'Wood', fill: '#6f4a30', line: '#43291a', glyph: '#9d7757', accent: '#e0b68c' },
    oak: { label: 'Oak', group: 'Wood', fill: '#cba97a', line: '#97764a', glyph: '#8a6a41', accent: '#ffe2b0' },
    rosewood: { label: 'Rosewood', group: 'Wood', fill: '#7b3f38', line: '#4c2320', glyph: '#a56a5f', accent: '#e5a292' },
    wenge: { label: 'Wenge', group: 'Wood', fill: '#3f342c', line: '#241d18', glyph: '#8c7b6b', accent: '#d8bb9a' },
    whitewash: { label: 'Whitewashed oak', group: 'Wood', fill: '#e9e1d3', line: '#bdb09b', glyph: '#a2957f', accent: '#dcc39a' },

    /* Upholstery. Fabric and leather read as flat colour in plan, so what
     * distinguishes them here is tone, which is also all a plan needs. */
    charcoal_fabric: { label: 'Charcoal fabric', group: 'Upholstery', fill: '#4d525a', line: '#33373d', glyph: '#7c828b', accent: '#b9c2cc' },
    slate_fabric: { label: 'Slate fabric', group: 'Upholstery', fill: '#6d7683', line: '#4a515b', glyph: '#939caa', accent: '#cfd7e2' },
    beige_linen: { label: 'Beige linen', group: 'Upholstery', fill: '#ddd2bd', line: '#b6a88e', glyph: '#9c8f76', accent: '#f0e2c4' },
    tan_leather: { label: 'Tan leather', group: 'Upholstery', fill: '#b98455', line: '#855a33', glyph: '#7a5230', accent: '#e8c39a' },
    oxblood_leather: { label: 'Oxblood leather', group: 'Upholstery', fill: '#7c3b3b', line: '#4e2222', glyph: '#a76a6a', accent: '#d99a9a' },
    navy_velvet: { label: 'Navy velvet', group: 'Upholstery', fill: '#33456b', line: '#1e2a44', glyph: '#6b7ea6', accent: '#a9bde0' },
    olive_fabric: { label: 'Olive', group: 'Upholstery', fill: '#6f7a52', line: '#4b5436', glyph: '#9aa47f', accent: '#cdd7b0' },
    rust_fabric: { label: 'Rust', group: 'Upholstery', fill: '#a85a3c', line: '#74371f', glyph: '#cf8e73', accent: '#f0b795' },

    /* Stone, for the worktops and table tops that are actually cut from it. */
    carrara: { label: 'Carrara marble', group: 'Stone', fill: '#f0f1f2', line: '#c2c7cd', glyph: '#9aa0a8', accent: '#a8c4dc' },
    granite_black: { label: 'Black granite', group: 'Stone', fill: '#33373b', line: '#1c1f22', glyph: '#7d848b', accent: '#b9c3cc' },
  };

  /* A colour is a colour, not free text. These end up as SVG attributes in an
   * exported plate and inside a generated dashboard card, and a custom scheme
   * arrives from a project document that this app did not necessarily write —
   * so only a plain hex triple is accepted and anything else falls back. */
  const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  function schemeColour(v, fallback) {
    return typeof v === 'string' && HEX.test(v.trim()) ? v.trim() : fallback;
  }

  /* A tone guaranteed to be visible ON a given colour: step away from it
   * toward whichever end of the range is further off.
   *
   * This exists for details that must never disappear into the thing they are
   * drawn on, where no scheme slot can promise it. A lamp's unlit diffuser is
   * the case that needed it: a diffuser is opal whatever the fitting is made
   * of, so it cannot take the body colour, and it cannot take `glyph` either —
   * on a matte-black fan `glyph` has to stay light enough to read against the
   * black housing, while the same fan's BLADES want to be dark enough to read
   * against the floor. One slot, two backgrounds. Deriving the lens from the
   * body settles it and frees `glyph` to mean one thing.
   *
   * Rec. 709 luma, the same weighting a contrast ratio uses, so "is this
   * light or dark" is decided the way a person would see it rather than by
   * averaging channels. */
  function contrastOn(hex, amount) {
    const m = HEX.exec(String(hex == null ? '' : hex).trim());
    if (!m) return hex;
    const raw = m[0].slice(1);
    const s = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
    const n = parseInt(s, 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const light = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.5;
    const k = Math.max(0, Math.min(1, num(amount, 0.5)));
    return '#' + rgb
      .map((v) => Math.round(light ? v * (1 - k) : v + (255 - v) * k))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  }

  /* One scheme, with every colour filled in from the ones it does declare.
   * `fill` is the only required field: a scheme with no body colour paints
   * nothing, and returning null there is what lets the caller fall back to the
   * theme cleanly instead of drawing a hole. */
  function normaliseScheme(raw, id) {
    if (!raw || typeof raw !== 'object') return null;
    const fill = schemeColour(raw.fill, null);
    if (!fill) return null;
    const line = schemeColour(raw.line, fill);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : (id || ''),
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 60) : (id || 'Scheme'),
      group: typeof raw.group === 'string' && raw.group.trim() ? raw.group.trim().slice(0, 40) : 'Custom',
      custom: !!raw.custom,
      fill,
      line,
      glyph: schemeColour(raw.glyph, line),
      accent: schemeColour(raw.accent, line),
    };
  }

  /* Resolve a scheme id against the shipped defaults and a document's own
   * schemes.
   *
   * THE DOCUMENT WINS. A project that carries a scheme called `teak` keeps its
   * own teak forever, so shipping a new default can never silently repaint
   * somebody's plan — the drawing belongs to the project, not to the version of
   * the app that happens to be open. */
  function resolveScheme(id, custom) {
    if (!id || typeof id !== 'string') return null;
    const own = Array.isArray(custom) ? custom.find((s) => s && s.id === id) : null;
    if (own) return normaliseScheme(Object.assign({}, own, { custom: true }), id);
    return SCHEMES[id] ? normaliseScheme(SCHEMES[id], id) : null;
  }

  /* Everything offerable, defaults first, for the editor's picker. A custom
   * scheme that shadows a default replaces it in place rather than appearing
   * twice, which is the same answer `resolveScheme` gives. */
  function schemeList(custom) {
    const out = [];
    const shadowed = new Set((Array.isArray(custom) ? custom : []).map((s) => s && s.id).filter(Boolean));
    for (const id of Object.keys(SCHEMES)) {
      if (shadowed.has(id)) continue;
      out.push(normaliseScheme(SCHEMES[id], id));
    }
    for (const s of Array.isArray(custom) ? custom : []) {
      const n = normaliseScheme(Object.assign({}, s, { custom: true }), s && s.id);
      if (n && n.id) out.push(n);
    }
    return out;
  }

  /* The editor's rotation grip follows the drawing's front without rotating
     existing projects to compensate for a symbol's native orientation. */
  function furnitureFront(shape, variant) {
    if (shape === 'lift' && (variant === 'vacuum' || variant === 'platform')) return 90;
    if (shape === 'screen') return 180;
    return 0;
  }

  return {
    FURNITURE, ICONS, MARKERS, MARKER_DEFAULT, FURNITURE_VARIANTS,
    FURNITURE_VARIANT_SIZES, SWITCH_MAX_GANGS, SCHEMES,
    furniture, reliefDefs, icon, marker, variantsOf, furnitureVariantsOf, furnitureVariantSize, furnitureFront,
    resolveScheme, normaliseScheme, schemeList, schemeColour, contrastOn,
    names: {
      furniture: Object.keys(FURNITURE),
      icons: Object.keys(ICONS),
      families: Object.keys(MARKERS),
    },
  };
}));
