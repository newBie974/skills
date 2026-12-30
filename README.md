# 🛠️ Claude Skills

My [Claude Skills](https://www.anthropic.com/news/agent-skills) — the reusable parts of the
harness I use to ship apps solo. Part of a wider set of public artifacts, alongside
[`claude-md-templates`](https://github.com/newBie974/claude-md-templates).

A skill is a `SKILL.md` file the agent loads on demand. Instead of re-pasting a prompt you
half-remember, the workflow becomes a file: versioned, reviewable, and improvable over time.

---

## Skills

| Skill | What it does | Status |
|---|---|---|
| [`app-store-review`](./app-store-review/SKILL.md) | Answers App Store Connect submission questions and flags review traps, from a memo accumulated across four real submissions — and appends every new question it meets. | ✅ Stable |
| [`claude-md-init`](./claude-md-init/SKILL.md) | Writes a project's `CLAUDE.md` contract by reading the codebase first — pinned stack, invariants derived from the real data model, limits, and a checklist the agent runs on itself. | ✅ Stable |
| [`screenshot-scaffold`](./screenshot-scaffold/SKILL.md) | Builds App Store screenshots by composing the text deterministically first, then letting an image model polish it — so the typography is correct and survives Apple's crop. Ships the three scripts. | ✅ Stable |
| [`convex-migration`](./convex-migration/SKILL.md) | Integrates Convex, or migrates a Supabase backend to it — including the features that have no declarative equivalent and become code you own. | ✅ Stable |
| [`app-launch-playbook`](./app-launch-playbook/SKILL.md) | Plans a solo app launch with no budget: triaging which tactics apply, reading view counts correctly, and splitting what an agent can do from what you must. | ✅ Stable |
| [`product-scout`](./product-scout/SKILL.md) | Generates 10 scored digital product ideas for a given niche, with real web research, MVP scope, competitors and a marketing plan. | ✅ Stable |
| [`idea-to-3d-game`](./idea-to-3d-game/SKILL.md) | Entry point of the real-place game kit: takes one sentence ("visit this village as a cat") through nine phases, calling the bricks below and keeping a phase log. | 🧪 Field-tested once |
| [`real-place-world-data`](./real-place-world-data/SKILL.md) | Builds a world folder for any place on Earth from open data: heightmap, buildings with heights, roads, water, named places, credits. LiDAR tier in France, OpenStreetMap tier everywhere. | 🧪 Field-tested once |
| [`threejs-world-runtime`](./threejs-world-runtime/SKILL.md) | A three.js starter that loads a world folder and lets you walk it: terrain, buildings, far relief, collisions, touch input, automation hooks. | 🧪 Field-tested once |
| [`model-from-reference`](./model-from-reference/SKILL.md) | Models one landmark or character in code from photos or a description, with an observation sheet, a turntable and a low tier. | 🧪 Field-tested once |
| [`realism-loop`](./realism-loop/SKILL.md) | Critic, owner, verifier rounds on fixed viewpoints until a stated bar is met. Ships the defect ledger and a workflow script. | 🧪 Field-tested once |
| [`headless-game-qa`](./headless-game-qa/SKILL.md) | Captures and scenario checks for a WebGL page with the Chrome already on the machine: desktop and emulated phone, contact sheets, checks that can fail. | 🧪 Field-tested once |
| [`webgl-mobile-survival`](./webgl-mobile-survival/SKILL.md) | Keeps a heavy WebGL page alive on a phone: memory estimate, low tier chosen before the renderer, breadcrumb to find where a device stopped. | 🧪 Field-tested once |
| [`guided-tour-mode`](./guided-tour-mode/SKILL.md) | Adds a hands-free tour (`?tour`) so people who will never learn the controls still see everything. | 🧪 Field-tested once |
| [`sourced-content-pages`](./sourced-content-pages/SKILL.md) | Static pages about real places where every fact is read at its source and checked by a second agent. Generator, lint, sitemap, `llms.txt`, sources page. | 🧪 Field-tested once |
| [`web-game-release`](./web-game-release/SKILL.md) | Ships the game: share card, icons, tags, credits, licence split, deploy, then proof that the live build is the one you built. | 🧪 Field-tested once |
| [`decision-ledger`](./decision-ledger/SKILL.md) | The human-in-the-loop pattern the kit shares: decide and record instead of asking, one grouped question round per phase, a `DECISIONS.md` any agent can resume from. | 🧪 Field-tested once |

---

## The real-place game kit

Eleven of these skills come out of one project: [Hell-Bourg](https://github.com/newBie974/hell-bourg),
a Creole village in Réunion island rebuilt as a browser game you walk through as a cat
([play it](https://hell-bourg.dijoux.dev)). The project took several weeks of sessions. The kit
is what those sessions would have needed on day one.

```
idea-to-3d-game                      one sentence in, phase log out
  ├─ real-place-world-data           open data  → world folder (WORLD-FORMAT.md)
  ├─ threejs-world-runtime           world folder → a place you can walk
  ├─ model-from-reference            photos → one landmark, one character
  ├─ realism-loop                    critic / owner / verifier rounds
  ├─ headless-game-qa                captures and checks, desktop and phone
  ├─ webgl-mobile-survival           the page that closes on a phone
  ├─ guided-tour-mode                ?tour for people who will not play
  ├─ sourced-content-pages           pages search engines and people can read
  └─ web-game-release                share card, credits, deploy, live == build
decision-ledger                      how every brick works with the human
```

**Every brick works alone.** You can take `headless-game-qa` to test any WebGL page, or
`sourced-content-pages` for a site that has nothing to do with games. They meet through three
small contracts rather than through each other's code:

- **The world folder.** `real-place-world-data` owns
  [`WORLD-FORMAT.md`](./real-place-world-data/WORLD-FORMAT.md); the runtime only reads it.
- **The automation hooks.** A page exposes `window.__game.ready` and accepts `?auto`,
  `?at=x,z,heading`, `?low`. Anything that captures or tests relies on those and nothing else.
- **The decision ledger.** One `DECISIONS.md` at the project root.

### The human-in-the-loop pattern

An agent that asks at every step is slow, and one that never asks ships its own guesses as if
you had chosen them. [`decision-ledger`](./decision-ledger/SKILL.md) sorts every decision
into three tiers:

| Tier | Example | What the agent does |
|---|---|---|
| Free | file layout, a variable name | decides, records nothing |
| Assumed | world size, default roof colour | decides, writes a row with its evidence and how to undo it |
| Gated | publishing, a licence, a text in someone's name | stops and asks |

Questions are grouped: one round per phase, three at most, each with the evidence and a
recommendation first. The same block is embedded word for word in every brick, so it survives
being installed alone, and it degrades across tools: a question tool if there is one, else the
last paragraph of the reply, else the ledger alone. Subagents never ask; they hand open
questions back. A script (`ledger.py`) exits non-zero while a gated row is open, which lets a
pipeline refuse to deploy.

### What "field-tested once" means

Each brick was written from the project, then handed to a fresh agent that had only the skill
folder and a new subject: Pienza and Hallstatt for the world builder, a Cornish church for the
content pages, a fountain described in words for the modeller, Óbidos end to end for the entry
skill. What made that agent stumble was fixed, and what could not be fixed is listed under
**Known gaps** in each `REFERENCE.md`. Three gaps apply to the whole kit:

- No brick has run on a real phone. The phone profile is emulated.
- Everything ran on macOS with Chrome; Linux and Windows are untried.
- The two workflow scripts (`realism-loop`, `sourced-content-pages`) passed their mock
  runtime only.

---

## `app-store-review` — why this one exists

Nobody sat down and wrote [`REFERENCE.md`](./app-store-review/REFERENCE.md). It accumulated.

Every time I submitted an app and hit a question I hadn't seen — a rewritten age-rating
questionnaire, a privacy label edge case, a rejection under 5.1.1(v) — the answer and the
reasoning behind it got appended. Four submissions later it's 650 lines of things Apple does
not explain well anywhere: the DSA trader status that silently hides the Publish button, the
version train that invalidates a build after approval, and two rejections that were pure UI —
a button hidden behind the iPad tab bar, and one that failed validation without saying so.

That's the pattern worth stealing, more than the content: **a reference file the agent
appends to itself**. Most agent setups repeat your work. This one compounds it. The skill's
second half is a standing instruction to write down anything new it had to figure out.

It also ships with its own **known-gaps section** — the questions I've identified but not yet
answered from a real submission. An accumulated memo grows around whatever you shipped last,
which means its blind spots are invisible unless you name them. So they're named, and the skill
treats a gap as a flag to raise rather than a silence to fill with a guess.

> The reference is in French — it was written in the field. The skill answers in whatever
> language you write to it.

---

## Skills that carry a reference

Most of these ship a `REFERENCE.md` beside the `SKILL.md`. The split is deliberate: `SKILL.md`
holds judgement — when to use this, what to check first, what not to do — and `REFERENCE.md`
holds the facts that would be wrong to answer from memory. The skill stays readable, the
knowledge stays correctable, and the agent is told to read the reference before answering rather
than recalling it.

It also makes the gaps visible. `app-store-review` ends its reference with the questions it
*hasn't* answered from a real submission yet, and the skill treats one of those as a flag to
raise rather than a silence to fill with a guess.

---

## Install

Clone into your Claude skills directory:

```bash
git clone https://github.com/newBie974/skills.git ~/.claude/skills-newbie974
```

Or take a single skill:

```bash
SKILL=app-store-review
mkdir -p ~/.claude/skills/$SKILL
for f in SKILL.md REFERENCE.md; do
  curl -fsSL -o ~/.claude/skills/$SKILL/$f \
    https://raw.githubusercontent.com/newBie974/skills/main/$SKILL/$f
done
```

The game-kit skills ship scripts and assets, so copy the whole folder:

```bash
git clone --depth 1 https://github.com/newBie974/skills.git /tmp/skills-kit
cp -R /tmp/skills-kit/{idea-to-3d-game,decision-ledger,real-place-world-data,threejs-world-runtime,headless-game-qa} ~/.claude/skills/
```

Then, in Claude Code or Claude Desktop:

```
/app-store-review     my app is free, no IAP — what do I answer on content rights?
/claude-md-init       write the contract for this repo
/convex-migration     should I move this Supabase backend to Convex?
/app-launch-playbook  I shipped last week and my videos get 200 views
/screenshot-scaffold  build the App Store screenshots for this app
/product-scout        legal freelancers
/idea-to-3d-game      walk through Óbidos, Portugal, as a dog, in the browser
/real-place-world-data build the world folder for Gordes, 400 m around the church
```

---

## Contributing

Got a skill idea, or a fix? Pull requests welcome. For `app-store-review` in particular:
if Apple asked you something the memo doesn't cover, that's the most useful PR there is.

---

## License

MIT — do what you want with it.

---

Built by [Aymeric Dijoux](https://github.com/newBie974) · [aymeric.dijoux.dev](https://aymeric.dijoux.dev)
