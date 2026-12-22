import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, Object3D, PlaneGeometry, Quaternion, Shape, Sphere, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { col, mat } from '../art/palette';
import { clamp, lerp, smooth } from '../core/rng';
import { bouncer, checkpointFlag, type Body, type Level, type NavNode, type Prim } from '../kit';
import { Collider } from '../physics/collider';
import type { Character } from '../physics/character';
import type { LevelDef } from './types';

type P3 = [number, number, number];
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), GROUND = -14, TAU = Math.PI * 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;

// ---------------------------------------------------------------- painting
// Colours live in the vertices, so every prop of a section shares one material and bakes into one draw call.
const paintMat = () => mat('#ffffff', { vertexColors: true, roughness: 0.78 });
const waterMat = () => mat('#8fdcff', { transparent: true, opacity: 0.82, roughness: 0.12, emissive: new Color('#1f8fd0'), emissiveIntensity: 0.4, depthWrite: false });
const _c = new Color(), _d = new Color();
function tint<T extends BufferGeometry>(g: T, top: string, low = top, light = 1): T {
  const p = g.getAttribute('position'), a = new Float32Array(p.count * 3); g.computeBoundingBox();
  const y0 = g.boundingBox!.min.y, h = g.boundingBox!.max.y - y0 || 1; _c.set(col(top)); _d.set(col(low));
  for (let i = 0; i < p.count; i++) { const k = (p.getY(i) - y0) / h; a[i * 3] = lerp(_d.r, _c.r, k) * light; a[i * 3 + 1] = lerp(_d.g, _c.g, k) * light; a[i * 3 + 2] = lerp(_d.b, _c.b, k) * light; }
  g.setAttribute('color', new BufferAttribute(a, 3)); return g;
}
/** Repaint a kit prim so it bakes with everything else. */
function paint(p: Prim, top: string, low = top, light = 1): Prim { if (p.mesh) { tint(p.mesh.geometry, top, low, light); p.mesh.material = paintMat(); } return p; }

const rbox = (w: number, h: number, d: number, r = 0.12) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.05, h / 2.05, d / 2.05));
const ball = (r: number, a = 12, c = 8) => new SphereGeometry(r, a, c);
const tube = (r0: number, r1: number, h: number, n = 10) => new CylinderGeometry(r0, r1, h, n);
const cone = (r: number, h: number, n = 7) => new ConeGeometry(r, h, n);
interface Put { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number | P3; low?: string; light?: number; shadow?: boolean }
const _o = new Object3D();
interface Buf { p: number[]; n: number[]; c: number[]; i: number[] }
/** Places painted ghost shapes relative to a movable origin and collects them into one mesh. Call done() at the end. */
class Brush {
  private base = new Matrix4(); private lit: Buf = { p: [], n: [], c: [], i: [] }; private flat: Buf = { p: [], n: [], c: [], i: [] };
  constructor(readonly body: Body) {}
  at(x: number, y: number, z: number, ry = 0, s = 1, rx = 0, rz = 0) { _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz); _o.scale.setScalar(s); _o.updateMatrix(); this.base.copy(_o.matrix); return this; }
  add(g: BufferGeometry, color: string, o: Put = {}) {
    tint(g, color, o.low, o.light); _o.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0); _o.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    const s = o.s ?? 1; if (typeof s === 'number') _o.scale.setScalar(s); else _o.scale.set(...s); _o.updateMatrix(); g.applyMatrix4(_o.matrix.premultiply(this.base));
    const B = o.shadow === false ? this.flat : this.lit, k = B.p.length / 3, P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array;
    for (let i = 0; i < P.length; i++) { B.p.push(P[i]); B.n.push(N[i]); B.c.push(C[i]); }
    if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i++) B.i.push(I[i] + k); } else for (let i = 0; i < P.length / 3; i++) B.i.push(i + k);
    return this;
  }
  done() {
    for (const B of [this.lit, this.flat]) if (B.i.length) {
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(B.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(B.n), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(B.c), 3)); g.setIndex(B.i);
      const m = new Mesh(g, paintMat()); m.castShadow = B === this.lit; m.receiveShadow = true; m.userData.keep = true; this.body.node.add(m);
    }
  }
}

