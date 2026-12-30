#!/usr/bin/env python3
"""Share card (1200x630) and site icons, composed deterministically.

The card is what people see before they click: a messenger shows this image,
the title and one sentence, and nothing else. So it is built like a print job,
not generated: a real capture of the game on one side, the title on a plain
panel on the other, and every piece of text MEASURED before it is placed.

Two mistakes this script exists to prevent, both made on the first card of the
project this method comes from:
  - an ornament placed at a fixed x next to the title, on top of its last letters
    (here the mark goes after the measured width of the title, and the script
    refuses to write a card whose boxes overlap);
  - a crop that hid the subject of the capture behind the text panel
    (here --focus says which point of the capture must stay visible, and the
    script reports where it lands).

Outputs: the card, two icons (180 px for phones, 64 px for the browser tab) and,
with --review, one sheet showing the card at full size, at chat-list size, as a
centre square crop, and the icons at real size. Look at that sheet before you ship.

Needs Pillow. Fonts: system serif/sans by default (see --font-*), Pillow's
built-in font as a last resort.

Exit codes: 0 written, 1 refused (a text does not fit, or boxes would overlap:
nothing is written), 2 usage error.
"""
import argparse
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BAND = 14          # accent band at the top of the text panel
PAD_OUT = 44       # panel margin on the outer side of the card
PAD_IN = 36        # panel margin on the picture side
PAD_Y = 34         # free space kept above and below the text stack

FONT_DIRS = [
    '/System/Library/Fonts/Supplemental', '/System/Library/Fonts', '/Library/Fonts', '~/Library/Fonts',
    '/usr/share/fonts', '/usr/local/share/fonts', '~/.fonts', '~/.local/share/fonts',
    'C:/Windows/Fonts',
]
ROLES = {
    'title': ['Georgia Bold.ttf', 'georgiab.ttf', 'DejaVuSerif-Bold.ttf', 'LiberationSerif-Bold.ttf',
              'NotoSerif-Bold.ttf', 'Times New Roman Bold.ttf', 'timesbd.ttf', 'FreeSerifBold.ttf'],
    'italic': ['Georgia Italic.ttf', 'georgiai.ttf', 'DejaVuSerif-Italic.ttf', 'LiberationSerif-Italic.ttf',
               'NotoSerif-Italic.ttf', 'Times New Roman Italic.ttf', 'timesi.ttf', 'FreeSerifItalic.ttf'],
    'text': ['Georgia.ttf', 'georgia.ttf', 'DejaVuSerif.ttf', 'LiberationSerif-Regular.ttf',
             'NotoSerif-Regular.ttf', 'Times New Roman.ttf', 'times.ttf', 'FreeSerif.ttf'],
    'label': ['Arial Bold.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf',
              'NotoSans-Bold.ttf', 'FreeSansBold.ttf'],
}


class Unfit(Exception):
    """The text cannot be laid out without overlap or overflow."""


def warn(msg):
    print(f'warning: {msg}', file=sys.stderr)


def hex_colour(s):
    s = s.lstrip('#')
    if len(s) == 3:
        s = ''.join(c * 2 for c in s)
    if len(s) != 6:
        raise argparse.ArgumentTypeError(f'not a hex colour: {s}')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def pair(s):
    try:
        x, y = (float(v) for v in s.split(','))
    except ValueError:
        raise argparse.ArgumentTypeError('expected two numbers like 0.6,0.5')
    if not (0 <= x <= 1 and 0 <= y <= 1):
        raise argparse.ArgumentTypeError('both numbers must be between 0 and 1')
    return x, y


class Fonts:
    """Finds a font file per role once, then hands out sizes."""

    def __init__(self, overrides, extra_dirs, builtin):
        self.paths, self.cache = {}, {}
        index = {}
        if not builtin:
            for d in list(extra_dirs) + FONT_DIRS:
                d = os.path.expanduser(d)
                if not os.path.isdir(d):
                    continue
                for root, _dirs, files in os.walk(d):
                    for f in files:
                        index.setdefault(f.lower(), os.path.join(root, f))
        for role, names in ROLES.items():
            if overrides.get(role):
                self.paths[role] = overrides[role]
                continue
            self.paths[role] = next((index[n.lower()] for n in names if n.lower() in index), None)
        missing = [r for r, p in self.paths.items() if p is None]
        if missing:
            warn(f'no system font found for {", ".join(missing)}: using Pillow\'s built-in font. '
                 'Pass --font-title / --font-italic / --font-text / --font-label for a real typeface.')

    def get(self, role, size):
        key = (role, size)
        if key not in self.cache:
            p = self.paths[role]
            if p:
                self.cache[key] = ImageFont.truetype(p, size)
            else:
                try:
                    self.cache[key] = ImageFont.load_default(size=size)
                except TypeError:   # Pillow < 10.1 has only a tiny bitmap font
                    raise SystemExit('og_image: this Pillow has no scalable built-in font; pass --font-* files.')
        return self.cache[key]

    def describe(self):
        return {r: (os.path.basename(p) if p else 'Pillow built-in') for r, p in self.paths.items()}


