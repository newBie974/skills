#!/usr/bin/env python3
"""sheet.py — put several captures on one captioned contact sheet (needs Pillow).

  python3 sheet.py captures/desktop.jpg captures/phone.jpg -o captures/sheet.jpg
  python3 sheet.py before.jpg after.jpg --captions "before|after" --title "Square, noon" -o compare.jpg

Images in a row share the same height, so a wide desktop capture and a tall phone capture sit side by
side without distortion. One line per image is printed with its size, mean brightness and contrast (sd):
a FLAT or DARK flag means that capture is probably empty, whatever its caption says.
"""
import argparse
import math
import os
import re
import sys

try:
    from PIL import Image, ImageDraw, ImageFont, ImageStat
except ImportError:
    sys.exit("sheet.py needs Pillow: python3 -m pip install Pillow")

BG, FG = (20, 20, 20), (236, 236, 230)


# System fonts that cover accents and signs such as "×"; Pillow's built-in font is the last resort.
SYSTEM_FONTS = [
    "/System/Library/Fonts/Supplemental/Arial.ttf", "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/TTF/DejaVuSans.ttf",
    "C:/Windows/Fonts/arial.ttf",
]


def load_font(path, size):
    for candidate in ([path] if path else SYSTEM_FONTS):
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            if path:
                sys.exit(f"sheet.py: cannot read the font {path}")
    try:
        return ImageFont.load_default(size)        # Pillow 10.1 and later: scalable built-in font
    except TypeError:
        return ImageFont.load_default()            # older Pillow: small bitmap font


def fit_text(draw, text, font, width):
    """Shortens text with an ellipsis until it fits in `width` pixels."""
    if draw.textlength(text, font=font) <= width:
        return text
    while len(text) > 1 and draw.textlength(text + "…", font=font) > width:
        text = text[:-1]
    return text + "…"


def wrap_text(draw, text, font, width, max_lines=2):
    """Breaks a caption on spaces and hyphens into at most `max_lines` lines of `width` pixels."""
    lines, line = [], ""
    for token in re.findall(r"[^\s-]+-?|\s+", text):
        if line and draw.textlength((line + token).rstrip(), font=font) > width:
            lines.append(line.rstrip())
            line = token.lstrip()
        else:
            line += token
    lines.append(line.rstrip())
    if len(lines) > max_lines:
        lines = lines[:max_lines - 1] + [" ".join(lines[max_lines - 1:])]
    return [fit_text(draw, l, font, width) for l in lines]


def main():
    ap = argparse.ArgumentParser(description="Contact sheet with captions from a list of images.", epilog=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("images", nargs="+", help="image files, in reading order")
    ap.add_argument("-o", "--output", default="sheet.jpg", help="output file, .jpg or .png (default sheet.jpg)")
    ap.add_argument("--captions", help='captions in order, separated by | (default: file names without extension)')
    ap.add_argument("--title", help="a title line above the sheet")
    ap.add_argument("--cols", type=int, help="images per row (default: one row up to 3 images, then close to a square)")
    ap.add_argument("--width", type=int, default=1600, help="sheet width in pixels (default 1600)")
    ap.add_argument("--row-height", type=int, default=900, help="tallest allowed row in pixels (default 900)")
    ap.add_argument("--font", help="TrueType font file for the captions (default: Pillow's built-in font)")
    ap.add_argument("--quality", type=int, default=85, help="JPEG quality (default 85)")
    a = ap.parse_args()

    missing = [f for f in a.images if not os.path.isfile(f)]
    if missing:
        sys.exit("sheet.py: no such file: " + ", ".join(missing))
    captions = a.captions.split("|") if a.captions else [os.path.splitext(os.path.basename(f))[0] for f in a.images]
    if len(captions) != len(a.images):
        sys.exit(f"sheet.py: {len(a.images)} images but {len(captions)} captions")

    images = [Image.open(f).convert("RGB") for f in a.images]
    n = len(images)
    cols = a.cols or (n if n <= 3 else math.ceil(math.sqrt(n)))
    gap, margin, size = 12, 16, max(14, a.width // 70)
    font, title_font = load_font(a.font, size), load_font(a.font, int(size * 1.35))
    line_h = int(size * 1.3)
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))

    # Rows of `cols` images; inside a row every image gets the same height.
    rows, height = [], None
    for start in range(0, n, cols):
        row = images[start:start + cols]
        free = a.width - 2 * margin - gap * (len(row) - 1)
        h = free / sum(im.width / im.height for im in row)
        h = min(h, a.row_height, height if (height and len(row) < cols) else h)    # a short last row is not blown up
        height = h
        h = int(h)
        texts = [wrap_text(probe, captions[start + k], font, max(1, round(im.width * h / im.height))) for k, im in enumerate(row)]
        rows.append((start, row, h, texts, int(size * 0.7) + line_h * max(len(t) for t in texts)))

    title_h = int(size * 2.6) if a.title else 0
    total_h = margin + title_h + sum(h + strip + gap for _, _, h, _, strip in rows) - gap + margin
    sheet = Image.new("RGB", (a.width, total_h), BG)
    draw = ImageDraw.Draw(sheet)
    if a.title:
        draw.text((margin, margin), fit_text(draw, a.title, title_font, a.width - 2 * margin), font=title_font, fill=FG)

    y = margin + title_h
    for start, row, h, texts, strip in rows:
        x = margin
        for k, im in enumerate(row):
            w = max(1, round(im.width * h / im.height))
            sheet.paste(im.resize((w, h), Image.LANCZOS), (x, y))
            stat = ImageStat.Stat(im.convert("L"))
            mean, sd = stat.mean[0], stat.stddev[0]
            flag = "  FLAT: almost uniform, probably blank" if sd < 3 else "  DARK: almost black" if mean < 8 else ""
            for i, text in enumerate(texts[k]):
                draw.text((x, y + h + int(size * 0.35) + i * line_h), text, font=font, fill=(240, 120, 90) if flag else FG)
            print(f"{a.images[start + k]}  {im.width}x{im.height}  mean {mean:.0f}  sd {sd:.0f}  \"{captions[start + k]}\"{flag}")
            x += w + gap
        y += h + strip + gap

    os.makedirs(os.path.dirname(os.path.abspath(a.output)), exist_ok=True)
    if a.output.lower().endswith(".png"):
        sheet.save(a.output)
    else:
        sheet.save(a.output, quality=a.quality)
    print(f"sheet  {a.output}  {sheet.width}x{sheet.height}  {n} images, {len(rows)} row(s)")
    if sheet.height > 2 * sheet.width:
        print("note   the sheet is very tall: viewers shrink it, details will be lost. Use --cols or make two sheets.")


if __name__ == "__main__":
    main()
