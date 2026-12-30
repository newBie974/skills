# Idea to 3D Game: reference

What the sequence rests on. Read section 2 before the first phase, the part of section 3
for the phase you are entering, and section 10 before you promise anything.

1. [What was verified, and how](#1-what-was-verified-and-how)
2. [The bricks and the contracts between them](#2-the-bricks-and-the-contracts-between-them)
3. [The phases in detail, with what each cost](#3-the-phases-in-detail-with-what-each-cost)
4. [One agent or several](#4-one-agent-or-several)
5. [The start: brief, questions, expectation talk](#5-the-start-brief-questions-expectation-talk)
6. [Lessons of the reference project, in the order they happened](#6-lessons-of-the-reference-project-in-the-order-they-happened)
7. [Mistakes of order](#7-mistakes-of-order)
8. [The scripts](#8-the-scripts)
9. [Reporting](#9-reporting)
10. [Known gaps](#10-known-gaps)
11. [Field notes](#11-field-notes)

## 1. What was verified, and how

Run on macOS, Python 3.11, Node 24, Chrome, in December 2026.

- **`find_bricks.py`**: run next to nine installed bricks (found the nine, reported the
  tenth as not installed, listed the tools), again once the tenth existed (ten of ten),
  and in a copy of this folder with no brick
  around (0 of 10, exit 0). `--json` and `--help` run; `--require` seen exiting 1 on a
  missing brick and on an unknown name.
- **`phases.py`**: `init`, `status`, `mark`, `report` run on a new project. Seen refusing:
  `built` with placeholders left in the brief, `built` with no evidence, `built` with a
  file that does not exist, `accepted` without a note or with only the note of an earlier
  status, `skipped` without a note, a phase number that is not in the log. Seen
  warning: realism before the walkable world was shown, release with no phone confirmed,
  release with a decision waiting. Exit code 3 with a `needs-human` line, 1 after an
  evidence file was moved away, 0 otherwise. Its `DECISIONS.md` was then edited with
  `ledger.py` of the `decision-ledger` brick (`add`, `set`): the two tools agree on the format.
- **Phases 1 to 3, chained with the commands of section 2**, on two places that are not
  the reference project. By the writer: Riquewihr, France, 400 × 400 m, measured tier
  (`build_world.py` 42 s, 6.3 MB, 368 buildings; 21 landmarks within a median 11 m of a
  second source). By a second agent who had read only this folder and the bricks it names,
  from the sentence "the centre of a small town in Portugal, as a dog": Óbidos, 400 × 400 m,
  global tier (40 s, 2.4 MB, 217 buildings of which 96 % have a guessed height; 7 landmarks
  within a median 20 m). Both times: starter copied into the root, five viewpoints from
  `views.py`, five captures from one page load plus one phone profile, one contact sheet,
  `walk.scenario.mjs` 30 of 30 on desktop and emulated phone. About five minutes of machine
  time from the sentence to the sheet. The sheets were looked at: a town, at scale, crude,
  a capsule where the animal will be. No human walked either world, and no phone opened them.
- **The figures of sections 3, 4, 6 and 7** were read in the session journal of the
  reference project (times are those of the journal) and in its commit history.

Not verified: see section 10. In short, phases 4 to 9 were not chained from this skill,
the fallbacks were never run as written, and no project has followed this file to its end.

## 2. The bricks and the contracts between them

| phase | brick | it gives you | its review surface |
|---|---|---|---|
| all | `decision-ledger` | `DECISIONS.md`, the tiers, `ledger.py` as a gate in scripts | the ledger itself |
| 3 to 9 | `headless-game-qa` | captures through the system browser, contact sheets, scenario tests | `captures/sheet.jpg` |
| 2 | `real-place-world-data` | `build_world.py`, `check_world.py`, `WORLD-FORMAT.md` | `captures/world-preview.png` |
| 3 | `threejs-world-runtime` | a starter that walks, `views.py`, subsystem patterns in the order that pays | `captures/sheet.jpg` + the address |
| 4 | `model-from-reference` | turntable, `turntable_shots.mjs`, `modelkit.js`, observation sheet | `captures/turntable/<name>-sheet.jpg` |
| 5 | `realism-loop` | frozen views, critic / owner / verifier prompts, defect ledger, load guard | `captures/realism/pairs-<A>-<B>.jpg` |
| 6 | `webgl-mobile-survival` | texture budget, reduced assets, tier choice, touch, crash breadcrumb | an address opened on a real phone |
| 7 | `guided-tour-mode` | guided camera tour, fly-over, end card | `captures/tour-sheet.jpg` + the direct link |
| 8 | `sourced-content-pages` | research then independent check, page builder, engine files, lints | `content/REVIEW.md` |
| 9 | `web-game-release` | live-versus-build check, share card, tag audit, credits, licence split | live address + `captures/share-review.jpg` |

`find_bricks.py` says which are present. Bricks are installed as sibling folders of this
skill; each also works alone.

**Three contracts** make them interlock. Keep them alive through every refactor: when
one breaks, every tool downstream goes blind at once.

| contract | owner | what it fixes | who relies on it |
|---|---|---|---|
| World data | brick 2 (`WORLD-FORMAT.md`) | a `world/` folder: local metres, x east, z south, y up, origin at the centre; `meta.json`, 16-bit heightmap, `buildings.json`, `features.json`, optional orthophoto tiles and vegetation masks | the runtime, `views.py`, deep links from text pages, tour shots |
| Automation | the game (starter of brick 3, or `automation-hooks.js` of the QA brick) | `window.__game` with `ready`, `scene`, `camera`, `renderer`, `player.place(x, z, heading)`; `?auto`, `?at=x,z,heading`, `?low` / `?high` | every capture, scenario test, realism round, tier check, live check |
| Decisions | brick `decision-ledger` | `DECISIONS.md` at the root: Free / Assumed / Gated, one table, `needs-human` blocks only its branch | every brick, every session, every subagent through its launcher |

**Where things live**, so that bricks find each other's output:

```
project/
├── BRIEF.md            the idea, the bar, the landmarks, the phase log   (this skill)
├── DECISIONS.md        assumed and gated decisions                        (all)
├── public/world/       world data, served with the game                   (2 writes, 3 reads)
├── views.json          the frozen viewpoints                              (3 writes, 5 reuses)
├── docs/visual-reference.md   the real place in words, never photos       (4 and 5)
├── realism/            views, owners, defect ledger                       (5)
├── content/            page sources, REVIEW.md                            (8)
├── tests/              scenario files, one case per feature               (3 onwards)
└── captures/           every review surface; git-ignored                  (all)
```

**Phases 1 to 3 as commands**, run from the project root. `K` is the folder that holds
the bricks (`find_bricks.py` prints each one's path); the port is yours to choose.

```bash
python3 $K/idea-to-3d-game/scripts/phases.py init --idea "the sentence, unchanged"
python3 $K/real-place-world-data/scripts/build_world.py --place "Town, Country" \
  --width 400 --height 400 --out public/world --cache .world-cache
python3 $K/real-place-world-data/scripts/check_world.py public/world \
  --preview captures/world-preview.png --landmarks        # open the preview, then fill BRIEF.md
cp -R $K/threejs-world-runtime/assets/starter/. .         # into the root, not a sub-folder
mkdir -p tests && cp $K/threejs-world-runtime/assets/walk.scenario.mjs tests/
python3 $K/threejs-world-runtime/scripts/views.py public/world -o views.json
npm install                                               # once; the only step that installs anything
npm run dev -- --port 5173 --strictPort                   # leave it running, in the background
node $K/headless-game-qa/scripts/shot.mjs 'http://localhost:5173/?auto' --views views.json --game
node $K/headless-game-qa/scripts/shot.mjs 'http://localhost:5173/?auto' captures/phone.jpg --game --phone
node $K/headless-game-qa/scripts/scenarios.mjs tests/walk.scenario.mjs 'http://localhost:5173/'
python3 $K/headless-game-qa/scripts/sheet.py captures/street.jpg captures/square.jpg \
  captures/buildings.jpg captures/overhead.jpg captures/far.jpg captures/phone.jpg \
  --title "Place, crude: 30 of 30 cases, 13 draw calls" -o captures/sheet.jpg
```

What the bricks' own pages do not say about this chain:

- The starter's `.gitignore` replaces the one `init` wrote; the two hold the same four lines.
- `views.py` puts `square` on the road vertex with the most buildings around, which in an
  old centre is often an alley facing a wall. Replace its `at` with a named place of the
  brief: `features.json` lists them under `pois` with `x` and `z` (stand a few metres to
  one side; heading 0 faces south).
- The sheet's title is cut at one line of about ninety characters. Keep it to the counts.
- The walker of the starter is 1.7 m tall and walks at 4.5 m/s (first line of
  `src/player.js`). For an animal, set those there, and say on the sheet that the capsule
  is a stand-in until phase 4.
- Stop the dev server by its process id when you are done, not by name: the human may be
  running another one.

Three hand-overs are easy to miss:

- `meta.sources` and `ATTRIBUTION.md` of the world folder carry the credit lines the data
  licences require. They must reach the start screen (phase 3) and the credits page (phase 9).
- A deep link `?at=x,z,heading` is what lets a text page open the game at the place it
  describes (phase 8) and what a tour shot or a test uses to stand somewhere. Coordinates
  are those of the data, unchanged.
- What the fact check of phase 8 corrects must be swept back into the game's own labels.
  In the reference project four in-game descriptions contradicted the verified pages; one
  presented a museum as open that the sources gave as closed since 2023.

## 3. The phases in detail, with what each cost

Durations are wall-clock times read in the journal of the reference project, one human
and one main agent, with sub-agents where stated. **Token and money costs are not in the
journal: I cannot tell them.** The start of the project was summarised away before
the journal starts; where a figure comes from file dates instead, it says so.

### Phase 1. Brief

- **Do:** `phases.py init`, fill `BRIEF.md`, record assumptions, ask the three questions
  (section 5) while phase 2 runs.
- **Exit:** no placeholder; bar sentence written; landmarks listed or "none" said.
- **Reference project:** no brief was written. Cost of its absence: section 6, lessons 1,
  5 and 13. With the template, filling it is minutes; waiting for answers is not, which is
  why nothing waits for them.

### Phase 2. World data

- **Do:** build small (400 × 400 m), validate, look at the preview, show it. Propose the
  mandatory landmarks from the named places it prints.
- **Exit:** valid folder; someone who knows the place has seen the preview, or the brief
  says nobody can and a second source agrees (the builder's landmark comparison).
- **Without the brick:** Footprints and roads from OpenStreetMap, relief from an open
  elevation service, in local metres (x east, z south, origin at the centre); a second
  source for buildings; all of it drawn top-down in one picture.
- **Reference project:** by file dates, the builder and a first world existed within
  minutes of the first file. Houses missing from the map (221 of 955 in the area, absent
  from the first source) were reported by the human almost four hours later and fixed
  within a quarter of an hour by adding a second source. The streets "did not look right" until the
  road was carved into the relief.
- **Measured here:** 42 s for 400 × 400 m in France, 40 s in Portugal; a rerun from the
  cache takes a second. When the idea names only a kind of place ("a small town in …"),
  choosing the town is an Assumed line: pick one whose preview is dense with named places.

### Phase 3. Walkable world

- **Do:** starter plus world, freeze the viewpoints, write the first scenario cases, set
  budgets from the crude numbers. If phones are in the brief, the smoke test: serve on the
  local network (`npm run dev -- --host` with Vite), give the human the address, ask them
  to press Play and walk. No answer: `needs-human`, and go on.
- **Exit:** whole area walks at true scale; scenario test green on both profiles; sheet
  of the fixed views shown; the human has walked it.
- **Without the brick:** Three.js and a bundler; ground from the heightmap, footprints
  extruded under a roof, ribbons for roads, a capsule that stops at walls, true scale;
  expose `window.__game.ready`, `?auto` and `?at=x,z,heading` on the first day and wait for
  `ready` before any capture.
- **Reference project:** a walkable village with relief, houses, a character, a minimap
  and credits existed about half an hour after the first file (file dates; sub-agents were
  used for assets, character, props and HUD). No scenario test existed until nine hours
  later, written in about half an hour after two regressions: 48 cases, of which three
  failed on the first run (one real bug, two wrong checks).
- **Measured here:** under three minutes from a world folder to a sheet and 30 of 30
  cases, on both places of section 1.

### Phase 4. Landmarks

- **Do:** one landmark at a time: observation sheet, silhouette, comparison, verdict line.
- **Exit:** every line of the brief's landmark table has a sheet and a verdict.
- **Without the brick:** Write what the photos show as ratios and three naming features,
  judge the outline as a black silhouette before any detail, put capture and photo side by
  side before any "it matches". Photos are looked at, never stored.
- **Reference project:** thirteen places got colours, roofs and materials from photos in
  about an hour, one main agent, roughly five minutes each. That bought recognisable
  colours, not recognisable shapes: the church was rebuilt twice (the second time in twelve
  minutes, after the human said it did not look like the real one), a parked car took
  three rounds across two models, and four small objects were remodelled in fifteen
  minutes after the human named each one that did not read. Count ten to fifteen minutes
  per landmark per round, and two rounds.

### Phase 5. Realism

- **Do:** the expectation talk if not done, then rounds on the frozen viewpoints.
- **Exit:** the brief's sentence, or the agreed rounds; build, tests and budgets hold.
- **Without the brick:** Judge captures of the frozen viewpoints, never the code, against a
  written description of the real place; fix light, then ground, then scale; re-shoot the
  same views; one live 3D tab on the machine at a time.
- **Reference project:** single-agent passes were short and effective (roads and
  pavements: nine minutes, including finding that the road faces pointed down). The
  multi-agent pass ran 3 h 27: six builders, then two critics and six fixers, twice; 22
  agent runs. The picture improved a great deal. The frame rate on the main square went
  from 60 to 48 against a floor of 45, at 7.5 million triangles; the human said twice that
  the machine was unusable; objects could be walked through afterwards. See section 4.

### Phase 6. Phones

- **Do:** count, reduce, tier, trace, touch, then the device test.
- **Exit:** a real phone has opened the address and the human has answered.
- **Without the brick:** Add up decoded texture memory (width × height × 4 × 4/3), shrink
  the asset files rather than images in the browser, choose the low tier before anything
  loads, add thumb controls, leave a trace in `localStorage` at each loading step.
- **Reference project:** "mobile support" was written and reported done in eight minutes,
  from emulated fingers on a desktop. Five and a half hours later, after the public
  release, a real phone failed to load. Round one: 21 minutes, memory held by the page
  divided by three in emulation; the phone then reached the start screen and died on Play.
  Round two: 42 minutes, measured at process level in a desktop browser of the same engine
  family, with a breadcrumb added. By the end of the journal nobody had confirmed that it
  runs on that phone. A start screen with the live scene behind it stuttered on phones and
  was replaced by a still image in ten minutes.

### Phase 7. Non-player modes

- **Do:** fly-over first (it is cheap and shows the whole place), then the tour.
- **Exit:** plays alone to the end card; every shot frames its subject; a player's saved
  game is untouched; direct link works.
- **Without the brick:** A list of shots (camera, target, seconds, caption) played by a
  timer with next and skip, behind a button and a direct link, ending on a card (replay,
  play, credits); it never writes to a player's saved game.
- **Reference project:** fly-over in four minutes. Guided tour in twenty, fifteen shots,
  asked for when the human realised part of the audience would not play. Its last shot
  framed the wrong object and plants hid three subjects: both seen on captures of the
  shots, not in the code.

### Phase 8. Text pages

- **Do:** topics from the brief's landmarks and the place itself; research and independent
  check; build; sweep the game's labels.
- **Exit:** verified pages, live sources, review sheet read by the human.
- **Without the brick:** One agent writes from pages it opened; a second, sharing no
  context, re-checks every fact and removes what two sources do not confirm; static HTML
  with the text in it, sources listed.
- **Reference project:** fifteen pages in fourteen minutes with ten agents (five writing,
  five checking), then eight stories in fourteen minutes with eight agents. The checkers
  made 243 corrections over the 23 pages. The main agent built the page generator
  meanwhile. Engine files (sitemap, robots, `llms.txt`): two minutes. Sources page: six.

### Phase 9. Release

- **Do:** gated questions answered, build, deploy, prove, share card, credits, licence.
- **Exit:** the public address serves this build; scenario test green there.
- **Without the brick:** Deploy the build folder only, then compare the hashed bundle name
  in the live page with the local build before the word "live"; a 1200×630 share card looked
  at small; a credit line per third-party file; no "open source" before a licence file.
- **Reference project:** repository public half an hour after the first commit was ready,
  the wait being the human's yes. First deploy seven minutes after the human logged in to
  the host. Share card three minutes, licence two minutes after the yes, README two
  minutes. One deploy was reported and had not gone out; a custom address came a day later
  and had to be replaced in every page, the sitemap and the README.

### The whole

About 29 hours of wall clock from the first file to the last commit, a night included,
of which roughly 19 were active; over eighty messages from the human in the part the
journal holds. The realism pass ran in the background for 3.5 of those hours and the phone
crash took 1.4. With the bricks, phases 2 and 3 are minutes of machine time; 4, 5 and 6
remain where the hours go, and the human's answers where the waiting goes.

## 4. One agent or several

The test: **do the parts share a file, and does each need the screen?**

| work | share files | need the GPU | verdict | what the reference project saw |
|---|---|---|---|---|
| page research + independent check | no | no | parallel, as wide as the topics | 10 agents, 15 pages, 14 min; 243 corrections found by the second pass |
| one landmark or object per agent, on a turntable | no | briefly, one small page | parallel, shots taken one at a time | objects in separate files never collided |
| critic of captures | no (reads images) | no | a fresh agent, always | saw what the builder had explained away |
| subsystems of one scene (ground, houses, light, plants) | through light and colour, yes | yes, the whole scene | one owner per file, **serial at the screen** | six live 3D tabs: GPU at 87 %, swap full, 3 h of an unusable machine |
| "loop until it is perfect" | - | - | never without a bar and a round count | critics returned 47 defects, then 45 on a visibly better image |
| a second model for a hard object | one file | cannot see the render | useful with numbers, checked by you on screen | detail improved, the outline drifted toward a box; its first run stopped on a usage limit |

Rules that follow:

- **Parallel for what reads and writes text, serial for what needs the screen.** While a
  realism round holds the GPU, text pages can be researched and the share card composed.
- **A pass of hours is gated.** Say the duration, that it will load the machine, and that
  the game may be broken on screen while agents edit. Offer to run it when the human is away.
- **Agents work on their own server and browser profile.** Tests run in the human's
  browser marked every place of the game as already found in their saved game.
- **After any multi-agent pass:** build, scenario test, then walk the place. Reports of
  agents say what they intended.
- **Sub-agents never ask the human.** They return open questions; you merge them and write
  the ledger.

The orchestration itself (role prompts, an optional workflow script) belongs to the bricks
that need it: `realism-loop` and `sourced-content-pages`. This skill ships none.

## 5. The start: brief, questions, expectation talk

**Filling the brief from one sentence.** "Visit this village as a cat" already answers
place, viewpoint and activity. Assume the rest and mark it: extent 400 × 400 m around the
centre, eye height from the character, nothing to win, calm tone, interiors and people out
of scope. Each assumption with taste in it goes to `DECISIONS.md` too.

**The three questions**, written so that each stands alone:

1. *"Who will open this, and on what? I suggest: people you send a link to, mostly on
   phones, five minutes each. That adds a light version for phones and a guided tour for
   those who will not play, and it means I test on a phone early."*
2. *"What must someone who knows the place recognise? Here is the map I built
   (`captures/world-preview.png`); I suggest these five named places as the ones modelled
   one by one: … Everything else is generated in the local style."*
3. *"How real should it look? A browser reaches the best browser demos, not a console
   game. I suggest we stop when, from six fixed viewpoints, a stranger does not say 'scale
   model' in the first ten seconds, after at most two rounds of polish. Here is the crude
   version to compare against."*

Questions 2 and 3 are better with evidence, so the round can wait for the preview of phase
2, which takes a minute. If nobody answers, the recommendations stand as `assumed`, except
the realism promise, which stays `needs-human`: do one round at most on your own.

**The expectation talk**, points to cover, in this order:

1. What a browser reaches, and what it does not. Name a demo the human has seen if they
   brought one; read how it was made before comparing (the one cited in the reference
   project was an invented forest road, with no real façade to match).
2. Why a real place is harder: the judge is a memory.
3. What is measured (relief, footprints, heights, tree positions where the data has them),
   what is generated (façades, gardens, street furniture), what is modelled one by one (the
   landmarks of the brief). The credits will say the same.
4. What a still cannot judge: motion, feel, sound. Their two minutes of play are part of
   the method, and a screen recording with spoken remarks is worth more than any capture.
5. The sentence, the rounds, the frame-rate floor. Write them in the brief.

`realism-loop` has a longer script of this talk in its `REFERENCE.md`, section 2.1.

## 6. Lessons of the reference project, in the order they happened

Hell-Bourg, a Creole village in Réunion island; public repository at
<https://github.com/newBie974/hell-bourg>. One human who knows the village, one main
agent, three multi-agent passes.

1. **The idea came with a comparison, not a bar.** "As real as the current console
   blockbuster." The honest answer was given and not written anywhere. → Brief, bar sentence.
2. **Open data gave a true skeleton fast.** Relief, footprints and roof shapes from public
   sources put a recognisable valley on screen in the first hour. → Phase 2 before anything.
3. **One source was not the place.** A fifth of the houses were missing; the human saw it,
   the data did not. → Second source, and the preview shown before building on it.
4. **Landmarks were asked for by name, with photo searches.** The human sent a list of
   eleven places that "must appear", then picture links one place at a time. → The
   landmark table of the brief; references looked at, described in words, never stored.
5. **"Go over everything" produced a false "already matches".** No comparison had been
   made. → Side-by-side sheet before the word "matches".
6. **"Does it work on phones?" was answered by writing phone support, not by a phone.** →
   Device test as the exit of the phone phase, smoke test as soon as a world walks.
7. **A fault nobody could find in the code was plain on screen.** Road faces pointed at
   the ground; pale fog read as snow; shade made cream walls khaki. → Fixed viewpoints,
   captures after each change.
8. **The human pointed at someone else's result and said "I want that".** Reading how it
   was made changed the plan: many agents, hundreds of captures, and twice as long tuning
   by playing as building. → Expectation talk point 1 and 4.
9. **The multi-agent pass improved the picture and hurt everything around it.** Machine,
   frame rate, collisions, requests lost between agents. → Section 4.
10. **The human asked "what is running?" and "can we kill things?"** Twice each. → Say
    what will run and for how long before starting; one live 3D instance.
11. **Regressions were found by the human playing.** A list of places gone (test residue
    in their saved game), objects without collision. → Scenario tests from phase 3,
    separate browser profile.
12. **Going public was three separate yeses**: the repository, the host login, later the
    licence. Each blocked for minutes to hours. → Gated lines recorded early, everything
    behind them prepared.
13. **The audience appeared late.** After release the human asked how people too busy to
    play could see it, and the share link had no preview. → Question 1; tour and share
    card planned from the brief.
14. **"Is it deployed?" was asked twice, and once a deploy believed done had not gone
    out.** → Live versus build check, reported in one line after every deploy.
15. **Small objects did not read.** The human listed four that looked like something else.
    → Silhouette, context, exaggeration; change the subject after two failed rounds.
16. **Search visibility needed text, and text needed checking.** A game is one title and
    one paragraph to a crawler; the first drafts of the pages were about ten corrections
    each away from true. → Phase 8, with its independent verifier.
17. **"Open source" was a sentence before it was a licence.** → File first, claim second.
18. **The human's own words were always "a first draft is fine".** They then edited them.
    → Their texts in one data file, marked draft, never rewritten in passing.
19. **At the end the human asked what was missing.** The answer was a list of things a
    brief would have held from the start: a confirmed phone, a share preview, a short
    address, something for those who will not play.

## 7. Mistakes of order

| what was done | when it should have been | what it cost |
|---|---|---|
| Building on one map source | second source and preview at phase 2 | 221 houses added almost four hours in; everything placed around them revisited |
| Landmark colours before landmark shapes | silhouette first | the church twice, a car three times |
| Phone support declared from emulation, before realism | smoke test at phase 3, full pass after realism | crash found by the human after the public release; 63 minutes of fixes; never confirmed |
| Realism pass with no bar, no budget, no frozen views | all three before round 1 | 3 h 27, no stopping rule, frame rate at the floor |
| Scenario tests after the regressions | from phase 3 | regressions reported by the human instead of a red line |
| Start screen with the live scene behind it | a still image until Play, from the start on phones | stutter on phones, redone |
| Facts written into game labels before the fact check | after phase 8 | four labels wrong in the released game |
| Public address chosen after the pages | before generating pages | address replaced in every page, sitemap and README |
| "Open source" before the licence | licence file first | a correction on the live site |
| Tour and share card after release | planned from question 1 | the first people who got the link saw a bare address |

## 8. The scripts

Python 3.9 or later, standard library only. Nothing is downloaded or installed.

**`find_bricks.py`** looks for the ten bricks next to this skill, in the project's
`.claude/skills`, `.agents/skills` and `skills`, in `~/.claude/skills`, `~/.agents/skills`,
`~/.codex/skills` and `~/.config/agents/skills`, in `SKILLS_PATH`, and in any
`--skills-dir`, up to two levels deep (a cloned repository of skills, a folder of synced
skills). A brick is installed when its `SKILL.md` and its main script are both present. It
then reports Python modules, Node, npm, a Chrome-family browser, git and curl, with what
each is for. `--json` for a machine. Exit code 0, or 1 when a brick named with
`--require NAME` is missing, so a script can stop before a phase it cannot run.

**`phases.py`** keeps the last table of `BRIEF.md`.

| command | effect |
|---|---|
| `init [--idea "..."]` | creates `BRIEF.md`, `DECISIONS.md`, `captures/`, and adds four lines to `.gitignore`; touches nothing that exists |
| `status` | brief check, phase table with evidence re-checked on disk, warnings about order, open decisions, everything built and not yet shown, the next phase and its exit criterion |
| `mark N --status S [--evidence E] [--note T]` | changes one line; refuses what it cannot back |
| `report` | three lists to complete by hand: verified, not verified, needs the human |

Statuses: `todo`, `built`, `shown`, `accepted`, `skipped`. Evidence is one or several
paths relative to the project (must exist, not empty) or addresses (recorded, not opened),
separated by `;`. `accepted` and `skipped` want `--note` on the same command: a note left
by an earlier status is not the human's answer. Exit codes: 0, 1 (brief incomplete or evidence missing), 2 (usage), 3 (a
decision needs the human), so `status` can gate a script. `--project DIR` when not run
from the project root. The table can be edited by hand.

The tool checks that evidence exists, not that it is good. Only you, by opening the
capture, and then the human, can say that.

## 9. Reporting

| word | means | example of evidence |
|---|---|---|
| built | the code exists and the build passes | the commit, the build output |
| seen | you opened a capture taken after the change and it shows the thing | `captures/…jpg`, with what is in front |
| passes | a check that can fail was run on a named profile | the scenario line, "desktop and emulated phone" |
| confirmed | the human said so | their words in the phase log |

Sentences the reference project had to take back, and what to write instead:

- "Mobile is in place and tested" → "touch input passes in an emulated phone profile; not
  run on a device; please open this address on your phone".
- "It is deployed" → "live == build" with the check's line, or "the deploy command ran; I
  have not read the live site yet".
- "Already matches the photos" → "not compared yet", or the comparison sheet.
- "The agents finished without error" → what you saw yourself on screen after them, and
  what you did not go and look at.

Close each session with: what was done; verified and how; the assumed lines to skim; each
`needs-human` line with its evidence; the next phase and its exit criterion.

## 10. Known gaps

- **The whole sequence has been walked once, by the project it was extracted from, in a
  different order.** No second project has followed this skill from phase 1 to phase 9.
  The order of section 3 is the one the mistakes point to, not one that was tested.
- **Only phases 1 to 3 were chained from this skill.** Each later brick was run by its own
  author on its own examples; that their outputs hand over as section 2 says was read in
  their documentation, not executed end to end.
- **`guided-tour-mode` was finished after this skill.** The name of its review surface was
  read in its `SKILL.md`; the fallback of phase 7 and the figures come from what the
  reference project did. The brick was not run from here.
- **The fallbacks of section 3 were never run as written.** They compress what the bricks
  do. Expect to rediscover part of what each brick's "Why this exists" paid for.
- **No cost in tokens or money.** The journal does not hold them. Durations are from one
  project, one machine, one human who answers within minutes.
- **The start of the reference project is known only from a summary and file dates.**
- **The phone phase has never reached its exit.** No device confirmation exists in the
  journal; see `webgl-mobile-survival`.
- **Realism was judged by one person who knows the place.** Nobody else was asked whether
  they recognise it.
- **`phases.py` trusts what it is told**: an `accepted` with invented words passes. It
  makes dishonesty explicit, not impossible.
- **No human was in either chained run.** The three start questions were written and never
  answered; "shown" and "accepted" were exercised as commands only. The phone smoke test of
  phase 3 (dev server on the local network) was not run.
- **The second chained run linked an existing `node_modules`** (three.js 0.188, Vite 8) for
  its final pass; `npm install` itself ran once, on macOS, with the network.
- **Places with little open data** (no orthophoto, defaults for most heights) change what
  phase 2 can show and what the expectation talk must say. Tried by `real-place-world-data`
  outside France, not through this sequence.
- **Other kinds of game** (driving, flying, anything with rules or opponents) are outside
  what was done. The sequence is for walking and looking.
- macOS only; Linux should behave the same; Windows was not tried.

## 11. Field notes

Append what your project teaches, dated, one or two lines each: a phase that took far
longer or shorter than section 3 says, a question you wish had been asked at the start, an
order that worked better, a hand-over between two bricks that failed. This section is how
the sequence gets tested.

- 2026-12: the builder of phase 2 prints the named places and those it could match in
  Wikidata. That list, on a first real place, was a ready proposal for question 2.
- 2026-12: `init` after copying a starter is safe (it touches nothing that exists); copying
  a starter over an initialised project is safe too as long as the starter has no
  `BRIEF.md`. Either order works.
- 2026-12, Óbidos (Portugal), global tier: the builder resolved the town name to the main
  square on the first try. The `square` viewpoint landed in an alley; the church square
  taken from `pois` made a sheet a visitor would recognise. With nobody to answer, the
  town itself, the landmarks and the audience stood as assumed, the realism bar as
  `needs-human`, and the work went on to phase 3 without waiting.
