/**
 * "Rootcut": our own display face. Letters are drawn below as scissor-cut paper polygons (straight cuts only) and compiled to a
 * TrueType font in memory, so it needs no file and no network. Lowercase is the same alphabet as smaller caps, cut a second time.
 * Characters it does not have (accents, emoji in player names) fall through to the system stack.
 */
export const FACE = 'Rootcut';

/** advance | outline | hole | hole ...  "/" starts another solid piece. Grid: cap height 72, baseline 0, y up. */
const O = '30,73 48,67 60,50 60,22 48,5 30,-1 12,5 0,22 0,50 12,67', HO = '30,56 38,49 39,23 30,16 21,23 21,49';
const CUT: Record<string, string> = {
  A: '64|0,0 20,73 43,72 64,0 43,0 40,14 24,14 21,0|27,29 37,29 32,52',
  B: '57|2,0 0,72 36,72 50,65 53,52 46,38 56,28 57,13 44,0|19,45 20,58 31,58 34,52 30,45|20,14 19,31 33,31 37,23 33,14',
  C: '57|57,24 50,7 33,-1 14,3 1,19 0,52 12,68 31,73 49,67 57,49 38,45 34,55 27,57 20,50 20,22 27,15 35,17 39,28',
  D: '59|1,0 0,72 30,72 50,62 59,44 57,22 46,6 28,0|20,16 20,56 29,56 38,47 39,27 30,16',
  E: '50|1,0 0,72 48,73 47,56 20,56 20,45 42,45 41,29 20,29 20,17 49,17 50,0',
  F: '48|1,0 0,72 48,73 47,55 20,55 20,43 42,43 41,26 20,26 21,0',
  G: '60|32,39 59,39 59,10 46,1 30,-1 13,3 1,19 0,52 12,68 31,73 49,68 57,53 39,46 35,55 28,57 20,50 20,22 27,15 40,18 40,25 32,25',
  H: '60|0,0 1,72 21,72 20,45 39,45 39,72 59,72 60,0 39,0 40,28 20,28 21,0',
  I: '21|1,0 3,38 0,72 21,72 18,38 21,0',
  J: '45|23,72 44,72 43,19 34,4 19,-1 5,4 -1,20 16,26 20,17 24,22',
  K: '61|0,0 1,72 21,72 20,47 37,72 61,72 40,40 62,0 38,0 25,25 20,20 21,0',
  L: '48|1,0 0,72 21,72 20,18 47,18 48,0',
  M: '74|0,0 3,72 24,72 37,42 50,72 71,72 74,0 54,0 54,38 43,12 31,12 20,38 20,0',
  N: '60|0,0 1,72 20,72 41,34 40,72 60,72 59,0 41,0 19,39 20,0',
  O: `60|${O}|${HO}`,
  P: '55|1,0 0,72 36,72 52,63 56,46 50,30 36,22 20,22 21,0|19,38 19,57 32,57 36,48 32,38',
  Q: `62|30,73 48,67 60,50 60,24 55,13 65,1 48,-8 40,1 30,-1 12,5 0,22 0,50 12,67|${HO}`,
  R: '59|1,0 0,72 36,72 52,63 56,47 46,29 60,0 37,0 27,24 20,24 21,0|19,40 19,57 32,57 36,49 32,40',
  S: '54|53,51 46,67 28,73 9,68 0,54 4,40 18,31 32,26 35,20 27,14 19,18 17,27 -1,22 6,6 26,-1 46,4 55,19 51,34 37,42 23,47 20,53 26,59 33,56 35,47',
  T: '56|17,0 18,55 -1,55 0,72 56,73 57,55 38,55 38,0',
  U: '57|0,72 20,72 20,24 28,16 36,24 37,72 57,72 57,22 46,5 28,-1 10,5 0,22',
  V: '61|-1,72 20,72 31,28 42,72 63,72 42,0 20,0',
  W: '84|-1,72 19,72 26,30 35,62 49,62 58,30 65,72 85,72 71,0 52,0 42,34 32,0 13,0',
  X: '63|0,0 21,37 1,72 24,72 32,54 40,72 63,72 43,37 64,0 40,0 32,19 23,0',
  Y: '61|-1,72 21,72 31,48 41,72 63,72 41,30 41,0 21,0 21,30',
  Z: '53|0,0 2,18 27,55 3,55 3,72 52,72 51,55 26,18 53,18 53,0',
  '0': '54|27,73 43,67 54,50 54,22 43,5 27,-1 11,5 0,22 0,50 11,67|27,56 34,49 34,23 27,16 20,23 20,49',
  '1': '54|19,0 20,48 7,43 4,58 23,72 40,72 39,0',
  '2': '54|0,0 1,17 28,41 33,50 27,57 20,53 18,45 0,49 6,66 26,73 45,68 53,53 49,38 29,18 53,18 53,0',
  '3': '54|3,72 49,72 49,57 36,45 48,38 54,22 46,6 27,-1 8,4 0,18 18,25 21,17 28,15 35,21 32,29 17,31 17,43 26,55 3,55',
  '4': '54|27,72 46,72 45,31 54,31 54,15 45,15 45,0 26,0 26,15 -1,15 -1,30|16,31 26,31 26,49',
  '5': '54|4,72 48,72 48,55 22,55 21,46 38,46 52,36 54,19 45,5 27,-1 8,4 -1,17 17,25 21,17 28,15 35,21 34,28 27,32 19,30 2,35',
  '6': '54|44,73 23,73 5,45 0,22 10,5 27,-1 45,5 54,22 49,39 35,47 28,46|27,32 34,28 35,20 27,14 20,19 20,28',
  '7': '54|0,72 53,72 53,56 32,0 9,0 31,55 1,55',
  '8': '54|27,73 44,68 51,54 45,39 54,23 48,6 27,-1 6,6 0,23 9,39 3,54 10,68|27,60 34,53 27,45 20,53|27,31 35,22 27,14 19,22',
  '9': '54|10,-1 31,-1 49,27 54,50 44,67 27,73 9,67 0,50 5,33 19,25 26,26|27,40 20,44 19,52 27,58 34,53 34,44',
  '!': '24|2,73 23,72 20,24 5,24/3,0 2,17 21,18 22,0',
  '?': '51|0,50 6,66 24,73 42,68 50,53 45,40 33,32 32,24 14,24 14,36 27,45 31,52 25,57 19,54 18,46/13,0 13,17 32,18 32,0',
  '.': '20|0,0 1,18 20,18 19,0', ',': '20|2,18 20,18 18,1 6,-14 -2,-10 5,1', "'": '20|1,73 20,72 15,45 6,45',
  '-': '34|0,27 1,44 34,45 33,28', ':': '20|0,8 1,26 20,26 19,8/1,42 0,60 19,60 20,42', '/': '38|0,-5 19,77 38,77 18,-5',
  '+': '46|15,11 15,26 0,27 1,43 15,43 15,58 31,59 31,43 46,43 45,27 31,27 31,11',
  '&': '60|61,0 38,0 32,6 22,-1 8,3 0,15 3,29 13,38 7,50 10,65 25,73 40,67 44,53 36,42 30,37 37,27 43,36 58,30 48,15|25,60 30,54 24,46 20,53|21,29 30,18 23,13 17,18',
};
CUT['\u2019'] = CUT["'"];
/** pairs that leave a hole in a word, in grid units */
const KERN: Record<string, number> = { AY: -9, YA: -9, AT: -8, TA: -8, LT: -9, LY: -9, AV: -8, VA: -8, PA: -8, FA: -7, LV: -8, WA: -5, AW: -5, TO: -4, OT: -3, RT: -3, RY: -4, KO: -3, LO: -2, OV: -3, TE: -1, 'L\u2019': -10, "L'": -10, 'P.': -8 };

