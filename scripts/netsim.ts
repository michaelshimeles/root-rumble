/**
 * Online play in virtual time: a real server room plus several laggy clients flown by bots, no sockets.
 *   npx tsx scripts/netsim.ts <level|harvest|yard|brawl> [--clients 6] [--fill 24] [--lag 60] [--jitter 20] [--seed 1] [--trace]
 * lag is one way, ms. `yard` is an obstacle course in a box walked by erratic players, `brawl` the same with everybody diving at each other.
 * Reports, per client and together: how far others appear from where they really are, pops, shaking, feet, animation events, tackles, traffic.
 */
import { Quaternion, Vector3 } from 'three';
import { makeRng, wrapAngle, type Rng } from '../src/core/rng';
import { BotBrain } from '../src/bots/brain';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';
import type { LevelDef } from '../src/levels/types';
import * as wire from '../src/net/client';
import { NetMatch } from '../src/net/match';
import { readChar, Bin, type ToClient, type ToServer } from '../src/net/protocol';
import { Room, type Person } from '../server/room';
import { defaultLook } from '../src/view/looks';
import { Round, STEP } from '../src/game/round';
import { noInput, TUNE, type Character, type Input } from '../src/physics/character';
import type { World } from '../src/physics/world';

export type Pilot = (match: NetMatch, rng: Rng, client: number) => (dt: number) => Input;
export interface Client {
  p: Person; match: NetMatch | null; msgs: ToClient[]; fixes: number; bonks: number; hits: number; bytesIn: number; bytesOut: number; victory: Extract<ToClient, { t: 'victory' }> | null;
  /** stop reporting between these times (ms) */ mute: [number, number] | null;
  /** no packet moves either way between these times, then all arrive at once (TCP) */ stall: [number, number] | null;
  /** the whole machine is asleep between these times: no frames, no pings, and its clock stands still */ asleep: [number, number] | null;
  /** its own clock, and how far its idea of the server's clock is off, ms */ local: number; clockOff: number;
}
export interface SimOpts { mode: string; clients: number; fill: number; lag: number; jitter: number; seconds?: number; seed?: number; pace?: number; levels?: LevelDef[]; pilot?: Pilot; onTick?: (t: number, room: Room, cs: Client[]) => void; /** runs right after setup */ setup?: (cs: Client[]) => void }
const inside = (t: number, w: [number, number] | null) => !!w && t >= w[0] && t < w[1];
const botPilot: Pilot = (M, rng, i) => { const b = new BotBrain(M.round.me!, M.round.level, rng, 0.6 + 0.05 * (i % 8)); return (dt) => b.think(dt); };

