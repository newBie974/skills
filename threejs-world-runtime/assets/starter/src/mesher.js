// mesher.js - accumulate many small faces into ONE geometry with a colour per vertex.
// A village is thousands of walls and roofs: one mesh per house would be thousands of draw calls,
// one Mesher per material is a handful. Every face takes a `hint`, the direction it must look at:
// the winding is fixed here, so a face can never end up looking at the ground and vanish.
import * as THREE from 'three';

export class Mesher {
  constructor() { this.pos = []; this.nor = []; this.col = []; }

  /** Triangle a, b, c ([x, y, z] each), flat colour (THREE.Color), facing `hint` ([x, y, z], need not be unit).
   *  With `lay`, it is also lit as if it faced `hint` exactly (a unit vector then): for surfaces laid on the
   *  ground, whose many small facets would otherwise each catch the sun differently. */
  tri(a, b, c, color, hint, lay = false) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;                                     // degenerate: nothing to draw
    nx /= l; ny /= l; nz /= l;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz; }
    if (lay) [nx, ny, nz] = hint;
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); this.col.push(color.r, color.g, color.b); }
  }

  /** Quad a, b, c, d given in order around its outline. */
  quad(a, b, c, d, color, hint, lay) { this.tri(a, b, c, color, hint, lay); this.tri(a, c, d, color, hint, lay); }

  /** The finished geometry, or null when nothing was added. */
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    this.pos = this.nor = this.col = null;                    // the work lists weigh more than the geometry: let them go
    return g;
  }
}

/** Deterministic random numbers from a seed (a building id): the same house looks the same on every visit. */
export function rng(seed) {
  let a = (seed >>> 0) ^ 0x9e3779b9;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
