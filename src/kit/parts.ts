/**
 * Obstacle kit. Every part is a pure function of level time (plus who stands on it), so replays and clients agree.
 * All angles are radians, all speeds m/s, all periods seconds, `phase` is 0..1 of a period.
 * Coordinates are world space. y is the walking surface unless noted.
 *
 * Looks: every part takes an optional `skin`. Without one it picks something that suits the level theme and `color`. Red + cream stripes
 * mean "this knocks you". Pass skin: 'plain' if you want to dress the body yourself. Visuals never affect colliders or motion, and
 * identical parts in a level share one draw call.
 */
import { type BufferGeometry, Color, Euler, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { pooled } from '../art/pool';
import { paintMesh, wob } from '../art/shapes';
import * as K from '../art/skins';
import { clamp, makeRng, smooth, type Rng } from '../core/rng';
import { SURFACES } from '../physics/collider';
import type { Character } from '../physics/character';
import type { Body, Level, Prim, PrimOpts } from './level';

const Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
const v = () => new Vector3(), q = () => new Quaternion();
const frac = (x: number) => x - Math.floor(x);
type P3 = [number, number, number];

export type { SpinnerSkin, PendulumSkin, SlabSkin, TurntableSkin, LogSkin, RollerSkin, SlammerSkin, PusherSkin, BouncerSkin, SinkerSkin, CrumblerSkin, GateSkin, BumperSkin } from '../art/skins';

const indoor = (b: Level) => ['kitchen', 'breakfast', 'salad', 'soup'].includes(b.def.theme);
const among = (c: string | undefined, ...names: string[]) => !!c && names.includes(c);
const keyOf = (...a: unknown[]) => a.map((x) => (typeof x === 'number' ? +x.toFixed(3) : x ?? '')).join('|');
/** One sculpted look on a moving body; origin = body origin unless `local` says otherwise. */
const look = (b: Level, body: Body, key: string, geo: () => BufferGeometry, local?: Matrix4, shadow = true) => pooled(b, key, geo, { node: body.node, local }, { shadow });
/** Static scenery that merges into the level's single painted mesh. */
const still = (b: Level, geo: BufferGeometry, x: number, y: number, z: number, ry = 0, shadow = true) => b.decor(paintMesh(geo, shadow), x, y, z, ry);
/** A loose pose for things that move but are not bodies. */
const pose = (x: number, y: number, z: number, ry = 0) => { const n = new Object3D(); n.position.set(x, y, z); n.rotation.y = ry; return n; };
/** Make the collider exactly as asked and draw `geo` (centred on it) in place of the raw primitive. A custom prim.mat keeps the primitive. */
function dress(b: Level, body: Body, make: (o: PrimOpts) => Prim, o: PrimOpts, key: string, geo: () => BufferGeometry): Prim {
  if (o.mat || o.hidden) return make(o);
  const rot = o.q ?? q().setFromEuler(new Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0));
  look(b, body, key, geo, new Matrix4().compose(new Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), rot, new Vector3(1, 1, 1)), o.shadow !== false);
  return make({ ...o, hidden: true });
}

// ------------------------------------------------------------------ online play: see NET.md
/** Random numbers for the nth event of a kind. Unlike b.rng at runtime, they never depend on what else happened, so every machine gets the same ones. */
export function lot(b: Level, kind: number, n: number): Rng {
  let h = Math.imul(b.seed | 0, 0x9e3779b1) ^ Math.imul(kind + 1, 0x85ebca6b) ^ Math.imul(n + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return makeRng(h ^ (h >>> 15));
}
/** Level.heat counted from play time alone; the server may cut a round short, which must not bend anything that adds up over time. */
export function pace(b: Level): () => number { let played = 0; b.onStep((_t, dt) => { if (b.phase === 'play') played += dt; }); return () => Math.min(1, played / b.def.duration); }
/** Two numbers within -max..max in one synced value, 12 bits each. */
export const pack2 = (x: number, y: number, max: number) => { const f = (k: number) => Math.round((clamp(k / max, -1, 1) * 0.5 + 0.5) * 4095); return f(x) * 4096 + f(y); };
export const unpack2 = (p: number, max: number): [number, number] => [((Math.floor(p / 4096) / 4095) * 2 - 1) * max, (((p % 4096) / 4095) * 2 - 1) * max];

/** b.sync() with a clock: set() also learns how many ticks ago the values were true. `client` turns true once a server is telling us. */
export function syncAt(b: Level, get: () => number[], set: (a: number[], ago: number) => void): { client: boolean } {
  const me = { client: false }; let early: number[] | null = null;
  const take = (a: number[]) => { const ago = Math.round((b.t - a[0]) * 60); early = ago < 0 ? a : null; if (!early) set(a.slice(1), ago); };
  b.sync(() => [b.t, ...get()], (a) => { me.client = true; take(a); });
  b.onStep(() => { if (early && b.t > early[0] - 0.008) take(early); }); return me;
}
/**
 * n slow numbers within -max..max that build up from who stands where (sinking, shrinking). A client compares the server's value with
 * its own at that same moment, so lag alone never pulls anything back, and works off the difference without a visible pop.
 * mine(i): is a locally simulated character on it? Right after that changes the server cannot know yet, so its value waits.
 */
export function steady(b: Level, n: number, max: number, get: (i: number) => number, add: (i: number, d: number) => void, mine?: (i: number) => boolean) {
  const H = 90, past = new Float32Array(n * H), owed = new Float32Array(n), wait = new Float32Array(n), was = new Uint8Array(n); let now = 0, first = 0;
  const S = syncAt(b, () => Array.from({ length: Math.ceil(n / 2) }, (_, i) => pack2(get(i * 2), i * 2 + 1 < n ? get(i * 2 + 1) : 0, max)), (a, ago) => {
    const known = now - ago > first && ago < H; if (!first) first = now;
    for (let i = 0; i < n; i++) {
      const d = unpack2(a[i >> 1], max)[i & 1] - (known ? past[((now - ago) % H) * n + i] : get(i) + owed[i]); if (Math.abs(d) < max / 2000 || wait[i] > 0) continue;
      owed[i] += d; for (let k = Math.max(first, now - ago); k <= now; k++) past[(k % H) * n + i] += d;
    }
  });
  b.onStep((_t, dt) => {
    now++; if (!S.client) return; const k = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < n; i++) {
      const pay = owed[i] * k; if (pay) { owed[i] -= pay; add(i, pay); } past[(now % H) * n + i] = get(i) + owed[i];
      if (mine) { const m = mine(i) ? 1 : 0; if (m !== was[i]) { was[i] = m; wait[i] = 0.35; } else wait[i] -= dt; }
    }
  });
  return S;
}
/**
 * Like steady(), for things that crowds change fast: everybody feels a step 0.4 s after it was taken, by which time the server's word on it
 * has reached all machines. next(i, y, dt) moves a value on from who stands there now, show(i, y) receives what is true at this moment.
 */
