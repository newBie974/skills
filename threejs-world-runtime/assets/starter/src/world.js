// world.js - load a world data folder (WORLD-FORMAT.md, format 1) and answer "how high is the ground here?".
// Frame: x = east, z = south, y = up, metres, origin at the centre of the playable area.
// meta.json says which optional files exist: nothing is probed.

export async function loadWorld(base) {
  const get = async (name) => {
    const r = await fetch(base + name);
    // A dev server answers a missing file with index.html and status 200: check the type, not only the status.
    if (!r.ok || (r.headers.get('content-type') || '').includes('text/html')) throw new Error(`World file not found: ${base}${name}`);
    return r;
  };
  const json = async (name) => (await get(name)).json();
  const grid16 = async (name, lo, hi) => {                    // 16-bit little-endian grid -> altitudes in metres
    const q = new Uint16Array(await (await get(name)).arrayBuffer()), a = new Float32Array(q.length), k = (hi - lo) / 65535;
    for (let i = 0; i < q.length; i++) a[i] = lo + q[i] * k;
    return a;
  };

  const meta = await json('meta.json');
  if (meta.format !== 1) throw new Error(`World format ${meta.format}: this loader reads format 1`);
  const { width, height, cell, gridW, gridH } = meta, X0 = -width / 2, Z0 = -height / 2;
  const [h, buildings, features, trees, ...rings] = await Promise.all([
    grid16('height.bin', meta.hmin, meta.hmax),
    json('buildings.json').then((j) => j.buildings),
    json('features.json'),
    meta.trees > 0 ? get('trees.bin').then((r) => r.arrayBuffer()).then((b) => new Float32Array(b)) : new Float32Array(0),
    ...meta.rings.map(async (r) => ({ ...r, data: await grid16(r.name + '.bin', r.hmin, r.hmax) })),
  ]);
  if (h.length !== gridW * gridH) throw new Error('height.bin does not match gridW x gridH');

  // Samples sit at cell centres; between them the altitude is bilinear (same formula as the format's reference).
  const bilinear = (a, n, m, i, j) => {
    i = Math.min(Math.max(i, 0), n - 1.001); j = Math.min(Math.max(j, 0), m - 1.001);
    const i0 = Math.floor(i), j0 = Math.floor(j), fx = i - i0, fz = j - j0, o = j0 * n + i0;
    return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fz) + (a[o + n] * (1 - fx) + a[o + n + 1] * fx) * fz;
  };
  const gridAt = (x, z) => bilinear(h, gridW, gridH, (x - X0) / cell - 0.5, (z - Z0) / cell - 0.5);
  const ringAt = (r, x, z) => { const s = r.size / r.n; return bilinear(r.data, r.n, r.n, (x + r.size / 2) / s - 0.5, (z + r.size / 2) / s - 0.5); };

  // Ground altitude anywhere. Outside the playable area the first ring that contains the point takes over,
  // blended over 12 m: the two come from different sources and do not meet exactly at the border.
  function heightAt(x, z) {
    const out = Math.max(X0 - x, x + X0, Z0 - z, z + Z0);    // metres outside the playable area, negative inside
    if (out <= 0 || !rings.length) return gridAt(x, z);
    const far = ringAt(rings.find((r) => Math.abs(x) < r.size / 2 && Math.abs(z) < r.size / 2) || rings[rings.length - 1], x, z);
    return out >= 12 ? far : gridAt(x, z) + (far - gridAt(x, z)) * (out / 12);
  }
  // Unit normal of the ground, written into `out` (anything with a set(x, y, z) method).
  function normalAt(x, z, out, e = cell) {
    const dx = heightAt(x + e, z) - heightAt(x - e, z), dz = heightAt(x, z + e) - heightAt(x, z - e), l = Math.hypot(dx, 2 * e, dz);
    return out.set(-dx / l, 2 * e / l, -dz / l);
  }
  const inPlay = (x, z, margin = 0) => x > X0 + margin && x < -X0 - margin && z > Z0 + margin && z < -Z0 - margin;

  return { meta, base, X0, Z0, buildings, ...features, trees, rings, heightAt, ringAt, normalAt, inPlay };
}
