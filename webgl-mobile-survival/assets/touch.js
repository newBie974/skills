// touch.js: thumb controls for a 3D game. Drop-in ES module, no dependency, brings its own CSS.
//
// Left thumb: a stick that appears where the finger lands (no fixed pad to aim at). Anywhere else:
// drag to look around, two fingers to pinch-zoom. Right thumb: action buttons. Every finger is
// followed by its identifier, so moving, looking and pressing a button work at the same time.
//
//   import { createTouchControls } from './touch.js';
//   const touch = createTouchControls(renderer.domElement, {
//     buttons: [{ id: 'run', label: 'Run', toggle: true }, { id: 'jump', label: 'Jump', big: true }],
//     menu: [{ id: 'map', label: 'Map' }],
//   });
//   touch.show(false);                      // hidden behind the start screen, touch.show(true) on play
//   // every frame:
//   move(touch.axis.x, touch.axis.y);       // -1..1, y is forward; add the keyboard axis yourself
//   yaw -= touch.look.x * 0.002; pitch -= touch.look.y * 0.002; touch.look.x = touch.look.y = 0;
//   distance += touch.zoom * 0.01; touch.zoom = 0;
//   if (touch.take('jump')) jump();         // true once per press
//   const running = touch.on.has('run');    // toggles;  touch.held.has('jump') while a finger is down
//
// Call it only on touch devices (isTouch() in quality.js). The page needs
// <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">.

const CSS = `
html.tc-active, html.tc-active body { touch-action: none; overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.tc-root { position: fixed; inset: 0; z-index: 40; pointer-events: none; font-family: ui-sans-serif, system-ui, sans-serif; }
.tc-root[hidden] { display: none; }
.tc-stick { position: absolute; width: 112px; height: 112px; margin: -56px 0 0 -56px; border-radius: 50%; border: 2px solid rgba(255,255,255,.45); background: rgba(10,16,14,.28); opacity: 0; transition: opacity .15s; }
.tc-stick.tc-on { opacity: 1; }
.tc-stick i { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%; background: rgba(255,255,255,.78); box-shadow: 0 2px 8px rgba(0,0,0,.4); }
.tc-buttons { position: absolute; right: calc(14px + env(safe-area-inset-right)); bottom: calc(18px + env(safe-area-inset-bottom)); display: grid; grid-template-columns: repeat(2, auto); gap: 10px; align-items: end; justify-items: end; pointer-events: auto; }
.tc-menu { position: absolute; right: calc(14px + env(safe-area-inset-right)); top: calc(14px + env(safe-area-inset-top)); display: flex; flex-direction: row; gap: 8px; pointer-events: auto; }
.tc-root button { min-width: 60px; height: 60px; padding: 0 8px; border-radius: 30px; border: 1.5px solid rgba(255,255,255,.5); background: rgba(10,16,14,.42); color: #fff; font: 600 13px/1 ui-sans-serif, system-ui, sans-serif; letter-spacing: .02em; -webkit-tap-highlight-color: transparent; touch-action: none; }
.tc-menu button { min-width: 48px; height: 48px; border-radius: 24px; font-size: 12px; }
.tc-root button.tc-big { min-width: 78px; height: 78px; border-radius: 39px; font-size: 15px; background: rgba(255,255,255,.2); }
.tc-root button.tc-down { background: rgba(255,255,255,.5); color: #111; }
.tc-root button.tc-lit { background: #e9b44c; border-color: #e9b44c; color: #1a1408; }
@media (max-height: 420px) { .tc-buttons { transform: scale(.9); transform-origin: bottom right; } }
`;

/**
 * surface   the element that receives the gestures, usually the canvas
 * buttons   [{ id, label, big, toggle }]  bottom right, two columns, last one nearest the thumb
 * menu      [{ id, label }]               small buttons in a row, top right
 * stickZone share of the width, from the left, where a finger starts the stick   default 0.42
 * radius    stick travel in CSS pixels                                           default 56
 * deadZone  share of the travel that counts as no movement                       default 0.12
 * lookGain  look delta per CSS pixel dragged                                     default 2.2
 * pinchGain zoom delta per CSS pixel of pinch                                    default 3
 * onButton  (id, isDown) => {}  for menu actions that should fire at once
 */
