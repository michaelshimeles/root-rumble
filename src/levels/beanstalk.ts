import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Group, IcosahedronGeometry,
  LatheGeometry, type Material, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col, mat } from '../art/palette';
import { clamp, lerp, smooth } from '../core/rng';
import { steady, bouncer, type Body, type Level, type NavNode } from '../kit';
import type { LevelDef } from './types';

/*
 * The route is a counter-clockwise spiral round the stalk (which stands at x = z = 0), written in polar form:
 * a = degrees travelled (0 = south, 90 = east, 180 = north...; keeps counting past 360), r = distance from the stalk, y = height.
 */
type P3 = [number, number, number];
type Hue = [centre: string, rim: string, vein: string];
const D = Math.PI / 180, R = 16, TOP = 54, Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0);
const at = (a: number, r: number, y: number): P3 => [Math.sin(a * D) * r, y, Math.cos(a * D) * r];
const vec = (p: P3) => new Vector3(...p);
const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const frac = (x: number) => x - Math.floor(x);
const turnY = (a: number) => new Quaternion().setFromAxisAngle(Y, a);

// greens lean blue because the sunset light is very orange
const LEAF: Hue = ['#5ccf60', '#2a9354', '#c8f5a0'], FRESH: Hue = ['#5ddc4e', '#229a48', '#dcfca8'], HIGH: Hue = ['#7bea4c', '#2bb04e', '#f6ffc4'];
const DROOP: Hue = ['#ffe45c', '#dda028', '#fffbd0'], CATCH: Hue = ['#3b9a63', '#17604a', '#7fd08a'], PETAL: Hue = ['#fff8ea', '#eadcc4', '#ffd166'];

// ------------------------------------------------------------------ geometry: vertex coloured, so each body is one draw call
const painted = () => mat('white', { vertexColors: true, roughness: 0.66 });
const fluffy = () => mat('white', { vertexColors: true, roughness: 1, emissive: '#c9a9a4', emissiveIntensity: 0.42 });
const C = (n: string) => new Color(col(n));
type Tint = string | ((x: number, y: number, z: number, out: Color) => void);

function paint(g: BufferGeometry, tint: Tint) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3), k = new Color();
  if (typeof tint === 'string') k.copy(C(tint));
  for (let i = 0; i < p.count; i++) { if (typeof tint !== 'string') tint(p.getX(i), p.getY(i), p.getZ(i), k); k.toArray(a, i * 3); }
  g.setAttribute('color', new BufferAttribute(a, 3)); return g;
}
function place(g: BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | P3 = 1) {
  const sc = typeof s === 'number' ? new Vector3(s, s, s) : vec(s);
  return g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), sc));
}
function fuse(...gs: BufferGeometry[]): BufferGeometry {
  if (gs.some((g) => !g.attributes.color)) for (const g of gs) g.deleteAttribute('color');
  return mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
}
function put(body: Body, g: BufferGeometry, m: Material = painted(), shadow = true) {
  const o = new Mesh(g, m); o.castShadow = shadow; o.receiveShadow = shadow; body.node.add(o); return o;
}
function raw(pos: number[], idx: number[], color?: number[]) {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('uv', new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); if (color) g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3)); return g;
}
const ball = (r: number, tint: Tint, x = 0, y = 0, z = 0, s: number | P3 = 1, seg = 14) => paint(place(new SphereGeometry(r, seg, Math.round(seg * 0.7)), x, y, z, 0, 0, 0, s), tint);

/** Tube of varying radius through some points. */
function tube(pts: Vector3[], rad: (u: number) => number, n: number, m: number, tint: string | ((u: number, k: number, out: Color) => void)) {
  const curve = new CatmullRomCurve3(pts), g = new TubeGeometry(curve, n, 1, m), p = g.attributes.position, q = g.attributes.normal, c = new Vector3(), k = new Color();
  const cs = new Float32Array(p.count * 3); if (typeof tint === 'string') k.copy(C(tint));
  for (let i = 0, v = 0; i <= n; i++) {
    const u = i / n, r = rad(u); curve.getPointAt(u, c);
    for (let j = 0; j <= m; j++, v++) { p.setXYZ(v, c.x + q.getX(v) * r, c.y + q.getY(v) * r, c.z + q.getZ(v) * r); if (typeof tint !== 'string') tint(u, j / m, k); k.toArray(cs, v * 3); }
  }
  g.setAttribute('color', new BufferAttribute(cs, 3)); return g;
}

/** Round nasturtium-style leaf. The walking surface is y = 0, flat out to r; the lip curls down outside it. */
function leafGeo(r: number, hue: Hue, seed = 0, cup = 1.1) {
  const V = r > 2.2 ? 9 : 6, N = V * (r > 2.2 ? 5 : 3), [c0, c1, cv] = hue.map(C), dark = c0.clone().multiplyScalar(0.92), k = new Color(), pos: number[] = [], cs: number[] = [], idx: number[] = [];
  const rings: [number, number, Color][] = [[0, 0, c0], [0.55, 0, k.clone().lerpColors(c0, c1, 0.12)], [0.86, 0, k.clone().lerpColors(c0, c1, 0.5)], [0.99, -0.01, c1], [1.06, -0.1, c1], [1.1, -0.34, c1], [1.1, -0.34, dark], [0.7, -0.55, dark], [0, -cup, dark]];
  rings.forEach(([f, y, cc], i) => {
    for (let j = 0; j <= N; j++) {
      const t = (j / N) * Math.PI * 2 + seed, w = f > 0.95 ? 1 + 0.018 * (1 + Math.sin(t * 6)) + 0.012 * (1 + Math.sin(t * 11)) : 1;
      pos.push(Math.sin(t) * r * f * w, y, Math.cos(t) * r * f * w); k.copy(cc).multiplyScalar(i < 6 && i > 0 ? 0.95 + 0.13 * Math.abs(Math.sin(((j / N) * V) * Math.PI)) : 1).toArray(cs, cs.length); // pale quilting between veins
      if (i && j < N && i !== 6) { const a = (i - 1) * (N + 1) + j, b = i * (N + 1) + j; idx.push(a, b, b + 1, a, b + 1, a + 1); }
    }
  });
  const vp: number[] = [], vi: number[] = [], vc: number[] = [];
  for (let i = 0; i < V; i++) {
    const t = (i / V) * Math.PI * 2 + seed, s = Math.sin(t), c = Math.cos(t), o = vp.length / 3;
    for (const [f, w] of [[0.02, 0.02 * r], [0.93, 0.006 * r]]) for (const e of [1, -1]) { vp.push(s * r * f + c * w * e, 0.02, c * r * f - s * w * e); cv.toArray(vc, vc.length); }
    vi.push(o + 1, o + 3, o, o + 3, o + 2, o);
  }
  return fuse(raw(pos, idx, cs), raw(vp, vi, vc));
}

