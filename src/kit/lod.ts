/**
 * Draws less without looking different: static scenery is cut into chunks that can leave the frame, everything gets coarser index lists
 * for far away, instanced props are culled one by one, and shadows are cast by simplified stand-ins.
 * All detail levels share one vertex buffer; a draw only picks an index range, so switching costs nothing.
 */
import { BufferAttribute, BufferGeometry, type Camera, DoubleSide, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Mesh, MeshBasicMaterial, type Object3D, Quaternion, Sphere, Vector3 } from 'three';

export type Quality = 'low' | 'medium' | 'high';
/** Current detail. `tol` = largest error allowed on screen, in radians (one 1080p pixel is 0.001). */
export const detail = { quality: 'high' as Quality, tol: 0.0055, /** scales rootling switch distances */ near: 1, /** share of small scatter that is drawn */ scatter: 1, /** scatter further than this is dropped */ reach: 1e9, /** metres; closer things may still drop what is invisible from here */ floor: 0 };
/** Call when the player changes the graphics setting. Takes effect on the next frame, nothing is rebuilt. */
export function setDetail(q: Quality) {
  Object.assign(detail, { quality: q }, q === 'high' ? { tol: 0.0055, near: 1, scatter: 1, reach: 1e9 } : q === 'medium' ? { tol: 0.0075, near: 0.7, scatter: 0.75, reach: 260 } : { tol: 0.021, near: 0.34, scatter: 0.5, reach: 170 }, { floor: q === 'low' ? 9 : 0 });
}
/** Layer seen by the sun's shadow camera only. */
export const SHADOW_LAYER = 1;
/** What the last frame looked at. The environment fills it in; until then nothing is culled. */
export const view = { cam: null as Camera | null, sun: new Vector3(0, 1, 0), at: new Vector3(), half: 1e9 };

export interface Cut { start: number; count: number; /** size of the detail that is missing, in local units */ cell: number }
const CUTS = new WeakMap<BufferGeometry, { geo: BufferGeometry; cuts: Cut[] }>();
const _v = new Vector3(), _w = new Vector3(), _m = new Matrix4(), _s = new Sphere();

