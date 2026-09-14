# Référence Convex — intégration & migration

Document **générique, réutilisable sur tous les projets**.
- **Partie A — Intégration** : brancher Convex sur un nouveau projet (greenfield).
- **Partie B — Migration** : passer d'un backend Supabase existant à Convex.
- Sections transverses : quand choisir Convex, plan gratuit, capacités/limites, mapping fonctionnel.

Vérifié contre la doc Convex (auth, RN/Expo, crons, storage, actions, http, cascade) — juin 2026.
Exemple d'application concret : `bazar-pei/CONVEX_MIGRATION.md`.

---

## Quand choisir Convex

- Bloqué par la limite **Supabase (2 projets actifs gratuits / compte)**.
- Stack **TypeScript-first** : schéma + fonctions + client typés bout en bout, sans SQL.
- Besoin de **temps réel** sans gérer le cache (remplace React Query).
- Backend = surtout **CRUD + fonctions serveur** (IA, webhooks, crons).

Garder Supabase si : SQL/Postgres standard requis (analytique complexe, extensions pg), **RLS
déclarative**, ou éviter le lock-in propriétaire.

### Plan gratuit — comparaison
| | Supabase Free | Convex Free (Starter) |
|---|---|---|
| Projets | **2 actifs / compte** (plafond dur) | ~**40 déploiements** (≈ 20 projets) |
| DB | 500 MB | 0,5 GB |
| Fonctions | Edge Functions (quotas) | **1M appels / mois** |
| Bande passante / Fichiers | limitée / 1 GB | 1 GB / 1 GB |
| Devs | — | 1-6 |

### Capacités & limites Convex à connaître
- **Lecture bornée par transaction** : ~**16 384 docs / 8 Mio** max par query/mutation → ne jamais
  scanner une grosse table d'un coup : indexer, paginer, ou maintenir des **rollups**.
- **Quota 1M function calls/mois** (gratuit) : les `action` appelant des APIs IA comptent dedans.
- **Pas de SQL ad-hoc** : tout passe par fonctions typées + index (penser ses index dès le schéma).
- **Actions `"use node"`** pour les libs npm/Node (SDK Anthropic…) ; runtime par défaut = `fetch` mais pas tout Node.
- **Lock-in propriétaire** (vs Postgres standard).

---

## Partie A — Intégration (nouveau projet)

### 1. Installer + déploiement dev
```bash
npm i convex
npx convex dev        # crée convex/, génère _generated/, écrit CONVEX_URL + EXPO_PUBLIC_CONVEX_URL dans .env.local
```

### 2. Provider client
```tsx
// React Native / Expo (app/_layout.tsx)
import { ConvexProvider, ConvexReactClient } from 'convex/react'
const convex = new ConvexReactClient(process.env.EXPO_PUBLIC_CONVEX_URL!, { unsavedChangesWarning: false })
// <ConvexProvider client={convex}>{children}</ConvexProvider>
```

### 3. Schéma
```typescript
// convex/schema.ts
import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
export default defineSchema({
  items: defineTable({ name: v.string(), done: v.boolean(), ownerId: v.id('users') }).index('by_owner', ['ownerId']),
})
```

### 4. Query / Mutation + usage client
```typescript
// convex/items.ts
import { query, mutation } from './_generated/server'
import { v } from 'convex/values'
export const list = query({ args: {}, handler: (ctx) => ctx.db.query('items').collect() })
export const add = mutation({ args: { name: v.string() }, handler: (ctx, { name }) =>
  ctx.db.insert('items', { name, done: false, ownerId: /* getAuthUserId(ctx) */ }) })
```
```tsx
import { useQuery, useMutation } from 'convex/react'
import { api } from '@/convex/_generated/api'
const items = useQuery(api.items.list)        // réactif, typé
const add = useMutation(api.items.add)
```

### 5. Auth (`@convex-dev/auth`)
```bash
npm i @convex-dev/auth && npx @convex-dev/auth   # scaffold convex/auth.ts + config
```
`convex/auth.ts` : providers Password (+ reset), Google, Apple. Côté client : `ConvexAuthProvider`
+ `useAuthActions()` (`signIn('password', …)`, `signIn('apple')`…). Autorisation = `getAuthUserId(ctx)`
dans les fonctions (pas de RLS déclarative).

