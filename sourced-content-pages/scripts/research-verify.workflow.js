export const meta = {
  name: 'research-verify',
  description: 'Research each topic on the web and write its page, then have an independent agent fact-check it',
  whenToUse: 'Sourced content pages: one research agent then one verifier agent per topic. Pass topics and shared rules through args.',
  phases: [
    { title: 'Research', detail: 'one agent per topic (or per batch of related topics): read sources, write the page' },
    { title: 'Verify', detail: 'a second agent re-checks every fact, removes what two sources do not confirm, logs each correction' },
  ],
}

// Optional accelerator for Claude Code. The same two roles are written out in REFERENCE.md
// for harnesses without a workflow tool: any agent can play them one after the other.
//
// args = {
//   context:  'What the site is and who reads it, in two or three sentences.',      (required)
//   language: 'English',                         language the pages are written in  (default English)
//   mustMention: 'Port-Example',                 word every seoTitle must contain   (optional)
//   preferredSources: ['official registers', 'the town council site', ...],         (optional)
//   rules: ['extra editorial rule', ...],        shared rules added to the built-in ones (optional)
//   topics: [                                                                        (required)
//     { id: 'lighthouse', name: 'The lighthouse of Port-Example',
//       brief: 'What to cover, what to double-check.',
//       kind: 'article' | 'place' | 'business',  default article
//       nature: 'fact' | 'legend',               a hint; the agents decide from the sources
//       group: 'places',                         site group, copied onto the page as is
//       batch: 'harbour',                        topics sharing a batch go to the same two agents
//       words: [250, 450] },                     default by kind
//   ],
// }
// Returns { pages: [...], missing: [ids] }. Save it to a file and hand it to save_results.mjs.
// A page whose verification did not run comes back with "verification": "unverified":
// build_pages.mjs refuses to publish it.

const A = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
if (!A.context || !Array.isArray(A.topics) || !A.topics.length) {
  throw new Error('research-verify needs args: { context: "...", topics: [{ id, name, brief }, ...] } (see the header of the script)')
}
const badId = A.topics.find((t) => !t || !/^[a-z0-9][a-z0-9-]*$/.test(t.id || '') || !t.name)
if (badId) throw new Error(`every topic needs an "id" (lowercase letters, digits, hyphens) and a "name": ${JSON.stringify(badId)}`)
const LANGUAGE = A.language || 'English'
const WORDS = { article: [300, 500], place: [250, 450], business: [120, 220] }

const PAGE = {
  type: 'object',
  required: ['id', 'title', 'nature', 'seoTitle', 'description', 'lead', 'sections', 'sources', 'uncertainties'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    nature: { type: 'string', enum: ['fact', 'legend'] },
    seoTitle: { type: 'string' },
    description: { type: 'string' },
    lead: { type: 'string' },
    sections: { type: 'array', items: { type: 'object', required: ['heading', 'paragraphs'], properties: { heading: { type: 'string' }, paragraphs: { type: 'array', items: { type: 'string' } } } } },
    keyFacts: { type: 'array', items: { type: 'object', required: ['label', 'value'], properties: { label: { type: 'string' }, value: { type: 'string' } } } },
    sources: { type: 'array', items: { type: 'object', required: ['title', 'url'], properties: { title: { type: 'string' }, url: { type: 'string' } } } },
    uncertainties: { type: 'array', items: { type: 'string' } },
    sensitive: { type: 'string' },
    corrections: { type: 'array', items: { type: 'string' } },
  },
}
const SCHEMA = { type: 'object', required: ['pages'], properties: { pages: { type: 'array', items: PAGE } } }

const list = (xs) => xs.map((x) => `- ${x}`).join('\n')
const extra = Array.isArray(A.rules) && A.rules.length ? `\nRules specific to this site\n${list(A.rules)}\n` : ''
const prefer = Array.isArray(A.preferredSources) && A.preferredSources.length ? ` Look first at: ${A.preferredSources.join('; ')}.` : ''

