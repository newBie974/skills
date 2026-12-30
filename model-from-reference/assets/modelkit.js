// modelkit.js — helpers for building a recognisable object in three.js code, without modelling software.
// Drop it next to your model modules. Its only dependency is `three` (any recent version; run against 0.188).
//
//   import { lathe, extrude, loft, reshape, sculpt, paint, fuse, scatter, at, seat, canvasTexture, triplanar,
//            shareNormals, segmentsFor, rng } from './modelkit.js';
//
// Conventions shared with the turntable: metres, y up, the object stands on y = 0, centred on x and z,
// its front faces +z. A model module exports `build()` returning a THREE.Object3D, and optionally `meta`.
import * as THREE from 'three';

export const TAU = Math.PI * 2;

/** Deterministic random numbers in [0, 1). Same seed, same object on every load: captures stay comparable. */
export function rng(seed = 1) {
  let a = (seed >>> 0) ^ 0x9e3779b9;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * How many sides a round shape of this radius (metres) needs so that nobody sees a polygon.
 * A 6-sided fountain reads as a hexagon; a 48-sided pencil wastes triangles. Collision shapes can stay coarse.
 */
export function segmentsFor(radius, atLeast = 0) {
  return Math.max(atLeast, radius < 0.008 ? 3 : radius < 0.025 ? 8 : radius < 0.09 ? 12 : radius < 0.3 ? 16 : radius < 0.8 ? 24 : radius < 2 ? 32 : 48);
}

/** Position, rotation (radians, applied Y then X then Z) and scale as one matrix, for paint() and scatter(). */
export function at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}

/**
 * Solid of revolution from a profile: [[radius, height], ...] read from the bottom outside, up to the lip,
 * and back down the inside if the thing is hollow (pot, basin, bowl, sack).
 * Around the axis the surface is always smooth. Along the profile, two neighbouring intervals share their
 * normal only when they meet at less than `crease` degrees: a belly stays round, a rim or a moulding keeps
 * its edge. That is what makes a turned object read as turned instead of as a blob or as a stack of discs.
 *   segments  sides around the axis (default: segmentsFor(largest radius))
 *   faceted   true for a real polygon (an octagonal basin, a square pillar): each side gets its own flat
 *             normal. Radii then go to the corners: multiply a half-width measured across the flats by
 *             1 / Math.cos(Math.PI / segments). The first corner is on +x: turn the part by
 *             Math.PI / segments (at(0, 0, 0, 0, Math.PI / segments)) to put a flat side in front.
 *   ellipse   squash along z (0.8 = oval plan)
 *   tile      metres per texture repeat; 0 (default) maps the texture once around and once along the profile
 */
