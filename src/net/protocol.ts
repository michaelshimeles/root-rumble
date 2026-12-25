/**
 * Wire format. Lobby and results travel as JSON text; everything sent many times a second is binary.
 * Bump VERSION whenever either side would misread the other.
 */
import { Vector3 } from 'three';
import { clamp, wrapAngle } from '../core/rng';
import { TUNE, type Character, type Input, type Mode } from '../physics/character';
import type { Level } from '../kit/level';
import type { Look } from '../view/looks';

export const VERSION = 4;
export const FIELD = 24;          // rootlings per match
export const SEATS = 60;          // people per room; the rest watch and take turns
export const STATE_EVERY = 2;     // ticks between a client's own state messages
export const SNAP_EVERY = 3;      // ticks between server snapshots
export const SYNC_EVERY = 12;     // ticks between obstacle syncs
export const EMOTES = ['hello', 'laugh', 'cry', 'angry', 'love', 'gg'] as const;

// ---------- lobby (JSON)
export interface Member { pid: number; name: string; look: Look; host: boolean; playing: boolean; away: boolean; wins: number }
export interface RoomOpts { /** bots top the field up to this many. 0 = people only: no bots at all, not even in place of somebody who drops out */ fill: number; /** 'harvest' or a level id */ mode: string }
export interface RoomInfo { code: string; open: boolean; phase: 'lobby' | 'playing'; members: Member[]; opts: RoomOpts; /** seconds until a public room starts by itself */ startsIn: number | null }
export interface NetEntrant { id: number; pid: number /* 0 = bot */; name: string; look: Look }
export interface RoundInfo {
  /** the same for every round of one game, different for every game */
  game: string;
  round: number; of: number; level: string; seed: number; quota: number; field: NetEntrant[];
  /** server clock (ms) of tick 0, and the tick at which play starts */
  t0: number; start: number; colliders: number;
}
export type ToServer =
  | { t: 'hello'; v: number; name: string; look: Look; token?: string }
  /** bots: false asks for a garden with people only */
  | { t: 'quick'; bots?: boolean } | { t: 'create'; bots?: boolean } | { t: 'join'; code: string } | { t: 'leave' }
  | { t: 'opts'; opts: Partial<RoomOpts> } | { t: 'start' } | { t: 'kick'; pid: number }
  | { t: 'look'; name: string; look: Look } | { t: 'emote'; n: number }
  /** my dive hit character id; n points from me to them */
  | { t: 'hit'; id: number; nx: number; nz: number }
  /** this page has only just built the round: where is my rootling? */
  | { t: 'where' };
export type ToClient =
  | { t: 'welcome'; pid: number; token: string } | { t: 'error'; code: 'version' | 'full' | 'nosuchroom' | 'kicked' | 'busy' | 'bad'; text: string }
  | { t: 'room'; room: RoomInfo | null }
  | { t: 'round'; info: RoundInfo }
  | { t: 'over'; round: number; tick: number; safe: number[]; out: number[] /* first out first */ }
  | { t: 'victory'; game: string; id: number; /** who played the winner, 0 = bot */ pid: number; name: string; look: Look; /** your final place, 0 if you only watched */ place: number }
  | { t: 'bonk'; nx: number; nz: number; p: number; up: number; by: number }
  /** adopt this position: the server overruled us, or gives control back after an absence */
  | { t: 'fix'; x: number; y: number; z: number; yaw: number; cp: number }
  | { t: 'emote'; id: number; n: number };

// ---------- realtime (binary)
export const enum Bin { Ping = 1, State = 2, Pong = 3, Snap = 4, Sync = 5 }
const MODES: Mode[] = ['run', 'dive', 'slide', 'stun', 'plant'];
export const CHAR_BYTES = 27;
export interface CharState {
  id: number; mode: Mode; grounded: boolean; fluttering: boolean; active: boolean; finished: boolean; eliminated: boolean; lost: boolean;
  /** index of the moving collider the position is relative to, or -1 for world space */
  on: number; x: number; y: number; z: number;
  /** velocity relative to whatever carries it */
  vx: number; vy: number; vz: number;
  yaw: number; modeT: number; plant: number; cp: number; place: number; score: number;
  /** ticks between the owner sampling this and the server sending it on */
  age: number;
  /** what the stick and the jump button are doing, see packWish; only known while running or jumping */
  wish: number;
}
/** A snapshot leaves checkpoint and score out while they stay the same. */
export type SnapState = Omit<CharState, 'cp' | 'score'> & { cp?: number; score?: number };

