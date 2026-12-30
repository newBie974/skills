#!/usr/bin/env python3
"""Validate a world data folder against WORLD-FORMAT.md and draw the preview a human can judge in ten seconds.

  check_world.py world/                      -> report on stdout, preview in captures/world-preview.png
  check_world.py world/ --preview out.png    -> choose where the preview goes
  check_world.py world/ --json report.json   -> machine-readable report as well
  check_world.py world/ --landmarks          -> also compare the landmarks with their Wikidata coordinates

The preview has three views: the data (relief shading, contours, buildings coloured by where their height
comes from, roads, water, names, a cross at the centre), the orthophoto with the footprints drawn over it (they
must sit on the roofs: if they do not, the projection or an axis is wrong), and the far relief with the playable
area outlined.

Where there is no orthophoto, --landmarks is the second source: the named places that carry a Wikidata id are
compared with the coordinates Wikidata holds for them. It is the only option that uses the network (one request,
through curl when it is on the PATH), and it never changes the exit code.

Exit code 0 when the folder is valid (warnings allowed), 1 when a loader written from WORLD-FORMAT.md would break.
Needs Python 3.9+, numpy, Pillow.
"""
import argparse, json, math, os, re, shutil, subprocess, sys, urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFont

Image.MAX_IMAGE_PIXELS = None
HSRC = ("lidar", "bdtopo", "tag", "levels", "default")
SHAPES = ("hip", "gable", "shed", "flat")
MARGIN = 30.5            # geometry is clipped to the playable area plus 30 m
UA = "real-place-world-data/1.0"
WIKIDATA = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids="
# kinds a resident names first; shops and restaurants change and come last
LANDMARKS = {"amenity:place_of_worship", "amenity:townhall", "amenity:school", "amenity:fountain", "tourism:museum", "tourism:attraction",
             "tourism:viewpoint", "natural:peak", "railway:station", "man_made:lighthouse", "man_made:tower"}


class Report:
    def __init__(self):
        self.errors, self.warnings, self.notes = [], [], []

    def err(self, msg):
        if len(self.errors) < 60:
            self.errors.append(msg)

    def warn(self, msg):
        self.warnings.append(msg)

    def need(self, cond, msg):
        if not cond:
            self.err(msg)
        return bool(cond)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def is_pts(p, n):
    return isinstance(p, list) and len(p) >= n and all(isinstance(q, list) and len(q) == 2 and is_num(q[0]) and is_num(q[1]) for q in p)


def signed_area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))


def load_json(folder, name, rep):
    path = os.path.join(folder, name)
    if not rep.need(os.path.isfile(path), f"{name}: missing"):
        return None
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as ex:
        rep.err(f"{name}: not valid JSON ({ex})")
        return None


def image_size(path):
    with Image.open(path) as im:
        return im.size, im.mode


