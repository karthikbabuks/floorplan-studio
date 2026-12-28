/* Optional Playwright test against the generated, offline synthetic demo. */
'use strict';
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const width of [320, 375, 768, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('**/*', route => route.request().url().startsWith('file:')
        ? route.continue() : route.abort());
      await page.goto(pathToFileURL(join(__dirname, '../docs/demo/index.html')).href);
      const house = page.locator('.fps-house');
      const toggle = page.locator('.fps-house-head');
      const weather = page.locator('.fps-house-wx');
      const details = page.locator('.fps-counts, .fps-chips, .fps-people');
      const expanded = async () => {
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
        assert.equal(await details.count(), 3);
        for (const row of await details.all()) assert(await row.isVisible());
      };
      await expanded();
      const initial = await house.boundingBox();
      assert.equal(await toggle.locator('svg').count(), 0);
      await page.locator('.fps-house-title').tap();
      const folded = await house.boundingBox();
      assert(folded.height < initial.height);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      for (const row of await details.all()) assert(await row.isHidden());
      assert(await weather.isVisible());
      await weather.tap();
      assert(await page.locator('#toast').isVisible());
      await page.evaluate(() => window.demo.goTo(740));
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert(await page.locator('.fps-counts').isHidden());
      await toggle.press('Enter');
      await expanded();
      await toggle.press('Space');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.locator('.fps-house-date').tap();
      await page.locator('.fps-cnt').first().tap();
      await page.locator('.fps-chip-action').first().tap();
      await expanded();
      await toggle.tap();
      await page.reload();
      await expanded();
      assert.deepEqual(errors, []);
      console.log(width, 'px, expanded and collapsed heights', initial.height, folded.height);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
