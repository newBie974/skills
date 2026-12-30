// turntable.js — shows ONE model, alone, in fixed canonical views on neutral ground under neutral light.
//
//   index.html?model=/src/props/fountain.js        the module to show (default: the bundled example)
//     &view=sheet | front | side | back | top | three-quarter | rear | scale | play | compare | strip | AZ,EL
//     &silhouette                                  flat black on white: judge the outline before any detail
//     &ref=VIEW~URL                                (repeatable) a reference picture beside the model seen from VIEW
//     &play=6&fov=50&screen=1280x720               the game's camera: distance (m), vertical fov, viewport
//     &t=0.4  &times=0,0.2,0.4&stripView=side      freeze an animated model; the strip shows several instants
//     &tone=neutral|aces|agx|linear &exposure=1    match the game's tone mapping before judging colours
//     &low | &high                                 passed to build() as tier, and sets the pixel ratio
//     &auto                                        no animation clock, nothing waits for a person
//
// The model module:   export function build({ THREE, tier }) -> Object3D | { object, update(t) }   (may be async)
//                     export const meta = { name, height, features: [3 strings], guides: [0..1], playDistance, fov, views }
// Conventions: metres, y up, standing on y = 0, centred on x and z, front toward +z.
//
// Automation contract: window.__game = { ready, error, scene, camera, renderer, views, report,
//   setView(name) -> Promise, setSilhouette(on) -> Promise, setTime(t) -> Promise, view(px,py,pz, tx,ty,tz) }.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Q = new URLSearchParams(location.search);
const G = (window.__game = window.__game || {});
G.ready = false;
const V3 = THREE.Vector3, rad = (d) => d * Math.PI / 180;
const $tiles = document.getElementById('tiles'), $error = document.getElementById('error');
const [SW, SH] = (Q.get('screen') || '1280x720').split('x').map(Number);
const fmt = (m) => { const a = Math.abs(m); return a >= 1 ? `${+m.toFixed(2)} m` : a >= 0.01 ? `${+(m * 100).toFixed(1)} cm` : `${+(m * 1000).toFixed(1)} mm`; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const VIEWS = {
  front: { ortho: true, az: 0, el: 0, label: 'front' },
  side: { ortho: true, az: 90, el: 0, label: 'side (front is to the left)' },
  back: { ortho: true, az: 180, el: 0, label: 'back' },
  top: { ortho: true, az: 0, el: 90, label: 'top (front is at the bottom)' },
  'three-quarter': { az: 35, el: 18, label: 'three-quarter' },
  rear: { az: 145, el: 18, label: 'rear three-quarter' },
  scale: { az: 20, el: 8, figure: true, label: 'scale' },
  play: { play: true, az: 35, el: 15, label: 'as played' },
};
const SHEET = ['front', 'side', 'top', 'three-quarter', 'rear', 'scale', 'play', 'info'];

// ---------- renderer, light, ground ----------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Q.has('low') ? 1 : Math.min(window.devicePixelRatio || 1, Q.has('high') ? 3 : 2));
renderer.shadowMap.enabled = true;
renderer.autoClear = false;
const TONES = { neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, linear: THREE.LinearToneMapping, none: THREE.NoToneMapping };
renderer.toneMapping = TONES[Q.get('tone') || 'neutral'] ?? THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = +(Q.get('exposure') || 1);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;
const key = new THREE.DirectionalLight(0xffffff, 1.9), fill = new THREE.DirectionalLight(0xffffff, 0.35);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8d9096, 0.5), key, key.target, fill);   // a surface facing the key shows about its own colour
const BG = new THREE.Color(0xd9dbde), WHITE = new THREE.Color(0xffffff);

