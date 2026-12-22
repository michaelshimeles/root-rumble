/**
 * Looks for the obstacle kit. Each function sculpts one part in the local space its collider uses, so parts.ts only has to place it.
 * House rule: anything that knocks you wears red + cream stripes (R, C). Things you stand on stay calm and never use them.
 */
import { BufferGeometry, Color, Float32BufferAttribute, MeshBasicMaterial } from 'three';
import { radishInto, slice, whiskInto } from './props';
import { Sculpt, tone, wob, type Put } from './shapes';

export const R = 'tomato', C = 'cream';
const STEEL = '#c9d3d4', TAU = Math.PI * 2, HALF = Math.PI / 2;
const segs = (r: number) => Math.round(Math.min(56, 16 + r * 7)), cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const isRed = (c: string) => ['tomato', 'radish', 'gingham', 'jam', 'beet'].includes(c);

export type SpinnerSkin = 'pin' | 'hose' | 'whisk' | 'plain';
/** Hub + arms. Arms lie along +z at angle 0, height h, collider radius r, reaching len + r / 2. */
export function spinnerGeo(skin: SpinnerSkin, len: number, arms: number, h: number, r: number, color?: string): BufferGeometry {
  const S = new Sculpt(), A = new Sculpt(), L = len + r / 2, H = h + 0.7, b0 = L * 0.52, n = Math.max(3, Math.round((L * 0.34) / Math.max(0.45, r * 1.6)) | 1);
  if (skin === 'plain') { A.cap(r, len - r, color ?? R, { y: len / 2, rough: 0.5 }); A.bands(r * 1.03, b0, L * 0.86, n, C, R); }
  if (skin === 'pin') {
    const c = color ?? 'oak', a = L * 0.14, z = L * 0.88; A.cyl(r * 0.5, r * 0.5, a + 0.1, STEEL, { y: a / 2, rough: 0.3, seg: 8 });
    A.lathe([[r * 0.45, a], [r * 0.9, a + 0.03], [r, a + 0.14], [r, z - 0.14], [r * 0.9, z - 0.03], [r * 0.45, z]], c, { seg: 14, grain: 'y', rough: 0.6 }); A.bands(r * 1.025, b0, z - 0.14, n, R, C);
    A.cap(r * 0.78, Math.max(0.05, L - z - r * 1.56 + 0.08), R, { y: (z + L) / 2, rough: 0.35 });
  }
  if (skin === 'hose') {
    const c = color && !isRed(color) ? color : 'leaf', z = L * 0.86; A.cyl(r * 0.8, r * 0.8, z, c, { y: z / 2, open: true, rough: 0.35 }); for (const t of [0.16, 0.34, 0.5]) A.cyl(r * 0.95, r * 0.95, 0.18, 'moss', { y: L * t, rough: 0.4 });
    A.bands(r, b0, z, n, R, C); A.lathe([[r * 0.95, z], [r * 1.05, z + 0.05], [r * 0.7, z + 0.12], [r * 0.6, L - r * 0.7], [r * 1.05, L - 0.04], [r * 0.95, L], [r * 0.6, L - 0.03], [0, L - 0.08]], 'mustard', { seg: 12, rough: 0.25 });
  }
  if (skin === 'whisk') {
    const c = color && !isRed(color) ? color : 'pond', z = L * 0.5; A.cap(r, z - r * 2, c, { y: z / 2, rough: 0.35 }); A.bands(r * 1.03, z * 0.45, z - r * 0.9, 5, R, C); A.cyl(r * 0.6, r * 0.9, 0.24, STEEL, { y: z, rough: 0.25 });
    whiskInto(A, z, L - z, Math.min(r * 1.7, 0.6), 4, cl(r * 0.2, 0.05, 0.12)); A.ball(r * 0.75, R, { y: L - r * 1.1, rough: 0.35 });
  }
  for (let i = 0; i < arms; i++) S.add(new Sculpt().add(A.geo(), { rx: HALF, y: h }), { ry: (i / arms) * TAU });
  if (skin === 'hose') { S.lathe([[0.72, 0], [0.72, 0.1], [0.42, 0.14], [0.42, H - 0.3], [0.6, H - 0.24], [0.6, H - 0.12], [0.3, H], [0, H]], 'mustard', { seg: 18, rough: 0.35 }); const m = Math.max(1, Math.floor((h - r - 0.15) / 0.2)); for (let i = 0; i < m; i++) S.ring(0.46, 0.12, i % 2 ? 'moss' : 'leaf', { y: 0.24 + i * 0.2, seg: 18, rough: 0.35 }); }
  else { const w = skin === 'whisk' ? 'pond' : 'bark'; S.lathe([[0.7, 0], [0.68, 0.12], [0.46, 0.2], [0.42, h * 0.5], [0.5, Math.max(0.3, h - r * 1.1)], [0.52, h + r], [0.42, h + r + 0.08], [0.4, H - 0.12], [0.26, H], [0, H + 0.02]], w, { seg: 18, rough: 0.55 }); S.dashes(0.53, r * 1.3, 8, R, C, { y: h }); }
  return S.geo(0.15);
}

export type PendulumSkin = 'onions' | 'pot' | 'can' | 'plain';
/** Hangs from the origin; the bob (collider radius r) sits at y = -len. axis = direction of the axle. */
export function pendulumGeo(skin: PendulumSkin, len: number, r: number, axis: 'x' | 'z', color?: string): BufferGeometry {
  const S = new Sculpt(), B = new Sculpt(), Q: Put = axis === 'x' ? { rz: HALF } : { rx: HALF }; S.cyl(0.22, 0.22, 1.3, 'bark', { ...Q, grain: 'y' }); for (const s of [-1, 1]) S.cyl(0.3, 0.3, 0.14, STEEL, { ...Q, [axis]: s * 0.62, rough: 0.3 });
  const rope = (to: number, w = 0.075) => { S.cyl(w, w, len - to, 'oak', { y: -(len - to) / 2, open: true, seg: 7 }); for (let y = 0.5; y < len - to - 0.2; y += 0.55) S.ring(w * 1.1, 0.035, 'bark', { y: -y, seg: 8, rad: 4, rx: 0.4 }); };
  if (skin === 'onions') {
    const c = color ?? 'beet', cs = [c, tone(c, 0.3), 'honey', c, C], one = (k: number, col: string) => new Sculpt().lathe([[0, -1], [0.45, -0.96], [0.9, -0.5], [1, -0.05], [0.8, 0.45], [0.36, 0.8], [0.14, 1.15], [0.1, 1.4]], col, { seg: 18, s: k, rough: 0.35, crisp: true, tint: (p, q) => { if (slice(p, 18) % 3 === 0) q.multiplyScalar(0.72); } });
    rope(r * 0.7, 0.1); B.ball(r * 0.6, tone(c, -0.3), { seg: 10 }); const k = r * 0.46; for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; B.add(one(k * 1.08, i % 2 ? C : R), { x: Math.sin(a) * r * 0.53, z: Math.cos(a) * r * 0.53, y: (i % 2 ? 0.12 : -0.06) * r, ry: a, rx: 0.3 }); }
    B.add(one(k * 1.05, cs[0]), { y: -r * 0.52 }); for (let i = 0; i < 4; i++) { const a = i * 2.3 + 0.5; B.add(one(k * (0.72 - i * 0.07), cs[(i + 2) % 5]), { x: Math.sin(a) * r * 0.3, z: Math.cos(a) * r * 0.3, y: r * (0.72 + i * 0.3), ry: a, rx: 0.45 }); }
    for (const s of [-1, 1]) B.leaf(r * 0.75, r * 0.4, 0.5, R, { y: r * 0.62, x: s * r * 0.1, z: r * 0.35, rz: s * -1.9, rx: 0.3, seg: 3 });
  } else if (skin === 'pot') {
    const c = color ?? 'terracotta'; rope(r * 1.75); B.lathe([[0, -r * 0.92], [r * 0.62, -r * 0.9], [r * 0.9, -r * 0.68], [r, -r * 0.3], [r, r * 0.45], [r * 1.07, r * 0.5], [r * 1.07, r * 0.58], [r * 0.94, r * 0.58], [r * 0.9, r * 0.2]], c, { seg: 24, rough: 0.22 }); B.cyl(r * 0.92, r * 0.92, 0.04, tone(c, -0.55), { y: r * 0.3, seg: 20 });
    B.dashes(r * 1.015, r * 0.42, 12, R, C, { y: r * 0.02 }); B.tube([[-r, r * 0.4, 0], [-r * 0.85, r * 1.2, 0], [0, r * 1.78, 0], [r * 0.85, r * 1.2, 0], [r, r * 0.4, 0]], r * 0.07, STEEL, { rad: 6, seg: 16, rough: 0.3 }); for (const s of [-1, 1]) B.ball(r * 0.14, 'mustard', { x: s * r, y: r * 0.4, rough: 0.3, seg: 8 });
  } else if (skin === 'can') {
    const c = color ?? 'pond'; rope(r * 1.6); B.lathe([[0, -r * 0.85], [r * 0.92, -r * 0.85], [r * 0.96, -r * 0.78], [r * 0.86, r * 0.62], [r * 0.9, r * 0.7], [r * 0.7, r * 0.72]], c, { seg: 22, rough: 0.35 }); B.cyl(r * 0.84, r * 0.84, 0.04, tone(c, -0.45), { y: r * 0.6, seg: 18 }); B.dashes(r * 0.935, r * 0.45, 12, R, C, { y: -r * 0.05, rBot: r * 0.97 });
    B.tube([[r * 0.8, -r * 0.5, 0], [r * 1.15, -r * 0.1, 0], [r * 1.3, r * 0.5, 0]], r * 0.13, c, { rad: 7, rough: 0.35 }); B.cyl(r * 0.3, r * 0.13, r * 0.22, 'honey', { x: r * 1.36, y: r * 0.62, rz: -0.4, rough: 0.3 }); B.tube([[-r * 0.75, r * 0.65, 0], [-r * 0.5, r * 1.4, 0], [0, r * 1.6, 0], [r * 0.5, r * 1.4, 0], [r * 0.75, r * 0.65, 0]], r * 0.075, c, { rad: 6, seg: 16, rough: 0.35 });
  } else { rope(r * 0.9); B.ball(r, color ?? 'radish', { seg: 24, rough: 0.4 }); B.dashes(r * 1.015, r * 0.3, 12, R, C); }
  return S.add(B, { y: -len, ry: axis === 'x' ? HALF : 0 }).geo();
}

