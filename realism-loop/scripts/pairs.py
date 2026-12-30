#!/usr/bin/env python3
"""pairs.py — one picture a human can judge in ten seconds: every frozen viewpoint, before and after.

  python3 pairs.py captures/realism/round-0                                  contact sheet of one round
  python3 pairs.py captures/realism/round-0 captures/realism/round-1         before | after, view by view

Reads the manifest.json that shots.mjs writes in each round folder, so each frame carries its numbers
(triangles, draw calls, share of clipped white and pure black) and the cost of the round is visible
next to its effect. A folder of images taken with another tool also works: frames are then paired
by file name, without numbers. Needs Pillow.
"""
import argparse
import json
import os
import sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit("pairs.py: Pillow is missing (pip install pillow)")

BG, INK, DIM, RED, GREEN, RULE = (24, 24, 27), (238, 238, 240), (160, 160, 168), (255, 120, 110), (130, 210, 140), (60, 60, 66)


def font(size):
    try:
        return ImageFont.load_default(size=size)      # Pillow >= 10.1
    except TypeError:
        return ImageFont.load_default()


EXTS = (".jpg", ".jpeg", ".png", ".webp")


def find_image(folder, name):
    for ext in EXTS:
        img = os.path.join(folder, name + ext)
        if os.path.isfile(img):
            return img
    return None


def load_round(folder):
    """A round folder written by shots.mjs, or any folder of images taken with another tool (then: no numbers)."""
    if not os.path.isdir(folder):
        sys.exit(f"pairs.py: no such folder: {folder}")
    path = os.path.join(folder, "manifest.json")
    views = {}
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as f:
            man = json.load(f)
        for v in man.get("views", []):
            img = find_image(folder, v["name"])
            if not v.get("error") and img:
                views[v["name"]] = dict(v, path=img)
        return man, views
    for fn in sorted(os.listdir(folder)):
        stem, ext = os.path.splitext(fn)
        if ext.lower() in EXTS:
            views[stem] = {"name": stem, "path": os.path.join(folder, fn)}
    if not views:
        sys.exit(f"pairs.py: no manifest.json and no image in {folder} (run shots.mjs for that round first)")
    print(f"pairs.py: no manifest.json in {folder}: frames are paired by file name, without numbers", file=sys.stderr)
    return {"round": os.path.basename(os.path.normpath(folder)).replace("round-", "", 1), "views": list(views.values())}, views


def fmt_int(n):
    if n is None:
        return "?"
    return f"{n / 1e6:.2f} M" if n >= 1e6 else f"{n / 1e3:.1f} k" if n >= 1e4 else str(int(n))


def numbers(v):
    if v is None:
        return "missing"
    if v.get("triangles") is None and v.get("calls") is None and v.get("white") is None:
        return "no numbers (not taken by shots.mjs)"
    parts = [f"{fmt_int(v.get('triangles'))} tri", f"{fmt_int(v.get('calls'))} calls"]
    if v.get("white") is not None:
        parts.append(f"white {v['white']} %  black {v['black']} %")
    return "   ".join(parts)


def delta(a, b, key):
    if not a or not b or a.get(key) in (None, 0) or b.get(key) is None:
        return None
    return 100.0 * (b[key] - a[key]) / a[key]


