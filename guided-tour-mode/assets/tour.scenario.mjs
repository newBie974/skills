// tour.scenario.mjs - what a guided tour built with tour.js promises, as checks a machine can run, and one
// capture per stop for the human to judge.
//
// Written for scenarios.mjs of the headless-game-qa skill (same kit):
//
//   node <headless-game-qa>/scripts/scenarios.mjs tour.scenario.mjs 'http://localhost:5173/'
//
// With another tool, read it as the list of things to check by hand. It reads the tour from the DOM
// (.tour[data-phase], data-index, data-stage), so it runs on any page that uses tour.js; three cases go
// further when the page offers window.__game.tour (the object returned by createTour).
//
// Edit the four lines below for your game. Then see each case fail once before you trust it.

export const base = 'http://localhost:5173/';
export const profiles = ['desktop', 'phone'];
const TOUR = '?tour';                 // the link that starts the tour directly
const FLY = '?fly';                   // the link that starts the fly-over; '' if you did not add one, or its two cases fail
const STOP_WAIT = 20;                 // seconds a flight plus a stop may take

// These run inside the page: they see the DOM, not the variables of this file.
const tour = (T) => T.eval(() => {
  const r = document.querySelector('.tour'), cap = r?.querySelector('.tour-caption');
  if (!r) return null;
  return { hidden: r.hidden, phase: r.dataset.phase, index: +r.dataset.index, stage: +r.dataset.stage, title: cap.querySelector('b').textContent,
    text: cap.querySelector('p').textContent, caption: +getComputedStyle(cap).opacity, step: r.querySelector('.tour-step').textContent };
});
const landed = (T, k) => T.waitFor((k) => { const r = document.querySelector('.tour'), c = r.querySelector('.tour-caption'); return r.dataset.phase === 'stop' && +r.dataset.index === k && (!c.classList.contains('tour-on') || +getComputedStyle(c).opacity > 0.98); }, STOP_WAIT, k);
const withQuery = (base, extra) => base + (base.includes('?') ? '&' : '') + extra.replace(/^\?/, base.includes('?') ? '' : '?');

