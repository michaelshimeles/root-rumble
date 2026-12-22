/** Things a stranger from the internet tried on the server before it was opened. Each one worked once. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Level } from '../src/kit/level';
import type { LevelDef } from '../src/levels/types';
import { encState, NO_WISH, packWish, VERSION, type CharState, type ToClient, type ToServer } from '../src/net/protocol';
import { defaultLook } from '../src/view/looks';
import type { Game } from '../server/game';
import { Hub, type Session } from '../server/hub';
import type { Room } from '../server/room';

beforeAll(() => { Level.headless = true; });
type Of<T extends ToClient['t']> = Extract<ToClient, { t: T }>;
const ground = (over: Partial<LevelDef> = {}): LevelDef => ({ id: 'flat', name: 'flat', tagline: '', hint: '', kind: 'race', duration: 60, theme: 'garden', ...over,
  build(b) { b.floor(0, -100, 40, 260, 0); b.spawnGrid(0, 0, 10, 8); for (const z of [-30, -60, -90, -120, -150]) b.checkpoint(0, 0, z, 30); b.finishLine(0, 0, -180, 30); b.path([10, -30, -60, -90, -120, -150, -182].map((z) => ({ x: 0, y: 0, z, spread: 8 }))); } });
const arena = (over: Partial<LevelDef> = {}): LevelDef => ({ id: 'arena', name: 'arena', tagline: '', hint: '', kind: 'survival', duration: 20, theme: 'garden', build(b) { b.floor(0, 0, 40, 40, 0); b.spawnGrid(0, 0, 0, 6); }, ...over });

class World {
  t = 1000; hub: Hub; onStep: (() => void) | null = null;
  constructor(levels: LevelDef[], o: Partial<ConstructorParameters<typeof Hub>[0]> = {}) { this.hub = new Hub({ levels, now: () => this.t, pace: 0.1, ...o }); }
  run(seconds: number) { const end = this.t + seconds * 1000; let sweep = this.t; while (this.t < end) { this.t += 1000 / 60; this.hub.tick(); this.onStep?.(); if (this.t - sweep > 5000) { sweep = this.t; this.hub.sweep(); } } }
  until(f: () => unknown, seconds = 200) { const end = this.t + seconds * 1000; while (!f()) { if (this.t > end) throw new Error('waited in vain'); this.run(1 / 60); } }
  tab(name = 'P', ip = '', token?: string) { const c = new Tab(this, ip); c.say({ t: 'hello', v: VERSION, name, look: defaultLook(), token }); return c; }
}
class Tab {
  got: ToClient[] = []; closed: number | null = null; s: Session;
  constructor(public w: World, ip: string) { this.s = w.hub.connect({ ip, text: (x) => { if (this.closed === null) this.got.push(JSON.parse(x)); }, bin: () => {}, close: (code) => { if (this.closed === null) { this.closed = code; this.s.closed(); } } }); }
  say(m: ToServer) { this.s.text(JSON.stringify(m)); }
  drop() { this.closed = 1006; this.s.closed(); }
  all<T extends ToClient['t']>(t: T) { return this.got.filter((m): m is Of<T> => m.t === t); }
  last<T extends ToClient['t']>(t: T) { return this.all(t).at(-1); }
  get room() { return this.last('room')?.room ?? null; } get pid() { return this.last('welcome')!.pid; } get token() { return this.last('welcome')!.token; }
  get server(): Room { return this.w.hub.rooms.get(this.room!.code)!; } get game() { return this.server.game as Game | null; }
  get me() { const id = this.last('round')!.info.field.find((e) => e.pid === this.pid)!.id; return this.game!.round!.chars.find((c) => c.id === id)!; }
  state(o: Partial<CharState>, tick = this.game!.round!.tick) { const c = this.me; this.s.binary(new Uint8Array(encState(this.last('round')!.info.round, tick, { id: c.id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: c.pos.x, y: c.pos.y, z: c.pos.z, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, plant: 1, cp: -1, place: 0, score: 0, age: 0, wish: NO_WISH, ...o }))); }
}
const start = (levels: LevelDef[], mode: string, n = 1, fill = 6) => { const w = new World(levels), ps = Array.from({ length: n }, (_, i) => w.tab('P' + i)); ps[0].say({ t: 'create' }); ps[0].say({ t: 'opts', opts: { mode, fill } }); for (const p of ps.slice(1)) p.say({ t: 'join', code: ps[0].room!.code }); ps[0].say({ t: 'start' }); w.until(() => ps[0].game?.round?.phase === 'play', 30); return { w, ps, a: ps[0], R: ps[0].game!.round! }; };

describe('hello', () => {
  it('leaves nobody behind when the first words make no sense', () => {
    const w = new World([ground()]); for (const name of [{ toString: 1 }, [], 7, null]) { const c = new Tab(w, ''); try { c.s.text(JSON.stringify({ t: 'hello', v: VERSION, name, look: { veggie: { toString: 1 } } })); } catch { /* as the socket layer would */ } c.drop(); }
    const a = w.tab(); a.say({ t: 'create' }); const again = new Tab(w, ''); try { again.s.text(JSON.stringify({ t: 'hello', v: VERSION, name: { toString: 1 }, look: 0, token: a.token })); } catch { /* same */ } again.drop(); a.drop();
    w.run(75); expect(w.hub.online).toBe(0); expect(w.hub.people.size).toBe(0); expect(w.hub.rooms.size).toBe(0);
  });
  it('is not heard after hanging up', () => { const w = new World([ground()]), c = new Tab(w, ''); c.drop(); c.say({ t: 'hello', v: VERSION, name: 'late', look: defaultLook() }); expect(w.hub.online).toBe(0); });
});

