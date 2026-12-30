#!/usr/bin/env python3
"""sample_world.py - write a small synthetic world folder, with no network.

  python3 sample_world.py --out public/world
  python3 sample_world.py --out public/world --size 600 --seed 3 --no-ortho

The folder follows WORLD-FORMAT.md (format 1): meta.json, height.bin, buildings.json,
features.json, the three masks, trees.bin, one far relief ring and, unless --no-ortho, a
painted stand-in for the orthophoto tiles. It is a hillside village that exists nowhere:
a main street, two lanes, a footpath, a brook and a pond, about fifty houses, a chapel, a
wood. Use it to run a runtime before you have real data, and as a fixture in tests: the
same --seed gives the same world.

Nothing here is measured. The format has no value that says "synthetic", so the fields
that name a source carry the nearest legal one (tier "global", src "osm", hsrc "default")
and meta.json adds "synthetic": true. Never present this folder as a real place.

Needs Python 3.9+, numpy and Pillow. Standard library otherwise.
"""
import argparse
import datetime
import json
import math
import os
import random
import struct
import sys

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
except ImportError as ex:                                    # say which one, and how to get it
    sys.exit(f"sample_world.py needs numpy and Pillow ({ex}). Install them with: python3 -m pip install numpy pillow")

MARGIN = 30.0                                                # features may run this far outside the playable area
ROOFS = ["#8a5244", "#7d4a3c", "#6f7c88", "#8c8f8a", "#9a5b46", "#5f6a70", "#a0522d"]


def relief(x, z):
    """Altitude in metres at local (x east, z south). One formula for the playable area and the ring,
    so that they agree at the border. A valley that opens to the south, hills rising all around."""
    x, z = np.asarray(x, np.float64), np.asarray(z, np.float64)
    r = np.hypot(x, z)
    a = np.arctan2(z, x)
    y = 320 - 0.05 * z                                                        # the whole place tilts down to the south
    y = y + 22 * (1 - np.exp(-((x - 70) / 130) ** 2))                         # the brook's valley, a little east of the centre
    y = y + (5 * np.sin(x / 47 + 1.0) * np.cos(z / 61) + 2.5 * np.sin((x + z) / 23)) * np.exp(-(r / 450) ** 2)   # small bumps, near the village only
    y = y + 0.32 * np.maximum(r - 260, 0) * (0.62 + 0.38 * np.sin(a * 3 + 1.2))  # the hills around, three shoulders
    y = y + 55 * np.sin(x / 310 + 0.4) * np.sin(z / 270 - 0.8) * np.clip((r - 200) / 400, 0, 1)
    y = y + 28 * np.sin(x / 130 - z / 170 + 2.0) * np.clip((r - 300) / 500, 0, 1)   # ridges and gullies on the slopes
    return y


class Grid:
    """The ground: gridW x gridH samples at cell centres, row 0 at the north edge (WORLD-FORMAT.md section 4)."""

    def __init__(self, width, height, cell):
        self.w, self.h, self.cell = int(round(width / cell)), int(round(height / cell)), cell
        self.x0, self.z0 = -width / 2, -height / 2
        self.xs = self.x0 + (np.arange(self.w) + 0.5) * cell
        self.zs = self.z0 + (np.arange(self.h) + 0.5) * cell
        self.a = relief(self.xs[None, :], self.zs[:, None]).astype(np.float64)

    def at(self, x, z):
        """Bilinear altitude, clamped at the edges: the reference formula of the format."""
        i = min(max((x - self.x0) / self.cell - 0.5, 0), self.w - 1.001)
        j = min(max((z - self.z0) / self.cell - 0.5, 0), self.h - 1.001)
        i0, j0 = int(i), int(j)
        fx, fz, a = i - i0, j - j0, self.a
        return float((a[j0, i0] * (1 - fx) + a[j0, i0 + 1] * fx) * (1 - fz) + (a[j0 + 1, i0] * (1 - fx) + a[j0 + 1, i0 + 1] * fx) * fz)

    def window(self, x_lo, x_hi, z_lo, z_hi):
        i0 = max(int(math.floor((x_lo - self.x0) / self.cell)), 0)
        i1 = min(int(math.ceil((x_hi - self.x0) / self.cell)), self.w)
        j0 = max(int(math.floor((z_lo - self.z0) / self.cell)), 0)
        j1 = min(int(math.ceil((z_hi - self.z0) / self.cell)), self.h)
        return i0, i1, j0, j1

    def quantise(self):
        """Round to what a 16-bit file can hold, so that every stored altitude is one a reader finds again."""
        lo, hi = float(self.a.min()), float(self.a.max())
        q = np.round((self.a - lo) / (hi - lo) * 65535).astype("<u2")
        self.a = lo + q.astype(np.float64) * (hi - lo) / 65535
        return q, lo, hi


