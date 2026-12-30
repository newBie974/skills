// cdp.mjs — drive the system Chrome over the DevTools protocol. No dependency, Node 22+.
//
//   import { launch } from './cdp.mjs';
//   const page = await launch({ width: 1280, height: 720 });      // or { phone: true }
//   try {
//     await page.goto('http://localhost:5173/?auto');
//     await page.ready();                                         // automation contract if offered, else load + 2 frames
//     await page.screenshot('captures/home.jpg');
//     console.log(page.errors);                                   // console errors, exceptions, failed requests, crashes
//   } finally { await page.close(); }                             // kills the browser, removes its throwaway profile
//
// Run `node cdp.mjs --help` for the full API, `node cdp.mjs --check` to test this machine.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import zlib from 'node:zlib';

export const sleep = (seconds) => new Promise((ok) => setTimeout(ok, seconds * 1000));

/** Every profile folder starts with this, so leftovers can be found: `pgrep -fl hgq-chrome-`. */
export const PROFILE_PREFIX = 'hgq-chrome-';

/** Named viewports. `phone` is portrait; pass { phone: 'landscape' } for the other one. */
export const PROFILES = {
  desktop: { width: 1280, height: 720, dpr: 1, phone: false },
  phone: { width: 390, height: 844, dpr: 2, phone: true },
  'phone-landscape': { width: 844, height: 390, dpr: 2, phone: true },
};

// ---------------------------------------------------------------- finding and starting the browser

export function findChrome() {
  const fromEnv = process.env.CHROME;
  if (fromEnv) {
    if (existsSync(fromEnv)) return fromEnv;
    throw new Error(`CHROME is set to "${fromEnv}" but no such file exists.`);
  }
  const candidates = [];
  if (platform() === 'darwin') {
    for (const root of ['/Applications', join(homedir(), 'Applications')])
      for (const app of ['Google Chrome', 'Chromium', 'Google Chrome Canary', 'Microsoft Edge', 'Brave Browser'])
        candidates.push(`${root}/${app}.app/Contents/MacOS/${app}`);
  } else if (platform() === 'win32') {
    for (const root of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean))
      for (const rel of ['Google/Chrome/Application/chrome.exe', 'Chromium/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'])
        candidates.push(join(root, rel));
  } else {
    const dirs = [...(process.env.PATH || '').split(':').filter(Boolean), '/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/google/chrome'];
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'])
      for (const dir of dirs) candidates.push(join(dir, name));
  }
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error('No Chrome, Chromium, Edge or Brave found. Install one, or set CHROME=/path/to/the/binary.');
  return found;
}

const portIsFree = (port) => new Promise((ok) => {
  const probe = net.createServer();
  probe.once('error', () => ok(false));
  probe.listen(port, '127.0.0.1', () => probe.close(() => ok(true)));
});

/** "9222" → [9222], "9420-9429" → [9420 … 9429], 0 → [0] (Chrome picks). */
function portCandidates(spec) {
  const s = String(spec ?? process.env.CDP_PORT ?? '9222-9321');
  const m = s.match(/^(\d+)(?:-(\d+))?$/);
  if (!m) throw new Error(`Bad port "${s}": expected a number or a range such as 9222-9321.`);
  const from = +m[1], to = m[2] ? +m[2] : from, list = [];
  for (let p = from; p <= to; p++) list.push(p);
  return list;
}