// ---------------------------------------------------------------- giant garden props
/** Upside-down flowerpot; its base is the stepping stone. y = top. */
function pot(b: Level, B: Brush, x: number, y: number, z: number, r: number, foot: number, shade: number) {
  const h = y - foot, hue = ['terracotta', 'clay', 'carrot'][shade % 3], band = ['cream', 'butter', 'sprout'][shade % 3];
  b.cyl(r, h, { x, y: y - h / 2, z, hidden: true, tag: 'pot' }); { const H = Math.min(2.5, h); b.cyl(r * 1.4, 0.85, { x, y: y - H + 0.42, z, hidden: true, tag: 'pot' }); } // the rim is a ledge that saves near misses
  B.at(x, y, z, shade);
  for (let k = 0, top = 0; k < 2 && top > -h; k++, top -= 2.5) {
    const H = Math.min(2.5, h + top);
    B.add(new LatheGeometry([[0, 0], [r - 0.14, 0], [r - 0.03, -0.05], [r, -0.16], [r * 1.18, -H + 0.85], [r * 1.36, -H + 0.85], [r * 1.4, -H + 0.75], [r * 1.42, -H]].map(([a, c]) => new Vector2(a, c)).reverse(), 20), hue, { y: top, low: 'clay' });
    B.add(tube(r * 1.09, r * 1.13, 0.34, 20), band, { y: top - H * 0.42 });
  }
  for (let top = -5; top > -h; top -= 2.5) B.add(tube(r, r * 1.3, 2.5, 12), hue, { y: top - 1.25, low: 'clay' }).add(tube(r * 1.42, r * 1.42, 0.7, 12), hue, { y: top - 2.1, low: 'clay' });
  B.add(tube(0.26, 0.26, 0.05, 12), 'soil', { y: 0.005, shadow: false });
}
function tuft(B: Brush, x: number, y: number, z: number, s: number, seed: number) {
  B.at(x, y, z, seed * 2.4, s);
  for (let i = 0; i < 4; i++) B.add(new ConeGeometry(0.1, 0.7, 3), i % 2 ? 'leaf' : 'sprout', { x: Math.sin(i * 1.7) * 0.16, y: 0.3, z: Math.cos(i * 1.7) * 0.16, rx: Math.cos(i * 1.7) * 0.35, rz: -Math.sin(i * 1.7) * 0.35, low: 'moss', shadow: false });
}
function daisy(B: Brush, x: number, y: number, z: number, s: number, c = 'cream') {
  B.at(x, y, z, x * 3 + z, s).add(tube(0.05, 0.07, 0.8, 5), 'moss', { y: 0.4, shadow: false }).add(ball(0.2, 8, 6), 'mustard', { y: 0.88, s: [1, 0.6, 1] });
  for (let i = 0; i < 7; i++) B.add(ball(0.17, 6, 4), c, { x: Math.sin(i * 0.9) * 0.32, y: 0.84, z: Math.cos(i * 0.9) * 0.32, ry: i * 0.9, s: [0.8, 0.25, 1.3] });
}
function cabbage(B: Brush, x: number, y: number, z: number, s: number, purple = false) {
  const [a, c] = purple ? ['turnip', 'plum'] : ['sprout', 'moss'];
  B.at(x, y, z, x + z, s).add(ball(1, 14, 10), a, { y: 0.95, low: c });
  for (let k = 0; k < 2; k++) for (let i = 0; i < 6; i++) { const t = (i + k * 0.5) * TAU / 6, R = 0.72 + k * 0.6; B.add(ball(0.95, 8, 5), a, { x: Math.sin(t) * R, y: 0.95 - k * 0.38, z: Math.cos(t) * R, ry: t, rx: 0.5 + k * 0.45, s: [1, 1.05, 0.2], low: c, light: 1 - k * 0.12 }); }
}
function carrot(B: Brush, x: number, y: number, z: number, s: number, c = 'carrot') {
  B.at(x, y, z, x * 1.3, s).add(ball(1, 14, 8), c, { y: 0.1, s: [1, 0.75, 1], low: 'clay' }).add(new TorusGeometry(0.93, 0.07, 5, 16), 'gingham', { y: 0.28, rx: Math.PI / 2 });
  for (let i = 0; i < 7; i++) { const t = i * 0.9, l = 2.6 + (i % 3) * 0.7; B.add(tube(0.05, 0.12, l, 5), 'leaf', { x: Math.sin(t) * 0.55, y: 0.7 + l / 2, z: Math.cos(t) * 0.55, rx: Math.cos(t) * 0.35, rz: -Math.sin(t) * 0.35, low: 'moss' });
    for (let j = 0; j < 6; j++) { const f = j / 5, L = 1.5 - f * 0.6; B.add(new ConeGeometry(0.2, L, 5), j % 2 ? 'leaf' : 'sprout', { x: Math.sin(t) * (0.2 + l * 0.35 * f) + Math.cos(t) * (j % 2 ? 1 : -1) * 0.42, y: 1.1 + l * (0.3 + 0.62 * f), z: Math.cos(t) * (0.2 + l * 0.35 * f) - Math.sin(t) * (j % 2 ? 1 : -1) * 0.42, ry: t, rz: (j % 2 ? -1 : 1) * 0.95, s: [1, 1, 0.45], low: 'moss' }); } }
}
function sunflower(B: Brush, x: number, z: number, top: number, s: number, ry: number) {
  const h = top - GROUND; B.at(x, GROUND, z, ry).add(tube(0.3 * s, 0.42 * s, h, 8), 'leaf', { y: h / 2, low: 'pine' });
  for (let i = 1; i < 5; i++) B.add(ball(1.5 * s, 8, 6), 'leaf', { x: (i % 2 ? 1 : -1) * 1.5 * s, y: h - i * 2.6 * s, z: 0.2, rz: (i % 2 ? 1 : -1) * 0.45, s: [1, 0.16, 0.6], low: 'moss' });
  B.at(x, top, z, ry, s, 0.25).add(tube(1.25, 1.1, 0.5, 18), 'soil', { z: 0.35, rx: Math.PI / 2 }).add(ball(1.05, 14, 8), 'bark', { z: 0.5, s: [1, 1, 0.35] }).add(ball(1, 10, 6), 'moss', { z: -0.1, s: [1, 1, 0.5] });
  for (let i = 0; i < 16; i++) { const t = i / 16 * TAU; B.add(ball(0.75, 7, 5), i % 2 ? 'butter' : 'honey', { x: Math.sin(t) * 1.75, y: Math.cos(t) * 1.75, z: i % 2 ? 0.25 : 0.05, rz: -t, s: [0.42, 1, 0.16], low: 'mustard' }); }
}
function tomatoes(B: Brush, x: number, y: number, z: number, h: number, seed: number) {
  B.at(x, y, z, seed);
  for (let i = 0; i < 3; i++) B.add(tube(0.14, 0.16, h, 6), 'oak', { x: Math.sin(i * 2.1) * 0.8, y: h / 2, z: Math.cos(i * 2.1) * 0.8, rx: -Math.cos(i * 2.1) * 0.13, rz: Math.sin(i * 2.1) * 0.13 });
  for (let i = 0; i < 9; i++) { const t = i * 2.4 + seed, k = i / 9, R = 1.35 - k * 0.7; B.add(ball(0.95 - k * 0.3, 7, 5), i % 2 ? 'moss' : 'leaf', { x: Math.sin(t) * R * 0.7, y: 0.8 + k * h * 0.85, z: Math.cos(t) * R * 0.7, s: [1, 0.75, 1], low: 'pine', shadow: false });
    B.add(ball(0.55, 8, 6), i % 4 === 3 ? 'honey' : 'tomato', { x: Math.sin(t + 0.9) * R * 1.2, y: 0.6 + k * h * 0.8, z: Math.cos(t + 0.9) * R * 1.2, s: [1, 0.88, 1], low: 'gingham', shadow: false }).add(cone(0.24, 0.16, 5), 'pine', { x: Math.sin(t + 0.9) * R * 1.2, y: 1.08 + k * h * 0.8, z: Math.cos(t + 0.9) * R * 1.2, shadow: false }); }
}
/** Hand tool stuck in the ground. kind 0 = trowel, 1 = three-tine fork. */
function tool(B: Brush, x: number, y: number, z: number, s: number, ry: number, lean: number, kind: 0 | 1, c: string) {
  B.at(x, y, z, ry, s, 0, lean);
  if (kind) for (const i of [-1, 0, 1]) B.add(rbox(0.32, 3, 0.2, 0.08), 'steel', { x: i * 0.8, y: 0.8, low: 'slate' }); else B.add(ball(1.15, 12, 8), 'steel', { y: 0.9, s: [1, 1.7, 0.22], low: 'slate' });
  if (kind) B.add(rbox(2, 0.35, 0.25, 0.1), 'steel', { y: 2.3 });
  B.add(tube(0.16, 0.2, 1.6, 8), 'steel', { y: 3.1 }).add(tube(0.42, 0.34, 3.2, 12), c, { y: 5.4 }).add(ball(0.42, 12, 6), c, { y: 7 }).add(tube(0.44, 0.44, 0.25, 12), 'butter', { y: 4 }).add(new TorusGeometry(0.22, 0.06, 5, 10), 'cream', { y: 7.5 });
}
/** Seed packet on a stake: doubles as the section sign. icon picks the vegetable. */
function packet(B: Brush, x: number, y: number, z: number, ry: number, s: number, bg: string, icon: string) {
  B.at(x, y, z, ry, s).add(rbox(0.3, 5, 0.2, 0.05), 'oak', { y: 1.2, low: 'bark' }).add(rbox(3.2, 4.2, 0.24, 0.08), 'cream', { y: 4.4 }).add(rbox(2.8, 2.7, 0.1, 0.05), bg, { y: 3.95, z: 0.12 }).add(rbox(2.8, 0.7, 0.1, 0.05), 'moss', { y: 5.9, z: 0.12 });
  for (let i = 0; i < 4; i++) B.add(rbox(0.42, 0.22, 0.06, 0.03), 'cream', { x: -0.9 + i * 0.6, y: 5.9, z: 0.19, shadow: false });
  if (icon === 'melon') B.add(ball(0.85, 14, 10), 'moss', { y: 3.9, z: 0.2, s: [1, 0.85, 0.3], low: 'pine' }).add(ball(0.7, 12, 8), 'tomato', { y: 3.85, z: 0.33, s: [1, 0.8, 0.22] });
  else if (icon === 'drop') B.add(ball(0.62, 14, 10), 'sky', { y: 3.6, z: 0.2, s: [1, 1, 0.35] }).add(cone(0.52, 1.1, 14), 'sky', { y: 4.35, z: 0.2, s: [1, 1, 0.35] });
  else B.add(cone(0.55, 1.7, 14), 'carrot', { y: 3.65, z: 0.2, rx: Math.PI, s: [1, 1, 0.4] }).add(ball(0.45, 8, 6), 'leaf', { y: 4.8, z: 0.2, s: [1, 0.8, 0.4] });
}
function arrow(B: Brush, x: number, y: number, z: number, ry: number, dir: number, c: string, s = 1) {
  const S = new Shape([[-1.6, -0.45], [0.4, -0.45], [0.4, -1], [1.7, 0], [0.4, 1], [0.4, 0.45], [-1.6, 0.45]].map(([a, d]) => new Vector2(a, d)));
  B.at(x, y, z, ry, s).add(rbox(0.32, 3.4, 0.28, 0.06), 'bark', { y: 1.5 }).add(new ExtrudeGeometry(S, { depth: 0.22, bevelSize: 0.07, bevelThickness: 0.06, bevelSegments: 1 }), c, { y: 3, z: 0.1, rz: dir, low: c });
}
function bunting(B: Brush, a: P3, c: P3, n: number, sag = 1.2) {
  const cs = ['tomato', 'butter', 'leaf', 'cream', 'carrot'], ry = Math.atan2(c[0] - a[0], c[2] - a[2]) + Math.PI / 2; B.at(0, 0, 0);
  for (let i = 0; i <= n; i++) { const k = i / n, y = lerp(a[1], c[1], k) - Math.sin(k * Math.PI) * sag, x = lerp(a[0], c[0], k), z = lerp(a[2], c[2], k);
    B.add(new ConeGeometry(0.5, 0.95, 3), cs[i % 5], { x, y: y - 0.45, z, rx: Math.PI, ry, s: [1, 1, 0.16] }).add(ball(0.09, 5, 4), 'cream', { x, y, z }); }
}