let model = null, update = null, meta = {}, box, size, centre, radius, groundY = 0, unit = 1;
let figure = null, figureLabel = '', boxAll, ground, grid, report = {}, tiles = [], mode = 'sheet';
let silhouette = Q.has('silhouette'), time = +(Q.get('t') || 0), frozen = Q.has('t') || Q.has('auto'), dirty = true, controls = null;
const swapped = new Map(), refs = Q.getAll('ref').map((r) => { const i = r.indexOf('~'); return { view: r.slice(0, i), url: r.slice(i + 1) }; });
const invalidate = () => { dirty = true; };
const nextFrame = () => new Promise((ok) => { invalidate(); requestAnimationFrame(() => requestAnimationFrame(ok)); });

function fail(e) {
  const text = String(e && e.stack ? e.stack : e);
  G.error = String(e && e.message ? e.message : e);
  $error.textContent = 'The turntable could not show the model.\n\n' + text; $error.hidden = false;
  console.error(e);
}

// ---------- the reference figure that gives the scale ----------
function scaleFigure(maxDim) {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x8f949a, roughness: 0.92 });
  const add = (geo, x, y, z, rz = 0, sz = 1) => { const p = new THREE.Mesh(geo, m); p.position.set(x, y, z); p.rotation.z = rz; p.scale.z = sz; p.castShadow = true; g.add(p); };
  if (maxDim >= 0.5) {                                              // a 1.75 m person
    add(new THREE.SphereGeometry(0.105, 24, 16), 0, 1.64, 0);
    add(new THREE.CapsuleGeometry(0.17, 0.42, 6, 20), 0, 1.2, 0, 0, 0.62);
    for (const s of [-1, 1]) { add(new THREE.CapsuleGeometry(0.075, 0.72, 4, 14), s * 0.09, 0.435, 0); add(new THREE.CapsuleGeometry(0.048, 0.56, 4, 12), s * 0.245, 1.14, 0); }
    figureLabel = 'a 1.75 m person';
  } else if (maxDim >= 0.04) {                                      // a 19 cm hand, fingers up
    add(new THREE.CapsuleGeometry(0.03, 0.045, 6, 16), 0, 0.052, 0, 0, 0.45);
    add(new THREE.BoxGeometry(0.082, 0.07, 0.024), 0, 0.062, 0);
    [[-0.031, 0.062], [-0.0105, 0.074], [0.0105, 0.068], [0.031, 0.05]].forEach(([x, len]) => add(new THREE.CapsuleGeometry(0.009, len, 4, 10), x, 0.097 + len / 2 + 0.006, 0));
    add(new THREE.CapsuleGeometry(0.0105, 0.05, 4, 10), 0.055, 0.07, 0, -0.6);
    figureLabel = 'a 19 cm hand';
  } else {                                                          // a 23 mm coin on its edge
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.002, 40), m); c.rotation.x = Math.PI / 2; c.position.y = 0.0115; c.castShadow = true; g.add(c);
    figureLabel = 'a 23 mm coin';
  }
  return g;
}

