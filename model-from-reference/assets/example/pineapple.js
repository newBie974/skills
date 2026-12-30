// A pineapple, built in code from an observation sheet (see REFERENCE.md, "Worked example").
// It is here as a model of the method, not of fruit: one function describes the skin, and both the relief
// and the colour texture are computed from it, so they can never drift apart.
//
//   node scripts/turntable_shots.mjs            shoots this file
import * as THREE from 'three';
import { TAU, rng, at, paint, fuse, reshape, shareNormals, lathe, canvasTexture, scatter } from '../modelkit.js';

// What the turntable prints next to the views. Ratios and features come from the observation sheet.
export const meta = {
  name: 'pineapple',
  height: 0.30,                 // metres, crown included
  playDistance: 2.5,            // metres from the game camera when the player meets it
  guides: [0.52],               // the body stops at 52 % of the height; the crown is nearly as tall as the body
  features: [
    'two-part outline: a barrel body under a spiky crown about as tall as the body',
    'diamond lattice of eyes over the whole body, each with a dry pointed bract',
    'crown = rosette of stiff, pointed, channelled leaves: short and spread low, long and upright inside',
  ],
};

// ---- observation sheet, as numbers ----
const BODY = [[0, 0], [0.024, 0.001], [0.044, 0.008], [0.056, 0.028], [0.0615, 0.058], [0.0615, 0.09], [0.057, 0.118], [0.047, 0.14], [0.032, 0.153], [0.012, 0.156], [0, 0.156]];   // [radius, height]
const COLUMNS = 13, ROWS = 11;                 // eyes around, staggered rows up the body
const V0 = 0.085, V1 = 0.94;                   // the lattice covers this part of the profile; the caps stay smooth
const RELIEF = 0.0034;                         // how far an eye stands out, metres

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const rgb = (hex) => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const blend = (c, hex, t) => { const d = rgb(hex); c[0] = mix(c[0], d[0], t); c[1] = mix(c[1], d[1], t); c[2] = mix(c[2], d[2], t); };

/** The skin at (u around, v up the profile), both 0..1: relief (0..1) and colour. One source for geometry and texture. */
function skin(u, v, wantColour) {
  const a = u * COLUMNS, b = (v - V0) / (V1 - V0) * ROWS;
  let best = 9, da = 0, db = 0, ci = 0, cj = 0;
  for (let j = Math.floor(b) - 1; j <= Math.floor(b) + 2; j++) {
    if (j < 0 || j > ROWS) continue;
    const off = j & 1 ? 0.5 : 0, i = Math.round(a - off), x = a - off - i, y = b - j, d = Math.abs(x) + 0.5 * Math.abs(y);
    if (d < best) { best = d; da = x; db = y; ci = ((i % COLUMNS) + COLUMNS) % COLUMNS; cj = j; }
  }
  const e = Math.min(1, best / 0.5);                                   // 0 at the middle of an eye, 1 on the seam
  const caps = smooth(V0 - 0.03, V0 + 0.03, v) * (1 - smooth(V1 - 0.03, V1 + 0.03, v));
  const tt = (db + 0.3) / 0.85, bract = tt > 0 && tt < 1 && Math.abs(da) < 0.11 * (1 - tt) ? 1 - tt * 0.4 : 0;
  const h = caps * (1 - Math.pow(e, 2.6) + 0.55 * bract);
  if (!wantColour) return h;

  const c = rgb(0xcf8a2a);                                             // ripe gold at the base...
  blend(c, 0xc8962e, smooth(0, 0.5, v)); blend(c, 0x8a8e38, smooth(0.5, 1, v) * 0.8);      // ...greener toward the crown
  const k = 0.86 + 0.26 * hash(ci, cj);                                // no two eyes the same
  blend(c, 0x6c8636, smooth(-0.15, 0.7, db) * (1 - e) * (0.25 + 0.5 * v));                   // green crescent in the upper half of each eye
  blend(c, 0xe6c56c, (1 - e) * (1 - e) * 0.3);
  blend(c, 0x45421b, smooth(0.7, 1, e) * 0.9);                         // the seams are dark
  if (bract) { blend(c, 0xb99c66, 0.85); blend(c, 0x7a5a36, smooth(0.3, 1, tt) * 0.8); }
  blend(c, 0x7b6a34, 1 - caps);                                        // the two caps
  if (v < 0.03) blend(c, 0x5c4a2a, 1 - v / 0.03);                      // stem scar
  const speck = 0.95 + 0.1 * hash(Math.floor(u * 900), Math.floor(v * 450));
  return [c[0] * k * speck, c[1] * k * speck, c[2] * k * speck, h];
}

