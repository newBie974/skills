#!/usr/bin/env node
// scenarios.mjs — play a web game like a user would, in a headless Chrome, and print one line per case.
// No dependency, Node 22+. The scenario is a small ES module: see example.scenario.mjs next to this file.
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, sleep, pixelDiff, PROFILES } from './cdp.mjs';

const HELP = `scenarios.mjs — scenario tests for a web game, on desktop and phone profiles

  node scenarios.mjs <file.scenario.mjs> ['<base url>'] [options]

  --profile NAME     run one profile only: desktop, phone, phone-landscape (default: those the file exports, else desktop and phone)
  --captures DIR     where T.capture(name) writes (default: captures)
  --case-timeout S   a case that takes longer fails (default 180)
  --software         force software WebGL
  --port N|A-B       DevTools port or range (default: env CDP_PORT, else 9222-9321)
  --chrome PATH      browser binary (default: env CHROME, else found on the system)

The scenario file exports:
  export const base = 'http://localhost:5173/';           // optional, the command line wins
  export const profiles = ['desktop', 'phone'];            // optional
  export default async function (T, check, ctx) { … }      // ctx = { profile, phone, base }

  await check('name of the case', async () => [passed, 'detail shown on the line']);
      return true/false, or [passed, detail]; a thrown error fails the case with its message.

  T is a page of cdp.mjs (run \`node cdp.mjs --help\`: press, key, swipe, eval, waitFor, front, pixels, view…) plus:
  T.goto(path)          path is resolved against the base URL
  T.capture(name)       screenshot into the captures folder, prefixed with the profile -> its path
  T.sleep(seconds), T.pixelDiff(a, b)

One browser per profile, one after the other. A last case, "no page errors", is added to each profile.
Output: one line "OK" or "FAIL" per case, then a total. Exit code: 0 all passed, 1 at least one failed, 2 bad usage.`;

function usage(message) { console.error(`scenarios.mjs: ${message}\nRun with --help for the options.`); process.exit(2); }

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(argv.length ? 0 : 2); }
const opt = { profile: null, captures: 'captures', caseTimeout: 180, software: false, port: undefined, chrome: undefined };
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], value = () => (i + 1 < argv.length ? argv[++i] : usage(`${a} needs a value`));
  if (a === '--profile') opt.profile = value();
  else if (a === '--captures') opt.captures = value();
  else if (a === '--case-timeout') opt.caseTimeout = +value();
  else if (a === '--software') opt.software = true;
  else if (a === '--port') opt.port = value();
  else if (a === '--chrome') opt.chrome = value();
  else if (a.startsWith('--')) usage(`unknown option ${a}`);
  else positional.push(a);
}
const [file, baseArg] = positional;
if (!file) usage('give the scenario file');
if (positional.length > 2) usage(`unexpected argument "${positional[2]}" (an unquoted URL with & in it is cut by the shell)`);

let mod;
try { mod = await import(pathToFileURL(resolve(file)).href); } catch (e) { usage(`cannot load ${file}: ${e.message}`); }
const scenario = mod.default || mod.scenario;
if (typeof scenario !== 'function') usage(`${file} must export a default async function (T, check, ctx)`);
const base = baseArg || mod.base;
if (!base) usage('no base URL: pass one on the command line or export `base` from the scenario file');
const names = opt.profile ? [opt.profile] : mod.profiles || ['desktop', 'phone'];
for (const n of names) if (!PROFILES[n]) usage(`unknown profile "${n}" (known: ${Object.keys(PROFILES).join(', ')})`);

const results = [];
const pad = Math.max(...names.map((n) => n.length));
function note(profile, name, ok, detail) {
  results.push({ profile, name, ok });
  console.log(`${ok ? 'OK    ' : 'FAIL  '} ${profile.padEnd(pad)} | ${name}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);
}

for (const profile of names) {
  let T;
  try { T = await launch({ profile, port: opt.port, chrome: opt.chrome, software: opt.software }); }
  catch (e) { console.error('scenarios.mjs: ' + e.message); process.exit(2); }
  try {
    const openAbsolute = T.goto;
    T.goto = (path = '', options) => openAbsolute(new URL(path, base).href, options);
    T.capture = async (name) => (await T.screenshot(join(opt.captures, `${profile}-${name}${/\.(jpe?g|png)$/i.test(name) ? '' : '.jpg'}`))).file;
    T.pixelDiff = pixelDiff;
    const check = async (name, body) => {
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`still running after ${opt.caseTimeout} s`)), opt.caseTimeout * 1000); });
      try {
        const r = await Promise.race([body(), late]);
        const ok = Array.isArray(r) ? !!r[0] : !!r;
        note(profile, name, ok, Array.isArray(r) ? r[1] ?? '' : '');
        return ok;
      } catch (e) { note(profile, name, false, e.message); return false; }
      finally { clearTimeout(timer); }
    };
    try { await scenario(T, check, { profile, phone: T.view.phone, base }); }
    catch (e) { note(profile, 'the scenario ran to its end', false, e.message); }
    const errors = T.uniqueErrors();
    note(profile, 'no page errors', errors.length === 0, errors.slice(0, 4).join(' / '));
    if ((await T.eval('document.visibilityState').catch(() => 'visible')) !== 'visible') console.log(`note   ${profile.padEnd(pad)} | the page ended up hidden: a hidden page stops drawing frames, later cases may have tested a frozen game`);
    if (!T.gpu.webgl) console.log(`note   ${profile.padEnd(pad)} | this browser gives no WebGL context (no usable GPU? try --software)`);
    if (T.gpu.software) console.log(`note   ${profile.padEnd(pad)} | software rendering (${T.gpu.renderer}): frame-rate checks mean nothing here`);
  } finally { await T.close(); }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} cases passed${failed.length ? ' — failed: ' + failed.map((r) => `${r.profile} / ${r.name}`).join(' ; ') : ''}`);
process.exit(failed.length ? 1 : 0);
