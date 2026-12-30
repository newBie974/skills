#!/usr/bin/env node
// turntable_shots.mjs — shoot a model alone on the turntable: canonical views side by side, its silhouette,
// and the model beside the reference pictures. Node 22+, no npm dependency, a system Chrome or Chromium.
//
// It serves ../assets/turntable/ itself, or shoots a turntable your own dev server serves (--url).
// The browser is driven by ../../headless-game-qa/scripts/cdp.mjs when that brick sits next to this one,
// otherwise by the small DevTools client at the bottom of this file.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(HERE, '..', 'assets');
const sleep = (seconds) => new Promise((ok) => setTimeout(ok, seconds * 1000));
const VIEWS = ['front', 'side', 'back', 'top', 'three-quarter', 'rear', 'scale', 'play'];

const HELP = `turntable_shots.mjs — shoot one model, alone, in fixed views; write the sheets a reviewer needs.

  node turntable_shots.mjs [model.js] [options]

  model.js              a module exporting build() -> THREE.Object3D (and optionally meta).
                        Without it, the bundled example is shot.

Writes into --out (default captures/turntable, keep it git-ignored):
  <name>-sheet.jpg        front, side, top, three-quarter, rear, scale figure, size at play distance, numbers
  <name>-silhouette.jpg   the same sheet in flat black: judge the outline first
  <name>-compare.jpg      each --ref picture beside the model from the matching view
  <name>-strip.jpg        an animated model at each of --times
  <name>-<view>.jpg       every view asked with --views or --all, full frame
  <name>-report.json      size, ratios, triangles, draw calls, warnings

Options
  --out DIR             output folder (default captures/turntable)
  --name NAME           file prefix (default: the model's file name)
  --views a,b           extra full-frame views: ${VIEWS.join(', ')},
                        a name from meta.views, or AZIMUTH,ELEVATION in degrees (0,0 = front; 90,0 = side)
  --all                 every canonical view full frame
  --ref VIEW=FILE       a reference picture (local file or http URL) to set beside the model seen from VIEW.
                        Repeatable. The picture only ever appears in the output folder: do not commit it.
  --times 0,0.2,0.4     instants (seconds) for the strip of an animated model; --strip-view side
  --no-silhouette       skip the silhouette sheet
  --size 1280x720       window size
  --tier low|high       passed to build() as tier
  --play METRES         distance of the game's camera (else meta.playDistance)   --fov DEGREES (default 50)
  --screen 1280x720     the game's viewport, for the size-at-play-distance tile
  --tone neutral|aces|agx|linear|none   --exposure N     match the game before judging colours
  --root DIR            folder served at /: everything the model imports must be inside it (default: nearest
                        parent of the model holding package.json or .git, else the current folder)
  --three DIR           the three package to serve (default: nearest node_modules/three)
  --cdn VERSION         no local three: load this version from a public CDN (network needed)
  --url URL             shoot a turntable page your own dev server serves; give the full URL with ?model=
  --serve               only serve and print the address (for a person or a browser tool); Ctrl-C to stop
  --port N              port of the built-in server (default: any free port)
  --cdp-port N|A-B      DevTools port (default: chosen by the browser, or by the sibling driver)
  --driver FILE         path to headless-game-qa/scripts/cdp.mjs when it is not next to this skill
  --builtin             use the built-in browser driver even when the sibling driver exists
  --timeout SECONDS     wait for the page (default 90)
  --help

Environment: CHROME = path of the browser binary.
Exit code: 0 done, 1 the model or the page failed, 2 bad arguments.`;

function parseArgs(argv) {
  const a = { refs: [], views: [], out: 'captures/turntable', size: '1280x720', timeout: 90 };
  const flags = new Set(['all', 'no-silhouette', 'serve', 'builtin', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '-h') { a.help = true; continue; }
    if (!s.startsWith('--')) { if (a.model) bad(`two models given: ${a.model} and ${s}`); a.model = s; continue; }
    const k = s.slice(2);
    if (flags.has(k)) { a[k.replace(/-(.)/g, (_, c) => c.toUpperCase())] = true; continue; }
    const v = argv[++i];
    if (v === undefined) bad(`${s} needs a value`);
    if (k === 'ref') { const j = v.indexOf('='); if (j < 1) bad('--ref wants VIEW=FILE, for example --ref side=refs/side.jpg'); a.refs.push({ view: v.slice(0, j), src: v.slice(j + 1) }); }
    else if (k === 'views') { const t = v.split(',').map((x) => x.trim()).filter(Boolean), num = (x) => /^-?[\d.]+$/.test(x ?? ''); for (let j = 0; j < t.length; j++) a.views.push(num(t[j]) && num(t[j + 1]) ? `${t[j]},${t[++j]}` : t[j]); }
    else if (['out', 'name', 'times', 'strip-view', 'size', 'tier', 'play', 'fov', 'screen', 'tone', 'exposure', 'root', 'three', 'cdn', 'url', 'port', 'cdp-port', 'driver', 'timeout'].includes(k)) a[k.replace(/-(.)/g, (_, c) => c.toUpperCase())] = v;
    else bad(`unknown option ${s}`);
  }
  return a;
}
function bad(message) { console.error(`turntable_shots: ${message}\nRun with --help for the options.`); process.exit(2); }

