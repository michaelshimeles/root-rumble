import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { makeRng } from '../src/core/rng';
import { FollowCam } from '../src/game/camera';
import { Round } from '../src/game/round';
import { belt, bouncer, crumbler, gate, launcher, log, mover, pendulum, puddle, pusher, rollers, slammer, spinner, tilter, turntable } from '../src/kit/parts';
import { Level } from '../src/kit/level';
import type { LevelDef } from '../src/levels/types';
import { Character, noInput, TUNE, type Input } from '../src/physics/character';

vi.setConfig({ testTimeout: 120_000 }); // the box is often busy
const DT = 1 / 60;
type Ctl = (i: number, c: Character) => Partial<Input>;
const idle: Ctl = () => ({});
const fwd: Ctl = () => ({ mz: -1 });

/** A level built inline from the real kit, with hand-driven characters. */
class Rig {
  L: Level; i = 0; ev: string[] = [];
  constructor(build: (b: Level) => void) {
    this.L = new Level({ id: 't', name: 't', tagline: '', hint: '', kind: 'race', duration: 60, theme: 'garden', build } as LevelDef, 1); this.L.phase = 'play';
  }
  add(x = 0, y = 0, z = 0, yaw = 0) { const c = new Character(this.L.world.characters.length, 'c'); c.reset(new Vector3(x, y, z), yaw); c.invuln = 0; this.L.world.characters.push(c); return c; }
  run(sec: number, ctl: Ctl = idle, each?: (c: Character, i: number) => void) {
    for (let n = Math.round(sec / DT); n > 0; n--, this.i++) {
      this.L.step(DT); this.L.world.step((c) => ({ ...noInput(), ...ctl(this.i, c) }), DT);
      for (const e of this.L.world.events) this.ev.push(e.kind); this.L.world.events.length = 0;
      if (each) for (const c of this.L.world.characters) each(c, this.i);
    }
  }
  count(k: string) { return this.ev.filter((e) => e === k).length; }
}
const flat = (b: Level, top = 0) => b.floor(0, 0, 120, 120, top);
const speed = (c: Character) => Math.hypot(c.vel.x, c.vel.z);

describe('movement numbers the levels are built on', () => {
  const jump = (hold: (c: Character) => boolean) => {
    const r = new Rig(flat), c = r.add(); r.run(0.3); let apex = 0, air = 0;
    for (let i = 0; i < 120; i++) { r.run(DT, () => ({ jump: i < 2 || hold(c) })); apex = Math.max(apex, c.pos.y); if (!c.grounded) air++; else if (i > 3) break; }
    return { apex, air: air * DT };
  };
  it('jump rises 2.1 m in 0.75 s; a tap is about half', () => {
    const j = jump((c) => c.vel.y > 0); expect(j.apex).toBeGreaterThan(2.05); expect(j.apex).toBeLessThan(2.2); expect(j.air).toBeCloseTo(0.74, 1);
    expect(jump(() => false).apex).toBeLessThan(1.2);
  });
  it('runs at 8 m/s, gets there fast, stops short, and turns round faster than it starts from rest twice', () => {
    const r = new Rig(flat), c = r.add(); r.run(0.2); r.run(0.15, fwd); expect(speed(c)).toBeGreaterThan(7.5); r.run(0.5, fwd); expect(speed(c)).toBeCloseTo(8, 3);
    r.run(0.2, () => ({ mz: 1 })); expect(c.vel.z).toBeGreaterThan(7); r.run(0.3, fwd); const z = c.pos.z; r.run(0.3); expect(speed(c)).toBeLessThan(0.05); expect(Math.abs(c.pos.z - z)).toBeLessThan(0.8);
  });
  const clears = (gap: number, flutter: boolean, late = 0) => {
    const r = new Rig((b) => { b.floor(0, 10, 12, 20); b.floor(0, -gap - 20, 12, 40); }), c = r.add(0, 0, 12); let j = -1;
    for (let i = 0; i < 260; i++) { if (j < 0 && c.pos.z < 0.15 - late) j = i; r.run(DT, () => ({ mz: -1, jump: j >= 0 && (flutter || i - j < 2 || c.vel.y > 0) })); if (c.pos.y < -3) return false; if (c.grounded && c.pos.z < -gap - 0.6) return true; }
    return false;
  };
  it('clears 6 m flat, not 7.2 m; flutter clears 9 m, not 10.6 m', () => {
    expect(clears(6, false)).toBe(true); expect(clears(7.2, false, 0.4)).toBe(false); expect(clears(9, true)).toBe(true); expect(clears(10.6, true, 0.4)).toBe(false);
  });
});

