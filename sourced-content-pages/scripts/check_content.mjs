#!/usr/bin/env node
// Lints sourced content before it is published, and writes the review sheet for the human.
// Offline by default. --online also opens every source (dead links, sentences that look copied).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, loadSite, LINK, stripLinks, pageTexts, bodyText, wordCount, host, exists } from './lib.mjs';

const HELP = `check_content.mjs  lint sourced content and write the review sheet

Usage
  node check_content.mjs --site content/site.json [options]

Options
  --site <file>        site config (JSON), same file as build_pages.mjs.
  --public <dir>       where static files live (images, the app), to check that internal
                       links point at something. Default: the "static" folder of the config.
  --review <file>      write the review sheet (Markdown): pages to read first, then every
                       uncertainty and every correction, page by page. This is what the
                       human reads; it is rebuilt from the page files each time.
  --online             open every source address: dead links are errors, refusals (403, 429)
                       are warnings to open by hand. Also reports runs of words shared with
                       a source page, which usually means a copied sentence.
  --copy-words <n>     length of a shared run that counts as copied (default 10; lower
                       finds more and reports more proper names).
  --only <id,id>       check only these pages.
  --strict             warnings also make the exit code 1.
  --json               print the findings as JSON.
  --help

Exit code  0 clean, 1 errors (or warnings with --strict), 2 bad usage.

Errors    missing field, title over 60 or description over 155 characters, no source,
          malformed source address, "uncertainties" not listed, long dash, page not verified,
          unknown nature or kind, broken internal link, image without alt text, duplicate id or
          path, an image or "defaultImage" whose file is missing.
Warnings  short title or description, a fact page whose sources share one host, empty
          uncertainties, promotional words, a legend not told as one, prices or opening
          claims on a business page, very short or very long page, unknown field name,
          a placeholder "url" (reserved domain), sentences left from the shipped example.
`;

let args;
try { args = parseArgs(process.argv.slice(2), { site: 'value', public: 'value', review: 'value', online: 'flag', 'copy-words': 'value', only: 'value', strict: 'flag', json: 'flag', help: 'flag' }).opts; }
catch (e) { console.error(e.message); process.exit(2); }
if (args.help || !args.site) { console.log(HELP); process.exit(args.help ? 0 : 2); }

let loaded;
try { loaded = loadSite(args.site); } catch (e) { console.error(e.message); process.exit(1); }
const { site, groups, dir, problems } = loaded;
const only = args.only ? new Set(args.only.split(',').map((x) => x.trim())) : null;
const allPages = loaded.pages, pages = only ? allPages.filter((p) => only.has(p.id)) : allPages;
const lang = site.lang.toLowerCase().slice(0, 2), cfg = site.lint || {};
const pub = args.public ? resolve(args.public) : site.static ? (isAbsolute(site.static) ? site.static : join(dir, site.static)) : null;

const found = [];                                   // { level: 'error'|'warning', page, msg }
const err = (page, msg) => found.push({ level: 'error', page, msg });
const warn = (page, msg) => found.push({ level: 'warning', page, msg });

// ---------------------------------------------------------------- word lists (extend them in site.lint)
const PROMO = { en: ['must-see', 'must see', 'hidden gem', 'nestled', 'breathtaking', 'stunning', 'unmissable', 'picturesque', 'world-class'],
  fr: ['incontournable', 'joyau', 'niché', 'nichée', 'à couper le souffle', 'véritable', 'pittoresque', 'havre de paix'] };
const LEGEND = { en: ['legend', 'it is said', 'is said to', 'people tell', 'the story goes', 'according to', 'tale'],
  fr: ['légende', 'on raconte', 'raconte que', 'dit-on', 'selon', 'on dit que', 'conte'] };
