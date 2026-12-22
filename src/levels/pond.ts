import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler, InstancedMesh, LatheGeometry,
  Material, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col } from '../art/palette';
import { clamp, lerp, smooth } from '../core/rng';
import { foreseen, type Body, type Level, type NavNode, type Prim } from '../kit';
import { SURFACES, type Collider } from '../physics/collider';
import type { LevelDef } from './types';

/** mown patches on the grass */
const MEADOW = ['#7dcb49', '#64b338'];
/** water surface (drawn by the pond theme), island tops, resting lily pads */
const W = -2, G = -1, PAD = -1.62, KILL = -3.2;
const UP = new Vector3(0, 1, 0), AX = new Vector3(1, 0, 0), TAU = Math.PI * 2;
const frac = (x: number) => x - Math.floor(x);

// ---------------------------------------------------------------- painted geometry
// Everything is vertex coloured on one shared material, so whole scenes of props collapse into a handful of draw calls.
const VC = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74 });
const uT = { value: 0 };
/** Same material, but tops lean with the breeze. */
const SWAY = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide });
SWAY.onBeforeCompile = (s) => {
  s.uniforms.uT = uT;
  s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
    float bend = position.y * position.y * 0.0035; float ph = uT * 1.1 + instanceMatrix[3].x * 0.23 + instanceMatrix[3].z * 0.17;
    transformed.x += sin(ph) * bend; transformed.z += cos(ph * 0.8) * bend * 0.6;
    #endif`);
};
interface PartOpts { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number; sx?: number; sy?: number; sz?: number; to?: string }
const _e = new Euler(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _m = new Matrix4(), _c = new Color(), _c2 = new Color();
/** Paint a geometry one colour, or a vertical gradient (c on top, o.to at the bottom), then place it. */
function part(g0: BufferGeometry, c: string, o: PartOpts = {}): BufferGeometry {
  const g = g0.index ? g0.toNonIndexed() : g0;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  g.computeBoundingBox(); const y0 = g.boundingBox!.min.y, h = Math.max(1e-4, g.boundingBox!.max.y - y0);
  _c.set(col(c)); _c2.set(col(o.to ?? c));
  for (let i = 0; i < p.count; i++) { const k = o.to ? 1 - (p.getY(i) - y0) / h : 0; a[i * 3] = lerp(_c.r, _c2.r, k); a[i * 3 + 1] = lerp(_c.g, _c2.g, k); a[i * 3 + 2] = lerp(_c.b, _c2.b, k); }
  g.setAttribute('color', new BufferAttribute(a, 3));
  const s = o.s ?? 1; _m.compose(_p.set(o.x ?? 0, o.y ?? 0, o.z ?? 0), _q.setFromEuler(_e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), _s.set((o.sx ?? 1) * s, (o.sy ?? 1) * s, (o.sz ?? 1) * s));
  return g.applyMatrix4(_m);
}
const fuse = (gs: BufferGeometry[]) => mergeGeometries(gs, false)!;
const ball = (r = 1, w = 12, h = 8) => new SphereGeometry(r, w, h), tube = (r0: number, r1: number, h: number, n = 14) => new CylinderGeometry(r0, r1, h, n);
const lathe = (pts: number[][], seg = 32, from = 0, len = TAU) => new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg, from, len);
/** Repaint a kit primitive so it bakes together with the rest of the painted scenery. */
function paint(p: Prim, c: string, to?: string) { if (p.mesh) { p.mesh.geometry = part(p.mesh.geometry, c, { to }); p.mesh.material = VC; } return p; }

/** Many copies of one painted geometry in a single draw call. */
class Flock {
  mesh: InstancedMesh; n = 0;
  constructor(b: Level, geo: BufferGeometry, max: number, m: Material = VC, shadow = true) {
    this.mesh = new InstancedMesh(geo, m, max); this.mesh.castShadow = shadow; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0; b.group.add(this.mesh);
  }
  set(i: number, p: Vector3, q: Quaternion, sx: number, sy = sx, sz = sx) { this.mesh.setMatrixAt(i, _m.compose(p, q, _s.set(sx, sy, sz))); this.mesh.instanceMatrix.needsUpdate = true; }
  add(x: number, y: number, z: number, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) { this.mesh.count = this.n + 1; this.set(this.n, _p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), sx, sy, sz); return this.n++; }
}
/** Point in a body's local space, using the interpolated render pose. */
const localTo = (b: Body, x: number, y: number, z: number, out: Vector3) => out.set(x, y, z).applyQuaternion(b.node.quaternion).add(b.node.position);

// ---------------------------------------------------------------- props
function padGeo() {
  const gap = 0.16, g = [part(lathe([[0.2, -0.3], [0.86, -0.3], [1, -0.1], [1.02, 0.09], [0.96, 0.08], [0.9, 0.0], [0.45, 0.0], [0, 0.0]], 40, gap, TAU - gap * 2), 'leaf', { to: 'pine' })];
  for (let i = 0; i < 11; i++) { const a = gap + ((i + 0.5) / 11) * (TAU - gap * 2); g.push(part(new BoxGeometry(0.035, 0.03, 0.74), 'sprout', { x: Math.sin(a) * 0.48, y: 0.008, z: Math.cos(a) * 0.48, ry: a })); }
  g.push(part(tube(0.12, 0.14, 0.05, 12), 'sprout', { y: 0.012 })); return fuse(g);
}
function toadstoolGeo(cap: string, dots: string | null) {
  const g = [part(lathe([[0.2, -0.36], [0.62, -0.42], [0.96, -0.4], [1.03, -0.26], [0.99, -0.1], [0.86, -0.015], [0.55, 0], [0, 0]], 32), cap), part(lathe([[0.2, -0.4], [0.93, -0.43]], 32), 'cream')];
  if (dots) for (const [r, a, s] of [[0, 0, 0.2], [0.55, 0.3, 0.15], [0.58, 1.5, 0.19], [0.55, 2.7, 0.14], [0.6, 3.9, 0.18], [0.55, 5.1, 0.15], [0.93, 0.9, 0.12], [0.93, 2.1, 0.13], [0.93, 3.3, 0.12], [0.93, 4.5, 0.13], [0.93, 5.7, 0.12]]) g.push(part(ball(s, 12, 8), dots, { x: Math.sin(a) * r, y: r > 0.9 ? -0.14 : 0, z: Math.cos(a) * r, sy: r > 0.9 ? 1 : 0.16 }));
  return fuse(g);
}
function lotusGeo() {
  const g = [part(tube(0.74, 0.66, 0.3, 28), 'butter', { y: -0.15, to: 'mustard' })];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; g.push(part(ball(1, 6, 4), 'white', { to: 'radish', x: Math.sin(a) * 0.8, y: -0.13, z: Math.cos(a) * 0.8, ry: a, rx: -0.5, sx: 0.25, sy: 0.07, sz: 0.4 })); }
  for (let i = 0; i < 9; i++) { const a = ((i + 0.5) / 9) * TAU; g.push(part(ball(1, 6, 4), 'radish', { x: Math.sin(a) * 1.0, y: -0.26, z: Math.cos(a) * 1.0, ry: a, rx: -0.12, sx: 0.3, sy: 0.06, sz: 0.42 })); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.push(part(ball(0.06, 5, 3), 'mustard', { x: Math.sin(a) * 0.42, z: Math.cos(a) * 0.42, sy: 0.4 })); }
  return fuse(g);
}
/** Sits on the water facing -z. Mouth is 1.55 above its base so the tongue sweeps at shin height. */
function frogGeo(skin: string, dark: string, belly: string, hat: 'straw' | 'flower' | 'none') {
  const g = [
    part(ball(1, 18, 12), skin, { to: dark, y: 1.35, z: 0.3, sx: 2.35, sy: 1.75, sz: 2.3 }), part(ball(1, 18, 12), skin, { y: 2.15, z: -0.9, sx: 2.05, sy: 1.1, sz: 1.55 }),
    part(ball(1, 18, 10), belly, { y: 1.25, z: -0.85, sx: 1.9, sy: 0.8, sz: 1.5 }),
    part(new TorusGeometry(1.5, 0.05, 5, 24, 2.6), 'ink', { y: 1.72, z: -0.9, rx: -Math.PI / 2, sx: 1.28 }), // mouth line
  ];
  for (const s of [-1, 1]) {
    g.push(part(ball(0.78), skin, { x: s * 1.08, y: 3.0, z: -0.75 }), part(ball(0.6), 'white', { x: s * 1.16, y: 3.12, z: -1.08 }), part(ball(0.34), 'ink', { x: s * 1.2, y: 3.14, z: -1.5, sy: 0.82 }), part(ball(0.11, 8, 6), 'white', { x: s * 1.2 + 0.13, y: 3.3, z: -1.78 }));
    g.push(part(ball(1), skin, { to: dark, x: s * 2.0, y: 0.75, z: 0.9, sx: 0.85, sy: 1.15, sz: 1.5 }), part(new CapsuleGeometry(0.36, 1.1, 4, 12), skin, { x: s * 1.75, y: 0.75, z: -1.0, rz: s * 0.35, rx: 0.25 }));
    for (const t of [-1, 0, 1]) g.push(part(ball(0.26, 7, 5), dark, { x: s * 2.0 + t * 0.34, y: 0.16, z: -1.55 - (t === 0 ? 0.2 : 0), sy: 0.55, sz: 1.6 }));
    g.push(part(ball(0.32, 12, 8), 'radish', { x: s * 1.66, y: 2.05, z: -1.75, sz: 0.35, ry: -s * 0.7, sy: 0.7 }), part(ball(0.07, 8, 6), 'ink', { x: s * 0.28, y: 2.42, z: -2.36 }));
  }
  for (const [x, y, z, r] of [[-0.9, 2.75, 1.0, 0.5], [0.8, 2.85, 0.7, 0.62], [0.1, 2.3, 1.95, 0.55], [1.6, 2.05, 1.2, 0.4], [-1.7, 1.95, 1.0, 0.45]]) g.push(part(ball(r, 12, 8), dark, { x, y, z, sy: 0.4, rx: 0.4 * z, rz: -0.35 * x }));
  if (hat === 'straw') g.push(part(tube(1.5, 1.6, 0.14, 28), 'butter', { x: 0.35, y: 3.42, z: 0.05, rz: -0.16 }), part(ball(0.92, 20, 10), 'butter', { x: 0.4, y: 3.5, z: 0.05, sy: 0.85, rz: -0.16 }), part(tube(0.94, 0.95, 0.26, 24), 'tomato', { x: 0.37, y: 3.6, z: 0.05, rz: -0.16 }));
  if (hat === 'flower') { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.push(part(ball(0.34, 10, 8), 'turnip', { x: Math.sin(a) * 0.42, y: 3.32, z: Math.cos(a) * 0.42 + 0.1, sy: 0.4 })); } g.push(part(ball(0.26, 10, 8), 'mustard', { y: 3.42, z: 0.1 })); }
  return fuse(g);
}
/** Farmyard paddler with a picnic-cloth saddle: the flat top is where you stand. Faces -z, origin at the waterline. */
function duckGeo() {
  const hull = new BoxGeometry(3.3, 1.5, 4.5, 4, 3, 5), p = hull.attributes.position, v = new Vector3(), core = new Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); core.set(clamp(v.x, -0.85, 0.85), clamp(v.y, -0.1, 0.1), clamp(v.z, -1.45, 1.45)); v.sub(core).normalize().multiplyScalar(0.8).setY(v.y * 0.82).add(core); p.setXYZ(i, v.x, v.y, v.z); }
  hull.computeVertexNormals();
  const g = [part(hull, 'cream', { to: 'oak', y: 0.18 })];
  for (let x = 0; x < 4; x++) for (let z = 0; z < 5; z++) g.push(part(new BoxGeometry(0.62, 0.1, 0.62), (x + z) % 2 ? 'white' : 'tomato', { x: (x - 1.5) * 0.62, y: 0.94, z: (z - 2) * 0.62 + 0.2 }));
  for (const s of [-1, 1]) g.push(part(ball(1), 'oak', { to: 'bark', x: s * 1.62, y: 0.42, z: 0.35, sx: 0.24, sy: 0.55, sz: 1.35, rx: -0.12 }), part(ball(0.13, 10, 8), 'ink', { x: s * 0.58, y: 2.28, z: -2.72 }), part(ball(0.05, 6, 5), 'white', { x: s * 0.64, y: 2.34, z: -2.82 }));
  g.push(part(new ConeGeometry(0.55, 1.3, 12), 'oak', { y: 0.95, z: 2.3, rx: 0.95 }), part(new TorusGeometry(0.28, 0.1, 6, 12, 4.2), 'pine', { y: 1.45, z: 2.55, ry: Math.PI / 2 }));
  g.push(part(tube(0.5, 0.72, 1.3, 16), 'pine', { y: 1.2, z: -2.0, rx: -0.15 }), part(new TorusGeometry(0.6, 0.13, 6, 14), 'white', { y: 1.0, z: -1.98, rx: Math.PI / 2 - 0.15 }), part(ball(0.76), 'moss', { to: 'pine', y: 2.15, z: -2.2, sz: 1.06 }));
  g.push(part(ball(0.42, 14, 8), 'mustard', { y: 2.0, z: -3.0, sy: 0.34, sz: 1.25 }), part(ball(0.36, 14, 8), 'carrot', { y: 1.88, z: -2.92, sy: 0.3, sz: 1.2 }));
  return fuse(g);
}
function dragonflyGeo() {
  const g = [part(ball(0.34), 'denim', { sz: 1.5, sy: 1.05 }), part(ball(0.26), 'denim', { z: -0.68 })];
  for (const s of [-1, 1]) g.push(part(ball(0.22), 'tomato', { x: s * 0.2, y: 0.08, z: -0.8 }));
  for (let i = 0; i < 6; i++) g.push(part(new CapsuleGeometry(0.13 - i * 0.012, 0.3, 2, 6), i % 2 ? 'sky' : 'denim', { z: 0.65 + i * 0.42, y: 0.02 * i * i, rx: Math.PI / 2 }));
  return fuse(g);
}
function cattailGeo() {
  const g = [part(tube(0.07, 0.13, 10, 6), 'leaf', { to: 'pine', y: 5 }), part(new CapsuleGeometry(0.36, 1.7, 3, 8), 'bark', { to: 'soil', y: 8.7 }), part(new ConeGeometry(0.07, 1.1, 6), 'butter', { y: 10.4 })];
  for (const [a, h, l] of [[0.4, 7.6, 0.2], [2.3, 6.4, 0.28], [4.3, 8.4, 0.15]]) g.push(part(new ConeGeometry(0.3, h, 4), 'sprout', { to: 'moss', x: Math.sin(a) * h * l * 0.55, y: h * 0.49, z: Math.cos(a) * h * l * 0.55, ry: a, rx: l, sz: 0.25 }));
  return fuse(g);
}
function logGeo(len: number, r: number, stubs: [number, number][] = []) {
  // built along z; stubs are [along, angle]
  const g = [part(tube(r, r, len, r > 1 ? 26 : 16), 'bark', { rx: Math.PI / 2 })];
  for (const s of [-1, 1]) for (const [k, c] of [[0.86, 'oak'], [0.6, 'honey'], [0.52, 'oak'], [0.24, 'bark']] as const) g.push(part(tube(r * k, r * k, 0.04, 22), c, { z: s * (len / 2 + 0.02 + (1 - k) * 0.03), rx: Math.PI / 2 }));
  for (let i = 0; i < 15; i++) { const a = i * 2.4, z = ((i + 0.5) / 15 - 0.5) * len * 0.94; g.push(part(ball(1, 9, 5), i % 3 ? 'moss' : 'leaf', { x: Math.sin(a) * r * 0.985, y: Math.cos(a) * r * 0.985, z, rz: -a, sx: r > 1 ? 0.5 + (i % 4) * 0.12 : 0.24, sy: 0.07, sz: (r > 1 ? 0.8 : 0.4) + (i % 3) * 0.25 })); }
  for (let i = 0; i < 10; i++) { const a = i * 0.628 + 0.2; g.push(part(new BoxGeometry(0.09, 0.05, len * 0.97), 'soil', { x: Math.sin(a) * r, y: Math.cos(a) * r, rz: -a })); }
  for (const [z, a] of stubs) g.push(part(tube(0.2, 0.3, 0.95, 8), 'oak', { to: 'bark', x: Math.sin(a) * (r + 0.35), y: Math.cos(a) * (r + 0.35), z, rz: -a }), part(tube(0.17, 0.17, 0.05, 8), 'tomato', { x: Math.sin(a) * (r + 0.84), y: Math.cos(a) * (r + 0.84), z, rz: -a }));
  return fuse(g);
}
/** branch stubs on the raft: [along the log, angle round it] */
const STUBS: [number, number][] = [[-3.4, 0], [0.2, 2.1], [3.5, 4.2]];

