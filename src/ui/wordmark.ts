import { PAL } from '../art/palette';

type P = [number, number];
const f = (n: number) => +n.toFixed(1);
/** Fat tapered stroke along a spline: the building block of every vegetable letter. Width 0 at an end makes a root tip. */
export function taper(pts: P[], w: number[], steps = 9): string {
  const at = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))], S: [number, number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k <= steps; k++) {
    if (k === steps && i < pts.length - 2) continue; const t = k / steps, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const q = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
    S.push([q(0), q(1), (w[i] + (w[i + 1] - w[i]) * t) / 2]);
  }
  const L: string[] = [], R: string[] = [];
  S.forEach(([x, y, r], i) => { const p = S[Math.max(0, i - 1)], n = S[Math.min(S.length - 1, i + 1)], dx = n[0] - p[0], dy = n[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; L.push(`${f(x + nx * r)} ${f(y + ny * r)}`); R.unshift(`${f(x - nx * r)} ${f(y - ny * r)}`); });
  const e = S[S.length - 1], s = S[0]; return `M${L.join('L')}A${f(e[2])} ${f(e[2])} 0 0 0 ${R[0]}L${R.join('L')}A${f(s[2])} ${f(s[2])} 0 0 0 ${L[0]}Z`;
}

/** ring with a hole: outer and inner ellipse wound in opposite directions */
const ring = (rx: number, ry: number, w: number, cy = 60) => { const e = (x: number, y: number, d: 0 | 1) => `M${f(52 - x)} ${cy}A${x} ${y} 0 1 ${d} ${f(52 + x)} ${cy}A${x} ${y} 0 1 ${d} ${f(52 - x)} ${cy}Z`; return e(rx, ry, 0) + e(rx - w, ry - w, 1); };

interface Letter { x: number; y: number; r: number; fill: string; lite: string; parts: string[]; leaves?: [number, number, number, string][]; marks?: string; over?: string }
const frond = (x: number, y: number, a: number, c: string, s = 1) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})"><path d="M0 4C-15 -8 -15 -30 0 -48C15 -30 15 -8 0 4Z" fill="${c}"/><path d="M0 0V-30" stroke="${PAL.pine}" stroke-width="3" fill="none"/></g>`;
const lines = (d: string, c: string, w = 4) => `<path d="${d}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
const L = PAL.leaf, M = PAL.moss, S = PAL.sprout;

/** Letters live in a box about 100 wide, 0 (top) to 120 (baseline), y down. */
const ROW1: Letter[] = [
  { x: 0, y: 14, r: -7, fill: PAL.carrot, lite: PAL.honey, leaves: [[20, 6, -38, M], [26, 4, 26, L], [22, 2, -8, S]], // R, a carrot
    parts: [taper([[24, 16], [23, 60], [21, 100], [17, 132]], [42, 38, 26, 2]), taper([[26, 16], [62, 14], [82, 36], [62, 60], [28, 64]], [34, 34, 34, 33, 30]), taper([[50, 60], [74, 90], [96, 126]], [34, 29, 3])],
    marks: lines('M4 44h16M30 78h12M6 94h12M58 6h12M84 48h12M66 86h12M88 108h8', PAL.clay) },
  { x: 124, y: 6, r: 4, fill: PAL.radish, lite: PAL.white, leaves: [[50, 2, -44, L], [58, 2, 34, M], [54, -2, -6, L]], // O, a radish slice
    parts: [ring(56, 62, 37), taper([[52, 112], [54, 130], [49, 146]], [28, 14, 2])],
    over: `<path d="${ring(47, 53, 20)}" fill="${PAL.cream}"/>` + lines('M52 11v9M20 28l7 7M84 28l-7 7M8 60h9M87 60h9M20 92l7 -7M84 92l-7 -7M52 100v9', PAL.radish, 3.5) },
  { x: 250, y: 6, r: -4, fill: PAL.plum, lite: PAL.turnip, leaves: [[44, 0, -20, S], [58, 0, 18, L]], // O, a red onion ring
    parts: [ring(56, 60, 38)],
    over: `<path d="${ring(48, 52, 23)}" fill="${PAL.turnip}"/><path d="${ring(42, 46, 9)}" fill="${PAL.white}"/>` },
  { x: 372, y: 14, r: 7, fill: PAL.cream, lite: PAL.white, leaves: [[42, 4, -52, M], [58, 4, 50, M], [46, 0, -16, L], [54, 0, 20, L]], // T, a turnip
    parts: [taper([[2, 26], [50, 18], [98, 26]], [34, 44, 34]), taper([[50, 22], [51, 66], [50, 100], [55, 138]], [50, 42, 28, 2])],
    marks: `<path d="M-20 -10H120V38C96 50 82 40 66 50C52 58 40 46 26 48C10 50 0 42 -20 42Z" fill="${PAL.beet}"/>` + lines('M42 80h14M46 100h10', '#d9b98a') },
];
const ROW2: Letter[] = [
  { x: 0, y: 0, r: -6, fill: PAL.beet, lite: PAL.radish, // R, a beet
    parts: [taper([[22, 14], [21, 60], [22, 106]], [38, 36, 36]), taper([[24, 15], [58, 13], [78, 34], [58, 56], [26, 60]], [32, 32, 32, 31, 28]), taper([[48, 56], [70, 88], [90, 128]], [32, 28, 3])], marks: lines('M6 80h10M8 90h14M54 4h14M72 80h10', '#5e1030') },
  { x: 102, y: 3, r: 3, fill: PAL.carrot, lite: PAL.butter, leaves: [[18, 4, -22, L], [84, 4, 22, L]], // U, a bent carrot
    parts: [taper([[18, 14], [18, 62], [30, 96], [52, 104], [74, 94], [85, 62], [85, 14]], [37, 36, 35, 35, 35, 36, 37]), taper([[52, 108], [53, 122], [48, 142]], [26, 14, 2])], marks: lines('M0 44h15M20 66h12M88 40h15M74 70h11M38 112h12', PAL.clay) },
  { x: 214, y: 2, r: -2, fill: PAL.butter, lite: PAL.white, // M, two parsnips
    parts: [taper([[20, 14], [18, 60], [14, 110]], [34, 35, 34]), taper([[22, 14], [42, 48], [62, 82]], [32, 32, 26]), taper([[102, 14], [82, 48], [62, 82]], [32, 32, 26]), taper([[104, 14], [106, 60], [110, 110]], [34, 35, 34])], marks: lines('M2 50h12M20 74h10M0 94h12M96 40h12M104 66h14M112 92h12M42 36h10', PAL.oak) },
  { x: 350, y: 0, r: 4, fill: PAL.oak, lite: '#e6b67c', leaves: [[24, 0, -14, S]], // B, a potato
    parts: [taper([[20, 14], [20, 60], [20, 106]], [38, 37, 38]), taper([[24, 15], [54, 13], [72, 32], [54, 53], [26, 56]], [32, 32, 32, 30, 28]), taper([[24, 58], [60, 58], [82, 82], [60, 106], [24, 107]], [28, 31, 34, 34, 32])], marks: lines('M12 30q6 6 12 0M10 78q6 6 12 0M66 40q5 5 10 0M80 96q5 -5 10 -2M46 114q5 5 10 0', PAL.soil) },
  { x: 462, y: 2, r: -3, fill: PAL.cream, lite: PAL.white, // L, a leek
    parts: [taper([[19, 10], [19, 60], [20, 100]], [36, 36, 37]), taper([[20, 102], [52, 104], [86, 102]], [35, 34, 35])], marks: `<path d="M-20 -20H60V52L42 40L30 58L16 42L2 56L-20 44Z" fill="${M}"/><path d="M8 -10V46M20 -10V44M31 -10V52" stroke="${L}" stroke-width="5"/>` + lines('M34 88v28M50 90v24', '#e0c48c', 3) },
  { x: 572, y: 2, r: 5, fill: PAL.tomato, lite: '#ff9d7d', leaves: [[14, 2, -34, L], [24, 0, 14, M]], // E, a round red radish trio
    parts: [taper([[20, 14], [18, 60], [20, 106]], [37, 38, 37]), taper([[22, 15], [52, 14], [84, 12]], [32, 31, 34]), taper([[22, 59], [48, 58], [72, 58]], [29, 28, 31]), taper([[22, 106], [52, 107], [82, 103], [116, 88]], [34, 33, 28, 2])], marks: '' },
];

function letter(l: Letter, i: number): string {
  const all = l.parts.join(''), id = `rrw${i}`, lv = (l.leaves ?? []).map(([x, y, a, c]) => frond(x, y, a, c)).join('');
  // back to front: paper border and ink come from the layer groups in wordmark(); this is the coloured flesh
  return `<g transform="translate(${l.x} ${l.y}) rotate(${l.r} 50 60)"><g class="wl" style="--i:${i}"><g stroke="${PAL.ink}" stroke-width="11" stroke-linejoin="round">${lv}<path d="${all}"/></g>${lv}
