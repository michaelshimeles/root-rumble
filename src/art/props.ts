/**
 * Giant garden + kitchen props for set dressing. Visual only: add colliders yourself if players can reach them.
 *   b.decor(carrot(), x, y, z, yaw, scale)
 * Every prop is ONE mesh in the shared PAINT material, so static ones all merge into one draw call per level.
 * Origin = centre of the base on the ground, front faces +z (toward the camera at yaw 0). Heights below are metres at scale 1;
 * they suit props standing near the course. Scale 1.5-3 for skyline pieces.
 */
import { Color, type BufferGeometry, type Mesh } from 'three';
import { paintMesh, Sculpt, tone, wob, type P3 } from './shapes';

const cache = new Map<string, BufferGeometry>();
function prop(name: string, o: object, make: (S: Sculpt) => void, ao = 0.3): Mesh {
  const key = name + JSON.stringify(o); let g = cache.get(key); if (!g) { const S = new Sculpt(); make(S); cache.set(key, (g = S.geo(ao))); }
  const m = paintMesh(g); m.name = name; return m;
}
const CREAMY = new Color('#fff1d0'), INKY = new Color('#2b2118');
const TAU = Math.PI * 2;
/** which of n segments around Y a triangle centroid falls in */
export const slice = (p: { x: number; z: number }, n: number) => Math.floor((Math.atan2(p.x, p.z) / TAU + 1 + 1e-4) * n) % n;
const ring = (n: number, f: (a: number, i: number) => void) => { for (let i = 0; i < n; i++) f((i / n) * TAU, i); };
/** flat ellipse of petals or leaves around a point, tilted up by `lift` */
function petals(S: Sculpt, n: number, len: number, w: number, bend: number, color: string, o: { x?: number; y?: number; z?: number; from?: number; tilt?: number; turn?: number } = {}) {
  const P = new Sculpt(); ring(n, (a, i) => { const L = new Sculpt().leaf(len, w, bend, i % 2 ? color : tone(color, 0.12), { z: o.from ?? 0, rx: o.tilt ?? 1.2, seg: 4, blunt: 0.55 }); P.add(L, { ry: a + (o.turn ?? 0) }); }); S.add(P, { x: o.x, y: o.y, z: o.z });
}