describe('riding', () => {
  /** where the feet are in the platform's own frame */
  const local = (c: Character, p: Vector3, q: Quaternion) => c.pos.clone().sub(p).applyQuaternion(q.clone().invert());
  it.each([
    ['vertical', [[0, 0, 0], [0, 6, 0]], 3], ['fast vertical', [[0, 0, 0], [0, 9, 0]], 2], ['horizontal', [[0, 0, 0], [12, 0, 0]], 4], ['diagonal', [[0, 0, 0], [8, 5, -6]], 3],
  ] as const)('%s mover: no slip, no jitter, never airborne', (_n, path, period) => {
    let m!: ReturnType<typeof mover>; const r = new Rig((b) => { m = mover(b, { path: path as any, period, size: [4, 0.4, 4] }); }), c = r.add(0.8, 0.02, -0.7); r.run(0.4);
    const at = local(c, m.pos, m.quat); let slip = 0, air = 0;
    r.run(12, idle, () => { slip = Math.max(slip, local(c, m.pos, m.quat).distanceTo(at)); if (!c.grounded) air++; });
    expect(air).toBe(0); expect(slip).toBeLessThan(0.01);
  });
  it('turntable: a minute at the rim without drifting off', () => {
    let m!: ReturnType<typeof turntable>; const r = new Rig((b) => { m = turntable(b, { at: [0, 0, 0], r: 6, speed: 1.6 }); }), c = r.add(4.5, 0.02, 0); r.run(1);
    const at = local(c, m.pos, m.quat); r.run(60); expect(c.grounded).toBe(true); expect(local(c, m.pos, m.quat).distanceTo(at)).toBeLessThan(0.02);
  });
  it('see-saw and shaking plates keep you planted on them', () => {
    const r = new Rig((b) => { tilter(b, { at: [0, 0, 0], size: [8, 0.4, 3] }); }), c = r.add(1.5, 0.02, 0); let air = 0; r.run(0.3); r.run(3, idle, () => { if (!c.grounded) air++; }); expect(air).toBe(0); expect(c.pos.y).toBeLessThan(-0.2);
  });
  it('jumping on the spot on a moving belt or platform lands you back on it', () => {
    let m!: ReturnType<typeof mover>; const r = new Rig((b) => { m = mover(b, { path: [[0, 0, 0], [40, 0, 0]], period: 20, size: [3, 0.4, 3], hold: 0 }); }), c = r.add(0, 0.02, 0); r.run(4);
    const x = c.pos.x - m.pos.x; r.run(DT * 2, () => ({ jump: true })); r.run(1); expect(c.grounded).toBe(true); expect(Math.abs(c.pos.x - m.pos.x - x)).toBeLessThan(1);
  });
  it('running on a turntable is as fast as running on the ground', () => {
    const r = new Rig((b) => { turntable(b, { at: [0, 0, 0], r: 20, speed: 0.4 }); }), c = r.add(0, 0.02, 3); r.run(0.3); r.run(0.6, fwd); expect(c.gait).toBeCloseTo(1, 1); expect(c.grounded).toBe(true);
  });
  it('a spinning log carries you off unless you run against it', () => {
    const mk = () => { const r = new Rig((b) => { log(b, { at: [0, -2, 0], r: 2, len: 10, speed: 1.2 }); }); return { r, c: r.add(0, 0.02, 0) }; };
    const a = mk(); a.r.run(2.5); expect(a.c.pos.y).toBeLessThan(-1); const b = mk(); b.r.run(3, (_i, c) => ({ mz: Math.max(-1, Math.min(1, -c.pos.z * 2 - 0.3)) })); expect(b.c.pos.y).toBeGreaterThan(-0.3);
  });
});

