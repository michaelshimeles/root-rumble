import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Character } from './character';

export type Shape =
  | { type: 'box'; hx: number; hy: number; hz: number }
  | { type: 'sphere'; r: number }
  | { type: 'cylinder'; r: number; hh: number } // local Y axis
  | { type: 'capsule'; r: number; hh: number }; // local Y axis, hh = half the straight section

export interface Surface {
  /** 1 = normal, 0.06 = butter */
  grip: number;
  /** run speed multiplier */
  speed: number;
  /** jump speed multiplier */
  jump: number;
  /** >0 launches a landing character upward at this speed (m/s) */
  bounce: number;
  /** conveyor velocity in WORLD space, added to the character's ground velocity */
  belt: Vector3 | null;
}
export const SURFACES = {
  normal: { grip: 1, speed: 1, jump: 1, bounce: 0, belt: null },
  butter: { grip: 0.07, speed: 1.15, jump: 1, bounce: 0, belt: null },
  jam: { grip: 1, speed: 0.42, jump: 0.72, bounce: 0, belt: null },
  bouncy: { grip: 1, speed: 1, jump: 1, bounce: 16, belt: null },
} satisfies Record<string, Surface>;
export type SurfaceName = keyof typeof SURFACES;

const _l = new Vector3(), _a = new Vector3();
const _m = new Matrix4();
const _dq = new Quaternion();

export class Collider {
  pos = new Vector3();
  quat = new Quaternion();
  inv = new Quaternion();
  vel = new Vector3();
  angVel = new Vector3();
  min = new Vector3();
  max = new Vector3();
  surface: Surface = SURFACES.normal;
  /** sensors never push; they call onTouch once per step while overlapped */
  sensor = false;
  enabled = true;
  /** horizontal launch speed when this collider moves INTO a character. 0 = harmless */
  knock = 0;
  knockUp = 5;
  /** knock even if the collider itself is not moving (bumpers) */
  knockAlways = false;
  /** true for things that move; bots and the camera use it */
  dynamic = false;
  tag = '';
  onTouch: ((c: Character, n: Vector3) => void) | null = null;

  /** pose at the start of this step; equal to pos/quat when it did not move */
  prevPos = new Vector3();
  prevQuat = new Quaternion();
  /** furthest any point of it travelled this step, metres */
  reach = 0;
  /** move() was called since the last physics step */
  fresh = false;
  // in-between pose for swept tests, cached for the last fraction asked for
  private midF = -1; private midPos = new Vector3(); private midQuat = new Quaternion(); private midInv = new Quaternion();

  constructor(public shape: Shape) {}

