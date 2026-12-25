import type { LevelDef } from '../src/levels/types';
import { enough, FIELD, SEATS, type Member, type RoomInfo, type RoomOpts, type ToClient } from '../src/net/protocol';
import { Game, type Match, type Person, type Stage } from './game';
export type { Match, Person } from './game';

interface Seat { p: Person; joined: number }
/** Where a room's matches run. The default is right here; the server hands them to worker threads. */
export type Launch = (stage: Stage, humans: Person[], seed: number) => Match;
/** seconds an open garden waits for people, and how long once it is full */
const PUBLIC_WAIT = 20, FULL_WAIT = 5;
/** the host keeps the job this long after dropping out, and gets it back on return */
const HOST_GRACE = 15000, NOT_AGAIN = 10 * 60000;
/** ms between two pieces of news about the room. One goes to everybody and lists everybody, so big gardens hear it less often. */
const tellEvery = (n: number) => 200 + n * 20;
/** a seat somebody left this long ago may go to a newcomer when the garden is full */
const COLD = 3000;
/** games in a row without touching anything before an open garden sends you off */
const ASLEEP = 2;
const SNAG = 'That match hit a snag and had to stop. Sorry! You can start a new one.';

/** One garden: who is in it, who hosts, whose turn it is. Knows nothing about sockets. */
export class Room implements Stage {
  seats = new Map<number, Seat>(); /** 0 in open gardens: strangers do not get to boss each other around */ host = 0; opts: RoomOpts = { fill: FIELD, mode: 'harvest' }; emptySince: number; game: Match | null = null; crashes = 0;
  private owner = 0; private startAt = 0; private counter = 0; private games = 0; private dirty = false; private toldAt = -1e9; private startedAt = 0;
  /** each person's last game and how many they have played, kept while they step out so leaving is no way to jump the queue */
  private played = new Map<number, { last: number; n: number }>();
  /** when each person first sat down here */
  private known = new Map<number, number>(); private field: Person[] = []; private awake = new Set<number>(); /** address that opened it */ by = '';
  private out = new Set<number>(); private outIps = new Map<string, number>(); private launch: Launch;
  onEvent: (ev: string, data: Record<string, unknown>) => void = () => {};
  constructor(public code: string, public open: boolean, private levels: LevelDef[], private now: () => number, /** shorter breaks for tests */ public pace = 1, launch?: Launch) { this.emptySince = now(); this.launch = launch ?? ((stage, humans, seed) => new Game(stage, humans, levels, now, seed)); }

  get people() { return [...this.seats.values()].map((s) => s.p); }
  get size() { return this.seats.size; }
  get here() { let n = 0; for (const s of this.seats.values()) if (s.p.online) n++; return n; }
  seated(pid: number) { return this.seats.get(pid)?.p; }

  /** Was this person thrown out? Also catches a new face from the same address, unless it sat here before the kick. */
  bars(p: Person) { if (this.out.has(p.pid)) return true; const at = p.ip ? this.outIps.get(p.ip) : undefined; return at !== undefined && this.now() - at < NOT_AGAIN && (this.known.get(p.pid) ?? Infinity) > at; }
  /** seats taken from one address, people who are away included */
  from(ip: string) { let n = 0; if (ip) for (const s of this.seats.values()) if (s.p.ip === ip) n++; return n; }
  /** Everybody is away. For how long? 0 = somebody is here. */
  get deserted() { let last = -Infinity; for (const s of this.seats.values()) { if (s.p.online) return 0; last = Math.max(last, s.p.leftAt); } return this.size ? this.now() - last : this.now() - this.emptySince; }
  /** the seat a newcomer may have when all are taken */
  private cold(): Person | null { let v: Person | null = null; for (const { p } of this.seats.values()) if (!p.online && p.pid !== this.owner && this.now() - p.leftAt > COLD && (!v || p.leftAt < v.leftAt)) v = p; return v; }
  get fits() { return this.size < SEATS || !!this.cold(); }
  add(p: Person): boolean {
    if (this.bars(p)) return false; if (this.size >= SEATS) { const v = this.cold(); if (!v) return false; this.remove(v); } if (!this.known.has(p.pid)) this.known.set(p.pid, this.now()); p.room = this; this.seats.set(p.pid, { p, joined: this.counter++ }); if (!this.open && !this.owner) this.owner = this.host = p.pid;
    this.settle(); this.arm(); p.send({ t: 'room', room: this.info() }); this.dirty = true; this.game?.welcome(p); return true;
  }
  remove(p: Person) {
    if (!this.seats.delete(p.pid)) return; p.room = null; this.game?.gone(p); p.send({ t: 'room', room: null }); if (this.owner === p.pid) this.owner = -1; if (this.host === p.pid) this.host = 0;
    if (!this.size) { this.emptySince = this.now(); this.game?.stop(); this.game = null; } this.settle(); this.arm(); this.dirty = true;
  }
  /** Only the host of a garden with a code can do this. */
  kick(by: Person, pid: number): Person | null {
    const v = this.seated(pid); if (!v || by.pid !== this.host || v === by || pid === this.owner) return null; this.out.add(pid); // whoever minds the garden for a moment cannot take it
    // others in the room at the same address (a household) mean the address says too little
    if (v.ip && !this.people.some((q) => q !== v && q.ip === v.ip)) this.outIps.set(v.ip, this.now());
    this.remove(v); v.send({ t: 'error', code: 'kicked', text: 'The host pulled you out of the garden.' }); return v;
  }
  /** connection dropped or came back; the seat is kept for a while */
  changed(p?: Person) { this.settle(); this.arm(); this.dirty = true; if (p?.online) { p.send({ t: 'room', room: this.info() }); this.game?.welcome(p); } else if (p) this.game?.away(p); }
  private settle() {
    if (this.open) { this.host = 0; return; } const h = this.seated(this.host), was = this.host, o = this.seated(this.owner);
    if (o?.online) this.host = o.pid; else if (!h || (!h.online && this.now() - h.leftAt > HOST_GRACE)) this.host = this.people.find((x) => x.online)?.pid ?? h?.pid ?? this.people[0]?.pid ?? 0;
    if (this.host !== was) this.dirty = true;
  }
  /** Open gardens start by themselves as long as there is somebody to play with. */
  private arm() {
    if (!this.open || this.game) return; const n = this.here, s = (x: number) => this.now() + x * 1000 * this.pace, was = this.startAt;
    if (n < enough(this.opts)) this.startAt = 0; else if (!this.startAt) this.startAt = s(PUBLIC_WAIT); if (n >= FIELD) this.startAt = Math.min(this.startAt, s(FULL_WAIT)); if (this.startAt !== was) this.dirty = true;
  }

