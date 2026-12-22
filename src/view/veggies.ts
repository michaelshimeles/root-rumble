import { SplineCurve, Vector2, Vector3 } from 'three';
import { makeRng, type Rng } from '../core/rng';
import type { Veggie } from './looks';
import { STRIP } from './sculpt';

/** One cultivar. a = top/shoulder, b = main skin, c = tip, d = markings, e = light flecks. */
export interface Skin { a: string; b: string; c: string; d: string; e: string; foot: string; /** skin right behind the eyes, used for lids */ lid?: string }
export interface Leafage { stem: string; deep: string; light: string }
export interface Spec {
  /** [radius, height] from the bottom pole to the top pole */
  prof: [number, number][]; nu: number; nv: number;
  /** eye line, half spacing, eye scale */
  eyeY: number; eyeX: number; eyeS: number;
  footX: number; armY: number; crown: number; leaf: Leafage;
  tail: 'thin' | 'long' | 'hairs' | 'vine' | 'nub' | 'none';
  deform?: (p: Vector3, th: number, y: number) => void;
  skins: Skin[]; paint: (b: Brush, s: Skin, r: Rng) => void;
}

const N = 120, TAU = Math.PI * 2;
/** Parametric body: th around (0 = front, -Z), t along the profile 0..1. */
export class Body {
  r: number[] = []; y: number[] = []; private iMax = 0; private iLo = 0; private iHi = 0; top: number; bottom: number; rMax: number;
  constructor(public spec: Spec) {
    for (const q of new SplineCurve(spec.prof.map((a) => new Vector2(a[0], a[1]))).getSpacedPoints(N)) { this.r.push(Math.max(0, q.x)); this.y.push(q.y); }
    this.r[0] = this.r[N] = 0; this.rMax = Math.max(...this.r); this.iMax = this.r.indexOf(this.rMax);
    this.top = Math.max(...this.y); this.bottom = Math.min(...this.y); this.iHi = this.y.indexOf(this.top); this.iLo = this.y.indexOf(this.bottom);
  }
  at(th: number, t: number, o: Vector3) {
    const f = Math.min(N - 1e-6, Math.max(0, t * N)), i = Math.floor(f), k = f - i, r = this.r[i] + (this.r[i + 1] - this.r[i]) * k, y = this.y[i] + (this.y[i + 1] - this.y[i]) * k;
    o.set(r * Math.sin(th), y, -r * Math.cos(th)); this.spec.deform?.(o, th, y); return o;
  }
  /** profile parameter of a height on the outer wall */
  tAt(y: number) { let i = this.iLo; while (i < this.iHi && this.y[i + 1] < y) i++; const d = this.y[i + 1] - this.y[i]; return (i + (d > 1e-5 ? Math.min(1, Math.max(0, (y - this.y[i]) / d)) : 0)) / N; }
  radius(y: number) { const f = this.tAt(y) * N, i = Math.min(N - 1, Math.floor(f)); return this.r[i] + (this.r[i + 1] - this.r[i]) * (f - i); }
  /** height above the widest point where the body narrows to radius R */
  yAt(R: number) { let i = this.iMax; while (i < this.iHi && this.r[i] > R) i++; return this.y[i]; }
  /** Drop face-plane coordinates onto the front of the skin. */
  on(x: number, y: number, p: Vector3, n?: Vector3) {
    let tx = x, ty = y, th = 0, t = 0;
    for (let k = 0; k < 5; k++) { t = this.tAt(ty); th = Math.asin(Math.max(-0.98, Math.min(0.98, tx / Math.max(0.05, this.radius(ty))))); this.at(th, t, p); tx += x - p.x; ty += y - p.y; }
    if (n) this.normal(th, t, n); return { th, t };
  }
  normal(th: number, t: number, n: Vector3) {
    const e = 0.02, a = this.at(th + e, t, new Vector3()).sub(this.at(th - e, t, n)), b = this.at(th, Math.min(1, t + e), new Vector3()).sub(this.at(th, Math.max(0, t - e), n));
    return n.crossVectors(b, a).normalize();
  }
}