### 6. Briques serveur selon besoin
```typescript
// Action Node (API externe / IA)  — convex/ai.ts
'use node'
import { action } from './_generated/server'
export const summarize = action({ args: {/*…*/}, handler: async (ctx, args) => {/* fetch / SDK */} })

// Cron — convex/crons.ts
import { cronJobs } from 'convex/server'; import { internal } from './_generated/api'
const crons = cronJobs(); crons.interval('poll', { hours: 6 }, internal.ingest.run); export default crons

// Webhook entrant — convex/http.ts
import { httpRouter } from 'convex/server'; import { httpAction } from './_generated/server'
const http = httpRouter()
http.route({ path: '/webhook', method: 'POST', handler: httpAction(async (ctx, req) => {/* valider secret */ return new Response('ok') }) })
export default http

// Storage : ctx.storage.store(blob) dans une action/httpAction ; generateUploadUrl() pour upload client.
```

### 7. Déployer en prod
```bash
npx convex deploy           # déploiement prod ; configurer les env vars serveur via `npx convex env set`
```

---

## Partie B — Migration depuis Supabase

### Mapping des fonctionnalités
**Couvert nativement :** Tables→`defineTable` · Index→`.index()` · Auth (OAuth/password/reset)→Convex Auth ·
Client RN/Expo→`ConvexProvider` · Edge Functions→`action` (`"use node"`) · cron→`crons` · Storage→`ctx.storage` ·
Écritures privilégiées→`internalMutation`/`internalAction` · Webhooks→`httpAction` · Temps réel→natif.

**À refaire en code (pas d'équivalent déclaratif) :**
| Postgres / Supabase | Approche Convex |
|---|---|
| FK + cascade delete | Composant **Triggers** ou cascade manuelle dans la mutation de delete |
| Vues / vues matérialisées | Query, ou **table de rollup** maintenue à l'écriture |
| RLS déclarative | Autorisation **dans le code** (`getAuthUserId`) |
| Upsert + UNIQUE | `query.withIndex(...).unique()` puis `insert`/`patch` |
| Agrégations volumineuses | Rollups incrémentaux, ou composant **Aggregate** |
| Mapping snake_case → camelCase | Disparaît (camelCase TS direct) |

### Playbook (ordonné)
1. **Setup** : `npm i convex @convex-dev/auth` ; `npx convex dev`. Remplacer le provider data
   (ex. `QueryClientProvider`) par `ConvexProvider`. Env `EXPO_PUBLIC_CONVEX_URL`.
2. **Schéma** : `convex/schema.ts` (tables + index, dont l'index d'upsert).
3. **Logique pure** : déplacer les modules TS sans I/O (parsing, validation, calculs) dans `convex/lib/` —
   ils se portent tels quels ; réorienter les tests.
4. **Queries** (lectures ; publique = pas de check auth).
5. **Mutations** (écritures user-scoped + `internalMutation` côté serveur).
6. **Actions** (`"use node"` : APIs externes/IA) + **crons** (planifié).
7. **http.ts** : webhooks (`httpAction`, valider le secret).
8. **Auth** : `convex/auth.ts` (providers) ; brancher l'UI sur `useAuthActions`.
9. **Client** : remplacer les fetchers par `useQuery`/`useMutation` dans les écrans.
10. **Nettoyage** : supprimer `supabase/`, le client supabase, les mappers, React Query, deps
    `@supabase/supabase-js` / `@tanstack/react-query`.

### On garde tel quel (migration)
UI, composants, design system, constantes, **utils purs + tests**, stores locaux (Zustand persistés),
assets. Seules la **couche data** (fetch/SQL → hooks Convex) et l'**auth** changent.

## Liens
- Docs : https://docs.convex.dev · Auth : https://docs.convex.dev/auth/convex-auth
- Quickstart RN : https://docs.convex.dev/quickstart/react-native
- Triggers (cascade) : https://stack.convex.dev/triggers · Aggregate : https://www.convex.dev/components/aggregate