export async function netsim(o: SimOpts) {
  Level.headless = true; const levels = o.levels ?? (await loadLevels()), rng = makeRng(o.seed ?? 1), q: { at: number; f: () => void }[] = []; let t = 1000;
  const random = Math.random; Math.random = makeRng((o.seed ?? 1) * 977 + 5); // the room draws its seeds from it
  try {
    const room = new Room('TESTS', false, levels, () => t, o.pace ?? 0.25); room.opts = { fill: o.fill, mode: o.mode }; const cs: Client[] = [], tick: (() => void)[] = [];
    for (let i = 0; i < o.clients; i++) {
      let up = 0, down = 0, nextPing = 0, pings = 0; const clock = new wire.ClockSync();
      const later = (dir: 'u' | 'd', f: () => void) => { let at = Math.max(dir === 'u' ? up : down, t + o.lag + rng() * o.jitter); if (inside(at, c.stall)) at = c.stall![1]; if (inside(at, c.asleep)) at = c.asleep![1]; if (dir === 'u') up = at; else down = at; q.push({ at, f }); };
      const c: Client = { p: null!, match: null, msgs: [], fixes: 0, bonks: 0, hits: 0, bytesIn: 0, bytesOut: 0, victory: null, mute: null, stall: null, asleep: null, local: 5000 * (i + 1), clockOff: 0 };
      const link: wire.Link = {
        serverNow: () => c.local + clock.offset, get rtt() { return clock.rtt; }, atLeast: (s) => clock.atLeast(s, c.local),
        send: (m: ToServer) => { if (m.t === 'hit') { c.hits++; later('u', () => room.game?.onHit(c.p, m.id, m.nx, m.nz)); } },
        sendBin: (b) => { if (inside(t, c.mute)) return; c.bytesOut += b.byteLength; later('u', () => { const d = new DataView(b); room.game?.onState(c.p, d.getUint8(1), d.getUint32(2), readChar(d, 6)); }); },
      };
      const take = (r: ToClient) => {
        c.msgs.push(r); if (r.t === 'fix') c.fixes++; if (r.t === 'bonk') c.bonks++; if (r.t === 'victory') { c.victory = r; c.match = null; }
        if (r.t !== 'round') { c.match?.message(r); return; }
        const M = (c.match = new NetMatch(link, r.info, levels.find((l) => l.id === r.info.level)!, c.p.pid)); if (!M.round.me) return;
        const fly = (o.pilot ?? botPilot)(M, makeRng(i * 7 + r.info.seed), i); M.beforeStep = () => M.round.inputs.set(M.round.me!.id, fly(STEP));
      };
      c.p = { pid: i + 1, token: 't' + i, name: 'P' + (i + 1), look: defaultLook(), wins: 0, room: null, ip: '1.1.1.' + i, online: true, leftAt: 0,
        send: (m) => { const s = JSON.stringify(m); c.bytesIn += s.length; later('d', () => take(JSON.parse(s))); },
        sendBin: (b) => { c.bytesIn += b.byteLength; later('d', () => { const d = new DataView(b), k = d.getUint8(0); if (k === Bin.Snap || k === Bin.Sync) c.match?.binary(d); }); } } as Person;
      clock.add(c.local, t, c.local); // tests start with a fair clock; pings refine it
      tick.push(() => {
        if (inside(t, c.asleep)) return; c.local += 1000 / 60; c.clockOff = c.local + clock.offset - t;
        if (c.local >= nextPing) { nextPing = c.local + (++pings < 6 ? 120 : 1000); const sent = c.local; later('u', () => { const s = t; later('d', () => clock.add(sent, s, c.local)); }); }
        if (c.match) c.match.pump(1 / 60);
      });
      cs.push(c); room.add(c.p);
    }
    o.setup?.(cs); room.start(); const end = t + (o.seconds ?? 420) * 1000;
    while (t < end && (room.game || q.length)) {
      t += 1000 / 60; const due = q.filter((x) => x.at <= t).sort((a, b) => a.at - b.at); if (due.length) { for (let i = q.length - 1; i >= 0; i--) if (q[i].at <= t) q.splice(i, 1); for (const x of due) x.f(); }
      room.tick(); for (const f of tick) f(); o.onTick?.(t, room, cs); for (const c of cs) if (c.match) c.match.round.level.world.events.length = 0;
    }
    return { room, cs, t };
  } finally { Math.random = random; }
}