// ---------- what the model is made of, and what looks wrong before anyone has to look ----------
function measure() {
  let triangles = 0, drawCalls = 0;
  const materials = new Set(), textures = new Set(), varied = new Set();
  model.traverseVisible((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    triangles += n * (o.isInstancedMesh ? o.count : 1);
    for (const m of [].concat(o.material)) {
      drawCalls++; materials.add(m);
      if (o.isInstancedMesh && o.instanceColor) varied.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'aoMap', 'bumpMap']) if (m[k]) textures.add(m[k]);
    }
  });
  const flat = [...materials].filter((m) => !m.map && !m.vertexColors && !m.isShaderMaterial && !m.userData?.textured && !varied.has(m)).length;
  const fov = +(Q.get('fov') || meta.fov || 50), maxDim = Math.max(size.x, size.y, size.z);
  const playDistance = +(Q.get('play') || meta.playDistance || (maxDim < 2 ? 4 : +(maxDim * 2.5).toFixed(1)));
  const playPixels = Math.round(size.y / (2 * playDistance * Math.tan(rad(fov) / 2)) * SH);
  const warnings = [];
  if (Math.abs(box.min.y) > 0.02 * size.y) warnings.push(`not standing on y = 0: its lowest point is at y = ${fmt(box.min.y)}${groundY ? ' (the ground was moved there for these pictures)' : ''}`);
  if (Math.hypot(centre.x, centre.z) > 0.06 * Math.max(size.x, size.z)) warnings.push(`not centred: its middle is at x = ${fmt(centre.x)}, z = ${fmt(centre.z)}`);
  if (meta.height && Math.abs(size.y - meta.height) > 0.03 * meta.height) warnings.push(`height is ${fmt(size.y)}, the observation sheet says ${fmt(meta.height)}`);
  if (flat) warnings.push(`${flat} of ${materials.size} material(s) are one flat colour (no texture, no vertex colour)`);
  if (playPixels < 24) warnings.push(`only ${playPixels} px tall at play distance: enlarge it, bring the camera closer, or drop detail nobody will see`);
  if (!(meta.features || []).length) warnings.push('meta.features is empty: name the three features that carry recognition');
  if (!Q.has('play') && !meta.playDistance) warnings.push(`play distance assumed (${playDistance} m): set meta.playDistance from the game's camera`);
  report = {
    name: meta.name || (Q.get('model') || 'example').split('/').pop().replace(/\.[a-z]+$/, ''),
    size: { width: +size.x.toFixed(4), height: +size.y.toFixed(4), depth: +size.z.toFixed(4) },
    ratios: { heightOverWidth: +(size.y / size.x).toFixed(3), depthOverWidth: +(size.z / size.x).toFixed(3) },
    triangles: Math.round(triangles), drawCalls, materials: materials.size, textures: textures.size, flatMaterials: flat,
    play: { distance: playDistance, fov, screen: [SW, SH], pixelsTall: playPixels },
    grid: unit, scaleFigure: figureLabel, features: (meta.features || []).slice(0, 3), warnings,
  };
  G.report = report;
}

function setSilhouette(on) {
  silhouette = !!on;
  if (silhouette && !swapped.size) {
    const black = (m) => new THREE.MeshBasicMaterial({ color: 0x000000, side: m.side, map: m.alphaTest > 0 || m.transparent ? m.map : null, alphaMap: m.alphaMap, alphaTest: m.alphaTest > 0 ? m.alphaTest : m.transparent && (m.map || m.alphaMap) ? 0.5 : 0 });
    const grey = new THREE.MeshBasicMaterial({ color: 0xa9aeb4 });
    model.traverse((o) => { if (o.material) { swapped.set(o, o.material); o.material = Array.isArray(o.material) ? o.material.map(black) : black(o.material); } });
    figure.traverse((o) => { if (o.material) { swapped.set(o, o.material); o.material = grey; } });
  } else if (!silhouette) { for (const [o, m] of swapped) o.material = m; swapped.clear(); }
  ground.visible = grid.visible = !silhouette;
  layout();
  return nextFrame();
}

// ---------- views ----------
function viewOf(name) {
  if (VIEWS[name]) return VIEWS[name];
  if (meta.views?.[name]) return { free: meta.views[name], label: name };
  const m = /^(-?[\d.]+),(-?[\d.]+)$/.exec(name);
  if (m) return { az: +m[1], el: +m[2], label: `azimuth ${m[1]}°, elevation ${m[2]}°` };
  throw new Error(`Unknown view "${name}". Known: ${G.views.join(', ')}, or "azimuth,elevation" in degrees.`);
}

