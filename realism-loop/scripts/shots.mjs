#!/usr/bin/env node
// shots.mjs — shoot the frozen viewpoints of one realism round, through the Chrome already on the machine
// (DevTools protocol, headless, throwaway profile). No dependency, Node 22+.
//
// Same viewpoints every round is the point: a before/after pair is only a proof when the two frames match.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import net from 'node:net';
import { acquireLock, releaseLock, machineState } from './loadguard.mjs';

const HELP = `shots.mjs — capture every frozen viewpoint of a 3D web scene, with the numbers a verifier needs

  node shots.mjs '<url>' --views realism/views.json --round 0
      -> captures/realism/round-0/<name>.jpg and captures/realism/round-0/manifest.json

  Always quote the URL. Run it from the project, so captures/ lands there.

Viewpoints file: a JSON array. Each view has a "name" and one way of placing the camera:
  "pos": [x, y, z], "look": [x, y, z]   free camera (optional "fov" in degrees). Uses window.__game.view(...) when the
                                        game offers it; otherwise renders once with the game's own renderer and scene
                                        (window.__game.renderer / scene / camera): no HUD, and no post-processing unless
                                        the game exposes window.__game.composer.
  "at": [x, z, heading]                 the player's own camera, after window.__game.player.place(x, z, heading)
  "url": "?auto&at=12,4,0"              a query string (or a full URL) loaded for this view: works with any page
  Optional on any view: "subject" (what must be in frame), "must": true (the bar is judged on these views),
  "near": [x, z] (move the player there first, so that streamed detail and shadows exist around a far camera),
  "eval": "JS run before the capture", "settle": seconds, "fps": true (measure the frame rate here).

Options
  --round LABEL       names the folder: round-<LABEL> (default 0 = the baseline)
  --out DIR           parent folder (default captures/realism)
  --size WxH          viewport (default 1280x720; larger costs memory and proves nothing more)
  --wait 'JS'         extra readiness condition, evaluated in the page
  --hide 'SELECTOR'   hide these elements in page screenshots (a HUD, a debug panel)
  --settle S          pause before each capture (default 0.8)
  --timeout S         readiness timeout (default 120)
  --fps S             measure frames per second over S seconds at views flagged "fps" (or the first view)
  --who NAME          name used for the live-instance lock (default shots)
  --wait-lock S       how long to wait for the lock (default 900)
  --no-lock           do not take the lock (only when you already hold it yourself)
  --force             run even when the machine is short of memory
  --software          force software WebGL (pictures stay valid, frame rates do not)
  --port N|A-B        DevTools port or range (default: env CDP_PORT, else 9222-9321)
  --chrome PATH       browser binary (default: env CHROME, else found on the system)
  --json              print the manifest instead of text

Exit codes: 0 every view captured, 1 a view failed or the page was not ready, 2 bad usage or no browser,
3 the machine is short of memory (see loadguard.mjs check), 4 the live-instance lock stayed busy.
Read the WARN lines and open the pictures before describing them: the numbers catch blank frames, not ugly ones.`;

