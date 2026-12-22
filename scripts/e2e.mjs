// node scripts/e2e.mjs harvest|controls|screens|saves|win [port]   Runs against a built preview server.
import { chromium } from 'playwright';
const [what, port = '5191'] = process.argv.slice(2), url = `http://localhost:${port}/`;
const b = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }), errs = []; let bad = 0;
p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) bad++; }, ev = (f, a) => p.evaluate(f, a), ready = () => p.waitForFunction(() => window.__app?.levels.length === 10, null, { timeout: 40000 });
// logic checks do not need pixels; software rendering is most of the cost here
const blind = () => ev(() => { const a = window.__app; a.renderer.render = () => {}; a.renderer.compile = () => {}; });
const until = async (f, ms, m) => { try { await p.waitForFunction(f, null, { timeout: ms }); ok(true, m); return true; } catch { ok(false, m); return false; } };
if (what === 'harvest') {
  await p.goto(url + '?speed=14&auto&noscale'); await ready(); await ev(() => { window.__app.settings.quality = 'low'; window.__app.applySettings(); }); await blind();
  await p.getByRole('button', { name: /play/i }).first().click(); let last = '', t0 = Date.now(), rounds = 0;
  while (Date.now() - t0 < 230000) {
    const s = await ev(() => { const a = window.__app, r = a.round; return { mode: a.mode, id: r?.def.id, n: r?.chars.length, phase: r?.phase, safe: r?.safe.length, q: r?.quota }; });
    const k = `${s.mode} ${s.id ?? ''} ${s.phase ?? ''}`; if (k !== last) { last = k; if (s.phase === 'play') rounds++; console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s ${k} field=${s.n ?? '-'} quota=${s.q ?? '-'} safe=${s.safe ?? '-'}`); if (s.phase === 'over') ok(s.safe === s.q, `${s.id}: exactly ${s.q} go through (got ${s.safe})`); }
    if (s.mode === 'podium') break; if (rounds === 1) await ev(() => { window.__app.ui.showReveal = async () => {}; }); if (s.phase === 'over') await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  }
  ok(last.startsWith('podium'), 'reached the podium'); ok(rounds === 4, 'four rounds played: ' + rounds); await p.waitForTimeout(1500);
  const again = p.getByRole('button', { name: /menu|home|garden/i }).first(); if (await again.count()) { await again.click(); await until(() => window.__app.mode === 'menu', 8000, 'back to the menu'); } else ok(false, 'menu button on the victory screen');
}
if (what === 'saves') {
  // corrupt saves must not stop the game from starting; each case gets its own page, with WebGL draws off
  await Promise.all([['look', '{"veggie":"zzz","hue":"x"}'], ['look', '{"veggie":null}'], ['settings', '{"name":null,"sensitivity":null}'], ['look', 'not json'], ['stats', '[]']].map(async ([k, v]) => {
    const c = await b.newContext({ viewport: { width: 320, height: 180 } }), q = await c.newPage(); q.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    await q.addInitScript(([a, d]) => { localStorage.setItem('rr.' + a, d); for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) WebGL2RenderingContext.prototype[f] = () => {}; }, [k, v]);
    await q.goto(url); ok(await q.waitForFunction(() => window.__app?.mode === 'menu' && !!document.querySelector('button.play'), null, { timeout: 40000 }).then(() => true, () => false), `starts with rr.${k} = ${v}`); await c.close();
  }));
}
if (what === 'win') {
  // force a win, then mash jump through the banner and the podium
  await p.goto(url);
  await ev(() => { localStorage.clear(); localStorage.setItem('rr.stats', JSON.stringify({ wins: 1, games: 4, streak: 1, best: 1 })); }); await p.goto(url + '?noscale&speed=6'); await ready(); await blind();
  await ev(() => { const a = window.__app; a.ui.showReveal = async () => {}; a.ui.showResults = async () => {}; window.__b = []; const f = a.ui.banner.bind(a.ui); a.ui.banner = (k) => { window.__b.push(k); f(k); }; void a.playHarvest(); });
  for (let i = 0; i < 4; i++) { if (!(await until(() => window.__app.round?.phase === 'play', 25000, `round ${i + 1} runs`))) break; await ev(() => { const R = window.__app.round; for (const c of R.alive.filter((c) => c.id !== 0).slice(0, R.alive.length - R.quota)) R.markOut(c); if (R.def.kind === 'race') for (const c of R.alive) R.markSafe(c); else R.timeLeft = 0.001; }); await until(() => window.__app.round?.phase !== 'play', 8000, `round ${i + 1} ends`); if (i === 3) { await p.waitForTimeout(150); ok(await ev(() => { const a = window.__app; return a.views.get(0).root.visible; }), 'winner stays visible'); } }
  const mash = setInterval(() => p.keyboard.press('Space').catch(() => {}), 120); await until(() => window.__app.mode === 'podium', 15000, 'podium'); await p.waitForTimeout(2200); clearInterval(mash);
  ok(await ev(() => window.__app.mode === 'podium'), 'mashing Space does not skip the victory screen'); const b = await ev(() => window.__b); ok(b[b.length - 1] === 'win', 'last banner is the win: ' + b); ok(!b.includes('over'), 'no "round over" on top of my own result');
  const st = await ev(() => window.__app.stats); ok(st.wins === 2 && st.streak === 2 && st.games === 5, 'stats after a win ' + JSON.stringify(st));
  await p.waitForTimeout(600); await p.getByRole('button', { name: /main menu/i }).click({ force: true }); await until(() => window.__app.mode === 'menu', 8000, 'menu'); await ev(() => void window.__app.playHarvest()); await until(() => window.__app.round?.phase === 'play', 25000, 'next tournament'); await ev(() => { window.__app.run++; window.__app.toMenu(); }); ok((await ev(() => window.__app.stats.streak)) === 0, 'quitting early loses the streak');
}
if (what === 'controls') {
  await p.goto(url + '?level=sprinkler&fast&bots=0&noscale'); await ready(); await until(() => window.__app.round?.phase === 'play', 20000, 'round starts');
  const game = (sec) => ev((d) => new Promise((r) => { const L = window.__app.round.level, e = L.t + d, f = () => (L.t >= e ? r() : setTimeout(f, 15)); f(); }), sec); const me = () => ev(() => { const c = window.__app.round.chars[0]; return { x: c.pos.x, y: c.pos.y, z: c.pos.z, mode: c.mode, g: c.grounded }; }); await game(0.4); const a = await me();
  await p.keyboard.down('KeyW'); await game(0.8); const c = await me(); ok(c.z < a.z - 4, `W runs forward (${(a.z - c.z).toFixed(1)} m)`); await p.keyboard.up('KeyW'); await game(0.4);
  await p.keyboard.down('KeyD'); await game(0.5); const d = await me(); ok(d.x > c.x + 2, `D goes right (${(d.x - c.x).toFixed(1)} m)`); await p.keyboard.up('KeyD'); await p.waitForTimeout(400);
  const seen = async (key, f, m, hold = 400) => { const w = p.waitForFunction(f, null, { timeout: 5000 }).then(() => true, () => false); await p.keyboard.down(key); await p.waitForTimeout(hold); const r = await w; await p.keyboard.up(key); ok(r, m); await p.waitForTimeout(900); };
  await seen('Space', () => window.__app.round.chars[0].pos.y > 0.9 && !window.__app.round.chars[0].grounded, 'Space jumps'); await seen('ShiftLeft', () => window.__app.round.chars[0].mode === 'plant', 'Shift plants'); await seen('KeyE', () => ['dive', 'slide'].includes(window.__app.round.chars[0].mode), 'E dives');
  await p.keyboard.press('Escape'); await until(() => window.__app.paused, 4000, 'Esc pauses'); const t1 = await ev(() => window.__app.round.timeLeft); await p.waitForTimeout(700); ok(t1 === (await ev(() => window.__app.round.timeLeft)), 'clock stops while paused'); await p.screenshot({ path: '.artifacts/int/pause.png' });
  await p.keyboard.press('Escape'); await until(() => !window.__app.paused, 4000, 'Esc resumes');
}
if (what === 'screens') {
  await p.setViewportSize({ width: 1280, height: 720 }); await p.goto(url + '?noscale'); await ready();
  for (const n of ['Wardrobe', 'Practice', 'Settings', 'How to play']) { await p.locator(`button:visible`, { hasText: new RegExp('^\\s*' + n, 'i') }).last().click({ force: true }); await p.waitForTimeout(1200); await p.screenshot({ path: `.artifacts/int/ui-${n.split(' ')[0].toLowerCase()}.png` }); await p.keyboard.press('Escape'); await p.waitForTimeout(500); ok(await p.getByRole('button', { name: /^play/i }).first().isVisible(), `${n} opens and Esc returns`); }
}
ok(!errs.length, 'no console errors' + (errs.length ? ': ' + [...new Set(errs)].slice(0, 5).join(' | ') : '')); await b.close(); process.exit(bad ? 1 : 0);
