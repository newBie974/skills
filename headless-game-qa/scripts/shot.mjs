#!/usr/bin/env node
// shot.mjs — capture one URL in a headless Chrome, and say what the capture shows. No dependency, Node 22+.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const HELP = `shot.mjs — capture a web page or a WebGL game with no human watching

  node shot.mjs '<url>' [out.jpg]                    one capture (default: captures/shot.jpg)
  node shot.mjs '<url>' --views views.json           several captures from a single page load

  Always quote the URL: ? and & mean something to the shell.

Viewport
  --size WxH            viewport in CSS pixels (default 1280x720)
  --phone               phone profile: 390x844, touch, mobile user agent, pixel ratio 2
  --phone-landscape     the same, 844x390
  --dpr N               device pixel ratio (default 1, phone 2)

Readiness
  --game                the page must offer the automation contract: wait for window.__game.ready, fail without it
                        (default: use the contract when window.__game exists soon after load, else load + 2 frames)
  --timeout S           how long to wait for readiness and for each --wait (default 120)

Steps, run in the order written, after readiness
  --wait 'JS'           wait until this expression is truthy
  --click 'SELECTOR'    real click at the centre of the element (a finger tap on phone profiles)
  --key CODE[:S]        press a physical key, optionally held S seconds: --key KeyW:1.5  --key Space
  --eval 'JS'           run this and print its value
  --hide 'SELECTOR'     hide matching elements (a HUD, a debug panel)
  --sleep S             wait S seconds

Capture
  --delay S             pause just before each capture, for transitions to finish (default 0.5)
  --element 'SELECTOR'  capture only this element
  --clip X,Y,W,H        capture only this rectangle (CSS pixels); raise --dpr to zoom on a detail
  --full                capture the whole scrollable page (text pages)
  --quality N           JPEG quality (default 82); a .png path gives PNG
  --views FILE          JSON list of views, each { "name", "at": [x, z, heading], "view": [px, py, pz, tx, ty, tz],
                        "eval", "wait", "click", "hide", "delay" } (all but name optional) -> <out-dir>/<name>.jpg
                        "at" needs window.__game.player.place, "view" needs window.__game.view (see assets/automation-hooks.js)
  --out-dir DIR         where --views writes (default captures)

Other
  --strict              exit 1 when the page logged errors
  --json                print one JSON object instead of text
  --software            force software WebGL (what a machine with no GPU gives)
  --port N|A-B          DevTools port or range (default: env CDP_PORT, else 9222-9321)
  --chrome PATH         browser binary (default: env CHROME, else found on the system)

