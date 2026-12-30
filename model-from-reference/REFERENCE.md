# Model from reference — reference

Read the part you need. `SKILL.md` has the loop and the rules; this file has the tools, the recipes and the evidence.

1. [What was verified and how](#1-what-was-verified-and-how)
2. [The turntable](#2-the-turntable)
3. [`modelkit.js`](#3-modelkitjs)
4. [Geometry recipes](#4-geometry-recipes)
5. [What makes a thing recognisable](#5-what-makes-a-thing-recognisable)
6. [Landmarks and buildings](#6-landmarks-and-buildings)
7. [Characters: sculpt, rig, gait, fur, eyes](#7-characters-sculpt-rig-gait-fur-eyes)
8. [Second opinion: roles and prompts](#8-second-opinion-roles-and-prompts)
9. [The copyright line](#9-the-copyright-line)
10. [Worked example: a pineapple](#10-worked-example-a-pineapple)
11. [Known gaps](#11-known-gaps)
12. [Field notes](#12-field-notes)

The method comes from building [Hell-Bourg](https://github.com/newBie974/hell-bourg), a Creole village in Réunion
island, as a browser game: a church, fountains, statues, a cemetery, street furniture and a cat, all in three.js
code, from photos used as a visual model only.

---

## 1. What was verified and how

Everything shipped in this folder was run on macOS with Node 24, three 0.188, Vite 8 and headless Chrome 159.

| What | How it was run | What was seen |
|---|---|---|
| Turntable page, bundled server | `node scripts/turntable_shots.mjs` on the example and on three throwaway models | sheet, silhouette sheet and report written; the lit ground reads close to its authored grey |
| Both browser drivers | default run (sibling `headless-game-qa/scripts/cdp.mjs` found) and `--builtin` | same files from both; no browser process and no profile folder left behind |
| Every canonical view | `--all` | 8 full-frame shots: front, side, back, top, three-quarter, rear, scale, play |
| Beside the references | `--ref 15,8=<photo> --ref 90,3=<photo>` | each photo next to the model from that azimuth and elevation |
| Animated model | a model returning `{ object, update(t) }`, `--times 0,0.35,0.7,1.05` | a strip of four instants, the moving part at four angles |
| Named view from `meta.views` | `--views player` | shot from the given camera |
| Inside a real dev server | Vite 8 project, model in TypeScript, `--url http://127.0.0.1:5262/tools/turntable/index.html?model=/src/props/lamp.ts` | same sheets; the import-map comment is ignored, bare imports resolved by Vite |
| No local three | `--cdn 0.188.0` | page loaded three from the CDN and rendered the same sheet |
| `--tier low` | on the example | 6 576 triangles and 2 draw calls instead of 21 748 and 3 |
| `--serve` | page, kit file, three and model fetched with curl; `..` paths tried | 200 for each; 404 for paths outside the served folders |
| Failures | a module without `build`, a `build` that throws, an unknown option, a missing file | exit 1 with the error and a `-failed.jpg`; exit 2 for bad arguments |
| Sheet warnings | models built wrong on purpose | "not standing on y = 0", "not centred", "height is …, the sheet says …", "flat colour", "play distance assumed", "only N px tall", "meta.features is empty" each appeared when it should |
| `modelkit.js` | every exported function is used by the example or by a throwaway model that was shot | see section 3 |
| The method itself | section 10: one object taken from observation sheet to comparison | the block-out failed the silhouette test, the next step passed it |
| Cold use, from a description only | a second agent, given only this folder, built a village fountain (octagonal basin, square pillar, ball, four spouts, moss) in an empty folder with no `package.json`: block-out, full model, `--all`, a `meta.views` camera, `--tier low`, both drivers | a readable fountain in one session; it found the three faults fixed since (served folder guessed wrong, sizes overstated for turned parts, no way to facet a lathe); no reference comparison, no blind naming |

Not re-run for this skill, and said so where they appear: the character chapter (section 7) and the second-opinion
prompts (section 8) describe what was done in the reference project; no code for them ships here.

---

## 2. The turntable

`assets/turntable/` is a page that shows one model, alone, on neutral ground under neutral light, from fixed
views. It exists because iterating inside the game is slow (a reload of the full village took about two minutes on
a loaded machine) and because a game scene hides faults: its light flatters, its camera picks the good side.

### The model module

```js
// any-file.js (or .ts behind a dev server)
export const meta = {
  name: 'fountain',
  height: 1.9,                       // metres, from the observation sheet: the sheet warns when the model disagrees
  features: ['…', '…', '…'],         // the three things a stranger must be able to see; printed on the sheet
  guides: [0.35, 0.8],               // fractions of the height drawn as lines on the front and side views
  playDistance: 8, fov: 50,          // the game's camera when the player meets it
  views: { player: [0.5, 1.2, -3, 0, 0.9, 0] },   // extra named views: camera x y z, target x y z
};
export function build({ THREE, tier }) {            // tier: 'low' | 'medium' | 'high'; may be async
  return object3d;                                  // or { object, update(t) } when it moves
}
```

Conventions: metres, y up, standing on y = 0, centred on x and z, front toward +z. A model built at its world
position (far from the origin) is still framed; the sheet says it is not centred and keeps its own ground height.

### Three ways to shoot it

- **Bundled script** (needs only Node 22+ and a Chrome-family browser):
  `node <this-skill>/scripts/turntable_shots.mjs path/to/model.js`, run from the project root — serves the page,
  the model's project folder and `three` from the nearest `node_modules`, writes into `captures/turntable/`.
  `--help` lists everything.
- **Your own browser tool**: `node scripts/turntable_shots.mjs path/to/model.js --serve`, open the printed address,
  add `&view=sheet`, `&silhouette`, `&auto`, and take the screenshots with whatever you have.
- **Inside the project's dev server**: copy `assets/turntable/` into the project (for example `tools/turntable/`),
  open `/tools/turntable/index.html?model=/src/props/fountain.js`. The model then shares the game's modules,
  TypeScript and aliases. Shoot it with `--url <that address>`, or with any capture tool.

If the `headless-game-qa` brick is installed next to this one, the script drives the browser through its `cdp.mjs`
(more robust start-up, error collection); otherwise it uses a small built-in DevTools client. `--driver FILE`
points at a copy elsewhere, `--builtin` forces the built-in one.

### URL parameters

| Parameter | Effect |
|---|---|
| `model=/path.js` | module to show; without it, the bundled example |
| `view=` | `sheet` (default), `front`, `side`, `back`, `top`, `three-quarter`, `rear`, `scale`, `play`, a name from `meta.views`, `AZ,EL` in degrees (0,0 is the front; 90,0 the side), `compare`, `strip` |
| `silhouette` | flat black on white, ground hidden; textures with transparency keep their cut-out |
| `ref=VIEW~URL` | repeatable; `view=compare` puts each picture beside the model seen from VIEW |
| `play=8&fov=50&screen=1280x720` | the game's camera, for the "as played" tile |
| `t=0.4` | freeze an animated model at that second |
| `times=0,0.2,0.4&stripView=side` | `view=strip`: the same view at several instants |
| `tone=neutral\|aces\|agx\|linear\|none`, `exposure=1` | match the game's tone mapping before judging colours |
| `low`, `high` | passed to `build()` as `tier`; pixel ratio 1, or up to 3 |
| `auto` | no clock, no orbit controls |

### Reading the sheet

Eight tiles, four by two, or two by four for an object much wider than tall. **Front, side, top** are
orthographic; front and side share one scale: ratios can be measured on them with a ruler,
and the red guides show where the observation sheet says the outline should break. **Three-quarter** and **rear**
are what a person would call "the object". **Scale** stands it beside a 1.75 m person, a 19 cm hand or a 23 mm
coin, whichever fits, on a grid whose cell size is printed. **As played** is drawn pixel for pixel as the game
camera would see it at `playDistance`: if the object is a smudge there, detail is wasted and size is the problem.
An object wider than the tile overflows it: `--views play` shoots the whole game frame.
The last tile prints size, ratios, triangles, draw calls, the three features and the warnings. Sizes are measured
on the vertices of the model, everything included: scattered moss or a falling thread of water widens the box.

The page says `window.__game.ready === true` after two rendered frames, and `window.__game.error` if the model
failed. It also exposes `scene`, `camera`, `renderer`, `model`, `views`, `report`, `setView(name)`,
`setSilhouette(on)`, `setTime(t)` (each returns a promise resolved after a frame) and
`view(px, py, pz, tx, ty, tz)` for a free camera. This is the kit's automation contract, so any capture tool that
speaks it can shoot the turntable.

For a person: click a tile to enlarge it, drag to orbit, Escape to return, `s` toggles the silhouette.

---

## 3. `modelkit.js`

One file, no dependency but `three`. Copy `assets/modelkit.js` into the project's source folder.

| Function | Use |
|---|---|
| `lathe(profile, { segments, crease, ellipse, tile, faceted })` | solid of revolution from `[radius, height]` knots; smooth around the axis, real edges along the profile where it turns by more than `crease` degrees. `faceted: true` with `segments: 8` or `4` gives a true octagon or square: radii then go to the corners (half-width across the flats × `1 / Math.cos(Math.PI / segments)`), and the first corner is on +x (turn by `Math.PI / segments` for a flat side in front) |
| `extrude(outline, height, { base, caps })` | a footprint `[[x, z], …]` pushed up: walls with hard corners, flat caps, texture coordinates in metres |
| `loft(sections, { closed, flip })` | a skin over a row of cross-sections of equal point count |
| `reshape(geometry, fn)` | move every vertex through `fn(x, y, z, u, v)`, rebuild normals: petals, leaves, cloth |
| `sculpt(describe, { cell, blend, grain })` | rounded volumes melted together and carved (`blob`, `limb`, `ring`, `drum`, `{ cut: true }`), meshed; ambient occlusion in vertex colours |
| `triplanar(material, texture, { scale })` | texture by projection, for shapes with no texture coordinates |
| `paint(geometry, colour or fn, matrix)` | a colour per vertex, then move into place |
| `fuse(parts, material)` | many painted parts, one mesh, one draw call |
| `scatter(geometry, material, placements)` | instances, each with its matrix and optional colour |
| `canvasTexture(w, h, draw, { repeat })` | a texture drawn with the 2D canvas |
| `shareNormals(geometry)` | one normal for vertices at the same place: no light seam where a surface wraps |
| `seat(object)` | put it on y = 0, centred |
| `at(x, y, z, rx, ry, rz, sx, sy, sz)` | a matrix |
| `segmentsFor(radius, atLeast)` | sides a round shape needs: under 8 mm 3, 2.5 cm 8, 9 cm 12, 30 cm 16, 80 cm 24, 2 m 32, else 48 |
| `rng(seed)` | repeatable random numbers, so two captures of the same code are the same picture |

Colour trap, met while building the example: `new THREE.Color(0xc79a2e)` and `'#c79a2e'` are read as sRGB, but
`new THREE.Color(r, g, b)` and `setHSL(h, s, l)` are read as linear unless you pass `THREE.SRGBColorSpace` as the
last argument. A tan given as HSL without it came out nearly white.

---

## 4. Geometry recipes

Pick by what the references show, not by habit. Each recipe below carried real objects in the reference project.

**Turned things: lathe.** Fountains, basins, pots, vases, balusters, bollards, lamp posts, bells, sacks with a
rolled rim. Read the profile off a side view as `[radius, height]` knots from the bottom outside, over the lip, and
back down the inside if it is hollow. The rim lip, the inner wall and the small bevels are what make it look
turned rather than extruded: put them in the profile. Round shapes got called "hexagonal" by the human until the
side count followed the radius (`segmentsFor`) and normals were smooth around the axis and hard only at real edges.
The table is tuned for play distance: a 26 cm radius plinth with 16 sides shows its polygon in a close-up and not
at 6 m. For an object the player walks right up to, pass `segments` one step higher. A basin or a pillar that is
really a polygon is the same lathe with `faceted: true`: profile, lip and bevels are kept, each side is flat. With
`tile: 0` the texture runs once around and once along the profile, so one drawn texture can put joints on the
corners, moss at the foot and a tide line inside.

**Footprints and outlines: extrude.** Buildings from a plan, steps, kerbs, slabs, plaques. Keep texture
coordinates in metres so that one tiling texture keeps its real size on every wall: a corrugated sheet whose wave
repeated every 0.36 m instead of 1.12 m was one of the first things a reviewer caught. Windows and doors as
flat opaque quads read as stickers: recess them, even by 8 cm.

**One profile, many parts: loft.** A hull, a vehicle body, a curved roof, a road ribbon. Describe the side outline
as numeric knot lists (nose, screen, roof, tail, belt line, half-widths by height) and cut every part of the body
from that one shared section: shell, glazing, trim and interior then cannot drift apart. This is what fixed one
manufactured object after two rounds where every dimension was right and the outline was still wrong.

**Hand-built assemblies: paint and fuse.** A church, a kiosk, a bench, a statue's plinth: boxes, cylinders, quads
placed by hand in a local frame, each with a vertex colour, merged into one mesh per material. Vary the colour by
height or by a little noise: large surfaces of one flat colour are what makes a hand-built building read as a
cardboard mock-up up close. The turntable counts flat-colour materials for that reason.

**Organic forms: sculpt.** Statues went through three versions in the reference project: stacked boxes and
8-sided cylinders ("outline too crude"), merged spheres and capsules (better, visible joints), then volumes joined
by a smooth union and meshed, with stone applied by projection and darker hollows. That last one reads well from a
distance and is still simplified up close. `cell` sets the finest detail (about two cells) and the cost grows with
its cube: use a coarser cell on the low tier.

**Thin parts: reshape a plane.** Petals, leaves, pages, flags. Subdivide a plane, give it its outline as a width
profile, fold it or cup it, then curl it. A flower that reads as a flower was thirty such petals on a spiral, tight
and upright at the heart, open and curled at the rim, with a drawn petal texture: darker heart, lighter edge, fine
veins. "Green balls" with coloured dots never read as a rose bush.

**Drawn textures: canvas.** Lattices, stained glass, fretwork friezes with transparency, woven cloth, labels,
dirt at the foot of a wall, petal veins. Drawing your own is also what keeps reference photos out of the build.
When relief and colour must agree (scales, bricks, tiles, planks), compute both from one function, as the example
does: the mesh and the texture then never disagree about where a joint is.

**Many small things: scatter.** Grains, studs, gravel, flower heads, leaves. A heap of lentils became readable as
about 300 flattened ellipsoids of 6 × 2.6 × 6 mm with colour variation, in an open sack, next to a sack of a
contrasting kind. Instancing saves draw calls, not triangles: instanced cemetery flowers once added up to two
million triangles before culling. Count them (`report.triangles`).

**Levels of detail.** Take `tier` in `build()`: fewer leaves, a coarser sculpt cell, no instanced tips on `low`.
What the "as played" tile cannot show does not belong on a phone.

---

## 5. What makes a thing recognisable

**Outline first.** People name things from their outline, at a glance, before colour and long before texture.
Shoot the silhouette sheet at the block-out stage. If a stranger shown that black shape could not name it, no
amount of detail will save it, and detail added now will have to be redone.

**Three features, written down.** Before modelling, name the three features without which it is something else,
outline features first. Put them in `meta.features`: the sheet prints them next to the views, so whoever reviews
knows what to look for and a missing one is a fact, not an impression. The human found a church "not like the
real one" because two such features were absent: the stained glass of the gable and the cross on the ridge.

**Correct dimensions do not give a correct outline.** A second model, briefed with a defect list and true
dimensions, improved every detail of one object and pushed its outline too far toward a box. It was fixed only by
a numeric side profile and by sending the three captures back with the verdict "keep the details, fix the outline".

**The canonical view, and the player's view.** Every object has a view people know it from: a fruit from the side,
a mug with its handle in profile, a building from its entrance. Shoot that one. Then shoot the view the player
really has. A third-person character is seen from behind most of the time: the reference project polished the
cat's face and profile, and the first capture in the game showed hindquarters "angular, almost a cube".

**Small objects need help.** Under about 30 cm, at game distance, shape alone is rarely enough.
- Give a scale cue and a context that does half the naming: pasta on a plate with a pat of butter, grains in a
  sack, flowers in a vase.
- Model the unit correctly, then the heap: elbow pasta is a bent tube, a lentil is a flattened disc. A hundred
  spheres are not lentils.
- Enlarge it. Small scenes were scaled by 1.15 to 1.95 to read from the game camera, and nobody noticed the size.
- Frame it: when the player is meant to look at it, the camera moves to it.

**When it will not read, change the subject.** A rose bush was redone twice and stayed ugly; a bouquet in a vase
worked on the first try. Ask what the scene needs to say and pick the object that says it and that you can make.

**Contact with the world.** An object that floats or sinks by two centimetres is seen at once. Seat it on y = 0,
check it on sloped ground in the game, and give it a contact shadow if the engine's shadows are soft or absent.

**Colour is judged in the game's light.** Stone picked from photos came out nearly black in the game, red roofs
came out washed-out pink, cream walls turned khaki in shade until a sky light was added. The turntable is neutral
on purpose; it tells you about shape. Check colour in the game, in sun and in shade, with the game's tone mapping
(`tone=`, `exposure=` bring the turntable closer).

**Say what it is.** "Strictly identical" was asked once. The true answer is "a reconstruction from photos, not a
survey", followed by the list of what still differs. Keep that list in section 8 of the observation sheet.

---

## 6. Landmarks and buildings

A generated town gives every building the same grammar. A landmark is the exception, built by hand:

1. **Write it down first**, from the ground up, as a comment at the top of the module and in the observation
   sheet: plan, walls, openings, roof, the signature features, the colours. If you cannot write it, you cannot
   build it.
2. **Take the plan from data, the elevation from photos.** Footprint and orientation come from open map data or
   an aerial image; heights and details come from street-level pictures, as ratios against doors and people.
3. **Record what the photos do not show** as an Assumed decision: which side holds the entrance, what the back
   looks like. The church was built with "entrance on the car-park side, stained glass on the opposite gable" as
   a stated assumption for the human to correct.
4. **Build in a local frame** (along the nave, up, across) and place the whole by one matrix. Replace the
   generated building with the same identifier, and give the new one its own collision shapes: keep those coarse.
5. **Compare from the photo's viewpoint**: `--ref AZ,EL=<photo>`, one pair per photo.

The church took two rebuilds after the first claim that it "already matched the photos", a claim made without a
side-by-side. The second rebuild added the corner porch, the gallery on flared posts, the white frame with its
four lattices, the frieze and the cross on its base. What remained: large painted surfaces still flat up close.

---

## 7. Characters: sculpt, rig, gait, fur, eyes

What follows was done in the reference project on its player character, a cat. It was not re-run for this skill
and no code for it ships here: read it as a list of what to check and in which order.

**Start from a rigged model only with its licence recorded.** The base was a CC BY 4.0 rigged model (32 joints,
six clips). Its folder kept title, author, licence, source page, file link, checksum, rig description, units, axes
and the credit line. Downloading one is a Gated decision.

**Measure it against the real animal before touching it.** The base had a torso 8 cm wide for 51 cm of length, a
ball head wider than the body, kitten eyes (25 × 22 mm on a 99 mm head; an adult is nearer 17 × 13 mm), ears of
3.7 cm instead of 5, a 22 mm nose instead of 12 to 13, whiskers three times too thick. Each number came from a
turntable-style capture and a reference figure. Real size: about 25 cm at the shoulder.

**Sculpt by zone on the rest pose.** Group the skin weights by bone into zones (head, ear, neck, chest, spine,
hips, tail, upper and lower legs, paws) and displace the rest-pose vertices zone by zone: widen the chest, flatten
the skull, lengthen the ears. Then recompute smooth normals, sharing them across the vertices doubled at texture
seams (`shareNormals` does that). Paint the coat in vertex colours.

**Check the gait before the fur.** The supplied clips had strides three times too short for the game's speeds:
the paws slid. Each leg was given a computed path with two-bone inverse kinematics: a planted foot moves back at
exactly ground speed, cadence and the share of the cycle spent on the ground follow speed (1.3 steps per second
at rest to 4.8 at a run; 72 % of the cycle on the ground at a slow walk, 25 % at a full run), footfall order measured on
the original clips, the pose restored before each update so corrections do not pile up, feet following the real
ground. The strip (`--times`, `--strip-view side`) is the tool for this: planted feet must stay put between frames.

**Fur as shells, when the tier allows.** Fourteen shells, 8.5 mm long, with a length and a combing direction per
vertex, strands never thinner than about 1.5 pixels on screen, switched off on the low tier.

**Eyes are geometry.** Larger sunk globes with lids moulded on them, a drawn iris, a slit pupil that opens in
shade, a reflection layer, a blink. A character is looked at in the eyes first.

**Then look from where the player looks.** Rear three-quarter, at play distance, moving.

---

## 8. Second opinion: roles and prompts

A model that built a thing sees what it meant to build. Get one other pair of eyes before saying "done". Four
roles; one agent can play them in turn, or hand each to a subagent or to another vendor's model if you have one.
Sending code or captures to an outside service on the human's account is a Gated decision.

**Observer** — writes the observation sheet and nothing else.

> Fill `assets/reference-sheet.template.md` for <subject> from these sources: <links>. Text only: save no picture.
> Mark every statement [O], [P], [D] or [I]. Give proportions as ratios read on the pictures, name the three features
> without which it would be something else (outline first), list what no picture shows, and what must not be
> copied. Do not write any code.

**Modeller** — builds from the sheet, never from memory of the pictures.

> Build <subject> as a module exporting `build()` and `meta`, from the observation sheet at <path>. Work in this
> order and shoot the turntable at each step: block-out of two to five volumes; the parts that carry the outline;
> then relief, materials and colour. Own only <file>. Constraints: no new dependency, no downloaded asset, no
> logo or name, keep the existing interface and collisions, stay under <N> triangles. After each capture add one
> line to section 8 of the sheet: what matches, what is still wrong, next change. Stop when the remaining
> differences do not show in the "as played" tile, and list them.

**Blind namer** — sees one image, knows nothing.

> You are shown one image with no context. In one line: what is this object? Then: what three things made you say
> so, and what else could it be? Do not ask questions.

Give it the silhouette sheet first, the lit sheet second. A wrong name at the silhouette stage is the cheapest
bug report there is. The namer must not have seen the task, the file names or `meta.features`: crop the last tile.

**Art reviewer** — the prompt that worked in the reference project, generalised.

> You are a senior 3D environment and technical artist reviewing a browser game built in three.js code. The asset
> is <file>; captures are <paths> (current state, shot on the turntable and in the game); the observation sheet is
> <path>. Read your previous review first (<path>) and do not redo it.
> The owner's complaints, in priority order: <1 …> <2 …> <3 …>.
> For round shapes check the side count against on-screen size, smooth normals on curves and hard edges only where
> real, true profiles with lip, inner wall and bevels. For surfaces check texture scale in metres, repetition,
> flat-colour parts, missing recesses, tint variation, dirt where it would gather. For a character check contact
> with the ground, animation speed against ground speed, real size. If the model itself is the limit, say so
> precisely.
> Edit only <file>. No new dependency, no downloaded asset, no logo, no commit. Keep interfaces and collisions.
> Run the build. Deliver a dated review: a table of location (file:line), concrete problem, fix made; a table of
> what remains with a proposed fix; and end with what you could not verify visually.

What to expect from it. A code agent run non-interactively usually cannot open a browser: it reviews source, not
pixels, and must say so (the review in the reference project ended with exactly that paragraph). So attach the
current captures, give real dimensions, back up the file first, and when it returns, shoot the turntable yourself
and send the captures back with a verdict in one line. Its strength is the checklist kind of defect: side counts,
texture scale, flat colours, lamps lit in daylight. Its weakness is the outline: see section 5.

The optional split for a larger job: one Observer, then one Modeller per object in parallel (each owns one file),
then one Blind namer and one Art reviewer over all the sheets, then the Modellers again with the verdicts.

---

## 9. The copyright line

References are looked at. They are never copied into the project.

- **No reference picture is saved in the repository**, and none becomes a texture. Observations go to
  `docs/visual-reference.md` as text with links. Captures and comparison sheets go to `captures/`, git-ignored:
  the comparison sheet contains the photos and must not be committed or published.
- **Textures are drawn or computed** (`canvasTexture`), or come from a source whose licence is recorded.
- **No logos, brand names, licence plates or shop signs** you did not write. Shop names come from open map data
  when they are facts about the place; invented brands are not added.
- **No names, faces or inscriptions of people.** Graves and plaques stay blank.
- **A work still under copyright is evoked, not reproduced**: say "evokes the work of <artist>" in the credits,
  and ask the human first. A simplified statue is on the safe side by construction; an exact replica is not.
- **A downloaded model or texture keeps its papers**: licence, author, source link, checksum, credit line in a
  README next to the file, and a line in the credits. Downloading one is Gated.
- **Credits say how it was made**: "landmarks modelled by hand from photographs used as visual reference".

This is a working rule for an agent, not legal advice. When a case is not obviously on the safe side, it is Gated.

---

## 10. Worked example: a pineapple

`assets/example/pineapple.js`, taken through the method for this skill. Four freely licensed photographs were
looked at in a scratch folder; none is in this folder.

**Observation sheet (extract).** Body height / width 1.21 to 1.31 **[P]**; crown about as tall as the body (0.95
to 1.3) **[P]**; the outline breaks at 0.52 of the height; 6 to 7 eyes visible across the front, so about 13
around, in about 11 staggered rows **[P]**; real height about 0.30 m **[I]**. Three features: a barrel body under
a spiky crown as tall as the body; a diamond lattice of eyes, each with a dry pointed bract; a crown made of
stiff, pointed, channelled leaves. Canonical view: from the side, upright.

**Block-out.** A lathe for the body, a second lathe for the crown, 504 triangles. On the silhouette sheet the body
stopped on the 0.52 guide, the ratios were right, and the object was a bottle with a stopper. The crown as one
closed volume removes feature 1: "spiky". Verdict: build the crown from separate leaves before any detail.

**Outline with real parts.** 52 leaves, each a reshaped plane, on a golden-angle spiral, short and spread at the
bottom, long and upright inside. The silhouette sheet now names itself from the front, the side and both
three-quarter views, and not from the top: the top view is a lumpy disc, which is why the canonical view matters.

**Detail.** One function gives, for any point of the skin, the relief and the colour of the lattice; the mesh is
displaced by it and the 1024 × 512 texture is computed from it. 130 small instanced cones carry the bract tips
onto the outline. 21 748 triangles, 3 draw calls; `tier: 'low'` gives 6 576 and 2.

**Beside the references.** First comparison: crown 1.45 times wider than the body where the photos show 0.9 to
1.3 (it read as a palm), leaves too dark, skin lemon instead of gold, bracts nearly white. The turntable also
warned "height is 30.9 cm, the observation sheet says 30 cm". Fixed in that order: spread, colours, colour space
of the bract tint, crown length.

**Where it stopped, and what is still wrong.** Eyes too regular and too clean, skin too uniform, leaves without
serration or dusty streaks, shoulders slightly wide. At 2.5 m the fruit is 93 pixels tall and none of that shows:
the "as played" tile is the stop rule.

---

## 11. Known gaps

- **Linux and Windows were not run.** The script looks for Chrome, Chromium, Edge and Brave in the usual places on
  both and uses nothing specific to macOS, but only macOS with Chrome 159 was tested. Windows is best effort.
- **Other three versions were not run.** The page uses `NeutralToneMapping`, `scene.environmentIntensity` and
  `three/addons/` paths: three r163 or newer. Only 0.188 was tested.
- **The interactive side of the page** (click a tile, orbit, `s`, Escape) was exercised with scripted events in
  headless Chrome and answered correctly. No person has used it by hand.
- **No blind naming test was run** on the example: there was no second agent or person to show the sheet to. The
  claim "the silhouette names itself" is the author's own reading.
- **Section 7 (characters) and the prompts of section 8** report what was done and used in the reference project.
  They were not re-run here. No rig, gait, fur or eye code ships with this skill.
- **`sculpt()` is a compact rewrite** of the technique, tested on one small figure. It is not the reference
  project's sculpting module, and it was not tried on a full statue or under a tight triangle budget.
- **`lathe(..., { faceted: true })` was run on one model** (an 8-sided basin and a 4-sided pillar), not with
  `ellipse`, where its normals are approximate.
- **Working from a spoken description was tried once.** The result contains every part that was described; nobody
  who knows the real object has looked at it.
- **The full-frame perspective views frame a low, wide object loosely** (it fills about a third of the width).
- **The turntable does not measure likeness.** It makes the comparison possible and warns about a few measurable
  faults; whether the thing looks right is still a judgement, the agent's first and the human's last.
- **Models written in TypeScript, or importing through aliases,** need the project's dev server (`--url`); the
  bundled server serves files as they are.
- **Skinned characters from a downloaded file** were not loaded on the turntable. `build()` may be async and
  return `{ object, update }`, which was tested with a simple moving part only.

## 12. Field notes

Append what you learn, dated, one or two lines each: what you tried, what you saw, what you would do next time.

- 2026-12-30 — Chrome 159 does not write a `DevToolsActivePort` file when a fixed debugging port is given; it
  only announces the port on stderr. The built-in driver reads stderr.
- 2026-12-30 — A dev server started in a folder whose `node_modules` is a symlink to another project writes its
  dependency cache into that other project. Set the cache folder (`cacheDir` in Vite) inside your own folder first.
- 2026-12-30 — A paint function testing `y > a && y < b` coloured nothing on a lathe: every vertex sits exactly
  on a knot. Colour by knot index, or leave a margin.
- 2026-12-30 — Moss as instanced cushions sized 3 to 8 cm and spread 7 cm from a wall read as lettuce leaves on
  the sheet. Half the size, darker, tight against the stone, and most of the moss drawn in the wall's texture.
- 2026-12-30 — A block-out of basin, pillar and ball read as a memorial on a slab. Water and spouts are what make
  a fountain: for an object defined by what it does, the working part belongs to the outline step.
