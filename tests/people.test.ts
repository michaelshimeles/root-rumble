/** Bots switched off: only people play, and nobody is ever played by a bot. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Level } from '../src/kit/level';
import type { LevelDef } from '../src/levels/types';
import { encState, NO_WISH, VERSION, type CharState, type RoomInfo, type ToClient, type ToServer } from '../src/net/protocol';
import { defaultLook } from '../src/view/looks';
import type { Game } from '../server/game';
import { Hub, type Session } from '../server/hub';

beforeAll(() => { Level.headless = true; });
const race: LevelDef = { id: 'flat', name: 'flat', tagline: '', hint: '', kind: 'race', duration: 60, theme: 'garden', build(b) { b.floor(0, -100, 40, 260, 0); b.spawnGrid(0, 0, 10, 8); b.finishLine(0, 0, -180, 30); b.path([10, -90, -182].map((z) => ({ x: 0, y: 0, z, spread: 8 }))); } };
const arena = (over: Partial<LevelDef> = {}): LevelDef => ({ id: 'arena', name: 'arena', tagline: '', hint: '', kind: 'survival', duration: 20, theme: 'garden', build(b) { b.floor(0, 0, 40, 40, 0); b.spawnGrid(0, 0, 0, 6); }, ...over });

class Tab {
  got: ToClient[] = []; s: Session; open = true;
  constructor(public w: World, name: string, token?: string) { this.s = w.hub.connect({ ip: '', text: (x) => { if (this.open) this.got.push(JSON.parse(x)); }, bin: () => {}, close: () => { this.open = false; } }); this.say({ t: 'hello', v: VERSION, name, look: defaultLook(), token }); }
  say(m: ToServer) { this.s.text(JSON.stringify(m)); }
  drop() { this.open = false; this.s.closed(); }
  last<T extends ToClient['t']>(t: T) { return this.got.filter((m): m is Extract<ToClient, { t: T }> => m.t === t).at(-1); }
  get room(): RoomInfo | null { return this.last('room')?.room ?? null; }
  get pid() { return this.last('welcome')!.pid; }
  get game() { return (this.w.hub.rooms.get(this.room!.code)!.game ?? null) as Game | null; }
  get id() { return this.last('round')!.info.field.find((e) => e.pid === this.pid)!.id; }
  get me() { return this.game!.round!.chars.find((c) => c.id === this.id)!; }
  /** stand still, as an idle client does */
  report() { if (!this.open || !this.room || !this.last('round') || !this.game?.round || !this.game.playing(this.s.person!) || !this.me.remote) return; const c = this.me, s: CharState = { id: c.id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: c.pos.x, y: c.pos.y, z: c.pos.z, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, plant: 1, cp: -1, place: 0, score: 0, age: 0, wish: NO_WISH }; this.s.binary(new Uint8Array(encState(this.last('round')!.info.round, this.game.round!.tick, s))); }
}
class World {
  t = 1000; tabs: Tab[] = []; hub: Hub; crashes: unknown[] = [];
  constructor(levels: LevelDef[]) { this.hub = new Hub({ levels, now: () => this.t, pace: 0.1, log: (ev, d) => { if (/crash/.test(ev)) this.crashes.push(d); } }); }
  tab(name = 'P', token?: string) { const c = new Tab(this, name, token); this.tabs.push(c); return c; }
  run(seconds: number) { for (let i = 0; i < seconds * 60; i++) { this.t += 1000 / 60; this.hub.tick(); if (i % 2) for (const p of this.tabs) p.report(); if (i % 300 === 0) this.hub.sweep(); } }
  until(f: () => unknown, seconds = 200) { for (let i = 0; !f(); i++) { if (i > seconds * 4) throw new Error('waited in vain'); this.run(0.25); } }
  garden(n: number, opts: Partial<RoomInfo['opts']> = {}) { const ps = Array.from({ length: n }, (_, i) => this.tab('P' + i)); ps[0].say({ t: 'create' }); ps[0].say({ t: 'opts', opts: { fill: 0, ...opts } }); for (const p of ps.slice(1)) p.say({ t: 'join', code: ps[0].room!.code }); this.run(0.5); return ps; }
}
const playing = (w: World, p: Tab) => { p.say({ t: 'start' }); w.until(() => p.game?.round?.phase === 'play', 30); };

