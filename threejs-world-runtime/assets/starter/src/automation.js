// automation.js - the automation contract: what lets a script, an agent or you in the console see and drive
// the game without a hand on the mouse. Keep it when you grow the game; every capture and test relies on it.
//
//   ?auto              skip the start screen
//   ?at=x,z,heading    start there (metres east, metres south, radians: 0 = facing south, PI = north)
//   ?low / ?high       force the quality tier (default: low on touch devices)
//   ?world=folder/     load another world folder than world/
//
//   window.__game.ready                       true once a frame of the finished world has been drawn
//   window.__game.scene / camera / renderer / world
//   window.__game.player.place(x, z, heading) and .x .z .heading
//   window.__game.view(px, py, pz, tx, ty, tz)   free camera at p looking at t; view() gives it back to the player
//   window.__game.fps, window.__game.stats()     frames per second, draw calls, triangles, textures
//   window.__game.contextLost                 true after the browser took the WebGL context away
//
// These hooks open the inside of the game to anyone with a console: fine for a walk, not for a game with scores.

/** Read the URL. Called first thing: it also announces the hooks, so a tool knows it must wait for `ready`. */
export function automationParams() {
  if (!window.__game) window.__game = { ready: false };
  const q = new URLSearchParams(location.search), at = (q.get('at') || '').split(',').map(Number);
  return {
    auto: q.has('auto'),
    at: at.length >= 2 && at.every(Number.isFinite) ? [at[0], at[1], at[2] ?? 0] : null,
    tier: q.has('low') ? 'low' : q.has('high') ? 'high' : null,
    world: q.get('world'),
  };
}

/** Install window.__game. Returns two functions for the render loop: camera() before drawing, drawn() after. */
export function installAutomation({ scene, camera, renderer, player, world, extra = {} }) {
  let free = null, count = 0, since = performance.now();
  const game = window.__game = {
    ...extra, ready: false, scene, camera, renderer, player, world, fps: 0, frames: 0, contextLost: false,
    view(px, py, pz, tx, ty, tz) { free = px === undefined ? null : [px, py, pz, tx, ty, tz]; },
    stats: () => ({
      fps: game.fps, frames: game.frames, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      pixelRatio: renderer.getPixelRatio(), canvas: [renderer.domElement.width, renderer.domElement.height],
    }),
  };
  renderer.domElement.addEventListener('webglcontextlost', () => { game.contextLost = true; });
  return {
    camera() { if (free) { camera.position.set(free[0], free[1], free[2]); camera.lookAt(free[3], free[4], free[5]); } },
    drawn() {
      game.frames++; count++; game.ready = true;
      const now = performance.now();
      if (now - since >= 1000) { game.fps = Math.round(count * 1000 / (now - since)); count = 0; since = now; }
    },
  };
}
