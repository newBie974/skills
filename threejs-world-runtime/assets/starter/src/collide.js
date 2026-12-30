// collide.js - collisions without a physics engine: walls are vertical segments seen from above,
// the ground is world.heightAt. Enough for walking through a village, and cheap: a grid of 8 m cells
// means a query looks at a few segments, however large the world is.
const CELL = 8;
const key = (i, j) => (i + 4096) * 8192 + (j + 4096);

export class Colliders {
  constructor(world) { this.world = world; this.cells = new Map(); this.count = 0; }

  /** A wall from (ax, az) to (bx, bz), solid between the altitudes `bottom` and `top`. */
  addSegment(ax, az, bx, bz, bottom, top) {
    const s = { ax, az, bx, bz, bottom, top };
    for (let i = Math.floor((Math.min(ax, bx) - 1) / CELL); i <= Math.floor((Math.max(ax, bx) + 1) / CELL); i++)
      for (let j = Math.floor((Math.min(az, bz) - 1) / CELL); j <= Math.floor((Math.max(az, bz) + 1) / CELL); j++) {
        const k = key(i, j); let list = this.cells.get(k); if (!list) this.cells.set(k, list = []); list.push(s);
      }
    this.count++;
  }

  /** Push a disc of radius r at p = {x, z} out of the walls that a body standing at altitude y (and `tall` high) meets. */
  resolve(p, r, y, tall = 1.7) {
    for (let pass = 0; pass < 3; pass++) {                    // a corner takes two passes, three is a safe bound
      let hit = false;
      for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++)
        for (let j = Math.floor((p.z - r) / CELL); j <= Math.floor((p.z + r) / CELL); j++)
          for (const s of this.cells.get(key(i, j)) || []) {
            if (y >= s.top - 0.3 || y + tall <= s.bottom) continue;       // standing above it, or passing under it
            const dx = s.bx - s.ax, dz = s.bz - s.az;
            const t = Math.min(Math.max(((p.x - s.ax) * dx + (p.z - s.az) * dz) / (dx * dx + dz * dz || 1e-6), 0), 1);
            const qx = s.ax + dx * t, qz = s.az + dz * t;
            let ex = p.x - qx, ez = p.z - qz; const d = Math.hypot(ex, ez);
            if (d >= r) continue;
            if (d < 1e-5) { const l = Math.hypot(dx, dz) || 1; ex = -dz / l; ez = dx / l; } else { ex /= d; ez /= d; }
            p.x = qx + ex * r; p.z = qz + ez * r; hit = true;
          }
      if (!hit) break;
    }
  }

  /** How far a ray from (x0, y0, z0) to (x1, y1, z1) goes before a wall or the ground: 0..1. Keeps the camera out of houses and hills. */
  sight(x0, y0, z0, x1, y1, z1) {
    const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5));
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
      if (y < this.world.heightAt(x, z) + 0.2) return (k - 1) / n;
      for (const s of this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
        if (y > s.top || y < s.bottom) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az;
        const u = Math.min(Math.max(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-6), 0), 1);
        if (Math.hypot(x - s.ax - dx * u, z - s.az - dz * u) < 0.3) return (k - 1) / n;
      }
    }
    return 1;
  }
}
