// buildings.js - every footprint becomes walls and a roof, all in two meshes, plus a ring of colliders.
// Deliberately plain: no windows, no doors, one roof per footprint. REFERENCE.md says what to add, in which order.
import * as THREE from 'three';
import { Mesher, rng } from './mesher.js';

const WALLS = ['#e9e4d8', '#e2d6bf', '#d9cdb8', '#efe9df', '#d6c3a5', '#cfd6d2', '#e6cfb4'];
const UP = [0, 1, 0];
const validHex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

export function buildBuildings(world, scene, col) {
  const walls = new Mesher(), roofs = new Mesher(), color = new THREE.Color(), roofColor = new THREE.Color();
  for (const b of world.buildings) {
    const P = b.p, n = P.length, R = rng(b.id);
    // Heights are above the ground under the building, (g + gmax) / 2. Walls start below g so that they
    // reach the soil on the downhill side of a slope.
    const bottom = b.g - 0.6, top = (b.g + b.gmax) / 2 + b.eave;
    color.set(validHex(b.tags?.['building:colour']) ? b.tags['building:colour'] : WALLS[(R() * WALLS.length) | 0]).multiplyScalar(0.92 + R() * 0.12);
    roofColor.set(b.roof);

    for (let i = 0; i < n; i++) {
      const A = P[i], B = P[(i + 1) % n];
      // The ring has a positive signed area in (x, z): the outside of edge A -> B is (dz, -dx).
      walls.quad([A[0], bottom, A[1]], [B[0], bottom, B[1]], [B[0], top, B[1]], [A[0], top, A[1]], color, [B[1] - A[1], 0, A[0] - B[0]]);
      col.addSegment(A[0], A[1], B[0], B[1], bottom, top);
    }

    if (b.shape === 'flat') {                                 // the true outline, triangulated
      const tris = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), []);
      for (const [i, j, k] of tris) roofs.tri([P[i][0], top, P[i][1]], [P[j][0], top, P[j][1]], [P[k][0], top, P[k][1]], roofColor, UP);
      continue;
    }

    // Pitched roof over the footprint's bounding rectangle, in the frame of the ridge: u along b.axis, v across.
    let [ux, uz] = b.axis, shape = b.shape, cx = 0, cz = 0;
    for (const [x, z] of P) { cx += x / n; cz += z / n; }
    const extent = () => {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [x, z] of P) {
        const u = (x - cx) * ux + (z - cz) * uz, v = -(x - cx) * uz + (z - cz) * ux;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      return [(u1 - u0) / 2, (v1 - v0) / 2, (u0 + u1) / 2, (v0 + v1) / 2];
    };
    let [hu, hv, mu, mv] = extent();
    if (shape === 'gable' && hv > 5.5) shape = 'hip';         // one gable over a wide footprint is a giant triangle
    if (shape === 'hip' && hv > hu) { [ux, uz] = [-uz, ux]; [hu, hv, mu, mv] = extent(); }      // four slopes: the ridge follows the long side
    const W = (u, v, y) => [cx + (mu + u) * ux - (mv + v) * uz, y, cz + (mu + u) * uz + (mv + v) * ux];
    // A measured ridge is sometimes a tree above the roof, a default one is a fixed number: keep the pitch believable.
    const shed = shape === 'shed';
    const rise = Math.min(Math.max(b.ridge - b.eave, 0.25 * hv), shed ? Math.min(0.7 * hv, 2.4) : Math.min(0.95 * hv, 5));
    // The slopes pass exactly through the top of the walls and run 35 cm past them, lower: an eave, and no slit under it.
    const o = 0.35, a = hu + o, c = hv + o, ridge = top + rise;

    if (shed) {                                               // one slope, rising from the -v wall to the +v wall
      const drop = rise * o / (2 * hv);
      roofs.quad(W(-a, -c, top - drop), W(a, -c, top - drop), W(a, c, ridge + drop), W(-a, c, ridge + drop), roofColor, UP);
      walls.quad(W(-hu, hv, top), W(hu, hv, top), W(hu, hv, ridge), W(-hu, hv, ridge), color, [-uz, 0, ux]);
      for (const s of [-1, 1]) walls.tri(W(s * hu, -hv, top), W(s * hu, hv, top), W(s * hu, hv, ridge), color, [s * ux, 0, s * uz]);
      continue;
    }
    // Gable: the ridge runs the whole length. Hip: it stops short of each end by the half width, so that four
    // slopes of the same pitch meet; on a square footprint it shrinks to a point and the roof is a pyramid.
    const eave = top - rise * o / hv, k = shape === 'hip' ? hu - hv : a;
    for (const s of [-1, 1]) roofs.quad(W(-a, s * c, eave), W(a, s * c, eave), W(k, 0, ridge), W(-k, 0, ridge), roofColor, [-uz * s, 0.6, ux * s]);
    for (const s of [-1, 1]) {
      if (shape === 'hip') roofs.tri(W(s * a, -c, eave), W(s * a, c, eave), W(s * k, 0, ridge), roofColor, [s * ux, 0.6, s * uz]);
      else walls.tri(W(s * hu, -hv, top), W(s * hu, hv, top), W(s * hu, 0, ridge), color, [s * ux, 0, s * uz]);      // the gable end
    }
  }

  const meshes = {};
  for (const [name, mesher, material] of [
    ['walls', walls, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })],
    // Roofs are drawn from both sides: the overhang is seen from below, and a walker looks up at it all day.
    ['roofs', roofs, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })],
  ]) {
    const geometry = mesher.geometry();
    if (!geometry) continue;                                  // a world with no building at all
    const mesh = meshes[name] = new THREE.Mesh(geometry, material);
    mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return meshes;
}