/** Canvas painter in body coordinates; wraps around the back seam. */
export class Brush {
  constructor(public g: CanvasRenderingContext2D, public W: number, public H: number, public body: Body) {}
  X(th: number) { return (0.5 + th / TAU) * this.W; }
  Yt(t: number) { return (1 - (STRIP + t * (1 - STRIP))) * this.H; }
  Y(y: number) { return this.Yt(this.body.tAt(y)); }
  private wrap(f: () => void) { const g = this.g; for (const k of [-1, 0, 1]) { g.save(); g.translate(k * this.W, 0); f(); g.restore(); } }
  /** vertical gradient, stops as [height, colour] */
  wash(stops: [number, string][]) {
    const lo = this.Yt(0), G = this.g.createLinearGradient(0, lo, 0, 0); for (const [y, c] of stops) G.addColorStop(Math.min(1, Math.max(0, (lo - this.Y(y)) / lo)), c);
    this.g.fillStyle = G; this.g.fillRect(0, 0, this.W, this.H);
  }
  soft(th: number, y: number, rx: number, ry: number, c: string, a: number) {
    const x = this.X(th), yy = this.Y(y), g = this.g;
    this.wrap(() => { g.translate(x, yy); g.scale(rx * this.W, ry * this.H); const G = g.createRadialGradient(0, 0, 0, 0, 0, 1); G.addColorStop(0, c); G.addColorStop(0.45, c + 'b0'); G.addColorStop(1, c + '00'); g.globalAlpha = a; g.fillStyle = G; g.fillRect(-1, -1, 2, 2); });
  }
  dot(th: number, y: number, r: number, c: string, a = 1, sq = 1) { const g = this.g; this.wrap(() => { g.globalAlpha = a; g.fillStyle = c; g.beginPath(); g.ellipse(this.X(th), this.Y(y), r, r * sq, 0, 0, TAU); g.fill(); }); }
  /** tapered stroke through [theta, height] points, filled as one outline so soft strokes stay even */
  line(pts: [number, number][], w: number, c: string, a = 1, taper = true) {
    const g = this.g, P = pts.map(([t, y]) => [this.X(t), this.Y(y)]), n = P.length - 1, L: number[][] = [], M = 6 * n;
    const at = (i: number, k: number) => P[Math.min(n, Math.max(0, i))][k], cr = (s: number, k: number) => { const f = Math.min(n - 1e-6, s * n), i = Math.floor(f), u = f - i, p0 = at(i - 1, k), p1 = at(i, k), p2 = at(i + 1, k), p3 = at(i + 2, k); return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u); };
    const R: number[][] = []; for (let i = 0; i <= M; i++) { const s = i / M, x = cr(s, 0), y = cr(s, 1), dx = cr(Math.min(1, s + 0.01), 0) - cr(Math.max(0, s - 0.01), 0), dy = cr(Math.min(1, s + 0.01), 1) - cr(Math.max(0, s - 0.01), 1), l = Math.hypot(dx, dy) || 1, h = (w / 2) * (taper ? 0.08 + 0.92 * Math.sin(s * Math.PI) ** 0.7 : Math.min(1, 0.3 + Math.min(s, 1 - s) * 12)); L.push([x - (dy / l) * h, y + (dx / l) * h]); R.push([x + (dy / l) * h, y - (dx / l) * h]); }
    this.wrap(() => { g.globalAlpha = a; g.fillStyle = c; g.beginPath(); L.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); for (let i = M; i >= 0; i--) g.lineTo(R[i][0], R[i][1]); g.closePath(); g.fill(); });
  }
  /** ring segment around the body */
  arc(th: number, y: number, span: number, w: number, c: string, a = 1, sag = 0) { const p: [number, number][] = []; for (let i = 0; i <= 6; i++) { const k = i / 6 - 0.5; p.push([th + k * span, y - sag * (1 - 4 * k * k)]); } this.line(p, w, c, a); }
  mottle(r: Rng, n: number, light: string, dark: string, a: number) { const b = this.body; for (let i = 0; i < n; i++) this.soft(r.range(-Math.PI, Math.PI), r.range(b.bottom, b.top), r.range(0.03, 0.09), r.range(0.05, 0.16), r.chance(0.5) ? light : dark, a * r()); }
}
/** true where markings would clutter the face */
const onFace = (th: number, y: number, s: Spec) => Math.abs(th) < 0.85 && y > s.eyeY - 0.34 && y < s.eyeY + 0.2;