// ---------------------------------------------------------------- simplification
/** One slot per cell of space, facing and colour; returns the vertex that stands in for each vertex. cell 0 = only merge exact copies. */
export function gather(g: BufferGeometry, cell: number, from?: Uint32Array): Uint32Array {
  const P = g.attributes.position.array, N = g.attributes.normal?.array, C = g.attributes.color, c = C?.array, cs = C?.itemSize ?? 0, U = g.attributes.uv?.array, n = g.attributes.position.count;
  let size = 1024; while (size < n * 2) size *= 2;
  if (from) { let k = 0; for (let i = 0; i < n; i++) if (from[i] === i) k++; size = 1024; while (size < k * 2) size *= 2; }
  const mask = size - 1, slot = new Int32Array(size).fill(-1), A = new Float64Array(size), B = new Float64Array(size), of = new Uint32Array(n), k = cell ? 1 / cell : 0, cnt = cell ? new Float32Array(size) : null!, sum = cell ? new Float32Array(size * 3) : null!, best = cell ? new Float32Array(size).fill(1e30) : null!;
  for (let i = 0; i < n; i++) {
    if (from && from[i] !== i) continue; // already stands behind another vertex
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N ? N[i * 3] : 0, ny = N ? N[i * 3 + 1] : 1, nz = N ? N[i * 3 + 2] : 0; let a: number, b: number;
    if (cell) {
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      const f = ax > 0.88 ? (nx > 0 ? 0 : 1) : ay > 0.88 ? (ny > 0 ? 2 : 3) : az > 0.88 ? (nz > 0 ? 4 : 5) : 6 + (nx > -0.01 ? 1 : 0) + (ny > -0.01 ? 2 : 0) + (nz > -0.01 ? 4 : 0);
      a = (Math.floor(x * k) + 32768) * 65536 + Math.floor(z * k) + 32768; b = (Math.floor(y * k) + 32768) * 16 + f;
      if (c) b = b * 512 + Math.round(Math.sqrt(c[i * cs]) * 4) * 64 + Math.round(Math.sqrt(c[i * cs + 1]) * 4) * 8 + Math.round(Math.sqrt(c[i * cs + 2]) * 4);
    } else {
      a = (Math.round(x * 2000) + 1048576) * 2097152 + Math.round(z * 2000) + 1048576; b = (Math.round(y * 2000) + 1048576) * 4194304 + (Math.round(nx * 60) + 60) * 14641 + (Math.round(ny * 60) + 60) * 121 + Math.round(nz * 60) + 60;
      if (c) b += Math.round(c[i * cs] * 97) * 3e9 + Math.round(c[i * cs + 1] * 97) * 3.7e7 + Math.round(c[i * cs + 2] * 97) * 1.1e5; if (U) b += Math.round(U[i * 2] * 211) * 7.3e5 + Math.round(U[i * 2 + 1] * 211) * 9.1e6;
    }
    let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((a / 4294967296) | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35) ^ Math.imul((b / 4294967296) | 0, 0x27d4eb2f)) >>> 0; h = (h ^ (h >>> 15)) & mask;
    while (slot[h] >= 0 && (A[h] !== a || B[h] !== b)) h = (h + 1) & mask;
    if (slot[h] < 0) { slot[h] = i; A[h] = a; B[h] = b; } of[i] = h; if (cell) { cnt[h]++; sum[h * 3] += x; sum[h * 3 + 1] += y; sum[h * 3 + 2] += z; }
  }
  if (cell) for (let i = 0; i < n; i++) { if (from && from[i] !== i) continue; const h = of[i], q = 1 / cnt[h], dx = P[i * 3] - sum[h * 3] * q, dy = P[i * 3 + 1] - sum[h * 3 + 1] * q, dz = P[i * 3 + 2] - sum[h * 3 + 2] * q, d = dx * dx + dy * dy + dz * dz; if (d < best[h]) { best[h] = d; slot[h] = i; } }
  if (!from) for (let i = 0; i < n; i++) of[i] = slot[of[i]]; else { for (let i = 0; i < n; i++) if (from[i] === i) of[i] = slot[of[i]]; for (let i = 0; i < n; i++) if (from[i] !== i) of[i] = of[from[i]]; } return of;
}
const indexOf = (g: BufferGeometry): ArrayLike<number> => g.index ? (g.userData.cuts ? g.index.array.slice(0, g.userData.cuts[0].count) : g.index.array) : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
const plain = (g: BufferGeometry) => { const p = g.attributes.position as BufferAttribute; return !!p && !(p as any).isInterleavedBufferAttribute && p.itemSize === 3 && p.array instanceof Float32Array && !p.normalized && p.usage !== DynamicDrawUsage && !g.morphAttributes.position && !(g as any).isInstancedBufferGeometry; };
/** index list per detail level, finest first; -1 marks a triangle that vanished */
function lists(g: BufferGeometry, cells: number[]): { I: Int32Array; cell: number }[] {
  const src = indexOf(g), n = src.length - (src.length % 3), out: { I: Int32Array; cell: number }[] = []; let last = Infinity, prev: Uint32Array | undefined;
  for (const cell of [0, ...cells]) {
    const of = cell || !g.index ? (prev = gather(g, cell, prev)) : null, I = new Int32Array(n); let live = 0;
    for (let i = 0; i < n; i += 3) { let a = src[i], b = src[i + 1], c = src[i + 2]; if (of) { a = of[a]; b = of[b]; c = of[c]; } if (a === b || b === c || a === c) I[i] = -1; else { I[i] = a; I[i + 1] = b; I[i + 2] = c; live++; } }
    if (cell && live > last * 0.8) continue; last = live; out.push({ I, cell });
  } return out;
}
/** Same vertices, new index: every detail level of chunk 0, then of chunk 1, ... */
function pack(g: BufferGeometry, L: { I: Int32Array; cell: number }[], chunk: Uint16Array | null, chunks: number): { geo: BufferGeometry; cuts: Cut[][] } {
  const cuts: Cut[][] = Array.from({ length: chunks }, () => L.map((l) => ({ start: 0, count: 0, cell: l.cell }))); L.forEach((l, j) => { for (let i = 0; i < l.I.length; i += 3) if (l.I[i] >= 0) cuts[chunk ? chunk[i / 3] : 0][j].count += 3; });
  let at = 0; const head = cuts.map((cs) => cs.map((c) => { c.start = at; at += c.count; return c.start; })), X = g.attributes.position.count > 65535 ? new Uint32Array(at) : new Uint16Array(at);
  L.forEach((l, j) => { for (let i = 0; i < l.I.length; i += 3) if (l.I[i] >= 0) { const h = head[chunk ? chunk[i / 3] : 0], o = h[j]; X[o] = l.I[i]; X[o + 1] = l.I[i + 1]; X[o + 2] = l.I[i + 2]; h[j] = o + 3; } });
  const geo = new BufferGeometry(); for (const k of Object.keys(g.attributes)) geo.setAttribute(k, g.attributes[k]); geo.setIndex(new BufferAttribute(X, 1)); geo.boundingSphere = g.boundingSphere ?? (g.computeBoundingSphere(), g.boundingSphere); return { geo, cuts };
}
/** A geometry with coarser versions of itself in its index. Built once per geometry. */
function cutsOf(g: BufferGeometry, cells: number[]) {
  let c = CUTS.get(g); if (!c) { const ready = g.userData.cuts as Cut[] | undefined; if (ready) c = { geo: g, cuts: ready }; else { const p = pack(g, lists(g, cells), null, 1); c = { geo: p.geo, cuts: p.cuts[0] }; } CUTS.set(g, c); CUTS.set(c.geo, c); } return c;
}
/** coarsest cut whose missing detail cannot be seen from distance d */
function pick(cuts: Cut[], d: number, scale = 1): Cut { let c = cuts[0]; d = Math.max(d, detail.floor); for (const k of cuts) if (k.cell * scale <= d * detail.tol) c = k; return c; }
const pickShadow = (cuts: Cut[], scale = 1) => { let c = cuts[0]; for (const k of cuts) if (k.cell * scale <= 0.19) c = k; return c; };

