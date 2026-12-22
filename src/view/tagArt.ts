import { PAL as P } from '../art/palette';
import type { EMOTES } from '../net/protocol';

/** Everything the tag layer shows, painted once per round onto one canvas: 8 pictures on top, then two columns of name labels. */
export type Emote = (typeof EMOTES)[number];
export const ATLAS_W = 1024, PIC = 256, NAME_W = 512, NAME_H = 96;
/** label geometry inside its cell, px */
export const PLANK = 66, FOOT = 20, PAD = 5;
export const PICS = ['bubble', 'arrow', 'hello', 'laugh', 'cry', 'angry', 'love', 'gg'] as const;
type G = CanvasRenderingContext2D;

const SLAB = '"American Typewriter",Rockwell,"Roboto Slab","DejaVu Serif",Georgia,serif', /** all our own face can write; mixing it with a stand-in inside a word looks broken */ CUT = /^[\w .,!?'&+\-:/()#\p{Extended_Pictographic}\ufe0f]*$/u, RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, LTR = /\p{L}/u;
const p = (d: string) => new Path2D(d);
const ink = (g: G, d: string, fill: string | null, w = 5) => { const q = p(d); if (fill) { g.fillStyle = fill; g.fill(q); } g.strokeStyle = P.ink; g.lineWidth = w; g.stroke(q); };
const line = (g: G, d: string, color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w; g.stroke(p(d)); };
const leaf = (g: G, x: number, y: number, turn: number, size: number, fill: string) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(size, size); ink(g, 'M0 2C-13 -6 -12 -22 0 -33C12 -22 13 -6 0 2Z', fill, 5 / size); g.restore(); };
const drop = (g: G, x: number, y: number, turn: number, size: number) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(size, size); ink(g, 'M0 -13C3 -5 8 0 8 6C8 11 4 14 0 14C-4 14 -8 11 -8 6C-8 0 -3 -5 0 -13Z', '#6cc6ea', 4 / size); g.restore(); };