describe('ground', () => {
  const rise = Math.tan((35 * Math.PI) / 180) * 12;
  const hill = (b: Level) => { b.floor(0, 10, 10, 20); b.ramp([0, 0, 0], [0, rise, -12], 10); b.floor(0, -16, 10, 8, rise); b.ramp([0, rise, -20], [0, 0, -32], 10); b.floor(0, -42, 10, 20); };
  it('35 degree ramps, up over the crest and down, at full speed and glued to the ground', () => {
    const r = new Rig(hill), c = r.add(0, 0, 8); r.run(0.5, fwd); let air = 0, slow = 99, i0 = 0; const ys: number[] = [];
    r.run(5.4, fwd, (_c, i) => { i0 ||= i; if (!c.grounded) air++; slow = Math.min(slow, -c.vel.z); ys.push(c.pos.y); });
    expect(c.pos.z).toBeLessThan(-34); expect(air).toBe(0); expect(slow).toBeGreaterThan(7.6);
    let jerk = 0; for (let i = 2; i < ys.length; i++) jerk = Math.max(jerk, Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2])); expect(jerk).toBeLessThan(0.1);
  });
  it('standing on a ramp does not creep', () => { const r = new Rig(hill), c = r.add(0, rise / 2 + 0.3, -6); r.run(0.6); const p = c.pos.clone(); r.run(5); expect(c.pos.distanceTo(p)).toBeLessThan(0.005); });
  it('does not snag or hop on seams between flush boxes, floor or wall', () => {
    const r = new Rig((b) => { for (let i = 0; i < 30; i++) { b.floor(0, -i * 1.3, 6, 1.3); b.box(1, 3, 1.3, { x: 3, y: 1.5, z: -i * 1.3 }); } }), c = r.add(0, 0, 0); r.run(0.4, fwd);
    let air = 0, slow = 99, y0 = 9, y1 = -9; r.run(3.5, fwd, () => { if (!c.grounded) air++; slow = Math.min(slow, speed(c)); y0 = Math.min(y0, c.pos.y); y1 = Math.max(y1, c.pos.y); }); expect(air).toBe(0); expect(slow).toBeGreaterThan(7.95); expect(y1 - y0).toBeLessThan(0.002);
    const w = r.add(2, 0, 0); let ws = 99; r.run(0.5, (_i, k) => (k === w ? { mx: 0.6, mz: -0.8 } : {})); r.run(2.5, (_i, k) => (k === w ? { mx: 0.6, mz: -0.8 } : {}), (k) => { if (k === w) ws = Math.min(ws, -k.vel.z); }); expect(ws).toBeGreaterThan(6.2); expect(w.grounded).toBe(true);
  });
  it('walks over a 0.3 m kerb, is stopped by a 0.6 m one', () => {
    const go = (h: number) => { const r = new Rig((b) => { flat(b); b.floor(0, -8, 10, 8, h); }), c = r.add(); r.run(1, fwd); return c; };
    expect(go(0.3).pos.y).toBeCloseTo(0.3, 2); expect(go(0.6).pos.y).toBeLessThan(0.05);
  });
  it('steps down small kerbs without going airborne, and gets out of a crack it cannot fit in', () => {
    const r = new Rig((b) => { b.floor(0, 5, 10, 14, 0.25); b.floor(0, -12, 10, 20); }), c = r.add(0, 0.25, 4); r.run(0.3, fwd); let air = 0; r.run(1, fwd, () => { if (!c.grounded) air++; }); expect(c.pos.y).toBeCloseTo(0, 2); expect(air).toBeLessThan(8);
    const k = new Rig((b) => { b.floor(-5.4, 0, 10, 10); b.floor(5.4, 0, 10, 10); }), d = k.add(0, 0.5, 0); k.run(1); expect(d.grounded).toBe(true); k.run(0.3, () => ({ jump: true })); expect(d.pos.y).toBeGreaterThan(1);
  });
  it.each([[0.4, 0], [0.4, 0.37], [1, 0.11]])('no tunnelling at terminal speed through a %f m slab', (h, off) => {
    const r = new Rig((b) => { b.floor(0, 0, 10, 10, 0, { h }); }); for (let i = 0; i < 6; i++) { const c = r.add(i - 2.5, 60 + off + i * 0.09, 0); c.vel.y = -32; }
    r.run(4); for (const c of r.L.world.characters) { expect(c.grounded).toBe(true); expect(c.pos.y).toBeCloseTo(0, 2); }
  });
  it('no tunnelling through thin walls when thrown or dived at them', () => {
    const r = new Rig((b) => { flat(b); b.box(20, 6, 0.4, { y: 3, z: -4 }); }), a = r.add(-3, 0, 0), c = r.add(3, 0, 0); a.vel.set(0, 3, -30); c.vel.set(0, 0, 0);
    r.run(0.4, (_i, k) => (k === c ? { mz: -1, dive: true } : {}), (k) => expect(k.pos.z).toBeGreaterThan(-3.8)); r.run(1, idle, (k) => expect(k.pos.z).toBeGreaterThan(-3.8));
  });
});

describe('buttons', () => {
  const jumped = (press: number, start: (r: Rig) => Character, wait: number) => { const r = new Rig((b) => b.floor(0, 0, 10, 10)), c = start(r); r.run(wait); void press; return { r, c }; };
  it('jump buffer: pressed 0.1 s before landing still jumps, 0.25 s does not', () => {
    const go = (early: number) => { const { r, c } = jumped(0, (q) => q.add(0, 2, 0), 0); let t = 0; const probe = new Rig((b) => b.floor(0, 0, 10, 10)), p = probe.add(0, 2, 0); while (!p.grounded) { probe.run(DT); t += DT; } r.run(t - early); r.run(DT * 2, () => ({ jump: true })); r.run(0.5); void c; return r.count('jump'); };
    expect(go(0.1)).toBe(1); expect(go(0.25)).toBe(0);
  });
  it('coyote time: 0.08 s after the edge still jumps, 0.2 s does not', () => {
    const go = (late: number) => { const r = new Rig((b) => b.floor(0, 0, 10, 10)), c = r.add(0, 0, -2); while (c.grounded || r.i < 10) r.run(DT, fwd); r.run(late - DT, fwd); r.run(DT * 3, () => ({ mz: -1, jump: true })); return r.count('jump'); };
    expect(go(0.08)).toBe(1); expect(go(0.2)).toBe(0);
  });
  it('presses made while sliding or stunned fire as soon as control returns', () => {
    const r = new Rig(flat), c = r.add(); r.run(0.2); r.run(DT, () => ({ mz: -1, dive: true })); while (c.mode !== 'slide') r.run(DT); r.run(DT * 2, () => ({ jump: true })); r.run(0.3); expect(r.count('jump')).toBe(1);
    const s = new Rig(flat), d = s.add(); s.run(0.2); d.bonk(s.L.world, 1, 0, 11, 6); s.run(0.6); s.run(DT * 2, () => ({ jump: true })); s.run(0.25); expect(s.count('jump')).toBe(1);
  });
  it('dive lunges about 7 m and hands control back within 0.8 s', () => {
    const r = new Rig(flat), c = r.add(); r.run(0.3); r.run(DT, () => ({ mz: -1, dive: true })); let t = 0; while (c.mode !== 'run') { r.run(DT); t += DT; } expect(t).toBeLessThan(0.8); expect(-c.pos.z).toBeGreaterThan(6.5); expect(-c.pos.z).toBeLessThan(8);
  });
  it('holding forward after a launch goes at least as far as letting go', () => {
    const go = (ctl: Ctl) => { const r = new Rig(flat), c = r.add(); r.run(0.2); c.launch(r.L.world, 15, 0, -12); r.run(DT * 5, ctl); while (!c.grounded) r.run(DT, ctl); return -c.pos.z; };
    expect(go(fwd)).toBeGreaterThanOrEqual(go(idle) - 0.05); expect(go(() => ({ mz: 1 }))).toBeLessThan(go(idle) - 3);
  });
});

