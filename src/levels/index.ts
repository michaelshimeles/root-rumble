import type { LevelDef } from './types';
/** One file per level; each default-exports a LevelDef. A broken level is skipped, not fatal. */
const loaders: Record<string, () => Promise<{ default: LevelDef }>> = {
  sprinkler: () => import('./sprinkler'), rollingpin: () => import('./rollingpin'), windmill: () => import('./windmill'), pond: () => import('./pond'), breakfast: () => import('./breakfast'),
  salad: () => import('./salad'), whack: () => import('./whack'), sunbeam: () => import('./sunbeam'), soup: () => import('./soup'), beanstalk: () => import('./beanstalk'),
};
export const LEVEL_IDS = Object.keys(loaders);
export async function loadLevels(ids = LEVEL_IDS): Promise<LevelDef[]> {
  const r = await Promise.allSettled(ids.map((i) => loaders[i]())); r.forEach((x, i) => { if (x.status === 'rejected') console.error('level failed to load:', ids[i], x.reason); });
  return r.flatMap((x) => (x.status === 'fulfilled' ? [x.value.default] : []));
}
