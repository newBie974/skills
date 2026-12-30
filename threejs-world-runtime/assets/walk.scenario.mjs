// walk.scenario.mjs - what the starter promises, as checks a machine can run: start screen, walking,
// walls that stop you, the edge of the world, deep links, the phone profile, a missing world folder.
//
// It needs a scenario runner that drives a real browser. It is written for scenarios.mjs of the
// headless-game-qa skill (same kit); with another tool, read it as the list of things to check by hand.
//
//   node <headless-game-qa>/scripts/scenarios.mjs walk.scenario.mjs 'http://localhost:5173/'
//   node <headless-game-qa>/scripts/scenarios.mjs walk.scenario.mjs 'http://localhost:5173/?world=worlds/mine/'
//
// Nothing here knows a coordinate of one world: places are found in the world data of the page, so the
// same file runs on any world folder. Keep it next to your game and add a case for each thing you build.
//
// Functions given to T.eval run inside the page: they see window.__game, not the variables of this file.

export const base = 'http://localhost:5173/';
export const profiles = ['desktop', 'phone'];

const position = (T) => T.eval(() => [__game.player.x, __game.player.z]);
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const withQuery = (base, extra) => { const u = new URL(base); for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v); return u.href.replace(/=(?=&|$)/g, ''); };

export default async function scenario(T, check, { phone, base }) {
  // --- the journey of a real visitor: through the start screen, not around it with ?auto
  await T.goto(base);
  await check('the world loads and the game gets ready', async () => {
    const r = await T.ready({ contract: true, timeout: 90 });
    return [r.ok, `${r.how}, ${r.seconds} s`];
  });
  await check('the start screen is in front, with the name of the place and the credits', async () => {
    const front = await T.front();
    const [title, credits] = await T.eval(() => [document.querySelector('#title').textContent, document.querySelector('#sources').textContent]);
    return [!front.startsWith('canvas') && title === await T.eval(() => __game.world.meta.name) && credits.length > 3, `${front} | ${title} | ${credits}`];
  });
  await check('the tier fits the device', async () => {
    const [low, shadows] = await T.eval(() => [__game.low, __game.renderer.shadowMap.enabled]);
    return [low === phone && shadows === !phone, `low ${low}, shadows ${shadows}`];
  });
  await check('Enter leaves the start screen', async () => {
    if (!(await T.press('#play'))) return [false, 'no #play button'];
    await T.waitFor(() => __game.started, 5);
    const front = await T.front();
    return [front.startsWith('canvas'), 'in front now: ' + front];
  });
  await T.capture('walk-start');
  // A blank canvas has a deviation of 0; a hillside of one colour is around 5. This reads the screen, not the hooks.
  await check('the picture is not blank', async () => { const p = await T.pixels(); return [p.sd > 2, `mean ${p.mean}, sd ${p.sd}`]; });

  // --- walking: measured through the hook, with thresholds that a broken control cannot reach
  if (!phone) {
    await check('W walks forward', async () => {
      const a = await position(T); await T.key('KeyW', 1); const b = await position(T);
      return [metres(a, b) > 2.5 && metres(a, b) < 6, metres(a, b).toFixed(1) + ' m in 1 s'];
    });
    await check('Shift runs', async () => {
      const a = await position(T); await T.key('KeyS', 0.8); const b = await position(T);
      await T.keyDown('ShiftLeft'); await T.key('KeyS', 0.8); await T.keyUp('ShiftLeft'); const c = await position(T);
      return [metres(b, c) > metres(a, b) * 1.4, `${metres(a, b).toFixed(1)} m then ${metres(b, c).toFixed(1)} m`];
    });
    await check('dragging the mouse turns the camera', async () => {
      const a = await T.eval(() => __game.player.camYaw);
      await T.drag([T.view.width * 0.5, T.view.height * 0.5], [T.view.width * 0.7, T.view.height * 0.5]);
      const b = await T.eval(() => __game.player.camYaw);
      return [Math.abs(b - a) > 0.2, `${(b - a).toFixed(2)} rad`];
    });
  } else {
    await check('touch is the main pointer', async () => [await T.eval(() => matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0)]);
    await check('a finger on the left half walks', async () => {
      const a = await position(T); await T.swipe([90, 620], [90, 520], { hold: 1 }); const b = await position(T);
      return [metres(a, b) > 2, metres(a, b).toFixed(1) + ' m'];
    });
    await check('a finger on the right half turns the camera', async () => {
      const a = await T.eval(() => __game.player.camYaw); await T.swipe([300, 500], [200, 500], { hold: 0.2 }); const b = await T.eval(() => __game.player.camYaw);
      return [Math.abs(b - a) > 0.2, `${(b - a).toFixed(2)} rad`];
    });
  }

  // --- a wall stops the walker: 5 m in front of the first long wall with free ground before it, then walk at it
  await check('a building wall stops the walker', async () => {
    const start = await T.eval(() => {
      const w = __game.world;
      const inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
      for (const b of w.buildings) for (let i = 0; i < b.p.length; i++) {
        const A = b.p[i], B = b.p[(i + 1) % b.p.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        if (L < 6) continue;
        const nx = (B[1] - A[1]) / L, nz = (A[0] - B[0]) / L, x = (A[0] + B[0]) / 2 + nx * 5, z = (A[1] + B[1]) / 2 + nz * 5;      // outside: the ring is clockwise on the map
        if (!w.inPlay(x, z, 10)) continue;
        const probe = { x, z }; __game.col.resolve(probe, 1.5, w.heightAt(x, z), 1.7);                                           // nothing else within 1.5 m of the start
        if (Math.hypot(probe.x - x, probe.z - z) > 0.01 || w.buildings.some((o) => inside(x, z, o.p))) continue;
        if (Math.abs(w.heightAt(x, z) - w.heightAt(x - nx * 4.5, z - nz * 4.5)) > 1.5) continue;                                 // and not a cliff in between
        __game.player.place(x, z, Math.atan2(-nx, -nz));
        window.__wall = { p: b.p, inside };
        return [x, z];
      }
      return null;
    });
    if (!start) return [false, 'no wall with 5 m of free ground in front: choose a place by hand'];
    await (phone ? T.swipe([90, 620], [90, 500], { hold: 3 }) : T.key('KeyW', 3));        // 3 s: 13 m of walking if nothing stops it
    const end = await position(T), inside = await T.eval(() => __wall.inside(__game.player.x, __game.player.z, __wall.p));
    return [!inside && metres(start, end) > 3.5 && metres(start, end) < 5.2, `walked ${metres(start, end).toFixed(2)} m of the 5 m to the wall, ${inside ? 'ended INSIDE the building' : 'stayed outside'}`];
  });
  await T.capture('walk-wall');

  await check('the playable area has an edge', async () => {
    const half = await T.eval(() => { const m = __game.world.meta; __game.player.place(m.width / 2 - 6, 0, Math.PI / 2); return m.width / 2; });       // facing east, 6 m from the east edge
    await (phone ? T.swipe([90, 620], [90, 500], { hold: 2.5 }) : T.key('KeyW', 2.5));
    const p = await position(T);
    return [p[0] <= half && p[0] > half - 7, `x ${p[0].toFixed(1)}, edge at ${half}`];
  });
  await check('the camera is above the ground and outside the walls', async () => {
    const r = await T.eval(() => { const c = __game.camera.position, g = __game.world.heightAt(c.x, c.z); return [c.y - g, __game.player.pos.y - __game.world.heightAt(__game.player.x, __game.player.z)]; });
    return [r[0] > 0.2 && Math.abs(r[1]) < 0.3, `camera ${r[0].toFixed(2)} m above the ground, feet ${r[1].toFixed(2)} m`];
  });

  await check('the frame rate is usable and the scene is cheap to draw', async () => {
    await T.sleep(1.5);
    const s = await T.eval(() => __game.stats());
    return [s.fps >= 30 && s.calls < 200, `${s.fps} frames/s, ${s.calls} draw calls, ${s.triangles} triangles (frames/s mean nothing under software rendering)`];
  });

  // --- the deep link other tools rely on. The place: a road vertex far from the centre (so that the default
  //     start cannot pass for it), well inside the area; a road is free ground.
  const spot = await T.eval(() => { let best = null, bd = 0; for (const w of __game.world.ways) for (const [x, z] of w.p) { const d = Math.hypot(x, z); if (d > bd && !w.tunnel && !w.bridge && __game.world.inPlay(x, z, 25)) { bd = d; best = [Math.round(x), Math.round(z)]; } } return best; });
  await T.goto(withQuery(base, { auto: '', at: `${spot[0]},${spot[1]},1.5` }));
  await check('?auto&at= opens in the game at the asked place', async () => {
    const r = await T.ready({ contract: true, timeout: 90 });
    const p = await position(T), heading = await T.eval(() => __game.player.heading);
    return [r.ok && metres(p, spot) < 1 && Math.abs(heading - 1.5) < 0.01 && (await T.front()).startsWith('canvas'), `asked ${spot}, got ${p.map((v) => v.toFixed(1))}, heading ${heading}`];
  });
  await T.capture('walk-at');

  // --- a missing world folder must say so, not show a blank page
  const known = T.errors.length;
  await T.goto(withQuery(base, { world: 'no-such-folder/' }));
  await check('a missing world folder is explained on the start screen', async () => {
    const text = await T.waitFor(() => document.querySelector('#status.error')?.textContent, 20);
    return [/not found/.test(text || '') && await T.eval(() => window.__game.ready === false), String(text).split('\n')[0]];
  });
  T.errors.length = known;        // that page logged its error on purpose: it must not count as a page error of the game
}

// Run directly, a scenario file would do nothing and say nothing: point to the runner instead.
if (process.argv[1] === import.meta.filename) {
  console.log(`A scenario file. Run it with a scenario runner, for instance:  node <headless-game-qa>/scripts/scenarios.mjs ${process.argv[1]} '<url of the game>'`);
  process.exit(process.argv.includes('--help') ? 0 : 2);
}
