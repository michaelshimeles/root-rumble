import { type Bone, Euler, Group, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import { clamp, damp, lerp, makeRng, smooth, wrapAngle, type Rng } from '../core/rng';
import { detail, view } from '../kit/lod';
import type { Character } from '../physics/character';
import { B } from './bones';
import type { EMOTES } from '../net/protocol';
import type { Look } from './looks';
import { makeMesh, release, takeRig, type Rig } from './rig';

export type PoseKind = 'idle' | 'cheer' | 'sad' | 'wave' | 'run';
export type Gesture = (typeof EMOTES)[number];
type Eyes = 'open' | 'arc' | 'squeeze' | 'dizzy';
const PI = Math.PI, TAU = PI * 2, HIDE = 0.0001;
const _q = new Quaternion(), _q2 = new Quaternion(), _qi = new Quaternion(), _e = new Euler(), _v = new Vector3(), _w = new Vector3(), _g = new Vector3(), _a = new Vector3(), _d = new Vector3(), UP = new Vector3(0, 1, 0);

/** Everything the state functions may ask for. Values are eased, so states can switch at any moment. */
const goal0 = () => ({
  x: 0, y: 0, z: 0, pitch: 0, roll: 0, yaw: 0, /** spine: forward/back, sideways, twist */ bx: 0, bz: 0, by: 0, squash: 0,
  /** arm lift (0 = straight out, + up), swing (+ = R forward / L back), hand curl */ aL: -1.0, aR: -1.0, sL: 0, sR: 0, hL: -0.2, hR: -0.2, reach: 1,
  /** feet: offset from rest, pitch (+ toe up); attach = 1 hangs them off the body instead of the ground */ lx: 0, ly: 0, lz: 0, lp: 0, rx: 0, ry: 0, rz: 0, rp: 0, attach: 0, feet: 1,
  splay: 0, perk: 1, flut: 0, mound: 0, px: 0, py: 0, wide: 1, browY: 0, browT: 0, wag: 0,
});
type Goal = ReturnType<typeof goal0>;
const KEYS = Object.keys(goal0()) as (keyof Goal)[], REST = goal0();
/** easing rate per channel, default 26/s */
const RATE: Partial<Record<keyof Goal, number>> = { pitch: 15, attach: 16, y: 20, flut: 16, mound: 18, feet: 24, yaw: 14, px: 16, py: 16, splay: 12, bx: 14, bz: 14, by: 12, perk: 12 }, RATES = KEYS.map((k) => RATE[k] ?? 26);
/** 1 - exp(-rate * dt) for whole rates; everybody shares the frame's dt, so this is worked out once */
const EASE = new Float64Array(40); let easeDt = -1;
const easeFor = (dt: number) => { if (dt !== easeDt) { easeDt = dt; for (let i = 0; i < 40; i++) EASE[i] = 1 - Math.exp(-i * dt); } };

let serial = 0;
/** Animated veggie. Origin = feet, faces -Z, ~1.4 m tall. One draw call: a skinned, vertex-coloured mesh shared per look. */
export class RootlingView {
  root = new Group();
  private rig: Rig; private mesh: SkinnedMesh; private b: Bone[]; private sync: () => void; private r: Rng; private wait = 0; private owed = 0;
  private g = goal0(); private c = goal0(); private fresh = true; private gone = false; /** last yaw, and how hard the body leans into a turn */ private wasYaw = 0; private lean = 0;
  private lastV = new Vector3(); private lastP = new Vector3(); private wasGround = true; private lastMode = 'run';
  private phase = 0; private clock: number; private style: number;
  private tumble = 0; private axis = new Vector3(1, 0, 0); private spin = 0; private spinV = 0;
  // springs: [value, velocity]
  private sq = [0, 0]; private jx = [0, 0]; private jz = [0, 0]; private hatY = [0, 0]; private cloth = [0, 0]; private tailX = [0, 0]; private tailY = [0, 0];
  private lx: Float32Array; private lz: Float32Array; private ls: Float32Array; private vx: Float32Array; private vz: Float32Array; private vs: Float32Array;
  private eyes: Eyes = 'open'; private mouth: 0 | 1 | 2 = 0; private brow = false; private vis = new Float32Array(B.shades + 1);
  private blinkIn = 1; private blink = 0; private lookIn = 0; private lookX = 0; private lookY = 0; private fidgetIn = 3; private fidget = -1; private fidgetT = 0;
  private act: Gesture | null = null; private actT = 0;

  constructor(public look: Look) {
    this.rig = takeRig(look); const m = makeMesh(this.rig); this.mesh = m.mesh; this.b = m.bones; this.sync = m.sync; this.root.add(this.mesh);
    this.r = makeRng(++serial * 7919); this.clock = this.r() * 20; this.style = this.r.int(0, 2); this.phase = this.r() * TAU; this.blinkIn = this.r.range(0.4, 3); this.fidgetIn = this.r.range(2, 7);
    const n = this.rig.leaves.length; this.lx = new Float32Array(n); this.lz = new Float32Array(n); this.ls = new Float32Array(n); this.vx = new Float32Array(n); this.vz = new Float32Array(n); this.vs = new Float32Array(n);
    this.wait = serial % 4; this.pose('idle', 0, 1 / 60);
    this.fresh = true;
  }
  get triangles() { return this.rig.tris; }

  /** x,y,z,yaw already interpolated by the caller. */
  update(c: Character, x: number, y: number, z: number, yaw: number, _t: number, dt: number) {
    this.root.position.set(x, y, z); this.root.rotation.y = yaw;
    if (dt <= 0 || (!this.fresh && this.rests(dt))) return; dt = Math.min(this.owed || dt, 0.1); this.owed = 0; this.clock += dt;
    const cs = Math.cos(yaw), sn = Math.sin(yaw), v = c.vel; _v.set(v.x * cs - v.z * sn, c.grounded ? Math.max(0, v.y + 0.6) : v.y, v.x * sn + v.z * cs);
    if (this.lastP.distanceToSquared(this.root.position) > 16) { this.lastV.copy(_v); this.fresh = true; } this.lastP.copy(this.root.position);
    const spin = this.fresh ? 0 : clamp(wrapAngle(yaw - this.wasYaw) / dt, -6, 6); this.wasYaw = yaw; this.lean = this.fresh ? 0 : damp(this.lean, spin * Math.min(c.gait, 1.2), 10, dt);
    const g = Object.assign(this.g, REST); this.eyes = 'open'; this.mouth = 0; this.brow = false; this.clockLook(dt);
    const landed = c.grounded && !this.wasGround, fall = -this.lastV.y;
    if (landed && fall > 2) this.sq[1] -= Math.min(fall, 17) * 0.33;
    if (!c.grounded && _v.y - this.lastV.y > 3 && c.mode !== 'stun') this.sq[1] += 4.2;
    if (c.mode !== this.lastMode) this.enter(c.mode, _v); this.lastMode = c.mode; this.wasGround = c.grounded;

    if (c.mode === 'plant') this.plant(g, c.plantLeft);
    else if (c.mode === 'dive' || c.mode === 'slide') this.dive(g, c.mode === 'slide', c.modeT);
    else if (c.mode === 'stun') this.stun(g, c.grounded, dt);
    else if (!c.grounded && c.airT > 0.04) this.air(g, _v, c.airT, c.fluttering);
    else { this.locomote(g, c.gait, dt); g.roll += 0.05 * this.lean; if (c.gait < 0.12) this.idle(g, dt); else this.fidget = -1; }
    this.overlay(g, dt, c.mode === 'run', c.grounded ? smooth((c.gait - 0.04) / 0.3) : 1);
    if (c.mode !== 'stun' && this.tumble) { const to = Math.round(this.tumble / TAU) * TAU; this.tumble = damp(this.tumble, to, 13, dt); if (Math.abs(this.tumble - to) < 0.01) this.tumble = 0; }
    this.apply(_v, dt);
  }

  /** Menu / podium posing without a Character. */
  pose(kind: PoseKind, _t: number, dt: number) {
    if (dt <= 0) return; dt = Math.min(dt, 0.1); this.clock += dt; const g = Object.assign(this.g, REST), T = this.clock;
    this.eyes = 'open'; this.mouth = 0; this.brow = false; this.clockLook(dt); _v.set(0, 0, 0);
    if (kind === 'run') { this.locomote(g, 1, dt); _v.set(0, 0, -5); }
    else if (kind === 'cheer') {
      const per = 0.62, u = (T % per) / per, air = clamp((u - 0.16) / 0.84, 0, 1), h = 4 * air * (1 - air); g.y = h * 0.42 - (u < 0.16 ? 0.05 : 0); _v.y = u < 0.16 ? 0 : (1 - 2 * air) * 5; if (u < 0.16 && this.lastV.y < -3) this.sq[1] -= 3; if (u >= 0.16 && this.lastV.y <= 0 && _v.y > 3) this.sq[1] += 3;
      g.attach = h > 0.05 ? 0.8 : 0; g.lx = -0.05 * h; g.rx = 0.05 * h; g.lp = g.rp = -0.4 * h; g.lz = 0.06 * h; g.rz = 0.02 * h; g.aL = 0.95 + 0.35 * Math.sin(T * 17); g.aR = 0.95 + 0.35 * Math.sin(T * 17 + 1.5); g.hL = g.hR = 0.3; g.reach = 1.3; g.roll = 0.09 * Math.sin(T * PI / per); g.by = 0.12 * Math.sin(T * PI / per); this.eyes = 'arc'; this.mouth = 1; g.wag = 1;
    } else if (kind === 'sad') {
      const s = Math.sin(T * 1.7); g.bx = -0.3 + 0.03 * s; g.pitch = -0.12; g.y = -0.02; g.squash = -0.07 + 0.025 * s; g.splay = 0.55; g.perk = 0.94; g.aL = g.aR = -1.32; g.sL = -0.35; g.sR = 0.35; g.py = -0.9; g.px = 0.25 * Math.sin(T * 0.6); this.mouth = 2; this.brow = true; g.browT = -0.42; g.browY = 0.012; g.rz = -0.05 - 0.05 * Math.max(0, Math.sin(T * 2.4)); g.rp = 0.25 * Math.max(0, Math.sin(T * 2.4)); g.wide = 1.04;
    } else if (kind === 'wave') {
      this.idle(g, 0); g.reach = 1.2; g.aR = 0.95 + 0.1 * Math.sin(T * 3); g.hR = 0.55 * Math.sin(T * 11); g.roll = 0.06 + 0.03 * Math.sin(T * 5.5); g.bz = 0.08 * Math.sin(T * 5.5); g.y = 0.02 * Math.abs(Math.sin(T * 5.5)); this.mouth = this.look.face === 'happy' ? 0 : 1; if (T % 3.4 < 1.3) this.eyes = 'arc'; g.px = g.py = 0; g.wag = 0.8;
    } else this.idle(g, dt);
    this.overlay(g, dt, kind !== 'sad', kind === 'run' ? 1 : 0); this.apply(_v, dt);
  }
  /** Act out an emote for about two seconds, on top of whatever the legs are doing. Knocks, dives and planting win while they last. */
  gesture(kind: Gesture) { this.act = kind; this.actT = 0; this.fidget = -1; this.fidgetIn = Math.max(this.fidgetIn, 2.5); this.sq[1] += 1.6; }
  dispose() { if (this.gone) return; this.gone = true; this.root.removeFromParent(); this.mesh.skeleton.dispose(); release(this.rig); }

  // ---------------------------------------------------------------- states
  private enter(m: string, v: Vector3) {
    if (m === 'stun') { const l = Math.hypot(v.x, v.z) || 1; this.axis.set(v.z / l, 0, -v.x / l); if (l < 0.5) this.axis.set(1, 0, 0); this.tumble = 0.001; }
    else if (m === 'plant') this.sq[1] -= 5; else if (this.lastMode === 'plant') this.sq[1] += 5; else if (m === 'slide') this.sq[1] -= 3; else if (this.lastMode === 'stun') this.sq[1] += 2.5;
  }
  private clockLook(dt: number) {
    this.lookIn -= dt; if (this.lookIn <= 0) { this.lookIn = this.r.range(0.7, 2.6); const away = this.r.chance(0.6); this.lookX = away ? this.r.range(-1, 1) : 0; this.lookY = away ? this.r.range(-0.5, 0.6) : 0; }
    this.blinkIn -= dt; if (this.blinkIn <= 0) { this.blinkIn = this.r.chance(0.2) ? 0.22 : this.r.range(1.4, 4.4); this.blink = 1; } this.blink = Math.max(0, this.blink - dt / (this.look.face === 'sleepy' ? 0.34 : 0.17));
  }
  private idle(g: Goal, dt: number) {
    const T = this.clock, s = Math.sin(T * 2.3); g.squash += 0.022 * s; g.aL = -1.02 + 0.06 * s; g.aR = -1.02 + 0.06 * Math.sin(T * 2.3 + 0.7); g.bz += 0.035 * Math.sin(T * 1.15); g.x += 0.018 * Math.sin(T * 1.15); g.by = 0.24 * this.lookX; g.bx += 0.1 * this.lookY; g.px = this.lookX * 0.9; g.py = this.lookY * 0.8; g.wag = 0.35;
    if (dt <= 0) return; this.fidgetIn -= dt;
    if (this.fidget < 0) { if (this.fidgetIn > 0) return; this.fidget = this.r.int(0, 4); this.fidgetT = 0; }
    const D = [1.5, 1.7, 1.3, 1.6, 0.9][this.fidget]; this.fidgetT += dt; const u = this.fidgetT / D, k = smooth(Math.min(u, 1 - u) * 5); if (u >= 1) { this.fidget = -1; this.fidgetIn = this.r.range(2.5, 7); return; }
    if (this.fidget === 0) { g.aL = g.aR = lerp(-1, 1.25, k); g.squash += 0.12 * k; g.bx += 0.2 * k; if (u > 0.2 && u < 0.8) { this.eyes = 'arc'; this.mouth = 1; } } // big stretch and yawn
    else if (this.fidget === 1) { g.aR = lerp(-1, 1.05, k); g.hR = lerp(-0.2, 0.9 + 0.35 * Math.sin(T * 24), k); g.bz += 0.14 * k; g.px = 0.7; g.py = 0.8; } // scratch the leaves
    else if (this.fidget === 2) { g.rp = Math.max(0, Math.sin(this.fidgetT * 17)) * 0.55 * k; g.aL = lerp(-1, -0.45, k); g.aR = lerp(-1, -0.45, k); g.hL = g.hR = -1.1 * k; g.roll = 0.05 * k; } // foot tap, hands on hips
    else if (this.fidget === 3) { g.yaw = 0.55 * Math.sin(u * TAU) * k; g.by = 0.5 * Math.sin(u * TAU); g.px = Math.sin(u * TAU); g.ly = Math.max(0, Math.sin(u * TAU * 2)) * 0.05; g.ry = Math.max(0, -Math.sin(u * TAU * 2)) * 0.05; } // look over both shoulders
    else { g.by = 0.35 * Math.sin(this.fidgetT * 30) * k; g.roll = 0.05 * Math.sin(this.fidgetT * 30 + 1) * k; this.eyes = 'squeeze'; g.aL = g.aR = -0.5; } // dog shake
  }
  private locomote(g: Goal, gait: number, dt: number) {
    const w = smooth((gait - 0.04) / 0.3), G = Math.min(gait, 1.35); this.phase = (this.phase + dt * (gait < 0.04 ? 0 : 5.5 + 12.5 * G)) % TAU; if (!w) return;
    const p = this.phase, s = Math.sin(p), c = Math.cos(p), A = 0.36 * Math.min(1, 0.35 + G * 0.7) * w, H = 0.27 * Math.min(1, 0.4 + G * 0.65) * w;
    // sin > 0 is the airborne half of each foot's circle; the other half pushes back along the ground
    const foot = (sn: number, cn: number) => [sn > 0 ? sn * H : 0, cn * A, sn > 0 ? -0.95 * cn * w : -0.5 * Math.max(0, cn) * w + 0.25 * Math.max(0, -cn) * w];
    const L = foot(s, c), R = foot(-s, -c); g.ly = L[0]; g.lz = L[1]; g.lp = L[2]; g.ry = R[0]; g.rz = R[1]; g.rp = R[2]; g.lx = 0.02 * w; g.rx = -0.02 * w;
    g.y = (0.115 * Math.abs(c) - 0.03) * w; g.squash = (0.1 * Math.abs(c) - 0.055) * w; g.pitch = -0.2 * Math.min(G, 1.2) * w; g.roll = 0.13 * s * w; g.yaw = 0.2 * c * w; g.by = -0.3 * c * w; g.bx = (-0.05 + 0.07 * Math.sin(p * 2 + 0.6)) * w; g.bz = -0.08 * s * w; g.wag = 1.4 * w;
    if (this.style === 0) { g.sL = g.sR = -1.0 * c * w; g.aL = lerp(-1, -0.5 + 0.3 * c, w); g.aR = lerp(-1, -0.5 - 0.3 * c, w); g.hL = 0.4 * w; g.hR = 0.4 * w; }
    else if (this.style === 1) { g.sL = (0.95 + 0.1 * c) * w; g.sR = (-0.95 + 0.1 * c) * w; g.aL = lerp(-1, -0.1 + 0.32 * Math.sin(p * 2), w); g.aR = lerp(-1, -0.1 + 0.32 * Math.sin(p * 2 + 1), w); }
    else { const k = smooth((G - 0.5) * 3); g.aL = lerp(-1, 0.85 + 0.55 * s, w * k); g.aR = lerp(-1, 0.85 - 0.55 * s, w * k); g.hL = 0.5 * c * w; g.hR = -0.5 * c * w; g.sL = g.sR = -0.35 * c * w; if (k > 0.5) this.mouth = 1; }
  }
  /** `moving` 0..1: at 1 only arms, face and a little spine are touched, so a run keeps its stride. */
  private overlay(g: Goal, dt: number, free: boolean, moving: number) {
    if (!this.act) return; const D = 1.95, t = (this.actT += dt); if (t >= D) { this.act = null; return; } if (!free) return;
    const k = smooth(Math.min(t / 0.14, (D - t) / 0.22)), still = k * (1 - moving), to = (key: keyof Goal, v: number, w = k) => { g[key] = lerp(g[key], v, w); }, s = Math.sin(t * 13), hop = Math.abs(Math.sin(t * 8));
    if (k > 0.3) { this.brow = false; g.px = lerp(g.px, 0, k); g.py = lerp(g.py, 0, k); }
    if (this.act === 'hello') { to('aR', 0.8 + 0.34 * s); to('sR', 0); to('hR', 0.6 * s); to('reach', 1.65); g.bz += 0.13 * k + 0.05 * s * k; g.y += 0.05 * hop * still; this.eyes = 'arc'; this.mouth = 1; }
    else if (this.act === 'laugh') { const j = Math.sin(t * 23); to('aL', -0.55 + 0.12 * j); to('aR', -0.55 + 0.12 * j); to('sL', -0.9); to('sR', 0.9); to('hL', -0.9); to('hR', -0.9); g.bx += (0.3 + 0.08 * j) * k; g.squash += 0.085 * j * k; g.y += 0.035 * Math.abs(j) * still; g.bz += 0.12 * Math.sin(t * 5) * k; this.eyes = 'arc'; this.mouth = 1; }
    else if (this.act === 'cry') { const sob = Math.abs(Math.sin(t * 7)); to('aL', 0.55 + 0.1 * s); to('aR', 0.55 - 0.1 * s); to('sL', -1.25); to('sR', 1.25); to('hL', 0.7); to('hR', 0.7); g.bx += (-0.3 + 0.16 * sob) * k; g.by += 0.16 * Math.sin(t * 9) * k; g.squash += (-0.08 + 0.07 * sob) * k; to('splay', 0.6); this.eyes = 'squeeze'; this.mouth = 2; this.brow = true; g.browT = -0.42; }
    else if (this.act === 'angry') { const j = Math.sin(t * 34), st = Math.sin(t * 15); to('aL', 0.75 + 0.25 * j); to('aR', 0.75 - 0.25 * j); to('sL', -0.15); to('sR', 0.15); to('reach', 1.4); to('hL', 0.8); to('hR', 0.8); to('splay', -0.5); to('perk', 1.22); g.ly += Math.max(0, st) * 0.13 * still; g.ry += Math.max(0, -st) * 0.13 * still; g.roll += 0.05 * st * still; g.by += 0.09 * j * k; g.bx -= 0.12 * k; this.eyes = 'open'; this.mouth = 2; this.brow = true; g.browT = 0.45; g.browY = -0.03; g.wide = 1.1; }
    else if (this.act === 'love') { const w = Math.sin(t * 6.4); to('aL', 0.8 + 0.22 * w); to('aR', 0.8 - 0.22 * w); to('sL', 0); to('sR', 0); to('hL', 0.9); to('hR', 0.9); to('reach', 1.7); g.bz += 0.2 * w * k; g.roll += 0.09 * w * still; g.y += 0.03 * Math.abs(w) * still; g.wag = Math.max(g.wag, 1.7); g.perk = 1.08; this.eyes = 'arc'; this.mouth = 0; }
    else { const clap = Math.sin(t * 17); to('aL', 0.85 + 0.35 * clap); to('aR', 0.85 + 0.35 * clap); to('sL', 0); to('sR', 0); to('hL', 0.4); to('hR', 0.4); to('reach', 1.65); const u = (t * 1.9) % 1; g.y += 0.34 * 4 * u * (1 - u) * still; g.attach = Math.max(g.attach, 0.7 * still); g.squash += 0.05 * clap * k; this.eyes = 'arc'; this.mouth = 1; g.wag = 1.2; }
  }
  private air(g: Goal, v: Vector3, airT: number, flutter: boolean) {
    const T = this.clock, down = smooth((-v.y + 1) / 7), fwd = clamp(-v.z / 8, -1, 1), k = Math.sin(T * 21); g.attach = 1; g.wag = 1;
    if (flutter) {
      g.flut = 1; g.perk = 1.32; g.aL = 0.12 + 0.28 * Math.sin(T * 26); g.aR = 0.12 + 0.28 * Math.sin(T * 26); g.hL = g.hR = 0.25 * Math.cos(T * 26); g.squash = 0.07; g.roll = 0.09 * Math.sin(T * 9); g.pitch = -0.1 * fwd; g.y = 0.03 * Math.sin(T * 18);
      g.lz = 0.13 * k; g.rz = -0.13 * k; g.lp = -0.5 - 0.35 * k; g.rp = -0.5 + 0.35 * k; g.ly = g.ry = -0.02; g.py = 0.9; g.wide = 1.12; this.mouth = 1; return;
    }
    g.pitch = lerp(-0.2, 0.06, down) * fwd; g.squash = lerp(0.09, 0.03, down); g.bx = lerp(-0.12, 0.12, down);
    g.aL = lerp(-0.65, 0.95, down) + 0.3 * down * Math.sin(T * 24); g.aR = lerp(-0.65, 0.95, down) + 0.3 * down * Math.sin(T * 24 + 2); g.sL = lerp(0.5, 0, down); g.sR = -g.sL;
    const lead = Math.cos(this.phase) < 0 ? 1 : -1, sp = Math.abs(fwd), kick = airT > 0.5 ? 0.1 * k : 0; g.lz = -0.15 * lead * sp + kick; g.rz = 0.15 * lead * sp - kick; g.lp = lead > 0 ? 0.35 : -0.75; g.rp = lead > 0 ? -0.75 : 0.35; g.ly = lerp(0.03, 0.08, down); g.ry = g.ly;
    if (airT > 0.75 && v.y < -9) { this.mouth = 1; g.wide = 1.18; g.py = -0.7; } else if (v.y > 2) g.py = 0.6;
  }
  private dive(g: Goal, slide: boolean, t: number) {
    const T = this.clock, k = Math.sin(T * 20); g.attach = 1; g.pitch = slide ? -1.32 : lerp(-0.95, -1.25, smooth(t / 0.35)); g.bx = slide ? 0.5 : 0.42; g.reach = slide ? 1.25 : 1.5; g.squash = slide ? -0.04 : 0.12; g.y = slide ? -0.03 : 0.1;
    g.aL = g.aR = slide ? 0.75 + 0.1 * k : 1.3; g.hL = g.hR = 0.15; g.sL = slide ? 0.35 : 0.1; g.sR = -g.sL; g.lx = -0.03; g.rx = 0.03; g.lp = -0.95 + 0.25 * k; g.rp = -0.95 - 0.25 * k; g.lz = 0.05 * k; g.rz = -0.05 * k; g.ly = g.ry = -0.03; g.py = 0.9; g.wag = 1.2;
    if (slide) { this.eyes = 'squeeze'; g.roll = 0.06 * Math.sin(T * 25); } this.mouth = 1;
  }
  private stun(g: Goal, grounded: boolean, dt: number) {
    const T = this.clock; this.tumble += dt * (grounded ? 5.5 : 11.5); g.attach = 1; this.eyes = 'dizzy'; this.mouth = 1; this.brow = true; g.browT = -0.35; g.browY = 0.02;
    g.aL = 0.5 + 0.8 * Math.sin(T * 15); g.aR = 0.5 + 0.8 * Math.sin(T * 13 + 2); g.sL = 0.6 * Math.sin(T * 11); g.sR = 0.6 * Math.cos(T * 12); g.lz = 0.15 * Math.sin(T * 14); g.rz = -0.15 * Math.sin(T * 14 + 0.6); g.lp = 0.6 * Math.sin(T * 14); g.rp = -0.6 * Math.sin(T * 14); g.lx = -0.05; g.rx = 0.05; g.bz = 0.16 * Math.sin(T * 9); g.squash = 0.05 * Math.sin(T * 16); g.splay = 0.3;
  }
  private plant(g: Goal, left: number) {
    const T = this.clock, sp = this.rig, shake = 0.007 + 0.014 * smooth((0.6 - left) / 0.6); g.y = -Math.min(0.5, sp.rest[B.mid].y - 0.12); g.feet = 0; g.mound = 1; g.squash = -0.06 + 0.015 * Math.sin(T * 31); g.x = shake * Math.sin(T * 57); g.roll = shake * 2 * Math.sin(T * 43);
    g.aL = -0.28; g.aR = -0.28; g.hL = -0.55; g.hR = -0.55; g.sL = -0.25; g.sR = 0.25; g.bx = -0.04; g.splay = -0.5; g.perk = 1.2; this.eyes = 'squeeze'; this.mouth = 2; this.brow = true; g.browT = 0.42; g.browY = -0.03; g.wag = 0;
  }

  // ---------------------------------------------------------------- rig
  private apply(v: Vector3, dt: number) {
    const g = this.g, c = this.c, b = this.b, R = this.rig, rest = R.rest, T = this.clock;
    if (this.fresh) { Object.assign(c, g); this.lastV.copy(v); this.fresh = false; }
    easeFor(dt); for (let i = 0; i < KEYS.length; i++) { const k = KEYS[i]; c[k] += (g[k] - c[k]) * EASE[RATES[i]]; }

    // hips: orientation, then a height that keeps an egg-shaped body resting on the ground at any tilt
    _e.set(c.pitch, c.yaw, c.roll, 'YXZ'); _q.setFromEuler(_e); if (this.tumble) _q.premultiply(_q2.setFromAxisAngle(this.axis, this.tumble));
    const up = _a.copy(UP).applyQuaternion(_q).y, half = up > 0 ? R.hipY : R.top - R.hipY, side = 1 - up * up, sup = Math.sqrt((half * up) ** 2 + R.radius * R.radius * side), s = clamp(this.sq[0], -0.36, 0.36), sy = 1 + s, sx = 1 / Math.sqrt(sy);
    const hip = b[B.hip], arm = (R.hipY - 0.22) * (1 - c.attach); hip.quaternion.copy(_q); hip.scale.set(sx, sy, sx); hip.position.set(c.x - Math.sin(c.roll) * arm, sup * lerp(1, sy, up * up) + c.y, c.z + Math.sin(c.pitch) * arm);

    // inertia felt by the soft bits, in body space
    _d.subVectors(v, this.lastV); if (_d.length() > 16) _d.setLength(16); this.lastV.copy(v); _qi.copy(_q).invert(); _d.applyQuaternion(_qi); _w.copy(v).applyQuaternion(_qi).negate(); _g.set(0, -1, 0).applyQuaternion(_qi); _g.y += 1;
    this.jx[1] += -_d.z * 0.3; this.jz[1] += _d.x * 0.3; this.hatY[1] -= _d.y * 0.09; this.cloth[1] -= _d.y * 0.6; this.tailX[1] += _d.y * 0.5; this.tailY[1] += _d.x * 0.6;
    const n = R.leaves.length, f = c.flut, cs = Math.cos(this.spin), sn = Math.sin(this.spin);
    for (let i = 0; i < n; i++) { const k = 0.72 * (0.85 + 0.3 * ((i * 0.37) % 1)); this.vx[i] -= _d.x * k; this.vz[i] -= _d.z * k; this.vs[i] += _d.y * 0.55 * k; }
    const steps = Math.max(1, Math.ceil(dt / 0.011)), h = dt / steps, rush = Math.hypot(v.x, v.z);
    for (let j = 0; j < steps; j++) {
      spring(this.sq, c.squash, 20, 0.27, h); spring(this.jx, c.bx, 17, 0.3, h); spring(this.jz, c.bz, 17, 0.3, h); spring(this.hatY, clamp(_w.y * 0.011, 0, 0.16), 19, 0.4, h);
      spring(this.cloth, -clamp(0.13 * rush + 0.05 * Math.max(0, _w.y), 0, 1.5) + 0.12 * Math.sin(T * 19) * Math.min(1, rush / 4), 13, 0.25, h); spring(this.tailX, clamp(-_w.y * 0.03, -0.6, 0.6), 15, 0.22, h); spring(this.tailY, 0.42 * c.wag * Math.sin(T * (5 + 6 * Math.min(1, c.wag))), 16, 0.3, h);
      for (let i = 0; i < n; i++) {
        const L = R.leaves[i], w0 = 13 * L.stiff, w2 = w0 * w0, z2 = 2 * 0.17 * w0, br = 0.035 * Math.sin(T * 1.9 + i * 1.7) + 0.05 * Math.min(1, rush / 6) * Math.sin(T * 23 + i * 2.1), kf = 1 - f;
        const tx = (_w.x * 0.07 + _g.x * 0.42 + br) * kf, tz = (_w.z * 0.07 + _g.z * 0.42 + br * 0.6) * kf, ts = L.head ? 0 : lerp(c.splay * (c.splay < 0 ? L.splay : 1) - clamp(_w.y * 0.045, -0.35, 0.8) * Math.min(1, L.splay), PI / 2 + 0.02 - L.splay, f);
        this.vx[i] += (w2 * (tx - this.lx[i]) - z2 * this.vx[i]) * h; this.vz[i] += (w2 * (tz - this.lz[i]) - z2 * this.vz[i]) * h; this.vs[i] += (w2 * (ts - this.ls[i]) - z2 * 1.4 * this.vs[i]) * h;
        this.lx[i] = clamp(this.lx[i] + this.vx[i] * h, -1.25, 1.25); this.lz[i] = clamp(this.lz[i] + this.vz[i] * h, -1.25, 1.25); this.ls[i] = clamp(this.ls[i] + this.vs[i] * h, -1.2, 1.5);
      }
    }

    // spine, hat, tail
    const jx = clamp(this.jx[0], -0.7, 0.7), jz = clamp(this.jz[0], -0.6, 0.6);
    b[B.mid].rotation.set(jx * 0.45, c.by * 0.45, jz * 0.45); b[B.up].rotation.set(jx * 0.6, c.by * 0.55, jz * 0.6);
    if (R.loose) { b[B.hat].position.y = rest[B.hat].y - rest[B.up].y + clamp(this.hatY[0], -0.03, 0.2); b[B.hat].rotation.set(jx * 0.35, 0, jz * 0.35 + this.hatY[0] * 0.7); }
    b[B.cloth].rotation.set(clamp(this.cloth[0], -1.9, 0.5), 0.2 * Math.sin(T * 7), 0); b[B.tail].rotation.set(clamp(this.tailX[0], -0.8, 0.8), this.tailY[0], 0); b[B.tailTip].rotation.set(clamp(this.tailX[0] * 0.8, -0.7, 0.7), this.tailY[0] * 1.1 - this.tailY[1] * 0.02, 0);

    // leaves: whirl up fast, coast back to where they started
    if (g.flut) this.spinV = damp(this.spinV, 36, 14, dt); else if (this.spinV > 0) { this.spinV = damp(this.spinV, 0, 5, dt); if (this.spinV < 7) { this.spinV = 0; this.spin -= Math.round(this.spin / TAU) * TAU; } }
    if (this.spinV) this.spin = (this.spin + this.spinV * dt) % TAU; else this.spin = damp(this.spin, 0, 9, dt);
    b[B.crown].rotation.y = this.spin; b[B.crown].scale.setScalar(c.perk);
    for (let i = 0; i < n; i++) {
      const L = R.leaves[i], hx = Math.sin(L.az), hz = -Math.cos(L.az), dx = this.lx[i] * cs - this.lz[i] * sn, dz = this.lx[i] * sn + this.lz[i] * cs, st = this.ls[i], root = b[B.leaf + i * 2], tip = b[B.leaf + i * 2 + 1];
      const wx = st * hz + dz, wz = -st * hx - dx; bend(root.quaternion, wx, wz); if (f > 0.01) root.quaternion.premultiply(_q2.setFromAxisAngle(UP, -(L.rotor - L.az) * f));
      const k = lerp(0.6, 0, f); const lev = L.head ? 0 : -0.4 * f; bend(tip.quaternion, wx * k + lev * hz - 0.02 * (this.vs[i] * hz + this.vz[i]), wz * k - lev * hx + 0.02 * (this.vs[i] * hx + this.vx[i]));
    }

    // arms
    b[B.armL].scale.set(c.reach, 1, 1); b[B.armR].scale.set(c.reach, 1, 1); b[B.armL].rotation.set(0, c.sL, -c.aL, 'YZX'); b[B.armR].rotation.set(0, c.sR, c.aR, 'YZX'); b[B.handL].rotation.z = -c.hL; b[B.handR].rotation.z = c.hR;

    // feet: planted on the ground, or dangling from the body
    for (const i of [0, 1]) {
      const ft = b[B.footL + i], r = rest[B.footL + i], ox = i ? c.rx : c.lx, oy = i ? c.ry : c.ly, oz = i ? c.rz : c.lz, op = i ? c.rp : c.lp;
      _v2.set((r.x + ox) * sx, (r.y + oy - R.hipY) * sy, r.z + oz).applyQuaternion(_q).add(hip.position); _w.set(r.x + ox + c.x, r.y + oy + Math.min(0, c.y + 0.06), r.z + oz + c.z); ft.position.lerpVectors(_w, _v2, c.attach);
      ft.quaternion.setFromAxisAngle(_a.set(1, 0, 0), op); if (c.attach > 0.01) ft.quaternion.slerp(_q2.setFromAxisAngle(_a, op).premultiply(_q), c.attach); ft.scale.setScalar(Math.max(HIDE, c.feet));
    }
    b[B.mound].scale.set(Math.max(HIDE, c.mound), Math.max(HIDE, c.mound), Math.max(HIDE, c.mound)); b[B.mound].rotation.y = this.style * 2;
    this.expression(dt); this.sync();
  }
  /** Far away or behind the camera a pose may be a few frames old; the root still moves every frame. */
  private rests(dt: number) {
    this.owed += dt; const cam = view.cam; if (cam && --this.wait > 0) return true;
    if (cam) { const e = cam.matrixWorld.elements, p = this.root.position, x = p.x - e[12], y = p.y - e[13], z = p.z - e[14], d = Math.hypot(x, y, z), ahead = -(x * e[8] + y * e[9] + z * e[10]); this.wait = ahead < -3 ? 4 : d > 26 * detail.near ? (d > 60 * detail.near ? 3 : 2) : 1; } return false;
  }

  private expression(dt: number) {
    const c = this.c, b = this.b, R = this.rig, rest = R.rest, E = this.eyes, T = this.clock, sh = !R.face.hasEyes[0] && !R.face.hasEyes[1], V = this.vis;
    const show = (i: number, on: boolean) => { V[i] += ((on ? 1 : 0) - V[i]) * EASE[34]; if (V[i] < 0.02) V[i] = 0; return Math.max(HIDE, V[i]); };
    const shut = Math.sin(clamp(this.blink, 0, 1) * PI);
    for (const i of [0, 1]) {
      const has = R.face.hasEyes[i], N = R.face.eyeN[i], e = b[B.eyeL + i], k = show(B.eyeL + i, has && (E === 'open' || E === 'dizzy'));
      e.scale.set(k * lerp(c.wide, 1, 0.4) * (1 + 0.07 * shut), k * c.wide * (E === 'open' ? 1 - 0.93 * shut : 1), k * (1 - 0.55 * shut));
      const pu = b[B.pupL + i]; pu.scale.setScalar(show(B.pupL + i, E !== 'dizzy')); pu.position.set(-N.z * c.px * 0.021, c.py * 0.024, N.x * c.px * 0.021);
      const sw = b[B.swirlL + i]; sw.scale.setScalar(show(B.swirlL + i, E === 'dizzy')); sw.quaternion.setFromAxisAngle(N, T * 9 * (i ? 1 : -1));
      b[B.arcL + i].scale.setScalar(show(B.arcL + i, !sh && (E === 'arc' || (E === 'open' && !has)))); b[B.sqzL + i].scale.setScalar(show(B.sqzL + i, !sh && (E === 'squeeze' || (E === 'dizzy' && !has))));
      const br = b[B.browL + i], fierce = this.look.face === 'fierce'; br.scale.setScalar(show(B.browL + i, !sh && (this.brow || fierce))); const tilt = this.brow ? c.browT : fierce ? 0.38 : 0; br.rotation.z = (i ? 1 : -1) * tilt; br.position.y = rest[B.browL + i].y - rest[B.mid].y + c.browY - (fierce && !this.brow ? 0.035 : 0) - (E === 'squeeze' ? 0.05 : 0);
    }
    b[B.mouth].scale.setScalar(show(B.mouth, this.mouth === 0)); const o = show(B.mouthO, this.mouth === 1), w = 1 + 0.1 * Math.sin(T * 14); b[B.mouthO].scale.set(o * (E === 'arc' ? 1.25 : 1) / w, o * w, o); b[B.frown].scale.setScalar(show(B.frown, this.mouth === 2)); b[B.frown].rotation.z = this.eyes === 'squeeze' ? 0.05 * Math.sin(T * 40) : 0;
    b[B.shades].scale.setScalar(1); b[B.shades].rotation.z = E === 'dizzy' ? 0.2 * Math.sin(T * 8) : clamp(this.jz[0] * 0.2, -0.1, 0.1); b[B.shades].position.y = rest[B.shades].y - rest[B.mid].y + clamp(this.hatY[0] * 0.25, -0.02, 0.03);
  }
}
const _v2 = new Vector3();
/** semi-implicit damped spring on [value, velocity] */
function spring(s: number[], to: number, w: number, z: number, h: number) { s[1] += (w * w * (to - s[0]) - 2 * z * w * s[1]) * h; s[0] += s[1] * h; }
/** rotation vector (x, 0, z) to quaternion */
function bend(q: Quaternion, x: number, z: number) { const a = Math.hypot(x, z); if (a < 1e-5) q.identity(); else q.setFromAxisAngle(_a.set(x / a, 0, z / a), a); }
