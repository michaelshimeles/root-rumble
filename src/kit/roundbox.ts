import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';

/** Corner directions of a unit box with two rounding steps; every rounded box in the game is this one, stretched. */
let mould: { sign: Int8Array; nor: Float32Array; axes: Uint8Array } | null = null;
function make() {
  const g = new BoxGeometry(1, 1, 1, 5, 5, 5), P = g.attributes.position, I = g.index!, n = I.count, sign = new Int8Array(n * 3), nor = new Float32Array(n * 3), axes = new Uint8Array(n); g.dispose();
  for (let i = 0; i < n; i++) {
    const v = I.getX(i), p = [P.getX(v), P.getY(v), P.getZ(v)], q = p.map((x) => x - Math.sign(x) * 0.1), l = Math.hypot(q[0], q[1], q[2]);
    for (let k = 0; k < 3; k++) { sign[i * 3 + k] = Math.sign(p[k]); nor[i * 3 + k] = q[k] / l; } axes[i] = Math.floor(i / (n / 6));
  } return (mould = { sign, nor, axes });
}
/** Same triangles as three's RoundedBoxGeometry(w, h, d, 2, r) in a fraction of the time. Texture coordinates are plain box mapping. */
export function roundBox(w: number, h: number, d: number, r: number): BufferGeometry {
  const { sign: S, nor, axes } = mould ?? make(), n = axes.length, P = new Float32Array(n * 3), U = new Float32Array(n * 2), half = [w / 2 - r, h / 2 - r, d / 2 - r], size = [w, h, d];
  for (let i = 0; i < n * 3; i += 3) { P[i] = half[0] * S[i] + nor[i] * r; P[i + 1] = half[1] * S[i + 1] + nor[i + 1] * r; P[i + 2] = half[2] * S[i + 2] + nor[i + 2] * r; }
  for (let i = 0; i < n; i++) { const f = axes[i], a = f < 2 ? 2 : 0, b = f === 2 || f === 3 ? 2 : 1, u = P[i * 3 + a] / size[a], v = P[i * 3 + b] / size[b]; U[i * 2] = 0.5 + (f === 0 || f === 5 ? -u : u); U[i * 2 + 1] = 0.5 + (f === 2 ? -v : v); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('normal', new BufferAttribute(nor.slice(), 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); return g;
}
