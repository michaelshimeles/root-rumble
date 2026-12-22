import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CylinderGeometry, Euler, Group, Material, Matrix4, Mesh, type MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mat } from '../art/palette';
import { makeRng, type Rng } from '../core/rng';
import { Collider, SURFACES, type Shape, type Surface, type SurfaceName } from '../physics/collider';
import type { Character } from '../physics/character';
import { World } from '../physics/world';
import type { LevelDef } from '../levels/types';
import { freeTree, fuse, refine } from './lod';
import { roundBox } from './roundbox';

export interface PrimOpts {
  x?: number; y?: number; z?: number;     // CENTRE of the primitive, local to its body
  rx?: number; ry?: number; rz?: number;  // radians, XYZ order
  q?: Quaternion;                         // overrides rx/ry/rz
  color?: string;                         // palette name or hex
  mat?: Material;                         // overrides color
  surface?: SurfaceName | Partial<Surface>;
  knock?: number; knockUp?: number; knockAlways?: boolean;
  ghost?: boolean;                        // visual only
  hidden?: boolean;                       // collider only
  shadow?: boolean;                       // default true
  round?: number;                         // corner radius for boxes
  tag?: string;
}
export interface Prim { mesh: Mesh | null; collider: Collider | null }
interface Attached { c: Collider; lp: Vector3; lq: Quaternion }
const _e = new Euler(), _v = new Vector3(), _q = new Quaternion();

function surfaceOf(s: PrimOpts['surface']): Surface {
  return !s ? SURFACES.normal : typeof s === 'string' ? SURFACES[s] : { ...SURFACES.normal, ...s };
}

/** A rigid group of visuals + colliders. Static root body, or animated by calling move() every step. */
export class Body {
  node = new Group();
  pos = new Vector3(); quat = new Quaternion();
  prevPos = new Vector3(); prevQuat = new Quaternion();
  parts: Attached[] = [];
  constructor(public level: Level, x = 0, y = 0, z = 0, ry = 0, public dynamic = false) {
    this.pos.set(x, y, z); this.quat.setFromAxisAngle(_v.set(0, 1, 0), ry);
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    this.node.position.copy(this.pos); this.node.quaternion.copy(this.quat);
    level.group.add(this.node);
  }
  private add(shape: Shape, geo: () => BufferGeometry, o: PrimOpts): Prim {
    const lp = new Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0);
    const lq = o.q ? o.q.clone() : new Quaternion().setFromEuler(_e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0));
    let mesh: Mesh | null = null, collider: Collider | null = null;
    if (!o.hidden) {
      mesh = new Mesh(geo(), o.mat ?? mat(o.color ?? 'cream'));
      mesh.position.copy(lp); mesh.quaternion.copy(lq);
      mesh.castShadow = o.shadow !== false; mesh.receiveShadow = true;
      this.node.add(mesh);
    }
    if (!o.ghost) {
      collider = new Collider(shape);
      collider.surface = surfaceOf(o.surface);
      collider.knock = o.knock ?? 0; collider.knockUp = o.knockUp ?? 5; collider.knockAlways = o.knockAlways ?? false;
      collider.dynamic = this.dynamic; collider.tag = o.tag ?? '';
      this.attach(collider, lp, lq);
    }
    return { mesh, collider };
  }
  attach(c: Collider, lp = new Vector3(), lq = new Quaternion()) {
    this.parts.push({ c, lp, lq }); this.level.world.colliders.push(c);
    c.place(_v.copy(lp).applyQuaternion(this.quat).add(this.pos), _q.copy(this.quat).multiply(lq));
    return c;
  }
  box(w: number, h: number, d: number, o: PrimOpts = {}): Prim {
    const r = Math.min(o.round ?? 0.18, w / 2.05, h / 2.05, d / 2.05);
    return this.add({ type: 'box', hx: w / 2, hy: h / 2, hz: d / 2 }, () => (r < 0.02 ? new BoxGeometry(w, h, d) : (o.mat as MeshStandardMaterial | undefined)?.map ? new RoundedBoxGeometry(w, h, d, 2, r) : roundBox(w, h, d, r)), o);
  }
  cyl(r: number, h: number, o: PrimOpts = {}): Prim {
    return this.add({ type: 'cylinder', r, hh: h / 2 }, () => new CylinderGeometry(r, r, h, Math.round(Math.min(48, 14 + r * 6))), o);
  }
  sphere(r: number, o: PrimOpts = {}): Prim {
    return this.add({ type: 'sphere', r }, () => new SphereGeometry(r, 24, 16), o);
  }
  /** Local Y axis; `len` is the straight section, total height is len + 2r */
  capsule(r: number, len: number, o: PrimOpts = {}): Prim {
    return this.add({ type: 'capsule', r, hh: len / 2 }, () => new CapsuleGeometry(r, len, 6, 18), o);
  }
  /** Any visual with no collision. */
  decor<T extends Object3D>(obj: T, x = 0, y = 0, z = 0, ry = 0, scale = 1): T {
    obj.position.set(x, y, z); obj.rotation.y = ry; obj.scale.multiplyScalar(scale); this.node.add(obj); return obj;
  }
  /** Set the pose for this step (WORLD space). Call from an onStep callback, every step, even when still. */
  move(p: Vector3, q: Quaternion, dt: number) {
    this.pos.copy(p); this.quat.copy(q);
    for (const a of this.parts) a.c.move(_v.copy(a.lp).applyQuaternion(q).add(p), _q.copy(q).multiply(a.lq), dt);
  }
  /** Jump to a pose with zero velocity (resets, recycled projectiles). */
  teleport(p: Vector3, q: Quaternion = this.quat) {
    this.pos.copy(p); this.quat.copy(q); this.prevPos.copy(p); this.prevQuat.copy(q);
    for (const a of this.parts) a.c.place(_v.copy(a.lp).applyQuaternion(q).add(p), _q.copy(q).multiply(a.lq));
  }
  set enabled(on: boolean) { this.node.visible = on; for (const a of this.parts) a.c.enabled = on; }
  get enabled() { return this.node.visible; }
}