// Browsers started by this process. They are killed on exit, on Ctrl-C and on kill: a script that dies
// in the middle must not leave a browser rendering 3D in the background.
const live = new Set();
function drop(b) {
  try { b.child.kill('SIGKILL'); } catch { /* already gone */ }
  try { rmSync(b.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* best effort */ }
  live.delete(b);
}
const reap = () => { for (const b of [...live]) drop(b); };
let hooked = false;
function hookExit() {
  if (hooked) return;
  hooked = true;
  process.once('exit', reap);
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(sig, () => { reap(); process.exit(code); });
}

/** Starts Chrome and resolves with its DevTools endpoint, read from the browser's own stderr. */
function startChrome(chrome, args, seconds) {
  const dir = mkdtempSync(join(tmpdir(), PROFILE_PREFIX));
  const child = spawn(chrome, [...args, '--user-data-dir=' + dir, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const entry = { child, dir };
  live.add(entry);
  return new Promise((ok, no) => {
    let log = '';
    let found = false;
    const fail = (why) => {
      clearTimeout(timer);
      drop(entry);
      no(new Error(`${why}\n  binary: ${chrome}\n  last output: ${log.trim().split('\n').slice(-4).join(' | ').slice(0, 600) || '(none)'}`));
    };
    const timer = setTimeout(() => fail(`Chrome did not open its DevTools port within ${seconds} s.`), seconds * 1000);
    child.once('error', (e) => fail(`Chrome could not be started: ${e.message}`));
    child.once('exit', (code) => fail(`Chrome exited at once (code ${code}).`));
    child.stderr.on('data', (chunk) => {              // keep reading for the whole life of the browser, or it blocks on a full pipe
      if (found) return;
      if (log.length < 20000) log += chunk;
      const m = log.match(/DevTools listening on ws:\/\/(\S+?)\/devtools\/browser\//);
      if (m) { found = true; clearTimeout(timer); child.removeAllListeners('exit'); ok({ child, dir, entry, hostPort: m[1] }); }
    });
  });
}

// ---------------------------------------------------------------- a tiny PNG reader (for pixels())

function decodePng(buf) {
  let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), name = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (name === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    p += 12 + len;
  }
  if (depth !== 8 || interlace || (type !== 2 && type !== 6)) throw new Error('Unsupported PNG variant.');
  const bpp = type === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0, b = y ? out[dst + x - stride] : 0, c = x >= bpp && y ? out[dst + x - stride - bpp] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}

/** Mean absolute difference between two pixels() results, 0 (identical) to 255. */
export function pixelDiff(a, b) {
  if (!a || !b || a.luma.length !== b.luma.length) return 255;
  let sum = 0;
  for (let i = 0; i < a.luma.length; i++) sum += Math.abs(a.luma[i] - b.luma[i]);
  return +(sum / a.luma.length).toFixed(2);
}

// ---------------------------------------------------------------- keys

const NAMED_KEYS = {
  Space: [' ', 32], Enter: ['Enter', 13], Tab: ['Tab', 9], Escape: ['Escape', 27], Backspace: ['Backspace', 8],
  ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40],
  ShiftLeft: ['Shift', 16], ShiftRight: ['Shift', 16], ControlLeft: ['Control', 17], ControlRight: ['Control', 17],
  AltLeft: ['Alt', 18], AltRight: ['Alt', 18], MetaLeft: ['Meta', 91],
};
const MODIFIER_BIT = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** Physical key code ("KeyW", "Space", "ArrowUp", "Digit1") → what the DevTools protocol needs. */
function keyInfo(code) {
  if (NAMED_KEYS[code]) return { code, key: NAMED_KEYS[code][0], vk: NAMED_KEYS[code][1] };
  let m = code.match(/^Key([A-Z])$/);
  if (m) return { code, key: m[1].toLowerCase(), vk: m[1].charCodeAt(0) };
  m = code.match(/^Digit(\d)$/);
  if (m) return { code, key: m[1], vk: 48 + +m[1] };
  m = code.match(/^F(\d{1,2})$/);
  if (m) return { code, key: code, vk: 111 + +m[1] };
  throw new Error(`Unknown key code "${code}". Use physical codes such as KeyW, Space, ArrowUp, ShiftLeft, Digit1, Escape.`);
}

// ---------------------------------------------------------------- launch

/**
 * Starts a headless browser with a throwaway profile and returns a page to drive.
 * Options: width, height, dpr, phone (true | 'portrait' | 'landscape'), profile ('desktop' | 'phone' | 'phone-landscape'),
 * port (number or "from-to", default env CDP_PORT or 9222-9321), chrome (binary path), headless (default true),
 * software (force software WebGL), args (extra Chrome flags; env CHROME_ARGS is appended too), startTimeout (s), commandTimeout (s).
 */
export async function launch(opts = {}) {
  hookExit();
  const chrome = opts.chrome || findChrome();
  const base = opts.profile ? PROFILES[opts.profile] : opts.phone ? PROFILES[opts.phone === 'landscape' ? 'phone-landscape' : 'phone'] : PROFILES.desktop;
  if (!base) throw new Error(`Unknown profile "${opts.profile}". Known: ${Object.keys(PROFILES).join(', ')}.`);
  const view = { width: opts.width ?? base.width, height: opts.height ?? base.height, dpr: opts.dpr ?? base.dpr, phone: !!(opts.phone ?? base.phone) };
  const commandTimeout = opts.commandTimeout ?? 30;

  const flags = [
    ...(opts.headless === false ? [] : ['--headless=new']),
    `--window-size=${view.width},${view.height}`,
    '--no-first-run', '--no-default-browser-check',
    '--password-store=basic', '--use-mock-keychain',            // never ask for the OS keychain
    '--mute-audio',                                             // the game's sound must not play on the machine under test
    '--autoplay-policy=no-user-gesture-required',               // audio code runs without a real finger, so its errors show up
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...(opts.software ? ['--disable-gpu', '--enable-unsafe-swiftshader'] : []),
    ...(opts.args || []),
    ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(/\s+/).filter(Boolean) : []),
  ];

  let started = null, lastError = null;
  for (const port of portCandidates(opts.port)) {
    if (port !== 0 && !(await portIsFree(port))) continue;
    try { started = await startChrome(chrome, [...flags, '--remote-debugging-port=' + port], opts.startTimeout ?? 30); break; }
    catch (e) { lastError = e; if (!/DevTools port/.test(e.message)) break; }       // only a port problem is worth another port
  }
  if (!started) throw lastError || new Error(`No free DevTools port in "${opts.port ?? process.env.CDP_PORT ?? '9222-9321'}".`);
  const { child, dir, entry, hostPort } = started;

  // ---- connect to the first tab of *our* browser (the endpoint came from its own stderr)
  let ws;
  try {
    let target = null;
    for (let k = 0; k < 40 && !target; k++) {
      const list = await fetch(`http://${hostPort}/json/list`).then((r) => r.json()).catch(() => []);
      target = list.find((t) => t.type === 'page');
      if (!target) await sleep(0.25);
    }
    if (!target) throw new Error('Chrome started but exposes no page to drive.');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Could not connect to the DevTools socket.')); });
  } catch (e) { drop(entry); throw e; }

  let nextId = 0, closed = false;
  const pending = new Map(), listeners = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const p = pending.get(d.id);
      if (!p) return;
      pending.delete(d.id); clearTimeout(p.timer);
      if (d.error) p.no(new Error(`${p.method}: ${d.error.message}`)); else p.ok(d.result);
    } else for (const l of listeners) l(d);
  };
  ws.onclose = () => { closed = true; for (const p of pending.values()) { clearTimeout(p.timer); p.no(new Error(`${p.method}: the browser went away.`)); } pending.clear(); };

  /** Raw DevTools protocol call, for anything this file does not wrap. */
  const send = (method, params = {}, seconds = commandTimeout) => new Promise((ok, no) => {
    if (closed) return no(new Error(`${method}: the browser is closed.`));
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); no(new Error(`${method}: no answer in ${seconds} s (the page is busy or frozen).`)); }, seconds * 1000);
    pending.set(id, { ok, no, method, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  /** Resolves with the event's params, or null after `seconds`. `.cancel()` gives up at once. */
  const once = (event, seconds) => {
    let done;
    const l = (d) => { if (d.method === event) done(d.params || {}); };
    const promise = new Promise((ok) => { done = (v) => { listeners.delete(l); clearTimeout(t); ok(v); }; });
    const t = setTimeout(() => done(null), seconds * 1000);
    listeners.add(l);
    promise.cancel = () => done(null);
    return promise;
  };

  // ---- collect what goes wrong on the page
  const errors = [], messages = [];
  const oneLine = (s) => String(s).split('\n').slice(0, 2).map((l) => l.trim()).join(' ').slice(0, 400);      // message + first stack frame
  const text = (args) => args.map((a) => a.value ?? a.description ?? a.unserializableValue ?? '').join(' ');
  listeners.add((d) => {
    if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errors.push(oneLine('exception: ' + (x.exception?.description || x.text))); }
    else if (d.method === 'Runtime.consoleAPICalled') {
      const line = oneLine(text(d.params.args));
      if (messages.length < 500) messages.push(d.params.type + ': ' + line);
      if (d.params.type === 'error' || d.params.type === 'assert') errors.push('console: ' + line);
    } else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') {
      const e = d.params.entry;
      if (!/favicon\.ico/.test(e.url || '')) errors.push(`${e.source}: ${e.text}${e.url ? ' ' + e.url : ''}`.slice(0, 400));     // a missing favicon is not a game bug
    } else if (d.method === 'Inspector.targetCrashed') errors.push('crash: the page crashed (renderer process gone, often out of memory)');
    else if (d.method === 'Page.javascriptDialogOpening') {          // alert() and friends freeze the page until answered
      if (messages.length < 500) messages.push(`dialog (${d.params.type}): ${d.params.message}`.slice(0, 400));
      send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    }
  });

  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable'); await send('Inspector.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: view.dpr, mobile: view.phone });
  if (view.phone) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const version = await send('Browser.getVersion').catch(() => null);
    const major = version?.product?.match(/\/(\d+)/)?.[1] || '120';
    await send('Emulation.setUserAgentOverride', { userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`, platform: 'Linux armv81' });
  }
  // A lost WebGL context is silent by default; make it an error on every page loaded from now on.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);` });

  const asExpression = (code, args) => (typeof code === 'function' ? `(${code})(${args.map((a) => JSON.stringify(a)).join(', ')})` : String(code));
  const evaluate = async (code, ...args) => {
    const r = await send('Runtime.evaluate', { expression: asExpression(code, args), awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('page threw: ' + oneLine(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  };

  // What kind of WebGL this browser gives: asked once on the blank start page, so the page under test is not touched.
  const gpu = await evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return { webgl: false, renderer: 'none', software: null };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl: true, renderer, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer) };
  }).catch(() => ({ webgl: false, renderer: 'unknown', software: null }));

  const modifiers = new Set();
  const modifierBits = () => [...modifiers].reduce((n, k) => n | MODIFIER_BIT[k], 0);

  /** Selector or [x, y] → viewport point (CSS px). Scrolls the element into view. Null when nothing matches. */
  const point = async (target) => {
    if (Array.isArray(target)) return { x: target[0], y: target[1], covered: null };
    return evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '');
      return { x, y, covered: !hit ? 'nothing (outside the viewport or not displayed)' : hit === el || el.contains(hit) || hit.contains(el) ? null : name(hit) };
    }, target);
  };
  const aim = async (target, what, force) => {
    const p = await point(target);
    if (!p) return null;
    if (p.covered && !force) throw new Error(`cannot ${what} "${target}": it is covered by ${p.covered}`);
    return p;
  };

  const page = {
    view, gpu, errors, messages, send, sleep,
    /** PID of the browser this page belongs to. */
    pid: child.pid,
    /** Listen to raw DevTools events: on((event) => …) returns a function that stops listening. */
    on(listener) { listeners.add(listener); return () => listeners.delete(listener); },

    /** Loads a URL. Throws when the server does not answer. Resolves at the load event, or after `timeout` seconds. */
    async goto(url, { timeout = 60 } = {}) {
      const loaded = once('Page.loadEventFired', timeout);
      const r = await send('Page.navigate', { url }, timeout).catch((e) => { loaded.cancel(); throw e; });
      if (r.errorText) loaded.cancel();
      if (r.errorText) throw new Error(`cannot open ${url}: ${r.errorText}${/REFUSED/.test(r.errorText) ? ' (is the server running on that port?)' : ''}`);
      return { loaded: (await loaded) !== null };
    },

    /** Runs JS in the page and returns its value. Pass a string, or a function plus JSON arguments: eval((a, b) => a + b, 1, 2). */
    eval: evaluate,

    /** Polls until the expression is truthy. Returns that value, or false after `timeout` seconds. */
    async waitFor(code, timeout = 30, ...args) {
      const end = Date.now() + timeout * 1000;
      for (;;) {
        const v = await evaluate(code, ...args).catch(() => false);
        if (v) return v;
        if (Date.now() > end) return false;
        await sleep(0.25);
      }
    },

    /**
     * Waits until the page can be captured. With the automation contract (window.__game.ready) it waits for the first
     * rendered frame of the game; otherwise for the load event plus two animation frames.
     * `contract`: 'auto' (use it if window.__game shows up within `grace` seconds), true (require it), false (ignore it).
     * Returns { ok, how: 'contract' | 'load', seconds, note? }.
     */
    async ready({ timeout = 120, grace = 2, contract = 'auto' } = {}) {
      const t0 = Date.now(), spent = () => +((Date.now() - t0) / 1000).toFixed(1);
      let note = null;
      const complete = await page.waitFor('document.readyState === "complete"', timeout);
      if (contract !== false) {
        const offered = await page.waitFor('typeof window.__game === "object" && window.__game !== null', contract === true ? timeout : grace);
        const flagged = offered && (await evaluate('"ready" in window.__game').catch(() => false));
        if (flagged) return { ok: !!(await page.waitFor('window.__game.ready === true', Math.max(1, timeout - spent()))), how: 'contract', seconds: spent() };
        if (contract === true) return { ok: false, how: 'contract', seconds: spent(), note: offered ? 'window.__game exists but has no "ready" flag' : 'window.__game never appeared' };
        if (offered) note = 'window.__game exists but has no "ready" flag: readiness is yours to define (a --wait expression)';
      }
      await evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))').catch(() => {});
      return { ok: !!complete, how: 'load', seconds: spent(), ...(note ? { note } : {}) };
    },

    /**
     * Saves what a user would see (page, canvas, HUD, overlays) to `file` (.jpg or .png).
     * Options: quality (JPEG, default 82), clip { x, y, width, height } in CSS px, element (selector), full (whole scrollable page).
     */
    async screenshot(file, { quality = 82, clip, element, full = false } = {}) {
      const params = /\.png$/i.test(file) ? { format: 'png' } : { format: 'jpeg', quality };
      if (element) {
        const r = await evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height }; }, element);
        if (!r) throw new Error(`screenshot: no element matches "${element}"`);
        clip = r;
      }
      if (full && !clip) { const m = await send('Page.getLayoutMetrics'); clip = { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height }; }
      if (clip) { params.clip = { scale: 1, ...clip }; params.captureBeyondViewport = true; }
      const { data } = await send('Page.captureScreenshot', params, 90);
      const bytes = Buffer.from(data, 'base64');
      mkdirSync(dirname(file) || '.', { recursive: true });
      writeFileSync(file, bytes);
      return { file, bytes: bytes.length };
    },

    /**
     * A small greyscale copy of the viewport, to assert on pictures without opening them:
     * { w, h, mean, sd, luma }. sd under ~3 means a uniform image (blank canvas, plain loading screen).
     * Compare two of them with pixelDiff(a, b) to prove that an action changed what is on screen.
     * `region` = [x, y, width, height] in CSS pixels limits it to a part of the screen: on a scene that moves
     * by itself, watch a part that only your action can change.
     */
    async pixels(width = 96, region = null) {
      const { w: vw, h: vh } = await evaluate('({ w: innerWidth, h: innerHeight })');
      const [x, y, rw, rh] = region || [0, 0, vw, vh];
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x, y, width: rw, height: rh, scale: width / (rw * view.dpr) } }, 90);
      const png = decodePng(Buffer.from(data, 'base64')), n = png.w * png.h, luma = new Uint8Array(n);
      let sum = 0, sq = 0;
      for (let i = 0; i < n; i++) { const o = i * png.bpp, v = Math.round(0.299 * png.data[o] + 0.587 * png.data[o + 1] + 0.114 * png.data[o + 2]); luma[i] = v; sum += v; sq += v * v; }
      const mean = sum / n;
      return { w: png.w, h: png.h, mean: +mean.toFixed(1), sd: +Math.sqrt(Math.max(0, sq / n - mean * mean)).toFixed(1), luma };
    },

    /** What is on top at the centre of the viewport, e.g. "canvas#c" or "div#start". Tells a game capture from a menu capture. */
    async front() {
      return evaluate(() => {
        const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '') : 'nothing';
      });
    },

    // ---- keyboard: physical key codes, so the same test passes on QWERTY and AZERTY.
    // No nativeVirtualKeyCode on purpose: on macOS a rawKeyDown carrying one turned the page "hidden" and froze its frames.
    async keyDown(code) {
      const k = keyInfo(code);
      if (MODIFIER_BIT[k.key]) modifiers.add(k.key);
      const key = modifiers.has('Shift') && k.key.length === 1 ? k.key.toUpperCase() : k.key;
      await send('Input.dispatchKeyEvent', { type: key.length === 1 ? 'keyDown' : 'rawKeyDown', code: k.code, key, windowsVirtualKeyCode: k.vk, modifiers: modifierBits(), ...(key.length === 1 ? { text: key } : {}) });
    },
    async keyUp(code) {
      const k = keyInfo(code);
      modifiers.delete(k.key);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, modifiers: modifierBits() });
    },
    /** Press and release. `hold` seconds between the two (movement keys need time to act). */
    async key(code, hold = 0.08) { await page.keyDown(code); await sleep(hold); await page.keyUp(code); await sleep(0.1); },
    /** Types text into the focused field. */
    async type(string) { await send('Input.insertText', { text: String(string) }); },

    // ---- mouse: a real click at the centre of the element, so a button hidden under an overlay fails like it would for a user
    /** Returns false when the selector matches nothing; throws when the element is covered (unless force). */
    async click(target, { force = false } = {}) {
      if (force && !Array.isArray(target)) return evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; e.click(); return true; }, target);
      const p = await aim(target, 'click', force);
      if (!p) return false;
      const at = { x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: modifierBits() };
      await send('Input.dispatchMouseEvent', { ...at, type: 'mouseMoved', button: 'none' });
      await send('Input.dispatchMouseEvent', { ...at, type: 'mousePressed' });
      await send('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased' });
      return true;
    },
    /** Mouse drag between two targets, in `steps` moves over `seconds`. */
    async drag(from, to, { steps = 10, seconds = 0.3 } = {}) {
      const a = await aim(from, 'drag from', true), b = await aim(to, 'drag to', true);
      if (!a || !b) return false;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y, button: 'none' });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1 });
      for (let k = 1; k <= steps; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * k / steps, y: a.y + (b.y - a.y) * k / steps, button: 'left', buttons: 1 }); await sleep(seconds / steps); }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
      return true;
    },
    /** Mouse wheel at a point or element (positive deltaY scrolls down / zooms out in most viewers). */
    async wheel(target, deltaY) {
      const p = await aim(target, 'wheel over', true);
      if (!p) return false;
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY });
      return true;
    },

    // ---- touch (phone profiles only)
    /** Raw touch event: type 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points [[x, y], …] (empty to lift every finger). */
    async touch(type, points = []) {
      if (!view.phone) throw new Error('touch needs a phone profile: launch({ phone: true }).');
      await send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })) });
    },
    /** Finger tap. Returns false when the selector matches nothing; throws when the element is covered (unless force). */
    async tap(target, { force = false, hold = 0.05 } = {}) {
      const p = await aim(target, 'tap', force);
      if (!p) return false;
      await page.touch('touchStart', [[p.x, p.y]]); await sleep(hold); await page.touch('touchEnd', []); await sleep(0.1);
      return true;
    },
    /** The pointer a user of this profile has: a finger tap on phone profiles, a mouse click elsewhere. Same return and options as those. */
    press(target, options) { return view.phone ? page.tap(target, options) : page.click(target, options); },
    /** One finger from A to B in `steps` moves over `seconds`, then held `hold` seconds before lifting (virtual sticks need the hold). */
    async swipe(from, to, { steps = 8, seconds = 0.3, hold = 0 } = {}) {
      const a = await aim(from, 'swipe from', true), b = await aim(to, 'swipe to', true);
      if (!a || !b) return false;
      await page.touch('touchStart', [[a.x, a.y]]);
      for (let k = 1; k <= steps; k++) { await page.touch('touchMove', [[a.x + (b.x - a.x) * k / steps, a.y + (b.y - a.y) * k / steps]]); await sleep(seconds / steps); }
      await sleep(hold);
      await page.touch('touchEnd', []);
      return true;
    },

    /** Runs code in every page loaded from now on, before the page's own scripts (instrumentation, fake clocks…). Same forms as eval. */
    async inject(code, ...args) { await send('Page.addScriptToEvaluateOnNewDocument', { source: asExpression(code, args) }); },

    /** Page errors without duplicates. */
    uniqueErrors() { return [...new Set(errors)]; },

    /** Stops the browser this page belongs to and deletes its profile folder. Safe to call twice. */
    async close() {
      if (!live.has(entry)) return;
      live.delete(entry);
      try { ws.close(); } catch { /* already closed */ }
      if (child.exitCode === null && child.signalCode === null) {
        const gone = new Promise((ok) => child.once('exit', ok));
        child.kill();
        const hard = setTimeout(() => child.kill('SIGKILL'), 4000);
        await gone;
        clearTimeout(hard);
      }
      for (let k = 0; k < 5; k++) {              // helpers may still be writing for an instant
        try { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); break; } catch { await sleep(0.3); }
      }
    },
  };
  return page;
}