describe('winning without playing', () => {
  it('cannot fall forward from checkpoint to checkpoint', () => {
    const { w, a, R } = start([ground()], 'flat'), zs = [-30, -60, -90, -120, -150, -180]; let n = 0;
    for (let i = 0; i < 600 && !a.me.finished; i++) { w.run(1 / 60); const z = zs[Math.min(5, Math.floor(n / 50))]; if (i % 2) a.state({ x: 0, y: 1, z, active: n % 50 > 45 }); n++; }
    expect(a.me.finished).toBe(false); expect(a.me.checkpoint).toBeLessThan(1); expect(R.safe.map((c) => c.id)).not.toContain(a.me.id);
  });
  it('cannot sit out a survival round by being down most of the time', () => {
    // from high above, its reports are refused instead, and it stays on the field where everybody can get at it
    for (const y of [0, 30]) { const { w, a } = start([arena({ final: true, duration: 30 })], 'arena'), c = a.me; let i = 0, hidden = 0, high = 0; w.onStep = () => { if (i++ % 2 || c.eliminated || c.finished || !a.game?.round) return; a.state({ y: i % 90 < 4 ? y : -3, active: i % 90 < 4 }); if (!c.active) hidden++; if (c.pos.y > 4) high++; }; w.run(5); if (y) { expect(hidden).toBe(0); expect(high).toBe(0); } else expect(c.eliminated).toBe(true); }
  });
  it('cannot stay in the air by taking every correction', () => {
    const { w, a } = start([ground()], 'flat'), c = a.me; let up = 0, all = 0, y = 0; for (let i = 0; i < 1500; i++) { w.run(1 / 60); if (i % 2) continue; const f = a.last('fix'); if (f && Math.abs(c.pos.y - f.y) < 0.1 && y > f.y + 3) y = f.y; y = Math.min(14, y + 0.3); if (c.remote) a.state({ y, grounded: false, vy: 1 }); else a.state({ y: c.pos.y }); all++; if (c.pos.y > 8) up++; } expect(up / all).toBeLessThan(0.5);
  });
  it('two in the air do not hold each other up', () => {
    const { w, ps: [a, b] } = start([ground()], 'flat', 2); let y = 0, up = 0; for (let i = 0; i < 900; i++) { w.run(1 / 60); if (i % 2) continue; y = Math.min(12, y + 0.3); for (const [p, x] of [[a, 0], [b, 1]] as const) if (p.me.remote) p.state({ x: a.me.pos.x + x, y, grounded: false }); if (a.me.pos.y > 8 && b.me.pos.y > 8) up++; } expect(up).toBeLessThan(300); expect(a.all('fix').length + b.all('fix').length).toBeGreaterThan(0);
  });
});

