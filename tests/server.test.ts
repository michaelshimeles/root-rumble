/** The game server without sockets and (almost) without waiting: every clock here is a number we push forward. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BotBrain } from '../src/bots/brain';
import { makeRng } from '../src/core/rng';
import { quotasFor } from '../src/game/harvest';
import { STEP } from '../src/game/round';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';
import type { LevelDef } from '../src/levels/types';
import { NetMatch } from '../src/net/match';
import { Bin, encPing, encState, NO_WISH, VERSION, type CharState, type RoomInfo, type ToClient, type ToServer } from '../src/net/protocol';
import { defaultLook } from '../src/view/looks';
import { addressOf, originOk } from '../server/http';
import { Hub, type Session } from '../server/hub';
import type { Game } from '../server/game';
import type { Room } from '../server/room';
import { Pool } from '../server/pool';
import { Stats } from '../server/stats';

type Of<T extends ToClient['t']> = Extract<ToClient, { t: T }>;
let real: LevelDef[] = [];
beforeAll(async () => { Level.headless = true; real = await loadLevels(); });

const ground = (over: Partial<LevelDef> = {}): LevelDef => ({ id: 'flat', name: 'flat', tagline: '', hint: '', kind: 'race', duration: 60, theme: 'garden', ...over,
  build(b) { b.floor(0, -100, 40, 260, 0); b.spawnGrid(0, 0, 10, 8); for (const z of [-30, -60, -90, -120, -150]) b.checkpoint(0, 0, z, 30); b.finishLine(0, 0, -180, 30); b.path([10, -30, -60, -90, -120, -150, -182].map((z) => ({ x: 0, y: 0, z, spread: 8 }))); } });
const arena = (over: Partial<LevelDef> = {}): LevelDef => ({ id: 'arena', name: 'arena', tagline: '', hint: '', kind: 'survival', duration: 20, theme: 'garden', build(b) { b.floor(0, 0, 40, 40, 0); b.spawnGrid(0, 0, 0, 6); }, ...over });

/** A server in a box: its clock, its people, and everything they were told. */
class World {
  t = 1000; hub: Hub; log: { ev: string; data: Record<string, unknown> }[] = []; tabs: Tab[] = []; onStep: (() => void) | null = null;
  constructor(levels: LevelDef[], o: Partial<ConstructorParameters<typeof Hub>[0]> = {}) { this.hub = new Hub({ levels, now: () => this.t, pace: 0.1, log: (ev, data = {}) => this.log.push({ ev, data }), ...o }); }
  run(seconds: number, dt = 1000 / 60) { const end = this.t + seconds * 1000; let sweep = this.t; while (this.t < end) { this.t += dt; this.hub.tick(); this.onStep?.(); if (this.t - sweep > 5000) { sweep = this.t; this.hub.sweep(); } } }
  until(f: () => unknown, seconds = 300) { const end = this.t + seconds * 1000; while (!f()) { if (this.t > end) throw new Error('waited in vain'); this.run(1 / 60); } }
  tab(name = 'P', o: { ip?: string; token?: string; v?: number } = {}) { const c = new Tab(this, o.ip ?? ''); this.tabs.push(c); c.say({ t: 'hello', v: o.v ?? VERSION, name, look: defaultLook(), token: o.token }); return c; }
  /** a garden with a code and n people; the first one opened it */
  garden(n: number, opts: Partial<RoomInfo['opts']> = {}) { const ps = Array.from({ length: n }, (_, i) => this.tab('P' + i)); ps[0].say({ t: 'create' }); ps[0].say({ t: 'opts', opts }); for (const p of ps.slice(1)) p.say({ t: 'join', code: ps[0].room!.code }); return ps; }
}
class Tab {
  got: ToClient[] = []; bins: ArrayBuffer[] = []; closed: number | null = null; s: Session;
  constructor(public w: World, ip: string) { this.s = w.hub.connect({ ip, text: (x) => { if (this.closed === null) this.got.push(JSON.parse(x)); }, bin: (b) => { if (this.closed === null) this.bins.push(b); }, close: (code) => { if (this.closed === null) { this.closed = code; this.s.closed(); } } }); }
  say(m: ToServer) { this.s.text(JSON.stringify(m)); }
  drop() { this.closed = 1006; this.s.closed(); }
  all<T extends ToClient['t']>(t: T) { return this.got.filter((m): m is Of<T> => m.t === t); }
  last<T extends ToClient['t']>(t: T) { return this.all(t).at(-1); }
  get room() { return this.last('room')?.room ?? null; } get pid() { return this.last('welcome')!.pid; } get token() { return this.last('welcome')!.token; }
  get server(): Room { return this.w.hub.rooms.get(this.room!.code)!; } get game() { return this.server.game as Game | null; }
  /** the server's idea of my character */
  get me() { const id = this.last('round')!.info.field.find((e) => e.pid === this.pid)!.id; return this.game!.round!.chars.find((c) => c.id === id)!; }
  state(o: Partial<CharState>, tick = this.game!.round!.tick) { const c = this.me; this.raw(encState(this.last('round')!.info.round, tick, { id: c.id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: c.pos.x, y: c.pos.y, z: c.pos.z, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, plant: 1, cp: -1, place: 0, score: 0, age: 0, wish: NO_WISH, ...o })); }
  raw(b: ArrayBuffer | Uint8Array) { this.s.binary(b instanceof Uint8Array ? b : new Uint8Array(b)); }
}
const playing = (w: World, p: Tab) => { p.say({ t: 'start' }); w.until(() => p.game?.round?.phase === 'play', 30); };
/** Keep people standing where they are, as an idle client would. */
const idle = (w: World, ps: Tab[]) => { let n = 0; w.onStep = () => { if (n++ % 2) return; for (const p of ps) if (p.closed === null && p.room && p.last('round') && p.game?.round && p.game.playing(p.s.person!) && p.me.remote) p.state({}); }; };

