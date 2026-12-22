import { type PerspectiveCamera, Vector3 } from 'three';
import type { Collider } from '../physics/collider';
import type { World } from '../physics/world';
import { clamp, damp, smooth } from '../core/rng';

const _d = new Vector3(), _p = new Vector3(), _n = new Vector3(), _t = new Vector3();
const near: Collider[] = [], walls: Collider[] = [];
const EYE = 1.35, SKIN = 0.28, WHISKERS = [[0.28, 0.45], [-0.28, 0.45], [0.6, 0.78], [-0.6, 0.78]] as const;

/**
 * Third-person orbit. The focus trails the runner and leads a little in the direction of travel; jumps only half move it.
 * Walls: feelers on both sides start easing the camera in before the view is blocked, and it climbs over low walls when that shows more.
 */
export class FollowCam {
  focus = new Vector3(); dist = 8.2;
  /** 'arena' frames wider. 'auto' tells arenas from courses by the level's footprint. */
  framing: 'auto' | 'race' | 'arena' = 'auto';
  /** metres of look-ahead per m/s */
  lead = 0.16;
  private init = false; private last = new Vector3(); private base = new Vector3(); private vel = new Vector3(); private ahead = new Vector3();
  private cur = 8.2; private curV = 0; private reach = 8.2; private lift = 0; private liftV = 0; private hold = 0; private liftHold = 0; private liftTo = 0;
  private seen: World | null = null; private seenN = 0; private open = false;

  constructor(public cam: PerspectiveCamera) {}
  /** cut to the target on the next update */
  snap() { this.init = false; }

  update(target: Vector3, yaw: number, pitch: number, world: World | null, dt: number, speed = 0) {
    _p.copy(target); _p.y += EYE;
    const cut = !this.init || _p.distanceTo(this.last) > Math.max(5, 60 * dt); // respawns are cuts, not swoops through the scenery
    const far = this.dist * (this.arena(world) ? 1.3 : 1);
    if (cut) { this.init = true; this.last.copy(_p); this.base.copy(_p); this.vel.set(0, 0, 0); this.ahead.set(0, 0, 0); this.reach = far; this.curV = this.liftV = this.lift = this.liftTo = this.hold = this.liftHold = 0; }
    else if (dt > 0) {
      const b = this.base, l = this.last;
      this.vel.x = damp(this.vel.x, (_p.x - l.x) / dt, 7, dt); this.vel.z = damp(this.vel.z, (_p.z - l.z) / dt, 7, dt);
      b.x = trail(b.x, l.x, _p.x, 15, dt); b.z = trail(b.z, l.z, _p.z, 15, dt);
      const e = _p.y - b.y, k = (5 + 12 * smooth((Math.abs(e) - 0.8) / 2.4)) * (e < 0 ? 1.25 : 1); b.y = trail(b.y, l.y, _p.y, k, dt);
      l.copy(_p); this.reach = damp(this.reach, far, 2, dt);
      const v = Math.sqrt(this.vel.x ** 2 + this.vel.z ** 2), s = v > 0.5 ? Math.min(this.lead, 1.7 / v) : 0;
      this.ahead.x = damp(this.ahead.x, this.vel.x * s, 4, dt); this.ahead.z = damp(this.ahead.z, this.vel.z * s, 4, dt);
    }
    // what could block the view: solid, still, and not just a post we would flick past
    walls.length = 0;
    if (world) { world.near(this.base, this.reach + 2, near); for (const c of near) if (!c.sensor && !c.dynamic && c.reach === 0 && !slim(c)) walls.push(c); }
    this.focus.copy(this.base); const al = Math.sqrt(this.ahead.x ** 2 + this.ahead.z ** 2);
    if (al > 1e-4) { _t.set(this.ahead.x / al, 0, this.ahead.z / al); this.focus.addScaledVector(_t, Math.min(al, this.clear(this.base, _t, al))); }

    // --- how far back can we go
    const free = this.clear(this.focus, aim(yaw, pitch), this.reach); let floor = _n.y > 0.5;
    if (free < this.reach * 0.75) {
      let best = free, to = 0; for (const up of [0.3, 0.6]) { if (pitch + up > 1.35) break; const f = this.clear(this.focus, aim(yaw, pitch + up), this.reach); if (f > best + 1.2) { best = f; to = up; } if (f > this.reach * 0.85) break; }
      this.liftTo = to; this.liftHold = 0.5;
    } else if ((this.liftHold -= dt) <= 0) this.liftTo = 0;
    if (cut) this.lift = this.liftTo; else [this.lift, this.liftV] = spring(this.lift, this.liftV, this.liftTo, this.liftTo > this.lift ? 9 : 4, dt);
    const tilt = pitch + this.lift; let hard = free; if (this.lift > 0.01) { hard = this.clear(this.focus, aim(yaw, tilt), this.reach); floor = _n.y > 0.5; }
    let want = hard; if (hard > this.reach * 0.6) for (const [a, w] of WHISKERS) { const f = this.clear(this.focus, aim(yaw + a, tilt), this.reach); want = Math.min(want, f + (this.reach - f) * w); }
    want = Math.max(want, 1.1);
    if (cut) this.cur = want;
    else if (want < this.cur - 0.01) { [this.cur, this.curV] = spring(this.cur, this.curV, want, hard < this.cur ? 14 : 9, dt); this.hold = 0.3; } // in quickly when something is in the way
    else if ((this.hold -= dt) <= 0) [this.cur, this.curV] = spring(this.cur, this.curV, want, 4, dt); else [this.cur, this.curV] = spring(this.cur, this.curV, this.cur, 12, dt);
    if (floor && hard < this.reach) this.cur = Math.min(this.cur, Math.max(1.1, hard)); // never look at a floor from below

    aim(yaw, tilt); this.cam.position.copy(this.focus).addScaledVector(_d, this.cur);
    if (this.cur < 2.6) this.cam.position.y += (2.6 - this.cur) * 0.3; // peek over the leaves when squeezed in close
    this.cam.lookAt(this.focus);

    const tall = clamp((1.25 - this.cam.aspect) * 26, 0, 20), fov = 62 + tall + clamp((speed - 7) * 1.1, 0, 10);
    if (Math.abs(fov - this.cam.fov) > 0.02) { this.cam.fov = cut ? 62 + tall : damp(this.cam.fov, fov, 3.5, dt); this.cam.updateProjectionMatrix(); }
  }

