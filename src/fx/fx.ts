import { type Camera, Group, type Scene, type ShaderMaterial, Vector3 } from 'three';
import { clamp, makeRng } from '../core/rng';
import type { ThemeId } from '../levels/types';
import type { Character } from '../physics/character';
import type { GameEvent } from '../physics/world';
import { DROP, KIND, type Kind, LEAVES, QUAD, type Rgb, rgb, SLICE, THEME_FX } from './kinds';
import * as F from './pool';
import { Pool } from './pool';
import { clodGeo, clodMat, dropGeo, dropMat, leafGeo, leafMat, Q, quadGeo, quadMat, sliceGeo, sliceMat } from './shapes';
import { CameraShake } from './shake';

export type FxQuality = 'low' | 'medium' | 'high';
const SCALE: Record<FxQuality, number> = { low: 0.4, medium: 0.7, high: 1 }, DRIFT: Record<FxQuality, number> = { low: 0, medium: 0.6, high: 1 };
const TAU = Math.PI * 2, CREAM = rgb('cream')[0], INKY = rgb('#5b4634'), LIME = rgb('sprout', 'leaf'), HOT = rgb('white', 'butter'), SOUP = rgb('carrot', 'honey', 'tomato');

/** Something that keeps shedding particles while it moves. */
interface Emitter { who: Character | null; kind: 'launch' | 'flutter' | 'dive'; t: number; acc: number; near: number }

/** All particles and screen shake. Five instanced draw calls at most, pools allocated once. */
export class Fx {
  group = new Group();
  /** Trauma, 0..1. Camera motion is its square. */
  shake = 0;
  quality: FxQuality = 'high';
  /** No shake, no white flash, fewer and calmer particles. */
  reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Colours of kicked-up dust; ambient() sets it too. */
  theme: ThemeId = 'garden';

  private rand = makeRng(0xf00d);
  private pools: Pool[]; private quads: ShaderMaterial;
  private emitters: Emitter[] = Array.from({ length: 24 }, () => ({ who: null, kind: 'launch', t: 0, acc: 0, near: 1 }));
  private eye = new Vector3(); private look = new Vector3(0, 0, -1); private shaker = new CameraShake(); private dt = 1 / 60;
  // context for the event being drawn: detail 0..1, floor to land on, start delay, colour override
  private lod = 1; private crowd = 0; private floor = F.NO_FLOOR; private delay = 0; private tint: Rgb[] | null = null;
  private drift = false; private driftTheme: ThemeId | null = null; private driftScale = 0; private focus = new Vector3();

  constructor(private scene: Scene) {
    this.quads = quadMat(); const r = this.rand;
    this.pools = [
      new Pool(320, clodGeo(), clodMat(), 'spin', 0, r), new Pool(110, sliceGeo(), sliceMat(), 'spin', 0, r), new Pool(380, leafGeo(), leafMat(), 'spin', 0, r),
      new Pool(230, dropGeo(), dropMat(), 'aligned', 0, r), new Pool(460, quadGeo(), this.quads, 'quad', 20, r),
    ];
    for (const p of this.pools) this.group.add(p.mesh);
    scene.add(this.group);
  }
  /** Live particles, ambient included. */
  get live() { let n = 0; for (const p of this.pools) n += p.n; return n; }

