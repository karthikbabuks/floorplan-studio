'use strict';
/* The dashboard card's light canvases, driven through the card's own
 * methods in a sandbox — no DOM, no canvas: the host is a stub that records
 * what it is asked to draw.
 *
 *   - a gesture that held back a state update for something this floor does
 *     not show still redraws the light for the settled view;
 *   - what is on screen is measured in the plan's frame, which a dashboard's
 *     CSS may have letterboxed inside the stack;
 *   - a card first painted while hidden draws its light the moment it gets a
 *     width, not after the resize debounce. */
module.exports = function (ok) {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const APP = path.join(__dirname, '..', 'floorplan_studio', 'app');
  const scene = require(path.join(APP, 'lib', 'plan-scene'));
  const Sun = require(path.join(APP, 'lib', 'sun'));
  const Controls = require(path.join(APP, 'lib', 'controls'));
  const EntityBindings = require(path.join(APP, 'lib', 'entity-bindings'));
  const LightCanvas = require(path.join(APP, 'lib', 'light-canvas'));
  const Quality = require(path.join(APP, 'lib', 'quality'));

  console.log('\n== the card\'s light canvases ==');

  const timers = [];
  let observer = null;
  let Card;
  const store = {};
  const nav = { hardwareConcurrency: 16, deviceMemory: 16 };
  const FPS_DATA = { project: {} };
  const docStub = { hidden: false, addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(fs.readFileSync(path.join(APP, 'lib', 'card-runtime.js'), 'utf8'), {
    HTMLElement: class {}, customElements: { define: (_, c) => { Card = c; } },
    window: { devicePixelRatio: 1, ResizeObserver: true, addEventListener() {} },
    ResizeObserver: class { constructor(cb) { observer = cb; } observe() {} },
    PlanScene: scene, SunModel: Sun, Controls, EntityBindings, LightCanvas, Quality,
    document: docStub,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
    setInterval: () => null, clearInterval: () => null, Promise,
    navigator: nav, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    console: { info() {} },
    FPS_DATA,
  });
  const classList = () => ({ add() {}, remove() {}, toggle() {} });
  const L = { width: 1000, height: 800, compositing: 'flat', night: { colour: '#050912', strength: 0.5 }, cuts: [], spill: [], tints: [], zones: {}, rooms: {} };
  const makeCard = () => {
    const card = Object.create(Card.prototype);
    const asked = [];
    card._config = { controls: true, quality: 'balanced' };
    card._built = true;
    card._stack = { classList: classList(), clientWidth: 400, clientHeight: 320, style: {} };
    card._frame = { clientWidth: 400, style: {} };
    card._extent = { w: 1000, h: 800 };
    card._light = L;
    card._lightHosts = { night: { paint(l, o) { asked.push(o); return 'kept'; }, clear() {}, reset() { card.resets = (card.resets || 0) + 1; } } };
    card.asked = asked;
    return card;
  };

  {
    const card = makeCard();
    card._floor = { items: [] };
    card._bound = ['cover.blind', 'light.hue', 'sun.sun'];
    card.sunBucket = () => 0;
    const signature = (position, hue, elevation) => card.signature({
      'cover.blind': { state: 'open', attributes: { current_position: position } },
      'light.hue': { state: 'on', attributes: { hs_color: [hue, 80] } },
      'sun.sun': { state: 'above_horizon', attributes: { elevation, azimuth: 170 } },
    });
    const initial = signature(25, 60, 15);
    ok('partial blind movement, lamp hue and solar elevation each invalidate the scene',
      initial !== signature(75, 60, 15) && initial !== signature(25, 20, 15)
      && initial !== signature(25, 60, 35) && initial === signature(25, 60, 15));
  }

  /* ---- a held update for something else ---- */
  {
    const card = makeCard();
    card._hass = { states: {} };
    card._sig = 'same';
    card.stateMap = () => ({});
    card.signature = () => 'same';            // nothing this floor shows changed
    card.applyView = () => {};
    card.syncZoomControls = () => {};
    timers.length = 0;
    card.setView({ k: 3, x: 0.5, y: 0.5 });   // the gesture
    card.render();                             // a state somewhere else changes mid-gesture
    const held = card._renderHeld === true;
    const before = card.asked.length;
    timers[timers.length - 1].fn();            // the view settles
    const after = card.asked.slice(before);
    ok('an update held back mid-gesture for something this floor does not show still redraws the light for the settled view',
      held && after.length === 1 && after[0].visible[0] === 500 && Math.abs(after[0].unitPx - 1.2) < 1e-9,
      JSON.stringify({ held, asked: after.length, visible: after[0] && after[0].visible }));
  }

  /* ---- what is on screen, in the frame ---- */
  {
    const card = makeCard();
    card._stack.clientWidth = 600; card._stack.clientHeight = 320;   // letterboxed by a dashboard's CSS
    card.fitFrame();
    card._view = { k: 2, x: 0.25, y: 0.25 };
    card.paintLight();
    const v = card.asked[0] && card.asked[0].visible;
    /* The frame is 400 x 320 (the plan's 1000:800) centred in 600 x 320:
     * x from 1/6 to 5/6 of the stack. */
    const want = [(0.25 - 1 / 6) / (2 / 3) * 1000, 0.25 * 800, (0.75 - 1 / 6) / (2 / 3) * 1000, 0.75 * 800];
    ok('what is on screen is measured in the plan\'s own frame when CSS has letterboxed it',
      !!v && v.every((x, i) => Math.abs(x - want[i]) < 1e-6) && card._frame.style.width === '66.6667%',
      JSON.stringify({ v, want, frame: card._frame.style }));
  }

  /* ---- quality levels ---- */
  {
    const card = makeCard();
    card._config = { controls: true };
    FPS_DATA.project.dashboard = { quality: 'low' };
    const fromDashboard = card.quality().tier;
    card._quality = null; card._config = { controls: true, quality: 'high' };
    const fromCard = card.quality().tier;
    card._quality = null; card._config = { controls: true, quality: 'low' };
    card._view = { k: 1, x: 0, y: 0 };
    card.paintLight();
    const o = card.asked[card.asked.length - 1];
    ok('the card\'s quality: beats the dashboard\'s, which is used when the card has none',
      fromDashboard === 'low' && fromCard === 'high');
    ok('and a low level draws its light coarser, unsoftened and never again on zoom',
      o.fraction === 0.33 && o.maxPx === 5e5 && o.soft === false && o.fade === false && o.rezoom === Infinity, JSON.stringify(o));
    delete FPS_DATA.project.dashboard;
  }
  {
    /* Auto on a large device: high, until it is over budget here. */
    const card = makeCard();
    card._config = { controls: true };
    let rendered = 0;
    card.render = () => { rendered++; };
    const start = card.quality();
    card.stepQualityDown('a test');
    const after = card._quality.tier;
    card.stepQualityDown('a test'); card.stepQualityDown('a test');
    const kept = JSON.parse(store['fps-quality']);
    ok('auto starts from the device\'s signals and steps down one level at a time, remembered with when and by which build, never below low',
      start.tier === 'high' && start.auto && after === 'balanced' && card._quality.tier === 'low'
        && kept.tier === 'low' && typeof kept.at === 'number' && typeof kept.v === 'string');
    ok('and each step draws the light afresh at the new level', card.resets === 2);
    /* A fresh card on this device starts where the last one was stepped to. */
    const next = makeCard();
    next._config = { controls: true };
    ok('and a card opened later on this device starts there', next.quality().tier === 'low');
    const pinned = makeCard();
    pinned._config = { controls: true, quality: 'high' };
    pinned.stepQualityDown('a test');
    ok('a level set explicitly is never stepped down', pinned.quality().tier === 'high');
    delete store['fps-quality'];
  }
  {
    /* What auto counts: the light's paint, of renders a person could see,
     * after the first; five before it decides. */
    const card = makeCard();
    card._config = { controls: true };
    card.render = () => {};
    const feed = (ms, o) => {
      card._lightMs = ms; card._lightDrawn = !(o && o.none);
      card._offscreen = !!(o && o.offscreen);
      docStub.hidden = !!(o && o.hidden);
      const was = card.quality().tier;
      card.watchQuality(card.quality());
      docStub.hidden = false;
      return card.quality().tier !== was;
    };
    card._renders = 0;
    const cold = feed(300);                                   // the cold first render
    const hiddenOnes = [feed(300, { offscreen: true }), feed(300, { hidden: true }), feed(300, { offscreen: true })];
    const none = feed(300, { none: true });                   // nothing drawn: no light cost
    const four = [feed(40), feed(40), feed(40), feed(40)];
    const fifth = feed(40);
    ok('auto steps down only on the light\'s paint, over five warm renders a person could see',
      !cold && hiddenOnes.every((x) => !x) && !none && four.every((x) => !x) && fifth && card.quality().tier === 'balanced',
      JSON.stringify({ cold, hiddenOnes, none, four, fifth, tier: card.quality().tier }));
    delete store['fps-quality'];
    const fast = makeCard();
    fast._config = { controls: true };
    fast.render = () => {};
    fast._renders = 1;
    for (let i = 0; i < 12; i++) { fast._lightMs = 3; fast._lightDrawn = true; fast.watchQuality(fast.quality()); }
    const pinned = makeCard();
    pinned._config = { controls: true, quality: 'high' };
    pinned.render = () => {};
    pinned._renders = 1;
    for (let i = 0; i < 12; i++) { pinned._lightMs = 300; pinned._lightDrawn = true; pinned.watchQuality(pinned.quality()); }
    ok('a fast light keeps its level, and an explicit level is never judged', fast.quality().tier === 'high' && pinned.quality().tier === 'high');
    delete store['fps-quality'];
  }

  /* ---- first painted while hidden ---- */
  {
    const card = makeCard();
    card._frame.clientWidth = 0;
    card._view = { k: 1, x: 0, y: 0 };
    card.paintLight();
    const waited = card.asked.length === 0 && card._lightWaiting === true;
    card.isConnected = true;
    card._root = {};
    card.fitWide = () => {};
    observer = null;
    card.attachResponsiveFit();
    card._frame.clientWidth = 400;
    timers.length = 0;
    observer();
    ok('a card first painted while hidden draws its light the moment it has a width, not after the debounce',
      waited && card.asked.length === 1 && card._lightWaiting === false, JSON.stringify({ waited, asked: card.asked.length }));
  }
};