function aim(t) {
  const v = t.view, aspect = t.w / t.h;
  if (v.free) {
    const f = v.free, cam = t.cam = new THREE.PerspectiveCamera(v.fov || 35, aspect, radius * 0.02, radius * 60);
    cam.position.set(f[0], f[1], f[2]); t.target = new V3(f[3], f[4], f[5]); cam.lookAt(t.target);
    return;
  }
  const dir = new V3(Math.sin(rad(v.az)) * Math.cos(rad(v.el)), Math.sin(rad(v.el)), Math.cos(rad(v.az)) * Math.cos(rad(v.el)));
  if (v.ortho) {
    const cam = t.cam = new THREE.OrthographicCamera(), top = v.el > 80;
    let hw = (top ? size.x : Math.max(size.x, size.z)) / 2 * 1.2, hh = (top ? size.z : size.y) / 2 * 1.2;
    if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh; cam.near = radius * 0.05; cam.far = radius * 12;
    cam.up.set(0, top ? 0 : 1, top ? -1 : 0);
    cam.position.copy(centre).addScaledVector(dir, radius * 5); cam.lookAt(centre); cam.updateProjectionMatrix();
    t.halfHeight = hh; t.target = centre.clone();
    return;
  }
  const b = v.figure ? boxAll : box, c = b.getCenter(new V3()), r = b.getSize(new V3()).length() / 2;
  const cam = t.cam = new THREE.PerspectiveCamera();
  let d;
  if (v.play) {
    cam.fov = report.play.fov; cam.aspect = SW / SH; d = report.play.distance;
    cam.setViewOffset(SW, SH, (SW - t.w) / 2, (SH - t.h) / 2, t.w, t.h);          // one screen pixel = one game pixel
  } else {
    cam.fov = 30; cam.aspect = aspect; d = 0;
    const right = new V3().crossVectors(new V3(0, 1, 0), dir).normalize(), up = new V3().crossVectors(dir, right), ty = Math.tan(rad(cam.fov) / 2) / 1.16, p = new V3();
    for (let i = 0; i < 8; i++) {                                   // the closest distance from which every corner of the box is in frame
      p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c);
      d = Math.max(d, p.dot(dir) + Math.abs(p.dot(up)) / ty, p.dot(dir) + Math.abs(p.dot(right)) / (ty * aspect));
    }
  }
  cam.near = Math.max(d - r * 3, d * 0.02); cam.far = d + r * 40;
  cam.position.copy(c).addScaledVector(dir, d); cam.lookAt(c); cam.updateProjectionMatrix();
  t.target = c;
}

function caption(t) {
  const v = t.view, name = v.label || t.name;
  if (v.figure) return [name, `beside ${figureLabel} · grid ${fmt(unit)}`];
  if (v.play) return [name, `${report.play.distance} m, fov ${report.play.fov}° → ${report.play.pixelsTall} px tall`];
  if (t.time != null) return [name, `t = ${t.time} s`];
  return [name, v.ortho ? (v.el > 80 ? `${fmt(size.x)} × ${fmt(size.z)}` : `${fmt(v.az % 180 ? size.z : size.x)} × ${fmt(size.y)}`) : ''];
}

function infoTile(d) {
  d.classList.add('info');
  d.append(el('h1', '', report.name + (silhouette ? ' — silhouette' : '')));
  const row = (k, text) => { const p = el('p'); p.append(el('span', 'k', k + '  '), text); d.append(p); };
  row('size', `${fmt(size.x)} wide × ${fmt(size.y)} high × ${fmt(size.z)} deep`);
  row('ratios', `height / width ${report.ratios.heightOverWidth} · depth / width ${report.ratios.depthOverWidth}`);
  row('mesh', `${report.triangles.toLocaleString('en')} triangles · ${report.drawCalls} draw call(s) · ${report.materials} material(s) · ${report.textures} texture(s)`);
  report.warnings.forEach((w) => d.append(el('p', 'warn', w)));            // before the features: a short tile must not hide them
  if (report.features.length) { d.append(el('p', 'k', 'must be recognisable by')); const ol = el('ol'); report.features.forEach((f) => ol.append(el('li', '', f))); d.append(ol); }
}

