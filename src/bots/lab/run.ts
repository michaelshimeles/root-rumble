/** Bot lab: npx tsx src/bots/lab/run.ts [course|races|arenas|all|real|<level id>] [--brain new|old] [--seeds 3] [--skill 0.9|mix] [--trace] [--still] [--n bots] [--why n] [--follow id --from t --to t]
 *  --why prints the last second of the first n falls: position, speed, node and what the bot thought it was doing. */
import { Round, STEP } from '../../game/round';
import { makeRng } from '../../core/rng';
import type { LevelDef } from '../../levels/types';
import { BotBrain as Old } from './baseline';
import { ARENAS, RACES } from './courses';

const A = process.argv.slice(2), arg = (k: string, d: string) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; };
const which = A[0] && !A[0].startsWith('--') ? A[0] : 'all', N = +arg('n', '24'), seeds = +arg('seeds', '3'), old = arg('brain', 'new') === 'old', trace = A.includes('--trace'); let why = +arg('why', '0'); const skip = +arg('skip', '0'); let seen = 0; const who = +arg('follow', '-1'), from = +arg('from', '0'), to = +arg('to', '10');
const New = (await import(arg('file', '../brain'))).BotBrain as typeof Old;
const REAL = ['sprinkler', 'rollingpin', 'windmill', 'pond', 'breakfast', 'salad', 'whack', 'sunbeam', 'soup', 'beanstalk'];
const load = async (ids: string[]) => { const out: LevelDef[] = []; for (const id of ids) try { out.push((await import(`../../levels/${id}`)).default); } catch (e) { console.log(id, 'does not load:', (e as Error).message); } return out; };
const defs: LevelDef[] = which === 'real' ? await load(REAL) : REAL.includes(which) ? await load([which]) : which === 'all' ? [...RACES, ...ARENAS] : which === 'races' ? RACES : which === 'arenas' ? ARENAS : [...RACES, ...ARENAS].filter((d) => d.id === which);
const skills = arg('skill', 'all') === 'all' ? ['0.25', '0.9', 'mix'] : [arg('skill', '')];
const sd = (a: number[]) => { const m = a.reduce((x, y) => x + y, 0) / (a.length || 1); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length || 1)); };

