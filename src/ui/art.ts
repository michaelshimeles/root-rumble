import { PAL as P } from '../art/palette';
import { makeRng } from '../core/rng';

/** `ru` = root unit, the one length everything scales by (16 px at 1280x720). */
export const ru = (s: string) => s.replace(/(-?\d*\.?\d+)ru\b/g, (_, n) => `calc(var(--e)*${n})`);
export const uri = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}")`;

// ---------- shapes cut by hand: polygons with wobbly edges ----------
type Edge = [number, number, number, number]; // x%, x ru, y%, y ru
const poly = (p: Edge[]) => ru(`polygon(${p.map(([a, b, c, d]) => `calc(${a.toFixed(1)}% + ${b.toFixed(2)}ru) calc(${c.toFixed(1)}% + ${d.toFixed(2)}ru)`).join(',')})`);
export function sheet(seed: number, amp = 0.22): string {
  const r = makeRng(seed), j = () => r() * amp;
  return poly([[0, j(), 0, j()], [r.range(24, 40), 0, 0, j()], [r.range(58, 78), 0, 0, j()], [100, -j(), 0, j()], [100, -j(), r.range(30, 65), 0], [100, -j(), 100, -j()], [r.range(55, 75), 0, 100, -j()], [r.range(20, 42), 0, 100, -j()], [0, j(), 100, -j()], [0, j(), r.range(35, 70), 0]]);
}
/** wooden plant label with a pointed foot */
export function stake(seed: number): string { const r = makeRng(seed), j = () => r() * 0.2; return poly([[0, 0.5, 0, j()], [50, 0, 0, j()], [100, -0.5, 0, j()], [100, 0, 0, 0.5], [100, -j(), 68, 0], [r.range(56, 60), 0, 100, 0], [r.range(40, 44), 0, 100, 0], [0, j(), 68, 0], [0, 0, 0, 0.5]]); }
/** sideways plant label, point on the right */
export function arrow(seed: number): string { const r = makeRng(seed), j = () => r() * 0.2; return poly([[0, j(), 0, j()], [50, 0, 0, j()], [100, -1.6, 0, j()], [100, 0, r.range(42, 58), 0], [100, -1.6, 100, -j()], [50, 0, 100, -j()], [0, j(), 100, -j()]]); }
/** parcel tag, eyelet end on top */
export function tag(seed: number): string { const r = makeRng(seed), j = () => r() * 0.15; return poly([[0, 1.5, 0, 0], [100, -1.5, 0, 0], [100, 0, 0, 1.5], [100, -j(), 100, -j()], [50, 0, 100, -j()], [0, j(), 100, -j()], [0, 0, 0, 1.5]]); }
/** strip torn off at both ends */
export function torn(seed: number, n = 7): string {
  const r = makeRng(seed), p: Edge[] = [[0, 0.2, 0, 0], [35, 0, 0, r() * 0.25], [70, 0, 0, r() * 0.25], [100, -0.2, 0, 0]];
  for (let i = 1; i < n; i++) p.push([100, i % 2 ? -r.range(0.5, 1.1) : -r() * 0.3, (i / n) * 100, 0]); p.push([100, -0.3, 100, 0], [60, 0, 100, -r() * 0.25], [30, 0, 100, -r() * 0.25], [0, 0.3, 100, 0]);
  for (let i = n - 1; i > 0; i--) p.push([0, i % 2 ? r.range(0.5, 1.1) : r() * 0.3, (i / n) * 100, 0]); return poly(p);
}
export const pinked = (n: number, d = 0.5) => ru(`polygon(${Array.from({ length: n * 2 + 1 }, (_, i) => `${((i / (n * 2)) * 100).toFixed(2)}% ${i % 2 ? `${d}ru` : '0%'}`).join(',')},100% 100%,0% 100%)`);
/** shadow, ink edge, face: three sheets of the same cut */
export const slab = (shape: string, face = 'paper') => `<i class="l sh" style="clip-path:${shape}"></i><i class="l bk" style="clip-path:${shape}"></i><i class="l fc ${face}" style="clip-path:${shape}"></i>`;

/** pair of strings a sign hangs from */
export const strings = () => '<span class="strings"><i></i><i></i></span>';

