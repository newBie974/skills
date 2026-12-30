#!/usr/bin/env python3
"""Build the reduced copy of an asset folder that the low quality tier loads.

A phone that has to decode hundreds of 1024 px images at load time closes the
tab. Shrinking them in the browser does not help much: each image is still
decoded at full size first. So the reduced files are made ahead of time and the
low tier simply reads another folder. This script mirrors SRC into DST: images
larger than their cap are resized, images packed inside .glb models are
re-encoded in place, Radiance .hdr skies are shrunk, everything else is copied
unchanged. Paths and file names stay the same, so the game only switches its
base folder. Geometry is not touched.

    python3 make_low.py public/assets public/assets-low
    python3 make_low.py public/assets public/assets-low --max 512 \\
        --rule '*normal*=256' --rule '*rough*=256' --rule '*atlas*=1024' --rule 'models/*.glb=256'
    python3 make_low.py public/assets public/assets-low --budget 256 --dry-run   # largest cap that fits, nothing written
    python3 make_low.py public/assets public/assets-low --exclude 'data/*'       # masks and heightmaps stay as they are

Caps are the longest side in pixels. --rule GLOB=PX sets a cap for matching
paths (relative to SRC, forward slashes, case ignored); the first rule that
matches wins, --max covers the rest (512 when you give neither --max nor
--budget). With --budget the script lowers every cap together, in powers of two
from 4096, until the estimated texture memory fits, and prints what one step
larger would cost. --budget alone therefore answers "which uniform cap fits";
with --max or --rule it only ever lowers the caps you gave.

Only resize what is addressed in normalised coordinates. A texture can shrink
freely: UVs go from 0 to 1 whatever the size. An image that code reads by pixel
index (a mask, a heightmap, a lookup table) breaks when its size changes:
--exclude it and reduce it in code where the size is known. 16-bit and float
images are data, and are always copied unchanged.

The estimate printed at the end is width x height x 4 bytes x 4/3 (mipmaps) per
image: a floor for texture memory, not a promise that a phone will accept it.

Needs Python 3.8+ and Pillow; numpy only when the folder contains .hdr files.
Never deletes anything: files in DST that no longer exist in SRC are listed.
Hidden files are not copied. GIF, BMP, TGA, TIFF, AVIF, KTX2 and images inlined
in a .gltf are counted and copied, not resized; the report names them.
"""
import argparse
import fnmatch
import io
import json
import os
import shutil
import struct
import sys

try:
    from PIL import Image, features
except ImportError:  # pragma: no cover
    sys.exit('make_low.py needs Pillow: python3 -m pip install Pillow')

Image.MAX_IMAGE_PIXELS = None
LANCZOS = getattr(getattr(Image, 'Resampling', Image), 'LANCZOS')
RASTER = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tga', '.tif', '.tiff', '.avif'}
REWRITABLE = ('JPEG', 'PNG', 'WEBP')
LADDER = (4096, 2048, 1024, 512, 256, 128, 64)
MIP = 4.0 / 3.0
DATA_MODES = {'I', 'F', 'I;16', 'I;16B', 'I;16L', 'I;16N'}
KTX2_MAGIC = b'\xabKTX 20\xbb\r\n\x1a\n'


def gpu(w, h, bpp=4, mips=True):
    return w * h * bpp * (MIP if mips else 1.0)


def target(w, h, cap):
    """Size after capping the longest side, or None when the image already fits."""
    if max(w, h) <= cap:
        return None
    k = cap / float(max(w, h))
    return max(1, round(w * k)), max(1, round(h * k))


def encode(im, fmt, quality):
    """Encode a Pillow image as JPEG, PNG or WEBP bytes, keeping alpha when the format has it."""
    out = io.BytesIO()
    if fmt == 'JPEG':
        if im.mode not in ('RGB', 'L'):
            im = im.convert('RGB')
        im.save(out, 'JPEG', quality=quality, optimize=True)
    elif fmt == 'PNG':
        im.save(out, 'PNG', optimize=True)
    elif fmt == 'WEBP':
        im.save(out, 'WEBP', quality=quality, method=4)
    else:
        raise ValueError(fmt)
    return out.getvalue()


