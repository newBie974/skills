# Reference: releasing a static web game

Facts and recipes from one real release: Hell-Bourg, a Creole village in Réunion island,
rebuilt as a three.js + Vite game (about 540 files and 170 MB once built, code at
<https://github.com/newBie974/hell-bourg>). Do not answer release questions from memory:
hosts change their tools and their defaults faster than anyone remembers them. On the
day, the host's own tool refused the command this project had planned to deploy with.

Each fact below says where it comes from: **met** (it happened in the project),
**checked** (re-run while writing this skill, see "What was verified"), or
**convention** (common practice, not measured here).

1. [Release checklist, in order](#1-release-checklist-in-order)
2. [Host recipes](#2-host-recipes)
3. [Proving the live site is the build](#3-proving-the-live-site-is-the-build)
4. [Share preview](#4-share-preview)
5. [Credits page](#5-credits-page)
6. [Licences](#6-licences)
7. [README](#7-readme)
8. [Commit and push discipline](#8-commit-and-push-discipline)
9. [What must be gated, and why](#9-what-must-be-gated-and-why)
10. [Pitfalls met](#10-pitfalls-met)
11. [What was verified](#11-what-was-verified)
12. [Known gaps](#known-gaps)
13. [Field notes](#field-notes)

---

## 1. Release checklist, in order

`[G]` marks a gated step: it needs an explicit yes recorded in `DECISIONS.md`. `[R]`
marks a step that exists only when a repository is published: skip it for someone who
just wants a link to send. Every step names its proof, because "done" in a release
means "observed from outside".

| # | Step | Proof |
|---|---|---|
| 0 | Read `DECISIONS.md`; list what this release will make public | the list, in your first message |
| 1 | `[G]` Ask once, in three questions: where it goes (host, account, address, and the login only the human can do); the code (published or not, which licence); who is named (author name and links) | rows in `DECISIONS.md` |
| 2 | `[R]` Ignore file **before** the first `git add`: dependencies, build output, download caches, captures, the host tool's state folder, logs | `git status --short` shows only what you mean to publish |
| 3 | `[R]` Scan the tree: `git grep -n -i -E "word1\|word2"` for what must stay private, and `git config user.email` (it is printed in every commit) | the grep output |
| 4 | Build. Compare the largest file with the host's per-file limit. Scan the build folder (command below): it is what the deploy publishes, and git never sees it | build log, `find dist -size +20M`, the scan output |
| 5 | Test the **build**, not the dev server: `npm run preview` or `python3 -m http.server --directory dist 8000`, then the scenarios. `verify_live.mjs --wait 0` accepts that local address too: rehearse the whole release before any host exists | test output |
| 6 | `[G]` the first time: deploy. Read the whole output | the host's URL and version id |
| 7 | `verify_live.mjs` | the line `LIVE == BUILD` |
| 8 | Run the scenarios against the live URL | test output |
| 9 | Share card: capture, `og_image.py`, look at the review sheet, tags on every page, `check_meta.mjs` | the sheet; `0 errors` |
| 10 | Credits page complete; "real / generated" note written | the page, read once start to finish |
| 11 | `[G]` `[R]` Licence files; only then the words "open source" | `LICENSE` at the repo root |
| 12 | `[R]` README | the rendered page on the repo host, looked at |
| 13 | Deploy again if 9 to 12 changed the site, `verify_live.mjs` again; `[R]` commit, `[G]` push | `LIVE == BUILD`, commit id pushed |
| 14 | Report: the URL, what was verified, what was not (real phone, real messaging app) | your last message |

Steps 9 to 12 can be done in any order and before step 6. What cannot move: 2 and 3
before anything is pushed, 7 after every deploy, 11 before any "open source" wording.

The scan of step 4. It prints each suspect string once with its count, so a minified
bundle does not flood the screen. Add the names and words that are private in this
project; read the output, it is a net, not a proof:

```bash
grep -rIoE "[[:alnum:]._%+-]+@[[:alnum:]-]+\.[[:alpha:]]{2,}|/(Users|home)/[^/\"' ]+|localhost(:[0-9]+)?|\{\{[A-Z][^}]*\}\}" dist | sort | uniq -c
find dist \( -name "*.map" -o -name ".env*" -o -name ".DS_Store" \)
```

It looks for e-mail addresses, home folder paths (bundlers and source maps leak them),
local addresses, template placeholders nobody filled, and files that should not ship.

---

## 2. Host recipes

### The principle, whatever the host

A browser game is a folder. Any host that serves a folder over HTTPS works, so choose on
what you can check, not on habit:

- it accepts your largest file (the project's was under 20 MB; it checked for files over
  25 MB before the first deploy, the limit it assumed for its host);
- it deploys from a command line, so the agent can do it and read the result;
- you know its three variable behaviours, which `verify_live.mjs` shows you on the first run:
  **clean URLs** (is `/page.html` redirected to `/page`?), **unknown paths** (404, or the
  entry page with a 200?), **propagation** (how long until every file answers?).

Logging in to the host is always a human step: it opens a consent page in a browser.
Ask for it once, with the exact command, and wait.

**No build step?** A game that is a plain folder (an `index.html`, a few files) has
its project root and its site root in the same place, and a host pointed there uploads
`DECISIONS.md`, `captures/`, the host's config and the README along with the game.
Give the site its own folder: either move it into a sub-folder, or make the "build" a
copy of the files that belong on the site, which leaves the human's layout alone:

```bash
rm -rf dist && mkdir dist && cp -R index.html credits.html share.jpg icon-*.png assets dist/
```

Record it as an Assumed decision, and point the host's config at `dist`. Everything
below then applies unchanged, with `--build dist`.

### Cloudflare Workers static assets (what the project used; **met**, not re-run here)

`wrangler.jsonc`, next to `package.json`:

```jsonc
{
  // static site: the build folder is served as is
  "name": "my-game",
  "compatibility_date": "2026-12-01",
  "assets": { "directory": "./dist" }
}
```

`package.json`:

```json
"scripts": {
  "build": "vite build",
  "deploy": "vite build && npx wrangler deploy"
}
```

```bash
npx wrangler login      # the human, once: a browser page asks for consent
npm run deploy          # read all of it
node scripts/verify_live.mjs --build dist --url https://my-game.<account>.workers.dev/
```

What was observed with wrangler 4.177:

- **`wrangler pages project create` no longer worked.** The tool delegated to the Workers
  product and the Pages deploy failed. The fix was the five lines above and
  `wrangler deploy`, not a fight with the old command. The address ends in `workers.dev`
  instead of `pages.dev`.
- **`npx wrangler`, not `wrangler`, in the npm script.** Wrangler was not a dependency of
  the project; the bare name was not found, the deploy step died, and nobody saw it (see
  pitfall 1).
- The first deploy uploaded 267 files in 28 s; later ones send only changed files
  ("Uploaded 8 files (259 already uploaded)").
- `WRANGLER_HIDE_BANNER=true` removes the promotional banner from the output.
- The default address contains the account's sub-domain, which is derived from the
  account name, itself often derived from the owner's e-mail. Tell the human before
  the link is shared. A custom domain fixes it and is a gated, paid decision.
- Add `.wrangler/` to the ignore file.
- **Checked** on that host: `/page.html` answers `307` to `/page`, `/index.html` answers
  `307` to `/`, an unknown path answers `404`, HTML is served byte-identical to the build,
  the entry page is sent with `cache-control: public, max-age=0, must-revalidate`.
- Propagation, **met**: seconds after a deploy the old entry page was still served while
  one of its lazy chunks already answered 404; twenty seconds later the new page was up.
  The project ended up sleeping 40 to 60 s before checking. `verify_live.mjs` polls instead.
- The previous build's hashed files disappear with the deploy. A tab opened before it
  fails on its next lazy import. Tell the human to reload; nothing here prevents it.

### Any other host

Not tried. The method does not change: write the host's config so that one command
builds and deploys, run it unfiltered, then let `verify_live.mjs` tell you how the host
behaves. Append what you learn to the field notes.

---

## 3. Proving the live site is the build

```bash
node scripts/verify_live.mjs --build dist --url https://example.com/ \
  --path /credits.html --path /share.jpg --path /world/meta.json \
  --expect "/credits.html::Third-party assets"
```

What it compares, and what each comparison catches:

| Check | Catches |
|---|---|
| assets referenced by the live entry page = those of the build's entry page | the deploy never happened (bundlers put a content hash in file names) |
| live entry page byte-identical to the build's | a text-only change: no file name moves, so the first check alone says "fine" |
| every referenced asset and every `.js` / `.css` of the build: 200 and same bytes | half-propagated uploads, lazy chunks that 404, files that kept their name and changed |
| `--path`: 200 after redirects, same bytes as the build when the file exists there | missing pages and data files; `.html` redirects read as failures |
| a `--path` answer identical to the entry page | hosts that answer every unknown path with the entry page and a 200 |
| `--expect "path::text"` | "is the new sentence really served" |

It retries until everything matches or `--wait` seconds have passed (default 120), and
prints one line per round, so you also learn the host's propagation time.

| Exit | Meaning | What to do |
|---|---|---|
| 0 | `LIVE == BUILD` | carry on |
| 1 | `LIVE != BUILD` after waiting | read the last lines: they say whether it is another build, a changed page, or missing files |
| 2 | usage, or no entry page in the build folder | build first; point `--build` at the deployed folder |
| 3 | the address does not answer | network or wrong address, not a deploy problem |

Options worth knowing: `--all` checks every file of the build (files over 1 MB by the
size the host announces, without downloading them; **checked**: 541 files in 15 s);
`--loose-html` for hosts that rewrite HTML, after you have read the difference it
prints; `--wait 0` for a single round (a local server has nothing to propagate);
`--json` for a machine-readable result; a site under a sub-folder works
(`--url https://host/game/`).

Give `--path` every page at the address written in its tags, not only at its file
name. A canonical or an `og:url` that says `/credits` is right on a host that drops
`.html` and a 404 on one that keeps it, and no other check here sees that
(**checked**: Python's `http.server` keeps `.html`; `--path /credits` exits 1 there).

What it does not prove: that the game runs. A site can be byte-identical to a broken
build. Run the same scenario test you run locally against the live URL (in the project:
48 scenarios, desktop and phone profiles, once locally and once on the public address).
If you have a headless game testing skill, use it here; otherwise open the live URL with
your browser tool and read the console.

---

## 4. Share preview

The card is the only thing most recipients will ever see of the project.

**Compose, never generate.** `og_image.py` draws the text itself and measures it:

```bash
python3 scripts/og_image.py --capture captures/square.jpg \
  --title "Hill Town" --subtitle "a walk at cat height" \
  --tagline "A real village rebuilt from open data. Walk it in your browser." \
  --focus 0.62,0.55 --out public/share.jpg --icons-dir public \
  --review captures/share-review.jpg
```

- `--capture`: a real frame of the game with the HUD hidden (give the game a URL switch
  for that if it has none), at least 700 x 630 after cropping.
- `--focus X,Y`: the point of the capture that must stay visible, as fractions. The
  picture only fills the part of the card the text panel leaves free; the script prints
  where your point lands.
- `--mark`: a small transparent PNG placed after the measured end of the title, and
  used for the icons. Without it the icons show the title's first letter;
  `--icon-from` takes the centre square of another image instead.
- `--out` and `--icons-dir`: the folder that ends up at the site root (a bundler's
  `public/`; next to `index.html` when there is no bundler). The tag block expects
  `/share.jpg`, `/icon-64.png` and `/icon-180.png`.
- The script refuses to write a card (exit 1) when a text does not fit or two boxes
  overlap, and warns when the font has no glyph for a character.
- `--review` writes one sheet: the card at full size, at 400 and 160 px, as a centre
  square crop, and the icons at 180, 64 and 32 px. That sheet is this skill's review surface.

**Tags.** `assets/share-meta.html` is the block for every page. Then:

```bash
node scripts/check_meta.mjs dist --root dist --site https://example.com
```

`--root` opens the image and icons behind the tags (missing file, declared size against
real size, weight); `--site` fails any tag that points elsewhere (localhost, the address
before the custom domain). Thresholds it uses for lengths and weight are **conventions**.
It also fails on a page that still shows a template placeholder (`{{AUTHOR_NAME}}`),
in the tags or in the text: a value waiting for the human cannot reach the site unseen.

**The address is often the last thing you know.** Every tag wants an absolute URL, and
the address depends on a gated decision (which host, which account); in the project it
was first read in the output of the first deploy. Do not wait for it: write a stand-in,
check with it, and swap it in one pass when the real address exists.

```bash
node scripts/check_meta.mjs dist --root dist --site https://my-game.invalid
# the day the address is known (perl ships with macOS and most Linux systems):
grep -rl "my-game.invalid" --include="*.html" --exclude-dir=node_modules . | xargs perl -pi -e 's#https://my-game\.invalid#https://the-real-address#g'
node scripts/check_meta.mjs dist --root dist --site https://the-real-address   # after a rebuild
```

With a host's default address that means two deploys the first time: one to learn the
address, one with the tags corrected. `verify_live.mjs` after each.

What the project learned:

- The first card had its ornament drawn on top of the title's last letters, and the
  subject of the capture hidden behind the panel. Both were fixed by measuring
  (**met**; the script encodes both fixes).
- The description is read by whoever receives the link, in any conversation: write it
  for a stranger. The project's says what the place is and what you do there, nothing
  else (**met**, reported to the human as a choice they could change).
- A link with query parameters (`/?tour`) gets the entry page's tags. Checked with
  `curl` on the live site (**met**).
- Messaging apps are said to keep the first preview they fetched for a link. The advice
  given was to test in another conversation or share `…/?v=2`. It was **never confirmed**.
- Generated pages are where tags rot. The entry page was hand-checked; when this skill
  was written, `check_meta.mjs` found on the same site two pages whose `og:image` is a
  404, twenty-one using a 16:9 picture, twenty-five with no declared size or alt text,
  and two `theme-color` tags on the entry page (**checked**).

---

## 5. Credits page

Template: `assets/credits.html`. It is a page of the site, linked from the start
screen, not a file in the repo that players never see.

**Keep the ledger while you add assets, not at release time.** Each time a third-party
file enters the project, add one line to a `CREDITS.md` next to it:

```markdown
| file | original title | author | licence | source page | changes |
|---|---|---|---|---|---|
| `stream.mp3` | Small stream, loopable | A. Example | CC0 1.0 | https://… | cut to 24 s, high-pass, re-encoded |
```

Write the licence as read on the asset's own page, with the date you read it. At
release, the credits page is a formatting job. Rebuilt from memory, it is a guess.

What the page must contain, and why:

| Section | Why |
|---|---|
| Who made it | Only the name, words and links the human gave. In the project the agent found a site and a code profile in local config, and asked for the third link instead of guessing it |
| Data sources | The attribution wording each source asks for (open map data requires a visible credit), with a link to its licence |
| Source code | "Open source under X" if a licence file exists, "the code is public" if not (section 6) |
| What is real, what is generated | See below |
| Every third-party asset | Name linked to its own source page, author, licence. Credit public-domain assets too: it costs a line and answers the question before it is asked |
| What was changed | Resized, re-encoded, cut: several licences require saying so |
| What was made here | Synthesised sounds, drawn textures: otherwise the list looks incomplete |
| Software | Libraries and their licences |
| Not affiliated | When real places, shops or institutions are named |

Nothing third-party in the game (no data, no asset, no library)? The page shrinks to
who made it and one sentence saying everything was made for the game. Do not pad it;
dropping the page altogether is a fair Assumed decision.

**The "what is real, what is generated" note.** A convincing 3D scene of a real place
reads as a survey. People will recognise their street and assume their house was copied.
Say plainly, in three statements: what comes straight from data (terrain, streets,
footprints, heights); what was modelled by hand from reference (evocations, not surveys,
and no photograph is reproduced); what is generated (facades, colours, gardens: plausible,
not the real homes). Add where the names come from. The project also named the artist of
a real monument it evokes and said its version is a simplified silhouette.

---

## 6. Licences

A public repository with no licence file is **visible, not open**: nobody has the right
to reuse it. In the project the human said "this project is open source, say so on the
site"; there was no licence file. The site said "the code is public" until the human
chose a licence, and only then "open source" (**met**). Order: file first, claim second.

A game repository usually holds three things that cannot share one licence:

| What | Typical terms | Where it is stated |
|---|---|---|
| Source code | a standard code licence (the project: MIT) | `LICENSE`, and `"license"` in `package.json` |
| Texts and original content | reserved, or a content licence if the human wants reuse | `CONTENT-RIGHTS.md` |
| Third-party data and assets | their authors' licences, unchanged | the credits page |

Templates: `assets/license-split/`. Keep `LICENSE` as the exact standard text and put
the scope in the second file. The project appended its scope note to `LICENSE` itself,
and the repo host then reports the licence as "Other" instead of MIT, which contradicts
the README badge (**checked**: `curl -s https://api.github.com/repos/OWNER/REPO/license`
returns `"spdx_id": "NOASSERTION"`). The two-file layout is the fix proposed; whether
the host then shows the licence name was not verified. Run that command after your push.

Two decisions are the human's and no one else's: which licence, and whether the texts
are reserved or reusable. In the project the agent reserved every written page, which
went further than what the human had validated; it said so in the same message and gave
the one-line undo. That is the pattern: assume, record, show the undo.

This is a method, not legal advice. Nobody qualified reviewed these templates.

---

## 7. README

Template: `assets/README.template.md`. The structure that was shipped (**met**):

1. The share card as a clickable banner, the name, one sentence, a large "Play" button
   and a second door for people who will not play (guided tour).
2. One large capture of the game.
3. "In short": what it is, what is real, what is generated. No install, no account.
4. What you can do, as a short table; a gallery of six captures, each linking to its page.
5. A line under the gallery: all images come from the game, they are not photographs.
6. For developers, after all that: run locally, then controls, URL parameters, tests and
   deployment folded in `<details>`.
7. Where the data comes from (source and licence per element), under the hood,
   contributing, licence, not-affiliated line, author.

Rules that came with it:

- Images live in the repo and are referenced by relative path. After the push, the
  project fetched each one from the repo host's raw address and got 200 (**met**).
- Take captures for the README on purpose, at spawn points you choose; do not reuse
  debug captures.
- Private context stays out. The README is the most public page of the project.
- A badge is a claim: no licence badge without the file, no "mobile" badge without a
  real phone.
- An animated capture was identified as the strongest element and not made. The final
  rendering on the repo host was not looked at by the agent; it said so and asked the
  human to look.

---

## 8. Commit and push discipline

- **The first push to a public remote is gated**, and the question names what becomes
  public: "the repository is public and contains X and Y: push as it is?" (**met**).
  After the yes, routine pushes follow whatever flow the human set; record that flow in
  `DECISIONS.md` so the next session does not ask again.
- **Never let a failed deploy reach the push.** The project ran
  `npm run deploy | grep … ; git commit … && git push`. The `;` and the filter let a
  dead deploy through (pitfall 1). Chain with `&&`, do not pipe the deploy through a
  filter (or set `pipefail`), and put `verify_live.mjs` between deploy and push:

  ```bash
  npm run deploy && node scripts/verify_live.mjs --build dist --url "$URL" && git push
  ```
- **End state, stated in one line:** the live site, the build folder and a pushed commit
  are the same thing. The human asked "is it deployed?" more than once; answer before
  they ask: "live == build, commit abc1234 pushed".
- Deploying and pushing are two acts. Unless continuous deployment is set up, a push
  publishes nothing and a deploy saves nothing. Say which ones you did.
- One change, one commit, a message that says what changed for the player.
- A first commit of about 100 MB was refused over HTTPS (HTTP 400) and went through over
  SSH (**met**).
- Before the first commit of a repo that will be public, look at the author identity git
  will stamp on it.

---

## 9. What must be gated, and why

| Decision | Why it needs an explicit yes |
|---|---|
| Making a repo public, first push to a public remote | Public history gets mirrored; deleting later does not unpublish it. It carries the commit e-mail and every text in the tree |
| First deploy to a public address; account and project name | The address is the product's identity and may expose the account name |
| Logging in to the host | Only the human can consent in the browser |
| Licence for the code; the words "open source" | A licence granted cannot be taken back from copies already made |
| Reserving or opening the texts | Legal, and a matter of intent only the author knows |
| Author name, links, personal words in credits, README, card | Personal data; never inferred, never invented |
| Private context on any public surface | The card, the description and the README are read by strangers |
| Custom domain | Costs money, changes every absolute URL in the tags |
| Installing a vendor's command-line tool globally, plugins, edits to the agent's own configuration | Changes the human's machine beyond the project. The host's "agent setup" prompt asked for all three; the agent read it before running anything, did the required part and asked about the optional one |
| Announcing the link anywhere | Cannot be unsent |

Assumed, not gated (decide, record, keep working): which capture and what wording go on
the card, the description sentence, the README order, the wording of the "real /
generated" note, which paths `verify_live.mjs` checks, the stand-in address in the tags,
the copy step that makes a deploy folder when the game has no build.

What `DECISIONS.md` looks like in the middle of a release:

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D1 | Repository visibility | public, pushed as it is | confirmed | the human's yes, quoted with its date | make the repo private (copies already taken stay out there) |
| D2 | Licence | MIT for code, texts reserved | needs-human | `LICENSE` and `CONTENT-RIGHTS.md` written, not committed | delete both files |
| D3 | Share card | the square seen from above; "a walk at cat height" | assumed | `captures/share-review.jpg` | rerun `og_image.py` with another `--capture` |
| D4 | Site wording about the code | "the code is public" until D2 is answered | assumed | the credits page, section "Source code" | one sentence to swap |

---

## 10. Pitfalls met

| # | What happened | What it looked like | Guard |
|---|---|---|---|
| 1 | The npm script called `wrangler`, which was not on the path; the output was filtered to "built in / Success / ERROR"; the next commands ran anyway | "built in 556 ms", a commit pushed, a report saying "live" being written. The live page still referenced the previous bundle | `verify_live.mjs` after every deploy; no filter on the deploy output; `&&` chains |
| 2 | Checked seconds after the deploy | A data file missing on first load; later a lazy chunk 404 while the old entry page was still served | Poll until it matches instead of judging the first answer |
| 3 | `curl` without `-L` on `/credits.html` | "The new sentence is not on the site" (the body of a 307 is empty) | Follow redirects; `--path` and `--expect` do |
| 4 | Only the HTML changed | One file uploaded, no hashed name moved | Compare the entry page itself, not only the names it references |
| 5 | The deploy command in the plan no longer worked | `pages project create` refused by the host's own tool | Use what the tool offers today; do not fight for the plan |
| 6 | Default address derived from the account name | Part of the owner's e-mail in the link sent to everyone | Say it before sharing; custom domain is gated |
| 7 | Ornament at a fixed position; crop chosen by eye | Ornament over the title; the subject behind the panel | Measured layout, `--focus`, refusal on overlap, look at the sheet |
| 8 | "Open source" requested, no licence file | A claim the repo did not back | "The code is public" until the file exists |
| 9 | Scope note appended to `LICENSE` | The repo host shows "Other" next to an MIT badge | Two files |
| 10 | Share tags hand-checked on the entry page only | Generated pages with a 404 image, wrong ratio, no size, no alt | `check_meta.mjs` on the whole build folder |
| 11 | First commit too large for HTTPS | HTTP 400 on push | SSH remote |
| 12 | A tab left open across a deploy | Lazy import fails: the old chunk is gone | Reload; say so in the report |

---

## 11. What was verified

Run while writing this skill, on macOS, Node 24, Python 3.11, Pillow 12.1:

- `verify_live.mjs`: 35 cases against a local server standing in for the host, each
  with the expected exit code and read for the right reason: fresh build (0); the host
  still serving the previous build (1); old build for 6 s then the new one (0 after
  6 s); text-only change (1); a lazy chunk 404 for 5 s (0) and for ever (1); `.html`
  redirects, `/index.html`, `/?query` (0); missing `--expect` text (1); 404 page (1); a
  host answering unknown paths with the entry page, for a page and for a chunk (1);
  nothing listening (3); no build folder, bad option (2); a site with no hashed names,
  same (0) and stale (1); `--all` with a large file of the right size (0), wrong size
  (1), missing (1), size not announced (0, and says so); a small data file changed (1);
  a host that appends markup or its own script tag to HTML, strict (1) and
  `--loose-html` (0), which still fails on another build (1); `--json`; a site under a
  sub-folder with absolute and relative references (0), wrong sub-folder (1); an entry
  page that is not `index.html` (0, stale 1).
- The whole flow on a toy site served by `python3 -m http.server`: card, tags, filled
  credits template, `LIVE == BUILD`; then one sentence edited in the build and not
  "redeployed": exit 1, with the two sentences side by side.
- `verify_live.mjs` against the reference project's public site with its real Vite
  build: `LIVE == BUILD`, entry page identical, 14 files identical, redirects reported;
  `--all`: 490 files by content, 24 large files by size, 26 pages, about 15 s. A toy
  build against the same address: exit 1, "another build".
- `og_image.py`: 14 runs (plain, accents with a mark, a title wrapping on two lines,
  panel on the right, PNG output, built-in font, explicit font files, a glyph missing
  from the font, icons from an image, capture too small, weight cap, two refusals, two
  usage errors), cards and review sheets looked at, output identical byte for byte on
  two runs; the overlap and overflow nets forced by a separate test.
- `check_meta.mjs`: 15 fixture cases (a page built from `assets/share-meta.html` with a
  card from `og_image.py`, and a page built from `assets/credits.html`: 0 errors,
  0 warnings; no tags; relative image and localhost canonical; wrong declared size,
  other domain, duplicates; the unfilled template; warnings with and without
  `--strict`; folder and JSON; a placeholder left in the text, and one in a link:
  refused; a script framework's `{{ expression }}`, a placeholder inside a comment or
  a script: left alone), then the reference project's 27 built pages and its live
  entry page.
- `assets/credits.html`, filled with toy values: rendered in headless Chrome at 1280 px
  and at 390 px (no horizontal overflow), looked at.
- **A cold run.** A second agent, with this folder as its only guide, released a toy
  game that has no build step (an entry page, one hashed script, one capture) to a
  local server standing in for the host: card and review sheet looked at, tags with a
  stand-in address (0 errors), a credits page with the author's name left as a
  placeholder, the copy into `dist/`, then `LIVE == BUILD` (exit 0). `--path /credits`
  on that server: 404, exit 1. One sentence changed and not copied to the host: exit 1,
  both sentences shown; copied: exit 0. The page loaded in headless Chrome: console
  clean, no failed request; its credits page at 390 px: no horizontal overflow.
- What that run could not find here was then added and run: the no-build paragraph,
  the `[R]` marks, the three grouped questions, the scan of the build folder (a fabricated
  build holding one leak of each kind: all found; the toy build: the placeholder; the
  reference project's: one `localhost`), the stand-in
  address and its swap (on a copy: 0 errors with the stand-in, 6 when checked against
  the real address, 0 after the swap), and the placeholder check, which now fails that
  run's own credits page until the name is given. The three suites again after these
  changes: 35, 15 and 14 cases, every exit code as expected.

Taken from the project's journal and **not** re-run: the deploy itself, the login, the
host's upload figures, the HTTPS push failure, the scenario tests on the live site.

---

## Known gaps

- **The share card was never seen inside a real messaging app.** Tags and image were
  checked as served, nothing more. Whether an app crops to a square, how long it keeps
  an old preview, and whether `?v=2` refreshes it are unverified. The review sheet shows
  a centre square crop because the side-panel layout would lose its title there.
- **One host.** Cloudflare Workers static assets on the default address. No custom
  domain was attached, no other host tried, no continuous deployment set up, no rollback
  ever needed or tested.
- **The deploy recipe was not re-run** for this skill, and the refusal of the Pages
  command was seen on one wrangler version.
- **`verify_live.mjs` does not prove the game runs**, and with `--all` a large file of
  the same size and different content passes. HTML that a host rewrites needs
  `--loose-html`, which weakens the text check to whatever `--expect` you add.
- **`og_image.py` found its fonts on macOS only.** The Linux and Windows font names in
  it were not exercised; `--font-*` and `--builtin-font` are the way out. One layout
  (text panel beside the picture); no variant that survives a square crop.
- **`check_meta.mjs` thresholds are conventions** (title and description lengths,
  300 KB), and it reads HTML without running scripts, as crawlers mostly do. Its
  placeholder check knows one spelling, `{{UPPER_CASE}}` and `{{e.g. ...}}`, the one
  these templates use: another template's markers pass.
- **A game with no build step, and the stand-in address**: tried once, on a toy game
  against a local server, never on a real host. The host recipe is written for an npm
  project; a plain folder with only the config file was prepared and not deployed.
- **The scan of the build folder** is four patterns and three file names, run with
  macOS's grep only. It finds what it was told to look for.
- **Licence split**: the two-file layout is a proposal; its effect on the repo host's
  licence detection was not checked, and no lawyer read the templates.
- **README**: no animated capture was produced, the rendered page was not inspected by
  the agent in the project, and nothing measures whether the structure "converts".
- **Tabs open across a deploy** break on lazy imports; no mitigation is shipped.
- **Linux and Windows**: every run was on macOS. The Node scripts use only the
  standard library and the Python one only Pillow, so Linux is expected to work;
  neither system was tried.

---

## Field notes

Standing instruction: when you learn something while using this skill that is not
written above (a host's behaviour, a messaging app's real cropping, a propagation time,
a licence detection result, a new way a release went wrong), append it here with the
date, the host or app, and how you observed it. A gap confirmed and written down leaves
the list above; one confirmed and forgotten is paid for again at the next release.

<!-- - YYYY-MM-DD · host or app · what you observed · how -->