def cell(v, width, height):
    if v is None:
        im = Image.new("RGB", (width, height), (40, 40, 44))
        ImageDraw.Draw(im).text((16, 16), "not captured in this round", fill=RED, font=font(16))
        return im
    im = Image.open(v["path"]).convert("RGB")
    return im.resize((width, height), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before", help="round folder written by shots.mjs, or a folder of images (the only one: contact sheet; the first of two: 'before')")
    ap.add_argument("after", nargs="?", help="second round folder: 'after'")
    ap.add_argument("-o", "--output", help="output image (default: <parent>/sheet-<round>.jpg or pairs-<before>-<after>.jpg)")
    ap.add_argument("--width", type=int, default=640, help="width of one frame in pixels (default 640)")
    ap.add_argument("--only", help="comma-separated view names to keep")
    ap.add_argument("--title", help="first line of the sheet (default: the round labels)")
    ap.add_argument("--budget-triangles", type=float, help="mark in red any 'after' frame above this many triangles")
    ap.add_argument("--budget-calls", type=float, help="mark in red any 'after' frame above this many draw calls")
    a = ap.parse_args()

    man_a, va = load_round(a.before)
    man_b, vb = load_round(a.after) if a.after else (None, {})
    order = [v["name"] for v in man_a.get("views", [])] + [n for n in vb if n not in va]
    order = [n for n in order if n in va or n in vb]
    if a.only:
        keep = {s.strip() for s in a.only.split(",")}
        unknown = keep - set(order)
        if unknown:
            sys.exit(f"pairs.py: unknown view(s) in --only: {', '.join(sorted(unknown))}")
        order = [n for n in order if n in keep]
    if not order:
        sys.exit("pairs.py: no captured view to show")

    first = va.get(order[0]) or vb.get(order[0])
    with Image.open(first["path"]) as probe:
        ratio = probe.height / probe.width
    w, h = a.width, round(a.width * ratio)
    cols = 2 if a.after else (1 if len(order) == 1 else 2)
    pad, head, cap = 14, 54, 50
    f_title, f_name, f_small = font(22), font(17), font(14)

    if a.after:
        rows = len(order)
        W, H = pad * 3 + w * 2, head + rows * (cap + h + pad) + 34
    else:
        rows = (len(order) + cols - 1) // cols
        W, H = pad * (cols + 1) + w * cols, head + rows * (cap + h + pad) + 34
    sheet = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(sheet)
    ra, rb = man_a.get("round", "?"), (man_b or {}).get("round", "?")
    title = a.title or (f"round {ra}  ->  round {rb}    (left: before, right: after)" if a.after else f"round {ra}")
    d.text((pad, 14), title, fill=INK, font=f_title)

    over = []
    for i, name in enumerate(order):
        x0 = pad if a.after else pad + (i % cols) * (w + pad)
        y0 = head + (i if a.after else i // cols) * (cap + h + pad)
        A, B = va.get(name), vb.get(name)
        v = A or B
        star = "  [must]" if v.get("must") else ""
        d.text((x0, y0), f"{name}{star}", fill=INK, font=f_name)
        subject = v.get("subject") or ""
        maxc = int((W - 2 * pad - 8) / 8.2) if a.after else int(w / 8.2)
        d.text((x0, y0 + 23), subject[:maxc], fill=DIM, font=f_small)
        sheet.paste(cell(A, w, h) if (A or a.after) else cell(B, w, h), (x0, y0 + cap))
        d.text((x0 + 8, y0 + cap + h - 24), numbers(A), fill=INK, font=f_small, stroke_width=2, stroke_fill=(0, 0, 0))
        if a.after:
            x1 = x0 + w + pad
            sheet.paste(cell(B, w, h), (x1, y0 + cap))
            txt, colour = numbers(B), INK
            dt, dc = delta(A, B, "triangles"), delta(A, B, "calls")
            if dt is not None:
                txt += f"   ({dt:+.0f} % tri, {dc:+.0f} % calls)" if dc is not None else f"   ({dt:+.0f} % tri)"
            too_many = B and ((a.budget_triangles and (B.get("triangles") or 0) > a.budget_triangles) or (a.budget_calls and (B.get("calls") or 0) > a.budget_calls))
            if too_many:
                colour = RED
                over.append(name)
            d.text((x1 + 8, y0 + cap + h - 24), txt, fill=colour, font=f_small, stroke_width=2, stroke_fill=(0, 0, 0))
        d.line((pad, y0 + cap + h + pad // 2, W - pad, y0 + cap + h + pad // 2), fill=RULE)

    foot = []
    if a.after:
        for key, label in (("triangles", "triangles"), ("calls", "draw calls")):   # the heaviest view is what the budgets are set on
            ma = max([(v.get(key) or 0) for v in va.values()], default=0)
            mb = max([(v.get(key) or 0) for v in vb.values()], default=0)
            if ma or mb:
                foot.append(f"heaviest view: {fmt_int(ma)} -> {fmt_int(mb)} {label}")
        fa, fb = man_a.get("fps"), man_b.get("fps")
        if fa and fb:
            ok = fa.get("valid") and fb.get("valid")
            foot.append(f"fps {fa['value']} -> {fb['value']}" + ("" if ok else " (not a valid measure)"))
        foot.append(f"page errors after: {len(man_b['errors'])}" if "errors" in man_b else "page errors after: not recorded")
        missing = [n for n in order if n not in va or n not in vb]
        if missing:
            foot.append("not comparable: " + ", ".join(missing))
        if over:
            foot.append("OVER BUDGET: " + ", ".join(over))
    else:
        foot.append(f"{len(order)} view(s)   page errors: " + (str(len(man_a["errors"])) if "errors" in man_a else "not recorded"))
    d.text((pad, H - 28), "   |   ".join(foot), fill=RED if over else DIM, font=f_small)

    parent = os.path.dirname(os.path.normpath(a.before)) or "."
    out = a.output or os.path.join(parent, f"pairs-{ra}-{rb}.jpg" if a.after else f"sheet-{ra}.jpg")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    sheet.save(out, quality=86)
    print(f"{out}  {W}x{H}  {len(order)} view(s)" + (f"  over budget: {', '.join(over)}" if over else ""))
    for line in foot:
        print("  " + line)
    return 1 if over else 0


if __name__ == "__main__":
    sys.exit(main())