/**
 * Intent in 16 bits: direction (8), how far the stick is pushed (6), jump held, cannot tell.
 * On the wire it takes the place of modeT, which means nothing in run mode. The server copies modeT from a player's report
 * to its character and back out, so the wish reaches the other players without the server knowing about it.
 */
export const JUMP_HELD = 0x4000, NO_WISH = 0x8000;
const TURN = Math.PI * 2;
const packStick = (yaw: number, push: number) => (Math.round((yaw / TURN) * 256) & 255) | (Math.round(clamp(push, 0, 1) * 63) << 8);
export const packWish = (i: Input) => { const m = Math.hypot(i.mx, i.mz); return (m > 0.08 ? packStick(Math.atan2(-i.mx, -i.mz), m) : 0) | (i.jump ? JUMP_HELD : 0); };
export const wishYaw = (w: number) => ((w & 255) / 256) * TURN;
export const wishPush = (w: number) => ((w >> 8) & 63) / 63;
const clip = (v: number, m: number) => (v > m ? m : v < -m ? -m : Number.isFinite(v) ? v : 0);
const _p = new Vector3(), _v = new Vector3(), _w = new Vector3();

/** Colliders in build order, the same on both sides. */
export class GroundIndex {
  private at = new Map<unknown, number>();
  constructor(public level: Level) { level.world.colliders.forEach((c, i) => this.at.set(c, i)); }
  of(c: unknown) { return this.at.get(c) ?? -1; }
  get(i: number) { return this.level.world.colliders[i]; }
}

/** Pass the input when capturing the character played here. */
export function capture(c: Character, G: GroundIndex, out = {} as CharState, input?: Input): CharState {
  const g = c.grounded && c.ground?.dynamic ? c.ground : null, on = g ? G.of(g) : -1;
  _p.copy(c.pos); _v.copy(c.vel);
  if (g && on >= 0) { _v.sub(g.pointVelocity(c.pos, _w)); _p.sub(g.pos).applyQuaternion(g.inv); }
  out.id = c.id; out.mode = c.mode; out.grounded = c.grounded; out.fluttering = c.fluttering; out.active = c.active; out.finished = c.finished; out.eliminated = c.eliminated; out.lost = c.lost;
  out.on = on; out.x = _p.x; out.y = _p.y; out.z = _p.z; out.vx = _v.x; out.vy = _v.y; out.vz = _v.z;
  out.yaw = c.yaw; out.modeT = c.modeT; out.plant = c.plantLeft; out.cp = c.checkpoint; out.place = c.place; out.score = c.score; out.age = 0;
  out.wish = c.mode !== 'run' ? NO_WISH : input ? packWish(input) : c.remote ? clamp(Math.round(c.modeT), 0, 65535) : NO_WISH | (c['wasJump'] ? JUMP_HELD : 0); return out; // bots change their mind too often to say more
}
const cm = (v: number) => Math.round(clip(v, 327) * 100), byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
/** Fixed-size record, for a player's own reports. */
export function writeChar(d: DataView, o: number, s: CharState): number {
  d.setUint8(o, s.id); d.setUint8(o + 1, MODES.indexOf(s.mode) | (s.grounded ? 8 : 0) | (s.fluttering ? 16 : 0) | (s.active ? 32 : 0) | (s.finished ? 64 : 0) | (s.eliminated ? 128 : 0));
  d.setUint16(o + 2, s.on + 1); d.setInt16(o + 4, cm(s.x)); d.setInt16(o + 6, cm(s.y)); d.setInt16(o + 8, cm(s.z));
  d.setInt16(o + 10, Math.round(clip(s.vx, 60) * 500)); d.setInt16(o + 12, Math.round(clip(s.vy, 60) * 500)); d.setInt16(o + 14, Math.round(clip(s.vz, 60) * 500));
  d.setInt16(o + 16, Math.round(clip(s.yaw, 6.5) * 5000)); d.setUint8(o + 19, byte(s.plant * 100)); d.setUint16(o + 25, s.mode === 'run' ? s.wish : byte(s.modeT * 50));
  d.setInt8(o + 20, s.cp); d.setUint8(o + 21, s.place); d.setUint8(o + 22, s.lost ? 1 : 0); d.setUint8(o + 18, byte(s.age)); d.setUint16(o + 23, Math.min(65535, Math.max(0, Math.round(s.score * 10)))); return o + CHAR_BYTES;
}
export function readChar(d: DataView, o: number): CharState {
  const f = d.getUint8(o + 1), mode = MODES[f & 7] ?? 'run', m = d.getUint16(o + 25);
  return { id: d.getUint8(o), mode, grounded: !!(f & 8), fluttering: !!(f & 16), active: !!(f & 32), finished: !!(f & 64), eliminated: !!(f & 128), lost: !!(d.getUint8(o + 22) & 1),
    on: d.getUint16(o + 2) - 1, x: d.getInt16(o + 4) / 100, y: d.getInt16(o + 6) / 100, z: d.getInt16(o + 8) / 100, vx: d.getInt16(o + 10) / 500, vy: d.getInt16(o + 12) / 500, vz: d.getInt16(o + 14) / 500,
    yaw: d.getInt16(o + 16) / 5000, modeT: mode === 'run' ? m : m / 50, wish: mode === 'run' ? m : NO_WISH, plant: d.getUint8(o + 19) / 100, cp: d.getInt8(o + 20), place: d.getUint8(o + 21), score: d.getUint16(o + 23) / 10, age: d.getUint8(o + 18) };
}

