// quality.js: choose a quality tier before anything heavy exists, and keep the page alive.
//
// Drop-in ES module, no dependency. Written for three.js (any renderer object with setPixelRatio,
// getPixelRatio and domElement works). Nothing here measures the device: no browser tells a page
// how much memory it may use, so the tier is decided from what IS known at start (a touch screen,
// a URL parameter, a previous visit that was cut short) and everything heavy reads that decision.
//
//   import { pickTier, adaptivePixelRatio, watchContext, startScreenGate } from './quality.js';
//
//   const tier = pickTier({ previous: diag.previous });        // before the renderer, before any loader
//   renderer.setPixelRatio(tier.pixelRatio);
//   const textures = await load(tier.assets + 'textures/wall.jpg');   // 'assets/' or 'assets-low/'
//   if (!tier.low) composer = buildPostProcessing();                  // the low tier draws straight to the canvas
//   for (const step of steps) { await step(); await tier.breathe(); } // let the browser collect between steps
//
// URL parameters (the automation contract of the kit): ?low and ?high force the tier, ?touch and
// ?notouch force the input kind, ?dpr=1 pins the pixel ratio (measurements). ?high always wins.

const query = () => new URLSearchParams(location.search);

/** A touch screen as the main pointer. A laptop with a touch screen and a mouse is not one. */
export function isTouch() {
  const q = query();
  if (q.has('notouch')) return false;
  if (q.has('touch')) return true;
  return matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
}

/**
 * Decide the tier once. Call it before creating the renderer or any loader.
 *
 * options.caps      pixel ratio ceiling per tier        default { low: 1.25, high: 1.5, safe: 1 }
 * options.assets    asset base folder per tier          default { low: 'assets-low/', high: 'assets/' }
 * options.pause     ms to wait in tier.breathe()        default { low: 600, high: 0 }
 * options.previous  what diag.js found about the last visit (diag.previous), or null
 *
 * Returns { name, low, touch, why, safe, pixelRatio, pinned, assets, pauseMs, breathe() } and
 * publishes it as globalThis.__quality. Adds the classes tier-low or tier-high, and touch, to <html>.
 * safe is true when the previous visit already ran the low tier and was cut short: the app should
 * then drop whatever else it can (optional modules, shadows) and wait for a tap before loading.
 */
export function pickTier(options = {}) {
  const caps = { low: 1.25, high: 1.5, safe: 1, ...options.caps };
  const assets = { low: 'assets-low/', high: 'assets/', ...options.assets };
  const pause = { low: 600, high: 0, ...options.pause };
  const previous = options.previous || null;
  const q = query(), touch = isTouch();
  let name, why;
  if (q.has('high')) { name = 'high'; why = '?high'; }
  else if (q.has('low')) { name = 'low'; why = '?low'; }
  else if (previous) { name = 'low'; why = 'the previous visit was cut short'; }
  else if (touch) { name = 'low'; why = 'touch device'; }
  else { name = 'high'; why = 'default'; }
  const safe = name === 'low' && !!previous && previous.tier === 'low';
  const pin = q.has('dpr') ? +q.get('dpr') : NaN, pinned = pin > 0;
  const ceiling = pinned ? pin : safe ? caps.safe : caps[name];
  const tier = {
    name, low: name === 'low', touch, why, safe, pinned,
    pixelRatio: Math.min(globalThis.devicePixelRatio || 1, ceiling),
    assets: assets[name],
    pauseMs: pause[name],
    /** Await this between loading steps: on the low tier it yields long enough for a collection. */
    breathe() { return this.pauseMs > 0 ? new Promise((ok) => setTimeout(ok, this.pauseMs)) : Promise.resolve(); },
  };
  const root = document.documentElement;
  root.classList.add('tier-' + name);
  if (touch) root.classList.add('touch');
  globalThis.__quality = tier;
  return tier;
}

/**
 * Lower the pixel ratio when the frame rate stays low, raise it back only after a long smooth
 * stretch. Call frame(dt) once per rendered frame with the real elapsed seconds.
 *
 * steps        ratios to step down through, highest first   default [1.5, 1.25, 1]
 * slowFps      below this for slowSeconds: one step down    default 45 for 2 s
 * fastFps      above this for fastSeconds: one step up      default 57 for 20 s
 * warmup       seconds ignored after start (loading hitches) default 6
 * onChange     (ratio) => {}  resize your post-processing here; the renderer is already updated
 *
 * A pinned tier (?dpr=) is never changed. Frames longer than 1 s (tab in the background) are ignored.
 */
export function adaptivePixelRatio(renderer, options = {}) {
  const { tier = globalThis.__quality, slowFps = 45, slowSeconds = 2, fastFps = 57, fastSeconds = 20, warmup = 6, onChange } = options;
  const top = renderer.getPixelRatio();
  const steps = (options.steps || [1.5, 1.25, 1]).filter((v) => v < top);
  let level = -1, time = 0, acc = 0, frames = 0, slow = 0, fast = 0;
  const set = (lv) => {
    level = lv; slow = fast = 0;
    const ratio = lv < 0 ? top : steps[lv];
    renderer.setPixelRatio(ratio);
    if (onChange) onChange(ratio);
  };
  return {
    get ratio() { return level < 0 ? top : steps[level]; },
    get fps() { return this._fps || 0; },
    frame(dt) {
      if (!(dt > 0) || dt >= 1) return;
      time += dt; acc += dt; frames++;
      if (acc < 1) return;
      const fps = frames / acc; this._fps = Math.round(fps); acc = 0; frames = 0;
      if ((tier && tier.pinned) || time < warmup) return;
      slow = fps < slowFps ? slow + 1 : 0;
      fast = fps > fastFps ? fast + 1 : 0;
      if (slow >= slowSeconds && level < steps.length - 1) set(level + 1);
      else if (fast >= fastSeconds && level >= 0) set(level - 1);
    },
  };
}