def validate(folder, rep):
    """Returns everything the preview needs, or None when the folder cannot even be read."""
    W = {"folder": folder}
    meta = load_json(folder, "meta.json", rep)
    if meta is None:
        return None
    W["meta"] = meta
    rep.need(meta.get("format") == 1, f"meta.format: expected 1, got {meta.get('format')!r}")
    for k in ("lat0", "lon0", "E0", "N0", "trueNorth", "scale", "width", "height", "tile", "cell", "gridW", "gridH", "hmin", "hmax"):
        rep.need(is_num(meta.get(k)), f"meta.{k}: missing or not a number")
    rep.need(isinstance(meta.get("name"), str) and meta.get("name"), "meta.name: missing")
    rep.need(meta.get("tier") in ("ign", "global"), "meta.tier: expected 'ign' or 'global'")
    rep.need(isinstance(meta.get("crs"), str) and meta.get("crs", "").startswith("EPSG:"), "meta.crs: expected 'EPSG:<code>'")
    rep.need(isinstance(meta.get("trees"), int), "meta.trees: missing or not an integer")
    rep.need(isinstance(meta.get("masks"), dict), "meta.masks: missing")
    rep.need(isinstance(meta.get("rings"), list), "meta.rings: missing (use [] when there is none)")
    rep.need(isinstance(meta.get("sources"), list) and meta.get("sources"), "meta.sources: missing or empty (attribution is not optional)")
    if rep.errors:
        return None
    w, h, cell, gw, gh = meta["width"], meta["height"], meta["cell"], meta["gridW"], meta["gridH"]
    rep.need(gw == round(w / cell) and gh == round(h / cell), "meta.gridW/gridH do not match width/height divided by cell")
    rep.need(w % meta["tile"] == 0 and h % meta["tile"] == 0, "meta.width/height are not multiples of meta.tile")
    rep.need(meta["hmax"] > meta["hmin"], "meta.hmax must be above meta.hmin")
    x0, z0 = -w / 2, -h / 2
    inside = lambda x, z, m=0.0: x0 - m <= x <= -x0 + m and z0 - m <= z <= -z0 + m

    # ---- height.bin
    hp = os.path.join(folder, "height.bin")
    height = None
    if rep.need(os.path.isfile(hp), "height.bin: missing"):
        if rep.need(os.path.getsize(hp) == gw * gh * 2, f"height.bin: {os.path.getsize(hp)} bytes, expected gridW*gridH*2 = {gw * gh * 2}"):
            height = meta["hmin"] + np.fromfile(hp, "<u2").reshape(gh, gw).astype(np.float32) * (meta["hmax"] - meta["hmin"]) / 65535
            if meta["hmax"] - meta["hmin"] < 0.5:
                rep.warn("The relief spans less than 0.5 m: either the place is flat or the elevation source failed.")
            holes = meta.get("dem", {}).get("holes", 0)
            if is_num(holes) and holes > 0.05:
                rep.warn(f"{holes:.0%} of the ground cells were empty in the main elevation source and come from a coarser one: "
                         "look for a seam, or rebuild with --source global.")
    W["height"] = height

    def ground(x, z):
        if height is None:
            return None
        i = min(max(int((x - x0) / cell), 0), gw - 1)
        j = min(max(int((z - z0) / cell), 0), gh - 1)
        return float(height[j, i])

    # ---- buildings.json
    bj = load_json(folder, "buildings.json", rep)
    buildings = bj.get("buildings") if isinstance(bj, dict) else None
    if bj is not None and rep.need(isinstance(buildings, list), "buildings.json: expected {\"buildings\": [...]}"):
        off = 0
        for k, b in enumerate(buildings):
            tag = f"buildings[{k}]"
            if not rep.need(isinstance(b, dict) and is_pts(b.get("p"), 3), f"{tag}.p: expected at least 3 [x, z] points"):
                continue
            ok = True
            for key in ("g", "gmax", "eave", "ridge", "area"):
                ok &= rep.need(is_num(b.get(key)), f"{tag}.{key}: missing or not a number")
            ok &= rep.need(isinstance(b.get("id"), int), f"{tag}.id: expected an integer")
            ok &= rep.need(b.get("src") in ("osm", "bdtopo"), f"{tag}.src: expected 'osm' or 'bdtopo'")
            ok &= rep.need(b.get("hsrc") in HSRC, f"{tag}.hsrc: expected one of {HSRC}")
            ok &= rep.need(b.get("shape") in SHAPES, f"{tag}.shape: expected one of {SHAPES}")
            ok &= rep.need(b.get("csrc") in ("ortho", "tag", "default"), f"{tag}.csrc: expected 'ortho', 'tag' or 'default'")
            ok &= rep.need(isinstance(b.get("roof"), str) and re.fullmatch(r"#[0-9a-f]{6}", b.get("roof", "")), f"{tag}.roof: expected '#rrggbb' in lower case")
            ok &= rep.need(isinstance(b.get("lidar"), bool), f"{tag}.lidar: expected a boolean")
            ok &= rep.need(isinstance(b.get("tags"), dict), f"{tag}.tags: expected an object")
            ax = b.get("axis")
            ok &= rep.need(isinstance(ax, list) and len(ax) == 2 and all(is_num(v) for v in ax) and abs(math.hypot(*ax) - 1) < 0.01, f"{tag}.axis: expected a unit [x, z] vector")
            if not ok:
                continue
            rep.need(b["ridge"] >= b["eave"] > 0, f"{tag}: ridge must be >= eave > 0")
            rep.need(b["gmax"] >= b["g"], f"{tag}: gmax must be >= g")
            rep.need(signed_area(b["p"]) > 0, f"{tag}.p: ring must have a positive signed area (see WORLD-FORMAT.md)")
            cx, cz = sum(q[0] for q in b["p"]) / len(b["p"]), sum(q[1] for q in b["p"]) / len(b["p"])
            rep.need(inside(cx, cz), f"{tag}: centre outside the playable area")
            gh_ = ground(cx, cz)
            if gh_ is not None and abs(gh_ - b["g"]) > 3 + (b["gmax"] - b["g"]):
                off += 1
        n = len(buildings)
        if n == 0:
            rep.warn("No building at all: empty countryside, or OpenStreetMap has not mapped this place.")
        else:
            guess = sum(1 for b in buildings if b.get("hsrc") == "default") / n
            if guess > 0.5:
                rep.warn(f"{guess:.0%} of the building heights are defaults by building type: treat the skyline as a guess, not as data.")
            tall = sum(1 for b in buildings if is_num(b.get("ridge")) and b["ridge"] > 60)
            if tall:
                rep.warn(f"{tall} building(s) above 60 m: real towers, or trees and cranes caught by the height model.")
            if off:
                rep.warn(f"{off} building(s) whose ground level is more than 3 m off the terrain under them.")
    W["buildings"] = buildings or []

    # ---- features.json
    fj = load_json(folder, "features.json", rep)
    feats = {k: [] for k in ("ways", "walls", "water", "areas", "pois")}
    if isinstance(fj, dict):
        for key in feats:
            if rep.need(isinstance(fj.get(key), list), f"features.json: '{key}' must be a list (empty when there is none)"):
                feats[key] = fj[key]
        for k, wy in enumerate(feats["ways"]):
            tag = f"ways[{k}]"
            if not rep.need(isinstance(wy, dict) and is_pts(wy.get("p"), 2), f"{tag}.p: expected at least 2 points"):
                continue
            rep.need(is_num(wy.get("w")) and wy["w"] > 0, f"{tag}.w: expected a positive width")
            rep.need(isinstance(wy.get("kind"), str), f"{tag}.kind: missing")
            rep.need(wy.get("cls") in (0, 1, 2), f"{tag}.cls: expected 0, 1 or 2")
            rep.need(isinstance(wy.get("bridge"), bool) and isinstance(wy.get("tunnel"), bool), f"{tag}: bridge and tunnel must be booleans")
            rep.need(wy.get("sw") in (0, 1), f"{tag}.sw: expected 0 or 1")
            rep.need(isinstance(wy.get("y"), list) and len(wy["y"]) == len(wy["p"]) and all(is_num(v) for v in wy["y"]), f"{tag}.y: one altitude per point")
            rep.need(all(inside(q[0], q[1], MARGIN) for q in wy["p"]), f"{tag}.p: points beyond the 30 m margin")
        for k, wl in enumerate(feats["walls"]):
            if rep.need(isinstance(wl, dict) and is_pts(wl.get("p"), 2), f"walls[{k}].p: expected at least 2 points"):
                rep.need(isinstance(wl.get("kind"), str), f"walls[{k}].kind: missing")
                rep.need(wl.get("h") is None or (is_num(wl["h"]) and wl["h"] > 0), f"walls[{k}].h: null or a positive height")
        for k, wt in enumerate(feats["water"]):
            if rep.need(isinstance(wt, dict) and is_pts(wt.get("p"), 2), f"water[{k}].p: expected at least 2 points"):
                rep.need(isinstance(wt.get("kind"), str) and is_num(wt.get("w")), f"water[{k}]: kind and w are required")
        for k, ar in enumerate(feats["areas"]):
            if rep.need(isinstance(ar, dict) and isinstance(ar.get("closed"), bool) and is_pts(ar.get("p"), 3 if ar.get("closed") else 2), f"areas[{k}]: p and closed are required"):
                rep.need(isinstance(ar.get("kind"), str), f"areas[{k}].kind: missing")
        for k, po in enumerate(feats["pois"]):
            if rep.need(isinstance(po, dict) and all(is_num(po.get(c)) for c in "xyz"), f"pois[{k}]: x, y, z are required"):
                rep.need(isinstance(po.get("kind"), str) and ":" in po["kind"], f"pois[{k}].kind: expected 'key:value'")
                rep.need(po.get("name") is None or isinstance(po["name"], str), f"pois[{k}].name: null or a string")
                rep.need(inside(po["x"], po["z"]), f"pois[{k}]: outside the playable area")
        if not feats["ways"]:
            rep.warn("No road or path at all.")
        if not any(p.get("name") for p in feats["pois"] if isinstance(p, dict)):
            rep.warn("No named place: the game will have nothing to label.")
    W.update(feats)

    # ---- masks
    modes = {"surface": "RGB", "built": "L", "veg": "RGB"}
    for key, res in meta["masks"].items():
        path = os.path.join(folder, key + ".png")
        if not rep.need(key in modes and is_num(res) and res > 0, f"meta.masks.{key}: unknown mask or bad resolution"):
            continue
        if rep.need(os.path.isfile(path), f"{key}.png: listed in meta.masks but missing"):
            size, mode = image_size(path)
            rep.need(size == (round(w / res), round(h / res)), f"{key}.png: {size}, expected {(round(w / res), round(h / res))}")
            rep.need(mode == modes[key], f"{key}.png: mode {mode}, expected {modes[key]}")

    # ---- trees
    tp = os.path.join(folder, "trees.bin")
    trees = np.zeros((0, 8), np.float32)
    if meta["trees"] > 0:
        if rep.need(os.path.isfile(tp), "trees.bin: meta.trees > 0 but the file is missing") and \
                rep.need(os.path.getsize(tp) == meta["trees"] * 32, f"trees.bin: {os.path.getsize(tp)} bytes, expected trees*32 = {meta['trees'] * 32}"):
            trees = np.fromfile(tp, "<f4").reshape(-1, 8)
            rep.need(bool(np.isfinite(trees).all()), "trees.bin: non-finite values")
            rep.need(bool((np.abs(trees[:, 0]) <= w / 2).all() and (np.abs(trees[:, 1]) <= h / 2).all()), "trees.bin: trees outside the playable area")
            rep.need(bool(((trees[:, 2] > 0) & (trees[:, 2] <= 100)).all()), "trees.bin: heights outside 0..100 m")
    elif os.path.isfile(tp):
        rep.warn("trees.bin exists but meta.trees is 0.")
    W["trees"] = trees

    # ---- orthophoto tiles
    if "orthoPx" in meta:
        nx, nz = int(w // meta["tile"]), int(h // meta["tile"])
        for sub, key in (("ortho", "orthoPx"), ("ortho_low", "orthoLowPx")):
            if key not in meta:
                continue
            missing = [f"{tx}_{tz}" for tz in range(nz) for tx in range(nx) if not os.path.isfile(os.path.join(folder, sub, f"{tx}_{tz}.jpg"))]
            if rep.need(not missing, f"{sub}/: {len(missing)} tile(s) missing, first {missing[:3]}"):
                size, _ = image_size(os.path.join(folder, sub, "0_0.jpg"))
                rep.need(size == (meta[key], meta[key]), f"{sub}/0_0.jpg: {size}, expected {meta[key]} px square")
        rep.need(os.path.isfile(os.path.join(folder, "ortho_overview.jpg")), "ortho_overview.jpg: missing")
        if is_num(meta.get("orthoBlank")) and meta["orthoBlank"] > 0.05:
            rep.warn(f"{meta['orthoBlank']:.0%} of the orthophoto is blank white: the imagery does not cover the whole extent.")
    elif os.path.isdir(os.path.join(folder, "ortho")):
        rep.warn("ortho/ exists but meta.orthoPx is absent: a loader will ignore the tiles.")

    # ---- rings
    inner, rings = max(w, h), []
    for k, r in enumerate(meta["rings"]):
        tag = f"meta.rings[{k}]"
        if not rep.need(isinstance(r, dict) and isinstance(r.get("name"), str) and all(is_num(r.get(c)) for c in ("size", "n", "hmin", "hmax")), f"{tag}: name, size, n, hmin, hmax are required"):
            continue
        rep.need(r["size"] > inner, f"{tag}: size {r['size']} does not contain the previous extent {inner}")
        inner = r["size"]
        path = os.path.join(folder, r["name"] + ".bin")
        data = None
        if rep.need(os.path.isfile(path), f"{r['name']}.bin: missing") and \
                rep.need(os.path.getsize(path) == r["n"] * r["n"] * 2, f"{r['name']}.bin: {os.path.getsize(path)} bytes, expected n*n*2 = {r['n'] * r['n'] * 2}"):
            data = r["hmin"] + np.fromfile(path, "<u2").reshape(r["n"], r["n"]).astype(np.float32) * (r["hmax"] - r["hmin"]) / 65535
        for key, suffix in (("ortho", ".jpg"), ("orthoLow", "_low.jpg")):
            if key in r and rep.need(os.path.isfile(os.path.join(folder, r["name"] + suffix)), f"{r['name']}{suffix}: listed in meta but missing"):
                size, _ = image_size(os.path.join(folder, r["name"] + suffix))
                rep.need(size == (r[key], r[key]), f"{r['name']}{suffix}: {size}, expected {r[key]} px square")
        rings.append((r, data))
    if rings and rings[0][1] is not None and height is not None:
        r, data = rings[0]
        s = r["size"] / r["n"]
        i0, i1 = int((x0 + r["size"] / 2) / s), int(math.ceil((-x0 + r["size"] / 2) / s))
        j0, j1 = int((z0 + r["size"] / 2) / s), int(math.ceil((-z0 + r["size"] / 2) / s))
        gap = float(data[j0:j1, i0:i1].mean() - height.mean())
        if abs(gap) > max(8.0, 0.15 * (meta["hmax"] - meta["hmin"])):
            rep.warn(f"The first ring sits {gap:+.1f} m from the playable area on average: expect a step at the edge.")
    W["rings"] = rings

    for k, s in enumerate(meta["sources"]):
        rep.need(isinstance(s, dict) and all(isinstance(s.get(c), str) and s.get(c) for c in ("name", "licence", "attribution")), f"meta.sources[{k}]: name, licence and attribution are required")
    if not os.path.isfile(os.path.join(folder, "ATTRIBUTION.md")):
        rep.warn("ATTRIBUTION.md is missing: the credits lines are still in meta.sources.")
    return W


# ------------------------------------------------------------------ preview
def font(size):
    for path in ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/Library/Fonts/Arial Unicode.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
                 "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "C:/Windows/Fonts/arial.ttf"):
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    try:
        return ImageFont.load_default(size)
    except TypeError:                               # Pillow < 10.1
        return ImageFont.load_default()


def hillshade(hgt, cell):
    dzy, dzx = np.gradient(hgt.astype(np.float32), cell)       # rows run south, columns east
    # gentle relief must still read (a 2 km ring of rolling hills is flat grey otherwise): bring the typical slope to ~35 %
    exaggeration = float(np.clip(0.35 / max(float(np.sqrt(np.mean(dzx * dzx + dzy * dzy))), 1e-4), 1.0, 6.0))
    nx, ny, nz = -dzx * exaggeration, dzy * exaggeration, 1.0  # normal in (east, north, up)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    az, alt = math.radians(315), math.radians(45)              # light from the north-west
    return np.clip((nx * math.sin(az) * math.cos(alt) + ny * math.cos(az) * math.cos(alt) + nz * math.sin(alt)) / norm, 0, 1)


def relief_image(hgt, cell, size, tint=True):
    sh = hillshade(hgt, cell)
    t = (hgt - hgt.min()) / max(float(np.ptp(hgt)), 1e-3)
    lo, hi = np.array([196, 205, 178], np.float32), np.array([236, 228, 208], np.float32)
    base = lo + (hi - lo) * t[..., None] if tint else np.full(hgt.shape + (3,), 225, np.float32)
    rgb = base * (0.45 + 0.75 * sh[..., None])
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize(size, Image.BICUBIC)


def contours(hgt, size, step):
    """Cheap contours: the pixels where the height crosses a multiple of `step`."""
    im = np.asarray(Image.fromarray(hgt.astype(np.float32)).resize(size, Image.BICUBIC))
    lev = np.floor(im / step)
    edge = np.zeros(im.shape, bool)
    edge[:-1, :] |= lev[:-1, :] != lev[1:, :]
    edge[:, :-1] |= lev[:, :-1] != lev[:, 1:]
    return edge


def draw_preview(W, rep, out):
    meta = W["meta"]
    w, h = meta["width"], meta["height"]
    x0, z0 = -w / 2, -h / 2
    PAD, MAIN = 24, 880
    k = MAIN / max(w, h)
    mw, mh = int(round(w * k)), int(round(h * k))
    side = 430
    extra = [W["landmarks"]["line"]] if W.get("landmarks") else []
    canvas = Image.new("RGB", (PAD * 3 + mw + side, max(mh, 2 * side + PAD) + 196 + 22 * len(extra)), (250, 249, 246))
    f_title, f_text, f_small, f_label = font(22), font(14), font(12), font(12)

    # ---- main view
    main = relief_image(W["height"], meta["cell"], (mw, mh)) if W["height"] is not None else Image.new("RGB", (mw, mh), (225, 225, 225))
    d = ImageDraw.Draw(main, "RGBA")
    T = lambda p: [((q[0] - x0) * k, (q[1] - z0) * k) for q in p]
    if W["height"] is not None:
        span = float(np.ptp(W["height"]))
        step = next((s for s in (1, 2, 5, 10, 20, 50, 100, 200) if span / s <= 14), 500)
        edge = contours(W["height"], (mw, mh), step)
        arr = np.asarray(main).copy()
        arr[edge] = (arr[edge] * 0.72).astype(np.uint8)
        main = Image.fromarray(arr)
        d = ImageDraw.Draw(main, "RGBA")
    else:
        step = 0
    fills = {"water": (120, 170, 215, 200), "forest": (96, 140, 84, 110), "wood": (96, 140, 84, 110), "park": (150, 190, 120, 110),
             "garden": (150, 190, 120, 110), "grass": (165, 200, 130, 100), "meadow": (165, 200, 130, 90), "parking": (150, 150, 150, 120),
             "cemetery": (150, 175, 150, 120), "farmland": (205, 200, 150, 90), "vineyard": (170, 185, 120, 100), "orchard": (150, 185, 110, 100),
             "pitch": (130, 190, 140, 130), "scrub": (140, 165, 110, 100), "beach": (230, 215, 160, 150), "sand": (230, 215, 160, 150)}
    for ar in W["areas"]:
        if ar.get("closed") and ar.get("kind") in fills and len(ar["p"]) >= 3:
            d.polygon(T(ar["p"]), fill=fills[ar["kind"]])
        elif not ar.get("closed"):
            d.line(T(ar["p"]), fill=(90, 70, 50, 200), width=2)
    if len(W["trees"]):
        for x, z, th, rad in W["trees"][:, :4]:
            r = max(rad * k * 0.6, 1.0)
            d.ellipse(((x - x0) * k - r, (z - z0) * k - r, (x - x0) * k + r, (z - z0) * k + r), fill=(70, 120, 60, 120))
    for wt in W["water"]:
        d.line(T(wt["p"]), fill=(70, 130, 200, 255), width=max(2, int(wt.get("w", 1.5) * k)))
    car = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "road", "pedestrian"}
    ways = sorted((q for q in W["ways"] if not q.get("tunnel")), key=lambda q: q.get("w", 1))
    for wy in W["ways"]:                            # tunnels: a faint dotted trace, they are not on the surface
        if wy.get("tunnel"):
            pts = T(wy["p"])
            for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
                n = max(int(math.hypot(bx - ax, by - ay) / 7), 1)
                for i in range(n):
                    px_, py_ = ax + (bx - ax) * (i + 0.5) / n, ay + (by - ay) * (i + 0.5) / n
                    d.ellipse((px_ - 1.5, py_ - 1.5, px_ + 1.5, py_ + 1.5), fill=(70, 70, 70, 200))
    for wy in ways:                                 # casings first, then fills
        if wy.get("kind") in car or str(wy.get("kind", "")).endswith("_link"):
            d.line(T(wy["p"]), fill=(90, 90, 90, 255), width=max(3, int(wy["w"] * k) + 2), joint="curve")
    for wy in ways:
        if wy.get("kind") in car or str(wy.get("kind", "")).endswith("_link"):
            d.line(T(wy["p"]), fill=(255, 255, 255, 255) if wy.get("cls") == 0 else (240, 232, 215, 255), width=max(1, int(wy["w"] * k)), joint="curve")
        else:
            d.line(T(wy["p"]), fill=(150, 95, 60, 255), width=max(1, int(wy.get("w", 1) * k * 0.8)))
    for wl in W["walls"]:
        d.line(T(wl["p"]), fill=(60, 60, 60, 255) if wl.get("kind") != "hedge" else (60, 110, 50, 255), width=1)
    colour = {"lidar": (120, 104, 98), "bdtopo": (120, 104, 98), "tag": (70, 110, 170), "levels": (70, 110, 170), "default": (232, 140, 40)}
    for b in W["buildings"]:
        if is_pts(b.get("p"), 3):
            d.polygon(T(b["p"]), fill=colour.get(b.get("hsrc"), (200, 0, 200)) + (235,), outline=(40, 30, 30, 255))
    # names, in the order a resident would check them: the place and its squares, landmarks, streets, then businesses
    def rank(kind):
        key = kind.split(":")[0]
        return 0 if key == "place" else 1 if key in ("historic", "building") or kind in LANDMARKS else 3 if key in ("amenity", "tourism", "leisure") else 4

    labels = []
    for po in W["pois"]:
        if po.get("name"):
            labels.append((rank(str(po.get("kind", ""))), po["name"], (po["x"] - x0) * k, (po["z"] - z0) * k, True))
    seen = set()
    for wy in sorted(W["ways"], key=lambda q: -q.get("w", 0)):
        if wy.get("name") and wy["name"] not in seen and len(wy["p"]) >= 2:
            seen.add(wy["name"])
            m = wy["p"][len(wy["p"]) // 2]
            labels.append((2, wy["name"], (m[0] - x0) * k, (m[1] - z0) * k, False))
    ox, oy = -x0 * k, -z0 * k                       # the centre of the playable area: labels keep clear of its cross
    boxes, shown, used = [(ox - 6, oy - 6, ox + 6, oy + 6)], 0, set()
    for _, name, x, y, dot in sorted(labels, key=lambda q: q[0]):
        if shown >= 40 or name in used or not (0 <= x < mw and 0 <= y < mh):
            continue
        text = name if len(name) <= 34 else name[:32] + "…"
        tw = d.textlength(text, font=f_label)
        # right of the dot, else left, above, below; a label that fits nowhere is skipped
        for bx, by in (((x + 9, y - 8), (x - tw - 9, y - 8), (x - tw / 2, y - 26), (x - tw / 2, y + 10)) if dot else ((x - tw / 2, y - 8),)):
            bx, by = min(max(bx, 2), mw - tw - 2), min(max(by, 2), mh - 16)
            box = (bx - 2, by - 1, bx + tw + 2, by + 15)
            if not any(box[0] < o[2] and box[2] > o[0] and box[1] < o[3] and box[3] > o[1] for o in boxes):
                break
        else:
            continue
        boxes.append(box)
        used.add(name)
        shown += 1
        if dot:
            d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(190, 30, 30, 255), outline=(255, 255, 255, 255))
        d.rectangle(box, fill=(255, 255, 255, 170))
        d.text((bx, by), text, font=f_label, fill=(20, 20, 20, 255) if dot else (70, 70, 70, 255))
    for half, col, wd in ((10, (255, 255, 255, 255), 5), (9, (190, 30, 30, 255), 2)):       # centre cross
        d.line((ox - half, oy, ox + half, oy), fill=col, width=wd)
        d.line((ox, oy - half, ox, oy + half), fill=col, width=wd)
    # scale bar and true north
    bar = next(s for s in (500, 200, 100, 50, 20, 10, 5) if s * k <= mw * 0.3)
    d.rectangle((14, mh - 26, 14 + bar * k, mh - 20), fill=(20, 20, 20, 255))
    d.text((14, mh - 48), f"{bar} m", font=f_text, fill=(20, 20, 20, 255))
    a = math.radians(meta.get("trueNorth", 0))
    cx, cy = mw - 34, 44
    d.line((cx - 22 * math.sin(a), cy + 22 * math.cos(a), cx + 22 * math.sin(a), cy - 22 * math.cos(a)), fill=(20, 20, 20, 255), width=3)
    d.ellipse((cx + 22 * math.sin(a) - 5, cy - 22 * math.cos(a) - 5, cx + 22 * math.sin(a) + 5, cy - 22 * math.cos(a) + 5), fill=(190, 30, 30, 255))
    d.text((cx - 5 + 34 * math.sin(a), cy - 8 - 34 * math.cos(a)), "N", font=f_text, fill=(20, 20, 20, 255))
    canvas.paste(main, (PAD, 56))

    cd = ImageDraw.Draw(canvas)
    title = meta["name"] if len(meta["name"]) <= 78 else meta["name"][:76] + "…"
    cd.text((PAD, 14), title, font=f_title, fill=(20, 20, 20))
    sx = PAD * 2 + mw

    # ---- side view 1: orthophoto with footprints, or the nearest ring
    def panel(y, img, caption):
        canvas.paste(img.convert("RGB"), (sx, y))
        cd.rectangle((sx, y, sx + side - 1, y + side - 1), outline=(120, 120, 120))
        cd.rectangle((sx, y, sx + cd.textlength(caption, font=f_small) + 10, y + 18), fill=(255, 255, 255))
        cd.text((sx + 5, y + 2), caption, font=f_small, fill=(30, 30, 30))

    def ring_panel(r, data, inner):
        img = relief_image(data, r["size"] / r["n"], (side, side), tint=False)
        jp = os.path.join(W["folder"], r["name"] + ("_low.jpg" if "orthoLow" in r else ".jpg"))
        if "ortho" in r and os.path.isfile(jp):
            sh = np.asarray(img).astype(np.float32) / 225
            img = Image.fromarray(np.clip(np.asarray(Image.open(jp).convert("RGB").resize((side, side), Image.LANCZOS)) * (0.35 + 0.65 * sh), 0, 255).astype(np.uint8))
        rd = ImageDraw.Draw(img)
        kk = side / r["size"]
        rd.rectangle((side / 2 - inner[0] / 2 * kk, side / 2 - inner[1] / 2 * kk, side / 2 + inner[0] / 2 * kk, side / 2 + inner[1] / 2 * kk), outline=(230, 40, 40), width=2)
        return img

    ov = os.path.join(W["folder"], "ortho_overview.jpg")
    y = 56
    if "orthoPx" in meta and os.path.isfile(ov):
        kk = side / max(w, h)
        img = Image.new("RGB", (side, side), (40, 40, 40))
        img.paste(Image.open(ov).convert("RGB").resize((int(w * kk), int(h * kk)), Image.LANCZOS), (0, 0))
        od = ImageDraw.Draw(img)
        for b in W["buildings"]:
            if is_pts(b.get("p"), 3):
                od.line([((q[0] - x0) * kk, (q[1] - z0) * kk) for q in b["p"] + b["p"][:1]], fill=(255, 230, 0), width=1)
        panel(y, img, "orthophoto + footprints: outlines must sit on the roofs")
        y += side + PAD
    for r, data in W["rings"]:
        if data is None or y > 56 + side + PAD:
            continue
        inner = (w, h) if r is W["rings"][0][0] else (W["rings"][0][0]["size"],) * 2
        panel(y, ring_panel(r, data, inner), f"{r['name']} ring: {r['size'] / 1000:g} km, relief {r['hmin']:.0f}..{r['hmax']:.0f} m")
        y += side + PAD

    # ---- legend, numbers, verdict
    ty = 56 + max(mh, 2 * side + PAD) + 12
    lx = PAD
    for text, col in (("height measured (LiDAR, BD TOPO)", colour["lidar"]), ("height from OSM tags or levels", colour["tag"]), ("height guessed from the building type", colour["default"])):
        cd.rectangle((lx, ty + 2, lx + 14, ty + 14), fill=col, outline=(40, 30, 30))
        cd.text((lx + 20, ty), text, font=f_text, fill=(30, 30, 30))
        lx += 34 + cd.textlength(text, font=f_text)
    for half, col, wd in ((7, (255, 255, 255), 5), (6, (190, 30, 30), 2)):
        cd.line((lx + 1, ty + 8, lx + 1 + 2 * half, ty + 8), fill=col, width=wd)
        cd.line((lx + 1 + half, ty + 8 - half, lx + 1 + half, ty + 8 + half), fill=col, width=wd)
    cd.text((lx + 22, ty), "centre", font=f_text, fill=(30, 30, 30))
    n = max(len(W["buildings"]), 1)
    hs = {s: sum(1 for b in W["buildings"] if b.get("hsrc") == s) for s in HSRC}
    lines = [
        f"{meta['tier']} tier  ·  {w:g} x {h:g} m  ·  centre {meta['lat0']:.5f}, {meta['lon0']:.5f}  ·  {meta['crs']}  ·  relief {meta['hmin']:.0f}..{meta['hmax']:.0f} m"
        + (f", contours every {step} m" if step else "") + f"  ·  ground model: {meta.get('dem', {}).get('source', '?')} (~{meta.get('dem', {}).get('res', '?')} m)",
        f"{len(W['buildings'])} buildings (measured {(hs['lidar'] + hs['bdtopo']) / n:.0%}, tagged {(hs['tag'] + hs['levels']) / n:.0%}, guessed {hs['default'] / n:.0%}; "
        f"{sum(1 for b in W['buildings'] if b.get('src') == 'bdtopo')} added from BD TOPO)  ·  {len(W['ways'])} ways  ·  {len(W['walls'])} walls  ·  "
        f"{len(W['water'])} waterways  ·  {sum(1 for p in W['pois'] if p.get('name'))} named places  ·  {len(W['trees'])} trees  ·  orthophoto: {'yes' if 'orthoPx' in meta else 'no'}",
    ]
    verdict = "VALID" if not rep.errors else f"INVALID: {len(rep.errors)} error(s), first: {rep.errors[0]}"
    lines.append(verdict + ("" if not rep.warnings else "  ·  " + "  ·  ".join(rep.warnings[:2])))
    lines += extra
    lines.append("Credits to show: " + "  ·  ".join(s.get("attribution", "?").split(";")[0] for s in meta.get("sources", [])))
    ty += 26
    for i, line in enumerate(lines):
        while cd.textlength(line, font=f_text) > canvas.width - 2 * PAD and len(line) > 20:
            line = line[:-12] + "…"
        cd.text((PAD, ty + i * 22), line, font=f_text, fill=(190, 30, 30) if (i == 2 and rep.errors) else (30, 30, 30))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    canvas.save(out, optimize=True)


