#!/usr/bin/env node
// What will a link to this page look like when someone shares it, and can a search
// engine tell what the page is? This reads the <head> the way a crawler does (it does
// not run JavaScript) and reports the tags that are missing or weak.
//
// A page with no og:image shares as a naked URL. A page whose og:image is a relative
// path, or still points at localhost or at last month's domain, shares exactly the same
// way, and nothing in the browser tells you. So this is a check to run on the built
// files before every release, not once.
//
// It also refuses a page that still shows a template placeholder ({{AUTHOR_NAME}}): a
// value nobody answered must not reach the public site by accident.
//
// Node 22+, no dependency.

import { readFile, stat, readdir } from 'node:fs/promises';
import path from 'node:path';

const HELP = `Usage: node check_meta.mjs <page.html | folder | https://url> [...] [options]

Reports missing or weak share and SEO tags, and template placeholders ({{LIKE_THIS}})
left anywhere in a page. Give built pages, not sources.

  --root <dir>     the site's folder: lets the check open the share image and the icons,
                   compare their real size with what the tags declare, and weigh them
  --site <origin>  the public address, e.g. https://example.com : every absolute URL in
                   the tags must live there (catches localhost and a previous domain)
  --strict         warnings also make the exit code 1
  --json           print the findings as JSON
  -h, --help       this text

Levels
  ERROR  the shared link will be bare, broken or wrong, or the page shows a placeholder
  WARN   it works, but weaker than it should be
  note   worth a look

Exit codes: 0 no error, 1 at least one error (or warning with --strict), 2 usage error`;

const UA = 'check-meta/1.0 (static site release check)';

function usage(msg) { console.error(`check_meta: ${msg}\n\n${HELP}`); process.exit(2); }

function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return named[e.toLowerCase()] ?? m;
  });
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

// Width and height of a PNG or JPEG, from its header.
function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: 'png' };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), type: 'jpeg' };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

