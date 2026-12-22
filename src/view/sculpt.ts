import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from 'three';

/** Every non-body vertex samples this white strip at the bottom of the skin texture, so one material covers the whole character. */
export const STRIP = 0.03;
const WHITE_U = 0.5, WHITE_V = STRIP * 0.4;

const colors = new Map<string, Color>();
/** Cached linear colour. Treat as read-only. */
export const C = (hex: string): Color => { let c = colors.get(hex); if (!c) colors.set(hex, (c = new Color(hex))); return c; };
export const mix = (a: Color, b: Color, t: number) => new Color().lerpColors(a, b, t < 0 ? 0 : t > 1 ? 1 : t);
export const shade = (a: Color, k: number) => a.clone().multiplyScalar(k);
export const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Vertex under construction. g = gloss channel stored in colour alpha: 1 matte, near 0 wet, exactly 0 glows (eye highlights). */
export interface Pt { p: Vector3; c: Color; g: number; u: number; v: number }
export type Weigh = (p: Vector3, o: { a: number; b: number; w: number }) => void;

const _p = new Vector3(), _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _n = new Vector3(), _ctr = new Vector3();

/** Accumulates parts into one skinned, vertex-coloured geometry. */
export class Sculpt {
  p: number[] = []; n: number[] = []; c: number[] = []; uv: number[] = []; si: number[] = []; sw: number[] = []; ix: number[] = [];
  /** applied to every new vertex */
  m = new Matrix4();
  private weigh: Weigh = (_q, o) => { o.a = o.b = 0; o.w = 0; };
  /** every lattice so far, so coarser index lists can be read off later */
  private nets: { base: number; nu: number; nv: number; at: number; flip: boolean }[] = []; private net0 = 0;
  private v0 = 0; private i0 = 0; private flipped = false; private o = { a: 0, b: 0, w: 0 };

  rigid(b: number) { this.weigh = (_q, o) => { o.a = o.b = b; o.w = 0; }; return this; }
  /** blend from bone a to bone b by a function of the bind position */
  blend(a: number, b: number, w: (p: Vector3) => number) { this.weigh = (q, o) => { o.a = a; o.b = b; o.w = Math.min(1, Math.max(0, w(q))); }; return this; }
  weights(w: Weigh) { this.weigh = w; return this; }