// ---------------------------------------------------------------- test ground
/** A walled yard with kerbs, a ramp, a spinning disc, a lift, a shuttle, a bounce pad and a pit to jump. */
export const yard = (kind: 'yard' | 'brawl', seconds = 40): LevelDef => ({
  id: kind, name: kind, tagline: '', hint: '', kind: 'points', duration: seconds, theme: 'garden',
  build(b) {
    const S = kind === 'brawl' ? 22 : 40; b.floor(0, 0, S, S, 0); for (const [x, z, w, d] of [[0, -S / 2, S, 1], [0, S / 2, S, 1], [-S / 2, 0, 1, S], [S / 2, 0, 1, S]]) b.box(w, 4, d, { x, y: 2, z });
    b.spawnRing(0, 0, 0, S * 0.34); b.finishLine(0, 0, 0); b.killY = -8; if (kind === 'brawl') return;
    b.box(6, 0.3, 6, { x: -10, y: 0.15, z: -8 }); b.box(5, 1.4, 5, { x: 9, y: 0.7, z: -10 }); b.ramp([9, 0, -2], [9, 1.4, -7.5], 4);
    const q = new Quaternion(), p = new Vector3(), up = new Vector3(0, 1, 0), disc = b.body(-9, 0.25, 9); disc.cyl(4, 0.5); b.onStep((t, dt) => disc.move(p.set(-9, 0.25, 9), q.setFromAxisAngle(up, t * 1.2), dt));
    const lift = b.body(9, 0.5, 9); lift.box(5, 0.6, 5); const none = new Quaternion(); b.onStep((t, dt) => lift.move(p.set(9, 0.9 + Math.sin(t * 1.3) * 0.8, 9), none, dt));
    const bus = b.body(0, 0.2, 14); bus.box(4, 0.5, 3); b.onStep((t, dt) => bus.move(p.set(Math.sin(t * 0.9) * 7, 0.2, 14), none, dt));
    b.cyl(1.6, 0.5, { x: 0, y: 0.25, z: -14, surface: 'bouncy' });
  },
});
const aim = (inp: Input, yaw: number) => { inp.mx = -Math.sin(yaw); inp.mz = -Math.cos(yaw); };
/** Somebody who changes their mind a lot: runs, stops dead, turns, hops, flutters, dives, plants. */
export const wanderer: Pilot = (M, rng) => {
  const inp = noInput(), me = M.round.me!; let left = 0, jump = 0, dive = 0, plant = 0;
  return (dt) => {
    left -= dt; jump -= dt; dive -= dt; plant -= dt;
    if (left <= 0) { left = rng.range(0.25, 1.4); if (rng.chance(0.22)) inp.mx = inp.mz = 0; else if (Math.hypot(me.pos.x, me.pos.z) > 15) aim(inp, Math.atan2(me.pos.x, me.pos.z) + rng.range(-0.7, 0.7)); else aim(inp, me.yaw + rng.range(-2.2, 2.2)); const k = rng(); if (k < 0.45) jump = rng.range(0.08, 1.1); else if (k < 0.55) dive = 0.1; else if (k < 0.62) plant = rng.range(0.3, 1); }
    inp.jump = jump > 0; inp.dive = dive > 0; inp.plant = plant > 0; return inp;
  };
};
/** Chases whoever looks nearest on this screen and dives at them; now and then it plants. */
export const brawler: Pilot = (M, rng) => {
  const inp = noInput(), me = M.round.me!; let rest = 1, dive = 0, plant = 0, foe: Character | null = null, roam = 0, dir = 0;
  return (dt) => {
    rest -= dt; dive -= dt; plant -= dt; roam -= dt; if (M.round.phase !== 'play') return noInput();
    if (!foe?.active || rng.chance(0.01)) foe = M.round.chars.filter((c) => c !== me && c.active).sort((a, b) => a.pos.distanceToSquared(me.pos) - b.pos.distanceToSquared(me.pos))[0] ?? null;
    if (rest > 0) { if (roam <= 0) { roam = rng.range(0.4, 1.2); dir = Math.hypot(me.pos.x, me.pos.z) > 7 ? Math.atan2(me.pos.x, me.pos.z) : me.yaw + rng.range(-1.8, 1.8); if (rng.chance(0.12)) plant = 0.7; } aim(inp, dir); } // get away first
    else if (foe) { const d = Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z), T = d / 14; aim(inp, Math.atan2(-(foe.pos.x + foe.vel.x * T - me.pos.x), -(foe.pos.z + foe.vel.z * T - me.pos.z))); if (d < 3 && me.grounded && me.mode === 'run') { dive = 0.05; rest = rng.range(1.2, 2.6); } }
    inp.dive = dive > 0; inp.plant = plant > 0; return inp;
  };
};

// ---------------------------------------------------------------- measuring
const KINDS = ['up', 'dive', 'bonk'] as const; type Kind = (typeof KINDS)[number];
const kindOf = (k: string): Kind | null => (k === 'jump' || k === 'bounce' || k === 'launch' ? 'up' : k === 'dive' || k === 'bonk' ? k : null);
const _p = new Vector3(), _n = new Vector3(), near: any[] = [];
/** Height of the feet over the nearest floor: negative = sunk in, Infinity = nothing close below. */
function feet(w: World, p: Vector3): number {
  w.gather(p, 0.8, near); let best = Infinity; _p.set(p.x, p.y + TUNE.radius, p.z);
  for (const c of near) { if (c.sensor || c.knock) continue; const d = c.distance(_p, _n); if (_n.y > TUNE.groundNormal && d > -0.9) best = Math.min(best, (d - TUNE.radius) / _n.y); } return best;
}
interface Stats { human: number[]; bot: number[]; frames: number; pops: number; shake: number; sunk: number; hover: number; grounded: number; drift: number[]; clock: number[]; right: Record<Kind, number>; missed: Record<Kind, number>; extra: Record<Kind, number> }
const zero = () => ({ up: 0, dive: 0, bonk: 0 });
interface Track { pos: Vector3; step: Vector3; vel: Vector3; tick: number; n: number }
interface Hit { from: number; to: number; at: number; landed: number; felt: number; blocked: boolean; fate: string }

