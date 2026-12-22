import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, ExtrudeGeometry, LatheGeometry, Matrix3, Matrix4, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, BoxGeometry,
} from 'three';
import { col } from '../art/palette';
import { gather, type Cut } from '../kit/lod';
import { roundBox } from '../kit/roundbox';

export type C = string | Color;
export type P3 = [number, number, number];
/** Placement. Rotation order is heading (ry), then tilt (rx), then roll (rz). */
export interface T { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number; sx?: number; sy?: number; sz?: number }
/** `to` = colour at the top of the shape, `ao` = how much the bottom is darkened (0..1). */
export interface Paint { to?: C; ao?: number }

const _e = new Euler(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _v = new Vector3(), _n = new Vector3(), _m = new Matrix4(), _nm = new Matrix3();
export const toColor = (c: C) => (typeof c === 'string' ? new Color(col(c)) : c);
export const blend = (a: C, b: C, k: number) => toColor(a).clone().lerp(toColor(b), k);
export function compose(t: T, out = new Matrix4()): Matrix4 {
  const s = t.s ?? 1;
  return out.compose(_p.set(t.x ?? 0, t.y ?? 0, t.z ?? 0), _q.setFromEuler(_e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, 'YXZ')), _s.set(s * (t.sx ?? 1), s * (t.sy ?? 1), s * (t.sz ?? 1)));
}

