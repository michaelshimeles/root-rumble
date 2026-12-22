import { Vector3 } from 'three';
import { clamp, wrapAngle } from '../core/rng';
import { STEP } from '../game/round';
import { TUNE, type Character, type Input, type Mode } from '../physics/character';
import { SURFACES, type Collider } from '../physics/collider';
import type { Level } from '../kit/level';
import { JUMP_HELD, NO_WISH, wishPush, wishYaw, type CharState, type GroundIndex } from './protocol';

/** Guesses are trusted this long, then the ghost eases to a stop over FADE. Seconds. */
const TRUST = 0.33, FADE = 0.25, FAR = 5;
/** How quickly a wrong guess is blended out, 1/s. */
const BLEND = { max: 24, min: 8.5, speed: 17 };
/**
 * How far a ghost may sink into the local player: World.bump moves the player back by half of that every step. HOLD just balances
 * a player who pushes, SHOVE moves one who does not at the usual speed.
 */
const HOLD = 0.065, PUSH = 0.15, SHOVE = 4.6;
const R = TUNE.radius, D = R * 2, H = TUNE.height, UP = TUNE.groundNormal;
const _c = new Vector3(), _n = new Vector3(), _a = new Vector3();
const near: Collider[] = [];
const solid = (c: Collider) => c.enabled && !c.sensor;
const harmful = (c: Collider) => c.knock > 0;
/** Same curve as a jump in character.ts. */
const arcGravity = (vy: number) => (vy > 2.2 ? 1.01 : vy > -2.2 ? 0.75 : vy > -11.5 ? 1.45 : 1);

/** The round a ghost lives in. */
export interface Host { tick: number; level: Level; G: GroundIndex; me: Character | null; inputs: Map<number, Input> }

/**
 * Somebody simulated elsewhere. Each report is played forward to the present with the same rules of motion and against the
 * real level, so a ghost lands on floors, stops at walls and rides platforms. What the next report corrects is blended out.
 */
export class Ghost {
  /** when the owner was there, and when the server said so, in ticks */
  tick = -1; seen = -1;
  private pos = new Vector3(); /** relative to `on` */ private vel = new Vector3(); private on: Collider | null = null; private floor: Collider | null = null;
  private mode: Mode = 'run'; private modeT = 0; private grounded = true; private fluttering = false; private flutterLeft = TUNE.flutterTime; private arc = false; private yaw = 0; private edge = 0; private wish = NO_WISH;
  /** where the report put it */ private said = new Vector3(); /** it pushes against something and gets nowhere */ private blocked = false;
  private err = new Vector3(); private errV = new Vector3(); private rate = BLEND.max;
  /** I tackled it here: show that until the owner's word on it can have come back */
  private heldUntil = -1; private knockedAt = -999; private stunAt = -999; private upAt = -999; private landAt = -999;
  constructor(public c: Character, public s: CharState, private host: Host) {}
  private get w() { return this.host.level.world; }
  /** the local player, if this is somebody else and there is a body to run into */
  private get me() { const m = this.host.me; return m && m !== this.c && m.active && !m.remote ? m : null; }

