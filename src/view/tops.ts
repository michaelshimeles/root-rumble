import { Color, Vector3 } from 'three';
import { B } from './bones';
import type { Look } from './looks';
import { blade, C, mix, shade, V, type Blade, type Sculpt } from './sculpt';
import type { Leafage } from './veggies';

/** Rest data the animator needs for one leaf. rotor = heading it takes when the top spins up. */
export interface LeafInfo { az: number; splay: number; rotor: number; stiff: number; head?: boolean }
const PI = Math.PI, TAU = PI * 2;
/** petiole then a rounded blade */
const leafW = (W: number, st: number, start = 0.2, blunt = 0.8) => (s: number) => { if (s < start) return st; const x = (s - start) / (1 - start); return Math.max(s > 0.99 ? 0.004 : 0.012, W * Math.pow(Math.sin(PI * Math.pow(x, 0.72)), blunt)); };

export function buildTop(s: Sculpt, kind: Look['top'], L: Leafage, petal: string, crown: Vector3, k: number, pos: Vector3[]): LeafInfo[] {
  const out: LeafInfo[] = [], deep = C(L.deep), light = C(L.light), stem = C(L.stem), lime = mix(light, C('#e4f28a'), 0.45);
  const add = (b: Omit<Blade, 'at'> & { at?: Vector3 }, info: Partial<LeafInfo> = {}) => {
    const i = out.length, bone = B.leaf + i * 2, at = b.at ?? crown.clone().add(V(Math.sin(b.az) * 0.035, 0, -Math.cos(b.az) * 0.035)), reach = b.len;
    s.blend(bone, bone + 1, (p) => (p.distanceTo(at) / reach - 0.22) / 0.4); const line = blade(s, { ...b, at }); s.end();
    pos[bone] = at.clone(); pos[bone + 1] = line[Math.round(line.length * 0.42)].clone(); const end = line[line.length - 1].clone().sub(at);
    out.push({ az: b.az, splay: Math.atan2(Math.hypot(end.x, end.z), end.y), rotor: b.az, stiff: 1, ...info });
  };
  const paint = (tip: Color, vein: Color, st = 0.18) => (q: number, x: number) => (q < st ? mix(stem, vein, q / st) : Math.abs(x) < 0.3 ? mix(vein, tip, q * 0.5) : mix(deep, tip, Math.pow(q, 1.3)));

  if (kind === 'leafy') for (let i = 0; i < 7; i++) {
    const inner = i > 4, az = inner ? (i - 5) * PI + 0.4 : (i / 5) * TAU + PI / 5, w = leafW((inner ? 0.115 : 0.145) * k, 0.024 * k, 0.18);
    add({ az, a0: inner ? 0.1 : 0.3, a1: inner ? 0.85 : 1.95, bend: 1.25, len: (inner ? 0.56 : 0.68) * k, w: (q) => w(q) * (q > 0.25 && q < 0.95 ? 1 + 0.13 * Math.sin(q * 26) : 1), th: 0.02 * k, cup: 0.25, segs: 8, ring: 6, col: paint(light, stem) }, { stiff: inner ? 1.25 : 0.9 + (i % 3) * 0.12 });
  }
  else if (kind === 'curly') for (let i = 0; i < 7; i++) {
    const inner = i > 4, az = inner ? (i - 5) * PI + 1.2 : (i / 5) * TAU, w = leafW((inner ? 0.15 : 0.175) * k, 0.034 * k, 0.12, 0.5);
    add({ az, a0: inner ? 0.05 : 0.3, a1: inner ? 1.9 : 3.3, bend: 1.7, len: (inner ? 0.5 : 0.62) * k, w: (q) => w(q) * (1 + 0.1 * Math.sin(q * 40)), th: 0.03 * k, cup: 0.36, ruffle: 0.05 * k, waves: 3.1, segs: 9, ring: 6, col: (q, x) => (Math.abs(x) < 0.3 ? mix(stem, deep, 0.35 + q) : mix(deep, light, 0.35 + q * 0.75)) }, { stiff: 1.1 + (i % 3) * 0.1 });
  }
  else if (kind === 'sprout') {
    const h = 0.24 * k, top = crown.clone().add(V(0, h, 0.01)); s.rigid(B.crown); s.tube([crown.clone().add(V(0, -0.04, 0)), crown.clone().add(V(0.012, h * 0.5, 0)), top, top.clone().add(V(0, 0.02, 0))], 7, (q) => (q > 0.99 ? 0.002 : (0.034 - q * 0.01) * k), (q) => mix(stem, light, q), 0.7); s.end();
    for (const sd of [-1, 1]) { const w = leafW(0.165 * k, 0.03 * k, 0.06, 0.62); add({ at: top, az: sd * PI / 2, a0: 0.55, a1: 1.62, len: 0.46 * k, w, th: 0.034 * k, cup: 0.34, segs: 10, ring: 8, col: (q, x) => (Math.abs(x) < 0.2 ? mix(lime, stem, 0.4) : mix(mix(deep, light, 0.55), lime, q * 0.75)) }, { stiff: 0.85 }); }
    const w = leafW(0.05 * k, 0.016 * k, 0.05); add({ at: top, az: PI, a0: 0.1, a1: 0.7, len: 0.16 * k, w, th: 0.02 * k, segs: 5, ring: 6, col: () => lime }, { stiff: 1.6 });
  }
  else if (kind === 'mohawk') for (let i = 0; i < 7; i++) {
    const u = i / 6 - 0.5, az = u < 0 ? 0 : PI, tall = 1 - 1.5 * u * u, w = (q: number) => (q > 0.98 ? 0.004 : 0.062 * k * Math.pow(1 - q, 0.55) * (0.65 + 0.7 * Math.min(1, q * 4)));
    add({ at: crown.clone().add(V((i % 2 ? 0.02 : -0.02) * k, -0.02, u * 0.27 * k)), az, a0: Math.abs(u) * 1.05, a1: Math.abs(u) * 1.9 + 0.1, len: 0.62 * k * tall, w, th: 0.026 * k, cup: 0.4, segs: 7, ring: 6, col: (q, x) => (q > 0.72 ? mix(light, C(petal), (q - 0.72) * 3.4) : mix(mix(stem, deep, q * 5), light, Math.abs(x) < 0.3 ? 0.65 : q)) }, { rotor: (i / 7) * TAU, stiff: 1.25 });
  }
  else if (kind === 'flower') {
    const h = 0.38 * k, at = crown.clone(), top = crown.clone().add(V(0.02, h, -0.03)), b = B.leaf; pos[b] = at; pos[b + 1] = crown.clone().add(V(0.02, h * 0.55, 0));
    s.blend(b, b + 1, (p) => (p.y - crown.y) / h * 1.6 - 0.4); s.tube([at.clone().add(V(0, -0.04, 0)), crown.clone().add(V(0.022, h * 0.35, 0.01)), crown.clone().add(V(0.028, h * 0.7, 0)), top], 6, (q) => (0.03 - 0.008 * q) * k, (q) => mix(stem, light, q), 0.8); s.end();
    s.rigid(b + 1); const pc = C(petal), tilt = -0.3;
    const rot = (p: Vector3) => p.sub(top).applyAxisAngle(V(1, 0, 0), tilt).add(top), from = s.p.length;
    for (let i = 0; i < 8; i++) { const w = leafW(0.1 * k, 0.04 * k, 0.05, 0.6); blade(s, { at: top.clone().add(V(0, (i % 2) * 0.008, 0)), az: (i / 8) * TAU, a0: 1.05, a1: 1.6, len: 0.3 * k, w, th: 0.026 * k, cup: 0.25, segs: 4, ring: 5, col: (q) => mix(shade(pc, 0.72), pc, q * 1.8), g: 0.8 }); s.end(); }
    s.blob(top.x, top.y + 0.028 * k, top.z, 0.1 * k, 0.062 * k, 0.1 * k, 9, 4, (d) => mix(C('#c9731a'), C('#ffcf4a'), d.y * 0.7 + 0.4), 0.9); s.end();
    const q = new Vector3(), nn = new Vector3(); for (let i = from; i < s.p.length; i += 3) { rot(q.set(s.p[i], s.p[i + 1], s.p[i + 2])); s.p[i] = q.x; s.p[i + 1] = q.y; s.p[i + 2] = q.z; nn.set(s.n[i], s.n[i + 1], s.n[i + 2]).applyAxisAngle(V(1, 0, 0), tilt); s.n[i] = nn.x; s.n[i + 1] = nn.y; s.n[i + 2] = nn.z; }
    out.push({ az: 0, splay: 0, rotor: 0, stiff: 1, head: true });
    for (let i = 0; i < 4; i++) { const w = leafW(0.12 * k, 0.02 * k, 0.12); add({ az: (i / 4) * TAU + PI / 4, a0: 0.75, a1: 1.8, len: 0.42 * k, w, th: 0.02 * k, cup: 0.25, segs: 7, ring: 6, col: paint(light, stem) }, { stiff: 1.1 }); }
  }
  else for (let i = 0; i < 6; i++) {
    const inner = i > 4, az = inner ? 0.5 : (i / 5) * TAU + 0.3, env = leafW(0.16 * k, 0.016 * k, 0.16, 0.7);
    add({ az, a0: inner ? 0.02 : 0.32, a1: inner ? 0.55 : 1.55 + (i % 2) * 0.35, len: (inner ? 0.66 : 0.76) * k, w: (q) => { const e = env(q); return q < 0.16 || q > 0.97 ? e : e * (Math.round(q * 15) % 2 ? 1.12 : 0.34); }, th: 0.018 * k, cup: 0.12, segs: 15, ring: 4, col: (q, x) => (Math.abs(x) < 0.3 ? mix(stem, light, q) : mix(deep, light, 0.25 + q * 0.75)) }, { stiff: 0.75 + (i % 3) * 0.1 });
  }
  return out;
}