  vert(q: Pt): number {
    _p.copy(q.p).applyMatrix4(this.m);
    this.p.push(_p.x, _p.y, _p.z); this.n.push(0, 1, 0); this.c.push(q.c.r, q.c.g, q.c.b, q.g); this.uv.push(q.u, q.v);
    this.weigh(_p, this.o); this.si.push(this.o.a, this.o.b, 0, 0); this.sw.push(1 - this.o.w, this.o.w, 0, 0);
    return this.p.length / 3 - 1;
  }
  /** (nu+1) x (nv+1) lattice of quads. */
  grid(nu: number, nv: number, fn: (u: number, v: number, o: Pt) => void) {
    const base = this.p.length / 3, q: Pt = { p: new Vector3(), c: C('#ffffff'), g: 1, u: WHITE_U, v: WHITE_V };
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { q.g = 1; q.u = WHITE_U; q.v = WHITE_V; fn(i / nu, j / nv, q); this.vert(q); }
    this.nets.push({ base, nu, nv, at: this.ix.length, flip: false });
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; this.tri(a, b, d); this.tri(a, d, c); }
    return this;
  }
  private at(i: number, o: Vector3) { return o.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]); }
  tri(a: number, b: number, c: number) {
    this.at(a, _a); this.at(b, _b).sub(_a); this.at(c, _c).sub(_a);
    if (_b.cross(_c).lengthSq() > 1e-14) this.ix.push(a, b, c);
  }
  /** Close the current part: orient it outward (or along `hint` for open patches) and smooth its normals across coincident vertices. */
  end(hint?: Vector3) {
    const nv = this.p.length / 3; let vol = 0; _ctr.set(0, 0, 0);
    for (let i = this.v0; i < nv; i++) _ctr.add(this.at(i, _p)); _ctr.divideScalar(Math.max(1, nv - this.v0));
    for (let i = this.i0; i < this.ix.length; i += 3) {
      this.at(this.ix[i], _a); this.at(this.ix[i + 1], _b); this.at(this.ix[i + 2], _c);
      _n.subVectors(_b, _a).cross(_p.subVectors(_c, _a)); vol += hint ? _n.dot(hint) : _n.dot(_a.sub(_ctr));
    }
    this.flipped = vol < 0; if (this.flipped) for (let i = this.i0; i < this.ix.length; i += 3) { const t = this.ix[i + 1]; this.ix[i + 1] = this.ix[i + 2]; this.ix[i + 2] = t; }
    const key = new Map<number, number>(), group: number[] = [], sum: number[] = [];
    for (let i = this.v0; i < nv; i++) {
      this.at(i, _p); const k = (Math.round(_p.x * 4000) + 2e4) * 1.6e9 + (Math.round(_p.y * 4000) + 2e4) * 4e4 + Math.round(_p.z * 4000) + 2e4;
      let g = key.get(k); if (g === undefined) { g = sum.length / 3; key.set(k, g); sum.push(0, 0, 0); } group.push(g);
    }
    for (let i = this.i0; i < this.ix.length; i += 3) {
      this.at(this.ix[i], _a); this.at(this.ix[i + 1], _b); this.at(this.ix[i + 2], _c); _n.subVectors(_b, _a).cross(_p.subVectors(_c, _a));
      for (let j = 0; j < 3; j++) { const g = group[this.ix[i + j] - this.v0] * 3; sum[g] += _n.x; sum[g + 1] += _n.y; sum[g + 2] += _n.z; }
    }
    for (let i = this.v0; i < nv; i++) { const g = group[i - this.v0] * 3; _n.set(sum[g], sum[g + 1], sum[g + 2]).normalize(); this.n[i * 3] = _n.x; this.n[i * 3 + 1] = _n.y; this.n[i * 3 + 2] = _n.z; }
    for (; this.net0 < this.nets.length; this.net0++) this.nets[this.net0].flip = this.flipped;
    this.v0 = nv; this.i0 = this.ix.length; return this;
  }
  /** Coarser triangles for the lattices whose full version starts at index `from` up to `to`: every k-th row and column of the same vertices. */
  coarse(k: number, from: number, to: number): number[] {
    const keep = this.ix, line = (n: number) => { const by = Math.min(k, Math.max(1, Math.floor(n / 3))), o: number[] = []; for (let i = 0; i < n; i += by) o.push(i); if (o.length > 2 && n - o[o.length - 1] < by * 0.6) o.pop(); o.push(n); return o; }; this.ix = [];
    for (const g of this.nets) {
      if (g.at < from || g.at >= to) continue; const U = line(g.nu), R = line(g.nv), W = g.nu + 1;
      for (let r = 0; r < R.length - 1; r++) for (let q = 0; q < U.length - 1; q++) { const a = g.base + R[r] * W + U[q], b = g.base + R[r] * W + U[q + 1], c = g.base + R[r + 1] * W + U[q], d = g.base + R[r + 1] * W + U[q + 1]; if (g.flip) { this.tri(a, d, b); this.tri(a, c, d); } else { this.tri(a, b, d); this.tri(a, d, c); } }
    }
    const out = this.ix; this.ix = keep; return out;
  }

  /** Round tube along a path; r(s) is the radius, squash flattens it along the frame normal. */
  tube(path: Vector3[], sides: number, r: (s: number) => number, col: (s: number, a: number) => Color, g = 1) {
    const F = frames(path), n = path.length - 1;
    this.grid(sides, n, (u, v, o) => { const f = F[Math.round(v * n)], a = u * Math.PI * 2, R = r(v); o.p.copy(f.p).addScaledVector(f.x, Math.cos(a) * R).addScaledVector(f.y, Math.sin(a) * R); o.c = col(v, a); o.g = g; });
    return this;
  }
  /** Ellipsoid, optionally warped. fn gets the unit direction and may move the point. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, nu: number, nv: number, col: (d: Vector3) => Color, g = 1, warp?: (p: Vector3, d: Vector3) => void) {
    const d = new Vector3();
    this.grid(nu, nv, (u, v, o) => { const a = u * Math.PI * 2, e = v * Math.PI, s = Math.sin(e); d.set(s * Math.sin(a), -Math.cos(e), -s * Math.cos(a)); o.p.set(cx + d.x * rx, cy + d.y * ry, cz + d.z * rz); warp?.(o.p, d); o.c = col(d); o.g = g; });
    return this;
  }
  /** Surface of revolution about Y from [radius, y] pairs. */
  lathe(pts: readonly (readonly [number, number])[], nu: number, col: (i: number, a: number) => Color, g = 1, warp?: (p: Vector3, i: number, a: number) => void) {
    const n = pts.length - 1;
    this.grid(nu, n, (u, v, o) => { const i = Math.round(v * n), a = u * Math.PI * 2, [r, y] = pts[i]; o.p.set(r * Math.sin(a), y, -r * Math.cos(a)); warp?.(o.p, i, a); o.c = col(i, a); o.g = g; });
    return this;
  }

  build(): BufferGeometry {
    const b = new BufferGeometry();
    b.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); b.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    b.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 4)); b.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    b.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(this.si), 4)); b.setAttribute('skinWeight', new BufferAttribute(new Float32Array(this.sw), 4));
    b.setIndex(this.p.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(this.ix), 1) : new BufferAttribute(new Uint16Array(this.ix), 1));
    return b;
  }
}

