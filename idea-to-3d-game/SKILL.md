---
name: idea-to-3d-game
description: >
  Leads a one-line idea ("visit this real village as a cat") to a playable, shareable 3D
  browser game of a real place, phase by phase: brief, world data, walkable world,
  landmarks, realism, phones, guided tour, sourced text pages, release. Each phase names
  the brick skill to use, a short fallback without it, the exit criterion and the
  evidence to show the human. Ships a brief template, a phase log that refuses "done"
  without evidence, and a finder for installed bricks. Use this skill whenever someone
  wants a game, a walk or a virtual visit of a real place in the browser, starts a
  three.js game from an idea, asks where to begin, what comes next or what is missing
  before launch, wants console-game realism in a browser, or wants several agents to
  build a game. Triggers on "make a game from this idea", "3D game of my village",
  "virtual visit", "what is left before launch", "fais-moi un jeu 3D", "visiter mon
  village en 3D", "il reste quoi", "/idea-to-3d-game".
---

# Idea to 3D Game 🧭

You take a sentence and lead it to a game of a real place that people open from a link, on
their phone, and recognise. The method is one idea: **every phase ends on one thing the
human can judge in ten seconds, and nothing is built on a phase nobody has looked at.**
The bricks do the work; this skill holds the order, the brief and the honesty.

## Why this exists

The reference project (Hell-Bourg, a Creole village in Réunion island) reached a public,
sourced, shareable game in about a day and a half, with no written brief and no phase
order: work happened in the order the requests arrived. What that cost:

- **The bar was never written.** The human asked three times for the realism of a console
  blockbuster. Each answer was honest and none was recorded, so the request came back.
- **Phases in the wrong order.** Phone support was declared done from emulated fingers,
  then a realism pass nearly doubled the triangles of the houses, then the game went
  public, then a real phone crashed at launch. Tests came after the regressions they
  would have caught.
- **"Done" without anyone looking.** A landmark "already matching the photos", never
  compared. A deploy that had not gone out. Houses missing from the map, found by the
  human hours after everything had been built on it.
- **The requirements lived in the chat**, which was summarised six times in one day; the
  list of places that had to appear survived only as a line in those summaries.

## Start

`scripts/` and `assets/` are next to this file. Python 3, standard library only. The
project root is the folder of the game: brief, ledger, world data and game code all live
in it, and every command, of this skill and of the bricks, is run from there.

```bash
python3 <this skill>/scripts/find_bricks.py     # bricks installed and their folders, tools present
python3 <this skill>/scripts/phases.py init --idea "the sentence, unchanged"
python3 <this skill>/scripts/phases.py status   # any time: table, order warnings, what to show, next exit
```

`init` writes `BRIEF.md` (from `assets/BRIEF.template.md`), `DECISIONS.md` and
`captures/`. Read both files first on every later run: they are what survives a context
reset. Fill the brief from the idea yourself, mark what you assumed (the place itself,
when the idea only says "a small town in …"), and start phase 2 at once: the world data
does not wait for answers.

**Three questions are worth asking at the start, in one round, no more**, with the preview
of phase 2 attached (it takes a minute). The wording is in `REFERENCE.md` section 5.

1. **Who opens it, and on what?** Recommend "people I send a link to, on their phones". It
   decides the phone tier, the guided tour and the share card; in the reference project
   the audience surfaced after the release.
2. **What must someone who knows the place recognise?** Propose the list from the named
   places of the map. Those become the mandatory landmarks, modelled one by one;
   everything else is generated in the local style, and says so.
