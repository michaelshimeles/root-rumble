import { Vector3 } from 'three';
import type { Collider, Surface } from './collider';
import type { World } from './world';
import { clamp, wrapAngle } from '../core/rng';

/** World-space intent. (mx,mz) length <= 1. Buttons are HELD states; edges are detected here. */
export interface Input { mx: number; mz: number; jump: boolean; dive: boolean; plant: boolean }
export const noInput = (): Input => ({ mx: 0, mz: 0, jump: false, dive: false, plant: false });

export const TUNE = {
  radius: 0.45, height: 1.4,
  run: 8, gravity: 30, jump: 11.5, jumpCut: 0.5,
  /** peak rates; they ease off near the target speed so starts are snappy and stops are soft */
  accel: 110, brake: 80, airAccel: 28, airBrake: 5, turn: 16,
  coyote: 0.1, buffer: 0.13,
  /** leaf-copter: hold jump while falling */
  flutterTime: 0.5, flutterFall: 1.3,
  diveSpeed: 12, diveUp: 4.6, diveSlide: 0.4, diveCooldown: 0.35,
  /** plant: hold to root into the ground and shrug off hits */
  plantMax: 1.2, plantRegen: 0.3,
  groundNormal: 0.62, snap: 0.3, maxFall: 32,
  /** kerbs up to this high are walked over */
  step: 0.32,
  /** seconds of wind acceleration that turn into drift on the ground, and the most it can drift you */
  windDrift: 0.12, windMax: 5,
  /** fastest a moving solid can shove you, m/s */
  shoveMax: 9,
};
export type Mode = 'run' | 'dive' | 'slide' | 'stun' | 'plant';

const _n = new Vector3(), _bn = new Vector3(), _p = new Vector3(), _q = new Vector3(), _sv = new Vector3(), _gv = new Vector3();
const _start = new Vector3(), _pushN = new Vector3(), _zero = new Vector3(), _sum = new Vector3();
/** scratch, valid only inside one step() */
const near: Collider[] = [], solids: Collider[] = [], sensors: Collider[] = [];
const hit: Collider[] = [], hitN: Vector3[] = [];
let hits = 0;

export class Character {
  pos = new Vector3();
  prev = new Vector3();
  vel = new Vector3();
  yaw = 0; prevYaw = 0;
  mode: Mode = 'run';
  modeT = 0;
  grounded = false;
  ground: Collider | null = null;
  groundN = new Vector3(0, 1, 0);
  airT = 0;
  flutterLeft = TUNE.flutterTime;
  fluttering = false;
  plantLeft = TUNE.plantMax;
  invuln = 0;
  /** body speed relative to the ground, 0..~1.5 of run speed. For animation. */
  gait = 0;
  // round bookkeeping
  isBot = true;
  active = true; // false = finished, eliminated, or waiting to respawn; skipped by physics
  finished = false; eliminated = false;
  checkpoint = -1; respawnT = 0; score = 0; place = 0; falls = 0;
  /** set by the network layer; physics leaves these alone */
  remote = false;
  /** remote only: its owner says it fell out of a survival round */
  lost = false;

  private coyote = 0; private buffer = 0; private diveBuf = 0; private stunFor = 0; private diveCd = 0;
  private wasJump = false; private wasDive = false; private jumped = false; private plantLock = false;
  /** on a jump arc (own gravity curve) rather than launched, knocked or walked off */
  private arc = false;
  /** velocity of whatever carries us. On the ground vel includes it; in the air it is the momentum we took along. */
  private frame = new Vector3();
  /** wind since the last step, m/s */
  private gust = new Vector3();
  private vyOut = 0;
  /** heads bounced off since we last touched the ground */ private hops = 0;
  /** >0: just left the ground on purpose, do not stick to it */
  private noGround = 0;
  private lastJump = 1;
  /** solid we are caught in, and the way out */
  private pinned: Collider | null = null; private pinDir = new Vector3();
  /** how far other characters pushed us after the last step */
  private jostle = 0;

  constructor(public id: number, public name: string) {}

