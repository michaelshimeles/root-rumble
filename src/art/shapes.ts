/**
 * Geometry toolkit. Everything built with Sculpt carries vertex colours and shares ONE material (PAINT), so a whole prop is one mesh
 * and Level.bake() merges static ones into a single draw call. uv is not a texture coordinate here: uv.x = roughness,
 * uv.y >= 0 glow, uv.y < 0 wood grain (encodes the across-the-fibre coordinate, so grain survives any later transform).
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute,
  Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col } from './palette';

export type P3 = [number, number, number];
export type Tint = (p: Vector3, c: Color) => void;
/** Rotation order is YXZ: pitch or roll the piece first, then ry turns it around the vertical. */
export interface Put {
  x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; q?: Quaternion;
  s?: number; sx?: number; sy?: number; sz?: number;
  rough?: number; glow?: number;
  /** direction the wood fibres run in the piece's own space; 'ring' = end grain around Y */
  grain?: 'x' | 'y' | 'z' | 'ring';
  /** recolour by position in the piece's own space, before it is placed */
  tint?: Tint;
  /** evaluate tint per triangle for hard-edged stripes */
  crisp?: boolean;
}

export const NOISE = /* glsl */ `
float pHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(pHash(i), pHash(i + vec3(1,0,0)), f.x), mix(pHash(i + vec3(0,1,0)), pHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pHash(i + vec3(0,0,1)), pHash(i + vec3(1,0,1)), f.x), mix(pHash(i + vec3(0,1,1)), pHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float pGrain(float c, vec3 p){ float w = c * 2.6 + pNoise(p * .55) * 1.8, a = abs(fract(w) - .5) * 2.;
  return smoothstep(.45, 1., a) * (1. - smoothstep(.2, .7, fwidth(w))); }`;

function paintMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 });
  m.name = 'paint';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFinish; varying vec3 vPaintP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = uv; vPaintP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vFinish; varying vec3 vPaintP;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= .93 + .14 * (pNoise(vPaintP * 1.1) * .6 + pNoise(vPaintP * 4.3) * .4);
        if (vFinish.y < -.5) diffuseColor.rgb *= 1. - .2 * pGrain(-vFinish.y - 51., vPaintP);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * max(vFinish.y, 0.);');
  };
  return m;
}
/** The one shared material for everything made with Sculpt. */
export const PAINT = paintMaterial();