// ---------------------------------------------------------------- vegetables + food
/** 'lie' rests along x (4.4 long); 'buried' pokes out of the soil, 3.2 tall with the leaves. */
export const carrot = (o: { pose?: 'lie' | 'buried'; color?: string } = {}) => prop('carrot', o, (S) => {
  const c = o.color ?? 'carrot', C = new Sculpt();
  C.lathe([[0, -3.4], [0.09, -3.2], [0.26, -2.4], [0.46, -1.3], [0.62, -0.4], [0.66, 0], [0.56, 0.26], [0.3, 0.34], [0, 0.3]], c, { seg: 16, rough: 0.6, mod: (_a, _r, y) => 1 + 0.035 * Math.sin(y * 9), tint: (p, k) => { if (Math.sin(p.y * 9) < -0.75) k.multiplyScalar(0.82); } });
  for (let i = 0; i < 7; i++) C.leaf(1.7 + wob(i) * 0.7, 0.42, 0.7 + wob(i + 9) * 0.5, i % 2 ? 'leaf' : 'moss', { y: 0.24, ry: (i / 7) * TAU, rx: 0.12, seg: 4 });
  if (o.pose === 'buried') { S.add(C, { y: 0.35 }); S.lathe([[1.3, 0], [1.05, 0.22], [0.7, 0.34], [0.6, 0.3]], 'soil', { seg: 14, mod: (a) => 1 + 0.09 * Math.sin(a * 5) }); }
  else S.add(C, { y: 0.62, rz: Math.PI / 2 - 0.13, x: -0.9 });
});
/** 1.7 tall */
export const tomato = (o: { color?: string } = {}) => prop('tomato', o, (S) => {
  S.lathe([[0, 0.04], [0.5, 0], [0.88, 0.25], [1.04, 0.72], [0.96, 1.15], [0.66, 1.42], [0.28, 1.46], [0, 1.36]], o.color ?? 'tomato', { seg: 24, rough: 0.28, mod: (a, r) => 1 + 0.035 * Math.cos(a * 6) * Math.min(1, r * 2) });
  ring(6, (a) => S.leaf(0.72, 0.24, 0.9, 'moss', { y: 1.38, ry: a, rx: 1.0, seg: 3 })); S.tube([[0, 1.36, 0], [0.03, 1.55, 0], [0.12, 1.75, 0.03]], 0.07, 'moss');
});
/** 1.9 tall upright. cup = striped egg cup, cracked = zigzag shell with the yolk showing. */
export const egg = (o: { cup?: boolean; cracked?: boolean; color?: string } = {}) => prop('egg', o, (S) => {
  const c = o.color ?? '#f7dfc0', y = o.cup ? 1.0 : 0;
  if (o.cup) { S.lathe([[0.75, 0], [0.75, 0.12], [0.3, 0.3], [0.26, 0.6], [0.7, 0.95], [0.86, 1.5], [0.78, 1.5], [0.6, 1.1]], 'cream', { seg: 20, rough: 0.35 }); S.dashes(0.845, 0.22, 10, 'denim', 'cream', { y: 1.33, rBot: 0.81 }); }
  const full: [number, number][] = [[0, 0], [0.42, 0.06], [0.7, 0.36], [0.78, 0.76], [0.7, 1.2], [0.48, 1.62], [0.24, 1.83], [0, 1.9]];
  if (!o.cracked) S.lathe(full, c, { y, seg: 20, rough: 0.55 });
  else { S.lathe(full.slice(0, 5), c, { y, seg: 20, rough: 0.55 }); ring(9, (a) => S.plate([[-0.26, 0], [0.26, 0], [0.02, 0.3]], 0.05, c, { x: Math.sin(a) * 0.68, y: y + 1.18, z: Math.cos(a) * 0.68, ry: a, rough: 0.55 })); S.ball(0.62, 'mustard', { y: y + 1.12, sy: 0.55, rough: 0.22 }); }
});
/** 2.2 tall wedge, 3.4 wide */
export const cheese = (o: { color?: string } = {}) => prop('cheese', o, (S) => {
  const c = o.color ?? 'butter', wedge: [number, number][] = [[-1.7, -1.1], [1.7, -1.1], [1.9, -0.5], [0, 1.9], [-1.9, -0.5]];
  S.plate(wedge.map(([x, y]) => [x, -y]).reverse() as [number, number][], 1.7, c, { rx: -Math.PI / 2, y: 0.95, rough: 0.6 });
  S.box(3.5, 1.74, 0.14, 'gingham', { y: 0.95, z: -1.14, rough: 0.4 });
  for (const [x, y, r] of [[0.35, 1.2, 0.26], [0.95, 0.6, 0.2], [0.42, 0.42, 0.14], [1.3, 1.25, 0.15]]) for (const s of [1, -1]) { const t = 1 - x / 1.9; S.ball(r, tone(c, -0.28), { x: s * x * 0.98, y, z: 1.9 - (1 - t) * 2.4, sz: 0.45, sx: 0.8, ry: s * 0.67, seg: 10 }); }
  for (const [x, z, r] of [[0.2, 0.5, 0.24], [-0.7, -0.3, 0.3], [0.7, -0.5, 0.18]]) S.cyl(r, r, 0.03, tone(c, -0.22), { x, y: 1.805, z, seg: 12 });
});
/** 2 tall loaf, 4.4 long along x; slices = how many are cut off the end */
export const bread = (o: { slices?: number } = {}) => prop('bread', o, (S) => {
  const out: [number, number][] = [[-0.85, 0], [0.85, 0], [0.95, 0.5], [1.06, 1.15], [1.0, 1.55], [0.65, 1.88], [0, 2], [-0.65, 1.88], [-1.0, 1.55], [-1.06, 1.15], [-0.95, 0.5]], n = o.slices ?? 2;
  const slab = (x: number, d: number, tilt = 0) => { S.plate(out, d, 'bark', { ry: Math.PI / 2, x, rz: tilt, rough: 0.8, tint: (p, c) => { if (p.y > 1.5) c.offsetHSL(0.01, 0.05, 0.07); } }); S.plate(out.map(([a, b]) => [a * 0.88, 0.1 + b * 0.9]), d + 0.05, '#f3d9a4', { ry: Math.PI / 2, x, rz: tilt, rough: 0.95 }); };
  slab(-0.6, 3.2 - n * 0.2); for (let i = 0; i < n; i++) slab(1.35 + i * 0.62, 0.34, -0.12 - i * 0.16);
  for (let i = 0; i < 3; i++) S.box(0.16, 0.08, 1.1, '#e8b878', { x: -1.5 + i * 0.75, y: 1.93, ry: 0.5, round: 0.04 });
});
/** 1.2 tall, 3 wide */
export const butterDish = (o: { bite?: boolean } = {}) => prop('butterDish', o, (S) => {
  S.lathe([[1.2, 0], [1.3, 0.1], [1.72, 0.26], [1.72, 0.34], [1.25, 0.2], [0, 0.2]], 'cream', { seg: 24, rough: 0.3, sz: 0.68 }); S.ring(1.7, 0.05, 'denim', { y: 0.31, sz: 0.68, rough: 0.35 });
  S.box(1.9, 0.75, 0.95, 'butter', { y: 0.58, round: 0.09, seg: 2, rough: 0.38 }); if (o.bite !== false) S.box(0.36, 0.72, 0.93, tone('butter', 0.2), { x: 1.24, y: 0.4, rz: -1.25, round: 0.05, rough: 0.38 });
});
/** 1.9 tall incl. sprout */
export const onion = (o: { color?: string } = {}) => prop('onion', o, (S) => {
  const c = o.color ?? 'beet'; S.lathe([[0, 0], [0.3, 0.02], [0.75, 0.3], [0.95, 0.75], [0.8, 1.15], [0.4, 1.4], [0.16, 1.62], [0.1, 1.95], [0, 1.98]], c, { seg: 27, rough: 0.35, crisp: true, tint: (p, k) => { if (slice(p, 27) % 3 === 0) k.lerp(CREAMY, 0.22); } });
});
/** 2.3 tall incl. leaves; sits half in the ground */
export const radish = (o: { color?: string } = {}) => prop('radish', o, (S) => radishInto(S, 0.95, 1.5, o.color ?? 'radish'));
/** 1.5 tall, 1.9 wide, ribbed */
export const pumpkin = (o: { color?: string } = {}) => prop('pumpkin', o, (S) => {
  S.lathe([[0, 0.1], [0.55, 0], [1.05, 0.32], [1.18, 0.75], [0.98, 1.18], [0.5, 1.4], [0, 1.28]], o.color ?? 'carrot', { seg: 36, rough: 0.5, mod: (a, r) => 1 - 0.1 * Math.abs(Math.cos(a * 4.5)) ** 6 * Math.min(1, r) }); S.tube([[0, 1.2, 0], [0.04, 1.55, 0], [0.26, 1.8, 0]], 0.13, 'moss');
});
/** 0.9 tall, 4 long along x, open pod with peas */
export const peaPod = () => prop('peaPod', {}, (S) => {
  for (const s of [1, -1]) S.leaf(4.2, 1.3, 0.25, s > 0 ? 'leaf' : 'moss', { x: -2.1, y: 0.25, z: s * 0.12, rz: -Math.PI / 2, ry: 0, rx: s * 0.9, seg: 6 }); for (let i = 0; i < 5; i++) S.ball(0.42 - Math.abs(i - 2) * 0.05, 'sprout', { x: -1.35 + i * 0.68, y: 0.5, rough: 0.3 }); S.tube([[-2, 0.25, 0], [-2.4, 0.4, 0], [-2.6, 0.7, 0.1]], 0.06, 'moss');
});

