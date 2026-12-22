/** Bone slots shared by every rootling. L is -X, R is +X (the character's own left and right). */
export const B = {
  hip: 0, mid: 1, up: 2, hat: 3, crown: 4, footL: 5, footR: 6, armL: 7, armR: 8, handL: 9, handR: 10, tail: 11, tailTip: 12, mound: 13, cloth: 14,
  eyeL: 15, eyeR: 16, pupL: 17, pupR: 18, swirlL: 19, swirlR: 20, arcL: 21, arcR: 22, sqzL: 23, sqzR: 24, browL: 25, browR: 26, mouth: 27, mouthO: 28, frown: 29, shades: 30,
  /** leaf i uses leaf + 2i (root) and leaf + 2i + 1 (tip) */
  leaf: 31,
} as const;
export const MAX_LEAVES = 7;
export const BONES = B.leaf + MAX_LEAVES * 2;
/** -1 hangs off the mesh itself */
export const PARENT: number[] = [];
PARENT[B.hip] = PARENT[B.footL] = PARENT[B.footR] = PARENT[B.mound] = -1;
PARENT[B.mid] = PARENT[B.tail] = B.hip; PARENT[B.tailTip] = B.tail; PARENT[B.up] = B.mid; PARENT[B.hat] = PARENT[B.cloth] = B.up; PARENT[B.crown] = B.hat;
PARENT[B.armL] = PARENT[B.armR] = B.mid; PARENT[B.handL] = B.armL; PARENT[B.handR] = B.armR;
for (let i = B.eyeL; i <= B.shades; i++) PARENT[i] = B.mid;
PARENT[B.pupL] = PARENT[B.swirlL] = B.eyeL; PARENT[B.pupR] = PARENT[B.swirlR] = B.eyeR;
for (let i = 0; i < MAX_LEAVES; i++) { PARENT[B.leaf + i * 2] = B.crown; PARENT[B.leaf + i * 2 + 1] = B.leaf + i * 2; }