interface Station { c: Vector3; side: Vector3; w: number }
/** Long leaf walkway along a path. s = metres along it; side = unit vector to the right. */
function ribbonGeo(path: (s: number) => Station, L: number, hue: Hue) {
  const [c0, c1, cv] = hue.map(C), dark = c0.clone().multiplyScalar(0.92), k = new Color(), pos: number[] = [], cs: number[] = [], idx: number[] = [], n = Math.max(6, Math.round(L / 0.5));
  const cols: [number, number, Color][] = [[-1.07, -0.34, c1], [-1, -0.04, c1], [-0.72, 0, k.clone().lerpColors(c0, c1, 0.4)], [0, 0, c0], [0.72, 0, k.clone().lerpColors(c0, c1, 0.4)], [1, -0.04, c1], [1.07, -0.34, c1], [1.07, -0.34, dark], [0.6, -0.7, dark], [0, -1.05, dark], [-0.6, -0.7, dark], [-1.07, -0.34, dark]], M = cols.length;
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * L, p = path(s), thin = clamp(Math.min(s, L - s) / 1.6, 0.05, 1);
    cols.forEach(([v, y, cc], j) => {
      const w = (p.w / 2) * v * (Math.abs(v) >= 1 ? 1 + 0.02 * (1 + Math.sin(s * 1.9 + v)) : 1);
      pos.push(p.c.x + p.side.x * w, p.c.y + (y < -0.05 ? y * thin : y + 0.02), p.c.z + p.side.z * w); k.copy(cc).multiplyScalar(j < 7 ? 0.95 + 0.13 * Math.abs(Math.sin(((s - 0.8 - Math.abs(v) * 1.5) / 1.9) * Math.PI)) : 1).toArray(cs, cs.length);
      if (i < n && j < M - 1 && j !== 6) { const a = i * M + j, b = a + M; idx.push(a, a + 1, b + 1, a, b + 1, b); }
    });
  }
  // midrib and forward-swept side veins, floated just above the surface
  const vp: number[] = [], vi: number[] = [], vc: number[] = [];
  const strip = (pts: [number, number, number][]) => pts.forEach(([s, v, w], i) => {
    const p = path(clamp(s, 0, L)), x = p.c.x + p.side.x * v * p.w / 2, z = p.c.z + p.side.z * v * p.w / 2, o = vp.length / 3, fx = p.side.z, fz = -p.side.x, mid = v === 0;
    for (const e of [-1, 1]) { vp.push(x + (mid ? p.side.x : fx) * w * e, p.c.y + 0.045, z + (mid ? p.side.z : fz) * w * e); cv.toArray(vc, vc.length); }
    if (i < pts.length - 1) { if (mid || v < 0 || pts[i + 1][1] < 0) vi.push(o, o + 1, o + 3, o, o + 3, o + 2); else vi.push(o, o + 3, o + 1, o, o + 2, o + 3); }
  });
  strip(Array.from({ length: n + 1 }, (_, i) => [(i / n) * L, 0, 0.13 * clamp(Math.min(i, n - i) / 2, 0.1, 1)]));
  for (let s = 0.8; s < L - 1.6; s += 1.9) for (const e of [-1, 1]) strip([0.02, 0.33, 0.64, 0.92].map((v, i) => [s + v * 1.5, v * e, 0.075 - i * 0.017]));
  return fuse(raw(pos, idx, cs), raw(vp, vi, vc));
}

function cloudGeo(b: Level, w: number, h: number, d: number, n = 7) {
  const lo = C('#dcb4d0'), hi = C('#fffaf2');
  return fuse(...Array.from({ length: n }, (_, i) => {
    const u = n > 1 ? i / (n - 1) - 0.5 : 0, r = (1 - Math.abs(u) * 1.1) * b.rng.range(0.75, 1.1);
    return paint(place(new IcosahedronGeometry(1, 2), u * w * 0.8, h * r * 0.12, b.rng.range(-0.22, 0.22) * d, 0, i, 0, [w * 0.3 * r + 0.2, h * 0.55 * r + 0.1, d * 0.42 * r + 0.2]), (_x, y, _z, o) => o.lerpColors(lo, hi, smooth(y / h + 0.55)));
  }));
}

// ------------------------------------------------------------------ platforms
type Profile = [a: number, y: number, r: number, w: number][];
function sample(pr: Profile, a: number) {
  let i = 0; while (i < pr.length - 2 && a > pr[i + 1][0]) i++;
  const k = clamp((a - pr[i][0]) / (pr[i + 1][0] - pr[i][0]), 0, 1), f = (j: 1 | 2 | 3) => lerp(pr[i][j], pr[i + 1][j], k); return { y: f(1), r: f(2), w: f(3) };
}
/** Width factor `d` metres from a leaf's pointed end. */
const TIP = 2.4, tipped = (d: number) => (d < TIP ? lerp(0.45, 1, Math.sqrt(1 - (1 - Math.max(0, d) / TIP) ** 2)) : 1);
/** Walkway curling round the stalk. tip: which ends taper to a leaf point. */
function arc(b: Level, pr: Profile, hue: Hue, tip: [boolean, boolean] = [false, false]) {
  const a0 = pr[0][0], a1 = pr[pr.length - 1][0], L = (a1 - a0) * D * R;
  const width = (s: number, w: number) => w * (tip[0] ? tipped(s) : 1) * (tip[1] ? tipped(L - s) : 1);
  const path = (s: number): Station => { const a = a0 + s / D / R, p = sample(pr, a); return { c: vec(at(a, p.r, p.y)), side: vec(at(a, 1, 0)), w: width(s, p.w) }; };
  const n = Math.ceil((a1 - a0) / 3.6);
  for (let i = 0; i < n; i++) {
    const A = path((i / n) * L).c, B = path(((i + 1) / n) * L).c, e = B.clone().sub(A).normalize().multiplyScalar(0.18); A.sub(e); B.add(e);
    b.ramp(A.toArray(), B.toArray(), path(((i + 0.5) / n) * L).w, { hidden: true, h: 0.6 });
  }
  put(b.root, ribbonGeo(path, L, hue)); return (a: number) => sample(pr, a).y;
}
function disc(b: Level, a: number, r: number, y: number, size: number, hue: Hue, stem = true) {
  const [x, , z] = at(a, r, y); b.cyl(size, 0.6, { x, y: y - 0.3, z, hidden: true });
  put(b.root, place(leafGeo(size, hue, a), x, y - 0.025, z)); if (stem) petiole(b, a, r, y, 0.32 + size * 0.05);
}
/** Stem from the stalk to the underside of something. */
function petiole(b: Level, a: number, r: number, y: number, w = 0.45) {
  const lo = C('#2a8450'), hi = C('#6fd06a');
  put(b.root, tube([vec(at(a - 26, 3.5, y - 7)), vec(at(a - 20, lerp(4, r, 0.35), y - 4.6)), vec(at(a - 8, lerp(4, r, 0.75), y - 2.6)), vec(at(a, r, y - 0.7))], (u) => w * (1.5 - u * 0.75), 12, 7, (u, _k, o) => o.lerpColors(lo, hi, u)));
}