const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const usage = (m) => { console.error(`shots.mjs: ${m}\nRun with --help for the options.`); process.exit(2); };

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(argv.length ? 0 : 2); }
const o = { views: null, round: '0', out: 'captures/realism', size: '1280x720', wait: null, hide: null, settle: 0.8, timeout: 120, fps: 0, who: 'shots', waitLock: 900, lock: true, force: false, software: false, port: process.env.CDP_PORT || '9222-9321', chrome: process.env.CHROME || null, json: false };
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], v = () => (i + 1 < argv.length ? argv[++i] : usage(`${a} needs a value`));
  if (a === '--views') o.views = v(); else if (a === '--round') o.round = v(); else if (a === '--out') o.out = v();
  else if (a === '--size') o.size = v(); else if (a === '--wait') o.wait = v(); else if (a === '--hide') o.hide = v();
  else if (a === '--settle') o.settle = +v(); else if (a === '--timeout') o.timeout = +v(); else if (a === '--fps') o.fps = +v();
  else if (a === '--who') o.who = v(); else if (a === '--wait-lock') o.waitLock = +v(); else if (a === '--no-lock') o.lock = false;
  else if (a === '--force') o.force = true; else if (a === '--software') o.software = true; else if (a === '--port') o.port = v();
  else if (a === '--chrome') o.chrome = v(); else if (a === '--json') o.json = true;
  else if (a.startsWith('--')) usage(`unknown option ${a}`); else positional.push(a);
}
const url = positional[0];
if (!url) usage('give the URL of the scene');
if (positional.length > 1) usage(`unexpected argument "${positional[1]}" (an unquoted URL with & in it is cut by the shell)`);
if (!/^(https?|file):/.test(url)) usage(`"${url}" is not a URL (expected http://, https:// or file://)`);
if (!o.views) usage('give --views FILE (see assets/views.example.json)');
const sz = o.size.match(/^(\d+)x(\d+)$/i);
if (!sz) usage('--size expects WxH, for example 1280x720');
const W = +sz[1], H = +sz[2];
if (!/^[\w.-]+$/.test(o.round)) usage('--round expects a short label made of letters, digits, dot, dash');
let views;
try { views = JSON.parse(readFileSync(o.views, 'utf8')); } catch (e) { usage(`cannot read --views ${o.views}: ${e.message}`); }
if (!Array.isArray(views) || !views.length) usage('--views expects a non-empty JSON array');
const names = new Set();
for (const v of views) {
  if (!v || typeof v.name !== 'string' || !/^[\w.-]+$/.test(v.name)) usage('every view needs a "name" made of letters, digits, dot, dash, underscore');
  if (names.has(v.name)) usage(`two views are named "${v.name}"`);
  names.add(v.name);
  const ways = ['pos', 'at', 'url'].filter((k) => v[k] != null);
  if (ways.length !== 1) usage(`view "${v.name}" needs exactly one of "pos" (with "look"), "at" or "url"`);
  if (v.pos && !(Array.isArray(v.pos) && v.pos.length === 3 && Array.isArray(v.look) && v.look.length === 3)) usage(`view "${v.name}": "pos" and "look" are [x, y, z]`);
  if (v.at && !(Array.isArray(v.at) && v.at.length >= 2)) usage(`view "${v.name}": "at" is [x, z, heading]`);
}

const say = (line) => { if (!o.json) console.log(line); };
const dir = join(o.out, 'round-' + o.round);
const manifest = { round: o.round, url, taken: new Date().toISOString(), viewport: { width: W, height: H }, webgl: null, machine: null, ready: null, views: [], fps: null, errors: [], warnings: [] };
const warn = (t) => { manifest.warnings.push(t); say('WARN  ' + t); };
if (W * H > 1280 * 720) warn(`viewport ${W}x${H} is larger than 1280x720: more memory for no better judgement`);

// ---------------------------------------------------------------- load guard
manifest.machine = machineState();
say(`machine ${manifest.machine.verdict}: ${manifest.machine.why}`);
if (manifest.machine.verdict === 'busy' && !o.force) {
  console.error('shots.mjs: the machine is short of memory; not starting a browser. Close live game pages or run later (--force to override).');
  process.exit(3);
}
if (o.lock) {
  let told = false;
  const got = await acquireLock({ who: o.who, pid: process.pid, lease: 3600, wait: o.waitLock, onWait: (h) => { if (!told) { say(`waiting for the live-instance lock held by ${h.who}`); told = true; } } });
  if (!got.ok) { console.error(`shots.mjs: ${got.holder.who} still holds the live-instance lock after ${got.waited} s`); process.exit(4); }
}

