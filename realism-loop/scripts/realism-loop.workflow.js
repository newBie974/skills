export const meta = {
  name: 'realism-loop',
  description: 'Raise a 3D web scene to a stated visual bar: critics judge captures, file owners fix, a verifier proves it on before/after pairs',
  whenToUse: 'After the bar, the round budget, the frozen viewpoints and the ownership map are agreed (see the realism-loop skill). Optional accelerator: the same loop runs with one agent from REFERENCE.md.',
  phases: [
    { title: 'Baseline', detail: 'check the machine and the ownership map, shoot round 0, validate every viewpoint' },
    { title: 'Critique', detail: 'independent critics read the captures against the written reference' },
    { title: 'Fix', detail: 'one owner per set of files; light first and alone; one live instance at a time' },
    { title: 'Verify', detail: 'build, checks, re-shoot, before/after pairs, one verdict per defect' },
  ],
}

// ---------------------------------------------------------------- arguments
// Pass real JSON values, not a string. Example:
// { "project": "/abs/path/to/game", "skill": "/abs/path/to/realism-loop", "url": "http://localhost:5173/?auto",
//   "see": "served by `npx vite preview --port 5173` (no hot reload); rebuild with `npm run build` after an edit",
//   "bar": "from the must views, nothing reads as a scale model at first glance", "rounds": 2,
//   "owners": [ { "key": "light", "first": true, "files": ["src/world/sky.js"], "scope": "tone mapping, sun, sky, shadows" }, ... ],
//   "shared": ["src/main.js"], "views": "realism/views.json", "reference": "docs/visual-reference.md",
//   "budget": { "triangles": 3000000, "calls": 800, "fps_min": 45 }, "build": "npm run build", "test": "npm test",
//   "lenses": ["first glance and whole picture", "close-up: materials, contact, scale"],
//   "must_views": ["main-street-eye", "landmark-front"], "parallel_owners": 1, "top": 6,
//   "context": "x = east, z = south, metres. Never invent relief or weather the place does not have." }
// Required: project, skill, url, see, bar, owners. Everything else has a default.
const A = args || {}
const need = (k) => { if (A[k] == null || A[k] === '') throw new Error(`realism-loop: args.${k} is required (see the comment at the top of the script)`) }
for (const k of ['project', 'skill', 'url', 'see', 'bar', 'owners']) need(k)
if (!Array.isArray(A.owners) || !A.owners.length) throw new Error('realism-loop: args.owners must be a non-empty array of { key, files, scope }')
const CATEGORIES = ['bug', 'light', 'ground', 'scale', 'contact', 'silhouette', 'place', 'material', 'repetition', 'seam', 'lod']
const ORCH = 'orchestrator'
const OWNERS = A.owners.map((o) => ({ ...o, categories: o.categories || [] }))
const KEYS = OWNERS.map((o) => o.key)
if (new Set(KEYS).size !== KEYS.length || KEYS.includes(ORCH) || KEYS.some((k) => !/^[a-z0-9][a-z0-9-]*$/.test(String(k)))) throw new Error('realism-loop: owner keys must be unique, lowercase, and not "orchestrator"')
for (const o of OWNERS) if (!Array.isArray(o.files) || !o.files.length) throw new Error(`realism-loop: owner "${o.key}" needs a "files" array`)
const ROUNDS = Math.max(1, A.rounds || 2)
const TOP = A.top || 6
const PAR = Math.max(1, A.parallel_owners || 1)
const MUST = Array.isArray(A.must_views) ? A.must_views : []        // same names as the views flagged "must" in the viewpoints file
const LENSES = Array.isArray(A.lenses) && A.lenses.length ? A.lenses : [
  'FIRST GLANCE AND WHOLE PICTURE: light, colour, ground, scale, density, silhouettes, distance. What betrays the fake in ten seconds.',
  'CLOSE-UP: materials, contact with the ground, openings, texture scale, repetition, seams. What betrays the fake at two metres.',
]
const VIEWS = A.views || 'realism/views.json'
const REF = A.reference || 'docs/visual-reference.md'
const BUDGET = A.budget || {}
const OUT = A.out || 'captures/realism'
const S = `${A.skill}/scripts`