const st = `stroke="${P.ink}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"`;
const ico = (b: string, v = '0 0 48 48') => `<svg class="ico" viewBox="${v}" aria-hidden="true"><g ${st}>${b}</g></svg>`;
export const ICON = {
  wardrobe: ico(`<path d="M24 14V9C24 4 32 4 31 10" fill="none"/><path d="M24 14L43 27C46 30 44 33 40 33H8C4 33 2 30 5 27Z" fill="${P.tomato}"/><path d="M12 33L15 45H33L36 33Z" fill="${P.butter}"/>`),
  practice: ico(`<path d="M9 12L39 9L42 42L12 45Z" fill="${P.cream}"/><path d="M9 12L39 9L40 18L10 21Z" fill="${P.pond}"/><path d="M26 40V30" fill="none"/><path d="M26 32C18 32 15 26 17 23C23 23 26 27 26 32C26 26 30 22 36 22C37 28 32 32 26 32Z" fill="${P.leaf}"/>`),
  settings: ico(`<g fill="${P.denim}"><path d="M24 24V5M24 24V43M24 24H5M24 24H43M24 24L10 10M24 24L38 38M24 24L38 10M24 24L10 38" stroke-width="10"/><path d="M24 24V6M24 24V42M24 24H6M24 24H42M24 24L11 11M24 24L37 37M24 24L37 11M24 24L11 37" stroke="${P.sky}" stroke-width="4"/><circle cx="24" cy="24" r="12" fill="${P.sky}"/><circle cx="24" cy="24" r="4.5" fill="${P.ink}"/></g>`),
  how: ico(`<path d="M24 12C16 6 8 7 4 9V39C10 36 18 37 24 42C30 37 38 36 44 39V9C40 7 32 6 24 12Z" fill="${P.white}"/><path d="M24 12V42" fill="none"/><path d="M10 17C13 16 16 17 18 18M10 24C13 23 16 24 18 25M10 31C13 30 16 31 18 32" fill="none" stroke-width="2.6"/><path d="M34 32V22M34 24C29 24 28 19 29 17C33 17 34 20 34 24C34 19 37 16 40 17C40 21 38 24 34 24Z" fill="${P.leaf}" stroke-width="2.6"/>`),
  back: ico(`<path d="M28 9L11 24L28 39V30H42V18H28Z" fill="${P.cream}"/>`),
  dice: ico(`<path d="M24 4L43 14V34L24 45L5 34V14Z" fill="${P.white}"/><path d="M5 14L24 24L43 14M24 24V45" fill="none"/><g fill="${P.ink}" stroke="none"><ellipse cx="24" cy="14" rx="4" ry="2.4"/><circle cx="12" cy="25" r="2.4"/><circle cx="17" cy="35" r="2.4"/><circle cx="31" cy="34" r="2.4"/><circle cx="37" cy="24" r="2.4"/></g>`),
  pause: ico(`<path d="M13 8H21V40H13ZM27 8H35V40H27Z" fill="${P.cream}"/>`),
  prev: ico(`<path d="M32 8L12 24L32 40Z" fill="${P.cream}"/>`), next: ico(`<path d="M16 8L36 24L16 40Z" fill="${P.cream}"/>`),
  sprout: ico(`<path d="M24 45V24" stroke-width="7" fill="none"/><path d="M24 26C10 26 5 16 7 8C18 7 24 15 24 26Z" fill="${P.leaf}"/><path d="M24 22C24 12 31 5 42 6C43 16 36 23 24 22Z" fill="${P.sprout}"/>`),
  rosette: ico(`<path d="M16 26L10 46L18 41L24 47L30 41L38 46L32 26Z" fill="${P.tomato}"/><path d="M24 2L29 6L35 5L37 11L42 14L40 20L42 26L36 29L33 34L27 33L21 34L15 31L10 28L10 22L6 17L10 12L13 6L19 6Z" fill="${P.mustard}"/><circle cx="24" cy="19" r="8" fill="${P.cream}"/>`),
};

/** soil along the bottom of the menu; `back` sits behind the planted labels, `front` buries their feet */
const soilTile = (front: boolean) => { const y = front ? 40 : 14, top = `M0 ${y + 12}C40 ${y - 6} 80 ${y + 4} 120 ${y + 8}C170 ${y + 16} 200 ${y - 8} 260 ${y}C310 ${y + 6} 340 ${y + 18} 400 ${y + 8}C450 ${y} 480 ${y - 8} 530 ${y + 2}C560 ${y + 8} 580 ${y + 18} 600 ${y + 12}`;
  return `<svg viewBox="0 0 600 120" width="600" height="120"><path d="${top}V130H0Z" fill="${front ? P.soil : '#54321f'}"/><path d="${top}" fill="none" stroke="${P.ink}" stroke-width="5"/>${front ? `<g fill="${P.bark}"><ellipse cx="70" cy="80" rx="11" ry="7"/><ellipse cx="236" cy="98" rx="8" ry="5"/><ellipse cx="420" cy="84" rx="13" ry="8"/><ellipse cx="548" cy="102" rx="9" ry="5"/></g><g fill="${P.oak}"><circle cx="140" cy="96" r="3.5"/><circle cx="310" cy="78" r="3.5"/><circle cx="352" cy="104" r="3"/><circle cx="500" cy="74" r="3.5"/><circle cx="20" cy="104" r="3"/></g><path d="M180 82q9 -10 18 0t18 0" fill="none" stroke="${P.ink}" stroke-width="12" stroke-linecap="round"/><path d="M180 82q9 -10 18 0t18 0" fill="none" stroke="${P.radish}" stroke-width="6" stroke-linecap="round"/>` : ''}</svg>`; };