def shrink(im, size):
    """Resize with a good filter. Palette images go through RGB(A) first."""
    if im.mode == 'P':
        im = im.convert('RGBA' if 'transparency' in im.info else 'RGB')
    elif im.mode == 'LA':
        im = im.convert('RGBA')
    elif im.mode == 'CMYK':
        im = im.convert('RGB')
    return im.resize(size, LANCZOS)


# --- GLB models: images live in the binary chunk, one buffer view each -------------------------

def read_glb(data):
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


def write_glb(doc, blob):
    js = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    js += b' ' * (-len(js) % 4)
    blob = bytes(blob) + b'\0' * (-len(blob) % 4)
    total = 12 + 8 + len(js) + (8 + len(blob) if blob else 0)
    out = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js
    if blob:
        out += struct.pack('<II', len(blob), 0x004E4942) + blob
    return out


def glb_plan(doc, blob, cap):
    """List (image index, name, w, h, new size or None) for the images stored in buffer 0."""
    views, plan = doc.get('bufferViews', []), []
    for k, im in enumerate(doc.get('images', [])):
        if 'bufferView' not in im or im['bufferView'] >= len(views):
            continue
        bv = views[im['bufferView']]
        if bv.get('buffer', 0) != 0:
            continue
        raw = blob[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        if raw[:12] == KTX2_MAGIC:
            continue
        try:
            w, h = Image.open(io.BytesIO(raw)).size
        except Exception:
            continue
        plan.append((k, im.get('name') or 'image%d' % k, w, h, target(w, h, cap)))
    return plan


def glb_low(data, cap, quality, keep_webp):
    """Return (new bytes or None when nothing changes, before gpu bytes, after gpu bytes, images resized)."""
    doc, blob = read_glb(data)
    used = doc.get('extensionsUsed', [])
    plan = glb_plan(doc, blob, cap)
    before = sum(gpu(w, h) for _, _, w, h, _ in plan)
    after = sum(gpu(*(new or (w, h))) for _, _, w, h, new in plan)
    todo = {k: new for k, _, _, _, new in plan if new}
    if not todo:
        return None, before, after, 0
    if 'EXT_meshopt_compression' in used:
        # compressed buffer views carry their own offsets: rewriting the chunk would corrupt them
        raise ValueError('meshopt-compressed model: textures left as they are')
    views, images = doc.get('bufferViews', []), doc.get('images', [])
    by_view = {images[k]['bufferView']: k for k in todo}
    out, dropped_webp = bytearray(), False
    for v, bv in enumerate(views):
        if bv.get('buffer', 0) != 0:
            continue
        off = bv.get('byteOffset', 0)
        chunk = blob[off:off + bv['byteLength']]
        if v in by_view:
            k = by_view[v]
            im = Image.open(io.BytesIO(chunk))
            fmt = im.format
            small = shrink(im, todo[k])
            if fmt == 'WEBP' and not keep_webp:
                fmt = 'PNG' if small.mode in ('RGBA', 'LA') else 'JPEG'
                dropped_webp = True
            if fmt not in ('JPEG', 'PNG', 'WEBP'):
                fmt = 'PNG' if small.mode in ('RGBA', 'LA') else 'JPEG'
            chunk = encode(small, fmt, quality)
            images[k]['mimeType'] = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}[fmt]
        out += b'\0' * (-len(out) % 4)
        bv['byteOffset'] = len(out)
        bv['byteLength'] = len(chunk)
        out += chunk
    if dropped_webp:
        # no image is WebP any more: point the textures at their image directly and drop the extension
        still = any(im.get('mimeType') == 'image/webp' for im in images)
        if not still:
            for t in doc.get('textures', []):
                ext = t.get('extensions', {}).pop('EXT_texture_webp', None)
                if ext is not None:
                    t['source'] = ext['source']
                if 'extensions' in t and not t['extensions']:
                    del t['extensions']
            for key in ('extensionsUsed', 'extensionsRequired'):
                if key in doc:
                    doc[key] = [e for e in doc[key] if e != 'EXT_texture_webp']
                    if not doc[key]:
                        del doc[key]
    out += b'\0' * (-len(out) % 4)
    doc['buffers'][0]['byteLength'] = len(out)
    return write_glb(doc, out), before, after, len(todo)


