import { Bin, encPing, VERSION, type ToClient, type ToServer } from './protocol';
import type { Look } from '../view/looks';

export type Status = 'off' | 'connecting' | 'on' | 'retrying' | 'failed';
/** What a match needs from the network. Tests supply their own. */
export interface Link { serverNow(): number; /** best round trip lately, ms */ rtt?: number; /** the server's clock has reached t */ atLeast?(t: number): void; send(m: ToServer): void; sendBin(b: ArrayBuffer): void }

/**
 * The server's clock from ping samples. A ping proves two things: the server's clock is at least what it said when it answered,
 * and at most that plus the whole round trip. The truth lies between the tightest two bounds, so slow samples never hurt.
 */
export class ClockSync {
  rtt = 0; offset = 0; private s: { at: number; lo: number; hi: number }[] = [];
  /** sent and now on our clock, server on theirs */
  add(sent: number, server: number, now: number) {
    // samples that cannot all be true: our own clock jumped (a laptop slept), so start over
    if (now < sent) return; const n = { at: now, lo: server - now, hi: server - sent }; if (this.s.some((x) => x.lo > n.hi + 4 || n.lo > x.hi + 4)) this.s = [];
    this.s = this.s.filter((x) => now - x.at < 20000).slice(-19); this.s.push(n); let lo = -Infinity, hi = Infinity; for (const x of this.s) { lo = Math.max(lo, x.lo); hi = Math.min(hi, x.hi); }
    this.offset = (lo + hi) / 2; this.rtt = Math.max(0, hi - lo);
  }
  /** Something just arrived that the server sent no earlier than `server`. If that cannot be, our clock stood still while we slept. */
  atLeast(server: number, now: number) { const off = server - now; if (off > this.offset + this.rtt / 2 + 4) { this.s = []; this.offset = off + this.rtt / 2; } }
  forget() { this.s = []; }
}

/** Socket, session resume and clock sync. Knows nothing about the game. */
export class NetClient implements Link {
  /** the last connection ended because this player opened the game elsewhere */
  replaced = false; private downAt = 0; status: Status = 'off'; pid = 0; clock = new ClockSync(); private ws: WebSocket | null = null; private token = ''; private pinged = 0; private heard = 0; private timer: ReturnType<typeof setTimeout> | null = null; private tries = 0; private retry: ReturnType<typeof setTimeout> | null = null;
  onMessage: (m: ToClient) => void = () => {}; onBinary: (d: DataView) => void = () => {}; onStatus: (s: Status) => void = () => {};
  /** extra one-way delay and jitter in ms, for trying out bad connections */
  lag = 0; jitter = 0; private lastIn = 0; private lastOut = 0;
  constructor(private url: string, private who: () => { name: string; look: Look }) { try { this.token = sessionStorage.getItem('rr.token') ?? ''; } catch { /* private mode */ }
    if (typeof addEventListener === 'function') addEventListener('online', () => { if (this.status !== 'retrying') return; if (this.retry) clearTimeout(this.retry); const ws = this.ws; if (ws && ws.readyState !== 1) { this.ws = null; ws.close(); } this.connect(); }); }

  get rtt() { return this.clock.rtt; }
  private set(s: Status) { if (s !== this.status) { this.status = s; this.onStatus(s); } }
  connect() {
    if (this.ws || this.status === 'connecting') return; this.set(this.tries ? 'retrying' : 'connecting'); let ws: WebSocket; try { ws = new WebSocket(this.url); } catch { this.set('failed'); return; }
    this.ws = ws; ws.binaryType = 'arraybuffer';
    // an attempt made while the network is down can hang for minutes, and nothing else is tried until it is over
    const slow = setTimeout(() => { if (this.ws === ws && ws.readyState !== 1) { this.lost(ws, 0); ws.close(); } }, 6000);
    ws.onopen = () => {
      clearTimeout(slow);
      ws.send(JSON.stringify({ t: 'hello', v: VERSION, ...this.who(), token: this.token || undefined } satisfies ToServer)); this.clock.forget(); let burst = 6; this.pinged = this.heard = performance.now();
      const ping = () => {
        const t = performance.now(), slept = t - this.pinged > 4000; this.pinged = t; if (slept) { burst = 6; this.heard = t; } // woke up: check the clock quickly
        if (t - this.heard > 9000) { this.lost(ws, 0); ws.close(); return; } // answers stopped, and the browser may take minutes to notice
        this.sendBin(encPing(t)); this.timer = setTimeout(ping, --burst > 0 ? 120 : 1000);
      }; if (this.timer) clearTimeout(this.timer); ping();
    };
    ws.onmessage = (e) => { if (!this.lag && !this.jitter) return this.take(e.data); const at = (this.lastIn = Math.max(this.lastIn, performance.now() + this.lag + Math.random() * this.jitter)); setTimeout(() => this.ws === ws && this.take(e.data), at - performance.now()); };
    ws.onclose = (e) => { clearTimeout(slow); this.lost(ws, e.code); };
  }
  private lost(ws: WebSocket, code: number) {
    if (this.ws !== ws) return; this.ws = null; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.status === 'off') return;
    // 4001 = same player opened another tab; do not fight over the seat
    this.replaced = code === 4001; const t = performance.now(); if (!this.downAt) this.downAt = t;
    // a seat is kept for a minute, so somebody who has one keeps knocking for that long
    if (this.replaced || (this.pid ? t - this.downAt > 75000 : this.tries >= 12)) { this.downAt = 0; this.set('failed'); return; } this.tries++; this.set(this.pid ? 'retrying' : this.tries > 2 ? 'failed' : 'retrying'); if (this.status === 'retrying') this.retry = setTimeout(() => this.connect(), Math.min(5000, 300 * 1.6 ** this.tries));
  }
  private take(data: string | ArrayBuffer) {
    this.heard = performance.now(); if (typeof data === 'string') { const m = JSON.parse(data) as ToClient; if (m.t === 'welcome') { this.pid = m.pid; this.token = m.token; this.tries = this.downAt = 0; try { sessionStorage.setItem('rr.token', m.token); } catch { /* fine */ } this.set('on'); } this.onMessage(m); return; }
    const d = new DataView(data); if (d.getUint8(0) !== Bin.Pong) { this.onBinary(d); return; }
    this.clock.add(d.getFloat64(1), d.getFloat64(9), performance.now());
  }
  serverNow() { return performance.now() + this.clock.offset; }
  atLeast(t: number) { this.clock.atLeast(t, performance.now()); }
  private out(f: () => void) { if (!this.lag && !this.jitter) return f(); const at = (this.lastOut = Math.max(this.lastOut, performance.now() + this.lag + Math.random() * this.jitter)); setTimeout(f, at - performance.now()); }
  send(m: ToServer) { const ws = this.ws; this.out(() => ws?.readyState === 1 && ws.send(JSON.stringify(m))); }
  sendBin(b: ArrayBuffer) { const ws = this.ws; this.out(() => ws?.readyState === 1 && ws.bufferedAmount < 65536 && ws.send(b)); }
  /** a seat may be waiting from before a refresh */
  get known() { return !!this.token; }
  close() { this.set('off'); if (this.retry) clearTimeout(this.retry); if (this.timer) clearTimeout(this.timer); this.timer = null; const ws = this.ws; this.ws = null; ws?.close(1000); this.pid = 0; this.tries = 0; this.token = ''; try { sessionStorage.removeItem('rr.token'); } catch { /* fine */ } }
}