// ---------------------------------------------------------------- meshes
/** three culls by a mesh's own sphere when it has one */
type Ball = Mesh & { boundingSphere?: Sphere };
function hook(m: Mesh, ball: Sphere, cuts: Cut[], shadow = cuts) {
  const g = m.geometry; (m as Ball).boundingSphere = ball;
  m.onBeforeRender = (_r, _s, cam) => { const s = _s1(m); _v.copy(ball.center).applyMatrix4(m.matrixWorld); const e = cam.matrixWorld.elements, d = Math.hypot(e[12] - _v.x, e[13] - _v.y, e[14] - _v.z) - ball.radius * s * 0.85, c = pick(cuts, d, s); g.setDrawRange(c.start, c.count); };
  m.onBeforeShadow = () => { const c = pickShadow(shadow, _s1(m)); g.setDrawRange(c.start, c.count); };
}
const _s1 = (m: Object3D) => { const e = m.matrixWorld.elements; return Math.hypot(e[0], e[1], e[2]); };
/** Detail levels for a mesh that stays one draw call (moving bodies, single props). */
export function dress(m: Mesh, cells: number[]) {
  if (!plain(m.geometry)) return; const c = cutsOf(m.geometry, cells); m.geometry = c.geo; hook(m, c.geo.boundingSphere!.clone(), c.cuts);
}
/** Triangle -> chunk, on a grid that is widened until every chunk is worth a draw call. */
function chunked(P: ArrayLike<number>, I: ArrayLike<number>, min: number, pitch: number): { of: Uint16Array; balls: Sphere[] } {
  const n = Math.floor(I.length / 3), of = new Uint16Array(n), want = Math.max(1, Math.floor(n / min)), ids = new Map<number, number>();
  for (; want > 1; pitch *= 1.4) {
    ids.clear(); const k = 1 / (3 * pitch); let last = -1, id = 0;
    for (let t = 0; t < n && ids.size <= want; t++) {
      const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; if (a < 0) continue;
      const key = (Math.floor((P[a] + P[b] + P[c]) * k + 0.5) + 500) * 1e6 + (Math.floor((P[a + 1] + P[b + 1] + P[c + 1]) * k / 1.5 + 0.5) + 500) * 1e3 + Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) * k) + 500;
      if (key !== last) { last = key; const q = ids.get(key); if (q === undefined) ids.set(key, (id = ids.size)); else id = q; } of[t] = id;
    }
    if (ids.size <= want || pitch > 2000) break;
  }
  const m = Math.max(1, ids.size), lo = new Float64Array(m * 3).fill(1e9), hi = new Float64Array(m * 3).fill(-1e9);
  for (let i = 0; i < n * 3; i++) { if (I[i] < 0) continue; const o = of[(i / 3) | 0] * 3, v = I[i] * 3; for (let k = 0; k < 3; k++) { const u = P[v + k]; if (u < lo[o + k]) lo[o + k] = u; if (u > hi[o + k]) hi[o + k] = u; } }
  return { of, balls: Array.from({ length: m }, (_, i) => { const o = i * 3, x = hi[o] - lo[o], y = hi[o + 1] - lo[o + 1], z = hi[o + 2] - lo[o + 2]; return new Sphere(new Vector3(lo[o] + x / 2, lo[o + 1] + y / 2, lo[o + 2] + z / 2), Math.hypot(x, y, z) / 2); }) };
}
/** Replace what a big static mesh draws by chunks hanging under it. The mesh itself stays as their handle: hide it, move it or remove it as before. */
export function slice(m: Mesh, o: { cells: number[]; min?: number; pitch?: number }) {
  const g = m.geometry; if (!plain(g)) return; const L = lists(g, o.cells), { of, balls } = chunked(g.attributes.position.array, L[0].I, o.min ?? 1500, o.pitch ?? 30), { geo, cuts } = pack(g, L, of, balls.length);
  m.geometry = geo; if (balls.length === 1) return hook(m, balls[0], cuts[0]);
  balls.forEach((ball, i) => { const c = new Mesh(geo, m.material); c.castShadow = m.castShadow; c.receiveShadow = m.receiveShadow; c.renderOrder = m.renderOrder; c.matrixAutoUpdate = false; hook(c, ball, cuts[i]); m.add(c); });
  m.layers.disableAll();
}
const CASTER = new MeshBasicMaterial();
/** One set of shadow-only chunks for many static opaque meshes in the same space, whatever they are painted with. */
export function casters(ms: Mesh[], parent: Object3D) {
  let nv = 0, ni = 0; for (const m of ms) { nv += m.geometry.attributes.position.count; ni += m.geometry.index!.count; } if (!nv) return; const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni); let v = 0, i = 0;
  for (const m of ms) { const g = m.geometry, x = g.index!.array; P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3); for (let j = 0; j < x.length; j++) I[i + j] = x[j] + v; v += g.attributes.position.count; i += x.length; m.castShadow = false; }
  const all = new BufferGeometry(); all.setAttribute('position', new BufferAttribute(P, 3)); all.setAttribute('normal', new BufferAttribute(N, 3)); all.setIndex(new BufferAttribute(I, 1));
  const L = lists(all, [0.13]).slice(-1), { of, balls } = chunked(P, L[0].I, 900, 26); all.deleteAttribute('normal'); const { geo, cuts } = pack(all, L, of, balls.length);
  balls.forEach((ball, k) => { const c = new Mesh(geo, CASTER); c.name = 'caster'; c.castShadow = true; c.layers.set(SHADOW_LAYER); c.matrixAutoUpdate = false; (c as Ball).boundingSphere = ball; c.onBeforeShadow = () => { geo.setDrawRange(cuts[k][0].start, cuts[k][0].count); }; parent.add(c); });
}