export default async function scenario(T, check, { phone, base }) {
  const hooks = () => T.eval(() => !!window.__game?.tour);

  // ------------------------------------------------------------ the tour, driven by hand so that nothing depends on a duration
  await T.goto(withQuery(base, TOUR + '&hold'));
  await check('the tour link opens on the first stop, not on a menu', async () => {
    const ok = await T.waitFor(() => { const r = document.querySelector('.tour'); return r && !r.hidden && r.dataset.phase === 'stop'; }, 120);
    const s = await tour(T);
    return [!!ok && s.index === 0, s ? `phase ${s.phase}, stop ${s.index}` : 'no .tour element'];
  });
  if (await hooks()) {
    await check('every stop has a clear line of sight', async () => {
      const r = await T.eval(() => __game.tour.check());
      const bad = r.map((s, i) => [i, s]).filter(([, s]) => s.clear != null && s.clear < 0.999);
      return [bad.length === 0, bad.length ? bad.map(([i, s]) => `stop ${i} "${s.title}" ${Math.round(s.clear * 100)} % free`).join(', ') : `${r.length} stops, slowest choice ${Math.max(...r.map((s) => s.ms || 0))} ms`];
    });
  }
  const count = (await T.eval(() => window.__game?.tour?.stops.length)) || null;
  await check('Next during a flight lands the camera, it does not skip a stop', async () => {
    await T.press('.tour-next'); const flying = await tour(T);
    await T.press('.tour-next'); await landed(T, 1); const s = await tour(T);
    return [flying.phase === 'travel' && flying.caption < 0.99 && s.index === 1 && s.phase === 'stop', `after one press: ${flying.phase}, caption ${flying.caption.toFixed(2)}; after two: stop ${s.index}`];
  });
  await check('Back returns to the stop before', async () => {
    await T.press('.tour-prev'); await T.press('.tour-prev'); await landed(T, 0); const s = await tour(T);
    return [s.index === 0 && s.phase === 'stop', `stop ${s.index}`];
  });

  const seen = [];
  await check('each stop is reached, with its caption readable', async () => {
    let s = await tour(T); await T.capture('tour-00');
    seen.push(s.title || '(establishing shot)');
    for (let k = 1; k < (count || 60); k++) {
      await T.press('.tour-next'); await T.sleep(0.2);
      if ((await tour(T)).phase === 'end') break;
      await T.press('.tour-next');                                  // land
      if (!(await landed(T, k))) return [false, `stop ${k} never reached`];
      s = await tour(T);
      if ((s.title || s.text) && s.caption < 0.98) return [false, `stop ${k}: caption at ${s.caption}`];
      seen.push(s.title || '(establishing shot)');
      await T.capture('tour-' + String(k).padStart(2, '0'));         // look at every one of these
    }
    return [seen.length >= 2 && (!count || seen.length === count), seen.join(' > ')];
  });
  await check('captions and buttons fit the screen and do not overlap', async () => {
    const r = await T.eval(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect(), cap = box('.tour-caption'), bar = box('.tour-bar');
      const small = [...document.querySelectorAll('.tour button')].filter((b) => b.offsetParent && !b.closest('.tour-end')).map((b) => b.getBoundingClientRect()).filter((b) => b.width < 40 || b.height < 40).length;
      return { inside: cap.left >= 0 && cap.right <= innerWidth && cap.bottom <= innerHeight && bar.right <= innerWidth, apart: cap.top > bar.bottom, small };
    });
    return [r.inside && r.apart && r.small === 0, JSON.stringify(r)];
  });

  // ------------------------------------------------------------ the ending
  await check('after the last stop comes the closing card, buttons hidden at first', async () => {
    await T.press('.tour-next'); await T.sleep(0.3);
    if ((await tour(T)).phase !== 'end') await T.press('.tour-next');
    await T.waitFor(() => document.querySelector('.tour').dataset.phase === 'end', 10);
    const r = await T.eval(() => ({ phase: document.querySelector('.tour').dataset.phase, stage: +document.querySelector('.tour').dataset.stage, actions: getComputedStyle(document.querySelector('.tour-end-actions')).visibility }));
    return [r.phase === 'end' && r.stage < 3 && r.actions === 'hidden', JSON.stringify(r)];
  });
  await check('a tap during the ending shows the whole card and changes nothing else', async () => {
    const before = await tour(T);
    await T.press([Math.round(T.view.width / 2), Math.round(T.view.height * 0.3)]);
    const shown = await T.waitFor(() => ['.tour-end-lines', '.tour-end-credits', '.tour-end-actions'].every((s) => { const c = getComputedStyle(document.querySelector(s)); return c.visibility === 'visible' && +c.opacity > 0.95; }), 5);
    const s = await tour(T); await T.capture('tour-end-1-card');
    // the closing move goes on behind the card: its last frame is the picture people stay on, so it goes on the sheet too
    const settled = await T.waitFor(() => document.querySelector('.tour').dataset.settled === '1', 30); await T.capture('tour-end-2-last-frame');
    return [!!shown && s.phase === 'end' && s.index === before.index, `phase ${s.phase}, stop ${s.index}, card ${shown ? 'visible' : 'NOT visible (computed style)'}${settled ? '' : '; the closing move did not settle in 30 s'}`];
  });
  await check('Watch again restarts at the first stop', async () => {
    await T.press('.tour-replay'); await landed(T, 0); const s = await tour(T);
    return [s.index === 0 && s.phase === 'stop' && s.stage === 0, `stop ${s.index}, phase ${s.phase}`];
  });
  await check('leaving gives the page back', async () => {
    await T.press('.tour-leave'); await T.sleep(0.5);
    const r = await T.eval(() => ({ hidden: document.querySelector('.tour').hidden, cls: document.documentElement.classList.contains('tour-active'), front: (() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e.tagName.toLowerCase(); })() }));
    return [r.hidden && !r.cls && r.front === 'canvas', JSON.stringify(r)];
  });

  // ------------------------------------------------------------ by itself: what the person who was sent the link actually gets
  await T.goto(withQuery(base, TOUR));
  await check('left alone, the tour moves on by itself', async () => {
    await T.waitFor(() => document.querySelector('.tour')?.dataset.phase === 'stop', 120);
    const moved = await T.waitFor(() => +document.querySelector('.tour').dataset.index >= 1 && document.querySelector('.tour').dataset.phase === 'stop', 40);
    return [!!moved, moved ? 'second stop reached without a key' : 'still on the first stop after 40 s'];
  });
  if (!phone) {
    await check('Escape leaves the tour', async () => { await T.key('Escape'); await T.sleep(0.3); return [await T.eval(() => document.querySelector('.tour').hidden)]; });
  }

  // ------------------------------------------------------------ reduced motion: cuts instead of flights
  await T.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await T.goto(withQuery(base, TOUR + '&hold'));
  await check('with reduced motion, Next is a cut: no flight, no turning', async () => {
    await T.waitFor(() => document.querySelector('.tour')?.dataset.phase === 'stop', 120);
    await T.press('.tour-next'); const s = await tour(T);
    const cam = () => T.eval(() => { const c = window.__game?.camera; return c ? [c.position.x, c.position.y, c.position.z] : null; });
    await T.sleep(0.3); const a = await cam(); await T.sleep(1); const b = await cam();      // one frame must pass before the camera is read
    const drift = a ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0;
    return [s.phase === 'stop' && s.index === 1 && drift < 0.01, `phase ${s.phase} right after the press, camera drift ${drift.toFixed(3)} m in 1 s${a ? '' : ' (no camera hook: not measured)'}`];
  });
  await T.send('Emulation.setEmulatedMedia', { features: [] });

  // ------------------------------------------------------------ the fly-over
  if (FLY) {
    await T.goto(withQuery(base, FLY));
    await check('the fly-over circles by itself, above the ground', async () => {
      const ok = await T.waitFor(() => document.documentElement.classList.contains('fly-active') && window.__game?.ready, 120);
      if (!ok) return [false, 'fly-active never set (or no window.__game)'];
      const at = () => T.eval(() => { const c = __game.camera.position; return [c.x, c.y, c.z]; });
      const a = await at(); await T.sleep(2); const b = await at(); await T.capture('flyover');
      const d = Math.hypot(a[0] - b[0], a[2] - b[2]), above = await T.eval(() => window.__game.fly?.state().above ?? null);
      return [d > 1 && (above == null || above > 2), `${d.toFixed(1)} m in 2 s, ${above ?? '?'} m above the ground`];
    });
    if (!phone && await T.eval(() => !!window.__game?.fly)) {
      await check('free flight: W flies forward, and the ground stops the descent', async () => {
        await T.eval(() => __game.fly.start('free'));
        const at = () => T.eval(() => __game.fly.state());
        const a = await at(); await T.key('KeyW', 1); const b = await at();
        await T.key('KeyC', 6); const c = await at();
        const d = Math.hypot(a.camera[0] - b.camera[0], a.camera[1] - b.camera[1], a.camera[2] - b.camera[2]);
        return [d > 5 && c.above >= 2 && c.above < a.above, `${d.toFixed(1)} m in 1 s; after 6 s of descent, ${c.above} m above the ground (from ${a.above})`];
      });
    }
  }
}
