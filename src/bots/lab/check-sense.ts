/** Checks sense.ts against the truth: predicted poses vs where things really went, ground rays vs collider distances. */
import { Vector3 } from 'three';
import { Level } from '../../kit/level';
import { makeRng } from '../../core/rng';
import { senseFor, KDT } from '../sense';
import { ARENAS, RACES } from './courses';
for (const def of [...RACES, ...ARENAS]) {
  const L = new Level(def, 1), S = senseFor(L), log: { due: number; i: number; x: number; y: number; z: number; q: number[]; k: number }[] = [], err = [0, 0], cnt = [0, 0], worst = [0, 0]; L.phase = 'play';
  for (let s = 0; s < 60 * 25; s++) {
    L.step(1 / 60); S.update();
    for (let j = log.length - 1; j >= 0; j--) if (log[j].due === s) { const e = log.splice(j, 1)[0], b = S.tracks[e.i].body; if (!b.enabled) continue; const d = b.pos.distanceTo(new Vector3(e.x, e.y, e.z)) + Math.acos(Math.min(1, Math.abs(b.quat.x * e.q[0] + b.quat.y * e.q[1] + b.quat.z * e.q[2] + b.quat.w * e.q[3]))) * 2 * Math.min(6, S.tracks[e.i].rad); const g = s > 60 * 14 ? 1 : 0; err[g] += d; cnt[g]++; worst[g] = Math.max(worst[g], d); }
    if (s % 11 === 0) S.tracks.forEach((t, i) => { if (!t.moving || !t.body.enabled) return; for (const k of [3, 6, 9]) { const P = t.at(k, S.tick), o = k * 8; if (P[o + 7]) log.push({ due: s + Math.round(k * KDT * 60), i, k, x: P[o], y: P[o + 1], z: P[o + 2], q: [P[o + 3], P[o + 4], P[o + 5], P[o + 6]] }); } });
  }
  // rays: the point just above a hit must be that far from the collider, and nothing solid may sit between
  const r = makeRng(5); let bad = 0, hits = 0; const n = new Vector3();
  for (let i = 0; i < 4000; i++) { const x = r.range(-14, 20), z = r.range(-110, 14), top = r.range(-1, 14), y = S.ground(x, z, top, 30); if (y === -Infinity || S.ny < 0.5) continue; hits++; const d = Math.abs(S.hit!.distance(new Vector3(x, y, z), n)); if (d > 0.02) bad++; }
  console.log(def.id.padEnd(10), 'tracks', S.tracks.length, 'learned', S.tracks.filter((t) => t.lag).length, '| mean/worst error early', (err[0] / (cnt[0] || 1)).toFixed(2), worst[0].toFixed(1), 'later', (err[1] / (cnt[1] || 1)).toFixed(2), worst[1].toFixed(1), '| rays', hits, 'bad', bad);
}
