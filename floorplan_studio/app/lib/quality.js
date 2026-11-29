/**
 * quality.js — how much drawing a device gets: three levels, and which one.
 *
 * A wall tablet and a desktop draw the same plan, but not at the same cost.
 * The light canvases are where the difference lands, so a level is a handful
 * of numbers for them:
 *
 *              low            balanced         high
 *   light      0.33 x shown   0.5 x shown      1 x shown (pixel ratio <= 2)
 *   at most    0.5 MP         1.5 MP           4 MP
 *   redrawn    never on zoom  zoom > 1.5x      zoom > 1.25x
 *   lamp pool  6 stops        11 (as before)   16
 *   daylight   no softening   softened         softened
 *   sun patch  plain          far edge faded   far edge faded
 *   motion     still          as configured    as configured
 *   clock      5 min          2 min            2 min
 *
 * `compositing: 'blend'` is the dashboard's explicit choice and is honoured
 * at every level.
 *
 * Which level: `resolve(signals, override, ctx)`. An override ('low',
 * 'balanced', 'high') is taken as it is, always. 'auto' (or none) starts
 * from what the device says about itself — Save-Data, or two GB or four
 * threads, is low; eight and eight is high; anything else balanced — and not
 * above a level this device was recently stepped down to (`signals.stored`,
 * written by `record`): a step-down holds for a day and for one build of the
 * dashboard, after which auto tries one level up again (`capOf`).
 *
 * Then the device's own timings decide, through a `sampler`: only what the
 * level controls is judged — the light canvases' paint, not the scene build
 * or the DOM patch, which no level makes cheaper — over the median of the
 * first several warm renders a person could see, then a rolling window, each
 * against the current level's light budget. Over it, one level down. Nothing
 * steps up within a session, so it cannot loop.
 *
 * Pure and dependency-free: Node tests it, the card and the editor use it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Quality = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TIERS = ['low', 'balanced', 'high'];

  /* What the light canvases may take per render at each level, in ms
   * (median). Low has nowhere further down to go. */
  const LIGHT_BUDGET = { high: 12, balanced: 12, low: Infinity };
  /* How long a step-down holds before auto tries one level up again. */
  const HOLD_MS = 24 * 3600000;

  function settings(tier, signals) {
    const s = signals || {};
    /* `fraction` multiplies the device pixels the plan is shown at (the
     * hosts' unitPx already counts the pixel ratio): high is the full device
     * resolution up to a pixel ratio of two. */
    const dpr = Math.max(1, Number(s.devicePixelRatio) || 1);
    switch (tier) {
      case 'low':
        return { tier, fraction: 0.33, maxPx: 0.5e6, rezoom: Infinity, stops: 6, soft: false, fade: false, motion: false, clockMs: 300000 };
      case 'high':
        return { tier, fraction: Math.min(1, 2 / dpr), maxPx: 4e6, rezoom: 1.25, stops: 16, soft: true, fade: true, motion: true, clockMs: 120000 };
      default:
        return { tier: 'balanced', fraction: 0.5, maxPx: 1.5e6, rezoom: 1.5, stops: 11, soft: true, fade: true, motion: true, clockMs: 120000 };
    }
  }

  /* What the device says about itself, as a level. */
  function fromSignals(s) {
    s = s || {};
    if (s.saveData === true) return { tier: 'low', why: 'Save-Data is on' };
    const mem = s.deviceMemory, cores = s.hardwareConcurrency;
    if ((mem != null && mem <= 2) || (cores != null && cores <= 4)) {
      return { tier: 'low', why: `a small device by its signals (${cores ?? '?'} threads, ${mem ?? '?'} GB)` };
    }
    if (cores >= 8 && mem >= 8) return { tier: 'high', why: `a large device by its signals (${cores} threads, ${mem} GB)` };
    return { tier: 'balanced', why: `signals place it in the middle (${cores ?? '?'} threads, ${mem ?? 'unknown'} GB)` };
  }

  function normal(v) { return TIERS.includes(v) ? v : (v === 'auto' || v == null || v === '' ? 'auto' : null); }

  /* The level to draw at, and why. `override` is the card's, the dashboard's
   * or the editor's choice; anything that is not a level or 'auto' is
   * ignored (auto). `ctx` is { now, version } for the stored step-down. */
  function resolve(signals, override, ctx) {
    const choice = normal(override) || 'auto';
    if (choice !== 'auto') return Object.assign(settings(choice, signals), { auto: false, why: `set to ${choice}` });
    const picked = fromSignals(signals);
    let tier = picked.tier, why = picked.why;
    const cap = capOf(signals && signals.stored, ctx);
    if (cap && TIERS.indexOf(cap.tier) < TIERS.indexOf(tier)) { tier = cap.tier; why += `; ${cap.why}`; }
    return Object.assign(settings(tier, signals), { auto: true, why });
  }

  function stepDown(tier) { const i = TIERS.indexOf(tier); return i > 0 ? TIERS[i - 1] : null; }
  function stepUp(tier) { const i = TIERS.indexOf(tier); return i >= 0 && i < TIERS.length - 1 ? TIERS[i + 1] : tier; }

  /* A step-down to keep in the browser: the level, when, and which build of
   * the dashboard decided it. */
  function record(tier, ctx) {
    return JSON.stringify({ tier, at: (ctx && ctx.now) || Date.now(), v: ctx && ctx.version != null ? String(ctx.version) : null });
  }

  /* The highest level a stored step-down allows now: that level while it is
   * under a day old and from this build, else one level above it — so a
   * device stepped down by one bad morning, or by an old build, is tried
   * again, one step at a time. Anything unreadable allows anything. */
  function capOf(stored, ctx) {
    if (!stored) return null;
    let s = stored;
    if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { s = { tier: s }; } }
    if (!s || !TIERS.includes(s.tier)) return null;
    const now = (ctx && ctx.now) || Date.now();
    const version = ctx && ctx.version != null ? String(ctx.version) : null;
    const fresh = typeof s.at === 'number' && now - s.at >= 0 && now - s.at < HOLD_MS && (version === null || s.v === version);
    return fresh ? { tier: s.tier, why: `stepped down to ${s.tier} here recently` }
      : { tier: stepUp(s.tier), why: `trying ${stepUp(s.tier)} again after a step down to ${s.tier}` };
  }

  /* The median of a list. */
  const median = (xs) => { const a = xs.slice().sort((p, q) => p - q); return a[a.length >> 1]; };

  /* Whether a level's light is over its budget, and why. */
  function judge(lightMs, tier) {
    if (!lightMs.length) return null;
    const m = median(lightMs), budget = LIGHT_BUDGET[tier] == null ? Infinity : LIGHT_BUDGET[tier];
    return m > budget ? `the light took ${Math.round(m)} ms (median of ${lightMs.length}) at ${tier}, over ${budget} ms` : null;
  }

  /* Feed it the light canvases' paint time of each render a person could
   * see; it answers a reason once the median of the first `first` is over
   * the level's budget, and after that once the median of the last `window`
   * is. Then it starts again, so the next level is judged on its own. */
  function sampler(o) {
    const first = (o && o.first) || 5, size = (o && o.window) || 8;
    let samples = [], decided = false;
    return {
      add(ms, tier) {
        if (!(ms >= 0)) return null;
        samples.push(ms);
        if (!decided) {
          if (samples.length < first) return null;
          decided = true;
          const r = judge(samples, tier);
          samples = r ? [] : samples.slice(-size);
          if (r) decided = false;
          return r;
        }
        if (samples.length > size) samples.shift();
        if (samples.length < size) return null;
        const r = judge(samples, tier);
        if (r) { samples = []; decided = false; }
        return r;
      },
      reset() { samples = []; decided = false; },
    };
  }

  /* The device's own signals, read from a browser (or a stand-in for one). */
  function signalsOf(nav, win) {
    nav = nav || {}; win = win || {};
    const conn = nav.connection || {};
    let reduced = false;
    try { reduced = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduced = false; }
    return {
      saveData: conn.saveData === true,
      deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
      hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      devicePixelRatio: typeof win.devicePixelRatio === 'number' ? win.devicePixelRatio : 1,
      reducedMotion: reduced,
    };
  }

  return { TIERS, LIGHT_BUDGET, HOLD_MS, settings, fromSignals, resolve, stepDown, stepUp, record, capOf, judge, sampler, signalsOf };
}));
