import { randomBytes } from 'node:crypto';
import { Vector3 } from 'three';
import { makeRng } from '../src/core/rng';
import { planHarvest, quotasFor } from '../src/game/harvest';
import { STEP, type Round } from '../src/game/round';
import type { LevelDef } from '../src/levels/types';
import type { Character } from '../src/physics/character';
import { capture, encSnap, encSync, FIELD, GroundIndex, readChar, NO_WISH, SNAP_EVERY, SYNC_EVERY, wishPush, type CharState, type NetEntrant, type RoomOpts, type RoundInfo, type ToClient } from '../src/net/protocol';
import { BOT_NAMES, randomLook, type Look } from '../src/view/looks';
import { Guard, ServerRound } from './apply';

/** One connected person, whichever socket they are on right now. */
export interface Person {
  pid: number; token: string; name: string; look: Look; wins: number; room: import('./room').Room | null;
  /** network address, '' when it says nothing about who this is (behind a proxy we do not trust) */
  ip: string;
  send(m: ToClient): void; sendBin(b: ArrayBuffer): void; /** same as send, already packed */ sendText?(s: string): void;
  online: boolean; leftAt: number; /** first seen */ since?: number; /** games in a row played without touching anything */ idle?: number;
}
/** What a match needs from the room around it. */
export interface Stage {
  opts: RoomOpts; pace: number; people: Person[];
  seated(pid: number): Person | undefined;
  cast(m: ToClient): void;
  /** due: when this should have gone out, on the server clock */
  castBin(b: ArrayBuffer, due?: number): void;
  won(pid: number): void;
  /** this player did something for the first time in this game */
  stirred?(pid: number): void;
  /** who is still in the match changed */
  changedPlayers?(): void;
}
/** A running match as the room sees it: in this thread (Game) or in a worker (RemoteGame). */
export interface Match {
  done: boolean; round: Round | null; info: RoundInfo | null;
  playing(p: Person): boolean; welcome(p: Person): void; gone(p: Person): void; /** connection dropped, seat kept */ away(p: Person): void;
  onState(p: Person, round: number, tick: number, s: CharState): void; onHit(p: Person, to: number, nx: number, nz: number): void; emote(p: Person, n: number): void; /** a page that has just loaded asks where its rootling is */ where(p: Person): void;
  tick(): void; stop(): void;
}
/** seconds from "round" to kickoff: reveal card, fly-over, countdown */
const PREP = 13, RESULTS = 7, VICTORY = 9;
/** silent for this long: a bot takes over. ABSENT: nobody waits for somebody who has been gone this long. */
const QUIET_MS = 2500, ABSENT_MS = 20000;
/** ignoring a correction for this long hands the character to a bot, for LOCK_MS at first and longer each time */
const DEFY_MS = 4000, LOCK_MS = 3000, FIX_EVERY = 700;
/** caught flying this often in one round: a bot flies it from there on, for a while */
const FLIGHTS = 3;
/** every: ms between two tackles of the same victim. each: victims per dive. */
const PAIR_MS = 700, HITS = { every: 300, burst: 4, refill: 900, each: 3 }, HIT_WAIT = 250;
/** ms between two answers to "where am I", and answers per round */
const ASK_EVERY = 1500, ASKS = 8;
const TICK_MS = STEP * 1000, _v = new Vector3();

/** One person's hold on a character for one round. */
class Pilot {
  heard = 0; sampled = -1; fixAt = -1e9; fixSince = 0; lockUntil = 0; locks = 0; askedAt = -1e9; asked = 0; /** where it stood at the start of the round */ readonly home: Vector3; hits = HITS.burst; hitAt = -1e9; hitTo = -1; flights = 0; /** who this dive has hit already */ struck = new Set<number>(); struckIn = -1; pending: { to: number; nx: number; nz: number; until: number }[] = [];
  constructor(public c: Character, public guard: Guard) { this.home = c.pos.clone(); }
  /** still about where it started, which is where a new page puts it anyway */
  get fresh() { return this.c.checkpoint < 0 && this.c.pos.distanceTo(this.home) < 4; }
}

