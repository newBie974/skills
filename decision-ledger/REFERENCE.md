# Decision Ledger — reference

## Contents

1. Why a file, and why this file
2. Tiers, with examples
3. Questions: good and bad
4. Per environment
5. Multi-agent work
6. Making any agent read the ledger
7. The script
8. Anti-patterns
9. Known gaps
10. Field notes

## 1. Why a file, and why this file

The three costs being traded:

- **Human latency.** Minutes when they are at the keyboard, hours or days when they are
  not. It dominates everything else on a long task.
- **Human attention.** Each question is a context switch. Five scattered questions cost far
  more than five questions in one message with the evidence under each.
- **Rework.** The price of a wrong assumption is the time to redo it, multiplied by how
  likely it was wrong.

So: ask only when (chance of being wrong × cost of redoing) is higher than the cost of
asking. For anything reversible in minutes, assuming wins almost every time, provided the
assumption is visible. For anything irreversible the cost of being wrong has no ceiling,
so it is always gated, however confident you are.

Why Markdown at the project root rather than an agent's own memory or a database:

- Every model and every tool can read and edit it, including the human in a text editor
  or on a phone through the repository's web page.
- It is versioned with the work it describes, so a decision and the commit that applied it
  travel together.
- It survives context summarisation, a new session, and a switch of agent or vendor.
- A script can read it, so it can gate a pipeline.

## 2. Tiers, with examples

| Tier | Software | Content | Release |
|---|---|---|---|
| Free | module layout, variable names, which test runner flag | paragraph order in a draft | name of the build folder |
| Assumed | scope of a refactor, a default value users will see, dropping a rarely used option, "good enough" for a visual | tone, title, which facts make the cut, how a sensitive subject is worded | wording of a README, what the share image shows |
| Gated | deleting data, a migration that cannot be rolled back, adding a paid service, installing software on the machine | naming a living person, quoting someone's private words, reusing someone's image or text | deploy, push, making a repository public, choosing a licence, submitting to a third party, sending any message |

Borderline cases that came up in practice:

- **Claiming something on a public page** ("open source", "verified", "official") is Gated
  when the claim creates an obligation or could be false. A project was about to say "open
  source" with no licence file in the repository; the right move was to publish the neutral
  wording, then ask which licence.
- **Widening a human's decision.** They approved "licence the code, keep my personal texts
  reserved"; reserving the *other* texts as well went beyond it. It was reversible, so it
  was taken as Assumed, and flagged in the report as a choice made beyond what was
  approved. That is the minimum: never let a widened scope pass as the original one.
- **A recurring gate.** Deploy-then-push after every fix was asked once, then recorded as a
  standing permission for that repository. Asking it fifty times would have trained the
  human to stop reading.
- **Downloads.** Fetching open data from a public API is usually Free or Assumed. Installing
  a browser binary or a modelling program is Gated: it changes the machine.

## 3. Questions: good and bad

Bad — needs the whole conversation to be understood, no recommendation, no evidence:

> Should I go with option B for the pages?

Good — stands alone, recommends, shows, says what each answer changes:

> The repository has no licence file, so the site currently says "the code is public", not
> "open source". I recommend MIT for the code, with your personal texts excluded and marked
> all rights reserved, so nobody can reuse them. Should I add that licence and change the
> wording on the site to "open source"?

Bad — asks permission to keep working:

> I have finished the first part. Do you want me to continue?

Good — nothing to ask, so nothing is asked; the report lists what was assumed.

Bad — five questions spread over five messages. Good — one message, at most three
questions, most consequential first, each answerable with one word.

When the answer is a matter of looking, **send the picture with the question**: two
captures side by side, a preview map, the paragraph before and after. When it is a matter
of facts the agent could not confirm, send **the list of uncertainties**, not a request to
"review the text".

## 4. Per environment