const researchPrompt = (topics) => `You research and write content pages for a website. You write NO file: you return structured data.

Context: ${A.context}
Language of the pages: ${LANGUAGE}.

How to research
- Search the web, then OPEN AND READ the pages. A search-result summary is not a source. A page you could not open (refused, paywalled) is not a source either: say so in "uncertainties".${prefer}
- Prefer primary and official records (registers, archives, institutions, the place's own site) to travel blogs and aggregators.
- A fact (date, name, number, title, legal status, distance) is written only if two independent sources confirm it. A site that reproduces another one (a mirror of an official record, a page copied from an encyclopedia), or that gives the first as its reference for that fact, is not a second source. Otherwise leave the fact out and note it in "uncertainties". One exception: what only one record can state (a legal protection, an entry in a register) may be written if you read that record yourself, in a sentence that names it ("the heritage register dates the listing to 1954"), and noted in "uncertainties".
- When sources disagree, never pick one silently. Write the coarser statement they all support ("in the 1840s" rather than a year), or present both versions and say which is better sourced. Note the disagreement in "uncertainties".
- Never add a detail to make the text livelier: no material, position, colour, name, dialogue or number that is not in a source you read.

Legend or fact
- "nature" is "legend" for a traditional tale and "fact" for documented history.
- A legend is told as a legend: the lead and the first section say so ("it is said", "according to the legend"). Tell it properly, in its most widespread version, then give the variants you actually read. Any real historical background goes in its own section, clearly apart from the tale.

Writing
- Entirely original wording: no sentence copied or closely paraphrased from a source, no long quotation.
- Plain, concrete sentences, useful to a curious reader or a visitor. No promotional superlatives ("must-see", "hidden gem", "nestled"). No long dash: use commas, colons or full stops.
- If the sources are too thin for the requested length, write less. Do not pad.
- Businesses (restaurants, hotels, shops; kind "business"): neutral and brief. What it is, where it is, any documented heritage interest. No prices, opening hours, ratings, reviews or promises about quality. Never state or imply that a business is open: you cannot know.
- Crime, accidents, real families: sober, no sensational detail, nothing gratuitous for a descendant to read. Do not name living private persons. When the site owner must judge whether to publish a page for such a reason, set "sensitive" to one sentence saying why.
- Do not write about the author of the site.
${extra}
For each page
- "id": exactly the id given. "title": the short title of the page.
- "seoTitle": 60 characters at most, names the subject${A.mustMention ? ` and contains "${A.mustMention}"` : ''}. "description": 155 characters at most. "lead": two sentences.
- "sections": 2 to 4, each with a "heading" and 1 to 3 "paragraphs". End with a short practical section (where it is, what can be seen today) only if that is confirmed.
- "keyFacts": 3 to 6 short confirmed facts (label, value).
- "sources": only pages you opened and read yourself (title, url). Never an address taken from a search result that you did not open, or that failed to load.
- "uncertainties": everything you could not confirm, every disagreement between sources, every page you could not open. On a researched page an empty list is suspicious.

Topics (one page each)
${topics.map((t) => { const w = t.words || WORDS[t.kind] || WORDS.article; return `- id "${t.id}": ${t.name}.${t.kind === 'business' ? ' A business: brief and neutral.' : ''}${t.nature ? ` Expected nature: ${t.nature}.` : ''} ${w[0]} to ${w[1]} words in total. ${t.brief || ''}` }).join('\n')}`