export function foreseen(b: Level, n: number, max: number, next: (i: number, y: number, dt: number) => number, show: (i: number, y: number) => void) {
  const D = 24, H = 96, line = new Float32Array(n * H), off = new Float32Array(n), at = (k: number, i: number) => (((k % H) + H) % H) * n + i; let now = 0, knot = 0; // line[k] is due at tick k + D
  const S = syncAt(b, () => Array.from({ length: Math.ceil(n / 2) }, (_, i) => pack2(line[at(now, i * 2)], i * 2 + 1 < n ? line[at(now, i * 2 + 1)] : 0, max)), (a, ago) => {
    const k0 = now - ago, from = Math.max(knot, k0 - 30, now - D - 1); if (ago > H - D - 2 || k0 <= knot) return; knot = k0;
    for (let i = 0; i < n; i++) {
      const y = unpack2(a[i >> 1], max)[i & 1], d = Math.abs(y) < max / 4000 ? -line[at(k0, i)] : y - line[at(k0, i)], was = line[at(now - D, i)];
      for (let k = from + 1; k <= now; k++) line[at(k, i)] += d * Math.min(1, (k - from) / Math.max(1, k0 - from)); off[i] += was - line[at(now - D, i)];
    }
  });
  b.onStep((_t, dt) => {
    now++; const e = Math.exp(-10 * dt);
    for (let i = 0; i < n; i++) { line[at(now, i)] = next(i, line[at(now - 1, i)], dt); off[i] *= e; show(i, line[at(now - D, i)] + off[i]); }
  });
  return S;
}
/** Is anybody simulated on this machine standing on it? */
export const localOn = (b: Level, k: unknown) => { for (const c of b.world.characters) if (!c.remote && c.active && c.ground === k) return true; return false; };

/** Sweeping bar(s) around a post. Low bar (y offset ~0.5) is jumped over; high bar (~1.5+) is run under. */
export function spinner(b: Level, o: { at: P3; len: number; arms?: number; speed?: number; height?: number; thick?: number; knock?: number; color?: string; phase?: number; speedAt?: (t: number, heat: number) => number; skin?: K.SpinnerSkin }): Body {
  const body = b.body(...o.at), h = o.height ?? 0.55, r = o.thick ?? 0.28, arms = o.arms ?? 2;
  const skin = o.skin ?? (indoor(b) || among(o.color, 'oak', 'bark', 'honey', 'cream') ? 'pin' : 'hose');
  look(b, body, keyOf('spinner', skin, o.len, arms, h, r, o.color), () => K.spinnerGeo(skin, o.len, arms, h, r, o.color));
  body.cyl(0.5, h + 0.7, { y: (h + 0.7) / 2, hidden: true });
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2;
    body.capsule(r, o.len - r, { x: Math.sin(a) * o.len / 2, y: h, z: Math.cos(a) * o.len / 2, q: q().setFromAxisAngle(Y, a).multiply(q().setFromAxisAngle(X, Math.PI / 2)), hidden: true, knock: o.knock ?? 11, knockUp: 6, tag: 'spinner' });
  }
  let ang = (o.phase ?? 0) * Math.PI * 2; const rot = q(), heat = o.speedAt ? pace(b) : null;
  b.onStep((t, dt) => { ang += (o.speedAt ? o.speedAt(t, heat!()) : o.speed ?? 1.2) * dt; body.move(body.pos, rot.setFromAxisAngle(Y, ang), dt); });
  return body;
}

