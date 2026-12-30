# Three.js World Runtime: reference

From the starter to a place people believe. Read the section of the subsystem you are about
to touch, not the whole file.

1. [The starter, file by file](#1-the-starter-file-by-file)
2. [Conventions everything relies on](#2-conventions-everything-relies-on)
3. [From starter to believable, in the order that pays](#3-from-starter-to-believable-in-the-order-that-pays)
   light · ground · roads · buildings · walls and furniture · vegetation · far relief and
   air · player and collisions · HUD and minimap · audio · loading, tiers and phones
4. [Open assets and their licences](#4-open-assets-and-their-licences)
5. [Frame rate: budgets and how to measure](#5-frame-rate-budgets-and-how-to-measure)
6. [What was verified, and how](#6-what-was-verified-and-how)
7. [Known gaps](#7-known-gaps)
8. [Field notes](#8-field-notes)

## 1. The starter, file by file

`assets/starter/` is a Vite project with one dependency, three.js. About 730 lines of
JavaScript in nine modules, each readable in one sitting.

| File | What it does | What it leaves out on purpose |
|---|---|---|
| `src/world.js` | Loads a world folder (`WORLD-FORMAT.md`), decodes the height grids, gives `heightAt(x, z)`, `normalAt`, `inPlay`. Detects a missing file even when the server answers 200 with `index.html`. | The three masks and the points of interest are not read. |
| `src/mesher.js` | Accumulates faces into one geometry per material, with a colour per vertex. Each face is given the direction it must look at; the winding is fixed there. | No texture coordinates. |
| `src/collide.js` | Walls as vertical segments in an 8 m grid: `resolve` pushes a disc out, `sight` tells how far a ray goes before a wall or the ground. | No surface to walk on above the ground (bridges, steps, roofs). |
| `src/terrain.js` | One mesh per tile with a skirt, orthophoto tile as texture or a slope tint when there is none; the far rings with a hole in the middle. Returns `{ group, loaded }`. | No level of detail, no near-ground detail, nothing done to the photograph. |
| `src/buildings.js` | Walls from the footprint, one roof per footprint (flat, gable, hip, shed), a collider per wall edge. Two draw calls for the whole town. | No openings, no textures, one roof even on an L-shaped footprint. |
| `src/scenery.js` | Roads, paths and streams as ribbons laid on the ground, lakes as flat sheets, walls and hedges as upright sheets with colliders, trees as two instanced meshes with solid trunks. | No kerbs, no junction geometry, no species. |
| `src/player.js` | Keyboard, mouse and touch; a capsule that walks, runs, slows uphill, stops at walls and at the edge; a camera on a spring that stays out of walls and above the ground. | No jump, no animation. |
| `src/automation.js` | The automation contract: URL parameters and `window.__game`. | |
| `src/main.js` | Boot order, quality tier, light, shadows, air, start screen, street name, credits, the loop. | No post-processing, no sound, no minimap. |

URL parameters: `?auto` skips the start screen; `?at=x,z,heading` starts there; `?low` and
`?high` force the tier (default: low when the main pointer is a finger); `?world=folder/`
loads another folder than `world/`, so one server shows several places.

`window.__game`: `ready` (true once a frame of the finished world was drawn), `scene`,
`camera`, `renderer`, `world`, `col`, `low`, `started`, `player.place(x, z, heading)` with
`player.x`, `.z`, `.heading`, `.camYaw`, `view(px, py, pz, tx, ty, tz)` for a free camera
(`view()` gives it back), `fps`, `stats()` (draw calls, triangles, textures, pixel ratio),
`contextLost`. These hooks open the game to anyone with a console. That is fine for a walk;
for a game with scores, strip them from the production build.

`npm run build` writes `dist/` with relative URLs, world folder included: any static host
serves it from any path. `NOHMR=1 npm run dev` starts a dev server that does not reload the
page when a file changes: use it for captures while files are being edited.

`scripts/views.py <world folder>` writes the first set of fixed viewpoints as a list
(`at` for the player, `view` for the free camera). It reads the height grids, so its cameras
are above the ground of that place: `street` (the default start), `square` (the road vertex
with the most buildings within 40 m), `buildings` (35 degrees above the densest built spot,
from the side where the ground is lowest), `overhead`, and `far` when there is a ring.

`assets/walk.scenario.mjs` states what the starter promises as fifteen checks per profile
(start screen, walking, a wall that stops you, the edge, deep link, tier, missing world).
It finds its places in the world data of the page, so it runs unchanged on any world. It is
written for the scenario runner of the `headless-game-qa` skill; without that runner it is
the list of things to check by hand.

## 2. Conventions everything relies on

- **One frame.** x east, z south, y up, metres, origin at the centre of the playable area,
  as in the data. No scaling, no recentring: a coordinate read in `features.json` is a
  coordinate in the scene, and `?at=` takes the same numbers.
- **Heading** in radians: 0 faces south (+z), π/2 east, π north. Forward is
  `(sin h, cos h)`. It is written next to the code that uses it, because every tool that
  places the player depends on it.
- **`world.heightAt` is the only ground.** The player, the camera, the ribbons, the foot of
  every wall and tree ask it. The day you reshape the ground (section 3.2), reshape what
  `heightAt` returns and everything follows; shape only the mesh and feet sink or float.
- **Few meshes.** Everything static of one material goes into one geometry (`Mesher`), and
  everything repeated into one `InstancedMesh`. The starter draws a 300-building town in
  under 25 draw calls. Draw calls, far more than triangles, are what a phone cannot afford.
- **Static means static.** `matrixAutoUpdate = false` on what never moves.
- **Colliders are separate from what is drawn.** A wall you see and a wall that stops you
  are added by the same loop, as two different things. Anything solid you add later needs
  its own `col.addSegment`: looking solid does not make it solid.
- **One boolean for the tier**, `low`, decided once at boot and passed down.
- **The start screen covers the build.** `main.js` awaits a frame between stages so the
  status line is painted and the browser can free memory between two large allocations.

## 3. From starter to believable, in the order that pays

The worked example is Hell-Bourg, a Creole village in Réunion island, built with the same
data format (less its village-specific parts) and three.js 0.188:
<https://github.com/newBie974/hell-bourg> (runtime under `web/src/`, comments in French).
Its source code is under the MIT licence; its texts and its third-party assets are not.
Read the file named in each section, take the idea, write your own: that code is tuned to
one village, and the files named below add up to about 6 700 lines. It is the destination,
not a dependency.

Each section says where the starter stands, what the reference project ended with, the
file to read, and what went wrong on the way. The order is the one in which the work paid:
light changes every later judgement, the ground and the roads are what a walker looks at
most, and sound and menus only matter once the place holds up.

Before styling anything, write down what the real place looks like, from photographs and
street-level imagery, in `docs/visual-reference.md`: roof pitches and materials, wall
colours, what a plot boundary is made of, what grows in gardens. A default taken from the
data ("gable, 3 m eaves, grey roof") is a placeholder. The reference project kept such a
file and went back to it at every step.

### 3.1 Light and colour

**Starter.** A directional sun (3.2) and a hemisphere light (1.3), AgX tone mapping, one
2048² shadow map over 100 m that follows the player in whole texels, soft edges through
`shadow.radius`. The sun sits in the south-west, or the north-west south of the equator.

**The reference project ended with** sun 8, hemisphere 0.55, environment 0.3; a custom
tone curve (AgX, then contrast 0.5, saturation 1.18, exposure 0.9); a 4096² shadow map
(1024² on phones) over ±85 m (±60 m), snapped to the texel grid, refreshed every second
frame when the player moves and every fourth when still; ambient occlusion (N8AO, half
resolution, radius 2.2 m, intensity 4, a bluish tint) and SMAA; no post-processing on the
low tier.

**Read** `web/src/world/sky.js`, the post-processing block of `web/src/main.js`.

**Pitfalls met**
- With the sun at 3 and a strong ambient, shade received two thirds of the light of a sunlit
  wall and the whole village looked flat. Outdoors a sunlit wall receives several times the
  light of a wall in shade: when yours differ by a third, raise the sun and lower the sky.
- ACES tone mapping washed red roofs to pink. AgX with a little contrast and saturation
  put back kept them red.
- The shadow pass was half the cost of a frame: hence `shadow.autoUpdate = false` and a
  refresh every few frames.
- Bloom was added, then removed: it put a halo around everything bright.
- Ambient occlusion is what glues walls to the ground. Without it, add at least a dark
  band at the foot of walls.
- In three 0.188 `PCFSoftShadowMap` is gone (deprecated since r186: it warns and falls back):
  use `PCFShadowMap` with `shadow.radius`. `THREE.Clock` is deprecated since r183.

### 3.2 The ground near the feet

**Starter.** The orthophoto stretched over the relief, one vertex per metre. At 20 cm per
pixel it is a blur under the feet, with the shadows and the roofs of the day of the flight
baked in. Without imagery: a tint by slope and altitude.

**The reference project ended with**
- a near-ground material: ten tiling ground textures in one array texture (grass, asphalt,
  concrete, earth, gravel, forest floor, mossy rock…), chosen per pixel from `surface.png`
  and `veg.png` plus noise, fading to the orthophoto between 45 and 260 m;
- the orthophoto regraded at load: baked lighting flattened, yellow greens pulled towards
  a deep green, roofs replaced by a ground colour under the 3D buildings (`built.png`);
- the relief reshaped at load from exact distances to road axes and footprints: roads flat
  across with a short bank, steps with a bounded slope, a terrace at the median level under
  each house with a flat metre around it; nothing moves within 12 m of the border;
- two levels of detail per tile (1 m, then 5 m beyond 330 m), a skirt around each tile, and
  each cell cut along the diagonal that best follows the slope.

**Read** `web/src/world/terrain.js`, `web/src/assets.js`.

**Pitfalls met**
- Banks came out as rows of teeth. Two cures, both needed: cut each cell along its flatter
  diagonal (the starter does), and decide "road or verge" from a distance field
  interpolated between samples, not from a mask read per cell.
- Textures looked like plastic until roughness and occlusion maps were used and all
  textures were brought to the same metres-per-repeat.
- A sports field was classified as concrete by the surface mask. It was corrected in the
  runtime, at load. An exception written in code with its reason beats an edit of the data,
  which the next rebuild would undo.
- Hiding the ground and the roads did not raise the frame rate: they were never the cost.
  Measure before optimising the thing that merely looks big.

### 3.3 Roads and paths

**Starter.** Each way is a ribbon laid 5 to 8 cm above the ground, a vertex every 1.5 m
along and about every metre across, lit as if level, coloured by surface class. On each
side the ribbon ends where the ground turns into a bank. Bridges are straight spans
between their two ends; tunnels are skipped.

**The reference project ended with** centre lines smoothed (Chaikin), the carriageway
meshed in bands that follow the ground, kerbs and pavements interrupted at side streets
with dropped kerbs, wear drawn in world space (patches, cracks, manhole covers), a centre
line and zebra crossings at the `highway:crossing` points, concrete paths, real steps with
risers of at most 19 cm, dead ends detected, and the road surface registered as the
surface the player walks on.

**Read** `web/src/world/roads.js`.

**Pitfalls met**
- Roads "looked weird": the carriageway faces were turned downwards, so they were
  invisible from above and only the grey painted on the ground showed, with a green fringe.
  The first diagnosis (road a few centimetres under the ground) was wrong and cost a pass.
  This is why `Mesher` takes the direction a face must look at.
- Once the road was a real surface, feet sank 8 cm into it: the player still walked on the
  ground under it. Whatever the player sees as the floor must be what `heightAt`, or a
  platform in the colliders, returns.
- Roads only looked right once the relief was carved for them: level across, long profile
  smoothed over about 16 m.
- **The ground under a road is less flat than the format suggests.** Measured on two world
  folders built by the kit (Gordes, France, and Hallstatt, Austria): away from buildings,
  the ground at a quarter of the width is within 1 cm of the centre line, but at the nominal
  edge it is already 9 to 11 cm off (median) and 30 cm at the ninth decile; beside
  buildings, where house terraces overlap the street, the median at the edge is 30 to 46 cm
  and one station in ten is off by 2 m. Footways, steps and pedestrian streets are not
  conditioned at all. A full-width ribbon with a vertex on each edge was swallowed by the
  ground on about half its length in both places, and hardly at all on the synthetic
  sample. Hence the ribbon that follows the ground and stops at the bank.
- A dense old town gives narrow ribbons: that is the data saying the street is narrower
  than the default width of its class.

### 3.4 Buildings

**Starter.** Walls from 60 cm under the lowest ground point up to the eave, one roof over
the bounding rectangle of the footprint in the frame of its ridge, a seeded wall colour,
the roof colour of the data. A gable wider than 11 m becomes a hip, and the rise is kept
within believable pitches whatever the data says.

**The reference project ended with**
- a front for each house: the side facing the nearest road, where the door, the porch and
  the garden gate go;
- openings cut into the walls, with a recessed reveal, frames, shutters, doors, and a small
  atlas of interiors behind the glass;
- roofs by rule: small flat roofs become sheds, wide gables become hips, the rise is
  bounded, measured heights are capped by footprint size (a tree above a roof inflates the
  measurement); L, T and U footprints are cut into rectangles, each with its roof; large
  footprints are split into bodies at most 12 m wide;
- plinths that follow the ground, steps up to the door, porch posts that stop under a beam;
- materials: tiling textures multiplied by the vertex colour, streaks under eaves and
  sills, splashes at the foot of walls, corrugated sheets with rust and faded paint;
- buckets per tile and per material, so that a tile out of view costs nothing;
- overrides by building id for the few landmarks everyone knows;
- a collider per wall and a platform per roof.

**Read** `web/src/world/buildings.js`, `buildings-detail.js`, `buildings-mat.js`.

**Pitfalls met**
- One gable over a large footprint gave a roof as high as the house. Rule above.
- Porch posts rose through the roof on gable fronts until they were stopped under a beam.
- Walls in shade were dark and dull: that was the light balance (3.1), not the walls.
- `hsrc: "default"` is a guess from the building type. In the Hallstatt test world 90 of
  126 heights are guesses. Do not present the skyline as measured, and do not spend a day
  styling façades whose height is invented before a human has looked at one street.
- Roof colours sampled from the orthophoto are pale and close to the walls in a stone
  village: correct to the data, hard to read. Local roof material belongs to the visual
  reference, not to the pixels.

### 3.5 Walls, hedges and street furniture

**Starter.** Walls, fences and hedges as thin upright sheets that follow the ground, with a
default height by kind and a collider.

**The reference project ended with** walls of real thickness that follow the relief, block
on both faces and have a coping one can walk on; a small toolkit shared by all street
furniture: accumulators per tile, instanced models, "what is near this point", a registry
of occupied places so nothing spawns on a road or in front of a door, and two collision
helpers (a solid box, a solid disc).

**Read** `web/src/world/props/kit.js`, `web/src/world/props/walls.js`.

**Pitfalls met**
- Round things came out as hexagons (fountains, pots, posts): too few segments. Use a
  lathe profile and count segments by the size on screen.
- "Objects have no collision": only the surveyed trees were solid. Every plant with a
  trunk over 2.2 m and every piece of furniture was then made solid, and a test walked at
  each object from four directions. Write that test the day you add the second kind of
  object.

### 3.6 Vegetation

**Starter.** The trees of `trees.bin`: a trunk and an ellipsoid crown in two instanced
meshes, coloured from the data, trunks solid. The `global` tier usually brings a handful
of trees, so its hills are bare.

**The reference project ended with**
- the measured trees, then an understory scattered from the canopy channel of `veg.png`,
  hedges along walls and gardens around houses, all through an occupancy grid (nothing on
  roads, in buildings, in front of doors, on furniture);
- full meshes near the camera and baked impostors beyond: 26 m for garden plants, 42 m for
  shrubs, 64 m for trees; small impostors stop at 120 m, shrubs at 300 m;
- impostors baked one per frame after loading, because each bake compiles shaders;
- grass in two layers of tufts, tinted from the orthophoto under them; wind in the vertex
  shader;
- species built from foliage cards: rounded normals, a dark opaque core, alpha mip levels
  made by hand so that coverage holds at a distance, and greens less saturated than
  instinct suggests.

**Read** `web/src/world/vegetation.js`, `web/src/world/flora.js`.

**Pitfalls met**
- The first plants were two crossed quads each and were rejected at once as flat
  cut-outs. Volume comes from many small cards with normals bent outwards.
- Dense vegetation took the frame rate from 60 to between 30 and 46. Impostors and
  distance limits are what kept it playable (48 at the end on the busiest square). This is
  the subsystem to budget first.
- Alpha-tested foliage thins out and sparkles with distance unless the mip levels keep the
  same coverage.
- Trees taken from LiDAR have a place, a height and a crown, not a species: say that the
  species are a choice.

### 3.7 Far relief, sky, air and mist

**Starter.** Each ring drawn outside the previous extent, lowered where it passes under it,
with its image when it has one. A plain sky colour and a linear fog of that same colour
with a very long range. Without imagery, dead-level ground at the level of a lake of the
playable area is painted as that lake going on.

**The reference project ended with** two rings whose image is blurred on steep slopes
(a stretched photograph reads as streaks), shaded by the game's own sun, with a grain for
the canopy; a sky dome drawn in a shader with a cloud texture; an HDR image used only for
ambient light and for the sun's direction (512 × 256 on phones); aerial perspective in
place of plain fog (`Fog(air, 200, 20000)` plus a bluish scattering term in the shader);
clouds as sprites hooked behind high ridges.

**Read** `web/src/world/sky.js`, `web/src/world/mist.js`, `buildRing` in
`web/src/world/terrain.js`.

**Pitfalls met**
- The first reaction to the far relief was that the mountains looked snowed in. There was
  no snow: the fog was too dense and too pale and whitened every ridge. Air tints towards
  the sky colour; it never adds white. The comment in the code still says so.
- Decorative mist on slopes read as snow patches too. Mist now lives only behind crests.
- The seam between the playable area and the first ring: the two come from different
  sources. Blend heights over 12 m (the loader does) and hide the rest under a skirt.
- The lake rule is a guess: a field that is dead level and within a metre of the lake's
  altitude would be painted blue. It did not happen on the test worlds.

### 3.8 Player, camera and collisions

**Starter.** A capsule moved relative to the camera, in steps of 15 cm each pushed out of
the walls, slowed on climbs, clamped 2 m inside the edge. A camera on a spring, shortened
by `sight`, kept above the ground, quick to come in and slow to go out; the body is hidden
when the camera is squeezed against it.

**The reference project ended with**
- colliders with a second kind of object, platforms: road surfaces, steps, wall copings
  and roofs register a rectangle with its own height function, and `ground(x, z, y)`
  returns the highest surface reachable from the current height (a step of 32 cm);
- a body tested as three discs from head to tail, an automatic hop over obstacles between
  30 and 95 cm, a jump with 0.12 s of grace after leaving a ledge and 0.15 s of input
  buffer, body pitch and roll from ground probes, one clock for the gait;
- a camera that comes back behind the player when they walk without touching the mouse;
- on touch screens a stick that appears under the left thumb (left 42 % of the screen),
  look by dragging anywhere else, pinch to zoom.

**Read** `web/src/world/collide.js`, `web/src/player/cat.js` (the player is a cat),
`web/src/input.js`.

**Pitfalls met**
- At full speed the player went through walls: one large step per frame. Sub-steps, and a
  cap on the frame time (the starter has both).
- Keys by layout letter break on AZERTY. Use `event.code`.
- In a lane 2 m wide a third-person camera has nowhere to go. The reference world has wide
  streets; Gordes does not. Consider a first-person fallback when `sight` stays short.
- Test teleports run in the human's own browser marked every place as visited in their
  saved game. Give tests their own browser profile, and the game a `?reset`.

### 3.9 HUD and minimap

**Starter.** The name of the nearest named street, top left; the data credits, bottom.

**The reference project ended with** the current place name with hysteresis and a delay
(no flicker at a corner); a list of places to find with distance and direction; a corner
minimap in the manner of open-world games: it turns with the camera, the player stays at
its centre, `ortho_overview.jpg` is the background, ways and water are redrawn on a 2D
canvas twelve times a second, off-map targets become arrows on the rim; a large north-up
map with a cached background; a compass.

**Read** `web/src/ui/hud.js`.

**Pitfalls met**
- On phones the minimap went from 160 to 100 px: it was in the way of the right thumb.
- Redrawing a canvas every frame costs more than it looks. 12 Hz for the map, 4 Hz for
  "has the player reached a place".
- The credits must stay reachable once the start screen is gone.

### 3.10 Audio

**Starter.** None.

**The reference project ended with** the Web Audio API without a library: files fetched as
bytes during loading and decoded only on the Start click, loops made seamless by a
cross-fade, a stream and a bell placed in space, footsteps timed on the gait and chosen by
the surface under the feet, and a synthesised fallback for each sound whose file is
missing.

**Read** `web/src/audio.js`, `web/src/ambiance.js`.

**Pitfalls met**
- Browsers refuse sound before a gesture: the Start button is that gesture. Create or
  resume the audio context in its handler.
- A missing sound file on a dev server is `index.html` with status 200. Check the content
  type before decoding (the world loader of the starter does the same).

### 3.11 Loading, quality tiers and phones

**Starter.** A start screen that covers the build and names each stage; the Enter button
appears when a frame has been drawn. Low tier on touch devices: pixel ratio capped at 1.25
(1.5 otherwise), no shadows, no antialiasing, ground and rings at lower density,
`ortho_low/` and `<ring>_low.jpg` when the world has them.

**The reference project ended with** modules loaded one by one, each exporting
`init(ctx)` and returning `{ update, start }`, with `?no=a,b` to leave some out (the way
to find which one costs); a pause between stages on the low tier; an adaptive pixel ratio
(below 45 frames per second for 2 s, step down 1.5 → 1.25 → 1; back up only after 20 s
above 57); a second, lighter asset folder for phones; a start screen that stops drawing
the 3D scene behind its panel on phones.

**Read** `web/src/main.js`, `assetDir` in `web/src/assets.js`.

**Pitfalls met**
- Phones closed the tab at launch. The peak of memory sent to the GPU was 3.7 GB. A
  decoded texture costs width × height × 4 × 1.33 bytes whatever the file weighs. The
  answer was assets reduced beforehand (from about 90 to about 30 MB on disk) and pauses
  between stages. The emulated phone had shown nothing: only a real one crashes.
- Load time went from over a minute to about 40 s on the full village. People will not
  watch a village assemble: hence a calm full-screen page until the first frame.
- Hot reload redrew the page in the middle of captures while files were being edited:
  `NOHMR=1`.

## 4. Open assets and their licences

| Source | What | Licence | Note |
|---|---|---|---|
| World folder | relief, footprints, roads, imagery | per source, listed in `meta.sources` | The `attribution` lines must be shown to players. The starter shows them on the start screen and in the HUD. Typical: OpenStreetMap (ODbL), national mapping agencies (open licences with attribution). |
| [Poly Haven](https://polyhaven.com/license) | textures, HDR skies, models | CC0 | No attribution required. |
| [ambientCG](https://docs.ambientcg.com/license/) | textures | CC0 | |
| [Freesound](https://freesound.org/help/faq/#licenses) | recordings | per sound: CC0, CC BY or CC BY-NC | Read the licence of each sound. The reference project kept CC0 ones only. |
| three.js, Vite | code | MIT | |
| n8ao, postprocessing | ambient occlusion, effects | CC0-1.0, Zlib | Used by the reference project, not by the starter. |

Keep a `CREDITS.md` next to the assets from the first file you add: asset, source page,
author, licence, what you changed. CC0 does not require it; the next person who wonders
whether a file may ship does. The reference project resized textures to 1024 px JPEG,
packed occlusion, roughness and metalness into one image, decimated models and packed them
as `.glb` with WebP textures: 90 MB of assets, 30 MB in the phone folder, next to a 32 MB
world folder.

Anything that is not CC0 or yours (a model from a marketplace, a font, a photograph of
the place, music) is a Gated decision: licence read, source written down, a yes from the
human.

## 5. Frame rate: budgets and how to measure

**Measure the same way every time.** A fixed viewpoint (`?auto&at=x,z,heading`), the game
alone on a calm machine, a few seconds of settling, then `__game.stats()`. In the reference
project the same scene read 21 to 59 frames per second depending on what else was running;
several agents each keeping a tab on the scene saturated the GPU. One browser at a time,
closed when done.

**Headless browsers cap at the display rate**: 60 means "at least 60", and software
rendering means nothing at all. For headroom, read draw calls and triangles, which do not
depend on the machine, and test on the weakest device you care about.

**Find the cost by removal.** Give each subsystem a switch (`?no=trees,shadows`) and look
at what the frame rate does when it goes. Guessing was wrong twice in the reference
project (the ground was not the cost; the shadow pass was).

What the starter costs, measured at 1280 × 720 on an Apple M2 Pro, headless Chrome 159:

| World | Tier | Draw calls | Triangles per frame | Frames/s |
|---|---|---|---|---|
| sample, 400 m, 58 buildings, 260 trees | high | 18 | 503 000 | 60 (cap) |
| sample | low | 12 | 147 000 | 60 (cap) |
| Gordes, 400 m, 301 buildings, 920 trees, 2 rings with imagery | high | 19 | 795 000 | 60 (cap) |
| Gordes | low | 13 | 278 000 | 60 (cap) |
| Hallstatt, 400 m, 126 buildings, 2 rings | high | 17 | 574 000 | 60 (cap) |
| sample, 800 m, 127 buildings, 1 040 trees, no ring | high | 22 | 422 000 | 60 (cap) |

Triangles include the shadow pass. Every world was ready in under a second from a local
server; a real connection will be dominated by the images.

Where the reference project stood on a desktop: 60 at the start, 37 after the first realism
pass, 30 to 46 with dense vegetation, 48 on the main square at the end, "just above the
threshold, no margin". Its threshold is 45: below it for 2 s, the pixel ratio steps down.

What it settled on, as starting points and not laws: one shadow map, refreshed every few
frames; a pixel ratio of 1.5 at most on desktop and 1.25 on phones; no post-processing on
phones; texture memory counted with the formula of section 3.11 before the first phone
test. The starter's two dozen draw calls leave room. Spend it knowingly: every new
material and every object that is not instanced is one more.

## 6. What was verified, and how

Run on macOS, Node 24, Chrome 159, three 0.188.0, Vite 8.4.6, with the capture and
scenario scripts of the `headless-game-qa` skill.

- `scripts/sample_world.py`: three worlds written (400 m with and without imagery, 800 m
  without a ring). Each passed the validator and the reference reader of the
  `real-place-world-data` skill: valid, 145 to 277 stored altitudes re-read within 0.5 cm,
  no footprint with the wrong orientation.
- The starter on five worlds: the sample, the sample without imagery, the 800 m sample,
  Gordes (France, `ign` tier: orthophoto, LiDAR heights, two rings with imagery) and
  Hallstatt (Austria, `global` tier: no imagery, 6 bridges, 15 tunnels, a lake). Street,
  overhead and far views were captured and looked at for each.
- `assets/walk.scenario.mjs` on those five worlds, desktop and phone profiles: 30 of 30
  checks each time. Three behaviours were then broken on purpose in a copy (wall colliders
  removed, edge clamp removed, `?at` ignored) and the matching checks failed.
- `npm run build`, then the built site through `vite preview`: the Gordes world loaded with
  no page error.
- The first step of `SKILL.md` as written, from a fresh copy of `assets/starter/` (packages
  linked in place of `npm install`): `npm run dev`, one capture, the scenario, 30 of 30.
- A cold run by an agent that had only this folder: the Hallstatt world copied to
  `public/world/`, packages linked as in the first Field note, `npm run dev` on another
  port, the views of `scripts/views.py` captured and looked at on Hallstatt, the sample and
  the 800 m sample without a ring, the scenario 30 of 30 on Hallstatt and on the 800 m
  sample, and a walk measured through the hook (12.8 m in 3 s of W). That run found the
  haze fault of the last Field note.
- The two faults found by running on real places (roads swallowed by uneven ground, the
  lake stopping at the edge of the square) were fixed and are described in 3.3 and 3.7.

## 7. Known gaps

- **`npm install` was not run.** The starter was tested against three 0.188.0 and Vite
  8.4.6 linked from an existing install. `package.json` pins three exactly and Vite to 8.x.
- **No real phone.** The phone profile is an emulation on a desktop GPU: it proves the
  touch controls and the layout, not memory or frame rate. Linux and Windows were not run;
  nothing in the starter or in `sample_world.py` is specific to an operating system.
- **Section 3 is read, not rebuilt.** What the reference project does comes from its code
  and its work journal. None of those subsystems was rebuilt on the starter here. The files
  were read in a local clone; the public links were only checked to answer.
- **Headroom is unknown.** Every measurement hit the 60 frames per second cap. Worlds
  larger than 800 m were not tried; beyond that the ground needs levels of detail.
- **Roofs.** One roof per footprint: an L-shaped house gets a roof over its bounding
  rectangle, which overhangs the inner corner. No dormers, no chimneys.
- **Roads.** No junction geometry, no kerbs. Ribbons narrow where the ground is uneven. A
  bridge is a straight span one cannot walk on: the player stays on the ground below. Only
  one short bridge was looked at closely.
- **Collisions are 2D segments.** No stairs, no walking on a wall or a roof, no jump.
- **Not read by the starter:** `surface.png`, `built.png`, `veg.png`, the points of
  interest, `ortho_overview.jpg`. The `building:colour` tag is read, but no test world had
  one, so that line never ran.
- **Rings without imagery are a plain tint**, and the seam with a photographed playable
  area shows from above.
- **The third-person camera is poor in lanes narrower than about 3 m.** In a dense old
  centre the default start can be such a lane: half the first picture is a wall.
- **`scripts/views.py` is arithmetic, not judgement.** Tried on three worlds. Its `square`
  is a busy road vertex, which may be a back lane; its free cameras clear the ground under
  them but nothing checks that a ridge does not stand between camera and target.

## 8. Field notes

Append what you learn here, dated, one or two lines each: a fault that only showed on real
data, a number you measured, a three.js change that broke something. This section is the
part of the skill that improves with use.

- 2026-12: with no network but another project on the machine that has three and Vite
  installed, link the two packages instead of `npm install`:
  `mkdir -p node_modules/.bin && ln -s <other>/node_modules/three <other>/node_modules/vite node_modules/ && ln -s ../vite/bin/vite.js node_modules/.bin/vite`,
  then `npm run dev` works as written. Do not link the whole `node_modules` folder: each
  dev server then rewrites the other's `node_modules/.vite` dependency cache.
- 2026-12: Vite refuses to start a second dev server in the same project folder ("Found
  another Vite dev process"). One server shows every world through `?world=`.
- 2026-12: `__game.fps` and `stats().fps` read 0 during the first second after loading.
  Wait two seconds before reading a frame rate; draw calls and triangles are right at once.
- 2026-12: a 800 m world with no ring, seen from 960 m above, was a pale blue rectangle:
  fog and the far plane were scaled on the size of the world. `main.js` now sees at least
  2.5 km. Found by the first overhead capture of that world, not by the scenario.
- 2026-12: a bare `chrome --headless --screenshot` fired during loading and showed the start
  screen, whatever the virtual time budget. A capture tool must wait for
  `window.__game.ready`.
- 2026-12: `THREE.LoadingManager` has no public counters; to know when textures are in,
  keep your own promises (see `loaded` in `terrain.js`).