export type SlabSkin = 'board' | 'slate' | 'crate' | 'plain';
/** Box centred on the origin, top face at h / 2. danger adds the warning hem. */
export function slabGeo(skin: SlabSkin, w: number, h: number, d: number, color?: string, danger = false, round = 0.18): BufferGeometry {
  const S = new Sculpt(), alongX = w >= d, L = alongX ? w : d, W = alongX ? d : w, T = h / 2 + 0.012, ry = alongX ? 0 : HALF, flat = h < W * 0.7, P = new Sculpt(); // P is laid out with its long side on x
  if (skin === 'crate' && flat) {
    const c = color ?? 'oak', n = Math.max(2, Math.round(W / 0.95)), pw = W / n; P.box(L - 0.12, h * 0.6, W - 0.1, tone(c, -0.55), { y: -h * 0.1 });
    for (let i = 0; i < n; i++) { const z = (i + 0.5) * pw - W / 2, k = tone(c, (wob(i * 3 + n) - 0.55) * 0.24); P.box(L, h, pw - 0.07, k, { z, round: Math.min(0.07, round), grain: 'x' }); for (const s of [-1, 1]) P.dot(0.07, 'soil', { x: s * (L / 2 - 0.42), y: T, z, seg: 6 }); }
    for (const s of [-1, 1]) P.box(0.42, 0.24, W * 0.96, tone(c, -0.3), { x: s * (L / 2 - 0.42), y: -h / 2 - 0.1, grain: 'z' });
  } else if (skin === 'slate') {
    const c = color ?? 'slate'; P.box(L, h, W, c, { round: Math.min(0.09, round), rough: 0.65 }); if (flat) { for (let i = 0; i < 3; i++) P.box(L * (0.3 + wob(i) * 0.3), 0.02, 0.05, tone(c, 0.12), { x: (wob(i + 2) - 0.5) * L * 0.5, y: T - 0.008, z: (wob(i + 5) - 0.5) * W * 0.7, ry: (wob(i + 7) - 0.5) * 0.3 }); chalk(P, L, W, T); }
  } else if (skin === 'board' && flat) {
    const c = color ?? 'oak', e = cl(L * 0.09, 0.25, 0.7), g = tone(c, -0.42), i1 = L / 2 - e - 0.28, i2 = W / 2 - 0.34; P.box(L - e * 1.6, h * 0.995, W, c, { round, seg: 2, grain: 'x' }); for (const s of [-1, 1]) P.box(e, h, W, tone(c, -0.2), { x: s * (L / 2 - e / 2), round, seg: 2, grain: 'z' });
    if (i1 > 0.7 && i2 > 0.3) { for (const s of [-1, 1]) { P.box(i1 * 2, 0.012, 0.09, g, { y: T - 0.008, z: s * i2 }); P.box(0.09, 0.012, i2 * 2, g, { y: T - 0.008, x: s * i1 }); } const hr = cl(W * 0.09, 0.1, 0.3); P.dot(hr * 1.45, tone(c, -0.3), { x: i1 - hr * 2, y: T, seg: 16 }).dot(hr, 'ink', { x: i1 - hr * 2, y: T + 0.006, seg: 14 }); }
  } else { const c = color ?? 'oak'; P.box(L, h, W, c, { round, seg: 2, grain: skin === 'plain' ? undefined : 'x' }); if (skin !== 'plain') for (const s of [-1, 1]) P.box(L * 0.99, Math.min(0.3, h * 0.2), W + 0.06, tone(c, -0.3), { y: s * (h / 2 - Math.min(0.35, h * 0.24)), grain: 'x' }); }
  S.add(P, { ry }); if (danger) S.hem(w, d, 0, Math.min(h * 0.5, 0.5), R, C); return S.geo(0.1);
}
/** little chalk drawing: a dashed edge */
function chalk(P: Sculpt, L: number, W: number, T: number) { const c = '#dfe6dd', a = L / 2 - 0.3, b = W / 2 - 0.3, n = Math.max(2, Math.round(a / 0.45)), m = Math.max(1, Math.round(b / 0.45)); for (const s of [-1, 1]) { for (let i = 0; i < n; i++) P.box((a * 2) / n - 0.35, 0.012, 0.07, c, { x: ((i + 0.5) / n - 0.5) * a * 2, y: T - 0.006, z: s * b, rough: 1 }); for (let i = 0; i < m; i++) P.box(0.07, 0.012, (b * 2) / m - 0.35, c, { z: ((i + 0.5) / m - 0.5) * b * 2, y: T - 0.006, x: s * a, rough: 1 }); } }