def resample(pts, step):
    out = [pts[0]]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        n = max(1, int(math.ceil(math.hypot(bx - ax, bz - az) / step)))
        out += [(ax + (bx - ax) * k / n, az + (bz - az) * k / n) for k in range(1, n + 1)]
    return out


def dist_to_line(x, z, pts):
    best = 1e9
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        dx, dz = bx - ax, bz - az
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1e-9)))
        best = min(best, math.hypot(x - ax - dx * t, z - az - dz * t))
    return best


def signed_area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))


def flatten_road(grid, pts, width):
    """Flat cross-section, long profile smoothed over about 16 m: what the format promises for drivable roads."""
    line = resample(pts, 1.0)
    raw = np.array([grid.at(x, z) for x, z in line])
    k = 8
    padded = np.concatenate([np.full(k, raw[0]), raw, np.full(k, raw[-1])])
    smooth = np.convolve(padded, np.ones(2 * k + 1) / (2 * k + 1), mode="valid")
    half, bank = width / 2 + 0.8, 2.5
    target = np.zeros_like(grid.a)
    near = np.full(grid.a.shape, 1e9)
    for (x, z), y in zip(line, smooth):
        i0, i1, j0, j1 = grid.window(x - half - bank, x + half + bank, z - half - bank, z + half + bank)
        if i1 <= i0 or j1 <= j0:
            continue
        d = np.hypot(grid.xs[None, i0:i1] - x, grid.zs[j0:j1, None] - z)
        closer = d < near[j0:j1, i0:i1]
        near[j0:j1, i0:i1][closer] = d[closer]
        target[j0:j1, i0:i1][closer] = y
    weight = np.clip(1 - (near - half) / bank, 0, 1)
    weight = weight * weight * (3 - 2 * weight)
    grid.a = grid.a * (1 - weight) + target * weight


def level_under(grid, poly, level=None, grow=1.0, bank=1.6):
    """A level terrace under a footprint, joined to the slope by a bank about 3 m wide."""
    xs, zs = [p[0] for p in poly], [p[1] for p in poly]
    pad = grow + 3 * bank
    i0, i1, j0, j1 = grid.window(min(xs) - pad, max(xs) + pad, min(zs) - pad, max(zs) + pad)
    if i1 <= i0 or j1 <= j0:
        return
    k = 4                                                    # draw at 4 px per cell, then average: a soft, exact edge
    im = Image.new("L", ((i1 - i0) * k, (j1 - j0) * k), 0)
    px = [((x - grid.x0) / grid.cell - i0) * k for x in xs]
    pz = [((z - grid.z0) / grid.cell - j0) * k for z in zs]
    ImageDraw.Draw(im).polygon(list(zip(px, pz)), fill=255)
    inside = np.asarray(im.resize((i1 - i0, j1 - j0), Image.BOX), np.float64) / 255
    if level is None:
        vals = grid.a[j0:j1, i0:i1][inside > 0.5]
        level = float(np.median(vals)) if vals.size else grid.at(sum(xs) / len(xs), sum(zs) / len(zs))
    reach = 2 * int(grow * k / grid.cell) + 1
    wide = (im.filter(ImageFilter.MaxFilter(reach)) if reach > 1 else im).filter(ImageFilter.GaussianBlur(bank * k / grid.cell))
    weight = np.clip(np.asarray(wide.resize((i1 - i0, j1 - j0), Image.BOX), np.float64) / 255 * 1.6, 0, 1)
    grid.a[j0:j1, i0:i1] = grid.a[j0:j1, i0:i1] * (1 - weight) + level * weight


