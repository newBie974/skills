# Reference: sourced content pages

Facts, formats and recipes for the `sourced-content-pages` skill. Read the part you need:
what crawlers are called and what engines say they read changes every few months, and a
confident answer from memory is how a wrong `robots.txt` gets shipped.

1. [What was run, and what it showed](#1-what-was-run-and-what-it-showed)
2. [Folder layout and commands](#2-folder-layout-and-commands)
3. [Content format](#3-content-format)
4. [The two roles](#4-the-two-roles)
5. [Editorial rules and why](#5-editorial-rules-and-why)
6. [What the checks catch](#6-what-the-checks-catch)
7. [Search and AI engines](#7-search-and-ai-engines)
8. [What stays for the human](#8-what-stays-for-the-human)
9. [Differences from the reference project](#9-differences-from-the-reference-project)
10. [Known gaps](#10-known-gaps)
11. [Field notes](#11-field-notes)

---

## 1. What was run, and what it showed

The method comes from a real project: Hell-Bourg, a Creole village in Réunion island,
rebuilt as a browser 3D game ([public repo](https://github.com/newBie974/hell-bourg)).
A game is one page of JavaScript; to be found it needed text. Two research-then-verify
runs produced 23 pages in French (15 places, 8 legends and stories).

| What | Observed |
|---|---|
| The two original runs | 18 agents (9 researchers, 9 verifiers), 23 pages, 8 and 12 minutes of wall-clock, about 0.7 million tokens and 265 to 313 tool calls each |
| Corrections by the verifiers | **243** on 23 pages (126 + 117), about ten per page |
| Uncertainties recorded | 178, between 3 and 13 per page, never zero |
| Sources | 128 distinct addresses |

Everything shipped in `scripts/` was run on 2026-12-30 (Node 24, macOS):

| Script | How it was exercised | Result |
|---|---|---|
| `build_pages.mjs` | the fictional example in `assets/example/` (5 pages); the 23 real pages converted to this format; `urlStyle` dir, html and clean; a sub-path address; `--url` and `SITE_URL`; `--preview`; a config naming a share image that is not there | 30 files for the 23 pages; pages looked at in headless Chrome, light and dark, 1100 and 500 px wide; the missing image is left out of the tags, with a warning |
| `check_content.mjs` | the example (clean); a deliberately broken fixture (17 errors, 29 warnings, each rule seen firing); the example config copied with only its name and address changed; the 23 real pages offline and `--online` | on the copied config: the example's sentences, the placeholder address and the missing image are all reported; on the real pages: 0 errors and 1 false positive offline; online, see section 6 |
| `check_site.mjs` | local server on the example and on the 23-page build; a `clean` build on a server that does not support it; the live site of the reference project with `--bots`; a build made for another address, served under a host name that is not local | found 3 real defects on the live site, see section 6; the other address is reported |
| `save_results.mjs` | workflow-shaped output, stdin, a single page; refusal to overwrite; a page marked `human`; a hand-played answer with and without its mark | as documented |
| `read_page.mjs` | real pages with and without `--find`; a scanned book whose line breaks cut the phrase looked for; a PDF; a site that refuses scripts; a host that does not exist; bad usage | passages printed, words found and words absent listed; exit 1 on the PDF, the refusal, the dead host and a page holding none of the words, 2 on bad usage |
| `research-verify.workflow.js` | **only under a mock runtime** with fake agents (8 topics, verifier failing, returning nothing, dropping a page, researcher dying), again after the last change to the prompts | control flow correct, prompts identical to section 4; never run by a real workflow tool, see Known gaps |
| The two role prompts | played twice by hand, each time by one agent in one context: a lighthouse with public records, then a village church and its legend | first: 5 sources read, at least 6 disagreements between official sources. Second: 13 sources read, 24 corrections, 19 uncertainties, at least 8 points on which sources disagreed. Both went through save, lint, online check and build |

The second of those runs was a cold test: an agent given only this folder and a one-line
request (two pages about a village, then the site) took the chain to a linted, built and
served result. What it tripped on, or found by probing around its own steps, is fixed
here: the example config's sentences reaching `llms.txt`, a share image announced without
its file, a placeholder address that nothing flagged, the mark a hand-played verifier must
give, a register as the only source of a fact, pages read only through a summary. It had
read this file in full first.

---

## 2. Folder layout and commands

```
content/
├── site.json          the site: name, address, groups, wording of the shared parts
├── pages/<id>.json    one file per page: text, key facts, sources, uncertainties, corrections
└── REVIEW.md          generated: what the human reads (do not edit)
public/ or dist/       generated HTML, sitemap.xml, robots.txt, llms.txt
DECISIONS.md           the decision ledger (see SKILL.md)
```

```bash
S=path/to/sourced-content-pages/scripts

node $S/read_page.mjs https://a.source/page --find "1871,first lit"        # the words on a page
node $S/save_results.mjs  --site content/site.json --from results.json     # after the two roles
node $S/check_content.mjs --site content/site.json --review content/REVIEW.md
node $S/check_content.mjs --site content/site.json --online                # opens every source
node $S/build_pages.mjs   --site content/site.json --out public
python3 -m http.server 8000 --directory public &                           # any static server
node $S/check_site.mjs    --url http://localhost:8000
node $S/check_site.mjs    --url https://your.site --wait 90 --bots         # after deploying
```

Every script has `--help`. Node 22 or later, no npm dependency. Try the whole chain on
the example first: `node $S/build_pages.mjs --site assets/example/site.json --out /tmp/site`.
The example is a fictional town with fictional sources on reserved domains: `--online`
reports all eleven as dead, which is what it should do. Copy `assets/example/site.json`
as the start of your own `content/site.json`, then rewrite its sentences and delete the
fields you have nothing for (`static`, `defaultImage`, `cta`, `llms`): the lint names
every field that still carries a sentence of the example.

When the content pages sit beside an app built by a bundler, write into the folder the
bundler copies as is (`public/` for Vite) and rebuild the app after `build_pages.mjs`.

---

## 3. Content format

### `site.json`

| Field | Meaning |
|---|---|
| `name` | Site name. Required. |
| `url` | Public address, the only place it is written. `--url` or env `SITE_URL` override it. A sub-path is allowed (`https://host/repo`): every link gets the prefix. Not known yet: a reserved domain (`https://name.example`), which the lint flags until it is replaced. |
| `lang`, `locale` | `en` by default. With `fr`, shared wording is French and French spacing is applied before `: ; ! ?`. `locale` feeds `og:locale`. |
| `summary`, `about` | One sentence, then one paragraph: what the site is, what is real and what is generated, who is behind it. They open `llms.txt`. |
| `consulted` | When the sources were read, as shown to readers ("December 2026"). |
| `urlStyle` | `dir` (default): `places/mill/index.html` served at `/places/mill/`, works on every static host. `html`: `places/mill.html` at that address. `clean`: `places/mill.html` served at `/places/mill`, only on hosts that drop the extension. |
| `pagesDir` / `pages` / `content` | Folder of page files, or an inline list, or a list of files. A file holds one page or `{ "pages": [...] }`. |
| `static` | Folder copied into the output first (images). |
| `groups` | `[{ id, title, path?, lead?, description?, seoTitle?, showNature? }]`. Each group with pages gets an index page. `showNature` shows the Legend / History badge on every page of the group. |
| `home` | `{ generate: true, title?, lead?, label? }` writes `index.html`. Leave it out when an app owns the home page. |
| `cta` | Default call to action: `{ heading, text, label, href }`. A page can override any part. No `href`, no block. |
| `defaultImage` | Share image for pages without their own. JPEG or PNG. Announced only when the file is in the output folder. No image at all is fine: links only look bare when shared. |
| `footer`, `contact` | Footer text (say the site is independent if it is). `contact: { label, href }` is where readers report a mistake; shown on the sources page. |
| `sourcesPath`, `sourcesNote`, `icon` | Address of the sources page (default `sources`), an extra paragraph for it (where the app's own data comes from, for instance), and the favicon. |
| `businessNotice` | Sentence added under business pages. A default exists in English and French. |
| `extraUrls` | Other addresses of the site for the sitemap: `[{ path, label?, note?, updated?, sitemap? }]`. With a `label` they also appear in `llms.txt`. |
| `llms` | `{ sections: [{ title, links: [{ label, href, note }] }], pagesTitle?, optionalTitle? }`: sections placed before the pages (the app itself, for instance). |
| `robots` | `{ aiTraining: "allow" | "disallow", disallow: ["/private/"] }`. See section 7. |
| `aiCrawlers` | Replaces the built-in list of crawler names. |
| `indexNowKey` | 8 to 128 characters among `a-z A-Z 0-9 -`. Writes `<key>.txt`. Generate your own (section 7); it is public by design, but a key copied from an example lets anyone notify engines in your name. |
| `author` | `{ type: "Person" | "Organization", name, url? }` for JSON-LD. Only if the human wants a name there. |
| `theme`, `themeDark`, `css` | Overrides of the stylesheet variables (`accent`, `bg`, `ink`, `muted`, `line`, `card`, `on-accent`), and an extra CSS file appended. |
| `labels` | Overrides of any shared string (see `LABELS` in `scripts/lib.mjs`), which is also how a third language is added. |
| `lint` | `{ bannedWords, legendMarkers, maxTitle, maxDescription, minWords, maxWords, minWordsBusiness, maxWordsBusiness }`. |

### A page

```json
{
  "id": "lighthouse",
  "group": "places",
  "order": 1,
  "title": "The lighthouse",
  "seoTitle": "The lighthouse of Port-Example: history and visit",
  "description": "One or two sentences, 155 characters at most, that say what the page answers.",
  "lead": "Two sentences that stand alone.",
  "nature": "fact",
  "kind": "place",
  "sections": [{ "heading": "A light for the harbour", "paragraphs": ["Plain text. [A link](page:other-id)."] }],
  "keyFacts": [{ "label": "First lit", "value": "1871" }],
  "image": { "src": "/img/lighthouse.jpg", "alt": "What is shown.", "caption": "What it is: a generated view is not a photograph.", "width": 1200, "height": 675 },
  "cta": { "href": "/?at=120,-45,1.57" },
  "sources": [{ "title": "Regional heritage register: lighthouse", "url": "https://..." }],
  "uncertainties": ["Year of automation: 1974 or 1977 depending on the source. The text says \"in the 1970s\"."],
  "corrections": ["Height removed: found in no page read."],
  "sensitive": "One sentence, only when the owner must judge whether to publish.",
  "verification": "verified",
  "updated": "2026-12-30"
}
```

| Field | Notes |
|---|---|
| `id` | Lowercase letters, digits, hyphens. Also the file name. |
| `group`, `order` | The group it belongs to (none: a loose page, listed first), and its position inside it. |
| `path` | Address without slash or extension. Default: `<group path>/<id>`, or `<id>`. |
| `title` / `seoTitle` | The heading on the page, and the `<title>` shown in results (60 characters at most: names the subject and the place). |
| `nature` | `fact` or `legend`. A legend gets a badge and must be told as one. |
| `kind` | `article` (default), `place`, or `business` (adds the notice, stricter lint). |
| `schemaType`, `about` | JSON-LD is an `Article` by default. `schemaType` replaces it (`TouristAttraction`, `Place`...). `about: { type, name }` says what an article is about. |
| inline links | The only markup in text: `[label](page:<id>)`, `[label](/path)`, `[label](https://...)`. |
| `uncertainties` | Required, even empty. What could not be confirmed, every disagreement, every page that would not open. Not published: it is for the human. |
| `corrections` | The verifier's log, one line per change with its reason. Not published. |
| `verification` | `verified` (second pass ran), `human` (written or corrected by a person; `save_results.mjs` will never overwrite it), anything else is unverified. |
| `updated` | `YYYY-MM-DD`. Becomes `lastmod` and `dateModified`. Change it when the text changes. |
| `draft` | `true` keeps the page out of everything. |

**Publication guard.** `build_pages.mjs` refuses a page that is not `verified` or `human`,
or that has no source. `--preview` builds it anyway, with `noindex`, a red banner, and out
of the sitemap and `llms.txt`.

---

## 4. The two roles

Two passes by two agents that do not share a context. The researcher reads and writes;
the verifier, who has seen none of the researcher's searches, re-checks every fact and
removes what does not hold. Both return the page format above as JSON, without writing files.

**With a workflow tool (Claude Code).** `scripts/research-verify.workflow.js`, with `args`:

```json
{
  "context": "A site about the harbour town of X for visitors and curious readers.",
  "language": "English",
  "mustMention": "X",
  "preferredSources": ["the national heritage register", "the town's own site", "the regional press"],
  "rules": ["Give distances in kilometres."],
  "topics": [
    { "id": "lighthouse", "name": "The lighthouse of X", "kind": "place", "group": "places", "batch": "harbour",
      "brief": "When it was lit, who kept it, what is visible today. Check the year of automation." },
    { "id": "drowned-bell", "name": "The legend of the drowned bell", "nature": "legend", "group": "stories",
      "brief": "Tell the tale and its variants. Check whether any wreck is recorded." }
  ]
}
```

Topics sharing a `batch` go to the same pair of agents: related topics share their
sources. It returns `{ pages, missing }`; save the output file and give it to
`save_results.mjs`, which accepts it as is (the tool wraps the return value in
`{ "result": ... }`, which is handled). A page whose verifier failed comes back
`unverified` and is refused by the build.

**Without one.** Play the roles in sequence. The `args` above are also the hand-played
form: they fill the braces of the two prompts below. Keep the researcher's answer in a
file: it is the verifier's input and the only record of what the draft said. The verifier should
be a fresh agent or a fresh session; if you are a single agent with one context, say so in
`DECISIONS.md` and at least re-open every source instead of trusting your notes. Save the
verifier's answer as `{ "verification": "verified", "pages": [...] }`, then
`save_results.mjs`. The mark is yours to give: the script cannot know that the second
pass ran, and saves a page without it as `unverified`.

**Reading a page.** Many fetch tools answer a question about a page instead of showing
it: one more writer between you and the source. `read_page.mjs <address> --find
"word,phrase"` prints the passages that hold those words and names the ones that are
absent, which is also the quick way for a verifier to see whether a source says what it
is cited for. It is refused where any script is (see section 6): those pages are for the
human.

The brief of each topic carries as much as the shared rules: name what to cover and, above
all, what to double-check ("check each point of his career", "the official record and the
encyclopedia tell what happened next differently: give both and say which is better
sourced"). The doubts the original briefs named (the dedication of a church, whether a
museum was still open, two accounts of one event) all came back resolved or listed.

### Role 1: researcher

```
You research and write content pages for a website. You write NO file: you return structured data.

Context: {what the site is and who reads it}
Language of the pages: {language}.

How to research
- Search the web, then OPEN AND READ the pages. A search-result summary is not a source. A page you could not open (refused, paywalled) is not a source either: say so in "uncertainties". Look first at: {preferred sources}.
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

Rules specific to this site
- {extra rules}

For each page
- "id": exactly the id given. "title": the short title of the page.
- "seoTitle": 60 characters at most, names the subject and contains "{place}". "description": 155 characters at most. "lead": two sentences.
- "sections": 2 to 4, each with a "heading" and 1 to 3 "paragraphs". End with a short practical section (where it is, what can be seen today) only if that is confirmed.
- "keyFacts": 3 to 6 short confirmed facts (label, value).
- "sources": only pages you opened and read yourself (title, url). Never an address taken from a search result that you did not open, or that failed to load.
- "uncertainties": everything you could not confirm, every disagreement between sources, every page you could not open. On a researched page an empty list is suspicious.

Topics (one page each)
- id "{id}": {name}. {250 to 450} words in total. {brief: what to cover, what to double-check}
```

Lengths used: 300 to 500 words for an article or a story, 250 to 450 for a place, 400 to
600 for an overview page, 120 to 220 for a business.

### Role 2: verifier

```
You are an exacting fact-checker and copy editor. You did not write these pages and you owe them nothing. Here are content pages for a website, as JSON:

{the researcher's pages}

Context: {same context}
Language of the pages: {language}.

Your work
1. Facts. For EVERY statement presented as a fact (date, proper name, title or function, author, legal protection, number, distance, place, whether something is open or closed), check it yourself on the web by opening and reading pages, with sources independent of those cited whenever possible. Treat an unconfirmed statement as false: what two independent sources do not confirm is REMOVED, not hedged at length. A mirror of another source does not count as a second source, and neither does a page whose reference for that fact is the first source: look at its footnotes. The one exception is what only one record can state (a legal protection, an entry in a register): it may stay if you read the record yourself and the sentence names it; list it in "uncertainties". Where sources disagree, coarsen the statement or present both versions.
2. Legends. For every page whose "nature" is "legend", check that each element of the tale (characters, names, events, ending) appears in at least one source you read. Remove invented or embellished details. Make sure the lead and the first section say plainly that it is a legend, and that the variants given are real ones.
3. Businesses. Remove prices, opening hours, ratings, anything about quality, and any statement that the business is open.
4. Tone. Remove sensational wording about crime, accidents or real families, and promotional superlatives. Set "sensitive" (one sentence) when the site owner must judge whether to publish the page.
5. Form. No sentence copied or closely paraphrased from a source: reword it. No long dash. "seoTitle" 60 characters at most, "description" 155 at most.
6. Sources. Open every address listed in "sources" yourself. Remove one that does not load, or that does not say what the page uses it for.

Rules specific to this site
- {extra rules}

Return the CORRECTED pages: same format, same "id"s, and leave untouched what is right. Complete "sources" with the pages you opened and read, never with an address only seen in a search result. Update "uncertainties": remove what you resolved, add what you found. In each page's "corrections", list every change you made and why, one line each, or an empty list if nothing had to change.
```

These are the English, parameterised form of two French prompts that ran for real. Point 6,
and the insistence in both prompts that a source is a page the agent itself opened, were
added afterwards because of the dead address described in section 6. The clause on
footnotes and the exception for a single record were added after the cold run of
section 1 and have only been through the mock.

---

## 5. Editorial rules and why

| Rule | Why, from what happened |
|---|---|
| **Two agents, two passes** | The researchers wrote fluent, plausible pages. The verifiers then changed them 243 times. A single agent asked to "be careful" has no reason to doubt its own sentences. |
| **Two independent sources or the fact is removed** | Most removals were small confident details: where a kiosk stood in a garden, what it was made of, an opening month. Each had one source or none. Removing is cheaper than hedging, and a hedged page reads worse. |
| **A mirror is not a second source, nor is a footnote** | One "second source" was a site that republishes the official heritage record word for word. The verifier caught it and removed the fact. In the cold run an encyclopedia and a bell register agreed on the bells of a church: the encyclopedia's reference for them was the register. |
| **What only one record states names that record, or is left out** | The reference verifiers, unasked, kept a few one-source statements by naming the source in the sentence (the official heritage record for the year a statue was put back, an encyclopedia for the details of one story) and listed each for the human. The rule now says when: a legal protection or an entry in a register, read at the record itself. Naming who says it is not a hedge. |
| **Open the page; a search summary is not a source** | Between the two runs, answering a quick question outside the method, the agent told the human a local legend from search-result summaries, then had to add that it had opened none of the pages and that the versions contradicted each other. Minutes later the second run's prompt said: read the pages, not only the summaries. |
| **When sources disagree, coarsen or show both** | Three dates for one discovery, two for one opening, an official record and an encyclopedia telling different sequels to the same event. The pages say "in the early 1830s", or give both accounts and which is better sourced. On a well-known lighthouse used to test the prompts, at least six points differed between official sources (years, height, distance, who built it). |
| **Legends told as legends** | For a legend, every name and every event must still be in a source that was read. In one tale the characters' first names existed only on popular sites, not in the tourist board's version: the page gives them as "in several versions" and says where they are absent. The authority of a source does not settle legend or fact either: in the prompt test, a national archive told as fact what the operator of the monument called a legend. |
| **Never say a business is open** | The verifiers could not confirm that any of four restaurants and hotels was trading, and one address had two versions. A museum that the game's own labels still presented as a museum to visit had closed three years earlier. Business pages say what and where, and carry a notice. |
| **Restraint with crime and real families** | One page was about a bandit of a century ago, known only through testimonies collected much later. Descendants may still live there. The text stayed sober and said how thin the record was, but it went live first and was flagged to the human in the same message. That order is the mistake `sensitive` exists to prevent: flag, ask, then publish. |
| **No copied sentences** | Rights first: the text of a source belongs to its author. Two sentences were reworded for being too close to a source (a press release, an official page). `--online` now looks for it mechanically. |
| **No superlatives, no long dash** | Both are the signature of generated tourist copy; readers discount the whole page when they see them. Plain sentences also survive correction by a non-writer. |
| **Write less when sources are thin** | The brief for the thinnest topic said "shorter rather than embroider". Padding is where invented details come from. |
| **Uncertainties are a deliverable** | 178 of them were kept for the human, who knows the place: whether a business exists, which version of a tale is told locally. No agent can settle those, and without the list the doubts are invisible. In the reference project they stayed inside the JSON and only a handful were reported in a message, which is why `REVIEW.md` exists. |
| **Caption generated images as generated** | The pictures were views of the 3D reconstruction. Each caption said so: "not a photograph". Never reuse a photo from a source. |
| **Say who you are not** | The footer said the site is independent of the town and of the businesses named. |
| **One source of truth, then sweep** | After verification, four descriptions shown inside the game contradicted the verified pages (the closed museum was still "a museum"). Search the rest of the project for every fact the verifier changed. |

---

## 6. What the checks catch

### The verifier (second agent)

A keyword count over the 243 correction lines of the two original runs. It is approximate
and the categories overlap: about 95 reword or coarsen a statement, about 50 remove one,
about 40 cite a missing second source, about 20 mention opening, closing, hours or
prices, about 20 fix a title or description that was too long, about 15 record a
disagreement between sources, 2 move a sentence away from its source. One removed a
sentence that was addressed to the writer instead of the reader: an instruction had leaked
into the page.

### `check_content.mjs` (offline)

| Level | Check |
|---|---|
| error | missing `title`, `seoTitle`, `description` or `lead`; `seoTitle` over 60 characters; `description` over 155 |
| error | no source; a source address that is not a web address |
| error | `uncertainties` absent; page not `verified` or `human` |
| error | long dash (—, or – used as a dash) anywhere in the page |
| error | unknown `nature` or `kind`; duplicate `id` or `path`; undeclared group |
| error | `page:<id>` link to no page; internal `/path` that is no page, group, `extraUrls` entry or file; image without `alt` or whose file is missing; `defaultImage` whose file is missing |
| warning | short title or description; identical titles or descriptions |
| warning | a fact page whose sources are all on one host |
| warning | empty `uncertainties`; `verified` without a `corrections` log; no `updated` date |
| warning | promotional words; a legend whose opening never says it is one; prices, hours, ratings or "open" on a business page |
| warning | fewer than 80 or more than 900 words (40 to 220 for a business); unknown field name |
| warning | `url` on a reserved domain (a placeholder); a sentence still identical to the shipped example; `static` folder missing |

The 60 and 155 character limits are where results are usually cut on screen. They are
conventions, not rules of any engine.

On the 23 real pages: no error and one warning, a false positive (a promotional word that
was part of a book title).

### `check_content.mjs --online`

Opens every source with a generic user agent, four at a time.

On the 128 real addresses: 116 read, 7 opened but not text (PDF), 3 refused the script
(403), 1 timed out, **1 pointed at a host that does not exist**. The transcripts of the
original run tell how it got there: the researcher tried to open that page, got a DNS
error, and rightly left it out. The verifier then met the same address in its own search
results and added it to the sources without opening it. Nobody lied, and reading the page
shows nothing. A script that opens every address is the only thing that finds this; the
verifier's prompt now says to open each source and to add only pages it read.

Copied text: with runs of 10 words, 6 reports on the 23 pages. Two were names (an
institution, a definition of the place), four were phrases close enough to a source to be
worth rewording. With runs of 8 there were 22 reports, mostly proper names.

On the cold run's 13 addresses: 13 read, and one report with runs of 10, a real one
(twelve words in a row shared with an encyclopedia article), reworded.

A 403, a timeout or a closed connection is not a dead link: some sites refuse scripts and
open in a browser. Open those by hand.

### `check_site.mjs`

Fetches `robots.txt`, `sitemap.xml`, `llms.txt`, then each address of the sitemap:
answers 200 without redirect, has a title, a description, a canonical equal to the
sitemap address, no `noindex`, valid JSON-LD, share tags, an `h1`, and at least 60 words
of text once scripts are removed. Then each share image.

Run against the live site of the reference project, built by its own older generator:
two share images answered 404 (the two collection pages pointed at files that were never
made), one hand-written page had no canonical, the home page had no JSON-LD. Nobody had seen it: the
pages looked right in a browser.

Right after a deployment a new address can answer 404 for a minute while the old ones
answer 200. It happened: 404 forty-five seconds after the upload, 200 thirty seconds
later. Use `--wait 90`.

`--bots` repeats two requests with the user agents of six AI crawlers. On the reference
project's host all six got the same answer as a browser.

When the sitemap's addresses are on another host than `--url`, the same paths are fetched
on `--url`. On a local server that is the normal case. On a public host it is reported:
the build was made for another address, most often a placeholder nobody replaced.

---

## 7. Search and AI engines

### What the generator writes, and what is known about it

| Item | Why it is there | How sure |
|---|---|---|
| Text in the HTML, no script | A game or single-page app gives a crawler a title and a paragraph. Crawlers of answer engines were assumed not to run JavaScript. | The need for crawlable text is certain. The claim about AI crawlers and JavaScript was assumed, not checked. |
| `<title>`, meta description | What a result shows. | Standard. |
| Canonical address | One address per page; must be the one the host really serves. | Standard. `check_site.mjs` verifies it. |
| Open Graph tags, share image | The preview when the link is sent in a message. | Standard for sharing, no effect on ranking claimed. |
| JSON-LD (`Article` or a given type, `BreadcrumbList`) | Says what the page is. | Google states that no special markup is needed for its AI features (read 2026-12-30). Added because it is cheap; no effect measured. |
| `sitemap.xml` | Lists the addresses. | Google uses `lastmod` only if it is consistently accurate and ignores `priority` and `changefreq` (read 2026-12-30). So `lastmod` comes from each page's `updated`, never from the build date. One file holds 50,000 addresses or 50 MB at most. |
| `robots.txt` naming AI crawlers | Makes the intent explicit. `Allow: /` for `*` already allows them. | Naming them changes nothing technically. It documents a decision. |
| `llms.txt` | A plain summary of the site with one line per page. | **Unproven.** Google states its Search does not use `llms.txt` (read 2026-12-30). llmstxt.org names no engine that reads it. Kept because it costs nothing and is regenerated. Do not present it to the human as a ranking lever. |
| Sources page | Every source, page by page, with the method and where to report a mistake. | For readers. Asked for by the human: "put the sources on everything we created". |
| IndexNow key file | Lets the owner notify participating engines of new addresses without an account. | The protocol is real; the notification was never sent in the reference project. |
| Links from the home page | A page nothing links to is found late or never. The reference game's start screen got a short "read" row of links. | Standard. `--links-fragment` writes the list. |

### Crawler names

Read from each operator's own page on 2026-12-30, through a tool that summarises pages;
re-read them before relying on a detail.

| Token | Operator | For | Notes |
|---|---|---|---|
| `OAI-SearchBot` | OpenAI | search index of ChatGPT | honours robots.txt; opting out removes the site from ChatGPT search answers |
| `ChatGPT-User` | OpenAI | fetch started by a user's question | "robots.txt rules may not apply" |
| `GPTBot` | OpenAI | **training** | honours robots.txt |
| `Claude-SearchBot` | Anthropic | search index | honours robots.txt |
| `Claude-User` | Anthropic | fetch started by a user's question | honours robots.txt |
| `ClaudeBot` | Anthropic | **training** | honours robots.txt |
| `PerplexityBot` | Perplexity | search index, not training | managed through robots.txt |
| `Perplexity-User` | Perplexity | fetch started by a user's question | "generally ignores robots.txt" |
| `MistralAI-Index` | Mistral | search index, not training | |
| `MistralAI-User` | Mistral | fetch started by a user's question | |
| `MistralAI-Training` | Mistral | **training** | can be disallowed |
| `Google-Extended` | Google | control token, **not a crawler**, classed here with **training** | no user agent of its own. What exactly it governs is on another Google page that was not re-read. For Google's AI features in Search, its own page asks only for a page that is indexed and eligible for a snippet |
| `Applebot-Extended` | Apple | control token, **not a crawler**: use for **training** | disallowing it does not remove pages from Apple's search features |
| `CCBot` | Common Crawl | open crawl repository, classed here with **training** | its data is widely reused |
| `Bingbot` | Microsoft | Bing index | not re-read; listed because other engines were said to rely on Bing's index |

`"robots": { "aiTraining": "disallow" }` writes `Disallow: /` for the tokens marked
training and keeps the others allowed. The reference project allowed everything. This is
a decision for the ledger, not a default to take silently.

### `llms.txt` format

From llmstxt.org, version 2.1 of the proposal as read on 2026-12-30: a file at
`/llms.txt`; an H1 with the site name (the only required part); a blockquote summary; an
optional `Base URL:` line; free text without H1 or H2; then H2 sections, each a list of
`- [name](url): note`. An earlier version gave a section named "Optional" a special
meaning (links that can be skipped); the page read on that date no longer describes it.
The generator still names its last section "Optional" (`llms.optionalTitle` changes it).

### IndexNow

From indexnow.org on 2026-12-30. The key is 8 to 128 characters among `a-z A-Z 0-9 -`.
The file `<key>.txt` at the root of the site contains the key. Engines listed as
participating: Bing, Yandex, Seznam, Naver, Yep, the Internet Archive, Amazonbot. Google
is not among them. One notification is shared between them.

```bash
node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))"   # a key

curl -s -o /dev/null -w '%{http_code}\n' -X POST 'https://api.indexnow.org/indexnow' \
  -H 'Content-Type: application/json; charset=utf-8' \
  -d '{"host":"example.org","key":"<key>","urlList":["https://example.org/","https://example.org/places/mill/"]}'
```

200: received. 202: received, key not yet checked. 403: key file not found or wrong.
422: an address is not on that host. 429: too many. Up to 10,000 addresses per request.
If the site is under a sub-path the key file is not at the root: add
`"keyLocation": "https://host/repo/<key>.txt"`, and it only covers addresses under it.

This request was **never sent**: not in the reference project (the human was asked and did
not answer), not while writing this. The address is the "global endpoint" named in the
protocol's FAQ (indexnow.org/faq, read 2026-12-30); its documentation page only writes
`<searchengine>`. Sending it is a gated action: it tells third parties about the site.

### Address style and the host

`dir` works everywhere. `clean` needs a host that serves `mill.html` at `/mill`: the
reference project's host did, and answered `/mill.html` with a 307 to `/mill`. On a plain static
server a `clean` build gives 404 on every page, and 301 on group pages: `check_site.mjs`
shows it. Whatever the style, the address in the canonical and in the sitemap must be the
one that answers 200 without a redirect.

### What to expect

Said to the human before any page was written, and still unmeasured:

- Reachable: queries where the site is the only one of its kind ("virtual visit of X",
  "X in 3D"). Hard: the head queries ("visit X"), held for years by the tourist office,
  the regional site, review platforms and travel blogs. Second page at best.
- What weighs most is not in this skill: links from other sites, and an address of the
  site's own. A subdomain of a hosting company inspires little trust.
- Answer engines were said to lean on the classic indexes, so being indexed by Google and
  Bing does most of the work. A sourced, dated, plain-text page is what they were said to
  quote most readily. Neither statement was verified.
- Weeks to months. No ranking, indexing or citation was observed: the pages went live the
  day this was written.

---

## 8. What stays for the human

| Thing | Why the agent cannot |
|---|---|
| Google Search Console, Bing Webmaster Tools: verify the site, submit `sitemap.xml` | Needs their accounts. Without it discovery is slow. Offer to guide step by step. |
| Links from other sites: tourist office, local press, communities | A person asks a person. It is the criterion that weighs most. |
| A domain name | Costs money. The address is written once in `site.json`: change it, rebuild, redeploy. |
| Sending the IndexNow notification | Outward-facing. Ask. |
| The bot settings of the host or CDN | Some block AI crawlers through a switch that can be on by default. `check_site.mjs --bots` only detects blocking by user agent. |
| Reading `REVIEW.md` | They know the place: whether a business exists, which version of a tale is told, whether a family should be spared a page. |
| Opening the sources that refuse scripts | A 403 is the site's answer to a robot. A person opens it in a browser in ten seconds; the agent lists the address under `uncertainties` and does not work around the refusal. |
| The licence of the texts | In the reference project the code is MIT and the texts are all rights reserved. The agent chose that beyond what had been agreed and said so; it belongs in the ledger. |
| A contact for corrections | The sources page says where to report a mistake. Which address or tracker is the human's choice. |

---

## 9. Differences from the reference project

The reference generator (`web/scripts/pages.mjs` in the public repo, MIT) was written in
an hour for one village. The one here is a rewrite, not a copy:

- field names in English; one file per page; pages, groups and wording come from the
  config instead of the code;
- the publication guard and `verification` did not exist: an unverified batch was only
  marked by a line in its corrections;
- the share image is only announced when its file is in the output folder (the older one
  announced an image for every page, hence the two 404 found in section 6);
- `lastmod` is each page's own date instead of the build date;
- addresses default to `dir` instead of `clean`;
- source links are plain links (the older one added `rel="nofollow"`);
- `robots.txt` can separate training crawlers from the others, and names Mistral's three;
- corrections are kept per page and reach the human through `REVIEW.md` (the older run
  printed them once in a terminal and lost them).

---

## 10. Known gaps

- **The workflow script was never run by a real workflow tool.** It was run under a mock
  runtime with fake agents, which proves its control flow and nothing about the quality of
  what real agents return. Its two ancestors, hard-coded and in French, ran once each.
- **The English prompts ran twice**, both times played by hand by a single agent in one
  context (a lighthouse; a church and its legend), the first time reading pages through a
  summarising tool. Neither is the two-agent method. The clause on footnotes and the
  exception for a single record are newer than both runs.
- **The cold test was one agent, once.** It read this file in full before working. No
  trigger evaluation, no comparison with and without the skill.
- **Nothing about ranking is measured.** No search console was registered, IndexNow was
  never sent, no citation by an answer engine was observed.
- **`llms.txt` is unproven**, and Google says its Search does not use it.
- **"Independent" cannot be checked by a script.** The linter counts hosts. Two hosts can
  copy one press release.
- **`read_page.mjs` is refused where `--online` is**: same generic user agent, no
  JavaScript. It shortens reading; it opens nothing that refuses scripts.
- **The placeholder check knows reserved domains only** (`.example`, `.test`, `.invalid`,
  `localhost`, `example.com`, `.org`, `.net`). A wrong real address passes the lint;
  `check_site.mjs` on the live address is what shows it.
- **Copied-text detection is literal.** It finds shared runs of words, not paraphrase. It
  reports proper names. It cannot read PDFs, pages that refuse scripts, or pages drawn by
  JavaScript: on the real set that was 11 addresses of 128.
- **Word lists exist for English and French only**, and are short. They hit titles of
  works. Other languages get the English lists, which is useless: fill `lint` in the config.
- **One language per site.** No `hreflang`, no translated pairs.
- **`--bots` imitates user agents.** A host that checks network addresses refuses the
  imitation whatever its policy for the real crawler, and one that allows the user agent
  may still block by other means.
- **JSON-LD is checked for syntax only**, not against any engine's requirements.
- **`urlStyle: "clean"`** was only seen working on the reference project's host, with its
  own generator. **Sub-path sites** were built and their links inspected, not served.
- **A verifier in the same context as the researcher is weaker.** The method assumes two
  agents. With one, expect fewer corrections and trust them less.
- **Cost figures** come from two runs with one model. About 45,000 tokens per page for
  places, 85,000 for stories, are orders of magnitude.
- **Windows**: the scripts use Node's own file and path functions and should work. Never run there.
- **The crawler table** was read through a summarising tool on one day. Tokens appear and
  disappear; the operators' pages are the reference.

---

## 11. Field notes

Standing instruction: when you learn something while using this skill (a source type that
turned out unreliable, a lint that fired wrongly, an engine that changed its crawler, a
host that behaves differently), append it here with the date, in one or two lines. A note
written down is paid for once.

- 2026-12-30. A site that refuses a script (403), or closes the connection, can open fine
  in a browser or through an agent's own fetch tool. One official lighthouse site did.
  "Failed" in `--online` means "open it by hand", not "dead".
- 2026-12-30. Regional genealogy wikis and a booking site were the three 403 of the real
  set. Official registers, national archives and encyclopedias opened.
- 2026-12-30. Headless Chrome on macOS does not go below about 500 px of window width: a
  capture asked at 390 or 420 is 500 wide and cropped, and looks like a layout bug.
- 2026-12-30. A page can state a date and contradict it two lines later (a regional record
  did). Reading one more source is how it shows.
- 2026-12-30. A national heritage list answered 403 to a script and to an agent's fetch
  tool alike. Two unrelated sites reported the same entry, so the grade stayed; the
  entry's address went to the review sheet for the human to open.
- 2026-12-30. Look at the footnote before counting two sources: an encyclopedia and a
  specialist register agreed, and the first cited the second. A county history of the
  1870s quoted on a genealogy site gave another figure: old descriptions describe an old state.
- 2026-12-30. One encyclopedia gave two ages for the same carving in two of its articles.
  Five sites, four ages: the page says "most often dated to" and the range is on the
  review sheet.
- 2026-12-30. The first printed text of a legend (1873, a scanned book) had no "years
  later" and another spelling of the hero's name: both came with later tellings. Read
  the oldest version you can open before telling the tale, and put the rest under versions.