/** A whole tournament (or one level) for one room. The only place that decides who is safe. */
export class Game implements Match {
  done = false; round: ServerRound | null = null; info: RoundInfo | null = null;
  /** corrections by reason, for the log */
  refused: Record<string, number> = {};
  private G!: GroundIndex; private plan: LevelDef[]; private quotas: number[]; private no = -1; private field: NetEntrant[];
  /** pid -> character id, for as long as that person stays */
  private by = new Map<number, number>(); private pilots = new Map<number, Pilot>(); private states: CharState[] = []; private tackled = new Map<number, number>(); private places = new Map<number, number>();
  private readonly key = randomBytes(6).toString('base64url'); /** people who have done something in this game */ private stirred = new Set<number>(); private whole: boolean; /** people only: a body without its player stands still, and nobody is replaced */ private bots: boolean;
  private wakeAt = 0; private next: (() => void) | null = null; private overSent = false; private victory: ((p: Person) => void) | null = null;

  constructor(private stage: Stage, humans: Person[], levels: LevelDef[], private now: () => number, seed: number) {
    this.bots = stage.opts.fill > 0; const rng = makeRng(seed), n = this.bots ? Math.max(humans.length, Math.min(FIELD, stage.opts.fill), 2) : humans.length, names = rng.shuffle(BOT_NAMES);
    this.field = Array.from({ length: n }, (_, id) => { const p = humans[id]; if (p) this.by.set(p.pid, id); return { id, pid: p?.pid ?? 0, name: p?.name ?? names[id % names.length], look: p?.look ?? randomLook(rng) }; });
    const one = levels.find((l) => l.id === stage.opts.mode); this.whole = !one;
    if (one) { this.plan = [one]; this.quotas = [one.final ? 1 : Math.max(1, Math.round(n * 0.6))]; } else { this.quotas = quotasFor(n); this.plan = planHarvest(levels, rng).slice(-this.quotas.length); }
    this.nextRound();
  }
  playing(p: Person) { const id = this.by.get(p.pid); return id !== undefined && this.field.some((e) => e.id === id); }
  stop() { this.done = true; this.next = null; }
  private person(id: number) { for (const [pid, i] of this.by) if (i === id) return this.stage.seated(pid); return undefined; }
  private later(sec: number, f: () => void) { this.wakeAt = this.now() + sec * 1000 * this.stage.pace; this.next = f; }

  private nextRound() {
    if (!this.bots) this.field = this.field.filter((e) => e.pid); // whoever left between two rounds
    this.no++; const def = this.plan[this.no], seed = (Math.random() * 1e6) | 0, quota = Math.max(1, Math.min(this.quotas[this.no], this.field.length - 1));
    const R = (this.round = new ServerRound(def, this.field.map((e) => ({ id: e.id, name: e.name, isBot: this.bots, skill: 0.3 + ((e.id * 0.618) % 1) * 0.65 })), quota, seed));
    // fresh states: the packer remembers what it last sent per state object
    this.G = new GroundIndex(R.level); this.overSent = false; this.tackled.clear(); this.pilots.clear(); this.states = R.chars.map(() => ({}) as CharState);
    for (const [pid, id] of this.by) { const c = R.chars.find((x) => x.id === id), p = this.stage.seated(pid); if (!c) continue; const q = new Pilot(c, new Guard(R, c, this.G)); this.pilots.set(pid, q); if (p?.online) { R.toRemote(c); q.heard = this.now() + PREP * 1000 * this.stage.pace; } }
    R.level.world.onTackle = (a, b, nx, nz) => { if (this.fresh(a.id, b.id)) this.person(b.id)?.send({ t: 'bonk', nx, nz, p: 7, up: 4, by: a.id }); };
    this.info = { game: this.key, round: this.no + 1, of: this.plan.length, level: def.id, seed, quota: R.quota, field: this.field, t0: this.now(), start: Math.round((PREP * this.stage.pace) / STEP), colliders: R.level.world.colliders.length };
    this.stage.cast({ t: 'round', info: this.info });
  }
  /** one tackle per pair every so often */
  private fresh(a: number, b: number) { const k = a * 100 + b, t = this.now(); if (t < (this.tackled.get(k) ?? 0)) return false; this.tackled.set(k, t + PAIR_MS); return true; }

