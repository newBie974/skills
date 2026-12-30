#!/usr/bin/env node
// Checks a served site the way a crawler meets it: robots.txt, sitemap.xml, llms.txt, then every
// address of the sitemap (answers 200 without redirect, canonical, title, description, share
// image, JSON-LD, readable text without JavaScript). Works on a local server or on the live site.
import { parseArgs } from './lib.mjs';

const HELP = `check_site.mjs  check what a served site really gives to search and AI crawlers

Usage
  node check_site.mjs --url https://example.org [options]
  node check_site.mjs --url http://localhost:8000        (a local server on the build folder)

Options
  --url <address>   where the site answers. When it differs from the addresses written in
                    sitemap.xml (local server, preview deployment), the same paths are
                    fetched on --url and canonicals are compared with the sitemap.
  --wait <seconds>  keep retrying addresses that do not answer 200 for this long (default 0).
                    Right after a deployment a new page can answer 404 for a minute.
  --bots            also fetch the home page and one content page with the user agents of AI
                    crawlers, and report those that get a different answer. Only do this on
                    a site you own. It detects blocking by user agent, nothing finer: a host
                    that checks the crawler's network address will also refuse this imitation.
  --max <n>         check at most n addresses of the sitemap (default 300).
  --json            print the findings as JSON.
  --help

Exit code  0 clean, 1 errors, 2 bad usage.
`;