describe('bothering others', () => {
  it('needs a real dive close by for a tackle', () => {
    const { w, ps: [a, b] } = start([ground()], 'flat', 2); w.run(0.5); const at = (x: number) => { b.state({ x: a.me.pos.x + x, y: 0, z: a.me.pos.z }); };
    for (let i = 0; i < 300; i++) { w.run(1 / 60); if (i % 2) continue; at(4); a.state({ mode: 'dive', modeT: (i % 40) / 60 }); a.say({ t: 'hit', id: b.me.id, nx: 1, nz: 0 }); } expect(b.all('bonk'), 'claims to dive, 4 m away, standing still').toHaveLength(0);
  });
  it('lets a real one through, once per victim', () => {
    const { w, ps: [a, b] } = start([ground()], 'flat', 2); w.run(0.5); const z = a.me.pos.z, x0 = a.me.pos.x, bx = x0 + 3.2; let x = x0; for (let i = 0; i < 40; i++) { w.run(1 / 60); if (i % 2) continue; b.state({ x: bx, z, y: 0 }); if (i < 10) { a.state({ x, z, vx: 0 }); continue; } if (x < bx - 0.9) x += 12 / 30; a.state({ x, z, y: 0.4, mode: 'dive', modeT: (i - 10) / 60, grounded: false, vx: 12 }); if (x >= bx - 0.9) a.say({ t: 'hit', id: b.me.id, nx: 1, nz: 0 }); } expect(b.all('bonk')).toHaveLength(1);
  });
  it('does not pass on a speed nobody has', () => { const { w, a } = start([ground()], 'flat'); for (let i = 0; i < 60; i++) { w.run(1 / 60); if (i % 2 === 0) a.state({ vx: 40, vz: 40 }); } expect(Math.hypot(a.me.vel.x, a.me.vel.z)).toBeLessThan(9); });
  it('spreads news about new looks slowly, and the last one wins', () => { const w = new World([ground()]), a = w.tab('A'), b = w.tab('B'); a.say({ t: 'create' }); b.say({ t: 'join', code: a.room!.code }); w.run(1); const n = b.all('room').length; for (let i = 0; i < 60; i++) { a.say({ t: 'look', name: 'N' + i, look: defaultLook() }); w.run(0.15); } w.run(3); expect(b.all('room').length - n).toBeLessThan(9); expect(b.room!.members[0].name).toBe('N59'); });
});

