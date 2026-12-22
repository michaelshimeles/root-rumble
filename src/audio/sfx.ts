import type { EventKind } from '../physics/world';
import { hit } from './band';
import { ad, hump, line, Pad, sweep, type Buf } from './dsp';
import type { UiSound } from './audio';
import type { EMOTES } from '../net/protocol';

/** Every one-shot in the game. Musical ones are written in C and pitched to the band's current key at play time. */
type Vow = [number, number];
const EE: Vow = [420, 2900], AH: Vow = [950, 1650], OH: Vow = [620, 1050], OO: Vow = [430, 900], EH: Vow = [720, 2250], UH: Vow = [760, 1350];
const { sin, exp, PI } = Math, TAU = PI * 2;

export type Squeak = 'yip' | 'hup' | 'oof' | 'waa' | 'whee' | 'yay' | 'hey' | 'nngh' | 'ooh';
export type Emote = (typeof EMOTES)[number];
export type Bank = EventKind | UiSound | Squeak | Emote;
interface Recipe { takes: number; sec: number; loud: number; make: (p: Pad, k: number) => void }

const strum = (p: Pad, at: number, notes: number[], g: number, gap = 0.012, ring = 0.8) => notes.forEach((n, i) => p.pluck(at + i * gap, n, g, ring, 0.72, i ? 0.4 : 1));
const boing = (p: Pad, at: number, dur: number, f0: number, f1: number, g: number, wob = 25) =>
  p.tone(at, dur, (t) => (f1 + (f0 - f1) * exp(-t / (dur * 0.22))) * (1 + 0.16 * exp(-t / (dur * 0.35)) * sin(TAU * wob * t)), ad(0.003, dur * 0.27, g), [1, 0.5, 0.34, 0.16, 0.1]);
const cork = (p: Pad, at: number, f: number, g: number) => { p.tone(at, 0.05, sweep(f * 0.45, f, 0.006), ad(0.001, 0.012, g)); p.noise(at, 0.02, 'bp', f * 2.4, 1.2, ad(0.0004, 0.003, g * 0.6)); };
const dirt = (p: Pad, at: number, dur: number, n: number, g: number) => { for (let i = 0; i < n; i++) p.noise(at + dur * p.rng() ** 1.6, 0.03, 'bp', p.rng.range(500, 2600), 1.6, ad(0.0008, p.rng.range(0.003, 0.009), g * p.rng.range(0.3, 1))); };
const bubble = (p: Pad, at: number, f: number, g: number, d = 0.03) => p.tone(at, d * 4, (t) => f * (1 + t * 9), ad(0.004, d, g));

