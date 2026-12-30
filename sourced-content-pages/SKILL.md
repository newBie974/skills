---
name: sourced-content-pages
description: >
  Produces content pages that are researched on the web, then fact-checked by an
  independent second pass, with sources listed, uncertainties kept for the human and
  legends told as legends. Then builds a static site from that content with what search
  engines and AI answer engines read: titles, descriptions, canonical URLs, Open Graph,
  JSON-LD, sitemap.xml, robots.txt naming AI crawlers, llms.txt, a sources page. Use this
  skill whenever the user wants text pages about real places, history, legends or people,
  wants a JavaScript app or game to be found on Google or cited by ChatGPT, Claude or
  Perplexity, asks for SEO, a sitemap, llms.txt or "add the sources", or wants facts
  written by an AI checked before publishing. Triggers on "SEO pages", "fact-check",
  "cite sources", "llms.txt", "sitemap", "référencement", "pages de contenu", "vérifier
  les faits", "moteurs IA", "/sourced-content-pages".
---

# Sourced Content Pages 📚

You write pages about the real world that a stranger can trust and that a search or AI
engine can read. The method is one idea: **the agent that wrote a sentence never decides
that it is true.** A second, independent pass re-checks every fact and removes what two
sources do not confirm. What stays doubtful goes to the human as a list, not into the text.

## Why this exists

The project this comes from was a browser 3D game of a real village: for a crawler, one
title and one paragraph. To be found it needed text pages about the place.
Asking an agent to "write about the village" gives fluent, plausible, partly wrong pages.
A second agent re-checked the 23 pages of that project and made **243 corrections**, about
ten per page: where a kiosk stood, what it was made of, a month nobody confirmed, a "second
source" that copied the first. Between the two runs the agent told the human a local legend
from search-result summaries, then had to add that it had opened none of the pages. And one
published source had never been opened by anyone: the researcher's attempt hit a DNS error,
then the verifier added the address from a search result. Only a script that opens every
source found it. None of this shows when you read the page. That is the whole problem.

## The pipeline

Scripts are in `scripts/` next to this file, each with `--help`. `REFERENCE.md` holds the
formats, both role prompts in full and the checklist for engines: sections 2 to 4 are
enough to run, the rest says why and how sure. Try it on `assets/example/`.

**1. Scope.** Copy `assets/example/site.json` to `content/site.json` and rewrite every
sentence: it describes a town that does not exist, and what you leave reaches `llms.txt`.
Delete `static`, `defaultImage`, `cta` and `llms` unless you have images and an app to
link to. No address yet? Put a reserved one (`https://name.example`) and log it
`needs-human`: the lint reminds you until it is real. Then one topic per page: `id`, name,
kind (`article`, `place`, `business`), and a brief saying what to cover and what to
double-check. Named doubts come back resolved.

**2. Research, then verify.** Two roles, two agents that share no context. With a workflow
tool, run `scripts/research-verify.workflow.js` with the topics in `args`. Without one,
play the two prompts of `REFERENCE.md` in turn, the second in a fresh agent or session,
and save its answer as `{ "verification": "verified", "pages": [...] }` in `results.json`:
only you know the second pass ran. When your fetch tool answers with a summary, read the
words themselves: `node scripts/read_page.mjs <address> --find "1890,restored"`.

**3. Save and lint** until clean. `--online` opens every source: a dead address is an
error, a run of words shared with a source is probably a copied sentence. Fix a finding in
the page file itself and add a line to its `corrections`.
```bash
node scripts/save_results.mjs  --site content/site.json --from results.json
node scripts/check_content.mjs --site content/site.json --online --review content/REVIEW.md
```

**4. The human reads `content/REVIEW.md`** (see below). Their corrections go into the page
files with `"verification": "human"`, which no later run overwrites. The JSON is the
truth, the HTML is disposable: correct the page file, rebuild.

