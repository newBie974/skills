// tour.js - a guided tour for a three.js scene: the camera travels by itself from one point of interest to
// the next, frames each one from an angle that nothing hides, shows a caption, and ends on a closing card.
// For the people who will not or cannot play. One file, no dependency but three; styles are in tour.css.
//
//   import { createTour } from './tour.js';
//   const tour = createTour({ scene, camera, renderer, groundAt: (x, z) => world.heightAt(x, z), stops: [
//     { at: [12, 3.5, -40], title: 'The chapel', text: 'One or two sentences.', place: 'Upper street', distance: 30, height: 12, radius: 9 },
//     { at: [4, 0.4, -8], title: 'The fountain', text: '…', distance: 5, exposure: 1.4 },
//   ], closing: { lines: ['Thank you for watching.'], credits: ['Made by …'], links: [{ label: 'Credits', href: 'credits.html' }] } });
//   // in the render loop, after the player update (the tour writes the camera last):
//   if (!tour.active) player.update(dt);
//   tour.update(dt);
//
// A stop: { at: [x, y, z] the point to look at ([x, z] when groundAt is given), title, text, place,
//   distance (m, camera to subject, default 6), height (m, camera above the subject, default 0.3 + 0.24 x distance),
//   radius (m, size of the subject: rays start outside it, default 0.12), prefer (radians, the side you would like:
//   0 = camera south of the subject, PI/2 = east), sweep (radians of slow orbit during the stop, default 0.6),
//   duration (s, default 8.5 with a caption, 5 without), exposure (multiplier, for close-ups in the shade),
//   ignore (Object3D or list: the subject itself, never counted as an obstacle),
//   pose (k => [px, py, pz, tx, ty, tz], k from 0 to 1: your own camera move, replaces all the above) }.
// A stop without title and text is an establishing shot: no caption, not counted in "2 / 5".
//
// What a tool or a test can read: tour.state(), and on the root element data-phase ("travel", "stop",
// "end"), data-index and, during the ending, data-stage (0 to 3: lines, credits, buttons) then data-settled="1" once
// the closing move is over. Wait for data-phase="stop" before a capture, never for a duration.

import * as THREE from 'three';

