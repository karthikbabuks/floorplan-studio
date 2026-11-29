'use strict';
/* The device benchmark page (floorplan_studio/app/public/bench.html).
 *
 * The page itself only means anything on the device it runs on, so what is
 * pinned here is that it is served the way the editor is (relative URLs, so
 * it works behind Ingress), that it draws only the invented houses and never
 * touches the API or the user's project, that it sends nothing, that its
 * results carry no project content, and that the measuring parts which need
 * no DOM do what the page relies on. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

module.exports = async function ({ ok, okAsync, withServer }) {
  console.log('\n== device benchmark ==');
  const ROOT = path.join(__dirname, '..');
  const APP = path.join(ROOT, 'floorplan_studio', 'app');
  const PUB = path.join(APP, 'public');
  const Bench = require(path.join(PUB, 'js', 'bench.js'));
  const PS = require(path.join(APP, 'lib', 'plan-scene'));
  const Sun = require(path.join(APP, 'lib', 'sun'));

  ok('the bench houses match the showcase, test/house and defaults (node tools/make-bench-houses.js)', (() => {
    try { execFileSync(process.execPath, [path.join(ROOT, 'tools', 'make-bench-houses.js'), '--check'], { encoding: 'utf8', stdio: 'pipe' }); return true; } catch (e) { return false; }
  })());
  const doc = JSON.parse(fs.readFileSync(path.join(PUB, 'bench-houses.json'), 'utf8'));
  const testHouse = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'house', 'test-house.project.json'), 'utf8'));
  ok('the bench houses are the invented ones: the showcase and test/house', doc.houses.map((h) => h.label).join() === 'Demo house,Test house'
    && doc.houses[0].project.name === require(path.join(ROOT, 'tools', 'make-showcase.js')).project.name
    && JSON.stringify(doc.houses[1].project) === JSON.stringify(testHouse));

  const html = fs.readFileSync(path.join(PUB, 'bench.html'), 'utf8');
  const srcs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  ok('bench.html asks for nothing by an absolute path (Ingress)', srcs.length > 0 && srcs.every((u) => !u.startsWith('/') && !/^[a-z]+:/i.test(u)), srcs.filter((u) => u.startsWith('/')).join(', '));
  ok('bench.html loads the scene stack and the bench script, and not the API', ['js/plan-scene.js', 'js/sun.js', 'js/bench.js'].every((s) => srcs.includes(s)) && !srcs.includes('js/api.js'));

  const code = fs.readFileSync(path.join(PUB, 'js', 'bench.js'), 'utf8');
  ok('the bench sends nothing: no POST, beacon, XHR or socket', !/method\s*:|sendBeacon|XMLHttpRequest|WebSocket|EventSource/.test(code));
  const fetched = [...code.matchAll(/fetch\(\s*'([^']+)'/g)].map((m) => m[1]);
  ok('the bench fetches only bench-houses.json: no api/ call, no project', fetched.join() === 'bench-houses.json'
    && !/['"`]api\/|API\.|bootstrap|localStorage/.test(code.replace(/\/\*[\s\S]*?\*\//g, '')));

  await okAsync('the server serves bench.html, js/bench.js and bench-houses.json', () => withServer({}, async (port) => {
    const get = (p) => fetch(`http://127.0.0.1:${port}/${p}`);
    const [a, b, c] = await Promise.all([get('bench.html'), get('js/bench.js'), get('bench-houses.json')]);
    const served = await c.json();
    return a.status === 200 && /text\/html/.test(a.headers.get('content-type'))
      && b.status === 200 && /javascript/.test(b.headers.get('content-type'))
      && c.status === 200 && served.houses.length === 2;
  }));

  /* ---- the parts that run without a DOM ---- */
  const s = Bench.stats([5, 1, 3, 2, 4]);
  ok('bench stats: median, min, max and p95', s.n === 5 && s.median === 3 && s.min === 1 && s.max === 5 && s.p95 === 5);
  ok('bench stats of nothing are empty, not NaN', Bench.stats([]).median === null);

  const facts = Bench.deviceFacts(
    { userAgent: 'UA', hardwareConcurrency: 4, deviceMemory: 2, connection: { saveData: false, effectiveType: '4g' } },
    { devicePixelRatio: 2, screen: { width: 800, height: 1280 }, innerWidth: 800, innerHeight: 1200, matchMedia: () => ({ matches: true }) });
  ok('bench device facts are read from navigator and window', facts.hardwareConcurrency === 4 && facts.deviceMemory === 2
    && facts.devicePixelRatio === 2 && facts.saveData === false && facts.reducedMotion === true && facts.screen.width === 800);
  ok('bench device facts tolerate a browser that reports little', Bench.deviceFacts({}, {}).deviceMemory === null);

  const src = (h) => Object.assign({ label: h.label, project: h.project, states: h.states, when: h.when, theme: doc.theme }, doc.registries);
  const input = Bench.prepare(PS, Sun, src(doc.houses[0]));
  ok('bench demo: at night, with lamps on, on its one floor', input.when instanceof Date && input.lights.length > 0 && input.main && input.floors.length === 1);
  const builds = Bench.benchBuilds(PS, input, { budgetMs: 50, max: 3 });
  const row = builds[0];
  ok('bench builds time flat and blend and see the night layer', builds.length === 1 && row.night === true
    && row.flat.warm.n >= 3 && row.blend.warm.n >= 3 && isFinite(row.flat.firstMs) && row.nodes > 100);

  const multi = Bench.prepare(PS, Sun, src(doc.houses[1]));
  const multiBuilds = Bench.benchBuilds(PS, multi, { budgetMs: 20, max: 3 });
  ok('bench test house: the darkest hour is found from its location', multi.when instanceof Date && /darkest/.test(multi.nightNote));
  ok('bench test house: every floor builds, the heaviest is measured', multiBuilds.length === testHouse.floors.length
    && multi.floors.includes(multi.main) && multi.lights.length > 0);
  /* Device facts and timings only: no floor id, room, item or entity name
   * from a house may reach the results the user copies. */
  const names = new Set();
  for (const h of doc.houses) {
    for (const f of h.project.floors) {
      for (const k of [f.id, f.name]) if (k) names.add(String(k));
      for (const r of f.rooms || []) for (const k of [r.id, r.name]) if (k) names.add(String(k));
      for (const it of f.items || []) for (const k of [it.id, it.name, it.entity]) if (typeof k === 'string' && k) names.add(k);
    }
    names.add(h.project.name);
  }
  const copied = JSON.stringify({ builds: multiBuilds, rows: Bench.rows({ facts: {}, projects: [{ label: 'Test house', floors: 5, lights: 3, mainFloor: 1, builds: multiBuilds }] }) });
  const leaked = [...names].filter((n) => n.length > 2 && copied.includes(JSON.stringify(n)));
  ok('bench results name no floor, room, item or entity', leaked.length === 0, leaked.slice(0, 5).join(', '));
  const sunOff = Bench.nightFor(Sun, { sun: { enabled: false } }, {});
  ok('bench on a house with the sun off: no night, said so', sunOff.when === null && /sun is off/.test(sunOff.note));
  const flip = Bench.flipped({ 'light.a': { state: 'on', attributes: {} } }, 'light.a');
  ok('bench lamp toggle flips one state', flip['light.a'].state === 'off');

  const result = (f, t) => ({
    facts: f, display: { refreshMs: 16.7 },
    projects: [{ label: 'x', mainFloor: 1, builds: [{ floor: 1, flat: { warm: { median: t.build } }, blend: { warm: {} } }],
      paint: { dom: { median: t.paint / 2 }, layout: { median: t.paint / 2 }, warm: { median: t.paint + 33.4 } },
      canvas: [{ fraction: 0.33, median: t.light / 2 }, { fraction: 0.5, median: t.light }, { fraction: 1, median: t.light * 3 }],
      panzoom: { frames: { p95: t.pan } } }],
  });
  const fast = { build: 3, paint: 4, light: 2, pan: 17 };
  ok('bench verdict: Save-Data means low', Bench.recommend(result({ saveData: true, hardwareConcurrency: 8, deviceMemory: 8 }, fast)).tier === 'low');
  ok('bench verdict: 4 threads or 2 GB means low', Bench.recommend(result({ hardwareConcurrency: 4, deviceMemory: 4 }, fast)).tier === 'low');
  ok('bench verdict: 8 threads and 8 GB with fast timings is high', Bench.recommend(result({ hardwareConcurrency: 8, deviceMemory: 8 }, fast)).tier === 'high');
  ok('bench verdict: waiting for the display is not counted as paint', Bench.recommend(result({ hardwareConcurrency: 8, deviceMemory: 8 }, fast)).firstRenderMs < 15);
  ok('bench verdict: a slow first render steps down one', Bench.recommend(result({ hardwareConcurrency: 6, deviceMemory: 4 }, { build: 30, paint: 15, light: 5, pan: 17 })).tier === 'low');
  ok('bench verdict: no deviceMemory (Safari) and fast timings may step up to high', Bench.recommend(result({ hardwareConcurrency: 6 }, fast)).tier === 'high');
  ok('bench verdict: a juddering pan steps down', Bench.recommend(result({ hardwareConcurrency: 6, deviceMemory: 4 }, Object.assign({}, fast, { pan: 50 }))).tier === 'low');
  /* The dashboard card's own auto pick, which the page reports beside its
   * verdict: the same signals, then this device's first render at that level
   * against the card's budget — and, unlike the bench's verdict, it never
   * steps up for a browser that does not say how much memory it has. */
  const pick = (f, tm) => Bench.cardPick(result(f, tm));
  ok('the bench reports the level the dashboard card would pick: its signals, then the light at that level',
    pick({ hardwareConcurrency: 8, deviceMemory: 8 }, fast).tier === 'high'
      && pick({ hardwareConcurrency: 8, deviceMemory: 8 }, { build: 3, paint: 4, light: 5, pan: 17 }).tier === 'balanced'   // high's light row is 3x: 15 ms
      && pick({ hardwareConcurrency: 6, deviceMemory: 4 }, fast).tier === 'balanced'
      && pick({ hardwareConcurrency: 6, deviceMemory: 4 }, { build: 60, paint: 40, light: 4, pan: 17 }).tier === 'balanced'      // a slow build is not the light
      && pick({ hardwareConcurrency: 6, deviceMemory: 4 }, { build: 3, paint: 4, light: 20, pan: 17 }).tier === 'low'
      && pick({ hardwareConcurrency: 6 }, fast).tier === 'balanced' && Bench.recommend(result({ hardwareConcurrency: 6 }, fast)).tier === 'high');
  ok('and says why', /the light took 20 ms/.test(pick({ hardwareConcurrency: 6, deviceMemory: 4 }, { build: 3, paint: 4, light: 20, pan: 17 }).why));
  const table = Bench.rows(Object.assign(result(facts, fast), { projects: [{ label: 'Demo house', floors: 1, lights: 3, mainFloor: 1, builds }] }));
  ok('bench table lists the device and every build', table.some((r) => r.section === 'Device') && table.filter((r) => /^build/.test(r.what)).length === 2);
};