  /** How far the last report is from p. */
  shownFrom(p: Vector3) { const s = this.s, on = s.on >= 0 ? this.host.G.get(s.on) : undefined; _a.set(s.x, s.y, s.z); if (on) _a.applyQuaternion(on.quat).add(on.pos); return _a.distanceTo(p); }
  /** A newer report arrived. */
  receive(s: CharState, seen: number) {
    const w = this.w, now = this.host.tick, c = this.c, old = this.s, first = this.seen < 0, at = seen - Math.min(s.age, 40), was = c.active, gap = (at - this.tick) * STEP; this.seen = seen;
    if (!c.finished || s.active) c.active = s.active && !c.eliminated;
    this.s = s; this.tick = at; const fresh = first || !was || !c.active;
    if (!first) { if (c.active && !was) w.emit('respawn', c, 1); else if (!c.active && was && !c.finished && !c.eliminated) w.emit('fall', c, 1); }
    if (!c.active) return;
    if (!fresh) this.announce(old, s, gap);
    if (this.heldUntil >= now && s.mode !== 'stun' && s.mode !== 'plant' && !fresh) return; this.heldUntil = -1;
    const wasUp = !this.grounded, fall = this.vel.y; this.adopt(old, s, fresh, gap); this.run(clamp(now - at, 0, 60) * STEP, 0, false);
    if (fresh) { c.pos.copy(this.pos); c.prev.copy(c.pos); c.yaw = c.prevYaw = this.yaw; this.err.set(0, 0, 0); this.errV.set(0, 0, 0); this.show(); return; }
    if (wasUp && this.grounded) this.land(fall);
    // stay where we were shown, and keep moving as shown, except where that would carry us further off
    this.err.copy(c.pos).sub(this.pos); this.worldVel(_a); this.errV.copy(c.pos).sub(c.prev).divideScalar(STEP).sub(_a);
    const far = this.err.length(); this.rate = clamp(BLEND.speed / Math.max(far, 0.01), BLEND.min, BLEND.max); if (far > FAR) { this.err.set(0, 0, 0); this.errV.set(0, 0, 0); return; }
    const out = far > 1e-4 ? this.errV.dot(this.err) / far : 0; if (out > 0) this.errV.addScaledVector(this.err, -out / far); this.errV.clampLength(0, 8);
  }
  /** Take over a report as the state to guess from. */
  private adopt(old: CharState, s: CharState, fresh: boolean, gap: number) {
    const on = s.on >= 0 ? this.host.G.get(s.on) ?? null : null, p = this.pos; this.on = on; this.floor = on; p.set(s.x, s.y, s.z); if (on) p.applyQuaternion(on.quat).add(on.pos); this.said.copy(p);
    this.vel.set(s.vx, s.vy, s.vz); this.mode = s.mode; this.modeT = s.mode === 'run' ? 0 : s.modeT; this.grounded = s.grounded; this.yaw = s.yaw; this.edge = 0; this.wish = s.wish;
    if (s.grounded) { this.flutterLeft = TUNE.flutterTime; this.arc = false; } else {
      if (fresh || old.grounded || s.vy > old.vy + 2) { this.arc = s.mode === 'run' && s.vy < 12; this.flutterLeft = TUNE.flutterTime; }
      if (s.fluttering) this.flutterLeft = Math.max(0, this.flutterLeft - (old.fluttering ? gap : gap / 2));
    }
    this.fluttering = s.fluttering;
    // pushing hard and getting nowhere for two reports: something is in the way, so do not guess it will take off
    const stuck = this.blocked; this.blocked = false; const push = s.mode === 'run' && s.grounded && old.grounded && !fresh && !(s.wish & NO_WISH) ? wishPush(s.wish) : 0; if (push > 0.3 && !(old.wish & NO_WISH) && wishPush(old.wish) > 0.3) {
      const y = wishYaw(s.wish), y0 = wishYaw(old.wish), lim = 0.45 * TUNE.run * push; if (-(s.vx * Math.sin(y) + s.vz * Math.cos(y)) < lim && -(old.vx * Math.sin(y0) + old.vz * Math.cos(y0)) < lim && Math.cos(y - y0) > 0.8 && (gap > 0.03 || stuck)) this.blocked = true;
      // its speed is what is left after each shove, so go by the ground it really covered
      if (this.blocked && s.on === old.on && gap > 0.01) { const k = 1 / gap; this.vel.x = (s.x - old.x) * k; this.vel.z = (s.z - old.z) * k; }
    }
  }
  /** One tick later. */
  step() {
    const c = this.c, now = this.host.tick; c.prev.copy(c.pos); c.prevYaw = c.yaw; if (!c.active || this.seen < 0) return;
    if (this.heldUntil >= 0 && now > this.heldUntil) { this.heldUntil = -1; const up = !this.grounded; this.back(); if (up && this.grounded) this.land(-6); }
    const wasUp = !this.grounded, fall = this.vel.y;
    if (this.on && this.on.reach > 0) { this.on.carry(this.pos); this.yaw = wrapAngle(this.yaw + this.on.angVel.y * STEP); c.yaw = wrapAngle(c.yaw + this.on.angVel.y * STEP); }
    if (now > this.tick) this.run(STEP, (now - this.tick - 1) * STEP, true);
    if (wasUp && this.grounded) this.land(fall);
    // critically damped: no kink when a correction starts, no overshoot when it ends
    const e = this.err, v = this.errV, r = this.rate, k = Math.exp(-r * STEP); _a.copy(v).addScaledVector(e, r).multiplyScalar(STEP); v.addScaledVector(_a, -r).multiplyScalar(k); e.add(_a).multiplyScalar(k);
    c.pos.copy(this.pos).add(e); const me = this.me; if (me) this.yieldTo(me, c.pos, c.prev, null); this.fit(c.pos);
    if (c.pos.distanceToSquared(c.prev) > 9) c.prev.copy(c.pos);
    c.yaw = wrapAngle(c.yaw + wrapAngle(this.yaw - c.yaw) * (1 - Math.exp(-20 * STEP))); this.show();
  }
  /** The tackle was not confirmed: return to what the owner says. */
  private back() { this.err.copy(this.c.pos); this.adopt(this.s, this.s, false, 0); this.run(clamp(this.host.tick - this.tick, 0, 60) * STEP, 0, false); this.err.sub(this.pos); this.errV.set(0, 0, 0); if (this.err.length() > FAR) this.err.set(0, 0, 0); }
  /** My dive connected on this screen: knock it over right away. The owner may still shrug it off. */
  knock(nx: number, nz: number) {
    const now = this.host.tick; if (now - this.stunAt < 60) return; // still dizzy from the last one, so immune
    const wait = clamp(2 * (now - this.tick) + 8, 10, 45); this.heldUntil = now + wait; this.knockedAt = now; this.w.emit('bonk', this.c, 7);
    this.mode = 'stun'; this.modeT = 0; this.stunAt = now; this.vel.set(nx * 5, 4, nz * 5); this.on = this.floor = null; this.grounded = this.fluttering = this.arc = false; this.pos.copy(this.c.pos); this.err.set(0, 0, 0); this.errV.set(0, 0, 0); this.show();
  }
  /** Sounds and effects, each once: from what changed between two reports. */
  private announce(a: CharState, s: CharState, gap: number) {
    const c = this.c, w = this.w, now = this.host.tick, again = s.mode === a.mode && s.modeT < a.modeT - 0.05;
    if (s.mode === 'stun' && (a.mode !== 'stun' || again)) { this.stunAt = this.tick; if (now - this.knockedAt > 60) w.emit('bonk', c, 9); this.knockedAt = -999; }
    else if ((s.mode === 'dive' && (a.mode !== 'dive' || again)) || (s.mode === 'slide' && a.mode !== 'dive' && a.mode !== 'slide')) w.emit('dive', c, 1);
    if (s.mode === 'plant' && a.mode !== 'plant') w.emit('plant', c, 1); else if (a.mode === 'plant' && s.mode !== 'plant') w.emit('unplant', c, 1);
    if (s.mode !== 'run' || s.grounded) return;
    let lift = s.vy; if (a.grounded) { const on = a.on >= 0 ? this.host.G.get(a.on) : undefined; if (on) lift -= clamp(on.pointVelocity(c.pos, _n).y, 0, 8); }
    // flying upward though it stood, or faster upward than gravity allows
    if (a.grounded ? lift > 2 || (gap > 0.15 && s.y - a.y > 0.5 && a.on < 0) : s.vy > 1 && s.vy > a.vy + 1.5) { if (now - this.upAt > 12 || s.vy > 13) w.emit(s.vy + 25 * Math.min(gap, 0.05) > 13.2 ? 'bounce' : 'jump', c, s.vy); this.upAt = now; this.landAt = -999; }
  }
  private land(vy: number) { const now = this.host.tick; if (this.c.airT > 0.12 && vy < -3 && now - this.landAt > 15 && this.mode !== 'dive') this.w.emit('land', this.c, clamp(-vy, 3, 20)); this.landAt = now; }