function layout() {
  const W = window.innerWidth, H = window.innerHeight;
  renderer.setSize(W, H, false);
  let names, cols, rows;
  if (mode === 'sheet') {
    names = SHEET; [cols, rows] = Math.max(size.x, size.z) / size.y > 1.8 ? [2, 4] : [4, 2];
  } else if (mode === 'compare') {
    if (!refs.length) throw new Error('view=compare needs at least one &ref=VIEW~URL');
    names = refs.flatMap((r, i) => ['ref:' + i, r.view]); cols = refs.length > 3 ? 4 : 2; rows = Math.ceil(names.length / cols);
  } else if (mode === 'strip') {
    const times = (Q.get('times') || '0,0.25,0.5,0.75').split(',').map(Number);
    names = times.map(() => Q.get('stripView') || 'side'); cols = Math.min(times.length, 4); rows = Math.ceil(times.length / cols);
    names.times = times;
  } else { names = [mode]; cols = rows = 1; }
  $tiles.replaceChildren(); $tiles.className = mode === 'sheet' ? 'sheet' : '';
  tiles = names.map((name, i) => {
    const t = { name, x: Math.round((i % cols) * W / cols), y: Math.round(Math.floor(i / cols) * H / rows) };
    t.w = Math.round((i % cols + 1) * W / cols) - t.x; t.h = Math.round((Math.floor(i / cols) + 1) * H / rows) - t.y;
    const d = el('div', 'tile'); Object.assign(d.style, { left: t.x + 'px', top: t.y + 'px', width: t.w + 'px', height: t.h + 'px' });
    $tiles.append(d);
    if (name === 'info') { infoTile(d); return t; }
    if (name.startsWith('ref:')) {
      const img = el('img'); img.src = refs[+name.slice(4)].url; img.alt = 'reference';
      d.classList.add('ref'); d.append(img, el('span', 'cap', 'reference — looked at, never shipped')); return t;
    }
    t.view = viewOf(name); if (names.times) t.time = names.times[i];
    aim(t);
    const [a, b] = caption(t), cap = el('span', 'cap'); cap.append(el('b', '', a), b ? '  ' + b : ''); d.append(cap);
    if (t.view.ortho && t.view.el < 80) for (const f of meta.guides || []) {
      const y = box.min.y + f * size.y, line = el('div', 'guide'); line.style.top = ((1 - (y - (centre.y - t.halfHeight)) / (2 * t.halfHeight)) * t.h).toFixed(1) + 'px';
      line.append(el('i', '', String(f))); d.append(line);
    }
    if (mode === 'sheet') { d.classList.add('pick'); d.addEventListener('click', () => setView(name)); }
    return t;
  });
  controls?.dispose(); controls = null;
  const only = tiles.length === 1 && tiles[0].cam;
  if (only && !tiles[0].view.ortho && !tiles[0].view.play && !Q.has('auto')) {
    controls = new OrbitControls(only, canvas); controls.target.copy(tiles[0].target); controls.addEventListener('change', invalidate); controls.update();
  }
  invalidate();
}

function setView(name) {
  try { viewOf(name === 'sheet' || name === 'compare' || name === 'strip' ? 'front' : name); mode = name; layout(); }
  catch (e) { return Promise.reject(e); }
  return nextFrame();
}

function render() {
  dirty = false;
  renderer.setScissorTest(false); renderer.setClearColor(silhouette ? WHITE : BG, 1); renderer.clear();
  renderer.setScissorTest(true);
  for (const t of tiles) {
    if (!t.cam) continue;
    if (t.time != null && update) update(t.time);
    figure.visible = !!t.view.figure;
    renderer.setViewport(t.x, window.innerHeight - t.y - t.h, t.w, t.h); renderer.setScissor(t.x, window.innerHeight - t.y - t.h, t.w, t.h);
    renderer.render(scene, t.cam);
  }
}

