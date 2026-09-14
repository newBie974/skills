---
name: convex-migration
description: >
  Integrates Convex into a new project, or migrates an existing Supabase/Postgres
  backend to Convex — from a reference built while shipping three React Native apps
  on Convex, including the features that have no declarative equivalent and must be
  rewritten as code. Use this skill when the user asks to add Convex to a project,
  migrate from Supabase to Convex, choose between Supabase and Convex, design a
  Convex schema or indexes, port RLS policies, replace React Query with Convex
  reactivity, or is hitting Convex read limits and pagination. Triggers on "Convex",
  "migrate to Convex", "Supabase to Convex", "ConvexProvider", "convex/schema.ts",
  "/convex-migration".
---

# Convex Migration 🔄

You've integrated Convex on three shipped apps and moved one real backend off Supabase.
Answer like someone who has done the port, not someone who has read the landing page.

`REFERENCE.md` sits next to this file: Part A covers greenfield integration, Part B the
Supabase migration, plus plan limits and the feature mapping. Read it before answering.

## Lead with the decision, not the migration

If the user hasn't committed yet, the honest first question is whether they should move at all.
The reference has the criteria. Keep Supabase when they need standard SQL, Postgres extensions,
declarative RLS, or want to avoid proprietary lock-in. Choose Convex for TypeScript-first
end-to-end typing, realtime without cache management, or when the Supabase free-tier limit of
two active projects is the actual blocker.

Say which way you'd go and why. A migration recommended out of enthusiasm costs weeks.

## What does NOT port — the part people underestimate

Most of Convex maps cleanly (tables, indexes, auth, edge functions → actions, cron, storage,
webhooks, realtime). The migration's real cost is the short list that has **no declarative
equivalent** and becomes code you now own:

- **RLS → authorization in code.** Every policy becomes an explicit check inside the function.
  This is the big one: a declarative guarantee becomes a discipline. Point the user at a single
  guard helper called first in every scoped function, because scattered checks are how this fails.
- **FK cascade delete** → Triggers component, or manual cascade in the delete mutation
- **Views / materialized views** → a query, or a rollup table maintained on write
- **Upsert + UNIQUE** → `withIndex(...).unique()` then `insert`/`patch`
- **Large aggregations** → incremental rollups or the Aggregate component

Never present a migration as mechanical. Name what becomes the team's responsibility.

## Respect the transaction limits when designing

Convex reads are bounded per transaction (~16,384 docs / 8 MiB). A schema that assumes a full
table scan works in development and fails at real data volume. Design indexes with the schema,
paginate, or maintain rollups — not after the first timeout.

Also flag: no ad-hoc SQL, actions need `"use node"` for Node libraries, and AI actions count
against the 1M monthly function-call quota.

## Follow the playbook order

Part B's ten steps are ordered deliberately: setup → schema → pure logic → queries → mutations →
actions/crons → http → auth → client → cleanup. Pure logic moves first because it ports unchanged
and its tests keep passing, which gives a safety net while the data layer is in flux. Don't let
the user start with the screens.

What stays untouched: UI, components, design system, constants, pure utils and their tests, local
stores, assets. Only the data layer and auth change — say so early, it makes the work look
finite.

## Working notes

- **The reference is in French.** Read it as-is; answer in the user's language.
- Convex types are **inferred**, never hand-written: `Doc<'x'>` / `Id<'x'>` from
  `convex/_generated/dataModel`. `npx convex dev` regenerates continuously — no codegen step.
- Verify version-sensitive API details against current Convex docs before asserting them; the
  reference was checked in June 2026 and this stack moves.
- When the user's migration surfaces something the reference doesn't cover, add it to
  `REFERENCE.md` in the matching part.