const TRADE = { en: [/[€$£]\s?\d+|\d+\s?(€|euros?|dollars?|pounds?)\b/i, /\b(open(s|ed)?\s+(every|daily|from|on|all)|opening (hours|times)|closed on)\b/i, /\b\d{1,2}\s?(am|pm)\b/i, /\b\d(\.\d)?\s?\/\s?5\b|\bstars?\b|\breviews?\b|\brated\b/i, /\b(delicious|tasty|friendly staff|best)\b/i],
  fr: [/[€$£]\s?\d+|\d+\s?(€|euros?)\b/i, /\b(ouvert(e|s|es)?\s+(tous|du|de|le|7)|horaires?|fermé(e)? le)\b/i, /\b\d{1,2}\s?h\s?(\d{2})?\b/i, /\b\d([.,]\d)?\s?\/\s?5\b|\bétoiles?\b|\bavis\b|\bnot(e|é|ée)\b/i, /\b(délicieu|savoureu|accueil chaleureux|meilleur)/i] };
const words = (base) => base[lang] || base.en;
const promo = [...words(PROMO), ...(cfg.bannedWords || [])].map((w) => w.toLowerCase());
const legendMarks = [...words(LEGEND), ...(cfg.legendMarkers || [])].map((w) => w.toLowerCase());
const trade = TRADE[lang] || TRADE.en;
const MAXT = cfg.maxTitle || 60, MAXD = cfg.maxDescription || 155;
const KNOWN = new Set(['id', 'path', 'group', 'order', 'title', 'seoTitle', 'description', 'lead', 'nature', 'kind', 'schemaType', 'about', 'sections', 'keyFacts', 'sources', 'uncertainties', 'corrections', 'verification', 'sensitive', 'image', 'cta', 'updated', 'draft', '_file', '_n']);
const DASH = /[\u2014\u2015]|\s\u2013\s/;           // em dash, horizontal bar, or an en dash used as a dash

// ---------------------------------------------------------------- site
for (const p of problems) err('site', p);
if (!site.name) err('site', '"name" is missing');
if (!/^https?:\/\/[^/]+/.test(site.url)) err('site', '"url" must be the public address (https://...)');
else if (site.url.startsWith('http://')) warn('site', '"url" is http, not https');
// The shipped example is the one site allowed to keep a reserved address and its own sentences.
const EXAMPLE = fileURLToPath(new URL('../assets/example/site.json', import.meta.url)), isExample = resolve(args.site) === EXAMPLE;
if (!isExample && /(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|org|net)$/.test(host(site.url) || '')) warn('site', `"url" is a placeholder (${site.url}): canonical links, sitemap.xml and llms.txt carry it. Set the real address, or pass --url to build_pages.mjs, before deploying`);
if (!isExample && exists(EXAMPLE)) {
  const strings = (o, top, out = []) => { if (typeof o === 'string') { if (o.length >= 25) out.push([top, o]); } else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) strings(v, top ?? k, out); return out; };
  let theirs = null; try { theirs = new Set(strings(JSON.parse(readFileSync(EXAMPLE, 'utf8'))).map((x) => x[1])); } catch { /* example unreadable: nothing to compare */ }
  const left = theirs ? [...new Set(strings({ ...site, pages: null, url: null }).filter(([, t]) => theirs.has(t)).map(([k]) => k))] : [];
  if (left.length) warn('site', `sentences of the shipped example are still in: ${left.join(', ')}. Rewrite them or delete the field: they describe a town that does not exist and reach the pages and llms.txt`);
}
if (site.static && !existsSync(isAbsolute(site.static) ? site.static : join(dir, site.static))) warn('site', `"static" folder not found: ${site.static} (delete the field if the site has no image)`);
if (site.defaultImage && !/^https?:/.test(site.defaultImage)) { if (!pub) warn('site', '"defaultImage" not checked: pass --public'); else if (!exists(join(pub, site.defaultImage))) err('site', `"defaultImage" file not found: ${site.defaultImage} (looked in ${relative(process.cwd(), pub) || pub})`); }
if (!site.summary) warn('site', '"summary" is missing: llms.txt and the home page have no one-line description');
if (!site.contact?.href) warn('site', '"contact" is missing: the sources page cannot say where to report a mistake');
for (const [k, v] of Object.entries({ name: site.name, summary: site.summary, about: site.about, footer: site.footer })) if (v && DASH.test(v)) err('site', `long dash in "${k}"`);
for (const g of groups) { if (!g.id || !g.title) err('site', 'a group needs "id" and "title"'); if (g.description && g.description.length > MAXD) err('site', `group ${g.id}: description is ${g.description.length} characters (max ${MAXD})`); }