  // --- spawning
  private range(r: readonly [number, number]) { return r[0] + (r[1] - r[0]) * this.rand(); }
  /** How many to spawn of something that looks right at `n` up close. */
  private count(n: number) { const v = n * this.lod * SCALE[this.quality] * (this.reducedMotion ? 0.6 : 1), i = Math.floor(v); return i + (this.rand() < v - i ? 1 : 0); }
  /** One particle. Returns its offset in pool k.pool. */
  private put(k: Kind, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1): number {
    const pool = this.pools[k.pool], s = pool.s, o = pool.add(), r = this.rand, cs = this.tint ?? (k.colors.length ? k.colors : THEME_FX[this.theme].dust), c = cs[Math.floor(r() * cs.length)], shade = k.pool === QUAD ? 1 : 0.88 + r() * 0.24;
    s[o + F.PX] = x; s[o + F.PY] = y; s[o + F.PZ] = z; s[o + F.VX] = vx; s[o + F.VY] = vy; s[o + F.VZ] = vz;
    s[o + F.AGE] = -this.delay; s[o + F.LIFE] = this.range(k.life); s[o + F.S0] = this.range(k.size) * scale; s[o + F.S1] = s[o + F.S0] * k.end;
    s[o + F.ATTACK] = k.attack; s[o + F.RELEASE] = k.release; s[o + F.FADE] = k.fade; s[o + F.GRAV] = k.grav; s[o + F.DRAG] = k.drag; s[o + F.ANG] = k.roll ? r() * TAU : 0; s[o + F.SPIN] = k.spin * (k.shape === Q.SWISH && k.pool === QUAD ? 1 : r() * 2 - 1);
    let ax = 0, ay = 0, az = 0;
    if (k.pool === DROP || (k.pool === QUAD && k.shape === Q.STREAK)) ay = 1;
    else if (k.pool !== QUAD) { ay = r() * 2 - 1; const a = r() * TAU, h = Math.sqrt(1 - ay * ay); ax = Math.cos(a) * h; az = Math.sin(a) * h; }
    s[o + F.AX] = ax; s[o + F.AY] = ay; s[o + F.AZ] = az; s[o + F.FLOOR] = k.bounce === 0 ? F.NO_FLOOR : this.floor; s[o + F.BOUNCE] = k.bounce; s[o + F.MODE] = F.FREE;
    s[o + F.SWAY] = k.sway; s[o + F.PHASE] = r() * TAU; s[o + F.R] = c[0] * shade; s[o + F.G] = c[1] * shade; s[o + F.B] = c[2] * shade; s[o + F.ALPHA] = k.alpha;
    s[o + F.SHAPE] = k.pool === SLICE && r() < 0.4 ? 1 : k.shape; s[o + F.P] = this.range(k.p); s[o + F.QQ] = this.range(k.q); s[o + F.W] = k.r >= 0 ? k.r : r(); s[o + F.STRETCH] = k.stretch;
    return o;
  }
  /** Flat on the ground (or in the plane with the given normal), centred on the point. `size` is the final radius. */
  private hoop(k: Kind, x: number, y: number, z: number, size: number, vy = 0, nx = 0, ny = 1, nz = 0) {
    const o = this.put(k, x, y + 0.05, z, 0, vy, 0, size / (((k.size[0] + k.size[1]) / 2) * k.end)), s = this.pools[QUAD].s; s[o + F.AX] = nx; s[o + F.AY] = ny; s[o + F.AZ] = nz; s[o + F.ALPHA] *= 0.3 + 0.7 * this.lod; return o;
  }
  /** `n` thrown outward from a circle, evenly spaced with some jitter. */
  private around(k: Kind, n: number, x: number, y: number, z: number, radius: number, out: number, up: number, scale = 1) {
    n = this.count(n); const a0 = this.rand() * TAU;
    for (let i = 0; i < n; i++) { const a = a0 + ((i + this.rand() * 0.6) / n) * TAU, j = 0.7 + this.rand() * 0.6, c = Math.cos(a), s = Math.sin(a); this.put(k, x + c * radius, y, z + s * radius, c * out * j, up * (0.6 + this.rand() * 0.8), s * out * j, scale); }
  }
  /** `n` thrown along (dx,dy,dz), which carries the speed; spread 0 = straight, 1 = wide. */
  private spray(k: Kind, n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, from = 0.2, scale = 1) {
    n = this.count(n); const v = Math.hypot(dx, dy, dz) * spread, r = this.rand;
    for (let i = 0; i < n; i++) { const j = 0.55 + r() * 0.75; this.put(k, x + (r() - 0.5) * 2 * from, y + (r() - 0.5) * 2 * from, z + (r() - 0.5) * 2 * from, dx * j + (r() * 2 - 1) * v, dy * j + (r() * 2 - 1) * v, dz * j + (r() * 2 - 1) * v, scale); }
  }
  /** `n` in every direction from a point. */
  private ball(k: Kind, n: number, x: number, y: number, z: number, speed: number, radius = 0.2, lift = 0, scale = 1) {
    n = this.count(n); const r = this.rand;
    for (let i = 0; i < n; i++) { const u = r() * 2 - 1, a = r() * TAU, h = Math.sqrt(1 - u * u), cx = Math.cos(a) * h, cz = Math.sin(a) * h, j = speed * (0.6 + r() * 0.7); this.put(k, x + cx * radius, y + u * radius, z + cz * radius, cx * j, u * j + lift, cz * j, scale); }
  }
  /** Big leaves unfolding out of the ground. */
  private unfurl(x: number, y: number, z: number, n: number, tilt: number, scale: number) {
    const a0 = this.rand() * TAU, s = this.pools[LEAVES].s;
    for (let i = 0; i < n; i++) {
      // face the leaf outward (yaw), then lean it out (tilt): one axis-angle from the two quaternions
      const a = a0 + (i / n) * TAU, th = tilt * (0.8 + this.rand() * 0.4), sy = Math.sin(a / 2), cy = Math.cos(a / 2), st = Math.sin(th / 2), ct = Math.cos(th / 2), qx = st * cy, qy = ct * sy, qz = -st * sy, qw = ct * cy, m = Math.hypot(qx, qy, qz) || 1;
      const o = this.put(KIND.sprout, x + Math.sin(a) * 0.12, y - 0.05, z + Math.cos(a) * 0.12, 0, 0, 0, scale);
      s[o + F.AX] = qx / m; s[o + F.AY] = qy / m; s[o + F.AZ] = qz / m; s[o + F.ANG] = 2 * Math.atan2(m, qw); s[o + F.SPIN] = 0;
    }
  }
  private emitter(who: Character, kind: Emitter['kind'], t: number) {
    let best = this.emitters[0]; for (const e of this.emitters) { if (e.who === who) { best = e; break; } if (e.t < best.t) best = e; }
    best.who = who; best.kind = kind; best.t = t; best.acc = 0; best.near = this.lod;
  }
  private kick(amount: number) { if (!this.reducedMotion) this.shake = Math.min(1, Math.max(this.shake, amount) + 0.3 * Math.min(this.shake, amount)); }
  private detail(x: number, y: number, z: number) { const d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z), front = (x - this.eye.x) * this.look.x + (y - this.eye.y) * this.look.y + (z - this.eye.z) * this.look.z; return d > 80 || (front < -3 && d > 6) ? 0 : clamp(1.25 - d / 48, 0.2, 1); }

  // --- events
  /** isMe: caused by / happening to the local player. */
  onEvent(e: GameEvent, isMe: boolean) {
    const { x, y, z, who, power } = e, K = KIND, me = isMe ? 1 : 0; this.lod = isMe ? 1 : (this.detail(x, y, z) * 0.85) / (1 + this.crowd * 0.09); if (this.lod <= 0) return; if (!isMe && who) this.crowd++;
    this.floor = y; this.delay = 0; this.tint = null; const vx = who ? who.vel.x : 0, vz = who ? who.vel.z : 0, sp = Math.hypot(vx, vz), dx = sp > 0.5 ? vx / sp : 0, dz = sp > 0.5 ? vz / sp : 0;
    switch (e.kind) {
      case 'jump':
        this.hoop(K.ring, x, y, z, 0.95); this.around(K.puff, 7, x - dx * 0.2, y + 0.12, z - dz * 0.2, 0.28, 2.6, 0.7, 0.9); this.spray(K.clod, 4, x, y + 0.1, z, -dx * 2, 4, -dz * 2, 0.35, 0.2, 0.7); break;
      case 'land': {
        const k = clamp((power - 3) / 17, 0, 1), n = who?.groundN; this.hoop(K.ring, x, y, z, 1.1 + 1.7 * k, 0, n?.x ?? 0, n?.y || 1, n?.z ?? 0);
        this.around(K.puff, 6 + 9 * k, x, y + 0.12, z, 0.35, 3 + 4.5 * k, 0.5 + k, 0.85 + 0.55 * k); this.around(K.clod, 2 + 9 * k, x, y + 0.1, z, 0.3, 1.5 + 2.5 * k, 3 + 3.5 * k, 0.75 + 0.4 * k);
        if (k > 0.45) { this.delay = 0.07; this.hoop(K.ring, x, y, z, 1.6 + 2.4 * k); if (isMe) this.kick(k * 0.42); } break;
      }
      case 'dive':
        this.spray(K.puff, 6, x - dx * 0.4, y + 0.2, z - dz * 0.4, -dx * 2.5, 1, -dz * 2.5, 0.35); this.spray(K.clod, 9, x, y + 0.1, z, -dx * 4, 4.5, -dz * 4, 0.3, 0.25); this.spray(K.streak, 6, x - dx * 0.4, y + 0.75, z - dz * 0.4, dx * 9, 1.4, dz * 9, 0.03, 0.55);
        if (who) this.emitter(who, 'dive', 0.34); break;
      case 'bonk': {
        const k = clamp(power / 14, 0.5, 1.3) * (isMe ? 1.25 : 0.85), hx = x - dx * 0.45, hy = y + 0.85, hz = z - dz * 0.45; if (who && who.airT > 0.12) this.floor = F.NO_FLOOR;
        this.ball(K.puff, 5, hx, hy, hz, 4 * k, 0.4, 0, 0.9); this.ball(K.slice, 9 * k, hx, hy, hz, 6.5, 0.3, 4, 0.8 + 0.25 * k); this.ball(K.leaf, 13 * k, hx, hy, hz, 11, 0.4, 4, 1.15); this.ball(K.clod, 5 * k, hx, hy, hz, 5, 0.3, 4);
        const n = this.count(11 * k), a0 = this.rand() * TAU, rx = -this.look.z, rz = this.look.x, rl = Math.hypot(rx, rz) || 1; // spikes fan out in the plane of the screen
        for (let i = 0; i < n; i++) { const a = a0 + ((i + this.rand() * 0.5) / n) * TAU, c = Math.cos(a) / rl, s = Math.sin(a), v = 13 * k; this.put(K.spike, hx + rx * c * 0.9 * k, hy + s * 0.9 * k, hz + rz * c * 0.9 * k, rx * c * v, s * v, rz * c * v, 0.9 * k); }
        const o = this.put(K.burst, hx, hy, hz, 0, 0.6, 0, k), s = this.pools[QUAD].s; if (this.reducedMotion) { s[o + F.P] = 0; s[o + F.ALPHA] = 0.8; } else if (!isMe) s[o + F.P] = 0.08;
        if (isMe) { this.delay = 0.03; this.tint = HOT; this.hoop(K.ring, x, y, z, 2.6); this.kick(0.5 + 0.22 * clamp(power / 14, 0, 1)); } break;
      }
      case 'block':
        this.put(K.clang, x, y + 0.75, z, 0, 0, 0, 1 + 0.2 * me); this.hoop(K.ring, x, y, z, 2.1); this.around(K.clod, 13, x, y + 0.1, z, 0.4, 3, 5); this.around(K.puff, 6, x, y + 0.12, z, 0.4, 2.8, 0.5); this.ball(K.glint, 5, x, y + 0.9, z, 5, 0.6, 1); if (isMe) this.kick(0.32); break;
      case 'bounce': {
        const k = clamp(power / 18, 0.4, 1.2), rings = isMe ? 3 : this.lod * k > 0.45 ? 2 : this.lod * k > 0.24 ? 1 : 0;
        for (let i = 0; i < rings; i++) { this.delay = i * 0.055; const o = this.hoop(K.spring, x, y + 0.05 + i * 0.12, z, (1.75 - i * 0.38) * (0.75 + 0.35 * k), (2 + i * 4) * k), c = K.spring.colors[i], s = this.pools[QUAD].s; s[o + F.R] = c[0]; s[o + F.G] = c[1]; s[o + F.B] = c[2]; }
        this.delay = 0; this.around(K.puff, 5, x, y + 0.1, z, 0.5, 3, 0.6, 0.8); this.around(K.leafBit, 5 * k, x, y + 0.2, z, 0.4, 3, 7); break;
      }
      case 'launch':
        this.hoop(K.ring, x, y, z, 2.2); this.hoop(K.swish, x, y + 0.4, z, 1.3, 5); this.around(K.puff, 9, x, y + 0.15, z, 0.4, 3.4, 0.6, 1.1); this.spray(K.streak, 6, x, y + 0.8, z, vx, Math.max(6, who ? who.vel.y * 0.7 : 6), vz, 0.03, 0.5, 1.2); if (who) this.emitter(who, 'launch', 0.75); if (isMe) this.kick(0.26); break;
      case 'flutter':
        this.floor = F.NO_FLOOR; this.around(K.leafBit, 6, x, y + 1.75, z, 0.35, 3.5, 1.2); if (this.lod > 0.5) this.hoop(K.swish, x, y + 1.7, z, 1.05); if (who) this.emitter(who, 'flutter', 0.55); break;
      case 'plant':
        this.hoop(K.ring, x, y, z, 1.15); this.around(K.clod, 13, x, y + 0.05, z, 0.42, 1.9, 5, 1.05); this.tint = K.brown.colors; this.around(K.puff, 7, x, y + 0.12, z, 0.45, 1.8, 0.8); break;
      case 'unplant':
        this.around(K.clod, 9, x, y + 0.1, z, 0.25, 1.6, 6.5, 0.9); this.around(K.leafBit, 4, x, y + 0.2, z, 0.25, 2, 5); this.tint = K.brown.colors; this.around(K.puff, 5, x, y + 0.15, z, 0.3, 1.5, 1.6); break;
      case 'shove': {
        const f = who && sp <= 0.5 ? 1 : 0, sx = dx - f * Math.sin(who?.yaw ?? 0), sz = dz - f * Math.cos(who?.yaw ?? 0), hx = x + sx * 0.7, hz = z + sz * 0.7;
        this.hoop(K.ring, hx, y + 0.7, hz, 1.25, 0, sx, 0, sz); this.spray(K.spike, 8, hx, y + 0.8, hz, sx * 13, 1.5, sz * 13, 0.35, 0.35, 1.6); this.spray(K.leaf, 8, hx, y + 0.8, hz, sx * 8, 3, sz * 8, 0.35); this.spray(K.puff, 5, hx, y + 0.5, hz, sx * 5, 0.5, sz * 5, 0.3); if (isMe) this.kick(0.24); break;
      }
      case 'fall':
        this.floor = F.NO_FLOOR; this.hoop(K.ring, x, y + 0.2, z, 1.7); this.around(K.puff, 8, x, y + 0.4, z, 0.35, 2.4, 2.6, 1.3); this.spray(K.leafBit, 6, x, y + 0.6, z, 0, 9, 0, 0.3); this.spray(K.streak, 4, x, y + 1.6, z, 0, -7, 0, 0.02, 0.5); break;
      case 'respawn': {
        const g = y - 1.15; this.floor = g; this.unfurl(x, g, z, 5, 0.85, 1); this.hoop(K.ring, x, g, z, 1.7); this.around(K.clod, 15, x, g + 0.1, z, 0.35, 2.4, 6.5, 1.1); this.tint = K.brown.colors; this.around(K.puff, 7, x, g + 0.15, z, 0.45, 2.4, 0.7); this.tint = null; this.delay = 0.12; this.around(K.glint, 6, x, g + 0.5, z, 0.6, 1.4, 4.5, 0.8); break;
      }
      case 'finish': this.burstConfetti(x, y + 1.4, z, who && who.place === 1 ? 1.4 : isMe ? 1.1 : 0.6); this.floor = y; this.hoop(K.ring, x, y, z, 2.4); this.around(K.glint, 7, x, y + 1, z, 0.7, 3, 4.5); break;
      case 'out': {
        this.floor = F.NO_FLOOR; this.around(K.stink, 4, x, y + 0.9, z, 0.5, 0.8, 1.6); this.ball(K.brown, 13, x, y + 0.7, z, 5.5, 0.35, 1.6); this.around(K.clod, 13, x, y + 0.5, z, 0.3, 4, 7.5, 1.15); this.around(K.deadLeaf, 12, x, y + 0.6, z, 0.3, 6, 8); this.hoop(K.ring, x, y + 0.1, z, 2.3);
        const n = Math.max(isMe ? 3 : 0, this.count(6)), s = this.pools[QUAD].s; this.delay = 0.3; for (let i = 0; i < n; i++) { const hx = x + (this.rand() - 0.5) * 1.8, hy = y + 0.9 + this.rand() * 1.3, hz = z + (this.rand() - 0.5) * 1.8, o = this.put(K.fly, hx, hy, hz); s[o + F.MODE] = F.BUZZ; s[o + F.HX] = hx; s[o + F.HY] = hy; s[o + F.HZ] = hz; }
        if (isMe) this.kick(0.6); break;
      }
      case 'checkpoint':
        if (!isMe) this.lod *= 0.45; this.tint = LIME; this.hoop(K.ring, x, y, z, 2.3); this.delay = 0.08; this.hoop(K.ring, x, y + 0.7, z, 1.6, 2.5); this.delay = 0; this.tint = null; this.around(K.petal, 9, x, y + 0.4, z, 0.6, 2, 7); this.around(K.leaf, 5, x, y + 0.4, z, 0.6, 2, 6.5); this.around(K.glint, 7, x, y + 0.6, z, 0.8, 1, 4.5); break;
      case 'score': this.around(K.glint, 7, x, y + 1.1, z, 0.55, 1.6, 4.2, 1.15); this.hoop(K.swish, x, y + 0.4, z, 0.9, 5); break;
      case 'slam': {
        const k = clamp(power, 0.5, 2) ** 0.5; this.around(K.puff, 22, x, y + 0.25, z, 1.5 * k, 9 * k, 1.2, 2.1 * k); this.around(K.clod, 18, x, y + 0.15, z, 1.5 * k, 4.5 * k, 8, 1.35); this.around(K.puff, 8, x, y + 0.3, z, 1.2 * k, 4 * k, 3, 1.8);
        this.hoop(K.ring, x, y, z, 5.2 * k); this.delay = 0.08; this.hoop(K.ring, x, y, z, 3.8 * k);
        this.kick(0.72 * k * clamp(1 - (Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) - 7) / 28, 0, 1) ** 1.5); break;
      }
      case 'splash': {
        const k = clamp(power, 0.6, 12) ** 0.35; if (this.theme === 'soup') this.tint = SOUP; this.hoop(K.ripple, x, y, z, 2.1 * k); this.delay = 0.16; this.hoop(K.ripple, x, y, z, 1.5 * k); this.delay = 0;
        this.around(K.foam, 9, x, y + 0.1, z, 0.4, 2.6 * k, 2.2, 1.1); this.around(K.drop, 20 * k, x, y + 0.1, z, 0.35, 2.6 * k, 8 * k); this.around(K.drop, 7 * k, x, y + 0.1, z, 0.15, 0.8, 10.5 * k, 1.15); break;
      }
      case 'pop':
        this.around(K.steam, 6, x, y + 0.2, z, 0.6, 1.2, 2.2, 1.2); this.around(K.puff, 8, x, y + 0.15, z, 0.9, 3.5, 0.6); this.around(K.crumb, 22, x, y + 0.1, z, 0.7, 2.8, 9.5, 1.15); this.around(K.streak, 9, x, y + 0.5, z, 1, 0.8, 9, 1.2); this.hoop(K.ring, x, y, z, 2.6); break;
      case 'fire': this.floor = F.NO_FLOOR; this.ball(K.puff, 8, x, y, z, 4.5, 0.6, 0.3, 1.15); this.ball(K.spike, 6, x, y, z, 9, 0.8); break;
      case 'crumble':
        this.floor = F.NO_FLOOR; if (power < 0.8) { this.around(K.crumb, 9, x, y + 0.05, z, 0.9, 1.4, 2.6); this.around(K.puff, 4, x, y - 0.1, z, 1, 1.2, 0.2, 0.8); }
        else { this.around(K.puff, 6, x, y - 0.5, z, 0.9, 2.4, 0.2, 1.2); this.around(K.slab, 10, x, y + 0.1, z, 0.7, 2.4, 5); this.around(K.crumb, 24, x, y + 0.1, z, 0.9, 2.8, 6.5, 1.25); } break;
    }
  }

  /** Petals, seeds and leaves thrown up like a fountain. amount 1 = one happy rootling. */
  confetti(x: number, y: number, z: number, amount = 1) { this.lod = 1; this.floor = F.NO_FLOOR; this.delay = 0; this.tint = null; this.burstConfetti(x, y, z, amount); }
  private burstConfetti(x: number, y: number, z: number, amount: number) {
    const K = KIND, keep = this.floor; this.floor = F.NO_FLOOR; amount = Math.min(amount, 3); const w = 0.45 + 0.2 * amount;
    this.around(K.petal, 34 * amount, x, y, z, 0.2 * w, 4.5 * w, 12); this.around(K.petal, 20 * amount, x, y, z, 0.3 * w, 9 * w, 9); this.around(K.leaf, 10 * amount, x, y, z, 0.3, 7 * w, 11, 0.8); this.around(K.seed, 26 * amount, x, y, z, 0.2, 5.5 * w, 9.5); this.around(K.glint, 7 * amount, x, y, z, 0.5, 4 * w, 6); this.floor = keep;
  }

  // --- helpers for the app to call every frame
  /** Call each frame for a grounded runner; spacing is worked out from speed and frame time. */
  runDust(x: number, y: number, z: number, speed: number) {
    if (speed < 4 || this.rand() > this.dt * speed * 1.15) return; this.lod = this.detail(x, y, z); if (this.rand() > this.lod * SCALE[this.quality]) return;
    this.floor = y; this.delay = 0; this.tint = null; const r = this.rand; this.put(KIND.puff, x + (r() - 0.5) * 0.4, y + 0.1, z + (r() - 0.5) * 0.4, (r() - 0.5) * 1.2, 0.8, (r() - 0.5) * 1.2, 0.5 + speed * 0.025); if (r() < 0.25) this.put(KIND.clod, x, y + 0.08, z, (r() - 0.5) * 2, 3, (r() - 0.5) * 2, 0.6);
  }
  /** Call each frame for anything moving fast (thrown food, a launched rootling). `amount` scales density. */
  trail(x: number, y: number, z: number, vx: number, vy: number, vz: number, amount = 1) {
    const v = Math.hypot(vx, vy, vz); if (v < 3 || this.rand() > this.dt * 34 * amount) return; this.lod = this.detail(x, y, z); if (this.rand() > this.lod * SCALE[this.quality]) return; this.floor = F.NO_FLOOR; this.delay = 0; this.tint = null;
    const r = this.rand, j = 0.45; this.put(KIND.streak, x + (r() * 2 - 1) * j, y + (r() * 2 - 1) * j, z + (r() * 2 - 1) * j, vx * 0.3, vy * 0.3, vz * 0.3, 1.2); if (r() < 0.45) this.put(KIND.puff, x, y, z, vx * 0.1, vy * 0.1, vz * 0.1, 0.8);
  }
  /** Drifting pollen, flour, steam or petals. Call once per level or every frame; ambient(null) stops it. */
  ambient(theme: ThemeId | null, focus?: Vector3) { this.drift = !!theme; if (theme) this.theme = theme; if (focus) this.focus.copy(focus); }
  /** Drop every live particle, e.g. between rounds. Ambient drift refills itself. */
  clear() { for (const p of this.pools) p.clear(); for (const e of this.emitters) { e.who = null; e.t = 0; } this.shake = this.crowd = 0; this.driftTheme = null; }

  private refillDrift(cx: number, cy: number, cz: number) {
    const want = this.drift ? DRIFT[this.quality] * (this.reducedMotion ? 0.4 : 1) : 0, theme = this.drift ? this.theme : null; if (theme === this.driftTheme && want === this.driftScale) return;
    this.driftTheme = theme; this.driftScale = want; for (const p of this.pools) p.clear(F.AMBIENT); if (!theme) return;
    const r = this.rand, calm = this.reducedMotion ? 0.4 : 1; this.lod = 1; this.floor = F.NO_FLOOR; this.delay = 0;
    for (const d of THEME_FX[theme].drift) for (let i = Math.round(d.n * want); i > 0; i--) {
      this.tint = d.colors; const o = this.put(d.kind, cx + (r() * 2 - 1) * F.BOX[0], cy + (r() * 2 - 1) * F.BOX[1], cz + (r() * 2 - 1) * F.BOX[2], d.wind[0] * calm * (0.6 + r() * 0.8), d.wind[1] * calm * (0.6 + r() * 0.8), d.wind[2] * calm * (0.6 + r() * 0.8)), s = this.pools[d.kind.pool].s;
      s[o + F.MODE] = F.AMBIENT; s[o + F.LIFE] = 1e8; s[o + F.AGE] = 0;
    }
    this.tint = null;
  }
  private shed(dt: number) {
    const K = KIND; this.delay = 0; this.tint = null; this.floor = F.NO_FLOOR;
    for (const e of this.emitters) {
      const c = e.who; if (!c) continue; e.t -= dt; if (e.t <= 0 || !c.active || (e.kind === 'flutter' ? !c.fluttering && e.t < 0.5 : c.grounded && e.t < 0.6)) { e.who = null; e.t = 0; continue; }
      this.lod = e.near; e.acc += dt * (e.kind === 'flutter' ? 26 : 34) * e.near * SCALE[this.quality]; const { x, y, z } = c.pos, v = c.vel, r = this.rand;
      while (e.acc >= 1) {
        e.acc -= 1; const a = r() * TAU, cx = Math.cos(a), cz = Math.sin(a);
        if (e.kind === 'flutter') { this.put(K.leafBit, x + cx * 0.4, y + 1.7, z + cz * 0.4, -cz * 4 + cx * 1.5, 0.6, cx * 4 + cz * 1.5); if (e.near > 0.5 && r() < 0.22) this.hoop(K.swish, x, y + 1.65, z, 0.95); }
        else { this.put(K.streak, x + cx * 0.45, y + 0.3 + r() * 0.9, z + cz * 0.45, v.x * 0.35, v.y * 0.35, v.z * 0.35, e.kind === 'launch' ? 1.4 : 1); if (r() < 0.5) this.put(K.puff, x + cx * 0.15, y + 0.2, z + cz * 0.15, v.x * 0.12, v.y * 0.12, v.z * 0.12, e.kind === 'launch' ? 1 : 0.7); if (r() < 0.15) this.put(K.leafBit, x, y + 1, z, cx, 0.5, cz); }
      }
    }
  }

  /** Call once per frame after the camera is posed. */
  update(t: number, dt: number, camera: Camera) {
    this.dt = dt; this.crowd *= Math.exp(-3 * dt); this.eye.copy(camera.position); this.look.set(0, 0, -1).applyQuaternion(camera.quaternion); this.quads.uniforms.uTime.value = t % 1000;
    // centre of the ambient box: between the camera and what it watches
    const far = this.focus.distanceToSquared(this.eye) > 900, cx = far ? this.eye.x + this.look.x * 8 : (this.eye.x + this.focus.x) / 2, cy = (far ? this.eye.y : (this.eye.y + this.focus.y) / 2) + 1.5, cz = far ? this.eye.z + this.look.z * 8 : (this.eye.z + this.focus.z) / 2;
    if (dt > 0) { this.refillDrift(cx, cy, cz); this.shed(dt); for (const p of this.pools) p.update(dt, cx, cy, cz); }
    if (this.reducedMotion) this.shake = 0;
    this.shaker.apply(camera, clamp(this.shake, 0, 1), dt); this.shake = Math.max(0, this.shake - dt * 1.7);
  }
  dispose() { this.scene.remove(this.group); for (const p of this.pools) p.dispose(); }
}