const INK = new Color(col('ink')), CREAM = new Color('#fff6e0'), _c = new Color(), _p = new Vector3(), _q = new Quaternion(), _e = new Euler();
/** k < 0 toward ink, k > 0 toward cream; returns a hex string */
export const tone = (c: string, k: number) => '#' + _c.set(col(c)).lerp(k < 0 ? INK : CREAM, Math.abs(k)).getHexString();
/** small deterministic noise, never touches the level rng */
export const wob = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** Surface of revolution, seamless normals. Points are [radius, y], bottom to top on the outside. Repeat a point for a hard edge. */
export function latheGeo(pts: [number, number][], seg = 20, mod?: (a: number, r: number, y: number) => number): BufferGeometry {
  const pos: number[] = [], idx: number[] = [], n = pts.length;
  for (const [r, y] of pts) for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2, k = r * (mod ? mod(a, r, y) : 1); pos.push(Math.sin(a) * k, y, Math.cos(a) * k); }
  for (let i = 0; i < n - 1; i++) {
    if (pts[i][0] === pts[i + 1][0] && pts[i][1] === pts[i + 1][1]) continue;
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = b + seg, d = a + seg;
      if (pts[i][0] > 0) idx.push(a, b, pts[i + 1][0] > 0 ? c : d); if (pts[i + 1][0] > 0) idx.push(a, c, d);
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Irregular flat drop: jam, butter, syrup, spots. Origin at the bottom centre. */
export function blobGeo(r: number, h: number, wobble = 0.12, seed = 1, seg = 28): BufferGeometry {
  const a1 = wob(seed) * 6.28, a2 = wob(seed + 3) * 6.28, a3 = wob(seed + 7) * 6.28;
  const f = (a: number) => 1 + wobble * (Math.sin(a * 2 + a1) * 0.5 + Math.sin(a * 3 + a2) * 0.4 + Math.sin(a * 5 + a3) * 0.35);
  return latheGeo([[r, 0], [r * 0.985, h * 0.5], [r * 0.93, h * 0.88], [r * 0.82, h], [r * 0.4, h * 1.02], [0, h * 1.02]], seg, f);
}
/** Two-sided blade growing up +y and curling toward +z. */
export function leafGeo(len: number, w: number, bend = 0.8, n = 5, fold = 0.18, blunt = 0.75): BufferGeometry {
  const pos: number[] = [], L: P3[] = [], C: P3[] = [], R: P3[] = []; let y = 0, z = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = bend * t, hw = i === n ? 0.001 : Math.max(w * 0.12, w * 0.5 * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)) ** blunt);
    if (i) { y += (Math.cos(a) * len) / n; z += (Math.sin(a) * len) / n; }
    const f = hw * fold * 2; C.push([0, y, z]); L.push([-hw, y + Math.sin(a) * f, z - Math.cos(a) * f]); R.push([hw, y + Math.sin(a) * f, z - Math.cos(a) * f]);
  }
  const quad = (a: P3, b: P3, c: P3, d: P3) => pos.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
  for (let i = 0; i < n; i++) { quad(L[i], C[i], C[i + 1], L[i + 1]); quad(C[i], R[i], R[i + 1], C[i + 1]); }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const N = g.attributes.normal; for (let i = 0; i < N.count; i++) { _p.set(N.getX(i), N.getY(i) + 0.7, N.getZ(i)).normalize(); N.setXYZ(i, _p.x, _p.y, _p.z); } // lean normals up so shaded sides stay leafy green
  return g;
}
/** Flat n-gon prism from an outline in XY, extruded along z by d, front at +z. Convex outlines only. */
export function plateGeo(pts: [number, number][], d: number): BufferGeometry {
  const pos: number[] = [], n = pts.length, h = d / 2;
  for (let i = 1; i < n - 1; i++) { const [a, b, c] = [pts[0], pts[i], pts[i + 1]]; pos.push(a[0], a[1], h, b[0], b[1], h, c[0], c[1], h, a[0], a[1], -h, c[0], c[1], -h, b[0], b[1], -h); }
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; pos.push(a[0], a[1], h, a[0], a[1], -h, b[0], b[1], -h, a[0], a[1], h, b[0], b[1], -h, b[0], b[1], h); }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

// strokes on a 2 x 4 grid, "x1y1x2y2"
const FONT: Record<string, string> = {
  A: '0003 0314 1423 2320 0222', B: '0004 0414 1423 2312 0212 1221 2110 0010', C: '2404 0400 0020', D: '0004 0414 1423 2321 2110 1000', E: '2404 0400 0020 0212',
  F: '2404 0400 0212', G: '2404 0400 0020 2022 2212', H: '0004 2024 0222', I: '1014', J: '2421 2110 1001', K: '0004 0224 0220', L: '0400 0020', M: '0004 0412 1224 2420',
  N: '0004 0420 2024', O: '0004 0424 2420 2000', P: '0004 0424 2422 2202', Q: '0004 0424 2420 2000 1120', R: '0004 0424 2422 2202 1220', S: '2404 0402 0222 2220 2000',
  T: '0424 1014', U: '0400 0020 2024', V: '0410 1024', W: '0400 0012 1220 2024', X: '0024 0420', Y: '0412 2412 1210', Z: '0424 2400 0020', '!': '1412 1010', "'": '1413', '-': '0222',
};