// ---------------------------------------------------------------- the browser
function findChrome() {
  if (o.chrome) { if (existsSync(o.chrome)) return o.chrome; throw new Error(`no browser at "${o.chrome}"`); }
  const c = [];
  if (platform() === 'darwin') {
    for (const root of ['/Applications', join(homedir(), 'Applications')])
      for (const app of ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser']) c.push(`${root}/${app}.app/Contents/MacOS/${app}`);
  } else if (platform() === 'win32') {
    for (const root of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean))
      for (const rel of ['Google/Chrome/Application/chrome.exe', 'Chromium/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) c.push(join(root, rel));
  } else {
    for (const d of [...(process.env.PATH || '').split(':').filter(Boolean), '/usr/bin', '/usr/local/bin', '/snap/bin'])
      for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) c.push(join(d, n));
  }
  const found = c.find((p) => existsSync(p));
  if (!found) throw new Error('no Chrome, Chromium, Edge or Brave found; install one or set CHROME=/path/to/binary');
  return found;
}
const portFree = (p) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });

let child = null, profile = null, ws = null;
function cleanup() {
  try { ws?.close(); } catch { /* gone */ }
  try { child?.kill('SIGKILL'); } catch { /* gone */ }
  try { if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* best effort */ }
  if (o.lock) releaseLock({ who: o.who });
  child = null; profile = null;
}
process.once('exit', cleanup);
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(sig, () => { cleanup(); process.exit(code); });

