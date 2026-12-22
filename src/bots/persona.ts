import { clamp, lerp, type Rng } from '../core/rng';

/** Who a bot is. Skill sets how good, the seed sets what kind. Everything is 0..1 unless noted. */
export interface Persona {
  skill: number;
  /** seconds between seeing and doing */
  react: number;
  /** takes narrow windows instead of waiting them out */
  brave: number;
  /** misjudges take-offs, timing and edges */
  clumsy: number;
  /** dives at people */
  rowdy: number;
  /** jumps and dives for no reason */
  showoff: number;
  /** stops to look at things */
  dawdle: number;
  /** likes to root in place when something big comes */
  planter: number;
  /** usual side of the course, -1..1 */
  lane: number;
  /** share of top speed it bothers to use */
  pace: number;
}
export function makePersona(rng: Rng, skill: number): Persona {
  const s = clamp(skill, 0, 1), rare = (p: number) => (rng.chance(p) ? rng.range(0.6, 1) : rng.range(0, 0.25));
  return {
    skill: s, react: lerp(0.3, 0.05, s) * rng.range(0.75, 1.35), brave: rng(), clumsy: (1 - s) * rng.range(0.6, 1.2),
    rowdy: rare(0.22), showoff: rare(0.25), dawdle: rare(0.22) * lerp(1, 0.35, s), planter: rng(), lane: rng.range(-1, 1), pace: lerp(rng.range(0.86, 1), 1, s),
  };
}
/** Roughly normal, sd about 1, never beyond 3. */
export const gauss = (rng: Rng) => (rng() + rng() + rng() + rng() - 2) * 1.73;
