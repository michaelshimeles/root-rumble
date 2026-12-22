import { DoubleSide, Group, Mesh, MeshStandardMaterial } from 'three';
import { Finishes } from './batch';
import { daisy, flowerpot, mushroom, tuft } from './props';

const M = [new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), new MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }), new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 }), new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: DoubleSide })];
/**
 * Menu vignette: a soil mound to stand on (flat top at y = 0, radius 1.2), flowerpots, a trowel, tufts and seedlings.
 * Five metres wide, four draw calls. Free it with group.traverse(o => o.geometry?.dispose()).
 */
export function menuStage(): Group {
  const S = new Finishes(), m = S.matte, g = new Group(); g.name = 'menu-stage';
  // mound, with a grass skirt that hides where it floats
  m.lathe([[0, -3.2], [2.2, -3], [3.3, -2.1], [3.75, -1.1], [3.4, -0.62], [2.5, -0.3], [1.7, -0.08], [1.25, -0.01], [0, 0]], '#4a2a1a', {}, { seg: 40, to: '#8a5636' }); m.lathe([[3.72, -1.25], [3.95, -1.0], [3.7, -0.66], [3.0, -0.4], [2.55, -0.31]], '#4f8f34', {}, { seg: 40, to: '#8fc24a' });
  for (let i = 0; i < 46; i++) { const a = i * 2.399, r = 1.35 + ((i * 7) % 11) * 0.12, y = -0.03 - (r - 1.25) * 0.24; m.ball(0.05 + ((i * 5) % 4) * 0.025, i % 3 ? '#6b4128' : '#a8764c', { x: Math.sin(a) * r, z: Math.cos(a) * r, y, sy: 0.75 }, { seg: 6 }); }
  for (let i = 0; i < 34; i++) { const a = i * 2.399 + 0.4, r = 2.55 + ((i * 5) % 7) * 0.17; if (Math.cos(a) > 0.55 && r < 3) continue; S.leaf.in({ x: Math.sin(a) * r, z: Math.cos(a) * r, y: -0.34 - (r - 2.5) * 0.24, s: 0.055 + ((i * 3) % 5) * 0.012 }, () => tuft(S.leaf, 9, 7, i, '#3f8a34', '#b9dc5a')); }
  // pots: one standing with a sprouting carrot, one tipped over and spilling soil
  S.in({ x: -2.05, y: -0.28, z: -0.75, ry: 0.3, rz: 0.03 }, () => { flowerpot(S, 0.62); m.lathe([[0, 1.0], [0.22, 1.06], [0.2, 1.2], [0, 1.24]], '#ff7f32', {}, { seg: 16 }); S.leaf.in({ y: 1.18, s: 0.1 }, () => tuft(S.leaf, 9, 11, 2, '#3f9a3c', '#a9da58')); });
  S.in({ x: 2.15, y: -0.02, z: -0.55, ry: 0.75, rz: -1.42 }, () => flowerpot(S, 0.5, '#d9774a')); m.ball(0.62, '#5a3522', { x: 2.75, y: -0.42, z: -0.2, sy: 0.32, sx: 1.25 }, { seg: 14, to: '#7a4c30' }); S.in({ x: -2.72, y: -0.42, z: 0.1, ry: 1, rz: 0.05 }, () => flowerpot(S, 0.34, '#c8623a')); S.leaf.in({ x: -2.72, y: 0.12, z: 0.1, s: 0.062 }, () => daisy(S.leaf, 13, '#ffd4e0', '#ffb52e'));
  // trowel stuck in the soil
  S.in({ x: 1.42, y: -0.42, z: -1.15, ry: -0.5, rx: -0.14, rz: -0.24, s: 0.074 }, () => { S.metal.slab([[0, -3], [4.4, 4], [4.6, 11], [2.6, 13.4], [-2.6, 13.4], [-4.6, 11], [-4.4, 4]], 0.7, '#c4d0d2', {}, { bevel: 0.3 }); S.metal.tube([[0, 12, 0], [0, 16, 1.2], [0, 19, 0]], 0.7, 0.7, '#c4d0d2'); S.gloss.lathe([[0.9, 18.6], [1.5, 19.4], [1.3, 23], [1.9, 28], [1.4, 30.4], [0, 31]], '#e4572e'); S.gloss.ring(1.5, 0.3, '#ffd166', { y: 19.4 }, { seg: 14 }); });
  // seed marker, seedlings, daisies, a toadstool
  S.in({ x: -1.5, y: -0.2, z: -1.6, ry: 0.3, rz: 0.1 }, () => { m.box(0.09, 1.1, 0.05, '#c98d53'); m.box(0.72, 0.46, 0.06, '#fff1d0', { y: 0.86 }, { r: 0.05 }); m.cyl(0.13, 0.02, 0.3, '#ff7f32', { x: 0, y: 1.2, z: 0.05, rz: Math.PI }, { seg: 8 }); for (const a of [-0.4, 0, 0.4]) S.leaf.leaf(0.16, 0.06, '#5aa63c', { y: 1.19, z: 0.05, rx: -1.5, rz: a }, { bend: 0, seg: 3 }); });
  for (const [x, z, s, r] of [[-1.42, 0.55, 0.32, 0.4], [1.5, 0.62, 0.36, 2], [0.2, -1.62, 0.34, 1], [-0.95, -1.2, 0.26, 3]]) S.leaf.in({ x, y: -0.1, z, ry: r, s }, () => { S.leaf.tube([[0, 0, 0], [0.04, 0.4, 0], [0, 0.8, 0]], 0.045, 0.035, '#8fcf5a', {}, { sides: 6 }); for (const q of [0, Math.PI]) S.leaf.leaf(0.62, 0.42, '#5fb03c', { y: 0.78, ry: q, rx: -0.5 }, { bend: 1.1, tipC: '#b9e06a', seg: 5 }); });
  for (const [x, z, h] of [[2.9, -1.1, 0.085], [-3.0, -0.75, 0.07], [2.62, 0.75, 0.05], [0.9, -2.55, 0.08]]) S.leaf.in({ x, y: -0.5, z, s: h, ry: x }, () => daisy(S.leaf, 13)); m.in({ x: -2.3, y: -0.38, z: 1.0, rz: 0.1 }, () => mushroom(m, 0.55, '#e8432e')); m.in({ x: -2.02, y: -0.32, z: 1.2, rz: -0.14 }, () => mushroom(m, 0.34, '#e8432e'));
  [S.matte, S.gloss, S.metal, S.leaf].forEach((b, i) => { if (b.empty) return; const x = new Mesh(b.build(), M[i]); x.castShadow = x.receiveShadow = true; g.add(x); }); return g;
}