// ---------------------------------------------------------------- what every agent is told
const COMMON = `
PROJECT: ${A.project}
THE BAR (agreed with the human, do not raise or lower it): ${A.bar}
HOW TO SEE THE SCENE: ${A.see}
URL: ${A.url}
WRITTEN REFERENCE OF THE REAL PLACE: ${REF} (text only; "observed" and "inferred" are marked: trust them accordingly)
FROZEN VIEWPOINTS: ${VIEWS} (the same frames every round; views flagged "must" are the ones the bar is judged on)
${A.context ? 'CONTEXT: ' + A.context + '\n' : ''}
OWNERSHIP (strict: several agents share this folder and nothing is committed between them):
${OWNERS.map((o) => `- ${o.key}${o.first ? ' (works first, alone)' : ''}: ${o.files.join(', ')} — ${o.scope || ''}`).join('\n')}
- ${ORCH}: ${(A.shared || []).join(', ') || 'every file not listed above'} — shared files, nobody else edits them

MACHINE LOAD (the human works on this machine): one live 3D instance at a time, for everybody. Before opening the scene in any
browser, run \`node ${S}/loadguard.mjs lock --who <your label>\`; close the page as soon as you have looked; then
\`node ${S}/loadguard.mjs unlock --who <your label>\`. \`node ${S}/shots.mjs\` takes and frees that lock by itself: prefer it.
Viewport 1280x720 at most. Never leave a page open while you think or edit. If \`node ${S}/loadguard.mjs check\` says BUSY, stop and say so.

HONESTY: nothing is "fixed" or "done" until you have seen it in a capture, and you name that capture. What you changed but did not
see goes under not_seen. What is still wrong goes under still_imperfect. A short true report beats a long flattering one.

Your full role instructions are in ${A.skill}/REFERENCE.md, section 3 (role prompts). Read your role there before starting.`