function body(detail) {
  const NU = Math.round(132 * detail), NV = Math.round(66 * detail);
  const curve = new THREE.CatmullRomCurve3(BODY.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
  const pts = curve.getSpacedPoints(NV);
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= NV; j++) {
    const v = j / NV, p = pts[j], t = curve.getTangentAt(v), nr = t.y, ny = -t.x;       // outward normal of the profile
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, ang = u * TAU, d = RELIEF * skin(u % 1, v, false) * Math.min(1, p.x / 0.02), r = Math.max(0, p.x) + nr * d;
      pos.push(Math.sin(ang) * r, p.y + ny * d, Math.cos(ang) * r); uv.push(u, v);
      if (i < NU && j < NV) { const k = j * (NU + 1) + i; idx.push(k, k + 1, k + NU + 2, k, k + NU + 2, k + NU + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  shareNormals(g);                                                     // the column where u wraps is doubled

  const map = canvasTexture(1024, 512, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = skin(x / w, 1 - (y + 0.5) / h, true), o = (y * w + x) * 4;
      img.data[o] = c[0] * 255; img.data[o + 1] = c[1] * 255; img.data[o + 2] = c[2] * 255; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { repeat: [1, 1] });
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: 0.62 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, curve };
}

/** The dry tip of each bract, as instances: they are what makes the outline prickly. */
function bracts(curve) {
  const R = rng(7), list = [], up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  for (let j = 1; j < ROWS; j++) for (let i = 0; i < COLUMNS; i++) {
    const u = (i + (j & 1 ? 0.5 : 0)) / COLUMNS, v = V0 + (j + 0.22) / ROWS * (V1 - V0), ang = u * TAU;
    const p = curve.getPointAt(v), t = curve.getTangentAt(v), s = Math.sin(ang), c = Math.cos(ang);
    const out = new THREE.Vector3(s * t.y, -t.x, c * t.y), along = new THREE.Vector3(s * t.x, t.y, c * t.x);
    const dir = out.clone().multiplyScalar(0.45).add(along).add(new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.5)).normalize();
    const len = 0.006 + 0.004 * R(), r = p.x + RELIEF * 1.1;
    const at0 = new THREE.Vector3(s * r, p.y, c * r).addScaledVector(dir, len * 0.4);
    list.push({ matrix: new THREE.Matrix4().compose(at0, q.setFromUnitVectors(up, dir).clone(), new THREE.Vector3(1, len / 0.01, 1)), color: new THREE.Color().setHSL(0.09 + 0.03 * R(), 0.4, 0.4 + 0.2 * R(), THREE.SRGBColorSpace) });
  }
  return scatter(new THREE.ConeGeometry(0.0026, 0.01, 4, 1, true), new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), list);
}

/** One leaf: a strip bent into a channel, widest at a third of its length, pointed, arching outward. */
function leaf(length, width, arch, tint) {
  const g = reshape(new THREE.PlaneGeometry(1, 1, 4, 9), (x, y) => {
    const t = y + 0.5, half = width / 2 * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * t)), 0.75) * (1 - smooth(0.82, 1, t) * 0.85);
    const bend = arch * t * t;
    return [x * 2 * half, length * t * (1 - 0.12 * bend * bend), length * 0.5 * bend * t - Math.abs(x * 2) * half * 0.55];      // edges fold toward the axis: a channel
  });
  const base = rgb(0xc2ceb2), mid = rgb(0x9ab592);
  return paint(g, (x, y) => {
    const t = y / length, c = [mix(base[0], mid[0], smooth(0, 0.3, t)), mix(base[1], mid[1], smooth(0, 0.3, t)), mix(base[2], mid[2], smooth(0, 0.3, t))];
    blend(c, 0x6f9468, smooth(0.45, 1, t) * 0.7); blend(c, 0x8a7446, smooth(0.93, 1, t) * 0.7);                 // darker toward the tip, which dries brown
    blend(c, 0xc3d0bb, (1 - Math.min(1, Math.abs(x) / (width * 0.5))) * 0.3);                                    // pale bloom along the middle
    return new THREE.Color().setRGB(Math.min(1, c[0] * tint), Math.min(1, c[1] * tint), Math.min(1, c[2] * tint), THREE.SRGBColorSpace);
  });
}

function crown(count) {
  const R = rng(3), parts = [];
  for (let k = 0; k < count; k++) {
    const f = k / (count - 1), azimuth = k * 2.39996 + (R() - 0.5) * 0.3;          // golden angle: no two leaves stacked
    const tilt = mix(0.95, 0.06, Math.pow(f, 0.7)) + (R() - 0.5) * 0.12;           // spread wide at the bottom, upright inside
    const length = mix(0.042, 0.121, smooth(0, 0.8, f)) * (0.9 + 0.2 * R()), width = mix(0.034, 0.027, f);
    const r = mix(0.024, 0.003, f), y = mix(0.146, 0.172, f);
    parts.push(leaf(length, width, mix(0.55, 0.15, f) * (0.7 + 0.6 * R()), 0.85 + 0.3 * R()).applyMatrix4(at(Math.sin(azimuth) * r, y, Math.cos(azimuth) * r, tilt, azimuth, (R() - 0.5) * 0.25)));
  }
  parts.push(paint(lathe([[0.03, 0.15], [0.02, 0.163], [0.008, 0.176], [0, 0.178]], { segments: 12 }), new THREE.Color(0x4f6b45)));
  return fuse(parts, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }));
}

export function build({ tier = 'medium' } = {}) {
  const detail = tier === 'low' ? 0.5 : 1, group = new THREE.Group(), b = body(detail);
  group.add(b.mesh, crown(tier === 'low' ? 30 : 52));
  if (tier !== 'low') group.add(bracts(b.curve));          // too small to see on a phone: the texture carries them
  return group;
}