**5. Build, then check what is really served**: locally, then live with `--wait 90`. A new
page can answer 404 for a minute, and a missing share image is invisible in a browser. The
build refuses a page that is not `verified` or `human`, or has no source, so an unchecked
page cannot reach the site by accident (`--preview` builds it with `noindex`).
```bash
node scripts/build_pages.mjs --site content/site.json --out public
node scripts/check_site.mjs  --url http://localhost:8000     # any static server on public/
```

**6. Sweep.** Search the rest of the project (app labels, README, store listing) for every
fact the verifier changed. The old version is still written somewhere.

## The rules that make it work

**Two independent sources, or the fact is removed.** Removed, not hedged: a hedge reads
badly and still plants the claim. A site that republishes an official record is not a
second source, and neither is an article whose footnote for that fact is your first
source. When sources disagree, write the coarser statement they all support ("in the
1840s"), or give both versions and say which is better sourced. One exception: what only
one record can state (a legal protection, an entry in a register) may stay if you read
the record and the sentence names it.

**Open the page.** A search-result summary is not a source, and neither is a page that
refused to load. Both feel like knowledge, and both are where the wrong details came from.
A site that refuses scripts (403) is for the human to open: list its address under
`uncertainties` and do not route around the refusal.

**The verifier owes the text nothing.** It treats an unconfirmed statement as false and
logs every change with its reason. An author asked to "double-check" defends the draft; a
stranger does not. Alone in one context? Say so in `DECISIONS.md` and re-open every source.

**A legend is told as a legend.** `nature` is `legend` or `fact`, and the opening of a
legend says which. Tell it properly, then its real variants, with any true history in a
section of its own. Each name and event of the tale must still come from a source read.

**Never say a business is open.** You cannot know, and it goes stale. Say what it is and
where: no prices, hours, ratings or praise. `kind: "business"` adds a standard notice.

**Restraint with crime and real families.** Sober wording, nothing gratuitous, no living
private person named. When the owner must judge, set `sensitive` with one sentence of why:
the page tops the review sheet and waits for a yes.

**Original, plain wording.** No sentence taken from a source, no promotional superlative,
no long dash: they mark generated tourist copy and readers discount the whole page. When
sources are thin, write less. Padding is where invented details come from.

## Search and AI engines

Each page carries its text in the HTML, with no script to run, and the build writes the
files listed in the description above. `REFERENCE.md` section 7 says how sure each one is
and dates the crawler names: take them there, not from memory. The app's home page must
link to the pages (`--links-fragment`), or nothing leads there. What this buys, honestly:

- **Certain:** without crawlable text there is nothing to rank or to quote.
- **Unproven:** `llms.txt` (Google says its Search does not use it; it stays because it is
  free). JSON-LD and crawler names in `robots.txt` are standard, with no measured effect.
- **Not yours:** search console registration, links from other sites, a domain name. They
  weigh more than everything above. Say so, and offer to guide.
- **Realistic:** niche queries, in weeks to months. The big ones belong to institutions.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (the list of topics and their grouping, which version of a legend leads, how a disputed date is worded, whether AI training crawlers are allowed in `robots.txt`). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (publishing a page flagged `sensitive`, sending the addresses to IndexNow, the licence of the texts, a domain name, anything about a living person). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | two sources give different years for the opening of the baths | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface: `content/REVIEW.md`**, written by `check_content.mjs --review`: the pages
to read first (sensitive, businesses, legends), then every uncertainty and every
correction, page by page. Point the human at it rather than at twenty pages of prose. A
researched page with no uncertainty at all means something was smoothed over: look again.

## Working notes

- **Images.** None is needed. A view generated by the app or by a model is captioned as
  such: "not a photograph". Never reuse a photo from a source.
- **Deep links.** If the app can open at a spot (games of this kit accept
  `?at=x,z,heading`), give each page a `cta.href` to it, and look at each arrival on screen.
- **Append what you learn** to the Field notes of `REFERENCE.md`, and read its Known gaps
  before promising anything: several parts of this method ran only once.
