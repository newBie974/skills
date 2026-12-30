# Realism loop — reference

Everything `SKILL.md` points to. Sections stand alone: read the one you need.

## Contents

1. [What was verified, and how](#1-what-was-verified-and-how)
2. [Before the first round](#2-before-the-first-round): the expectation talk, the written reference, viewpoints, budgets, serving
3. [Role prompts](#3-role-prompts): critic, owner, verifier, in full
4. [The loop, step by step, for one agent](#4-the-loop-step-by-step-for-one-agent)
5. [What kills realism first](#5-what-kills-realism-first): defect taxonomy and ranking
6. [Technique checklist, with what each costs](#6-technique-checklist-with-what-each-costs)
7. [File ownership and requests between owners](#7-file-ownership-and-requests-between-owners)
8. [Load guard](#8-load-guard)
9. [Stop conditions](#9-stop-conditions)
10. [Report schema](#10-report-schema)
11. [Scripts and the automation contract](#11-scripts-and-the-automation-contract)
12. [Known gaps](#12-known-gaps)
13. [Field notes](#13-field-notes)

Paths below are relative to the project being improved, except `scripts/` and `assets/`, which
are this skill's folder (written `SKILL` in commands: replace it with where the skill lives).

---

## 1. What was verified, and how

Run on one machine: macOS 26 on Apple Silicon (16 GB), Node 24, Python 3.11 with Pillow 12,
system Chrome in headless mode, three.js 0.188.

**One full round, sequentially, on a scene written for the purpose.** A street of ten houses, ten
trees, three lamps and a bench, first written the naive way (flat saturated colours, no shadows,
spheres on cylinders), with an invented written reference, five frozen viewpoints (three flagged
`must`), four owners (`light` first, `ground`, `buildings`, `props`), the bar "from the three must
views the street no longer reads as a toy board; procedural only, not photo-real", and a budget of
2 rounds, 150 000 triangles, 400 draw calls, 45 frames per second. One agent played the three
roles in the order of section 4.

| step | observed |
|---|---|
| round 0, contact sheet | one viewpoint was filled by a bench instead of its subject; moved and re-shot before any critique |
| critique, two lenses, five sheets | 24 defects, 11 at first-glance level; one entry named two things with two owners and was routed to one of them |
| fix, four owners in turn, light first | 6 requests between owners, all recorded and closed; three owners out of four reworked their first version after looking at it (ground read as brown heath from above, wall grain read as static at 4 m, tree crowns came out near-black and faceted) |
| verify, before/after pairs | 18 seen fixed, 6 partly, 2 new defects found by the verifier; heaviest view 2 800 → 57 396 triangles, 84 → 280 draw calls (360 until the tree crowns were merged), pure black 5 % → 0.2 % of the frame, 0 page errors |
| stop rules | exit 0, continue: one first-glance defect still open (nothing between and behind the houses). The trial ended there: one round was the goal, round 2 was not run |

The rules marked "from the trial" below come from that table.

**A second round, by an agent that had only this folder.** Eight flat-lit boxes, eight
ball-on-a-stick trees and a cylinder on a green plane; five views, four owners, a bar proposed but
not confirmed (no human was there: `needs-human`). 20 defects from five sheets; one viewpoint was
blocked by a tree and one was too far, both fixed on the round-0 sheet; 3 requests, all from the
light owner (shadow flags live in the other owners' files); verdicts 16 fixed and 4 partly, 4 new
defects from the verifier (one first-glance: balloon tree crowns); heaviest view 1 746 → 34 420
triangles, 26 → 20 draw calls; `stop` said continue. What that run changed here: the order of
step 0 to 2 in section 4, the merge rule, the `severity` of a "partly", the footer of the pair
sheet.

**Each script, each exit code.**

- `loadguard.mjs`: `check` (ok at 65 to 76 % of memory free), `lock`, `status`, `unlock`, unlock
  under another name (exit 5, lock untouched), wait time-out (exit 4), a lease that ends by
  itself, bad usage (exit 2).
- `shots.mjs`: the four ways of placing a camera (direct render, the game's `view` hook, the
  player's own camera, a URL), `near`, `eval`, `--hide`, `--fps`, and a page with no automation
  contract (URL views work, a free camera fails with a clear message, exit 1), and a lock held
  by someone else (waits, then exit 4 without starting a browser). After every run, no browser
  process with the script's throwaway profile was left (checked with `pgrep`).
- `pairs.py`: contact sheet, pair sheet, `--only`, over-budget frames marked and exit 1, and two
  folders of plain images with no manifest (paired by file name, "no numbers").
- `ledger.py`: every command, and all five results of `stop` (0, 10, 11, 12, 13) on synthetic
  data; refusals checked: a file claimed by two owners, an unknown category, `fixed` with no
  capture named, a verdict severity outside 1 to 3, a request to a name that is not an owner key, `add` before the round is closed.
- `realism-loop.workflow.js`: **not run by a workflow runner** (none was available). Its control
  flow was run in Node against a fake `agent()` by `scripts/workflow-selftest.mjs`: 26 checks
  (light first and alone, concurrency cap, merge of duplicate defects and no merge inside one
  critic's list, routing, second turn for late requests, the five stop outcomes, bad arguments). See Known gaps.

What comes from the reference project rather than from these runs is said so where it appears:
"in Hell-Bourg" means the loop that was run on
[Hell-Bourg, a Creole village in Réunion island](https://github.com/newBie974/hell-bourg):
six owners and two critics, two rounds of critique, 22 agent runs in about 3 h 20.

---

## 2. Before the first round

### 2.1 The expectation talk

Have it before any capture is taken. A loop with no agreed bar has no stop condition, and "make it
realistic" is heard by the human as "like the best game I know".

In Hell-Bourg the request was the realism of a current big-budget open-world game, then "keep
looping until we get there". The honest answer, which you can adapt:

- Those games are native engines, years of work by hundreds of artists, scanned assets, baked or
  ray-traced light, gigabytes of streamed textures. A browser tab has one scripting thread, a
  download the player waits for, and a memory ceiling that phones enforce by killing the tab.
- **What is honest to promise in a browser**: the level of the best browser demos. The right
  light for the hour and the place; ground that is not one colour; things at their real size,
  standing on the ground with a shadow under them; vegetation dense enough to hide the horizon;
  materials with grain; nothing that reads as a scale model *from the agreed viewpoints*; a
  playable frame rate on a named device.
- **What is not**: any façade holding up at arm's length; foliage that survives a close look;
  characters; bounced light; the same picture on a phone as on a desktop; "indistinguishable from
  a photo". Scanned textures and models (free libraries exist) lift close-ups a lot, but they are
  a download, a licence to read and megabytes for the player: a Gated decision, not a default.
- A real place is harder than an invented one: every front is compared with a photo by people who
  know it. Fidelity to the written reference is part of the bar, not a bonus.
- The cost is theirs to decide: rounds, hours, tokens, and the load on the machine they are
  working on while it runs.

Ask at most three things, with your recommendation first:

1. **The bar, in one sentence, judged on named viewpoints and a named device.** Recommend the
   form "from these N viewpoints, a stranger does not say 'scale model' in the first ten seconds".
   It can be checked; "photo-real" cannot.
2. **The budget**: how many rounds (recommend 2, then look together), one agent or several, and
   when the machine may be loaded.
3. **What is off the table**: downloaded assets, a change of engine or renderer, the low tier for
   phones.

Record the answers in `DECISIONS.md` and pass the bar verbatim to `ledger.py init --bar`. Nobody
in the loop raises or lowers it afterwards; only the human does.

### 2.2 The written reference

Critics judge against `docs/visual-reference.md`: observations of the real place **as text**,
never copied photos (photos have owners; a description does not). Without it, each critic judges
against its own idea of the place, and two critics disagree for no reason an owner can act on.

Give every line a mark of how it is known: observed on site, read from a photo (say which, as a
link), or inferred. Sections that earn their keep: light and sky at the chosen hour; ground and
what grows on it; vegetation by layer; buildings (palette as hex values with a tolerance, roofs,
openings, wear); the landmarks the human named; and **what the place does not have** (snow, flat
land, mist), because that list stops invention. For an invented place, write the same file as a
statement of intent, every line marked inferred.

### 2.3 Frozen viewpoints

`realism/views.json` (model: `assets/views.example.json`). Five to nine views, the same every
round, because a before/after pair is only evidence when nothing but the scene changed.

- Cover: eye level along the main axis (camera at 1.6 m); one typical surface from 4 m; each
  landmark the human named, from where a visitor would photograph it; one view of objects meeting
  the ground; one from above (ground between things, repetition); one at the edge of what is
  modelled.
- Flag three or so `"must": true`: the bar is judged on these, and their defects rank first.
- Give each a `subject` in words, so that anyone can tell when a frame fails to show it.
- **Validate them on the round-0 sheet** (from the trial: one of five was blocked by an object; in
  Hell-Bourg, critics' free cameras ended up inside volumes or behind vegetation). A blocked view
  makes every later round blind there.
- A viewpoint changed after round 1 loses its "before": note it, and do not compare across the
  change. Add a view when a critic writes "not judged: hidden".

### 2.4 Budgets

Measure round 0 first, then agree numbers for `ledger.py init`: most triangles and most draw calls
on the heaviest view, and the lowest frame rate accepted on the named device. Realism work spends
geometry: in Hell-Bourg the buildings alone went from 742 000 to 1.32 million triangles, one state
drew 10 to 14 million per frame (about 4 million of them in the shadow pass), and the loop ended
at 7.5 million triangles and 971 draw calls for 48 frames per second against a floor of 45.
Nobody had re-checked the low tier for phones. Triangles and draw calls are the numbers to budget
because they do not depend on what else the machine is doing (see section 8).

### 2.5 How the scene is served

One static server, **no hot reload**. With hot reload, every save by one owner reloads the page
under whoever is looking, and a half-saved file shows up as a syntax error in someone else's
capture. If the project's dev server reloads on change, use its build and preview commands for the
loop. With a build step, build and look under the same live-instance lock, so that nobody looks
at a half-written build.

---

## 3. Role prompts

Three roles. With subagents, give each role to a fresh one and paste the block. Alone, play them
in turn in the order of section 4. Replace the `{BRACES}`.

The reasons are in the prompts on purpose: an agent that knows why a rule exists applies it to the
case the rule did not foresee.

### 3.1 Critic

```text
You are a critic of pictures, not a builder. You modify no file and you do not open the scene:
you read image files.

The bar, agreed with the human (do not raise or lower it): {BAR}
Captures to judge: {CAPTURES}/round-{N}/*.jpg, with manifest.json beside them (per frame: share of
  clipped white and pure black, triangles, draw calls, warnings)
Written reference of the real place: {REFERENCE} (each line says whether it was observed or inferred)
Viewpoints: {VIEWS} ("subject" is what the frame is meant to show; "must" marks where the bar is judged)
Owner keys: {OWNER_KEYS}
Your lens: {LENS}

Work in this order. The order is the method.

1. Read the reference. Do not read source code, commit messages or any owner's report, before or
   during the critique: a critic who knows what was intended sees the intention instead of the
   picture.
2. For each capture, fill one copy of SKILL/assets/critique-sheet.template.md from top to bottom.
   First glance before detail: look at the whole frame for ten seconds, unzoomed, and write the one
   thing that says "not real". Realism is lost on whole-frame things (light, ground, scale), and
   after a minute of zooming the first impression cannot be recovered.
3. Compare with the reference by quoting it, not from your memory of the place or of places like
   it. Where the reference is silent, write "reference silent" and judge plausibility only.
4. Walk every category of the sheet. Write "ok" where you looked and found nothing: a blank line
   means "not looked at".
5. Write what already holds. Owners will protect it; without that list, fixes swing past the target.
6. Write what you could not judge: a still shows no flicker, no popping, no motion; a camera may be
   blocked. Say which capture or which motion would show it. If a frame does not show its subject,
   say so first: the viewpoint is the defect.

Defects, worst first, in the json block at the end of each sheet:
- One defect is one thing that one owner can fix. Split "the doors and the bench are too big".
- Severity 3 breaks the picture at first glance or is a visible bug; 2 is clear on a second look;
  1 is finish.
- "owner" is a key from the list, or "?". "hint" is a guess at the cause; you have not read the
  code, so do not prescribe the technique.
- No indulgence: if it reads as a scale model, say so and say what tells you.
- No padding: a view that is at the bar gets "at" and no invented defects. Your list will be read
  as work to do, and a critic who always finds forty things teaches the loop nothing.

Return the sheets (as files under realism/sheets/, or as text if you cannot write files).
```

Lenses, one critic each: **first glance and whole picture** (light, colour, ground, scale, density,
silhouettes, distance) and **close-up** (materials, contact with the ground, openings, texture
scale, repetition, seams). For a real place a third pays for itself: **against the reference**,
line by line. Two critics with the same lens return the same list twice.

### 3.2 Owner

```text
You are the owner "{KEY}". You may create and modify only: {FILES}.
Round {N}. The bar: {BAR}
How to see the scene: {SEE}     URL: {URL}
Viewpoints: {VIEWS}     Reference: {REFERENCE}     Captures of the last round: {CAPTURES}/round-{N-1}/
Other owners (keys): {OWNER_KEYS}; shared files belong to "orchestrator".
{LIGHT_NOTE: "You work first and alone: everyone's colours will be judged through your settings,
  so decide them, report them, and they stay frozen for the round."
  or "Light and renderer output are frozen for this round: {LIGHT_SUMMARY}. Tune your colours
  against them; if you think they are wrong, send a request, do not compensate in your materials."}

Your defects, worst first: {DEFECTS}
Requests from other owners: {REQUESTS}

Why the file limit is strict: several agents share this folder and nothing is committed between
them. An edit outside your files overwrites work in progress or breaks a page someone is looking at.

For each defect:
1. Look before you touch. Find it on the capture it was reported on. If you cannot see it (the
   camera was inside something, the critic misread), answer "not-reproduced" with what you see.
2. Fix the cause, with the smallest change that removes the tell at the distance of that view.
3. Shoot, open the picture, compare with the round before:
     node SKILL/scripts/shots.mjs '{URL}' --views {VIEWS} --round {N}-wip-{KEY} --who {KEY}
     python3 SKILL/scripts/pairs.py {CAPTURES}/round-{N-1} {CAPTURES}/round-{N}-wip-{KEY}
   Read every view, not only the one you worked on: a change that fixes the close-up often breaks
   the wide one.
4. Check the opposite defect each time. Too green becomes bare earth, too empty becomes cluttered,
   too dark becomes washed out, too flat becomes noisy. The first fix usually overshoots.

Rules, with their reasons:
- One live instance on the machine at a time. shots.mjs takes and frees the lock itself. If you
  open the scene in a browser tool instead: `node SKILL/scripts/loadguard.mjs lock --who {KEY}`,
  look, close the page, `unlock --who {KEY}`. Never leave a page open while you think or edit.
- Never invent what the reference does not have: relief, weather, objects. Where it is silent,
  choose the plainest plausible thing and say it was inferred.
- Anything solid you add must be solid for the player too, in the project's own way, and nothing
  another system relies on may disappear (lists of places, spawn points, names). A prettier scene
  that the player walks through is a regression.
- If the page is broken by a file that is not yours, wait a minute and reload. Do not repair it.
  Report it if it lasts.
- If you need a change outside your files, do not make it. Add a request: to (an owner key or
  "orchestrator"), text (what and why), the defect it serves. Free-form addressees get lost.
- Count what you add: triangles and draw calls before and after on the heaviest view you touched
  (shots.mjs prints them). Do not quote a frame rate unless you measured it alone.
- If a defect cannot be fixed within the budget or the bar's constraints, say so and say what it
  would take. That is a result.

Report (json): summary; files_changed; seen_on_screen (capture + what it shows); defects [{id,
claim: fixed | partly | not-fixed | not-reproduced | not-mine, note}]; requests_handled [{id,
status, note}]; still_imperfect; not_seen (changed but not verified on screen, and why); requests
[{to, text, defect}]; cost {where, triangles_before, triangles_after, calls_before, calls_after};
questions_for_human.
"Fixed" means you saw it on a capture and you name that capture. Everything else goes under
not_seen or still_imperfect.
```

### 3.3 Verifier

```text
You are the verifier of round {N}. You modify no source file, and you believe no claim: an owner's
"fixed" is a place to look, nothing more.

The bar: {BAR}     Budgets: {BUDGETS}
Targeted defects of this round: {TARGETED}  (or: python3 SKILL/scripts/ledger.py status --json)
Owners' reports: {REPORTS}

1. Things a picture does not show. Run the project's build ({BUILD}) and its own checks ({TEST}),
   and whatever play-through or smoke test it has. Realism work breaks behaviour quietly: in one
   loop the list of places to discover and the collisions on new objects were gone, and only the
   human noticed, afterwards.
2. Shoot the round, alone on the machine, with the frame rate:
     node SKILL/scripts/shots.mjs '{URL}' --views {VIEWS} --round {N} --who verifier --fps 5
3. Build the pairs and open the result:
     python3 SKILL/scripts/pairs.py {CAPTURES}/round-{N-1} {CAPTURES}/round-{N} \
       --budget-triangles {T} --budget-calls {C}
4. One verdict per targeted defect, from the pair of its view:
     fixed | partly              you name the pair that shows it ("seen"); on partly, add
                                 "severity": how grave what is left is (it replaces the old one)
     not-fixed | not-reproduced
     overcorrected               the fix swung into the opposite defect
     regressed                   it got worse
     wontfix                     cannot be fixed within the bar's constraints; say what it would take
   A defect you did not judge counts as not fixed.
5. New defects: anything that was right in round {N-1} and is wrong now, and anything the fixes
   uncovered. Same fields as a critic's defect.
6. A verdict per view (below | near | at the bar) and bar_reached: true only if every must view is
   at or near the bar with no first-glance defect.
7. Measures: triangles_max and calls_max over the views (pairs.py prints them as "heaviest
   view"), fps and whether it is valid (alone, hardware rendering), page errors, build_ok, tests_ok. Leave out what does not exist rather than
   writing true.
8. not_verified: everything this round could not show. Motion, flicker, popping, feel, a phone,
   a view that was blocked, a check that does not exist.

Return the verdict as json (section 10), then: python3 SKILL/scripts/ledger.py verdict FILE
```

---

## 4. The loop, step by step, for one agent

No workflow tool and no subagents are needed. You play the three roles in turn; what keeps the
critic independent is the order, which you do not bend: **the critique is written to files before
any source file of the round is opened.** If your environment has subagents, a second model or a
human with ten minutes, give them the critic and the verifier: fresh eyes are better than
discipline.

Commands assume the project root as working directory.

**0. Agree.** Read `DECISIONS.md`. Hold the expectation talk (2.1). A pass of several agents or
several hours waits for an explicit yes on the bar and the budget. If nobody can answer (you are a
subagent, a batch run), propose the bar and the budget yourself, record both as `needs-human`, and
do one round alone at most: it is cheap, it can be undone, and its pair sheet is the best evidence
to put next to the question. Say in the report that the bar was proposed, not agreed.

**1. Prepare.**
- Reference (2.2) and viewpoints (2.3) exist; `captures/` is git-ignored.
- Ownership map `realism/owners.json` (section 7), then
  `python3 SKILL/scripts/ledger.py owners --owners realism/owners.json --source 'src/*.js'`
  until it prints no CLASH and no UNOWNED.
- The scene is served without hot reload (2.5).

**2. Baseline.**
```bash
node SKILL/scripts/loadguard.mjs check                       # busy: stop and ask the human
node SKILL/scripts/shots.mjs 'http://localhost:PORT/?auto' --views realism/views.json --round 0 --fps 5
python3 SKILL/scripts/pairs.py captures/realism/round-0      # contact sheet
```
Open the sheet. Every frame shows its subject, or you fix the viewpoint and shoot again (expect
to: coordinates chosen without looking put a tree or a wall in front of the camera). Show the
sheet to the human if they are there: it is the cheapest moment to correct the bar.

Then create the ledger, with budgets set from the numbers this baseline printed (2.4):
```bash
python3 SKILL/scripts/ledger.py init --bar "…" --rounds 2 --owners realism/owners.json --views realism/views.json \
  --budget-triangles … --budget-calls … --fps-min …
```

**3. Critique** (round N judges the captures of round N−1). One sheet per view and per critic, from
the captures, with the critic prompt, saved as `realism/sheets/rN-VIEW.md` (add `-CRITIC` when
there are several). Alone, write one sheet per view and walk both lenses on it; the split into
lenses is for separate critics. `ledger.py` reads only the json block that ends each sheet; the
sections above it are what makes that block honest, and what owners read to know what to protect.
Then:
```bash
python3 SKILL/scripts/ledger.py add realism/sheets/rN-*.md   # merges duplicates, routes owners, prints every ROUTE
python3 SKILL/scripts/ledger.py plan --top 6                 # work list per owner, light first
```
Read the ROUTE lines: a defect left to `orchestrator` has nobody to fix it until you assign it.
Two defects of one category on one view from the same critic stay two entries; the same category
on the same view for the same owner from another critic, or in a later round, joins the open entry.

**4. Fix.** Owners in the order of the plan, light first and alone. For each: the owner prompt;
look, fix, shoot `--round N-wip-KEY`, compare, report. Record what an owner needs from another:
```bash
python3 SKILL/scripts/ledger.py request --from buildings --to ground --text "flatten the ground under each footprint" --defect R1-07
python3 SKILL/scripts/ledger.py resolve Q1 --status done --note "seen on pair street-eye"
```
Requests to an owner who has already worked get a short second turn before verification.
Requests to `orchestrator` (shared files) are yours.

**5. Verify.** The verifier prompt: build, checks, `shots.mjs --round N --fps 5`, `pairs.py`
with the budgets, the verdict file, then:
```bash
python3 SKILL/scripts/ledger.py verdict realism/verdicts-rN.json
python3 SKILL/scripts/ledger.py stop ; echo $?               # 0 continue, 10 bar, 11 budget, 12 dry, 13 repair
```

**6. Decide and show.** Act on the exit code (section 9). Whatever it is, the human gets the pair
sheet first, then `python3 SKILL/scripts/ledger.py status --md`: what was seen fixed, what is
still imperfect, what was not verified. Update `DECISIONS.md`. Append to Field notes (section 13)
what this run taught. On 0 or 13, go to step 3.

---

## 5. What kills realism first

Eleven categories, in the order they are ranked. The names are the ones `ledger.py`, the critique
sheet and the workflow script accept.

| rank | category | the tell | why it ranks here |
|---|---|---|---|
| 1 | `bug` | broken texture, two surfaces flickering through each other, missing geometry, a page error | the viewer stops looking at the place and looks at the fault |
| 2 | `light` | clipped whites, black or absent shadows, flat noon light, haze that reads as weather the place does not have | covers the whole frame, and every colour is judged through it: fix it first or every material gets tuned twice |
| 3 | `ground` | one colour or one texture to the horizon, bare ground between things, nothing at the foot of walls | half of an eye-level frame is ground. In Hell-Bourg the critics ranked the ground between things and the low vegetation well before the buildings |
| 4 | `scale` | a door, a step, a bench, a leaf or a texture grain at the wrong size | one oversized door turns the street into a model, and it is the cheapest category to fix |
| 5 | `contact` | objects floating, sunk, crossing each other, or with no shadow under them | the eye checks where things touch before it checks the things |
| 6 | `silhouette` | boxes, cylinders and spheres still readable; long blank walls; outlines too straight | read from far away, before any material. Blank walls read as extruded footprints |
| 7 | `place` | contradicts the reference: wrong colour, wrong roof, a signature element missing | for a real place this is what locals see first; raise its severity when the human named the element |
| 8 | `material` | plastic shine, flat colour without grain, everything brand new | matters from mid-distance inward, once the six above hold |
| 9 | `repetition` | visible tiling, clones, things planted on a grid | found on the second look, and from above |
| 10 | `seam` | stair-stepped or razor-straight borders between surfaces | a second-look defect, local |
| 11 | `lod` | detail that stops at a line, things that pop in | mostly visible in motion, which stills do not show (Known gaps) |

A defect that removes a thing because it hurts the picture is a valid fix: in Hell-Bourg the
critics found that blocky cars "damage the image more than they help".

**Rank of one defect** (what `ledger.py plan` sorts by): severity, then whether its view is a
`must`, then the category order above, then how many critics reported it, then how many views show
the same category for the same owner. Severity comes first on purpose: a first-glance `seam`
outranks a finishing `light` defect.

**Severity**: 3 = breaks the picture at first glance, or a visible bug. 2 = clear on a second
look. 1 = finish. The bar is usually "no open 3 on the must views".

**Do not count defects to measure progress.** In Hell-Bourg, round 1 returned 47 defects with 12
at severity 3 and round 2 returned 45 with 12 at severity 3, while the picture had plainly
improved: a critic fills its list at whatever level it is shown. Progress is the number of
*identified* defects seen fixed on a pair, which is what the ledger tracks.

---

## 6. Technique checklist, with what each costs

For owners. "Cost" is what it adds per frame or per download. The last column says where the line
comes from: **T** applied and seen in this skill's trial scene, **H** observed in the Hell-Bourg
loop or in the code review that followed it, **G** general practice that was not run here. Treat
G lines as leads to try on a capture, not as recipes.

| category | technique | cost | trap | from |
|---|---|---|---|---|
| light | choose tone mapping and exposure once, before any colour work | none | it changes every colour in the scene: in H the light owner moved tone mapping and sun intensity while five others were tuning materials | T H |
| light | sun against sky fill, so that a wall in shade keeps its colour | none | shadows lifted too far become a bluish veil (H) | T H |
| light | one shadow map following the player | the casters are drawn a second time: about 4 M of 10 to 14 M triangles per frame in H | edges crawl unless the shadow frustum moves in whole texels; keep grass and small props out of the casters | T H |
| light | cap base colours (no albedo above about 0.8) | none | a pure white wall clips whatever the exposure | H |
| light | contact darkening at the foot of things: baked in vertex colour, a soft decal, or a screen-space pass | none for baked; one or more full-screen passes for screen-space | halos when the radius is large; H settled near 0.45 m | H |
| light | distance haze: light, bluish, far only | none | pale dense haze on ridges was read as snow on a tropical island (H) | H |
| light | bloom and other post-processing | full-screen passes, worse on dense displays | bloom on pale walls reads as mist; a colour grade removed "by reading the code" turned cliffs yellow-green (H) | H |
| ground | large-scale colour variation (low-frequency noise, vertex colour) | none | over-corrects into brown heath seen from above (T), or a uniform golf green (H) | T H |
| ground | blend several materials by slope, height, noise or a mask | texture memory: three 1024² arrays of four layers were about 64 MiB in H | grain at the wrong size: one texture scale was off by a factor of 3.1 in H; state grain in metres | H |
| ground | what borders things: kerb, gravel band, worn edge, earth under trees | tens of triangles each | a strip that stops where the camera can see its end | T |
| ground | low vegetation near the camera, instanced | triangles: 42 000 clumps of 84 triangles are 3.5 M; instancing saves draw calls, not vertices | "gardens are empty" became "giant flowers everywhere" (H); fade density with distance | H |
| scale | a table of real sizes the owners share (door 2.0 to 2.1 m, step 0.17 m, seat 0.45 m, kerb 0.12 to 0.15 m, storey 2.7 to 3 m) | none | sizing by eye in a free camera with no human-height reference | T |
| contact | place on the sampled ground height and sink a few centimetres; flatten the ground under footprints | none | flattening is the ground owner's file: a request | T H |
| contact | register anything solid with the collision system | none on screen | not visible on captures, so nobody notices until someone plays (H) | H |
| silhouette | openings set back in the wall, with frame and sill; roof overhang; a base course | tens of triangles per opening; draw calls if not merged (84 → 213 for ten houses in T) | windows drawn as opaque quads on an uncut wall (H) | T H |
| silhouette | trees built from several lobes, with taper and lean | triangles | unmerged lobes cost a draw call each (360 → 280 after merging in T); faceted, near-black crowns until normals were smoothed (T) | T |
| silhouette | remove what cannot be made credible within the budget | negative | none: a blocky vehicle is worse than an empty kerb (H) | H |
| place | palette, roof types and signature elements taken from the reference, with a tolerance | none | "muted" over-corrected to grey; check against the hex values | T H |
| material | grain from a small procedural or tiled texture, sized in metres | one small texture per material | reads as static when the grain is too coarse for the distance (T) | T |
| material | roughness varied; no metalness on what is not metal; data maps kept out of colour-space conversion | none | causes that only a code read finds: an occlusion map silently discarded, a wrong transfer function (H) | H |
| material | wear where water and feet go: damp base, streaks under sills, paler edges | none in vertex colour; a texture otherwise | everything equally dirty | T G |
| repetition | seeded variation per instance: size, turn, tint, gaps in rows | none when stored per instance | variation without a seed changes at every load, and the pairs stop being comparable | T |
| repetition | break tiling with large-scale variation or per-tile offset | a few texture reads per pixel | — | G |
| seam | soften borders: finer mask, noise on the threshold, or a geometry strip | small | stair steps from a coarse raster mask (H) | H |
| lod | fade between levels; one distance metric for all levels; hysteresis | both levels drawn during the fade | impostors lit twice, levels switching on different distances (H) | H |

Two habits follow from the table. Merge by material before adding detail, or draw calls grow
with every opening. And when a number in a material looks wrong but the picture looks right, the
picture wins: a review of the Hell-Bourg code by a model with no viewport fixed about twenty real
causes and, at the same time, removed a grade it could not see and dropped one spot from 60 to
37 frames per second. Captures decide what matters; reading the code finds the cause.

---

## 7. File ownership and requests between owners

`realism/owners.json` (model: `assets/owners.example.json`):

```json
{ "shared": ["index.html", "src/main.js"],
  "owners": [ { "key": "light", "first": true, "files": ["src/world/sky.js"], "scope": "…", "categories": ["light"] } ] }
```

- **Every file that changes the picture has exactly one owner, or is shared.** Shared files
  (entry point, page, package manifest) are edited by the orchestrator only. Check with
  `ledger.py owners --source 'src/*.js'`: it lists every file claimed twice (CLASH) and every
  file nobody owns (UNOWNED). A defect in an unowned file has nobody to fix it.
- **Split by files, not by topics.** If two topics live in one file, split the file before the
  loop, or give it whole to one owner. "You do the roofs, I do the walls" in one file ends in a
  lost edit.
- **The owner of light and renderer output is flagged `"first": true`**: it works before the
  others, alone, and its settings are frozen for the round.
- **`categories` routes defects** whose critic did not know the owner. What no owner declares
  goes to `orchestrator` and is printed, never dropped.
- Owners create new files only under their own patterns, and shoot into their own round label
  (`N-wip-KEY`); `round-N` belongs to the verifier.
- Patterns are shell-style, and `*` also crosses folders (`src/*` covers `src/a/b.js`).
- Whether work is committed between rounds is the human's call; owners never commit.

**Requests.** An owner who needs a change elsewhere writes a request instead of making it:
addressee, text, the defect it serves. The addressee is a key from the closed list (owner keys
plus `orchestrator`); `ledger.py request` and the workflow's schema refuse anything else. In
Hell-Bourg, owners wrote 72 requests addressed in free text; matching the text against owner
names could deliver 20 of them, and 52 went nowhere without a word. A request stays `open` until its addressee answers `done` or `declined` with a note, and
open requests are printed in every status and in the final report.

**Several owners at once.** Possible when each has its own files: they edit in parallel and look
in turn, because the live-instance lock serialises looking. Keep it to two or three, and only on a
machine the human is not using.

---

## 8. Load guard

A live 3D page costs gigabytes of memory, and agents forget pages open. In Hell-Bourg, six or
seven live tabs brought the browser's GPU process to about 20 GB and swap to twice the machine's
memory; page loads went from 18 seconds to over a minute; the human said twice that their
computer had become unusable; and nothing helped except stopping the pass.

- **One live instance at a time, for the whole machine.** `shots.mjs` takes a lock, starts one
  headless browser, and on exit stops it by process id and deletes its throwaway profile. Anyone
  opening the scene another way takes the same lock: `loadguard.mjs lock --who NAME`, look, close
  the page, `unlock --who NAME`. The lock carries a lease (300 s by default), so a forgotten
  unlock delays the others and does not block them.
- **Critics need no live instance.** They read files. This is most of the saving.
- **Check before a round and between owners**: `loadguard.mjs check`. `busy` (less than 20 % of
  memory free, or more swap in use than there is memory) means do not start: say so and ask.
  `tight` (less than 35 %, or swap above half the memory) means one instance, small viewport,
  check again soon. The thresholds are heuristics from that one incident.
- **1280×720 at most.** A larger frame costs memory and shows a critic nothing more.
- **Never leave the scene open while thinking or editing.** Look, close.
- **No hot reload** (2.5).
- **A frame rate measured while anything else renders is noise**: the same spot gave 18 to 62
  frames per second in Hell-Bourg depending on what the other agents were doing. During the
  round, count triangles and draw calls, which do not move. Measure the frame rate once, at
  verification, alone; headless browsers cap it at the display rate, so it shows a drop, not the
  headroom.
- **Stop only what you started, by process id.** Closing the human's tabs or applications to
  free memory is theirs to decide.
- **If the human says the machine is slow: stop the round first**, then report what was running.

---

## 9. Stop conditions

`ledger.py stop` applies them in this order and says which one fired through its exit code. The
workflow script applies the same rules.

| exit | name | fires when | then |
|---|---|---|---|
| 13 | repair first | the build or the project's checks fail, the page logs errors, the heaviest view is over the triangle or draw-call budget, or the frame rate measured alone is under the floor | the next round does only the repair. On the last round: hand it to the human with the pair sheet; do not call it done |
| 10 | bar reached | no open severity-3 defect, the verifier judges no must view below the bar and says the bar is reached | stop. Lesser defects stay listed as still imperfect |
| 11 | budget spent | the agreed number of rounds is used | stop and say what remains. More rounds is the human's decision |
| 12 | dry round | fewer than 20 % of the targeted defects were seen fixed (a "partly" counts for half) | stop. Another identical round will not help: change the technique, bring an asset, or revisit the bar with the human |
| 0 | continue | none of the above | next round |

Two more, which no script decides: the human says stop, and the machine is busy. Both win over
everything above.

What never stops a loop: a critic returning few defects (it will not, see section 5), and an owner
saying it is done.

---

## 10. Report schema

Three records, all JSON, all small. The owner's report is in the owner prompt (3.2).

**Critic's defects** (the json block ending each critique sheet, or a `.json` file):

```json
{ "view": "street-eye", "round": 1, "critic": "A", "verdict": "below",
  "defects": [ { "category": "ground", "severity": 3, "what": "one flat green from the kerb to the horizon",
                 "why": "the reference describes uneven grass and bare earth under the trees",
                 "reference": "Ground", "owner": "ground", "hint": "a single material colour" } ] }
```

**Verifier's verdict** (`ledger.py verdict FILE`):

```json
{ "round": 1, "evidence": "captures/realism/pairs-0-1.jpg",
  "verdicts": [ { "id": "R1-01", "verdict": "fixed", "seen": "pair facade-close", "note": "" } ],
  "new_defects": [ { "view": "facade-close", "category": "material", "severity": 2, "what": "…", "owner": "props" } ],
  "views": [ { "view": "street-eye", "verdict": "near" } ],
  "bar_reached": false,
  "measures": { "triangles_max": 57396, "calls_max": 280, "fps": 60, "fps_valid": true, "errors": 0, "build_ok": true, "tests_ok": true },
  "not_verified": [ "motion: no flicker or popping can be judged on stills" ] }
```

`fixed` and `partly` are refused without `seen`. A verdict may carry `"severity": 1|2|3`: the
severity of what is left of a defect that stays open. Without it a first-glance defect judged
`partly` stays at 3 and keeps the bar closed, even when only finish remains. Leave `build_ok` or `tests_ok` out when the
project has no build or no checks, and say so under `not_verified`.

**What the human receives**, in this order: the pair sheet (`captures/realism/pairs-A-B.jpg`),
then `ledger.py status --md`: the bar; per round, what was targeted, the verdict counts, the
measures, the decision; **still imperfect** (every open defect with its last verdict); **seen
fixed** (each with the pair that shows it); open requests; **not verified**. A report with an
empty "still imperfect" and an empty "not verified" is a report nobody checked.

---

## 11. Scripts and the automation contract

Node 22 or later with no package to install; Python 3 with Pillow for `pairs.py` only. Each prints
its full usage with `--help`. macOS and Linux; Windows is best effort and was not run.

| script | does | exit codes |
|---|---|---|
| `scripts/shots.mjs` | captures every viewpoint into `captures/realism/round-LABEL/` with a `manifest.json` (per view: triangles, draw calls, clipped white, pure black, warnings; page errors; frame rate). Starts the system's Chrome, Chromium, Edge or Brave headless over the DevTools protocol, and stops it | 0 all views, 1 a view failed, 2 usage or no browser, 3 machine busy, 4 lock busy |
| `scripts/pairs.py` | one image: a contact sheet of one round, or before/after of two, with the numbers under each frame | 0, 1 over budget or missing input |
| `scripts/ledger.py` | defects with an identity, routing, ranking, requests, verdicts, stop rules, the report | `stop`: 0, 10, 11, 12, 13; others: 0, 1 refused, 2 usage |
| `scripts/loadguard.mjs` | memory check and the live-instance lock | `check` 3 busy; `lock` 4; `unlock` 5 |
| `scripts/realism-loop.workflow.js` | the same loop for a Claude Code Workflow runner, parameterised through `args` (documented at the top of the file). It cannot read or write files itself: it keeps the ledger in memory with the same rules and returns it, with the open questions for the human, as its result | — |
| `scripts/workflow-selftest.mjs` | runs that script against a fake `agent()` and checks its control flow; run it after editing the workflow | 0, 1 a check failed, 2 script not found |

If your environment has its own browser tool, you can look with it instead of `shots.mjs`: take
the lock, use the same viewpoints, and save one image per view, named after the view, in
`captures/realism/round-LABEL/`. `pairs.py` pairs such folders by file name. There is then no
manifest: the sheet says "no numbers", and triangles and draw calls for the verdict have to be
read from the page (`renderer.info.render` in three.js).

**The automation contract.** `shots.mjs` works best with a page that exposes `window.__game`:
`ready === true` once a first frame is drawn, `scene`, `camera`, `renderer`, and
`player.place(x, z, heading)`; and that accepts `?auto` (start without a click) and
`?at=x,z,heading`. With that, a free camera is rendered once with the game's own renderer and
scene: no HUD, and **no post-processing** unless the page also exposes `__game.composer`. If the
page offers `__game.view(px, py, pz, tx, ty, tz)`, it is used instead and the page's own pipeline
draws the frame. Without any contract, only `"url"` views work, readiness is a guess (load event
plus two frames), and the manifest has no triangle counts: the tool says so and carries on.

---

## 12. Known gaps

- **The workflow script has not been run by a workflow runner.** Its control flow passed the 26
  checks of `workflow-selftest.mjs`, against a fake `agent()`. Prompts, schemas and timing with
  real agents are untested: run it first with `rounds: 1` on a small scene.
- **The trial was one round, on a small invented scene, by one agent playing every role.** The
  critic had written the scene; its independence was the order of the procedure and nothing else.
  The multi-agent figures in this file come from the Hell-Bourg loop, which ran an earlier form
  of this method, without the ledger, the lock or the verifier.
- **Stills only.** Flicker, popping between levels of detail, shadow crawl, animation and the
  feel of moving through the place are not judged. Nothing here records a walk. A short commented
  play-through by the human remains the best review; ask for one before calling the bar reached.
- **Direct-render captures skip post-processing** unless the page exposes its composer or a
  `view` hook. A scene whose look depends on a grade or on screen-space effects must offer one of
  the two, or use `"at"` and `"url"` views only.
- **Only three.js on WebGL was run.** The free camera and the triangle counts use three.js
  objects (`renderer.info`, `camera.clone()`). With another engine, or a WebGPU renderer, expect
  only `"url"` views and page screenshots to work until someone tries the rest.
- **One device, one tier.** Budgets and frame rates describe the machine the loop ran on. Phones
  and the low tier are not checked. Headless frame rates are capped at the display rate.
- **The load thresholds are heuristics** from one incident on one 16 GB machine. The `busy`
  verdict was never reached on a really busy machine during the tests. Linux memory reading
  (`/proc/meminfo`) and browser discovery are written and were not run; Windows has no memory
  reading (`unknown`) and was not run.
- **The technique table is not a tested recipe.** Lines marked G were not run; lines marked H
  were seen in one project.
- **Merging defects is coarse**: reports from two critics (or two rounds) on the same view,
  category and owner become one entry, even when they describe two different things. Read merged
  entries (their text is joined with " / ") and split by hand when needed. Only defects listed by
  one critic in one round are kept apart.
- **Both runs had the bar proposed by the agent**, never agreed with a person. The expectation
  talk of 2.1 has not been held with a human through this skill.
- **Behaviour is guarded only by what the project already has.** With no build and no checks,
  the loop proves the page loads without errors and nothing else.
- **No commented reference images.** The method deliberately keeps the reference as text; a
  critic that can be shown licensed photos side by side would judge fidelity better.

---

## 13. Field notes

Standing instruction: when a run teaches something this file does not say (a tell that critics
missed, a technique that over-corrected, a number that turned out wrong, a stop rule that fired
too early or too late), append one dated line here before you finish: what happened, on what kind
of scene, what you would do next time. Keep facts, not opinions. Nothing personal and nothing
that identifies a private project.

- 2026-12, trial street: the round-0 sheet is where a blocked viewpoint costs nothing to fix;
  after round 1 it costs the "before" of that view.
- 2026-12, trial street: three owners out of four overshot or broke something on their first
  version, and each found it by shooting again and opening every view (the ground's first colour
  balance read as brown heath in the view from above).
- 2026-12, trial street: draw calls, not triangles, were the budget that got close (360 of 400)
  once openings and tree lobes were added as separate meshes. Merge by material as you add.
- 2026-12, trial street: fixing the light made the flat wall colours look more like plastic, not
  less. Expect the light to raise new material defects; that is the light being right.
- Hell-Bourg: the critics ranked the ground between things and the low vegetation well before the
  buildings.
- 2026-12, box village (second run): the light owner's first requests were for shadow flags
  (`castShadow`, `receiveShadow`) that live in every other owner's file. Expect them in round 1
  and let the light owner file them before the others start.
- 2026-12, box village: after one round the first-glance defect had moved from "no shadows, poster
  colours" to the tree crowns (smooth balloons with polygon outlines). Merged blobs fix "ball on a
  stick" and stop there; foliage needs another technique or a lower bar for close trees.
- 2026-12, box village: a ground painted in one texture at 5 cm per pixel reads well from 10 m and
  from above and blurs within 3 m of the camera. State the nearest distance a ground has to hold.
- 2026-12, box village: a painted near-ground over a plain apron shows as a square from above
  unless both have the same mean colour at the border; noise centred on zero, not on a darker mean.
