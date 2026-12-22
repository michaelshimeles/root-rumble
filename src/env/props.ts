import { blend, type Batch, type C, type Finishes, type P3, type T } from './batch';
import type { Kit } from './kit';

/** Giant everyday things. Every prop stands on y = 0 at its own origin. Sizes are game metres (a rootling is 1.4 tall). */

export function sunflower(b: Batch, h = 40, o: { petal?: C; face?: number; tilt?: number } = {}) {
  const r = h * 0.17, petal = o.petal ?? '#ffc021', face = o.face ?? 0;
  b.tube([[0, 0, 0], [h * 0.02, h * 0.35, 0], [-h * 0.01, h * 0.7, 0], [0, h * 0.95, h * 0.03]], h * 0.02, h * 0.013, '#4f8a2c', {}, { to: '#7fb53c', seg: 10, sides: 7 });
  for (let i = 0; i < 5; i++) b.leaf(h * 0.26, h * 0.15, '#3f8a33', { y: h * (0.16 + i * 0.14), ry: i * 2.3 + 0.5, rx: -0.45 }, { bend: 1.2, cup: 0.35, tipC: '#8cc84a', seg: 5 });
  b.in({ y: h * 0.95, z: h * 0.03, ry: face, rx: (o.tilt ?? 0.15) + Math.PI / 2 }, () => {
    b.ball(r * 0.58, '#4a9138', { sy: 0.35, y: -r * 0.12 }, { seg: 10 });
    for (let i = 0; i < 16; i++) b.leaf(r * 1.0, r * 0.42, blend(petal, '#f08a10', 0.35), { ry: (i / 16) * Math.PI * 2, y: 0 }, { bend: 0.1, cup: 0.2, tipC: petal, seg: 3 });
    for (let i = 0; i < 14; i++) b.leaf(r * 0.82, r * 0.38, '#f59a12', { ry: (i / 14) * Math.PI * 2 + 0.2, y: r * 0.09, rx: -0.22 }, { bend: 0.15, cup: 0.2, tipC: '#ffd84f', seg: 3 });
    b.ball(r * 0.52, '#7a4a1c', { sy: 0.42, y: r * 0.05 }, { seg: 14, to: '#4a2a12' }); b.ring(r * 0.42, r * 0.09, '#a8661f', { y: r * 0.12 }, { seg: 16 });
  });
}
export function daisy(b: Batch, h: number, petal: C = '#fffaf0', eye: C = '#ffb52e') {
  const r = h * 0.24; b.tube([[0, 0, 0], [h * 0.05, h * 0.5, 0], [0, h, 0]], h * 0.022, h * 0.016, '#4f8a2c', {}, { to: '#8fc14c', seg: 5, sides: 5 });
  b.leaf(h * 0.4, h * 0.12, '#4f9a38', { rx: -0.8, ry: 1 }, { bend: 1.1, tipC: '#8cc84a', seg: 4 }); b.leaf(h * 0.34, h * 0.12, '#4f9a38', { rx: -0.7, ry: 4 }, { bend: 1.1, tipC: '#8cc84a', seg: 4 });
  b.in({ y: h, rx: 0.5 }, () => { for (let i = 0; i < 11; i++) b.leaf(r, r * 0.5, blend(petal, '#e8a0b0', 0.25), { ry: (i / 11) * Math.PI * 2, rx: -0.15 }, { bend: 0.35, tipC: petal, seg: 3 }); b.ball(r * 0.34, eye, { sy: 0.6, y: r * 0.05 }, { seg: 8, to: '#ffd866' }); });
}
export function tulip(b: Batch, h: number, c: C) {
  const r = h * 0.13; b.tube([[0, 0, 0], [h * 0.03, h * 0.5, 0], [0, h * 0.86, 0]], h * 0.022, h * 0.018, '#4f8a2c', {}, { to: '#8fc14c', seg: 5, sides: 5 });
  for (const a of [0.4, 2.6, 4.4]) b.leaf(h * 0.7, h * 0.13, '#3f8a45', { rx: -1.25, ry: a }, { bend: 0.8, tipC: '#8cc25a', seg: 5, cup: 0.5 });
  b.in({ y: h * 0.84 }, () => { b.ball(r * 0.85, c, { y: r * 0.7, sy: 1.1 }, { seg: 9, ao: 0.4 }); for (let i = 0; i < 6; i++) b.leaf(r * 2.4, r * 1.5, blend(c, '#5a1530', 0.18), { ry: (i / 6) * Math.PI * 2, rx: -1.25 + (i % 2) * 0.12, y: r * 0.05 }, { bend: -0.9, tipC: blend(c, '#ffffff', 0.18), cup: 0.4, seg: 4 }); });
}
/** A clump of broad blades. */
export function tuft(b: Batch, h: number, n: number, seed = 1, lo: C = '#2f7a33', hi: C = '#a6d352') {
  for (let i = 0; i < n; i++) { const a = i * 2.399 + seed, k = 0.6 + 0.4 * Math.abs(Math.sin(i * 7.1 + seed)), d = h * 0.13 * Math.sqrt(i); b.leaf(h * k, h * 0.085, lo, { x: Math.sin(a) * d, z: Math.cos(a) * d, ry: a, rx: -1.42 + (i / n) * 0.42 }, { bend: 0.5 + (i / n) * 0.5, tip: 0.55, cup: 0.4, tipC: hi, seg: 4 }); }
}
export function flowerpot(s: Finishes, r: number, c: C = '#c8623a') {
  const d = blend(c, '#5a2515', 0.45); s.matte.lathe([[0, 0], [r * 0.68, 0], [r * 0.72, r * 0.05], [r * 0.95, r * 1.45], [r * 1.08, r * 1.47], [r * 1.12, r * 1.52], [r * 1.12, r * 1.9], [r * 1.07, r * 1.96], [r * 0.98, r * 1.94], [r * 0.93, r * 1.7]], d, {}, { to: blend(c, '#ffb27a', 0.25) });
  s.matte.cyl(r * 0.95, r * 0.95, r * 0.1, '#4a2c1b', { y: r * 1.66 });
}
export function mug(s: Finishes, r: number, c: C, stripe: C, liquid: C = '#6b3417') {
  s.gloss.lathe([[0, 0], [r * 0.86, 0], [r * 0.97, r * 0.08], [r, r * 0.25], [r, r * 0.8]], c, {}, { ao: 0.35, seg: 40 }); s.gloss.lathe([[r, r * 0.8], [r * 1.012, r * 0.82], [r * 1.012, r * 1.35], [r, r * 1.37]], stripe, {}, { seg: 40 });
  s.gloss.lathe([[r, r * 1.37], [r, r * 2], [r * 0.97, r * 2.06], [r * 0.92, r * 2.04], [r * 0.9, r * 1.9], [r * 0.9, r * 1.5]], c, {}, { seg: 40 }); s.gloss.cyl(r * 0.91, r * 0.91, 0.1, liquid, { y: r * 1.78 }, { seg: 32 });
  s.gloss.ring(r * 0.55, r * 0.13, c, { x: r * 1.02, y: r * 1.05, rx: Math.PI / 2, sz: 1.15 }, { seg: 24 });
}
export function jar(s: Finishes, r: number, h: number, fill: C, lid: C, label?: C) {
  s.gloss.lathe([[0, 0], [r * 0.9, 0], [r, r * 0.12], [r, h * 0.76], [r * 0.82, h * 0.86], [r * 0.82, h * 0.9]], fill, {}, { ao: 0.45, to: blend(fill, '#ffffff', 0.18), seg: 32 });
  s.matte.lathe([[r * 0.92, h * 0.88], [r * 0.95, h * 0.89], [r * 0.95, h * 1.02], [r * 0.88, h * 1.05], [0, h * 1.06]], lid, {}, { seg: 32 });
  if (label) s.matte.lathe([[r * 1.01, h * 0.2], [r * 1.02, h * 0.21], [r * 1.02, h * 0.6], [r * 1.01, h * 0.61]], label, {}, { seg: 32 });
}
export function milkBottle(s: Finishes, r: number, h: number) {
  s.gloss.lathe([[0, 0], [r * 0.9, 0], [r, r * 0.15], [r, h * 0.52], [r * 0.9, h * 0.62], [r * 0.52, h * 0.78], [r * 0.48, h * 0.84]], '#fffaf0', {}, { ao: 0.3, seg: 32 });
  s.gloss.lathe([[r * 0.48, h * 0.84], [r * 0.48, h * 0.93], [r * 0.58, h * 0.94], [r * 0.58, h * 0.965]], '#d4ecea', {}, { seg: 32 }); s.metal.lathe([[r * 0.62, h * 0.95], [r * 0.62, h * 0.99], [r * 0.5, h * 1.0], [0, h * 1.005]], '#d8413a', {}, { seg: 32 });
}
export function pan(s: Finishes, r: number, c: C = '#d9793f') { // hangs by its handle from the origin, facing +z
  s.metal.cyl(r, r * 0.96, r * 0.45, c, { y: -r * 2.9, z: 0, rx: Math.PI / 2 }, { seg: 32 }); s.metal.ring(r, r * 0.04, blend(c, '#ffffff', 0.35), { y: -r * 2.9, z: r * 0.45, rx: Math.PI / 2 }, { seg: 32 }); s.matte.cyl(r * 0.9, r * 0.9, 0.02, '#8a4a2a', { y: -r * 2.9, z: r * 0.46, rx: Math.PI / 2 }, { seg: 32 });
  s.matte.box(r * 0.2, r * 1.9, r * 0.12, '#3a2a22', { y: -r * 1.92, z: r * 0.2 }, { r: r * 0.05 }); s.metal.ring(r * 0.12, r * 0.03, '#e8c27a', { z: r * 0.2, rx: Math.PI / 2 }, { seg: 12 });
}
export function egg(s: Finishes, r: number, c: C = '#f0cfa8', t: T = {}) { s.gloss.lathe([[0, 0], [r * 0.5, r * 0.09], [r * 0.85, r * 0.4], [r, r * 0.95], [r * 0.93, r * 1.45], [r * 0.7, r * 1.95], [r * 0.38, r * 2.28], [0, r * 2.4]], c, t, { ao: 0.25, seg: 20 }); }
export function windmill(s: Finishes, h: number, wall: C, cap: C) { // tower only, sails are separate so they can turn
  const r = h * 0.2; s.matte.cyl(r, r * 0.62, h * 0.8, wall, {}, { seg: 12, ao: 0.25 }); s.matte.cyl(r * 1.02, r * 0.99, h * 0.05, '#8f5a34', { y: h * 0.0 }, { seg: 12 }); s.matte.cyl(r * 0.92, r * 0.9, h * 0.025, '#8f5a34', { y: h * 0.36 }, { seg: 12 });
  s.matte.lathe([[r * 0.72, h * 0.8], [r * 0.76, h * 0.82], [r * 0.62, h * 0.93], [r * 0.3, h * 0.995], [0, h * 1.01]], cap, {}, { seg: 16 }); s.matte.cyl(r * 0.09, r * 0.09, r * 0.9, '#5d4030', { y: h * 0.87, z: r * 0.4, rx: Math.PI / 2 }, { seg: 8 });
  s.matte.box(r * 0.42, h * 0.13, r * 0.1, '#7a4a2a', { z: r * 0.96, rx: -0.1 }, { r: r * 0.04 }); for (const [y, a] of [[0.27, 0], [0.5, 0.5], [0.62, -0.4]]) s.matte.box(r * 0.26, h * 0.06, r * 0.08, '#4b6a78', { x: Math.sin(a) * r * 0.8, y: h * y, z: Math.cos(a) * r * (0.99 - y * 0.42), ry: a, rx: -0.1 }, { r: r * 0.03 });
}
export function sails(b: Batch, r: number, cloth: C) { // spins around z
  for (let i = 0; i < 4; i++) b.in({ rz: (i * Math.PI) / 2 }, () => { b.box(r * 0.035, r, r * 0.035, '#6b4a30'); b.box(r * 0.2, r * 0.78, r * 0.012, cloth, { x: r * 0.115, y: r * 0.2 }); for (let j = 0; j < 6; j++) b.box(r * 0.22, r * 0.014, r * 0.03, '#8a6a48', { x: r * 0.11, y: r * (0.2 + j * 0.155) }); b.box(r * 0.016, r * 0.78, r * 0.03, '#8a6a48', { x: r * 0.215, y: r * 0.2 }); });
  b.ball(r * 0.06, '#5a3a26', { z: r * 0.02 }, { seg: 10 });
}
export function roundTree(b: Batch, h: number, c: C, seed: number, trunk: C = '#6b4a34') {
  b.cyl(h * 0.045, h * 0.03, h * 0.45, trunk, {}, { seg: 7 }); const hi = blend(c, '#ffe08a', 0.4);
  for (let i = 0; i < 6; i++) { const a = i * 2.4 + seed, k = i ? 0.2 : 0; b.ball(h * (i ? 0.2 : 0.29), blend(c, '#1f3f3a', 0.25), { x: Math.sin(a) * h * k, z: Math.cos(a) * h * k, y: h * (0.6 + (i ? 0.12 * Math.sin(i * 1.9 + seed) : 0.06)), sy: 0.9 }, { seg: 10, to: hi }); }
}
export function pine(b: Batch, h: number, c: C) { b.cyl(h * 0.03, h * 0.03, h * 0.2, '#5d4030', {}, { seg: 6 }); for (let i = 0; i < 4; i++) b.cyl(h * (0.24 - i * 0.05), h * 0.02, h * 0.34, blend(c, '#122', 0.25), { y: h * (0.12 + i * 0.19) }, { seg: 9, to: blend(c, '#ffe08a', 0.25) }); }
export function mushroom(b: Batch, h: number, c: C) {
  b.lathe([[h * 0.17, 0], [h * 0.13, h * 0.2], [h * 0.11, h * 0.6]], '#f3e3c4', {}, { ao: 0.35, seg: 14 }); b.lathe([[h * 0.1, h * 0.56], [h * 0.42, h * 0.54], [h * 0.47, h * 0.6], [h * 0.42, h * 0.76], [h * 0.26, h * 0.92], [0, h]], c, {}, { ao: 0.3, seg: 20 });
  for (let i = 0; i < 7; i++) { const a = i * 2.4, k = 0.2 + 0.13 * (i % 3); b.ball(h * (0.05 + 0.02 * (i % 2)), '#fff3dc', { x: Math.sin(a) * h * k, z: Math.cos(a) * h * k, y: h * (0.985 - k * k * 1.75), sy: 0.35, rx: k * Math.cos(a) * 2, rz: -k * Math.sin(a) * 2 }, { seg: 7 }); }
}
export function snail(s: Finishes, l: number, shell: C) {
  s.gloss.tube([[0, l * 0.06, l * 0.55], [0, l * 0.09, 0], [0, l * 0.1, -l * 0.3], [0, l * 0.32, -l * 0.46], [0, l * 0.42, -l * 0.56]], l * 0.05, l * 0.1, '#d9b98a', {}, { sides: 10, seg: 14 }); for (const x of [-1, 1]) { s.gloss.tube([[x * l * 0.04, l * 0.46, -l * 0.55], [x * l * 0.1, l * 0.62, -l * 0.62]], l * 0.018, l * 0.014, '#d9b98a', {}, { sides: 6 }); s.gloss.ball(l * 0.035, '#2b2118', { x: x * l * 0.1, y: l * 0.64, z: -l * 0.62 }, { seg: 8 }); }
  s.gloss.in({ y: l * 0.4, z: l * 0.08, rz: Math.PI / 2 }, () => { for (let i = 0; i < 4; i++) s.gloss.ring(l * (0.24 - i * 0.07), l * (0.115 - i * 0.012), blend(shell, '#fff1d0', i * 0.18), { y: 0, z: i * l * 0.01, sy: 1.5 }, { seg: 22 }); s.gloss.ball(l * 0.08, '#fff1d0', { sy: 2.2 }, { seg: 10 }); });
}
export function cloudCluster(out: T[], rng: Kit['rng'], x: number, y: number, z: number, s: number, n = 7) {
  out.push({ x, y: y + s * 0.18, z, sx: s * 0.62, sy: s * 0.5, sz: s * 0.55 }); for (let i = 1; i < n; i++) { const a = rng() * 6.28, d = s * rng.range(0.45, 0.95), r = s * rng.range(0.24, 0.44); out.push({ x: x + Math.sin(a) * d * 1.25, y: y + rng.range(-0.05, 0.12) * s, z: z + Math.cos(a) * d * 0.7, sx: r * 1.15, sy: r * 0.85, sz: r }); }
}
export function dragonfly(b: Batch, c: C) {
  b.tube([[0, 0, 1.6], [0, 0.05, 0.6], [0, 0, 0]], 0.05, 0.09, c, {}, { sides: 6 }); b.ball(0.2, c, { z: -0.15, sz: 1.3 }, { seg: 8 }); b.ball(0.17, '#1f3b3f', { z: -0.46, sx: 1.2 }, { seg: 8 });
  for (const s of [-1, 1]) { b.leaf(1.5, 0.36, '#dff6f2', { x: s * 0.08, y: 0.1, z: -0.2, ry: s * 1.4 }, { bend: 0, cup: 0, tipC: '#9fdcd6', seg: 3 }); b.leaf(1.3, 0.4, '#dff6f2', { x: s * 0.08, y: 0.1, z: 0.08, ry: s * 1.75 }, { bend: 0, cup: 0, tipC: '#9fdcd6', seg: 3 }); }
}
export function butterfly(b: Batch, c: C) {
  b.tube([[0, 0, 0.5], [0, 0, -0.4]], 0.05, 0.07, '#2b2118', {}, { sides: 5, seg: 3 }); for (const s of [-1, 1]) { b.leaf(1.1, 0.95, c, { x: s * 0.05, ry: s * 2.05 }, { bend: 0, cup: 0, tip: 1.5, tipC: blend(c, '#ffffff', 0.45), seg: 4 }); b.leaf(0.8, 0.75, c, { x: s * 0.05, z: 0.1, ry: s * 1.05 }, { bend: 0, cup: 0, tip: 1.4, tipC: '#fff1d0', seg: 4 }); }
}
export function bird(b: Batch, c: C) { b.ball(0.35, c, { sz: 2.2, sy: 0.8 }, { seg: 8 }); b.cyl(0.09, 0, 0.35, '#f2a516', { z: -0.75, rx: -Math.PI / 2 }, { seg: 5 }); for (const s of [-1, 1]) b.leaf(2.1, 0.75, c, { x: s * 0.15, ry: s * 1.62 }, { bend: 0.3, cup: 0, tip: 0.7, seg: 4 }); }
export function curtain(b: Batch, w: number, h: number, c: C, t: T, folds = 7) { b.in(t, () => { for (let i = 0; i < folds; i++) b.cyl(w / folds * 0.72, w / folds * 0.5, h, blend(c, '#5a3a3a', 0.12 * (i % 2)), { x: (i / (folds - 1) - 0.5) * w }, { seg: 8 }); }); }
export const arc = (n: number, r: number, f: (a: number, i: number) => void, from = 0, to = Math.PI * 2) => { for (let i = 0; i < n; i++) { const a = from + ((to - from) * i) / n; f(a, i); } };
export type { P3 };
