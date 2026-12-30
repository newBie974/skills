#!/usr/bin/env node
// Builds a static site from sourced content: one HTML page per content page, an index per group,
// a page gathering every source, sitemap.xml, robots.txt, llms.txt and an optional IndexNow key file.
// The pages carry no JavaScript: a crawler that does not run scripts reads everything.
// Content is plain JSON a human can correct; run this again after any correction.
import { writeFileSync, mkdirSync, readFileSync, cpSync, existsSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute } from 'node:path';
import { parseArgs, loadSite, addresses, labelsFor, fill, AI_CRAWLERS, LINK, exists } from './lib.mjs';

const HELP = `build_pages.mjs  build the static pages and the files search and AI engines read

Usage
  node build_pages.mjs --site content/site.json --out public [options]

Options
  --site <file>            site config (JSON). Pages come from its "pagesDir", "pages" or "content".
  --out <dir>              where to write. Nothing is deleted there.
  --url <https://...>      public address, overrides "url" in the config (also env SITE_URL).
                           The address is written in one place: change it, rebuild, done.
  --date <YYYY-MM-DD>      lastmod for sitemap entries that have no date of their own.
  --links-fragment <file>  also write a list of <a> links to the groups and loose pages,
                           to paste or include in the home page of an existing app.
  --preview                build pages that fail the publication guard anyway, marked
                           noindex and with a visible banner. Never deploy a preview build.
  --quiet                  print only problems.
  --help

Publication guard
  A page is refused unless "verification" is "verified" or "human" and it lists at least one
  source. Run check_content.mjs for the full set of checks.

Writes
  <path>/index.html per page (or <path>.html, see "urlStyle"), one index per group,
  sources page, sitemap.xml, robots.txt, llms.txt, <indexNowKey>.txt when a key is set,
  index.html when "home.generate" is true. The format is described in REFERENCE.md.
  A share image (a page's "image", or "defaultImage") is announced only when its file is in
  the output folder, copied from "static" or already there.
`;

let args;
try { args = parseArgs(process.argv.slice(2), { site: 'value', out: 'value', url: 'value', date: 'value', 'links-fragment': 'value', preview: 'flag', quiet: 'flag', help: 'flag' }).opts; }
catch (e) { console.error(e.message); process.exit(2); }
if (args.help || !args.site || !args.out) { console.log(HELP); process.exit(args.help ? 0 : 2); }
if (args.date && !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) { console.error('--date must be YYYY-MM-DD'); process.exit(2); }

let loaded;
try { loaded = loadSite(args.site, { url: args.url }); } catch (e) { console.error(e.message); process.exit(1); }
const { site, pages, groups, dir, problems } = loaded;
const say = (...a) => { if (!args.quiet) console.log(...a); };
const fatal = [...problems];
if (!site.name) fatal.push('site config: "name" is missing');
if (!/^https?:\/\/[^/]+/.test(site.url)) fatal.push('site config: "url" must be the public address (https://...), or pass --url');
const seenId = new Map(), seenPath = new Map();
for (const p of pages) {
  const where = p._file || 'site config';
  if (!p.id) fatal.push(`${where}: a page has no "id"`);
  for (const k of ['title', 'seoTitle', 'description', 'lead']) if (!p[k]) fatal.push(`page ${p.id}: "${k}" is missing`);
  if (seenId.has(p.id)) fatal.push(`page id "${p.id}" is used twice`); seenId.set(p.id, p);
  if (seenPath.has(p.path)) fatal.push(`path "${p.path}" is used by "${p.id}" and "${seenPath.get(p.path).id}"`); seenPath.set(p.path, p);
  if (p.group && !groups.some((g) => g.id === p.group)) fatal.push(`page ${p.id}: group "${p.group}" is not declared in the site config`);
}
if (fatal.length) { console.error('Cannot build:\n' + fatal.map((x) => '  - ' + x).join('\n')); process.exit(1); }

const guard = (p) => [!['verified', 'human'].includes(p.verification) && 'not verified', !p.sources.length && 'no source'].filter(Boolean);
const blocked = pages.filter((p) => guard(p).length);
if (blocked.length && !args.preview) {
  console.error('Publication guard: these pages are refused\n' + blocked.map((p) => `  - ${p.id}: ${guard(p).join(', ')}`).join('\n') +
    '\nVerify them (see SKILL.md), or use --preview to look at them locally (noindex).');
  process.exit(1);
}

