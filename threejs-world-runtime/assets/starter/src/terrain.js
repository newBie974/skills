// terrain.js - the ground: one mesh per tile of the playable area, then the far relief rings around it.
// With orthophoto tiles the ground wears the aerial picture; without, a colour from slope and altitude.
import * as THREE from 'three';

export const WATER = new THREE.Color('#3f6f86');
const GRASS = new THREE.Color('#5d7040'), ROCK = new THREE.Color('#7d776c'), tmp = new THREE.Color(), up = new THREE.Vector3();

// A plain ground colour for places without imagery: grass on the flat, rock on steep slopes, a little
// variation with altitude so that hills do not read as one flat carpet. Never white: white reads as snow.
function tint(world, x, z, y, out) {
  const flat = 1 - world.normalAt(x, z, up, 3).y;             // 0 on level ground
  // The sea, and a lake that goes on past the playable area: dead level ground at the level of known water.
  if (world.meta.seaClamped && y < 0.05) return out.copy(WATER);
  if (flat < 5e-5 && world.waterLevels.some((level) => Math.abs(y - level) < 1)) return out.copy(WATER);
  const span = Math.max(world.rings.at(-1)?.hmax ?? world.meta.hmax, world.meta.hmax) - world.meta.hmin;
  return out.copy(GRASS).multiplyScalar(0.8 + 0.4 * (Math.sin(x * 0.011) * Math.sin(z * 0.013) * 0.5 + 0.5))
    .lerp(ROCK, Math.max(THREE.MathUtils.smoothstep(flat, 0.18, 0.4), 0.5 * THREE.MathUtils.smoothstep((y - world.meta.hmin) / span, 0.55, 0.95)));
}

const pending = [];                                           // one promise per image on its way
function texture(url, renderer) {
  let done; pending.push(new Promise((ok) => { done = ok; }));
  const t = new THREE.TextureLoader().load(url, done, undefined, done);   // a missing image must not block the start
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;                                            // rasters have row 0 at the north edge: v = 0 is north
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());   // the ground is seen at grazing angles
  return t;
}

// One square of ground from (x0, z0), `size` metres wide, a vertex every `step` metres. The outer row is a
// skirt hanging 4 m down: it hides the hairline gaps between neighbours and the step down to the first ring.
function chunk(world, x0, z0, size, step, colored) {
  const n = Math.round(size / step), m = n + 3;
  const pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3), uv = new Float32Array(m * m * 2);
  const col = colored ? new Float32Array(m * m * 3) : null;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const ci = Math.min(Math.max(i - 1, 0), n), cj = Math.min(Math.max(j - 1, 0), n), skirt = i === 0 || j === 0 || i === m - 1 || j === m - 1;
    const x = x0 + ci * step, z = z0 + cj * step, y = world.heightAt(x, z), o = (j * m + i) * 3;
    pos[o] = x; pos[o + 1] = y - (skirt ? 4 : 0); pos[o + 2] = z;
    world.normalAt(x, z, up); nor[o] = up.x; nor[o + 1] = up.y; nor[o + 2] = up.z;      // from the data, not from the mesh: no seam between chunks
    uv[(j * m + i) * 2] = ci / n; uv[(j * m + i) * 2 + 1] = cj / n;
    if (col) { tint(world, x, z, y, tmp); col[o] = tmp.r; col[o + 1] = tmp.g; col[o + 2] = tmp.b; }
  }
  const idx = new Uint32Array((m - 1) * (m - 1) * 6);
  let k = 0;
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
    const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
    // Cut each cell along the diagonal whose ends are closest in altitude: a bank that runs askew
    // (the foot of a wall, the edge of a road) comes out as a clean slope instead of a row of teeth.
    if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) { idx[k++] = a; idx[k++] = c; idx[k++] = d; idx[k++] = a; idx[k++] = d; idx[k++] = b; }
    else { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export function buildTerrain(world, scene, renderer, low) {
  const { meta, X0, Z0 } = world, group = new THREE.Group();
  group.name = 'terrain';
  world.waterLevels = world.areas.filter((a) => a.kind === 'water' && a.closed).map((a) => Math.min(...a.p.map(([x, z]) => world.heightAt(x, z))));
  // Vertex spacing: the data's own cell when the world is small, coarser when that would pass about 700 000
  // triangles (300 000 on the low tier). A large world wants levels of detail instead: see REFERENCE.md.
  const step = meta.cell * Math.max(1, Math.ceil(Math.sqrt(meta.width * meta.height * 2 / (low ? 3e5 : 7e5)) / meta.cell));
  const ortho = meta.orthoPx ? (low && meta.orthoLowPx ? 'ortho_low/' : 'ortho/') : null;
  const plain = ortho ? null : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  for (let tz = 0; tz < meta.height / meta.tile; tz++) for (let tx = 0; tx < meta.width / meta.tile; tx++) {
    const material = plain || new THREE.MeshStandardMaterial({ map: texture(`${world.base}${ortho}${tx}_${tz}.jpg`, renderer), roughness: 1 });
    const mesh = new THREE.Mesh(chunk(world, X0 + tx * meta.tile, Z0 + tz * meta.tile, meta.tile, step, !ortho), material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;                            // it never moves: skip the per-frame matrix work
    group.add(mesh);
  }

  // Far relief. Each ring covers its whole square, centre included: draw it only outside the previous extent,
  // and sink the part that lies under it so the two surfaces never fight for the same pixels.
  let holeX = meta.width / 2, holeZ = meta.height / 2;
  for (const ring of world.rings) {
    const n = Math.min(ring.n, low ? 120 : 240), s = ring.size / n, half = ring.size / 2;
    const pos = new Float32Array((n + 1) * (n + 1) * 3), uv = new Float32Array((n + 1) * (n + 1) * 2), col = new Float32Array((n + 1) * (n + 1) * 3);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = -half + i * s, z = -half + j * s, o = (j * (n + 1) + i) * 3, under = Math.abs(x) < holeX && Math.abs(z) < holeZ;
      const y = world.heightAt(x, z);
      pos[o] = x; pos[o + 1] = y - (under ? Math.max(3, s * 0.5) : 0); pos[o + 2] = z;
      uv[(j * (n + 1) + i) * 2] = i / n; uv[(j * (n + 1) + i) * 2 + 1] = j / n;
      tint(world, x, z, y, tmp); col[o] = tmp.r; col[o + 1] = tmp.g; col[o + 2] = tmp.b;
    }
    const idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + i * s, z = -half + j * s;
      if (Math.max(Math.abs(x), Math.abs(x + s)) < holeX - s && Math.max(Math.abs(z), Math.abs(z + s)) < holeZ - s) continue;   // well inside the hole
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const image = low && ring.orthoLow ? `${ring.name}_low.jpg` : ring.ortho ? `${ring.name}.jpg` : null;
    const mesh = new THREE.Mesh(g, image
      ? new THREE.MeshStandardMaterial({ map: texture(world.base + image, renderer), roughness: 1 })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    mesh.name = 'ring:' + ring.name; mesh.matrixAutoUpdate = false;
    group.add(mesh);
    holeX = holeZ = half;
  }
  scene.add(group);
  return { group, loaded: Promise.all(pending) };             // `loaded` settles when every image is in
}
