#!/usr/bin/env python3
"""Real place -> game-ready world data folder, from open data.

Output layout and conventions: see WORLD-FORMAT.md next to the skill.
Local frame: x = east, z = south, y = up, metres, origin at the centre.

Two tiers:
  ign     France (mainland, Corsica, overseas departments). IGN Geoplateforme:
          LiDAR HD ground model at 1 m, canopy/roof height model at 0.5 m,
          20 cm orthophotos, BD TOPO buildings that OpenStreetMap misses.
  global  Anywhere. OpenStreetMap + Terrarium elevation tiles (10-30 m data).
          No orthophoto. Building heights come from OSM tags, then levels, then
          a default by building type; every building says which.

Examples:
  build_world.py --place "Gordes, France" --width 400 --height 400 --out world
  build_world.py --lat 47.5622 --lon 13.6493 --width 400 --height 400 --out world --source global

Needs Python 3.9+, numpy, Pillow, scipy. Downloads go through curl when it is on
the PATH (Python's own HTTPS often fails on macOS for lack of CA certificates),
otherwise through urllib. Every download is cached; a rerun is offline and fast.
"""
import argparse, datetime, hashlib, json, math, os, re, shutil, subprocess, sys, time
import urllib.parse, urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi

Image.MAX_IMAGE_PIXELS = None
UA = "real-place-world-data/1.0"
FORMAT_VERSION = 1

WMS = "https://data.geopf.fr/wms-r"
WFS = "https://data.geopf.fr/wfs/ows"
IGN_ORTHO = "ORTHOIMAGERY.ORTHOPHOTOS"
IGN_RGE = "ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES"
IGN_UTM = {20, 21, 22, 30, 31, 32, -1, -5, -6, -7, -38, -39, -40}   # UTM zones the WMS serves (negative = south)
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
OVERPASS = ("https://overpass-api.de/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter")
NOMINATIM = "https://nominatim.openstreetmap.org/search"


def ign_lidar_layers(kind, lat, lon):
    """Layer names to try, in order, for kind in MNT (ground) / MNH (height above ground)."""
    base = f"IGNF_LIDAR-HD_{kind}_ELEVATION.ELEVATIONGRIDCOVERAGE."
    native = "RGR92UTM40S" if (-21.5 < lat < -20.7 and 55.0 < lon < 56.0) else "LAMB93" if (41 < lat < 51.5 and -5.5 < lon < 10) else None
    return [base + s for s in (native, "WGS84G") if s]


def jload(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def jdump(obj, path, **kw):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, **kw)


def slurp(path):
    with open(path, "rb") as f:
        return f.read()


# ------------------------------------------------------------------ projection
A_WGS, F_WGS = 6378137.0, 1 / 298.257223563
_N = F_WGS / (2 - F_WGS)
_A = A_WGS / (1 + _N) * (1 + _N**2 / 4 + _N**4 / 64)
_ALPHA = (_N / 2 - 2 * _N**2 / 3 + 5 * _N**3 / 16, 13 * _N**2 / 48 - 3 * _N**3 / 5, 61 * _N**3 / 240)
_BETA = (_N / 2 - 2 * _N**2 / 3 + 37 * _N**3 / 96, _N**2 / 48 + _N**3 / 15, 17 * _N**3 / 480)
_DELTA = (2 * _N - 2 * _N**2 / 3 - 2 * _N**3, 7 * _N**2 / 3 - 8 * _N**3 / 5, 56 * _N**3 / 15)
_E = math.sqrt(F_WGS * (2 - F_WGS))
K0 = 0.9996


def utm_zone(lat, lon):
    return int((lon + 180) // 6) % 60 + 1, lat < 0


def utm_forward(lat, lon, zone, south):
    """WGS84 degrees -> UTM easting, northing (Krueger series, sub-millimetre inside a zone)."""
    phi, lam = math.radians(lat), math.radians(lon - (zone * 6 - 183))
    s = math.sin(phi)
    t = math.sinh(math.atanh(s) - _E * math.atanh(_E * s))
    xi, eta = math.atan2(t, math.cos(lam)), math.atanh(math.sin(lam) / math.sqrt(1 + t * t))
    e = 500000 + K0 * _A * (eta + sum(_ALPHA[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3)))
    n = (1e7 if south else 0) + K0 * _A * (xi + sum(_ALPHA[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3)))
    return e, n


def utm_inverse(e, n, zone, south):
    """UTM easting, northing (numpy arrays or floats) -> WGS84 lat, lon in degrees."""
    xi = (np.asarray(n, np.float64) - (1e7 if south else 0)) / (K0 * _A)
    eta = (np.asarray(e, np.float64) - 500000) / (K0 * _A)
    xi1 = xi - sum(_BETA[j] * np.sin(2 * (j + 1) * xi) * np.cosh(2 * (j + 1) * eta) for j in range(3))
    eta1 = eta - sum(_BETA[j] * np.cos(2 * (j + 1) * xi) * np.sinh(2 * (j + 1) * eta) for j in range(3))
    chi = np.arcsin(np.sin(xi1) / np.cosh(eta1))
    phi = chi + sum(_DELTA[j] * np.sin(2 * (j + 1) * chi) for j in range(3))
    lam = np.arctan2(np.sinh(eta1), np.cos(xi1))
    return np.degrees(phi), np.degrees(lam) + (zone * 6 - 183)


# ------------------------------------------------------------------ cached downloads
class Net:
    def __init__(self, cache, offline=False):
        self.cache, self.offline = cache, offline
        self.curl = shutil.which("curl")
        self.requests = 0
        os.makedirs(cache, exist_ok=True)

    def _get(self, url, post, tmp, hdr):
        if self.curl:
            cmd = [self.curl, "-sS", "-f", "-L", "-m", "180", "-A", UA, "-D", hdr, "-o", tmp]
            for k, v in (post or {}).items():
                cmd += ["--data-urlencode", f"{k}={v}"]
            r = subprocess.run(cmd + [url], capture_output=True, text=True)
            if r.returncode != 0:
                raise RuntimeError(r.stderr.strip() or f"curl exit {r.returncode}")
            heads = {}
            for line in slurp(hdr).decode("latin-1").splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    heads[k.strip().lower()] = v.strip()
            return heads
        data = urllib.parse.urlencode(post).encode() if post else None
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=180) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
            return {k.lower(): v for k, v in r.headers.items()}

    def fetch(self, url, label, ext, post=None, check=None, tries=4):
        """Download to the cache and return the path. The cache key is the request itself, so
        changing the place or the extent can never return another request's file. `check(bytes)`
        raises on a bad body: services answer HTTP 200 with an XML or HTML error, and a cached
        error would poison every later run."""
        key = hashlib.sha1((url + "\n" + json.dumps(post or {}, sort_keys=True)).encode()).hexdigest()[:16]
        path = os.path.join(self.cache, f"{label}-{key}.{ext}")
        if os.path.exists(path) and os.path.getsize(path) > 0:
            return path
        if self.offline:
            raise RuntimeError(f"--offline and not in cache: {label}")
        last = None
        for i in range(tries):
            try:
                heads = self._get(url, post, path + ".tmp", path + ".hdr.tmp")
                body = slurp(path + ".tmp")
                if not body:
                    raise RuntimeError("empty body")
                if check:
                    check(body)
                keep = {k: v for k, v in heads.items() if k in ("x-amz-meta-x-imagery-sources", "content-type", "last-modified")}
                jdump(keep, path + ".hdr")
                os.replace(path + ".tmp", path)
                self.requests += 1
                time.sleep(0.05)
                return path
            except Exception as ex:
                last = ex
                if i < tries - 1:
                    time.sleep(2 + 4 * i)
            finally:
                for junk in (path + ".tmp", path + ".hdr.tmp"):
                    if os.path.exists(junk):
                        os.remove(junk)
        raise RuntimeError(f"download failed ({label}): {last}")

    def headers(self, path):
        try:
            return jload(path + ".hdr")
        except Exception:
            return {}


def check_bil(n):
    def f(b):
        if len(b) != n * 4:
            raise RuntimeError(f"expected {n * 4} bytes of float32, got {len(b)}: {b[:160]!r}")
    return f


def check_magic(magic):
    def f(b):
        if not b.startswith(magic):
            raise RuntimeError(f"not the expected image: {b[:160]!r}")
    return f


def check_json(key):
    def f(b):
        if key not in json.loads(b):
            raise RuntimeError(f"JSON without '{key}'")
    return f


# ------------------------------------------------------------------ small geometry
def poly_area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))


def clip_poly(pts, x0, z0, x1, z1):
    """Sutherland-Hodgman against a rectangle. Returns an open ring (may be empty)."""
    def cut(p, inside, cross):
        out = []
        for i in range(len(p)):
            a, b = p[i], p[(i + 1) % len(p)]
            ia, ib = inside(a), inside(b)
            if ia:
                out.append(a)
            if ia != ib:
                out.append(cross(a, b))
        return out
    lx = lambda v: lambda a, b: (v, a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]))
    lz = lambda v: lambda a, b: (a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]), v)
    p = list(pts)
    for inside, cross in ((lambda q: q[0] >= x0, lx(x0)), (lambda q: q[0] <= x1, lx(x1)),
                          (lambda q: q[1] >= z0, lz(z0)), (lambda q: q[1] <= z1, lz(z1))):
        if len(p) < 3:
            return []
        p = cut(p, inside, cross)
    return p