def missing_glyphs(font, text):
    """Characters the font cannot draw (it would draw an empty box instead)."""
    try:
        void = font.getmask('\uffff')
        void = (void.size, bytes(void))
    except Exception:
        return []
    out = []
    for ch in sorted(set(text)):
        if ch.isspace():
            continue
        m = font.getmask(ch)
        if (m.size, bytes(m)) == void or m.getbbox() is None:
            out.append(ch)
    return out


def width(font, text):
    return font.getlength(text)


def line_height(font):
    ascent, descent = font.getmetrics()
    return ascent + descent


def wrap(font, text, max_w, max_lines):
    """Greedy wrap by measured width. None when it needs more than max_lines."""
    lines, cur = [], ''
    for word in text.split():
        trial = f'{cur} {word}'.strip()
        if width(font, trial) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    if len(lines) > max_lines or any(width(font, l) > max_w for l in lines):
        return None
    return lines


def balanced_two(font, text, max_w, last_reserve):
    """Best split in two lines: the narrowest pair that fits. last_reserve is kept free after line 2."""
    words = text.split()
    best = None
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:])
        wa, wb = width(font, a), width(font, b) + last_reserve
        if wa <= max_w and wb <= max_w and (best is None or max(wa, wb) < best[0]):
            best = (max(wa, wb), [a, b])
    return best[1] if best else None


def fit_title(fonts, text, max_w, mark_ratio, cap):
    """Largest title that fits: one line if it stays big, else two balanced lines."""
    def reserve(size):
        return size * (mark_ratio + 0.22) if mark_ratio else 0   # the mark and the gap before it

    one = next((s for s in range(min(cap, 104), 39, -2) if width(fonts.get('title', s), text) + reserve(s) <= max_w), None)
    two = None
    if ' ' in text.strip():
        for s in range(min(cap, 88), 39, -2):
            lines = balanced_two(fonts.get('title', s), text, max_w, reserve(s))
            if lines:
                two = (s, lines)
                break
    if one and (one >= 60 or not two or one >= two[0]):
        return one, [text]
    if two:
        return two
    if one:
        return one, [text]
    need = width(fonts.get('title', 40), text) + reserve(40)
    raise Unfit(f'the title needs {need:.0f} px at the smallest size and the panel offers {max_w:.0f}: shorten it or widen --panel')


def cover_crop(src, rw, rh, focus):
    """Crop src to the rw x rh ratio so that the focus point stays in the middle if it can."""
    sw, sh = src.size
    scale = max(rw / sw, rh / sh)
    cw, ch = rw / scale, rh / scale
    cx = min(max(focus[0] * sw, cw / 2), sw - cw / 2)
    cy = min(max(focus[1] * sh, ch / 2), sh - ch / 2)
    box = (round(cx - cw / 2), round(cy - ch / 2), round(cx + cw / 2), round(cy + ch / 2))
    out = src.crop(box).resize((rw, rh), Image.LANCZOS)
    landed = ((focus[0] * sw - box[0]) * scale, (focus[1] * sh - box[1]) * scale)
    return out, box, landed


