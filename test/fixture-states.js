'use strict';
/* Every shipped lighting type in isolation, including the fittings that
 * are rare enough to be missing from both demo houses. */
const scene = require('../floorplan_studio/app/lib/plan-scene');
const shapes = require('../floorplan_studio/app/lib/shapes');
const library = require('../floorplan_studio/app/defaults/library.json');
const themes = require('../floorplan_studio/app/defaults/themes.json');
const boundaries = require('../floorplan_studio/app/defaults/boundaries.json');
const fixtures = Object.entries(library.types).filter(([, type]) => type.kind === 'fixture');

function draw(key, state, lowDetail, props = {}, theme = themes.themes.frosted.plan) {
  const item = { id: 'probe', at: [3, 3], room: 'r', kind: 'fixture', type: key.split('.')[1], entity: 'light.probe', props };
  const floor = { id: 'f', extent: { w: 6, h: 6 }, items: [item], rooms: [{ id: 'r', shape: 'rect', rect: [0, 0, 6, 6] }] };
  const st = { state, attributes: { brightness: 180, color_temp_kelvin: 2800 } };
  const states = { [item.entity]: st };
  const built = scene.build({ ppf: 20, floors: [floor] }, floor, library, theme,
    { boundaries, states, lowDetail, light: 'data', motion: false });
  const nodes = built.layers.markers;
  return { nodes, markup: nodes.map(scene.nodeToSvg).join(''), defs: scene.defsFor(built.layers.defs, [nodes]),
    centre: built.projector.X(3), hits: scene.hitTargets(floor, library, built.projector, states) };
}

module.exports = function (ok) {
  const store = require('../floorplan_studio/app/lib/store');
  const old = { types: {
    'fixture.flood': { render: { shape: 'disc', icon: 'bulb' } },
    'fixture.emergency': { render: { shape: 'disc', icon: 'sparkle' } },
  } };
  store.upgradeDoc('library', old);
  ok('legacy bulbs gain their distinctive icon and custom artwork is preserved',
    old.types['fixture.flood'].render.icon === 'flood' && old.types['fixture.emergency'].render.icon === 'sparkle');
  old.types['fixture.flood'].render.icon = 'bulb';
  store.upgradeDoc('library', old);
  ok('an explicit bulb selection survives a subsequent upgrade', old.types['fixture.flood'].render.icon === 'bulb');
  const bad = [];
  const glyphs = new Set();
  for (const [key, type] of fixtures) {
    if (type.render.shape === 'disc' && !type.render.family) glyphs.add(type.render.icon);
    const variants = type.render.family ? shapes.variantsOf(type.render.family) : [type.defaults.variant];
    for (const variant of variants) for (const size of [3, 16, 60]) {
      const props = { size, variant, rot: 27 };
      for (const low of [true, false]) {
        const rows = ['on', 'off', 'unavailable'].map(state => draw(key, state, low, props));
        const unique = new Set(rows.map(row => row.markup));
        if (unique.size !== 3 || rows.some(r => !r.markup || /NaN|Infinity|undefined/.test(r.markup)
          || /<filter|feGaussianBlur/.test(r.markup) || low && /fpsLens|fpsCushion|fpsSurface/.test(r.markup)
          || r.nodes.length > 40 || !r.hits.some(h => h.target === 'item' && h.id === 'probe'))) {
          bad.push([key, variant, size, low]);
        }
      }
    }
    const normal = draw(key, 'on', false), low = draw(key, 'on', true);
    if (JSON.stringify(normal.hits) !== JSON.stringify(low.hits)) bad.push([key, 'hit targets']);
  }
  ok('all stock disc fixtures have distinct glyphs', glyphs.size === fixtures.filter(([, t]) => t.render.shape === 'disc' && !t.render.family).length);
  ok('all fixture families distinguish on, off and unavailable at both detail levels within the node budget',
    !bad.length, JSON.stringify(bad.slice(0, 8)));
};
module.exports.draw = draw;
module.exports.fixtures = fixtures;