export type TurntableSkin = 'susan' | 'plate' | 'plain';
/** Cylinder centred on the origin. */
export function turntableGeo(skin: TurntableSkin, r: number, h: number, color?: string): BufferGeometry {
  const S = new Sculpt(), n = segs(r), t = h / 2, e = Math.min(0.16, h * 0.3), T = t + 0.01, body = (c: string, o: Put) => S.lathe([[r - e, -t], [r, -t + e], [r, t - e], [r - e * 0.4, t - e * 0.25], [r - e, t]], c, { seg: n, ...o });
  if (skin === 'plate') { const c = color ?? C; body(c, { rough: 0.25 }); S.dot(r - e, c, { y: t, seg: n, rough: 0.25 }); S.ring(r - 0.12, 0.05, 'denim', { y: t - 0.02, seg: n, rough: 0.3 }); const k = Math.max(8, Math.round(r * 2.2)); for (let i = 0; i < k; i++) { const a = (i / k) * TAU; S.dot(0.34, i % 2 ? 'denim' : 'pond', { x: Math.sin(a) * r * 0.85, z: Math.cos(a) * r * 0.85, y: T, sx: 0.55, sz: 1.3, ry: a, rough: 0.3 }); } S.ring(r * 0.66, 0.03, 'denim', { y: t - 0.005, seg: n }); flower(S, r * 0.3, T, 'denim', 'honey'); }
  else {
    const c = color ?? 'oak'; body(tone(c, -0.22), { grain: 'ring' }); S.dot(r - e, c, { y: t, seg: n, grain: skin === 'plain' ? undefined : 'x' });
    if (skin === 'susan') { S.ring(r - e - 0.06, 0.055, tone(c, -0.45), { y: t - 0.02, seg: n }); S.ring(r * 0.86 - 0.05, 0.03, tone(c, -0.35), { y: t - 0.012, seg: n }); const k = 8, w = Math.min(0.5, r * 0.09); for (let i = 0; i < k; i++) S.plate([[-w, r * 0.24], [0, r * 0.2], [w, r * 0.24], [w * 0.55, r * 0.72], [0, r * 0.8], [-w * 0.55, r * 0.72]], 0.012, i % 2 ? tone(c, -0.32) : tone(c, 0.34), { rx: -HALF, y: T - 0.003, rz: 0, q: undefined, ...spin(i / k) }); S.dot(r * 0.13, tone(c, -0.45), { y: T + 0.002, seg: 20 }).dot(r * 0.1, 'honey', { y: T + 0.008, seg: 20, rough: 0.35 }); }
  }
  S.lathe([[Math.min(r * 0.5, 2.2), -t - 1.3], [Math.min(r * 0.4, 1.8), -t - 1.15], [Math.min(r * 0.22, 1), -t - 0.8], [Math.min(r * 0.3, 1.4), -t]], tone(color ?? 'bark', -0.25), { seg: 18 }); return S.geo();
}
/** euler for a flat plate drawn pointing "up" (local +y), turned to lie on the ground and rotated to fraction u of a turn */
const spin = (u: number): Put => ({ rx: -HALF, ry: 0, rz: u * TAU });
function flower(S: Sculpt, k: number, y: number, petal: string, mid: string) { for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; S.dot(k * 0.32, petal, { x: Math.sin(a) * k * 0.66, z: Math.cos(a) * k * 0.66, y, ry: a, sx: 0.62, sz: 1.35, seg: 10, rough: 0.4 }); } S.dot(k * 0.34, mid, { y: y + 0.006, seg: 14, rough: 0.4 }); }

