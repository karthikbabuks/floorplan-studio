'use strict';

const scene = require('../floorplan_studio/app/lib/plan-scene');
const shapes = require('../floorplan_studio/app/lib/shapes');
const library = require('../floorplan_studio/app/defaults/library.json');
const themes = require('../floorplan_studio/app/defaults/themes.json');
const boundaries = require('../floorplan_studio/app/defaults/boundaries.json');

function draw(key, variant, { lowDetail = false, motion = false, state = 'on', rot = 0, props = {}, attributes = {}, entity, theme = themes.themes.frosted.plan } = {}) {
  const [kind, type] = key.split('.');
  const t = library.types[key];
  const [w, h] = shapes.furnitureVariantSize(type, variant) || [t.defaults.w, t.defaults.h];
  const at = kind === 'device' ? [8, 8] : [8 - w / 2, 8 - h / 2];
  const item = { id: 'probe', kind, type, at, props: { variant, rot, ...(kind === 'furniture' ? { w, h } : {}), ...props } };
  if (kind === 'device') item.entity = type === 'ac' ? 'climate.test' : 'switch.test';
  if (entity) item.entity = entity;
  const floor = { id: 'f', extent: { w: 16, h: 16 }, items: [item], rooms: [] };
  const states = item.entity ? { [item.entity]: { state, attributes } } : {};
  const built = scene.build({ ppf: 20, floors: [floor] }, floor, library, theme,
    { boundaries, states, lowDetail, motion, light: 'data' });
  const nodes = kind === 'device' ? built.layers.markers : [...built.layers.furniture, ...built.layers.overDaylight];
  return { markup: nodes.map(scene.nodeToSvg).join(''), defs: scene.defsFor(built.layers.defs, [nodes]),
    size: Math.max(w, h) * 20, centre: built.projector.X(8), hits: scene.hitTargets(floor, library, built.projector, states) };
}

