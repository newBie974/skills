#!/usr/bin/env node
// Load a page in the system Chrome, headless, as a desktop or as an emulated phone, and report
// which quality tier it chose. Optionally kill the page while it loads and look at the next visit.
//
//   node tier_check.mjs http://localhost:5173/                      # desktop
//   node tier_check.mjs http://localhost:5173/ --phone --expect low # emulated phone, must pick the low tier
//   node tier_check.mjs 'http://localhost:5173/?low' --kill-at 3    # simulated kill 3 s into the visit, then a second visit
//
// What it reports, for each visit: the tier published by assets/quality.js (globalThis.__quality),
// the pixel ratio of the page and the size of its largest canvas, the images the page requested
// grouped by folder (the proof that the low tier read the reduced folder), whether the "previous
// visit was cut short" panel of assets/diag.js is in the page, and the page errors. A page that
// uses neither file still gets the canvas, the image folders and the errors.
//
// What it proves: tier choice, asset folder, layout at phone size, that the page survives a reload
// after a kill. What it cannot prove: anything about memory, GPU or frame rate on a phone. The
// emulated phone runs the desktop's engine with the desktop's memory. See REFERENCE.md section 6.
//
// The kill is the DevTools command Page.crash: the renderer dies at once, no pagehide, no event,
// which is what a memory kill looks like from inside the page. One tab only: a second tab of the
// same game writes its own breadcrumb under the same key when it goes to the background.
//
// Node 22+ (built-in fetch and WebSocket), no npm dependency. Needs Chrome, Chromium or Edge
// installed; nothing is downloaded. macOS and Linux; Windows untested. Starts its own browser with
// a throwaway profile and stops it at the end.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HELP = `usage: node tier_check.mjs URL [options]

Load URL in headless Chrome and report the quality tier, the canvas, the image folders and the errors.

  --phone            emulate a phone: 390x844 at ratio 3, touch screen as the main pointer
  --landscape        with --phone: 844x390
  --expect TIER      exit 1 unless the page chose this tier (low or high)
  --until EXPR       JavaScript expression that becomes true when the page is loaded
                     (default: no image request for 2 s)
  --seconds N        longest wait for a visit (default 30)
  --kill-at S        kill the page S seconds into the visit, then visit again and report both
  --click SELECTOR   click this element once loaded (a Play button), then wait 2 s
  --shot FILE        save a PNG of the last visit
  --port N           DevTools port (default 9333)
  --chrome PATH      browser binary (default: $CHROME, then the usual install places)
  --json             print one JSON object instead of text
  -h, --help         this text

Exit 0 when every visit loaded without page error and --expect matched, 1 otherwise, 2 on bad usage.
Proves tier choice, asset folder and layout. Proves nothing about memory on a phone.`;

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) { console.log(HELP); process.exit(0); }
const opt = { seconds: 30, port: 9333 };
const flags = new Set(['phone', 'landscape', 'json']), values = new Set(['expect', 'until', 'seconds', 'kill-at', 'click', 'shot', 'port', 'chrome']);
let url = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i], k = a.replace(/^--/, '');
  if (a.startsWith('--') && flags.has(k)) opt[k] = true;
  else if (a.startsWith('--') && values.has(k) && i + 1 < args.length) opt[k] = args[++i];
  else if (!a.startsWith('--') && !url) url = a;
  else usage('unknown or incomplete option: ' + a);
}
function usage(msg) { console.error('tier_check.mjs: ' + msg + '\n' + HELP.split('\n')[0]); process.exit(2); }
if (!url) usage('give the URL of the page');
if (!/^https?:\/\//.test(url)) usage('URL must start with http:// or https://');
if (opt.expect && !['low', 'high'].includes(opt.expect)) usage('--expect takes low or high');
for (const k of ['seconds', 'port', 'kill-at']) if (opt[k] !== undefined && !(+opt[k] > 0)) usage('--' + k + ' takes a positive number');
if (typeof WebSocket === 'undefined') { console.error('tier_check.mjs needs Node 22 or later (built-in WebSocket)'); process.exit(2); }

function findChrome() {
  const places = [opt.chrome, process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  for (const dir of (process.env.PATH || '').split(path.delimiter))
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) places.push(path.join(dir, name));
  return places.find((p) => p && fs.existsSync(p));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = +opt.port;
const api = (p, init) => fetch(`http://127.0.0.1:${port}${p}`, init).then((r) => r.json());

async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('cannot reach the tab')); });
  let id = 0; const wait = new Map(); const images = [], errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); return; }
    const p = d.params || {};
    if (d.method === 'Network.responseReceived' && /^https?:/.test(p.response.url) && /^image\//.test(p.response.mimeType || '')) images.push({ url: p.response.url, at: Date.now() });
    if (d.method === 'Network.responseReceived' && p.response.status >= 400 && !/favicon/.test(p.response.url)) errors.push(p.response.status + ' ' + p.response.url);
    if (d.method === 'Runtime.exceptionThrown') errors.push(((p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text || 'exception').split('\n')[0]);
  };
  const send = (method, params = {}) => new Promise((ok) => { const i = ++id; wait.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(5000).then(() => null)]);
    return r && r.result && r.result.result ? r.result.result.value : undefined;
  };
  for (const domain of ['Page', 'Runtime', 'Network']) await send(domain + '.enable');
  if (opt.phone) {
    const [width, height] = opt.landscape ? [844, 390] : [390, 844];
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 3, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  }
  return { send, evaluate, images, errors, id: target.id, close: () => ws.close() };
}

