import { ad, Pad, sweep, type Buf } from './dsp';

/** The junkyard-farm band. Each player renders one note or hit into a fresh buffer. */
export type Ins = 'ban' | 'mut' | 'jug' | 'kaz' | 'hum' | 'stomp' | 'clap' | 'spoon' | 'board' | 'pot' | 'pan' | 'lid' | 'can' | 'seed';
type Hit = (p: Pad, at: number, g: number, n?: number) => void;

export const hit: Record<'stomp' | 'clap' | 'spoon' | 'board' | 'pot' | 'pan' | 'lid' | 'can' | 'seed', Hit> = {
  // boot on a barn floor: body, plank knock, dust
  stomp: (p, at, g) => { const r = p.rng, k = r.range(0.95, 1.05); p.tone(at, 0.3, sweep(150 * k, 52 * k, 0.026), ad(0.0015, 0.075, 1.1 * g)); p.modes(at, 0.4 * g, [[188 * k, 1, 0.035], [331 * k, 0.6, 0.02], [702 * k, 0.25, 0.01]]); p.noise(at, 0.08, 'lp', 1500, 0.7, ad(0.0008, 0.012, 0.45 * g)); },
  // four farmhands who almost agree on the beat
  clap: (p, at, g) => { const r = p.rng; for (let i = 0; i < 4; i++) p.noise(at + i * 0.0085 + r() * 0.004, 0.16, 'bp', r.range(1050, 1700), 1.7, ad(0.0006, i === 3 ? 0.032 : 0.006, 0.8 * g)); p.noise(at + 0.02, 0.18, 'bp', 2600, 0.8, ad(0.002, 0.03, 0.16 * g)); },
  spoon: (p, at, g) => { const r = p.rng, k = r.range(0.94, 1.07); for (const [t, a] of [[0, 1], [0.011 + r() * 0.004, 0.5]]) p.modes(at + t, 0.45 * a * g, [[2140 * k, 0.8, 0.012], [3380 * k, 1, 0.016], [4910 * k, 0.6, 0.011], [7030 * k, 0.35, 0.007]]); p.noise(at, 0.02, 'hp', 3800, 0.8, ad(0.0004, 0.003, 0.35 * g)); },
  // thimbles dragged over the ribs
  board: (p, at, g) => { const r = p.rng, n = r.int(7, 9), len = r.range(0.075, 0.1); for (let i = 0; i < n; i++) { const u = i / n; p.noise(at + u * len, 0.02, 'bp', 2100 + 1900 * u, 2.2, ad(0.0006, 0.0045, (0.5 + 0.5 * u) * g)); } p.modes(at + len, 0.12 * g, [[1240, 1, 0.018]]); },
  pot: (p, at, g, n = 0) => { const f = [392, 494, 587, 740][n & 3] * p.rng.range(0.995, 1.005); p.modes(at, 0.5 * g, [[f, 1, 0.14], [f * 2.07, 0.5, 0.09], [f * 3.31, 0.35, 0.05], [f * 4.92, 0.2, 0.03]]); p.noise(at, 0.02, 'bp', 2500, 1, ad(0.0004, 0.004, 0.3 * g)); },
  pan: (p, at, g) => { const k = p.rng.range(0.98, 1.02); p.modes(at, 0.45 * g, [[283 * k, 0.9, 0.2], [611 * k, 1, 0.26], [1047 * k, 0.6, 0.17], [1713 * k, 0.45, 0.12], [2630 * k, 0.3, 0.07]]); p.noise(at, 0.03, 'bp', 1800, 0.9, ad(0.0004, 0.006, 0.4 * g)); },
  lid: (p, at, g) => { const r = p.rng, m: [number, number, number][] = []; for (let i = 0; i < 16; i++) m.push([r.range(620, 1100) * 1.24 ** i, r.range(0.4, 1) / (1 + i * 0.09), r.range(0.14, 0.4) / (1 + i * 0.07)]); p.modes(at, 0.16 * g, m); p.noise(at, 0.6, 'hp', 4200, 0.7, ad(0.001, 0.13, 0.3 * g)); },
  can: (p, at, g) => { const k = p.rng.range(0.985, 1.015); p.modes(at, 0.45 * g, [[561 * k, 1, 0.05], [843 * k, 0.9, 0.055], [1690 * k, 0.35, 0.03], [2710 * k, 0.2, 0.018]]); p.noise(at, 0.015, 'bp', 3000, 1, ad(0.0004, 0.003, 0.3 * g)); },
  seed: (p, at, g) => { for (let i = 0; i < 9; i++) p.noise(at + p.rng() * 0.035, 0.02, 'bp', p.rng.range(4800, 8000), 2.5, ad(0.001, 0.004, p.rng.range(0.4, 1) * g)); },
};

/** seconds, loudness, how many takes per hit */
const TAKES: Partial<Record<Ins, [number, number, number]>> = { stomp: [0.4, 0.2, 3], clap: [0.3, 0.14, 4], spoon: [0.15, 0.09, 4], board: [0.2, 0.1, 3], pot: [0.9, 0.14, 4], pan: [1.4, 0.14, 2], lid: [1.6, 0.12, 2], can: [0.4, 0.12, 2], seed: [0.08, 0.06, 4] };
export const takes = (i: Ins) => TAKES[i]?.[2] ?? 0;
/** longest held note in seconds */
export const HOLD: Partial<Record<Ins, number>> = { kaz: 1.65, hum: 2.45, jug: 1.3 };

/** n = midi note for strings, jug and kazoo; take (or pot size) for percussion. */
export function renderNote(sr: number, ins: Ins, n: number): Buf {
  const seed = n * 31 + ins.charCodeAt(0) * 7 + ins.charCodeAt(1);
  if (ins === 'ban') { const t = Math.max(0.45, 1.25 - (n - 50) * 0.018), p = new Pad(sr, t * 1.25, seed); p.pluck(0, n, 1, t, 0.72); return p.done(0.16); }
  if (ins === 'mut') { const p = new Pad(sr, 0.26, seed); p.pluck(0, n, 1, 0.17, 0.42, 0.7); return p.done(0.16); }
  if (ins === 'jug') { const p = new Pad(sr, HOLD.jug!, seed); p.jug(0, n, HOLD.jug!); return p.done(0.16); }
  if (ins === 'kaz' || ins === 'hum') { const h = ins === 'hum', len = HOLD[ins]!, p = new Pad(sr, len, seed); p.kazoo(0, n, len, 1, h ? 0.86 : 0.06, h ? 0.5 : 1.1, h ? 0.07 : 0.018); return p.done(0.13); }
  const [sec, loud] = TAKES[ins]!, p = new Pad(sr, sec, seed); hit[ins](p, 0, 1, n); return p.done(loud);
}