// ---------------------------------------------------------------- kitchen
/** 2.4 tall */
export const mug = (o: { color?: string; steam?: boolean } = {}) => prop('mug', o, (S) => {
  const c = o.color ?? 'pond'; S.lathe([[0.95, 0], [1.05, 0.08], [1.1, 0.5], [1.1, 2.3], [1.06, 2.4], [0.98, 2.4], [0.95, 2.3], [0.95, 1.95]], c, { seg: 24, rough: 0.25 });
  S.cyl(0.96, 0.96, 0.05, 'soil', { y: 1.95, seg: 24, rough: 0.2 }); S.dashes(1.115, 0.34, 14, 'cream', c, { y: 1.55, rough: 0.25 }); S.cyl(1.112, 1.112, 0.07, 'cream', { y: 1.86, open: true, seg: 24 }).cyl(1.112, 1.112, 0.07, 'cream', { y: 1.24, open: true, seg: 24 });
  S.tube([[1.05, 0.55, 0], [1.6, 0.65, 0], [1.8, 1.2, 0], [1.6, 1.8, 0], [1.05, 1.9, 0]], 0.16, c, { rad: 8, seg: 16, rough: 0.25 });
});
type Stand = { pose?: 'lie' | 'stand' };
const cutlery = (name: string, o: object & Stand, make: (S: Sculpt) => void) => prop(name, o, (S) => { const T = new Sculpt(); make(T); if (o.pose === 'stand') S.add(T); else S.add(T, { rx: -Math.PI / 2, y: 0.16, z: 2.2 }); });
const STEEL = '#c9d3d4';
const handle = (S: Sculpt, c: string) => { S.cap(0.17, 1.5, c, { y: 0.95, sx: 1.25, rough: 0.4 }); S.cyl(0.2, 0.2, 0.14, 'honey', { y: 1.82, sx: 1.1, rough: 0.3 }); S.box(0.2, 1.1, 0.12, STEEL, { y: 2.3, round: 0.05, rough: 0.25 }); };
/** 4.6 long. Lies along z by default (tip away from the camera), pose 'stand' = upright. */
export const fork = (o: Stand & { color?: string } = {}) => cutlery('fork', o, (S) => { handle(S, o.color ?? 'radish'); S.box(0.98, 0.42, 0.13, STEEL, { y: 3.02, round: 0.06, rough: 0.25 }); for (let i = 0; i < 4; i++) S.box(0.15, 1.35, 0.12, STEEL, { x: -0.41 + i * 0.273, y: 3.85, round: 0.05, rough: 0.25 }); });
export const spoon = (o: Stand & { color?: string } = {}) => cutlery('spoon', o, (S) => { handle(S, o.color ?? 'pond'); S.ball(0.68, STEEL, { y: 3.6, sy: 1.35, sz: 0.28, rough: 0.2, seg: 18 }); S.ball(0.56, '#8d9a9c', { y: 3.62, z: 0.09, sy: 1.35, sz: 0.2, rough: 0.2, seg: 16 }); });
export const knife = (o: Stand & { color?: string } = {}) => cutlery('knife', o, (S) => { handle(S, o.color ?? 'honey'); S.plate([[-0.32, 2.6], [0.28, 2.6], [0.34, 3.9], [0.12, 4.5], [-0.18, 4.62], [-0.32, 4.3]], 0.1, STEEL, { rough: 0.22 }); });
/** 4.6 long wooden spoon */
export const woodenSpoon = (o: Stand = {}) => cutlery('woodenSpoon', o, (S) => { S.cyl(0.13, 0.17, 3.1, 'oak', { y: 1.6, grain: 'y', seg: 10 }); S.ball(0.66, 'oak', { y: 3.7, sy: 1.3, sz: 0.3, grain: 'y', seg: 16 }); S.ball(0.5, 'bark', { y: 3.74, z: 0.11, sy: 1.3, sz: 0.2, seg: 14 }); });
/** 5 tall balloon whisk */
export const whisk = (o: Stand & { color?: string } = {}) => cutlery('whisk', o, (S) => { S.cap(0.24, 1.6, o.color ?? 'pond', { y: 1.05, rough: 0.4 }); S.cyl(0.2, 0.26, 0.3, STEEL, { y: 2.1, rough: 0.25 }); whiskInto(S, 2.2, 2.7, 0.82, 5, 0.045); });
/** 6 long rolling pin along x, 1 tall */
export const rollingPin = (o: { color?: string } = {}) => prop('rollingPin', o, (S) => { const T = new Sculpt(); T.lathe([[0.4, -1.9], [0.5, -1.82], [0.5, 1.82], [0.4, 1.9]], 'oak', { seg: 18, grain: 'y' }); for (const s of [-1, 1]) { T.cyl(0.13, 0.13, 0.3, STEEL, { y: s * 2.02 }); T.cap(0.2, 0.7, o.color ?? 'leaf', { y: s * 2.6, rough: 0.4 }); } S.add(T, { rz: Math.PI / 2, y: 0.5 }); });
/** 2.9 tall, gingham lid, invented label */
export const jar = (o: { color?: string; label?: string; lid?: string } = {}) => prop('jar', o, (S) => {
  const c = o.color ?? 'jam'; S.lathe([[0.85, 0], [1.02, 0.1], [1.06, 0.4], [1.06, 1.75], [0.86, 2.08], [0.8, 2.3]], c, { seg: 22, rough: 0.12, tint: (p, k) => { if (p.y > 1.7) k.lerp(CREAMY, 0.55); } });
  const lid = o.lid ?? 'gingham'; S.lathe([[1.12, 2.02], [1.0, 2.28], [0.94, 2.42], [0.9, 2.62], [0, 2.72]], lid, { seg: 24, crisp: true, mod: (a, _r, y) => (y < 2.1 ? 1 + 0.07 * Math.sin(a * 12) : 1), tint: (p, k) => { if (Math.floor((Math.atan2(p.x, p.z) / TAU + 1) * 24) % 2) k.lerp(CREAMY, 0.75); } });
  S.ring(0.95, 0.06, 'moss', { y: 2.38 }); S.box(1.35, 0.95, 0.06, 'cream', { y: 0.98, z: 1.05, round: 0.02 }); S.text(o.label ?? 'JAM', (o.label ?? 'JAM').length > 4 ? 0.26 : 0.4, tone(c, -0.3), { y: 0.98, z: 1.09, depth: 0.05 });
});
/** Checked cloth lying on the ground, w x d, with a rumpled edge. 0.1 thick. */
export const teaTowel = (o: { w?: number; d?: number; color?: string; hang?: boolean } = {}) => prop('teaTowel', o, (S) => {
  const w = o.w ?? 5, d = o.d ?? 3.6, c = o.color ?? 'gingham', nx = Math.round(w / 0.45) | 1, nz = Math.round(d / 0.45) | 1, T = new Sculpt();
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const a = i % 2, b = j % 2, x = ((i + 0.5) / nx - 0.5) * w, z = ((j + 0.5) / nz - 0.5) * d; T.box(w / nx, 0.06, d / nz, a && b ? c : a || b ? tone(c, 0.5) : 'cream', { x, z, y: 0.05 + (o.hang ? 0 : 0.04 * Math.sin(x * 1.7 + z)), rx: 0, rough: 0.95 }); }
  for (const s of [-1, 1]) for (let i = 0; i < nx; i += 1) T.box(0.1, 0.04, 0.3, 'cream', { x: ((i + 0.5) / nx - 0.5) * w, y: 0.04, z: s * (d / 2 + 0.14) });
  S.add(T, o.hang ? { rx: Math.PI / 2, y: d / 2 + 0.3 } : {});
}, 0);
/** 1.5 tall clothes peg */
export const peg = (o: { color?: string } = {}) => prop('peg', o, (S) => { for (const s of [-1, 1]) S.box(0.2, 1.5, 0.26, o.color ?? 'oak', { x: s * 0.14, y: 0.75, rz: s * -0.07, grain: 'y', round: 0.05 }); S.ring(0.17, 0.05, STEEL, { y: 0.95, rx: Math.PI / 2 }); });

