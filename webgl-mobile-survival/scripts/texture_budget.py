#!/usr/bin/env python3
"""Estimate the GPU memory that the textures of an asset folder take once loaded.

A JPEG, PNG or WebP is decoded before it reaches the graphics card: it costs
width x height x 4 bytes there, plus one third for mipmaps, whatever the file
weighs. A 5 MB JPEG of 4096 x 4096 px is 89 MB of texture. This script walks one
or more folders, reads the pixel size of every image (including the ones packed
inside .glb models), adds it up, compares with a budget and lists the worst
offenders, then shows what the total becomes when every image is capped at a
given size.

    python3 texture_budget.py public/assets public/world --budget 256
    python3 texture_budget.py public/assets --top 30 --exclude '*/ui/*'
    python3 texture_budget.py public/assets-low --budget 256 --json > budget.json

Exit code: 0 within budget, 1 over budget, 2 bad usage.

What the number is, and is not:
- It is a FLOOR for texture memory. Textures made at run time are not in the
  folder: canvas atlases, shadow maps, render targets, environment maps derived
  from an HDR. Count those in the running page (assets/diag.js has
  sceneTextureMemory).
- It counts every image in the folder as one RGBA8 texture with mipmaps. A file
  the game never loads (a second sky, an unused model, an icon, a share preview)
  inflates the total: --exclude it, or delete it, since it also weighs on the
  deploy. An image used in several sizes or layers may count more.
- It says nothing about geometry buffers, the JavaScript heap or the decoding
  peak. A phone kills a page on the whole, not on textures alone.
- The budget is your assumption. No browser publishes a limit.

Needs Python 3.8+ and Pillow. Reads headers only, changes nothing.
"""
import argparse
import base64
import fnmatch
import io
import json
import os
import struct
import sys

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.exit('texture_budget.py needs Pillow: python3 -m pip install Pillow')

Image.MAX_IMAGE_PIXELS = None          # large orthophotos are legitimate here

RASTER = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tga', '.tif', '.tiff', '.avif'}
LADDER = (4096, 2048, 1024, 512, 256, 128)
MIP = 4.0 / 3.0
KTX2_MAGIC = b'\xabKTX 20\xbb\r\n\x1a\n'


def glb_json(data):
    """Return (json dict, binary chunk) of a GLB file, or raise ValueError."""
    if len(data) < 20 or data[:4] != b'glTF':
        raise ValueError('not a GLB file')
    jlen, jtype = struct.unpack('<II', data[12:20])
    if jtype != 0x4E4F534A:
        raise ValueError('first chunk is not JSON')
    doc = json.loads(data[20:20 + jlen])
    pos, blob = 20 + jlen, b''
    if pos + 8 <= len(data):
        blen, btype = struct.unpack('<II', data[pos:pos + 8])
        if btype == 0x004E4942:
            blob = data[pos + 8:pos + 8 + blen]
    return doc, blob


def gltf_images(doc, blob):
    """Yield (name, width, height) for every image stored inside a glTF document."""
    views = doc.get('bufferViews', [])
    for k, im in enumerate(doc.get('images', [])):
        raw = None
        if 'bufferView' in im and im['bufferView'] < len(views):
            bv = views[im['bufferView']]
            if bv.get('buffer', 0) == 0 and blob:
                off = bv.get('byteOffset', 0)
                raw = blob[off:off + bv['byteLength']]
        elif str(im.get('uri', '')).startswith('data:'):
            raw = base64.b64decode(im['uri'].split(',', 1)[1])
        if raw is None:
            continue                                  # external file: found by the folder walk
        name = im.get('name') or 'image%d' % k
        if raw[:12] == KTX2_MAGIC:
            yield name, None, None                    # compressed texture inside a model
            continue
        try:
            w, h = Image.open(io.BytesIO(raw)).size
        except Exception:
            yield name, None, None
            continue
        yield name, w, h


def hdr_size(path):
    """Width and height of a Radiance .hdr file, read from its header."""
    with open(path, 'rb') as f:
        head = f.read(4096)
    end = head.find(b'\n\n')
    if end < 0:
        raise ValueError('no header end')
    parts = head[end + 2:].split(b'\n', 1)[0].split()
    dims = {parts[i][-1:]: int(parts[i + 1]) for i in (0, 2)}
    return dims[b'X'], dims[b'Y']