describe('coming and going', () => {
  it('opens a garden, lets friends in, hands the host role on and closes when empty', () => {
    const w = new World([ground()]), [a, b, c] = w.garden(3); w.run(0.5); expect(c.room!.members.map((m) => m.name)).toEqual(['P0', 'P1', 'P2']); expect(a.room!.members[0].host).toBe(true);
    b.say({ t: 'start' }); expect(a.server.game).toBeNull(); a.say({ t: 'leave' }); w.run(0.5); expect(a.room).toBeNull(); expect(b.room!.members.find((m) => m.host)!.pid).toBe(b.pid);
    b.say({ t: 'leave' }); c.say({ t: 'leave' }); w.run(11); expect(w.hub.rooms.size).toBe(0);
  });
  it('keeps the host job through a short drop, lends it out after a while and gives it back', () => {
    const w = new World([ground()]), [a, b] = w.garden(2), host = () => b.room!.members.find((m) => m.host)!.pid, first = a.pid; a.drop(); w.run(5); expect(host()).toBe(first); expect(b.room!.members[0].away).toBe(true);
    w.run(12); expect(host()).toBe(b.pid); const again = w.tab('P0', { token: a.token }); w.run(1); expect(again.pid).toBe(first); expect(host()).toBe(first);
  });
  it('gives a seat up after a minute away', () => { const w = new World([ground()]), [a, b] = w.garden(2); b.drop(); w.run(50); expect(a.room!.members).toHaveLength(2); w.run(17); expect(a.room!.members).toHaveLength(1); const late = w.tab('P1', { token: b.token }); expect(late.room).toBeNull(); expect(late.pid).not.toBe(b.pid); });
  it('forgets people who never joined anything', () => { const w = new World([ground()]); for (let i = 0; i < 50; i++) w.tab().drop(); w.run(25); expect(w.hub.people.size).toBe(0); });
  it('lets the newest tab win and ignores the old one', () => {
    const w = new World([ground()]), [a, b] = w.garden(2), again = w.tab('P0', { token: a.token }); expect(a.closed).toBe(4001); expect(again.room!.code).toBe(b.room!.code); a.say({ t: 'leave' }); a.s.closed(); w.run(0.5);
    expect(b.room!.members).toHaveLength(2); expect(b.room!.members.every((m) => !m.away)).toBe(true); again.say({ t: 'start' }); expect(b.server.game).not.toBeNull();
  });
  it('turns away old versions, unknown codes and people beyond the limit', () => {
    const w = new World([ground()], { maxPeople: 2 }), old = w.tab('X', { v: 0 }); expect(old.last('error')!.code).toBe('version'); expect(old.closed).toBe(1000); const a = w.tab(); a.say({ t: 'join', code: 'NOPE' }); expect(a.last('error')!.code).toBe('nosuchroom'); w.tab(); const c = w.tab(); expect(c.last('error')!.code).toBe('busy'); expect(c.closed).toBe(1013);
  });
  it('tells people clearly when it restarts', () => { const w = new World([ground()]), [a, b] = w.garden(2); playing(w, a); w.hub.shutdown(); for (const p of [a, b]) { expect(p.room).toBeNull(); expect(p.last('error')!.text).toMatch(/restarting/); expect(p.closed).toBe(1012); } const next = new World([ground()]), back = next.tab('P0', { token: a.token }); expect(back.room).toBeNull(); expect(back.last('error')!.text).toMatch(/restarted/); });
});

