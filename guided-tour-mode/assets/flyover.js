// flyover.js - see a three.js world from the air, without the game. Three ways to fly, one small file:
//
//   orbit   the camera circles a centre by itself. Nothing to learn: the default, and the only mode on touch screens.
//   path    the camera follows a closed curve through the points you give, looking ahead.
//   free    the visitor flies: W A S D or arrows, mouse drag to look, Space up, C down, Shift faster, wheel forward.
//
//   import { createFlyover } from './flyover.js';
//   const fly = createFlyover({ camera, dom: renderer.domElement, groundAt: (x, z) => world.heightAt(x, z),
//     center: [0, 0], radius: 180, height: 110, half: 200 });
//   fly.start();                 // or fly.start('free'), fly.start('path')
//   // in the render loop, after the player update:  if (!fly.active) player.update(dt);  fly.update(dt);
//
// Options: center [x, z], radius (m), height (m above the ground at the centre), period (s per turn, default 80),
// lookDown (m below the centre's ground the camera aims at, default 0), path [[x, y, z], …] (y above the ground when
// groundAt is given), pathSpeed (m/s, default 25), half (m, half the side of the square the free flight stays in),
// floor (m kept above the ground, default 2.2), ceiling (m above the ground, default 1400), speed (m/s, free flight
// at 70 m up, default 30). While it runs, <html> carries the class fly-active.

import * as THREE from 'three';

export function createFlyover(opt) {
  const { camera, groundAt = () => 0 } = opt, dom = opt.dom || document.body;
  const center = opt.center || [0, 0], radius = opt.radius ?? 150, height = opt.height ?? 90, period = opt.period ?? 80;
  const floor = opt.floor ?? 2.2, ceiling = opt.ceiling ?? 1400, half = opt.half ?? Infinity, base = opt.speed ?? 30;
  const still = opt.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const p = new THREE.Vector3(), look = new THREE.Vector3(), vel = new THREE.Vector3(), want = new THREE.Vector3(), focus = new THREE.Vector3();
  const curve = opt.path?.length >= 3 ? new THREE.CatmullRomCurve3(opt.path.map(([x, y, z]) => new THREE.Vector3(x, opt.groundAt ? groundAt(x, z) + y : y, z)), true, 'centripetal') : null;
  const curveLen = curve ? curve.getLength() : 1;
  let active = false, mode = 'orbit', a = 0, u = 0, yaw = 0, pitch = -0.5;
  const keys = new Set(); let drag = null, wheel = 0, lookX = 0, lookY = 0;

  const key = (e) => { if (!active || mode !== 'free') return; if (e.type === 'keydown') { keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); } else keys.delete(e.code); };
  const down = (e) => { if (active && mode === 'free') drag = [e.clientX, e.clientY]; };
  const move = (e) => { if (!drag) return; lookX += e.clientX - drag[0]; lookY += e.clientY - drag[1]; drag = [e.clientX, e.clientY]; };
  const up = () => { drag = null; };
  const onWheel = (e) => { if (active && mode === 'free') { wheel += e.deltaY; e.preventDefault(); } };
  const blur = () => keys.clear();                                    // a key held while the window loses focus would fly forever
  addEventListener('keydown', key); addEventListener('keyup', key); addEventListener('blur', blur);
  dom.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  dom.addEventListener('wheel', onWheel, { passive: false });

  const cy = () => groundAt(center[0], center[1]);
  function orbitAt(angle) {
    p.set(center[0] + Math.sin(angle) * radius, 0, center[1] + Math.cos(angle) * radius);
    p.y = Math.max(cy() + height, groundAt(p.x, p.z) + floor);
    look.set(center[0], cy() - (opt.lookDown ?? 0), center[1]);
  }
  /** Start flying. Free flight begins where the orbit would: above the place, looking at it, so the first picture is the whole. */
  function start(m = opt.mode || 'orbit', angle = opt.angle ?? 0) {
    mode = m === 'path' && !curve ? 'orbit' : m; active = true; a = angle; u = 0; vel.set(0, 0, 0); keys.clear();
    orbitAt(a);
    if (mode === 'free') { yaw = Math.atan2(-(look.x - p.x), -(look.z - p.z)); pitch = Math.atan2(look.y - p.y, Math.hypot(look.x - p.x, look.z - p.z)); }
    document.documentElement.classList.add('fly-active'); document.exitPointerLock?.();
    opt.onStart?.(api); update(0);
  }
  function stop() { if (!active) return; active = false; keys.clear(); drag = null; document.documentElement.classList.remove('fly-active'); opt.onStop?.(api); }

  /** Call once per frame, after anything else that moves the camera. */
  function update(dt) {
    if (!active) return;
    dt = Math.min(dt, 0.1);
    if (mode === 'orbit') { if (!still) a += dt * Math.PI * 2 / period; orbitAt(a); }
    else if (mode === 'path') {
      if (!still) u = (u + dt * (opt.pathSpeed ?? 25) / curveLen) % 1;
      curve.getPointAt(u, p); curve.getPointAt((u + Math.min(0.08, 40 / curveLen)) % 1, look);
      p.y = Math.max(p.y, groundAt(p.x, p.z) + floor); look.y -= (p.y - groundAt(p.x, p.z)) * 0.35;      // look ahead and a little down
    } else {
      yaw -= lookX * 0.0026; pitch = Math.min(Math.max(pitch - lookY * 0.0022, -1.5), 1.2); lookX = lookY = 0;
      const cp = Math.cos(pitch), fx = -Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(yaw) * cp, rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const g0 = groundAt(p.x, p.z), above = Math.max(p.y - g0, 2);
      // The higher, the faster: cross the whole place from above, stroll at roof level.
      const v = base * (0.35 + Math.min(above, 400) / 110) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1);
      const ahead = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const lift = (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0);
      want.set((fx * ahead + rx * side) * v, (fy * ahead + lift * 0.7) * v, (fz * ahead + rz * side) * v);
      vel.lerp(want, 1 - Math.exp(-dt * 5));                          // eased: no jerk when a key is pressed or released
      p.addScaledVector(vel, dt);
      if (wheel) { const d = -wheel * 0.06 * (0.4 + above / 60); p.x += fx * d; p.y += fy * d; p.z += fz * d; wheel = 0; }
      // Limits: inside the world, never under the ground, never above the ceiling.
      p.x = Math.min(Math.max(p.x, center[0] - half), center[0] + half); p.z = Math.min(Math.max(p.z, center[1] - half), center[1] + half);
      const g = groundAt(p.x, p.z); p.y = Math.min(Math.max(p.y, g + floor), g + ceiling);
      look.set(p.x + fx, p.y + fy, p.z + fz);
    }
    camera.position.copy(p); camera.lookAt(look);
    focus.set(p.x, groundAt(p.x, p.z), p.z);
  }

  const api = {
    start, stop, update, focus, toggle: (m) => (active ? stop() : start(m)),
    get active() { return active; }, get mode() { return mode; },
    state: () => ({ active, mode, camera: [p.x, p.y, p.z].map((v) => +v.toFixed(2)), above: +(p.y - groundAt(p.x, p.z)).toFixed(2) }),
    dispose() { stop(); removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('blur', blur); dom.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); dom.removeEventListener('wheel', onWheel); },
  };
  return api;
}
