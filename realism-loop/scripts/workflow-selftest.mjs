#!/usr/bin/env node
// workflow-selftest.mjs — runs realism-loop.workflow.js against a fake agent(), with no workflow runner.
//
//   node workflow-selftest.mjs [path/to/realism-loop.workflow.js]
//
// It checks the script's control flow: order of owners, how many work at once, merging and routing of
// defects, requests between owners, the stop rules, refusal of bad arguments. It does not test what real
// agents do with the prompts. Run it after any edit of the workflow script. No dependency, Node 22+.
// Exit codes: 0 every check passed, 1 a check failed, 2 the script could not be read.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('usage: node workflow-selftest.mjs [path/to/realism-loop.workflow.js]\n\nRuns the workflow script against a fake agent() and checks its control flow (order of owners, concurrency,\nmerging and routing of defects, requests, stop rules, bad arguments). Exit 0 all passed, 1 a check failed.');
  process.exit(0);
}
const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'realism-loop.workflow.js');
try { readFileSync(file); } catch { console.error(`workflow-selftest.mjs: cannot read ${file}`); process.exit(2); }
const src = readFileSync(file, 'utf8');
const m = src.match(/^export const meta = (\{[\s\S]*?\n\})\n/);
if (!m) throw new Error('script must begin with export const meta = {...}');
const meta = new Function('return (' + m[1] + ')')();                      // a pure literal evaluates with no scope
for (const bad of ['Date.now', 'Math.random', 'new Date()', 'require(', 'import ']) if (src.replace(m[0], '').includes(bad)) throw new Error('forbidden in a workflow script: ' + bad);
const body = src.replace(m[0], '');
const AsyncFunction = (async () => {}).constructor;
const run = new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow', body);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const OWNERS = [
  { key: 'light', first: true, files: ['src/light.js'], scope: 'tone mapping, sun, sky', categories: ['light'] },
  { key: 'ground', files: ['src/ground.js'], scope: 'terrain, road', categories: ['ground', 'seam', 'bug'] },
  { key: 'buildings', files: ['src/buildings.js'], scope: 'houses', categories: ['silhouette', 'material', 'place'] },
  { key: 'props', files: ['src/props.js'], scope: 'trees, lamps', categories: ['scale', 'contact', 'repetition'] },
];
const baseArgs = { project: '/path/to/project', skill: '/path/to/skill', url: 'http://localhost:1/?auto', see: 'static server, no hot reload', bar: 'no first-glance defect', owners: OWNERS, shared: ['src/main.js'], rounds: 2, budget: { triangles: 150000, calls: 400, fps_min: 45 } };

async function scenario(name, over, behave) {
  const calls = [], logs = [], phases = [];
  let live = 0, maxLive = 0;
  const agent = async (prompt, opts = {}) => {
    const label = opts.label || '?';
    calls.push(label);
    if (typeof prompt !== 'string' || prompt.includes('undefined')) throw new Error(`prompt of ${label} contains "undefined"`);
    const fix = label.startsWith('fix:');
    if (fix) { live++; maxLive = Math.max(maxLive, live); }
    await sleep(fix ? 12 : 2);
    if (fix) live--;
    return behave(label, prompt, opts);
  };
  const parallel = (thunks) => Promise.all(thunks.map((t) => t().catch((e) => { logs.push('THUNK ERROR ' + e.message); return null; })));
  let result, error = null;
  try { result = await run(agent, parallel, null, (t) => phases.push(t), (t) => logs.push(t), { ...baseArgs, ...over }, { total: null, spent: () => 0, remaining: () => Infinity }, null); }
  catch (e) { error = e.message; }
  return { name, calls, logs, phases, maxLive, result, error };
}
const critique = (defects) => ({ views: [{ view: 'street', verdict: 'below', first_tell: 'no shadows' }], defects, not_judged: ['motion'], overall: 'toy' });
const D = (view, category, severity, owner, what = category + ' problem') => ({ view, category, severity, owner, what, why: 'reference' });
const report = (label, prompt, extra = {}) => {
  const ids = [...prompt.matchAll(/"id": "(R\d+v?-\d+)"/g)].map((x) => x[1]);
  return { summary: label + ' did its part', files_changed: ['x'], seen_on_screen: ['pair'], defects: ids.map((id) => ({ id, claim: 'fixed' })), still_imperfect: [], not_seen: [], ...extra };
};
const verdictAll = (prompt, verdict, more = {}) => {
  const ids = [...prompt.split('Targeted defects (JSON):')[1].split('What the owners claim')[0].matchAll(/"id": "(R\d+v?-\d+)"/g)].map((x) => x[1]);
  return { evidence: 'captures/realism/pairs.jpg', verdicts: ids.map((id) => ({ id, verdict, seen: verdict === 'fixed' || verdict === 'partly' ? 'pair street' : '' })), new_defects: [], views: [{ view: 'street', verdict: 'near' }], bar_reached: false, measures: { triangles_max: 50000, calls_max: 200, fps: 60, fps_valid: true, errors: 0 }, not_verified: ['motion'], ...more };
};
const baseline = { ok: true, views: [{ view: 'street', frames_subject: true }, { view: 'blocked', frames_subject: false, note: 'a bench fills the frame' }], measures: { triangles_max: 2800, calls_max: 84 }, sheet: 'captures/realism/sheet-0.jpg' };
const twoCritics = (label) => label.endsWith('.1')
  ? critique([D('street', 'light', 3, 'light'), D('street', 'ground', 3, '?'), D('street', 'scale', 2, 'props'), D('street', 'lod', 1, '?')])
  : critique([D('street', 'ground', 3, 'ground', 'same green everywhere'), D('street', 'material', 2, 'buildings')]);

