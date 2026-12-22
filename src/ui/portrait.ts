import { PAL } from '../art/palette';
import { varietyIndex, type Look, type Veggie } from '../view/looks';
import { SPECS } from '../view/veggies';

const INK = PAL.ink;
/** same colours as the 3D rootling: [flesh, second colour, line, feet] */
function skin(v: Veggie, hue: number): [string, string, string, string] {
  const k = SPECS[v].skins[varietyIndex(hue)] ?? SPECS[v].skins[0];
  return v === 'turnip' ? [k.a, k.b, k.d, k.foot] : v === 'daikon' ? [k.b, k.a, k.d, k.foot] : [k.b, k.c, k.d, k.foot];
}
/** CSS background for a colour chip */
export const chip = (v: Veggie, hue: number) => { const [a, b] = skin(v, hue); return v === 'turnip' ? `linear-gradient(${a} 50%,${b} 0)` : v === 'daikon' ? `linear-gradient(${b} 40%,${a} 0)` : a; };

/** outline, where the leaves sit, face centre and scale */
const BODY: Record<Veggie, { d: string; top: number; fy: number; fs: number; w: number; more: (c: string, c2: string, k: string) => string }> = {
  radish: { d: 'M50 42C72 42 84 56 83 74C82 92 66 101 55 104L50 113L45 104C34 101 18 92 17 74C16 56 28 42 50 42Z', top: 44, fy: 70, fs: 1, w: 30, more: (_c, c2) => `<path d="M10 90C30 84 40 98 50 92C62 86 72 96 92 88V120H10Z" fill="${c2}"/>` },
  carrot: { d: 'M50 36C68 34 78 42 77 54C75 74 63 98 53 112Q50 115 47 112C37 98 25 74 23 54C22 42 32 34 50 36Z', top: 38, fy: 60, fs: 0.92, w: 25, more: (_c, _d, k) => ln('M20 82h13M66 78h12M34 96h11M54 90h9M20 48h8M71 60h8', k) },
  turnip: { d: 'M50 48C78 44 92 56 90 72C88 90 68 100 56 104L50 113L44 104C32 100 12 90 10 72C8 56 22 44 50 48Z', top: 49, fy: 76, fs: 1.05, w: 36, more: (_c, c2) => `<path d="M0 74C18 82 30 72 46 78C62 84 78 74 100 78V120H0Z" fill="${c2}"/>` },
  beet: { d: 'M50 46C62 36 84 44 84 66C84 88 64 98 56 103Q53 108 50 114Q47 108 44 103C36 98 16 88 16 66C16 44 38 36 50 46Z', top: 46, fy: 70, fs: 1, w: 31, more: (_c, _d, k) => ln('M16 86q8 4 14 2M70 90q8 0 14 -6M40 100h12', k) },
  onion: { d: 'M50 30C54 42 60 46 70 52C84 60 88 70 86 82C83 98 66 106 50 107C34 106 17 98 14 82C12 70 16 60 30 52C40 46 46 42 50 30Z', top: 36, fy: 78, fs: 1.02, w: 33, more: (_c, _d, k) => ln('M50 34C32 58 24 76 34 106M50 34C68 58 76 76 66 106M46 40C20 62 14 80 22 100M54 40C80 62 86 80 78 100', k, 2) },
  potato: { d: 'M46 34C64 28 80 42 78 60C77 70 84 76 82 90C80 106 64 111 48 110C30 110 18 102 19 86C20 74 24 70 23 58C22 44 32 38 46 34Z', top: 36, fy: 66, fs: 1, w: 28, more: (_c, _d, k) => ln('M66 46q4 4 8 0M28 92q4 4 8 0M64 96q4 -4 8 0M30 50q3 3 6 0M50 104q4 -3 8 0', k) },
  daikon: { d: 'M50 28C68 26 74 36 73 50C72 72 70 90 60 104Q54 113 50 113Q46 113 40 104C30 90 28 72 27 50C26 36 32 26 50 28Z', top: 30, fy: 62, fs: 0.92, w: 23, more: (_c, c2, k) => `<path d="M0 0H100V40C84 50 74 38 62 46C50 52 38 38 28 48C20 52 10 44 0 46Z" fill="${c2}"/>` + ln('M28 84h11M62 78h12M42 100h10', k) },
  pumpkin: { d: 'M50 50C58 42 70 44 76 50C90 50 96 64 95 78C94 96 84 108 72 107C64 112 56 111 50 109C44 111 36 112 28 107C16 108 6 96 5 78C4 64 10 50 24 50C30 44 42 42 50 50Z', top: 50, fy: 78, fs: 1.1, w: 40, more: (_c, _d, k) => ln('M50 50C44 70 44 90 50 109M27 50C16 66 16 92 30 107M73 50C84 66 84 92 70 107', k, 3) },
};
function ln(d: string, c: string, w = 3) { return `<path d="${d}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`; }
const ol = `stroke="${INK}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"`;