/** kitchen scraps heap */
const heapTile = `<svg viewBox="0 0 900 220" width="900" height="220"><path d="M0 70C60 36 110 60 170 48C240 30 290 62 350 44C420 20 480 58 560 40C630 26 680 58 740 46C800 36 850 60 900 70V230H0Z" fill="${P.soil}"/><path d="M0 70C60 36 110 60 170 48C240 30 290 62 350 44C420 20 480 58 560 40C630 26 680 58 740 46C800 36 850 60 900 70" fill="none" stroke="${P.ink}" stroke-width="6"/><path d="M0 128C90 100 160 130 260 112C380 96 470 130 600 112C720 98 800 126 900 128V230H0Z" fill="#54321f"/>
<g stroke="${P.ink}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"><path d="M96 82C96 62 128 56 138 74L132 82L126 74L118 84L110 76Z" fill="${P.white}"/><path d="M240 96C262 72 300 76 318 92C300 98 292 92 280 104C272 92 256 94 240 96Z" fill="${P.butter}"/><path d="M420 78C410 88 430 96 420 112H448C438 96 458 88 448 78C438 86 430 86 420 78Z" fill="${P.cream}"/><path d="M416 78C424 70 444 70 452 78" fill="none" stroke="${P.tomato}" stroke-width="7"/><path d="M590 104C586 82 612 70 634 80C632 102 610 112 590 104Z" fill="${P.leaf}"/><path d="M594 102L630 82" fill="none" stroke-width="3"/><path d="M740 84L772 74L782 102L750 112Z" fill="${P.oak}"/><path d="M756 78L748 56" fill="none" stroke-width="3"/><path d="M700 126C716 112 742 116 750 128" fill="none" stroke="${P.carrot}" stroke-width="10"/><path d="M160 134C176 118 200 122 206 136" fill="none" stroke="${P.sprout}" stroke-width="10"/><path d="M840 96C840 80 866 74 876 90L868 98L860 90L852 100Z" fill="${P.white}"/><path d="M340 146C352 132 372 136 376 148Z" fill="${P.mustard}"/><path d="M500 150C512 136 532 140 536 152Z" fill="${P.beet}"/></g></svg>`;
export const TILE = {
  soilBack: uri(soilTile(false)), soilFront: uri(soilTile(true)), heap: uri(heapTile),
  grain: uri(`<svg width="240" height="96" viewBox="0 0 240 96"><g fill="none" stroke="${P.bark}" stroke-width="2.4" stroke-linecap="round" opacity=".55"><path d="M0 12H60C90 12 100 20 130 20H240M20 32H90M120 38C150 38 160 30 190 30H230M0 54H40C70 54 76 46 100 46C124 46 130 54 160 54H240M30 72H120C150 72 160 80 190 80H240M0 88H70"/><path d="M92 58C96 50 110 50 114 58C110 66 96 66 92 58Z"/></g></svg>`),
  fleck: uri(`<svg width="160" height="160" viewBox="0 0 160 160"><g fill="${P.oak}" opacity=".38">${(() => { const r = makeRng(77); return Array.from({ length: 26 }, () => `<path d="M${r.int(2, 156)} ${r.int(2, 156)}l${r.int(2, 6)} ${r.int(-2, 3)}l-1 ${r.int(1, 3)}z"/>`).join(''); })()}</g></svg>`),
  /** white where the ink took, holes where it did not */
  inkMask: uri(`<svg width="220" height="220" viewBox="0 0 220 220"><defs><mask id="m"><rect width="220" height="220" fill="#fff"/><g fill="#000">${(() => { const r = makeRng(31); return Array.from({ length: 90 }, () => { const x = r.int(0, 218), y = r.int(0, 218), s = r.range(0.8, 3.4); return `<path d="M${x} ${y}l${s.toFixed(1)} ${(-s).toFixed(1)}l${(s * 1.2).toFixed(1)} ${(s * 0.8).toFixed(1)}l${(-s).toFixed(1)} ${(s * 1.3).toFixed(1)}z"/>`; }).join(''); })()}</g></mask></defs><rect width="220" height="220" fill="#fff" mask="url(#m)"/></svg>`),
  radish: uri(`<svg width="44" height="44" viewBox="0 0 44 44"><g stroke="${P.ink}" stroke-width="3" stroke-linejoin="round"><path d="M22 14C14 12 12 6 13 2C19 3 22 7 22 14C22 7 26 2 32 3C32 9 29 13 22 14Z" fill="${P.leaf}"/><path d="M22 12C32 12 37 19 36 26C35 34 28 38 24 39L22 42L20 39C16 38 9 34 8 26C7 19 12 12 22 12Z" fill="${P.radish}"/></g><path d="M14 20C13 23 13 26 14 28" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/></svg>`),
};

