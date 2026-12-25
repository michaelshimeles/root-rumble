/** People, gardens and what they may ask for. Works on any connection and any clock, so tests need neither sockets nor waiting. */
import { randomBytes, randomInt } from 'node:crypto';
import type { LevelDef } from '../src/levels/types';
import { Bin, CHAR_BYTES, cleanCode, cleanName, CODE_CHARS, EMOTES, encPong, enough, FIELD, STATE_EVERY, VERSION, type ToClient, type ToServer } from '../src/net/protocol';
import { defaultLook, FACES, HATS, TOPS, VEGGIES, type Look } from '../src/view/looks';
import { unpackState, type Person } from './game';
import { Room, type Launch } from './room';

/** What one address may have. '' (nobody can tell who that is) has no limits of its own. */
export const PER_ADDRESS = { seats: 12, gardens: 3 };

/** One connection, whatever it is made of. */
export interface Conn { /** '' when the address says nothing about who this is */ ip: string; text(s: string): void; bin(b: ArrayBuffer): void; close(code: number, why: string): void }
export interface HubOpts {
  levels: LevelDef[]; now: () => number; pace?: number; launch?: Launch; maxRooms?: number; maxPeople?: number; perAddress?: typeof PER_ADDRESS;
  /** true while new matches would hurt the running ones */ strained?: () => boolean; /** this many matches may always run: a machine busy with other things is no reason to turn a lone host away */ always?: number;
  log?: (ev: string, data?: Record<string, unknown>) => void;
}
/** a dropped connection keeps its seat this long */
export const KEEP_MS = 60000;
const BUSY = 'Every garden is full right now. Try again in a minute.';
/** all gone home: a new garden may take the place of one like that when there is no room left */
const DESERTED_MS = 5000;
/** Refills with time; take() says whether there is one left. */
class Bucket { private n: number; get used() { return this.at; } /** is there one, without taking it */ has(now: number) { return this.n + ((now - this.at) / 1000) * this.rate >= 1; } private at: number; over = 0; constructor(private rate: number, private max: number, now: number) { this.n = max; this.at = now; } take(now: number) { this.n = Math.min(this.max, this.n + ((now - this.at) / 1000) * this.rate); this.at = now; if (this.n < 1) { this.over++; return false; } this.n--; return true; } }

const okLook = (l: unknown): Look => { const d = defaultLook(), q = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>, one = <T,>(all: readonly T[], v: unknown, or: T): T => (all.includes(v as T) ? (v as T) : or); return { veggie: one(VEGGIES, q.veggie, d.veggie), hue: typeof q.hue === 'number' && Number.isFinite(q.hue) ? Math.min(1, Math.max(0, q.hue)) : 0, hat: one(HATS, q.hat, d.hat), face: one(FACES, q.face, d.face), top: one(TOPS, q.top, d.top) }; };

export class Hub {
  rooms = new Map<string, Room>(); /** by token */ people = new Map<string, Person>(); private live = new Map<Person, Session>(); private nextPid = 1; private born: number; private opened = 0;
  /** limits that hanging up does not reset, by address */ private guesses = new Map<string, Bucket>(); private diggers = new Map<string, Bucket>(); /** people whose new look waits its turn */ private looks = new Set<Session>(); private per: typeof PER_ADDRESS;
  now: () => number; private log: (ev: string, data?: Record<string, unknown>) => void; readonly maxRooms: number; readonly maxPeople: number; private pace: number;
  constructor(private o: HubOpts) { this.now = o.now; this.born = o.now(); this.log = o.log ?? (() => {}); this.maxRooms = o.maxRooms ?? 200; this.maxPeople = o.maxPeople ?? 1000; this.pace = o.pace ?? 1; this.per = o.perAddress ?? PER_ADDRESS; }

  connect(c: Conn): Session { return new Session(this, c); }
  get online() { return this.live.size; }
  get playing() { let n = 0; for (const r of this.rooms.values()) if (r.game) n++; return n; }

