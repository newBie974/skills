#!/usr/bin/env node
// Saves what the research-then-verify pass returned as one JSON file per page, in the pages
// folder of the site. It never overwrites a page a human corrected.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute } from 'node:path';
import { parseArgs, bodyText, wordCount } from './lib.mjs';

const HELP = `save_results.mjs  save researched pages as one JSON file per page

Usage
  node save_results.mjs --site content/site.json --from results.json [options]

Options
  --site <file>     site config; pages go to its "pagesDir" (default "pages", next to the config).
  --from <file>     what the pass returned. Accepted shapes: the output of the workflow
                    ({ "pages": [...] }, also when wrapped in { "result": ... }), a list of
                    pages, a single page, or a list of { "pages": [...] } batches. "-" reads stdin.
                    Roles played by hand: the workflow marks what its verifier returned,
                    you must say it yourself. Wrap the verifier's answer as
                    { "verification": "verified", "pages": [...] }. A page that carries no
                    mark is saved "unverified" and the build refuses it.
  --group <id>      group to give to pages that have none.
  --date <YYYY-MM-DD>  value of "updated" for pages that have none (default: today).
  --force           overwrite existing page files. A page marked "verification": "human"
                    is never overwritten: it holds corrections made by a person.
  --dry-run         print what would be written, write nothing.
  --help

Exit code  0 saved (an unverified page is saved too, and reported), 1 unreadable input or a
           page skipped for its id, 2 bad usage.

Then run check_content.mjs (lint and review sheet) and build_pages.mjs.
`;

let args;
try { args = parseArgs(process.argv.slice(2), { site: 'value', from: 'value', group: 'value', date: 'value', force: 'flag', 'dry-run': 'flag', help: 'flag' }).opts; }
catch (e) { console.error(e.message); process.exit(2); }
if (args.help || !args.site || !args.from) { console.log(HELP); process.exit(args.help ? 0 : 2); }

const sitePath = resolve(args.site);
if (!existsSync(sitePath)) { console.error(`site config not found: ${sitePath}`); process.exit(1); }
let site;
try { site = JSON.parse(readFileSync(sitePath, 'utf8')); } catch (e) { console.error(`${sitePath}: ${e.message}`); process.exit(1); }
const pagesDir = isAbsolute(site.pagesDir || '') ? site.pagesDir : join(dirname(sitePath), site.pagesDir || 'pages');
if (!site.pagesDir) console.error(`note: the site config has no "pagesDir"; writing to ${pagesDir}. Add "pagesDir": "pages" to the config.`);

let data;
try { data = JSON.parse(readFileSync(args.from === '-' ? 0 : resolve(args.from), 'utf8')); }
catch (e) { console.error(`cannot read ${args.from}: ${e.message}`); process.exit(1); }

// Flatten every accepted shape into a list of pages.
const isPage = (o) => o && typeof o === 'object' && typeof o.id === 'string' && ('sections' in o || 'lead' in o);
function flatten(o, inherited = {}) {
  if (Array.isArray(o)) return o.flatMap((x) => flatten(x, inherited));
  if (!o || typeof o !== 'object') return [];
  if (isPage(o)) return [{ ...inherited, ...o }];
  if ('result' in o) return flatten(o.result, inherited);
  if (Array.isArray(o.pages)) return flatten(o.pages, o.verification ? { verification: o.verification } : inherited);
  return [];
}
const pages = flatten(data);
if (!pages.length) { console.error('no page found in the input (expected pages with "id" and "sections")'); process.exit(1); }

const today = args.date || new Date().toISOString().slice(0, 10);
const ORDER = ['id', 'path', 'group', 'order', 'title', 'seoTitle', 'description', 'lead', 'nature', 'kind', 'schemaType', 'about', 'sensitive', 'sections', 'keyFacts', 'image', 'cta', 'sources', 'uncertainties', 'corrections', 'verification', 'updated'];
let written = 0, kept = 0, skipped = 0; const rows = [];
for (const raw of pages) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(raw.id)) { console.error(`skipped: id "${raw.id}" is not lowercase letters, digits and hyphens`); skipped++; continue; }
  const p = { nature: 'fact', kind: 'article', uncertainties: [], ...raw };
  if (!p.group && args.group) p.group = args.group;
  if (!p.verification) p.verification = 'unverified';      // nothing says the second pass ran
  if (!p.updated) p.updated = today;
  const sorted = Object.fromEntries([...ORDER.filter((k) => k in p).map((k) => [k, p[k]]), ...Object.entries(p).filter(([k]) => !ORDER.includes(k))]);
  const file = join(pagesDir, `${p.id}.json`);
  let state = 'new';
  if (existsSync(file)) {
    const old = JSON.parse(readFileSync(file, 'utf8'));
    if (old.verification === 'human') { state = 'KEPT (corrected by a human)'; kept++; }
    else if (!args.force) { state = 'KEPT (exists, use --force)'; kept++; }
    else state = 'overwritten';
  }
  if (!state.startsWith('KEPT') && !args['dry-run']) { mkdirSync(pagesDir, { recursive: true }); writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n'); written++; }
  rows.push([p.id, p.nature, p.kind, String((p.seoTitle || '').length), String((p.description || '').length), String(wordCount(bodyText({ lead: p.lead, sections: p.sections || [] }))), String((p.sources || []).length), String(p.uncertainties.length), String((p.corrections || []).length), p.verification === 'verified' ? 'verified' : p.verification.toUpperCase(), state]);
}
const head = ['id', 'nature', 'kind', 'title', 'descr', 'words', 'src', 'uncert', 'corr', 'verification', 'file'];
const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
for (const r of [head, ...rows]) console.log(r.map((c, i) => c.padEnd(w[i])).join('  '));
console.log(`${args['dry-run'] ? 'dry run: ' : ''}${written} page file(s) written to ${pagesDir}, ${kept} kept as they were`);
const bad = rows.filter((r) => r[9] !== 'verified' && r[9] !== 'HUMAN');
if (bad.length) console.log(`NOT VERIFIED: ${bad.map((r) => r[0]).join(', ')}. Run the verifier role on them before publishing. If it did run (roles played by hand), wrap its answer as { "verification": "verified", "pages": [...] } and save again with --force.`);
if (skipped) { console.error(`${skipped} page(s) skipped: fix the id and save again`); process.exit(1); }
