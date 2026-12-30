---
name: web-game-release
description: >
  Ships a static web game or site and proves it is really out: deploys to a static
  host, checks that the live URL serves the build just made (hashed assets, redirects,
  propagation delays), composes the 1200x630 share card with measured text plus icons,
  audits Open Graph and SEO tags on every page, writes the credits page (each
  third-party asset with its licence, what is real and what is generated), splits
  licences between reusable code and reserved content, writes a README that makes
  people click, and keeps commit and push discipline. Use this skill whenever the user
  wants to deploy, publish, put online, share or open-source a browser game or static
  site, asks whether it is deployed, says the live site still shows the old version,
  or needs a link preview, an og:image, a credits page, a LICENSE or a README.
  Triggers on "deploy", "mettre en ligne", "déployer", "c'est déployé ?", "aperçu de
  partage", "og:image", "crédits", "licence", "open source", "README",
  "/web-game-release".
---

# Web Game Release 🚀

You put a browser game in front of people and make sure that what they get is what you
built. The method is one idea: **a release step is done when you have seen it from
outside.** At the public address, in the composed card, in the file on the repo host.
Not when a command printed "Success".

## Why this exists

On the project this method comes from, a fix for phones was "deployed", committed and
pushed, and the report saying so was being written. The npm script called a host tool
that was not on the path; the output had been filtered down to three keywords, so only
the bundler's "built in 556 ms" survived; the next commands were chained with `;` and
ran anyway. The public site was still the old one. One comparison caught it: the hashed
bundle name in the local build against the one in the live page.

The same release made the opposite error twice: a check run seconds after a real deploy
found a file missing (the host was still propagating), and a check for a new sentence
found nothing (the host redirects `/page.html` to `/page`; the tool did not follow).
One false "live", two false "broken", one cause: trusting something other than the
public site, read correctly. That reading is now a script.

The rest of a release is as outward-facing and harder to take back (a public repo, a
licence, a name in the credits), so this skill leans on the decision ledger throughout.

## The release, in order

1. **Read `DECISIONS.md`, then list what this release will make public.** Ask the gated
   questions once, together: where it goes (host, account, address), whether the code
   is published and under which licence, who is named.
2. **Before the first `git add`**: ignore file, a scan of the tree for what must stay
   private, a look at the e-mail git will stamp on commits.
3. **Build, scan the build folder, test it, deploy** (host recipe in `REFERENCE.md`).
   The build is what the deploy publishes, and git never sees it. Read the deploy
   output whole. No build step? Deploy a folder that holds the site and nothing else,
   never the project root: `DECISIONS.md` and your captures would go up with it.
4. **Prove it**: `verify_live.mjs`. Then run your scenario test against the live URL.
5. **Share card and tags**: `og_image.py`, look at the review sheet, `check_meta.mjs`
   on the whole build folder.
6. **Credits page**, from the template in `assets/`; **licence files** and **README**
   when a repository is part of the release.
7. **Deploy what changed, prove it again, commit, push.** Report in one line:
   "live == build, commit abc1234 pushed", then what was not verified.

Do what this release needs, not the whole list. Someone who only wants a link to send
needs no step 2, no licence, no README and no push: those exist only if the code is
published, which is one of the three questions, not something to prepare just in case.
Steps 5 and 6 do not wait for the deploy, and the whole chain can be rehearsed against
a local server before any host is chosen.

`REFERENCE.md` has the full checklist with the proof each step owes, and the twelve
ways this went wrong. Read its **Known gaps** before you promise anything about
messaging apps, other hosts or licence detection: those are unverified, and it says so.
It ends with field notes: append there what this release teaches you.

## The scripts

`scripts/` next to this file. Each has `--help`.

```bash
# Is the public site this build? Retries while the host propagates. Exit 0 / 1 / 2 / 3.
node scripts/verify_live.mjs --build dist --url https://example.com/ \
  --path /credits.html --path /share.jpg --expect "/credits.html::Third-party assets"

# The share card and the icons, text measured, nothing overlapping. Exit 1 = refused.
# --out and --icons-dir: the folder that ends up at the site root (the tags say /share.jpg).
python3 scripts/og_image.py --capture captures/square.jpg --title "Hill Town" \
  --subtitle "a walk at cat height" --focus 0.6,0.5 \
  --out public/share.jpg --icons-dir public --review captures/share-review.jpg

# Weak share and SEO tags, placeholders left in a page, on every built page. Exit 1 = error.
node scripts/check_meta.mjs dist --root dist --site https://example.com
```