/** leaves, drawn around (0,0) = crown, growing up */
const TOP: Record<Look['top'], string> = {
  leafy: `<g ${ol} fill="${PAL.leaf}"><path d="M0 4C-22 2 -30 -12 -28 -26C-12 -24 -2 -12 0 4Z" fill="${PAL.moss}"/><path d="M0 4C22 2 30 -12 28 -26C12 -24 2 -12 0 4Z" fill="${PAL.moss}"/><path d="M0 4C-13 -8 -11 -26 0 -36C11 -26 13 -8 0 4Z"/></g>`,
  curly: `<g fill="none" stroke-linecap="round"><path id="c" d="M0 4C-4 -14 -22 -8 -20 -20C-18 -30 -6 -26 -10 -18M0 4C4 -14 22 -8 20 -20C18 -30 6 -26 10 -18M0 4C-2 -16 4 -20 2 -34" stroke="${INK}" stroke-width="10"/><path d="M0 4C-4 -14 -22 -8 -20 -20C-18 -30 -6 -26 -10 -18M0 4C4 -14 22 -8 20 -20C18 -30 6 -26 10 -18M0 4C-2 -16 4 -20 2 -34" stroke="${PAL.leaf}" stroke-width="4.5"/></g>`,
  sprout: `<g ${ol}><path d="M0 4V-16" stroke-width="9" fill="none"/><path d="M0 4V-16" stroke="${PAL.sprout}" stroke-width="4" fill="none"/><path d="M0 -16C-8 -30 -22 -30 -28 -24C-24 -12 -10 -10 0 -16Z" fill="${PAL.sprout}"/><path d="M0 -16C8 -32 22 -34 28 -28C26 -14 10 -10 0 -16Z" fill="${PAL.leaf}"/></g>`,
  mohawk: `<path ${ol} fill="${PAL.leaf}" d="M-24 6L-26 -14L-15 -8L-12 -28L-3 -14L4 -34L10 -14L20 -24L20 -8L28 -10L24 6Z"/>`,
  flower: `<g ${ol}><path d="M0 4V-14" stroke-width="8" fill="none"/><path d="M0 4V-14" stroke="${PAL.leaf}" stroke-width="3.5" fill="none"/>${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-10" rx="7" ry="9" transform="translate(0 -20) rotate(${a})" fill="${PAL.white}"/>`).join('')}<circle cy="-20" r="6" fill="${PAL.butter}"/></g>`,
  fern: `<g ${ol} fill="${PAL.moss}">${[[-34, 0.9], [30, 0.9], [-4, 1.1]].map(([a, s]) => `<path transform="rotate(${a}) scale(${s})" d="M0 4L-4 -4L-11 -7L-5 -11L-12 -16L-5 -19L-9 -26L-3 -27L0 -36L3 -27L9 -26L5 -19L12 -16L5 -11L11 -7L4 -4Z"/>`).join('')}</g>`,
};
/** hats, (0,0) = crown of the head, w = half width of the head; `up` = how far the leaves poking out of it are lifted */
const HAT: Record<Look['hat'], { up: number; art: (w: number) => string }> = {
  none: { up: 0, art: () => '' },
  acorn: { up: 17, art: () => `<g ${ol}><path d="M-29 9C-30 -12 -14 -21 0 -21C14 -21 30 -12 29 9C14 14 -14 14 -29 9Z" fill="${PAL.oak}"/>${ln('M-20 -3q7 6 13 0q7 6 14 0q7 6 13 0M-13 -12q7 5 13 0q7 5 13 0', PAL.soil, 2.8)}</g>` },
  flowerpot: { up: 27, art: () => `<g ${ol} fill="${PAL.terracotta}"><path d="M-20 -22H20L15 5H-15Z"/><path d="M-25 -30H25V-19H-25Z"/>${ln('M-11 -14L-9 -2', PAL.honey)}</g>` },
  teacup: { up: 18, art: () => `<g ${ol}><ellipse cy="4" rx="30" ry="6" fill="${PAL.white}"/><path d="M21 -14C36 -15 34 0 17 -2" fill="none" stroke-width="8.5"/><path d="M21 -14C36 -15 34 0 17 -2" fill="none" stroke="${PAL.white}" stroke-width="2.6"/><path d="M-24 -20H24C24 -4 16 4 0 4C-16 4 -24 -4 -24 -20Z" fill="${PAL.white}"/><path d="M-22 -12H22" stroke="${PAL.denim}" stroke-width="4"/></g>` },
  bandana: { up: 2, art: (w) => `<g ${ol} fill="${PAL.tomato}"><path d="M${w * 0.8} 9L${w + 16} -1L${w + 12} 13L${w + 18} 23Z"/><path d="M${-w} 16C${-w + 5} -9 ${w - 5} -9 ${w} 16C${w / 2} 8 ${-w / 2} 8 ${-w} 16Z"/><g fill="${PAL.cream}" stroke="none"><circle cx="-12" cy="3" r="2.4"/><circle cx="2" cy="0" r="2.4"/><circle cx="14" cy="5" r="2.4"/></g></g>` },
  strawhat: { up: 17, art: () => `<g ${ol} fill="${PAL.butter}"><ellipse cy="6" rx="42" ry="9"/><path d="M-22 5C-22 -16 -14 -20 0 -20C14 -20 22 -16 22 5C10 10 -10 10 -22 5Z"/><path d="M-22 0C-10 6 10 6 22 0" stroke="${PAL.tomato}" stroke-width="6" fill="none"/></g>` },
  mushroom: { up: 25, art: () => `<g ${ol}><path d="M-36 8C-34 -18 -16 -28 0 -28C16 -28 34 -18 36 8C20 14 -20 14 -36 8Z" fill="${PAL.tomato}"/><g fill="${PAL.white}" stroke="none"><circle cx="-18" cy="-6" r="5"/><circle cx="3" cy="-17" r="5.5"/><circle cx="21" cy="-3" r="4.5"/></g></g>` },
  whisk: { up: 0, art: (w) => `<g transform="translate(${w * 0.62} 6) rotate(38)" ${ol} fill="none"><path d="M-3 -14C-14 -30 -8 -42 0 -42C8 -42 14 -30 3 -14M0 -14V-42" stroke-width="6.4"/><path d="M-3 -14C-14 -30 -8 -42 0 -42C8 -42 14 -30 3 -14M0 -14V-42" stroke="${PAL.steel}" stroke-width="2.4"/><path d="M-4 3V-15H4V3Z" fill="${PAL.oak}"/></g>` },
};
const eye = (x: number, r = 4.6) => `<ellipse cx="${x}" rx="${r}" ry="${r * 1.25}" fill="${INK}"/><circle cx="${x + 1.5}" cy="-2.2" r="1.6" fill="#fff"/>`, blush = `<g fill="${PAL.tomato}" opacity=".45"><ellipse cx="-20" cy="7" rx="5" ry="3"/><ellipse cx="20" cy="7" rx="5" ry="3"/></g>`;
const FACE: Record<Look['face'], string> = {
  happy: `${blush}${eye(-12)}${eye(12)}<path d="M-9 8Q0 20 9 8Z" fill="${PAL.jam}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  sleepy: `${blush}${ln('M-18 0q6 6 12 0M6 0q6 6 12 0', INK, 3.6)}<ellipse cy="11" rx="4" ry="4.6" fill="${INK}"/>`,
  fierce: `${eye(-12)}${eye(12)}${ln('M-21 -10L-6 -4M21 -10L6 -4', INK, 4.6)}<path d="M-10 9H10V15H-10Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${ln('M-3 9v6M4 9v6', INK, 2)}`,
  derpy: `<g stroke="${INK}" stroke-width="3"><circle cx="-12" r="9" fill="#fff"/><circle cx="13" cy="1" r="6.5" fill="#fff"/></g><circle cx="-9" cy="2" r="3.4" fill="${INK}"/><circle cx="11" cy="-1" r="3" fill="${INK}"/><path d="M-6 13H10" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M1 14V19Q5 23 8 19V14Z" fill="${PAL.radish}" stroke="${INK}" stroke-width="2.4"/>`,
  wink: `${blush}${eye(-12)}${ln('M7 -4L16 0L7 4', INK, 3.6)}${ln('M-8 10Q2 18 10 8', INK, 3.6)}`,
  shades: `<path d="M-24 -7H24L22 4C20 9 6 9 4 0H-4C-6 9 -20 9 -22 4Z" fill="${INK}"/>${ln('M-17 -3l5 5M9 -3l5 5', PAL.sky, 2.6)}${ln('M-6 14Q3 18 9 12', INK, 3.6)}`,
};
let uid = 0;
/** Small cut-paper portrait of a rootling, feet at y 114. */
export function portrait(look: Look, cls = ''): string {
  const v = look.veggie in BODY ? look.veggie : 'radish', b = BODY[v], [base, c2, k, foot] = skin(v, look.hue), id = `pt${++uid}`, hat = HAT[look.hat] ?? HAT.none, top = TOP[look.top] ?? TOP.leafy, on = hat.up > 4, ls = on ? 0.8 : 1;
  const fit = Math.min(1, 128 / (114 - (b.top - hat.up - 36 * ls))); // tall veg in tall hats shrink to fit
  return `<svg class="pt ${cls}" viewBox="-9 -16 118 136" aria-hidden="true"><g transform="translate(50 114) scale(${fit.toFixed(3)}) translate(-50 -114)">${look.hat === 'whisk' ? `<g transform="translate(50 ${b.top})">${hat.art(b.w * 0.86)}</g>` : ''}<g transform="translate(50 ${b.top - hat.up}) scale(${ls})">${top}</g>
<g ${ol}><g fill="${foot}"><ellipse cx="36" cy="111" rx="9" ry="6"/><ellipse cx="64" cy="111" rx="9" ry="6"/></g><path fill="${PAL.leaf}" d="M${50 - b.w - 1} ${b.fy + 10}q-10 2 -9 11q8 3 13 -5M${50 + b.w + 1} ${b.fy + 10}q10 2 9 11q-8 3 -13 -5"/></g>
<clipPath id="${id}"><path d="${b.d}"/></clipPath><path d="${b.d}" fill="${base}"/><g clip-path="url(#${id})">${b.more(base, c2, k)}<path d="${b.d}" fill="none" stroke="${INK}" stroke-width="16" opacity=".13" transform="translate(-6 -5)"/></g><path d="${b.d}" fill="none" ${ol}/>
<g transform="translate(50 ${b.fy}) scale(${b.fs})">${(FACE[look.face] ?? FACE.happy)}</g>${look.hat === 'none' || look.hat === 'whisk' ? '' : `<g transform="translate(50 ${b.top + 1})">${hat.art(b.w * 0.86)}</g>`}</g></svg>`;
}
