// Shared by build_pages.mjs, check_content.mjs, check_site.mjs and save_results.mjs.
// Node 22+, no npm dependency. Loads the site config and the pages, applies defaults.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute } from 'node:path';

// ---------------------------------------------------------------- command line
// spec: { name: 'value' | 'flag' }. Returns { opts, rest }. Unknown options are an error.
export function parseArgs(argv, spec) {
  const opts = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    if (!(k in spec)) throw new Error(`unknown option --${k} (try --help)`);
    if (spec[k] === 'flag') opts[k] = true;
    else { const v = inline ?? argv[++i]; if (v === undefined) throw new Error(`--${k} needs a value`); opts[k] = v; }
  }
  return { opts, rest };
}

// ---------------------------------------------------------------- robots
// Tokens read from each vendor's own documentation on 2026-12-30 (see REFERENCE.md).
// "search": indexing for an answer engine, or a fetch started by a user's question.
// "training": the content may be used to train models. Some of these are not crawlers but
// robots.txt product tokens (Google-Extended, Applebot-Extended).
export const AI_CRAWLERS = {
  search: ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'MistralAI-Index', 'MistralAI-User', 'Bingbot'],
  training: ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'MistralAI-Training', 'CCBot'],
};

// ---------------------------------------------------------------- interface strings
// English by default, French when lang starts with "fr". site.labels overrides any of them.
const LABELS = {
  en: {
    home: 'Home', sources: 'Sources', keyFacts: 'Key facts', legend: 'Legend', fact: 'History', pages: 'Pages',
    breadcrumb: 'Breadcrumb', otherIn: 'Also in {group}', allSources: 'All sources of the site', sitemap: 'Sitemap', optional: 'Optional',
    sourcesIntro: 'Text written for this site from the following pages, consulted in {date}.',
    sourcesIntroNoDate: 'Text written for this site from the following pages.',
    sourcesTitle: 'Sources of the texts', sourcesSeoTitle: 'Sources of the texts on {site}',
    sourcesDescription: 'Every source consulted to write the pages of {site}, listed page by page.',
    sourcesLead: 'The texts of this site were written from {n} public pages{when}, then checked fact by fact. Here they are, page by page.',
    when: ', consulted in {date}',
    method: 'Every text was written for this site, without reusing sentences from its sources. A fact that two independent sources did not confirm was removed. Where sources disagree, the page says so. Legends are told as legends.',
    reportError: 'Found a mistake? The texts can be corrected:',
    groupNote: 'Each page gives its sources at the bottom.',
    businessNotice: 'Opening times, prices and services change: check with the business itself before you travel.',
    llmsSources: 'Sources of the texts, page by page',
  },
  fr: {
    home: 'Accueil', sources: 'Sources', keyFacts: 'Repères', legend: 'Légende', fact: 'Histoire', pages: 'Pages',
    breadcrumb: 'Fil d’Ariane', otherIn: 'Aussi dans {group}', allSources: 'Toutes les sources du site', sitemap: 'Plan du site', optional: 'Optional',
    sourcesIntro: 'Texte rédigé pour ce site à partir des pages suivantes, consultées en {date}.',
    sourcesIntroNoDate: 'Texte rédigé pour ce site à partir des pages suivantes.',
    sourcesTitle: 'Sources des textes', sourcesSeoTitle: 'Sources des textes de {site}',
    sourcesDescription: 'Toutes les sources consultées pour rédiger les pages de {site}, classées page par page.',
    sourcesLead: 'Les textes de ce site ont été rédigés à partir de {n} pages publiques{when}, puis relus fait par fait. Les voici, page par page.',
    when: ', consultées en {date}',
    method: 'Chaque texte a été rédigé pour ce site, sans reprendre les phrases de ses sources. Un fait que deux sources indépendantes ne confirmaient pas a été retiré. Quand les sources se contredisent, la page le dit. Les légendes sont racontées comme des légendes.',
    reportError: 'Une erreur ? Les textes se corrigent :',
    groupNote: 'Chaque page donne ses sources en bas.',
    businessNotice: 'Horaires, tarifs et services changent : vérifiez-les auprès de l’établissement avant de vous déplacer.',
    llmsSources: 'Sources des textes, page par page',
  },
};
export const labelsFor = (site) => ({ ...LABELS.en, ...(String(site.lang || 'en').toLowerCase().startsWith('fr') ? LABELS.fr : {}), ...(site.labels || {}) });
export const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