describe('taking what belongs to others', () => {
  it('never lets a stand-in host throw the owner out', () => {
    const w = new World([ground()]), a = w.tab('owner'), b = w.tab('troll'); a.say({ t: 'create' }); b.say({ t: 'join', code: a.room!.code }); w.run(1); a.drop(); w.run(17); expect(b.room!.members.find((m) => m.host)!.pid).toBe(b.pid); b.say({ t: 'kick', pid: a.pid }); w.run(1);
    const back = w.tab('owner', '', a.token); w.run(1); expect(back.room!.code).toBe(b.room!.code); expect(back.room!.members.find((m) => m.host)!.pid).toBe(back.pid); back.say({ t: 'kick', pid: b.pid }); expect(b.room).toBeNull();
  });
  it('one address cannot fill a garden, and a cold seat goes to a newcomer', () => {
    const w = new World([ground()]), a = w.tab('host', '9.9.9.9'); a.say({ t: 'create' }); const code = a.room!.code; let got = 0; for (let i = 0; i < 30; i++) { const c = w.tab('x' + i, '6.6.6.6'); c.say({ t: 'join', code }); if (c.room) got++; c.drop(); } expect(got).toBe(12);
    for (let i = 0; i < 47; i++) { const c = w.tab('y' + i, '7.7.' + i + '.1'); c.say({ t: 'join', code }); expect(c.room, String(i)).not.toBeNull(); } expect(a.server.size).toBe(60); w.run(4); const late = w.tab('late', '8.8.8.8'); late.say({ t: 'join', code }); expect(late.room!.code).toBe(code); expect(a.server.size).toBe(60); expect(a.room).not.toBeNull();
  });
  it('one address cannot take all gardens, and deserted ones make room', () => {
    const w = new World([ground()], { maxRooms: 4 }); let n = 0; for (let i = 0; i < 6; i++) { const c = w.tab('x', '6.6.6.6'); c.say({ t: 'create' }); if (c.room) n++; c.drop(); } expect(n).toBe(3); const keep = w.tab('k', '5.5.5.5'); keep.say({ t: 'create' }); w.run(6);
    const v = w.tab('v', '4.4.4.4'); v.say({ t: 'create' }); expect(v.room).not.toBeNull(); expect(w.hub.rooms.size).toBe(4); expect(w.hub.rooms.has(keep.room!.code)).toBe(true);
  });
  it('hanging up does not refill the tries for codes', () => { const w = new World([ground()]), a = w.tab('host', '9.9.9.9'); a.say({ t: 'create' }); const words = new Set<string>(); let judged = 0; for (let i = 0; i < 100; i++) { const c = w.tab('g', '6.6.6.6'); c.say({ t: 'join', code: 'ZZZZ' + 'ABCDEFGHJK'[i % 10] }); const e = c.last('error'); if (e && /No garden/.test(e.text)) judged++; if (e) words.add(e.text); c.drop(); } expect(judged).toBeLessThanOrEqual(12); expect(words.size).toBe(2); const friend = w.tab('f', '3.3.3.3'); friend.say({ t: 'join', code: a.room!.code }); expect(friend.room).not.toBeNull(); });
  it('a face kept in reserve does not get past a kick', () => { const w = new World([ground()]), a = w.tab('host', '9.9.9.9'), spare = w.tab('spare', '6.6.6.6'), b = w.tab('rude', '6.6.6.6'); a.say({ t: 'create' }); const code = a.room!.code; b.say({ t: 'join', code }); w.run(1); a.say({ t: 'kick', pid: b.pid }); w.run(0.1); spare.say({ t: 'join', code }); expect(spare.room).toBeNull(); expect(spare.last('error')!.code).toBe('kicked'); });
});

describe('sleepers', () => {
  const play = (w: World, p: Tab, busy: () => boolean) => { let i = 0; w.onStep = () => { if (i++ % 2 || !p.room || !p.game?.round || p.closed !== null || !p.last('round') || !p.game.playing(p.s.person!) || !p.me.remote) return; p.state(busy() ? { wish: packWish({ mx: 0, mz: -1, jump: false, dive: false, plant: false }) } : {}); }; };
  it('an open garden lets go of somebody asleep for two games, and keeps somebody who plays', () => {
    const levels = [arena({ duration: 2 }), arena({ id: 'last', final: true, duration: 2 }), arena({ id: 'c', duration: 2 }), arena({ id: 'd', duration: 2 })]; for (const awake of [false, true]) { const w = new World(levels), a = w.tab(); a.say({ t: 'quick' }); play(w, a, () => awake); let games = 0, was = false; const code = a.room!.code; w.until(() => { const on = !!w.hub.rooms.get(code)?.game; if (was && !on) games++; was = on; return games >= 3 || !a.room; }, 400); if (awake) expect(a.room).not.toBeNull(); else { expect(a.room).toBeNull(); expect(a.last('error')!.text).toMatch(/dozed/); expect(games).toBeLessThanOrEqual(2); } }
  });
});

describe('small games', () => {
  it('a whole harvest for two counts as a win in the garden, a single level does not', () => { for (const mode of ['harvest', 'last']) { const w = new World([arena({ id: 'last', final: true, duration: 2 })]), a = w.tab('A'), b = w.tab('B'); a.say({ t: 'create' }); a.say({ t: 'opts', opts: { fill: 0, mode } }); b.say({ t: 'join', code: a.room!.code }); a.say({ t: 'start' }); let i = 0; w.onStep = () => { if (i++ % 2 === 0) for (const p of [a, b]) if (p.game?.round && p.me.remote) p.state({}); }; w.until(() => a.last('victory')); const v = a.last('victory')!; expect(v.pid).toBeGreaterThan(0); expect(v.game).toBe(a.last('round')!.info.game); w.run(1); expect(a.room!.members.reduce((n, m) => n + m.wins, 0)).toBe(mode === 'harvest' ? 1 : 0); } });
});