/** Drawn on a 100 x 100 grid. */
const DRAW: Record<(typeof PICS)[number], (g: G) => void> = {
  // a round leaf whose tip is the tail of the speech bubble
  bubble: (g) => {
    // linden leaf: notch and stem on top, saw-toothed sides sweeping down into the tip
    const q = new Path2D(), N = 14, at = (u: number, k: number): [number, number] => { const s = Math.abs(u), a = Math.PI / 2 + u * Math.PI, r = (43.5 + 10 * Math.exp(-s / 0.075) - 8 * Math.exp(-(((1 - s) / 0.085) ** 2)) + 1.5 * Math.sin(s * Math.PI)) * k; return [50 + Math.cos(a) * r - 3 * Math.exp(-s / 0.05), 46 + Math.sin(a) * r * 0.97]; };
    q.moveTo(...at(0, 1)); for (const s of [-1, 1]) for (let i = 1; i <= N; i++) { const [f, t] = s < 0 ? [i - 1, i] : [N - i + 1, N - i], u = (v: number) => (s * v) / N, e = s < 0 ? 0.3 : 0.7; q.quadraticCurveTo(...at(u(f + (t - f) * e), 1.03), ...at(u(t), t === 0 || t === N ? 1 : 0.985)); } q.closePath();
    line(g, 'M50 14Q50 7 57 4', P.ink, 9.5); g.fillStyle = P.leaf; g.fill(q); g.save(); g.clip(q); for (let i = 1; i < 11; i++) { if (i === 5 || i === 6) continue; const a = Math.PI / 2 + (i / 11) * Math.PI * 2; line(g, `M50 45L${50 + Math.cos(a) * 52} ${45 + Math.sin(a) * 52}`, P.moss, 2.2); } line(g, 'M50 5Q51 80 47 99', P.moss, 3.2); g.restore();
    g.strokeStyle = P.ink; g.lineWidth = 4.6; g.stroke(q); line(g, 'M50 14Q50 7 57 4', P.leaf, 3.6); g.fillStyle = P.moss; g.beginPath(); g.ellipse(50, 47.4, 35.2, 33.6, 0, 0, 7); g.fill(); g.fillStyle = '#fffbea'; g.beginPath(); g.ellipse(50, 46, 34.6, 33, 0, 0, 7); g.fill();
  },
  // a carrot pointing at me
  arrow: (g) => {
    leaf(g, 38, 32, -0.7, 0.78, P.leaf); leaf(g, 62, 32, 0.7, 0.78, P.leaf); leaf(g, 50, 32, 0, 0.88, P.sprout);
    ink(g, 'M50 94C39 82 20 56 21 41C22 29 38 27 50 30C62 27 78 29 79 41C80 56 61 82 50 94Z', P.carrot, 6.5); line(g, 'M31 40C30 47 33 54 36 60', '#ffc27a', 5.5); line(g, 'M70 47H60M65 61H57', P.clay, 4);
  },
  hello: (g) => {
    const arm = 'M50 88V66', bits = ['M45 62L25 37', 'M48 58L41 22', 'M55 58L60 21', 'M60 62L77 34', 'M42 70L19 62'];
    for (const [c, w] of [[P.ink, 10], [P.leaf, 0]] as const) { g.strokeStyle = g.fillStyle = c; for (const d of bits) line(g, d, c, 13 + w); line(g, arm, c, 13 + w); g.beginPath(); g.ellipse(51, 65, 15 + w / 2, 14 + w / 2, 0, 0, 7); g.fill(); }
    line(g, 'M41 26L45 43M60 25L57 43M74 38L65 50M28 41L37 52', P.sprout, 4); line(g, 'M41 69Q51 78 61 67', P.moss, 3.6); line(g, 'M8 44Q6 28 16 17M92 50Q97 34 88 20', P.tomato, 5.5);
  },
  laugh: (g) => {
    leaf(g, 46, 24, -0.55, 0.62, P.leaf); leaf(g, 55, 24, 0.55, 0.62, P.sprout);
    ink(g, 'M50 22C76 17 90 36 90 56C90 78 74 91 50 91C26 91 10 78 10 56C10 36 24 17 50 22Z', P.honey, 6); line(g, 'M30 28C23 33 19 41 18 50', '#ffe09a', 5);
    line(g, 'M24 51Q33 37 42 51M58 51Q67 37 76 51', P.ink, 6.5); const m = 'M25 59H75C75 76 64 84 50 84C36 84 25 76 25 59Z'; ink(g, m, '#6d1530', 5); g.save(); g.clip(p(m)); g.fillStyle = P.tomato; g.beginPath(); g.ellipse(50, 84, 17, 11, 0, 0, 7); g.fill(); g.fillStyle = P.white; g.fillRect(28, 57, 44, 8); g.restore(); ink(g, m, null, 5);
    drop(g, 12, 38, 2.5, 0.72); drop(g, 88, 38, -2.5, 0.72);
  },
  // an onion, of course
  cry: (g) => {
    leaf(g, 50, 17, 0.35, 0.45, P.sprout); ink(g, 'M50 11C53 25 90 28 90 58C90 79 73 91 50 91C27 91 10 79 10 58C10 28 47 25 50 11Z', '#cda2e4', 6); line(g, 'M50 22C48 27 36 30 30 36M50 22C53 28 66 31 72 37', '#f0dcfa', 4);
    for (const s of [-1, 1]) { const x = 50 + s * 21; ink(g, `M${x - 7} 56C${x - 8} 68 ${x - 9} 78 ${x - 7} 88H${x + 7}C${x + 9} 78 ${x + 8} 68 ${x + 7} 56Z`, '#6cc6ea', 4); line(g, `M${x - 1} 63V80`, '#d8f3ff', 3.4); line(g, `M${x - 11} 52Q${x} 63 ${x + 11} 52`, P.ink, 6.5); line(g, `M${x - s * 9} 34L${x + s * 9} 41`, P.ink, 5.5); }
    ink(g, 'M41 82Q50 62 59 82Q50 76 41 82Z', '#6d1530', 4.5);
  },
  angry: (g) => {
    leaf(g, 37, 26, -0.65, 0.72, P.moss); leaf(g, 63, 26, 0.65, 0.72, P.moss); leaf(g, 50, 26, 0, 0.8, P.leaf);
    ink(g, 'M50 24C78 18 91 38 90 56C89 76 68 87 50 95C32 87 11 76 10 56C9 38 22 18 50 24Z', P.tomato, 6); line(g, 'M27 31C21 36 18 43 17 51', '#ff9d80', 5);
    for (const s of [-1, 1]) { g.fillStyle = P.white; g.beginPath(); g.ellipse(50 + s * 18, 55, 9.5, 9, 0, 0, 7); g.fill(); g.strokeStyle = P.ink; g.lineWidth = 4; g.stroke(); g.fillStyle = P.ink; g.beginPath(); g.arc(50 + s * 15, 56, 4.4, 0, 7); g.fill(); line(g, `M${50 + s * 33} 37L${50 + s * 8} 50`, P.ink, 9); }
    ink(g, 'M31 69H69V80H31Z', P.white, 5); line(g, 'M40.5 69V80M50 69V80M59.5 69V80', P.ink, 3.4);
  },
  // heart beet
  love: (g) => {
    leaf(g, 44, 28, -0.5, 0.6, P.leaf); leaf(g, 56, 28, 0.5, 0.6, P.sprout); line(g, 'M50 84Q50 93 57 97', P.ink, 8); line(g, 'M50 84Q50 93 57 97', P.jam, 3);
    ink(g, 'M50 90C22 72 6 58 7 40C8 21 36 14 50 34C64 14 92 21 93 40C94 58 78 72 50 90Z', '#e8306a', 6); line(g, 'M20 43C20 35 25 31 31 31', '#ffc0d2', 7); line(g, 'M27 62L41 73', P.jam, 3.6); line(g, 'M73 60L62 70', P.jam, 3.6);
  },
  gg: (g) => {
    leaf(g, 50, 93, -1.25, 0.95, P.leaf); leaf(g, 50, 93, 1.25, 0.95, P.leaf); leaf(g, 50, 94, -0.65, 0.7, P.sprout); leaf(g, 50, 94, 0.65, 0.7, P.sprout);
    const q = new Path2D(); for (const x of [27.5, 73.5]) { q.moveTo(x + 11, 27); q.bezierCurveTo(x + 2, 17, x - 14, 22, x - 14, 43); q.bezierCurveTo(x - 14, 64, x + 4, 68, x + 13, 58); q.lineTo(x + 13, 46); q.lineTo(x + 3, 46); }
    for (const [c, w] of [[P.ink, 20], [P.honey, 10.5]] as const) { g.strokeStyle = c; g.lineWidth = w; g.stroke(q); }
  },
};

