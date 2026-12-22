import { performance } from 'node:perf_hooks';
/** Rolling measurements: how late snapshots leave, and how much goes out. */
const SECS = 10, TOP = 250;
export class Stats {
  bytes = 0; msgs = 0; private slots = Array.from({ length: SECS }, () => new Uint32Array(TOP + 1)); private at = -1; private hold = false;
  /** share of the last second or so the socket thread was busy, percent */
  main = 0; private elu = performance.eventLoopUtilization(); private eluAt = 0;
  /** limit: ms late at which the server counts as busy */
  constructor(private now: () => number, private limit = 9) {}
  sample() { const t = this.now(); if (t - this.eluAt < 1000) return; this.eluAt = t; const e = performance.eventLoopUtilization(); this.main = Math.round(performance.eventLoopUtilization(e, this.elu).utilization * 100); this.elu = e; }
  private roll() { const s = Math.floor(this.now() / 1000); if (s !== this.at) { for (let i = Math.max(this.at + 1, s - SECS + 1); i <= s; i++) this.slots[i % SECS].fill(0); this.at = s; } return this.slots[s % SECS]; }
  late(due: number) { this.roll()[Math.min(TOP, Math.max(0, Math.floor(this.now() - due)))]++; }
  /** ms by which snapshots of the last ten seconds were late, at quantile q */
  lateness(q: number) { this.roll(); let n = 0; for (const s of this.slots) for (const v of s) n += v; if (!n) return 0; let k = Math.ceil(n * q); for (let i = 0; i <= TOP; i++) { for (const s of this.slots) k -= s[i]; if (k <= 0) return i; } return TOP; }
  /** True while there is no room for another match without the running ones suffering. */
  // the slowest tenth, not the slowest hundredth: loading a round makes its own match stutter for a moment, and that is not a full server
  get strained() { const p = this.lateness(0.9); this.hold = this.hold ? p > this.limit * 0.67 || this.main > 65 : p >= this.limit || this.main > 80; return this.hold; }
}