  /** First words of a connection. Null = turned away. */
  hello(s: Session, m: Extract<ToServer, { t: 'hello' }>): Person | null {
    if (m.v !== VERSION) { s.fail('version', 'The game was updated. Refresh the page.'); s.conn.close(1000, 'version'); return null; }
    // anything that can go wrong with what they sent goes wrong here, before we have written anybody down
    const name = cleanName(m.name), look = okLook(m.look); if (s.gone) return null;
    const now = this.now(), old = typeof m.token === 'string' ? this.people.get(m.token) : undefined;
    if (!old && this.online >= this.maxPeople) { s.fail('busy', BUSY); s.conn.close(1013, 'busy'); return null; }
    const p: Person = old ?? { pid: this.nextPid++, token: randomBytes(18).toString('base64url'), name: '', look: defaultLook(), wins: 0, room: null, ip: '', send: () => {}, sendBin: () => {}, online: true, leftAt: 0, since: now };
    // the newest tab wins; the old one hears why
    const prev = this.live.get(p); this.live.set(p, s); s.person = p; if (prev && prev !== s) { prev.person = null; prev.conn.close(4001, 'opened elsewhere'); }
    p.name = name; p.look = look; p.online = true; p.ip = s.conn.ip; p.send = (x) => s.conn.text(JSON.stringify(x)); p.sendText = (x) => s.conn.text(x); p.sendBin = (b) => s.conn.bin(b); this.people.set(p.token, p);
    p.send({ t: 'welcome', pid: p.pid, token: p.token }); if (p.room) p.room.changed(p); else { p.send({ t: 'room', room: null }); if (m.token && !old && now - this.born < 120000) s.fail('bad', 'The garden server restarted, so your garden is gone. Start or join a new one.'); }
    return p;
  }
  /** The connection behind s is gone. */
  bye(s: Session) { const p = s.person; s.person = null; this.looks.delete(s); if (!p || this.live.get(p) !== s) return; this.live.delete(p); p.online = false; p.leftAt = this.now(); p.send = p.sendBin = () => {}; p.sendText = undefined; if (p.room) p.room.changed(p); }

  private newCode() { for (;;) { const c = Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join(''); if (!this.rooms.has(c)) return c; } }
  /** Null when another garden would be one too many. */
  private open(open: boolean, ip: string, bots: boolean): Room | null {
    if (this.rooms.size >= this.maxRooms) { const e = [...this.rooms.values()].filter((r) => r.deserted > DESERTED_MS).sort((a, b) => b.deserted - a.deserted)[0]; if (e) { for (const p of e.people) e.remove(p); this.rooms.delete(e.code); this.log('garden_reclaimed'); } }
    if (this.rooms.size >= this.maxRooms || (this.playing >= (this.o.always ?? 2) && this.o.strained?.())) { this.log('garden_refused', { rooms: this.rooms.size, strained: this.rooms.size < this.maxRooms }); return null; }
    const r = new Room(this.newCode(), open, this.o.levels, this.now, this.pace, this.o.launch), n = ++this.opened; r.by = ip; if (!bots) r.opts.fill = 0; r.onEvent = (ev, d) => this.log(ev, { garden: n, ...d }); this.rooms.set(r.code, r); this.log('garden_open', { garden: n, open, bots }); return r;
  }
  quick(p: Person, bots = true): boolean {
    // gardens about to start come first, the fullest of them; joining a running match means watching, so that is the last resort
    const all = [...this.rooms.values()].filter((r) => r.open && r.opts.fill > 0 === bots && r.fits && !r.bars(p) && !this.crowded(r, p)), waiting = all.filter((r) => !r.game && r.size < FIELD).sort((a, b) => b.size - a.size)[0];
    // without bots an empty garden is no game at all, so people who are playing already beat being the first in a new one
    const next = bots || waiting ? undefined : all.filter((r) => r.size < FIELD).sort((a, b) => b.size - a.size)[0];
    return !!(waiting ?? next ?? (this.greedy(p.ip) ? null : this.open(true, p.ip, bots)) ?? all.sort((a, b) => a.size - b.size)[0])?.add(p);
  }
  create(p: Person, bots = true): boolean { return !!this.open(false, p.ip, bots)?.add(p); }
  /** Has this address opened as many gardens as anybody gets? */
  greedy(ip: string) { if (!ip) return false; let n = 0; for (const r of this.rooms.values()) if (r.by === ip) n++; return n >= this.per.gardens; }
  /** Does this address hold as many seats in there as anybody gets? */
  crowded(r: Room, p: Person) { return !!p.ip && r.from(p.ip) >= this.per.seats; }
  private bucket(all: Map<string, Bucket>, ip: string, one: [number, number], everybody: [number, number]) { let b = all.get(ip); if (!b) all.set(ip, (b = new Bucket(...(ip ? one : everybody), this.now()))); return b; }
  /** wrong codes */
  guess(ip: string) { return this.bucket(this.guesses, ip, [0.4, 12], [5, 80]); }
  /** new gardens. When nobody can tell addresses apart, everybody digs from one heap */
  digger(ip: string) { return this.bucket(this.diggers, ip, [0.1, Math.max(5, this.per.gardens + 2)], [3, 40]); }
  lookLater(s: Session) { this.looks.add(s); }
  find(code: unknown) { return this.rooms.get(cleanCode(typeof code === 'string' ? code : '')); }

