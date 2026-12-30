# World data format — version 1

The contract between a world builder and a game runtime. A `world/` folder holds one real
place, ready to load: relief, buildings, roads, walls, water, named places, and optionally
orthophotos, vegetation and far relief. `scripts/build_world.py` writes it,
`scripts/check_world.py` validates it, `scripts/read_world.mjs` is a reference reader.

Everything a loader needs is here. Read `meta.json` first and trust it: **never probe for a
file**, `meta.json` says which optional files exist.

## 1. Frame and units

| | |
|---|---|
| Axes | **x = east, z = south, y = up**. Right-handed, the three.js default. |
| Units | metres, everywhere. Angles in degrees. Colours as `#rrggbb`, lower case. |
| Origin | the centre of the playable area, at `(lat0, lon0)`. `y` is the altitude above sea level, not above the origin. |
| Playable area | `x ∈ [-width/2, width/2]`, `z ∈ [-height/2, height/2]`. Below: `X0 = -width/2`, `Z0 = -height/2`. |
| Projection | UTM on WGS84, the zone of the origin (`meta.crs`). `E = E0 + x`, `N = N0 - z`. |
| North | `-z` is **grid** north. True north is `meta.trueNorth` degrees clockwise from `-z` (seen from above), a few degrees at most. Matters for a compass or a sun position, not for walking. |
| Scale | one metre in the frame is `1 / meta.scale` metres on the ground (`scale` is 0.9996 to 1.0010). Ignore it for gameplay. |
| Rasters | **row 0 is the north edge, column 0 is the west edge**, rows run south, columns run east. Every raster, binary or image. |
| Binary | little-endian, no header, row-major (a row after the other). |

Polygons and polylines are lists of `[x, z]` pairs, rounded to the centimetre.

## 2. Files

| File | Required | What |
|---|---|---|
| `meta.json` | yes | frame, sizes, which optional files exist, sources and credits |
| `height.bin` | yes | ground altitude, 16-bit grid |
| `buildings.json` | yes | footprints, heights, roof shape and colour |
| `features.json` | yes | roads and paths, walls, water, areas, points of interest and names |
| `surface.png` | if `meta.masks.surface` | where the ground is asphalt, paving, earth |
| `built.png` | if `meta.masks.built` | building footprints, widened |
| `veg.png` | if `meta.masks.veg` | low vegetation, canopy, green ground |
| `trees.bin` | if `meta.trees > 0` | individual trees |
| `ortho/{tx}_{tz}.jpg` | if `meta.orthoPx` | orthophoto tiles |
| `ortho_low/{tx}_{tz}.jpg` | if `meta.orthoLowPx` | the same, reduced, for phones |
| `ortho_overview.jpg` | if `meta.orthoPx` | the whole playable area in one image (minimap) |
| `<ring>.bin` | per entry of `meta.rings` | far relief around the playable area |
| `<ring>.jpg`, `<ring>_low.jpg` | if the ring has `ortho`, `orthoLow` | orthophoto of that ring |
| `ATTRIBUTION.md` | written by the builder | the credit lines to show, same content as `meta.sources` |

A loader must ignore keys and files it does not know: additions do not bump `format`.

## 3. `meta.json`

```json
{
 "format": 1,
 "name": "Gordes, Apt, Vaucluse, …",
 "tier": "ign",
 "lat0": 43.9110641, "lon0": 5.2002043,
 "crs": "EPSG:32631", "E0": 676664.426, "N0": 4864348.107,
 "trueNorth": -1.5263, "scale": 0.999984,
 "width": 400, "height": 400, "tile": 200,
 "cell": 1.0, "gridW": 400, "gridH": 400, "hmin": 245.086, "hmax": 367.385,
 "seaClamped": true,
 "dem": {"source": "IGN LiDAR HD (MNT)", "res": 1.0, "holes": 0.0},
 "orthoPx": 800, "orthoLowPx": 512,
 "masks": {"surface": 0.5, "built": 0.5, "veg": 1.0},
 "trees": 920, "treeSource": "LiDAR height model (local maxima)",
 "rings": [
  {"name": "mid", "size": 2400.0, "n": 480, "hmin": 176.19, "hmax": 447.77, "ortho": 2048, "orthoLow": 1024},
  {"name": "far", "size": 20000.0, "n": 800, "hmin": 59.36, "hmax": 808.09, "ortho": 2048, "orthoLow": 1024}
 ],
 "counts": {"buildings": 301, "ways": 116, "walls": 31, "water": 0, "areas": 52, "pois": 167, "named": 63},
 "heightSources": {"lidar": 295, "bdtopo": 0, "tag": 0, "levels": 1, "default": 5},
 "bounds": {"south": 43.909313, "west": 5.197649, "north": 43.912816, "east": 5.20276},
 "sources": [{"id": "osm", "use": "buildings, roads, …", "name": "OpenStreetMap", "licence": "ODbL 1.0",
              "attribution": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright"}],
 "built": "2026-12-30T13:41Z"
}
```

