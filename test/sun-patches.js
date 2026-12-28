'use strict';
/* Sun patches that follow the sun.
 *
 * A patch is where the light through an opening lands on the floor: the ray
 * over the sill lands `sill / tan(elevation)` in, the ray under the head
 * `head / tan(elevation)` in, both measured along the way the light travels
 * across the plan, from the wall's inner face. So a window with a sill throws
 * a parallelogram that starts away from the wall and slants with the sun.
 *
 * The expected corners here are worked out from first principles — the
 * opening's ends, the wall's inner face, the sun's screen bearing and its
 * elevation — and compared with the polygon the scene draws. The sun is put
 * where each test wants it by turning the compass (`screenUpBearing`), so the
 * same instant serves every wall. */
module.exports = function (ok) {
  const path = require('path');
  const APP = path.join(__dirname, '..', 'floorplan_studio', 'app');
  const scene = require(path.join(APP, 'lib', 'plan-scene'));
  const Sun = require(path.join(APP, 'lib', 'sun'));
  const lib = require(path.join(APP, 'defaults', 'library.json'));
  const themes = require(path.join(APP, 'defaults', 'themes.json'));
  const boundaries = require(path.join(APP, 'defaults', 'boundaries.json'));
  const flooring = require(path.join(APP, 'defaults', 'flooring.json'));
  const theme = themes.themes.frosted.plan;
  const RAD = Math.PI / 180;
  const PPF = 20;

  console.log('\n== sun patches ==');

  /* 15:00 UTC on 21 August at 30°N on the meridian: an afternoon sun about
   * 45° up. Which way it lies on the screen is set per test. */
  const WHEN = new Date(Date.UTC(2026, 7, 21, 15, 0));
  const LOC = { lat: 30, lon: 0 };
  const truth = Sun.position(LOC.lat, LOC.lon, WHEN);
  /* The compass that puts the sun at `screenDeg` on the screen (0 = up the
   * screen, clockwise). */
  const sunAt = (screenDeg) => ({ enabled: true, location: LOC, screenUpBearing: ((truth.azimuth - screenDeg) % 360 + 360) % 360 });

  const plan = (rooms, openings, sun, boundaryList) => ({ name: 'S', ppf: PPF, origin: [0, 0], sun, floors: [{
    id: 'f', name: 'F', extent: { w: 40, h: 40 }, rooms, openings, boundaries: boundaryList || [], items: [] }] });
  const draw = (p) => scene.build(p, p.floors[0], lib, theme, { boundaries, flooring, states: {}, when: WHEN });
  const patchesOf = (s, roomId) => s.layers.daylight.filter((n) => n.tag === 'polygon' && n.roomId === roomId);
  const cornersOf = (node) => node.attrs.points.split(' ').map((q) => q.split(',').map((v) => Number(v) / PPF));
  const near = (p, q, tol = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
  /* A patch's fade gradient, and where a point (in feet) falls along it:
   * 0 at its start, 1 at its end. */
  const gradientOf = (s, node) => {
    const m = /^url\(#(.+)\)$/.exec(node.attrs.fill);
    return m ? s.layers.defs.find((d) => d.attrs && d.attrs.id === m[1]) : null;
  };
  const gradientAt = (g, p, ppf = PPF) => {
    const x1 = g.attrs.x1 / ppf, y1 = g.attrs.y1 / ppf, vx = g.attrs.x2 / ppf - x1, vy = g.attrs.y2 / ppf - y1;
    return ((p[0] - x1) * vx + (p[1] - y1) * vy) / (vx * vx + vy * vy);
  };
  const fmt = (pts) => pts.map((p) => `(${p[0].toFixed(3)},${p[1].toFixed(3)})`).join(' ');

  /* Where a patch should be, from the opening's two ends on its edge. */
  const expected = (s, room, edge, a0, b0, from, to, screenDeg, sillFt, headFt) => {
    const sc = Sun.scene(Sun.mergeConfig(sunAt(screenDeg)), {}, WHEN);
    const face = scene.wallFaceAt(s.walls, room.id, edge, from, to).innerFt;
    const n = edge.inward;
    const d = [-Math.sin(screenDeg * RAD), Math.cos(screenDeg * RAD)];
    const t = Math.tan(sc.elevation * RAD);
    const s0 = sillFt / t, s1 = Math.min(Sun.DEFAULTS.beam.maxFt, headFt / t);
    const a = [a0[0] + n[0] * face, a0[1] + n[1] * face], b = [b0[0] + n[0] * face, b0[1] + n[1] * face];
    const go = (p, k) => [p[0] + d[0] * k, p[1] + d[1] * k];
    return { pts: [go(a, s0), go(b, s0), go(b, s1), go(a, s1)], face };
  };

  /* ---- a window on each wall of a square room, the sun 25° off square ---- */
  const room = { id: 'r', name: 'R', shape: 'rect', rect: [10, 10, 16, 16] };
  {
    const cfg = Sun.mergeConfig({ enabled: true, source: 'entity',
      weather: { entity: 'weather.test', factors: { cloudy: 0.6 } },
      solarSensor: { entity: 'sensor.power', peakW: 5000 } },
    { weather: { factors: { rainy: 0.3 } } });
    const sky = (weather, power) => Sun.scene(cfg, {
      'sun.sun': { attributes: { elevation: 30, azimuth: 0 } },
      'weather.test': { state: weather }, 'sensor.power': power,
    });
    const clear = sky('sunny'), cloudy = sky('cloudy');
    ok('one weather override preserves other floor, house and stock factors',
      clear.weather === 1 && cloudy.weather === 0.6 && sky('rainy').weather === 0.3);
    const power = (state, unit) => sky('sunny', { state, attributes: { unit_of_measurement: unit } });
    ok('solar power in kilowatts matches watts and energy totals do not dim the sky',
      power('3', 'kW').solar === 0.6 && power('3000', 'W').day === power('3', 'kW').day
        && power('3000').solar === 0.6 && power('3', 'kWh').solar === null);
    const op = { width: 4, height: 4, inward: [0, 1] };
    const side = (sc, transmission) => Sun.sideLight({ ...op, transmission }, sc, cfg, room).strength;
    const patch = (sc) => Sun.roomDaylight(room, [op], sc, cfg).beams[0].strength;
    ok('blinds and cloudy skies both attenuate side light, even at peak daylight',
      side(clear, 1) > side(clear, 0.5) && side(clear, 0.5) > side(clear, 0.1)
      && side(clear, 0) === 0 && side(clear, 1) > side(cloudy, 1));
    ok('cloud weakens the direct patch faster than the diffuse sky',
      patch(cloudy) / patch(clear) < side(cloudy, 1) / side(clear, 1) && patch(cloudy) > 0);
  }

  /* A two-foot yard beyond a north-facing window. At 45 degrees, the
   * shadow of a six-foot wall ends four feet inside the room. */
  {
    const yard = { id: 'yard', name: 'Yard', shape: 'rect', rect: [10, 8, 16, 2], outdoor: true };
    const through = (type, elevation, azimuth = 0) => {
      const p = plan([room, yard], [{ id: 'o', type: 'window', room: 'r', wall: 'n', at: 15, w: 4 }],
        { enabled: true, source: 'entity' }, [{ room: 'yard', wall: 'n', type }]);
      const states = { 'sun.sun': { attributes: { elevation, azimuth } } };
      const s = scene.build(p, p.floors[0], lib, theme, { boundaries, flooring, states, light: 'both' });
      return { svg: patchesOf(s, 'r'), data: s.light.day.items.filter((it) => it.kind === 'patch' && it.room === 'r') };
    };
    const full = through('open_edge', 45), part = through('compound_wall', 45), dark = through('wall_exterior', 45);
    const ft = (s) => cornersOf(s.svg[0])[0][1];
    ok('the shadow across the courtyard clips the near edge of the patch in SVG and canvas',
      Math.abs(ft(part) - 14) < 1e-6 && ft(part) > ft(full) && Math.abs(part.data[0].pts[0][1] / PPF - 14) < 1e-6);
    ok('a taller wall blocks the direct patch completely and high sun clears a low wall',
      !dark.svg.length && !dark.data.length && ft(through('compound_wall', 70)) === ft(through('open_edge', 70)));
    ok('the shadow follows the actual sun bearing, and glass never acts as an opaque wall',
      ft(through('compound_wall', 45, 30)) < ft(part) && ft(through('glass_full', 45)) === ft(full));
  }
  const win = boundaries.openingTypes.window.props;          // sill 2.5, h 4
  const WALLS = {
    n: { out: 0, at: 15, ends: (at, w) => [[at, 10], [at + w, 10]] },
    e: { out: 90, at: 15, ends: (at, w) => [[26, at], [26, at + w]] },
    s: { out: 180, at: 15, ends: (at, w) => [[at, 26], [at + w, 26]] },
    w: { out: 270, at: 15, ends: (at, w) => [[10, at], [10, at + w]] },
  };
  for (const [wall, spec] of Object.entries(WALLS)) {
    const screenDeg = (spec.out + 25) % 360;
    const p = plan([room], [{ id: 'o', type: 'window', room: 'r', wall, at: spec.at, w: 4 }], sunAt(screenDeg));
    const s = draw(p);
    const got = patchesOf(s, 'r');
    const edge = scene.roomEdges(room).find((e) => e.wall === wall);
    const [a0, b0] = spec.ends(spec.at, 4);
    const want = expected(s, room, edge, a0, b0, spec.at, spec.at + 4, screenDeg, win.sill, win.sill + win.h);
    const pts = got.length === 1 ? cornersOf(got[0]) : [];
    ok(`a window on the ${wall} wall lands its patch from sill to head along the sun, from the inner face`,
      got.length === 1 && want.face > 0 && pts.length === 4 && pts.every((q, i) => near(q, want.pts[i])),
      got.length === 1 ? `got ${fmt(pts)} want ${fmt(want.pts)}` : `${got.length} patches`);
    /* Sun straight behind that wall: no light travels in through it. */
    const behind = draw(plan([room], [{ id: 'o', type: 'window', room: 'r', wall, at: spec.at, w: 4 }], sunAt((spec.out + 180) % 360)));
    ok(`and with the sun behind the ${wall} wall it throws none`, patchesOf(behind, 'r').length === 0);
  }

  /* ---- the patch starts away from the wall, and slants with the sun ---- */
  {
    const p = plan([room], [{ id: 'o', type: 'window', room: 'r', wall: 'w', at: 15, w: 4 }], sunAt(270 + 25));
    const s = draw(p);
    const pts = cornersOf(patchesOf(s, 'r')[0]);
    const face = scene.wallFaceAt(s.walls, 'r', scene.roomEdges(room).find((e) => e.wall === 'w'), 15, 19).innerFt;
    ok('a window with a sill lights the floor only some way into the room, not at the glass',
      Math.min(...pts.map((q) => q[0])) > 10 + face + 1, fmt(pts));
    const side = [pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]], l = Math.hypot(...side);
    const d = [-Math.sin(295 * RAD), Math.cos(295 * RAD)];
    ok('and its sides run along the sun, not square to the wall',
      Math.abs(side[0] / l - d[0]) < 1e-9 && Math.abs(side[1] / l - d[1]) < 1e-9 && Math.abs(side[1]) > 1, fmt(pts));
  }

  /* ---- the opening's own sill and height first, then its type's ---- */
  {
    const p = plan([room], [{ id: 'o', type: 'window', room: 'r', wall: 's', at: 15, w: 4, sill: 0.5, h: 6 }], sunAt(180));
    const s = draw(p);
    const edge = scene.roomEdges(room).find((e) => e.wall === 's');
    const want = expected(s, room, edge, [15, 26], [19, 26], 15, 19, 180, 0.5, 6.5);
    const pts = cornersOf(patchesOf(s, 'r')[0]);
    ok('an opening\'s own sill and height override its type\'s', pts.every((q, i) => near(q, want.pts[i])),
      `got ${fmt(pts)} want ${fmt(want.pts)}`);
    const door = draw(plan([room], [{ id: 'o', type: 'door', room: 'r', wall: 's', at: 15, w: 3 }], sunAt(180)));
    const dw = expected(door, room, edge, [15, 26], [18, 26], 15, 18, 180, 0, boundaries.openingTypes.door.props.h);
    const dp = cornersOf(patchesOf(door, 'r')[0]);
    ok('a door has no sill: its patch starts at the wall\'s inner face', dp.every((q, i) => near(q, dw.pts[i])),
      `got ${fmt(dp)} want ${fmt(dw.pts)}`);
  }

  /* ---- a 30° wall ---- */
  {
    const k = Math.tan(30 * RAD);
    const slant = { id: 'r', name: 'R', shape: 'poly', points: [[10, 10], [30, 10 + 20 * k], [30, 40], [10, 40]] };
    const edge = scene.roomEdges(slant)[0];
    const out = scene.outwardDeg(edge, 'n');
    const screenDeg = (out + 20) % 360;
    const p = plan([slant], [{ id: 'o', type: 'window', room: 'r', wall: 'n', edge: 0, at: 6, w: 4 }], sunAt(screenDeg));
    const s = draw(p);
    const len = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]);
    const along = (t) => [edge.a[0] + (edge.b[0] - edge.a[0]) * t / len, edge.a[1] + (edge.b[1] - edge.a[1]) * t / len];
    const want = expected(s, slant, edge, along(6), along(10), 6, 10, screenDeg, win.sill, win.sill + win.h);
    const side = s.layers.daylight.find((n) => n.day && n.day.kind === 'soft').children[0].day;
    ok('diffuse light starts at both ends of a sloping window and travels normal to it',
      [6, 10].every((t, i) => near(side.pts[i].map((v) => v / PPF), along(t)))
        && Math.abs((side.to[0] - side.from[0]) + k * (side.to[1] - side.from[1])) < 1e-6);
    const got = patchesOf(s, 'r');
    const pts = got.length === 1 ? cornersOf(got[0]) : [];
    ok('a window on a 30° wall faces 30° off the compass', Math.abs(out - 30) < 1e-9, out.toFixed(3));
    ok('and lands its patch along the sun from that wall\'s inner face',
      got.length === 1 && pts.every((q, i) => near(q, want.pts[i])),
      got.length === 1 ? `got ${fmt(pts)} want ${fmt(want.pts)}` : `${got.length} patches`);
    const behind = draw(plan([slant], [{ id: 'o', type: 'window', room: 'r', wall: 'n', edge: 0, at: 6, w: 4 }], sunAt((out + 180) % 360)));
    ok('and none with the sun behind it', patchesOf(behind, 'r').length === 0);
    /* Grazing: the light runs along the wall, under the 0.08 cut. */
    const grazing = draw(plan([slant], [{ id: 'o', type: 'window', room: 'r', wall: 'n', edge: 0, at: 6, w: 4 }], sunAt((out + 88) % 360)));
    ok('nor with the sun almost along it', patchesOf(grazing, 'r').length === 0);
  }

  /* ---- what throws nothing ---- */
  {
    const sky = draw(plan([room], [{ id: 'o', type: 'skylight', room: 'r', wall: 's', at: 15, w: 4 }], sunAt(180)));
    ok('a skylight throws no patch in from the wall it is filed under', patchesOf(sky, 'r').length === 0);
    const flagged = draw(plan([room], [{ id: 'o', type: 'window', room: 'r', wall: 's', at: 15, w: 4, overhead: true }], sunAt(180)));
    ok('nor does an opening marked overhead', patchesOf(flagged, 'r').length === 0);
    /* A clerestory sill 7 ft up at a sun 45° up lands about 7 ft in; capped
     * at 6 ft, the whole patch is past the cap. */
    const capped = plan([room], [{ id: 'o', type: 'clerestory', room: 'r', wall: 's', at: 15, w: 4 }], Object.assign(sunAt(180), { beam: { maxFt: 6 } }));
    ok('a patch whose sill lands past the longest patch drawn is not drawn', patchesOf(draw(capped), 'r').length === 0);
  }

  /* ---- clipped to the room, softened at the far end ---- */
  {
    const s = draw(plan([room], [{ id: 'o', type: 'window', room: 'r', wall: 's', at: 15, w: 4 }], sunAt(180)));
    const node = patchesOf(s, 'r')[0];
    ok('a patch is held to its room', node && node.attrs['clip-path'] === 'url(#fpsClip-r)');
    const grad = node && gradientOf(s, node);
    const pos = grad ? cornersOf(node).map((q) => gradientAt(grad, q)) : [];
    ok('and fades out over its far edge rather than stopping dead',
      !!grad && grad.tag === 'linearGradient' && grad.children[0].attrs['stop-opacity'] === 1
        && grad.children[1].attrs['stop-opacity'] === 0
        && Math.abs(pos[2] - 1) < 1e-6 && Math.abs(pos[3] - 1) < 1e-6, grad ? JSON.stringify(pos) : 'no gradient');
  }

  /* ---- the fade is even along the far edge, however oblique the sun ----
   *
   * A linear gradient's lines of equal opacity are square to its vector. Run
   * along the light, they cross an oblique patch's far edge, and one far
   * corner went out several fade-widths before the other. Both far corners
   * must sit exactly at the end of the fade, and both near ones before it. */
  {
    const S = require(path.join(__dirname, '..', 'tools', 'make-showcase.js'));
    const oblique = [];
    let faded = 0;
    for (const hm of ['08:00', '11:00', '15:30', '17:20']) {
      const s = S.build(Object.assign({}, S.STILL, { when: new Date(`2026-09-21T${hm}:00Z`) }), false);
      const ppf = S.project.ppf;
      for (const node of s.layers.daylight.filter((n) => n.tag === 'polygon')) {
        const grad = gradientOf(s, node);
        if (!grad) continue;
        faded++;
        const pts = node.attrs.points.split(' ').map((q) => q.split(',').map(Number));
        const pos = pts.map((q) => gradientAt(grad, [q[0] / ppf, q[1] / ppf], ppf));
        if (!(Math.abs(pos[2] - 1) < 1e-6 && Math.abs(pos[3] - 1) < 1e-6 && pos[0] <= 1e-9 && pos[1] <= 1e-9)) {
          oblique.push(`${hm} ${node.roomId}: ${pos.map((v) => v.toFixed(3)).join(' ')}`);
        }
      }
    }
    ok('every faded patch on the demo house fades evenly along its far edge, at 08:00, 11:00, 15:30 and 17:20',
      faded > 10 && oblique.length === 0, oblique.length ? oblique.join('; ') : `${faded} patches`);
  }
};