describe('squeezes', () => {
  it.each([[9, [3, 2, 3]], [0, [3, 2, 3]], [0, [6, 0.6, 6]]] as const)('slammer (knock %d, %j): never stuck, buried or launched', (knock, size) => {
    for (const x of [0, 0.4, 1.1, 1.6]) {
      const r = new Rig((b) => { flat(b); slammer(b, { at: [0, 0, 0], size: [...size], knock, lift: 4, period: 2 }); }), c = r.add(x, 0, 0.3); let top = 0, low = 0, fast = 0, jump = 0; const p = c.pos.clone();
      r.run(4, idle, () => { top = Math.max(top, c.pos.y); low = Math.min(low, c.pos.y); fast = Math.max(fast, c.vel.length()); jump = Math.max(jump, c.pos.distanceTo(p)); p.copy(c.pos); });
      expect(low).toBeGreaterThan(-0.05); expect(top).toBeLessThan(size[1] + 1.5); expect(fast).toBeLessThan(16); expect(jump).toBeLessThan(0.45);
    }
  });
  it('sheltering under a harmless press ends beside it, not in the floor', () => {
    const r = new Rig((b) => { flat(b); mover(b, { path: [[0, 5, 0], [0, 0.35, 0]], period: 4, size: [3, 0.35, 3], hold: 0.2 }); }), c = r.add(0.5, 0, 0); r.run(2.2); expect(c.pos.y).toBeGreaterThan(-0.05); expect(Math.abs(c.pos.x)).toBeGreaterThan(1.8); r.run(0.5, fwd); expect(speed(c)).toBeGreaterThan(7);
  });
  it('pusher against a wall lets you out sideways or over the top', () => {
    for (const knock of [13, 0]) {
      const r = new Rig((b) => { flat(b); pusher(b, { at: [-4, 1, 0], dir: [1, 0, 0], reach: 4, size: [2, 2, 3], knock }); b.box(1, 6, 12, { x: 2.0, y: 3 }); }), c = r.add(0.6, 0, 0.4); let fast = 0, jump = 0; const p = c.pos.clone();
      r.run(8, idle, () => { fast = Math.max(fast, c.vel.length()); jump = Math.max(jump, c.pos.distanceTo(p)); p.copy(c.pos); expect(c.pos.x).toBeLessThan(1.1); }); expect(fast).toBeLessThan(21); expect(jump).toBeLessThan(0.45); expect(c.pos.y).toBeGreaterThan(-0.05);
    }
  });
  it('a floor shooting up under you does not fling you', () => {
    const r = new Rig((b) => { mover(b, { path: [[0, 0, 0], [0, 4, 0]], period: 1, size: [4, 0.4, 4], hold: 0.1 }); }), c = r.add(0, 0.02, 0); let y = 0; r.run(5, idle, () => { y = Math.max(y, c.pos.y); }); expect(y).toBeLessThan(4.6);
  });
});