| Key | Type | Meaning |
|---|---|---|
| `format` | int, required | `1`. A loader refuses a higher number. |
| `name` | string, required | display name of the place |
| `tier` | `"ign"` \| `"global"`, required | which sources were used (see REFERENCE.md). Tells a runtime how much to trust heights and relief. |
| `lat0`, `lon0` | number, required | WGS84 degrees of the origin |
| `crs`, `E0`, `N0` | required | UTM zone as an EPSG code, and the origin in that projection |
| `trueNorth`, `scale` | number, required | see section 1 |
| `width`, `height` | number, required | playable extent along x and along z; both are multiples of `tile` |
| `tile` | number, required | size of an orthophoto tile, and the natural size of a terrain chunk |
| `cell` | number, required | metres between two height samples |
| `gridW`, `gridH` | int, required | `width / cell`, `height / cell` |
| `hmin`, `hmax` | number, required | altitude range that `height.bin` is quantised over |
| `seaClamped` | bool | `true`: no altitude is below 0, the sea is a flat 0 |
| `dem` | object | `source` (text), `res` (metres of real detail, not of sampling), `holes` (share of cells that were empty in the main source), optional `rgeFill` |
| `orthoPx` | int, optional | side of each `ortho/` tile in pixels. **Absent = no orthophoto.** |
| `orthoLowPx` | int, optional | side of each `ortho_low/` tile. Absent = no reduced copy. |
| `orthoBlank` | number, optional | share of the orthophoto that is blank white because the imagery stops there (a border, open sea). Present only above 2 %; those pixels are left white in the tiles. |
| `masks` | object, required | metres per pixel of each mask that exists. A key that is absent means the file is absent. `{}` is valid. |
| `trees` | int, required | number of trees in `trees.bin`. `0` = no file. |
| `treeSource` | string | where trees come from |
| `rings` | array, required | far relief, nearest first. `[]` = none. |
| `counts`, `heightSources` | object | summaries for reports; not needed to load |
| `bounds` | object | geographic bounding box of the playable area |
| `sources` | array, required, non-empty | one entry per data source: `name`, `use`, `licence`, `attribution`, `url`. **The `attribution` lines must be shown to players.** |
| `built` | string | UTC time of the build |

## 4. `height.bin` — the ground

`gridW × gridH` unsigned 16-bit integers. Sample `(i, j)` (column, row) is at byte offset
`2 * (j * gridW + i)` and sits at the **centre** of its cell:

```
x = X0 + (i + 0.5) * cell        z = Z0 + (j + 0.5) * cell
y = hmin + value * (hmax - hmin) / 65535
```

Vertical precision is `(hmax - hmin) / 65535`: 2 mm over 120 m of relief, 5 cm over 3000 m.

Altitude between samples is bilinear. The reference implementation, valid inside the
playable area (clamp outside, or switch to a ring, section 9):

```js
function heightAt(x, z) {                       // h = Float32Array of decoded altitudes
  let i = (x - X0) / cell - 0.5, j = (z - Z0) / cell - 0.5;
  i = Math.min(Math.max(i, 0), gridW - 1.001); j = Math.min(Math.max(j, 0), gridH - 1.001);
  const i0 = Math.floor(i), j0 = Math.floor(j), fx = i - i0, fz = j - j0, o = j0 * gridW + i0;
  return (h[o] * (1 - fx) + h[o + 1] * fx) * (1 - fz) + (h[o + gridW] * (1 - fx) + h[o + gridW + 1] * fx) * fz;
}
```

The ground is **already conditioned** by the builder, so a runtime does not have to redo it:

- along each drivable road the cross-section is flat and the long profile is smoothed over
  about 16 m (bridges and tunnels are left alone);
