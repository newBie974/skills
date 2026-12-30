#!/usr/bin/env node
// Is the live site the build you just made?
//
// A deploy command that prints "Success" proves nothing, and a deploy command whose
// output you filtered proves even less. The only evidence is the public URL itself:
// this script fetches it and compares it with the build folder on disk.
//
//   1. the live entry page references the same assets as the build's entry page
//      (bundlers put a content hash in file names: a different name = a different build)
//   2. the live entry page is byte-identical to the build's (catches a text-only change)
//   3. every asset the entry references, and every code chunk of the build, answers 200
//      with the same bytes (catches a half-propagated upload and lazy chunks that 404)
//   4. the extra paths you name answer 200, following redirects (hosts often serve
//      /page.html at /page), and are not the entry page in disguise (SPA fallback)
//
// Hosts take seconds to a minute to propagate, and during that window the site can be
// a mix of old and new files. So the script retries until everything matches or the
// waiting time is spent. Only the final state decides the exit code.
//
// Node 22+, no dependency.

import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HELP = `Usage: node verify_live.mjs --build <dir> --url <https://site/> [options]

Compares a build folder with what the public URL really serves.

  --build <dir>        the folder you deployed (dist, build, public, _site ...)
  --url <url>          public address of the site (its entry page)
  --entry <file>       entry page inside the build folder (default: index.html)
  --path <p>           extra path, from the site root, that must answer 200 with
                       redirects followed (repeatable); compared with the build's file
                       when there is one. e.g. --path /credits.html --path /world/meta.json
  --expect <p::text>   path whose body must contain this text (repeatable)
                       e.g. --expect "/credits::Third-party assets"
  --all                check every file of the build, not only entry, assets and code chunks
                       (files over 1 MB are compared by announced size, without
                       downloading them; the others byte for byte)
  --wait <seconds>     keep retrying while the host propagates (default: 120);
                       0 = one round, enough against a local server
  --interval <seconds> pause between two rounds (default: 5)
  --timeout <seconds>  per request (default: 20)
  --loose-html         HTML pages may differ byte-for-byte from the build (for hosts that
                       rewrite HTML); referenced assets must still match
  --json               print the result as JSON on stdout (progress goes to stderr)
  -h, --help           this text

Exit codes
  0  the live site is this build
  1  it is not, even after waiting: stale, incomplete, or another site
  2  usage error, or the build folder is not usable
  3  the site could not be reached at all (DNS, refused, timeout)`;

const UA = 'verify-live/1.0 (static site release check)';
const CODE_EXT = new Set(['.js', '.mjs', '.css']);
const HTML_EXT = new Set(['.html', '.htm']);
const BIG = 1024 * 1024; // with --all, larger files are compared by size, not by content

