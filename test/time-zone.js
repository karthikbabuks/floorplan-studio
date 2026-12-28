'use strict';
/* The house's clock (sun.js: zoned, zonedDate, dayEvents with a zone).
 *
 * Run in a child process whose own zone is UTC, so nothing here can pass by
 * the machine happening to share a zone with a house. Kolkata (+05:30, no
 * DST), New York on both of its 2026 clock-change days, and Chatham (+12:45 /
 * +13:45). Sunrise and sunset are checked against NOAA's own sunrise
 * equation, written out here independently of the scan in sun.js. */
module.exports = function (ok) {
  const path = require('path'), fs = require('fs');
  const { execFileSync } = require('child_process');
  const APP = path.join(__dirname, '..', 'floorplan_studio', 'app');
  console.log('\n== the house\'s clock ==');

  const script = `
    const Sun = require(${JSON.stringify(path.join(APP, 'lib', 'sun'))});
    const RAD = Math.PI / 180, out = {};
    /* NOAA: sunrise = 720 - 4 (lon + H) - eqTime minutes UTC, H the hour angle
     * at a zenith of 90.833 degrees, iterated at the time it gives. */
    const noaa = (lat, lon, dayUtc, rising) => {
      let mins = 720;
      for (let k = 0; k < 3; k++) {
        const jd = (dayUtc + mins * 60000) / 86400000 + 2440587.5, t = (jd - 2451545) / 36525;
        const L0 = (280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360, M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
        const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
        const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * M * RAD) * 0.000289;
        const lam = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD);
        const eps = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD);
        const dec = Math.asin(Math.sin(eps * RAD) * Math.sin(lam * RAD));
        const y = Math.tan(eps / 2 * RAD) ** 2;
        const eq = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD) + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
          - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));
        const H = Math.acos(Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(dec)) - Math.tan(lat * RAD) * Math.tan(dec)) / RAD;
        mins = 720 - 4 * (lon + (rising ? H : -H)) - eq;
      }
      return dayUtc + mins * 60000;
    };
    const cases = [
      ['Asia/Kolkata', 13.08, 80.27, '2026-09-21'],
      ['America/New_York', 40.71, -74.0, '2026-03-08'],
      ['America/New_York', 40.71, -74.0, '2026-11-01'],
      ['Pacific/Chatham', -43.95, -176.56, '2026-09-27'],
      ['Pacific/Chatham', -43.95, -176.56, '2026-04-05'],
    ];
    /* NOAA's event for whichever UTC day around ours it lands nearest (near
     * 180 degrees its minutes run past a day), in minutes from ours. */
    const near = (t, lat, lon, rising) => {
      const base = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), new Date(t).getUTCDate());
      return [-1, 0, 1].map((k) => (t - noaa(lat, lon, base + k * 86400000, rising)) / 60000).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    };
    out.cases = cases.map(([tz, lat, lon, day]) => {
      const [y, m, d] = day.split('-').map(Number);
      const mid = Sun.zonedDate(y, m, d, 0, 0, tz), next = Sun.zonedDate(y, m, d + 1, 0, 0, tz);
      const ev = Sun.dayEvents(lat, lon, Sun.zonedDate(y, m, d, 9, 30, tz), tz);
      const rise = Date.parse(ev.sunrise), set = Date.parse(ev.sunset);
      const mz = Sun.zoned(mid, tz);
      /* Every quarter hour of the day's clock reads back as itself. (An
       * hour the clocks repeat has two instants; either is that time.) */
      let roundTrip = 0;
      for (let t = mid.getTime(); t < next.getTime(); t += 15 * 60000) {
        const p = Sun.zoned(new Date(t), tz);
        const q = Sun.zoned(Sun.zonedDate(p.y, p.m, p.d, p.h, p.mi, tz), tz);
        if ([p.y, p.m, p.d, p.h, p.mi].join() !== [q.y, q.m, q.d, q.h, q.mi].join()) roundTrip++;
      }
      return { tz, day, hours: (next - mid) / 3600000, midnight: [mz.y, mz.m, mz.d, mz.h, mz.mi],
        riseOff: near(rise, lat, lon, true), setOff: near(set, lat, lon, false),
        riseInDay: rise >= mid && rise < next, roundTrip };
    });
    /* Wall times a spring-forward skips land after the gap, west of UTC as
     * well as east: New York's 02:30, Santiago's and Havana's midnight. */
    const read = (t, tz) => { const p = Sun.zoned(t, tz); return [p.y, p.m, p.d, p.h, p.mi].join('-'); };
    out.gaps = [['America/New_York', 2026, 3, 8, 2, 30], ['America/Santiago', 2026, 9, 6, 0, 0], ['America/Havana', 2026, 3, 8, 0, 0],
      ['Asia/Beirut', 2026, 3, 29, 0, 0]].map(([tz, y, m, d, h, mi]) => read(Sun.zonedDate(y, m, d, h, mi, tz), tz));
    /* Santiago's day of the change starts at 01:00 and is 23 hours long, and
     * its sunrise is on that day. */
    const sMid = Sun.zonedDate(2026, 9, 6, 0, 0, 'America/Santiago'), sNext = Sun.zonedDate(2026, 9, 7, 0, 0, 'America/Santiago');
    const sEv = Sun.dayEvents(-33.45, -70.67, Sun.zonedDate(2026, 9, 6, 12, 0, 'America/Santiago'), 'America/Santiago');
    out.santiago = { mid: read(sMid, 'America/Santiago'), hours: (sNext - sMid) / 3600000, riseDay: Sun.zoned(new Date(sEv.sunrise), 'America/Santiago').d,
      riseAfterMid: Date.parse(sEv.sunrise) > sMid.getTime() };
    out.bad = Sun.validZone('Not/AZone');
    out.none = (() => { const p = Sun.zoned(new Date(Date.UTC(2026, 0, 2, 3, 4)), null); return [p.h, p.mi]; })();
    process.stdout.write(JSON.stringify(out));
  `;
  const res = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: Object.assign({}, process.env, { TZ: 'UTC' }) }).toString());
  const by = (tz, day) => res.cases.find((c) => c.tz === tz && c.day === day);
  ok('a house\'s day starts at its own midnight, wherever the machine is', res.cases.every((c) => c.midnight.slice(3).join() === '0,0'
    && c.midnight[2] === Number(c.day.slice(8))), JSON.stringify(res.cases.map((c) => c.midnight)));
  ok('and is 23 hours when its clocks go forward and 25 when they go back', by('America/New_York', '2026-03-08').hours === 23
    && by('America/New_York', '2026-11-01').hours === 25 && by('Asia/Kolkata', '2026-09-21').hours === 24
    && by('Pacific/Chatham', '2026-09-27').hours === 23 && by('Pacific/Chatham', '2026-04-05').hours === 25,
    JSON.stringify(res.cases.map((c) => c.hours)));
  ok('every quarter hour of those days reads back as itself (Kolkata +05:30, Chatham +12:45)', res.cases.every((c) => c.roundTrip === 0),
    JSON.stringify(res.cases.map((c) => c.roundTrip)));
  ok('sunrise and sunset are within a minute of NOAA\'s, and on the house\'s day',
    res.cases.every((c) => Math.abs(c.riseOff) < 1 && Math.abs(c.setOff) < 1 && c.riseInDay),
    JSON.stringify(res.cases.map((c) => [c.tz, c.day, c.riseOff.toFixed(2), c.setOff.toFixed(2)])));
  ok('a zone that is not one is refused, and no zone means the machine\'s own', res.bad === null && res.none.join() === '3,4');
  ok('a wall time a spring-forward skips lands after the gap, west of UTC too (New York 02:30, Santiago and Havana midnight)',
    JSON.stringify(res.gaps) === JSON.stringify(['2026-3-8-3-30', '2026-9-6-1-0', '2026-3-8-1-0', '2026-3-29-1-0']), JSON.stringify(res.gaps));
  ok('and the house\'s day of the change starts there: Santiago\'s at 01:00, 23 hours long, its sunrise that day',
    res.santiago.mid === '2026-9-6-1-0' && res.santiago.hours === 23 && res.santiago.riseDay === 6 && res.santiago.riseAfterMid, JSON.stringify(res.santiago));
  /* An old WebView: Intl with no formatToParts. The zone is refused, and
   * everything falls back to the device's own clock instead of throwing. */
  const oldWebView = JSON.parse(execFileSync(process.execPath, ['-e', `
    delete Intl.DateTimeFormat.prototype.formatToParts;
    const Sun = require(${JSON.stringify(path.join(APP, 'lib', 'sun'))});
    let threw = false, p = null;
    try { p = Sun.zoned(new Date(Date.UTC(2026, 0, 2, 3, 4)), 'Asia/Kolkata'); Sun.dayEvents(13, 80, new Date(), 'Asia/Kolkata'); } catch (e) { threw = String(e); }
    process.stdout.write(JSON.stringify({ zone: Sun.validZone('Asia/Kolkata'), threw, h: p && p.h }));
  `], { env: Object.assign({}, process.env, { TZ: 'UTC' }) }).toString());
  ok('a browser without formatToParts falls back to its own clock rather than throwing',
    oldWebView.zone === null && oldWebView.threw === false && oldWebView.h === 3, JSON.stringify(oldWebView));
  ok('and hours are read on a 24-hour clock even where hourCycle is ignored',
    /hourCycle: 'h23', hour12: false/.test(fs.readFileSync(path.join(APP, 'lib', 'sun.js'), 'utf8')));

  /* ---- kept ---- */
  {
    const Sun = require(path.join(APP, 'lib', 'sun'));
    const at = new Date(Date.UTC(2026, 8, 21, 6)), later = new Date(Date.UTC(2026, 8, 21, 15));
    const a = Sun.dayEvents(13.08, 80.27, at, 'Asia/Kolkata');
    a.sunrise = 'changed by a caller';
    const b = Sun.dayEvents(13.08, 80.27, later, 'Asia/Kolkata');
    const next = Sun.dayEvents(13.08, 80.27, new Date(Date.UTC(2026, 8, 22, 6)), 'Asia/Kolkata');
    const elsewhere = Sun.dayEvents(13.08, 80.27, at, 'UTC');
    const t = process.hrtime.bigint();
    for (let i = 0; i < 200; i++) Sun.dayEvents(13.08, 80.27, later, 'Asia/Kolkata');
    const each = Number(process.hrtime.bigint() - t) / 1e6 / 200;
    ok('a day\'s events are worked out once per place and house date, and a caller cannot spoil the kept copy',
      b.sunrise !== 'changed by a caller' && /^2026-09-21T00:/.test(b.sunrise) && next.sunrise !== b.sunrise
        && Math.abs(Date.parse(elsewhere.solarNoon) - Date.parse(b.solarNoon)) <= 2000 && each < 0.1, `${each.toFixed(4)} ms`);
  }

  /* ---- who uses it ---- */
  const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');
  const main = read('public/js/main.js'), extra = read('public/js/panels-extra.js'), server = read('server.js'), ha = read('lib/ha.js');
  ok('the editor\'s slider and clock are on the house\'s time',
    /S\.when = SunModel\.zonedDate\(p\.y, p\.m, p\.d, Math\.floor\(mins \/ 60\), mins % 60, S\.timeZone\)/.test(main)
      && /const now = SunModel\.zoned\(new Date\(\), S\.timeZone\);/.test(main)
      && /S\.timeZone = \(data\.timeZone && SunModel\.validZone\(data\.timeZone\)\) \|\| null;/.test(main)
      && /SunModel\.dayEvents\(cfg\.location\.lat, cfg\.location\.lon, S\.when \|\| new Date\(\), S\.timeZone\)/.test(extra)
      && /\{ timeZone: S\.timeZone \}/.test(extra));
  const configFn = ha.slice(ha.indexOf('async function config('), ha.indexOf('async function location('));
  ok('the server hands the editor Home Assistant\'s time zone and nothing else of its configuration',
    /timeZone: \(haConfig && haConfig\.time_zone\) \|\| null/.test(server) && /value = \{ time_zone: raw\.time_zone \}/.test(configFn)
      && !/raw\.(latitude|longitude|elevation)/.test(configFn) && /sun\.dayEvents\(lat, lon, when, tz\)/.test(server));
  /* sun.sun knows only now. Previewing another hour with no location of the
   * house's own, the server works the sun out from Home Assistant's — and
   * answers with where the sun is, never where the house is. */
  const sunRoute = server.slice(server.indexOf("pathname === '/api/sun'"), server.indexOf("pathname === '/api/sun'") + 2000);
  ok('previewing an hour with sun.sun and no house location asks the server, which keeps Home Assistant\'s coordinates',
    /await ha\.location\(\)/.test(sunRoute) && /sendJson\(res, 200, \{ position: sun\.position\(lat, lon, when\), day: sun\.dayEvents\(lat, lon, when, tz\), timeZone: tz \}\)/.test(sunRoute)
      && !/latitude|longitude|\blat:|\blon:/.test(sunRoute.slice(sunRoute.indexOf('return sendJson(res, 200'), sunRoute.indexOf('return sendJson(res, 200') + 200))
      && /S\.sunPreview = \{ at, elevation: r\.position\.elevation, azimuth: r\.position\.azimuth \}/.test(main));
  {
    const Sun = require(path.join(APP, 'lib', 'sun'));
    const cfg = Sun.mergeConfig({ enabled: true, source: 'entity', location: { lat: 13.08, lon: 80.27 } });
    /* Exercise the same redacted state map as the editor. An already
     * prepared map used to hide the loss of both angles on the way in. */
    const states = JSON.parse(execFileSync(process.execPath, ['-e', `
      const attributes = { elevation: 50, azimuth: 120, latitude: 123, longitude: 234 };
      global.fetch = async () => ({ ok: true, json: async () => [
        { entity_id: 'sun.sun', state: 'above_horizon', attributes },
        { entity_id: 'sensor.other', state: '1', attributes },
      ] });
      require(${JSON.stringify(path.join(APP, 'lib', 'ha'))}).stateMap(0)
        .then((map) => process.stdout.write(JSON.stringify(map)));
    `], { env: { HA_URL: 'http://ha.invalid', HA_TOKEN: 't' } }).toString());
    const angles = states['sun.sun'].attributes;
    ok('only sun.sun passes its solar angles to the editor, without coordinates',
      Object.keys(angles).sort().join() === 'azimuth,elevation' && angles.azimuth === 120 && angles.elevation === 50
        && !Object.keys(states['sensor.other'].attributes).length);
    const at = new Date(Date.UTC(2026, 8, 21, 12, 30));     // 18:00 in Chennai
    const now = Sun.scene(cfg, states, at), prev = Sun.scene(cfg, states, at, { preview: true });
    const truth = Sun.position(13.08, 80.27, at);
    const noLoc = Sun.scene(Sun.mergeConfig({ enabled: true, source: 'entity' }), states, at, { preview: true });
    ok('a sun.sun house previewing an hour is drawn with the sun at that hour, from its location',
      now.elevation === 50 && Math.abs(prev.elevation - truth.elevation) < 1e-9 && Math.abs(prev.azimuth - truth.azimuth) < 1e-9
        && noLoc.elevation === 50);
  }

  /* ---- one /config request at a time ----
   * With Home Assistant slow or unreachable, every pause of the slider asked
   * again and waited out the timeout. Concurrent callers share one request. */
  {
    const haShared = JSON.parse(execFileSync(process.execPath, ['-e', `
      let calls = 0;
      global.fetch = (url) => { calls++; return new Promise((r) => setTimeout(() => r({ ok: true, json: async () => ({ time_zone: 'Asia/Kolkata', latitude: 13, longitude: 80 }) }), 50)); };
      const ha = require(${JSON.stringify(path.join(APP, 'lib', 'ha'))});
      Promise.all([ha.config(), ha.location(), ha.config(), ha.location(), ha.config()]).then((r) => {
        process.stdout.write(JSON.stringify({ calls, tz: r[0].time_zone, lat: r[1].lat, keys: Object.keys(r[0]) }));
      });
    `], { env: Object.assign({}, process.env, { HA_URL: 'http://ha.invalid', HA_TOKEN: 't', SUPERVISOR_TOKEN: '', FPS_ENV_FILE: '' }) }).toString());
    ok('Home Assistant\'s configuration is asked once for many callers at a time, and still hands out only the zone',
      haShared.calls === 1 && haShared.tz === 'Asia/Kolkata' && haShared.lat === 13 && haShared.keys.join() === 'time_zone', JSON.stringify(haShared));
    const storeSrc = fs.readFileSync(path.join(APP, 'public', 'js', 'store.js'), 'utf8');
    ok('while the slider moves, the last sun the server gave stands until a newer one arrives',
      /if \(!S\.when \|\| cfg\.source !== 'entity' \|\| !p\) return states;/.test(storeSrc) && /S\.when = null;\s*S\.sunPreview = null;/.test(main));
  }

  /* ---- the house card's date ---- */
  {
    const vm = require('vm');
    const ctx = { HTMLElement: class {}, customElements: { define() {} }, window: { customCards: [] }, document: {}, SunModel: require(path.join(APP, 'lib', 'sun')),
      FPS_DATA: { project: {} } };
    vm.runInNewContext(read('lib/card-overview.js'), ctx);
    const at = new Date(Date.UTC(2026, 8, 21, 20, 0));          // 21 Sep 20:00 UTC = 22 Sep 01:30 in Kolkata
    const server = { config: { time_zone: 'Asia/Kolkata' }, locale: { time_zone: 'server' } };
    const local = { config: { time_zone: 'Asia/Kolkata' }, locale: { time_zone: 'local' } };
    const old = { config: { time_zone: 'Asia/Kolkata' } };
    ok('the house card\'s date is the house\'s when Home Assistant says so, and the device\'s when it says local',
      ctx.fpsShortDate(at, ctx.fpsHouseZone(server)) === 'Tue, 22/Sep/26' && ctx.fpsHouseZone(local) === null
        && ctx.fpsShortDate(at, ctx.fpsHouseZone(old)) === 'Tue, 22/Sep/26' && ctx.fpsShortDate(at, 'UTC') === 'Mon, 21/Sep/26');
  }
};