// ------------------------------------------------------------------ hazards. Hot colours always mean trouble.
const stripes = (n: number, a: string, c: string) => { const A = C(a), B = C(c); return (u: number, _k: number, o: Color) => { o.copy(Math.floor(u * n) % 2 ? A : B); }; };
/** Curling tendrils sweeping round a bulb, low enough to hop. */
function tendril(b: Level, o: { at: P3; len: number; arms: number; speed: number; phase?: number }) {
  const body = b.body(...o.at), h = 0.55, gs: BufferGeometry[] = [ball(0.85, 'beet', 0, 0.35, 0, [1, 1.1, 1]), ball(0.45, 'mustard', 0, 1.35, 0)];
  body.cyl(0.7, 1.3, { y: 0.65, hidden: true });
  for (let i = 0; i < o.arms; i++) {
    const a = (i / o.arms) * Math.PI * 2, L = o.len;
    body.capsule(0.28, L - 0.28, { x: Math.sin(a) * L / 2, y: h, z: Math.cos(a) * L / 2, q: turnY(a).multiply(new Quaternion().setFromAxisAngle(X, Math.PI / 2)), hidden: true, knock: 10, knockUp: 6, tag: 'spinner' });
    const pts = [0.3, 0.3 + L * 0.25, L * 0.5, L * 0.75, L * 0.93].map((z, j) => new Vector3((j % 2 ? 0.1 : -0.1), h, z));
    for (let j = 0; j < 7; j++) { const t = j * 0.85, r = 0.62 - j * 0.07; pts.push(new Vector3(0, h + 0.6 - Math.cos(t) * r, L * 0.93 + Math.sin(t) * r * 0.55)); }
    gs.push(tube(pts, (u) => 0.36 - u * 0.2, 44, 8, stripes(16, 'radish', 'beet')).applyMatrix4(new Matrix4().makeRotationY(a)));
  }
  put(body, fuse(...gs)); let ang = (o.phase ?? 0) * Math.PI * 2; const rot = new Quaternion();
  b.onStep((_t, dt) => { ang += o.speed * dt; body.move(body.pos, rot.setFromAxisAngle(Y, ang), dt); }); return body;
}
/** Giant purple bean pod swinging across the lane. Returns true when it will stay clear of the middle for the next moment. */
function pod(b: Level, o: { a: number; r: number; y: number; len: number; swing: number; period: number; phase: number }) {
  const top = o.y + o.len + 2.45, body = b.body(...at(o.a, o.r, top)), base = turnY(o.a * D), rot = new Quaternion(), tilt = new Quaternion(), hi = C('#c2447a'), lo = C('#7a1c4c');
  body.capsule(1.05, 2.1, { y: -o.len, hidden: true, knock: 11, knockUp: 6, tag: 'pendulum' });
  const line = [-2.35, -1.5, -0.5, 0.5, 1.5, 2.3].map((y, i) => new Vector3(Math.sin(i * 0.62) * 0.22 - 0.1, y - o.len, 0));
  put(body, fuse(
    tube(line, (u) => 0.08 + Math.sin(Math.PI * clamp(u * 0.96 + 0.02, 0, 1)) ** 0.55 * (0.98 + 0.13 * Math.cos(u * Math.PI * 8)), 34, 12, (u, k, c) => { c.lerpColors(lo, hi, 0.5 + 0.5 * Math.cos(u * Math.PI * 8)); if (k > 0.96 || k < 0.04) c.copy(C('butter')); }),
    tube([new Vector3(0, 0.4, 0), new Vector3(0.12, -o.len * 0.4, 0), new Vector3(0, 2.4 - o.len, 0)], (u) => 0.17 + u * 0.08, 14, 7, 'moss'),
    paint(place(new ConeGeometry(0.75, 0.8, 7), 0, 2.35 - o.len, 0), 'leaf')));
  petiole(b, o.a, o.r, top + 1.1, 0.34);
  const swing = (t: number) => Math.sin((t / o.period + o.phase) * Math.PI * 2) * o.swing;
  b.onStep((t, dt) => body.move(body.pos, rot.copy(base).multiply(tilt.setFromAxisAngle(X, swing(t))), dt));
  const wide = Math.min(2.4, Math.sin(o.swing) * o.len * 0.6); return (t: number) => [0.15, 0.35, 0.55].every((k) => Math.abs(Math.sin(swing(t + k)) * o.len) > wide);
}
/** Ladybird trundling across the lane and back, shoving whoever is in the way. */
function ladybird(b: Level, o: { a: number; r0: number; r1: number; y: number; period: number; phase: number }) {
  const body = b.body(...at(o.a, o.r0, o.y)), p = new Vector3(), A = vec(at(o.a, o.r0, o.y)), B = vec(at(o.a, o.r1, o.y)), rot = new Quaternion(), gs: BufferGeometry[] = [];
  body.sphere(1.45, { y: 0.35, hidden: true, knock: 8, knockUp: 5, tag: 'pusher' });
  gs.push(ball(1.5, (x, _y, _z, c) => c.copy(C(Math.abs(x) < 0.09 ? 'ink' : 'tomato')), 0, 0.3, 0.1, [1, 0.98, 1.08], 26), ball(0.85, 'ink', 0, 0.45, -1.35, [1.05, 0.9, 0.8]));
  for (const s of [-1, 1]) {
    for (const [x, y, z, r] of [[0.72, 1.32, -0.5, 0.36], [0.95, 1.0, 0.65, 0.4], [0.42, 1.55, 0.55, 0.26], [1.35, 0.62, 0.05, 0.3]]) gs.push(ball(r, 'ink', x * s, y, z, [1, 0.55, 1], 10));
    gs.push(ball(0.27, 'white', 0.36 * s, 0.85, -1.88), ball(0.14, 'ink', 0.36 * s, 0.87, -2.1), tube([new Vector3(0.25 * s, 1, -1.6), new Vector3(0.45 * s, 1.6, -1.9), new Vector3(0.75 * s, 1.75, -2.2)], () => 0.06, 6, 5, 'ink'), ball(0.13, 'mustard', 0.75 * s, 1.75, -2.2, 1, 8));
    for (const z of [-0.8, 0.1, 0.95]) gs.push(ball(0.24, 'ink', 1.35 * s, 0.14, z, [1.5, 0.6, 0.8], 8));
  }
  put(body, fuse(...gs));
  b.onStep((t, dt) => {
    const u = frac(t / o.period + o.phase) * 2, back = u >= 1, k = smooth(clamp(((u % 1) - 0.2) / 0.8, 0, 1)), turn = smooth(clamp((u % 1) / 0.2, 0, 1));
    p.lerpVectors(back ? B : A, back ? A : B, k); p.y += Math.abs(Math.sin(t * 11)) * 0.05;
    body.move(p, rot.setFromAxisAngle(Y, o.a * D + (back ? Math.PI * (1 + turn) : Math.PI * turn)), dt);
  });
}
/** Speckled beans rolling down a path for ever. Path = bean centre. */
function beans(b: Level, o: { path: P3[]; r: number; every: number; speed: number; phase?: number }) {
  const pts = o.path.map(vec), lens = pts.slice(1).map((p, i) => p.distanceTo(pts[i])), life = lens.reduce((x, y) => x + y, 0) / o.speed, n = Math.ceil(life / o.every) + 1;
  const skins: [string, string][] = [['#f6dfc0', 'beet'], ['#e9a5b4', 'jam'], ['#fff1d0', 'clay']];
  for (let k = 0; k < n; k++) {
    const body = b.body(...o.path[0]), [ca, cb] = skins[k % 3].map(C), r = o.r; let last = -1; const p = new Vector3(), d = new Vector3(), rot = new Quaternion(), roll = new Quaternion();
    body.capsule(r, 0.5, { q: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2), hidden: true, knock: 11, knockUp: 6, tag: 'roller' });
    const g = tube([-1.05, -0.7, -0.25, 0.25, 0.7, 1.05].map((x) => new Vector3(x, 0.14 - x * x * 0.22, 0)), (u) => r * Math.max(0.05, Math.sqrt(1 - (2 * u - 1) ** 4) * 1.03), 22, 14, (u, q, c) => c.copy(Math.sin(u * 23 + k) * Math.sin(q * 31 + u * 9) > 0.45 ? cb : ca));
    put(body, fuse(g, ball(0.2, 'ink', 0, r * 0.72, 0, [1.5, 0.6, 0.8], 8)));
    b.onStep((t, dt) => {
      const s = t / o.every + (o.phase ?? 0) - k, cyc = Math.floor(s / n), age = (s - cyc * n) * o.every, idx = cyc * n + k;
      if (age > life || idx < 0) { if (body.enabled) body.enabled = false; last = -1; return; }
      let dist = age * o.speed, i = 0; while (i < lens.length - 1 && dist > lens[i]) dist -= lens[i++];
      d.copy(pts[i + 1]).sub(pts[i]).normalize(); p.copy(pts[i]).addScaledVector(d, dist);
      rot.setFromAxisAngle(Y, facing(d.x, d.z)).multiply(roll.setFromAxisAngle(X, (-age * o.speed) / r));
      if (last !== idx) { body.enabled = true; body.teleport(p, rot); last = idx; b.world.emit('fire', null, 0.6, p); } else body.move(p, rot, dt);
    });
  }
}
/** Garden bellows on the stalk that blow outward across a stretch of the spiral. Plant, or run into the wind. */
function bellows(b: Level, o: { a0: number; a1: number; y: number; period: number; phase: number }) {
  const ON = 0.6, OFF = 0.95, f = (t: number) => frac(t / o.period + o.phase), mid = (o.a0 + o.a1) / 2, half = (o.a1 - o.a0) / 2;
  b.onStep((t, dt) => {
    const u = f(t); if (b.phase !== 'play' || u < ON || u > OFF) return;
    for (const c of b.world.characters) {
      if (!c.active || c.remote || c.pos.y < o.y - 3 || c.pos.y > o.y + 7) continue;
      const r = Math.hypot(c.pos.x, c.pos.z), da = Math.atan2(c.pos.x, c.pos.z) / D - mid, off = da - Math.round(da / 360) * 360;
      // running grips at 62 m/s2 and air control is 26, so these win slowly on the ground and gently in the air
      if (r > 8 && r < 26 && Math.abs(off) < half) { const F = c.grounded ? 67 : 32; c.push((c.pos.x / r) * F, 0, (c.pos.z / r) * F, dt); }
    }
  });
  const [x, y, z] = at(mid, 8.2, o.y + 1.5), hold = new Group(); hold.userData.keep = true;
  const board = (s: number) => paint(place(new CylinderGeometry(1.45, 1.45, 0.2, 22), 0, 0.85 * s, 0, 0.16 * s, 0, 0, [0.85, 1, 1.15]), 'oak');
  const skin = fuse(board(1), board(-1), paint(place(new CylinderGeometry(1.2, 1.2, 0.5, 18, 1), 0, 0.42, 0, 0, 0, 0, [0.85, 1, 1.15]), 'clay'), paint(place(new CylinderGeometry(1.32, 1.32, 0.5, 18, 1), 0, -0.05, 0, 0, 0, 0, [0.85, 1, 1.15]), 'terracotta'), paint(place(new CylinderGeometry(1.2, 1.2, 0.5, 18, 1), 0, -0.5, 0, 0, 0, 0, [0.85, 1, 1.15]), 'clay'),
    paint(place(new CylinderGeometry(0.22, 0.5, 1.5, 12), 0, 0, 2.2, Math.PI / 2), 'steel'), ball(0.3, 'butter', 0, 0.98, 0.1), paint(place(new CylinderGeometry(0.18, 0.18, 1.5, 8), 0, 0.72, -2, Math.PI / 2 + 0.16), 'bark'), paint(place(new CylinderGeometry(0.18, 0.18, 1.5, 8), 0, -0.72, -2, Math.PI / 2 - 0.16), 'bark'));
  const lung = new Mesh(skin, painted()); lung.castShadow = true; hold.add(lung); b.decor(hold, x, y, z, mid * D); petiole(b, mid, 8, y - 0.3, 0.4);
  const air = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }), W = half * D * R;
  const lines = new Mesh(fuse(...Array.from({ length: 22 }, () => place(new SphereGeometry(1, 6, 4), b.rng.range(-W, W), b.rng.range(-1, 2.6), b.rng.range(-5, 5), 0, 0, 0, [0.05, 0.05, b.rng.range(0.7, 1.7)]))), air);
  hold.add(lines);
  b.onFrame((t) => {
    const u = f(t), blow = clamp((u - ON) / (OFF - ON), 0, 1); lung.scale.y = u < ON ? 0.45 + 0.75 * smooth(u / ON) : 1.2 - 0.75 * smooth(blow * 1.3);
    lines.visible = u > ON - 0.12; air.opacity = u < ON ? 0.18 : 0.75 * Math.sin(Math.PI * clamp(blow, 0.06, 1)); lines.position.z = u < ON ? 3 : 4 + blow * 12;
  });
  return (t: number) => [0, 0.25, 0.5, 0.75].every((k) => { const u = f(t + k); return u < ON - 0.02 || u > OFF; });
}
/** Column of warm air that floats you up to y1. */
function thermal(b: Level, x: number, z: number, r: number, y0: number, y1: number) {
  b.onStep((_t, dt) => {
    for (const c of b.world.characters) {
      if (!c.active || c.remote || c.pos.y < y0 || c.pos.y > y1 || Math.hypot(c.pos.x - x, c.pos.z - z) > r) continue;
      if (c.grounded && c.mode !== 'plant') c.launch(b.world, 11, undefined, undefined, 'launch'); else if (!c.grounded) c.push(0, clamp(30 + (12 - c.vel.y) * 8, 0, 80), 0, dt);
    }
  });
  const swirl = new MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.55, depthWrite: false, side: DoubleSide }), H = y1 - y0;
  const coil = (o: number, s: number) => { const pts = Array.from({ length: 26 }, (_, i) => { const t = (i / 25) * Math.PI * 3 + o; return new Vector3(Math.sin(t) * r * s, (i / 25) * H, Math.cos(t) * r * s); }); return tube(pts, (u) => 0.03 + 0.17 * Math.sin(u * Math.PI), 54, 5, 'white'); };
  const mesh = new Mesh(fuse(coil(0, 0.95), coil(2.1, 0.9), coil(4.2, 0.95), coil(1, 0.5)), swirl); mesh.userData.keep = true; b.decor(mesh, x, y0, z);
  const bits = new Mesh(fuse(...Array.from({ length: 16 }, () => { const t = b.rng.range(0, 6.3), q = b.rng.range(0.3, 0.9) * r; return paint(place(new SphereGeometry(0.2, 6, 4), Math.sin(t) * q, b.rng.range(0, H), Math.cos(t) * q, t, t, 0, [1, 0.2, 1.7]), b.rng.pick(['sprout', 'leaf', 'butter'])); })), painted()); bits.userData.keep = true; b.decor(bits, x, y0, z);
  const twin = bits.clone(); twin.userData.keep = true; b.root.node.add(twin);
  b.onFrame((t) => { mesh.rotation.y = -t * 3.4; const u = frac(t * 0.55); bits.position.y = y0 + (u - 1) * H * 0.9 + 1; twin.position.y = bits.position.y + H * 0.9; bits.rotation.y = twin.rotation.y = -t * 2; bits.scale.y = twin.scale.y = 0.9; });
}
/** Daisy turning on its stalk. Returns true when a petal is about to line up with the way out. */
function daisy(b: Level, p: P3, speed: number, out: number) {
  const body = b.body(...p), n = 5, d = 3.65, rot = new Quaternion(), gs: BufferGeometry[] = [paint(place(new CylinderGeometry(1.95, 1.7, 0.5, 30), 0, -0.26, 0), 'mustard')];
  body.cyl(1.95, 0.5, { y: -0.25, hidden: true });
  for (let i = 0; i < 9; i++) gs.push(ball(0.13, 'butter', Math.sin(i * 2.4) * Math.sqrt(i) * 0.55, 0, Math.cos(i * 2.4) * Math.sqrt(i) * 0.55, [1, 0.5, 1], 6));
  for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2, x = Math.sin(t) * d, z = Math.cos(t) * d; body.cyl(1.8, 0.5, { x, y: -0.25, z, hidden: true }); gs.push(place(leafGeo(1.8, i % 2 ? PETAL : ['#ffffff', '#f3dfe6', '#f7c9d8'], i, 0.6), x, 0, z)); }
  put(body, fuse(...gs)); petiole(b, Math.atan2(p[0], p[2]) / D, R, p[1] - 0.2, 0.55);
  b.onStep((t, dt) => body.move(body.pos, rot.setFromAxisAngle(Y, t * speed), dt));
  return (t: number) => { const u = frac(((out - (t + 0.35) * speed) / (Math.PI * 2)) * n); return Math.min(u, 1 - u) < 0.16; };
}
/** Soft bouncy cloud. Every landing squeezes it smaller; it swells back in a few seconds. */
function puff(b: Level, x: number, y: number, z: number, r: number) {
  const body = b.body(x, y, z), { collider } = body.cyl(r, 0.8, { y: -0.4, hidden: true, surface: { bounce: 14.6 }, tag: 'bouncer' }), sh = collider!.shape as { r: number }; let size = 1, sq = 0;
  const lo = C('#e9b9cf'), hi = C('#fffdf6'), soft: Tint = (_x, y, _z, o) => { o.lerpColors(lo, hi, smooth((y + 1.7) / 1.5)); };
  put(body, fuse(ball(r * 0.82, soft, 0, -0.62, 0, [1, 0.3, 1], 18), ...Array.from({ length: 9 }, (_, i) => { const t = (i / 9) * 6.283, k = (0.36 + 0.05 * Math.sin(i * 2.4)) * r; return ball(k, soft, Math.sin(t) * r * 0.74, 0.05 - k * 0.8, Math.cos(t) * r * 0.74, [1, 0.8, 1], 11); }), ball(r * 0.4, soft, 0, 0.04 - r * 0.3, 0, [1, 0.75, 1], 11)), fluffy());
  // judged by movement, not by contact: people playing online only touch things on their own machine
  const vy = new Map<number, number>(); let fresh = false;
  b.onStep((_t, dt) => {
    fresh = false;
    for (const c of b.world.characters) {
      const was = vy.get(c.id) ?? 0; vy.set(c.id, c.vel.y); if (!c.active || was > 1 || c.vel.y < (c.remote ? 5 : 12) || Math.abs(c.pos.y - y - 0.8) > 2 || Math.hypot(c.pos.x - x, c.pos.z - z) > r * size + 0.6) continue;
      size = Math.max(0.6, size - 0.14); sq = 1; if (!c.remote) fresh = true;
    }
    size = Math.min(1, size + 0.14 * dt); sh.r = r * size; body.move(body.pos, body.quat, dt);
  });
  steady(b, 1, 1, () => size, (_i, d) => { size = clamp(size + d, 0.6, 1); }, () => fresh);
  b.onFrame((_t, dt) => { sq = Math.max(0, sq - dt * 3); const k = Math.sin(sq * 12) * sq * 0.3; body.node.scale.set(size * (1 + k * 0.4), 1 - k, size * (1 + k * 0.4)); });
}
/** Bean blossom: always bouncy. */
function blossom(b: Level, p: P3, r: number, power: number) {
  const body = bouncer(b, { at: p, r, power, color: 'radish', h: 0.6 });
  put(body, fuse(...Array.from({ length: 9 }, (_, i) => { const t = (i / 9) * Math.PI * 2; return paint(place(new SphereGeometry(r * 0.52, 12, 8), Math.sin(t) * r * 0.92, -0.42 - (i % 2) * 0.1, Math.cos(t) * r * 0.92, 0.35, t, 0, [0.78, 0.3, 1]), i % 2 ? '#f7d3e4' : '#ffeef4'); }), paint(place(new TorusGeometry(r * 0.55, 0.09, 6, 28), 0, 0.02, 0, Math.PI / 2), 'butter')));
}
/** Leaf that dips and tips toward whoever stands on it. Always yellow. Never dips so far that the next hop is out of reach. */
function drooper(b: Level, p: P3, r: number, depth: number, lean: number) {
  const body = b.body(...p), { collider } = body.cyl(r, 0.5, { y: -0.25, hidden: true }), pos = new Vector3(), rot = new Quaternion(), ax = new Vector3(); let y = 0, tx = 0, tz = 0;
  put(body, leafGeo(r, DROOP, p[0], 0.8));
  b.onStep((t, dt) => {
    let n = 0, mx = 0, mz = 0; for (const c of b.world.characters) if (c.active && c.ground === collider) { n++; mx += c.pos.x - p[0]; mz += c.pos.z - p[2]; }
    const k = 1 - Math.exp(-(n ? 5 : 2) * dt), g = n ? Math.min(1, 0.7 + n * 0.15) / (n * r) : 0; y += ((n ? -depth * Math.min(1, 0.6 + n * 0.2) : 0) - y) * k; tx += (mx * g - tx) * k; tz += (mz * g - tz) * k;
    ax.set(tz + Math.sin(t * 1.3 + p[0]) * 0.08, 0, -tx + Math.cos(t * 1.1 + p[2]) * 0.08); const l = ax.length();
    body.move(pos.set(p[0], p[1] + y, p[2]), rot.setFromAxisAngle(ax.divideScalar(l || 1), Math.min(1, l) * lean), dt);
  });
}