// ---------------------------------------------------------------- the level
const level: LevelDef = {
  id: 'pond', name: 'Pond Hoppers', tagline: 'Lily pads were not built for this.', hint: 'Hop the pond before your pad sinks!',
  kind: 'race', duration: 130, theme: 'pond',
  build(b) {
    b.killY = KILL;
    /** Local frame: f metres ahead, s metres to the right. yaw 0 looks toward -z. */
    const frame = (x: number, z: number, yaw: number) => ({ yaw, at: (f: number, s: number, y = G): [number, number, number] => [x - Math.sin(yaw) * f + Math.cos(yaw) * s, y, z - Math.cos(yaw) * f - Math.sin(yaw) * s] });
    const LX = 23, F1 = frame(4.7, -1.5, 0.42), F2 = frame(-15.2, -48, -0.98), F3 = frame(LX, -73.6, 0), F4 = frame(LX, -118, 0.95), F5 = frame(-16.8, -146.5, -0.876);
    const scenery: BufferGeometry[] = [], prop = (...g: BufferGeometry[]) => { scenery.push(...g); };
    /** circles that dressing must stay out of */
    const keep: [number, number, number][] = [];
    /** arrow boards: x, z, yaw of the runner reading them, way to turn */
    const signs: [number, number, number, number][] = [];
    const clear = (x: number, z: number, m: number) => keep.every(([a, c, r]) => Math.hypot(a - x, c - z) > r + m);

    // --- nav graph by name, resolved to indexes at the end
    const names: string[] = [], nodes: NavNode[] = [], links: string[][] = [];
    const nav = (name: string, p: number[], o: Partial<NavNode>, ...to: string[]) => { names.push(name); nodes.push({ x: p[0], y: p[1], z: p[2], ...o }); links.push(to); };

    // --- solid ground
    let isles = 0;
    const tufts: [number, number, number][] = [];
    const isle = (p: number[], r: number, grass = 'leaf', top = p[1]) => {
      const y = top - (isles++ % 4) * 0.012; // a hair apart so overlapping tops never z-fight
      b.cyl(r, 3, { x: p[0], y: y - 1.5, z: p[2], hidden: true });
      const g = lathe([[r + 1.5, -2.2], [r + 0.95, W - y + 0.12], [r + 0.4, -0.55], [r + 0.12, -0.2], [r - 0.04, -0.02], [r - 0.5, 0], [0, 0]], 40), q = g.attributes.position;
      for (let i = 0; i < q.count; i++) if (q.getY(i) < -0.4) { const a = Math.atan2(q.getX(i), q.getZ(i)), k = 1 + 0.035 * Math.sin(a * 5 + p[0]) + 0.025 * Math.sin(a * 9 + p[2]); q.setX(i, q.getX(i) * k); q.setZ(i, q.getZ(i) * k); }
      const painted = part(g, grass), P = painted.attributes.position, C = painted.attributes.color as BufferAttribute;
      const rim = new Color(col('moss')), mud = new Color(col('soil')), sand = new Color(col('oak'));
      for (let i = 0; i < P.count; i++) { const h = P.getY(i); const c = h < W - y + 0.2 ? sand : h < -0.4 ? mud : h < -0.1 ? rim : null; if (c) C.setXYZ(i, c.r, c.g, c.b); }
      prop(painted.translate(p[0], y, p[2])); keep.push([p[0], p[2], r]);
      for (let i = 0; i < 3; i++) { const a = b.rng.range(0, TAU), d = b.rng.range(0.1, 0.55) * r, q2 = b.rng.range(0.9, 2.1); prop(part(new CircleGeometry(1, 16), MEADOW[i % 2], { x: p[0] + Math.sin(a) * d, y: G + 0.012 + ((isles * 3 + i) % 12) * 0.004, z: p[2] + Math.cos(a) * d, rx: -Math.PI / 2, rz: a, sx: q2, sy: q2 * 0.7 })); }
      for (let i = 0; i < r * 3; i++) { const a = b.rng.range(0, TAU), d = r * Math.sqrt(b.rng.range(0.35, 0.96)); tufts.push([p[0] + Math.sin(a) * d, y, p[2] + Math.cos(a) * d]); }
    };

    // --- lily pads: float back up when free, go down under a crowd, and give a lone hopper extra spring
    const pads: { body: Body; r: number; down: number; load: number }[] = [];
    const lily = (p: number[], r: number) => {
      const body = b.body(p[0], PAD, p[2], b.rng.range(0, TAU)), { collider } = body.cyl(r, 0.4, { y: -0.2, hidden: true, tag: 'lily', surface: { jump: 1.05 } });
      const me = { body, r, down: 0, load: 0 }, q = new Quaternion(), pos = new Vector3(), base = body.quat.clone(), ax = new Vector3(), soft = { ...SURFACES.normal, jump: 1.05 }, full = SURFACES.normal; let tx = 0, tz = 0; pads.push(me); keep.push([p[0], p[2], r]);
      b.onStep((t, dt) => {
        let n = 0, lx = 0, lz = 0; for (const c of b.world.characters) if (c.active && c.ground === collider) { n++; lx += c.pos.x - p[0]; lz += c.pos.z - p[2]; }
        me.load = n; collider!.surface = n > 2 ? full : soft;
        const k = 1 - Math.exp(-6 * dt); tx += ((n ? clamp(lz / r / n, -1, 1) * 0.1 : 0) - tx) * k; tz += ((n ? clamp(-lx / r / n, -1, 1) * 0.1 : 0) - tz) * k;
        body.move(pos.set(p[0], PAD - me.down + Math.sin(t * 1.3 + p[0]) * 0.04, p[2]), q.setFromAxisAngle(ax.set(tx, 0, tz).normalize(), Math.hypot(tx, tz)).multiply(base), dt);
      });
      return me;
    };

    // --- bouncers: red spots or pink petals always mean BOUNCE; brown caps are just steps
    const springs: { body: Body; r: number; kind: 0 | 1; sq: number }[] = [];
    const spring = (p: number[], r: number, power: number, kind: 'toadstool' | 'lotus') => {
      const body = b.body(p[0], p[1], p[2]), me = { body, r, kind: (kind === 'lotus' ? 1 : 0) as 0 | 1, sq: 0 };
      const { collider } = body.cyl(r * 0.95, 0.7, { y: -0.35, hidden: true, surface: { bounce: power }, tag: 'bouncer' });
      collider!.onTouch = (_c, n) => { if (n.y > 0.5) me.sq = 1; }; springs.push(me); keep.push([p[0], p[2], r]);
      const h = p[1] - W + 1.5; prop(part(tube(r * 0.24, r * 0.34, h, 14), kind === 'lotus' ? 'leaf' : 'cream', { to: kind === 'lotus' ? 'pine' : 'oak', x: p[0], y: p[1] - 0.3 - h / 2, z: p[2] }));
      return me;
    };
    /** brown shelf mushroom, plain solid step */
    const shelf = (p: number[], r: number) => {
      b.cyl(r * 0.97, 0.6, { x: p[0], y: p[1] - 0.3, z: p[2], hidden: true }); keep.push([p[0], p[2], r]);
      const h = p[1] - W + 1.5; prop(toadstoolGeo('oak', null).scale(r, 1.4, r).translate(p[0], p[1], p[2]), part(new TorusGeometry(r * 0.6, 0.05, 5, 24), 'honey', { x: p[0], y: p[1] + 0.01, z: p[2], rx: Math.PI / 2 }), part(tube(r * 0.26, r * 0.4, h, 14), 'cream', { to: 'bark', x: p[0], y: p[1] - 0.4 - h / 2, z: p[2] }));
    };

    // ============================================================ 0. the bank
    {
      const [cx, , cz] = F1.at(-9.5, 0); paint(b.box(26, 3, 21, { x: cx, y: G - 1.5, z: cz, ry: F1.yaw, round: 0.5 }), 'leaf', 'soil');
      for (const s of [-10, 0, 10]) isle(F1.at(-5.2, s), 6.2);
      for (let i = 0; i < 24; i++) { const [x, y, z] = F1.at(-10 - Math.floor(i / 8) * 1.6, ((i % 8) - 3.5) * 1.6); b.spawns.push({ x, y, z, yaw: F1.yaw }); }
      keep.push([cx, cz, 13]);
      nav('S1', F1.at(-5, -4), { spread: 3, r: 2.2 }, 'E1', 'E2'); nav('S2', F1.at(-5, 4), { spread: 3, r: 2.2 }, 'E3', 'E4');
    }

    // ============================================================ 1. lily field: pick a lane, keep hopping
    {
      const R = [5.8, 12.4, 19, 25.6, 32.2, 38.6];
      const rows: [number, number][][] = [
        [[-8, 2.2], [-3, 2.7], [2.6, 2.7], [7.8, 2.2]], [[-9.4, 1.7], [-4.6, 2.2], [4.8, 2.2], [9.4, 1.7]], [[-7.2, 2.5], [-2.2, 1.6], [2.4, 1.6], [7.4, 2.5]],
        [[-8.6, 1.7], [-4, 2.1], [0.4, 2.2], [4.8, 2.1], [9.2, 1.7]], [[-6.6, 2.3], [-1.9, 1.7], [2.7, 1.7], [7.4, 2.3]], [[-8.4, 1.8], [-3.6, 2.1], [1, 1.6], [5.4, 2.1]],
      ];
      rows.forEach((row, i) => row.forEach(([s, r]) => lily(F1.at(R[i], s), i ? r * 0.8 : r)));
      // the lotus skips a whole row
      spring(F1.at(14.4, 0.1, -1.35), 1.9, 19, 'lotus');
      const E = [-7.5, -3, 2.6, 7.4]; E.forEach((s, i) => nav('E' + (i + 1), F1.at(-0.1, s), { act: 'jump', spread: 0.8 }, ...[['p00', 'p01'], ['p01', 'p00'], ['p02', 'p03'], ['p03', 'p02']][i].slice(0, i === 0 || i === 3 ? 1 : 2)));
      const to: string[][][] = [
        [['p10', 'p11'], ['p11', 'lot'], ['p12', 'lot'], ['p13', 'p12']], [['p20'], ['p20', 'p21'], ['p22', 'p23'], ['p23']], [['p30', 'p31'], ['p31', 'p32'], ['p32', 'p33'], ['p33', 'p34']],
        [['p40'], ['p40', 'p41'], ['p41', 'p42'], ['p42', 'p43'], ['p43']], [['p50', 'p51'], ['p51', 'p52'], ['p52', 'p53'], ['p53']], [['A1'], ['A1', 'A2'], ['A2'], ['A3']],
      ];
      rows.forEach((row, i) => row.forEach(([s, r], j) => nav(`p${i}${j}`, F1.at(R[i], s, PAD), { act: 'jump', spread: r * 0.25 }, ...to[i][j])));
      nav('lot', F1.at(14.4, 0.1, -1.35), { r: 1.4, spread: 0.2 }, 'p32');
      nav('A1', F1.at(45.4, -5), { spread: 1.5 }, 'A'); nav('A2', F1.at(45.4, 0), { spread: 1.5 }, 'A'); nav('A3', F1.at(45.4, 5), { spread: 1.5 }, 'A');
    }

    // ============================================================ 2. frog flats: tongues to jump, a bullfrog to dodge, or toadstools over the top
    interface Frog { body: Body; puff: (t: number) => number; open: (t: number) => number; r: number }
    const frogs: Frog[] = [], tongues: { body: Body; len: number; tip: Vector3 }[] = [];
    {
      isle(F1.at(48.7, 0), 6.8); isle(F1.at(47.4, -7), 5); isle(F1.at(47.4, 7), 5);
      for (const [f, s, r] of [[6.5, 0.3, 5.3], [12.5, 0.4, 5], [19, 0, 6.2], [25.5, -0.4, 5.1], [31.5, 0, 5], [37.5, 0.4, 5.3]]) isle(F2.at(f, s), r);
      const frog = (p: number[], yaw: number, geo: BufferGeometry, r: number, puff: Frog['puff'], open: Frog['open'], solid = true) => {
        const body = b.body(p[0], W, p[2], yaw), m = body.decor(new Mesh(geo, VC)); m.castShadow = m.receiveShadow = true; m.userData.keep = true;
        if (solid) body.sphere(r, { y: 1.35, hidden: true, tag: 'frog' }); const f = { body, puff, open, r }; frogs.push(f); keep.push([p[0], p[2], r]); return f;
      };
      const zero = () => 0;
      /** Tongue frog. Cycle: rest, 0.75 s of puffing and gaping, flick out, sweep toward oncoming runners, reel in. Leaves the far edge of the lane free. */
      const licker = (f: number, side: 1 | -1, phase: number, geo: BufferGeometry) => {
        const PER = 2.7, at = F2.at(f, side * 7.2, W), yaw = F2.yaw + (side < 0 ? -1 : 1) * Math.PI / 2, u = (t: number) => frac(t / PER + phase) * PER + 0.3;
        const warn = (t: number) => { const x = u(t); return x < 1.05 ? 0 : x < 1.8 ? smooth((x - 1.05) / 0.6) : x < 2.7 ? 1 : 1 - (x - 2.7) / 0.3; };
        const fr = frog(at, yaw, geo, 2.35, (t) => { const x = u(t); return x > 1.05 && x < 1.8 ? smooth((x - 1.05) / 0.65) : x < 2 && x > 1.7 ? 1 - (x - 1.8) / 0.2 : 0; }, warn);
        const MAX = 9, mouth = new Vector3(0, 1.55, -2.2).applyQuaternion(fr.body.quat).add(fr.body.pos), tb = b.body(mouth.x, mouth.y, mouth.z), T = { body: tb, len: 0, tip: new Vector3() }; tongues.push(T);
        const { collider } = tb.capsule(0.27, 1, { hidden: true, knock: 13.5, knockUp: 6, tag: 'tongue' }), shape = collider!.shape as { hh: number }, dir = new Vector3(), pos = new Vector3(), q = new Quaternion(); let shot = false; tb.enabled = false;
        b.onStep((t, dt) => {
          const x = u(t), on = x > 1.8 && x < 2.95;
          if (!on) { if (tb.enabled) { tb.enabled = false; T.len = 0; } shot = false; return; }
          const len = Math.max(0.7, MAX * (x < 1.94 ? (x - 1.8) / 0.14 : x < 2.75 ? 1 : 1 - (x - 2.75) / 0.2)), swing = lerp(0.72, -0.72, smooth((x - 1.9) / 0.85));
          // yaw + swing: positive swing points further down the course for a left-hand frog, so mirror it on the right
          const a = yaw - side * -swing; dir.set(-Math.sin(a), 0, -Math.cos(a)); q.setFromUnitVectors(UP, dir); shape.hh = Math.max(0.05, len / 2 - 0.27); pos.copy(mouth).addScaledVector(dir, len / 2); T.len = len; T.tip.copy(mouth).addScaledVector(dir, len);
          if (!shot) { shot = true; tb.enabled = true; tb.teleport(pos, q); b.world.emit('fire', null, 0.7, mouth); } else tb.move(pos, q, dt);
        });
      };
      licker(9.6, 1, 0, frogGeo('leaf', 'moss', 'butter', 'straw'));
      licker(27.4, -1, 0.42, frogGeo('sprout', 'leaf', 'cream', 'flower'));
      licker(36.2, 1, 0.86, frogGeo('leaf', 'pine', 'cream', 'none'));
      // bogs: wade through at half speed or tiptoe round the edge
      for (const [f, s, br] of [[25.2, 2.1, 2.9], [32.4, -1.9, 2.9]]) {
        const [x, y, z] = F2.at(f, s); b.cyl(br, 0.14, { x, y, z, hidden: true, surface: { speed: 0.52, jump: 0.85 }, tag: 'mud' });
        prop(part(lathe([[br + 0.25, 0], [br, 0.1], [br - 0.25, 0.07], [0, 0.07]], 26), 'soil', { x, y, z })); for (let i = 0; i < 5; i++) { const a = i * 2.4 + f, d = br * 0.3 + i * 0.35; prop(part(ball(0.34 - i * 0.03, 10, 6), 'bark', { x: x + Math.sin(a) * d, y: y + 0.07, z: z + Math.cos(a) * d, sy: 0.45 })); }
      }
      // bullfrog in the middle: swells up and boings anybody leaning on him
      {
        const PER = 3, u = (t: number) => frac(t / PER + 0.2) * PER, swell = (t: number) => { const x = u(t); return x < 1.5 ? 0 : x < 2 ? 0.16 * Math.abs(Math.sin((x - 1.5) * 19)) : x < 2.14 ? smooth((x - 2) / 0.14) : x < 2.5 ? 1 : 1 - smooth((x - 2.5) / 0.5); };
        const at = F2.at(19, 0, G), fr = frog(at, F2.yaw + Math.PI, frogGeo('pine', 'moss', 'mustard', 'none'), 2, swell, zero, false); fr.body.teleport(new Vector3(at[0], G - 0.15, at[2]));
        const { collider } = fr.body.sphere(1.95, { y: 1.1, hidden: true, knock: 10.5, knockUp: 6, tag: 'bullfrog' }), shape = collider!.shape as { r: number }; let was = 0;
        b.onStep((t) => { const k = swell(t); shape.r = 1.95 + 0.95 * k; collider!.knockAlways = k > 0.35 && k >= was - 1e-6; if (k > 0.5 && was <= 0.5) b.world.emit('pop', null, 0.6, fr.body.pos); was = k; collider!.refresh(); });
      }
      // high line: four toadstools, never touch the ground
      const caps: [number, number, number, number, number, 'lotus' | 'toadstool'][] = [[1.3, -8.6, -0.85, 2, 18.5, 'lotus'], [8.2, -13, 1.9, 2.05, 14, 'toadstool'], [15.3, -13.6, 2.1, 2.05, 13.6, 'toadstool'], [22.5, -13.6, 2.1, 2.05, 13.6, 'toadstool'], [29.7, -13.2, 2.1, 2.05, 13.6, 'toadstool'], [36.4, -10.6, 1.9, 2.05, 13.6, 'toadstool']];
      caps.forEach(([f, s, y, r, pw, k], i) => { spring(F2.at(f, s, y), r, pw, k); nav('H' + i, F2.at(f, s, y), { r: 1.5, spread: 0.3 }, i < 5 ? 'H' + (i + 1) : 'L8'); });
      const [ax, , az] = F1.at(48.6, 0); b.checkpoint(ax, G, az + 1.5, 12, F2.yaw * 0.4);
      nav('A', [ax, G, az], { spread: 1.5 }, 'L1', 'L1', 'He'); nav('He', F2.at(-2.2, -4.6), { act: 'jump', spread: 0.4 }, 'H0');
      nav('L1', F2.at(5, 1.5), { spread: 2.5 }, 'L2'); nav('L2', F2.at(12, 0.5), { spread: 2.2 }, 'L3', 'L4');
      nav('L3', F2.at(19, -5), { spread: 0.7 }, 'L5'); nav('L4', F2.at(19, 5), { spread: 0.7 }, 'L5');
      nav('L5', F2.at(25, 0.5), { spread: 2.4 }, 'L6'); nav('L6', F2.at(32, 0), { spread: 2.2 }, 'L7'); nav('L7', F2.at(38.5, 0), { spread: 2.2 }, 'B'); nav('L8', F2.at(42.5, -4), { spread: 0.8 }, 'B');
    }

    // ============================================================ 3. log run: each log rolls the other way
    const logs: { body: Body; kind: number }[] = [], raft: { body: Body; kind: number }[] = [];
    {
      isle(F3.at(0, 0), 7.2);
      b.checkpoint(LX, G, -72.6, 10, 0); nav('B', F3.at(1.5, 0), { spread: 2 }, 'g0a', 'g0b');
      const RR = 1.75, roll = (x: number, z: number, len: number, speed: number) => {
        const body = b.body(x, G + 0.06 - RR, z); body.cyl(RR, len, { rx: Math.PI / 2, hidden: true, tag: 'log' }); keep.push([x, z - 3, 3], [x, z + 3, 3]);
        logs.push({ body, kind: 0 }); const q = new Quaternion(), ax = new Vector3(0, 0, 1); let a = 0; b.onStep((_t, dt) => { a += speed * dt; body.move(body.pos, q.setFromAxisAngle(ax, a), dt); });
      };
      const X = [LX - 3, LX + 3];
      roll(X[0], -86.2, 12.6, 1.35); roll(X[1], -86.2, 12.6, -1.35); isle([LX, G, -96], 4.7);
      // log raft: six logs spinning under your feet like a treadmill, two of them with branch stubs to hop
      const LR = 0.8, V = 3.8, Z = -100.4;
      b.box(10.6, 0.6, 9.6, { x: LX, y: G - 0.28, z: Z - 4, hidden: true, surface: { belt: new Vector3(0, 0, V) }, tag: 'raft' }); keep.push([LX - 2, Z - 2, 5], [LX + 2, Z - 7, 5]);
      for (let i = 0; i < 6; i++) {
        const stubs = i === 1 || i === 4 ? STUBS.map(([x, a]): [number, number] => [x * (i === 1 ? 1 : -1), a + i]) : [], body = b.body(LX, G + 0.03 - LR, Z - i * 1.6), q = new Quaternion(), ax = new Vector3(1, 0, 0); raft.push({ body, kind: stubs.length ? (i === 1 ? 1 : 2) : 0 });
        for (const [x, a] of stubs) body.capsule(0.24, 0.45, { x, y: Math.cos(a) * (LR + 0.35), z: Math.sin(a) * (LR + 0.35), rx: a, hidden: true, knock: 8, knockUp: 6, tag: 'stub' });
        let ang = i * 0.7; b.onStep((_t, dt) => { ang += (V / LR) * dt; body.move(body.pos, q.setFromAxisAngle(ax, ang), dt); });
      }
      for (const s of [-1, 1]) prop(part(new CapsuleGeometry(0.34, 9.6, 4, 10), 'bark', { to: 'soil', x: LX + s * 5.6, y: G - 0.45, z: Z - 4, rx: Math.PI / 2 }));
      b.checkpoint(LX, G, -95, 5, 0);
      'ab'.split('').forEach((k, i) => {
        const x = X[i], o = { spread: 0.35, r: 1.3 }, near = LX + (i ? 1.7 : -1.7);
        nav('g0' + k, [x, G, -78.6], o, 'g1' + k); nav('g1' + k, [x, G, -82.6], o, 'g2' + k); nav('g2' + k, [x, G, -86.4], o, 'g3' + k); nav('g3' + k, [x, G, -90.4], o, 'g4' + k); nav('g4' + k, [near, G, -95], { spread: 0.8 }, 'h0' + k);
        const c = LX + (i ? 1.8 : -1.8); nav('h0' + k, [c, G, -99], { spread: 1.2 }, 'h1' + k); nav('h1' + k, [c, G, -104.5], { spread: 1.8 }, 'h2' + k); nav('h2' + k, [c, G, -110.6], { spread: 1.5 }, 'C');
      });
    }

    // ============================================================ 4. duck convoy below, geysers and dragonfly leaves above
    const ducks: Body[] = [], divers: Body[] = [], geysers: { at: number[]; e: (t: number) => number }[] = [], leaves: Body[] = [];
    {
      isle(F4.at(0, 0), 6.6); isle([LX, G, -114], 5); isle(F4.at(3, -7), 5); isle(F4.at(1, 5), 6); isle(F4.at(1, 11.5), 6);
      const [cx, , cz] = F4.at(-0.5, 2.5); b.checkpoint(cx, G, cz, 22.4, F4.yaw);
      // Oval parades: the near row swims one way, the far row comes back the other.
      const parade = (o: { f: number; sL: number; sR: number; n: number; v: number; dir: 1 | -1; name: string; from: number; lanes: [number, number]; to: (s: number) => string }) => {
        const L = o.sR - o.sL, R = 3.6, per = 2 * L + TAU * R, gap = per / o.n, tmp = new Vector3(), q = new Quaternion(), q3 = new Quaternion(), D = o.dir, mid = (o.sL + o.sR) / 2;
        const swim = (u: number): [number, number, number] => { // -> f, s, heading (0 = toward +s), for dir 1; dir -1 is the mirror image
          if (u < L) return [o.f, u - L / 2, 0]; u -= L; if (u < Math.PI * R) { const a = u / R; return [o.f + R - Math.cos(a) * R, L / 2 + Math.sin(a) * R, a]; } u -= Math.PI * R;
          if (u < L) return [o.f + 2 * R, L / 2 - u, Math.PI]; u -= L; const a = u / R; return [o.f + R + Math.cos(a) * R, -L / 2 - Math.sin(a) * R, Math.PI + a];
        };
        // Ducks in bathing caps take a dip every six seconds: 0.9 s of wobbling first, then down and back up.
        const diver = (k: number) => k % 3 === 1, dive = (k: number, t: number): [number, number] => { // -> wobble, depth (0..1)
          if (!diver(k)) return [0, 0]; const u = frac(t / 6 + k * 0.37 + o.f * 0.05) * 6; return [u > 3.4 && u < 4.4 ? smooth((u - 3.4) / 0.3) : 0, u < 4.3 ? 0 : u < 4.7 ? smooth((u - 4.3) / 0.4) : u < 5.4 ? 1 : 1 - smooth((u - 5.4) / 0.6)];
        };
        for (let k = 0; k < o.n; k++) {
          const body = b.body(0, W, 0); let dip = 0, under = false; ducks.push(body); if (diver(k)) divers.push(body);
          const back = body.box(3.2, 1.6, 4.3, { y: 0.18, hidden: true, tag: 'duck' }).collider; body.sphere(0.72, { y: 2.1, z: -2.25, hidden: true }); body.cyl(0.5, 1.4, { y: 1.2, z: -2.05, hidden: true });
          b.onStep((t, dt) => {
            let n = 0; for (const c of b.world.characters) if (c.active && c.ground === back) n++; dip += (Math.min(0.5, n * 0.14) - dip) * (1 - Math.exp(-5 * dt));
            const [f, s, a] = swim((t * o.v + k * gap) % per), [wob, deep] = dive(k, t), p = F4.at(f, mid + s * D, W - dip - deep * 2.6 + Math.sin(t * 2 + k) * 0.05 + Math.sin(t * 26) * 0.05 * wob);
            q.setFromAxisAngle(UP, F4.yaw + D * (a - Math.PI / 2)).multiply(q3.setFromAxisAngle(AX, -0.5 * Math.sin(deep * Math.PI) + Math.sin(t * 19) * 0.035 * wob));
            if (deep > 0.4 !== under) { under = !under; b.world.emit('splash', null, 0.7, { x: p[0], y: W, z: p[2] }); } if (b.t < 0.05) body.teleport(tmp.set(...p), q); else body.move(tmp.set(...p), q, dt);
          });
        }
        const miss = (row: 0 | 1, s: number, t: number) => { const q2 = (s - mid) * D, u = row ? L + Math.PI * R + (L / 2 - q2) : q2 + L / 2, m = (u - t * o.v) / gap, k = ((Math.round(m) % o.n) + o.n) % o.n; return dive(k, t)[1] > 0.1 || dive(k, t + 0.5)[1] > 0.1 ? 9 : Math.abs(m - Math.round(m)) * gap; };
        // Lanes where a duck in the far row arrives just as you want to leave the near one: hop, hop, no waiting.
        const base = (L + Math.PI * R - o.v - 1.2) / 2; let i = 0;
        for (let m = -4; m < 14; m++) {
          const s = mid + (base - (m * gap) / 2) * D; if (s < o.lanes[0] || s > o.lanes[1]) continue;
          nav(`${o.name}0${i}`, F4.at(o.from, s), { act: 'jump', spread: 0.3, go: (t) => miss(0, s, t + 0.72) < 0.8 }, `${o.name}1${i}`);
          nav(`${o.name}1${i}`, F4.at(o.f, s, -1.05), { act: 'jump', spread: 0.3 }, `${o.name}2${i}`); nav(`${o.name}2${i}`, F4.at(o.f + 2 * R, s + 1.2 * D, -1.05), { act: 'jump', spread: 0.3 }, o.to(s)); i++;
        }
        return Array.from({ length: i }, (_, j) => `${o.name}0${j}`);
      };
      const d1 = parade({ f: 11.2, sL: -12, sR: 5, n: 7, v: 3, dir: 1, name: 'd', from: 5.7, lanes: [-9.2, 3.4], to: (s) => (s < -3 ? 'k0' : 'k1') });
      const d2 = parade({ f: 31.2, sL: -11.5, sR: 4.5, n: 6, v: 3.8, dir: -1, name: 'e', from: 26.7, lanes: [-8.6, 4], to: () => 'Di' });
      // sunken garden bricks
      for (const [s, r, y] of [[-6.3, 0.04, 0], [1.6, -0.05, -0.05]]) {
        const [x, , z] = F4.at(24.8, s), yaw = F4.yaw + r; paint(b.box(7.6, 2.6, 5, { x, y: G + y - 1.3, z, ry: yaw, round: 0.22 }), 'terracotta', 'clay'); keep.push([x, z, 4]);
        prop(part(new BoxGeometry(5.4, 0.06, 2.6), 'clay', { x, y: G + y + 0.005, z, ry: yaw }));
        for (let i = 0; i < 5; i++) { const [mx, , mz] = F4.at(24.8 + b.rng.range(-2.2, 2.2), s + b.rng.range(-3.4, 3.4)); prop(part(ball(1, 12, 6), 'moss', { x: mx, y: G + y, z: mz, sx: b.rng.range(0.4, 0.9), sz: b.rng.range(0.4, 0.8), sy: 0.07 })); }
      }
      const near = (s: number) => d2.filter((k) => { const n = nodes[names.indexOf(k)], [x, , z] = F4.at(26.7, s); return Math.hypot(n.x - x, n.z - z) < 5; });
      nav('k0', F4.at(24.4, -6), { spread: 1.8 }, ...near(-6)); nav('k1', F4.at(24.4, 1), { spread: 1.8 }, ...near(1));
      nav('Di', F4.at(44, -0.8), { spread: 1.5 }, 'D');
      // geysers take turns, so one is never more than a second and a half away
      const PER = 3; ([[3.6, 9.4, 0], [3.6, 13.4, 0.5]] as const).forEach(([f, s, ph], i) => {
        const at = F4.at(f, s), u = (t: number) => frac(t / PER + ph) * PER, on = (t: number) => u(t) > 2 && u(t) < 2.75;
        geysers.push({ at, e: (t) => { const x = u(t); return x < 1.2 ? 0 : x < 2 ? 0.1 * (x - 1.2) / 0.8 : x < 2.12 ? 0.1 + 0.9 * smooth((x - 2) / 0.12) : x < 2.75 ? 1 : 1 - smooth((x - 2.75) / 0.25); } });
        let was = false; b.onStep((t) => {
          const o = on(t); if (o && !was) b.world.emit('pop', null, 1, { x: at[0], y: at[1], z: at[2] }); was = o; if (!o) return;
          for (const c of b.world.characters) if (c.active && !c.remote && c.vel.y < 8 && c.pos.y > G - 0.6 && c.pos.y < G + 2.5 && Math.hypot(c.pos.x - at[0], c.pos.z - at[2]) < 1.55) c.launch(b.world, 20.5, c.vel.x * 0.4, c.vel.z * 0.4, 'launch');
        });
        nav('G' + i, at, { r: 0.9, spread: 0.3, go: on }, 'n1');
        prop(part(new TorusGeometry(1.75, 0.26, 8, 26), 'slate', { x: at[0], y: G + 0.02, z: at[2], rx: Math.PI / 2, sz: 0.6 }), part(tube(1.65, 1.65, 0.05, 28), 'pond', { x: at[0], y: G + 0.03, z: at[2] }));
        for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + i; prop(part(ball(0.34, 10, 7), k % 2 ? 'steel' : 'slate', { x: at[0] + Math.sin(a) * 1.85, y: G + 0.04, z: at[2] + Math.cos(a) * 1.85, sy: 0.55, ry: a, sx: 1.3 })); }
      });
      // upper leaves
      const leaf = (f: number, s: number, y: number, r: number) => { const p = F4.at(f, s, y), h = y - W + 1.5; b.cyl(r, 0.4, { x: p[0], y: y - 0.2, z: p[2], hidden: true }); prop(padGeo().scale(r, 1.1, r).rotateY(f).translate(...p), part(tube(0.2, 0.34, h, 10), 'leaf', { to: 'pine', x: p[0], y: y - 0.3 - h / 2, z: p[2] })); keep.push([p[0], p[2], r]); };
      leaf(9.8, 11.6, 4.5, 2.8); leaf(22.4, 10.4, 4.7, 2.7); leaf(35.4, 7, 4.5, 2.7);
      const swing = (t: number, ph: number) => Math.sin((t / 3.6 + ph) * TAU) * 2.9;
      const ferry = (f: number, s: number, y: number, ph: number) => {
        const fl = b.body(...F4.at(f, s, y), F4.yaw), fq = fl.quat.clone(), fp = new Vector3(); fl.cyl(2.2, 0.4, { y: -0.2, hidden: true, tag: 'carried' }); leaves.push(fl); keep.push([fl.pos.x, fl.pos.z, 4]);
        b.onStep((t, dt) => fl.move(fp.set(...F4.at(f, s + swing(t, ph), y + Math.sin(t * 2.3 + ph) * 0.12)), fq, dt));
      };
      ferry(16.1, 11, 4.7, 0); ferry(28.7, 9, 4.8, 0.35);
      nav('n1', F4.at(10, 11.5, 4.5), { act: 'jump', spread: 0.5, go: (t) => Math.abs(swing(t + 0.7, 0)) < 1.3 }, 'n2'); nav('n2', F4.at(16.1, 11, 4.7), { act: 'jump', spread: 0.2 }, 'n3');
      nav('n3', F4.at(22.6, 10.3, 4.7), { act: 'jump', spread: 0.5, go: (t) => Math.abs(swing(t + 0.7, 0.35)) < 1.3 }, 'n4'); nav('n4', F4.at(28.7, 9, 4.8), { act: 'jump', spread: 0.2 }, 'n5'); nav('n5', F4.at(35.8, 6.8, 4.5), { act: 'jump', spread: 0.6 }, 'Di');
      nav('C', F4.at(0, 1), { spread: 1.6, r: 2.2 }, ...d1, 'C2', 'C2'); nav('C2', F4.at(1.5, 8), { spread: 1.5 }, 'G0', 'G1');
    }

    // ============================================================ 5. up the stump: brown steps round the side, or two big bounces
    const TOP = 8.3, TX = 3, TZ = -163;
    {
      isle(F4.at(49, 0), 7.2);
      const [dx, , dz] = F5.at(-1, 0); b.checkpoint(dx, G, dz, 11, F5.yaw);
      nav('D', F5.at(0.5, 0), { spread: 1.8 }, 'm0', 'm0', 'u0');
      const st = [[15.2, -0.72], [12.2, -0.46], [10.1, -0.11], [9.6, 0.31], [9.4, 0.74], [9.2, 1.17], [8.7, 1.58], [7.7, 1.98]].map(([d, a], i): [number[], number] => [[TX + Math.sin(a) * d, -0.15 + i * 1.06, TZ + Math.cos(a) * d], 1.5]);
      nav('m0', F5.at(5.6, 1.6), { act: 'jump', spread: 0.6 }, 'm1');
      st.forEach(([p, r], i) => { shelf(p, r); nav('m' + (i + 1), p, { act: 'jump', spread: 0.3 }, i < 7 ? 'm' + (i + 2) : 'T'); });
      spring(F5.at(10.1, -3, -0.95), 2, 17.5, 'lotus'); spring(F5.at(16.2, -2.2, 2.6), 2.1, 21, 'toadstool');
      nav('u0', F5.at(4.8, -1.8), { act: 'jump', spread: 0.5 }, 'u1'); nav('u1', F5.at(10.1, -3, -0.95), { r: 1.4, spread: 0.2 }, 'u2'); nav('u2', F5.at(16.2, -2.2, 2.6), { r: 1.4, spread: 0.2 }, 'T');
      b.cyl(4.7, 12.4, { x: TX, y: TOP - 6.2, z: TZ, hidden: true }); b.floor(TX, TZ - 3.5, 7.8, 2.6, TOP, { hidden: true, h: 1.6 }); // square off the round top where the slide starts, or you slot into the notch
      keep.push([TX, TZ, 5]);
      const trunk = lathe([[6.9, -12.4], [5.7, -9.6], [4.95, -6], [4.75, -2.5], [4.8, -0.5], [4.72, -0.06], [4.4, 0], [0, 0]], 44), tp = trunk.attributes.position;
      for (let i = 0; i < tp.count; i++) if (tp.getY(i) < -0.3) { const a = Math.atan2(tp.getX(i), tp.getZ(i)), k = 1 + 0.045 * Math.sin(a * 11) + (tp.getY(i) < -8 ? 0.12 * Math.sin(a * 5) : 0); tp.setX(i, tp.getX(i) * k); tp.setZ(i, tp.getZ(i) * k); }
      trunk.computeVertexNormals(); prop(part(trunk, 'oak', { to: 'soil', x: TX, y: TOP, z: TZ }));
      [4.35, 3.6, 2.8, 1.9, 1.0].forEach((r, i) => prop(part(tube(r, r, 0.03, 36), i % 2 ? 'honey' : 'butter', { x: TX, y: TOP + 0.004 + i * 0.006, z: TZ })));
      const house = (g: BufferGeometry) => g.translate(0, 0.75, 5.2).rotateY(F5.yaw).translate(TX, 0, TZ);
      prop(house(part(new CapsuleGeometry(1.0, 1.7, 6, 18), 'bark', { y: 0.6, sz: 0.9 })), house(part(new CapsuleGeometry(0.8, 1.6, 6, 18), 'gingham', { y: 0.55, z: 0.14, sz: 1.05 })), house(part(ball(0.12, 8, 6), 'butter', { x: 0.42, y: 0.5, z: 0.92 })), house(part(tube(0.7, 0.7, 0.2, 20), 'bark', { x: 1.5, y: 4.3, z: -0.32, rx: Math.PI / 2 })), house(part(tube(0.52, 0.52, 0.24, 18), 'honey', { x: 1.5, y: 4.3, z: -0.3, rx: Math.PI / 2 })), house(part(new BoxGeometry(0.1, 1.05, 0.1), 'bark', { x: 1.5, y: 4.3, z: -0.16 })), house(part(new BoxGeometry(1.05, 0.1, 0.1), 'bark', { x: 1.5, y: 4.3, z: -0.16 })), house(part(tube(1.6, 1.9, 0.5, 22), 'terracotta', { y: -1.6, z: 0.35 })));
      for (let i = 0; i < 26; i++) { const a = i * 2.4, y = -0.6 + ((i * 0.618) % 1) * 8, rr = 4.8 + Math.max(0, 1.6 - y) * 0.12; prop(part(ball(1, 9, 5), i % 3 ? 'moss' : 'leaf', { x: TX + Math.sin(a) * rr, y, z: TZ + Math.cos(a) * rr, ry: a, rx: Math.PI / 2, sx: 0.24 + (i % 4) * 0.09, sy: 0.1, sz: 0.4 + (i % 5) * 0.12 })); }
      b.checkpoint(TX, TOP, TZ + 1.2, 6, 0); nav('T', [TX, TOP, TZ], { spread: 1.8, r: 2 }, 'w1', 'w2');
    }

    // ============================================================ 6. wet leaf slide, finish jetty
    const dews: [number, number, number, number][] = [];
    const Z0 = TZ - 4.75, Z1 = -183.6, Y1 = -0.5, FIN = -191;
    {
      const slope = (z: number) => lerp(TOP + 0.02, Y1, clamp((z - Z0) / (Z1 - Z0), 0, 1)), run = Z0 - Z1, L = Math.hypot(run, TOP - Y1), sp = 6.5, belt = new Vector3(0, (-(TOP - Y1) / L) * sp, (-run / L) * sp);
      b.ramp([TX, TOP + 0.02, Z0 + 0.1], [TX, Y1, Z1], 8.4, { hidden: true, surface: { grip: 0.3, belt }, tag: 'slide' });
      for (const s of [-1, 1]) b.capsule(0.55, L - 0.6, { x: TX + s * 4.3, y: (TOP + Y1) / 2 + 0.35, z: (Z0 + Z1) / 2, rx: Math.PI / 2 + Math.atan2(TOP - Y1, run) * -1, hidden: true, surface: { grip: 0.3, belt } });
      // leaf blade: curled edges, pale midrib, pointed tip that droops onto the jetty side
      const NU = 30, NV = 12, pos: number[] = [], colr: number[] = [], idx: number[] = [], cA = new Color(col('leaf')), cB = new Color(col('sprout')), cC = new Color(col('moss'));
      for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
        const u = i / NU, v = (j / NV) * 2 - 1, z = lerp(Z0 + 1.6, Z1 - 0.7, u), taper = u > 0.93 ? 1 - (u - 0.93) * 7 : u < 0.08 ? 0.72 + u * 3.5 : 1;
        pos.push(TX + v * 4.75 * taper, slope(z) + Math.abs(v) ** 5 * 0.95 - (u > 0.97 ? 0.12 : 0) + (u < 0.16 ? 0.09 : 0), z);
        const c = Math.abs(v) < 0.09 ? cB : Math.abs(v) > 0.85 ? cC : cA, vein = Math.abs(frac(u * 9 - Math.abs(v) * 1.3) - 0.5) < 0.09 ? 0.4 : 0; colr.push(lerp(c.r, cB.r, vein), lerp(c.g, cB.g, vein), lerp(c.b, cB.b, vein));
        if (i < NU && j < NV) { const a = i * (NV + 1) + j, d = a + NV + 1; idx.push(a, d, a + 1, d, d + 1, a + 1); idx.push(a, a + 1, d, d, a + 1, d + 1); }
      }
      const blade = new BufferGeometry(); blade.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); blade.setAttribute('color', new BufferAttribute(new Float32Array(colr), 3));
      blade.setIndex(idx.filter((_, i) => i % 12 < 6)); blade.computeVertexNormals(); const bm = b.decor(new Mesh(blade, new MeshStandardMaterial({ vertexColors: true, roughness: 0.2, side: DoubleSide }))); bm.receiveShadow = true; bm.userData.keep = true;
      const under = b.decor(new Mesh(blade.clone(), new MeshStandardMaterial({ color: new Color(col('moss')), roughness: 0.6, side: DoubleSide })), 0, -0.35, 0); under.castShadow = true; under.userData.keep = true;
      for (const [x, z, r] of [[-1.5, -171.8, 0.85], [1.7, -174.8, 0.95], [-1.1, -178.6, 0.85]]) { const y = slope(z) + r * 0.62; b.sphere(r, { x: TX + x, y, z, hidden: true, knock: 5.5, knockUp: 5, knockAlways: true, tag: 'dew' }); dews.push([TX + x, y, z, r]); }
      nav('w1', [TX - 3, slope(-171), -171], { spread: 0.4, r: 1.8 }, 'w3', 'w4'); nav('w2', [TX + 1.5, slope(-171), -171], { spread: 0.8, r: 1.8 }, 'w3', 'w4');
      nav('w3', [TX - 0.9, slope(-175), -175], { spread: 0.6, r: 1.8 }, 'w5'); nav('w4', [TX + 0.4, slope(-175), -175], { spread: 0.5, r: 1.8 }, 'w5');
      nav('w5', [TX + 1.6, slope(-180), -180], { spread: 0.9, r: 2 }, 'z'); nav('z', [TX, G, FIN - 0.6], { spread: 2.6, r: 0.4 });
      b.floor(TX, -192.4, 13, 16.6, G, { hidden: true, h: 1 }); keep.push([TX, -188, 9], [TX, -196, 9], [TX, -175, 6]);
      for (let i = 0; i < 15; i++) prop(part(new BoxGeometry(13.2 + b.rng.range(-0.3, 0.3), 0.36, 1.0), ['oak', 'honey', 'oak', 'bark'][i % 4], { x: TX, y: G - 0.18, z: -184.65 - i * 1.11, ry: b.rng.range(-0.008, 0.008) }));
      for (const s of [-1, 1]) { prop(part(new BoxGeometry(0.5, 0.5, 16.4), 'bark', { x: TX + s * 5, y: G - 0.62, z: -192.4 })); for (const z of [-185.6, -192.4, -199.6]) prop(part(tube(0.42, 0.5, 4.4, 14), 'bark', { to: 'soil', x: TX + s * 6.5, y: G - 1.1, z }), part(ball(0.5, 14, 8), 'cream', { x: TX + s * 6.5, y: G + 1.12, z, sy: 0.6 })); }
      // finish arch: two giant cattails, gingham banner, lotus garland
      for (const s of [-1, 1]) { prop(part(tube(0.34, 0.5, 9, 14), 'leaf', { to: 'pine', x: TX + s * 6.2, y: G + 4, z: FIN }), part(new CapsuleGeometry(0.85, 2.2, 6, 18), 'bark', { to: 'soil', x: TX + s * 6.2, y: G + 9.2, z: FIN }), part(new ConeGeometry(0.16, 1.6, 8), 'butter', { x: TX + s * 6.2, y: G + 11.8, z: FIN })); b.cyl(0.5, 6, { x: TX + s * 6.2, y: G + 3, z: FIN, hidden: true }); }
      for (let i = 0; i < 14; i++) for (let j = 0; j < 3; j++) { const x = (i - 6.5) * 0.88; prop(part(new BoxGeometry(0.88, 0.8, 0.22), (i + j) % 2 ? 'cream' : 'tomato', { x: TX + x, y: G + 6.9 - j * 0.8 - 0.012 * x * x * -1, z: FIN })); }
      for (const [x, k] of [[0, 1.25], [-3.3, 0.75], [3.3, 0.75]]) prop(lotusGeo().scale(k, k, k).rotateX(Math.PI / 2 - 0.25).translate(TX + x, G + 7.55, FIN + 0.2));
      for (let i = 0; i < 12; i++) prop(part(new BoxGeometry(1.0, 0.05, 1.0), i % 2 ? 'cream' : 'tomato', { x: TX + (i - 5.5) * 1.0, y: G + 0.02, z: FIN + 0.5 }), part(new BoxGeometry(1.0, 0.05, 1.0), i % 2 ? 'tomato' : 'cream', { x: TX + (i - 5.5) * 1.0, y: G + 0.02, z: FIN - 0.5 }));
      b.finishLine(TX, G, FIN, 13, 3, 9);
      const cheer = frogGeo('leaf', 'moss', 'butter', 'straw');
      for (const s of [-1, 1]) { const p = [TX + s * 9.6, W, FIN - 3], yaw = Math.PI - s * 0.7, body = b.body(p[0], W, p[2], yaw), m = body.decor(new Mesh(cheer, VC)); m.castShadow = m.receiveShadow = true; m.userData.keep = true; frogs.push({ body, puff: (t) => Math.max(0, Math.sin(t * 2.4 + s)) ** 2, open: () => 0, r: 2.3 }); keep.push([p[0], p[2], 3]); }
    }

    for (const [fr, f, s2, dir] of [[F1, 53.8, 1, 1], [F2, 51.5, -1.5, -1], [F3, 48.4, 1.2, -1], [F4, 54.6, -1, 1]] as const) { const p = fr.at(f, s2); signs.push([p[0], p[2], fr.yaw, dir]); b.cyl(0.2, 2.4, { x: p[0], y: G + 1.2, z: p[2], hidden: true }); }

    // ============================================================ wiring
    // pads go down 0.4 s after a landing, so that everybody online sees the same pads (see foreseen)
    foreseen(b, pads.length, 2.2, (i, y, dt) => { const { load: n, r } = pads[i]; return n ? Math.min(2.2, y + 0.92 * (1 + (n - 1) * 0.7) * (2 / r) * dt) : Math.max(0, y - 1.5 * dt); }, (i, y) => { pads[i].down = y; });
    b.path(nodes.map((n, i) => ({ ...n, next: links[i].length ? links[i].map((k) => { const j = names.indexOf(k); if (j < 0) throw new Error('pond nav: no node ' + k); return j; }) : [nodes.length] })));
    const soaked = new Set<number>();
    // wedged between a bobbing pad and a bank with your feet in the water: that is a dunking, not a place to hang about
    const wet = new Map<number, number>();
    b.onStep((_t, dt) => { for (const c of b.world.characters) { if (!c.active || c.remote || c.grounded || c.pos.y > G - 0.3) { wet.delete(c.id); continue; } const w = (wet.get(c.id) ?? 0) + dt; wet.set(c.id, w); if (w > 0.6 && c.vel.y < 4) c.pos.y = KILL - 0.1; } });
    b.onStep(() => { for (const c of b.world.characters) { if (!c.active || c.pos.y > W + 0.3) soaked.delete(c.id); else if (!soaked.has(c.id) && ((c.pos.y < W && c.vel.y < -3) || c.pos.y < KILL + 0.2)) { soaked.add(c.id); b.world.emit('splash', c, 1, { x: c.pos.x, y: W, z: c.pos.z }); } } });
    b.flyover = [
      { from: [18, 13, -206], look: [2, 0, -186] }, { from: [-20, 15, -172], look: [2, 3, -160] }, { from: [-14, 13, -118], look: [6, -1, -130] }, { from: [31, 12, -88], look: [16, -1, -104] },
      { from: [-24, 13, -72], look: [2, 0, -60] }, { from: [17, 11, -20], look: [-4, -1, -32] }, { from: [13, 5, 17], look: [4, -1, -4] },
    ];
    dress(b, { scenery, tufts, clear, pads, springs, frogs, tongues, logs, raft, ducks, divers, geysers, leaves, dews, gates: [...b.checkpoints, { x: F1.at(-3.4, 0)[0], y: G, z: F1.at(-3.4, 0)[2], w: 21, yaw: F1.yaw }], signs });
  },
};