const viewVerdict = { type: 'string', enum: ['below', 'near', 'at'] }
const defectProps = {
  view: { type: 'string', description: 'name of the viewpoint, as in the viewpoints file' },
  category: { type: 'string', enum: CATEGORIES },
  severity: { type: 'integer', minimum: 1, maximum: 3, description: '3 = breaks the picture at first glance, or a visible bug; 2 = clear on a second look; 1 = finish' },
  what: { type: 'string', description: 'what is seen and where in the frame: ONE thing that ONE owner can fix' },
  why: { type: 'string', description: 'why it does not read as real; what the reference says instead' },
  owner: { type: 'string', enum: [...KEYS, '?'], description: 'owner key, or ? when unsure' },
  hint: { type: 'string', description: 'a guess at the cause; you have not read the code' },
}
const CRITIQUE = {
  type: 'object',
  properties: {
    views: { type: 'array', items: { type: 'object', properties: { view: { type: 'string' }, verdict: viewVerdict, first_tell: { type: 'string', description: 'the single thing that says "not real" in ten seconds, or "none"' } }, required: ['view', 'verdict', 'first_tell'] } },
    defects: { type: 'array', items: { type: 'object', properties: defectProps, required: ['view', 'category', 'severity', 'what', 'why', 'owner'] } },
    holds: { type: 'array', items: { type: 'string' }, description: 'what already reads as real and must not be touched' },
    not_judged: { type: 'array', items: { type: 'string' }, description: 'what stills cannot show, what was hidden, which extra viewpoint would help' },
    overall: { type: 'string' },
  },
  required: ['views', 'defects', 'not_judged', 'overall'],
}
const OWNER_REPORT = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    files_changed: { type: 'array', items: { type: 'string' } },
    seen_on_screen: { type: 'array', items: { type: 'string' }, description: 'capture file + what it shows, one line each' },
    defects: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, claim: { type: 'string', enum: ['fixed', 'partly', 'not-fixed', 'not-reproduced', 'not-mine'] }, note: { type: 'string' } }, required: ['id', 'claim'] } },
    requests_handled: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: ['done', 'declined'] }, note: { type: 'string' } }, required: ['id', 'status'] } },
    still_imperfect: { type: 'array', items: { type: 'string' } },
    not_seen: { type: 'array', items: { type: 'string' }, description: 'changed but not verified on screen, and why' },
    requests: { type: 'array', items: { type: 'object', properties: { to: { type: 'string', enum: [...KEYS, ORCH] }, text: { type: 'string' }, defect: { type: 'string' } }, required: ['to', 'text'] } },
    cost: { type: 'object', properties: { where: { type: 'string' }, triangles_before: { type: 'number' }, triangles_after: { type: 'number' }, calls_before: { type: 'number' }, calls_after: { type: 'number' } } },
    questions_for_human: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'files_changed', 'seen_on_screen', 'defects', 'still_imperfect', 'not_seen'],
}
const measures = { type: 'object', properties: { triangles_max: { type: 'number' }, calls_max: { type: 'number' }, fps: { type: 'number' }, fps_valid: { type: 'boolean' }, errors: { type: 'integer' }, build_ok: { type: 'boolean' }, tests_ok: { type: 'boolean' } } }
const BASELINE = {
  type: 'object',
  properties: {
    ok: { type: 'boolean', description: 'false when the loop must not start: machine busy, page not loading, ownership clash' },
    blocker: { type: 'string' },
    views: { type: 'array', items: { type: 'object', properties: { view: { type: 'string' }, frames_subject: { type: 'boolean' }, note: { type: 'string' } }, required: ['view', 'frames_subject'] } },
    measures,
    sheet: { type: 'string', description: 'path of the round-0 contact sheet' },
    notes: { type: 'array', items: { type: 'string' } },
    questions_for_human: { type: 'array', items: { type: 'string' } },
  },
  required: ['ok', 'views'],
}
const VERDICT = {
  type: 'object',
  properties: {
    evidence: { type: 'string', description: 'path of the before/after pair sheet' },
    verdicts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['fixed', 'partly', 'not-fixed', 'not-reproduced', 'overcorrected', 'regressed', 'wontfix'] }, seen: { type: 'string', description: 'the pair or capture that shows it; required for fixed and partly' }, note: { type: 'string' }, severity: { type: 'integer', minimum: 1, maximum: 3, description: 'optional, for a defect that stays open: the severity of what is left (a first-glance defect that is now a second-look one: 2)' } }, required: ['id', 'verdict'] } },
    new_defects: { type: 'array', items: { type: 'object', properties: defectProps, required: ['view', 'category', 'severity', 'what', 'owner'] } },
    views: { type: 'array', items: { type: 'object', properties: { view: { type: 'string' }, verdict: viewVerdict }, required: ['view', 'verdict'] } },
    bar_reached: { type: 'boolean' },
    measures,
    not_verified: { type: 'array', items: { type: 'string' } },
    questions_for_human: { type: 'array', items: { type: 'string' } },
  },
  required: ['evidence', 'verdicts', 'views', 'bar_reached', 'measures', 'not_verified'],
}

