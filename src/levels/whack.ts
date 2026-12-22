import {
  type BufferGeometry, CapsuleGeometry, Color, DoubleSide, Euler, IcosahedronGeometry, InstancedMesh, Material, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Quaternion, Shape, ShapeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { col } from '../art/palette';
import { clamp, lerp, smooth, type Rng } from '../core/rng';
import { Batch, type T as Put } from '../env/batch';
import type { Body, Level } from '../kit';
import type { Character } from '../physics/character';
import type { Collider } from '../physics/collider';
import type { LevelDef } from './types';

// ---------------------------------------------------------------- the bed
const N = 6, PITCH = 4.3, HALF = (N * PITCH) / 2, CELLS = N * N, DEEP = 2.2, SPADES = 6;
const FLOOR = -11, LAWN = -12.1;
/** the plot stays solid this long after the slam, then the spade lifts it out */
const PRY = 0.5, RISE = 0.9;
const cx = (k: number) => ((k % N) - (N - 1) / 2) * PITCH, cz = (k: number) => (Math.floor(k / N) - (N - 1) / 2) * PITCH;
const cellAt = (x: number, z: number) => { const i = Math.round(x / PITCH + (N - 1) / 2), j = Math.round(z / PITCH + (N - 1) / 2); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
const ringOf = (k: number) => Math.max(Math.abs((k % N) - 2.5), Math.abs(Math.floor(k / N) - 2.5)) - 0.5; // 0 middle, 2 rim
const AROUND = Array.from({ length: CELLS }, (_, k) => Array.from({ length: CELLS }, (_, o) => o).filter((o) => o !== k && Math.abs((o % N) - (k % N)) < 2 && Math.abs(Math.floor(o / N) - Math.floor(k / N)) < 2));
const BESIDE = AROUND.map((a, k) => a.filter((o) => o % N === k % N || Math.floor(o / N) === Math.floor(k / N)));

// ---------------------------------------------------------------- choreography
/** Every attack: `warn` = telegraph appears, `go` = it can hurt, `end` = tool is free again. Seconds since kickoff. */
interface Cue { warn: number; go: number; end: number }
interface Slam extends Cue { cell: number; tool: number; back: number; from: number; swap: number; knocks: boolean; heat: number }
type Tool = 'rake' | 'hoe' | 'can' | 'roller';
/** q = quarter turns of heading (or corner for the hoe), u = sideways offset of the lane, w = lanes covered, v = speed */
interface Sweep extends Cue { kind: Tool; q: number; u: number; w: number; v: number; heat: number }

/** Plots that must be gone for good by a given heat. */
const LOSS: [number, number][] = [[0.33, 0], [0.45, 5], [0.57, 12], [0.67, 19], [0.77, 26], [0.85, 31], [0.9, 34]];
const lostBy = (h: number) => { for (let i = 1; i < LOSS.length; i++) if (h < LOSS[i][0]) return lerp(LOSS[i - 1][1], LOSS[i][1], clamp((h - LOSS[i - 1][0]) / (LOSS[i][0] - LOSS[i - 1][0]), 0, 1)); return 34; };

/** The whole show, written before kickoff from the seed, so it is the same for everyone and bots can read ahead. */
export function choreograph(rng: Rng, dur: number) {
  const slams: Slam[] = [], sweeps: Sweep[] = [], ready = new Array<number>(CELLS).fill(0), free = new Array<number>(SPADES).fill(0);
  let lost = 0;
  const heat = (t: number) => clamp(t / dur, 0, 0.999), notice = (h: number) => lerp(1.55, 0.86, h);
  // --- the big tools: two independent voices, so they start to overlap as the gaps close
  const voice = (kinds: Tool[], start: number, gapA: number, gapB: number) => {
    let bag: Tool[] = [];
    for (let t = start; t < dur + 4;) {
      if (!bag.length) bag = rng.shuffle(kinds);
      const kind = bag.pop()!, h = heat(t), W = notice(h) + 0.25, go = t + W, q = rng.int(0, 3); let v = 0, u = 0, w = N, len = 0;
      if (kind === 'rake') { v = lerp(6.2, 9.5, h); len = (HALF * 2 + 6) / v; }
      else if (kind === 'hoe') { v = rng.chance(0.5) ? 1 : -1; len = lerp(3.2, 2.3, h); }
      else {
        w = kind === 'roller' ? 2 : h > 0.45 ? 2 : 1; u = (rng.int(0, N - w) - (N - w) / 2) * PITCH;
        if (kind === 'can') { v = lerp(6.6, 8.8, h); len = 3; } else { v = lerp(7, 11, h); len = (HALF * 2 + 7) / v; }
      }
      sweeps.push({ kind, warn: t, go, end: go + len, q, u, w, v, heat: h }); t = go + len + lerp(gapA, gapB, h);
    }
  };
  voice(['rake', 'hoe'], 9.5, 6, -0.4); voice(['can', 'roller'], 15, 5.5, 0.2);
  const holdsTogether = (gone: number) => {
    const left = ready.map((r, k) => r < Infinity && k !== gone), first = left.indexOf(true); if (first < 0) return false;
    const seen = new Set([first]), todo = [first]; while (todo.length) for (const o of AROUND[todo.pop()!]) if (left[o] && !seen.has(o)) { seen.add(o); todo.push(o); }
    return seen.size === left.filter(Boolean).length;
  };
  const dig = (k: number, hit: number, o: { from?: number; knocks?: boolean; extra?: number } = {}) => {
    const h = heat(hit), W = notice(h) + (o.extra ?? 0), fake = o.from !== undefined, swap = hit - W, warn = fake ? swap - 0.95 : swap;
    if (k < 0 || warn < 0.8 || ready[k] > warn || !AROUND[k].some((n) => ready[n] <= warn)) return false;
    const down = ready.filter((r) => r > hit).length; if (down - lost >= Math.min(9, (CELLS - lost) * 0.42)) return false;
    // early on, let a rake or hoe have the stage mostly to itself
    if (h < 0.45 && !rng.chance(h) && sweeps.some((s) => (s.kind === 'rake' || s.kind === 'hoe') && hit > s.go - 0.8 && hit < s.end + 0.2)) return false;
    const tool = free.findIndex((f) => f <= warn - 0.3); if (tool < 0) return false;
    const gone = lost < lostBy(h) && holdsTogether(k); if (gone) lost++;
    const back = gone ? Infinity : hit + PRY + (h > 0.86 ? rng.range(1.2, 2.2) : rng.range(5, 8));
    ready[k] = back + (gone ? 0 : RISE); free[tool] = hit + 1.5;
    slams.push({ warn, go: hit, end: hit + 1.4, cell: k, tool, back, from: o.from ?? -1, swap, knocks: !!o.knocks, heat: h }); return true;
  };
  const up = (t: number) => ready.map((_, k) => k).filter((k) => ready[k] <= t - 1.4);
  const pick = (t: number, h: number) => { const a = up(t); if (!a.length) return -1; let best = -1, bs = -1; for (let i = 0; i < 4; i++) { const k = rng.pick(a), s = rng() + ringOf(k) * h * 0.55; if (s > bs) { bs = s; best = k; } } return best; };

  // --- spade figures: take the first hit time, return the last
  const chase = (t: number, h: number) => { let k = pick(t, h); const n = 1 + Math.round(h * 3 + rng()); for (let i = 0; i < n; i++, t += lerp(0.75, 0.4, h)) { dig(k, t); const o = AROUND[k < 0 ? 0 : k].filter((x) => ready[x] <= t - 1); k = o.length ? rng.pick(o) : pick(t, h); } return t; };
  const march = (t: number, h: number) => { const line = rng.int(0, N - 1), row = rng.chance(0.5), rev = rng.chance(0.5), beat = lerp(0.62, 0.34, h); for (let i = 0; i < N; i++, t += beat) { const a = rev ? N - 1 - i : i; dig(row ? line * N + a : a * N + line, t); } return t; };
  const mirror = (t: number, h: number) => { for (let i = 0; i < 2 + Math.round(h); i++, t += lerp(1.1, 0.7, h)) { const k = pick(t, h); if (k >= 0) { dig(k, t); dig(CELLS - 1 - k, t); } } return t; };
  const chord = (t: number, h: number) => { const n = Math.round(lerp(3, 6, h)); for (let i = 0; i < n; i++) dig(pick(t, h), t, { extra: 0.25 }); return t + 0.3; };
  const stairs = (t: number, h: number) => { const flip = rng.chance(0.5), off = rng.int(-1, 1), beat = lerp(0.6, 0.36, h); for (let i = 0; i < N; i++, t += beat) { const j = i + off; if (j >= 0 && j < N) dig(j * N + (flip ? N - 1 - i : i), t); } return t; };
  const fake = (t: number, h: number) => { t += 0.9; for (let i = 0; i < (h > 0.45 ? 2 : 1); i++, t += 0.7) { const from = pick(t, 0), o = from < 0 ? [] : BESIDE[from].filter((x) => ready[x] <= t - 2.6); if (o.length) dig(rng.pick(o), t, { from }); } return t; };
  const knock = (t: number, h: number) => { t += 0.4; dig(pick(t, h), t, { knocks: true, extra: 0.45 }); return t; };
  const eye = (t: number, h: number) => { for (const k of rng.chance(0.5) ? [14, 15, 21, 20] : [20, 21, 15, 14]) { dig(k, t); t += lerp(0.6, 0.38, h); } return t; };
  const figures: [number, number, number, (t: number, h: number) => number][] = [ // from heat, to heat, weight
    [0, 0.5, 3, chase], [0.04, 1, 3, march], [0.05, 1, 2, mirror], [0.14, 1, 2.5, chord], [0.1, 1, 2, stairs], [0.03, 0.9, 2.2, fake], [0.06, 0.8, 1.2, knock], [0.12, 0.7, 1, eye], [0.5, 1, 3, chase],
  ];
  let prev: unknown = null, t = 2.8;
  chase(t, 0); t = rng.pick([march, stairs, mirror])(t + 2, 0.05) + 1.2; t = fake(t, 0.1) + 1.2; // always meet the liar early
  while (t < dur + 6) {
    const h = heat(t), can = figures.filter((f) => h >= f[0] && h < f[1] && f[3] !== prev); let r = rng() * can.reduce((a, f) => a + f[2], 0), f = can[0];
    for (const c of can) if ((r -= c[2]) <= 0) { f = c; break; }
    prev = f[3]; t = f[3](t, h) + lerp(1.7, 0.2, h);
  }
  slams.sort((a, b) => a.go - b.go); return { slams, sweeps };
}

// ---------------------------------------------------------------- looks
const MATTE = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide });
const GLOSS = new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.12 });
const WATER = new MeshStandardMaterial({ color: '#58c4cf', roughness: 0.08, transparent: true, opacity: 0.74, emissive: '#1c6d78', emissiveIntensity: 0.35 });
const flat = (color: string, opacity: number) => new MeshBasicMaterial({ color: col(color), transparent: true, opacity, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

const SHADE = flat('#14060c', 0.78), RIM = Object.assign(flat('white', 0.96), { vertexColors: true }), ARROW = flat('white', 0.85), CLOD = new MeshStandardMaterial({ color: '#6b4128', roughness: 1, flatShading: true });

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
const _m = new Matrix4(), _p = new Vector3(), _q = new Quaternion(), _r = new Quaternion(), _s = new Vector3(), _c = new Color(), _e = new Euler();
const NIL = new Matrix4().makeScale(0, 0, 0);
const noise = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

function roundedSquare(half: number, r: number, hole = 0): BufferGeometry {
  const trace = (p: Path, h: number, k: number) => { p.moveTo(-h + k, -h); p.lineTo(h - k, -h); p.quadraticCurveTo(h, -h, h, -h + k); p.lineTo(h, h - k); p.quadraticCurveTo(h, h, h - k, h); p.lineTo(-h + k, h); p.quadraticCurveTo(-h, h, -h, h - k); p.lineTo(-h, -h + k); p.quadraticCurveTo(-h, -h, -h + k, -h); };
  const s = new Shape(); trace(s, half, r); if (hole) { const p = new Path(); trace(p, half - hole, Math.max(0.05, r - hole)); s.holes.push(p); }
  return new ShapeGeometry(s, 4).rotateX(-Math.PI / 2);
}
/** Flat arrow pointing to -z. */
const arrowShape = () => { const s = new Shape(); s.moveTo(-0.85, -0.55); s.lineTo(0, 0.25); s.lineTo(0.85, -0.55); s.lineTo(0.85, 0.05); s.lineTo(0, 0.85); s.lineTo(-0.85, 0.05); return new ShapeGeometry(s).rotateX(-Math.PI / 2); };

/** An empty gardening glove, gripping a shaft that runs along local Y. Nobody inside. */
function glove(b: Batch, at: Put, cuff = 'gingham') {
  b.in(at, () => {
    b.ball(0.92, 'butter', { z: 0.5, sy: 1.12, sz: 0.8 }, { to: 'cream' });
    for (let i = 0; i < 4; i++) b.ball(0.31, 'butter', { y: 0.72 - i * 0.47, z: -0.36, sx: 2.1, sz: 1.1 }, { seg: 10, to: 'cream' });
    b.ball(0.33, 'butter', { x: 0.72, y: 0.98, z: -0.05, sy: 1.7, rz: 0.55 }, { seg: 10, to: 'cream' });
    b.cyl(0.7, 0.98, 1.25, cuff, { z: 1.0, rx: Math.PI / 2 }, { seg: 14 }); b.ring(0.98, 0.17, 'cream', { z: 2.25, rx: Math.PI / 2 }, { seg: 14 }); b.ball(0.93, 'cream', { z: 2.2, sz: 0.3 }, { seg: 12, to: 'white' });
    for (let i = 0; i < 14; i++) { const a = (i / 7) * Math.PI * 2 + (i > 6 ? 0.45 : 0), r = i > 6 ? 0.83 : 0.72; b.in({ rz: -a }, () => b.box(0.36, 0.08, 0.42, 'cream', { y: r, z: i > 6 ? 1.86 : 1.4, rx: -0.22 })); }
  });
}
const SPADE = () => {
  const wood = new Batch(), steel = new Batch();
  steel.slab([[-1.6, 1.9], [-1.55, -0.5], [-0.95, -1.35], [0, -1.8], [0.95, -1.35], [1.55, -0.5], [1.6, 1.9]], 0.2, '#8fa3a8', {}, { bevel: 0.07, to: 'steel' });
  steel.box(0.12, 2.6, 0.16, 'steel', { y: -0.7, z: 0.12 }, { r: 0.05 });
  for (const s of [-1, 1]) steel.box(1.05, 0.2, 0.62, 'steel', { x: s * 1.05, y: 1.85 }, { r: 0.08 });
  steel.cyl(0.46, 0.33, 2.2, 'slate', { y: 1.8 }, { to: 'steel', seg: 14 }); steel.ring(0.36, 0.09, 'mustard', { y: 3.95 }, { seg: 16 });
  wood.cyl(0.27, 0.25, 7.4, 'bark', { y: 3.9 }, { to: 'oak', seg: 12 });
  steel.tube([[0, 11, 0], [-0.95, 11.7, 0], [-1.05, 12.9, 0], [0, 13.1, 0], [1.05, 12.9, 0], [0.95, 11.7, 0], [0, 11, 0]], 0.21, 0.21, 'tomato', {}, { seg: 28 });
  glove(wood, { y: 7.2 }); glove(wood, { y: 13.05, rz: Math.PI / 2, rx: -0.5 }); return { wood: wood.build(), steel: steel.build() };
};

/** One 4.2 m block of garden. Top at y = 0. Six flavours so the bed does not read as tiles. */
function plotGeometry(kind: number): BufferGeometry {
  const b = new Batch(), S = PITCH - 0.09, top = kind === 2 ? '#7a4d2e' : kind === 1 ? '#6f452a' : '#63391f';
  b.box(S, 0.62, S, '#54301c', { y: -0.62 }, { r: 0.16, to: top }); b.box(S - 0.12, 1.1, S - 0.12, '#4a2b1a', { y: -1.55 }, { to: '#6b4128' }); b.box(S - 0.3, 0.75, S - 0.3, '#8a5b39', { y: -DEEP }, { to: '#7a4c2e' });
  for (let i = 0; i < 9; i++) { const a = noise(i + kind * 13) * 6.28, d = S / 2 - 0.14, sx = Math.abs(Math.sin(a)) > 0.7; b.ball(0.13 + noise(i * 3 + kind) * 0.13, i % 3 ? '#a98662' : 'cream', { x: sx ? Math.sign(Math.sin(a)) * d : (noise(i * 7) - 0.5) * S * 0.8, z: sx ? (noise(i * 9) - 0.5) * S * 0.8 : Math.sign(Math.cos(a)) * d, y: -0.8 - noise(i * 5 + kind) * 1.1, sy: 0.75 }, { seg: 8 }); }
  for (let i = 0; i < 4; i++) { const x = (noise(i + kind * 5) - 0.5) * 3, z = (noise(i * 2 + kind * 7) - 0.5) * 3; b.tube([[x, -DEEP + 0.1, z], [x + 0.2, -DEEP - 0.5, z - 0.1], [x - 0.1, -DEEP - 0.9 - noise(i) * 0.5, z + 0.2]], 0.09, 0.02, 'oak', {}, { sides: 5 }); }
  const leafy = (x: number, z: number, n: number, len: number, wid: number, c: string, tip: string, tilt: number) => { for (let i = 0; i < n; i++) b.leaf(len * (0.85 + noise(i + x) * 0.3), wid, c, { x, y: 0.03, z, ry: (i / n) * 6.28 + x, rx: -tilt }, { bend: 0.9, cup: 0.35, tipC: tip, seg: 4 }); };
  if (kind === 0 || kind === 3 || kind === 4) for (let i = 0; i < 4; i++) b.add(new CapsuleGeometry(0.42, S - 1.2, 3, 8).rotateZ(Math.PI / 2), '#6d4226', { y: -0.02, z: (i - 1.5) * 1.02, sy: 0.24 }, { to: '#7d5033' });
  if (kind === 0) for (const [x, z] of [[-1.5, -1.5], [1.4, 1.5], [1.55, -0.5]]) leafy(x, z, 6, 0.62, 0.4, 'moss', 'sprout', 0.5);
  if (kind === 1) { // molehill
    b.ball(1, '#54301c', { y: -0.05, sx: 1.42, sz: 1.42, sy: 0.4 }, { to: '#855735', seg: 14 }); for (let i = 0; i < 9; i++) b.ball(0.16 + noise(i) * 0.12, i % 2 ? '#7a4d2e' : '#5c3620', { x: Math.sin(i * 0.7) * 1.55, z: Math.cos(i * 0.7) * 1.5, y: 0.05 }, { seg: 6 });
    leafy(1.6, 1.6, 5, 0.5, 0.2, 'leaf', 'sprout', 0.9); leafy(-1.7, 1.2, 4, 0.45, 0.2, 'leaf', 'sprout', 0.9);
  }
  if (kind === 2) for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.92; b.box(0.84, 0.13, S + 0.02, i % 2 ? '#c28a52' : '#b07843', { x, y: -0.05, ry: (noise(i + 3) - 0.5) * 0.03 }, { r: 0.05, to: i % 2 ? '#d9a468' : 'oak' }); for (const z of [-1.7, 1.7]) b.cyl(0.07, 0.07, 0.04, 'slate', { x: x + 0.2, y: 0.075, z }, { seg: 8 }); }
  if (kind === 3) { for (const [x, z] of [[-1.35, 1.4], [1.4, -1.4]]) { leafy(x, z, 7, 0.95, 0.85, 'pine', 'leaf', 0.35); b.ball(0.42, 'leaf', { x, y: 0.26, z }, { to: 'sprout', seg: 10 }); } }
  if (kind === 4) for (let i = 0; i < 3; i++) { const x = -1.4 + i * 1.4, z = i % 2 ? 1.5 : -1.5; b.ball(0.24, 'carrot', { x, z, y: 0.02 }, { seg: 10 }); leafy(x, z, 6, 0.75, 0.14, 'moss', 'leaf', 1.15); }
  if (kind === 5) { // straw mulch
    for (let i = 0; i < 26; i++) b.box(0.09, 0.05, 0.9 + noise(i) * 0.5, i % 3 ? 'mustard' : '#c98a2c', { x: (noise(i * 3) - 0.5) * 3.3, z: (noise(i * 5) - 0.5) * 3.2, y: -0.01, ry: noise(i * 7) * 3.1 }, { to: 'butter' });
    for (const [x, z] of [[1.5, 1.45], [-1.55, -1.3]]) { leafy(x, z, 5, 0.55, 0.42, 'moss', 'leaf', 0.5); b.ball(0.2, 'tomato', { x: x - 0.45, z: z - 0.3, y: 0.13, sy: 1.2 }, { seg: 8 }); }
  }
  return b.build();
}

/** Crib, compost pit and a few neighbours, standing in the theme's dusk field (ground there is about y = -13). Pure scenery, two draw calls. */
function dress(b: Level) {
  const g = new Batch(), s = new Batch(), W = HALF + 0.28, H = -LAWN;
  // timber crib around the bed, with strawberry runners spilling over the edge
  for (let side = 0; side < 4; side++) g.in({ ry: (side * Math.PI) / 2 }, () => {
    for (let i = 0; i < 8; i++) g.box(W * 2 + 0.5, 1.46, 0.5, i % 2 ? '#8a5732' : '#7c4d2c', { x: (i % 2) * 0.12, y: -0.52 - (i + 1) * 1.52, z: W + 0.25 }, { r: 0.14, to: i % 2 ? '#b57d49' : '#a87041' });
    for (const x of [-W * 0.5, 0, W * 0.5]) g.box(0.7, H - 0.7, 0.4, 'bark', { x, y: LAWN, z: W + 0.62 }, { r: 0.1, to: 'oak' });
    for (const k of [-1, 1]) g.box(0.5, 8.6, 0.3, 'bark', { x: k * W * 0.27, y: LAWN + 1.2, z: W + 0.6, rz: k * 0.62 }, { r: 0.1, to: 'oak' });
    g.box(W * 2, H - 0.9, 0.2, '#1c100a', { y: LAWN, z: W - 0.05 }, { to: '#4a2b1a' });
    g.cyl(0.66, 0.55, H + 0.65, 'bark', { x: W + 0.3, y: LAWN, z: W + 0.3 }, { to: 'oak', seg: 12 }); g.ball(0.74, 'mustard', { x: W + 0.3, y: 0.95, z: W + 0.3, sy: 0.7 }, { to: 'butter' });
    for (let i = 0; i < 5; i++) { const x = (noise(i + side * 9) - 0.5) * W * 1.7, L = 2.2 + noise(i * 3 + side) * 3.6; g.tube([[x, -0.5, W + 0.45], [x + 0.2, -0.9, W + 1.05], [x + 0.4, -1 - L, W + 0.95]], 0.09, 0.05, 'moss', {}, { sides: 5 }); for (let k = 0; k < 7; k++) { const y = -0.9 - (k / 7) * L; g.leaf(1.05, 0.95, 'moss', { x: x + 0.2 + (k % 2 ? 0.3 : -0.3), y, z: W + 1, ry: k % 2 ? 0.7 : -0.7, rx: 0.5 }, { bend: 0.8, tipC: 'sprout', seg: 3 }); if (k % 3 === 1) s.in({ ry: (side * Math.PI) / 2 }, () => s.ball(0.32, 'tomato', { x: x + 0.5, y: y - 0.35, z: W + 1.25, sy: 1.25 }, { seg: 9, to: 'radish' })); } }
  });
  // posts that hold the plots up, seen once a plot is gone
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) g.cyl(0.26, 0.2, -1.8 - FLOOR, '#4a2b1a', { x: (i - 3) * PITCH, y: FLOOR, z: (j - 3) * PITCH }, { to: 'bark', seg: 7 });
  // compost
  g.box(W * 2, 0.4, W * 2, '#2e1c10', { y: FLOOR - 0.4 }, {});
  const scraps = ['carrot', 'cream', 'moss', 'mustard', 'beet', 'leaf', 'tomato', 'plum'];
  for (let i = 0; i < 90; i++) { const x = (noise(i) - 0.5) * W * 1.9, z = (noise(i + 500) - 0.5) * W * 1.9, r = 0.4 + noise(i + 900) * 0.8; g.ball(r, i % 2 ? '#53351f' : scraps[(i >> 1) % 8], { x, z, y: FLOOR, sy: 0.45, ry: i }, { seg: 8 }); }
  // grassy apron
  g.lathe([[27, LAWN - 2.6], [25.5, LAWN - 0.9], [22.5, LAWN - 0.2], [0, LAWN]], '#4f8f34', {}, { seg: 40, to: '#6fae3e' });
  for (let i = 0; i < 90; i++) { const a = noise(i + 40) * 6.28, r = 18.5 + noise(i + 80) * 6.5, x = Math.sin(a) * r, z = Math.cos(a) * r; for (let k = 0; k < 4; k++) g.leaf(1.3 + noise(i + k) * 1.5, 0.3, 'moss', { x, y: LAWN - (r > 24 ? 0.7 : 0.2), z, ry: k * 1.57 + i, rx: -1.15 }, { bend: 0.7, tipC: 'sprout', seg: 3 }); }
  for (let i = 0; i < 6; i++) g.cyl(1.8, 1.6, 0.5, '#a89a86', { x: Math.sin(i * 0.9) * 1.6, y: LAWN - 0.2 - i * 0.16, z: 16.5 + i * 3.8, sx: 1.2 }, { to: '#d8cab2', seg: 9 });
  for (let i = 0; i < 22; i++) { const a = i * 2.4, r = 18.5 + noise(i + 7) * 7, x = Math.sin(a) * r, z = Math.cos(a) * r, h = 2.4 + noise(i) * 2.6; g.cyl(0.1, 0.07, h, 'moss', { x, y: LAWN - 0.2, z }, { seg: 5 }); g.ball(0.42, 'mustard', { x, y: LAWN + h - 0.2, z, sy: 0.6 }, { seg: 8 }); for (let k = 0; k < 8; k++) g.leaf(0.9, 0.46, 'white', { x, y: LAWN + h - 0.2, z, ry: k * 0.785, rx: -0.15 }, { bend: 0.2, tipC: 'cream', seg: 2 }); }
  // tomato canes next door
  const canes: Put = { x: 29, z: -8, y: LAWN - 1, ry: Math.PI / 2 }, tall = 1.35;
  g.in(canes, () => {
    for (const k of [-1, 1]) { g.box(18, 3, 0.6, 'bark', { z: k * 4 }, { r: 0.14, to: 'oak' }); g.box(0.6, 3, 8.6, 'bark', { x: k * 9 }, { r: 0.14, to: 'oak' }); } g.box(17.6, 2.6, 7.8, '#4a2b1a', {}, { to: '#6b4128' });
    for (let i = 0; i < 3; i++) g.in({ x: (i - 1) * 5.6, y: 2.5, s: tall }, () => {
      for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.78; g.tube([[Math.sin(a) * 1.9, 0, Math.cos(a) * 1.9], [Math.sin(a) * 0.9, 6, Math.cos(a) * 0.9], [-Math.sin(a) * 0.3, 12.5, -Math.cos(a) * 0.3]], 0.17, 0.12, 'oak', {}, { sides: 6 }); }
      g.ring(0.4, 0.16, 'cream', { y: 11 }, { seg: 10 }); for (let k = 0; k < 13; k++) { const a = k * 2.4 + i, r = 1.9 - k * 0.1; g.leaf(1.9, 1.2, 'pine', { x: Math.sin(a) * r * 0.5, y: 1.4 + k * 0.72, z: Math.cos(a) * r * 0.5, ry: a, rx: -0.3 }, { tipC: 'leaf', seg: 4 }); }
    });
  });
  s.in(canes, () => { for (let i = 0; i < 3; i++) s.in({ x: (i - 1) * 5.6, y: 2.5, s: tall }, () => { for (let k = 1; k < 13; k += 2) { const a = k * 2.4 + i + 0.8, r = 1.9 - k * 0.1; s.ball(0.72, 'gingham', { x: Math.sin(a) * r, y: 1.2 + k * 0.72, z: Math.cos(a) * r, sy: 0.88 }, { to: k % 3 ? 'tomato' : 'carrot', seg: 12 }); } }); });
  // terracotta pots, one stack leaning
  const pot = (x: number, y: number, z: number, k: number, rz = 0) => g.in({ x, y: LAWN - 0.8 + y, z, s: k, rz }, () => { g.cyl(1.5, 2, 3, 'clay', {}, { to: 'terracotta', seg: 20 }); g.cyl(2.2, 2.2, 0.8, 'terracotta', { y: 2.9 }, { seg: 20 }); g.cyl(1.9, 1.9, 0.1, '#3a2415', { y: 3.66 }, { seg: 20 }); });
  pot(15, 0, -24, 1.9); pot(15.2, 5.4, -24, 1.7, 0.08); pot(15.6, 10.2, -24, 1.45, -0.07); pot(22, 0, -25, 2.3); pot(-20, 0, -28, 2.4);
  for (const [x, y, z, n] of [[22, -4.6, -25, 9], [-20, -4.2, -28, 8]] as const) for (let i = 0; i < n; i++) g.leaf(6.5, 1.5, 'pine', { x, y, z, ry: i * 0.75, rx: -1 }, { bend: 1.3, tipC: 'leaf' });
  // seed packets on sticks: what used to live here
  const packet = (x: number, z: number, ry: number, c: string, art: () => void) => g.in({ x, y: LAWN - 1, z, ry }, () => { g.box(0.55, 13.5, 0.35, 'bark', {}, { to: 'oak' }); g.in({ y: 10.6, rz: 0.06, s: 1.15 }, () => { g.box(4.2, 5.4, 0.35, 'cream', {}, { r: 0.12 }); g.box(3.7, 1.1, 0.42, c, { y: 3.95 }, { r: 0.05 }); g.in({ y: 2, z: 0.22 }, art); }); });
  packet(-10, -24.5, 0.2, 'carrot', () => { g.cyl(0.05, 0.75, 2.2, 'carrot', { y: -1.2, sz: 0.25 }, { seg: 12 }); for (const r of [-0.5, 0, 0.5]) g.leaf(1.3, 0.45, 'leaf', { y: 0.9, rx: -1.5, rz: r }, { bend: 0.1 }); });
  packet(4, -26, -0.1, 'beet', () => { g.ball(1, 'beet', { sz: 0.25 }, { to: 'radish' }); for (const r of [-0.5, 0, 0.5]) g.leaf(1.2, 0.5, 'moss', { y: 0.8, rx: -1.5, rz: r }, { bend: 0.1 }); });
  packet(9.5, 25.5, Math.PI + 0.15, 'moss', () => { for (let i = 0; i < 4; i++) g.ball(0.45, 'leaf', { x: (i - 1.5) * 0.72, sz: 0.3 }, { to: 'sprout', seg: 10 }); g.slab([[-1.9, 0], [0, -0.85], [1.9, 0], [0, 0.6]], 0.1, 'moss', { z: -0.05 }); });
  packet(-10.5, 25.5, Math.PI - 0.15, 'plum', () => { g.ball(0.95, 'turnip', { sz: 0.25, y: 0.1 }, { to: 'plum' }); g.cyl(0.03, 0.3, 0.9, 'cream', { y: -1.3, sz: 0.4 }, { seg: 8 }); });
  for (const [batch, m] of [[g, MATTE], [s, GLOSS]] as [Batch, Material][]) { const o = new Mesh(batch.build(), m); o.receiveShadow = true; o.castShadow = m === GLOSS; b.group.add(o); }
}

