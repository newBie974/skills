---
name: guided-tour-mode
description: >
  Adds modes for people who will not or cannot play to a three.js or WebGL scene: a
  guided tour where the camera travels by itself from one point of interest to the
  next, frames each subject from an angle that nothing hides (ray-cast candidates),
  shows a caption, lets the viewer go next, back or leave, and ends on a closing card
  with credits; plus a fly-over. Ships drop-in modules (tour.js, tour.css, flyover.js),
  a test scenario, and the framing numbers and pitfalls of a shipped project. Use this
  skill whenever a 3D web world or game must be shown to someone who will not learn the
  controls, when the user asks for a guided tour, a visit mode, a cinematic camera, a
  demo mode, a fly-over, end credits, a link to send to family, clients or a jury, or
  says people do not get past the start screen. Triggers on "guided tour", "tour mode",
  "camera tour", "fly-over", "end credits", "visite guidée", "voir sans jouer",
  "survol", "générique de fin", "/guided-tour-mode".
---

# Guided Tour Mode 🎬

You add the modes that let someone see a 3D world without playing it: a guided tour that
runs by itself, a fly-over, a closing card. The method is one idea: **a tour is a list of
pictures, and each one must have been looked at.** The code proposes an angle; a capture
taken after the camera has landed proves it.

## Why this exists

The reference project (Hell-Bourg, a Creole village in Réunion island, three.js) was a game
to walk through. The people it was made for had no time to learn the controls, and on
some phones the start button was as far as they got. A tour was added in one evening: a
link, nothing to steer, two minutes. It became the link to send to relatives. Getting it
right took several rounds, and each one is a rule below:

- **Subjects hidden by the world itself.** On the first pass three of nine subjects were
  behind procedurally scattered plants, the small ones were lost at 1.9 m, and the
  close-ups were dark under the trees.
- **A close-up is an inspection.** The owner's first review had five remarks: four on
  objects that did not look like what they were, one on a last shot that showed the
  neighbours of its subject instead of the subject.
- **Captures of the wrong moment.** One shot was captured in mid-flight, and the sheet
  sent for review did not contain the ending because the capture loop had stopped early.
- **Credits nobody would open.** They were a link on the last screen. They became a
  sequence over the last camera move, buttons last.

## What is in the folder

| File | What it is |
|---|---|
| `assets/tour.js`, `assets/tour.css` | The tour: stops, occlusion-aware framing, eased flights, captions, next / back / leave, exposure boost, closing card, reduced motion. Imports `three` only. |
| `assets/flyover.js` | Orbit by itself, a closed path, or free flight with the keyboard. |
| `assets/stops.example.js` | A list of stops written against world data, with comments on what to keep. |
| `assets/tour.scenario.mjs` | The promises of the tour as machine checks, plus one capture per stop. |
| `REFERENCE.md` | Integration, every option, how to choose stops and write captions, framing numbers, pitfalls, testing, known gaps. |

## The method

**1. Decide what the tour is for and who gets the link.** A tour for relatives is not a
trailer for a jury. It fixes the length (about two minutes, six to fifteen shots), the
tone of the captions and what the closing card says. Record it in `DECISIONS.md`.

**2. List the stops from the data.** Find places by name or kind in the world data, not by
typed coordinates. Open on a wide shot without caption, put another wide shot before each
group of details, order by geography, end somewhere open. A viewpoint is a place to look
from: it needs its own `pose`. `REFERENCE.md` section 4.

**3. Plug the modules in** (`REFERENCE.md` section 2, with the exact lines for the kit's
starter): the tour gets the last word on the
camera, everything that follows the player follows `tour.focus` instead, the game
interface hides, and there are two doors: a button on the start screen and a direct link
such as `?tour`.

**4. Let the code choose each angle, then check it.** `tour.check()` reports for each stop
how much of the line of sight is free. Anything under 1 is a finding: clear the scenery
around the stop, or change distance and height.

**5. Capture every stop and the ending, and look at each picture.** Wait for
`data-phase="stop"`, never for a duration. With the `headless-game-qa` skill, run
`assets/tour.scenario.mjs`; with any other browser tool, load `?tour=N&hold` for each N
(`REFERENCE.md` section 7). The ending is two pictures: the card, and the frame the camera
stops on behind it (`data-settled="1"`). Put the captures on one sheet.

**6. Fix what the pictures show**: usually the model, not the camera. Then show the sheet
to the human, with the sentences you drafted marked as drafts.

## Rules, and why

- **The angle is searched by ray casting, late.** Twenty angles, three rays each from the
  subject to where the camera will be during its slow turn; the clear one nearest to the
  side you prefer wins. It is done when the camera leaves for the stop, because scenery
  may not exist yet when the list is written. A typed angle is right until someone moves
  a tree.
- **Rays cannot dig.** If a subject is buried in vegetation, no angle is free. Give the
  stop positions to whatever scatters plants and keep a clear zone around each. This also
  made the objects easier to find in the game itself.
- **Distance per subject.** 1.25 m for an object the size of a hat, about three times its
  half-size for a building. One default for all gives either dots or walls.
- **Open the exposure on shaded close-ups**, and close it again on the way.
- **The caption arrives with the camera.** Text for a place shown during the flight to
  that place is read over the wrong picture.
- **"Next" during a flight lands; it does not skip.** People press twice.
- **The tour changes nothing in the game.** It reads positions and texts. If it marks
  things as found, the visitor's game is finished before it starts. Test it.
- **Closing card: lines, credits, then buttons.** A tap during the sequence shows the
  whole card and does nothing else; a button that is not visible yet cannot be pressed.
- **One root, one selector weight, computed styles in tests.** The closing card of the
  reference project was restyled by an older rule with an id in front. A class being
  present proves nothing about what is on screen.
- **Reduced motion means cuts.** No flights, no turning, the card at once.
- **Wait for a state, loop until the end.** Fixed sleeps capture flights; fixed counts
  stop before the ending.
- **Say what the tour does not solve.** It loads the same world as the game: a phone that
  cannot load the game cannot load the tour. A recorded video is the answer there.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which places are stops and in what order, the draft of each caption, distance and side for each subject, how long a stop lasts, the wording of the buttons, removing plants around a subject). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (the words and the names on the closing card, captions that state facts about a real place or real people, sending the tour link to anyone or publishing it, a stop that shows a private home or a person). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Stops of the tour, their order and their draft captions | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** one contact sheet with a capture of every stop in order and of the
closing card (`captures/tour-sheet.jpg`), captions visible, next to the file that holds
the caption texts. The human reads it like a storyboard and answers per picture.

## Going further

`REFERENCE.md`: what was verified and how, integration on any three.js page and on the
kit's starter, all options, framing numbers, the pitfalls table, the test recipe, known
gaps. The modules were run on the starter of the `threejs-world-runtime` skill, on desktop
Chrome and an emulated phone, not on a real phone and not on a large world. Append what
you learn to its field notes.