<clipPath id="${id}">${l.parts.map((p) => `<path d="${p}"/>`).join('')}</clipPath><g clip-path="url(#${id})"><path d="${all}" fill="${l.fill}"/>${l.marks ?? ''}${l.over ?? ''}</g>${shine(l)}</g></g>`;
}
/** hard-edged highlight sliver, like a second layer of paper */
const shine = (l: Letter) => `<path d="M13 22C10 34 10 44 11 54" stroke="${l.lite}" stroke-width="6" stroke-linecap="round" fill="none" opacity=".9"/>`;
const back = (l: Letter, w: number, c: string) => `<g transform="translate(${l.x} ${l.y}) rotate(${l.r} 50 60)" stroke="${c}" fill="${c}" stroke-width="${w}" stroke-linejoin="round">${(l.leaves ?? []).map(([x, y, a]) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 4C-15 -8 -15 -30 0 -48C15 -30 15 -8 0 4Z"/>`).join('')}<path d="${l.parts.join('')}"/></g>`;

/** The ROOT RUMBLE wordmark, drawn entirely from vegetables. */
export function wordmark(): string {
  const rows = [{ l: ROW1, x: 136, y: 62, n: 0 }, { l: ROW2, x: 34, y: 236, n: 4 }];
  const all = (g: (l: Letter, i: number) => string, dy = 0) => rows.map((r) => `<g transform="translate(${r.x} ${r.y + dy})">${r.l.map((l, i) => g(l, i + r.n)).join('')}</g>`).join('');
  return `<svg class="wordmark" viewBox="0 0 760 406" role="img" aria-label="Root Rumble">${all((l) => back(l, 30, PAL.soil), 12)}${all((l) => back(l, 30, PAL.cream))}${all(letter)}</svg>`;
}
