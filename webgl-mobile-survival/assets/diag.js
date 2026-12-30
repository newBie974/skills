// diag.js: know where a phone gave up, without a cable and without developer tools.
//
// Drop-in ES module, no dependency. Two things:
//
// 1. A breadcrumb. Every step is written to localStorage as it happens. When the system kills the
//    page for memory, no error and no event reaches JavaScript; the only trace is what was already
//    stored. The next visit reads it: diag.previous says the last visit was cut short, and at which
//    step. Show it BEFORE loading anything heavy (diag.mount), otherwise a page that dies while
//    loading never gets to tell.
// 2. An overlay (?diag in the URL) with the numbers you would read in developer tools: frame rate,
//    pixel ratio, draw calls, triangles, an estimate of texture memory, the breadcrumb lines.
//
//   import { createDiag } from './diag.js';
//   const diag = createDiag({ key: 'mygame-diag' });       // first lines of main.js
//   const tier = pickTier({ previous: diag.previous });
//   diag.tier(tier.name);
//   if (diag.previous) diag.mount(document.querySelector('#start'));
//   diag.step('terrain'); ... diag.step('buildings'); ... diag.step('ready');
//   diag.overlay({ renderer, scene });                      // shows only with ?diag
//
// "Cut short" means: the page did not end through pagehide and was not in the background. A tab
// discarded while hidden is normal life on a phone and is not reported.
//
// Reading the trace from your computer: serve the page over the local network, run
// scripts/diag_receiver.py, and open the page on the phone with ?diagto=PORT. Each line is then
// also posted to that port on the host that served the page. Only private hosts are accepted, so
// the parameter does nothing on the public site.

const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|[^.]+\.local)$/;

/** Estimate the texture memory of a three.js scene, in bytes on the graphics card. */
export function sceneTextureMemory(scene) {
  const seen = new Map();
  const add = (t, where) => {
    if (!t || !t.isTexture) return;
    const id = (t.source && t.source.uuid) || t.uuid;
    if (seen.has(id)) return;
    let bytes = 0, size = '?';
    if (t.isCompressedTexture && t.mipmaps && t.mipmaps.length) {
      for (const m of t.mipmaps) bytes += (m.data && m.data.byteLength) || 0;
      size = t.mipmaps[0].width + 'x' + t.mipmaps[0].height + ' compressed';
    } else {
      const img = Array.isArray(t.image) ? t.image[0] : t.image, faces = Array.isArray(t.image) ? t.image.length : 1;
      const w = (img && (img.width || img.videoWidth)) || 0, h = (img && (img.height || img.videoHeight)) || 0, d = (img && img.depth) || 1;
      const perPixel = t.type === 1015 ? 16 : t.type === 1016 ? 8 : 4;             // float, half float, bytes
      const mips = t.generateMipmaps || (t.mipmaps && t.mipmaps.length > 1) ? 4 / 3 : 1;
      bytes = w * h * d * faces * perPixel * mips;
      size = w + 'x' + h + (d > 1 ? 'x' + d : '') + (faces > 1 ? ' cube' : '');
    }
    seen.set(id, { bytes, size, name: t.name || where });
  };
  add(scene.environment, 'environment'); add(scene.background, 'background');
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      for (const k in m) add(m[k], (o.name || o.type) + '.' + k);
      if (m.uniforms) for (const k in m.uniforms) add(m.uniforms[k] && m.uniforms[k].value, (o.name || o.type) + '.' + k);
    }
    const map = o.isLight && o.shadow && o.castShadow && o.shadow.mapSize;
    if (map) seen.set(o.uuid, { bytes: map.x * map.y * 4, size: map.x + 'x' + map.y, name: (o.name || o.type) + ' shadow map' });
  });
  const all = [...seen.values()].sort((a, b) => b.bytes - a.bytes);
  const bytes = all.reduce((s, x) => s + x.bytes, 0);
  return { textures: all.length, bytes, mb: Math.round(bytes / 1e6), top: all.slice(0, 8).map((x) => ({ mb: +(x.bytes / 1e6).toFixed(1), size: x.size, name: x.name })) };
}