// ---------------------------------------------------------------- visuals only, nothing below touches gameplay
interface Dress {
  scenery: BufferGeometry[]; tufts: [number, number, number][]; clear: (x: number, z: number, m: number) => boolean;
  pads: { body: Body; r: number; down: number; load: number }[]; springs: { body: Body; r: number; kind: 0 | 1; sq: number }[];
  frogs: { body: Body; puff: (t: number) => number; open: (t: number) => number; r: number }[]; tongues: { body: Body; len: number; tip: Vector3 }[];
  logs: { body: Body; kind: number }[]; raft: { body: Body; kind: number }[]; ducks: Body[]; divers: Body[]; geysers: { at: number[]; e: (t: number) => number }[]; leaves: Body[]; dews: [number, number, number, number][];
  gates: { x: number; y: number; z: number; w: number; yaw: number }[]; signs: [number, number, number, number][];
}
function dress(b: Level, d: Dress) {
  const rng = b.rng, v = new Vector3(), v2 = new Vector3(), q = new Quaternion(), q2 = new Quaternion(), e = new Euler();
  // checkpoint gates: cattail posts and a string of leaf pennants
  for (const g of d.gates) {
    const c = Math.cos(g.yaw), s = Math.sin(g.yaw), half = g.w / 2 + 0.4, H = g.w >= 20 ? 6.6 : 4.6;
    for (const k of [-1, 1]) { const x = g.x + c * half * k, z = g.z - s * half * k; d.scenery.push(part(tube(0.11, 0.16, H + 1, 8), 'moss', { x, y: g.y + H / 2 - 0.5, z }), part(new CapsuleGeometry(0.3, 0.9, 4, 12), 'bark', { x, y: g.y + H + 0.3, z })); }
    const n = Math.round(g.w * 1.1); for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n) * 2 - 1; d.scenery.push(part(new ConeGeometry(0.36, 0.8, 4), ['tomato', 'butter', 'cream', 'radish'][i % 4], { x: g.x + c * half * u, y: g.y + H - 0.55 - (1 - u * u) * 0.8, z: g.z - s * half * u, ry: g.yaw, rx: Math.PI, sz: 0.2 })); }
  }
  // hero props: a sunk watering can, a tipped flowerpot, arrow boards at the turns
  const at = (x: number, y: number, z: number, ry: number, gs: BufferGeometry[], rx = 0, rz = 0) => { const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(1, 1, 1)); for (const g of gs) d.scenery.push(g.applyMatrix4(m)); };
  at(17, W - 0.6, -34, 0.7, [part(tube(3.1, 3.5, 6.4, 30), 'mustard', { to: 'carrot', y: 3.2 }), part(tube(3.3, 3.3, 0.5, 30), 'butter', { y: 6.3 }), part(tube(2.9, 2.9, 0.1, 30), 'soil', { y: 6.56 }), part(tube(0.45, 0.8, 7.5, 14), 'mustard', { x: 4.9, y: 4.6, rz: -0.85 }), part(tube(1.5, 0.6, 1.1, 18), 'butter', { x: 7.9, y: 7.2, rz: -0.85 }), part(new TorusGeometry(2.5, 0.36, 8, 24, Math.PI), 'carrot', { y: 6.2 }), part(new TorusGeometry(1.9, 0.34, 8, 20, Math.PI), 'carrot', { x: -3.1, y: 3.4, rz: Math.PI / 2 })], 0.1, -0.12);
  at(4, W + 0.9, -93, 0.5, [part(lathe([[0.1, 0], [2.3, 0], [3.1, 4.4], [3.5, 4.4], [3.5, 5.6], [3.0, 5.6], [2.9, 4.6], [2.2, 0.5], [0, 0.5]], 30), 'terracotta', { to: 'clay' }), part(ball(2.6, 18, 10), 'soil', { y: 3.6, sy: 0.4 })], 0.2, 1.15);
  const sign = (x: number, z: number, yaw: number, dir: number) => { const head = new CylinderGeometry(0.85, 0.85, 0.2, 3).rotateX(Math.PI / 2).rotateZ((dir * Math.PI) / 2); at(x, G, z, yaw, [part(tube(0.15, 0.2, 2.9, 8), 'bark', { y: 1.4 }), part(new BoxGeometry(1.7, 0.8, 0.2), 'butter', { x: -0.25 * dir, y: 2.35, z: 0.18 }), part(head, 'butter', { x: 1.0 * dir, y: 2.35, z: 0.18 }), part(new BoxGeometry(1.5, 0.22, 0.1), 'tomato', { x: 0.1 * dir, y: 2.35, z: 0.3 }), part(ball(0.2, 8, 6), 'tomato', { y: 2.95 })], 0, 0.05 * dir); };
  for (const [x, z, yaw, dir] of d.signs) sign(x, z, yaw, dir);
  const world = new Mesh(fuse(d.scenery), VC); world.castShadow = world.receiveShadow = true; world.userData.keep = true; b.decor(world);

  const pads = new Flock(b, padGeo(), d.pads.length + d.leaves.length), caps = new Flock(b, toadstoolGeo('tomato', 'cream'), 12), lotus = new Flock(b, lotusGeo(), 8), bloom = new Flock(b, lotusGeo(), 30, VC, false);
  const nCap = d.springs.filter((s) => !s.kind).length, nLot = d.springs.length - nCap; caps.mesh.count = nCap; pads.mesh.count = d.pads.length + d.leaves.length; for (let i = 0; i < nLot; i++) lotus.add(0, -50, 0);
  const plain = new Flock(b, logGeo(12.6, 1.75), 2); plain.mesh.count = 2;
  // raft logs lie across the course: the builder runs along z, so turn it onto x and keep the stub angles in step with the colliders
  const across = (g: BufferGeometry) => g.rotateY(Math.PI / 2), rafts = [new Flock(b, across(logGeo(10.4, 0.8)), 4), ...[1, -1].map((k, i) => new Flock(b, across(logGeo(10.4, 0.8, STUBS.map(([x, a]) => [x * k, -(a + (i ? 4 : 1))]))), 1))]; rafts[0].mesh.count = 4; rafts[1].mesh.count = rafts[2].mesh.count = 1;
  const ducks = new Flock(b, duckGeo(), d.ducks.length); ducks.mesh.count = d.ducks.length;
  const cap = new Flock(b, fuse([part(new SphereGeometry(0.82, 16, 7, 0, TAU, 0, 1.45), 'tomato', { y: 2.2, z: -2.16, rx: 0.12, sz: 1.06 }), ...[0, 1, 2, 3, 4].map((i) => part(ball(0.15, 8, 5), 'cream', { x: Math.sin(i * 1.257) * 0.5, y: 2.84, z: -2.1 + Math.cos(i * 1.257) * 0.52, sy: 0.5, rx: Math.cos(i * 1.257) * 0.7, rz: -Math.sin(i * 1.257) * 0.7 })), ...[-1, 1].map((k) => part(new TorusGeometry(0.2, 0.06, 6, 14), 'butter', { x: k * 0.55, y: 2.26, z: -2.76, ry: k * 0.85 }))]), d.divers.length); cap.mesh.count = d.divers.length;
  const flies = new Flock(b, dragonflyGeo(), 12, VC, false), wings = new Flock(b, part(ball(1, 8, 4), 'white', { x: 1, sx: 1, sy: 0.02, sz: 0.24 }), 48, new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.55, roughness: 0.2, side: DoubleSide }), false);
  const throat = new Flock(b, part(ball(1, 18, 12), 'butter'), d.frogs.length), mouths = new Flock(b, part(ball(1, 16, 10), 'jam'), d.frogs.length, VC, false), tshaft = new Flock(b, part(tube(0.24, 0.3, 1, 12), 'radish'), d.tongues.length), ttip = new Flock(b, part(ball(0.52, 14, 10), 'radish'), d.tongues.length);
  const jet = new Flock(b, part(tube(0.8, 1.15, 1, 18), 'white', { to: 'sky', y: 0.5 }), 2, new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.62, roughness: 0.2 }), false), foam = new Flock(b, part(ball(1, 10, 8), 'white'), 60, VC, false);
  const dew = new Flock(b, part(ball(1, 20, 14), 'sky', { to: 'pond' }), 40, new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.68, roughness: 0.04, metalness: 0.1 })); for (const [x, y, z, r] of d.dews) dew.add(x, y, z, 0, r, r * 0.92, r);
  const rings = new Flock(b, part(new TorusGeometry(1, 0.035, 4, 32), 'white', { rx: Math.PI / 2, sz: 0.3 }), d.pads.length + 24, new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }), false); rings.mesh.count = d.pads.length + d.ducks.length;

  // reeds in clumps beside the course, never on it
  const reeds = new Flock(b, cattailGeo(), 190, SWAY, false); let guard = 0;
  while (reeds.n < 182 && guard++ < 900) { const x = rng.range(-46, 46), z = rng.range(24, -214); if (!d.clear(x, z, 5.4)) continue; for (let k = 0; k < rng.int(3, 7); k++) { const a = rng.range(0, TAU), r = rng.range(0.4, 2.4), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (reeds.n < 190 && d.clear(px, pz, 4.2)) reeds.add(px, W - 0.6, pz, rng.range(0, TAU), rng.range(0.75, 1.25), rng.range(0.55, 1.05)); } }
  const tuft = new Flock(b, fuse([0, 1, 2, 3].map((i) => part(new ConeGeometry(0.09, 0.62, 4), 'sprout', { to: 'moss', x: Math.sin(i * 1.7) * 0.13, y: 0.28, z: Math.cos(i * 1.7) * 0.13, rx: Math.cos(i * 1.7) * 0.35, rz: -Math.sin(i * 1.7) * 0.35 }))), d.tufts.length, SWAY, false);
  for (const [x, y, z] of d.tufts) tuft.add(x, y, z, rng.range(0, TAU), rng.range(0.7, 1.3));
  const daisy = new Flock(b, fuse([part(tube(0.03, 0.04, 0.5, 4), 'moss', { y: 0.25 }), ...[0, 1, 2, 3, 4].map((i) => part(ball(0.13, 5, 2), 'white', { x: Math.sin(i * 1.257) * 0.15, y: 0.5, z: Math.cos(i * 1.257) * 0.15, sy: 0.35 })), part(ball(0.1, 6, 4), 'mustard', { y: 0.53 })]), 170, SWAY, false);
  for (let i = 0; i < 130; i++) { const [x, y, z] = rng.pick(d.tufts); daisy.add(x + rng.range(-0.5, 0.5), y - 0.04, z + rng.range(-0.5, 0.5), rng.range(0, TAU), rng.range(0.7, 1.35)); }
  // floating flowers and duckweed, small enough that nobody mistakes them for a pad
  for (let i = 0; i < 260 && bloom.n < 30; i++) { const x = rng.range(-30, 32), z = rng.range(-8, -198); if (d.clear(x, z, 1.6)) bloom.add(x, W + 0.3, z, rng.range(0, TAU), rng.range(0.55, 0.95)); }
  const weed = new Flock(b, part(new CylinderGeometry(1, 1, 0.05, 10), 'sprout'), 340, VC, false);
  for (let i = 0; i < 60; i++) { const x = rng.range(-34, 34), z = rng.range(-6, -200); for (let k = 0; k < 6 && weed.n < 340; k++) weed.add(x + rng.range(-1.8, 1.8), W + 0.03, z + rng.range(-1.8, 1.8), 0, rng.range(0.1, 0.3), 1); }
  const stone = (sx: number, sy: number, k: number, o: PartOpts) => {
    const g = new SphereGeometry(1, 12, 8), P = g.attributes.position, n = new Vector3(); for (let i = 0; i < P.count; i++) { n.fromBufferAttribute(P, i); n.multiplyScalar(1 + 0.13 * Math.sin(n.x * 3.1 + n.z * 2.6 + k) + 0.08 * Math.sin(n.y * 5 + n.x * 4 + k)); P.setXYZ(i, n.x * sx, n.y * sy, n.z); }
    g.computeVertexNormals(); const out = part(g, 'steel', { to: 'slate' }), N = out.attributes.normal, C = out.attributes.color as BufferAttribute, a = new Color(col('moss')), c = new Color();
    for (let i = 0; i < N.count; i++) { c.fromBufferAttribute(C, i).lerp(a, smooth((N.getY(i) - 0.45) / 0.35)); C.setXYZ(i, c.r, c.g, c.b); } // moss grows on whatever faces up
    return out.rotateY(o.ry ?? 0).scale(o.s ?? 1, o.s ?? 1, o.s ?? 1).translate(o.x ?? 0, o.y ?? 0, o.z ?? 0);
  };
  const boulder = fuse([stone(1.15, 1, 0, {}), stone(1.2, 0.8, 2, { x: 1.2, y: -0.15, z: 0.4, ry: 1, s: 0.6 }), stone(1, 0.9, 4, { x: -0.7, y: -0.3, z: 0.9, ry: 2, s: 0.45 })]);
  const rocks = new Flock(b, boulder, 30);
  for (let i = 0; i < 300 && rocks.n < 26; i++) { const x = rng.range(-32, 34), z = rng.range(0, -200), r = rng.range(0.7, 2.2); if (d.clear(x, z, r + 1.2)) rocks.add(x, W + 0.1, z, rng.range(0, TAU), r, r * rng.range(0.8, 1.2), r * rng.range(0.8, 1.2)); }

  // soft mist lying on the water, and fireflies above it
  const disc = new CircleGeometry(1, 28, 0, TAU); disc.rotateX(-Math.PI / 2); const rgba = new Float32Array(disc.attributes.position.count * 4).fill(1); for (let i = 0; i < disc.attributes.position.count; i++) rgba[i * 4 + 3] = i === 0 ? 1 : 0; disc.setAttribute('color', new BufferAttribute(rgba, 4));
  const mist = new Flock(b, disc, 26, new MeshBasicMaterial({ color: '#fff4dc', vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false }), false); mist.mesh.receiveShadow = false; mist.mesh.renderOrder = 2;
  const puffs = Array.from({ length: 26 }, (_, i) => ({ x: rng.range(-34, 36), z: 4 - i * 8, r: rng.range(9, 17), p: rng.range(0, 9) })); mist.mesh.count = 26;
  const glow = new Flock(b, part(ball(0.07, 6, 5), 'white'), 46, new MeshBasicMaterial({ color: '#ffe9a0' }), false), bugs = Array.from({ length: 46 }, (_, i) => ({ x: rng.range(-20, 24), y: rng.range(0, 5), z: 6 - i * 4.4, p: rng.range(0, 9) })); glow.mesh.count = 46;
  const free = Array.from({ length: 6 }, (_, i) => ({ x: rng.range(-10, 14), y: rng.range(2.5, 6), z: -20 - i * 30, r: rng.range(5, 10), p: rng.range(0, 6) }));

  const wing = (i: number, px: Vector3, base: Quaternion, t: number) => { for (let k = 0; k < 4; k++) { const side = k % 2 ? Math.PI : 0, back = k > 1 ? 0.35 : -0.25, flap = Math.sin(t * 46 + i + (k > 1 ? 1.4 : 0)) * 0.42; q2.setFromEuler(e.set(0, side + (k % 2 ? back : -back), 0.15 + flap, 'YXZ')).premultiply(base); v2.set(0, 0.2, k > 1 ? 0.22 : -0.12).applyQuaternion(base).add(px); wings.set(i * 4 + k, v2, q2, 1.75, 1, 1.2); } };
  flies.mesh.count = d.leaves.length * 2 + free.length; wings.mesh.count = flies.mesh.count * 4;
  const ident = new Quaternion(), tintA = new Color(1, 1, 1), tintB = new Color(1.5, 0.85, 0.55), tc = new Color();

  b.onFrame((t, dt) => {
    uT.value = t;
    d.pads.forEach((p, i) => {
      const n = p.body.node; pads.set(i, n.position, n.quaternion, p.r, 1, p.r); pads.mesh.setColorAt(i, tc.copy(tintA).lerp(tintB, clamp(p.down * 0.8, 0, 1)));
      const w = frac(t * (p.load ? 1.4 : 0.25) + i * 0.37), k = p.r * (1 + w * (p.load ? 0.6 : 0.25)); rings.set(i, v.set(n.position.x, W + 0.03 - (p.load || w < 0.8 ? 0 : 0.1), n.position.z), ident, k, 1, k);
    });
    if (pads.mesh.instanceColor) pads.mesh.instanceColor.needsUpdate = true;
    d.leaves.forEach((l, i) => { pads.set(d.pads.length + i, l.node.position, l.node.quaternion, 2.25, 1.1, 2.25); for (const s of [-1, 1]) { const j = i * 2 + (s + 1) / 2; localTo(l, s * 2.35, 0.25, 0.1, v); flies.set(j, v, l.node.quaternion, 1.25); wing(j, v, l.node.quaternion, t); } });
    free.forEach((f, i) => { const a = t * (8 / f.r) * 0.5 + f.p, j = d.leaves.length * 2 + i; v.set(f.x + Math.sin(a) * f.r, f.y + Math.sin(t * 1.7 + f.p) * 0.6, f.z + Math.sin(a * 2) * f.r * 0.5); const dx = Math.cos(a), dz = Math.cos(a * 2); q.setFromAxisAngle(UP, Math.atan2(-dx, -dz)); flies.set(j, v, q, 0.8); wing(j, v, q, t); });
    let c0 = 0, l0 = 0; for (const s of d.springs) { s.sq = Math.max(0, s.sq - dt * 2.6); const k = 1 - Math.sin(s.sq * 13) * s.sq * 0.45, w = 1 + (1 - k) * 0.35, idle = 1 + Math.sin(t * 2.4 + s.r * 9 + s.body.pos.x) * 0.025; if (s.kind) lotus.set(l0++, s.body.node.position, ident, s.r * w * idle, k * 1.5, s.r * w * idle); else caps.set(c0++, s.body.node.position, ident, s.r * w * idle, k * 1.7, s.r * w * idle); }
    d.logs.forEach((l, i) => plain.set(i, l.body.node.position, l.body.node.quaternion, 1)); let rn = 0; for (const l of d.raft) rafts[l.kind].set(l.kind ? 0 : rn++, l.body.node.position, l.body.node.quaternion, 1);
    d.ducks.forEach((k, i) => { q.setFromAxisAngle(v.set(0, 0, 1), Math.sin(t * 3.2 + i) * 0.045).premultiply(k.node.quaternion); ducks.set(i, k.node.position, q, 1); const di = d.divers.indexOf(k); if (di >= 0) cap.set(di, k.node.position, q, 1); const w = frac(t * 0.7 + i * 0.3); localTo(k, 0, 0, 0.4 + w * 1.2, v); v.y = W + 0.03; rings.set(d.pads.length + i, v, k.node.quaternion, 1.7 + w * 1.1, 1, 2.6 + w * 0.8); });
    d.frogs.forEach((f, i) => {
      const p = f.puff(t), o = f.open(t), n = f.body.node, br = 1 + Math.sin(t * 2.1 + i * 2) * 0.012; const big = f.r === 2 ? 0.86 + p * 0.38 : 1; n.scale.set(big * (1 + p * 0.05), big * br * (1 + p * 0.03), big * (1 + p * 0.05));
      localTo(f.body, 0, (0.95 - p * 0.1) * big, (-1.75 - p * 0.25) * big, v); const th = (0.75 + p * 0.75) * big; throat.set(i, v, n.quaternion, th * 1.15, th * 0.85, th);
      localTo(f.body, 0, 1.6 * big, -1.35 * big, v); mouths.set(i, v, n.quaternion, 0.35 + o * 0.75, 0.05 + o * 0.42, 1 + o * 0.12);
    });
    throat.mesh.count = mouths.mesh.count = d.frogs.length; tshaft.mesh.count = ttip.mesh.count = d.tongues.length;
    d.tongues.forEach((g, i) => { const s = g.len > 0 ? 1 : 0.0001; tshaft.set(i, g.body.node.position, g.body.node.quaternion, s, Math.max(0.0001, g.len), s); ttip.set(i, g.tip, ident, s); });
    jet.mesh.count = d.geysers.length; let fo = 0;
    d.geysers.forEach((g, i) => {
      const k = g.e(t); jet.set(i, v.set(g.at[0], g.at[1], g.at[2]), ident, 0.55 + k * 0.45 + Math.sin(t * 31) * 0.04 * k, Math.max(0.02, k * 6.2), 0.55 + k * 0.45);
      for (let j = 0; j < 22; j++) { const w = frac(t * (0.9 + k * 0.9) + j * 0.383), a = j * 2.4, rr = 0.3 + (j % 5) * 0.24, sz = (0.07 + (j % 4) * 0.05) * (0.6 + k * 1.6 + (k > 0.01 ? 0.8 : 0)); foam.set(fo++, v.set(g.at[0] + Math.sin(a) * rr * (1 + k * w * 0.8), g.at[1] + 0.06 + w * (k > 0.1 ? 6.4 * k : 0.35), g.at[2] + Math.cos(a) * rr * (1 + k * w * 0.8)), ident, sz * (1 - w * 0.5)); }
    }); foam.mesh.count = fo;
    puffs.forEach((p, i) => mist.set(i, v.set(p.x + Math.sin(t * 0.07 + p.p) * 6, W + 0.35 + (i % 3) * 0.12, p.z + Math.cos(t * 0.05 + p.p) * 4), ident, p.r, 1, p.r * 0.6));
    bugs.forEach((p, i) => glow.set(i, v.set(p.x + Math.sin(t * 0.6 + p.p) * 2, p.y + Math.sin(t * 0.9 + p.p * 2) * 0.8, p.z + Math.cos(t * 0.5 + p.p) * 2), ident, 0.6 + 0.6 * Math.max(0, Math.sin(t * 2 + p.p * 3))));
  });
}
export default level;