  /** One bad garden must not stop the others. */
  tick() { if (this.looks.size) for (const s of this.looks) if (s.dressed()) this.looks.delete(s); for (const r of this.rooms.values()) try { r.tick(); } catch (e) { this.log('garden_crash', { error: String((e as Error)?.stack ?? e).slice(0, 600) }); try { r.crash(e); } catch { this.rooms.delete(r.code); } } }
  /** Every few seconds: forget who is not coming back, and empty gardens. */
  sweep() {
    const t = this.now(); for (const [p, s] of [...this.live]) if (s.gone) { s.person = p; this.bye(s); }
    for (const m of [this.guesses, this.diggers]) for (const [ip, b] of m) if (t - b.used > 600000) m.delete(ip); for (const p of this.people.values()) if (!p.online && t - p.leftAt > (p.room ? KEEP_MS : KEEP_MS / 4)) { p.room?.remove(p); this.people.delete(p.token); }
    for (const r of this.rooms.values()) if (!r.size && t - r.emptySince > 5000) this.rooms.delete(r.code);
  }
  /** Tell everybody before the lights go out. Clients keep trying to reconnect by themselves. */
  shutdown() { for (const [p, s] of [...this.live]) { if (p.room) p.send({ t: 'room', room: null }); s.fail('busy', 'The garden server is restarting. Hang on a moment.'); s.conn.close(1012, 'restarting'); } for (const r of this.rooms.values()) r.game?.stop(); }
}

/** What one connection may send, and how often. */
export class Session {
  person: Person | null = null; /** hung up */ gone = false; /** since the connection opened */ since: number; private dress: { name: string; look: Look } | null = null; private dressedAt = -1e9;
  // reports arrive in heaps after a stall, so there is room for ten seconds of them; asking for things is rarer
  private reports: Bucket; private asks: Bucket; private codes: Bucket; private gardens: Bucket; private emotes: Bucket;
  constructor(private hub: Hub, public conn: Conn) { const t = (this.since = hub.now()), r = 60 / STATE_EVERY + 8; this.reports = new Bucket(r * 1.4, r * 10, t); this.asks = new Bucket(8, 40, t); this.codes = new Bucket(0.4, 8, t); this.gardens = new Bucket(0.2, 4, t); this.emotes = new Bucket(1, 2, t); }
  say(m: ToClient) { this.conn.text(JSON.stringify(m)); }
  fail(code: Extract<ToClient, { t: 'error' }>['code'], text: string) { this.say({ t: 'error', code, text }); }
  closed() { this.gone = true; this.hub.bye(this); }
  /** Put on the look that is waiting, unless the last change was a moment ago: everybody in the garden gets to hear about each one. */
  dressed(): boolean { const p = this.person, d = this.dress, t = this.hub.now(); if (!p || !d) return true; if (t - this.dressedAt < 2000) return false; this.dressedAt = t; this.dress = null; p.name = d.name; p.look = d.look; p.room?.tell(); return true; }

