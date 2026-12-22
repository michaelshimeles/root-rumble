import { Color, MeshStandardMaterial, type MeshStandardMaterialParameters } from 'three';

/** Golden-hour garden + farmhouse kitchen. Warm, earthy, saturated. Use these names everywhere. */
export const PAL = {
  cream: '#fff1d0', butter: '#ffd166', mustard: '#f2a516', carrot: '#ff7f32', tomato: '#e8432e', beet: '#a3214f',
  radish: '#ef4a78', leaf: '#6fbf3c', moss: '#3f8f3a', pine: '#1f5d3f', sprout: '#b5df5a', soil: '#6b4128', bark: '#8f5a34',
  oak: '#c98d53', honey: '#ffb52e', terracotta: '#d0673f', clay: '#b4512f', slate: '#4f5d63', steel: '#b9c6c9', ink: '#2b2118',
  sky: '#8fd3e8', pond: '#3aa6a6', denim: '#33628c', plum: '#6b3a78', turnip: '#c9a2dd', white: '#ffffff', jam: '#b3123f', gingham: '#e4572e',
} as const;
export type PalName = keyof typeof PAL;
export const col = (c: string) => (c in PAL ? PAL[c as PalName] : c);

const cache = new Map<string, MeshStandardMaterial>();
/** Shared material by palette name or hex. Shared materials get merged into few draw calls, so reuse them. */
export function mat(color: string, o: MeshStandardMaterialParameters = {}): MeshStandardMaterial {
  const key = color + JSON.stringify(o);
  let m = cache.get(key);
  if (!m) { m = new MeshStandardMaterial({ color: new Color(col(color)), roughness: 0.72, metalness: 0, ...o }); cache.set(key, m); }
  return m;
}