/** Hammer/weight swinging across the path. `at` is the pivot (up high). axis 'x' = swings left/right, 'z' = along the course. */
export function pendulum(b: Level, o: { at: P3; len: number; r?: number; arc?: number; period?: number; phase?: number; axis?: 'x' | 'z'; knock?: number; color?: string; skin?: K.PendulumSkin }): Body {
  const body = b.body(...o.at), r = o.r ?? 1, axle = o.axis === 'z' ? 'x' : 'z';
  const skin = o.skin ?? (indoor(b) ? 'pot' : among(o.color, 'pond', 'denim', 'steel', 'slate', 'sky') ? 'can' : 'onions');
  look(b, body, keyOf('pendulum', skin, o.len, r, axle, o.color), () => K.pendulumGeo(skin, o.len, r, axle, o.color));
  body.sphere(r, { y: -o.len, hidden: true, knock: o.knock ?? 14, knockUp: 6, tag: 'pendulum' });
  const rot = q(), ax = o.axis === 'z' ? X : Z;
  b.onStep((t, dt) => body.move(body.pos, rot.setFromAxisAngle(ax, Math.sin((t / (o.period ?? 3) + (o.phase ?? 0)) * Math.PI * 2) * (o.arc ?? 1.1)), dt));
  return body;
}

/** Platform (or anything) shuttling between points. Add shapes to the returned body, or pass size for a default slab with top at the path height. */
export function mover(b: Level, o: { path: P3[]; period: number; phase?: number; hold?: number; loop?: boolean; size?: P3; color?: string; prim?: PrimOpts; skin?: K.SlabSkin }): Body {
  const pts = o.path.map((p) => new Vector3(...p)), body = b.body(...o.path[0]);
  if (o.size) {
    const s = o.size, c = o.prim?.color ?? o.color, skin = o.skin ?? (c === 'slate' ? 'slate' : indoor(b) ? 'board' : 'crate'), hot = !!o.prim?.knock, round = o.prim?.round;
    dress(b, body, (p) => body.box(...s, p), { y: -s[1] / 2, color: o.color ?? 'oak', ...o.prim }, keyOf('slab', skin, ...s, c, hot, round), () => K.slabGeo(skin, ...s, c, hot, round));
  }
  const seq = o.loop ? [...pts, pts[0]] : [...pts, ...pts.slice(0, -1).reverse()];
  const segs = seq.length - 1, p = v(), hold = o.hold ?? 0.15;
  b.onStep((t, dt) => {
    const u = frac(t / o.period + (o.phase ?? 0)) * segs, i = Math.min(segs - 1, Math.floor(u));
    p.lerpVectors(seq[i], seq[i + 1], smooth(clamp((u - i - hold / 2) / (1 - hold), 0, 1)));
    body.move(p, body.quat, dt);
  });
  return body;
}

/** Rotating disc you ride. y = top surface. */
export function turntable(b: Level, o: { at: P3; r: number; h?: number; speed?: number; color?: string; speedAt?: (t: number, heat: number) => number; prim?: PrimOpts; skin?: K.TurntableSkin }): Body {
  const h = o.h ?? 0.6, body = b.body(...o.at), c = o.prim?.color ?? o.color, skin = o.skin ?? (among(c, 'cream', 'white', 'sky') ? 'plate' : 'susan');
  dress(b, body, (p) => body.cyl(o.r, h, p), { y: -h / 2, color: o.color ?? 'oak', ...o.prim }, keyOf('turntable', skin, o.r, h, c), () => K.turntableGeo(skin, o.r, h, c));
  let a = 0; const rot = q(), heat = o.speedAt ? pace(b) : null;
  b.onStep((t, dt) => { a += (o.speedAt ? o.speedAt(t, heat!()) : o.speed ?? 0.8) * dt; body.move(body.pos, rot.setFromAxisAngle(Y, a), dt); });
  return body;
}

/** Log lying on its side that spins; run against it to stay on. at = centre. axis 'x' lies across the course, 'z' along it. */
export function log(b: Level, o: { at: P3; r: number; len: number; axis?: 'x' | 'z'; speed?: number; color?: string; prim?: PrimOpts; skin?: K.LogSkin }): Body {
  const body = b.body(...o.at), base = q().setFromAxisAngle(o.axis === 'z' ? X : Z, Math.PI / 2), ax = o.axis === 'z' ? Z : X;
  const c = o.prim?.color ?? o.color, skin = o.skin ?? (among(c, 'oak', 'honey', 'cream', 'butter') ? 'pin' : among(c, 'bark', 'soil', 'moss') ? 'log' : indoor(b) ? 'pin' : 'log');
  dress(b, body, (p) => body.cyl(o.r, o.len, p), { q: base, color: o.color ?? 'bark', ...o.prim }, keyOf('log', skin, o.r, o.len, c), () => K.logGeo(skin, o.r, o.len, c));
  let a = 0; const rot = q();
  b.onStep((_t, dt) => { a += (o.speed ?? 1) * dt; body.move(body.pos, rot.setFromAxisAngle(ax, a), dt); });
  return body;
}

