'use strict';
/* The night and the lamps' light as data (`opts.light`).
 *
 * A canvas host asks the scene for `scene.light` — plain numbers in scene
 * units — and draws it with light-canvas.js, instead of the scrim's mask and
 * the tints as SVG. The SVG stays the reference and the export, so:
 *
 *   - asking for 'both' must not change one byte of `toSvg`;
 *   - 'data' leaves the night and the tints out of the SVG altogether;
 *   - the data is well formed: finite numbers, stops in order and ending at
 *     nothing, every zone and room it names present, every outline wound
 *     the same way. */
module.exports = function (ok) {
  const path = require('path');
  const ROOT = path.join(__dirname, '..');
  const APP = path.join(ROOT, 'floorplan_studio', 'app');
  const PS = require(path.join(APP, 'lib', 'plan-scene'));
  const lib = require(path.join(APP, 'defaults', 'library.json'));
  const themes = require(path.join(APP, 'defaults', 'themes.json'));
  const boundaries = require(path.join(APP, 'defaults', 'boundaries.json'));
  const flooring = require(path.join(APP, 'defaults', 'flooring.json'));
  const S = require(path.join(ROOT, 'tools', 'make-showcase.js'));
  const house = require(path.join(ROOT, 'test', 'house', 'test-house.project.json'));
  const theme = themes.themes.frosted.plan;

  console.log('\n== light as data ==');

  {
    const Lighting = require(path.join(APP, 'lib', 'lighting'));
    const mix = (red, blue) => Lighting.roomLight([
      { colour: '#ff0000', on: true, output: { lumens: red } },
      { colour: '#0000ff', on: true, output: { lumens: blue } },
    ], 100);
    ok('the room mixes lamp colours in linear light, weighted by lumens',
      mix(100, 100).colour === 'rgb(188,0,188)' && mix(150, 50).colour === 'rgb(225,0,137)'
        && mix(100, 0).colour === 'rgb(255,0,0)' && mix(0, 0).colour === null
        && mix(100, 100).fc === mix(150, 50).fc);
  }

  const showcase = (hm, compositing, light, lampsOn) => {
    const when = new Date(`2026-09-21T${hm}:00Z`);
    const states = S.statesFor(Object.assign({}, S.STILL, { when }, lampsOn ? { lampsOn } : {}));
    return PS.build(S.project, S.floor, lib, theme, { states, boundaries, flooring, when, compositing, light, motion: true });
  };
  /* The test house at its darkest hour, every lamp on. */
  const lamps = {};
  for (const f of house.floors) {
    for (const it of PS.lightItems(f.items || [])) {
      if (typeof it.entity === 'string' && it.entity.startsWith('light.')) lamps[it.entity] = { state: 'on', attributes: { brightness: 200 } };
    }
  }
  const night = new Date(Date.UTC(2026, 8, 21, 23, 40));
  const testFloor = (f, compositing, light) => PS.build(house, f, lib, theme, { states: lamps, boundaries, flooring, when: night, compositing, light });

  /* The test house's ground floor with its glass wall and partition made tinted: the
   * tinted spill a lit room throws through it. */
  const tinted = (type) => {
    const p = JSON.parse(JSON.stringify(house));
    const f = p.floors.find((x) => x.id === 'ground');
    for (const b of f.boundaries) if (b.type === 'glass_full' || b.type === 'glass_partition') b.type = type;
    return [p, f];
  };
  const tintedFloor = (type, compositing, light) => { const [p, f] = tinted(type); return PS.build(p, f, lib, theme, { states: lamps, boundaries, flooring, when: night, compositing, light }); };

  const cases = [];
  for (const hm of ['08:00', '11:30', '15:30', '17:20', '19:15', '21:40']) {
    for (const comp of ['flat', undefined]) cases.push([`the demo house at ${hm}${comp ? ', flat' : ''}`, (light) => showcase(hm, comp, light)]);
  }
  for (const f of house.floors) {
    for (const comp of ['flat', undefined]) cases.push([`the test house's ${f.id} floor at night${comp ? ', flat' : ''}`, (light) => testFloor(f, comp, light)]);
  }
  for (const type of ['glass_tinted', 'glass_frosted', 'curtain_wall', 'polycarbonate']) {
    for (const comp of ['flat', undefined]) cases.push([`the test house's ground floor behind ${type}${comp ? ', flat' : ''}`, (light) => tintedFloor(type, comp, light)]);
  }

  /* ---- the SVG is untouched ---- */
  const differ = cases.filter(([, make]) => PS.toSvg(make()) !== PS.toSvg(make('both'))).map(([label]) => label);
  ok(`asking for the light as data as well changes no byte of the SVG (${cases.length} scenes)`, differ.length === 0, differ.join('; '));
  ok('and the default scene carries no light data', cases.every(([, make]) => make().light === undefined));

  /* ---- 'data' leaves the night and the tints out of the SVG ---- */
  {
    const s = showcase('21:40', 'flat', 'data');
    const ids = s.layers.defs.map((d) => (d.attrs && d.attrs.id) || '');
    ok('a data scene draws no scrim and no tint in its SVG', s.layers.scrim.length === 0 && s.layers.lampWash.length === 0);
    ok('and defines no light mask, field, tint or spill gradient',
      !ids.some((id) => /^fps(Lit|Field-|Tint-|Spill-)/.test(id)), ids.filter((id) => /^fps(Lit|Field-|Tint-|Spill-)/.test(id)).join(','));
    const lit = showcase('15:30', 'flat', 'data');
    const dayIds = lit.layers.defs.map((d) => (d.attrs && d.attrs.id) || '');
    ok('by day, a data scene draws no daylight in its SVG and defines none of its gradients or its blur',
      lit.layers.daylight.length === 0 && !dayIds.some((id) => /^fps(Sun-|Side-|DaySoft)/.test(id))
        && dayIds.some((id) => /^fpsZoneClip-/.test(id)), dayIds.filter((id) => /^fps(Sun-|Side-|DaySoft)/.test(id)).join(','));
    const kinds = lit.light.day ? lit.light.day.items.map((x) => x.kind) : [];
    ok('and hands the patches, the even fills and the softened side light back as data, in the SVG\'s order',
      kinds.includes('patch') && kinds.includes('fill') && kinds[kinds.length - 1] === 'soft'
        && kinds.indexOf('fill') > kinds.lastIndexOf('patch'), kinds.join(','));
    ok('and at night there is no daylight to hand back', s.light.day === null);
    const both = showcase('21:40', 'flat', 'both');
    ok('the data is the same whether or not the SVG is drawn too', JSON.stringify(both.light) === JSON.stringify(s.light));
    ok('a night scene has a night to draw', !!s.light.night && s.light.night.strength > 0.1 && /^#[0-9a-f]{6}$/i.test(s.light.night.colour),
      JSON.stringify(s.light.night));
    const day = showcase('11:30', 'flat', 'data', []);
    ok('and a noon with every lamp off has a far fainter one, and nothing cutting it',
      (!day.light.night || day.light.night.strength < s.light.night.strength / 3) && day.light.cuts.length === 0,
      JSON.stringify(day.light.night));
  }

  /* ---- tinted glass ---- */
  {
    const L = tintedFloor('glass_tinted', 'flat', 'data').light;
    const tint = boundaries.types.glass_tinted.tint;
    ok('a lit room behind tinted glass throws tinted spill through it, in a colour, not black',
      L.spill.length > 0 && L.spill.every((sp) => /^#[0-9a-f]{6}$/.test(sp.colour) && sp.colour !== '#000000'), JSON.stringify(L.spill.map((sp) => sp.colour)));
    /* The SVG writes it as rgb(); the data must say the same colour. */
    const svg = tintedFloor('glass_tinted', 'flat').layers.lampWash.filter((n) => n.boundaryType === 'glass_tinted');
    const hex = (c) => '#' + /rgb\((\d+),(\d+),(\d+)\)/.exec(c).slice(1).map((v) => (+v).toString(16).padStart(2, '0')).join('');
    ok('the same colour the SVG draws it in', svg.length === L.spill.length && svg.every((n, i) => hex(n.attrs['data-light']) === L.spill[i].colour),
      `${tint} ${svg.map((n) => n.attrs['data-light']).join(',')}`);
  }

  /* ---- neutral editing light ----
   * The editor's light to work by: no night, no sun patches, no light
   * through the windows, one even wash, the same at any hour; lamps still
   * tint so which are on stays plain. */
  {
    const neutral = (hm) => {
      const when = new Date(`2026-09-21T${hm}:00Z`);
      return PS.build(S.project, S.floor, lib, theme, { states: S.statesFor(Object.assign({}, S.STILL, { when })), boundaries, flooring, when,
        compositing: 'flat', lightMode: 'neutral', light: 'both' });
    };
    const at = ['08:00', '15:30', '21:40'].map(neutral);
    ok('neutral light draws no night and no sun patches or window light, at any hour',
      at.every((s) => s.layers.scrim.length === 0 && s.light.night === null
        && !s.layers.daylight.some((n) => n.tag === 'polygon' || (n.attrs && n.attrs.filter))
        && s.light.day.items.every((i) => i.kind === 'fill')));
    ok('just one even wash, the same at every hour', at.every((s) => PS.toSvg(s) === PS.toSvg(at[0]) || s.layers.daylight.map(PS.nodeToSvg).join() === at[0].layers.daylight.map(PS.nodeToSvg).join())
      && at[0].layers.daylight.length === 1);
    ok('and lamps that are on still tint their rooms', at[2].light.tints.length > 0 && at[2].layers.lampWash.length > 0);
  }

  /* Repeated renders of the same dashboard. Change states in place so that
   * accidentally comparing the HA objects by reference fails this test. */
  {
    const floor = structuredClone(S.floor);
    const window = floor.openings.find(o => o.type === 'window');
    window.covering = { type: 'blackout', entity: 'cover.shade' };
    const project = { ...S.project, floors: [floor], sun: { ...S.project.sun,
      weather: { entity: 'weather.outside' } } };
    const states = {
      'cover.shade': { state: 'open', attributes: { current_position: 100 } },
      'weather.outside': { state: 'sunny', attributes: {} },
      'light.demo_living': { state: 'off', attributes: { brightness: 180 } },
    };
    const options = { boundaries, flooring, states, light: 'both', compositing: 'flat',
      when: new Date('2026-09-21T15:30:00Z') };
    const build = (reuse) => PS.build(project, floor, lib, theme, { ...options, reuse });
    const matchesFresh = scene => {
      const fresh = PS.build(project, floor, lib, theme, options);
      return PS.toSvg(scene) === PS.toSvg(fresh)
        && JSON.stringify(scene.light) === JSON.stringify(fresh.light);
    };
    const mask = s => s.layers.defs.find(n => n.attrs?.id === 'fpsZone-' + window.room);
    const off = build(null);
    states['light.demo_living'].state = 'on';
    const on = build(off);
    ok('a lamp update reuses daylight and zone masks while updating lamp fields',
      on.layers.daylight.length && on.layers.daylight.every((n, i) => n === off.layers.daylight[i])
        && mask(on) && mask(off) === mask(on) && on.light.tints.length > off.light.tints.length && matchesFresh(on));
    states['cover.shade'].attributes.current_position = 27;
    const shaded = build(on);
    ok('partial shade travel recalculates daylight and the light passing through the opening',
      mask(shaded) !== mask(on) && shaded.layers.daylight[0] !== on.layers.daylight[0] && matchesFresh(shaded));
    states['weather.outside'].state = 'rainy';
    const wet = build(shaded);
    ok('a change in sky strength refreshes daylight without rebuilding the walls of light zones',
      mask(wet) === mask(shaded) && wet.layers.daylight[0] !== shaded.layers.daylight[0] && matchesFresh(wet));
    options.lighting = { zones: { spillFt: 3 } };
    const spill = build(wet);
    ok('a new spill distance updates zone masks even with unchanged openings',
      mask(spill) !== mask(wet) && matchesFresh(spill));
    options.when = night;
    const late = build(spill);
    ok('a night render clears the previous sun patches', !late.light.day && matchesFresh(late));
  }

  /* ---- the export's daylight blur ----
   * Its filter region used to be three times the plan each way; it is the
   * side lights' box with three deviations round it. */
  {
    const s = showcase('15:30', undefined);
    const f = s.layers.defs.find((d) => d.attrs && d.attrs.id === 'fpsDaySoft');
    const sd = f && f.children[0].attrs.stdDeviation;
    const g = s.layers.daylight.find((n) => n.attrs && n.attrs.filter === 'url(#fpsDaySoft)');
    const pts = g ? g.children.flatMap((c) => c.attrs.d.match(/-?[\d.]+/g).map(Number)) : [];
    const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
    const a = f && f.attrs;
    ok('the export blurs the side light over its own box and three deviations, not nine times the plan',
      !!a && a.x <= Math.min(...xs) - 3 * sd && a.y <= Math.min(...ys) - 3 * sd
        && a.x + a.width >= Math.max(...xs) + 3 * sd && a.y + a.height >= Math.max(...ys) + 3 * sd
        && a.width * a.height <= s.width * s.height, JSON.stringify(a));
  }

  /* ---- a night colour with its own alpha ----
   * The SVG multiplies rgba's alpha into the scrim's opacity, so the data's
   * strength carries it, and the colour itself is the rgb part. */
  {
    const rgbaTheme = Object.assign({}, theme, { nightScrim: 'rgba(5,9,18,0.8)' });
    const s = PS.build(S.project, S.floor, lib, rgbaTheme, { states: S.statesFor(Object.assign({}, S.STILL, { when: new Date('2026-09-21T21:40:00Z') })),
      boundaries, flooring, when: new Date('2026-09-21T21:40:00Z'), compositing: 'flat', light: 'both' });
    const rect = s.layers.scrim[0];
    ok('a night colour given as rgba() keeps its alpha: the canvas night is as strong as the SVG\'s',
      s.light.night.colour === '#050912' && Math.abs(s.light.night.strength - rect.attrs.opacity * 0.8) < 1e-12
        && rect.attrs.fill === 'rgba(5,9,18,0.8)', JSON.stringify(s.light.night));
  }

  /* ---- translucent theme colours ----
   * Every light colour is handed over opaque, its own alpha folded into the
   * strength or opacity, as the SVG applies it: an 8-digit night and an rgba
   * sun patch and wash. */
  {
    const tr = Object.assign({}, theme, { nightScrim: '#050912cc', sunBeam: 'rgba(255,243,196,0.5)', daylightWash: '#fff6d880' });
    const night = PS.build(S.project, S.floor, lib, tr, { states: S.statesFor(Object.assign({}, S.STILL, { when: new Date('2026-09-21T21:40:00Z') })),
      boundaries, flooring, when: new Date('2026-09-21T21:40:00Z'), compositing: 'flat', light: 'both' });
    const day = PS.build(S.project, S.floor, lib, tr, { states: S.statesFor(Object.assign({}, S.STILL, { when: new Date('2026-09-21T15:30:00Z') })),
      boundaries, flooring, when: new Date('2026-09-21T15:30:00Z'), compositing: 'flat', light: 'both' });
    const patchNode = day.layers.daylight.find((n) => n.tag === 'polygon');
    const fillNode = day.layers.daylight.find((n) => n.tag === 'path');
    const items = day.light.day.items;
    const patch = items.find((i) => i.kind === 'patch'), fill = items.find((i) => i.kind === 'fill');
    const side = items.find((i) => i.kind === 'soft').groups[0].shapes[0];
    const sideNode = day.layers.daylight.find((n) => n.attrs && n.attrs.filter).children[0];
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    ok('a translucent theme colour reaches the canvas opaque, its alpha in the strength or opacity, night and day',
      night.light.night.colour === '#050912' && near(night.light.night.strength, night.layers.scrim[0].attrs.opacity * 0xcc / 255)
        && patch.colour === '#fff3c4' && near(patch.opacity, patchNode.attrs.opacity * 0.5)
        && fill.colour === '#fff6d8' && near(fill.opacity, fillNode.attrs.opacity * 0x80 / 255)
        && side.colour === '#fff6d8' && near(side.opacity, sideNode.attrs.opacity * 0x80 / 255),
      JSON.stringify([night.light.night, patch.colour, patch.opacity, fill.colour]));
  }

  /* ---- a room wound the other way ----
   *
   * The zone mask fills its rooms as one path. A poly `part_of` room drawn
   * the other way round used to cancel the light where it overlapped its
   * primary (non-zero: +1 - 1 = 0); every outline in the mask is wound one
   * way now, as the canvas's are, and a room already wound that way is
   * written exactly as before. */
  {
    const prim = { id: 'a', name: 'A', shape: 'rect', rect: [0, 0, 12, 10] };
    const part = { id: 'b', name: 'B', shape: 'poly', part_of: 'a', points: [[8, 2], [8, 8], [18, 8], [18, 2]] };
    const p = { name: 'W', ppf: 20, origin: [0, 0], lighting: {}, floors: [{ id: 'f', name: 'F', extent: { w: 20, h: 12 },
      rooms: [prim, part], openings: [], boundaries: [], items: [] }] };
    const s = PS.build(p, p.floors[0], lib, theme, { boundaries, flooring, states: {}, light: 'both' });
    const mask = s.layers.defs.find((d) => d.attrs && d.attrs.id === 'fpsZone-a');
    const solid = mask && mask.children.find((c) => c.tag === 'path' && c.attrs.fill === '#fff');
    const subs = solid ? solid.attrs.d.split('Z').map((t) => (t.match(/-?[\d.]+/g) || []).map(Number)).filter((n) => n.length >= 6) : [];
    const areaOf = (n) => { let a = 0; for (let i = 0; i < n.length; i += 2) { const j = (i + 2) % n.length; a += n[i] * n[j + 1] - n[j] * n[i + 1]; } return a; };
    const rawArea = areaOf(part.points.flat().map((v) => v * 20));
    ok('a zone mask winds every room the same way, so an overlapping room wound the other way adds rather than cancels',
      rawArea < 0 && subs.length === 2 && subs.every((n) => areaOf(n) > 0), subs.map(areaOf).join(','));
    ok('and a room already wound that way is written exactly as before', !!solid && solid.attrs.d.startsWith('M 0 0 L 240 0 L 240 200 L 0 200 Z'));
  }

  /* ---- well formed ---- */
  const problems = [];
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const area = (pts) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  /* Winding matters only where outlines are unioned (zones, clips, rooms);
   * a single quad or a stroked band may go either way. */
  const checkPts = (where, pts, single) => {
    if (!Array.isArray(pts) || pts.length < 2 || !pts.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]))) {
      problems.push(`${where}: bad points`); return;
    }
    if (!single && pts.length > 2 && area(pts) < 0) problems.push(`${where}: wound the other way`);
  };
  const checkStops = (where, stops, endsAtZero) => {
    if (!Array.isArray(stops) || stops.length < 2) { problems.push(`${where}: no stops`); return; }
    for (let i = 0; i < stops.length; i++) {
      const [o, a] = stops[i];
      if (!finite(o) || !finite(a) || o < 0 || o > 1 || a < 0 || a > 1) problems.push(`${where}: stop ${i} out of range`);
      if (i && o < stops[i - 1][0]) problems.push(`${where}: stops out of order`);
    }
    if (endsAtZero && stops[stops.length - 1][1] !== 0) problems.push(`${where}: does not fade to nothing`);
  };
  const hexOk = (where, c) => { if (!/^#[0-9a-f]{6}$/.test(c)) problems.push(`${where}: colour ${c} is not #rrggbb`); };
  const checkShape = (where, sh, isCut) => {
    hexOk(where, sh.colour);
    if (!finite(sh.opacity) || sh.opacity < 0 || sh.opacity > 1) problems.push(`${where}: opacity`);
    if (sh.kind === 'band') {
      checkPts(where, sh.pts, true);
      if (!finite(sh.width) || sh.width <= 0) problems.push(`${where}: band width`);
    } else if (sh.kind === 'field') {
      if (![sh.cx, sh.cy, sh.rx, sh.ry, sh.rot].every(finite) || sh.rx <= 0 || sh.ry <= 0) problems.push(`${where}: ellipse`);
      checkStops(where, sh.stops, true);
    } else problems.push(`${where}: unknown kind ${sh.kind}`);
    if (isCut && !/^#0{3}(0{3})?$/.test(sh.colour)) problems.push(`${where}: a cut is not black`);
  };
  let scenes = 0, groups = 0;
  for (const [label, make] of cases) {
    const L = make('data').light;
    scenes++;
    if (!L || !finite(L.width) || !finite(L.height)) { problems.push(`${label}: no light`); continue; }
    for (const [kind, list] of [['cut', L.cuts], ['tint', L.tints]]) {
      list.forEach((g, i) => {
        groups++;
        const where = `${label} ${kind} ${i}`;
        if (g.hold === 'mask' || g.hold === 'solid') { if (!L.zones[g.zone]) problems.push(`${where}: zone ${g.zone} missing`); }
        else if (g.hold === 'room') { if (!L.rooms[g.room]) problems.push(`${where}: room ${g.room} missing`); }
        else if (g.hold !== null) problems.push(`${where}: hold ${g.hold}`);
        if (kind === 'cut' && g.hold === 'solid') problems.push(`${where}: a cut held by the outline alone`);
        g.shapes.forEach((sh, j) => checkShape(`${where}.${j}`, sh, kind === 'cut'));
      });
    }
    for (const [id, z] of Object.entries(L.zones)) {
      z.solid.forEach((pts, i) => checkPts(`${label} zone ${id} solid ${i}`, pts));
      z.lobes.forEach((lb, i) => {
        if (![lb.cx, lb.cy, lb.rx, lb.ry, lb.rot].every(finite)) problems.push(`${label} zone ${id} lobe ${i}`);
        checkStops(`${label} zone ${id} lobe ${i}`, lb.stops, true);
        if (lb.clip) lb.clip.forEach((pts, k) => checkPts(`${label} zone ${id} lobe ${i} clip ${k}`, pts));
      });
    }
    for (const [id, pts] of Object.entries(L.rooms)) checkPts(`${label} room ${id}`, pts);
    for (const [i, it] of ((L.day && L.day.items) || []).entries()) {
      const where = `${label} day ${i} ${it.kind}`;
      if (it.kind === 'patch') {
        hexOk(where, it.colour); checkPts(where, it.pts, true);
        if (!L.rooms[it.room]) problems.push(`${where}: room ${it.room} missing`);
        if (it.fade && ![...it.fade.from, ...it.fade.to].every(finite)) problems.push(`${where}: fade`);
        if (!finite(it.opacity) || it.opacity < 0 || it.opacity > 1) problems.push(`${where}: opacity`);
      } else if (it.kind === 'fill') {
        hexOk(where, it.colour); it.polys.forEach((q, k) => checkPts(`${where}.${k}`, q, true));
      } else if (it.kind === 'soft') {
        if (!finite(it.softPx) || it.softPx <= 0) problems.push(`${where}: softness`);
        for (const g of it.groups) {
          if (!L.zones[g.zone]) problems.push(`${where}: zone ${g.zone} missing`);
          for (const sh of g.shapes) { hexOk(where, sh.colour); checkPts(where, sh.pts, true); checkStops(where, sh.stops, true); }
        }
      } else problems.push(`${where}: unknown`);
    }
    if (L.night) hexOk(`${label} night`, L.night.colour);
    L.spill.forEach((sp, i) => {
      hexOk(`${label} spill ${i}`, sp.colour);
      checkPts(`${label} spill ${i}`, sp.pts, true);
      checkStops(`${label} spill ${i}`, sp.stops, true);
      if (![...sp.from, ...sp.to, sp.opacity].every(finite)) problems.push(`${label} spill ${i}: numbers`);
    });
    if (JSON.stringify(JSON.parse(JSON.stringify(L))) !== JSON.stringify(L)) problems.push(`${label}: not plain JSON`);
  }
  ok(`the light data is well formed (${scenes} scenes, ${groups} groups)`, problems.length === 0 && groups > 20,
    problems.slice(0, 6).join('; '));
};