describe('obstacles', () => {
  const arena = (speedMs: number, len = 6) => (b: Level) => { flat(b); spinner(b, { at: [0, 0, 0], len, arms: 1, speed: speedMs / len, knock: 11 }); };
  it.each([4, 8, 14, 20])('spinner tip at %d m/s hits every time, once per pass, from any phase', (ms) => {
    for (let k = 0; k < 24; k++) { const r = new Rig(arena(ms)); const a = 0.6 + (k / 24) * 0.4, c = r.add(Math.sin(a) * 5.6, 0, Math.cos(a) * 5.6); r.run((1.2 * 6) / ms + 0.1, idle); expect(r.count('bonk'), `phase ${k}`).toBe(1); void c; }
  });
  it.each([6, 12, 20])('a well-timed jump clears a spinner at %d m/s', (ms) => {
    const r = new Rig(arena(ms)), a = Math.PI, c = r.add(Math.sin(a) * 5.4, 0, Math.cos(a) * 5.4); r.run(0.1);
    r.run(3, () => { const w = ms / 6, ang = (((r.L.t * w - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), t = (Math.PI * 2 - ang) / w; return { jump: t < 0.36 && t > 0.02 }; }); expect(r.count('bonk')).toBe(0); expect(r.count('jump')).toBeGreaterThan(0); void c;
  });
  it('nobody is dragged along by a bar: one hit, bounded speed', () => {
    const r = new Rig(arena(20)), c = r.add(5, 0, 1.5); let fast = 0; r.run(1.2, idle, () => { fast = Math.max(fast, speed(c)); }); expect(r.count('bonk')).toBe(1); expect(fast).toBeLessThan(17.5);
  });
  it('standing on a slow hub, or leaning on it, is harmless', () => {
    const r = new Rig((b) => { flat(b); spinner(b, { at: [0, 0, 0], len: 6, speed: 1.2 }); }), c = r.add(0, 1.3, 0); r.run(10); expect(r.count('bonk')).toBe(0); expect(c.pos.y).toBeCloseTo(1.25, 2); expect(Math.hypot(c.pos.x, c.pos.z)).toBeLessThan(0.05);
  });
  it('bouncers send you to the same height every time, wherever you fell from', () => {
    const tops: number[] = []; for (const h of [1, 2.37, 6.1]) { const r = new Rig((b) => { bouncer(b, { at: [0, 0, 0], r: 3, power: 16 }); }), c = r.add(0.2, h, 0); let up = false; r.run(6, idle, () => { if (up && c.vel.y <= 0) tops.push(c.pos.y); up = c.vel.y > 0; }); }
    expect(tops.length).toBeGreaterThan(9); expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(0.02); expect(tops[0]).toBeGreaterThan(4);
  });
  it('walking onto a pad flush with the floor bounces too', () => { const r = new Rig((b) => { b.floor(0, 5, 8, 10); bouncer(b, { at: [0, 0, -3], r: 3 }); }), c = r.add(0, 0, 3); let y = 0; r.run(1.5, fwd, () => { y = Math.max(y, c.pos.y); }); expect(y).toBeGreaterThan(3.8); });
  it('launch plates throw every time, by the velocity they were given', () => {
    for (const phase of [0, 0.31, 0.77]) { const r = new Rig((b) => { flat(b, -0.5); launcher(b, { at: [0, 0, 0], size: [4, 0.4, 4], velocity: [0, 15, -9], phase }); }), c = r.add(0.5, 0.02, 0); let y = 0, z = 0; r.run(4, idle, () => { y = Math.max(y, c.pos.y); z = Math.min(z, c.pos.z); }); expect(r.count('launch')).toBeGreaterThanOrEqual(1); expect(y).toBeGreaterThan(3.4); expect(y).toBeLessThan(4.6); expect(z).toBeLessThan(-6); }
  });
  it('jam slows and weakens jumps, butter slides, belts carry', () => {
    const jam = new Rig((b) => { flat(b); puddle(b, 'jam', 0, 0, 0, 10); }), j = jam.add(0, 0.1, 0); jam.run(0.8, fwd); expect(speed(j)).toBeCloseTo(8 * 0.42, 1); let y = 0; jam.run(1, () => ({ jump: true }), () => { y = Math.max(y, j.pos.y); }); expect(y).toBeLessThan(1.3); expect(y).toBeGreaterThan(0.8);
    const but = new Rig((b) => { flat(b); puddle(b, 'butter', 0, 0, 0, 40); }), u = but.add(0, 0.1, 20); but.run(3, fwd); const z = u.pos.z; but.run(0.5); expect(z - u.pos.z).toBeGreaterThan(3); expect(u.grounded).toBe(true);
    const bel = new Rig((b) => { belt(b, { at: [0, 0, 0], size: [6, 1, 60], velocity: [0, 0, 3] }); }), a = bel.add(0, 0, 0); bel.run(0.5); const z0 = a.pos.z; bel.run(1); expect(a.pos.z - z0).toBeCloseTo(3, 1); expect(a.gait).toBeLessThan(0.02); bel.run(1, fwd); const z1 = a.pos.z; bel.run(1, fwd); expect(z1 - a.pos.z).toBeCloseTo(5, 1);
  });
  it('wind drifts a standing character, never faster than they can run', () => {
    const go = (a: number, ctl: Ctl) => { const r = new Rig((b) => { flat(b); b.zone(200, 20, 200, 0, 5, 0, (c) => c.push(a, 0, 0, DT)); }), c = r.add(); r.run(0.5, ctl); const x = c.pos.x; r.run(1, ctl); return c.pos.x - x; };
    const soft = go(15, idle), hard = go(90, idle); expect(soft).toBeGreaterThan(1); expect(hard).toBeGreaterThan(soft); expect(hard).toBeLessThan(5.5); expect(go(90, () => ({ mx: -1 }))).toBeLessThan(-2);
  });
  it('sensors fire exactly once per step, even at speed', () => { let n = 0; const r = new Rig((b) => { b.zone(20, 200, 20, 0, 0, 0, () => { n++; }); }), c = r.add(0, 60, 0); c.vel.y = -30; r.run(1); expect(n).toBe(60); });
});

describe('planted', () => {
  it('shrugs off bars, wind and shoves without moving', () => {
    const r = new Rig((b) => { flat(b); spinner(b, { at: [0, 0, 0], len: 6, arms: 2, speed: 2.4 }); b.zone(50, 20, 50, 0, 5, 0, (c) => c.push(30, 0, 0, DT)); }), c = r.add(4, 0, 2); r.run(DT * 3, () => ({ plant: true })); const p = c.pos.clone();
    const o = r.add(2.4, 0, 2); r.run(1, (_i, k) => (k === c ? { plant: true } : { mx: 1 })); expect(c.mode).toBe('plant'); expect(c.pos.distanceTo(p)).toBeLessThan(0.35); expect(r.count('block')).toBeGreaterThan(0); void o;
  });
  it('runs out after 1.2 s and needs a fresh press', () => { const r = new Rig(flat), c = r.add(); r.run(0.2); r.run(1.4, () => ({ plant: true })); expect(c.mode).toBe('run'); r.run(3, () => ({ plant: true })); expect(r.count('plant')).toBe(1); r.run(0.1); r.run(0.1, () => ({ plant: true })); expect(c.mode).toBe('plant'); });
});

describe('each other', () => {
  it('dive tackles bowl people over, but bounce off a rooted one', () => {
    const go = (plant: boolean) => { const r = new Rig(flat), a = r.add(0, 0, 4), b = r.add(0, 0, 0); r.run(0.2); r.run(DT * 8, (_i, c) => (c === a ? { mz: -1, dive: true } : { plant })); r.run(0.5, (_i, c) => (c === a ? {} : { plant })); return { a, b, r }; };
    const t = go(false); expect(t.r.count('shove')).toBe(1); expect(t.b.pos.z).toBeLessThan(-2); const p = go(true); expect(p.r.count('bonk')).toBe(0); expect(Math.abs(p.b.pos.z)).toBeLessThan(0.1); expect(p.a.pos.z).toBeGreaterThan(0.8);
  });
  it('two divers meeting head on both go down, whoever is first in the list', () => { const r = new Rig(flat), a = r.add(0, 0, 3), b = r.add(0, 0, -3, Math.PI); r.run(0.2); r.run(0.45, (_i, c) => ({ mz: c === a ? -1 : 1, dive: true })); expect(a.mode).toBe('stun'); expect(b.mode).toBe('stun'); });
  it('two people in the air cannot keep each other up by bouncing on heads', () => {
    // each time one is about to come down, put the other right under it, as two laggy screens would
    const r = new Rig(flat), a = r.add(0, 6, 0), b = r.add(0.2, 4.9, 0); let air = 0; r.run(6, idle, (c, k) => { if (c !== a || k % 6) return; if (!a.grounded) { air++; if (a.vel.y < 0) { b.pos.set(a.pos.x + 0.1, a.pos.y - 1.2, a.pos.z); b.vel.set(0, 0, 0); } } });
    expect(a.grounded || a.pos.y < 1.5).toBe(true); expect(r.count('bounce')).toBeLessThanOrEqual(4); expect(air).toBeLessThan(40);
  });
  it('landing on a head hops you off it, the same height each time', () => { for (const h of [2.5, 4]) { const r = new Rig(flat); r.add(0, 0, 0); const t = r.add(0.1, h, 0); while (t.vel.y <= 0) r.run(DT); let y = 0; r.run(0.4, idle, () => { y = Math.max(y, t.pos.y); }); expect(r.count('bounce')).toBe(1); expect(y).toBeGreaterThan(1.8); expect(y).toBeLessThan(2.5); } });
  it('24 characters dropped on one spot spread out calmly and settle', () => {
    const r = new Rig(flat); for (let i = 0; i < 24; i++) r.add((i % 3) * 0.01, 0.02 + (i % 4) * 0.3, 0); let fast = 0; r.run(4, idle, (c) => { fast = Math.max(fast, c.vel.length()); }); const cs = r.L.world.characters;
    expect(fast).toBeLessThan(13); for (const c of cs) { expect(Math.hypot(c.pos.x, c.pos.z)).toBeLessThan(9); expect(speed(c)).toBeLessThan(0.05); expect(c.pos.y).toBeCloseTo(0, 2); }
    for (const a of cs) for (const b of cs) if (a.id < b.id) expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(0.75);
  });
  it('a crowd cannot push anyone through a thin wall', () => { const r = new Rig((b) => { flat(b); b.box(20, 6, 0.4, { y: 3, z: -4 }); }); for (let i = 0; i < 24; i++) r.add(((i % 6) - 2.5) * 0.7, 0, -3 + Math.floor(i / 6) * 0.8); r.run(5, fwd); for (const c of r.L.world.characters) expect(c.pos.z).toBeGreaterThan(-3.5); });
});

describe('anything goes', () => {
  it('16 button mashers in random obstacle yards: never through a floor or wall, never flung', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = makeRng(seed * 77), at = (y: number): [number, number, number] => [g.range(-11, 11), y, g.range(-11, 11)];
      const r = new Rig((b) => {
        b.floor(0, 0, 40, 40); for (const [x, z, w, d] of [[0, -14, 28, 1], [0, 14, 28, 1], [-14, 0, 1, 28], [14, 0, 1, 28]]) b.box(w, 14, d, { x, y: 7, z });
        const parts = [
          () => spinner(b, { at: at(0), len: g.range(3, 9), arms: g.int(1, 4), speed: g.range(-4, 4) }), () => slammer(b, { at: at(0), size: [g.range(1, 5), g.range(0.4, 3), g.range(1, 5)], period: g.range(1.2, 4), knock: g.chance(0.5) ? 0 : 9 }),
          () => pusher(b, { at: at(0.8), dir: [g.range(-1, 1), 0, g.range(-1, 1)], reach: g.range(1, 4), size: [2, 1.6, 2], knock: g.chance(0.5) ? 0 : 13 }), () => mover(b, { path: [at(0.3), at(g.range(0.3, 5))], period: g.range(3, 8), size: [3, 0.5, 3] }),
          () => turntable(b, { at: at(0.4), r: g.range(1, 5), speed: g.range(-3, 3) }), () => bouncer(b, { at: at(0.5), r: 1.5 }), () => pendulum(b, { at: at(7), len: 5.8, period: g.range(2, 4) }), () => log(b, { at: at(0.6), r: 1, len: 6, speed: g.range(-4, 4) }),
          () => rollers(b, { path: [[-12, 1, g.range(-9, 9)], [12, 1, g.range(-9, 9)]], r: 1, every: 2, speed: g.range(4, 12) }), () => tilter(b, { at: at(1.4), size: [6, 0.4, 3] }), () => gate(b, { at: at(0), size: [4, 2.5, 0.6] }), () => crumbler(b, { at: at(1), size: [3, 0.4, 3], respawn: 1 }),
        ]; for (let i = 0; i < 9; i++) g.pick(parts)();
      }), held = new Map<number, Partial<Input>>(); for (let i = 0; i < 16; i++) r.add(g.range(-12, 12), 7 + g.range(0, 3), g.range(-12, 12));
      r.run(10, (_i, c) => { if (g.chance(0.05)) { const a = g.range(0, 6.28); held.set(c.id, { mx: Math.sin(a), mz: Math.cos(a), jump: g.chance(0.4), dive: g.chance(0.2), plant: g.chance(0.15) }); } return held.get(c.id) ?? {}; }, (c) => {
        const ok = c.pos.y > -0.1 && Math.abs(c.pos.x) < 14 && Math.abs(c.pos.z) < 14 && speed(c) < 28; if (!ok) throw new Error(`yard ${seed}: c${c.id} at ${c.pos.toArray()} v ${c.vel.toArray()} ${c.mode}`);
      });
    }
  });
});