describe('throwing people out', () => {
  it('bars the person, not the household', () => {
    const w = new World([ground()]), a = w.tab('host', { ip: '9.9.9.9' }), b = w.tab('rude', { ip: '5.5.5.5' }), sis = w.tab('sister', { ip: '5.5.5.5' }); a.say({ t: 'create' }); const code = a.room!.code; b.say({ t: 'join', code }); sis.say({ t: 'join', code });
    b.say({ t: 'kick', pid: a.pid }); expect(a.room).not.toBeNull(); a.say({ t: 'kick', pid: b.pid }); expect(b.last('error')!.code).toBe('kicked'); expect(b.room).toBeNull(); b.say({ t: 'join', code }); expect(b.room).toBeNull(); w.run(0.5); expect(a.room!.members.map((m) => m.name)).toEqual(['host', 'sister']);
    const twin = w.tab('rude2', { ip: '5.5.5.5' }); twin.say({ t: 'join', code }); expect(twin.room).not.toBeNull(); // shares the sister's address, so it cannot be told apart
  });
  it('catches the same person with a new face when the address is theirs alone', () => { const w = new World([ground()]), a = w.tab('host', { ip: '9.9.9.9' }), b = w.tab('rude', { ip: '5.5.5.5' }), old = w.tab('neighbour', { ip: '5.5.5.5' }); a.say({ t: 'create' }); const code = a.room!.code; old.say({ t: 'join', code }); w.run(1); old.say({ t: 'leave' }); b.say({ t: 'join', code }); w.run(1); a.say({ t: 'kick', pid: b.pid }); w.run(1); const c = w.tab('rude', { ip: '5.5.5.5' }); c.say({ t: 'join', code }); expect(c.last('error')!.code).toBe('kicked'); old.say({ t: 'join', code }); expect(old.room).not.toBeNull(); });
  it('never bars by address behind a proxy', () => { const w = new World([ground()]), [a, b] = w.garden(2), code = a.room!.code; a.say({ t: 'kick', pid: b.pid }); w.run(1); const c = w.tab('new'); c.say({ t: 'join', code }); expect(c.room!.code).toBe(code); });
  it('has no bosses in open gardens', () => { const w = new World([ground()]), a = w.tab(), b = w.tab(); a.say({ t: 'quick' }); b.say({ t: 'quick' }); expect(b.room!.code).toBe(a.room!.code); a.say({ t: 'kick', pid: b.pid }); a.say({ t: 'start' }); w.run(0.5); expect(b.room!.members).toHaveLength(2); expect(b.room!.members.some((m) => m.host)).toBe(false); expect(b.room!.phase).toBe('lobby'); });
});

describe('open gardens and turns', () => {
  it('starts by itself, waits while everybody is away, and starts again after they return', () => {
    const w = new World([ground()]), a = w.tab(); a.say({ t: 'quick' }); expect(a.room!.startsIn).toBeGreaterThan(0); a.drop(); w.run(10); const r = [...w.hub.rooms.values()][0]; expect(r.game).toBeNull(); const b = w.tab('P', { token: a.token }); expect(b.room!.startsIn).toBeGreaterThan(0); w.run(2.5); expect(r.game).not.toBeNull();
  });
  it('sends newcomers to a garden about to start instead of one in full swing', () => { const w = new World([ground()]), a = w.tab(); a.say({ t: 'quick' }); w.run(2.5); expect(a.game).not.toBeNull(); const b = w.tab(); b.say({ t: 'quick' }); expect(b.room!.code).not.toBe(a.room!.code); const c = w.tab(); c.say({ t: 'quick' }); expect(c.room!.code).toBe(b.room!.code); });
  it('takes fair turns with 60 people, and leaving does not jump the queue', () => {
    const w = new World([arena({ duration: 1 })]), ps = w.garden(60, { mode: 'arena' }), count = new Map<number, number>(), over = w.tab(); over.say({ t: 'join', code: ps[0].room!.code }); expect(over.last('error')!.code).toBe('full');
    for (let g = 0; g < 5; g++) { const r = ps[0].server; for (const p of r.turns()) count.set(p.pid, (count.get(p.pid) ?? 0) + 1); ps[0].say({ t: 'start' }); ps[0].say({ t: 'start' }); expect(w.log.filter((l) => l.ev === 'game_start')).toHaveLength(g + 1); if (g === 0) { const code = ps[1].room!.code; ps[1].say({ t: 'leave' }); ps[1].say({ t: 'join', code }); } r.game!.stop(); w.run(0.1); }
    expect([...count.values()].reduce((a, b) => a + b)).toBe(120); expect(new Set(count.values())).toEqual(new Set([2])); // 5 games x 24 seats = 2 each
  });
  it('refuses new gardens when full or strained, running ones carry on', () => { let strained = false; const w = new World([ground()], { maxRooms: 2, always: 0, strained: () => strained }), [a] = w.garden(1), b = w.tab(); strained = true; b.say({ t: 'create' }); expect(b.last('error')!.code).toBe('busy'); strained = false; b.say({ t: 'create' }); expect(b.room).not.toBeNull(); const c = w.tab(); c.say({ t: 'create' }); expect(c.last('error')!.code).toBe('busy'); a.say({ t: 'start' }); expect(a.game).not.toBeNull(); });
});

