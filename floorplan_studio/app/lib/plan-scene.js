/**
 * plan-scene.js — composes a floor into a flat SCENE DESCRIPTION.
 *
 * Returns primitives ({tag, attrs, text}), never DOM and never a string. Two
 * thin backends consume it: the editor turns primitives into live SVG elements
 * it can hit-test and drag, the exporter turns them into an SVG file. All the
 * geometry exists exactly once, so what you edit and what you export cannot
 * disagree.
 *
 * Composition order, and why:
 *
 *   sheet      the page
 *   flooring   per-room fill (pattern) + field texture, clipped to the room
 *   grid       editor only
 *   daylight   ambient wash + sun beams, UNDER everything physical, because
 *              daylight lands on the floor, not on the furniture
 *   boundaries walls / railings / grills, split into runs by openings
 *   openings   doors (live, if sensored), windows, arches
 *   furniture  real object outlines from shapes.js
 *   scrim      one flat dim over the whole plate, strongest at night
 *   lampWash   per-room artificial light, ABOVE the scrim — this is the layer
 *              that lifts a lit room back out of the dark
 *   glow       lamp pools, sized from each fitting's real wattage
 *   markers    device icons, always on top so they stay tappable
 *   labels     room names
 *
 * The scrim/lampWash pair is why turning a light on is legible from across the
 * room instead of needing a marker inspected. Daylight stays below the walls
 * because sun lands on the floor; lamplight sits above them because at night
 * you are looking at what is lit, not at what is there.
 *
 * Anything a type declares `aboveDaylight` for is lifted out of `furniture`
 * into `overDaylight` — solar panels are the case that matters: they are
 * near-black glass that stays dark *because* it is absorbing light, so washing
 * them with a sun patch is backwards.
 *
 * Runs unmodified in Node and the browser.
 */