`assets/` holds what you copy and fill: `share-meta.html` (the tag block),
`credits.html`, `README.template.md`, `license-split/` (`LICENSE` + `CONTENT-RIGHTS.md`).

## The rules that make it work

**Read the site, not the tool.** After every deploy, `verify_live.mjs`, and no claim of
"live" without its `LIVE == BUILD` line. Never filter the deploy output, and chain with
`&&` so a dead deploy cannot reach the push. A filtered log shows you what you expected
to see, which is exactly the problem.

**Wait for the host, then judge.** For seconds to a minute after a deploy the site is a
mix of old and new files: a 404 in that window is not a bug, a 200 is not a proof. The
script polls; only its final state counts. It also compares the entry page byte for
byte, because when only text changed no hashed file name moves and a name check alone
calls a stale page fine.

**Compose the card, then look at it.** Text is measured before it is placed, the
capture is cropped around a focus point you name, and the script refuses to write a
card whose boxes overlap. The reference project's first card had an ornament on top of
its title and its subject hidden behind the panel; both looked fine in the code. Open
the review sheet and judge it at the small sizes, where it will be seen.

**Every page, not the one you worked on.** Tags rot on generated pages: run
`check_meta.mjs` on the build folder. On the reference site, whose entry page had been
checked by hand, it found two pages pointing at a share image that does not exist.

**Credit when the asset arrives; say what is real.** One ledger line per third-party
file the day you add it, licence read on its own page. On the credits page, a plain
note: what comes from data, what was modelled from reference, what is generated. A
convincing scene of a real place is taken for a survey unless you say otherwise.

**File first, claim second.** A public repo without a licence file is visible, not
open. Write "the code is public" until the human has chosen a licence; "open source"
goes on the site after `LICENSE` exists. Keep code, original texts and third-party
assets under their three separate terms.

**Public surfaces are written for strangers.** The card, the description and the README
reach people who were never told the context. Never invent a name, a link or a quote
for the credits: ask, and leave the `{{PLACEHOLDER}}` in the page meanwhile.
`check_meta.mjs` fails on a page that still shows one, so an unanswered question cannot
ship by accident.

## Working with the human

The human is the slowest and most valuable part of the loop. Ask late, ask once, and
never block on something you can undo.

Sort each decision before acting:

- **Free** — reversible and nobody would care (file layout, helper names). Decide and move on.
- **Assumed** — reversible, but it carries taste or intent (which capture and which sentence go on the share card, the order of the README, the wording of the "real / generated" note). Take
  the best default, record it, keep working.
- **Gated** — hard to undo, outward-facing, costs money, legal, or touches personal data
  (the first push to a public repo, the first deploy to a public address, the licence and the words "open source", the author's name and links, a custom domain). Never without an explicit yes. Park that branch and finish
  everything else.

Record Assumed and Gated decisions in `DECISIONS.md` at the project root: create it if
missing, read it first on every run. It is the memory that survives sessions, models and
tools.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Share card: which capture, which sentence | the default you took | assumed | path or URL the human can judge in ten seconds | how to revert |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch.

When you must ask: one round per phase, three questions at most, each self-contained, with
the evidence attached and your recommendation first. Use your environment's question tool
if it has one; otherwise put the question in the last paragraph of your message; if nobody
can answer (batch run, CI, you are a subagent), write `needs-human` and carry on.
Subagents hand their open questions back to whoever launched them.

**Review surface for this skill:** `captures/share-review.jpg`, the sheet written by
`og_image.py --review` (the card at full size, at chat size, as a square crop, and the
icons): what the human can judge in ten seconds before anything is public. After the
deploy, the evidence column holds the live URL and the last line of `verify_live.mjs`.

While a gated branch is parked, prepare everything behind it: build, card, tags (with a
stand-in address until the real one exists, see `assets/share-meta.html`), credits, a
rehearsal of `verify_live.mjs` against a local server; README and licence files, written
but not committed, only if a repository is wanted. The yes should cost the human one
word, and you one command.

## Working notes

- **Getting it out, not making it good.** This skill does not test gameplay: point a
  headless game testing skill at the live URL after `verify_live.mjs` if you have one,
  otherwise open the address with your browser tool and read the console. Sitemap,
  robots file and text pages belong to a content skill; here you only make sure each
  page that exists shares and indexes well.
- **A real phone and a real messaging app are checks only the human can make.** Ask for
  both in your report, as two concrete actions: open this link on your phone, send it
  to yourself.