  /** late joiner or reconnect */
  welcome(p: Person) {
    if (!this.info || !this.round) return; if (this.victory) { this.victory(p); return; }
    p.send({ t: 'round', info: this.info }); const q = this.pilots.get(p.pid); if (q && !q.c.remote && this.live(q.c)) this.back(p, q); if (this.overSent) this.sayOver(p);
  }
  private live(c: Character) { return !c.finished && !c.eliminated && this.round!.phase !== 'over'; }
  /** Somebody refreshed the page. The new one starts from the spawn point, so without an answer it would report itself back to the start. */
  where(p: Person) { const q = this.pilots.get(p.pid), t = this.now(); if (!q || this.round?.phase !== 'play' || !this.live(q.c) || q.fresh || t < q.lockUntil || t - q.askedAt < ASK_EVERY || q.asked >= ASKS) return; q.askedAt = t; q.asked++;
    if (!q.c.remote) this.back(p, q); else { q.heard = t; q.sampled = -1; this.fix(p, q); } } // the checks carry on as they were: asking must not buy anybody time in the air
  /** Hand a character back to its player. */
  private back(p: Person, q: Pilot) { const t = this.now(); this.round!.toRemote(q.c); q.heard = t + 6000; q.sampled = -1; this.fix(p, q, undefined, true); }
  /** Tell a player where it really is. */
  private fix(p: Person, q: Pilot, at?: Vector3, fresh = false) {
    const R = this.round!, c = q.c, t = this.now();
    if (!c.active && !c.lost) { R.respawn(c); fresh = true; } else if (at) { const yaw = c.yaw; c.reset(at, yaw); }
    if (!q.guard.fixing) q.fixSince = t; q.guard.moved(true, fresh); q.fixAt = t; q.pending.length = 0; p.send({ t: 'fix', x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, cp: c.checkpoint });
  }
  /** Nobody steers this body for now. */
  private park(c: Character) { if (this.bots) this.round!.toBot(c); else this.round!.toIdle(c); }
  /** left for good: a bot takes the body over, or it is out where there are none */
  gone(p: Person) {
    const id = this.by.get(p.pid); if (id === undefined) return; this.by.delete(p.pid); const q = this.pilots.get(p.pid); this.pilots.delete(p.pid);
    if (q && this.round) { if (this.bots) this.round.toBot(q.c); else this.round.leave(q.c); } const e = this.field.find((x) => x.id === id); if (e) e.pid = 0;
  }
  away() { /* its reports stop, the quiet timer does the rest */ }