const rollerSkin = (c: string | undefined, r: number): K.RollerSkin => (among(c, 'tomato', 'radish', 'gingham', 'beet', 'jam') ? 'tomato' : among(c, 'butter', 'honey', 'mustard', 'cream') ? 'cheese' : among(c, 'carrot', 'terracotta', 'clay') ? 'pumpkin' : among(c, 'leaf', 'sprout') || (!c && r < 0.6) ? 'pea' : 'melon');
/** Balls that travel along a polyline forever (melons down a hill, peas off a counter). Path is the ball CENTRE. */
export function rollers(b: Level, o: { path: P3[]; r: number; every: number; speed: number; knock?: number; color?: string | string[]; phase?: number; xJitter?: number; dress?: (body: Body, i: number) => void; skin?: K.RollerSkin }): Body[] {
  const pts = o.path.map((p) => new Vector3(...p)), lens: number[] = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); lens.push(l); total += l; }
  const life = total / o.speed, n = Math.ceil(life / o.every) + 1, cols = Array.isArray(o.color) ? o.color : [o.color ?? 'moss'];
  const jit = Array.from({ length: 64 }, () => b.rng.range(-1, 1) * (o.xJitter ?? 0));
  const out: Body[] = [], d0 = v().subVectors(pts[1], pts[0]).normalize(), axle = v().crossVectors(Y, d0); if (axle.lengthSq() < 1e-6) axle.copy(X); axle.normalize();
  const turn = new Matrix4().makeRotationFromQuaternion(q().setFromUnitVectors(Y, axle));
  for (let k = 0; k < n; k++) {
    const body = b.body(...o.path[0]);
    const c = o.color ? cols[k % cols.length] : undefined, skin = o.skin ?? (o.dress ? 'plain' : rollerSkin(c, o.r));
    look(b, body, keyOf('roller', skin, o.r, c), () => K.rollerGeo(skin, o.r, c), turn);
    body.sphere(o.r, { hidden: true, knock: o.knock ?? 12, knockUp: 5, tag: 'roller' }); o.dress?.(body, k);
    let last = -1; const p = v(), d = v(), ax = v(), rot = q();
    b.onStep((t, dt) => {
      const s = (t + (o.phase ?? 0) * o.every) / o.every - k, cyc = Math.floor(s / n), age = (s - cyc * n) * o.every, idx = cyc * n + k;
      if (age > life || idx < 0) { if (body.enabled) body.enabled = false; last = -1; return; }
      let dist = age * o.speed, i = 0; while (i < lens.length - 1 && dist > lens[i]) dist -= lens[i++];
      d.copy(pts[i + 1]).sub(pts[i]).normalize(); p.copy(pts[i]).addScaledVector(d, dist); p.x += jit[idx % 64];
      ax.crossVectors(Y, d).normalize(); rot.setFromAxisAngle(ax, (age * o.speed) / o.r);
      if (last !== idx) { body.enabled = true; body.teleport(p, rot); last = idx; b.world.emit('fire', null, 1, p); } else body.move(p, rot, dt);
    });
    out.push(body);
  }
  return out;
}

/** Slams down on a cycle: waits up, shakes as a warning, slams, rests, rises. y = floor height under it. Shapes: size or build your own on the body (origin = bottom face). */
export function slammer(b: Level, o: { at: P3; size?: P3; lift?: number; period?: number; phase?: number; color?: string; knock?: number; skin?: K.SlammerSkin; /** ground warning, default on; [w, d] sets its size when you build your own head */ warn?: boolean | [number, number] }): Body & { down(t: number): boolean } {
  const lift = o.lift ?? 4, per = o.period ?? 3, body = b.body(o.at[0], o.at[1] + lift, o.at[2]) as Body & { down(t: number): boolean };
  const s = o.size, skin = o.skin ?? (s && Math.max(s[0], s[2]) > Math.min(s[0], s[2]) * 1.6 && !indoor(b) ? 'spade' : 'mallet');
  if (s) look(b, body, keyOf('slammer', skin, ...s, o.color), () => K.slammerGeo(skin, ...s, o.color));
  if (s) body.box(...s, { y: s[1] / 2, hidden: true, knock: o.knock ?? 9, knockUp: 4, tag: 'slammer' });
  const u = (t: number) => frac(t / per + (o.phase ?? 0)), p = v(); let hit = false;
  const mark = Array.isArray(o.warn) ? o.warn : s && o.warn !== false ? [s[0], s[2]] : null;
  if (mark) {
    const [w, d] = mark; still(b, K.markGeo(w, d), o.at[0], o.at[1], o.at[2], 0, false);
    pooled(b, keyOf('warn', w, d), () => K.warnGeo(w, d), { node: pose(o.at[0], o.at[1] + 0.045, o.at[2]), pre: (t, _dt, me) => {
      const f = u(t), k = clamp((f - 0.22) / 0.38, 0, 1); me.visible = f > 0.22 && f < 0.8; me.node.scale.set(0.2 + 0.8 * k, 1, 0.2 + 0.8 * k);
    } }, { shadow: false, material: K.WARN, order: 1 });
  }
  // 0-.45 up, .45-.6 shake, .6-.66 slam, .66-.8 rest, .8-1 rise
  body.down = (t) => { const f = u(t); return f > 0.42 && f < 0.86; };
  b.onStep((t, dt) => {
    const f = u(t); let h = lift, sx = 0;
    if (f > 0.45 && f <= 0.6) { sx = Math.sin(t * 70) * 0.06; h = lift + smooth((f - 0.45) / 0.15) * 0.4; }
    else if (f > 0.6 && f <= 0.66) h = (lift + 0.4) * (1 - ((f - 0.6) / 0.06) ** 2);
    else if (f > 0.66 && f <= 0.8) h = 0; else if (f > 0.8) h = lift * smooth((f - 0.8) / 0.2);
    if (f > 0.66 && f < 0.8 && !hit) { hit = true; b.world.emit('slam', null, 1, { x: o.at[0], y: o.at[1], z: o.at[2] }); } if (f < 0.5) hit = false;
    body.move(p.set(o.at[0] + sx, o.at[1] + h, o.at[2]), body.quat, dt);
  });
  return body;
}

