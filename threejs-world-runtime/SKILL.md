---
name: threejs-world-runtime
description: >
  Turns a world data folder (relief, building footprints, roads, imagery of a real
  place) into a world you can walk through in the browser with three.js. Ships a
  starter that runs today (terrain, far relief, buildings with roofs, roads, water,
  instanced trees, collisions, third-person player, start screen, phone tier,
  automation hooks), a generator of sample worlds that needs no network, and the
  patterns that took a real project from grey boxes to a believable village, in the
  order they pay. Use this skill whenever someone wants to walk around a real place
  in 3D on the web, build a three.js village, town, open world or terrain from map
  data, show heightmaps, OSM buildings or orthophotos in WebGL, or improve the
  realism or the frame rate of such a scene. Triggers on "three.js world",
  "walkable 3D map", "3D village", "terrain from heightmap", "open world in the
  browser", "monde 3D", "se balader dans le village en 3D", "jeu three.js",
  "/threejs-world-runtime".
---

# Three.js World Runtime 🏘️

You turn a world data folder into a place someone can walk through in a browser, with
three.js. The method is one idea: **put the whole place on screen at true scale on the
first day, crude, then make it believable one subsystem at a time, each step judged on
captures from the same viewpoints.**

## Why this exists

The reference project (Hell-Bourg, a Creole village in Réunion island) went from grey boxes
to a village people recognise. What it cost on the way is what this skill saves:

- **Faults that reading the code never found.** Roads "looked weird" until someone saw
  that their faces pointed at the ground: invisible from above, and first diagnosed as
  something else. The mountains looked snowed in: it was fog, too dense and too pale. Both
  were found by looking, from the street and from above.
- **What runs on a toy breaks on a real place.** The starter shipped here was correct on
  its synthetic village. On its first two real places (Gordes in France, Hallstatt in
  Austria) the ground swallowed about half the length of the roads, and a lake stopped
  dead at the edge of the playable square. Real ground is rougher than any sample.
- **Work done in the wrong order.** Walls looked dark and dull in the shade: the fault was
  the balance between sun and sky, found on the second attempt. A realism pass took the
  frame rate from 60 to 37 before anyone had set a budget.

## What is in the box

| | |
|---|---|
| `assets/starter/` | A Vite + three.js project, about 730 lines in nine commented modules: ground, far relief, buildings, roads, water, walls, trees, collisions, a third-person walker, start screen, credits, a low tier for phones, and the automation contract (`?auto`, `?at=x,z,heading`, `window.__game`). |
| `scripts/sample_world.py` | Writes a synthetic village in the world format, with no network: for the first run and for tests. |
| `scripts/views.py` | Reads a world folder and writes the fixed viewpoints (street, square, buildings, overhead, far relief) with altitudes that fit that place. |
| `WORLD-FORMAT.md` | The data contract the starter reads, the same file as in the `real-place-world-data` skill. |
| `assets/walk.scenario.mjs` | What the starter promises, as checks a machine can run. |
| `REFERENCE.md` | The starter file by file, then each subsystem from starter to believable, asset licences, frame-rate budgets, known gaps. |

## The loop

**1. Copy the starter and give it a world.**

```bash
cp -R <this skill>/assets/starter my-game && cd my-game && mkdir -p public
cp -R <world folder> public/world                                 # the folder that holds meta.json; or, with none:
python3 <this skill>/scripts/sample_world.py --out public/world   # a village that exists nowhere (numpy, Pillow)
npm install && npm run dev                                        # Node 22 or later; serves http://localhost:5173/
```

A world folder for a real place comes from the `real-place-world-data` skill, or from
anything that writes `WORLD-FORMAT.md`. Several places on one server: put them at
`public/worlds/<name>/` and open `/?world=worlds/<name>/`. Another port:
`npm run dev -- --port 5180 --strictPort`. `npm install` fetches two packages, three.js and
Vite, and is the only step that needs the network (with none, see the first Field note of `REFERENCE.md`).
Run on a real place early, and on one without imagery. (macOS and Linux as written; on
Windows copy the folders by hand. Not tested there.)

**2. Look before you say anything.** Fix a handful of viewpoints on the first day and keep
them for the whole project: the start street, a place people know, an overhead view, the
far relief. `?auto&at=x,z,heading` puts the player there; `__game.view(px, py, pz, tx, ty,
tz)` gives a free camera. y is an altitude above sea level, not above the ground: a camera
that is right for one place is inside the mountain of the next. So let the data choose the
first set, then replace `square` by a place people know:

```bash
python3 <this skill>/scripts/views.py public/world -o views.json
```

```json
[{"name": "street"},
 {"name": "square", "at": [32.6, 91.5, -0.25]},
 {"name": "overhead", "view": [0, 915.3, 220.0, 0, 515.3, 0]}]
```

Use the browser tool you have. If you have none, the `headless-game-qa` skill of this kit
drives the system browser and takes every view of that list from one page load
(`shot.mjs '<url>?auto' --views views.json --game`), and its `sheet.py` puts them on one sheet.

Whatever the tool, wait for `window.__game.ready`: a capture taken earlier shows the start
screen. With no way to see a browser at all, say so and hand the URL to the human. Do not
describe a picture you have not seen.

**3. Grow one subsystem at a time**, in the order that paid: light and colour, the ground
near the feet, roads, buildings, walls and street furniture, vegetation, far relief and
air, player and collisions, HUD and minimap, audio, loading and phones. For each one: read
its section of `REFERENCE.md` and the file of the reference project it names, write your
own version, capture the same views, read `__game.stats()` (one browser, nothing else on
the GPU; a headless browser caps at 60, so read draw calls and triangles for the margin),
record what you assumed. Before styling anything, write what the real place looks like in
`docs/visual-reference.md`: a default from the data is a placeholder.

**4. Keep the promises checkable.** `assets/walk.scenario.mjs` checks the start screen,
walking, a wall that stops you, the edge of the world, the deep link, the phone profile and
a missing world. Run it after each change if you have a scenario runner (it is written for
the one of `headless-game-qa`: `scenarios.mjs walk.scenario.mjs '<url>'`), and add a case
for each thing you build. Break the thing once and watch its case fail: a check that never
failed proves nothing. Asked to prove that one can walk, show the numbers, not only a
picture: `player.x` and `.z` before and after a key held for a few seconds ("W walks
forward: 4.3 m in 1 s"), next to the two captures.

## Rules, and why

- **Keep the automation contract alive.** `window.__game.ready`, `?auto`, `?at` and
  `player.place` are how every capture and test reaches the game. A refactor that drops
  them blinds you and every other tool.
- **The frame of the data is the frame of the scene.** x east, z south, y up, metres, no
  offset. A coordinate read in the data, typed in a URL or printed by a test is then the
  same number. Heading 0 faces south; it is written next to the code.
- **`world.heightAt` is the only ground.** Player, camera, roads, trees and wall feet all
  ask it. Reshape the ground there and everything follows; reshape only the mesh and feet
  sink into the road, which is what happened.
- **Every face is told where to look, and faces are merged by material.** `Mesher` fixes
  the winding from a direction you give, so a face cannot end up invisible; one geometry
  per material keeps a whole town in two dozen draw calls, which is what phones need.
- **Solid is not the same as visible.** A collider is added on purpose, next to the mesh.
  Each new kind of object needs its own, and a test that walks into it.
- **Air is never white.** Fog takes the colour of the sky and a very long range. Pale,
  dense fog reads as snow on every ridge.
- **A guess is labelled a guess.** Heights with `hsrc: "default"`, scattered trees, a
  sample world: say so in what you show. The human will compare with the place they know.
- **Credits stay on screen.** `meta.sources` carries attribution lines that the data
  licences require; the starter shows them at the start and in the HUD.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (the time of day and the mood of
  the light, wall and roof colours where the data has none, where the player starts, what
  the low tier drops). Take the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (putting the game online, adding a texture, model or sound whose licence you have not
  read, hiding or shortening the data credits, showing a private home in recognisable
  detail). Never without an explicit yes. Park that branch and finish everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Time of day and mood of the light | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** `captures/sheet.jpg`, one contact sheet of the fixed views (street,
a place people know, overhead, far relief), with the frame rate and the draw calls in its
title, and next to it the URL where the human can walk. Someone who knows the place judges
it in ten seconds; nobody can judge a diff of `buildings.js`. Captures go to `captures/`,
which is git-ignored.

## Going further

`REFERENCE.md` has the starter file by file, the conventions, each subsystem with the file
of the reference project to read (<https://github.com/newBie974/hell-bourg>: code under
MIT, texts and assets not), asset licences, how to measure, and the known gaps.
`WORLD-FORMAT.md` has every file and field of a world folder.

Limits to know before you promise anything: no real phone was tested, `npm install` was not
run here (versions linked from an existing install), and the believable version described
in `REFERENCE.md` is read from the reference project, not rebuilt on the starter. When you
learn something the hard way, append it to the Field notes at the end of `REFERENCE.md`.
