import { Color } from 'three';
import { col } from '../art/palette';
import type { ThemeId } from '../levels/types';
import { LEAF, PETAL, Q, STRAW } from './shapes';

export type Rgb = readonly [number, number, number];
type Range = readonly [number, number];
export const rgb = (...names: string[]): Rgb[] => names.map((n) => { const c = new Color(col(n)); return [c.r, c.g, c.b] as const; });

/** Pool indexes. */
export const CLOD = 0, SLICE = 1, LEAVES = 2, DROP = 3, QUAD = 4;
/** A particle recipe. p, q, r feed the shape shader (see shapes.ts); end = final size / first size. */
export interface Kind {
  pool: number; shape: number; colors: Rgb[]; life: Range; size: Range; end: number; attack: number; release: number; fade: number;
  grav: number; drag: number; spin: number; bounce: number; sway: number; alpha: number; p: Range; q: Range; r: number; stretch: number; roll: boolean;
}
const K = (pool: number, shape: number, colors: Rgb[], size: Range, life: Range, o: Partial<Kind> = {}): Kind =>
  ({ pool, shape, colors, size, life, end: 1, attack: 0.1, release: 0.35, fade: 0, grav: 0, drag: 0, spin: 0, bounce: 0.35, sway: 0, alpha: 1, p: [1, 1], q: [1, 1], r: -1, stretch: 0, roll: true, ...o });
const solid = { grav: 22, drag: 0.7, spin: 11 }, leafy = { grav: 7, drag: 2.4, spin: 6, sway: 1.1, r: 0, bounce: 0 }, flat = { attack: 0, release: 0, bounce: 0 };

const EARTH = rgb('soil', 'soil', 'bark', '#4d2c1a'), TOAST = rgb('oak', 'honey', 'bark', '#e8b468'), GREEN = rgb('leaf', 'moss', 'sprout'), WATER = rgb('#5cc4dd', '#8fdcee', '#3fa9c9');
export const PETALS = rgb('radish', 'turnip', 'butter', 'cream', 'carrot', 'tomato'), SEEDS = rgb('cream', 'mustard', 'bark', 'butter');