export type LogSkin = 'log' | 'pin' | 'plain';
/** Cylinder centred on the origin, axis Y. Long marks make the spin readable. */
export function logGeo(skin: LogSkin, r: number, len: number, color?: string): BufferGeometry {
  const S = new Sculpt(), h = len / 2, n = segs(r);
  if (skin === 'pin') {
    const c = color ?? 'oak'; S.lathe([[0, -h], [r * 0.9, -h], [r, -h + 0.12], [r, h - 0.12], [r * 0.9, h], [0, h]], c, { seg: n, grain: 'y', rough: 0.55 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; S.box(0.16, len * 0.97, 0.05, tone(c, -0.3), { x: Math.sin(a) * (r - 0.005), z: Math.cos(a) * (r - 0.005), ry: a }); }
    for (let i = 0; i < 9; i++) { const a = wob(i) * TAU, k = 0.35 + wob(i + 3) * 0.5; S.blob(k, 0.02, '#fbf1dc', { x: Math.sin(a) * (r - 0.004), z: Math.cos(a) * (r - 0.004), y: (wob(i + 6) - 0.5) * len * 0.85, q: undefined, ry: a, rx: HALF, seed: i, wobble: 0.3, seg: 14, rough: 1 }); }
    for (const s of [-1, 1]) { S.cyl(r * 0.3, r * 0.3, 0.5, STEEL, { y: s * (h + 0.2), rough: 0.3 }); S.lathe([[r * 0.3, 0], [r * 0.42, 0.15], [r * 0.46, 0.8], [r * 0.36, 1.3], [0, 1.5]], 'leaf', { seg: 14, y: s * (h + 0.35), rx: s < 0 ? Math.PI : 0, rough: 0.4 }); S.ring(r * 0.62, 0.05, tone(c, -0.35), { y: s * (h + 0.005), seg: 18 }); }
  } else {
    const c = color ?? 'bark'; if (skin === 'plain') S.cyl(r, r, len, c, { seg: n }); else { const k = 26; const rows = Math.max(4, Math.round(len * 1.4)), mossy = tone('moss', 0.06); S.lathe([[r * 0.93, -h], ...Array.from({ length: rows + 1 }, (_, i): [number, number] => [r, (i / rows - 0.5) * (len - 0.2)]), [r * 0.93, h]], c, { seg: k, rough: 0.95, crisp: true, mod: (a) => 1 + 0.018 * Math.sign(Math.sin(a * 6.5)), tint: (p, q) => { const i = slice(p, k), a = Math.atan2(p.x, p.z), m = Math.sin(a * 2 + p.y * 0.7) + Math.sin(p.y * 1.3 - a) + 0.6 * Math.sin(a * 5 + p.y * 2.3); if (m > 0.95) q.set(m > 1.5 ? '#6fbf3c' : mossy); q.multiplyScalar(i % 4 < 2 ? 1 : 0.7 + 0.1 * wob(i)); } }); }
    for (const s of [-1, 1]) { S.cyl(r * 0.93, r * 0.93, 0.05, tone('oak', 0.25), { y: s * (h + 0.01), seg: n, grain: 'ring' }); }
  }
  return S.geo();
}

export type RollerSkin = 'melon' | 'pea' | 'tomato' | 'cheese' | 'pumpkin' | 'plain';
/** Ball of radius r, poles on Y (the rolling axle). */
export function rollerGeo(skin: RollerSkin, r: number, color?: string): BufferGeometry {
  const S = new Sculpt(), seg = r > 1.2 ? 32 : 24, strap = (k = 1) => S.dashes(r * 1.012 * k, r * 0.26, 12, R, C);
  if (skin === 'melon') { const c = color ?? 'moss', n = 36, dark = tone(c, -0.45), light = tone(c, 0.1); S.ball(r, c, { seg: n, rough: 0.35, crisp: true, tint: (p, q) => { const i = slice(p, n) % 4, row = Math.floor((Math.acos(cl(p.y / (r * 0.995), -1, 1)) / Math.PI) * Math.round(n * 0.62)); if (i === 0 || (i === 1 && row % 5 < 2) || (i === 3 && row % 5 === 3)) q.set(dark); else if (i === 2) q.set(light); } }); strap(); for (const s of [-1, 1]) S.cyl(r * 0.16, r * 0.2, r * 0.05, 'oak', { y: s * r * 0.985, seg: 10 }); S.tube([[0, r * 0.98, 0], [r * 0.06, r * 1.12, 0], [r * 0.2, r * 1.16, 0]], r * 0.05, 'moss', { rad: 5 }); }
  if (skin === 'pea') { const c = color ?? 'leaf'; S.ball(r, c, { seg: 20, rough: 0.28 }); strap(); for (const s of [-1, 1]) S.ball(r * 0.2, tone(c, 0.45), { y: s * r * 0.93, sy: 0.5, seg: 9 }); }
  if (skin === 'tomato') { const c = color ?? 'tomato'; S.lathe([[0, -r * 0.96], [r * 0.5, -r * 0.9], [r * 0.88, -r * 0.5], [r, 0], [r * 0.9, r * 0.5], [r * 0.52, r * 0.9], [r * 0.2, r * 0.93], [0, r * 0.84]], c, { seg, rough: 0.22, mod: (a, q) => 1 - 0.035 * (1 - Math.cos(a * 6)) * Math.min(1, (q / r) * 2) }); S.dashes(r * 1.004, r * 0.18, 12, C, R); for (let i = 0; i < 5; i++) S.leaf(r * 0.62, r * 0.24, 1, 'moss', { y: r * 0.86, ry: (i / 5) * TAU, rx: 1.05, seg: 3 }); S.cyl(r * 0.05, r * 0.07, r * 0.25, 'moss', { y: r * 0.98, seg: 6 }); }
  if (skin === 'pumpkin') { S.lathe([[0, -r * 0.85], [r * 0.5, -r * 0.92], [r * 0.9, -r * 0.45], [r, 0], [r * 0.9, r * 0.45], [r * 0.5, r * 0.92], [0, r * 0.85]], color ?? 'carrot', { seg: 40, rough: 0.45, mod: (a, q) => 1 - 0.09 * Math.abs(Math.cos(a * 5)) ** 6 * Math.min(1, q / r) }); strap(1.0); S.cyl(r * 0.09, r * 0.14, r * 0.36, 'moss', { y: r * 0.98, seg: 7 }); }
  if (skin === 'cheese') { const c = color ?? 'butter', w = r * 0.62; S.lathe([[r * 0.7, -w], [r * 0.93, -w * 0.82], [r, -w * 0.3], [r, w * 0.3], [r * 0.93, w * 0.82], [r * 0.7, w]], R, { seg: 28, rough: 0.3 }); S.dashes(r * 1.012, w * 0.6, 14, R, C); for (const s of [-1, 1]) { S.cyl(r * 0.72, r * 0.72, 0.05, c, { y: s * w, seg: 28 }); for (let i = 0; i < 6; i++) { const a = i * 1.13 + s, d = r * (0.2 + wob(i + 2) * 0.4); S.ball(r * (0.07 + wob(i) * 0.08), tone(c, -0.3), { x: Math.sin(a) * d, z: Math.cos(a) * d, y: s * (w + 0.02), sy: 0.2, seg: 8 }); } } }
  if (skin === 'plain') S.ball(r, color ?? 'moss', { seg: 24, rough: 0.3 });
  return S.geo();
}

export type SlammerSkin = 'mallet' | 'spade' | 'stamp' | 'plain';
/** Origin = centre of the bottom face; the collider box is w x h x d above it. The shaft is out of reach, visual only. */
export function slammerGeo(skin: SlammerSkin, w: number, h: number, d: number, color?: string): BufferGeometry {
  const S = new Sculpt(), m = Math.min(w, d), sr = cl(m * 0.11, 0.12, 0.32), shaft = 3.4;
  if (skin === 'mallet') {
    const c = color ?? STEEL, st = Math.min(0.3, h * 0.25), nx = Math.max(2, Math.round(w / 0.62)), nz = Math.max(2, Math.round(d / 0.62)), Q = new Sculpt(); S.box(w, h - st, d, c, { y: st + (h - st) / 2, round: 0.12, seg: 2, rough: 0.35 });
    Q.put(new Sculpt().cyl((Math.min(w / nx, d / nz) * 0.5), 0.03, st, '#fff', { seg: 4, ry: Math.PI / 4 }).geo(), tone(c, -0.3), { rough: 0.35 }); const g = Q.geo(); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) S.add(g, { x: ((i + 0.5) / nx - 0.5) * w * 0.97, z: ((j + 0.5) / nz - 0.5) * d * 0.97, y: st / 2 });
    S.hem(w, d, st + (h - st) * 0.3, Math.min(0.55, (h - st) * 0.5), R, C); S.cyl(sr * 1.5, sr * 1.9, 0.35, STEEL, { y: h + 0.15, rough: 0.3 }); S.cyl(sr, sr * 0.9, shaft, 'oak', { y: h + shaft / 2, grain: 'y', seg: 12 }); S.ball(sr * 1.5, R, { y: h + shaft, sy: 0.8, rough: 0.35 });
  } else if (skin === 'spade') {
    const c = color ?? STEEL, e = Math.min(0.28, h * 0.2), ry = w >= d ? 0 : HALF, W = Math.max(w, d), D = m, P = new Sculpt(); P.plate([[-W / 2, h * 0.16], [-W * 0.3, e * 0.2], [0, 0], [W * 0.3, e * 0.2], [W / 2, h * 0.16], [W / 2, h * 0.84], [W * 0.4, h], [-W * 0.4, h], [-W / 2, h * 0.84]], D, c, { rough: 0.3 });
    P.box(W * 0.14, h * 0.8, D + 0.1, tone(c, -0.22), { y: h * 0.56, rough: 0.35, round: 0.04 }); S.add(P, { ry }); S.hem(w, d, h * 0.34, Math.min(0.5, h * 0.3), R, C); S.cyl(sr, sr * 1.5, 0.8, STEEL, { y: h + 0.35, rough: 0.3 }); S.cyl(sr * 0.85, sr * 0.85, shaft, 'oak', { y: h + 0.5 + shaft / 2, grain: 'y', seg: 12 });
    S.add(new Sculpt().tube([[0, 0, 0], [-0.55, 0.45, 0], [-0.5, 1.05, 0], [0.5, 1.05, 0], [0.55, 0.45, 0], [0, 0, 0]], 0.14, R, { rad: 7, seg: 24, rough: 0.35 }), { y: h + shaft + 0.4, ry });
  } else if (skin === 'stamp') {
    const c = color ?? 'oak', rub = Math.min(0.35, h * 0.28); S.box(w, rub, d, R, { y: rub / 2, round: 0.07, rough: 0.8 }); S.box(w * 0.94, 0.12, d * 0.94, C, { y: rub + 0.05 }); S.box(w, h - rub - 0.1, d, c, { y: rub + 0.1 + (h - rub - 0.1) / 2, round: 0.16, seg: 2, grain: w >= d ? 'x' : 'z' }); S.hem(w, d, rub + 0.1 + (h - rub) * 0.45, Math.min(0.45, h * 0.28), R, C);
    S.lathe([[sr * 2.1, h - 0.05], [sr * 1.7, h + 0.25], [sr * 1.1, h + 0.55], [sr * 1.05, h + 1.3], [sr * 1.9, h + 1.9], [sr * 2.3, h + 2.4], [sr * 1.7, h + 2.85], [0, h + 3]], tone(c, -0.35), { seg: 18, rough: 0.45, grain: 'y' });
  } else { S.box(w, h, d, color ?? 'steel', { y: h / 2, round: 0.18, seg: 2 }); S.hem(w, d, h * 0.3, Math.min(0.5, h * 0.35), R, C); }
  return S.geo();
}
/** Painted corner brackets that stay on the ground so you can see where it lands even at rest. */
export function markGeo(w: number, d: number): BufferGeometry { const S = new Sculpt(), l = Math.min(w, d) * 0.28, t = 0.14; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { S.box(l, 0.03, t, R, { x: sx * (w / 2 - l / 2 + t), z: sz * (d / 2 + t / 2), y: 0.015 }); S.box(t, 0.03, l, R, { x: sx * (w / 2 + t / 2), z: sz * (d / 2 - l / 2), y: 0.015 }); } return S.geo(); }

export type PusherSkin = 'drawer' | 'bellows' | 'plain';
/** Box centred on the origin whose punching face looks toward +z. W x H face, D deep; `tail` is how far it slides out. */
export function pusherGeo(skin: PusherSkin, W: number, H: number, D: number, tail: number, color?: string): BufferGeometry {
  const c = color ?? 'mustard', S = new Sculpt(), f = D / 2, k = Math.min(W, H); S.box(W, H, D, c, { round: 0.14, seg: 2, grain: skin === 'drawer' ? 'x' : undefined, rough: 0.55 }); const b = cl(k * 0.12, 0.14, 0.32);
  const run = (len: number, g: (u: number, l: number, q: string) => void) => { const n = Math.max(3, Math.round(len / 0.6) | 1), l = len / n; for (let i = 0; i < n; i++) g((i + 0.5) * l - len / 2, l, i % 2 ? C : R); };
  for (const s of [-1, 1]) { run(W - 0.12, (u, l, q) => S.box(l, b, 0.08, q, { x: u, y: s * (H / 2 - b / 2 - 0.05), z: f + 0.02, rough: 0.5 })); run(H - b * 2 - 0.1, (u, l, q) => S.box(b, l, 0.08, q, { y: u, x: s * (W / 2 - b / 2 - 0.06), z: f + 0.02, rough: 0.5 })); }
  if (skin === 'drawer') { if (W - b * 5 > 0.2 && H - b * 5 > 0.2) S.box(W - b * 4.4, H - b * 4.4, 0.06, tone(c, 0.25), { z: f + 0.02, round: 0.02, grain: 'x' }); const kr = cl(k * 0.13, 0.13, 0.34), n = W > H * 2.4 ? 2 : 1; for (let i = 0; i < n; i++) { const x = n > 1 ? (i - 0.5) * W * 0.5 : 0; S.cyl(kr * 0.5, kr * 0.7, 0.22, 'bark', { x, z: f + 0.12, rx: HALF, seg: 10 }); S.ball(kr, 'honey', { x, z: f + 0.26, sz: 0.7, rough: 0.25, seg: 12 }); } if (tail > 0.2) { S.box(W * 0.9, H * 0.86, tail, 'oak', { z: -f - tail / 2 + 0.05, y: -H * 0.03, grain: 'z' }); S.box(W * 0.8, 0.04, tail * 0.97, 'soil', { z: -f - tail / 2 + 0.05, y: H * 0.4 }); } }
  if (skin === 'bellows') { S.plate(Array.from({ length: 14 }, (_, i) => [Math.sin((i / 14) * TAU) * -k * 0.26, Math.cos((i / 14) * TAU) * k * 0.26] as [number, number]), 0.08, 'mustard', { z: f + 0.02, rough: 0.25 }); S.ball(k * 0.1, R, { z: f + 0.06, sz: 0.5, seg: 10 }); }
  return S.geo(0.12);
}
/** Leather folds, unit length from z = 0 to -1; stretch with scale.z. */
export function bellowsGeo(W: number, H: number): BufferGeometry { const S = new Sculpt(), n = 7; for (let i = 0; i < n; i++) { S.box(W * 0.94, H * 0.94, 0.5 / n, 'bark', { z: -(i + 0.25) / n }); S.box(W * 0.78, H * 0.78, 0.5 / n, 'soil', { z: -(i + 0.75) / n }); } return S.geo(0.15); }