# ------------------------------------------------------------------ second source
def fetch_json(url):
    curl = shutil.which("curl")                     # Python's own HTTPS fails on many macOS installs (no root certificates)
    if curl:
        r = subprocess.run([curl, "-sS", "-f", "-L", "-m", "60", "-A", UA, url], capture_output=True)
        if r.returncode != 0:
            raise RuntimeError(r.stderr.decode("utf-8", "replace").strip() or f"curl exit {r.returncode}")
        return json.loads(r.stdout)
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
        return json.loads(r.read())


def map_url(meta):
    zoom = next((z for z, m in ((17, 700), (16, 1500), (15, 3000)) if max(meta["width"], meta["height"]) <= m), 14)
    return f"https://www.openstreetmap.org/?mlat={meta['lat0']:.5f}&mlon={meta['lon0']:.5f}#map={zoom}/{meta['lat0']:.5f}/{meta['lon0']:.5f}"


def landmarks(W, rep):
    """Compare the named places that carry a Wikidata id with the coordinates Wikidata holds for them. OpenStreetMap
    and Wikidata are edited by different people with different tools: when they agree, the place, the scale and the
    axes of this folder are right. The positions are projected with the flat formula of REFERENCE.md, not with the
    builder's code. Returns a dict for the report, or None when nothing could be compared."""
    meta = W["meta"]
    marks = {}
    for p in W["pois"]:
        q = p.get("wikidata")
        # the Wikidata point of a town is the centroid of the municipality, sometimes kilometres from the settlement: skip places
        if isinstance(q, str) and re.fullmatch(r"Q[1-9]\d*", q) and p.get("name") and not str(p.get("kind", "")).startswith("place:"):
            marks.setdefault(q, p)
    if len(marks) < 3:
        return {"n": len(marks), "orientation": "unproven",
                "line": f"Landmarks: {len(marks)} named place(s) with a Wikidata id, too few for a second source. Compare the preview with a map."}
    try:
        ents = fetch_json(WIKIDATA + "|".join(list(marks)[:50])).get("entities", {})
    except Exception as ex:
        return {"n": 0, "orientation": "unproven", "line": f"Landmarks: Wikidata could not be reached ({str(ex)[:80]}). Compare the preview with a map."}
    lat0, lon0, rad, e2 = meta["lat0"], meta["lon0"], math.pi / 180, 0.00669437999014
    sn = math.sin(lat0 * rad)
    wq, t = math.sqrt(1 - e2 * sn * sn), meta["trueNorth"] * rad
    items = []
    for q, p in marks.items():
        try:
            v = ents[q]["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
            east = (v["longitude"] - lon0) * rad * 6378137 / wq * math.cos(lat0 * rad) * meta["scale"]
            north = (v["latitude"] - lat0) * rad * 6378137 * (1 - e2) / wq ** 3 * meta["scale"]
        except (KeyError, IndexError, TypeError):
            continue                                # no coordinates in Wikidata
        items.append({"name": p["name"], "wikidata": q, "x": p["x"], "z": p["z"],
                      "wx": east * math.cos(t) + north * math.sin(t), "wz": east * math.sin(t) - north * math.cos(t)})
    if len(items) < 3:
        return {"n": len(items), "orientation": "unproven",
                "line": f"Landmarks: {len(items)} with coordinates in Wikidata, too few for a second source. Compare the preview with a map."}
    med = lambda f: float(np.median([math.hypot(*f(i)) for i in items]))
    # the eight ways a frame can be wrong and still look like a village: mirrors, quarter turns, swapped axes
    frames = {"as built": lambda x, z: (x, z), "east and west mirrored": lambda x, z: (-x, z), "north and south mirrored": lambda x, z: (x, -z),
              "turned by 180 deg": lambda x, z: (-x, -z), "x and z swapped": lambda x, z: (z, x), "turned by 90 deg": lambda x, z: (-z, x),
              "turned by -90 deg": lambda x, z: (z, -x), "swapped and mirrored": lambda x, z: (-z, -x)}
    fit = {name: med(lambda i, f=f: (f(i["x"], i["z"])[0] - i["wx"], f(i["x"], i["z"])[1] - i["wz"])) for name, f in frames.items()}
    for i in items:
        i["d"] = round(math.hypot(i["x"] - i["wx"], i["z"] - i["wz"]), 1)
        i["wx"], i["wz"] = round(i["wx"], 1), round(i["wz"], 1)
    best = min(fit, key=fit.get)
    other = min(v for name, v in fit.items() if name != "as built")
    out = {"n": len(items), "median": round(fit["as built"], 1), "worst": max(i["d"] for i in items), "items": sorted(items, key=lambda i: i["d"])}
    if best != "as built" and fit[best] < 0.5 * fit["as built"]:
        out["orientation"] = "wrong"
        out["line"] = (f"Landmarks: {len(items)} places are {fit['as built']:.0f} m from their Wikidata coordinates (median) "
                       f"but {fit[best]:.0f} m with {best}: an axis of this folder is wrong.")
        rep.warn(out["line"])
    elif fit["as built"] > 60:
        out["orientation"] = "unproven"
        out["line"] = (f"Landmarks: {len(items)} places are {fit['as built']:.0f} m from their Wikidata coordinates (median): "
                       "wrong centre, or coordinates too rough here. Compare the preview with a map.")
        rep.warn(out["line"])
    else:
        proven = fit["as built"] < 0.5 * other
        out["orientation"] = "confirmed" if proven else "unproven"
        out["line"] = (f"Landmarks: {len(items)} places within {out['worst']:.0f} m of their Wikidata coordinates, median {fit['as built']:.0f} m"
                       + (": centre, scale and axes agree with a second source." if proven else
                          ": the position agrees with a second source; they stand too close together to prove the axes."))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("world", help="the world data folder (contains meta.json)")
    ap.add_argument("--preview", default=os.path.join("captures", "world-preview.png"), help="where to write the preview PNG (default captures/world-preview.png)")
    ap.add_argument("--no-preview", action="store_true", help="validate only")
    ap.add_argument("--json", help="also write the report as JSON to this path")
    ap.add_argument("--landmarks", action="store_true", help="second source for worlds without orthophoto: compare the named places that "
                    "carry a Wikidata id with their Wikidata coordinates (one request to wikidata.org; a failure is reported, never fatal)")
    a = ap.parse_args()

    rep = Report()
    W = validate(a.world, rep)
    meta = (W or {}).get("meta", {})
    print(f"World: {meta.get('name', a.world)}")
    if W and not rep.errors and a.landmarks:
        W["landmarks"] = landmarks(W, rep)
    for e in rep.errors:
        print("  ERROR  ", e)
    for w_ in rep.warnings:
        print("  WARNING", w_)
    if W and not rep.errors:
        c = meta.get("heightSources", {})
        print(f"  {len(W['buildings'])} buildings, {len(W['ways'])} ways, {len(W['walls'])} walls, {len(W['water'])} waterways, "
              f"{len(W['areas'])} areas, {len(W['pois'])} points of interest ({sum(1 for p in W['pois'] if p.get('name'))} named), {len(W['trees'])} trees")
        print(f"  relief {meta['hmin']:.1f}..{meta['hmax']:.1f} m, height sources {c}")
        lm = W.get("landmarks")
        if lm:
            if lm["line"] not in rep.warnings:
                print("  " + lm["line"])
            for i in lm.get("items", []):
                print(f"     {i['d']:7.1f} m  {i['name']} ({i['wikidata']})")
        print("  Map of the same spot, to compare with the preview:", map_url(meta))
    print("VALID" if not rep.errors else f"INVALID ({len(rep.errors)} error(s))", f"- {len(rep.warnings)} warning(s)")
    if W and not a.no_preview:
        try:
            draw_preview(W, rep, a.preview)
            print("Preview:", os.path.abspath(a.preview))
        except Exception as ex:
            print("Preview failed:", ex)
            if not rep.errors:
                raise
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump({"world": os.path.abspath(a.world), "valid": not rep.errors, "errors": rep.errors, "warnings": rep.warnings,
                       "counts": meta.get("counts"), "heightSources": meta.get("heightSources"),
                       "map": map_url(meta) if W and not rep.errors else None, "landmarks": (W or {}).get("landmarks")}, f, indent=1, ensure_ascii=False)
    sys.exit(1 if rep.errors else 0)


if __name__ == "__main__":
    main()
