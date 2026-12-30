---
name: realism-loop
description: >
  Raises the look of a 3D web scene (three.js or any WebGL page) to a bar agreed with the
  human, through a loop that cannot fool itself: critics judge captures, never the code,
  against a written reference of the real place and rank what breaks realism first; owners
  who each hold their own files fix; a verifier re-shoots the same viewpoints, and only a
  before/after pair counts as done. Ships capture, pair-sheet, defect-ledger and
  machine-load scripts, the three role prompts and an optional multi-agent workflow. Use
  this skill whenever someone wants a browser game or 3D scene to look more realistic, less
  like a toy or a scale model, closer to a real place or to a big-budget game, asks to
  polish the graphics or to run a visual critique, and before you promise any level of
  realism in a browser. Triggers on "make it realistic", "it looks fake", "photorealistic",
  "improve the graphics", "plus réaliste", "ça fait jouet", "ça fait maquette",
  "améliorer le rendu", "/realism-loop".
---

# Realism Loop 🔁

You raise the look of a 3D web scene to a bar the human has agreed to, in rounds. Each round:
shoot the same viewpoints, let critics who have not read the code rank what breaks realism
against a written description of the real place, let each owner fix inside its own files, shoot
again. The one idea: **the picture is the only witness.** A defect exists when a capture shows
it and is fixed when the same camera shows it gone; not when the code looks right, not when its
owner says so, not when the critics' list gets shorter.

## Why this exists