/** Piston that punches along dir on a cycle. at = resting centre. */
export function pusher(b: Level, o: { at: P3; dir: P3; reach: number; size: P3; period?: number; phase?: number; knock?: number; color?: string; skin?: K.PusherSkin }): Body {
  const body = b.body(...o.at), d = new Vector3(...o.dir).normalize(), base = new Vector3(...o.at), p = v();
  const ax = Math.abs(d.x) > 0.98, az = Math.abs(d.z) > 0.98, skin = o.skin ?? (indoor(b) ? 'drawer' : 'bellows'), [sx, sy, sz] = o.size;
  if (!ax && !az) look(b, body, keyOf('slab', 'plain', ...o.size, o.color ?? 'mustard', true), () => K.slabGeo('plain', ...o.size, o.color ?? 'mustard', true));
  else {
    const W = ax ? sz : sx, D = ax ? sx : sz, ry = Math.atan2(d.x, d.z), tail = skin === 'drawer' ? o.reach + 0.3 : 0;
    look(b, body, keyOf('pusher', skin, W, sy, D, tail, o.color), () => K.pusherGeo(skin, W, sy, D, tail, o.color), new Matrix4().makeRotationY(ry));
    if (skin === 'bellows') pooled(b, keyOf('bellows', W, sy), () => K.bellowsGeo(W, sy), { node: pose(o.at[0], o.at[1], o.at[2], ry), pre: (_t, _dt, me) => {
      me.node.visible = body.node.visible; me.node.scale.z = 0.8 + p.subVectors(body.node.position, base).dot(d); me.node.position.copy(body.node.position).addScaledVector(d, 0.05 - D / 2);
    } });
  }
  body.box(...o.size, { hidden: true, knock: o.knock ?? 13, knockUp: 4, tag: 'pusher' });
  b.onStep((t, dt) => {
    const f = frac(t / (o.period ?? 2.6) + (o.phase ?? 0));
    const e = f < 0.5 ? 0 : f < 0.58 ? smooth((f - 0.5) / 0.08) : f < 0.7 ? 1 : 1 - smooth((f - 0.7) / 0.3);
    body.move(p.copy(base).addScaledVector(d, e * o.reach), body.quat, dt);
  });
  return body;
}

/** Bouncy pad (mushroom cap, pancake, jelly). y = top. power is launch speed: 14 = ~3.3 m high, 18 = ~5.4 m, 22 = ~8 m. */
export function bouncer(b: Level, o: { at: P3; r: number; power?: number; color?: string; h?: number; skin?: K.BouncerSkin; /** how far the mushroom stalk hangs below the cap */ stem?: number }): Body {
  const h = o.h ?? 0.7, body = b.body(o.at[0], o.at[1], o.at[2]); let sq = 0;
  const skin = o.skin ?? (b.def.theme === 'breakfast' && (!o.color || among(o.color, 'honey', 'butter', 'mustard', 'oak')) ? 'pancake' : indoor(b) ? 'jelly' : 'mushroom');
  look(b, body, keyOf('bouncer', skin, o.r, h, o.color, o.stem), () => K.bouncerGeo(skin, o.r, h, o.color, o.stem));
  const { collider } = body.cyl(o.r, h, { y: -h / 2, hidden: true, surface: { bounce: o.power ?? 16 }, tag: 'bouncer' });
  collider!.onTouch = (_c, n) => { if (n.y > 0.5) sq = 1; };
  b.onFrame((t, dt) => { sq = Math.max(0, sq - dt * 3); const k = 1 - Math.sin(sq * 12) * sq * 0.35; body.node.scale.set(1 + (1 - k) * 0.5, k, 1 + (1 - k) * 0.5); });
  return body;
}