# --- Radiance .hdr skies -----------------------------------------------------------------------

def read_hdr(data):
    """Decode a Radiance RGBE file (run-length encoded or flat) into (H, W, 4) uint8."""
    import numpy as np
    end = data.index(b'\n\n') + 2
    line_end = data.index(b'\n', end)
    parts = data[end:line_end].split()
    if parts[0] != b'-Y' or parts[2] != b'+X':
        raise ValueError('unsupported orientation ' + data[end:line_end].decode('ascii', 'replace'))
    H, W = int(parts[1]), int(parts[3])
    p = line_end + 1
    rle = 8 <= W <= 0x7fff and data[p] == 2 and data[p + 1] == 2 and not (data[p + 2] & 0x80)
    if not rle:
        return np.frombuffer(data, np.uint8, H * W * 4, p).reshape(H, W, 4).copy(), data[:end]
    px = np.zeros((H, W, 4), np.uint8)
    for y in range(H):
        if data[p] != 2 or data[p + 1] != 2 or ((data[p + 2] << 8) | data[p + 3]) != W:
            raise ValueError('bad scanline header at row %d' % y)
        p += 4
        for c in range(4):
            x = 0
            while x < W:
                n = data[p]
                p += 1
                if n > 128:
                    n -= 128
                    px[y, x:x + n, c] = data[p]
                    p += 1
                else:
                    px[y, x:x + n, c] = np.frombuffer(data, np.uint8, n, p)
                    p += n
                x += n
    return px, data[:end]