function usage(msg) {
  console.error(`verify_live: ${msg}\n\n${HELP}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = { entry: 'index.html', paths: [], expects: [], wait: 120, interval: 5, timeout: 20, all: false, looseHtml: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => (i + 1 < argv.length ? argv[++i] : usage(`${a} needs a value`));
    if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
    else if (a === '--build') o.build = val();
    else if (a === '--url') o.url = val();
    else if (a === '--entry') o.entry = val();
    else if (a === '--path') o.paths.push(val());
    else if (a === '--expect') {
      const v = val(), k = v.indexOf('::');
      if (k < 1) usage(`--expect wants "path::text", got "${v}"`);
      o.expects.push({ path: v.slice(0, k), text: v.slice(k + 2) });
    }
    else if (a === '--all') o.all = true;
    else if (a === '--loose-html') o.looseHtml = true;
    else if (a === '--json') o.json = true;
    else if (a === '--wait' || a === '--interval' || a === '--timeout') {
      const n = Number(val());
      if (!Number.isFinite(n) || n < 0) usage(`${a} wants a number of seconds`);
      o[a.slice(2)] = n;
    }
    else usage(`unknown option ${a}`);
  }
  if (!o.build) usage('--build is required');
  if (!o.url) usage('--url is required');
  return o;
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}

// Files the entry page loads from its own site: scripts, stylesheets, preloads, icons.
function refsOf(html, pageUrl) {
  const refs = new Set();
  const origin = new URL(pageUrl).origin;
  const noComments = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of noComments.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const raw = m[1].toLowerCase() === 'script' ? a.src : a.href;
    if (!raw || /^(data|blob|mailto|javascript):/i.test(raw)) continue;
    if (m[1].toLowerCase() === 'link' && !/\b(stylesheet|modulepreload|preload|icon|apple-touch-icon|manifest)\b/i.test(a.rel || '')) continue;
    let u;
    try { u = new URL(raw, pageUrl); } catch { continue; }
    if (u.origin !== origin) continue;
    refs.add(u.pathname + u.search);
  }
  return refs;
}

async function walk(dir, base = dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, base, out);
    else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

// peek: read the status and the announced size, then drop the body. Used for large
// files: HEAD is not reliable for this (some hosts answer it without a size, some
// refuse it), while a GET announces the size before the first byte of the body.
async function request(url, { peek = false, timeout }) {
  const chain = [];
  let cur = url;
  try {
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(cur, {
        redirect: 'manual',
        headers: { 'user-agent': UA, accept: '*/*', ...(peek ? { 'accept-encoding': 'identity' } : {}) },
        signal: AbortSignal.timeout(timeout * 1000),
      });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        chain.push({ status: res.status, from: cur });
        cur = new URL(loc, cur).href;
        try { await res.body?.cancel(); } catch { /* nothing to cancel */ }
        continue;
      }
      let body = Buffer.alloc(0);
      if (peek) { try { await res.body?.cancel(); } catch { /* already closed */ } }
      else body = Buffer.from(await res.arrayBuffer());
      const size = res.headers.get('content-encoding') ? null : res.headers.get('content-length');
      return { ok: true, status: res.status, url: cur, chain, body, size: size === null ? null : Number(size) };
    }
    return { ok: true, status: 0, url: cur, chain, body: Buffer.alloc(0), error: 'more than 5 redirects' };
  } catch (e) {
    const why = e?.cause?.code || e?.cause?.message || e?.name || String(e);
    return { ok: false, status: 0, url: cur, chain, body: Buffer.alloc(0), error: why };
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// Where two byte strings start to differ, with a little context: enough to tell
// "the host injected a script" from "this is last week's text".
function firstDiff(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  const cut = (buf) => JSON.stringify(buf.subarray(Math.max(0, i - 30), i + 50).toString('utf8'));
  return `first difference at byte ${i}: build has ${cut(a)}, live has ${cut(b)}`;
}

const shown = (u) => { const x = new URL(u); return x.pathname + x.search; };
const chainText = (r) => [...r.chain.map((c) => `${shown(c.from)} ${c.status}`), `${shown(r.url)} ${r.status || r.error}`].join(' -> ');

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const log = (...a) => (o.json ? console.error(...a) : console.log(...a));

  let base;
  try { base = new URL(o.url); } catch { usage(`--url is not a URL: ${o.url}`); }
  if (!/^https?:$/.test(base.protocol)) usage('--url must start with http:// or https://');
  // The site root is the folder of the entry URL: https://host/game/ or https://host/
  let rootPath = base.pathname;
  if (!rootPath.endsWith('/')) rootPath = path.posix.extname(rootPath) ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : rootPath + '/';
  const siteRoot = new URL(rootPath, base.origin);
  // https://host/ or https://host/game/ -> the folder; https://host/play.html -> that page
  const entryUrl = path.posix.extname(base.pathname) ? new URL(base.pathname, base.origin).href : siteRoot.href;
  const bare = (u) => { const x = new URL(u); x.search = ''; x.hash = ''; return x.href; };

  const buildDir = path.resolve(o.build);
  let entryLocal;
  try {
    if (!(await stat(buildDir)).isDirectory()) throw new Error('not a folder');
    entryLocal = await readFile(path.join(buildDir, o.entry));
  } catch (e) {
    console.error(`verify_live: cannot read ${path.join(o.build, o.entry)} (${e.code || e.message}). Build first, and point --build at the folder you deploy.`);
    process.exit(2);
  }

  const toLocal = (urlPath) => {
    let rel = decodeURIComponent(urlPath.split('?')[0]);
    rel = rel.startsWith(siteRoot.pathname) ? rel.slice(siteRoot.pathname.length) : rel.replace(/^\/+/, '');
    const abs = path.resolve(buildDir, rel);
    return abs === buildDir || abs.startsWith(buildDir + path.sep) ? abs : null;
  };
  const toUrl = (rel) => new URL(rel.split('/').map(encodeURIComponent).join('/'), siteRoot).href;

  const files = await walk(buildDir);
  const localRefs = refsOf(entryLocal.toString('utf8'), entryUrl);

  // What must be on the host with the same bytes.
  const assets = new Map(); // url -> { rel, why, deep }
  for (const ref of localRefs) {
    const abs = toLocal(ref);
    if (abs) assets.set(new URL(ref, entryUrl).href, { rel: path.relative(buildDir, abs).split(path.sep).join('/'), why: 'referenced by the entry page', deep: true });
  }
  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    const url = toUrl(rel);
    if (assets.has(url) || rel === o.entry) continue;
    if (CODE_EXT.has(ext)) assets.set(url, { rel, why: 'code chunk', deep: true });
    else if (o.all && !HTML_EXT.has(ext)) assets.set(url, { rel, why: 'file of the build', deep: (await stat(path.join(buildDir, rel))).size <= BIG });
  }
  // HTML pages other than the entry are checked as paths: hosts redirect them.
  const pagePaths = new Set(o.paths);
  if (o.all) for (const rel of files) if (HTML_EXT.has(path.extname(rel).toLowerCase()) && rel !== o.entry) pagePaths.add('/' + rel);
  for (const e of o.expects) pagePaths.add(e.path);

  log(`build  ${buildDir}  (${files.length} files, entry ${o.entry}, ${localRefs.size} same-site references)`);
  log(`live   ${entryUrl}`);
  const bySize = [...assets.values()].filter((a) => !a.deep).length;
  log(`checks ${assets.size - bySize} files by content${bySize ? `, ${bySize} large files by size` : ''}, ${pagePaths.size} extra paths; waiting up to ${o.wait}s`);

  const t0 = Date.now();
  const elapsed = () => Math.round((Date.now() - t0) / 1000);
  const passed = new Set(); // assets already seen identical on the host
  const blind = new Set();  // large files that answer, but whose size the host does not announce
  let round = 0, last = null;

  for (;;) {
    round++;
    const problems = [], notes = [], seen = [];
    let unreachable = false, staleEntry = false, noEntry = false, entryDiffers = false;

    const live = await request(entryUrl, { timeout: o.timeout });
    if (!live.ok) { unreachable = true; problems.push(`the site does not answer (${live.error})`); }
    else if (live.status !== 200) { noEntry = true; problems.push(`the entry page answers ${chainText(live)}`); }
    else {
      const liveRefs = refsOf(live.body.toString('utf8'), live.url);
      const gone = [...localRefs].filter((r) => !liveRefs.has(r));
      const other = [...liveRefs].filter((r) => !localRefs.has(r));
      if (gone.length) {
        staleEntry = true;
        problems.push(`the live page is another build: it does not reference ${gone.join(', ')}${other.length ? ` and references ${other.join(', ')} instead` : ''}`);
      } else if (!live.body.equals(entryLocal)) {
        const extra = other.length ? ` It also loads ${other.join(', ')}, which the build does not: added by the host?` : '';
        const msg = `the live entry page references the build's assets but is not byte-identical to ${o.entry} (${live.body.length} vs ${entryLocal.length} bytes); ${firstDiff(entryLocal, live.body)}.${extra}`;
        if (o.looseHtml) notes.push(msg); else { entryDiffers = true; problems.push(msg); }
      }
    }

    if (!unreachable) {
      const todo = [...assets].filter(([url]) => !passed.has(url));
      const res = await pool(todo, 8, async ([url, a]) => {
        if (!a.deep) {
          const size = (await stat(path.join(buildDir, a.rel))).size;
          const h = await request(url, { peek: true, timeout: o.timeout });
          if (!h.ok) return { url, a, good: false, what: h.error };
          if (h.status !== 200) return { url, a, good: false, what: chainText(h) };
          if (h.size === null) return { url, a, good: true, blind: true };
          return h.size === size ? { url, a, good: true } : { url, a, good: false, what: `${h.size} bytes on the host, ${size} in the build` };
        }
        const local = await readFile(path.join(buildDir, a.rel));
        const r = await request(url, { timeout: o.timeout });
        if (!r.ok) return { url, a, good: false, what: r.error };
        if (r.status !== 200) return { url, a, good: false, what: chainText(r) };
        if (!r.body.equals(local)) return { url, a, good: false, what: live.ok && r.body.equals(live.body) ? 'answers 200 with the entry page instead of the file (the host falls back to the entry for unknown paths)' : `answers 200 with different content (${r.body.length} vs ${local.length} bytes)` };
        return { url, a, good: true };
      });
      for (const r of res) {
        if (r.good) { passed.add(r.url); if (r.blind) blind.add(r.url); }
        else problems.push(`${new URL(r.url).pathname} (${r.a.why}): ${r.what}`);
      }

      for (const p of pagePaths) {
        const url = new URL(p.replace(/^\/+/, ''), siteRoot).href;
        const r = await request(url, { timeout: o.timeout });
        const line = chainText(r);
        seen.push(line);
        if (!r.ok) { problems.push(`${p}: ${r.error}`); continue; }
        if (r.status !== 200) { problems.push(`${p}: ${line}`); continue; }
        const isEntry = [entryUrl, siteRoot.href, new URL(o.entry, siteRoot).href, live.url].includes(bare(r.url));
        if (!isEntry && live.ok && live.status === 200 && r.body.equals(live.body)) {
          problems.push(`${p}: answers 200 with the entry page, so this 200 proves nothing (the host falls back to the entry for unknown paths)`);
          continue;
        }
        const clean = toLocal(new URL(url).pathname);
        let local = null;
        for (const cand of clean ? [clean, clean + '.html', path.join(clean, 'index.html')] : []) {
          try { if ((await stat(cand)).isFile()) { local = await readFile(cand); break; } } catch { /* try the next spelling */ }
        }
        if (local && !r.body.equals(local)) {
          const msg = `${p}: served, but not byte-identical to the build (${r.body.length} vs ${local.length} bytes); ${firstDiff(local, r.body)}`;
          const html = /<html[\s>]/i.test(local.subarray(0, 2000).toString('utf8'));
          if (o.looseHtml && html) notes.push(msg); else problems.push(msg);
        }
        for (const e of o.expects.filter((x) => x.path === p)) {
          if (!r.body.toString('utf8').includes(e.text)) problems.push(`${p}: the text ${JSON.stringify(e.text)} is not in the page`);
        }
      }
    }

    const same = last && last.problems.join('\n') === problems.join('\n');
    last = { round, problems, notes, seen, unreachable, staleEntry, noEntry, entryDiffers };
    if (!problems.length) break;
    const left = o.wait - (Date.now() - t0) / 1000;
    log(same ? `round ${round} at ${elapsed()}s: unchanged` : `round ${round} at ${elapsed()}s: ${problems.length} problem${problems.length > 1 ? 's' : ''}, first: ${problems[0].slice(0, 220)}`);
    if (left <= 0) break;
    await sleep(Math.min(o.interval, Math.max(left, 0.2)));
  }

  const ok = last.problems.length === 0;
  const result = {
    ok, url: entryUrl, build: buildDir, rounds: last.round, seconds: elapsed(),
    assetsChecked: assets.size, assetsIdentical: passed.size - blind.size, assetsPresentOnly: blind.size, paths: last.seen, problems: last.problems, notes: last.notes,
  };
  if (o.json) console.log(JSON.stringify(result, null, 2));

  for (const s of last.seen) log(`path   ${s}`);
  for (const n of last.notes) log(`note   ${n}`);
  if (ok) {
    log(`\nLIVE == BUILD  ${entryUrl} serves this build: entry page identical${last.notes.length ? ' in its references' : ''}, ${passed.size - blind.size}/${assets.size} files identical${blind.size ? ` (+${blind.size} large files present, size not announced by the host)` : ''}${last.seen.length ? `, ${last.seen.length} extra path${last.seen.length > 1 ? 's' : ''} good` : ''}. Reached after ${elapsed()}s (${last.round} round${last.round > 1 ? 's' : ''}).`);
    process.exit(0);
  }
  for (const p of last.problems.slice(0, 25)) log(`FAIL   ${p}`);
  if (last.problems.length > 25) log(`       ... and ${last.problems.length - 25} more`);
  if (last.unreachable) {
    log(`\nUNREACHABLE  ${entryUrl} did not answer after ${elapsed()}s. Check the address and the network before blaming the deploy.`);
    process.exit(3);
  }
  log(`\nLIVE != BUILD  after ${elapsed()}s and ${last.round} round${last.round > 1 ? 's' : ''}.`);
  log(last.noEntry
    ? 'This address does not serve an entry page. Check the URL (sub-folder, trailing slash, the right project) before anything else.'
    : last.staleEntry
      ? 'The public page still belongs to another build. Most likely the deploy never happened: rerun the deploy command and read its whole output, unfiltered. Otherwise you deployed another folder, or this is not the address you deployed to.'
      : last.entryDiffers
        ? 'Same code, but the page itself differs. Read the difference above: old text means the deploy did not happen (only HTML changed, so no file name moved); added markup means the host rewrites HTML, and --loose-html is the honest setting for it.'
        : 'The entry page is right but the site is incomplete or altered. If you deployed seconds ago, wait and rerun; if it persists, the upload is partial or a file kept its name while its content changed.');
  process.exit(1);
}

main().catch((e) => { console.error(`verify_live: ${e?.stack || e}`); process.exit(2); });