const out = [];
const ok = (cond, text) => { out.push((cond ? 'ok   ' : 'FAIL ') + text); if (!cond) process.exitCode = 1; };

// A. bar reached in round 2; light first and alone; a request to an owner who already worked gets a second turn
let r = await scenario('bar', { parallel_owners: 2 }, (label, prompt) => {
  if (label === 'baseline') return baseline;
  if (label.startsWith('critic:1')) return twoCritics(label);
  if (label.startsWith('critic:2')) return critique([]);
  if (label === 'fix:1:props') return report(label, prompt, { requests: [{ to: 'ground', text: 'earth disc under trees', defect: 'R1-03' }] });
  if (label.startsWith('fix:')) { const asks = [...prompt.matchAll(/- (Q\d+) from/g)].map((x) => ({ id: x[1], status: 'done' })); return report(label, prompt, { requests_handled: asks }); }
  if (label === 'verify:1') return verdictAll(prompt, 'partly');
  if (label === 'verify:2') return verdictAll(prompt, 'fixed', { bar_reached: true });
});
ok(!r.error, 'A runs without error' + (r.error ? ': ' + r.error : ''));
ok(r.result?.decision === 'bar', `A stops on the bar (got ${r.result?.decision}: ${r.result?.why})`);
const fix1 = r.calls.filter((c) => c.startsWith('fix:1:'));
ok(fix1[0] === 'fix:1:light', `A: light works first (order: ${fix1.join(', ')})`);
ok(fix1.filter((c) => c === 'fix:1:ground').length === 2, 'A: ground gets a second turn for the request made after it worked');
ok(r.maxLive <= 2, `A: at most parallel_owners=2 owners at once (saw ${r.maxLive})`);
ok(r.result.requests_open.length === 0, 'A: no request left open');
ok(r.logs.some((l) => l.includes('do not frame their subject') && l.includes('blocked')), 'A: the blocked viewpoint is announced');
ok(r.result.blind_viewpoints.join() === 'blocked', 'A: and returned as blind');
ok(r.logs.some((l) => /1 merged/.test(l)), 'A: two critics, same view and category: one defect (' + r.logs.find((l) => l.startsWith('Round 1')) + ')');
ok(r.logs.some((l) => /1 with no owner/.test(l)), 'A: a defect nobody owns (lod, owner ?) goes to the orchestrator, visibly');
ok(r.result.still_imperfect.some((d) => d.owner === 'orchestrator'), 'A: and stays in still_imperfect');
ok(JSON.stringify(r.phases.slice(0, 4)) === JSON.stringify(['Baseline', 'Critique', 'Fix', 'Verify']) && r.phases.every((p) => meta.phases.some((x) => x.title === p)), 'A: phases match meta');

// B. dry round
r = await scenario('dry', {}, (label, prompt) => label === 'baseline' ? baseline : label.startsWith('critic') ? twoCritics(label) : label.startsWith('fix:') ? report(label, prompt) : verdictAll(prompt, 'not-fixed'));
ok(r.result?.decision === 'dry' && r.calls.filter((c) => c.startsWith('verify')).length === 1, `B: nothing seen fixed -> dry stop after round 1 (${r.result?.decision})`);
ok(r.maxLive === 1, `B: default is one owner at a time (saw ${r.maxLive})`);

// C. budget of rounds spent
r = await scenario('budget', { rounds: 2 }, (label, prompt) => label === 'baseline' ? baseline : label.startsWith('critic') ? twoCritics(label) : label.startsWith('fix:') ? report(label, prompt) : verdictAll(prompt, 'partly'));
ok(r.result?.decision === 'budget' && r.result.rounds.length === 2, `C: rounds spent -> budget stop (${r.result?.decision}, ${r.result?.rounds.length} rounds)`);
ok(r.result.still_imperfect.length > 0, 'C: what remains is listed, not hidden');