def rect(cx, cz, ux, uz, half_u, half_v, wing=None):
    """Footprint of a house: a rectangle along the unit vector (ux, uz), or an L when `wing` is given."""
    if wing:
        wu, wv = wing                                        # the wing sticks out of the +v side over the first `wu` of the length
        loc = [(-half_u, -half_v), (half_u, -half_v), (half_u, half_v), (-half_u + wu, half_v), (-half_u + wu, half_v + wv), (-half_u, half_v + wv)]
    else:
        loc = [(-half_u, -half_v), (half_u, -half_v), (half_u, half_v), (-half_u, half_v)]
    p = [[round(cx + u * ux - v * uz, 2), round(cz + u * uz + v * ux, 2)] for u, v in loc]
    return p if signed_area(p) > 0 else p[::-1]              # the format fixes the orientation: positive signed area


def build(args):
    rnd = random.Random(args.seed)
    size, tile, cell = args.size, 200, 1.0
    half = size / 2
    grid = Grid(size, size, cell)
    s = half / 200                                           # the layout below is drawn for 400 m and scaled

    # ---- the streets: (name, kind, width, surface class, sidewalk, centre line)
    main = [(-half - 28, 46 * s), (-120 * s, 30 * s), (-40 * s, 4 * s), (30 * s, -6 * s), (120 * s, 12 * s), (half + 28, -8 * s)]
    ways_src = [
        ("High Street", "residential", 5.5, 0, 1, main),
        ("Mill Lane", "residential", 4.0, 0, 0, [(-40 * s, 4 * s), (-52 * s, -60 * s), (-30 * s, -120 * s), (-44 * s, -half - 28)]),
        ("Orchard Road", "service", 3.5, 1, 0, [(30 * s, -6 * s), (44 * s, 70 * s), (20 * s, 130 * s), (36 * s, half + 28)]),
        ("Ridge Path", "path", 1.4, 2, 0, [(-120 * s, 30 * s), (-150 * s, -40 * s), (-170 * s, -110 * s), (-150 * s, -170 * s)]),
    ]
    brook = [(92 * s, -half - 28), (84 * s, -150 * s), (96 * s, -100 * s), (82 * s, -62 * s)]
    pond_c, pond_r = (80 * s, -48 * s), (15.0, 10.0)
    pond = [[round(pond_c[0] + pond_r[0] * math.cos(t / 16 * math.tau), 2), round(pond_c[1] + pond_r[1] * math.sin(t / 16 * math.tau), 2)] for t in range(16)]
    green = [[-18.0, 14.0], [14.0, 8.0], [18.0, 30.0], [-14.0, 36.0]]
    green = [[round(x * s, 2), round(z * s, 2)] for x, z in green]
    wood = [[-half + 6, -half + 6], [-80 * s, -half + 6], [-96 * s, -150 * s], [-130 * s, -96 * s], [-half + 6, -70 * s]]
    wood = [[round(x, 2), round(z, 2)] for x, z in wood]

    def clear_of_roads(x, z, room):
        return all(dist_to_line(x, z, pts) > w / 2 + room for _, _, w, _, _, pts in ways_src)

    # ---- the houses: along each street, both sides, turned to face it
    houses = []                                              # (cx, cz, ux, uz, half_u, half_v, wing, kind, name)

    def try_place(cx, cz, ux, uz, hu, hv, wing=None, kind="house", name=None):
        reach = math.hypot(hu, hv + (wing[1] if wing else 0))
        if abs(cx) > half - reach - 8 or abs(cz) > half - reach - 8:
            return False
        if not clear_of_roads(cx, cz, min(hu, hv) + 1.5) or dist_to_line(cx, cz, brook) < reach + 4:
            return False
        if math.hypot(cx - pond_c[0], cz - pond_c[1]) < reach + 18 or (abs(cx - 0) < 26 * s + reach and 4 * s - reach < cz < 40 * s + reach):
            return False
        if any(math.hypot(cx - h[0], cz - h[1]) < reach + math.hypot(h[4], h[5]) + 1.5 for h in houses):
            return False
        houses.append((cx, cz, ux, uz, hu, hv, wing, kind, name))
        return True

    try_place(-66 * s, 46 * s, 0.97, -0.24, 11.0, 5.0, None, "church", "Sample Chapel")      # set back from the main street
    try_place(52 * s, 16 * s, 0.98, 0.18, 8.0, 6.5, None, "commercial", "Corner Shop")
    for _, kind, w, _, _, pts in ways_src:
        if kind == "path":
            continue
        line = resample(pts, 1.0)
        k = 12
        while k < len(line) - 12:
            (ax, az), (bx, bz) = line[k - 1], line[k + 1]
            tl = math.hypot(bx - ax, bz - az) or 1.0
            ux, uz = (bx - ax) / tl, (bz - az) / tl
            for side in (1, -1):
                hu, hv = rnd.uniform(4.0, 7.0), rnd.uniform(3.2, 4.6)
                wing = (rnd.uniform(3.0, 4.5), rnd.uniform(2.5, 4.0)) if rnd.random() < 0.22 else None
                back = w / 2 + rnd.uniform(3.0, 6.5) + hv
                if side == -1 and wing:
                    back += wing[1]                          # the wing points away from the street on both sides
                cx, cz = line[k][0] - uz * back * side, line[k][1] + ux * back * side
                try_place(cx, cz, ux * side, uz * side, hu, hv, wing)
            k += rnd.randint(13, 19)

    # ---- condition the ground: roads first, then a terrace under each house, then the pond
    for _, kind, w, _, _, pts in ways_src:
        if kind != "path":
            flatten_road(grid, pts, w)
    footprints = [rect(cx, cz, ux, uz, hu, hv, wing) for cx, cz, ux, uz, hu, hv, wing, _, _ in houses]
    for p in footprints:
        level_under(grid, p)
    pond_level = min(grid.at(x, z) for x, z in pond) - 0.4
    level_under(grid, pond, level=pond_level, grow=0.0, bank=1.0)
    q16, hmin, hmax = grid.quantise()

    # ---- buildings.json
    buildings = []
    for n, (p, (cx, cz, ux, uz, hu, hv, wing, kind, name)) in enumerate(zip(footprints, houses)):
        ground = [grid.at(x, z) for x, z in p]
        big = kind in ("church", "commercial")
        shape = "gable" if kind == "church" else "flat" if kind == "commercial" else rnd.choice(["gable", "gable", "gable", "hip", "hip", "shed"])
        eave = 7.0 if kind == "church" else 4.2 if kind == "commercial" else round(rnd.choice([2.8, 3.0, 3.2, 5.6, 6.0]), 2)
        rise = 0.15 if shape == "flat" else 5.0 if kind == "church" else round(rnd.uniform(1.2, 2.6), 2)
        tags = {"amenity": "place_of_worship"} if kind == "church" else {"shop": "convenience"} if kind == "commercial" else {}
        buildings.append({
            "id": 1000 + n, "src": "osm", "p": p,
            "g": round(min(ground), 2), "gmax": round(max(ground), 2),
            "eave": eave, "ridge": round(eave + rise, 2), "hsrc": "default",
            "shape": shape, "axis": [round(ux, 4), round(uz, 4)],
            "roof": "#8a8a86" if shape == "flat" else rnd.choice(ROOFS), "csrc": "default",
            "area": round(abs(signed_area(p)), 1), "lidar": False,
            "type": kind if big else "house", "name": name, "tags": tags,
        })

    # ---- features.json
    def clip(pts):
        lim = half + MARGIN
        return [[round(max(-lim, min(lim, x)), 2), round(max(-lim, min(lim, z)), 2)] for x, z in pts]

    ways = []
    for n, (name, kind, w, cls, sw, pts) in enumerate(ways_src):
        p = clip(resample(pts, 8.0))
        ways.append({"id": 2000 + n, "p": p, "y": [round(grid.at(x, z), 2) for x, z in p], "w": w, "kind": kind,
                     "cls": cls, "name": name, "bridge": False, "tunnel": False, "sw": sw})
    lane = resample(ways_src[1][5][1:3], 6.0)                # a garden wall along the east side of Mill Lane
    wall_line = [(ax - (bz - az) / 6.0 * 3.4, az + (bx - ax) / 6.0 * 3.4) for (ax, az), (bx, bz) in zip(lane, lane[1:])]
    walls = [{"p": clip(wall_line), "kind": "wall", "h": 1.1},
             {"p": clip(green + green[:1]), "kind": "hedge", "h": None}]
    water = [{"p": clip(resample(brook, 6.0)), "kind": "stream", "name": "Mill Brook", "w": 2.0, "tunnel": False}]
    areas = [{"p": pond, "kind": "water", "name": "Mill Pond", "closed": True},
             {"p": green, "kind": "park", "name": "Village Green", "closed": True},
             {"p": wood, "kind": "wood", "name": "North Wood", "closed": True}]

    def poi(x, z, kind, name):
        return {"x": round(x, 2), "z": round(z, 2), "y": round(grid.at(x, z), 2), "kind": kind, "name": name, "dir": None}

    pois = [poi(0.0, 22 * s, "place:village", "Sampleton"), poi(2 * s, 24 * s, "amenity:fountain", "Green Fountain"),
            poi(-150 * s, -168 * s, "tourism:viewpoint", "Ridge View"), poi(pond_c[0] - 20, pond_c[1], "amenity:bench", None)]
    for b in buildings:
        if b["name"]:
            cx, cz = sum(q[0] for q in b["p"]) / len(b["p"]), sum(q[1] for q in b["p"]) / len(b["p"])
            pois.append(poi(cx, cz, "amenity:place_of_worship" if b["type"] == "church" else "shop:convenience", b["name"]))

    # ---- trees: a wood in the north-west corner, a line along the brook, a few in gardens
    def tree_ok(x, z):
        if abs(x) > half - 2 or abs(z) > half - 2 or not clear_of_roads(x, z, 2.5):
            return False
        if math.hypot((x - pond_c[0]) / (pond_r[0] + 2), (z - pond_c[1]) / (pond_r[1] + 2)) < 1:
            return False
        return all(math.hypot(x - h[0], z - h[1]) > math.hypot(h[4], h[5]) + 3 for h in houses)

    trees, tries = [], 0
    while len(trees) < int(260 * s * s) and tries < 20000:
        tries += 1
        u, v = rnd.random(), rnd.random()
        if rnd.random() < 0.62:                              # the wood: denser towards the corner
            x, z = -half + (half * 0.75) * u * u, -half + (half * 0.75) * v * v
        elif rnd.random() < 0.5:
            bx, bz = rnd.choice(resample(brook, 3.0))
            x, z = bx + rnd.uniform(-9, 9), bz + rnd.uniform(-9, 9)
        else:
            x, z = rnd.uniform(-half, half), rnd.uniform(-half, half)
        if tree_ok(x, z) and all(math.hypot(x - t[0], z - t[1]) > 3.2 for t in trees[-60:]):
            h = rnd.uniform(6, 16)
            g = rnd.uniform(0.3, 0.44)
            trees.append((x, z, h, h * rnd.uniform(0.22, 0.34), g * 0.62, g, g * 0.45, rnd.random()))

    # ---- write the folder
    out = args.out
    os.makedirs(out, exist_ok=True)
    q16.tofile(os.path.join(out, "height.bin"))
    with open(os.path.join(out, "trees.bin"), "wb") as f:
        for t in trees:
            f.write(struct.pack("<8f", *t))

    rings = []
    if not args.no_ring:
        ring_size, n = 2400.0, 240
        c = -ring_size / 2 + (np.arange(n) + 0.5) * ring_size / n
        ra = relief(c[None, :], c[:, None])
        lo, hi = float(ra.min()), float(ra.max())
        np.round((ra - lo) / (hi - lo) * 65535).astype("<u2").tofile(os.path.join(out, "mid.bin"))
        rings.append({"name": "mid", "size": ring_size, "n": n, "hmin": round(lo, 3), "hmax": round(hi, 3)})

    # masks: surface 0.5 m (R asphalt, G paving, B earth), built 0.5 m, veg 1 m (R low, G canopy, B green ground)
    def canvas(res, mode):
        return Image.new(mode, (int(round(size / res)), int(round(size / res))), 0)

    def px(pts, res):
        return [((x + half) / res, (z + half) / res) for x, z in pts]

    surface = canvas(0.5, "RGB")
    d = ImageDraw.Draw(surface)
    for _, _, w, cls, _, pts in ways_src:
        d.line(px(resample(pts, 2.0), 0.5), fill=[(255, 0, 0), (0, 255, 0), (0, 0, 255)][cls], width=max(1, int(round(w / 0.5))), joint="curve")
    surface = surface.filter(ImageFilter.GaussianBlur(0.8))
    built = canvas(0.5, "L")
    d = ImageDraw.Draw(built)
    for p in footprints:
        d.polygon(px(p, 0.5), fill=255)
    built = built.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1.0))      # widened by 1.5 m, as the format says
    veg = canvas(1.0, "RGB")
    d = ImageDraw.Draw(veg)
    d.rectangle([0, 0, veg.width, veg.height], fill=(0, 0, 255))
    d.polygon(px(wood, 1.0), fill=(90, 0, 255))
    for x, z, h, r, *_ in trees:
        cx, cz = (x + half), (z + half)
        d.ellipse([cx - r, cz - r, cx + r, cz + r], fill=(0, 255, 255))
    hard = np.maximum(np.asarray(surface.resize(veg.size)).max(axis=2), np.asarray(built.resize(veg.size))) / 255      # nothing grows on a road or under a roof
    veg = Image.fromarray((np.asarray(veg) * (1 - np.clip(hard * 2, 0, 1))[..., None]).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
    surface.save(os.path.join(out, "surface.png"))
    built.save(os.path.join(out, "built.png"))
    veg.save(os.path.join(out, "veg.png"))

    meta = {
        "format": 1, "name": "Sampleton (synthetic sample, not a real place)", "tier": "global", "synthetic": True,
        "lat0": 0.0, "lon0": 3.0, "crs": "EPSG:32631", "E0": 500000.0, "N0": 0.0, "trueNorth": 0.0, "scale": 0.9996,
        "width": size, "height": size, "tile": tile, "cell": cell, "gridW": grid.w, "gridH": grid.h,
        "hmin": round(hmin, 6), "hmax": round(hmax, 6), "seaClamped": True,
        "dem": {"source": "sample_world.py (a formula)", "res": cell, "holes": 0.0},
        "masks": {"surface": 0.5, "built": 0.5, "veg": 1.0},
        "trees": len(trees), "treeSource": "sample_world.py (scattered at random)",
        "rings": rings,
        "counts": {"buildings": len(buildings), "ways": len(ways), "walls": len(walls), "water": len(water),
                   "areas": len(areas), "pois": len(pois), "named": sum(1 for p in pois if p["name"])},
        "heightSources": {"lidar": 0, "bdtopo": 0, "tag": 0, "levels": 0, "default": len(buildings)},
        "sources": [{"id": "synthetic", "use": "everything", "name": "sample_world.py", "licence": "CC0 1.0",
                     "attribution": "Synthetic sample world: not a real place", "url": "https://creativecommons.org/publicdomain/zero/1.0/"}],
        "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
    }

    if not args.no_ortho:
        meta["orthoPx"], meta["orthoLowPx"] = 800, 512
        paint_ortho(out, size, tile, grid, ways_src, footprints, buildings, trees, pond, brook, green, rnd)

    # hmin and hmax are rounded in meta.json: the y values stored above were computed with the exact ones, and
    # 1e-6 m of difference is far below the 2 cm a reader is asked to find again
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    with open(os.path.join(out, "buildings.json"), "w", encoding="utf-8") as f:
        json.dump({"buildings": buildings}, f, separators=(",", ":"))
    with open(os.path.join(out, "features.json"), "w", encoding="utf-8") as f:
        json.dump({"ways": ways, "walls": walls, "water": water, "areas": areas, "pois": pois}, f, separators=(",", ":"))
    with open(os.path.join(out, "ATTRIBUTION.md"), "w", encoding="utf-8") as f:
        f.write("# Attribution\n\nSynthetic sample world written by sample_world.py. Not a real place, no third-party data. CC0 1.0.\n")
    total = sum(os.path.getsize(os.path.join(r, n)) for r, _, names in os.walk(out) for n in names)
    print(f"OK -> {out}  ({size} x {size} m, {len(buildings)} buildings, {len(ways)} ways, {len(trees)} trees, "
          f"relief {hmin:.0f}..{hmax:.0f} m, {'painted orthophoto' if not args.no_ortho else 'no orthophoto'}, "
          f"{len(rings)} ring(s), {total / 1e6:.1f} MB)")
    return meta


def paint_ortho(out, size, tile, grid, ways_src, footprints, buildings, trees, pond, brook, green, rnd):
    """A painted stand-in for the orthophoto: 0.25 m per pixel, seen from above, roofs included as on a real one."""
    res, half = 0.25, size / 2
    n = int(round(size / res))
    rs = np.random.default_rng(rnd.randrange(1 << 30))
    coarse = rs.random((n // 64 + 2, n // 64 + 2)).astype(np.float32)
    patches = np.asarray(Image.fromarray((coarse * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC), np.float32) / 255
    grain = rs.random((n, n)).astype(np.float32)
    slope_z, slope_x = np.gradient(grid.a)
    light = np.clip(1 + 0.64 * slope_x - 0.79 * slope_z, 0.6, 1.4).astype(np.float32)   # the sun of the photograph, in the south-west
    light = np.asarray(Image.fromarray(light).resize((n, n), Image.BILINEAR))
    base = np.stack([62 + 26 * patches, 92 + 30 * patches, 44 + 14 * patches], -1) * (0.9 + 0.2 * grain[..., None]) * light[..., None]
    im = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)

    def px(pts):
        return [((x + half) / res, (z + half) / res) for x, z in pts]

    d.polygon(px(green), fill=(96, 132, 62))
    d.polygon(px(pond), fill=(52, 84, 96))
    d.line(px(resample(brook, 2.0)), fill=(58, 90, 100), width=int(2.0 / res), joint="curve")
    for _, _, w, cls, _, pts in ways_src:
        d.line(px(resample(pts, 2.0)), fill=[(92, 92, 96), (150, 146, 138), (134, 112, 86)][cls], width=max(2, int(w / res)), joint="curve")
    for p, b in zip(footprints, buildings):
        c = tuple(int(b["roof"][k:k + 2], 16) for k in (1, 3, 5))
        d.polygon(px(p), fill=c, outline=tuple(int(v * 0.7) for v in c))
    for x, z, h, r, cr, cg, cb, _ in trees:
        cx, cz = (x + half) / res, (z + half) / res
        d.ellipse([cx - r / res + 4, cz - r / res - 4, cx + r / res + 4, cz + r / res - 4], fill=(34, 50, 30))       # its shadow, to the north-east
        d.ellipse([cx - r / res, cz - r / res, cx + r / res, cz + r / res], fill=(int(cr * 255), int(cg * 255), int(cb * 255)))
    im = im.filter(ImageFilter.GaussianBlur(1.1))
    os.makedirs(os.path.join(out, "ortho"), exist_ok=True)
    os.makedirs(os.path.join(out, "ortho_low"), exist_ok=True)
    tp = int(round(tile / res))
    for tz in range(int(size // tile)):
        for tx in range(int(size // tile)):
            t = im.crop((tx * tp, tz * tp, (tx + 1) * tp, (tz + 1) * tp))
            t.save(os.path.join(out, "ortho", f"{tx}_{tz}.jpg"), quality=86)
            t.resize((512, 512), Image.LANCZOS).save(os.path.join(out, "ortho_low", f"{tx}_{tz}.jpg"), quality=82)
    im.resize((min(n, 1024), min(n, 1024)), Image.LANCZOS).save(os.path.join(out, "ortho_overview.jpg"), quality=84)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="world", help="folder to write (default: world). Existing files of the same name are replaced")
    ap.add_argument("--size", type=int, default=400, help="side of the playable square in metres, a multiple of 200 (default 400)")
    ap.add_argument("--seed", type=int, default=7, help="same seed, same world (default 7)")
    ap.add_argument("--no-ortho", action="store_true", help="no painted orthophoto: the folder then looks like a place without imagery")
    ap.add_argument("--no-ring", action="store_true", help="no far relief ring")
    args = ap.parse_args()
    if args.size < 200 or args.size % 200:
        ap.error("--size must be a multiple of 200 (the tile size), at least 200")
    try:
        build(args)
    except OSError as e:                # a folder that cannot be written: one line, not a traceback
        sys.exit(f"sample_world.py: {e}")


if __name__ == "__main__":
    main()