  /** Put it somewhere with no velocity (setup and teleports). */
  place(p: Vector3, q: Quaternion) {
    this.pos.copy(p); this.quat.copy(q); this.vel.set(0, 0, 0); this.angVel.set(0, 0, 0);
    this.prevPos.copy(p); this.prevQuat.copy(q); this.reach = 0; this.midF = -1;
    this.refresh();
  }
  /** Move it during a step; velocity comes from the difference. */
  move(p: Vector3, q: Quaternion, dt: number) {
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat); this.midF = -1;
    this.vel.copy(p).sub(this.pos).divideScalar(dt);
    _dq.copy(this.quat).invert().premultiply(q);
    if (_dq.w < 0) _dq.set(-_dq.x, -_dq.y, -_dq.z, -_dq.w);
    this.angVel.set(_dq.x, _dq.y, _dq.z).multiplyScalar(2 / dt);
    this.pos.copy(p); this.quat.copy(q);
    this.refresh();
    const s = this.shape, r = s.type === 'sphere' ? 0 : s.type === 'box' ? Math.sqrt(s.hx * s.hx + s.hy * s.hy + s.hz * s.hz) : s.r + s.hh;
    this.reach = (this.vel.length() + this.angVel.length() * r) * dt; this.fresh = true;
  }
  refresh() {
    this.inv.copy(this.quat).invert();
    const s = this.shape;
    let hx: number, hy: number, hz: number;
    if (s.type === 'sphere') { hx = hy = hz = s.r; } else {
      const ax = s.type === 'box' ? s.hx : s.r;
      const ay = s.type === 'box' ? s.hy : s.type === 'cylinder' ? s.hh : s.hh + s.r;
      const az = s.type === 'box' ? s.hz : s.r;
      const e = _m.makeRotationFromQuaternion(this.quat).elements;
      hx = Math.abs(e[0]) * ax + Math.abs(e[4]) * ay + Math.abs(e[8]) * az;
      hy = Math.abs(e[1]) * ax + Math.abs(e[5]) * ay + Math.abs(e[9]) * az;
      hz = Math.abs(e[2]) * ax + Math.abs(e[6]) * ay + Math.abs(e[10]) * az;
    }
    this.min.set(this.pos.x - hx, this.pos.y - hy, this.pos.z - hz);
    this.max.set(this.pos.x + hx, this.pos.y + hy, this.pos.z + hz);
  }
  pointVelocity(p: Vector3, out: Vector3): Vector3 {
    const rx = p.x - this.pos.x, ry = p.y - this.pos.y, rz = p.z - this.pos.z;
    const w = this.angVel;
    return out.set(this.vel.x + w.y * rz - w.z * ry, this.vel.y + w.z * rx - w.x * rz, this.vel.z + w.x * ry - w.y * rx);
  }
  private seek(f: number) {
    if (this.midF === f) return;
    this.midF = f; this.midPos.lerpVectors(this.prevPos, this.pos, f);
    const a = this.prevQuat, b = this.quat, g = 1 - f, k = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -f : f;
    this.midQuat.set(a.x * g + b.x * k, a.y * g + b.y * k, a.z * g + b.z * k, a.w * g + b.w * k).normalize();
    this.midInv.copy(this.midQuat).invert();
  }
  /** Take p along as if glued on, from step fraction f0 to f1. Exact, so riders never drift. */
  carry(p: Vector3, f0 = 0, f1 = 1) {
    if (this.reach === 0) return;
    if (f0 <= 0) { p.sub(this.prevPos); _dq.copy(this.prevQuat).invert(); } else { this.seek(f0); p.sub(this.midPos); _dq.copy(this.midInv); }
    p.applyQuaternion(_dq);
    if (f1 >= 1) p.applyQuaternion(this.quat).add(this.pos); else { this.seek(f1); p.applyQuaternion(this.midQuat).add(this.midPos); }
  }
  /** Signed distance from p to the surface. outN = world normal pointing from the surface toward p. */
  distance(p: Vector3, outN: Vector3): number {
    const d = this.local(_l.copy(p).sub(this.pos).applyQuaternion(this.inv), outN);
    outN.applyQuaternion(this.quat);
    return d;
  }
  /** Same, against the pose it had at fraction f of this step. */
  distanceAt(p: Vector3, f: number, outN: Vector3): number {
    if (f >= 1 || this.reach === 0) return this.distance(p, outN);
    this.seek(f);
    const d = this.local(_l.copy(p).sub(this.midPos).applyQuaternion(this.midInv), outN);
    outN.applyQuaternion(this.midQuat);
    return d;
  }
  private local(l: Vector3, outN: Vector3): number {
    const s = this.shape;
    if (s.type === 'sphere') {
      const len = l.length();
      if (len > 1e-6) outN.copy(l).divideScalar(len); else outN.set(0, 1, 0);
      return len - s.r;
    }
    if (s.type === 'box') {
      const qx = Math.abs(l.x) - s.hx, qy = Math.abs(l.y) - s.hy, qz = Math.abs(l.z) - s.hz;
      const sx = l.x < 0 ? -1 : 1, sy = l.y < 0 ? -1 : 1, sz = l.z < 0 ? -1 : 1;
      if (qx <= 0 && qy <= 0 && qz <= 0) {
        if (qy >= qx && qy >= qz) { outN.set(0, sy, 0); return qy; }
        if (qx >= qz) { outN.set(sx, 0, 0); return qx; }
        outN.set(0, 0, sz); return qz;
      }
      const a = Math.max(qx, 0), b = Math.max(qy, 0), c = Math.max(qz, 0), d = Math.sqrt(a * a + b * b + c * c);
      outN.set((a * sx) / d, (b * sy) / d, (c * sz) / d); return d;
    }
    if (s.type === 'cylinder') {
      const rr = Math.sqrt(l.x * l.x + l.z * l.z), qr = rr - s.r, qy = Math.abs(l.y) - s.hh, sy = l.y < 0 ? -1 : 1;
      const ux = rr > 1e-6 ? l.x / rr : 1, uz = rr > 1e-6 ? l.z / rr : 0;
      if (qr <= 0 && qy <= 0) {
        if (qy >= qr) { outN.set(0, sy, 0); return qy; }
        outN.set(ux, 0, uz); return qr;
      }
      const a = Math.max(qr, 0), b = Math.max(qy, 0), d = Math.sqrt(a * a + b * b);
      outN.set((ux * a) / d, (sy * b) / d, (uz * a) / d); return d;
    }
    const cy = l.y < -s.hh ? -s.hh : l.y > s.hh ? s.hh : l.y;
    const vy = l.y - cy, len = Math.sqrt(l.x * l.x + vy * vy + l.z * l.z);
    if (len > 1e-6) outN.set(l.x / len, vy / len, l.z / len); else outN.set(1, 0, 0);
    return len - s.r;
  }
  /**
   * Cheapest way out for a body (centre p, half height hh, radius r) stuck in or pinned by this collider.
   * n = direction that is blocked (zero if none). Never points down.
   */
  exit(p: Vector3, n: Vector3, r: number, hh: number, out: Vector3): Vector3 {
    const s = this.shape, l = _l.copy(p).sub(this.pos);
    if (s.type === 'box') {
      l.applyQuaternion(this.inv); let best = Infinity; out.set(0, 1, 0);
      for (let i = 0; i < 3; i++) for (let sg = -1; sg <= 1; sg += 2) {
        _a.set(i === 0 ? sg : 0, i === 1 ? sg : 0, i === 2 ? sg : 0).applyQuaternion(this.quat);
        if (_a.y < -0.3 || Math.abs(_a.dot(n)) > 0.7) continue;
        const half = i === 0 ? s.hx : i === 1 ? s.hy : s.hz, at = i === 0 ? l.x : i === 1 ? l.y : l.z;
        const cost = _a.y > 0.7 ? (half - sg * at + hh) * 1.3 : half - sg * at + r;
        if (cost < best - 1e-6) { best = cost; out.copy(_a); }
      }
      return out;
    }
    const len = Math.sqrt(l.x * l.x + l.z * l.z);
    if (len > 1e-3) out.set(l.x / len, 0, l.z / len); else out.set(0, 0, 1);
    if (Math.abs(out.x * n.x + out.z * n.z) > 0.7) { const sg = l.z * n.x - l.x * n.z < 0 ? -1 : 1; out.set(-n.z * sg, 0, n.x * sg).normalize(); }
    return out;
  }
}