// Snapshot record: 2 bytes for somebody who is out of play, 16 for somebody running, a few more for a moving floor, checkpoint or score.
const PACKED = 22, bits = (v: number, step: number, n: number) => { const m = 2 ** (n - 1) - 1; return clamp(Math.round((Number.isFinite(v) ? v : 0) / step), -m, m) & (2 ** n - 1); }, unbits = (u: number, step: number, n: number) => ((u << (32 - n)) >> (32 - n)) * step;
/** What went out last, kept next to the state so an unchanged rootling need not be sent every time. */
interface Sent { bytes: Uint8Array; len: number; skipped: number; /** snapshots since checkpoint and score went along */ quiet: number; cp: number; score: number }
const sent = new WeakMap<CharState, Sent>();
function packChar(d: DataView, o: number, s: CharState): number {
  let m = sent.get(s); const from = o, news = !m || m.cp !== s.cp || m.score !== Math.round(s.score * 10) || m.quiet >= 19; if (!m) sent.set(s, (m = { bytes: new Uint8Array(PACKED), len: 0, skipped: 99, quiet: 0, cp: 0, score: 0 })); m.quiet = news ? 0 : m.quiet + 1;
  d.setUint8(o, s.id | (MODES.indexOf(s.mode) << 5)); d.setUint8(o + 1, (s.grounded ? 1 : 0) | (s.fluttering ? 2 : 0) | (s.active ? 4 : 0) | (s.finished ? 8 : 0) | (s.eliminated ? 16 : 0) | (s.lost ? 32 : 0) | (news ? 64 : 0) | (s.on >= 0 ? 128 : 0)); o += 2; let age = -1;
  if (s.finished || s.eliminated) d.setUint8(o++, s.place);
  if (news) { d.setInt8(o, s.cp); d.setUint16(o + 1, Math.min(65535, Math.max(0, Math.round(s.score * 10)))); o += 3; }
  if (s.active) {
    if (s.on >= 0) { d.setUint16(o, s.on); o += 2; } d.setInt16(o, cm(s.x)); d.setInt16(o + 2, cm(s.y)); d.setInt16(o + 4, cm(s.z));
    d.setUint32(o + 6, ((bits(s.vx, 0.04, 11) << 21) | (bits(s.vz, 0.04, 11) << 10) | bits(s.vy, 0.0625, 10)) >>> 0); d.setUint8(o + 10, Math.round((s.yaw / TURN) * 256) & 255); age = o + 11; d.setUint8(age, byte(s.age)); o += 12;
    if (s.mode === 'run') { d.setUint16(o, s.wish); o += 2; } else d.setUint8(o++, s.mode === 'plant' ? byte(s.plant * 100) : byte(s.modeT * 50));
  }
  // the age of somebody standing still changes nothing
  const now = new Uint8Array(d.buffer, from, o - from); let same = !news && m.len === o - from; for (let i = 0; same && i < now.length; i++) same = now[i] === m.bytes[i] || from + i === age;
  if (same && m.skipped < (s.active ? 4 : 9)) { m.skipped++; return from; }
  m.bytes.set(now); m.len = now.length; m.skipped = 0; m.cp = s.cp; m.score = Math.round(s.score * 10); return o;
}
function unpackChar(d: DataView, o: number): [SnapState, number] {
  const a = d.getUint8(o), f = d.getUint8(o + 1), mode = MODES[a >> 5] ?? 'run'; o += 2;
  const s: SnapState = { id: a & 31, mode, grounded: !!(f & 1), fluttering: !!(f & 2), active: !!(f & 4), finished: !!(f & 8), eliminated: !!(f & 16), lost: !!(f & 32), on: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, wish: NO_WISH, plant: TUNE.plantMax, place: 0, age: 0 };
  if (f & 24) s.place = d.getUint8(o++); if (f & 64) { s.cp = d.getInt8(o); s.score = d.getUint16(o + 1) / 10; o += 3; }
  if (s.active) {
    if (f & 128) { s.on = d.getUint16(o); o += 2; } s.x = d.getInt16(o) / 100; s.y = d.getInt16(o + 2) / 100; s.z = d.getInt16(o + 4) / 100; const v = d.getUint32(o + 6);
    s.vx = unbits(v >>> 21, 0.04, 11); s.vz = unbits((v >>> 10) & 2047, 0.04, 11); s.vy = unbits(v & 1023, 0.0625, 10); s.yaw = wrapAngle((d.getUint8(o + 10) / 256) * TURN); s.age = d.getUint8(o + 11); o += 12;
    if (mode === 'run') { s.wish = d.getUint16(o); o += 2; } else { const m = d.getUint8(o++); if (mode === 'plant') s.plant = m / 100; else s.modeT = m / 50; }
  }
  return [s, o];
}
const view = (n: number) => new DataView(new ArrayBuffer(n));
export const encPing = (t: number) => { const d = view(9); d.setUint8(0, Bin.Ping); d.setFloat64(1, t); return d.buffer as ArrayBuffer; };
export const encPong = (t: number, now: number) => { const d = view(17); d.setUint8(0, Bin.Pong); d.setFloat64(1, t); d.setFloat64(9, now); return d.buffer as ArrayBuffer; };
/** header: type u8, round u8, tick u32 */
export function encState(round: number, tick: number, s: CharState) { const d = view(6 + CHAR_BYTES); d.setUint8(0, Bin.State); d.setUint8(1, round); d.setUint32(2, tick); writeChar(d, 6, s); return d.buffer as ArrayBuffer; }
/** Header as above, then as many records as fit. Whoever is missing is just as the last record said. */
export function encSnap(round: number, tick: number, cs: CharState[]) { const d = view(6 + cs.length * PACKED); d.setUint8(0, Bin.Snap); d.setUint8(1, round); d.setUint32(2, tick); let o = 6; for (const s of cs) o = packChar(d, o, s); return d.buffer.slice(0, o) as ArrayBuffer; }
export function readSnap(d: DataView): SnapState[] { const out: SnapState[] = []; let o = 6; while (o + 2 <= d.byteLength) { const [s, n] = unpackChar(d, o); out.push(s); o = n; } return out; }
export function encSync(round: number, tick: number, L: Level) { const vals = L.synced.flatMap((s) => s.get()), d = view(6 + vals.length * 4); d.setUint8(0, Bin.Sync); d.setUint8(1, round); d.setUint32(2, tick); vals.forEach((v, i) => d.setFloat32(6 + i * 4, Number.isFinite(v) ? v : 0)); return d.buffer as ArrayBuffer; }
export function applySync(d: DataView, L: Level) { let o = 6; for (const s of L.synced) { const n = s.get().length; if (o + n * 4 > d.byteLength) return; const a: number[] = []; for (let i = 0; i < n; i++, o += 4) a.push(d.getFloat32(o)); s.set(a); } }

/** People it takes to start: without bots, one person has nobody to play against. */
export const enough = (o: RoomOpts) => (o.fill ? 1 : 2);
/** Letters that cannot be confused when read aloud on a stream. */
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
/** Visible characters only, one line, 16 long. */
export function cleanName(s: unknown): string { const n = (typeof s === 'string' ? s.slice(0, 200) : '').normalize('NFKC').replace(/[\p{C}\p{Z}\s\u115f\u1160\u3164\uffa0\u2800]+/gu, ' ').replace(/\p{M}{3,}/gu, '').trim(); return [...n].slice(0, 16).join('').trim() || 'Rootling'; }
