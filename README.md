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
| [`app-store-review`](./app-store-review/SKILL.md) | Answers App Store Connect submission questions and flags review traps, from a memo accumulated across four real App Store submissions — and appends every new question it meets. | ✅ Stable |
| [`product-scout`](./product-scout/SKILL.md) | Generates 10 scored digital product ideas for a given niche, with real web research, MVP scope, competitors and a marketing plan. | ✅ Stable |

---

## `app-store-review` — why this one exists

Nobody sat down and wrote [`REFERENCE.md`](./app-store-review/REFERENCE.md). It accumulated.

Every time I submitted an app and hit a question I hadn't seen — a rewritten age-rating
questionnaire, a privacy label edge case, a rejection under 5.1.1(v) — the answer and the
reasoning behind it got appended. Four submissions later it's 400 lines of things Apple
does not explain well anywhere.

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

## Install

Clone into your Claude skills directory:

```bash
git clone https://github.com/newBie974/skills.git ~/.claude/skills-newbie974
```

Or take a single skill:

```bash
mkdir -p ~/.claude/skills/app-store-review
curl -o ~/.claude/skills/app-store-review/SKILL.md \
  https://raw.githubusercontent.com/newBie974/skills/main/app-store-review/SKILL.md
curl -o ~/.claude/skills/app-store-review/REFERENCE.md \
  https://raw.githubusercontent.com/newBie974/skills/main/app-store-review/REFERENCE.md
```

Then, in Claude Code or Claude Desktop:

```
/app-store-review          my app is free, no IAP — what do I answer on content rights?
/product-scout             legal freelancers
/product-scout             parents of babies type: mobile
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
