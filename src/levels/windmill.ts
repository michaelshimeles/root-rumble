/**
 * WINDMILL HEIGHTS. A square spiral, two laps and a bit up the outside of a giant mill, then across a last belt to the bell.
 * South = the side the start field looks at. Laps run south, east, north, west.
 *   lap 1: grain belts, gears, millstone stair, sandbag gallery
 *   lap 2: the sails, flour shafts, belt + cogs, flour sack bounce, then the rolling mill shafts and the bell bridge
 * Every hard stretch has a slower "low road" under it (straw belt running against you, then a lift back up), so a fall costs seconds.
 */
import { CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { mat } from '../art/palette';
import { PAINT, Sculpt, tone, wob, type P3 } from '../art/shapes';
import { smooth } from '../core/rng';
import { log, pusher, spinner, turntable, type Body, type Level, type NavNode, type PrimOpts } from '../kit';
import { TUNE } from '../physics/character';
import type { Collider } from '../physics/collider';
import type { LevelDef } from './types';

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), TAU = Math.PI * 2;
const V = (p: P3) => new Vector3(...p), frac = (x: number) => x - Math.floor(x), arr = (v: Vector3): P3 => [v.x, v.y, v.z];
const turn = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a);

// heights of the walking surfaces, bottom to top
const H = { S1: 5, E1: 5, E1b: 6.5, NE1: 8, NW1: 14.4, SW1: 19.6, SE2: 26.4, T1: 30.4, NE2: 34.4, COG: 36.8, NW2: 38.2, T2: 41.8, SW2: 45.2, ISLE: 46.2, TOP: 47.4 };
const LOW = { E: -1, N: 3.5, W: 9.5, S: 11, E2: 21.5, N2: 29.8, W2: 33.4, S3: 38.4 };
const WOOD = ['#c98d53', '#d59c62', '#bd8147', '#cf9559'];
/** mill wall radius at height y */
const wall = (y: number) => 11 - (3.8 * (y + 6)) / 49.5;

interface Slope { at(s: number, side?: number, up?: number): Vector3; q: Quaternion; len: number; w: number }
interface Strip { at: Vector3; q: Quaternion; len: number; w: number; speed: number; color: 0 | 1 }
interface Shaft { x: number; z: number; w: number; d: number; y0: number; y1: number; on: (t: number) => boolean }

