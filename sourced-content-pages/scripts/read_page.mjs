#!/usr/bin/env node
// Prints the words of a web page as a script receives them, so that a fact is checked against
// the page and not against a summary of it. Node 22+, no npm dependency.
import { parseArgs } from './lib.mjs';

const HELP = `read_page.mjs  print the words of a web page, or only the passages you look for

Usage
  node read_page.mjs <address> [<address> ...] [options]

Options
  --find <words>   print only the passages that hold one of these words or phrases
                   (comma-separated, so a phrase cannot hold a comma; case, accents and
                   line breaks ignored), and say which were not found. Text drawn by
                   JavaScript or held in an image is not seen.
  --around <n>     lines kept before and after each passage (default 1).
  --max <n>        without --find, print at most n characters per page (default 20000,
                   0 for everything).
  --help

Why  A fetch tool that answers a question about a page gives you a summary written by a
     model, and a summary is where a date or a name goes wrong. This prints what is on the
     page. It sends a generic user agent and runs no JavaScript. A page that refuses it (401,
     403, 429) was not opened: it is not a source until somebody opens it by hand.

Exit code  0 every address read and, with --find, at least one word found in each;
           1 an address could not be read, or held none of the words; 2 bad usage.
`;

let parsed;
try { parsed = parseArgs(process.argv.slice(2), { find: 'value', around: 'value', max: 'value', help: 'flag' }); }
catch (e) { console.error(e.message); process.exit(2); }
const { opts, rest: urls } = parsed;
if (opts.help || !urls.length) { console.log(HELP); process.exit(opts.help ? 0 : 2); }
const bad = urls.find((u) => !/^https?:\/\/[^\s/]+/.test(u));
if (bad) { console.error(`not a web address: ${bad}`); process.exit(2); }
const AROUND = Math.max(0, parseInt(opts.around ?? '1', 10) || 0), MAX = parseInt(opts.max ?? '20000', 10) || 0;

const UA = 'Mozilla/5.0 (compatible; content-check/1.0)';
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', hellip: '...', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', uuml: 'ü', ouml: 'ö', auml: 'ä', ntilde: 'ñ' };
const entities = (t) => t.replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => NAMED[n] ?? NAMED[n.toLowerCase()] ?? ' ');
// One line per block of the page (paragraph, heading, list item, table row).
const toLines = (html) => entities(html.replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|dd|dt|blockquote|section|article|figcaption|title|pre)\s*>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const fold = (t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'");

async function open(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const type = r.headers.get('content-type') || '';
    if (!r.ok) { await r.body?.cancel(); return { status: r.status, type }; }
    if (!/text\/|xhtml/.test(type)) { await r.body?.cancel(); return { status: r.status, type, unread: true }; }
    const buf = new Uint8Array(await r.arrayBuffer()).slice(0, 5_000_000), cs = (type.match(/charset=([\w-]+)/i) || [])[1] || 'utf-8';
    let text; try { text = new TextDecoder(cs).decode(buf); } catch { text = new TextDecoder().decode(buf); }
    return { status: r.status, type, final: r.url, lines: /html|xml/.test(type) || /^\s*<(!doctype|html)/i.test(text) ? toLines(text) : text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean) };
  } catch (e) { return { status: 0, error: e.cause?.code || e.name || String(e) }; }
}

const wanted = opts.find ? opts.find.split(',').map((w) => w.trim()).filter(Boolean) : null;
let failed = 0;
for (const url of urls) {
  const r = await open(url);
  if (!r.lines) {
    failed++;
    const why = r.error === 'ENOTFOUND' ? 'the host does not exist' : r.error ? `could not be opened (${r.error})` : [401, 403, 429].includes(r.status) ? `refused the script (${r.status}): open it by hand, it is not a source until then` : r.unread ? `is not text (${r.type || 'no content type'}): open it by hand` : `answers ${r.status}`;
    console.log(`== ${url}\n   NOT READ: ${why}\n`);
    continue;
  }
  const words = r.lines.reduce((n, l) => n + l.split(' ').length, 0);
  console.log(`== ${r.final || url}  (${r.status}, ${r.type.split(';')[0]}, ${words} words)`);
  if (!wanted) {
    const all = r.lines.join('\n');
    console.log(MAX && all.length > MAX ? `${all.slice(0, MAX)}\n[cut at ${MAX} of ${all.length} characters: --max 0 prints everything, --find prints only what you look for]\n` : all + '\n');
    continue;
  }
  // Searched in the whole text, so that a phrase cut by a line break (scanned books) is still found.
  const folded = r.lines.map(fold), starts = [], keep = new Set(), hit = new Map();
  let whole = ''; for (const l of folded) { starts.push(whole.length); whole += l + ' '; }
  const lineAt = (pos) => { let i = starts.length - 1; while (i > 0 && starts[i] > pos) i--; return i; };
  for (const w of wanted) {
    const f = fold(w).replace(/\s+/g, ' ');
    for (let at = whole.indexOf(f); at >= 0; at = whole.indexOf(f, at + 1)) {
      hit.set(w, (hit.get(w) || 0) + 1);
      for (let j = Math.max(0, lineAt(at) - AROUND); j <= Math.min(folded.length - 1, lineAt(at + f.length - 1) + AROUND); j++) keep.add(j);
    }
  }
  // A long line (a whole article in one paragraph) is cut around the first word found in it.
  const show = (i) => { const l = r.lines[i]; if (l.length <= 700) return l; const at = Math.max(0, ...wanted.map((w) => folded[i].indexOf(fold(w))).filter((x) => x >= 0).slice(0, 1)); return `${at > 300 ? '...' : ''}${l.slice(Math.max(0, at - 300), at + 400)}${at + 400 < l.length ? '...' : ''}`; };
  let last = -2;
  for (const i of [...keep].sort((a, b) => a - b)) { if (i > last + 1 && last >= 0) console.log('   --'); console.log(`   ${show(i)}`); last = i; }
  const missing = wanted.filter((w) => !hit.has(w));
  console.log(`   found: ${wanted.filter((w) => hit.has(w)).map((w) => `"${w}" (${hit.get(w)})`).join(', ') || 'nothing'}${missing.length ? `\n   NOT FOUND in the text received: ${missing.map((w) => `"${w}"`).join(', ')}` : ''}\n`);
  if (!hit.size) failed++;
}
process.exit(failed ? 1 : 0);
