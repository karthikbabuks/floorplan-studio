/* Optional browser regression test, using the local generated card and
 * synthetic states only. A live update is delivered DURING a press. */
'use strict';
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const width of [1366, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: true, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => route.request().url().startsWith('file:') ? route.continue() : route.abort());
      await page.goto(pathToFileURL(join(__dirname, '../docs/demo/index.html')).href);
      const badge = page.locator('.fps-hit-chip[data-id="living"]');
      await badge.tap({ timeout: 5000 });
      assert.match(await page.locator('.fps-room').innerText(), /living/i);
      await page.locator('[data-action="close"]').tap();
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        const room = { id: 'studio', name: 'Art Studio', shape: 'rect', rect: [0, 0, 18, 14] };
        const items = ['light.east', 'light.west', 'light.east', 'switch.relay'].map((entity, i) => ({
          id: 'lamp' + i, type: 'spot', kind: 'fixture', room: 'studio', entity, at: [3 + i * 4, 3],
        }));
        const states = {
          'light.east': { state: 'off', attributes: { friendly_name: 'Art Studio East' } },
          'light.west': { state: 'off', attributes: { friendly_name: 'Art Studio West' } },
          'switch.relay': { state: 'off', attributes: { friendly_name: 'Art Studio Relay' } },
        };
        for (const [i, name] of ['Preset — Art Studio — Early morning', 'Preset — Art Studio — Late evening',
          'Set Art Studio track lighting to warm white', 'Set Art Studio track lighting to cool white',
          'Art Studio Blue', 'Art Studio Blue'].entries()) {
          states['scene.art_studio_' + i] = { state: 'unknown', attributes: { friendly_name: name } };
        }
        card._floor = { id: 'study', items, rooms: [room], extent: { w: 18, h: 14 } };
        card._bound = null;
        window.calls = [];
        card.hass = { states, callService: (...args) => { window.calls.push(args); } };
        card.toggleControls('studio', false, 'chip');
      });
      const panel = page.locator('.fps-panel');
      const labels = await panel.locator('.fps-tile-label').allTextContents();
      assert.equal(labels.length, 9);
      assert.equal(new Set(labels).size, labels.length);
      assert(labels.every(l => !l.includes('…')));
      assert(labels.includes('Preset — Early morning') && labels.includes('Set track lighting to cool white'));
      assert(await panel.locator('.fps-tile-label').evaluateAll(els => els.every(e => e.scrollWidth <= e.clientWidth + 1)));
      if (process.env.FPS_TEST_SCREENSHOTS) await page.screenshot({ path: join(process.env.FPS_TEST_SCREENSHOTS, 'actions-' + width + '.png') });
      const spots = panel.locator('.fps-btn').filter({ hasText: /^Spot / });
      await spots.scrollIntoViewIfNeeded();
      const box = await spots.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      // Simulate a browser which suppressed the click following a room
      // tap. A genuine new press within 700 ms must not be swallowed.
      await page.evaluate(() => { window.demo.cards[1]._tapEndedAt = performance.now(); });
      await page.mouse.down();
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        card._hass.states['light.east'].attributes.brightness = 42;
        card.render();
      });
      await page.mouse.up();
      const calls = () => page.evaluate(() => window.calls);
      assert.deepEqual(await calls(), [
        ['light', 'turn_on', { entity_id: ['light.east', 'light.west'] }],
        ['switch', 'turn_on', { entity_id: ['switch.relay'] }],
      ]);
      await page.waitForFunction(() => window.demo.cards[1].shadowRoot.querySelector('.fps-btn[aria-busy="true"]'), null, { timeout: 1500 });
      const confirm = (...ids) => page.evaluate(ids => {
        const card = window.demo.cards[1];
        for (const id of ids) card._hass.states[id].state = 'on';
        card.render();
      }, ids);
      await confirm('light.east');
      assert(await spots.isDisabled());
      await spots.dispatchEvent('click');
      assert.equal((await calls()).length, 2);
      await panel.getByText('Preset — Early morning', { exact: true }).tap();
      assert.deepEqual((await calls()).slice(2), [['scene', 'turn_on', { entity_id: 'scene.art_studio_0' }]]);
      await spots.tap();
      assert.deepEqual((await calls()).slice(3), [
        ['light', 'turn_off', { entity_id: ['light.east', 'light.west'] }],
        ['switch', 'turn_off', { entity_id: ['switch.relay'] }],
      ]);
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        card._hass.states['light.east'].state = 'off';
        card.render();
      });
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        card._hass.callService = () => Promise.reject(new Error('Simulated failure'));
      });
      await spots.tap();
      await page.waitForFunction(() => window.demo.cards[1].shadowRoot.textContent.includes('3 unconfirmed'));
      // A retry belongs to the original tap, even with map pulses hidden.
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        Object.assign(card._config, { retries: 1, optimisticMs: 300, retryMs: 1000, pendingStyle: false });
        window.calls = [];
        card._hass.callService = (...args) => { window.calls.push(args); };
      });
      await spots.tap();
      await page.waitForFunction(() => window.calls.length === 5);
      assert(await spots.isDisabled());
      await spots.dispatchEvent('click');
      assert.equal((await calls()).length, 5);
      await confirm('light.east', 'light.west', 'switch.relay');
      assert(await spots.isEnabled());
      // Without guesses, wait for both domain calls to finish.
      await page.evaluate(() => {
        const card = window.demo.cards[1];
        card._config.optimistic = false;
        window.finish = [];
        card._hass.callService = () => new Promise(resolve => window.finish.push(resolve));
      });
      await spots.tap();
      await spots.and(panel.locator(':disabled')).waitFor({ timeout: 1500 });
      await page.evaluate(() => window.finish[0]());
      assert(await spots.isDisabled());
      await page.evaluate(() => window.finish[1]());
      assert(await spots.isEnabled());
      const plug = await page.evaluate(() => {
        const card = window.demo.cards[1];
        card.closeControls();
        card._floor.items.push({ id: 'washer', type: 'washer_unit', kind: 'furniture', room: 'studio',
          entity: 'switch.washer', at: [6, 5], props: { smartPlug: true, data: { entity_id: 'switch.other' } } });
        card._hass.states['switch.washer'] = { state: 'off', attributes: {} };
        const calls = [];
        card._hass.callService = (...args) => { calls.push(args); };
        card.primaryForItem('washer');
        return { calls, label: card.describeItem('washer') };
      });
      assert.deepEqual(plug.calls, [['switch', 'toggle', { entity_id: 'switch.washer' }]]);
      assert.match(plug.label, /outlet off/i);
      assert.deepEqual(errors, []);
      console.log(width, 'px, room opening, distinct labels, uninterrupted group press and single scene tap passed');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
