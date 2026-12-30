---
name: model-from-reference
description: >
  Builds a recognisable 3D landmark, object or character in three.js code, without modelling software, from
  reference photos that are looked at and never copied: observation sheet, block-out, silhouette check from
  canonical views, detail and materials, captures compared beside the references, second opinion, iterate.
  Ships a turntable page, a script that shoots the canonical views side by side, a geometry kit (lathe,
  extrude, loft, sculpt, canvas textures, instancing) and an observation-sheet template. Use it
  whenever the user wants a real building, monument, statue, vehicle, prop, plant or animal modelled in code,
  says a model "doesn't look like the real one", looks blocky, faceted or low-poly, is not recognisable,
  should be "closer to the photo", or asks whether photos may be used. Triggers on "model this from photos",
  "procedural model", "make it look like the real church", "ça ne ressemble pas", "modélise-le toi-même",
  "plus proche de la photo", "/model-from-reference".
---

# Model From Reference 🗿

You build a real thing (a landmark, an object, a character) as three.js geometry written in code, from reference
pictures you look at and never copy. The method is one idea: **the outline carries recognition, so get the black
silhouette named before you spend a triangle on detail, and never say "it matches" without the model and the
reference side by side.**

## Why this exists

During a "go over everything" pass on the reference project (Hell-Bourg, a Creole village in Réunion island), the
church was reported as "already conforming to the photos" and only its roof colour was changed. No comparison had
been made. The human's next message: it does not look like the real one, and the stained glass and the cross are
missing. Two rebuilds followed.

The same thing happened at every scale. Fountains were "hexagonal". Statues were stacks of boxes. A plate of pasta
was not pasta, a heap of lentils was not lentils. A second model, given exact dimensions, improved every detail of
an object and pushed its outline toward a box. Each time the cure was the same three acts: write down what the
pictures show, judge the outline alone, put the capture beside the reference. And each time, doing them inside the
full game cost two minutes per reload. So this skill ships a turntable: one model, alone, in fixed views, in seconds.

## The loop

1. **Observe, in writing.** Copy `assets/reference-sheet.template.md` into `docs/visual-reference.md` and fill
   it: sources and how far to trust each, proportions as ratios, the three features that make it recognisable,
   the view people know it from and the view the player will have, colours, what must not be copied. Save no
   picture in the project. With no picture at all, only someone's description, the loop is the same: their words
   are the source (mark **[D]**), every gap you fill is **[I]** and an Assumed decision, step 5 reads "not
   compared", and the sheet goes to the person who knows the real thing.
2. **Block out.** Two to five plain volumes in a module that exports `build()` and `meta` (height, features,
   guides, play distance: see `assets/example/pineapple.js`). Shoot it:

   ```bash
   # from the project root: three is found in its node_modules, captures land in its captures/ (git-ignore it).
   # The model and every file it imports must sit under that root (--root DIR when the guess is wrong).
   node <this-skill>/scripts/turntable_shots.mjs src/props/fountain.js      # --help lists the options
   ```

   Open `captures/turntable/fountain-silhouette.jpg`. Do the ratios land on the guides? Would a stranger name it?
3. **Give the outline its real parts.** Add only what changes the silhouette: leaves, legs, handles, an
   overhanging roof, a spire. Re-shoot until the black shape names itself from the front, the side and the
   three-quarter views.
4. **Detail and materials.** Relief where the outline or the light needs it, drawn textures for the rest, colours
   from the sheet. Copy `assets/modelkit.js` into the project for the building blocks; REFERENCE.md section 4
   says which to use when.
5. **Compare beside the references.** `--ref side=<photo> --ref 30,10=<photo>` writes `<name>-compare.jpg`, each
   photo next to the model from the same angle. Write one verdict line in the sheet (matches, still wrong, next
   change), fix the largest difference, shoot again.
6. **Get a second opinion.** Show the silhouette sheet to someone, or some model, that was not told what it is;
   then ask for a review. Role prompts are in REFERENCE.md section 8.
7. **Put it in the game.** Check contact with the ground, size next to the player, colour in sun and in shade,
   triangles and draw calls on the low tier. Capture it from where the player stands.

Stop when the remaining differences do not show in the sheet's "as played" tile, and list them: that list is part
of the delivery.