def clip_line(pts, x0, z0, x1, z1):
    """Clip a polyline to a rectangle (Liang-Barsky per segment). Returns a list of polylines."""
    runs, cur = [], []
    for a, b in zip(pts[:-1], pts[1:]):
        dx, dz, t0, t1, ok = b[0] - a[0], b[1] - a[1], 0.0, 1.0, True
        for p, q in ((-dx, a[0] - x0), (dx, x1 - a[0]), (-dz, a[1] - z0), (dz, z1 - a[1])):
            if p == 0:
                if q < 0:
                    ok = False
            else:
                r = q / p
                if p < 0:
                    t0 = max(t0, r)
                else:
                    t1 = min(t1, r)
        if not ok or t0 > t1:
            if len(cur) > 1:
                runs.append(cur)
            cur = []
            continue
        pa, pb = (a[0] + dx * t0, a[1] + dz * t0), (a[0] + dx * t1, a[1] + dz * t1)
        if not cur or cur[-1] != pa:
            if len(cur) > 1:
                runs.append(cur)
            cur = [pa]
        cur.append(pb)
        if t1 < 1:
            runs.append(cur)
            cur = []
    if len(cur) > 1:
        runs.append(cur)
    return [r for r in runs if len(r) > 1]


def join_rings(parts):
    """Assemble multipolygon member ways (lists of (lat, lon)) into closed rings."""
    parts, rings = [list(p) for p in parts if len(p) > 1], []
    while parts:
        ring = parts.pop(0)
        grew = True
        while ring[0] != ring[-1] and grew:
            grew = False
            for k, p in enumerate(parts):
                if p[0] == ring[-1]:
                    ring += p[1:]
                elif p[-1] == ring[-1]:
                    ring += p[-2::-1]
                elif p[-1] == ring[0]:
                    ring = p[:-1] + ring
                elif p[0] == ring[0]:
                    ring = p[:0:-1] + ring
                else:
                    continue
                parts.pop(k)
                grew = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def num(text, default=None):
    """'12', '12.5 m', '3,5', \"40'\" (feet) -> metres."""
    if text is None:
        return default
    s = str(text).strip().lower().replace(",", ".")
    k = 0.3048 if s.endswith("'") or s.endswith("ft") else 1.0
    s = s.rstrip("'").replace("ft", "").replace("m", "").strip()
    try:
        v = float(s) * k
        return v if math.isfinite(v) and v > 0 else default
    except ValueError:
        return default


# ------------------------------------------------------------------ tables
ROAD_WIDTH = {"motorway": 10.5, "trunk": 9.0, "primary": 7.5, "secondary": 6.2, "tertiary": 5.6, "unclassified": 4.6,
              "residential": 4.4, "living_street": 4.2, "pedestrian": 4.0, "service": 3.0, "track": 2.4, "footway": 1.5,
              "path": 0.9, "steps": 1.5, "cycleway": 1.6, "bridleway": 1.2, "motorway_link": 4.5, "trunk_link": 4.5,
              "primary_link": 4.5, "secondary_link": 4.5, "tertiary_link": 4.5, "road": 4.4}
CAR_ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service",
             "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "road"}
CARVE = CAR_ROADS | {"pedestrian", "track"}
# surface tag -> class: 0 asphalt, 1 concrete / paving, 2 earth / gravel
SURFACE = {"asphalt": 0, "paved": 0, "chipseal": 0, "concrete": 1, "concrete:lanes": 1, "concrete:plates": 1, "paving_stones": 1,
           "sett": 1, "cobblestone": 1, "unhewn_cobblestone": 1, "pebblestone": 1, "wood": 1, "metal": 1, "bricks": 1}
BARRIERS = {"wall", "retaining_wall", "city_wall", "fence", "hedge"}
WATER_WIDTH = {"river": 8.0, "canal": 6.0, "stream": 1.5, "ditch": 0.8, "drain": 0.8}
AREA_KEYS = (("amenity", {"parking"}), ("leisure", {"pitch", "park", "garden", "playground"}),
             ("landuse", {"grass", "cemetery", "brownfield", "forest", "meadow", "farmland", "orchard", "vineyard",
                          "village_green", "recreation_ground", "allotments"}),
             ("natural", {"water", "cliff", "wood", "scrub", "beach", "bare_rock", "sand", "wetland", "grassland", "heath", "scree"}))
GREEN = {"grass", "park", "garden", "meadow", "farmland", "orchard", "vineyard", "village_green", "recreation_ground",
         "allotments", "grassland", "heath", "scrub", "wood", "forest", "cemetery", "pitch", "wetland"}
CANOPY = {"wood", "forest"}
LOWVEG = {"scrub", "heath", "vineyard", "orchard"}
POI_KEYS = ("amenity", "tourism", "shop", "historic", "highway", "leisure", "natural", "barrier", "man_made", "power", "place",
            "emergency", "railway", "public_transport", "office", "craft")
KEEP_TAGS = ("amenity", "tourism", "shop", "historic", "religion", "building:levels", "roof:shape", "height", "roof:colour",
             "building:colour", "building:material", "roof:material", "heritage", "wikidata")
# building type -> (eave, ridge) in metres, used only when nothing measured or tagged exists
DEFAULT_H = {"small": (2.4, 3.0), "house": (5.6, 7.8), "block": (12.0, 13.5), "work": (6.0, 6.6), "hall": (7.0, 8.5),
             "church": (9.0, 14.0), "chapel": (5.0, 8.0), "civic": (8.0, 9.5), "barn": (4.5, 6.8), "other": (4.5, 6.2)}
TYPE_CLASS = {}
for _c, _names in {"small": "shed hut garage garages carport roof kiosk cabin greenhouse container toilets service bunker",
                   "house": "house detached semidetached_house terrace residential bungalow farm cottage villa",
                   "block": "apartments dormitory hotel",
                   "work": "commercial retail office supermarket",
                   "hall": "industrial warehouse hangar manufacture sports_hall",
                   "church": "church cathedral basilica mosque temple synagogue",
                   "chapel": "chapel shrine",
                   "civic": "school university college hospital public civic government train_station kindergarten",
                   "barn": "barn farm_auxiliary stable cowshed sty"}.items():
    for _n in _names.split():
        TYPE_CLASS[_n] = _c
ROOF_SHAPE = {"gabled": "gable", "gable": "gable", "saltbox": "gable", "gambrel": "gable", "half-hipped": "hip", "hipped": "hip",
              "hip": "hip", "pyramidal": "hip", "mansard": "hip", "flat": "flat", "skillion": "shed", "lean_to": "shed"}
CSS = {"red": "#a03a30", "brown": "#6b4a3a", "grey": "#808080", "gray": "#808080", "black": "#2a2a2a", "white": "#e8e6e0",
       "green": "#4f6b4a", "blue": "#4a6282", "orange": "#b8623a", "yellow": "#c8b060", "silver": "#b0b4b8", "maroon": "#6e2f2a"}
# Terrarium tiles name their sources in an HTTP header (x-amz-meta-x-imagery-sources: "eudem/…tif, gmted/…tif").
# Prefix -> (nominal ground resolution in metres, required attribution line). The prefixes were read from live
# tiles; the lines are the ones of https://github.com/tilezen/joerd/blob/master/docs/attribution.md
_USGS = "United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey"
TERRAIN_SOURCES = {
    "srtm": (30, _USGS), "gmted": (250, _USGS), "ned": (3, _USGS), "ned13": (10, _USGS), "ned_topobathy": (3, _USGS),
    "etopo1": (1800, "Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration"),
    "eudem": (30, "Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers"),
    "austria": (10, "Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich"),
    "uk_lidar": (2, "United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved"),
    "kartverket": (10, "Norway terrain data © Kartverket"),
    "nzlinz": (8, "New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)"),
    "pgdc_5m": (5, "ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736"),
    "geoscience_au": (5, "Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017"),
    "nrcan_cdem": (20, "Canada terrain data contains information licensed under the Open Government Licence - Canada"),
    "mx_lidar": (5, "Mexico terrain data source: INEGI, Continental relief, 2016"),
}


