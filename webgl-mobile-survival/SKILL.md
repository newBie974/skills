---
name: webgl-mobile-survival
description: >
  Makes a three.js or WebGL game load and stay alive on phones: estimates the GPU
  memory of the textures from the asset folder, generates a reduced asset set by
  script, picks a quality tier at start (touch, ?low, ?high), caps the pixel ratio,
  drops post-processing on the low tier, handles WebGL context loss, adds thumb
  controls, stops rendering behind a start screen that covers the view, and leaves
  a breadcrumb you can read after the browser killed the page. Honest about its
  limits: emulation never proves memory. Use this skill whenever a web game crashes
  or reloads by itself on a phone, before telling anyone a WebGL page works on
  mobile, when adding touch controls or a low quality mode, or when a start
  screen stutters on a phone. Triggers on "crashes on iPhone",
  "works on desktop but not on mobile", "a problem repeatedly occurred", "mobile
  support", "low quality mode", "touch controls", "ça plante sur mobile",
  "version téléphone", "/webgl-mobile-survival".
---

# WebGL Mobile Survival 📱

You make a 3D web game survive on a phone, and you say plainly how far that is proven.
The method is one idea: **a phone does not report an error, it closes the page. So count
the memory before it is spent, decide the quality tier before anything heavy exists, and
leave a trace that outlives the page.**

## Why this exists

In the reference project (Hell-Bourg, a Creole village in Réunion island, three.js) a
"mobile mode" was written, tested with emulated fingers on a desktop, and reported as
done. On a real phone the page loaded, reloaded by itself, and the browser gave up.

- The files were small and the textures were not: about 1 GB once decoded. Nobody had
  added it up, and one script does.
- A first round of fixes divided the JavaScript heap by three in an emulated phone. The
  phone then reached the start screen and died on Play. The heap was the wrong meter: at
  process level, in desktop Safari, the page held over 2 GB and the GPU process peaked at
  3.7 GB, and that peak came from one of the fixes.
- Nothing told us where the phone stopped. No error, no console, no event.

After the second round nobody confirmed that the game runs on that phone. This skill is
what lowered measured numbers, plus the instruments that were missing. It is not a
recipe with a guaranteed end, and `REFERENCE.md` section 1 separates the two.

## The pass

`scripts/` and `assets/` are next to this file. Python 3 with Pillow, Node 22+ for the one
`.mjs` script; the three `.js` files in `assets/` have no dependency: copy them into the game.

**1. Count.**

```bash
python3 scripts/texture_budget.py public/assets --budget 256
```

Width × height × 4 bytes × 4/3 per image, images inside `.glb` included. Read the worst
offenders and the table of uniform caps. The budget is your assumption (no browser
publishes one): write it in `DECISIONS.md`.

**2. Reduce ahead of time.**

```bash
python3 scripts/make_low.py public/assets public/assets-low --budget 256 --dry-run
python3 scripts/make_low.py public/assets public/assets-low --max 512 \
  --rule '*normal*=256' --rule '*atlas*=1024' --exclude 'data/*'
```

The first line writes nothing: it prints the largest uniform cap that fits and what one
step larger would cost. The second is the real run. Start from that cap, give one step more
to what is seen up close or packs many images (atlases), one step less to normal and
roughness maps, and `--exclude` every image that code reads by pixel. Same paths, smaller
images, geometry untouched. Then run step 1 on the new folder.

**3. Decide the tier first** with `assets/quality.js`, before the renderer and the loaders:
`pickTier()` gives `tier.low`, `tier.pixelRatio`, `tier.assets`, `tier.breathe()`. Low tier:
reduced folder, capped ratio, no post-processing, small shadow map, fewer optional things.

**4. Leave a trace** with `assets/diag.js`: `diag.step('terrain')` at each loading step, and
`diag.mount(startScreen)` before loading, so that a visit after a kill shows where the
last one stopped. `?diag` shows live numbers on the device.

**5. Make it playable by thumb** with `assets/touch.js`, and stop drawing behind a start
screen that covers the view (`startScreenGate` in `quality.js`).

**6. Test what each test can prove**, then hand the device test to the human.

```bash
node scripts/tier_check.mjs http://localhost:5173/ --phone --expect low   # tier, asset folder, canvas, errors
node scripts/tier_check.mjs http://localhost:5173/ --phone --kill-at 3    # simulated kill, then the next visit
```

Your own browser tool does the same job if you have one. `scripts/proc_peak.py` compares
the process peak of the two tiers on the desktop.

Wiring code, the full checklist in order of payoff, and recipes are in `REFERENCE.md`
sections 2 and 5.

## Rules, and why

- **Reduce files, not images in the browser.** Shrinking at load still decodes each image
  at full size first, and on iOS the canvases used for it count against a separate cap.
  It was the first fix tried and the phone still died.
- **Only shrink what is addressed from 0 to 1.** Textures yes. Masks, heightmaps and lookup
  tables that code reads by pixel index break silently: `--exclude` them and reduce them in
  code where the size is known.
- **Watch the peak, at process level.** Load order and one-frame uploads decide the peak;
  the settled value hides it, and the JavaScript heap does not contain images, buffers or
  GPU memory. `scripts/proc_peak.py` on a desktop browser compares two versions. A memory
  optimisation that was not measured this way is a guess: one of ours cost 3.7 GB.
- **One decision, read everywhere.** A tier chosen late (after the first loader ran) or in
  several places leaves a full-size texture somewhere. `?low` and `?high` force it, so that
  both tiers can be tested on a desktop.
- **Context loss handling is worth having and is not the fix.** It covers a GPU reset or a
  long stay in the background. A memory kill fires no event at all. And if you freed CPU
  copies of geometry to save memory, a restored context cannot be refilled: tell
  `watchContext` with `canRestore: false`.
- **Show the previous trace before loading.** A page that dies while loading never reaches
  the code placed after the load.
- **Emulation proves layout and input, never memory.** An emulated phone has the desktop's
  engine, memory and GPU. Report it in those words.
- **Check limits on the web, with the date.** There is no documented memory limit for a
  page on iOS; numbers quoted from memory are folklore. `REFERENCE.md` section 3 has what
  the sources said on the day it was written.
- **Keep a door that needs no 3D.** Some devices will not hold the scene. A video or a few
  pictures of the same content costs an hour and never crashes.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (the texture budget in MB, the caps per kind of texture, the pixel ratio of each tier, what the low tier drops, which devices get the low tier). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (writing or announcing "works on phones" without a device test, deploying the low tier to the live site, asking visitors for their device details, deleting the full-quality assets). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Texture budget of the low tier | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** one URL to open on their own phone, and what comes back from it. Ask
for exactly this: open the link, press Play, walk for two minutes; if the page closes,
open it again and send the "previous visit was cut short" panel (it has a Copy button) with
the phone model. On the same Wi-Fi, `scripts/diag_receiver.py --lan` lets you read the
trace yourself. "Device test" stays a `needs-human` line until that answer exists, and the
report says so.

## Going further

`REFERENCE.md`: what is established and what is not, the checklist in order, platform
limits with sources and dates, every tool, recipes (wiring, context loss, portrait start
screen, touch layout, finding what holds memory by subtraction), what each test proves,
known gaps. Append device results to its field notes: they are what this skill lacks most.