/** Toaster/spring plate: flings everyone standing on it every `period`. dir is the launch velocity. */
export function launcher(b: Level, o: { at: P3; size: P3; velocity: P3; period?: number; phase?: number; color?: string; skin?: 'toaster' | 'plain'; /** enamel colour of the toaster under the plate */ shell?: string }): Body & { charge(t: number): number } {
  const body = b.body(...o.at) as Body & { charge(t: number): number }, per = o.period ?? 3, p = v(), base = new Vector3(...o.at);
  const [w, h, d] = o.size, aim: [number, number] = Math.hypot(o.velocity[0], o.velocity[2]) > 1 ? [Math.sign(Math.round(o.velocity[0])), Math.sign(Math.round(o.velocity[2]))] : [0, 0];
  const { collider } = body.box(...o.size, { y: -h / 2, color: o.color ?? 'butter', tag: 'launcher', hidden: o.skin !== 'plain' });
  body.charge = (t) => frac(t / per + (o.phase ?? 0)); let prev = 0;
  if (o.skin !== 'plain') {
    look(b, body, keyOf('launcher', w, h, d, ...aim, o.color), () => K.launcherGeo(w, h, d, aim, o.color)); still(b, K.toasterGeo(w, h, d, o.shell), ...o.at);
    pooled(b, keyOf('element', w, d), () => K.elementGeo(w, d), { node: body.node, tint: new Color(), pre: (t, _dt, me) => {
      const f = body.charge(t), k = f < 0.12 ? 1 - f / 0.12 : clamp((f - 0.15) / 0.8, 0, 1) ** 1.6; me.tint!.setRGB(0.012 + 0.3 * k, 0.009 + 0.05 * k * k, 0.009); // dull iron to orange
    } }, { shadow: false });
  }
  b.onStep((t, dt) => {
    const f = body.charge(t);
    if (f < prev) { b.world.emit('pop', null, 1, base); for (const c of b.world.characters) if (c.active && !c.remote && c.ground === collider) c.launch(b.world, o.velocity[1], o.velocity[0], o.velocity[2], 'launch'); }
    prev = f;
    const e = f < 0.12 ? 0.35 * (1 - f / 0.12) : f > 0.7 ? -0.3 * smooth((f - 0.7) / 0.3) : 0;
    body.move(p.copy(base).setY(base.y + e), body.quat, dt);
  });
  return body;
}

/** Sinks while anyone stands on it, floats back when free. */
export function sinker(b: Level, o: { at: P3; r: number; h?: number; sink?: number; rise?: number; depth?: number; color?: string; prim?: PrimOpts; skin?: K.SinkerSkin }): Body {
  const c = o.prim?.color ?? o.color, skin = o.skin ?? (c ? (among(c, 'leaf', 'moss', 'sprout', 'pine', 'pond') ? 'lily' : 'cracker') : indoor(b) ? 'cracker' : 'lily');
  const h = o.h ?? 0.4, body = b.body(...o.at), { collider } = dress(b, body, (p) => body.cyl(o.r, h, p), { y: -h / 2, color: o.color ?? 'leaf', ...o.prim }, keyOf('sinker', skin, o.r, h, c), () => K.sinkerGeo(skin, o.r, h, c)), p = v(), rot = q(); let y = 0;
  b.onStep((t, dt) => {
    let n = 0; for (const c of b.world.characters) if (c.active && c.ground === collider) n++;
    y = n ? Math.max(-(o.depth ?? 4), y - (o.sink ?? 1) * (1 + (n - 1) * 0.35) * dt) : Math.min(0, y + (o.rise ?? 1.4) * dt);
    body.move(p.set(o.at[0], o.at[1] + y + Math.sin(t * 1.4 + o.at[0]) * 0.05, o.at[2]), rot.setFromAxisAngle(Z, Math.sin(t + o.at[2]) * 0.03), dt);
  });
  steady(b, 1, o.depth ?? 4, () => y, (_i, d) => { y += d; }, () => localOn(b, collider));
  return body;
}