- under each building the ground is a level terrace, joined to the slope by a bank about
  3 m wide.

## 5. `buildings.json`

`{"buildings": [ … ]}`. One entry per footprint whose centre is at least 6 m inside the
playable area; a footprint is never cut, so a corner can stick out over the border.

```
{"id": 128792132, "src": "osm",
 "p": [[10.25, -146.99], [11.32, -152.43], [28.67, -149.02], … 18 points],
 "g": 530.96, "gmax": 537.4, "eave": 12.0, "ridge": 22.0, "hsrc": "tag",
 "shape": "gable", "axis": [0.9813, 0.1925], "roof": "#8a5244", "csrc": "default",
 "area": 633.2, "lidar": false, "type": "church", "name": "Pfarrkirche Maria am Berg",
 "tags": {"amenity": "place_of_worship", "religion": "christian", "roof:shape": "gabled",
          "height": "22", "wikidata": "Q14546973"}}
```

| Key | Type | Meaning |
|---|---|---|
| `id` | int | OpenStreetMap way id. Negative = minus the id of an OSM multipolygon relation (one entry per outer ring, so it can repeat). `>= 9000000000` = a building taken from BD TOPO only; that number is not stable between builds. |
| `src` | `"osm"` \| `"bdtopo"` | where the footprint comes from |
| `p` | `[[x, z], …]` | footprint, at least 3 points, **open ring** (the first point is not repeated). Orientation is fixed: the signed area `½ Σ (xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ)` is positive, which is clockwise on a north-up map. Courtyards are not represented. |
| `g`, `gmax` | number | lowest and highest ground altitude under the footprint corners, read from `height.bin` |
| `eave`, `ridge` | number | height of the top of the walls and of the top of the roof, in metres **above the ground under the building**. `ridge >= eave + 0.15`. Use `(g + gmax) / 2` as that ground, and start the walls at `g` so they reach the soil on the downhill side. |
| `hsrc` | string | where `eave` and `ridge` come from. `"lidar"`: measured. `"bdtopo"`: wall height from the French national base, roof rise estimated. `"tag"`: OSM `height`. `"levels"`: OSM `building:levels` × 3 m. `"default"`: **a guess from the building type**; do not present it as data. |
| `shape` | `"hip"` \| `"gable"` \| `"shed"` \| `"flat"` | roof shape: measured when `hsrc` is `"lidar"`, else the OSM `roof:shape` tag, else a default (flat for large or commercial buildings, gable otherwise and for places of worship) |
| `axis` | `[ux, uz]` | unit vector of the ridge line in the x-z plane. For `shed`, the direction along which the roof height is constant (the side it slopes towards is not recorded). For `flat`, the long side of the footprint. |
| `roof` | `#rrggbb` | roof colour |
| `csrc` | `"ortho"` \| `"tag"` \| `"default"` | where `roof` comes from: the lit pixels of the orthophoto, the OSM `roof:colour` tag, or a neutral default (`#8a5244` pitched, `#8a8a86` flat) that a runtime should feel free to restyle |
| `area` | number | footprint area in m² |
| `lidar` | bool | `hsrc == "lidar"` (kept for older loaders) |
| `type` | string | value of the OSM `building` tag (`"yes"` when unspecified). For a BD TOPO building, one of `house`, `commercial`, `industrial`, `farm_auxiliary`, `shed`, `hut`, `church`, `chapel`, `castle`, `greenhouse`, `yes`. |
| `name` | string \| null | OSM name |
| `tags` | object | the OSM tags among: `amenity`, `tourism`, `shop`, `historic`, `religion`, `building:levels`, `roof:shape`, `height`, `roof:colour`, `building:colour`, `building:material`, `roof:material`, `heritage`, `wikidata`. Values are strings, as in OSM. |

## 6. `features.json`

`{"ways": […], "walls": […], "water": […], "areas": […], "pois": […]}`. All five keys are
always present; a list may be empty. Lines and polygons are **clipped to the playable area
plus a 30 m margin**, so one OSM object can appear as several pieces. One record of each
kind, from a real build (long point lists cut short):