// ---------------------------------------------------------------- loading
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw new Error(`${f}: ${e.message}`); } };
const isoDay = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Loads site.json and every page. A pages file is either one page object or { "pages": [...] }.
// Returns { site, pages, groups, dir, problems } ; problems are structural (the linter reports the rest).
export function loadSite(sitePath, { url } = {}) {
  const file = resolve(sitePath);
  if (!existsSync(file)) throw new Error(`site config not found: ${file}`);
  const site = readJson(file), dir = dirname(file), problems = [];
  const raw = [];
  const take = (obj, from) => {
    if (Array.isArray(obj?.pages)) obj.pages.forEach((p) => raw.push({ ...p, _file: from }));
    else if (obj && typeof obj === 'object' && !Array.isArray(obj)) raw.push({ ...obj, _file: from });
    else problems.push(`${from}: expected a page object or { "pages": [...] }`);
  };
  if (Array.isArray(site.pages)) site.pages.forEach((p) => raw.push({ ...p, _file: file }));
  const pagesDir = site.pagesDir ? (isAbsolute(site.pagesDir) ? site.pagesDir : join(dir, site.pagesDir)) : null;
  if (pagesDir) {
    if (!existsSync(pagesDir)) problems.push(`pagesDir not found: ${pagesDir}`);
    else for (const f of readdirSync(pagesDir).filter((x) => x.endsWith('.json')).sort()) take(readJson(join(pagesDir, f)), join(pagesDir, f));
  }
  for (const f of site.content || []) take(readJson(isAbsolute(f) ? f : join(dir, f)), f);

  site.url = String(url || process.env.SITE_URL || site.url || '').replace(/\/+$/, '');
  site.lang = site.lang || 'en';
  site.urlStyle = site.urlStyle || 'dir';
  if (!['dir', 'html', 'clean'].includes(site.urlStyle)) problems.push(`urlStyle must be "dir", "html" or "clean", got "${site.urlStyle}"`);
  const groups = (site.groups || []).map((g) => ({ ...g, path: String(g.path || g.id).replace(/^\/+|\/+$/g, '') }));
  const pages = raw.filter((p) => !p.draft).map((p) => {
    const g = groups.find((x) => x.id === p.group);
    return {
      ...p,
      path: String(p.path || (g ? `${g.path}/${p.id}` : p.id)).replace(/^\/+|\/+$/g, '').replace(/\.html$/, ''),
      kind: p.kind || 'article', nature: p.nature || 'fact',
      sections: p.sections || [], sources: p.sources || [], keyFacts: p.keyFacts || [],
      updated: isoDay(p.updated),
    };
  });
  // Reading order: loose pages first, then the groups as declared; inside each, "order" then file order.
  const rank = (p) => { const i = groups.findIndex((g) => g.id === p.group); return i < 0 ? -1 : i; };
  pages.forEach((p, i) => { p._n = i; });
  pages.sort((a, b) => rank(a) - rank(b) || (a.order ?? 1000) - (b.order ?? 1000) || a._n - b._n);
  return { site, pages, groups, dir, drafts: raw.filter((p) => p.draft).length, problems };
}

// ---------------------------------------------------------------- addresses
// site.url may carry a sub-path (project pages on a shared host): every internal link gets that prefix.
export function addresses(site) {
  let base = '';
  try { base = new URL(site.url).pathname.replace(/\/+$/, ''); } catch { /* reported by the linter */ }
  const origin = (() => { try { return new URL(site.url).origin; } catch { return ''; } })();
  const tail = (path) => (path === '' ? '/' : site.urlStyle === 'dir' ? `/${path}/` : site.urlStyle === 'html' ? `/${path}.html` : `/${path}`);
  return {
    base, origin,
    href: (path) => base + tail(path),                 // link inside the site
    abs: (path) => origin + base + tail(path),         // canonical address
    file: (path) => (path === '' ? 'index.html' : site.urlStyle === 'dir' ? `${path}/index.html` : `${path}.html`),
    asset: (src) => (/^https?:\/\//.test(src) ? src : base + (src.startsWith('/') ? src : '/' + src)),
    assetAbs: (src) => (/^https?:\/\//.test(src) ? src : origin + base + (src.startsWith('/') ? src : '/' + src)),
  };
}

// ---------------------------------------------------------------- text
export const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;                 // the only inline markup: [label](target)
export const stripLinks = (t) => String(t ?? '').replace(LINK, '$1');
export const pageTexts = (p) => [p.title, p.seoTitle, p.description, p.lead, ...p.sections.flatMap((s) => [s.heading, ...(s.paragraphs || [])]), ...p.keyFacts.flatMap((k) => [k.label, k.value]), p.image?.alt, p.image?.caption, p.cta?.label, p.cta?.text].filter((x) => typeof x === 'string');
export const bodyText = (p) => stripLinks([p.lead, ...p.sections.flatMap((s) => s.paragraphs || [])].filter(Boolean).join('\n'));
export const wordCount = (t) => (String(t).trim().match(/\S+/g) || []).length;
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };
export const exists = (f) => existsSync(f) && statSync(f).isFile();