const LABELS = {
  next: 'Next', prev: 'Back', leave: 'Leave the tour', replay: 'Watch again', play: 'Explore by yourself',
  step: (i, n) => i + ' / ' + n,
};
const smooth = (k) => k * k * (3 - 2 * k);
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));            // an angle brought back between -PI and PI
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function createTour(opt) {
  const { scene, camera, renderer = null, groundAt = null } = opt;
  const labels = { ...LABELS, ...opt.labels }, closing = opt.closing || {};
  const autoAdvance = opt.autoAdvance !== false, tapToAdvance = opt.tapToAdvance !== false;
  const still = opt.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const CANDIDATES = opt.occlusion === false ? 1 : 20;               // angles tried around each subject (occlusion: false keeps `prefer`, to compare)

  // ---------------------------------------------------------------- framing: where to put the camera
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3(), hits = [];
  let solids = [];
  /** Everything a ray can hit: visible meshes that write depth. Sky domes, sprites, lines and glass-like overlays are not obstacles. */
  function collect(ignore) {
    const skip = new Set(); for (const o of [].concat(ignore || [])) o?.traverse?.((c) => skip.add(c));
    const roots = opt.occluders ? [].concat(opt.occluders) : [scene]; solids = [];
    for (const root of roots) root.traverseVisible((o) => {
      if (!o.isMesh || skip.has(o) || o.userData.tourIgnore || o.isSkinnedMesh) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || m.depthWrite === false || m.side === THREE.BackSide || m.visible === false) return;
      solids.push(o);
    });
  }
  // three.js tests every triangle of a mesh against a ray. On a ground of 400 000 triangles that is 15 ms per
  // ray and a second per stop. So a big mesh is cut once into runs of 256 triangles with a box around each, and
  // only the runs whose box the ray enters are tested. Assumes the vertices of big meshes do not move.
  const RUN = 256 * 3, boxesOf = new WeakMap(), inv = new THREE.Matrix4(), local = new THREE.Ray(), entry = new THREE.Vector3(), v3 = new THREE.Vector3();
  function cast(o) {
    const geo = o.geometry, n = geo.index ? geo.index.count : geo.attributes.position.count;
    if (o.isInstancedMesh || n < RUN * 8) return o.raycast(ray, hits);
    let boxes = boxesOf.get(geo);
    if (!boxes) {
      boxes = []; const pos = geo.attributes.position, idx = geo.index;
      for (let s = 0; s < n; s += RUN) { const b = new THREE.Box3(); for (let i = s, e = Math.min(n, s + RUN); i < e; i++) b.expandByPoint(v3.fromBufferAttribute(pos, idx ? idx.getX(i) : i)); boxes.push(b); }
      boxesOf.set(geo, boxes);
    }
    inv.copy(o.matrixWorld).invert(); local.copy(ray.ray).applyMatrix4(inv);
    const s0 = geo.drawRange.start, c0 = geo.drawRange.count;
    try {
      for (let i = 0; i < boxes.length; i++) {
        if (!boxes[i].containsPoint(local.origin)) { if (!local.intersectBox(boxes[i], entry) || entry.applyMatrix4(o.matrixWorld).distanceTo(ray.ray.origin) > ray.far) continue; }
        geo.setDrawRange(i * RUN, RUN); o.raycast(ray, hits);         // Mesh.raycast honours the draw range; it is put back before anything is drawn
      }
    } finally { geo.setDrawRange(s0, c0); }
  }
  /** Free part of the line that starts at `from` and runs along `dir` (its length is the length tested): 1 = nothing in the way. */
  function freeLine(near) {
    const L = dir.length(); dir.divideScalar(L);
    ray.set(from, dir); ray.near = Math.min(near, L * 0.6); ray.far = L + 0.4;
    let m = ray.far;
    for (const o of solids) { hits.length = 0; try { cast(o); } catch { continue; } for (const h2 of hits) if (h2.distance < m) m = h2.distance; }
    // The relief, read from the height function: a hill between the two hides as well as a wall, and this way
    // the ground mesh itself can be left out of `occluders`.
    if (groundAt) for (let i = 1; i <= 12; i++) { const u = ray.near + (L - ray.near) * i / 12; if (u < m && from.y + dir.y * u < groundAt(from.x + dir.x * u, from.z + dir.z * u) - 0.05) { m = u; break; } }
    return Math.min(1, m / L);
  }
  /** The same from a subject to a camera placed at angle a, d metres away and h metres higher. */
  const freeAlong = (s, a, d, h) => { from.set(s.at[0], s.at[1], s.at[2]); dir.set(Math.sin(a) * d, h, Math.cos(a) * d); return freeLine(s.radius ?? 0.12); };
  /** The angle from which the subject is seen with nothing in front, at the start, the middle and the end of the sweep.
   *  A generator: one ray per step, so that the work can be spread over the frames of the stop before. */
  function* chooser(s) {
    const d = s.distance, h = s.height, sweep = still ? 0 : s.sweep;
    let t0 = performance.now(), ms = 0;
    const pause = function* () { ms += performance.now() - t0; yield; t0 = performance.now(); };
    collect(s.ignore);
    let best = s.prefer ?? 0, score = -Infinity, clear = 0;
    for (let k = 0; k < CANDIDATES; k++) {
      const a = (s.prefer ?? 0) + k / CANDIDATES * Math.PI * 2;
      let free = freeAlong(s, a, d, h); yield* pause();
      if (sweep) { free = Math.min(free, freeAlong(s, a - sweep / 2, d, h)); yield* pause(); free = Math.min(free, freeAlong(s, a + sweep / 2, d * 0.88, h)); yield* pause(); }
      const sc = free * 10 - (s.prefer != null ? Math.abs(turn(a - s.prefer)) * 0.6 : 0);
      if (sc > score) { score = sc; best = a; clear = free; }
    }
    s.angle = best; s.clear = +clear.toFixed(3); s.ms = Math.round(ms + performance.now() - t0);
    if (clear < 0.999) console.warn(`[tour] stop ${stops.indexOf(s)} "${s.title || ''}": no clear angle at ${d} m (best ${Math.round(clear * 100)} % of the line is free). Clear what stands around it, or change distance / height.`);
  }
  /** One step of the choice for stop k, or all of it at once. Returns true when the angle is known. */
  function prepare(k, whole) {
    const s = stops[k]; if (!s || s.pose || s.angle != null) return true;
    s.job ??= chooser(s);
    do { if (s.job.next().done) { s.job = null; return true; } } while (whole);
    return false;
  }
  function orbitPose(s, k, out) {
    if (s.angle == null) prepare(stops.indexOf(s), true);             // chosen late, when the scenery around the subject exists
    const a = s.angle + (still ? 0 : (k - 0.5) * s.sweep), d = s.distance * (1 - 0.12 * (still ? 0.5 : k));       // a slow turn and a slight push in
    const px = s.at[0] + Math.sin(a) * d, pz = s.at[2] + Math.cos(a) * d;
    let py = s.at[1] + s.height; if (groundAt) py = Math.max(py, groundAt(px, pz) + 0.3);
    out[0] = px; out[1] = py; out[2] = pz; out[3] = s.at[0]; out[4] = s.at[1]; out[5] = s.at[2];
    return out;
  }
  const poseOf = (s, k, out) => { if (s.pose) { out.set(s.pose(k)); return out; } return orbitPose(s, k, out); };

  // ---------------------------------------------------------------- the stops
  const stops = (opt.stops || []).map((raw) => {
    const s = { sweep: 0.6, ...raw }, at = raw.at || [0, 0, 0];
    s.at = at.length === 2 ? [at[0], groundAt ? groundAt(at[0], at[1]) : 0, at[1]] : [...at];
    s.captioned = !!(s.title || s.text);
    s.distance ??= 6; s.height ??= 0.3 + 0.24 * s.distance; s.duration ??= s.captioned ? 8.5 : 5;
    return s;
  });
  const counted = stops.filter((s) => s.captioned).length;

  // ---------------------------------------------------------------- interface (text goes in with textContent: captions are data, not markup)
  const root = el('div', 'tour'); root.hidden = true; root.dataset.phase = 'off';
  const bar = el('div', 'tour-bar'), place = el('span', 'tour-place'), step = el('span', 'tour-step');
  const bPrev = el('button', 'tour-prev', labels.prev), bNext = el('button', 'tour-next', labels.next), bLeave = el('button', 'tour-leave', labels.leave);
  const caption = el('div', 'tour-caption'), capTitle = el('b'), capText = el('p');
  caption.setAttribute('role', 'status'); caption.append(capTitle, capText);
  const end = el('div', 'tour-end'), endLines = el('div', 'tour-end-lines'), endCredits = el('div', 'tour-end-credits'), endActions = el('div', 'tour-end-actions');
  for (const t of closing.lines || []) endLines.append(el('p', '', t));
  for (const t of closing.credits || []) endCredits.append(el('p', '', t));
  const bReplay = el('button', 'tour-replay', labels.replay), bPlay = el('button', 'tour-play', labels.play);
  endActions.append(bReplay); if (opt.onPlay) endActions.append(bPlay);
  for (const l of closing.links || []) { const a = el('a', '', l.label); a.href = l.href; endActions.append(a); }
  end.append(endLines, endCredits, endActions);
  for (const b of [bPrev, bNext, bLeave, bReplay, bPlay]) b.type = 'button';
  bar.append(place, step, bPrev, bNext, bLeave); root.append(bar, caption, end);
  (opt.container || document.body).appendChild(root);

  // ---------------------------------------------------------------- state
  let active = false, phase = 'off', n = 0, t = 0, trans = null, endT = 0, expo = 1, expo0 = 1;
  const pose = new Float32Array(6), a6 = new Float32Array(6), b6 = new Float32Array(6), last = new Float32Array(6);
  const focus = new THREE.Vector3(), endMove = [0, 0, 0];
  const setPhase = (p) => { phase = p; root.dataset.phase = p; root.dataset.index = String(n); delete root.dataset.settled; if (p !== 'end') stage(); };

  function show() {
    const s = stops[n];
    place.textContent = s.place || '';
    step.textContent = s.captioned ? labels.step(stops.slice(0, n + 1).filter((x) => x.captioned).length, counted) : '';
    capTitle.textContent = s.title || ''; capText.textContent = s.text || '';
    caption.classList.toggle('tour-on', s.captioned);
    bPrev.disabled = n === 0;
  }
  function arrive() { trans = null; t = 0; setPhase('stop'); show(); opt.onStop?.(n, stops[n]); }
  function go(k) {
    if (k >= stops.length) return finish();
    k = Math.max(0, k);
    root.classList.remove('tour-ended', 'tour-direct');
    a6.set(pose); poseOf(stops[k], 0, b6);
    const d = Math.hypot(b6[0] - a6[0], b6[1] - a6[1], b6[2] - a6[2]);
    n = k; caption.classList.remove('tour-on');                       // the caption of a place appears when the camera is there, not on the way
    if (still || d < 0.01) { pose.set(b6); arrive(); return apply(); }       // reduced motion: a cut, no flight
    trans = { t: 0, T: Math.min(Math.max(d / 38, 1.4), 6.5), d }; setPhase('travel');
  }
  function finish() {
    last.set(pose); endT = 0; trans = null; setPhase('end');
    // The closing move pulls back and rises. Nothing guarantees that the subject is still seen from up there:
    // the move is shortened until the line from the subject to the last camera position is free, so the tour
    // does not end on the back of a tree or of a roof.
    // The move grows with the distance of the last shot, up to a limit: after a last stop that looks at something
    // 250 m away, an unlimited move ended half a kilometre out, the whole place the size of a stamp.
    const bx = last[0] - last[3], bz = last[2] - last[5], bl = Math.hypot(bx, bz) || 1, back = closing.back ?? Math.min(60, Math.max(6, bl * 2));
    endMove[0] = bx / bl * back; endMove[1] = closing.rise ?? Math.min(40, Math.max(5, bl * 1.5)); endMove[2] = bz / bl * back;
    if (!closing.pose && !still && !stops[n].pose) {
      collect(stops[n].ignore); let f = 1;
      for (; f > 0.01; f -= 0.2) { from.set(last[3], last[4], last[5]); dir.set(last[0] + endMove[0] * f - last[3], last[1] + endMove[1] * f - last[4], last[2] + endMove[2] * f - last[5]); if (freeLine(stops[n].radius ?? 0.12) > 0.999) break; }
      f = Math.max(0, f); endMove[0] *= f; endMove[1] *= f; endMove[2] *= f;
    }
    root.classList.add('tour-ended'); caption.classList.remove('tour-on'); stage();
    opt.onEnd?.(api);
  }
  // The closing card comes in three steps: the lines, the credits, and only then the buttons. Until its step, a
  // block is invisible and cannot be pressed: the tap of someone still asking for "next" must not land on a button.
  const STEPS = closing.steps || [2, 5.5, 8];                        // seconds after the end of the last stop
  function stage() {
    const direct = still || root.classList.contains('tour-direct');
    STEPS.forEach((at, i) => root.classList.toggle('tour-s' + (i + 1), phase === 'end' && (direct || endT >= at)));
    root.dataset.stage = String(phase === 'end' ? (direct ? 3 : STEPS.filter((at) => endT >= at).length) : 0);
  }
  const skipEnding = () => { root.classList.add('tour-direct'); stage(); };
  function start(k = 0) {
    if (!stops.length) return;
    if (!active) { expo0 = renderer ? renderer.toneMappingExposure : 1; expo = 1; }
    active = true; root.hidden = false; root.classList.remove('tour-ended', 'tour-direct');
    document.documentElement.classList.add('tour-active'); document.exitPointerLock?.();
    n = Math.min(Math.max(0, k | 0), stops.length - 1); poseOf(stops[n], 0, pose);
    arrive(); apply(); opt.onStart?.(api);
  }
  function leave(reason = 'leave') {
    if (!active) return;
    active = false; trans = null; root.hidden = true; setPhase('off');
    document.documentElement.classList.remove('tour-active');
    if (renderer && opt.exposure !== false) renderer.toneMappingExposure = expo0;
    (reason === 'play' ? opt.onPlay : opt.onLeave)?.(api);
  }
  /** Next stop. During a flight, the first press only lands the camera: nobody skips a place by pressing twice too fast. */
  function next() { if (!active || phase === 'end') return; if (trans) { trans.t = trans.T; return; } go(n + 1); }
  function prev() { if (!active) return; if (phase === 'end') return go(stops.length - 1); go(n - 1); }

  const on = (b, f) => b.addEventListener('click', (e) => { e.stopPropagation(); f(); });
  on(bNext, next); on(bPrev, prev); on(bLeave, () => leave()); on(bReplay, () => start(0)); on(bPlay, () => leave('play'));
  // A click anywhere: next stop. During the ending it must not restart or skip anything: it only brings the last card at once.
  root.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    if (phase === 'end') skipEnding(); else if (tapToAdvance) next();
  });
  const onKey = (e) => {
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['Space', 'ArrowRight', 'Enter'].includes(e.code)) { if (e.target.closest?.('button, a') && e.code !== 'ArrowRight') return; e.preventDefault(); if (phase === 'end') skipEnding(); else next(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); prev(); }
    else if (e.code === 'Escape') leave();
  };
  addEventListener('keydown', onKey);

  function apply() {
    camera.position.set(pose[0], pose[1], pose[2]); camera.lookAt(pose[3], pose[4], pose[5]);
    focus.set(pose[3], pose[4], pose[5]);
  }
  /** Call once per frame, after anything else that moves the camera. */
  function update(dt) {
    if (!active) return;
    dt = Math.min(dt, 0.1);
    const s = stops[n];
    if (trans) {
      trans.t += dt; const k = Math.min(1, trans.t / trans.T), e = smooth(k);
      for (let i = 0; i < 6; i++) pose[i] = a6[i] + (b6[i] - a6[i]) * e;
      if (trans.d > 18) {                                             // a long way: over the roofs, not through them
        pose[1] += Math.min(trans.d * 0.3, 70) * Math.sin(Math.PI * e);
        if (groundAt) pose[1] = Math.max(pose[1], groundAt(pose[0], pose[2]) + 2.5);
      }
      if (k >= 1) arrive();
    } else if (phase === 'stop') {
      t += dt; poseOf(s, Math.min(1, t / s.duration), pose);
      prepare(n + 1, false);                                          // the next angle, one ray per frame while the caption is read
      if (t >= s.duration && autoAdvance) go(n + 1);
    } else if (phase === 'end') {
      endT += dt; stage();
      const k = still ? 0 : Math.min(1, endT / (closing.duration ?? 10));
      if (still || k >= 1) root.dataset.settled = '1';                // what a capture of the last picture waits for
      if (closing.pose) pose.set(closing.pose(k, last));
      else if (!still) {                                              // pull back and rise while the closing card plays
        const e = smooth(k);
        pose[0] = last[0] + endMove[0] * e; pose[1] = last[1] + endMove[1] * e; pose[2] = last[2] + endMove[2] * e;
        if (groundAt) pose[1] = Math.max(pose[1], groundAt(pose[0], pose[2]) + 0.3);
      }
    }
    if (renderer && opt.exposure !== false) {                         // close-ups under trees are dark: open up, gently, and close again on the way
      const want = trans && trans.d > 18 ? 1 : (s.exposure || 1);
      expo += (want - expo) * Math.min(1, dt * 1.6); renderer.toneMappingExposure = expo0 * expo;
    }
    apply();
  }

  const api = {
    start, leave, next, prev, update, stops, root, focus,
    get active() { return active; }, get phase() { return phase; }, get index() { return n; },
    /** What a test reads: where the tour is, and how clear the view on each stop was when its angle was chosen. */
    state: () => ({
      active, phase, index: n, count: stops.length, title: stops[n]?.title || '', captionShown: caption.classList.contains('tour-on'),
      camera: Array.from(pose, (v) => +v.toFixed(2)),
      stops: stops.map((s) => ({ title: s.title || '', clear: s.clear ?? null, angle: s.angle == null ? null : +s.angle.toFixed(2), ms: s.ms ?? null })),
    }),
    /** Choose every angle now and return the report: run it in a test to find hidden subjects without watching the tour. */
    check() { stops.forEach((s, k) => { s.angle = null; s.job = null; prepare(k, true); }); return api.state().stops; },
    dispose() { leave(); removeEventListener('keydown', onKey); root.remove(); },
  };
  return api;
}