/** Collects painted primitives into ONE vertex-coloured geometry (one draw call). Shapes sit on y = 0 unless noted. */
export class Batch {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private idx: number[] = [];
  /** the same shapes with fewer triangles, for copies far away */
  private lo: number[] = [];
  private stack = [new Matrix4()];
  constructor(private lod = true) {}
  get empty() { return !this.idx.length; }
  get tris() { return this.idx.length / 3; }
  in(t: T, f: () => void): this {
    this.stack.push(new Matrix4().multiplyMatrices(this.stack[this.stack.length - 1], compose(t, _m))); f(); this.stack.pop(); return this;
  }
  add(g: BufferGeometry, c: C, t: T = {}, o: Paint = {}, far?: number[]): this {
    const P = g.attributes.position, N = g.attributes.normal, base = this.pos.length / 3, m = new Matrix4().multiplyMatrices(this.stack[this.stack.length - 1], compose(t, _m));
    _nm.getNormalMatrix(m); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
    const a = toColor(c), b = o.to ? toColor(o.to) : a, ao = o.ao ?? 0, span = hi - lo || 1;
    for (let i = 0; i < P.count; i++) {
      const k = (P.getY(i) - lo) / span, d = 1 - ao * (1 - k) * (1 - k);
      _v.fromBufferAttribute(P, i).applyMatrix4(m); _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_n.x, _n.y, _n.z);
      this.col.push((a.r + (b.r - a.r) * k) * d, (a.g + (b.g - a.g) * k) * d, (a.b + (b.b - a.b) * k) * d);
    }
    const I = g.index, n = I ? I.count : P.count, flip = m.determinant() < 0;
    for (let i = 0; i < n; i += 3) {
      const x = I ? I.getX(i) : i, y = I ? I.getX(i + 1) : i + 1, z = I ? I.getX(i + 2) : i + 2;
      this.idx.push(base + x, base + (flip ? z : y), base + (flip ? y : z));
    }
    if (this.lod) {
      if (!far) { g.computeBoundingBox(); const s = g.boundingBox!.getSize(_v), of = n > 90 ? gather(g, Math.max(1e-3, Math.min(s.x, s.y, s.z) * 0.34)) : null; far = Array.from({ length: n }, (_, i) => { const v = I ? I.getX(i) : i; return of ? of[v] : v; }); }
      for (let i = 0; i < far.length; i += 3) { const x = far[i], y = far[i + 1], z = far[i + 2]; if (x !== y && y !== z && x !== z) this.lo.push(base + x, base + (flip ? z : y), base + (flip ? y : z)); }
    }
    g.dispose(); return this;
  }
  box(w: number, h: number, d: number, c: C, t: T = {}, o: Paint & { r?: number } = {}) {
    const r = Math.min(o.r ?? 0, w / 2.1, h / 2.1, d / 2.1), g = r > 0 ? roundBox(w, h, d, r) : new BoxGeometry(w, h, d);
    return this.add(g.translate(0, h / 2, 0), c, t, o);
  }
  /** Tapered cylinder: bottom radius r0, top radius r1. */
  cyl(r0: number, r1: number, h: number, c: C, t: T = {}, o: Paint & { seg?: number; open?: boolean } = {}) {
    return this.add(new CylinderGeometry(r1, r0, h, o.seg ?? 20, 1, o.open ?? false).translate(0, h / 2, 0), c, t, o);
  }
  /** Centred on the origin. */
  ball(r: number, c: C, t: T = {}, o: Paint & { seg?: number } = {}) { const s = o.seg ?? 16, h = Math.ceil(s * 0.65), w = s + 1; return this.add(new SphereGeometry(r, s, h), c, t, o, this.lod ? weave(steps(h, h > 4 ? 2 : 1), steps(s, s > 6 ? 2 : 1), (j, i) => j * w + i, true) : undefined); }
  /** Turned profile, [radius, y] from bottom to top. */
  lathe(pts: [number, number][], c: C, t: T = {}, o: Paint & { seg?: number } = {}) { return this.add(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), o.seg ?? 28), c, t, o); }
  /** Lies flat, centred on the origin. */
  ring(r: number, tube: number, c: C, t: T = {}, o: Paint & { seg?: number; arc?: number } = {}) { return this.add(new TorusGeometry(r, tube, 8, o.seg ?? 28, o.arc ?? Math.PI * 2).rotateX(Math.PI / 2), c, t, o); }
  /** Flat outline in XY, extruded along z and centred on it. */
  slab(pts: [number, number][], depth: number, c: C, t: T = {}, o: Paint & { bevel?: number } = {}) {
    const b = o.bevel ?? 0, s = new Shape(pts.map(([x, y]) => new Vector2(x, y)));
    return this.add(new ExtrudeGeometry(s, { depth, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2 }).translate(0, 0, -depth / 2), c, t, o);
  }
  /** Smooth stem through points with a radius that goes from r0 to r1. */
  tube(pts: P3[], r0: number, r1: number, c: C, t: T = {}, o: Paint & { seg?: number; sides?: number } = {}) {
    const curve = new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), n = o.seg ?? pts.length * 4, k = o.sides ?? 8, f = curve.computeFrenetFrames(n, false), P: number[] = [], N: number[] = [], I: number[] = [];
    for (let i = 0; i <= n; i++) {
      const at = curve.getPointAt(i / n), r = r0 + (r1 - r0) * (i / n);
      for (let j = 0; j < k; j++) {
        const a = (j / k) * Math.PI * 2; _n.copy(f.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i], Math.sin(a));
        P.push(at.x + _n.x * r, at.y + _n.y * r, at.z + _n.z * r); N.push(_n.x, _n.y, _n.z);
        if (i < n) { const p = i * k + j, q = i * k + ((j + 1) % k); I.push(p, q, p + k, q, q + k, p + k); }
      }
    }
    return this.add(raw(P, N, I), c, t, o, this.lod ? weave(steps(n, n > 3 ? 2 : 1), steps(k, k > 5 ? 2 : 1), (i, j) => i * k + (j % k)) : undefined);
  }
  /** Leaf or petal growing along +z from the origin, face up. bend = total droop in radians, cup = how folded it is. Needs a double-sided material. */
  leaf(len: number, width: number, c: C, t: T = {}, o: Paint & { bend?: number; cup?: number; tip?: number; seg?: number; tipC?: C } = {}) {
    const n = o.seg ?? 6, bend = o.bend ?? 0.7, cup = o.cup ?? 0.25, tip = o.tip ?? 1, P: number[] = [], I: number[] = []; let y = 0, z = 0;
    for (let i = 0; i <= n; i++) {
      const u = i / n, w = (width / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, tip) * 0.96 + 0.04)), 0.8), a = bend * (u - 0.25);
      if (i) { y -= Math.sin(a) * (len / n); z += Math.cos(a) * (len / n); }
      for (const s of [-1, 0, 1]) P.push(s * w, y + Math.abs(s) * w * cup, z);
      if (i < n) for (const j of [0, 1]) { const p = i * 3 + j; I.push(p, p + 3, p + 1, p + 1, p + 3, p + 4); }
    }
    const g = raw(P, null, I); g.computeVertexNormals(); const far = this.lod ? weave(steps(n, n > 4 ? 2 : n > 2 ? n / 2 : 1).map(Math.round), [0, 2], (i, j) => i * 3 + j, true) : undefined;
    if (o.tipC) { // colour along the length instead of by height
      const a = toColor(c), b = toColor(o.tipC), at = this.col.length; this.add(g, c, t, o, far);
      for (let i = 0; i < P.length / 3; i++) { const k = Math.floor(i / 3) / n; this.col[at + i * 3] = a.r + (b.r - a.r) * k; this.col[at + i * 3 + 1] = a.g + (b.g - a.g) * k; this.col[at + i * 3 + 2] = a.b + (b.b - a.b) * k; }
      return this;
    }
    return this.add(g, c, t, o, far);
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3)); const n = this.idx.length, X = new (this.pos.length / 3 > 65535 ? Uint32Array : Uint16Array)(n + this.lo.length); X.set(this.idx); X.set(this.lo, n); g.setIndex(new BufferAttribute(X, 1));
    g.computeBoundingSphere(); g.setDrawRange(0, n); if (this.lo.length && this.lo.length < n * 0.8) g.userData.cuts = [{ start: 0, count: n, cell: 0 }, { start: n, count: this.lo.length, cell: g.boundingSphere!.radius * 0.027 }] satisfies Cut[]; return g;
  }
}
const steps = (n: number, by: number) => { const o: number[] = []; for (let i = 0; i < n; i += by) o.push(i); o.push(n); return o; };
/** Quads between picked rows and columns of a lattice, wound like the full one. */
function weave(rows: number[], cols: number[], at: (row: number, col: number) => number, turned = false) {
  const I: number[] = []; for (let r = 0; r < rows.length - 1; r++) for (let q = 0; q < cols.length - 1; q++) { const a = at(rows[r], cols[q]), b = at(rows[r], cols[q + 1]), c = at(rows[r + 1], cols[q]), d = at(rows[r + 1], cols[q + 1]); if (turned) I.push(a, c, b, b, c, d); else I.push(a, b, c, b, d, c); } return I;
}
function raw(P: number[], N: number[] | null, I: number[]) {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); if (N) g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setIndex(I); return g;
}

/** One batch per finish. Props paint into whichever finishes they need. */
export class Finishes {
  matte: Batch; gloss: Batch; metal: Batch; leaf: Batch; glow: Batch;
  constructor(lod = false) { this.matte = new Batch(lod); this.gloss = new Batch(lod); this.metal = new Batch(lod); this.leaf = new Batch(lod); this.glow = new Batch(lod); }
  /** Same transform for every finish. */
  in(t: T, f: () => void): this { let g = f; for (const b of new Set([this.matte, this.gloss, this.metal, this.leaf, this.glow])) { const prev = g; g = () => void b.in(t, prev); } g(); return this; }
  /** Every finish lands in the same batch; for instanced props. */
  static single() { const s = new Finishes(true); s.gloss = s.metal = s.leaf = s.glow = s.matte; return s; }
}