export function lathe(profile, { segments = 0, crease = 40, ellipse = 1, tile = 0, faceted = false } = {}) {
  const n = segments || segmentsFor(Math.max(...profile.map((p) => p[0]))), flat = faceted ? Math.cos(Math.PI / n) : 1;
  const iv = [];                                   // intervals with their 2D normal (radial, vertical)
  for (let j = 0; j < profile.length - 1; j++) {
    const [r0, y0] = profile[j], [r1, y1] = profile[j + 1], dr = r1 - r0, dy = y1 - y0, len = Math.hypot(dr, dy);
    if (len > 1e-9) iv.push({ r0, y0, r1, y1, len, nr: dy / len, ny: -dr / len });
  }
  const total = iv.reduce((s, q) => s + q.len, 0) || 1, cosCrease = Math.cos(crease * Math.PI / 180);
  const blendN = (a, b) => {                       // normal at the joint between a and b, seen from a
    if (!b || a.nr * b.nr + a.ny * b.ny < cosCrease) return [a.nr, a.ny];
    const nr = a.nr + b.nr, ny = a.ny + b.ny, l = Math.hypot(nr, ny) || 1; return [nr / l, ny / l];
  };
  const pos = [], nor = [], uv = [], idx = [];
  let run = 0;
  iv.forEach((q, j) => {
    const prev = iv[j - 1] && iv[j - 1].r1 === q.r0 && iv[j - 1].y1 === q.y0 ? iv[j - 1] : null;
    const next = iv[j + 1] && iv[j + 1].r0 === q.r1 && iv[j + 1].y0 === q.y1 ? iv[j + 1] : null;
    const n0 = blendN(q, prev), n1 = blendN(q, next);
    for (let i = 0; i < n; i++) {
      const k = pos.length / 3;
      for (const [r, y, nn, v, a] of [[q.r0, q.y0, n0, run, i], [q.r1, q.y1, n1, run + q.len, i], [q.r1, q.y1, n1, run + q.len, i + 1], [q.r0, q.y0, n0, run, i + 1]]) {
        const t = a / n * TAU, c = Math.cos(t), s = Math.sin(t);
        pos.push(c * r, y, s * r * ellipse);
        const tn = faceted ? (i + 0.5) / n * TAU : t, ny = nn[1] * flat;      // a facet leans by its mid-side radius
        const nx = nn[0] * Math.cos(tn), nz = nn[0] * Math.sin(tn) / ellipse, l = Math.hypot(nx, ny, nz) || 1;
        nor.push(nx / l, ny / l, nz / l);
        uv.push(tile ? t * Math.max(q.r0, q.r1) / tile : a / n, tile ? v / tile : v / total);
      }
      if (q.r1 > 1e-9) idx.push(k, k + 1, k + 2);  // skip the collapsed triangle at an apex
      if (q.r0 > 1e-9) idx.push(k, k + 2, k + 3);
    }
    run += q.len;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * A flat outline pushed up into a solid: the walls of a building from its footprint, a step, a plaque, a slab.
 * outline: [[x, z], ...] as seen from above, in either direction, without repeating the first point.
 * Corners stay sharp. Texture coordinates are in metres (along the wall, up the wall), so a tiling texture
 * keeps its real size whatever the wall: set the texture's `repeat` to 1 / (size of one tile in metres).
 */
export function extrude(outline, height, { base = 0, caps = true } = {}) {
  let o = outline.map(([x, z]) => new THREE.Vector2(x, z)), area = 0;
  o.forEach((a, i) => { const b = o[(i + 1) % o.length]; area += a.x * b.y - b.x * a.y; });
  if (area < 0) o = o.reverse();
  const pos = [], nor = [], uv = [], top = base + height;
  let run = 0;
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length], len = a.distanceTo(b) || 1e-9, nx = (b.y - a.y) / len, nz = -(b.x - a.x) / len;
    for (const [p, y, u] of [[a, base, run], [b, top, run + len], [b, base, run + len], [a, base, run], [a, top, run], [b, top, run + len]]) { pos.push(p.x, y, p.y); nor.push(nx, 0, nz); uv.push(u, y - base); }
    run += len;
  });
  if (caps) for (const t of THREE.ShapeUtils.triangulateShape(o, [])) {
    const [a, b, c] = t.map((k) => o[k]), ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
    for (const p of ccw ? [a, c, b] : [a, b, c]) { pos.push(p.x, top, p.y); nor.push(0, 1, 0); uv.push(p.x, p.y); }
    for (const p of ccw ? [a, b, c] : [a, c, b]) { pos.push(p.x, base, p.y); nor.push(0, -1, 0); uv.push(p.x, p.y); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/**
 * A skin stretched over a row of cross-sections: sections[i] is a list of [x, y, z] points, the same count
 * in each. A hull, a vehicle body, a curved roof, a ribbon of road: anything you can describe as "this
 * outline here, then that one a little further". Write the sections as numbers read off the references:
 * a body whose every part is cut from one shared side profile cannot drift out of proportion.
 *   closed  each section is a loop (a tube) rather than an open strip
 *   flip    turn the faces over if the result renders inside out
 */
export function loft(sections, { closed = false, flip = false } = {}) {
  const n = sections[0].length, m = closed ? n + 1 : n, pos = [], uv = [], idx = [];
  sections.forEach((s, i) => {
    if (s.length !== n) throw new Error(`loft(): section ${i} has ${s.length} points, the first has ${n}`);
    for (let j = 0; j < m; j++) { const p = s[j % n]; pos.push(p[0], p[1], p[2]); uv.push(j / (m - 1), i / (sections.length - 1)); }
  });
  for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + m;
    if (flip) idx.push(a, b + 1, b, a, a + 1, b + 1); else idx.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return closed ? shareNormals(g) : g;
}

/**
 * Moves every vertex of a geometry through fn(x, y, z, u, v) -> [x, y, z], then rebuilds smooth normals.
 * The way to get a petal, a leaf, a curled page or a draped cloth: start from a subdivided PlaneGeometry
 * and bend it. u, v are the texture coordinates (0..1) when the geometry has them.
 */
export function reshape(geometry, fn) {
  const P = geometry.attributes.position, U = geometry.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const p = fn(P.getX(i), P.getY(i), P.getZ(i), U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    P.setXYZ(i, p[0], p[1], p[2]);
  }
  P.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Makes vertices that sit at the same place share one normal. Texture seams and hand-built grids duplicate
 * vertices, and each copy gets its own normal: the light then draws a line along the seam.
 */
export function shareNormals(geometry, tolerance = 1e-5) {
  const P = geometry.attributes.position, N = geometry.attributes.normal, groups = new Map();
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.round(P.getX(i) / tolerance)},${Math.round(P.getY(i) / tolerance)},${Math.round(P.getZ(i) / tolerance)}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(i);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    let x = 0, y = 0, z = 0;
    for (const i of g) { x += N.getX(i); y += N.getY(i); z += N.getZ(i); }
    const l = Math.hypot(x, y, z) || 1;
    for (const i of g) N.setXYZ(i, x / l, y / l, z / l);
  }
  N.needsUpdate = true;
  return geometry;
}

/**
 * Gives a geometry a colour per vertex and moves it into place, ready for fuse().
 * color: a THREE.Color, or a function (x, y, z) -> {r, g, b} read in the geometry's own coordinates
 * (bands on a ball, a darker foot, a worn edge). Vertex colours cost nothing and break up flat surfaces.
 */
export function paint(geometry, color = new THREE.Color(1, 1, 1), matrix = null) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  if (!g.attributes.normal) g.computeVertexNormals();
  const P = g.attributes.position, c = new Float32Array(P.count * 3), pick = typeof color === 'function' ? color : null;
  for (let i = 0; i < P.count; i++) {
    const q = pick ? pick(P.getX(i), P.getY(i), P.getZ(i)) : color;
    c[i * 3] = q.r; c[i * 3 + 1] = q.g; c[i * 3 + 2] = q.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

/**
 * Merges painted parts into ONE mesh: one draw call per material, however many primitives the object has.
 * Use a material with `vertexColors: true`. Parts without texture coordinates get zeros.
 */
export function fuse(parts, material, { shadows = true } = {}) {
  const list = parts.map((p) => (p.index ? p.toNonIndexed() : p)).map((p) => { if (!p.attributes.normal) p.computeVertexNormals(); return p; });
  const count = list.reduce((s, p) => s + p.attributes.position.count, 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3).fill(1), uv = new Float32Array(count * 2);
  let o = 0;
  for (const p of list) {
    const n = p.attributes.position.count;
    pos.set(p.attributes.position.array.subarray(0, n * 3), o * 3);
    nor.set(p.attributes.normal.array.subarray(0, n * 3), o * 3);
    if (p.attributes.color) col.set(p.attributes.color.array.subarray(0, n * 3), o * 3);
    if (p.attributes.uv) uv.set(p.attributes.uv.array.subarray(0, n * 2), o * 2);
    o += n;
  }
  for (const p of new Set([...parts, ...list])) p.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingBox(); g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = shadows;
  return mesh;
}

/**
 * A texture drawn with the 2D canvas API: lattices, stained glass, fretwork, petals, weave, labels, dirt.
 * draw(ctx, width, height) paints it. Pass `repeat: [u, v]` for a tiling texture. Browser only.
 * Drawing your own texture is also what keeps reference photos out of the build.
 */
export function canvasTexture(width, height, draw, { repeat = null, srgb = true, anisotropy = 4 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;          // colour maps are sRGB; normal and roughness maps are not
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = anisotropy;
  return t;
}

/**
 * Many copies of one small geometry in a single draw call: grains, studs, petals, bolts, balusters.
 * placements: Matrix4 (see at()), or { matrix, color }. Instancing saves draw calls, not triangles:
 * 300 copies of a 100-triangle part are still 30 000 triangles on every frame, shadows included.
 */
export function scatter(geometry, material, placements, { shadows = true } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  placements.forEach((p, i) => {
    mesh.setMatrixAt(i, p.isMatrix4 ? p : p.matrix);
    if (!p.isMatrix4 && p.color) mesh.setColorAt(i, p.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingBox(); mesh.computeBoundingSphere();
  mesh.castShadow = mesh.receiveShadow = shadows;
  return mesh;
}

/** Puts an object on the ground (lowest point at y = 0) and centres it on x and z. Returns the object. */
export function seat(object) {
  object.position.set(0, 0, 0); object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object, true), c = box.getCenter(new THREE.Vector3());
  object.position.set(-c.x, -box.min.y, -c.z);
  return object;
}

/**
 * Organic shapes (a statue, an animal, a rock, a draped figure) without a sculpting tool: describe the
 * form as rounded volumes that melt into each other, carve hollows, and get one continuous mesh back.
 *
 *   const geometry = sculpt(({ V, blob, limb, ring, drum }) => {
 *     blob(V(0, 0.5, 0), 0.2, 0.25, 0.18);                 // ellipsoid: centre, three radii
 *     limb(V(0, 0.7, 0), V(0.3, 0.9, 0.1), 0.06, 0.04);    // tapered capsule from a to b
 *     ring(V(0, 0.4, 0), V(0, 1, 0), 0.2, 0.02);           // torus: centre, axis, radius, thickness
 *     drum(V(0, 0, 0), 0.3, 0.08);                         // rounded vertical cylinder: base centre, radius, height
 *     blob(V(0.05, 0.6, 0.17), 0.03, 0.02, 0.03, { cut: true });   // carve a hollow (eye socket, mouth)
 *   }, { cell: 0.012 });
 *
 *   cell   size of the sampling grid in metres. Detail smaller than about two cells disappears.
 *          Cost grows with 1 / cell^3: halve it only when the capture shows you need to.
 *   blend  how far neighbouring volumes melt together (metres); per volume with { k: ... }
 *   grain  amplitude of a fine surface irregularity (tool marks on stone), 0 for none
 * Returns an indexed geometry with normals and per-vertex colours holding the ambient occlusion of the
 * hollows (use `vertexColors: true`). It has no texture coordinates: see triplanar().
 * Technique: signed distance fields joined by a smooth minimum, meshed with surface nets.
 */
export function sculpt(describe, { cell = 0.016, blend = 0.03, grain = 0 } = {}) {
  const prims = [], V = (x, y, z) => new THREE.Vector3(x, y, z);
  const add = (p, o) => prims.push({ ...p, k: o.k ?? blend, cut: !!o.cut });
  describe({
    V,
    blob: (c, rx, ry = rx, rz = rx, o = {}) => add({
      lo: V(c.x - rx, c.y - ry, c.z - rz), hi: V(c.x + rx, c.y + ry, c.z + rz),
      d(x, y, z) { const ax = (x - c.x) / rx, ay = (y - c.y) / ry, az = (z - c.z) / rz, k0 = Math.hypot(ax, ay, az), k1 = Math.hypot(ax / rx, ay / ry, az / rz); return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1; },
    }, o),
    limb: (a, b, r, r2 = r, o = {}) => { const m = Math.max(r, r2); add({
      lo: V(Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.min(a.z, b.z) - m), hi: V(Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m, Math.max(a.z, b.z) + m),
      d(x, y, z) { const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, px = x - a.x, py = y - a.y, pz = z - a.z; let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (r + (r2 - r) * t); },
    }, o); },
    ring: (c, axis, R, r, o = {}) => { const n = axis.clone().normalize(), m = R + r; add({
      lo: V(c.x - m, c.y - m, c.z - m), hi: V(c.x + m, c.y + m, c.z + m),
      d(x, y, z) { const px = x - c.x, py = y - c.y, pz = z - c.z, h = px * n.x + py * n.y + pz * n.z, q = Math.hypot(px - n.x * h, py - n.y * h, pz - n.z * h); return Math.hypot(q - R, h) - r; },
    }, o); },
    drum: (c, R, h, o = {}) => add({
      lo: V(c.x - R, c.y, c.z - R), hi: V(c.x + R, c.y + h, c.z + R),
      d(x, y, z) { const q = Math.hypot(x - c.x, z - c.z) - R, e = Math.abs(y - c.y - h / 2) - h / 2, rr = Math.min(0.012, R / 3, h / 3); return Math.min(Math.max(q + rr, e + rr), 0) + Math.hypot(Math.max(q + rr, 0), Math.max(e + rr, 0)) - rr; },
    }, o),
  });
  const solids = prims.filter((p) => !p.cut);
  if (!solids.length) throw new Error('sculpt(): describe at least one volume that is not a cut');

  // sampling grid around the solid volumes
  const lo = V(Infinity, Infinity, Infinity), hi = V(-Infinity, -Infinity, -Infinity);
  for (const p of solids) { lo.min(p.lo); hi.max(p.hi); }
  const pad = cell * 3 + grain * 2; lo.addScalar(-pad); hi.addScalar(pad);
  const nx = Math.ceil((hi.x - lo.x) / cell) + 1, ny = Math.ceil((hi.y - lo.y) / cell) + 1, nz = Math.ceil((hi.z - lo.z) / cell) + 1;
  if (nx * ny * nz > 4e7) throw new Error(`sculpt(): a ${nx} x ${ny} x ${nz} grid is too large; raise "cell" (now ${cell} m)`);
  const F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, l) => i + nx * (j + ny * l);
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  for (const pass of [false, true]) for (const p of prims) {          // all solids first, then the cuts
    if (p.cut !== pass) continue;
    const m = p.k + cell * 2, clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
    const i0 = clamp(Math.floor((p.lo.x - m - lo.x) / cell), nx), i1 = clamp(Math.ceil((p.hi.x + m - lo.x) / cell), nx);
    const j0 = clamp(Math.floor((p.lo.y - m - lo.y) / cell), ny), j1 = clamp(Math.ceil((p.hi.y + m - lo.y) / cell), ny);
    const l0 = clamp(Math.floor((p.lo.z - m - lo.z) / cell), nz), l1 = clamp(Math.ceil((p.hi.z + m - lo.z) / cell), nz);
    for (let l = l0; l <= l1; l++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = p.d(lo.x + i * cell, lo.y + j * cell, lo.z + l * cell), q = id(i, j, l);
      F[q] = pass ? -smin(-F[q], d, p.k) : smin(F[q], d, p.k);
    }
  }
  if (grain > 0) for (let l = 0; l < nz; l++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = id(i, j, l); if (Math.abs(F[q]) > 0.05) continue;
    const x = lo.x + i * cell, y = lo.y + j * cell, z = lo.z + l * cell;
    F[q] += grain * (Math.sin(x * 23.1 + y * 11.3) * Math.sin(z * 19.7 - y * 7.9) + 0.6 * Math.sin(x * 57 - z * 31 + 1.3) * Math.sin(y * 49 + z * 43) + 0.35 * Math.sin(x * 131 + y * 97) * Math.sin(z * 113 - x * 71 + y * 59));
  }

  // surface nets: one vertex per grid cell crossed by the surface, quads between neighbouring cells
  const vid = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], f = new Float32Array(8);
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let l = 0; l < nz - 1; l++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { f[c] = F[id(i + C[c][0], j + C[c][1], l + C[c][2])]; if (f[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) { if ((f[a] < 0) === (f[b] < 0)) continue; const t = f[a] / (f[a] - f[b]); sx += C[a][0] + (C[b][0] - C[a][0]) * t; sy += C[a][1] + (C[b][1] - C[a][1]) * t; sz += C[a][2] + (C[b][2] - C[a][2]) * t; n++; }
    vid[id(i, j, l)] = pos.length / 3;
    pos.push(lo.x + (i + sx / n) * cell, lo.y + (j + sy / n) * cell, lo.z + (l + sz / n) * cell);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let l = 1; l < nz - 1; l++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = F[id(i, j, l)] < 0;
    if (inside !== (F[id(i + 1, j, l)] < 0)) quad(vid[id(i, j - 1, l - 1)], vid[id(i, j, l - 1)], vid[id(i, j, l)], vid[id(i, j - 1, l)], !inside);
    if (inside !== (F[id(i, j + 1, l)] < 0)) quad(vid[id(i - 1, j, l - 1)], vid[id(i - 1, j, l)], vid[id(i, j, l)], vid[id(i, j, l - 1)], !inside);
    if (inside !== (F[id(i, j, l + 1)] < 0)) quad(vid[id(i - 1, j - 1, l)], vid[id(i, j - 1, l)], vid[id(i, j, l)], vid[id(i - 1, j, l)], !inside);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  // ambient occlusion of the hollows, stored as vertex colour: probe the field a little above the surface
  const N = g.attributes.normal, col = new Float32Array(pos.length);
  const sample = (x, y, z) => {
    const gx = Math.min(nx - 1.001, Math.max(0, (x - lo.x) / cell)), gy = Math.min(ny - 1.001, Math.max(0, (y - lo.y) / cell)), gz = Math.min(nz - 1.001, Math.max(0, (z - lo.z) / cell));
    const i = gx | 0, j = gy | 0, l = gz | 0, u = gx - i, v = gy - j, w = gz - l, L = (a, b, t) => a + (b - a) * t;
    return L(L(L(F[id(i, j, l)], F[id(i + 1, j, l)], u), L(F[id(i, j + 1, l)], F[id(i + 1, j + 1, l)], u), v), L(L(F[id(i, j, l + 1)], F[id(i + 1, j, l + 1)], u), L(F[id(i, j + 1, l + 1)], F[id(i + 1, j + 1, l + 1)], u), v), w);
  };
  for (let i = 0; i < pos.length / 3; i++) {
    let open = 0;
    for (const d of [cell * 2, cell * 4.5]) open += Math.min(1, Math.max(0, sample(pos[i * 3] + N.getX(i) * d, pos[i * 3 + 1] + N.getY(i) * d, pos[i * 3 + 2] + N.getZ(i) * d) / d)) * 0.5;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0.38 + 0.62 * open;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/**
 * Makes a MeshStandardMaterial (or Physical) read its colour texture by projection along the three axes
 * of the object instead of through texture coordinates: nothing to unwrap, nothing stretches. Meant for
 * sculpt() results and for any shape whose UVs would be a chore. `scale` = texture repeats per metre.
 * The texture must tile (canvasTexture(..., { repeat: [1, 1] })). Returns the material.
 */
export function triplanar(material, texture, { scale = 2 } = {}) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTriMap = { value: texture }; shader.uniforms.uTriScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP; varying vec3 vTriN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriP = position; vTriN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP; varying vec3 vTriN; uniform sampler2D uTriMap; uniform float uTriScale;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 w = pow(abs(normalize(vTriN)), vec3(4.0)); w /= (w.x + w.y + w.z);
          diffuseColor.rgb *= texture2D(uTriMap, vTriP.zy * uTriScale).rgb * w.x + texture2D(uTriMap, vTriP.xz * uTriScale).rgb * w.y + texture2D(uTriMap, vTriP.xy * uTriScale).rgb * w.z; }`);
  };
  material.customProgramCacheKey = () => 'triplanar:' + texture.uuid + ':' + scale;
  material.userData.textured = true;                     // tells the turntable this is not a flat colour
  material.needsUpdate = true;
  return material;
}