def overlap(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def compose(a, fonts):
    card = Image.new('RGB', (W, H), a.paper)
    left = a.panel_side == 'left'
    px0 = 0 if left else W - a.panel
    ix0 = a.panel if left else 0
    src = Image.open(a.capture).convert('RGB')
    if src.width < W - a.panel or src.height < H:
        warn(f'the capture is {src.width}x{src.height}: smaller than the {W - a.panel}x{H} it must fill, it will look soft')
    pic, box, landed = cover_crop(src, W - a.panel, H, a.focus)
    card.paste(pic, (ix0, 0))
    d = ImageDraw.Draw(card)
    d.rectangle((px0, 0, px0 + a.panel - 1, BAND - 1), fill=a.accent)
    edge = a.panel if left else W - a.panel
    d.rectangle((edge - 1, 0, edge + 1, H), fill=tuple(int(c * 0.35) for c in a.ink))

    x0 = px0 + (PAD_OUT if left else PAD_IN)
    max_w = a.panel - PAD_OUT - PAD_IN
    area = (px0, BAND, px0 + a.panel, H)
    mark = Image.open(a.mark).convert('RGBA') if a.mark else None
    mark_ratio = mark.width / mark.height if mark else 0

    # Fit, then shrink the title until the whole stack fits the panel height.
    cap = 104
    while True:
        blocks = []   # (kind, font, lines, colour, gap_before)
        if a.kicker:
            kf = next((fonts.get('label', s) for s in range(23, 14, -1) if width(fonts.get('label', s), a.kicker) + 32 <= max_w), None)
            if kf is None:
                raise Unfit('the kicker does not fit on one line: shorten it')
            blocks.append(('kicker', kf, [a.kicker], a.paper, 0))
        tsize, tlines = fit_title(fonts, a.title, max_w, mark_ratio, cap)
        blocks.append(('title', fonts.get('title', tsize), tlines, a.ink, 30 if a.kicker else 0))
        if a.subtitle:
            sub = None
            for s in range(42, 25, -2):
                f = fonts.get('italic', s)
                lines = wrap(f, a.subtitle, max_w, 1 if s > 30 else 2)
                if lines:
                    sub = (f, lines)
                    break
            if sub is None:
                raise Unfit('the subtitle does not fit on two lines: shorten it')
            blocks.append(('subtitle', sub[0], sub[1], a.accent, 12))
        if a.tagline:
            tag = None
            for s in range(27, 19, -1):
                f = fonts.get('text', s)
                lines = wrap(f, a.tagline, max_w, 3)
                if lines:
                    tag = (f, lines)
                    break
            if tag is None:
                raise Unfit('the tagline does not fit on three lines: one sentence is enough')
            blocks.append(('tagline', tag[0], tag[1], a.ink, 30))

        def block_h(kind, f, lines):
            if kind == 'kicker':
                return line_height(f) + 20
            lead = 1.04 if kind == 'title' else 1.28
            return round(line_height(f) * (1 + lead * (len(lines) - 1)))

        total = sum(g + block_h(k, f, l) for k, f, l, _c, g in blocks)
        room = H - BAND - 2 * PAD_Y
        if total <= room:
            break
        if tsize <= 40:
            raise Unfit(f'the text stack is {total} px tall and the panel offers {room}: drop the tagline or shorten the texts')
        cap = tsize - 2

    y = BAND + PAD_Y + (room - total) // 2
    boxes = []    # (name, ink box) of everything drawn, to prove nothing overlaps
    for kind, f, lines, colour, gap in blocks:
        y += gap
        if kind == 'kicker':
            w = round(width(f, lines[0])) + 32
            h = line_height(f) + 20
            d.rectangle((x0, y, x0 + w, y + h), fill=a.accent)
            d.text((x0 + 16, y + 10), lines[0], font=f, fill=colour)
            boxes.append(('kicker', (x0, y, x0 + w, y + h)))
            y += h
            continue
        lead = 1.04 if kind == 'title' else 1.28
        step = round(line_height(f) * lead)
        for i, line in enumerate(lines):
            ly = y + i * step
            d.text((x0, ly), line, font=f, fill=colour)
            boxes.append((f'{kind} line {i + 1}', d.textbbox((x0, ly), line, font=f)))
        if kind == 'title' and mark:
            last_y = y + (len(lines) - 1) * step
            ink = d.textbbox((x0, last_y), lines[-1], font=f)
            mh = round(f.size * 1.0)
            mw = round(mh * mark_ratio)
            mx = ink[2] + round(f.size * 0.18)            # after the MEASURED end of the title
            my = round(last_y + f.getmetrics()[0] - mh)   # sitting on the baseline
            m = mark.resize((mw, mh), Image.LANCZOS)
            card.paste(m, (mx, my), m)
            boxes.append(('mark', (mx, my, mx + mw, my + mh)))
        y += block_h(kind, f, lines)

    problems = []
    for name, b in boxes:
        if b[0] < area[0] + 8 or b[2] > area[2] - 8 or b[1] < area[1] + 4 or b[3] > area[3] - 4:
            problems.append(f'{name} leaves the text panel: box {tuple(round(v) for v in b)}, panel {area}')
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            if overlap(boxes[i][1], boxes[j][1]):
                problems.append(f'{boxes[i][0]} overlaps {boxes[j][0]}')
    if problems:
        raise Unfit('; '.join(problems))

    for role, text in (('title', a.title), ('italic', a.subtitle or ''), ('text', a.tagline or ''), ('label', a.kicker or '')):
        bad = missing_glyphs(fonts.get(role, 40), text)
        if bad:
            warn(f'the {role} font has no glyph for {" ".join(bad)}: they will show as empty boxes. Pick another --font-{role}.')

    info = {'title_px': tsize, 'title_lines': tlines, 'crop_box': box,
            'focus_at': (round(ix0 + landed[0]), round(landed[1])), 'boxes': boxes}
    return card, info


def make_icon(a, fonts, size):
    big = 720
    if a.icon_from:
        src = Image.open(a.icon_from).convert('RGB')
        s = min(src.size)
        box = ((src.width - s) // 2, (src.height - s) // 2, (src.width + s) // 2, (src.height + s) // 2)
        icon = src.crop(box).resize((big, big), Image.LANCZOS)
    elif a.mark:
        icon = Image.new('RGB', (big, big), a.paper)
        m = Image.open(a.mark).convert('RGBA')
        k = big * 0.68 / max(m.size)
        m = m.resize((max(1, round(m.width * k)), max(1, round(m.height * k))), Image.LANCZOS)
        icon.paste(m, ((big - m.width) // 2, (big - m.height) // 2), m)
    else:
        icon = Image.new('RGB', (big, big), a.accent)
        letter = next((c for c in a.title if c.isalnum()), '?').upper()
        f = fonts.get('title', 500)
        d = ImageDraw.Draw(icon)
        l, t, r, b = d.textbbox((0, 0), letter, font=f)       # centre the INK, not the line box
        d.text(((big - (r - l)) / 2 - l, (big - (b - t)) / 2 - t), letter, font=f, fill=a.paper)
    return icon.resize((size, size), Image.LANCZOS)


def save_card(card, path, max_kb):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    if not path.lower().endswith(('.jpg', '.jpeg')):
        card.save(path)
        return os.path.getsize(path), None
    q = 90
    while True:
        card.save(path, quality=q, optimize=True, progressive=True)
        size = os.path.getsize(path)
        if size <= max_kb * 1024 or q <= 60:
            return size, q
        q -= 5


def review_sheet(card, icons, path, fonts):
    """One image to judge in ten seconds: full card, small card, square crop, icons at real size."""
    pad, label_h = 24, 26
    sheet = Image.new('RGB', (W + 2 * pad, H + 2 * pad + label_h + 240 + label_h + pad), (236, 236, 236))
    d = ImageDraw.Draw(sheet)
    f = fonts.get('label', 15)
    grey = (70, 70, 70)
    d.text((pad, pad - 4), f'{W} x {H}: the card as crawlers fetch it', font=f, fill=grey)
    sheet.paste(card, (pad, pad + label_h))
    y = pad + label_h + H + pad
    x = pad
    small = card.resize((400, 210), Image.LANCZOS)
    d.text((x, y - 4), '400 px: in a chat', font=f, fill=grey)
    sheet.paste(small, (x, y + label_h))
    x += 400 + pad
    sq = card.crop(((W - H) // 2, 0, (W + H) // 2, H)).resize((210, 210), Image.LANCZOS)
    d.text((x, y - 4), 'centre square crop', font=f, fill=grey)
    sheet.paste(sq, (x, y + label_h))
    x += 210 + pad
    tiny = card.resize((160, 84), Image.LANCZOS)
    d.text((x, y - 4), '160 px: in a list', font=f, fill=grey)
    sheet.paste(tiny, (x, y + label_h))
    x += 160 + pad
    for size in (180, 64, 32):
        icon = icons[size]
        d.text((x, y - 4), f'{size} px', font=f, fill=grey)
        sheet.paste(icon, (x, y + label_h))
        x += size + pad
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    sheet.save(path, quality=88) if path.lower().endswith(('.jpg', '.jpeg')) else sheet.save(path)


def main():
    p = argparse.ArgumentParser(
        description='Compose a 1200x630 share card (capture + measured text) and 180/64 px icons.',
        epilog='Example: og_image.py --capture captures/square.jpg --title "Hill Town" --subtitle "a walk at cat height" '
               '--tagline "A real village rebuilt from open data." --out public/share.jpg --icons-dir public '
               '--review captures/share-review.jpg',
        formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--capture', required=True, help='a real capture of the game (at least 700x630, larger is better)')
    p.add_argument('--title', required=True, help='the name, as it must be read at thumbnail size')
    p.add_argument('--subtitle', help='one short line under the title')
    p.add_argument('--tagline', help='one sentence: what it is, for someone who has never heard of it')
    p.add_argument('--kicker', help='small label above the title (place, genre)')
    p.add_argument('--out', required=True, help='card to write (.jpg or .png)')
    p.add_argument('--icons-dir', help='write icon-180.png and icon-64.png there')
    p.add_argument('--review', help='also write a review sheet (card at several sizes + icons)')
    p.add_argument('--focus', type=pair, default=(0.5, 0.5), metavar='X,Y',
                   help='point of the capture that must stay visible, as fractions of its width and height (default 0.5,0.5)')
    p.add_argument('--panel', type=int, default=500, help='width of the text panel in px (default 500)')
    p.add_argument('--panel-side', choices=['left', 'right'], default='left')
    p.add_argument('--mark', help='small transparent PNG placed after the title (logo, ornament); also used for the icons')
    p.add_argument('--icon-from', help='image whose centre square becomes the icons (default: the mark, else the first letter of the title)')
    p.add_argument('--paper', type=hex_colour, default='f6f3ea', help='panel colour (hex, default f6f3ea)')
    p.add_argument('--ink', type=hex_colour, default='23262b', help='text colour (hex, default 23262b)')
    p.add_argument('--accent', type=hex_colour, default='b3352b', help='band, subtitle and icon colour (hex, default b3352b)')
    p.add_argument('--font-title', help='font file for the title (default: a system bold serif)')
    p.add_argument('--font-italic', help='font file for the subtitle')
    p.add_argument('--font-text', help='font file for the tagline')
    p.add_argument('--font-label', help='font file for the kicker and the review labels')
    p.add_argument('--font-dir', action='append', default=[], help='extra folder to search for fonts (repeatable)')
    p.add_argument('--builtin-font', action='store_true', help="ignore system fonts, use Pillow's built-in one (plain, but identical everywhere)")
    p.add_argument('--max-kb', type=int, default=300, help='lower the JPEG quality until the card weighs less than this (default 300)')
    a = p.parse_args()

    for path in (a.capture, a.mark, a.icon_from, a.font_title, a.font_italic, a.font_text, a.font_label):
        if path and not os.path.isfile(path):
            p.error(f'file not found: {path}')
    if not 300 <= a.panel <= 800:
        p.error('--panel must be between 300 and 800')

    fonts = Fonts({'title': a.font_title, 'italic': a.font_italic, 'text': a.font_text, 'label': a.font_label},
                  a.font_dir, a.builtin_font)
    try:
        card, info = compose(a, fonts)
    except Unfit as e:
        print(f'og_image: nothing written. {e}', file=sys.stderr)
        return 1

    size, q = save_card(card, a.out, a.max_kb)
    print(f'card    {a.out}  {W}x{H}  {size / 1024:.0f} KB' + (f'  (JPEG quality {q})' if q else ''))
    if size > a.max_kb * 1024:
        warn(f'the card weighs more than {a.max_kb} KB: ' + ('even at JPEG quality 60, use a calmer capture' if q else 'write a .jpg, a PNG of a 3D capture is heavy'))
    print(f'title   {info["title_px"]} px on {len(info["title_lines"])} line(s): {" / ".join(info["title_lines"])}')
    print(f'crop    {info["crop_box"]} of the capture; your focus point lands at {info["focus_at"]} on the card')
    print(f'fonts   {fonts.describe()}')

    icons = {s: make_icon(a, fonts, s) for s in (180, 64, 32)}
    if a.icons_dir:
        os.makedirs(a.icons_dir, exist_ok=True)
        for s in (180, 64):
            out = os.path.join(a.icons_dir, f'icon-{s}.png')
            icons[s].save(out)
            print(f'icon    {out}  {s}x{s}')
    if a.review:
        review_sheet(card, icons, a.review, fonts)
        print(f'review  {a.review}  <- look at it, and show it to the human, before deploying')
    print('ok      no text box overlaps another or leaves the panel')
    return 0


if __name__ == '__main__':
    sys.exit(main())
