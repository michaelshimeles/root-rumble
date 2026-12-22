/** Nav nodes turned into something bots can steer by: distance left, lanes that stay on the floor, and "where am I on this path?". One per level. */
import type { Level, NavNode } from '../kit/level';
import { senseFor } from './sense';

/** air = nothing to walk on in between and no jump act: something has to throw us across. */
export interface Edge { from: number; to: number; hx: number; hz: number; len: number; air: boolean }
export const jumpy = (n: NavNode) => !!n.act && n.act !== 'run';

export class Route {
  nodes: NavNode[]; next: Edge[][]; prev: number[][]; rem: number[];
  /** sideways unit vector per node, and how far each way the floor goes (never past the author's spread) */
  private sx: number[] = []; private sz: number[] = []; private lo: number[] = []; private hi: number[] = [];
  /** plain floor all round: fine to sail over. Pads, bouncers and platforms have to be landed on. */
  solid: boolean[] = [];
  /** node sits on a bounce pad */
  pad: boolean[] = [];
  /** laneAt() result */
  px = 0; pz = 0;
  constructor(public L: Level) {
    const N = (this.nodes = L.nav), n = N.length, f = L.finish; this.prev = N.map(() => []);
    this.next = N.map((a, i) => (a.next ?? [i + 1]).filter((k) => k >= 0 && k < n && k !== i).map((k) => {
      const dx = N[k].x - a.x, dz = N[k].z - a.z, len = Math.hypot(dx, dz) || 1e-3; this.prev[k].push(i); return { from: i, to: k, hx: dx / len, hz: dz / len, len: Math.hypot(len, N[k].y - a.y), air: false };
    }));
    // distance left, relaxed until stable (paths are short, branches few)
    this.rem = N.map((a, i) => (this.next[i].length ? 1e6 : f ? Math.hypot(f.x - a.x, f.z - a.z) : 0));
    for (let pass = 0, ch = true; ch && pass < n + 2; pass++) { ch = false; for (let i = n - 1; i >= 0; i--) for (const e of this.next[i]) { const r = e.len + this.rem[e.to]; if (r < this.rem[i] - 1e-6) { this.rem[i] = r; ch = true; } } }
    const S = senseFor(L);
    for (const es of this.next) for (const e of es) {
      const a = N[e.from], b = N[e.to]; if (jumpy(a) || e.len < 5) continue; let gap = 0;
      for (let s = 1; s < 8; s++) { const u = s / 8, y = a.y + (b.y - a.y) * u; if (S.ground(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, Math.max(a.y, b.y) + 1, Math.max(a.y, b.y) - Math.min(a.y, b.y, y) + 3) === -Infinity) gap++; } e.air = gap >= 3;
    }
    N.forEach((a, i) => {
      let hx = 0, hz = 0; const out = this.next[i]; for (const e of out) { hx += e.hx / out.length; hz += e.hz / out.length; }
      if (!jumpy(a) || !out.length) for (const p of this.prev[i]) { const e = this.next[p].find((q) => q.to === i)!; hx += e.hx / this.prev[i].length; hz += e.hz / this.prev[i].length; }
      const l = Math.hypot(hx, hz); if (l > 0.05) { hx /= l; hz /= l; } else { hx = 0; hz = -1; } this.sx[i] = -hz; this.sz[i] = hx;
      const w = a.spread ?? 1.2, floor = (o: number) => S.ground(a.x - hz * o, a.z + hx * o, a.y + 1.3, 2.8) > -Infinity && S.ny > 0.6; let lo = w, hi = w;
      // nodes sit right on edges, so look a touch behind them too
      const ok = (o: number) => floor(o) || S.ground(a.x - hz * o - hx * 0.8, a.z + hx * o - hz * 0.8, a.y + 1.3, 2.8) > -Infinity;
      if (ok(0)) { for (hi = 0; hi < w && ok(hi + 0.7); ) hi += 0.35; for (lo = 0; lo < w && ok(-lo - 0.7); ) lo += 0.35; }
      this.pad[i] = S.ground(a.x, a.z, a.y + 1.3, 2.8) > -Infinity && !!S.hit?.surface.bounce;
      this.solid[i] = [0, 1.6, 3].every((d) => S.ground(a.x + hx * d, a.z + hz * d, a.y + 1.3, 2.8) > -Infinity && !S.hitTrack && !S.hit!.surface.bounce);
      this.lo[i] = Math.min(lo, w); this.hi[i] = Math.min(hi, w);
    });
  }
  /** Node i shifted sideways; lane is -1..1. */
  laneAt(i: number, lane: number) { const n = this.nodes[i], o = lane < 0 ? lane * this.lo[i] : lane * this.hi[i]; this.px = n.x + this.sx[i] * o; this.pz = n.z + this.sz[i] * o; }
  /** Inverse: which lane of node i is nearest to this spot. */
  laneOf(i: number, x: number, z: number) { const n = this.nodes[i], o = (x - n.x) * this.sx[i] + (z - n.z) * this.sz[i], w = o < 0 ? this.lo[i] : this.hi[i]; return w < 0.1 ? 0 : Math.max(-1, Math.min(1, o / w)); }
  /** Best node to head for from here. `best` = least distance left so far, so nobody runs home after a tumble. */
  locate(x: number, y: number, z: number, best: number, avoid = -1): number {
    const floor = (dy: number) => Math.max(0, Math.abs(dy) - 1) * 3; // being on another storey matters more than being far off
    const N = this.nodes; let pick = 0, cost = 1e9; const S = senseFor(this.L);
    const offer = (to: number, d: number) => { const c = d + (to === avoid ? 6 : 0) + Math.max(0, this.rem[to] - best - 10) * 0.25 + this.rem[to] * 0.002; if (c < cost) { cost = c; pick = to; } };
    for (let i = 0; i < N.length; i++) {
      const a = N[i]; if (!this.prev[i].length) offer(i, Math.hypot(a.x - x, floor(a.y - y), a.z - z));
      for (const e of this.next[i]) {
        const b = N[e.to], run = Math.hypot(b.x - a.x, b.z - a.z), along = (x - a.x) * e.hx + (z - a.z) * e.hz, u = Math.max(0, Math.min(1, along / (run || 1))), d = Math.hypot(a.x + e.hx * run * u - x, z - (a.z + e.hz * run * u), floor(a.y + (b.y - a.y) * u - y));
        if (d > cost) continue;
        // a jump edge splits at its take-off line, a run edge just points forward
        const to = e.air ? (u > 0.5 ? e.to : i) : jumpy(a) ? (along > 1.2 ? e.to : i) : along > -0.5 ? e.to : i; let gap = 0;
        for (let s = 1; s < 4 && d < cost; s++) { const q = s / 4, gx = x + (N[to].x - x) * q, gz = z + (N[to].z - z) * q; if (S.ground(gx, gz, Math.max(y, N[to].y) + 1.5, Math.abs(y - N[to].y) + 4) === -Infinity) gap += 1; }
        offer(to, d + gap);
      }
    }
    return pick;
  }
}
const cache = new WeakMap<Level, Route>();
export const routeFor = (L: Level) => { let r = cache.get(L); if (!r) cache.set(L, (r = new Route(L))); return r; };