export interface NavNode {
  x: number; y: number; z: number;
  /** arrival radius, default 1.6 */
  r?: number;
  /** bots spread sideways by up to this much so they do not queue, default 1.2 */
  spread?: number;
  /** how to LEAVE this node toward the next one */
  act?: 'run' | 'jump' | 'flutter' | 'dive';
  /** wait at this node until it returns true. t = level time. Bots misjudge it now and then. */
  go?: (t: number) => boolean;
  /** indexes of possible next nodes; default is the following one */
  next?: number[];
}
export interface Checkpoint { x: number; y: number; z: number; w: number; yaw: number }
export interface Arena {
  center: Vector3; radius: number;
  /** good places to be right now (safe pads, sunbeams, pickups); bots pick a near one */
  goals?: (c: Character) => Vector3[];
  /** bad places to be right now or very soon */
  dangers?: (c: Character) => { x: number; z: number; r: number }[];
}

/** The level under construction AND at runtime. Everything a LevelDef.build() needs hangs off this. */
export class Level {
  group = new Group();
  world = new World();
  t = 0;
  rng: Rng;
  root: Body;
  bodies: Body[] = [];
  steps: ((t: number, dt: number) => void)[] = [];
  frames: ((t: number, dt: number) => void)[] = [];
  spawns: { x: number; y: number; z: number; yaw: number }[] = [];
  checkpoints: Checkpoint[] = [];
  nav: NavNode[] = [];
  arena: Arena | null = null;
  finish: { x: number; y: number; z: number; w: number; h: number; d: number } | null = null;
  killY = -8;
  /** fly-over path for the intro camera; auto-made from nav if empty */
  flyover: { from: [number, number, number]; look: [number, number, number] }[] = [];
  /** 0 at kickoff, 1 at time-up; survival levels ramp difficulty with it */
  heat = 0;
  /** ready | play | over. Hazards that hurt should idle until 'play'. */
  phase: 'ready' | 'play' | 'over' = 'ready';
  /** State that depends on who stood where. The server sends get() a few times a second and clients set() it. */
  synced: { get: () => number[]; set: (a: number[]) => void }[] = [];
  /** Skip everything that is only for looking at (servers, simulations). */
  static headless = false;