export const RECIPES: Record<Bank, Recipe> = {
  // ------------------------------------------------ moves
  jump: { takes: 3, sec: 0.36, loud: 0.13, make: (p, k) => { cork(p, 0, 900 + k * 90, 0.8); boing(p, 0.006, 0.3, 175 + k * 10, 400 + k * 28, 0.75); } },
  land: { takes: 4, sec: 0.26, loud: 0.13, make: (p) => { p.tone(0, 0.16, sweep(165, 68, 0.018), ad(0.0015, 0.034, 1)); p.noise(0, 0.1, 'lp', 1100, 0.7, ad(0.001, 0.016, 0.8)); dirt(p, 0.01, 0.11, 7, 0.3); } },
  dive: { takes: 3, sec: 0.4, loud: 0.12, make: (p, k) => { p.noise(0, 0.36, 'bp', (t) => 480 + 1900 * sin(PI * Math.min(1, t / 0.3)) ** 2, 1.6, hump(0.05, 0.25, 0.36, 1)); p.tone(0, 0.15, sweep(720 + k * 40, 240, 0.045), ad(0.003, 0.035, 0.35), [1, 0.4]); } },
  flutter: { takes: 3, sec: 0.55, loud: 0.09, make: (p, k) => { let ph = 0; const sr = p.sr, am = (t: number) => { ph += (19 + k * 1.5 + 12 * t) / sr; return (0.5 - 0.5 * Math.cos(TAU * ph)) ** 2 * hump(0.03, 0.2, 0.5)(t); }; p.noise(0, 0.5, 'bp', (t) => 2300 + 1500 * t, 1.1, am); ph = 0; p.noise(0, 0.5, 'bp', 460, 1.5, (t) => 1.1 * am(t)); } },
  plant: { takes: 3, sec: 0.5, loud: 0.17, make: (p, k) => { p.tone(0, 0.32, sweep(210, 58, 0.022), ad(0.0015, 0.07, 1.1), [1, 0.3]); p.modes(0, 0.35, [[232 + k * 9, 1, 0.03], [421, 0.5, 0.016]]); p.noise(0, 0.14, 'lp', 900, 0.8, ad(0.001, 0.025, 0.9)); dirt(p, 0.02, 0.28, 16, 0.42); p.tone(0.05, 0.2, (t) => 96 + 14 * sin(TAU * 31 * t), hump(0.03, 0.12, 0.2, 0.18), [1, 0.7, 0.6, 0.5, 0.4]); } },
  unplant: { takes: 3, sec: 0.34, loud: 0.11, make: (p, k) => { p.tone(0, 0.09, (t) => 150 + 5200 * t, hump(0.03, 0.02, 0.09, 0.7), [1, 0.35]); cork(p, 0.085, 760 + k * 70, 1); dirt(p, 0.09, 0.2, 10, 0.34); } },
  // ------------------------------------------------ hits
  bonk: { takes: 4, sec: 0.42, loud: 0.19, make: (p, k) => { const f = 352 + k * 17; p.modes(0, 0.75, [[f, 1, 0.062], [f * 1.49, 0.75, 0.048], [f * 2.63, 0.42, 0.028], [f * 4.2, 0.28, 0.014], [f * 6.8, 0.16, 0.007]]); p.tone(0, 0.2, sweep(230, 88, 0.018), ad(0.001, 0.042, 0.75)); p.noise(0, 0.03, 'bp', 1900, 0.9, ad(0.0003, 0.005, 0.8)); p.modes(0.075, 0.16, [[f * 1.06, 1, 0.04], [f * 1.58, 0.6, 0.03]]); } },
  block: { takes: 3, sec: 0.7, loud: 0.16, make: (p, k) => { p.modes(0, 0.5, [[247 + k * 6, 1, 0.09], [523, 0.9, 0.16], [893, 0.55, 0.12], [1490, 0.35, 0.07], [2410, 0.2, 0.03]]); p.tone(0, 0.2, sweep(180, 70, 0.02), ad(0.001, 0.05, 0.9)); p.noise(0, 0.05, 'bp', 1400, 0.8, ad(0.0005, 0.008, 0.8)); dirt(p, 0.03, 0.18, 7, 0.22); } },
  shove: { takes: 3, sec: 0.34, loud: 0.15, make: (p, k) => { p.noise(0, 0.12, 'bp', sweep(1500, 420, 0.02), 0.9, ad(0.0008, 0.024, 1.1)); p.tone(0, 0.2, sweep(260, 92, 0.03), ad(0.002, 0.05, 0.8), [1, 0.3]); p.tone(0.03, 0.2, (t) => (330 + k * 22) * (1 + 0.35 * sin(TAU * 11 * t) * exp(-t / 0.08)), ad(0.012, 0.045, 0.3), [1, 0.6, 0.4, 0.3]); } },
  slam: { takes: 3, sec: 1.1, loud: 0.25, make: (p, k) => { p.tone(0, 0.7, sweep(128, 43, 0.05), ad(0.0015, 0.15, 0.95), [1, 0.45, 0.22]); p.modes(0, 0.5, [[139 + k * 5, 1, 0.09], [262, 1.1, 0.07], [477, 1, 0.045], [911, 0.8, 0.024], [1640, 0.5, 0.012]]); p.noise(0, 0.5, 'lp', sweep(4600, 420, 0.05), 0.7, ad(0.0006, 0.08, 1.7)); p.modes(0.055, 0.09, [[611, 1, 0.16], [1052, 0.7, 0.13], [1730, 0.5, 0.09], [2630, 0.4, 0.05]]); dirt(p, 0.05, 0.55, 22, 0.3); } },
  // ------------------------------------------------ gadgets
  bounce: { takes: 3, sec: 0.62, loud: 0.17, make: (p, k) => { p.tone(0, 0.09, sweep(260, 105, 0.02), ad(0.001, 0.025, 0.9)); boing(p, 0.012, 0.56, 104 + k * 6, 292 + k * 20, 0.95, 17 + k); cork(p, 0, 520, 0.35); } },
  launch: { takes: 3, sec: 0.75, loud: 0.14, make: (p, k) => { p.modes(0, 0.4, [[512, 1, 0.04], [1310, 0.6, 0.03], [2870, 0.3, 0.02]]); p.noise(0, 0.6, 'bp', (t) => 500 + 3600 * t, 1.5, hump(0.02, 0.5, 0.6, 0.9)); p.tone(0.01, 0.58, (t) => 330 + k * 20 + 900 * (1 - exp(-t / 0.22)) + 14 * sin(TAU * 7 * t), hump(0.02, 0.4, 0.58, 0.42), [1, 0.12, 0.06]); } },
  // the toaster lever lets go: latch, spring, tray rattle, tiny bell
  pop: { takes: 3, sec: 0.85, loud: 0.17, make: (p, k) => { p.modes(0, 0.6, [[318, 1, 0.03], [742, 0.8, 0.03], [1583, 0.7, 0.026], [3127, 0.4, 0.014]]); p.noise(0, 0.05, 'bp', 2300, 0.9, ad(0.0004, 0.008, 1)); p.tone(0.004, 0.32, (t) => 145 * (1 + 0.5 * exp(-t / 0.05)) * (1 + 0.1 * sin(TAU * 38 * t)), ad(0.002, 0.065, 0.7), [1, 0.6, 0.5, 0.35, 0.3, 0.2]); for (let i = 1; i < 5; i++) p.modes(0.035 + i * 0.027 + p.rng() * 0.008, 0.2 / i, [[930, 1, 0.022], [2210, 0.8, 0.016]]); p.modes(0.02, 0.13, [[2093 + k * 30, 1, 0.2], [5610, 0.4, 0.08]]); } },
  // something big and round is let out of a pipe
  fire: { takes: 3, sec: 0.95, loud: 0.15, make: (p, k) => { const f = 118 + k * 9; p.tone(0, 0.3, (t) => f * (1 + 0.7 * exp(-t / 0.02)), ad(0.004, 0.075, 1), [1, 0.5, 0.3, 0.12]); p.noise(0, 0.2, 'bp', f * 4.1, 3.5, ad(0.003, 0.04, 1.6)); let ph = 0; p.noise(0.08, 0.82, 'lp', 340, 0.9, (t) => { ph += (13 - 5 * t) / p.sr; return (0.35 + 0.65 * Math.abs(sin(PI * ph))) * hump(0.08, 0.6, 0.82, 0.75)(t); }); } },
  splash: { takes: 3, sec: 0.95, loud: 0.17, make: (p) => { p.noise(0, 0.5, 'bp', sweep(2700, 800, 0.09), 0.6, ad(0.004, 0.085, 1.2)); p.noise(0.03, 0.75, 'hp', 3300, 0.7, ad(0.05, 0.14, 0.24)); p.tone(0, 0.2, sweep(240, 84, 0.04), ad(0.003, 0.06, 0.8)); for (let i = 0; i < 9; i++) bubble(p, 0.07 + p.rng() * 0.5, p.rng.range(330, 1150), p.rng.range(0.12, 0.34)); } },
  crumble: { takes: 4, sec: 0.7, loud: 0.15, make: (p) => { const r = p.rng; for (let i = 0; i < 24; i++) { const at = 0.42 * r() ** 1.9, g = (1 - at) * r.range(0.3, 1); p.modes(at, 0.36 * g, [[r.range(420, 980), 1, 0.013], [r.range(1200, 2400), 0.8, 0.008]]); p.noise(at, 0.03, 'bp', r.range(1200, 4200), 1.3, ad(0.0004, 0.005, 0.7 * g)); } p.tone(0, 0.2, sweep(190, 80, 0.03), ad(0.001, 0.045, 0.6)); } },
  // ------------------------------------------------ milestones
  fall: { takes: 3, sec: 0.85, loud: 0.11, make: (p, k) => { p.tone(0, 0.78, (t) => (1150 + k * 60) * exp(-t * 1.75) + 16 * sin(TAU * 6.5 * t), hump(0.03, 0.35, 0.78, 0.7), [1, 0.14, 0.09]); p.noise(0, 0.78, 'bp', (t) => 2600 * exp(-t * 1.6), 2, hump(0.05, 0.4, 0.78, 0.22)); } },
  respawn: { takes: 3, sec: 0.7, loud: 0.11, make: (p, k) => { [0, 0.075, 0.145].forEach((t, i) => cork(p, t, [520, 690, 930][i] + k * 30, 0.6 + i * 0.15)); boing(p, 0.15, 0.3, 300, 640, 0.35, 21); dirt(p, 0, 0.25, 8, 0.22); [79, 84].forEach((n, i) => p.pluck(0.2 + i * 0.07, n, 0.55, 0.35, 0.7, 0.3)); } },
  checkpoint: { takes: 1, sec: 0.9, loud: 0.13, make: (p) => { hit.can(p, 0, 0.7); p.pluck(0, 67, 0.8, 0.5, 0.7); p.pluck(0.095, 72, 0.9, 0.7, 0.75); p.pluck(0.19, 76, 1, 0.7, 0.8); hit.pot(p, 0.19, 0.5, 2); } },
  score: { takes: 3, sec: 0.5, loud: 0.1, make: (p, k) => { const f = [1046.5, 1174.7, 1318.5][k]; p.modes(0, 0.5, [[f, 1, 0.09], [f * 2.76, 0.3, 0.04], [f * 1.5, 0.35, 0.07]]); cork(p, 0, 1300, 0.35); p.pluck(0.045, [84, 86, 88][k], 0.5, 0.3, 0.7, 0); } },
  finish: { takes: 2, sec: 1.1, loud: 0.13, make: (p, k) => { hit.pan(p, 0, 0.5); strum(p, 0, k ? [67, 72, 79] : [72, 76, 84], 0.8, 0.045); p.modes(0.1, 0.12, [[2093, 1, 0.25], [3140, 0.7, 0.18], [4186, 0.4, 0.12]]); } },
  // UI 'out' and the in-world 'out' share the compost heap; the UI one adds a deflating kazoo
  out: { takes: 2, sec: 1.75, loud: 0.17, make: (p, k) => { squelch(p, 0); p.kazoo(0.16, (t) => 64 - k + (t < 0.2 ? 0 : t < 0.42 ? -1.05 : -2.1) + 0.25 * sin(TAU * 6 * t) - Math.max(0, t - 0.5) ** 2 * 11, 1.25, 0.62, 0.1, 1.5); [40, 39, 36].forEach((n, i) => p.jug(0.16 + i * 0.21, n, i === 2 ? 0.6 : 0.17, 0.5)); p.tone(1.32, 0.2, sweep(170, 60, 0.05), ad(0.004, 0.05, 0.5), [1, 0.5, 0.3]); } },
  // ------------------------------------------------ menus and calls
  hover: { takes: 4, sec: 0.08, loud: 0.05, make: (p, k) => { p.modes(0, 0.5, [[1080 + k * 45, 1, 0.009], [2150, 0.4, 0.005]]); } },
  click: { takes: 3, sec: 0.3, loud: 0.11, make: (p, k) => { p.modes(0, 0.55, [[590 + k * 12, 1, 0.022], [1130, 0.6, 0.012]]); cork(p, 0, 1050, 0.4); p.pluck(0.018, 72, 0.7, 0.22, 0.6, 0.3); } },
  type: { takes: 4, sec: 0.06, loud: 0.05, make: (p, k) => { hit.spoon(p, 0, 0.5); p.modes(0, 0.4, [[820 + k * 60, 1, 0.006]]); } },
  tick: { takes: 1, sec: 0.6, loud: 0.17, make: (p) => { hit.stomp(p, 0, 0.8); hit.can(p, 0, 0.9); p.pluck(0, 67, 1, 0.4, 0.7); p.pluck(0.004, 60, 0.7, 0.4, 0.6); } },
  go: { takes: 1, sec: 1.5, loud: 0.22, make: (p) => { hit.stomp(p, 0, 1); hit.clap(p, 0, 0.9); hit.lid(p, 0, 0.6); strum(p, 0, [48, 55, 60, 64, 67, 72], 0.85, 0.009, 1); p.kazoo(0.02, (t) => 72 + 7 * (1 - exp(-t / 0.07)), 0.55, 0.55, 0, 3); hit.clap(p, 0.2, 0.6); hit.clap(p, 0.3, 0.8); hit.can(p, 0.2, 0.5); hit.can(p, 0.3, 0.6); p.jug(0, 36, 0.4, 0.7); } },
  safe: { takes: 1, sec: 1.9, loud: 0.19, make: (p) => { [60, 64, 67, 69, 72, 76, 79, 84].forEach((n, i) => p.pluck(i * 0.062, n, 0.62 + i * 0.05, 0.6, 0.78, 0.5)); strum(p, 0.52, [60, 67, 72, 76, 84], 0.8, 0.012, 1.1); hit.clap(p, 0.52, 0.7); hit.stomp(p, 0.52, 0.8); hit.spoon(p, 0.62, 0.7); hit.spoon(p, 0.7, 0.9); p.jug(0.52, 48, 0.5, 0.7); p.modes(0.53, 0.09, [[2093, 1, 0.35], [2637, 0.7, 0.3], [3136, 0.6, 0.25]]); } },
  roundover: { takes: 1, sec: 3.2, loud: 0.17, make: (p) => { const ring = (at: number, g: number, d: number) => p.modes(at, 0.3 * g, [[1187, 0.8, 0.5 * d], [2874, 1, 0.42 * d], [4391, 0.6, 0.3 * d], [5937, 0.4, 0.2 * d], [7613, 0.2, 0.12 * d]]); for (let i = 0; i < 9; i++) { ring(i * 0.078 + p.rng() * 0.006, 0.55 + 0.35 * (i & 1), 0.3); p.noise(i * 0.078, 0.01, 'hp', 4000, 0.8, ad(0.0003, 0.002, 0.3)); } ring(0.76, 1.2, 1); hit.stomp(p, 0, 0.7); hit.stomp(p, 0.76, 0.9); hit.clap(p, 0.76, 0.5); } },
  // washboard zip, spoon roll, lid crash, open question on the banjo
  reveal: { takes: 1, sec: 2.2, loud: 0.17, make: (p) => { for (let i = 0; i < 26; i++) { const u = i / 26; p.noise(0.5 * u ** 0.8, 0.02, 'bp', 1200 + 3600 * u, 2.4, ad(0.0006, 0.005, 0.35 + 0.65 * u)); } for (let i = 0; i < 12; i++) hit.spoon(p, 0.22 + i * 0.028, 0.25 + i * 0.05); p.tone(0, 0.54, line(150, 520, 0.5), hump(0.3, 0.04, 0.54, 0.22), [1, 0.4]); hit.lid(p, 0.55, 0.85); hit.stomp(p, 0.55, 1); strum(p, 0.55, [43, 55, 60, 62, 67, 74], 0.85, 0.014, 1.2); p.jug(0.55, 43, 0.6, 0.7); hit.pot(p, 0.86, 0.6, 1); hit.pot(p, 0.98, 0.7, 3); } },
  win: { takes: 1, sec: 3.3, loud: 0.2, make: (p) => { const T = 0.15, tune: [number, number, number][] = [[0, 67, 1], [1, 72, 1], [2, 76, 1], [3, 81, 2], [5, 79, 1], [6, 76, 1], [7, 79, 1], [8, 84, 7]]; for (const [s, n, d] of tune) { p.kazoo(s * T, n, d * T * 0.94, 0.42, 0, 1.1); p.kazoo(s * T + 0.01, n - (n === 81 ? 4 : n === 84 ? 5 : 3 + (n === 79 || n === 67 ? 0 : 1)), d * T * 0.94, 0.2, 0.1, 1); p.pluck(s * T, n, 0.6, 0.6, 0.75, 0.6); } [0, 3, 6, 8].forEach((s) => hit.stomp(p, s * T, 0.8)); [2, 5, 8, 10, 11, 12, 14].forEach((s) => hit.clap(p, s * T, 0.6)); ([[0, 48], [3, 41], [6, 43], [8, 48]] as const).forEach(([s, n]) => p.jug(s * T, n, s === 8 ? 1 : 0.38, 0.75)); hit.lid(p, 8 * T, 0.9); strum(p, 8 * T, [48, 60, 64, 67, 72, 76, 84], 0.7, 0.012, 1.3); for (let i = 0; i < 10; i++) hit.spoon(p, 8.5 * T + i * T * 0.5, 0.5); hit.pan(p, 15 * T, 0.7); hit.stomp(p, 15 * T, 0.9); } },
  // the garden gate: two soft notes up when someone comes in, two down when they go
  join: { takes: 1, sec: 0.8, loud: 0.075, make: (p) => { cork(p, 0, 640, 0.35); p.pluck(0.02, 67, 0.6, 0.5, 0.45, 0.2); p.pluck(0.13, 74, 0.75, 0.6, 0.5, 0.2); p.modes(0.13, 0.05, [[1174.7, 1, 0.16], [2349, 0.3, 0.07]]); } },
  leave: { takes: 1, sec: 0.8, loud: 0.06, make: (p) => { p.pluck(0, 69, 0.6, 0.45, 0.35, 0.2); p.pluck(0.14, 62, 0.7, 0.5, 0.3, 0.2); cork(p, 0.26, 380, 0.3); } },
  // ------------------------------------------------ emotes
  hello: { takes: 3, sec: 0.55, loud: 0.095, make: (p, k) => { const f = 430 + k * 40; p.voice(0, 0.15, (t) => f + 500 * t, hump(0.012, 0.06, 0.15), [[EH, EH], [UH, EH], [AH, EH]][k], 0.16); p.voice(0.16, 0.32, (t) => f * 1.5 - 380 * t + 14 * sin(TAU * 8 * t), hump(0.02, 0.18, 0.32), [[OH, OO], [OH, OH], [EH, OO]][k]); } },
  laugh: { takes: 3, sec: 0.95, loud: 0.09, make: (p, k) => { for (let i = 0; i < 6; i++) { const at = i * (0.118 + k * 0.008), f = (620 + k * 45) * (1 + 0.1 * sin(i * 2.2)) * (1 - 0.055 * i), g = 1 - i * 0.12; p.noise(at, 0.04, 'bp', 1900, 1, ad(0.006, 0.01, 0.2 * g)); p.voice(at + 0.018, 0.085, (t) => f * (1.12 - 2.4 * t), hump(0.01, 0.05, 0.085, g), [[EH, EE], [AH, EH], [EE, EE]][k]); } } },
  cry: { takes: 3, sec: 1.15, loud: 0.08, make: (p, k) => { const f = 600 + k * 50; p.voice(0, 0.5, (t) => f * (1 + 0.16 * sin(PI * Math.min(1, t / 0.5))) - 260 * t + 24 * sin(TAU * 7.5 * t), hump(0.05, 0.2, 0.5), [[OO, AH, OO], [UH, AH, OH], [EH, AH, OO]][k]); for (let i = 0; i < 3; i++) p.voice(0.56 + i * 0.16, 0.12, (t) => f * (0.92 - i * 0.09) - 420 * t, hump(0.02, 0.07, 0.12, 0.7 - i * 0.17), [UH, OO], 0.18); } },
  angry: { takes: 3, sec: 0.75, loud: 0.095, make: (p, k) => { p.voice(0, 0.46, (t) => 215 + k * 22 + 150 * t + 34 * sin(TAU * 29 * t), hump(0.03, 0.12, 0.46), [[UH, EH, UH], [OH, UH, EH], [UH, AH, UH]][k], 0.42); p.noise(0.45, 0.13, 'bp', sweep(2400, 1100, 0.05), 1.1, ad(0.006, 0.035, 0.75)); p.tone(0.47, 0.16, sweep(170, 72, 0.02), ad(0.002, 0.04, 0.7)); } },
  love: { takes: 3, sec: 1.1, loud: 0.08, make: (p, k) => { p.voice(0, 0.55, (t) => 470 + k * 35 + 210 * sin(PI * Math.min(1, t / 0.55) * 0.85) + 13 * sin(TAU * 6.5 * t), hump(0.07, 0.28, 0.55, 0.8), [[OO, AH, OH], [UH, AH, OO], [OO, OH, OH]][k], 0.08); [72, 76, 79].forEach((n, i) => p.pluck(0.2 + i * 0.09, n, 0.42, 0.6, 0.4, 0.1)); } },
  gg: { takes: 3, sec: 0.95, loud: 0.095, make: (p, k) => { hit.clap(p, 0, 0.55); hit.clap(p, 0.15, 0.65); hit.clap(p, 0.3, 0.75); [67, 72, 76].forEach((n, i) => p.pluck(i * 0.15, n, 0.55, 0.5, 0.6, 0.3)); p.voice(0.28, 0.4, (t) => 500 + k * 35 + 260 * Math.min(1, t / 0.09) + 16 * sin(TAU * 8 * t), hump(0.02, 0.2, 0.4, 0.7), [[EE, EH, EE], [EE, AH, AH], [OO, EH, EE]][k]); } },
  // ------------------------------------------------ vegetable voices, one take per throat type
  yip: { takes: 4, sec: 0.2, loud: 0.1, make: (p, k) => p.voice(0, 0.15, (t) => 470 + 340 * sin(PI * Math.min(1, t / 0.15) * 0.62), hump(0.012, 0.06, 0.15), [[UH, EE], [OO, EE], [EH, EE], [OO, EH]][k]) },
  hup: { takes: 4, sec: 0.22, loud: 0.1, make: (p, k) => { p.noise(0, 0.05, 'bp', 1700, 1, ad(0.008, 0.015, 0.35)); p.voice(0.02, 0.16, (t) => 520 - 900 * t, hump(0.012, 0.05, 0.16), [[UH, UH], [AH, OH], [EH, UH], [OH, OO]][k]); } },
  oof: { takes: 4, sec: 0.36, loud: 0.12, make: (p, k) => p.voice(0, 0.3, (t) => 640 * exp(-t * 3.1) + 36 * sin(TAU * 21 * t) * exp(-t / 0.1), hump(0.008, 0.18, 0.3), [[OH, OO], [AH, OO], [EH, OH], [UH, OO]][k], 0.22) },
  waa: { takes: 4, sec: 0.85, loud: 0.1, make: (p, k) => p.voice(0, 0.8, (t) => 760 * exp(-t * 1.15) + 30 * sin(TAU * 8.5 * t), hump(0.03, 0.4, 0.8), [[EH, AH, OO], [OO, AH, OH], [EE, AH, OO], [AH, OH, OO]][k]) },
  whee: { takes: 4, sec: 0.65, loud: 0.1, make: (p, k) => p.voice(0, 0.6, (t) => 520 + 480 * sin(PI * Math.min(1, t / 0.6) * 0.7) + 22 * sin(TAU * 9 * t), hump(0.03, 0.25, 0.6), [[OO, EE, EE], [OO, EH, EE], [OH, EE, EE], [OO, AH, EE]][k]) },
  yay: { takes: 4, sec: 0.6, loud: 0.11, make: (p, k) => p.voice(0, 0.52, (t) => 520 + 260 * Math.min(1, t / 0.09) + 20 * sin(TAU * 8 * t), hump(0.02, 0.24, 0.52), [[EE, EH, EE], [EE, AH, AH], [OO, EH, EE], [EE, AH, EH]][k]) },
  hey: { takes: 4, sec: 0.26, loud: 0.1, make: (p, k) => p.voice(0, 0.22, (t) => 560 + 170 * sin(PI * t / 0.22), hump(0.01, 0.1, 0.22), [[EH, EE], [AH, EE], [EH, EH], [UH, EE]][k], 0.2) },
  nngh: { takes: 4, sec: 0.32, loud: 0.09, make: (p, k) => p.voice(0, 0.28, (t) => 300 + 60 * t + 24 * sin(TAU * 27 * t), hump(0.03, 0.12, 0.28), [[OO, OO], [UH, OO], [OO, OH], [OH, OO]][k], 0.25) },
  ooh: { takes: 4, sec: 0.4, loud: 0.09, make: (p, k) => p.voice(0, 0.34, (t) => 420 + 320 * sin(PI * Math.min(1, t / 0.34) * 0.8), hump(0.04, 0.14, 0.34), [[OO, OO], [OO, OH], [OH, OO], [UH, OO]][k]) },
};
function squelch(p: Pad, at: number) {
  const r = p.rng; let ph = 0;
  p.noise(at, 0.42, 'bp', (t) => 1150 * exp(-t * 3.4) + 380 * Math.abs(sin(TAU * 7.5 * t)), 3.2, (t) => { ph += (24 - 26 * t) / p.sr; return (0.35 + 0.65 * Math.abs(sin(PI * ph))) * hump(0.012, 0.28, 0.42, 2.1)(t); });
  p.tone(at, 0.26, (t) => 205 * exp(-t * 5) + 38, ad(0.004, 0.07, 0.95), [1, 0.4, 0.2]);
  for (let i = 0; i < 7; i++) bubble(p, at + 0.06 + r() * 0.36, r.range(170, 520), r.range(0.2, 0.45), 0.024);
}
/** the in-world composting, without the kazoo */
export const COMPOST: Recipe = { takes: 3, sec: 0.75, loud: 0.18, make: (p) => squelch(p, 0) };