// ---------------------------------------------------------------- leftovers

/**
 * Browsers and profile folders that a run of this file left behind (only a `kill -9` of the script, or a crash
 * of Node itself, can cause that). Returns { browsers: [{ pid, age, dir }], folders: [dir] }; null on Windows.
 */
export function leftovers() {
  if (platform() === 'win32') return null;
  const lines = execFileSync('ps', ['-Ao', 'pid=,etime=,command='], { encoding: 'utf8', maxBuffer: 64e6 }).split('\n');
  const browsers = lines.filter((l) => l.includes('--user-data-dir=') && l.includes(PROFILE_PREFIX) && !l.includes('--type='))
    .map((l) => { const m = l.trim().match(/^(\d+)\s+(\S+)\s/); return { pid: +m[1], age: m[2], dir: l.match(/--user-data-dir=(\S+)/)?.[1] }; });
  const used = new Set(browsers.map((b) => b.dir));
  const folders = readdirSync(tmpdir()).filter((n) => n.startsWith(PROFILE_PREFIX)).map((n) => join(tmpdir(), n)).filter((d) => !used.has(d));
  return { browsers, folders };
}

// ---------------------------------------------------------------- command line: help and self-check

const HELP = `cdp.mjs — drive the system Chrome over the DevTools protocol (library, no dependency, Node 22+)

  node cdp.mjs --check [--software] [--port N|A-B]   start a browser, report what it is, close it
  node cdp.mjs --leftovers                           list browsers and profile folders left behind by a killed run
  node cdp.mjs --help

  import { launch, findChrome, pixelDiff, sleep, PROFILES } from './cdp.mjs';
  const page = await launch({ width, height, dpr, phone, profile, port, chrome, headless, software, args });

  page.view                       { width, height, dpr, phone }: the viewport, to compute points and regions that hold on every profile
  page.goto(url)                  load; throws when the server does not answer
  page.ready({ timeout, contract })  wait for window.__game.ready when offered, else load + 2 frames -> { ok, how, seconds }
                                  contract: true requires the hooks, false ignores them; by default a page without hooks
                                  costs 2 s here, the time left for window.__game to show up
  page.waitFor(code, seconds)     poll until truthy -> value, or false on timeout
  page.eval(code, ...args)        run JS in the page (string, or function + JSON args) -> value
  page.screenshot(file, { quality, clip, element, full })
  page.pixels(96, [x, y, w, h])   small greyscale copy of the screen, or of a region (CSS px) -> { mean, sd, luma }; pixelDiff(a, b) compares two
                                  it reads what is in front: check front() first, a menu over the game has pixels too
  page.front()                    topmost element at the centre of the screen ("canvas#c", "div#start")
  page.key(code, hold) / keyDown / keyUp / type(text)        physical codes: KeyW, Space, ArrowUp, ShiftLeft
  page.press(target)              what a user of the profile does: a finger tap on phone profiles, a mouse click elsewhere
  page.click(target) / drag(a, b) / wheel(target, deltaY)    mouse; target = CSS selector or [x, y] in CSS px
  page.tap(target) / swipe(a, b, { hold }) / touch(type, points)    finger, phone profiles only
                                  press, click and tap return false when nothing matches and throw when the element is covered
  page.errors / uniqueErrors() / messages                    console errors, exceptions, failed requests, crash, lost WebGL context
  page.gpu                        { webgl, renderer, software }
  page.send(method, params)       raw DevTools protocol;  page.inject(code)  run before the scripts of every page loaded next
  page.close()                    kill the browser, delete its profile

  Environment: CHROME (binary path), CDP_PORT (port or range, default 9222-9321), CHROME_ARGS (extra flags).
  Every browser started here is killed when the script ends, fails, or receives Ctrl-C or kill.
  Only kill -9 leaves one behind: node cdp.mjs --leftovers shows it.`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  if (argv.includes('--leftovers')) {
    const found = leftovers();
    if (!found) { console.log('Not available on Windows: look for chrome.exe with "' + PROFILE_PREFIX + '" in its command line in Task Manager.'); process.exit(0); }
    for (const b of found.browsers) console.log(`browser  pid ${b.pid}  running for ${b.age}  profile ${b.dir}`);
    for (const d of found.folders) console.log(`folder   ${d}  (no browser uses it: delete it)`);
    if (!found.browsers.length && !found.folders.length) console.log('Nothing left behind.');
    else if (found.browsers.length) console.log('Stop only the ones you started (kill <pid>): a run in progress, yours or another agent\'s, is listed here too.');
    process.exit(0);
  }
  const unknown = argv.filter((a, i) => !['--check', '--software', '--port', '--help', '-h'].includes(a) && argv[i - 1] !== '--port');
  if (unknown.length) { console.error(`cdp.mjs: unknown argument ${unknown[0]}\nRun with --help for the options.`); process.exit(2); }
  if (!argv.includes('--check') || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(0); }
  try {
    const i = argv.indexOf('--port');
    const page = await launch({ port: i >= 0 ? argv[i + 1] : undefined, software: argv.includes('--software') });
    const version = await page.send('Browser.getVersion');
    console.log(`browser   ${version.product}  (${findChrome()})`);
    console.log(`webgl     ${page.gpu.webgl ? page.gpu.renderer : 'NOT AVAILABLE (no usable GPU? run again with --software)'}`);
    console.log(`rendering ${page.gpu.software === null ? 'unknown' : page.gpu.software ? 'SOFTWARE: pictures are valid, frame rates are not' : 'hardware (GPU)'}`);
    await page.close();
    console.log('OK        browser started, driven and closed');
  } catch (e) { console.error('FAIL      ' + e.message); process.exit(1); }
}
