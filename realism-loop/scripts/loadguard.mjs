#!/usr/bin/env node
// loadguard.mjs — keep a realism loop from making the machine unusable. No dependency, Node 22+.
//
// Two things: a reading of memory pressure, and one machine-wide lock so that a single live 3D
// instance of the game renders at any moment, whoever opens it (this script's sibling shots.mjs,
// an agent's own browser tool, a human).
import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, totalmem, platform } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HELP = `loadguard.mjs — one live 3D instance at a time, and a look at memory before starting

  node loadguard.mjs check                      memory and swap now, verdict ok / tight / busy
  node loadguard.mjs lock --who NAME            take the live-instance lock (waits for it), then open the game
  node loadguard.mjs unlock --who NAME          give it back as soon as the page is closed
  node loadguard.mjs status                     who holds the lock

Options
  --lease S        the lock frees itself after S seconds if nobody unlocks it (default 300)
  --wait S         how long "lock" waits for a busy lock before giving up (default 900)
  --lock-file P    lock path (default: <system temp dir>/realism-loop.live.lock, shared by every project
                   of this user on this machine: the GPU is shared too)
  --json           machine-readable output

Exit codes
  check   0 ok or tight, 3 busy (do not start a round; ask the human or wait)
  lock    0 taken, 4 still held by someone else after --wait
  unlock  0 released or already free, 5 held by another name (left untouched)
  2 bad usage

Why a lease and not a process id: the holder is often an agent whose shell call ends at once. If it
forgets to unlock, the lease ends the wait for everybody else. Take a lease as short as the look
you need, and renew it by locking again under the same name.`;

export const LOCK_FILE = join(tmpdir(), 'realism-loop.live.lock');
const now = () => Math.floor(Date.now() / 1000);
const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const num = (s) => parseFloat(String(s).replace(',', '.'));

/** Memory state of this machine. Fields are null when the platform does not give them. */
export function machineState() {
  const ramGB = totalmem() / 2 ** 30;
  let freePct = null, swapUsedGB = null, swapTotalGB = null, source = 'none';
  try {
    if (platform() === 'darwin') {
      const mp = execFileSync('memory_pressure', { encoding: 'utf8', timeout: 15000 });
      const m = mp.match(/free percentage:\s*(\d+)\s*%/);
      if (m) freePct = +m[1];
      const sw = execFileSync('sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8', timeout: 5000 });   // decimal comma in some locales
      const t = sw.match(/total = ([\d.,]+)M/), u = sw.match(/used = ([\d.,]+)M/);
      if (t && u) { swapTotalGB = num(t[1]) / 1024; swapUsedGB = num(u[1]) / 1024; }
      source = 'memory_pressure + vm.swapusage';
    } else if (platform() === 'linux') {
      const mi = Object.fromEntries(readFileSync('/proc/meminfo', 'utf8').split('\n').map((l) => l.match(/^(\w+):\s+(\d+)/)).filter(Boolean).map((m) => [m[1], +m[2] / 2 ** 20]));
      if (mi.MemTotal) freePct = Math.round((100 * (mi.MemAvailable ?? mi.MemFree)) / mi.MemTotal);
      swapTotalGB = mi.SwapTotal ?? null; swapUsedGB = mi.SwapTotal != null ? mi.SwapTotal - mi.SwapFree : null;
      source = '/proc/meminfo';
    }
  } catch { /* leave nulls: the verdict says "unknown" */ }
  let browsers = null;
  try {
    const ps = execFileSync('ps', ['-Ao', 'command'], { encoding: 'utf8', timeout: 8000, maxBuffer: 16 * 2 ** 20 });
    browsers = { renderers: (ps.match(/--type=renderer/g) || []).length, gpuProcesses: (ps.match(/--type=gpu-process/g) || []).length };
  } catch { /* Windows, or ps missing */ }
  // Thresholds come from one incident (see REFERENCE.md, load guard): 16 % free and swap at twice the RAM
  // made the desktop unusable; 76 % free with a few GB of swap was a calm machine.
  let verdict = 'unknown', why = 'this platform gives no memory reading; watch it yourself';
  if (freePct != null) {
    const swapHeavy = swapUsedGB != null && swapUsedGB > ramGB, swapSome = swapUsedGB != null && swapUsedGB > ramGB / 2;
    if (freePct < 20 || swapHeavy) { verdict = 'busy'; why = freePct < 20 ? `only ${freePct} % of memory is free` : `swap in use (${swapUsedGB.toFixed(1)} GB) exceeds the RAM (${ramGB.toFixed(0)} GB)`; }
    else if (freePct < 35 || swapSome) { verdict = 'tight'; why = freePct < 35 ? `${freePct} % of memory free` : `${swapUsedGB.toFixed(1)} GB of swap in use`; }
    else { verdict = 'ok'; why = `${freePct} % of memory free`; }
  }
  return { verdict, why, freePct, ramGB: +ramGB.toFixed(1), swapUsedGB: swapUsedGB == null ? null : +swapUsedGB.toFixed(1), swapTotalGB: swapTotalGB == null ? null : +swapTotalGB.toFixed(1), browsers, source };   // no host name: it often carries a person's name, and manifests get shared
}

function readLock(file) {
  try { const l = JSON.parse(readFileSync(file, 'utf8')); return l && typeof l.who === 'string' ? l : null; } catch { return null; }
}
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const stale = (l) => !l || l.until <= now() || (l.pid && !pidAlive(l.pid));

