'use strict';
/* Walls drawn as walls: each physical wall once, joined at its corners.
 *
 * A wall is where rooms' edges are, and each room describes its own edges, so
 * a shared wall used to be drawn twice and every run was its own rectangle.
 * These check the GEOMETRY of what is drawn — `scene.walls` lists every body
 * the boundary layer paints — rather than pinning bytes: a grid of sample
 * points must be covered by exactly one wall where a wall should be, and by
 * none anywhere else. */
module.exports = function (ok) {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const APP = path.join(__dirname, '..', 'floorplan_studio', 'app');
  const scene = require(path.join(APP, 'lib', 'plan-scene'));
  const Sun = require(path.join(APP, 'lib', 'sun'));
  const lib = require(path.join(APP, 'defaults', 'library.json'));
  const themes = require(path.join(APP, 'defaults', 'themes.json'));
  const boundaries = require(path.join(APP, 'defaults', 'boundaries.json'));
  const flooring = require(path.join(APP, 'defaults', 'flooring.json'));
  const theme = themes.themes.frosted.plan;
  const SUN = { enabled: true, location: { lat: 30, lon: 0 }, screenUpBearing: 90 };

  console.log('\n== walls, joined ==');

  const plan = (rooms, o = {}) => ({ name: 'W', ppf: 20, origin: [0, 0], sun: SUN, floors: [{
    id: 'f', name: 'F', extent: o.extent || { w: 20, h: 20 }, rooms,
    openings: o.openings || [], boundaries: o.boundaries || [], items: [] }] });
  const draw = (p, opts) => scene.build(p, p.floors[0], lib, theme, Object.assign({ boundaries, flooring, states: {} }, opts || {}));
  const rect = (id, r, extra) => Object.assign({ id, name: id.toUpperCase(), shape: 'rect', rect: r }, extra || {});
  const poly = (id, points) => ({ id, name: id.toUpperCase(), shape: 'poly', points });
  const on = (s, room, wall) => s.walls.filter((w) => w.sides.some((x) => x.room === room && (!wall || x.wall === wall)));
  /* Every edge of a room set explicitly, so every one is that room's own
   * outer face and fills inward. */
  const allEdges = (room, type) => scene.roomEdges(room).map((e, i) => ({ id: `b${i}`, room: room.id, edge: e.index, type }));

  const inPoly = (pts, x, y) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  /* A grid of points, offset off any round number so none sits exactly on an
   * edge. `want(x, y)` is where wall should be. */
  const coverage = (s, want, box, step = 0.05) => {
    const shapes = s.walls.filter((w) => w.outline).map((w) => w.outline);
    const r = { gaps: 0, overlaps: 0, strays: 0, inside: 0 };
    for (let x = box[0] + step * 0.371; x < box[2]; x += step) {
      for (let y = box[1] + step * 0.613; y < box[3]; y += step) {
        let hits = 0;
        for (const o of shapes) if (inPoly(o, x, y)) hits++;
        const w = want(x, y);
        if (w) r.inside++;
        if (w && !hits) r.gaps++;
        if (hits > 1) r.overlaps++;
        if (!w && hits) r.strays++;
      }
    }
    return r;
  };
  const clean = (c) => c.inside > 0 && !c.gaps && !c.overlaps && !c.strays;
  /* A room whose every wall fills inward is exactly its outline less the
   * same outline pulled in by the wall's thickness — mitred at every corner,
   * convex or reflex. */
  const frameOf = (pts, t) => {
    const inner = scene.insetPolygon(pts, t);
    return (x, y) => inPoly(pts, x, y) && !inPoly(inner, x, y);
  };
  const T = boundaries.types.wall_exterior.thicknessFt;
  const h = boundaries.types.wall_partition.thicknessFt / 2;

  /* ---- corners: no gap, no overlap, nothing outside ---- */
  const corner = (room, extent, label) => {
    const p = plan([room], { extent, boundaries: allEdges(room, 'wall_exterior') });
    const s = draw(p);
    const c = coverage(s, frameOf(scene.roomPoints(room), T), [-1, -1, extent.w + 1, extent.h + 1]);
    ok(`${label}: the walls cover the wall exactly once, and nothing else`, clean(c), JSON.stringify(c));
    return s;
  };
  corner(poly('l', [[0, 0], [20, 0], [20, 8], [10, 8], [10, 20], [0, 20]]), { w: 20, h: 20 },
    'an L-shaped room (four outside corners and an inside one)');
  corner(poly('a', [[0, 0], [12, 0], [20, 8], [20, 20], [0, 20]]), { w: 20, h: 20 }, 'a 45° corner');
  corner(poly('a', [[2, 2], [18, 2], [22, 9], [18, 18], [2, 18]]), { w: 24, h: 20 }, 'two shallow angled corners');
  const curved = poly('c', [[0, 0], [20, 0], [20, 20, 14], [0, 20]]);
  const curve = corner(curved, { w: 26, h: 20 }, 'a curved wall (a bowed east side, flattened)');
  ok('and the curve is one wall per flattened segment, joined, not a row of wedges',
    curve.walls.filter((w) => w.sides.some((x) => x.wall === 'e')).length === scene.roomEdges(curved).filter((e) => e.wall === 'e').length);

  /* ---- T-junctions ---- */
  {
    const s = draw(plan([rect('a', [0, 0, 10, 10]), rect('b', [10, 0, 10, 10])], { extent: { w: 20, h: 10 } }));
    const frame = frameOf([[0, 0], [20, 0], [20, 10], [0, 10]], T);
    const c = coverage(s, (x, y) => frame(x, y) || (Math.abs(x - 10) < h && y > 0 && y < 10), [-1, -1, 21, 11]);
    ok('a partition meeting the outside wall stops at its inner face: one cover, no seam, no stub outside', clean(c), JSON.stringify(c));
  }
  {
    const s = draw(plan([rect('a', [0, 0, 10, 10]), rect('b', [10, 0, 10, 10]), rect('c', [0, 10, 20, 10])]));
    const frame = frameOf([[0, 0], [20, 0], [20, 20], [0, 20]], T);
    const c = coverage(s, (x, y) => frame(x, y) || (Math.abs(x - 10) < h && y > 0 && y < 10)
      || (Math.abs(y - 10) < h && x > 0 && x < 20), [-1, -1, 21, 21]);
    ok('a partition meeting another partition’s side makes a clean T', clean(c), JSON.stringify(c));
  }
  /* The outside wall changes thickness exactly where a partition meets it:
   * the partition's end follows both faces and the step between them. */
  {
    const s = draw(plan([rect('a', [0, 0, 10, 10]), rect('b', [10, 0, 10, 10])], { extent: { w: 20, h: 10 },
      boundaries: [{ room: 'a', wall: 'n', type: 'wall_exterior', props: { thicknessFt: 1 } }] }));
    const c = coverage(s, (x, y) => (x > 0 && x < 10 && y > 0 && y < 1) || (x > 10 && x < 20 && y > 0 && y < T)
      || (x > 0 && x < T && y > 0 && y < 10) || (x > 20 - T && x < 20 && y > 0 && y < 10)
      || (y > 10 - T && y < 10 && x > 0 && x < 20) || (Math.abs(x - 10) < h && y > 0 && y < 10), [-1, -1, 21, 11], 0.02);
    ok('a partition meeting a wall where it steps from one thickness to another leaves no notch', clean(c), JSON.stringify(c));
  }
  /* A Y: three partitions at 120°. Corners and stems leave a small triangle
   * in the middle; it is filled. */
  {
    const k = 10 + 10 * Math.tan(Math.PI / 6);
    const s = draw(plan([poly('a', [[0, 0], [10, 0], [10, 10], [0, k]]), poly('b', [[10, 0], [20, 0], [20, k], [10, 10]]),
      poly('c', [[0, k], [10, 10], [20, k], [20, 20], [0, 20]])]));
    /* Only the middle is asked about here: the three bands run on out of
     * this little box, so points beyond the middle are not strays. */
    const c = coverage(s, (x, y) => Math.hypot(x - 10, y - 10) < h * 0.95, [9.7, 9.7, 10.3, 10.3], 0.01);
    ok('where three walls meet at 120° the middle is filled, once', c.inside > 0 && !c.gaps && !c.overlaps, JSON.stringify(c));
    ok('and the angled walls two rooms share are drawn once each',
      s.walls.filter((w) => !w.hub && w.rooms.length === 2).length === 3);
  }

  /* ---- drawn once ---- */
  const twoRooms = (bounds, o = {}) => plan([rect('a', [0, 0, 10, 10]), rect('b', [o.bx ?? 10, 0, 10, 10])],
    { extent: { w: 20, h: 10 }, boundaries: bounds || [], openings: o.openings });
  {
    const s = draw(twoRooms());
    const shared = s.walls.filter((w) => Math.abs(w.a[0] - 10) < 1e-6 && Math.abs(w.b[0] - 10) < 1e-6);
    ok('a wall two rooms share is drawn once, for both', shared.length === 1
      && JSON.stringify(shared[0].rooms.sort()) === '["a","b"]', JSON.stringify(shared.map((w) => w.rooms)));
    const fill = s.layers.boundaries.find((n) => n.attrs.fill === theme.wallThin && n.attrs.stroke === 'none');
    const xs = (fill ? fill.attrs.d.split('M').slice(1) : []).filter((sp) => /^ 19\d|^ 20\d/.test(sp));
    ok('and its body is one shape in the drawing, not one per room', xs.length === 1, String(xs.length));
    const glass = draw(twoRooms([{ room: 'a', wall: 'e', type: 'glass_railing' }, { room: 'b', wall: 'w', type: 'glass_railing' }]));
    const posts = glass.layers.boundaries.find((n) => n.wallTypes.includes('glass_railing') && n.attrs['stroke-width'] === 1.6);
    const perRun = Math.floor(10 / boundaries.types.glass_railing.render.postEveryFt) + 1;
    ok('a see-through wall both rooms name is drawn once, not doubled', !!posts
      && posts.attrs.d.split('M').length - 1 === perRun, posts && String(posts.attrs.d.split('M').length - 1));
  }
  ok('nowhere on the demo house is one stretch of wall drawn twice', (() => {
    const show = require(path.join(__dirname, '..', 'tools', 'make-showcase.js'));
    const s = show.build(show.STILL, false);
    const ws = s.walls.filter((w) => !w.hub);
    for (let i = 0; i < ws.length; i++) {
      for (let j = i + 1; j < ws.length; j++) {
        const a = ws[i], b = ws[j];
        const da = [a.b[0] - a.a[0], a.b[1] - a.a[1]], la = Math.hypot(...da), u = [da[0] / la, da[1] / la];
        const off = (q) => Math.abs(u[0] * (q[1] - a.a[1]) - u[1] * (q[0] - a.a[0]));
        if (off(b.a) > 0.02 || off(b.b) > 0.02) continue;
        const s0 = (b.a[0] - a.a[0]) * u[0] + (b.a[1] - a.a[1]) * u[1], s1 = (b.b[0] - a.a[0]) * u[0] + (b.b[1] - a.a[1]) * u[1];
        if (Math.min(la, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1)) > 0.02) return false;
      }
    }
    return ws.length > 40;
  })());
  ok('and its whole wall layer is a handful of nodes, not one per run per room', (() => {
    const show = require(path.join(__dirname, '..', 'tools', 'make-showcase.js'));
    return show.build(show.STILL, false).layers.boundaries.length <= 16;
  })());

  /* ---- two rooms that disagree ---- */
  {
    const both = draw(twoRooms([{ room: 'a', wall: 'e', type: 'glass_railing' }, { room: 'b', wall: 'w', type: 'wall_half' }]));
    const w = on(both, 'a', 'e');
    const warn = both.warnings.filter((x) => x.kind === 'wall-conflict');
    ok('two rooms setting different walls on the wall they share: the room listed first wins',
      w.length === 1 && w[0].type === 'glass_railing' && w[0].owner === 'a', JSON.stringify(w.map((x) => x.type)));
    ok('and the build says so, naming both rooms and what is drawn', warn.length === 1
      && JSON.stringify(warn[0].rooms) === '["a","b"]' && warn[0].drawn === 'glass_railing' && /wall_half/.test(warn[0].message),
    JSON.stringify(warn));
    const p = twoRooms([{ room: 'a', wall: 'e', type: 'glass_railing' }, { room: 'b', wall: 'w', type: 'wall_half' }]);
    p.floors[0].rooms.reverse();
    const flipped = draw(p);
    ok('listing the other room first hands it the wall', on(flipped, 'b', 'w')[0].type === 'wall_half');
    const oneSided = draw(twoRooms([{ room: 'b', wall: 'w', type: 'glass_railing' }]));
    ok('a type somebody set beats the other room’s default, without a warning',
      on(oneSided, 'a', 'e').every((x) => x.type === 'glass_railing') && !oneSided.warnings.length);
    const reordered = draw(twoRooms([{ room: 'a', wall: 'e', type: 'wall_half', props: { thicknessFt: 0.4, fill: '#123456' } },
      { room: 'b', wall: 'w', type: 'wall_half', props: { fill: '#123456', thicknessFt: 0.4 } }]));
    ok('the same setting written in a different key order is agreement, not a conflict', !reordered.warnings.length);
    const yard = draw(plan([rect('a', [2, 2, 8, 8]), rect('yard', [10, 2, 8, 8], { outdoor: true })], { extent: { w: 20, h: 12 } }));
    const facing = yard.walls.find((x) => Math.abs(x.a[0] - 10) < 1e-6 && Math.abs(x.b[0] - 10) < 1e-6);
    ok('with nothing set, the house’s exterior wall beats the yard’s partition, filling into the house',
      facing && facing.type === 'wall_exterior' && facing.owner === 'a'
        && Math.min(...facing.outline.map((q) => q[0])) > 10 - T - 1e-6 && Math.max(...facing.outline.map((q) => q[0])) <= 10 + 1e-6,
    facing && JSON.stringify(facing.outline));
  }

  /* ---- the tolerance ---- */
  {
    const hair = draw(twoRooms([], { bx: 10.01 }));
    const near = hair.walls.filter((w) => w.a[0] > 9.9 && w.a[0] < 10.1 && Math.abs(w.a[0] - w.b[0]) < 1e-6);
    ok('a neighbour drawn a hundredth of a foot off shares one wall, not two with a sliver between',
      near.length === 1 && near[0].rooms.length === 2, JSON.stringify(near.map((w) => [w.a, w.rooms])));
    const apart = draw(twoRooms([], { bx: 10.05 }));
    ok('while one 0.05 ft away is a separate wall',
      apart.walls.filter((w) => w.a[0] > 9.9 && w.a[0] < 10.1 && Math.abs(w.a[0] - w.b[0]) < 1e-6).length === 2);
    const door = draw(twoRooms([], { bx: 10.01, openings: [{ id: 'd', type: 'door', room: 'a', wall: 'e', at: 3, w: 3 }] }));
    const across = door.walls.filter((w) => w.a[0] > 9.9 && w.a[0] < 10.1 && Math.abs(w.a[0] - w.b[0]) < 1e-6
      && Math.min(w.a[1], w.b[1]) < 5.9 && Math.max(w.a[1], w.b[1]) > 3.1);
    ok('and a door in it is a hole in that one wall, from both sides', !across.length,
      JSON.stringify(across.map((w) => [w.a, w.b, w.rooms])));
    ok('which the run data agrees with: the neighbour a hair off gets the hole too', (() => {
      const p = twoRooms([], { bx: 10.01, openings: [{ id: 'd', type: 'door', room: 'a', wall: 'e', at: 3, w: 3 }] });
      return draw(p).walls.filter((w) => w.rooms.includes('b')).every((w) => !(Math.min(w.a[1], w.b[1]) < 5.9 && Math.max(w.a[1], w.b[1]) > 3.1 && w.a[0] > 9.9 && w.a[0] < 10.1));
    })());
    /* An angled edge measures from its own start, and used to "coincide"
     * with every other angled edge — and with any straight edge at x = 0 —
     * by comparing those measures: one room's window cut holes in walls it
     * had nothing to do with. */
    const unrelated = (withWindow) => draw(plan([poly('d', [[4, 0], [14, 0], [20, 6], [20, 12], [4, 12]]),
      poly('g', [[0, 14], [8, 14], [12, 18], [0, 20]])], { extent: { w: 20, h: 20 },
      openings: withWindow ? [{ id: 'w', type: 'window', room: 'd', wall: 'n', edge: 1, at: 1, w: 3 }] : [] }));
    const lenOf = (s, room) => on(s, room).reduce((t, w) => t + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0);
    ok('a window on one room’s angled wall leaves another room’s walls whole',
      Math.abs(lenOf(unrelated(true), 'g') - lenOf(unrelated(false), 'g')) < 1e-9
        && lenOf(unrelated(true), 'd') < lenOf(unrelated(false), 'd') - 2.9);
  }

  /* ---- `double` on an angled wall ---- */
  const doubleGap = (pts, edge) => {
    const room = poly('r', pts);
    const s = draw(plan([room], { extent: { w: 30, h: 30 }, boundaries: [{ room: 'r', edge, type: 'wall_half' }] }));
    const node = s.layers.boundaries.find((n) => n.wallTypes.includes('wall_half') && n.attrs.stroke !== 'none');
    const subs = node ? node.attrs.d.split('M').slice(1).map((sp) => sp.match(/-?[\d.]+/g).map(Number)) : [];
    const w = on(s, 'r').find((x) => x.type === 'wall_half');
    const [c0, c1] = w.line.map((q) => [q[0] * 20, q[1] * 20]);
    const d = [c1[0] - c0[0], c1[1] - c0[1]], l = Math.hypot(...d);
    const side = (x, y) => (d[0] * (y - c0[1]) - d[1] * (x - c0[0])) / l;
    return subs.map((v) => [side(v[0], v[1]), side(v[2], v[3])]);
  };
  const g = boundaries.types.wall_half.render.gapPx / 2;
  for (const [label, pts] of [['a 45° wall', [[0, 0], [10, 0], [20, 10], [20, 20], [0, 20]]],
    ['a shallow 10° wall', [[0, 0], [10, 0], [20, 10 * Math.tan(10 * Math.PI / 180)], [20, 20], [0, 20]]]]) {
    const lines = doubleGap(pts, 1);
    ok(`a double wall on ${label} keeps its two rules either side of it, each half the gap off`,
      lines.length === 2 && lines.every(([a, b]) => Math.abs(Math.abs(a) - g) < 1e-3 && Math.abs(a - b) < 1e-3)
        && Math.sign(lines[0][0]) !== Math.sign(lines[1][0]), JSON.stringify(lines));
  }
  ok('and on a straight wall exactly where it always was', (() => {
    const lines = doubleGap([[0, 0], [20, 0], [20, 20], [0, 20]], 0);
    return lines.length === 2 && lines.every(([a, b]) => Math.abs(Math.abs(a) - g) < 1e-9 && a === b);
  })());

  /* ---- sun and doors on an angled wall ---- */
  {
    const room = poly('r', [[0, 0], [12, 0], [20, 8], [20, 20], [0, 20]]);
    const edge = scene.roomEdges(room)[1];
    const p = plan([room], { extent: { w: 20, h: 20 }, openings: [{ id: 'w', type: 'window', room: 'r', wall: 'n', edge: 1, at: 2, w: 4 }] });
    let beam = null, when = null;
    for (let hr = 6; hr <= 18 && !beam; hr += 0.5) {
      when = new Date(Date.UTC(2026, 7, 21, 0, 0) + hr * 3600000);
      const s = draw(p, { when });
      beam = s.layers.daylight.find((n) => n.tag === 'polygon' && n.roomId === 'r');
    }
    const pts = beam ? beam.attrs.points.split(' ').map((q) => q.split(',').map(Number)) : [];
    /* The patch's near edge lies along the wall it came through, and its
     * sides along the light, which travels INTO the room through that wall. */
    const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l]; };
    const nearEdge = pts.length === 4 ? unit([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]]) : [0, 0];
    const side = pts.length === 4 ? unit([pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]]) : [0, 0];
    const travel = Sun.sunTravel(Sun.scene(Sun.mergeConfig(SUN), {}, when) || {});
    const along = Math.abs(nearEdge[0] * edge.inward[0] + nearEdge[1] * edge.inward[1]);
    ok('a window on a 45° wall throws its sun patch in through that wall, along the light',
      !!beam && along < 1e-9 && Math.abs(side[0] - travel[0]) < 1e-9 && Math.abs(side[1] - travel[1]) < 1e-9
        && side[0] * edge.inward[0] + side[1] * edge.inward[1] > 0.08,
      beam ? `${along.toFixed(5)} ${side.map((v) => v.toFixed(4))} vs ${travel.map((v) => v.toFixed(4))}` : 'no beam');
    ok('the angled wall faces its own way, and a straight wall its compass letter',
      Math.abs(scene.outwardDeg(edge, 'n') - 45) < 1e-9 && scene.outwardDeg(scene.roomEdges(room)[0], 'n') === 0
        && scene.outwardDeg(scene.roomEdges(room)[2], 'e') === 90);
    const door = draw(plan([room], { openings: [{ id: 'd', type: 'door', room: 'r', wall: 'n', edge: 1, at: 3, w: 3, position: 100 }] }));
    const leaf = door.layers.openings.find((n) => n.openingId === 'd' && n.tag === 'line' && n.attrs['stroke-width'] === 2);
    /* Fully open, the leaf stands square to its wall, into the room — not
     * square to the compass, which from a 45° wall is 45° off. */
    const leafDir = leaf ? [leaf.attrs.x2 - leaf.attrs.x1, leaf.attrs.y2 - leaf.attrs.y1] : [0, 0];
    const leafCos = (leafDir[0] * edge.inward[0] + leafDir[1] * edge.inward[1]) / (Math.hypot(...leafDir) || 1);
    ok('and a door there swings square to it, into the room', !!leaf && leafCos > 0.9999, leafCos.toFixed(5));
  }

  /* ---- dragging a room corner ---- */
  {
    const PlanScene = scene;
    const context = { window: {}, Store: { S: {} }, Shapes: require(path.join(APP, 'lib', 'shapes')), PlanScene };
    vm.runInNewContext(fs.readFileSync(path.join(APP, 'public', 'js', 'canvas.js'), 'utf8'), context);
    const snapVertex = context.window.Canvas.snapVertex;
    const P = scene.makeProjector({ ppf: 20 });
    const rooms = [rect('a', [0, 0, 10, 10]), rect('b', [10, 0, 10, 10]), poly('c', [[0, 12], [10, 12], [14, 16], [0, 16]])];
    const near = snapVertex(10.2, 10.1, rooms, 'b', P);
    ok('a dragged corner within a few pixels of another room’s corner lands on it',
      near && near.x === 10 && near.y === 10 && near.kind === 'corner', JSON.stringify(near));
    const wall = snapVertex(4, 10.15, rooms, 'b', P);
    ok('one near another room’s wall lands on the wall', wall && wall.kind === 'wall' && wall.y === 10 && wall.x === 4
      && wall.guideY === 10 && wall.guideX === null, JSON.stringify(wall));
    const slant = snapVertex(12.1, 14.3, rooms, 'b', P);
    ok('an angled wall too, at the nearest point along it', slant && slant.kind === 'wall'
      && Math.abs((slant.y - 12) - (slant.x - 10)) < 1e-9, JSON.stringify(slant));
    ok('nothing within the threshold leaves the corner where it was', snapVertex(5, 5.5, rooms, 'b', P) === null);
    ok('the room being dragged never snaps to itself', snapVertex(10.1, 0.1, [rooms[1]], 'b', P) === null);
    const src = fs.readFileSync(path.join(APP, 'public', 'js', 'canvas.js'), 'utf8');
    ok('the vertex drag asks it, and Alt or an axis lock leaves the corner alone',
      /const snapped = !ev\.altKey && !locked\.axis\s*\? snapVertex\(/.test(src));
  }

  /* ---- where a wall's face is, for the daylight code ---- */
  {
    const p = plan([rect('a', [0, 0, 10, 10]), rect('b', [10, 0, 10, 10])], { extent: { w: 20, h: 10 },
      openings: [{ id: 'w', type: 'window', room: 'a', wall: 'w', at: 3, w: 4 }],
      boundaries: [{ room: 'b', wall: 'e', type: 'glass_railing' }] });
    const s = draw(p);
    const [ra, rb] = p.floors[0].rooms;
    const edge = (room, wall) => scene.roomEdges(room).find((e) => e.wall === wall);
    const win = scene.wallFaceAt(s.walls, 'a', edge(ra, 'w'), 3, 7);
    ok('a window in an outside wall: the room side of that wall is its whole thickness in',
      Math.abs(win.innerFt - T) < 1e-9 && win.align === 'inward' && win.type === 'wall_exterior', JSON.stringify(win));
    const seam = scene.wallFaceAt(s.walls, 'b', edge(rb, 'w'), 2, 8);
    ok('a shared partition: half its thickness, from either room',
      Math.abs(seam.innerFt - h) < 1e-9 && seam.align === 'centred'
        && Math.abs(scene.wallFaceAt(s.walls, 'a', edge(ra, 'e'), 2, 8).innerFt - h) < 1e-9, JSON.stringify(seam));
    const rail = scene.wallFaceAt(s.walls, 'b', edge(rb, 'e'), 0, 10);
    ok('a railing with no body: its face is the room edge', rail.innerFt === 0 && rail.thicknessFt === 0
      && rail.align === null && rail.type === 'glass_railing', JSON.stringify(rail));
  }

  /* ---- reuse ---- */
  {
    const p = twoRooms([{ room: 'a', wall: 'e', type: 'glass_railing' }, { room: 'b', wall: 'w', type: 'wall_half' }]);
    const first = draw(p, { reuse: null });
    const again = draw(p, { reuse: first });
    ok('an unchanged plan hands its walls, their list and their warnings to the next build',
      again.layers.boundaries.every((n, i) => n === first.layers.boundaries[i]) && again.walls === first.walls
        && again.warnings.filter((x) => x.kind === 'wall-conflict').length === 1);
    const changed = Object.assign({}, p, { floors: [Object.assign({}, p.floors[0], { boundaries: [] })] });
    const next = draw(changed, { reuse: again });
    ok('and a changed one draws them afresh', next.layers.boundaries.every((n) => !again.layers.boundaries.includes(n))
      && !next.warnings.length && on(next, 'a', 'e')[0].type === 'wall_partition');
  }
};
