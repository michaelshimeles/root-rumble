/** What bots can see: ground under a point and moving colliders, now or up to 1.2 s from now. One per level, shared by every bot in it. */
import { Vector3 } from 'three';
import type { Body, Level } from '../kit/level';
import type { Collider } from '../physics/collider';
import { TUNE } from '../physics/character';

/** prediction slots, KDT seconds apart */
export const KS = 13, KDT = 0.1;
const EVERY = 3, SDT = EVERY / 60, HIST = 320, F = 8, CELL = 4, R = TUNE.radius;
export const slot = (t: number) => (t <= 0 ? 0 : t >= (KS - 1) * KDT ? KS - 1 : Math.round(t / KDT));

let rx = 0, ry = 0, rz = 0, rayNy = 1; // scratch results: rotated vector, hit normal y
function rot(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number) {
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  rx = x + qw * tx + qy * tz - qz * ty; ry = y + qw * ty + qz * tx - qx * tz; rz = z + qw * tz + qx * ty - qy * tx;
}
/** Ray against a sphere of radius r at the origin. */
function ball(x: number, y: number, z: number, ex: number, ey: number, ez: number, r: number): number {
  const b = x * ex + y * ey + z * ez, q = b * b - (x * x + y * y + z * z - r * r); if (q < 0) return Infinity;
  const w = Math.sqrt(q); return -b + w < 0 ? Infinity : -b - w;
}
/** Ray length to c, or Infinity. Starting inside returns 0 with rayNy = 0, which callers read as a wall. */
function ray(c: Collider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const i = c.inv, s = c.shape;
  rot(ox - c.pos.x, oy - c.pos.y, oz - c.pos.z, i.x, i.y, i.z, i.w); const lx = rx, ly = ry, lz = rz;
  rot(dx, dy, dz, i.x, i.y, i.z, i.w); const ex = rx, ey = ry, ez = rz;
  let t0 = -Infinity, t1 = Infinity;
  if (s.type === 'box') {
    for (let a = 0; a < 3; a++) {
      const o = a === 0 ? lx : a === 1 ? ly : lz, d = a === 0 ? ex : a === 1 ? ey : ez, h = a === 0 ? s.hx : a === 1 ? s.hy : s.hz;
      if (d < 1e-7 && d > -1e-7) { if (o > h || o < -h) return Infinity; continue; }
      const k = d > 0 ? (-h - o) / d : (h - o) / d, m = d > 0 ? (h - o) / d : (-h - o) / d;
      if (k > t0) { t0 = k; rayNy = d > 0 ? d : -d; } if (m < t1) t1 = m;
    }
  } else {
    if (s.type === 'sphere') { t0 = ball(lx, ly, lz, ex, ey, ez, s.r); if (t0 === Infinity) return t0; t1 = Infinity; if (t0 > 0) rayNy = -((lx + ex * t0) * ex + (ly + ey * t0) * ey + (lz + ez * t0) * ez) / s.r; } else {
      const a = ex * ex + ez * ez, b = lx * ex + lz * ez, q = lx * lx + lz * lz - s.r * s.r; let side = false;
      if (a < 1e-9) { if (q > 0) t0 = Infinity; } else { const D = b * b - a * q; if (D < 0) t0 = Infinity; else { const w = Math.sqrt(D); t0 = (-b - w) / a; t1 = (-b + w) / a; side = true; } }
      if (t0 !== Infinity) {
        if (ey > 1e-7 || ey < -1e-7) { const k = ((ey > 0 ? -s.hh : s.hh) - ly) / ey, m = ((ey > 0 ? s.hh : -s.hh) - ly) / ey; if (k > t0) { t0 = k; side = false; rayNy = ey > 0 ? ey : -ey; } if (m < t1) t1 = m; } else if (ly > s.hh || ly < -s.hh) t0 = Infinity;
      }
      if (t0 > t1 || t1 < 0) t0 = Infinity;
      if (side && t0 !== Infinity) rayNy = -((lx + ex * t0) * ex + (lz + ez * t0) * ez) / s.r;
      if (s.type === 'capsule') for (let e = -1; e < 2; e += 2) { const cy = s.hh * e, k = ball(lx, ly - cy, lz, ex, ey, ez, s.r); if (k < t0) { t0 = k; t1 = Infinity; rayNy = -((lx + ex * k) * ex + (ly + ey * k - cy) * ey + (lz + ez * k) * ez) / s.r; } }
      if (t0 === Infinity) return t0;
    }
  }
  if (t0 > t1 || t1 < 0) return Infinity;
  if (t0 < 0) { rayNy = 0; return 0; }
  return t0;
}