# ------------------------------------------------------------------ the build
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--place", help="place name to geocode with Nominatim (prefers the settlement node over the municipality centroid)")
    ap.add_argument("--lat", type=float, help="centre latitude, WGS84 degrees")
    ap.add_argument("--lon", type=float, help="centre longitude, WGS84 degrees")
    ap.add_argument("--shift-east", type=float, default=0.0, metavar="M", help="move the centre by M metres to the east (negative = west), "
                    "as read on the preview; the new --lat --lon are printed")
    ap.add_argument("--shift-south", type=float, default=0.0, metavar="M", help="move the centre by M metres to the south (negative = north)")
    ap.add_argument("--width", type=float, default=400, help="east-west extent of the playable area in metres (default 400)")
    ap.add_argument("--height", type=float, default=400, help="north-south extent in metres (default 400)")
    ap.add_argument("--out", required=True, help="output folder (the world/ folder of the game)")
    ap.add_argument("--cache", default=".world-cache", help="download cache (default ./.world-cache; keep it out of the deployed folder and out of git)")
    ap.add_argument("--source", choices=("auto", "ign", "global"), default="auto", help="auto = ign where IGN elevation covers the extent (France), else global; name a tier to forbid the fallback")
    ap.add_argument("--name", help="display name stored in meta.json (default: the geocoded name or 'lat, lon')")
    ap.add_argument("--cell", type=float, default=1.0, help="height grid cell in metres (default 1; use 2 or 4 for extents above ~2 km)")
    ap.add_argument("--tile", type=int, default=200, help="terrain / orthophoto tile size in metres (default 200); the extent is rounded up to a multiple, "
                    "so 500 m becomes 600 unless you pass --tile 250 or 100")
    ap.add_argument("--ortho-px", type=int, default=800, help="pixels per orthophoto tile (default 800 = 0.25 m/px with 200 m tiles)")
    ap.add_argument("--mask-res", type=float, default=0.5, help="metres per pixel of surface.png and built.png (default 0.5; veg.png is twice that)")
    ap.add_argument("--rings", default="auto", help="far relief rings as name:size_m:cell_m, comma separated; 'auto' = mid (5 m) + far (20 km, 25 m); 'none' to skip")
    ap.add_argument("--ring-ortho-px", type=int, default=2048, help="orthophoto size per ring (ign tier, default 2048)")
    ap.add_argument("--no-ortho", action="store_true", help="skip all orthophotos (ign tier)")
    ap.add_argument("--no-mnh", action="store_true", help="skip the LiDAR height model: heights fall back to BD TOPO then OSM, no tree detection (ign tier)")
    ap.add_argument("--no-bdtopo", action="store_true", help="do not add BD TOPO buildings missing from OpenStreetMap (ign tier)")
    ap.add_argument("--default-height", action="append", default=[], metavar="CLASS=EAVE:RIDGE",
                    help="height in metres given to buildings of a class when nothing is measured or tagged; repeatable. CLASS is one of "
                    + ", ".join(f"{k} ({v[0]:g}:{v[1]:g})" for k, v in DEFAULT_H.items()) + "; or an exact OSM building value (palace, "
                    "apartments, yes) to retune that value alone. Example for an old centre of three-storey houses: "
                    "--default-height other=9:11 --default-height house=9:11")
    ap.add_argument("--wms-block", type=int, default=2000, help="largest IGN elevation request in pixels per side (default 2000, the service refuses above 5010)")
    ap.add_argument("--bathymetry", action="store_true", help="keep heights below sea level (default: clamped to 0, so the sea is flat; "
                    "needed for land below sea level: polders, the Dead Sea shore)")
    ap.add_argument("--no-low", action="store_true", help="skip the reduced copies for phones (ortho_low/, <ring>_low.jpg)")
    ap.add_argument("--offline", action="store_true", help="use the cache only; fail on anything missing")
    a = ap.parse_args()

    defaults, type_defaults = dict(DEFAULT_H), {}     # by class, and by exact OSM building value
    for item in a.default_height:
        m = re.fullmatch(r"([\w:]+)=(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)", item.strip())
        if not m or not 0 < float(m.group(2)) <= float(m.group(3)):
            sys.exit(f"--default-height '{item}': expected CLASS=EAVE:RIDGE in metres with ridge >= eave, "
                     f"CLASS one of {', '.join(defaults)} or an OSM building value.")
        (defaults if m.group(1) in defaults else type_defaults)[m.group(1)] = (float(m.group(2)), float(m.group(3)))
    RING = r"\s*([A-Za-z][\w-]*):(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)\s*"
    for part in ([] if a.rings in ("auto", "none") else a.rings.split(",")):     # before any download, not after
        m = re.fullmatch(RING, part)
        if not m or m.group(1) in ("height", "trees") or float(m.group(3)) <= 0:
            sys.exit(f"--rings '{part}': expected name:size_m:cell_m, for instance mid:2400:5 (the names height and trees are taken).")

    net = Net(a.cache, a.offline)
    log = lambda *s: print(*s, flush=True)
    t_start = time.time()

    # ---------- 0. where
    name = a.name
    if a.place:
        q = urllib.parse.urlencode({"q": a.place, "format": "jsonv2", "limit": 8})
        cands = jload(net.fetch(f"{NOMINATIM}?{q}", "geocode", "json", check=lambda b: json.loads(b)))
        if not cands:
            sys.exit(f"Nothing found for '{a.place}'. Pass --lat and --lon.")
        for c in cands[:5]:
            log(f"   candidate: {c['category']}/{c['type']} {float(c['lat']):.5f},{float(c['lon']):.5f}  {c['display_name'][:70]}")
        # a municipality is geocoded to the centroid of its boundary, which can sit kilometres from the village:
        # prefer the settlement node of the same name
        first = cands[0]
        same = [c for c in cands if c["category"] == "place" and c.get("name") == first.get("name")]
        pick = same[0] if same and first["category"] == "boundary" else first
        lat0, lon0 = float(pick["lat"]), float(pick["lon"])
        name = name or pick["display_name"]
        log(f"Place: {pick['display_name']} -> {lat0:.5f}, {lon0:.5f}  ({pick['category']}/{pick['type']}). Check the preview: a name can resolve to the wrong spot.")
    elif a.lat is not None and a.lon is not None:
        lat0, lon0 = a.lat, a.lon
    else:
        sys.exit("Give --place, or --lat and --lon.")
    if not -80 <= lat0 <= 84:
        sys.exit("Latitude outside the UTM range (-80..84).")
    if a.shift_east or a.shift_south:               # the centre is tuned in metres on the preview, not in degrees
        _z, _s = utm_zone(lat0, lon0)
        _e, _n = utm_forward(lat0, lon0, _z, _s)
        _la, _lo = utm_inverse(_e + a.shift_east, _n - a.shift_south, _z, _s)
        lat0, lon0 = round(float(_la), 7), round(float(_lo), 7)
        log(f"Centre moved {a.shift_east:+g} m east, {a.shift_south:+g} m south. Same centre next time: --lat {lat0} --lon {lon0}")
    name = name or f"{lat0:.5f}, {lon0:.5f}"

    TILE = a.tile
    if TILE <= 0 or a.width <= 0 or a.height <= 0 or a.cell <= 0 or a.mask_res <= 0:
        sys.exit("--width, --height, --tile, --cell and --mask-res must be positive.")
    W, H = int(math.ceil(a.width / TILE) * TILE), int(math.ceil(a.height / TILE) * TILE)
    if (W, H) != (a.width, a.height):
        fit = [t for t in range(100, 401, 10) if a.width % t == 0 and a.height % t == 0]
        hint = f"; --tile {min(fit, key=lambda t: abs(t - 200))} keeps {a.width:g} x {a.height:g}" if fit else ""
        log(f"Extent rounded up to {W} x {H} m (multiples of the {TILE} m tile{hint}).")
    CELL, R = a.cell, a.mask_res
    GW, GH = int(round(W / CELL)), int(round(H / CELL))
    MW, MH = int(round(W / R)), int(round(H / R))
    X0, Z0, X1, Z1 = -W / 2, -H / 2, W / 2, H / 2
    zone, south = utm_zone(lat0, lon0)
    E0, N0 = utm_forward(lat0, lon0, zone, south)
    epsg = (32700 if south else 32600) + zone
    _e1, _n1 = utm_forward(lat0 + 1e-4, lon0, zone, south)
    north = math.degrees(math.atan2(_e1 - E0, _n1 - N0))     # bearing of true north, clockwise from -z (grid north)
    scale = math.hypot(_e1 - E0, _n1 - N0) / (1e-4 * math.pi / 180 * A_WGS * (1 - _E**2) / (1 - (_E * math.sin(math.radians(lat0)))**2)**1.5)

    def to_local(lat, lon):
        e, n = utm_forward(lat, lon, zone, south)
        return e - E0, N0 - n

    def grid_latlon(x0, z0, x1, z1, w, h):
        """lat, lon of the pixel centres of a w x h raster covering a local rectangle (row 0 = north)."""
        xs = x0 + (np.arange(w) + 0.5) * (x1 - x0) / w
        zs = z0 + (np.arange(h) + 0.5) * (z1 - z0) / h
        return utm_inverse(E0 + xs[None, :], N0 - zs[:, None], zone, south)

    # ---------- sources
    def wms(layer, x0, z0, x1, z1, w, h, fmt, label, check):
        bbox = f"{E0 + x0:.2f},{N0 - z1:.2f},{E0 + x1:.2f},{N0 - z0:.2f}"
        url = (f"{WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS={layer}&STYLES=&CRS=EPSG:{epsg}"
               f"&BBOX={bbox}&WIDTH={w}&HEIGHT={h}&FORMAT={fmt}")
        return net.fetch(url, label, "bil" if "bil" in fmt else "jpg", check=check)

    def wms_float(layer, x0, z0, x1, z1, w, h, label, block=None):
        """float32 raster (row 0 = north), fetched in blocks; no-data comes back as NaN."""
        out = np.zeros((h, w), np.float32)
        block = block or a.wms_block
        sx, sz = (x1 - x0) / w, (z1 - z0) / h
        for by in range(0, h, block):
            for bx in range(0, w, block):
                bw, bh = min(block, w - bx), min(block, h - by)
                p = wms(layer, x0 + bx * sx, z0 + by * sz, x0 + (bx + bw) * sx, z0 + (by + bh) * sz, bw, bh,
                        "image/x-bil;bits=32", label, check_bil(bw * bh))
                out[by:by + bh, bx:bx + bw] = np.fromfile(p, "<f4").reshape(bh, bw)
        out[~np.isfinite(out) | (out < -500) | (out > 9000)] = np.nan       # IGN no-data is -9999 or -99999
        return out

    def wms_rgb(layer, x0, z0, x1, z1, w, h, label):
        return Image.open(wms(layer, x0, z0, x1, z1, w, h, "image/jpeg", label, check_magic(b"\xff\xd8"))).convert("RGB")

    terrain_src = {}

    def terrarium(x0, z0, x1, z1, w, h, label):
        """Elevation of a local rectangle from Terrarium tiles (Web Mercator), resampled to the local grid."""
        lat, lon = grid_latlon(x0, z0, x1, z1, w, h)
        res = (x1 - x0) / w
        zoom = int(min(15, max(0, math.ceil(math.log2(2 * math.pi * A_WGS * math.cos(math.radians(lat0)) / (256 * res * 1.5))))))
        n = 2 ** zoom
        px = (lon + 180) / 360 * n * 256
        py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n * 256
        tx0, tx1 = int(px.min() // 256) - 1, int(px.max() // 256) + 1
        ty0, ty1 = int(py.min() // 256) - 1, int(py.max() // 256) + 1
        mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
        for ty in range(ty0, ty1 + 1):
            for tx in range(tx0, tx1 + 1):
                p = net.fetch(TERRARIUM.format(z=zoom, x=tx % n, y=min(max(ty, 0), n - 1)), f"terrarium-{zoom}", "png",
                              check=check_magic(b"\x89PNG"))
                rgb = np.asarray(Image.open(p).convert("RGB")).astype(np.float32)
                mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = \
                    rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
                for s in net.headers(p).get("x-amz-meta-x-imagery-sources", "").split(","):
                    s = s.strip().split("/")[0]
                    if s:
                        terrain_src[s] = terrain_src.get(s, 0) + 1
        out = ndi.map_coordinates(mosaic, [py - ty0 * 256 - 0.5, px - tx0 * 256 - 0.5], order=3, mode="nearest").astype(np.float32)
        log(f"   {label}: Terrarium zoom {zoom}, {(ty1 - ty0 + 1) * (tx1 - tx0 + 1)} tiles")
        return out

    def native_res():
        land = [TERRAIN_SOURCES[s][0] for s in terrain_src if s in TERRAIN_SOURCES and s != "etopo1"]
        return min(land) if land else 30

    def fill_nearest(arr, bad):
        idx = ndi.distance_transform_edt(bad, return_distances=False, return_indices=True)
        return arr[tuple(idx)]

    def fill_from(arr, bad, other, res):
        """Fill the empty cells of `arr` with `other` (a coarser source), shifted to agree with `arr` at the edge
        of the gap and fading to the raw `other` over ~150 m: two elevation sources never agree to the metre,
        and an unshifted fill leaves a step along the seam."""
        if bad.all():
            return other
        dist, idx = ndi.distance_transform_edt(bad, return_indices=True)
        shift = np.where(bad, 0, arr - other)[tuple(idx)] * np.exp(-dist * res / 150)
        return np.where(bad, other + shift, arr)

    def paint_blank(im, ground):
        """The orthophoto service paints white where it has no imagery (open sea, the other side of a border).
        In a 3D view white ground reads as snow: paint those zones with a flat tint taken from the image itself,
        one for the sea and one for the land. Returns the image and the share that was painted."""
        rgb = np.asarray(im).copy()
        blank = ndi.binary_opening(rgb.min(axis=2) >= 250, np.ones((9, 9), bool))      # large white zones, not roofs
        share = float(blank.mean())
        if share < 0.002:
            return im, 0.0
        near = ndi.binary_dilation(blank, iterations=8)
        seen = ~near
        # the edge of a blank zone is a pale fringe a few pixels wide (resampling, JPEG ringing): take it as well
        blank = ndi.binary_dilation(blank, iterations=2) | (near & (rgb.min(axis=2) >= 150))
        g = np.asarray(Image.fromarray(ground.astype(np.float32)).resize(im.size, Image.BILINEAR))
        for zone, fallback in ((g <= 0.05, (30, 52, 74)), (g > 0.05, (92, 98, 78))):
            ref = rgb[zone & seen]
            rgb[zone & blank] = np.median(ref, axis=0) if len(ref) >= 500 else fallback
        return Image.fromarray(rgb), share

    # ---------- 1. tier and ground model
    tier = a.source
    zkey = -zone if south else zone
    if tier in ("auto", "ign"):
        ok = zkey in IGN_UTM
        if ok:
            try:
                probe = wms_float(IGN_RGE, -8, -8, 8, 8, 16, 16, "probe")
                ok = bool(np.isfinite(probe).mean() > 0.5)
            except Exception as ex:
                log(f"WARNING: IGN could not be reached ({ex}). If this place is in France, stop and rerun later,\n"
                    "         or pass --source ign to fail instead of silently building the coarser global tier.")
                ok = False
        if tier == "ign" and not ok:
            sys.exit("--source ign, but the centre has no IGN elevation (outside France, or service down).")
        tier = "ign" if ok else "global"
    log(f"Tier: {tier}  |  {name}  |  {W} x {H} m  |  EPSG:{epsg}  |  true north {north:+.2f} deg from -z")

    sources, dem_info, ign_products, ign_src = [], {}, set(), None
    if tier == "ign":
        mnt, lidar_layer = None, None
        for layer in ign_lidar_layers("MNT", lat0, lon0):
            try:
                if np.isfinite(wms_float(layer, -8, -8, 8, 8, 16, 16, "probe")).mean() > 0.5:
                    lidar_layer = layer
                    break
            except Exception as ex:
                log("   ", layer, "unavailable:", ex)
        if lidar_layer:
            log(f"Ground model: IGN LiDAR HD at {CELL:g} m…")
            mnt = wms_float(lidar_layer, X0, Z0, X1, Z1, GW, GH, "mnt")
            dem_info = {"source": "IGN LiDAR HD (MNT)", "res": 1.0}
            if np.isnan(mnt).mean() > 0.95:
                mnt, lidar_layer = None, None
        if mnt is None:
            log("   LiDAR HD is missing here: ground model from RGE ALTI (1 to 5 m, no building or tree heights).")
            mnt = wms_float(IGN_RGE, X0, Z0, X1, Z1, GW, GH, "rge")
            dem_info = {"source": "IGN RGE ALTI", "res": 5.0}
        elif np.isnan(mnt).any():                   # sea, lake, or a LiDAR tile not published yet
            gap = np.isnan(mnt)
            mnt = np.where(gap, wms_float(IGN_RGE, X0, Z0, X1, Z1, GW, GH, "rge"), mnt)
            dem_info["rgeFill"] = round(float(gap.mean()), 4)
            log(f"   {gap.mean():.1%} of the cells are empty in LiDAR HD (water, or a tile not published): taken from RGE ALTI.")
        bad = np.isnan(mnt)
        dem_info["holes"] = round(float(bad.mean()), 4)
        if not lidar_layer and bad.mean() > 0.05 and a.source == "auto":
            # IGN elevation spills a few kilometres over the border, in patches and without imagery:
            # a clean coarse world is better than a patchwork labelled as national data
            log(f"   IGN covers only part of this extent ({bad.mean():.0%} empty) and has no LiDAR here: switching to the global tier.")
            tier = "global"
        elif bad.all():
            sys.exit("No elevation at all for this extent.")
    if tier == "ign":
        if bad.mean() > 0.005:                      # beyond the border, or a hole in the national coverage
            try:
                mnt = fill_from(mnt, bad, terrarium(X0, Z0, X1, Z1, GW, GH, f"gaps of the ground model ({bad.mean():.0%})"), CELL)
                dem_info["source"] += " + Terrarium tiles in the gaps"
            except RuntimeError as ex:
                log("   could not fill the gaps from Terrarium:", ex)
        if np.isnan(mnt).any():
            mnt = fill_nearest(mnt, np.isnan(mnt))
        mnh = None
        if lidar_layer and not a.no_mnh:
            log(f"Height model: IGN LiDAR HD (MNH) at {R:g} m…")
            mnh = wms_float(lidar_layer.replace("_MNT_", "_MNH_"), X0, Z0, X1, Z1, MW, MH, "mnh")
            if np.isnan(mnh).mean() > 0.5:
                log("   no height model here.")
                mnh = None
            else:
                mnh = np.nan_to_num(mnh, nan=0.0)
                mnh[(mnh < 0) | (mnh > 150)] = 0
        ign_products.add("LiDAR HD" if lidar_layer else "RGE ALTI")
        if "rgeFill" in dem_info:
            ign_products.add("RGE ALTI")
        ign_src = {"id": "ign", "use": "relief" + (", building and tree heights" if mnh is not None else ""), "name": "",
                   "licence": "Licence Ouverte / Etalab 2.0", "attribution": "", "url": "https://geoservices.ign.fr/"}
        sources.append(ign_src)
    else:
        log("Ground model: Terrarium tiles…")
        terrain_src.clear()
        mnt = terrarium(X0, Z0, X1, Z1, GW, GH, "play area")
        nres = native_res()
        mnt = ndi.gaussian_filter(mnt, max(0.35 * nres / CELL, 0.5))        # hide the facets of the 10-30 m source
        mnh = None
        dem_info = {"source": "Terrarium tiles (" + ", ".join(sorted(terrain_src)) + ")", "res": float(nres), "holes": 0.0}

    # Both sources carry the sea floor (-500 m one kilometre off a steep coast): a game wants a flat sea.
    sea = (lambda arr: arr) if a.bathymetry else (lambda arr: np.maximum(arr, 0))
    mnt = sea(mnt)

    def sample_h(x, z):
        i = min(max((x - X0) / CELL - 0.5, 0), GW - 1.001)
        j = min(max((z - Z0) / CELL - 0.5, 0), GH - 1.001)
        i0, j0 = int(i), int(j)
        fx, fz = i - i0, j - j0
        top = mnt[j0, i0] * (1 - fx) + mnt[j0, i0 + 1] * fx
        bot = mnt[j0 + 1, i0] * (1 - fx) + mnt[j0 + 1, i0 + 1] * fx
        return float(top * (1 - fz) + bot * fz)

    os.makedirs(a.out, exist_ok=True)
    try:                                           # what a previous build left in this folder, to clean up at the end
        old_rings = [r["name"] for r in jload(os.path.join(a.out, "meta.json")).get("rings", []) if isinstance(r.get("name"), str)]
    except Exception:
        old_rings = []
    meta = {"format": FORMAT_VERSION, "name": name, "tier": tier, "lat0": lat0, "lon0": lon0, "crs": f"EPSG:{epsg}",
            "E0": E0, "N0": N0, "trueNorth": round(north, 4), "scale": round(scale, 6),
            "width": W, "height": H, "tile": TILE, "cell": CELL, "gridW": GW, "gridH": GH, "seaClamped": not a.bathymetry}

    # ---------- 2. orthophotos (ign tier)
    ortho = None
    if tier == "ign" and not a.no_ortho:
        log("Orthophotos…")
        tpx = int(round(TILE / R))
        comp, tiles = Image.new("RGB", (MW, MH)), {}
        for tz in range(H // TILE):
            for tx in range(W // TILE):
                x0, z0 = X0 + tx * TILE, Z0 + tz * TILE
                tiles[tx, tz] = wms_rgb(IGN_ORTHO, x0, z0, x0 + TILE, z0 + TILE, a.ortho_px, a.ortho_px, "ortho")
                comp.paste(tiles[tx, tz].resize((tpx, tpx), Image.LANCZOS), (tx * tpx, tz * tpx))
        blank = float((np.asarray(comp).min(axis=2) >= 254).mean())     # the service paints white where it has no imagery
        if blank > 0.5:
            log(f"   {blank:.0%} of the orthophoto is blank white (no imagery here): building without orthophoto.")
        else:
            low = not a.no_low and a.ortho_px > 512
            os.makedirs(os.path.join(a.out, "ortho"), exist_ok=True)
            if low:
                os.makedirs(os.path.join(a.out, "ortho_low"), exist_ok=True)
            for (tx, tz), im in tiles.items():
                im.save(os.path.join(a.out, "ortho", f"{tx}_{tz}.jpg"), quality=82)
                if low:
                    im.resize((512, 512), Image.LANCZOS).save(os.path.join(a.out, "ortho_low", f"{tx}_{tz}.jpg"), quality=84)
            ortho = np.asarray(comp).astype(np.float32) / 255.0
            k = min(1.0, 1024 / max(MW, MH))
            comp.resize((max(1, int(MW * k)), max(1, int(MH * k))), Image.LANCZOS).save(os.path.join(a.out, "ortho_overview.jpg"), quality=82)
            meta["orthoPx"] = a.ortho_px
            if low:
                meta["orthoLowPx"] = 512
            if blank > 0.02:
                meta["orthoBlank"] = round(blank, 4)
                log(f"   WARNING: {blank:.0%} of the orthophoto is blank white (no imagery there).")
            sources.append({"id": "ign-ortho", "use": "orthophotos, roof and vegetation colours", "name": "IGN - BD ORTHO",
                            "licence": "Licence Ouverte / Etalab 2.0", "attribution": "© IGN - BD ORTHO", "url": "https://geoservices.ign.fr/"})
        del tiles

    # ---------- 3. OpenStreetMap
    log("OpenStreetMap…")
    pad = 0.0012
    dlat, dlon = (H / 2) / 110700, (W / 2) / (111320 * math.cos(math.radians(lat0)))
    lat_s, lat_n, lon_w, lon_e = lat0 - dlat - pad, lat0 + dlat + pad, lon0 - dlon - pad, lon0 + dlon + pad
    bb = f"{lat_s:.6f},{lon_w:.6f},{lat_n:.6f},{lon_e:.6f}"
    query = f'[out:json][timeout:120];(way({bb});relation({bb})["type"="multipolygon"];node({bb})[~"."~"."];);out geom;'
    osm = None
    for host in OVERPASS:
        try:
            osm = jload(net.fetch(host, "osm", "json", post={"data": query}, check=check_json("elements"), tries=2))
            break
        except Exception as ex:
            log("   overpass:", host.split("/")[2], str(ex)[:120])
    if osm is None:
        sys.exit("OpenStreetMap unavailable on every Overpass mirror. Retry later: the mirrors rate-limit and go down.")
    els = [e for e in osm["elements"] if e["type"] in ("way", "node")]
    for e in osm["elements"]:                      # multipolygons become one closed way per outer ring; holes are dropped
        if e["type"] != "relation":
            continue
        outers = [[(g["lat"], g["lon"]) for g in m["geometry"]] for m in e.get("members", [])
                  if m.get("type") == "way" and m.get("role") in ("outer", "") and m.get("geometry")]
        for ring in join_rings(outers):
            els.append({"type": "way", "id": -e["id"], "tags": e.get("tags", {}), "geometry": [{"lat": la, "lon": lo} for la, lo in ring]})
    sources.append({"id": "osm", "use": "buildings, roads, paths, walls, water, land use, named places", "name": "OpenStreetMap",
                    "licence": "ODbL 1.0", "attribution": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright"})

    def px(pts, res):
        return [((x - X0) / res, (z - Z0) / res) for x, z in pts]

    def inside(x, z, m=0):
        return X0 - m <= x <= X1 + m and Z0 - m <= z <= Z1 + m

    def is_building(e):
        return e["type"] == "way" and "building" in e.get("tags", {}) and len(e.get("geometry", [])) >= 4

    # ---------- 3b. BD TOPO buildings that OpenStreetMap misses (ign tier)
    topo_h, topo_added = {}, 0
    if tier == "ign" and not a.no_bdtopo:
        log("BD TOPO buildings…")
        try:
            topo, start = [], 0
            while True:
                url = (f"{WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment&SRSNAME=EPSG:4326"
                       f"&OUTPUTFORMAT=application/json&COUNT=5000&STARTINDEX={start}&BBOX={bb},urn:ogc:def:crs:EPSG::4326")
                page = jload(net.fetch(url, "bdtopo", "json", check=check_json("features")))["features"]
                topo += page
                start += 5000
                if len(page) < 5000:
                    break
            osm_mask = Image.new("L", (MW, MH), 0)
            od = ImageDraw.Draw(osm_mask)
            for e in els:
                if is_building(e):
                    od.polygon(px([to_local(g["lat"], g["lon"]) for g in e["geometry"]], R), fill=1)
            topo_lab = Image.new("I", (MW, MH), 0)
            tl = ImageDraw.Draw(topo_lab)
            added = 0
            for k, ft in enumerate(sorted(topo, key=lambda f: f["properties"].get("cleabs") or "")):
                pr, gm = ft["properties"], ft["geometry"]
                if (pr.get("etat_de_l_objet") or "En service") != "En service":
                    continue
                rings = gm["coordinates"] if gm["type"] == "Polygon" else gm["coordinates"][0]
                ll = [(c[1], c[0]) for c in rings[0]]
                pts = [to_local(la, lo) for la, lo in ll]
                if len(pts) < 4 or abs(poly_area(pts[:-1])) < 12:
                    continue
                pp = px(pts, R)
                if pr.get("hauteur"):
                    topo_h[k + 1] = float(pr["hauteur"])
                    tl.polygon(pp, fill=k + 1)
                xs, zs = [q[0] for q in pp], [q[1] for q in pp]
                bx0, bz0 = max(int(min(xs)) - 1, 0), max(int(min(zs)) - 1, 0)
                bx1, bz1 = min(int(max(xs)) + 2, MW), min(int(max(zs)) + 2, MH)
                if bx1 - bx0 < 2 or bz1 - bz0 < 2:
                    continue
                mk = Image.new("L", (bx1 - bx0, bz1 - bz0), 0)
                ImageDraw.Draw(mk).polygon([(x - bx0, z - bz0) for x, z in pp], fill=1)
                mk = np.asarray(mk).astype(bool)
                if mk.sum() < 8 or (np.asarray(osm_mask)[bz0:bz1, bx0:bx1][mk] > 0).mean() > 0.12:
                    continue                                  # already in OSM, or overlapping it
                od.polygon(pp, fill=1)                         # two stacked BD TOPO objects: the first wins
                nature, usage = pr.get("nature") or "", pr.get("usage_1") or ""
                kind = ("hut" if pr.get("construction_legere") else "church" if nature == "Eglise" else "chapel" if nature == "Chapelle"
                        else "castle" if nature == "Château" else "greenhouse" if nature == "Serre" else "house" if usage == "Résidentiel"
                        else "commercial" if usage == "Commercial et services" else "industrial" if usage == "Industriel"
                        else "farm_auxiliary" if usage == "Agricole" else "shed" if usage == "Annexe" else "yes")
                tags = {"building": kind}
                if pr.get("nombre_d_etages"):
                    tags["building:levels"] = str(pr["nombre_d_etages"])
                els.append({"type": "way", "id": 9_000_000_000 + k, "tags": tags, "src": "bdtopo",
                            "geometry": [{"lat": la, "lon": lo} for la, lo in ll]})
                added += 1
            topo_lab = np.asarray(topo_lab)
            log(f"   {added} buildings added from BD TOPO (of {len(topo)} in the official base)")
            topo_added = added
        except Exception as ex:
            log("   BD TOPO unavailable:", ex)
            topo_h, topo_lab = {}, None
    else:
        topo_lab = None

    # ---------- 4. buildings
    log("Buildings…")
    bmask_im = Image.new("L", (MW, MH), 0)
    bdraw = ImageDraw.Draw(bmask_im)
    lum = ortho.mean(axis=2) if ortho is not None else None
    buildings, hcount = [], {}
    for e in els:
        if not is_building(e):
            continue
        t = e["tags"]
        pts = [to_local(g["lat"], g["lon"]) for g in e["geometry"]]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not inside(cx, cz, -6):
            continue
        if poly_area(pts) < 0:
            pts = pts[::-1]
        area = abs(poly_area(pts))
        if area < 4:
            continue
        pp = px(pts, R)
        xs, zs = [p[0] for p in pp], [p[1] for p in pp]
        bx0, bz0 = max(int(min(xs)) - 2, 0), max(int(min(zs)) - 2, 0)
        bx1, bz1 = min(int(max(xs)) + 3, MW), min(int(max(zs)) + 3, MH)
        if bx1 - bx0 < 2 or bz1 - bz0 < 2:
            continue
        m = Image.new("L", (bx1 - bx0, bz1 - bz0), 0)
        ImageDraw.Draw(m).polygon([(x - bx0, z - bz0) for x, z in pp], fill=1)
        m = np.asarray(m).astype(bool)
        me = ndi.binary_erosion(m, iterations=1) if m.sum() > 40 else m
        if me.sum() < 6:
            me = m
        if me.sum() == 0:
            continue
        bdraw.polygon(pp, fill=255)
        btype = t.get("building")
        cls = TYPE_CLASS.get(btype, "other")
        # main axis: minimum-area bounding rectangle
        best = None
        for i in range(len(pts)):
            ax, az = pts[(i + 1) % len(pts)][0] - pts[i][0], pts[(i + 1) % len(pts)][1] - pts[i][1]
            L = math.hypot(ax, az)
            if L < 0.5:
                continue
            ux, uz = ax / L, az / L
            us = [p[0] * ux + p[1] * uz for p in pts]
            vs = [-p[0] * uz + p[1] * ux for p in pts]
            ar = (max(us) - min(us)) * (max(vs) - min(vs))
            if best is None or ar < best[0]:
                best = (ar, ux, uz, min(us), max(us), min(vs), max(vs))
        if best is None:
            continue
        _, ux, uz, u0, u1, v0, v1 = best
        lu, lv = u1 - u0, v1 - v0
        shape, ridge_axis = None, (0 if lu >= lv else 1)
        # --- height: measured, then official, then tagged, then levels, then a default by type
        hsrc, ridge, eave = None, None, None
        if mnh is not None:
            hh = mnh[bz0:bz1, bx0:bx1]
            vals = hh[me]
            r96, e18 = float(np.percentile(vals, 96)), float(np.percentile(vals, 18))
            if r96 > 1.8:                         # below that the LiDAR saw no building (recent, demolished, or an OSM error)
                hsrc, ridge = "lidar", r96
                eave = min(max(e18, 2.3), ridge - 0.15) if ridge > 2.6 else max(ridge - 0.3, 1.6)
                # the ridge runs along the axis across which height varies least
                jj, ii = np.nonzero(me)
                wx, wz = X0 + (ii + bx0 + 0.5) * R, Z0 + (jj + bz0 + 0.5) * R
                uu = (wx * ux + wz * uz - (u0 + u1) / 2) / max(lu, 0.1) * 2      # -1..1
                vv = (-wx * uz + wz * ux - (v0 + v1) / 2) / max(lv, 0.1) * 2
                hv = hh[jj, ii]
                shape = "hip"
                if hv.size > 30 and ridge - eave > 0.5:
                    cu = np.corrcoef(np.abs(uu), hv)[0, 1] if np.std(hv) > 0.05 else 0
                    cv = np.corrcoef(np.abs(vv), hv)[0, 1] if np.std(hv) > 0.05 else 0
                    cu, cv = (0 if np.isnan(cu) else cu), (0 if np.isnan(cv) else cv)
                    ridge_axis = 0 if cv < cu else 1          # height drops away from the ridge axis
                    along, across = (uu, vv) if ridge_axis == 0 else (vv, uu)
                    mid = hv[(np.abs(across) < 0.3) & (np.abs(along) < 0.4)]
                    end = hv[(np.abs(across) < 0.3) & (np.abs(along) > 0.75)]
                    if mid.size > 3 and end.size > 3:
                        drop = (np.median(mid) - np.median(end)) / max(ridge - eave, 0.3)
                        shape = "hip" if drop > 0.35 else "gable"
                    if min(cu, cv) > -0.15:                   # neither: one slope, or a flat roof
                        shape = "flat" if ridge - eave < 0.9 else "shed"
                elif ridge - eave <= 0.5:
                    shape = "flat"
        tag_shape = ROOF_SHAPE.get(t.get("roof:shape", ""))
        if hsrc is None:
            # a large footprint is usually a hall with a flat roof, except a place of worship, which is large and pitched
            big = area > 400 and cls not in ("church", "chapel")
            pitched = (tag_shape or ("flat" if cls in ("block", "work", "hall", "small") or big else "gable")) != "flat"
            rise = num(t.get("roof:height")) or (min(max(min(lu, lv) * 0.28, 0.8), 4.5) if pitched else 0.3)
            th = None
            if topo_lab is not None:
                ids = topo_lab[bz0:bz1, bx0:bx1][me]
                ids = ids[ids > 0]
                if ids.size:
                    th = topo_h.get(int(np.bincount(ids).argmax()))
            if th:                                # BD TOPO 'hauteur' is the height of the walls, up to the gutter
                hsrc, eave, ridge = "bdtopo", th, th + rise
            elif num(t.get("height")):
                hsrc, ridge = "tag", num(t.get("height"))
                eave = max(ridge - rise, ridge * 0.5)
            elif num(t.get("building:levels")):
                hsrc, eave = "levels", num(t.get("building:levels")) * 3.0
                ridge = eave + rise
            else:
                hsrc, (eave, ridge) = "default", type_defaults.get(btype) or defaults[cls]
                if not pitched:
                    ridge = eave + 0.3
            shape = tag_shape or ("gable" if pitched else "flat")
        if ridge_axis == 1:                       # u becomes the ridge axis
            ux, uz = -uz, ux
        hcount[hsrc] = hcount.get(hsrc, 0) + 1
        # --- roof colour: lit pixels of the orthophoto, else the tag, else a neutral default
        if ortho is not None:
            col, l = ortho[bz0:bz1, bx0:bx1][me], lum[bz0:bz1, bx0:bx1][me]
            c = col[l >= np.median(l)].mean(axis=0)
            roof, csrc = "#%02x%02x%02x" % tuple(int(min(max(v, 0), 1) * 255) for v in c), "ortho"
        else:
            rc = (t.get("roof:colour") or "").strip().lower()
            if len(rc) == 7 and rc[0] == "#" and all(ch in "0123456789abcdef" for ch in rc[1:]):
                roof, csrc = rc, "tag"
            elif rc in CSS:
                roof, csrc = CSS[rc], "tag"
            else:
                roof, csrc = ("#8a8a86" if shape == "flat" else "#8a5244"), "default"
        ground = [sample_h(x, z) for x, z in pts]
        buildings.append({
            "id": e["id"], "src": e.get("src", "osm"), "p": [[round(x, 2), round(z, 2)] for x, z in pts],
            "g": round(min(ground), 2), "gmax": round(max(ground), 2),
            "eave": round(eave, 2), "ridge": round(max(ridge, eave + 0.15), 2), "hsrc": hsrc,
            "shape": shape or "gable", "axis": [round(ux, 4), round(uz, 4)], "roof": roof, "csrc": csrc,
            "area": round(area, 1), "lidar": hsrc == "lidar", "type": btype, "name": t.get("name"),
            "tags": {k: t[k] for k in KEEP_TAGS if k in t},
        })
    bmask = np.asarray(bmask_im) > 0
    if topo_added or hcount.get("bdtopo"):
        sources.append({"id": "ign-bdtopo", "use": "buildings missing from OpenStreetMap" + (", building heights" if hcount.get("bdtopo") else ""),
                        "name": "IGN - BD TOPO", "licence": "Licence Ouverte / Etalab 2.0", "attribution": "© IGN - BD TOPO",
                        "url": "https://geoservices.ign.fr/"})
    log(f"   {len(buildings)} buildings; heights from {hcount or 'nothing'}; roofs "
        f"{ {s: sum(1 for b in buildings if b['shape'] == s) for s in ('hip', 'gable', 'shed', 'flat')} }")

    # ---------- 5. roads, walls, water, areas
    log("Roads, walls, water…")
    ways, walls, water, areas = [], [], [], []
    M = 30                                         # geometry is clipped to the play area plus this margin
    rnd = lambda pts: [[round(x, 2), round(z, 2)] for x, z in pts]
    for e in els:
        t = e.get("tags", {})
        if e["type"] != "way" or len(e.get("geometry", [])) < 2 or "building" in t:
            continue
        pts = [to_local(g["lat"], g["lon"]) for g in e["geometry"]]
        if not any(inside(x, z, M) for x, z in pts) and not (pts[0] == pts[-1] and len(pts) > 3):
            continue
        closed = pts[0] == pts[-1] and len(pts) > 3
        hw = t.get("highway")
        akind = next((t[k] for k, vals in AREA_KEYS if t.get(k) in vals), None)
        if hw in ROAD_WIDTH and t.get("area") != "yes":
            surf = t.get("surface")
            cls = SURFACE[surf] if surf in SURFACE else 2 if surf else 0 if hw in CAR_ROADS else 1 if hw in ("footway", "steps", "pedestrian", "cycleway") else 2
            w = num(t.get("width")) or ROAD_WIDTH[hw]
            if not num(t.get("width")) and hw in CAR_ROADS and num(t.get("lanes")):
                w = max(w, num(t.get("lanes")) * 3.0)
            sw = 1 if (t.get("sidewalk") in ("both", "left", "right", "yes") or any(t.get("sidewalk:" + s) == "yes" for s in ("both", "left", "right"))) else 0
            for run in clip_line(pts, X0 - M, Z0 - M, X1 + M, Z1 + M):
                ways.append({"id": e["id"], "p": rnd(run), "w": round(min(w, 40), 2), "kind": hw, "cls": cls, "name": t.get("name"),
                             "bridge": t.get("bridge") not in (None, "no"), "tunnel": t.get("tunnel") not in (None, "no"), "sw": sw})
        elif t.get("barrier") in BARRIERS:
            for run in clip_line(pts, X0 - M, Z0 - M, X1 + M, Z1 + M):
                walls.append({"p": rnd(run), "kind": t["barrier"], "h": num(t.get("height"))})
        elif t.get("waterway") in WATER_WIDTH:
            for run in clip_line(pts, X0 - M, Z0 - M, X1 + M, Z1 + M):
                water.append({"p": rnd(run), "kind": t["waterway"], "name": t.get("name"),
                              "w": round(num(t.get("width")) or WATER_WIDTH[t["waterway"]], 2), "tunnel": t.get("tunnel") not in (None, "no")})
        elif akind:
            if closed:
                ring = clip_poly(pts[:-1], X0 - M, Z0 - M, X1 + M, Z1 + M)
                if len(ring) >= 3 and abs(poly_area(ring)) > 2:
                    areas.append({"p": rnd(ring), "kind": akind, "name": t.get("name"), "closed": True})
            else:
                for run in clip_line(pts, X0 - M, Z0 - M, X1 + M, Z1 + M):
                    areas.append({"p": rnd(run), "kind": akind, "name": t.get("name"), "closed": False})

    # surface mask at mask resolution: R asphalt, G concrete / paving, B earth / gravel
    SS = 2                                         # supersampling
    chan = [Image.new("L", (MW * SS, MH * SS), 0) for _ in range(3)]
    draws = [ImageDraw.Draw(c) for c in chan]
    for ar in areas:
        if ar["closed"] and ar["kind"] == "parking":
            draws[0].polygon(px(ar["p"], R / SS), fill=255)
        if ar["closed"] and ar["kind"] == "pitch":
            draws[1].polygon(px(ar["p"], R / SS), fill=255)
    for wy in sorted(ways, key=lambda w: w["w"]):
        if wy["tunnel"]:
            continue
        pts, wpx = px(wy["p"], R / SS), wy["w"] / (R / SS)
        for k in range(3):
            fill = 255 if k == wy["cls"] else 0
            draws[k].line(pts, fill=fill, width=max(1, int(round(wpx))))
            r = wpx / 2
            for x, z in pts:
                draws[k].ellipse((x - r, z - r, x + r, z + r), fill=fill)
    chs = [np.asarray(c.resize((MW, MH), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.6))) for c in chan]
    Image.merge("RGB", [Image.fromarray(c) for c in chs]).save(os.path.join(a.out, "surface.png"), optimize=True)
    road_any = (chs[0].astype(int) + chs[1] + chs[2]) > 60
    log(f"   {len(ways)} ways, {len(walls)} walls, {len(water)} waterways, {len(areas)} areas")

    # ---------- 6. terrain: a flat carriageway along each road, a terrace under each building
    # A 1 m ground model is noisy on roads (parked cars, kerbs) and a coarse one tilts them sideways on a slope.
    # Cross profile flat, long profile = the ground smoothed over ~16 m; the wider road wins at junctions.
    log("Terrain conditioning…")
    road1 = np.asarray(Image.fromarray((road_any * 255).astype(np.uint8)).resize((GW, GH), Image.BILINEAR)).astype(np.float32) / 255
    roadH = np.zeros((GH, GW), np.float32)
    roadS = np.full((GH, GW), 1e9, np.float32)      # signed distance to the edge of the carriageway
    gx = (np.arange(GW, dtype=np.float32) + 0.5) * CELL + X0
    gz = (np.arange(GH, dtype=np.float32) + 0.5) * CELL + Z0
    for w_ in sorted(ways, key=lambda w: w["w"]):
        if w_["kind"] not in CARVE or w_["bridge"] or w_["tunnel"]:
            continue
        P = np.array(w_["p"], np.float32)
        seg = np.hypot(*(P[1:] - P[:-1]).T)
        L = float(seg.sum())
        if L < 1:
            continue
        cum = np.concatenate([[0], np.cumsum(seg)])
        ss = np.arange(0, L + 0.25, 0.5)
        xs, zs = np.interp(ss, cum, P[:, 0]), np.interp(ss, cum, P[:, 1])
        hs = np.array([sample_h(x, z) for x, z in zip(xs, zs)], np.float32)
        k = min(33, max(3, (len(hs) // 2) * 2 - 1))
        hs = np.convolve(np.pad(hs, k // 2, mode="edge"), np.ones(k) / k, mode="valid")
        half = w_["w"] / 2 + (1.75 if w_["sw"] else 0)
        r = half + 2.5
        for x, z, h in zip(xs, zs, hs):
            i0, i1 = int(max((x - r - X0) / CELL, 0)), int(min((x + r - X0) / CELL + 1, GW))
            j0, j1 = int(max((z - r - Z0) / CELL, 0)), int(min((z + r - Z0) / CELL + 1, GH))
            if i1 <= i0 or j1 <= j0:
                continue
            d = np.hypot(gx[None, i0:i1] - x, gz[j0:j1, None] - z) - half
            cur = roadS[j0:j1, i0:i1]
            mk = d < cur
            cur[mk] = d[mk]
            roadH[j0:j1, i0:i1][mk] = h
    wr = np.clip(1 - roadS / 2.0, 0, 1)
    wr = wr * wr * (3 - 2 * wr)
    mnt = mnt * (1 - wr) + roadH * wr
    # Terraces: a ground model interpolates the slope under a building. Flatten each footprint to the low
    # ground of its rim, with a short bank around it, without touching the carriageway.
    if buildings:
        lab_im = Image.new("I", (GW, GH), 0)
        ld = ImageDraw.Draw(lab_im)
        for k, b in enumerate(buildings):
            ld.polygon(px(b["p"], CELL), fill=k + 1)
        lab = np.asarray(lab_im)
        levels = np.zeros(len(buildings) + 1, np.float32)
        for k, b in enumerate(buildings):
            g = sorted(sample_h(x, z) for x, z in b["p"])
            xs, zs = [p[0] for p in b["p"]], [p[1] for p in b["p"]]
            i0, i1 = max(int((min(xs) - X0) / CELL) - 2, 0), min(int((max(xs) - X0) / CELL) + 3, GW)
            j0, j1 = max(int((min(zs) - Z0) / CELL) - 2, 0), min(int((max(zs) - Z0) / CELL) + 3, GH)
            sub = lab[j0:j1, i0:i1] == k + 1
            vals = mnt[j0:j1, i0:i1][ndi.binary_dilation(sub, iterations=2) & ~sub] if sub.sum() >= 3 else np.array([])
            levels[k + 1] = np.percentile(vals, 40) if vals.size else g[len(g) // 2]
        occ = lab > 0
        if occ.any():
            dist, idx = ndi.distance_transform_edt(~occ, return_indices=True)
            near = levels[lab[tuple(idx)]]
            wgt = np.clip(1 - (dist * CELL - 0.8) / 3.2, 0, 1)
            wgt = wgt * wgt * (3 - 2 * wgt) * (1 - road1 * 0.9)
            wgt[occ] = 1
            mnt = mnt * (1 - wgt) + near * wgt
    mnt = mnt * 0.5 + ndi.gaussian_filter(mnt, 0.7 / CELL) * 0.5
    hmin, hmax = float(mnt.min()), float(mnt.max())
    if hmax - hmin < 0.01:
        hmax = hmin + 0.01
    np.round((mnt - hmin) / (hmax - hmin) * 65535).astype("<u2").tofile(os.path.join(a.out, "height.bin"))
    meta.update({"hmin": hmin, "hmax": hmax, "dem": dem_info})
    for b in buildings:                             # ground under each building, after the terraces
        g = [sample_h(x, z) for x, z in b["p"]]
        b["g"], b["gmax"] = round(min(g), 2), round(max(g), 2)

    # ---------- 7. vegetation
    log("Vegetation…")
    near_b = ndi.binary_dilation(bmask, iterations=2)
    rng = np.random.default_rng(int(abs(lat0 * 1e4)) * 7 + int(abs(lon0 * 1e4)))
    trees = []
    if mnh is not None:
        if ortho is not None:
            r_, g_, b_ = ortho[..., 0], ortho[..., 1], ortho[..., 2]
            green = (g_ > r_ * 1.04) & (g_ > b_ * 1.08)
        else:
            green = np.zeros((MH, MW), bool)
        hs = ndi.gaussian_filter(mnh, 0.6 / R)
        # a height peak above a carriageway is a lorry, a lamp post or a power line, not a trunk
        cand = (hs > 2.5) & ~near_b & ~road_any & (green | (hs > (6 if ortho is not None else 3.5)))
        peaks = np.argwhere((hs == ndi.maximum_filter(hs, size=int(round(4.5 / R)) | 1)) & cand)
        for j, i in peaks:
            h = float(hs[j, i])
            rad = 1.0                               # crown radius: where height falls under 55 % of the top
            for rr in range(2, int(8 / R)):
                ring = hs[max(j - rr, 0):j + rr + 1:rr * 2, max(i - rr, 0):i + rr + 1:rr * 2]
                if ring.size == 0 or ring.mean() < h * 0.55:
                    break
                rad = rr * R
            c = ortho[max(j - 2, 0):j + 3, max(i - 2, 0):i + 3].reshape(-1, 3).mean(axis=0) if ortho is not None else (0.25, 0.38, 0.18)
            trees.append((X0 + (i + 0.5) * R, Z0 + (j + 0.5) * R, min(h, 60), max(rad, 0.8), c[0], c[1], c[2], float(rng.random())))
        low = ((mnh > 0.3) & (mnh <= 2.5) & (green if ortho is not None else True) & ~near_b & ~road_any).astype(np.float32)
        can = ((mnh > 2.5) & ~near_b).astype(np.float32)
        grn = ((green if ortho is not None else (mnh > 0.3)) & ~bmask).astype(np.float32)
        veg = np.stack([low, can, grn], -1)
        tree_src = "LiDAR height model (local maxima)"
    else:
        # no height model: masks from OSM land use, trees only where someone mapped them. Nothing is scattered here.
        ch = [Image.new("L", (MW, MH), 0) for _ in range(3)]
        dr = [ImageDraw.Draw(c) for c in ch]
        for ar in areas:
            if not ar["closed"]:
                continue
            for k, kinds in enumerate((LOWVEG, CANOPY, GREEN)):
                if ar["kind"] in kinds:
                    dr[k].polygon(px(ar["p"], R), fill=255)
        veg = np.stack([np.asarray(c).astype(np.float32) / 255 for c in ch], -1)
        veg[bmask | road_any] = 0
        for e in els:
            t = e.get("tags", {})
            if e["type"] == "node" and t.get("natural") == "tree":
                x, z = to_local(e["lat"], e["lon"])
                if inside(x, z, -1):
                    h = min(num(t.get("height"), 8.0), 60)
                    trees.append((x, z, h, max(num(t.get("diameter_crown"), h * 0.6) / 2, 0.8), 0.25, 0.38, 0.18, float(rng.random())))
        tree_src = "OpenStreetMap natural=tree nodes (8 m when no height tag)"
    veg = veg[:MH // 2 * 2, :MW // 2 * 2].reshape(MH // 2, 2, MW // 2, 2, 3).mean(axis=(1, 3))   # veg.png is half the mask resolution
    Image.fromarray((veg * 255).clip(0, 255).astype(np.uint8)).save(os.path.join(a.out, "veg.png"), optimize=True)
    trees = np.array(trees, "<f4").reshape(-1, 8)
    if len(trees):
        trees.tofile(os.path.join(a.out, "trees.bin"))
    elif os.path.exists(os.path.join(a.out, "trees.bin")):
        os.remove(os.path.join(a.out, "trees.bin"))
    meta["trees"] = int(len(trees))
    meta["treeSource"] = tree_src
    # built footprint, widened (roof overhangs show on the orthophoto and must not be painted on the ground)
    bd = ndi.binary_dilation(bmask, iterations=max(1, int(round(1.5 / R)))).astype(np.float32)
    Image.fromarray((ndi.gaussian_filter(bd, 0.5 / R) * 255).astype(np.uint8)).save(os.path.join(a.out, "built.png"), optimize=True)
    meta["masks"] = {"surface": R, "built": R, "veg": R * 2}
    log(f"   {len(trees)} trees ({tree_src})")

    # ---------- 8. points of interest and named places
    pois = []
    for e in els:
        t = e.get("tags", {})
        if e["type"] == "node":
            x, z = to_local(e["lat"], e["lon"])
        elif e["type"] == "way" and "geometry" in e and "name" in t and any(k in t for k in ("building", "amenity", "tourism", "historic", "leisure", "shop", "place")):
            g = e["geometry"]
            x, z = to_local(sum(p["lat"] for p in g) / len(g), sum(p["lon"] for p in g) / len(g))
        else:
            continue
        if not inside(x, z, -2):
            continue
        kind = next((k + ":" + t[k] for k in POI_KEYS if k in t), None)
        if not kind and t.get("name") and "building" in t:
            kind = "building:" + t["building"]      # a named building with no other tag is still a named place
        if not kind:
            continue
        poi = {"x": round(x, 2), "z": round(z, 2), "y": round(sample_h(x, z), 2), "kind": kind, "name": t.get("name"), "dir": t.get("direction")}
        if t.get("wikidata"):
            poi["wikidata"] = t["wikidata"]
        pois.append(poi)
    for w_ in ways:
        w_["y"] = [round(sample_h(min(max(x, X0), X1), min(max(z, Z0), Z1)), 2) for x, z in w_["p"]]
    hcount_full = {k: hcount.get(k, 0) for k in ("lidar", "bdtopo", "tag", "levels", "default")}
    meta["counts"] = {"buildings": len(buildings), "ways": len(ways), "walls": len(walls), "water": len(water), "areas": len(areas),
                      "pois": len(pois), "named": sum(1 for p in pois if p["name"])}
    meta["heightSources"] = hcount_full
    jdump({"buildings": buildings}, os.path.join(a.out, "buildings.json"), separators=(",", ":"))
    jdump({"ways": ways, "walls": walls, "water": water, "areas": areas, "pois": pois}, os.path.join(a.out, "features.json"), separators=(",", ":"))
    log(f"   {len(pois)} points of interest, {meta['counts']['named']} with a name")

    # ---------- 9. far relief rings
    rings = []
    spec = a.rings
    if spec == "auto":
        mid = int(min(max(4 * max(W, H), 2400), 4800) // 100 * 100)
        spec = f"mid:{max(mid, int(max(W, H) * 1.5))}:5,far:20000:25"
    if spec != "none":
        log("Far relief rings…")
        inner = max(W, H)
        for part in spec.split(","):
            m = re.fullmatch(RING, part)
            rname, size, rc = m.group(1), float(m.group(2)), float(m.group(3))
            if size <= inner:
                log(f"   ring {rname} ({size:g} m) does not contain the previous extent ({inner:g} m): skipped")
                continue
            n = int(round(size / rc))
            hs_ = size / 2
            ring = {"name": rname, "size": size, "n": n}
            if tier == "ign":
                fine = bool(lidar_layer and rc <= 10)       # LiDAR HD for a near ring, RGE ALTI for a far one
                arr = wms_float(lidar_layer if fine else IGN_RGE, -hs_, -hs_, hs_, hs_, n, n, "ring-" + rname)
                if fine and np.isnan(arr).any():
                    arr = np.where(np.isnan(arr), wms_float(IGN_RGE, -hs_, -hs_, hs_, hs_, n, n, "ring-rge-" + rname), arr)
                    ign_products.add("RGE ALTI")
                ign_products.add("LiDAR HD" if fine else "RGE ALTI")
                bad = np.isnan(arr)
                if bad.any():                       # sea, or the other side of a border: ask the global source
                    try:
                        arr = fill_from(arr, bad, terrarium(-hs_, -hs_, hs_, hs_, n, n, f"ring {rname} gaps ({bad.mean():.0%})"), rc)
                        ring["filled"] = round(float(bad.mean()), 4)
                    except RuntimeError as ex:
                        log("   could not fill the gaps of ring", rname, "from Terrarium:", ex)
                        arr = np.nan_to_num(arr, nan=0.0)
            else:
                arr = terrarium(-hs_, -hs_, hs_, hs_, n, n, "ring " + rname)
            arr = sea(arr)
            lo, hi = float(arr.min()), float(arr.max())
            np.round((arr - lo) / max(hi - lo, 0.01) * 65535).astype("<u2").tofile(os.path.join(a.out, rname + ".bin"))
            ring.update({"hmin": lo, "hmax": max(hi, lo + 0.01)})
            if ortho is not None:
                half = a.ring_ortho_px // 2
                im = Image.new("RGB", (half * 2, half * 2))
                for qz in range(2):
                    for qx in range(2):
                        im.paste(wms_rgb(IGN_ORTHO, -hs_ + qx * hs_, -hs_ + qz * hs_, -hs_ + (qx + 1) * hs_, -hs_ + (qz + 1) * hs_,
                                         half, half, "ring-ortho-" + rname), (qx * half, qz * half))
                im, painted = paint_blank(im, arr)
                im.save(os.path.join(a.out, rname + ".jpg"), quality=84)
                ring["ortho"] = half * 2
                if painted:
                    ring["orthoBlank"] = round(painted, 4)
                    log(f"   {rname}: {painted:.0%} of the orthophoto had no imagery (open sea, across a border): painted with a flat tint")
                if not a.no_low and half * 2 > 1024:
                    im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(a.out, rname + "_low.jpg"), quality=86)
                    ring["orthoLow"] = 1024
            rings.append(ring)
            inner = size
            log(f"   {rname}: {size:g} m at {rc:g} m, relief {lo:.0f}..{hi:.0f} m")
    meta["rings"] = rings

    # ---------- 10. meta and attribution
    if terrain_src:
        lines = sorted({TERRAIN_SOURCES[s][1] for s in terrain_src if s in TERRAIN_SOURCES})
        unknown = sorted(s for s in terrain_src if s not in TERRAIN_SOURCES)
        if unknown or not lines:
            lines.append("Terrain tiles: see https://github.com/tilezen/joerd/blob/master/docs/attribution.md (source not recognised: "
                         + (", ".join(unknown) or "no source header") + ")")
        sources.append({"id": "terrain-tiles", "use": "relief" if tier == "global" else "relief where IGN has no data (across a border, far rings)",
                        "name": "Terrain Tiles (Mapzen / Tilezen Joerd, hosted on AWS Open Data): " + ", ".join(sorted(terrain_src)),
                        "licence": "per source, attribution required", "attribution": "; ".join(lines),
                        "url": "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"})
    if ign_src:
        ign_src["name"] = "IGN - " + ", ".join(sorted(ign_products))
        ign_src["attribution"] = "© " + ign_src["name"]
    la, lo = utm_inverse(np.array([E0 + X0, E0 + X1]), np.array([N0 - Z1, N0 - Z0]), zone, south)
    meta["bounds"] = {"south": round(float(la[0]), 6), "west": round(float(lo[0]), 6), "north": round(float(la[1]), 6), "east": round(float(lo[1]), 6)}
    meta["sources"] = sources
    meta["built"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    jdump(meta, os.path.join(a.out, "meta.json"), indent=1)
    # a rebuild into the same folder with fewer options must not leave the files of the previous build behind
    stale = [] if meta["trees"] else ["trees.bin"]
    for sub, key in (("ortho", "orthoPx"), ("ortho_low", "orthoLowPx")):
        d = os.path.join(a.out, sub)
        if key not in meta and os.path.isdir(d):
            stale += [os.path.join(sub, f) for f in os.listdir(d) if re.fullmatch(r"\d+_\d+\.jpg", f)]
    if "orthoPx" not in meta:
        stale.append("ortho_overview.jpg")
    now = {r["name"]: r for r in rings}
    for rname in set(old_rings) | set(now):         # rings of the previous build that this one dropped, or built without image
        if re.fullmatch(r"[\w-]+", rname) and rname not in ("height", "trees"):
            stale += [rname + ext for ext, key in ((".bin", "name"), (".jpg", "ortho"), ("_low.jpg", "orthoLow")) if key not in now.get(rname, {})]
    for f in stale:
        if os.path.isfile(os.path.join(a.out, f)):
            os.remove(os.path.join(a.out, f))
            log("   removed a file left by a previous build:", f)
    for sub in ("ortho", "ortho_low"):
        d = os.path.join(a.out, sub)
        if os.path.isdir(d) and not os.listdir(d):
            os.rmdir(d)
    with open(os.path.join(a.out, "ATTRIBUTION.md"), "w", encoding="utf-8") as f:
        f.write(f"# Data credits - {name}\n\nShow these lines where players can read them (credits screen or page).\n\n")
        for s in sources:
            f.write(f"- **{s['name']}** ({s['use']}). {s['attribution']}. Licence: {s['licence']}. {s['url']}\n")
        f.write(f"\nBuilt {meta['built']} with real-place-world-data. Data retrieved on that date.\n")
    size = sum(os.path.getsize(os.path.join(r_, f)) for r_, _, fs in os.walk(a.out) for f in fs) / 1e6
    log(f"OK -> {os.path.abspath(a.out)}  ({size:.1f} MB, {net.requests} downloads, {time.time() - t_start:.0f} s)")
    check = os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_world.py")
    try:
        check = min(check, os.path.relpath(check), key=len)
    except ValueError:                              # another drive on Windows
        pass
    log(f'Next: python3 "{check}" "{a.out}"   then open the preview it draws')


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as ex:                      # a service that is down, a cache miss with --offline
        sys.exit(f"build_world: {ex}")