  onState(p: Person, round: number, tick: number, s: CharState) {
    const R = this.round, q = this.pilots.get(p.pid), t = this.now(); if (!R || !this.info || !q || round !== (this.info.round & 255) || !this.live(q.c) || t < q.lockUntil) return; const c = q.c;
    if (!c.remote) { this.back(p, q); return; } // it was on autopilot
    q.heard = Math.max(t, q.heard);
    if ((s.mode !== 'run' && s.mode !== 'stun') || (s.wish !== NO_WISH && (s.wish & NO_WISH ? s.wish !== NO_WISH : wishPush(s.wish) > 0.05))) this.stir(p);
    if (q.guard.take(s, tick)) {
      q.sampled = Math.min(R.tick, Math.max(R.tick - 30, tick)); R.trace(c); if (q.pending.length) q.pending = q.pending.filter((h) => t < h.until && !this.strike(q, h.to, h.nx, h.nz));
      if (R.def.kind === 'race' && R.phase === 'play' && R.unearned(c)) { c.active = false; this.fix(p, q); } return;
    }
    if (q.guard.why === 'soon') return; // it will be right in a moment
    if (!q.guard.fixing && q.guard.why === 'flight' && ++q.flights >= FLIGHTS) { this.refused.grounded = (this.refused.grounded ?? 0) + 1; this.bench(q, t); return; }
    if (!q.guard.fixing) this.refused[q.guard.why] = (this.refused[q.guard.why] ?? 0) + 1; if (t - q.fixAt < FIX_EVERY) return;
    if (q.guard.fixing && t - q.fixSince > DEFY_MS) { this.bench(q, t); return; }
    this.fix(p, q, q.guard.fixing ? undefined : q.guard.retreat(_v));
  }
  /** It will not listen: the body is taken away for a while, longer each time. */
  private bench(q: Pilot, t: number) { q.lockUntil = t + LOCK_MS * ++q.locks; q.flights = 0; q.guard.fixing = false; q.pending.length = 0; this.park(q.c); }
  private stir(p: Person) { if (this.stirred.has(p.pid)) return; this.stirred.add(p.pid); p.idle = 0; this.stage.stirred?.(p.pid); }
  onHit(p: Person, to: number, nx: number, nz: number) {
    const q = this.pilots.get(p.pid), l = Math.hypot(nx, nz), t = this.now(); if (!q || !q.c.remote || !this.live(q.c) || !(l > 0.5 && l < 1.5)) return;
    // the hit can overtake the reports that show the dive, so it gets a moment to be proven
    if (!this.strike(q, to, nx / l, nz / l) && q.pending.length < HITS.each) q.pending.push({ to, nx: nx / l, nz: nz / l, until: t + HIT_WAIT });
  }
  /** False = not proven yet: a later report may show it. */
  private strike(q: Pilot, to: number, nx: number, nz: number): boolean {
    const R = this.round!, G = q.guard, a = q.c, b = R.chars.find((c) => c.id === to), t = this.now(); if (!b || a === b || R.phase !== 'play' || !a.active || !b.active) return true;
    if (!G.diving()) return false; if (q.struckIn !== G.dives) { q.struckIn = G.dives; q.struck.clear(); } if (q.struck.has(to) || q.struck.size >= HITS.each) return true;
    // a tackle needs a closing speed of 6 m/s: ours along the hit, plus whatever the other one brings to it
    // head-on, the other one may bring nearly all of it, but somebody who stands still is not diving
    const see = G.reach(b, nx, nz); if (see.off > see.may || see.own < 3 || Math.max(0, see.lunge) + see.speed < 5.5) return false;
    q.hits = Math.min(HITS.burst, q.hits + Math.max(0, t - q.hitAt) / HITS.refill); if ((t - q.hitAt < HITS.every && q.hitTo === to) || q.hits < 1 || !this.fresh(a.id, b.id)) return true; q.hits--; q.hitAt = t; q.hitTo = to; q.struck.add(to);
    if (b.remote) this.person(b.id)?.send({ t: 'bonk', nx, nz, p: 7, up: 4, by: a.id }); else b.bonk(R.level.world, nx, nz, 7, 4); return true;
  }
  emote(p: Person, n: number) { const id = this.by.get(p.pid); this.stir(p); if (id !== undefined) this.stage.cast({ t: 'emote', id, n }); }