  info(): RoomInfo {
    const members: Member[] = this.people.map((p) => ({ pid: p.pid, name: p.name, look: p.look, host: p.pid === this.host, playing: !!this.game?.playing(p), away: !p.online, wins: p.wins }));
    return { code: this.code, open: this.open, phase: this.game ? 'playing' : 'lobby', members, opts: this.opts, startsIn: this.startAt && !this.game ? Math.max(0, (this.startAt - this.now()) / 1000) : null };
  }
  /** Something about the room changed. News goes out a few times a second at most: one message costs people x people. */
  tell() { this.dirty = true; }
  private flush() { this.dirty = false; this.toldAt = this.now(); this.cast({ t: 'room', room: this.info() }); }
  cast(m: ToClient) { const s = JSON.stringify(m); for (const { p } of this.seats.values()) if (p.sendText) p.sendText(s); else p.send(m); }
  castBin(b: ArrayBuffer) { for (const { p } of this.seats.values()) p.sendBin(b); }
  won() { this.tell(); }
  changedPlayers() { this.tell(); }
  stirred(pid: number) { this.awake.add(pid); }
  /** After a game: who slept through it? Open gardens cannot wait for them for ever. */
  private rouse() {
    for (const p of this.field) { if (this.seated(p.pid) !== p) continue; p.idle = this.awake.has(p.pid) || !p.online ? 0 : (p.idle ?? 0) + 1; if (this.open && p.idle >= ASLEEP) { p.idle = 0; p.send({ t: 'error', code: 'bad', text: 'You dozed off, so your place went to somebody else. Hop back in any time.' }); this.remove(p); } } this.field = []; this.awake.clear();
  }
  setOpts(o: Partial<RoomOpts>) {
    if (typeof o.fill === 'number' && Number.isFinite(o.fill)) this.opts.fill = Math.max(0, Math.min(FIELD, Math.round(o.fill)));
    if (typeof o.mode === 'string' && (o.mode === 'harvest' || this.levels.some((l) => l.id === o.mode))) this.opts.mode = o.mode; this.tell();
  }

  /** Who plays next: never-played first, then whoever has waited longest, then whoever has played least, then whoever came first. */
  turns(): Person[] { const of = (s: Seat) => this.played.get(s.p.pid) ?? { last: 0, n: 0 }; return [...this.seats.values()].filter((s) => s.p.online).sort((a, b) => of(a).last - of(b).last || of(a).n - of(b).n || a.joined - b.joined).slice(0, FIELD).map((s) => s.p); }
  start(): boolean {
    if (this.game) return false; const field = this.turns(); if (field.length < enough(this.opts)) return false; this.startAt = 0; this.games++; for (const p of field) this.played.set(p.pid, { last: this.games, n: (this.played.get(p.pid)?.n ?? 0) + 1 });
    this.startedAt = this.now(); this.field = field; this.awake.clear(); try { this.game = this.launch(this, field, (Math.random() * 1e9) | 0); } catch (e) { this.crash(e); return false; }
    this.onEvent('game_start', { people: field.length, watching: this.size - field.length, fill: this.opts.fill, mode: this.opts.mode }); this.flush(); return true;
  }
  /** The match broke. Nobody loses their seat over it. */
  crash(e: unknown) { this.crashes++; const g = this.game; this.game = null; try { g?.stop(); } catch { /* it is broken already */ } this.onEvent('game_crash', { mode: this.opts.mode, error: String((e as Error)?.stack ?? e).slice(0, 600) }); this.arm(); this.flush(); this.cast({ t: 'error', code: 'bad', text: SNAG }); }
  tick() {
    const g = this.game; if (g) { try { g.tick(); } catch (e) { this.crash(e); return; } if (g.done && this.game === g) { this.game = null; this.rouse(); this.onEvent('game_end', { secs: Math.round((this.now() - this.startedAt) / 1000), people: this.size }); this.arm(); this.flush(); } }
    else if (this.startAt && this.now() >= this.startAt) { this.startAt = 0; if (!this.start()) this.arm(); }
    if (this.host || this.owner) this.settle(); if (this.dirty && this.now() - this.toldAt >= tellEvery(this.size)) this.flush();
  }
}