  reset(p: Vector3, yaw: number) {
    this.pos.copy(p); this.prev.copy(p); this.vel.set(0, 0, 0); this.yaw = this.prevYaw = yaw;
    this.mode = 'run'; this.modeT = 0; this.grounded = false; this.ground = null; this.groundN.set(0, 1, 0); this.airT = 0;
    this.invuln = 0.8; this.flutterLeft = TUNE.flutterTime; this.plantLeft = TUNE.plantMax; this.fluttering = false; this.gait = 0;
    this.coyote = this.buffer = this.diveBuf = this.diveCd = this.stunFor = this.noGround = this.vyOut = this.jostle = 0; this.lastJump = 1;
    this.jumped = this.arc = this.plantLock = false; this.frame.set(0, 0, 0); this.gust.set(0, 0, 0); this.pinned = null; this.hops = 0;
  }
  setMode(m: Mode) { this.mode = m; this.modeT = 0; }

  /** Launch: bounce pads, toasters, geysers. Keeps horizontal speed unless given. */
  launch(world: World, vy: number, vx?: number, vz?: number, kind: 'bounce' | 'launch' = 'bounce') {
    this.vel.y = vy; if (vx !== undefined) this.vel.x = vx; if (vz !== undefined) this.vel.z = vz;
    this.leaveGround(); this.buffer = 0; this.jumped = this.arc = false; this.frame.set(0, 0, 0); this.flutterLeft = TUNE.flutterTime; this.hops = 0;
    if (this.mode !== 'stun') this.setMode('run');
    world.emit(kind, this, vy);
  }
  /** Bounce off somebody's head. Weaker each time and then not at all until we touch something solid: two people in the air, each on the other's head, would never come down. */
  hop(): boolean { if (this.hops >= 3) return false; this.vel.y = 7.5 - this.hops * 2; if (!this.hops) this.flutterLeft = TUNE.flutterTime; this.hops++; this.noGround = 0.05; this.jumped = false; this.arc = false; return true; }
  /** Continuous force (wind, water). Planting resists most of it. */
  push(ax: number, ay: number, az: number, dt: number) {
    const k = (this.mode === 'plant' ? 0.06 : 1) * dt;
    this.vel.x += ax * k; this.vel.y += ay * k; this.vel.z += az * k;
    this.gust.x += ax * k; this.gust.y += ay * k; this.gust.z += az * k;
  }
  /** Get whacked. dir is horizontal. Returns false if shrugged off. */
  bonk(world: World, dx: number, dz: number, power: number, up: number): boolean {
    if (this.invuln > 0) return false;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.05) { dx = Math.sin(this.yaw); dz = Math.cos(this.yaw); } else { dx /= len; dz /= len; }
    if (this.mode === 'plant') { this.invuln = 0.35; world.emit('block', this, power); return false; }
    this.vel.set(dx * power, up, dz * power);
    this.leaveGround(); this.fluttering = this.jumped = this.arc = false; this.frame.set(0, 0, 0); this.buffer = this.diveBuf = 0;
    this.setMode('stun'); this.stunFor = clamp(0.3 + power * 0.04, 0.45, 0.95);
    this.invuln = this.stunFor + 0.45;
    world.emit('bonk', this, power);
    return true;
  }

  step(world: World, inp: Input, dt: number) {
    const T = TUNE, v = this.vel, fr = this.frame;
    this.prev.copy(this.pos); this.prevYaw = this.yaw;
    this.modeT += dt; this.invuln -= dt; this.diveCd -= dt; this.noGround -= dt;

    // --- buttons. A press made while busy waits longer, so it fires the moment control returns.
    const jumpEdge = inp.jump && !this.wasJump, diveEdge = inp.dive && !this.wasDive;
    this.wasJump = inp.jump; this.wasDive = inp.dive;
    const busy = this.mode !== 'run' && this.mode !== 'plant';
    this.buffer = jumpEdge ? (busy ? 0.3 : T.buffer) : this.buffer - dt;
    this.diveBuf = diveEdge ? (busy || this.diveCd > 0 ? 0.5 : T.buffer) : this.diveBuf - dt; // longer than the cooldown, or a press during a slide would run out just before it could fire
    if (!inp.plant) this.plantLock = false;

    // --- what are we standing on
    if (this.grounded && (!this.ground || !this.ground.enabled)) { this.grounded = false; this.ground = null; fr.y = 0; }
    // something outside threw us upward: a level writing vel, or an updraft stronger than gravity
    if (this.grounded && (v.y - this.gust.y - this.vyOut > 3 || this.gust.y > T.gravity * dt)) { this.leaveGround(); fr.y = 0; }
    // the floor dropped away faster than we could follow (riding a slammer)
    if (this.grounded && this.ground!.reach > 0 && this.ground!.vel.y < -17) { this.leaveGround(); fr.y = 0; v.y = Math.max(v.y, -4); }
    this.coyote = this.grounded ? T.coyote : this.coyote - dt;
    let g = this.grounded ? this.ground : null;
    const surf: Surface | null = g ? g.surface : null;
    // horizontal velocity relative to the carrier. Wind was added to vel by push(); on the ground it becomes drift instead.
    let rx = v.x - fr.x, rz = v.z - fr.z;
    if (g) {
      this.lastJump = surf!.jump;
      rx -= this.gust.x; rz -= this.gust.z;
      this.groundVelocity(g, _gv);
      // eased, so taking off from a shaking plate does not inherit one shake
      const k = 1 - Math.exp(-22 * dt);
      fr.x += (_gv.x - fr.x) * k; fr.y += (_gv.y - fr.y) * k; fr.z += (_gv.z - fr.z) * k;
      this.yaw = wrapAngle(this.yaw + g.angVel.y * dt);
    } else { const k = Math.exp(-0.7 * dt); rx += fr.x * (1 - k); rz += fr.z * (1 - k); fr.x *= k; fr.z *= k; }

    let mx = inp.mx, mz = inp.mz;
    const ml = Math.sqrt(mx * mx + mz * mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const moving = ml > 0.08;

    // --- modes
    if (this.mode === 'stun') {
      // knocked off an edge you get control back in the air, early enough to flutter home
      if (this.modeT > this.stunFor + (g ? 0 : 0.12) || (g && this.buffer > 0 && this.modeT > this.stunFor * 0.6)) this.setMode('run');
    } else if (this.mode === 'dive') {
      if (g && this.modeT > 0.12) { this.setMode('slide'); world.emit('land', this, 6); } else if (this.modeT > 1.6) this.setMode('run');
    } else if (this.mode === 'slide' && this.modeT > T.diveSlide) { this.setMode('run'); this.diveCd = T.diveCooldown; }
    if (this.mode === 'run' && inp.plant && !this.plantLock && g && this.plantLeft > 0.25) { this.setMode('plant'); world.emit('plant', this, 1); }
    if (this.mode === 'plant') {
      this.plantLeft -= dt;
      if (!inp.plant || this.plantLeft <= 0 || !g) { this.plantLock = inp.plant; this.setMode('run'); world.emit('unplant', this, 1); }
    } else this.plantLeft = Math.min(T.plantMax, this.plantLeft + T.plantRegen * dt);

    // --- facing
    if (moving && (this.mode === 'run' || this.mode === 'slide')) {
      const d = wrapAngle(Math.atan2(-mx, -mz) - this.yaw), k = this.mode === 'slide' ? 3 : g ? T.turn : T.turn * 0.7;
      this.yaw = wrapAngle(this.yaw + d * (1 - Math.exp(-k * dt)));
    }
    // --- dive
    if (this.diveBuf > 0 && (this.mode === 'run' || this.mode === 'plant') && this.diveCd <= 0) {
      if (moving) this.yaw = Math.atan2(-mx, -mz);
      rx = -Math.sin(this.yaw) * T.diveSpeed; rz = -Math.cos(this.yaw) * T.diveSpeed;
      v.y = g ? T.diveUp + clamp(fr.y, 0, 8) : Math.max(v.y, T.diveUp * 0.55);
      if (this.mode === 'plant') world.emit('unplant', this, 1);
      this.setMode('dive'); this.leaveGround(); this.jumped = this.arc = false; this.diveBuf = 0; g = null; fr.y = 0; world.emit('dive', this, 1);
    }
    // --- jump
    if (this.buffer > 0 && this.coyote > 0 && (this.mode === 'run' || this.mode === 'plant' || (this.mode === 'slide' && this.modeT > 0.18))) {
      v.y = T.jump * this.lastJump + clamp(fr.y, 0, 8);
      if (this.mode === 'plant') world.emit('unplant', this, 1);
      this.setMode('run'); this.leaveGround(); this.jumped = this.arc = true; g = null; fr.y = 0; world.emit('jump', this, 1);
    }
    if (this.jumped && !inp.jump && v.y > 0) { v.y *= 1 - (1 - T.jumpCut) * clamp(v.y / 4, 0, 1); this.jumped = false; }

    // --- horizontal
    let dy = 0; // vertical speed of our own motion while on the ground
    const sp = Math.sqrt(rx * rx + rz * rz);
    if (g) {
      const drive = this.mode === 'run' ? T.run * surf!.speed : 0, grip = surf!.grip;
      let tx = mx * drive, tz = mz * drive, a: number;
      const wx = this.gust.x / dt * T.windDrift, wz = this.gust.z / dt * T.windDrift, w = Math.sqrt(wx * wx + wz * wz), wk = w > T.windMax ? T.windMax / w : 1;
      tx += wx * wk; tz += wz * wk;
      const off = Math.sqrt((tx - rx) ** 2 + (tz - rz) ** 2);
      if (this.mode === 'run') {
        a = moving ? Math.min(T.accel, 20 + 14 * off) : Math.min(T.brake, 16 + 10 * off);
        if (moving && sp > drive && rx * mx + rz * mz > sp * ml * 0.7) a = Math.min(a, 34); // carry extra speed out of a landing
        a = (62 + (a - 62) * Math.min(1, grip)) * grip;
      } else a = this.mode === 'plant' ? 140 : (this.mode === 'slide' ? 14 : 20) * grip;
      const k = off <= a * dt ? 1 : (a * dt) / off; rx += (tx - rx) * k; rz += (tz - rz) * k;
      if (this.mode === 'slide' && moving) { const s = Math.sqrt(rx * rx + rz * rz), t = 5 * dt; rx += mx * t; rz += mz * t; const q = s / Math.max(1e-6, Math.sqrt(rx * rx + rz * rz)); rx *= q; rz *= q; }
      const n = this.groundN; dy = -(rx * n.x + rz * n.z) / n.y;
      this.gait = Math.sqrt(rx * rx + rz * rz) / T.run;
    } else {
      if (this.mode === 'run') {
        // over top speed (launched): forward input keeps the momentum, other input steers it
        const top = Math.max(T.run, sp - T.airBrake * dt), tx = moving ? mx * top : 0, tz = moving ? mz * top : 0;
        const off = Math.sqrt((tx - rx) ** 2 + (tz - rz) ** 2), a = !moving ? (this.arc ? T.airBrake * 1.6 : T.airBrake) : T.airAccel + clamp(off - 8, 0, 8);
        const k = off <= a * dt ? 1 : (a * dt) / off; rx += (tx - rx) * k; rz += (tz - rz) * k;
      } else if (this.mode === 'dive' && moving && sp > 1) { // lean the lunge, never slow it
        rx += mx * 9 * dt; rz += mz * 9 * dt; const q = sp / Math.max(1e-6, Math.sqrt(rx * rx + rz * rz)); rx *= q; rz *= q;
      }
      this.fluttering = this.mode === 'run' && inp.jump && v.y < 0 && this.flutterLeft > 0 && !(this.buffer > 0 && this.landsSoon(world));
      if (this.fluttering) {
        if (this.flutterLeft === T.flutterTime) world.emit('flutter', this, 1);
        this.flutterLeft -= dt; v.y = Math.max(v.y - T.gravity * 0.25 * dt, -T.flutterFall);
      } else v.y -= T.gravity * (this.arc ? arcGravity(v.y) : 1) * dt;
      if (v.y < -T.maxFall) v.y = -T.maxFall;
      this.gait = sp / T.run;
    }
    v.x = rx + fr.x; v.z = rz + fr.z; if (g) v.y = fr.y + dy;
    this.gust.set(0, 0, 0);

    // --- integrate + collide. Substeps cover our motion and theirs, so nothing passes through anything.
    const fallSpeed = -v.y, airborneFor = this.airT; let ownX = 0, ownY = 0, ownZ = 0;
    if (g) { ownX = rx; ownY = dy; ownZ = rz; if (surf!.belt) { ownX += surf!.belt.x; ownY += surf!.belt.y; ownZ += surf!.belt.z; } }
    const travel = (g ? Math.sqrt(ownX * ownX + ownY * ownY + ownZ * ownZ) : v.length()) * dt;
    let reach = 0; const margin = travel + 0.15 + (g ? g.reach : 0);
    world.gather(this.pos, margin, near);
    for (const c of near) if (!c.sensor && c.reach > reach) reach = c.reach;
    if (reach > 0) world.gather(this.pos, margin + Math.min(reach, 3), near); // it may push us toward things we would not have reached alone
    solids.length = sensors.length = 0; hits = 0;
    for (const c of near) (c.sensor ? sensors : solids).push(c);
    const subs = clamp(Math.ceil((travel + Math.min(reach, 3)) / 0.2), 1, 16), h = dt / subs;
    this.grounded = false; this.ground = null; this.groundN.set(0, 0, 0); let stop = false;
    for (let i = 1; i <= subs && !stop; i++) {
      const f = i / subs; _start.copy(this.pos);
      if (g) { g.carry(this.pos, (i - 1) / subs, f); this.pos.x += ownX * h; this.pos.y += ownY * h; this.pos.z += ownZ * h; } else this.pos.addScaledVector(v, h);
      if (this.pinned) this.wriggle(f, h);
      stop = this.solve(world, f, g);
      for (const c of sensors) { _p.set(this.pos.x, this.pos.y + T.radius, this.pos.z); let d = c.distanceAt(_p, f, _n); if (d >= T.radius) { _p.y = this.pos.y + T.height - T.radius; d = c.distanceAt(_p, f, _n); } if (d < T.radius) touch(c, _n); }
    }
    // --- stay glued going downhill, over crests and down with platforms
    if (!stop && g && !this.grounded && this.noGround <= 0) stop = this.stick(world, Math.min(T.snap, 0.04 + 1.35 * (Math.sqrt(ownX * ownX + ownZ * ownZ) * dt + this.jostle)));
    this.jostle = 0;

    if (this.grounded) {
      if (airborneFor > 0.12 && fallSpeed > 3 && this.mode !== 'dive') world.emit('land', this, fallSpeed);
      if (this.ground !== g) this.groundVelocity(this.ground!, fr);
      this.airT = this.hops = 0; this.jumped = this.arc = this.fluttering = false; this.flutterLeft = T.flutterTime;
      const n = this.groundN; v.y = fr.y - ((v.x - fr.x) * n.x + (v.z - fr.z) * n.z) / n.y; this.vyOut = v.y;
    } else { if (g) fr.y = 0; this.airT += dt; this.groundN.set(0, 1, 0); }
    // callbacks last: they may launch, bonk, reset or deactivate us
    const nHits = hits; for (let i = 0; i < nHits; i++) hit[i].onTouch!(this, hitN[i]);
  }

  private leaveGround() { this.grounded = false; this.ground = null; this.coyote = 0; this.airT = 0.001; this.noGround = 0.08; }

  /** Velocity a rider gets, including belts. The vertical part is bounded so nothing flings us by accident. */
  private groundVelocity(g: Collider, out: Vector3) {
    if (g.reach > 0) g.pointVelocity(this.pos, out); else out.set(0, 0, 0);
    if (g.surface.belt) out.add(g.surface.belt);
    const h = Math.sqrt(out.x * out.x + out.z * out.z), m = 12; if (h > m) { out.x *= m / h; out.z *= m / h; }
    out.y = clamp(out.y, -TUNE.maxFall, TUNE.shoveMax);
  }

  /** Push out of everything we overlap, deepest first. That order is what makes seams between flush boxes vanish. True = stop moving this step. */
  private solve(world: World, f: number, g: Collider | null): boolean {
    const R = TUNE.radius, H = TUNE.height, v = this.vel;
    let pushedBy: Collider | null = null; _pushN.set(0, 0, 0); _sum.set(0, 0, 0); let props = 0;
    for (let it = 0; it < 7; it++) {
      let pen = 1e-5, c: Collider | null = null;
      for (const k of solids) {
        if (!k.enabled || k === this.pinned) continue;
        if (k.knock > 0 && this.mode === 'plant') { if (this.invuln > 0) continue; }
        for (let s = 0; s < 2; s++) {
          _p.set(this.pos.x, this.pos.y + (s === 0 ? R : H - R), this.pos.z);
          const d = R - k.distanceAt(_p, f, _n); if (d <= 0) continue;
          if (k.knock > 0 && !(k === g && _n.y > 0.5)) {
            const into = k.reach > 0 ? k.pointVelocity(_p, _sv).dot(_n) : (_sv.set(0, 0, 0), 0);
            if (into > 1.4 || k.knockAlways) {
              if (this.invuln <= 0) {
                const power = this.aim(k, into, _n);
                if (this.bonk(world, _q.x, _q.z, power, k.knockUp)) { this.pos.copy(_start); touch(k, _n); return true; }
              }
              if (into > 1.4 || this.mode === 'plant') break; // shrugged off: it sweeps through instead of dragging us along
            } else if (this.mode === 'plant') break;
          }
          if (d > pen) { pen = d; c = k; _bn.copy(_n); }
        }
      }
      if (!c) break;
      const n = _bn, ny = n.y;
      // caught inside something that moved over us, or pinched between it and something else: slide out, do not pop
      const pinch: boolean = !!pushedBy && _pushN.dot(n) < -0.5 && (moves(c) || moves(pushedBy));
      if (pinch || (pen > 0.36 && moves(c))) {
        // only ever ignore a moving body, and not the one we stand on if there is a choice
        const o = pushedBy!, by: Collider = !pinch || !moves(o) ? c : !moves(c) || c === g || (o !== g && o.reach > c.reach) ? o : c;
        this.pinned = by; _p.set(this.pos.x, this.pos.y + H / 2, this.pos.z); by.exit(_p, pinch ? n : _zero, R, H / 2, this.pinDir);
        if (by === c || it > 0) this.pos.copy(_start); pushedBy = null; _pushN.set(0, 0, 0); continue;
      }
      pushedBy = c; _pushN.copy(n);
      if (c.reach > 0) { _p.copy(this.pos); _p.y += R; c.pointVelocity(_p, _sv); const sn = _sv.dot(n), m = TUNE.shoveMax; if (sn > m) _sv.addScaledVector(n, m - sn); } else _sv.set(0, 0, 0);
      const vn = (v.x - _sv.x) * n.x + (v.y - _sv.y) * n.y + (v.z - _sv.z) * n.z;

      if (c.surface.bounce > 0 && ny > 0.5 && vn < 0.5) { this.pos.y += pen / ny; touch(c, n); this.launch(world, c.surface.bounce); return true; }
      if (c.onTouch) touch(c, n);

      if (ny > TUNE.groundNormal || (g && ny > 0 && this.climb(c, f, n, pen))) {
        // walkable: lift straight up, so slopes and landings cost no run speed
        if (ny > TUNE.groundNormal) this.pos.y += pen / ny;
        const fall = v.y - _sv.y; if (fall < 0 && !g) {
          if (this.mode === 'stun' && fall < -7) { v.y = _sv.y - fall * 0.28; continue; } // tumble
          v.y = _sv.y;
        }
        if (this.noGround <= 0 && v.y - _sv.y < (g ? 1e9 : 2)) { if (!this.grounded || ny > this.groundN.y) { this.ground = c; if (ny > TUNE.groundNormal) this.groundN.copy(n); else this.groundN.set(0, 1, 0); } this.grounded = true; }
        continue;
      }
      if (g && ny > -0.7) { // on foot a wall is a wall: never let its slant lift us or press us into the floor
        const l = Math.sqrt(n.x * n.x + n.z * n.z); n.set(n.x / l, 0, n.z / l); this.pos.addScaledVector(n, pen / l);
        const hn = (v.x - _sv.x) * n.x + (v.z - _sv.z) * n.z; if (hn < 0) v.addScaledVector(n, -hn * this.boing(hn));
        continue;
      }
      this.pos.addScaledVector(n, pen);
      if (vn < 0) v.addScaledVector(n, -vn * (Math.abs(ny) < 0.5 ? this.boing(vn) : 1));
      if (ny > 0.15) { _sum.add(n); props++; }
    }
    // resting in a crack between two edges counts as ground, or there would be no way to jump out
    if (!this.grounded && props > 1 && this.noGround <= 0 && pushedBy && v.y < 1) { _sum.normalize(); if (_sum.y > TUNE.groundNormal) { this.grounded = true; this.ground = pushedBy; this.groundN.set(0, 1, 0); if (v.y < 0) v.y = 0; } }
    return false;
  }
  /**
   * Direction (into _q) and strength of a hit. A fast obstacle throws you at about its own speed, up to 1.5x its knock,
   * so it never has to plough through you; a spinning one also flings you outward. Uses _sv = its velocity at us.
   */
  private aim(k: Collider, into: number, n: Vector3): number {
    if (n.y < -0.6) { // from above: out from under it by the nearest side
      _p.set(this.pos.x, this.pos.y + TUNE.height / 2, this.pos.z); k.exit(_p, n, TUNE.radius, TUNE.height / 2, _q);
      if (_q.y > 0.7) _q.set(0, 0, 0); return k.knock;
    }
    _q.set(n.x + _sv.x * 0.06, 0, n.z + _sv.z * 0.06);
    if (into <= 1.4) return k.knock;
    const w = k.angVel, ww = w.lengthSq();
    if (Math.abs(w.y) > 0.3 && w.y * w.y > ww * 0.5) {
      const ox = this.pos.x - k.pos.x - (w.y * k.vel.z - w.z * k.vel.y) / ww, oz = this.pos.z - k.pos.z - (w.x * k.vel.y - w.y * k.vel.x) / ww, l = Math.sqrt(ox * ox + oz * oz), q = Math.sqrt(_q.x * _q.x + _q.z * _q.z) || 1;
      if (l > 1) { _q.x = _q.x / q + (ox / l) * 0.35; _q.z = _q.z / q + (oz / l) * 0.35; }
    }
    return Math.max(k.knock, Math.min(Math.sqrt(_sv.x * _sv.x + _sv.z * _sv.z) * 0.95, k.knock * 1.5));
  }
  /** 1 = stop dead at a wall; more = rebound. Only tumbling and diving bodies are rubbery. */
  private boing(vn: number) { return vn < -4 ? (this.mode === 'stun' ? 1.45 : this.mode === 'dive' ? 1.2 : 1) : 1; }

  /** Low kerb in the way: roll up over its edge. */
  private climb(c: Collider, f: number, n: Vector3, pen: number): boolean {
    const R = TUNE.radius, d = R - pen, l = Math.sqrt(n.x * n.x + n.z * n.z); if (l < 1e-3) return false;
    const ex = this.pos.x - n.x * d, ey = this.pos.y + R - n.y * d, ez = this.pos.z - n.z * d;
    if (ey - this.pos.y > TUNE.step || ey <= this.pos.y) return false;
    // is there a floor on top of it, just past the edge?
    _p.set(ex - (n.x / l) * 0.06, ey + R, ez - (n.z / l) * 0.06);
    if (c.distanceAt(_p, f, _q) < R - 0.03 || _q.y < 0.8) return false;
    this.pos.y = ey + Math.sqrt(Math.max(0, R * R - (l * d) ** 2)) - R; return true;
  }
  /** Will we touch down before the buffered jump runs out? Then that press means "jump again", not "flutter". */
  private landsSoon(world: World): boolean {
    const t = this.buffer, R = TUNE.radius, drop = -this.vel.y * t + TUNE.gravity * t * t * 0.5; world.gather(this.pos, drop, near);
    for (let i = 1; i <= 4; i++) {
      _p.set(this.pos.x + this.vel.x * t * i / 4, this.pos.y + R - drop * i / 4, this.pos.z + this.vel.z * t * i / 4);
      for (const c of near) if (!c.sensor && c.distance(_p, _n) < R && _n.y > TUNE.groundNormal) return true;
    }
    return false;
  }
  private stick(world: World, drop: number): boolean {
    const R = TUNE.radius; _p.set(this.pos.x, this.pos.y + R, this.pos.z);
    let best = drop, bc: Collider | null = null, side: Collider | null = null, props = 0; _sum.set(0, 0, 0);
    for (const c of solids) {
      if (!c.enabled || c === this.pinned) continue;
      const d = c.distance(_p, _n) - R, gap = d / _n.y;
      if (d < 0.03 && _n.y > 0.15) { _sum.add(_n); props++; side = c; }
      if (_n.y > TUNE.groundNormal && (gap < best - 1e-6 || (bc && gap < best + 1e-6 && _n.y > this.groundN.y))) { best = gap; bc = c; this.groundN.copy(_n); }
    }
    if (!bc) {
      if (props > 1 && _sum.normalize().y > TUNE.groundNormal) { this.grounded = true; this.ground = side; this.groundN.set(0, 1, 0); } // still sitting in a crack
      return false;
    }
    this.pos.y -= best;
    if (bc.onTouch) touch(bc, this.groundN);
    if (bc.surface.bounce > 0) { this.launch(world, bc.surface.bounce); return true; }
    this.grounded = true; this.ground = bc; return false;
  }
  /** Ease out of whatever has us pinned, until we are clear of it. */
  private wriggle(f: number, h: number) {
    const c = this.pinned!, R = TUNE.radius, out = this.pinDir; let deep = -1;
    if (c.enabled) for (let s = 0; s < 2; s++) { _p.set(this.pos.x, this.pos.y + (s === 0 ? R : TUNE.height - R), this.pos.z); deep = Math.max(deep, R - c.distanceAt(_p, f, _n)); }
    if (deep < 0.02) { this.pinned = null; return; }
    if (this.mode === 'plant') return;
    this.pos.addScaledVector(out, 6 * h);
    if (out.y > 0.7) { this.vel.y = 4; this.grounded = false; } else { const s = this.vel.x * out.x + this.vel.z * out.z; if (s < 5) { this.vel.x += out.x * (5 - s); this.vel.z += out.z * (5 - s); } }
  }

  /** Shoved sideways by another character, between steps. Walls still win. */
  shift(world: World, dx: number, dz: number) {
    const R = TUNE.radius; this.pos.x += dx; this.pos.z += dz; this.jostle = Math.sqrt(dx * dx + dz * dz);
    world.gather(this.pos, 0.1, near);
    for (let it = 0; it < 3; it++) {
      let pen = 1e-4, found = false;
      for (const c of near) {
        if (c.sensor || !c.enabled || c === this.pinned || (c.knock > 0 && c.reach > 0)) continue;
        for (let s = 0; s < 2; s++) {
          _p.set(this.pos.x, this.pos.y + (s === 0 ? R : TUNE.height - R), this.pos.z);
          const d = R - c.distance(_p, _n); if (d > pen && d < 0.36 && Math.abs(_n.y) < TUNE.groundNormal) { pen = d; _bn.copy(_n); found = true; }
        }
      }
      if (!found) break;
      const l = Math.sqrt(_bn.x * _bn.x + _bn.z * _bn.z); this.pos.x += (_bn.x / l) * pen; this.pos.z += (_bn.z / l) * pen;
    }
  }
}
const moves = (c: Collider) => c.dynamic || c.reach > 0;
/** Jump arc: quick up, a breath at the top, quick down. Same height and air time as plain gravity. */
const arcGravity = (vy: number) => (vy > 2.2 ? 1.01 : vy > -2.2 ? 0.75 : vy > -11.5 ? 1.45 : 1);
/** Remember a contact for the callbacks at the end of the step, once per collider. */
function touch(c: Collider, n: Vector3) {
  if (!c.onTouch) return;
  for (let i = 0; i < hits; i++) if (hit[i] === c) { if (n.y > hitN[i].y) hitN[i].copy(n); return; }
  hit[hits] = c; (hitN[hits] ??= new Vector3()).copy(n); hits++;
}
