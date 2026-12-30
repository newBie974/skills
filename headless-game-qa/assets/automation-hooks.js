// automation-hooks.js — the automation contract for a three.js app, as one drop-in module.
// It imports nothing, so it works with any three.js version and any bundler. Copy it into your sources.
//
//   import { automationParams, installAutomation } from './automation-hooks.js';
//
//   const params = automationParams();                 // { auto, at, tier }, read from the URL before you build anything;
//                                                      // it also announces the hooks (window.__game = { ready: false })
//   const lowQuality = params.tier === 'low' || (params.tier !== 'high' && looksLikeAPhone());
//   // … create renderer, scene, camera, player, and finish loading …
//   installAutomation({ scene, camera, renderer, player, start: () => leaveStartScreen() });
//
// That is the whole integration: there is nothing to call each frame.
//
// What a tool (or you, in the browser console) gets:
//
//   window.__game.ready                 true once a frame of the game has been drawn
//   window.__game.scene / camera / renderer
//   window.__game.player.place(x, z, heading)       your player object, see below
//   window.__game.view(px, py, pz, tx, ty, tz)      free camera at p looking at t; view() gives the camera back to the game
//   window.__game.fps, window.__game.stats()        drawn frames per second, renderer counters
//   window.__game.contextLost           true after a WebGL context loss
//   ?auto            calls start() as soon as the hooks are installed: no start screen in the way
//   ?at=x,z,heading  calls player.place(x, z, heading) before start
//   ?low / ?high     returned by automationParams() as tier; choosing what it changes is your job
//
// The player: any object with place(x, z, heading) that puts the player on the ground at x (east), z (south),
// facing `heading` (radians; say next to your code where zero points). If your player has another shape, pass an
// adapter:  player: { place: (x, z, heading) => hero.teleport(x, groundHeight(x, z), z, heading), get position() { return hero.position; } }
//
// These hooks expose the inside of the game to anyone who opens the console. For a hobby project that is a fair
// price for being testable on the live site; for a game with scores or money at stake, install them only on
// development builds.

/**
 * Reads ?auto, ?at=x,z,heading and ?low / ?high. Safe to call before anything exists. Called early, it also
 * announces the hooks with window.__game = { ready: false }: a tool then knows that it must wait for `ready`
 * instead of taking a long load for a page without hooks.
 */
export function automationParams(search = globalThis.location?.search || '') {
  if (typeof window !== 'undefined' && !window.__game) window.__game = { ready: false };
  const q = new URLSearchParams(search);
  const at = q.get('at') ? q.get('at').split(',').map(Number) : null;
  return {
    auto: q.has('auto'),
    at: at && at.length >= 2 && at.every(Number.isFinite) ? [at[0], at[1], at[2] ?? 0] : null,
    tier: q.has('low') ? 'low' : q.has('high') ? 'high' : null,
  };
}

/**
 * Installs window.__game. Call it once, when scene, camera, renderer and player exist and loading is over.
 *   start      function that leaves the start screen; called for ?auto
 *   readyWhen  optional function; `ready` waits until it returns true (assets still streaming, intro still playing)
 *   extra      anything else you want reachable from tests: { world, colliders, tour }. For a value that changes,
 *              pass a getter, { get score() { return score; } }: it is read each time, a plain value is copied once
 */
export function installAutomation({ scene, camera, renderer, player = null, start = null, readyWhen = null, extra = {} }) {
  const params = automationParams();
  const game = { ready: false, scene, camera, renderer, player, params, fps: 0, frames: 0, contextLost: false, view: null, stats: null };
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(extra)))     // not a spread: getters must stay live
    if (!(key in game)) Object.defineProperty(game, key, descriptor);                           // the names above are taken

  // Every draw goes through renderer.render, with or without a post-processing composer: wrapping it is enough
  // to know that a frame was drawn and to impose a free camera at the last moment, after the game moved its own.
  let drawn = false, free = null, saved = null;
  const render = renderer.render;
  renderer.render = function (s, c, ...rest) {
    if (c === camera) {
      if (free) {
        const p = camera.position.clone().set(free[0], free[1], free[2]);
        if (camera.parent) { camera.parent.updateWorldMatrix(true, false); camera.parent.worldToLocal(p); }
        camera.position.copy(p);
        camera.lookAt(free[3], free[4], free[5]);
        camera.updateMatrixWorld(true);
      }
      drawn = true;
    }
    return render.call(this, s, c, ...rest);
  };

  let since = performance.now(), count = 0;
  (function tick(now) {
    if (drawn) {
      drawn = false; count++; game.frames++;
      if (!game.ready && (!readyWhen || readyWhen())) game.ready = true;
    }
    if (now - since >= 1000) { game.fps = Math.round(count * 1000 / (now - since)); count = 0; since = now; }
    requestAnimationFrame(tick);
  })(since);

  /** Free camera in world coordinates. No argument: back to the game's own camera. */
  game.view = (px, py, pz, tx = px, ty = py, tz = pz - 1) => {
    if (px === undefined) {
      if (saved) { camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion); saved = null; }
      free = null;
      return;
    }
    if (!saved) saved = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
    free = [px, py, pz, tx, ty, tz];
  };

  /** Renderer counters. With post-processing they describe the last pass only, unless you set
   *  renderer.info.autoReset = false and call renderer.info.reset() once per frame. */
  game.stats = () => ({
    fps: game.fps, frames: game.frames,
    calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
    pixelRatio: renderer.getPixelRatio(), canvas: [renderer.domElement.width, renderer.domElement.height],
  });

  renderer.domElement.addEventListener('webglcontextlost', () => { game.contextLost = true; });

  if (params.at && player?.place) player.place(...params.at);
  window.__game = game;
  if (params.auto && start) Promise.resolve().then(start);
  return game;
}