function findUp(from, test) {
  for (let d = path.resolve(from); ; d = path.dirname(d)) { const hit = test(d); if (hit) return hit; if (d === path.dirname(d)) return null; }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm' };

/** Serves the turntable (/__kit/), three (/__three/), the reference pictures (/__ref/N) and the model's folder (/). Local only. */
function serve({ root, three, cdn, refs, port }) {
  const mounts = [['/__kit/', KIT], ...(three ? [['/__three/', three]] : [])];
  const base = three ? '/__three' : `https://cdn.jsdelivr.net/npm/three@${cdn}`;
  const importmap = `<script type="importmap">${JSON.stringify({ imports: { three: `${base}/build/three.module.js`, 'three/addons/': `${base}/examples/jsm/` } })}</script>`;
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://local').pathname); } catch { res.writeHead(400).end('bad request'); return; }
    let file;
    const ref = /^\/__ref\/(\d+)$/.exec(p);
    if (ref) file = refs[+ref[1]];
    else {
      const m = mounts.find(([prefix]) => p.startsWith(prefix)), dir = m ? m[1] : root;
      if (!dir) { res.writeHead(404).end('nothing is served here'); return; }
      file = path.resolve(dir, '.' + path.sep + (m ? p.slice(m[0].length) : p.slice(1)));
      if (file !== dir && !file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)) { res.writeHead(403).end('outside the served folder'); return; }
    }
    fs.readFile(file && fs.existsSync(file) && fs.statSync(file).isDirectory() ? path.join(file, 'index.html') : file || '', (err, data) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found: ' + p); return; }
      if (p === '/__kit/turntable/' || p === '/__kit/turntable/index.html') data = Buffer.from(data.toString('utf8').replace('<!-- importmap -->', importmap));
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }).end(data);
    });
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port ? +port : 0, '127.0.0.1', () => ok(server)); });
}

// ---------- browser: the sibling brick's driver when it is there, else the built-in one ----------
async function openBrowser({ width, height, cdpPort, driver, builtin }) {
  const sibling = driver ? path.resolve(driver) : path.resolve(HERE, '..', '..', 'headless-game-qa', 'scripts', 'cdp.mjs');
  if (driver && !fs.existsSync(sibling)) bad(`--driver ${driver}: no such file`);
  if (!builtin && fs.existsSync(sibling)) {
    try {
      const { launch } = await import(pathToFileURL(sibling).href);
      const page = await launch({ width, height, dpr: 1, ...(cdpPort ? { port: /^\d+$/.test(cdpPort) ? +cdpPort : cdpPort } : {}) });
      return {
        how: 'headless-game-qa/scripts/cdp.mjs',
        goto: (url) => page.goto(url), evaluate: (code) => page.eval(code),
        screenshot: (file, quality) => page.screenshot(file, { quality }),
        errors: () => page.uniqueErrors(), close: () => page.close(),
      };
    } catch (e) { console.error(`note: ${sibling} could not start a browser (${e.message}); trying the built-in driver`); }
  }
  return builtinBrowser({ width, height, cdpPort });
}

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const home = os.homedir(), env = process.env;
  const apps = ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Chromium.app/Contents/MacOS/Chromium', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Brave Browser.app/Contents/MacOS/Brave Browser'];
  const candidates = process.platform === 'darwin' ? apps.flatMap((a) => ['/Applications/' + a, path.join(home, 'Applications', a)])
    : process.platform === 'win32' ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')])
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map((n) => { try { return execFileSync('which', [n], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } });
  const found = candidates.find((c) => c && fs.existsSync(c));
  if (!found) throw new Error('No Chrome, Chromium, Edge or Brave found. Install one, or set CHROME to the path of the binary. (Or use --serve and shoot the page with the browser tool you have.)');
  return found;
}

