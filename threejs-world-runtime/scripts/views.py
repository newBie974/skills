#!/usr/bin/env python3
"""views.py - propose the fixed viewpoints of a world folder, as a views list.

  python3 views.py public/world                 # writes views.json next to where you run it
  python3 views.py public/world -o captures/views.json

Reads meta.json, height.bin, the ring grids, buildings.json and features.json of a world folder
(WORLD-FORMAT.md, format 1) and writes four or five views in the frame of the data
(x east, z south, y up, metres):

  street     the default start of the starter (no coordinates: the game chooses)
  square     standing on the road vertex with the most buildings around, looking along the road
  buildings  a free camera 35 degrees above the densest built part, from its most open side
  overhead   a free camera above the whole playable area, north up
  far        a free camera far outside, when the folder has a far relief ring

"at" is [x, z, heading] for ?at= or player.place; "view" is [px, py, pz, tx, ty, tz] for
window.__game.view. Any capture tool can use them; the list is in the format that shot.mjs of
the headless-game-qa skill takes with --views.

These are starting points computed from the data, not judgement: once you have looked at the
captures, replace "square" by a place people know, and keep the file for the whole project.

Python 3.9+, standard library only. Exit code: 0 written, 1 the folder is missing a file or
is not format 1, 2 bad usage.
"""
import argparse, array, json, math, os, sys


def grid16(path, n, m, lo, hi):
    """16-bit little-endian grid -> function (col, row) -> altitude in metres, clamped at the edges."""
    a = array.array('H')
    with open(path, 'rb') as f:
        a.frombytes(f.read())
    if sys.byteorder == 'big':
        a.byteswap()
    if len(a) != n * m:
        raise ValueError(f'{path}: {len(a)} samples, expected {n} x {m}')
    k = (hi - lo) / 65535
    return lambda i, j: lo + a[min(max(int(j), 0), m - 1) * n + min(max(int(i), 0), n - 1)] * k


def build(folder):
    def load(name):
        with open(os.path.join(folder, name), encoding='utf-8') as f:
            return json.load(f)
    meta = load('meta.json')
    if meta.get('format') != 1:
        raise ValueError(f'meta.json: format {meta.get("format")}, this script reads format 1')
    W, H, cell = meta['width'], meta['height'], meta['cell']
    near = grid16(os.path.join(folder, 'height.bin'), meta['gridW'], meta['gridH'], meta['hmin'], meta['hmax'])
    rings = [(r, grid16(os.path.join(folder, r['name'] + '.bin'), r['n'], r['n'], r['hmin'], r['hmax'])) for r in meta.get('rings', [])]

    def ground(x, z):
        if abs(x) <= W / 2 and abs(z) <= H / 2:
            return near((x + W / 2) / cell, (z + H / 2) / cell)
        for r, g in rings:
            if abs(x) < r['size'] / 2 and abs(z) < r['size'] / 2:
                return g((x + r['size'] / 2) * r['n'] / r['size'], (z + r['size'] / 2) * r['n'] / r['size'])
        return near((x + W / 2) / cell, (z + H / 2) / cell)          # no ring there: the nearest edge of the area

    centres = [(sum(p[0] for p in b['p']) / len(b['p']), sum(p[1] for p in b['p']) / len(b['p'])) for b in load('buildings.json')['buildings']]
    around = lambda x, z, r: sum(1 for cx, cz in centres if math.hypot(cx - x, cz - z) < r)
    r3 = lambda *v: [round(c, 1) for c in v]
    views, notes = [{'name': 'street'}], ['street     the default start']

    # square: the road vertex with the most buildings within 40 m, at least 4 m from any building centre
    best = None
    for w in load('features.json')['ways']:
        if w.get('tunnel') or w.get('bridge') or w.get('kind') in ('path', 'footway', 'steps', 'track'):
            continue
        for (x, z), (x2, z2) in zip(w['p'], w['p'][1:]):
            if abs(x) > W / 2 - 10 or abs(z) > H / 2 - 10 or around(x, z, 4):
                continue
            n = around(x, z, 40)
            if not best or n > best[0]:
                best = (n, x, z, math.atan2(x2 - x, z2 - z), w.get('name') or w.get('kind'))
    if best and best[0]:
        views.append({'name': 'square', 'at': [round(best[1], 1), round(best[2], 1), round(best[3], 2)]})
        notes.append(f'square     on "{best[4]}", {best[0]} buildings within 40 m')

    # buildings: look at the densest built spot from 35 degrees up, from the side where the ground is lowest
    if centres:
        tx, tz = max(centres, key=lambda c: around(c[0], c[1], 60))
        ty, d = ground(tx, tz), min(min(W, H) * 0.3, 150)
        px, pz = min(((tx + d * math.sin(a), tz + d * math.cos(a)) for a in (k * math.pi / 4 for k in range(8))), key=lambda p: ground(*p))
        views.append({'name': 'buildings', 'view': r3(px, max(ty + d * 0.7, ground(px, pz) + 15), pz, tx, ty, tz)})
        notes.append(f'buildings  {around(tx, tz, 60)} buildings within 60 m of the target')

    # overhead: the whole area, north up, the camera a little to the south so that walls show
    S, g0 = max(W, H), ground(0, 0)
    views.append({'name': 'overhead', 'view': r3(0, g0 + S, S * 0.55, 0, g0, 0)})
    notes.append(f'overhead   {round(S)} m above the centre')

    # far: from outside the area, high enough to clear the ground under the camera, when there is far relief
    if rings:
        d = min(rings[0][0]['size'] * 0.42, S * 4)
        px, pz = min(((d * math.sin(a), d * math.cos(a)) for a in (k * math.pi / 4 for k in range(8))), key=lambda p: ground(*p))
        views.append({'name': 'far', 'view': r3(px, max(g0 + d * 0.45, ground(px, pz) + 40), pz, 0, g0, 0)})
        notes.append(f'far        {round(d)} m from the centre')
    else:
        notes.append('far        skipped: the folder has no far relief ring')
    return views, notes


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('world', help='world folder (the one that holds meta.json)')
    ap.add_argument('-o', '--out', default='views.json', help='file to write (default views.json)')
    args = ap.parse_args()
    try:
        views, notes = build(args.world)
        if os.path.dirname(args.out):
            os.makedirs(os.path.dirname(args.out), exist_ok=True)
        with open(args.out, 'w', encoding='utf-8') as f:
            f.write('[' + ',\n '.join(json.dumps(v) for v in views) + ']\n')
    except (OSError, ValueError, KeyError) as e:
        sys.exit(f'views.py: {e if not isinstance(e, KeyError) else f"missing field {e} in the world folder"}')
    print('\n'.join(notes))
    print(f'wrote {args.out} ({len(views)} views)')


if __name__ == '__main__':
    main()
