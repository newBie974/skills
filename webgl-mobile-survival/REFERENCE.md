# WebGL Mobile Survival: reference

Facts, recipes and limits. Read section 1 before quoting any of it: part of this method
is measured, part is only designed.

1. [What is established, and what is not](#1-what-is-established-and-what-is-not)
2. [The checklist, in the order that pays off](#2-the-checklist-in-the-order-that-pays-off)
3. [Platform limits, with sources](#3-platform-limits-with-sources)
4. [The tools](#4-the-tools)
5. [Recipes](#5-recipes)
6. [How to test, and what each test proves](#6-how-to-test-and-what-each-test-proves)
7. [Known gaps](#7-known-gaps)
8. [Field notes](#8-field-notes)

## 1. What is established, and what is not

The method comes from one project: Hell-Bourg, a Creole village in Réunion island, a
three.js 0.188 game (<https://github.com/newBie974/hell-bourg>).

**What happened there, in order.**

1. Touch controls and a "low" mode (pixel ratio cap, no post-processing, smaller shadows,
   less vegetation) were written and tested with emulated fingers on a desktop. The report
   said mobile was in place. Nothing had been measured about memory.
2. First visit on a real phone: the page loaded, stopped, reloaded by itself, then the
   browser showed that it could not open the page. Same in the two browsers tried.
3. Adding up the decoded size of the images explained it: about 1 GB of textures from files
   that weighed a few MB each. First round of fixes: images shrunk in the browser before
   upload, working arrays of the mesh builders released, CPU copies of static geometry freed
   after upload. JavaScript heap in an emulated phone profile: about 1 150 MB down to 301 MB.
4. Second visit: the start screen now appeared; pressing Play killed the page as before.
5. The game was then measured in desktop Safari, at process level. The page process stood
   at 2.2 to 2.9 GB and the GPU process peaked at 3.7 GB, numbers the JavaScript heap never
   showed. The 3.7 GB peak came from one of the fixes of round one: a forced render of the
   whole scene, without culling, to upload everything at once. Second round: that forced
   upload removed (GPU peak 0.4 GB), reduced assets generated ahead of time by script
   (94 MB down to 31 MB of files), short pauses between loading steps (page process about
   1 GB while building instead of 2.3 GB), a breadcrumb that survives a killed page.
6. Later the human reported that the start page did not scroll smoothly on the phone: in
   portrait the live 3D scene was still rendered behind a panel that covered it. It was
   replaced by a still picture and the loop stopped drawing behind the panel.

**Not established.** After step 5 nobody confirmed that the game starts on that phone. The
last desktop Safari measure was still about 1.6 GB for the page process. The phone model,
and the memory at which it killed the page, were never known. So this skill can say which
actions lowered which measured number on a desktop; it cannot say "do this and a phone
will hold". Treat every project as unconfirmed until a human has played it on a device.

**What I verified while writing this skill** (macOS, Python 3.11, Pillow 12, Node 24,
Chrome 159 headless with a hardware GPU, three.js 0.188):

| Piece | How it was run | Observed |
|---|---|---|
| `texture_budget.py` | on the reference assets (416 textures) and on a synthetic folder of odd files | 2 178 MB estimated from 63 MB of files; exit codes 0, 1, 2; JSON output; KTX2 read from a hand-made header only |
| `make_low.py` | same assets, four option sets | 93.8 MB to 29.9 MB, estimate 1 772 MB to 247 MB; geometry buffer views byte-identical in 66 of 66 models; 254 embedded images decode; skies keep their mean radiance within 0.1 % |
| reduced files in three.js | the reduced `.glb` (WebP kept inside), `.hdr` and `.jpg` loaded by GLTFLoader, HDRLoader, TextureLoader in a test page | load and render, no page error |
| `quality.js` | 7 page loads, desktop and emulated phone | tier, pixel ratio (1.25, 1.5, pinned 1), asset folder, post-processing on high only, all as designed |
| context loss | `forceContextLoss()` then `forceContextRestore()` | loop stops, restarts, picture identical; no restore within the delay shows the reload panel |
| context loss after freeing CPU copies | same, with attribute arrays set to null after upload | three.js throws in `createBuffer`, the canvas stays empty |
| start screen gate | emulated portrait, landscape, desktop | portrait: 3 frames then none until Play; the others keep drawing |
| `diag.js` breadcrumb | renderer killed with the DevTools `Page.crash` command | next load knows the last step, also when killed in the middle of loading; a normal reload is not reported |
| `diag.js` overlay and receiver | `?diag&diagto=5281` with `diag_receiver.py` | overlay text present; 7 lines received |
| `touch.js` | emulated touch events, portrait and landscape | stick, look with a second finger, pinch, tap once, toggle; 7 buttons, no overlap, all at least 44 px |
| `proc_peak.py` | on headless Chrome loading the test page | page process series and peak printed; the GPU group stayed at 0 under my `--filter` (see gaps) |

**What a second agent verified**, using only this skill on a made-up game (12 generated
textures of 2048 and 4096 px, three.js 0.188, same machine):

| Piece | How it was run | Observed |
|---|---|---|
| steps 1 and 2 | `texture_budget.py`, `make_low.py` with two rules and one `--exclude` | 537 MB estimated from 77 MB of files, 88 MB after; the excluded mask byte-identical |
| `make_low.py --budget` | alone, with `--max`, with a rule, with an impossible budget | picks 1024 px (67 MB) and names the cost of 2048 px; exit 1 when nothing fits. Before the fix it answered 512 px whatever the budget |
| `tier_check.mjs` | desktop, emulated phone portrait and landscape, `?low`, `?high`, `--kill-at`, a 404, a dead server | tier, ratio and image folder as designed; after the kill the next visit is `safe`, ratio 1, panel present, nothing loaded before a tap; exit 1 on the 404, the dead server and a wrong `--expect` |
| `startScreenGate().rearm()` | emulated portrait, loop running during the load | without it 3 textures on the card before Play, with it all 12 |
| `proc_peak.py --browser chrome --filter` + profile folder name | a fresh headless Chrome per tier, twice (started by hand, then by `tier_check.mjs`) | GPU process 701 and 692 MB with the full set, 179 and 184 MB with the low set; page process peak 386 MB against 131 and 202 MB |
| `diag.js` overlay and receiver | `?diag&diagto=5281` | overlay shows 66 MB of scene textures; 13 lines in the log |

None of it ran on a phone.

## 2. The checklist, in the order that pays off

Ordered by what moved the measured numbers most in the reference project. Stop and measure
after each line; do not apply them all blind.

1. **Count the textures before writing code.** `texture_budget.py` on the asset folders.
   Decoded size is width × height × 4 bytes × 4/3, whatever the file weighs. The reference
   project had 1 GB there and nobody had looked.
2. **Delete what the game does not load.** Unused models and alternative skies cost
   nothing at run time but they hide the real total and weigh on the deploy.
3. **Generate the reduced set ahead of time** (`make_low.py`) and make the low tier read
   another folder. Shrinking in the browser still decodes every image at full size first.
4. **Choose the tier before anything heavy exists** (`quality.js`): before the renderer,
   before any loader. Every module reads the same decision.
5. **Low tier draws straight to the canvas**: no post-processing chain (each pass is one or
   more full-screen buffers), pixel ratio capped (a phone at ratio 3 draws 9 times the
   pixels of ratio 1; the reference used 1.25), shadow map at 1024.
6. **Release build-time memory at once.** Arrays used to assemble a mesh are dropped as soon
   as the geometry exists. This alone took the reference heap from 1 150 MB to 600 MB, on
   desktop too.
7. **Never upload everything in one frame.** Let culling and the camera decide what goes to
   the GPU. The forced full upload was the 3.7 GB peak.
8. **Breathe between loading steps** (`await tier.breathe()`): the browser cannot reclaim
   while one long task runs.
9. **Size run-time textures by tier too**: canvas atlases, shadow maps, masks turned into
   textures, the environment map. They are not in the asset folder; find them with
   `sceneTextureMemory` or the `?diag` overlay.
10. **Do not render behind a start screen that covers the view** (`startScreenGate`), and
    show a still picture instead.
11. **Leave a breadcrumb and show it first** (`diag.js`), then ask the human for one test.
12. **Have a way in that needs no 3D**: a video or a set of pictures of the same content, for
    the visitors whose device will not hold it whatever you do.

Smaller gains seen once: normals and colours stored as bytes instead of floats on the low
tier (a quarter of the memory for those attributes); freeing CPU copies of static geometry
after upload (hundreds of MB there, but see the context loss consequence in section 5).

Two suspicions that measurement cleared, so do not start with them: the number of compiled
shader programs (88; replacing every material by one changed nothing), and the cost of
packing vertex attributes.

## 3. Platform limits, with sources

Checked on the web on 2026-12-30. Check again before relying on a number: these move.

| Question | What the sources say | Source |
|---|---|---|
| How much memory may a page use on iOS? | No documented figure. The system kills the web content process under memory pressure; Safari reloads the page, and after repeated kills shows "A problem repeatedly occurred". No error reaches JavaScript and no `webglcontextlost` is seen before the kill. Reported on many iPhone and iPad models, "easier on lower end devices". Open, unresolved. | WebKit bug 300782, filed 2025-10-15, status NEW: <https://bugs.webkit.org/show_bug.cgi?id=300782> |
| Is there an official per-tab limit to plan against? | None found. An Apple forum thread asking exactly this for a three.js scene has no answer. | <https://developer.apple.com/forums/thread/741624> (November 2023) |
| Do other browsers on iPhone behave differently? | No. All iOS browsers are built on WebKit; alternative engines are allowed in the EU and Japan on paper, none has shipped. | Mozilla, 2026-11-20: <https://blog.mozilla.org/en/mozilla/internet-policy/apple-ios-browser-engine-rules/> |
| What does a texture cost once loaded? | PNG, JPEG, WebP and AVIF are decompressed and uploaded uncompressed: width × height × 4 × 1.333. One 4096 × 4096 image with mipmaps is 90 MB. GPU-compressed formats (KTX2) stay compressed on the card, 4 to 8 times smaller. | Don McCurdy, 2024-02-11: <https://www.donmccurdy.com/2024/02/11/web-texture-formats/> |
| Can a page ask how much video memory there is? | No: "WebGL doesn't offer APIs to query the maximum amount of video memory". Mipmaps add about 33 %. Compressed texture formats are smaller in GPU memory but lower quality, "generally only acceptable for colors". | MDN, WebGL best practices, modified 2026-10-31: <https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices> |
| Largest texture safe everywhere? | 4096 is supported by effectively all systems; larger is not guaranteed. | same MDN page |
| Largest 2D canvas on iOS Safari? | 16 777 216 pixels in area (4096 × 4096). Separately, a total canvas memory cap reported at 224, 256 or 384 MB depending on the iOS version; not documented by Apple. A canvas used to shrink an image counts. | pqina, 2022-01-12: <https://pqina.nl/blog/canvas-area-exceeds-the-maximum-limit/>; WebKit bug 195325 |
| When is a lost context given back? | Only if the `webglcontextlost` event was cancelled (`preventDefault()`). Then "resources such as textures and buffers that were created before the context was restored are no longer valid" and must be created again. | WebGL specification, section on the context lost event: <https://registry.khronos.org/webgl/specs/latest/1.0/> |
| Can I read the device memory? | `navigator.deviceMemory`: limited availability, not standard, rounded and clamped, secure contexts only. Do not build the tier on it. | MDN, modified 2026-11-06: <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/deviceMemory> |
| Can I read the page's memory? | `performance.memory`: deprecated, Chromium only, JavaScript heap only, described as unreliable. | MDN, modified 2026-08-21: <https://developer.mozilla.org/en-US/docs/Web/API/Performance/memory> |

Read from the three.js 0.188 source, not from a web page: `WebGLRenderer` cancels the lost
event itself and rebuilds its state on restore; `setPixelRatio` resizes the drawing buffer;
`GLTFLoader` loads embedded images with `ImageBitmapLoader` where available; `HDRLoader`
produces half-float RGBA (8 bytes per pixel).

Consequence for design: since nothing tells the page its budget, the tier is chosen from
what is known at start, and the budget you hand to the scripts is an assumption to write
down, not a limit.

## 4. The tools

All scripts have `--help`. Python 3.8+ with Pillow; numpy only for `.hdr` files. macOS and
Linux; Windows untested.

**`scripts/texture_budget.py FOLDER... [--budget MB] [--top N] [--exclude GLOB] [--no-mipmaps] [--json]`**
Reads headers only. Counts JPEG, PNG, WebP, GIF, BMP, TGA, TIFF, AVIF, images inside `.glb`
and data-URI images in `.gltf` at 4 bytes per pixel plus mipmaps; `.hdr` at 8 bytes per
pixel; `.ktx2` at 1 byte per pixel. Prints the total, the worst offenders, totals per
folder and per pixel size, and the total for each uniform cap from 4096 to 128. Exit 1
when over budget. Default budget 256 MB: an assumption (the reduced set of the reference
project lands at 247 MB by this estimate, and is unconfirmed on device). Data images in
the folder are counted like textures: `--exclude` the ones that are never sent to the card.

**`scripts/make_low.py SRC DST [--max PX] [--rule GLOB=PX]... [--budget MB] [--exclude GLOB]... [--hdr-width PX] [--quality Q] [--only-changed] [--glb-no-webp] [--dry-run] [--verbose]`**
Mirrors SRC into DST with the same paths. Resizes JPEG, PNG, WebP in their own format;
re-packs images inside `.glb` without touching geometry; shrinks `.hdr`; copies the rest.
`*` in a rule also matches `/`; the first matching rule wins; `--max` covers the rest (512
when neither `--max` nor `--budget` is given). `--budget` alone finds the largest uniform
cap that fits, from 4096 down in powers of two, and says what the step above would have
cost so that you can spend the difference with rules. Combined with `--max` or `--rule` it
only lowers the caps you gave, and says so when they already fit. Never deletes.
Exit 1 when a file could not be read or reduced (it is copied unchanged and named).
The set used in the reference project, as rules:

```bash
python3 scripts/make_low.py public/assets public/assets-low --max 512 \
  --rule '*atlas*=1024' --rule '*/color.jpg=512' --rule 'textures/*=256' \
  --rule 'models/*.glb=256' --hdr-width 512
```

**`scripts/proc_peak.py --browser safari|chrome --seconds N [--filter TEXT] [--match NAME=REGEX]`**
Samples the heaviest page process and GPU process about once per second and prints the
series, the peak and the end. Physical footprint on macOS. For comparing two versions of a
page on one machine.

**`scripts/tier_check.mjs URL [--phone] [--landscape] [--expect low|high] [--until EXPR] [--click SELECTOR] [--kill-at S] [--shot FILE] [--port N] [--json]`**
Starts the system Chrome headless with a throwaway profile, loads the page as a desktop or
an emulated phone and prints the tier published by `quality.js`, the canvas size, the
folders the images came from and the page errors. `--kill-at` kills the page (DevTools
`Page.crash`) and reports the visit after it. Node 22+, no npm package, nothing downloaded.
Exit 1 on a page error, a page that does not load, a wrong tier, or no panel after a kill.

**`scripts/diag_receiver.py [--lan] [--port 5281] [--page-port 5173] [--log FILE] [--max-mb 5]`**
Appends the lines posted by `diag.js` (`?diagto=PORT`) to a file (default
`captures/device.log`). `--page-port` is only used to print the address to open on the
phone. Standard library only.

**`assets/quality.js`**: `isTouch()`, `pickTier(options)`, `adaptivePixelRatio(renderer, options)`,
`watchContext(renderer, options)`, `startScreenGate(options)`. Each is documented in the file.
**`assets/diag.js`**: `createDiag(options)` giving `previous`, `note`, `step`, `tier`, `mount`,
`overlay`, `text`; and `sceneTextureMemory(scene)`.
**`assets/touch.js`**: `createTouchControls(surface, options)`.
No dependency, no import of three.js: copy them next to your code.

## 5. Recipes

**Wiring, in order.**

```js
import { createDiag } from './diag.js';
import { pickTier, watchContext, startScreenGate, adaptivePixelRatio } from './quality.js';

const diag = createDiag({ key: 'mygame-diag' });
const tier = pickTier({ previous: diag.previous });          // before renderer and loaders
diag.tier(tier.name);
if (diag.previous) diag.mount(document.querySelector('#start .card'));   // before loading

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(tier.pixelRatio);
const base = tier.assets;                                    // 'assets/' or 'assets-low/'

const gate = startScreenGate();                              // see the loop in quality.js
async function loadWorld() {
  for (const [name, build] of steps) { diag.step(name); await build(); await tier.breathe(); }
  diag.step('ready'); gate.rearm();                          // upload now, behind the start screen
  playButton.disabled = false;
}
if (tier.safe) loadButton.addEventListener('click', loadWorld, { once: true });   // no load without a tap
else loadWorld();
const composer = tier.low ? null : buildPostProcessing();
```

The asset folders must be siblings with the same inner paths (`assets/`, `assets-low/`);
other names go in `pickTier({ assets: { low, high } })`. If the game follows the kit's
automation contract (`window.__game`, `?auto` to skip the start screen), keep it: nothing
here depends on it.

**After a visit that was cut short.** `tier.safe` is true when the low tier itself did not
survive. The page should then wait for a tap before loading the world (an automatic reload
that starts loading at once is how the reload loop described in the WebKit bug feeds
itself), cap the ratio at 1 (done by `pickTier`) and skip optional modules. Designed from
the failure, tested only with a simulated kill.

**Context loss.** `watchContext(renderer, { onLost: stopLoop, onRestored: startLoop, note: diag.note })`.
three.js re-uploads from CPU copies. If you freed those copies after upload to save memory,
pass `canRestore: false`: observed here, a restore then throws inside three.js and leaves
an empty canvas, so a reload is the only way back. That is the price of that saving. To
test: `renderer.forceContextLoss()` then `renderer.forceContextRestore()` in the console.

**Start screen in narrow portrait.** The panel takes the whole screen, a still capture of
the scene sits at the top, and the loop skips rendering until Play:

```css
@media (max-width: 760px) and (orientation: portrait) {
  #start .card { width: 100%; height: 100%; overflow: auto; overscroll-behavior: contain; }
  #start .view { display: block; height: 24svh; background: #2b3a30 url(start.jpg) 50% 45% / cover; }
}
```

Use `svh`, not `vh`: the browser bars change the viewport height on phones. Make the still
picture from a capture of the game itself (about 1200 × 600, 100 KB in the reference).

**Touch layout.** Keep the lower left free for the thumb that steers: the reference moved its
minimap to the top and shrank it from 160 to 100 px ("it ate a quarter of the screen").
Small top buttons in a row, not a column: in landscape a column ran under the action
buttons, which a test on rectangles found and a screenshot had half hidden. Add
`viewport-fit=cover` and `env(safe-area-inset-*)`. Request pointer lock only when not on
touch. A hint to rotate the phone is cheap and helps.

**Data images.** `make_low.py --exclude` every image that code indexes by pixel. In the
reference, ground masks of 2800 × 2400 became a 36 MB texture; they were halved in code,
with a canvas, where the code knew the size was free to change.

**Geometry built in code.** Build into plain arrays, create the `BufferGeometry`, then empty
the arrays in the same function. On the low tier, `Int8Array` normals and `Uint8Array`
colours with `normalized = true` instead of floats.

**Finding what holds memory, by subtraction.** Give the loader two debug parameters:
one that skips named modules (`?no=vegetation,props`) and one that stops loading at a named
step. Measure the process peak with each. This is how the forced upload and the far
terrain ring were found; reading the code had not found them.

**Measuring a desktop browser.** One window, one tab, then:

```bash
python3 scripts/proc_peak.py --browser safari --seconds 40     # then load 'http://localhost:5173/?low&touch'
```

With Chrome, no window is needed: `tier_check.mjs` starts a fresh browser whose profile
folder is named `tier-check-…`, and that text is on the command line of its page and GPU
processes, so your everyday browser is left out. Once per tier:

```bash
python3 scripts/proc_peak.py --browser chrome --filter tier-check- --seconds 20 --quiet &
node scripts/tier_check.mjs 'http://localhost:5173/?high' --click '#play'; wait
```

Compare the two summary lines. With a browser you start yourself, give it
`--user-data-dir=/tmp/peak-profile`, filter on `peak-profile`, and restart it between the
two versions (the GPU process is shared and keeps its lifetime peak). The page figure moved
by tens of MB between two identical runs here: trust large differences only.

**Simulating a kill on a desktop.** `tier_check.mjs URL --phone --kill-at 3`, or by hand: the
DevTools command `Page.crash` on the tab, then open the page again. Keep one tab only: a
second tab of the same game rewrites the trace with its own lines when it goes to the
background, and the next visit then learns nothing (it cost one false failure here).

For the JavaScript heap per step in Chrome, launch it with
`--js-flags=--expose-gc --enable-precise-memory-info`; `diag.step` then collects before
reading and appends the heap to each line.

**The device test, as one action for the human.** Same Wi-Fi, dev server listening on the
network, then `python3 scripts/diag_receiver.py --lan --page-port 5173` and send the printed
address. You read `captures/device.log` while they play. On the deployed site (https) the
receiver cannot be reached: there, ask for a screenshot of the "previous visit was cut
short" panel, or the Copy button, and the phone model.

## 6. How to test, and what each test proves

| Test | Proves | Does not prove |
|---|---|---|
| Emulated phone profile in a desktop browser (`tier_check.mjs --phone`, your browser tool, or the `headless-game-qa` skill if installed) | layout, touch input, which tier is chosen, that the reduced assets load | anything about memory, GPU or frame rate on a phone: the engine, the memory and the GPU are the desktop's |
| `texture_budget.py` | a floor for texture memory, and which files to shrink | that the total fits a device |
| `proc_peak.py` on desktop Safari or Chrome | that a change lowered the peak, on that machine | the level a phone reaches or accepts |
| Breadcrumb read after a real visit | the step at which that device stopped | why |
| A human playing on the device, from the start screen, for a few minutes | that it works on that device | other devices |

Go through the start screen at least once in every test (`tier_check.mjs --click '#play'`):
the second crash of the reference project happened on the Play button, and a URL parameter
that skips the start screen hides exactly that.

Words for the report: "layout and touch verified in an emulated profile; texture estimate
N MB; desktop peak X MB before, Y MB after; not run on a device". Never "works on mobile"
without the last line of the table.

## 7. Known gaps

- **No confirmed success on a real phone**, in the reference project or here. The whole
  method is a set of measured reductions plus a way to learn where a device stops.
- **No budget is known.** 256 MB of textures is where the reference project landed, not a
  threshold anyone validated.
- **Android was never tried.** Nothing here was observed on Chrome for Android.
- **GPU-compressed textures (KTX2 / Basis) were not used.** By the sources in section 3 they
  are the next large saving (4 to 8 times on the card). `make_low.py` cannot produce them;
  `texture_budget.py` reads only their header, tested on a hand-made one.
- **Crash-aware start (`tier.safe`, the panel before loading) is a design**, tested with a
  simulated kill in desktop Chrome. The reference project showed its panel only after a
  successful load, so a page dying while loading could never show it; whether the corrected
  order breaks a real reload loop is unknown.
- **The breadcrumb needs localStorage.** Where storage is refused it lives in memory only and
  the next visit learns nothing.
- **`proc_peak.py`**: the Safari preset was run only against WebKit processes that happened
  to exist, not against Safari showing a game (the reference project did that with a shell
  script this one replaces). `--filter` must be the profile folder name, not the DevTools
  port. On macOS a sample takes more than a second, so 20 seconds give about 13 samples.
  The Linux path was not run.
- **`tier_check.mjs`** was run on macOS with Chrome 159 only, against one small page. The
  Chromium, Edge and Linux lookups were not exercised. Its phone is 390 × 844 at ratio 3 and
  nothing else. It reads the tier from `globalThis.__quality`; a game that decides its tier
  another way gets the image folders and the errors only.
- **`gate.rearm()` moves the upload, it does not shrink it.** Every visible texture still
  goes to the card in a few frames, behind the start screen instead of on Play. Whether
  that is kinder to a phone was not measured.
- **Two tabs of the same game share one breadcrumb key**: the one sent to the background
  overwrites the other's trace.
- **`make_low.py`** resizes normal maps like colour images (no renormalisation), cannot
  rewrite images inlined in `.gltf`, leaves meshopt-compressed models alone (guard tested
  on a model that only declares the extension), and does not reduce geometry at all.
- **`sceneTextureMemory`** misses render targets and post-processing buffers, and assumes
  4 bytes per pixel for shadow maps.
- **Frame rate on phones was never measured.** The adaptive pixel ratio was tested with a
  fake clock only.
- **Windows**: nothing was run there.

## 8. Field notes

Standing instruction: when you learn something while using this skill (a device that held
or did not, with its model, the tier and the texture estimate; a limit that changed; a
script that failed on a file), append it here with the date. A confirmed device result is
the most valuable line this file can receive.

- 2026-12-30. Written from the reference project. Reduced set of that project: 368
  textures, 247 MB estimated, 30 MB of files. Device result: unknown.
- 2026-12-30. Cold test on a made-up game of 12 textures (4 at 4096, 8 at 2048): 537 MB
  estimated, 88 MB with colour 1024, normals 512, atlas 2048. Desktop Chrome GPU process
  701 MB against 179 MB: on that machine the process figure followed the estimate plus
  about 110 to 170 MB. Device result: none.
