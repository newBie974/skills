# Reference — seeing and testing a web game with no human

Facts, recipes and traps. Read the part you need; do not answer these from memory, the
behaviour of headless Chrome changes between versions.

1. [What was verified, and how](#1-what-was-verified-and-how)
2. [The automation contract](#2-the-automation-contract)
3. [Recipes](#3-recipes)
4. [Pitfalls](#4-pitfalls)
5. [Reporting rules](#5-reporting-rules)
6. [Known gaps](#6-known-gaps)
7. [Field notes](#7-field-notes)

---

## 1. What was verified, and how

Everything below was run on one machine: macOS on Apple silicon, Chrome 159, Node 24,
Python 3 with Pillow 12. Section 6 lists what was not.

| Thing | How it was checked |
|---|---|
| `cdp.mjs --check`, launch, close | Browser found, started on a port from a given range, WebGL renderer reported, no process and no profile folder left afterwards |
| Cleanup | Script ended normally, threw, got Ctrl-C, got `kill`: browser gone and profile deleted each time. `kill -9`: browser survives, `cdp.mjs --leftovers` lists it |
| Busy port | Port held by another program: the next one of the range is used; a single busy port fails with a clear message |
| `shot.mjs` | Start screen, `?auto`, phone portrait and landscape, `--game` on a slow load, `--game` on a page without hooks (exit 1), steps in order through a start screen, `--views` with `at` and `view`, `--element`, `--clip`, `--full`, `--strict`, `--json`, `--software`, bad usage (exit 2) |
| Keys, mouse, touch | Events logged inside the page: codes, `key`, `shiftKey`, `keyCode`; click, drag, wheel; tap gives `pointerdown touchstart touchend mousedown click`; typing in a field |
| Error collection | `console.error`, uncaught exception, 404 on an image and on a fetch, lost WebGL context, `alert()` answered automatically |
| `scenarios.mjs` | The shipped example: 23 of 23 cases on desktop and phone. A scenario with failing, throwing and hanging cases: one `FAIL` line each, exit 1 |
| `automation-hooks.js` | A three.js 0.188 scene: plain render loop, `EffectComposer`, and a camera parented to a group. `ready`, `?auto`, `?at`, `view()`, `stats()`, `readyWhen`, `extra` with an object and with a getter |
| A three.js page without any hook | A spinning object with `OrbitControls` (three.js 0.188): captures on both profiles, mouse drag and finger swipe both orbit the camera, four screen-only checks green on desktop and phone after calibration |
| A cold run by a second agent | Given only this folder and a three.js 0.188 page it had not seen (a rotating cube behind a start screen, no hook): captures on both profiles, `--views` with `click` and `wait`, the contact sheet, three screen-only checks green on both profiles and red against four deliberately broken copies. One of those checks was wrong at first, see the field notes |
| `sheet.py` | Desktop and phone captures side by side, 12 images in a grid, accents and "×" in captions, `--title`, flat and black images flagged |
| A real, heavy game | Hell-Bourg, a Creole village in Réunion island (three.js, about 5 million triangles on screen, [public repo](https://github.com/newBie974/hell-bourg)): three views from one page load in 21 s, the emulated phone profile, and a 10-case keyboard scenario, all without errors. That game predates this contract (no `ready` flag), so it also exercised the degraded path with `--wait` |
| Hot reload | A Vite 8 dev server: a file change reloads the page under the capture; with `server.hmr: false` it does not |
| The snippets of section 3 | Commands and scenario snippets were run against the bundled demo with only the URL changed, and the overlap check against a toy page with overlapping buttons (it failed as it should). Exceptions: the `views.json` shown was run with the demo's own selectors, `"view"` on the three.js test scene, and the live-site command against a local server only |

---

## 2. The automation contract

A game that wants to be seen and tested offers this. Tools use what is there and degrade
when it is not.

**Required**

| What | Meaning |
|---|---|
| `window.__game` | Exists once the game has loaded. Better: create it early with `ready: false` (calling `automationParams()` of the hooks file does it), so a tool can tell a slow load from a page with no hooks |
| `window.__game.ready === true` | A frame of the game has been drawn. Not "the page loaded" |
| `window.__game.scene`, `.camera`, `.renderer` | The three.js objects |
| `window.__game.player.place(x, z, heading)` | When there is a player: put it on the ground at x (east), z (south), metres, heading in radians |
| `?auto` | Skip the start screen |
| `?at=x,z,heading` | Spawn point |
| `?low` / `?high` | Force the quality tier |

**Optional, provided by `assets/automation-hooks.js`** (tools check before using them)

| What | Meaning |
|---|---|
| `__game.view(px, py, pz, tx, ty, tz)` | Free camera in world coordinates, looking at t. `view()` gives the camera back |
| `__game.fps`, `__game.stats()` | Drawn frames per second (0 during the first second), renderer counters |
| `__game.contextLost` | A WebGL context loss happened |
| `readyWhen` option | `ready` also waits for your own condition (assets still streaming) |
| `extra` option | Your own things on `__game`, for checks to read: `extra: { world, get score() { return score; } }`. A value that changes needs a getter; a plain number is copied once |

The heading: the hooks pass it through untouched. Say next to your `place` where zero
points. The demo page uses 0 = north (−z), clockwise seen from above.

**How the tools degrade**

| The page offers | `shot.mjs` | `scenarios.mjs` |
|---|---|---|
| The whole contract | `--game`: waits for `ready`; views can use `at` and `view` | `T.ready({ contract: true })`, checks read `__game` |
| `__game` but no `ready` (older games) | Says so; give `--wait 'JS'`; move things with `eval` in views | `T.waitFor(...)` on your own condition |
| Nothing | Load event + 2 frames, and a warning; give `--wait` on the DOM | DOM and screen only: `T.front()`, `T.pixels()`, `T.pixelDiff()` |

Hooks expose the inside of the game to anyone who opens the console. Fine for a hobby
project, and it is what lets you test the live site; a decision when scores or money are at
stake.

---

## 3. Recipes

Paths are relative to this skill's folder. Captures go to `captures/` (add it to
`.gitignore`). **Quote every URL**: see pitfalls.

**Is this machine able to do it?**

```bash
node scripts/cdp.mjs --check          # browser found, WebGL renderer, hardware or software
node scripts/scenarios.mjs scripts/example.scenario.mjs     # 23 cases on the bundled demo, no server needed
```

**Desktop and phone, side by side**

```bash
node scripts/shot.mjs 'http://localhost:5173/?auto' captures/desktop.jpg --game
node scripts/shot.mjs 'http://localhost:5173/?auto' captures/phone.jpg --game --phone
python3 scripts/sheet.py captures/desktop.jpg captures/phone.jpg \
  --captions "desktop 1280×720|phone 390×844, emulated" -o captures/sheet.jpg
```

**Through the start screen, like a visitor** (steps run in the order written)

```bash
node scripts/shot.mjs 'http://localhost:5173/' captures/after-start.jpg \
  --wait '!document.querySelector("#play").disabled' --click '#play' \
  --wait 'window.__game?.started' --key KeyW:1.5 --hide '#hud'
```

Without hooks the last wait reads the DOM: `--wait 'document.querySelector("#start").hidden'`.
`--click` is a finger tap on the phone profiles.

**Many views from one page load.** Loading a heavy game once and moving the camera costs
seconds; one load per capture costs minutes. `views.json`:

```json
[
  { "name": "square",     "at": [12, -4, 0] },
  { "name": "far-corner", "at": [-80, 35, 1.57], "delay": 3 },
  { "name": "menu-open",  "click": "#menu", "wait": "!!document.querySelector('#menu.open')" },
  { "name": "from-above", "view": [0, 60, 0.01, 0, 0, 0], "hide": "#hud" }
]
```

```bash
node scripts/shot.mjs 'http://localhost:5173/?auto' --game --views views.json --out-dir captures
```

Each view: `at` and `view` first, then `eval`, `click`, `wait`, `hide`, then `delay`
seconds (default 0.5), then the capture. A view that fails prints `FAIL` and the others
still run. The page is not reloaded between views, so what one view changes stays for the
next ones: a hidden HUD stays hidden, a free camera stays until a view runs
`"eval": "__game.view()"`. Order the list accordingly.

**Zoom on a detail.** A contact sheet is for comparing; small objects need pixels:

```bash
node scripts/shot.mjs 'http://localhost:5173/?auto&at=3,7,0' captures/detail.jpg --game --dpr 2 --clip 440,160,400,400
```

**Before and after.** Capture with the same URL and views before the change, into another
folder, then: `python3 scripts/sheet.py before/square.jpg captures/square.jpg --captions "before|after"`.

**A text page.** `node scripts/shot.mjs 'http://localhost:5173/about.html' captures/about.png --full`
and the same with `--phone`.

**A page that offers no hook.** Wait on the DOM, assert on the screen. Pixels are those of
whatever is in front, so get past the start screen and say so in the case:

```js
await T.goto(''); await T.ready();
await T.press('#play');                                  // a finger tap on the phone profile, a click on desktop
await check('something is drawn', async () => {
  const front = await T.front(), p = await T.pixels();
  return [front.startsWith('canvas') && p.sd > 5, `in front ${front}, sd ${p.sd}`];
});
const before = await T.pixels();
await T.key('ArrowUp', 0.4);
await check('the key changes the picture', async () => { const d = T.pixelDiff(before, await T.pixels()); return [d > 3, `diff ${d}`]; });
```

Calibrate before you trust a pixel check: print the difference once with no action (idle)
and once after the action, then choose the threshold, and the region if the scene moves by
itself. Measured on a three.js demo with a spinning object and orbit controls:

| Watched | Idle, 1.5 s | After a camera drag |
|---|---|---|
| Whole screen, desktop | 1.8 | 3.7 |
| Whole screen, phone (the object fills it) | 6.6 | 9.1 |
| Top 12 % of the screen, which the object never reaches | 0 | 3.7 desktop, 6.3 phone |

The whole screen cannot tell the drag from the animation; a still strip can:

```js
const strip = [0, 0, T.view.width, Math.round(T.view.height * 0.12)];
const a = await T.pixels(96, strip); await T.sleep(0.5); const idle = T.pixelDiff(a, await T.pixels(96, strip));
await T.drag([T.view.width * 0.3, T.view.height / 2], [T.view.width * 0.7, T.view.height / 2]);     // T.swipe on phone
const moved = T.pixelDiff(a, await T.pixels(96, strip));
return [idle < 0.3 && moved > 1.5, `idle ${idle}, after the drag ${moved}`];
```

Two thresholds guessed without measuring failed on that demo before this one held. When
the game is yours to edit, a hook that returns the camera position is sharper than any
picture.

**See every check fail once.** A green line proves something only if the case goes red when
the thing breaks. The cheap way needs no copy: take the same measurement before the action
and see that it would not pass (nothing turns before Start is pressed: difference 0). The
thorough way: copy the page, break one thing per copy (the button's handler, the object
never added, the animation line, a typo that throws), serve the copies on another port and
run the same file against each: `node scripts/scenarios.mjs tests/game.scenario.mjs 'http://localhost:8000/no-cube/'`.
Break copies, not the user's sources. On the cold run of section 1, "the middle of the
screen is brighter than the background" stayed green on two of four broken copies, where
the start screen never left: its title and button were in the region (differences of 16 to
48 for a threshold of 15). The fix was to fail the case when `T.front()` is not the canvas.

**A scenario file.** Copy `scripts/example.scenario.mjs`. The shape:

```js
export const base = 'http://localhost:5173/';
export const profiles = ['desktop', 'phone'];           // also 'phone-landscape'
export default async function (T, check, { phone }) {
  await T.goto('');                                      // the real entrance, at least once
  await check('the game gets ready', async () => { const r = await T.ready({ contract: true }); return [r.ok, r.seconds + ' s']; });
  await check('Start works', async () => { await T.press('#play'); return T.waitFor(() => __game.started, 5); });
  await check('W moves the player', async () => {
    const a = await T.eval(() => [__game.player.x, __game.player.z]); await T.key('KeyW', 1);
    const b = await T.eval(() => [__game.player.x, __game.player.z]);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]); return [d > 2, d.toFixed(1) + ' m'];
  });
}
```

Useful checks on the phone profile, where layout breaks first:

```js
await check('touch buttons do not overlap', async () => {
  const hits = await T.eval(() => {
    const r = [...document.querySelectorAll('#touch button')].map((b) => [b.textContent, b.getBoundingClientRect()]), out = [];
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i][1], b = r[j][1];
      if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(r[i][0] + '/' + r[j][0]); }
    return out; });
  return [hits.length === 0, hits.join(', ')];
});
const where = (T) => T.eval(() => [__game.player.x, __game.player.z]), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
await check('the left thumb steers', async () => {            // a virtual stick needs the finger to stay down
  const a = await where(T); await T.swipe([120, 600], [120, 520], { hold: 1.5 }); const b = await where(T);
  return [dist(a, b) > 1, dist(a, b).toFixed(1) + ' m'];
});
```

Touch and click coordinates, and `pixels()` regions, are CSS pixels of the viewport, whatever
the pixel ratio; `T.view.width` and `T.view.height` give its size on the running profile.

**The same cases against the live site.** `node scripts/scenarios.mjs tests/game.scenario.mjs 'https://example.org/'`.
Check first that the live build is the new one (a hashed asset name in the live HTML),
or you test yesterday's game. Do not run cases that write (accounts, scores) against real
users' data.

**Your own script.** `scripts/cdp.mjs` is a library (`node scripts/cdp.mjs --help` lists
it). Memory after a forced garbage collection, as an example of raw protocol use:

```js
import { launch } from './scripts/cdp.mjs';              // the path from your script to this skill
const page = await launch({ profile: 'phone-landscape', dpr: 3, args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] });
try {
  await page.goto('http://localhost:5173/?auto'); await page.ready({ contract: true });
  console.log(await page.eval(() => { gc(); return Math.round(performance.memory.usedJSHeapSize / 1e6) + ' MB of JS heap'; }));
  console.log(page.uniqueErrors());
} finally { await page.close(); }
```

That figure is the JavaScript heap of desktop Chrome. It leaves out textures and buffers on
the GPU, and says nothing of what another engine or a phone will tolerate.

**Several agents on one machine.** Give each its own `CDP_PORT=9420-9429` style range and
its own server port. Each script closes its browser when it ends. A heavy 3D scene times N
agents is N GPU contexts: stagger the captures rather than running them together.

**If your harness has a browser tool.** Fine for a quick interactive look. Use the scripts
for anything you report: their captures are files the human can open, the profile is
throwaway, and the page is never a background tab (a hidden tab stops drawing frames).

---

## 4. Pitfalls

Most rows were observed in the reference project or reproduced while building these
scripts. The rest is defined browser behaviour the scripts guard against; the last row comes
from general knowledge and was not run.

| Symptom | Cause | What to do |
|---|---|---|
| The capture shows a loading bar or the start screen | Captured at page load, not at game ready | `--game`, or `--wait` on a condition. `shot.mjs` warns when it had neither |
| The capture shows a welcome panel, a menu, a consent box | A layer in front. The game was fine behind it | Read `front=`: anything but `canvas…` is not the game. Click through it with a step, or use `?auto` |
| The subject is half out of frame, blurred by motion, or the previous caption is still up | Captured during a camera move or a transition | `--wait` on the state that ends the move, plus `--delay`. A fixed sleep is a guess: loads measured at 6 s took 40 to 70 s on a busy machine |
| A script "captured the end" of a sequence it never reached | The loop that advanced the sequence gave up early | Assert the state before capturing (`--wait`, or a `check`), never assume it |
| Captures change or go blank at random while files are being edited | The dev server hot-reloads the page under the capture | Capture against a build (`vite preview`) or a dev server with `server: { hmr: process.env.NOHMR ? false : undefined }` started with `NOHMR=1` |
| `zsh: no matches found: http://…/?auto` | `?` is a wildcard in zsh | Single-quote the URL. On Windows cmd, double quotes |
| The capture ignores `&at=…` or `&low`, and the shell prints a job number | Unquoted `&` cut the command: the first half ran in the background with a truncated URL | Same |
| `SyntaxError` in a test file around a quote or a backslash | JavaScript written inside a string inside a shell command | Pass functions: `T.eval((x) => …, value)`. Prefer `includes()` to a regular expression in page code |
| Every picture is black or uniform | No WebGL context, or captured before the first frame | `cdp.mjs --check`. `sd` under 3 is flagged by `shot.mjs` and `sheet.py` |
| `webgl NOT AVAILABLE` | No usable GPU: Chrome 159 with `--disable-gpu` gives no WebGL at all, it no longer falls back by itself | `--software` (adds `--enable-unsafe-swiftshader`). Pictures are valid |
| A frame rate measured on a machine with no GPU | Software rendering (renderer string contains `SwiftShader` or `llvmpipe`): it times the CPU rasteriser. The bundled demo ran at 56 frames/s that way, which says nothing about a real scene | Trust frame rates only when the tools say `hardware`. The line `webgl …` of `shot.mjs` tells which |
| Keys stop doing anything after a modifier key; frame rate reads 0 or stays frozen | A `rawKeyDown` sent with `nativeVirtualKeyCode` turned the page `hidden` on macOS, and a hidden page stops drawing | `cdp.mjs` never sends that field. If you write raw `Input.dispatchKeyEvent`, leave it out. `scenarios.mjs` notes when a page ends hidden |
| A button "works" in the test and not for users | `element.click()` reaches an element even under an overlay | `T.click` and `T.tap` send a real pointer at the element's centre and throw when something covers it. `{ force: true }` is the old behaviour |
| A pixel check is green on a page that draws nothing | It read the layer in front: the title and the button of a start screen have pixels too | Fail the case when `T.front()` is not the canvas, and see every check fail once (recipes) |
| A control passes on the phone profile and fails under a finger | The case used `T.click`: a mouse pointer, with no `touchstart`, even on a phone profile | `T.press` (tap on phone profiles, click elsewhere) or `T.tap` |
| A value read through `__game` never changes | It was given to `extra` as a plain value, copied when the hooks were installed | Give a getter: `extra: { get score() { return score; } }` |
| `pixelDiff` near 0 after an action that clearly worked | The scene is periodic or symmetric (a checkerboard moved by one period), or only a tiny thing moved (the player turned in a top-down view) | Print the difference once, choose a move that is not a multiple of the pattern, or measure through a hook |
| `pixelDiff` is large whether or not the action worked | The scene moves by itself (a spinning object, water, clouds, a blinking cursor) | Measure the idle difference first; watch a region the animation does not touch, `T.pixels(96, [x, y, w, h])`; or read state through a hook |
| A free-camera view shows an empty or low-detail place | The game streams content around the player, not around the camera | Place the player near the subject first (`at`), then set `view` |
| The camera ends up under a roof or inside a wall after `place` | `place` moves the player; the follow camera lands wherever it lands | Look at the capture. Give `heading`, or use `view` |
| The human's save shows everything already completed | Tests ran in the human's own browser profile and their teleports counted as play | The scripts use a new empty profile per run. If you test in a shared browser, use a reset parameter and say so |
| A second run cannot start, or the script drives a page you did not open | A fixed DevTools port with a leftover browser on it. Seen here: with `127.0.0.1:PORT` taken, Chrome silently listens on `[::1]:PORT`, so a script that connects to `127.0.0.1:PORT` talks to the other program | `cdp.mjs` picks a free port and reads the endpoint from its own browser's output, never from a guess |
| The machine crawls, the fans run, swap fills | Browsers left open on a 3D scene; several agents each with a tab (measured: GPU process at 87 %, swap nearly full) | One browser at a time, 1280×720 or smaller, closed after use. `node scripts/cdp.mjs --leftovers` |
| Gigabytes of `…-chrome-…` folders in a temp directory | A fresh profile per run that nobody deleted (measured: 66 folders, 8 GB) | `page.close()` deletes the profile; so does every exit path but `kill -9` |
| Automating another browser through OS scripting hangs forever | The OS shows a permission prompt nobody answers | Do not. Ask the human to open the page in that browser |
| A capture looks flatter than the game | It was taken by re-rendering the scene or with `canvas.toDataURL`, which skips post-processing (and can come back empty without `preserveDrawingBuffer`) | `page.screenshot` captures what a user sees: page, canvas, post-processing, HUD |
| Toasts, a HUD or a debug panel spoil a scene capture | A screenshot is the whole screen | `--hide '#hud'`, or `"hide"` in a view |
| The page stops answering after an `alert()` or a `confirm()` | A dialog blocks the page until someone answers | `cdp.mjs` accepts dialogs and logs them in `page.messages` |
| "No page errors" fails on a missing favicon | The browser asks for `/favicon.ico` | Ignored by `cdp.mjs`. Other 404s are real errors |
| A sound is heard, or nothing is heard | The browser is started muted, with autoplay allowed so that audio code runs and its errors show | Nobody listened: say so in the report |
| Chrome refuses to start in a container | Running as root needs `--no-sandbox`; a small `/dev/shm` crashes tabs | `CHROME_ARGS='--no-sandbox --disable-dev-shm-usage'` (not verified here, see gaps). The launch error quotes Chrome's own last lines |

---

## 5. Reporting rules

A report is read by someone who was not watching. It says what was seen.

| To be able to write | You need | This does not count |
|---|---|---|
| "Here is what it looks like" | A capture you opened yourself, `front=canvas…`, not flagged uniform, taken after a readiness condition | A file you did not open. A capture whose caption says more than its pixels |
| "Feature X works" | A scenario case that fails when X is broken, and that you saw fail once: a measured effect with a threshold, on the profile concerned | A capture. An absence of console errors. A case that was never red |
| "The layout holds on a phone screen" | Phone-profile captures, plus geometric checks (overlap, size, reachability) | — |
| "It works on phones" | A person with a real phone | Any emulated run. The emulated profile has the screen, the touch events and the user agent of a phone; it has the memory, the GPU, the browser engine and the heat of your desktop |
| "It is smooth" | A frame rate under hardware rendering, given as "on this machine" | A frame rate under software rendering. A desktop figure presented as a phone figure |
| "The sound is right" | A person listening | "The audio code started without error" — which is the sentence to write instead |
| "It is fixed on the live site" | The scenario run against the live URL, after checking that the live build is the new one | A local run |

Close every report with three short lists:

```
Verified      what you saw, each with its evidence (capture path, scenario line, command)
Not verified  what you did not see or could not judge, and why
Needs you     the one thing only the human can do, with the URL and what to send back
```

For a phone, "needs you" is concrete: the URL, "open it and start the game", and what to
send back if it fails: the phone model, the browser, and the moment it stops (while loading,
at the start button, after ten seconds of play).

A scenario that never ran on the real target is still worth having. Say what it is: in the
reference project some fifty cases found a real layout bug (touch buttons on top of each
other) and could not see that the game crashed on a real phone.

---

## 6. Known gaps

- **Linux and Windows were not run.** The code paths exist (binary lookup, temp folders,
  signals); nothing was executed there. `--leftovers` is not available on Windows.
- **Only Google Chrome 159 was driven.** Chromium, Edge and Brave are looked up and speak the
  same protocol; none was tried. Chrome older than 112 predates `--headless=new` and was not tried.
- **Node 24 only.** Node 22 has the built-in `WebSocket` the library needs; it was not run there.
- **A machine with no GPU was only simulated** (`--disable-gpu` on a Mac). The advice for
  containers (`--no-sandbox`, `/dev/shm`) comes from general knowledge, not from a run.
- **No real phone, and no WebKit.** Nothing here drives Safari or a device. In the reference
  project the phone crash could only be approached through desktop measurements, and the
  fix had not been confirmed on a device when this was written.
- **Headed mode** (`launch({ headless: false })`) and **port 0** (let the system choose) go
  through the same code and were not run.
- **Several browsers at once** were never run together: one at a time by rule. Port ranges
  were tested, real parallel load was not.
- **`pixels()` thresholds** (`sd < 3` uniform, `mean < 8` black) were set on a handful of
  pages. A legitimately dark or foggy scene can trip them: they are warnings, look at the image.
- **Pixel checks are the weak kind.** They need calibration on each page, cannot tell an
  action from an animation without a still region, and read whatever is in front. Nothing
  here breaks the page for you: seeing a check fail is done by hand, on copies.
- **`front()` looks at one point**, the centre of the viewport. A panel on the side is not
  detected; an element with `pointer-events: none` is skipped, which is what lets a HUD through.
- **Pointer lock and fullscreen** were not tested in headless Chrome. Mouse-look games that
  require pointer lock may need a hook to turn the camera.
- **Gamepads, device orientation, multi-touch gestures beyond one finger** have no helper.
  `page.touch()` accepts several points; pinch was not tried.
- **Video capture** is not provided. A sequence of captures on a sheet is the substitute.
- **The hooks were tested on three.js 0.188** with `WebGLRenderer`. The WebGPU renderer was
  not tried.
- **The bundled demo needs WebGL 2.** A browser with WebGL 1 only shows its "not available"
  message, and the example scenario fails there for that reason alone.
- **The live-site recipe** was run against local servers only.
- **The phone profile draws more pixels than the desktop one** (780×1688 against 1280×720):
  on a heavy scene it is the costlier of the two captures.

---

## 7. Field notes

Standing instruction: when you learn something while using this skill — a Chrome flag that
changed, a browser that behaves differently, a check that caught a real bug or missed one —
append it here with the date, the versions and what you observed. One or two lines. This
file is meant to compound.

- 2026-12 · Chrome 159, macOS · `--disable-gpu` alone gives no WebGL context;
  `--enable-unsafe-swiftshader` or `--use-angle=swiftshader` gives software WebGL.
- 2026-12 · Chrome 159, macOS · With `127.0.0.1:PORT` taken, Chrome prints
  `DevTools listening on ws://[::1]:PORT/…` and carries on.
- 2026-12 · Chrome 159, macOS · `Input.dispatchKeyEvent` `rawKeyDown` with
  `nativeVirtualKeyCode` set: `document.visibilityState` becomes `hidden`, animation frames stop.
- 2026-12 · Chrome 159 · Phone profile: `(pointer: coarse)` matches, `navigator.maxTouchPoints`
  is 5, a tap produces `pointerdown touchstart touchend mousedown click`.
- 2026-12 · three.js 0.188 · `OrbitControls` follows `T.drag` (mouse) and `T.swipe` (one finger).
- 2026-12 · A whole-screen `pixelDiff` on a self-animating scene: idle 1.8, after a camera
  drag 3.7. Not a usable signal without choosing a still region.
- 2026-12 · three.js 0.188, Chrome 159 · A rotating cube, whole-screen `pixelDiff` over 0.5 s:
  0 while it stands still; 4.9 to 5.8 on desktop and 17 to 19 on the phone profile while it turns.
- 2026-12 · A region check ("centre brighter than the background by more than 15") passed on a
  page whose script had thrown: the start screen's title and button sat in the region. Only
  running the file against broken copies showed it. Guard pixel checks with `front()`.
- 2026-12 · The side-by-side sheet showed at once what the desktop capture could not: with a
  fixed vertical field of view, the object was wider than the 390-pixel phone profile.
- 2026-12 · Chrome 159 · On a phone profile `click` gives `pointerdown:mouse mousedown mouseup
  click` and no touch event; `tap` and `press` give `pointerdown:touch touchstart touchend
  mousedown mouseup click`.
- 2026-12 · `automation-hooks.js` copied `extra` with an object spread, which froze getters at
  their first value. It now keeps them live.