The script serves the page and drives a system Chrome by itself. If you have a browser tool you prefer, run it with
`--serve` and shoot the printed address; if the project has a dev server, copy `assets/turntable/` into the
project and pass `--url`. With no browser at all, the method still holds: sheet, block-out, parts, detail.

## Rules, and why

**Write before you build.** A model made from a memory of photos drifts toward the generic version of the thing.
Ratios, counts and a profile written as numbers do not drift, and they give the next agent something to check.
Mark each statement observed, seen on one picture, described, or inferred: when the model looks wrong, the inferred ones
are the first suspects.

**Silhouette before detail.** People name things from their outline, at a glance. The bundled example was a
bottle with a stopper at block-out, with every ratio correct, because its crown was one closed volume; separate
leaves fixed it before any texture existed. Detail added to a wrong outline is detail you will redo.

**Never claim a likeness you have not put side by side.** "Matches the photos" is a measurement, and the
comparison sheet is the instrument. Without it, say "not compared yet".

**Name three features, outline features first.** They go in `meta.features` and are printed on the sheet, so a
missing one is a fact rather than an impression. The church lacked two of its three.

**Shoot the view the player has.** The reference project polished its cat's face and profile; the first capture
in the game showed the hindquarters, "almost a cube", which is what a third-person player looks at all day.
Add that camera to `meta.views`.

**Round things get enough sides, and real edges.** A basin with six sides is a hexagon to everyone. `lathe()`
picks the side count from the radius, keeps the surface smooth around the axis and hard only where the profile
really turns: lip, inner wall and bevel are what make an object look turned. When the real thing is a polygon (an
octagonal basin, a square pillar), say so with `faceted: true`, or the eight sides melt into a soft drum.

**Small things need a cue, a context and some exaggeration.** Under about 30 cm, shape alone rarely reads at game
distance. Model the unit correctly (a lentil is a flattened disc, not a ball), put it in what holds it (a plate, a
sack, a vase), enlarge it by 1.2 to 2, and bring the camera to it when it matters.

**After two failed rounds, change the subject.** A rose bush stayed ugly twice; a bouquet in a vase worked at
once. Ask what the scene has to say and pick an object that says it and that code can make.

**Iterate on the turntable, verify in the game.** The turntable is neutral so that shape can be judged. Colour
cannot: stone picked from photos came out nearly black under the game's light, and cream walls turned khaki in
shade. The game's light, tone mapping and camera have the last word.

**Looked at, never copied.** No reference picture in the repository, none used as a texture, no logo, name,
plate or inscription, a copyrighted artwork evoked and credited rather than reproduced, a downloaded asset only
with its licence recorded. The comparison sheet contains the photos: it stays in git-ignored `captures/`.
REFERENCE.md section 9 has the full line.

**Call it what it is.** A reconstruction from photos, not a survey. When asked for "identical", answer with the
list of what still differs.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which side is the front when no photo shows it, colours estimated by eye, which three features carry recognition, how much a small object is enlarged to read at play distance). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (downloading a third-party model, texture or modelling tool; reproducing a logo, a name, a licence plate, a person's likeness or a copyrighted artwork; using a photo as a texture; sending code or captures to another vendor's model). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Which gable of the church holds the entrance (no photo shows it) | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface:** `captures/turntable/<name>-sheet.jpg`. One image: the object from seven views, beside a
figure for scale, at its true size on the player's screen, with the three features it must show and any warning
printed next to it. The human knows the real thing; ten seconds on that sheet tells them whether it is the one.
If they have the references at hand, `<name>-compare.jpg` is the same judgement made easier.

## Going further

- `REFERENCE.md`: the turntable and its options, `modelkit.js`, geometry recipes, what makes a thing
  recognisable, landmarks, the character chapter (sculpt, rig, gait, fur, eyes), second-opinion prompts, the
  copyright line, a worked example, what was verified and how, known gaps. Append to its Field notes what you learn.
- Sibling bricks, each optional: `headless-game-qa` shoots the object in the running game (this skill's script
  uses its browser driver when present), `real-place-world-data` gives footprints and heights for landmarks,
  `realism-loop` runs the wider critique of a scene, `decision-ledger` keeps `DECISIONS.md`.