type Pt = [number, number]; interface Glyph { code: number; adv: number; con: Pt[][] }
const hash = (n: number) => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };
const area = (p: Pt[]) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0);

function glyphs(): Glyph[] {
  const out: Glyph[] = [];
  const add = (ch: string, code: number, k: number, seed: number) => {
    const [adv, ...parts] = CUT[ch].split('|'), con: Pt[][] = []; let n = seed * 977;
    parts.forEach((part, pi) => part.split('/').forEach((piece) => {
      const hole = pi > 0, pts = piece.trim().split(/\s+/).map((s): Pt => { const [x, y] = s.split(',').map(Number); return [Math.round((x + (hash(++n) - 0.5) * 2) * 10 * k + 31), Math.round((y + (hash(++n) - 0.5) * 2) * 10 * k)]; });
      if (area(pts) > 0 !== hole) pts.reverse(); con.push(pts); // TrueType fills clockwise, holes run the other way
    }));
    out.push({ code, adv: Math.round(+adv * 10 * k + 62), con });
  };
  for (const ch of Object.keys(CUT)) { const c = ch.charCodeAt(0); add(ch, c, 1, c); if (/[A-Z]/.test(ch)) add(ch, c + 32, 0.83, c + 500); }
  out.push({ code: 32, adv: 290, con: [] }, { code: 160, adv: 290, con: [] });
  return out.sort((a, b) => a.code - b.code);
}

class Buf {
  b: number[] = [];
  u8(...v: number[]) { for (const x of v) this.b.push(x & 255); return this; }
  u16(...v: number[]) { for (const x of v) this.b.push((x >> 8) & 255, x & 255); return this; }
  u32(...v: number[]) { for (const x of v) this.b.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); return this; }
  pad() { while (this.b.length % 4) this.b.push(0); return this; }
}