def write_hdr(px, header):
    """Encode (H, W, 4) uint8 RGBE as a Radiance file with literal runs (valid RLE, no run search)."""
    H, W = px.shape[:2]
    out = bytearray(header if header.endswith(b'\n\n') else b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n')
    out += ('-Y %d +X %d\n' % (H, W)).encode('ascii')
    if not 8 <= W <= 0x7fff:
        out += px.tobytes()
        return bytes(out)
    for y in range(H):
        out += bytes((2, 2, W >> 8, W & 255))
        for c in range(4):
            row = px[y, :, c].tobytes()
            for i in range(0, W, 128):
                part = row[i:i + 128]
                out.append(len(part))
                out += part
    return bytes(out)


def hdr_low(data, width):
    """Return (new bytes or None, (w, h) before, (w, h) after). Box filter in linear light."""
    import numpy as np
    px, header = read_hdr(data)
    H, W = px.shape[:2]
    f = W // width if width else 1
    if f < 2:
        return None, (W, H), (W, H)
    e = px[..., 3].astype(np.float32)
    lin = px[..., :3].astype(np.float32) * np.where(e > 0, np.exp2(e - 136.0), 0.0)[..., None]
    H1, W1 = H // f, W // f
    lin = lin[:H1 * f, :W1 * f].reshape(H1, f, W1, f, 3).mean(axis=(1, 3))
    m = np.maximum(lin.max(axis=2), 1e-32)
    ex = np.ceil(np.log2(m)).astype(np.int32)
    ex = np.where(m >= np.exp2(ex.astype(np.float32)), ex + 1, ex)          # mantissa must stay below 1
    rgb = np.clip(np.floor(lin / np.exp2((ex - 8).astype(np.float32))[..., None] + 0.5), 0, 255).astype(np.uint8)
    out = np.dstack([rgb, np.clip(ex + 128, 0, 255).astype(np.uint8)])
    out[m <= 1e-32] = 0
    return write_hdr(out, header), (W, H), (W1, H1)


# --- the walk ----------------------------------------------------------------------------------

def cap_for(rel, rules, default, ceiling):
    for pat, px in rules:
        if fnmatch.fnmatch(rel.lower(), pat.lower()):
            return min(px, ceiling)
    return min(default, ceiling)


def inventory(src, excludes):
    """List (relative path, full path, extension, excluded) for every file. Hidden files are left out."""
    items = []
    for d, dirs, files in os.walk(src):
        dirs.sort()
        for name in sorted(files):
            if name.startswith('.'):
                continue
            full = os.path.join(d, name)
            rel = os.path.relpath(full, src).replace(os.sep, '/')
            skip = any(fnmatch.fnmatch(rel.lower(), pat.lower()) for pat in excludes)
            items.append((rel, full, os.path.splitext(name)[1].lower(), skip))
    return items


def hdr_header_size(full):
    with open(full, 'rb') as f:
        head = f.read(4096)
    parts = head[head.index(b'\n\n') + 2:].split(b'\n', 1)[0].split()
    return int(parts[3]), int(parts[1])


def plan(item, rules, default, ceiling, hdr_width):
    """Decide what happens to one file, reading headers only.

    Returns dict(action, before, after, note): action is 'image', 'glb', 'hdr' or 'copy';
    before and after are estimated texture bytes; note explains a file left as it is.
    """
    rel, full, ext, skip = item
    cap = cap_for(rel, rules, default, ceiling)
    p = dict(action='copy', before=0.0, after=0.0, note=None, cap=cap)
    if ext in RASTER:
        with Image.open(full) as im:
            w, h = im.size
            fmt, mode = im.format, im.mode
        p['before'] = p['after'] = gpu(w, h)
        new = None if skip else target(w, h, cap)
        if new and mode in DATA_MODES:
            p['note'] = 'kept (16-bit or float data image)'
        elif new and fmt not in REWRITABLE:
            p['note'] = 'kept (%s is not rewritten)' % fmt
        elif new:
            p.update(action='image', after=gpu(*new), size=(w, h), new=new)
    elif ext == '.glb':
        with open(full, 'rb') as f:
            doc, blob = read_glb(f.read())
        images = glb_plan(doc, blob, 1 << 30 if skip else cap)
        p['before'] = p['after'] = sum(gpu(w, h) for _, _, w, h, _ in images)
        if any(new for _, _, _, _, new in images):
            if 'EXT_meshopt_compression' in doc.get('extensionsUsed', []):
                p['note'] = 'kept (meshopt-compressed model, textures left as they are)'
            else:
                p.update(action='glb', after=sum(gpu(*(new or (w, h))) for _, _, w, h, new in images))
    elif ext == '.gltf':
        with open(full, 'rb') as f:
            doc = json.loads(f.read())
        for im in doc.get('images', []):
            if str(im.get('uri', '')).startswith('data:'):
                import base64
                w, h = Image.open(io.BytesIO(base64.b64decode(im['uri'].split(',', 1)[1]))).size
                p['before'] += gpu(w, h)
                if not skip and target(w, h, cap):
                    p['note'] = 'kept (images inlined in a .gltf are not rewritten: export as .glb)'
        p['after'] = p['before']
    elif ext == '.hdr':
        w, h = hdr_header_size(full)
        p['before'] = p['after'] = gpu(w, h, 8, False)
        f = 1 if (skip or not hdr_width) else w // hdr_width
        if f >= 2:
            p.update(action='hdr', after=gpu(w // f, h // f, 8, False), size=(w, h), new=(w // f, h // f))
    elif ext == '.ktx2':
        with open(full, 'rb') as f:
            head = f.read(48)
        if head[:12] == KTX2_MAGIC:
            w, h = struct.unpack('<2I', head[20:28])
            levels = struct.unpack('<I', head[40:44])[0]
            p['before'] = p['after'] = gpu(w, max(h, 1), 1, levels > 1)
            if not skip and max(w, h) > cap:
                p['note'] = 'kept (compressed texture: re-encode it at a smaller size with its own tool)'
    elif ext in ('.exr', '.basis', '.dds', '.ktx'):
        p['note'] = 'kept (%s is not read here, and not counted)' % ext
    return p


def estimate(items, rules, default, ceiling, hdr_width):
    """Texture bytes after reduction with a given ceiling."""
    total = 0.0
    for item in items:
        try:
            total += plan(item, rules, default, ceiling, hdr_width)['after']
        except Exception:
            pass
    return total


def main():
    ap = argparse.ArgumentParser(
        description='Mirror an asset folder into a reduced copy for the low quality tier.',
        epilog='Resize textures, never images that code reads by pixel index: --exclude those. '
               'Exit code 1 when a file could not be read or reduced (it is then copied unchanged). '
               'See the docstring at the top of this file.')
    ap.add_argument('src', help='the full-quality asset folder')
    ap.add_argument('dst', help='the reduced folder to write (same relative paths)')
    ap.add_argument('--max', type=int, default=None, metavar='PX',
                    help='cap for the longest side of any image (default 512, or the largest that fits when --budget is given)')
    ap.add_argument('--rule', action='append', default=[], metavar='GLOB=PX',
                    help="cap for matching paths, first match wins, e.g. '*normal*=256' (repeatable)")
    ap.add_argument('--budget', type=float, metavar='MB',
                    help='lower all caps together until the estimated texture memory fits this many MB')
    ap.add_argument('--exclude', action='append', default=[], metavar='GLOB',
                    help='copy matching paths unchanged (masks, heightmaps, lookup tables; repeatable)')
    ap.add_argument('--hdr-width', type=int, default=1024, metavar='PX',
                    help='target width of .hdr skies (default 1024; 512 is enough when the sky only lights the scene; 0 = copy)')
    ap.add_argument('--quality', type=int, default=84, help='JPEG and WebP quality (default 84)')
    ap.add_argument('--glb-no-webp', action='store_true',
                    help='re-encode WebP images inside models as JPEG or PNG and drop EXT_texture_webp')
    ap.add_argument('--only-changed', action='store_true',
                    help='write only the files that were reduced; the game must then fall back to SRC for the rest')
    ap.add_argument('--dry-run', action='store_true', help='print the plan and the estimate, write nothing')
    ap.add_argument('--verbose', action='store_true', help='one line per reduced file')
    a = ap.parse_args()

    if a.max is not None and a.max < 1:
        ap.error('--max must be at least 1')
    if a.max is None:
        a.max = (1 << 30) if a.budget is not None else 512
    src, dst = os.path.abspath(a.src), os.path.abspath(a.dst)
    if not os.path.isdir(src):
        ap.error('no such folder: ' + a.src)
    if dst == src or dst.startswith(src + os.sep) or src.startswith(dst + os.sep):
        ap.error('SRC and DST must be two separate folders, neither inside the other')
    rules = []
    for r in a.rule:
        pat, sep, px = r.rpartition('=')
        if not sep or not px.isdigit() or int(px) < 1:
            ap.error('bad --rule %r, expected GLOB=PX' % r)
        rules.append((pat, int(px)))
    keep_webp = features.check('webp') and not a.glb_no_webp

    items = inventory(src, a.exclude)
    ceiling = 1 << 30
    if a.budget is not None:
        fits, above = None, None
        for step in LADDER:
            t = estimate(items, rules, a.max, step, a.hdr_width)
            if t / 1e6 <= a.budget:
                fits = step
                break
            above = (step, t)
        if fits is None:
            sys.exit('make_low.py: even %d px everywhere gives %.0f MB, above the %.0f MB budget. '
                     'Remove textures, exclude less, or raise the budget.' % (LADDER[-1], t / 1e6, a.budget))
        ceiling = fits
        if above:
            print('budget %.0f MB: longest side capped at %d px (estimate %.0f MB); %d px would give %.0f MB'
                  % (a.budget, ceiling, t / 1e6, above[0], above[1] / 1e6))
            if t / 1e6 < 0.7 * a.budget:
                print('  To spend the difference, give the textures seen up close their own --rule and run again.')
        else:
            ceiling = 1 << 30
            print('budget %.0f MB: already met by the caps given (estimate %.0f MB), nothing lowered' % (a.budget, t / 1e6))

    n = dict(image=0, glb=0, hdr=0, copied=0, left=0, failed=0)
    size_before = size_after = 0
    gpu_before = gpu_after = 0.0
    notes = []

    for item in items:
        rel, full, ext, skip = item
        size_before += os.path.getsize(full)
        data, line = None, None
        try:
            p = plan(item, rules, a.max, ceiling, a.hdr_width)
            if p['action'] == 'image':
                with Image.open(full) as im:
                    data = encode(shrink(im, p['new']), im.format, a.quality)
                line = '%dx%d -> %dx%d' % (p['size'] + p['new'])
            elif p['action'] == 'glb':
                with open(full, 'rb') as f:
                    data, _, _, count = glb_low(f.read(), p['cap'], a.quality, keep_webp)
                line = '%d embedded images reduced' % count
            elif p['action'] == 'hdr':
                with open(full, 'rb') as f:
                    data, _, now = hdr_low(f.read(), a.hdr_width)
                line = '%dx%d -> %dx%d' % (p['size'] + now)
            if p['note']:
                notes.append('%s: %s' % (p['note'], rel))
            gpu_before += p['before']
            gpu_after += p['after'] if data is not None or p['action'] == 'copy' else p['before']
            if data is not None:
                n[p['action']] += 1
        except Exception as e:
            n['failed'] += 1
            data = None
            notes.append('FAILED, copied unchanged (%s: %s): %s' % (type(e).__name__, str(e)[:80], rel))

        if data is None and a.only_changed:
            n['left'] += 1
            continue
        out = os.path.join(dst, rel.replace('/', os.sep))
        if data is None:
            n['copied'] += 1
            size_after += os.path.getsize(full)
            if not a.dry_run:
                os.makedirs(os.path.dirname(out), exist_ok=True)
                shutil.copyfile(full, out)
        else:
            size_after += len(data)
            if not a.dry_run:
                os.makedirs(os.path.dirname(out), exist_ok=True)
                with open(out, 'wb') as f:
                    f.write(data)
        if a.verbose and line:
            print('  %-58s %s' % (rel[-58:], line))

    stale = []
    if os.path.isdir(dst) and not a.dry_run:
        known = {rel for rel, _, _, _ in items}
        for d, dirs, files in os.walk(dst):
            for name in files:
                rel = os.path.relpath(os.path.join(d, name), dst).replace(os.sep, '/')
                if rel not in known and not name.startswith('.'):
                    stale.append(rel)

    print('%s%d images resized, %d models re-packed, %d skies shrunk, %d files copied unchanged%s'
          % ('DRY RUN: ' if a.dry_run else '', n['image'], n['glb'], n['hdr'], n['copied'],
             ', %d left to SRC' % n['left'] if a.only_changed else ''))
    print('files     %7.1f MB -> %7.1f MB' % (size_before / 1e6, size_after / 1e6)
          + ('   (only the reduced files)' if a.only_changed else ''))
    print('textures  %7.0f MB -> %7.0f MB on the graphics card (estimate: RGBA8 + mipmaps, a floor)'
          % (gpu_before / 1e6, gpu_after / 1e6))
    for line in notes[:20]:
        print('note: ' + line)
    if len(notes) > 20:
        print('note: ... and %d more' % (len(notes) - 20))
    if stale:
        print('note: %d files in DST are not in SRC any more (not deleted): %s%s'
              % (len(stale), ', '.join(stale[:5]), ' ...' if len(stale) > 5 else ''))
    return 1 if n['failed'] else 0


if __name__ == '__main__':
    sys.exit(main())