| Environment | How a question reaches the human | What to do |
|---|---|---|
| Interactive chat with a question tool | a dialog; earlier text may be hidden behind it | keep each question self-contained; still write the ledger line |
| Interactive chat, no tool | the last paragraph of the message | end with the question alone in its paragraph |
| Background or long-running session | the final report, read later | do not stop on Assumed decisions; park Gated ones and finish the rest |
| CI, cron, scheduled run | nobody | `needs-human` plus `ledger.py status` as the last step, so the job fails visibly with exit code 3 |
| Subagent of an orchestrator | not at all | return open questions in the result; never write the ledger |
| Remote or phone follow-up | notifications and the repository page | put the evidence in the repository or send the file, since the human cannot open a local path |

A human away from the keyboard can still answer through the repository: editing
`DECISIONS.md` on its web page is enough. Say so in the report when that is the realistic
channel.

## 5. Multi-agent work

- Give every subagent a field for it in its result, for example `open_questions` and
  `assumptions`, each with the evidence. Subagents invent answers when they have no place
  to put a doubt.
- The orchestrator is the only writer of the ledger. Two agents appending to the same
  Markdown table at once will lose a line.
- Merge before asking: ten subagents raising the same doubt is one question.
- A verifier pass is a good source of Assumed lines: "removed, could not confirm with a
  second source" belongs in front of the human as a list, with the item they are best
  placed to judge at the top.
- The tiers apply to subagents too. State in their prompt what they must not do without a
  yes (no push, no download, no message sent), because they did not hear the conversation.

## 6. Making any agent read the ledger

Add one line to whatever file the project uses for agent instructions (`CLAUDE.md`,
`AGENTS.md`, or the equivalent):

```
Read DECISIONS.md before starting. Record there what you assume and what needs a human;
never act on a line whose status is needs-human.
```

That is what makes the pattern portable: the next agent does not need this skill installed
to respect decisions already taken.

## 7. The script

```bash
python3 scripts/ledger.py init
python3 scripts/ledger.py add --decision "Extent of the world" --chosen "600 m around the church" \
    --evidence captures/preview.png --undo "rerun the builder with --width"
python3 scripts/ledger.py add --decision "Deploy to the public URL" --status needs-human \
    --evidence "build passes, 49/49 checks"
python3 scripts/ledger.py status            # exit 3 while something needs a human
python3 scripts/ledger.py status --strict   # exit 3 while anything is still only assumed
python3 scripts/ledger.py set D2 --status confirmed --chosen "yes"
python3 scripts/ledger.py permit --action "deploy after checks pass" --scope "this repository, production URL"
python3 scripts/ledger.py --file docs/DECISIONS.md list    # --file goes before the command
```

Python 3 standard library only. Ids are matched case-insensitively. A `|` inside a cell is
escaped for you. The script only understands the two tables of the template; anything else
in the file is left untouched.

Verified: every command above was run on a fresh ledger, including the error paths (no
file, unknown id, invalid status) and the three exit codes.

## 8. Anti-patterns

- Logging Free decisions. The human stops reading the file.
- A `needs-human` line with no evidence and no recommendation.
- Stopping all work because one branch is gated.
- Treating an answer to one question as covering the next one ("you said yes to the
  staging deploy").
- Re-asking an Assumed decision every turn until the human gives in.
- Deleting settled lines. The history is why the file can be trusted; let it grow, or move
  old lines under a "Settled" heading by hand.
- Putting secrets or personal details in the ledger. It is committed with the code.

## 9. Known gaps

- The pattern comes from one long project (several days, hundreds of turns, three
  multi-agent runs). It has not been tried with several humans answering the same ledger,
  nor with two orchestrators at once.
- There is no locking: concurrent writers can lose a line. The rule "only the orchestrator
  writes" is a convention, not an enforcement.
- `ledger.py` was run on macOS with Python 3.11 only.
- No measurement of how much human time the pattern saves; the claim rests on the
  arithmetic in section 1 and on the experience of that one project.
- Nothing forces an agent to read the file. The instruction line in section 6 is the only
  safeguard for agents that do not have this skill.

## 10. Field notes

When using this skill teaches you something that is not written here (a tier that was
wrong in practice, a question format that got a fast answer, an environment where a
transport failed), append it below with the date and the context, in two or three lines.
This file is meant to grow.