/** Twist-free frames along a polyline. */
export function frames(path: Vector3[]) {
  const out: { p: Vector3; t: Vector3; x: Vector3; y: Vector3 }[] = []; let x = new Vector3();
  path.forEach((p, i) => {
    const t = new Vector3().subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
    if (!i) x.crossVectors(Math.abs(t.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), t).normalize(); else x = x.clone().addScaledVector(t, -x.dot(t)).normalize();
    out.push({ p, t, x, y: new Vector3().crossVectors(t, x) });
  });
  return out;
}

export interface Blade {
  at: Vector3; /** heading around Y, 0 = -Z */ az: number; /** angle from vertical at the root and tip */ a0: number; a1: number; len: number;
  w: (s: number) => number; /** half thickness */ th?: number; cup?: number; ruffle?: number; waves?: number; segs?: number; ring?: number;
  col: (s: number, across: number) => Color; g?: number; /** sideways curl, radians over the length */ curl?: number; bend?: number;
}
/** Puffy leaf: a flattened closed tube following an arc. Returns the centre line so bones can be placed on it. */
export function blade(s: Sculpt, b: Blade): Vector3[] {
  const N = b.segs ?? 7, K = b.ring ?? 6, th = b.th ?? 0.018, line: Vector3[] = [], dirs: Vector3[] = [], sides: Vector3[] = []; let p = b.at.clone();
  const M = 24;
  for (let i = 0; i <= M; i++) {
    const t = i / M, a = b.a0 + (b.a1 - b.a0) * Math.pow(t, b.bend ?? 1), az = b.az + (b.curl ?? 0) * t, d = V(Math.sin(a) * Math.sin(az), Math.cos(a), -Math.sin(a) * Math.cos(az));
    line.push(p.clone()); dirs.push(d); sides.push(V(Math.cos(az), 0, Math.sin(az))); p = p.clone().addScaledVector(d, b.len / M);
  }
  const nrm = new Vector3();
  s.grid(K, N, (u, v, o) => {
    const i = Math.round(v * M), a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), w = b.w(v); nrm.crossVectors(sides[i], dirs[i]);
    const lift = sa * th * Math.min(1, w * 14 + 0.12) + (b.cup ?? 0) * ca * ca * w + (b.ruffle ? Math.sin(v * (b.waves ?? 4) * Math.PI * 2 + (ca > 0 ? 0 : 1.7)) * b.ruffle * ca * ca * Math.min(1, v * 3) : 0);
    o.p.copy(line[i]).addScaledVector(sides[i], ca * w).addScaledVector(nrm, lift); o.c = b.col(v, ca); o.g = b.g ?? 0.8;
  });
  return line;
}