/** Minimal valid TrueType file from the polygons above. */
export function compileFont(): Uint8Array<ArrayBuffer> {
  const gs: Glyph[] = [{ code: -1, adv: 500, con: [] }, ...glyphs()], asc = 860, desc = -140; // centres the caps in the line box
  const glyf = new Buf(), loca = new Buf(), hmtx = new Buf(); let maxP = 0, maxC = 0, maxA = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0;
  for (const g of gs) {
    loca.u32(glyf.b.length); const all = g.con.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), lx = all.length ? Math.min(...xs) : 0;
    hmtx.u16(g.adv, lx); maxA = Math.max(maxA, g.adv); if (!all.length) continue;
    const bb = [lx, Math.min(...ys), Math.max(...xs), Math.max(...ys)]; x0 = Math.min(x0, bb[0]); y0 = Math.min(y0, bb[1]); x1 = Math.max(x1, bb[2]); y1 = Math.max(y1, bb[3]);
    maxP = Math.max(maxP, all.length); maxC = Math.max(maxC, g.con.length);
    glyf.u16(g.con.length, ...bb); let e = -1; for (const c of g.con) glyf.u16((e += c.length)); glyf.u16(0); for (const _ of all) glyf.u8(1);
    let p = 0; for (const x of xs) { glyf.u16(x - p); p = x; } p = 0; for (const y of ys) { glyf.u16(y - p); p = y; } glyf.pad();
  }
  loca.u32(glyf.b.length);
  const n = gs.length, idx = new Map(gs.map((g, i) => [g.code, i])), codes = gs.slice(1).map((g) => g.code), seg = codes.length + 1, p2 = 2 ** Math.floor(Math.log2(seg));
  const cmap = new Buf().u16(0, 1, 3, 1).u32(12).u16(4, 16 + 8 * seg, 0, seg * 2, p2 * 2, Math.log2(p2), (seg - p2) * 2, ...codes, 0xffff, 0, ...codes, 0xffff, ...codes.map((c, i) => i + 1 - c), 1, ...Array(seg).fill(0));
  const pairs: number[][] = [];
  for (const [k, v] of Object.entries(KERN)) for (const l of [k[0], k[0].toLowerCase()]) for (const r of [k[1], k[1].toLowerCase()]) { const a = idx.get(l.charCodeAt(0)), b = idx.get(r.charCodeAt(0)); if (a && b && !pairs.some((q) => q[0] === a && q[1] === b)) pairs.push([a, b, v * 9]); }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const k2 = 2 ** Math.floor(Math.log2(pairs.length));
  const kern = new Buf().u16(0, 1, 0, 14 + pairs.length * 6, 1, pairs.length, k2 * 6, Math.log2(k2), (pairs.length - k2) * 6, ...pairs.flat());
  const names = [[1, FACE], [2, 'Regular'], [3, FACE + ' 1'], [4, FACE], [5, 'Version 1.0'], [6, FACE]] as const, str = new Buf(), name = new Buf().u16(0, names.length, 6 + names.length * 12);
  for (const [id, s] of names) { name.u16(3, 1, 0x409, id, s.length * 2, str.b.length); for (const ch of s) str.u16(ch.charCodeAt(0)); } name.b.push(...str.b);
  const T: Record<string, Buf> = {
    'OS/2': new Buf().u16(4, Math.round(gs.reduce((s, g) => s + g.adv, 0) / n), 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 60, 260, 0).u8(...Array(10).fill(0)).u32(1, 0, 0, 0).u8(82, 79, 79, 84).u16(0x40, 32, 0x2019, asc, desc, 0, asc, -desc).u32(1, 0).u16(600, 720, 0, 32, 2),
    cmap, glyf,
    head: new Buf().u32(0x10000, 0x10000, 0, 0x5f0f3cf5).u16(3, 1000).u32(0, 0, 0, 0).u16(x0, y0, x1, y1, 0, 8, 2, 1, 0),
    hhea: new Buf().u32(0x10000).u16(asc, desc, 0, maxA, 0, 0, x1, 1, 0, 0, 0, 0, 0, 0, 0, n),
    hmtx, kern, loca, maxp: new Buf().u32(0x10000).u16(n, maxP, maxC, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0), name,
    post: new Buf().u32(0x30000, 0).u16(-80, 40).u32(0, 0, 0, 0, 0),
  };
  const tags = Object.keys(T), t2 = 2 ** Math.floor(Math.log2(tags.length)), out = new Buf().u32(0x10000).u16(tags.length, t2 * 16, Math.log2(t2), (tags.length - t2) * 16); let off = 12 + tags.length * 16;
  for (const t of tags) { const b = T[t], len = b.b.length; b.pad(); let sum = 0; for (let i = 0; i < b.b.length; i += 4) sum = (sum + ((b.b[i] << 24) | (b.b[i + 1] << 16) | (b.b[i + 2] << 8) | b.b[i + 3])) >>> 0; out.u8(...[...t].map((c) => c.charCodeAt(0))).u32(sum, off, len); off += b.b.length; }
  const file = new Uint8Array(off); file.set(out.b); let at = out.b.length; for (const t of tags) { file.set(T[t].b, at); at += T[t].b.length; } return file;
}

let done = false;
/** Safe to call twice. If a browser refuses the font the system stack takes over. */
export function installFont() {
  if (done || typeof document === 'undefined' || !('fonts' in document)) return; done = true;
  try { const f = new FontFace(FACE, compileFont().buffer); document.fonts.add(f); f.load().catch((e) => console.warn('Rootcut font rejected', e)); } catch (e) { console.warn('Rootcut font failed', e); }
}