```
{"ways":  [{"id": 73467587, "p": [[-86.03, 230.0], [-86.31, 224.27]], "y": [524.22, 524.43], "w": 2.4,
            "kind": "track", "cls": 0, "name": "Dr.-Friedrich-Morton-Weg", "bridge": false, "tunnel": false, "sw": 0}],
 "walls": [{"p": [[-192.37, -1.98], [-191.13, -1.53]], "kind": "fence", "h": null}],
 "water": [{"p": [[-21.41, 2.34], [-17.19, 1.96], [-6.59, -2.84], …], "kind": "stream", "name": "Mühlbach", "w": 1.5, "tunnel": false}],
 "areas": [{"p": [[74.24, -230.0], [73.83, -228.86], [71.76, -229.46], …], "kind": "water", "name": "Hallstätter See", "closed": true}],
 "pois":  [{"x": 0.0, "z": 0.0, "y": 515.31, "kind": "place:village", "name": "Hallstatt", "dir": null, "wikidata": "Q96102099"}]}
```

**`ways`**: roads, streets, paths, steps.

| Key | Type | Meaning |
|---|---|---|
| `id` | int | OSM way id (repeats when clipping cut the way in pieces) |
| `p` | `[[x, z], …]` | centre line, at least 2 points |
| `y` | `[number, …]` | ground altitude at each point of `p`, same length. A point in the 30 m margin takes the altitude of the nearest point of the playable area. For a bridge or a tunnel this is still the ground, not the deck: interpolate between the two ends. |
| `w` | number | width in metres: the OSM `width` tag, else 3 m per lane, else a default by kind |
| `kind` | string | OSM `highway` value: `motorway`, `trunk`, `primary`, `secondary`, `tertiary`, `unclassified`, `residential`, `living_street`, `pedestrian`, `service`, `track`, `footway`, `path`, `steps`, `cycleway`, `bridleway`, `road`, and the `*_link` kinds |
| `cls` | 0 \| 1 \| 2 | surface: 0 asphalt, 1 concrete or paving, 2 earth or gravel (from the OSM `surface` tag, else from the kind) |
| `name` | string \| null | street name |
| `bridge`, `tunnel` | bool | |
| `sw` | 0 \| 1 | 1 when OSM says the road has a sidewalk |

**`walls`**: `p` (polyline), `kind` (`wall`, `retaining_wall`, `city_wall`, `fence`, `hedge`),
`h` (height in metres, or `null` when untagged: pick a default by kind).

**`water`**: watercourses as lines. `p`, `kind` (`river`, `canal`, `stream`, `ditch`,
`drain`), `name`, `w` (width in metres, tagged or default by kind), `tunnel` (bool: culverted).

**`areas`**: surfaces and a few natural lines. `p`, `kind`, `name`, `closed`.
`closed: true` = a polygon, open ring, at least 3 points. `closed: false` = a polyline (a
cliff edge). Kinds: `parking`, `pitch`, `park`, `garden`, `playground`, `grass`,
`cemetery`, `brownfield`, `forest`, `wood`, `meadow`, `farmland`, `orchard`, `vineyard`,
`village_green`, `recreation_ground`, `allotments`, `water` (lakes, ponds, wide rivers),
`cliff`, `scrub`, `beach`, `bare_rock`, `sand`, `wetland`, `grassland`, `heath`, `scree`.
The sea is not an area (OpenStreetMap has no sea polygon): it is where the ground is 0.

**`pois`**: every tagged point, and the centre of every named building or place.

| Key | Type | Meaning |
|---|---|---|
| `x`, `z` | number | position, always inside the playable area |
| `y` | number | ground altitude there |
| `kind` | string | `"key:value"` from OSM, the first key present among `amenity`, `tourism`, `shop`, `historic`, `highway`, `leisure`, `natural`, `barrier`, `man_made`, `power`, `place`, `emergency`, `railway`, `public_transport`, `office`, `craft`; a named building with none of them is `building:<type>`. Examples: `place:village`, `amenity:fountain`, `highway:crossing`, `natural:tree`, `barrier:gate`, `tourism:viewpoint`. |
| `name` | string \| null | **the named places are the entries where `name` is not null** |
| `dir` | string \| null | OSM `direction` tag when present (a bench, a viewpoint) |
| `wikidata` | string, optional | Wikidata id, a handle for finding reference pictures and facts |

## 7. Masks

Images covering exactly the playable area. A mask at `m` metres per pixel is
`width / m` × `height / m` pixels; pixel `(i, j)` covers `x ∈ [X0 + i·m, X0 + (i+1)·m]`,
`z ∈ [Z0 + j·m, Z0 + (j+1)·m]`. Values are coverage, 0 to 255, anti-aliased.

