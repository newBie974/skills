// scenery.js - what lies on the ground: roads and paths, water, walls, trees.
// Roads and water are ribbons draped over the relief; trees are two instanced meshes, whatever their number.
import * as THREE from 'three';
import { Mesher } from './mesher.js';
import { WATER } from './terrain.js';

const UP = [0, 1, 0];
const ROAD = [new THREE.Color('#5b5b5f'), new THREE.Color('#948f85'), new THREE.Color('#84725a')];      // cls 0 asphalt, 1 paving, 2 earth
const STONE = new THREE.Color('#8b8780'), HEDGE = new THREE.Color('#3f5a2c');
const WALL_HEIGHT = { wall: 1.2, retaining_wall: 1.5, city_wall: 4, fence: 1.1, hedge: 1.4 };            // when the data has no height

// Cut a polyline into pieces of at most `step` metres: a ribbon can only follow the ground where it has vertices.
function densify(p, step) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  return out;
}

// A ribbon up to `width` metres wide along a centre line, laid `lift` metres above the ground, with a vertex every
// 1.5 m along and about every metre across. The ground is never as flat as the map: a house terrace or a bank
// often starts inside the nominal width. So on each side the ribbon ends where the ground turns into a bank
// (a step of more than 20 cm in half a metre) instead of climbing it. `span(t)`, for bridges, gives the
// altitude along the line (t = 0..1) and switches all of this off.
function ribbon(mesher, world, line, width, color, lift, span) {
  const pts = densify(line, 1.5), across = Math.max(2, Math.ceil(width / 1.2)), half = width / 2;
  const reach = (x, z, nx, nz) => {                           // how far the surface goes on this side
    let t = 0.5, last = world.heightAt(x, z);
    for (; t < half; t += 0.5) { const g = world.heightAt(x + nx * t, z + nz * t); if (Math.abs(g - last) > 0.2) break; last = g; }
    return Math.min(t, half);
  };
  const frames = pts.map(([x, z], i) => {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
    return { x, z, nx, nz, left: span ? half : reach(x, z, -nx, -nz), right: span ? half : reach(x, z, nx, nz) };
  });
  const rows = frames.map((f, i) => {
    const p = frames[Math.max(i - 1, 0)], n = frames[Math.min(i + 1, frames.length - 1)];
    const left = Math.min(p.left, f.left, n.left), right = Math.min(p.right, f.right, n.right), row = [];      // no teeth along the edge
    for (let k = 0; k <= across; k++) {
      const t = -left + (left + right) * k / across, x = f.x + f.nx * t, z = f.z + f.nz * t;
      row.push([x, span ? span(i / (frames.length - 1)) : world.heightAt(x, z) + lift, z]);
    }
    return row;
  });
  for (let i = 1; i < rows.length; i++) for (let k = 0; k < across; k++) mesher.quad(rows[i - 1][k], rows[i - 1][k + 1], rows[i][k + 1], rows[i][k], color, UP, true);
}

export function buildScenery(world, scene, col) {
  const ground = new Mesher(), upright = new Mesher();

  for (const w of world.water) if (!w.tunnel) ribbon(ground, world, w.p, w.w, WATER, 0.04);
  for (const w of world.ways) {
    if (w.tunnel) continue;
    // A bridge's stored altitudes are still the ground below: span it in a straight line between its two ends.
    const span = w.bridge ? (t) => w.y[0] + (w.y.at(-1) - w.y[0]) * t + 0.3 : null;
    // Wide ways sit a little higher than narrow ones: at a junction the main road stays on top, without flicker.
    ribbon(ground, world, w.p, w.w, ROAD[w.cls] || ROAD[0], 0.05 + Math.min(w.w, 8) * 0.004, span);
  }
  for (const a of world.areas) {
    if (a.kind !== 'water' || !a.closed) continue;            // lakes and ponds: a flat sheet at the level of the lowest bank
    const level = Math.min(...a.p.map(([x, z]) => world.heightAt(x, z))) + 0.12;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(a.p.map(([x, z]) => new THREE.Vector2(x, z)), []))
      ground.tri([a.p[i][0], level, a.p[i][1]], [a.p[j][0], level, a.p[j][1]], [a.p[k][0], level, a.p[k][1]], WATER, UP, true);
  }

  // Walls, fences and hedges: a thin upright sheet that follows the ground, and a collider under it.
  for (const w of world.walls) {
    const h = w.h ?? WALL_HEIGHT[w.kind] ?? 1.2, pts = densify(w.p, 3), color = w.kind === 'hedge' ? HEDGE : STONE;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], ya = world.heightAt(ax, az), yb = world.heightAt(bx, bz);
      upright.quad([ax, ya - 0.3, az], [bx, yb - 0.3, bz], [bx, yb + h, bz], [ax, ya + h, az], color, [bz - az, 0, ax - bx]);
      col.addSegment(ax, az, bx, bz, Math.min(ya, yb) - 0.3, Math.max(ya, yb) + h);
    }
  }

  const add = (mesher, material, name) => {
    const geometry = mesher.geometry(); if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name; mesh.receiveShadow = true; mesh.castShadow = name === 'walls-low'; mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  };
  // polygonOffset: ribbons lie a few centimetres above the ground; at a distance that is less than the depth
  // buffer can tell apart, and the ground would flicker through without it.
  add(ground, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 'roads-water');
  add(upright, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), 'walls-low');

  // Trees: trees.bin holds 8 floats per tree (x, z, height, crown radius, r, g, b, random). One trunk mesh and
  // one crown mesh are drawn `count` times by the GPU: 10 000 trees cost two draw calls.
  const count = world.trees.length / 8;
  if (count) {
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.7, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#4a3b2c', roughness: 1 }), count);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const [x, z, h, r, cr, cg, cb, rand] = world.trees.subarray(i * 8, i * 8 + 8), y = world.heightAt(x, z), t = Math.min(0.12 + h * 0.012, 0.4);
      trunks.setMatrixAt(i, m.compose(p.set(x, y - 0.2, z), q.identity(), s.set(t, h * 0.55, t)));
      q.setFromAxisAngle(yAxis, rand * 6.283);
      crowns.setMatrixAt(i, m.compose(p.set(x, y + h * 0.62, z), q, s.set(r, h * 0.42, r)));
      crowns.setColorAt(i, c.setRGB(cr, cg, cb, THREE.SRGBColorSpace));
      col.addSegment(x - t, z, x + t, z, y - 1, y + h * 0.4); col.addSegment(x, z - t, x, z + t, y - 1, y + h * 0.4);      // a cross: the trunk stops a walker from any side
    }
    for (const mesh of [trunks, crowns]) { mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.computeBoundingSphere(); scene.add(mesh); }
    trunks.name = 'trunks'; crowns.name = 'crowns';
  }
}