describe('during a match', () => {
  it('lets a late joiner watch and stops when everybody has left', () => {
    const w = new World([ground()]), [a, b] = w.garden(2, { mode: 'flat' }); playing(w, a); const c = w.tab(); c.say({ t: 'join', code: a.room!.code }); expect(c.last('round')!.info.t0).toBe(a.last('round')!.info.t0); expect(c.room!.members.find((m) => m.pid === c.pid)!.playing).toBe(false); const n = c.bins.length; w.run(0.5); expect(c.bins.length).toBeGreaterThan(n + 7);
    const r = a.server; for (const p of [a, b, c]) p.say({ t: 'leave' }); expect(r.game).toBeNull(); w.run(11); expect(w.hub.rooms.size).toBe(0);
  });
  it('gives a player its rootling back: after a blip, after a bot took over, and between rounds', () => {
    const w = new World([ground({ duration: 20 }), ground({ id: 'g2', duration: 20 }), arena({ duration: 4 }), arena({ id: 'final', final: true, duration: 4 })]), [a, b] = w.garden(2, { fill: 24 }); playing(w, a); idle(w, [a, b]);
    b.drop(); w.run(1); expect(a.me.remote).toBe(true); const b2 = w.tab('P1', { token: b.token }); w.tabs.push(b2); idle(w, [a, b2]); w.run(0.3); expect(b2.all('fix')).toHaveLength(0); expect(b2.me.remote).toBe(true);
    const z = b2.me.pos.z; b2.drop(); w.run(6); const bot = b2.game!.round!.chars.find((c) => c.id === b2.last('round')!.info.field.find((e) => e.pid === b2.pid)!.id)!; expect(bot.isBot).toBe(true); expect(bot.pos.z).toBeLessThan(z - 3);
    const b3 = w.tab('P1', { token: b.token }), fix = b3.last('fix')!; expect(b3.me).toBe(bot); expect(bot.remote).toBe(true); expect(Math.hypot(fix.x - bot.pos.x, fix.z - bot.pos.z)).toBeLessThan(0.01);
    b3.drop(); w.until(() => a.last('over')); const b4 = w.tab('P1', { token: b.token }); expect(b4.last('over')).toEqual(a.last('over')); w.until(() => (b4.last('round')?.info.round ?? 0) > 1 || b4.last('victory')); expect(b4.last('round')!.info.field.length).toBeLessThanOrEqual(24);
  });
  it('puts somebody who refreshes the page back where they were, not at the start', () => {
    const w = new World([ground()]), [a, b] = w.garden(2, { mode: 'flat' }); playing(w, a); let z = b.me.pos.z; for (let i = 0; i < 300; i++) { z -= 8 / 30; b.state({ z, vz: -8 }); a.state({}); w.run(2 / 60, 1000 / 60); }
    const there = b.me.pos.z, cp = b.me.checkpoint; expect(there).toBeLessThan(-25); expect(cp).toBeGreaterThan(-1); b.drop(); w.run(0.6); const page = w.tab('P1', { token: b.token }), def = ground(), heard: ToServer[] = [];
    // the new page builds the round from scratch and asks
    const M = new NetMatch({ serverNow: () => w.t, send: (m) => { heard.push(m); page.say(m); }, sendBin: (x) => page.raw(x) }, page.last('round')!.info, def, page.pid); expect(heard).toContainEqual({ t: 'where' }); const looks: (number | null)[] = []; M.onPlaced = (yaw) => looks.push(yaw); for (const m of page.all('fix')) M.message(m);
    expect(M.round.me!.pos.z).toBeCloseTo(there, 0); expect(M.round.me!.checkpoint).toBe(cp); expect(looks).toEqual([page.last('fix')!.yaw]); for (let i = 0; i < 30; i++) { w.run(1 / 60); M.pump(1 / 60); } expect(page.me.pos.z).toBeCloseTo(there, 0); expect(page.me.checkpoint).toBe(cp);
  });
  it('gives nobody more time in the air for asking', () => {
    const air = (ask: boolean) => { const w = new World([ground()]), [a] = w.garden(1, { mode: 'flat' }); playing(w, a); let z = a.me.pos.z; for (let i = 0; i < 60; i++) { z -= 8 / 30; a.state({ z, vz: -8 }); w.run(2 / 60); } const g = a.game!; let y = a.me.pos.y; for (let i = 0; i < 900; i++) { if (ask && i % 2) a.say({ t: 'where' }); y = Math.min(6, y + 0.15); a.state({ y, grounded: false }); w.run(1 / 60); if (Object.keys(g.refused).length) return i / 60; } return Infinity; };
    const plain = air(false); expect(plain).toBeLessThan(9); expect(air(true)).toBeLessThan(plain + 0.5);
  });
  it('does not answer that question for ever', () => { const w = new World([ground()]), [a] = w.garden(1, { mode: 'flat' }); playing(w, a); a.say({ t: 'where' }); expect(a.all('fix')).toHaveLength(0); /* still at the start: nothing to say */ let z = a.me.pos.z; for (let i = 0; i < 60; i++) { z -= 8 / 30; a.state({ z, vz: -8 }); w.run(2 / 60); } for (let i = 0; i < 900; i++) { a.say({ t: 'where' }); a.state({}); w.run(1 / 60); } expect(a.all('fix').length).toBeGreaterThan(3); expect(a.all('fix').length).toBeLessThanOrEqual(8); });
  it('waits a little for the last player before wrapping up', () => { const w = new World([ground({ duration: 60 })]), [a, b] = w.garden(2, { mode: 'flat', fill: 8 }); playing(w, a); b.say({ t: 'leave' }); a.drop(); w.run(3); const r = [...w.hub.rooms.values()][0], g = r.game as Game; expect(g.round!.timeLeft).toBeGreaterThan(50); });
  it('keeps the other gardens running when one breaks', () => {
    let boom = false; const w = new World([ground(), arena({ id: 'bomb', build(b) { b.floor(0, 0, 40, 40, 0); b.spawnGrid(0, 0, 0); b.onStep(() => { if (boom) throw new Error('boom'); }); } })]), [a] = w.garden(1, { mode: 'bomb' }), [b] = w.garden(1, { mode: 'flat' }); playing(w, a); playing(w, b); boom = true; w.run(0.5);
    expect(a.game).toBeNull(); expect(a.room!.phase).toBe('lobby'); expect(a.last('error')!.text).toMatch(/snag/); expect(b.game!.round!.phase).toBe('play'); boom = false; a.say({ t: 'start' }); expect(a.game).not.toBeNull();
  });
});