export type BouncerSkin = 'mushroom' | 'pancake' | 'jelly' | 'plain';
/** Origin = centre of the TOP face; collider goes h down. stem = how far the stalk or plate reaches below that. */
export function bouncerGeo(skin: BouncerSkin, r: number, h: number, color?: string, stem = 0.9): BufferGeometry {
  const S = new Sculpt(), n = segs(r);
  if (skin === 'mushroom') {
    const c = color ?? 'plum'; S.lathe([[r * 0.42, -h - stem], [r * 0.34, -h - stem * 0.5], [r * 0.36, -h * 0.9]], C, { seg: 14 }); S.lathe([[r * 0.36, -h * 0.86], [r * 0.95, -h]], '#e6cfa6', { seg: n, crisp: true, tint: (p, q) => { if (slice(p, n) % 2) q.multiplyScalar(0.72); } });
    S.lathe([[r * 0.95, -h], [r * 1.02, -h * 0.82], [r, -h * 0.55], [r * 0.93, -h * 0.27], [r * 0.8, -h * 0.09], [r * 0.6, -h * 0.01], [r * 0.3, 0.05], [0, 0.07]], c, { seg: n, rough: 0.4, tint: (p, q) => { if (p.y < -h * 0.7) q.lerp(q.clone().set('#fff1d0'), 0.35); } });
    const spot = (a: number, d: number, k: number) => { const edge = Math.max(0, d - 0.72), y = d < 0.2 ? 0.05 : d < 0.6 ? 0.012 : -h * (0.05 + edge * 1.15), tilt = d < 0.6 ? 0 : 0.35 + edge * 3; S.add(new Sculpt().blob(k * r, 0.05, C, { seed: a * 3, wobble: 0.05, seg: 12 }), { x: Math.sin(a) * d * r, z: Math.cos(a) * d * r, y, q: undefined, rx: tilt * Math.cos(a), rz: -tilt * Math.sin(a) }); };
    spot(0.4, 0.02, 0.17); for (let i = 0; i < 5; i++) spot(i * 1.257 + 0.3, 0.52, 0.1 + wob(i) * 0.04); for (let i = 0; i < 7; i++) spot(i * 0.898 + 0.75, 0.87, 0.075 + wob(i + 5) * 0.03);
  } else if (skin === 'pancake') {
    const c = color ?? 'honey', k = Math.max(1, Math.min(4, Math.round(h / 0.32))), t = h / k; for (let i = 0; i < k; i++) { const y = -h + i * t, q = i === k - 1 ? r : r * (1 + (wob(i + 3) - 0.5) * 0.05); S.lathe([[q * 0.9, y], [q, y + t * 0.3], [q, y + t * 0.7], [q * 0.94, y + t * 0.98], [q * 0.86, y + t], [0, y + t]], c, { seg: n, rough: 0.7, x: (wob(i) - 0.5) * 0.1, tint: (p, m) => { const e = Math.hypot(p.x, p.z) / q; m.lerp(m.clone().set(e > 0.93 ? '#ffe9b0' : '#a85a1e'), e > 0.93 ? 0.6 : 0.34); } }); }
    S.blob(r * 0.62, 0.035, '#8a3d12', { y: 0, wobble: 0.22, seed: 4, rough: 0.1 }); for (const a of [0.7, 2.6, 4.4]) S.cap(r * 0.075, h * (0.3 + wob(a) * 0.25), '#8a3d12', { x: Math.sin(a) * r * 0.985, z: Math.cos(a) * r * 0.985, y: -h * 0.3, seg: 8, rough: 0.1 }); for (const a of [0.7, 2.6, 4.4]) S.blob(r * 0.32, 0.033, '#8a3d12', { x: Math.sin(a) * r * 0.69, z: Math.cos(a) * r * 0.69, sx: 0.42, y: 0, ry: a, wobble: 0.04, seg: 14, rough: 0.1 });
    S.box(r * 0.34, 0.16, r * 0.34, 'butter', { y: 0.1, ry: 0.4, round: 0.05, seg: 2, rough: 0.3 }); S.lathe([[r * 1.25, -h - 0.02], [r * 1.22, -h + 0.05], [r * 0.7, -h - 0.12], [r * 0.5, -h - Math.min(0.3, stem)], [0, -h - Math.min(0.3, stem)]].reverse() as [number, number][], C, { seg: n, rough: 0.3 });
  } else if (skin === 'jelly') {
    const c = color ?? 'plum', f = Math.max(8, Math.round(r * 5)); S.lathe([[r * 1.0, -h], [r * 1.02, -h * 0.75], [r * 0.96, -h * 0.35], [r * 0.88, -h * 0.08], [r * 0.78, 0], [r * 0.5, 0], [r * 0.42, -0.02], [0, -0.02]], c, { seg: f * 4, rough: 0.08, mod: (a, q) => 1 - (q > r * 0.7 ? 0.05 : 0) * (1 - Math.abs(Math.cos((a * f) / 2)) ** 0.6), tint: (p, q) => { q.lerp(q.clone().set('#fff1d0'), cl(0.14 + p.y / h, 0, 0.14)); } }); S.ring(r * 0.6, 0.05, tone(c, 0.4), { y: -0.02, seg: n, rough: 0.08 });
    S.cyl(r * 1.18, r * 1.05, 0.1, C, { y: -h - 0.04, seg: n, rough: 0.3 });
  } else S.cyl(r, r, h, color ?? 'tomato', { y: -h / 2, seg: n });
  return S.geo();
}

