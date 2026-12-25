/**
 * One worker thread per running match. Building a level blocks its thread for up to 0.2 s, so matches must not share one: the
 * operating system shares the cores out fairly instead. It also means a match that crashes or hangs takes only itself down.
 */
import { Worker } from 'node:worker_threads';
import { CHAR_BYTES, encState, type CharState, type RoomInfo, type RoundInfo, type ToClient } from '../src/net/protocol';
import type { Look } from '../src/view/looks';
import type { Match, Person, Stage } from './game';
import type { Stats } from './stats';

export interface Seen { pid: number; name: string; look: Look; online: boolean; leftAt: number; idle: number }
export type ToWorker =
  | { k: 'start'; seed: number; pace: number; opts: RoomInfo['opts']; field: number[]; people: Seen[] }
  /** joined, came back, dropped out or changed */
  | { k: 'seen'; p: Seen; hello: boolean } | { k: 'gone'; pid: number }
  /** a heap of state messages, each with the person's pid in front */
  | { k: 'states'; b: Uint8Array } | { k: 'hit'; pid: number; to: number; nx: number; nz: number } | { k: 'emote'; pid: number; n: number } | { k: 'where'; pid: number }
  | { k: 'stop' };
export type FromWorker =
  | { k: 'ready' } | { k: 'to'; pid: number; m: ToClient } | { k: 'cast'; m: ToClient } | { k: 'bin'; b: ArrayBuffer; due: number }
  | { k: 'info'; info: RoundInfo; playing: number[] } | { k: 'won'; pid: number } | { k: 'stirred'; pid: number } | { k: 'done'; refused: Record<string, number> } | { k: 'crash'; error: string };
const STATE = 6 + CHAR_BYTES, REC = 4 + STATE;
/** no sign of life for this long means the match hangs */
const HANG_MS = 6000;
const seen = (p: Person): Seen => ({ pid: p.pid, name: p.name, look: p.look, online: p.online, leftAt: p.leftAt, idle: p.idle ?? 0 });

export class Pool {
  private idle: Worker[] = []; private all = new Set<Worker>(); private closed = false;
  /** spare: warm threads kept ready, so a match starts at once */
  constructor(private file: string | URL, private clock: bigint, private spare: number, private stats: Stats, private log: (ev: string, d?: Record<string, unknown>) => void) { this.fill(); }
  get size() { return this.all.size; }
  private spawn(): Worker {
    const w = new Worker(this.file, { workerData: { rootRumble: true, clock: this.clock }, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 16 } }); this.all.add(w);
    w.on('exit', () => { this.all.delete(w); this.idle = this.idle.filter((x) => x !== w); }); w.on('error', () => { /* the match using it listens too; a spare is simply replaced */ }); w.unref(); return w;
  }
  private fill() { while (!this.closed && this.idle.length < this.spare) this.idle.push(this.spawn()); }
  take(): Worker { const w = this.idle.shift() ?? this.spawn(); setTimeout(() => this.fill(), 300).unref(); return w; }
  /** Finished cleanly: keep it for the next match unless there are enough. */
  give(w: Worker) { if (this.closed || this.idle.length >= this.spare + 1) this.drop(w); else this.idle.push(w); }
  drop(w: Worker) { this.all.delete(w); void w.terminate(); }
  close() { this.closed = true; for (const w of [...this.all]) this.drop(w); }
  launch = (stage: Stage, humans: Person[], seed: number): Match => new RemoteGame(this, stage, humans, seed, this.stats, this.log);
}