export const KIND = {
  // solids
  clod: K(CLOD, 0, EARTH, [0.07, 0.17], [0.55, 0.95], { ...solid, p: [0.7, 1], q: [0.8, 1.3] }),
  crumb: K(CLOD, 0, TOAST, [0.05, 0.15], [0.7, 1.2], { ...solid, p: [0.5, 0.9], q: [0.8, 1.4] }),
  slab: K(CLOD, 0, TOAST, [0.2, 0.36], [0.8, 1.2], { ...solid, p: [0.35, 0.5], q: [0.9, 1.4], spin: 7 }),
  slice: K(SLICE, 0, rgb('carrot', 'radish', 'beet', 'moss', 'carrot', 'tomato'), [0.15, 0.25], [0.75, 1.15], { ...solid, p: [0.26, 0.36], q: [0.55, 0.85], drag: 1 }),
  leaf: K(LEAVES, LEAF, GREEN, [0.3, 0.52], [0.8, 1.4], { ...leafy, p: [0.3, 1], q: [0.42, 0.6] }),
  deadLeaf: K(LEAVES, LEAF, rgb('mustard', 'bark', 'moss', 'terracotta'), [0.32, 0.55], [1, 1.8], { ...leafy, p: [0.6, 1.4], q: [0.42, 0.6] }),
  leafBit: K(LEAVES, LEAF, GREEN, [0.24, 0.4], [0.45, 0.8], { ...leafy, p: [0.3, 1], q: [0.4, 0.6], spin: 12 }),
  petal: K(LEAVES, PETAL, PETALS, [0.2, 0.34], [1.6, 3], { ...leafy, grav: 6, p: [0.5, 1.3], q: [0.75, 1], spin: 5, sway: 1.5, release: 0.2 }),
  straw: K(LEAVES, STRAW, rgb('butter', 'honey', 'cream'), [0.25, 0.4], [1, 2], { ...leafy, p: [0.2, 0.8], q: [0.16, 0.22] }),
  sprout: K(LEAVES, LEAF, rgb('leaf', 'sprout'), [1, 1.35], [0.75, 0.95], { p: [-0.5, -0.3], q: [0.44, 0.52], r: 1, attack: 0.3, release: 0.3, bounce: 0 }),
  seed: K(DROP, 0, SEEDS, [0.13, 0.22], [1.4, 2.4], { grav: 13, drag: 1.1, p: [0.9, 1.2], q: [0, 1], release: 0.2, stretch: 0.01 }),
  drop: K(DROP, 1, WATER, [0.18, 0.42], [0.6, 1.1], { grav: 24, drag: 0.25, p: [0.9, 1.1], bounce: -1, stretch: 0.07, attack: 0.05 }),
  // quads
  puff: K(QUAD, Q.PUFF, [], [0.22, 0.36], [0.4, 0.65], { end: 1.8, attack: 0.18, release: 0, drag: 5, grav: -1.2, spin: 0.8, alpha: 0.95, bounce: 0 }),
  brown: K(QUAD, Q.PUFF, rgb('bark', 'soil', '#7d5233'), [0.45, 0.8], [0.7, 1.15], { end: 1.7, attack: 0.15, release: 0, drag: 3.4, grav: -2.4, spin: 0.7, bounce: 0 }),
  foam: K(QUAD, Q.PUFF, rgb('#dff6fa', 'white'), [0.2, 0.36], [0.35, 0.6], { end: 1.5, attack: 0.15, release: 0, drag: 4, grav: 2, bounce: 0 }),
  steam: K(QUAD, Q.STEAM, rgb('white', 'cream'), [0.45, 0.8], [1, 1.7], { end: 2.4, attack: 0.1, release: 0, fade: 0.6, drag: 1.6, grav: -2.2, roll: false, alpha: 0.85, bounce: 0 }),
  stink: K(QUAD, Q.STEAM, rgb('leaf', 'sprout'), [0.5, 0.8], [1.2, 1.9], { end: 2, attack: 0.15, release: 0, fade: 0.6, drag: 1.4, grav: -1.5, roll: false, alpha: 0.8, bounce: 0 }),
  ring: K(QUAD, Q.RING, [], [0.4, 0.4], [0.36, 0.42], { ...flat, end: 3, fade: 0.45, alpha: 0.85, p: [0.34, 0.34] }),
  spring: K(QUAD, Q.RING, rgb('sprout', 'butter', 'radish'), [0.95, 1.05], [0.5, 0.55], { ...flat, attack: 0.4, end: 1.5, fade: 0.35, drag: 5, p: [0.42, 0.42] }),
  ripple: K(QUAD, Q.RIPPLE, rgb('#eafcff'), [0.5, 0.5], [0.8, 0.95], { ...flat, end: 4, fade: 0.6, alpha: 0.9 }),
  burst: K(QUAD, Q.BURST, rgb('tomato', 'radish', 'beet'), [1.35, 1.35], [0.36, 0.4], { ...flat, attack: 0.22, end: 1.25, p: [0.16, 0.16] }),
  clang: K(QUAD, Q.CLANG, rgb('steel', '#8fd3e8'), [0.7, 0.7], [0.34, 0.36], { ...flat, attack: 0.12, end: 2, fade: 0.25 }),
  streak: K(QUAD, Q.STREAK, rgb('cream', 'white', 'butter'), [0.05, 0.09], [0.22, 0.36], { ...flat, fade: 0.5, drag: 3, p: [0.6, 1], alpha: 0.85, stretch: 0 }),
  spike: K(QUAD, Q.STREAK, rgb('butter', 'cream', 'honey'), [0.07, 0.11], [0.2, 0.3], { ...flat, fade: 0.3, drag: 7, p: [0.35, 0.55] }),
  glint: K(QUAD, Q.GLINT, rgb('butter', 'honey', '#ffdc7a'), [0.22, 0.4], [0.45, 0.8], { attack: 0.25, release: 0.5, drag: 2.5, spin: 1.6, bounce: 0 }),
  swish: K(QUAD, Q.SWISH, rgb('white', 'cream'), [0.6, 0.75], [0.28, 0.36], { ...flat, end: 1.4, fade: 0.5, spin: 17, alpha: 0.8, p: [0.12, 0.16] }),
  fly: K(QUAD, Q.FLY, rgb('ink'), [0.11, 0.15], [1.8, 2.8], { attack: 0.08, release: 0.12, drag: 2.2, bounce: 0, roll: false }),
  // ambient only
  mote: K(QUAD, Q.MOTE, [], [0.07, 0.15], [1, 1], { alpha: 0.85, sway: 0.35 }),
  haze: K(QUAD, Q.STEAM, rgb('white', 'cream'), [0.9, 2], [1, 1], { alpha: 0.32, sway: 0.25, roll: false }),
  driftPetal: K(LEAVES, PETAL, rgb('radish', 'turnip', 'cream', 'butter'), [0.15, 0.26], [1, 1], { p: [0.5, 1.3], q: [0.75, 1], r: 0, spin: 1.6, sway: 0.7 }),
  driftLeaf: K(LEAVES, LEAF, GREEN, [0.2, 0.36], [1, 1], { p: [0.4, 1.2], q: [0.42, 0.6], r: 0, spin: 1.8, sway: 0.8 }),
  chaff: K(LEAVES, STRAW, rgb('butter', 'honey', 'cream'), [0.16, 0.3], [1, 1], { p: [0.2, 0.8], q: [0.16, 0.24], r: 0, spin: 2.2, sway: 0.6 }),
} satisfies Record<string, Kind>;