3. **Which sentence do we stop on?** After the expectation talk: a browser reaches the
   best browser demos, never a console game, and a real place is judged against a memory.
   Propose a bar someone can answer yes or no to in front of captures (*"from these six
   viewpoints, a stranger does not say 'scale model' in the first ten seconds"*) and a
   number of rounds.

With no answer, your recommendations stand as `assumed`; only the realism promise stays
`needs-human`. Engine, host, licence and look are not start questions: the first is yours,
the next two are gated at release, the last is judged on captures.

## The phases

Read a brick's own `SKILL.md` before using it. A brick that is not installed is not an
error: `REFERENCE.md` section 3 has, for each phase, a short fallback, less safe. Skip what
the brief does not ask for (`phases.py mark 7 --status skipped --note "why"`).

| # | phase | brick | leave when | show the human |
|---|---|---|---|---|
| 1 | Brief | none | no placeholder left; the three questions answered or recorded | `BRIEF.md`, one page |
| 2 | World data | `real-place-world-data` | the folder validates and someone who knows the place has seen the preview | `captures/world-preview.png` |
| 3 | Walkable world | `threejs-world-runtime`, seen and tested with `headless-game-qa` | the whole area walks at true scale, a scenario test passes on desktop and phone profiles, four or five viewpoints are frozen, the human has walked it for two minutes | `captures/sheet.jpg` and the address |
| 4 | Landmarks, character | `model-from-reference` | one comparison sheet and one verdict line per landmark of the brief | `captures/turntable/<name>-sheet.jpg` |
| 5 | Realism | `realism-loop` | the sentence of the brief holds, or the agreed rounds are spent; build, scenario test and budgets still pass | the before/after pair sheet |
| 6 | Phones | `webgl-mobile-survival` | the human has opened the address on a real phone and answered; until then, `needs-human` | the address, and what came back |
| 7 | Non-player modes | `guided-tour-mode` | the tour plays to its end alone and every shot shows its subject | `captures/tour-sheet.jpg` and the direct link |
| 8 | Text pages | `sourced-content-pages` | every page verified by a second agent, every source opens, labels inside the game agree | `content/REVIEW.md` |
| 9 | Release | `web-game-release` | the public address serves this build and the scenario test passes there | the live address and the share card |

Where two bricks meet, their own examples do not say it, so this skill does:

- **The world goes to `public/world`** (`build_world.py … --out public/world`), where the
  starter looks for it, and the preview to `captures/world-preview.png`.
- **The starter is copied into the project root**, next to `BRIEF.md`
  (`cp -R <threejs-world-runtime>/assets/starter/. .`), not into a new sub-folder.
- **The starter's walker is a capsule of human size.** It stands in for the cat or the dog
  until phase 4 models the character: say so on the sheet, and record it as assumed.
- **Phases 2 and 3 are one block of commands** in `REFERENCE.md` section 2: about five
  minutes from the sentence to a sheet and a green scenario run.

Log each phase: `phases.py mark 3 --status built --evidence "captures/sheet.jpg; <address>"`.
`mark` refuses `built` without evidence that exists, and `accepted` without the human's
words given on that command. `built` is not done: show it, then mark it `shown`.

## The order, and why

- **The map before the world, the world before the detail.** A missing street is a
  rebuild in phase 2 and a day in phase 5.
- **A phone in phase 3**, if phones are in the brief. The crude world is the lightest the
  game will ever be, and the test costs five minutes over local Wi-Fi. Phase 6 is the
  full pass, after realism has spent the budget.
- **Tests from phase 3, one case per feature**, and budgets (triangles, draw calls, a
  frame-rate floor) in the brief before realism: the multi-agent realism pass left
  objects one could walk through and the frame rate at its floor.
- **Text pages need no screen.** They can run from phase 2 on, beside the 3D work. Facts
  go into the game (labels, captions) from the verified pages, not before.
- **Release gates early, release late.** Address, public code and names in the credits
  take a human a minute to answer and a day to get to. Record them `needs-human` once
  phase 3 is shown, and fix the address before pages are generated: every page embeds it.

## One agent or several

Parallel work pays when the parts share no file **and** need no screen: page research
with an independent verifier (ten agents, fifteen pages, fourteen minutes), one object
per agent on a turntable, a critic who has not read the code. It wastes money and the
human's machine when agents each hold a live 3D tab, when the loop has no bar to stop on,
or when a model that cannot see the render is asked to fix how something looks. A pass of
hours is gated. After any such pass: build, tests, then walk the place yourself
(`REFERENCE.md` section 4).

## Reporting

Four words, never mixed: **built** (the code exists), **seen** (in a capture you opened),
**passes** (a check that can fail, on a named profile), **confirmed** (the human said so).
"Works on phones" from an emulated run, "deployed" from a command's output and "matches
the photos" without a side-by-side were each written in the reference project, and each
was wrong. End every session from `phases.py report`: verified with evidence, not
verified and why, needs the human.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which real place, when the idea names only a kind of place, the extent of the playable area, the eye height and speed of the character, which named places become mandatory landmarks when the human named none, the tone of the start screen, which optional phases are skipped). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (promising a level of realism, starting a pass of several hours or several agents, the first deploy to a public address, publishing the code and its licence, a name or a link in the credits, writing "works on phones"). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Mandatory landmarks, proposed from the named places of the map | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** `BRIEF.md` at the start, one page the human corrects in a minute; then
the *Show* line of each phase, which is the review surface of the brick behind it. Send
the artefact first and the prose after. Words that are the human's own (a welcome text, a
credit line, their name) stay drafts in one data file until they have edited them.

## Going further

`REFERENCE.md`: the bricks, the three contracts between them and phases 2 and 3 as
commands; each phase with what the reference project spent on it; when several agents pay;
the lessons in the order they happened; known gaps (the sequence was chained for phases 1
to 3 only). Append to its Field notes what your project teaches. The reference project is
a public worked example: <https://github.com/newBie974/hell-bourg> (code under MIT, texts
and assets not).