// ---------------------------------------------------------------- garden kit
/** 2.2 tall, 2.6 wide. plant: what grows in it. */
export const flowerpot = (o: { color?: string; plant?: 'none' | 'herb' | 'daisy' | 'cactus'; tipped?: boolean } = {}) => prop('flowerpot', o, (S) => {
  const c = o.color ?? 'terracotta', T = new Sculpt(); T.lathe([[0, 0], [0.82, 0], [0.82, 0], [1.14, 1.55], [1.32, 1.55], [1.36, 2.12], [1.3, 2.2], [1.18, 2.2], [1.14, 1.9]], c, { seg: 22, rough: 0.85 }); T.cyl(1.15, 1.1, 0.06, 'soil', { y: 1.9, seg: 18 }); T.cyl(1.005, 0.985, 0.12, tone(c, 0.3), { y: 0.85, open: true, seg: 22 });
  if (o.plant === 'herb') ring(16, (a, i) => T.leaf(1.0 + wob(i) * 0.8, 0.5, 0.7, i % 3 ? 'leaf' : 'sprout', { x: Math.sin(a) * 0.4 * wob(i + 2), z: Math.cos(a) * 0.4 * wob(i + 2), y: 1.9, ry: a, rx: 0.3 + wob(i + 5) * 0.5, seg: 3 }));
  if (o.plant === 'daisy') for (const [x, z, h] of [[0.3, 0.2, 1.6], [-0.5, 0, 1.15], [0.1, -0.5, 2.1]]) daisyInto(T, x, 1.9, z, h, 0.55);
  if (o.plant === 'cactus') { T.lathe([[0.4, 1.85], [0.62, 2.3], [0.62, 3.1], [0.4, 3.55], [0, 3.7]], 'moss', { seg: 24, mod: (a) => 1 + 0.07 * Math.cos(a * 8) }); petals(T, 7, 0.45, 0.2, 0.4, 'radish', { y: 3.66, tilt: 0.8 }); }
  if (o.tipped) S.add(T, { rz: 1.42, y: 1.3, x: 1 }); else S.add(T);
});
/** 4.8 tall stuck in the ground; pose 'lie' = flat, along z */
export const trowel = (o: { pose?: 'stand' | 'lie'; color?: string } = {}) => prop('trowel', o, (S) => {
  const T = new Sculpt(); T.plate([[0, 0], [0.42, 0.42], [0.66, 1.1], [0.66, 1.9], [0.4, 2.2], [-0.4, 2.2], [-0.66, 1.9], [-0.66, 1.1], [-0.42, 0.42]], 0.12, STEEL, { rough: 0.3 }); T.box(0.12, 1.7, 0.1, '#93a1a4', { y: 1.25, z: 0.05 });
  T.tube([[0, 2.0, 0.05], [0, 2.5, 0.22], [0, 2.9, 0.12], [0, 3.2, 0]], 0.1, STEEL, { rough: 0.3 }); T.cyl(0.2, 0.17, 0.22, 'honey', { y: 3.2, rough: 0.3 }); T.cap(0.23, 1.2, o.color ?? 'oak', { y: 4.0, grain: 'y' }); T.dashes(0.238, 0.2, 2, 'leaf', 'leaf', { y: 4.5 });
  if (o.pose === 'lie') S.add(T, { rx: -Math.PI / 2, y: 0.2, z: 2.4 }); else { S.add(T, { y: -0.7, rx: -0.12, rz: 0.1 }); S.lathe([[1.1, 0], [0.7, 0.2], [0, 0.26]], 'soil', { seg: 12, mod: (a) => 1 + 0.1 * Math.sin(a * 4) }); }
});
/** 3.6 tall, 5.5 wide along x, spout on +x */
export const wateringCan = (o: { color?: string } = {}) => prop('wateringCan', o, (S) => canInto(S, 1, o.color ?? 'pond', 'cream'));
export const SEEDS = [
  { name: 'MOON PEAS', color: 'denim', art: 'pea' }, { name: 'GIGGLE BEET', color: 'plum', art: 'root' }, { name: 'SIR TURNIP', color: 'moss', art: 'root' }, { name: 'DOZY DAISY', color: 'pond', art: 'flower' },
  { name: 'LOUD LEEK', color: 'pine', art: 'leek' }, { name: 'SUN SNAP', color: 'terracotta', art: 'flower' }, { name: 'WOBBLE BEAN', color: 'mustard', art: 'pea' }, { name: 'GRUFF CARROT', color: 'bark', art: 'carrot' },
] as const;
/** 4 tall paper packet leaning back a little. kind picks from SEEDS; stake puts it on a cane like a row marker (5.2 tall). */
export const seedPacket = (o: { kind?: number; stake?: boolean } = {}) => prop('seedPacket', o, (S) => {
  const k = SEEDS[(o.kind ?? 0) % SEEDS.length], T = new Sculpt(); T.box(2.7, 3.7, 0.22, 'cream', { y: 1.9, round: 0.05, rough: 0.9 }); T.box(2.7, 0.5, 0.25, k.color, { y: 3.55, rough: 0.9 }); for (let i = 0; i < 9; i++) T.box(0.15, 0.16, 0.24, k.color, { x: -1.2 + i * 0.3, y: 3.84, rough: 0.9 });
  T.box(2.4, 1.95, 0.05, tone(k.color, 0.42), { y: 2.2, z: 0.115, rough: 0.9 }); const [a, b] = k.name.split(' '); T.text(a, 0.36, k.color, { y: 0.93, z: 0.13, depth: 0.05, thick: 0.055 }); T.text(b, 0.36, k.color, { y: 0.4, z: 0.13, depth: 0.05, thick: 0.055 });
  if (k.art === 'pea') { T.leaf(1.9, 0.85, 0.1, 'leaf', { x: -0.95, y: 2.2, z: 0.16, rz: -Math.PI / 2 }); for (let i = 0; i < 4; i++) T.ball(0.22, 'sprout', { x: -0.45 + i * 0.32, y: 2.2, z: 0.2, sz: 0.5, seg: 9 }); }
  if (k.art === 'root') { T.ball(0.55, k.name[0] === 'G' ? 'beet' : 'turnip', { y: 2.0, z: 0.14, sz: 0.3, seg: 14 }); T.plate([[-0.14, 0], [0, -0.45], [0.14, 0]], 0.08, 'cream', { y: 1.52, z: 0.16 }); for (const s of [-1, 0, 1]) T.leaf(0.65, 0.25, 0.05, 'leaf', { x: s * 0.1, y: 2.45, z: 0.18, rz: -s * 0.45, seg: 3 }); }
  if (k.art === 'flower') { ring(9, (r) => T.leaf(0.7, 0.32, 0.02, k.color === 'pond' ? 'cream' : 'honey', { y: 2.2, z: 0.18, rz: r, seg: 3 })); T.ball(0.26, k.color === 'pond' ? 'honey' : 'soil', { y: 2.2, z: 0.2, sz: 0.5, seg: 10 }); }
  if (k.art === 'leek') { T.box(0.34, 1.0, 0.1, 'cream', { y: 1.8, z: 0.16, round: 0.1 }); for (const s of [-1, 0, 1]) T.leaf(0.95, 0.3, 0.05, 'moss', { y: 2.2, z: 0.18, rz: s * 0.4, seg: 3 }); }
  if (k.art === 'carrot') { T.plate([[-0.32, 0.3], [0, -0.95], [0.32, 0.3], [0.15, 0.42], [-0.15, 0.42]], 0.1, 'carrot', { y: 2.2, z: 0.16 }); for (const s of [-1, 0, 1]) T.leaf(0.55, 0.22, 0.05, 'leaf', { y: 2.55, z: 0.18, rz: s * 0.5, seg: 3 }); }
  if (o.stake) { S.cyl(0.1, 0.1, 2.6, 'oak', { y: 0.6, z: -0.2, seg: 8, grain: 'y' }); S.add(T, { y: 1.3, rz: 0.04 }); } else S.add(T, { rx: -0.1 });
});
/** 3 tall by default */
export const daisy = (o: { h?: number; color?: string } = {}) => prop('daisy', o, (S) => daisyInto(S, 0, 0, 0, o.h ?? 3, 1, o.color));
/** 9 tall by default, faces +z */
export const sunflower = (o: { h?: number } = {}) => prop('sunflower', o, (S) => {
  const h = o.h ?? 9, F = new Sculpt(); S.tube([[0, 0, 0], [0.15, h * 0.35, -0.1], [-0.1, h * 0.7, -0.05], [0, h, 0.25]], 0.17, 'moss', { seg: 9, rad: 7 });
  for (let i = 0; i < 5; i++) S.leaf(1.7 - i * 0.12, 1.15, 1.1, i % 2 ? 'leaf' : 'moss', { y: h * (0.18 + i * 0.13), ry: i * 2.3, rx: 0.7, seg: 4 });
  petals(F, 16, 1.35, 0.55, 0.35, 'honey', { from: 0.75, tilt: 1.35 }); petals(F, 12, 1.1, 0.5, 0.15, 'mustard', { from: 0.75, tilt: 1.15, turn: 0.13, y: 0.05 });
  F.lathe([[1.0, -0.15], [1.02, 0.08], [0.7, 0.2], [0, 0.24]], 'soil', { seg: 20, crisp: true, tint: (p, c) => { if (p.y > 0.12 && Math.sin(p.x * 14) * Math.sin(p.z * 14) > 0) c.lerp(CREAMY, 0.18); } }); F.lathe([[0, -0.35], [0.7, -0.25], [1.0, -0.1]], 'moss', { seg: 12 });
  S.add(F, { y: h + 0.1, z: 0.35, rx: 1.2 });
});
/** about 1.3 tall; variant 0-5 */
export const grassTuft = (o: { variant?: number; h?: number; color?: string } = {}) => prop('grassTuft', o, (S) => {
  const v = (o.variant ?? 0) * 17, h = o.h ?? 1.3; for (let i = 0; i < 9; i++) S.leaf(h * (0.55 + wob(v + i) * 0.6), h * 0.17, 0.35 + wob(v + i + 30) * 0.9, i % 3 === 0 ? 'sprout' : i % 3 === 1 ? o.color ?? 'leaf' : tone('leaf', -0.12), { x: (wob(v + i + 50) - 0.5) * h * 0.5, z: (wob(v + i + 70) - 0.5) * h * 0.5, ry: i * 2.4 + v, seg: 3, blunt: 0.4 });
}, 0.3);
/** 2.4 tall. Harmless set dressing, so the cap is honey rather than red. */
export const mushroom = (o: { color?: string; twin?: boolean } = {}) => prop('mushroom', o, (S) => {
  const one = (x: number, z: number, k: number) => { const T = new Sculpt(); T.lathe([[0.42, 0], [0.32, 0.4], [0.27, 1.1], [0.36, 1.6]], 'cream', { seg: 12 }); T.lathe([[0.36, 1.5], [1.1, 1.42], [1.2, 1.5], [1.12, 1.78], [0.8, 2.16], [0.4, 2.36], [0, 2.42]], o.color ?? 'honey', { seg: 20, rough: 0.45, crisp: true, tint: (p, c) => { if (p.y < 1.47) c.copy(CREAMY).multiplyScalar(0.8); } }); for (const [a, r, y, s] of [[0.3, 0.78, 2.14, 0.2], [2.2, 0.9, 2.02, 0.16], [4, 0.72, 2.18, 0.22], [5.2, 1.02, 1.85, 0.13], [1.2, 0.3, 2.37, 0.17], [3.1, 1.05, 1.82, 0.14]]) T.ball(s, 'cream', { x: Math.sin(a) * r, y, z: Math.cos(a) * r, sy: 0.45, seg: 8 }); S.add(T, { x, z, s: k, rz: x * 0.1 }); };
  one(0, 0, 1); if (o.twin) one(1.15, 0.5, 0.55);
});
/** 1 tall cluster of 3 rounded stones; variant 0-5 */
export const pebbles = (o: { variant?: number; n?: number; color?: string } = {}) => prop('pebbles', o, (S) => {
  const v = (o.variant ?? 0) * 13; for (let i = 0; i < (o.n ?? 3); i++) { const r = 0.95 - i * 0.22 + wob(v + i) * 0.15, a = wob(v + i + 5) * TAU, d = i ? 0.95 : 0; S.ball(Math.max(0.25, r), tone(o.color ?? 'slate', 0.35 + wob(v + i + 9) * 0.3), { x: Math.sin(a) * d, z: Math.cos(a) * d, y: r * 0.42, sy: 0.6 + wob(v + i + 3) * 0.15, sx: 1.15, ry: a, seg: 11, rough: 0.8 }); }
});
/** Picket fence, w long (default 8) along x, 5 tall */
export const fencePanel = (o: { w?: number; h?: number; color?: string } = {}) => prop('fencePanel', o, (S) => {
  const w = o.w ?? 8, h = o.h ?? 5, n = Math.max(2, Math.round(w / 1.1)), c = o.color ?? '#f3e3c3'; for (const y of [h * 0.3, h * 0.72]) S.box(w, 0.36, 0.16, tone(c, -0.18), { y, z: -0.16, grain: 'x' });
  for (let i = 0; i < n; i++) { const p = 0.78, x = ((i + 0.5) / n - 0.5) * w, H = h * (0.96 + wob(i) * 0.05); S.plate([[-p / 2, 0], [p / 2, 0], [p / 2, H - 0.5], [0, H], [-p / 2, H - 0.5]], 0.2, tone(c, wob(i + 4) * 0.1 - 0.1), { x, rz: (wob(i + 8) - 0.5) * 0.03, grain: 'y' }); for (const y of [h * 0.3, h * 0.72]) S.ball(0.07, 'slate', { x, y, z: 0.11, seg: 6 }); }
});
/** 2.6 tall slatted crate, 3.6 wide. fill: heaped with veg. */
export const crate = (o: { fill?: 'none' | 'tomato' | 'apple' | 'potato'; label?: string } = {}) => prop('crate', o, (S) => {
  const w = 3.6, d = 2.6, h = 2.4; S.box(w - 0.2, 0.15, d - 0.2, 'bark', { y: 0.12, grain: 'x' }); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) S.box(0.28, h + 0.15, 0.28, 'bark', { x: x * (w / 2 - 0.2), y: h / 2 + 0.05, z: z * (d / 2 - 0.2), grain: 'y' });
  for (let i = 0; i < 3; i++) { const y = 0.45 + i * 0.78, c = tone('oak', (wob(i) - 0.4) * 0.25); for (const s of [-1, 1]) { S.box(w, 0.62, 0.14, c, { y, z: s * (d / 2), grain: 'x', round: 0.04 }); S.box(0.14, 0.62, d, c, { y, x: s * (w / 2), grain: 'z', round: 0.04 }); } }
  S.text(o.label ?? 'ROOTS', 0.42, 'soil', { y: 1.23, z: d / 2 + 0.08, depth: 0.03 }); const f = o.fill ?? 'tomato', c = { tomato: 'tomato', apple: 'sprout', potato: 'oak', none: '' }[f];
  if (c) for (let i = 0; i < 11; i++) S.ball(0.52, tone(c, (wob(i) - 0.5) * 0.2), { x: ((i % 4) - 1.5) * 0.78 + (i > 7 ? 0.35 : 0), y: i > 7 ? 2.75 : 2.3, z: (Math.floor(i / 4) % 2 ? 0.55 : -0.5) * (i > 7 ? 0.1 : 1), rough: f === 'potato' ? 0.9 : 0.3, sy: 0.9, seg: 11 });
});
/** 3 tall incl. handle, wicker weave */
export const basket = (o: { fill?: boolean; color?: string } = {}) => prop('basket', o, (S) => {
  const c = o.color ?? 'oak'; for (let i = 0; i < 6; i++) S.lathe([[1.28 + i * 0.09, i * 0.27], [1.37 + i * 0.09, i * 0.27 + 0.13], [1.33 + i * 0.09, i * 0.27 + 0.27]], c, { seg: 32, crisp: true, mod: (a) => 1 + 0.035 * Math.sign(Math.sin(a * 16 + i * Math.PI)), tint: (p, k) => { if (Math.sin(Math.atan2(p.x, p.z) * 16 + i * Math.PI) < 0) k.multiplyScalar(0.62); } });
  S.cyl(1.7, 1.3, 1.4, 'bark', { y: 0.72, seg: 16 }); S.ring(1.82, 0.13, tone(c, 0.2), { y: 1.64 }); S.tube([[-1.8, 1.6, 0], [-1.5, 2.9, 0], [0, 3.6, 0], [1.5, 2.9, 0], [1.8, 1.6, 0]], 0.12, 'bark', { seg: 14 });
  if (o.fill !== false) { for (const [x, z, r, k] of [[-0.8, 0.3, 0.6, 0], [0.5, 0.6, 0.62, 1], [0.7, -0.6, 0.58, 2], [-0.4, -0.7, 0.6, 1], [0, 0, 0.66, 0]] as [number, number, number, number][]) S.ball(r, ['tomato', 'butter', 'leaf'][k], { x, y: 1.75, z, rough: 0.35, seg: 12 }); }
});
/** 5 tall wooden arrow sign. dir: 'left' | 'right' | 'up'; text is optional and short. */
export const signpost = (o: { dir?: 'left' | 'right' | 'up'; text?: string; color?: string } = {}) => prop('signpost', o, (S) => {
  const c = o.color ?? 'honey', T = new Sculpt(), pts: [number, number][] = [[-1.7, -0.62], [1.3, -0.62], [2.1, 0], [1.3, 0.62], [-1.7, 0.62]]; S.cyl(0.19, 0.24, 4.9, 'bark', { y: 2.45, seg: 9, grain: 'y' }); S.ball(0.27, 'leaf', { y: 4.95, sy: 0.7 });
  T.plate(pts, 0.24, tone(c, -0.3), { grain: 'x' }); T.plate(pts.map(([x, y]) => [x * 0.94, y * 0.84]), 0.3, c, { grain: 'x' }); const left = o.dir === 'left';
  if (o.dir === 'up') S.add(T, { y: 3.7, z: 0.25, rz: Math.PI / 2 }); else S.add(T, { y: 3.9, z: 0.25, ry: left ? Math.PI : 0 }); if (o.text && o.dir !== 'up') S.text(o.text, 0.55, 'soil', { x: left ? 0.2 : -0.2, y: 3.9, z: 0.42, depth: 0.05 });
  else if (o.dir !== 'up') for (let i = 0; i < 3; i++) for (const s of [-1, 1]) S.box(0.5, 0.13, 0.05, 'soil', { x: (left ? -1 : 1) * (-0.9 + i * 0.7), y: 3.9 + s * 0.16, z: 0.42, rz: (left ? 1 : -1) * s * 0.75 });
  S.lathe([[0.7, 0], [0.45, 0.2], [0.2, 0.28]], 'soil', { seg: 10 });
});
/** Sagging line of bulbs between two points relative to the origin, default 12 along x at height 5. No poles. */
export const stringLights = (o: { from?: P3; to?: P3; n?: number; sag?: number; colors?: string[] } = {}) => prop('stringLights', o, (S) => {
  const a = o.from ?? [-6, 5, 0], b = o.to ?? [6, 5, 0], n = o.n ?? 9, sag = o.sag ?? 1.2, cs = o.colors ?? ['honey', 'butter', 'carrot', 'sprout'], at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  S.tube(Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.045, 'soil', { rad: 4, seg: 16 }); for (let i = 0; i < n; i++) { const [x, y, z] = at((i + 0.5) / n); S.cyl(0.1, 0.12, 0.2, 'soil', { x, y: y - 0.12, z, seg: 7 }); S.ball(0.24, cs[i % cs.length], { x, y: y - 0.4, z, sy: 1.2, glow: 0.85, seg: 9 }); }
}, 0);
/** Row of cloth flags between two points, default 12 along x at height 5 */
export const bunting = (o: { from?: P3; to?: P3; n?: number; sag?: number; colors?: string[] } = {}) => prop('bunting', o, (S) => {
  const a = o.from ?? [-6, 5, 0], b = o.to ?? [6, 5, 0], n = o.n ?? 11, sag = o.sag ?? 0.9, cs = o.colors ?? ['gingham', 'cream', 'leaf', 'honey', 'pond'], at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t], ry = -Math.atan2(b[2] - a[2], b[0] - a[0]);
  S.tube(Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.05, 'cream', { rad: 4, seg: 16 }); for (let i = 0; i < n; i++) { const [x, y, z] = at((i + 0.5) / n); S.plate([[-0.42, 0], [0, -1.0], [0.42, 0]], 0.05, cs[i % cs.length], { x, y, z, ry, rx: (wob(i) - 0.5) * 0.5, rough: 0.95 }); }
}, 0);
/** 0.9 tall, 1.8 long, faces +z */
export const ladybird = (o: { color?: string } = {}) => prop('ladybird', o, (S) => {
  S.ball(0.8, o.color ?? 'tomato', { y: 0.32, sy: 0.72, sz: 1.12, seg: 20, rough: 0.25, tint: (p, c) => { if (p.y < -0.25) c.copy(INKY); } }); S.box(0.05, 0.05, 1.5, 'ink', { y: 0.87, z: -0.08, sy: 0.6 }); S.ball(0.42, 'ink', { y: 0.32, z: 0.86, sy: 0.85 });
  for (const s of [-1, 1]) { for (const [x, y, z, r] of [[0.36, 0.78, 0.35, 0.16], [0.52, 0.64, -0.2, 0.18], [0.26, 0.76, -0.55, 0.15]]) S.ball(r, 'ink', { x: s * x, y, z, sy: 0.4, rz: -s * 0.6, seg: 9 }); S.ball(0.12, 'white', { x: s * 0.2, y: 0.5, z: 1.14, seg: 9 }); S.ball(0.06, 'ink', { x: s * 0.2, y: 0.5, z: 1.25, seg: 7 }); S.tube([[s * 0.1, 0.62, 1.05], [s * 0.2, 0.85, 1.2], [s * 0.34, 0.92, 1.36]], 0.03, 'ink', { rad: 4 }); for (let i = 0; i < 3; i++) S.box(0.5, 0.09, 0.1, 'ink', { x: s * 0.85, y: 0.12, z: -0.4 + i * 0.4, rz: -s * 0.35 }); }
});
/** 1.6 tall hovering bee, faces +z. Origin under the belly at ground level: lift it with y. */
export const bee = () => prop('bee', {}, (S) => {
  S.ball(0.6, 'honey', { y: 0.7, rx: Math.PI / 2, sy: 1.35, seg: 20, rough: 0.7, crisp: true, tint: (p, c) => { const row = Math.floor((Math.acos(Math.min(1, Math.max(-1, p.y / 0.592))) / Math.PI) * 12); if (row > 3 && row % 2 === 0) c.copy(INKY); } }); S.ball(0.4, 'soil', { y: 0.78, z: 0.82 }); S.plate([[-0.1, 0], [0.1, 0], [0, 0.32]], 0.1, 'ink', { y: 0.7, z: -0.78, rx: -Math.PI / 2 });
  for (const s of [-1, 1]) { S.ball(0.13, 'white', { x: s * 0.18, y: 0.92, z: 1.1, seg: 9 }); S.ball(0.065, 'ink', { x: s * 0.18, y: 0.92, z: 1.21, seg: 7 }); S.tube([[s * 0.1, 1.1, 0.95], [s * 0.18, 1.4, 1.05], [s * 0.32, 1.5, 1.2]], 0.03, 'ink', { rad: 4 }); S.ball(0.6, '#eaf6f4', { x: s * 0.62, y: 1.35, z: -0.05, sy: 0.09, sz: 0.55, rz: s * 0.45, ry: s * 0.35, rough: 0.2 }); S.ball(0.4, '#dcefee', { x: s * 0.5, y: 1.25, z: -0.5, sy: 0.09, sz: 0.55, rz: s * 0.4, ry: s * 0.8, rough: 0.2 }); }
}, 0.15);
/** 1.9 tall, 3 long, faces +z */
export const snail = (o: { color?: string } = {}) => prop('snail', o, (S) => {
  const c = o.color ?? 'terracotta'; S.lathe([[0.62, 0], [0.6, 0.18], [0.3, 0.34], [0, 0.36]], '#e6c9a0', { seg: 16, sz: 2.4 }); S.tube([[0, 0.2, 0.7], [0, 0.35, 1.2], [0, 0.95, 1.5], [0, 1.2, 1.55]], 0.26, '#e6c9a0', { rad: 9, seg: 9 }); S.ball(0.31, '#e6c9a0', { y: 1.25, z: 1.6 });
  S.ball(0.86, c, { y: 1.02, z: -0.15, sx: 0.62, seg: 18, rough: 0.35 }); for (const s of [-1, 1]) { const sp: P3[] = []; for (let i = 0; i <= 16; i++) { const a = i * 0.72, r = 0.74 * (1 - i / 18); sp.push([s * (0.3 + (1 - r / 0.74) * 0.26), 1.02 + Math.cos(a) * r, -0.15 + Math.sin(a) * r]); } S.tube(sp, 0.075, 'cream', { rad: 5, seg: 34, rough: 0.4 }); S.tube([[s * 0.12, 1.4, 1.65], [s * 0.2, 1.75, 1.75], [s * 0.24, 1.9, 1.8]], 0.05, '#e6c9a0', { rad: 5 }); S.ball(0.11, 'white', { x: s * 0.24, y: 1.94, z: 1.82, seg: 9 }); S.ball(0.055, 'ink', { x: s * 0.24, y: 1.95, z: 1.92, seg: 7 }); }
});
/** Garden hose: coiled reel lying flat, 0.9 tall, 3.4 wide, brass nozzle */
export const hoseCoil = (o: { color?: string } = {}) => prop('hoseCoil', o, (S) => { const c = o.color ?? 'leaf'; for (let i = 0; i < 6; i++) S.ring(1.45 - (i % 2) * 0.28, 0.15, i % 3 === 2 ? 'moss' : c, { y: 0.16 + Math.floor(i / 2) * 0.27, seg: 22, rad: 7, rough: 0.4 }); S.tube([[1.4, 0.7, 0.4], [1.9, 0.4, 1.1], [2.3, 0.18, 1.9], [2.2, 0.2, 2.5]], 0.15, c, { rough: 0.4, rad: 7 }); S.cyl(0.12, 0.2, 0.7, 'mustard', { x: 2.12, y: 0.24, z: 2.85, rx: Math.PI / 2, rough: 0.25 }); });
/** Three-leaf clover, 1.6 tall */
export const clover = () => prop('clover', {}, (S) => { S.tube([[0, 0, 0], [0.05, 0.8, 0], [0, 1.4, 0]], 0.06, 'moss', { rad: 5 }); ring(3, (a) => { for (const s of [-1, 1]) S.ball(0.34, s > 0 ? 'leaf' : 'moss', { x: Math.sin(a + s * 0.34) * 0.46, y: 1.45, z: Math.cos(a + s * 0.34) * 0.46, sy: 0.16, seg: 10 }); }); });
/** Big tomato-plant leaf cluster for hiding edges, 3 tall */
export const leafyBush = (o: { variant?: number; color?: string } = {}) => prop('leafyBush', o, (S) => { const v = (o.variant ?? 0) * 23; for (let i = 0; i < 16; i++) S.leaf(1.7 + wob(v + i) * 1.4, 1.05, 0.7 + wob(v + i + 3) * 0.7, ['leaf', tone('leaf', -0.12), o.color ?? 'leaf', 'sprout'][i % 4], { ry: i * 2.4, rx: 0.1 + (i % 4) * 0.2, y: 0.05, x: (wob(v + i + 6) - 0.5) * 0.9, z: (wob(v + i + 8) - 0.5) * 0.9, seg: 4 }); }, 0.25);