const level: LevelDef = {
  id: 'windmill', name: 'Windmill Heights', tagline: 'Up is the only way out.', hint: 'Climb to the bell at the top!',
  kind: 'race', duration: 150, theme: 'windmill',
  build(b) {
    b.killY = -9;
    const S = new Sculpt(), E = new Sculpt(), N = new Sculpt(), W = new Sculpt(), M = new Sculpt(); // art per side so it culls
    const strips: Strip[] = [], shafts: Shaft[] = [];
    const nodes: NavNode[] = [], names = new Map<string, number>(), links: [NavNode, string[]][] = [];
    const nav = (name: string, x: number, y: number, z: number, o: Partial<NavNode> = {}, next?: string[]) => {
      const n: NavNode = { x, y, z, ...o }; names.set(name, nodes.length); nodes.push(n); if (next) links.push([n, next]); return n;
    };

    // ---------------------------------------------------------------- building blocks
    const beam = (P: Sculpt, a: P3, c: P3, t: number, color = 'bark') => {
      const A = V(a), d = V(c).sub(A), len = d.length(), m = A.clone().addScaledVector(d, 0.5);
      P.box(t, len, t, color, { x: m.x, y: m.y, z: m.z, q: new Quaternion().setFromUnitVectors(Y, d.normalize()), round: 0.06, grain: 'y' });
    };
    /** planked floor; `run` = the way the planks lie */
    const deck = (P: Sculpt, x0: number, x1: number, z0: number, z1: number, top: number, o: { run?: 'x' | 'z'; h?: number; edge?: string } = {}) => {
      const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, h = o.h ?? 0.9, run = o.run ?? 'x', across = run === 'x' ? d : w, n = Math.max(2, Math.round(across / 1.15)), pw = across / n;
      b.box(w, h, d, { hidden: true, x: cx, y: top - h / 2, z: cz });
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) * pw - across / 2, c = WOOD[Math.floor(wob(cx * 3 + cz + top + i) * 4)];
        P.box(run === 'x' ? w : pw - 0.04, 0.34, run === 'x' ? pw - 0.04 : d, c, { x: run === 'x' ? cx : cx + u, y: top - 0.17, z: run === 'x' ? cz + u : cz, round: 0.06, grain: run });
      }
      P.box(w - 0.2, 0.3, d - 0.2, '#7d5433', { x: cx, y: top - 0.46, z: cz }); // so no daylight shows between the planks
      const e = o.edge ?? 'bark'; for (const s of [-1, 1]) { P.box(w + 0.3, h - 0.3, 0.42, e, { x: cx, y: top - 0.3 - (h - 0.3) / 2, z: cz + s * (d / 2 - 0.1), round: 0.08, grain: 'x' }); P.box(0.42, h - 0.3, d, e, { x: cx + s * (w / 2 - 0.1), y: top - 0.3 - (h - 0.3) / 2, z: cz, round: 0.08, grain: 'z' }); }
    };
    /** braces from the outer edge of a deck back to the mill wall */
    const brace = (P: Sculpt, x: number, z: number, top: number, drop = 6.5) => { const y = top - drop, l = Math.hypot(x, z), r = wall(y) - 0.3; beam(P, [x, top - 0.8, z], [(x / l) * r, y, (z / l) * r], 0.55); };
    /** knee-high log rail between two points at the same height */
    const rail = (P: Sculpt, x0: number, z0: number, x1: number, z1: number, y: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 3));
      b.box(0.36, 0.7, len, { hidden: true, x: (x0 + x1) / 2, y: y + 0.35, z: (z0 + z1) / 2, ry: a });
      P.cyl(0.17, 0.17, len + 0.3, 'honey', { x: (x0 + x1) / 2, y: y + 0.58, z: (z0 + z1) / 2, q: turn(Y, a).multiply(turn(X, Math.PI / 2)), seg: 7, grain: 'y' });
      for (let i = 0; i <= n; i++) P.box(0.34, 0.95, 0.34, 'bark', { x: x0 + ((x1 - x0) * i) / n, y: y + 0.34, z: z0 + ((z1 - z0) * i) / n, ry: a, round: 0.07, grain: 'y' });
    };
    /** sloped slab; at(s, side, up) maps distance along it to the world */
    const slope = (P: Sculpt, a: P3, c: P3, w: number, o: PrimOpts & { h?: number; look?: 'steps' | 'planks' | 'plain'; paint?: string } = {}): Slope => {
      const A = V(a), d = V(c).sub(A), len = d.length(); d.normalize(); const q = turn(Y, Math.atan2(-d.x, -d.z)).multiply(turn(X, Math.asin(d.y)));
      const r = X.clone().applyQuaternion(q), up = Y.clone().applyQuaternion(q), h = o.h ?? 0.8, at = (s: number, side = 0, u = 0) => A.clone().addScaledVector(d, s).addScaledVector(r, side).addScaledVector(up, u);
      b.ramp(a, c, w, { ...o, h, hidden: true }); const look = o.look ?? 'plain', put = (s: number, side: number, u: number) => { const p = at(s, side, u); return { x: p.x, y: p.y, z: p.z, q }; };
      P.box(w - 0.1, h - 0.16, len, o.paint ?? 'bark', { ...put(len / 2, 0, -h / 2 - 0.06), round: 0.08, grain: 'z' });
      if (look !== 'plain') { const n = Math.max(3, Math.round(len / (look === 'steps' ? 1.25 : 1.1))), l = len / n; for (let i = 0; i < n; i++) P.box(w, 0.2, l - (look === 'steps' ? 0.16 : 0.05), WOOD[Math.floor(wob(a[0] + a[2] + i * 7) * 4)], { ...put((i + 0.5) * l, 0, -0.09), round: 0.06, grain: 'x' }); }
      return { at, q, len, w };
    };
    const kerb = (P: Sculpt, s: Slope, from: number, to: number, side: number, h = 0.55) => {
      const p = s.at((from + to) / 2, side, h / 2); b.box(0.45, h, to - from, { hidden: true, x: p.x, y: p.y, z: p.z, q: s.q });
      const t = s.at((from + to) / 2, side, h - 0.2); P.cyl(0.26, 0.26, to - from, 'honey', { x: t.x, y: t.y, z: t.z, q: s.q.clone().multiply(turn(X, Math.PI / 2)), seg: 8, grain: 'y' });
      for (let u = from + 0.4; u < to; u += 3.4) { const k = s.at(u, side, h / 2 - 0.1); P.box(0.55, h + 0.25, 0.5, 'bark', { x: k.x, y: k.y, z: k.z, q: s.q, round: 0.08 }); }
    };
    /** straw belt that runs against you: a, c = where it starts and ends for the runner */
    const beltway = (P: Sculpt, a: P3, c: P3, w: number, speed: number, color: 0 | 1 = 0, h = 0.9) => {
      const back = V(a).sub(V(c)).normalize().multiplyScalar(speed), s = slope(P, a, c, w, { h, surface: { belt: back }, tag: 'belt', paint: color ? '#e0bb77' : 'slate' });
      strips.push({ at: V(a), q: s.q, len: s.len, w: w - 0.5, speed, color });
      for (const e of [0.05, s.len - 0.05]) { const p = s.at(e, 0, -0.3); P.cyl(0.36, 0.36, w + 0.1, 'honey', { x: p.x, y: p.y, z: p.z, q: s.q.clone().multiply(turn(Z, Math.PI / 2)), seg: 12, grain: 'y' }); }
      return s;
    };
    /** Flour dust updraught. Lifts anyone inside and tops up the leaf-copter. */
    const shaft = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, on: (t: number) => boolean = () => true) => {
      shafts.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, y0, y1, on });
      b.zone(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (c) => {
        if (!on(b.t)) return; if (c.grounded) c.launch(b.world, 9, undefined, undefined, 'launch');
        if (c.vel.y < 10) c.vel.y = 10; c.flutterLeft = TUNE.flutterTime;
      });
    };
    /** plank wall at the exit side of a lift, so pushing forward rides you up and over the lip */
    const flue = (P: Sculpt, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => {
      const w = x1 - x0, d = z1 - z0, n = Math.round((y1 - y0) / 1.5), l = (y1 - y0) / n; b.box(w, y1 - y0, d, { hidden: true, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 });
      for (let i = 0; i < n; i++) P.box(w - (i % 2) * 0.06, l - 0.04, d - (i % 2) * 0.06, i % 2 ? '#f0cf94' : '#ffe6b4', { x: (x0 + x1) / 2, y: y0 + (i + 0.5) * l, z: (z0 + z1) / 2, round: 0.07, grain: w > d ? 'x' : 'z' });
    };
    const grate = (P: Sculpt, s: { x: number; z: number; w: number; d: number }, y: number) => {
      const n = 5; for (let i = 0; i < n; i++) P.box(s.w - 0.3, 0.1, 0.22, '#d8c9a8', { x: s.x, y: y + 0.04, z: s.z + ((i + 0.5) / n - 0.5) * (s.d - 0.2), rough: 0.4 });
      for (const k of [-1, 1]) { P.box(s.w, 0.16, 0.24, 'tomato', { x: s.x, y: y + 0.05, z: s.z + k * (s.d / 2 - 0.1) }); P.box(0.24, 0.16, s.d, 'tomato', { x: s.x + k * (s.w / 2 - 0.1), y: y + 0.05, z: s.z }); }
    };
    /** one InstancedMesh that follows many bodies: a dozen sacks for one draw call */
    const skin = (bodies: Body[], geo: BufferGeometry, m: Material = PAINT) => {
      const im = new InstancedMesh(geo, m, bodies.length), M4 = new Matrix4(), s = new Vector3(); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; b.decor(im);
      const f = () => { bodies.forEach((d, i) => { if (d.node.visible) s.copy(d.node.scale); else s.setScalar(0); im.setMatrixAt(i, M4.compose(d.node.position, d.node.quaternion, s)); }); im.instanceMatrix.needsUpdate = true; };
      f(); b.onFrame(f); return im;
    };
    /** Endless parade of bodies along equal-length paths. `order` says which path each one takes. */
    const stream = (o: { paths: Vector3[][]; order: number[]; every: number; speed: number; phase?: number; q: Quaternion; roll?: number; shape: (d: Body) => void }) => {
      const lens = o.paths.map((p) => p.slice(1).map((v, i) => v.distanceTo(p[i]))), life = Math.max(...lens.map((l) => l.reduce((a, c) => a + c, 0))) / o.speed, n = Math.ceil(life / o.every) + 1, out: Body[] = [];
      for (let k = 0; k < n; k++) {
        const d = b.body(...arr(o.paths[0][0])); o.shape(d); let last = -1; const p = new Vector3(), q = o.q.clone(), r = new Quaternion();
        b.onStep((t, dt) => {
          const s = (t + 60) / o.every + (o.phase ?? 0) - k, cyc = Math.floor(s / n), age = (s - cyc * n) * o.every, idx = cyc * n + k;
          if (age > life) { if (d.enabled) d.enabled = false; last = -1; return; }
          const lane = o.order[idx % o.order.length], path = o.paths[lane], ls = lens[lane]; let dist = age * o.speed, i = 0; while (i < ls.length - 1 && dist > ls[i]) dist -= ls[i++];
          p.lerpVectors(path[i], path[i + 1], Math.min(1, dist / ls[i])); if (o.roll) q.copy(o.q).multiply(r.setFromAxisAngle(X, (-age * o.speed) / o.roll));
          if (last !== idx) { d.enabled = true; d.teleport(p, q); last = idx; } else d.move(p, q, dt);
        });
        out.push(d);
      }
      return out;
    };
    /** Springy rope net: one good boing per fall, then you can walk on it. Dynamic so the camera sees through it. */
    const sprung = new Map<number, number>();
    const ropeNet = (x: number, y: number, z: number, w: number, d: number) => {
      const net = b.body(x, y, z), web = net.box(w, 0.5, d, { hidden: true, y: -0.25, surface: { speed: 0.9 }, tag: 'net' }).collider!, G = new Sculpt(), n = Math.round(w / 2), m = Math.round(d / 2);
      b.onStep((t) => { for (const c of b.world.characters) if (c.active && !c.remote && c.ground === web && t - (sprung.get(c.id) ?? -9) > 3) { sprung.set(c.id, t); c.launch(b.world, 11); } });
      for (let i = 1; i < n; i++) G.box(0.14, 0.14, d, 'butter', { x: -w / 2 + (i * w) / n, y: -0.1, rough: 0.9 }); for (let i = 1; i < m; i++) G.box(w, 0.14, 0.14, 'mustard', { y: -0.06, z: -d / 2 + (i * d) / m, rough: 0.9 });
      for (const s of [-1, 1]) G.cyl(0.32, 0.32, w + 0.4, 'bark', { y: -0.2, z: (s * d) / 2, rz: Math.PI / 2, seg: 8, grain: 'y' }).cyl(0.32, 0.32, d, 'bark', { x: (s * w) / 2, y: -0.2, rx: Math.PI / 2, seg: 8, grain: 'y' }); net.decor(G.mesh());
    };
    const bags: Body[] = [], BAG = 6.6;
    /** Swinging sandbag. `at` = floor under the pivot, yaw = way the runner faces. swing(t) is -1..1, 0 = blocking the middle. */
    const bag = (at: P3, yaw: number, period: number, phase: number, arc = 1) => {
      const d = b.body(at[0], at[1] + BAG + 1.25, at[2], yaw), base = turn(Y, yaw), rot = new Quaternion(), swing = (t: number) => Math.sin((t / period + phase) * TAU);
      d.sphere(1.1, { y: -BAG, hidden: true, knock: 13, knockUp: 6, tag: 'pendulum' });
      b.onStep((t, dt) => d.move(d.pos, rot.copy(base).multiply(turn(Z, swing(t) * arc)), dt)); bags.push(d); return { clear: (t: number) => Math.abs(swing(t)) > 0.5 && Math.abs(swing(t + 0.22)) > 0.35, y: at[1] + BAG + 1.25 };
    };
    const pads: Body[] = [], squash: { c: Collider; r: number; power: number; sq: number }[] = [], held = new Map<number, (typeof squash)[number]>();
    b.onStep(() => {
      for (const c of b.world.characters) {
        const on = c.active && !c.remote && c.ground ? squash.find((q) => q.c === c.ground) : undefined, was = held.get(c.id);
        if (was && (on === was || (!c.grounded && c.vel.y > 3))) { held.delete(c.id); was.sq = 1; c.launch(b.world, was.power); } // second step on the pad, or a tapped jump off it: both get the full boing
        else if (on) held.set(c.id, on); else held.delete(c.id);
      }
    });
    /** Plump flour sack: squash for two steps, then boing. */
    const sackPad = (x: number, y: number, z: number, r: number, power: number) => {
      const d = b.body(x, y, z), c = d.cyl(r, 0.8, { hidden: true, y: -0.4, tag: 'bouncer' }).collider!, p = { c, r, power, sq: 0 }; pads.push(d); squash.push(p);
      b.onFrame((_t, dt) => { p.sq = Math.max(0, p.sq - dt * 2.6); const k = 1 - Math.sin(p.sq * 13) * p.sq * 0.4; d.node.scale.set((1 + (1 - k) * 0.5) * r, k, (1 + (1 - k) * 0.5) * r); });
      d.node.scale.set(r, 1, r);
    };
    const arrow = (P: Sculpt, x: number, y: number, z: number, yaw: number, s = 1) => { const q = turn(Y, yaw); for (const k of [-1, 1]) { const p = new Vector3(k * 0.62 * s, 0, 0).applyQuaternion(q); P.box(0.5 * s, 0.07, 1.9 * s, 'butter', { x: x + p.x, y: y + 0.03, z: z + p.z, q: q.clone().multiply(turn(Y, k * 0.72)), rough: 0.6, glow: 0.3 }); } };
    const lantern = (P: Sculpt, x: number, y: number, z: number, h = 1.1) => { P.box(0.3, h, 0.3, 'bark', { x, y: y + h / 2, z, round: 0.06, grain: 'y' }); P.box(0.75, 0.9, 0.75, 'butter', { x, y: y + h + 0.45, z, round: 0.16, glow: 0.9 }); P.cyl(0.12, 0.7, 0.45, 'tomato', { x, y: y + h + 1.1, z, seg: 8 }); P.box(0.8, 0.14, 0.8, 'bark', { x, y: y + h, z }); };
    const CLOTH = ['tomato', 'butter', 'cream', 'leaf', 'carrot'];
    const bunting = (P: Sculpt, a: P3, c: P3, sag = 1) => { const n = 9, A = V(a), C = V(c), yaw = Math.atan2(-(C.z - A.z), C.x - A.x); P.tube([a, arr(A.clone().lerp(C, 0.5).setY((a[1] + c[1]) / 2 - sag)), c], 0.06, 'cream', { rad: 4, seg: 10 }); for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, p = A.clone().lerp(C, u), y = p.y - sag * 4 * u * (1 - u); P.plate([[-0.42, 0], [0, -0.95], [0.42, 0]], 0.05, CLOTH[i % 5], { x: p.x, y, z: p.z, ry: yaw }); } };
    const sackPile = (P: Sculpt, x: number, y: number, z: number, n = 3, s = 1) => { for (let i = 0; i < n; i++) P.ball(0.85 * s, ['#ead3a2', '#e0c48c', '#f0dcb4'][i % 3], { x: x + (i % 2 ? 0.75 : -0.6) * s * (i < 2 ? 1 : 0.1), y: y + (i < 2 ? 0.5 : 1.35) * s, z: z + (wob(x + i) - 0.5) * 0.6, sx: 1.05, sy: 0.7, sz: 0.85, ry: i, seg: 10 }); };
    const gear = (r: number, a: string, c: string) => {
      const G = new Sculpt(), n = Math.round(r * 3.1); G.cyl(r, r, 0.7, a, { y: -0.35, seg: 36, grain: 'x' }).ring(r * 0.72, 0.12, c, { y: 0, seg: 30 });
      for (let i = 0; i < n; i++) { const t = (i / n) * TAU; G.box(0.85, 0.62, 0.8, c, { x: Math.sin(t) * (r + 0.2), y: -0.35, z: Math.cos(t) * (r + 0.2), ry: t, round: 0.12, grain: 'y' }); }
      for (let i = 0; i < 6; i++) { const t = (i / 6) * TAU; G.box(0.5, 0.08, r * 0.6, c, { x: Math.sin(t) * r * 0.4, y: 0.02, z: Math.cos(t) * r * 0.4, ry: t }); }
      return G.cyl(0.55, 0.7, 0.24, 'steel', { y: 0.1, seg: 12, rough: 0.35 }).cyl(0.4, 0.3, 1, 'bark', { y: -1.1, seg: 8 }).mesh();
    };
    const cog = (x: number, y: number, z: number, r: number, speed: number, i: number) => { const d = turntable(b, { at: [x, y, z], r: r + 0.15, h: 0.7, speed, prim: { hidden: true } }); d.decor(gear(r, i % 2 ? '#d59c62' : '#c07f45', i % 2 ? 'carrot' : 'tomato')); return d; };

    // ---------------------------------------------------------------- the mill itself
    for (let i = 0; i < 57; i++) { const y = -6 + i * 0.92; b.cyl(wall(y + 0.46), 0.92, { hidden: true, x: 0, y: y + 0.46, z: 0 }); } // thin rings: the steps are too small to stand on
    for (let i = 0; i < 28; i++) { // weatherboards, stone foot
      const y = -6 + i * 1.84, c = i < 5 ? ['#b9a48a', '#a8937a'][i % 2] : ['#ffe9bf', '#f7d9a4', '#fce2b2'][i % 3]; const g = new CylinderGeometry(wall(y + 1.84) / 0.97, (wall(y) + 0.16) / 0.97, 1.84, 8, 1, true).toNonIndexed(); g.computeVertexNormals(); M.put(g, c, { y: y + 0.92, ry: Math.PI / 8 });
    }
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * (TAU / 8), p = (y: number): P3 => [Math.sin(a) * wall(y) * 1.035, y, Math.cos(a) * wall(y) * 1.035]; beam(M, p(3), p(45.6), 0.7); }
    for (const [y, c] of [[3.1, 'bark'], [24.5, 'tomato'], [44.6, 'bark']] as const) M.put(new CylinderGeometry(wall(y) + 0.75, wall(y) + 0.75, 0.6, 8), c, { y, ry: Math.PI / 8 });
    const window8 = (face: number, y: number, s = 1) => { const a = face * (TAU / 8), r = wall(y) - 0.02, o = (dx: number, dy: number, out: number) => ({ x: Math.sin(a) * (r + out) + Math.cos(a) * dx * s, y: y + dy * s, z: Math.cos(a) * (r + out) - Math.sin(a) * dx * s, ry: a }); M.box(2.3 * s, 3 * s, 0.4, 'bark', { ...o(0, 0, 0), round: 0.1 }).box(1.8 * s, 2.5 * s, 0.45, 'butter', { ...o(0, 0, 0.04), glow: 0.75 }).box(0.16, 2.5 * s, 0.5, 'bark', o(0, 0, 0.06)).box(1.8 * s, 0.16, 0.5, 'bark', o(0, 0.1, 0.06)); for (const k of [-1, 1]) M.box(0.95 * s, 2.7 * s, 0.22, 'tomato', { ...o(k * 1.75, 0, 0.1), round: 0.08, grain: 'y' }); M.box(2.9 * s, 0.6, 0.8, 'oak', { ...o(0, -1.75, 0.35), round: 0.1 }); for (let i = 0; i < 4; i++) M.ball(0.42, ['radish', 'butter', 'white', 'leaf'][i], { ...o(-1 + i * 0.68, -1.32, 0.45), seg: 7 }); };
    for (const [f, y] of [[1, 12], [2, 17.5], [2, 40], [3, 14], [4, 21], [4, 27], [5, 11], [6, 25], [7, 16], [7, 30], [1, 36], [6, 39.4], [0, 34], [3, 29], [5, 34]]) window8(f, y);
    { const z = wall(7.5); M.box(5, 5.6, 0.6, 'bark', { y: H.S1 + 2.8, z, round: 0.2 }).box(4.2, 5, 0.7, '#7d3b22', { y: H.S1 + 2.5, z: z + 0.05, round: 0.15, grain: 'y' }).cyl(2.1, 2.1, 0.5, 'butter', { y: H.S1 + 6.2, z: z - 0.05, rx: Math.PI / 2, glow: 0.6, seg: 20 }); for (const k of [-1, 1]) M.box(0.3, 4.6, 0.3, 'steel', { x: k * 1.2, y: H.S1 + 2.5, z: z + 0.4 }); }
    for (let i = 0; i < 46; i++) { const a = 2.2 + wob(i) * 1.5 + i * 0.012, y = -2 + i * 0.52 + wob(i + 9), r = wall(y) + 0.1; M.ball(0.55 + wob(i + 4) * 0.55, ['moss', 'leaf', 'pine'][i % 3], { x: Math.sin(a) * r, y, z: Math.cos(a) * r, sz: 0.8, seg: 7 }); }
    M.lathe([[0, -6.4], [30, -7.4], [44, -10], [58, -15]], 'moss', { seg: 28 }); // the knoll it stands on

    // ---------------------------------------------------------------- south 1: the yard and the grain belts, 0 -> 5
    b.floor(0, 43, 27, 46, 0, { hidden: true, h: 2 }); S.box(27, 1.2, 46, 'leaf', { y: -0.6, z: 43, round: 0.4 }).box(26.4, 6, 45.4, 'soil', { y: -4, z: 43, round: 0.6 });
    for (let i = 0; i < 6; i++) S.box(26.6, 0.05, 2.9, 'sprout', { y: 0.01, z: 45.5 + i * 3.6 });
    b.spawnGrid(0, 0, 59, 8, 1.55);
    for (const s of [-1, 1]) { rail(S, s * 13.1, 66, s * 13.1, 22.2, 0); for (let i = 0; i < 5; i++) S.ball(0.9, 'moss', { x: s * (13.9 + wob(i)), y: -0.3, z: 30 + i * 8, sy: 0.8, seg: 8 }); lantern(S, s * 12.4, 0, 51.6, 2.6); }
    rail(S, -13, 66, 13, 66, 0);
    for (const [x, z] of [[-8.6, 51.6], [0, 51.6], [8.6, 51.6], [-4.3, 47.6], [4.3, 47.6]]) { // hay bales to weave through or hop over
      b.box(3.1, 1.25, 1.5, { hidden: true, x, y: 0.62, z }); S.box(3.1, 1.25, 1.5, 'mustard', { x, y: 0.62, z, round: 0.22, grain: 'x' }); for (const k of [-0.85, 0.85]) S.box(0.16, 1.3, 1.56, 'tomato', { x: x + k, y: 0.63, z, round: 0.05 });
    }
    { const y = 7.6, z = 54.6; for (const s of [-1, 1]) S.box(1, y, 1, 'bark', { x: s * 12.4, y: y / 2, z, round: 0.12, grain: 'y' }); S.box(13, 2.3, 0.5, 'tomato', { y: y - 0.2, z, round: 0.3 }).box(26, 0.7, 0.7, 'bark', { y: y - 1.2, z: z - 0.2, round: 0.1, grain: 'x' }).text('FLOUR UP!', 1.35, 'cream', { y: y - 0.2, z: z + 0.27 }); }
    const sackShape = (d: Body) => d.box(2.2, 1, 1.25, { hidden: true, knock: 6, knockUp: 4.5, tag: 'sack' });
    const sacks: Body[] = [], lane = (s: Slope, side: number) => [s.at(s.len - 0.3, side, -1.3), s.at(s.len - 1.7, side, 0.5), s.at(1.7, side, 0.5), s.at(0.3, side, -1.3)];
    for (const [x, v] of [[-6, 3], [0, 4.4], [6, 3]]) {
      const s = beltway(S, [x, 0, 42], [x, H.S1, 22], 5.4, v, 0, 1.5);
      if (x) sacks.push(...stream({ paths: [lane(s, -1.35), lane(s, 1.35)], order: x < 0 ? [0, 1] : [1, 0], every: 2.5, speed: v, phase: x < 0 ? 0 : 0.5, q: s.q, shape: sackShape }));
      for (const u of [s.len - 1.2, 1.2]) { const p = s.at(u, 0, 0.02); if (x) S.box(5.2, 0.12, 0.35, 'tomato', { x: p.x, y: p.y, z: p.z, q: s.q }); }
      arrow(S, x, 0.02, 43.6, 0, 1.2);
    }
    for (const x of [-9, -3, 3, 9]) { const s = slope(S, [x, 0.5, 42], [x, H.S1 + 0.5, 22.1], 0.55, { h: 0.7, paint: 'honey' }); for (const u of [0.2, s.len]) { const p = s.at(u, 0, 0.2); S.ball(0.5, 'tomato', { x: p.x, y: p.y, z: p.z, seg: 10 }); } }
    flue(S, -13.3, 13.3, 21.7, 22.3, 0, H.S1 - 0.9); for (const s of [-1, 1]) S.plate([[-8, 0], [10, 0], [10, 4.3]], 0.3, '#a9713f', { x: s * 9.1, y: 0, z: 32.6, ry: Math.PI / 2, grain: 'y' });
    for (const s of [-1, 1]) { sackPad(s * 11.2, 0.5, 24, 1.75, 19); arrow(S, s * 11.2, 0, 38, 0); sackPile(S, s * 12.4, 0, 42.4, 2, 0.7); } // narrow side alleys: a squeeze, then a bounce

    deck(S, -13.2, 12.5, 9.4, 22, H.S1, { run: 'x' }); deck(S, 12.5, 22, 12.3, 22, H.S1, { run: 'x' });
    rail(S, 13.2, 22, 22, 22, H.S1); rail(S, 22, 22, 22, 13.6, H.S1); rail(S, -13.2, 21.8, -13.2, 9.6, H.S1);
    for (const x of [2.5, 6.5, 10.5]) arrow(S, x, H.S1, 17, -Math.PI / 2); arrow(S, 16.8, H.S1, 15.5, 0);
    lantern(S, 21.2, H.S1, 21.2); lantern(S, -12.4, H.S1, 21.2); for (const x of [-9, 14, 20]) { S.box(0.8, 10.5, 0.8, 'bark', { x, y: H.S1 - 5.9, z: 21, grain: 'y' }); } sackPile(S, -10.8, H.S1, 13, 3); sackPile(S, 7.6, H.S1, 11.2, 3);
    b.checkpoint(9, H.S1, 17, 9.5, -Math.PI / 2);
    nav('yard', 0, 0, 45.2, { r: 3, spread: 7 }, ['bl', 'bm', 'br', 'al', 'ar']);
    for (const [k, x] of [['bl', -6], ['bm', 0], ['br', 6]] as const) { nav(k, x, 0, 42.6, { spread: 1.8 }); nav(k + '2', x, H.S1, 20.2, { spread: 1.8 }, ['d1']); }
    for (const [k, x] of [['al', -11.2], ['ar', 11.2]] as const) { nav(k, x, 0, 41, { spread: 0.8 }); nav(k + '2', x, 0.5, 24.2, { spread: 0.3, r: 1.2 }); nav(k + '3', x, H.S1, 20, {}, ['d1']); }
    nav('d1', 9.5, H.S1, 16.6, { spread: 2, r: 2.4 }); nav('d2', 16, H.S1, 13.4, { spread: 1.5 }, ['g1']);

    // ---------------------------------------------------------------- east 1: meshing gears, 5 -> 8
    const rim = 2.5; cog(16, H.E1, 7.5, 4.6, -rim / 4.6, 0); cog(20.2, H.E1, -0.6, 4.2, rim / 4.2, 1); cog(15.3, H.E1b, -6.4, 4.2, -rim / 4.2, 2);
    // sills under the narrow slots between a turning cog and a still wall, which would pinch and hold you
    b.floor(16, 11.7, 6.2, 1.3, H.E1 - 0.05, { hidden: true, h: 0.6 }); for (const [y, z] of [[H.NW2, -11.8], [H.T2, 1.4]]) b.floor(-17.25, z, 9.5, 1.3, y - 0.35, { hidden: true, h: 0.5 });
    b.box(5.6, 0.6, 1.8, { x: 9.6, y: H.E1b - 0.35, z: -4.02, ry: Math.atan2(15.3, -6.4), hidden: true });
    for (const [x, z, y] of [[16, 7.5, 5], [20.2, -0.6, 5], [15.3, -6.4, 6.5]]) beam(E, [x, y - 1, z], [(x / Math.hypot(x, z)) * 9.6, y - 6, (z / Math.hypot(x, z)) * 9.6], 0.6);
    beltway(E, [17.2, LOW.E, 14.4], [17.2, LOW.E, -13.6], 17.6, 2.6, 1); sackPad(21.6, LOW.E + 0.4, -10.6, 1.8, 24.4); flue(E, 18.5, 24.6, -13, -12.4, LOW.E, H.NE1 - 0.9);
    nav('g1', 17.6, H.E1, 6, { r: 1.8 }); nav('g2', 19.4, H.E1, -0.4, { r: 1.8 }); nav('g2j', 18.4, H.E1, -1.5, { act: 'jump', r: 1.4, spread: 0.6 }); nav('g3', 15.8, H.E1b, -6, { r: 1.6 }); nav('g3j', 15.8, H.E1b, -9, { act: 'jump' }, ['n0']);
    nav('el1', 19, LOW.E, 7, { spread: 3 }); nav('el2', 21.6, LOW.E, -4, { spread: 1 }); nav('el3', 21.6, LOW.E + 0.4, -10.4, { spread: 0.3 }, ['n0']);

    // ---------------------------------------------------------------- north 1: millstone stair, 8 -> 14.4
    deck(N, 12.5, 24.4, -22, -12.4, H.NE1, { run: 'z' }); rail(N, 24.4, -12.6, 24.4, -22, H.NE1); rail(N, 24.4, -22, 12.8, -22, H.NE1); arrow(N, 19, H.NE1, -17, Math.PI / 2, 1.2); lantern(N, 23.6, H.NE1, -21.2);
    brace(N, 21, -13, H.NE1); brace(N, 14, -21, H.NE1);
    const st = slope(N, [12.5, H.NE1, -17], [-12.5, H.NW1, -17], 9, { look: 'steps' }), along = (x: number) => H.NE1 + ((12.5 - x) / 25) * (H.NW1 - H.NE1), sAt = (x: number) => ((12.5 - x) / 25) * st.len;
    N.box(3.2, 4.4, 9.8, 'bark', { x: 11.4, y: H.NE1 - 2.1, z: -17, round: 0.3, grain: 'z' }); { const p = st.at(0.9, 0, 0.03); N.box(9, 0.08, 1.5, 'ink', { x: p.x, y: p.y, z: p.z, q: st.q }); for (const u of [0.1, 1.75]) { const k = st.at(u, 0, 0.06); N.box(9, 0.1, 0.24, 'butter', { x: k.x, y: k.y, z: k.z, q: st.q }); } }
    for (const [x, side] of [[5.5, 1], [-5, 1], [0.2, -1]]) { // dodging bays; +1 = tower side
      const z = -17 + side * 5.9; slope(N, [x + 1.9, along(x + 1.9), z], [x - 1.9, along(x - 1.9), z], 2.9, { look: 'planks' }); const o = z + side * 1.4; rail(N, x - 1.9, o, x + 1.9, o, along(x) + 0.1); N.box(3.2, 0.1, 1.6, 'leaf', { x, y: along(x) + 0.04, z, rz: -0.25 }); brace(N, x, o, along(x), 4);
    }
    kerb(N, st, 0.5, sAt(7.5), 4.6); kerb(N, st, sAt(3.5), sAt(-3), 4.6); kerb(N, st, sAt(-7), st.len, 4.6); kerb(N, st, 0.5, sAt(2.2), -4.6); kerb(N, st, sAt(-1.8), st.len, -4.6);
    for (const x of [9, 0, -9]) brace(N, x, -21, along(x)); const SR = 1.3, top = st.at(st.len - 1.9, 0, SR).y + 5.2;
    const stones = stream({
      paths: [-3.3, -1.1, 1.1, 3.3].map((s) => { const a = st.at(st.len - 1.9, s, SR); return [a.clone().setY(top + 0.6), a, st.at(1.5, s, SR), st.at(0.4, s, -2.6)]; }), order: [0, 2, 1, 3, 1, 3, 0, 2], every: 1.15, speed: 7.4,
      q: turn(Y, -Math.PI / 2), roll: SR, shape: (d) => d.cyl(SR, 1.3, { hidden: true, rz: Math.PI / 2, knock: 12, knockUp: 5, tag: 'millstone' }),
    });
    { const G = new Sculpt(), rz = Math.PI / 2; G.cyl(SR, SR, 1.3, '#b7b0a2', { rz, seg: 22 }).cyl(SR + 0.05, SR + 0.05, 0.35, 'tomato', { rz, seg: 22, rough: 0.5 }).cyl(0.42, 0.42, 1.36, 'ink', { rz, seg: 10 }); for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; G.box(0.08, 0.75, 0.14, '#8d8578', { x: s * 0.65, y: Math.cos(a) * 0.82, z: Math.sin(a) * 0.82, rx: a }); } skin(stones, G.geo()); }
    { const x = st.at(st.len - 1.9).x, y = top; for (const z of [-22.6, -11.4]) N.box(0.9, 9, 0.9, 'bark', { x, y: y - 3.4, z, round: 0.1, grain: 'y' }); for (const k of [-1, 1]) N.box(0.7, 1, 12, 'honey', { x: x + k * 1.8, y: y + 0.7, z: -17, round: 0.12, grain: 'z' }); for (let i = 0; i < 5; i++) N.box(3.6, 1.6, 0.25, 'tomato', { x, y: y + 0.9, z: -17 + (i - 2) * 2.2, round: 0.08 }); N.box(4.4, 0.4, 12.4, 'bark', { x, y: y + 2.4, z: -17, round: 0.1, grain: 'z' }); }
    beltway(N, [11, LOW.N, -17.8], [-13.4, LOW.N, -17.8], 17.6, 2.6, 1); shaft(-12.4, -9.2, -26.4, -22.9, LOW.N, H.NW1 + 0.3); grate(N, shafts[0], LOW.N); flue(N, -13, -12.4, -26.8, -22.2, LOW.N, H.NW1 - 0.9);
    deck(N, -22, -12.5, -22, -12.4, H.NW1, { run: 'z' }); deck(N, -17.5, -12.4, -27, -22, H.NW1, { run: 'z' }); rail(N, -22, -12.6, -22, -22, H.NW1); rail(N, -22, -22, -17.6, -22, H.NW1); rail(N, -17.4, -27, -17.4, -22.4, H.NW1); arrow(N, -17, H.NW1, -16, Math.PI, 1.2); lantern(N, -21.2, H.NW1, -21.2); brace(N, -13.4, -21, H.NW1); brace(N, -21, -13.4, H.NW1);
    b.checkpoint(18.6, H.NE1, -17, 9.5, Math.PI / 2); b.checkpoint(-17, H.NW1, -19.6, 9.5, Math.PI);
    nav('n0', 15.5, H.NE1, -17, { r: 2.6, spread: 1 }, ['s0a', 's0b']);
    nav('s0a', 7.5, along(7.5), -15, { r: 2 }, ['s1a', 's1b']); nav('s0b', 7.5, along(7.5), -19, { r: 2 }, ['s1a', 's1b']);
    nav('s1a', 0, along(0), -15.5, { r: 2 }, ['s2a', 's2b']); nav('s1b', 0, along(0), -18.6, { r: 2 }, ['s2a', 's2b']);
    nav('s2a', -7, along(-7), -15.4, { r: 2 }, ['nw']); nav('s2b', -7, along(-7), -18.6, { r: 2 }, ['nw']);
    nav('nl1', 4, LOW.N, -21, { spread: 2 }); nav('nl2', -7, LOW.N, -24.6, { spread: 1 }); nav('nl3', -10.6, LOW.N, -24.6, { spread: 0.5, r: 1.3 }); nav('nl4', -14.6, H.NW1, -24.6, { spread: 0.5 }, ['nw']);
    nav('nw', -15.6, H.NW1, -17, { r: 2.2, spread: 1 }, ['w0', 'w0', 'i0']);

    // ---------------------------------------------------------------- west 1: sandbag gallery, 14.4 -> 19.6
    slope(W, [-17.4, H.NW1, -12.5], [-17.4, 16, -4.2], 7.6, { look: 'planks' }); slope(W, [-17.4, 16.5, -1.6], [-17.4, 17.9, 6], 7.6, { look: 'planks' }); slope(W, [-17.4, 18.5, 8.6], [-17.4, H.SW1, 12.6], 7.6, { look: 'planks' });
    const b1 = bag([-17.4, 15.3, -8.2], Math.PI, 2.7, 0), b2 = bag([-17.4, 16.9, 0.6], Math.PI, 2.7, 0.3), b3 = bag([-17.4, 17.6, 4.6], Math.PI, 2.7, 0.62);
    const gantry = (P: Sculpt, x: number, z: number, y: number, half: number, foot: number) => { P.box(half * 2 + 1.4, 0.7, 0.7, 'bark', { x, y: y + 0.4, z, round: 0.1, grain: 'x' }); for (const s of [-1, 1]) { P.box(0.65, y - foot + 0.6, 0.65, 'bark', { x: x + s * half, y: (y + foot) / 2, z, round: 0.1, grain: 'y' }); beam(P, [x + s * half, y - 2, z], [x + s * (half - 2), y + 0.2, z], 0.4); } P.cyl(0.5, 0.5, 0.5, 'steel', { x, y, z, rx: Math.PI / 2, seg: 12, rough: 0.35 }); };
    gantry(W, -17.4, -8.2, b1.y, 6, 9.4); gantry(W, -17.4, 0.6, b2.y, 6, 9.4); gantry(W, -17.4, 4.6, b3.y, 6, 9.4);
    slope(W, [-13.4, H.NW1, -12.5], [-11.9, 15.9, -5.4], 1.35, { look: 'planks', h: 0.5 }); slope(W, [-11.9, 15.9, -5.6], [-11.9, 18.1, 5.6], 1.35, { look: 'planks', h: 0.5 }); slope(W, [-11.9, 18.1, 5.4], [-13.4, H.SW1, 12.6], 1.35, { look: 'planks', h: 0.5 }); for (const z of [-4, 0, 4]) beam(W, [-12, 16.8 + z * 0.2 - 0.4, z], [-9, 14.4 + z * 0.2, z], 0.35);
    beltway(W, [-17.8, LOW.W, -11.6], [-17.8, LOW.W, 13.4], 17.6, 2.6, 1); shaft(-26, -22.6, 9, 12.4, LOW.W, H.SW1 + 0.3); grate(W, shafts[1], LOW.W); flue(W, -26.5, -22.1, 12.4, 13, LOW.W, H.SW1 - 0.9); for (const z of [-9, 0, 9]) for (const x of [-24.5]) W.box(0.8, 16, 0.8, 'bark', { x, y: LOW.W - 8.6, z, grain: 'y' });
    nav('w0', -17.4, H.NW1, -12.6, { r: 1.8, spread: 1.5, go: (t) => b1.clear(t + 0.55) }); nav('w1', -17.4, 16, -4.8, { act: 'jump', spread: 1.5, go: (t) => b2.clear(t + 0.7) }); nav('w2', -17.4, 16.9, 2.4, { r: 1.5, go: (t) => b3.clear(t + 0.3) }); nav('w3', -17.4, 17.9, 5.4, { act: 'jump' }); nav('w4', -17.4, 19.3, 11.5, {}, ['sw']);
    nav('i0', -13.4, H.NW1, -13.2, { r: 0.8, spread: 0.1 }); nav('i1', -11.9, 15.9, -5.4, { r: 0.8, spread: 0.1 }); nav('i2', -11.9, 18.1, 5.4, { r: 0.8, spread: 0.1 }); nav('i3', -13.4, H.SW1, 12.8, { r: 0.9, spread: 0.1 }, ['sw']);
    nav('wl1', -20, LOW.W, -3, { spread: 2 }); nav('wl2', -24.3, LOW.W, 6, { spread: 1 }); nav('wl3', -24.3, LOW.W, 10.6, { spread: 0.5, r: 1.3 }); nav('wl4', -24.3, H.SW1, 14.8, { spread: 0.5 }, ['sw']);

    // ---------------------------------------------------------------- south 2: ride the sails (or climb the shelves), 19.6 -> 26.4
    deck(W, -22, -9.9, 12.5, 22, H.SW1, { run: 'x' }); deck(W, -26.6, -22, 12.4, 17, H.SW1, { run: 'x' }); deck(W, -14, -9.9, 22, 24.2, H.SW1, { run: 'x' }); deck(W, -14, -9.9, 9.6, 12.5, H.SW1, { run: 'x' });
    rail(W, -22, 17.2, -22, 22, H.SW1); rail(W, -22, 22, -14.2, 22, H.SW1); rail(W, -26.4, 12.6, -26.4, 17, H.SW1); arrow(W, -17, H.SW1, 17, -Math.PI / 2, 1.2); arrow(W, -12.4, H.SW1, 17, -Math.PI / 2, 1.2); lantern(W, -21.2, H.SW1, 21.2); brace(W, -13.4, 21, H.SW1); brace(W, -21, 13.4, H.SW1);
    b.checkpoint(-17.6, H.SW1, 17, 9.5, -Math.PI / 2);
    const HUB = H.SW1 + 0.1, R = 7.5, w = 0.42, ARMS = 8, theta = (i: number, t: number) => ((w * t + (i / ARMS) * TAU) % TAU + TAU) % TAU; // 0 = nine o'clock and rising, PI/2 = top
    const boats: Body[] = [];
    for (let i = 0; i < ARMS; i++) { const d = b.body(-R, HUB, 17), p = new Vector3(); d.box(4.2, 0.5, 5, { hidden: true, y: -0.25, tag: 'sail' }); b.onStep((t, dt) => { const a = theta(i, t); d.move(p.set(-R * Math.cos(a), HUB + R * Math.sin(a), 17), d.quat, dt); }); boats.push(d); }
    { const G = new Sculpt(); for (let i = 0; i < 4; i++) G.box(4.2, 0.3, 1.2, WOOD[i], { y: -0.15, z: -1.88 + i * 1.25, round: 0.07, grain: 'x' }); for (const s of [-1, 1]) { G.box(0.3, 0.34, 5.1, 'tomato', { x: s * 2, y: -0.32, round: 0.08 }); G.box(0.2, 0.9, 0.2, 'honey', { x: s * 1.9, y: 0.4, z: -2.4 }); } G.box(4.1, 0.2, 0.2, 'honey', { y: 0.85, z: -2.4 }).cyl(0.4, 0.4, 1.4, 'steel', { y: -0.2, z: -2.9, rx: Math.PI / 2, seg: 10, rough: 0.35 }); skin(boats, G.geo()); }
    const wheel = b.body(0, HUB, 13.8); b.onStep((t, dt) => wheel.move(wheel.pos, turn(Z, -w * t), dt));
    { const G = new Sculpt(); for (let i = 0; i < ARMS; i++) { const A = new Sculpt(); A.box(0.5, R + 0.8, 0.4, 'bark', { y: (R + 0.8) / 2, round: 0.08, grain: 'y' }); const c = i % 2 ? 'tomato' : 'cream'; A.box(2, 4.9, 0.08, c, { x: 1.2, y: 4.7, glow: 0.18 }); for (let j = 0; j < 5; j++) A.box(2.3, 0.16, 0.24, 'oak', { x: 1.1, y: 2.3 + j * 1.2 }); A.box(0.16, 5, 0.24, 'oak', { x: 2.25, y: 4.7 }); G.add(A, { rz: (i / ARMS) * TAU }); const a = ((i + 0.5) / ARMS) * TAU, L = 2 * R * Math.sin(Math.PI / ARMS); G.box(L, 0.24, 0.24, 'honey', { x: Math.cos(a) * R * Math.cos(Math.PI / ARMS), y: Math.sin(a) * R * Math.cos(Math.PI / ARMS), rz: a + Math.PI / 2 }); } G.cyl(1.5, 1.5, 1.1, 'honey', { rx: Math.PI / 2, seg: 16 }).cyl(0.2, 1.1, 1.1, 'tomato', { z: 0.9, rx: Math.PI / 2, seg: 16 }).cyl(0.7, 0.7, 5, 'bark', { z: -2.6, rx: Math.PI / 2, seg: 10 }); wheel.decor(G.mesh()); }
    // shelves up the wall behind the sails, with a flour-barrel ram
    const shelf: P3[] = [[-7.4, 21, 11.4], [-3.7, 22.4, 11.4], [0, 23.8, 11.4], [3.7, 25.2, 11.4]];
    for (const [x, y, z] of shelf) { b.box(2.9, 0.8, 3.3, { hidden: true, x, y: y - 0.4, z }); for (let i = 0; i < 3; i++) S.box(2.9, 0.34, 1.06, WOOD[(i + Math.round(x + 9)) % 4], { x, y: y - 0.17, z: z + (i - 1) * 1.1, round: 0.07, grain: 'x' }); S.box(2.7, 0.45, 0.4, 'bark', { x, y: y - 0.55, z: z + 1.3 }).box(2.7, 0.45, 0.4, 'bark', { x, y: y - 0.55, z: z - 1.1 }); beam(S, [x, y - 0.5, z + 1.2], [x * 0.9, y - 3.4, 8.6], 0.4); }
    const ram = { period: 2.6, phase: 0.2 }; pusher(b, { at: [0, 24.7, 7.3], dir: [0, 0, 1], reach: 4, size: [2.2, 1.6, 2.6], period: ram.period, phase: ram.phase, knock: 11, color: 'tomato' }); S.box(3.2, 2.6, 0.5, 'bark', { y: 24.8, z: 8.8, round: 0.15 }).box(2.5, 1.9, 0.6, 'ink', { y: 24.7, z: 8.86 });
    const ramClear = (t: number) => { const f = frac(t / ram.period + ram.phase); return f > 0.8 || f < 0.28; };
    // rope net under the sails, then walk it back to the lift
    ropeNet(5.6, LOW.S, 17, 35, 14);
    for (const x of [-11.5, 22.6]) for (const z of [10.4, 23.8]) S.box(0.6, LOW.S + 4, 0.6, 'bark', { x: x + (z > 20 ? Math.sign(x) * 0.6 : 0), y: LOW.S / 2 - 2.2, z, grain: 'y' });
    shaft(-9.9, -6.7, 20.4, 24, LOW.S, H.SW1 + 0.3); flue(S, -10.5, -9.9, 20, 24.2, LOW.S - 0.4, H.SW1 - 0.9);
    deck(E, 6.7, 22, 12.5, 22, H.SE2, { run: 'x' }); deck(E, 12.4, 22, 9, 12.5, H.SE2, { run: 'x' }); rail(E, 22, 9.2, 22, 5.2, H.SE2); deck(E, 6.7, 12.4, 9.8, 12.5, H.SE2, { run: 'x' }); rail(E, 7, 22, 22, 22, H.SE2); rail(E, 22, 22, 22, 9.2, H.SE2); arrow(E, 13, H.SE2, 17, -Math.PI / 2, 1.2); arrow(E, 17.2, H.SE2, 10.4, 0, 1.2); lantern(E, 21.2, H.SE2, 21.2); lantern(E, 7.3, H.SE2, 21.2); brace(E, 21, 13.4, H.SE2); brace(E, 13.4, 21, H.SE2); sackPile(E, 11, H.SE2, 20.6, 3);
    b.checkpoint(17, H.SE2, 19.4, 9.5, 0);
    nav('sw', -14.6, H.SW1, 16.6, { r: 2.2, spread: 1 }, ['board', 'board', 'sh0']);
    nav('board', -10.5, H.SW1, 17, { act: 'jump', spread: 1.2, go: (t) => boats.some((_, i) => { const a = theta(i, t); return a > TAU - 0.24 || a < 0.02; }) });
    nav('ride', -7.2, HUB + 0.4, 17, { spread: 0.8 }); nav('crest', 0.6, HUB + R - 0.3, 17, { act: 'jump', spread: 1, go: (t) => boats.some((_, i) => { const a = theta(i, t); return a > 1.4 && a < 2.1; }) }, ['se']);
    nav('sh0', -10.6, H.SW1, 11.4, { act: 'jump', spread: 0.2 }); shelf.forEach(([x, y, z], i) => nav('sh' + (i + 1), x + 0.8, y, z, { act: 'jump', spread: 0.2, go: i === 1 ? (t) => ramClear(t + 0.45) : undefined }, i === 3 ? ['se'] : undefined));
    nav('neta', 18, LOW.S, 17, { r: 3 }); nav('netb', 7, LOW.S, 18, { r: 3 }); nav('net1', -2, LOW.S, 20, { r: 3 }); nav('net2', -8.3, LOW.S, 22.2, { r: 1.2, spread: 0.3 }); nav('net3', -11.8, H.SW1, 22, { r: 1.4, spread: 0.3 }, ['board']);
    nav('se', 12, H.SE2, 16.5, { r: 3, spread: 1.5 }); nav('se2', 17, H.SE2, 11, { r: 2, spread: 2.5 }, ['p1a', 'p1b', 'p1c']);

    // ---------------------------------------------------------------- east 2: flour shafts, 26.4 -> 30.4 -> 34.4
    const block = (z0: number, z1: number, y: number) => { b.box(9.5, y - LOW.E2, z1 - z0, { hidden: true, x: 17.2, y: (y + LOW.E2) / 2, z: (z0 + z1) / 2 }); const d = z1 - z0, n = Math.round((y - LOW.E2) / 1.5); for (let i = 0; i < n; i++) E.box(9.5 - (i % 2) * 0.12, (y - LOW.E2) / n - 0.05, d - (i % 2) * 0.12, i === n - 1 ? 'tomato' : ['#ffe6b4', '#f0cf94'][i % 2], { x: 17.2, y: LOW.E2 + ((i + 0.5) * (y - LOW.E2)) / n - 0.18, z: (z0 + z1) / 2, round: 0.1, grain: 'x' }); for (let i = 0; i < 4; i++) E.box(9.6, 0.26, d / 4 - 0.05, WOOD[i], { x: 17.2, y: y - 0.12, z: z0 + ((i + 0.5) * d) / 4, round: 0.06, grain: 'x' }); };
    block(-7, 5, H.T1); block(-12.4, -7, H.NE2); deck(E, 12.4, 22, 5, 9, H.SE2, { run: 'x' }); b.floor(17.6, 0.4, 16, 25, LOW.E2, { hidden: true }); E.box(16, 0.95, 25, '#b98850', { x: 17.6, y: LOW.E2 - 0.5, z: 0.4, round: 0.2, grain: 'z' }); for (let i = 0; i < 10; i++) E.box(15.8, 0.08, 1.9, i % 2 ? '#ecd49c' : '#e2c686', { x: 17.6, y: LOW.E2, z: -10.8 + i * 2.5 }); for (const [x, z] of [[24, 11], [24, -10], [11.5, 0]]) brace(E, x, z, LOW.E2);
    // three grates puffing in turn, then two see-sawing ones: one is always blowing, so nobody waits more than a beat
    const puff = (per: number, ph: number, duty: number) => (t: number) => frac(t / per + ph) < duty, P1 = [0, 1, 2].map((i) => puff(3, i / 3, 0.66)), P2 = [0, 1].map((i) => puff(2.8, i / 2, 0.58));
    [14.1, 17.2, 20.3].forEach((x, i) => { shaft(x - 1.45, x + 1.45, 5, 8.4, H.SE2, H.T1 + 0.3, P1[i]); grate(E, shafts[shafts.length - 1], H.SE2); }); [14.9, 19.5].forEach((x, i) => { shaft(x - 2, x + 2, -7, -3.6, H.T1, H.NE2 + 0.3, P2[i]); grate(E, shafts[shafts.length - 1], H.T1); });
    shaft(22, 25.3, 1, 4.4, LOW.E2, H.T1 + 0.3); grate(E, shafts[shafts.length - 1], LOW.E2); shaft(9.4, 12.4, 1, 4.4, LOW.E2, H.T1 + 0.3); grate(E, shafts[shafts.length - 1], LOW.E2);
    spinner(b, { at: [17.2, H.T1, 1], len: 3.5, arms: 2, speed: 1.7, knock: 9, height: 0.6, color: 'carrot' });
    const live = (f: (t: number) => boolean) => (t: number) => f(t + 0.1) && f(t + 0.5);
    ['a', 'b', 'c'].forEach((k, i) => nav('p1' + k, 14.1 + i * 3.1, H.SE2, 6.6, { r: 1.1, spread: 0.5, go: live(P1[i]) }, i > 1 ? ['tb'] : i ? ['ta', 'tb'] : ['ta']));
    ['a', 'b'].forEach((k, i) => { nav('t' + k, 13.4 + i * 7.6, H.T1, 2, { r: 1.5, spread: 0.4 }, ['p2' + k]); nav('p2' + k, 14.9 + i * 4.6, H.T1, -5.2, { r: 1.2, spread: 0.6, go: live(P2[i]) }, ['ne2']); });
    nav('pl0', 24, LOW.E2, 8, { r: 2 }); nav('pl1', 23.6, LOW.E2, 2.7, { spread: 0.3, r: 1.2 }); nav('pl2', 20.4, H.T1, 0.6, { r: 1.4, spread: 0.4 }, ['p2b']);
    nav('pm0', 11.2, LOW.E2, 8, { r: 1.6, spread: 0.5 }); nav('pm1', 11, LOW.E2, 2.7, { spread: 0.3, r: 1.2 }); nav('pm2', 14, H.T1, 0.6, { r: 1.4, spread: 0.4 }, ['p2a']);
    nav('pn0', 24, LOW.E2, -8, { r: 2 }, ['pl1']); nav('pn1', 11, LOW.E2, -8, { r: 1.6, spread: 0.5 }, ['pm1']);
    nav('ne2', 17, H.NE2, -9.6, { r: 2.4, spread: 2 }, ['ne3']);

    // ---------------------------------------------------------------- north 2: one more belt, then two cogs with a broom, 34.4 -> 38.2
    deck(N, 12.5, 22, -22, -12.4, H.NE2, { run: 'z' }); rail(N, 22, -7.4, 22, -22, H.NE2); rail(N, 22, -22, 12.8, -22, H.NE2); arrow(N, 17, H.NE2, -17, Math.PI / 2, 1.2); lantern(N, 21.2, H.NE2, -21.2); brace(N, 21, -13.4, H.NE2); brace(N, 13.4, -21, H.NE2);
    b.checkpoint(18.4, H.NE2, -17, 9.5, Math.PI / 2);
    const nb = beltway(N, [12.5, H.NE2, -17], [2.8, H.COG, -17], 8, 3, 0, 1.4); sacks.push(...stream({ paths: [lane(nb, -2.4), lane(nb, 0), lane(nb, 2.4)], order: [0, 2, 1], every: 1.5, speed: 3, q: nb.q, shape: sackShape })); brace(N, 8, -20, 35);
    cog(-1.9, H.COG, -17, 4.5, 0.6, 1); cog(-9, H.COG, -20.2, 3.1, -0.87, 0); beam(N, [-1.9, H.COG - 1, -17], [0, H.COG - 7, -7.8], 0.6); beam(N, [-9, H.COG - 1, -20.2], [-4, H.COG - 7, -7], 0.6);
    spinner(b, { at: [-1.9, H.COG, -17], len: 4, arms: 2, speed: -1.25, knock: 10, height: 0.6, color: 'tomato' });
    beltway(N, [11, LOW.N2, -17.8], [-13.4, LOW.N2, -17.8], 17.6, 2.6, 1); shaft(-12.4, -9.2, -26.4, -23.2, LOW.N2, H.NW2 + 0.3); flue(N, -13, -12.4, -26.8, -22.6, LOW.N2, H.NW2 - 0.9); grate(N, shafts[shafts.length - 1], LOW.N2); for (const x of [8, -4]) brace(N, x, -24, LOW.N2, 9);
    deck(N, -22, -12.5, -22, -12.4, H.NW2, { run: 'z' }); deck(N, -17.5, -12.4, -27, -22, H.NW2, { run: 'z' }); rail(N, -22, -12.6, -22, -22, H.NW2); rail(N, -22, -22, -17.6, -22, H.NW2); rail(N, -17.4, -27, -17.4, -22.4, H.NW2); arrow(N, -17, H.NW2, -15.6, Math.PI, 1.2); lantern(N, -21.2, H.NW2, -21.2); brace(N, -13.4, -21, H.NW2); brace(N, -21, -13.4, H.NW2);
    b.checkpoint(-17, H.NW2, -19.6, 9.5, Math.PI);
    nav('ne3', 14, H.NE2, -17, { r: 2.2 }); nav('nb1', 3.4, H.COG - 0.2, -17, { r: 2 }); nav('c1', -1.9, H.COG, -19.4, { r: 1.8 }); nav('c2', -7.2, H.COG, -20.4, { r: 1.5, spread: 0.5 }); nav('c3', -10.6, H.COG, -19, { act: 'jump', spread: 0.4 }, ['nw2']);
    nav('Nl1', 4, LOW.N2, -21, { spread: 2 }); nav('Nl2', -7, LOW.N2, -25, { spread: 0.6 }); nav('Nl3', -10.6, LOW.N2, -25.1, { spread: 0.4, r: 1.2 }); nav('Nl4', -14.6, H.NW2, -24.8, { spread: 0.5 }, ['nw2']);
    nav('nw2', -16.4, H.NW2, -16.8, { r: 2.4, spread: 1.5 }, ['qe']);

    // ---------------------------------------------------------------- west 2: flour sack bounce, 38.2 -> 41.8 -> 45.2
    nav('qe', -17, H.NW2, -13, { act: 'jump', spread: 4 }, ['q0', 'q1', 'q2']);
    for (const [i, x] of [-20.4, -17, -13.6].entries()) { sackPad(x, H.NW2 - 0.25, -10.5, 1.7, 17.4); sackPad(x, H.T2 - 0.25, 2.7, 1.7, 17); nav('q' + i, x, H.NW2, -10.5, { r: 1.1, spread: 0.3 }, ['T2']); }
    for (const [z, y] of [[-10.5, H.NW2], [2.7, H.T2]]) for (const k of [-1, 1]) { W.box(10.8, 0.4, 0.5, 'bark', { x: -17, y: y - 1.2, z: z + k, grain: 'x' }); beam(W, [-13 + k * 2, y - 1.3, z], [-9.4, y - 5.4, z * 0.6], 0.4); }
    flue(W, -22, -12.4, -6.8, -6.3, H.NW2 - 1.4, H.T2 - 0.9); flue(W, -22, -12.4, 6.8, 7.3, H.T2 - 1.4, H.SW2 - 0.9);
    deck(W, -22, -12.4, -6.8, 0.8, H.T2, { run: 'x' }); brace(W, -21, -5, H.T2); brace(W, -21, -1, H.T2); arrow(W, -17, H.T2, -5, Math.PI); const b4 = bag([-17, H.T2, -2.2], Math.PI, 2.6, 0.1); gantry(W, -17.2, -2.2, b4.y, 6, H.T2 - 0.6);
    nav('T2', -17, H.T2, -4.9, { r: 1.7, spread: 2, go: (t) => b4.clear(t + 0.35) }); nav('T2e', -17, H.T2, 0.3, { act: 'jump', spread: 4 }, ['r0', 'r1', 'r2']); [-20.4, -17, -13.6].forEach((x, i) => nav('r' + i, x, H.T2, 2.7, { r: 1.1, spread: 0.3 }, ['sw2']));
    beltway(W, [-17.8, LOW.W2, -11.6], [-17.8, LOW.W2, 7], 16.4, 2.6, 1); for (const [x, z] of [[-24, -8], [-24, 3]]) brace(W, x, z, LOW.W2, 9);
    shaft(-26, -22.6, 3.4, 6.8, LOW.W2, H.SW2 + 0.3); flue(W, -26.5, -22.1, 6.8, 7.4, LOW.W2, H.SW2 - 0.9); grate(W, shafts[shafts.length - 1], LOW.W2);
    nav('Wl1', -20, LOW.W2, -4, { spread: 2 }); nav('Wl2', -24.3, LOW.W2, 5.4, { spread: 0.4, r: 1.3 }); nav('Wl3', -24, H.SW2, 9, { spread: 0.5 }, ['sw2']);
    deck(W, -22, -12.4, 6.8, 22, H.SW2, { run: 'x' }); deck(W, -26.6, -22, 6.8, 11.2, H.SW2, { run: 'x' }); rail(W, -22, 11.4, -22, 22, H.SW2); rail(W, -22, 22, -12.6, 22, H.SW2); rail(W, -26.4, 7, -26.4, 11.2, H.SW2); lantern(W, -21.2, H.SW2, 21.2); brace(W, -21, 9, H.SW2); brace(W, -14, 19, H.SW2); arrow(W, -16, H.SW2, 17, -Math.PI / 2, 1.2);
    b.checkpoint(-18, H.SW2, 15.5, 11, -Math.PI / 2);

    // ---------------------------------------------------------------- south 3: rolling mill shafts, 45.2 -> 47.4
    const SHAFT = 1.95; for (const [x, y, k] of [[-7.1, H.SW2, 0], [7, H.ISLE, 1]] as const) for (const s of [-1, 1]) log(b, { at: [x, y - SHAFT, 17 + s * 2.05], r: SHAFT, len: 10, axis: 'x', speed: k ? 1.15 : s * -1.1, color: s > 0 ? 'oak' : 'honey' }); // first pair rolls you to the middle, second pair both roll you out
    for (const x of [-12.2, -2.1, 2, 12.1]) { const y = x < 0 ? H.SW2 : H.ISLE; S.box(0.5, 1.1, 8.6, 'bark', { x, y: y - SHAFT, z: 17, round: 0.1, grain: 'z' }); for (const s of [-1, 1]) S.cyl(0.6, 0.6, 0.7, 'steel', { x, y: y - SHAFT, z: 17 + s * 2.05, rz: Math.PI / 2, seg: 12, rough: 0.4 }); }
    deck(S, -1.9, 1.9, 12.8, 21.2, H.ISLE, { run: 'z' }); for (const z of [14, 20]) brace(S, 0, z, H.ISLE); for (const x of [-10, 10]) brace(S, x, 14, H.SW2 - 2, 8); arrow(S, 0, H.ISLE, 17, -Math.PI / 2);
    ropeNet(5.4, LOW.S3, 16.5, 36, 15); shaft(9.1, 12.4, 20.2, 23.6, LOW.S3, H.TOP + 0.3); flue(E, 12.4, 13, 19.8, 24.2, LOW.S3 - 0.4, H.TOP - 0.9); for (const [x, z] of [[-12, 22], [22, 22], [22, 10]]) brace(S, x, z, LOW.S3 + 0.6, 9);
    deck(E, 12.4, 22, 12.4, 22, H.TOP, { run: 'x' }); deck(E, 12.4, 17, 22, 24.4, H.TOP, { run: 'x' }); rail(E, 17.2, 22, 22, 22, H.TOP); rail(E, 22, 22, 22, 12.6, H.TOP); rail(E, 22, 12.5, 16.8, 12.5, H.TOP); rail(E, 12.6, 24.4, 17, 24.4, H.TOP); lantern(E, 21.2, H.TOP, 21.2); arrow(E, 15.2, H.TOP, 15.2, Math.PI / 4, 1.2); brace(E, 21, 14, H.TOP); brace(E, 14, 21, H.TOP);
    b.checkpoint(16.4, H.TOP, 16.4, 9, Math.PI / 4);
    nav('sw2', -14.8, H.SW2, 16.6, { r: 2.4, spread: 1.4 }); nav('ma', -7, H.SW2, 17, { spread: 1.2, r: 2 }); nav('ma2', -2.8, H.SW2, 17, { act: 'jump', spread: 1.6 }); nav('isle', 0, H.ISLE, 17, { spread: 2 }); nav('mb', 7, H.ISLE, 16.6, { spread: 1, r: 2 }); nav('mb2', 11.4, H.ISLE, 16.6, { act: 'jump', spread: 1.4 }, ['se3']);
    nav('S3a', -8, LOW.S3, 18, { r: 3 }); nav('S3b', 4, LOW.S3, 20, { r: 3 }); nav('S3c', 10.8, LOW.S3, 21.9, { r: 1.2, spread: 0.4 }); nav('S3d', 14.4, H.TOP, 21.6, { r: 1.6, spread: 0.6 }, ['se3']); nav('S3e', 19, LOW.S3, 18, { r: 3 }, ['S3c']);

    // ---------------------------------------------------------------- the last belt and the bell
    beltway(E, [13.4, H.TOP + 0.02, 13.4], [5.6, H.TOP + 0.3, 5.6], 7, 2.8, 0, 1.2); const DIAG = Math.PI / 4, b5 = bag([10, H.TOP + 0.1, 10], DIAG, 2.8, 0.45, 0.95);
    { const q = turn(Y, DIAG), side = X.clone().applyQuaternion(q), p = (s: number, y: number): P3 => [10 + side.x * s, y, 10 + side.z * s]; for (const s of [-1, 1]) { beam(E, p(s * 4.4, H.TOP - 3), p(s * 4.4, b5.y + 0.7), 0.6); } beam(E, p(-5, b5.y + 0.5), p(5, b5.y + 0.5), 0.7); beam(E, p(-4.4, H.TOP - 1.4), p(4.4, H.TOP - 1.4), 0.7); }
    b.cyl(8.4, 1.4, { hidden: true, x: 0, y: H.TOP - 0.4, z: 0 }); const T = new Sculpt(); T.cyl(8.4, 7.4, 1.8, 'bark', { y: H.TOP - 0.72, seg: 32, grain: 'ring' }).cyl(8.5, 8.5, 0.35, 'tomato', { y: H.TOP + 0.02, seg: 32 }).cyl(8.1, 8.1, 0.2, 'oak', { y: H.TOP + 0.21, seg: 32, grain: 'x' }).ring(5.6, 0.16, 'butter', { y: H.TOP + 0.32, seg: 36 }).ring(3.6, 0.16, 'tomato', { y: H.TOP + 0.32, seg: 30 });
    for (let i = 0; i < 24; i++) if (i % 2) T.box(1.9, 0.1, 0.9, 'cream', { x: Math.sin((i / 24) * TAU) * 7.1, y: H.TOP + 0.28, z: Math.cos((i / 24) * TAU) * 7.1, ry: (i / 24) * TAU });
    const BY = H.TOP + 11; for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU, x = Math.sin(a) * 6.9, z = Math.cos(a) * 6.9; b.cyl(0.6, 11, { hidden: true, x, y: H.TOP + 5.5, z }); T.box(1.1, 11, 1.1, i % 2 ? 'cream' : 'tomato', { x, y: H.TOP + 5.5, z, ry: a, round: 0.12, tint: (p, c) => { if (Math.floor((p.y + 6) / 1.4) % 2) c.set('#fff1d0'); }, crisp: true }); beam(T, [x, BY - 3, z], [x * 0.55, BY + 0.2, z * 0.55], 0.6); T.ball(0.7, 'butter', { x: x * 1.02, y: BY + 0.6, z: z * 1.02, glow: 0.6, seg: 10 }); }
    { const g = new CylinderGeometry(0.4, 9.4, 6.4, 8).toNonIndexed(); g.computeVertexNormals(); T.put(g, 'tomato', { y: BY + 3.6, ry: Math.PI / 8, tint: (p, c) => { if (Math.floor((p.y + 9) / 1.3) % 2) c.multiplyScalar(0.86); }, crisp: true }); T.put(new CylinderGeometry(9.7, 9.7, 0.55, 8), 'honey', { y: BY + 0.5, ry: Math.PI / 8 }).box(0.6, 0.6, 13, 'bark', { y: BY + 0.1 }).box(13, 0.6, 0.6, 'bark', { y: BY + 0.1 }); T.cyl(0.14, 0.14, 4, 'bark', { y: BY + 8, seg: 6 }).cyl(0.75, 0.04, 3, 'carrot', { y: BY + 9.6, x: 0.4, rz: -Math.PI / 2, seg: 10 }); for (let i = 0; i < 4; i++) T.leaf(1.4, 0.45, 0.7, 'leaf', { x: -1, y: BY + 9.6, rz: 1.2 + i * 0.25, ry: i * 0.6 }); }
    const bell = b.body(0, BY - 0.2, 0), BG = new Sculpt(); BG.lathe([[0, -0.6], [0.9, -0.8], [1.45, -1.6], [1.6, -3.2], [2.1, -4.4], [2.65, -5], [2.6, -5.25], [2.2, -5.1], [1.4, -3.4], [0, -2.6]], 'honey', { seg: 28, rough: 0.28, glow: 0.12 }).ring(2.35, 0.13, 'butter', { y: -4.6, seg: 28, rough: 0.3 }).ring(1.66, 0.1, 'butter', { y: -2.9, seg: 24, rough: 0.3 }).cyl(0.14, 0.14, 3, 'bark', { y: -3.6, seg: 6 }).ball(0.62, 'tomato', { y: -5.4, seg: 12 }).cyl(0.4, 0.4, 0.9, 'bark', { y: -0.3, seg: 8 }); bell.decor(BG.mesh());
    let ring = 0, rung = 0; b.onStep((t, dt) => { let n = 0; for (const c of b.world.characters) if (c.finished) n++; if (n > rung) { rung = n; ring = 1; } ring = Math.max(0.14, ring - dt * 0.35); bell.move(bell.pos, turn(X, Math.sin(t * 5.2) * 0.42 * ring), dt); });
    b.finishLine(0, H.TOP + 0.3, 0, 8.6, 8.6, 7);
    { for (const [a, c] of [[0, 1], [1, 2], [2, 3], [3, 0]]) { const f = (i: number): P3 => [Math.sin((i / 4) * TAU) * 6.9, BY - 2.4, Math.cos((i / 4) * TAU) * 6.9]; bunting(T, f(a), f(c), 1.2); } }
    { // finish arch over the end of the bridge, facing whoever is coming
      const A = new Sculpt(); for (const s of [-1, 1]) A.bands(0.42, 0, 7.4, 9, 'tomato', 'cream', { x: s * 4.3 }).ball(0.75, 'butter', { x: s * 4.3, y: 7.9, glow: 0.5, seg: 12 });
      A.box(9.4, 2, 0.45, 'tomato', { y: 6.6, round: 0.25 }).text('RING IT!', 1.15, 'cream', { y: 6.6, z: 0.26, glow: 0.25 }); for (let i = 0; i < 12; i++) for (const k of [0, 1]) A.box(0.72, 0.36, 0.3, (i + k) % 2 ? 'ink' : 'cream', { x: (i - 5.5) * 0.72, y: 5.42 - k * 0.36 });
      T.add(A, { x: 5.1, y: H.TOP + 0.3, z: 5.1, ry: Math.PI / 4 });
    }
    nav('se3', 14.4, H.TOP, 14.6, { r: 2.2, spread: 0.6, go: (t) => b5.clear(t + 0.6) }); nav('fb', 6, H.TOP, 6, { r: 2, spread: 0.6 }); nav('bell', 0, H.TOP, 0, { spread: 1.5 }, ['bell']);

    // On lap 2 nobody falls back into lap 1: past the low road you are out of the air and back at your checkpoint.
    const sink = [-9, -9, 0, 10, 17, 25.5, 28.5, 32, 37];
    b.onStep(() => { if (b.phase === 'play') for (const c of b.world.characters) if (c.active && !c.remote && c.pos.y < (sink[c.checkpoint] ?? -9)) { c.falls++; c.active = false; c.respawnT = 0.7; b.world.emit('fall', c, 1); } });

    // ---------------------------------------------------------------- shared art
    for (const [P, x, y, z, a] of [[S, 9, H.S1, 17, -Math.PI / 2], [N, 12.6, H.NE1, -17, Math.PI / 2], [N, -17, H.NW1, -12.6, Math.PI], [N, 12.6, H.NE2, -17, Math.PI / 2], [N, -17, H.NW2, -12.6, Math.PI]] as const) { const d = X.clone().applyQuaternion(turn(Y, a)); for (const s of [-1, 1]) { if (P === S) continue; P.box(0.3, 6.6, 0.3, 'cream', { x: x + d.x * 5.1 * s, y: y + 3.3, z: z + d.z * 5.1 * s, round: 0.05 }); } bunting(P, [x + d.x * 5.1, y + 6.5, z + d.z * 5.1], [x - d.x * 5.1, y + 6.5, z - d.z * 5.1], 0.8); }
    for (const P of [S, E, N, W, M, T]) { const m = P.mesh(); m.userData.keep = true; b.decor(m); }
    { const G = new Sculpt(); G.box(2.3, 1.05, 1.3, '#ecd5a4', { round: 0.4, seg: 2, rough: 0.95 }).box(0.24, 1.12, 1.36, 'tomato', { x: -0.62, round: 0.1 }).ball(0.3, '#ecd5a4', { x: 1.2, y: 0.2, seg: 8 }).cyl(0.42, 0.14, 0.4, '#e0c48c', { x: 1.45, y: 0.25, rz: -1.3, seg: 8 }).box(0.7, 0.05, 0.7, 'leaf', { x: 0.35, y: 0.54, ry: 0.78 }); skin(sacks, G.geo()); }
    { const G = new Sculpt(); G.cyl(0.11, 0.11, BAG - 0.9, 'cream', { y: -(BAG - 0.9) / 2, seg: 6, rough: 0.95 }).lathe([[0, -1.15], [0.7, -1], [1.12, -0.35], [1.08, 0.25], [0.7, 0.8], [0.26, 1.08], [0.44, 1.4], [0, 1.4]], '#d9b87a', { y: -BAG, seg: 16, rough: 0.95 }).ring(0.32, 0.12, 'tomato', { y: -BAG + 1.08, seg: 12 }).ring(1.13, 0.09, 'tomato', { y: -BAG - 0.1, seg: 20 }).box(0.9, 0.9, 0.12, 'carrot', { y: -BAG + 0.1, z: 1.02, rz: 0.3, rx: -0.1, round: 0.05 }); skin(bags, G.geo()); }
    { const G = new Sculpt(); G.lathe([[0, -0.8], [0.86, -0.78], [1, -0.55], [1.02, -0.3], [0.97, -0.08], [0.8, 0.02], [0, 0.03]], 'cream', { seg: 24, rough: 0.95 }).ring(1, 0.055, 'tomato', { y: -0.32, seg: 26 }).ring(0.55, 0.04, 'tomato', { y: 0.03, seg: 22 }); for (let i = 0; i < 4; i++) G.ball(0.13, 'tomato', { x: Math.sin((i / 4) * TAU + 0.78) * 1.02, y: -0.32, z: Math.cos((i / 4) * TAU + 0.78) * 1.02, seg: 6 }); G.ring(0.2, 0.05, 'butter', { y: 0.03, seg: 12 }); skin(pads, G.geo()); }
    slats(b, strips); dust(b, shafts);

    links.forEach(([n, to]) => (n.next = to.map((k) => { const i = names.get(k); if (i === undefined) throw new Error('nav: ' + k); return i; }))); b.path(nodes);
    b.flyover = [{ from: [27, 57, 27], look: [0, 51, 0] }, { from: [46, 42, 14], look: [6, 33, 0] }, { from: [26, 27, 47], look: [-2, 19, 12] }, { from: [6, 9, 74], look: [0, 6, 40] }];
  },
};