/** Breaks `delay` seconds after the first touch. respawn 0 = gone for good. */
export function crumbler(b: Level, o: { at: P3; size: P3; delay?: number; respawn?: number; color?: string; prim?: PrimOpts; skin?: K.CrumblerSkin }): Body & { broken: boolean; touched: number } {
  const body = b.body(...o.at) as Body & { broken: boolean; touched: number }; body.broken = false; body.touched = 0;
  const c = o.prim?.color ?? o.color, [w, , d] = o.size, skin = o.skin ?? (among(c, 'bark', 'soil') ? 'biscuit' : !c || among(c, 'honey', 'butter', 'mustard', 'oak', 'cream', 'terracotta', 'carrot') ? 'cracker' : 'plain');
  const crack = new Matrix4(); pooled(b, keyOf('cracks', w, d), () => K.cracksGeo(w, d), { node: body.node, local: crack, visible: false, pre: (_t, _dt, me) => {
    me.visible = body.touched > 0 && !body.broken; const k = 0.4 + 0.6 * clamp(body.touched / (o.delay ?? 0.8), 0, 1); crack.makeScale(k, 1, k).setPosition(0, 0.035, 0);
  } }, { shadow: false });
  const { collider } = dress(b, body, (p) => body.box(...o.size, p), { y: -o.size[1] / 2, color: o.color ?? 'honey', ...o.prim }, keyOf('crumbler', skin, ...o.size, c), () => K.crumblerGeo(skin, ...o.size, c)), p = v(), base = new Vector3(...o.at); let since = 0;
  b.onStep((t, dt) => {
    if (!body.broken) {
      if (!body.touched && b.phase === 'play') for (const c of b.world.characters) if (c.active && c.ground === collider) { body.touched = 1e-6; b.world.emit('crumble', null, 0.5, base); break; }
      if (body.touched) { body.touched += dt; if (body.touched > (o.delay ?? 0.8)) { body.broken = true; since = 0; body.enabled = false; b.world.emit('crumble', null, 1, base); return; } }
      const k = body.touched ? Math.sin(t * 60) * 0.05 : 0; body.move(p.set(base.x + k, base.y - (body.touched ? 0.08 : 0), base.z), body.quat, dt);
    } else if (o.respawn) { since += dt; if (since > o.respawn) { body.broken = false; body.touched = 0; body.enabled = true; body.teleport(base); } }
  });
  syncAt(b, () => [body.broken ? 1 : 0, body.touched, since], ([gone, touched, s], ago) => {
    const late = ago / 60, sure = late + 0.4; // younger differences may be news the server has not heard yet
    if (gone && !body.broken) { if (o.respawn && s + late > o.respawn) return; body.broken = true; body.enabled = false; body.touched = touched; since = s + late; b.world.emit('crumble', null, 1, base); }
    else if (gone) since = s + late;
    else if (body.broken) { if (since > sure) { body.broken = false; body.touched = touched; body.enabled = true; body.teleport(base); } }
    else if (touched && touched + late > body.touched) body.touched = touched + late; else if (!touched && body.touched > sure) body.touched = 0;
  });
  return body;
}

/** Conveyor belt slab. y = top. velocity in world space. */
export function belt(b: Level, o: { at: P3; size: P3; velocity: P3; color?: string }) {
  const p = b.box(...o.size, { x: o.at[0], y: o.at[1] - o.size[1] / 2, z: o.at[2], color: o.color ?? 'slate', surface: { belt: new Vector3(...o.velocity) }, tag: 'belt' });
  const speed = Math.hypot(...o.velocity), alongX = Math.abs(o.velocity[0]) > Math.abs(o.velocity[2]), L = alongX ? o.size[0] : o.size[2], n = Math.max(3, Math.round(L / 1.6)), dir = Math.sign(alongX ? o.velocity[0] : o.velocity[2]);
  const wide = alongX ? o.size[2] : o.size[0], cw = Math.min(wide * 0.8, 5), ry = alongX ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI;
  still(b, K.beltTrimGeo(wide, o.size[1], L), ...o.at, alongX ? Math.PI / 2 : 0);
  for (let i = 0; i < n; i++) pooled(b, keyOf('chevron', cw), () => K.chevronGeo(cw, 'butter'), { node: pose(o.at[0], o.at[1] + 0.03, o.at[2], ry), pre: (t, _dt, me) => {
    const u = (frac((i + (t * speed * n) / L) / n) - 0.5) * L * dir, k = clamp((L / 2 - Math.abs(u) - 0.25) / 0.7, 0.001, 1); // shrinks away at the rollers
    me.node.position.set(o.at[0] + (alongX ? u : 0), o.at[1] + 0.03, o.at[2] + (alongX ? 0 : u)); me.node.scale.set(k, 1, k);
  } }, { shadow: false });
  return p;
}

/** Push volume: sprinkler, bellows, geyser. force is acceleration (gravity is 30 down). on(t) gates it. */
export function jet(b: Level, o: { at: P3; size: P3; force: P3; on?: (t: number) => boolean }) {
  return b.zone(...o.size, ...o.at, (c: Character) => { if (!o.on || o.on(b.t)) { c.push(...o.force, 1 / 60); if (o.force[1] > 20 && c.grounded) c.launch(b.world, 4, undefined, undefined, 'launch'); } });
}