export class Meter {
  per: Stats[] = []; truthShake = { sum: 0, n: 0 }; hits: Hit[] = []; /** diver's screen said "planted" */ rebounds = 0; doubles = 0;
  private tracks = new Map<string, Track>(); private round: Round | null = null; private lastBonk = new Map<number, number>(); private hist = new Map<number, Float64Array>(); private hooked = new WeakSet<object>(); private t = 0;
  private truth: { t: number; who: number; kind: Kind; seen: boolean[] }[] = []; private shown: { t: number; who: number; kind: Kind; client: number; used: boolean }[] = [];
  private stats(i: number) { return (this.per[i] ??= { human: [], bot: [], frames: 0, pops: 0, shake: 0, sunk: 0, hover: 0, grounded: 0, drift: [], clock: [], right: zero(), missed: zero(), extra: zero() }); }
  onTick = (t: number, room: Room, cs: Client[]) => {
    this.t = t; const S = room.game?.round; if (!S) return;
    if (S !== this.round) { this.flush(); this.round = S; this.hist.clear(); this.tracks.clear(); const w = S.level.world, emit = w.emit.bind(w); w.emit = (k, who, p, at) => { if (who && !who.remote) this.real(k, who.id, cs.length); emit(k, who, p, at); }; }
    const cols = S.level.world.colliders, a = new Float64Array(cols.length * 4); cols.forEach((c, i) => { a[i * 4] = c.pos.x; a[i * 4 + 1] = c.pos.y; a[i * 4 + 2] = c.pos.z; a[i * 4 + 3] = c.enabled ? 1 : 0; }); this.hist.set(S.tick, a); this.hist.delete(S.tick - 60);
    if (S.phase !== 'play') return; const info = room.game!.info!, live = cs.map((c) => (c.match && c.match.info.t0 === info.t0 && c.match.round.phase === 'play' ? c.match : null));
    live.forEach((M, i) => { if (M) { this.hook(M, i, cs); for (const e of M.round.level.world.events) if (e.who === M.round.me && e.who) this.real(e.kind, e.who.id, cs.length); } });
    live.forEach((M, i) => {
      if (!M) return; const s = this.stats(i), R = M.round, w = R.level.world; s.clock.push(Math.abs(cs[i].clockOff));
      const h = this.hist.get(R.tick); if (h && S.tick % 15 === 0) { let worst = 0; w.colliders.forEach((k, j) => { if (k.dynamic && k.enabled && h[j * 4 + 3]) worst = Math.max(worst, Math.hypot(k.pos.x - h[j * 4], k.pos.y - h[j * 4 + 1], k.pos.z - h[j * 4 + 2])); }); s.drift.push(worst); }
      for (const e of w.events) { const k = kindOf(e.kind); if (k && e.who && e.who !== R.me) this.shown.push({ t, who: e.who.id, kind: k, client: i, used: false }); }
      for (const c of R.chars) {
        const own = c === R.me, tr = this.track(i + '/' + c.id, c, R.tick); if (tr < 0) continue; if (own) { this.truthShake.sum += tr; this.truthShake.n++; continue; }
        const j = live.findIndex((m) => m?.myId === c.id), real = j >= 0 ? live[j]!.round.me! : S.chars.find((x) => x.id === c.id)!; if (!real.active || !c.active) continue;
        if (S.tick % 5 === 0) (j >= 0 ? s.human : s.bot).push(c.pos.distanceTo(real.pos)); s.frames++; s.shake += tr; if (this.popped) s.pops++;
        const gap = feet(w, c.pos); if (gap < -0.08) s.sunk++; if (c.grounded) { s.grounded++; if (gap > 0.12) s.hover++; }
      }
    });
  };
  private popped = false;
  /** Size of the change in motion this tick, m/s^2, or -1 if there is nothing to compare with. */
  private track(key: string, c: Character, tick: number): number {
    let k = this.tracks.get(key); if (!k) this.tracks.set(key, (k = { pos: new Vector3(), step: new Vector3(), vel: new Vector3(), tick: -9, n: 0 })); const n = tick - k.tick; if (n === 0) return -1;
    if (!c.active || n < 0 || n > 3) { k.n = 0; k.tick = tick; k.pos.copy(c.pos); k.vel.copy(c.vel); return -1; }
    _p.copy(c.pos).sub(k.pos).divideScalar(n); _n.copy(k.vel).add(c.vel).multiplyScalar(STEP / 2); this.popped = k.n > 0 && Math.min(_p.distanceTo(_n), Math.hypot(_p.x - c.vel.x * STEP, _p.y - c.vel.y * STEP, _p.z - c.vel.z * STEP)) > 0.12;
    const acc = k.n > 0 ? Math.min(400, Math.hypot(_p.x - k.step.x, _p.z - k.step.z) / (STEP * STEP) / n) : -1; k.step.copy(_p); k.pos.copy(c.pos); k.vel.copy(c.vel); k.tick = tick; k.n++; return acc;
  }
  private real(kind: string, who: number, n: number) {
    const k = kindOf(kind); if (k) this.truth.push({ t: this.t, who, kind: k, seen: Array(n).fill(false) });
    if (kind !== 'bonk' && kind !== 'block') return; if (kind === 'bonk') { if (this.t - (this.lastBonk.get(who) ?? -9999) < 900) this.doubles++; this.lastBonk.set(who, this.t); } const h = this.hits.find((x) => x.to === who && !x.landed && this.t - x.at < 1200); if (h) { h.landed = this.t; h.blocked = kind === 'block'; }
  }
  /** Watch what happens to every dive that connects on this screen. */
  private hook(M: NetMatch, i: number, cs: Client[]) {
    if (this.hooked.has(M)) return; this.hooked.add(M); const w = M.round.level.world, on = w.onTackle!; let last = new Map<number, number>();
    w.onTackle = (a, b, nx, nz) => { if (a === M.round.me && this.t - (last.get(b.id) ?? -9999) > 900) { last.set(b.id, this.t); if (b.mode === 'plant') this.rebounds++; else { const j = cs.findIndex((c) => c.match?.myId === b.id), v = cs[j]?.match?.round.me; this.hits.push({ from: a.id, to: b.id, at: this.t, landed: 0, felt: cs[j]?.bonks ?? -1, blocked: false, fate: v && !v.active ? 'gone' : v && v.invuln > 0 ? 'immune' : v?.mode === 'plant' ? 'planted' : 'open' }); } } on(a, b, nx, nz); };
  }
  private flush() {
    for (const e of this.truth) for (let i = 0; i < this.per.length; i++) {
      const s = this.per[i]; if (!s || this.shown.length === 0) continue; const m = this.shown.find((x) => !x.used && x.client === i && x.who === e.who && x.kind === e.kind && x.t > e.t - 700 && x.t < e.t + 1000);
      if (m) { m.used = true; s.right[e.kind]++; } else if (!this.mine(i, e.who)) s.missed[e.kind]++;
    }
    for (const x of this.shown) if (!x.used) this.per[x.client].extra[x.kind]++; this.truth = []; this.shown = [];
  }
  private owners = new Map<number, number>(); private mine(i: number, who: number) { return this.owners.get(i) === who; }
  own(i: number, id: number) { this.owners.set(i, id); }
  done() { this.flush(); return this; }
  /** Everybody's numbers rolled into one. */
  total(): Stats { const o = zero, r: Stats = { human: [], bot: [], frames: 0, pops: 0, shake: 0, sunk: 0, hover: 0, grounded: 0, drift: [], clock: [], right: o(), missed: o(), extra: o() }; for (const s of this.per) if (s) { for (const k of ['human', 'bot', 'drift', 'clock'] as const) for (const v of s[k]) r[k].push(v); for (const k of ['frames', 'pops', 'shake', 'sunk', 'hover', 'grounded'] as const) r[k] += s[k]; for (const k of KINDS) { r.right[k] += s.right[k]; r.missed[k] += s.missed[k]; r.extra[k] += s.extra[k]; } } return r; }
  tackles() {
    const H = this.hits.filter((h) => h.at < this.t - 1200); for (const h of H) if (h.fate === 'open' && !h.landed && this.hits.some((x) => x !== h && x.to === h.to && x.landed && !x.blocked && x.landed < h.at + 700 && x.landed > h.at - 1100)) h.fate = 'immune'; // somebody else was quicker
    const landed = H.filter((h) => h.landed && !h.blocked), wait = landed.map((h) => h.landed - h.at), open = H.filter((h) => h.fate === 'open');
    return { connected: H.length, landed: landed.length, blocked: H.filter((h) => h.blocked).length, immune: H.filter((h) => h.fate === 'immune' && !h.landed).length, doubles: this.doubles, gone: H.filter((h) => h.fate === 'gone').length, lost: open.filter((h) => !h.landed).length, open: open.length, rebounds: this.rebounds, delay: pct(wait, 0.5) };
  }
}
export const pct = (a: number[], p: number) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
export const pilots: Record<string, Pilot> = { yard: wanderer, brawl: brawler };