Exit code: 0 captured, 1 the page was not ready, a step failed or --strict found errors, 2 bad usage or no browser.
Each capture reports what is in front at the centre of the screen and how uniform the picture is: read those lines
before you say what the capture shows.`;

function usage(message) { console.error(`shot.mjs: ${message}\nRun with --help for the options.`); process.exit(2); }

// ---- arguments
const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(argv.length ? 0 : 2); }
const opt = { size: null, profile: null, dpr: null, game: false, timeout: 120, delay: 0.5, element: null, clip: null, full: false, quality: 82, views: null, outDir: 'captures', strict: false, json: false, software: false, port: undefined, chrome: undefined };
const steps = [], positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], value = () => (i + 1 < argv.length ? argv[++i] : usage(`${a} needs a value`));
  if (a === '--size') opt.size = value();
  else if (a === '--phone') opt.profile = 'phone';
  else if (a === '--phone-landscape') opt.profile = 'phone-landscape';
  else if (a === '--dpr') opt.dpr = +value();
  else if (a === '--game') opt.game = true;
  else if (a === '--timeout') opt.timeout = +value();
  else if (a === '--delay') opt.delay = +value();
  else if (a === '--element') opt.element = value();
  else if (a === '--clip') opt.clip = value();
  else if (a === '--full') opt.full = true;
  else if (a === '--quality') opt.quality = +value();
  else if (a === '--views') opt.views = value();
  else if (a === '--out-dir') opt.outDir = value();
  else if (a === '--strict') opt.strict = true;
  else if (a === '--json') opt.json = true;
  else if (a === '--software') opt.software = true;
  else if (a === '--port') opt.port = value();
  else if (a === '--chrome') opt.chrome = value();
  else if (['--wait', '--click', '--key', '--eval', '--hide', '--sleep'].includes(a)) steps.push({ op: a.slice(2), arg: value() });
  else if (a.startsWith('--')) usage(`unknown option ${a}`);
  else positional.push(a);
}
const [url, single = 'captures/shot.jpg'] = positional;
if (!url) usage('give the URL to capture');
if (positional.length > 2) usage(`unexpected argument "${positional[2]}" (an unquoted URL with & in it is cut by the shell)`);
if (!/^(https?|file|data|about):/.test(url)) usage(`"${url}" is not a URL (expected http://, https:// or file://)`);
const size = opt.size ? opt.size.match(/^(\d+)x(\d+)$/i) : null;
if (opt.size && !size) usage('--size expects WxH, for example 1280x720');
let clip = null;
if (opt.clip) { const c = opt.clip.split(',').map(Number); if (c.length !== 4 || c.some(Number.isNaN)) usage('--clip expects X,Y,W,H'); clip = { x: c[0], y: c[1], width: c[2], height: c[3] }; }
let views = null;
if (opt.views) {
  try { views = JSON.parse(readFileSync(opt.views, 'utf8')); } catch (e) { usage(`cannot read --views ${opt.views}: ${e.message}`); }
  if (!Array.isArray(views) || views.some((v) => !v || typeof v.name !== 'string')) usage('--views expects a JSON array of objects with a "name"');
}

// ---- run
const say = (line) => { if (!opt.json) console.log(line); };
const report = { url, ok: true, viewport: null, ready: null, webgl: null, captures: [], warnings: [], errors: [] };
const warn = (text) => { report.warnings.push(text); say('WARN  ' + text); };
const fail = (text) => { report.ok = false; report.failure = report.failure || text; say('FAIL  ' + text); };

let page;
try {
  page = await launch({ profile: opt.profile || undefined, width: size ? +size[1] : undefined, height: size ? +size[2] : undefined, dpr: opt.dpr ?? undefined, port: opt.port, chrome: opt.chrome, software: opt.software });
} catch (e) { console.error('shot.mjs: ' + e.message); process.exit(2); }

const runStep = async ({ op, arg }) => {
  if (op === 'wait') { if (!(await page.waitFor(arg, opt.timeout))) throw new Error(`--wait never became true in ${opt.timeout} s: ${arg}`); }
  else if (op === 'click') { if (!(await page.press(arg))) throw new Error(`--click: nothing matches "${arg}"`); }
  else if (op === 'key') { const [code, hold] = arg.split(':'); await page.key(code, hold ? +hold : 0.08); }
  else if (op === 'eval') { const v = await page.eval(arg); say(`eval  ${typeof v === 'string' ? v : JSON.stringify(v)}`); (report.evals ||= []).push(v); }
  else if (op === 'hide') await page.eval((sel) => { for (const e of document.querySelectorAll(sel)) e.style.setProperty('visibility', 'hidden', 'important'); }, arg);
  else if (op === 'sleep') await sleep(+arg);
};

async function capture(file, extraDelay) {
  await sleep(extraDelay ?? opt.delay);
  const front = await page.front().catch(() => 'unknown');
  const hasCanvas = await page.eval('!!document.querySelector("canvas")').catch(() => false);
  const shot = await page.screenshot(file, { quality: opt.quality, clip, element: opt.element, full: opt.full });
  const px = await page.pixels().catch(() => null);
  const item = { file, kB: Math.round(shot.bytes / 1024), front, mean: px?.mean ?? null, sd: px?.sd ?? null };
  report.captures.push(item);
  say(`OK    ${file}  ${page.view.width}x${page.view.height}@${page.view.dpr}  ${item.kB} kB  front=${front}  mean=${item.mean} sd=${item.sd}`);
  if (hasCanvas && !/^canvas/.test(front) && !opt.full && !opt.element) warn(`${file}: the centre of the screen is ${front}, not the canvas: this looks like a menu or an overlay, not the game`);
  if (px && px.sd < 3) warn(`${file}: the picture is almost uniform (sd ${px.sd}): blank canvas or plain loading screen`);
  else if (px && px.mean < 8) warn(`${file}: the picture is almost black (mean ${px.mean})`);
}

try {
  report.viewport = { ...page.view };
  report.webgl = page.gpu;
  await page.goto(url, { timeout: opt.timeout });
  if (opt.game && (await page.waitFor('document.readyState === "complete"', opt.timeout)) && !(await page.waitFor('typeof window.__game === "object" && window.__game !== null', 3)))
    say(`note  no window.__game 3 s after the load event: still waiting, up to ${opt.timeout} s. A page without the hooks never gets there: drop --game and use --wait`);
  const ready = await page.ready({ timeout: opt.timeout, contract: opt.game ? true : 'auto' });
  report.ready = ready;
  say(`ready ${ready.how === 'contract' ? 'automation contract (window.__game.ready)' : 'load event + 2 frames'} after ${ready.seconds} s${ready.ok ? '' : '  — NOT REACHED'}`);
  if (ready.note) say('note  ' + ready.note);
  if (!ready.ok) fail(opt.game && ready.how === 'contract' ? `window.__game.ready never became true in ${opt.timeout} s (no automation contract, or the game did not finish loading)` : `the page was not ready in ${opt.timeout} s`);
  try { for (const step of steps) await runStep(step); } catch (e) { fail(e.message); }

  if (views) {
    for (const v of views) {
      try {
        if (v.at) {
          const placed = await page.eval((x, z, heading) => { const p = window.__game?.player; if (!p?.place) return false; p.place(x, z, heading ?? 0); return true; }, ...v.at);
          if (!placed) throw new Error('"at" needs window.__game.player.place(x, z, heading), which this page does not offer');
        }
        if (v.view) {
          const set = await page.eval((...pose) => { if (!window.__game?.view) return false; window.__game.view(...pose); return true; }, ...v.view);
          if (!set) throw new Error('"view" needs window.__game.view(px, py, pz, tx, ty, tz), which this page does not offer');
        }
        for (const op of ['eval', 'click', 'wait', 'hide']) if (v[op]) await runStep({ op, arg: v[op] });
        await capture(join(opt.outDir, v.name + (/\.(jpe?g|png)$/i.test(v.name) ? '' : '.jpg')), v.delay);
      } catch (e) { fail(`view "${v.name}": ${e.message}`); }
    }
  } else await capture(single);

  if (ready.ok && ready.how === 'load' && (await page.eval('!!document.querySelector("canvas")').catch(() => false)) && !steps.some((s) => s.op === 'wait'))
    warn('no automation contract and no --wait: the capture shows whatever was on screen shortly after the load event; a game may still be loading');
  if ((await page.eval('document.visibilityState').catch(() => 'visible')) !== 'visible') warn('the page is hidden: a hidden page stops drawing frames, the capture may be stale');
  if (!page.gpu.webgl) warn('this browser gives no WebGL context at all (no usable GPU? try --software)');
  else if (page.gpu.software) warn(`software rendering (${page.gpu.renderer}): pictures are valid, frame rates are not`);
  say(`webgl ${page.gpu.webgl ? (page.gpu.software ? 'software' : 'hardware') + ': ' + page.gpu.renderer : 'none'}`);
  report.errors = page.uniqueErrors();
  say(report.errors.length ? `page errors (${report.errors.length}):\n  ` + report.errors.slice(0, 8).join('\n  ') : 'page errors: none');
  if (opt.strict && report.errors.length) fail('the page logged errors (--strict)');
} catch (e) {
  fail(e.message);
} finally {
  await page.close();
}
if (opt.json) console.log(JSON.stringify(report, null, 1));
process.exit(report.ok ? 0 : 1);