describe('results', () => {
  it('lets exactly the quota through, whatever the field and level', () => {
    for (const n of [2, 3, 4, 9, 10, 19, 20, 24]) { const q = quotasFor(n); expect(q.at(-1)).toBe(1); q.forEach((x, i) => expect(x).toBeLessThan(i ? q[i - 1] : n)); }
    const w = new World([ground({ duration: 14 }), ground({ id: 'b', duration: 3 }), arena({ id: 'c', kind: 'points', duration: 2 }), arena({ id: 'last', final: true, duration: 2 })]), [a, b, c] = w.garden(3, { fill: 24 }); idle(w, [a, b, c]); a.say({ t: 'start' }); w.run(1); c.say({ t: 'leave' }); w.until(() => a.last('victory'));
    const quotas = a.all('round').map((m) => m.info.quota); a.all('over').forEach((o, i) => { expect(o.safe).toHaveLength(quotas[i]); expect(new Set([...o.safe, ...o.out]).size).toBe(a.all('round')[i].info.field.length); });
    w.until(() => a.room?.phase === 'lobby'); expect(b.last('victory')!.id).toBe(a.last('victory')!.id); expect(c.last('victory')).toBeUndefined();
  });
  it('does not hold more survivors than asked unless the time ran out', () => { const w = new World([arena({ duration: 30 })]), [a] = w.garden(1, { mode: 'arena', fill: 10 }); playing(w, a); const R = a.game!.round!; R.chars.slice(1, 6).forEach((c) => c.pos.set(100, -50, 0)); w.run(0.2); expect(a.last('over')!.safe).toHaveLength(6); });
});