  /** World velocity of the guess. */
  private worldVel(out: Vector3) { out.copy(this.vel); if (this.on && this.on.reach > 0) out.add(this.on.pointVelocity(this.pos, _n)); return out; }
  /** Copy what physics and animation read. */
  private show() {
    const c = this.c, s = this.s; this.worldVel(c.vel); if (c.mode !== this.mode) c.setMode(this.mode); c.modeT = this.modeT; c.plantLeft = s.plant; c.fluttering = this.fluttering; c.airT = this.grounded ? 0 : c.airT + STEP;
    c.grounded = this.grounded; c.ground = this.grounded ? this.floor : null; c.gait = Math.hypot(this.vel.x, this.vel.z) / TUNE.run;
  }

  // ---------- motion, a light version of Character.step
  /** Play `t` seconds of its own motion, `age` seconds after the report. */
  private run(t: number, age: number, live: boolean) {
    if (t <= 0) { if (this.grounded && !this.floor) this.follow(0); return; }
    this.w.gather(this.pos, Math.max(8, this.vel.length()) * Math.min(t, TRUST + FADE) + 0.6, near);
    while (t > 1e-6) {
      const left = clamp(1 - (age - TRUST) / FADE, 0, 1); if (left === 0 && (this.grounded || age > 1.2)) return;
      const h = Math.min(t, live ? STEP : STEP * 2, 0.4 / Math.max(1, this.vel.length())); this.slice(h, left); t -= h; age += h;
    }
  }
  private slice(h: number, k: number) {
    const v = this.vel, T = TUNE, surf = this.floor && this.grounded ? this.floor.surface : SURFACES.normal; this.modeT += h;
    if (this.mode === 'stun') { if (this.modeT > (this.grounded ? 0.6 : 0.72)) this.become('run'); }
    else if (this.mode === 'dive') { if (this.grounded && this.modeT > 0.12) this.become('slide'); else if (this.modeT > 1.6) this.become('run'); }
    else if (this.mode === 'slide' && this.modeT > T.diveSlide) this.become('run');
    const me = this.me, soft = this.blocked && !!me && this.leans(me) === 1, known = this.mode === 'run' && !(this.wish & NO_WISH) && (!this.blocked || soft), push = known ? wishPush(this.wish) : 0, moving = push > 0; let sp = Math.hypot(v.x, v.z), wx = 0, wz = 0;
    if (moving) { const y = wishYaw(this.wish); wx = -Math.sin(y); wz = -Math.cos(y); if (sp > 1 && v.x * wx + v.z * wz > sp * 0.992) { wx = v.x / sp; wz = v.z / sp; } this.yaw = wrapAngle(this.yaw + wrapAngle(y - this.yaw) * (1 - Math.exp(-(this.grounded ? T.turn : T.turn * 0.7) * h))); }
    const belt = this.grounded ? surf.belt : null; if (belt) { v.x -= belt.x; v.z -= belt.z; sp = Math.hypot(v.x, v.z); }
    if (this.grounded) {
      const drive = this.blocked ? SHOVE : T.run * surf.speed * push, tx = wx * drive, tz = wz * drive, off = Math.hypot(tx - v.x, tz - v.z); let a = 0;
      if (this.mode === 'run') { if (known) { a = moving ? Math.min(T.accel, 20 + 14 * off) : Math.min(T.brake, 16 + 10 * off); if (moving && sp > drive && v.x * wx + v.z * wz > sp * 0.7) a = Math.min(a, 34); a = (62 + (a - 62) * Math.min(1, surf.grip)) * surf.grip; } }
      else a = this.mode === 'plant' ? 140 : (this.mode === 'slide' ? 14 : 20) * surf.grip;
      const q = off <= a * h || off < 1e-6 ? 1 : (a * h) / off; if (a) { v.x += (tx - v.x) * q; v.z += (tz - v.z) * q; }
    } else {
      if (known) { const top = Math.max(T.run, sp - T.airBrake * h), tx = wx * top * push, tz = wz * top * push, off = Math.hypot(tx - v.x, tz - v.z), a = moving ? T.airAccel + clamp(off - 8, 0, 8) : T.airBrake * (this.arc ? 1.6 : 1), q = off <= a * h || off < 1e-6 ? 1 : (a * h) / off; v.x += (tx - v.x) * q; v.z += (tz - v.z) * q; }
      this.fluttering = this.mode === 'run' && v.y < 0 && this.flutterLeft > 0 && (this.wish & JUMP_HELD) > 0;
      if (this.fluttering) { this.flutterLeft -= h; v.y = Math.max(v.y - T.gravity * 0.25 * h, -T.flutterFall); } else if (this.edge > 0) this.edge -= h; else v.y = Math.max(-T.maxFall, v.y - T.gravity * (this.arc ? arcGravity(v.y) : 1) * h);
    }
    if (belt) { v.x += belt.x; v.z += belt.z; }
    const p = this.pos; p.x += v.x * h * k; p.z += v.z * h * k; if (!this.grounded) p.y += v.y * h;
    if (me) this.yieldTo(me, p, this.c.pos, v); this.walls();
    if (this.grounded) this.follow(Math.hypot(v.x, v.z) * h); else this.touchdown();
  }
  private become(m: Mode) { if (m === 'run') { this.wish = NO_WISH; } this.mode = m; this.modeT = 0; }
  /** Keep to the floor, or step off its edge. */
  private follow(moved: number) {
    const p = this.pos; let best = TUNE.snap + moved, hit: Collider | null = null; _c.set(p.x, p.y + R, p.z);
    for (const c of near.length ? near : (this.w.gather(p, 0.6, near), near)) { if (!solid(c)) continue; const d = c.distance(_c, _n); if (d < -0.5 || _n.y < 0.25) continue; const gap = (d - R) / Math.max(_n.y, 0.5); if (_n.y < UP && gap > -0.02) continue; if (gap < best) { best = gap; hit = c; } }
    if (hit) { p.y -= best; this.stand(hit); return; }
    this.worldVel(this.vel); this.on = this.floor = null; this.grounded = false; this.vel.y = 0; this.edge = 0.12; this.arc = false; // most people jump here, so do not drop at once
  }
  private stand(c: Collider) { this.floor = c; const on = c.dynamic ? c : null; if (on === this.on) return; this.worldVel(this.vel); this.on = on; if (on && on.reach > 0) this.vel.sub(on.pointVelocity(this.pos, _n)); }
  private touchdown() {
    if (this.vel.y > 1) return; const p = this.pos; let pen = 0, hit: Collider | null = null; _c.set(p.x, p.y + R, p.z);
    for (const c of near) { if (!solid(c) || (harmful(c) && c !== this.floor)) continue; const d = c.distance(_c, _n); if (_n.y > UP && d > -0.7 && (R - d) / _n.y > pen) { pen = (R - d) / _n.y; hit = c; } }
    if (!hit) return; p.y += pen;
    if (hit.surface.bounce > 0) { this.vel.y = hit.surface.bounce; this.arc = false; this.flutterLeft = TUNE.flutterTime; if (this.mode !== 'stun') this.become('run'); return; }
    this.vel.y = 0; this.grounded = true; this.fluttering = this.arc = false; this.flutterLeft = TUNE.flutterTime; this.stand(hit); this.vel.y = 0;
  }
  private walls() {
    const p = this.pos, v = this.vel;
    for (let i = 0; i < 2; i++) for (const c of near) {
      if (!solid(c) || harmful(c)) continue;
      _c.set(p.x, p.y + (i ? H - R : R), p.z); const d = c.distance(_c, _n); if (d >= R || d < -0.5 || Math.abs(_n.y) > (this.grounded && !i ? 0.25 : UP)) continue;
      const l = Math.hypot(_n.x, _n.z); if (l < 0.1) continue; const x = _n.x / l, z = _n.z / l; p.x += (x * (R - d)) / l; p.z += (z * (R - d)) / l;
      const into = v.x * x + v.z * z; if (into < 0) { v.x -= x * into; v.z -= z * into; }
    }
  }
  /** 0 = not leaning on the local player, 1 = leaning and they do not push back, 2 = both push */
  private leans(me: Character): 0 | 1 | 2 {
    if (this.mode !== 'run' || this.wish & NO_WISH || wishPush(this.wish) < 0.3) return 0; const x = me.pos.x - this.said.x, z = me.pos.z - this.said.z, d = Math.hypot(x, z), y = wishYaw(this.wish), i = this.host.inputs.get(me.id);
    if (d > 3 || Math.abs(me.pos.y - this.said.y) > H * 0.68 || -(x * Math.sin(y) + z * Math.cos(y)) < d * 0.7) return 0; return i && i.mx * x + i.mz * z < -0.3 * d ? 2 : 1;
  }
  /**
   * Neither a guess nor blending may run through the local player: p stays on the side of them where the ghost was last shown (q).
   * Two people who start to push at the same moment overlap in truth before either can know. Then each is eased back on their own
   * screen, slowly, because the other's answer takes a round trip and a hasty correction would swing to and fro.
   */
  private yieldTo(me: Character, p: Vector3, q: Vector3, v: Vector3 | null) {
    const m = me.pos, dy = p.y - m.y; if (Math.abs(dy) > H || this.mode === 'dive' || this.mode === 'slide' || this.mode === 'stun') return;
    const flat = Math.hypot(p.x - m.x, p.z - m.z); if (dy > H * 0.68) { if (v && flat < D && !this.grounded && v.y < 0) { p.y = m.y + H; v.y = 0; } return; } if (dy < -H * 0.68) return; // on my head: its owner will say where it hops
    let x = q.x - m.x, z = q.z - m.z, d = Math.hypot(x, z); if (d < 0.05 || d > 2.5 || Math.abs(q.y - m.y) > H * 0.68) { if (flat < 0.05) return; x = p.x - m.x; z = p.z - m.z; d = flat; } x /= d; z /= d;
    const along = (p.x - m.x) * x + (p.z - m.z) * z, aside = Math.abs((p.x - m.x) * z - (p.z - m.z) * x), l = this.leans(me), over = D - ((this.said.x - m.x) * x + (this.said.z - m.z) * z); if (aside >= D || over > (l ? 3 : D + 0.5)) return;
    const min = Math.sqrt(D * D - aside * aside) - (me.mode === 'plant' ? 0 : l === 1 ? PUSH : HOLD + clamp(over * 0.14, 0, 0.2)); if (along >= min) return;
    p.x += x * (min - along); p.z += z * (min - along); if (!v) return; const into = v.x * x + v.z * z - Math.min(0, me.vel.x * x + me.vel.z * z); if (into < 0) { v.x -= x * into; v.z -= z * into; } // it may follow, not be carried along
  }
  /** Blending must not push the shown body through the floor or a wall, nor leave it hovering. */
  private fit(p: Vector3) {
    this.w.gather(p, 0.3, near); let gap = 0.3;
    for (let i = 0; i < 2; i++) for (const c of near) {
      if (!solid(c) || harmful(c)) continue; _c.set(p.x, p.y + (i ? H - R : R), p.z); const d = c.distance(_c, _n); if (d < -0.6) continue;
      if (_n.y > UP) { if (i) continue; const g = (d - R) / _n.y; if (g < 0) { p.y -= g; gap = 0; } else if (g < gap) gap = g; } else if (d < R && Math.abs(_n.y) < 0.25) p.addScaledVector(_n, R - d);
    }
    if (this.grounded && gap > 0.005 && gap < 0.3 && this.err.y < 0.35) p.y -= gap;
  }
}