async function builtinBrowser({ width, height, cdpPort }) {
  if (typeof WebSocket === 'undefined') throw new Error('The built-in driver needs Node 22 or newer (global WebSocket).');
  const range = String(cdpPort || 0).split('-').map(Number), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfr-chrome-'));
  let child = null, gone = false;
  const stop = () => {
    if (gone) return; gone = true;
    try { child?.kill(); } catch { /* already gone */ }
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); } catch { /* the OS will clear its temp folder */ }
  };
  process.once('exit', stop);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => { stop(); process.exit(130); });

  let port = 0;
  for (let tryPort = range[0]; tryPort <= (range[1] ?? range[0]) && !port; tryPort++) {
    child = spawn(findChrome(), ['--headless=new', `--window-size=${width},${height}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--password-store=basic', '--use-mock-keychain', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(/\s+/).filter(Boolean) : []),
      `--remote-debugging-port=${tryPort}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    child.stderr.on('data', (chunk) => { if (said.length < 20000) said += chunk; });      // the browser announces its port on stderr
    for (let i = 0; i < 300 && !port && child.exitCode === null; i++) {
      await sleep(0.1);
      port = +(/DevTools listening on ws:\/\/[^/:]+:(\d+)\//.exec(said)?.[1] || 0);
      if (/Cannot start http server for devtools|bind\(\) (failed|returned an error)/i.test(said)) break;                    // that port is taken: try the next
    }
    if (!port) { try { child.kill(); } catch { /* gone */ } await sleep(0.3); }
  }
  if (!port) { stop(); throw new Error(`The browser did not open a DevTools port${cdpPort ? ` in ${cdpPort}` : ''} within 30 s.`); }

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Cannot connect to the browser DevTools socket.')); });
  let id = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) (m.error ? w.no(new Error(m.error.message)) : w.ok(m.result)); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map((x) => x.value ?? x.description ?? '').join(' '));
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.source}: ${m.params.entry.text} ${m.params.entry.url || ''}`);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    how: 'built-in DevTools client',
    goto: async (url) => { const r = await send('Page.navigate', { url }); if (r.errorText) throw new Error(`Cannot open ${url}: ${r.errorText}`); },
    evaluate: async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    screenshot: async (file, quality = 88) => {
      const r = await send('Page.captureScreenshot', /\.png$/i.test(file) ? { format: 'png' } : { format: 'jpeg', quality });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    errors: () => [...new Set(errors)].filter((e) => !/favicon\.ico/.test(e)),
    close: async () => {
      const exited = new Promise((ok) => child.once('exit', ok));
      send('Browser.close').catch(() => {});
      await Promise.race([exited, sleep(3)]);
      try { ws.close(); } catch { /* closed */ }
      stop();
    },
  };
}

// ---------- main ----------
const args = parseArgs(process.argv.slice(2));
if (args.help) { console.log(HELP); process.exit(0); }
const [width, height] = args.size.split('x').map(Number);
if (!(width > 0 && height > 0)) bad(`--size ${args.size}: expected WIDTHxHEIGHT`);

let server = null, origin = '', pageUrl;
const query = new URLSearchParams();
const refFiles = [];
for (const r of args.refs) {
  if (/^https?:/.test(r.src)) continue;
  if (!fs.existsSync(r.src)) bad(`--ref ${r.view}=${r.src}: no such file`);
  r.index = refFiles.push(path.resolve(r.src)) - 1;
}

if (args.url) {
  pageUrl = args.url;
  if (refFiles.length) { server = await serve({ refs: refFiles, port: args.port }); origin = `http://127.0.0.1:${server.address().port}`; }
} else {
  let root = null, modelPath = null;
  if (args.model) {
    const file = path.resolve(args.model);
    if (!fs.existsSync(file)) bad(`${args.model}: no such file`);
    const under = (d) => !path.relative(d, file).startsWith('..');
    root = args.root ? path.resolve(args.root) : findUp(path.dirname(file), (d) => (fs.existsSync(path.join(d, 'package.json')) || fs.existsSync(path.join(d, '.git')) ? d : null)) || (under(process.cwd()) ? process.cwd() : path.dirname(file));
    const rel = path.relative(root, file);
    if (rel.startsWith('..')) bad(`${args.model} is outside --root ${root}`);
    modelPath = '/' + rel.split(path.sep).join('/');
  }
  const hasThree = (d) => (fs.existsSync(path.join(d, 'build', 'three.module.js')) ? fs.realpathSync(d) : null);
  let three = args.three ? hasThree(path.resolve(args.three)) : null;
  if (args.three && !three) bad(`--three ${args.three}: no build/three.module.js in there`);
  if (!three && !args.cdn) for (const from of [args.model ? path.dirname(path.resolve(args.model)) : null, process.cwd(), HERE].filter(Boolean)) { three = findUp(from, (d) => hasThree(path.join(d, 'node_modules', 'three'))); if (three) break; }
  if (!three && !args.cdn) bad('no three package found near the model or the current folder. Run this from a project that has three installed, pass --three DIR, pass --cdn VERSION to load it from a public CDN, or use --url with your own dev server.');
  server = await serve({ root, three, cdn: args.cdn, refs: refFiles, port: args.port });
  origin = `http://127.0.0.1:${server.address().port}`;
  pageUrl = `${origin}/__kit/turntable/index.html`;
  if (modelPath) query.set('model', modelPath);
  console.log(`serving ${pageUrl}${modelPath ? '?model=' + modelPath : ''}\n  /         ${root || '(nothing: bundled example)'}\n  three     ${three || 'CDN ' + args.cdn}`);
}
for (const r of args.refs) query.append('ref', `${r.view}~${r.index === undefined ? r.src : `${origin}/__ref/${r.index}`}`);
for (const k of ['play', 'fov', 'screen', 'tone', 'exposure', 'times']) if (args[k]) query.set(k, args[k]);
if (args.stripView) query.set('stripView', args.stripView);
if (args.tier === 'low' || args.tier === 'high') query.set(args.tier, '');