/**
 * Start the breadcrumb for this visit and read the previous one.
 *
 * key     localStorage key, one per game                    default 'game-diag'
 * keep    how many lines are kept                           default 40
 * labels  texts of the panel added by mount()               { summary, copy, copied }
 */
export function createDiag(options = {}) {
  const { key = 'game-diag', keep = 40 } = options;
  const labels = { summary: 'The previous visit was cut short. Show details', copy: 'Copy', copied: 'Copied', ...options.labels };
  const q = new URLSearchParams(location.search);
  const lines = [];
  let tierName = '', store = null, last = null;
  try { store = globalThis.localStorage; last = JSON.parse(store.getItem(key) || 'null'); } catch { /* storage refused: the breadcrumb lives in memory only */ }
  const cut = last && last.done === false && Array.isArray(last.lines) && last.lines.length > 0;
  const crashes = cut ? (last.crashes || 0) + 1 : 0;
  /** null, or { lines, last, tier, crashes }: the trace of a visit that ended without warning. */
  const previous = cut ? { lines: last.lines, last: last.lines[last.lines.length - 1], tier: last.tier || '', crashes } : null;

  const port = q.get('diagto');
  const sink = port && /^\d{2,5}$/.test(port) && PRIVATE_HOST.test(location.hostname) ? 'http://' + location.hostname + ':' + port + '/log' : null;
  const write = (done) => {
    if (!store) return;
    try { store.setItem(key, JSON.stringify({ v: 1, done, tier: tierName, crashes, lines: lines.slice(-keep) })); } catch { /* full or private mode */ }
  };
  const listeners = new Set();
  const note = (text) => {
    const line = (performance.now() / 1000).toFixed(1) + ' s  ' + text;
    lines.push(line); if (lines.length > keep * 4) lines.splice(0, lines.length - keep);
    write(false);
    if (sink) fetch(sink, { method: 'POST', body: line, mode: 'no-cors', keepalive: true }).catch(() => {});
    for (const f of listeners) f(line);
    return line;
  };
  const heap = () => {
    const m = globalThis.performance && performance.memory;          // Chromium only, and coarse
    if (!m) return '';
    if (typeof globalThis.gc === 'function') globalThis.gc();        // present only with --js-flags=--expose-gc
    return ' | heap ' + Math.round(m.usedJSHeapSize / 1e6) + ' MB';
  };

  addEventListener('error', (e) => note('ERROR ' + (e.message || e.error) + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0)));
  addEventListener('unhandledrejection', (e) => note('REJECTION ' + ((e.reason && e.reason.message) || e.reason)));
  addEventListener('pagehide', () => write(true));
  document.addEventListener('visibilitychange', () => write(document.hidden));

  const ua = navigator.userAgent, device = (ua.match(/(iPhone|iPad|Android [\d.]+|Macintosh|Windows|Linux|CrOS)[^;)]*/) || ['?'])[0];
  const engine = (ua.match(/(CriOS|FxiOS|EdgiOS|Chrome|Firefox|Version)\/[\d.]+/) || [''])[0];
  note('page ' + device + ' ' + engine + ' | screen ' + screen.width + 'x' + screen.height + ' @' + (globalThis.devicePixelRatio || 1)
    + ' | cores ' + (navigator.hardwareConcurrency || '?') + ' | deviceMemory ' + (navigator.deviceMemory || 'not exposed')
    + (previous ? ' | previous visit cut short at: ' + previous.last.replace(/^[\d.]+ s {2}/, '') : ''));

  const diag = {
    previous,
    /** Add a line. */
    note,
    /** Add a line for a loading step, with the JavaScript heap where the browser exposes it. */
    step(label) { return note(label + heap()); },
    /** Record the tier of this visit, so that the next one knows what was already tried. */
    tier(name) { tierName = String(name); note('tier ' + tierName); },
    /** Mark a clean end yourself (not needed for normal navigation). */
    done() { write(true); },
    /** The lines of this visit. */
    get lines() { return lines.slice(); },
    onLine(f) { listeners.add(f); return () => listeners.delete(f); },
    /** Both traces as one text, for a copy button or a bug report. */
    text() { return (previous ? '--- previous visit (cut short) ---\n' + previous.lines.join('\n') + '\n' : '') + '--- this visit ---\n' + lines.join('\n'); },

    /** Add a small "the previous visit was cut short" panel to parent. Returns the element, or null. */
    mount(parent) {
      if (!previous || !parent) return null;
      const box = document.createElement('details'); box.className = 'diag-previous';
      box.style.cssText = 'margin-top:14px;font:12px/1.45 system-ui,sans-serif;text-align:left';
      const sum = document.createElement('summary'); sum.textContent = labels.summary; sum.style.cssText = 'cursor:pointer;text-align:center;min-height:32px';
      const pre = document.createElement('pre'); pre.textContent = previous.lines.slice(-14).join('\n');
      pre.style.cssText = 'margin:8px 0;padding:8px 10px;max-height:38vh;overflow:auto;white-space:pre-wrap;word-break:break-word;'
        + 'background:rgba(0,0,0,.6);color:#f2efe6;border-radius:4px;font:11px/1.4 ui-monospace,Menlo,monospace;user-select:text;-webkit-user-select:text';
      const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = labels.copy;
      copy.style.cssText = 'min-height:36px;padding:0 16px;font:600 13px system-ui,sans-serif';
      copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(diag.text()); copy.textContent = labels.copied; } catch { /* select by hand */ } });
      box.append(sum, pre, copy); parent.appendChild(box);
      return box;
    },

    /**
     * Live numbers on the device itself. Shown only when the URL has ?diag (or force: true).
     * game: { renderer, scene } or a function returning them (the scene may not exist yet).
     */
    overlay(game, opts = {}) {
      if (!opts.force && !q.has('diag')) return null;
      const el = document.createElement('pre'); el.id = 'diag-overlay';
      el.style.cssText = 'position:fixed;left:calc(6px + env(safe-area-inset-left));top:calc(6px + env(safe-area-inset-top));z-index:2147483001;margin:0;'
        + 'padding:6px 8px;max-width:min(92vw,460px);max-height:70vh;overflow:auto;white-space:pre-wrap;word-break:break-word;pointer-events:auto;'
        + 'background:rgba(0,0,0,.72);color:#d8f5d0;border-radius:4px;font:10px/1.35 ui-monospace,Menlo,monospace;user-select:text;-webkit-user-select:text';
      document.body.appendChild(el);
      let frames = 0, t0 = performance.now(), fps = 0, tex = null, texAt = -1e9, small = false, raf = 0;
      el.addEventListener('click', () => { small = !small; draw(); });
      const get = () => (typeof game === 'function' ? game() : game) || {};
      const draw = () => {
        const { renderer, scene } = get(), now = performance.now();
        if (scene && now - texAt > 5000) { texAt = now; try { tex = sceneTextureMemory(scene); } catch { tex = null; } }
        const out = ['fps ' + fps + (globalThis.__quality ? ' | tier ' + globalThis.__quality.name + (globalThis.__quality.safe ? ' (safe)' : '') : '')];
        if (renderer) {
          const c = renderer.domElement, i = renderer.info || {};
          out[0] += ' | ratio ' + renderer.getPixelRatio() + ' | canvas ' + c.width + 'x' + c.height;
          if (i.render) out.push('calls ' + i.render.calls + ' | triangles ' + i.render.triangles + ' | geometries ' + i.memory.geometries + ' | textures ' + i.memory.textures);
        }
        if (tex) out.push('textures in scene ~' + tex.mb + ' MB (' + tex.textures + ')' + (tex.top[0] ? ', largest ' + tex.top[0].size + ' ' + tex.top[0].mb + ' MB ' + tex.top[0].name : ''));
        const m = performance.memory; if (m) out.push('js heap ' + Math.round(m.usedJSHeapSize / 1e6) + ' MB (Chromium only)');
        if (!small) { out.push('--- tap to fold ---'); if (previous) out.push('PREVIOUS VISIT CUT SHORT at: ' + previous.last); out.push(...lines.slice(-8)); }
        el.textContent = out.join('\n');
      };
      const tick = () => {
        raf = requestAnimationFrame(tick); frames++;
        const now = performance.now();
        if (now - t0 >= 1000) { fps = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now; draw(); }
      };
      draw(); tick();
      return { el, refresh: draw, remove() { cancelAnimationFrame(raf); el.remove(); } };
    },
  };
  return diag;
}