// ---------------------------------------------------------------- the ledger (same rules as scripts/ledger.py)
const ledger = { defects: [], requests: [], rounds: [] }
const questions = []
const route = (owner, category) => {
  if (KEYS.includes(owner)) return owner
  const o = OWNERS.find((x) => x.categories.includes(category))
  return o ? o.key : ORCH
}
const rank = (a, b) => (b.severity - a.severity) || (CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)) || (b.critics.length - a.critics.length) || (a.id < b.id ? -1 : 1)
const open = () => ledger.defects.filter((d) => d.status === 'open')
function takeIn(round, lists) {
  let added = 0, merged = 0, n = 0
  lists.forEach((defects, ci) => {
    for (const d of defects || []) {
      const owner = route(d.owner, d.category)
      const who = `r${round}c${ci + 1}`           // one critic listing two defects of one kind on one frame means two things: not merged
      const same = ledger.defects.find((x) => x.status === 'open' && x.view === d.view && x.category === d.category && x.owner === owner && !(x.round === round && x.critics.includes(who)))
      if (same) {                                   // an open defect seen again, or seen by two critics: one entry, not two
        if (!same.critics.includes(who)) same.critics.push(who)
        same.severity = Math.max(same.severity, d.severity)
        if (same.round === round) same.what += ` / ${d.what}`
        merged++
      } else {
        ledger.defects.push({ id: `R${round}-${String(++n).padStart(2, '0')}`, round, view: d.view, category: d.category, severity: d.severity, what: d.what, why: d.why || '', owner, hint: d.hint || '', critics: [`r${round}c${ci + 1}`], status: 'open', targeted: [], history: [] })
        added++
      }
    }
  })
  return { added, merged }
}
function decide(round, v) {
  const m = v.measures || {}, guard = []
  if (m.build_ok === false) guard.push('the build fails')
  if (m.tests_ok === false) guard.push("the project's own checks fail")
  if (m.errors) guard.push(`${m.errors} page error(s)`)
  if (BUDGET.triangles && m.triangles_max > BUDGET.triangles) guard.push(`${m.triangles_max} triangles on the heaviest view, budget ${BUDGET.triangles}`)
  if (BUDGET.calls && m.calls_max > BUDGET.calls) guard.push(`${m.calls_max} draw calls on the heaviest view, budget ${BUDGET.calls}`)
  if (BUDGET.fps_min && m.fps_valid && m.fps < BUDGET.fps_min) guard.push(`${m.fps} frames/s measured alone, floor ${BUDGET.fps_min}`)
  const grave = open().filter((d) => d.severity === 3), last = round >= ROUNDS
  const r = ledger.rounds[ledger.rounds.length - 1]
  if (guard.length) return { code: 'repair', stop: last, why: 'REPAIR FIRST: ' + guard.join('; ') }
  const below = (v.views || []).filter((x) => x.verdict === 'below' && MUST.includes(x.view))
  if (!grave.length && !below.length && v.bar_reached) return { code: 'bar', stop: true, why: `bar reached: no open first-glance defect, ${open().length} finishing defect(s) remain listed` }
  if (last) return { code: 'budget', stop: true, why: `round budget spent (${ROUNDS}): ${grave.length} first-glance defect(s) and ${open().length - grave.length} lesser one(s) remain` }
  const got = (r.counts_targeted.fixed || 0) + 0.5 * (r.counts_targeted.partly || 0)
  if (!r.targeted.length || got / r.targeted.length < 0.2) return { code: 'dry', stop: true, why: `dry round: ${got} of ${r.targeted.length} targeted defects seen fixed; another identical round will not help` }
  return { code: 'continue', stop: false, why: `${got} of ${r.targeted.length} targeted defects seen fixed, ${grave.length} first-glance defect(s) still open` }
}

// ---------------------------------------------------------------- baseline
phase('Baseline')
const base = await agent(`${COMMON}

YOU ARE THE VERIFIER, preparing round 0. You modify no source file.
1. \`node ${S}/loadguard.mjs check\`. If it says BUSY, return ok=false with the numbers as blocker.
2. Write the ownership map above to realism/owners.json if that file is missing, then \`python3 ${S}/ledger.py owners --owners realism/owners.json --root ${A.project}\`. A CLASH is a blocker.
3. From ${A.project}: \`node ${S}/shots.mjs '${A.url}' --views ${VIEWS} --round 0 --out ${OUT} --who verifier --fps 5\`, then \`python3 ${S}/pairs.py ${OUT}/round-0\`.
4. OPEN the contact sheet and each capture. For every view say whether it frames its "subject": not blocked by an object, not inside a volume, not blank. A blocked view makes every later round blind there: say which and propose a camera position (you may fix ${VIEWS} yourself and re-shoot round 0; report the change).
5. Report triangles and draw calls of the heaviest view, the frame rate and whether it is valid, page errors${A.build ? `, and whether \`${A.build}\` passes` : ''}${A.test ? `, and whether \`${A.test}\` passes` : ''}.`,
  { label: 'baseline', phase: 'Baseline', schema: BASELINE })
if (!base || !base.ok) {
  return { decision: 'not started', why: base ? base.blocker || 'the baseline could not be taken' : 'the baseline agent returned nothing', baseline: base, questions_for_human: base?.questions_for_human || [] }
}
const blind = base.views.filter((v) => !v.frames_subject).map((v) => v.view)
if (blind.length) log(`Viewpoints that do not frame their subject (the loop is blind there until fixed): ${blind.join(', ')}`)
questions.push(...(base.questions_for_human || []))
log(`Baseline: ${base.views.length} views, heaviest ${base.measures?.triangles_max ?? '?'} triangles, ${base.measures?.calls_max ?? '?'} draw calls`)

// ---------------------------------------------------------------- rounds
let decision = null
for (let round = 1; round <= ROUNDS; round++) {
  const before = round - 1

  phase('Critique')
  const crits = (await parallel(LENSES.map((lens, i) => () => agent(`${COMMON}