describe('cheating', () => {
  const race = (n = 1) => { const w = new World([ground()]), ps = w.garden(n, { mode: 'flat', fill: 6 }); playing(w, ps[0]); return { w, ps, a: ps[0] }; };
  /** report every other tick, moving at v m/s toward the finish */
  const run = (w: World, a: Tab, v: number, s: number, y = 0) => { let n = 0; const p = { x: a.me.pos.x, z: a.me.pos.z }, end = w.t + s * 1000; while (w.t < end && !a.me.finished) { w.run(1 / 60); if (n++ % 2) continue; p.z -= v / 30; a.state({ x: p.x, y, z: p.z, vz: -v, grounded: y === 0 }); } return p; };
  it('lets an honest runner finish', () => { const { w, a } = race(); run(w, a, 8, 26); expect(a.me.finished).toBe(true); expect(a.me.checkpoint).toBe(4); expect(a.all('fix')).toHaveLength(0); });
  it('does not take a jump to the finish', () => { const { w, a } = race(); for (let i = 0; i < 200; i++) { w.run(1 / 60); a.state({ x: 0, z: -180 }); } expect(a.me.finished).toBe(false); expect(a.me.pos.z).toBeGreaterThan(-20); expect(a.all('fix').length).toBeGreaterThan(0); expect(a.all('fix').length).toBeLessThan(8); });
  it('does not take a run at triple speed', () => { const { w, a } = race(); run(w, a, 24, 4); expect(a.me.pos.z).toBeGreaterThan(-75); expect(a.me.finished).toBe(false); });
  it('does not take small hops around the checkpoints', () => { const { w, a } = race(); const R = a.game!.round!, c = a.me; c.pos.set(18, 0, -178); R.trace(c); c.pos.set(0, 0, -180); R.trace(c); expect(c.finished).toBe(false); expect(c.checkpoint).toBe(-1); a.state({}); expect(a.last('fix')!.z).toBeGreaterThan(-5); w.run(0.1); });
  it('forgives one missed checkpoint', () => { const { a } = race(); const R = a.game!.round!, c = a.me; for (const z of [-32, -92, -122, -152, -180]) { c.pos.set(0, 0, z); R.trace(c); } expect(c.finished).toBe(true); });
  it('brings down somebody who flies', () => { const { w, a } = race(); run(w, a, 2, 7, 9); expect(a.all('fix').length).toBeGreaterThan(0); expect(a.last('fix')!.y).toBeLessThan(9.1); });
  it('takes a heap of late reports without complaint', () => { const { w, a } = race(); run(w, a, 8, 3); const c = a.me, from = a.game!.round!.tick; let z = c.pos.z; w.run(2.3); for (let k = 2; k <= 138; k += 2) a.state({ z: (z -= 8 / 30), x: c.pos.x, y: 0, vz: -8 }, from + k); expect(a.all('fix')).toHaveLength(0); expect(c.pos.z).toBeCloseTo(z, 1); expect(c.checkpoint).toBe(0); });
  it('accepts a fall and the way back to a checkpoint', () => { const { w, a } = race(); run(w, a, 8, 6); const c = a.me; expect(c.checkpoint).toBe(0); a.state({ y: -9, active: false }); w.run(0.7); a.state({ x: 3, y: 1.2, z: -30 }); expect(c.active).toBe(true); expect(c.pos.z).toBe(-30); expect(a.all('fix')).toHaveLength(0); a.state({ y: -9, active: false }); w.run(0.7); a.state({ x: 0, y: 1.2, z: -120 }); expect(c.pos.z).toBeGreaterThan(-40); });
  it('puts nobody back into a survival round by staying quiet about a fall', () => { const w = new World([arena()]), [a] = w.garden(1, { mode: 'arena', fill: 8 }); playing(w, a); const c = a.me; let n = 0; w.onStep = () => { if (n++ % 2 && !c.eliminated && !c.finished) a.state({ active: false }); }; w.run(3); expect(c.eliminated).toBe(true); });
  it('takes no tackles from somebody who only claims to dive', () => {
    const { w, ps: [a, b] } = race(2); let hits = 0; const other = b.me; const near = () => { const c = a.me; b.state({ x: c.pos.x + 1, y: c.pos.y, z: c.pos.z }); };
    near(); a.say({ t: 'hit', id: other.id, nx: 1, nz: 0 }); expect(b.all('bonk')).toHaveLength(0); // no dive, no hit
    for (let i = 0; i < 120; i++) { w.run(1 / 60); near(); a.state({ mode: 'dive' }); if (i % 8 === 0) { a.say({ t: 'hit', id: other.id, nx: 1, nz: 0 }); hits++; } } expect(hits).toBe(15); expect(b.all('bonk')).toHaveLength(0);
    const n = b.all('bonk').length; w.run(1); a.state({ mode: 'dive' }); a.say({ t: 'hit', id: other.id, nx: 900, nz: 0 }); a.say({ t: 'hit', id: 999, nx: 1, nz: 0 }); a.say({ t: 'hit', id: a.me.id, nx: 1, nz: 0 }); expect(b.all('bonk')).toHaveLength(n);
  });
});

describe('hostile messages', () => {
  it('shrugs all of them off', () => {
    const w = new World([ground()]), [a, b] = w.garden(2, { mode: 'flat' }); playing(w, a); const rng = makeRng(5), texts = ['', '{', 'null', '[]', '7', '"x"', '{"t":"kick"}', '{"t":"kick","pid":{}}', '{"t":"opts","opts":7}', '{"t":"opts","opts":{"fill":1e999,"mode":{}}}', '{"t":"join","code":{"toString":1}}', '{"t":"look","name":{"a":1},"look":[]}', '{"t":"look","look":{"veggie":"__proto__","hue":"NaN"}}', '{"t":"hit","id":"0","nx":null,"nz":1}', '{"t":"emote","n":-1}', '{"t":"hello"}', '{"t":"constructor"}', '{"__proto__":{"t":"start"}}'];
    for (const x of texts) expect(() => a.s.text(x), x).not.toThrow(); w.t += 60000 / 60;
    for (let i = 0; i < 300; i++) { const b8 = new Uint8Array(Math.floor(rng() * 60)).map(() => Math.floor(rng() * 256)); if (b8.length) b8[0] = i % 7; expect(() => a.raw(b8)).not.toThrow(); }
    for (let i = 0; i < 200; i++) { const m = new Uint8Array(encState(a.last('round')!.info.round, 0, { ...({} as CharState), id: 0, mode: 'run', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, plant: 0, cp: 0, place: 0, score: 0, age: 0, on: -1, wish: 0 } as CharState)); for (let k = 2; k < m.length; k++) m[k] = Math.floor(rng() * 256); expect(() => a.raw(m)).not.toThrow(); }
    w.run(1); const c = a.me; expect(Number.isFinite(c.pos.x + c.pos.y + c.pos.z + c.vel.x + c.yaw)).toBe(true); expect(c.finished).toBe(false); expect(b.server.game).not.toBeNull(); expect(a.got.every((m) => JSON.stringify(m).length < 20000)).toBe(true);
  });
  it('says nothing to strangers and hangs up on floods', () => { const w = new World([ground()]), s = w.hub.connect({ ip: '', text: () => { throw new Error('talked'); }, bin: () => { throw new Error('talked'); }, close: () => {} }); s.text('{"t":"create"}'); s.binary(new Uint8Array(encState(1, 1, { on: -1, mode: 'run' } as CharState))); const a = w.tab(); for (let i = 0; i < 600 && a.closed === null; i++) a.say({ t: 'quick' }); expect(a.closed).toBe(1008); const b = w.tab(); for (let i = 0; i < 5000 && b.closed === null; i++) b.raw(encPing(1)); expect(b.closed).toBe(1008); });
  it('answers pings with its clock and shares news in small doses', () => { const w = new World([ground()]), ps = w.garden(20); ps[0].raw(encPing(42)); const d = new DataView(ps[0].bins.at(-1)!); expect([d.getUint8(0), d.getFloat64(1), d.getFloat64(9)]).toEqual([Bin.Pong, 42, w.t]); w.run(1); const n = ps[5].all('room').length; for (let i = 0; i < 30; i++) ps[1].say({ t: 'look', name: 'N' + i, look: defaultLook() }); w.run(3); expect(ps[5].all('room').length - n).toBeLessThanOrEqual(3); expect(ps[5].room!.members[1].name).toBe('N29'); });
});