/** Who holds the lock now, or null. */
export function lockStatus(file = LOCK_FILE) {
  const l = readLock(file);
  return stale(l) ? null : { ...l, secondsLeft: l.until - now() };
}

/**
 * Takes the lock, waiting up to `wait` seconds. Returns { ok, waited, holder }.
 * Pass pid (your own process.pid) when the holder is a process that stays alive for the whole look:
 * the lock then also frees itself the moment that process dies.
 */
export async function acquireLock({ who, lease = 300, wait = 900, pid = null, file = LOCK_FILE, onWait = null } = {}) {
  if (!who) throw new Error('acquireLock needs a name (who)');
  const t0 = now();
  for (;;) {
    const cur = readLock(file);
    if (cur && !stale(cur) && cur.who !== who) {
      if (now() - t0 >= wait) return { ok: false, waited: now() - t0, holder: cur };
      if (onWait) onWait(cur);
      await sleep(Math.max(1, Math.min(5, cur.until - now(), wait - (now() - t0))));
      continue;
    }
    if (cur) rmSync(file, { force: true });          // stale, or ours: replace it
    try {
      const fd = openSync(file, 'wx');               // atomic: two takers cannot both create it
      writeFileSync(fd, JSON.stringify({ who, pid, since: now(), until: now() + lease }));
      closeSync(fd);
      return { ok: true, waited: now() - t0, holder: null };
    } catch (e) { if (e.code !== 'EEXIST') throw e; }   // someone was faster: look again
  }
}

/** Releases the lock if `who` holds it. Returns 'released' | 'free' | 'other'. */
export function releaseLock({ who, file = LOCK_FILE } = {}) {
  const cur = readLock(file);
  if (!cur || stale(cur)) { rmSync(file, { force: true }); return 'free'; }
  if (cur.who !== who) return 'other';
  rmSync(file, { force: true });
  return 'released';
}

// ---------------------------------------------------------------- command line
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const bad = (m) => { console.error(`loadguard.mjs: ${m}\nRun with --help for the options.`); process.exit(2); };
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(argv.length ? 0 : 2); }
  const cmd = argv[0], o = { who: null, lease: 300, wait: 900, file: LOCK_FILE, json: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], v = () => (i + 1 < argv.length ? argv[++i] : bad(`${a} needs a value`));
    if (a === '--who') o.who = v(); else if (a === '--lease') o.lease = +v(); else if (a === '--wait') o.wait = +v();
    else if (a === '--lock-file') o.file = v(); else if (a === '--json') o.json = true; else bad(`unknown option ${a}`);
  }
  if (!(o.lease > 0) || !(o.wait >= 0)) bad('--lease and --wait expect seconds');
  if (cmd === 'check') {
    const s = machineState();
    if (o.json) console.log(JSON.stringify(s));
    else {
      console.log(`${s.verdict.toUpperCase()}  ${s.why}`);
      console.log(`  memory free ${s.freePct ?? '?'} %   RAM ${s.ramGB} GB   swap used ${s.swapUsedGB ?? '?'} of ${s.swapTotalGB ?? '?'} GB   (${s.source})`);
      if (s.browsers) console.log(`  browser processes: ${s.browsers.renderers} tabs or frames, ${s.browsers.gpuProcesses} GPU process(es)`);
      const held = lockStatus(o.file);
      console.log(held ? `  live-instance lock: held by ${held.who} for ${held.secondsLeft} s more` : '  live-instance lock: free');
      if (s.verdict === 'busy') console.log('  Do not start a round now. Close live game pages, or ask the human whether to wait or to run later.');
      if (s.verdict === 'tight') console.log('  One live instance only, small viewport, and check again between owners.');
    }
    process.exit(s.verdict === 'busy' ? 3 : 0);
  } else if (cmd === 'lock') {
    if (!o.who) bad('lock needs --who NAME');
    let told = false;
    const r = await acquireLock({ who: o.who, lease: o.lease, wait: o.wait, file: o.file, onWait: (h) => { if (!told && !o.json) { console.log(`waiting: ${h.who} holds the live instance for up to ${h.until - now()} s more`); told = true; } } });
    if (o.json) console.log(JSON.stringify(r));
    else console.log(r.ok ? `locked for ${o.who}, ${o.lease} s lease (waited ${r.waited} s). Open ONE page, look, close it, then unlock.` : `not taken: ${r.holder.who} still holds it after ${r.waited} s`);
    process.exit(r.ok ? 0 : 4);
  } else if (cmd === 'unlock') {
    if (!o.who) bad('unlock needs --who NAME');
    const r = releaseLock({ who: o.who, file: o.file });
    if (o.json) console.log(JSON.stringify({ result: r }));
    else console.log(r === 'released' ? `released by ${o.who}` : r === 'free' ? 'already free' : `held by another name (${lockStatus(o.file)?.who}); left untouched`);
    process.exit(r === 'other' ? 5 : 0);
  } else if (cmd === 'status') {
    const held = lockStatus(o.file);
    if (o.json) console.log(JSON.stringify(held));
    else console.log(held ? `held by ${held.who}, ${held.secondsLeft} s left${held.pid ? `, process ${held.pid}` : ''}` : 'free');
    process.exit(0);
  } else bad(`unknown command "${cmd}"`);
}