  constructor(public def: LevelDef, public seed = 1) {
    this.rng = makeRng(seed);
    this.root = new Body(this);
    def.build(this);
    if (!Level.headless) this.bake();
  }
  // --- static geometry, world coordinates
  box(w: number, h: number, d: number, o: PrimOpts = {}) { return this.root.box(w, h, d, o); }
  cyl(r: number, h: number, o: PrimOpts = {}) { return this.root.cyl(r, h, o); }
  sphere(r: number, o: PrimOpts = {}) { return this.root.sphere(r, o); }
  capsule(r: number, len: number, o: PrimOpts = {}) { return this.root.capsule(r, len, o); }
  decor<T extends Object3D>(obj: T, x = 0, y = 0, z = 0, ry = 0, scale = 1) { return this.root.decor(obj, x, y, z, ry, scale); }
  /** Slab whose walking surface is at y = top. */
  floor(x: number, z: number, w: number, d: number, top = 0, o: PrimOpts & { h?: number } = {}) {
    const h = o.h ?? 1; return this.box(w, h, d, { ...o, x, y: top - h / 2, z });
  }
  /** Sloped slab; its walking surface runs from point a to point b. Keep slopes under ~40 degrees. */
  ramp(a: [number, number, number], b: [number, number, number], w: number, o: PrimOpts & { h?: number } = {}) {
    const h = o.h ?? 0.8, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-dx, -dz))
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.asin(dy / len)));
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    return this.box(w, h, len, { ...o, q, x: (a[0] + b[0]) / 2 - (up.x * h) / 2, y: (a[1] + b[1]) / 2 - (up.y * h) / 2, z: (a[2] + b[2]) / 2 - (up.z * h) / 2 });
  }
  /** A body you animate yourself. */
  body(x = 0, y = 0, z = 0, ry = 0): Body { const b = new Body(this, x, y, z, ry, true); this.bodies.push(b); return b; }
  /** Fixed 60 Hz, gameplay. Must be a function of t (plus seeded rng / who is standing where) so clients stay in sync. */
  onStep(f: (t: number, dt: number) => void) { this.steps.push(f); }
  /** Once per rendered frame, cosmetics only. Never runs headless. */
  onFrame(f: (t: number, dt: number) => void) { this.frames.push(f); }
  /**
   * Online play: register state that is NOT a pure function of t (sinking, crumbling, tilting, pickups).
   * get() must always return the same number of finite values. set() receives the server's values, up to ~0.2 s old:
   * ease toward them, and do not undo something a character standing here just caused.
   */
  sync(get: () => number[], set: (a: number[]) => void) { this.synced.push({ get, set }); }
  /** Invisible trigger volume. */
  zone(w: number, h: number, d: number, x: number, y: number, z: number, onTouch: (c: Character) => void): Collider {
    const c = new Collider({ type: 'box', hx: w / 2, hy: h / 2, hz: d / 2 });
    c.sensor = true; c.onTouch = onTouch; return this.root.attach(c, new Vector3(x, y, z));
  }
  // --- layout
  /** Start grid: `cols` wide, filling backwards (+z). Characters face yaw (0 = toward -z). */
  spawnGrid(x: number, y: number, z: number, cols = 8, gap = 1.5, n = 24) {
    for (let i = 0; i < n; i++) this.spawns.push({ x: x + ((i % cols) - (cols - 1) / 2) * gap, y, z: z + Math.floor(i / cols) * gap, yaw: 0 });
  }
  /** Evenly on a ring facing the centre. */
  spawnRing(x: number, y: number, z: number, r: number, n = 24) {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; this.spawns.push({ x: x + Math.sin(a) * r, y, z: z + Math.cos(a) * r, yaw: a }); }
  }
  checkpoint(x: number, y: number, z: number, w = 8, yaw = 0) { this.checkpoints.push({ x, y, z, w, yaw }); }
  /** Finish volume, centre at ground level. */
  finishLine(x: number, y: number, z: number, w = 10, d = 3, h = 6) { this.finish = { x, y, z, w, h, d }; }
  path(nodes: NavNode[]) { this.nav.push(...nodes); }
  addScore(c: Character, n: number) { if (this.phase !== 'play') return; c.score += n; }

  // --- runtime
  step(dt: number) {
    this.t += dt;
    for (const b of this.bodies) { b.prevPos.copy(b.pos); b.prevQuat.copy(b.quat); }
    for (const f of this.steps) f(this.t, dt);
  }
  frame(alpha: number, dt: number) {
    for (const b of this.bodies) { b.node.position.lerpVectors(b.prevPos, b.pos, alpha); b.node.quaternion.slerpQuaternions(b.prevQuat, b.quat, alpha); }
    for (const f of this.frames) f(this.t, dt);
  }
  /** Merge all plain meshes that share a material, per body, then add detail levels and chunks. Meshes with userData.keep (or children) stay separate. */
  private bake() {
    if (typeof document === 'undefined') return; // looks only
    const fused = new Set<Mesh>();
    for (const b of [this.root, ...this.bodies]) {
      b.node.updateMatrixWorld(true);
      const inv = new Matrix4().copy(b.node.matrixWorld).invert();
      const groups = new Map<string, Mesh[]>();
      b.node.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh || (m as any).isSkinnedMesh || (m as any).isInstancedMesh || Array.isArray(m.material) || m.children.length) return;
        for (let p: Object3D | null = m; p && p !== b.node; p = p.parent) if (p.userData.keep || !p.visible) return;
        const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.geometry.attributes.color?.itemSize ?? 0}`;
        (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
      });
      for (const ms of groups.values()) {
        if (ms.length < 2) continue;
        const out = new Mesh(fuse(ms, inv), ms[0].material); out.castShadow = ms[0].castShadow; out.receiveShadow = ms[0].receiveShadow;
        for (const m of ms) m.removeFromParent();
        b.node.add(out); if (b === this.root) fused.add(out);
      }
    }
    refine(this.group, this.root.node, fused);
  }
  dispose() {
    freeTree(this.group);
    this.group.removeFromParent();
  }
}