const verifyPrompt = (pages) => `You are an exacting fact-checker and copy editor. You did not write these pages and you owe them nothing. Here are content pages for a website, as JSON:

${JSON.stringify(pages)}

Context: ${A.context}
Language of the pages: ${LANGUAGE}.

Your work
1. Facts. For EVERY statement presented as a fact (date, proper name, title or function, author, legal protection, number, distance, place, whether something is open or closed), check it yourself on the web by opening and reading pages, with sources independent of those cited whenever possible. Treat an unconfirmed statement as false: what two independent sources do not confirm is REMOVED, not hedged at length. A mirror of another source does not count as a second source, and neither does a page whose reference for that fact is the first source: look at its footnotes. The one exception is what only one record can state (a legal protection, an entry in a register): it may stay if you read the record yourself and the sentence names it; list it in "uncertainties". Where sources disagree, coarsen the statement or present both versions.
2. Legends. For every page whose "nature" is "legend", check that each element of the tale (characters, names, events, ending) appears in at least one source you read. Remove invented or embellished details. Make sure the lead and the first section say plainly that it is a legend, and that the variants given are real ones.
3. Businesses. Remove prices, opening hours, ratings, anything about quality, and any statement that the business is open.
4. Tone. Remove sensational wording about crime, accidents or real families, and promotional superlatives. Set "sensitive" (one sentence) when the site owner must judge whether to publish the page.
5. Form. No sentence copied or closely paraphrased from a source: reword it. No long dash. "seoTitle" 60 characters at most, "description" 155 at most.
6. Sources. Open every address listed in "sources" yourself. Remove one that does not load, or that does not say what the page uses it for.
${extra}
Return the CORRECTED pages: same format, same "id"s, and leave untouched what is right. Complete "sources" with the pages you opened and read, never with an address only seen in a search result. Update "uncertainties": remove what you resolved, add what you found. In each page's "corrections", list every change you made and why, one line each, or an empty list if nothing had to change.`

// Topics sharing a "batch" key are researched together (related topics share their sources).
const batches = []
for (const t of A.topics) {
  const key = t.batch ? `batch:${t.batch}` : `topic:${t.id}`
  let b = batches.find((x) => x.key === key)
  if (!b) batches.push((b = { key, label: t.batch || t.id, topics: [] }))
  b.topics.push(t)
}
log(`${A.topics.length} topic(s) in ${batches.length} batch(es), two agents per batch`)

const unverified = (page, why) => ({ ...page, verification: 'unverified', corrections: [`VERIFICATION NOT DONE: ${why}`] })

const results = await pipeline(
  batches,
  (b) => agent(researchPrompt(b.topics), { label: `research:${b.label}`, phase: 'Research', schema: SCHEMA }),
  (r, b) => {
    if (!r || !Array.isArray(r.pages) || !r.pages.length) return null
    const wanted = new Set(b.topics.map((t) => t.id))
    const drafts = r.pages.filter((p) => wanted.has(p.id))
    if (!drafts.length) return null
    return agent(verifyPrompt(drafts), { label: `verify:${b.label}`, phase: 'Verify', schema: SCHEMA }).then(
      (v) => drafts.map((d) => {
        const checked = v && Array.isArray(v.pages) ? v.pages.find((p) => p.id === d.id) : null
        return checked ? { ...checked, verification: 'verified', corrections: checked.corrections || [] } : unverified(d, v ? 'the verifier did not return this page' : 'the verifier returned nothing')
      }),
      (e) => drafts.map((d) => unverified(d, `the verifier failed (${e && e.message ? e.message : 'error'})`)),
    )
  },
)

const byId = new Map(A.topics.map((t) => [t.id, t]))
const pages = results.filter(Boolean).flat().map((p) => {
  const t = byId.get(p.id) || {}
  return { ...p, kind: t.kind || 'article', ...(t.group ? { group: t.group } : {}) }
})
const done = new Set(pages.map((p) => p.id))
const missing = A.topics.map((t) => t.id).filter((id) => !done.has(id))
const notVerified = pages.filter((p) => p.verification !== 'verified').map((p) => p.id)
if (missing.length) log(`no page came back for: ${missing.join(', ')}`)
if (notVerified.length) log(`NOT VERIFIED, must not be published as is: ${notVerified.join(', ')}`)
log(`${pages.length} page(s), ${pages.reduce((n, p) => n + (p.corrections || []).length, 0)} correction(s) by the verifiers, ${pages.reduce((n, p) => n + (p.uncertainties || []).length, 0)} uncertainties for the human`)
return { pages, missing }