/**
 * React to a lost WebGL context instead of leaving a frozen picture.
 *
 * The browser takes the context away when the GPU runs short, when the page sits in the
 * background, or when another context is created. It gives it back only if the lost event was
 * cancelled, which this does. three.js then rebuilds its own state and uploads textures and
 * geometry again from their CPU copies: if you released those copies to save memory, nothing can
 * be drawn again, so say so with canRestore: false and the visitor is offered a reload at once.
 *
 * This does not catch the common phone failure. When the system kills the page for memory, no
 * event reaches JavaScript at all. That case is for the breadcrumb in diag.js.
 *
 * onLost()       stop your loop, mute the sound
 * onRestored()   start the loop again
 * onGiveUp()     replaces the built-in "reload" panel
 * canRestore     false when CPU copies were freed                 default true
 * giveUpAfter    ms to wait for the context to come back          default 4000
 * note(text)     breadcrumb function, e.g. diag.note
 * messages       { lost, reload } texts of the built-in panel
 */
export function watchContext(renderer, options = {}) {
  const canvas = renderer.domElement || renderer;
  const { onLost, onRestored, onGiveUp, canRestore = true, giveUpAfter = 4000, note = () => {} } = options;
  const messages = { lost: 'The 3D view stopped. Reloading usually brings it back.', reload: 'Reload', ...options.messages };
  const state = { lost: false, losses: 0, restores: 0, gaveUp: false, dispose };
  let timer = 0, panel = null;
  const giveUp = (reason) => {
    state.gaveUp = true; note('webgl: giving up, ' + reason);
    if (onGiveUp) { onGiveUp(reason); return; }
    panel = document.createElement('div');
    panel.setAttribute('role', 'alert');
    panel.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-content:center;gap:16px;padding:24px;'
      + 'background:rgba(12,14,13,.92);color:#fff;font:16px/1.4 system-ui,sans-serif;text-align:center';
    const p = document.createElement('p'); p.textContent = messages.lost; p.style.margin = '0';
    const b = document.createElement('button'); b.type = 'button'; b.textContent = messages.reload;
    b.style.cssText = 'justify-self:center;min-height:48px;padding:0 28px;border:0;border-radius:24px;font:600 16px system-ui,sans-serif';
    b.addEventListener('click', () => location.reload());
    panel.append(p, b); document.body.appendChild(panel);
  };
  const lost = (e) => {
    e.preventDefault();                        // without this the browser never restores the context
    state.lost = true; state.losses++; note('webgl: context lost');
    if (onLost) onLost();
    clearTimeout(timer);
    if (!canRestore) giveUp('the scene cannot be uploaded again');
    else timer = setTimeout(() => { if (state.lost) giveUp('context not restored after ' + giveUpAfter + ' ms'); }, giveUpAfter);
  };
  const restored = () => {
    clearTimeout(timer);
    if (state.gaveUp) return;
    state.lost = false; state.restores++; note('webgl: context restored');
    if (onRestored) onRestored();
  };
  const failed = (e) => giveUp('context creation failed: ' + (e.statusMessage || 'no reason given'));
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  canvas.addEventListener('webglcontextcreationerror', failed);
  function dispose() {
    clearTimeout(timer); if (panel) panel.remove();
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    canvas.removeEventListener('webglcontextcreationerror', failed);
  }
  return state;
}

/**
 * Do not draw live 3D behind a start screen that hides it.
 *
 * On a narrow portrait screen the start panel covers everything. Rendering the world behind it
 * costs battery and makes the panel scroll in jerks, for a picture nobody sees. Draw a few frames
 * so that the scene is uploaded and a still image exists, then skip until the game starts.
 *
 *   const gate = startScreenGate();
 *   function frame() {
 *     requestAnimationFrame(frame);
 *     if (gate.skip()) { clock.getDelta(); return; }     // keep the clock from jumping afterwards
 *     ...update and render...
 *   }
 *   playButton.addEventListener('click', () => { gate.open(); ... });
 *
 * If the loop already runs while the world loads, the warm-up frames are spent on an empty scene and
 * every texture is then uploaded in the first frame after Play. Call gate.rearm() when loading ends:
 * the next frames are drawn, so the upload happens behind the start screen, before the tap.
 *
 * query    when the panel covers the screen     default '(max-width: 760px) and (orientation: portrait)'
 * warmup   frames drawn before skipping         default 3
 */
export function startScreenGate(options = {}) {
  const { query: media = '(max-width: 760px) and (orientation: portrait)', warmup = 3 } = options;
  const mq = matchMedia(media);
  let opened = false, drawn = 0, skipped = 0;
  return {
    get covered() { return !opened && mq.matches; },
    get skipped() { return skipped; },
    skip() {
      if (opened || !mq.matches) return false;
      if (drawn < warmup) { drawn++; return false; }
      skipped++; return true;
    },
    /** Draw warmup frames again (call it when loading ends). */
    rearm() { drawn = 0; },
    open() { opened = true; },
  };
}