const SNAPSHOT = `(() => {
  const q = globalThis.__quality, cs = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height);
  const panel = document.querySelector('.diag-previous pre');
  return {
    tier: q ? { name: q.name, why: q.why, safe: !!q.safe, pixelRatio: q.pixelRatio, assets: q.assets } : null,
    devicePixelRatio: devicePixelRatio, viewport: innerWidth + 'x' + innerHeight,
    canvas: cs[0] ? cs[0].width + 'x' + cs[0].height : null,
    previousPanel: panel ? panel.textContent.trim().split('\\n').pop() : null,
  };
})()`;

async function visit(tab, label, killAt) {
  const t0 = Date.now(), limit = +opt.seconds * 1000;
  let loaded = false, refused = null;
  tab.send('Page.navigate', { url }).then((r) => { refused = (r.result && r.result.errorText) || null; });
  while (Date.now() - t0 < limit) {
    await sleep(250);
    if (refused) { tab.errors.push('the page could not be opened: ' + refused); break; }
    if (killAt && Date.now() - t0 >= killAt * 1000) break;
    if (opt.until) { if (await tab.evaluate(opt.until)) { loaded = true; break; } }
    else {
      const last = tab.images.length ? tab.images[tab.images.length - 1].at : t0;
      if (Date.now() - Math.max(last, t0) > 2000 && await tab.evaluate('document.readyState === "complete"')) { loaded = true; break; }
    }
  }
  if (opt.click && loaded && !killAt) { await tab.evaluate(`document.querySelector(${JSON.stringify(opt.click)})?.click()`); await sleep(2000); }
  const snap = (await tab.evaluate(SNAPSHOT)) || {};
  const folders = {};
  for (const im of tab.images) { try { const d = path.posix.dirname(new URL(im.url).pathname); folders[d] = (folders[d] || 0) + 1; } catch { /* data: URL */ } }
  return { visit: label, loaded: killAt ? 'killed at ' + killAt + ' s' : loaded, ...snap, imageFolders: folders, errors: [...new Set(tab.errors)] };
}

const chrome = findChrome();
if (!chrome) { console.error('tier_check.mjs: no Chrome, Chromium or Edge found. Give --chrome PATH or set CHROME.'); process.exit(2); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-check-'));
const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run',
  '--no-default-browser-check', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
let code = 0; const visits = [];
try {
  let targets = null;
  for (let i = 0; i < 40 && !targets; i++) { await sleep(250); targets = await api('/json').catch(() => null); }
  if (!targets) throw new Error('the browser did not open DevTools port ' + port + ' (already in use? try --port)');
  let tab = await attach(targets.find((t) => t.type === 'page'));
  if (opt['kill-at']) {
    visits.push(await visit(tab, 'first, killed', +opt['kill-at']));
    tab.send('Page.crash'); await sleep(800); tab.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {});
    tab = await attach(await api('/json/new?about:blank', { method: 'PUT' }));
    visits.push(await visit(tab, 'second, after the kill'));
  } else visits.push(await visit(tab, 'only'));
  if (opt.shot) {
    const shot = await tab.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(path.resolve(opt.shot)), { recursive: true });
    fs.writeFileSync(opt.shot, Buffer.from(shot.result.data, 'base64'));
  }
  tab.close();
} catch (e) { console.error('tier_check.mjs: ' + e.message); code = 1; }
finally { child.kill(); await sleep(300); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); }

const last = visits[visits.length - 1];
const problems = [];
for (const v of visits) {
  if (v.loaded === false && !v.errors.some((e) => e.startsWith('the page could not'))) problems.push(`visit "${v.visit}" did not finish loading in ${opt.seconds} s`);
  for (const e of v.errors) problems.push(`visit "${v.visit}": ${e}`);
}
if (opt.expect && last && (!last.tier || last.tier.name !== opt.expect)) problems.push(`expected the ${opt.expect} tier, got ${last.tier ? last.tier.name : 'no published tier'}`);
if (opt['kill-at'] && last && !last.previousPanel) problems.push('after the kill, no "previous visit" panel in the page (diag.mount before loading?)');
if (problems.length) code = 1;

if (opt.json) console.log(JSON.stringify({ url, profile: opt.phone ? 'emulated phone' : 'desktop', visits, problems }, null, 2));
else {
  console.log(`${url}  (${opt.phone ? 'emulated phone, ' + (opt.landscape ? 'landscape' : 'portrait') : 'desktop'})`);
  for (const v of visits) {
    console.log(`visit: ${v.visit}  loaded: ${v.loaded}`);
    console.log('  tier      ' + (v.tier ? `${v.tier.name} (${v.tier.why})${v.tier.safe ? ', safe' : ''}, ratio ${v.tier.pixelRatio}, assets ${v.tier.assets}` : 'not published (no globalThis.__quality)'));
    console.log(`  canvas    ${v.canvas || 'none'} in a ${v.viewport || '?'} viewport at device ratio ${v.devicePixelRatio || '?'}`);
    const f = Object.entries(v.imageFolders || {});
    console.log('  images    ' + (f.length ? f.map(([d, n]) => `${n} from ${d}`).join(', ') : 'none requested'));
    if (v.previousPanel) console.log('  previous  cut short at: ' + v.previousPanel);
  }
  for (const p of problems) console.log('PROBLEM ' + p);
  console.log(problems.length ? 'failed' : 'ok');
  console.log('Emulation proves tier, folder and layout. It proves nothing about memory on a phone.');
}
process.exit(code);
