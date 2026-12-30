# Real place world data — reference

Read this when a build surprises you, when you need a number (how precise is the relief
here?), or before the data leaves the machine (licences). The format of the output folder
is in [WORLD-FORMAT.md](WORLD-FORMAT.md); the options of each script are in its `--help`.

1. [The two tiers](#1-the-two-tiers)
2. [Sources, licences, credit lines](#2-sources-licences-credit-lines)
3. [What precision to expect](#3-what-precision-to-expect)
4. [Projection](#4-projection)
5. [Building heights and roofs](#5-building-heights-and-roofs)
6. [What the builder does to the ground](#6-what-the-builder-does-to-the-ground)
7. [Cache and network](#7-cache-and-network)
8. [Pitfalls already met](#8-pitfalls-already-met)
9. [What was verified, and how](#9-what-was-verified-and-how)
10. [Known gaps](#10-known-gaps)
11. [Field notes](#11-field-notes)

## 1. The two tiers

| | `ign` (France) | `global` (anywhere) |
|---|---|---|
| Ground | LiDAR HD ground model sampled at 1 m; RGE ALTI (1 to 5 m) where LiDAR is not published | Terrarium tiles: 10 to 30 m data in most countries, resampled |
| Building footprints | OpenStreetMap + the BD TOPO buildings OSM misses | OpenStreetMap only |
| Building heights | measured on the LiDAR height model, building by building (BD TOPO wall heights where LiDAR is not published) | OSM `height`, else levels × 3 m, else a default by type |
| Roof shape, ridge direction | measured | OSM `roof:shape` when tagged, else a default |
| Roof colour | sampled on the orthophoto | OSM `roof:colour` when tagged, else a neutral default |
| Orthophoto | 0.25 m per pixel tiles + one image per ring | none |
| Trees | each crown found on the height model | only the trees mapped in OSM |
| Vegetation mask | measured | drawn from OSM land use |
| Roads, walls, water, names | OpenStreetMap | OpenStreetMap |
| Far relief | LiDAR HD (near ring) and RGE ALTI (far ring), real, with orthophoto | Terrarium tiles, real, no image |

`--source auto` asks IGN for the ground at the centre. France answers: the mainland,
Corsica, and the overseas territories that RGE ALTI covers (Réunion and Guadeloupe were
checked). Anywhere else returns no-data and the build goes `global`. Two refinements, both
learnt the hard way:

- IGN elevation spills several kilometres over the borders, in patches, with no LiDAR and
  no imagery. When the centre answers but more than 5 % of the extent is empty and there is no
  LiDAR, `auto` switches to `global`: a coarse world that is uniform beats a patchwork.
- If IGN cannot be reached at all, `auto` prints a warning and builds `global`. For a French
  place that is a silent downgrade: pass `--source ign` to make the build fail instead.

The tier is written in `meta.tier`, and every building says where its height comes from
(`hsrc`). A game that states facts about the place should read those before it does.

## 2. Sources, licences, credit lines

All endpoints are public and need no key. The builder identifies itself with a generic
User-Agent and sends nothing else.

| Source | Endpoint | Used for | Licence | Credit line |
|---|---|---|---|---|
| IGN LiDAR HD (MNT, MNH) | WMS `https://data.geopf.fr/wms-r`, layers `IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.<grid>` and `…_MNH_…`, `<grid>` = `LAMB93` (mainland), `RGR92UTM40S` (Réunion) or `WGS84G` (everywhere) | ground, heights of buildings and trees | Licence Ouverte / Etalab 2.0 | `© IGN - LiDAR HD` |
| IGN RGE ALTI | same WMS, layer `ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES` | ground where LiDAR is missing, far relief | Licence Ouverte 2.0 | `© IGN - RGE ALTI` |
| IGN BD ORTHO | same WMS, layer `ORTHOIMAGERY.ORTHOPHOTOS` | orthophotos, roof and vegetation colours | Licence Ouverte 2.0 | `© IGN - BD ORTHO` |
| IGN BD TOPO | WFS `https://data.geopf.fr/wfs/ows`, type `BDTOPO_V3:batiment` | buildings missing from OSM, wall heights | Licence Ouverte 2.0 | `© IGN - BD TOPO` |
| OpenStreetMap | Overpass API (`overpass-api.de`, then two mirrors) | everything vectorial | ODbL 1.0 | `© OpenStreetMap contributors`, linked to `https://www.openstreetmap.org/copyright` |
| Nominatim | `https://nominatim.openstreetmap.org/search` | `--place` only | ODbL 1.0 (OSM data) | covered by the OSM line |
| Terrain Tiles (Mapzen / Tilezen Joerd, AWS Open Data) | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` | ground and far relief of the `global` tier; gaps of the `ign` tier | one licence per underlying source, attribution required | depends on the tiles used, see below |
| Wikidata | `https://www.wikidata.org/w/api.php` (`wbgetentities`) | `check_world.py --landmarks` only: coordinates to compare with, nothing goes into the world folder | CC0 | none owed |

The builder writes the lines that apply to *this* build in `meta.sources` and in
`ATTRIBUTION.md`. Show them where a player can read them (a credits screen or page).

**Licence Ouverte 2.0** allows any reuse, commercial included, on one condition: name the
source and the date of its last update. `ATTRIBUTION.md` records the day the data was
retrieved.

**ODbL** distinguishes two things, and a web game makes both:

- the game itself is a *produced work*: it needs the credit line, nothing more, and keeps
  its own licence;
- `buildings.json` and `features.json` are a *derivative database*. A web game serves them
  to every browser, which is public use: that database must then be available under ODbL
  as well (share-alike applies to those two files, not to the code or the art).

That is why publishing is a gated decision in SKILL.md: it is a legal commitment, small and
usually fine, but the human takes it. This is a reading of the licence, not legal advice.

**Terrain tiles** are a mosaic of national and global elevation sets. Each tile names its
sources in the HTTP header `x-amz-meta-x-imagery-sources` (`eudem/…tif, gmted/…tif`); the
builder keeps that header in the cache and maps each prefix to the line required by
`https://github.com/tilezen/joerd/blob/master/docs/attribution.md`. Prefixes seen on live
tiles, with the detail they carry:

| Prefix | Where | Detail |
|---|---|---|
| `ned`, `ned13`, `ned_topobathy` | United States | 3 m, 10 m |
| `uk_lidar` | England | 2 m |
| `austria` | Austria | 10 m |
| `kartverket` | Norway | 10 m |
| `nzlinz` | New Zealand | 8 m |
| `pgdc_5m` | Arctic (Iceland, Alaska, Svalbard) | 5 m |
| `geoscience_au` | parts of Australia (seen at Adelaide) | 5 m |
| `mx_lidar` | parts of Mexico | 5 m |
| `nrcan_cdem` | Canada | 20 m |
| `eudem` | Europe and around (seen in Morocco, Greece) | 30 m |
| `srtm` | the rest of the world between 60° N and 56° S (seen in Japan, Mexico) | 30 m |
| `gmted`, `etopo1` | fallback, sea floor | 250 m and coarser |

Tiles stop at zoom 15 (a pixel of 4.8 m × cos latitude); zoom 16 answers 404. A prefix the
table does not know is credited with a link to the attribution page, and `check_world.py`
still passes: add the line to `TERRAIN_SOURCES` in `build_world.py` and note it below.

## 3. What precision to expect

Measured on the same 400 × 400 m (Gordes, a hilltop village above a cliff), building once
per tier and taking the LiDAR tier as the truth:

| | Result |
|---|---|
| Ground, `global` (EU-DEM 30 m) against LiDAR | 7.4 m too high on average, 10.2 m rms, 21 m at the 95th percentile, 35 m at worst (the cliff becomes a slope) |
| Far relief, same comparison | 4.8 m rms on the 2.4 km ring, 6.1 m rms on the 20 km ring |
| Building ridge from BD TOPO wall height + estimated roof | median error 2.2 m, 90 % within 5.3 m (282 buildings) |
| Building ridge from OSM levels × 3 m | median error 1.9 m, 90 % within 4.6 m (56 buildings) |
| Building ridge from the default by type | median error 2.9 m, 90 % within 7.6 m, 2.8 m too low on average (222 buildings) |
| Buildings found | 301 with BD TOPO, 284 from OSM alone |

Smoothing the coarse ground more or less did not change its error (10.13 to 10.19 m rms for
a blur of 0 to 10 m): the error is in the source. In practice:

- **`ign`**: relief, building volumes and tree positions are measurements. A resident
  recognises the streets.
- **`global`**: the street plan is right wherever OSM is good; the ground is a smooth
  version of the truth (terraces, banks, small cliffs are gone); building volumes are
  plausible, not measured. The village reads correctly from above and approximately at eye
  level. Say so to the human before they judge it.

The Hell-Bourg project (`https://github.com/newBie974/hell-bourg`, a Creole village in
Réunion island, 1400 × 1200 m) is the `ign` tier at full size: 1086 buildings, 217 of them
from BD TOPO because OSM stopped at the village centre, and 12 123 trees.

Sizes and times, 400 × 400 m with the default rings: `ign` 6.6 MB, 21 downloads, 37 s;
`global` 2.3 MB, 66 downloads, 39 s. A rebuild from the cache takes one or two seconds.
Size grows with the area: the world folder of the reference project is 32 MB.

## 4. Projection

Local coordinates are UTM on WGS84, shifted to the centre:

```
zone  = floor((lon + 180) / 6) + 1            EPSG:326zz north of the equator, 327zz south
x     = E - E0                                 E0, N0 = UTM of (lat0, lon0)
z     = N0 - N
```

UTM is conformal: angles are true and one metre is one metre to within 0.1 % anywhere in a
zone (`meta.scale`). `-z` points to grid north, which differs from true north by
`meta.trueNorth` (−1.5° at Gordes, +1.0° at Hallstatt, about 2.5° at the edge of a zone at
European latitudes). A place that straddles two zones is still built in the zone of its
centre.

The builder carries its own projection (Krüger series to the third order, a = 6378137,
f = 1/298.257223563, k0 = 0.9996) because it must not depend on a geodesy package:
`utm_forward` and `utm_inverse` in `build_world.py`, 20 lines. Round trip on eight points
around the world: 0.5 mm at worst (0.7 mm on a second set of eight). Against the EPSG:2975
origin of the reference project: 0.07 mm.

To place a GPS position in the game, a runtime does not need the series. This flat
approximation was checked against the full projection on three worlds: 6 mm off at 200 m
from the centre, 15 cm at 1 km, 1.3 m at 3 km, 12 m at 10 km.

```js
const R = 6378137, rad = Math.PI / 180, e2 = 0.00669437999014;
const s = Math.sin(lat0 * rad), w = Math.sqrt(1 - e2 * s * s);
const east  = (lon - lon0) * rad * R / w * Math.cos(lat0 * rad) * meta.scale;
const north = (lat - lat0) * rad * R * (1 - e2) / (w * w * w) * meta.scale;
const t = meta.trueNorth * rad;                  // true north is t clockwise from -z
const x = east * Math.cos(t) + north * Math.sin(t);
const z = east * Math.sin(t) - north * Math.cos(t);
```

IGN serves its layers in the WGS84 UTM zones that cover French territory, so the builder
asks for rasters directly in the local grid and never resamples them itself. Requests are
cut in blocks of 2000 px (`--wms-block`; the service refuses above 5010).

## 5. Building heights and roofs

One chain, best source first; the source that answered is stored in `hsrc`.

| `hsrc` | Rule | Tier |
|---|---|---|
| `lidar` | ridge = 96th percentile of the height model inside the footprint, eave = 18th percentile. Accepted when the ridge is above 1.8 m: below that the laser saw no building. | `ign` |
| `bdtopo` | eave = BD TOPO `hauteur` (height of the walls); ridge = eave + roof rise | `ign` |
| `tag` | ridge = OSM `height`; eave = ridge − roof rise | both |
| `levels` | eave = `building:levels` × 3.0 m; ridge = eave + roof rise | both |
| `default` | by building type, table below | both |

Roof rise = OSM `roof:height` when tagged, else 0.28 × the short side of the footprint
(between 0.8 and 4.5 m), else 0.3 m for a flat roof.

| Class | Building type (OSM `building=`) | Eave | Ridge |
|---|---|---|---|
| `small` | shed, hut, garage, carport, roof, kiosk, cabin, greenhouse, … | 2.4 | 3.0 |
| `house` | house, detached, terrace, residential, bungalow, farm, … | 5.6 | 7.8 |
| `block` | apartments, dormitory, hotel | 12.0 | 13.5 |
| `work` | commercial, retail, office, supermarket | 6.0 | 6.6 |
| `hall` | industrial, warehouse, hangar, sports_hall | 7.0 | 8.5 |
| `church` | church, cathedral, basilica, mosque, temple, synagogue | 9.0 | 14.0 |
| `chapel` | chapel, shrine | 5.0 | 8.0 |
| `civic` | school, hospital, public, civic, train_station, … | 8.0 | 9.5 |
| `barn` | barn, farm_auxiliary, stable, … | 4.5 | 6.8 |
| `other` | anything else, `yes` | 4.5 | 6.2 |

These defaults describe a European village of detached houses. They are the first thing to
retune for another building culture, from the command line so that the skill stays as
installed and the rebuild is reproducible:

```bash
build_world.py … --default-height other=9:11 --default-height house=9:11 --default-height palace=14:16
```

`CLASS=EAVE:RIDGE` takes a class of the table, or an exact OSM `building` value to retune
that value alone (`palace` above). The buildings keep `hsrc: "default"`: a better guess is
still a guess. Log the change as a decision, with the command.

Roof shape, in the `ign` tier, comes from how the height varies inside the footprint: it
falls away from one axis (that axis is the ridge; hip when the ends drop too, gable
otherwise), from neither (shed, or flat under 0.9 m of rise). Elsewhere: `roof:shape`, else
flat for large (over 400 m²), commercial, industrial and small utility buildings, gable for
the rest. Places of worship stay pitched whatever their size. A flat default is the eave of
the table plus 0.3 m.

BD TOPO buildings are added only when at most 12 % of their footprint overlaps an OSM
building; they get ids from 9 000 000 000 up.

## 6. What the builder does to the ground

Raw elevation is not a playable ground. Three corrections, taken from the reference project
where each fixed a visible defect:

1. **Roads are carved.** Along each drivable way the cross-section is made flat and the
   long profile is the ground averaged over about 16 m. A 1 m ground model keeps parked
   cars and kerbs; a 30 m one tilts the road sideways on a slope. The wider road wins at a
   junction; bridges and tunnels are skipped.
2. **Buildings sit on terraces.** The ground under each footprint is levelled to the low
   side of its rim (40th percentile), with a bank of about 3 m. Without it houses on a slope
   float on one side and sink on the other.
3. **The sea is flat.** Both elevation sources include the sea floor (−500 m one kilometre
   off a steep coast). Heights are clamped at 0 unless `--bathymetry`, which you need for
   land below sea level.

Buildings and ways store the ground altitude *after* these corrections.

## 7. Cache and network

- Every download lands in `--cache` (default `./.world-cache`) under a name derived from
  the request itself. Moving the centre by a metre makes new entries: one cache folder can
  serve every place. Keep it out of git and out of the deployed folder.
- A body is checked before it is kept (float count, image signature, JSON key). The
  services answer HTTP 200 with an XML or HTML error page; cached, such a page would break
  every later run.
- Downloads go through `curl` when it exists, through Python otherwise. Python's own HTTPS
  fails on many macOS installs for lack of root certificates.
- `--offline` builds from the cache only and fails on the first miss. With the same cache
  and options every data file comes out identical byte for byte (only the build time in
  `meta.json` and `ATTRIBUTION.md` changes), so it is the way to iterate on options. Options
  that move, resize or resample the world (centre, `--shift-…`, extent, `--tile`, and in
  the `ign` tier `--cell`, `--mask-res`, `--ortho-px`) ask the services again.
- OpenStreetMap changes every day and the cache freezes it. To refresh, delete the `osm-*`
  files of the cache.
- One build is one Nominatim request and one Overpass request; both services have fair-use
  policies. Do not loop over builds without the cache.

## 8. Pitfalls already met

**Houses are missing and nobody notices until a resident looks.** In the reference project
OSM covered the centre of the village and little else. BD TOPO supplied the rest in France.
Elsewhere there is no second source: compare the preview with any map of the place and tell
the human what is missing rather than letting them discover it in 3D.

**A place name is not a point.** A geocoder returns the centroid of the municipality, which
for Hallstatt lies 4.8 km from the village, in the mountains. The builder prefers the
settlement node of the same name and prints the candidates, but only the preview proves the
centre is right: it draws a red cross there. To move it, read the offset on the scale bar and
rebuild with `--shift-east M --shift-south M` (negative for west and north); the builder
prints the `--lat --lon` of the new centre for the decision log.

**A wrong axis looks like a plausible world.** A mirrored or rotated village still has
streets and houses. The proof is the second panel of the preview: the footprints drawn over
the orthophoto must sit on the roofs. In the `global` tier there is no orthophoto, and
`check_world.py --landmarks` stands in: it takes the named places that carry a Wikidata id
(the village node itself is left out, its Wikidata point is the municipality's), projects
their Wikidata coordinates with the flat formula of section 4, not with the builder's code,
and compares. It also tries the seven wrong frames (mirrors, quarter turns, swapped axes):
the verdict is "axes agree" only when the frame as built fits twice better than any of them,
which needs three landmarks or more that are not all in one spot. With fewer, the human
compares a river, a lake shore or a main street with the map link the script prints. What
agreement proves is the frame, not the content: Wikidata coordinates are sometimes copied
from OpenStreetMap, and neither knows which houses are missing.

**An old centre mapped as blocks.** In a dense historic centre OpenStreetMap often draws
one footprint per block, tagged `building=yes` with no height. Each lands in the `other`
class, and over 400 m² gets a flat roof: at Pienza the walled town came out as slabs 4.5 m
high. The preview is all orange there. Retune with `--default-height` (section 5), and tell
the human that the roofscape is not data.

**Just across a border.** IGN answers there with patchy relief and a white orthophoto.
`auto` now falls back to `global`; with `--source ign` forced, a mostly white orthophoto is
dropped and the report warns about the holes.

**White is not snow.** Beyond the coast and beyond the border the orthophoto of a far ring
is blank white, and white ground reads as snow from the playable area. The builder paints
those zones with a flat tint (`orthoBlank` on the ring). In the same spirit, when a horizon
looks wrong, look at the renderer's haze and at blank imagery before touching the relief:
the far relief is real data and must stay so.

**Heights measured by laser include what hangs over the roof.** A small building under a
tree gets the tree's height. The reference runtime caps the eave by building type; a
builder cannot tell a tower from a shed under a cedar.

**The orthophoto is a photograph.** It shows roofs, cars and the shadows of one afternoon.
Around 3D buildings the painted roofs must be hidden (`built.png` exists for that), and tree
detection ignores every height peak above a carriageway (lorries, lamp posts, cables).

**Phones.** A browser tab on a phone dies when decoded textures pile up, and decoded size
has nothing to do with file size (WORLD-FORMAT.md, section 11). Hence the reduced copies and
the 2048 px limit of the ring images. Raising `--ortho-px` or `--ring-ortho-px` is a
decision for the runtime's memory budget, not for sharpness alone.

**Overpass mirrors go down.** During the verification two of the three answered HTTP 504
with an HTML page. The builder tries them in order and checks that the answer is OSM JSON.
When all fail, wait: do not swap in another data source.

**Multipolygons.** A lake or a large building is often a relation, not a way. They are
converted to one closed way per outer ring, with a negative id. Inner rings (islands,
courtyards) are dropped.

## 9. What was verified, and how

Everything below was run for this skill, on macOS, Python 3.11 with numpy, Pillow and
scipy, Node 24, in December 2026. The syntax of both Python scripts was also parsed by a
Python 3.9 interpreter; that machine had no numpy, so 3.9 did not run them.

- **Two real builds.** Gordes, France (`ign`, 400 × 400 m): 301 buildings (295 heights
  measured), 116 ways, 920 trees, two rings, valid with no warning. Hallstatt, Austria
  (`global`): 126 buildings, 104 ways, a lake from a multipolygon, tunnels, valid with the
  expected warning (71 % default heights). Both previews were looked at.
- **Alignment.** Footprints and road centre lines drawn over a full-resolution orthophoto
  tile of Gordes sit on the roofs and the roads.
- **Against the reference project.** A 400 × 400 m build at the centre of Hell-Bourg
  compared with the project's own data: same origin, ground identical to 0.15 m rms, 334 of
  370 buildings with the same id, 329 identical footprints, 328 same roof shape.
- **The format is sufficient.** `scripts/read_world.mjs` was written from WORLD-FORMAT.md
  alone. On eight folders (six at first, then Pienza and a 500 m Gordes) it finds the
  altitudes stored with roads and points of interest to within 1.4 cm, for a tolerance of
  2 cm, every footprint with the stated orientation, every `g`/`gmax` on the grid.
- **The validator catches breakage.** Six folders broken on purpose (truncated grid, missing
  key, reversed footprint, missing mask, missing ring, missing tile) each fail with the right
  message.
- **Options.** `--no-mnh`, `--no-ortho`, `--rings none`, `--source global` inside France,
  non-square extent with `--cell 2 --tile 100`, `--wms-block 300` (same output as one block
  to 2 mm), 1200 × 1200 m, `--offline` twice (identical data files), `--offline` on an
  empty cache (clean error, exit 1), a rebuild with fewer options into the same folder (the
  orthophotos, rings and ring images of the previous build are removed).
- **Edges.** A French coast with the Italian border in the rings (relief continuous, sea
  flat, blank imagery painted), a shore inside the playable area, a centre in Italy 6 km
  beyond the border (`auto` falls back to `global`; `--source ign` forced there builds from
  RGE ALTI, fills the holes and drops the white orthophoto).
- **Sources.** IGN layer names and served projections read from the service capabilities;
  LiDAR layers answered at mainland, Réunion and Guadeloupe points; Terrarium source headers
  read at fourteen points around the world.
- **A cold run.** A second agent, given only this folder and the request "the old centre of
  a small Italian hill town, about 500 m across", built Pienza (`global`, 500 × 500 m with
  `--tile 250`): 130 buildings, 173 ways, 75 named places, valid, read back by
  `read_world.mjs`. What it stumbled on became `--shift-east/--shift-south`,
  `--default-height`, `--landmarks`, the centre cross, the label order of the preview and
  the pitched default for places of worship. After those changes the Gordes and Hallstatt
  builds above came out byte for byte as before (build time aside).
- **Landmarks.** `--landmarks` on three worlds: Pienza, 5 places, median 6 m, worst 15 m;
  Hallstatt, 9 places, median 4 m; Gordes, 3 places within 8 m (too close together to prove
  the axes, and the script says so). On copies of the Hallstatt folder with x mirrored, with
  x and z swapped, and with every point moved 150 m east, it reports the mirror, the swap
  and the offset. With the network cut it prints that Wikidata could not be reached and the
  exit code stays 0.
- **The options added by the cold run**, each run once: `--shift-east 30 --shift-south -10`
  at Pienza (every landmark moved by −30, +10 m in the frame), `--default-height` by class
  and by OSM value (offline), `--tile 250` in the `ign` tier (Gordes, 500 × 500 m, footprints
  on the roofs), a rebuild with fewer rings and without orthophoto into the same folder.

## 10. Known gaps

- **No orthophoto outside France.** No keyless source with a clear open licence covers the
  world at village scale. Sentinel-2 (10 m) is open but too coarse; national open imagery
  exists in many countries, each with its own endpoint. A runtime must cope with
  `orthoPx` absent.
- **Building heights outside France are mostly guesses** wherever OSM has no `height` or
  levels. The preview shows the share in orange. Where a historic centre is mapped as blocks,
  the default is a flat slab per block (section 8): no roofscape can be derived from that.
- **`--landmarks` needs three places with a Wikidata id** that are not all in one spot. Three
  worlds were tried, all European and well mapped; a small village often has fewer, and then
  the alignment of a `global` world rests on a human comparing the preview with a map.
- **The folder does not record how it was built.** Options such as `--default-height` or
  `--no-bdtopo` leave no trace in `meta.json`; the build command in `DECISIONS.md` is the
  only record.
- **Courtyards and islands** (inner rings of multipolygons) are filled.
- **Bridges and tunnels have no deck height.** `y` is the ground; the runtime interpolates.
- **Partial orthophoto inside the playable area** is left white and only flagged
  (`meta.orthoBlank`); only the rings are painted.
- **Roof colour without orthophoto** is one neutral tone per roof kind unless OSM has a tag.
- **Walls have no measured height**, only the rare OSM tag.
- **The format was read back by its own author.** `read_world.mjs` proves the document is
  consistent with the builder; the first loader written by someone else is the real test of
  whether it is clear.
- **Python's own downloader is untested**: on the test machine its HTTPS fails, which is
  the reason curl comes first. A machine without curl exercises that path, in the builder
  and in `check_world.py --landmarks`.
- **Only macOS was run.** Nothing in the scripts is specific to it: Linux should behave the
  same, and Windows 10+ ships `curl.exe`, but no run has confirmed either.
- **Overpass fallback to a mirror was not seen succeeding**: the mirrors were down during
  the tests, the main instance was up.
- **Large extents.** Tested up to 1200 × 1200 m here, 1400 × 1200 m in the reference
  project. Memory and download size grow with the area; above about 2 km use `--cell 2`.
- **Labels in non-Latin scripts** depend on the fonts of the machine that draws the preview.
- **The preview draws one ring beside the orthophoto** in the `ign` tier: the far ring is
  validated but not shown. Without orthophoto both rings are drawn.
- **French overseas territories other than Réunion and Guadeloupe** were not probed.
- **The terrain tile set looks frozen**: the files it names date from the 2000s and 2010s.
  It does not know newer national models.

## 11. Field notes

Standing instruction: when a build teaches you something that is not written above (a
source that changed, a country where defaults are wrong, a new terrain prefix, a service
limit), append a dated line here before you finish. One line, the fact and how you saw it.
This section is the memory of the skill.

- 2026-12: `overpass.kumi.systems` and `overpass.private.coffee` answered HTTP 504 with an
  HTML body while `overpass-api.de` worked (seen with curl).
- 2026-12: Nominatim returns the municipality boundary first for "Hallstatt, Austria" and
  the village node second; for "Gordes, France" the boundary centroid is on the village.
- 2026-12: IGN RGE ALTI still answers at Ventimiglia, 6 km inside Italy, with a quarter of
  a 200 m square empty; BD ORTHO is fully white there.
- 2026-12: Pienza, Italy (`global`, 500 × 500 m): no building has a height or a level count
  in OSM, 130 defaults out of 130; 28 footprints are `building=yes` blocks over 400 m². The
  cathedral was a flat roof at 9.3 m until places of worship were kept pitched.
- 2026-12: "Pienza, Italy" resolves to the municipality boundary only, and its centroid
  falls on the main square. The Wikidata point of the town is 229 m away from it, while the
  landmarks agree to 6 m: never judge a centre on the town's own Wikidata coordinates.
- 2026-12: the village node of Gordes carries `tourism=yes`, so its POI kind is
  `tourism:yes`, not `place:village`: `kind` takes the first key of the list in
  WORLD-FORMAT.md, and `place` comes late.
