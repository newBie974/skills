---
name: real-place-world-data
description: >
  Turns a real place (a name, or lat/lon plus an extent in metres) into a
  game-ready world data folder built from open data: relief, building footprints
  with heights and roofs, roads, walls, water, named places and, where they exist,
  orthophoto tiles, trees and vegetation masks, all in local metres. Ships the
  builder, a validator that draws a top-down preview, and the format spec a
  loader can be written from. France gets measured LiDAR quality from IGN;
  anywhere else uses OpenStreetMap and open elevation tiles, and every value
  says whether it is measured or guessed. Use this skill whenever the
  user wants a game, 3D scene or simulation set in a real village, town or
  landscape, asks for a heightmap, terrain or building data of a real location, or
  says their world does not look like the real place. Triggers on "real place",
  "recreate my village in 3D", "world data", "real terrain heightmap", "OSM
  buildings", "données IGN", "reconstruire un vrai village",
  "/real-place-world-data".
---

# Real Place World Data 🗺️

You turn a real place into a folder a game can load: the ground, every building, the
streets, the names. The method is one idea: **measure, never invent, and label every
guess.** A player who knows the place forgives low detail. They do not forgive a house
that is not there.

## Why this exists

The first build of the reference project (Hell-Bourg, a Creole village in Réunion island)
took its buildings from OpenStreetMap alone, the obvious source. The owner, who knows the
village, walked through it and said: houses are missing, and I do not recognise the
streets. OpenStreetMap had mapped the centre and stopped. The national topographic base had
955 buildings in the same area, 221 of them nowhere in OSM. And the streets looked wrong
until the road was carved into the relief, because a raw ground model tilts a road
sideways on a slope.

Nothing in the data said so. A world with a fifth of its houses missing validates, loads
and renders. Only a person, or a second source, can tell. So this skill does three things a
download script does not: it merges every open source the place has, it writes down where
each value comes from, and it draws the one picture on which a human sees in ten seconds
whether this is their village.

## The pipeline

`scripts/` next to this file. Python 3.9+ with numpy, Pillow and scipy; `curl` if present.

**1. `build_world.py`: place in, folder out**

```bash
python3 scripts/build_world.py --place "Gordes, France" --width 400 --height 400 \
  --out world --cache .world-cache
```

`--lat --lon` instead of `--place` when you know the point. It picks a tier by itself:
`ign` in France (ground at 1 m, building heights and trees measured by laser, orthophotos),
`global` everywhere else (OpenStreetMap + 10 to 30 m relief, no orthophoto). About 40
seconds and 2 to 7 MB for 400 × 400 m; a rerun from the cache takes a second. The extent is
rounded up to a multiple of the 200 m tile: 500 × 500 needs `--tile 250`, or it becomes 600.

**2. `check_world.py`: validate and look**

```bash
python3 scripts/check_world.py world --preview captures/world-preview.png --landmarks
```

It checks the folder against the format, draws the preview and prints a link to a map of the
same spot. **Open the preview and look at it before anything is built on this data.** Three
things to read on it:

- **the place**: the names are the ones you meant, and the red cross (the centre) is where
  it should be. Off by some metres? Rebuild with `--shift-east` and `--shift-south`, in
  metres as read on the scale bar;
- **the frame**: the footprints over the orthophoto sit on the roofs. A mirrored or rotated
  village still looks like a village, and this is where it shows. Without orthophoto
  (`global` tier) the `--landmarks` line does that job: it compares the landmarks with the
  coordinates Wikidata holds for them. Too few landmarks to conclude: compare a river, a
  shore or the main street with the map link;
- **the guesses**: grey-brown buildings have a measured height, blue ones a tagged one,
  **orange is a guess**.

**3. `read_world.mjs`: prove a loader can read it** (optional, Node 22+)

```bash
node scripts/read_world.mjs world
```

A reader written from the spec alone, which re-reads the stored altitudes. Use it as the
starting point of your loader, and as the test when you write your own.

## The rules that make it work

**The format is a contract, so change the data by rebuilding.** [WORLD-FORMAT.md](WORLD-FORMAT.md)
fixes the frame (x east, z south, y up, metres, origin at the centre), every file and every
field. Loaders are written against it. Hand-editing `buildings.json` to fix one house makes
a folder no rebuild can reproduce: fix the source (OpenStreetMap accepts edits) or keep the
correction in your own file next to the world.

**Guesses stay labelled all the way to the screen.** Every building carries `hsrc`. In the
`global` tier most heights are defaults by building type, about 3 m too low on average in
the test village. That is fine for a game and wrong for a caption: never let a text or a UI
state a height, a date or a count that the data marks as a default. When the defaults are
plainly wrong for the place (an old centre of three-storey houses comes out at 4.5 m),
retune them with `--default-height` and log it: a better guess is still labelled a guess.

**What is missing is reported, not filled.** No procedural houses where the map is empty,
no invented mountains on the horizon, no trees scattered by the builder. The far relief is
real relief from the same sources. When a place has less data, the folder has less in it
and `meta.json` says so; making it look lush is the runtime's choice, in the open.

**Start small.** 400 × 400 m is a village centre and builds in under a minute. Get the
centre and the tier right on the preview, then widen. Above about 2 km use `--cell 2`.

**Credits are part of the data.** The builder writes `ATTRIBUTION.md` and `meta.sources`
with the lines this build owes. Carry them to the credits screen: the licences require it,
and the lines differ from one place to the next.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (the point a place name resolved to, the centre and extent of the playable area, the tier `auto` picked, default heights where nothing is measured). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (publishing the world folder, which puts the OpenStreetMap-derived files under ODbL share-alike; adding a source whose licence is not open). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Centre and extent of the playable area | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface: `captures/world-preview.png`.** It is the evidence for D1 and for the
tier. Show it with one sentence on what is measured and what is guessed, and one on what
you saw missing. A resident answers in ten seconds; nobody can answer from a JSON file.
Write the full build command in the `chosen` cell of D1: the folder does not record its
options, and the command is what rebuilds it.

## Working notes

- **This skill stops at the folder.** Making it walkable is the runtime's job, and
  WORLD-FORMAT.md plus `read_world.mjs` are what that job needs.
- **Where things go.** The world folder is served with the game (`public/world` in a Vite
  project). Git-ignore `captures/` and `.world-cache/`. What you learn about the real place
  by looking at it goes to `docs/visual-reference.md`, as text.
- **Iterate offline.** `--offline` rebuilds from the cache whatever does not move, resize or
  resample the world (`--default-height`, `--name`, the `--no-…` switches). Try options
  there instead of asking the services again; they are free and shared.
- **A build that surprises you is usually in [REFERENCE.md](REFERENCE.md)**: how the tier
  is chosen, what each source is worth in metres, the licences, and the pitfalls already
  met (a place name that resolves 5 km away, the border strip, white sea that reads as
  snow, phones running out of memory). Append what you learn to its Field notes.
- **Run on macOS only so far.** Linux should behave the same, Windows is best effort;
  neither was run.