module.exports = function (ok) {
  // A wider extractor should not project farther into the room. Its back
  // edge meets the wall at the same physical distance at any plan scale.
  const hood = library.types['device.hood'];
  ok('wall hood keeps its rear rail flush when resized and rotated', [12, 24, 36].every(ppf => {
    const P = scene.makeProjector({ ppf });
    return [10, 26].every(size => {
      const props = { size, hoodDepth: 0.75 };
      const { rx, ry } = scene.markerExtent({ props }, hood, P);
      return rx === size && ry === P.S(0.375) && [0, 90, 180, 270].every(facing => {
        const nodes = shapes.marker('fan', 'caged', { device: 'hood', p: props, cx: 0, cy: ry,
          R: rx, RY: ry, facing, fill: '#eee', line: '#222', glyph: '#333', relief: true, unbound: true });
        return nodes.some(({ tag, attrs }) => tag === 'rect' && attrs.y === 0 && attrs.x === -size
          && attrs.width === 2 * size && attrs.height < 2 * ry
          && (!facing || attrs.transform === `rotate(${facing} 0 ${ry})`));
      });
    });
  }));
  const errors = [];
  const catalog = Object.entries(library.types).filter(([, t]) => ['device', 'furniture'].includes(t.kind));
  const plugged = catalog.filter(([, t]) => t.render.smartPlug);
  const badPlugs = [];
  for (const [key, t] of plugged) {
    for (const state of ['on', 'off', 'unavailable']) {
      for (const lowDetail of [true, false]) {
        const result = draw(key, t.render.variant, { state, lowDetail, motion: true, rot: 32,
          props: { smartPlug: true, cone: true }, entity: 'switch.outlet' });
        const power = state === 'unavailable' ? 'unknown' : state;
        if (!result.markup.includes(`data-outlet="${power}"`) || /fps-spin|NaN|undefined/.test(result.markup)
          || !result.hits.some(h => h.target === 'item' && h.id === 'probe')) badPlugs.push([key, state, lowDetail]);
      }
    }
  }
  ok(`all ${plugged.length} compatible smart-plug appliances show outlet power without simulating a running motor`,
    plugged.length >= 56 && !badPlugs.length, JSON.stringify(badPlugs.slice(0, 4)));
  for (const theme of [themes.themes.frosted.plan, themes.themes.blueprint.plan]) {
    const drawings = [new Map(), new Map()];
    for (const [key, t] of catalog) {
      const variant = t.render.variant || t.defaults?.variant;
      const rows = [false, true].map((lowDetail, i) => {
        const r = draw(key, variant, { theme, lowDetail, props: { cone: false } });
        const count = (r.markup.match(/<[a-z]/g) || []).length;
        if (!count || count > (lowDetail ? 24 : 52) || /NaN|Infinity|undefined|<filter/.test(r.markup)) {
          errors.push([key, 'drawing', count]);
        }
        for (const [, id] of r.markup.matchAll(/url\(#([^)]+)\)/g)) {
          if (lowDetail || !r.defs.some(d => d.attrs?.id === id)) errors.push([key, id]);
        }
        if (t.kind === 'device') {
          const previous = drawings[i].get(r.markup);
          if (previous) errors.push([key, 'same as', previous]);
          drawings[i].set(r.markup, key);
          if (!r.hits.some(h => h.target === 'item' && h.id === 'probe')) errors.push([key, 'no tap']);
        }
        return r;
      });
      if (JSON.stringify(rows[0].hits) !== JSON.stringify(rows[1].hits)) errors.push([key, 'tap geometry']);
    }
  }
  ok('stock devices have distinct drawings and the device and furniture catalogs fit both detail budgets',
    !errors.length, JSON.stringify(errors.slice(0, 8)));

  for (const name of ['curtain', 'blind', 'shutter', 'garage', 'gate_motor', 'skylight_cover']) {
    const key = 'device.' + name;
    const t = library.types[key];
    const cover = (state, position) => draw(key, t.render.variant, {
      state, attributes: { current_position: position },
    }).markup;
    ok(name + ' shows position, falls back to open/closed and keeps unavailable distinct',
      cover('open') === cover('open', 100) && cover('closed') === cover('closed', 0)
      && new Set([cover('closed'), cover('open', 25), cover('open', 65), cover('open'), cover('unavailable')]).size === 5
      && cover('unavailable', 0) === cover('unavailable') && cover('opening', -1) === cover('opening')
      && cover('opening') !== cover('open', 25)
      && !scene.stateOf(t, { state: 'closed' }).on && scene.stateOf(t, { state: 'open' }).on);
  }
  ok('a manually selected appliance look still overrides the stock face',
    draw('device.coffee', 'radiant').markup === draw('device.oven', 'radiant').markup);
  ok('a lock has distinct secure, open, moving, jammed and unknown indications', [false, true].every(lowDetail =>
    ['deadbolt', 'padlock'].every(variant => {
      const lock = state => draw('device.lock', variant, { state, lowDetail }).markup;
      return new Set(['locked', 'unlocked', 'locking', 'jammed', 'unknown'].map(lock)).size === 5
        && lock('unavailable') !== lock('locked') && lock('open') === lock('unlocked');
    })));
  const failures = [];
  for (const type of ['stairs', 'wc', 'bidet', 'basin', 'shower', 'bathtub', 'washer_unit', 'ac', 'washer']) {
    const device = type === 'ac' || type === 'washer';
    const key = (device ? 'device.' : 'furniture.') + type;
    const variants = device ? shapes.variantsOf(library.types[key].render.family) : shapes.furnitureVariantsOf(type);
    for (const variant of variants.length ? variants : [undefined]) {
      if (variant === 'dishwasher') continue;
      for (const rot of [0, 73]) {
        const rich = draw(key, variant, { rot });
        const low = draw(key, variant, { rot, lowDetail: true });
        if (!rich.markup || rich.markup === low.markup || /NaN|Infinity|undefined|<filter/.test(rich.markup + low.markup)
          || /url\(#fps(Bowl|Chrome|Lens|Surface|Fold)/.test(low.markup)
          || JSON.stringify(rich.hits) !== JSON.stringify(low.hits)) failures.push([type, variant, rot]);
        for (const [, id] of rich.markup.matchAll(/url\(#(fps\w+)\)/g)) {
          if (!rich.defs.some(d => d.attrs?.id === id)) failures.push([type, variant, id]);
        }
        if (device) for (const lowDetail of [false, true]) {
          const states = ['off', 'on', 'unavailable'].map(state => draw(key, variant, { rot, lowDetail, state }).markup);
          if (new Set(states).size !== 3 || states.some(s => s.includes('fps-spin'))) failures.push([type, variant, 'state']);
        }
      }
    }
  }
  ok('stairs, ceramics and appliances retain targets and resolve their finishes at both detail levels',
    !failures.length, JSON.stringify(failures.slice(0, 8)));
  const budgets = [];
  for (const [type, family] of [['ac', 'cool'], ['washer', 'laundry']]) {
    for (const variant of shapes.variantsOf(family)) for (const size of [5, 8.5, 26]) {
      for (const lowDetail of [false, true]) {
        const props = { size, d: size / 3, w: size / 10 };
        const { markup, hits } = draw('device.' + type, variant, { props, lowDetail });
        if ((markup.match(/<[a-z]/g) || []).length > (lowDetail ? 8 : 14)
          || /NaN|Infinity|undefined/.test(markup) || !hits.some(h => h.target === 'item' && h.id === 'probe')) {
          budgets.push([type, variant, size, lowDetail]);
        }
      }
    }
  }
  ok('appliance markers stay tappable and within the SVG node budget across sizes',
    !budgets.length, JSON.stringify(budgets.slice(0, 8)));
  const spinning = opts => draw('device.washer', 'frontload', { motion: true, ...opts }).markup.includes('fps-spin');
  ok('only a running washer in full detail with motion enabled animates the drum',
    spinning({}) && !spinning({ motion: false }) && !spinning({ state: 'off' }) && !spinning({ lowDetail: true }));
};
module.exports.draw = draw;