  binary(b: Uint8Array) {
    const t = this.hub.now(); if (!this.reports.take(t)) { if (this.reports.over > 3000) this.conn.close(1008, 'flood'); return; } if (!b.byteLength) return;
    if (b[0] === Bin.Ping && b.byteLength === 9) { this.conn.bin(encPong(new DataView(b.buffer, b.byteOffset).getFloat64(1), t)); return; }
    const p = this.person, g = p?.room?.game; if (!p || !g || b[0] !== Bin.State || b.byteLength !== 6 + CHAR_BYTES) return;
    const raw = g as unknown as { onRaw?(pid: number, b: Uint8Array): void }; if (raw.onRaw) { raw.onRaw(p.pid, b); return; } const u = unpackState(new DataView(b.buffer, b.byteOffset, b.byteLength)); g.onState(p, u.round, u.tick, u.s);
  }
  text(s: string) {
    const hub = this.hub, t = hub.now(); if (!this.asks.take(t)) { if (this.asks.over > 400) this.conn.close(1008, 'flood'); return; }
    let m: ToServer; try { m = JSON.parse(s); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') { if (!this.person) hub.hello(this, m); return; }
    const p = this.person; if (!p) return; const room = p.room, host = !!room && room.host === p.pid;
    switch (m.t) {
      case 'quick': if (room) return; if (!this.gardens.take(t) || !hub.digger(p.ip).take(t)) return this.fail('busy', 'Slow down a little, then try again.'); if (!hub.quick(p, m.bots !== false)) this.fail('busy', BUSY); break;
      case 'create': if (room) return; if (!this.gardens.take(t) || !hub.digger(p.ip).take(t)) return this.fail('busy', 'Slow down a little, then try again.'); if (hub.greedy(p.ip)) return this.fail('busy', 'You already have a few gardens growing. Go back to one of those, or wait for it to close.'); if (!hub.create(p, m.bots !== false)) this.fail('busy', BUSY); break;
      case 'join': {
        if (room) return; const wrong = hub.guess(p.ip); if (!this.codes.take(t) || !wrong.has(t)) return this.fail('nosuchroom', 'Too many tries. Wait a few seconds.'); const r = hub.find(m.code); if (!r) wrong.take(t);
        if (!r) this.fail('nosuchroom', 'No garden has that code.'); else if (r.bars(p)) this.fail('kicked', 'The host has closed the gate on you.'); else if (hub.crowded(r, p)) this.fail('full', 'Too many people from your address are in that garden already.'); else if (!r.add(p)) this.fail('full', 'That garden is full.'); break;
      }
      case 'leave': room?.remove(p); break;
      case 'look': this.dress = { name: cleanName(m.name), look: okLook(m.look) }; if (!this.dressed()) hub.lookLater(this); break;
      case 'opts': if (host && !room.game && m.opts && typeof m.opts === 'object') room.setOpts(m.opts); break;
      case 'start': if (host && !room.start() && !room.game && room.here < enough(room.opts)) this.fail('bad', 'Bots are off, so you need one more person.'); break;
      case 'kick': if (room && Number.isInteger(m.pid)) room.kick(p, m.pid); break;
      case 'emote': if (Number.isInteger(m.n) && m.n >= 0 && m.n < EMOTES.length && this.emotes.take(t)) room?.game?.emote(p, m.n); break;
      case 'where': room?.game?.where(p); break;
      case 'hit': if (Number.isInteger(m.id) && Number.isFinite(m.nx) && Number.isFinite(m.nz)) room?.game?.onHit(p, m.id, m.nx, m.nz); break;
    }
  }
}
