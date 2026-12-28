/* Optional Playwright regression test. No server or Home Assistant required.
 * All editor files and synthetic API responses are supplied in memory. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const app = path.join(__dirname, '..', 'floorplan_studio', 'app');
const project = require('../floorplan_studio/samples/demo-house.project.json');
const registries = Object.fromEntries(['themes', 'library', 'controls', 'flooring', 'boundaries']
  .map(name => [name, require(path.join(app, 'defaults', name + '.json'))]));
project.sun = { enabled: true, source: 'location', location: { lat: 35, lon: 25 } };
const floor = project.floors[0];
floor.items[1].entity = null;
floor.openings[0].covering = { entity: 'cover.entry_blind' };
const errors = [];

async function load(page) {
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.hostname !== 'studio.invalid' || route.request().method() !== 'GET') {
      errors.push('Unexpected request ' + file);
      return route.abort();
    }
    if (file === 'api/bootstrap') return route.fulfill({ json: { project, ...registries, haConfigured: false } });
    if (file === 'api/project/stream') return route.fulfill({ status: 204 });
    if (file.startsWith('api/')) return route.fulfill({ json: {} });
    const local = path.join(app, 'public', file);
    return route.fulfill({ path: fs.existsSync(local) ? local : path.join(app, 'lib', path.basename(file)) });
  });
  await page.goto('https://studio.invalid/');
  await page.waitForSelector('#libraryList .lib-item', { state: 'attached', timeout: 5000 });
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 840 } });
    await load(page);
    const initial = await page.evaluate(() => JSON.stringify(Store.S.project));
    const palette = page.locator('#libraryList .lib-item');
    assert(await palette.count() < Object.keys(registries.library.types).length / 2);
    const preview = await palette.first().elementHandle();
    await preview.click();
    assert(await preview.evaluate(button => button.isConnected), 'arming reuses palette nodes');
    await page.click('#btnStopPlacing');
    await page.fill('#libSearch', 'sofa furniture');
    await page.press('#libSearch', 'Enter');
    assert.equal(await page.evaluate(() => Store.S.armed?.kind), 'furniture');
    await page.click('#btnOnPlan');
    await page.fill('#libSearch', 'light.demo_living');
    await page.press('#libSearch', 'Enter');
    assert.equal(await page.evaluate(() => Store.selected().id), 'living-light');
    assert.equal(await page.evaluate(() => Store.S.tool), 'select');
    await page.fill('#libSearch', 'cover.entry_blind');
    await page.click('.plan-object');
    assert.equal(await page.evaluate(() => Store.selected().id), 'front-door');
    await page.fill('#libSearch', '');
    await page.click('#btnUnbound');
    assert.deepEqual(await page.locator('.plan-object').evaluateAll(rows => rows.map(r => r.dataset.id)), ['kitchen-light']);
    await page.click('#btnUnbound');
    await page.click('.plan-object[data-id="living"]');
    await page.selectOption('.inspector-nav select', { label: 'Walls & railings' });
    assert(await page.locator('#inspector').evaluate(box => box.scrollTop > 0));
    await page.click('.inspector-nav button');
    assert(await page.isChecked('#advancedMode'));
    await page.click('.plan-object[data-id="kitchen-light"]');
    assert.equal(await page.locator('#inspector').evaluate(box => box.scrollTop), 0);
    await page.click('#btnLibrary');
    assert.equal(await page.inputValue('#libSearch'), 'sofa furniture');
    assert.equal(await page.evaluate(() => JSON.stringify(Store.S.project)), initial);
    await page.evaluate(() => {
      Store.S.project.dashboard.autosave = false;
      const items = Store.S.project.floors[0].items;
      items.push({ id: 'outlet', kind: 'device', type: 'plug', entity: 'switch.outlet', at: [5, 5],
        props: { variant: 'rectangular_heater', rot: 90 } },
      { id: 'appliance', kind: 'furniture', type: 'washer_unit', at: [3, 3], props: {} });
      Store.select('item', 'outlet');
    });
    const appliance = page.getByLabel('Show as appliance', { exact: true });
    await appliance.selectOption('geyser', { timeout: 3000 });
    const changed = await page.evaluate(() => Store.selected());
    assert.equal(changed.entity, 'switch.outlet');
    assert.equal(changed.type, 'geyser');
    assert.equal(changed.props.variant, 'rectangular_heater');
    assert.equal(changed.props.smartPlug, true);
    await appliance.selectOption('plug', { timeout: 3000 });
    assert.equal(await page.evaluate(() => Store.selected().props.smartPlug), undefined);
    await page.evaluate(() => Store.select('item', 'appliance'));
    await page.getByRole('button', { name: 'Smart plug', exact: true }).click({ timeout: 3000 });
    const manual = page.getByPlaceholder('or type an entity id…');
    await manual.fill('sensor.test');
    await manual.press('Enter');
    assert(await manual.isVisible());
    await manual.fill('switch.washer');
    await manual.press('Enter');
    const washer = await page.evaluate(() => Store.selected());
    assert.equal(washer.entity, 'switch.washer');
    assert.equal(washer.props.smartPlug, true);
    await page.locator('#inspector .entity-pick button[title="Clear"]').first().click({ timeout: 3000 });
    assert.equal(await page.evaluate(() => Store.selected().props.smartPlug), undefined);
    await page.close();

    const touch = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
    await load(touch);
    await touch.tap('#btnMore');
    assert.equal(await touch.evaluate(() => document.activeElement.id), 'btnDashboard');
    await touch.keyboard.press('Escape');
    assert.equal(await touch.evaluate(() => document.activeElement.id), 'btnMore');
    await touch.tap('#btnRail');
    await touch.tap('.tool[data-tool="aperture"]');
    await touch.selectOption('#openingType', 'window');
    assert.equal(await touch.evaluate(() => Store.S.openingType), 'window');
    await touch.tap('#btnStopPlacing');
    await touch.tap('#btnRail');
    await touch.tap('#btnOnPlan');
    await touch.tap('.plan-object[data-id="living"]');
    await touch.waitForSelector('body.insp-open .inspector');
    await touch.tap('#btnInspector');
    await touch.waitForSelector('.inspector', { state: 'hidden' });
    for (const [width, height] of [[320, 640], [375, 812], [541, 760], [768, 1024], [812, 375], [901, 768], [1024, 768]]) {
      await touch.setViewportSize({ width, height });
      if (process.env.FPS_TEST_SCREENSHOTS) await touch.screenshot({ path: path.join(process.env.FPS_TEST_SCREENSHOTS, 'editor-' + width + '.png') });
      const dimensions = await touch.evaluate(() => {
        const bar = document.querySelector('#quickBar');
        const canvas = document.querySelector('#canvasScroll');
        bar.scrollLeft = bar.scrollWidth;
        const last = bar.querySelector('.quick-btn:last-child[data-action="finish-poly"]');
        return {
          width: document.documentElement.scrollWidth, bar: bar.offsetHeight, height: canvas.clientHeight,
          left: document.querySelector('#snapToggle').getBoundingClientRect().left,
          offset: document.querySelector('.workspace').scrollLeft,
          statusFits: [...document.querySelectorAll('.statusbar input, .statusbar select, #sunReadout, #btnSave')]
            .every(el => el.getBoundingClientRect().right <= innerWidth + 1),
          reachable: last.getBoundingClientRect().right <= innerWidth + 1,
          fit: document.querySelector('#zoomFit').getBoundingClientRect().right <= innerWidth + 1,
        };
      });
      if (process.env.FPS_TEST_SCREENSHOTS) console.log(width, dimensions);
      assert(dimensions.left >= 0 && dimensions.offset === 0 && dimensions.statusFits && dimensions.reachable && dimensions.fit && dimensions.width <= width && dimensions.bar < 85
        && dimensions.height >= height / 2, JSON.stringify({ width, height, dimensions }));
    }
    assert.deepEqual(errors, []);
    console.log('Editor checks passed for palette reuse, search, binding filters, inspector, mobile placement and responsive layout.');
  } finally { await browser.close(); }
})().catch(err => { console.error(errors, err); process.exitCode = 1; });