function parse(html) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  const htmlTag = clean.match(/<html\b[^>]*>/i);
  const titles = [...clean.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => decode(m[1]).replace(/\s+/g, ' ').trim());
  const metas = [...clean.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const links = [...clean.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const all = (key) => metas.filter((m) => (m.property || m.name || '').toLowerCase() === key).map((m) => (m.content ?? '').trim());
  const rel = (name) => links.filter((l) => (l.rel || '').toLowerCase().split(/\s+/).includes(name)).map((l) => l.href || '');
  // Everything but the tags checked one by one below: the visible text, links, <html lang>.
  const rest = clean.replace(/<title\b[\s\S]*?<\/title>/gi, '').replace(/<(meta|link)\b[^>]*>/gi, '');
  return { lang: htmlTag ? attrs(htmlTag[0]).lang : undefined, titles, metas, all, rel, rest, charset: metas.some((m) => 'charset' in m) || /charset=/i.test(clean.slice(0, 2000)) };
}

async function checkPage(label, html, pageUrl, o) {
  const f = [];
  const add = (level, tag, msg) => f.push({ level, tag, msg });
  const p = parse(html);
  const one = (key) => {
    const v = p.all(key);
    if (v.length > 1) add('WARN', key, `declared ${v.length} times (${v.map((x) => JSON.stringify(x.slice(0, 40))).join(', ')}): crawlers keep one, not necessarily the one you want`);
    return v[0];
  };
  const isAbs = (u) => /^https?:\/\//i.test(u || '');
  const isLocal = (u) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.)/i.test(u || '');

  // A template pasted and not filled in
  const raw = [...p.titles, ...p.metas.map((m) => m.content || ''), ...p.rel('canonical'), ...p.rel('icon'), ...p.rel('apple-touch-icon')];
  const left = [...new Set(raw.flatMap((v) => v.match(/\{\{[^}]*\}\}/g) || []))];
  if (left.length) add('ERROR', 'placeholders', `still in the tags: ${left.slice(0, 4).map((x) => x.slice(0, 40)).join(' ')}${left.length > 4 ? ' ...' : ''}`);
  // ... or in the page itself. Only the templates' own spelling ({{UPPER_CASE}} or
  // {{e.g. ...}}): a script framework's {{ expression }} is left alone.
  const shownLeft = [...new Set(p.rest.match(/\{\{\s*(?:[A-Z][A-Z0-9_]*\b|e\.g\.)[^}]*\}\}/g) || [])];
  if (shownLeft.length) add('ERROR', 'page text', `${shownLeft.length} placeholder${shownLeft.length > 1 ? 's' : ''} still in the page: ${shownLeft.slice(0, 4).map((x) => (x.length > 40 ? x.slice(0, 38) + '..' : x)).join(' ')}${shownLeft.length > 4 ? ' ...' : ''}. Fill ${shownLeft.length > 1 ? 'them' : 'it'}, or remove ${shownLeft.length > 1 ? 'their sections' : 'its section'}, before this page goes public`);

  // Basics a crawler and a phone need
  if (!p.lang) add('WARN', 'html lang', 'missing: search engines and screen readers guess the language');
  if (!p.charset) add('WARN', 'charset', 'no <meta charset>: accents may break in previews');
  if (!one('viewport')) add('WARN', 'viewport', 'missing: the page will be shown zoomed out on phones');

  // Title and description
  if (p.titles.length === 0 || !p.titles[0]) add('ERROR', 'title', 'missing: the tab, the search result and the fallback share title all come from it');
  else {
    if (p.titles.length > 1) add('WARN', 'title', `${p.titles.length} <title> elements`);
    const n = [...p.titles[0]].length;
    if (n < 10) add('WARN', 'title', `only ${n} characters ("${p.titles[0]}"): say what the page is`);
    if (n > 65) add('WARN', 'title', `${n} characters: search results cut around 60`);
  }
  const desc = one('description');
  if (!desc) add('ERROR', 'description', 'missing: search engines will pick a random sentence, share cards may show none');
  else {
    const n = [...desc].length;
    if (n < 50) add('WARN', 'description', `only ${n} characters: one full sentence that says what this is and why open it`);
    if (n > 170) add('WARN', 'description', `${n} characters: cut around 155-160 in search results`);
  }
  const robots = one('robots');
  if (robots && /noindex/i.test(robots)) add('WARN', 'robots', `"${robots}": this page asks not to be indexed. Intended?`);

  // Canonical
  const canon = p.rel('canonical');
  if (canon.length === 0) add('WARN', 'canonical', 'missing: the same page reachable at two addresses (/page and /page.html, with and without ?query) splits its ranking');
  else {
    if (canon.length > 1) add('WARN', 'canonical', `declared ${canon.length} times`);
    if (!isAbs(canon[0])) add('ERROR', 'canonical', `"${canon[0]}" is not an absolute URL`);
  }

  // Open Graph: what messengers and social networks read
  const ogTitle = one('og:title'), ogDesc = one('og:description'), ogImage = one('og:image'), ogUrl = one('og:url');
  if (!ogTitle) add('ERROR', 'og:title', 'missing: no title on the share card');
  if (!ogDesc) add(desc ? 'WARN' : 'ERROR', 'og:description', 'missing' + (desc ? ': some apps fall back to the description, not all' : ''));
  if (!one('og:type')) add('WARN', 'og:type', 'missing (use "website")');
  if (!one('og:site_name')) add('note', 'og:site_name', 'missing: the small line above the title in some apps');
  if (!one('og:locale')) add('note', 'og:locale', 'missing (e.g. en_US, fr_FR)');
  if (!ogUrl) add('WARN', 'og:url', 'missing: shares of ?utm or ?v=2 variants are counted as different pages');
  else if (!isAbs(ogUrl)) add('ERROR', 'og:url', `"${ogUrl}" is not an absolute URL`);
  if (ogUrl && canon[0] && isAbs(ogUrl) && isAbs(canon[0]) && ogUrl.replace(/\/$/, '') !== canon[0].replace(/\/$/, '')) add('WARN', 'og:url', `"${ogUrl}" differs from the canonical "${canon[0]}"`);

  if (!ogImage) add('ERROR', 'og:image', 'missing: the link will be shared with no picture');
  else if (!isAbs(ogImage)) add('ERROR', 'og:image', `"${ogImage}" is a relative path: crawlers need a full https:// address`);
  else if (/^http:\/\//i.test(ogImage) && !isLocal(ogImage)) add('WARN', 'og:image', 'served over http: use https, as for the page');
  const w = one('og:image:width'), h = one('og:image:height');
  if (ogImage && (!w || !h)) add('WARN', 'og:image:width/height', 'missing: declaring the size lets an app lay the card out before it has downloaded the picture');
  if (ogImage && !one('og:image:alt')) add('WARN', 'og:image:alt', 'missing: describe the picture for people who cannot see it');
  const card = one('twitter:card');
  if (!card) add('WARN', 'twitter:card', 'missing: add "summary_large_image" to get the wide picture where this tag is read');
  else if (ogImage && card !== 'summary_large_image') add('note', 'twitter:card', `"${card}": "summary_large_image" shows the wide picture`);

  // Icons
  const icons = p.rel('icon'), touch = p.rel('apple-touch-icon');
  if (icons.length === 0) add('WARN', 'link rel=icon', 'missing: the browser tab shows a blank icon unless /favicon.ico exists');
  if (touch.length === 0) add('WARN', 'link rel=apple-touch-icon', 'missing: a phone has no icon to show when the page is added to the home screen');
  const themes = p.metas.filter((m) => (m.name || '').toLowerCase() === 'theme-color' && !m.media);
  if (themes.length > 1) add('WARN', 'theme-color', `declared ${themes.length} times with no media="..." to tell them apart (${themes.map((m) => m.content).join(', ')}): only one applies`);

  // Addresses that should not ship
  const urls = [['canonical', canon[0]], ['og:url', ogUrl], ['og:image', ogImage]].filter(([, u]) => isAbs(u));
  for (const [tag, u] of urls) {
    if (isLocal(u)) add('ERROR', tag, `"${u}" is a local address: nobody outside this machine can reach it`);
    else if (o.site && new URL(u).origin !== o.site) add('ERROR', tag, `"${u}" is not on ${o.site}: a previous or wrong domain left in the tags`);
  }
  if (pageUrl && ogUrl && isAbs(ogUrl) && new URL(ogUrl).origin !== new URL(pageUrl).origin) add('WARN', 'og:url', `points to ${new URL(ogUrl).origin}, the page was fetched from ${new URL(pageUrl).origin}`);

  // The files behind the tags
  if (o.root) {
    const local = (u) => {
      if (!u) return null;
      let pth;
      try { pth = isAbs(u) ? new URL(u).pathname : new URL(u, 'http://x/').pathname; } catch { return null; }
      const abs = path.resolve(o.root, '.' + decodeURIComponent(pth));
      return abs.startsWith(path.resolve(o.root)) ? abs : null;
    };
    const open = async (tag, u) => {
      const file = local(u);
      if (!file) return null;
      try { return { file, buf: await readFile(file) }; } catch { add('ERROR', tag, `"${u}": no such file in the site folder (${path.join(o.root, path.relative(path.resolve(o.root), file))})`); return null; }
    };
    if (ogImage) {
      const img = await open('og:image', ogImage);
      if (img) {
        const size = imageSize(img.buf);
        const kb = Math.round(img.buf.length / 1024);
        if (!size) add('note', 'og:image', `${path.basename(img.file)} is neither PNG nor JPEG: the safest formats for share cards`);
        else {
          if (w && h && (Number(w) !== size.w || Number(h) !== size.h)) add('ERROR', 'og:image:width/height', `tags say ${w}x${h}, the file is ${size.w}x${size.h}`);
          const ratio = size.w / size.h;
          if (size.w < 1200) add('WARN', 'og:image', `${size.w}x${size.h}: under 1200 px wide it is shown small or blurred`);
          if (Math.abs(ratio - 1200 / 630) > 0.05) add('WARN', 'og:image', `${size.w}x${size.h} is not the 1.91:1 ratio (1200x630): it will be cropped`);
        }
        if (kb > 300) add('WARN', 'og:image', `${kb} KB: heavy for a crawler in a hurry, aim under 300 KB`);
      }
    }
    for (const [tag, list] of [['link rel=icon', icons], ['link rel=apple-touch-icon', touch]]) {
      for (const u of list) {
        const img = await open(tag, u);
        const size = img && imageSize(img.buf);
        if (size && tag.includes('apple') && (size.w < 180 || size.w !== size.h)) add('WARN', tag, `${size.w}x${size.h}: iPhones want a square of 180 px`);
      }
    }
  }
  return { page: label, findings: f };
}