/** Toaster plate, origin = centre of the top face. dir = horizontal launch direction, zero for straight up. */
export function launcherGeo(w: number, h: number, d: number, dir: [number, number], color?: string): BufferGeometry {
  const S = new Sculpt(), c = color ?? 'butter', b = 0.22, n = Math.max(2, Math.round(d / 0.75)); S.box(w - 0.1, h * 0.75, d - 0.1, 'soil', { y: -h * 0.6 });
  for (const s of [-1, 1]) { S.box(w, h, b, c, { y: -h / 2, z: s * (d / 2 - b / 2), round: 0.08, rough: 0.35 }); S.box(b, h, d, c, { y: -h / 2, x: s * (w / 2 - b / 2), round: 0.08, rough: 0.35 }); } for (let i = 0; i < n; i++) S.box(w - b * 1.6, 0.12, 0.2, STEEL, { y: -0.06, z: ((i + 0.5) / n - 0.5) * (d - b * 2), round: 0.05, rough: 0.3 });
  const m = Math.min(w, d) * 0.32, a = Math.atan2(dir[0], dir[1]), up = !dir[0] && !dir[1], A = new Sculpt(); for (let i = 0; i < 2; i++) for (const s of [-1, 1]) A.box(m * 0.95, 0.03, m * 0.24, 'leaf', { x: s * m * 0.3, z: (i - 0.5) * m * 0.75 - m * 0.05, ry: s * 0.75, y: 0.008 });
  if (up) S.ring(m * 0.7, 0.04, 'leaf', { y: 0, seg: 20 }).ring(m * 0.35, 0.04, 'leaf', { y: 0, seg: 16 }); else S.add(A, { ry: a }); return S.geo();
}
/** Heating wires between the bars. White here; the instance tint heats them up. */
export function elementGeo(w: number, d: number): BufferGeometry { const S = new Sculpt(), b = 0.22, n = Math.max(2, Math.round(d / 0.75)); for (let i = 0; i <= n; i++) { const z = (i / n - 0.5) * (d - b * 2.4), k = Math.max(4, Math.round(w / 0.4)); S.box(w - b * 2, 0.07, 0.26, '#ffffff', { y: -0.1, z, glow: 4 }); for (let j = 0; j < k; j++) S.box(0.09, 0.12, 0.3, '#ffffff', { y: -0.1, z, x: ((j + 0.5) / k - 0.5) * (w - b * 2.4), glow: 4 }); } return S.geo(); }
/** Toaster body the plate sits in, origin = centre of the resting plate top. Purely visual, kept below the plate. */
export function toasterGeo(w: number, h: number, d: number, color = 'pond'): BufferGeometry { const S = new Sculpt(), H = h + 1.1; S.box(w + 0.7, H, d + 0.7, color, { y: -H / 2 - 0.38, round: 0.28, seg: 2, rough: 0.25 }); S.box(w + 0.74, 0.16, d + 0.74, STEEL, { y: -H * 0.75 - 0.38, rough: 0.3, round: 0.05 }); S.box(0.5, 0.2, 0.3, 'soil', { x: w * 0.25, y: -H * 0.5 - 0.38, z: d / 2 + 0.45, round: 0.06 }); S.ball(0.2, 'honey', { x: -w * 0.25, y: -H * 0.5 - 0.38, z: d / 2 + 0.38, sz: 0.6, rough: 0.3 }); return S.geo(); }

export type SinkerSkin = 'lily' | 'cracker' | 'plain';
/** Cylinder centred on the origin. */
export function sinkerGeo(skin: SinkerSkin, r: number, h: number, color?: string): BufferGeometry {
  const S = new Sculpt(), n = segs(r), t = h / 2, T = t + 0.012;
  if (skin === 'lily') {
    const c = color ?? 'leaf', dark = tone(c, -0.28), light = tone(c, 0.28), notch = (a: number, q: number) => { const e = Math.min(a, TAU - a); return q > r * 0.35 && e < 0.2 ? 0.62 + 0.3 * (e / 0.2) : 1; };
    S.lathe([[r * 0.55, -t], [r * 0.93, -t * 0.4], [r * 1.0, t * 0.75], [r, t + 0.05], [r * 0.955, t + 0.05], [r * 0.93, t], [r * 0.6, t], [r * 0.3, t], [0, t]], c, { seg: Math.max(31, n), mod: notch, rough: 0.5, tint: (p, q) => { const e = Math.hypot(p.x, p.z) / r; if (e > 0.945 && p.y > 0) q.set(light); else if (p.y < t - 0.01) q.set(dark); } });
    for (let i = 1; i < 10; i++) { const a = (i / 10) * TAU, l = r * 0.84; S.box(0.07, 0.014, l, light, { x: Math.sin(a) * l * 0.54, z: Math.cos(a) * l * 0.54, y: T - 0.004, ry: a }); for (const s of [-1, 1]) S.box(0.05, 0.012, r * 0.24, light, { x: Math.sin(a + s * 0.12) * r * 0.72, z: Math.cos(a + s * 0.12) * r * 0.72, y: T - 0.005, ry: a + s * 0.62 }); } S.dot(r * 0.08, light, { y: T + 0.004, seg: 12 });
    const F = new Sculpt(), k = cl(r * 0.3, 0.35, 0.75); for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 8; i++) F.leaf(k * (1 - ring * 0.2), k * 0.42, -0.5, ring ? C : 'turnip', { ry: (i / 8) * TAU + ring * 0.39, rx: 1.05 - ring * 0.5, seg: 3, blunt: 0.6 }); F.ball(k * 0.24, 'honey', { y: k * 0.12, seg: 9 }); S.add(F, { x: Math.sin(0.55) * r * 0.86, z: Math.cos(0.55) * r * 0.86, y: t }); S.tube([[0, -t, 0], [0.15, -t - 1, 0.1], [-0.1, -t - 2.4, 0]], 0.09, 'moss', { rad: 5 });
  } else if (skin === 'cracker') { const c = color && color !== 'leaf' ? color : 'honey', f = Math.max(10, Math.round(r * 9)); S.lathe([[r * 0.94, -t], [r, -t * 0.3], [r, t * 0.5], [r * 0.95, t], [r * 0.8, t], [0, t]], tone(c, 0.3), { seg: f * 3, rough: 0.85, mod: (a, q) => 1 - (q > r * 0.9 ? 0.03 : 0) * (1 + Math.cos(a * f)), tint: (p, q) => { const e = Math.hypot(p.x, p.z) / r; if (e > 0.9) q.multiplyScalar(0.62); } }); holes(S, r * 0.72, r * 0.72, T, true); S.ring(r * 0.84, 0.03, tone(c, -0.2), { y: t - 0.01, seg: n }); }
  else S.cyl(r, r, h, color ?? 'leaf', { seg: n });
  return S.geo();
}
function holes(S: Sculpt, a: number, b: number, y: number, round = false) { const sp = cl(Math.min(a, b) * 0.75, 0.55, 1.1), nx = Math.max(1, Math.round((a * 2) / sp)), nz = Math.max(1, Math.round((b * 2) / sp)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = ((i + 0.5) / nx - 0.5) * a * 2, z = ((j + 0.5) / nz - 0.5) * b * 2; if (!round || Math.hypot(x, z) < a) S.dot(0.085, 'bark', { x, y, z, seg: 6 }); } }

export type CrumblerSkin = 'cracker' | 'biscuit' | 'plain';
/** Box centred on the origin. */
export function crumblerGeo(skin: CrumblerSkin, w: number, h: number, d: number, color?: string): BufferGeometry {
  const S = new Sculpt(), c = color ?? (skin === 'biscuit' ? 'bark' : 'honey'), t = h / 2, T = t + 0.01, e = Math.min(0.3, Math.min(w, d) * 0.12);
  if (skin === 'plain') return S.box(w, h, d, c, { round: 0.18, seg: 2 }).geo();
  S.box(w, h, d, tone(c, -0.18), { round: Math.min(0.12, h * 0.3), seg: 1, rough: 0.9 }); S.box(w - e * 1.4, 0.03, d - e * 1.4, tone(c, skin === 'biscuit' ? 0.08 : 0.32), { y: t, rough: 0.9 }); holes(S, w / 2 - e * 1.8, d / 2 - e * 1.8, T + 0.012);
  const bump = (len: number, f: (u: number, r: number) => void) => { const n = Math.max(3, Math.round(len / 0.55)), l = len / n; for (let i = 0; i < n; i++) f((i + 0.5) * l - len / 2, l * 0.46); };
  for (const s of [-1, 1]) { bump(w * 0.96, (u, q) => S.cyl(q, q, h * 0.72, tone(c, -0.1), { x: u, z: s * (d / 2 - q * 0.62), seg: 7, y: -h * 0.06, rough: 0.9 })); bump(d * 0.96, (u, q) => S.cyl(q, q, h * 0.72, tone(c, -0.1), { z: u, x: s * (w / 2 - q * 0.62), seg: 7, y: -h * 0.06, rough: 0.9 })); }
  if (skin === 'biscuit' && w > 1.8 && d > 1.2) S.text('SNAP', Math.min(d * 0.34, w * 0.22), tone(c, -0.35), { y: T + 0.01, rx: -HALF, depth: 0.03 }); return S.geo();
}
/** Jagged cracks over a w x d top, at y = 0. */
export function cracksGeo(w: number, d: number): BufferGeometry {
  const S = new Sculpt(), n = 7; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + wob(i) * 0.5, reach = Math.min(w / 2 / Math.max(0.01, Math.abs(Math.sin(a))), d / 2 / Math.max(0.01, Math.abs(Math.cos(a)))) * 0.95; let px = 0, pz = 0; for (let k = 1; k <= 4; k++) { const q = (k / 4) * reach, b = a + (wob(i * 7 + k) - 0.5) * 0.7 * (k < 4 ? 1 : 0.3), x = cl(Math.sin(b) * q, -w / 2 + 0.05, w / 2 - 0.05), z = cl(Math.cos(b) * q, -d / 2 + 0.05, d / 2 - 0.05), l = Math.hypot(x - px, z - pz); S.box(0.15 - k * 0.025, 0.02, l + 0.06, 'ink', { x: (x + px) / 2, z: (z + pz) / 2, ry: Math.atan2(x - px, z - pz) }); px = x; pz = z; } } return S.geo();
}