/** tomato kitchen timer; the ring empties as time runs out */
export const RING = 2 * Math.PI * 31;
export const timer = () => `<svg viewBox="0 0 120 112" aria-hidden="true"><g ${st} stroke-width="4"><path d="M60 14C88 6 116 24 115 58C114 92 90 108 60 108C30 108 6 92 5 58C4 24 32 6 60 14Z" fill="${P.tomato}"/><path d="M60 16C50 22 38 22 30 18C38 12 46 10 53 11L50 2H70L67 11C74 10 82 12 90 18C82 22 70 22 60 16Z" fill="${P.moss}"/></g><path d="M17 44C15 54 15 64 18 72" stroke="#ff9d7d" stroke-width="6" stroke-linecap="round" fill="none"/>
<circle cx="60" cy="62" r="37" fill="${P.cream}" stroke="${P.ink}" stroke-width="4"/><circle cx="60" cy="62" r="31" fill="none" stroke="${P.oak}" stroke-width="6" opacity=".45"/><circle class="ring" cx="60" cy="62" r="31" fill="none" stroke="${P.moss}" stroke-width="6" stroke-dasharray="${RING.toFixed(1)}" transform="rotate(-90 60 62)"/></svg>`;
/** stamina root: solid part = strength left */
const rootD = 'M26 8C60 2 110 8 168 20Q176 22 168 24C120 32 60 40 26 34C14 32 12 10 26 8Z';
export const gauge = () => `<svg viewBox="0 0 180 42" aria-hidden="true"><g ${st} stroke-width="3.4"><path d="M22 20C10 20 2 12 2 4C12 2 20 8 24 18M22 22C10 22 2 30 2 38C12 40 20 34 24 24" fill="${P.leaf}"/></g><path d="${rootD}" fill="${P.soil}"/><clipPath id="rgc"><rect class="rg" x="0" y="0" width="180" height="42"/></clipPath><g clip-path="url(#rgc)"><path class="rgf" d="${rootD}" fill="${P.carrot}"/><path d="M34 14C54 10 74 11 92 14" stroke="${P.butter}" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M56 34V26M84 9V17M108 29V22M132 14V19" stroke="${P.clay}" stroke-width="3" stroke-linecap="round"/></g><path d="${rootD}" fill="none" ${st}/></svg>`;
/** prize ribbon from a village show */
export const rosette = (text: string) => { const petals = (n: number, r: number, w: number, c: string) => Array.from({ length: n }, (_, i) => `<path transform="rotate(${(i * 360) / n} 100 92)" d="M${100 - w} 92L${100 - w - 3} ${92 - r}Q100 ${92 - r - 12} ${100 + w + 3} ${92 - r}L${100 + w} 92Z" fill="${c}"/>`).join('');
  return `<svg class="rosette" viewBox="0 0 200 230" aria-hidden="true"><g ${st} stroke-width="4"><path d="M74 130L46 222L72 208L86 228L104 140Z" fill="${P.beet}"/><path d="M126 130L154 222L128 208L114 228L96 140Z" fill="${P.tomato}"/>${petals(18, 72, 9, P.tomato)}${petals(16, 54, 8, P.mustard)}<circle cx="100" cy="92" r="42" fill="${P.cream}"/><circle cx="100" cy="92" r="35" fill="none" stroke="${P.oak}" stroke-width="2.4" stroke-dasharray="3 6"/></g><text x="100" y="${text.length > 3 ? 104 : 106}" text-anchor="middle" font-family="Rootcut,serif" font-size="${text.length > 3 ? 31 : 38}" fill="${P.jam}">${text}</text></svg>`; };
export const sprig = (cls = '') => `<svg class="sprig ${cls}" viewBox="0 0 48 48" aria-hidden="true"><g ${st}><path d="M24 46V26" fill="none"/><path d="M24 28C10 28 5 18 7 10C18 9 24 17 24 28Z" fill="${P.leaf}"/><path d="M24 24C24 14 31 7 42 8C43 18 36 25 24 24Z" fill="${P.sprout}"/></g></svg>`;