YOU ARE A CRITIC, not a builder: you modify no file and you do not open the scene. Round ${round}. Your lens: ${lens}

Judge the captures of round ${before}: ${OUT}/round-${before}/*.jpg, with ${OUT}/round-${before}/manifest.json for the numbers
(share of clipped white and pure black per frame, triangles). Read ${REF} first. Do NOT read source code, commit messages or
owners' reports: you judge the picture, not the intention. Fill ${A.skill}/assets/critique-sheet.template.md in your head for each
view, in its order: first glance before detail, then the reference, then every category.
Return every defect worst first. One defect = one thing one owner can fix: split "the doors and the bench" in two. Give each the
owner key from the ownership list, or "?" . No indulgence: if it still reads as a scale model, say so and say what tells you.
No padding either: a view that is at the bar gets verdict "at" and no invented defects.`,
    { label: `critic:${round}.${i + 1}`, phase: 'Critique', schema: CRITIQUE })))).filter(Boolean)
  if (!crits.length) { decision = { code: 'blocked', stop: true, why: `round ${round}: no critic returned` }; break }
  const { added, merged } = takeIn(round, crits.map((c) => c.defects))
  const stray = ledger.defects.filter((d) => d.round === round && d.owner === ORCH)
  log(`Round ${round}: ${added} new defect(s), ${merged} merged with an open one; ${open().filter((d) => d.severity === 3).length} at first-glance level` + (stray.length ? `; ${stray.length} with no owner (left to the orchestrator)` : ''))

  phase('Fix')
  const work = new Map()
  let left = 0
  for (const key of KEYS) {
    const mine = open().filter((d) => d.owner === key).sort(rank)
    mine.slice(0, TOP).forEach((d) => d.targeted.push(round))
    left += Math.max(0, mine.length - TOP)
    work.set(key, mine.slice(0, TOP))
  }
  if (left) log(`${left} lower-ranked defect(s) wait for a later round (top ${TOP} per owner); they stay open`)
  const reports = []
  const runOwner = (o) => {
    const mine = work.get(o.key)
    const asks = ledger.requests.filter((q) => q.to === o.key && q.status === 'open')
    if (!mine.length && !asks.length) return Promise.resolve(null)
    const frozen = reports.filter((r) => OWNERS.find((x) => x.key === r.key)?.first).map((r) => `- ${r.key}: ${r.summary}`).join('\n')
    return agent(`${COMMON}

YOU ARE THE OWNER "${o.key}". You may create and modify ONLY: ${o.files.join(', ')}. Round ${round}.
${o.brief ? 'YOUR BRIEF: ' + o.brief + '\n' : ''}${frozen ? 'LIGHT AND OUTPUT ARE FROZEN for this round by the owner who went first; tune your colours against them:\n' + frozen + '\n' : ''}
Defects that are yours, worst first (JSON). The captures they were seen on are in ${OUT}/round-${before}/:
${JSON.stringify(mine.map(({ id, view, category, severity, what, why, hint }) => ({ id, view, category, severity, what, why, hint })), null, 1)}
${asks.length ? '\nRequests from other owners for your files:\n' + asks.map((q) => `- ${q.id} from ${q.from}: ${q.text}${q.defect ? ' (serves ' + q.defect + ')' : ''}`).join('\n') + '\n' : ''}
For each: look at it first (\`node ${S}/shots.mjs '${A.url}' --views ${VIEWS} --round ${round}-wip-${o.key} --out ${OUT} --who ${o.key}\`,
then open the picture), fix the cause and not its symptom, shoot again, compare with \`python3 ${S}/pairs.py ${OUT}/round-${before} ${OUT}/round-${round}-wip-${o.key}\`.
Check the opposite defect each time (too green becomes too grey, too empty becomes cluttered, too dark becomes washed out).
If the page is broken by a file that is not yours, wait a minute and reload; do not repair it; report it.
If you need a change outside your files, do not make it: add a request with the owner key it goes to.
Anything solid you add must also be solid for the player (collision), in the project's own way.
Report triangles and draw calls before and after on the heaviest view you touched${BUDGET.triangles ? ` (budget for the whole scene: ${BUDGET.triangles} triangles${BUDGET.calls ? `, ${BUDGET.calls} draw calls` : ''})` : ''}.`,
      { label: `fix:${round}:${o.key}`, phase: 'Fix', schema: OWNER_REPORT }).then((r) => {
      if (!r) return null
      const rep = { key: o.key, round, ...r }
      reports.push(rep)
      for (const h of r.requests_handled || []) { const q = ledger.requests.find((x) => x.id === h.id); if (q) { q.status = h.status; q.note = h.note || '' } }
      for (const q of r.requests || []) ledger.requests.push({ id: `Q${ledger.requests.length + 1}`, round, from: o.key, to: q.to, text: q.text, defect: q.defect || '', status: 'open', note: '' })
      questions.push(...(r.questions_for_human || []).map((t) => `[${o.key}] ${t}`))
      return rep
    })
  }
  // owners flagged "first" (light, tone mapping) work alone and in turn: everybody else's colours are judged through them
  for (const o of OWNERS.filter((x) => x.first)) await runOwner(o)
  const rest = OWNERS.filter((x) => !x.first)
  for (let i = 0; i < rest.length; i += PAR) await parallel(rest.slice(i, i + PAR).map((o) => () => runOwner(o)))
  // a request made to an owner who had already worked this round would wait a whole round: give those owners a short second turn
  const late = OWNERS.filter((o) => ledger.requests.some((q) => q.to === o.key && q.status === 'open' && q.round === round))
  for (let i = 0; i < late.length; i += PAR) await parallel(late.slice(i, i + PAR).map((o) => () => { work.set(o.key, []); return runOwner(o) }))
  const pendingOrch = ledger.requests.filter((q) => q.to === ORCH && q.status === 'open')
  if (pendingOrch.length) log(`${pendingOrch.length} request(s) to the orchestrator (shared files) are open: they are in the result`)

  phase('Verify')
  const targeted = ledger.defects.filter((d) => d.targeted.includes(round))
  const v = await agent(`${COMMON}

YOU ARE THE VERIFIER of round ${round}. You modify no source file. You trust no owner's claim: only what the pairs show.
1. ${A.build ? `Run \`${A.build}\`: build_ok.` : 'There is no build step: leave build_ok out.'} ${A.test ? `Run \`${A.test}\`: tests_ok.` : "There is no check command: leave tests_ok out and say under not_verified that nothing but the pictures guards the game's behaviour."}
2. \`node ${S}/shots.mjs '${A.url}' --views ${VIEWS} --round ${round} --out ${OUT} --who verifier --fps 5\` (alone: no other live instance, or the frame rate means nothing).
3. \`python3 ${S}/pairs.py ${OUT}/round-${before} ${OUT}/round-${round}${BUDGET.triangles ? ' --budget-triangles ' + BUDGET.triangles : ''}${BUDGET.calls ? ' --budget-calls ' + BUDGET.calls : ''}\` and OPEN the result.
4. One verdict per targeted defect below, from the pair of its view. "fixed" and "partly" need "seen" (which pair). On "partly", give
   "severity": how grave what is left is (it replaces the old one; a first-glance defect left at 3 keeps the bar closed). Look for the opposite
   defect: a fix that swung too far is "overcorrected". Something that was right in round ${before} and is wrong now is a new defect.
5. Verdict per view (below / near / at the bar) and bar_reached. Measures from the manifest: triangles and draw calls of the heaviest
   view, frame rate and whether it is valid, page errors.
6. not_verified: everything this round could not show (motion, flicker, pops, feel, a device, a view that was blocked).

Targeted defects (JSON):
${JSON.stringify(targeted.map(({ id, view, category, severity, what, owner }) => ({ id, view, category, severity, what, owner })), null, 1)}

What the owners claim (to check, not to believe):
${JSON.stringify(reports.map((r) => ({ owner: r.key, claims: r.defects, not_seen: r.not_seen, cost: r.cost })), null, 1)}`,
    { label: `verify:${round}`, phase: 'Verify', schema: VERDICT })
  if (!v) { decision = { code: 'blocked', stop: true, why: `round ${round}: the verifier returned nothing; nothing of this round is proven` }; break }

  const counts = {}, tcounts = {}                      // tcounts: targeted defects only, which is what the stop rules count
  const tids = new Set(targeted.map((d) => d.id))
  const byId = new Map(ledger.defects.map((d) => [d.id, d]))
  for (const x of v.verdicts) {
    const d = byId.get(x.id)
    if (!d) continue
    let verdict = x.verdict
    if ((verdict === 'fixed' || verdict === 'partly') && !x.seen) verdict = 'not-fixed'      // not seen is not fixed
    d.history.push({ round, verdict, seen: x.seen || '', note: x.note || '' })
    if ([1, 2, 3].includes(x.severity)) d.severity = x.severity                               // what is left of a defect that stays open
    d.status = ['fixed', 'not-reproduced', 'wontfix'].includes(verdict) ? 'closed' : 'open'
    counts[verdict] = (counts[verdict] || 0) + 1
    if (tids.has(d.id)) tcounts[verdict] = (tcounts[verdict] || 0) + 1
  }
  const judged = new Set(v.verdicts.map((x) => x.id))
  const unjudged = targeted.filter((d) => !judged.has(d.id))
  for (const d of unjudged) d.history.push({ round, verdict: 'not-fixed', seen: '', note: 'no verdict from the verifier' })
  let nv = 0
  for (const d of v.new_defects || []) ledger.defects.push({ id: `R${round}v-${String(++nv).padStart(2, '0')}`, round, view: d.view, category: d.category, severity: d.severity, what: d.what, why: d.why || '', owner: route(d.owner, d.category), hint: d.hint || '', critics: ['verifier'], status: 'open', targeted: [], history: [] })
  ledger.rounds.push({ n: round, targeted: targeted.map((d) => d.id), counts, counts_targeted: tcounts, unjudged: unjudged.map((d) => d.id), new_from_fixes: nv, measures: v.measures, views: v.views, bar_reached: v.bar_reached, evidence: v.evidence, not_verified: v.not_verified, owners: reports.map((r) => ({ key: r.key, summary: r.summary, files_changed: r.files_changed, still_imperfect: r.still_imperfect, not_seen: r.not_seen, cost: r.cost })) })
  questions.push(...(v.questions_for_human || []))
  decision = decide(round, v)
  ledger.rounds[ledger.rounds.length - 1].decision = decision.why
  log(`Round ${round}: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'no verdict'}; ${nv} new from the fixes -> ${decision.code}: ${decision.why}`)
  if (decision.stop) break
}

// ---------------------------------------------------------------- result
const last = ledger.rounds[ledger.rounds.length - 1]
return {
  decision: decision?.code || 'not started',
  why: decision?.why || '',
  bar: A.bar,
  review_surface: last?.evidence || base.sheet || `${OUT}/round-0`,
  rounds: ledger.rounds,
  still_imperfect: open().sort(rank).map(({ id, view, category, severity, what, owner, history }) => ({ id, view, category, severity, what, owner, last_verdict: history.length ? history[history.length - 1].verdict : 'never targeted' })),
  seen_fixed: ledger.defects.filter((d) => d.status === 'closed').map(({ id, view, category, history }) => ({ id, view, category, seen: history[history.length - 1].seen })),
  requests_open: ledger.requests.filter((q) => q.status === 'open'),
  blind_viewpoints: blind,
  not_verified: last?.not_verified || [],
  questions_for_human: questions,
}