// ---------------------------------------------------------------- the level
const level: LevelDef = {
  id: 'whack', name: 'Whack Patch', tagline: 'You are the mole now.', hint: 'Get off the dark patches. Plant when something sweeps.',
  kind: 'survival', duration: 90, theme: 'patch',
  build(b) {
    const { slams, sweeps } = choreograph(b.rng, b.def.duration);
    let start = -1, T = -1; // T = seconds since kickoff
    const inst = (g: BufferGeometry, m: Material, n: number, cast = true) => { const i = new InstancedMesh(g, m, n); i.frustumCulled = false; i.castShadow = cast; i.receiveShadow = true; for (let k = 0; k < n; k++) i.setMatrixAt(k, NIL); b.group.add(i); return i; };

    // --- plots
    const KIND = [0, 1, 5, 2, 3, 1, 3, 5, 1, 2, 4, 0, 2, 2, 0, 2, 1, 2, 1, 4, 2, 2, 5, 3, 0, 1, 3, 2, 1, 4, 5, 0, 4, 2, 1, 3];
    const plots = KIND.map((kind, k) => {
      const body = b.body(cx(k), 0, cz(k)), { collider } = body.box(PITCH - 0.02, DEEP, PITCH - 0.02, { y: -DEEP / 2, hidden: true, surface: { grip: 1 }, tag: 'plot' });
      if (kind === 1) body.sphere(2.3, { y: -1.95, hidden: true, tag: 'plot' }).collider!.surface = collider!.surface; // the mound, a 0.35 m bump, floods with its plot
      return { body, kind, base: new Vector3(cx(k), 0, cz(k)), quat: new Quaternion().setFromAxisAngle(Y, kind === 2 ? (Math.floor(k / N) === 2 ? Math.PI / 2 : 0) : (Math.floor(noise(k) * 4) * Math.PI) / 2), surf: collider!.surface, last: null as Slam | null, slot: 0, still: 0 };
    });
    const meshes = [0, 1, 2, 3, 4, 5].map((kind) => { const own = plots.filter((p) => p.kind === kind); own.forEach((p, i) => (p.slot = i)); const m = inst(plotGeometry(kind), MATTE, own.length); for (let i = 0; i < own.length; i++) m.setColorAt(i, _c.set('white')); return m; });
    const solid = (k: number, t = T) => { const s = plots[k].last; return !s || t < s.go + PRY || t >= s.back; };

    // --- who gets hurt, and how
    const strike = (s: Slam) => {
      const x = cx(s.cell), z = cz(s.cell); plots[s.cell].last = s; b.world.emit('slam', null, 1, { x, y: 0, z });
      for (const c of b.world.characters) {
        if (!c.active || c.remote) continue; const dx = c.pos.x - x, dz = c.pos.z - z;
        if (Math.max(Math.abs(dx), Math.abs(dz)) > PITCH / 2 + 0.15 || c.pos.y > 1 || c.pos.y < -0.8) continue;
        const l = Math.hypot(dx, dz) || 1, r = Math.hypot(c.pos.x, c.pos.z), k = Math.min(1, r / 4) / (r || 1); // outward, plus away from the blade
        c.bonk(b.world, c.pos.x * k + (dx / l) * 0.7, c.pos.z * k + (dz / l) * 0.7, lerp(9.5, 14, s.heat), 7.5);
      }
    };
    const armed: Collider[] = [];
    /** Sweeping parts are sensors: a planted rootling lets them pass instead of being shovelled along.
     *  They only become sensors on the first tick: bots list hurtful parts when the round is built and skip sensors. */
    const arm = (body: Body, power: [number, number], up: number, push: (c: Character) => Vector3) => { for (const { c: k } of body.parts) { armed.push(k); k.enabled = false; k.knock = power[1]; k.knockUp = up; k.onTouch = (c, n) => { if (c.invuln > 0 || c.remote || n.y > 0.8) return; const d = push(c); c.bonk(b.world, d.x + n.x * 0.35, d.z + n.z * 0.35, lerp(power[0], power[1], clamp(T / b.def.duration, 0, 1)), up); }; } };
    const live = (body: Body, on: boolean) => { for (const { c } of body.parts) c.enabled = on; };

    /** Moves a tool: waits at its parking spot, then blends from wherever it is into the cue's own motion. */
    const puppet = <C extends Cue>(body: Body, park: Vector3, yaw: number, list: C[], pose: (s: C, p: Vector3, q: Quaternion) => void) => {
      let i = 0, cur: C | null = null; const from = new Vector3(), fromQ = new Quaternion(), p = new Vector3(), q = new Quaternion(), qq = new Quaternion(), pq = new Quaternion().setFromAxisAngle(Y, yaw); body.teleport(park, pq);
      return (t: number, dt: number): C | null => {
        while (i < list.length && T > list[i].end) i++;
        const s = list[i]; if (!s || T < s.warn - 0.3) { p.copy(park); p.y += Math.sin(t * 1.3 + park.x) * 0.35 + 16 * smooth((22 - Math.hypot(body.pos.x, body.pos.z)) / 6); const k = 1 - Math.exp(-2.6 * dt); body.move(p.lerpVectors(body.pos, p, k), qq.slerpQuaternions(body.quat, pq, k), dt); return null; }
        if (cur !== s) { cur = s; from.copy(body.pos); fromQ.copy(body.quat); }
        pose(s, p, q); const u = smooth((T - s.warn + 0.3) / (0.3 + 0.55 * (s.go - s.warn))); const far = Math.hypot(from.x - p.x, from.z - p.z); p.lerpVectors(from, p, u); p.y += Math.sin(u * Math.PI) * Math.min(9, far * 0.32); body.move(p, qq.slerpQuaternions(fromQ, q, u), dt); return s;
      };
    };
    const parkAt = (deg: number, y: number, r = 21) => new Vector3(Math.sin(deg * 0.01745) * r, y, Math.cos(deg * 0.01745) * r);

    // --- spades (no collider: the slam is judged by plot, which is what the shadow promises)
    const spadeBodies: Body[] = [], runSpades = Array.from({ length: SPADES }, (_, i) => {
      const body = b.body(), deg = 20 + i * 60; spadeBodies.push(body);
      return puppet(body, parkAt(deg, -2.5, 25), deg * 0.01745, slams.filter((s) => s.tool === i), (s, p, q) => {
        const w = T - s.go, x = cx(s.cell), z = cz(s.cell), out = Math.atan2(x, z); let y = 6.2 + Math.sin(T * 34) * 0.05, tilt = 0; p.set(x, 0, z);
        if (s.from >= 0 && T < s.swap + 0.35) { // the lie: dives at one plot, stops short, looks around, slides next door
          const f = T - s.swap; p.lerpVectors(plots[s.from].base, plots[s.cell].base, smooth(f / 0.32));
          if (f > -0.42) y = f < -0.28 ? lerp(6.8, 1.3, ((f + 0.42) / 0.14) ** 2) : f < 0 ? 1.3 : lerp(1.3, 6.2, smooth(f / 0.35)); if (f > -0.25 && f < 0) tilt = Math.sin((f + 0.25) * 25) * 0.16;
        } else if (s.knocks && w < -0.5) { const f = (T - s.warn) / (s.go - 0.5 - s.warn), k = f > 0.45 ? Math.abs(Math.sin((f - 0.45) * 11.4)) : 1; y = lerp(1.9, 6.2, k); }
        if (w > -0.36 && w <= 0) y = w < -0.12 ? 6.2 + smooth((w + 0.36) / 0.24) * 1.3 : 7.5 * (1 - ((w + 0.12) / 0.12) ** 2);
        else if (w > 0) { const e = clamp((w - PRY) / 0.9, 0, 1); y = w < PRY ? Math.sin(w * 60) * 0.12 * Math.exp(-w * 12) : e * e * 17; tilt = smooth((w - 0.22) / 0.28) * 0.2 + e * 0.5; p.x += Math.sin(out) * e * e * 7; p.z += Math.cos(out) * e * e * 7; }
        p.y = y; q.setFromAxisAngle(Y, out).multiply(_r.setFromAxisAngle(X, tilt));
      });
    });

    // --- big tools. Local -z is the way they travel.
    const of = (k: Tool) => sweeps.filter((s) => s.kind === k), heading = (s: Sweep, o: Vector3) => o.set(-Math.sin(s.q * Math.PI / 2), 0, -Math.cos(s.q * Math.PI / 2)), dir = new Vector3(), side = new Vector3();
    const along = (s: Sweep, d: number, u: number, o: Vector3) => { heading(s, dir); side.set(-dir.z, 0, dir.x); return o.copy(dir).multiplyScalar(d).addScaledVector(side, u); };
    const wear = (body: Body, parts: [Batch, Material][]) => { for (const [g, m] of parts) { const o = new Mesh(g.build(), m); o.castShadow = o.receiveShadow = true; body.node.add(o); } return body; };

    const TINE = 2.9, TINES = Array.from({ length: 9 }, (_, i) => (i - 4) * TINE);
    const rakeS = (s: Sweep) => { const u = T - s.go; return u < 0 ? -HALF - 1.5 - smooth((u + 0.4) / 0.35) * 0.9 : -HALF - 2.4 + s.v * (u - 0.25 * (1 - Math.exp(-u / 0.25))); };
    const rake = b.body(); { const w = new Batch(), g = new Batch(), lean = Math.atan2(16.2, 11);
      g.box(24.6, 0.42, 0.5, 'clay', { y: 1.5 }, { r: 0.15, to: 'tomato' });
      for (const x of TINES) { g.tube([[x, 1.7, 0], [x, 1.62, -0.5], [x, 1, -0.78], [x, 0.06, -0.6]], 0.2, 0.13, 'steel', {}, { sides: 8 }); g.ball(0.3, 'mustard', { x, y: 1.72, z: 0.02 }, { seg: 8 }); }
      for (const x of [-7, -3.2, 3.2, 7]) g.tube([[x, 1.75, 0], [x * 0.5, 2.6, -1], [0, 3.6, -2.4]], 0.17, 0.2, 'tomato', {}, { sides: 7 });
      g.cyl(0.55, 0.42, 2.2, 'clay', { y: 2.7, z: -1.2, rx: -lean }, { to: 'tomato', seg: 12 }); w.cyl(0.36, 0.32, 17, 'bark', { y: 3.4, z: -2.1, rx: -lean }, { to: 'oak', seg: 12 });
      glove(w, { y: 9, z: -10.4, rx: -lean }, 'leaf'); glove(w, { y: 11.8, z: -14.5, rx: -lean }, 'leaf'); wear(rake, [[w, MATTE], [g, GLOSS]]);
      for (const x of TINES) rake.capsule(0.22, 1.05, { x, y: 0.78, z: -0.6, hidden: true, tag: 'rake' }); rake.capsule(0.18, 24, { y: 1.72, rz: Math.PI / 2, hidden: true, tag: 'rake' }); }
    const runRake = puppet(rake, parkAt(-90, -1.5, 23.5), Math.PI / 2, of('rake'), (s, p, q) => { along(s, rakeS(s), 0, p); const u = T - s.go; p.y = u < 0 ? 5.5 * (1 - smooth((u + 0.62) / 0.16)) : 5 * smooth((T - s.end + 0.35) / 0.5); q.setFromAxisAngle(Y, s.q * Math.PI / 2); });
    arm(rake, [4.5, 12], 5.5, () => heading(rakeNow!, dir)); let rakeNow: Sweep | null = null;

    const REACH = 25, PIVOT = 19.6, hoeAng = (s: Sweep) => { const u = T - s.go, mid = Math.PI / 4 + s.q * Math.PI / 2, A = 1.0, e = clamp(u / (s.end - s.go - 0.2), 0, 1); return mid - s.v * (A + (u < 0 ? smooth((u + 0.45) / 0.4) * 0.1 : 0.1) - (2 * A + 0.2) * (e < 0.12 ? (e * e) / 0.24 : e - 0.06) / 0.94); };
    const hoe = b.body(); { const w = new Batch(), g = new Batch();
      w.tube([[0, 1.5, 3], [0, 1.15, -9], [0, 0.72, -22]], 0.36, 0.27, 'oak', {}, { sides: 10, seg: 8 }); g.tube([[0, 0.72, -21.4], [0, 0.85, -23], [0, 1.6, -24.2], [0, 1.25, -REACH]], 0.36, 0.22, 'slate', {}, { sides: 9 });
      g.slab([[-1.5, 1.35], [1.5, 1.35], [2.4, -0.1], [-2.4, -0.1]], 0.22, 'slate', { z: -REACH, rx: 0.12 }, { bevel: 0.06, to: 'steel' }); g.box(4.6, 0.16, 0.34, 'cream', { y: 0, z: -REACH - 0.05 }, { r: 0.05 }); g.ring(0.42, 0.1, 'mustard', { y: 0.74, z: -21.3, rx: Math.PI / 2 }, { seg: 14 });
      glove(w, { y: 1.45, z: 2.2, rx: Math.PI / 2 }, 'denim'); glove(w, { y: 1.35, z: -0.6, rx: Math.PI / 2 }, 'denim'); wear(hoe, [[w, MATTE], [g, GLOSS]]);
      hoe.capsule(0.27, 21, { y: 1, z: -12.6, rx: Math.PI / 2 - 0.03, hidden: true, tag: 'hoe' }); hoe.box(4.6, 1.25, 0.5, { y: 0.65, z: -REACH, hidden: true, tag: 'hoe' }); }
    const runHoe = puppet(hoe, parkAt(157, 4.5, 30), -2.356, of('hoe'), (s, p, q) => { const a = Math.PI / 4 + s.q * Math.PI / 2, u = T - s.go; p.set(Math.sin(a) * PIVOT, u < 0 ? 4.5 * (1 - smooth((u + 0.7) / 0.2)) : 4 * smooth((T - s.end + 0.2) / 0.4), Math.cos(a) * PIVOT); q.setFromAxisAngle(Y, hoeAng(s)); });
    let hoeNow: Sweep | null = null; arm(hoe, [6.5, 13], 5.5, (c) => dir.set((c.pos.z - hoe.pos.z) * hoeNow!.v, 0, -(c.pos.x - hoe.pos.x) * hoeNow!.v).normalize());

    const RR = 1.7, drum = b.body(), yoke = b.body(), rollS = (s: Sweep) => { const u = T - s.go; return u < 0 ? -HALF - 2.6 + Math.sin(clamp((u + 1) / 1, 0, 1) * Math.PI * 3) * 0.55 : -HALF - 2.6 + s.v * (u - 0.3 * (1 - Math.exp(-u / 0.3))); };
    { const g = new Batch(), w = new Batch(), f = new Batch(), L = PITCH * 2 - 0.4;
      g.cyl(RR, RR, L, '#bfae95', { x: L / 2, rz: Math.PI / 2 }, { to: '#d9ccb4', seg: 28 }); for (const x of [-1, 1]) { g.cyl(RR + 0.07, RR + 0.07, 0.4, 'slate', { x: x * (L / 2 - 0.1) + 0.2, rz: Math.PI / 2 }, { seg: 28 }); g.cyl(0.4, 0.4, 0.3, 'mustard', { x: x * (L / 2 + 0.16) + 0.15, rz: Math.PI / 2 }, { seg: 12 }); }
      for (let i = 0; i < 22; i++) { const a = noise(i + 3) * 6.28; g.ball(0.3 + noise(i) * 0.4, i % 3 ? 'moss' : '#6b4128', { x: (noise(i + 60) - 0.5) * L * 0.86, y: Math.cos(a) * (RR - 0.05), z: Math.sin(a) * (RR - 0.05), rx: a, sy: 0.22 }, { seg: 8 }); }
      wear(drum, [[g, MATTE]]); drum.cyl(RR, L, { rz: Math.PI / 2, hidden: true, tag: 'roller' });
      for (const x of [-1, 1]) f.tube([[x * (L / 2 + 0.35), 0, 0], [x * (L / 2 + 0.35), 0.6, 1.8], [x * 2.6, 2.6, 4], [x * 1.9, 6.4, 7.4]], 0.24, 0.2, 'leaf', {}, { sides: 8 }); f.box(L + 0.5, 0.4, 0.4, 'moss', { y: 0.5, z: 2.0 }, { r: 0.15, to: 'leaf' }); f.cyl(0.24, 0.24, 6.4, 'mustard', { x: 3.2, y: 6.4, z: 7.4, rz: Math.PI / 2 }, { seg: 10 });
      glove(w, { x: 1, y: 6.4, z: 7.4, rz: Math.PI / 2, rx: 0.3 }, 'plum'); glove(w, { x: -1, y: 6.4, z: 7.4, rz: Math.PI / 2, rx: 0.3 }, 'plum'); wear(yoke, [[w, MATTE], [f, GLOSS]]); }
    const runYoke = puppet(yoke, parkAt(62, -6.2, 27), -1, of('roller'), (s, p, q) => { along(s, rollS(s), s.u, p); const u = T - s.go; p.y = RR + (u < 0 ? 6 * (1 - smooth((u + 1.2) / 0.22)) : 5 * smooth((T - s.end + 0.4) / 0.5)); q.setFromAxisAngle(Y, s.q * Math.PI / 2); });
    drum.teleport(yoke.pos, yoke.quat); let rollNow: Sweep | null = null; arm(drum, [9, 14], 5, () => heading(rollNow!, dir));

    const can = b.body(); { const g = new Batch(), w = new Batch();
      g.cyl(2.7, 2.35, 4.6, 'denim', { z: 6.2, y: -1.6 }, { to: '#4d86b8', seg: 26 }); for (const y of [-1.5, 0.6, 2.9]) g.ring(y < 0 ? 2.72 : y < 1 ? 2.56 : 2.38, 0.14, 'cream', { z: 6.2, y }, { seg: 26 }); g.cyl(2.1, 2.1, 0.05, '#58c4cf', { z: 6.2, y: 2.8 }, { seg: 22 });
      g.tube([[0, -0.6, 4], [0, -0.2, 2.6], [0, 0.5, 1.2], [0, 0.35, 0.2]], 0.75, 0.34, '#4d86b8', {}, { sides: 12, seg: 12 }); g.cyl(0.4, 1.05, 0.9, 'mustard', { y: 0.4, z: 0.3, rx: -Math.PI / 2 - 0.25 }, { seg: 18 });
      g.tube([[0, 3, 4.6], [0, 5.2, 5.6], [0, 5.4, 7.6], [0, 3.4, 9.2], [0, 0.4, 8.7]], 0.27, 0.27, 'mustard', {}, { sides: 8, seg: 24 }); g.in({ x: 2.45, y: 0.4, z: 6.2, ry: Math.PI / 2 }, () => { for (let i = 0; i < 6; i++) g.ball(0.42, 'white', { x: Math.sin(i * 1.05) * 0.62, y: Math.cos(i * 1.05) * 0.62, sz: 0.4 }, { seg: 8 }); g.ball(0.4, 'mustard', { z: 0.08, sz: 0.5 }, { seg: 8 }); });
      glove(w, { y: 5.45, z: 6.6, rx: Math.PI / 2 }, 'radish'); wear(can, [[g, GLOSS], [w, MATTE]]); }
    const runCan = puppet(can, parkAt(-128, -4, 25), -2.4, of('can'), (s, p, q) => { along(s, -HALF - 1.2, s.u, p); const pour = smooth((T - s.go + 0.75) / 0.6) * (1 - smooth((T - s.end + 0.6) / 0.5)); p.y = 5.2 + Math.sin(T * 5) * 0.12; q.setFromAxisAngle(Y, s.q * Math.PI / 2).multiply(_r.setFromAxisAngle(X, 0.25 - pour * 0.95)); });
    let canNow: Sweep | null = null; const FRONT = 13, wet = (s: Sweep, d: number) => T > s.go + d / FRONT && T < s.end - 0.55 + d / FRONT * 0.5;

    // --- one tick
    let nextHit = 0; const flow = new Vector3(), announce = new Set<Sweep>(), quat0 = new Quaternion(), backed = new Set<Slam>();
    b.onStep((t, dt) => {
      if (armed.length) { for (const k of armed) k.sensor = true; armed.length = 0; }
      if (start < 0 && b.phase === 'play') start = t; T = start < 0 ? -1 : t - start;
      while (nextHit < slams.length && slams[nextHit].go <= T) strike(slams[nextHit++]);
      for (const k of runSpades) k(t, dt);
      rakeNow = runRake(t, dt); hoeNow = runHoe(t, dt); rollNow = runYoke(t, dt); canNow = runCan(t, dt);
      live(rake, !!rakeNow && T > rakeNow.go - 0.05 && T < rakeNow.end - 0.3); live(hoe, !!hoeNow && T > hoeNow.go && T < hoeNow.end - 0.15);
      const rolling = !!rollNow && T > rollNow.go - 0.05 && T < rollNow.end - 0.3; live(drum, rolling);
      drum.move(yoke.pos, _q.copy(yoke.quat).multiply(_r.setFromAxisAngle(X, rollNow ? -rollS(rollNow) / RR : 0)), dt);
      for (const s of [rakeNow, hoeNow, rollNow, canNow]) if (s && T > s.go && !announce.has(s)) { announce.add(s); along(s, -HALF, s.u, _p); b.world.emit(s.kind === 'can' ? 'splash' : 'fire', null, 1, _p); }
      // plots
      plots.forEach((p, k) => {
        const s = p.last; p.surf.belt = null; p.surf.grip = 1; let y = 0, on = true;
        if (s) {
          const w = T - s.go;
          if (w < PRY) y = -0.16 * Math.exp(-w * 3) * Math.cos(w * 26); else if (T < s.back) { if (on && p.body.enabled) b.world.emit('crumble', null, 1, p.base); on = false; }
          else { const e = clamp((T - s.back) / RISE, 0, 1); y = -5.4 * (1 - e) ** 2 * (1 + e * 0.3); if (!backed.has(s)) { backed.add(s); b.world.emit('pop', null, 0.7, p.base); p.body.teleport(_p.copy(p.base).setY(-5.4), quat0); } if (e >= 1) p.last = null; }
        }
        if (p.body.enabled !== on) p.body.enabled = on; if (!on) return;
        if (y !== 0 || p.still < 2) { p.still = y ? 0 : p.still + 1; p.body.move(_p.copy(p.base).setY(y), quat0, dt); }
      });
      // flood: the plots themselves carry you, so jumping and side-stepping work
      const s = canNow; if (s && T > s.go && T < s.end) {
        flow.copy(heading(s, dir)).multiplyScalar(s.v); const wetPlots = new Set<unknown>();
        for (let l = 0; l < s.w; l++) for (let d = 0; d < N; d++) { along(s, (d - 2.5) * PITCH, s.u + (l - (s.w - 1) / 2) * PITCH, _p); const k = cellAt(_p.x, _p.z); if (k >= 0 && wet(s, d * PITCH)) { plots[k].surf.belt = flow; plots[k].surf.grip = 0.45; wetPlots.add(plots[k].surf); } }
        for (const c of b.world.characters) if (c.active && !c.remote && c.mode === 'plant' && c.ground && wetPlots.has(c.ground.surface)) c.pos.addScaledVector(flow, -dt * 0.92); // planted: let it wash past
      }
    });

    // --- layout for the round
    for (const k of [7, 8, 9, 10, 13, 16, 19, 22, 25, 26, 27, 28]) for (const s of [-1, 1]) { const x = cx(k), z = cz(k), yaw = Math.atan2(x, z); b.spawns.push({ x: x + Math.cos(yaw) * s * 0.95 + Math.sin(yaw) * 0.75, y: 0.15, z: z - Math.sin(yaw) * s * 0.95 + Math.cos(yaw) * 0.75, yaw }); }
    b.killY = -7.5;
    b.flyover = [{ from: [30, 17, 26], look: [0, -2, 0] }, { from: [8, 9, 25], look: [-2, 0, -4] }, { from: [-13, 5, 12], look: [4, 1, -3] }, { from: [0, 9, 19], look: [0, 0, 0] }];

    // --- what bots can know. Each one notices each telegraph a bit late.
    const lag = (c: Character, s: Cue) => s.warn + (0.12 + 0.55 * noise(c.id * 3.7 + s.warn)) * (s.go - s.warn);
    const laneDanger = (s: Sweep, c: Character) => { heading(s, dir); side.set(-dir.z, 0, dir.x); const d = c.pos.x * dir.x + c.pos.z * dir.z; return { x: side.x * s.u + dir.x * d, z: side.z * s.u + dir.z * d, r: (s.w * PITCH) / 2 + 0.3 }; };
    const inLane = (s: Sweep, x: number, z: number) => { heading(s, dir); return Math.abs(x * -dir.z + z * dir.x - s.u) < (s.w * PITCH) / 2; };
    b.arena = {
      center: new Vector3(0, 0, 0), radius: HALF,
      dangers: (c) => {
        const out: { x: number; z: number; r: number }[] = []; if (T < 0) return out;
        for (const s of slams) { if (s.warn > T) continue; if (T > s.go + PRY) continue; if (T < lag(c, s)) continue; const k = s.from >= 0 && T < s.swap ? s.from : s.cell; out.push({ x: cx(k), z: cz(k), r: 2.3 }); }
        const r = rollNow, w = canNow;
        if (r && T > lag(c, r) && T < r.end - 0.4) { heading(r, dir); if (c.pos.x * dir.x + c.pos.z * dir.z > rollS(r) - 1.5) out.push(laneDanger(r, c)); }
        if (w && T > lag(c, w) && T < w.end - 0.5) out.push(laneDanger(w, c));
        for (let k = 0; k < CELLS; k++) if (!solid(k) || !solid(k, T + 0.5)) out.push({ x: cx(k), z: cz(k), r: 1.7 });
        return out;
      },
      goals: (c) => {
        const bad = new Set<number>(); if (T >= 0) for (const s of slams) if (s.warn <= T && T < s.go + PRY && T > lag(c, s)) bad.add(s.from >= 0 && T < s.swap ? s.from : s.cell);
        const fits = (k: number, strict: boolean) => solid(k) && solid(k, T + 0.6) && !bad.has(k) && (!strict || !([rollNow, canNow].some((s) => s && inLane(s, cx(k), cz(k)))));
        const all = plots.map((_, k) => k), a = all.filter((k) => fits(k, true)); return (a.length ? a : all.filter((k) => fits(k, false))).map((k) => plots[k].base);
      },
    };

    // ---------------------------------------------------------- cosmetics
    dress(b);
    const sg = SPADE(), spadeW = inst(sg.wood, MATTE, SPADES), spadeS = inst(sg.steel, GLOSS, SPADES);
    const shade = inst(roundedSquare(PITCH / 2 - 0.12, 0.5), SHADE, 14, false), rim = new Batch(); rim.add(roundedSquare(PITCH / 2 - 0.02, 0.55, 0.13), 'cream').add(roundedSquare(PITCH / 2 - 0.15, 0.46, 0.27), '#ff3a1c'); const frame = inst(rim.build(), RIM, 14, false);
    const arrows = inst(arrowShape(), ARROW, 40, false); for (let i = 0; i < 40; i++) arrows.setColorAt(i, _c.set('white'));
    const clods = inst(new IcosahedronGeometry(0.24, 0), CLOD, 84);
    const water = inst(new RoundedBoxGeometry(PITCH, 0.3, PITCH, 1, 0.08), WATER, 14, false), fo = new Batch(); for (let i = 0; i < 7; i++) fo.ball(0.2 + noise(i + 2) * 0.16, 'white', { x: (i - 3) * 0.55, z: Math.sin(i * 1.3) * 0.28, sy: 0.6 }, { seg: 7 }); const foam = inst(fo.build(), MATTE, 26, false);
    const st = new Batch(); for (let i = 0; i < 7; i++) { const x = (i - 3) / 3; st.tube([[x * 0.7, 0, 0], [x * 1.3, -1.2, -1.3], [x * 1.75, -4.9, -2.2]], 0.13, 0.26, 'white', {}, { sides: 6 }); }
    const stream = inst(st.build(), WATER, 3, false);
    const flies = new Batch(); for (const s of [-1, 1]) { flies.leaf(0.5, 0.42, 'mustard', { ry: s * 1.2, rx: -0.5 }, { tipC: 'butter', bend: 0.1, seg: 3 }); flies.leaf(0.36, 0.34, 'carrot', { ry: s * 2.1, rx: -0.5 }, { tipC: 'honey', bend: 0.1, seg: 3 }); }
    const butter = inst(flies.build(), MATTE, 7, false);

    b.onFrame((t) => {
      // plots: tremble and blush while something is about to land on them; ride away on the spade when dug out
      const alarm = new Map<number, number>(); let n = 0;
      for (const s of slams) {
        if (s.warn > T || T > s.go + 0.08) continue; const lie = s.from >= 0 && T < s.swap, k = lie ? s.from : s.cell, u = lie ? (T - s.warn) / (s.swap - s.warn) : clamp((T - s.swap) / (s.go - s.swap), 0, 1);
        alarm.set(k, u); if (n >= 14) continue; const slide = s.from >= 0 ? smooth((T - s.swap) / 0.25) : 1; _p.copy(plots[k].base); if (!lie && s.from >= 0) _p.lerpVectors(plots[s.from].base, plots[k].base, slide); _p.y = 0.13;
        const e = 0.26 + 0.74 * u; shade.setMatrixAt(n, _m.compose(_p, quat0, _s.set(e, 1, e))); const f = 1 + Math.sin(T * 22) * 0.025 * u; _p.y = 0.15; frame.setMatrixAt(n, _m.compose(_p, quat0, _s.set(f, 1, f))); n++;
      }
      for (const m of [shade, frame]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
      plots.forEach((p, k) => {
        const mesh = meshes[p.kind], s = p.last, a = alarm.get(k) ?? 0, gone = s && !p.body.enabled;
        if (gone) {
          const w = T - s.go - PRY, node = spadeBodies[s.tool].node, e = 1 - smooth((w - 0.45) / 0.4);
          if (w < 0.85) _m.compose(node.position, _q.copy(node.quaternion).multiply(_r.setFromAxisAngle(Y, -Math.atan2(p.base.x, p.base.z))).multiply(p.quat), _s.setScalar(e)); else _m.copy(NIL);
        } else { _p.copy(p.body.node.position); if (a) { _p.y += Math.sin(t * 50 + k) * 0.035 * a; _p.x += Math.sin(t * 43 + k) * 0.03 * a; } const sq = s && T >= s.back ? smooth((T - s.back) / RISE) : 1; _m.compose(_p, p.quat, _s.set(0.8 + sq * 0.2, 1, 0.8 + sq * 0.2)); }
        mesh.setMatrixAt(p.slot, _m); mesh.setColorAt(p.slot, _c.setRGB(1 + a * 0.25, 1 - a * 0.42, 1 - a * 0.45));
      });
      for (const m of meshes) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
      spadeBodies.forEach((s, i) => { _m.compose(s.node.position, s.node.quaternion, ONE); spadeW.setMatrixAt(i, _m); spadeS.setMatrixAt(i, _m); }); spadeW.instanceMatrix.needsUpdate = spadeS.instanceMatrix.needsUpdate = true;
      // dirt
      n = 0; for (const s of slams) { const w = T - s.go; if (w < 0 || w > 1.1) continue; for (let i = 0; i < 14 && n < 84; i++) { const a = i * 0.45 + s.cell, r = 5 + noise(i + s.cell) * 5; _p.set(cx(s.cell) + Math.sin(a) * (0.8 + r * w), 0.2 + (7 + noise(i * 3 + s.cell) * 6) * w - 14 * w * w, cz(s.cell) + Math.cos(a) * (0.8 + r * w)); clods.setMatrixAt(n++, _m.compose(_p, _q.setFromEuler(_e.set(w * 9 + i, i, w * 7)), _s.setScalar((0.6 + noise(i) * 1.1) * (1 - w / 1.3)))); } }
      clods.count = n; clods.instanceMatrix.needsUpdate = true;
      // arrows on the ground
      n = 0; const arrow = (x: number, z: number, yaw: number, c: string, size = 1) => { const k = cellAt(x, z); if (n >= 40 || k < 0 || !solid(k)) return; arrows.setColorAt(n, _c.set(col(c))); arrows.setMatrixAt(n++, _m.compose(_p.set(x, 0.12, z), _q.setFromAxisAngle(Y, yaw), _s.setScalar(size))); };
      if (rakeNow) { const s = rakeNow, d = Math.max(-HALF + 1.2, rakeS(s) + 3.2), k = smooth((T - s.warn) / 0.3); for (let i = 0; i < 8; i++) for (const e of [0, 1.7]) { along(s, d + e, (i - 3.5) * TINE, _p); arrow(_p.x, _p.z, s.q * Math.PI / 2, 'sprout', k * 0.72); } }
      if (rollNow) { const s = rollNow, k = smooth((T - s.warn) / 0.3), lead = T < s.go ? -HALF : rollS(s) + 2; for (let l = 0; l < 2; l++) for (let i = 0; i < 7; i++) { const d = -HALF + ((i * 3.7 + T * 5) % 25.8); if (d < lead) continue; along(s, d, s.u + (l - 0.5) * PITCH, _p); arrow(_p.x, _p.z, s.q * Math.PI / 2, 'mustard', k * 1.15); } }
      if (canNow && T < canNow.go + 0.6) { const s = canNow, k = smooth((T - s.warn) / 0.3); for (let l = 0; l < s.w; l++) for (let i = 0; i < 7; i++) { along(s, -HALF + ((i * 3.7 + T * 4) % 25.8), s.u + (l - (s.w - 1) / 2) * PITCH, _p); arrow(_p.x, _p.z, s.q * Math.PI / 2, 'sky', k * 1.15); } }
      if (hoeNow) { const s = hoeNow, k = smooth((T - s.warn) / 0.3), mid = Math.PI / 4 + s.q * Math.PI / 2, now = hoeAng(s); for (const r of [10, 16.5, 23]) for (let i = 0; i < 9; i++) { const f = ((i / 9 + T * 0.35) % 1) * 2 - 1, a = mid + s.v * f * 0.8; if ((a - now) * s.v < 0.12) continue; arrow(hoe.pos.x - Math.sin(a) * r, hoe.pos.z - Math.cos(a) * r, a + (s.v * Math.PI) / 2, 'tomato', k); } }
      arrows.count = n; arrows.instanceMatrix.needsUpdate = true; if (arrows.instanceColor) arrows.instanceColor.needsUpdate = true;
      // water
      n = 0; let f = 0, falls = 0; const s = canNow;
      if (s && T > s.go - 0.15 && T < s.end + 0.6) {
        const yaw = s.q * Math.PI / 2; _q.setFromAxisAngle(Y, yaw); if (T < s.end - 0.4) { along(s, -HALF - 1.2, s.u, _p); _p.y = 4.9; stream.setMatrixAt(falls++, _m.compose(_p, _q, _s.set(s.w * 1.05, smooth((T - s.go + 0.15) / 0.25), 1))); }
        for (let l = 0; l < s.w; l++) for (let d = 0; d < N; d++) {
          along(s, (d - 2.5) * PITCH, s.u + (l - (s.w - 1) / 2) * PITCH, _p); const k = cellAt(_p.x, _p.z); if (!wet(s, d * PITCH)) continue; if (d === N - 1) { const o = _p.clone(); o.addScaledVector(dir, PITCH / 2 - 0.1); o.y = 0.1; stream.setMatrixAt(falls++, _m.compose(o, _q, _s.set(1.05, 1.9, 1.1))); }
          if (!solid(k)) continue; _p.y = 0.05 + Math.sin(T * 9 + d) * 0.03; water.setMatrixAt(n++, _m.compose(_p, _q, ONE));
          for (const h of [0, 0.5]) { along(s, (d - 3 + ((h + T * (s.v + 3) / PITCH + l * 0.3) % 1)) * PITCH, s.u + (l - (s.w - 1) / 2) * PITCH + Math.sin(d * 2 + h * 9) * 0.35, _p); _p.y = 0.2; foam.setMatrixAt(f++, _m.compose(_p, _q, _s.set(0.9 + noise(d + h) * 0.25, 0.6, 1))); }
        }
      }
      water.count = n; foam.count = f; stream.count = falls; stream.instanceMatrix.needsUpdate = water.instanceMatrix.needsUpdate = foam.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < 7; i++) { const a = t * (0.16 + i * 0.013) + i * 2.1, r = 11 + Math.sin(t * 0.3 + i) * 5; _p.set(Math.sin(a) * r, 2.6 + Math.sin(t * 1.7 + i * 2) * 1.1, Math.cos(a) * r); butter.setMatrixAt(i, _m.compose(_p, _q.setFromEuler(_e.set(0, a + 1.57, 0)), _s.set(Math.abs(Math.sin(t * 9 + i)) * 0.9 + 0.25, 1, 1))); } butter.instanceMatrix.needsUpdate = true;
    });
  },
};
export default level;