/** One chevron pointing toward +z, lying at y = 0, `w` wide. */
export function chevronGeo(w: number, color: string): BufferGeometry { const S = new Sculpt(), t = cl(w * 0.13, 0.2, 0.42), rise = Math.min(0.75, w * 0.24); for (const s of [-1, 1]) S.plate(s > 0 ? [[0, rise], [0, rise - t * 1.35], [w / 2, -t * 1.35], [w / 2, 0]] : [[0, rise - t * 1.35], [0, rise], [-w / 2, 0], [-w / 2, -t * 1.35]], 0.03, color, { rx: HALF, rough: 0.5 }); return S.geo(); }
/** Rails and end rollers for a belt slab, origin = centre of the top face, running along z. */
export function beltTrimGeo(w: number, h: number, L: number): BufferGeometry { const S = new Sculpt(), n = Math.max(2, Math.round(L / 2.4)); for (const s of [-1, 1]) { S.box(0.2, h + 0.1, L, 'oak', { x: s * (w / 2 - 0.06), y: -h / 2 + 0.01, grain: 'z', round: 0.05 }); for (let i = 0; i < n; i++) S.cyl(0.13, 0.13, 0.06, STEEL, { x: s * (w / 2 + 0.05), y: -h / 2, z: ((i + 0.5) / n - 0.5) * L, rz: HALF, rough: 0.3, seg: 8 }); S.cyl(h * 0.42, h * 0.42, w - 0.3, STEEL, { z: s * (L / 2 - h * 0.3), y: -h * 0.48, rz: HALF, rough: 0.3 }); } return S.geo(); }

/** See-saw plank, origin = centre of the top face. axis = the way it tips. */
export function tilterGeo(w: number, h: number, d: number, axis: 'x' | 'z', color?: string): BufferGeometry {
  const S = new Sculpt(), c = color ?? 'oak'; S.add(slabGeo('crate', w, h, d, c), { y: -h / 2 }); const e = Math.min(0.5, (axis === 'x' ? w : d) * 0.1); for (const s of [-1, 1]) { if (axis === 'x') S.box(e, 0.03, d * 0.96, 'leaf', { x: s * (w / 2 - e / 2 - 0.08), y: 0.012, rough: 0.6 }); else S.box(w * 0.96, 0.03, e, 'leaf', { z: s * (d / 2 - e / 2 - 0.08), y: 0.012, rough: 0.6 }); }
  if (axis === 'x') S.box(0.16, 0.03, d * 0.96, C, { y: 0.012 }); else S.box(w * 0.96, 0.03, 0.16, C, { y: 0.012 }); return S.geo();
}
/** Upturned flowerpot under a tilter, top at y = 0. */
export function pivotGeo(r: number, drop: number): BufferGeometry { return new Sculpt().lathe([[r * 1.35, -drop], [r * 1.35, -drop + r * 0.35], [r * 1.18, -drop + r * 0.35], [r * 0.8, -0.05], [r * 0.6, 0], [0, 0]], 'terracotta', { seg: 18, rough: 0.85 }).geo(0.2); }

export type GateSkin = 'picket' | 'cutlery' | 'plain';
/** Barrier standing on y = 0, w wide on x, h tall, d thick. Nothing pokes above h. */
export function gateGeo(skin: GateSkin, w: number, h: number, d: number, color?: string): BufferGeometry {
  const S = new Sculpt();
  if (skin === 'picket') { const c = color ?? 'leaf', n = Math.max(2, Math.round(w / 0.8)), p = w / n; for (const y of [0.24, 0.7]) S.box(w, Math.min(0.34, h * 0.16), d * 0.45, tone(c, -0.28), { y: h * y, grain: 'x' }); for (let i = 0; i < n; i++) { const q = p * 0.86, k = Math.min(0.42, h * 0.2); S.plate([[-q / 2, 0], [q / 2, 0], [q / 2, h - k], [0, h], [-q / 2, h - k]], d, i % 2 ? c : tone(c, 0.22), { x: (i + 0.5) * p - w / 2, grain: 'y' }); } }
  else if (skin === 'cutlery') {
    const c = color ?? 'leaf', n = Math.max(2, Math.round(w / 0.95)), p = w / n; S.box(w, h * 0.16, d, c, { y: h * 0.08, round: 0.06 }); S.box(w, 0.22, d * 0.6, c, { y: h * 0.5, round: 0.06 });
    for (let i = 0; i < n; i++) { const x = (i + 0.5) * p - w / 2, k = i % 3, q = p * 0.42, T = Math.min(d * 0.5, 0.2); S.box(q * 0.5, h * 0.66, T, STEEL, { x, y: h * 0.33, round: 0.05, rough: 0.25 }); if (k === 0) { S.box(q * 2, h * 0.08, T, STEEL, { x, y: h * 0.67, round: 0.04, rough: 0.25 }); for (let j = 0; j < 3; j++) S.box(q * 0.36, h * 0.3, T, STEEL, { x: x + (j - 1) * q * 0.8, y: h * 0.84, round: 0.04, rough: 0.25 }); } else if (k === 1) S.ball(q * 1.05, STEEL, { x, y: h * 0.82, sy: (h * 0.18) / (q * 1.05), sz: T / q, rough: 0.2, seg: 14 }); else S.plate([[x - q * 0.6, h * 0.6], [x + q * 0.7, h * 0.6], [x + q * 0.8, h * 0.85], [x + q * 0.2, h], [x - q * 0.6, h * 0.94]], T, STEEL, { rough: 0.22 }); }
  } else S.box(w, h, d, color ?? 'leaf', { y: h / 2, round: 0.18, seg: 2 });
  return S.geo();
}
/** Posts beside a gate and the slot it drops into. */
export function gateFrameGeo(w: number, h: number, d: number): BufferGeometry { const S = new Sculpt(); S.box(w, 0.03, d + 0.16, 'soil', { y: 0.012 }); for (const s of [-1, 1]) { S.box(0.42, h + 0.35, Math.max(0.42, d + 0.1), 'bark', { x: s * (w / 2 + 0.23), y: (h + 0.35) / 2, round: 0.06, grain: 'y' }); S.ball(0.28, 'honey', { x: s * (w / 2 + 0.23), y: h + 0.5, rough: 0.35, seg: 10 }); } return S.geo(0.2); }