// ---------------------------------------------------------------- structure
/** Raised garden bed: walkable top plus plank sides down to the ground. */
function bed(b: Level, B: Brush, x0: number, x1: number, z0: number, z1: number, top: number, turf: string, o: { stripe?: string; surface?: { speed?: number; jump?: number }; low?: string } = {}) {
  const w = x1 - x0, d = z0 - z1, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  paint(b.floor(x, z, w, d, top, { surface: o.surface, tag: 'bed', shadow: false }), turf, o.low ?? 'soil');
  b.box(w + 0.4, top + 8, d + 0.4, { x, y: (top - 9.2) / 2, z, hidden: true, tag: 'wall' }); // solid sides, so nobody drifts back in underneath
  if (o.stripe) { const n = Math.max(1, Math.round(d / 5)); B.at(0, 0, 0); for (let i = 0; i < n; i++) B.add(new BoxGeometry(w - 0.5, 0.03, d / n / 2), o.stripe, { x, y: top + 0.005, z: z0 - (i + 0.5) * (d / n), shadow: false }); }
  B.at(x, 0, z); let y = top - 0.35;
  for (let k = 0; y > GROUND; k++, y -= 1.7) { const c = k % 2 ? 'bark' : 'oak', out = k % 2 ? 0.02 : 0.1, L = Math.max(0.5, 0.95 - k * 0.05);
    const plank = (a: number, e: number) => (k < 3 ? rbox(a, 1.6, e, 0.1) : new BoxGeometry(a, 1.6, e));
    for (const s of [-1, 1]) { B.add(plank(w + 0.5, 0.4), c, { y: y - 0.8, z: s * (d / 2 + out), low: 'bark', light: L }); B.add(plank(0.4, d + 0.5), c, { y: y - 0.8, x: s * (w / 2 + out), low: 'bark', light: L * 0.95 }); } }
}
/** Low log kerb. */
function kerb(b: Level, x0: number, z0: number, x1: number, z1: number, y: number, h = 0.6) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0), len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  paint(b.box(alongX ? len : 0.55, h + 0.3, alongX ? 0.55 : len, { x: (x0 + x1) / 2, y: y + h / 2 - 0.15, z: (z0 + z1) / 2, round: 0.2, tag: 'kerb' }), 'oak', 'bark');
}
/** Rotating head throwing `arms` arcs of water. The shove follows the water: outward along the arc, plus a little of its sweep. */
function sprinkler(b: Level, B: Brush, o: { at: P3; reach: number; arms: number; speed: number; phase?: number }) {
  const [x, y, z] = o.at, body = b.body(x, y, z), S = new Brush(body), R = o.reach, R0 = 1.1, shoved = new Map<number, number>();
  const arc = (u: number) => 1.02 + 1.2 * u - 2.1 * u * u, ang = (t: number) => (o.phase ?? 0) * TAU + o.speed * t;
  b.cyl(0.75, 1.5, { x, y: y + 0.75, z, hidden: true, tag: 'sprinkler' });
  B.at(x, y, z).add(tube(0.8, 1.15, 0.45, 18), 'moss', { y: 0.22, low: 'pine' }).add(tube(0.36, 0.5, 0.7, 12), 'mustard', { y: 0.7, low: 'bark' });
  S.at(0, 0, 0).add(tube(0.52, 0.52, 0.36, 14), 'tomato', { y: 1.12 }).add(ball(0.4, 12, 8), 'mustard', { y: 1.36 });
  const hit = (c: Character) => {
    if (c.mode === 'plant') return; // rooted: the water just parts around you
    const dx = c.pos.x - x, dz = c.pos.z - z, l = Math.hypot(dx, dz) || 1, k = Math.sign(o.speed) * 0.3;
    const ux = (dx + dz * k) / l, uz = (dz - dx * k) / l, along = c.vel.x * ux + c.vel.z * uz, dv = clamp(9.5 - along, 0, 4.5);
    c.vel.x += ux * dv; c.vel.z += uz * dv;
    if (b.t - (shoved.get(c.id) ?? -9) > 0.7) b.world.emit('splash', c, 0.5); shoved.set(c.id, b.t);
  };
  for (let i = 0; i < o.arms; i++) {
    const a = i / o.arms * TAU, qa = new Quaternion().setFromAxisAngle(Y, a), sx = Math.sin(a), sz = Math.cos(a);
    S.add(tube(0.17, 0.2, 1.1, 10), 'tomato', { x: sx * 0.62, y: 1.1, z: sz * 0.62, ry: a, rx: Math.PI / 2 - 0.12 }).add(tube(0.27, 0.22, 0.3, 10), 'butter', { x: sx * 1.12, y: 1.16, z: sz * 1.12, ry: a, rx: Math.PI / 2 - 0.12 });
    for (const [u0, u1] of [[0.12, 0.42], [0.42, 0.72], [0.72, 1]]) { // sensor boxes strung along the arc
      const r0 = u0 * R, r1 = u1 * R, y0 = arc(u0), y1 = arc(u1), m = (r0 + r1) / 2, c = new Collider({ type: 'box', hx: 0.3, hy: 0.3, hz: Math.hypot(r1 - r0, y1 - y0) / 2 });
      c.sensor = true; c.tag = 'jet'; c.onTouch = hit; body.attach(c, new Vector3(sx * m, (y0 + y1) / 2, sz * m), qa.clone().multiply(new Quaternion().setFromAxisAngle(X, -Math.atan2(y1 - y0, r1 - r0))));
    }
    // the visible arc: a tube that widens as it breaks up
    const seg = 16, ring = 7, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= seg; j++) { const u = lerp(R0 / R, 1, j / seg), w = 0.12 + 0.34 * u * u + 0.05 * Math.sin(j * 2.1);
      for (let k = 0; k <= ring; k++) { const t = k / ring * TAU; pos.push(Math.cos(t) * w, arc(u) + Math.sin(t) * w, u * R); nor.push(Math.cos(t), Math.sin(t), 0); uv.push(0, 0); if (j < seg && k < ring) { const p = j * (ring + 1) + k; idx.push(p, p + 1, p + ring + 1, p + 1, p + ring + 2, p + ring + 1); } } }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.rotateY(a);
    const m = new Mesh(g, waterMat()); m.receiveShadow = false; body.node.add(m);
  }
  S.done();
  const N = 18, drops = new InstancedMesh(new SphereGeometry(0.13, 6, 5), waterMat(), N * o.arms); drops.boundingSphere = new Sphere(new Vector3(), R + 2); drops.instanceMatrix.setUsage(DynamicDrawUsage); body.node.add(drops);
  const q = new Quaternion(), M = new Matrix4();
  b.onStep((t, dt) => body.move(body.pos, q.setFromAxisAngle(Y, ang(t)), dt));
  b.onFrame((t) => {
    for (let i = 0; i < drops.count; i++) {
      const a = Math.floor(i / N) / o.arms * TAU, j = i % N, u = mod(j / N + t * 1.25, 1) * 1.18 + 0.1, side = Math.sin(j * 12.9) * 0.55 * u, r = Math.min(u, 1 + (u - 1) * 0.6) * R;
      const h = u < 1 ? arc(u) + Math.sin(j * 7.7) * 0.4 * u : 0.1 + Math.sin((u - 1) / 0.28 * Math.PI) * 0.9, s = 0.5 + u * 0.9;
      drops.setMatrixAt(i, M.makeScale(s, s, s).setPosition(Math.sin(a) * r + Math.cos(a) * side, h, Math.cos(a) * r - Math.sin(a) * side));
    }
    drops.instanceMatrix.needsUpdate = true;
  });
  /** will the water cross someone who runs from a to c at 8 m/s, leaving at time t? */
  return { crosses(t: number, ax: number, az: number, cx: number, cz: number) {
    const len = Math.hypot(cx - ax, cz - az);
    for (let s = 0; s <= len; s += 0.8) { const px = lerp(ax, cx, s / len) - x, pz = lerp(az, cz, s / len) - z, r = Math.hypot(px, pz); if (r > R + 0.5) continue; const w = TAU / o.arms, d = mod(Math.atan2(px, pz) - ang(t + s / 8) + w / 2, w) - w / 2; if (Math.abs(d) * r < 1.1) return true; }
    return false;
  } };
}

/** A hose lying along `line`, with bulges of water travelling down it. The bulges are the hazard; the flat hose is a small step. */
function hose(b: Level, line: Vector2[], y: number, o: { gap: number; speed: number; phase?: number }) {
  const px: number[] = [], pz: number[] = [], DS = 0.4; let acc = 0; // resample evenly
  for (let i = 1; i < line.length; i++) { const a = line[i - 1], c = line[i], l = a.distanceTo(c); while (acc <= l) { px.push(lerp(a.x, c.x, acc / l)); pz.push(lerp(a.y, c.y, acc / l)); acc += DS; } acc -= l; }
  const n = px.length, L = (n - 1) * DS, K = Math.ceil(L / o.gap), wrap = K * o.gap, rise = 0.86, W = 1.15;
  const where = (s: number, out: Vector3) => { const f = clamp(s / DS, 0, n - 1.001), i = Math.floor(f), k = f - i; return out.set(lerp(px[i], px[i + 1], k), y, lerp(pz[i], pz[i + 1], k)); };
  const along = (t: number, k: number) => mod((t + 20) * o.speed + (k + (o.phase ?? 0)) * o.gap, wrap), swell = (s: number) => smooth(Math.min(s, L - s) / 1.6);
  const p = new Vector3(), p2 = new Vector3(), q = new Quaternion();
  for (let k = 0; k < K; k++) {
    const c = new Collider({ type: 'capsule', r: 0.5, hh: 0.55 }); c.knock = 9; c.knockUp = 7; c.dynamic = true; c.tag = 'hump'; b.root.attach(c, new Vector3(0, -50, 0)); let last = 1e9;
    b.onStep((t, dt) => {
      const s = along(t, k), up = swell(s); where(s, p); where(s + 0.3, p2).sub(p).normalize(); q.setFromUnitVectors(Y, p2.lengthSq() > 0.5 ? p2 : X); p.y = up > 0.5 ? y + 0.62 * up : y - 50;
      if (s < last || p.y < y || c.pos.y < y - 1) c.place(p, q); else c.move(p, q, dt); last = s;
    });
  }
  const RING = 9, pos = new Float32Array(n * RING * 3), nor = new Float32Array(n * RING * 3), cols = new Float32Array(n * RING * 3), idx: number[] = [], g = new BufferGeometry(); _c.set(col('carrot')); _d.set(col('cream')); const dark = new Color(col('gingham'));
  for (let i = 0; i < n; i++) for (let r = 0; r < RING; r++) { const c = r === 2 ? _d : i % 5 === 0 ? dark : _c; c.toArray(cols, (i * RING + r) * 3); if (i < n - 1 && r < RING - 1) { const a = i * RING + r; idx.push(a, a + RING, a + 1, a + 1, a + RING, a + RING + 1); } }
  const pose = (t: number) => {
    const at: number[] = []; for (let k = 0; k < K; k++) { const s = along(t, k); if (s < L + 3) at.push(s); }
    for (let i = 0; i < n; i++) {
      const s = i * DS, j = Math.min(i, n - 2); let h = 0; for (const a of at) { const d = (s - a) / W; if (Math.abs(d) < 2.4) h += Math.exp(-d * d) * swell(clamp(a, 0, L)); }
      const tx = px[j + 1] - px[j], tz = pz[j + 1] - pz[j], l = Math.hypot(tx, tz) || 1, R = 0.38 + h * 0.14, cy = y - 0.06 + h * rise * 0.8;
      for (let r = 0; r < RING; r++) { const a = r / (RING - 1) * TAU, c = Math.cos(a), e = Math.sin(a), v = (i * RING + r) * 3; nor[v] = c * -tz / l; nor[v + 1] = e; nor[v + 2] = c * tx / l; pos[v] = px[i] + nor[v] * R; pos[v + 1] = cy + e * R; pos[v + 2] = pz[i] + nor[v + 2] * R; }
    }
  };
  pose(0); g.setAttribute('position', new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage)); g.setAttribute('normal', new BufferAttribute(nor, 3).setUsage(DynamicDrawUsage)); g.setAttribute('color', new BufferAttribute(cols, 3)); g.setIndex(idx); g.computeBoundingSphere();
  const m = new Mesh(g, paintMat()); m.castShadow = m.receiveShadow = true; m.userData.keep = true; b.root.node.add(m);
  b.onFrame((t) => { pose(t); g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true; });
}

// ---------------------------------------------------------------- course numbers
const FOOT = -101.7, CREST = -136.7, TOP = 9, ROWS = [-105.2, -112.2, -119.2, -126.2], CX = -10, FX = 24, MR = 1.25, EVERY = 2.7, MV = 8.5;
const slope = (z: number) => TOP * clamp((FOOT - z) / (FOOT - CREST), 0, 1);
/** Melon tracks weave around the crates: [middle x, swing]. CX = centre line of the first four sections, FX = of the last. */
const LANES: [number, number][] = [[-5.25, -1.05], [0, 1.3], [5.25, -1.05]];
const track = (l: number, z: number) => CX + LANES[l][0] + LANES[l][1] * Math.cos((z - ROWS[1]) / 14 * TAU);