/** The prize: a golden watering can, one mesh. Origin = its base. */
function canGeo() {
  const body = new LatheGeometry([[0, 0], [1.2, 0], [1.3, 0.12], [1.3, 0.3], [1.2, 0.36], [1.02, 1.9], [1.1, 1.98], [1.1, 2.14], [1, 2.2], [0.86, 2.2], [0.8, 2.0], [0, 2.0]].map(([x, y]) => new Vector2(x, y)), 36);
  const rose = place(new CylinderGeometry(0.62, 0.24, 0.5, 20), 0, 2.75, -3.02, -0.85);
  return fuse(body, tube([new Vector3(0, 0.55, -0.95), new Vector3(0, 0.95, -1.75), new Vector3(0, 1.9, -2.35), new Vector3(0, 2.62, -2.88)], (u) => 0.34 - u * 0.12, 18, 12, 'white'), rose,
    tube([new Vector3(0, 0.6, 1.05), new Vector3(0, 0.9, 1.9), new Vector3(0, 2.0, 2.05), new Vector3(0, 2.95, 1.35), new Vector3(0, 3.2, 0.2), new Vector3(0, 2.85, -0.6), new Vector3(0, 2.05, -0.9)], () => 0.15, 40, 9, 'white'),
    place(new TorusGeometry(1.13, 0.07, 8, 32), 0, 1.15, 0, Math.PI / 2));
}