| File | Mode | Channels |
|---|---|---|
| `surface.png` | RGB | **R** asphalt (roads, car parks), **G** concrete or paving (paved paths, pitches), **B** earth or gravel (tracks, trails). Black = natural ground. Tunnels are not drawn. |
| `built.png` | L | building footprints widened by 1.5 m and blurred. On an orthophoto the roofs are painted where the houses stand: use this mask to replace them by a ground colour around the 3D buildings. |
| `veg.png` | RGB | **R** low vegetation, **G** tree canopy, **B** green ground. Half the resolution of the other masks. In the `ign` tier it is measured (height model + orthophoto colour: R = green and 0.3 to 2.5 m high, G = above 2.5 m, B = green pixels outside buildings). In the `global` tier it is drawn from OSM land-use polygons (R = scrub, heath, vineyard, orchard; G = wood, forest; B = every green land use), so it is blocky and often empty. |

## 8. `trees.bin`

`meta.trees` records of 8 little-endian float32 (32 bytes per tree):

| # | Field | |
|---|---|---|
| 0, 1 | `x`, `z` | position |
| 2 | height | metres |
| 3 | crown radius | metres |
| 4, 5, 6 | `r`, `g`, `b` | crown colour, 0 to 1, sampled from the orthophoto; a constant `0.25, 0.38, 0.18` when there is none |
| 7 | random | 0 to 1, stable for that build: use it to pick a species or a rotation |

In the `ign` tier these are the local maxima of the LiDAR height model: real trees at real
places, without species. In the `global` tier only the trees someone mapped in OSM
(`natural=tree`), usually a handful: scatter the rest at runtime from the canopy channel of
`veg.png`, and say it is procedural.

## 9. Far relief rings

Each entry of `meta.rings` is a square of side `size` metres centred on the origin, with
`n × n` height samples in `<name>.bin`, same encoding as `height.bin` with the ring's own
`hmin` and `hmax`:

```
s = size / n        x = -size/2 + (i + 0.5) * s        z = -size/2 + (j + 0.5) * s
```

A ring covers the whole square, **including its centre**: draw it only outside the previous
extent (the playable area for the first ring, the previous ring for the next). The ground of
a ring is raw, the playable area is conditioned and comes from a finer source, so they do
not meet exactly at the border: the reference runtime blends from one to the other over 12 m
outside the playable area.

Optional keys of a ring:

| Key | Meaning |
|---|---|
| `ortho` | side in pixels of the square image `<name>.jpg`, which covers the same square |
| `orthoLow` | the same for `<name>_low.jpg` |
| `filled` | share of the ring that the main elevation source did not cover (sea, the other side of a border) and that comes from a coarser one |
| `orthoBlank` | share of the ring image that had no imagery. Unlike in the playable area, the builder painted it with a flat tint, one for the sea and one for the land, so that it does not read as snow. It is a placeholder, not a photograph. |

## 10. Orthophoto tiles

`tx` runs from 0 to `width / tile − 1` (west to east), `tz` from 0 to `height / tile − 1`
(north to south). Tile `{tx}_{tz}.jpg` is `orthoPx` pixels square and covers
`x ∈ [X0 + tx·tile, X0 + (tx+1)·tile]`, `z ∈ [Z0 + tz·tile, Z0 + (tz+1)·tile]`.
`ortho_overview.jpg` covers the whole playable area, longest side at most 1024 pixels.

## 11. Memory, for the runtime that loads this

A decoded texture costs `width × height × 4 × 1.33` bytes on the GPU whatever the file
size: a 4096² ring image is 89 MB, a 2800 × 2400 mask is 36 MB. That is what makes a phone
close the tab. Load `ortho_low/` and `<ring>_low.jpg` on phones, and read the masks into
typed arrays once instead of keeping them as full-size textures.

## 12. Compatibility with the reference project

The format is the one of the Hell-Bourg project with the village-specific parts removed.
Differences a loader ported from it must know: `meta.rings` replaces the fixed `meta.mid`
and `meta.far`; `cell` and `masks` make the resolutions explicit (they were 1 m and 0.5 m
by convention); geometry is clipped to the playable area; buildings carry `src`, `hsrc`,
`csrc`; ways carry `id` and `tunnel`; areas carry `closed`.
