import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/core/rng';
import { planHarvest, QUOTAS } from '../src/game/harvest';
import { Round } from '../src/game/round';
import { loadLevels } from '../src/levels';
import type { LevelDef } from '../src/levels/types';

const flat = (over: Partial<LevelDef>): LevelDef => ({ id: 't', name: 't', tagline: '', hint: '', kind: 'survival', duration: 5, theme: 'garden', build(b) { b.floor(0, 0, 60, 60, 0); b.spawnGrid(0, 0, 0, 6); b.finishLine(0, 0, -25); }, ...over });
const people = (n: number) => Array.from({ length: n }, (_, id) => ({ id, name: 'p' + id, isBot: false, skill: 1 }));
const play = (R: Round, s: number) => { for (let i = 0; i < s * 60 && R.phase !== 'over'; i++) R.step(); };
const places = (R: Round) => R.chars.map((c) => c.place).sort((a, b) => a - b);

describe('round results', () => {
  it('gives everyone a distinct final place', () => {
    for (const def of [flat({}), flat({ final: true }), flat({ kind: 'points' }), flat({ kind: 'race' })]) {
      const R = new Round(def, people(8), def.final ? 1 : 5, 3); R.start(); play(R, 6);
      expect(R.phase).toBe('over'); expect(places(R)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });
  it('ranks later eliminations higher: last to fall is runner-up', () => {
    const R = new Round(flat({ final: true, duration: 60 }), people(4), 1, 1); R.start();
    for (const id of [2, 0, 3]) { R.chars[id].pos.set(200, -50, 0); R.step(); }
    expect(R.chars.map((c) => c.place)).toEqual([3, 1, 4, 2]);
  });
  it('saves whoever had fallen least when everybody drops at once', () => {
    const R = new Round(flat({ final: true, duration: 60 }), people(4), 1, 1); R.start();
    R.chars.forEach((c, i) => c.pos.set(200 + i * 5, i === 0 ? -20 : -40, 0)); R.step();
    expect(R.safe.map((c) => c.id)).toEqual([0]);
  });
  it('does not hand timed-out ties to player 0', () => {
    const wins = new Set<number>(); for (let seed = 1; seed <= 12; seed++) { const R = new Round(flat({ final: true, duration: 0.5 }), people(5), 1, seed); R.start(); play(R, 2); wins.add(R.safe[0].id); }
    expect(wins.size).toBeGreaterThan(2);
  });
  it('keeps survivors on the field to celebrate', () => {
    const R = new Round(flat({ duration: 1 }), people(3), 3, 1); R.start(); play(R, 3); let hop = 0; for (let i = 0; i < 90; i++) { R.step(); hop = Math.max(hop, R.chars[0].pos.y); }
    expect(R.chars.every((c) => c.active)).toBe(true); expect(hop).toBeGreaterThan(0.5);
  });
});
describe('harvest', () => {
  it('always plans four different rounds ending in a final', async () => {
    const levels = await loadLevels(); expect(levels).toHaveLength(10);
    for (let s = 1; s < 60; s++) { const p = planHarvest(levels, makeRng(s)); expect(p).toHaveLength(QUOTAS.length); expect(new Set(p).size).toBe(4); expect(p.map((l) => !!l.final)).toEqual([false, false, false, true]); }
  });
});