for (const def of defs) for (const sk of skills) {
  const times: number[] = [], outs: number[] = []; const jams = new Map<string, number>(), stills = new Map<string, number>(); let falls = 0, stuck = 0, longest = 0, alive = 0, us = 0, thinks = 0, fin = 0, bonks = 0, score: number[] = []; const spots = new Map<string, number>();
  for (let seed = 1; seed <= seeds; seed++) {
    let R: Round; try { R = new Round(def, Array.from({ length: N }, (_, i) => ({ id: i, name: 'b' + i, isBot: true, skill: sk === 'mix' ? 0.25 + (0.7 * i) / N : +sk })), def.kind === 'race' ? N : def.final ? 1 : def.kind === 'points' ? N : N >> 1, seed); } catch (e) { console.log(def.id, 'does not build:', (e as Error).message); break; }
    for (const c of R.chars) { const e = sk === 'mix' ? 0.25 + (0.7 * c.id) / N : +sk, br = old ? new Old(c, R.level, makeRng(seed * 131 + c.id * 17), e) : new New(c, R.level, makeRng(seed * 131 + c.id * 17), e); const th = br.think.bind(br); br.think = (dt) => { const t = performance.now(), r = th(dt); us += Math.min(0.4, performance.now() - t); thinks++; return r; }; R.brains.set(c.id, br as never); }
    for (let i = 0; i < 180; i++) R.step(); R.start(); let T = 0;
    // "still" = has not been further than 0.7 m from an anchor point; counts once it passes 2 s
    const jam = R.chars.map(() => ({ k: -1e9, t: 0 })), anchor = R.chars.map((c) => ({ x: c.pos.x, z: c.pos.z, y: c.pos.y, t: 0 }));
    const tape = R.chars.map(() => [] as string[]);
    while (R.phase !== 'over' && T < def.duration + 5) {
      const s0 = R.safe.length, o0 = R.out.length; R.step(); T += STEP;
      if (T < def.duration - 0.1) for (let i = s0; i < R.safe.length; i++) { times.push(T); fin++; } for (let i = o0; i < R.out.length; i++) outs.push(T);
      for (const c of R.chars) { if (!c.active) { anchor[c.id].t = 0; continue; } alive += STEP; const a = anchor[c.id]; if (Math.hypot(c.pos.x - a.x, c.pos.z - a.z, c.pos.y - a.y) > 0.7) { a.x = c.pos.x; a.y = c.pos.y; a.z = c.pos.z; a.t = 0; } else { a.t += STEP; longest = Math.max(longest, a.t); if (a.t > 2) { stuck += STEP; if (Math.abs(a.t - 3) < STEP / 2) { const q = `${Math.round(c.pos.x / 2) * 2},${Math.round(c.pos.z / 2) * 2}`; stills.set(q, (stills.get(q) ?? 0) + 1); if (A.includes('--still')) console.log(`still seed ${seed} bot ${c.id} t ${T.toFixed(1)} at ${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)},${c.pos.z.toFixed(1)}`); } } }
        // jammed: bouncing about but getting nowhere for 8 s
        const j = jam[c.id], left = R.rankKey(c); if (def.kind === 'race') { if (left > j.k + 1) { j.k = left; j.t = 0; } else if ((j.t += STEP) > 8 && Math.abs(j.t % 4) < STEP) { const q = `${Math.round(c.pos.x / 3) * 3},${Math.round(c.pos.z / 3) * 3}>n${(R.brains.get(c.id) as unknown as { node: number }).node}`; jams.set(q, (jams.get(q) ?? 0) + 1); } } }
      if (why || who >= 0) for (const c of R.chars) if (c.active) { const b = R.brains.get(c.id) as any, f = (x: number) => x.toFixed(1), t = tape[c.id]; t.push(`${f(T)} (${f(c.pos.x)},${f(c.pos.y)},${f(c.pos.z)}) v(${f(c.vel.x)},${f(c.vel.y)},${f(c.vel.z)}) ${c.mode}${c.grounded ? ' ground:' + (c.ground?.tag || (c.ground?.dynamic ? 'dyn' : 'static')) : ' air'} n${b.node} to(${f(b.tx)},${f(b.tz)}) w${f(b.ws ?? 0)}${b.armed ? ' ARMED' : ''}${b.hold ? ' hold' : ''}${b.answer ? ' answer' + b.answer : ''}${b.flut ? ' flut' : ''}${b.force > 0 ? ' FORCE' : ''}${b.blindT > 0 ? ' blind' : ''} in(${f(b.inp.mx)},${f(b.inp.mz)}${b.inp.jump ? ' J' : ''}${b.inp.dive ? ' D' : ''})`); if (t.length > 100) t.shift(); if (c.id === who && T >= from && T < to && Math.round(T * 60) % 6 === 0) console.log(t[t.length - 1], b.stage ? 'stage' + b.stage : '', c.groundN.y < 0.99 ? 'slope ' + c.groundN.y.toFixed(2) : ''); }
      for (const e of R.level.world.events) { if (e.kind === 'bonk') bonks++; if (e.kind === 'fall' || (e.kind === 'out' && def.kind === 'survival')) { falls++; if (why > 0 && ++seen > skip) { why--; console.log(`-- ${def.id} seed ${seed} bot ${e.who!.id}`); tape[e.who!.id].filter((_, i, a) => (a.length - 1 - i) % 6 === 0).forEach((l) => console.log('   ' + l)); } const k = `${Math.round(e.x / 3) * 3},${Math.round(e.z / 3) * 3}`; spots.set(k, (spots.get(k) ?? 0) + 1); } } R.level.world.events.length = 0;
      if (trace && Math.abs(T % 5) < STEP) console.log('  t', T.toFixed(0), R.alive.slice(0, 8).map((c) => { const b = R.brains.get(c.id) as unknown as { node: number }; return `${c.id}@${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)},${c.pos.z.toFixed(1)}>n${b.node}`; }).join(' | '));
    }
    score.push(...R.chars.map((c) => c.score));
  }
  const n = N * seeds; times.sort((a, b) => a - b); outs.sort((a, b) => a - b); const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(0) : '-');
  const head = def.kind === 'race' ? `finish ${((fin / n) * 100).toFixed(0).padStart(3)}% t ${q(times, 0)}/${q(times, 0.5)}/${q(times, 1)}s sd ${sd(times).toFixed(1)}` : `out ${outs.length}/${n} t ${q(outs, 0)}/${q(outs, 0.5)}/${q(outs, 1)}s score sd ${sd(score).toFixed(0)}`;
  console.log(`${def.id.padEnd(10)} ${old ? 'old' : 'new'} skill ${sk.padEnd(4)} ${head} | falls ${(falls / n).toFixed(2)} bonks ${(bonks / n).toFixed(1)} | stuck ${((stuck / alive) * 100).toFixed(1)}% longest ${longest.toFixed(1)}s | ${((us / thinks) * 1000).toFixed(1)}us/think | ${[...spots].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} x${v}`).join('  ')}`);
  if (stills.size) console.log('           stood still 3 s near', [...stills].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} x${v}`).join('  '));
  if (jams.size) console.log('           no progress near', [...jams].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} x${v}`).join('  '));
}