let args;
try { args = parseArgs(process.argv.slice(2), { url: 'value', wait: 'value', bots: 'flag', max: 'value', json: 'flag', help: 'flag' }).opts; }
catch (e) { console.error(e.message); process.exit(2); }
if (args.help || !args.url) { console.log(HELP); process.exit(args.help ? 0 : 2); }
if (!/^https?:\/\//.test(args.url)) { console.error('--url must start with http:// or https://'); process.exit(2); }

const BASE = args.url.replace(/\/+$/, ''), WAIT = Number(args.wait || 0) * 1000, MAX = Number(args.max || 300);
const UA = 'Mozilla/5.0 (compatible; site-check/1.0)';
const found = [], ok = [];
const err = (where, msg) => found.push({ level: 'error', where, msg });
const warn = (where, msg) => found.push({ level: 'warning', where, msg });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, ua = UA) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': ua, accept: 'text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5' }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const type = r.headers.get('content-type') || '';
    const text = /text\/|xml|json/.test(type) ? await r.text() : (await r.body?.cancel(), null);
    return { status: r.status, type, text, location: r.headers.get('location') };
  } catch (e) { return { status: 0, error: e.cause?.code || e.name || String(e) }; }
}
// Retries while the answer is not 200 and the --wait budget lasts (deployment propagation).
const t0 = Date.now(); let retried = 0;
async function getPatient(url) {
  let r = await get(url);
  while (r.status !== 200 && !(r.status >= 300 && r.status < 400) && Date.now() - t0 < WAIT) { await sleep(10000); retried++; r = await get(url); }
  return r;
}
const attr = (html, re) => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null; };
const meta = (html, key) => attr(html, new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i')) ?? attr(html, new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${key}["']`, 'i'));
const visibleWords = (html) => (html.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').match(/\S+/g) || []).length;

// ---------------------------------------------------------------- robots.txt
const robots = await getPatient(BASE + '/robots.txt');
let sitemapUrl = BASE + '/sitemap.xml';
if (robots.status !== 200 || !robots.text) err('robots.txt', `answers ${robots.status || robots.error}`);
else {
  const groups = []; let cur = null;
  for (const raw of robots.text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const [k, ...rest] = line.split(':'); const key = k.trim().toLowerCase(), val = rest.join(':').trim();
    if (key === 'user-agent') { if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] })); cur.agents.push(val); }
    else if (key === 'allow' || key === 'disallow') cur?.rules.push([key, val]);
    else if (key === 'sitemap') sitemapUrl = val;
  }
  const closed = groups.filter((g) => g.rules.some(([k, v]) => k === 'disallow' && v === '/'));
  if (closed.some((g) => g.agents.includes('*'))) err('robots.txt', 'closes the whole site to every crawler (User-agent: * / Disallow: /)');
  const shut = closed.flatMap((g) => g.agents).filter((a) => a !== '*');
  if (shut.length) warn('robots.txt', `closed to: ${shut.join(', ')}. Fine if that is the decision recorded; these engines will not read the pages.`);
  if (!/^sitemap:/im.test(robots.text)) warn('robots.txt', 'no "Sitemap:" line');
  ok.push(`robots.txt: ${groups.reduce((n, g) => n + g.agents.length, 0)} user agent(s) named, ${shut.length} closed`);
}

// ---------------------------------------------------------------- sitemap.xml
const publicOrigin = (() => { try { return new URL(sitemapUrl).origin; } catch { return null; } })();
const local = (u) => { try { const x = new URL(u); return new URL(BASE).origin + x.pathname + x.search; } catch { return u; } };
const sm = await getPatient(publicOrigin && publicOrigin !== new URL(BASE).origin ? local(sitemapUrl) : sitemapUrl);
let locs = [];
if (sm.status !== 200 || !sm.text) err('sitemap.xml', `answers ${sm.status || sm.error} at ${sitemapUrl}`);
else {
  locs = [...sm.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  if (!locs.length) err('sitemap.xml', 'lists no address');
  const mods = [...sm.text.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  if (mods.length > 3 && new Set(mods).size === 1) warn('sitemap.xml', `every lastmod is ${mods[0]}: right if every page really changed that day; if it is only the build date, engines learn to ignore the field`);
  ok.push(`sitemap.xml: ${locs.length} address(es)`);
}
const elsewhere = locs.length && new URL(locs[0]).origin !== new URL(BASE).origin;
if (elsewhere) ok.push(`sitemap addresses are on ${new URL(locs[0]).origin}; fetching the same paths on ${BASE}`);
// Normal on a local server. On a public address it means the build was made for another one.
if (elsewhere && !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(new URL(BASE).hostname)) warn('sitemap.xml', `addresses and canonical links say ${new URL(locs[0]).origin}, the site answers on ${new URL(BASE).origin}: fine for a preview deployment; if this is the final address, rebuild with --url ${BASE}`);
if (locs.length > MAX) { warn('sitemap.xml', `${locs.length} addresses, only the first ${MAX} checked (--max)`); locs = locs.slice(0, MAX); }

// ---------------------------------------------------------------- every address
const images = new Set(), seenTitles = new Map(), bare = {}; let pagesOk = 0, firstContent = null; const queue = [...locs];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const loc = queue.shift(), at = elsewhere ? local(loc) : loc, path = new URL(loc).pathname + new URL(loc).search;
    const r = await getPatient(at);
    if (r.status >= 300 && r.status < 400) { err(path, `redirects (${r.status}) to ${r.location}: the sitemap and the canonical must give the final address (see "urlStyle")`); continue; }
    if (r.status !== 200) { err(path, `answers ${r.status || r.error}`); continue; }
    if (!r.text || !/html/.test(r.type)) { warn(path, `not an HTML page (${r.type || 'no content type'})`); continue; }
    const h = r.text, before = found.length;
    const title = attr(h, /<title[^>]*>([^<]*)<\/title>/i), desc = meta(h, 'description'), canon = attr(h, /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) ?? attr(h, /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
    if (!title) err(path, 'no <title>'); else { if (seenTitles.has(title)) warn(path, `same <title> as ${seenTitles.get(title)}`); seenTitles.set(title, path); }
    if (!desc) err(path, 'no meta description');
    if (/<meta[^>]+name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(h)) err(path, 'is in the sitemap but marked noindex (a preview build was deployed?)');
    if (!canon) err(path, 'no canonical link');
    else if (canon.replace(/\/$/, '') !== loc.replace(/\/$/, '')) err(path, `canonical is ${canon}, the sitemap says ${loc}`);
    else if (canon !== loc) warn(path, `canonical and sitemap differ by a trailing slash (${canon} / ${loc})`);
    for (const k of ['og:title', 'og:description', 'og:image']) if (!meta(h, k)) (bare[k] ||= []).push(path);
    const img = meta(h, 'og:image'); if (img) images.add(img);
    const blocks = [...h.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    for (const b of blocks) { try { JSON.parse(b); } catch { err(path, 'a JSON-LD block is not valid JSON'); } }
    if (!blocks.length) warn(path, 'no JSON-LD block');
    if (!/<h1[\s>]/i.test(h)) warn(path, 'no <h1>');
    const n = visibleWords(h);
    if (n < 60) warn(path, `only ${n} words of text without JavaScript: a crawler that does not run scripts sees almost nothing here`);
    else if (!firstContent && new URL(loc).pathname !== new URL(BASE).pathname + '/' && new URL(loc).pathname !== '/') firstContent = at;
    if (found.length === before) pagesOk++;
  }
}));
if (locs.length) ok.push(`${pagesOk} of ${locs.length} address(es) without a finding`);
for (const [k, list] of Object.entries(bare)) warn('sharing', `${list.length} of ${locs.length} page(s) have no ${k}, the link looks bare when shared: ${list.length > 4 ? list.slice(0, 4).join(', ') + ', ...' : list.join(', ')}`);

// ---------------------------------------------------------------- share images, llms.txt
for (const img of images) {
  const r = await get(elsewhere ? local(img) : img);
  if (r.status !== 200) err('og:image', `${img} answers ${r.status || r.error}`);
  else if (!/^image\//.test(r.type)) err('og:image', `${img} is served as ${r.type}, not as an image`);
  else if (/svg/.test(r.type)) warn('og:image', `${img} is an SVG: most apps show no preview for it, use JPEG or PNG`);
}
if (images.size) ok.push(`${images.size} share image(s) fetched`);
const llms = await get(BASE + '/llms.txt');
if (llms.status !== 200 || !llms.text) warn('llms.txt', `answers ${llms.status || llms.error} (optional file)`);
else {
  if (!/^\uFEFF?# \S/.test(llms.text)) err('llms.txt', 'must start with a "# Title" line');
  const links = [...llms.text.matchAll(/^- \[[^\]]+\]\(([^)\s]+)\)/gm)].map((m) => m[1]);
  const known = new Set(locs.map((l) => l.replace(/\/$/, '')));
  const stray = links.filter((l) => publicOrigin && l.startsWith(publicOrigin) && !/\.(xml|txt)$/.test(l) && !l.includes('?') && !known.has(l.replace(/\/$/, '')));
  if (stray.length) warn('llms.txt', `${stray.length} link(s) to pages that are not in the sitemap: ${stray.slice(0, 3).join(', ')}`);
  ok.push(`llms.txt: ${links.length} link(s)`);
}

// ---------------------------------------------------------------- answers given to AI crawlers
if (args.bots) {
  const BOTS = { GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'OAI-SearchBot': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)', ClaudeBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0)', PerplexityBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', CCBot: 'CCBot/2.0 (https://commoncrawl.org/faq/)', bingbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.0.0 Safari/537.36' };
  const targets = [BASE + '/', firstContent].filter(Boolean); let odd = 0;
  for (const t of targets) {
    const ref = await get(t);
    for (const [name, ua] of Object.entries(BOTS)) {
      const r = await get(t, ua);
      if (r.status !== ref.status) { odd++; warn('bots', `${name} gets ${r.status || r.error} on ${new URL(t).pathname} where a browser gets ${ref.status}: look at the bot settings of the host or CDN`); }
    }
  }
  ok.push(`bots: ${Object.keys(BOTS).length} crawler user agents tried on ${targets.length} address(es), ${odd} answered differently`);
}

// ---------------------------------------------------------------- report
const nE = found.filter((f) => f.level === 'error').length, nW = found.length - nE;
if (args.json) console.log(JSON.stringify({ url: BASE, errors: nE, warnings: nW, notes: ok, findings: found }, null, 1));
else {
  for (const line of ok) console.log(line);
  if (retried) console.log(`${retried} retry(ies) while waiting for the deployment to propagate`);
  for (const key of [...new Set(found.map((f) => f.where))]) { console.log(key); for (const f of found.filter((x) => x.where === key)) console.log(`  ${f.level === 'error' ? 'ERROR  ' : 'warning'}  ${f.msg}`); }
  console.log(`${BASE}: ${nE} error(s), ${nW} warning(s)`);
}
process.exit(nE ? 1 : 0);
