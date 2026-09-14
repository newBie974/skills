#!/usr/bin/env python3
"""Deterministic App Store screenshot scaffold (1290x2796).

Every piece of text is drawn here, by Pillow — never by the image model. The
model only polishes what this produces. That is the whole point: image models
cannot be trusted with typography, so the text is settled before they see it.

Two modes:
  --screenshot <png>   headline + iPhone mockup showing the capture
  --mascot <png>       cover — headline + character + badge + quote, no device
"""
import argparse
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1290, 2796
# The model renders 9:16 and Apple wants 1290x2796, so the sides get cropped.
# Everything that must survive lives inside the central 72% of the width.
# Repeat this constraint in the prompt too — the model has to respect it as well.
SAFE = 0.72


def fit_text(draw, text, path, max_width, start=260):
    """Largest size that fits max_width, warning if even the floor overflows.

    Overflowing here is not cosmetic: anything past the safe width is cut off by
    the crop to Apple's ratio. Silently returning the floor font would ship a
    screenshot with truncated text, so say so loudly instead.
    """
    size = start
    while size > 60:
        font = ImageFont.truetype(path, size)
        if draw.textlength(text, font=font) <= max_width:
            return font
        size -= 8
    font = ImageFont.truetype(path, 60)
    if draw.textlength(text, font=font) > max_width:
        print(f'WARNING: "{text}" overflows the safe width even at 60px — '
              f'it will be cropped. Shorten it or split it over two lines.',
              file=sys.stderr)
    return font


def center(draw, text, font, y, fill):
    x = (W - draw.textlength(text, font=font)) / 2
    draw.text((x, y), text, font=font, fill=fill)
    return y + font.size


def draw_headline(draw, verb, desc, verb_color, desc_color):
    y = center(draw, verb.upper(), fit_text(draw, verb.upper(), FONT, W * SAFE), 150, verb_color)
    y += 40
    for line in desc.upper().split('\n'):
        y = center(draw, line, fit_text(draw, line, FONT, W * SAFE, start=110), y, desc_color) + 18
    return y


def paste_device(img, shot_path, top):
    shot = Image.open(shot_path).convert('RGB')
    dev_w = int(W * 0.74)
    bezel = 26
    scr_w = dev_w - 2 * bezel
    scr_h = int(scr_w * shot.height / shot.width)
    shot = shot.resize((scr_w, scr_h), Image.LANCZOS)
    dev_h = scr_h + 2 * bezel
    device = Image.new('RGBA', (dev_w, dev_h), (0, 0, 0, 0))
    d = ImageDraw.Draw(device)
    d.rounded_rectangle([0, 0, dev_w - 1, dev_h - 1], radius=120, fill='#1C1C1E')
    mask = Image.new('L', (scr_w, scr_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, scr_w - 1, scr_h - 1], radius=90, fill=255)
    device.paste(shot, (bezel, bezel), mask)
    img.paste(device, ((W - dev_w) // 2, top), device)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--bg', default='#F7F5F0')
    p.add_argument('--verb', required=True)
    p.add_argument('--desc', required=True)
    p.add_argument('--verb-color', default='#C96A5E')
    p.add_argument('--desc-color', default='#2B2B2B')
    p.add_argument('--screenshot')
    p.add_argument('--mascot')
    p.add_argument('--badge')
    p.add_argument('--quote')
    p.add_argument('--font', required=True, help='TTF for headlines (bold/extrabold)')
    p.add_argument('--font-medium', help='TTF for the quote (defaults to --font)')
    p.add_argument('--output', required=True)
    a = p.parse_args()
    a.desc = a.desc.replace('\\n', '\n')
    if a.quote:
        a.quote = a.quote.replace('\\n', '\n')
    global FONT, FONT_MED
    FONT = a.font
    FONT_MED = a.font_medium or a.font

    img = Image.new('RGB', (W, H), a.bg)
    draw = ImageDraw.Draw(img)
    y_end = draw_headline(draw, a.verb, a.desc, a.verb_color, a.desc_color)

    if a.screenshot:
        paste_device(img, a.screenshot, max(y_end + 70, 760))
    if a.mascot:
        m = Image.open(a.mascot).convert('RGBA')
        mh = 1150
        mw = int(mh * m.width / m.height)
        m = m.resize((mw, mh), Image.LANCZOS)
        img.paste(m, ((W - mw) // 2, y_end + 90), m)
        draw = ImageDraw.Draw(img)
        if a.badge:
            f = ImageFont.truetype(FONT, 64)
            center(draw, a.badge.upper(), f, y_end + 90 + mh + 120, a.desc_color)
        if a.quote:
            f = ImageFont.truetype(FONT_MED, 56)
            for i, line in enumerate(a.quote.split('\n')):
                center(draw, line, f, H - 340 + i * 78, '#6B6B63')

    img.save(a.output)
    print(f'scaffold -> {a.output}')


if __name__ == '__main__':
    main()
