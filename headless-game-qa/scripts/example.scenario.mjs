// example.scenario.mjs — a scenario for the demo page in ../assets/demo. Copy it next to your game and edit it.
//
//   node scripts/scenarios.mjs scripts/example.scenario.mjs                 the demo, desktop then phone
//   node scripts/scenarios.mjs my.scenario.mjs 'http://localhost:5173/'     your game, local
//   node scripts/scenarios.mjs my.scenario.mjs 'https://example.org/'       the same cases against the live site
//
// Functions given to T.eval and T.waitFor run inside the page, not here: they can read window.__game
// and the DOM, they cannot see variables of this file. Pass values as extra arguments.
//
// Before you trust a case, see it fail once: break what it tests (comment a line out, or run the case
// before the action) and read the FAIL line. A case that stays green on a broken page tests something else.

export const base = new URL('../assets/demo/', import.meta.url).href;       // a file:// URL: the demo needs no server
export const profiles = ['desktop', 'phone'];

const position = (T) => T.eval(() => [__game.player.x, __game.player.z]);
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export default async function scenario(T, check, { phone }) {
  // --- the journey of a real visitor: through the start screen, not around it with ?auto
  await T.goto('index.html');
  await check('the page loads and the game gets ready', async () => {
    const r = await T.ready({ contract: true, timeout: 60 });
    return [r.ok, `${r.how}, ${r.seconds} s`];
  });
  await check('the start screen is in front', async () => { const front = await T.front(); return [!front.startsWith('canvas'), front]; });
  await check('Start leaves the start screen', async () => {
    if (!(await T.press('#play'))) return [false, 'no #play button'];          // a finger tap on the phone profile, a click on desktop
    await T.waitFor(() => __game.started, 5);
    const front = await T.front();
    return [front.startsWith('canvas'), 'in front now: ' + front];
  });
  await T.capture('game');

  // --- controls: measured through the hook, with a threshold that a broken control cannot reach
  if (!phone) {
    await check('W moves the player forward', async () => {
      const a = await position(T); await T.key('KeyW', 1); const b = await position(T);
      return [metres(a, b) > 2, metres(a, b).toFixed(1) + ' m in 1 s'];
    });
    await check('Shift makes it faster', async () => {
      const a = await position(T); await T.key('KeyS', 0.8); const b = await position(T);
      await T.keyDown('ShiftLeft'); await T.key('KeyS', 0.8); await T.keyUp('ShiftLeft'); const c = await position(T);
      return [metres(b, c) > metres(a, b) * 1.5, `${metres(a, b).toFixed(1)} m then ${metres(b, c).toFixed(1)} m`];
    });
  } else {
    await check('touch is the main pointer', async () => [await T.eval(() => matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0)]);
    await check('a finger drag moves the player', async () => {
      const a = await position(T); await T.swipe([195, 600], [195, 500], { hold: 1 }); const b = await position(T);
      return [metres(a, b) > 2, metres(a, b).toFixed(1) + ' m'];
    });
    await check('buttons are big enough for a thumb', async () => {
      const small = await T.eval(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 40 || r.height < 40).map(([t]) => t));
      return [small.length === 0, small.join(', ')];
    });
  }
  await check('the Mark button counts', async () => {
    await T.press('#mark');
    const shown = await T.waitFor(() => document.querySelector('#marks').textContent === '1' && __game.marks === 1, 3);
    return [shown, 'counter shows ' + await T.eval(() => document.querySelector('#marks').textContent)];
  });

  // --- checks that need no hook at all: they read the screen, so they also work on a page that offers nothing.
  //     They read whatever is in front: on your page, make sure first that it is the canvas (T.front()).
  await check('the picture is not blank', async () => { const p = await T.pixels(); return [p.sd > 5, `mean ${p.mean}, sd ${p.sd}`]; });
  await check('moving changes the picture', async () => {
    const before = await T.pixels();
    phone ? await T.swipe([195, 600], [195, 500], { hold: 0.3 }) : await T.key('KeyW', 0.4);
    const diff = T.pixelDiff(before, await T.pixels());
    return [diff > 3, 'mean difference ' + diff + ' / 255'];
  });
  await check('the frame rate is usable', async () => { await T.sleep(1.2); const fps = await T.eval(() => __game.fps); return [fps >= 30, fps + ' frames/s (means nothing under software rendering)']; });

  // --- the deep link other tools rely on
  await T.goto('index.html?auto&at=6,4,0');
  await check('?auto&at= opens in game at the asked place', async () => {
    const r = await T.ready({ contract: true, timeout: 60 });
    const p = await position(T);
    return [r.ok && metres(p, [6, 4]) < 0.01 && (await T.front()).startsWith('canvas'), `x ${p[0]}, z ${p[1]}`];
  });
  await T.capture('at-6-4');
}

// Run directly, a scenario file would do nothing and say nothing: point to the runner instead.
if (process.argv[1] === import.meta.filename) {
  console.log(`A scenario file. Run it with:  node scenarios.mjs ${process.argv[1]} ['<base url>']   (scenarios.mjs --help lists the options)`);
  process.exit(process.argv.includes('--help') ? 0 : 2);
}