def ktx2_size(path):
    """(width, height, levels, bytes per pixel guess) of a KTX2 file, from its header."""
    with open(path, 'rb') as f:
        head = f.read(48)
    if head[:12] != KTX2_MAGIC:
        raise ValueError('not a KTX2 file')
    vk, _type_size, w, h, _d, _layers, _faces, levels, _scheme = struct.unpack('<9I', head[12:48])
    return w, max(h, 1), max(levels, 1), vk


def scan(folders, excludes):
    """Return (rows, unknown). A row: dict(path, w, h, file_bytes, bpp, mips, kind)."""
    rows, unknown = [], []
    for root in folders:
        base = os.path.abspath(root)
        if os.path.isfile(base):
            walk = [(os.path.dirname(base), [], [os.path.basename(base)])]
            base = os.path.dirname(base)
        else:
            walk = os.walk(base)
        label = os.path.basename(os.path.abspath(root).rstrip(os.sep)) if len(folders) > 1 else ''
        for d, dirs, files in walk:
            dirs.sort()
            for name in sorted(files):
                full = os.path.join(d, name)
                rel = os.path.relpath(full, base).replace(os.sep, '/')
                shown = (label + '/' + rel) if label else rel
                if any(fnmatch.fnmatch(shown.lower(), pat.lower()) for pat in excludes):
                    continue
                ext = os.path.splitext(name)[1].lower()
                size = os.path.getsize(full)
                try:
                    if ext in RASTER:
                        with Image.open(full) as im:
                            w, h = im.size
                        rows.append(dict(path=shown, w=w, h=h, file=size, bpp=4, mips=True, kind='image'))
                    elif ext in ('.glb', '.gltf'):
                        with open(full, 'rb') as f:
                            data = f.read()
                        doc, blob = glb_json(data) if ext == '.glb' else (json.loads(data), b'')
                        for iname, w, h in gltf_images(doc, blob):
                            if w is None:
                                unknown.append(shown + '#' + iname)
                            else:
                                rows.append(dict(path=shown + '#' + iname, w=w, h=h, file=0, bpp=4, mips=True, kind='model'))
                    elif ext == '.hdr':
                        w, h = hdr_size(full)
                        # loaded as half-float RGBA by three.js: 8 bytes per pixel, no mipmaps on the source
                        rows.append(dict(path=shown, w=w, h=h, file=size, bpp=8, mips=False, kind='hdr'))
                    elif ext == '.ktx2':
                        w, h, levels, _vk = ktx2_size(full)
                        # block formats cost 4 to 8 bits per pixel on the card; 1 byte is the careful guess
                        rows.append(dict(path=shown, w=w, h=h, file=size, bpp=1, mips=levels > 1, kind='ktx2'))
                    elif ext in ('.exr', '.basis', '.dds', '.ktx'):
                        unknown.append(shown)
                except Exception as e:                # unreadable file: say so, keep going
                    unknown.append('%s (%s)' % (shown, type(e).__name__))
    return rows, unknown


def gpu_bytes(row, cap=None, mipmaps=True):
    w, h = row['w'], row['h']
    if cap and row['kind'] in ('image', 'model') and max(w, h) > cap:
        k = cap / float(max(w, h))
        w, h = max(1, round(w * k)), max(1, round(h * k))
    return w * h * row['bpp'] * (MIP if (mipmaps and row['mips']) else 1.0)


def mb(n):
    return n / 1e6