function melons(b: Level, B: Brush) {
  const looks = [['moss', 'sprout'], ['leaf', 'pine'], ['carrot', 'gingham']].map(([a, c]) => {
    const g = new SphereGeometry(MR, 26, 16), p = g.getAttribute('position'), k = new Float32Array(p.count * 3); _c.set(col(a)); _d.set(col(c));
    for (let i = 0; i < p.count; i++) { const t = Math.atan2(p.getZ(i), p.getX(i)), w = Math.sin(t * 8 + Math.sin(p.getY(i) * 5) * 0.7) > 0.25 ? _d : _c; w.toArray(k, i * 3); }
    g.setAttribute('color', new BufferAttribute(k, 3)); g.rotateZ(Math.PI / 2); return g;
  });
  const Y0 = TOP + 4.4 + MR, Z0 = -139.2, LIP = -136.6; let fall = 0; while (Y0 - 15 * fall * fall > slope(LIP + 4 * fall) + MR * 1.03) fall += 0.002;
  const t1 = 0.6 + fall, z1 = LIP + 4 * fall, roll = (FOOT - z1) / MV, life = t1 + roll + 0.9, n = Math.ceil(life / EVERY) + 1, q = new Quaternion(), q2 = new Quaternion(), p = new Vector3();
  for (let l = 0; l < 3; l++) for (let k = 0; k < n; k++) {
    const body = b.body(0, -40, 0), m = new Mesh(looks[(k + l) % 3], paintMat()); m.castShadow = m.receiveShadow = true; body.node.add(m);
    const { collider } = body.sphere(MR, { hidden: true, knock: 11, knockUp: 6, tag: 'melon' }); let last = -1; collider!.enabled = false;
    b.onStep((t, dt) => {
      const s = (t + 30) / EVERY + l / 3 - k, cyc = Math.floor(s / n), age = (s - cyc * n) * EVERY;
      if (age > life) { if (body.enabled) body.enabled = false; last = -1; return; }
      let z: number, y: number;
      if (age < 0.6) { z = lerp(Z0, LIP, age / 0.6); y = Y0; } else if (age < t1) { const f = age - 0.6; z = LIP + 4 * f; y = Y0 - 15 * f * f; }
      else if (age < t1 + roll) { z = z1 + MV * (age - t1); y = slope(z) + MR * 1.03; } else { const f = age - t1 - roll; z = FOOT + 1.6 * Math.min(1, f / 0.2); y = MR - 15 * f * f; }
      const x = track(l, z), dir = (track(l, z + 0.1) - x) / 0.1; p.set(x, y, z); q.setFromAxisAngle(Y, Math.atan(dir)).multiply(q2.setFromAxisAngle(X, age * MV / MR));
      if (last !== cyc) { body.enabled = true; body.teleport(p, q); last = cyc; } else body.move(p, q, dt);
      if (age >= t1 && age - dt < t1) b.world.emit('fire', null, 0.8, p);
    });
  }
  // furrows show where they will roll
  for (let l = 0; l < 3; l++) {
    const g = new PlaneGeometry(1, 1, 2, 44), a = g.getAttribute('position') as BufferAttribute;
    for (let j = 0; j <= 44; j++) for (let i = 0; i < 3; i++) { const z = lerp(FOOT - 0.1, CREST + 0.6, j / 44); a.setXYZ(j * 3 + i, track(l, z) - (i - 1) * 1.15, slope(z) + (i === 1 ? 0.03 : 0.06), z); }
    g.computeVertexNormals(); B.at(0, 0, 0).add(g, 'soil', { shadow: false, light: 0.85 });
  }
  // the trough they tumble out of
  const ty = TOP + 4.4; B.at(CX, 0, 0).add(rbox(18.4, 0.5, 4.2), 'oak', { y: ty - 0.3, z: -138.8, low: 'bark' }).add(rbox(18.4, 2.6, 0.4), 'bark', { y: ty + 1, z: -141 });
  for (const s of [-1, 1]) { B.add(rbox(0.4, 2.6, 4.2), 'bark', { x: s * 9.2, y: ty + 1, z: -138.8 }); for (const z of [-137.4, -140.4]) paint(b.box(0.8, 5, 0.8, { x: CX + s * 9.3, y: TOP + 1.9, z }), 'oak', 'bark'); }
  for (let l = 0; l < 3; l++) { const x = track(l, LIP) - CX; B.add(rbox(3.1, 0.5, 0.5), 'butter', { x, y: ty - 0.05, z: -136.7 }); for (const s of [-1, 1]) B.add(rbox(0.3, 1.3, 2.2), 'butter', { x: x + s * 1.6, y: ty + 0.4, z: -137.5 }); }
  for (let i = 0; i < 5; i++) B.add(ball(1.05, 14, 10), i % 2 ? 'moss' : 'leaf', { x: -7 + i * 3.4 + (i > 2 ? 0.8 : 0), y: ty + 1.9, z: -140.3, low: 'pine' });
  /** is lane l free of melons around z for the next while? */
  return (l: number, z: number, t: number, from = -0.2, to = 1.95) => { const pass = t1 + (z - z1) / MV, u = mod((t + 30) + l / 3 * EVERY - pass, EVERY); return u > -from && u < EVERY - to; };
}

/** Watering can swinging across the course on two ropes. */
function can(b: Level, B: Brush, x: number, y: number, z: number, o: { len: number; period: number; phase: number; c: string }) {
  const body = b.body(x, y, z), S = new Brush(body), h = -o.len, q = new Quaternion();
  body.cyl(1.25, 2.2, { y: h, hidden: true, knock: 12, knockUp: 5, tag: 'can' });
  S.at(0, 0, 0).add(tube(1.05, 1.2, 2, 20), o.c, { y: h, low: 'denim' }).add(tube(1.12, 1.12, 0.22, 20), 'butter', { y: h + 0.95 }).add(tube(1.26, 1.26, 0.25, 20), 'butter', { y: h - 0.95 }).add(tube(0.9, 0.9, 0.06, 18), 'sky', { y: h + 1.05 })
    .add(tube(0.16, 0.34, 2.2, 10), o.c, { x: 1.75, y: h + 0.25, rz: -0.85, low: 'denim' }).add(tube(0.55, 0.2, 0.4, 14), 'butter', { x: 2.62, y: h + 1, rz: -0.85 }).add(new TorusGeometry(0.85, 0.14, 7, 16, Math.PI * 1.2), 'butter', { x: -1.1, y: h + 0.15, rz: 1.25 })
    .add(new TorusGeometry(0.95, 0.12, 7, 16, Math.PI), 'butter', { y: h + 1 });
  for (const s of [-1, 1]) S.add(tube(0.07, 0.07, o.len - 1.6, 5), 'cream', { x: s * 0.35, y: -(o.len - 1.6) / 2 });
  S.done();
  const swing = (t: number) => Math.sin((t / o.period + o.phase) * TAU) * 0.95;
  b.onStep((t, dt) => body.move(body.pos, q.setFromAxisAngle(Z, swing(t)), dt));
  B.at(x, y, z).add(rbox(15, 0.6, 0.6), 'oak', { y: 0.3, low: 'bark' }); for (const s of [-1, 1]) B.add(rbox(0.7, y - GROUND + 1, 0.7), 'oak', { x: s * 7, y: (GROUND - y + 1) / 2, low: 'bark' }).add(ball(0.55, 10, 7), 'honey', { x: s * 7, y: 1 });
  return (t: number) => Math.sin(swing(t)) * o.len;
}