async function expand(target) {
  if (/^https?:\/\//i.test(target)) return [{ label: target, url: target }];
  let st;
  try { st = await stat(target); } catch { usage(`no such file or folder: ${target}`); }
  if (st.isFile()) return [{ label: target, file: target }];
  const out = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) await walk(p); }
      else if (/\.html?$/i.test(e.name)) out.push({ label: p, file: p });
    }
  };
  await walk(target);
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

async function main() {
  const argv = process.argv.slice(2);
  const o = { targets: [], strict: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => (i + 1 < argv.length ? argv[++i] : usage(`${a} needs a value`));
    if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
    else if (a === '--root') o.root = val();
    else if (a === '--site') { try { o.site = new URL(val()).origin; } catch { usage('--site wants an address like https://example.com'); } }
    else if (a === '--strict') o.strict = true;
    else if (a === '--json') o.json = true;
    else if (a.startsWith('--')) usage(`unknown option ${a}`);
    else o.targets.push(a);
  }
  if (o.targets.length === 0) usage('give at least one HTML file, folder or URL');
  if (o.root) { try { if (!(await stat(o.root)).isDirectory()) throw 0; } catch { usage(`--root is not a folder: ${o.root}`); } }

  const pages = (await Promise.all(o.targets.map(expand))).flat();
  if (pages.length === 0) usage('no HTML page found in what you gave');
  const results = [];
  for (const pg of pages) {
    let html;
    if (pg.url) {
      try {
        const res = await fetch(pg.url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) { results.push({ page: pg.label, findings: [{ level: 'ERROR', tag: 'page', msg: `answers ${res.status}` }] }); continue; }
        html = await res.text();
      } catch (e) { results.push({ page: pg.label, findings: [{ level: 'ERROR', tag: 'page', msg: `cannot be fetched (${e?.cause?.code || e.name})` }] }); continue; }
    } else html = await readFile(pg.file, 'utf8');
    results.push(await checkPage(pg.label, html, pg.url, o));
  }

  const count = (lvl) => results.reduce((n, r) => n + r.findings.filter((x) => x.level === lvl).length, 0);
  const errors = count('ERROR'), warns = count('WARN');
  if (o.json) console.log(JSON.stringify({ pages: results, errors, warnings: warns }, null, 2));
  else {
    for (const r of results) {
      const bad = r.findings.filter((x) => x.level !== 'note').length;
      console.log(`\n${r.page}${r.findings.length === 0 ? '  ok' : bad === 0 ? '  ok, with notes' : ''}`);
      for (const lvl of ['ERROR', 'WARN', 'note']) for (const x of r.findings.filter((y) => y.level === lvl)) console.log(`  ${lvl.padEnd(5)} ${x.tag}: ${x.msg}`);
    }
    if (results.length > 3) {
      // The same gap usually repeats on every generated page: show it once, with its count.
      const groups = new Map();
      for (const r of results) for (const x of r.findings.filter((y) => y.level !== 'note')) {
        const k = `${x.level.padEnd(5)} ${x.tag}`;
        groups.set(k, (groups.get(k) || 0) + 1);
      }
      console.log('\nBy tag:');
      for (const [k, n] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1))) console.log(`  ${k}  on ${n} page${n > 1 ? 's' : ''}`);
    }
    console.log(`\n${results.length} page${results.length > 1 ? 's' : ''}: ${errors} error${errors === 1 ? '' : 's'}, ${warns} warning${warns === 1 ? '' : 's'}.` + (o.root ? '' : ' (no --root: the share image and icons were not opened)'));
  }
  process.exit(errors > 0 || (o.strict && warns > 0) ? 1 : 0);
}

main().catch((e) => { console.error(`check_meta: ${e?.stack || e}`); process.exit(2); });