  /** Free distance from p along unit dir, up to max. Marches by the distance field, so it is exact and needs few steps. Leaves the last hit normal in _n. */
  private clear(p: Vector3, dir: Vector3, max: number): number {
    for (let s = 0, i = 0; i < 48; i++) {
      _p.copy(p).addScaledVector(dir, s); let m = 1e9;
      for (const c of walls) { const d = c.distance(_p, _q); if (d < m) { m = d; _n.copy(_q); } }
      const skin = Math.min(SKIN, 0.05 + s * 0.35); // the runner may be leaning on a wall
      if (m < skin) return Math.max(0, s - 0.02);
      s += Math.max(0.04, m - skin); if (s >= max) return max;
    }
    return max;
  }
  /** Courses are long and thin, arenas are about as wide as they are long. */
  private arena(world: World | null): boolean {
    if (this.framing !== 'auto') return this.framing === 'arena';
    if (!world) return false;
    if (world !== this.seen || world.colliders.length !== this.seenN) {
      this.seen = world; this.seenN = world.colliders.length; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const c of world.colliders) if (!c.sensor) { x0 = Math.min(x0, c.min.x); x1 = Math.max(x1, c.max.x); z0 = Math.min(z0, c.min.z); z1 = Math.max(z1, c.max.z); }
      const w = x1 - x0, d = z1 - z0; this.open = Math.max(w, d) < 80 && Math.max(w, d) < Math.min(w, d) * 1.7;
    }
    return this.open;
  }
}
const _q = new Vector3();
function aim(yaw: number, pitch: number) { const c = Math.cos(pitch); return _d.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c); }
/** Exponential follow of a target that moved steadily from t0 to t1 during dt. Unlike a plain lerp the lag does not change with frame time, so no judder. */
function trail(x: number, t0: number, t1: number, k: number, dt: number) { const v = (t1 - t0) / dt, e = Math.exp(-k * dt); return t1 - v / k + (x - t0 + v / k) * e; }
/** Critically damped spring: starts and stops softly, never overshoots, and is exact for any dt. */
function spring(x: number, v: number, to: number, w: number, dt: number): [number, number] { const d = x - to, j = v + w * d, e = Math.exp(-w * dt); return [to + (d + j * dt) * e, (v - w * j * dt) * e]; }
const slim = (c: Collider) => { const s = c.shape; return s.type === 'box' ? s.hx < 0.35 && s.hz < 0.35 : s.type === 'cylinder' || s.type === 'capsule' ? s.r < 0.35 : s.r < 0.35; };
