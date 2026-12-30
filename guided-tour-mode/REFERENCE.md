# Guided tour mode: reference

Facts, numbers and recipes. `SKILL.md` has the method; come here when you integrate, frame,
test, or when something looks wrong.

1. [What was verified, and how](#1-what-was-verified-and-how)
2. [Integration](#2-integration)
3. [Options of `tour.js` and `flyover.js`](#3-options)
4. [Choosing stops and writing captions](#4-choosing-stops-and-writing-captions)
5. [Framing rules](#5-framing-rules)
6. [Pitfalls met](#6-pitfalls-met)
7. [Testing each stop by capture](#7-testing-each-stop-by-capture)
8. [Known gaps](#8-known-gaps)
9. [Field notes](#9-field-notes)

## 1. What was verified, and how

The method comes from the reference project (Hell-Bourg, a Creole village in Réunion
island, <https://github.com/newBie974/hell-bourg>, `web/src/visite.js` and
`web/src/survol.js`): a tour of fifteen shots and a free fly-over, shipped and corrected
over several rounds with the owner. The files here are a rewrite of that code as generic
modules; the rewrite was run on the starter of the `threejs-world-runtime` skill with its
synthetic village (three.js 0.188, Vite 8, Chrome on macOS, Apple GPU).

| What | How it was checked | Result |
|---|---|---|
| `tour.js`, `tour.css` on desktop and on an emulated phone | `tour.scenario.mjs` through `scenarios.mjs` of `headless-game-qa`, 4 stops | 30 of 30 cases, no page error |
| Each stop | one capture per stop, both profiles, opened and looked at | subject in frame, caption readable |
| Three checks can fail | broke the code three times: "Next" skipping during a flight, a host style hiding the closing card, ray casting off with the camera on the tree side | each time the matching case went `FAIL`, the others stayed green |
| Ray casting changes the picture | same stop captured with `occlusion: false` and with the default | 23 % of the line free, a trunk on the subject; then 100 % |
| Cost of choosing an angle | `tour.check()` on a scene of 440 000 ground triangles | 830 to 1340 ms per stop with plain three.js ray casting, 7 to 37 ms with the chunked version shipped |
| Closing card | waited for it without touching anything | lines at 2 s, credits at 5.5 s, buttons at 8 s; buttons hidden and not pressable before |
| Reduced motion | emulated `prefers-reduced-motion` | cuts instead of flights, camera still (0.000 m drift in 1 s) |
| `flyover.js` | orbit by itself on both profiles; free flight with keys; path mode through the API | 34 m in 2 s; `W` 40 m in 1 s, descent stopped above the ground; path followed |
| Custom `pose`, `closing.pose`, `occluders`, `labels`, callbacks, `dispose()` | driven through the API in the page | behaved as documented |
| The folder alone is enough | a second agent, given this folder and the starter only, built a tour of five shots (two buildings, a pond, a viewpoint through `pose`) and ran the scenario | 30 of 30 on its tour and on the example list; it met two faults, fixed since: a closing move without limit, a sheet without the last frame (section 6) |

Not verified: see [Known gaps](#8-known-gaps).

## 2. Integration

Copy `assets/tour.js`, `assets/tour.css` and, if you want it, `assets/flyover.js` next to
your sources. They import `three` and nothing else.

**The five things every integration needs**

1. **Create it once the scene exists**, with a height function if you have one:
   `createTour({ scene, camera, renderer, groundAt, stops, closing, onLeave, onPlay })`.
2. **Give it the last word on the camera.** In the render loop: `if (!tour.active &&
   !fly.active) player.update(dt); tour.update(dt); fly.update(dt);` then render. A player
   update that runs after the tour puts the camera back behind the player every frame.
3. **Make what follows the player follow the tour.** Shadow maps centred on the player,
   level-of-detail rings, streaming, a minimap, a compass: during the tour they must be
   centred on `tour.focus` (a `Vector3`: what the camera looks at), or `fly.focus`. On the
   starter the shadow map covered 50 m around the player: without this, every stop further
   than that had no shadows at all. The reference project gave its interface a stand-in
   object with the same fields as the player (`pos`, `yaw`) for the duration of the mode.
4. **Hide the game interface.** `<html>` carries `tour-active` (or `fly-active`) while a
   mode runs. `tour.css` hides `#hud` and `#start` with it: change those two selectors to
   yours. Hide the player's body too if it would stand in a shot (`onStart`, `onLeave`).
5. **Offer two doors.** A button on the start screen, disabled until the world is built,
   and a direct link (`?tour`) that skips the start screen: the link is what gets sent to
   people. Leaving the tour should drop the visitor into the game, not back on a menu.

**On the starter of `threejs-world-runtime`** (what was run for this skill). Copy `tour.js`
and `tour.css` into `src/`, and your list of stops as `src/stops.js` (start from
`assets/stops.example.js`, the list used for that run). Then `src/main.js`:

```js
import { createTour } from './tour.js';
import './tour.css';                                    // Vite loads it after the styles of index.html, as it must be
import { tourStops, tourClosing } from './stops.js';

// in boot(), in place of the line `const hooks = installAutomation(…)`
const q = new URLSearchParams(location.search), groundAt = (x, z) => world.heightAt(x, z);
const tour = createTour({ scene, camera, renderer, groundAt, stops: tourStops(world, scene), closing: tourClosing(world),
  autoAdvance: !q.has('hold'),                                   // ?hold: stay on each stop, for captures
  onStart: () => { player.body.visible = false; },
  onLeave: () => { player.body.visible = true; start(); },       // leaving drops the visitor into the game
  onPlay: () => { player.body.visible = true; start(); } });
$('tour').addEventListener('click', () => { $('start').hidden = true; tour.start(); });
const hooks = installAutomation({ scene, camera, renderer, player, world, extra: { col, params, low, tour, get started() { return started; } } });   // tests read __game.tour

// next to `$('play').disabled = false`: the world is built, the doors open
$('tour').disabled = false;
if (q.has('tour')) { $('start').hidden = true; tour.start(+q.get('tour') || 0); }      // ?tour=2 opens on the third stop

// in the loop, in place of `if (started) player.update(dt);`
if (started && !tour.active) player.update(dt);
tour.update(dt);
const centre = tour.active ? tour.focus : player.pos;            // and write `centre` for `player.pos` in the two shadow lines that follow
```

And `index.html`: the button, and what a direct link shows while the world loads (without
it the start screen flashes over the scene). The script goes in `<head>` before the styles.

```html
<script>if (/[?&](auto|tour|fly)\b/.test(location.search)) document.documentElement.classList.add('direct')</script>
<style>
  html.direct #start { background: #10140f; }
  html.direct #start > :not(#title):not(#status) { display: none; }      /* title and progress only */
</style>
…
<button id="tour" disabled>Take the tour</button>                        <!-- in #start, under the Enter button; style it like #play -->
```

The fly-over is optional and adds this (plus `flyover.js` in `src/`):

```js
import { createFlyover } from './flyover.js';
const fly = createFlyover({ camera, dom: canvas, groundAt, radius: meta.width * 0.55, height: meta.width * 0.3, half: reach / 2,
  onStart: () => { player.body.visible = false; }, onStop: () => { player.body.visible = true; start(); } });
$('fly').addEventListener('click', () => { $('start').hidden = true; fly.start(); });          // <button id="fly" disabled> in #start
$('flystop').addEventListener('click', () => fly.stop());                                      // a button shown with `.fly-active #flystop`
if (q.has('fly')) { $('start').hidden = true; fly.start(); }                                   // with the ?tour line; add `fly` to `extra`
// in the loop: `!tour.active && !fly.active` before the player update, `fly.update(dt)` after `tour.update(dt)`,
// and `fly.active ? fly.focus` as the second choice for `centre`. `.fly-active #hud { display: none }` in the styles.
```

## 3. Options

### `createTour(options)`

| Option | Meaning | Default |
|---|---|---|
| `scene`, `camera` | required | |
| `renderer` | needed only for the exposure boost | none |
| `stops` | the list, see below | `[]` |
| `groundAt(x, z)` | ground height: keeps the camera above the relief, tests hills as obstacles, allows `at: [x, z]` | none |
| `occluders` | objects (with their children) that can hide a subject; pass buildings, vegetation and props and leave the ground to `groundAt` on a very large world | the whole scene |
| `occlusion` | `false`: no search, the camera sits at `prefer`. For comparisons | `true` |
| `closing` | `{ lines: [], credits: [], links: [{ label, href }], steps: [2, 5.5, 8], duration: 10, back, rise, pose(k, last) }`. `steps`: seconds at which lines, credits and buttons appear. `duration`: seconds of the closing move. `back`, `rise`: metres the camera pulls back and rises from the last picture (default: 2 × and 1.5 × the horizontal distance of the last shot, between 6 and 60 m and between 5 and 40 m). `pose`: your own move, `last` being the six numbers of the last picture | empty card with "Watch again" |
| `labels` | `{ next, prev, leave, replay, play, step(i, n) }`: translate here | English |
| `autoAdvance` | move on when a stop's duration is over | `true` |
| `tapToAdvance` | a click or tap anywhere means "next" | `true` |
| `exposure` | `false`: never touch `renderer.toneMappingExposure` | `true` |
| `reducedMotion` | force it on or off | the visitor's system setting |
| `onStart`, `onStop(i, stop)`, `onEnd`, `onLeave`, `onPlay` | callbacks. With `onPlay`, the closing card gets a second button (label `play`) | |
| `container` | where the interface is added | `document.body` |

A stop:

| Field | Meaning | Default |
|---|---|---|
| `at` | `[x, y, z]`, the point the camera looks at: the middle of the subject, not its foot. `[x, z]` with `groundAt` | required unless `pose` |
| `title`, `text`, `place` | caption title, caption sentence, the line in the top bar. No title and no text: an establishing shot, not counted in "2 / 5" | |
| `distance` | camera to subject, metres | 6 |
| `height` | camera above `at`, metres | 0.3 + 0.24 × distance |
| `radius` | size of the subject: rays start this far from `at`, so its own walls do not count | 0.12 |
| `ignore` | the subject's own object(s), never an obstacle | |
| `prefer` | the side you would like, radians: 0 puts the camera south of the subject (+z), π/2 east (+x) | none |
| `sweep` | slow orbit during the stop, radians; the camera also moves 12 % closer | 0.6 |
| `duration` | seconds | 8.5 with a caption, 5 without |
| `exposure` | multiplier applied while on this stop | 1 |
| `pose(k)` | your own move: returns `[px, py, pz, tx, ty, tz]` for k from 0 to 1. Replaces all the framing fields; not ray-cast | |

Returned object: `start(i)`, `next()`, `prev()`, `leave()`, `update(dt)`, `active`, `phase`
(`off`, `travel`, `stop`, `end`), `index`, `focus`, `stops`, `root`, `state()`, `check()`
(chooses every angle now and returns `[{ title, clear, angle, ms }]`), `dispose()`.

Keys while it runs: Space, Enter or → next; ← back; Escape leaves.

Any object with `userData.tourIgnore = true` is never an obstacle. Meshes that do not
write depth, back-side meshes (sky domes), sprites, lines and points are ignored already.

### `createFlyover(options)`

`camera`, `dom` (where drags are read), `groundAt`, `center: [x, z]`, `radius`, `height`,
`period` (seconds per turn, 80), `path: [[x, y, z], …]` (closed curve, y above the ground
when `groundAt` is given), `pathSpeed` (m/s, 25), `half` (half-side of the square that
free flight stays in), `floor` (2.2 m), `ceiling` (1400 m), `speed` (30),
`onStart`, `onStop`. Returns `start(mode)` with `'orbit'`, `'path'` or `'free'`, `stop()`,
`toggle()`, `update(dt)`, `active`, `mode`, `focus`, `state()`, `dispose()`.

Free flight copies the reference project: speed grows with the height above the ground
(`speed × (0.35 + height / 110)`, three times that with Shift), so the whole place is
crossed quickly from above and roofs are approached slowly; velocity is eased; the camera
never goes under `floor` or outside `half`.

## 4. Choosing stops and writing captions

**Stops**

- **Six to fifteen shots, about two minutes.** The reference tour had about fifteen shots,
  ten of them captioned, and ran about two minutes. People who "have no time to play" give
  it that long.
- **Open wide, without caption.** One establishing shot of the whole place, five to six
  seconds. Then, before each group of stops that share a location, another one: the viewer
  must know where they are before they look at a detail. In the reference tour: the square
  from above, then a detail; a yard from 13 m, then eight details in it; a church from
  26 m, then one detail.
- **Order by geography.** Stops that follow each other on the ground give short flights.
  An order that crosses the map back and forth is mostly flying.
- **Prefer subjects that survive a close-up.** The camera stops 1.25 m from a small object
  for eight seconds. The first review of the reference tour by its owner had five remarks,
  four of them on objects that "did not look like" what they were. A tour is a quality
  inspection of every model it visits: improve the model or frame it wider.
- **End in the open.** The last stop carries the closing card and a pull-back. Choose a
  subject with space behind the camera and something worth discovering as it rises.
- **The last picture shows what the last sentence says.** In the reference project the
  final shot was meant to show one object and showed the two things next to it; the owner
  said so in one line and the shot was redone. For every stop, read the caption, then look
  at the capture, and ask whether a stranger would point at the right thing.
- **Find places in the data, not by typed coordinates.** See `assets/stops.example.js`.
- **A viewpoint is a place to look from, not a thing to look at.** A normal stop puts the
  camera around `at` looking in: at a belvedere it shows the bench, or the trees around it
  (that is what the cold test of this skill got). Write a `pose` that stands above the
  spot and pans over what is seen from there, then check the capture, because a `pose` is
  not ray-cast: at 9 m up the trees still hid the village, at 26 m they did not.

  ```js
  // view, village: two points found in the data ({ x, y, z, name })
  const vy = world.heightAt(view.x, view.z) + 26;                   // above the crowns around the spot
  stops.push({ title: view.name, text: '…', duration: 10,
    pose: (k) => [view.x, vy, view.z, village.x + (k - 0.5) * 60, village.y, village.z] });      // a 60 m pan across the target
  ```
- **Fewer shots when that is the request.** "Three or four places" means three or four
  captioned stops plus the opening wide shot; the rules above still hold.

**Captions**

- A title of a few words, then one or two sentences. With the default 8.5 s, stay under
  about 25 words (rule of thumb, not measured on readers); for more, raise `duration`
  rather than letting the text leave before it is read.
- One fact and one thing to look at. The caption says what the picture cannot.
- For a real place, take facts from checked sources (the `sourced-content-pages` skill of
  this kit does that); do not let a nice sentence invent history.
- The text is data: keep all captions in one file that the owner can correct without
  reading code, and tell them which sentences you drafted. In the reference project the
  three sentences written by the agent were listed as drafts in the delivery message.
- Do not reuse the captions of another project, this one's example included: they are
  placeholders written to be replaced.
- `place` is the small line in the top bar (a street, a district): it answers "where is
  this" so the caption does not have to.

**The closing card**

Lines first, credits second, buttons last. In the reference project the credits were at
first a link on the last screen; the assessment was "many people will not click", and it
became a sequence shown while the camera rises: a thank-you and a sentence from the
author, then the author's name and role, and only then the buttons. Keep licences and data
sources on a separate credits page and link it from the card (`closing.links`). A tap
anywhere during the sequence shows the whole card at once.

## 5. Framing rules

Numbers from the reference tour, after correction. `tour.js` uses them as defaults.

| Shot | Distance | Camera height above the subject | Sweep | Duration | Exposure |
|---|---|---|---|---|---|
| Small object (20 to 60 cm) | 1.25 m; first try was 1.9 m, too far | 0.3 + 0.24 × distance | 0.6 rad | 8.5 s | × 1.55 under trees |
| Larger object (chairs, a table) | 1.4 to 2.3 m | same formula | 0.6 rad | 8.5 s | × 1.55 under trees |
| A yard, a group of objects | 13 m | 8 m | 0.5 rad | 5 s | × 1.25 |
| A building | 26 m (about three times its half-size) | 10 m | 0.4 rad | 5 s | 1 |
| The whole centre | 34 m and more | 24 m | 0.45 rad | 6.5 s | 1 |
| Last shot | 1.25 m, then pull back | | 0.7 rad | 10 s | × 1.15 |

- **The angle is searched, not typed.** Twenty angles around the subject. For each, three
  rays from the subject to where the camera will be at the start, the middle and the end
  of the sweep. Score = free part of the worst ray × 10 − 0.6 × distance in radians from
  `prefer`. A clear view always wins over the preferred side; among clear views, the
  nearest to the preferred side wins.
- **The angle is chosen late.** At the moment the camera leaves for the stop, not when the
  list is built: scenery may still be loading when the tour is created. `tour.js` spreads
  the work for the next stop over the frames of the current one, one ray per frame.
- **Flights.** Duration = distance ÷ 38, between 1.4 and 6.5 s, smooth start and end. Over
  18 m the camera also rises by 0.3 × distance (70 m at most) in an arc and stays 2.5 m
  above the relief: it goes over the roofs, not through them. The caption appears when the
  camera has landed.
- **Exposure.** Close-ups are often in the shade of the very trees and walls that make the
  place. The multiplier is eased in (about 0.6 s), eased back to 1 during long flights and
  restored on leaving. It needs a tone-mapped renderer.
- **The near plane** must be smaller than the smallest distance: a camera at 1.25 m with
  `near = 2` shows nothing.
- **`clear < 1` is a finding, not a setting.** The console says which stop has no free
  angle. Raise the camera, shorten the distance, or clear the scenery (next section).

## 6. Pitfalls met

| What was seen | Cause | What fixed it |
|---|---|---|
| Three subjects out of nine invisible behind plants | Vegetation is scattered procedurally and knows nothing of the stops | A clear zone around each stop at scatter time (the stop positions are given to the vegetation code, which plants nothing within 2.4 m), then the ray-cast choice of angle. Rays alone cannot find a free side when the subject is buried. It also made the objects easier to find when playing |
| Small objects lost in the frame | Default distance 1.9 m | 1.25 m, and a distance per subject |
| Close-ups too dark | Subjects in tree shade | Exposure × 1.55 on those stops |
| "The final shot was seen only half-way" in a report; a capture "taken in mid-flight" | Captures after a fixed sleep; pressing "next" once starts a flight | Wait for `data-phase="stop"` and for the caption's opacity. Press "next" twice to land at once |
| The sheet sent to the owner did not show the ending | The capture loop had a fixed number of "next" presses (20), fewer than needed once stops were added | Loop until `data-phase="end"`, never a count |
| Closing-card styles had no effect | The card's rules (`.gen p`) lost against an older rule that started with an id selector | Same selector weight everywhere under one root, and a test on `getComputedStyle`, not on the presence of a class |
| The last caption and the first line of the card on top of each other (seen while building this skill) | The caption fades out in 0.9 s while the card comes in | The caption disappears at once when the ending starts |
| A click during the ending | The whole screen means "next" during the tour; at the end the same tap must not restart, skip, or press a button that is not visible yet | During the ending a tap only shows the full card; blocks are `visibility: hidden` until their turn |
| Stops far from the player had no shadows (seen while building this skill) | The shadow map followed the player | Centre it on `tour.focus` |
| A test said the camera drifted 122 m under reduced motion (seen while building this skill) | The test read the camera before the next frame had applied the cut | Wait one frame before reading. The test was wrong, not the tour |
| Half a second of freeze at each stop (seen while building this skill) | three.js tests every triangle of every mesh against each ray; the ground alone was 440 000 triangles, 60 rays per stop | Big meshes are cut into runs of 256 triangles with a box each; relief is also tested through `groundAt` |
| The tour ended half a kilometre away, the whole place the size of a stamp (seen in the cold test of this skill) | The default closing move was twice the distance of the last shot, without limit, and the last stop looked at something 250 m away | The default move is now limited to 60 m back and 40 m up. Set `closing.back` and `closing.rise`, or `closing.pose`, when the last picture needs another move |
| The sheet showed the closing card but not where the tour ends (seen in the cold test of this skill) | The capture was taken when the card appeared; the camera goes on moving for ten seconds behind it | The root carries `data-settled="1"` when the move is over; the scenario captures the card, then the last frame |
| Power lines across a wide shot; a palm frond passing in front of the camera on another | Thin or moving things between the sampled rays | Not fixed in the reference project. See known gaps |
| The player's progress | A tour that "collects" what it shows would finish the game for the visitor | The tour reads positions and texts only, and a test asserts that the saved game is unchanged after a full tour |
| The tour as a fallback for weak phones | It loads the same world as the game: where the game crashes, the tour crashes | Say so. A recorded video of the tour is the fallback for those devices (not built in the reference project) |

## 7. Testing each stop by capture

The tour publishes its state so that no test depends on a duration:

- on the root element `.tour`: `data-phase` (`travel`, `stop`, `end`), `data-index`,
  `data-stage` (0 to 3 during the ending), `data-settled="1"` once the closing move is over;
- `tour.state()` and `tour.check()` if you expose the object (the automation contract of
  this kit puts it at `window.__game.tour`);
- two URL conventions to wire in your page: `?tour=N` opens on stop N, `?hold` disables
  auto-advance so the stop stays while you look.

**With the `headless-game-qa` skill** (what was run here):

```bash
# every promise of the tour, on desktop then phone, and one capture per stop in captures/
node <headless-game-qa>/scripts/scenarios.mjs tour.scenario.mjs 'http://localhost:5173/'

# one stop again after a change
node <headless-game-qa>/scripts/shot.mjs 'http://localhost:5173/?tour=3&hold' captures/stop-3.jpg --game \
  --wait 'document.querySelector(".tour").dataset.phase==="stop" && getComputedStyle(document.querySelector(".tour-caption")).opacity > 0.98'

# the ending again: open on the last stop without ?hold and let it play
node <headless-game-qa>/scripts/shot.mjs 'http://localhost:5173/?tour=4' captures/ending.jpg --game \
  --wait 'document.querySelector(".tour").dataset.settled==="1"'

# the review surface: one sheet
python3 <headless-game-qa>/scripts/sheet.py captures/desktop-tour-*.jpg --cols 4 -o captures/tour-sheet.jpg
```

The scenario writes `<profile>-tour-00.jpg` and so on, one per stop, then
`tour-end-1-card.jpg` (the whole card) and `tour-end-2-last-frame.jpg` (where the camera
ends). Both runners take `--port` and `--captures`; see their `--help`.

`shot.mjs` warns that "the centre of the screen is div.tour, not the canvas": expected,
the tour's layer covers the screen to catch taps. To judge a model without the text, add
`--hide '.tour'`.

Copy `assets/tour.scenario.mjs` next to your game and edit its first lines. Its cases:
the link opens on the first stop; every stop has a clear line of sight (`tour.check()`);
"next" during a flight lands and does not skip; "back"; each stop reached with its caption
at full opacity, one capture each; captions and buttons fit the screen and do not overlap;
the closing card hides its buttons at first; a tap during the ending shows the whole card
and changes nothing else (computed style); replay; leaving gives the page back; left
alone, the tour advances; Escape; reduced motion gives cuts; the fly-over moves and stays
above the ground; free flight.

Add your own case for what the tour must not change, for instance:

```js
await check('a full tour leaves the saved game untouched', async () => {
  const before = await T.eval(() => localStorage.getItem('my-game.save'));
  /* … run the tour to the end, leave … */
  return [before === await T.eval(() => localStorage.getItem('my-game.save'))];
});
```

**Without it**: any browser tool can do the same. Load `?tour=N&hold`, wait until
`document.querySelector('.tour').dataset.phase === 'stop'`, wait one more second for the
caption, take the screenshot. Do that for each N, then for the ending: load `?tour=N`
with the last N and no `hold`, and wait for `dataset.settled === '1'`.

**Then look.** For each capture: is the subject the thing the caption names, is it whole,
is anything in front of it, is it lit, can the text be read over this background. The
checks catch a blocked line and a hidden card; they do not catch a subject that is ugly,
cut by the frame, or beside a tree trunk that takes half the picture.

## 8. Known gaps

- **Run on one scene only as shipped.** The generic modules were run on the starter with a
  synthetic village (58 buildings, 260 trees). They were not run on the reference project
  or on any large world. The reference project's own tour, from which the numbers come,
  ran on a full village.
- **Not run on a real phone.** Layout and taps were checked in an emulated phone profile in
  desktop Chrome. Memory, GPU and browser engine were those of the desktop.
- **A ray is a line; a picture is a cone.** Three lines are tested per angle. An obstacle
  beside the line (a trunk next to the subject, a crown above the camera, a wire, a frond)
  is not seen by the test and can still spoil the frame. In the proof run the "clear"
  angle of the stop in the wood has a trunk right next to the subject. Only looking at the
  capture finds this.
- **Flights are not tested for obstacles.** The arc over 18 m clears roofs in a village; a
  short flight between two close stops can pass through a wall or a tree, and a tall
  building or a cliff can be higher than the arc.
- **The closing move is tested only at its end point.** It is shortened until the subject
  is visible from the final position; what the camera crosses on the way is not tested. A
  hand-written `closing.pose` is what the reference project used.
- **Custom `pose` stops are not ray-cast.** And `tour.focus` is what the camera looks at:
  on a `pose` that looks far away (a viewpoint), anything centred on it, such as a shadow
  map, covers the distant target and not the foreground under the camera.
- **Alpha-cut foliage counts as solid.** A ray hits the leaf card even where the texture
  is transparent, so the test is conservative among trees drawn as cards.
- **Big meshes are assumed static.** The triangle runs are boxed once per geometry; a big
  mesh whose vertices are rewritten later is tested against old boxes. Instanced meshes go
  through three.js's own path (one bounding-sphere test per instance): not measured beyond
  260 instances.
- **Caption length rule is a rule of thumb.** No reader was timed.
- **Free flight has no touch controls.** On a touch screen only orbit and path are usable;
  the starter integration hides the free-flight button there.
- **Input accumulated during a mode.** If your player reads mouse drags on the canvas,
  drags made during free flight may be applied to the player's camera when the game
  resumes. The reference project zeroed its input object every frame of a mode; the
  starter integration does not.
- **No video export.** For people whose device cannot load the scene, a recording of the
  tour is the fallback; it was proposed in the reference project and not built.
- **Windows and Linux**: nothing here is platform-specific, but only macOS was run.
- **Sound.** The reference tour had ambient sound from the game; nothing here handles
  narration or music.

## 9. Field notes

When you learn something while using this skill (a framing that failed, a browser that
behaves differently, a caption length that readers did not finish, a better default),
append it here with the date and the context. One line is enough. This file is meant to
grow with use.

- 2026-12-30. First build of the generic modules. On the starter, plain ray casting cost
  0.8 to 1.3 s per stop because of the ground mesh; chunked ray casting brought it to
  7 to 37 ms.
- 2026-12-30. Cold test by a second agent on the starter. A stop on a viewpoint needs a
  `pose` (see section 4). The scenario's fly-over cases fail on a page without fly-over
  until `FLY` is set to `''`.