// ---------------------------------------------------------------- pages
const ids = new Map(), paths = new Map(), titles = new Map(), descs = new Map();
const extra = new Set((site.extraUrls || []).map((e) => (typeof e === 'string' ? e : e.path).replace(/^\/+|\/+$/g, '')));
const knownPath = (h) => {
  const key = h.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '').replace(/\.html$/, '');
  if (key === '' || allPages.some((p) => p.path === key) || groups.some((g) => g.path === key) || extra.has(key) || key === (site.sourcesPath || 'sources')) return true;
  if (!pub) return null;                             // cannot tell
  return exists(join(pub, key)) || exists(join(pub, key + '.html')) || exists(join(pub, key, 'index.html'));
};
const checkLink = (p, h, where) => {
  if (h.startsWith('page:')) { if (!allPages.some((q) => q.id === h.slice(5))) err(p.id, `${where}: link to unknown page "${h}"`); return; }
  if (/^https?:\/\//.test(h) || h.startsWith('#')) return;
  if (!h.startsWith('/')) { err(p.id, `${where}: link "${h}" must start with "/", "page:", "#" or "http"`); return; }
  const k = knownPath(h);
  if (k === false) err(p.id, `${where}: internal link "${h}" points at nothing (no page, group, extraUrls entry or file in ${relative(process.cwd(), pub) || pub})`);
  if (k === null) warn(p.id, `${where}: internal link "${h}" is not a page; pass --public to check that the file exists`);
};

for (const p of allPages) {
  if (ids.has(p.id)) err(p.id, `id used twice (${relative(process.cwd(), p._file || '')})`); ids.set(p.id, p);
  if (paths.has(p.path)) err(p.id, `path "${p.path}" already used by "${paths.get(p.path).id}"`); paths.set(p.path, p);
}
for (const p of pages) {
  const id = p.id || '(no id)';
  if (!p.id || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) err(id, '"id" must be lowercase letters, digits and hyphens');
  if (!/^[a-z0-9][a-z0-9/_-]*$/.test(p.path)) warn(id, `path "${p.path}" has characters other than a-z 0-9 - _ /`);
  for (const k of Object.keys(p)) if (!KNOWN.has(k)) warn(id, `unknown field "${k}" (a typo? it is ignored)`);
  for (const k of ['title', 'seoTitle', 'description', 'lead']) if (!p[k] || typeof p[k] !== 'string') err(id, `"${k}" is missing`);
  if (p.group && !groups.some((g) => g.id === p.group)) err(id, `group "${p.group}" is not declared in the site config`);
  if (!['fact', 'legend'].includes(p.nature)) err(id, `"nature" must be "fact" or "legend", got "${p.nature}"`);
  if (!['article', 'place', 'business'].includes(p.kind)) err(id, `"kind" must be "article", "place" or "business", got "${p.kind}"`);

  // what a search result shows: lengths are display limits, not rules of the engines
  if (p.seoTitle) {
    if (p.seoTitle.length > MAXT) err(id, `seoTitle is ${p.seoTitle.length} characters (max ${MAXT}): it will be cut in results`);
    else if (p.seoTitle.length < 25) warn(id, `seoTitle is only ${p.seoTitle.length} characters: say what and where`);
    if (titles.has(p.seoTitle)) warn(id, `seoTitle identical to page "${titles.get(p.seoTitle)}"`); titles.set(p.seoTitle, id);
  }
  if (p.description) {
    if (p.description.length > MAXD) err(id, `description is ${p.description.length} characters (max ${MAXD})`);
    else if (p.description.length < 70) warn(id, `description is only ${p.description.length} characters`);
    if (descs.has(p.description)) warn(id, `description identical to page "${descs.get(p.description)}"`); descs.set(p.description, id);
  }

  // body
  if (!p.sections.length) err(id, 'no section');
  p.sections.forEach((s, i) => { if (!s.heading) err(id, `section ${i + 1} has no heading`); if (!Array.isArray(s.paragraphs) || !s.paragraphs.length || s.paragraphs.some((x) => typeof x !== 'string' || !x.trim())) err(id, `section ${i + 1} has no text or an empty paragraph`); });
  const body = bodyText(p), n = wordCount(body), low = body.toLowerCase();
  const [minW, maxW] = p.kind === 'business' ? [cfg.minWordsBusiness ?? 40, cfg.maxWordsBusiness ?? 220] : [cfg.minWords ?? 80, cfg.maxWords ?? 900];
  if (n < minW) warn(id, `${n} words: thin page (under ${minW})`);
  if (n > maxW) warn(id, `${n} words: long for a ${p.kind} page (over ${maxW})${p.kind === 'business' ? '. A business page stays brief and neutral' : ''}`);
  for (const t of pageTexts(p)) if (DASH.test(t)) { err(id, `long dash in "${t.slice(0, 60)}${t.length > 60 ? '...' : ''}"`); break; }
  const hits = promo.filter((w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(low + ' ' + (p.description || '').toLowerCase()));
  if (hits.length) warn(id, `promotional wording: ${hits.join(', ')}`);
  if (p.nature === 'legend') {
    const opening = stripLinks([p.lead, ...(p.sections[0]?.paragraphs || [])].join(' ')).toLowerCase();
    if (!legendMarks.some((m) => opening.includes(m))) warn(id, 'legend not told as one: the lead and first section never say it is a legend ("it is said", "according to the legend")');
  }
  if (p.kind === 'business') {
    const t = [body, ...p.keyFacts.map((k) => k.value)].join(' '), bad = trade.filter((r) => r.test(t)).map((r) => (t.match(r) || [''])[0].trim());
    if (bad.length) warn(id, `business page mentions prices, hours, ratings or opening (${bad.map((x) => `"${x}"`).join(', ')}): nobody verified it and it goes stale`);
  }

  // sources
  if (!p.sources.length) err(id, 'no source');
  const seen = new Set();
  p.sources.forEach((s, i) => {
    if (!s || typeof s.url !== 'string' || !/^https?:\/\/[^\s/]+\.[^\s/]+/.test(s.url)) { err(id, `source ${i + 1}: "url" is not a web address (${JSON.stringify(s?.url)})`); return; }
    if (!s.title) warn(id, `source ${i + 1}: no title`);
    if (seen.has(s.url)) warn(id, `source listed twice: ${s.url}`); seen.add(s.url);
  });
  const hosts = new Set(p.sources.map((s) => host(s.url)).filter(Boolean));
  if (p.nature === 'fact' && p.sources.length && hosts.size < 2) warn(id, `every source is on ${[...hosts][0]}: a fact needs two independent sources`);

  // what the human must see
  if (!Array.isArray(p.uncertainties)) err(id, '"uncertainties" is missing: list what could not be confirmed, or [] if truly nothing');
  else if (!p.uncertainties.length) warn(id, '"uncertainties" is empty: on a researched page that is rare, check that nothing was smoothed over');
  if (!['verified', 'human'].includes(p.verification)) err(id, `not verified ("verification": ${JSON.stringify(p.verification ?? null)}): the second pass did not run or failed`);
  else if (p.verification === 'verified' && !Array.isArray(p.corrections)) warn(id, 'marked verified but has no "corrections" log: keep what the verifier changed, even []');
  if (!p.updated) warn(id, '"updated" is missing or not YYYY-MM-DD: no lastmod in the sitemap for this page');

  // image and links
  if (p.image) {
    if (!p.image.src) err(id, 'image has no "src"');
    else if (!/^https?:/.test(p.image.src)) { if (!pub) warn(id, 'image not checked: pass --public'); else if (!exists(join(pub, p.image.src))) err(id, `image file not found: ${p.image.src}`); }
    if (!p.image.alt) err(id, 'image has no "alt" text');
    if (!p.image.caption) warn(id, 'image has no caption: say what it is (a generated view or a drawing is not a photograph)');
  }
  const linked = [p.lead, ...p.sections.flatMap((s) => s.paragraphs || []), ...p.keyFacts.map((k) => k.value)].filter((x) => typeof x === 'string');
  for (const t of linked) for (const m of t.matchAll(LINK)) checkLink(p, m[2], 'text');
  const cta = { ...(site.cta || {}), ...(p.cta || {}) };
  if (cta.href) { checkLink(p, cta.href, 'cta'); if (!cta.label) warn(id, 'cta has an "href" but no "label": no button is shown'); }
}

// ---------------------------------------------------------------- online: sources really exist, nothing copied
const UA = 'Mozilla/5.0 (compatible; content-check/1.0)';
const norm = (t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
const textOf = (html) => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (m, c) => String.fromCodePoint(+c)).replace(/&[a-z]+;/g, ' ');
async function get(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      const type = r.headers.get('content-type') || '';
      let text = null;
      if (r.ok && /text\/|xhtml/.test(type)) { const buf = new Uint8Array(await r.arrayBuffer()).slice(0, 3_000_000); const cs = (type.match(/charset=([\w-]+)/i) || [])[1] || 'utf-8'; try { text = new TextDecoder(cs).decode(buf); } catch { text = new TextDecoder().decode(buf); } }
      else await r.body?.cancel();
      return { status: r.status, type, text };
    } catch (e) { if (attempt) return { status: 0, error: e.cause?.code || e.name || String(e) }; }
  }
}
if (args.online) {
  const N = Math.max(4, parseInt(args['copy-words'] || '10', 10));
  const urls = [...new Set(pages.flatMap((p) => p.sources.map((s) => s.url)).filter((u) => /^https?:\/\//.test(u || '')))];
  const res = new Map(); let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, urls.length) }, async () => { while (next < urls.length) { const u = urls[next++]; res.set(u, await get(u)); } }));
  const kind = (r) => (r.status === 404 || r.status === 410 || r.error === 'ENOTFOUND' ? 'dead' : [401, 403, 429].includes(r.status) ? 'refused' : r.status === 0 || r.status >= 400 ? 'failed' : r.text ? 'ok' : 'unread');
  const tally = { ok: 0, unread: 0, refused: 0, dead: 0, failed: 0 };
  for (const r of res.values()) tally[kind(r)]++;
  for (const p of pages) {
    const mine = norm(bodyText(p)), shared = new Map();
    for (const s of p.sources) {
      const r = res.get(s.url); if (!r) continue;
      const k = kind(r);
      if (k === 'dead') err(p.id, r.error ? `source host does not exist: ${s.url}` : `source does not exist (${r.status}): ${s.url}`);
      if (k === 'refused') warn(p.id, `source refused the script (${r.status}), open it by hand: ${s.url}`);
      if (k === 'failed') warn(p.id, `source could not be opened (${r.status || r.error}): ${s.url}`);
      if (k !== 'ok') continue;                              // "unread": a PDF or another format, it exists but its text is not compared
      const theirs = norm(textOf(r.text)), grams = new Set();
      for (let i = 0; i + N <= theirs.length; i++) grams.add(theirs.slice(i, i + N).join(' '));
      let run = null; const runs = [];
      for (let i = 0; i + N <= mine.length; i++) { if (grams.has(mine.slice(i, i + N).join(' '))) { if (run && i <= run[1]) run[1] = i + N; else runs.push(run = [i, i + N]); } }
      for (const [a, b] of runs) { const t = mine.slice(a, b).join(' '); shared.set(t, [...(shared.get(t) || []), host(s.url)]); }
    }
    for (const [t, hosts] of [...shared].sort((a, b) => b[0].length - a[0].length).slice(0, 5)) warn(p.id, `${t.split(' ').length} words in a row shared with ${[...new Set(hosts)].join(', ')}: "${t}" (a copied sentence? reword it; a proper name or a title is fine)`);
  }
  console.error(`online: ${urls.length} source address(es): ${tally.ok} read, ${tally.unread} opened but not text (PDF, not compared), ${tally.refused} refused the script, ${tally.dead} dead, ${tally.failed} failed`);
}

