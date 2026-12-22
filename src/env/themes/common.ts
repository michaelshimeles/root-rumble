import { AmbientLight, Color, DirectionalLight, Matrix3, Mesh, MeshBasicMaterial, PlaneGeometry, PointLight, Vector3 } from 'three';
import { blend, compose, toColor, type C, type P3, type T } from '../batch';
import type { Kit } from '../kit';

const AI = new Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const AO = new Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
const _v = new Vector3();
/** Scene colour that the tone curve turns into `c` on screen. For unlit backdrop paint. */
export function screen(k: Kit, c: C): Color {
  const x = toColor(c); _v.set(x.r, x.g, x.b).applyMatrix3(AO);
  const f = (y: number) => { y = Math.min(0.975, Math.max(0.0004, y)); const A = 0.983729 * y - 1, B = 0.432951 * y - 0.0245786, Q = 0.238081 * y + 0.000090537; return (-B - Math.sqrt(Math.max(0, B * B - 4 * A * Q))) / (2 * A); };
  _v.set(f(_v.x), f(_v.y), f(_v.z)).applyMatrix3(AI).multiplyScalar(0.6 / k.exposure); return new Color(Math.max(0, _v.x), Math.max(0, _v.y), Math.max(0, _v.z));
}
const wave = (a: number, seed: number) => Math.sin(a * 3 + seed) * 0.5 + Math.sin(a * 7 + seed * 2.3) * 0.3 + Math.sin(a * 17 + seed * 4.1) * 0.14 + Math.sin(a * 31 + seed) * 0.06;
/** Rolling hill line around the horizon. Colours are screen colours. Returns the crest height at an angle (0 = -z). */
export function ridge(k: Kit, r: number, y: number, amp: number, seed: number, low: C, high: C, base = -60) {
  const n = 160, a0 = screen(k, low), a1 = screen(k, high), at = (a: number) => y + amp * wave(a, seed);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, g = new PlaneGeometry(1, 1), P = g.attributes.position;
    [[a, at(a)], [b, at(b)], [a, base], [b, base]].forEach(([q, h], j) => P.setXYZ(j, Math.sin(q) * r, h, -Math.cos(q) * r)); k.farUnlit.add(g, a0, {}, { to: a1 });
  }
  return at;
}
/** Places along both sides of the course, evenly spread with jitter. */
export function band(k: Kit, n: number, o: { x: [number, number]; z?: [number, number]; y?: number; s?: [number, number]; face?: number; turn?: number; side?: -1 | 1; lean?: number }): T[] {
  const [z0, z1] = o.z ?? [72, -330], out: T[] = []; for (let i = 0; i < n; i++) {
    const side = o.side ?? (i % 2 ? 1 : -1), z = z0 + (z1 - z0) * ((i + k.rng.range(0.1, 0.9)) / n), x = side * k.rng.range(...o.x);
    out.push({ x, y: o.y ?? 0, z, s: k.rng.range(...(o.s ?? [0.8, 1.2])), ry: o.face !== undefined ? -side * (Math.PI / 2 - o.face) + k.rng.range(-0.25, 0.25) : k.rng.range(0, 6.28), rx: (k.rng() - 0.5) * (o.lean ?? 0.1), rz: (k.rng() - 0.5) * (o.lean ?? 0.1) });
  } return out;
}
/** Lights that exist only while the backdrop is painted. */
export function farLights(k: Kit, o: { key?: { dir: P3; color: C; power: number; size?: number; at?: P3 }; ambient: [C, number]; points?: { at: P3; color: C; power: number; range?: number }[] }) {
  k.farScene.add(new AmbientLight(toColor(o.ambient[0]), o.ambient[1]));
  if (o.key) { const d = new DirectionalLight(toColor(o.key.color), o.key.power), at = o.key.at ?? [0, 0, 0], s = o.key.size ?? 160; d.target.position.set(...at); d.position.set(...o.key.dir).normalize().multiplyScalar(s * 1.6).add(d.target.position); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); const c = d.shadow.camera; c.left = c.bottom = -s; c.right = c.top = s; c.far = s * 4; d.shadow.bias = -0.0008; d.shadow.normalBias = 0.3; d.shadow.radius = 3; k.farScene.add(d, d.target); }
  for (const p of o.points ?? []) { const l = new PointLight(toColor(p.color), p.power, p.range ?? 0, 1.2); l.position.set(...p.at); k.farScene.add(l); }
}
/** Bright panel in the backdrop (window pane, lamp). power > 1 blooms into bokeh when blurred. */
export function farGlow(k: Kit, w: number, h: number, c: C, power: number, t: T) {
  const m = k.own(new MeshBasicMaterial({ color: screen(k, c).multiplyScalar(power), side: 2 })), g = k.own(new PlaneGeometry(w, h)); const x = new Mesh(g, m); compose(t).decompose(x.position, x.quaternion, x.scale); k.farScene.add(x);
}
/** Paned window on a wall: bright sky, a hint of garden, frame, sill. Origin = bottom centre, faces +z. */
export function farWindow(k: Kit, w: number, h: number, t: T, o: { sky?: C; low?: C; frame?: C; power?: number; cols?: number; rows?: number; sill?: boolean } = {}) {
  const f = k.far.matte, frame = o.frame ?? '#fff3dc', p = o.power ?? 2.2, cols = o.cols ?? 2, rows = o.rows ?? 3, sky = screen(k, o.sky ?? '#f4fbff').multiplyScalar(p), low = screen(k, o.low ?? '#b9d98a').multiplyScalar(p * 0.8), b = w * 0.05;
  k.far.glow.in(t, () => { k.far.glow.add(new PlaneGeometry(w, h).translate(0, h / 2, 0), low, { z: 0.6 }, { to: sky }); });
  f.in(t, () => { for (const x of [-1, 1]) f.box(b * 1.6, h + b * 2, b * 2, frame, { x: x * (w / 2 + b * 0.6), y: -b }); for (const y of [-b * 1.4, h]) f.box(w + b * 2.8, b * 1.5, b * 2, frame, { y }); for (let i = 1; i < cols; i++) f.box(b * 0.7, h, b, frame, { x: (i / cols - 0.5) * w, z: b * 0.6 }); for (let i = 1; i < rows; i++) f.box(w, b * 0.7, b, frame, { y: (i / rows) * h, z: b * 0.6 }); if (o.sill !== false) f.box(w * 1.2, b * 1.1, b * 6, frame, { y: -b * 2.4, z: b * 2 }); });
}
export { blend };
