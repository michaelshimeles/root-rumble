import type { LevelDef } from '../levels/types';
import type { Rng } from '../core/rng';
/** A full tournament ("harvest"): 24 in, four rounds, one Top Crop. */
export const QUOTAS = [16, 9, 5, 1];
export function planHarvest(levels: LevelDef[], rng: Rng): LevelDef[] {
  const finals = levels.filter((l) => l.final), rest = levels.filter((l) => !l.final), races = rng.shuffle(rest.filter((l) => l.kind === 'race')), others = rng.shuffle(rest.filter((l) => l.kind !== 'race'));
  const plan = [races[0], others[0] ?? races[1], rng.chance(0.65) ? races[others[0] ? 1 : 2] : others[1], rng.pick(finals)].filter(Boolean);
  const pad = rest.filter((l) => !plan.includes(l)); while (plan.length < 4 && pad.length) plan.unshift(pad.shift()!); return plan;
}
/** Quotas for any field size; small fields play fewer rounds. The last one is always 1. */
export function quotasFor(n: number): number[] {
  if (n >= 20) return [Math.round(n * 0.667), Math.round(n * 0.375), 5, 1];
  if (n >= 10) return [Math.ceil(n * 0.6), Math.ceil(n * 0.3), 1];
  return n >= 4 ? [Math.ceil(n * 0.6), 1] : [1];
}