const lumps = (th: number, y: number) => 0.05 * Math.sin(th * 2 + y * 4.4 + 0.6) + 0.032 * Math.sin(th * 3 - y * 6 + 2.1) + 0.011 * Math.sin(th * 5 + y * 9);
const smooth01 = (a: number, b: number, x: number) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

export const SPECS: Record<Veggie, Spec> = {
  radish: {
    prof: [[0, 0.17], [0.09, 0.185], [0.24, 0.27], [0.42, 0.45], [0.53, 0.72], [0.53, 0.94], [0.42, 1.18], [0.24, 1.32], [0.12, 1.355], [0.06, 1.33], [0, 1.32]], nu: 36, nv: 17,
    eyeY: 0.86, eyeX: 0.205, eyeS: 1.06, footX: 0.17, armY: 0.66, crown: 1.32, tail: 'thin', leaf: { stem: '#d9e8a0', deep: '#408d2d', light: '#6db432' },
    skins: [
      { a: '#d81f50', b: '#f0406f', c: '#fff4ec', d: '#b5123f', e: '#ff9ab2', foot: '#ffe2dc' },
      { a: '#c4203c', b: '#e23a4c', c: '#fffaf0', d: '#9c1530', e: '#ff9a94', foot: '#fff0e2' },
      { a: '#8d4bb5', b: '#ab69cc', c: '#fdf1ff', d: '#713a96', e: '#d9aeea', foot: '#f3e0f7' },
      { a: '#ef7f9f', b: '#ffa3b8', c: '#fff6f0', d: '#d9648a', e: '#ffd3dc', foot: '#ffe9e4' },
      { a: '#e09a22', b: '#f7bf45', c: '#fff8e0', d: '#bd7a15', e: '#ffe39a', foot: '#fff0cc' },
      { a: '#8fb94f', b: '#d5e6a4', c: '#f47f9d', d: '#76a03c', e: '#f4fad6', foot: '#f7a3b6' },
    ],
    paint(b, s, r) {
      b.wash([[0.17, s.c], [0.34, s.c], [0.52, s.b], [0.9, s.b], [1.33, s.a]]); b.mottle(r, 40, s.e, s.d, 0.16);
      for (let i = 0; i < 70; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.4, 0.5), h = r.range(0.05, 0.2); b.line([[t, y - 0.12], [t + 0.02, y], [t, y + h]], r.range(5, 13), r.chance(0.55) ? s.c : s.b, 0.5); }
      for (let i = 0; i < 34; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.62, 1.24); if (!onFace(t, y, this)) b.arc(t, y, r.range(0.05, 0.14), r.range(1.6, 3), s.e, 0.6); }
      for (let i = 0; i < 12; i++) { const t = r.range(-3.14, 3.14); b.line([[t, 1.33], [t + 0.05, 1.22], [t + 0.03, 1.05]], 5, s.d, 0.28); }
    },
  },
  carrot: {
    prof: [[0, 0.1], [0.07, 0.105], [0.135, 0.17], [0.2, 0.36], [0.285, 0.64], [0.385, 0.93], [0.475, 1.16], [0.485, 1.29], [0.4, 1.41], [0.24, 1.455], [0.12, 1.43], [0, 1.4]], nu: 30, nv: 19,
    eyeY: 0.985, eyeX: 0.185, eyeS: 0.98, footX: 0.14, armY: 0.76, crown: 1.41, tail: 'nub', leaf: { stem: '#a9cf5e', deep: '#368537', light: '#63ac32' },
    skins: [
      { a: '#f06a14', b: '#ff8526', c: '#ffa13f', d: '#cf4f0c', e: '#ffb768', foot: '#f07a1e' },
      { a: '#f59520', b: '#ffad38', c: '#ffc667', d: '#d97a10', e: '#ffd68c', foot: '#f59d2e' },
      { a: '#57295f', b: '#7a3d7c', c: '#f28a35', d: '#40194a', e: '#b073ad', foot: '#ee8532' },
      { a: '#eadcae', b: '#fbf0d2', c: '#fff9e8', d: '#cdb87c', e: '#ffffff', foot: '#f3e4ba' },
      { a: '#bd2f22', b: '#dd4a34', c: '#f4794f', d: '#972015', e: '#f59478', foot: '#cf4530' },
      { a: '#efb21d', b: '#ffd047', c: '#ffe17f', d: '#cf930e', e: '#ffeeb0', foot: '#f2bd33' },
    ],
    deform(p, _th, y) { p.x += 0.03 * Math.sin(y * 4.2); p.x *= 1; p.z *= 0.98; },
    paint(b, s, r) {
      b.wash([[0.1, s.c], [0.45, s.b], [1.0, s.b], [1.45, s.a]]); b.mottle(r, 40, s.e, s.d, 0.14);
      for (let i = 0; i < 30; i++) { const y = 0.2 + (i / 30) * 1.18 + r.range(-0.02, 0.02), t = r.range(-3.14, 3.14), sp = r.range(0.7, 1.7); if (onFace(t, y, this) || onFace(t + sp / 2, y, this) || onFace(t - sp / 2, y, this)) continue; b.arc(t, y, sp, 6.5, s.d, 0.75, 0.012); b.arc(t, y - 0.018, sp * 0.9, 4, s.e, 0.7, 0.012); }
      for (const [t, y, sp] of [[1.25, 0.86, 0.6], [-1.3, 1.12, 0.6], [0.1, 0.56, 0.9], [-0.35, 0.4, 0.9], [0.2, 0.27, 1]] as const) { b.arc(t, y, sp, 6.5, s.d, 0.7, 0.012); b.arc(t, y - 0.018, sp * 0.9, 4, s.e, 0.6, 0.012); }
    },
  },
  turnip: {
    prof: [[0, 0.21], [0.12, 0.215], [0.32, 0.29], [0.52, 0.47], [0.61, 0.7], [0.585, 0.92], [0.44, 1.09], [0.24, 1.155], [0.12, 1.15], [0, 1.11]], nu: 36, nv: 16,
    eyeY: 0.735, eyeX: 0.225, eyeS: 1.08, footX: 0.2, armY: 0.55, crown: 1.12, tail: 'thin', leaf: { stem: '#e3e6a8', deep: '#439236', light: '#76b939' },
    skins: [
      { a: '#7d3f9c', b: '#fff3de', c: '#fffaf0', d: '#5f2c7d', e: '#c391dc', foot: '#f4e2cd', lid: '#f0dcc6' },
      { a: '#b13a86', b: '#fff1e4', c: '#fffaf4', d: '#8c2768', e: '#ea93c8', foot: '#f7dfd3', lid: '#f2d9cc' },
      { a: '#8fae3c', b: '#ffdb78', c: '#fff0bd', d: '#6f8f28', e: '#cfe07c', foot: '#f3c95e', lid: '#efc75f' },
      { a: '#c42e48', b: '#fff0e6', c: '#fffaf4', d: '#9b1c36', e: '#f58c98', foot: '#f8ddd2', lid: '#f3d8cc' },
      { a: '#6d9f4b', b: '#f9f4dc', c: '#fffdf0', d: '#527f35', e: '#b7d98c', foot: '#ece3c0', lid: '#e8dfbd' },
      { a: '#d58ab8', b: '#fff2ee', c: '#fffaf6', d: '#b5679a', e: '#f7c3de', foot: '#fbdfe0', lid: '#f5d8d8' },
    ],
    paint(b, s, r) {
      b.wash([[0.21, s.c], [0.7, s.b], [0.86, s.b], [0.9, s.a], [1.12, s.a]]);
      for (let i = 0; i < 120; i++) { const t = -Math.PI + (i / 120) * TAU + r.range(-0.02, 0.02), d = 0.035 + 0.03 * Math.sin(t * 3 + 1) + r.range(0, 0.06); b.line([[t, 1.02], [t + r.range(-0.03, 0.03), 0.93], [t, 0.9 - d]], r.range(9, 20), i % 4 ? s.a : s.e, i % 4 ? 0.6 : 0.4); }
      b.mottle(r, 26, s.e, s.d, 0.1);
      for (let i = 0; i < 40; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.92, 1.1); b.line([[t, y + 0.05], [t, y - 0.05]], r.range(2, 4), r.chance(0.6) ? s.e : s.d, 0.45); }
      for (let i = 0; i < 16; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.3, 0.62); if (!onFace(t, y, this)) b.arc(t, y, r.range(0.2, 0.6), 2.6, s.d, 0.16); }
    },
  },
  beet: {
    prof: [[0, 0.07], [0.045, 0.08], [0.09, 0.19], [0.18, 0.35], [0.36, 0.55], [0.5, 0.78], [0.535, 0.98], [0.46, 1.17], [0.29, 1.285], [0.16, 1.315], [0.13, 1.37], [0.09, 1.395], [0, 1.39]], nu: 32, nv: 19,
    eyeY: 0.9, eyeX: 0.2, eyeS: 1.04, footX: 0.14, armY: 0.68, crown: 1.38, tail: 'long', leaf: { stem: '#c2255c', deep: '#367431', light: '#599c2e' },
    skins: [
      { a: '#7e1244', b: '#a51d58', c: '#5c0d33', d: '#5b0b31', e: '#d9558b', foot: '#8a1549' },
      { a: '#8a1526', b: '#b32538', c: '#650d1b', d: '#660b19', e: '#e0646e', foot: '#96192b' },
      { a: '#d07f14', b: '#f0a730', c: '#b5690f', d: '#a95f0c', e: '#ffd27c', foot: '#d98d20' },
      { a: '#d3365c', b: '#ef7d95', c: '#ffd9dc', d: '#c22a50', e: '#ffe6e6', foot: '#f6b1ba' },
      { a: '#46164a', b: '#6a2a6b', c: '#330e38', d: '#2f0c33', e: '#a95fa8', foot: '#54205a' },
      { a: '#e9c9a4', b: '#f8e6cc', c: '#e5b7a0', d: '#cf9f84', e: '#fffaf0', foot: '#efcfb2' },
    ],
    paint(b, s, r) {
      b.wash([[0.07, s.c], [0.45, s.b], [1.0, s.b], [1.3, s.a]]); b.mottle(r, 46, s.e, s.d, 0.18);
      for (let i = 0; i < 26; i++) { const y = r.range(1.02, 1.27), t = r.range(-3.14, 3.14); if (!onFace(t, y, this)) b.arc(t, y, r.range(0.6, 1.8), r.range(2.5, 5), r.chance(0.5) ? s.d : s.e, 0.4); }
      for (let i = 0; i < 40; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.2, 0.62); b.arc(t, y, r.range(0.2, 0.9), r.range(2, 4), r.chance(0.6) ? s.d : s.e, 0.45); }
      for (let i = 0; i < 26; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.6, 1.2); if (!onFace(t, y, this)) b.dot(t, y, r.range(1.5, 3), s.e, 0.5); }
    },
  },
  onion: {
    prof: [[0, 0.18], [0.14, 0.18], [0.34, 0.25], [0.52, 0.43], [0.585, 0.64], [0.52, 0.85], [0.37, 1.02], [0.225, 1.16], [0.135, 1.31], [0.095, 1.45], [0.085, 1.53], [0, 1.53]], nu: 34, nv: 19,
    eyeY: 0.715, eyeX: 0.21, eyeS: 1.02, footX: 0.19, armY: 0.52, crown: 1.52, tail: 'hairs', leaf: { stem: '#e6e2a0', deep: '#418d46', light: '#77b347' },
    skins: [
      { a: '#f0cf8c', b: '#e39a42', c: '#f6d9a2', d: '#b5651f', e: '#ffd08a', foot: '#f3d6a0' },
      { a: '#e0aa6a', b: '#c26d2c', c: '#e8b67c', d: '#8f4517', e: '#eba765', foot: '#e3b27c' },
      { a: '#d58aa5', b: '#99305f', c: '#e9b9c6', d: '#6f1b43', e: '#cf6c96', foot: '#e8bcc8' },
      { a: '#e3e6b4', b: '#fbf5e0', c: '#fffdf2', d: '#d3c795', e: '#ffffff', foot: '#f2e9c8' },
      { a: '#efc0a0', b: '#dd8272', c: '#f7d2bc', d: '#b4564b', e: '#f7b3a0', foot: '#f3cdb6' },
      { a: '#b6cf6a', b: '#e2e09a', c: '#faf6d2', d: '#a7ab52', e: '#f7f6c8', foot: '#eee9b6' },
    ],
    deform(p, _th, y) { const k = smooth01(1.05, 1.55, y); p.x += 0.055 * k; p.z += 0.05 * k; },
    paint(b, s, r) {
      b.wash([[0.18, s.c], [0.34, s.b], [0.95, s.b], [1.25, s.a], [1.53, s.a]]); b.mottle(r, 24, s.e, s.d, 0.12);
      for (let i = 0; i < 26; i++) {
        const t = -Math.PI + (i / 26) * TAU + r.range(-0.05, 0.05), wob = r.range(-0.06, 0.06), pts: [number, number][] = []; for (let k = 0; k <= 6; k++) pts.push([t + wob * Math.sin(k), 0.22 + (k / 6) * 1.28]);
        const face = Math.abs(t) < 0.8; b.line(pts, i % 2 ? 6 : 10, s.d, face ? 0.2 : 0.55); b.line(pts.map(([a, y]) => [a + 0.045, y]), 4.5, s.e, face ? 0.25 : 0.6);
      }
      for (let i = 0; i < 30; i++) { const t = -Math.PI + (i / 30) * TAU; b.line([[t, 1.5], [t, 1.3], [t, 1.12]], 5, i % 3 ? s.d : s.e, 0.35); }
    },
  },
  potato: {
    prof: [[0, 0.18], [0.16, 0.185], [0.35, 0.28], [0.47, 0.5], [0.48, 0.72], [0.43, 0.93], [0.385, 1.12], [0.31, 1.28], [0.17, 1.38], [0, 1.4]], nu: 34, nv: 17,
    eyeY: 0.86, eyeX: 0.19, eyeS: 1.0, footX: 0.18, armY: 0.63, crown: 1.36, tail: 'none', leaf: { stem: '#d6dc8c', deep: '#438837', light: '#71af36' },
    skins: [
      { a: '#b98346', b: '#cf9f5f', c: '#b98548', d: '#83552b', e: '#ecca90', foot: '#b58045' },
      { a: '#dcb455', b: '#efcf7c', c: '#dcb65c', d: '#ad8130', e: '#fff0bd', foot: '#d9b157' },
      { a: '#ab4644', b: '#cb655c', c: '#ab4b48', d: '#7c2b2e', e: '#eea292', foot: '#ae4c49' },
      { a: '#513d78', b: '#745a9c', c: '#543f7c', d: '#36265a', e: '#a893cb', foot: '#584381' },
      { a: '#c78a6f', b: '#dfaa8e', c: '#c98f74', d: '#96593f', e: '#f8d6c2', foot: '#c98f74' },
      { a: '#b85a2f', b: '#d67c49', c: '#ba6034', d: '#873a18', e: '#f3b084', foot: '#bc6236' },
    ],
    deform(p, th, y) {
      const f = 1 - 0.75 * smooth01(1.25, 0.5, Math.abs(th)) * smooth01(0.45, 0.6, y) * smooth01(1.2, 1.05, y), k = 1 + lumps(th, y) * 1.7 * f; p.x *= k * 1.03; p.z *= k * 0.94;
      const u = (y - 0.2) / 1.2; p.x += 0.075 * Math.sin(u * 3.6 + 0.2) - 0.03; p.z += 0.03 * Math.sin(u * 4); if (y > 1.05) p.y += (p.x + 0.02) * 0.32 * smooth01(1.05, 1.35, y);
    },
    paint(b, s, r) {
      b.wash([[0.18, s.c], [0.5, s.b], [1.05, s.b], [1.4, s.a]]); b.mottle(r, 70, s.e, s.d, 0.32);
      for (let i = 0; i < 260; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.2, 1.38), k = onFace(t, y, this); b.dot(t, y, r.range(1, k ? 1.8 : 3.2), s.d, k ? 0.22 : 0.42, 0.8); }
      for (const [t, y, w] of [[1.25, 1.0, 1], [-1.35, 0.6, 1.1], [2.5, 0.62, 1.25], [-2.6, 0.98, 1.25], [3.05, 1.18, 1], [2.0, 0.95, 0.8], [-2.0, 1.2, 0.8], [-3.0, 0.45, 1], [0.35, 1.2, 0.75], [0.7, 0.4, 0.9], [-0.55, 0.42, 0.7]] as const) {
        b.soft(t, y - 0.012, 0.034 * w, 0.05 * w, s.e, 0.5); b.soft(t, y, 0.022 * w, 0.03 * w, s.d, 0.85); b.dot(t, y + 0.004, 5.5 * w, s.d, 0.7, 0.6);
      }
    },
  },
  daikon: {
    prof: [[0, 0.08], [0.05, 0.085], [0.115, 0.16], [0.19, 0.33], [0.25, 0.56], [0.29, 0.85], [0.31, 1.15], [0.315, 1.4], [0.285, 1.56], [0.18, 1.645], [0.09, 1.64], [0, 1.6]], nu: 24, nv: 21,
    eyeY: 1.1, eyeX: 0.15, eyeS: 0.92, footX: 0.13, armY: 0.84, crown: 1.61, tail: 'nub', leaf: { stem: '#cfe38a', deep: '#368d3b', light: '#67b436' },
    skins: [
      { a: '#8fbf4d', b: '#fbf6e2', c: '#fffcf0', d: '#c9c08f', e: '#ffffff', foot: '#efe6c4', lid: '#e9e2bd' },
      { a: '#c2cf74', b: '#fdf0cf', c: '#fff8e4', d: '#d3b980', e: '#ffffff', foot: '#f0ddb0', lid: '#ecdcae' },
      { a: '#8a5fb8', b: '#f8eefa', c: '#fffaff', d: '#c3a5d2', e: '#ffffff', foot: '#e7d5ec', lid: '#e5d3ea' },
      { a: '#5fa84b', b: '#cfe6a2', c: '#f0f8d8', d: '#94b862', e: '#f2fbd8', foot: '#c3dc93', lid: '#b7d489' },
      { a: '#ea6f8e', b: '#fff1ec', c: '#fffaf6', d: '#e0b3ae', e: '#ffffff', foot: '#f8d9d2', lid: '#f4d3cc' },
      { a: '#e9a92e', b: '#fff0c2', c: '#fff9e2', d: '#d9ba70', e: '#ffffff', foot: '#f5dc9c', lid: '#efd896' },
    ],
    deform(p, _th, y) { p.x += 0.05 * Math.sin((y - 0.2) * 3.4); p.z += 0.03 * Math.sin((y - 0.1) * 2.6); },
    paint(b, s, r) {
      b.wash([[0.1, s.c], [0.7, s.b], [1.27, s.b], [1.42, s.a], [1.6, s.a]]); b.mottle(r, 26, s.e, s.d, 0.16);
      for (let i = 0; i < 60; i++) { const t = r.range(-3.14, 3.14), h = r.range(0.04, 0.2); b.line([[t, 1.5], [t, 1.36], [t, 1.34 - h]], r.range(6, 14), s.a, 0.32); }
      for (let i = 0; i < 34; i++) { const t = r.range(-3.14, 3.14), y = r.range(0.2, 1.3), sp = r.range(0.4, 1.2); if (onFace(t, y, this) || onFace(t + sp / 2, y, this) || onFace(t - sp / 2, y, this)) continue; b.arc(t, y, sp, r.range(2.6, 4.6), s.d, 0.65); }
    },
  },
  pumpkin: {
    prof: [[0, 0.29], [0.14, 0.23], [0.36, 0.225], [0.55, 0.36], [0.64, 0.62], [0.61, 0.86], [0.46, 1.04], [0.27, 1.085], [0.13, 1.02], [0, 0.99]], nu: 50, nv: 13,
    eyeY: 0.69, eyeX: 0.23, eyeS: 1.08, footX: 0.22, armY: 0.52, crown: 1.1, tail: 'vine', leaf: { stem: '#8c9a4a', deep: '#347b37', light: '#62a532' },
    skins: [
      { a: '#dd6a10', b: '#f58a1f', c: '#e67a18', d: '#b94e08', e: '#ffb55a', foot: '#d9700f' },
      { a: '#e58f15', b: '#ffb02e', c: '#ef9e22', d: '#bf6f08', e: '#ffd67c', foot: '#e39417' },
      { a: '#e2d3b4', b: '#fbf1dc', c: '#eaddc0', d: '#c4ae84', e: '#ffffff', foot: '#e6d7b6' },
      { a: '#6f9484', b: '#93b5a3', c: '#789c8b', d: '#4e7365', e: '#c5dccd', foot: '#7a9f8e' },
      { a: '#b92f1b', b: '#dd4a2b', c: '#c23a20', d: '#86190c', e: '#ff8e68', foot: '#bf3a21' },
      { a: '#2f6638', b: '#4b8348', c: '#3a7040', d: '#1c4527', e: '#a6c878', foot: '#3a7040' },
    ],
    deform(p, th, y) { const f = 0.3 + 0.7 * smooth01(0.35, 0.95, Math.abs(th)), k = 1 - 0.17 * f * (1 - Math.pow(Math.abs(Math.cos(th * 5)), 0.6)) * smooth01(0.21, 0.4, y); p.x *= k; p.z *= k; },
    paint(b, s, r) {
      b.wash([[0.23, s.c], [0.5, s.b], [0.9, s.b], [1.08, s.a]]); b.mottle(r, 30, s.e, s.d, 0.14);
      for (let i = 0; i < 10; i++) {
        const t = -Math.PI + ((i + 0.5) / 10) * TAU, face = Math.abs(t) < 0.5, pts: [number, number][] = []; for (let k = 0; k <= 5; k++) pts.push([t, 0.24 + (k / 5) * 0.84]);
        b.line(pts, face ? 12 : 34, s.d, face ? 0.16 : 0.22, false); b.line(pts, face ? 5 : 13, s.d, face ? 0.28 : 0.5);
        const m = t + TAU / 20; for (const o of [-0.13, 0.02, 0.15]) if (Math.abs(m + o) > 0.7) b.line([[m + o, r.range(0.36, 0.46)], [m + o, 0.7], [m + o, r.range(0.9, 1.05)]], r.range(4, 9), s.e, 0.4);
      }
    },
  },
};