(function (root, factory) {
  const api = factory(function req(name) {
    if (typeof module === 'object' && module.exports) return require('./' + name);
    const globals = { flooring: 'Flooring', shapes: 'Shapes', sun: 'SunModel', controls: 'Controls', lighting: 'Lighting' };
    return root[globals[name]];
  });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PlanScene = api;
}(typeof self !== 'undefined' ? self : this, function (req) {
  'use strict';

  let _F, _S, _Sun, _L;
  const Flooring = () => (_F = _F || req('flooring'));
  const Shapes = () => (_S = _S || req('shapes'));
  const Sun = () => (_Sun = _Sun || req('sun'));
  const Light = () => (_L = _L || req('lighting'));

  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const RAD = Math.PI / 180;

  /* Resolve a colour reference. '@token' looks up the theme; anything else is a
   * literal, so a one-off colour still works without inventing a token. */
  function colour(ref, theme, fallback) {
    if (ref === undefined || ref === null) return fallback;
    if (typeof ref === 'string' && ref[0] === '@') return theme[ref.slice(1)] || fallback;
    return ref;
  }

  function makeProjector(project) {
    const ppf = num(project.ppf, 22);
    const ox = (project.origin && project.origin[0]) || 0;
    const oy = (project.origin && project.origin[1]) || 0;
    return {
      ppf,
      X: (ft) => ox + ft * ppf, Y: (ft) => oy + ft * ppf, S: (ft) => ft * ppf,
      invX: (px) => (px - ox) / ppf, invY: (px) => (px - oy) / ppf,
    };
  }

  /* ---------------------------------------------------------- room geometry */

  /* An arc between two corners, as points.
   *
   * A point may be written `[x, y, r]`, where `r` bows the segment ARRIVING at
   * it into an arc of that radius — the sign picks which side it bows. That is
   * the whole notation: rooms are still a list of corners, and a curved wall is
   * one of them with a radius on it.
   *
   * It is FLATTENED here rather than carried through as a path command, because
   * every other thing the geometry does — hit-testing, wall runs, openings,
   * centroids, clip paths, the cove that traces the outline — is polygon
   * arithmetic. One flattening at the source keeps all of it working, and at
   * plan scale a dozen segments is a smooth curve. */
  function arcTo(a, b, r) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy);
    const R = Math.abs(r);
    /* A radius smaller than half the span cannot reach: draw the straight line
     * rather than an arc of imaginary radius. */
    if (!d || !isFinite(R) || R < d / 2 - 1e-9) return [[b[0], b[1]]];
    const h = Math.sqrt(Math.max(0, R * R - (d / 2) * (d / 2))) * (r < 0 ? -1 : 1);
    const cx = (a[0] + b[0]) / 2 + (-dy / d) * h;
    const cy = (a[1] + b[1]) / 2 + (dx / d) * h;
    const a0 = Math.atan2(a[1] - cy, a[0] - cx);
    let sweep = Math.atan2(b[1] - cy, b[0] - cx) - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const n = Math.max(2, Math.min(64, Math.ceil(Math.abs(sweep) / 0.16)));
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = a0 + sweep * (i / n);
      out.push([cx + R * Math.cos(t), cy + R * Math.sin(t)]);
    }
    return out;
  }

  /* Flattening is memoised on the points array itself: `roomPoints` is called
   * by hit-testing, edges, centroid and clipping, and re-flattening a curved
   * room on every one of those would be the most expensive thing here. */
  const flatCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function flattenOutline(points) {
    if (!points.some((p) => p.length > 2 && p[2])) return points;
    if (flatCache && flatCache.has(points)) return flatCache.get(points);
    const out = [];
    /* Which ORIGINAL corner each flattened point arrived at.
     *
     * Without this a curve loses its identity the moment it is flattened: a
     * bowed east wall becomes six short diagonal segments, none of which is
     * horizontal or vertical, so every one comes back with `wall: null`. A
     * boundary already on that wall then resolves to nothing and stops being
     * drawn — silently — and the wall picker cannot offer the wall at all,
     * which makes a curved wall a wall you can never give a treatment.
     *
     * Carried as a property on the array rather than a third element of each
     * point, because the third element already means something on the way IN
     * (the radius) and every reader indexes p[0] and p[1]. */
    const src = [];
    for (let i = 0; i < points.length; i++) {
      const prev = points[(i - 1 + points.length) % points.length];
      const p = points[i];
      if (p.length > 2 && p[2]) {
        for (const q of arcTo(prev, p, p[2])) { out.push(q); src.push(i); }
      } else { out.push([p[0], p[1]]); src.push(i); }
    }
    out.src = src;
    if (flatCache) flatCache.set(points, out);
    return out;
  }

  /* ------------------------------------------------ per-build geometry ----
   *
   * One build asks the same few questions of every room hundreds of times:
   * its corners, its edges, its box, whether a point is inside it, which of
   * its neighbours' edges lie along each of its own. Every one of those was
   * recomputed from scratch each time it was asked — a room's edges were
   * rebuilt for every opening on the floor, for every edge of every other
   * room, for every light zone — and `edgeRuns` walking every other room's
   * edges for each edge made the work grow with the square of the rooms.
   *
   * So while a build (or a hit-test) is running, the answers are kept on the
   * room object itself, by identity, in a cache that exists only for that
   * call. It cannot outlive it: the editor mutates rooms in place while they
   * are dragged, and the next build starts with nothing. Outside a build the
   * functions behave exactly as before and hand back fresh arrays. */
  let GEO = null;
  /* Where a scene keeps what a later build may reuse (see `reuse` in build). */
  const REUSE = typeof Symbol === 'function' ? Symbol('fpsReuse') : '__fpsReuse';
  const canWeak = typeof WeakMap === 'function';

  function withGeometry(fn) {
    if (GEO || !canWeak) return fn();
    GEO = {
      points: new WeakMap(), bbox: new WeakMap(), edges: new WeakMap(), centroid: new WeakMap(),
      along: new WeakMap(), openings: new WeakMap(), spans: new WeakMap(), exterior: new WeakMap(),
    };
    try { return fn(); } finally { GEO = null; }
  }

  function roomPoints(room) {
    if (GEO) {
      let pts = GEO.points.get(room);
      if (!pts) { pts = roomPointsOf(room); GEO.points.set(room, pts); }
      return pts;
    }
    return roomPointsOf(room);
  }

  function roomPointsOf(room) {
    if (room.shape === 'poly' && Array.isArray(room.points) && room.points.length > 2) {
      return flattenOutline(room.points);
    }
    const [x, y, w, h] = room.rect || [0, 0, 1, 1];
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }

  /* A polygon pulled inward by `d` feet, edge by edge — each edge offset along
   * its own inward normal and consecutive offsets intersected. Moving every
   * corner toward the centroid instead would inset a long thin room far more
   * across its width than along its length, which is exactly the room a cove
   * runs around. Degenerate corners fall back to the original point rather than
   * flying off to infinity. */
  function insetPolygon(points, d) {
    const n = points.length;
    if (n < 3 || !d) return points;
    const area = polygonArea(points);
    const sign = area < 0 ? -1 : 1;          // inward depends on winding
    const lines = [];
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = (dy / len) * sign, ny = (-dx / len) * sign;
      lines.push({ px: a[0] - nx * d, py: a[1] - ny * d, dx, dy });
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = lines[(i - 1 + n) % n], q = lines[i];
      const den = p.dx * q.dy - p.dy * q.dx;
      if (Math.abs(den) < 1e-9) { out.push(points[i]); continue; }
      const t = ((q.px - p.px) * q.dy - (q.py - p.py) * q.dx) / den;
      out.push([p.px + p.dx * t, p.py + p.dy * t]);
    }
    return out;
  }

  function polygonArea(points) {
    let a = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  }

  function roomBBox(room) {
    if (GEO) {
      let box = GEO.bbox.get(room);
      if (!box) { box = roomBBoxOf(room); GEO.bbox.set(room, box); }
      return box;
    }
    return roomBBoxOf(room);
  }

  function roomBBoxOf(room) {
    const pts = roomPoints(room);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, y0, x1 - x0, y1 - y0];
  }

  function roomCentroid(room) {
    if (GEO) {
      let c = GEO.centroid.get(room);
      if (!c) { c = roomCentroidOf(room); GEO.centroid.set(room, c); }
      return c.slice();
    }
    return roomCentroidOf(room);
  }

  function roomCentroidOf(room) {
    const pts = roomPoints(room);
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const f = x0 * y1 - x1 * y0;
      a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
    }
    if (Math.abs(a) < 1e-9) { const b = roomBBox(room); return [b[0] + b[2] / 2, b[1] + b[3] / 2]; }
    a *= 0.5;
    return [cx / (6 * a), cy / (6 * a)];
  }

  function pointInRoom(room, x, y) {
    const pts = roomPoints(room);
    /* Inside a build the box is already known, and a point outside it cannot
     * be inside the outline: above or below it no edge straddles the point's
     * y at all, and beyond either side every crossing lies on the same side
     * of it, which is an even count. The margin on x only keeps a crossing
     * computed a rounding error past the box from being skipped. */
    if (GEO) {
      const b = roomBBox(room);
      if (y < b[1] || y > b[1] + b[3]) return false;
      const m = 1e-9 * (1 + Math.abs(x));
      if (x < b[0] - m || x > b[0] + b[2] + m) return false;
    }
    /* Read by index, not destructured: destructuring is compiled for the one
     * or two kinds of point array it has seen, and a plan's corners are a mix
     * of whole and fractional feet — every build asks this some eight
     * thousand times, and the specialised version kept being thrown away. */
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const pi = pts[i], pj = pts[j];
      const xi = pi[0], yi = pi[1], xj = pj[0], yj = pj[1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /* First match wins: a room listed earlier and geometrically inside a larger
   * one (a pump alcove inside a car park) must beat its container. */
  function roomAt(floor, x, y) {
    for (const r of floor.rooms || []) if (pointInRoom(r, x, y)) return r;
    return null;
  }

  /* The room a room reports to, for part_of merging. */
  /* A light built into something else — a ceiling fan's light kit — is bound
   * on that thing as `props.light`, not drawn as a second marker parked on
   * top of it. One motor, one canopy, one place you tap; the lamp is part of
   * the fan.
   *
   * Everything that counts, lights or lists LIGHTS reads items through this:
   * it hands back the items as they are, plus one virtual fixture per built-in
   * light, standing where its host stands and carrying the host's lamp props.
   * So the room's lumens, its "2 of 5 on" chip, the plan header, the room
   * sheet's Lights tiles, the floor card's light phrase and the house counts
   * all see the fan's light without any of them knowing fans have lights.
   * The virtual item is never drawn as a marker and never hit-tested — the
   * host is. `builtInto` names it. */
  function lightItems(items) {
    const out = [];
    for (const it of items || []) {
      out.push(it);
      const p = it && it.props;
      if (!p || typeof p.light !== 'string' || !p.light || (it.kind || 'fixture') === 'fixture') continue;
      const lamp = {};
      for (const k of ['watt', 'count', 'efficacy', 'beam', 'kelvin', 'direct']) if (p[k] !== undefined) lamp[k] = p[k];
      out.push({
        id: `${it.id}~light`, kind: 'fixture', type: 'fan_light', at: it.at, room: it.room || null,
        entity: p.light, name: it.name ? `${it.name} light` : null, props: lamp, builtInto: it.id,
      });
    }
    return out;
  }

  function primaryRoom(floor, room) {
    if (!room || !room.part_of) return room;
    return (floor.rooms || []).find((r) => r.id === room.part_of) || room;
  }

  /* Every library key is `<kind>.<name>`, so an item that recorded its kind —
   * which every item the editor writes does — resolves on the first line. The
   * alias table below it is for items that predate that, or that came in from a
   * spec using an older name. Kind-scoped aliases are consulted before bare
   * ones, and a bare name two kinds both claim (`solar`, `water`) is absent
   * from the table on purpose: guessing which was meant is precisely the bug
   * the kind field exists to prevent. */
  function resolveType(library, item) {
    const types = (library && library.types) || {};
    const aliases = (library && library.aliases) || {};
    const name = item.type;
    if (!name) return null;
    if (item.kind) {
      const scoped = item.kind + '.' + name;
      if (types[scoped]) return types[scoped];
      if (aliases[scoped] && types[aliases[scoped]]) return types[aliases[scoped]];
    }
    if (types[name]) return types[name];
    if (aliases[name] && types[aliases[name]]) return types[aliases[name]];
    return null;
  }

  /* What a marker IS, as opposed to what it is doing: the tank's 5000 litres,
   * the inverter's 5 kW, the projector's 120-inch screen. A dozen properties
   * across the library were countable, editable and read by nothing at all —
   * a settings form full of fields that do nothing, which is the failure this
   * codebase has already written down four times.
   *
   * Which properties are worth saying is DATA: a prop declares `spec` (a unit
   * suffix, or `true` for a bare word) and it joins the line. A list of keys
   * in here instead would be the copy that goes stale the first time a type
   * gains a rating. */
  function specLine(type, item) {
    if (!type || !Array.isArray(type.props)) return '';
    const own = (item && item.props) || {};
    const def = type.defaults || {};
    const bits = [];
    for (const p of type.props) {
      if (!p.spec) continue;
      const v = own[p.key] !== undefined ? own[p.key] : def[p.key];
      if (v === undefined || v === null || v === '') continue;
      /* Zero is not a specification. "0 kW" and "0 ft throw" — the value a
       * projector throw carries when the thing is a television — say nothing
       * a reader wants, and a line of them says less than no line. */
      if (typeof v === 'number' && (!isFinite(v) || v === 0)) continue;
      if (p.spec === true) { bits.push(String(v)); continue; }
      bits.push(/^[°%]/.test(p.spec) ? `${v}${p.spec}` : `${v} ${p.spec}`);
    }
    return bits.join(' · ');
  }

  /* ------------------------------------------------------------- boundaries */

  /* Each room edge as a 1-D interval so overrides and openings can be applied
   * by interval arithmetic rather than by special-casing each shape. */
  function roomEdges(room) {
    if (GEO) {
      let edges = GEO.edges.get(room);
      if (!edges) { edges = roomEdgesOf(room); GEO.edges.set(room, edges); }
      return edges;
    }
    return roomEdgesOf(room);
  }

  function roomEdgesOf(room) {
    const pts = roomPoints(room);
    const box = roomBBox(room);
    const winding = polygonArea(pts) < 0 ? -1 : 1;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const edgeLen = Math.hypot(dx, dy) || 1;
      /* Screen coordinates grow downward. For the usual clockwise outline the
       * room is on the segment's right; reversed outlines put it on the left.
       * Carry the geometric inward normal so wall bodies do not have to guess
       * it from n/e/s/w and reversed polygon order cannot flip the result. */
      const inward = [-dy / edgeLen * winding, dx / edgeLen * winding];
      const horizontal = Math.abs(a[1] - b[1]) < 1e-6;
      const vertical = Math.abs(a[0] - b[0]) < 1e-6;
      /* Which original corner this segment belongs to. For a straight outline
       * that is just its own index; for a curve it is the corner the arc was
       * bowed toward, so every segment of one bowed wall shares a source. */
      const src = pts.src ? pts.src[(i + 1) % pts.length] : i;
      if (!horizontal && !vertical) {
        /* A segment of a curve is still part of a WALL, and the wall it is part
         * of is the straight chord between the two original corners. Classify
         * that instead, so a bowed east wall still answers to "east" and keeps
         * whatever treatment it was given. */
        let wall = null;
        const srcPts = room.points;
        if (srcPts && srcPts.length) {
          const p1 = srcPts[(src - 1 + srcPts.length) % srcPts.length], p2 = srcPts[src];
          if (p1 && p2) {
            if (Math.abs(p1[1] - p2[1]) < 1e-6) wall = Math.abs(p1[1] - box[1]) < 1e-6 ? 'n' : 's';
            else if (Math.abs(p1[0] - p2[0]) < 1e-6) wall = Math.abs(p1[0] - box[0]) < 1e-6 ? 'w' : 'e';
          }
        }
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        out.push({ a, b, wall, diagonal: true, curved: !!(pts.src), src, index: i,
          horizontal: false, fixed: null, lo: 0, hi: segLen, inward });
        continue;
      }
      const wall = horizontal
        ? (Math.abs(a[1] - box[1]) < 1e-6 ? 'n' : 's')
        : (Math.abs(a[0] - box[0]) < 1e-6 ? 'w' : 'e');
      const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
      const hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
      const fixed = horizontal ? a[1] : a[0];
      out.push({ a, b, wall, horizontal, lo, hi, fixed, index: i, src, inward });
    }
    return out;
  }

  /* Outward normal of an edge, in SCREEN degrees clockwise from up. */
  const WALL_NORMAL = { n: 0, e: 90, s: 180, w: 270 };

  /* Which way an edge faces, outward, in the same degrees.
   *
   * A straight wall faces its compass letter, as it always has. An angled or
   * curved one does not have a letter of its own — a 45° wall is filed under
   * one of its neighbours', and a bowed wall's segments under the chord's —
   * so a window there threw its sun patch, and a door swung its leaf, as if
   * the wall were square to the compass. Those use the edge's own normal,
   * which follows the outline's winding. */
  function outwardDeg(edge, letter) {
    if (edge && edge.diagonal && edge.inward) {
      return (Math.atan2(-edge.inward[0], edge.inward[1]) / RAD + 360) % 360;
    }
    return WALL_NORMAL[letter] ?? 0;
  }

  /* A position along an edge. Axis-aligned edges measure in plan coordinates —
   * `t` IS the x or the y — which is what makes an opening's `at` an absolute
   * number. A curve segment has no single axis, so it measures from its own
   * start instead and is parameterised 0..length. */
  function pointOn(edge, t) {
    if (edge.diagonal) {
      const len = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]) || 1;
      const k = clamp(t, 0, len) / len;
      return [edge.a[0] + (edge.b[0] - edge.a[0]) * k, edge.a[1] + (edge.b[1] - edge.a[1]) * k];
    }
    return edge.horizontal ? [t, edge.fixed] : [edge.fixed, t];
  }

  /* Nearest point on a closed run, plus the run's direction there. A marker is
   * still the user's placement handle; `placement: "run"` merely projects its
   * visible affordance onto the line it operates, so the plan never shows a
   * detached button floating beside a cove. */
  function closestPointOnLoop(points, x, y) {
    let best = null;
    for (let i = 0; i < (points || []).length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const ll = dx * dx + dy * dy;
      const t = ll ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / ll, 0, 1) : 0;
      const px = a[0] + dx * t, py = a[1] + dy * t;
      const d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (!best || d2 < best.d2) best = { x: px, y: py, angle: Math.atan2(dy, dx) / RAD, d2 };
    }
    return best;
  }

  /* WHICH edge does this opening sit on?
   *
   * `wall` is a letter, and a letter is not unique: an L-shaped room has six
   * edges and only four letters, so two of them are `e` and two are `s`. Every
   * place that resolved an opening picked `edges.find(e => e.wall === ...)` —
   * the FIRST match — while the code that cut the hole in the wall matched by
   * letter and so cut BOTH. The result was a gap in a wall with no door in it.
   *
   * `edge` (an index) addresses one exactly, the same way a boundary already
   * could. Falling back to the letter keeps every existing plan working. */
  function openingEdgeOf(room, op) {
    const edges = roomEdges(room);
    if (op.edge !== undefined && op.edge !== null) {
      return edges.find((e) => e.index === op.edge) || null;
    }
    return edges.find((e) => e.wall === op.wall) || null;
  }

  /* How far apart two rooms' edges may be and still be ONE wall, in feet.
   *
   * Rooms are drawn by hand, and a corner dragged to 10.01 instead of 10 is a
   * room a quarter of an inch off its neighbour, not a second wall. Matching to
   * a millionth of a foot grew a second wall beside the first with a sliver of
   * floor between them. Two hundredths of a foot is well under anything a plan
   * means on purpose and well over a slip of the mouse at any useful zoom. */
  const WALL_TOL = 0.02;
  /* Two directions this close to parallel (sine of the angle) are one line,
   * provided their ends also sit within WALL_TOL of it. */
  const PARALLEL_SIN = 0.01;

  const vsub = (p, q) => [p[0] - q[0], p[1] - q[1]];
  const vadd = (p, q) => [p[0] + q[0], p[1] + q[1]];
  const vmul = (p, k) => [p[0] * k, p[1] * k];
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const vcross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const vlen = (a) => Math.hypot(a[0], a[1]);
  const vunit = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };

  /* Where a point falls along an edge, in that edge's own measure — the
   * inverse of `pointOn`. */
  function paramOn(edge, pt) {
    if (edge.diagonal) return vdot(vsub(pt, edge.a), vunit(vsub(edge.b, edge.a)));
    return edge.horizontal ? pt[0] : pt[1];
  }

  /* Do two straight segments lie along one line (within WALL_TOL) and share
   * more than WALL_TOL of it? Touching end to end is not sharing. */
  function segmentsCoincide(a0, a1, b0, b1) {
    const da = vsub(a1, a0), db = vsub(b1, b0);
    const la = vlen(da), lb = vlen(db);
    if (la < 1e-9 || lb < 1e-9) return false;
    const ua = [da[0] / la, da[1] / la], ub = [db[0] / lb, db[1] / lb];
    if (Math.abs(vcross(ua, ub)) > PARALLEL_SIN) return false;
    if (Math.abs(vcross(ua, vsub(b0, a0))) > WALL_TOL || Math.abs(vcross(ua, vsub(b1, a0))) > WALL_TOL) return false;
    if (Math.abs(vcross(ub, vsub(a0, b0))) > WALL_TOL || Math.abs(vcross(ub, vsub(a1, b0))) > WALL_TOL) return false;
    const s0 = vdot(vsub(b0, a0), ua), s1 = vdot(vsub(b1, a0), ua);
    return Math.min(la, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1)) > WALL_TOL;
  }

  /* Do two rooms' edges describe the same physical wall? Same line, within
   * WALL_TOL, and a real overlap.
   *
   * An angled or curved edge is measured from its own start, so its `lo`/`hi`
   * say nothing about where it is; those are compared as segments. (Compared
   * by `lo`/`hi` like the straight ones, every angled edge on the floor used to
   * "coincide" with every other, and one room's window cut a hole in another
   * room's unrelated angled wall.) */
  function edgesCoincide(a, b) {
    if (!a || !b) return false;
    if (a.diagonal || b.diagonal) return segmentsCoincide(a.a, a.b, b.a, b.b);
    if (!!a.horizontal !== !!b.horizontal) return false;
    if (Math.abs(a.fixed - b.fixed) > WALL_TOL) return false;
    return Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > WALL_TOL;
  }

  /* Every opening that interrupts this edge — the room's own, and the
   * neighbour's where the two rooms share the wall.
   *
   * A door between two rooms belongs to exactly one of them. Without the second
   * half of this, the other room drew its wall straight across the doorway
   * (proved: room B emitted one unbroken run over room A's window) and its
   * light zone had no way through, so a lamp lit one direction only. Which side
   * an opening happens to be filed under is bookkeeping; the hole in the wall
   * is physical and belongs to both. */
  function openingsOnEdge(floor, room, edge) {
    const out = [];
    for (const { op, owner, oe } of placedOpenings(floor)) {
      if (owner.id === room.id) { if (oe.index === edge.index) out.push(op); }
      else if (edgesCoincide(oe, edge)) {
        /* A straight edge measures in plan coordinates, so the neighbour's `at`
         * already means the same place on this edge. An angled one measures
         * from its own start, which is the neighbour's END when the two rooms
         * wind opposite ways round their shared wall — so carry the opening
         * across as the stretch of THIS edge it covers. */
        if (!oe.diagonal && !edge.diagonal) out.push(op);
        else {
          const at = num(op.at, oe.lo), w = num(op.w, 2.5);
          const t0 = paramOn(edge, pointOn(oe, at)), t1 = paramOn(edge, pointOn(oe, at + w));
          out.push(Object.assign({}, op, { at: Math.min(t0, t1), w: Math.abs(t1 - t0) }));
        }
      }
    }
    return out;
  }

  /* Every wall opening on the floor with the room it is filed under and the
   * edge it sits on — once per build, rather than once per edge asked about. */
  function placedOpenings(floor) {
    let list = GEO ? GEO.openings.get(floor) : null;
    if (list) return list;
    list = [];
    for (const op of floor.openings || []) {
      if (op.overhead) continue;
      const owner = (floor.rooms || []).find((r) => r.id === op.room);
      if (!owner) continue;
      const oe = openingEdgeOf(owner, op);
      if (!oe) continue;
      list.push({ op, owner, oe });
    }
    if (GEO) GEO.openings.set(floor, list);
    return list;
  }

  /* The axis-aligned edges of OTHER rooms lying along this one, in floor
   * order. Depends only on geometry, so a build works it out once per edge. */
  function coincidentEdges(edge, room, floor) {
    const memo = GEO ? GEO.along.get(edge) : null;
    if (memo && memo.room === room && memo.floor === floor) return memo.list;
    const list = [];
    for (const other of floor.rooms || []) {
      if (other === room) continue;
      for (const candidate of roomEdges(other)) {
        if (candidate.diagonal || !edgesCoincide(edge, candidate)) continue;
        list.push(candidate);
      }
    }
    if (GEO) GEO.along.set(edge, { room, floor, list });
    return list;
  }

  /* Cut an edge into runs. Overrides set a boundary type over a sub-range;
   * openings remove a range entirely (they are drawn by the opening layer). */
  function edgeRuns(edge, room, floor, defaults, exteriorAt) {
    const runs = [];
    for (const { from, to, ov } of edgeSpans(edge, room, floor)) {
      const probe = { from, to };
      const exterior = typeof exteriorAt === 'function' ? !!exteriorAt(probe) : !!exteriorAt;
      runs.push({ from, to, exterior, explicit: !!ov,
        type: (ov && ov.type) || (exterior ? defaults.exterior : defaults.interior),
        props: (ov && ov.props) || null });
    }
    return runs;
  }

  /* The geometric half of `edgeRuns`: where the edge is cut, which stretches
   * are holes, and which override covers each of the rest. None of it depends
   * on the caller's idea of "exterior", so a build works it out once per edge
   * however many of its passes ask. */
  function edgeSpans(edge, room, floor) {
    const memo = GEO ? GEO.spans.get(edge) : null;
    if (memo && memo.room === room && memo.floor === floor) return memo.spans;
    const spans = edgeSpansOf(edge, room, floor);
    if (GEO) GEO.spans.set(edge, { room, floor, spans });
    return spans;
  }

  function edgeSpansOf(edge, room, floor) {
    const marks = [{ at: edge.lo }, { at: edge.hi }];
    const overrides = (floor.boundaries || []).filter((b) =>
      b.room === room.id && (b.wall === edge.wall || b.edge === edge.index || b.edge === edge.src));
    for (const o of overrides) {
      marks.push({ at: clamp(num(o.from, edge.lo), edge.lo, edge.hi) });
      marks.push({ at: clamp(num(o.to, edge.hi), edge.lo, edge.hi) });
    }
    const holes = openingsOnEdge(floor, room, edge);
    for (const o of holes) {
      marks.push({ at: clamp(num(o.at, edge.lo), edge.lo, edge.hi) });
      marks.push({ at: clamp(num(o.at, edge.lo) + num(o.w, 2.5), edge.lo, edge.hi) });
    }
    /* A neighbour may share only PART of this edge. Its endpoints are real
     * geometry cuts: the shared stretch stays centred, while the exposed
     * stretches on either side fill inward. Without these marks one probe at
     * the whole edge's midpoint decided all three stretches together. */
    if (!edge.diagonal) for (const candidate of coincidentEdges(edge, room, floor)) {
      marks.push({ at: Math.max(edge.lo, candidate.lo) });
      marks.push({ at: Math.min(edge.hi, candidate.hi) });
    }
    const cuts = [...new Set(marks.map((m) => Math.round(m.at * 10000) / 10000))].sort((a, b) => a - b);

    const spans = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const from = cuts[i], to = cuts[i + 1];
      if (to - from < 1e-4) continue;
      const mid = (from + to) / 2;
      if (holes.some((o) => mid > num(o.at, 0) && mid < num(o.at, 0) + num(o.w, 2.5))) continue;
      const ov = overrides.find((o) => mid >= num(o.from, edge.lo) && mid <= num(o.to, edge.hi));
      spans.push({ from, to, ov });
    }
    return spans;
  }

  /* Light times material: what a lamp's colour becomes after crossing a tinted
   * surface. Multiplied per channel, which is how a filter actually works — a
   * warm lamp behind blue-green glass comes out muted and cool, not simply
   * repainted in the glass's colour. Anything unparseable falls back to the
   * light's own colour, because a bad tint should not blank the wash. */
  function mixColour(light, tintCol) {
    const rgb = (s) => {
      if (!s || typeof s !== 'string') return null;
      let m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
      if (m) return [+m[1], +m[2], +m[3]];
      m = /^#([0-9a-f]{6})/i.exec(s.trim());
      if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
      m = /^#([0-9a-f]{3})$/i.exec(s.trim());
      if (m) return [0, 1, 2].map((i) => parseInt(m[1][i] + m[1][i], 16));
      return null;
    };
    const a = rgb(light), b = rgb(tintCol);
    if (!a) return light;
    if (!b) return light;
    return `rgb(${a.map((v, i) => Math.round((v * b[i]) / 255)).join(',')})`;
  }

  /* Any colour the scene writes — '#rgb', '#rrggbb', 'rgb()', 'rgba()',
   * 'hsl()' — as '#rrggbb', for `scene.light`, whose canvas reads hex. A
   * colour it cannot read is left as it is. */
  function hexColour(c) {
    if (typeof c !== 'string') return c;
    /* Always opaque: a colour's own alpha is folded into its strength or
     * opacity by the caller (alphaOf), never left in the colour. */
    const t = c.trim();
    let m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(t);
    if (m) return '#' + m[1].toLowerCase();
    m = /^#([0-9a-f]{3})[0-9a-f]?$/i.exec(t);
    if (m) return '#' + m[1].split('').map((x) => x + x).join('').toLowerCase();
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(t);
    const rgb = m ? [+m[1], +m[2], +m[3]] : Light().parseColour(t.replace(/^hsla\(/i, 'hsl('));
    if (!rgb) return c;
    return '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }

  /* A colour's own alpha: rgba()/hsla()'s fourth number, '#rrggbbaa', else 1. */
  function alphaOf(c) {
    if (typeof c !== 'string') return 1;
    const t = c.trim();
    let m = /^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,\s*([\d.]+)(%?)\s*\)$/i.exec(t);
    if (m) return clamp(m[2] ? +m[1] / 100 : +m[1], 0, 1);
    m = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(t);
    if (m) return parseInt(m[1], 16) / 255;
    m = /^#[0-9a-f]{3}([0-9a-f])$/i.exec(t);
    return m ? parseInt(m[1] + m[1], 16) / 255 : 1;
  }

  /* How a pool of lamp light falls off from its centre.
   *
   * Two stops — full at the centre, nothing at the rim — is a LINEAR ramp, and
   * a linear ramp reads as a flat disc with a soft edge: the eye picks out where
   * it stops. Light on a floor falls away steeply near the fitting and then
   * trails off, which is what these stops approximate. Shared by every pool, so
   * a spot, a tube and a pendant fade the same way. */
  const GLOW_STOPS = [[0, 0.9], [0.18, 0.76], [0.4, 0.48], [0.62, 0.24], [0.82, 0.08], [1, 0]];

  /* One gradient per COLOUR, not per lamp. A pool is drawn in the light the
   * lamp is actually giving out — a magenta foyer spot throws magenta — and a
   * house of warm-white downlights still shares one definition. */
  function glowGradient(colourStr, fallback) {
    const rgb = Light().parseColour(colourStr) || Light().parseColour(fallback) || [255, 200, 140];
    const hex = rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
    return { id: `fpsGlow-${hex}`, colour: `#${hex}` };
  }

  function glowGradientNode(g) {
    return {
      tag: 'radialGradient', attrs: { id: g.id },
      children: GLOW_STOPS.map(([o, a]) => ({
        tag: 'stop', attrs: { offset: `${Math.round(o * 100)}%`, 'stop-color': g.colour, 'stop-opacity': a },
      })),
    };
  }

  /* Every run on a room's edges that light actually gets through.
   *
   * A boundary type has carried a `transmission` from the beginning — a glass
   * railing is 0.85, a grill or a louvre something in between, an `open_edge`,
   * `threshold` or `stepdown` a full 1 — and until now nothing read it. Only
   * `floor.openings` fed the daylight model and the light zones, so a balcony
   * walled in glass got no daylight through it, and a car park split into four
   * rects by invisible lines had light stop dead at each one.
   *
   * That is the same mistake as a property nothing renders: the number was
   * declared, documented and dead. This turns it into the one thing the two
   * light models already understand — an aperture with an area and a
   * transmission — so a glass wall, a grill, an open edge and a window stop
   * being four cases and become one.
   *
   * A solid wall is transmission 0 and drops out here, which is why an existing
   * plan that declares no boundaries behaves exactly as it did.
   */
  function transmissiveRuns(room, floor, bDoc, defaults, edgeIsExterior) {
    const out = [];
    for (const edge of roomEdges(room)) {
      if (edge.diagonal) continue;
      for (const run of edgeRuns(edge, room, floor, defaults,
        candidate => edgeIsExterior(edge, candidate))) {
        const def = (bDoc.types || {})[run.type] || {};
        const t = clamp(num(def.transmission, 0), 0, 1);
        if (t <= 0.02) continue;
        const width = run.to - run.from;
        if (width < 1e-4) continue;
        out.push({
          edge,
          from: run.from,
          to: run.to,
          width,
          /* How tall the gap is. A railing declares its own height; anything
           * that does not is treated as a full-height opening, which is what an
           * unwalled edge actually is. */
          height: num(def.heightFt, 7),
          transmission: t,
          type: run.type,
          /* Whether this run is a BARRIER at all. A glass wall, a grill or a
           * railing encloses, so the sun can shaft through it and land on the
           * floor. An `open_edge`, `threshold` or `stepdown` is the absence of
           * a barrier — there is nothing for a beam to come through, and a car
           * park cut into rectangles by invisible lines would otherwise throw a
           * sunbeam at every one of them. Both kinds still let light in; only
           * the enclosing kind casts a shaft. */
          encloses: def.encloses !== false,
          /* What light BECOMES on the way through. A material's own colour,
           * so it sits beside `transmission` rather than in `render`: both
           * light models read it, and neither reads `render`. Tinted glass
           * throws a blue-green wash into the next room; clear glass has no
           * tint and throws the lamp's own colour, unchanged. */
          tint: def.tint || null,
        });
      }
    }
    return out;
  }

  /* ------------------------------------------------------------- the walls ---
   *
   * A wall is not an object in a plan; it is where rooms' edges are. Each room
   * says what its own edges are made of (`edgeRuns`), and two rooms that share
   * a wall each say it. Drawn as each room said it, a shared wall was drawn
   * twice — heavier than an outside wall, doubled where it was glass, and both
   * at once where the two rooms disagreed — and each run was its own
   * rectangle, so outside corners were notched, T-junctions seamed and a curve
   * was a row of wedges with gaps between them.
   *
   * So a build works the walls out once, as walls:
   *
   *   1. every room's runs, exactly as before, with what each one wants to be;
   *   2. edges along one line (within WALL_TOL) are one wall, and each stretch
   *      of it is drawn by ONE run: an explicitly set type over a default, a
   *      default exterior wall over a default partition, otherwise the room
   *      listed first. Two explicit settings that disagree are reported as a
   *      `wall-conflict` warning, because one of them is no longer drawn;
   *   3. a wall is split where another wall's end meets its side, and straight
   *      continuations of one wall are joined back into one piece;
   *   4. at every node the ends are fitted together: a mitre at a corner, a
   *      flat butt where a wall runs straight through, a stem trimmed to the
   *      face of the wall it meets, and the middle of a Y filled;
   *   5. each paint is ONE path and each kind of line ONE path, however many
   *      walls use it — a house's walls are a handful of nodes, not hundreds.
   *
   * Only DRAWING changes here. The runs the light models, the openings and the
   * taps read (`edgeRuns`, `transmissiveRuns`) are computed exactly as before.
   */

  /* Two ends this close to opposite (cosine of 0.5°) are one wall running
   * straight through a node rather than a corner. */
  const THROUGH_COS = Math.cos(0.5 * RAD);

  /* A stable text for a value, so that two rooms writing the same props in a
   * different key order are not reported as disagreeing. */
  function stableJson(v) {
    if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  }
  const runKey = (run) => `${run.type}|${stableJson(run.props || null)}`;

  /* Which of two runs claiming the same stretch of wall draws it. */
  function wallPrecedence(a, b) {
    return (b.run.explicit - a.run.explicit) || (b.run.exterior - a.run.exterior) || (a.rec.ri - b.rec.ri);
  }

  /* 1. What every room says about each of its edges: the runs it would draw,
   * and the stretches its openings (and its neighbours' openings on the wall
   * they share) cut out. The decisions are the ones each room always made —
   * which runs are seams inside one logical room, which fill inward. */
  function wallRecords(floor, defaults, exteriorAt) {
    const out = [];
    (floor.rooms || []).forEach((room, ri) => {
      for (const edge of roomEdges(room)) {
        if (vlen(vsub(edge.b, edge.a)) < 1e-6) continue;
        const rec = { room, ri, edge, holes: [], cands: [] };
        for (const o of openingsOnEdge(floor, room, edge)) {
          const from = clamp(num(o.at, edge.lo), edge.lo, edge.hi);
          const to = clamp(num(o.at, edge.lo) + num(o.w, 2.5), edge.lo, edge.hi);
          if (to - from > 1e-4) rec.holes.push([from, to]);
        }
        for (const run of edgeRuns(edge, room, floor, defaults, (c) => exteriorAt(edge, c))) {
          const beyond = roomBeyondEdge(floor, edge, run);
          /* A seam between two rects of the SAME logical room is not a wall.
           * Decided per run: another part may meet only the middle of a longer
           * edge, leaving real exterior wall on either side. Skipped for a
           * curve segment, whose flattened normal is not the bowed wall's. */
          if (!edge.diagonal && beyond && beyond !== room
            && primaryRoom(floor, beyond) === primaryRoom(floor, room)) continue;
          /* `run.exterior` classifies GEOMETRY so an unset edge can choose its
           * default type. It cannot overrule an explicit choice: a wall
           * somebody set on an edge with nothing beyond it is that room's own,
           * and the edge is its outer face whatever it is made of. A wall
           * genuinely shared with another indoor room keeps the centre line. */
          const fillInward = run.exterior
            || (run.explicit && !beyond)
            || (run.type === defaults.exterior && !(beyond && !beyond.outdoor));
          rec.cands.push({ rec, run, fillInward });
        }
        out.push(rec);
      }
    });
    return out;
  }

  /* 2a. Which edges are one wall: different rooms, one line, a real overlap. */
  function collinearGroups(recs) {
    const parent = recs.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const box = recs.map(({ edge: e }) => [Math.min(e.a[0], e.b[0]) - WALL_TOL, Math.min(e.a[1], e.b[1]) - WALL_TOL,
      Math.max(e.a[0], e.b[0]) + WALL_TOL, Math.max(e.a[1], e.b[1]) + WALL_TOL]);
    for (let i = 0; i < recs.length; i++) {
      const A = box[i];
      for (let j = i + 1; j < recs.length; j++) {
        const B = box[j];
        if (A[0] > B[2] || B[0] > A[2] || A[1] > B[3] || B[1] > A[3]) continue;
        if (recs[i].room === recs[j].room || !edgesCoincide(recs[i].edge, recs[j].edge)) continue;
        parent[find(j)] = find(i);
      }
    }
    const groups = new Map();
    recs.forEach((r, i) => {
      const k = find(i);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    return [...groups.values()];
  }

  /* 2b. One wall's stretches and who draws each. Every boundary any of its
   * edges has — an end, a hole, a change of run — is a cut; cuts closer than
   * WALL_TOL are one cut, so a room a hair off its neighbour does not leave a
   * hair of wall. A stretch inside ANY of the edges' holes is a hole: the
   * doorway is physical and belongs to both sides. */
  function resolveWallGroup(group, stretches, conflicts) {
    if (group.length === 1) {
      for (const cand of group[0].cands) {
        stretches.push({ cand, t0: cand.run.from, t1: cand.run.to, sides: group, conflict: null });
      }
      return;
    }
    const ref = group[0].edge;
    const O = ref.a, u = vunit(vsub(ref.b, ref.a));
    /* Where a point of an edge falls along the reference line. A straight
     * edge's measure already IS a plan coordinate along the line. */
    const along = (edge, t) => {
      if (!edge.diagonal && !ref.diagonal) return edge.horizontal ? (t - O[0]) * u[0] : (t - O[1]) * u[1];
      const q = pointOn(edge, t);
      return (q[0] - O[0]) * u[0] + (q[1] - O[1]) * u[1];
    };
    const range = (edge, t0, t1) => {
      const a = along(edge, t0), b = along(edge, t1);
      return a <= b ? [a, b] : [b, a];
    };
    const raw = [];
    const items = group.map((rec) => {
      const e = rec.edge;
      const it = { rec, r: range(e, e.lo, e.hi), h: rec.holes.map((h) => range(e, h[0], h[1])),
        c: rec.cands.map((cand) => ({ cand, r: range(e, cand.run.from, cand.run.to) })) };
      raw.push(...it.r);
      for (const h of it.h) raw.push(...h);
      for (const x of it.c) raw.push(...x.r);
      return it;
    });
    raw.sort((a, b) => a - b);
    const cuts = [];
    for (const v of raw) if (!cuts.length || v - cuts[cuts.length - 1] > WALL_TOL) cuts.push(v);
    const snap = (v) => {
      let lo = 0, hi = cuts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cuts[mid] <= v + 1e-9) lo = mid; else hi = mid - 1; }
      return cuts[lo];
    };
    const sn = (r) => [snap(r[0]), snap(r[1])];
    for (const it of items) { it.r = sn(it.r); it.h = it.h.map(sn); for (const x of it.c) x.r = sn(x.r); }

    let cur = null;
    for (let k = 0; k + 1 < cuts.length; k++) {
      const s0 = cuts[k], s1 = cuts[k + 1], m = (s0 + s1) / 2;
      const inside = (r) => r[0] < m && m < r[1];
      const covering = items.filter((it) => inside(it.r));
      let win = null, conflict = null;
      if (covering.length && !covering.some((it) => it.h.some(inside))) {
        const cands = [];
        for (const it of covering) for (const x of it.c) if (inside(x.r)) cands.push(x.cand);
        if (cands.length) {
          cands.sort(wallPrecedence);
          win = cands[0];
          if (cands.length > 1 && cands[1].run.explicit) {
            const explicit = cands.filter((c) => c.run.explicit);
            if (new Set(explicit.map((c) => runKey(c.run))).size > 1) conflict = explicit;
          }
        }
      }
      if (!win) { cur = null; continue; }
      const sides = covering.map((it) => it.rec);
      if (cur && cur.cand === win && cur.s1 === s0 && !!cur.conflict === !!conflict
        && cur.sides.length === sides.length && cur.sides.every((r, i) => r === sides[i])) {
        cur.s1 = s1;
        continue;
      }
      cur = { cand: win, s0, s1, sides, conflict };
      stretches.push(cur);
      if (conflict) conflicts.push(cur);
    }
    for (const st of stretches) {
      if (st.t0 !== undefined) continue;
      const e = st.cand.rec.edge;
      const a = paramOn(e, vadd(O, vmul(u, st.s0))), b = paramOn(e, vadd(O, vmul(u, st.s1)));
      st.t0 = Math.min(a, b); st.t1 = Math.max(a, b);
    }
  }

  /* 2c. A stretch as a straight piece of wall with a body. The band is the
   * wall's thickness either side of its line: centred on a shared or interior
   * wall, wholly inside the room for an exterior one — the room edge is the
   * OUTER face of an exterior wall, and centring it put half the wall outside
   * the building. `edge.inward` follows the polygon's winding, so a reversed
   * outline cannot flip it. */
  function wallPieces(stretches, bDoc) {
    const types = bDoc.types || {};
    const out = [];
    for (const st of stretches) {
      const { rec, run, fillInward } = st.cand;
      const edge = rec.edge;
      const def = types[run.type] || types.wall_partition || {};
      const r = Object.assign({}, def.render || {}, run.props || {});
      if (r.style === 'none') continue;
      const A = pointOn(edge, st.t0), B = pointOn(edge, st.t1);
      const len = vlen(vsub(B, A));
      /* Shorter than the tolerance is a slip, not a wall — the closing edge
       * of a room whose last corner is a hair off its first. Its two ends
       * fall in one node, so the walls either side still meet. */
      if (len <= WALL_TOL) continue;
      const u = [(B[0] - A[0]) / len, (B[1] - A[1]) / len], n = [-u[1], u[0]];
      /* A wall on a plan is a band with a thickness, not a hairline, and every
       * type declares `thicknessFt`. `render.fill` paints that band; a type
       * that sets no fill draws only its lines, exactly as it always did. */
      const wantsBand = !!(r.fill || (r.topFinish && def.encloses !== false));
      const T = wantsBand ? Math.max(0, num(r.thicknessFt, num(def.thicknessFt, 0.3))) : 0;
      const banded = T > 0;
      const band = !banded ? [0, 0]
        : fillInward && edge.inward ? (vdot(edge.inward, n) > 0 ? [0, T] : [-T, 0])
          : [-T / 2, T / 2];
      out.push({
        A, B, u, n, len, band, T, banded, def, r, type: run.type, explicit: !!run.explicit,
        owner: rec.room.id, sides: st.sides.slice(),
        finished: banded && !!r.topFinish && def.encloses !== false,
        key: runKey(run),
      });
    }
    return out;
  }

  /* 3a. Where one wall's end lands on the side of another, the other is cut
   * there, so the two meet at a node and the join can be fitted. Rooms
   * usually cut their own edges at a neighbour's corner; this catches the
   * wall that did not. */
  function splitAtTees(pieces) {
    for (const p of pieces) {
      p.box = [Math.min(p.A[0], p.B[0]) - WALL_TOL, Math.min(p.A[1], p.B[1]) - WALL_TOL,
        Math.max(p.A[0], p.B[0]) + WALL_TOL, Math.max(p.A[1], p.B[1]) + WALL_TOL];
    }
    /* Pieces by the 8 ft cells their boxes touch, so an end is only tested
     * against walls near it. */
    const SIZE = 8, grid = new Map();
    for (const p of pieces) {
      for (let gx = Math.floor(p.box[0] / SIZE); gx <= Math.floor(p.box[2] / SIZE); gx++) {
        for (let gy = Math.floor(p.box[1] / SIZE); gy <= Math.floor(p.box[3] / SIZE); gy++) {
          const k = gx * 65536 + gy;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(p);
        }
      }
    }
    const at = new Map();
    for (const p of pieces) {
      for (const E of [p.A, p.B]) {
        for (const q of grid.get(Math.floor(E[0] / SIZE) * 65536 + Math.floor(E[1] / SIZE)) || []) {
          if (q === p || E[0] < q.box[0] || E[0] > q.box[2] || E[1] < q.box[1] || E[1] > q.box[3]) continue;
          if (Math.abs(vcross(q.u, p.u)) < PARALLEL_SIN) continue;
          const s = vdot(vsub(E, q.A), q.u);
          if (s <= WALL_TOL || s >= q.len - WALL_TOL) continue;
          if (Math.abs(vcross(q.u, vsub(E, q.A))) > WALL_TOL) continue;
          if (!at.has(q)) at.set(q, []);
          at.get(q).push(s);
        }
      }
    }
    if (!at.size) return pieces;
    const out = [];
    for (const q of pieces) {
      const cuts = at.get(q);
      if (!cuts) { out.push(q); continue; }
      cuts.sort((a, b) => a - b);
      let prev = 0, start = q.A;
      for (const s of cuts) {
        if (s - prev <= WALL_TOL) continue;
        const end = vadd(q.A, vmul(q.u, s));
        out.push(Object.assign({}, q, { A: start, B: end, len: s - prev }));
        start = end; prev = s;
      }
      out.push(Object.assign({}, q, { A: start, B: q.B, len: q.len - prev }));
    }
    return out;
  }

  /* 3b. Ends within WALL_TOL of each other meet at one node. */
  function wallNodesOf(pieces) {
    const grid = new Map(), nodes = [];
    const cell = (gx, gy) => gx * 65536 + gy;
    const find = (pt) => {
      const gx = Math.floor(pt[0]), gy = Math.floor(pt[1]);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const list = grid.get(cell(gx + i, gy + j));
          if (list) for (const nd of list) if (Math.hypot(nd.X[0] - pt[0], nd.X[1] - pt[1]) <= WALL_TOL) return nd;
        }
      }
      const nd = { X: pt, ends: [] };
      nodes.push(nd);
      const k = cell(gx, gy);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(nd);
      return nd;
    };
    for (const p of pieces) {
      p.nA = find(p.A); p.nA.ends.push({ piece: p, atStart: true });
      p.nB = find(p.B); p.nB.ends.push({ piece: p, atStart: false });
    }
    return nodes;
  }

  /* 3c. Two pieces of the same wall meeting end to end, straight on, with
   * nothing else at the node, are one piece: one stretch of band, one run of
   * line, and nothing for a seam to show at. */
  function mergeStraight(nodes) {
    for (const nd of nodes) {
      if (nd.ends.length !== 2) continue;
      const [e1, e2] = nd.ends, p = e1.piece, q = e2.piece;
      if (p === q || p.key !== q.key) continue;
      const d1 = e1.atStart ? p.u : vmul(p.u, -1), d2 = e2.atStart ? q.u : vmul(q.u, -1);
      if (vdot(d1, d2) > -THROUGH_COS) continue;
      const qb = vdot(p.n, q.n) > 0 ? q.band : [-q.band[1], -q.band[0]];
      if (Math.abs(qb[0] - p.band[0]) > 1e-9 || Math.abs(qb[1] - p.band[1]) > 1e-9) continue;
      const farNode = e2.atStart ? q.nB : q.nA;
      const farEnd = farNode.ends.find((e) => e.piece === q && e.atStart !== e2.atStart);
      const far = e2.atStart ? q.B : q.A;
      if (e1.atStart) { p.A = far; p.nA = farNode; farEnd.atStart = true; }
      else { p.B = far; p.nB = farNode; farEnd.atStart = false; }
      farEnd.piece = p;
      p.len = vlen(vsub(p.B, p.A));
      p.u = vunit(vsub(p.B, p.A)); p.n = [-p.u[1], p.u[0]];
      for (const s of q.sides) if (!p.sides.includes(s)) p.sides.push(s);
      q.dead = true;
      nd.ends = [];
    }
  }

  function lineHit(P1, d1, P2, d2) {
    const den = vcross(d1, d2);
    if (Math.abs(den) < 1e-9) return null;
    return vadd(P1, vmul(d1, vcross(vsub(P2, P1), d2) / den));
  }

  /* Where a ray from O along d crosses the segment s0–s1, as a distance. */
  function rayHit(O, d, s0, s1) {
    const e = vsub(s1, s0), den = vcross(d, e);
    if (Math.abs(den) < 1e-12) return null;
    const w = vsub(s0, O);
    const t = vcross(w, e) / den, k = vcross(w, d) / den;
    return k >= -1e-9 && k <= 1 + 1e-9 && t >= -1e-9 ? t : null;
  }

  /* 4. Fit the ends at one node together.
   *
   * Each end has its band either side of its line, and a cap: two points,
   * `m` on the band's one side and `p` on the other. Walls with a body are
   * fitted first, among themselves, going round the node in angle order:
   *
   *   - a wall running straight through (two ends dead opposite) is butted
   *     square at the node, so it reads as one wall, and anything meeting its
   *     side is a stem;
   *   - between two neighbouring ends, the first's side and the second's side
   *     are intersected: at a corner that is the mitre, on a stem it is where
   *     the stem meets the through wall's face;
   *   - an intersection that runs away (a very sharp angle) falls back to a
   *     square end, and the gap in the middle is filled;
   *   - with no wall running through and three or more ends — a Y — the
   *     middle the caps leave is filled with the heaviest wall's paint.
   *
   * Then the walls without a body (railings, thresholds, glass lines) are
   * trimmed back to the face of any banded wall at the node, so a railing
   * stops at the wall it meets instead of being drawn across it. */
  function joinWallNode(nd, hubs, onPerimeter) {
    const all = nd.ends.map((e) => {
      const p = e.piece;
      const d = e.atStart ? p.u : [-p.u[0], -p.u[1]];
      const [lo, hi] = e.atStart ? p.band : [-p.band[1], -p.band[0]];
      return { e, piece: p, d, q: [-d[1], d[0]], lo, hi, X: e.atStart ? p.A : p.B, len: p.len, ang: Math.atan2(d[1], d[0]) };
    });
    const ends = all.filter((x) => x.piece.banded).sort((a, b) => a.ang - b.ang);
    const k = ends.length;
    const square = (x) => { x.m = vadd(x.X, vmul(x.q, x.lo)); x.p = vadd(x.X, vmul(x.q, x.hi)); };
    if (k === 1) {
      const x = ends[0];
      square(x);
      /* A band meeting only something with no body — a railing, a threshold —
       * is run on half its thickness past the node, as a capped line would
       * be, so the corner is not bitten out. Never past the floor's edge,
       * where it would stand proud of the building. */
      if (all.length > 1 && x.lo < 0 && x.hi > 0 && !onPerimeter(nd.X)) {
        const ext = vmul(x.d, -(x.hi - x.lo) / 2);
        x.m = vadd(x.m, ext); x.p = vadd(x.p, ext);
      }
    } else if (k > 1) {
      for (let i = 0; i < k; i++) {
        for (let j = i + 1; j < k; j++) {
          if (ends[i].pair || ends[j].pair) continue;
          if (vdot(ends[i].d, ends[j].d) < -THROUGH_COS) { ends[i].pair = ends[j]; ends[j].pair = ends[i]; }
        }
      }
      for (const x of ends) if (x.pair) square(x);
      let bevel = false;
      for (let i = 0; i < k; i++) {
        const a = ends[i], b = ends[(i + 1) % k];
        if (a.pair && b.pair) continue;
        const P1 = vadd(a.X, vmul(a.q, a.hi)), P2 = vadd(b.X, vmul(b.q, b.lo));
        let Q = lineHit(P1, a.d, P2, b.d);
        if (Q) {
          const lim = 6 * Math.max(Math.abs(a.lo), Math.abs(a.hi), Math.abs(b.lo), Math.abs(b.hi)) + WALL_TOL;
          if (vlen(vsub(Q, nd.X)) > lim) Q = null;
          else if (!a.pair && vdot(vsub(Q, a.X), a.d) > a.len + WALL_TOL) Q = null;
          else if (!b.pair && vdot(vsub(Q, b.X), b.d) > b.len + WALL_TOL) Q = null;
        }
        if (Q) { if (!a.pair) a.p = Q; if (!b.pair) b.m = Q; }
        else { if (!a.pair) a.p = P1; if (!b.pair) b.m = P2; bevel = true; }
      }
      /* A stem between the two halves of a wall running through: its end
       * follows the face of each half and the step between them, so where
       * the through wall changes thickness at the stem there is no notch
       * left on the thinner side. */
      for (let i = 0; i < k; i++) {
        const x = ends[i], a = ends[(i - 1 + k) % k], b = ends[(i + 1) % k];
        if (!x.pair && a.pair && a.pair === b) x.mid = [a.p, b.m];
      }
      if (!ends.some((x) => x.pair) && (k > 2 || bevel)) {
        const ring = [];
        for (const x of ends) ring.push(x.m, x.p);
        if (Math.abs(polygonArea(ring)) > 1e-6) {
          const dom = ends.reduce((best, x) => (x.piece.T > best.piece.T ? x : best), ends[0]);
          hubs.push({ pts: ring, piece: dom.piece });
        }
      }
    }
    for (const x of ends) x.piece[x.e.atStart ? 'capA' : 'capB'] = { m: x.m, p: x.p, mid: x.mid || null };
    for (const x of all) {
      if (x.piece.banded) continue;
      let t = 0;
      for (const b of ends) {
        const quad = [b.m, b.p, vadd(b.p, vmul(b.d, b.len)), vadd(b.m, vmul(b.d, b.len))];
        for (let i = 0; i < 4; i++) {
          const hit = rayHit(x.X, x.d, quad[i], quad[(i + 1) % 4]);
          if (hit !== null && hit > t && hit < x.len) t = hit;
        }
      }
      const c = vadd(x.X, vmul(x.d, t));
      x.piece[x.e.atStart ? 'capA' : 'capB'] = { m: c, p: c };
    }
    /* Whether a line ending here should square itself off: it meets other
     * lines, and no wall with a body is here to cover the corner. */
    for (const x of all) x.piece[x.e.atStart ? 'openA' : 'openB'] = all.length > 1 && !k;
  }

  /* Steps 1–4 for a floor: the pieces with their caps, the filled middles of
   * any Y-junctions, the nodes, and the stretches two rooms disagreed about. */
  function buildWalls(floor, defaults, exteriorAt, bDoc, onPerimeter) {
    const recs = wallRecords(floor, defaults, exteriorAt);
    const stretches = [], conflicts = [];
    for (const group of collinearGroups(recs)) {
      const mine = [];
      resolveWallGroup(group, mine, conflicts);
      stretches.push(...mine);
    }
    let pieces = splitAtTees(wallPieces(stretches, bDoc));
    const nodes = wallNodesOf(pieces);
    mergeStraight(nodes);
    pieces = pieces.filter((p) => !p.dead);
    const hubs = [];
    for (const nd of nodes) if (nd.ends.length) joinWallNode(nd, hubs, onPerimeter);
    return { pieces, hubs, nodes, conflicts };
  }

  /* Where the wall around a stretch of one room's edge has its face on that
   * room's side, as an offset from the edge into the room.
   *
   * For the daylight code, which places light at an aperture and would rather
   * start a sun patch where the wall ends than on the room's outline. Read
   * from the walls as drawn (`scene.walls`), so a wall two rooms share
   * answers with the one body that is actually there. A stretch covered by a
   * wall answers with that wall; a hole (a door, a window) with the walls
   * either side of it, the deeper one. Nothing there answers zero.
   *
   *   innerFt      edge → the wall's face inside this room, ft (>= 0)
   *   thicknessFt  the wall's body thickness (0 for a line-only type)
   *   align        'inward' (fills into this room), 'outward' (into the
   *                room beyond), 'centred', or null when there is no body
   *   type         the wall type it was read from, or null */
  function wallFaceAt(walls, roomId, edge, from, to) {
    const none = { innerFt: 0, thicknessFt: 0, align: null, type: null };
    if (!walls || !edge || !edge.inward) return none;
    const lo = Math.min(from, to), hi = Math.max(from, to);
    let over = null, beside = null;
    for (const w of walls) {
      if (w.hub || !w.a || !w.sides.some((x) => x.room === roomId && x.edge === edge.index)) continue;
      const t0 = paramOn(edge, w.a), t1 = paramOn(edge, w.b);
      const a = Math.min(t0, t1), b = Math.max(t0, t1);
      const s = vdot(w.normal, edge.inward) > 0 ? 1 : -1;
      const inner = Math.max(0, w.band[0] * s, w.band[1] * s);
      const face = { innerFt: inner, thicknessFt: w.thicknessFt,
        align: !w.thicknessFt ? null : w.band[0] * w.band[1] < 0 ? 'centred' : inner > 0 ? 'inward' : 'outward',
        type: w.type };
      const shared = Math.min(b, hi) - Math.max(a, lo);
      if (shared > WALL_TOL) { if (!over || shared > over.shared) over = Object.assign(face, { shared }); }
      else if ((Math.abs(b - lo) <= WALL_TOL || Math.abs(a - hi) <= WALL_TOL) && (!beside || inner > beside.innerFt)) beside = face;
    }
    const pick = over || beside;
    if (!pick) return none;
    delete pick.shared;
    return pick;
  }

  /* A warning per wall two rooms set differently, naming who wins. */
  function wallConflictWarnings(conflicts) {
    const seen = new Set(), out = [];
    for (const st of conflicts) {
      const rooms = [...new Set(st.conflict.map((c) => c.rec.room.id))];
      const types = st.conflict.map((c) => `${c.rec.room.id}: ${c.run.type}`);
      const e = st.cand.rec.edge;
      const a = pointOn(e, st.t0), b = pointOn(e, st.t1);
      const key = `${types.join(',')}|${a.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        kind: 'wall-conflict', rooms, drawn: st.cand.run.type, owner: st.cand.rec.room.id,
        from: a, to: b,
        message: `rooms ${rooms.map((r) => `"${r}"`).join(' and ')} set different walls on the wall they share `
          + `(${types.join('; ')}); drawing ${st.cand.run.type} from "${st.cand.rec.room.id}", the room listed first`,
      });
    }
    return out;
  }

  /* Bend a polyline sideways by `off` pixels, keeping its corners mitred. */
  function offsetPolyline(pts, off, closed) {
    if (!off) return pts;
    const n = pts.length, segs = [];
    for (let i = 0; i < n - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const d = vunit(vsub(b, a));
      segs.push({ a, d, nrm: [-d[1], d[0]] });
    }
    if (!segs.length) return pts;
    const out = [];
    for (let i = 0; i < n; i++) {
      const prev = closed ? segs[(i - 1 + segs.length) % segs.length] : segs[i - 1];
      const next = closed ? segs[i % segs.length] : segs[i];
      if (!prev || !next) {
        const s = prev || next;
        out.push(vadd(pts[i], vmul(s.nrm, off)));
        continue;
      }
      const Q = lineHit(vadd(prev.a, vmul(prev.nrm, off)), prev.d, vadd(next.a, vmul(next.nrm, off)), next.d);
      out.push(Q && vlen(vsub(Q, pts[i])) < Math.abs(off) * 6 ? Q : vadd(pts[i], vmul(next.nrm, off)));
    }
    return out;
  }

  /* 5. The walls as paint. Returns the boundary layer's three tiers — bodies,
   * the plain walls' own outlines (which a finished wall top is laid over),
   * and every other line — plus a plain description of each wall. */
  function drawWalls(walls, bDoc, theme, P, surface) {
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const px = (pt) => [P.X(pt[0]), P.Y(pt[1])];
    const toD = (pts, close) => pts.map((q, i) => `${i ? 'L' : 'M'} ${r3(q[0])} ${r3(q[1])}`).join(' ') + (close ? ' Z' : '');
    /* Every body is wound the same way, so where two overlap — a T's stem in
     * the wall it meets, a Y's middle — the shared path still fills once. */
    const shapeD = (ftPts) => {
      let pts = [];
      for (const q of ftPts.map(px)) {
        const last = pts[pts.length - 1];
        if (!last || Math.abs(last[0] - q[0]) > 1e-9 || Math.abs(last[1] - q[1]) > 1e-9) pts.push(q);
      }
      if (polygonArea(pts) < 0) pts = pts.reverse();
      return toD(pts, true);
    };
    const boundsOf = (ftPts) => ({
      x0: Math.min(...ftPts.map((q) => q[0])), y0: Math.min(...ftPts.map((q) => q[1])),
      x1: Math.max(...ftPts.map((q) => q[0])), y1: Math.max(...ftPts.map((q) => q[1])),
    });

    const fills = new Map();
    const fillOf = (p) => {
      const fill = colour(p.r.fill, theme, theme.wallThin);
      const op = p.r.fillOpacity === undefined ? null : num(p.r.fillOpacity, 1);
      const key = `${fill}|${op}`;
      if (!fills.has(key)) fills.set(key, { attrs: { fill, 'fill-opacity': op, stroke: 'none' }, d: [], types: new Set() });
      return fills.get(key);
    };
    const paint = (p, ftPts) => {
      const d = shapeD(ftPts);
      const g = fillOf(p);
      g.d.push(d); g.types.add(p.type);
      if (surface && p.finished) surface(p.r, d, boundsOf(ftPts));
    };
    const outlineOf = (p) => [p.capA.m, ...(p.capA.mid || []), p.capA.p, p.capB.m, ...(p.capB.mid || []), p.capB.p];
    for (const p of walls.pieces) if (p.banded) paint(p, outlineOf(p));
    for (const h of walls.hubs) paint(h.piece, h.pts);

    /* What each piece strokes. `line` runs along the wall and is chained
     * through its corners; `marks` are the posts, bars and balusters set
     * along it. Two lists of keys, in the order walls first ask for them, so
     * the output is the same every build. */
    const outlines = new Map(), lines = new Map();
    const group = (tier, key, attrs, type) => {
      if (!tier.has(key)) tier.set(key, { attrs, d: [], types: new Set() });
      const g = tier.get(key);
      g.types.add(type);
      return g;
    };
    /* How a piece strokes, worked out once per kind of wall rather than per
     * piece: a type, its props, whether it has a body and a finished top. */
    const styles = new Map();
    const styleOf = (p) => {
      const sk = `${p.key}|${p.banded ? 1 : 0}|${p.finished ? 1 : 0}`;
      if (styles.has(sk)) return styles.get(sk);
      const r = p.r, style = r.style;
      const col = colour(r.color, theme, theme.wallThin);
      const w = num(r.widthPx, 2);
      const plain = !style || style === 'solid' || style === 'double';
      let out = null;
      /* A wall with a finished top is DRAWN by its finish: an outline over
       * granite left a band of the old wall colour along its face. */
      if (!(p.finished && plain)) {
        const outline = p.banded && plain;
        let attrs = null, offsets = [0];
        switch (style) {
          case 'solid': attrs = { stroke: col, 'stroke-width': w }; break;
          case 'dashed': attrs = { stroke: col, 'stroke-width': w, 'stroke-dasharray': r.dash || '6 4' }; break;
          case 'dotted': attrs = { stroke: col, 'stroke-width': w, 'stroke-dasharray': r.dash || '2 2' }; break;
          case 'double': {
            /* Either side of the wall's own line, along its TRUE normal. It
             * used to pick the offset from "is the edge horizontal", which on
             * an angled or curved wall slid both rules along the wall instead
             * of apart, and on a shallow one drew them almost on top of each
             * other. */
            const g = num(r.gapPx, 2.5) / 2;
            attrs = { stroke: col, 'stroke-width': w }; offsets = [-g, g];
            break;
          }
          case 'glass': attrs = { stroke: col, 'stroke-width': w, opacity: 0.75 }; break;
          case 'bars': if (r.rail !== false) attrs = { stroke: col, 'stroke-width': Math.max(1, w * 0.6), opacity: 0.9 }; break;
          case 'balusters': attrs = { stroke: col, 'stroke-width': Math.max(1, w * 0.5), opacity: 0.9 }; break;
          case 'hatchAngle': attrs = { stroke: col, 'stroke-width': 1.1, opacity: 0.8 }; break;
          case 'scallop': break;
          default: attrs = { stroke: col, 'stroke-width': w };
        }
        out = { tier: outline ? outlines : lines, line: null, marks: null };
        if (attrs) {
          out.line = { key: `${outline ? 'outline' : 'line'}|${stableJson(attrs)}|${offsets.join(',')}`,
            attrs: Object.assign({ fill: 'none' }, attrs), width: attrs['stroke-width'], offsets };
        }
        const marks = (kind, a) => ({ kind, key: `${kind}|${stableJson(a)}`, attrs: a });
        switch (style) {
          case 'glass': out.marks = marks('posts', { fill: 'none', stroke: col, 'stroke-width': 1.6 }); break;
          case 'bars': out.marks = marks('bars', { fill: 'none', stroke: col, 'stroke-width': 1.2 }); break;
          case 'balusters': out.marks = marks('balusters', { fill: col, stroke: 'none' }); break;
          case 'hatchAngle': out.marks = marks('hatch', { fill: 'none', stroke: col, 'stroke-width': 1 }); break;
          case 'scallop': out.marks = marks('scallop', { fill: 'none', stroke: colour(r.accent, theme, col), 'stroke-width': num(r.widthPx, 3), opacity: 0.85 }); break;
          default: break;
        }
      }
      styles.set(sk, out);
      return out;
    };
    for (const p of walls.pieces) {
      const st = styleOf(p);
      if (!st) continue;
      if (st.line) p.line = { key: st.line.key, width: st.line.width, offsets: st.line.offsets, g: group(st.tier, st.line.key, st.line.attrs, p.type) };
      if (st.marks) p.marks = { kind: st.marks.kind, g: group(lines, st.marks.key, st.marks.attrs, p.type) };
    }

    /* Lines are chained through a node where exactly two ends of the same
     * line meet, or where one runs straight through — so a corner is a joined
     * corner, and a dash pattern carries on round it. */
    const centre = (cap) => [(cap.m[0] + cap.p[0]) / 2, (cap.m[1] + cap.p[1]) / 2];
    for (const p of walls.pieces) p.link = [null, null];
    for (const nd of walls.nodes) {
      const byKey = new Map();
      for (const e of nd.ends) {
        if (!e.piece.line) continue;
        if (!byKey.has(e.piece.line.key)) byKey.set(e.piece.line.key, []);
        byKey.get(e.piece.line.key).push(e);
      }
      for (const list of byKey.values()) {
        let pair = list.length === 2 ? list : null;
        if (list.length > 2) {
          const dir = (e) => (e.atStart ? e.piece.u : vmul(e.piece.u, -1));
          for (let i = 0; i < list.length && !pair; i++) {
            for (let j = i + 1; j < list.length && !pair; j++) {
              if (vdot(dir(list[i]), dir(list[j])) < -THROUGH_COS) pair = [list[i], list[j]];
            }
          }
        }
        if (!pair || pair[0].piece === pair[1].piece) continue;
        /* Only ends that were fitted to EACH OTHER — a mitre, or one wall
         * running on — end at the same point. Two walls that each met a third
         * one end apart, and a line joining them would cut across the third. */
        const c0 = centre(pair[0].atStart ? pair[0].piece.capA : pair[0].piece.capB);
        const c1 = centre(pair[1].atStart ? pair[1].piece.capA : pair[1].piece.capB);
        if (Math.abs(c0[0] - c1[0]) > 1e-6 || Math.abs(c0[1] - c1[1]) > 1e-6) continue;
        pair[0].piece.link[pair[0].atStart ? 0 : 1] = pair[1];
        pair[1].piece.link[pair[1].atStart ? 0 : 1] = pair[0];
      }
    }
    const walk = (p0, fwd0) => {
      const seq = [];
      let p = p0, fwd = fwd0;
      while (p && !p.walked) {
        p.walked = true;
        seq.push({ p, fwd });
        const exit = p.link[fwd ? 1 : 0];
        if (!exit) break;
        p = exit.piece; fwd = exit.atStart;
      }
      const last = seq[seq.length - 1];
      const exit = last.p.link[last.fwd ? 1 : 0];
      return { seq, closed: !!exit && exit.piece === p0 && exit.atStart === fwd0 };
    };
    const chains = [];
    for (const p of walls.pieces) {
      if (!p.line || p.walked) continue;
      if (!p.link[0]) chains.push(walk(p, true));
      else if (!p.link[1]) chains.push(walk(p, false));
    }
    for (const p of walls.pieces) if (p.line && !p.walked) chains.push(walk(p, true));
    for (const { seq, closed } of chains) {
      const pts = [];
      const push = (q) => {
        const last = pts[pts.length - 1];
        if (!last || Math.abs(last[0] - q[0]) > 1e-6 || Math.abs(last[1] - q[1]) > 1e-6) pts.push(q);
      };
      for (const { p, fwd } of seq) {
        const a = px(centre(fwd ? p.capA : p.capB)), b = px(centre(fwd ? p.capB : p.capA));
        push(a); push(b);
      }
      if (closed && pts.length > 2) {
        const f = pts[0], l = pts[pts.length - 1];
        if (Math.abs(f[0] - l[0]) < 1e-6 && Math.abs(f[1] - l[1]) < 1e-6) pts.pop();
      }
      if (pts.length < 2) continue;
      const line = seq[0].p.line;
      /* A line that meets other lines with no wall body to hide the corner
       * squares its end off, as a capped stroke would. */
      if (!closed) {
        const first = seq[0], lastS = seq[seq.length - 1];
        const ext = line.width / 2;
        if (first.fwd ? first.p.openA : first.p.openB) pts[0] = vadd(pts[0], vmul(vunit(vsub(pts[0], pts[1])), ext));
        if (lastS.fwd ? lastS.p.openB : lastS.p.openA) {
          const n = pts.length;
          pts[n - 1] = vadd(pts[n - 1], vmul(vunit(vsub(pts[n - 1], pts[n - 2])), ext));
        }
        /* A line along a wall's body ends square, and the body may end on a
         * slant — a mitre. Pull the line's end back just far enough that its
         * corners stay inside the body instead of poking out past the mitre. */
        const reach = line.width / 2 + Math.max(...line.offsets.map(Math.abs));
        const pullBack = (end, cap, i, j) => {
          if (!end.p.banded) return;
          const cu = vunit(vsub(px(cap.p), px(cap.m))), d = vunit(vsub(pts[j], pts[i]));
          const sin = Math.abs(vcross(cu, d)), cos = Math.abs(vdot(cu, d));
          if (sin < 1e-6 || cos < 1e-6) return;
          const pull = Math.min(reach * cos / sin, vlen(vsub(pts[j], pts[i])) / 2);
          pts[i] = vadd(pts[i], vmul(d, pull));
        };
        pullBack(first, first.fwd ? first.p.capA : first.p.capB, 0, 1);
        pullBack(lastS, lastS.fwd ? lastS.p.capB : lastS.p.capA, pts.length - 1, pts.length - 2);
      }
      for (const off of line.offsets) line.g.d.push(toD(offsetPolyline(pts, off, closed && pts.length > 2), closed && pts.length > 2));
    }

    /* The marks along each piece, from one end of its line to the other —
     * the same spacing and sizes each run always drew. */
    for (const p of walls.pieces) {
      if (!p.marks) continue;
      const r = p.r;
      const [x1, y1] = px(centre(p.capA)), [x2, y2] = px(centre(p.capB));
      const len = Math.hypot(x2 - x1, y2 - y1);
      const ux = (x2 - x1) / (len || 1), uy = (y2 - y1) / (len || 1);
      const nx = -uy, ny = ux;
      const d = p.marks.g.d;
      const tick = (ax, ay, bx, by) => d.push(`M ${r3(ax)} ${r3(ay)} L ${r3(bx)} ${r3(by)}`);
      switch (p.marks.kind) {
        case 'posts': {
          const pitch = P.S(num(r.postEveryFt, 4));
          for (let s = 0; s <= len + 0.001; s += pitch) {
            const qx = x1 + ux * s, qy = y1 + uy * s;
            tick(qx - nx * 2.6, qy - ny * 2.6, qx + nx * 2.6, qy + ny * 2.6);
          }
          break;
        }
        case 'bars': {
          const pitch = Math.max(3, P.S(num(r.pitchFt, 0.45)));
          for (let s = 0; s <= len + 0.001; s += pitch) {
            const qx = x1 + ux * s, qy = y1 + uy * s;
            tick(qx - nx * 2.4, qy - ny * 2.4, qx + nx * 2.4, qy + ny * 2.4);
          }
          break;
        }
        case 'balusters': {
          const pitch = Math.max(4, P.S(num(r.pitchFt, 0.6)));
          const rad = Math.max(1.4, num(r.radiusPx, 2.2));
          for (let s = 0; s <= len + 0.001; s += pitch) {
            const cx = x1 + ux * s, cy = y1 + uy * s;
            d.push(`M ${r3(cx - rad)} ${r3(cy)} a ${rad} ${rad} 0 1 0 ${2 * rad} 0 a ${rad} ${rad} 0 1 0 ${-2 * rad} 0 Z`);
          }
          break;
        }
        case 'hatch': {
          const ang = num(r.angleDeg, 35) * RAD;
          const hx = Math.cos(ang) * 4, hy = Math.sin(ang) * 4;
          const pitch = Math.max(3, P.S(num(r.pitchFt, 0.4)));
          for (let s = 0; s <= len + 0.001; s += pitch) {
            const qx = x1 + ux * s, qy = y1 + uy * s;
            tick(qx - hx, qy - hy, qx + hx, qy + hy);
          }
          break;
        }
        case 'scallop': {
          const step = 8;
          let path = `M ${r3(x1)} ${r3(y1)}`;
          for (let s = step; s <= len + 0.001; s += step) {
            const qx = x1 + ux * s, qy = y1 + uy * s;
            path += ` Q ${r3(qx - ux * step / 2 + nx * 4)} ${r3(qy - uy * step / 2 + ny * 4)} ${r3(qx)} ${r3(qy)}`;
          }
          d.push(path);
          break;
        }
        default: break;
      }
    }

    const emit = (tier) => [...tier.values()].filter((g) => g.d.length).map((g) => ({
      tag: 'path', attrs: Object.assign({ d: g.d.join(' ') }, g.attrs), wallTypes: [...g.types],
    }));
    /* Built only when somebody asks: the editor and the card never do. */
    const describe = () => {
      const list = walls.pieces.map((p) => ({
        type: p.type, owner: p.owner, explicit: p.explicit,
        rooms: [...new Set(p.sides.map((s) => s.room.id))],
        sides: p.sides.map((s) => ({ room: s.room.id, wall: s.edge.wall, edge: s.edge.index })),
        a: p.A.slice(), b: p.B.slice(), thicknessFt: p.T, band: p.band.slice(), normal: p.n.slice(),
        outline: p.banded ? outlineOf(p).map((q) => q.slice()) : null,
        line: [centre(p.capA), centre(p.capB)],
      }));
      /* The filled middle of a Y belongs to no one wall; it is listed so that
       * what is listed covers exactly what is painted. */
      for (const h of walls.hubs) {
        list.push({ type: h.piece.type, owner: h.piece.owner, hub: true,
          rooms: [...new Set(h.piece.sides.map((s) => s.room.id))], sides: [],
          thicknessFt: h.piece.T, outline: h.pts.map((q) => q.slice()), line: null });
      }
      return list;
    };
    let list = null;
    return { fills: emit(fills), outlines: emit(outlines), lines: emit(lines), list: () => (list = list || describe()) };
  }

  /* ---------------------------------------------------------------- openings */

  /* Is this opening open right now? 'off' is closed; EVERYTHING else — including
   * unavailable, unknown, a flat battery, a deleted entity — is open, because a
   * dead sensor should degrade to the drawn default rather than claim a door is
   * shut when nothing knows. Unsensored openings use the type's defaultOpen. */
  function openingIsOpen(op, typeDef, states) {
    return openingState(op, typeDef, states).position > 0;
  }

  function openingState(op, typeDef, states) {
    const fallback = typeDef.defaultOpen !== false ? 1 : 0;
    const bound = op.sensor || op.cover;
    const st = bound && states && states[bound];
    if (bound) {
      if (op.sensor && st && ['on', 'off'].includes(st.state))
        return { position: st.state === 'on' ? 1 : 0, known: true, state: st.state === 'on' ? 'open' : 'closed' };
      if (!op.sensor && st && ['open', 'closed', 'opening', 'closing'].includes(st.state)) {
        const pos = st.attributes && st.attributes.current_position;
        const position = st.state === 'closed' ? 0 : typeof pos === 'number' && Number.isFinite(pos) ? clamp(pos / 100, 0, 1) : 1;
        return { position, known: true, state: st.state };
      }
      return { position: fallback, known: false, state: 'unknown' };
    }
    const position = op.position !== undefined ? clamp(num(op.position, fallback * 100) / 100, 0, 1)
      : op.open !== undefined ? (op.open ? 1 : 0) : fallback;
    return { position, known: true, state: position > 0 ? 'open' : 'closed' };
  }

  function openingNodes(op, room, floor, bDoc, theme, P, states, arcDefault) {
    const edges = roomEdges(room);
    const edge = openingEdgeOf(room, op);
    if (!edge) return [];
    const typeDef = (bDoc.openingTypes || {})[op.type] || {};
    op = Object.assign({}, typeDef.props || {}, op);
    const style = (typeDef.render && typeDef.render.style) || 'cased';
    const w = num(op.w, (typeDef.props && typeDef.props.w) || 2.5);
    const at = num(op.at, edge.lo);
    const a = pointOn(edge, at), b = pointOn(edge, at + w);
    const x1 = P.X(a[0]), y1 = P.Y(a[1]), x2 = P.X(b[0]), y2 = P.Y(b[1]);
    const nodes = [];
    const glass = theme.apertureGlass;
    const line = theme.wallThin;
    const status = openingState(op, typeDef, states);
    const open = status.position > 0;

    // The reveal: floor colour laid over where the wall would have run, so the
    // opening reads as a gap rather than a line drawn on top of a wall.
    nodes.push({ tag: 'line', attrs: { x1, y1, x2, y2, stroke: theme.aperture, 'stroke-width': 6, 'stroke-linecap': 'butt' } });

    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    // Inward normal: away from the wall, into the room.
    const inAng = (outwardDeg(edge, op.wall) + 180) * RAD;
    const ix = Math.sin(inAng), iy = -Math.cos(inAng);
    const swingSign = op.swing === 'out' ? -1 : 1;
    const hingeAtStart = (op.hinge || 'start') === 'start';
    const swingArc = op.arc !== undefined ? op.arc !== false : arcDefault !== false;

    /* A sliding leaf runs on a RAIL, and the rail need not be on the opening's
     * line: a compound-wall gate runs along the wall's house-side face and
     * parks behind the pier. `trackFt` sets the rail that far into the room;
     * 0, the default, is the line itself. */
    const track = ['slide', 'telescopic'].includes(style) ? P.S(num(op.trackFt, 0)) : 0;
    // All mechanisms share this wall-local frame, so orientation works on all sides.
    const pt = (u, v) => [x1 + ux * u + ix * (v + track), y1 + uy * u + iy * (v + track)];
    const segment = (u1, v1, u2, v2, width = 3, extra = {}) => {
      const a = pt(u1, v1), b = pt(u2, v2);
      nodes.push({ tag: 'line', attrs: { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: line, 'stroke-width': width, ...extra } });
    };
    const overhead = { 'stroke-dasharray': '4 3', opacity: 0.6 };
    if ((typeDef.render || {}).gate) {
      for (const u of [0, len]) { const p = pt(u, 0); nodes.push({ tag: 'circle', attrs: { cx: p[0], cy: p[1], r: 3.5, fill: line } }); }
    }

    switch (style) {
      case 'glazed': {
        nodes.push({ tag: 'line', attrs: { x1, y1, x2, y2, stroke: glass, 'stroke-width': 3.2 } });
        if (num(op.curtain, 1) < 1) {
          nodes.push({ tag: 'line', attrs: { x1: x1 + ix * 3, y1: y1 + iy * 3, x2: x2 + ix * 3, y2: y2 + iy * 3, stroke: line, 'stroke-width': 1.4, 'stroke-dasharray': '3 2', opacity: 0.7 } });
        }
        break;
      }
      case 'bay': {
        const proj = P.S(num(op.projectFt, 1.5)) * -1;
        nodes.push({
          tag: 'path',
          attrs: {
            d: `M ${x1} ${y1} L ${x1 + ix * proj + ux * len * 0.18} ${y1 + iy * proj + uy * len * 0.18} L ${x2 + ix * proj - ux * len * 0.18} ${y2 + iy * proj - uy * len * 0.18} L ${x2} ${y2}`,
            fill: 'none', stroke: glass, 'stroke-width': 2.6,
          },
        });
        break;
      }
      case 'bars': {
        nodes.push({ tag: 'line', attrs: { x1, y1, x2, y2, stroke: line, 'stroke-width': 1.2 } });
        const pitch = Math.max(3, P.S(0.35));
        for (let d = 0; d <= len + 0.001; d += pitch) {
          const px = x1 + ux * d, py = y1 + uy * d;
          nodes.push({ tag: 'line', attrs: { x1: px - iy * 0, y1: py, x2: px + ix * 3, y2: py + iy * 3, stroke: line, 'stroke-width': 0.9 } });
        }
        break;
      }
      case 'arch': {
        const r = len / 2;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        nodes.push({ tag: 'path', attrs: { d: `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`, fill: 'none', stroke: line, 'stroke-width': 1.2, opacity: 0.75, transform: `rotate(0 ${mx} ${my})` } });
        break;
      }
      case 'slide':
      case 'pocket': {
        const paired = op.slideTo === 'both';
        const leafLen = paired ? len / 2 : len;
        const ends = paired ? [0, 1] : [op.slideTo === 'end' ? 1 : 0];
        /* How far a leaf CAN run back: to the edge of the floor and no further.
         * A 9.5 ft slider in a 16 ft wall has 3 ft of wall either side, and a
         * leaf drawn a full width back stood 6 ft outside the building. The
         * real thing is panels stacking behind each other, which is what a
         * leaf stopped at the edge reads as. */
        const ext = floor.extent || {};
        const along = edge.horizontal ? [0, num(ext.w, Infinity)] : [0, num(ext.h, Infinity)];
        const roomBack = { 0: P.S(Math.max(0, at - along[0])), 1: P.S(Math.max(0, along[1] - (at + w))) };
        for (const end of ends) {
          const shift = (end ? 1 : -1) * Math.min(leafLen * status.position, roomBack[end]);
          const base = paired && end ? len / 2 : 0;
          if (style === 'pocket') {
            // Only the part inside the pocket disappears during partial travel.
            const start = Math.max(0, base + shift), finish = Math.min(len, base + leafLen + shift);
            if (finish > start) segment(start, 0, finish, 0, 3.5);
          } else segment(base + shift, open ? 3 : 0, base + leafLen + shift, open ? 3 : 0, 3.5);
          if ((typeDef.render || {}).cantilever) segment(base + shift + (end ? leafLen : 0), 3, base + shift + (end ? leafLen * 1.35 : -leafLen * .35), 3, 1.5);
        }
        if (!(typeDef.render || {}).cantilever) segment(0, 6, len, 6, 1, overhead);
        break;
      }
      case 'telescopic': {
        const count = Math.max(2, Math.min(6, Math.round(num(op.leaves, 3))));
        const width = len / count;
        const end = op.slideTo === 'end';
        for (let i = 0; i < count; i++) {
          const closed = i * width;
          const parked = end ? len : -width;
          const x = closed + (parked - closed) * status.position;
          segment(x, i * 3, x + width, i * 3, 2.5);
        }
        segment(0, -4, len, -4, 1, overhead);
        break;
      }
      case 'fold': {
        const split = !!(typeDef.render || {}).split;
        const count = Math.max(2, Math.min(12, Math.round(num(op.leaves, 4) / 2) * 2));
        const panels = split ? Math.max(2, Math.round(count / 4) * 2) : count;
        const bankLen = split ? len / 2 : len;
        const seg = bankLen / panels;
        const angle = status.position * Math.PI * .47;
        const ends = split ? [0, 1] : [hingeAtStart ? 0 : 1];
        for (const end of ends) {
          let u = end ? len : 0, v = 0;
          for (let i = 0; i < panels; i++) {
            const nextU = u + (end ? -1 : 1) * seg * Math.cos(angle);
            const nextV = v + (i % 2 ? -1 : 1) * seg * Math.sin(angle) * swingSign;
            segment(u, v, nextU, nextV, 2.8);
            const joint = pt(nextU, nextV);
            nodes.push({tag:'circle',attrs:{cx:joint[0],cy:joint[1],r:1.6,fill:line}});
            u = nextU; v = nextV;
          }
        }
        break;
      }
      case 'scissor': {
        const count = Math.max(3, Math.min(12, Math.round(num(op.leaves, 6))));
        const span = len * (1 - .9 * status.position), step = span / count;
        const base = op.slideTo === 'end' ? len - span : 0;
        for (let i = 0; i < count; i++) {
          segment(base + i * step, -3, base + (i + 1) * step, 3, 1.3);
          segment(base + i * step, 3, base + (i + 1) * step, -3, 1.3);
        }
        segment(0, 6, len, 6, 1, overhead);
        break;
      }
      case 'roll': {
        // The curtain moves vertically: never draw it as a sideways sliding leaf.
        const remaining = 1 - status.position;
        if (remaining > 0) segment(0, 0, len, 0, 2 + remaining * 4);
        segment(0, 7, len, 7, 5, overhead);
        for (const u of [0, len]) segment(u, -3, u, 10, 2);
        break;
      }
      case 'sectional':
      case 'tilt': {
        const depth = P.S(Math.max(1, num(op.depth, num(op.h, 7))));
        const raised = depth * status.position;
        if (status.position < 1) segment(0, 0, len, 0, 2 + (1 - status.position) * 3);
        for (const u of [0, len]) segment(u, 0, u, depth, 1, overhead);
        if (open) {
          const front = style === 'tilt' ? -raised * .3 : 0;
          const rear = style === 'tilt' ? raised * .7 : raised;
          segment(0, front, len, front, 1.5, overhead);
          segment(0, rear, len, rear, 1.5, overhead);
          for (const u of [0, len]) segment(u, front, u, rear, 1.5, overhead);
          if (style === 'sectional') for (let i = 1; i < 5; i++) segment(0, raised * i / 5, len, raised * i / 5, 1, overhead);
          else segment(0, front, len, rear, 1, overhead);
        }
        break;
      }
      case 'side_sectional': {
        const end = op.slideTo === 'end', u = end ? len : 0;
        const depth = P.S(Math.max(1, num(op.depth, num(op.w, 9))));
        const remaining = len * (1 - status.position);
        segment(end ? 0 : len - remaining, 0, end ? remaining : len, 0, 3);
        if (open) segment(u, 0, u, depth * status.position, 3);
        segment(u + (end ? -4 : 4), 0, u + (end ? -4 : 4), depth, 1, overhead);
        break;
      }
      case 'swing':
      default: {
        const leaves = Math.max(1, Math.min(2, Math.round(num(op.leaves, 1))));
        const ratio = clamp(num(op.leafRatio, 0.5), 0.1, 0.9);
        for (let i = 0; i < leaves; i++) {
          // Hinge at the outer end of each leaf, so a double door opens from
          // the middle outward the way real ones do.
          const leafLen = leaves === 1 ? len : len * (i === 0 ? ratio : 1 - ratio);
          const hingeT = leaves > 1 ? (i === 0 ? 0 : len) : (hingeAtStart ? 0 : len);
          const hx = x1 + ux * hingeT, hy = y1 + uy * hingeT;
          const dirAlong = leaves > 1 ? (i === 0 ? 1 : -1) : (hingeAtStart ? 1 : -1);
          if (open) {
            const angle = status.position * Math.PI / 2;
            const ex = hx + leafLen * (ux * dirAlong * Math.cos(angle) + ix * swingSign * Math.sin(angle));
            const ey = hy + leafLen * (uy * dirAlong * Math.cos(angle) + iy * swingSign * Math.sin(angle));
            nodes.push({ tag: 'line', attrs: { x1: hx, y1: hy, x2: ex, y2: ey, stroke: line, 'stroke-width': 2 } });
            /* The dashed quarter-circle the leaf sweeps through. It is the
             * drawing convention rather than information — the leaf already
             * says which way the door opens — so it is switchable: a plan with
             * many doors close together can read better without it. Narrowest
             * answer first, exactly like coverage: this opening, then the
             * floor, then the house, then on. */
            if (swingArc !== false) {
              const ax = hx + ux * leafLen * dirAlong, ay = hy + uy * leafLen * dirAlong;
              /* The arc has to turn about the HINGE — that is the whole meaning
               * of a swing symbol, and what makes the dashed curve the path the
               * leaf edge actually travels.
               *
               * Of the two 90-degree arcs through these endpoints, one is
               * centred on the hinge and the other on the opposite corner. The
               * wrong one is still a quarter circle, still the right radius and
               * still on the room's side of the wall — so it reads as
               * almost-right, and a check asserting only span and side passes
               * it. The centre is the only thing that separates them.
               *
               * Which flag lands on the hinge depends on the handedness of
               * (along the wall) x (into the room), and THAT FLIPS BETWEEN
               * WALLS: north and east wind one way, south and west the other.
               * The old expression was a constant and so was right on exactly
               * half of them. Compute the turn direction from the two vectors
               * instead — tip about the hinge, round to the closed jamb — and
               * every wall follows from the same arithmetic.
               *
               * `y` grows downward here, so a positive cross product is a
               * clockwise turn on screen, which is SVG's sweep flag 1. */
              const turn = (ix * swingSign) * (uy * dirAlong) - (iy * swingSign) * (ux * dirAlong);
              const sweep = turn > 0 ? 1 : 0;
              nodes.push({
                tag: 'path',
                attrs: { d: `M ${ex} ${ey} A ${leafLen} ${leafLen} 0 0 ${sweep} ${ax} ${ay}`, fill: 'none', stroke: line, 'stroke-width': 1, opacity: 0.55, 'stroke-dasharray': '3 3' },
              });
            }
          } else {
            const ax = hx + ux * leafLen * dirAlong, ay = hy + uy * leafLen * dirAlong;
            nodes.push({ tag: 'line', attrs: { x1: hx, y1: hy, x2: ax, y2: ay, stroke: line, 'stroke-width': 2.6 } });
          }
        }
        break;
      }
      case 'cased':
        break;   // the reveal above is the whole drawing
    }

    // Coverings are thin plan footprints, never front elevations. Only an
    // awning projects away from the wall; vertical travel changes ink density.
    const covering = op.covering;
    const coveringSpec = (bDoc.coverings || {})[covering?.type];
    if (coveringSpec) {
      const t = coveringOpenness(op, states);
      const ink = { stroke: glass, opacity: 0.65 };
      const tick = (a, b, c, d, width = 1, extra = {}) => segment(a, b, c, d, width, { ...ink, ...extra });
      const drawers = {
        none() {},
        mesh() {
          tick(0, 4, len, 4, 4, { opacity: 0.15 });
          const n = Math.max(1, Math.min(120, Math.ceil(len / 5))), step = len / n;
          for (let i = 0; i < n; i++) {
            tick(i * step, 2, (i + 1) * step, 6, 0.7, { opacity: 0.35 });
            tick(i * step, 6, (i + 1) * step, 2, 0.7, { opacity: 0.35 });
          }
        },
        drape() {
          const span = Math.min(len / 2, Math.max(Math.min(4, len / 8), (1 - t) * len / 2));
          for (const side of [0, 1]) {
            const start = side ? len - span : 0;
            for (let i = 0; i < 6; i++) {
              tick(start + span * i / 6, i % 2 ? 6 : 3,
                start + span * (i + 1) / 6, i % 2 ? 3 : 6, 1.5);
            }
          }
        },
        roller() {
          tick(0, 3, len, 3, 1); // head cassette, fixed in plan
          tick(0, 5, len, 5, 2, { opacity: 0.12 + (1 - t) * 0.65 });
        },
        slats() {
          const n = Math.max(1, Math.min(120, Math.ceil(len / 6))), step = len / n;
          for (let i = 0; i < n; i++) {
            const u = (i + 0.5) * step, half = Math.min(step / 2, 3);
            const angle = t * Math.PI / 2;
            tick(u - half * Math.cos(angle), 4 - 2 * Math.sin(angle),
              u + half * Math.cos(angle), 4 + 2 * Math.sin(angle));
          }
        },
        awning() {
          const depth = (1 - t) * clamp(num(covering.projectFt, num(coveringSpec.projectFt, 2)), 0, 20) * P.ppf;
          tick(0, -2, len, -2, 1.5);
          if (!depth) return;
          const corners = [pt(0, -2), pt(len, -2), pt(len, -2 - depth), pt(0, -2 - depth)];
          nodes.push({ tag: 'polygon', attrs: { points: corners.map(p => p.join(',')).join(' '), fill: glass, opacity: 0.15 } });
          // Explicit endpoints also let the envelope pass reserve all travel.
          tick(0, -2, 0, -2 - depth); tick(len, -2, len, -2 - depth);
          tick(0, -2 - depth, len, -2 - depth, 1.5);
        },
      };
      (drawers[coveringSpec.render] || drawers.none)();
    }

    // A sensored opening gets a small state pip, so you can see at a glance
    // which doors are actually being tracked.
    if (op.sensor || op.cover) {
      const mx = (x1 + x2) / 2 + ix * 7, my = (y1 + y2) / 2 + iy * 7;
      nodes.push({ tag: 'circle', attrs: { cx: mx, cy: my, r: 2.6, fill: !status.known ? 'none' : open ? theme.alertRim : theme.powerRim, stroke: !status.known ? theme.alertRim : 'none', 'stroke-dasharray': !status.known ? '2 1' : undefined, opacity: 0.9 } });
    }
    return nodes;
  }

  /* Effective light transmission of an opening: the boundary it sits in times
   * its own type times its curtain. One number, so the daylight model never has
   * to know what a grill is. */
  /* How open a covering is, 0 (shut) .. 1 (out of the way).
   *
   * Bound to a cover entity it follows that live, on Home Assistant's own
   * scale: `current_position` where the cover reports one, its open/closed
   * state where it does not. Unbound it is whatever the opening was set to by
   * hand. An unavailable cover reads as OPEN, the same rule the doors use —
   * a dead motor should degrade to the drawn default rather than claim the
   * room is dark when nothing knows. */
  function coveringOpenness(op, states) {
    const c = op.covering;
    if (!c) return 1;
    if (c.entity) {
      const st = states && states[c.entity];
      if (st) {
        const p = st.attributes && st.attributes.current_position;
        if (typeof p === 'number') return clamp(p / 100, 0, 1);
        if (st.state === 'closed' || st.state === 'closing') return 0;
        if (st.state === 'open' || st.state === 'opening') return 1;
      }
      /* Bound but silent: fall through to the hand-set position, which is the
       * last thing anybody actually said about it. */
    }
    return clamp(num(c.position, 100) / 100, 0, 1);
  }

  /* What a covering lets through at its current position. */
  function coveringTransmission(op, bDoc, states) {
    const c = op.covering;
    if (!c || !c.type || c.type === 'none') return 1;
    const spec = (bDoc.coverings || {})[c.type];
    if (!spec) return 1;
    const openness = coveringOpenness(op, states);
    const lo = num(spec.closed, 0.1), hi = num(spec.open, 1);
    return clamp(lo + (hi - lo) * openness, 0, 1);
  }

  function openingTransmission(op, bDoc, boundaryType, states) {
    const t = (bDoc.openingTypes || {})[op.type] || {};
    const b = (bDoc.types || {})[boundaryType] || {};
    const closed = num(op.transmission, num(t.transmission, 1));
    const position = t.openTransmission !== undefined ? openingState(op, t, states).position : 0;
    const own = closed + (num(t.openTransmission, closed) - closed) * position;
    /* `curtain` is the flat factor this predates coverings with. Both apply:
     * a document that set one keeps working, and a covering is the richer way
     * to say the same thing. */
    const thru = num(op.curtain, 1) * coveringTransmission(op, bDoc, states);
    const wall = num(b.transmission, 0);
    // An opening is a hole: it is at least as transmissive as its own type,
    // never limited by the wall it is cut into. The wall's own transmission
    // only matters for the runs BESIDE the opening.
    void wall;
    return clamp(own * thru, 0, 1);
  }

  /* ---------------------------------------------------------------- markers */

  /* `onRule` per type, because "on" means three different things:
   *
   *   default   state === 'on'      — a light, a switch, a contact
   *   notOff    anything but 'off'  — a climate entity reports an hvac_mode and
   *                                   is never literally "on"
   *   numeric   a parseable number  — a meter. Its state IS the reading, so it
   *                                   is never any of the words above, and
   *                                   without this rule a solar array reporting
   *                                   4 kW draws in the OFF style with its
   *                                   readout suppressed. A meter that is
   *                                   reporting is a meter that is working.
   *   momentary no on-state at all   — a scene, a button. Its state is the last
   *                                   time it fired, so `unknown` is its normal
   *                                   resting value and must NOT draw as dead:
   *                                   a scene nobody has run yet is fine, not
   *                                   broken.
   *
   * `offStates` beats all of them. Where a domain's off-states are simply a
   * list of words — closed, locked, idle — saying so is plainer than inventing
   * a rule name for each one.
   */
  function stateOf(type, st) {
    const momentary = type.onRule === 'momentary' || type.onRule === 'never';
    if (!st || st.state === undefined || (!momentary && (st.state === 'unavailable' || st.state === 'unknown'))) {
      return { key: momentary && st ? 'off' : 'unavailable', on: false, dead: !(momentary && st) };
    }
    let on;
    if (Array.isArray(type.offStates)) on = !type.offStates.includes(st.state);
    else if (momentary) on = false;
    else if (type.onRule === 'notOff') on = st.state !== 'off'
      && !(st.state === 'closed' && type.domains?.includes('cover'));
    else if (type.onRule === 'numeric') on = isFinite(parseFloat(st.state));
    else on = st.state === 'on';
    return { key: on ? 'on' : 'off', on, dead: false };
  }

  function badgeText(kind, st, item, share) {
    if (!st) return '';
    const a = st.attributes || {};
    switch (kind) {
      case 'percentage': return a.percentage != null && st.state === 'on' ? `${Math.round(a.percentage)}%` : '';
      case 'temperature': return a.temperature != null ? `${a.temperature}°` : '';
      /* The state itself, for the things whose state IS a word worth reading —
       * a timer that is `active`, a dropdown sitting on `Night`. Truncated
       * rather than wrapped: a marker is 17px across and a long option name
       * would draw over the room next door. */
      case 'state': {
        const s = String(st.state);
        if (s === 'unavailable' || s === 'unknown') return '';
        const pretty = s.replace(/_/g, ' ');
        return pretty.length > 12 ? pretty.slice(0, 11) + '…' : pretty;
      }
      case 'value': {
        const raw = parseFloat(st.state);
        if (!isFinite(raw)) return '';
        const scaled = raw * num(item.props && item.props.scale, num(share, 1));
        const unit = a.unit_of_measurement || '';
        if (unit === 'W' && Math.abs(scaled) >= 1000) return `${(scaled / 1000).toFixed(2)}kW`;
        return `${Math.round(scaled)}${unit}`;
      }
      default: return '';
    }
  }

  /* A label is intentionally a small interpolation language, not executable
   * JavaScript or a second Home Assistant template engine. It is safe in the
   * editor, SVG export, and generated card because the result remains a scene
   * node's textContent all the way through. */
  function labelText(template, st, item) {
    const attrs = (st && st.attributes) || {};
    const raw = st && st.state !== undefined ? String(st.state) : '—';
    const source = String(template || '{{ value }}');
    const scalar = (value) => {
      if (value === undefined || value === null) return '';
      if (typeof value === 'object') {
        try { return JSON.stringify(value); } catch { return ''; }
      }
      return String(value);
    };
    return source.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, token) => {
      const key = token.trim();
      if (key === 'value' || key === 'state') return raw;
      if (key === 'unit') return scalar(attrs.unit_of_measurement);
      if (key === 'name') return scalar(attrs.friendly_name || item.name || item.entity);
      if (key === 'entity') return scalar(item.entity);
      if (key.startsWith('attr.') || key.startsWith('attributes.')) {
        const path = key.replace(/^(?:attr|attributes)\./, '').split('.').filter(Boolean);
        let value = attrs;
        for (const part of path) value = value && typeof value === 'object' ? value[part] : undefined;
        return scalar(value);
      }
      return whole;
    });
  }

  function thresholdColour(value, rules, theme, fallback) {
    const reading = Number.parseFloat(value);
    if (!Number.isFinite(reading) || !Array.isArray(rules)) return fallback;
    const match = rules
      .map((rule) => ({ at: Number(rule && rule.at), color: rule && rule.color }))
      .filter((rule) => Number.isFinite(rule.at) && rule.color)
      .sort((a, b) => b.at - a.at)
      .find((rule) => reading >= rule.at);
    return match ? colour(match.color, theme, fallback) : fallback;
  }

  function labelMetrics(item, type, text) {
    const props = (item && item.props) || {};
    const defs = (type && type.defaults) || {};
    const fontSize = num(props.fontSize, num(defs.fontSize, 12));
    const padX = num(props.paddingX, num(defs.paddingX, 7));
    const padY = num(props.paddingY, num(defs.paddingY, 4));
    const glyphs = Math.max(1, Array.from(String(text || '')).length);
    return {
      fontSize,
      padX,
      padY,
      width: Math.max(fontSize + padX * 2, glyphs * fontSize * 0.62 + padX * 2),
      height: fontSize * 1.25 + padY * 2,
    };
  }

  /* Splitting one meter across several arrays.
   *
   * A house with two solar arrays usually has ONE inverter sensor, so both
   * markers bind the same entity and both would otherwise print the whole
   * house's output — twice, in two places, which reads as double the real
   * generation. The split is by installed capacity, `cols x rows x wattPerPanel`,
   * because that is what actually determines how much of the total each array
   * contributed and it is a number already on the marker for drawing reasons.
   *
   * An explicit `share` wins, and an explicit `scale` wins over both: a
   * string-level monitor that genuinely reports per-array should not be divided
   * by anything. One marker on an entity gets 1, which is why nothing changes
   * for the ordinary single-array case. */
  function shareMap(items, library) {
    const byEntity = new Map();
    for (const item of items || []) {
      const type = resolveType(library, item);
      if (!type || !item.entity) continue;
      const d = type.defaults || {}, p = item.props || {};
      if (p.wattPerPanel === undefined && d.wattPerPanel === undefined) continue;
      const kwp = Math.max(1,
        num(p.cols, num(d.cols, 1)) * num(p.rows, num(d.rows, 1)) * num(p.wattPerPanel, num(d.wattPerPanel, 1)));
      if (!byEntity.has(item.entity)) byEntity.set(item.entity, []);
      byEntity.get(item.entity).push({ id: item.id, kwp, declared: p.share });
    }
    const out = {};
    for (const [, list] of byEntity) {
      /* A declared share is taken off the top and the REST is split by
       * capacity, so the pieces still add up to the meter's own reading. The
       * naive version — declared shares alongside capacity fractions of the
       * whole — makes the markers sum to more than the house generated, which
       * is the one number on the plan somebody will check against their bill. */
      const declared = list.filter((x) => x.declared !== undefined);
      const rest = list.filter((x) => x.declared === undefined);
      const claimed = clamp(declared.reduce((n, x) => n + num(x.declared, 0), 0), 0, 1);
      const pool = list.length > 1 ? 1 - claimed : 1;
      const total = rest.reduce((n, x) => n + x.kwp, 0) || 1;
      for (const x of declared) out[x.id] = x.declared;
      for (const x of rest) out[x.id] = (x.kwp / total) * pool;
    }
    return out;
  }

  /* Lamp colour, in the order a real light actually tells you about itself.
   *
   * The last resort is the fixture's OWN declared colour temperature rather
   * than a single theme warm-white, so a 2200 K festoon and a 4000 K tube in
   * the same room still read as different lamps when neither can report. The
   * kelvin ramp lives in `lighting.js` so a pool and its marker cannot end up
   * disagreeing about the colour of the same bulb. */
  function lampColour(st, theme, fallbackKelvin) {
    const a = (st && st.attributes) || {};
    if (Array.isArray(a.rgb_color) && a.rgb_color.length === 3) return `rgb(${a.rgb_color.join(',')})`;
    if (typeof a.color_temp_kelvin === 'number') return Light().kelvinColour(a.color_temp_kelvin);
    if (Array.isArray(a.hs_color) && a.hs_color.length === 2) return `hsl(${a.hs_color[0]},${a.hs_color[1]}%,60%)`;
    if (typeof fallbackKelvin === 'number') return Light().kelvinColour(fallbackKelvin);
    return theme.lampWarm;                       // even a plain on/off lamp reads as lit
  }

  /* Motion.
   *
   * Emitted as a <style> node in `defs`, so the editor and the exported file
   * get exactly the same rules from the same place — the alternative is a
   * stylesheet in the editor and a duplicate string in the exporter, which is
   * the drift this whole module exists to prevent.
   *
   * Every animation is state-driven and stops when the state does: blades turn
   * only while a fan is running, a siren pulses only while it is sounding. The
   * reduced-motion query is honoured because a plan that throbs is unusable for
   * some people and merely decorative for everyone else. */
  const MOTION_CSS = [
    '@keyframes fpsSpin{to{transform:rotate(360deg)}}',
    '@keyframes fpsPulse{0%,100%{opacity:.16}50%{opacity:.42}}',
    '@keyframes fpsRipple{0%{opacity:.5;transform:scale(.35)}100%{opacity:0;transform:scale(1)}}',
    '@keyframes fpsDrift{0%{opacity:0}25%{opacity:.6}100%{opacity:0;transform:translateX(9px)}}',
    '@keyframes fpsBreathe{0%,100%{opacity:.55}50%{opacity:1}}',
    /* A command in flight. Deliberately faster than every other animation here
     * (0.75s against 1.4-3s) so "working on it" cannot be read as the steady
     * breathing of a sensor that is simply live. */
    '@keyframes fpsPending{0%,100%{opacity:.34}50%{opacity:1}}',
    '.fps-spin{animation:fpsSpin var(--fps-d,1.4s) linear infinite;transform-box:view-box;transform-origin:var(--fps-o,50% 50%)}',
    '.fps-pulse{animation:fpsPulse 2.2s ease-in-out infinite}',
    '.fps-ripple{animation:fpsRipple 2.4s ease-out infinite;transform-box:fill-box;transform-origin:center}',
    '.fps-drift{animation:fpsDrift 2.6s ease-out infinite}',
    '.fps-breathe{animation:fpsBreathe 3s ease-in-out infinite}',
    '.fps-pending{animation:fpsPending .75s ease-in-out infinite}',
    /* Step lighting that climbs. Real progressive stair light runs up the
     * flight rather than switching on together, so each step's delay is its own
     * index — `--fps-i` — and the loop is long enough to read as a climb rather
     * than a flicker. */
    '@keyframes fpsStep{0%,70%,100%{opacity:.35}12%{opacity:1}}',
    '.fps-step{animation:fpsStep 2.6s ease-in-out infinite;animation-delay:calc(var(--fps-i,0) * .13s)}',
    /* Pending is the one animation that still has to say something with the
     * motion switched off: the others are decoration over a state you can
     * already read, this one IS the state. So it degrades to a static dashed,
     * half-lit marker rather than to nothing. */
    '@media (prefers-reduced-motion:reduce){.fps-spin,.fps-pulse,.fps-ripple,.fps-drift,.fps-breathe,.fps-step{animation:none}'
      + '.fps-pending{animation:none;opacity:.62;stroke-dasharray:2 2}}',
  ].join('');

  /* Coverage shapes — what a device reaches, drawn from its own numbers.
   *
   * `style` is the only thing that varies, and it comes from the library, so a
   * new device type gets coverage by declaring `render.cone.style` rather than
   * by anything being added here. All five share the same inputs: where the
   * marker is, which way it faces, how wide, how far.
   *
   * Angles follow the same screen frame as everything else: 0 deg points UP the
   * screen, and positive turns clockwise, which is what someone dragging a
   * rotation handle expects. */
  function coneNodes(cone, o) {
    const style = (typeof cone === 'string' ? cone : cone.style) || 'vision';
    const opacity = num(typeof cone === 'object' ? cone.opacity : null, 0.16);
    const R = o.P.S(Math.max(0.5, o.range));
    const half = clamp(o.fov, 5, 360) / 2;
    const anim = (cls) => (o.live && o.motion ? cls : null);
    const at = (deg, rad) => [o.cx + Math.sin(deg * RAD) * rad, o.cy - Math.cos(deg * RAD) * rad];

    /* An arc/wedge as a path. `sweep` over 180 needs the large-arc flag, which
     * is the one piece of SVG arc syntax that silently draws the wrong half. */
    const wedge = (rad, from, to) => {
      const [x1, y1] = at(from, rad), [x2, y2] = at(to, rad);
      const large = to - from > 180 ? 1 : 0;
      return `M ${o.cx} ${o.cy} L ${x1} ${y1} A ${rad} ${rad} 0 ${large} 1 ${x2} ${y2} Z`;
    };
    const arc = (rad, from, to) => {
      const [x1, y1] = at(from, rad), [x2, y2] = at(to, rad);
      const large = to - from > 180 ? 1 : 0;
      return `M ${x1} ${y1} A ${rad} ${rad} 0 ${large} 1 ${x2} ${y2}`;
    };

    const from = o.facing - half, to = o.facing + half;
    const n = [];
    const base = { fill: o.colour, opacity, 'pointer-events': 'none' };

    if (style === 'vision') {
      n.push({ tag: 'path', attrs: Object.assign({ d: wedge(R, from, to), class: anim('fps-pulse') }, base) });
      n.push({ tag: 'path', attrs: { d: arc(R, from, to), fill: 'none', stroke: o.colour, 'stroke-width': 1, opacity: opacity * 2.2, 'pointer-events': 'none' } });
    } else if (style === 'sound') {
      for (let i = 1; i <= 3; i++) {
        n.push({
          tag: 'path',
          attrs: {
            d: arc(R * (i / 3), from, to), fill: 'none', stroke: o.colour,
            'stroke-width': 1.6, 'stroke-linecap': 'round',
            opacity: opacity * (3.4 - i * 0.6), class: anim('fps-breathe'),
            'pointer-events': 'none',
          },
        });
      }
    } else if (style === 'signal') {
      for (let i = 1; i <= 3; i++) {
        n.push({
          tag: 'circle',
          attrs: {
            cx: o.cx, cy: o.cy, r: R * (i / 3), fill: 'none', stroke: o.colour,
            'stroke-width': 1.2, 'stroke-dasharray': '3 5',
            opacity: opacity * (3 - i * 0.5), class: anim('fps-breathe'),
            'pointer-events': 'none',
          },
        });
      }
    } else if (style === 'air') {
      // Three chevrons marching away from the unit along its facing.
      for (let i = 1; i <= 3; i++) {
        const rad = R * (i / 3.4);
        const [ax, ay] = at(o.facing - half * 0.8, rad);
        const [bx, by] = at(o.facing, rad * 1.16);
        const [dx2, dy2] = at(o.facing + half * 0.8, rad);
        n.push({
          tag: 'path',
          attrs: {
            d: `M ${ax} ${ay} L ${bx} ${by} L ${dx2} ${dy2}`, fill: 'none', stroke: o.colour,
            'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            opacity: opacity * (3.2 - i * 0.55), class: anim('fps-drift'),
            'pointer-events': 'none',
          },
        });
      }
    } else if (style === 'screen') {
      // The glass itself, plus the soft cone of what it is pointed at.
      const wpx = o.P.S(Math.max(0.8, o.range * 0.22));
      const [lx, ly] = at(o.facing - 90, wpx / 2), [rx2, ry2] = at(o.facing + 90, wpx / 2);
      n.push({ tag: 'path', attrs: Object.assign({ d: wedge(R, from, to) }, base, { opacity: opacity * 0.8 }) });
      n.push({ tag: 'line', attrs: { x1: lx, y1: ly, x2: rx2, y2: ry2, stroke: o.colour, 'stroke-width': 2.6, 'stroke-linecap': 'round', opacity: 0.9, 'pointer-events': 'none' } });
    }
    return n;
  }

  /* Wrap a run of nodes in a rotation about a point, or return them untouched
   * when there is nothing to turn — a `transform="rotate(0 ...)"` on every
   * marker in the house is noise in the exported file and one more thing to
   * read past in a diff. */
  function rotated(nodes, deg, cx, cy) {
    if (!deg) return nodes;
    return [{ tag: 'g', attrs: { transform: `rotate(${deg} ${cx} ${cy})`, 'pointer-events': 'none' }, children: nodes }];
  }

  /* Which variant this item draws. The item's own choice wins, then the type's
   * preferred one, then the family's default — so a library that gains a nicer
   * default improves every plan that never expressed a preference, and changes
   * nothing for one that did. */
  function variantOf(item, type) {
    const r = (type && type.render) || {};
    const p = (item && item.props) || {};
    return p.variant || r.variant || Shapes().MARKER_DEFAULT[r.family] || null;
  }

  /* Which colour scheme an item is painted in, resolved against the shipped
   * defaults and the document's own (`project.schemes`).
   *
   * The item's own choice first, then whatever the library type names as its
   * default. An item that names none and a type that names none draw in the
   * theme, exactly as everything did before schemes existed — which is what
   * makes this additive rather than a repaint of every plan already out there.
   *
   * `scheme` is a field on the ITEM rather than a declared prop, for the same
   * reason `entity` is: it applies to all 261 types and nothing about it
   * varies per type, so declaring it 261 times would be 261 chances to forget.
   */
  function schemeOf(item, type, custom) {
    const id = (item && item.scheme) || ((type && type.render) || {}).scheme;
    return Shapes().resolveScheme(id, custom);
  }

  /* Per-gang state for a multi-gang marker, one boolean per gang.
   *
   * A 3-gang wall plate is three Home Assistant entities behind one piece of
   * plastic, so `props.channels` binds one entity per gang — the same array
   * `device.extension` already uses for its outlets. The fallback is the point
   * of the function: a gang with no channel bound follows the marker's OWN
   * entity, so a switch is useful the moment it is placed and gets more
   * truthful as gangs are bound to it, instead of drawing nothing until all N
   * exist. `gangs` is clamped to the same cap `shapes.js` draws to, so a
   * hand-edited project asking for 40 gangs gets a plate, not a smear.
   *
   * Returns null when the item is not ganged at all, which every family that
   * does not read gangs treats as absent.
   */
  function gangStates(item, states, fallbackOn) {
    const p = (item && item.props) || {};
    if (p.gangs === undefined && !Array.isArray(p.channels)) return null;
    const chans = Array.isArray(p.channels) ? p.channels : [];
    const n = clamp(Math.round(num(p.gangs, chans.length || 1)), 1, Shapes().SWITCH_MAX_GANGS);
    const out = [];
    for (let i = 0; i < n; i++) {
      const ch = chans[i];
      const st = ch && ch.entity && states ? states[ch.entity] : null;
      out.push(st ? st.state === 'on' : !!fallbackOn);
    }
    return out;
  }

  /* How big the marker is DRAWN, in px.
   *
   * `render.resize` names the property the edge handles drag and the unit it is
   * in. `ft` means the thing has a real footprint — a ceiling fan's sweep, an
   * AC's width — and is drawn to the plan's scale, so zooming keeps it honest
   * against the room. `px` means it does not: a smoke detector drawn to true
   * scale is a 4-inch dot nobody can tap, so its marker size is simply a
   * drawing decision and is stored as one.
   *
   * Exported because the canvas draws its resize handles from this. A handle
   * that sits somewhere other than the edge it resizes is worse than no handle.
   */
  function markerRadius(item, type, P) {
    const r = (type && type.render) || {};
    const p = (item && item.props) || {};
    const d = (type && type.defaults) || {};
    const rz = r.resize;
    if (rz && rz.prop) {
      const v = num(p[rz.prop], num(d[rz.prop], null));
      if (v !== null && v > 0) {
        return rz.unit === 'ft'
          ? Math.max(3, P.S(v) / 2)
          : Math.max(3, v);
      }
    }
    return num(r.size, 8.5);
  }

  /* How big it is drawn on BOTH axes.
   *
   * `render.resize` is one property and one number, so every family drawer
   * derived its whole geometry from `c.R` and a shape could only ever grow
   * proportionally. That is correct for a fan's sweep or a smoke detector's
   * disc, and wrong for anything with a real footprint that is not square: a
   * signage board is long and slim, and "make it narrower" was not expressible.
   *
   * `render.resize2` names the second property. A type that declares none gets
   * `{ rx, ry }` both equal to `markerRadius()`, so every existing marker is
   * byte-identical and `markerRadius` keeps its signature for the four callers
   * that only ever want one number.
   *
   * `aspect` is what the second axis is worth BEFORE anybody sets it, as a
   * fraction of the first — so a type that gains a second axis draws sensibly
   * on plans that predate it instead of collapsing to a square.
   */
  function markerExtent(item, type, P) {
    const rx = markerRadius(item, type, P);
    const rz2 = ((type && type.render) || {}).resize2;
    if (!rz2 || !rz2.prop) return { rx, ry: rx };
    const p = (item && item.props) || {};
    const d = (type && type.defaults) || {};
    const v = num(p[rz2.prop], num(d[rz2.prop], null));
    if (v !== null && v > 0) {
      return { rx, ry: rz2.unit === 'ft' ? Math.max(2, P.S(v) / 2) : Math.max(2, v) };
    }
    return { rx, ry: Math.max(2, rx * num(rz2.aspect, 1)) };
  }

  /* A small control drawn on a run. Its shape and dimensions are library data;
   * the renderer only supplies state colours and geometry. The inset highlight
   * is what makes the legacy-style capsule read as a thick button instead of
   * another short piece of LED tape. */
  function affordanceNodes(spec, x, y, angle, fill, stroke) {
    if (!spec || spec.shape !== 'bar') return [];
    const w = Math.max(8, num(spec.width, 36));
    const h = Math.max(5, num(spec.height, 10));
    const lip = Math.min(h * 0.18, w * 0.12);
    const transform = angle ? `rotate(${angle} ${x} ${y})` : null;
    return [
      { tag: 'rect', attrs: {
        x: x - w / 2, y: y - h / 2, width: w, height: h, rx: h / 2,
        fill, stroke, 'stroke-width': num(spec.strokeWidth, 1.2), transform,
      } },
      { tag: 'rect', attrs: {
        x: x - w / 2 + lip, y: y - h / 2 + lip, width: w - 2 * lip, height: h - 2 * lip,
        rx: h / 2 - lip, stroke, 'stroke-width': lip * 0.5,
        fill: '#ffffff', 'fill-opacity': 0.42, opacity: num(spec.highlightOpacity, 0.34),
        transform, 'pointer-events': 'none',
      } },
    ];
  }

  function plugBound(item) {
    return item?.props?.smartPlug === true && /^switch\.[a-z0-9_]+$/.test(item.entity);
  }

  // Keep the appliance silhouette. The small plug reports outlet power
  // separately, without implying a motor, heating cycle or sensor is live.
  function outletBadge(x, y, r, state) {
    const on = state === 'on', unknown = !on && state !== 'off';
    const fill = unknown ? '#9e3f49' : on ? '#087864' : '#576276';
    const symbol = unknown ? 'M-2.6-2.5a2.7 2.7 0 1 1 4 2.4L0 1V2M0 5v.1'
      : 'M-2-5V-2M2-5V-2M-4-2H4A4 4 0 0 1-4-2ZM0 2V5';
    return { tag: 'g', attrs: { transform: `translate(${x} ${y}) scale(${r / 8})`,
      'pointer-events': 'none', 'data-outlet': unknown ? 'unknown' : state }, children: [
      { tag: 'circle', attrs: { cx: 0, cy: 0, r: 8, fill, stroke: '#fff', 'stroke-width': 1.2 } },
      { tag: 'path', attrs: { d: symbol, stroke: '#fff', 'stroke-width': 1.6, 'stroke-linecap': 'round',
        fill: on ? '#fff' : 'none' } },
    ] };
  }

  function markerNodes(item, type, theme, P, states, ctx) {
    const r = type.render || {};
    const [fx, fy] = item.at || [0, 0];
    const cx = P.X(fx), cy = P.Y(fy);
    const st = item.entity && states ? states[item.entity] : null;
    const outlet = plugBound(item);
    const sk = stateOf(outlet ? {} : type, st);
    const sty = (type.states && (type.states[sk.key] || type.states.off)) || {};
    const isLamp = (item.kind || type.kind) === 'fixture';
    const out = isLamp ? ctx.lampOutput || Light().lampOutput(item, type, st, ctx.lightCfg) : null;
    const litColour = isLamp && sk.on ? lampColour(st, theme, out && out.kelvin) : null;
    /* What this thing is made of, if anybody said. See `SCHEMES` in shapes.js
     * for the four colours and the two rules; the ones that matter here are
     * that a LIT fixture is never painted (light beats paint — a lamp draws in
     * the colour it is emitting whatever its body is) and neither is an entity
     * that REPORTS itself unavailable, which has to keep the dead-entity
     * styling that is the only thing saying it is dead.
     *
     * `st &&` is load-bearing. `stateOf` answers "unavailable" for an item with
     * no entity bound at all, and for every item on the plan when live states
     * are switched off — which is most of a plan for most of the time somebody
     * is drawing one. Without this, choosing a colour would appear to do
     * nothing until the marker was wired up, which is exactly backwards: you
     * pick what a fan looks like while you are placing fans. A dead entity is
     * one that HAS a state and that state says unavailable. */
    const sch = (st && sk.key === 'unavailable') ? null : schemeOf(item, type, ctx && ctx.schemes);
    /* The rim a running marker draws in. The scheme's accent takes it — that
     * is what an LED ring or a status light IS — but only when the scheme
     * actually distinguishes one from its outline: a scheme that does not
     * would make ON and OFF the same picture, and this plan's first job is to
     * say what is on. In that case the theme's own live colour still wins. */
    const liveRim = sch && sch.accent !== sch.line ? sch.accent : colour(sty.stroke, theme, theme.offRim);
    const fill = litColour || (sch ? sch.fill : colour(sty.fill, theme, theme.offFill));
    const stroke = litColour
      ? colour('@lampRim', theme, theme.offRim)
      : (sch ? (sk.on ? liveRim : sch.line) : colour(sty.stroke, theme, theme.offRim));
    const lampRGB = litColour && Light().parseColour(litColour);
    // The glyph lies over the actual light colour. Choose its ink from
    // that surface, even on a fixture with a dark body or an RGB lamp.
    const glyphC = lampRGB ? (0.213 * lampRGB[0] + 0.715 * lampRGB[1] + 0.072 * lampRGB[2] > 145 ? '#563713' : '#fffdf6')
      : sch ? sch.glyph : colour(sty.glyph, theme, theme.glyphOff);
    const relief = isLamp && !ctx?.lowDetail && (!st || !sk.dead);
    const nodes = [];
    const shape = r.shape || 'disc';
    const props = item.props || {};
    const defs = type.defaults || {};
    const facing = num(props.rot, num(defs.rot, 0));
    /* A dumb on/off switch cannot report a level, so it counts as full — the
     * same "cannot report -> full" rule `lampOutput` already applies to the
     * lumens total applies here too, so a marker's own bulbs never look dimmer
     * than the room they are supposedly lighting. Only a real dimmer's
     * `brightness` attribute pulls this below 1. */
    const bright = out ? clamp(out.brightness, 0.15, 1) : 1;
    const lightCfg = (ctx && ctx.lightCfg) || Light().DEFAULTS;
    const modelOn = isLamp && !!out && lightCfg.enabled !== false;
    /* 0 by day, 1 at full night: how far the dark is up. A lamp's light is
     * lost in sunlight, so its halo fades with the day — but never to nothing,
     * or the editor would hide what is switched on. */
    const nightness = ctx && Number.isFinite(ctx.nightness) ? clamp(ctx.nightness, 0, 1) : 1;

    /* What a lit fitting draws, in two parts.
     *
     *   light — a `layer: 'light'` DESCRIPTOR, not a drawable node. The builder
     *           composes every lamp's field into the scrim's mask — light CUTS
     *           the night, brightest under the fitting and fading with
     *           distance by the lamp's own lumens — and into the tint layer,
     *           the lamp's colour on what it lights. Both are held to the
     *           lamp's light zone.
     *   glow  — the soft halo at the fitting itself, in the glow layer.
     *
     * Every lamp glows unless its type says otherwise: nine lighting types (a
     * bollard, a pendant, a chandelier…) once shipped no `render.glow` block
     * and drew nothing. With the light model off there is no night to cut, so
     * the halo is sized from the fitting's pool spread and is all there is. */
    const glowDef = r.glow || (isLamp ? { enabled: true } : null);
    let glow = null;
    let light = null;
    const len = num(props.len, num(defs.len, num(r.len, 4)));
    const rotDeg = num(props.rot, num(defs.rot, 0));
    if (sk.on && glowDef && glowDef.enabled !== false) {
      const spreadFt = out ? out.beam : num(glowDef.spread, 2.4);
      const ft = modelOn
        ? clamp(out.throwFt * 0.45, 0.8, 4) * (0.6 + 0.4 * bright)
        : spreadFt * (0.6 + 0.4 * bright) * 1.75;
      glow = {
        ft,
        gradient: glowGradient(litColour, theme.glow),
        opacity: num(theme.glowOpacity, 0.5) * bright
          * (isLamp ? clamp(num(lightCfg.glow, 1), 0, 4) : 1)
          * (modelOn ? 0.45 + 0.55 * nightness : 1),
        /* Light ADDS at night: a halo screened over a dark floor brightens
         * it. By day a screen over a pale floor all but vanishes, which would
         * hide what is switched on from somebody placing lamps, so it paints
         * normally. */
        blend: ctx && ctx.night && !ctx.flat ? 'screen' : null,
      };
      if (modelOn && out.poolFt > 0 && shape !== 'perimeter') {
        /* A tube or a strip spreads the same lumens along its length, so the
         * light under any one point of it is lower and its field is an
         * ellipse along the run. */
        const along = shape === 'line' ? clamp(1 / (1 + len / (2.5 * out.throwFt)), 0.12, 1) : 1;
        const peakFc = out.peakFc * along;
        const reachFt = Light().reachFor(peakFc, out.throwFt, lightCfg);
        if (reachFt > 0) {
          light = {
            kind: shape === 'line' ? 'line' : 'point',
            cx, cy, rx: P.S(reachFt + (shape === 'line' ? len / 2 : 0)), ry: P.S(reachFt),
            rot: shape === 'line' ? rotDeg : 0,
            peakFc, throwFt: out.throwFt, reachFt, colour: glow.gradient.colour,
          };
        }
      }
      const base = { 'pointer-events': 'none', opacity: glow.opacity, 'mix-blend-mode': glow.blend };
      if (glow.opacity > 0.004 && shape === 'line') {
        /* A tube glows along its length. Wrapped in a group because the zone
         * mask is applied to the node the layer holds, and a mask on an
         * element with its own rotate() would be rotated along with it. */
        nodes.push({
          tag: 'g', layer: 'glow', glowGradient: glow.gradient, attrs: base,
          children: [{ tag: 'ellipse', attrs: {
            cx, cy, rx: P.S(len / 2 + ft * 0.75), ry: P.S(ft),
            transform: rotDeg ? `rotate(${rotDeg} ${cx} ${cy})` : null,
            fill: `url(#${glow.gradient.id})`,
          } }],
        });
      } else if (glow.opacity > 0.004 && shape !== 'perimeter') {
        nodes.push({
          tag: 'circle', layer: 'glow', glowGradient: glow.gradient,
          attrs: Object.assign({ cx, cy, r: P.S(ft), fill: `url(#${glow.gradient.id})` }, base),
        });
      }
      if (light) nodes.push({ tag: 'g', layer: 'light', light, attrs: {} });
    }

    /* Coverage: what a camera sees, what a speaker throws, where an AC blows.
     * One code path for all of them, driven entirely by the type's declared
     * `render.cone.style` plus the item's own fov/range/rot — so adding it to a
     * new device is a library entry, never a branch here.
     *
     * Whether it is drawn at all is THREE answers, narrowest first: this item's
     * own `cone` prop, else the type's `defaults.cone`, else on. A type that
     * declares neither behaves exactly as it always has, which is what lets
     * `device.pir` and `device.camera` default to OFF without touching the
     * speaker, the AC or the router. The reasoning is the same one that made
     * coverage a per-floor setting: a house whose sensors sit close together
     * ends up with more wedge than plan, and a detection cone is the worst
     * offender because vision sensors cluster at doors and corners.
     *
     * `fov` and `range` are still read and still stored while it is off — they
     * are what the wedge is drawn FROM, so turning it back on costs nothing. */
    const coneOn = props.cone !== undefined ? props.cone !== false : defs.cone !== false;
    if (!outlet && r.cone && coneOn && (!ctx || ctx.coverage !== false)) {
      for (const n of coneNodes(r.cone, {
        cx, cy, P, theme, facing, live: sk.on,
        fov: num(props.fov, num(defs.fov, 90)),
        range: num(props.range, num(defs.range, 14)),
        colour: sk.on ? (litColour || colour(sty.stroke, theme, theme.offRim)) : colour('@glyphOff', theme, '#9aa4b6'),
        motion: !ctx || ctx.motion !== false,
      })) nodes.push(n);
    }

    /* A type that names a FAMILY draws itself from the marker registry, and the
     * item may pick which variant of it. This branch comes first so `family`
     * wins over `shape`; a type that names none falls through to the shape
     * chain below exactly as before, which is what makes this additive rather
     * than a migration everything had to be dragged through at once. */
    const family = r.family;
    if (family && Shapes().MARKERS[family]) {
      const a2 = (st && st.attributes) || {};
      /* One number the variants that show a LEVEL can read — a tank's fill, a
       * battery's charge, a blind's position, a fan's speed. Each domain calls
       * it something different and none of them is worth a branch inside a
       * drawing function. */
      const cover = family === 'cover' || (family === 'contact' && type.domains?.includes('cover'));
      const reported = a2.current_position;
      const position = cover && st && !sk.dead
        ? Number.isFinite(reported) && reported >= 0 && reported <= 100 ? reported
          : st.state === 'closed' ? 0 : st.state === 'open' ? 100 : undefined
        : undefined;
      const pct = cover ? position : num(a2.percentage, num(a2.current_position, num(a2.battery_level, num(parseFloat(st && st.state), 60))));
      /* `RY` is the second half of the footprint, and it is passed ONLY by a
       * type that declares a `resize2`.
       *
       * `markerExtent` answers `{ rx, ry: rx }` for a type with no second axis,
       * which is the right answer for hit geometry and for the resize handles.
       * It is the wrong thing to hand a DRAWER: a variant that reads `c.RY` as
       * its depth would then draw a set-top box switched to the flat-panel look
       * as deep as it is wide, because "no second axis" and "a second axis that
       * happens to equal the first" would look identical to it. Undefined says
       * the one thing the drawer needs to know — nobody has named a depth, so
       * use your own proportion — and every drawer already tests for it. */
      const ext2 = markerExtent(item, type, P);
      const kitSt = typeof props.light === 'string' && props.light && states ? states[props.light] : null;
      const kitLamp = typeof props.light === 'string' && props.light ? {
        on: !!kitSt && !['off', 'unavailable', 'unknown'].includes(kitSt.state),
        colour: kitSt ? lampColour(kitSt, theme, num(props.kelvin, 3000)) : null,
        bright: kitSt && kitSt.attributes && typeof kitSt.attributes.brightness === 'number'
          ? clamp(kitSt.attributes.brightness / 255, 0.15, 1) : 1,
      } : null;
      const nodes2 = Shapes().marker(family, variantOf(item, type), {
        cx, cy, R: ext2.rx, RY: (type.render || {}).resize2 ? ext2.ry : undefined,
        fill, line: stroke, glyph: glyphC,
        accent: litColour || (sch ? sch.accent : colour('@fanRim', theme, '#2fb5a4')),
        facing, on: sk.on, pct,
        device: type.kind === 'device' ? item.type : undefined,
        unbound: !item.entity,
        positionUnknown: cover && !!item.entity && position === undefined,
        lockState: family === 'lock' && item.entity ? st?.state || 'unknown' : undefined,
        relief: !ctx?.lowDetail && (!st || !sk.dead),
        /* Only lamp families read this — a dimmed light's own bulbs should look
         * dimmed, not just the room glow around them. Every other family
         * ignores it, so it is harmless to always pass. */
        bright: isLamp ? bright : 1,
        spin: sk.on && !outlet && (!ctx || ctx.motion !== false),
        period: sk.on ? `${(2.6 - 2.15 * (clamp(num(a2.percentage, 100), 0, 100) / 100)).toFixed(2)}s` : null,
        /* Only the multi-gang families read this — a wall switch's gangs are
         * separate entities behind one plate. Passed always, like `bright`,
         * because a family that ignores it costs nothing. */
        gangs: gangStates(item, states, sk.on),
        /* A light built into this thing (`props.light`): its own on-state,
         * colour and level, so a fan's diffuser is lit by the LIGHT and not by
         * the motor. Null when there is none, and every family ignores it but
         * the ones with a lamp in them. */
        lamp: kitLamp,
        p: props,
      });
      for (const n of nodes2) nodes.push(n);
      /* A look with no diffuser of its own still shows its light is on: a
       * small lamp at the hub. */
      if (kitLamp && !/^(lightkit|plank)/.test(String(variantOf(item, type) || ''))) {
        nodes.push({ tag: 'circle', attrs: {
          cx, cy, r: Math.max(2, ext2.rx * 0.16),
          fill: kitLamp.on ? kitLamp.colour : colour('@offFill', theme, '#f2f5fa'),
          stroke: kitLamp.on ? colour('@lampRim', theme, '#e0a52c') : stroke, 'stroke-width': 1,
          opacity: kitLamp.on ? 0.45 + 0.55 * kitLamp.bright : 1,
        } });
      }
      /* `sense` is the fallback family — a plain body with no detail of its
       * own — so the type's icon still has to go inside it. Every other family
       * draws the object itself and a glyph on top would be a second opinion. */
      if (family === 'sense' && r.icon) {
        const spin2 = r.rotateIcon ? facing : 0;
        nodes.push(...rotated(Shapes().icon(r.icon, cx, cy, glyphC, num(r.iconScale, 0.8)), spin2, cx, cy));
      }
    } else if (shape === 'label') {
      const text = labelText(props.template || defs.template, st, item);
      const metrics = labelMetrics(item, type, text);
      const baseText = colour(props.color || defs.color, theme, theme.wallThick || '#20242b');
      const baseBorder = colour(props.borderColor || defs.borderColor, theme, baseText);
      const rules = props.thresholds || defs.thresholds;
      const thresholdText = thresholdColour(st && st.state, rules, theme, baseText);
      const thresholdBorder = thresholdColour(st && st.state, rules, theme, baseBorder);
      const target = props.thresholdTarget || defs.thresholdTarget || 'text';
      const textColor = target === 'border' ? baseText : thresholdText;
      const borderColor = target === 'text' ? baseBorder : thresholdBorder;
      const borderStyle = props.borderStyle || defs.borderStyle || 'solid';
      const borderWidth = borderStyle === 'none' ? 0 : num(props.borderWidth, num(defs.borderWidth, 1));
      nodes.push({
        tag: 'rect',
        attrs: {
          x: cx - metrics.width / 2, y: cy - metrics.height / 2,
          width: metrics.width, height: metrics.height,
          rx: num(props.borderRadius, num(defs.borderRadius, 4)),
          fill: colour(props.backgroundColor || defs.backgroundColor, theme, 'transparent'),
          stroke: borderColor, 'stroke-width': borderWidth,
          'stroke-dasharray': borderStyle === 'dashed' ? `${Math.max(2, borderWidth * 3)} ${Math.max(2, borderWidth * 2)}` : null,
          transform: facing ? `rotate(${facing} ${cx} ${cy})` : null,
        },
      });
      nodes.push({
        tag: 'text', text,
        attrs: {
          x: cx, y: cy + metrics.fontSize * 0.35,
          'font-size': metrics.fontSize, 'font-weight': num(props.fontWeight, num(defs.fontWeight, 600)),
          'text-anchor': 'middle', fill: textColor, 'pointer-events': 'none',
          transform: facing ? `rotate(${facing} ${cx} ${cy})` : null,
        },
      });
    } else if (shape === 'line') {
      const rot = facing * RAD;
      const hx = (Math.cos(rot) * len) / 2, hy = (Math.sin(rot) * len) / 2;
      const w = num(r.thickness, 4);
      nodes.push({ tag: 'line', attrs: { x1: P.X(fx - hx), y1: P.Y(fy - hy), x2: P.X(fx + hx), y2: P.Y(fy + hy), stroke: litColour || stroke, 'stroke-width': w, 'stroke-linecap': 'round' } });
      /* Work along the fitting's own axis. Even a long tape or bank of
       * lenses takes one dashed stroke. Keep the full run underneath so the
       * colour, endpoints and hit area survive at every detail level. */
      const end = P.S(len) / 2;
      if (relief && w > 0 && end >= w) {
        const transform = `translate(${cx} ${cy}) rotate(${facing})`;
        const detail = (d, width, extra) => nodes.push({ tag: 'path', attrs: {
          d, transform, fill: 'none', stroke, 'stroke-width': width, 'pointer-events': 'none', ...extra,
        } });
        const lens = { stroke: litColour ? '#ffffff' : fill, opacity: litColour ? 0.38 : 0.84 };
        const rail = (y, half = end) => `M${-half} ${y}H${half}`;
        if (item.type === 'tube') {
          /* Frosted tube seated in a pair of wider sockets. */
          detail(rail(-w * 0.08), w * 0.54, lens);
          detail(`M${-end} ${-w * 0.7}v${w * 1.4}M${end} ${-w * 0.7}v${w * 1.4}`, w * 0.82);
        } else if (item.type === 'strip' || item.type === 'wall_washer') {
          /* Closely spaced chips on tape, larger optics along one edge of a washer. */
          const wash = item.type === 'wall_washer';
          const pitch = 2 * end / Math.max(1, Math.round(2 * end / (w * (wash ? 3 : 1.6))));
          if (wash) detail(rail(w * 0.58), w * 0.62);
          detail(rail(wash ? -w * 0.16 : 0, end - pitch * 0.25), w * (wash ? 0.88 : 0.56), {
            ...lens, 'stroke-dasharray': `${pitch * 0.5} ${pitch * 0.5}`,
          });
        } else if (item.type === 'linear') {
          /* Straight aluminium flanges either side of a continuous slit. */
          detail(rail(-w * 0.56) + rail(w * 0.56), w * 0.32);
          detail(rail(0, end - w * 0.5), w * 0.42, lens);
        } else if (item.type === 'mirror_light') {
          /* A vanity bar projects from a short central wall plate. */
          const plate = Math.min(end * 0.55, w * 2);
          detail(`M${-plate} ${-w * 0.5}v${-w * 1.4}h${2 * plate}v${w * 1.4}Z`, w * 0.42, { fill });
          detail(rail(0), w * 0.48, { ...lens, 'stroke-linecap': 'round' });
        }
      }
      nodes.push(...affordanceNodes(r.affordance, cx, cy, facing, fill, stroke));
    } else if (shape === 'fan') {
      /* Blade count and sweep are the item's, not the type's, so a 4-blade
       * exhaust fan and a 3-blade ceiling fan are one type with two settings.
       * A fan reporting no `percentage` while on is a fan that cannot report,
       * not a stopped one — it spins at its rated speed. */
      const a = (st && st.attributes) || {};
      const pct = sk.on ? clamp(num(a.percentage, 100), 0, 100) : 0;
      const spinning = sk.on && pct > 0;
      const blades = Math.max(2, Math.round(num(props.blades, num(defs.blades, num(r.blades, 3)))));
      const sweepFt = num(props.sweep, num(defs.sweep, 0));
      const hub = num(r.size, 8.5);
      const bladeLen = sweepFt > 0 ? Math.max(hub * 0.7, P.S(sweepFt) / 2) : 4.6;
      /* One turn in this many seconds. A fan at 100% is a blur, one at 20% is
       * visibly turning; below that the eye reads it as stopped anyway. */
      const period = spinning ? (2.6 - 2.15 * (pct / 100)).toFixed(2) : null;

      nodes.push({ tag: 'circle', attrs: { cx, cy, r: hub, fill, stroke, 'stroke-width': 1.4 } });
      const group = {
        tag: 'g',
        attrs: {
          class: spinning && (!ctx || ctx.motion !== false) ? 'fps-spin' : null,
          /* The spin is a CSS transform and a presentation `transform=` would
           * lose to it, so `facing` is baked into each blade's own angle
           * instead of wrapping the group in a second rotate. */
          style: period ? `--fps-o:${cx}px ${cy}px;--fps-d:${period}s` : null,
          'pointer-events': 'none',
        },
        children: [],
      };
      for (let i = 0; i < blades; i++) {
        group.children.push({
          tag: 'ellipse',
          attrs: {
            cx, cy: cy - bladeLen / 2, rx: Math.max(1.4, bladeLen * 0.4), ry: bladeLen / 2,
            fill: spinning ? colour('@fanRim', theme, '#2fb5a4') : colour('@glyphOff', theme, '#9aa4b6'),
            opacity: spinning ? 0.6 : 0.85,
            transform: `rotate(${facing + (i * 360) / blades} ${cx} ${cy})`,
          },
        });
      }
      nodes.push(group);
      nodes.push({ tag: 'circle', attrs: { cx, cy, r: 1.7, fill: theme.wallThick } });
    } else if (shape === 'channelBox') {
      const w = num(r.width, 32), h = num(r.height, 15);
      const chans = (item.props && item.props.channels) || [];
      const live = chans.filter((c) => states && states[c.entity] && states[c.entity].state === 'on').length;
      const anyOn = live > 0;
      const s2 = anyOn ? (type.states.on || {}) : (type.states.off || {});
      nodes.push({
        tag: 'rect',
        attrs: {
          x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: num(r.radius, 3.5),
          fill: colour(s2.fill, theme, fill), stroke: colour(s2.stroke, theme, stroke), 'stroke-width': anyOn ? 1.6 : 1.2,
        },
      });
      if (!ctx?.lowDetail) nodes.push({ tag: 'rect', attrs: {
        x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: num(r.radius, 3.5),
        fill: 'url(#fpsFold)', 'pointer-events': 'none',
      } });
      const step = w / Math.max(1, chans.length);
      const radius = Math.min(num(r.socket, 2.8), step * 0.39, h * 0.38);
      let pins = '';
      chans.forEach((c, i) => {
        const cOn = states && states[c.entity] && states[c.entity].state === 'on';
        const x = cx - w / 2 + step * (i + 0.5);
        nodes.push({ tag: 'circle', attrs: { cx: x, cy, r: radius,
          fill: colour(cOn ? (type.states.on || {}).socketOn : (type.states.on || {}).socketOff, theme, theme.glyphOff) } });
        if (!ctx?.lowDetail && radius >= 2) pins += `M${x - radius * 0.34} ${cy - radius * 0.25}v${radius * 0.5}m${radius * 0.68} 0v${-radius * 0.5}`;
      });
      if (pins) nodes.push({ tag: 'path', attrs: { d: pins, stroke: '#172338', 'stroke-width': radius * 0.27, 'stroke-linecap': 'round' } });
      if (!chans.length) {
        // An empty board is unconfigured. Show a plug instead of inventing outlets.
        nodes.push({ tag: 'path', attrs: { d: `M${cx - 2} ${cy - 5}v3m4-3v3M${cx - 4} ${cy - 2}h8a4 4 0 0 1-8 0M${cx} ${cy + 2}v3`,
          fill: 'none', stroke: theme.glyphOff, 'stroke-width': 1.4, 'stroke-linecap': 'round' } });
      }
      if (chans.length) nodes.push({ tag: 'text', text: `${live}/${chans.length}`, attrs: { x: cx, y: cy + h / 2 + 11, 'font-size': 8, 'text-anchor': 'middle', fill: theme.glyphOff } });
    } else if (shape === 'perimeter') {
      /* A cove traces the room's OUTLINE, not a box around it. An L-shaped
       * room, a room with a curved wall and a plain rectangle are all the same
       * polygon problem, and the bounding box was only ever right for the
       * third. */
      const inset = num(props.inset, num(defs.inset, 1));
      /* `item.room` wins over geometry, the same rule the light zone below
       * already applies (`zoneRoom`) and for the same reason: a cove marker is
       * explicitly allowed to sit outside the slab it lights — a pillar-mounted
       * run, a strip parked in a corridor. It used to be `ctx.room` alone, so
       * such a marker LIT the room it named and DREW nothing at all. */
      const rm = item.room
        ? ((((ctx && ctx.floor) || {}).rooms || []).find((rr) => rr.id === item.room) || null)
        : ctx.room;
      let affordAt = { x: cx, y: cy, angle: facing };
      if (rm) {
        const points = roomPoints(rm);
        const outline = insetPolygon(points, inset);
        if (r.affordance && r.affordance.placement === 'run') {
          const nearest = closestPointOnLoop(outline, fx, fy);
          if (nearest) affordAt = { x: P.X(nearest.x), y: P.Y(nearest.y), angle: nearest.angle };
        }
        const loop = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'} ${P.X(p[0])} ${P.Y(p[1])}`).join(' ') + ' Z';
        const d = loop(outline);
        const ink = litColour || stroke;
        const w = num(r.thickness, 1.5);
        /* A cove's light is along its run, not in a blob where its marker
         * happens to be parked — the pool used to be a circle at the marker,
         * which for a perimeter cove is usually the middle of the room. Three
         * nested strokes stand in for a fade across the run.
         *
         * Clipped to its OWN room rather than the light zone. A cove washes
         * the ceiling and walls it is set into; a run that follows every wall
         * would otherwise pour its full strength through each window and door
         * in the zone and stand a bright rectangle outside every one. */
        if (glow && modelOn) {
          /* A run of light along every wall. Its lumens are spread over the
           * run, and what reaches the floor falls off with distance from it as
           * a line source does, (1 + (d/h)^2)^-1.5. A stroke cannot carry a
           * gradient across its width, so it is nested strokes whose
           * opacities are solved outermost-first so that the stacked result
           * follows that fall-off. Held to its OWN room, not the light zone:
           * a cove washes the ceiling it is set into, and a run along every
           * wall would pour through every opening in the zone. */
          const runFt = outline.reduce((s, p, i) => {
            const q = outline[(i + 1) % outline.length];
            return s + Math.hypot(q[0] - p[0], q[1] - p[1]);
          }, 0) || 1;
          const hFt = out.throwFt;
          const peak = (out.lumens * out.direct) / (runFt * 2 * hFt);
          const fcAt = (dd) => peak / Math.pow(1 + (dd / hFt) * (dd / hFt), 1.5);
          const edges = [0.35, 0.8, 1.4, 2.3, 3.5].map((k) => k * hFt);
          const levels = edges.map((e, i) => Light().response(fcAt(((i ? edges[i - 1] : 0) + e) / 2), lightCfg));
          const alphas = [];
          let keep = 1;
          for (let i = edges.length - 1; i >= 0; i--) {
            alphas[i] = clamp(1 - (1 - levels[i]) / Math.max(1e-6, keep), 0, 1);
            keep *= 1 - alphas[i];
          }
          const bands = edges.map((e, i) => ({ width: P.S(e * 2), alpha: alphas[i] })).filter((b) => b.alpha > 0.003);
          if (bands.length) {
            light = { kind: 'stroke', d, pts: outline.map((p) => [P.X(p[0]), P.Y(p[1])]), clipRoom: rm.id, colour: glow.gradient.colour, bands };
            nodes.push({ tag: 'g', layer: 'light', light, attrs: {} });
          }
        } else if (glow) {
          const zonesOn = (lightCfg.zones || {}).enabled !== false;
          for (const [k, a] of [[1.2, 0.14], [0.6, 0.22], [0.25, 0.36]]) {
            nodes.push({ tag: 'path', layer: 'glow', attrs: {
              d, fill: 'none', stroke: glow.gradient.colour, 'stroke-width': P.S(glow.ft * k),
              'stroke-linejoin': 'round', opacity: a * glow.opacity * 1.6,
              'mix-blend-mode': glow.blend, 'pointer-events': 'none',
              'clip-path': zonesOn ? `url(#fpsClip-${rm.id})` : null,
            } });
          }
        }
        /* One run of light, drawn six ways.
         *
         * A cove, a bare LED strip, a strip in an aluminium channel and a rope
         * light are different products that read differently on a plan, and the
         * marker had exactly one look. Each variant is the same polygon with a
         * different stroke — no branch does its own geometry, so an L-shaped
         * room and a curved wall stay one problem rather than six.
         *
         * `pitch` is in FEET and converted here, so a slot's ticks and a rope's
         * dashes stay the same physical size as the plan zooms. */
        const look = props.variant || defs.variant || r.variant || 'cove';
        const pitch = Math.max(2, P.S(num(props.pitch, num(defs.pitch, 0.5))));
        const line = (extra) => ({ tag: 'path', attrs: Object.assign({
          d, fill: 'none', stroke: ink, 'stroke-width': w, 'stroke-linejoin': 'round',
        }, extra) });
        if (look === 'strip') {
          /* The narrow carrier and its row of diodes share one outline. */
          nodes.push(line({ 'stroke-width': w * 2.6, opacity: 0.28 }));
          nodes.push(line({ 'stroke-width': Math.max(0.8, w * 0.6) }));
          if (relief) nodes.push(line({
            'stroke-width': w * 1.4, 'stroke-dasharray': `${pitch * 0.34} ${pitch * 0.66}`,
            'pointer-events': 'none',
          }));
        } else if (look === 'channel') {
          /* A translucent diffuser between the two lips of the extrusion. */
          if (relief) nodes.push(line({ 'stroke-width': P.S(0.24), opacity: 0.22, 'pointer-events': 'none' }));
          for (const offset of [-0.12, 0.12]) {
            nodes.push(line({
              d: loop(insetPolygon(points, inset + offset)),
              'stroke-width': Math.max(0.8, w * 0.7),
            }));
          }
        } else if (look === 'perimeter_slot') {
          /* A plaster-in slot reads as a line broken by its own fixings. */
          nodes.push(line({}));
          nodes.push(line({ 'stroke-width': w * 2.2, opacity: 0.5, 'stroke-dasharray': `1 ${Math.max(3, pitch - 1)}`, 'stroke-linecap': 'butt' }));
        } else if (look === 'rope') {
          nodes.push(line({ 'stroke-dasharray': `${Math.max(2, pitch * 0.55)} ${Math.max(2, pitch * 0.45)}`, 'stroke-linecap': 'round' }));
        } else if (look === 'wall_wash') {
          /* Aimed down the wall, so the spill sits on the WALL side of the run
           * rather than symmetrically around it. */
          const spill = num(props.beam, num(defs.beam, 2.2)) / 2;
          nodes.push(line({ d: loop(insetPolygon(points, Math.max(0, inset - spill))), 'stroke-width': P.S(spill), opacity: 0.22 }));
          nodes.push(line({}));
        } else {
          nodes.push(line({}));
        }
      }
      const affordance = affordanceNodes(r.affordance, affordAt.x, affordAt.y, affordAt.angle, fill, stroke);
      if (affordance.length) nodes.push(...affordance);
      else nodes.push({ tag: 'circle', attrs: { cx, cy, r: 5, fill, stroke, 'stroke-width': 1.2 } });
    } else if (shape === 'camera') {
      /* The view cone used to be a fixed triangle drawn here. It is a `vision`
       * cone off the item's own fov and range now, emitted above with every
       * other device's coverage, so "point the camera at the gate" is the same
       * gesture and the same numbers as pointing anything else. */
      nodes.push({ tag: 'circle', attrs: { cx, cy, r: markerRadius(item, type, P), fill, stroke, 'stroke-width': 1.4 } });
      nodes.push(...rotated(Shapes().icon('camera', cx, cy, glyphC, 0.72), facing, cx, cy));
    } else {
      /* `markerRadius` is the single answer to "how big is this right now" —
       * it already falls back to `r.size` when the type has no resize prop
       * (or the item hasn't set one), so this is a superset of the old
       * `num(r.size, 8.5)`, not a behaviour change for anything that isn't
       * resizable. A type WITH `render.resize` but drawn through this plain
       * branch (most fixtures with no marker `family`) needs this: the drag
       * handle already writes `item.props[resize.prop]`, and a disc that
       * never reads it back would move the handle without moving the disc. */
      const radius = markerRadius(item, type, P);
      nodes.push({ tag: 'circle', attrs: { cx, cy, r: radius, fill, stroke, 'stroke-width': sk.on ? 1.6 : 1.2 } });
      if (relief) nodes.push({ tag: 'circle', attrs: { cx, cy, r: radius * 0.94, fill: 'url(#fpsLens)', 'pointer-events': 'none' } });
      /* A disc is round, so the disc itself never needs turning — but the glyph
       * inside it does when the type says the icon has a front (a TV, a
       * doorbell, a sensor with a lens). `render.rotateIcon` opts in. */
      const spin = r.rotateIcon ? facing : 0;
      const iconScale = num(r.iconScale, 0.8) * (isLamp ? radius / Math.max(1, num(r.size, 8.5)) * 1.16 : 1);
      if (r.icon) nodes.push(...rotated(Shapes().icon(r.icon, cx, cy, glyphC, iconScale), spin, cx, cy));
      else if (r.glyph) nodes.push({ tag: 'text', text: r.glyph, attrs: { x: cx, y: cy + 3.4, 'font-size': 10, 'text-anchor': 'middle', fill: glyphC, 'pointer-events': 'none' } });
    }

    if (outlet) {
      const radius = markerExtent(item, type, P).rx;
      nodes.push(outletBadge(cx + radius * 0.78, cy - radius * 0.7, Math.min(7, Math.max(4, radius * 0.48)), st?.state));
    } else if (sty.badge) {
      const text = badgeText(sty.badge, st, item, ctx && ctx.share ? ctx.share[item.id] : undefined);
      if (text) {
        const readout = !!r.readout;
        nodes.push({
          tag: 'text', text,
          attrs: Object.assign({
            x: cx, y: cy + (readout ? 22 : 19), 'font-size': readout ? 11.5 : 8,
            'text-anchor': 'middle', 'font-weight': readout ? 800 : 600, 'pointer-events': 'none',
          }, readout
            ? { fill: '#ffffff', stroke: theme.wallThick, 'stroke-width': 2.6, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }
            : { fill: theme.glyphOff }),
        });
      }
    }
    return nodes;
  }

  /* -------------------------------------------------------------- the scene */

  // Every horizontal surface uses the same finish builder and definition pool.
  // Clip the group, never a generator node: those nodes may transform themselves.
  function paintSurface(flDoc, key, P, ctx) {
    /* `ctx.again` is what this same call drew last time (see `reuse` in
     * build): the same finish over the same outline, handed back as the same
     * nodes so a dashboard can tell at a glance that nothing changed. */
    const again = ctx.again;
    const fl = again ? again.fl : (ctx.built || Flooring().build(flDoc, key, P, ctx));
    if (fl.error) {
      const target = ctx.room ? { room: ctx.room.id } : ctx.tag.itemId ? { item: ctx.tag.itemId } : {};
      ctx.warnings.push({ ...target, kind: 'flooring', message: fl.error });
    }
    for (const def of fl.defs || []) {
      if (ctx.patternIds.has(def.attrs.id)) continue;
      ctx.patternIds.add(def.attrs.id); ctx.layers.defs.push(def);
    }
    const base = again ? again.base : { tag: 'path', ...ctx.tag, attrs: { d: ctx.d, fill: fl.fill } };
    ctx.base.push(base);
    let field = null;
    if ((fl.nodes || []).length) {
      field = again ? again.field : { tag: 'g', ...ctx.tag, attrs: { 'clip-path': `url(#${ctx.clipId})` }, children: fl.nodes };
      ctx.field.push(field);
    }
    if (ctx.record) Object.assign(ctx.record, { fl, base: seal(base), field: seal(field) });
    return fl;
  }

  /* Freeze a node and everything under it. A node handed from one build to
   * the next must not be changed by either; frozen it cannot be, and
   * `nodeToSvg` keeps the markup it made for it. */
  function seal(n) {
    if (!n || typeof n !== 'object' || Object.isFrozen(n)) return n;
    if (n.attrs) Object.freeze(n.attrs);
    if (Array.isArray(n.children)) { n.children.forEach(seal); Object.freeze(n.children); }
    return Object.freeze(n);
  }

  /* Pure in the floor's geometry, and asked for the same stretch by every
   * pass over the walls, so a build answers each stretch once. */
  function edgeIsExterior(floor, edge, run) {
    if (!GEO || !edge) return edgeIsExteriorOf(floor, edge, run);
    let memo = GEO.exterior.get(edge);
    if (!memo || memo.floor !== floor) { memo = { floor, at: new Map() }; GEO.exterior.set(edge, memo); }
    const k = run ? `${run.from}|${run.to}` : '';
    let v = memo.at.get(k);
    if (v === undefined) { v = edgeIsExteriorOf(floor, edge, run); memo.at.set(k, v); }
    return v;
  }

  function edgeIsExteriorOf(floor, edge, run) {
    const ext = floor.extent || { w: 40, h: 40 };
    const onExtent = (x,y) => Math.abs(x) < 1e-6 || Math.abs(y) < 1e-6 || Math.abs(x-ext.w) < 1e-6 || Math.abs(y-ext.h) < 1e-6;
    if (edge.diagonal) return onExtent(edge.a[0], edge.a[1]) && onExtent(edge.b[0], edge.b[1]);
    const atExtent = edge.horizontal
      ? (Math.abs(edge.fixed) < 1e-6 || Math.abs(edge.fixed - ext.h) < 1e-6)
      : (Math.abs(edge.fixed) < 1e-6 || Math.abs(edge.fixed - ext.w) < 1e-6);
    if (atExtent) return true;
    /* A compound wall plus a setback drawn around the house — not unusual
     * for a real plot — puts the BUILDING's own outer wall short of the
     * floor's recorded extent, and the test above alone called every one of
     * those walls a mere partition. A wall that faces an actual OUTDOOR
     * ROOM (the setback, a car park, a terrace) is this room's own
     * exterior wall regardless of where the floor extent happens to land —
     * the same probe the same-primary-room skip below already uses.
     *
     * Deliberately narrower than "no neighbour at all": undrawn space past
     * an edge stays a partition, exactly as it did before this — see "a
     * wide interior edge is not mistaken for an exterior wall", pinned
     * from the same real house. Only a room that says `outdoor: true`
     * upgrades the wall; empty space one edge does not name is not a
     * claim that a wall there is this room's exterior. */
    /* Use the polygon-derived normal, not the compass label. On concave room
     * outlines an inner edge can share a compass letter with an outer edge;
     * its actual inside/outside direction still comes from the winding. */
    const neighbour = roomBeyondEdge(floor, edge, run);
    return !!(neighbour && neighbour.outdoor);
  }

  /* The room immediately beyond an edge, along its true geometric outward
   * normal. Kept separate from `edgeIsExterior`: perimeter detection decides
   * which DEFAULT type an unconfigured edge receives, while this answers the
   * narrower question of whether an explicitly exterior wall is nevertheless
   * shared with another indoor room and must retain the centred convention. */
  function roomBeyondEdge(floor, edge, run) {
    if (!edge || !edge.inward) return null;
    const lo = run && Number.isFinite(run.from) ? run.from : edge.lo;
    const hi = run && Number.isFinite(run.to) ? run.to : edge.hi;
    const mid = pointOn(edge, (lo + hi) / 2);
    return roomAt(floor, mid[0] - edge.inward[0] * 0.12, mid[1] - edge.inward[1] * 0.12);
  }

  function build(project, floor, library, theme, opts) {
    return withGeometry(() => buildScene(project, floor, library, theme, opts));
  }

  /* The page a floor is drawn on: its size and the projection from feet to
   * pixels, with room reserved for every gate's full swing and every note.
   * Its own function so the editor can know where the next paint will put
   * things without building the whole scene first. */
  function planFrame(project, floor, theme, opts) {
    return withGeometry(() => frameOf(project, floor, theme, opts || {}));
  }

  function frameOf(project, floor, theme, opts) {
    let P = makeProjector(project);
    const bDoc = opts.boundaries || { types: {}, openingTypes: {}, defaults: {} };
    const ext = floor.extent || { w: 40, h: 40 };
    let width = P.X(ext.w) + ((project.origin && project.origin[0]) || 0);
    let height = P.Y(ext.h) + ((project.origin && project.origin[1]) || 0);
    // Reserve the full travel envelope once, so an outward gate at the site
    // edge is not clipped and live state changes do not resize the canvas.
    let minX = 0, minY = 0, maxX = width, maxY = height;
    for (const op of floor.openings || []) {
      const type = (bDoc.openingTypes || {})[op.type];
      const room = (floor.rooms || []).find(r => r.id === op.room);
      const awning = (bDoc.coverings || {})[op.covering?.type]?.render === 'awning';
      if ((!type?.group && !awning) || !room) continue;
      for (const position of [0, 100]) {
        const preview = {...op, sensor:undefined, cover:undefined, position,
          ...(op.covering ? { covering: { ...op.covering, entity: undefined, position } } : {})};
        for (const node of openingNodes(preview, room, floor, bDoc, theme, P, {}, false)) {
          const a = node.attrs || {}, radius = num(a.r, 0) + num(a['stroke-width'], 0) / 2 + 4;
          // Swing arcs stay inside the bounds of the closed/open leaf endpoints.
          for (const [x,y] of [[a.x1,a.y1],[a.x2,a.y2],[a.cx,a.cy]]) {
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            minX=Math.min(minX,x-radius);minY=Math.min(minY,y-radius);
            maxX=Math.max(maxX,x+radius);maxY=Math.max(maxY,y+radius);
          }
        }
      }
    }
    if (opts.annotations === true) for (const note of floor.annotations || []) {
      if (!Array.isArray(note.at) || !note.at.every(Number.isFinite)) continue;
      const x = P.X(note.at[0]), y = P.Y(note.at[1]);
      const pad = 16 * (opts.annotationScale || 1);
      minX = Math.min(minX, x-pad); minY = Math.min(minY, y-pad);
      maxX = Math.max(maxX, x+pad); maxY = Math.max(maxY, y+pad);
    }
    if (minX < 0 || minY < 0 || maxX > width || maxY > height) {
      P = makeProjector({...project, origin:[P.X(0)-minX,P.Y(0)-minY]});
      width=maxX-minX;height=maxY-minY;
    }
    return { projector: P, width, height };
  }

  function buildScene(project, floor, library, theme, opts) {
    opts = opts || {};
    const states = opts.states || {};
    const bDoc = opts.boundaries || { types: {}, openingTypes: {}, defaults: {} };
    const flDoc = opts.flooring || { types: {} };
    const ext = floor.extent || { w: 40, h: 40 };
    const { projector: P, width, height } = frameOf(project, floor, theme, opts);
    const warnings = [];

    /* `compositing: 'flat'` — a plan a browser can draw without CSS blend modes
     * and without masks. Asked for by the dashboard card, 2026-09-13: on a
     * desktop Edge over a D3D11 GPU, `mix-blend-mode` made the plan tear and
     * blank while it scrolled and zoomed, worse with every lamp lit, and the
     * masks made it crawl — switching off blend modes alone stopped the tearing
     * on the user's own machine, and masks as well made it smooth. A phone drew
     * the same plan correctly, only slowly.
     *
     * So in flat mode every screen and multiply wash paints normally (the
     * lamps' tints and spill at a reduced strength), and a light zone holds its light with a clip path (the
     * zone's solid outline; its soft lobes through windows are the one thing
     * dropped). The night scrim, whose luminance mask cut by every lamp cannot
     * be expressed any other way, is drawn by the card and the editor into a
     * canvas from `scene.light` (`opts.light`, light-canvas.js); the masked
     * scrim is what `toSvg`, the export and a browser with no canvas draw. The
     * export keeps full compositing. */
    const flat = opts.compositing === 'flat';
    const lowDetail = opts.lowDetail === true;
    /* Daylight is at full strength: for light that is (nearly) white,
     * painting it normally at alpha a gives exactly what screening it does,
     * B + a(1 - B), so flat daylight matches the blended look. It was 0.6,
     * which left a flat plan's floors noticeably duller by day (the user
     * chose 1.0 from screenshots, 2026-11-29). */
    const FLAT_WASH = { day: 1, tint: 0.55, spill: 0.5 };
    /* How the night and the lamps' light are handed back. 'svg' (the default)
     * draws them as SVG — the scrim's mask, the gradients, the tints — and is
     * what `toSvg` and the export use. 'data' hands them back instead as
     * `scene.light`, plain numbers a canvas draws (light-canvas.js), and
     * leaves those layers empty; 'both' does both, for comparing the two. */
    const lightOut = opts.light === 'data' || opts.light === 'both' ? opts.light : 'svg';
    const lightSvg = lightOut !== 'data', lightData = lightOut !== 'svg';
    const blendOf = (mode) => (flat ? null : mode);

    const layers = {
      defs: [], sheet: [], gridUnder: [], flooring: [], flooringField: [], grid: [],
      daylight: [], boundaries: [], openings: [], furniture: [], overDaylight: [],
      scrim: [], lampWash: [], glow: [], markers: [], labels: [],
    };
    /* `scrim` sits above everything physical and below everything luminous.
     * That is the whole trick: one flat dim makes the house read as night, and
     * the lamp washes and pools above it are what a lit room looks like from
     * the doorway. Putting the scrim under the walls instead would darken the
     * floor while leaving the walls glowing, which reads as fog. */
    const order = ['sheet', 'gridUnder', 'flooring', 'flooringField', 'grid', 'daylight', 'boundaries', 'openings', 'furniture', 'overDaylight', 'scrim', 'lampWash', 'glow', 'markers', 'labels'];

    layers.defs.push({ tag: 'style', text: MOTION_CSS });

    layers.defs.push(glowGradientNode({ id: 'fpsGlow', colour: theme.glow }));
    const glowDefs = new Set(['fpsGlow']);
    if (!lowDetail) layers.defs.push(...Shapes().reliefDefs());

    layers.sheet.push({ tag: 'rect', attrs: { x: 0, y: 0, width, height, fill: theme.sheet } });

    /* ---- reuse ----
     *
     * A dashboard rebuilds this scene on every state change it cares about, and
     * most of the plan cannot change with state: the floors, the walls and the
     * furniture that is not bound to anything. `reuse: previousScene` hands
     * those back exactly as the previous build drew them — the same node
     * objects, frozen — when everything they are drawn from is the same object
     * as last time and the projection has not moved. The card can then see
     * that a layer is unchanged without serialising it.
     *
     * Identity is the whole test, so only a caller that never edits its
     * documents in place may ask for this. The dashboard card qualifies: its
     * project, library and registries are fixed for the life of the page. The
     * editor does not (it drags rooms by mutating them) and never asks. A
     * caller that does not pass `reuse` gets exactly the build it always got. */
    const reuseOn = Object.prototype.hasOwnProperty.call(opts, 'reuse');
    const staticObjs = [project, floor, library, theme, bDoc, flDoc];
    const staticNums = [P.ppf, P.X(0), P.Y(0), width, height, flat, lowDetail, lightOut, opts.lightMode || '', opts.lampStops || ''].join(',');
    const before = reuseOn && opts.reuse ? opts.reuse[REUSE] : null;
    const prior = before && before.nums === staticNums && before.objs.every((o, i) => o === staticObjs[i]) ? before : null;
    const record = reuseOn ? { objs: staticObjs, nums: staticNums, rooms: new Map(), walls: null, items: new Map() } : null;

    /* ---- sun, house-level then floor override ---- */
    const sunCfg = Sun().mergeConfig(project.sun, floor.sun);
    /* The moment the sun is drawn at: the caller's, or NOW TO THE WHOLE MINUTE.
     * The card and the editor used to redraw when their night bitmap landed,
     * and each redraw asked for the current millisecond — a slightly different
     * sun, so a slightly different night, so another bitmap, so another
     * redraw: while the sun was up or setting the plan flickered without
     * stopping. The bitmap is gone, but a night that changes every millisecond
     * still redraws the light canvas on every paint for nothing. A minute moves
     * the sun a quarter of a degree, which nothing on the plan can show. */
    /* `sunPreview`: the caller is showing another hour than now (the editor's
     * time slider), which Home Assistant's sun.sun cannot answer for. */
    const sunScene = Sun().scene(sunCfg, states, opts.when || new Date(Math.floor(Date.now() / 60000) * 60000), { preview: !!opts.sunPreview });
    /* `lightMode: 'neutral'` — the editor's light to work by: no night, no
     * sun patches and no light through the windows, just one even wash over
     * every room, the same at any hour. Lamps that are on still glow and
     * tint as they do by day, so which are on stays plain. The sun itself is
     * still worked out (and handed back) for anything that reports it. */
    const neutral = opts.lightMode === 'neutral';
    const darkFloor = !neutral && (!sunScene || sunScene.day < 0.12);

    /* ---- rooms: clip paths, flooring, daylight ---- */
    const roomPathOf = (room) => roomPoints(room).map((p, i) => `${i ? 'L' : 'M'} ${P.X(p[0])} ${P.Y(p[1])}`).join(' ') + ' Z';
    /* The same outline wound one way (see `wound`): unchanged for a room
     * already wound that way, reversed for one that is not. */
    const woundPathOf = (room) => {
      const pts = roomPoints(room), w = wound(pts);
      return w === pts ? roomPathOf(room) : w.map((p, i) => `${i ? 'L' : 'M'} ${P.X(p[0])} ${P.Y(p[1])}`).join(' ') + ' Z';
    };
    const patternIds = new Set();

    /* ---- light zones ----
     *
     * A lamp's glow pool is clipped to the room it is in, so light does not
     * wash through a wall — plus a patch of spill through every opening on that
     * room, because light DOES get through a window or a doorway and a plan
     * that stops it dead at the glass is as wrong as one that ignores walls.
     *
     * How far it spills is the opening's own transmission — the same single
     * number the daylight model reads — so a blackout blind at 0 stops the
     * spill, a sheer curtain lets most of it past, and neither is a special
     * case. Openings that predate coverings behave exactly as they did.
     */
    /* Lighting.DEFAULTS.zones is the one default (spillFt 8); mergeConfig
     * always supplies it. A second, different default here (3.5) was never
     * reached and only misled. */
    const lightCfg = Light().mergeConfig(project.lighting, floor.lighting, opts.lighting);
    const zoneCfg = lightCfg.zones || Light().DEFAULTS.zones;
    /* Read each opening once. A door or shade can affect both sides of a
     * wall and the daylight pass. Compare the actual transmission, including
     * intermediate blind positions, even when HA mutates a state in place. */
    const transmission = new Map();
    for (const op of floor.openings || []) transmission.set(op, openingTransmission(op, bDoc, null, states));
    const sameOpenings = prior && prior.transmission && prior.transmission.size === transmission.size
      && (floor.openings || []).every((op) => prior.transmission.get(op) === transmission.get(op));
    const sameZones = sameOpenings && prior.spillFt === zoneCfg.spillFt && prior.zonesEnabled === zoneCfg.enabled;
    if (record) Object.assign(record, { transmission, spillFt: zoneCfg.spillFt, zonesEnabled: zoneCfg.enabled });
    /* Declared here rather than beside the boundary loop below, because the
     * light zones now read boundary runs too and are built first. */
    /* An edge is on the building's own perimeter only if the coordinate that
     * stays FIXED along its length sits on the extent — not merely because its
     * two endpoints each happen to touch the extent somewhere. `onExtent`
     * tests a single point in isolation, which is right for a normal wall
     * (every point on it shares the same fixed coordinate) but wrong for a
     * long edge whose ends land on two DIFFERENT sides: a setback boundary
     * spanning the full floor width has its left end on the west wall and its
     * right end on the east wall, so both passed `onExtent` even though the
     * edge itself runs along neither — and it defaulted to a thick exterior
     * wall in the middle of the plan, stacked on top of the room's own
     * (correctly thin) wall at the same seam. Diagonal edges have no single
     * fixed coordinate, so they keep the old two-point test. */
    const edgeIsExteriorHere = (edge, run) => edgeIsExterior(floor, edge, run);
    const defaults = Object.assign({ exterior: 'wall_exterior', interior: 'wall_partition' }, bDoc.defaults || {});

    /* A zone is two kinds of shape. SOLID is the room (and its part_of rects
     * and any open neighbours): light is simply there, cut dead at the wall.
     * FADES are the quads through openings and translucent runs: light gets
     * through, and thins out with distance past them. The zone used to be a
     * clip path, which can only say in or out, so every quad stopped its pool
     * in a straight line 3.5 ft past the window — a lit rectangle standing
     * outside every opening. It is a mask now, and the quads are gradients. */
    const zoneShapesOf = (room) => {
      const parts = [roomPathOf(room)];
      const partRooms = [room];
      const fades = [];
      /* A lobe of light either side of an aperture: an ellipse along the wall,
       * soft in EVERY direction. A quad through the opening faded along its
       * reach but kept two straight sides, and a lamp's light leaving through
       * a window stood outside it as a lit rectangle. */
      /* ...held to the rooms on the two sides of the aperture. Light through a
       * window lands on the path outside it and stops at the compound wall; it
       * does not glow on across the site boundary onto nothing. */
      const lobe = (a, b, reach, edge) => {
        const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
        const sides = new Set();
        const n = edge && edge.inward;
        if (n) {
          for (const sign of [1, -1]) {
            for (const dFt of [0.3, 1, 2]) {
              const r = roomAt(floor, cx + n[0] * dFt * sign, cy + n[1] * dFt * sign);
              if (r) { sides.add((primaryRoom(floor, r) || r).id); break; }
            }
          }
        }
        return {
          cx, cy, rooms: [...sides],
          along: Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + reach * 0.8, across: Math.max(0.5, reach),
          deg: Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI * 100) / 100,
        };
      };
      /* `part_of` rects belong to the same zone: a lamp in one half of an
       * L-shaped room lights the whole of it, exactly as the wash does. */
      for (const other of floor.rooms || []) {
        if (other.id !== room.id && (primaryRoom(floor, other) || other).id === room.id) { parts.push(roomPathOf(other)); partRooms.push(other); }
      }
      if (zoneCfg.enabled === false) return { solid: parts, partRooms, fades };
      const spill = num(zoneCfg.spillFt, Light().DEFAULTS.zones.spillFt);
      for (const op of floor.openings || []) {
        const owner = (floor.rooms || []).find((r) => r.id === op.room);
        if (!owner) continue;
        const edge = openingEdgeOf(owner, op);
        if (!edge) continue;
        /* Mine, or the neighbour's on the wall we share.
         *
         * A door between two rooms is filed under one of them, and the zone
         * used to take only its owner's — so light crossed it in exactly one
         * direction. Which room an opening is recorded against is bookkeeping;
         * the hole is physical, and both sides can see through it. */
        const mine = (primaryRoom(floor, owner) || owner).id === room.id;
        const shared = !mine && (roomEdges(room) || []).some((e) => edgesCoincide(e, edge));
        if (!mine && !shared) continue;
        const t = transmission.get(op);
        if (t <= 0.02) continue;                 // shut: nothing gets through
        const tDef = (bDoc.openingTypes || {})[op.type] || {};
        const at = num(op.at, edge.lo);
        const w = num(op.w, (tDef.props && tDef.props.w) || 2.5);
        const a = pointOn(edge, at - 0.25), b = pointOn(edge, at + w + 0.25);
        /* Outward is away from the room's own centre, which is right for a
         * rect and close enough for anything convex. */
        const c = roomCentroid(owner);
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const len = Math.hypot(mx - c[0], my - c[1]) || 1;
        const nx = ((mx - c[0]) / len) * spill * t, ny = ((my - c[1]) / len) * spill * t;
        /* A quad through the opening, reaching both ways: light leaves the room
         * through it and also arrives from a lamp on the other side. It fades
         * AWAY from this zone — out of the owner, or into the owner when the
         * opening is the neighbour's and this zone is looking through it. */
        /* Symmetric, because light also arrives from a lamp on the far side. */
        if (Math.hypot(nx, ny) > 0.05) fades.push(lobe(a, b, spill * t, edge));
      }

      /* The same, for the parts of a wall that are not solid. An `open_edge`
       * between two halves of a car park, or a balcony's glass railing, spills
       * exactly like a doorway does — by its own transmission. */
      /* An edge with NO barrier on it — `open_edge`, a threshold — is not an
       * aperture light squeezes through, it is the same open space carrying
       * on. The quad below stopped a gate light's pool in a straight line
       * 3.5 ft into the yard next door, which is a wall of light nothing
       * built. Those neighbours join the zone whole, and the pool's own
       * fall-off decides how far it reaches. Glass, grilles and half walls
       * are real barriers and keep the quad. */
      const openNeighbours = new Set();
      for (const other of [room, ...(floor.rooms || []).filter((r) => r.id !== room.id
        && (primaryRoom(floor, r) || r).id === room.id)]) {
        for (const run of transmissiveRuns(other, floor, bDoc, defaults, edgeIsExteriorHere)) {
          if (!run.encloses && run.transmission >= 0.95) {
            const beyond = roomBeyondEdge(floor, run.edge, run);
            const beyondPrimary = beyond && (primaryRoom(floor, beyond) || beyond);
            if (beyondPrimary && beyondPrimary.id === room.id) continue;
            if (beyondPrimary) {
              for (const r2 of floor.rooms || []) {
                if ((primaryRoom(floor, r2) || r2).id === beyondPrimary.id) openNeighbours.add(r2);
              }
              continue;
            }
          }
          const a = pointOn(run.edge, run.from - 0.25), b = pointOn(run.edge, run.to + 0.25);
          const c = roomCentroid(other);
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          const len = Math.hypot(mx - c[0], my - c[1]) || 1;
          const nx = ((mx - c[0]) / len) * spill * run.transmission;
          const ny = ((my - c[1]) / len) * spill * run.transmission;
          if (Math.hypot(nx, ny) > 0.05) fades.push(lobe(a, b, spill * run.transmission, run.edge));
        }
      }
      for (const r2 of openNeighbours) { parts.push(roomPathOf(r2)); partRooms.push(r2); }
      return { solid: parts, partRooms, fades };
    };

    /* One soft lobe profile serves every aperture of every zone. */
    layers.defs.push({
      tag: 'radialGradient', attrs: { id: 'fpsZoneFade' },
      children: ZONE_FADE.map(([o, a]) => ({
        tag: 'stop', attrs: { offset: `${Math.round(o * 100)}%`, 'stop-color': '#fff', 'stop-opacity': a },
      })),
    });
    /* Each zone's shapes, kept for `scene.light` when it is asked for. */
    const zoneShapes = new Map();
    for (const room of floor.rooms || []) {
      const d = roomPathOf(room);
      const clipId = `fpsClip-${room.id}`;
      const roomAgain = prior && prior.rooms.get(room);
      const again = roomAgain && roomAgain.d === d ? roomAgain : null;
      const clip = again ? again.clip : { tag: 'clipPath', attrs: { id: clipId }, children: [{ tag: 'path', attrs: { d } }] };
      layers.defs.push(clip);
      const roomRecord = record ? { d, clip: seal(clip) } : null;
      if (roomRecord) record.rooms.set(room, roomRecord);
      if (sameZones && again && again.zone) {
        layers.defs.push(...again.zoneDefs);
        if (lightData) zoneShapes.set(room.id, again.zone);
        roomRecord.zone = again.zone;
        roomRecord.zoneDefs = again.zoneDefs;
      } else if (!room.part_of) {
        const defsFrom = layers.defs.length;
        const zone = zoneShapesOf(room);
        if (lightData) zoneShapes.set(room.id, zone);
        /* Flat compositing holds light with the zone's solid outline instead of
         * its mask. One path per piece: a clip is the union of its children,
         * where one compound path could cancel wherever two pieces overlap. */
        if (flat) {
          layers.defs.push({ tag: 'clipPath', attrs: { id: `fpsZoneClip-${room.id}` },
            children: zone.solid.map((pd) => ({ tag: 'path', attrs: { d: pd } })) });
        }
        /* Fades first and the solid room over them, so the half of each quad
         * that reaches back into the room is covered by full white rather
         * than dimming the floor just inside the window. */
        const children = zone.fades.map((f, i) => {
          let clip = null;
          if (f.rooms && f.rooms.length) {
            clip = `fpsLobeClip-${room.id}-${i}`;
            layers.defs.push({ tag: 'clipPath', attrs: { id: clip }, children: (floor.rooms || [])
              .filter((r) => f.rooms.includes((primaryRoom(floor, r) || r).id))
              .map((r) => ({ tag: 'path', attrs: { d: roomPathOf(r) } })) });
          }
          const ellipse = { tag: 'ellipse', attrs: {
            cx: P.X(f.cx), cy: P.Y(f.cy), rx: P.S(f.along), ry: P.S(f.across), fill: 'url(#fpsZoneFade)',
            transform: f.deg ? `rotate(${f.deg} ${P.X(f.cx)} ${P.Y(f.cy)})` : null,
          } };
          /* The clip goes on a wrapping group. On the ellipse itself it would be
           * applied in the ellipse's ROTATED space, and a lobe on a side wall
           * was clipped to its room turned ninety degrees — a lit rectangle
           * outside the building. */
          return clip ? { tag: 'g', attrs: { 'clip-path': `url(#${clip})` }, children: [ellipse] } : ellipse;
        });
        /* One path, so rooms meeting on a line leave no anti-aliased seam;
         * each room wound the same way, so where two overlap the non-zero
         * fill is their union. Wound the other way, a poly `part_of` room
         * cancelled the light where it overlapped its primary. */
        children.push({ tag: 'path', attrs: { d: zone.partRooms.map(woundPathOf).join(' '), fill: '#fff' } });
        layers.defs.push({
          tag: 'mask',
          attrs: { id: `fpsZone-${room.id}`, maskUnits: 'userSpaceOnUse', x: -width, y: -height, width: width * 3, height: height * 3 },
          children,
        });
        if (roomRecord) {
          roomRecord.zone = zone;
          roomRecord.zoneDefs = layers.defs.slice(defsFrom).map(seal);
        }
      }

      const [bx, by, bw, bh] = roomBBox(room);
      paintSurface(flDoc, room.flooring || room.floor || 'plain', P, {
        bounds: { x0: bx, y0: by, x1: bx + bw, y1: by + bh }, room,
        overrides: room.flooringOptions, lowDetail, theme, layers, patternIds, warnings,
        d, clipId, base: layers.flooring, field: layers.flooringField, tag: { roomId: room.id },
        again: again && again.fl ? again : null, record: roomRecord,
      });
    }

    /* The walls, whole: their nodes, the definitions they added and the
     * pattern ids those took. Nothing in this section reads a state. */
    const wallsDefsFrom = layers.defs.length, wallsWarnFrom = warnings.length;
    const wallsIdsBefore = record ? new Set(patternIds) : null;
    let wallList;
    if (prior && prior.walls) {
      const w = prior.walls;
      layers.defs.push(...w.defs);
      for (const id of w.ids) patternIds.add(id);
      for (const warning of w.warnings) warnings.push({ ...warning });
      layers.boundaries = w.nodes.slice();
      wallList = w.list;
    } else {
      // One floor-wide field per resolved wall finish. A union clip paints shared
      // walls and the joins between them once.
      const wallSurfaces = new Map();
      const collectWallSurface = (r, d, band) => {
        const options = Flooring().resolveTokens({
          ...(Flooring().resolve(flDoc, r.topFinish).options || {}), ...r.topFinishOptions,
        }, theme);
        // Explicitly restating a default must not introduce a second paint pass.
        const key = JSON.stringify([r.topFinish, Object.keys(options).sort().map(k => [k, options[k]])]);
        if (!wallSurfaces.has(key)) wallSurfaces.set(key, { r, paths: [], bands: [], bounds: { x0: 0, y0: 0, x1: ext.w, y1: ext.h } });
        const entry = wallSurfaces.get(key);
        entry.paths.push(d);
        entry.bands.push([P.X(band.x0), P.Y(band.y0), P.X(band.x1), P.Y(band.y1)]);
        for (const k of ['x0', 'y0']) entry.bounds[k] = Math.min(entry.bounds[k], band[k]);
        for (const k of ['x1', 'y1']) entry.bounds[k] = Math.max(entry.bounds[k], band[k]);
      };
      /* ---- boundaries ---- */
      const onFloorPerimeter = (pt) => {
        const e = floor.extent || {};
        return Math.abs(pt[0]) < 1e-3 || Math.abs(pt[1]) < 1e-3
          || Math.abs(pt[0] - num(e.w, NaN)) < 1e-3 || Math.abs(pt[1] - num(e.h, NaN)) < 1e-3;
      };
      const walls = buildWalls(floor, defaults, edgeIsExteriorHere, bDoc, onFloorPerimeter);
      for (const warning of wallConflictWarnings(walls.conflicts)) warnings.push(warning);
      const drawn = drawWalls(walls, bDoc, theme, P, collectWallSurface);
      wallList = drawn.list;

      const material = [];
      for (const { r, paths, bands, bounds } of wallSurfaces.values()) {
        const clipId = `fpsWallSurface-${material.length}`;
        /* One path: every body is wound the same way, so it is their union. */
        layers.defs.push({ tag: 'clipPath', attrs: { id: clipId },
          children: [{ tag: 'path', attrs: { d: [...new Set(paths)].join(' ') } }] });
        const children = [];
        paintSurface(flDoc, r.topFinish, P, {
          bounds, lowDetail, overrides: r.topFinishOptions,
          theme, layers, patternIds, warnings, clipId,
          d: `M ${P.X(bounds.x0)} ${P.Y(bounds.y0)} h ${P.S(bounds.x1-bounds.x0)} v ${P.S(bounds.y1-bounds.y0)} h ${-P.S(bounds.x1-bounds.x0)} Z`,
          base: children, field: children, tag: {},
        });
        /* A terrazzo wall top is clipped from a whole slab so its flecks
         * meet across joins. Skip flecks wholly outside every wall band.
         * Rotated ellipses still fit a square of their longest radius. */
        if (Flooring().resolve(flDoc, r.topFinish).generator === 'terrazzo' && bands.length <= 128) {
          for (const group of children) if (group.children) {
            group.children = group.children.filter(n => {
              if (n.tag !== 'ellipse') return true;
              const { cx, cy, rx, ry } = n.attrs, d = Math.max(rx, ry) + 1;
              return bands.some(([l, t, r, b]) => cx + d >= l && cx - d <= r && cy + d >= t && cy - d <= b);
            });
          }
        }
        material.push({ tag: 'g', attrs: { 'clip-path': `url(#${clipId})` }, children });
      }
      /* Bodies, then the plain walls' own outlines, then any finished wall
       * tops over both — an outline running into a granite wall stops under
       * its stone instead of across it — then every other line on top. */
      /* A pair of stepped contact shadows follows the actual solid bodies,
       * including door gaps. One compound path per step avoids dark seams
       * at joins and does not require a blur buffer the size of the plan. */
      const shadows = [];
      if (!lowDetail) {
        const d = drawn.fills.filter(n => (n.attrs['fill-opacity'] ?? 1) === 1
          && n.attrs.fill !== 'none' && n.attrs.fill !== 'transparent'
          && n.wallTypes.every(k => bDoc.types?.[k]?.transmission === 0)).map(n => n.attrs.d).join(' ');
        if (d) for (const [spread, opacity] of [[0.44, 0.07], [0.21, 0.14]]) {
          const w = P.S(spread);
          shadows.push({ tag: 'path', wallTypes: [], attrs: { d, fill: '#161323', stroke: '#161323', opacity,
            'stroke-width': w, 'stroke-linejoin': 'round', transform: `translate(${w * 0.28} ${w * 0.36})` } });
        }
      }
      layers.boundaries = [...shadows, ...drawn.fills, ...drawn.outlines, ...material, ...drawn.lines];
    }
    if (record) {
      record.walls = {
        defs: layers.defs.slice(wallsDefsFrom).map(seal),
        ids: [...patternIds].filter((id) => !wallsIdsBefore.has(id)),
        warnings: warnings.slice(wallsWarnFrom).map((w) => ({ ...w })),
        nodes: layers.boundaries.map(seal),
        list: wallList,
      };
    }

    /* The dashed quarter-circle a door leaf sweeps through. Scoped house →
     * floor like coverage, and overridable per opening below it, because it is
     * drawing convention rather than information: the leaf already says which
     * way the door opens, and a plan with many doors close together can read
     * better without them. Default on — it is what a floor plan looks like. */
    const swingArcDefault = Object.assign(
      { swingArc: true }, project.doors || {}, floor.doors || {},
    ).swingArc !== false;

    /* A stair's travel arrow and floor-cut lines are drawing convention, not
     * information the UP/DN text doesn't already carry, and off by default —
     * see shapes.js's `stairs()`. House → floor cascades the same way the
     * door swing arc above does, so a house that wants them back everywhere
     * says so once instead of on every flight. */
    const stairIndicatorsDefault = Object.assign(
      { indicators: false }, project.stairs || {}, floor.stairs || {},
    ).indicators === true;

    for (const op of floor.openings || []) {
      const room = (floor.rooms || []).find((r) => r.id === op.room);
      if (!room) { warnings.push({ kind: 'orphan-opening', message: `opening on unknown room "${op.room}"` }); continue; }
      for (const n of openingNodes(op, room, floor, bDoc, theme, P, states, swingArcDefault)) {
        n.openingId = op.id; layers.openings.push(n);
      }
    }

    /* ---- daylight ----
     *
     * Three parts, and only one of them is even:
     *
     *   base   scatter, plus the open sky over an outdoor room — drawn as one
     *          shape per level, so rects of one space, or rooms drawn
     *          overlapping, are never lit twice where they overlap
     *   side   light through each aperture that looks at the SKY — a window,
     *          an open side — falling off with depth into the room and carried
     *          on across open edges by the light zone. A roofed car port is
     *          bright at its open side and dim against the house, and a room
     *          lit from one wall is not an evenly lit box.
     *   beams  sun patches through openings that face the sun
     */
    const skyRoomOf = (room) => {
      const primary = primaryRoom(floor, room) || room;
      return room.daylight || !primary.daylight ? room : Object.assign({}, room, { daylight: primary.daylight });
    };
    /* One ray per aperture. Diffuse light samples straight out. Direct
     * sunlight can clear the opposite wall but hit a side wall instead,
     * so look back along its actual bearing to the first exit from the yard. */
    const farBarrier = (beyond, op, travel, faceFt = 0) => {
      const ray = vmul(travel, -1);
      const mid = vadd(pointOn(op.edge, (op.from + op.to) / 2), vmul(op.edge.inward, faceFt));
      let edge = null, distFt = Infinity;
      for (const e2 of roomEdges(beyond)) {
        if (vdot(e2.inward, ray) >= 0) continue;
        const hit = rayHit(mid, ray, e2.a, e2.b);
        if (hit > 0.05 && hit < distFt) { edge = e2; distFt = hit; }
      }
      if (!edge) return null;
      const t = paramOn(edge, vadd(mid, vmul(ray, distFt)));
      const run = edgeRuns(edge, beyond, floor, defaults, (c) => edgeIsExteriorHere(edge, c))
        .find((r) => t >= r.from - 1e-6 && t <= r.to + 1e-6);
      const def = run && (bDoc.types || {})[run.type];
      if (!def || def.encloses === false || num(def.transmission, 0) >= 0.95) return null;
      /* Implicit edges between outdoor areas often just divide a garden.
       * Only cast a hard shadow for an opaque barrier with known height
       * or one the designer explicitly placed. */
      return { distFt, heightFt: num(def.heightFt, 10),
        opaque: num(def.transmission, 0) <= 0.02 && (run.explicit || def.heightFt > 0) };
    };
    /* How much sky an aperture sees. Off the edge of the plan: open sky. Into
     * an outdoor room: that room's sky, narrowed by what stands at its far
     * side — a compound wall `h` high and `d` away hides the sky below
     * atan(h/d), and gives a little back as light off its own face. Into a
     * roofed room: none; that room's light already reaches across through the
     * zone. */
    const beyondOpening = (op) => {
      /* Probed a little way out, not only a hair past the line: two rooms
       * drawn a quarter of a foot apart are the same building, and a hair's
       * probe landing in that sliver read it as open sky. Past three feet of
       * nothing it is outside. */
      const mid = pointOn(op.edge, (op.from + op.to) / 2);
      let beyond = null;
      for (const dFt of [0.12, 0.6, 1.5, 3]) {
        beyond = roomAt(floor, mid[0] - op.edge.inward[0] * dFt, mid[1] - op.edge.inward[1] * dFt);
        if (beyond) break;
      }
      return beyond;
    };
    const skyViewOf = (op) => {
      const beyond = beyondOpening(op);
      if (!beyond) return 1;
      const bSky = Sun().skyShare(skyRoomOf(beyond), sunCfg);
      if (bSky <= 0.02) return 0;
      const far = farBarrier(beyond, op, op.edge.inward);
      if (!far || far.heightFt <= 0) return bSky;
      const hidden = far.heightFt / (far.heightFt + Math.max(0.5, far.distFt));
      return bSky * ((1 - hidden) + 0.3 * hidden);
    };
    const baseFills = [];
    const sideLights = [];
    const travel = !neutral && sunScene && sunScene.beamLength > 0 ? Sun().sunTravel(sunScene) : null;
    /* The immutable dashboard can reuse the last daylight calculation
     * across lamp, motion and appliance updates. The resolved sky includes
     * the solar reading, weather, sun direction and elevation. The editor
     * still recomputes as geometry is dragged. */
    const skyKey = record && JSON.stringify(sunScene);
    const dayDefsFrom = layers.defs.length;
    if (sameOpenings && prior.daylight && prior.daylight.skyKey === skyKey) {
      layers.defs.push(...prior.daylight.defs);
      layers.daylight = prior.daylight.nodes.slice();
      record.daylight = prior.daylight;
    } else if (neutral || (sunScene && sunScene.day > 0.02)) {
      for (const room of floor.rooms || []) {
        /* Neutral: the even wash a room gets from the sky by day, the same
         * in every room, and nothing else. */
        if (neutral) { baseFills.push({ room, level: sunCfg.ambient.nightFloor + sunCfg.ambient.scatter }); continue; }
        const clipId = `fpsClip-${room.id}`;
        const ops = (floor.openings || [])
          .filter((o) => o.room === room.id)
          .map((o) => {
            const edge = openingEdgeOf(room, o);
            if (!edge) return null;
            const tDef = (bDoc.openingTypes || {})[o.type] || {};
            const props = tDef.props || {};
            const at = num(o.at, edge.lo), w = num(o.w, props.w || 2.5);
            /* Sill and head, for where the sun lands: the opening's own, then
             * its type's. A door has no sill; an opening with no height at all
             * leaves the head to `sun.beam.headFt`. */
            const sillFt = Math.max(0, num(o.sill, num(props.sill, 0)));
            const tall = num(o.h, num(props.h, NaN));
            const wallFace = wallFaceAt(wallList(), room.id, edge, at, at + w);
            return {
              at: [pointOn(edge, at), pointOn(edge, at + w)],
              width: w, height: num(o.h, props.h || 3.5),
              transmission: transmission.get(o),
              /* A skylight or a void is a hole in the ceiling: it lets light
               * in, but it throws no patch in from the wall it is filed under. */
              inward: (o.overhead || props.overhead) ? undefined : edge.inward,
              sillFt, headFt: isFinite(tall) ? sillFt + tall : undefined,
              faceFt: wallFace.innerFt,
              edge, from: at, to: at + w,
              wallFace,
            };
          })
          .filter(Boolean);

        /* A wall that is not solid is an aperture too. A balcony fronted by a
         * glass railing, a car park open to the yard, a courtyard edge that is
         * a stepdown rather than a wall — all of them let daylight in, and
         * before this the model could only see a hole somebody had drawn as an
         * `opening`. Same shape as the openings above, so `roomDaylight` needs
         * no idea which of the two it is looking at. */
        for (const run of transmissiveRuns(room, floor, bDoc, defaults, edgeIsExteriorHere)) {
          const runFace = wallFaceAt(wallList(), room.id, run.edge, run.from, run.to);
          ops.push({
            at: [pointOn(run.edge, run.from), pointOn(run.edge, run.to)],
            width: run.width,
            height: run.height,
            transmission: run.transmission,
            /* `roomDaylight` casts a beam only for an aperture that says which
             * way is in, so leaving it off is how a run says "I let light in but
             * I do not shaft it". Non-barriers never shaft; and an OUTDOOR room
             * is lit from directly above, so a beam through its railing would be
             * drawing a shaft across ground that is already in full sun. A run
             * has no sill, and its head is `sun.beam.headFt`: a railing's own
             * height is not where the light above it stops. */
            inward: (run.encloses && !room.outdoor) ? run.edge.inward : undefined,
            edge: run.edge, from: run.from, to: run.to,
            wallFace: runFace,
            faceFt: runFace.innerFt,
          });
        }

        /* A sun patch needs sun: only an aperture that looks at the SKY casts
         * one. A doorway between two roofed rooms faces the sun's bearing as
         * readily as a window does, and at noon it laid a bright strip of
         * "sunlight" on the floor of the next room indoors. */
        for (const op of ops) {
          if (!travel || !op.inward || vdot(op.inward, travel) <= 0.08 || !(op.transmission > 0)) continue;
          const beyond = beyondOpening(op);
          if (!beyond) continue;
          if (Sun().skyShare(skyRoomOf(beyond), sunCfg) <= 0.02) { op.inward = undefined; continue; }
          const far = farBarrier(beyond, op, travel, op.faceFt);
          if (far && far.opaque) op.obstruction = far;
        }
        const skyRoom = skyRoomOf(room);
        const dl = Sun().roomDaylight(skyRoom, ops, sunScene, sunCfg);
        baseFills.push({ room, level: dl.base });
        /* Open sky already lights an outdoor room from above; everything else
         * takes its light from the apertures that look at the sky. */
        if (dl.sky < 0.999) {
          for (const whole of ops) {
            if (!whole.edge || !whole.edge.inward || !(whole.transmission > 0.02)) continue;
            /* What lies beyond can change along one run — an open side that
             * faces a courtyard for part of its length and a roofed foyer for
             * the rest. So it is looked at every couple of feet and split where
             * the view changes, rather than decided once at the midpoint, which
             * poured courtyard daylight in under the foyer. */
            const span = whole.to - whole.from;
            const pieces = Math.max(1, Math.min(24, Math.round(span / 2)));
            let cur = null;
            const flush = () => {
              if (cur && cur.view > 0.02) {
                const op = Object.assign({}, whole, { from: cur.from, to: cur.to, width: cur.to - cur.from, view: cur.view });
                const sl = Sun().sideLight(op, sunScene, sunCfg, skyRoom);
                const strength = sl.strength * (1 - dl.sky);
                if (strength > 0.01) sideLights.push({ room, op, strength, depthFt: sl.depthFt });
              }
              cur = null;
            };
            for (let k = 0; k < pieces; k++) {
              const from = whole.from + (span * k) / pieces, to = whole.from + (span * (k + 1)) / pieces;
              const view = Math.round(skyViewOf(Object.assign({}, whole, { from, to })) * 20) / 20;
              if (cur && cur.view === view) cur.to = to;
              else { flush(); cur = { from, to, view }; }
            }
            flush();
          }
        }
        /* Each patch: the opening's two ends moved to the wall's inner face,
         * then along the light from the sill's landing to the head's. Its far
         * edge fades over `fadeFt` rather than stopping dead. */
        const roomPts = dl.beams.length ? roomPoints(room) : [];
        const roomBox = roomPts.length ? [
          Math.min(...roomPts.map((p) => p[0])), Math.min(...roomPts.map((p) => p[1])),
          Math.max(...roomPts.map((p) => p[0])), Math.max(...roomPts.map((p) => p[1]))] : null;
        dl.beams.forEach((beam, k) => {
          const [a0, b0] = beam.at, n = beam.inward, d = beam.dir;
          const a = [a0[0] + n[0] * beam.faceFt, a0[1] + n[1] * beam.faceFt];
          const b = [b0[0] + n[0] * beam.faceFt, b0[1] + n[1] * beam.faceFt];
          const at = (p, t) => [p[0] + d[0] * t, p[1] + d[1] * t];
          const quad = [at(a, beam.nearFt), at(b, beam.nearFt), at(b, beam.farFt), at(a, beam.farFt)];
          /* A low sun over a high sill can land the whole patch past the far
           * wall; the clip would hide it, so it is not drawn at all. */
          const qx = quad.map((p) => p[0]), qy = quad.map((p) => p[1]);
          if (Math.min(...qx) >= roomBox[2] || Math.max(...qx) <= roomBox[0]
            || Math.min(...qy) >= roomBox[3] || Math.max(...qy) <= roomBox[1]) return;
          const sunFill = colour('@sunBeam', theme, '#fff3c4');
          let fill = sunFill, fade = null;
          if (beam.fadeFt > 0.05) {
            const gid = `fpsSun-${room.id}-${k}`;
            /* A gradient's lines of equal opacity are square to its vector.
             * Run along the light, they would cross an oblique patch's far edge
             * and fade one corner long before the other; run along the wall's
             * normal they lie parallel to that edge, which then fades evenly.
             * Scaled by `facing` so both far corners land on 100%. */
            const f0 = at(a, beam.farFt - beam.fadeFt), depth = beam.fadeFt * beam.facing;
            const f1 = [f0[0] + n[0] * depth, f0[1] + n[1] * depth];
            fade = { from: [P.X(f0[0]), P.Y(f0[1])], to: [P.X(f1[0]), P.Y(f1[1])] };
            layers.defs.push({
              tag: 'linearGradient',
              attrs: { id: gid, gradientUnits: 'userSpaceOnUse', x1: P.X(f0[0]), y1: P.Y(f0[1]), x2: P.X(f1[0]), y2: P.Y(f1[1]) },
              children: [
                { tag: 'stop', attrs: { offset: '0%', 'stop-color': sunFill, 'stop-opacity': 1 } },
                { tag: 'stop', attrs: { offset: '100%', 'stop-color': sunFill, 'stop-opacity': 0 } },
              ],
            });
            fill = `url(#${gid})`;
          }
          layers.daylight.push({
            tag: 'polygon', roomId: room.id,
            /* Its geometry as numbers, for `scene.light.day`. */
            day: { kind: 'patch', pts: quad.map((p) => [P.X(p[0]), P.Y(p[1])]), room: room.id, colour: sunFill, fade },
            attrs: {
              points: quad.map((p) => `${P.X(p[0])},${P.Y(p[1])}`).join(' '),
              fill, opacity: clamp(beam.strength * 0.5, 0, 0.5) * (flat ? FLAT_WASH.day : 1),
              'mix-blend-mode': blendOf('screen'),
              'clip-path': `url(#${clipId})`, 'pointer-events': 'none',
            },
          });
        });
      }

      /* The even part, once per level. Rooms at one level share a path, and
       * where rooms at two levels overlap the one drawn LATER owns the overlap
       * — the rule flooring follows — so nothing is lit twice. Overlap is cut
       * exactly for rectangles, which is what overlapping rooms are in
       * practice; any other outline is drawn whole. */
      const washFill = colour('@daylightWash', theme, '#fff6d8');
      const rectOf = (r) => {
        const pts = roomPoints(r);
        if (pts.length !== 4) return null;
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const q = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const on = (v, a, b) => Math.abs(v - a) < 1e-6 || Math.abs(v - b) < 1e-6;
        return pts.every((p) => on(p[0], q[0], q[2]) && on(p[1], q[1], q[3])) ? q : null;
      };
      const rectMinus = (a, b) => {
        if (b[0] >= a[2] || b[2] <= a[0] || b[1] >= a[3] || b[3] <= a[1]) return [a];
        const y0 = Math.max(a[1], b[1]), y1 = Math.min(a[3], b[3]);
        return [
          [a[0], a[1], a[2], b[1]], [a[0], b[3], a[2], a[3]],
          [a[0], y0, b[0], y1], [b[2], y0, a[2], y1],
        ].filter((q) => q[2] - q[0] > 1e-3 && q[3] - q[1] > 1e-3);
      };
      const rectPath = (q) => `M ${P.X(q[0])} ${P.Y(q[1])} L ${P.X(q[2])} ${P.Y(q[1])} L ${P.X(q[2])} ${P.Y(q[3])} L ${P.X(q[0])} ${P.Y(q[3])} Z`;
      const rectPts = (q) => [[P.X(q[0]), P.Y(q[1])], [P.X(q[2]), P.Y(q[1])], [P.X(q[2]), P.Y(q[3])], [P.X(q[0]), P.Y(q[3])]];
      const levelKey = (v) => Math.round(v * 200) / 200;
      const byLevel = new Map();
      baseFills.forEach(({ room, level }, i) => {
        if (level <= 0.02) return;
        const key = levelKey(level);
        const own = rectOf(room);
        let pieces = [roomPathOf(room)];
        /* The same outlines as points, in the same order and winding, so the
         * canvas fills exactly what the path does. */
        let polys = [roomPoints(room).map((p) => [P.X(p[0]), P.Y(p[1])])];
        if (own) {
          let rects = [own];
          for (const later of baseFills.slice(i + 1)) {
            if (levelKey(later.level) === key) continue;
            const cut = rectOf(later.room);
            if (cut) rects = rects.flatMap((q) => rectMinus(q, cut));
          }
          pieces = rects.map(rectPath);
          polys = rects.map(rectPts);
        }
        if (!byLevel.has(key)) byLevel.set(key, { d: [], polys: [], rooms: [] });
        byLevel.get(key).d.push(...pieces);
        byLevel.get(key).polys.push(...polys);
        byLevel.get(key).rooms.push(room.id);
      });
      for (const [level, g] of byLevel) {
        if (!g.d.length) continue;
        layers.daylight.push({
          tag: 'path', roomIds: g.rooms,
          day: { kind: 'fill', polys: g.polys, colour: washFill },
          attrs: {
            d: g.d.join(' '), fill: washFill, opacity: clamp(level * 0.5, 0, 0.45) * (flat ? FLAT_WASH.day : 1),
            /* SCREEN — daylight brightens a floor, it does not cover it. Flat
             * compositing paints it normally, which for near-white light is the
             * same thing (see FLAT_WASH). */
            'mix-blend-mode': blendOf('screen'), 'pointer-events': 'none',
          },
        });
      }

      /* Light through each sky-facing aperture: strongest where it comes in,
       * about a third left one `depth` in, gone by three, spreading as it goes.
       * Held to the room's light zone, so it stops at walls and carries on
       * across an open edge into the rest of the same space.
       *
       * One open side is often several runs — cut where a neighbour's edge
       * starts, or across the rects of one car park — and each drawn alone
       * put a fan of light at every cut. Contiguous runs on one line, in one
       * zone, at one strength, are drawn as one. */
      const merged = [];
      for (const sl of sideLights) {
        const key = (primaryRoom(floor, sl.room) || sl.room).id;
        const a = pointOn(sl.op.edge, sl.op.from), b = pointOn(sl.op.edge, sl.op.to);
        const inward = sl.op.edge.inward;
        /* Project on the wall's own axes. Rounding a sloping wall to
         * horizontal or vertical detached its wash from the window. */
        const tangent = vunit(vsub(b, a));
        const lo = vdot(a, tangent), hi = vdot(b, tangent);
        if (hi - lo < 1e-6) continue;
        const line = vdot(a, inward);
        const prev = merged.find((m) => m.key === key && vdot(m.tangent, tangent) > 0.999999
          && Math.abs(m.line - line) < 0.05 && vdot(m.inward, inward) > 0.999999
          && Math.abs(m.strength - sl.strength) < 0.03 && Math.abs(m.depthFt - sl.depthFt) < 0.3
          && lo <= m.hi + 0.3 && hi >= m.lo - 0.3);
        if (prev) { prev.lo = Math.min(prev.lo, lo); prev.hi = Math.max(prev.hi, hi); continue; }
        merged.push({ key, room: sl.room, tangent, line, lo, hi, inward, strength: sl.strength, depthFt: sl.depthFt });
      }
      const sideNodes = [];
      merged.forEach(({ key, room, tangent, line, lo, hi, inward, strength, depthFt }, i) => {
        const origin = vmul(inward, line), [tx, ty] = tangent;
        const a = vadd(origin, vmul(tangent, lo)), b = vadd(origin, vmul(tangent, hi));
        const reach = depthFt * 3, flare = reach * 0.35;
        const quad = [a, b,
          [b[0] + inward[0] * reach + tx * flare, b[1] + inward[1] * reach + ty * flare],
          [a[0] + inward[0] * reach - tx * flare, a[1] + inward[1] * reach - ty * flare]];
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const gid = `fpsSide-${room.id}-${i}`;
        const sideStops = [0, 0.1, 0.22, 0.36, 0.52, 0.7, 0.85, 1].map((t) => [Math.round(t * 100) / 100, t >= 1 ? 0 : +(strength * Math.exp(-3 * t)).toFixed(3)]);
        layers.defs.push({
          tag: 'linearGradient',
          attrs: { id: gid, gradientUnits: 'userSpaceOnUse', x1: P.X(mx), y1: P.Y(my), x2: P.X(mx + inward[0] * reach), y2: P.Y(my + inward[1] * reach) },
          children: sideStops.map(([t, a]) => ({
            tag: 'stop', attrs: { offset: `${Math.round(t * 100)}%`, 'stop-color': washFill, 'stop-opacity': a },
          })),
        });
        sideNodes.push({
          tag: 'path', roomId: room.id,
          day: { kind: 'quad', pts: quad.map((p) => [P.X(p[0]), P.Y(p[1])]), zone: key, colour: washFill, stops: sideStops,
            from: [P.X(mx), P.Y(my)], to: [P.X(mx + inward[0] * reach), P.Y(my + inward[1] * reach)] },
          attrs: Object.assign({
            d: quad.map((p, j) => `${j ? 'L' : 'M'} ${P.X(p[0])} ${P.Y(p[1])}`).join(' ') + ' Z',
            fill: `url(#${gid})`, opacity: flat ? 0.5 * FLAT_WASH.day : 0.5,
          }, flat ? { 'clip-path': `url(#fpsZoneClip-${key})` } : { mask: `url(#fpsZone-${key})` }),
        });
      });
      /* Softened as ONE group: a gradient fades light along its reach but a
       * shape still has straight sides, and daylight has none. One blur over
       * the lot costs one filter however many apertures there are; the walls
       * above hide what it softens under them. */
      if (sideNodes.length) {
        /* The blur's region: the side lights' own box and three deviations
         * round it, where the blur has all but gone. It was three times the
         * plan each way, nine times its area, all of it filtered. */
        const sd = +P.S(0.9).toFixed(2);
        const xs = sideNodes.flatMap((n) => n.day.pts.map((p) => p[0])), ys = sideNodes.flatMap((n) => n.day.pts.map((p) => p[1]));
        const fx = Math.floor(Math.min(...xs) - 3 * sd), fy = Math.floor(Math.min(...ys) - 3 * sd);
        layers.defs.push({
          tag: 'filter', attrs: { id: 'fpsDaySoft', filterUnits: 'userSpaceOnUse', x: fx, y: fy,
            width: Math.ceil(Math.max(...xs) + 3 * sd) - fx, height: Math.ceil(Math.max(...ys) + 3 * sd) - fy },
          children: [{ tag: 'feGaussianBlur', attrs: { stdDeviation: sd } }],
        });
        layers.daylight.push({
          tag: 'g', attrs: { filter: 'url(#fpsDaySoft)', 'mix-blend-mode': blendOf('screen'), 'pointer-events': 'none' },
          day: { kind: 'soft', softPx: P.S(0.9) },
          children: sideNodes,
        });
      }
      if (record) record.daylight = {
        skyKey, defs: layers.defs.slice(dayDefsFrom).map(seal), nodes: layers.daylight.map(seal),
      };
    }

    /* ---- artificial light ----
     *
     * Done before the items are drawn because the wash is a room-sized layer,
     * not a per-marker one, and it has to know every lamp in the room before it
     * can paint any of it.
     *
     * Membership is `item.room` when it is set and geometry only as a fallback,
     * for the same reason the marker layer trusts it: a cove marker can sit
     * outside its own slab. Sub-rects of one logical room (`part_of`) pool into
     * the primary, so a lamp in one half lights the whole of an L-shaped room
     * rather than exactly the rectangle it happens to stand in. */
    const motion = opts.motion !== false && lightCfg.motion !== false;
    /* Whether a device draws what it REACHES as well as where it is.
     *
     * Scoped house -> floor like every other setting here, and on by default so
     * a type that declares `render.cone` keeps behaving as it always has. A
     * house where the sensors cluster in small rooms can end up with more wedge
     * than plan, which is a judgement about one house rather than something the
     * framework should decide — so it is a setting, not a new default. */
    const coverage = Object.assign({ enabled: true }, project.coverage || {}, floor.coverage || {}).enabled !== false;
    const items = lightItems(floor.items);
    const lampOutputs = new Map();
    const roomLamps = new Map();
    if (lightCfg.enabled) {
      for (const item of items) {
        const type = resolveType(library, item);
        if (!type || (item.kind || type.kind) !== 'fixture') continue;
        let room = item.room ? (floor.rooms || []).find((x) => x.id === item.room) : null;
        if (!room) room = roomAt(floor, item.at[0], item.at[1]);
        if (!room) continue;
        const key = (primaryRoom(floor, room) || room).id;
        const st = item.entity && states ? states[item.entity] : null;
        const sk = stateOf(type, st);
        const output = Light().lampOutput(item, type, st, lightCfg);
        lampOutputs.set(item, output);
        if (!roomLamps.has(key)) roomLamps.set(key, []);
        roomLamps.get(key).push({
          item, type, state: st, on: sk.on, output,
          colour: sk.on ? lampColour(st, theme, output.kelvin) : null,
        });
      }
    }

    /* Floor area per logical room, summed across its part_of rects — the
     * denominator that turns lumens into foot-candles. */
    const roomAreas = new Map();
    for (const room of floor.rooms || []) {
      const key = (primaryRoom(floor, room) || room).id;
      roomAreas.set(key, (roomAreas.get(key) || 0) + Sun().roomArea(room));
    }

    /* A room's own floor decides how much light comes back up, so the light
     * model is handed the reflectance of the surface actually drawn there —
     * the room's `flooringOptions` override first, then the flooring type's
     * own figure, then nothing. A room with no flooring reflects nothing, which
     * is the old behaviour exactly. */
    const floorReflectance = (roomId) => {
      const room = (floor.rooms || []).find((r) => r.id === roomId);
      if (!room) return 0;
      const own = (room.flooringOptions || {}).reflectance;
      if (own !== undefined) return num(own, 0);
      const def = Flooring().resolve(flDoc, room.flooring || room.floor || 'plain') || {};
      return num(def.reflectance, num((def.options || {}).reflectance, 0));
    };

    const roomLevels = new Map();
    for (const [key, lamps] of roomLamps) {
      roomLevels.set(key, Light().roomLight(lamps, roomAreas.get(key) || 1,
        Object.assign({}, lightCfg, { reflectance: floorReflectance(key) })));
    }

    const scrim = lightCfg.enabled && !neutral ? Light().scrimOpacity(sunScene ? sunScene.day : 1, lightCfg) : 0;
    if (scrim > 0.005 && lightSvg) {
      layers.scrim.push({
        tag: 'rect',
        attrs: {
          x: 0, y: 0, width, height,
          fill: colour('@nightScrim', theme, '#060a14'), opacity: scrim, 'pointer-events': 'none',
        },
      });
    }

    /* How much of a logical room's outline is a barrier light bounces off.
     *
     * The wash is light coming back off walls and ceiling, so it is only as
     * even as the room is enclosed. A covered entrance open on all four sides
     * has a roof and no walls — marked indoor, and washed like a sealed room,
     * it drew a flat lit box with four hard edges standing in open space.
     * Measured over the drawn runs: a doorway is a hole in a wall and does not
     * count against it, an `open_edge` or a threshold does, and the seams
     * between one room's own rects are not edges at all. */
    // Enclosure depends only on the floor and its wall definitions.
    const enclosures = new Map(prior && prior.enclosures);
    if (record) record.enclosures = enclosures;
    const enclosureOf = (key) => {
      if (enclosures.has(key)) return enclosures.get(key);
      let total = 0, barrier = 0;
      for (const part of floor.rooms || []) {
        if ((primaryRoom(floor, part) || part).id !== key) continue;
        for (const edge of roomEdges(part)) {
          for (const run of edgeRuns(edge, part, floor, defaults, (c) => edgeIsExteriorHere(edge, c))) {
            const beyond = roomBeyondEdge(floor, edge, run);
            if (beyond && (primaryRoom(floor, beyond) || beyond).id === key) continue;
            const def = (bDoc.types || {})[run.type] || {};
            const len = Math.max(0, run.to - run.from);
            total += len;
            if (def.encloses !== false && num(def.transmission, 0) < 0.95) barrier += len;
          }
        }
      }
      const value = total > 0 ? barrier / total : 1;
      enclosures.set(key, value);
      return value;
    };

    /* The even fill each lit room gives back off its walls and ceiling.
     *
     * It is a light DESCRIPTOR like a lamp's, composed with the lamps' own
     * fields once the items are drawn (see "light, composed"), so it cuts the
     * night the same way and is held to the same zone. It is centred on the
     * room's lamps and reaches the room's own extent plus a fade, so a walled
     * room is lit evenly up to its walls — which stop it — and past an open
     * edge it thins out rather than ending in a line. It used to be a flat
     * rectangle per room, and in an open space that was a box of light. */
    const fillLights = [];
    const spillData = [];
    if (lightCfg.enabled) {
      let spillN = 0;
      const faintest = num((lightCfg.pool || {}).faintest, 0.012);
      for (const [key, lit] of roomLevels) {
        if (!lit || !(lit.lumens > 0)) continue;
        const primary = (floor.rooms || []).find((r) => r.id === key);
        if (!primary) continue;
        /* Bounce light needs something to bounce off. An outdoor room under
         * open sky has no ceiling, so only the trace `outdoorWash` gives; a
         * roofed car port has one, and gets its walls' share. */
        const sky = Sun().skyShare(skyRoomOf(primary), sunCfg);
        const fillFc = Light().fillFc(lit.fc, enclosureOf(key) * (primary.outdoor ? 1 - sky : 1), false, lightCfg);
        const level = Light().response(fillFc, lightCfg);
        const lightCol = lit.colour || theme.lampWarm || '#ffd9a0';

        if (level > faintest) {
          let sx = 0, sy = 0, sw = 0;
          for (const l of roomLamps.get(key) || []) {
            if (!l.on || !l.output || !(l.output.lumens > 0)) continue;
            sx += l.item.at[0] * l.output.lumens; sy += l.item.at[1] * l.output.lumens; sw += l.output.lumens;
          }
          if (sw > 0) {
            const cxF = sx / sw, cyF = sy / sw;
            let farFt = 0;
            for (const part of floor.rooms || []) {
              if ((primaryRoom(floor, part) || part).id !== key) continue;
              for (const p of roomPoints(part)) farFt = Math.max(farFt, Math.hypot(p[0] - cxF, p[1] - cyF));
            }
            const fadeFt = Math.max(4, farFt * 0.35);
            fillLights.push({
              zoneId: key, itemId: null,
              light: {
                kind: 'fill', cx: P.X(cxF), cy: P.Y(cyF), rx: P.S(farFt + fadeFt), ry: P.S(farFt + fadeFt), rot: 0,
                level, flat: farFt / (farFt + fadeFt), colour: lightCol,
              },
            });
          }
        }

        /* What comes out through COLOURED glazing. Clear glass and open edges
         * need nothing here — the lamps' own fields already pass through them
         * by the light zone — but a tinted material colours the light that
         * crosses it, which a mask cannot do. So each tinted run gets a band on
         * its outward side in the landed colour, fading over its reach. */
        if (zoneCfg.enabled === false) continue;
        const spillFt = num(zoneCfg.spillFt, Light().DEFAULTS.zones.spillFt);
        for (const part of (floor.rooms || []).filter((r) => (primaryRoom(floor, r) || r).id === key)) {
          for (const run of transmissiveRuns(part, floor, bDoc, defaults, edgeIsExteriorHere)) {
            if (!run.encloses || !run.tint) continue;
            const beyond = roomBeyondEdge(floor, run.edge, run);
            if (beyond && (primaryRoom(floor, beyond) || beyond).id === key) continue;
            const carried = clamp(Math.max(level, lit.level * num(lightCfg.maxWash, 0.92) * 0.5) * run.transmission, 0, 1);
            if (carried <= 0.02) continue;
            const a = pointOn(run.edge, run.from), b = pointOn(run.edge, run.to);
            const c = roomCentroid(part);
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
            const len = Math.hypot(mx - c[0], my - c[1]) || 1;
            const reach = spillFt * run.transmission;
            const nx = ((mx - c[0]) / len) * reach, ny = ((my - c[1]) / len) * reach;
            const quad = [a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]];
            const fill = mixColour(lightCol, colour(run.tint, theme, '#ffffff'));
            const gid = `fpsSpill-${part.id}-${spillN++}`;
            const spillStops = [[0, 1], [0.35, 0.5], [0.7, 0.15], [1, 0]];
            if (lightData) {
              spillData.push({
                pts: quad.map((p) => [P.X(p[0]), P.Y(p[1])]),
                from: [P.X(mx), P.Y(my)], to: [P.X(mx + nx), P.Y(my + ny)],
                colour: hexColour(fill), stops: spillStops, opacity: carried * (flat ? FLAT_WASH.spill : 1),
              });
            }
            if (!lightSvg) continue;
            layers.defs.push({
              tag: 'linearGradient',
              attrs: { id: gid, gradientUnits: 'userSpaceOnUse', x1: P.X(mx), y1: P.Y(my), x2: P.X(mx + nx), y2: P.Y(my + ny) },
              children: spillStops.map(([o, s]) => ({
                tag: 'stop', attrs: { offset: `${Math.round(o * 100)}%`, 'stop-color': fill, 'stop-opacity': s },
              })),
            });
            layers.lampWash.push({
              tag: 'path', roomId: part.id, boundaryType: run.type,
              attrs: {
                d: quad.map((p, i) => `${i ? 'L' : 'M'} ${P.X(p[0])} ${P.Y(p[1])}`).join(' ') + ' Z',
                fill: `url(#${gid})`,
                /* The colour that lands, readable without resolving the
                 * gradient — what the tint did to the lamp's light. */
                'data-light': fill,
                opacity: carried * (flat ? FLAT_WASH.spill : 1),
                'mix-blend-mode': blendOf('multiply'), 'pointer-events': 'none',
              },
            });
          }
        }
      }
    }

    /* ---- items ---- */
    const shares = shareMap(floor.items, library);
    const lampLights = [];
    /* The document's own colour schemes. Shipped defaults live in the renderer
     * (shapes.js) and are never written into a project; these are the ones
     * somebody made here, so they travel in the export and reach the generated
     * card with the rest of the project. */
    const customSchemes = Array.isArray(project.schemes) ? project.schemes : null;
    for (const item of items) {
      const type = resolveType(library, item);
      if (!type) {
        layers.markers.push({ tag: 'circle', itemId: item.id, attrs: { cx: P.X(item.at[0]), cy: P.Y(item.at[1]), r: 7, fill: 'none', stroke: theme.deadRim, 'stroke-dasharray': '3 3' } });
        warnings.push({ kind: 'unknown-type', item: item.id, message: `no library type for ${item.kind}.${item.type}` });
        continue;
      }
      const kind = item.kind || type.kind;
      if (kind === 'furniture') {
        /* Furniture bound to nothing draws the same whatever the house is
         * doing; furniture bound to an entity draws its state. Either way the
         * previous build's nodes are good if nothing it reads has moved. */
        const itemKey = record ? JSON.stringify([item.entity && states ? (states[item.entity] || null) : null, motion]) : null;
        const itemAgain = prior && prior.items.get(item);
        if (itemAgain && itemAgain.key === itemKey) {
          layers.defs.push(...itemAgain.defs);
          for (const id of itemAgain.ids) patternIds.add(id);
          for (const warning of itemAgain.warnings) warnings.push({ ...warning });
          layers[itemAgain.layer].push(...itemAgain.nodes);
          record.items.set(item, itemAgain);
          continue;
        }
        const itemDefsFrom = layers.defs.length, itemWarnFrom = warnings.length;
        const itemIdsBefore = record ? new Set(patternIds) : null;
        const p = Object.assign({}, type.defaults || {}, item.props || {});
        /* The item's own choice always wins; absent that, the house/floor
         * cascade decides — `type.defaults.indicators` merged in above is
         * the type's fallback-fallback, not a per-item decision, so it does
         * not count as the item having set one. */
        if ((type.render || {}).shape === 'stairs' && (!item.props || item.props.indicators === undefined)) {
          p.indicators = stairIndicatorsDefault;
        }
        const w = num(p.w, 3), h = num(p.h, 3);
        /* Furniture is mostly inert, but some of it is a real thing with a
         * switch on it — a flight of stairs whose risers are lit, a tank with a
         * level. A type opts in with `render.bindable`, and only then does the
         * inspector offer it an entity. Everything else keeps drawing exactly as
         * it did, unaware that state exists. */
        const fSt = item.entity && states ? states[item.entity] : null;
        const fOn = !!fSt && !['off', 'unavailable', 'unknown'].includes(fSt.state);
        /* What it is made of. Furniture reads only `fill` and `line` — the
         * whole footprint and everything drawn on it at reduced opacity — so a
         * teak sideboard is teak all the way through rather than a grey box
         * with a teak edge. `accent` stays the lamp's own colour on the one
         * kind of furniture that has a lamp in it (a lit stair), for the same
         * "light beats paint" reason a lit fixture is never painted. */
        const fSch = schemeOf(item, type, customSchemes);
        const c = {
          x: item.at[0], y: item.at[1], w, h, p, P, t: theme,
          X: P.X(item.at[0]), Y: P.Y(item.at[1]), W: P.S(w), H: P.S(h),
          fill: fSch ? fSch.fill : colour((type.render && type.render.fill) || '@furnFill', theme, theme.furnFill),
          line: fSch ? fSch.line : colour((type.render && type.render.line) || '@furnLine', theme, theme.furnLine),
          on: fOn,
          state: fSt,
          motion: motion && !plugBound(item),
          accent: fOn ? lampColour(fSt, theme, null) : null,
        };
        const shape = (type.render && type.render.shape) || 'rect';
        c.furnitureType = item.type?.replace(/^furniture\./, '');
        c.relief = !lowDetail;
        if (shape === 'hedge' || shape === 'tree') c.random = Flooring().prng(String(item.id));
        if (shape === 'hedge' && !fSch) {
          c.fill = colour(type.render.fill, theme, '#527e42');
          c.line = colour(type.render.line, theme, '#274d30');
        }
        const target = type.aboveDaylight ? layers.overDaylight : layers.furniture;
        const surface = type.render && type.render.surface;
        if (surface && p.treadFinish) c.surfacePaths = [];
        const furnitureNodes = Shapes().furniture(shape, c);
        if (plugBound(item)) {
          const r = Math.min(8, Math.max(4, Math.min(c.W, c.H) * 0.23));
          furnitureNodes.push(outletBadge(c.X + c.W - Math.min(c.W / 2, r),
            c.Y + Math.min(c.H / 2, r), r, fSt?.state));
        }
        if (c.surfacePaths && c.surfacePaths.length) {
          const built = Flooring().build(flDoc, p.treadFinish, P, {
            bounds: { x0: c.x, y0: c.y, x1: c.x+w, y1: c.y+h }, overrides: p.treadFinishOptions, theme, lowDetail,
          });
          const finishes = [];
          for (const opacity of [...new Set(c.surfacePaths.map(v => v.opacity))]) {
            const d = c.surfacePaths.filter(v => v.opacity === opacity).map(v => v.d).join(' ');
            const clipId = `fpsTread-${item.id}-${opacity}`;
            layers.defs.push({ tag: 'clipPath', attrs: { id: clipId }, children: [{ tag: 'path', attrs: { d } }] });
            const children = [];
            paintSurface(flDoc, p.treadFinish, P, { built, layers, patternIds, warnings,
              d, clipId, base: children, field: children, tag: { itemId: item.id } });
            finishes.push({ tag: 'g', attrs: { opacity }, children });
          }
          // Keep the original scheme frame below the material and all linework above.
          furnitureNodes.splice(1, 0, ...finishes);
        }
        for (const n of furnitureNodes) {
          n.itemId = item.id;
          /* A furniture drawer may already rotate its own details (radial
           * leaves/fronds, for example). Preserve that local transform when
           * rotating the whole item; replacing it made a turned plant collapse
           * all of its leaves back onto one axis. */
          if (p.rot) n.attrs.transform = [`rotate(${p.rot} ${c.X + c.W / 2} ${c.Y + c.H / 2})`, n.attrs.transform].filter(Boolean).join(' ');
          target.push(n);
        }
        if (record) {
          record.items.set(item, {
            key: itemKey, layer: type.aboveDaylight ? 'overDaylight' : 'furniture',
            nodes: furnitureNodes.map(seal),
            defs: layers.defs.slice(itemDefsFrom).map(seal),
            ids: [...patternIds].filter((id) => !itemIdsBefore.has(id)),
            warnings: warnings.slice(itemWarnFrom).map((w) => ({ ...w })),
          });
        }
      } else {
        const ctx = {
          room: roomAt(floor, item.at[0], item.at[1]), darkFloor, night: scrim > 0.08,
          nightness: lightCfg.scrim > 0 ? clamp(scrim / lightCfg.scrim, 0, 1) : 0,
          lightCfg, lampOutput: lampOutputs.get(item), lowDetail, motion, coverage, floor, states, library, share: shares, schemes: customSchemes, flat,
        };
        /* The zone this lamp lights. `item.room` wins over geometry for the
         * same reason it does everywhere else — a pillar-mounted fitting can
         * sit outside the slab it lights. A lamp in no room at all (a garden
         * spike) gets no clip, which is correct: there is no wall to stop it. */
        const zoneRoom = item.room
          ? ((floor.rooms || []).find((r) => r.id === item.room) || null)
          : ctx.room;
        const zoneId = zoneRoom ? (primaryRoom(floor, zoneRoom) || zoneRoom).id : null;
        /* A command is in flight for this marker's entity. The class is added
         * here rather than inside markerNodes because it applies to whatever
         * that type happens to draw — disc, cone, rectangle, a group of blades —
         * and none of them should have to know about it. The glow is left
         * alone: a guess is not light in the room, and flashing a whole room
         * bright for a command that then fails is exactly the lie the
         * confirmation window exists to avoid. */
        /* A light built into this thing (`props.light`) is worked from the same
         * marker, so a command in flight to it pulses the marker too. */
        const kitLight = item.props && typeof item.props.light === 'string' ? item.props.light : null;
        const inFlight = !!opts.pending
          && ((item.entity && opts.pending.has(item.entity)) || (kitLight && opts.pending.has(kitLight)));
        for (const n of markerNodes(item, type, theme, P, states, ctx)) {
          /* A built-in light draws its LIGHT — the halo and the field — and
           * nothing else: its host is the marker, and taps belong to the host. */
          if (item.builtInto && n.layer !== 'glow' && n.layer !== 'light') continue;
          n.itemId = item.builtInto || item.id;
          /* A lamp's field is not drawn where it stands — it is composed with
           * every other light below, into the scrim's mask and the tint. */
          if (n.layer === 'light') {
            lampLights.push({ zoneId: zoneCfg.enabled !== false ? zoneId : null, itemId: item.id, light: n.light });
            continue;
          }
          if (inFlight && n.layer !== 'glow') {
            n.attrs = Object.assign({}, n.attrs, {
              class: [n.attrs && n.attrs.class, 'fps-pending'].filter(Boolean).join(' '),
            });
          }
          /* A node that brought its own clip (a cove, held to its room) keeps
           * it; every other pool is masked to its zone. */
          if (n.layer === 'glow' && zoneId && zoneCfg.enabled !== false && !n.attrs['clip-path']) {
            if (flat) n.attrs['clip-path'] = `url(#fpsZoneClip-${zoneId})`;
            else n.attrs.mask = `url(#fpsZone-${zoneId})`;
          }
          if (n.glowGradient && !glowDefs.has(n.glowGradient.id)) {
            glowDefs.add(n.glowGradient.id);
            layers.defs.push(glowGradientNode(n.glowGradient));
          }
          (n.layer === 'glow' ? layers.glow : layers.markers).push(n);
        }
      }
    }

    /* ---- light, composed ----
     *
     * Every lamp that is on handed back a field, and every lit room a fill.
     * Each is drawn twice from ONE gradient per profile:
     *
     *   cut   black, in the scrim's luminance mask — light takes the night
     *         away, most under the fitting and fading with distance, and
     *         overlapping pools compose to 1 - prod(1 - L), the eye's
     *         saturating sum
     *   tint  the lamp's colour MULTIPLIED over what it lights, in the
     *         lampWash layer: warm lamps warm the floor, a red one reddens it
     *
     * Both are grouped by light zone and the GROUP carries the zone's mask, so
     * a wall stops light exactly and a floor of fifty lamps costs a dozen
     * masks rather than fifty. The cut only matters at night; by day the scrim
     * is gone, and the tint and the halo are what say a lamp is on.
     */
    const allLights = lampLights.concat(fillLights);
    const lightGroups = { cuts: [], tints: [] };
    if (lightCfg.enabled && allLights.length) {
      const nightness = lightCfg.scrim > 0 ? clamp(scrim / lightCfg.scrim, 0, 1) : 0;
      const maxWash = clamp(num(lightCfg.maxWash, 0.92), 0.01, 1);
      const tintK = clamp(num(lightCfg.tint, 0.4), 0, 1) * (0.3 + 0.7 * nightness);
      const hexOf = (c) => (Light().parseColour(c) || [255, 200, 140])
        .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
      /* Each gradient once, by id — the first lamp to ask for a profile
       * sets its stops. `made` keeps them, rounded exactly as the SVG writes
       * them, so `scene.light` draws the same numbers. */
      const made = new Map();
      const gradient = (id, colourHex, stops, scale) => {
        if (made.has(id)) return;
        const rounded = stops.map(([t, a]) => [+(t * 100).toFixed(1), +clamp(a * scale, 0, 1).toFixed(3)]);
        made.set(id, { colour: colourHex, stops: rounded.map(([o, a]) => [+(o / 100).toFixed(4), a]) });
        if (!lightSvg) return;
        layers.defs.push({ tag: 'radialGradient', attrs: { id }, children: rounded.map(([o, a]) => ({
          tag: 'stop', attrs: { offset: `${o}%`, 'stop-color': colourHex, 'stop-opacity': a },
        })) });
      };
      /* A lamp's profile depends only on how far its peak is above the
       * faintest drawn level, so lamps are bucketed by that ratio in ~5% steps
       * and share a gradient. A fill is flat to the room's extent and then
       * fades. */
      const profileOf = (L) => {
        if (L.kind === 'fill') {
          const lv = Math.round(L.level * 60) / 60, ff = Math.round(clamp(L.flat, 0, 0.95) * 20) / 20;
          return { key: `f${Math.round(lv * 60)}-${Math.round(ff * 20)}`,
            stops: [[0, lv], [ff, lv], [ff + (1 - ff) * 0.35, lv * 0.62], [ff + (1 - ff) * 0.7, lv * 0.22], [1, 0]] };
        }
        const k = L.peakFc / Math.max(1e-9, Light().faintestFc(lightCfg));
        /* `lampStops`: how finely a lamp's pool is graded (quality.js: 6, 11,
         * 16); 11 unless a host's quality level says otherwise. */
        return { key: `p${Math.round(Math.log(Math.max(1, k)) * 20)}` };
      };
      const shapeNodes = (L, fill, opacity) => {
        if (L.kind === 'stroke') {
          return L.bands.map((b) => ({ tag: 'path', pts: L.pts, attrs: {
            d: L.d, fill: 'none', stroke: fill, 'stroke-width': b.width, 'stroke-linejoin': 'round',
            opacity: +clamp(b.alpha * opacity, 0, 1).toFixed(3),
          } }));
        }
        if (L.rx === L.ry) return [{ tag: 'circle', attrs: { cx: L.cx, cy: L.cy, r: L.rx, fill, opacity } }];
        return [{ tag: 'ellipse', attrs: {
          cx: L.cx, cy: L.cy, rx: L.rx, ry: L.ry, fill, opacity,
          transform: L.rot ? `rotate(${L.rot} ${L.cx} ${L.cy})` : null,
        } }];
      };
      const cuts = new Map(), tints = new Map();
      const bucket = (map, key) => { if (!map.has(key)) map.set(key, []); return map.get(key); };
      for (const { zoneId, light: L } of allLights) {
        const hex = hexOf(L.colour);
        if (L.kind === 'stroke') {
          const key = zoneCfg.enabled !== false ? `clip:${L.clipRoom}` : 'none';
          bucket(cuts, key).push(...shapeNodes(L, '#000', 1));
          bucket(tints, key).push(...shapeNodes(L, `#${hex}`, tintK / maxWash));
          continue;
        }
        const key = zoneId ? `zone:${zoneId}` : 'none';
        const prof = profileOf(L);
        const fieldId = `fpsField-${prof.key}`;
        const tintId = `fpsTint-${prof.key}-${hex}-${Math.round(tintK * 40)}`;
        // A bank of identical lamps needs one falloff curve per profile.
        if (!made.has(fieldId) || !made.has(tintId)) {
          const stops = prof.stops || Light().fieldStops(L.peakFc, L.throwFt, L.reachFt, lightCfg, opts.lampStops);
          gradient(fieldId, '#000', stops, 1);
          /* The tint follows the light steeply, so colour gathers under the
           * fitting rather than staining everything the faint edge reaches. */
          gradient(tintId, `#${hex}`, stops.map(([t, a]) => [t, tintK * Math.pow(a / maxWash, 1.6)]), 1);
        }
        bucket(cuts, key).push(...shapeNodes(L, `url(#${fieldId})`, 1));
        bucket(tints, key).push(...shapeNodes(L, `url(#${tintId})`, 1));
      }
      const held = (key) => (key.startsWith('zone:') ? { mask: `url(#fpsZone-${key.slice(5)})` }
        : key.startsWith('clip:') ? { 'clip-path': `url(#fpsClip-${key.slice(5)})` } : {});
      /* On the page a flat plan holds a zone with its clip; the scrim's own
       * mask keeps the exact one (and so does the light canvas). */
      const heldInPage = (key) => (flat && key.startsWith('zone:')
        ? { 'clip-path': `url(#fpsZoneClip-${key.slice(5)})` } : held(key));
      const tintOf = (kids) => (flat ? kids.map((n) => Object.assign({}, n, {
        attrs: Object.assign({}, n.attrs, { opacity: +(num(n.attrs.opacity, 1) * FLAT_WASH.tint).toFixed(3) }),
      })) : kids);
      if (layers.scrim.length && lightSvg) {
        layers.defs.push({
          tag: 'mask', attrs: { id: 'fpsLit', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height },
          children: [{ tag: 'rect', attrs: { x: 0, y: 0, width, height, fill: '#fff' } }]
            .concat([...cuts].map(([key, kids]) => ({ tag: 'g', attrs: held(key), children: kids }))),
        });
        layers.scrim[0].attrs.mask = 'url(#fpsLit)';
      }
      if (tintK > 0.004 && lightSvg) {
        for (const [key, kids] of tints) {
          layers.lampWash.push({ tag: 'g', attrs: Object.assign({ 'mix-blend-mode': blendOf('multiply'), 'pointer-events': 'none' }, heldInPage(key)), children: tintOf(kids) });
        }
      }
      if (lightData) {
        /* The same groups as data: what holds each (the zone's exact mask,
         * its solid outline, a room's outline, or nothing) and its shapes. */
        const shapeOf = (n) => {
          const a = n.attrs;
          if (n.tag === 'path') return { kind: 'band', pts: n.pts, width: a['stroke-width'], colour: hexColour(a.stroke), opacity: num(a.opacity, 1) };
          const g = /^url\(#(.+)\)$/.exec(a.fill || '');
          const grad = g ? made.get(g[1]) : null;
          const rot = /^rotate\(([-\d.e]+)/.exec(a.transform || '');
          return { kind: 'field', cx: a.cx, cy: a.cy, rx: a.r !== undefined ? a.r : a.rx, ry: a.r !== undefined ? a.r : a.ry,
            rot: rot ? Number(rot[1]) : 0, colour: hexColour(grad ? grad.colour : a.fill), stops: grad ? grad.stops : [[0, 1], [1, 1]],
            opacity: num(a.opacity, 1) };
        };
        const holdOf = (key, inPage) => (key.startsWith('zone:') ? { hold: inPage && flat ? 'solid' : 'mask', zone: key.slice(5) }
          : key.startsWith('clip:') ? { hold: 'room', room: key.slice(5) } : { hold: null });
        lightGroups.cuts = [...cuts].map(([key, kids]) => Object.assign(holdOf(key, false), { shapes: kids.map(shapeOf) }));
        lightGroups.tints = tintK > 0.004
          ? [...tints].map(([key, kids]) => Object.assign(holdOf(key, true), { shapes: tintOf(kids).map(shapeOf) })) : [];
      }
    }

    /* ---- room labels and chips ----
     *
     * A room's name, and how much of it is on. The count is the thing you
     * actually read from across a room — "3/8" tells you the state of a whole
     * room at a glance, which is the entire argument for a floor plan over a
     * list.
     *
     * It is suppressed in three cases, each for its own reason:
     *
     *   one lamp      "0/1" and "1/1" are the only two states it could show,
     *                 and the marker beside it already says which.
     *   ganged        the lamps share one physical switch, so "1 of 2" is not
     *                 a state they can be in. Claiming otherwise is a lie
     *                 about the wiring.
     *   named rooms   `chips.hideRooms` — a bath or a balcony whose lamps are
     *                 always used together, where the number is just noise.
     */
    const chipCfg = Object.assign(
      { show: true, counts: true, hideWhenAtMost: 1, hideRooms: [], style: 'pill' },
      project.chips || {},
    );
    /* Everything the label has to keep off, as circles in screen space.
     *
     * Built once for the floor rather than per room, and deliberately WITHOUT
     * asking which room each marker belongs to: a collision is a fact about
     * pixels, and a ceiling fan hung near a doorway overlaps the label next
     * door just as badly as its own. `markerRadius` is the same function the
     * canvas draws and hit-tests from, so the label dodges what is actually
     * on screen rather than an estimate of it. */
    const labelBlockers = [];
    for (const item of floor.items || []) {
      const t = resolveType(library, item);
      if (!t) continue;
      const [ix, iy] = item.at || [0, 0];
      /* Furniture has a real footprint and its `at` is the TOP-LEFT corner, so
       * it blocks as the rectangle it actually covers. Treating it as a circle
       * of radius w/2 — which is what a marker is — made a sofa block a
       * quarter of the room and left dense rooms with nowhere to put a label
       * at all. A marker's `at` is its centre and a disc is what it draws. */
      if (item.kind === 'furniture') {
        const p = item.props || {};
        const d = t.defaults || {};
        const fw = P.S(num(p.w, num(d.w, 2))), fh = P.S(num(p.h, num(d.h, 2)));
        labelBlockers.push({
          rect: true, weight: 1,
          x: P.X(ix) + fw / 2, y: P.Y(iy) + fh / 2, w: fw, h: fh,
        });
      } else {
        const r = markerRadius(item, t, P);
        /* A marker sitting under a name is the thing that actually looks
         * broken — a fan especially — so it costs more than furniture does. */
        labelBlockers.push({ rect: false, weight: 6, x: P.X(ix), y: P.Y(iy), r });
      }
    }
    /* Area of overlap, not a yes/no: in a fully furnished room nothing is
     * completely clear, and "least covered" is a far better answer than
     * "give up and sit on the ceiling fan". */
    const overlap = (x, y, w, h, b) => {
      const bw = b.rect ? b.w : b.r * 2;
      const bh = b.rect ? b.h : b.r * 2;
      const ox = Math.min(x + w / 2, b.x + bw / 2) - Math.max(x - w / 2, b.x - bw / 2);
      const oy = Math.min(y + h / 2, b.y + bh / 2) - Math.max(y - h / 2, b.y - bh / 2);
      return ox > 0 && oy > 0 ? ox * oy * b.weight : 0;
    };

    const chipHits = [];
    const hostWidth = num(opts.labelViewport, 0);
    const fitScale = hostWidth > 0 && hostWidth < 900 ? clamp(width * 0.72 / hostWidth, 1, 2.8) : 1;
    for (const room of floor.rooms || []) {
      if (room.noLabel || room.part_of || chipCfg.show === false) continue;
      const name = (room.name || room.id).toUpperCase();
      const lvl = roomLevels.get(room.id) || { on: 0, total: 0 };
      /* `showCount` is the room's own answer and beats the house's rules of
       * thumb in BOTH directions. It used to be read only as a veto, so a room
       * with one lamp — or a house that had switched counts off wholesale —
       * had no way to ask for its count back; the nearer layer wins everywhere
       * else in this model and there was no reason for this to be different.
       * A ganged room still never shows one: tapping either lamp switches
       * both, so "1 of 2 on" is a state that room cannot be in. */
      const forced = room.showCount === true;
      const showCount = room.showCount !== false && !room.ganged && (forced || (
        chipCfg.counts !== false
        && lvl.total > num(chipCfg.hideWhenAtMost, 1)
        && !(chipCfg.hideRooms || []).includes(room.id)));
      const count = showCount ? `${lvl.on}/${lvl.total}` : '';

      /* Sized from the text rather than measured, because there is no text
       * metrics API that works in Node, the browser and an exported file
       * alike. 6.2px per character at 11px is close enough that the pill never
       * clips, and a little slack looks deliberate. */
      const baseCount = count ? count.length * 6.6 + 10 : 0;
      const baseWidth = name.length * 6.2 + baseCount + 18;
      let scale = clamp(num(room.chip_scale, 1), 0.25, 4);
      const autoSize = fitScale > 1 && scale === 1 && !room.chip_at && !room.chip_rotate;
      if (autoSize) {
        const [, , bw, bh] = roomBBox(room);
        scale = Math.max(1, Math.min(fitScale, P.S(bw - 0.8) / baseWidth, P.S(bh - 1) / 18));
      }

      /* Where the name sits.
       *
       * The centroid is the right answer for an empty room and the wrong one
       * for a real house: a ceiling fan, a pendant or a chandelier is almost
       * always AT the middle of the room, which is exactly where the label
       * wants to be — so the label was drawn on top of the fan.
       *
       * `chip_at` still wins outright. A position someone set by hand is a
       * decision, not a starting point, and second-guessing it would make the
       * control useless. Otherwise the label takes the centroid when it is
       * clear and the first clear rung of a FIXED ladder of offsets when it is
       * not — vertical first because a name reads better above or below a
       * marker than beside it, then horizontal, then diagonal, at increasing
       * distance. Fixed and ordered, never random or nearest-fit, so the same
       * plan renders identically every time and the exported SVG matches what
       * the editor drew.
       *
       * If nothing is clear it falls back to the centroid, which is exactly
       * what it did before — a crowded room is no worse off than it was. */
      const centre = room.chip_at || roomCentroid(room);
      const place = size => {
        const w = baseWidth * size, h = 18 * size;
        /* Searched in FEET and projected per candidate, so the room test is the
         * same `pointInRoom` the rest of this file uses. */
        const halfFt = (w / 2) * (autoSize && size > 1 ? 1 : 0.9) / (P.ppf || 22);
        const halfHeight = h / (2 * (P.ppf || 22)) + 0.48;
        const insideRoom = (fx, fy) => pointInRoom(room, fx, fy)
          /* Both ends, not just the middle: a pill reaching out through the
           * wall of a narrow room reads as a mistake. */
          && pointInRoom(room, fx - halfFt, fy)
          && pointInRoom(room, fx + halfFt, fy)
          && pointInRoom(room, fx, fy - halfHeight)
          && pointInRoom(room, fx, fy + halfHeight);
        const cost = (fx, fy) => {
          const px = P.X(fx), py = P.Y(fy);
          let sum = 0;
          for (const b of labelBlockers) {
            const amount = overlap(px, py, w, h, b);
            if (autoSize && size > 1 && !b.rect && amount) return Infinity;
            sum += amount;
          }
          return sum;
        };

        let best = null;
        const consider = (fx, fy) => {
          if (best && best.cost === 0) return;
          if (!insideRoom(fx, fy)) return;
          const c = cost(fx, fy);
          if (!best || c < best.cost) best = { at: [fx, fy], cost: c };
        };
        consider(centre[0], centre[1]);
        /* A fixed, ordered ladder: vertical first because a name reads better
         * above or below a marker than beside it, then horizontal, then
         * diagonal, widening. Ordered rather than nearest-fit so the same plan
         * renders identically every time — ties keep the earliest rung, and the
         * centroid is rung zero, so an empty room never moves its label. */
        for (let ring = 1; ring <= 6 && !(best && best.cost === 0); ring++) {
          const d = 1.2 * ring;
          for (const [dx, dy] of [[0, -d], [0, d], [-d, 0], [d, 0], [-d, -d], [d, -d], [-d, d], [d, d]]) {
            consider(centre[0] + dx, centre[1] + dy);
          }
        }
        return best && Number.isFinite(best.cost) ? best.at : null;
      };
      let at = room.chip_at || place(scale);
      // A bigger badge must never cover a switch. If a room is too
      // crowded, try an intermediate size and then the designed size.
      if (autoSize && !at && scale > 1) {
        scale = (1 + scale) / 2;
        at = place(scale);
        if (!at) { scale = 1; at = place(scale); }
      }
      at = at || centre;
      const wCount = baseCount * scale, w = baseWidth * scale, h = 18 * scale;
      const cx = P.X(at[0]), cy = P.Y(at[1]);

      const rot = room.chip_rotate ? `rotate(${room.chip_rotate} ${cx} ${cy})` : undefined;

      /* The chip's own box, handed back so a consumer can make it separately
       * tappable. It is recorded HERE rather than recomputed, because where the
       * chip ended up is the output of the whole placement ladder above — a
       * second implementation would put the tap target somewhere the label is
       * not. `openOn.chipTap` and `openOn.floorTap` are the reason it exists:
       * without a chip target they were indistinguishable, since one room
       * polygon covered the label and the floor alike. */
      chipHits.push({ roomId: (primaryRoom(floor, room) || room).id, x: cx - w / 2, y: cy - h / 2, width: w, height: h, rot });

      if (chipCfg.style === 'pill') {
        layers.labels.push({
          tag: 'rect', roomId: room.id,
          attrs: {
            x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: h / 2,
            fill: theme.chipBg, stroke: theme.chipBorder, 'stroke-width': 1,
            opacity: 0.86, 'pointer-events': 'none', transform: rot,
          },
        });
      }
      const inkFill = chipCfg.style === 'pill'
        ? theme.chipInk
        : (darkFloor ? theme.chipInk : theme.roomLabel);
      layers.labels.push({
        tag: 'text', text: name, roomId: room.id,
        attrs: Object.assign({
          x: cx - (wCount ? wCount / 2 : 0), y: cy + 4 * scale, 'font-size': 11 * scale, 'font-weight': 600,
          'text-anchor': 'middle', fill: inkFill, 'pointer-events': 'none', transform: rot,
        }, chipCfg.style === 'pill' ? {} : {
          stroke: theme.roomLabelHalo, 'stroke-width': 3 * scale, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
        }),
      });
      if (count) {
        /* The lamp colour alone often has poor contrast against white.
         * Use it as a status field behind the count, with the label ink
         * carrying the numbers in both states. */
        if (chipCfg.style === 'pill') layers.labels.push({
          tag: 'rect', roomId: room.id, attrs: {
            x: cx + w / 2 - wCount - 4 * scale, y: cy - h / 2 + 2 * scale,
            width: wCount + 2 * scale, height: h - 4 * scale, rx: h / 2 - 2 * scale,
            fill: lvl.on ? theme.lampRim : theme.chipBorder, opacity: lvl.on ? 0.47 : 0.3,
            'pointer-events': 'none', transform: rot,
          },
        });
        layers.labels.push({
          tag: 'text', text: count, roomId: room.id,
          attrs: {
            x: cx + w / 2 - wCount / 2 - 3 * scale, y: cy + 4 * scale, 'font-size': 10.5 * scale, 'font-weight': 700,
            'text-anchor': 'middle', 'pointer-events': 'none', transform: rot,
            fill: chipCfg.style === 'pill' ? theme.chipInk : (lvl.on ? theme.lampRim : theme.roomLabel),
          },
        });
      }
    }

    /* ---- compass ----
     *
     * Optional, and drawn from the ONE place the plan's rotation lives —
     * `sun.screenUpBearing`, the compass bearing that points up the screen. It
     * is the same number the daylight model turns openings against, so the
     * needle and the beams can never disagree about which way the house faces.
     *
     * It appears whenever the sun is on, because a daylit plan without a north
     * mark asks the reader to take the lighting on trust; `project.compass.show`
     * forces it either way. Deliberately in the labels layer: it is chrome about
     * the drawing, not part of it. */
    const compassCfg = project.compass || {};
    const showCompass = compassCfg.show === true
      || (compassCfg.show !== false && sunCfg.enabled && isFinite(num(sunCfg.screenUpBearing, NaN)));
    if (showCompass) {
      const bearing = num(sunCfg.screenUpBearing, 0);
      const r = 15;
      const cx = width - r - 16, cy = height - r - 16;
      /* North sits `bearing` degrees anticlockwise of screen-up: if east points
       * up (bearing 90) then north points left. */
      const a = (-bearing) * RAD;
      const nx = cx + Math.sin(a) * r * 0.72, ny = cy - Math.cos(a) * r * 0.72;
      const tailX = cx - Math.sin(a) * r * 0.72, tailY = cy + Math.cos(a) * r * 0.72;
      layers.labels.push({ tag: 'circle', attrs: { cx, cy, r, fill: theme.sheet, opacity: 0.72, stroke: theme.wallThin, 'stroke-width': 1, 'pointer-events': 'none' } });
      layers.labels.push({ tag: 'line', attrs: { x1: tailX, y1: tailY, x2: nx, y2: ny, stroke: theme.wallThin, 'stroke-width': 1.4, 'pointer-events': 'none' } });
      layers.labels.push({ tag: 'circle', attrs: { cx: nx, cy: ny, r: 2.6, fill: theme.lampRim || theme.wallThick, 'pointer-events': 'none' } });
      layers.labels.push({
        tag: 'text', text: 'N',
        attrs: {
          x: nx, y: ny - 4.5, 'font-size': 8.5, 'font-weight': 700, 'text-anchor': 'middle',
          fill: theme.roomLabel, 'pointer-events': 'none',
        },
      });
    }

    /* ---- grid, last so it can sit under everything but above the sheet ----
     *
     * The grid colour is picked to read on the pale sheet. Drawn at that
     * colour OVER a dark material — bare soil, black granite, a charcoal deck
     * — it stops being a guide and becomes the strongest thing on that floor:
     * a pale continuous lattice at one-foot centres, which is a drawing of
     * brickwork. Thinning it to 0.35/0.6 was not enough, because the problem
     * is not how strong the line is, it is that a pale line is a bigger step
     * away from dark earth than from a near-white sheet however faint you
     * make it. One opacity cannot serve both grounds.
     *
     * So the grid is drawn TWICE, and the layer order does the deciding.
     *
     *   gridUnder  under the flooring, at the strength the grid always had.
     *              An opaque floor hides it completely — measured, not
     *              assumed: over patterned soil it moves the pixels by zero —
     *              so what survives is the bare sheet, which is exactly where
     *              the grid is the only thing there is to measure against.
     *   grid       over the flooring, DASHED. Brickwork is continuous mortar
     *              enclosing cells; a broken line encloses nothing, so this
     *              still says "one foot, and here is square" without ruling
     *              the floor into courses.
     *
     * The dashes are in plan units, so they shrink with the plan: zoomed out
     * they average into a line about a tenth the weight of the old solid one
     * and the material wins outright, and zoomed in — which is when you are
     * actually placing something against them — they resolve into a legible
     * dotted guide. That is the right way round.
     *
     * Costs one extra <line> per grid line, in the editor only: the dashboard
     * card never asks for a grid. */
    if (opts.grid && opts.grid.show) {
      const step = num(opts.grid.size, 1);
      const line = (major, attrs) => {
        const stroke = major ? theme.gridLineStrong : theme.gridLine;
        layers.gridUnder.push({ tag: 'line', attrs: Object.assign({
          stroke, 'stroke-width': major ? 1 : 0.6, opacity: major ? 0.6 : 0.35,
        }, attrs) });
        layers.grid.push({ tag: 'line', attrs: Object.assign({
          stroke, 'stroke-width': major ? 1 : 0.6, opacity: major ? 0.7 : 0.45,
          'stroke-dasharray': major ? '2 6' : '1.5 6.5',
        }, attrs) });
      };
      for (let gx = 0; gx <= ext.w + 1e-6; gx += step) {
        line(Math.abs(gx % 5) < 1e-6, { x1: P.X(gx), y1: P.Y(0), x2: P.X(gx), y2: P.Y(ext.h) });
      }
      for (let gy = 0; gy <= ext.h + 1e-6; gy += step) {
        line(Math.abs(gy % 5) < 1e-6, { x1: P.X(0), y1: P.Y(gy), x2: P.X(ext.w), y2: P.Y(gy) });
      }
    }

    // Review pins are explicitly requested by the editor. Card/SVG callers
    // never opt in, including callers rendering an editable project export.
    if (opts.annotations === true) {
      order.push('annotations');
      layers.annotations = [];
      const scale = opts.annotationScale || 1;
      (floor.annotations || []).forEach((note, i) => {
        if (!Array.isArray(note.at) || !note.at.every(Number.isFinite)) return;
        const x = P.X(note.at[0]), y = P.Y(note.at[1]);
        const ink = theme.annotationInk || '#ffffff', pin = theme.annotationPin || '#945318';
        layers.annotations.push({ tag: 'circle', attrs: { cx: x, cy: y, r: 11 * scale, fill: note.status === 'done' ? ink : pin, stroke: pin, 'stroke-width': 2 } });
        layers.annotations.push({ tag: 'text', attrs: { x, y: y + 4 * scale, 'text-anchor': 'middle', 'font-size': 11 * scale, 'font-weight': 700, fill: note.status === 'done' ? pin : ink }, text: String(i + 1) });
      });
    }

    /* The night and the lamps' light as data, for a canvas (`opts.light`).
     * Everything is in scene units, already projected. Outlines are point
     * lists wound one way, so a union of rooms never cancels out. */
    let light;
    if (lightData) {
      const ptsOf = (r) => wound(roomPoints(r).map((p) => [P.X(p[0]), P.Y(p[1])]));
      const zones = {}, rooms = {};
      const need = (g) => {
        if (g.zone && !zones[g.zone]) {
          const z = zoneShapes.get(g.zone);
          if (!z) { g.hold = null; delete g.zone; return; }
          zones[g.zone] = {
            solid: z.partRooms.map(ptsOf),
            lobes: z.fades.map((f) => ({
              cx: P.X(f.cx), cy: P.Y(f.cy), rx: P.S(f.along), ry: P.S(f.across), rot: f.deg || 0, stops: ZONE_FADE,
              clip: f.rooms && f.rooms.length
                ? (floor.rooms || []).filter((r) => f.rooms.includes((primaryRoom(floor, r) || r).id)).map(ptsOf) : null,
            })),
          };
        }
        if (g.room && !rooms[g.room]) {
          const r = (floor.rooms || []).find((x) => x.id === g.room);
          rooms[g.room] = r ? ptsOf(r) : [];
        }
      };
      /* Daylight: the patches, the even fills and the softened side light,
       * in the order the SVG draws them, read off its nodes. */
      const dayItems = [];
      for (const n of layers.daylight) {
        const d = n.day;
        if (!d) continue;
        const opacity = num(n.attrs.opacity, 1);
        /* A theme colour's own alpha goes into the opacity, as the SVG's fill
         * applies it, and the colour itself is opaque. */
        if (d.kind === 'patch') dayItems.push({ kind: 'patch', pts: d.pts, room: d.room, colour: hexColour(d.colour), opacity: opacity * alphaOf(d.colour), fade: d.fade });
        else if (d.kind === 'fill') dayItems.push({ kind: 'fill', polys: d.polys, colour: hexColour(d.colour), opacity: opacity * alphaOf(d.colour) });
        else if (d.kind === 'soft') {
          dayItems.push({ kind: 'soft', softPx: d.softPx, groups: (n.children || []).filter((c) => c.day).map((c) => ({
            hold: flat ? 'solid' : 'mask', zone: c.day.zone,
            shapes: [{ kind: 'quad', pts: c.day.pts, colour: hexColour(c.day.colour), stops: c.day.stops, from: c.day.from, to: c.day.to,
              opacity: num(c.attrs.opacity, 1) * alphaOf(c.day.colour) }],
          })) });
        }
      }
      for (const it of dayItems) {
        if (it.kind === 'patch') need({ room: it.room });
        if (it.kind === 'soft') it.groups.forEach(need);
      }
      lightGroups.cuts.forEach(need);
      lightGroups.tints.forEach(need);
      light = {
        width, height, compositing: flat ? 'flat' : 'blend',
        /* A theme's night colour may carry its own alpha (rgba); the SVG
         * multiplies it into the rect's opacity, so the strength does too. */
        night: scrim > 0.005 ? (() => {
          const c = colour('@nightScrim', theme, '#060a14');
          return { colour: hexColour(c), strength: scrim * alphaOf(c) };
        })() : null,
        cuts: lightGroups.cuts, spill: spillData, tints: lightGroups.tints, zones, rooms,
        day: dayItems.length ? { items: dayItems } : null,
      };
    }
    /* Drawn by the canvas instead: the daylight layer and the definitions
     * only it used leave the SVG. */
    if (!lightSvg && layers.daylight.length) {
      const drop = new Set(defsFor(layers.defs, [layers.daylight]).map((d) => (d.attrs || {}).id).filter(Boolean));
      const keep = new Set(defsFor(layers.defs, order.filter((k) => k !== 'daylight').map((k) => layers[k] || [])).map((d) => (d.attrs || {}).id).filter(Boolean));
      layers.defs = layers.defs.filter((d) => !(d.attrs && d.attrs.id && drop.has(d.attrs.id) && !keep.has(d.attrs.id)));
      layers.daylight = [];
    }

    /* roomLevels is handed back rather than kept private because the control
     * surfaces and the dashboard glance cards all want to say "3 of 8 lights,
     * 62% lit" about the same room, and recomputing it in three places is how
     * three slightly different answers appear on one screen. */
    const built = {
      light,
      width, height, projector: P, order, layers, chips: chipHits,
      sun: sunScene, sunConfig: sunCfg, darkFloor, warnings,
      lighting: lightCfg, scrim, motion,
      roomLevels: Object.fromEntries(roomLevels),
    };
    /* Not enumerable, so it is in no serialisation and no copy of the scene. */
    if (record) Object.defineProperty(built, REUSE, { value: record });
    /* Each wall as drawn — its line, body, type and the rooms that share it —
     * for anything that asks what the walls ARE rather than what they look
     * like. Not enumerable, for the same reason as the reuse record. */
    Object.defineProperty(built, 'walls', { get: wallList });
    return built;
  }

  /* ------------------------------------------------------- hit targets */

  /* Invisible tap targets, one per item / opening / room.
   *
   * Lives here rather than in the editor because the dashboard card needs the
   * identical geometry: the whole point of a tap radius is that what is easy to
   * grab while drawing is easy to tap on the finished plan, and two copies of
   * this drift the first time a type's `tap` changes. A marker's tap circle
   * (r ~ 17) is deliberately much larger than its visible disc (r ~ 8.5).
   *
   * `target` says what a backend should do with it: 'item', 'opening', 'room'.
   * Rooms come last so a marker standing on one still wins the tap. */
  /* Tap targets, emitted BACK TO FRONT.
   *
   * The consumer appends these to one group in order, and an SVG pointer event
   * goes to the LAST matching sibling — so whatever is emitted last is what you
   * actually hit. Rooms used to come last, which meant a room's own shape sat on
   * top of every marker inside it and a tap on a lamp opened the room sheet
   * instead of switching the lamp. Rooms first, then openings, then items.
   *
   * Items are then sorted largest-first among themselves, so a small marker
   * standing on a big one — a tank sensor on its tank, a spot over a solar
   * array — stays reachable. Ordering by area rather than by declaration order
   * means it holds however the plan was drawn.
   */
  function hitTargets(floor, library, P, states, chips, opts) {
    return withGeometry(() => hitTargetsOf(floor, library, P, states, chips, opts));
  }

  function hitTargetsOf(floor, library, P, states, chips, opts) {
    const out = [];
    /* `roomStroke` widens a room's target to include the wall drawn on its
     * edge, so clicking the wall selects the room it belongs to — a wall is not
     * a separate object, it is this polygon's edge. The editor wants that; the
     * card does not, because there a stray tap just outside a room would open
     * its popup. Off unless asked for, so the card is unchanged. */
    const roomStroke = (opts && opts.roomStroke) || 0;
    for (const room of floor.rooms || []) {
      out.push({
        target: 'room', id: (primaryRoom(floor, room) || room).id, tag: 'path',
        attrs: Object.assign(
          { d: roomPoints(room).map((pt, i) => `${i ? 'L' : 'M'} ${P.X(pt[0])} ${P.Y(pt[1])}`).join(' ') + ' Z' },
          roomStroke ? { stroke: 'transparent', 'stroke-width': roomStroke } : {},
        ),
      });
    }
    /* The name chip, if the caller handed back where build() put it. After the
     * room and before everything else: a tap on the label is a tap on the
     * label rather than on the floor under it, and a marker still wins over
     * both. Optional because the editor hit-tests without a scene in hand. */
    const chipIndex = out.length, decor = [];
    for (const c of chips || []) {
      out.push({
        target: 'chip', id: c.roomId, tag: 'rect',
        attrs: { x: c.x, y: c.y, width: c.width, height: c.height, rx: c.height / 2, transform: c.rot || null },
      });
    }
    for (const op of floor.openings || []) {
      const room = (floor.rooms || []).find((r) => r.id === op.room);
      if (!room) continue;
      const edge = openingEdgeOf(room, op);
      if (!edge) continue;
      const at = num(op.at, 0), w = num(op.w, 2.5);
      const a = pointOn(edge, at), b = pointOn(edge, at + w);
      out.push({
        target: 'opening', id: op.id, tag: 'line',
        attrs: { x1: P.X(a[0]), y1: P.Y(a[1]), x2: P.X(b[0]), y2: P.Y(b[1]), 'stroke-width': 14, stroke: 'transparent' },
      });
    }
    const items = [];
    for (const item of floor.items || []) {
      const t = resolveType(library, item) || {};
      const d = t.defaults || {}, p = item.props || {};
      /* An explicit tap rectangle, in feet, for a marker that stands for
       * something far bigger than its own disc — a solar array, a water tank.
       * A 17px circle on a ten-foot array is a target you have to hunt for. */
      /* `tapAreas: false` is the editor's: there a tap area covering a whole
       * array would stand in front of the array itself, so the marker is
       * picked by what it draws and the furniture under it stays reachable. */
      if ((!opts || opts.tapAreas !== false)
        && Array.isArray(p.hitRect) && p.hitRect.length === 4 && p.hitRect.every((v) => typeof v === "number" && Number.isFinite(v))) {
        const [hx, hy, hw, hh] = p.hitRect;
        items.push({ target: 'item', id: item.id, tag: 'rect', area: Math.abs(hw * hh), attrs: {
          x: P.X(hx), y: P.Y(hy), width: P.S(Math.abs(hw)), height: P.S(Math.abs(hh)),
        } });
        continue;
      }
      if ((t.render || {}).shape === 'label') {
        const st = item.entity && states ? states[item.entity] : null;
        const text = labelText(p.template || d.template, st, item);
        const m = labelMetrics(item, t, text);
        const cx = P.X(item.at[0]), cy = P.Y(item.at[1]);
        const facing = num(p.rot, num(d.rot, 0));
        items.push({ target: 'item', id: item.id, tag: 'rect', area: m.width * m.height, attrs: {
          x: cx - m.width / 2, y: cy - m.height / 2, width: m.width, height: m.height,
          transform: facing ? `rotate(${facing} ${cx} ${cy})` : null,
        } });
      } else if ((item.kind || t.kind) === 'furniture') {
        const w = num(p.w, num(d.w, 3)), h = num(p.h, num(d.h, 3));
        const fx = P.X(item.at[0]), fy = P.Y(item.at[1]);
        const fw = P.S(w), fh = P.S(h);
        const frot = num(p.rot, num(d.rot, 0));
        // The dashboard may put a name on top of a rug or table. Leave
        // the editor's selection order alone and keep bound devices above.
        const targets = opts?.furnitureBelowChips && !item.entity ? decor : items;
        targets.push({ target: 'item', id: item.id, tag: 'rect', area: fw * fh, attrs: {
          x: fx, y: fy, width: fw, height: fh,
          /* Furniture turns about its middle, and its target has to turn with
           * it — a rotated sofa was hit by its unrotated bounding box. */
          transform: frot ? `rotate(${frot} ${fx + fw / 2} ${fy + fh / 2})` : null,
        } });
      } else if ((t.render || {}).shape === 'perimeter') {
        /* A cove is a STROKE around the room's outline, not a dot in the middle
         * of it. Its target used to be a 17px circle at `item.at`, so the strip
         * you can see was not the thing you could click and the circle itself
         * sat under whatever furniture was placed later. Hit the line that is
         * actually drawn.
         *
         * The room is resolved the same way the lamp's own light zone resolves
         * it — `item.room` first, then geometry — because a cove marker is
         * explicitly allowed to sit outside the slab it lights. */
        const cRoom = item.room
          ? ((floor.rooms || []).find((r) => r.id === item.room) || null)
          : roomAt(floor, item.at[0], item.at[1]);
        const pts = cRoom ? insetPolygon(roomPoints(cRoom), num(p.inset, num(d.inset, 1))) : null;
        if (pts && pts.length) {
          /* `outline` says this target is its STROKE, not its interior — the
           * consumer has to know, because a CSS rule setting `fill` on every
           * hit shape beats the attribute and would quietly make the whole
           * room a cove target. Ranked by the length of the run rather than by
           * the area it encloses, so a cove around a big room still loses to a
           * lamp standing inside it. */
          const ring = pts.reduce((n, pt, i) => n + Math.hypot(pt[0] - pts[(i + 1) % pts.length][0], pt[1] - pts[(i + 1) % pts.length][1]), 0);
          items.push({ target: 'item', id: item.id, tag: 'path', outline: true, area: ring * P.ppf * 12, attrs: {
            d: pts.map((pt, i) => `${i ? 'L' : 'M'} ${P.X(pt[0])} ${P.Y(pt[1])}`).join(' ') + ' Z',
            fill: 'none', stroke: 'transparent', 'stroke-width': 12,
            /* The RING only. The card's hit layer is `pointer-events: all`,
             * which hit-tests a shape's fill whether or not it is painted —
             * so the whole room inside a cove was the cove's target, and no
             * tap on that room ever reached the room (user, 2026-09-13). */
            'pointer-events': 'stroke',
          } });
        } else {
          const r = num(t.render && t.render.tap, 17);
          items.push({ target: 'item', id: item.id, tag: 'circle', area: Math.PI * r * r, attrs: { cx: P.X(item.at[0]), cy: P.Y(item.at[1]), r } });
        }
      } else if ((t.render || {}).shape === 'line') {
        /* A strip is the run it draws, not a radius derived from its physical
         * length. That old fallback turned a four-foot strip into a huge disc
         * covering nearby furniture and rooms. Both editor and card now hit
         * the shared line geometry. */
        const len = num(p.len, num(d.len, num(t.render && t.render.len, 4)));
        const rot = num(p.rot, num(d.rot, 0)) * RAD;
        const hx = Math.cos(rot) * len / 2, hy = Math.sin(rot) * len / 2;
        const x1 = P.X(item.at[0] - hx), y1 = P.Y(item.at[1] - hy);
        const x2 = P.X(item.at[0] + hx), y2 = P.Y(item.at[1] + hy);
        const tap = Math.max(10, num(t.render && t.render.tap, 16));
        items.push({ target: 'item', id: item.id, tag: 'line', outline: true,
          area: Math.hypot(x2 - x1, y2 - y1) * tap,
          attrs: { x1, y1, x2, y2, stroke: 'transparent', 'stroke-width': tap, 'stroke-linecap': 'round', 'pointer-events': 'stroke' } });
      } else if ((t.render || {}).resize2) {
        /* Two axes means the footprint is a BOX, and a circle round it would
         * hand a slim board a target several times its own depth — which on a
         * plan is the wall behind it and whatever else is standing there. It
         * turns with the marker, so a board on a side wall is hit where it is
         * drawn. */
        const e = markerExtent(item, t, P);
        const tapR = num(t.render && t.render.tap, 17);
        const hw = Math.max(tapR, e.rx), hh = Math.max(tapR / 2, e.ry);
        const mx = P.X(item.at[0]), my = P.Y(item.at[1]);
        const mrot = num(p.rot, num(d.rot, 0));
        items.push({ target: 'item', id: item.id, tag: 'rect', area: hw * hh * 4, attrs: {
          x: mx - hw, y: my - hh, width: hw * 2, height: hh * 2,
          transform: mrot ? `rotate(${mrot} ${mx} ${my})` : null,
        } });
      } else {
        /* `markerRadius` is how big the thing is DRAWN — a resized signage
         * board is feet wide, and a fixed 17px circle at its centre made most
         * of it unclickable. Never smaller than the type's tap radius, so a
         * deliberately tiny marker stays reachable on a touch screen. */
        const r = Math.max(num(t.render && t.render.tap, 17), markerRadius(item, t, P));
        items.push({ target: 'item', id: item.id, tag: 'circle', area: Math.PI * r * r, attrs: { cx: P.X(item.at[0]), cy: P.Y(item.at[1]), r } });
      }
    }
    /* Biggest first, so the smallest thing under the finger is on top and wins.
     * Ties keep their declaration order, which keeps the output stable. */
    if (decor.length) {
      decor.sort((a, b) => b.area - a.area);
      for (const it of decor) delete it.area;
      out.splice(chipIndex, 0, ...decor);
    }
    items.sort((a, b) => b.area - a.area);
    for (const it of items) { delete it.area; out.push(it); }
    return out;
  }

  /* -------------------------------------------------- SVG string (export) */

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* Properties that only work as CSS. `mix-blend-mode` written as an attribute
   * is silently ignored by browsers, so every "screen" wash in the plan used to
   * paint as a plain translucent veil — flat boxes over the floor. Serialisers
   * move these into `style`. */
  const STYLE_ONLY = new Set(['mix-blend-mode', 'isolation']);

  /* A frozen node cannot change, so its markup is made once. The nodes that
   * are frozen are the ones shared between scenes — kept flooring (see
   * flooring.js) and the static layers a dashboard reuses — which are most of
   * the plan, and which the card and the editor otherwise serialised again on
   * every repaint only to find them unchanged. */
  const svgMemo = canWeak ? new WeakMap() : null;

  function nodeToSvg(n) {
    if (svgMemo && Object.isFrozen(n)) {
      let s = svgMemo.get(n);
      if (s === undefined) { s = nodeMarkup(n); svgMemo.set(n, s); }
      return s;
    }
    return nodeMarkup(n);
  }

  function nodeMarkup(n) {
    const entries = Object.entries(n.attrs || {}).filter(([, v]) => v !== undefined && v !== null);
    const css = entries.filter(([k]) => STYLE_ONLY.has(k)).map(([k, v]) => `${k}:${v}`);
    const own = entries.find(([k]) => k === 'style');
    if (own) css.unshift(String(own[1]).replace(/;\s*$/, ''));
    const attrs = entries.filter(([k]) => !STYLE_ONLY.has(k) && k !== 'style')
      .map(([k, v]) => `${k}="${esc(v)}"`)
      .concat(css.length ? [`style="${esc(css.join(';'))}"`] : [])
      .join(' ');
    const kids = (n.children || []).map(nodeToSvg).join('');
    if (n.text !== undefined || kids) return `<${n.tag} ${attrs}>${kids}${n.text !== undefined ? esc(n.text) : ''}</${n.tag}>`;
    return `<${n.tag} ${attrs}/>`;
  }

  /* Bring a DOM container's children in line with `nodes`, keeping every
   * element whose markup has not changed. Browser only; shared by the editor
   * canvas and the dashboard card.
   *
   * Elements are matched by what they DRAW — the node's own serialised markup
   * — rather than by position, so a node inserted near the start of a layer
   * (one more lamp's pool, one more swing arc) costs one new element instead
   * of a rebuilt layer, and an unchanged spinning fan keeps spinning. Markup
   * is a stronger key than an owner id plus an index: two nodes that draw the
   * same thing are interchangeable, and a node that draws something different
   * needs a new element whichever object it belongs to.
   *
   * `prev` is what the last call returned for this container, and the
   * container must not have been changed by anyone else since. A layer handed
   * back as the very same frozen nodes (see `reuse` in build) is recognised
   * by identity and costs nothing at all. */
  function patchChildren(parent, nodes, prev, make) {
    if (prev && prev.nodes.length === nodes.length
      && nodes.every((n, i) => n === prev.nodes[i] && Object.isFrozen(n))) return prev;
    const strs = nodes.map((n) => nodeToSvg(n));
    const pool = new Map();
    if (prev) {
      for (let i = 0; i < prev.strs.length; i++) {
        const list = pool.get(prev.strs[i]);
        if (list) list.push(prev.els[i]); else pool.set(prev.strs[i], [prev.els[i]]);
      }
    }
    const els = new Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const list = pool.get(strs[i]);
      els[i] = list && list.length ? list.shift() : make(nodes[i]);
    }
    for (const list of pool.values()) for (const e of list) if (e.parentNode === parent) parent.removeChild(e);
    let cursor = parent.firstChild;
    for (const e of els) {
      if (e === cursor) cursor = cursor.nextSibling;
      else parent.insertBefore(e, cursor);
    }
    while (cursor) { const next = cursor.nextSibling; parent.removeChild(cursor); cursor = next; }
    return { nodes, strs, els };
  }

  /* ------------------------------------------------------------ slices
   *
   * A host that draws the light into canvases (`opts.light: 'data'`) shows
   * the plan as a stack: the SVG of the floors, the daylight canvas, the SVG
   * of the walls, openings and furniture, the night canvas, and the SVG above
   * it all, which alone takes pointer events. A lamp switched then repaints
   * the night canvas and the top slice; the floors, walls and furniture are
   * never touched.
   *
   * `slicePlan(order, canvas)` splits a scene's layer order that way — or,
   * with no canvas, answers the whole plan as one SVG, the masked scrim and
   * all. `defsFor(defs, lists)` is the defs a slice needs: only what its nodes
   * reach through url(#…), followed through the defs themselves, plus the
   * style sheet. Each slice carries its own, so no SVG refers into another. */
  /* The layers each light canvas draws instead of the SVG. */
  const CANVAS_LAYERS = { daylight: 'day', scrim: 'night', lampWash: 'night' };
  function slicePlan(order, canvas) {
    if (!canvas || !order.some((k) => CANVAS_LAYERS[k])) return [{ key: 'plan', kind: 'svg', layers: order.slice() }];
    const out = [];
    for (const k of order) {
      const key = CANVAS_LAYERS[k] || null;
      const last = out[out.length - 1];
      if (last && (key ? last.key === key : last.kind === 'svg')) { last.layers.push(k); continue; }
      out.push(key ? { key, kind: 'canvas', layers: [k] } : { key: 'svg', kind: 'svg', layers: [k] });
    }
    /* The SVG slices are the one under everything, the one over everything
     * (the hit targets go there), and those between. */
    const svgs = out.filter((x) => x.kind === 'svg');
    svgs.forEach((x, i) => { x.key = i === 0 ? 'under' : i === svgs.length - 1 ? 'over' : (svgs.length > 3 ? `mid${i}` : 'mid'); });
    return out;
  }

  /* The ids a node reaches through url(#…), once per node: reused nodes
   * (walls, floors) are the same objects paint after paint. */
  const REFS = new WeakMap();
  function refsOf(node) {
    let out = REFS.get(node);
    if (out) return out;
    out = [];
    for (const v of Object.values(node.attrs || {})) {
      if (typeof v !== 'string' || v.indexOf('url(#') < 0) continue;
      for (const m of v.matchAll(/url\(#([^)\s]+)\)/g)) out.push(m[1]);
    }
    for (const c of node.children || []) for (const id of refsOf(c)) out.push(id);
    REFS.set(node, out);
    return out;
  }

  function defsFor(defs, lists) {
    const byId = new Map();
    for (const d of defs) if (d.attrs && d.attrs.id) byId.set(d.attrs.id, d);
    const wanted = new Set();
    const queue = [];
    for (const list of lists) for (const n of list) for (const id of refsOf(n)) queue.push(id);
    while (queue.length) {
      const id = queue.pop();
      if (wanted.has(id) || !byId.has(id)) continue;
      wanted.add(id);
      for (const r of refsOf(byId.get(id))) queue.push(r);
    }
    return defs.filter((d) => (d.attrs && d.attrs.id ? wanted.has(d.attrs.id) : d.tag === 'style'));
  }

  /* The zones' soft lobe through an aperture, as [offset, alpha] stops. */
  const ZONE_FADE = [[0, 1], [0.35, 0.8], [0.65, 0.35], [1, 0]];

  /* A polygon wound counter-clockwise on screen (positive area with y down). */
  function wound(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a < 0 ? pts.slice().reverse() : pts;
  }

  function toSvg(scene) {
    const defs = scene.layers.defs.map(nodeToSvg).join('');
    const body = scene.order.map((k) => `<g id="fps-${k}">${(scene.layers[k] || []).map(nodeToSvg).join('')}</g>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}" font-family="ui-sans-serif,system-ui,sans-serif"><defs>${defs}</defs>${body}</svg>`;
  }

  return {
    slicePlan, defsFor,
    build, planFrame, toSvg, nodeToSvg, patchChildren, STYLE_ONLY, lightItems, resolveType, specLine, hitTargets,
    openingEdgeOf, pointOn, edgeIsExterior,
    makeProjector, roomPoints, roomBBox, roomCentroid, pointInRoom, roomAt, roomEdges,
    primaryRoom, colour, stateOf, plugBound, lampColour, openingIsOpen, openingState, openingTransmission, coneNodes, MOTION_CSS,
    variantOf, schemeOf, markerRadius, markerExtent, labelText, thresholdColour, labelMetrics,
    coveringOpenness, coveringTransmission, insetPolygon, polygonArea,
    WALL_NORMAL, outwardDeg, WALL_TOL, wallFaceAt,
  };
}));