// ---------- start ----------
async function start() {
  const url = Q.get('model') ? new URL(Q.get('model'), location.href).href : new URL('../example/pineapple.js', import.meta.url).href;
  const mod = await import(/* @vite-ignore */ url);
  const build = mod.build || mod.default;
  if (typeof build !== 'function') throw new Error(`${url} must export a function named "build" (or a default function) that returns a THREE.Object3D`);
  const out = await build({ THREE, tier: Q.has('low') ? 'low' : Q.has('high') ? 'high' : 'medium' });
  model = out?.isObject3D ? out : out?.object;
  if (!model?.isObject3D) throw new Error('build() must return a THREE.Object3D, or { object, update(t) }');
  update = !out.isObject3D && typeof out.update === 'function' ? (t) => out.update(t) : null;
  meta = mod.meta || out.meta || {};
  scene.add(model);
  if (update) update(time);

  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model, true);               // from the vertices: the loose box of a turned part overstates its size
  if (box.isEmpty()) throw new Error('build() returned an object with no geometry');
  size = box.getSize(new V3()); centre = box.getCenter(new V3()); radius = size.length() / 2;
  const maxDim = Math.max(size.x, size.y, size.z);
  groundY = Math.abs(box.min.y) > size.y ? box.min.y : 0;          // a model built in world coordinates keeps its ground
  unit = 10 ** Math.floor(Math.log10(maxDim / 2));

  ground = new THREE.Mesh(new THREE.CircleGeometry(radius * 40, 64), new THREE.MeshStandardMaterial({ color: 0xc6c8cb, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(centre.x, groundY, centre.z); ground.receiveShadow = true;
  const cells = Math.min(200, 2 * Math.ceil(radius * 8 / unit));
  grid = new THREE.GridHelper(cells * unit, cells, 0x8e9298, 0xaeb1b5);
  grid.position.set(Math.round(centre.x / unit) * unit, groundY + unit * 0.002, Math.round(centre.z / unit) * unit); grid.material.depthWrite = false;
  figure = scaleFigure(maxDim);
  const fb = new THREE.Box3().setFromObject(figure), fs = fb.getSize(new V3());
  figure.position.set(box.max.x + Math.max(size.x, fs.x) * 0.22 + fs.x / 2, groundY, centre.z);
  figure.updateMatrixWorld(true);
  boxAll = box.clone().union(new THREE.Box3().setFromObject(figure));
  scene.add(ground, grid, figure);

  const reach = boxAll.getSize(new V3()).length() / 2;
  key.position.copy(centre).add(new V3(0.5, 1.15, 0.8).normalize().multiplyScalar(reach * 5)); key.target.position.copy(centre);
  Object.assign(key.shadow.camera, { left: -reach * 2.2, right: reach * 2.2, top: reach * 2.2, bottom: -reach * 2.2, near: reach * 0.5, far: reach * 12 });
  key.shadow.camera.updateProjectionMatrix(); key.shadow.bias = -0.0004; key.shadow.normalBias = reach * 0.006;
  fill.position.copy(centre).add(new V3(-0.8, 0.5, -0.7).multiplyScalar(reach * 5));

  measure();
  G.scene = scene; G.renderer = renderer; G.model = model;
  G.views = [...Object.keys(VIEWS), ...Object.keys(meta.views || {}), 'sheet', ...(refs.length ? ['compare'] : []), ...(update ? ['strip'] : [])];
  Object.defineProperty(G, 'camera', { get: () => tiles.find((t) => t.cam)?.cam, configurable: true });
  G.setView = setView; G.setSilhouette = setSilhouette;
  G.setTime = (t) => { time = +t; frozen = true; if (update) update(time); return nextFrame(); };
  G.view = (px, py, pz, tx, ty, tz) => { meta.views = { ...meta.views, free: [px, py, pz, tx, ty, tz] }; return setView('free'); };

  mode = Q.get('view') || 'sheet';
  if (silhouette) setSilhouette(true); else layout();
  window.addEventListener('resize', layout);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setView('sheet'); if (e.key === 's') setSilhouette(!silhouette); });

  const t0 = performance.now(); let frames = 0;
  const loop = () => {
    requestAnimationFrame(loop);
    if (update && !frozen && mode !== 'strip') { time = (performance.now() - t0) / 1000; update(time); dirty = true; }
    if (!dirty) return;
    render();
    if (++frames === 2) G.ready = true;
    else if (frames < 2) dirty = true;
  };
  loop();
}

start().catch(fail);