  /** Milliseconds until the next step is due. */
  get wait() { const I = this.info; return I && this.round ? I.t0 + (this.round.tick + 1) * TICK_MS - this.now() : 5; }
  tick() {
    const R = this.round, I = this.info; if (!R || !I || this.done) return; const t = this.now(), target = Math.floor((t - I.t0) / TICK_MS + 1e-6); let n = 0, snap = false, sync = false;
    while (R.tick < target && n++ < 40) {
      if (R.tick + 1 === I.start) R.start();
      R.step(); R.level.world.events.length = 0; if (R.tick % SNAP_EVERY === 0) snap = true; if (R.tick % SYNC_EVERY === 0) sync = true;
    }
    for (const q of this.pilots.values()) if (q.c.remote && t - q.heard > QUIET_MS && this.live(q.c)) { q.guard.fixing = false; this.park(q.c); }
    if (!this.bots && R.phase === 'play') for (const [pid, q] of this.pilots) if (!q.c.remote && this.live(q.c)) { const p = this.stage.seated(pid); if (p && !p.online && t - p.leftAt > ABSENT_MS) R.leave(q.c); }
    // after a pause only the present is worth sending
    if (snap) this.snap(); if (sync && R.level.synced.length) this.stage.castBin(encSync(I.round, R.tick, R.level));
    // nobody left to play for: wrap the round up instead of making people watch bots
    if (R.phase === 'play' && R.timeLeft > 6 && !R.alive.some((c) => this.wanted(this.person(c.id), t))) R.timeLeft = 6;
    if (R.phase === 'over' && !this.overSent) { this.overSent = true; this.snap(); this.sayOver(); this.finish(R); }
    if (this.next && t >= this.wakeAt) { const f = this.next; this.next = null; f(); }
  }
  /** Worth playing on for: here, or just gone, and not asleep since the last game. */
  private wanted(p: Person | undefined, t: number) { return !!p && (p.online || t - p.leftAt < ABSENT_MS) && (!p.idle || this.stirred.has(p.pid)); }
  private snap() {
    const R = this.round!, I = this.info!; R.chars.forEach((c, i) => capture(c, this.G, this.states[i]));
    for (const q of this.pilots.values()) if (q.c.remote) { const s = this.states[R.chars.indexOf(q.c)]; s.age = q.sampled < 0 ? 0 : R.tick - q.sampled; }
    this.stage.castBin(encSnap(I.round, R.tick, this.states), R.tick > 90 ? I.t0 + R.tick * TICK_MS : 0); // the first moments, behind the reveal card, do not count as late
  }
  private sayOver(to?: Person) { const R = this.round!, m: ToClient = { t: 'over', round: this.info!.round, tick: R.tick, safe: R.safe.map((c) => c.id), out: R.out.map((c) => c.id) }; if (to) to.send(m); else this.stage.cast(m); }
  private finish(R: Round) {
    const last = this.no === this.plan.length - 1, best = R.safe[0], all = this.field; for (const c of R.chars) this.places.set(c.id, c.place); const safe = new Set(R.safe.map((c) => c.id)); this.field = all.filter((e) => safe.has(e.id));
    this.later(last && R.def.final ? 3 : RESULTS, () => {
      const t = this.now(); const on = this.bots ? this.field : this.field.filter((e) => e.pid); if (!last && on.length > (this.bots ? 0 : 1) && on.some((e) => this.wanted(this.person(e.id), t))) { this.nextRound(); return; }
      const w = all.find((e) => e.id === best.id)!, winner = this.person(w.id); if (winner && this.whole) { winner.wins++; this.stage.won(winner.pid); }
      this.victory = (p) => p.send({ t: 'victory', game: this.key, id: w.id, pid: w.pid, name: w.name, look: w.look, place: this.places.get(this.by.get(p.pid) ?? -1) ?? 0 });
      for (const p of this.stage.people) this.victory(p); this.later(VICTORY, () => (this.done = true));
    });
  }
}
/** A state message as it came off the wire. */
export const unpackState = (d: DataView) => ({ round: d.getUint8(1), tick: d.getUint32(2), s: readChar(d, 6) });