/** The room's end of a match that runs in a worker. */
class RemoteGame implements Match {
  done = false; round = null; info: RoundInfo | null = null; private in = new Set<number>(); private w: Worker; private over = false; private broken: string | null = null;
  private heard = performance.now(); private checked = performance.now(); private buf = new Uint8Array(REC * 128); private len = 0; private posting = false;
  constructor(private pool: Pool, private stage: Stage, humans: Person[], seed: number, private stats: Stats, private log: (ev: string, d?: Record<string, unknown>) => void) {
    this.w = pool.take(); for (const p of humans) this.in.add(p.pid); this.w.on('message', this.on).on('error', this.fail).on('exit', this.exit);
    this.post({ k: 'start', seed, pace: stage.pace, opts: stage.opts, field: humans.map((p) => p.pid), people: stage.people.map(seen) });
  }
  private post(m: ToWorker) { if (!this.over) this.w.postMessage(m); }
  private on = (m: FromWorker) => {
    this.heard = performance.now(); if (this.over) return;
    switch (m.k) {
      case 'bin': this.stage.castBin(m.b); if (m.due) this.stats.late(m.due); break;
      case 'to': this.stage.seated(m.pid)?.send(m.m); break;
      case 'cast': this.stage.cast(m.m); break;
      case 'info': this.info = m.info; this.in = new Set(m.playing); this.stage.changedPlayers?.(); break;
      case 'won': { const p = this.stage.seated(m.pid); if (p) p.wins++; this.stage.won(m.pid); break; }
      case 'stirred': this.stage.stirred?.(m.pid); break;
      case 'done': if (Object.keys(m.refused).length) this.log('corrected', m.refused); this.done = true; this.release(true); break;
      case 'crash': this.broken = m.error; break;
    }
  };
  private fail = (e: unknown) => { this.broken ??= String((e as Error)?.stack ?? e); };
  private exit = () => { this.broken ??= 'worker exited'; };
  private release(clean: boolean) { if (this.over) return; this.over = true; this.w.off('message', this.on).off('error', this.fail).off('exit', this.exit); if (clean) this.pool.give(this.w); else this.pool.drop(this.w); }

  playing(p: Person) { return this.in.has(p.pid); }
  welcome(p: Person) { this.post({ k: 'seen', p: seen(p), hello: true }); }
  away(p: Person) { this.post({ k: 'seen', p: seen(p), hello: false }); }
  gone(p: Person) { this.in.delete(p.pid); this.post({ k: 'gone', pid: p.pid }); }
  onHit(p: Person, to: number, nx: number, nz: number) { this.post({ k: 'hit', pid: p.pid, to, nx, nz }); }
  emote(p: Person, n: number) { this.post({ k: 'emote', pid: p.pid, n }); }
  where(p: Person) { this.post({ k: 'where', pid: p.pid }); }
  onState(p: Person, round: number, tick: number, s: CharState) { this.onRaw(p.pid, new Uint8Array(encState(round, tick, s))); }
  /** Reports are gathered for a moment and handed over together: a message per report would cost more than playing it. */
  onRaw(pid: number, b: Uint8Array) {
    if (this.over || !this.in.has(pid)) return; if (this.len + REC > this.buf.length) this.ship();
    new DataView(this.buf.buffer).setUint32(this.len, pid); this.buf.set(b, this.len + 4); this.len += REC; if (!this.posting) { this.posting = true; setImmediate(this.ship); }
  }
  private ship = () => { this.posting = false; if (!this.len) return; const b = this.buf.slice(0, this.len); this.len = 0; if (!this.over) this.w.postMessage({ k: 'states', b } satisfies ToWorker, [b.buffer]); };
  tick() {
    const t = performance.now(); if (t - this.checked > 1000) this.heard = t; this.checked = t; // we slept ourselves, so its silence proves nothing
    if (!this.over && t - this.heard > HANG_MS) this.broken ??= 'no sign of life'; if (this.broken && !this.over) { this.release(false); throw new Error(this.broken); }
  }
  /** Everybody left. Whatever the worker is doing, it is not worth waiting for. */
  stop() { this.done = true; this.release(false); }
}
/** Split a heap of reports again. */
export function eachState(b: Uint8Array, f: (pid: number, d: DataView) => void) { for (let o = 0; o + REC <= b.length; o += REC) f(new DataView(b.buffer, b.byteOffset + o, 4).getUint32(0), new DataView(b.buffer, b.byteOffset + o + 4, STATE)); }