// ---------------------------------------------------------------- instances
const _fr = new Frustum(), _pm = new Matrix4(), _cp = new Vector3(1e9), _cq = new Quaternion(), _inv = new Matrix4(), ONE = new Vector3(1, 1, 1); let _proj = 0;
function look() {
  const c = view.cam; if (!c) return null; const p = (c as any).projectionMatrix as Matrix4, k = p.elements[0] + p.elements[5] * 7;
  if (!_cp.equals(c.position) || !_cq.equals(c.quaternion) || _proj !== k) { _cp.copy(c.position); _cq.copy(c.quaternion); _proj = k; _inv.compose(_cp, _cq, ONE).invert(); _fr.setFromProjectionMatrix(_pm.multiplyMatrices(p, _inv)); }
  return _cp;
}
export interface HerdOpts { /** small filler that lower settings may thin out */ scatter?: boolean; /** extra x a shader adds, for culling */ shift?: (x: number) => number }
/** Draws an InstancedMesh that others keep writing to: only what is in frame, near copies fine, far copies coarse, shadows from a stand-in. */
class Herd extends Mesh {
  private bands: InstancedMesh[] = []; private cuts: Cut[]; private ball: Sphere; private room = 0; private n: number[] = [];
  constructor(private src: InstancedMesh, cells: number[], private o: HerdOpts) {
    super(); this.layers.disableAll(); this.frustumCulled = false; this.matrixAutoUpdate = false; const c = cutsOf(src.geometry, cells); this.cuts = c.cuts; this.ball = c.geo.boundingSphere!; this.geometry = c.geo;
    const make = (cut: Cut, shadow: boolean) => {
      const m = new InstancedMesh(c.geo, src.material, 1); m.frustumCulled = false; m.renderOrder = src.renderOrder; m.receiveShadow = src.receiveShadow; m.matrixAutoUpdate = false; m.count = 0; m.visible = false;
      if (shadow) { m.castShadow = true; m.layers.set(SHADOW_LAYER); m.onBeforeShadow = () => { c.geo.setDrawRange(cut.start, cut.count); }; } else m.onBeforeRender = () => { c.geo.setDrawRange(cut.start, cut.count); };
      this.bands.push(m); this.add(m);
    };
    for (const k of this.cuts) make(k, false); if (src.castShadow) make(pickShadow(this.cuts, this.typical()), true);
    src.layers.disableAll(); src.castShadow = false; src.add(this);
  }
  /** usual instance scale, to pick the shadow stand-in */
  private typical() { const a = this.src.instanceMatrix.array; let s = 0; for (let i = 0; i < a.length; i += 16) s = Math.max(s, Math.hypot(a[i], a[i + 1], a[i + 2])); return s || 1; }
  private grow(cap: number) {
    this.room = cap; const col = !!this.src.instanceColor;
    for (const b of this.bands) { b.dispose(); b.instanceMatrix = new InstancedBufferAttribute(new Float32Array(cap * 16), 16).setUsage(DynamicDrawUsage); if (col && b.layers.isEnabled(0)) b.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage); }
  }
  updateMatrixWorld(force?: boolean) {
    const { src, cuts, bands, ball, n } = this, S = src.instanceMatrix.array, C = src.instanceColor?.array, W = src.matrixWorld, cap = src.instanceMatrix.count, colour = cuts.length, cast = bands.length > colour, eye = look();
    if (cap > this.room || (C && !bands[0].instanceColor)) this.grow(cap); for (let b = 0; b < bands.length; b++) n[b] = 0;
    const count = Math.min(src.count, cap), w = W.elements, ws = Math.hypot(w[0], w[1], w[2]), thin = this.o.scatter ? detail.scatter : 1, reach = this.o.scatter ? detail.reach : 1e9, shift = this.o.shift, { x: bx, y: by, z: bz } = ball.center;
    for (let i = 0; i < count; i++) {
      const o = i * 16, a0 = S[o], a1 = S[o + 1], a2 = S[o + 2], s = Math.sqrt(Math.max(a0 * a0 + a1 * a1 + a2 * a2, S[o + 4] * S[o + 4] + S[o + 5] * S[o + 5] + S[o + 6] * S[o + 6], S[o + 8] * S[o + 8] + S[o + 9] * S[o + 9] + S[o + 10] * S[o + 10])) * ws;
      if (s < 1e-4 || (thin < 1 && (i * 0.618034) % 1 >= thin)) continue;
      _s.center.set(a0 * bx + S[o + 4] * by + S[o + 8] * bz + S[o + 12], a1 * bx + S[o + 5] * by + S[o + 9] * bz + S[o + 13], a2 * bx + S[o + 6] * by + S[o + 10] * bz + S[o + 14]).applyMatrix4(W); if (shift) _s.center.x += shift(S[o + 12]); _s.radius = ball.radius * s * 1.12;
      let b = 0; if (eye) { const d = eye.distanceTo(_s.center) - _s.radius; b = d > reach || !_fr.intersectsSphere(_s) ? -1 : 0; if (b === 0) for (let k = 1; k < colour; k++) if (cuts[k].cell * s <= Math.max(d, detail.floor) * detail.tol) b = k; }
      if (b >= 0) this.put(b, S, C, i);
      if (cast) { _w.subVectors(_s.center, view.at); const along = _w.dot(view.sun); if (_w.lengthSq() - along * along < (view.half * 1.42 + _s.radius) ** 2) this.put(colour, S, undefined, i); }
    }
    for (let b = 0; b < bands.length; b++) { const m = bands[b]; m.count = n[b]; m.visible = n[b] > 0; if (n[b]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
    super.updateMatrixWorld(force);
  }
  private put(b: number, S: ArrayLike<number>, C: ArrayLike<number> | undefined, i: number) {
    const m = this.bands[b], j = this.n[b]++, D = m.instanceMatrix.array, o = i * 16, q = j * 16; for (let k = 0; k < 16; k++) D[q + k] = S[o + k];
    if (C && m.instanceColor) { const E = m.instanceColor.array; E[j * 3] = C[i * 3]; E[j * 3 + 1] = C[i * 3 + 1]; E[j * 3 + 2] = C[i * 3 + 2]; }
  }
  free() { for (const b of this.bands) b.dispose(); if (this.geometry !== this.src.geometry) this.geometry.dispose(); }
}
export function herd(src: InstancedMesh, cells: number[], o: HerdOpts = {}) { if (plain(src.geometry) && !Array.isArray(src.material)) new Herd(src, cells, o); }
/** Free the GPU side of everything under a node: geometries and per-instance buffers. */
export function freeTree(root: Object3D) { root.traverse((o) => { if (o instanceof Herd) o.free(); else if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose(); (o as Mesh).geometry?.dispose(); }); }

// ---------------------------------------------------------------- levels
const opaque = (m: Material) => !m.transparent && m.visible;
/** Merge meshes that share a material into the space of `inv`, dropping exact duplicate vertices. */
export function fuse(ms: Mesh[], inv: Matrix4): BufferGeometry {
  const uv = ms.every((m) => m.geometry.attributes.uv) && usesUv(ms[0].material as Material), tint = !!ms[0].geometry.attributes.color, cs = tint ? ms[0].geometry.attributes.color.itemSize : 0;
  let nv = 0, ni = 0; for (const m of ms) { nv += m.geometry.attributes.position.count; ni += m.geometry.index?.count ?? m.geometry.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = uv ? new Float32Array(nv * 2) : null, C = tint ? new Float32Array(nv * cs) : null, I = new Uint32Array(ni); let v = 0, i = 0;
  for (const m of ms) {
    const g = m.geometry, p = g.attributes.position, q = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color, x = g.index, n = p.count; _m.multiplyMatrices(inv, m.matrixWorld); const e = _m.elements, d = _m.clone().invert().transpose().elements;
    for (let j = 0; j < n; j++) {
      const a = p.getX(j), b = p.getY(j), h = p.getZ(j), o = (v + j) * 3; P[o] = e[0] * a + e[4] * b + e[8] * h + e[12]; P[o + 1] = e[1] * a + e[5] * b + e[9] * h + e[13]; P[o + 2] = e[2] * a + e[6] * b + e[10] * h + e[14];
      if (q) { const r = q.getX(j), s = q.getY(j), t = q.getZ(j), X = d[0] * r + d[4] * s + d[8] * t, Y = d[1] * r + d[5] * s + d[9] * t, Z = d[2] * r + d[6] * s + d[10] * t, l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1); N[o] = X * l; N[o + 1] = Y * l; N[o + 2] = Z * l; }
      if (U) { U[(v + j) * 2] = u.getX(j); U[(v + j) * 2 + 1] = u.getY(j); } if (C) for (let k = 0; k < cs; k++) C[(v + j) * cs + k] = c.getComponent(j, k);
    }
    const len = x ? x.count : n; for (let j = 0; j < len; j++) I[i + j] = v + (x ? x.getX(j) : j); v += n; i += len;
  }
  const raw = new BufferGeometry(); raw.setAttribute('position', new BufferAttribute(P, 3)); raw.setAttribute('normal', new BufferAttribute(N, 3)); if (U) raw.setAttribute('uv', new BufferAttribute(U, 2)); if (C) raw.setAttribute('color', new BufferAttribute(C, cs));
  const of = gather(raw, 0), to = new Uint32Array(nv); let live = 0; for (let j = 0; j < nv; j++) if (of[j] === j) to[j] = live++; const out = new BufferGeometry();
  for (const [k, a, s] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, cs]] as [string, Float32Array | null, number][]) if (a) { const b = new Float32Array(live * s); for (let j = 0; j < nv; j++) if (of[j] === j) for (let h = 0, t = to[j] * s; h < s; h++) b[t + h] = a[j * s + h]; out.setAttribute(k, new BufferAttribute(b, s)); }
  for (let j = 0; j < I.length; j++) I[j] = to[of[I[j]]]; out.setIndex(new BufferAttribute(I, 1)); return out;
}
const usesUv = (m: Material) => { const s = m as any; return !!(s.map || s.normalMap || s.roughnessMap || s.bumpMap || s.alphaMap || s.emissiveMap || s.metalnessMap || s.aoMap || s.isShaderMaterial || s.defines?.USE_UV || /[^x]uv\b/i.test(String(m.onBeforeCompile))); };
const CELLS = [0.06, 0.18, 0.5, 1.2];
/** Everything a level drew itself, after identical materials were merged. `fused` are merged static meshes nobody else holds. */
export function refine(root: Object3D, still: Object3D, fused: Set<Mesh>) {
  const cast: Mesh[] = [], jobs: (() => void)[] = [];
  root.traverse((o) => {
    const m = o as Mesh; if (!m.isMesh || (m as any).isSkinnedMesh || Array.isArray(m.material) || !m.geometry?.attributes.position) return; const g = m.geometry, tris = (g.index?.count ?? g.attributes.position.count) / 3;
    if ((m as any).isInstancedMesh) { const im = m as InstancedMesh; if (opaque(m.material) && tris * im.instanceMatrix.count > 1500 && !(m.material as any).isShaderMaterial) jobs.push(() => herd(im, [0.08, 0.22, 0.6])); return; }
    if (!plain(g) || g.groups.length > 1 || m.onBeforeRender !== Mesh.prototype.onBeforeRender) return;
    if (fused.has(m)) { if (m.castShadow && opaque(m.material) && m.material.side !== DoubleSide && g.attributes.normal) cast.push(m); jobs.push(() => slice(m, { cells: CELLS, min: 3500 })); }
    else if (tris > 250 && opaque(m.material)) jobs.push(() => { g.boundingSphere ?? g.computeBoundingSphere(); if (tris > 2500 && g.boundingSphere!.radius > 13) slice(m, { cells: CELLS, min: 1800 }); else dress(m, CELLS); });
  });
  casters(cast, still); for (const j of jobs) j();
}
