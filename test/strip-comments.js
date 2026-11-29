'use strict';
/* The card bundle carries the shared renderer without its comments
 * (lib/strip-comments.js). That is only safe if it is the same program, so:
 *
 *   - the tokenizer keeps every string, template and regex literal intact,
 *     drops only real comments, and never removes a line break ASI needs;
 *   - every stripped renderer file still parses;
 *   - loaded in Node, the stripped modules draw the golden scenes exactly as
 *     the readable ones do — `toSvg` and `scene.light`, byte for byte. */
module.exports = function (ok) {
  const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
  const ROOT = path.join(__dirname, '..');
  const APP = path.join(ROOT, 'floorplan_studio', 'app');
  const { stripComments } = require(path.join(APP, 'lib', 'strip-comments'));
  const cardBuild = require(path.join(APP, 'lib', 'card-build'));

  console.log('\n== comments stripped from the bundle ==');

  /* ---- the tokenizer ---- */
  const run = (src) => vm.runInNewContext(stripComments(src));
  const cases = [
    ['a string holding // and /* stays whole', `'a // b /* c */ d'`, 'a // b /* c */ d'],
    ['so does a double-quoted one with an escaped quote', `"x \\" // y"`, 'x " // y'],
    ['and a template, nested templates and all', 'const v = 2; `a /* ${`b // ${v}`} */ c`', 'a /* b // 2 */ c'],
    ['a regex holding // and a class with /', `/\\/\\/[/*]x/.source`, '\\/\\/[/*]x'],
    ['a division is not a regex', 'const a = 8, b = 2, c = 2; (a) / b / c', 2],
    ['a regex after return', '(function () { return /a\\/b/.test("a/b"); })()', true],
    ['a property named like a keyword divides', 'const o = { in: 6 }; o.in / 2 / 3', 1],
    ['a line comment goes, the code before it stays', 'const x = 1; // gone\nx + 1', 2],
    ['a block comment across lines still ends the statement (ASI)', 'let a = 1\n/* one\ntwo */\na = 3\na', 3],
    ['a block comment within a line leaves a space', 'typeof/* gone */1', 'number'],
    ['a URL in a string survives', `'http://www.w3.org/2000/svg'`, 'http://www.w3.org/2000/svg'],
    ['a template keeps its own spacing and lines', '`  a\n\n    b  `', '  a\n\n    b  '],
  ];
  const bad = [];
  for (const [label, src, want] of cases) {
    let got;
    try { got = run(src); } catch (e) { got = 'threw ' + e.message; }
    if (got !== want) bad.push(`${label}: got ${JSON.stringify(got)} from ${JSON.stringify(stripComments(src))}`);
  }
  ok(`the tokenizer drops comments and nothing else (${cases.length} cases)`, bad.length === 0, bad.join('; '));
  ok('and leaves no comment behind', !/\/\/|\/\*/.test(stripComments('a(); // x\n/* y */ b(); /** z\n */ c();')));

  /* ---- every renderer file ---- */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fps-strip-'));
  let before = 0, after = 0;
  const broken = [];
  for (const name of cardBuild.SHARED) {
    const src = cardBuild.readSource(name);
    const out = stripComments(src);
    before += src.length; after += out.length;
    try { new vm.Script(out, { filename: name }); } catch (e) { broken.push(`${name}: ${e.message}`); }
    fs.writeFileSync(path.join(dir, name), out);
  }
  ok(`every bundled renderer file still parses without its comments (${(before / 1024).toFixed(0)} KiB → ${(after / 1024).toFixed(0)} KiB)`,
    broken.length === 0 && after < before * 0.8, broken.join('; '));

  /* ---- the same program ---- */
  const lib = require(path.join(APP, 'defaults', 'library.json'));
  const themes = require(path.join(APP, 'defaults', 'themes.json'));
  const boundaries = require(path.join(APP, 'defaults', 'boundaries.json'));
  const flooring = require(path.join(APP, 'defaults', 'flooring.json'));
  const theme = themes.themes.frosted.plan;
  const S = require(path.join(ROOT, 'tools', 'make-showcase.js'));
  const house = require(path.join(ROOT, 'test', 'house', 'test-house.project.json'));
  const readable = require(path.join(APP, 'lib', 'plan-scene'));
  const stripped = require(path.join(dir, 'plan-scene.js'));
  const strippedLC = require(path.join(dir, 'light-canvas.js'));
  const lamps = {};
  for (const f of house.floors) {
    for (const it of readable.lightItems(f.items || [])) {
      if (typeof it.entity === 'string' && it.entity.startsWith('light.')) lamps[it.entity] = { state: 'on', attributes: { brightness: 200 } };
    }
  }
  const scenes = [];
  for (const hm of ['06:20', '11:30', '15:30', '19:15', '21:40']) {
    for (const compositing of ['flat', undefined]) {
      const when = new Date(`2026-09-21T${hm}:00Z`);
      scenes.push([`demo ${hm}${compositing ? ' flat' : ''}`, S.project, S.floor,
        { states: S.statesFor(Object.assign({}, S.STILL, { when })), boundaries, flooring, when, compositing, motion: true }]);
    }
  }
  for (const f of house.floors) {
    scenes.push([`test house ${f.id}`, house, f, { states: lamps, boundaries, flooring, when: new Date(Date.UTC(2026, 8, 21, 23, 40)), compositing: 'flat' }]);
  }
  const differ = [];
  for (const [label, project, floor, opts] of scenes) {
    for (const light of [undefined, 'both']) {
      const o = Object.assign({}, opts, light ? { light } : {});
      const a = readable.build(project, floor, lib, theme, o), b = stripped.build(project, floor, lib, theme, o);
      if (readable.toSvg(a) !== stripped.toSvg(b)) differ.push(`${label}${light ? ' +data' : ''}: toSvg`);
      if (JSON.stringify(a.light) !== JSON.stringify(b.light)) differ.push(`${label}${light ? ' +data' : ''}: light`);
      if (JSON.stringify(a.roomLevels) !== JSON.stringify(b.roomLevels)) differ.push(`${label}: room levels`);
    }
  }
  ok(`the stripped renderer draws every golden scene byte for byte the same (${scenes.length} scenes, with and without the light data)`,
    differ.length === 0, differ.slice(0, 5).join('; '));
  ok('and the stripped light canvas is the same module', JSON.stringify(Object.keys(strippedLC)) === JSON.stringify(Object.keys(require(path.join(APP, 'lib', 'light-canvas'))))
    && JSON.stringify(strippedLC.viewFor({ sceneW: 1000, sceneH: 800, unitPx: 6, maxPx: 1.5e6, visible: [400, 300, 600, 450] }))
      === JSON.stringify(require(path.join(APP, 'lib', 'light-canvas')).viewFor({ sceneW: 1000, sceneH: 800, unitPx: 6, maxPx: 1.5e6, visible: [400, 300, 600, 450] })));
  fs.rmSync(dir, { recursive: true, force: true });

  /* ---- the bundle ---- */
  const built = cardBuild.build({ project: S.project, library: lib, themes, boundaries, flooring, controls: require(path.join(APP, 'defaults', 'controls.json')) }, { version: 'test' });
  ok('the card bundle carries the renderer without its comments, and still parses',
    (() => { try { new vm.Script(built.content); return true; } catch (e) { return false; } })()
      && !built.content.includes('That is the whole trick: one flat dim makes the house read as night'));
};
