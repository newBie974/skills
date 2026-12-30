#!/usr/bin/env node
// Reference reader for the world data format (WORLD-FORMAT.md), written from that document alone.
// Node 22+, no dependency. Two uses:
//
//   node read_world.mjs world/          print a summary and cross-check the conventions
//   import { loadWorld } from './read_world.mjs'      reuse the loader (copy it into a browser
//                                                     build and swap the two read functions for fetch)
//
// The cross-check is what makes it worth running: every point of interest and every road vertex stores
// the ground altitude the builder computed. If this reader, which only knows the written format, finds
// the same altitude at the same place, then row order, byte order, axis directions and cell centring
// are the ones the document states. A loader that disagrees has one of them wrong.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadWorld(dir) {
  const json = async (name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
  const bin = async (name) => { const b = await readFile(path.join(dir, name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

  const meta = await json('meta.json');
  if (meta.format !== 1) throw new Error(`world format ${meta.format}: this reader knows format 1`);
  const { width, height, cell, gridW, gridH } = meta;
  const X0 = -width / 2, Z0 = -height / 2;

  // 16-bit grids are little-endian: Uint16Array is correct on every little-endian machine (all current ones)
  const decode = (buf, lo, hi) => { const q = new Uint16Array(buf), a = new Float32Array(q.length), k = (hi - lo) / 65535; for (let i = 0; i < q.length; i++) a[i] = lo + q[i] * k; return a; };
  const h = decode(await bin('height.bin'), meta.hmin, meta.hmax);
  if (h.length !== gridW * gridH) throw new Error('height.bin does not match gridW * gridH');

  const rings = [];
  for (const r of meta.rings) rings.push({ ...r, data: decode(await bin(r.name + '.bin'), r.hmin, r.hmax) });
  const { buildings } = await json('buildings.json');
  const features = await json('features.json');
  const trees = meta.trees > 0 ? new Float32Array(await bin('trees.bin')) : new Float32Array(0);

  const bilinear = (a, n, i, j, m) => {
    i = Math.min(Math.max(i, 0), n - 1.001); j = Math.min(Math.max(j, 0), m - 1.001);
    const i0 = Math.floor(i), j0 = Math.floor(j), fx = i - i0, fz = j - j0, o = j0 * n + i0;
    return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fz) + (a[o + n] * (1 - fx) + a[o + n + 1] * fx) * fz;
  };
  const gridAt = (x, z) => bilinear(h, gridW, (x - X0) / cell - 0.5, (z - Z0) / cell - 0.5, gridH);
  const ringAt = (r, x, z) => { const s = r.size / r.n; return bilinear(r.data, r.n, (x + r.size / 2) / s - 0.5, (z + r.size / 2) / s - 0.5, r.n); };
  const inPlay = (x, z, margin = 0) => x >= X0 + margin && x <= -X0 - margin && z >= Z0 + margin && z <= -Z0 - margin;

  // Ground altitude anywhere: the grid inside the playable area, the first ring that contains the point
  // outside, with a 12 m blend across the border (the two do not meet exactly, see WORLD-FORMAT.md section 9).
  function heightAt(x, z) {
    const out = Math.max(X0 - x, x + X0, Z0 - z, z + Z0);          // metres outside the playable area (negative inside)
    if (out <= 0 || !rings.length) return gridAt(x, z);
    const r = rings.find((q) => Math.abs(x) < q.size / 2 && Math.abs(z) < q.size / 2) || rings[rings.length - 1];
    const far = ringAt(r, x, z);
    if (out >= 12) return far;
    const t = out / 12;
    return gridAt(x, z) * (1 - t) + far * t;
  }

  return { meta, X0, Z0, height: h, rings, buildings, ...features, trees, heightAt, ringAt, inPlay, named: features.pois.filter((p) => p.name) };
}

async function main() {
  const dir = process.argv[2];
  if (!dir || dir === '--help' || dir === '-h') {
    console.log('usage: node read_world.mjs <world folder>\n\nLoads a world data folder as WORLD-FORMAT.md describes it, prints a summary, and checks that the\naltitudes stored with the roads and the points of interest are found again by an independent reader.\nExit code 1 when they are not.');
    process.exit(dir ? 0 : 1);
  }
  const w = await loadWorld(dir);
  const m = w.meta;
  console.log(`${m.name}\n  ${m.tier} tier, ${m.width} x ${m.height} m, grid ${m.gridW} x ${m.gridH} at ${m.cell} m, relief ${m.hmin.toFixed(1)}..${m.hmax.toFixed(1)} m`);
  console.log(`  ${w.buildings.length} buildings, ${w.ways.length} ways, ${w.walls.length} walls, ${w.water.length} waterways, ${w.areas.length} areas, ${w.pois.length} points of interest (${w.named.length} named), ${w.trees.length / 8} trees`);
  console.log(`  rings: ${w.rings.map((r) => `${r.name} ${r.size / 1000} km`).join(', ') || 'none'}; orthophoto: ${m.orthoPx ? `${m.width / m.tile} x ${m.height / m.tile} tiles of ${m.orthoPx} px` : 'none'}`);

  let worst = 0, n = 0, bad = 0;
  const see = (stored, x, z) => { const d = Math.abs(w.heightAt(x, z) - stored); worst = Math.max(worst, d); n++; if (d > 0.02) bad++; };
  for (const p of w.pois) see(p.y, p.x, p.z);
  for (const way of w.ways) way.p.forEach((q, k) => { if (w.inPlay(q[0], q[1])) see(way.y[k], q[0], q[1]); });
  let wrongTurn = 0, groundOff = 0;
  for (const b of w.buildings) {
    let area = 0, lo = Infinity, hi = -Infinity;
    b.p.forEach((q, k) => { const r = b.p[(k + 1) % b.p.length]; area += q[0] * r[1] - r[0] * q[1]; const y = w.heightAt(q[0], q[1]); lo = Math.min(lo, y); hi = Math.max(hi, y); });
    if (area <= 0) wrongTurn++;
    if (b.p.every((q) => w.inPlay(q[0], q[1])) && (Math.abs(lo - b.g) > 0.02 || Math.abs(hi - b.gmax) > 0.02)) groundOff++;
  }
  console.log(`  cross-check: ${n} stored altitudes re-read, worst difference ${(worst * 100).toFixed(1)} cm, ${bad} beyond 2 cm; ` +
    `${wrongTurn} footprint(s) with the wrong orientation; ${groundOff} building(s) whose g / gmax differ from the grid`);
  if (w.rings.length) {
    const r = w.rings[0];
    let sum = 0, k = 0;
    for (let x = w.X0 + 5; x < -w.X0; x += 10) for (const z of [w.Z0, -w.Z0]) { sum += Math.abs(w.ringAt(r, x, z) - w.heightAt(x, z)); k++; }
    console.log(`  border: the playable area and ring "${r.name}" differ by ${(sum / k).toFixed(2)} m on average along the north and south edges (blend it)`);
  }
  const ok = bad === 0 && wrongTurn === 0 && groundOff === 0;
  console.log(ok ? 'OK: the folder reads as the format says.' : 'MISMATCH: this folder and WORLD-FORMAT.md disagree.');
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error('read_world:', e.message); process.exit(1); });