// ---------------------------------------------------------------- review sheet
if (args.review) {
  const rel = (f) => (f ? relative(dir, f) : '');
  const first = [
    ...pages.filter((p) => !['verified', 'human'].includes(p.verification)).map((p) => `- **${p.title}** (\`${p.id}\`): NOT VERIFIED. It cannot be published.`),
    ...pages.filter((p) => p.sensitive).map((p) => `- **${p.title}** (\`${p.id}\`): sensitive. ${p.sensitive}`),
    ...pages.filter((p) => p.kind === 'business').map((p) => `- **${p.title}** (\`${p.id}\`): a business. Nobody could confirm it is trading; you know better than the web.`),
    ...pages.filter((p) => p.nature === 'legend').map((p) => `- **${p.title}** (\`${p.id}\`): a legend. Check that the version told is the one people tell where you are.`),
  ];
  const nU = pages.reduce((a, p) => a + (p.uncertainties?.length || 0), 0), nC = pages.reduce((a, p) => a + (p.corrections?.length || 0), 0);
  const errors = found.filter((f) => f.level === 'error');
  const md = `# Content review

Generated by check_content.mjs from the page files. Do not edit this sheet: correct the page
files, then rebuild. ${pages.length} page(s), ${nU} uncertainties, ${nC} corrections by the verifier, ${errors.length} lint error(s).

## Read these first

${first.length ? first.join('\n') : 'Nothing flagged.'}

${errors.length ? `## Lint errors\n\n${errors.map((f) => `- \`${f.page}\`: ${f.msg}`).join('\n')}\n\n` : ''}## Page by page

${pages.map((p) => `### ${p.title}

\`${rel(p._file)}\` · ${p.nature} · ${p.kind} · ${p.verification || 'unverified'} · ${wordCount(bodyText(p))} words · ${p.sources.length} source(s)

Could not be confirmed (your call):
${(p.uncertainties || []).length ? p.uncertainties.map((u) => `- ${u}`).join('\n') : '- nothing listed'}

Changed by the verifier:
${(p.corrections || []).length ? p.corrections.map((c) => `- ${c}`).join('\n') : '- nothing logged'}
`).join('\n')}`;
  mkdirSync(dirname(resolve(args.review)), { recursive: true }); writeFileSync(resolve(args.review), md);
  console.error(`review sheet written: ${args.review}`);
}

// ---------------------------------------------------------------- report
const nE = found.filter((f) => f.level === 'error').length, nW = found.length - nE;
if (args.json) console.log(JSON.stringify({ pages: pages.length, errors: nE, warnings: nW, findings: found }, null, 1));
else {
  for (const key of [...new Set(found.map((f) => f.page))]) {
    console.log(key);
    for (const f of found.filter((x) => x.page === key)) console.log(`  ${f.level === 'error' ? 'ERROR  ' : 'warning'}  ${f.msg}`);
  }
  console.log(`${pages.length} page(s) checked: ${nE} error(s), ${nW} warning(s)${loaded.drafts ? `, ${loaded.drafts} draft(s) skipped` : ''}`);
}
process.exit(nE || (args.strict && nW) ? 1 : 0);
