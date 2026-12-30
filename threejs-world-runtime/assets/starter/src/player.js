// player.js - a capsule that walks on the ground, stops at walls, and a third-person camera on a spring.
// Heading: radians, 0 = facing south (+z), PI / 2 = east (+x), PI = north. Forward is (sin h, cos h).
import * as THREE from 'three';

const WALK = 4.5, RUN = 9, RADIUS = 0.35, TALL = 1.7;

// Keyboard by physical key (KeyW is the top-left letter key on every layout, so AZERTY works unchanged),
// mouse drag or pointer lock to look, wheel to zoom; on a touch screen the left half walks, the right half looks.
function createInput(dom) {
  const keys = new Set(), s = { x: 0, y: 0, run: false, lookX: 0, lookY: 0, zoom: 0 };
  const read = () => {
    s.x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    s.y = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    s.run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  };
  addEventListener('keydown', (e) => { keys.add(e.code); read(); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); });
  addEventListener('keyup', (e) => { keys.delete(e.code); read(); });
  addEventListener('blur', () => { keys.clear(); read(); });                 // a key held while the window loses focus never sends keyup
  let drag = false;
  dom.addEventListener('mousedown', () => { drag = true; });
  addEventListener('mouseup', () => { drag = false; });
  addEventListener('mousemove', (e) => { if (drag || document.pointerLockElement === dom) { s.lookX += e.movementX; s.lookY += e.movementY; } });
  dom.addEventListener('dblclick', () => dom.requestPointerLock?.());
  dom.addEventListener('wheel', (e) => { s.zoom += e.deltaY; e.preventDefault(); }, { passive: false });
  const fingers = new Map();                                                  // touch id -> { walk, x0, y0, x, y }
  dom.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) fingers.set(t.identifier, { walk: t.clientX < innerWidth / 2, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
  }, { passive: false });
  dom.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const f = fingers.get(t.identifier); if (!f) continue;
      if (f.walk) { s.x = THREE.MathUtils.clamp((t.clientX - f.x0) / 50, -1, 1); s.y = THREE.MathUtils.clamp((f.y0 - t.clientY) / 50, -1, 1); }
      else { s.lookX += (t.clientX - f.x) * 2; s.lookY += (t.clientY - f.y) * 2; }
      f.x = t.clientX; f.y = t.clientY;
    }
  }, { passive: false });
  const lift = (e) => { for (const t of e.changedTouches) { if (fingers.get(t.identifier)?.walk) s.x = s.y = 0; fingers.delete(t.identifier); } };
  dom.addEventListener('touchend', lift); dom.addEventListener('touchcancel', lift);
  return s;
}