const level: LevelDef = {
  id: 'beanstalk', name: 'Beanstalk Bolt', tagline: 'One golden watering can. No sharing.', hint: 'First to touch the golden can wins it all!',
  kind: 'race', final: true, duration: 180, theme: 'beanstalk',
  build(b) {
    b.killY = -12;
    const nav: NavNode[] = [], add = (p: P3, o: Partial<NavNode> = {}) => nav.push({ x: p[0], y: p[1], z: p[2], ...o }) - 1;
    const go = (a: number, r: number, y: number, o: Partial<NavNode> = {}) => add(at(a, r, y), o);
    const cp = (a: number, r: number, y: number, w: number) => b.checkpoint(...at(a, r, y), w, (a - 90) * D);

    // ---- 0. a clod of garden, pulled up into the clouds
    b.box(18, 1.4, 25, { y: -0.7, z: 40.5, color: 'moss', round: 0.6 }); b.box(17.2, 3, 24, { y: -2.6, z: 40.5, color: 'soil', round: 1.2, ghost: true }); b.box(12, 4, 17, { y: -5.2, z: 40.5, color: 'soil', round: 1.8, ghost: true }); b.box(6, 4, 9, { y: -8, z: 41, color: 'bark', round: 1.8, ghost: true });
    for (let i = 0; i < 5; i++) b.box(17.4, 0.1, 2.4, { y: -0.03, z: 30.8 + i * 4.9, color: '#58a83a', ghost: true, round: 0.04, shadow: false });
    b.spawnGrid(0, 0, 44, 8);
    const slope = (s: number): Station => { const z = 29.2 - s, u = clamp((29.2 - z) / 6.8, 0, 1); return { c: new Vector3(0, u * 3.2 + 0.02, z), side: new Vector3(1, 0, 0), w: 11 * tipped(12.4 - s) }; };
    b.ramp([0, 0, 29.2], [0, 3.2, 22.4], 11, { hidden: true, h: 0.6 }); b.floor(0, 19.2, 11, 6.6, 3.2, { hidden: true, h: 0.6 }); put(b.root, ribbonGeo(slope, 12.4, LEAF));
    disc(b, 0, R, 3.2, 6.3, LEAF); cp(3, R, 3.2, 9);
    add([0, 0, 38], { spread: 4 }); add([0, 0, 31], { spread: 3 }); add([0, 2, 25], { spread: 3 }); add([0, 3.2, 19], { spread: 2 }); go(9, R, 3.2); go(20, R, 3.2, { act: 'jump', spread: 0.6 });

    // ---- 1. leaf steps: two saggy leaves, then blossoms that fling you up
    drooper(b, at(50, R, 4.1), 4.9, 0.5, 0.15); go(49, R, 4.1, { r: 2.2 }); go(65, R, 4.1, { act: 'jump', spread: 1 });
    drooper(b, at(94, R, 4.7), 4.7, 0.5, 0.15); go(93, R, 4.7, { r: 2.2 }); const fork0 = go(108, R, 4.7, { act: 'jump', spread: 0.4 });
    const pads = [12.7, 18.8].map((r) => { blossom(b, at(125.5, r, 5), 2.9, 17.5); petiole(b, 125.5, r, 4.6, 0.4); return go(125.5, r, 5, { r: 1.5, spread: 0.5 }); });
    nav[fork0].next = pads; const l3 = go(151, R, 9.2, { r: 2.4 }); for (const k of pads) nav[k].next = [l3];

    // ---- 2. two sweeping tendrils
    arc(b, [[145, 9.2, R, 9.5], [166, 9.2, R, 9]], LEAF, [true, true]); disc(b, 172, R, 9.2, 6.8, LEAF); cp(147.5, R, 9.2, 7);
    tendril(b, { at: at(172, R, 9.2), len: 5.6, arms: 2, speed: 1.5 });
    go(163, 19.4, 9.2, { spread: 0.7 }); go(175, 20, 9.2, { spread: 0.7 }); go(187, 17.5, 9.2);
    arc(b, [[178, 9.2, R, 8], [190, 9.2, R, 8], [211, 11.4, R, 8], [230, 11.4, R, 8]], LEAF, [true, true]); petiole(b, 200, R, 9.8);
    go(199, R, 10.2, { spread: 2 }); go(211, R, 11.4, { spread: 2 });
    disc(b, 236, R, 11.4, 6.8, FRESH); tendril(b, { at: at(236, R, 11.4), len: 5.6, arms: 2, speed: -1.6, phase: 0.1 });
    go(228, 19.4, 11.4, { spread: 0.7 }); go(240, 20, 11.4, { spread: 0.7 }); go(252, 17.5, 11.4);

    // ---- 3. daisy wheels: hop on a petal, cross the middle, ride another petal out
    arc(b, [[243, 11.4, R, 8], [270, 11.4, R, 7.5]], FRESH, [true, true]); cp(263, R, 11.4, 6);
    const W1 = at(294, R, 11.8), W2 = at(341, R, 13), next = at(367, R, 14.2);
    go(262, R, 11.4, { spread: 1 }); go(268, R, 11.4, { act: 'jump', spread: 0.4 });
    for (const [p, q, s] of [[W1, W2, 0.75], [W2, next, -0.75]] as const) {
      const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz), out = Math.atan2(dx, dz), ready = daisy(b, p, s, out);
      add(p, { r: 1.2, spread: 0.3, go: ready }); add([p[0] + (dx / l) * 4.6, p[1], p[2] + (dz / l) * 4.6], { act: 'jump', spread: 0.2 });
    }

    // ---- 4. narrow bridge under the swinging pods
    const y3 = arc(b, [[362, 14.2, R, 7], [378, 14.2, R, 7.5], [384, 14.5, R, 5.6], [432, 18.4, R, 5.6], [452, 18.4, R, 7]], FRESH, [true, true]); cp(372, R, 14.2, 5.5); petiole(b, 370, R, 14.2); petiole(b, 397, R, 15.5); petiole(b, 415, R, 17);
    go(368, R, 14.2, { r: 2 });
    for (const [i, a] of [389, 406, 423].entries()) { const y = y3(a), clear = pod(b, { a, r: R, y, len: 8, swing: 0.8, period: 3.3, phase: i * 0.21 }); go(a - 10, R, y3(a - 10), { go: clear, spread: 0.8, r: 1.3 }); go(a, R, y, { spread: 0.6 }); }
    go(434, R, 18.4);

    // ---- 5. fork: outside is long, wide and patrolled by ladybirds; inside is short, bouncy and sags
    disc(b, 457, 16.5, 18.4, 6.6, FRESH); cp(447, 16.5, 18.4, 7); const fork = go(458, 16, 18.4, { r: 2 });
    const y4 = arc(b, [[461, 18.4, 17, 8], [476, 18.4, 17.5, 7.8], [578, 25.4, 17.5, 7.8], [604, 25.4, 16.5, 8]], FRESH, [true, true]); for (const a of [497, 522, 547, 572]) petiole(b, a, 17.5, y4(a));
    [500, 526, 552].forEach((a, i) => ladybird(b, { a, r0: 15, r1: 20, y: y4(a), period: 4.6 - i * 0.3, phase: i * 0.37 }));
    const steady = go(474, 17.5, 18.4, { spread: 2 }); for (const a of [488, 502, 516, 530, 544, 558, 572, 586]) go(a, 17.5, y4(a), { spread: 2.2 });
    const join = go(600, 16, 25.4, { r: 2.4 });
    blossom(b, at(486, 10, 18.3), 2.3, 19); petiole(b, 486, 10, 17.9, 0.4); drooper(b, at(529, 10, 22.4), 2, 0.6, 0.24); blossom(b, at(571, 10.2, 23.2), 1.9, 15.5); petiole(b, 571, 10.2, 22.8, 0.4);
    disc(b, 550, 10.6, 20.9, 2.8, CATCH); disc(b, 585, 9.6, 24, 2.4, CATCH);
    const risky = go(469, 12.4, 18.4, { spread: 0.4 }); go(486, 10, 18.3, { r: 1.3, spread: 0.3 }); go(529, 10, 22.4, { r: 1.2, spread: 0.2 }); go(537.5, 10, 22.4, { act: 'jump', spread: 0.3, go: pod(b, { a: 551, r: 10, y: 22.1, len: 5, swing: 0.55, period: 2.8, phase: 0.1 }) }); go(571, 10.2, 23.2, { r: 1.3, spread: 0.3, next: [join] });
    go(546, 12, 20.9, { act: 'jump', next: [steady + 4] }); go(585, 10, 24, { act: 'jump', next: [join] }); // from the catch leaves back to the steady lane
    nav[fork].next = [steady, steady, risky];
    disc(b, 607, 15.6, 25.4, 6.6, FRESH); cp(602, 16, 25.4, 8); const roll = go(617, R, 25.4); nav[join].next = [roll];

    // ---- 6. borlotti beans rolling down the spiral, one lane at a time
    const y5 = arc(b, [[611, 25.4, R, 8], [623, 25.4, R, 9], [732, 32.6, R, 9], [766, 32.6, R, 8.5]], HIGH, [true, true]); for (const a of [642, 667, 692, 717, 744]) petiole(b, a, R, y5(a));
    const br = 0.78, lane = (r: number, out: P3[], src: P3[]) => [...src, ...Array.from({ length: 19 }, (_, i) => { const a = 731 - i * 4.8; return at(a, r, y5(a) + br); }), ...out];
    beans(b, { path: lane(13.7, [at(638, 9.8, 27), at(633, 7.8, 23), at(630, 7.4, 12)], [at(749, 7.2, 35), at(740, 10.6, 32.6 + br)]), r: br, every: 3, speed: 7 });
    beans(b, { path: lane(18.3, [at(638, 22.4, 27), at(630, 25, 21), at(626, 26, 10)], [at(749, 7.2, 35), at(741, 11.6, 32.6 + br)]), r: br, every: 3, speed: 7, phase: 0.5 });
    for (const a of [630, 643, 656, 669, 682, 695, 708, 721]) go(a, R, y5(a), { spread: 2.2 }); go(742, R, 32.6, { spread: 2 }); cp(751, R, 32.6, 7);

    // ---- 7. bellows blowing across the gaps, a last pod, then a warm updraught
    const calm0 = bellows(b, { a0: 768, a1: 809, y: 33, period: 2.9, phase: 0 }), calm1 = bellows(b, { a0: 857, a1: 890, y: 34.8, period: 2.9, phase: 0.45 });
    go(756, R, 32.6, { spread: 1 }); go(763.5, R, 32.6, { act: 'jump', spread: 0.4, go: calm0 });
    disc(b, 795, R, 33.4, 4.4, HIGH); go(794, R, 33.4, { spread: 0.6 }); const swing = pod(b, { a: 818, r: R, y: 34.4, len: 8, swing: 0.8, period: 3.4, phase: 0.3 }); go(808, R, 33.4, { act: 'jump', spread: 0.4, go: swing });
    disc(b, 841, R, 34.3, 4.4, HIGH); go(840, R, 34.3, { spread: 0.6 }); go(854, R, 34.3, { act: 'jump', spread: 0.4, go: calm1 });
    disc(b, 887, R, 35.2, 4.4, HIGH); go(885, R, 35.2, { spread: 0.6 }); go(897, R, 35.2, { spread: 0.4, r: 1.2 });
    const [tx, , tz] = at(905, R, 0); thermal(b, tx, tz, 3.4, 30.5, 43.6);
    disc(b, 941, R, 41.6, 5.2, HIGH);

    // ---- 8. shrinking puffs, out over the drop
    const U = vec(at(941, R, 41.6)), rows: P3[] = [[-20.6, 41.6, -15.6], [-27.4, 41.4, -16.2], [-34, 41.2, -14], [-39.8, 41, -10]], d0 = new Vector3(rows[0][0] - U.x, 0, rows[0][2] - U.z).normalize();
    b.checkpoint(U.x, U.y, U.z, 6, facing(d0.x, d0.z)); go(934, R, 41.6, { r: 2 }); const lip = add([U.x + d0.x * 4.5, U.y, U.z + d0.z * 4.5], { act: 'jump', spread: 0.5 }); let prev = [lip];
    rows.forEach((p, i) => {
      const q = rows[i + 1] ?? [-46.6, 0, -3], o = i ? rows[i - 1] : [U.x, 0, U.z], l = Math.hypot(q[0] - o[0], q[2] - o[2]), nx = -(q[2] - o[2]) / l, nz = (q[0] - o[0]) / l, pair: number[] = [];
      for (const s of [-1, 1]) { const x = p[0] + nx * 2.8 * s, z = p[2] + nz * 2.8 * s; puff(b, x, p[1], z, 2.6); pair.push(add([x, p[1], z], { r: 1.5, spread: 0.4 })); }
      prev.forEach((k, j) => { nav[k].next = i ? [pair[j]] : pair; }); prev = pair;
    });

    // ---- 9. thunderhead, then the last leaf: straight up, beans down, can in full view. h = metres left to the stalk
    const h0 = 40, h1 = 8.2, yb = 40.5, deck = (h: number) => yb + clamp((h0 - h) / (h0 - h1), 0, 1) * (TOP - yb), rise = (TOP - yb) / (h0 - h1), hyp = Math.hypot(h0 - h1, TOP - yb);
    b.cyl(6.8, 2, { x: -47, y: yb - 1, hidden: true }); b.floor(-41.6, 0, 3.6, 9.4, yb, { hidden: true, h: 0.6 }); b.floor(-38, -5.35, 2.9, 1.3, yb + 0.1, { hidden: true, h: 0.5, surface: { bounce: 14.6 }, tag: 'bouncer' }); /* plugs the slot between the last puff and the leaf */ b.checkpoint(-46, yb, 0, 7, -Math.PI / 2);
    put(b.root, fuse(paint(place(new CylinderGeometry(6.9, 6.3, 0.9, 40), -47, yb - 0.45, 0), '#fff3ea'), ...Array.from({ length: 13 }, (_, i) => { const t = (i / 13) * 6.283, k = b.rng.range(1.5, 2.3); return ball(k, (_x, y, _z, o) => o.lerpColors(C('#e3b6cf'), C('#fffdf6'), smooth((y - yb + 3.6) / 3.4)), -47 + Math.sin(t) * 6.1, yb + (Math.sin(t) > 0.55 ? -0.15 : 0.35) - k * 0.9, Math.cos(t) * 6.1, [1.15, 0.9, 1.15]); }), ...Array.from({ length: 9 }, (_, i) => { const t = i * 2.4, q = Math.sqrt(i) * 1.75; return ball(1, i % 2 ? '#ffe9e0' : '#fffdf6', -47 + Math.sin(t) * q, yb - 0.02, Math.cos(t) * q, [1.5, 0.07, 1.2], 12); }), place(cloudGeo(b, 13, 5, 11), -47, yb - 3.4, 0), ball(1.9, '#fffaf0', -41.6, yb - 1.45, 2.8, [1, 0.8, 1.2]), ball(2, '#fff3df', -41.4, yb - 1.5, -2.6, [1, 0.8, 1.3]), ball(1.9, '#fffaf0', -41.3, yb - 1.45, 0, [1, 0.8, 1.2])), fluffy());
    const island = add([-46, yb, -1.5], { r: 2.2, spread: 0.8 }); for (const k of prev) nav[k].next = [island]; add([-41, yb, 0], { spread: 3 });
    b.ramp([-h0, yb, 0], [-h1, TOP, 0], 9.4, { hidden: true, h: 0.6 }); b.floor(-6.2, 0, 4.4, 9, TOP, { hidden: true, h: 0.6 });
    put(b.root, ribbonGeo((s) => { const h = s < hyp ? lerp(h0, h1, s / hyp) : h1 - (s - hyp); return { c: new Vector3(-h, deck(h) + 0.01, 0), side: new Vector3(0, 0, 1), w: 9.4 * (s < 2.4 ? lerp(0.75, 1, Math.sqrt(1 - (1 - s / 2.4) ** 2)) : tipped(hyp + 4.4 - s)) }; }, hyp + 4.4, HIGH));
    // rolled edges save most tumbles
    for (const s of [-1, 1]) {
      b.ramp([-37, deck(37) + 0.5, s * 4.75], [-h1, TOP + 0.5, s * 4.75], 0.6, { hidden: true, h: 0.9 });
      put(b.root, tube([38.8, 37, 30, 20, 12, 8.4, 7].map((h, i) => new Vector3(-h, deck(h) + (i ? 0.12 : -0.3), s * (i > 5 ? 5.2 : 4.75))), (u) => 0.42 * Math.min(1, u * 12 + 0.2, (1 - u) * 14 + 0.1), 40, 8, '#5fd070'));
    }
    put(b.root, tube([new Vector3(-2, 42, 0), new Vector3(-10, 48, 0), new Vector3(-20, deck(20) - 1.6, 0), new Vector3(-32, deck(32) - 1.2, 0), new Vector3(-39, yb - 0.9, 0)], (u) => 1.05 - u * 0.85, 26, 8, '#3fae5c'));
    const tumble = (from: number, z: number): P3[] => [[-11, deck(11) + 1.9, from * 6.6], [-12.6, deck(12.6) + 1.7, from * 4.6], [-15, deck(15) + br * Math.hypot(1, rise), z], [-38.6, deck(38.6) + br, z], [-42.4, yb - 1.1, z]];
    beans(b, { path: tumble(-1, -3), r: br, every: 4, speed: 8 }); beans(b, { path: tumble(1, 0), r: br, every: 4, speed: 8, phase: 0.34 }); beans(b, { path: tumble(1, 3), r: br, every: 4, speed: 8, phase: 0.67 });
    for (const h of [36, 32, 28, 24, 20, 16, 12]) add([-h, deck(h), 0], { spread: 3 }); add([-8, TOP, 0], { spread: 2 }); add([-1.5, TOP, 0], { spread: 0.8 });
    b.path(nav);

    // ---- the crown and the can
    b.cyl(7.6, 0.8, { y: TOP - 0.4, hidden: true }); put(b.root, place(leafGeo(7.6, HIGH, 1, 3), 0, TOP, 0));
    b.cyl(1.9, 1.3, { y: TOP + 0.65, hidden: true }); put(b.root, fuse(paint(place(new CylinderGeometry(1.45, 1.8, 1.15, 28), 0, TOP + 0.55, 0), 'terracotta'), paint(place(new CylinderGeometry(1.95, 1.95, 0.4, 28), 0, TOP + 0.2, 0), 'clay'), paint(place(new CylinderGeometry(1.62, 1.62, 0.16, 28), 0, TOP + 1.2, 0), 'butter')));
    b.finishLine(0, TOP, 0, 5.2, 5.2, 8);
    const gold = mat('#ffcb2e', { metalness: 0.8, roughness: 0.2, emissive: '#b87a00', emissiveIntensity: 0.65 }), can = new Mesh(canGeo(), gold); can.castShadow = true; can.userData.keep = true; b.decor(can, 0, TOP + 1.3, 0, 0, 1.6);
    const glow = (o: number) => new MeshBasicMaterial({ color: '#ff9d1c', transparent: true, opacity: o, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
    const beam = new Mesh(fuse(place(new CylinderGeometry(3.4, 1.5, 46, 28, 1, true), 0, 23, 0), place(new CylinderGeometry(1.7, 0.9, 46, 20, 1, true), 0, 23, 0)), glow(0.2)); beam.userData.keep = true; b.decor(beam, 0, TOP + 1.2, 0);
    const rays = new Mesh(fuse(...Array.from({ length: 12 }, (_, i) => place(new ConeGeometry(0.42, i % 2 ? 6.5 : 4.6, 4, 1, true), 0, i % 2 ? 5.2 : 4.3, 0, 0, 0, 0, [1, 1, 0.12]).applyMatrix4(new Matrix4().makeRotationZ((i / 12) * Math.PI * 2)))), glow(0.34)); rays.userData.keep = true; b.decor(rays, 0, TOP + 3.2, 0, Math.PI / 2);
    const sparks = new Mesh(fuse(...Array.from({ length: 18 }, (_, i) => { const t = (i / 18) * 6.283 * 3, r = 2.3 + (i % 3) * 0.6; return place(new IcosahedronGeometry(0.09 + (i % 3) * 0.04, 0), Math.sin(t) * r, 0.4 + (i / 18) * 5, Math.cos(t) * r); })), glow(1)); sparks.userData.keep = true; b.decor(sparks, 0, TOP + 0.6, 0);
    b.onFrame((t) => { can.rotation.y = t * 0.7; can.position.y = TOP + 1.55 + Math.sin(t * 2) * 0.16; rays.rotation.z = t * 0.25; rays.scale.setScalar(1 + Math.sin(t * 3) * 0.06); sparks.rotation.y = -t * 1.1; beam.scale.x = beam.scale.z = 1 + Math.sin(t * 2.3) * 0.07; });

    dress(b);

    // Falling a whole turn would be worse than respawning, so give up on anyone well below their checkpoint. Small falls land on lower leaves.
    b.onStep(() => { if (b.phase === 'play') for (const c of b.world.characters) if (c.active && !c.remote && !c.grounded && c.pos.y < (b.checkpoints[c.checkpoint]?.y ?? 0) - 8 && c.pos.y > b.killY) { c.falls++; c.active = false; c.respawnT = 0.7; b.world.emit('fall', c, 1); } });

    // up round the outside, over the top of the puffs, and in along the last ramp
    const shot = (a: number, r: number, y: number, look: number) => ({ from: at(a, r, y), look: [0, look, 0] as P3 });
    b.flyover = [{ from: [2, 4, 57], look: [0, 6, 20] }, shot(22, 41, 9, 9), shot(62, 37, 15, 13), shot(110, 36, 24, 21), shot(160, 37, 35, 31), shot(205, 41, 48, 42), shot(240, 42, 56, 49), shot(262, 30, 60, 54), { from: [-14, TOP + 5, 4], look: [0, TOP + 3, 0] }];
  },
};

/** Everything that is only there to be looked at. */
function dress(b: Level) {
  const rng = b.rng, shades = [['#1f7046', '#5fce66'], ['#2b8a50', '#84e076'], ['#1c6444', '#4fbd60']];
  // three stems twisted round each other
  const gs: BufferGeometry[] = shades.map(([lo, hi], i) => {
    const A = C(lo), B = C(hi), pts = Array.from({ length: 30 }, (_, j) => { const y = lerp(-54, TOP - 1.4, j / 29), t = i * 2.094 + y * 0.13, r = lerp(2.9, 1.7, j / 29); return new Vector3(Math.sin(t) * r, y, Math.cos(t) * r); });
    return tube(pts, (u) => lerp(2.75, 1.7, u) + Math.sin(u * 95 + i) * 0.09, 110, 12, (u, _k, o) => { o.lerpColors(A, B, clamp(u * 1.15 - 0.1 + Math.sin(u * 95 + i) * 0.08, 0, 1)); });
  });
  b.cyl(4.9, 74, { y: TOP - 37.6, hidden: true });
  // garden cane and twine give the scale away
  for (const a of [150, 285]) { const p = vec(at(a, 6.5, 6)); gs.push(paint(place(new CylinderGeometry(0.32, 0.36, 106, 9), p.x, p.y - 12, p.z), (_x, y, _z, o) => { o.copy(C(Math.abs(y % 6) < 0.25 ? 'bark' : 'mustard')).multiplyScalar(0.92); })); }
  for (const y of [13, 32, 46]) for (const k of [0, 0.34]) gs.push(paint(place(new TorusGeometry(6.6, 0.14, 6, 46), 0, y + k, 0, Math.PI / 2 + 0.05, k * 3), 'cream'));
  // side leaves, blossoms and curls hugging the stalk, clear of the inner route
  const free = (a: number, y: number) => !(y > 16 && y < 31 && a > 115 && a < 240);
  for (let i = 0; i < 46; i++) {
    const a = rng.range(0, 360), y = lerp(-8, TOP - 4, i / 45), s = rng.range(1.1, 1.9), r = rng.range(6, 7.6); if (!free(a, y)) continue; const [x, , z] = at(a, r, y);
    gs.push(place(leafGeo(s, rng.pick([LEAF, FRESH, HIGH]), i, 0.3), x, y, z, 0.35 + rng.range(0, 0.4), a * D, 0, [0.8, 1, 1.25]));
    if (i % 3 === 0) { const [fx, , fz] = at(a + 24, 5.6, y); for (let k = 0; k < 5; k++) gs.push(ball(0.42, k % 2 ? '#f7d3e4' : 'radish', fx + Math.sin(k * 1.26) * 0.42, y + 0.4 + Math.cos(k * 1.26) * 0.42, fz, 1, 8)); }
  }
  for (let i = 0; i < 12; i++) {
    const a = i * 137.5, y = 3 + i * 3.7, dir = i % 2 ? 1 : -1; if (!free(a % 360, y)) continue;
    const pts = [vec(at(a, 4, y - 1)), vec(at(a + 8 * dir, 6.4, y))]; for (let k = 0; k < 9; k++) { const t = k * 0.8, r = 1.15 - k * 0.11, o = 8 + Math.sin(t) * r; pts.push(vec(at(a + 16 * dir, o, y + 1.2 - Math.cos(t) * r))); }
    gs.push(tube(pts, (u) => 0.26 - u * 0.19, 40, 6, '#8be080'));
  }
  // crown: calyx leaves behind and beside the can, never in front of it
  for (const [a, s, t] of [[-90, 3.6, 1.0], [-132, 3.1, 0.9], [-48, 3.1, 0.9], [-172, 2.6, 0.75], [-8, 2.6, 0.75]]) { const [x, , z] = at(a + 180, 8.6, 0); gs.push(place(leafGeo(s, FRESH, a, 0.35), x, TOP + 1.2, z, -t, (a + 180) * D, 0, [0.8, 1, 1.35])); }
  // pods that spit the last beans, lying either side of the ramp top
  for (const s of [-1, 1]) gs.push(tube([-2.6, -1.5, 0, 1.5, 2.6].map((k) => new Vector3(-9.4 - Math.abs(k) * 0.3, TOP + 0.2 + Math.abs(k) * 0.12, s * (8.4 + k * 0.62))), (u) => 0.1 + Math.sin(Math.PI * clamp(u, 0.02, 0.98)) ** 0.5 * 1.35, 26, 12, stripes(12, 'moss', 'leaf')), ball(1.05, '#24401f', -11, TOP, s * 7.1, [1, 1, 0.7]));
  gs.push(ball(1.5, '#24401f', ...at(749, 6.6, 35.2)), paint(place(new TorusGeometry(1.45, 0.4, 8, 22), ...at(749, 7.2, 35.1), 0, 749 * D), 'moss'));
  // start: bean canes with bunting, flowerpots, tufts
  for (const s of [-1, 1]) { gs.push(paint(place(new CylinderGeometry(0.2, 0.24, 7, 9), s * 7.6, 3.4, 33.5, 0, 0, s * 0.06), 'mustard')); for (const [z, k] of [[50, 1.3], [46.5, 0.9]]) gs.push(paint(place(new CylinderGeometry(1.1 * k, 0.75 * k, 1.7 * k, 20), s * 7.4, 0.85 * k, z), 'terracotta'), paint(place(new CylinderGeometry(1.25 * k, 1.25 * k, 0.4 * k, 20), s * 7.4, 1.65 * k, z), 'clay'), place(leafGeo(0.8 * k, FRESH, z, 0.2), s * 7.1, 2.8 * k, z, 0.5, z), tube([new Vector3(s * 7.4, 1.6 * k, z), new Vector3(s * 7.6, 2.4 * k, z), new Vector3(s * 7.1, 2.75 * k, z)], () => 0.09, 6, 5, 'moss')); }
  const flags = ['tomato', 'butter', 'denim', 'radish', 'mustard'], sag = (x: number) => 6.6 - (1 - (x / 7.4) ** 2) * 1.3;
  gs.push(tube([-7.4, -5, -2.5, 0, 2.5, 5, 7.4].map((x) => new Vector3(x, sag(x), 33.5)), () => 0.05, 24, 5, 'bark'));
  for (let i = 0; i < 11; i++) { const x = -6.5 + i * 1.3; gs.push(paint(place(new ConeGeometry(0.42, 0.95, 3), x, sag(x) - 0.5, 33.5, Math.PI, 0.52, 0, [1, 1, 0.16]), flags[i % 5])); }
  for (let i = 0; i < 40; i++) { const e = rng.chance(0.5), x = e ? rng.range(7.6, 8.6) * (rng.chance(0.5) ? 1 : -1) : rng.range(-8, 8), z = e ? rng.range(29, 52) : rng.range(50.5, 52.4); gs.push(paint(place(new ConeGeometry(0.13, rng.range(0.4, 0.9), 5), x, 0.25, z, rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3)), rng.pick(['leaf', 'sprout', 'moss']))); }
  for (const g of gs) put(b.root, g);

  // clouds: a floor to fall into, and a drifting ring for depth
  const floor: BufferGeometry[] = [], ring: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) { const a = i * 137.5 + 40, r = 20 + Math.sqrt(i) * 14, w = rng.range(14, 24), [x, , z] = at(a, r, 0); floor.push(place(cloudGeo(b, w, rng.range(5, 7), w * 0.7, 4), x, rng.range(-25, -14), z, 0, rng.range(0, 6))); }
  for (let i = 0; i < 10; i++) { const a = i * 36 + rng.range(-8, 8), w = rng.range(11, 20), [x, , z] = at(a, rng.range(62, 84), 0); ring.push(place(cloudGeo(b, w, w * 0.36, w * 0.5, 5), x, rng.range(2, 52), z, 0, a * D)); }
  put(b.root, fuse(...floor), fluffy(), false); const drift = put(b.root, fuse(...ring), fluffy(), false); drift.userData.keep = true; b.onFrame((t) => { drift.rotation.y = t * 0.006; });
}
export default level;