def main():
    ap = argparse.ArgumentParser(
        description='Estimate the GPU texture memory of an asset folder and compare it with a budget.',
        epilog='The estimate is a floor (run-time textures are not in the folder) and the budget is your '
               'assumption: no browser publishes a limit. See the docstring at the top of this file.')
    ap.add_argument('folders', nargs='+', help='asset folders (or single files) to scan')
    ap.add_argument('--budget', type=float, default=256.0, metavar='MB',
                    help='texture budget in MB (default 256, an assumption to record, not a platform limit)')
    ap.add_argument('--top', type=int, default=15, metavar='N', help='how many worst offenders to list (default 15)')
    ap.add_argument('--exclude', action='append', default=[], metavar='GLOB',
                    help='skip paths matching this pattern, e.g. "*/ui/*" (repeatable)')
    ap.add_argument('--no-mipmaps', action='store_true', help='do not add the one-third mipmap overhead')
    ap.add_argument('--json', action='store_true', help='print one JSON object instead of text')
    a = ap.parse_args()

    for f in a.folders:
        if not os.path.exists(f):
            ap.error('no such folder: ' + f)
    rows, unknown = scan(a.folders, a.exclude)
    mips = not a.no_mipmaps
    for r in rows:
        r['gpu'] = gpu_bytes(r, None, mips)
    rows.sort(key=lambda r: -r['gpu'])
    total = sum(r['gpu'] for r in rows)
    files = sum(r['file'] for r in rows)
    ladder = [(cap, sum(gpu_bytes(r, cap, mips) for r in rows)) for cap in LADDER]
    fits = next((cap for cap, t in ladder if mb(t) <= a.budget), None)

    groups = {}
    for r in rows:
        parts = r['path'].split('#')[0].split('/')
        key = '/'.join(parts[:2]) if len(parts) > 2 else (parts[0] if len(parts) > 1 else '.')
        g = groups.setdefault(key, [0, 0.0])
        g[0] += 1
        g[1] += r['gpu']
    sizes = {}
    for r in rows:
        key = '%dx%d' % (r['w'], r['h'])
        s = sizes.setdefault(key, [0, 0.0])
        s[0] += 1
        s[1] += r['gpu']

    over = mb(total) > a.budget
    if a.json:
        print(json.dumps(dict(
            textures=len(rows), gpu_mb=round(mb(total), 1), file_mb=round(mb(files), 1), budget_mb=a.budget,
            over_budget=over, largest_cap_that_fits=fits,
            ladder=[dict(cap=c, gpu_mb=round(mb(t), 1)) for c, t in ladder],
            by_folder=[dict(folder=k, textures=v[0], gpu_mb=round(mb(v[1]), 1)) for k, v in sorted(groups.items(), key=lambda kv: -kv[1][1])],
            worst=[dict(path=r['path'], w=r['w'], h=r['h'], gpu_mb=round(mb(r['gpu']), 1), file_mb=round(mb(r['file']), 2), kind=r['kind']) for r in rows[:a.top]],
            unknown=unknown), indent=1))
        return 1 if over else 0

    print('%d textures, %.0f MB on the graphics card once decoded (RGBA8%s), from %.0f MB of files'
          % (len(rows), mb(total), ' + mipmaps' if mips else '', mb(files)))
    print('budget %.0f MB: %s' % (a.budget, 'OVER by %.0f MB' % (mb(total) - a.budget) if over else 'within budget'))
    print()
    print('Worst offenders')
    for r in rows[:a.top]:
        note = '%6.1f MB file' % mb(r['file']) if r['file'] else '   in model  '
        print('  %6.1f MB  %5dx%-5d  %s  %s' % (mb(r['gpu']), r['w'], r['h'], note, r['path']))
    print()
    print('By folder')
    for k, v in sorted(groups.items(), key=lambda kv: -kv[1][1])[:12]:
        print('  %6.1f MB  %4d textures  %s' % (mb(v[1]), v[0], k))
    print()
    print('By pixel size')
    for k, v in sorted(sizes.items(), key=lambda kv: -kv[1][1])[:8]:
        print('  %6.1f MB  %4d x %s' % (mb(v[1]), v[0], k))
    print()
    print('If every image were capped at (longest side; .hdr and .ktx2 left as they are)')
    for cap, t in ladder:
        print('  %5d px  %6.0f MB  %s' % (cap, mb(t), 'fits' if mb(t) <= a.budget else 'over'))
    if fits:
        print('  -> largest uniform cap within budget: %d px' % fits)
    else:
        print('  -> no uniform cap down to %d px fits: remove textures or raise the budget' % LADDER[-1])
    if unknown:
        print()
        print('Not counted (%d): size unknown or unreadable' % len(unknown))
        for u in unknown[:10]:
            print('  ' + u)
        if len(unknown) > 10:
            print('  ... and %d more' % (len(unknown) - 10))
    print()
    print('This is a floor: run-time textures (canvas atlases, shadow maps, render targets) are not in the folder.')
    return 1 if over else 0


if __name__ == '__main__':
    sys.exit(main())
