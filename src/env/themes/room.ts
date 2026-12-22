import type { C } from '../batch';
import type { Kit } from '../kit';
import { curtain, jar, mug, pan } from '../props';
import { blend, farGlow, farWindow } from './common';

export interface Room {
  half: [number, number]; floor: number; ceil: number; wall: C; panel: C; trim: C; boards: [C, C]; ceiling?: C;
  /** window look */ sky?: C; low?: C; power?: number; curtain?: C;
}
/** Room shell around the origin. Walls: right +x and left -x have windows, back wall (+z) has a dresser, front (-z) a range with a hood. */
export function shell(k: Kit, r: Room) {
  const m = k.far.matte, [X, Z] = r.half, H = r.ceil - r.floor, F = r.floor;
  for (let i = 0; i < 26; i++) m.box((X * 2) / 26 - 1, 2, Z * 2, blend(r.boards[0], r.boards[1], (i * 0.618) % 1), { x: ((i + 0.5) / 26 - 0.5) * X * 2, y: F - 2 });
  m.box(X * 2, 2, Z * 2, r.ceiling ?? '#fff6e6', { y: r.ceil }); for (let i = -3; i <= 3; i++) m.box(X * 2, 9, 9, blend(r.trim, '#8f5a34', 0.75), { y: r.ceil - 9, z: (i * Z) / 3.6 });
  for (const s of [-1, 1]) { m.box(4, H, Z * 2, r.wall, { x: s * X, y: F }); m.box(8, H * 0.34, Z * 2, r.panel, { x: s * (X - 1), y: F }); m.box(11, 4, Z * 2, r.trim, { x: s * (X - 2), y: F + H * 0.34 }); m.box(X * 2, H, 4, r.wall, { z: s * Z, y: F }); m.box(X * 2, H * 0.34, 8, r.panel, { z: s * (Z - 1), y: F }); m.box(X * 2, 4, 11, r.trim, { z: s * (Z - 2), y: F + H * 0.34 }); }
}
export function windows(k: Kit, r: Room, o: { side: 'x' | '-x' | 'z' | '-z'; at: number[]; w: number; h: number; y: number }) {
  const [X, Z] = r.half, ry = { x: -Math.PI / 2, '-x': Math.PI / 2, z: Math.PI, '-z': 0 }[o.side];
  for (const a of o.at) { const t = { x: o.side === 'x' ? X - 5 : o.side === '-x' ? -X + 5 : a, z: o.side === 'z' ? Z - 5 : o.side === '-z' ? -Z + 5 : a, y: o.y, ry }; farWindow(k, o.w, o.h, t, { sky: r.sky, low: r.low, power: r.power, frame: r.trim }); if (r.curtain) k.far.matte.in(t, () => { for (const s of [-1, 1]) curtain(k.far.matte, o.w * 0.34, o.h * 1.2, r.curtain!, { x: s * o.w * 0.66, y: -o.h * 0.1, z: 7 }, 5); k.far.matte.cyl(1.6, 1.6, o.w * 1.9, '#8f5a34', { x: o.w * 0.95, y: o.h * 1.11, z: 8, rz: Math.PI / 2 }, { seg: 8 }); }); }
}
export function dresser(k: Kit, x: number, y: number, z: number, ry: number, c: C) {
  const m = k.far.matte, g = k.far.gloss, cs = ['#fffaf0', '#7fb8c4', '#ffd166', '#e4572e', '#fffaf0', '#8fbf6a'];
  k.far.in({ x, y, z, ry }, () => { m.box(130, 62, 34, c, {}, { ao: 0.25 }); for (let i = 0; i < 4; i++) { m.box(28, 34, 2, blend(c, '#ffffff', 0.18), { x: (i - 1.5) * 31, y: 6, z: 17 }); g.ball(1.8, '#d9a441', { x: (i - 1.5) * 31 + 9, y: 24, z: 20 }, { seg: 8 }); m.box(28, 12, 2, blend(c, '#ffffff', 0.18), { x: (i - 1.5) * 31, y: 45, z: 17 }); }
    m.box(136, 4, 38, '#c98d53', { y: 62 }); m.box(130, 84, 5, blend(c, '#000000', 0.12), { y: 66, z: -14 }); for (const y1 of [92, 120]) m.box(130, 3, 20, c, { y: y1, z: -4 }); m.box(138, 6, 26, c, { y: 150, z: -2 }); for (const s of [-1, 1]) m.box(4, 86, 22, c, { x: s * 65, y: 66, z: -4 });
    for (const y1 of [66, 95, 123]) for (let i = 0; i < 8; i++) { const px = (i - 3.5) * 15.5; if ((i + y1) % 3) g.cyl(9, 10, 1.4, cs[(i + y1) % 6], { x: px, y: y1 + 10, z: -8, rx: Math.PI / 2 - 0.15 }, { seg: 20 }); else k.far.in({ x: px, y: y1, z: 0 }, () => mug(k.far, 5, cs[(i * 5) % 6], '#fff1d0')); } });
}
export function pendant(k: Kit, x: number, y: number, z: number, c: C, power: number, top: number) { k.far.matte.cyl(0.6, 0.6, top - y, '#3a2a22', { x, y, z }, { seg: 6 }); k.far.metal.lathe([[15, 0], [14, 3], [8, 11], [3, 15], [0, 16]], c, { x, y, z }, { seg: 24 }); farGlow(k, 17, 17, '#ffe2a0', power, { x, y: y - 0.5, z, rx: Math.PI / 2 }); k.far.glow.ball(6, '#ffffff', { x, y: y - 1, z }, { seg: 10 }); }
export function panRail(k: Kit, x: number, y: number, z: number, ry: number, n: number) { k.far.in({ x, y, z, ry }, () => { k.far.metal.cyl(1, 1, n * 26, '#c98d53', { x: n * 13, rz: Math.PI / 2 }, { seg: 8 }); for (let i = 0; i < n; i++) k.far.in({ x: (i - (n - 1) / 2) * 24 }, () => pan(k.far, 9 + (i % 3) * 1.6, ['#d9793f', '#e08a4a', '#c8693a'][i % 3])); }); }
export function shelfJars(k: Kit, x: number, y: number, z: number, ry: number, n: number) { const cs = ['#e4572e', '#ffd166', '#8fbf6a', '#f3dfb4', '#a3214f', '#c98d53']; k.far.in({ x, y, z, ry }, () => { k.far.matte.box(n * 18 + 8, 4, 22, '#a8713f', { y: -4 }); for (let i = 0; i < n; i++) k.far.in({ x: (i - (n - 1) / 2) * 18 }, () => jar(k.far, 6.4, 17 + (i % 3) * 5, cs[(i * 5) % 6], i % 2 ? '#8f5a34' : '#d8413a', i % 3 ? undefined : '#fff1d0')); }); }
export function plant(k: Kit, x: number, y: number, z: number, s: number, pot: C = '#d0673f') { k.far.in({ x, y, z, s }, () => { k.far.matte.cyl(6, 8, 12, pot, {}, { seg: 16 }); for (let i = 0; i < 16; i++) k.far.leaf.leaf(20 + (i % 4) * 4, 7, '#3f8f3a', { y: 11, ry: i * 2.4, rx: -1.1 + (i % 5) * 0.22 }, { bend: 1.3, tipC: '#9fd05a', cup: 0.3 }); }); }