function shed(b: Level, B: Brush, x: number, y: number, z: number) {
  const wall = (w: number, h: number, cx: number, cy: number) => { b.box(w, h, 0.8, { x: x + cx, y: y + cy, z, hidden: true, tag: 'shed' }); const n = Math.round(w / 1.25); for (let i = 0; i < n; i++) B.at(x + cx - w / 2 + (i + 0.5) * w / n, y + cy, z).add(rbox(w / n - 0.06, h, 0.8, 0.1), i % 2 ? 'pond' : 'pine', { low: 'pine', light: i % 2 ? 0.95 : 1.25 }); };
  wall(5, 7.4, -7, 3.7); wall(5, 7.4, 7, 3.7); wall(19, 3, 0, 8.9);
  B.at(x, y, z);
  for (let i = 0; i < 7; i++) B.add(rbox(16.5 - i * 2.3, 0.75, 0.8, 0.1), i % 2 ? 'pond' : 'pine', { y: 10.7 + i * 0.7, light: i % 2 ? 0.95 : 1.25 }); // gable
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) B.add(rbox(2.6, 0.4, 7, 0.14), i % 2 ? 'terracotta' : 'clay', { x: s * (1 + i * 1.95), y: 16 - i * 1.13, z: -1.2, rz: -s * 0.53, light: 1.05 });
    B.add(rbox(3.6, 6.8, 0.35), 'tomato', { x: s * 5.9, y: 3.4, z: 1.9, ry: s * 0.95, low: 'gingham' }).add(rbox(3.2, 0.5, 0.2), 'cream', { x: s * 5.95, y: 5.4, z: 2.15, ry: s * 0.95 }).add(rbox(3.2, 0.5, 0.2), 'cream', { x: s * 5.95, y: 1.5, z: 2.15, ry: s * 0.95 });
    B.add(tube(0.5, 0.5, 0.9, 10), 'butter', { x: s * 5.2, y: 7.7, z: 0.9 }).add(cone(0.7, 0.5, 10), 'ink', { x: s * 5.2, y: 8.4, z: 0.9 });
  }
  B.add(tube(1.4, 1.4, 0.5, 20), 'cream', { y: 11.8, z: 0.3, rx: Math.PI / 2 }).add(tube(1.1, 1.1, 0.55, 20), 'butter', { y: 11.8, z: 0.32, rx: Math.PI / 2 }).add(rbox(0.2, 2.4, 0.2), 'cream', { y: 11.8, z: 0.6 }).add(rbox(2.4, 0.2, 0.2), 'cream', { y: 11.8, z: 0.6 });
  // the arch: chequered band, flowers, sunburst
  B.at(x, y, z + 3.4);
  for (let i = 0; i <= 22; i++) { const t = i / 22 * Math.PI, c = Math.cos(t), s = Math.sin(t); for (const k of [0, 1]) B.add(rbox(0.85, 0.78, 0.8, 0.1), (i + k) % 2 ? 'cream' : 'ink', { x: c * (5.5 + k * 0.8), y: 2.4 + s * (5 + k * 0.8), rz: t }); if (i % 2 === 0) B.add(ball(0.55, 9, 7), ['tomato', 'butter', 'radish', 'cream'][(i / 2) % 4], { x: c * 7, y: 2.4 + s * 6.5, z: 0.3 }).add(ball(0.6, 8, 6), 'leaf', { x: c * 7.1 + 0.5, y: 2.2 + s * 6.6, z: -0.1, low: 'moss' }); }
  for (const s of [-1, 1]) { b.box(1.8, 2.6, 1, { x: x + s * 5.9, y: y + 1.2, z: z + 3.4, hidden: true }); B.add(rbox(1.9, 2.6, 1.1), 'terracotta', { x: s * 5.9, y: 1.2, low: 'clay' }); }
  for (let i = 0; i < 9; i++) { const t = (i - 4) * 0.32; B.add(cone(0.35, 1.9, 4), i % 2 ? 'honey' : 'butter', { x: Math.sin(t) * 2.2, y: 8.7 + Math.cos(t) * 2, rz: -t }); } B.add(ball(1.3, 16, 10), 'honey', { y: 8.9, s: [1, 1, 0.5] });
  for (let i = 0; i < 10; i++) for (let k = 0; k < 3; k++) B.add(new BoxGeometry(1, 0.05, 1), (i + k) % 2 ? 'cream' : 'ink', { x: i - 4.5, y: 0.02, z: k - 1.5, shadow: false });
  // inside: lamplight, a shelf of pots, tools on the wall
  B.at(x, y, z - 4.6); for (let i = 0; i < 8; i++) B.add(rbox(1.3, 9, 0.3, 0.06), i % 2 ? 'honey' : 'oak', { x: i * 1.3 - 4.55, y: 4.5, light: 1.15, shadow: false }); for (const s of [-1, 1]) B.add(new BoxGeometry(0.3, 9, 4.6), 'oak', { x: s * 4.8, y: 4.5, z: 2.3, shadow: false }); B.add(new BoxGeometry(9.8, 0.3, 4.6), 'bark', { y: 8.9, z: 2.3 });
  for (const h of [3, 5]) B.add(rbox(8.4, 0.28, 1), 'bark', { y: h, z: 0.6 }); for (let i = 0; i < 6; i++) B.add(tube(0.55, 0.38, 0.9, 12), i % 2 ? 'terracotta' : 'clay', { x: i * 1.4 - 3.5, y: 3.6, z: 0.7 }).add(ball(0.5, 9, 6), ['leaf', 'tomato', 'sprout', 'butter', 'leaf', 'radish'][i], { x: i * 1.4 - 3.5, y: 4.25, z: 0.7 }).add(rbox(0.8, 1, 0.3), ['sky', 'butter', 'radish', 'cream', 'pond', 'carrot'][i], { x: 3.4 - i * 1.35, y: 5.7, z: 0.6, rz: (i % 3 - 1) * 0.08 });
  const lamp = b.sphere(0.75, { x, y: y + 6.1, z: z - 2.2, ghost: true, shadow: false, mat: mat('#fff0c0', { emissive: new Color('#ffc24d'), emissiveIntensity: 2.2 }) }); lamp.mesh!.receiveShadow = false; B.at(x, y, z - 2.2).add(cone(1.3, 0.9, 14), 'tomato', { y: 7 });
}

