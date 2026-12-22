/** What a match feels like, in numbers: npx tsx src/bots/lab/match.ts <level> [--seeds 6] [--n 24] [--quota 14] [--split] [--human] [--file ../brain]
 *  heads = bounces on heads (again = without touching the ground in between, events = as emitted; world.ts can fire one contact many steps running), dives = lunges with a rival in front, kills = out or fallen within 4 s of being shoved, own = the shover went instead.
 *  --split: every other bot has skill 0.9, the rest 0.25, played to the last one. --human: bot 0 plays as the person does (isBot false). */
import { Round, STEP } from '../../game/round';
import { makeRng } from '../../core/rng';
import type { LevelDef } from '../../levels/types';
import type { BotBrain } from '../brain';

const A = process.argv.slice(2), arg = (k: string, d: string) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; };
const id = A[0], seeds = +arg('seeds', '6'), N = +arg('n', '24'), split = A.includes('--split'), human = A.includes('--human');
const Brain = (await import(arg('file', '../brain'))).BotBrain as typeof BotBrain, def = (await import(`../../levels/${id}`)).default as LevelDef;
const quota = +arg('quota', String(def.kind === 'race' ? N : def.final || split ? 1 : Math.round(N * 0.6)));
const mid = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
let heads = 0, chain = 0, raw = 0, dives = 0, shoves = 0, kills = 0, own = 0, outs = 0, plants = 0, blocks = 0, still = 0, alive = 0, us = 0, thinks = 0, home = 0; const ends: number[] = [], good: number[] = [], poor: number[] = [], firsts: number[] = [], hitBy = new Array(N).fill(0); let won = 0, scoreG = 0, scoreP = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const skill = (i: number) => (split ? (i & 1 ? 0.9 : 0.25) : 0.25 + (0.7 * i) / N);
  const R = new Round(def, Array.from({ length: N }, (_, i) => ({ id: i, name: 'b' + i, isBot: !(human && i === 0), skill: skill(i) })), quota, seed);
  for (const c of R.chars) { const b = new Brain(c, R.level, makeRng(seed * 131 + c.id * 17), skill(c.id)), th = b.think.bind(b); b.think = (dt) => { const t = performance.now(), r = th(dt); us += Math.min(0.4, performance.now() - t); thinks++; return r; }; R.brains.set(c.id, b); if (!c.isBot) R.inputs.get = () => b.think(STEP); }
  for (let i = 0; i < 180; i++) R.step(); R.level.world.events.length = 0; R.start(); let T = 0;
  const run = R.chars.map(() => 0), shovedAt = R.chars.map(() => -9), shover = R.chars.map(() => -9), dead = R.chars.map(() => 0), lastHop = R.chars.map(() => -9), spot = R.chars.map((c) => ({ x: c.pos.x, z: c.pos.z, t: 0 }));
  while (R.phase !== 'over' && T < def.duration + 5) {
    const s0 = R.safe.length; R.step(); T += STEP; if (def.kind === 'race' && !s0 && R.safe.length) firsts.push(T); if (def.kind === 'race' && T < def.duration - 0.1) home += R.safe.length - s0; const hurt: number[] = [];
    for (const c of R.chars) { if (!c.active) continue; alive += STEP; if (c.grounded) run[c.id] = 0; if (c.mode === 'plant') plants += STEP; const s = spot[c.id]; if (Math.hypot(c.pos.x - s.x, c.pos.z - s.z) > 0.5) { s.x = c.pos.x; s.z = c.pos.z; s.t = 0; } else if ((s.t += STEP) > 2) still += STEP; }
    for (const e of R.level.world.events) {
      const w = e.who; if (!w) continue;
      if (e.kind === 'bounce' && e.power === 7) { raw++; if (T - lastHop[w.id] > 0.12) { heads++; if (++run[w.id] > 1) chain++; } lastHop[w.id] = T; } else if (e.kind === 'block') blocks++;
      else if (e.kind === 'dive') { const fx = -Math.sin(w.yaw), fz = -Math.cos(w.yaw); if (R.chars.some((o) => { const dx = o.pos.x - w.pos.x, dz = o.pos.z - w.pos.z, d = Math.hypot(dx, dz); return o !== w && o.active && d < 5 && (dx * fx + dz * fz) / d > 0.93; })) dives++; } else if (e.kind === 'bonk' && e.power === 7) hurt.push(w.id);
      else if (e.kind === 'shove') { shoves++; shover[w.id] = T; const v = hurt.shift(); if (v !== undefined) { shovedAt[v] = T; hitBy[v]++; } } else if (e.kind === 'fall' || (e.kind === 'out' && w.pos.y < R.level.killY)) { outs++; dead[w.id] = dead[w.id] || T; if (T - shovedAt[w.id] < 4) kills++; else if (T - shover[w.id] < 2.5) own++; }
    }
    R.level.world.events.length = 0;
  }
  ends.push(T); if (split) for (const c of R.chars) { (c.id & 1 ? good : poor).push(dead[c.id] || T); if (c.id & 1) scoreG += c.score; else scoreP += c.score; if (!dead[c.id] && c.id & 1) won++; }
}
const per = (n: number) => (n / seeds).toFixed(1);
console.log(`${id.padEnd(10)} ${firsts.length ? `first ${firsts.map((t) => t.toFixed(0)).join(' ')} ` : ''}ends ${ends.map((t) => t.toFixed(0)).join(' ')} | heads ${per(heads)} (again ${per(chain)}, events ${per(raw)}) | dives ${per(dives)} shoves ${per(shoves)} kills ${per(kills)}/${per(outs)} own ${per(own)} | block ${per(blocks)} plant ${((plants / alive) * 100).toFixed(1)}% | still ${((still / alive) * 100).toFixed(1)}% | ${((us / thinks) * 1000).toFixed(1)}us${def.kind === 'race' ? ` | finished ${((home / N / seeds) * 100).toFixed(0)}%` : ''}`);
if (split) console.log(`           skill 0.9 lasts ${mid(good).toFixed(1)}s (mean ${avg(good).toFixed(1)}), skill 0.25 ${mid(poor).toFixed(1)}s (mean ${avg(poor).toFixed(1)}); left standing ${won}/${seeds}${def.kind === 'points' ? ` score ${(scoreG / seeds / N * 2).toFixed(0)} v ${(scoreP / seeds / N * 2).toFixed(0)}` : ''}`);
if (human) console.log(`           shoved: person ${per(hitBy[0])} a round, the others ${(avg(hitBy.slice(1)) / seeds).toFixed(1)} on average, most ${per(Math.max(...hitBy.slice(1)))}`);