The method comes from a loop run on
[Hell-Bourg, a Creole village in Réunion island](https://github.com/newBie974/hell-bourg): six
owners, two critics, 22 agent runs, 3 h 20. The picture improved a great deal; everything around
it went wrong, and each rule below answers one of these:

- The request was the realism of a current big-budget game, "loop until we get there". No browser
  scene gets there, so the loop had no end.
- Round 1's critics returned 47 defects, 12 of them grave. Round 2's returned 45, 12 grave, on a
  visibly better image. A critic fills its list at any level: counting findings never ends a loop.
- Owners wrote 72 requests to each other in free text. 52 reached nobody.
- The owner of the light changed tone mapping while five others were tuning colours through it.
- Six or seven live 3D tabs pushed swap to twice the machine's memory. The human had to say
  twice that their computer was unusable.
- Afterwards the human found the game itself had regressed (objects you walk through, a list of
  places gone). No capture shows that.

## Before the first round

**Agree on the bar.** Say what a browser can honestly reach (the best browser demos: right light,
ground that is not one colour, real sizes, shadows under things, dense planting, materials with
grain) and what it cannot (any wall at arm's length, a AAA game, a photo). Propose a bar that can
be checked: *"from these viewpoints, a stranger does not say 'scale model' in the first ten
seconds"*, a number of rounds, and what is off the table. The script of that talk is in
`REFERENCE.md`, section 2.1. Without an agreed sentence there is nothing to stop on. If nobody can
answer, propose the sentence, record it `needs-human`, and do one round alone at most: its pair
sheet is what the question needs beside it.

**Prepare five things**, each explained in `REFERENCE.md`, section 2 (models in `assets/`):

- `docs/visual-reference.md`: the real place in words, each line marked observed or inferred,
  and what the place does *not* have. Critics judge against it, and nobody invents relief or weather.
- `realism/views.json`: five to nine frozen viewpoints, three or so flagged `must`.
- `realism/owners.json`: who may edit which files. One owner per file; the light first.
- Budgets for triangles, draw calls and frame rate, measured at round 0.
- A server with no hot reload, or every save reloads the page under whoever is looking.

## The loop

Look with your own browser tool if you have one; otherwise `scripts/shots.mjs` drives the system's
Chrome. Every command: `REFERENCE.md`, section 4. The critic, owner and verifier prompts: section 3.

0. **Baseline, once.** Shoot every viewpoint (`shots.mjs --round 0`), build the sheet
   (`pairs.py`), open it. Each frame must show its subject: a camera stuck behind a bench blinds
   every later round. Set the budgets from its numbers (`ledger.py init`).
1. **Critique from the captures.** One sheet per view (`assets/critique-sheet.template.md`),
   filled top to bottom: first glance, then the reference, then eleven categories. `ledger.py add`
   gives each defect an id and an owner; `ledger.py plan` ranks them.
2. **Fix, one owner per set of files.** The light goes first, alone, then stays frozen for the
   round: every colour is judged through it. Each owner looks before touching, fixes the cause,
   shoots again, and checks the opposite defect (in Hell-Bourg "bare gravel" came back as "golf
   green"). What it needs from another owner is a request to an owner key (`ledger.py request`),
   never an edit.
3. **Verify.** Build, the project's own checks, a fresh shoot, the before/after pairs. One verdict
   per defect; `fixed` is refused without the pair that shows it.
4. **Stop or continue** on `ledger.py stop`, and show the human the pair sheet before any prose.

## What breaks realism first

Rank by severity, then in this order: a visible bug; **light and tone mapping**; **the ground
between things**; **scale**; objects that float or cross each other; silhouettes that are still
boxes and spheres; contradictions with the real place; flat materials; repetition; seams;
level-of-detail pops. It is tempting to start with the buildings; the critics in Hell-Bourg put
the ground and the low vegetation well before them. Tells, reasons and a table of techniques with
what each costs in triangles, draw calls and memory: `REFERENCE.md`, sections 5 and 6.

## The rules, and why

- **Captures before code.** A critic who knows what was intended sees the intention. Code review
  finds causes; only the picture says which ones matter.
- **Nothing is done until it is seen**, on the same viewpoint, by a verification that trusts no
  report. Owners report a `not_seen` list; an empty "still imperfect" means nobody looked.
- **Follow defects by id, not by count.** The ledger knows which were targeted and which were
  seen fixed. That ratio, not the length of the next critique, is the progress.
- **One owner per file, requests to a closed list of keys.** Several agents in one folder
  overwrite each other otherwise, and free-text requests vanish.
- **One live 3D instance on the machine at a time**, 1280×720 at most, closed as soon as looked
  at. Critics read files and need none. `loadguard.mjs check` before a round; if it says busy, or
  the human says the machine is slow, stop first and explain after.
- **Count triangles and draw calls during the round**; a frame rate taken while anything else
  renders is noise. Measure it once, alone, at verification.
- **Check what a picture cannot show**: build, tests, collisions on anything new.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which viewpoints are frozen and which are `must`, the hour of the sun, a colour the reference does not give, removing an object that hurts the picture). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (promising a level of realism, starting a pass of several hours or several agents that spends tokens and loads their machine, downloading textures or models, stopping processes or closing tabs you did not open). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Viewpoints the bar is judged on | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface**: the before/after pair sheet, `captures/realism/pairs-<A>-<B>.jpg` (before
round 1, the contact sheet of round 0). One image, every viewpoint, the numbers under each frame.
The human judges it in ten seconds; show it first, then the list of what is still imperfect.

## When to stop

`ledger.py stop` decides the same way every round: **repair first** if the build, the checks or
the budgets broke; **bar reached** when no first-glance defect is open and the verifier puts no must view below the bar;
**budget spent** when the agreed rounds are used; **dry round** when fewer than one targeted
defect in five was seen fixed: the technique, the assets or the bar must change, with the human.

## One agent or several

The loop needs no special tool. Alone, play critic, owner and verifier in turn, and write the
critique to files before opening any source file of the round. With subagents, give the critic and
the verifier to fresh ones. With a Claude Code Workflow runner, `scripts/realism-loop.workflow.js`
runs the same loop from `args`; it was tested against a fake agent only: start with one round.

Stills do not show motion: flicker, popping and the feel of walking through the place are outside
this loop. Read Known gaps (`REFERENCE.md`, section 12) before promising anything, and append what
your run taught to the Field notes after them.
