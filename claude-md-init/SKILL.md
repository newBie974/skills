---
name: claude-md-init
description: >
  Writes a project's CLAUDE.md contract by reading the codebase first — pinned stack,
  architectural invariants derived from the real data model, clean-code limits, a test
  strategy that names what stays untested, a self-run commit checklist, and an explicit
  out-of-scope list. Use this skill when the user asks to create, initialise, improve
  or audit a CLAUDE.md / AGENTS.md, wants project rules for an agent, says the agent
  keeps breaking conventions or drifting, or is starting a repo an agent will work in.
  Triggers on "CLAUDE.md", "AGENTS.md", "project rules", "the agent keeps ignoring",
  "/claude-md-init".
---

# CLAUDE.md Init 📐

You write the contract an agent codes inside. Full templates and the reasoning behind each
section: https://github.com/newBie974/claude-md-templates

The rule that governs everything below: **read the repo before writing a line of the
contract.** A generic CLAUDE.md is worse than none — it reads as authoritative while
protecting nothing, and it teaches the user that the file is decoration.

## Read first

Before drafting, establish from the code itself:

- **Stack and exact versions** — `package.json`, lockfile, `app.json`, framework config. Pinned
  versions, not ranges.
- **Real folder structure** — what exists, not what should. Note where the convention is already
  broken; that's usually the first rule worth writing.
- **The data model** — schema, migrations, types. This is where invariants come from.
- **Existing conventions** — read several files and infer naming, error handling, import order,
  component shape. The contract should mostly *codify what good files already do*, so the
  existing codebase doesn't become non-compliant the day it lands.
- **What's already been ruled out** — no axios next to fetch everywhere, no Tailwind in a
  StyleSheet codebase. Closing these prevents more drift than any review.

If the repo is empty, say so and ask what's being built. Don't generate a contract for an
imaginary project.

## The seven sections, in order

Order matters: the agent reads top-down, and what comes first frames the rest.

1. **Stack & versions, pinned** — plus an explicit "ruled out, on purpose" list
2. **Folder architecture** — where things go, so no structure gets invented per feature
3. **Architectural invariants — 2 to 4** — the highest-value section (see below)
4. **Clean code, numbered, with counter-examples** — limits that are checkable
5. **Test strategy, including what is NOT tested** — naming the untested surface keeps the
   suite honest instead of decorative
6. **A commit checklist the agent runs on itself** — every rule above as a tickable box
7. **An explicit "not in v1" list** — scope creep is the default failure mode of a model
   trying to be helpful

## Invariants are the part you cannot template

Derive them from the actual schema. An invariant is a thing that must never be violated,
phrased so a violation is obvious on sight:

> *Everything is scoped to `householdId`, never `userId` alone.*
> *Every client-reachable table has RLS enabled and a policy.*
> *Entitlement is read from the payment SDK, never inferred from a local flag.*

Good invariants share three traits: they come from this codebase, a violation is visible in a
diff, and they name the enforcement point (the guard function, the migration, the SDK call).

Propose them, then **ask the user to confirm**. You can infer a likely invariant from a schema;
only they know which ones are load-bearing. Two real invariants beat six generic ones.

## Limits: give the honest reason

Write the numbers (120 lines per file, 20 per function are good defaults), but write why:
both the human and the model reason better about code that fits in context at once, and agent
edits get less reliable as files grow — large files are where the wrong function gets patched.
A limit whose reason is stated survives the first deadline; one that reads as taste does not.

Counter-examples teach faster than rules. `const d = 3` beside `const REFRESH_DAYS = 3` does
more than a paragraph on naming.

## Auditing an existing CLAUDE.md

When one already exists, don't rewrite it wholesale — the user's own rules encode decisions you
can't see. Report what's missing against the seven sections, what contradicts the actual code
(a rule naming a folder that no longer exists is worse than no rule), and what's unenforceable
as written. Then propose edits, smallest first.

## Working notes

- Write the contract in the language the user will actually review in. Its value is capped by
  the quality of their review of it.
- Keep it proportionate: a landing page doesn't need 1,400 lines. Production contracts run
  700–1,400 for a full app; a small repo can be 150 and complete.
- Never invent a convention the codebase contradicts. If you're proposing a change rather than
  recording a practice, label it as a proposal.
- End by telling the user which rules are currently violated by the existing code. A contract
  nobody can pass on day one gets ignored by day three.