/** A moving body: remembers where it has been, so once it repeats itself bots can read it like a regular would. */
export class Track {
  walk: Collider[] = []; hurt: Collider[] = []; all: Collider[] = []; rad = 0; belt = false;
  vx = 0; vy = 0; vz = 0; private ax = 0; private ay = 0; private az = 0; wx = 0; wy = 0; wz = 0; private bx = 0; private by = 0; private bz = 0;
  /** samples per cycle once learned, 0 = unknown */
  lag = 0; moving = false;
  /** seconds it has been sitting still */
  rest = 0;
  /** it travels sideways, so landing on it takes timing */
  roams = false; private x0: number; private z0: number;
  private n = -1; private h = new Float32Array(HIST * F); private bad = 0; private sub = 0; private steady = 0; private wait = 12; private back = 12;
  pose = new Float64Array(KS * 8); private dq = new Float64Array(KS * 4); private stamp = new Int32Array(KS).fill(-1);
  constructor(public body: Body) {
    this.x0 = body.pos.x; this.z0 = body.pos.z;
    for (const p of body.parts) {
      if (p.c.sensor && !p.c.knock) continue; const s = p.c.shape, r = s.type === 'box' ? Math.hypot(s.hx, s.hy, s.hz) : s.type === 'sphere' ? s.r : Math.hypot(s.r, s.hh + (s.type === 'capsule' ? s.r : 0));
      this.rad = Math.max(this.rad, p.lp.length() + r); this.all.push(p.c); (p.c.knock > 0 ? this.hurt : this.walk).push(p.c);
    }
  }
  /** seconds since somebody stepped on it, 0 = fresh, -1 = not that kind of floor */
  get touched() { return (this.body as unknown as { touched?: number }).touched ?? -1; }
  update(tick: number, dt: number) {
    const b = this.body, w = b.parts[0].c.angVel, vx = (b.pos.x - b.prevPos.x) / dt, vy = (b.pos.y - b.prevPos.y) / dt, vz = (b.pos.z - b.prevPos.z) / dt;
    this.rest = vx * vx + vy * vy + vz * vz + w.x * w.x + w.y * w.y + w.z * w.z < 0.01 ? this.rest + dt : 0;
    this.vx = vx; this.vy = vy; this.vz = vz; this.wx = w.x; this.wy = w.y; this.wz = w.z;
    this.sub = (tick % EVERY) / EVERY; if (this.sub) return;
    const n = ++this.n, o = (n % HIST) * F, p = ((n - 1 + HIST) % HIST) * F, h = this.h;
    h[o] = b.pos.x; h[o + 1] = b.pos.y; h[o + 2] = b.pos.z; h[o + 3] = b.quat.x; h[o + 4] = b.quat.y; h[o + 5] = b.quat.z; h[o + 6] = b.quat.w; h[o + 7] = b.enabled ? 1 : 0;
    if (n) { const k = 1 / SDT; this.ax = (vx - this.lx) * k; this.ay = (vy - this.ly) * k; this.az = (vz - this.lz) * k; this.bx = (w.x - this.mx) * k; this.by = (w.y - this.my) * k; this.bz = (w.z - this.mz) * k; if (!this.moving && this.gap(o, p) > 1e-4) this.moving = true;
      const calm = Math.abs(this.ax) + Math.abs(this.ay) + Math.abs(this.az) < 0.4 && Math.abs(this.bx) + Math.abs(this.by) + Math.abs(this.bz) < 0.15; this.steady = calm && (w.x * w.x + w.y * w.y + w.z * w.z > 0.01 || vx * vx + vy * vy + vz * vz > 0.04) ? this.steady + 1 : 0; }
    this.lx = vx; this.ly = vy; this.lz = vz; this.mx = w.x; this.my = w.y; this.mz = w.z;
    if (!this.moving) return; if (!this.roams && Math.abs(b.pos.x - this.x0) + Math.abs(b.pos.z - this.z0) > 0.8) this.roams = true;
    if (this.lag) { if (!this.same(n, n - this.lag)) { if (++this.bad > 3) { this.lag = this.bad = 0; this.wait = 10; } } else this.bad = 0; } else if (--this.wait <= 0) { this.learn(); if (!this.lag) { this.back = Math.min(60, this.back * 1.5); this.wait = this.back; } }
  }
  private lx = 0; private ly = 0; private lz = 0; private mx = 0; private my = 0; private mz = 0;
  private gap(a: number, b: number) { const h = this.h, d = h[a + 3] * h[b + 3] + h[a + 4] * h[b + 4] + h[a + 5] * h[b + 5] + h[a + 6] * h[b + 6]; return Math.abs(h[a] - h[b]) + Math.abs(h[a + 1] - h[b + 1]) + Math.abs(h[a + 2] - h[b + 2]) + Math.sqrt(Math.max(0, 1 - Math.abs(d))) * 2.8 * Math.min(4, this.rad); }
  private same(i: number, j: number) { const a = (i % HIST) * F, b = (j % HIST) * F, p = ((i - 1) % HIST) * F; return this.h[a + 7] === this.h[b + 7] && this.gap(a, b) < 0.12 + 1.3 * this.gap(a, p); }
  private learn() {
    const n = this.n, room = Math.min(n, HIST - 3);
    for (let L = 8; L < room - 8; L++) {
      if (!this.same(n, n - L) || !this.same(n - 4, n - 4 - L)) continue;
      const W = Math.min(L, room - L); if (W < Math.max(10, L * 0.55)) break;
      let ok = true, span = 0; for (let o = 2; o < W && ok; o += 2) { ok = this.same(n - o, n - o - L); span = Math.max(span, this.gap(((n - o) % HIST) * F, (n % HIST) * F)); }
      if (!ok || span <= 0.3) continue;
      // the first match is usually a sample or two short: take the best fit just after it
      let best = 1e9; for (let M = L; M < L + 4 && M < room - 8; M++) { let e = 0; for (let o = 0; o < Math.min(W, room - M); o += 2) e += this.gap(((n - o) % HIST) * F, ((n - o - M) % HIST) * F); e /= Math.min(W, room - M); if (e < best) { best = e; this.lag = M; } }
      this.bad = 0; return;
    }
  }
  /** Fill pose slot k. */
  at(k: number, tick: number): Float64Array {
    const P = this.pose, o = k * 8, b = this.body; if (this.stamp[k] === tick) return P; this.stamp[k] = tick;
    const t = k * KDT; let qx = b.quat.x, qy = b.quat.y, qz = b.quat.z, qw = b.quat.w, on = b.enabled ? 1 : 0, x = b.pos.x, y = b.pos.y, z = b.pos.z;
    if (k && this.moving) {
      if (this.lag && this.steady < 30) {
        const H = this.h, f = this.n + this.sub - this.lag + t / SDT, g = f > this.n ? f - this.lag * Math.ceil((f - this.n) / this.lag) : f, i = Math.floor(g), u = g - i, p = (i % HIST) * F, q = ((i + 1 > this.n ? i + 1 - this.lag : i + 1) % HIST) * F;
        const same = this.gap(p, q) < 3 ? u : u > 0.5 ? 1 : 0, s = H[p + 3] * H[q + 3] + H[p + 4] * H[q + 4] + H[p + 5] * H[q + 5] + H[p + 6] * H[q + 6] < 0 ? -1 : 1, v = 1 - same;
        x = H[p] * v + H[q] * same; y = H[p + 1] * v + H[q + 1] * same; z = H[p + 2] * v + H[q + 2] * same; on = H[(same > 0.5 ? q : p) + 7];
        qx = H[p + 3] * v + s * H[q + 3] * same; qy = H[p + 4] * v + s * H[q + 4] * same; qz = H[p + 5] * v + s * H[q + 5] * same; qw = H[p + 6] * v + s * H[q + 6] * same; const l = 1 / Math.hypot(qx, qy, qz, qw); qx *= l; qy *= l; qz *= l; qw *= l;
      } else {
        const v2 = this.vx * this.vx + this.vy * this.vy + this.vz * this.vz, av = this.ax * this.vx + this.ay * this.vy + this.az * this.vz;
        const s = av < 0 ? Math.min(t, -v2 / av) : t, e = 0.5 * Math.min(s, 0.7) ** 2, c = (a: number) => (a > 25 ? 25 : a < -25 ? -25 : a); // braking things stop, they do not reverse
        x += this.vx * s + c(this.ax) * e; y += this.vy * s + c(this.ay) * e; z += this.vz * s + c(this.az) * e;
        const u = 0.5 * Math.min(t, 0.5), ang = (a: number) => (a > 12 ? 12 : a < -12 ? -12 : a), wx = this.wx + ang(this.bx) * u, wy = this.wy + ang(this.by) * u, wz = this.wz + ang(this.bz) * u, w = Math.hypot(wx, wy, wz);
        if (w > 1e-4) { const a = (w * t) / 2, sn = Math.sin(a) / w, cx = wx * sn, cy = wy * sn, cz = wz * sn, cw = Math.cos(a), X = qx, Y = qy, Z = qz, W = qw; qx = cw * X + cx * W + cy * Z - cz * Y; qy = cw * Y - cx * Z + cy * W + cz * X; qz = cw * Z + cx * Y - cy * X + cz * W; qw = cw * W - cx * X - cy * Y - cz * Z; }
      }
    }
    P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = qx; P[o + 4] = qy; P[o + 5] = qz; P[o + 6] = qw; P[o + 7] = on;
    // rotation that takes the future frame back to where the colliders are right now
    const D = this.dq, d = k * 4, X = b.quat.x, Y = b.quat.y, Z = b.quat.z, W = b.quat.w;
    D[d] = -W * qx + X * qw - Y * qz + Z * qy; D[d + 1] = -W * qy + X * qz + Y * qw - Z * qx; D[d + 2] = -W * qz - X * qy + Y * qx + Z * qw; D[d + 3] = W * qw + X * qx + Y * qy + Z * qz;
    return P;
  }
  /** World point at slot k -> same material point now. Result in rx, ry, rz. */
  back2now(k: number, x: number, y: number, z: number) { const o = k * 8, d = k * 4, P = this.pose, D = this.dq; rot(x - P[o], y - P[o + 1], z - P[o + 2], D[d], D[d + 1], D[d + 2], D[d + 3]); rx += this.body.pos.x; ry += this.body.pos.y; rz += this.body.pos.z; }
  dir2now(k: number, x: number, y: number, z: number) { const d = k * 4, D = this.dq; rot(x, y, z, D[d], D[d + 1], D[d + 2], D[d + 3]); }
  dir2then(k: number, x: number, y: number, z: number) { const d = k * 4, D = this.dq; rot(x, y, z, -D[d], -D[d + 1], -D[d + 2], D[d + 3]); }
}