if (args.serve) {
  if (!server) bad('--serve and --url together make no sense: your dev server is already serving');
  console.log(`\nOpen  ${pageUrl}${[...query].length ? '?' + query : ''}\nAdd &view=front (or side, top, three-quarter, rear, scale, play), &silhouette, &auto. Ctrl-C to stop.`);
  await new Promise(() => {});
}

query.set('auto', '');
const url = pageUrl + (pageUrl.includes('?') ? '&' : '?') + query;
const name = (args.name || (args.model ? path.basename(args.model).replace(/\.[a-z]+$/i, '') : args.url ? 'model' : 'pineapple')).replace(/[^\w.-]+/g, '-');
fs.mkdirSync(args.out, { recursive: true });
const out = (suffix) => path.join(args.out, `${name}-${suffix}`);

let browser = null, code = 0;
try {
  browser = await openBrowser({ width, height, cdpPort: args.cdpPort, driver: args.driver, builtin: args.builtin });
  console.log(`browser: ${browser.how}`);
  await browser.goto(url);
  let state = false;
  for (const t0 = Date.now(); Date.now() - t0 < args.timeout * 1000 && !state; ) {
    state = await browser.evaluate('window.__game ? (window.__game.error ? "error: " + window.__game.error : window.__game.ready === true) : false').catch(() => false);
    if (!state) await sleep(0.25);
  }
  const written = [];
  const shoot = async (suffix) => {
    await browser.evaluate('Promise.all([...document.images].map((i) => i.decode().catch(() => {}))).then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true)))))');
    const file = out(suffix); await browser.screenshot(file, 88);
    const kb = fs.statSync(file).size / 1024;
    written.push(file); console.log(`  ${file}  ${kb.toFixed(0)} kB${kb < 6 ? '   <- nearly empty: open it before trusting it' : ''}`);
  };
  if (state !== true) {
    code = 1;
    console.error(typeof state === 'string' ? `The model failed to load. ${state}` : `The page did not say window.__game.ready within ${args.timeout} s. Is it the turntable page?`);
    await shoot('failed.jpg');
  } else {
    const set = (call) => browser.evaluate(`window.__game.${call}.then(() => true)`);
    const views = await browser.evaluate('window.__game.views');
    await set(`setView('sheet')`); await shoot('sheet.jpg');
    if (!args.noSilhouette) { await set('setSilhouette(true)'); await shoot('silhouette.jpg'); await set('setSilhouette(false)'); }
    if (args.refs.length) { await set(`setView('compare')`); await shoot('compare.jpg'); }
    if (args.times) {
      if (views.includes('strip')) { await set(`setView('strip')`); await shoot('strip.jpg'); }
      else console.error('  --times ignored: build() returned no update(t), so there is nothing to animate');
    }
    for (const v of [...new Set([...(args.all ? VIEWS : []), ...args.views])]) {
      try { await set(`setView(${JSON.stringify(v)})`); await shoot(`${v.replace(/[^\w.-]+/g, '_')}.jpg`); }
      catch (e) { code = 1; console.error(`  view "${v}": ${e.message.split('\n')[0]}`); }
    }
    const report = await browser.evaluate('window.__game.report');
    fs.writeFileSync(out('report.json'), JSON.stringify(report, null, 2) + '\n');
    const s = report.size;
    console.log(`\n${report.name}: ${s.width} x ${s.height} x ${s.depth} m (w x h x d), height/width ${report.ratios.heightOverWidth}, ${report.triangles} triangles, ${report.drawCalls} draw call(s), ${report.play.pixelsTall} px tall at ${report.play.distance} m`);
    for (const w of report.warnings) console.log(`  warning: ${w}`);
  }
  const errors = browser.errors();
  if (errors.length) { console.error(`\n${errors.length} error(s) in the page:`); for (const e of errors.slice(0, 12)) console.error('  ' + String(e).slice(0, 300)); }
  if (code && server && errors.some((e) => /\b404\b/.test(String(e)))) console.error('hint: a file the model imports was not found in the served folder (printed above as "/"). Pass --root DIR with a folder that contains the model and everything it imports.');
} catch (e) {
  code = 1; console.error(`turntable_shots: ${e.message}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
}
process.exit(code);