async function startBrowser() {
  const chrome = findChrome();
  const m = String(o.port).match(/^(\d+)(?:-(\d+))?$/);
  if (!m) throw new Error(`bad --port "${o.port}"`);
  let port = null;
  for (let p = +m[1]; p <= +(m[2] || m[1]); p++) if (await portFree(p)) { port = p; break; }
  if (port == null) throw new Error(`no free DevTools port in ${o.port}`);
  profile = mkdtempSync(join(tmpdir(), 'realism-loop-chrome-'));
  const flags = ['--headless=new', `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check', '--password-store=basic', '--use-mock-keychain',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    ...(o.software ? ['--disable-gpu', '--enable-unsafe-swiftshader'] : []), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'];
  child = spawn(chrome, flags, { stdio: ['ignore', 'ignore', 'pipe'] });
  const hostPort = await new Promise((ok, no) => {
    let log = '', done = false;
    const t = setTimeout(() => no(new Error('the browser did not open its DevTools port within 30 s')), 30000);
    child.once('error', (e) => { clearTimeout(t); no(new Error('the browser could not be started: ' + e.message)); });
    child.once('exit', (c) => { if (!done) { clearTimeout(t); no(new Error(`the browser exited at once (code ${c}): ${log.trim().split('\n').slice(-2).join(' | ').slice(0, 300)}`)); } });
    child.stderr.on('data', (d) => { if (done) return; if (log.length < 20000) log += d; const x = log.match(/DevTools listening on ws:\/\/(\S+?)\/devtools\/browser\//); if (x) { done = true; clearTimeout(t); ok(x[1]); } });
  });
  let target = null;
  for (let k = 0; k < 40 && !target; k++) { target = (await fetch(`http://${hostPort}/json/list`).then((r) => r.json()).catch(() => [])).find((t) => t.type === 'page'); if (!target) await sleep(0.25); }
  if (!target) throw new Error('the browser started but exposes no page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not connect to the DevTools socket')); });
  let id = 0; const pending = new Map(), errors = [];
  const one = (s) => String(s).split('\n').slice(0, 2).map((l) => l.trim()).join(' ').slice(0, 300);
  ws.onmessage = (msg) => {
    const d = JSON.parse(msg.data);
    if (d.id) { const p = pending.get(d.id); if (!p) return; pending.delete(d.id); clearTimeout(p.t); if (d.error) p.no(new Error(`${p.method}: ${d.error.message}`)); else p.ok(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(one('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)));
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(one('console: ' + d.params.args.map((a) => a.value ?? a.description ?? '').join(' ')));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error' && !/favicon\.ico/.test(d.params.entry.url || '')) errors.push(one(`${d.params.entry.source}: ${d.params.entry.text} ${d.params.entry.url || ''}`));
    else if (d.method === 'Inspector.targetCrashed') errors.push('crash: the page crashed (often out of memory)');
  };
  const send = (method, params = {}, seconds = 60) => new Promise((ok, no) => {
    const n = ++id, t = setTimeout(() => { pending.delete(n); no(new Error(`${method}: no answer in ${seconds} s (page busy or frozen)`)); }, seconds * 1000);
    pending.set(n, { ok, no, method, t }); ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (code, ...args) => {
    const expression = typeof code === 'function' ? `(${code})(${args.map((a) => JSON.stringify(a)).join(', ')})` : String(code);
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, o.timeout + 30);
    if (r.exceptionDetails) throw new Error('page threw: ' + one(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  };
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable'); await send('Inspector.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);` });
  return { send, ev, errors };
}

// ---------------------------------------------------------------- page-side helpers (run inside the page)
const pageGpu = () => {
  const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
  if (!gl) return { webgl: false, renderer: 'none', software: null };
  const i = gl.getExtension('WEBGL_debug_renderer_info'), r = String(i ? gl.getParameter(i.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { webgl: true, renderer: r, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(r) };
};
const pageWait = async (expr, seconds) => {
  const t0 = performance.now();
  for (;;) {
    let v = false; try { v = (0, eval)(expr); } catch { v = false; }
    if (v) return (performance.now() - t0) / 1000;
    if (performance.now() - t0 > seconds * 1000) return -1;
    await new Promise((ok) => setTimeout(ok, 100));
  }
};
// One frame drawn by us, with the game's own renderer and scene: the camera is ours, so nothing in the game moves it back.
const pageDirect = (pos, look, fov, quality) => {
  const g = window.__game, r = g?.renderer, src = g?.camera;
  if (!r || !g.scene || !src) return { error: 'direct render needs window.__game.renderer, .scene and .camera' };
  const cam = src.clone(); cam.position.set(pos[0], pos[1], pos[2]); cam.up.set(0, 1, 0); cam.lookAt(look[0], look[1], look[2]);
  if (fov && cam.isPerspectiveCamera) { cam.fov = fov; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld(true);
  const info = r.info, auto = info.autoReset; info.autoReset = false; info.reset();
  let post = false;
  if (g.composer?.render && g.composer.passes?.[0]?.camera) { const pass = g.composer.passes[0], old = pass.camera; pass.camera = cam; g.composer.render(); pass.camera = old; post = true; }
  else r.render(g.scene, cam);
  const stats = { triangles: info.render.triangles, calls: info.render.calls, geometries: info.memory.geometries, textures: info.memory.textures };
  info.autoReset = auto;
  return { data: r.domElement.toDataURL('image/jpeg', quality), stats, post };          // read in the same task as the draw: no preserveDrawingBuffer needed
};
// What the game's own loop draws per displayed frame (all passes: shadows, post-processing), averaged over k frames.
const pageLoopStats = async (k) => {
  const info = window.__game?.renderer?.info;
  if (!info) return null;
  const raf = () => new Promise((ok) => requestAnimationFrame(ok));
  const auto = info.autoReset; info.autoReset = false;
  await raf(); info.reset(); const f0 = info.render.frame;
  for (let i = 0; i < k; i++) await raf();
  const out = { triangles: Math.round(info.render.triangles / k), calls: Math.round(info.render.calls / k), geometries: info.memory.geometries, textures: info.memory.textures, passes: Math.round((info.render.frame - f0) / k) };
  info.autoReset = auto;
  return out;
};
const pageImageStats = async (dataUrl) => {
  try {
    const im = new Image(); im.src = dataUrl; await im.decode();
    const w = 96, h = Math.max(1, Math.round((96 * im.height) / im.width)), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, n = w * h; let s = 0, s2 = 0, white = 0, black = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; s += l; s2 += l * l; if (l > 247) white++; if (l < 8) black++; }
    const mean = s / n;
    return { mean: Math.round(mean), sd: Math.round(Math.sqrt(Math.max(0, s2 / n - mean * mean))), white: +((100 * white) / n).toFixed(1), black: +((100 * black) / n).toFixed(1) };
  } catch (e) { return null; }
};
const pageFps = async (seconds) => {
  let n = 0; const t0 = performance.now();
  await new Promise((ok) => { const tick = () => { n++; if (performance.now() - t0 < seconds * 1000) requestAnimationFrame(tick); else ok(); }; requestAnimationFrame(tick); });
  return +((n * 1000) / (performance.now() - t0)).toFixed(1);
};

// ---------------------------------------------------------------- run
let failed = false;
try {
  const B = await startBrowser();
  manifest.webgl = await B.ev(pageGpu).catch(() => ({ webgl: false, renderer: 'unknown', software: null }));
  mkdirSync(dir, { recursive: true });

  const load = async (target) => {
    const loaded = new Promise((ok) => { const t = setTimeout(() => ok(false), o.timeout * 1000); B.send('Page.navigate', { url: target }).then((r) => { if (r.errorText) { clearTimeout(t); ok(r.errorText); } }, () => {}); const poll = async () => { for (;;) { await sleep(0.2); const s = await B.ev('document.readyState').catch(() => ''); if (s === 'complete') { clearTimeout(t); ok(true); return; } } }; poll(); });
    const res = await loaded;
    if (res !== true) throw new Error(res === false ? `the page did not finish loading in ${o.timeout} s` : `cannot load ${target}: ${res}`);
    const hasGame = (await B.ev(pageWait, 'typeof window.__game === "object" && window.__game !== null', 3)) >= 0;
    let how = 'load event + 2 frames', secs;
    if (hasGame) { how = 'automation contract (window.__game.ready)'; secs = await B.ev(pageWait, 'window.__game.ready === true', o.timeout); }
    else secs = await B.ev('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0.05))))');
    if (secs >= 0 && o.wait) { const s2 = await B.ev(pageWait, o.wait, o.timeout); secs = s2 < 0 ? -1 : secs + s2; }
    if (o.hide) await B.ev((sel) => { for (const e of document.querySelectorAll(sel)) e.style.setProperty('visibility', 'hidden', 'important'); }, o.hide);
    return { how, ok: secs >= 0, seconds: secs >= 0 ? +secs.toFixed(1) : null, contract: hasGame };
  };
  const screenshot = async () => 'data:image/jpeg;base64,' + (await B.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, captureBeyondViewport: false })).data;

  manifest.ready = await load(url);
  say(`ready ${manifest.ready.how}${manifest.ready.ok ? ` after ${manifest.ready.seconds} s` : '  — NOT REACHED'}`);
  if (!manifest.ready.ok) throw new Error(`the scene was not ready in ${o.timeout} s`);
  if (!manifest.ready.contract) warn('no window.__game: only "url" views can work, and "ready" is a guess (load event). See the automation contract in REFERENCE.md');

  for (const v of views) {
    const item = { name: v.name, file: join(dir, v.name + '.jpg'), mode: null, subject: v.subject || '', must: !!v.must, warnings: [] };
    const vwarn = (t) => { item.warnings.push(t); say(`WARN  ${v.name}: ${t}`); };
    try {
      if (v.url) {
        const target = /^(https?|file):/.test(v.url) ? v.url : new URL(v.url, url).href;
        const r = await load(target);
        if (!r.ok) throw new Error('the page was not ready for this view');
      }
      if (v.near) {
        const moved = await B.ev((x, z) => { const p = window.__game?.player; if (!p?.place) return false; p.place(x, z, 0); return true; }, v.near[0], v.near[1]);
        if (!moved) vwarn('"near" needs window.__game.player.place; detail around this camera may be missing');
      }
      if (v.at) {
        const placed = await B.ev((x, z, h) => { const p = window.__game?.player; if (!p?.place) return false; p.place(x, z, h ?? 0); return true; }, ...v.at);
        if (!placed) throw new Error('"at" needs window.__game.player.place(x, z, heading)');
      }
      if (v.eval) await B.ev(v.eval);
      let data, stats = null;
      if (v.pos) {
        const hook = await B.ev((p, l) => { if (typeof window.__game?.view !== 'function') return false; window.__game.view(p[0], p[1], p[2], l[0], l[1], l[2]); return true; }, v.pos, v.look);
        await sleep(v.settle ?? o.settle);
        if (hook) { item.mode = 'view hook'; stats = await B.ev(pageLoopStats, 4); data = await screenshot(); }
        else {
          const r = await B.ev(pageDirect, v.pos, v.look, v.fov || 0, 0.86);
          if (r.error) throw new Error(r.error);
          item.mode = r.post ? 'direct render (with the game composer)' : 'direct render (no post-processing, no HUD)'; data = r.data; stats = r.stats;
        }
      } else {
        await sleep(v.settle ?? o.settle);
        item.mode = v.at ? 'player camera' : 'page'; stats = await B.ev(pageLoopStats, 4).catch(() => null); data = await screenshot();
      }
      writeFileSync(item.file, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
      Object.assign(item, stats || {}, (await B.ev(pageImageStats, data).catch(() => null)) || {});
      if (item.sd != null && item.sd < 3) vwarn(`almost uniform picture (sd ${item.sd}): blank canvas, or the camera is inside something`);
      else if (item.mean != null && item.mean < 8) vwarn(`almost black picture (mean ${item.mean})`);
      if (item.white > 12) vwarn(`${item.white} % of the frame is clipped white: look at exposure and tone mapping before anything else`);
      if (item.black > 25) vwarn(`${item.black} % of the frame is pure black: shadows without fill light, or missing geometry`);
      if (item.triangles === 0) vwarn('0 triangles drawn: the camera sees nothing');
      say(`OK    ${item.file}  ${item.mode}  ${item.triangles ?? '?'} tri  ${item.calls ?? '?'} calls  mean=${item.mean ?? '?'} sd=${item.sd ?? '?'} white=${item.white ?? '?'}% black=${item.black ?? '?'}%`);
    } catch (e) { failed = true; item.error = e.message; say(`FAIL  ${v.name}: ${e.message}`); }
    manifest.views.push(item);
  }

  if (o.fps > 0) {
    const where = views.find((v) => v.fps && !v.url) || views.find((v) => v.at) || null;
    if (where?.at) await B.ev((x, z, h) => window.__game?.player?.place?.(x, z, h ?? 0), ...where.at);
    if (where?.pos) await B.ev((p, l) => window.__game?.view?.(p[0], p[1], p[2], l[0], l[1], l[2]), where.pos, where.look);
    await sleep(1);
    const fps = await B.ev(pageFps, o.fps);
    const valid = manifest.webgl.webgl && !manifest.webgl.software && manifest.machine.verdict !== 'busy';
    manifest.fps = { value: fps, seconds: o.fps, at: where?.name || 'page as loaded', valid, note: valid ? 'one live instance, hardware WebGL, this machine only; headless frame rates are capped by the display rate' : 'not a valid measure: software rendering or machine short of memory' };
    say(`fps   ${fps} over ${o.fps} s at ${manifest.fps.at}${valid ? '' : '  (NOT VALID: ' + manifest.fps.note + ')'}`);
  }
  if (manifest.webgl.webgl && manifest.webgl.software) warn(`software rendering (${manifest.webgl.renderer}): pictures are valid, frame rates are not`);
  if (!manifest.webgl.webgl) warn('this browser gives no WebGL context (no usable GPU? try --software)');
  manifest.errors = [...new Set(B.errors)];
  say(manifest.errors.length ? `page errors (${manifest.errors.length}):\n  ` + manifest.errors.slice(0, 8).join('\n  ') : 'page errors: none');
} catch (e) {
  failed = true; manifest.failure = e.message; say('FAIL  ' + e.message);
  if (/no Chrome|no browser|could not be started|DevTools port|exited at once/.test(e.message)) { cleanup(); console.error('shots.mjs: ' + e.message); process.exit(2); }
} finally {
  if (existsSync(dir)) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  cleanup();
}
if (o.json) console.log(JSON.stringify(manifest, null, 1));
else say(`${manifest.views.filter((v) => !v.error).length}/${views.length} views -> ${resolve(dir)}`);
process.exit(failed ? 1 : 0);