const _p = new Vector3(), _n = new Vector3();
export class Sense {
  tracks: Track[] = []; movers: Track[] = []; threats: Track[] = []; bumpers: Collider[] = []; of = new Map<Collider, Track>();
  tick = 0;
  /** how long crumbling floor lasts once touched; a guess until somebody has seen one go */
  breakAt = 0.8; private cracked = new Map<Track, number>();
  private t = -1; private grid = new Map<number, Collider[]>(); private count = 0;
  /** what ground() last hit */
  hit: Collider | null = null; hitTrack: Track | null = null; ny = 1;
  /** outward normal of the last clearance() */
  nx = 0; nyy = 0; nz = 0;
  constructor(public L: Level) { this.scan(); }
  private scan() {
    this.count = this.L.world.colliders.length; this.tracks = []; this.of.clear(); this.grid.clear(); this.bumpers = [];
    for (const b of this.L.bodies) if (b.parts.length) { const t = new Track(b); this.tracks.push(t); for (const p of b.parts) this.of.set(p.c, t); }
    this.movers = this.tracks.filter((t) => t.walk.length); this.threats = this.tracks.filter((t) => t.hurt.length);
    for (const c of this.L.world.colliders) if (!c.sensor && !this.of.has(c)) {
      if (c.knock > 0) { this.bumpers.push(c); continue; }
      for (let i = Math.floor((c.min.x - 1) / CELL); i <= Math.floor((c.max.x + 1) / CELL); i++) for (let j = Math.floor((c.min.z - 1) / CELL); j <= Math.floor((c.max.z + 1) / CELL); j++) { const k = (i + 2048) * 4096 + j + 2048, g = this.grid.get(k); if (g) g.push(c); else this.grid.set(k, [c]); }
    }
  }
  update() {
    if (this.L.t === this.t) return; const dt = this.t < 0 ? 1 / 60 : Math.min(0.1, Math.max(1e-3, this.L.t - this.t)); this.t = this.L.t; this.tick++;
    if (this.L.world.colliders.length !== this.count) this.scan();
    for (const t of this.tracks) {
      t.update(this.tick, dt); const n = t.touched; if (n > 0) { if (t.body.enabled) this.cracked.set(t, n); else if (this.cracked.has(t)) { this.breakAt = this.cracked.get(t)!; this.cracked.delete(t); } }
    }
  }
  private cell(x: number, z: number) { return this.grid.get((Math.floor(x / CELL) + 2048) * 4096 + Math.floor(z / CELL) + 2048); }
  /** Highest surface under (x,z) between top and top-depth at slot k, or -Infinity. A wall reaching past `top` returns `top` with ny 0. */
  ground(x: number, z: number, top: number, depth: number, k = 0): number {
    let best = -Infinity; const lo = top - depth; this.hit = this.hitTrack = null; this.ny = 1;
    const g = this.cell(x, z);
    if (g) for (let i = 0; i < g.length; i++) {
      const c = g[i]; if (!c.enabled || x < c.min.x || x > c.max.x || z < c.min.z || z > c.max.z || c.max.y < lo || c.max.y <= best || c.min.y > top) continue;
      const y = top - ray(c, x, top, z, 0, -1, 0); if (y > best && y >= lo) { best = y; this.hit = c; this.ny = rayNy; }
    }
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i], q = m.body.pos, far = m.rad + (m.moving ? 14 * k * KDT : 0) + 0.1; if (x - q.x > far || q.x - x > far || z - q.z > far || q.z - z > far) continue;
      const P = m.at(k, this.tick), o = k * 8, dx = x - P[o], dz = z - P[o + 2]; if (!P[o + 7] || dx * dx + dz * dz > m.rad * m.rad || P[o + 1] + m.rad < lo || P[o + 1] - m.rad > top) continue;
      m.back2now(k, x, top, z); const ox = rx, oy = ry, oz = rz; m.dir2now(k, 0, -1, 0); const ex = rx, ey = ry, ez = rz;
      for (const c of m.walk) { if (!c.enabled) continue; const y = top - ray(c, ox, oy, oz, ex, ey, ez); if (y > best && y >= lo) { best = y; this.hit = c; this.hitTrack = m; this.ny = rayNy; } }
    }
    return best;
  }
  /** How far the body carries point p between slots k-1 and k, measured along (ax,ay,az). */
  sweep(tr: Track, k: number, x: number, y: number, z: number, ax: number, ay: number, az: number): number {
    tr.at(k - 1, this.tick); tr.at(k, this.tick); tr.back2now(k - 1, x, y, z); const b = tr.body.pos, o = k * 8; tr.dir2then(k, rx - b.x, ry - b.y, rz - b.z);
    return (rx + tr.pose[o] - x) * ax + (ry + tr.pose[o + 1] - y) * ay + (rz + tr.pose[o + 2] - z) * az;
  }
  /** Gap between a character standing at (x,y,z) and a hurting collider at slot k (tr null = fixed bumper). Normal is world space at slot k. */
  clearance(tr: Track | null, c: Collider, k: number, x: number, y: number, z: number): number {
    let best: number, bx: number, by: number, bz: number;
    if (tr) { tr.at(k, this.tick); if (!tr.pose[k * 8 + 7]) return 99; tr.back2now(k, x, y + 0.7, z); _p.set(rx, ry, rz); } else _p.set(x, y + 0.7, z);
    best = c.distance(_p, _n) - 0.25; bx = _n.x; by = _n.y; bz = _n.z;
    if (best < R + 0.3) { // close: test both body spheres properly
      best = 1e9; for (const h of [R, TUNE.height - R]) { if (tr) { tr.back2now(k, x, y + h, z); _p.set(rx, ry, rz); } else _p.set(x, y + h, z); const d = c.distance(_p, _n); if (d < best) { best = d; bx = _n.x; by = _n.y; bz = _n.z; } }
    }
    if (tr) { tr.dir2then(k, bx, by, bz); this.nx = rx; this.nyy = ry; this.nz = rz; } else { this.nx = bx; this.nyy = by; this.nz = bz; }
    return best - R;
  }
}
const cache = new WeakMap<Level, Sense>();
export const senseFor = (L: Level) => { let s = cache.get(L); if (!s) cache.set(L, (s = new Sense(L))); return s; };
