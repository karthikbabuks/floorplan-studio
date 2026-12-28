/**
 * sun.js — solar position and the daylight model.
 *
 * Two separable things live here on purpose:
 *
 *   position(lat, lon, date)  pure astronomy. No project, no rooms.
 *   daylight(...)             how much of that reaches each room, given the
 *                             openings in its boundaries.
 *
 * Everything the model uses is CONFIG. There is no hardcoded house here: the
 * extinction curve, the beam cap, the horizon fade, the weather multipliers and
 * the solar-sensor corroboration are all fields on `sunConfig`, defaulted in
 * DEFAULTS below. A floor may override the house, and a room may override its
 * floor, so "sun on the whole house" and "sun on just this floor" are the same
 * mechanism at two scopes rather than two features.
 *
 * Runs in Node and the browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SunModel = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

  /* ---------------------------------------------------------------- position */

  /* NOAA solar position. Accurate to well under a degree for any date this
   * century, which is far finer than a floor plan can show — the point of using
   * the real algorithm rather than a sine approximation is that the AZIMUTH is
   * right, and azimuth is what decides which wall a sun patch lands on. */
  function position(lat, lon, date) {
    const d = date || new Date();
    const jd = d.getTime() / 86400000 + 2440587.5;
    const t = (jd - 2451545) / 36525;                       // Julian centuries

    const L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
    const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
            + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t)
            + Math.sin(3 * M * RAD) * 0.000289;
    const trueLong = L0 + C;
    const omega = 125.04 - 1934.136 * t;
    const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

    const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
    const e0 = 23 + (26 + seconds / 60) / 60;
    const eps = e0 + 0.00256 * Math.cos(omega * RAD);

    const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(appLong * RAD)) * DEG;

    const y = Math.tan((eps / 2) * RAD) ** 2;
    const eqTime = 4 * DEG * (
      y * Math.sin(2 * L0 * RAD)
      - 2 * e * Math.sin(M * RAD)
      + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
      - 0.5 * y * y * Math.sin(4 * L0 * RAD)
      - 1.25 * e * e * Math.sin(2 * M * RAD)
    );

    // Minutes past local midnight, from the machine's own clock offset. Using
    // the browser's timezone rather than a stored one keeps "now" honest when
    // you open the plan from a phone in another country.
    const mins = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    const tzOffsetMin = -d.getTimezoneOffset();
    const trueSolarTime = (mins + eqTime + 4 * lon - tzOffsetMin + 1440) % 1440;
    let hourAngle = trueSolarTime / 4 - 180;
    if (hourAngle < -180) hourAngle += 360;

    const latR = lat * RAD, declR = decl * RAD, haR = hourAngle * RAD;
    const cosZenith = clamp(
      Math.sin(latR) * Math.sin(declR) + Math.cos(latR) * Math.cos(declR) * Math.cos(haR), -1, 1);
    const zenith = Math.acos(cosZenith) * DEG;
    const elevation = 90 - zenith;

    let azimuth;
    const denom = Math.cos(latR) * Math.sin(zenith * RAD);
    if (Math.abs(denom) > 1e-9) {
      let az = Math.acos(clamp((Math.sin(latR) * cosZenith - Math.sin(declR)) / denom, -1, 1)) * DEG;
      azimuth = hourAngle > 0 ? (az + 180) % 360 : (540 - az) % 360;
    } else {
      azimuth = lat > 0 ? 180 : 0;
    }

    // Atmospheric refraction lifts a low sun; it is what makes sunset later
    // than geometry says, and it matters exactly when beams are longest.
    let refraction = 0;
    if (elevation <= 85) {
      const te = Math.tan(elevation * RAD);
      if (elevation > 5) refraction = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
      else if (elevation > -0.575) refraction = 1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)));
      else refraction = -20.772 / te;
      refraction /= 3600;
    }

    return {
      elevation: elevation + refraction,
      azimuth,
      declination: decl,
      above: elevation + refraction > 0,
      at: d.toISOString(),
    };
  }

  /* ------------------------------------------------------------ the house's clock
   *
   * A house's day is its own: sunrise, the slider's hours and the date on the
   * dashboard are the house's, not those of whatever browser is showing it.
   * Home Assistant knows the house's time zone (an IANA name); these read an
   * instant's calendar fields in it and make an instant from them, with
   * `Intl` and nothing else. No zone means the browser's own, as before. */
  const FORMATS = new Map();
  function validZone(tz) {
    if (!tz || typeof tz !== 'string') return null;
    if (FORMATS.has(tz)) return tz;
    try {
      /* hour12: false as well as hourCycle: an older Safari ignores
       * hourCycle and read 15:00 as 3. */
      const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour12: false,
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
      /* An old WebView without formatToParts cannot read a zone's fields:
       * no zone, so callers fall back to the device's own clock. */
      if (typeof f.formatToParts !== 'function') return null;
      FORMATS.set(tz, f);
      return tz;
    } catch (e) { return null; }
  }

  /* An instant's calendar fields in a zone: { y, m (1-12), d, h, mi, s }. */
  function zoned(date, tz) {
    const t = new Date(date === undefined ? Date.now() : date);
    if (!validZone(tz)) {
      return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate(), h: t.getHours(), mi: t.getMinutes(), s: t.getSeconds() };
    }
    const p = {};
    for (const x of FORMATS.get(tz).formatToParts(t)) if (x.type !== 'literal') p[x.type] = +x.value;
    return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
  }

  /* Minutes the zone is ahead of UTC at an instant. */
  function offsetMin(t, tz) {
    const p = zoned(t, tz);
    return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(t.getTime() / 1000) * 1000) / 60000;
  }

  /* The instant a zone's clock reads y-m-d h:mi (m 1-12; days, hours and
   * minutes may run over, as Date.UTC allows). The offset to apply is the
   * one in force at the answer, not at a first guess, so both candidates are
   * tried: wall minus the offset at the guess, and wall minus the offset at
   * that. One that reads back as the wall time is the answer (an hour the
   * clocks repeat has two; the second pass's, as before). Neither reading
   * back means the time is in a gap a spring-forward skips, and it lands
   * AFTER the gap — east of UTC and west alike: Santiago's or Havana's
   * midnight that does not exist is 01:00, not the evening before. */
  function zonedDate(y, m, d, h, mi, tz) {
    if (!validZone(tz)) return new Date(y, m - 1, d, h || 0, mi || 0, 0, 0);
    const wall = Date.UTC(y, m - 1, d, h || 0, mi || 0);
    const a = wall - offsetMin(new Date(wall), tz) * 60000;
    const b = wall - offsetMin(new Date(a), tz) * 60000;
    const reads = (t) => { const p = zoned(new Date(t), tz); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) === wall; };
    if (reads(b)) return new Date(b);
    if (reads(a)) return new Date(a);
    return new Date(Math.max(a, b));
  }

  /* Sunrise and sunset as NOAA and the almanacs count them: the sun's centre
   * 0.833 degrees below the true horizon (refraction plus its semi-diameter).
   * position() answers the APPARENT elevation, so that is the moment it
   * answers -0.833 plus its own refraction there (-20.772 / tan(e) arcsec). */
  const RISE = -0.833 + 20.772 / Math.tan(0.833 * RAD) / 3600;

  /* Sunrise, sunset and solar noon for the house's day that `date` falls in,
   * for the timeline scrubber: from the house's midnight to the next (a day
   * the clocks change is 23 or 25 hours), scanned every four minutes and each
   * crossing then found by bisection to a few seconds. */
  /* The day's events depend only on the place and the house's date, and the
   * editor asks for them on every repaint of the sun readout and every move
   * of the slider: kept, a few dozen days at most. */
  const DAYS = new Map();
  const DAYS_MAX = 48;
  function dayEvents(lat, lon, date, tz) {
    const p = zoned(date === undefined ? Date.now() : date, tz);
    const key = `${lat}|${lon}|${validZone(tz) || ''}|${p.y}-${p.m}-${p.d}`;
    const kept = DAYS.get(key);
    if (kept) return Object.assign({}, kept);
    const out = dayEventsOf(lat, lon, p, tz);
    DAYS.set(key, out);
    if (DAYS.size > DAYS_MAX) DAYS.delete(DAYS.keys().next().value);
    return Object.assign({}, out);
  }

  function dayEventsOf(lat, lon, p, tz) {
    const start = zonedDate(p.y, p.m, p.d, 0, 0, tz).getTime();
    const end = zonedDate(p.y, p.m, p.d + 1, 0, 0, tz).getTime();
    const elev = (t) => position(lat, lon, new Date(t)).elevation;
    const out = { sunrise: null, sunset: null, solarNoon: null, maxElevation: -90 };
    const STEP = 4 * 60000;
    const cross = (t0, t1, rising) => {
      for (let k = 0; k < 7; k++) {          // 240 s -> under 2 s
        const mid = (t0 + t1) / 2;
        if ((elev(mid) >= RISE) === rising) t1 = mid; else t0 = mid;
      }
      return new Date(Math.round(t1 / 1000) * 1000).toISOString();
    };
    let prevT = null, prevE = null, bestT = start;
    for (let t = start; t <= end; t = Math.min(end, t + STEP)) {
      const e = elev(t);
      if (e > out.maxElevation) { out.maxElevation = e; bestT = t; }
      if (prevT !== null) {
        if (prevE < RISE && e >= RISE && !out.sunrise) out.sunrise = cross(prevT, t, true);
        if (prevE >= RISE && e < RISE) out.sunset = cross(prevT, t, false);
      }
      prevT = t; prevE = e;
      if (t === end) break;
    }
    /* Noon: the highest point, narrowed from the scan's step by golden section. */
    let lo = Math.max(start, bestT - STEP), hi = Math.min(end, bestT + STEP);
    for (let k = 0; k < 18; k++) {
      const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618;
      if (elev(m1) < elev(m2)) lo = m1; else hi = m2;
    }
    const noon = (lo + hi) / 2;
    out.solarNoon = new Date(Math.round(noon / 1000) * 1000).toISOString();
    out.maxElevation = Math.max(out.maxElevation, elev(noon));
    return out;
  }

  /* ---------------------------------------------------------------- config */

  const DEFAULTS = {
    enabled: false,
    location: { lat: null, lon: null, label: '' },
    /* Where the sun's compass bearing lands on screen. This is the ONLY place
     * the rotation lives: everything else in the app is screen-relative, and a
     * plan drawn with north to the left is a setting, not a convention to
     * remember. `screenUpBearing` is the compass bearing that points up the
     * screen; 0 = north up, 90 = east up, and so on. */
    screenUpBearing: 0,
    /* Sky brightness vs solar elevation. Peaks well before zenith because a
     * plan cares about how much light gets THROUGH a window, and a high sun
     * enters a vertical opening at a poor angle. */
    extinction: { riseAt: -6, peakFrom: 18, peakTo: 30, falloff: 0.55 },
    /* Sun patches. A patch runs from sill / tan(elevation) to
     * head / tan(elevation) along the light; each opening's own sill and
     * height come first, then its type's, and `headFt` is the head for
     * anything that says neither (a glass wall, a railing's open side).
     * `maxFt` caps the far end, `minElevation` is the lowest sun drawn, and
     * `spreadDeg` is how soft the far edge is. */
    beam: { headFt: 6.5, maxFt: 18, minElevation: 4, spreadDeg: 6 },
    /* `outdoor` is the sky fraction a room with no roof gets — see
     * roomDaylight(). 1 is open sky; lower it for a space that is open above
     * but overshadowed.
     *
     * `referenceExposure` is the glazed-area-to-floor-area ratio that counts as
     * FULLY daylit. Without it, exposure is read raw, and a real room glazed to
     * 8% of its floor comes out at 0.08 — so the exposure term contributes
     * almost nothing and every indoor room collapses onto `scatter`. Building
     * practice puts usable daylight at roughly 10% glazing and good daylight at
     * 20%, so 0.16 sits in the middle of the range people actually build to.
     * A room may override it: `room.daylight.referenceExposure`.
     *
     * `depth` is how far daylight from a window or an open side reaches into
     * a roofed space, as a multiple of the opening's height: light falls off
     * with distance from where it comes in, so a deep car port under a slab is
     * bright at its open side and dim against the house, and a room lit from
     * one wall is not an evenly lit box. A room may say its own
     * `room.daylight.outdoor` — the share of open sky above it — and a roofed
     * car port or verandah is an outdoor room with 0 there. */
    ambient: { nightFloor: 0.06, max: 1.0, scatter: 0.22, outdoor: 1, referenceExposure: 0.16, depth: 1.2 },
    /* Multipliers by weather state, matched against the weather entity. */
    weather: {
      entity: null,
      factors: {
        sunny: 1, clear: 1, 'clear-night': 1, partlycloudy: 0.78, cloudy: 0.5,
        rainy: 0.4, pouring: 0.3, lightning: 0.35, 'lightning-rainy': 0.35,
        snowy: 0.55, 'snowy-rainy': 0.45, fog: 0.35, hail: 0.4, windy: 0.9,
        'windy-variant': 0.9, exceptional: 0.8,
      },
      default: 0.85,
    },
    /* Optional corroboration from a real power sensor: if the panels say it is
     * dark, believe them over the almanac. Ignored below minElevation because a
     * low sun makes almost no power even on a clear day, so a near-zero reading
     * there says nothing about the sky. */
    solarSensor: { entity: null, peakW: null, weight: 0.4, minElevation: 12 },
    /* Sensor overrides: use Home Assistant's own sun.sun instead of computing.
     * Useful when HA already knows the location and you would rather have one
     * source of truth than two that can disagree. */
    source: 'compute',        // 'compute' | 'entity'
    sunEntity: 'sun.sun',
  };

  function mergeConfig(...layers) {
    const out = JSON.parse(JSON.stringify(DEFAULTS));
    for (const layer of layers) {
      if (!layer) continue;
      for (const [k, v] of Object.entries(layer)) {
        if (v === undefined || v === null) continue;
        if (typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' && out[k] !== null && !Array.isArray(out[k])) {
          const inherited = out[k];
          out[k] = Object.assign({}, inherited, v);
          // one more level, for weather.factors
          for (const [k2, v2] of Object.entries(v)) {
            /* `typeof null` is "object". Treating a deliberately empty entity
             * id as a nested object turned it into `{}`, which is truthy and
             * then looked like a real binding to the dashboard. */
            if (v2 !== null && typeof v2 === 'object' && !Array.isArray(v2)
              && inherited[k2] !== null && typeof inherited[k2] === 'object') {
              out[k][k2] = Object.assign({}, inherited[k2], v2);
            }
          }
        } else out[k] = v;
      }
    }
    return out;
  }

  /* ---------------------------------------------------------------- scene */

  /* Sky strength 0..1 from elevation, via the configured extinction curve. */
  function skyStrength(elev, cfg) {
    const e = cfg.extinction;
    if (elev <= e.riseAt) return 0;
    if (elev < e.peakFrom) return clamp((elev - e.riseAt) / (e.peakFrom - e.riseAt), 0, 1);
    if (elev <= e.peakTo) return 1;
    return clamp(1 - ((elev - e.peakTo) / (90 - e.peakTo)) * e.falloff, 0, 1);
  }

  function weatherFactor(cfg, states) {
    const id = cfg.weather.entity;
    if (!id || !states || !states[id]) return cfg.weather.default;
    const st = states[id].state;
    const f = cfg.weather.factors[st];
    return f === undefined ? cfg.weather.default : f;
  }

  function solarFactor(cfg, states, elev) {
    const s = cfg.solarSensor;
    if (!s.entity || !states || !states[s.entity]) return null;
    if (elev < s.minElevation) return null;
    const sensor = states[s.entity];
    const raw = parseFloat(sensor.state);
    if (!isFinite(raw)) return null;
    /* The editor asks for the array's peak in watts. Home Assistant also
     * reports power in kW. An energy total in kWh cannot tell us how sunny
     * it is right now. Keep unitless readings in watts for older projects. */
    const unit = String((sensor.attributes || {}).unit_of_measurement || '').trim();
    const watts = unit === 'kW' ? raw * 1000 : unit === 'MW' ? raw * 1e6
      : unit === 'W' || !unit ? raw : NaN;
    const peak = num(s.peakW, 0);
    if (peak <= 0 || !isFinite(watts)) return null;
    return clamp(watts / peak, 0, 1);
  }

  /* Resolve "what is the sun doing right now" for a scope (house or floor). */
  function scene(cfg, states, when, opts) {
    if (!cfg.enabled) return null;

    let elevation, azimuth;
    /* Home Assistant's sun.sun says where the sun is NOW. Asked about another
     * moment — the editor previewing an hour — it has nothing to say, so the
     * house's own location answers when it has one (and the editor asks the
     * server, which knows Home Assistant's, when it has not). */
    const { lat: pLat, lon: pLon } = cfg.location || {};
    const preview = !!(opts && opts.preview) && typeof pLat === 'number' && typeof pLon === 'number';
    if (cfg.source === 'entity' && !preview) {
      const st = states && states[cfg.sunEntity];
      if (!st || !st.attributes) return null;
      elevation = num(st.attributes.elevation, NaN);
      azimuth = num(st.attributes.azimuth, NaN);
      if (!isFinite(elevation) || !isFinite(azimuth)) return null;
    } else {
      const { lat, lon } = cfg.location || {};
      if (typeof lat !== 'number' || typeof lon !== 'number') return null;
      const p = position(lat, lon, when);
      elevation = p.elevation; azimuth = p.azimuth;
    }

    const sky = skyStrength(elevation, cfg);
    const wx = weatherFactor(cfg, states);
    const solar = solarFactor(cfg, states, elevation);
    // Blend the almanac with the panels, weighted. The panels only ever pull
    // the estimate DOWN toward what is really happening; they cannot invent
    // light that the geometry says is not there.
    let day = sky * wx;
    if (solar !== null) day = day * (1 - cfg.solarSensor.weight) + Math.min(day, solar) * cfg.solarSensor.weight;
    day = clamp(day, 0, cfg.ambient.max);

    /* Compass bearing -> screen angle. 0 rad points up the screen; angles grow
     * clockwise, which is how SVG's y-down coordinate system works. */
    const screenAngle = ((azimuth - cfg.screenUpBearing) % 360 + 360) % 360;

    return {
      elevation, azimuth, screenAngle,
      day, sky, weather: wx, solar,
      night: day <= cfg.ambient.nightFloor,
      beamLength: elevation > cfg.beam.minElevation
        ? Math.min(cfg.beam.maxFt, cfg.beam.headFt / Math.tan(elevation * RAD))
        : 0,
    };
  }

  /* The way sunlight travels across the plan, as a unit vector in screen
   * coordinates (y down): away from the sun's bearing. `screenAngle` 0 is the
   * sun straight up the screen, so its light travels straight down. */
  function sunTravel(sc) {
    const a = num(sc && sc.screenAngle, 0) * RAD;
    return [-Math.sin(a), Math.cos(a)];
  }

  /* How much daylight reaches a room, from its own openings.
   *
   * `openings` are the resolved boundary segments that let light through, each
   * carrying an area and a transmission (0..1). This is where a grill, a glass
   * railing, a curtained window and a solid wall stop being special cases and
   * become one number. */
  function roomDaylight(room, openings, sc, cfg) {
    if (!sc) return { ambient: 0, exposure: 0, beams: [] };
    const area = Math.max(1, roomArea(room));
    let glazed = 0;
    const beams = [];
    const dir = sunTravel(sc);
    const tanE = Math.tan(num(sc.elevation, 0) * RAD);
    const lowest = num(cfg.beam.minElevation, 4);
    /* Cloud scatters direct light into the sky. Attenuate the sharp patch
     * more quickly than diffuse light, using the sky at this same elevation
     * as the clear reference. A low clear sun still casts a distinct patch. */
    const clearShare = sc.sky > 0 ? clamp(sc.day / sc.sky, 0, 1) : 1;
    const direct = sc.day * clearShare * clearShare;

    for (const op of openings) {
      const trans = clamp(num(op.transmission, 1), 0, 1);
      if (trans <= 0) continue;
      const openArea = num(op.width, 0) * num(op.height, 3.5);
      glazed += openArea * trans;

      /* A sun patch is where the light through the opening lands on the
       * floor. The ray over the sill lands `sill / tan(elevation)` in, the ray
       * under the head `head / tan(elevation)` in, both along the direction
       * the light travels on the plan — so a patch is a parallelogram that
       * starts away from the wall when the window has a sill, and slants with
       * the sun rather than coming straight in. Only an aperture that says
       * which way is in (`inward`) casts one, and only when the light is
       * travelling into the room: the sun behind the wall gives nothing. */
      if (op.inward && num(sc.elevation, 0) > lowest && tanE > 0) {
        const facing = dir[0] * op.inward[0] + dir[1] * op.inward[1];
        if (facing > 0.08) {
          const sill = Math.max(0, num(op.sillFt, 0));
          const head = Math.max(sill, num(op.headFt, cfg.beam.headFt));
          /* The lowest ray that clears the courtyard wall may cross the
           * window above its sill. The wall distance follows the sun ray. */
          const wall = op.obstruction;
          const nearFt = wall ? Math.max(sill / tanE, wall.heightFt / tanE - wall.distFt) : sill / tanE;
          const farFt = Math.min(cfg.beam.maxFt, head / tanE);
          if (farFt - nearFt > 0.05) {
            beams.push({
              at: op.at, width: op.width, inward: op.inward, dir, facing,
              faceFt: Math.max(0, num(op.faceFt, 0)), nearFt, farFt,
              /* The far edge is the head's shadow, which no real window draws
               * sharp: frames, curtains and the sky's own spread soften it.
               * `spreadDeg` is that softness as an angle seen from the glass. */
              fadeFt: Math.min(0.5 * (farFt - nearFt), 2 * farFt * Math.tan(clamp(num(cfg.beam.spreadDeg, 6), 0, 45) * RAD)),
              strength: clamp(direct * trans * facing, 0, 1),
            });
          }
        }
      }
    }

    /* An OUTDOOR room has no roof, so its daylight is not a question about
     * openings at all — a terrace, a car park and a courtyard are lit from
     * directly above whether or not anything was ever drawn in their walls.
     *
     * Without this, `glazed / area` reads 0 for every unwalled space and the
     * biggest open area in a house comes out darker than its own stairwell,
     * which is both wrong and obviously wrong on screen. `room.outdoor` has been
     * in the data model, the importer and the exporter from the start; it was
     * simply never read here.
     *
     * `cfg.ambient.outdoor` is the fraction of full sky such a room gets, so a
     * space that is open above but overshadowed — a narrow setback between two
     * buildings — can be dialled down without inventing a wall for it. */
    /* Glazing is measured against what counts as fully daylit, not against the
     * floor outright — see `ambient.referenceExposure`. A room may say its own,
     * because "enough glass" is a judgement about that room: a stairwell and a
     * living room with identical ratios are not equally well lit in practice. */
    const roomCfg = (room && room.daylight) || {};
    const reference = clamp(num(roomCfg.referenceExposure,
      num(cfg.ambient.referenceExposure, 1)), 0.01, 1);
    const exposure = room && room.outdoor
      ? clamp(num(roomCfg.outdoor, num(cfg.ambient.outdoor, 1)), 0, 1)
      : clamp(glazed / area / reference, 0, 1);
    const ambient = clamp(
      cfg.ambient.nightFloor + sc.day * (cfg.ambient.scatter + exposure * (1 - cfg.ambient.scatter)),
      0, cfg.ambient.max);
    /* What is DRAWN evenly over the room: the sky above it, if any, plus the
     * scatter every room gets. Light through its windows and open sides is not
     * even — it is drawn from each aperture by `sideLight` and falls off with
     * depth — so it is not part of this number. `ambient` above is still the
     * room's average, for anything that wants one figure. */
    const sky = skyShare(room, cfg);
    const base = clamp(
      cfg.ambient.nightFloor + sc.day * (cfg.ambient.scatter + sky * (1 - cfg.ambient.scatter)),
      0, cfg.ambient.max);
    return { ambient, exposure, beams, sky, base };
  }

  /* The share of open sky above a room: 0 for anything roofed, `ambient.outdoor`
   * (or the room's own `daylight.outdoor`) for an outdoor room. A car port under
   * a slab is outdoor and roofed, and says 0. */
  function skyShare(room, cfg) {
    if (!room || !room.outdoor) return 0;
    const own = (room.daylight || {}).outdoor;
    return clamp(num(own, num(((cfg || DEFAULTS).ambient || {}).outdoor, 1)), 0, 1);
  }

  /* Daylight through ONE aperture — a window, a door, an open side — into a
   * roofed space: how strong it is where it comes in (0..1 of open sky), and
   * the depth over which it falls to about a third.
   *
   * `op.view` is how much sky the aperture actually sees, 0..1: a compound
   * wall a few feet beyond a car port's open side hides most of the low sky,
   * and the plan works that out from the wall's own height. Transmission and
   * view multiply; the glazing target turns them into strength at the
   * aperture, so a heavily curtained window lights less than a clear one. */
  function sideLight(op, sc, cfg, room) {
    if (!sc || !op) return { strength: 0, depthFt: 0 };
    const c = cfg || DEFAULTS;
    const roomCfg = (room && room.daylight) || {};
    const reference = clamp(num(roomCfg.referenceExposure, num(c.ambient.referenceExposure, 1)), 0.01, 1);
    const depthRatio = Math.max(0.1, num(c.ambient.depth, 1.2));
    const pass = clamp(num(op.transmission, 1), 0, 1) * clamp(num(op.view, 1), 0, 1);
    const height = Math.max(0.5, num(op.height, 7));
    /* Saturate the aperture response smoothly before applying sky strength.
     * A hard clamp after multiplying by daylight made a half-drawn blind
     * and a clear window equally bright even on an overcast afternoon. */
    const exposure = (1 - c.ambient.scatter) * pass / (depthRatio * reference);
    return {
      strength: clamp(sc.day * (1 - Math.exp(-exposure)), 0, 1),
      depthFt: depthRatio * height,
    };
  }

  /* The compass words a wall/edge label prints (`panels-extra.js`'s
   * `wallLabel()`) are a pure function of `screenUpBearing` — the same number
   * that already rotates the needle and turns the daylight beams. That used
   * to be two facts that could disagree: `project.compass.{up,right,down,
   * left}` was a separately-stored default of N/E/S/W that nothing ever
   * updated when the bearing changed, so the needle rotated correctly and the
   * wall labels quietly stayed put. Deriving the words here, at read time,
   * removes the second fact entirely — there is nothing left to fall out of
   * sync with. */
  const COMPASS_WORDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function compassLetters(bearingDeg) {
    const word = (deg) => COMPASS_WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
    const up = num(bearingDeg, 0);
    return { up: word(up), right: word(up + 90), down: word(up + 180), left: word(up + 270) };
  }

  function roomArea(room) {
    const pts = (room.shape === 'poly' && room.points && room.points.length > 2)
      ? room.points
      : (() => { const [x, y, w, h] = room.rect || [0, 0, 1, 1]; return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; })();
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      a += x0 * y1 - x1 * y0;
    }
    return Math.abs(a / 2);
  }

  return { DEFAULTS, position, dayEvents, zoned, zonedDate, validZone, mergeConfig, scene, skyStrength, roomDaylight, sunTravel, skyShare, sideLight, roomArea, compassLetters };
}));