describe('strain', () => {
  it('ignores the stutter of one loading round, notices a server that is late all the time', () => {
    let t = 0; const s = new Stats(() => t, 25), run = (late: (i: number) => number) => { for (let i = 0; i < 200; i++) { t += 50; s.late(t - late(i)); } return s.strained; };
    expect(run((i) => (i > 100 && i < 112 ? 200 : 3))).toBe(false); expect(run(() => 40)).toBe(true); expect(run(() => 3)).toBe(false);
  });
});

describe('addresses', () => {
  const at = (remoteAddress: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } }), none = { hops: 0, header: '' };
  it('trusts only what our own proxy wrote', () => {
    expect(addressOf(at('::ffff:8.8.8.8'), none)).toBe('8.8.8.8'); for (const l of ['127.0.0.1', '::1', '::ffff:172.17.0.1', '10.1.2.3', 'fd00::1']) expect(addressOf(at(l, { 'x-forwarded-for': '1.2.3.4' }), none)).toBe('');
    expect(addressOf(at('127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' }), { hops: 1, header: '' })).toBe('1.2.3.4'); expect(addressOf(at('127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 1.2.3.4, 10.0.0.1' }), { hops: 2, header: '' })).toBe('1.2.3.4'); expect(addressOf(at('127.0.0.1'), { hops: 1, header: '' })).toBe('');
    expect(addressOf(at('127.0.0.1', { 'cf-connecting-ip': '1.2.3.4' }), { hops: 0, header: 'cf-connecting-ip' })).toBe('1.2.3.4'); expect(addressOf(at('2001:db8:1:2:aaaa::1'), none)).toBe(addressOf(at('2001:db8:1:2:bbbb:0:0:9'), none));
  });
  it('checks where the page came from', () => { const q = (origin?: string) => ({ headers: { host: 'game.example', ...(origin ? { origin } : {}) } }) as never; expect(originOk(q('https://game.example'), [])).toBe(true); expect(originOk(q(), [])).toBe(true); expect(originOk(q('https://evil.example'), [])).toBe(false); expect(originOk(q('null'), [])).toBe(false); expect(originOk(q('https://evil.example'), ['https://ok.example'])).toBe(false); expect(originOk(q('https://ok.example'), ['https://ok.example'])).toBe(true); expect(originOk(q('https://x.example'), ['*'])).toBe(true); });
});

describe('honest players on bad connections', { timeout: 30000 }, () => {
  // real clients flown by bots: 120 to 200 ms away, everything stalls for 1.5 s every few seconds and then arrives in one heap
  it.each(['pond', 'windmill', 'breakfast', 'beanstalk', 'salad', 'sunbeam'])('%s: nobody is overruled', (id) => {
    const w = new World([real.find((l) => l.id === id)!]), rng = makeRng(3), ps = w.garden(4, { mode: id, fill: 12 }), wire: { at: number; f: () => void }[] = [];
    const flyers = ps.map((p, i) => ({ p, i, m: null as NetMatch | null, seen: 0, bins: 0, up: 0, down: 0, stall: 3000 + i * 900 })), slow = (q: (typeof flyers)[number], dir: 'up' | 'down', f: () => void) => { const beat = 6000, into = (w.t + q.stall) % beat, held = into < 1500 ? 1500 - into : 0; q[dir] = Math.max(q[dir], w.t + 120 + rng() * 80 + held); wire.push({ at: q[dir], f }); };
    w.onStep = () => {
      for (const q of flyers) {
        for (; q.seen < q.p.got.length; q.seen++) { const m = q.p.got[q.seen]; slow(q, 'down', () => { if (m.t !== 'round') { q.m?.message(m); return; } const M = (q.m = new NetMatch({ serverNow: () => w.t, send: (x) => slow(q, 'up', () => q.p.say(x)), sendBin: (b) => slow(q, 'up', () => q.p.raw(b)) }, m.info, real.find((l) => l.id === id)!, q.p.pid)); if (M.round.me) { const b = new BotBrain(M.round.me, M.round.level, makeRng(q.i + 9), 0.7); M.beforeStep = () => M.round.inputs.set(M.round.me!.id, b.think(STEP)); } }); }
        for (; q.bins < q.p.bins.length; q.bins++) { const b = q.p.bins[q.bins]; slow(q, 'down', () => q.m?.binary(new DataView(b))); } q.p.bins.length = q.bins = 0;
        if (q.m) { q.m.pump(1 / 60); q.m.round.level.world.events.length = 0; }
      }
      wire.sort((a, b) => a.at - b.at); while (wire.length && wire[0].at <= w.t) wire.shift()!.f();
    };
    ps[0].say({ t: 'start' }); w.until(() => ps[0].last('over'), 150); expect(ps.map((p) => p.all('fix').length)).toEqual([0, 0, 0, 0]);
  });
});