const bodies = new Map<Veggie, Body>();
export const bodyOf = (v: Veggie) => { let b = bodies.get(v); if (!b) bodies.set(v, (b = new Body(SPECS[v]))); return b; };

/** Paint the skin for one cultivar. Null without a DOM. */
export function paintSkin(v: Veggie, variant: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'), W = (c.width = 1024), H = (c.height = 512), g = c.getContext('2d')!, body = bodyOf(v), s = SPECS[v], k = s.skins[variant], b = new Brush(g, W, H, body);
  s.paint(b, k, makeRng(variant * 31 + v.length * 7 + v.charCodeAt(0))); g.globalAlpha = 1;
  // grounding: a touch of shade underneath
  const G = g.createLinearGradient(0, b.Yt(0), 0, b.Y(body.bottom + 0.3)); G.addColorStop(0, '#3a182055'); G.addColorStop(1, '#3a182000'); g.fillStyle = G; g.fillRect(0, 0, W, H);
  const o = new Vector3();
  for (const x of [-1, 1]) { const q = body.on(x * (s.eyeX + 0.105 * s.eyeS), s.eyeY - 0.155 * s.eyeS, o), y = body.y[Math.round(q.t * N)]; b.soft(q.th, y, 0.036, 0.062, '#ff5a6e', 0.8); g.globalAlpha = 0.55; for (const d of [-0.045, 0.02, 0.085]) b.line([[q.th + d + 0.012, y + 0.018], [q.th + d - 0.012, y - 0.018]], 4, '#fff2ea', 0.5, false); }
  g.globalAlpha = 1; g.fillStyle = '#ffffff'; g.fillRect(0, H * (1 - STRIP * 0.85), W, H);
  return c;
}