// ---------------------------------------------------------------- shared pieces, also used by the obstacle skins
export function daisyInto(S: Sculpt, x: number, y: number, z: number, h: number, k: number, color = 'cream') {
  S.tube([[x, y, z], [x + 0.08 * k, y + h * 0.5, z - 0.05 * k], [x, y + h, z + 0.1 * k]], 0.07 * k, 'moss', { rad: 5, seg: 5 }); for (const s of [-1, 1]) S.leaf(0.8 * k, 0.34 * k, 0.8, 'leaf', { x, y: y + h * 0.2, z, ry: s * 1.5, rx: 0.7, seg: 3 });
  const F = new Sculpt(); petals(F, 11, 0.78, 0.36, 0.3, color, { from: 0.2, tilt: 1.35 }); F.ball(0.32, 'honey', { y: 0.05, sy: 0.55, seg: 11 }); S.add(F, { x, y: y + h, z: z + 0.1 * k, s: k, rx: 0.55 });
}
/** Balloon of wires from y0, `len` long along +y, max radius R */
export function whiskInto(S: Sculpt, y0: number, len: number, R: number, loops: number, wire: number, color = STEEL) {
  for (let i = 0; i < loops; i++) { const a = (i / loops) * Math.PI, p: P3[] = []; for (let j = 0; j <= 10; j++) { const t = j / 10, u = t * 2 - 1, r = R * Math.sin(Math.PI * Math.min(1, Math.abs(u) ** 0.55 * 0.5 + 0.0)) * Math.sign(u) * (Math.abs(u) > 0.5 ? 1 - (Math.abs(u) - 0.5) * 1.65 : 1), y = y0 + len * (1 - Math.abs(u) ** 2.1); p.push([Math.sin(a) * r, y, Math.cos(a) * r]); } S.tube(p, wire, color, { rad: 5, seg: 22, rough: 0.25 }); }
}
/** Radish sitting in the ground: max radius r, shoulder height h, tuft on top */
export function radishInto(S: Sculpt, r: number, h: number, color: string) {
  S.lathe([[r * 0.8, 0], [r * 0.95, h * 0.2], [r, h * 0.48], [r * 0.93, h * 0.74], [r * 0.7, h * 0.94], [r * 0.32, h * 1.02], [0, h]], color, { seg: 22, rough: 0.3, tint: (p, c) => { const k = 1 - p.y / (h * 0.34); if (k > 0) c.lerp(CREAMY, Math.min(1, k * 1.3)); } });
  for (let i = 0; i < 6; i++) S.leaf(h * 0.62 + wob(i) * 0.2, r * 0.44, 0.7 + wob(i + 4) * 0.4, i % 2 ? 'leaf' : 'moss', { y: h * 0.97, ry: (i / 6) * TAU, rx: 0.2, seg: 4, blunt: 0.5 });
}
/** Watering can, body radius 1.25k, spout toward +x. stripe = accent band colour */
export function canInto(S: Sculpt, k: number, color: string, stripe: string, y = 0) {
  const T = new Sculpt(); T.lathe([[1.22, 0], [1.28, 0.08], [1.28, 0.14], [1.2, 0.18], [1.12, 2.2], [1.18, 2.26], [1.12, 2.34], [0.9, 2.34]], color, { seg: 22, rough: 0.35 }); T.cyl(1.1, 1.1, 0.06, tone(color, -0.35), { y: 2.2, seg: 20 }); T.dashes(1.165, 0.42, 12, stripe, color, { y: 1.3, rBot: 1.19 });
  T.tube([[1.05, 0.5, 0], [1.8, 0.95, 0], [2.3, 1.75, 0], [2.65, 2.35, 0]], 0.17, color, { rad: 8, seg: 10, rough: 0.35 }); T.cyl(0.55, 0.2, 0.42, color, { x: 2.78, y: 2.55, rz: -0.85, rough: 0.35 }); T.cyl(0.52, 0.52, 0.05, 'honey', { x: 2.93, y: 2.69, rz: -0.85, rough: 0.3 });
  T.tube([[-1.1, 0.5, 0], [-1.95, 1.1, 0], [-1.9, 2.2, 0], [-1.1, 2.15, 0]], 0.12, color, { rad: 7, seg: 14, rough: 0.35 }); T.tube([[-0.9, 2.3, 0], [-0.6, 3.2, 0], [0.45, 3.35, 0], [0.95, 2.3, 0]], 0.11, color, { rad: 7, seg: 14, rough: 0.35 }); S.add(T, { s: k, y });
}