describe('worker threads', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  it('a match that dies takes nobody with it', async () => {
    const clock = process.hrtime.bigint(), now = () => performance.now(), log: string[] = [], pool = new Pool(new URL('data:text/javascript,' + encodeURIComponent(`import { parentPort } from 'node:worker_threads'; parentPort.on('message', (m) => { if (m.k === 'start' && m.opts.fill === 13) throw new Error('unlucky'); });`)), clock, 1, new Stats(now), (ev) => log.push(ev));
    const hub = new Hub({ levels: [ground()], now, launch: pool.launch, log: (ev) => log.push(ev) }), w = { hub, tabs: [] } as unknown as World, open = (fill: number) => { const a = new Tab(w, ''); a.say({ t: 'hello', v: VERSION, name: 'A', look: defaultLook() }); a.say({ t: 'create' }); a.say({ t: 'opts', opts: { fill } }); a.say({ t: 'start' }); return a; };
    const a = open(13), b = open(8); expect(a.server.game && b.server.game).toBeTruthy(); for (let i = 0; i < 100 && a.server.game; i++) { await wait(20); hub.tick(); } expect(a.server.game).toBeNull(); expect(a.last('error')!.text).toMatch(/snag/); expect(b.server.game).not.toBeNull(); expect(log).toContain('game_crash'); b.say({ t: 'leave' }); expect(hub.playing).toBe(0); pool.close();
  });
  it('the real thing: sockets, headers, a match in a worker, and a tidy exit', async () => {
    const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', PACE: '0.05', ALLOWED_ORIGINS: '', TRUST_PROXY: '', LOG: '1' }, stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; server.stdout!.on('data', (d) => (out += d)); const gone = once(server, 'exit');
    try {
      for (let i = 0; i < 300 && !out.includes('"listening"'); i++) await wait(20); const port = JSON.parse(out.split('\n')[0]).port as number, http = `http://127.0.0.1:${port}`;
      const page = await fetch(http + '/'); expect(page.headers.get('x-content-type-options')).toBe('nosniff'); if (page.ok) expect(page.headers.get('content-security-policy')).toMatch(/script-src 'self' 'sha256-/); for (const bad of ['/../package.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json', '/%00.js', '/%']) expect((await fetch(http + bad)).status, bad).toBeGreaterThanOrEqual(400);
      const refused = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://evil.example' }), [err] = await once(refused, 'error'); expect(String(err)).toMatch(/403/);
      const join = async () => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: http }), c = { ws, got: [] as ToClient[], snaps: 0, code: 0, of: <T extends ToClient['t']>(t: T) => c.got.filter((m): m is Of<T> => m.t === t).at(-1) }; ws.binaryType = 'arraybuffer'; ws.on('message', (d, bin) => { if (bin) { if (new Uint8Array(d as ArrayBuffer)[0] === Bin.Snap) c.snaps++; } else c.got.push(JSON.parse(d.toString())); }); ws.on('close', (n) => (c.code = n)); await once(ws, 'open'); ws.send(JSON.stringify({ t: 'hello', v: VERSION, name: 'S', look: defaultLook() })); await till(() => c.of('welcome')); return c; }, till = async (f: () => unknown) => { for (let i = 0; i < 400; i++) { if (f()) return; await wait(10); } throw new Error('waited in vain'); };
      const a = await join(), b = await join(); a.ws.send('{"t":"create"}'); await till(() => a.of('room')?.room); a.ws.send('{"t":"opts","opts":{"mode":"pond"}}'); b.ws.send(JSON.stringify({ t: 'join', code: a.of('room')!.room!.code })); await till(() => b.of('room')?.room); a.ws.send('{"t":"start"}'); await till(() => a.snaps > 20 && b.snaps > 20);
      const h = (await (await fetch(http + '/healthz')).json()) as Record<string, number>; expect(h).toMatchObject({ ok: true, people: 2, gardens: 1, matches: 1 }); server.kill('SIGTERM'); await till(() => a.code && b.code); expect([a.code, b.code]).toEqual([1012, 1012]); expect(a.of('error')!.text).toMatch(/restarting/); expect((await gone)[0]).toBe(0); expect(out).not.toMatch(/crash|uncaught/); expect(out).not.toContain(a.of('welcome')!.token);
    } finally { server.kill('SIGKILL'); }
  }, 20000);
});