export function renderSfx(sr: number, r: Recipe, take: number): Buf { const p = new Pad(sr, r.sec, take * 101 + Math.round(r.sec * 1000)); r.make(p, take); return p.done(r.loud); }

// ---------------------------------------------------------------- how events use the bank
export interface Rule {
  /** loudness multiplier */ g: number; /** seconds between two of the same kind from other characters */ cd: number; /** most at once from others */ max: number;
  /** higher survives when voices run out */ pri: number; /** how the event's power changes [gain, pitch] */ pow?: (p: number) => [number, number];
  /** voice on top: sound, chance for me, chance for others */ say?: [Squeak, number, number]; /** pitch follows the band's key */ key?: boolean; /** carries across the garden */ far?: boolean;
}
const c01 = (v: number) => Math.max(0, Math.min(1, v));
export const RULES: Record<EventKind, Rule> = {
  jump: { g: 0.8, cd: 0.05, max: 3, pri: 3, say: ['yip', 0.4, 0.2] },
  land: { g: 0.75, cd: 0.05, max: 3, pri: 1, pow: (p) => [0.35 + 0.85 * c01((p - 3) / 18), 1.16 - 0.3 * c01((p - 3) / 24)] },
  dive: { g: 0.9, cd: 0.07, max: 2, pri: 3, say: ['hup', 0.7, 0.3] },
  bonk: { g: 1, cd: 0.04, max: 4, pri: 6, pow: (p) => [0.7 + 0.45 * c01((p - 5) / 12), 1.12 - 0.24 * c01((p - 5) / 14)], say: ['oof', 1, 0.6] },
  block: { g: 0.95, cd: 0.06, max: 2, pri: 6, say: ['nngh', 0.35, 0.1] },
  bounce: { g: 0.9, cd: 0.06, max: 3, pri: 4, pow: (p) => [0.6 + 0.4 * c01((p - 6) / 12), 1.42 - 0.5 * c01((p - 6) / 16)], say: ['ooh', 0.4, 0.15] },
  launch: { g: 0.85, cd: 0.08, max: 3, pri: 5, pow: (p) => [1, 0.86 + 0.28 * c01((p - 10) / 14)], say: ['whee', 0.9, 0.35] },
  flutter: { g: 0.9, cd: 0.09, max: 2, pri: 2 },
  plant: { g: 0.95, cd: 0.08, max: 2, pri: 4, say: ['nngh', 0.5, 0.15] },
  unplant: { g: 0.75, cd: 0.1, max: 1, pri: 1 },
  shove: { g: 0.9, cd: 0.06, max: 3, pri: 4, pow: (p) => [0.75 + 0.3 * c01((p - 6) / 10), 1.06 - 0.12 * c01((p - 6) / 10)], say: ['hey', 0.5, 0.35] },
  fall: { g: 0.85, cd: 0.12, max: 3, pri: 5, say: ['waa', 1, 0.65] },
  respawn: { g: 0.8, cd: 0.12, max: 2, pri: 2 },
  finish: { g: 0.95, cd: 0.12, max: 3, pri: 5, say: ['yay', 1, 0.8], key: true, far: true },
  out: { g: 1, cd: 0.1, max: 3, pri: 6, say: ['waa', 0.6, 0.5], far: true },
  checkpoint: { g: 0.9, cd: 0.25, max: 1, pri: 3, key: true },
  score: { g: 0.85, cd: 0.08, max: 2, pri: 3, key: true },
  slam: { g: 1, cd: 0.07, max: 3, pri: 5, far: true },
  splash: { g: 0.95, cd: 0.08, max: 3, pri: 4, far: true },
  pop: { g: 0.9, cd: 0.07, max: 3, pri: 4 },
  fire: { g: 0.85, cd: 0.08, max: 3, pri: 3 },
  crumble: { g: 0.9, cd: 0.05, max: 3, pri: 4, pow: (p) => [0.4 + 0.6 * c01(p), 1.5 - 0.55 * c01(p)] },
};
/** [gain, cooldown, music duck depth, duck seconds, in key] */
export const UI: Record<UiSound, [number, number, number, number, boolean]> = {
  hover: [1.5, 0.035, 0, 0, false], click: [1.3, 0.03, 0, 0, true], type: [1.1, 0.03, 0, 0, false], tick: [1.35, 0.1, 0.25, 0.25, true], go: [1.25, 0.2, 0.45, 0.7, true],
  safe: [1.2, 0.3, 0.55, 1.2, true], out: [1.05, 0.3, 0.6, 1.5, true], reveal: [1, 0.3, 0.55, 1.1, true], roundover: [1, 0.3, 0.55, 1.2, false], win: [1.1, 0.5, 0.75, 2.6, true],
  join: [1, 0.45, 0, 0, true], leave: [1, 0.45, 0, 0, true],
};
