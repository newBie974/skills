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

Four of these ship a `REFERENCE.md` beside the `SKILL.md`. The split is deliberate: `SKILL.md`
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

Then, in Claude Code or Claude Desktop:

```
/app-store-review     my app is free, no IAP — what do I answer on content rights?
/claude-md-init       write the contract for this repo
/convex-migration     should I move this Supabase backend to Convex?
/app-launch-playbook  I shipped last week and my videos get 200 views
/screenshot-scaffold  build the App Store screenshots for this app
/product-scout        legal freelancers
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
