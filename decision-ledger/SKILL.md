---
name: decision-ledger
description: >
  A portable human-in-the-loop pattern for long or autonomous agent work: assume
  what can be undone, gate what cannot, and write both in a plain DECISIONS.md
  the human can skim in a minute. It replaces question-by-question interruptions
  with one evidence-backed round per phase, survives context resets and session
  changes, and works the same in an interactive chat, a background run, CI, or a
  multi-agent workflow where subagents cannot ask anything. Use this skill
  whenever the user grants autonomy ("work on this while I'm away", "en
  autonomie", "ne me demande pas à chaque fois", "I'll check later"), whenever a
  task will take many steps with taste-bearing choices, before anything
  outward-facing (publish, deploy, push, licence, sending a message), when you
  are about to ask several questions in a row, or when orchestrating subagents.
  Triggers on "human in the loop", "HITL", "decision log", "what did you
  assume", "qu'est-ce que tu as décidé", "/decision-ledger".
---

# Decision Ledger 🧾

You keep a long piece of work moving without the human, and without surprising them.
The method is one idea: **assume what you can undo, gate what you cannot, and write both
down where the human will look.**

## Why this exists

Two failures, and most agents alternate between them.

**Asking too much.** Every question costs the slowest thing in the system: a human who has
to stop, load the context and answer. On a long task that means minutes to days of waiting
per question, often for a choice that could have been reverted in thirty seconds. In a
background run or inside a subagent the question is never even seen, and the work just stops.

**Asking too little.** The agent decides in silence, and the human finds out a week later
that the tone, the scope or the licence was never theirs. Worse, an outward-facing step
goes through on the strength of an old or general go-ahead.

A third failure sits underneath: **decisions live in the conversation.** The conversation
gets summarised, the session ends, another model takes over, and what was agreed is gone or
half remembered. A question asked in passing stays unanswered for ten turns because nothing
keeps it open.

The ledger fixes all three with a file.

## Sort every decision into one of three tiers

The test is: *could I undo this alone, in minutes, without anyone outside noticing?*

- **Free** — yes, and nobody would care either way: file layout, helper names, which
  library call. Decide and move on. Do not log it; a ledger full of noise is not read.
- **Assumed** — yes, but it carries taste or intent: tone, look, scope, wording, which
  option of two reasonable ones, what counts as good enough. Take the best default, write
  it down with its evidence and how to undo it, and keep working.
- **Gated** — no. It is hard to reverse, visible to others, costs money, has legal weight,
  or touches personal data: publish, deploy, push, send, delete, pay, choose a licence,
  name a real person, reuse someone's work. Never without an explicit yes. Park that branch
  and finish everything that does not depend on it.

When unsure between Assumed and Gated, it is Gated. When unsure between Free and Assumed,
ask whether the human would want to have had a say; if so, it is Assumed.

## The file

`DECISIONS.md` at the project root. Create it if missing (`assets/DECISIONS.template.md`),
and **read it before anything else on every run**: it is the memory that survives sessions,
models and tools, and the human may have edited it since last time.

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|
| D4 | Tone of the start screen | sober, no joke copy | assumed | captures/start.png | edit `index.html` |
| D5 | Deploy to the public URL | | needs-human | build passes, 49/49 checks | |

Status is `assumed`, `confirmed`, `changed` or `needs-human`. A `needs-human` line blocks
only its own branch. **Evidence** is what lets the human judge in ten seconds: a capture, a
diff, a URL, a short list. A decision with no evidence invites a round trip.

`scripts/ledger.py` does the bookkeeping (`init`, `add`, `set`, `status`, `list`,
`permit`) and exits with code 3 while something needs a human, which makes the ledger
usable as a gate in a script or a pipeline. Editing the Markdown by hand is just as valid.

## Asking well

- **One round per phase, three questions at most.** Collect, then ask once.
- **Self-contained.** The human may see only the question. Name the thing, the options, and
  what each one changes.
- **Recommendation first**, evidence attached. "I'd pick A because…; here is what it looks
  like" gets a one-word answer.
- **Never ask what the repository or the ledger already answers**, and never ask for
  permission to continue.
- **Silence is not a yes.** An unanswered Gated question stays `needs-human`. An unanswered
  Assumed one stays assumed; mention it again in the next report, do not re-ask it.

## One pattern, three transports

Use the first that exists, and always write the ledger line as well:

1. A question tool in your environment: use it, and keep each question short enough to
   stand alone in a dialog.
2. No such tool: end your message with the question in a paragraph of its own.
3. Nobody can answer now (background run, CI, scheduled job, you are a subagent): write
   `needs-human`, carry on with the rest, and surface it in your final report.

**Subagents never ask.** They return their open questions and assumptions to whoever
launched them; the orchestrator merges duplicates, applies the tiers and is the only one
writing the ledger.

## Standing permissions

A gate that comes back every hour teaches the human to click yes without reading. When they
say "you can deploy after each fix", record it under *Standing permissions* with its exact
scope. It then covers that action on that target, and nothing next to it: a permission to
push one repository says nothing about another, and a go-ahead given for a draft does not
cover the public version. Only the human grants these; you only write down what they said.

## Words that belong to the human

Text that carries someone's voice (copy, names, anything commemorative or personal) is a
standing Assumed decision. Keep it in one plain data file, mark your drafts as drafts, and
generate everything else from that file. Once the human has edited a line it is theirs:
never rewrite it in passing, and say so when a change of yours would touch it.

## End every session the same way

What was done; what was verified and how; the `assumed` lines to skim; any `needs-human`
line, each with its evidence. The human should be able to act from that message alone.

`REFERENCE.md` has worked examples per tier, good and bad questions, notes per environment,
and the instruction line to add to a project so that any agent reads the ledger first.