describe('a garden without bots', () => {
  it('waits for a second person instead of slipping a bot in', () => {
    const w = new World([race]), [a] = w.garden(1); a.say({ t: 'start' }); expect(a.game).toBeNull(); expect(a.last('error')!.text).toMatch(/bots/i);
    const b = w.tab('B'); b.say({ t: 'join', code: a.room!.code }); a.say({ t: 'start' }); expect(a.last('round')!.info.field.map((e) => e.pid).sort()).toEqual([a.pid, b.pid].sort());
  });
  it('does not count somebody who is away as the second person', () => { const w = new World([race]), [a, b] = w.garden(2); b.drop(); w.run(0.5); a.say({ t: 'start' }); expect(a.game).toBeNull(); });
  it('leaves a dropped player standing, and hands the body back on return', () => {
    const w = new World([race]), [a, b] = w.garden(3, { mode: 'flat' }); playing(w, a); const c = b.me, z = c.pos.z, token = b.last('welcome')!.token; b.drop(); w.run(6); expect(c.isBot).toBe(false); expect(c.eliminated).toBe(false); expect(Math.abs(c.pos.z - z)).toBeLessThan(0.3);
    const again = w.tab('P1', token); w.run(0.5); expect(again.last('fix')).toBeDefined(); expect(c.remote).toBe(true); expect(a.me.eliminated).toBe(false);
  });
  it('takes somebody out who leaves, or stays away too long', () => {
    const w = new World([race]), [a, b, c, d] = w.garden(5, { mode: 'flat' }); playing(w, a); const B = b.me, C = c.me; b.say({ t: 'leave' }); w.run(0.1); expect(B.eliminated).toBe(true); expect(B.isBot).toBe(false); expect(a.game!.round!.phase).toBe('play');
    c.drop(); w.run(10); expect(C.eliminated).toBe(false); expect(C.isBot).toBe(false); const D = d.me; w.until(() => C.eliminated, 12); w.run(0.1); expect(D.finished).toBe(true); // three places for the three who are left
  });
  it('stops a round once everybody left in it is through', () => { const w = new World([race]), [a, b] = w.garden(2, { mode: 'flat' }); playing(w, a); b.say({ t: 'leave' }); w.run(0.2); expect(a.me.finished).toBe(true); expect(a.me.place).toBe(1); w.until(() => a.last('victory')); expect(a.last('victory')!.pid).toBe(a.pid); expect(w.crashes).toEqual([]); });
  it('never has a bot in any round of a tournament, whoever leaves on the way', () => {
    const short = [race, { ...race, id: 'g2' }].map((l) => ({ ...l, duration: 6 })), v = new World([...short, arena({ duration: 4 }), arena({ id: 'final', final: true, duration: 4 })]), ps = v.garden(12); let rounds = 0;
    ps[0].say({ t: 'start' }); const seen = new Set<number>();
    v.until(() => { const g = ps[0].game, R = g?.round, info = ps[0].last('round')?.info; if (R && info && !seen.has(info.round)) { seen.add(info.round); rounds++; const here = v.tabs.filter((p) => p.room && p.open).map((p) => p.pid); expect(info.field.every((e) => e.pid && here.includes(e.pid))).toBe(true); expect(R.chars.some((c) => c.isBot)).toBe(false); ps[ps.length - rounds].say({ t: 'leave' }); } if (R) expect(R.chars.some((c) => c.isBot)).toBe(false); return ps[0].last('victory'); }, 400);
    expect(rounds).toBeGreaterThan(1); expect(v.crashes).toEqual([]);
  });
  it('survives everybody dropping out at the same moment', () => { const w = new World([race]), ps = w.garden(3, { mode: 'flat' }); playing(w, ps[0]); for (const p of ps) p.drop(); w.run(30); expect(w.crashes).toEqual([]); });
  it('still fills up with bots when they are on', () => { const w = new World([race]), [a] = w.garden(1, { fill: 8, mode: 'flat' }); playing(w, a); expect(a.game!.round!.chars.filter((c) => c.isBot)).toHaveLength(7); });
});

describe('quick play without bots', () => {
  const quick = (p: Tab, bots?: boolean) => p.say({ t: 'quick', bots });
  it('keeps the two kinds of open garden apart', () => { const w = new World([race]), [a, b, c, d] = [w.tab(), w.tab(), w.tab(), w.tab()]; quick(a, false); quick(b); quick(c, false); quick(d, true); expect(a.room!.opts.fill).toBe(0); expect(b.room!.opts.fill).toBe(24); expect(c.room!.code).toBe(a.room!.code); expect(d.room!.code).toBe(b.room!.code); });
  it('starts by itself only once two people are there', () => {
    const w = new World([race]), a = w.tab(); quick(a, false); expect(a.room!.startsIn).toBeNull(); w.run(6); expect(a.game).toBeNull(); const b = w.tab(); quick(b, false); w.run(0.5); expect(a.room!.startsIn).toBeGreaterThan(0);
    b.say({ t: 'leave' }); w.run(0.5); expect(a.room!.startsIn).toBeNull(); w.run(4); expect(a.game).toBeNull(); const c = w.tab(); quick(c, false); w.run(3); expect(a.game).not.toBeNull(); expect(a.last('round')!.info.field).toHaveLength(2);
  });
  it('would rather watch other people for a moment than sit in an empty garden', () => { const w = new World([race]), [a, b] = [w.tab(), w.tab()]; quick(a, false); quick(b, false); w.run(3); expect(a.game).not.toBeNull(); const c = w.tab(); quick(c, false); expect(c.room!.code).toBe(a.room!.code); });
  it('opens a garden with a code without bots when asked to', () => { const w = new World([race]), a = w.tab(), b = w.tab(); a.say({ t: 'create', bots: false }); expect(a.room!.opts.fill).toBe(0); b.say({ t: 'create' }); expect(b.room!.opts.fill).toBe(24); });
});