export class Sculpt {
  private gs: BufferGeometry[] = [];
  /** Colour a raw geometry and add it. */
  put(g0: BufferGeometry, color: string, o: Put = {}): this {
    const g = g0.index ? g0.toNonIndexed() : g0; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const p = g.attributes.position as BufferAttribute, n = p.count, c = new Float32Array(n * 3), uv = new Float32Array(n * 2), base = new Color(col(color)), k = new Color();
    for (let i = 0; i < n; i++) {
      _p.fromBufferAttribute(p, i); const { x, y, z } = _p;
      if (!o.tint) k.copy(base); else if (!o.crisp) o.tint(_p, k.copy(base));
      else if (i % 3 === 0) { _p.set((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3); o.tint(_p, k.copy(base)); }
      c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; uv[i * 2] = o.rough ?? 0.75;
      uv[i * 2 + 1] = o.grain ? -51 - (o.grain === 'x' ? z + y * 0.6 : o.grain === 'y' ? x + z * 0.6 : o.grain === 'z' ? x + y * 0.6 : Math.hypot(x, z) * 1.6) : o.glow ?? 0;
    }
    g.setAttribute('color', new BufferAttribute(c, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2)); return this.place(g, o);
  }
  private place(g: BufferGeometry, o: Put) {
    const s = o.s ?? 1; g.applyMatrix4(new Matrix4().compose(_p.set(o.x ?? 0, o.y ?? 0, o.z ?? 0), o.q ?? _q.setFromEuler(_e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new Vector3(s * (o.sx ?? 1), s * (o.sy ?? 1), s * (o.sz ?? 1))));
    this.gs.push(g); return this;
  }
  /** Add something already sculpted. */
  add(src: Sculpt | BufferGeometry, o: Put = {}) { return this.place(src instanceof Sculpt ? src.geo() : src.clone(), o); }
  box(w: number, h: number, d: number, color: string, o: Put & { round?: number; seg?: number } = {}) {
    const r = Math.min(o.round ?? 0, w / 2.05, h / 2.05, d / 2.05); return this.put(r < 0.015 ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, o.seg ?? 1, r), color, o);
  }
  cyl(rTop: number, rBot: number, h: number, color: string, o: Put & { seg?: number; open?: boolean } = {}) { return this.put(new CylinderGeometry(rTop, rBot, h, o.seg ?? 14, 1, o.open), color, o); }
  ball(r: number, color: string, o: Put & { seg?: number } = {}) { const n = o.seg ?? 14; return this.put(new SphereGeometry(r, n, Math.max(5, Math.round(n * 0.62))), color, o); }
  cap(r: number, len: number, color: string, o: Put & { seg?: number } = {}) { return this.put(new CapsuleGeometry(r, len, 3, o.seg ?? 10), color, o); }
  lathe(pts: [number, number][], color: string, o: Put & { seg?: number; mod?: (a: number, r: number, y: number) => number } = {}) { return this.put(latheGeo(pts, o.seg, o.mod), color, o); }
  tube(pts: P3[], r: number, color: string, o: Put & { seg?: number; rad?: number; closed?: boolean } = {}) {
    return this.put(new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p)), o.closed), o.seg ?? pts.length * 3, r, o.rad ?? 6, o.closed), color, o);
  }
  /** Flat disc facing up; the cheapest hole, spot or nail. */
  dot(r: number, color: string, o: Put & { seg?: number } = {}) { return this.put(new CircleGeometry(r, o.seg ?? 8).rotateX(-Math.PI / 2), color, o); }
  /** Ring lying flat (axis Y). */
  ring(R: number, r: number, color: string, o: Put & { seg?: number; rad?: number } = {}) { return this.put(new TorusGeometry(R, r, o.rad ?? 6, o.seg ?? 24).rotateX(Math.PI / 2), color, o); }
  blob(r: number, h: number, color: string, o: Put & { wobble?: number; seed?: number; seg?: number } = {}) { return this.put(blobGeo(r, h, o.wobble, o.seed, o.seg), color, o); }
  leaf(len: number, w: number, bend: number, color: string, o: Put & { seg?: number; fold?: number; blunt?: number } = {}) { return this.put(leafGeo(len, w, bend, o.seg, o.fold, o.blunt), color, o); }
  plate(pts: [number, number][], d: number, color: string, o: Put = {}) { return this.put(plateGeo(pts, d), color, o); }
  /** Round band with alternating colours, axis Y. The kit's warning mark. */
  dashes(r: number, h: number, n: number, a: string, b: string, o: Put & { rBot?: number } = {}) {
    const B = new Color(col(b)); return this.put(new CylinderGeometry(r, o.rBot ?? r, h, n * 2, 1, true), a, { rough: 0.55, ...o, crisp: true, tint: (p, c) => { if (Math.floor(((Math.atan2(p.x, p.z) / (Math.PI * 2) + 1) % 1) * n) % 2) c.copy(B); } });
  }
  /** Barber-pole rings along Y from y0 to y1. */
  bands(r: number, y0: number, y1: number, n: number, a: string, b: string, o: Put & { seg?: number } = {}) {
    const h = (y1 - y0) / n; for (let i = 0; i < n; i++) this.cyl(r, r, h, i % 2 ? b : a, { rough: 0.55, seg: 14, open: true, ...o, y: y0 + h * (i + 0.5) }); return this;
  }
  /** Warning blocks around the outside of a w x d box, centred at height y. */
  hem(w: number, d: number, y: number, h: number, a: string, b: string, step = 0.55, t = 0.05) {
    const run = (len: number, f: (u: number, l: number, c: string) => void) => { const n = Math.max(3, Math.round(len / step) | 1), l = len / n; for (let i = 0; i < n; i++) f((i + 0.5) * l - len / 2, l, i % 2 ? b : a); };
    for (const s of [-1, 1]) {
      run(w + t * 2, (u, l, c) => this.box(l, h, t, c, { x: u, y, z: s * (d / 2 + t / 2 - 0.005), rough: 0.55 }));
      run(d, (u, l, c) => this.box(t, h, l, c, { x: s * (w / 2 + t / 2 - 0.005), y, z: u, rough: 0.55 }));
    }
    return this;
  }
  /** Chunky capital letters in the XY plane, facing +z, centred on x,y. `size` is the letter height. */
  text(str: string, size: number, color: string, o: Put & { thick?: number; depth?: number } = {}) {
    const u = size / 4, t = o.thick ?? u * 0.66, d = o.depth ?? 0.06, S = new Sculpt(); let x = 0; const at: { ch: string; x: number }[] = [];
    for (const ch of str.toUpperCase()) { if (ch === ' ') { x += 2; continue; } const slim = 'I!\''.includes(ch); at.push({ ch, x: x - (slim ? 1 : 0) }); x += slim ? 1.3 : 3.2; }
    const w = x - 1.2; if (!at.length) return this;
    for (const { ch, x: ox } of at) for (const s of (FONT[ch] ?? '0024').split(' ')) {
      const [x1, y1, x2, y2] = [...s].map(Number), dx = x2 - x1, dy = y2 - y1;
      S.box(Math.hypot(dx, dy) * u + t, t, d, color, { x: ((x1 + x2) / 2 + ox - w / 2) * u, y: ((y1 + y2) / 2 - 2) * u, rz: Math.atan2(dy, dx), rough: o.rough ?? 0.7, glow: o.glow });
    }
    return this.add(S, { ...o });
  }
  /** Merge. `ao` darkens toward the bottom like contact shade. */
  geo(ao = 0): BufferGeometry {
    const g = mergeGeometries(this.gs, false)!; this.gs = [g]; g.computeBoundingBox();
    if (ao) { const p = g.attributes.position, c = g.attributes.color, { min, max } = g.boundingBox!, H = Math.min(3, max.y - min.y) || 1; for (let i = 0; i < p.count; i++) { const k = 1 - ao * (1 - Math.min(1, (p.getY(i) - min.y) / H)) ** 2; c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); } }
    return g;
  }
  mesh(ao = 0): Mesh { return paintMesh(this.geo(ao)); }
}
export function paintMesh(g: BufferGeometry, shadow = true): Mesh { const m = new Mesh(g, PAINT); m.castShadow = shadow; m.receiveShadow = true; return m; }