describe('determinism', () => {
  const chaos: LevelDef = { id: 'c', name: 'c', tagline: '', hint: '', kind: 'survival', duration: 90, theme: 'garden', build(b) {
    b.cyl(16, 1, { y: -0.5 }); b.spawnRing(0, 0, 0, 9); b.arena = { center: new Vector3(), radius: 14 }; spinner(b, { at: [0, 0, 0], len: 13, speed: 1.6 }); slammer(b, { at: [7, 0, 0], size: [3, 2, 3] }); pusher(b, { at: [-9, 0.8, 0], dir: [1, 0, 0], reach: 3, size: [2, 1.6, 4] });
    bouncer(b, { at: [0, 0.2, 9], r: 1.6 }); mover(b, { path: [[0, 0.4, -8], [6, 2, -8]], period: 4, size: [3, 0.4, 3] }); puddle(b, 'butter', -5, 0, 6, 3); b.killY = -6;
  } };
  const play = () => {
    const R = new Round(chaos, Array.from({ length: 24 }, (_, i) => ({ id: i, name: 'b' + i, isBot: i > 0, skill: 0.5 })), 0, 7), rng = makeRng(3); R.start(); let h = 0, fast = 0;
    for (let i = 0; i < 60 * 60; i++) { if (i % 20 === 0) R.inputs.set(0, { mx: rng.range(-1, 1), mz: rng.range(-1, 1), jump: rng.chance(0.4), dive: rng.chance(0.2), plant: rng.chance(0.1) }); R.step(); R.level.world.events.length = 0; for (const c of R.chars) { h = Math.imul(h ^ Math.round((c.pos.x + c.pos.y * 3 + c.pos.z * 7) * 1e6), 16777619) | 0; if (c.active) fast = Math.max(fast, speed(c)); } }
    return { h, fast, pos: R.chars.map((c) => c.pos.toArray()) };
  };
  it('60 s of a full chaotic round is identical twice over, finite and bounded', () => { const a = play(), b = play(); expect(b).toEqual(a); expect(a.pos.flat().every(Number.isFinite)).toBe(true); expect(a.fast).toBeLessThan(24); });
});

