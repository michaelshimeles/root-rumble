import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { makeRng } from '../src/core/rng';
import type { LevelDef } from '../src/levels/types';
import { Level } from '../src/kit/level';
import { ClockSync } from '../src/net/client';
import { NetMatch } from '../src/net/match';
import { capture, encSnap, encState, GroundIndex, JUMP_HELD, NO_WISH, packWish, readChar, readSnap, wishPush, wishYaw, type CharState } from '../src/net/protocol';
import { Character, noInput } from '../src/physics/character';
import { defaultLook } from '../src/view/looks';
import { Meter, netsim, pct, pilots, yard, type Client, type Pilot, type SimOpts } from '../scripts/netsim';

const measure = async (o: SimOpts) => { const M = new Meter(), r = await netsim({ ...o, onTick: (t, room, cs) => { cs.forEach((c, i) => c.match && M.own(i, c.match.myId)); M.onTick(t, room, cs); o.onTick?.(t, room, cs); } }); return { ...r, M: M.done(), all: M.total(), hits: M.tackles() }; };
const results = (c: Client) => c.msgs.flatMap((m) => (m.t === 'over' ? [m] : []));
/** same results everywhere, nobody listed twice or left out, and a place for every player */
function agreed(cs: Client[], fill: number) {
  const first = results(cs[0]); expect(first.length).toBeGreaterThan(0); let left = fill;
  for (const c of cs) { expect(results(c)).toEqual(first); expect(c.victory).not.toBeNull(); expect(c.victory!.id).toBe(cs[0].victory!.id); expect(c.victory!.place).toBeGreaterThan(0); }
  for (const r of first) { const all = [...r.safe, ...r.out]; expect(new Set(all).size).toBe(left); expect(all.length).toBe(left); left = r.safe.length; }
  expect(new Set(cs.map((c) => c.victory!.place)).size).toBe(cs.length);
}

describe('protocol', () => {
  const rng = makeRng(4), state = (id: number, over: Partial<CharState> = {}): CharState => ({ id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: rng.range(-300, 300), y: rng.range(-20, 60), z: rng.range(-300, 300), vx: rng.range(-30, 30), vy: rng.range(-30, 30), vz: rng.range(-30, 30), yaw: rng.range(-3.1, 3.1), modeT: 0, plant: 1.2, cp: 2, place: 0, score: 12.5, age: 9, wish: NO_WISH, ...over });
  const near = (a: CharState, b: Partial<CharState>, tol: Partial<Record<keyof CharState, number>>) => { for (const k of Object.keys(tol) as (keyof CharState)[]) expect(Math.abs((a[k] as number) - (b[k] as number)), k).toBeLessThanOrEqual(tol[k]!); };
  it('carries a report both ways', () => {
    for (const s of [state(3, { on: 700, wish: packWish({ ...noInput(), mx: 1, jump: true }) }), state(23, { mode: 'dive', grounded: false, modeT: 0.4 }), state(0, { mode: 'plant', plant: 0.55, cp: -1 }), state(1, { active: false, lost: true })]) {
      const r = readChar(new DataView(encState(2, 1234, s)), 6); near(s, r, { x: 0.006, y: 0.006, z: 0.006, vx: 0.002, vy: 0.002, vz: 0.002, yaw: 0.001, plant: 0.006, score: 0.05 });
      for (const k of ['id', 'mode', 'grounded', 'fluttering', 'active', 'lost', 'on', 'cp', 'age', 'wish'] as const) expect(r[k], k).toBe(s[k]); if (s.mode !== 'run') expect(r.modeT).toBeCloseTo(s.modeT, 1);
    }
  });
  it('packs a snapshot, skips whoever has not changed, and repeats them now and then', () => {
    const cs = [state(0, { on: 511, wish: JUMP_HELD }), state(23, { mode: 'stun', modeT: 0.3 }), state(5, { vx: 0, vy: 0, vz: 0 }), state(7, { active: false, eliminated: true, place: 24 })], first = readSnap(new DataView(encSnap(1, 3, cs))); expect(first.map((s) => s.id)).toEqual([0, 23, 5, 7]);
    first.slice(0, 3).forEach((r, i) => { near(cs[i], r as CharState, { x: 0.006, y: 0.006, z: 0.006, vx: 0.021, vy: 0.032, vz: 0.021, yaw: 0.013, cp: 0, score: 0.05, on: 0, age: 0, wish: 0 }); expect(r.mode).toBe(cs[i].mode); }); expect(first[3]).toMatchObject({ active: false, eliminated: true, place: 24 });
    let seen = 0; for (let t = 6; t < 66; t += 3) { cs[0].x += 0.1; cs[2].age = t % 7; const ids = readSnap(new DataView(encSnap(1, t, cs))).map((s) => s.id); expect(ids).toContain(0); if (ids.includes(5)) seen++; } expect(seen).toBeGreaterThan(2); expect(seen).toBeLessThan(8);
  });
  it('relays what a player wants through the server\'s copy of the character', () => {
    const b = new Level(yard('yard')), G = new GroundIndex(b), c = new Character(1, 'x'); c.remote = true; const w = packWish({ ...noInput(), mx: -0.6, mz: 0.2, jump: true });
    const r = readChar(new DataView(encState(1, 1, state(1, { wish: w }))), 6); c.setMode(r.mode); c.modeT = r.modeT; expect(capture(c, G).wish).toBe(w);
    expect(Math.abs(-Math.sin(wishYaw(w)) + 0.6 / Math.hypot(0.6, 0.2))).toBeLessThan(0.03); expect(wishPush(w)).toBeCloseTo(Math.hypot(0.6, 0.2), 1);
  });
});