/** One plank with its foot, top left corner at (x, y). Returns the plank's width in px. The text only ever goes through fillText. */
function label(g: G, x: number, y: number, name: string, seed: number): number {
  const text = [...name].slice(0, 16).join(''), first = [...text].find((c) => RTL.test(c) || LTR.test(c)), max = NAME_W - PAD * 2 - 36, own = CUT.test(text), face = (n: number) => { g.font = own ? `${n}px Rootcut,${SLAB}` : `700 ${n * 0.92}px ${SLAB}`; };
  let size = 46; face(size); let m = g.measureText(text); const tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; size *= Math.max(0.55, Math.min(1, max / m.width, 43 / tall)); face(size); m = g.measureText(text);
  const w = Math.max(74, Math.min(max, m.width) + 36), j = (i: number) => Math.sin(seed * 7.3 + i * 2.1) * 1.8, L = x + PAD, R = L + w, T = y + PAD, B = T + PLANK - PAD, mid = L + w / 2, q = new Path2D();
  // hand-sawn board: nothing is quite square; the foot goes in the ground, or here, in somebody's hair
  q.moveTo(L + 8, T + 2 + j(1)); q.lineTo(mid, T + 1.5 + j(2)); q.lineTo(R - 8, T + 2 + j(3)); q.quadraticCurveTo(R - 1, T + 2, R - 1, T + 10); q.lineTo(R - 2 + j(4), B - 9); q.quadraticCurveTo(R - 2, B - 1, R - 10, B - 1); q.lineTo(mid + 15, B - 1); q.lineTo(mid + 1, B + FOOT - 3); q.lineTo(mid - 15, B - 1); q.lineTo(L + 9, B - 1 + j(5) * 0.5); q.quadraticCurveTo(L + 1, B - 1, L + 2, B - 9); q.lineTo(L + 1 - j(6), T + 10); q.quadraticCurveTo(L + 1, T + 2, L + 8, T + 2 + j(1)); q.closePath();
  g.save(); g.beginPath(); g.rect(x, y, NAME_W, NAME_H); g.clip(); g.fillStyle = '#f7dfae'; g.fill(q); g.save(); g.clip(q);
  g.fillStyle = '#e2b877'; g.fillRect(L, B - 8, w, 40); g.strokeStyle = '#e9c98f'; g.lineWidth = 2.2; for (let i = 0; i < 4; i++) { const yy = T + 11 + i * 13 + j(i + 7) * 2; g.beginPath(); g.moveTo(L, yy); g.bezierCurveTo(L + w * 0.3, yy + 5 * j(i), L + w * 0.6, yy - 5 * j(i + 3), R, yy + 2); g.stroke(); }
  g.restore(); g.strokeStyle = P.ink; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(q);
  g.fillStyle = P.ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.direction = first && RTL.test(first) ? 'rtl' : 'ltr'; const up = Math.min(m.actualBoundingBoxAscent, 54), down = Math.min(m.actualBoundingBoxDescent, 30); g.fillText(text, mid, (T + B) / 2 - 2 + (up - down) / 2, max); g.restore(); return w;
}

export function paintAtlas(names: string[]): { canvas: HTMLCanvasElement; /** plank widths in px */ widths: number[] } {
  const canvas = document.createElement('canvas'); canvas.width = ATLAS_W; canvas.height = PIC * 2 + Math.ceil(names.length / 2) * NAME_H; const g = canvas.getContext('2d')!; g.lineJoin = g.lineCap = 'round';
  PICS.forEach((k, i) => { g.save(); g.translate((i % 4) * PIC, Math.floor(i / 4) * PIC); g.scale(PIC / 100, PIC / 100); if (i) { g.translate(3.5, 3.5); g.scale(0.93, 0.93); } DRAW[k](g); g.restore(); });
  return { canvas, widths: names.map((n, i) => label(g, (i % 2) * NAME_W, PIC * 2 + Math.floor(i / 2) * NAME_H, n, i)) };
}
