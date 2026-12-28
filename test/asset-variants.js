'use strict';

const scene = require('../floorplan_studio/app/lib/plan-scene');
const shapes = require('../floorplan_studio/app/lib/shapes');
const library = require('../floorplan_studio/app/defaults/library.json');
const themes = require('../floorplan_studio/app/defaults/themes.json');
const boundaries = require('../floorplan_studio/app/defaults/boundaries.json');

function variants(t) {
  // The cove declares its looks only in props. Several furniture types share a shape.
  const options = t.props?.find(p => p.key === 'variant')?.options || [];
  const picker = t.kind === 'furniture' ? shapes.furnitureVariantsOf(t.render.shape)
    : shapes.variantsOf(t.render.family);
  return new Set([...options, ...picker, t.defaults?.variant, t.render.variant].filter(Boolean));
}

function draw(key, t, variant, lowDetail) {
  const props = variant ? { variant } : {};
  const item = { id: 'probe', kind: t.kind, type: key.split('.')[1], at: [8, 8], props };
  const rooms = [];
  if (t.kind === 'furniture') {
    const size = shapes.furnitureVariantSize(t.render.shape, variant);
    if (size) [props.w, props.h] = size;
    item.at = [8 - (props.w ?? t.defaults.w) / 2, 8 - (props.h ?? t.defaults.h) / 2];
  } else {
    item.entity = (t.domains?.[0] || 'switch') + '.probe';
    if (t.render.shape === 'perimeter') rooms.push({ id: 'r', shape: 'rect', rect: [0, 0, 16, 16] });
  }
  const floor = { id: 'f', extent: { w: 16, h: 16 }, items: [item], rooms };
  const states = item.entity ? { [item.entity]: { state: 'on', attributes: {} } } : {};
  const { layers, projector } = scene.build({ ppf: 20, floors: [floor] }, floor, library,
    themes.themes.frosted.plan, { boundaries, states, lowDetail, motion: false, light: 'data' });
  const nodes = t.kind === 'furniture' ? [...layers.furniture, ...layers.overDaylight] : layers.markers;
  const markup = nodes.map(scene.nodeToSvg).join('');
  if (!/<(path|rect|circle|ellipse|line|polyline|polygon|text)\b/.test(markup)) throw Error('empty drawing');
  const defs = scene.defsFor(layers.defs, [nodes]);
  const svg = markup + defs.map(scene.nodeToSvg).join('');
  if (/NaN|Infinity|undefined|\[object Object\]|\b(?:d|points)="\s*"|\s(?:r|rx|ry|width|height)="-/.test(svg)) {
    throw Error('malformed SVG');
  }
  for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) {
    if (!defs.some(d => d.attrs?.id === id)) throw Error('missing #' + id);
  }
  const hit = scene.hitTargets(floor, library, projector, states).find(h => h.target === 'item' && h.id === item.id);
  if (!hit || (t.render.shape === 'perimeter' && !hit.outline)
    || Object.values(hit.attrs).some(v => typeof v === 'number' && !Number.isFinite(v))) throw Error('invalid target');
  return JSON.stringify(hit);
}

module.exports = function (ok) {
  const catalog = Object.entries(library.types).filter(([, t]) => ['fixture', 'device', 'furniture'].includes(t.kind));
  const errors = [];
  let named = 0;
  for (const [key, t] of catalog) {
    const looks = variants(t);
    named += looks.size;
    // Exercise the implicit default separately, even if it has a named look.
    for (const variant of [undefined, ...looks]) {
      let target;
      for (const low of [false, true]) {
        try {
          const hit = draw(key, t, variant, low);
          if (low && target && hit !== target) throw Error('tap geometry changed');
          target = hit;
        } catch (err) {
          errors.push([key, variant || 'default', low ? 'low' : 'full', err.message]);
        }
      }
    }
  }
  ok(`${catalog.length} stock defaults and ${named} named looks draw with stable targets in ${2 * (catalog.length + named)} full/low detail scenes`,
    catalog.length >= 252 && !errors.length, JSON.stringify(errors.slice(0, 10)));
};