export interface Drift { kind: Kind; n: number; colors: Rgb[]; wind: readonly [number, number, number] }
export interface ThemeFx { dust: Rgb[]; drift: Drift[] }
const D = (kind: Kind, n: number, wind: readonly [number, number, number], ...names: string[]): Drift => ({ kind, n, wind, colors: names.length ? rgb(...names) : kind.colors });
const TAN = rgb('#d9b98a', '#c9a271', '#ead2a8'), FLOUR = rgb('#fbeccb', '#ecd6ab', '#fff6e4'), MOSSY = rgb('#cfd9a4', '#b7c48a', '#e4e6c2');

/** What gets kicked up underfoot and what floats in the air, per theme. */
export const THEME_FX: Record<ThemeId, ThemeFx> = {
  garden: { dust: TAN, drift: [D(KIND.mote, 69, [0.5, 0.06, 0.2], 'butter', 'honey', 'cream'), D(KIND.driftPetal, 18, [0.9, -0.35, 0.3])] },
  kitchen: { dust: FLOUR, drift: [D(KIND.mote, 81, [0.12, -0.05, 0.1], 'cream', 'white'), D(KIND.haze, 6, [0.1, 0.3, 0])] },
  windmill: { dust: FLOUR, drift: [D(KIND.mote, 51, [1.4, -0.05, 0.4], 'cream', 'butter'), D(KIND.chaff, 36, [2, -0.25, 0.6])] },
  pond: { dust: MOSSY, drift: [D(KIND.mote, 60, [0.2, 0.1, 0.1], 'sprout', 'butter'), D(KIND.haze, 8, [0.3, 0.04, 0.1]), D(KIND.driftPetal, 18, [0.5, -0.3, 0.2], 'radish', 'cream', 'turnip')] },
  breakfast: { dust: FLOUR, drift: [D(KIND.mote, 54, [0.1, 0.12, 0], 'cream', 'butter'), D(KIND.haze, 12, [0.1, 0.55, 0.05])] },
  salad: { dust: MOSSY, drift: [D(KIND.mote, 39, [0.2, 0.02, 0.1], 'cream', 'sprout'), D(KIND.driftLeaf, 27, [0.5, -0.5, 0.2])] },
  patch: { dust: TAN, drift: [D(KIND.mote, 60, [0.4, 0.05, 0.2], 'butter', 'honey'), D(KIND.driftPetal, 32, [0.8, -0.35, 0.3])] },
  sunny: { dust: TAN, drift: [D(KIND.mote, 87, [0.25, 0.16, 0.1], 'butter', 'honey', 'cream'), D(KIND.driftPetal, 14, [0.6, -0.25, 0.2], 'butter', 'cream')] },
  soup: { dust: FLOUR, drift: [D(KIND.haze, 20, [0.1, 0.85, 0.05]), D(KIND.mote, 33, [0.1, 0.3, 0], 'cream', 'honey')] },
  beanstalk: { dust: MOSSY, drift: [D(KIND.driftLeaf, 30, [0.9, -0.55, 0.3]), D(KIND.haze, 10, [1.1, 0, 0.3], 'white'), D(KIND.mote, 36, [0.9, 0.05, 0.3], 'cream', 'butter')] },
};