/** All moving belt slats in one instanced mesh. */
function slats(b: Level, strips: Strip[]) {
  const pitch = 1.35, list = strips.flatMap((s) => { const n = Math.floor(s.len / pitch); return Array.from({ length: n }, (_, i) => ({ s, i, n })); });
  const G = new Sculpt().box(1, 0.1, 0.3, 'white').geo(), im = new InstancedMesh(G, mat('white'), list.length), M = new Matrix4(), S = new Vector3(), p = new Vector3(), d = strips.map((s) => new Vector3(0, 0, -1).applyQuaternion(s.q)); im.receiveShadow = true; im.frustumCulled = false; b.decor(im);
  const tintC = [0, 1].map((k) => mat(k ? 'clay' : 'butter').color.clone());
  list.forEach(({ s }, k) => im.setColorAt(k, tintC[s.color]));
  const f = (t: number) => { list.forEach(({ s, i, n }, k) => { const u = 1 - frac((i + (t * s.speed) / pitch / 1) / n), l = u * s.len, e = Math.min(1, l * 2, (s.len - l) * 2); p.copy(s.at).addScaledVector(d[strips.indexOf(s)], l); p.y += 0.03; im.setMatrixAt(k, M.compose(p, s.q, S.set(s.w, Math.max(0.01, e), 1))); }); im.instanceMatrix.needsUpdate = true; };
  f(0); b.onFrame(f);
}

