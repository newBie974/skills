---
name: headless-game-qa
description: >
  Lets an agent see and test a WebGL or web game when no human is watching:
  screenshots through the system Chrome over the DevTools protocol (no Playwright,
  no Puppeteer, no npm install), phone emulation, captioned contact sheets, and
  scenario tests that drive the game with keys, touches and debug hooks, one line
  per case. Also teaches what a capture proves and what it does not, so nothing is
  reported as done that was not seen. Use this skill whenever you must look at a
  three.js, canvas or WebGL page you cannot see, show it on desktop and phone side
  by side, check that a change did not break the game, write automated checks for
  a browser game, or before you write "it works on mobile". Triggers on "screenshot
  the game", "test the game", "does it work on phones", "contact sheet", "fais un
  screen", "teste le jeu", "ça marche sur mobile ?", "/headless-game-qa".
---

# Headless Game QA 🔍

You look at a web game and test it while nobody watches the screen: captures through the
browser already on the machine, a phone-sized profile, contact sheets, and scenarios that
play the game with keys, touches and debug hooks. The method is one idea: **a sentence in
your report is worth the evidence under it. Say what was seen, on what, and what was not.**

## Why this exists

The reference project (Hell-Bourg, a Creole village in Réunion island, three.js) paid for
each of these:

- **The emulated phone passed; the real phone crashed.** Headless Chrome with a phone
  profile showed no error and a moderate memory peak, and the report said it should pass
  on a recent phone. Twenty minutes later the human answered that the game still died at
  launch on theirs. The scenario suite then went green on "desktop and phone" with that
  question still open. Emulation changes the screen, the touch events and the user agent.
  Memory limits, GPU and browser engine remain those of the desktop.
- **Captures of the wrong thing.** The first phone capture showed the welcome panel, not
  the game behind it. An "end screen" was captured by a script that had stopped before the
  end. A final shot was taken in mid-flight.
- **Tools that hurt the machine and the human.** Several agents each kept a tab on the 3D
  scene: GPU process at 87 %, 30 of 32 GB of swap used, the human asking what could be
  killed. Sixty-six throwaway browser profiles added up to 8 GB. Tests run in the human's
  own browser left their saved game with every place already discovered.

## The loop

`scripts/` is next to this file. Run the commands from the project with the path to this
skill in front (`node <skill>/scripts/shot.mjs …`), so that `captures/` lands in the
project. They need Node 22+ and a Chrome-family browser already installed: no npm install,
no download. If your harness has a browser tool, use it for a quick look; use these scripts
for anything you report, because they leave files the human can open, start from an empty
profile, and close the browser. Quote every URL: `?` and `&` mean something to the shell.

**0. Check the machine.** `node scripts/cdp.mjs --check` names the browser and says whether
WebGL is hardware or software. `node scripts/scenarios.mjs scripts/example.scenario.mjs`
plays the bundled demo (23 cases, no server needed): green means the tooling works here.

**1. See.**

```bash
node scripts/shot.mjs 'http://localhost:5173/?auto' captures/desktop.jpg --game
node scripts/shot.mjs 'http://localhost:5173/?auto' captures/phone.jpg --game --phone
```

`--game` waits for the game's own ready flag (see below). A page without hooks gets steps
instead, here through its start screen:
`… captures/desktop.jpg --click '#play' --wait 'document.querySelector("#start").hidden'`.
Read what the tool prints before you describe anything: `front=canvas#c` means the game is
in front at the centre of the screen, `front=div#start` means you captured a menu, `sd`
under 3 is a blank picture, and `WARN` lines say the capture may not show what you think.
Then open the image yourself: the numbers catch blank and covered, not ugly or wrong. All
steps (`--key`, `--hide`…) and many views from one page load (`--views`) are in `--help`.

**2. Compare.** One picture the human can judge at a glance:

```bash
python3 scripts/sheet.py captures/desktop.jpg captures/phone.jpg \
  --captions "desktop 1280×720|phone 390×844, emulated" -o captures/sheet.jpg
```

**3. Test.** Copy `scripts/example.scenario.mjs` into the project and edit it. `T` is the
page (`node scripts/cdp.mjs --help` lists what it can do); a case is a name and a function
returning `[passed, 'what was measured']`:

```js
await check('W moves the player', async () => {
  const at = () => T.eval(() => [__game.player.x, __game.player.z]);    // runs in the page
  const a = await at(); await T.key('KeyW', 1); const b = await at();
  const metres = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [metres > 2, metres.toFixed(1) + ' m'];
});
```

`node scripts/scenarios.mjs tests/game.scenario.mjs 'http://localhost:5173/'` runs it on
desktop then phone, prints `OK` or `FAIL` per case, adds "no page errors", and exits 1 on
any failure. `T.press('#play')` is a finger tap on the phone profile and a click on desktop;
`T.view` gives the viewport size. On a page without hooks, cases read the screen instead:
`T.front()`, `T.pixels()`, `T.pixelDiff()`; print the difference once, idle and after the
action, before choosing a threshold, and assert `T.front()` first, because pixels are those
of whatever is in front. The same file runs against the live URL after a deploy.

**4. Report** in three lists: verified (with the capture or the scenario line), not
verified (and why), needs the human. REFERENCE.md section 5 has the table of what each
kind of claim requires.

## What the game should offer

Tools work on any page, by waiting on the DOM and reading pixels. They work much better
when the game offers the automation contract: `window.__game.ready` true once a frame is
drawn, `player.place(x, z, heading)`, and the URL parameters `?auto` (no start screen),
`?at=x,z,heading`, `?low` / `?high`. For three.js, copy `assets/automation-hooks.js` and
call `installAutomation({ scene, camera, renderer, player, start })` once: it also gives a
free camera and frame counters. Without `ready`, "loaded" is a guess, and that guess is how
loading bars get captured. Start without hooks on a page that is not yours to edit, or for
a few checks on a small demo; add them once a check needs what the screen does not show
(a position, a score, "is it loaded").

## Rules, and why

- **Wait for a state, not for a duration.** A load measured at 6 s took 40 to 70 s when the
  machine was busy. `--game`, `--wait 'JS'`, `T.waitFor(...)`.
- **Go through the front door at least once.** `?auto` is for captures. A visitor meets the
  start screen and presses its button: the phone crash of the reference project happened
  at exactly that moment.
- **A check must be able to fail, and you must have seen it fail.** Measure an effect
  against a threshold and print the value, then break what it tests once (a copy with the
  line commented out) and read the `FAIL`. In a trial of this skill, a "the cube is drawn"
  pixel check stayed green on a page whose script had crashed: it was reading the title of
  the start screen. "No console error" proves that nothing threw, not that anything works.
- **A red case may be the test's fault.** On the first full run of the reference project,
  three cases failed: two wrong checks and one real bug, touch buttons overlapping on the
  phone profile, which a capture had only half shown. Read the detail before touching the
  game, and prefer geometry (overlap, minimum size) to eyeballing on small screens.
- **One browser at a time, small, closed.** The scripts do it, except after a `kill -9`:
  `node scripts/cdp.mjs --leftovers`.
- **Frame rates count only under hardware rendering, and only for this machine.** The
  tools say which. Without a GPU, `--software` still gives valid pictures.
- **Never write "works on phones" from an emulated run.** Write "layout and touch events
  verified in an emulated phone profile; not run on a device", and ask for the device test.
- **Say what a test cannot judge**: sound, feel, whether it is fun, whether it looks good.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which viewport stands for "a phone", which views go on the sheet, what counts as ready, the thresholds in checks, adding debug hooks to a hobby game). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (declaring "works on phones" without a real device, shipping debug hooks in a game with scores or money, running scenarios that write to a live site with real users, installing a browser). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Phone profile that stands for "a phone" in captures and checks | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** the captioned contact sheet (`captures/sheet.jpg`, desktop and phone
side by side), with the last line of the scenario run as its `--title`. Captures live in
`captures/`, which belongs in `.gitignore`.

## Going further

`REFERENCE.md`: the full contract and how tools degrade without it, recipes (views, zoom,
pages without hooks, seeing a check fail, live site, memory, several agents), pitfalls,
reporting rules, known gaps. Verified on macOS with Chrome; the Linux and Windows code
paths were not run. Append what you learn to its field notes.