// ---------------------------------------------------------------- the level
const level: LevelDef = {
  id: 'sprinkler', name: 'Sprinkler Sprint', tagline: 'Mind the melons. And the hose.', hint: 'Race to the potting shed!',
  kind: 'race', duration: 120, theme: 'garden',
  build(b) {
    b.killY = -7;
    const rng = b.rng, brushes: Brush[] = [], sec = () => { const B = new Brush(b.body()); brushes.push(B); return B; }; // one brush per section, so off-screen sections are culled
    const A = sec(), S = sec(), C = sec(), H = sec(), E = sec(), F = sec(), V1 = sec(), V2 = sec(), V3 = sec(), V4 = sec();
    const wild = (B: Brush, x0: number, x1: number, z0: number, z1: number, y: number, n: number) => { for (let i = 0; i < n; i++) { const x = rng.range(x0, x1), z = rng.range(z1, z0); if (i % 6 === 0) daisy(B, x, y, z, rng.range(0.6, 1), i % 4 ? 'cream' : 'radish'); else tuft(B, x, y, z, rng.range(0.6, 1.2), i); } };

    // 1. LAWN + FLOWERPOTS: hopping. A miss lands in slow mud, not in the void.
    b.spawnGrid(CX, 0, 1.5, 8);
    bed(b, A, CX - 10, CX + 10, 11, -12, 0, 'leaf', { stripe: 'sprout' }); bed(b, A, CX - 10, CX + 10, -12, -31, -1, 'soil', { surface: { speed: 0.55 } });
    for (const s of [-1, 1]) { kerb(b, CX + s * 10, 11, CX + s * 10, -12, 0, 0.9); paint(b.box(0.7, 3, 19.6, { x: CX + s * 10.2, y: -0.6, z: -21.5 }), 'oak', 'bark'); paint(b.ramp([CX + s * 8.4, -1, -27.6], [CX + s * 8.4, 0, -31.2], 2, { h: 0.4 }), 'oak', 'bark'); }
    kerb(b, CX - 10, 11, CX + 10, 11, 0, 0.9);
    const potRows = [[-15.4, 0.25], [-20.8, 0.55], [-26.2, 0.4]].map(([z, y], r) => (r % 2 ? [-4.8, 0, 4.8] : [-7.2, -2.4, 2.4, 7.2]).map((x, i) => { const h = y + ((i * 7 + r) % 3) * 0.15; pot(b, A, CX + x, h, z, 1.5, -1.1, i + r); return [CX + x, h, z] as P3; }));
    for (const [x, z] of [[0, -17.6], [-8.9, -20.8], [8.9, -20.8], [-2.4, -23], [2.4, -23]]) bouncer(b, { at: [CX + x, -0.3, z], r: 0.95, power: 14, color: 'tomato', h: 0.35, stem: 0.6 });
    for (let i = 0; i < 26; i++) A.at(CX + rng.range(-9, 9), -1, rng.range(-30, -13), i).add(ball(rng.range(0.25, 0.6), 7, 5), 'bark', { s: [1, 0.4, 0.8], low: 'soil' });
    for (const s of [-1, 1]) { A.at(CX + s * 8.8, 0, -4).add(tube(0.3, 0.38, 7, 10), 'oak', { y: 3.5, low: 'bark' }).add(ball(0.55), 'tomato', { y: 7.2 }); packet(A, CX + s * 13, -1, -8, -s * 0.35, 1.25, s < 0 ? 'butter' : 'sky', s < 0 ? 'carrot' : 'drop'); }
    bunting(A, [CX - 8.8, 6.9, -4], [CX + 8.8, 6.9, -4], 14); for (let i = 0; i < 16; i++) A.at(CX, 0, -4.5).add(new BoxGeometry(1, 0.04, 0.9), i % 2 ? 'cream' : 'tomato', { x: i - 7.5, y: 0.02, shadow: false });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) wild(A, CX + s * 9.3 - 0.4, CX + s * 9.3 + 0.4, 9 - i * 4, 6 - i * 4, 0, 4);

    // 2. SPRINKLERS: water shoves you the way it flows. Shortcut: cane bridge through the birdbath's spray.
    const paving = [[CX - 6.8, CX + 6.8, -31, -42], [CX - 22, CX + 8, -42, -49], [CX - 22, CX - 12.8, -49, -63], [CX - 22, CX + 8, -63, -71]], paved = (x: number, z: number, m = 0.5) => paving.some(([a, c, d, e]) => x > a + m && x < c - m && z < d - (d === -31 ? m : -0.1) && z > e + (e === -71 ? m : d === -31 || d === -49 ? -0.1 : m));
    for (const [a, c, d, e] of paving) bed(b, S, a, c, d, e, 0, '#d3a56c', { low: 'oak' });
    for (let x = CX - 21; x < CX + 8; x += 2) for (let z = -32; z > -71; z -= 1.7) { const X1 = x + rng.range(-0.45, 0.45), Z1 = z + rng.range(-0.35, 0.35); if (paved(X1, Z1, 1.1)) S.at(X1, 0.012, Z1, rng.range(0, 3)).add(tube(0.95, 0.95, 0.03, 7), rng.pick(['#dfb67f', '#c8965d', '#e6c492', '#bf8b58']), { s: [rng.range(0.7, 1), 1, rng.range(0.6, 0.85)], shadow: false }); }
    const puddle = (B: Brush, [x, y, z]: P3, R: number, on: (x: number, z: number) => boolean) => { // a wet ring marks how far the water reaches
      B.at(x, y, z).add(tube(2.6, 2.6, 0.02, 26), 'sky', { y: 0.045, shadow: false, light: 0.85 });
      for (let i = 0, n = Math.round(R * 5); i < n; i++) { const a = i / n * TAU, px = x + Math.sin(a) * R, pz = z + Math.cos(a) * R; if (on(px, pz)) B.at(px, y + 0.05, pz, a).add(tube(0.3, 0.3, 0.02, 8), 'sky', { s: [1.1, 1, 0.55], shadow: false, light: 0.85 }); }
    };
    const s1 = [CX, 0, -37] as P3, s2 = [CX - 9.6, 0, -45.6] as P3, s3 = [CX - 17.4, 0, -56] as P3, bath = [CX - 3, -0.3, -56] as P3;
    puddle(S, s1, 6.9, paved); puddle(S, s2, 6.3, paved); puddle(S, s3, 4.7, paved); for (let i = 0; i < 50; i++) { const a = i / 50 * TAU, x = bath[0] + Math.sin(a) * 9.9, z = bath[2] + Math.cos(a) * 9.9; if (paved(x, z)) S.at(x, 0.05, z, a).add(tube(0.3, 0.3, 0.02, 8), 'sky', { s: [1.1, 1, 0.55], shadow: false, light: 0.85 }); }
    sprinkler(b, S, { at: s1, reach: 7, arms: 2, speed: 1.3 }); sprinkler(b, S, { at: s2, reach: 6.4, arms: 2, speed: -1.4, phase: 0.2 }); sprinkler(b, S, { at: s3, reach: 4.8, arms: 2, speed: 1.6 }); const big = sprinkler(b, S, { at: bath, reach: 10, arms: 3, speed: 0.8 });
    paint(b.cyl(2.6, 0.8, { x: bath[0], y: -0.7, z: -56 }), 'steel', 'slate'); S.at(bath[0], 0, -56).add(new TorusGeometry(2.55, 0.28, 8, 30), 'steel', { y: -0.3, rx: Math.PI / 2 }).add(tube(2.4, 2.4, 0.04, 26), 'pond', { y: -0.28, shadow: false }).add(tube(0.7, 1.2, 13, 14), 'steel', { y: -7.5, low: 'slate' }).add(tube(2.1, 2.5, 1.2, 16), 'slate', { y: -13.6 });
    const CANE = CX + 4.5; for (const s of [-1, 1]) { kerb(b, CX + s * 6.8, -31, CX + s * 6.8, -33.6, 0); S.at(CANE + s * 0.32, -0.32, -56).add(tube(0.31, 0.31, 14.8, 10), 'sprout', { rx: Math.PI / 2, low: 'moss' }); for (let i = 0; i < 6; i++) S.add(tube(0.35, 0.35, 0.16, 10), 'mustard', { z: -6.4 + i * 2.55 + s * 0.4, rx: Math.PI / 2 }); }
    b.box(1.25, 0.6, 14.6, { x: CANE, y: -0.3, z: -56, hidden: true, tag: 'beam' });
    for (const [x0, z0, x1, z1, h] of [[-22, -42, -15, -42, 0.9], [8, -43, 8, -49, 0.6], [-11.5, -49, -8, -49, 0.6], [-22, -42, -22, -52, 0.9], [-22, -60, -22, -71, 0.9], [-22, -71, -11, -71, 0.9], [8, -63, 8, -71, 0.6]]) kerb(b, CX + x0, z0, CX + x1, z1, 0, h);
    arrow(S, CX + 1.2, 0, -48.2, 0, Math.PI, 'leaf', 0.85); arrow(S, CX + 6.6, 0, -48.4, 0, Math.PI / 2, 'tomato', 0.7); arrow(S, CX - 20, 0, -61.5, 0.5, 0, 'leaf', 0.85); packet(S, CX + 11, -1, -37, -0.5, 1.15, 'pond', 'drop');

    // 3. HOSE SNAKE: hop the bulges.
    bed(b, C, CX - 10, CX + 10, -71, -98.5, 0, 'leaf', { stripe: 'sprout' });
    const line: Vector2[] = [new Vector2(CX - 23.4, -72), new Vector2(CX - 12, -74.4)];
    [-75, -81, -87, -93].forEach((z, i) => { const d = i % 2 ? -1 : 1; line.push(new Vector2(CX - 6 * d, z), new Vector2(CX + 6 * d, z)); if (i < 3) for (let k = 1; k < 10; k++) { const t = k / 10 * Math.PI; line.push(new Vector2(CX + d * (6 + Math.sin(t) * 3), z - 3 + Math.cos(t) * 3)); } });
    line.push(new Vector2(CX - 9, -93.4), new Vector2(CX - 12.2, -95)); hose(b, line, 0, { gap: 7.8, speed: 5 });
    // its head: a brass nozzle with a silly face, watching the pack go by
    const snake = b.body(CX - 13.2, 1.2, -95.6), N = new Brush(snake);
    N.at(0, 0, 0).add(tube(0.55, 0.45, 3, 12), 'carrot', { y: -0.9, low: 'gingham' }).add(tube(0.95, 0.6, 1.2, 14), 'mustard', { y: 1.2, low: 'bark' }).add(ball(1.05, 16, 11), 'butter', { y: 2.1, low: 'mustard' }).add(tube(0.7, 0.4, 0.9, 14), 'tomato', { y: 2, z: 1.25, rx: Math.PI / 2 }).add(tube(0.5, 0.5, 0.1, 12), 'ink', { y: 2, z: 1.71, rx: Math.PI / 2 });
    for (const s of [-1, 1]) N.add(ball(0.42, 12, 8), 'white', { x: s * 0.5, y: 3, z: 0.45 }).add(ball(0.2, 8, 6), 'ink', { x: s * 0.42, y: 3.05, z: 0.82 }).add(rbox(0.7, 0.16, 0.2), 'bark', { x: s * 0.5, y: 3.48, z: 0.5, rz: -s * 0.3 });
    N.done(); b.onFrame((t) => snake.node.rotation.set(Math.sin(t * 2.1) * 0.12, 0.75 + Math.sin(t * 0.9) * 0.6, Math.sin(t * 1.6) * 0.16));
    wild(C, CX - 9.6, CX + 9.6, -72, -98, 0, 42);

    // 4. MELON HILL: read the furrows, duck behind crates. Shortcut: the rake handle outside the wall.
    paint(b.ramp([CX, 0, FOOT], [CX, TOP, CREST], 17, { h: 1.2, shadow: false, surface: { speed: 0.72 } }), 'leaf', 'bark'); const clear = melons(b, H);
    b.ramp([CX, -1, FOOT], [CX, TOP - 1, CREST], 17.8, { h: 9, hidden: true, tag: 'wall' }); b.box(17.8, 8, 1, { x: CX, y: -4.8, z: FOOT - 0.55, hidden: true, tag: 'wall' });
    for (const [x, w] of [[-7.75, 1.7], [-2.625, 1.95], [2.625, 1.95], [7.75, 1.7]]) { paint(b.box(w, 1, 3.8, { x: CX + x, y: -0.5, z: -100.1, shadow: false }), 'honey', 'bark'); for (let i = 0; i < 4; i++) H.at(CX + x, 0.012, -98.9 - i * 0.85).add(new BoxGeometry(w - 0.2, 0.02, 0.12), 'bark', { shadow: false }); } // planks between the melon holes
    for (const s of [-1, 1]) {
      paint(b.ramp([CX + s * 8.9, 1.1, FOOT], [CX + s * 8.9, TOP + 1.1, CREST], 0.8, { h: 2 }), 'oak', 'bark');
      for (let i = 0; i < 18; i++) { const z = FOOT - 1 - i * 1.95, h = slope(z) - 0.4 - GROUND; H.at(CX + s * 9.05, GROUND + h / 2, z).add(new BoxGeometry(0.5, h, 1.88), i % 2 ? 'oak' : 'bark', { low: 'soil', light: 0.95 }); }
    }
    for (let i = 0; i < 9; i++) H.at(CX - 8 + i * 2, GROUND / 2 - 0.3, FOOT + 0.1).add(new BoxGeometry(1.95, -GROUND, 0.5), i % 2 ? 'oak' : 'bark', { low: 'soil' });
    ROWS.forEach((z, r) => { for (const [x, w] of r % 2 ? [[-2.7, 2.6], [7.65, 1.7]] : [[2.7, 2.6], [-7.65, 1.7]]) {
      const y = slope(z); b.box(w, 3.2, 2, { x: CX + x, y: y + 0.9, z, hidden: true, tag: 'crate' }); H.at(CX + x, y, z).add(rbox(w - 0.2, 2.9, 1.8, 0.05), 'bark', { y: 0.95 });
      for (let k = 0; k < 4; k++) H.add(rbox(w, 0.52, 2, 0.06), k % 2 ? 'oak' : 'honey', { y: 0.2 + k * 0.66, light: 0.95 }); for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.add(rbox(0.3, 3.2, 0.3, 0.05), 'oak', { x: sx * (w / 2 - 0.1), y: 0.95, z: sz * 0.95, low: 'bark' });
      for (let k = 0; k < 4; k++) H.add(ball(0.5, 9, 7), ['tomato', 'beet', 'carrot', 'mustard'][(k + r) % 4], { x: (k % 2 - 0.5) * w * 0.5, y: 2.6, z: (k > 1 ? 0.45 : -0.45), low: 'clay' });
    } });
    for (let i = 0; i < 34; i++) { const z = rng.range(CREST + 3, FOOT - 1), x = CX + rng.pick([-2.7, 2.7, -8, 8]) + rng.range(-0.5, 0.5); tuft(H, x, slope(z) - 0.02, z, rng.range(0.6, 1), i); }
    const HX = CX + 10.2, beamY = (z: number) => TOP * clamp((-98 - z) / 38.2, 0, 1);
    for (const [a, c] of [[-98, -110.4], [-113, -124], [-126.6, -136.2]]) { paint(b.ramp([HX, beamY(a), a], [HX, beamY(c), c], 1.15, { h: 0.55, round: 0.24, tag: 'beam' }), 'honey', 'oak'); for (const z of [a - 0.4, c + 0.4]) H.at(HX, beamY(z) - 0.26, z).add(rbox(1.24, 0.66, 0.5), 'tomato', { rx: 0.22 }); }
    paint(b.box(1.15, 0.55, 1.4, { x: HX, y: TOP - 0.275, z: -136.5, round: 0.2 }), 'honey', 'oak'); H.at(HX, TOP - 0.4, -139).add(rbox(6.5, 0.5, 0.6), 'steel', { low: 'slate' }); for (const z of [-104, -118.5, -131]) H.at(HX, GROUND, z).add(tube(0.22, 0.3, beamY(z) - GROUND - 0.5, 8), 'bark', { y: (beamY(z) - GROUND - 0.5) / 2 });
    arrow(H, CX + 8.6, 0, -97.6, 0, Math.PI / 2, 'tomato', 0.7); packet(H, CX - 12, -1, -101.5, 0.4, 1.25, 'radish', 'melon');

    // 5. DITCH: slow and wide over the compost pallet, or quick and thin along the snapped spade.
    const D0 = CX + 12.5, D1 = FX - 7.5, DM = (D0 + D1) / 2; // near bank, far bank, middle
    bed(b, E, CX - 9, D0, CREST, -151, TOP, 'sprout', { stripe: 'leaf' }); bed(b, E, D1, FX + 7.5, CREST, -152, TOP, 'leaf', { stripe: 'sprout' });
    paint(b.box(D1 - D0 + 1, 0.7, 5.4, { x: DM, y: TOP - 0.36, z: -147, surface: { speed: 0.45, jump: 0.85 }, tag: 'compost' }), 'soil', 'bark');
    for (let i = 0; i < 11; i++) E.at(D0 + 0.8 + i * 1.24, TOP - 0.42, -147).add(rbox(1.05, 0.5, 6.4), i % 2 ? 'oak' : 'bark', { low: 'bark', ry: Math.sin(i * 3) * 0.03 });
    for (let i = 0; i < 38; i++) E.at(rng.range(D0 + 0.6, D1 - 0.6), TOP, rng.range(-149.4, -144.6), i).add(ball(rng.range(0.25, 0.6), 7, 5), ['bark', 'soil', 'moss', 'mustard', 'soil'][i % 5], { s: [1, 0.22, 0.8], shadow: false });
    for (const s of [-1, 1]) { b.box(D1 - D0, 0.8, 0.3, { x: DM, y: TOP + 0.4, z: -147 + s * 2.85, hidden: true }); for (let i = 0; i < 6; i++) E.at(D0 + 0.4 + i * 2.64, TOP, -147 + s * 2.9).add(tube(0.14, 0.17, 1.7, 7), 'oak', { y: 0.4, low: 'bark' }); for (const h of [0.45, 1]) E.at(DM, TOP + h, -147 + s * 2.9).add(tube(0.07, 0.07, D1 - D0 - 0.6, 5), 'cream', { rz: Math.PI / 2 }); }
    const spade = [[D0 - 0.5, DM - 3.4], [DM - 1.4, DM + 1.6], [DM + 3.7, D1 + 0.5]];
    spade.forEach(([a, c], i) => {
      paint(b.box(c - a, 0.55, 1.3, { x: (a + c) / 2, y: TOP - 0.275, z: -139, round: 0.24, surface: { speed: 1.2 }, tag: 'beam' }), 'honey', 'carrot'); E.at((a + c) / 2, TOP, -139);
      for (const x of [-0.8, 0.8]) for (const s of [-1, 1]) E.add(new BoxGeometry(0.9, 0.03, 0.2), 'cream', { x, y: 0.015, z: s * 0.24, ry: s * 0.55, shadow: false }); // chevrons
      for (const [x, s] of [[a, 1], [c, -1]]) if (x > D0 && x < D1) E.at(x - s * 0.15, TOP - 0.27, -139).add(cone(0.5, 1.1, 5), 'honey', { rz: s * Math.PI / 2, s: [0.6, 1, 1.1], low: 'oak' }); // splintered ends
      if (i === 1) E.at((a + c) / 2, GROUND, -139).add(tube(0.35, 0.5, TOP - GROUND - 0.5, 8), 'oak', { y: (TOP - GROUND - 0.5) / 2, low: 'bark' });
    });
    E.at(D1 + 2.4, TOP, -139).add(ball(2.2, 14, 9), 'steel', { x: 0.6, y: -0.25, s: [1.5, 0.16, 1], low: 'slate' }); arrow(E, D0 - 0.9, TOP, -140.6, 0, 0, 'tomato', 0.7); arrow(E, CX + 5, TOP, -150.2, 0.2, 0, 'leaf', 1); arrow(E, FX + 6.6, TOP, -145, -Math.PI / 2 + 0.3, Math.PI, 'leaf', 0.95);
    kerb(b, CX - 9, CREST - 0.5, CX - 9, -151, TOP, 0.9); kerb(b, CX - 9, -151, D0, -151, TOP, 0.9); kerb(b, FX + 7.5, CREST, FX + 7.5, -152, TOP, 0.9); kerb(b, D1 + 2.5, CREST, FX + 7.5, CREST, TOP, 0.9);

    // 6. LAST DASH: pots over a real drop, a sprinkler, one hose, four cans, door.
    const finalPots = ([[-156, 8.75, [-4.7, 0, 4.7]], [-161.3, 8.1, [-6.8, -2.3, 2.3, 6.8]]] as [number, number, number[]][]).map(([z, y, xs], r) => xs.map((x, i) => { pot(b, F, FX + x, y, z, 1.35, GROUND, i + r); return [FX + x, y, z] as P3; }));
    bed(b, F, FX - 7, FX + 7, -164.7, -178.5, 7.4, '#d3a56c', { low: 'oak' }); kerb(b, FX - 7, -164.95, FX + 7, -164.95, 7.4, 0.9); // or the first jet hoses you off the respawn row
    const s4 = [FX, 7.4, -170.1] as P3; puddle(F, s4, 9.3, (x, z) => z < -165.2 && Math.abs(x - FX) < 6.5); sprinkler(b, F, { at: s4, reach: 9.4, arms: 2, speed: 1.15 });
    for (let i = 0; i < 40; i++) F.at(FX + ((i * 2.1) % 12.6) - 6.3 + rng.range(-0.3, 0.3), 7.412, -165.9 - Math.floor(i / 6) * 1.9 + rng.range(-0.3, 0.3), i).add(tube(0.95, 0.95, 0.03, 7), rng.pick(['#dfb67f', '#c8965d', '#e6c492', '#bf8b58']), { s: [rng.range(0.7, 1), 1, rng.range(0.6, 0.85)], shadow: false });
    hose(b, [new Vector2(FX - 9.5, -176.1), new Vector2(FX + 9.5, -176.1)], 7.4, { gap: 6.4, speed: 4.2 }); for (const s of [-1, 1]) { kerb(b, FX + s * 7, -164.9, FX + s * 7, -167.5, 7.4); F.at(FX + s * 9.3, GROUND, -176.1).add(tube(0.7, 0.9, 21, 12), 'moss', { y: 10.5, low: 'pine' }).add(ball(0.95, 12, 8), 'mustard', { y: 21.2 }); }
    const PY = 3.4, fy = (z: number) => 7.4 + (z + 178.5) * 4 / 21;
    paint(b.ramp([FX, 7.4, -178.5], [FX, PY, -199.5], 10.4, { h: 1, shadow: false }), 'butter', 'oak'); b.ramp([FX, 6.5, -178.5], [FX, PY - 0.9, -199.5], 10.4, { h: 9, hidden: true, tag: 'wall' });
    for (let i = 0; i < 13; i++) { const z = -179.2 - i * 1.62; F.at(FX, fy(z) + 0.02, z).add(rbox(10.2, 0.12, 0.5, 0.05), 'oak', { rx: -0.188, shadow: false }); } // sleepers
    for (let i = 0; i < 11; i++) for (const s of [-1, 1]) { const z = -179.5 - i * 1.88, h = fy(z) - 0.7 - GROUND; F.at(FX + s * 5.05, GROUND + h / 2, z).add(new BoxGeometry(0.5, h, 1.8), i % 2 ? 'oak' : 'bark', { low: 'bark' }); }
    const cans = [-181.8, -186.3, -190.8, -195.3].map((z, i) => can(b, F, FX, fy(z) + 9, z, { len: 7.4, period: 2.7, phase: -i * 0.21, c: ['sky', 'tomato', 'pond', 'radish'][i] }));
    for (const s of [-1, 1]) paint(b.ramp([FX + s * 5.1, fy(-195.8) + 0.6, -195.8], [FX + s * 5.1, PY + 0.6, -199.5], 0.5, { h: 0.9 }), 'oak', 'bark');
    bed(b, F, FX - 10, FX + 10, -199.5, -213.5, PY, 'cream', { low: 'oak', stripe: 'butter' }); shed(b, F, FX, PY, -207.1); b.finishLine(FX, PY, -204.5, 11, 3.4);
    for (const s of [-1, 1]) bunting(F, [FX + s * 7, fy(-181.8) + 9, -181.2], [FX + s * 6.6, 9.8, -203.5], 14);

    // checkpoints
    for (const [x, y, z, w, yaw] of [[CX, 0, -33, 14, 0], [CX, 0, -67.4, 20, 0], [CX, 0, -96.3, 19, 0], [CX + 7.5, TOP, -144.5, 12, -Math.PI / 2], [FX, TOP, -149, 14, 0], [FX, 7.4, -165.7, 13, 0]]) { b.checkpoint(x, y, z, w, yaw); checkpointFlag(b, z === -67.4 ? CX - 2 : x, y, z, z === -67.4 ? 18 : w, { yaw }); }

    // the vegetable patch on the lawn below: soil rows, then things tall enough to look down on the racers
    for (const [B, z0, z1] of [[V1, 6, -44], [V2, -46, -84], [V4, -86, -128]] as [Brush, number, number][]) for (const [k, x] of [7, 15, 23].entries()) {
      B.at(x, GROUND - 0.9, (z0 + z1) / 2).add(tube(2.8, 2.8, z0 - z1, 9), 'bark', { rx: Math.PI / 2, s: [1.15, 1, 0.85], low: 'soil' });
      for (let z = z0 - 4, i = 0; z > z1 + 2; z -= 9.5, i++) k === 0 ? cabbage(B, x, GROUND + 1, z, 3.5 + (i % 3) * 0.4, i % 2 === 1) : k === 1 ? carrot(B, x, GROUND + 1.3, z, 3 + (i % 2) * 0.4, ['carrot', 'beet', 'radish'][i % 3]) : tomatoes(B, x, GROUND + 1, z, 13 + (i % 3) * 2, i);
    }
    for (const [B, x, z, h, s, r] of [[A, -25, -3, 5, 1.3, 0.5], [A, 3.5, -20, 6.5, 1.5, -0.6], [S, 2.5, -48, 6.5, 1.4, -0.6], [S, -27, -36, 6.5, 1.4, 0.6], [C, 4.5, -78, 6.5, 1.5, -0.5], [C, -25, -84, 7, 1.6, 0.5], [H, 5.5, -112, 10, 1.6, -0.5], [H, -23.5, -119, 12, 1.7, 0.5], [E, -5, -155, 16, 1.7, 0.3], [E, 14.5, -129, 10, 1.5, 0], [F, 8.5, -157, 15, 1.6, 0.5], [F, 12, -178, 13, 1.7, 0.6], [F, 36, -188, 13, 1.5, -0.6]] as [Brush, number, number, number, number, number][]) sunflower(B, x, z, h, s, r);
    for (const [x, z, s, p] of [[-25.5, -14, 5, 0], [-26, -27, 4.4, 1], [-25, -78, 4, 1], [-26, -94, 5, 0], [-25, -110, 5, 1], [9.5, -143, 5, 0], [-2, -162, 6, 1], [6, -172, 6, 0], [35, -160, 4.5, 1]]) cabbage(V3, x, GROUND, z, s, !!p);
    for (const [x, z, s, c] of [[-26, -20, 3.4, 'carrot'], [-26, -103, 4, 'carrot'], [-24, -129, 4.5, 'beet'], [-16, -160, 5, 'carrot'], [3, -185, 5, 'radish'], [-12, -180, 5, 'beet']] as [number, number, number, string][]) carrot(V3, x, GROUND, z, s, c);
    tool(V3, -25, GROUND + 5, -19, 2.4, 0.4, 0.12, 1, 'tomato'); tool(V3, 2.5, GROUND + 5, -68, 2.4, -0.3, -0.1, 0, 'denim'); tool(V3, 6, GROUND + 6, -131, 3.2, -0.2, -0.08, 1, 'mustard'); tool(V3, 35, GROUND + 6, -170, 3.2, -0.4, -0.08, 0, 'radish');
    for (const B of brushes) B.done();

    // ---- bot routes
    const nav: NavNode[] = [], node = (x: number, y: number, z: number, o: Partial<NavNode> = {}) => nav.push({ x, y, z, ...o }) - 1, link = (i: number, ...n: number[]) => { nav[i].next = n; };
    const hop = (ps: P3[]) => ps.map(([x, y, z]) => node(x, y, z - 0.75, { act: 'jump', spread: 0.35 }));
    const nearest = (from: number[], to: number[], reach: number) => { for (const i of from) link(i, ...to.filter((j) => Math.abs(nav[i].x - nav[j].x) < reach)); };
    const start = [-7.2, -2.4, 2.4, 7.2].map((x) => node(CX + x, 0, -11.5, { act: 'jump', spread: 1.2 }));
    const rows = potRows.map(hop), lawn = node(CX, 0, -33.5, { spread: 5.5, r: 2.4 }); start.forEach((i, k) => link(i, rows[0][k])); nearest(rows[0], rows[1], 3); nearest(rows[1], rows[2], 3); for (const i of rows[2]) link(i, lawn);
    const m1 = node(CX - 4.5, 0, -42.6, { spread: 1.6 }), m2 = node(CX - 14.4, 0, -47.4, { spread: 1.2 }), m3 = node(CX - 20.2, 0, -56, { spread: 0.7 }), m3b = node(CX - 14.8, 0, -56, { spread: 0.7 }), m4 = node(CX - 14, 0, -64.6, { spread: 1.4 }), m5 = node(CX - 3, 0, -69.2, { spread: 5, r: 2 });
    link(m1, m2); link(m2, m3, m3b); link(m3, m4); link(m3b, m4); link(m4, m5);
    const c1 = node(CX + 5, 0, -42, { spread: 1 }), c2 = node(CANE, 0, -48.4, { spread: 0.15, r: 0.9, go: (t) => !big.crosses(t, CANE, -48.4, CANE, -63) }), c3 = node(CANE, 0, -56, { spread: 0.15 }), c4 = node(CANE, 0, -64, { spread: 0.3 }), c5 = node(CX + 3, 0, -69.2, { spread: 3, r: 2 });
    link(lawn, m1, m1, c1); link(c1, c2); link(c2, c3); link(c3, c4); link(c4, c5);
    const hs = [-75, -81, -87, -93].map((z) => node(CX, 0, z + 1.9, { act: 'jump', spread: 6, r: 2 })), past = node(CX, 0, -95.8, { spread: 5, r: 2 }); link(m5, hs[0]); link(c5, hs[0]); hs.forEach((i, k) => link(i, hs[k + 1] ?? past));
    // alcoves below each crate, then a dash through the furrow beside it. The first pair are the planks between the melon holes.
    const cove = (x: number, r: number, l: number) => node(CX + x, slope(ROWS[r] + 3.2), ROWS[r] + 3.2, { spread: 0.35, r: 1.2, go: (t) => clear(l, ROWS[r] + 1, t) }), gap = (x: number, r: number) => node(CX + x, slope(ROWS[r] - 0.6), ROWS[r] - 0.6, { spread: 0.25, r: 1.3 });
    const crest = node(CX + 4, TOP, -139.5, { spread: 3, r: 2.4 }), rake = node(CX + 9.3, 0, -96, { spread: 0.3, r: 1.2 }), plankM = node(CX + 2.65, 0, -97.7, { spread: 0.4, r: 1 }), plankS = node(CX - 7.7, 0, -97.7, { spread: 0.3, r: 1 });
    let toMid = [plankM], toSide = [plankS]; const next = new Map<number, number[]>([[past, [plankM, plankM, plankS, rake]]]), join = (i: number, j: number) => next.set(i, [...(next.get(i) ?? []), j]);
    ROWS.forEach((_z, r) => {
      const s = r % 2 ? 1 : -1, mid = cove(-2.7 * s, r, 1), side = cove(7.5 * s, r, s > 0 ? 2 : 0), inner = gap(0.4 * s, r), outer = gap(5 * s, r); // each row mirrors the last
      link(mid, inner); link(side, outer); for (const i of toMid) join(i, mid); for (const i of toSide) join(i, side); toMid = [inner, outer]; toSide = [];
    });
    for (const i of [...toMid, ...toSide]) join(i, crest); for (const [i, n] of next) link(i, ...n);
    const k1 = node(HX, 0.1, -98.6, { spread: 0.1, r: 0.8 }), k2 = node(HX, beamY(-110.1), -110.1, { spread: 0.1, act: 'jump' }), k3 = node(HX, beamY(-123.7), -123.7, { spread: 0.1, act: 'jump' }), k4 = node(HX - 0.6, TOP, -139.4, { spread: 0.2 });
    link(rake, k1); link(k1, k2); link(k2, k3); link(k3, k4);
    const n1 = node(D0 - 0.4, TOP, -139, { spread: 0.1, r: 0.9 }), n2 = node(DM - 3.7, TOP, -139, { spread: 0.1, act: 'jump' }), n2b = node(DM + 1.3, TOP, -139, { spread: 0.1, act: 'jump' }), n3 = node(D1 + 3, TOP, -139, { spread: 0.2, r: 1.2 }), w1 = node(D0 - 1.2, TOP, -147, { spread: 1.8 }), w2 = node(D1 + 1.4, TOP, -147, { spread: 1.8 }), dash = [-4.6, 0, 4.6].map((x) => node(FX + x, TOP, -151.5, { act: 'jump', spread: 0.8 }));
    link(crest, w1, n1); link(k4, n1, w1); link(n1, n2); link(n2, n2b); link(n2b, n3); link(n3, ...dash); link(w1, w2); link(w2, ...dash);
    const p1 = hop(finalPots[0]), p2 = hop(finalPots[1]), f1 = [-4.4, 4.4].map((x) => node(FX + x, 7.4, -169.5, { spread: 1.2 })), f2 = [-3, 3].map((x) => node(FX + x, 7.4, -174.2, { act: 'jump', spread: 1.6, r: 2 })); dash.forEach((i, k) => link(i, p1[k])); nearest(p1, p2, 4); nearest(p2, f1, 7);
    const safe = (i: number, x: number, lead: number) => (t: number) => Math.abs(cans[i](t + lead) - x) > 2.4;
    const g1 = [-2.5, 2.5].map((x) => node(FX + x, fy(-179.4), -179.4, { spread: 1, go: safe(0, x, 0.35) })), gs = [-184, -188.5, -193].map((z, i) => node(FX, fy(z), z, { spread: 2.2, go: safe(i + 1, 0, 0.3) })), end = node(FX, PY, -201, { spread: 3 }), door = node(FX, PY, -205.1, { spread: 2 });
    f1.forEach((i, k) => link(i, f2[k])); f2.forEach((i, k) => link(i, g1[k])); for (const i of g1) link(i, gs[0]); gs.forEach((i, k) => link(i, gs[k + 1] ?? end)); link(end, door); link(door, door);
    b.path(nav);

    b.flyover = [
      { from: [FX, 13, -171], look: [FX, 6, -204] }, { from: [6, 24, -127], look: [17, 7, -156] }, { from: [6, 17, -90], look: [CX, 5, -122] },
      { from: [5, 14, -60], look: [CX - 2, 0, -84] }, { from: [0, 13, -24], look: [CX - 6, 0, -54] }, { from: [CX, 7.5, 13], look: [CX, 1.2, -8] },
    ];
  },
};
export default level;