// D. over the triangle budget: repair, never "bar"
r = await scenario('repair', { rounds: 1 }, (label, prompt) => label === 'baseline' ? baseline : label.startsWith('critic') ? twoCritics(label) : label.startsWith('fix:') ? report(label, prompt) : verdictAll(prompt, 'fixed', { bar_reached: true, measures: { triangles_max: 900000, calls_max: 200, errors: 0 } }));
ok(r.result?.decision === 'repair' && /triangles/.test(r.result.why), `D: over budget beats "bar reached" (${r.result?.decision}: ${r.result?.why})`);

// E. fixed without evidence counts as not fixed
r = await scenario('unseen', { rounds: 1 }, (label, prompt) => { if (label === 'baseline') return baseline; if (label.startsWith('critic')) return twoCritics(label); if (label.startsWith('fix:')) return report(label, prompt); const v = verdictAll(prompt, 'fixed', { bar_reached: true }); v.verdicts.forEach((x) => { x.seen = ''; }); return v; });
ok(r.result?.decision === 'budget' && r.result.seen_fixed.length === 0, `E: "fixed" with no capture named is not fixed (${r.result?.decision}, ${r.result?.seen_fixed.length} closed)`);

// E2. the verifier says "bar reached" but judges a must view below it
r = await scenario('must-below', { rounds: 1, must_views: ['street'] }, (label, prompt) => label === 'baseline' ? baseline : label.startsWith('critic') ? twoCritics(label) : label.startsWith('fix:') ? report(label, prompt) : verdictAll(prompt, 'fixed', { bar_reached: true, views: [{ view: 'street', verdict: 'below' }] }));
ok(r.result?.decision !== 'bar', `E2: a must view judged "below" contradicts "bar reached" (${r.result?.decision})`);

// E3. verdicts given in passing to defects that were not targeted do not count as progress
r = await scenario('untargeted', { rounds: 3, top: 1 }, (label, prompt) => {
  if (label === 'baseline') return baseline;
  if (label.startsWith('critic')) return critique([D('street', 'ground', 3, 'ground'), D('other', 'seam', 3, 'ground'), D('third', 'bug', 3, 'ground'), D('fourth', 'ground', 2, 'ground'), D('fifth', 'seam', 2, 'ground'), D('sixth', 'bug', 2, 'ground')]);
  if (label.startsWith('fix:')) return report(label, prompt);
  const v = verdictAll(prompt, 'not-fixed');                      // the one targeted defect: not fixed
  v.verdicts.push(...['R1-02', 'R1-03', 'R1-04', 'R1-05', 'R1-06'].filter((id) => !v.verdicts.some((x) => x.id === id)).map((id) => ({ id, verdict: 'fixed', seen: 'pair' })));
  return v;
});
ok(r.result?.decision === 'dry', `E3: only targeted defects count towards "seen fixed" (${r.result?.decision}: ${r.result?.why})`);
ok(r.logs.some((l) => /wait for a later round/.test(l)), 'E3: defects left out by "top" are announced: ' + r.logs.find((l) => /wait for a later round/.test(l)));

// F. baseline refuses
r = await scenario('busy', {}, (label) => label === 'baseline' ? { ok: false, blocker: 'machine busy: 12 % memory free', views: [] } : null);
ok(r.result?.decision === 'not started' && r.calls.length === 1, `F: a busy machine stops before any critic (${r.calls.length} agent call)`);

// G. bad arguments
r = await scenario('noargs', { owners: null }, () => null);
ok(/args\.owners/.test(r.error || ''), 'G: missing owners is refused with a message: ' + r.error);
r = await scenario('dupes', { owners: [OWNERS[0], OWNERS[0]] }, () => null);
ok(/unique/.test(r.error || ''), 'G: duplicate owner keys are refused');

// H. one critic splits two defects of one kind on one frame: two entries; a "partly" with a severity lowers what is left
r = await scenario('split', { rounds: 1, lenses: ['whole picture'] }, (label, prompt) => {
  if (label === 'baseline') return baseline;
  if (label.startsWith('critic:')) return critique([D('street', 'light', 3, 'light', 'no shadows'), D('street', 'light', 2, 'light', 'flat sky')]);
  if (label.startsWith('fix:')) return report(label, prompt);
  if (label === 'verify:1') { const v = verdictAll(prompt, 'partly'); v.verdicts.forEach((x) => { x.severity = 2; }); return v; }
});
ok(r.logs.some((l) => /2 new defect\(s\), 0 merged/.test(l)), 'H: one critic, two defects of one kind on one frame: two entries (' + r.logs.find((l) => l.startsWith('Round 1')) + ')');
ok(r.result?.still_imperfect?.length === 2 && r.result.still_imperfect.every((d) => d.severity === 2), 'H: "partly" with a severity restates what is left');

console.log(out.join('\n'));
console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all ${out.length} checks passed`);