export function createPlayer(world, scene, col, camera, dom) {
  const input = createInput(dom);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(RADIUS, TALL - 2 * RADIUS, 4, 12).translate(0, TALL / 2, 0), new THREE.MeshStandardMaterial({ color: '#d9603b', roughness: 0.6 }));
  body.castShadow = true; body.name = 'player';
  scene.add(body);
  const pos = new THREE.Vector3(), probe = { x: 0, z: 0 }, eye = new THREE.Vector3();
  let heading = 0, speed = 0, camYaw = Math.PI, camPitch = 0.3, camDist = 7, camNow = 7;
  const limX = world.meta.width / 2 - 2, limZ = world.meta.height / 2 - 2;

  /** Put the player on the ground at (x, z), facing `heading`, the camera behind. */
  function place(x, z, h = 0) {
    probe.x = THREE.MathUtils.clamp(x, -limX, limX); probe.z = THREE.MathUtils.clamp(z, -limZ, limZ);
    col.resolve(probe, RADIUS, world.heightAt(probe.x, probe.z), TALL);       // not half inside a wall
    pos.set(probe.x, world.heightAt(probe.x, probe.z), probe.z);
    heading = h; camYaw = h + Math.PI; speed = 0; camNow = camDist;
    update(0);
  }

  function update(dt) {
    camYaw -= input.lookX * 0.004; camPitch = THREE.MathUtils.clamp(camPitch + input.lookY * 0.003, -0.2, 1.3);
    camDist = THREE.MathUtils.clamp(camDist * (1 + input.zoom * 0.001), 2, 60);
    input.lookX = input.lookY = input.zoom = 0;

    // Walk relative to the camera: "forward" is where the camera looks.
    const push = Math.min(Math.hypot(input.x, input.y), 1);
    let target = 0;
    if (push > 0.05) {
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);                   // camera forward, on the ground
      const want = Math.atan2(fx * input.y - fz * input.x, fz * input.y + fx * input.x);
      heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * Math.min(1, dt * 10);
      target = (input.run ? RUN : WALK) * push;
    }
    speed += THREE.MathUtils.clamp(target - speed, -30 * dt, 20 * dt);
    const hx = Math.sin(heading), hz = Math.cos(heading);
    // Slower up a steep slope; and in steps of 15 cm at most, each one pushed out of the walls: one big step
    // per frame is how a runner ends up on the other side of a wall when a frame takes too long.
    const climb = (world.heightAt(pos.x + hx * 0.5, pos.z + hz * 0.5) - pos.y) / 0.5;
    const dist = speed * dt * THREE.MathUtils.clamp(1.4 - climb, 0.3, 1), steps = Math.max(1, Math.ceil(dist / 0.15));
    probe.x = pos.x; probe.z = pos.z;
    for (let k = 0; k < steps; k++) { probe.x += hx * dist / steps; probe.z += hz * dist / steps; col.resolve(probe, RADIUS, pos.y, TALL); }
    pos.x = THREE.MathUtils.clamp(probe.x, -limX, limX); pos.z = THREE.MathUtils.clamp(probe.z, -limZ, limZ);     // the playable area ends here
    const ground = world.heightAt(pos.x, pos.z);
    pos.y = dt ? pos.y + (ground - pos.y) * Math.min(1, dt * 18) : ground;    // eased: no jolt on a kerb or a terrace edge
    body.position.copy(pos); body.rotation.y = heading;

    // Camera: behind and above, pulled in when a wall or a hill is in the way (fast in, slow out), never under the ground.
    eye.set(pos.x, pos.y + TALL * 0.85, pos.z);
    const cp = Math.cos(camPitch), ox = Math.sin(camYaw) * cp, oy = Math.sin(camPitch), oz = Math.cos(camYaw) * cp;
    const want = Math.max(camDist * col.sight(eye.x, eye.y, eye.z, eye.x + ox * camDist, eye.y + oy * camDist, eye.z + oz * camDist) - 0.3, 0.8);
    camNow += (want - camNow) * (dt ? Math.min(1, dt * (want < camNow ? 20 : 4)) : 1);
    camera.position.set(eye.x + ox * camNow, eye.y + oy * camNow, eye.z + oz * camNow);
    camera.position.y = Math.max(camera.position.y, world.heightAt(camera.position.x, camera.position.z) + 0.3);
    camera.lookAt(eye);
    body.visible = camNow > 1.3;                              // squeezed against a wall, the body would fill the screen
  }

  return { place, update, body, pos, get x() { return pos.x; }, get z() { return pos.z; }, get heading() { return heading; }, get camYaw() { return camYaw; } };
}

/** Where to start when the URL does not say: on the road nearest to the centre, looking along it. */
export function defaultSpawn(world) {
  let best = [0, 0, 0], bd = Infinity;
  for (const w of world.ways) {
    if (w.tunnel || w.bridge) continue;
    for (let i = 0; i < w.p.length - 1; i++) {
      const [x, z] = w.p[i], d = Math.hypot(x, z) + (['path', 'footway', 'steps', 'track'].includes(w.kind) ? 60 : 0);
      if (d < bd && world.inPlay(x, z, 5)) { bd = d; best = [x, z, Math.atan2(w.p[i + 1][0] - x, w.p[i + 1][1] - z)]; }
    }
  }
  return best;
}