describe('clock', () => {
  it('ignores a spike and notices that the machine slept', () => {
    const c = new ClockSync(), rng = makeRng(2); let t = 0; const ping = (up: number, down: number, shift: number) => { t += 1000; c.add(t, t + shift + up, t + up + down); };
    for (let i = 0; i < 8; i++) ping(60 + rng() * 20, 60 + rng() * 20, 5000); expect(Math.abs(c.offset - 5000)).toBeLessThan(10);
    for (let i = 0; i < 25; i++) { const was = c.offset; ping(i % 4 ? 60 + rng() * 20 : 460, 60 + rng() * 20, 5000); expect(Math.abs(c.offset - was)).toBeLessThan(10); } expect(Math.abs(c.offset - 5000)).toBeLessThan(10);
    c.atLeast(t + 5000 - 70, t); expect(Math.abs(c.offset - 5000)).toBeLessThan(10); c.atLeast(t + 35000 - 70, t); expect(Math.abs(c.offset - 35000)).toBeLessThan(90); ping(65, 70, 35000); expect(Math.abs(c.offset - 35000)).toBeLessThan(10);
  });
});

describe('online play', () => {
  it('plays a whole tournament at 60/20 ms with one result for everybody', async () => {
    const r = await measure({ mode: 'harvest', clients: 5, fill: 24, lag: 60, jitter: 20, seed: 1 }); agreed(r.cs, 24);
    expect(r.cs.every((c) => c.fixes === 0)).toBe(true); expect(pct(r.all.human, 0.5)).toBeLessThan(0.7); expect(pct(r.all.bot, 0.5)).toBeLessThan(0.35); expect(r.all.sunk / r.all.frames).toBeLessThan(0.01); expect(r.cs[0].bytesIn / (r.t / 1000)).toBeLessThan(8000);
  }, 60000); // about 5 s of work on a fast machine, 25 on a slow one
  it('plays a level at 150/80 ms', async () => { const r = await measure({ mode: 'pond', clients: 4, fill: 12, lag: 150, jitter: 80, seed: 2 }); agreed(r.cs, 12); expect(pct(r.all.human, 0.5)).toBeLessThan(1.7); }, 15000);
  it('shows erratic players smoothly, on their feet, with every hop and dive once', async () => {
    const r = await measure({ mode: 'yard', clients: 6, fill: 6, lag: 60, jitter: 20, seed: 1, levels: [yard('yard')], pilot: pilots.yard }), a = r.all;
    expect(pct(a.human, 0.5)).toBeLessThan(0.35); expect(pct(a.human, 0.95)).toBeLessThan(1.8); expect(a.pops / (a.frames / 3600)).toBeLessThan(250); expect(a.sunk / a.frames).toBeLessThan(0.005); expect(a.hover / a.grounded).toBeLessThan(0.03);
    for (const k of ['up', 'dive'] as const) { const all = a.right[k] + a.missed[k]; expect(all).toBeGreaterThan(50); expect(a.right[k] / all).toBeGreaterThan(0.95); expect(a.extra[k] / all).toBeLessThan(0.05); }
  });
  it('delivers dives that connect on screen, once and promptly', async () => {
    for (const [lag, jitter, wait] of [[60, 20, 220], [120, 60, 420]]) {
      const { hits: h } = await measure({ mode: 'brawl', clients: 6, fill: 6, lag, jitter, seed: 1, levels: [yard('brawl')], pilot: pilots.brawl }); expect(h.open).toBeGreaterThan(30); expect(h.lost / h.open).toBeLessThan(0.1); expect(h.doubles).toBe(0); expect(h.delay).toBeLessThan(wait);
    }
  });
  it('lets a planted player shrug off a dive, also just after letting go', () => {
    Level.headless = true; const info = { game: 'g', round: 1, of: 1, level: 'brawl', seed: 1, quota: 1, field: [0, 1].map((id) => ({ id, pid: id + 1, name: 'p', look: defaultLook() })), t0: 0, start: 1, colliders: 5 }; let now = 0; const M = new NetMatch({ serverNow: () => now, rtt: 140, send: () => {}, sendBin: () => {} }, info, yard('brawl'), 1), me = M.round.me!, hit = { t: 'bonk', nx: 1, nz: 0, p: 7, up: 4, by: 1 } as const, inp = noInput(); M.round.inputs.set(me.id, inp);
    const run = (ticks: number) => { for (let i = 0; i < ticks; i++) { now += 1000 / 60; M.pump(1 / 60); } }; expect(M.mismatch).toBe(false); run(60); inp.plant = true; run(10); expect(me.mode).toBe('plant'); M.message(hit); expect(me.mode).toBe('plant');
    run(30); inp.plant = false; run(4); expect(me.mode).toBe('run'); M.message(hit); expect(me.mode).toBe('run'); run(40); M.message(hit); expect(me.mode).toBe('stun');
  });
  it('lets two people push nose to nose without shaking or launching anybody', async () => {
    const lane: LevelDef = { ...yard('yard', 8), id: 'lane', build(b) { b.floor(0, 0, 60, 60, 0); for (const z of [-1, 1]) b.box(58, 3, 1, { x: 0, y: 1.5, z }); for (const x of [-0.6, 0.6]) b.spawns.push({ x, y: 0, z: 0, yaw: 0 }); b.finishLine(0, 0, 0); } };
    const push: Pilot = (M) => { const inp = noInput(), side = M.round.me!.pos.x < 0 ? 1 : -1; return () => { inp.mx = M.round.phase === 'play' ? side : 0; return inp; }; }, last: Vector3[] = []; let step = 0, high = 0, wide = 0, ticks = 0;
    await netsim({ mode: 'lane', clients: 2, fill: 2, lag: 60, jitter: 20, levels: [lane], pilot: push, onTick: (_t, room, cs) => { if (room.game?.round?.phase !== 'play') return; const me = cs.map((c) => c.match?.round.me); if (!me[0] || !me[1] || ++ticks < 120) return; me.forEach((c, i) => { if (last[i]) step = Math.max(step, last[i].distanceTo(c!.pos)); last[i] = c!.pos.clone(); high = Math.max(high, c!.pos.y); }); wide = Math.max(wide, me[0].pos.distanceTo(me[1].pos)); } });
    expect(ticks).toBeGreaterThan(300); expect(step).toBeLessThan(0.05); expect(high).toBeLessThan(0.05); expect(wide).toBeLessThan(1.3);
  });
  it('hands a body to a bot while its player is gone and back afterwards, without fuss', async () => {
    for (const gap of ['asleep', 'stall', 'mute'] as const) {
      let bot = 0, off = 0, far = 0, n = 0; const r = await netsim({ mode: 'yard', clients: 3, fill: 3, lag: 60, jitter: 20, seed: 3, levels: [yard('yard', 22)], pilot: pilots.yard, setup: (cs) => (cs[0][gap] = [9000, 14000]), onTick: (t, room, cs) => {
        const M = cs[0].match, R = room.game?.round; if (!M || !R || R.phase !== 'play') return; const c = R.chars.find((x) => x.id === M.myId)!; if (t > 12500 && t < 13900 && !c.remote) bot++;
        if (t > 15500 && t < 22000) { n++; if (!c.remote || M.round.away) off++; far = Math.max(far, Math.abs(M.round.tick - R.tick)); } } });
      expect(bot, gap).toBeGreaterThan(60); expect(n).toBeGreaterThan(200); expect(off, gap).toBe(0); expect(far, gap).toBeLessThan(4); expect(r.cs[0].fixes, gap).toBeLessThanOrEqual(3); agreed(r.cs, 3);
    }
  });
});