/** See-saw / plank that tips toward whoever stands on it. axis 'x' = tips left/right, 'z' = tips front/back. */
export function tilter(b: Level, o: { at: P3; size: P3; axis?: 'x' | 'z'; max?: number; stiff?: number; color?: string; skin?: 'plank' | 'plain'; /** flowerpot underneath, default on */ pivot?: boolean }): Body {
  if (o.skin !== 'plain') { const pr = clamp(Math.min(o.size[0], o.size[2]) * 0.28, 0.5, 1.6); if (o.pivot !== false) still(b, K.pivotGeo(pr, 1.8), o.at[0], o.at[1] - o.size[1], o.at[2]); }
  const body = b.body(...o.at), { collider } = body.box(...o.size, { y: -o.size[1] / 2, color: o.color ?? 'oak', hidden: o.skin !== 'plain' }), rot = q(), ax = o.axis === 'z' ? X : Z; let a = 0, w = 0;
  if (o.skin !== 'plain') look(b, body, keyOf('tilter', ...o.size, o.axis, o.color), () => K.tilterGeo(...o.size, o.axis ?? 'x', o.color));
  b.onStep((_t, dt) => {
    let m = 0; for (const c of b.world.characters) if (c.active && c.ground === collider) m += o.axis === 'z' ? c.pos.z - o.at[2] : -(c.pos.x - o.at[0]);
    w += (clamp(m, -14, 14) * 0.22 - a * (o.stiff ?? 1.6) - w * 1.8) * dt; a = clamp(a + w * dt, -(o.max ?? 0.42), o.max ?? 0.42); if (Math.abs(a) >= (o.max ?? 0.42)) w = 0;
    body.move(body.pos, rot.setFromAxisAngle(ax, a), dt);
  });
  steady(b, 1, o.max ?? 0.42, () => a, (_i, d) => { a += d; }, () => localOn(b, collider));
  return body;
}

/** Wall that slides up and down through the floor. open(t) says when bots may go. y = floor. */
export function gate(b: Level, o: { at: P3; size: P3; period?: number; phase?: number; duty?: number; color?: string; skin?: K.GateSkin; /** side posts and floor slot, default on */ frame?: boolean }): Body & { open(t: number): boolean } {
  const body = b.body(...o.at) as Body & { open(t: number): boolean }, per = o.period ?? 3, duty = o.duty ?? 0.5, p = v();
  const [sx, sy, sz] = o.size, side = sz > sx, w = side ? sz : sx, d = side ? sx : sz, ry = side ? Math.PI / 2 : 0, skin = o.skin ?? (indoor(b) ? 'cutlery' : 'picket');
  look(b, body, keyOf('gate', skin, w, sy, d, o.color, side), () => K.gateGeo(skin, w, sy, d, o.color), new Matrix4().makeRotationY(ry)); if (o.frame !== false && skin !== 'plain') still(b, K.gateFrameGeo(w, sy, d), ...o.at, ry);
  body.box(...o.size, { y: o.size[1] / 2, hidden: true, tag: 'gate' });
  const f = (t: number) => frac(t / per + (o.phase ?? 0)); body.open = (t) => { const x = f(t); return x > 0.06 && x < duty - 0.1; };
  b.onStep((t, dt) => { const x = f(t), k = x < duty ? smooth(x / 0.08) : 1 - smooth((x - duty) / 0.08); body.move(p.set(o.at[0], o.at[1] - k * (o.size[1] + 0.1), o.at[2]), body.quat, dt); });
  return body;
}
/** Fixed round bumper that kicks you away on contact. */
export function bumper(b: Level, o: { at: P3; r: number; h?: number; knock?: number; color?: string; skin?: K.BumperSkin }) {
  const h = o.h ?? 1.4, skin = o.skin ?? (!o.color || among(o.color, 'radish', 'beet', 'turnip', 'plum') ? 'radish' : 'plain'), mesh = still(b, K.bumperGeo(skin, o.r, h, o.color), ...o.at);
  const p = b.cyl(o.r, h, { x: o.at[0], y: o.at[1] + h / 2, z: o.at[2], hidden: true, knock: o.knock ?? 9, knockUp: 4, knockAlways: true, tag: 'bumper' });
  p.mesh = mesh; return p;
}
/** Flat puddle on top of a floor: 'jam' slows, 'butter' slides. y = floor height. */
export function puddle(b: Level, kind: 'jam' | 'butter', x: number, y: number, z: number, r: number) {
  const mesh = still(b, K.puddleGeo(kind, r, 1 + Math.floor(wob(x * 3.1 + z) * 40)), x, y, z, 0, false), p = b.cyl(r, 0.12, { x, y: y + 0.0, z, hidden: true, surface: SURFACES[kind], tag: kind });
  p.mesh = mesh; return p;
}

/** Finish gateway: potted posts, FINISH banner, checked line. Visual only; pair it with b.finishLine(x, y, z, w). w = clear width. */
export function finishArch(b: Level, x: number, y: number, z: number, w: number, o: { yaw?: number } = {}) { return still(b, K.finishGeo(w), x, y, z, o.yaw ?? 0); }
/** Cane poles with swaying pennants and a painted line. Visual only; pair it with b.checkpoint(x, y, z, w). */
export function checkpointFlag(b: Level, x: number, y: number, z: number, w: number, o: { yaw?: number } = {}) {
  const yaw = o.yaw ?? 0, dx = Math.cos(yaw) * (w / 2 + 0.3), dz = -Math.sin(yaw) * (w / 2 + 0.3);
  for (const s of [-1, 1]) pooled(b, 'pennant', K.pennantGeo, { node: pose(x + s * dx, y + 3.75, z + s * dz), pre: (t, _dt, me) => { me.node.rotation.set(0, yaw + (s < 0 ? Math.PI : 0) + Math.sin(t * 2.1 + x + s) * 0.28, Math.sin(t * 3.3 + z + s) * 0.07); } });
  return still(b, K.checkpointGeo(w), x, y, z, yaw);
}