describe('camera', () => {
  /** plays a rig like the app does: uneven frames, fixed steps, interpolated target */
  const film = (r: Rig, c: Character, sec: number, ctl: Ctl, o: { yaw?: number; pitch?: number; even?: boolean } = {}, each?: (cam: FollowCam, dt: number, at: Vector3) => void) => {
    const cam = new FollowCam(new PerspectiveCamera(62, 16 / 9, 0.1, 600)), g = makeRng(5), at = new Vector3(); let acc = 0;
    for (let t = 0; t < sec; ) { const dt = o.even ? DT : g.pick([1 / 144, 1 / 60, 1 / 60, 1 / 45, 1 / 30]); t += dt; acc += dt; while (acc >= DT) { r.run(DT, ctl); acc -= DT; } at.lerpVectors(c.prev, c.pos, acc / DT); cam.update(at, o.yaw ?? 0, o.pitch ?? 0.42, r.L.world, dt, speed(c)); each?.(cam, dt, at); }
    return cam;
  };
  it('holds the runner steady in the middle of the screen with uneven frame times', () => {
    const r = new Rig((b) => b.floor(0, -100, 12, 300)), c = r.add(); let t = 0, lo = 9, hi = -9; film(r, c, 4, fwd, {}, (cam, dt, at) => { t += dt; if (t > 2) { const z = cam.focus.z - at.z; lo = Math.min(lo, z); hi = Math.max(hi, z); } });
    expect(hi - lo).toBeLessThan(0.03); expect(Math.max(Math.abs(hi), Math.abs(lo))).toBeLessThan(0.05);
  });
  it('rides platforms and climbs kerbs without shaking', () => {
    const smoothness = (r: Rig, c: Character, ctl: Ctl) => { const p: Vector3[] = []; film(r, c, 5, ctl, { even: true }, (cam) => p.push(cam.cam.position.clone())); let j = 0; for (let i = 60; i < p.length; i++) j = Math.max(j, p[i].clone().addScaledVector(p[i - 1], -2).add(p[i - 2]).length()); return j; };
    const a = new Rig((b) => { mover(b, { path: [[0, 0, 0], [6, 5, 0]], period: 5, size: [4, 0.4, 4] }); }); expect(smoothness(a, a.add(0, 0.02, 0), idle)).toBeLessThan(0.012);
    const s = new Rig((b) => { for (let i = 0; i < 30; i++) b.floor(0, 2 - i * 1.5, 8, 1.5, i * 0.25); }); expect(smoothness(s, s.add(0, 0.3, 1), fwd)).toBeLessThan(0.03);
  });
  it('never sits inside or under the floor, whatever the pitch', () => { for (const pitch of [-0.25, 0, 0.3, 1.3]) { const r = new Rig(flat), c = r.add(); film(r, c, 1.5, () => ({ mz: -1, jump: true }), { pitch }, (cam) => expect(cam.cam.position.y).toBeGreaterThan(0.1)); } });
  it('eases in when a wall comes between, stays out of it, and does not pop', () => {
    const r = new Rig((b) => { flat(b); b.box(8, 9, 1, { x: 8, y: 4.5, z: -10 }); }), c = r.add(3, 0, -14); let prev = -1, step = 0, inside = 0; const n = new Vector3();
    film(r, c, 2.5, () => ({ mx: 1 }), { even: true }, (cam) => { const d = cam.cam.position.distanceTo(cam.focus); if (prev > 0) step = Math.max(step, Math.abs(d - prev)); prev = d; if (r.L.world.colliders[1].distance(cam.cam.position, n) < 0) inside++; }); expect(step).toBeLessThan(0.75); expect(inside).toBeLessThan(6); expect(Math.abs(c.pos.x)).toBeGreaterThan(10);
  });
  it('frames arenas wider than courses, and cuts on a respawn', () => {
    const go = (build: (b: Level) => void) => { const r = new Rig(build), c = r.add(); const cam = film(r, c, 1, idle); return cam.cam.position.distanceTo(cam.focus); }; expect(go((b) => { b.cyl(16, 1, { y: -0.5 }); })).toBeGreaterThan(go((b) => { b.floor(0, 0, 12, 200); }) + 1.5);
    const cam = new FollowCam(new PerspectiveCamera()), at = new Vector3(); cam.update(at, 0, 0.4, null, DT); at.set(0, 0, 80); cam.update(at, 0, 0.4, null, DT); expect(cam.focus.z).toBeCloseTo(80, 5);
  });
});