const A = addresses(site), L = labelsFor(site), OUT = resolve(args.out);
const french = site.lang.toLowerCase().startsWith('fr');
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// French typography: no line break before ; : ! ? » nor after «, typographic apostrophe.
const typo = (t) => (french ? esc(t).replace(/ ([:;!?»])/g, '&nbsp;$1').replace(/« /g, '«&nbsp;').replace(/'/g, '’') : esc(t));
const byId = new Map(pages.map((p) => [p.id, p])), byPath = new Map(pages.map((p) => [p.path, p]));
const target = (h) => {                      // [label](page:id), [label](/known/path), or any /path or http(s) link
  if (h.startsWith('page:')) { const p = byId.get(h.slice(5)); return p ? A.href(p.path) : null; }
  if (h.startsWith('/')) { const key = h.replace(/^\/+|\/+$/g, '').replace(/\.html$/, ''); return byPath.has(key) ? A.href(key) : groups.some((g) => g.path === key) ? A.href(key) : A.asset(h); }
  return /^(https?:\/\/|#)/.test(h) ? h : null;
};
const inline = (t) => {
  let out = '', last = 0; const s = String(t ?? '');
  for (const m of s.matchAll(LINK)) {
    const h = target(m[2]);
    out += typo(s.slice(last, m.index)) + (h ? `<a href="${esc(h)}"${/^https?:/.test(h) ? ' rel="noopener"' : ''}>${typo(m[1])}</a>` : typo(m[0]));
    last = m.index + m[0].length;
  }
  return out + typo(s.slice(last));
};
const sourcesPath = String(site.sourcesPath || 'sources').replace(/^\/+|\/+$/g, '');
const srcList = (list) => `<ul>${list.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${typo(s.title || s.url)}</a></li>`).join('')}</ul>`;
const groupOf = (p) => groups.find((g) => g.id === p.group);
const inGroup = (g) => pages.filter((p) => p.group === g.id);
const loose = pages.filter((p) => !p.group);
const natureLabel = (p) => (p.nature === 'legend' ? L.legend : L.fact);

const vars = (o) => Object.entries(o || {}).map(([k, v]) => `--${k}:${String(v).replace(/[;{}<>]/g, '')}`).join(';');
const CSS = `:root{--bg:#fbfaf7;--ink:#1f2328;--muted:#5b636d;--line:#dcd9d0;--card:#fff;--accent:#1d4f8f;--on-accent:#fff${site.theme ? ';' + vars(site.theme) : ''}}
@media (prefers-color-scheme:dark){:root{--bg:#15171a;--ink:#e9e6e0;--muted:#a4a9b0;--line:#34383d;--card:#1d2024;--accent:#9cc2f2;--on-accent:#10151b${site.themeDark ? ';' + vars(site.themeDark) : ''}}}
*{box-sizing:border-box}html{background:var(--bg);-webkit-text-size-adjust:100%}
body{margin:0;color:var(--ink);background:var(--bg);font:18px/1.65 Georgia,"Iowan Old Style","Palatino Linotype",serif}
.wrap{max-width:720px;margin:0 auto;padding:0 22px}
.crumbs{padding-top:26px;font:600 14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}.crumbs span{opacity:.5;margin:0 .45em}
a{color:var(--accent);text-underline-offset:3px}
main{padding-top:26px;padding-bottom:40px}
h1{font-size:clamp(34px,7vw,50px);line-height:1.08;margin:0 0 .4em;text-wrap:balance}
h2{font-size:26px;line-height:1.2;margin:1.7em 0 .45em}
p{margin:0 0 1em;text-wrap:pretty}
.badge{display:inline-block;margin:0 0 12px;padding:3px 10px;border:1px solid var(--accent);border-radius:999px;color:var(--accent);font:600 13px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
.lead{font-size:21px;line-height:1.5}
figure{margin:0 0 1.6em}figure img{display:block;width:100%;height:auto;border-radius:4px;background:var(--line)}
figcaption{font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--muted);padding-top:7px}
.facts{margin:1.7em 0;padding:6px 18px;background:var(--card);border:1px solid var(--line);border-radius:6px}
.facts h2{font:600 14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;margin:10px 0 2px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.facts dl{margin:0}.facts div{display:grid;grid-template-columns:minmax(110px,30%) 1fr;gap:4px 16px;padding:8px 0;border-top:1px solid var(--line)}
.facts dt{font:600 14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}.facts dd{margin:0;font-size:16px;line-height:1.45}
.notice{font-style:italic;color:var(--muted)}
.cta{margin:2em 0;padding:20px 22px;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:6px}
.cta h2{margin:0 0 .3em}.cta p{font-size:17px}
.btn{display:inline-block;padding:12px 20px;border-radius:6px;background:var(--accent);color:var(--on-accent);text-decoration:none;font:600 16px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif}
.list{list-style:none;margin:1.3em 0;padding:0}.list li{padding:16px 0;border-top:1px solid var(--line)}
.list a{font-size:23px;font-weight:700;line-height:1.2}.list small{margin-left:.7em;color:var(--muted);font:600 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif}.list p{margin:.35em 0 0}
.more{list-style:none;margin:.6em 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}
.more a{display:block;height:100%;padding:10px 13px;background:var(--card);border:1px solid var(--line);border-radius:6px;text-decoration:none;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}
.sources{font-size:15px;line-height:1.5;color:var(--muted)}.sources h2{color:var(--ink)}.sources ul{margin:.3em 0 0;padding-left:1.2em}.sources a{overflow-wrap:anywhere}
.preview{margin:0;padding:10px 22px;background:#b3261e;color:#fff;font:600 15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
footer{border-top:1px solid var(--line);margin-top:20px;padding:20px 0 30px;color:var(--muted);font:13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
:is(a,.btn):focus-visible{outline:3px solid var(--accent);outline-offset:3px}
${site.css ? readFileSync(isAbsolute(site.css) ? site.css : join(dir, site.css), 'utf8') : ''}`;

const HOME = { label: site.home?.label || site.name, path: '' };
const jsonld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
// A share image is announced only when its file is in the output folder: a missing one is a
// 404 that nobody sees in a browser, on every page that names it.
const missingImages = new Set();
const shareable = (src) => { if (!src) return null; if (/^https?:\/\//.test(src) || exists(join(OUT, src.split(/[?#]/)[0]))) return src; missingImages.add(src); return null; };

// One document. crumbs: [{ label, path }] from the home page to this page (the page itself last).
function doc({ path, title, description, crumbs, body, ld = [], image, type = 'article', noindex = false, banner = '' }) {
  const canon = A.abs(path), img = shareable(image) || shareable(site.defaultImage);
  const trail = [HOME, ...crumbs];
  const bread = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: A.abs(c.path) })) };
  return `<!doctype html>
<html lang="${esc(site.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(canon)}">`}
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canon)}">
${img ? `<meta property="og:image" content="${esc(A.assetAbs(img))}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
${site.locale ? `<meta property="og:locale" content="${esc(site.locale)}">\n` : ''}${site.icon ? `<link rel="icon" href="${esc(A.asset(site.icon))}">\n` : ''}<style>${CSS}</style>
${[bread, ...ld].map(jsonld).join('\n')}
</head>
<body>
${banner}<nav class="crumbs wrap" aria-label="${esc(L.breadcrumb)}">${trail.slice(0, -1).map((c) => `<a href="${esc(A.href(c.path))}">${typo(c.label)}</a>`).join('<span>›</span>')}</nav>
<main class="wrap">
${body}
</main>
<footer><div class="wrap">${site.footer ? inline(site.footer) + ' ' : ''}<a href="${esc(A.href(sourcesPath))}">${typo(L.allSources)}</a></div></footer>
</body>
</html>
`;
}

const moreLinks = (p) => {
  const g = p ? groupOf(p) : null, out = [];
  const grid = (list) => `<ul class="more">${list.map((q) => `<li><a href="${esc(A.href(q.path))}">${typo(q.title)}</a></li>`).join('')}</ul>`;
  const mates = (g ? inGroup(g) : loose).filter((q) => q !== p);
  if (mates.length) out.push(`<h2>${typo(g ? fill(L.otherIn, { group: g.title }) : L.pages)}</h2>\n${grid(mates)}`);
  const others = [...groups.filter((x) => x !== g && inGroup(x).length), ...(g ? loose : [])];
  if (others.length) out.push(`${grid(others)}`);
  return out.join('\n');
};

function contentPage(p) {
  const g = groupOf(p), cta = { ...(site.cta || {}), ...(p.cta || {}) }, bad = guard(p);
  const img = p.image?.src, ldImg = shareable(img);
  const main = p.schemaType
    ? { '@context': 'https://schema.org', '@type': p.schemaType, name: p.title, description: p.description, url: A.abs(p.path), ...(ldImg ? { image: A.assetAbs(ldImg) } : {}) }
    : { '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: p.description, inLanguage: site.lang, mainEntityOfPage: A.abs(p.path),
      ...(ldImg ? { image: A.assetAbs(ldImg) } : {}), ...(p.updated ? { dateModified: p.updated } : {}),
      ...(p.about ? { about: { '@type': p.about.type || 'Thing', name: p.about.name } } : {}),
      ...(site.author?.name ? { author: { '@type': site.author.type || 'Person', name: site.author.name, ...(site.author.url ? { url: site.author.url } : {}) } } : {}),
      isPartOf: { '@type': 'WebSite', name: site.name, url: A.abs('') } };
  const body = `${p.nature === 'legend' || g?.showNature ? `<p class="badge">${typo(natureLabel(p))}</p>\n` : ''}<h1>${typo(p.title)}</h1>
<p class="lead">${inline(p.lead)}</p>
${img ? `<figure><img src="${esc(A.asset(img))}" width="${Number(p.image.width) || 1200}" height="${Number(p.image.height) || 675}" alt="${esc(p.image.alt || '')}">${p.image.caption ? `<figcaption>${typo(p.image.caption)}</figcaption>` : ''}</figure>\n` : ''}${p.sections.map((s) => `<h2>${typo(s.heading)}</h2>\n${(s.paragraphs || []).map((x) => `<p>${inline(x)}</p>`).join('\n')}`).join('\n')}
${p.kind === 'business' ? `<p class="notice">${typo(site.businessNotice || L.businessNotice)}</p>\n` : ''}${p.keyFacts.length ? `<section class="facts"><h2>${typo(L.keyFacts)}</h2><dl>${p.keyFacts.map((k) => `<div><dt>${typo(k.label)}</dt><dd>${inline(k.value)}</dd></div>`).join('')}</dl></section>\n` : ''}${cta.href && cta.label ? `<section class="cta">${cta.heading ? `<h2>${typo(cta.heading)}</h2>` : ''}${cta.text ? `<p>${typo(cta.text)}</p>` : ''}<a class="btn" href="${esc(target(cta.href) || cta.href)}">${typo(cta.label)}</a></section>\n` : ''}${moreLinks(p)}
${p.sources.length ? `<section class="sources"><h2>${typo(L.sources)}</h2><p>${typo(site.consulted ? fill(L.sourcesIntro, { date: site.consulted }) : L.sourcesIntroNoDate)}</p>${srcList(p.sources)}</section>` : ''}`;
  return doc({ path: p.path, title: p.seoTitle, description: p.description, image: img, ld: [main], body, noindex: bad.length > 0,
    banner: bad.length ? `<p class="preview">PREVIEW, do not publish: ${esc(bad.join(', '))}.</p>\n` : '',
    crumbs: [...(g ? [{ label: g.title, path: g.path }] : []), { label: p.title, path: p.path }] });
}

const listing = (list, withNature) => `<ul class="list">${list.map((q) => `<li><a href="${esc(A.href(q.path))}">${typo(q.title)}</a>${withNature ? `<small>${typo(natureLabel(q))}</small>` : ''}<p>${inline(q.lead)}</p></li>`).join('')}</ul>`;

function groupPage(g) {
  const list = inGroup(g), mixed = g.showNature || new Set(list.map((p) => p.nature)).size > 1;
  const body = `<h1>${typo(g.title)}</h1>
${g.lead ? `<p class="lead">${inline(g.lead)}</p>\n` : ''}${listing(list, mixed)}
<p class="notice">${typo(L.groupNote)} <a href="${esc(A.href(sourcesPath))}">${typo(L.allSources)}</a>.</p>
${(() => { const others = [...groups.filter((x) => x !== g && inGroup(x).length), ...loose]; return others.length ? `<ul class="more">${others.map((x) => `<li><a href="${esc(A.href(x.path))}">${typo(x.title)}</a></li>`).join('')}</ul>` : ''; })()}`;
  const ld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: g.title, url: A.abs(g.path), inLanguage: site.lang, hasPart: list.map((p) => ({ '@type': 'Article', headline: p.title, url: A.abs(p.path) })) };
  return doc({ path: g.path, title: g.seoTitle || `${g.title} | ${site.name}`, description: g.description || g.lead || site.summary || g.title, type: 'website', ld: [ld], body, crumbs: [{ label: g.title, path: g.path }] });
}

function sourcesPage() {
  const unique = new Set(pages.flatMap((p) => p.sources.map((s) => s.url)));
  const body = `<h1>${typo(L.sourcesTitle)}</h1>
<p class="lead">${typo(fill(L.sourcesLead, { n: unique.size, when: site.consulted ? fill(L.when, { date: site.consulted }) : '' }))}</p>
<p>${typo(L.method)}${site.contact?.href ? ` ${typo(L.reportError)} <a href="${esc(site.contact.href)}" rel="noopener">${typo(site.contact.label || site.contact.href)}</a>.` : ''}</p>
${site.sourcesNote ? `<p>${inline(site.sourcesNote)}</p>\n` : ''}${pages.filter((p) => p.sources.length).map((p) => `<section class="sources"><h2><a href="${esc(A.href(p.path))}">${typo(p.title)}</a></h2>${srcList(p.sources)}</section>`).join('\n')}`;
  return doc({ path: sourcesPath, title: fill(L.sourcesSeoTitle, { site: site.name }), description: fill(L.sourcesDescription, { site: site.name }), type: 'website', body, crumbs: [{ label: L.sourcesTitle, path: sourcesPath }] });
}

function homePage() {
  const h = site.home || {};
  const body = `<h1>${typo(h.title || site.name)}</h1>
${h.lead || site.summary ? `<p class="lead">${inline(h.lead || site.summary)}</p>\n` : ''}${loose.length ? listing(loose, false) + '\n' : ''}${groups.filter((g) => inGroup(g).length).map((g) => `<h2><a href="${esc(A.href(g.path))}">${typo(g.title)}</a></h2>\n${g.lead ? `<p>${inline(g.lead)}</p>\n` : ''}<ul class="more">${inGroup(g).map((q) => `<li><a href="${esc(A.href(q.path))}">${typo(q.title)}</a></li>`).join('')}</ul>`).join('\n')}`;
  const ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: A.abs(''), inLanguage: site.lang, ...(site.summary ? { description: site.summary } : {}) };
  return doc({ path: '', title: h.seoTitle || site.name, description: h.description || site.summary || site.name, type: 'website', ld: [ld], body, crumbs: [] });
}

// ---------------------------------------------------------------- write
const written = [];
const put = (rel, text) => { const f = join(OUT, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); written.push(rel); };
if (site.static) {
  const from = isAbsolute(site.static) ? site.static : join(dir, site.static);
  if (existsSync(from)) { mkdirSync(OUT, { recursive: true }); cpSync(from, OUT, { recursive: true }); } else console.error(`warning: "static" folder not found: ${from}`);
}
for (const p of pages) put(A.file(p.path), contentPage(p));
const liveGroups = groups.filter((g) => inGroup(g).length);
for (const g of liveGroups) put(A.file(g.path), groupPage(g));
put(A.file(sourcesPath), sourcesPage());
if (site.home?.generate) put('index.html', homePage());

// sitemap.xml: lastmod only where it is true. Google ignores the field when it is not reliable,
// and ignores priority and changefreq altogether, so they are not written.
const indexable = pages.filter((p) => !guard(p).length);
const newest = (list) => list.map((p) => p.updated).filter(Boolean).sort().pop() || null;
const extra = (site.extraUrls || []).map((e) => (typeof e === 'string' ? { path: e } : e));
const entries = [
  { loc: A.abs(''), mod: newest(indexable) },
  ...indexable.filter((p) => !p.group).map((p) => ({ loc: A.abs(p.path), mod: p.updated })),
  ...liveGroups.flatMap((g) => [{ loc: A.abs(g.path), mod: newest(inGroup(g)) }, ...inGroup(g).filter((p) => !guard(p).length).map((p) => ({ loc: A.abs(p.path), mod: p.updated }))]),
  { loc: A.abs(sourcesPath), mod: newest(indexable) },
  ...extra.filter((e) => e.path !== '/' && e.sitemap !== false).map((e) => ({ loc: A.assetAbs(e.path), mod: e.updated || null })),
];
const xml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((e) => `  <url><loc>${xml(e.loc)}</loc>${e.mod || args.date ? `<lastmod>${e.mod || args.date}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);

// robots.txt: everything open, and the AI crawlers named one by one so that the intent is explicit.
// "aiTraining": "disallow" keeps answer engines in and tells training crawlers to stay out.
const R = site.robots || {}, training = R.aiTraining === 'disallow';
const names = site.aiCrawlers ? { search: site.aiCrawlers, training: [] } : AI_CRAWLERS;
const rules = (R.disallow || []).map((d) => `Disallow: ${d}`).join('\n');
const block = (ua, body) => `User-agent: ${ua}\n${body}\n`;
put('robots.txt', [block('*', rules ? `${rules}\nAllow: /` : 'Allow: /'),
  ...names.search.map((n) => block(n, rules ? `${rules}\nAllow: /` : 'Allow: /')),
  ...names.training.map((n) => block(n, training ? 'Disallow: /' : rules ? `${rules}\nAllow: /` : 'Allow: /')),
  `Sitemap: ${A.abs('').replace(/\/$/, '')}/sitemap.xml\n`].join('\n'));

// llms.txt (llmstxt.org): a plain summary of the site with one line per page.
const line = (label, url, note) => `- [${label}](${url})${note ? ': ' + note : ''}`;
const LL = site.llms || {};
put('llms.txt', [`# ${site.name}`, site.summary ? `> ${site.summary}` : null, site.about || null,
  ...(LL.sections || []).map((s) => `## ${s.title}\n\n${s.links.map((l) => line(l.label, /^https?:/.test(l.href) ? l.href : A.assetAbs(l.href), l.note)).join('\n')}`),
  loose.filter((p) => !guard(p).length).length ? `## ${LL.pagesTitle || L.pages}\n\n${loose.filter((p) => !guard(p).length).map((p) => line(p.title, A.abs(p.path), p.description)).join('\n')}` : null,
  ...liveGroups.map((g) => `## ${g.title}\n\n${inGroup(g).filter((p) => !guard(p).length).map((p) => line(p.title, A.abs(p.path), p.description)).join('\n')}`),
  `## ${LL.optionalTitle || L.optional}\n\n${[line(L.llmsSources, A.abs(sourcesPath)), ...extra.filter((e) => e.label).map((e) => line(e.label, A.assetAbs(e.path), e.note)), line(L.sitemap, A.abs('').replace(/\/$/, '') + '/sitemap.xml')].join('\n')}`,
].filter(Boolean).join('\n\n') + '\n');

if (site.indexNowKey) {
  if (/^[A-Za-z0-9-]{8,128}$/.test(site.indexNowKey)) put(`${site.indexNowKey}.txt`, site.indexNowKey);
  else console.error('warning: "indexNowKey" must be 8 to 128 characters among a-z A-Z 0-9 and "-"; key file not written');
}
if (args['links-fragment']) {
  const f = resolve(args['links-fragment']); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, [...liveGroups.map((g) => ({ path: g.path, title: g.title })), ...loose].map((q) => `<a href="${esc(A.href(q.path))}">${typo(q.title)}</a>`).join('\n') + '\n');
}

if (missingImages.size) console.error(`warning: image file not found in ${OUT}, so not announced as a share image: ${[...missingImages].join(', ')}. Put it in the "static" folder of the config, or in the output folder before building.`);
if (A.base) console.error(`note: the site lives under "${A.base}". robots.txt only counts at the root of the host; the one written here will be ignored unless you control that root.`);
if (blocked.length) console.error(`PREVIEW build: ${blocked.length} page(s) marked noindex and left out of sitemap.xml and llms.txt (${blocked.map((p) => p.id).join(', ')}). Do not deploy it.`);
say(`${pages.length} page(s), ${liveGroups.length} group index(es), ${A.file(sourcesPath)}, sitemap.xml (${entries.length} addresses), robots.txt, llms.txt${site.indexNowKey ? ', IndexNow key' : ''}${site.home?.generate ? ', index.html' : ''}`);
say(`written to ${OUT}  (${written.length} files, address ${site.url}, urlStyle "${site.urlStyle}")`);
