#!/usr/bin/env python3
"""Crop a 9:16 render to Apple's exact screenshot size.

Image models emit 9:16 (0.5625). Apple wants 1290x2796 (0.4614). The sides are
therefore cropped evenly and the top is preserved — which is why every element
that must survive has to sit inside the central ~72% of the width. See the
SAFE constant in compose.py and the matching instruction in your prompt.

Usage: crop-to-apple.py [--size WxH] image [image ...]
"""
import argparse
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("--size", default="1290x2796", help="target WxH (default: iPhone 6.9\")")
ap.add_argument("images", nargs="+")
args = ap.parse_args()
TARGET_W, TARGET_H = (int(v) for v in args.size.lower().split("x"))

for path in args.images:
    img = Image.open(path).convert('RGB')
    w, h = img.size
    crop_w = round(h * TARGET_W / TARGET_H)
    off = (w - crop_w) // 2
    img = img.crop((off, 0, off + crop_w, h)).resize((TARGET_W, TARGET_H), Image.LANCZOS)
    out = path.rsplit('.', 1)[0] + '-resized.jpg'
    img.save(out, quality=92)
    print(f'{out} {img.size}')