export type BumperSkin = 'radish' | 'jelly' | 'plain';
/** Standing on y = 0. */
export function bumperGeo(skin: BumperSkin, r: number, h: number, color?: string): BufferGeometry {
  const S = new Sculpt(), n = segs(r); if (skin === 'radish') { radishInto(S, r, h, color ?? 'radish'); S.dashes(r * 1.03, h * 0.2, 12, C, R, { y: h * 0.5 }); }
  else if (skin === 'jelly') { const f = Math.max(8, Math.round(r * 7)), c = color ?? 'radish'; S.lathe([[r * 1.0, 0], [r, h * 0.3], [r * 0.95, h * 0.72], [r * 0.82, h * 0.95], [r * 0.5, h], [0, h]], c, { seg: f * 4, rough: 0.08, mod: (a, q) => 1 - (q > r * 0.7 ? 0.05 : 0) * (1 - Math.abs(Math.cos((a * f) / 2)) ** 0.6) }); S.dashes(r * 1.02, h * 0.16, 12, C, R, { y: h * 0.42 }); S.ball(r * 0.22, R, { y: h + r * 0.14, rough: 0.2, seg: 10 }); }
  else { S.lathe([[r * 0.96, 0], [r, 0.06], [r, h - 0.08], [r * 0.92, h], [0, h]], color ?? 'radish', { seg: n, rough: 0.5 }); S.dashes(r * 1.015, h * 0.2, 12, R, C, { y: h * 0.5 }); } return S.geo(0.15);
}
/** Centred on the origin like the collider: half of the 0.12 thickness shows above the floor. */
export function puddleGeo(kind: 'jam' | 'butter', r: number, seed: number): BufferGeometry {
  const S = new Sculpt(), c = kind; S.blob(r, 0.1, c, { y: -0.04, wobble: 0.13, seed, seg: 40, rough: kind === 'jam' ? 0.08 : 0.16 });
  for (let i = 0; i < 4; i++) { const a = wob(seed + i * 2) * TAU, k = r * (0.07 + wob(seed + i) * 0.07); S.blob(k, 0.07, c, { x: Math.sin(a) * r * 1.13, z: Math.cos(a) * r * 1.13, y: -0.02, seed: seed + i, seg: 12, rough: 0.1 }); }
  if (kind === 'jam') { S.blob(r * 0.62, 0.02, tone('jam', -0.3), { y: 0.055, wobble: 0.3, seed: seed + 5, seg: 26, rough: 0.08 }); for (let i = 0; i < 7; i++) { const a = wob(seed + i * 3) * TAU, d = r * (0.2 + wob(seed + i * 5) * 0.55); S.ball(r * 0.07 + 0.05, 'beet', { x: Math.sin(a) * d, z: Math.cos(a) * d, y: 0.05, sy: 0.5, seg: 8, rough: 0.12 }); } }
  else { S.blob(r * 0.6, 0.02, tone('butter', 0.45), { y: 0.055, wobble: 0.3, seed: seed + 5, seg: 26, rough: 0.12 }); const a = wob(seed) * TAU; S.box(r * 0.3, 0.14, r * 0.24, tone('butter', 0.2), { x: Math.sin(a) * r * 0.35, z: Math.cos(a) * r * 0.35, y: 0.09, ry: a, round: 0.05, seg: 2, rough: 0.3 }); }
  return S.geo();
}

/** Finish gateway across x, w wide between the posts, standing on y = 0. */
export function finishGeo(w: number): BufferGeometry {
  const S = new Sculpt(), H = 6.2, x0 = w / 2 + 0.7, n = Math.max(6, Math.round(w / 0.9)), t = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) S.box(t, 0.03, 0.8, (i + j) % 2 ? 'soil' : C, { x: (i + 0.5) * t - w / 2, z: (j - 0.5) * 0.8, y: 0.015, rough: 0.8 });
  for (const s of [-1, 1]) {
    S.lathe([[0.8, 0], [1.02, 1.0], [1.18, 1.0], [1.2, 1.42], [1.04, 1.42], [1.0, 1.2]], 'terracotta', { x: s * x0, seg: 18, rough: 0.85 }); S.cyl(1.0, 1.0, 0.05, 'soil', { x: s * x0, y: 1.22, seg: 16 }); S.bands(0.24, 1.2, H + 0.5, 11, 'leaf', C, { x: s * x0, seg: 12 }); S.ball(0.42, 'honey', { x: s * x0, y: H + 0.75, rough: 0.3 });
    for (let i = 0; i < 6; i++) S.leaf(1.0 + wob(i) * 0.4, 0.5, 0.9, i % 2 ? 'leaf' : 'moss', { x: s * x0 + Math.sin(i * 1.05) * 0.4, z: Math.cos(i * 1.05) * 0.4, y: 1.2, ry: i * 1.05, rx: 0.45, seg: 3 });
  }
  const bw = w + 0.9, bh = 1.7, size = Math.min(1.05, bw * 0.12); S.box(bw, bh, 0.2, 'leaf', { y: H - 0.4, round: 0.09, seg: 1, rough: 0.8 }); S.box(bw - 0.3, bh - 0.3, 0.26, C, { y: H - 0.4, round: 0.05, rough: 0.8 }); S.text('FINISH', size, 'soil', { y: H - 0.4, z: 0.15, depth: 0.08, thick: size * 0.19 }); S.text('FINISH', size, 'soil', { y: H - 0.4, z: -0.15, ry: Math.PI, depth: 0.08, thick: size * 0.19 });
  const k = Math.max(7, Math.round(w / 0.95) | 1), cs = ['honey', 'leaf', C, 'pond']; for (let i = 0; i < k; i++) { const u = (i + 0.5) / k; S.plate([[-0.4, 0], [0, -0.85], [0.4, 0]], 0.05, cs[i % 4], { x: (u - 0.5) * bw, y: H - 1.24, z: 0.02, rx: (wob(i) - 0.5) * 0.3 }); }
  for (const s of [-1, 1]) if (size * 6 < bw - 2.6) carrotMark(S, s * (size * 2.75 + 0.6), H - 0.4, 0.16); return S.geo(0.12);
}
function carrotMark(S: Sculpt, x: number, y: number, z: number) { S.plate([[-0.24, 0.2], [0, -0.62], [0.24, 0.2], [0.12, 0.3], [-0.12, 0.3]], 0.08, 'carrot', { x, y, z }); for (const s of [-1, 0, 1]) S.leaf(0.42, 0.17, 0.05, 'leaf', { x, y: y + 0.28, z, rz: s * 0.55, seg: 3 }); }
/** Cane pair with a painted line between; pennants are separate so they can sway. */
export function checkpointGeo(w: number): BufferGeometry { const S = new Sculpt(), n = Math.max(3, Math.round(w / 1.1)), t = w / n; for (let i = 0; i < n; i++) S.box(t * 0.62, 0.025, 0.3, i % 2 ? 'honey' : C, { x: (i + 0.5) * t - w / 2, y: 0.013 }); for (const s of [-1, 1]) { S.cyl(0.11, 0.13, 4.4, 'oak', { x: s * (w / 2 + 0.3), y: 2.2, seg: 9, grain: 'y' }); for (const y of [0.9, 1.9, 2.9]) S.cyl(0.15, 0.15, 0.07, 'bark', { x: s * (w / 2 + 0.3), y, seg: 9 }); S.ball(0.2, 'honey', { x: s * (w / 2 + 0.3), y: 4.45, rough: 0.35, seg: 10 }); S.lathe([[0.55, 0], [0.35, 0.2], [0.12, 0.28]], 'soil', { x: s * (w / 2 + 0.3), seg: 10 }); } return S.geo(); }
/** Pennant hanging off a pole at the origin, flying toward +x, with a leaf badge. */
export function pennantGeo(): BufferGeometry { const S = new Sculpt(); S.plate([[0, 0.55], [0, -0.55], [1.7, 0]], 0.06, 'honey', { rough: 0.95 }); for (const z of [0.05, -0.05]) S.leaf(0.62, 0.36, 0, 'moss', { x: 0.28, z, rz: -HALF, seg: 3 }); return S.geo(); }

/** Growing "about to land" patch: soft fill with a bright rim, RGBA vertex colours, centred at y = 0. */
export function warnGeo(w: number, d: number): BufferGeometry {
  const pos: number[] = [], colr: number[] = [], hw = w / 2, hd = d / 2, t = Math.min(0.2, hw * 0.3, hd * 0.3), rim = new Color('#ff3b1f'), fill = new Color('#a01608');
  const quad = (x0: number, z0: number, x1: number, z1: number, c: Color, a: number) => { pos.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0); for (let i = 0; i < 6; i++) colr.push(c.r, c.g, c.b, a); };
  quad(-hw + t, -hd + t, hw - t, hd - t, fill, 0.42); quad(-hw, -hd, hw, -hd + t, rim, 0.95); quad(-hw, hd - t, hw, hd, rim, 0.95); quad(-hw, -hd + t, -hw + t, hd - t, rim, 0.95); quad(hw - t, -hd + t, hw, hd - t, rim, 0.95);
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('color', new Float32BufferAttribute(colr, 4)); g.computeVertexNormals(); return g;
}
export const WARN = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
