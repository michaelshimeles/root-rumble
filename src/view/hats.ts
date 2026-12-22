import { Euler, Vector3 } from 'three';
import { B } from './bones';
import type { Look } from './looks';
import { blade, C, mix, shade, V, type Sculpt } from './sculpt';
import type { Body } from './veggies';

const TAU = Math.PI * 2;
type Ring = [number, number];

/** Sculpts a hat fitted to this body's head. The leaves always grow out through the top; returns where from. */
export function buildHat(s: Sculpt, kind: Look['hat'], body: Body, crown: Vector3, pos: Vector3[]): { crown: Vector3; leaf: number; loose: boolean } {
  const a = new Vector3(), b = new Vector3(), top = body.top;
  /** middle of the head at a height, following any lean */
  const mid = (y: number) => { const t = body.tAt(y); body.at(0, t, a); body.at(Math.PI, t, b); return a.add(b).multiplyScalar(0.5).clone(); };
  /** put the hat's rim where the head is R wide; k scales a hat drawn for a 0.36 m head */
  const seat = (want: number, sink = 0) => { const R = Math.min(want, body.rMax * 0.86), y = body.yAt(R) - sink; return { R, k: R / want, y, c: mid(Math.min(y, top - 0.02)) }; };
  const put = (c: Vector3, y: number, tiltX = 0, tiltZ = 0) => { s.m.makeRotationFromEuler(new Euler(tiltX, 0, tiltZ)).setPosition(c.x, y, c.z); pos[B.hat] = V(c.x, y, c.z); };
  s.rigid(B.hat); pos[B.hat] = crown.clone();
  /** a long neck (onion) pokes out through the hat instead of stretching it */
  const done = (y: number, leaf: number) => { const c = V(0, y, 0).applyMatrix4(s.m); s.m.identity(); return c.y < crown.y - 0.02 ? { crown, leaf, loose: false } : { crown: c, leaf, loose: true }; };
  const height = (min: number, need: number, max: number) => Math.max(min, need > max ? max : need);

  if (kind === 'acorn') {
    const { R, k, y, c } = seat(0.4, 0.03); put(c, y, 0.06, -0.07); const H = height(0.31 * k, top - y + 0.05, 0.4), nut = C('#6d3f1e'), pale = C('#c48d4d'), W = R * 1.15;
    // overlapping scales: every tier has a scalloped lip and a dark crease above it
    const pts: Ring[] = [[R * 0.9, 0.0], [R * 1.02, -0.045]], T = 5; for (let i = 0; i < T; i++) { const e = (q: number): Ring => [W * Math.cos(q * 1.4), H * Math.sin(q * 1.4) / Math.sin(1.4)], lo = e(i / T), hi = e((i + 0.72) / T); pts.push([lo[0] * 1.05 + 0.012, lo[1]], [hi[0] * 0.99, hi[1]]); } pts.push([0, H]);
    s.lathe(pts, 28, (i) => (i < 2 ? shade(nut, 0.75) : i % 2 ? nut : pale), 0.8, (p, i, q) => { if (i > 1 && i < pts.length - 1) { const w = Math.cos(q * 14 + (i >> 1) * Math.PI); p.y -= i % 2 ? 0 : 0.02 * w; const g = 1 + (i % 2 ? 0 : 0.03 * w); p.x *= g; p.z *= g; } }); s.end();
    s.lathe([[0.1, H - 0.04], [0.085, H + 0.05], [0.06, H + 0.06], [0, H + 0.045]], 9, () => shade(nut, 0.85), 0.9); s.end(); return done(H + 0.03, 0.82);
  }
  if (kind === 'flowerpot') {
    const { k, y, c } = seat(0.235, 0.035); const K = 0.75 + 0.25 * k; put(c, y, 0.05, 0.08); const clay = C('#cf6539'), lit = C('#e58a58'), soil = C('#4a2b1a'), neck = Math.max(0, top - y - 0.1);
    const h = 0.27 * K + neck * 0.35, pts: Ring[] = [[0, 0], [0.185, 0], [0.2, 0.012], [0.255, h - 0.01], [0.258, h], [0.305, h], [0.318, h + 0.012], [0.33, h + 0.1], [0.32, h + 0.115], [0.285, h + 0.112], [0.272, h + 0.07]].map(([r, q]) => [r * K, q]);
    s.lathe(pts, 24, (i, q) => (i > 4 && i < 9 ? lit : mix(clay, shade(clay, 0.82), 0.5 + 0.5 * Math.sin(q * 3 + i))), 0.95); s.end();
    s.lathe([[0.28 * K, h + 0.075], [0.18 * K, h + 0.092], [0.08 * K, h + 0.12], [0, h + 0.125]], 14, (i, q) => mix(soil, C('#7a4d30'), 0.5 + 0.5 * Math.sin(q * 5 + i * 2)), 1, (p, i, q) => { p.y += 0.014 * Math.sin(q * 5 + i * 9); }); s.end(V(0, 1, 0)); return done(h + 0.11, 0.86);
  }
  if (kind === 'teacup') {
    const { k, y, c } = seat(0.2, 0.035); const K = 0.8 + 0.2 * k; put(c, y, 0.04, -0.09); const china = C('#fff8ea'), blue = C('#3f7fa6'), gold = C('#e2a93a');
    s.lathe([[0, -0.02], [0.17, -0.02], [0.3, 0.012], [0.365, 0.045], [0.37, 0.056], [0.3, 0.032], [0.18, 0.006], [0, 0.004]].map(([r, q]) => [r * K, q * K] as Ring), 20, (i) => (i === 3 || i === 4 ? gold : i === 5 ? blue : china), 0.25); s.end();
    s.lathe([[0.1, 0], [0.115, 0.03], [0.17, 0.05], [0.235, 0.11], [0.262, 0.17], [0.27, 0.215], [0.288, 0.285], [0.292, 0.3], [0.276, 0.302], [0.262, 0.262]].map(([r, q]) => [r * K, q * K] as Ring), 20, (i, q) => (i === 7 || i === 8 ? gold : i === 4 || i === 5 ? mix(blue, china, 0.5 + 0.5 * Math.cos(q * 10)) : china), 0.22); s.end();
    const hd: Vector3[] = []; for (let i = 0; i <= 7; i++) { const q = -1.25 + (i / 7) * 2.6; hd.push(V((0.235 + Math.cos(q) * 0.125) * K, (0.17 + Math.sin(q) * 0.095) * K, 0)); } s.tube(hd, 5, () => 0.024 * K, () => china, 0.25); s.end();
    s.lathe([[0.268 * K, 0.262 * K], [0.15 * K, 0.266 * K], [0, 0.268 * K]], 16, (i) => (i ? C('#a4561f') : C('#d28a3f')), 0.1); s.end(V(0, 1, 0)); return done(0.25 * K, 0.84);
  }
  if (kind === 'strawhat') {
    const { R, k, y, c } = seat(0.36, 0.005); put(c, y, 0.14, 0.05); const H = height(0.23 * k, top - y + 0.03, 0.34), W = Math.min(0.62, R * 1.8), straw = C('#f0c765'), dark = C('#cf9a3c'), red = C('#d8432f');
    const pts: Ring[] = [[R * 0.92, -0.012], [R * 1.35, -0.03], [W, -0.035], [W * 1.02, -0.018], [W * 0.86, 0.012], [R * 1.3, 0.03], [R * 1.1, 0.042], [R * 1.09, 0.052], [R * 1.06, 0.115], [R * 1.02, 0.125], [R * 0.97, Math.max(0.15, H * 0.74)], [R * 0.82, H * 0.95], [R * 0.5, H], [0, H * 0.98]];
    s.lathe(pts, 25, (i, q) => (i === 7 || i === 8 ? red : i === 6 || i === 9 ? shade(red, 0.72) : mix(straw, dark, (i % 2 ? 0.55 : 0) + 0.35 * (0.5 + 0.5 * Math.sin(q * 5 + i * 2)))), 0.95, (p, i, q) => { if (i > 0 && i < 6) p.y += (0.028 * Math.sin(q * 2 + 0.6) + 0.014 * Math.sin(q * 5)) * (Math.hypot(p.x, p.z) / W); }); s.end(); return done(H - 0.01, 0.84);
  }
  if (kind === 'mushroom') {
    const { R, k, y, c } = seat(0.34, 0.03); put(c, y, 0.09, 0.09); const H = height(0.35 * k, top - y + 0.08, 0.44), W = Math.min(0.6, R * 1.6), red = C('#d6362c'), hi = C('#ef5a3e'), cream = C('#fff0d6');
    const pts: Ring[] = [[R * 0.9, 0.02], [W * 0.86, 0.005], [W * 0.98, -0.035], [W * 1.03, 0.0]]; for (let i = 1; i <= 7; i++) { const e = (i / 7) * (Math.PI / 2); pts.push([W * 1.03 * Math.cos(e) ** 0.86, H * Math.sin(e)]); } pts[pts.length - 1][0] = 0;
    s.lathe(pts, 24, (i, q) => (i < 2 ? mix(cream, C('#d9b78c'), 0.5 + 0.5 * Math.cos(q * 12)) : i === 2 ? cream : mix(red, hi, i / 10)), 0.35); s.end();
    for (const [q, e, r] of [[0.35, 0.5, 0.085], [1.45, 0.72, 0.07], [2.35, 0.42, 0.09], [3.3, 0.78, 0.085], [4.1, 0.4, 0.075], [5.0, 0.68, 0.09], [5.85, 0.95, 0.055], [3.0, 0.22, 0.05]]) {
      const x = W * 1.03 * Math.cos(e) ** 0.86, yy = H * Math.sin(e), p = V(x * Math.sin(q), yy, -x * Math.cos(q)), n = V(Math.sin(q) * Math.cos(e), Math.sin(e) * 1.25, -Math.cos(q) * Math.cos(e)).normalize(), t = V(Math.cos(q), 0, Math.sin(q)), u = new Vector3().crossVectors(n, t);
      s.grid(8, 2, (g, v, o) => { const A = g * TAU, rr = r * k * v; o.p.copy(p).addScaledVector(t, Math.cos(A) * rr).addScaledVector(u, Math.sin(A) * rr).addScaledVector(n, 0.024 - 0.05 * v * v); o.c = cream; o.g = 0.7; }); s.end(n);
    }
    return done(H - 0.02, 0.8);
  }
  if (kind === 'bandana') {
    const y0 = Math.min(body.spec.eyeY + 0.2 * body.spec.eyeS, top - 0.12), y1 = Math.min(y0 + 0.17, top - 0.02), red = C('#d23b2c'), dk = C('#9e2219'), dot = C('#fff0d2'), n = new Vector3();
    const skin = (th: number, v: number, o: Vector3, off: number) => { const t = body.tAt(y0 + (y1 - y0) * v + 0.02 * Math.cos(th)); body.at(th, t, o); body.normal(th, t, n); const q = Math.hypot(o.x, o.z), full = body.radius(o.y) * 0.97; if (q < full) { const k = 1 + 0.8 * (full / q - 1); o.x *= k; o.z *= k; n.set(o.x, 0.25 * q, o.z).normalize(); } return o.addScaledVector(n, off); };
    s.rigid(B.up); s.grid(30, 4, (u, v, o) => { skin((u - 0.5) * TAU, v, o.p, [-0.01, 0.018, 0.026, 0.02, -0.01][Math.round(v * 4)]); o.c = v < 0.1 || v > 0.9 ? dk : red; o.g = 0.95; }); s.end();
    for (let i = 0; i < 11; i++) { const th = -2.6 + (i / 10) * 5.2, v = i % 2 ? 0.68 : 0.33, p = skin(th, v, new Vector3(), 0.031), m = n.clone(), t = V(Math.cos(th), 0, Math.sin(th)), u = new Vector3().crossVectors(m, t); s.grid(6, 1, (g, q, o) => { o.p.copy(p).addScaledVector(t, Math.cos(g * TAU) * 0.025 * q).addScaledVector(u, Math.sin(g * TAU) * 0.025 * q); o.c = dot; }); s.end(m); }
    const kn = skin(Math.PI, 0.5, new Vector3(), 0.05); s.rigid(B.cloth); pos[B.cloth] = kn.clone(); s.blob(kn.x, kn.y, kn.z, 0.06, 0.05, 0.045, 9, 6, () => red, 0.95); s.end();
    for (const sd of [-1, 1]) { blade(s, { at: kn.clone(), az: Math.PI + sd * 0.55, a0: 1.5, a1: 2.75, len: 0.34 + sd * 0.03, w: (q) => (q > 0.99 ? 0.012 : 0.032 + q * 0.05), th: 0.012, ruffle: 0.02, waves: 1.3, segs: 6, ring: 6, col: (q, x) => (Math.abs(x) < 0.3 && q > 0.3 && Math.round(q * 6) % 2 ? dot : red), g: 0.95 }); s.end(); }
    return { crown, leaf: 1, loose: false };
  }
  if (kind === 'whisk') {
    const y = body.yAt(0.25) - 0.01, c = mid(Math.min(y, top - 0.02)), wood = C('#b9713a'), steel = C('#dfe7e8'), dkS = C('#93a3a8'); s.m.makeRotationFromEuler(new Euler(0.12, 0.35, -0.62)).scale(V(1.22, 1.22, 1.22)).setPosition(c.x + 0.225, y, c.z + 0.03); s.rigid(B.hat); pos[B.hat] = V(c.x, y, c.z);
    s.lathe([[0, -0.1], [0.036, -0.09], [0.044, 0.05], [0.034, 0.15], [0.04, 0.19]], 10, (i) => (i % 2 ? wood : mix(wood, C('#e8a868'), 0.5)), 0.6); s.end(); s.lathe([[0.043, 0.185], [0.046, 0.2], [0.044, 0.25], [0.03, 0.262], [0, 0.262]], 10, () => dkS, 0.2); s.end();
    for (let j = 0; j < 3; j++) { const q = (j / 3) * Math.PI, path: Vector3[] = []; for (let i = 0; i <= 14; i++) { const u = i / 14, e = u * Math.PI, r = 0.155 * Math.sin(e) ** 0.8 * (u < 0.5 ? 1 : -1) * (1 - 0.0 * u) * Math.abs(Math.cos(e)) ** 0.35, yy = 0.25 + 0.37 * Math.sin(e) ** 0.9; path.push(V(r * Math.cos(q), yy, r * Math.sin(q))); } s.tube(path, 4, () => 0.0125, () => steel, 0.15); s.end(); }
    s.m.identity(); return { crown, leaf: 0.92, loose: false };
  }
  return { crown, leaf: 1, loose: false };
}
