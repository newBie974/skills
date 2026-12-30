// main.js - boot: read the URL, load the world, build it step by step behind the start screen, then loop.
import * as THREE from 'three';
import { automationParams, installAutomation } from './automation.js';
import { loadWorld } from './world.js';
import { Colliders } from './collide.js';
import { buildTerrain } from './terrain.js';
import { buildBuildings } from './buildings.js';
import { buildScenery } from './scenery.js';
import { createPlayer, defaultSpawn } from './player.js';

const params = automationParams();
const $ = (id) => document.getElementById(id);
// Two quality tiers. Low is for phones: fewer pixels, no shadows, coarser ground, reduced images.
const low = params.tier === 'low' || (params.tier !== 'high' && matchMedia('(pointer: coarse)').matches);
const SKY = new THREE.Color('#a9c4dc');
const SHADOW = 50;                                            // shadows are drawn this far around the player, in metres

async function boot() {
  const canvas = $('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.25 : 1.5));       // a 3x phone screen would draw four times the pixels for nothing
  renderer.toneMapping = THREE.AgXToneMapping;                                // bright roofs roll off instead of burning white
  renderer.shadowMap.enabled = !low;

  // Tell the player what is happening, and give the browser a frame to paint it (and to free memory) between steps.
  const step = (label) => { $('status').textContent = label + '…'; return new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0))); };

  await step('Loading the world');
  const base = new URL(params.world || 'world/', document.baseURI).href.replace(/\/?$/, '/');
  const world = await loadWorld(base);
  // How far one can see. At least 2.5 km: a world with no far ring would otherwise drown in haze when seen from above.
  const { meta } = world, reach = Math.max(2500, meta.width, meta.height, ...world.rings.map((r) => r.size));
  $('title').textContent = document.title = meta.name;
  // Credits are part of the data: the licences ask that these lines be shown to players.
  $('sources').textContent = $('credits').textContent = meta.sources.map((s) => s.attribution).join(' · ');

  const scene = new THREE.Scene();
  scene.background = SKY;
  // Air, not mist: nothing changes up close, far relief drifts towards the sky colour. Too dense or too pale
  // and distant ridges turn white, which reads as snow.
  scene.fog = new THREE.Fog(SKY, 150, reach * 1.6);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, reach * 1.5);
  scene.add(new THREE.HemisphereLight('#cfdcf0', '#84796a', 1.3));            // the sky from above, the ground's bounce from below
  // An afternoon sun, 45 degrees up in the south-west; in the north-west south of the equator, where the sun is.
  const sun = new THREE.DirectionalLight('#fff1dc', 3.2), sunDir = new THREE.Vector3(-0.45, 0.7, meta.lat0 < 0 ? -0.55 : 0.55).normalize();
  const sunRight = new THREE.Vector3(0, 1, 0).cross(sunDir).normalize(), sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight);
  sun.castShadow = !low;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 1, far: 500 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.08; sun.shadow.radius = 2.5;      // soft edge, no stripes on lit walls
  scene.add(sun, sun.target);

  const col = new Colliders(world);
  await step('Shaping the ground');
  const terrain = buildTerrain(world, scene, renderer, low);
  await step('Raising the buildings');
  buildBuildings(world, scene, col);
  await step('Laying roads, water and trees');
  buildScenery(world, scene, col);
  const player = createPlayer(world, scene, col, camera, canvas);
  player.place(...(params.at || defaultSpawn(world)));
  await step('Fetching the images');
  await terrain.loaded;

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 75 : 60;       // a phone held upright sees too narrow otherwise
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();

  // Street names: the nearest named way within 25 m, looked up a few times per second, not every frame.
  const named = world.ways.filter((w) => w.name);
  const placeName = () => {
    let best = '', bd = 25;
    for (const w of named) for (const [x, z] of w.p) { const d = Math.hypot(x - player.x, z - player.z); if (d < bd) { bd = d; best = w.name; } }
    return best;
  };

  let started = false;
  const start = () => { started = true; $('start').hidden = true; $('hud').hidden = false; };
  $('play').addEventListener('click', start);
  const hooks = installAutomation({ scene, camera, renderer, player, world, extra: { col, params, low, get started() { return started; } } });
  $('status').textContent = `${world.buildings.length} buildings, ${world.ways.length} ways, ${world.trees.length / 8} trees.`;
  $('play').disabled = false;
  if (params.auto) start();

  let last = performance.now(), nameAt = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;              // a long frame must not become a long jump
    if (started) player.update(dt);
    hooks.camera();
    // The shadow map follows the player, in whole texels along its own two axes: moved freely, every shadow
    // edge would shimmer at each step.
    const texel = 2 * SHADOW / sun.shadow.mapSize.x, snap = (axis) => Math.round(player.pos.dot(axis) / texel) * texel;
    sun.target.position.copy(sunDir).multiplyScalar(player.pos.dot(sunDir)).addScaledVector(sunRight, snap(sunRight)).addScaledVector(sunUp, snap(sunUp));
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 250);
    renderer.render(scene, camera);
    hooks.drawn();
    if (started && now > nameAt) { nameAt = now + 300; $('place').textContent = placeName(); }
  });
}

boot().catch((e) => {
  console.error(e);
  $('title').textContent = 'The world did not load';
  $('status').className = 'error';
  $('status').textContent = e.message + '\nPut a world folder in public/world/ (scripts/sample_world.py writes one), or pass ?world=folder/.';
});