const line = (name: string, s: Stats) => {
  const min = s.frames / 3600, f = (v: number) => v.toFixed(2), ev = KINDS.map((k) => `${k} ${s.right[k]}/${s.right[k] + s.missed[k]}+${s.extra[k]}`).join(' ');
  return `${name} | people off by p50 ${f(pct(s.human, 0.5))} p95 ${f(pct(s.human, 0.95))} | bots p50 ${f(pct(s.bot, 0.5))} p95 ${f(pct(s.bot, 0.95))} m | pops ${(s.pops / min).toFixed(1)}/min | shake ${(s.shake / s.frames).toFixed(1)} | sunk ${((100 * s.sunk) / s.frames).toFixed(1)}% hover ${((100 * s.hover) / Math.max(1, s.grounded)).toFixed(1)}% | events right/all+extra ${ev}`;
};
const A = process.argv.slice(2);
if (process.argv[1]?.endsWith('netsim.ts')) {
  const num = (k: string, d: number) => { const i = A.indexOf('--' + k); return i < 0 ? d : +A[i + 1]; }, mode = A[0] ?? 'pond', T0 = performance.now(), M = new Meter(), lab = mode in pilots;
  const r = await netsim({ mode, clients: num('clients', 6), fill: num('fill', lab ? 6 : 24), lag: num('lag', 60), jitter: num('jitter', 20), seed: num('seed', 1), levels: lab ? [yard(mode as 'yard')] : undefined, pilot: pilots[mode], onTick: (t, room, cs) => { cs.forEach((c, i) => c.match && M.own(i, c.match.myId)); M.onTick(t, room, cs); const S = room.game?.round; if (S && S.tick % 600 === 0 && A.includes('--trace')) console.log(S.def.id, S.tick, 'alive', S.alive.length, 'safe', S.safe.length); } });
  M.done(); const secs = (r.t - 1000) / 1000, overs = r.cs.map((c) => c.msgs.filter((m) => m.t === 'over').map((m) => JSON.stringify(m)).join()), all = M.total(), T = M.tackles(), names = [...new Set(r.cs[0].msgs.flatMap((m) => (m.t === 'round' ? [m.info.level + ':' + m.info.quota] : [])))];
  console.log(`${mode} ${num('lag', 60)}/${num('jitter', 20)} | rounds ${names.join(' ')} | ${r.cs.every((c) => c.victory) ? 'victory on all clients' : 'NO VICTORY'} | results agree ${new Set(overs).size === 1} | obstacle drift p50 ${pct(all.drift, 0.5).toFixed(2)} p99 ${pct(all.drift, 0.99).toFixed(2)} | clock off p95 ${pct(all.clock, 0.95).toFixed(0)} ms | overruled ${r.cs.map((c) => c.fixes).join(',')} | down ${(r.cs[0].bytesIn / secs / 1024).toFixed(1)} up ${(r.cs[0].bytesOut / secs / 1024).toFixed(1)} KB/s | ${secs.toFixed(0)}s game in ${((performance.now() - T0) / 1000).toFixed(1)}s`);
  if (A.includes('--each')) M.per.forEach((s, i) => console.log(line('  client ' + (i + 1), s))); console.log(line('  everybody', all) + ` (own body shakes ${(M.truthShake.sum / Math.max(1, M.truthShake.n)).toFixed(1)})`);
  if (T.connected) console.log(`  dives connected on screen ${T.connected}: landed ${T.landed}, blocked ${T.blocked}, already immune ${T.immune}, victim gone ${T.gone}, twice ${T.doubles}, lost ${T.lost} of ${T.open} open | seen planted ${T.rebounds} | felt after ${T.delay.toFixed(0)} ms`);
}
void wrapAngle;