export function createTouchControls(surface, options = {}) {
  const { buttons = [], menu = [], stickZone = 0.42, radius = 56, deadZone = 0.12, lookGain = 2.2, pinchGain = 3, onButton } = options;
  if (!document.getElementById('tc-style')) {
    const style = document.createElement('style'); style.id = 'tc-style'; style.textContent = CSS; document.head.appendChild(style);
  }
  document.documentElement.classList.add('tc-active');
  const root = document.createElement('div'); root.className = 'tc-root';
  const stick = document.createElement('div'); stick.className = 'tc-stick'; const knob = document.createElement('i'); stick.appendChild(knob);
  const pad = document.createElement('div'); pad.className = 'tc-buttons';
  const bar = document.createElement('div'); bar.className = 'tc-menu';
  root.append(stick, pad, bar); document.body.appendChild(root);

  const state = {
    axis: { x: 0, y: 0 }, look: { x: 0, y: 0 }, zoom: 0,
    held: new Set(), on: new Set(), root,
    /** True once for each press of the button. */
    take(id) { const had = taps.has(id); taps.delete(id); return had; },
    show(visible) { root.hidden = !visible; if (!visible) release(); },
    dispose,
  };
  const taps = new Set();
  let moveId = null, ox = 0, oy = 0, lookId = null, lx = 0, ly = 0, pinch = 0;

  const setAxis = (x, y) => { state.axis.x = x; state.axis.y = y; };
  const release = () => { moveId = lookId = null; pinch = 0; stick.classList.remove('tc-on'); setAxis(0, 0); state.held.clear(); };
  const spread = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);

  const start = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (moveId === null && t.clientX < innerWidth * stickZone) {
        moveId = t.identifier; ox = t.clientX; oy = t.clientY;
        stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; stick.classList.add('tc-on'); knob.style.transform = '';
      } else if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
    }
    if (e.touches.length === 2 && moveId === null) pinch = spread(e);
  };
  const move = (e) => {
    e.preventDefault();
    if (e.touches.length === 2 && moveId === null && pinch) { const d = spread(e); state.zoom += (pinch - d) * pinchGain; pinch = d; return; }
    for (const t of e.changedTouches) {
      if (t.identifier === moveId) {
        let dx = t.clientX - ox, dy = t.clientY - oy; const len = Math.hypot(dx, dy);
        if (len > radius) { dx *= radius / len; dy *= radius / len; }
        knob.style.transform = `translate(${dx}px,${dy}px)`;
        const m = Math.min(len / radius, 1), k = m < deadZone ? 0 : (m - deadZone) / (1 - deadZone) / (m || 1);
        setAxis(dx / radius * k, -dy / radius * k);
      } else if (t.identifier === lookId) {
        state.look.x += (t.clientX - lx) * lookGain; state.look.y += (t.clientY - ly) * lookGain; lx = t.clientX; ly = t.clientY;
      }
    }
  };
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === moveId) { moveId = null; stick.classList.remove('tc-on'); setAxis(0, 0); }
      if (t.identifier === lookId) lookId = null;
    }
    if (e.touches.length < 2) pinch = 0;
  };
  const noMenu = (e) => e.preventDefault();
  surface.addEventListener('touchstart', start, { passive: false });
  surface.addEventListener('touchmove', move, { passive: false });
  surface.addEventListener('touchend', end);
  surface.addEventListener('touchcancel', end);
  addEventListener('contextmenu', noMenu);

  const make = (def, parent) => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.id = def.id; b.textContent = def.label || def.id;
    b.setAttribute('aria-label', def.aria || def.label || def.id);
    if (def.big) b.classList.add('tc-big');
    b.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation(); b.classList.add('tc-down');
      if (def.toggle) { if (state.on.has(def.id)) state.on.delete(def.id); else state.on.add(def.id); b.classList.toggle('tc-lit', state.on.has(def.id)); }
      else { taps.add(def.id); state.held.add(def.id); }
      if (onButton) onButton(def.id, true);
    }, { passive: false });
    const up = (e) => { e.preventDefault(); b.classList.remove('tc-down'); state.held.delete(def.id); if (onButton) onButton(def.id, false); };
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
    parent.appendChild(b);
  };
  for (const def of buttons) make(def, pad);
  for (const def of menu) make(def, bar);

  function dispose() {
    surface.removeEventListener('touchstart', start); surface.removeEventListener('touchmove', move);
    surface.removeEventListener('touchend', end); surface.removeEventListener('touchcancel', end);
    removeEventListener('contextmenu', noMenu);
    root.remove(); document.documentElement.classList.remove('tc-active');
  }
  return state;
}