/** Flour puffs and a faint column for each updraught; a sputter at the grate warns before it blows. */
function dust(b: Level, shafts: Shaft[]) {
  const PER = 13, puffs = new InstancedMesh(new IcosahedronGeometry(1, 1), mat('white', { transparent: true, opacity: 0.72, roughness: 1, depthWrite: false }), shafts.length * PER);
  const cols = new InstancedMesh(new CylinderGeometry(1, 1, 1, 18, 1, true), mat('cream', { transparent: true, opacity: 0.2, roughness: 1, depthWrite: false, emissive: '#fff1d0', emissiveIntensity: 0.35 }), shafts.length), M = new Matrix4(), q = new Quaternion(), p = new Vector3(), S = new Vector3(), power = shafts.map(() => 1);
  for (const m of [puffs, cols]) { m.frustumCulled = false; b.decor(m); }
  const f = (t: number, dt: number) => {
    shafts.forEach((s, k) => {
      const on = s.on(t), soon = !on && s.on(t + 0.4); power[k] += ((on ? 1 : soon ? 0.3 : 0) - power[k]) * (1 - Math.exp(-dt * 11)); const h = s.y1 - s.y0 + 1.5, a = power[k];
      for (let i = 0; i < PER; i++) {
        const u = frac(t * (9 / h) * (0.8 + wob(i + k) * 0.4) + wob(i * 3 + k)), sw = t * 2 + i * 2.4, r = (0.22 + wob(i + 50) * 0.36) * a * Math.sin(Math.PI * Math.min(1, u * 1.1)) + 0.0001;
        p.set(s.x + Math.sin(sw) * s.w * 0.36, s.y0 + (on ? u : u * 0.25) * h, s.z + Math.cos(sw) * s.d * 0.36); puffs.setMatrixAt(k * PER + i, M.compose(p, q, S.setScalar(r)));
      }
      p.set(s.x, s.y0 + (h * smooth(a)) / 2, s.z); cols.setMatrixAt(k, M.compose(p, q, S.set(s.w * 0.47 * (0.6 + 0.4 * a), Math.max(0.01, h * smooth(a)), s.d * 0.47 * (0.6 + 0.4 * a))));
    });
    puffs.instanceMatrix.needsUpdate = cols.instanceMatrix.needsUpdate = true;
  };
  f(0, 1); b.onFrame(f);
}
export default level;
