import {
  BoxGeometry, BufferAttribute, type BufferGeometry, CapsuleGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, ExtrudeGeometry,
  Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, RingGeometry, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col, mat } from '../art/palette';
import { clamp, lerp, smooth, wrapAngle } from '../core/rng';
import { lot, pack2, syncAt, unpack2, type Body, type Level } from '../kit';
import type { Character } from '../physics/character';
import { SURFACES, type Collider } from '../physics/collider';
import type { LevelDef } from './types';

const TAU = Math.PI * 2, Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), DURATION = 85;
/** Each wave adds one thing: spin, tomatoes, fork, dressing, spoon, croutons, then the basket falls apart. */
const WAVES: [from: number, to: number, spin: number][] = [[0, 7, 0.22], [8, 15.8, -0.3], [16.8, 26, 0.36], [27, 35, -0.42], [36, 44.5, 0.47], [45.5, 53.5, -0.51]];
const LAST = 55;
const HUB_R = 2.3, HUB_H = 1.1, DISC_R = 3.2, EDGE = 14.8, RIM = 24, WATER = -7;

// --- painted geometry: colour lives in the vertices so a whole prop is one draw call
const VC = { vertexColors: true } as const;
function paint(g: BufferGeometry, color: string, m?: Matrix4): BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k);
  if (m) o.applyMatrix4(m);
  const c = new Color(col(color)), n = o.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  o.setAttribute('color', new BufferAttribute(a, 3)); return o;
}
const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
const join = (g: BufferGeometry[]) => mergeGeometries(g, false)!;
const prop = (g: BufferGeometry[], o = {}) => { const m = new Mesh(join(g), mat('white', { ...VC, ...o })); m.castShadow = m.receiveShadow = true; return m; };

/** Ring sector, top at y = 0, radial axis +z, with basket slots. */
function wedge(r0: number, r1: number, ang: number): BufferGeometry {
  const s = new Shape(), n = 5, a = ang / 2 - 0.045 / r1 * 1.4;
  for (let i = 0; i <= n; i++) { const t = lerp(-a, a, i / n); s[i ? 'lineTo' : 'moveTo'](Math.sin(t) * r1, -Math.cos(t) * r1); }
  for (let i = n; i >= 0; i--) { const t = lerp(-a, a, i / n); s.lineTo(Math.sin(t) * r0, -Math.cos(t) * r0); }
  const g = new ExtrudeGeometry(s, { depth: 0.66, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelOffset: -0.08, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -0.74, 0);
  const parts = [paint(g, 'white')], len = (r1 - r0) * 0.56, rm = (r0 + r1) / 2;
  for (const k of [-0.56, 0, 0.56]) parts.push(paint(new RoundedBoxGeometry(0.34, 0.05, len, 1, 0.02), '#5b6a4a', at(Math.sin(k * a) * rm, 0, Math.cos(k * a) * rm, 0, k * a)));
  return join(parts);
}
function lettuce(w: number, l: number, seed: number, rib = 'sprout', blade = 'leaf'): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 10, 10).rotateX(-Math.PI / 2), p = g.attributes.position, tint: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, v = p.getZ(i) + 0.5, half = Math.pow(Math.sin(Math.PI * clamp(v * 0.92 + 0.05, 0, 1)), 0.55) * w / 2;
    p.setXYZ(i, u * half, Math.sin(v * 21 + seed) * Math.sin(u * 5 + seed) * 0.13 * w * Math.abs(u) + u * u * 0.16 * w + v * v * 0.2 * l, (v - 0.5) * l); tint.push(Math.abs(u) < 0.15 ? 1 : 0);
  }
  const idx = g.index!.array; g.computeVertexNormals(); const o = paint(g, blade), c = new Color(col(rib)), a = o.attributes.color; for (let i = 0; i < a.count; i++) if (tint[idx[i]]) a.setXYZ(i, c.r, c.g, c.b); return o;
}
const cucumber = (r: number, m: Matrix4) => [
  paint(new CylinderGeometry(r, r, r * 0.28, 28), 'moss'), paint(new CylinderGeometry(r * 0.9, r * 0.9, r * 0.3, 28), '#dff0a8'),
  ...Array.from({ length: 8 }, (_, i) => paint(new SphereGeometry(r * 0.1, 6, 4), 'cream', at(Math.sin(i * TAU / 8) * r * 0.45, r * 0.13, Math.cos(i * TAU / 8) * r * 0.45, 0, i * TAU / 8, 0, 0.7, 0.5, 1.8))),
].map((g) => g.applyMatrix4(m));
const tomato = (r: number, m = new Matrix4()) => [
  paint(new SphereGeometry(r, 22, 14), 'tomato', at(0, 0, 0, 0, 0, 0, 1, 0.94, 1)), paint(new SphereGeometry(r * 0.2, 8, 6), 'butter', at(r * 0.5, r * 0.62, r * 0.42, 0, 0, 0, 1, 0.6, 1)),
  ...Array.from({ length: 5 }, (_, i) => paint(new BoxGeometry(r * 0.2, r * 0.07, r * 0.7), 'moss', at(Math.sin(i * TAU / 5) * r * 0.34, r * 0.92, Math.cos(i * TAU / 5) * r * 0.34, 0.35, i * TAU / 5))),
  paint(new CylinderGeometry(r * 0.07, r * 0.09, r * 0.36, 6), 'pine', at(0, r * 1.08, 0)),
].map((g) => g.applyMatrix4(m));
const crouton = (s: number, m = new Matrix4()) => [
  paint(new RoundedBoxGeometry(s, s, s, 2, s * 0.16), 'oak'), paint(new RoundedBoxGeometry(s * 1.02, s * 0.7, s * 0.7, 1, s * 0.1), 'butter'), paint(new RoundedBoxGeometry(s * 0.7, s * 0.7, s * 1.02, 1, s * 0.1), 'butter'),
  ...[[0.51, 0.2, 0.1], [0.51, -0.15, -0.2], [-0.51, 0.1, -0.1], [0.1, -0.2, 0.51], [-0.2, 0.15, -0.51], [0.15, 0.5, 0.2], [-0.2, 0.5, -0.15]].map((h) => paint(new SphereGeometry(s * 0.09, 6, 5), 'bark', at(h[0] * s, h[1] * s, h[2] * s))),
].map((g) => g.applyMatrix4(m));

/** Pool of vinaigrette: golden, glossy, flecked with herbs. */
const puddleGeo = () => join([
  paint(new CylinderGeometry(1.42, 1.6, 0.1, 24), 'honey'), paint(new CylinderGeometry(1.12, 1.2, 0.05, 22), '#ffcb58', at(0.08, 0.045, -0.05)), paint(new TorusGeometry(0.86, 0.05, 5, 14, 1.3), 'white', at(0, 0.07, 0, Math.PI / 2, 0, 0.5, 1, 1, 0.4)),
  ...Array.from({ length: 9 }, (_, i) => paint(new BoxGeometry(0.15, 0.04, 0.07), i % 3 ? 'moss' : 'leaf', at(Math.sin(i * 2.4) * (0.35 + i * 0.1), 0.075, Math.cos(i * 2.4) * (0.35 + i * 0.1), 0, i)))]);

/** ok: solid. warn: shaking. gone: fallen. */
interface Seg { c: Collider; state: 'ok' | 'warn' | 'gone'; t: number; tilt: number; /** ticks since kickoff at which it shook and fell */ shook: number; fell: number }
/** Something the recipe throws in. `aim` is packed; -1 until somebody has taken aim. */
interface Dish { at: number; kind: 'tomato' | 'bread' | 'pour'; T: number; no: number; aim: number }
interface Patch { a: number; r: number; age: number; on: boolean; c: Collider; lp: Vector3 }
interface Ring { body: Body; r0: number; r1: number; n: number; mul: number; ang: number; w: number; segs: Seg[]; patches: Patch[] }
interface Lob { body: Body; c: Collider; r: number; bread: boolean; mode: 'off' | 'fly' | 'roll' | 'rest'; p: Vector3; v: Vector3; q: Quaternion; hops: number; eta: number; mark: Vector3; t: number; ring: Ring | null; ra: number; rr: number }

const level: LevelDef = {
  id: 'salad', name: 'Salad Spinner', tagline: 'You are the salad. Hold on to your roots.', hint: 'Stay in the basket! Jump the fork, duck the spoon, run inward when it spins.',
  kind: 'survival', duration: DURATION, theme: 'salad',
  build(b: Level) {
    const rng = b.rng, rot = new Quaternion(), tmp = new Vector3(), zero = new Vector3();
    b.killY = WATER - 0.4;
    b.spawnRing(0, 0, 0, 9.1, 24);
    b.flyover = [
      { from: [-23, 16, 22], look: [2, -2, -2] }, { from: [-18, 5, 9], look: [2, 1, -4] }, { from: [-7, 5, 19], look: [2, 0, -3] }, { from: [0, 9, 19], look: [0, 0, 0] },
    ];
    let tau = 0, spin = 0;
    // Who gets a tomato is the only thing here that depends on players. Aim is taken LEAD ticks early, so the server's choice reaches everyone
    // before the throw; everything else follows from it. `wound` = how far the basket has turned at every tick, to play the past again.
    const LEAD = 42, DT = 1 / 60; let ticks = 0, total = 0, quiet = false; const wound = [0];
    const say: typeof b.world.emit = (...a) => { if (!quiet) b.world.emit(...a); };
    const enum Lot { Aim = 1, Throw, Fork, Spoon, Chase }

    // ---------------------------------------------------------------- floor
    const disc = b.body(); let discAng = 0;
    disc.cyl(DISC_R, 0.8, { y: -0.4, hidden: true }); disc.cyl(HUB_R, HUB_H, { y: HUB_H / 2, hidden: true, tag: 'hub' });
    disc.decor(prop([
      paint(new CylinderGeometry(DISC_R, DISC_R - 0.2, 0.8, 40), 'cream', at(0, -0.4, 0)), paint(new CylinderGeometry(HUB_R, HUB_R + 0.12, HUB_H - 0.06, 32), 'moss', at(0, HUB_H / 2 - 0.05, 0)),
      ...Array.from({ length: 14 }, (_, i) => paint(new RoundedBoxGeometry(0.22, HUB_H - 0.14, 0.1, 1, 0.04), 'leaf', at(Math.sin(i * TAU / 14) * (HUB_R + 0.05), HUB_H / 2 - 0.03, Math.cos(i * TAU / 14) * (HUB_R + 0.05), 0, i * TAU / 14))),
      paint(new CylinderGeometry(HUB_R - 0.14, HUB_R - 0.02, 0.1, 32), '#dff0a8', at(0, HUB_H - 0.05, 0)), paint(new TorusGeometry(HUB_R * 0.52, 0.09, 6, 28), 'sprout', at(0, HUB_H - 0.05, 0, Math.PI / 2, 0, 0, 1, 1, 0.8)),
      ...Array.from({ length: 9 }, (_, i) => paint(new SphereGeometry(0.17, 8, 5), 'cream', at(Math.sin(i * TAU / 9) * 0.78, HUB_H, Math.cos(i * TAU / 9) * 0.78, 0, i * TAU / 9, 0, 0.7, 0.25, 1.7))),
      // spindle and gear underneath
      paint(new CylinderGeometry(0.9, 1.3, 9, 18), 'cream', at(0, -5, 0)), paint(new CylinderGeometry(3, 3, 0.7, 24), 'mustard', at(0, -4.2, 0)),
      ...Array.from({ length: 12 }, (_, i) => paint(new RoundedBoxGeometry(0.7, 0.7, 0.8, 1, 0.12), 'mustard', at(Math.sin(i * TAU / 12) * 3.2, -4.2, Math.cos(i * TAU / 12) * 3.2, 0, i * TAU / 12))),
    ]));

    const makeRing = (r0: number, r1: number, n: number, mul: number, tints: [string, string]): Ring => {
      const body = b.body(), step = TAU / n, rm = (r0 + r1) / 2, d = r1 - r0, w = 2 * r1 * Math.tan(step / 2) * 1.02, segs: Seg[] = [], patches: Patch[] = [];
      for (let i = 0; i < n; i++) {
        const c = body.box(w, 0.8, d, { x: Math.sin(i * step) * rm, y: -0.4, z: Math.cos(i * step) * rm, ry: i * step, hidden: true, tag: 'floor', surface: { belt: new Vector3() } }).collider!;
        segs.push({ c, state: 'ok', t: 0, tilt: rng.range(-1, 1), shook: 1e9, fell: 1e9 });
      }
      for (let i = 0; i < 7; i++) {
        const c = body.cyl(1.5, 0.1, { hidden: true, tag: 'dressing', surface: { ...SURFACES.butter, belt: new Vector3() } }).collider!; c.enabled = false;
        patches.push({ a: 0, r: rm, age: 0, on: false, c, lp: body.parts[body.parts.length - 1].lp });
      }
      const ring: Ring = { body, r0, r1, n, mul, ang: 0, w: 0, segs, patches };
      // visuals: one instanced wedge per ring, so a single segment can shake, blush and fall
      const mesh = new InstancedMesh(wedge(r0 + 0.05, r1 - 0.05, step), mat('white', { ...VC, roughness: 0.55 }), n), pm = new InstancedMesh(puddleGeo(), mat('white', { ...VC, roughness: 0.14, metalness: 0.05 }), patches.length);
      const base = tints.map((c) => new Color(col(c))), hot = new Color(col('tomato')), cc = new Color(), m = new Matrix4(), e = new Euler(), s1 = new Vector3(1, 1, 1);
      mesh.castShadow = mesh.receiveShadow = pm.receiveShadow = true; mesh.frustumCulled = pm.frustumCulled = false; mesh.instanceMatrix.setUsage(DynamicDrawUsage); pm.instanceMatrix.setUsage(DynamicDrawUsage);
      const pose = (i: number, t: number) => {
        const s = segs[i], a = i * step; tmp.set(0, 0, 0); let tx = 0, tz = 0, k = 1; cc.copy(base[i % 2]);
        if (s.state === 'warn') { const g = clamp(s.t / WARN, 0, 1); tmp.set(Math.sin(t * 61 + i) * 0.05, -0.1 * g + Math.sin(t * 47) * 0.03, 0); tx = Math.sin(t * 53) * 0.006 * (1 + g); cc.lerp(hot, 0.45 + 0.45 * Math.sin(s.t * (9 + g * 12))); }
        else if (s.state === 'gone') { const f = Math.min(s.t, 2); tmp.set(0, -9 * f * f, 0); tx = f * 0.5; tz = f * 0.35 * s.tilt; cc.lerp(hot, 0.6); k = s.t > 1.15 ? 0 : 1; }
        // tilt about the segment's own middle, not the hub
        rot.setFromAxisAngle(Y, a); const q = new Quaternion().setFromEuler(e.set(tx, 0, tz)), mid = new Vector3(0, 0, rm); mid.sub(mid.clone().applyQuaternion(q)); tmp.add(mid).applyQuaternion(rot);
        mesh.setMatrixAt(i, m.compose(tmp, rot.multiply(q), s1.setScalar(k))); mesh.setColorAt(i, cc);
      };
      for (let i = 0; i < n; i++) pose(i, 0);
      for (let i = 0; i < patches.length; i++) pm.setMatrixAt(i, m.makeScale(0, 0, 0));
      body.decor(mesh); body.decor(pm);
      b.onFrame((t) => {
        let dirty = false; segs.forEach((s, i) => { if (s.state !== 'ok') { pose(i, t); dirty = true; } });
        if (dirty) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
        patches.forEach((p, i) => { const k = p.on ? smooth(p.age / 0.6) * smooth((PATCH_LIFE - p.age) / 0.7) : 0; pm.setMatrixAt(i, m.compose(tmp.copy(p.lp), rot.setFromAxisAngle(Y, i * 1.7), s1.set(k * (1 + 0.07 * Math.sin(t * 5 + i)), k, k * (1 + 0.07 * Math.cos(t * 4 + i))))); });
        pm.instanceMatrix.needsUpdate = true;
      });
      return ring;
    };
    const WARN = 1.7, PATCH_LIFE = 6.5;
    const rings = [
      makeRing(DISC_R + 0.1, 7.1, 12, 1.6, ['leaf', '#84cc4c']), makeRing(7.25, 11, 14, -1.2, ['cream', '#f6dfa4']), makeRing(11.15, EDGE, 16, 1, ['sprout', '#9ccf49']),
    ];
    /** which segment is under this point, if any */
    const angOf = (g: Ring, k: number) => (k >= ticks ? g.ang : wound[k] * g.mul);
    const segAt = (x: number, z: number, k = ticks): { ring: Ring; seg: Seg } | null => {
      const r = Math.hypot(x, z); for (const ring of rings) if (r >= ring.r0 - 0.1 && r <= ring.r1 + 0.1) { const i = Math.round(wrapAngle(Math.atan2(x, z) - angOf(ring, k)) / TAU * ring.n); return { ring, seg: ring.segs[(i + ring.n) % ring.n] }; } return null;
    };
    const floorAt = (x: number, z: number, k = ticks): number | null => { const r = Math.hypot(x, z); if (r < HUB_R + 0.1) return HUB_H; if (r < DISC_R + 0.1) return 0; const s = segAt(x, z, k); return s && s.seg.fell > k ? 0 : null; };

    const spinAt = (t: number) => {
      for (const [a, z, w] of WAVES) if (t < z) return t < a ? 0 : w * smooth((t - a) / 1.5) * smooth((z - t) / 1.3);
      if (t < LAST) return 0; const u = t - LAST, k = Math.floor(u / 8), f = u - k * 8; return (k % 2 ? -1 : 1) * Math.min(0.66, 0.5 + u * 0.005) * smooth(f / 1.3) * smooth((7.5 - f) / 1.2);
    };
    b.onStep((_t, dt) => {
      if (b.phase === 'play') { tau += dt; spin = spinAt(tau); } else spin *= Math.exp(-1.5 * dt);
      total += spin * dt; if (tau > 0) wound[++ticks] = total; discAng = total * -1.2; disc.move(zero, rot.setFromAxisAngle(Y, discAng), dt);
      for (const g of rings) {
        g.w = spin * g.mul; g.ang = total * g.mul;
        for (const p of g.patches) { const on = p.on && p.age > 0.65 && p.age < PATCH_LIFE; if (p.c.enabled !== on) p.c.enabled = on; }
        // the faster it turns, the harder it throws you outward
        const push = 0.78 * g.w * g.w;
        for (let i = 0; i < g.n; i++) { const s = g.segs[i], a = g.ang + (i / g.n) * TAU, f = push * (g.r0 + g.r1) / 2; s.c.surface.belt!.set(Math.sin(a) * f, 0, Math.cos(a) * f); if (s.state !== 'ok') s.t += dt; }
        for (const p of g.patches) if (p.on) { const a = g.ang + p.a, f = push * p.r; p.c.surface.belt!.set(Math.sin(a) * f, 0, Math.cos(a) * f); }
        g.body.move(zero, rot.setFromAxisAngle(Y, g.ang), dt);
      }
      for (const c of b.world.characters) if (c.active && c.prev.y >= WATER + 0.5 && c.pos.y < WATER + 0.5) b.world.emit('splash', c, 1);
    });

    // ---------------------------------------------------------------- segments drop away, outside in
    const queue = [...rng.shuffle(rings[2].segs), ...rng.shuffle(rings[1].segs), ...rng.shuffle(rings[0].segs)]; let nextDrop = LAST + 0.6;
    b.onStep(() => {
      if (b.phase === 'play' && tau > nextDrop && queue.length) {
        const s = queue.shift()!; s.state = 'warn'; s.t = 0; s.shook = ticks; b.world.emit('crumble', null, 0.5, s.c.pos);
        nextDrop = tau + (queue.length > 26 ? 0.68 : queue.length > 12 ? 0.52 : 0.4);
      }
      for (const g of rings) g.segs.forEach((s) => {
        if (s.state !== 'warn' || s.t < WARN) return;
        s.state = 'gone'; s.t = 0; s.fell = ticks; s.c.enabled = false; b.world.emit('crumble', null, 1, s.c.pos);
      });
    });

    // ---------------------------------------------------------------- lobbed veg
    const G = 14, TOMS = 10, lobs: Lob[] = [];
    for (let i = 0; i < TOMS + 4; i++) {
      const bread = i >= TOMS, r = bread ? 0.75 : 0.95, body = b.body(0, -20, 0);
      const c = (bread ? body.box(1.4, 1.4, 1.4, { hidden: true, knock: 10, knockUp: 5, tag: 'crouton' }) : body.sphere(r, { hidden: true, knock: 11.5, knockUp: 5, tag: 'tomato' })).collider!;
      body.decor(prop(bread ? crouton(1.45) : tomato(r), { roughness: bread ? 0.85 : 0.3 })); body.enabled = false;
      lobs.push({ body, c, r, bread, mode: 'off', p: new Vector3(), v: new Vector3(), q: new Quaternion(), hops: 0, eta: 0, mark: new Vector3(), t: 0, ring: null, ra: 0, rr: 0 });
    }
    /** Mostly at somebody. Angle and distance from the middle, packed so that all sides hold exactly the same number. */
    const aimAt = (d: Dish) => {
      const R = lot(b, Lot.Aim, d.no), live = b.world.characters.filter((c) => c.active), who = live.length && (d.kind === 'pour' || R.chance(0.7)) ? R.pick(live) : null; let a = R.range(-Math.PI, Math.PI), r = Math.sqrt(R()) * 13;
      if (who) { const w = d.kind === 'pour' ? 0.4 : 0.15; a = wrapAngle(Math.atan2(who.pos.x, who.pos.z) + R.range(-w, w)); r = clamp(Math.hypot(who.pos.x, who.pos.z) + R.range(-1, 1), 0, 13.5); }
      d.aim = pack2((a / Math.PI) * 14, r, 14);
    };
    const target = (d: Dish) => { const [a, r] = unpack2(d.aim, 14); return { a: (a / 14) * Math.PI, r: Math.max(0, r) }; };
    const lob = (d: Dish, k: number) => {
      const bread = d.kind === 'bread', l = bread ? lobs[TOMS + (d.no % 4)] : lobs[d.no % TOMS], T = d.T; if (l.mode !== 'off') return;
      const R = lot(b, Lot.Throw, d.no * 2 + (bread ? 1 : 0)), t = target(d), a = t.a; let r = t.r;
      if (floorAt(Math.sin(a) * r, Math.cos(a) * r, k) === null) r = R.range(0, 6);
      const tx = Math.sin(a) * r, tz = Math.cos(a) * r, y = (floorAt(tx, tz, k) ?? 0) + l.r, from = a + Math.PI + R.range(-1.9, 1.9);
      l.p.set(Math.sin(from) * RIM, -2, Math.cos(from) * RIM); l.mark.set(tx, y - l.r, tz); l.v.set((tx - l.p.x) / T, (y - l.p.y + 0.5 * G * T * T) / T, (tz - l.p.z) / T);
      l.mode = 'fly'; l.eta = T; l.hops = 0; l.t = 0; l.q.identity(); l.c.knock = bread ? 10 : 11.5; if (!quiet) { l.body.enabled = true; l.body.teleport(l.p, l.q); } say('fire', null, 1, l.p);
    };
    const ax = new Vector3();
    const land = (l: Lob, k: number) => {
      const rr = Math.hypot(l.p.x, l.p.z), sp = Math.hypot(l.v.x, l.v.z) || 1, go = l.bread ? 4.6 : 6.6 + Math.min(1, (k * DT) / DURATION) * 1.6; l.hops++;
      say('land', null, 8, l.p); l.v.x *= go / sp; l.v.z *= go / sp;
      if (!l.bread) { l.v.y = l.hops < 4 ? 5.5 / l.hops : 0; return; }
      if (l.hops > 3) { const s = segAt(l.p.x, l.p.z, k); l.mode = 'rest'; l.t = 0; l.c.knock = 0; l.ring = s?.ring ?? null; l.rr = rr; l.ra = Math.atan2(l.p.x, l.p.z) - (s ? angOf(s.ring, k) : wound[k] * -1.2); l.q.identity(); return; }
      l.v.y = [8.4, 6.6, 4.4][l.hops - 1]; l.eta = (2 * l.v.y) / G; l.mark.set(l.p.x + l.v.x * l.eta, 0, l.p.z + l.v.z * l.eta); if (floorAt(l.mark.x, l.mark.z, k) === null) l.eta = 0;
    };
    const stepLobs = (k: number, dt: number) => {
      for (const l of lobs) {
        if (l.mode === 'off') continue; l.t += dt; l.eta -= dt;
        if (l.mode === 'rest') { // a spent crouton is just cover until it crumbles
          const a = l.ra + (l.ring ? angOf(l.ring, k) : wound[k] * -1.2), x = Math.sin(a) * l.rr, z = Math.cos(a) * l.rr, f = floorAt(x, z, k);
          if (f === null) { l.mode = 'roll'; l.v.set(0, 0, 0); } else { l.p.set(x, f + 0.7, z); l.q.setFromAxisAngle(Y, a); if (l.t > 3) { l.mode = 'off'; say('crumble', null, 0.4, l.p); } continue; }
        }
        l.v.y -= G * dt; l.p.addScaledVector(l.v, dt);
        const r = Math.hypot(l.p.x, l.p.z), f = floorAt(l.p.x, l.p.z, k), vr = (l.p.x * l.v.x + l.p.z * l.v.z) / (r || 1);
        if (r < HUB_R + l.r && l.p.y < HUB_H + l.r * 0.6 && vr < 0) { l.v.x -= (2 * vr * l.p.x) / r; l.v.z -= (2 * vr * l.p.z) / r; }
        else if (f !== null && l.p.y < f + l.r && l.p.y > f - 0.6 && l.v.y <= 0) {
          l.p.y = f + l.r; if (l.mode === 'fly' || l.bread) { l.mode = 'roll'; land(l, k); } else if (l.v.y < -1.5 && l.hops < 4) land(l, k); else l.v.y = 0;
        }
        if (l.p.y < WATER - 1) { l.mode = 'off'; say('splash', null, 0.7, l.p.setY(WATER)); continue; }
        const sp = Math.hypot(l.v.x, l.v.z); if (sp > 0.1) l.q.premultiply(rot.setFromAxisAngle(ax.set(l.v.z / sp, 0, -l.v.x / sp), (Math.min(sp, 8) * dt) / l.r));
      }
    };
    const showLobs = (dt: number) => { for (const l of lobs) if (l.mode === 'off') { if (l.body.enabled) l.body.enabled = false; } else if (l.body.enabled) l.body.move(l.p, l.q, dt); else { l.body.enabled = true; l.body.teleport(l.p, l.q); } };

    // ---------------------------------------------------------------- fork (jump it) and spoon (stay under it)
    const wood = 'oak', PARK = 0.88, UP = 1.16;
    const server = (y: number, visual: BufferGeometry[], shape: (s: Body) => void, start: number) => {
      const arm = b.body(Math.sin(start) * RIM, y, Math.cos(start) * RIM), post = b.body(); shape(arm); arm.decor(prop(visual, { roughness: 0.6 }));
      post.decor(prop([
        paint(new CylinderGeometry(0.5, 0.7, 5, 14), 'steel', at(0, -2.5, 0)), paint(new SphereGeometry(0.85, 16, 12), 'steel'), paint(new RoundedBoxGeometry(2.6, 1.5, 2.2, 2, 0.3), 'slate', at(0, -4.2, 0)),
        paint(new CylinderGeometry(0.35, 0.35, 2.4, 10), 'mustard', at(0, 0, 0, 0, 0, Math.PI / 2)),
      ]));
      const S = { calls: 0, bear: start, to: start, side: 1, s: PARK, pitch: UP, mode: 'up' as 'up' | 'lower' | 'sweep' | 'turn' | 'raise', m: 0, left: 0, dur: 4 };
      const p = new Vector3(), q = new Quaternion(), q2 = new Quaternion();
      b.onStep((t, dt) => {
        S.m += dt; let shake = 0;
        if (S.mode === 'up') { // glides round the rim standing up, which gives away where it comes from next
          const d = wrapAngle(S.to - S.bear), k = 1.3 * dt; S.bear += clamp(d, -k, k); S.s += clamp(S.side * PARK - S.s, -2 * dt, 2 * dt); S.pitch = UP + Math.sin(t * 0.9 + y) * 0.03;
          if (S.left > 0 && b.phase === 'play' && Math.abs(d) < 0.02 && Math.abs(S.s - S.side * PARK) < 0.02) { S.mode = 'lower'; S.m = 0; }
        } else if (S.mode === 'lower') { S.pitch = UP * (1 - smooth(S.m / 0.9)); if (S.m > 0.9) shake = Math.sin(t * 60) * 0.012; if (S.m > 1.4) { S.mode = 'sweep'; S.m = 0; b.world.emit('fire', null, 1, p); } }
        else if (S.mode === 'sweep') { const u = clamp(S.m / S.dur, 0, 1); S.s = S.side * PARK * (1 - 2 * lerp(u, smooth(u), 0.6)); if (u >= 1) { S.side = -S.side; S.left--; S.mode = S.left > 0 && b.phase === 'play' ? 'turn' : 'raise'; S.m = 0; } }
        else if (S.mode === 'turn') { shake = Math.sin(t * 60) * 0.012; if (S.m > 0.8) { S.mode = 'sweep'; S.m = 0; } }
        else { S.pitch = UP * smooth(S.m / 0.9); if (S.m > 0.9) { S.mode = 'up'; S.m = 0; S.left = 0; } }
        p.set(Math.sin(S.bear) * RIM, y, Math.cos(S.bear) * RIM);
        q.setFromAxisAngle(Y, S.bear + Math.PI + S.s + shake); post.move(p, q, dt); arm.move(p, q.multiply(q2.setFromAxisAngle(X, -S.pitch)), dt);
      });
      return Object.assign(S, { call: (sweeps: number, dur: number, bear?: number, side?: number): boolean => { if (S.left > 0 || S.mode !== 'up') return false; const R = lot(b, y < 1 ? Lot.Fork : Lot.Spoon, S.calls++); S.left = sweeps; S.dur = dur; S.side = side ?? (R.chance(0.5) ? 1 : -1); S.to = bear ?? S.bear + R.range(0.7, 1.7) * (R.chance(0.5) ? 1 : -1); return true; } });
    };
    const bands = (c1: string, z: number) => [0, 1, 2, 3].map((i) => paint(new CylinderGeometry(0.42, 0.42, 0.55, 16), i % 2 ? 'cream' : c1, at(0, 0, z + i * 0.55, Math.PI / 2)));
    const stick = (l: number, z: number) => paint(new CapsuleGeometry(0.34, l, 5, 14), wood, at(0, 0, z, Math.PI / 2));
    const fork = server(0.62, [
      stick(17.5, 6.2), paint(new SphereGeometry(0.62, 14, 10), 'tomato', at(0, 0, -2.8)), ...bands('tomato', 2), ...bands('tomato', 11),
      paint(new RoundedBoxGeometry(2.9, 0.5, 2.3, 3, 0.22), wood, at(0, 0, 16.4)), ...[-1.1, 0, 1.1].map((x) => paint(new RoundedBoxGeometry(0.62, 0.44, 3.8, 3, 0.2), wood, at(x, 0, 18.9))),
    ], (s) => { s.capsule(0.34, 15, { rx: Math.PI / 2, z: 8, hidden: true, knock: 13, knockUp: 6, tag: 'fork' }); s.box(2.9, 0.5, 5.4, { z: 18.05, hidden: true, knock: 13, knockUp: 6, tag: 'fork' }); }, -2.4);
    const spoon = server(2.25, [
      stick(23, 9), paint(new SphereGeometry(0.62, 14, 10), 'denim', at(0, 0, -2.8)), ...bands('denim', 2), ...bands('denim', 15),
      paint(new SphereGeometry(1, 24, 12, 0, TAU, Math.PI / 2, Math.PI / 2), wood, at(0, 0.2, 23.4, 0, 0, 0, 1.95, 0.55, 2.7)), paint(new SphereGeometry(1, 24, 10, 0, TAU, Math.PI / 2, Math.PI / 2).scale(-1, 1, 1), 'bark', at(0, 0.24, 23.4, 0, 0, 0, 1.7, 0.35, 2.4)),
      paint(new TorusGeometry(1, 0.075, 6, 28), 'honey', at(0, 0.2, 23.4, Math.PI / 2, 0, 0, 1.87, 2.6, 1.6)),
    ], (s) => { s.capsule(0.34, 20, { rx: Math.PI / 2, z: 10.5, hidden: true, knock: 12, knockUp: 5, tag: 'spoon' }); s.cyl(1.95, 0.6, { z: 23.4, hidden: true, knock: 12, knockUp: 5, tag: 'spoon' }); }, 0.75);

    // ---------------------------------------------------------------- dressing jug
    const jug = b.body(30, 14, 0), pour = { mode: 'idle' as 'idle' | 'aim' | 'pour', t: 0, pos: new Vector3(), ring: rings[1], r: 0, last: 9 };
    const SPOUT = 13;
    b.onStep((_t, dt) => {
      const P = pour, goal = tmp.copy(P.pos).setY(SPOUT); if (P.mode === 'idle') goal.set(P.pos.x * 2.4 + 6, SPOUT + 5, P.pos.z * 2.4 + 6);
      jug.move(goal.sub(jug.pos).multiplyScalar(1 - Math.exp(-5 * dt)).add(jug.pos), jug.quat, dt);
    });
    const stepPour = (k: number, dt: number) => {
      for (const g of rings) for (const p of g.patches) if (p.on) {
        p.age += dt; if (p.age > PATCH_LIFE + 0.1) { p.on = false; continue; }
        const near = p.a / TAU * g.n, lo = Math.floor(near), under = (i: number) => g.segs[((i % g.n) + g.n) % g.n]; if (under(lo).fell <= k && near - lo < 0.55 || under(lo + 1).fell <= k && near - lo > 0.45) p.on = false;
      }
      const P = pour; P.t += dt; if (P.mode === 'aim' && P.t > 1.2) { P.mode = 'pour'; P.t = 0; P.last = 99; }
      if (P.mode !== 'pour') return; if (P.t > 2.4 || b.phase !== 'play') { P.mode = 'idle'; return; }
      const a = wrapAngle(Math.atan2(P.pos.x, P.pos.z) - angOf(P.ring, k)), s = segAt(P.pos.x, P.pos.z, k);
      if (s && s.seg.shook > k && Math.abs(wrapAngle(a - P.last)) * P.r > 2.3) { const f = P.ring.patches.find((x) => !x.on); P.last = a; if (f) { f.on = true; f.age = 0; f.a = a; f.r = P.r; f.lp.set(Math.sin(a) * P.r, 0, Math.cos(a) * P.r); } }
    };
    const drizzle = (d: Dish, k: number) => {
      if (pour.mode !== 'idle') return; const ok = rings.filter((g) => g.segs.filter((s) => s.shook > k).length > g.n * 0.6); if (!ok.length) return;
      const { a } = target(d), g = lot(b, Lot.Throw, 9000 + d.no).pick(ok); pour.ring = g; pour.r = (g.r0 + g.r1) / 2; pour.pos.set(Math.sin(a) * pour.r, 0, Math.cos(a) * pour.r); pour.mode = 'aim'; pour.t = 0;
    };

    // ---------------------------------------------------------------- the recipe
    const course = (t: number) => { const k = WAVES.findIndex(([a, z]) => t >= a && t < z), last = t >= LAST; if (k < 0 && !last) return null; const [a, z] = last ? [LAST, 1e9] : WAVES[k]; return { a, z, last, w: last ? 6 : k, u: t - LAST, open: t > a + 0.2 && t < z - 2.6 }; };
    const menu: Dish[] = [];
    { let tTom = 0, tCrou = 0, tDress = 0, toms = 0, breads = 0, pours = 0;
      for (let k = 1; k <= (DURATION + 1) * 60; k++) {
        const t = k * DT, c = course(t); if (!c || !c.open) continue; const { w, u, last } = c;
        if (w >= 1 && t > tTom) { menu.push({ at: k, kind: 'tomato', T: last ? 1.8 : 2.1, no: toms++, aim: -1 }); tTom = t + (last ? Math.max(0.5, 1 - u * 0.02) : [0, 0.5, 0.85, 0.8, 0.85, 1.1][w]); }
        if (w >= 3 && t > tDress) { menu.push({ at: k, kind: 'pour', T: 0, no: pours++, aim: -1 }); tDress = t + (w === 3 ? 3.2 : 4.2); }
        if (w >= 5 && t > tCrou) { menu.push({ at: k, kind: 'bread', T: 2.1, no: breads++, aim: -1 }); tCrou = t + (w === 5 ? 1 : 2); }
      } }
    let aimed = 0, served = 0;
    const serve = (k: number, dt: number) => { stepLobs(k, dt); stepPour(k, dt); while (served < menu.length && menu[served].at <= k) { const d = menu[served++]; if (d.aim < 0) aimAt(d); if (d.kind === 'pour') drizzle(d, k); else lob(d, k); } };
    let tFork = 0, tSpoon = 0;
    b.onStep((_t, dt) => {
      if (b.phase === 'play') while (aimed < menu.length && menu[aimed].at <= ticks + LEAD) { if (menu[aimed].aim < 0) aimAt(menu[aimed]); aimed++; }
      if (b.phase === 'play') serve(ticks, dt); else { stepLobs(ticks, dt); stepPour(ticks, dt); } showLobs(dt);
      const c = b.phase === 'play' ? course(tau) : null; if (!c) return; const { a, z, last, w, u } = c;
      if (w >= 2 && tau > a + 0.1 && tau > tFork && (last || tau < a + 3) && fork.call(2, last ? Math.max(2.4, 2.8 - u * 0.02) : 3.4 - w * 0.12)) tFork = last ? tau + 3 : z;
      if (w >= 4 && tau > a + (last ? 3 : 0.15) && tau > tSpoon && (last || tau < a + 3)) {
        // either from the far side, or a good second behind the fork: a clean hop is safe, a long flutter meets the spoon
        const R = lot(b, Lot.Chase, spoon.calls), chase = !last && fork.left > 0 && fork.mode === 'up' && R.chance(0.5);
        if (chase ? spoon.call(2, fork.dur, fork.to + fork.side * 0.62, fork.side) : spoon.call(last ? 1 : 2, last ? 2.8 : 3.3, fork.to + Math.PI + R.range(-0.5, 0.5))) tSpoon = last ? tau + 4 : z;
      }
    });
    // --- online: the last aims taken. One that comes too late (a lag spike, somebody joining halfway) means playing the last stretch again.
    const KEEP = 24;
    syncAt(b, () => [aimed, ...Array.from({ length: KEEP }, (_, i) => menu[aimed - 1 - i]?.aim ?? -1)], (a) => {
      let late = false;
      for (let i = 0; i < KEEP; i++) { const d = menu[a[0] - 1 - i], v = a[i + 1]; if (!d || v < 0 || d.aim === v) continue; d.aim = v; if (d.at <= ticks) late = true; }
      if (!late || b.phase !== 'play') return;
      quiet = true; const from = Math.max(1, ticks - 1500); for (const l of lobs) l.mode = 'off'; for (const g of rings) for (const p of g.patches) p.on = false; pour.mode = 'idle'; pour.t = 0;
      served = 0; while (served < menu.length && menu[served].at < from) served++; for (let k = from; k <= ticks; k++) serve(k, DT);
      quiet = false; for (const l of lobs) { l.body.enabled = l.mode !== 'off'; if (l.mode !== 'off') l.body.teleport(l.p, l.q); }
    });

    // ---------------------------------------------------------------- what bots know
    const bad = (x: number, z: number) => { const s = segAt(x, z); return !!s && s.seg.state !== 'ok'; };
    b.arena = {
      center: new Vector3(0, 0, 0), radius: 13,
      goals: (c) => {
        const th = Math.atan2(c.pos.x, c.pos.z), out: Vector3[] = [], like = 5 + ((c.id * 0.618) % 1) * 5.5;
        const ask = (r: number, a: number) => {
          const x = Math.sin(a) * r, z = Math.cos(a) * r; if (floorAt(x, z) === null || bad(x, z)) return;
          for (const l of lobs) if (l.mode === 'fly' && Math.hypot(l.mark.x - x, l.mark.z - z) < 2.6) return;
          for (const g of rings) for (const p of g.patches) if (p.on && Math.hypot(Math.sin(g.ang + p.a) * p.r - x, Math.cos(g.ang + p.a) * p.r - z) < 2) return;
          out.push(new Vector3(x, 0, z));
        };
        for (const k of [0, -0.45, 0.45, -0.9, 0.9]) ask(like, th + k); if (out.length < 3) for (const k of [0, -0.6, 0.6, -1.2, 1.2, Math.PI]) ask(5.2, th + k);
        if (out.length < 2) for (const k of [0, 2, 4]) ask(HUB_R + 0.5, th + k); if (!out.length) out.push(new Vector3(Math.sin(th) * 1.2, HUB_H, Math.cos(th) * 1.2)); return out;
      },
      dangers: (c) => {
        const out: { x: number; z: number; r: number }[] = [], near = (x: number, z: number, r: number) => { if (Math.hypot(x - c.pos.x, z - c.pos.z) < r + 4) out.push({ x, z, r }); };
        for (const l of lobs) if (l.mode === 'fly') { if (l.eta < 1.4) near(l.mark.x, l.mark.z, 1.5); } else if (l.mode === 'roll') { near(l.p.x + l.v.x * 0.3, l.p.z + l.v.z * 0.3, 1.2); }
        for (const g of rings) for (const s of g.segs) if (s.state !== 'ok') near(s.c.pos.x, s.c.pos.z, 2);
        for (const g of rings) for (const p of g.patches) if (p.on) near(Math.sin(g.ang + p.a) * p.r, Math.cos(g.ang + p.a) * p.r, 1.2);
        return out.sort((p, q) => Math.hypot(p.x - c.pos.x, p.z - c.pos.z) - p.r - Math.hypot(q.x - c.pos.x, q.z - c.pos.z) + q.r);
      },
    };

    // ================================================================ dressing (cosmetic only)
    // markers: a dark shadow plus a closing ring wherever something is about to land
    const flat = (g: BufferGeometry) => g.rotateX(-Math.PI / 2), inst = (g: BufferGeometry, o: number, n: number) => { const m = new InstancedMesh(g, new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: o, depthWrite: false }), n); m.frustumCulled = false; m.instanceMatrix.setUsage(DynamicDrawUsage); for (let i = 0; i < n; i++) { m.setMatrixAt(i, new Matrix4().makeScale(0, 0, 0)); m.setColorAt(i, new Color('#fff')); } b.decor(m); return m; };
    const nM = lobs.length + 1, shade = inst(flat(new CircleGeometry(1, 28)), 0.42, nM), halo = inst(flat(new RingGeometry(0.84, 1, 36)), 0.95, nM);
    const mm = new Matrix4(), ms = new Vector3(), mp = new Vector3(), mq = new Quaternion(), ink = new Color(col('ink')), cT = new Color(col('tomato')), cB = new Color(col('carrot')), cH = new Color(col('mustard'));
    const setMark = (i: number, p: Vector3, near: number, r: number, c: Color) => { // near: 0 far away, 1 landing
      const s = r * (0.35 + 0.65 * near); shade.setMatrixAt(i, mm.compose(mp.set(p.x, p.y + 0.05, p.z), mq, ms.set(s, 1, s))); const h = r * (2.1 - 1.05 * near); halo.setMatrixAt(i, mm.compose(mp.setY(p.y + 0.07), mq, ms.set(h, 1, h))); shade.setColorAt(i, ink); halo.setColorAt(i, c);
    };
    const hide = (i: number) => { mm.makeScale(0, 0, 0); shade.setMatrixAt(i, mm); halo.setMatrixAt(i, mm); };
    const drops = new InstancedMesh(new SphereGeometry(0.11, 7, 5), mat('sky', { roughness: 0.1 }), 60), dr = Array.from({ length: 60 }, (_, i) => ({ a: i * 2.39996, r: 3.5 + ((i * 0.618) % 1) * 14, y: 0 })); drops.frustumCulled = false; b.decor(drops);

    // reach lines: dashes on the floor show how far the coming sweep reaches and which way it goes
    const DASH = 0.075;
    for (const [S, reach, hue] of [[fork, 20.9, 'tomato'], [spoon, 26.1, 'denim']] as const) {
      const half = Math.acos((RIM * RIM + reach * reach - EDGE * EDGE) / (2 * RIM * reach)) - DASH, g: BufferGeometry[] = [];
      for (let a = -half; a < half; a += DASH) g.push(new RingGeometry(reach - 0.42, reach, 3, 1, Math.PI / 2 + a, DASH * 0.62).rotateX(-Math.PI / 2).rotateY(Math.PI));
      const m = new Mesh(mergeGeometries(g, false)!, new MeshBasicMaterial({ color: col(hue), transparent: true, opacity: 0, depthWrite: false, side: DoubleSide })); m.userData.keep = true; m.renderOrder = 1; b.decor(m);
      b.onFrame((t, dt) => {
        const on = S.mode === 'lower' || S.mode === 'sweep' || S.mode === 'turn', k = m.material as MeshBasicMaterial; k.opacity += ((on ? 0.8 + 0.15 * Math.sin(t * 9) : 0) - k.opacity) * (1 - Math.exp(-8 * dt)); m.visible = k.opacity > 0.02;
        m.position.set(Math.sin(S.bear) * RIM, 0.08, Math.cos(S.bear) * RIM); m.rotation.y = S.bear + Math.PI - S.side * (((t * 0.16) % DASH) - DASH / 2);
      });
    }

    // jug: a farmhouse pitcher with a ribbon of dressing
    const jugMesh = prop([
      paint(new LatheGeometry([[0, 0], [1.7, 0], [2.2, 0.6], [2.3, 1.8], [1.7, 3.2], [1.4, 4], [1.75, 4.7], [1.6, 4.7], [1.25, 4], [0.1, 3.4]].map((p) => new Vector2(p[0], p[1])), 26), 'cream'), paint(new TorusGeometry(1.2, 0.24, 8, 18, Math.PI * 1.15), 'denim', at(2, 2.6, 0, 0, 0, -1.7)),
      paint(new CylinderGeometry(2.3, 2.36, 0.5, 26), 'denim', at(0, 1.5, 0)), paint(new CylinderGeometry(1.42, 1.5, 0.25, 24), 'honey', at(0, 4.25, 0)), paint(new RoundedBoxGeometry(1.2, 0.3, 1, 2, 0.12), 'cream', at(-1.8, 4.6, 0, 0, 0, -0.35)),
    ], { roughness: 0.35 }); jugMesh.userData.keep = true; jug.decor(jugMesh);
    const ribbon = new Mesh(new CylinderGeometry(0.2, 0.3, 1, 10, 6), mat('honey', { roughness: 0.15, metalness: 0.05 })); ribbon.userData.keep = true; jug.decor(ribbon); ribbon.visible = false;
    let tip = 0;
    b.onFrame((t, dt) => {
      lobs.forEach((l, i) => { if (l.eta > 0 && (l.mode === 'fly' || (l.mode === 'roll' && l.bread))) setMark(i, l.mark, 1 - clamp(l.eta / (l.mode === 'fly' ? 2.1 : 1.2), 0, 1), l.bread ? 1.15 : 1.05, l.bread ? cB : cT); else hide(i); });
      if (pour.mode === 'aim') setMark(nM - 1, pour.pos, clamp(pour.t / 1.2, 0, 1), 1.5, cH); else hide(nM - 1);
      for (const m of [shade, halo]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
      tip += ((pour.mode === 'idle' ? 0 : pour.mode === 'aim' ? 0.7 : 1.75) - tip) * (1 - Math.exp(-6 * dt)); jugMesh.rotation.z = tip; jugMesh.position.set(Math.sin(tip) * 4.4, -Math.cos(tip) * 4.4 + 0.6, 0);
      const fall = pour.mode === 'pour' ? Math.min(1, pour.t / 0.35) : 0; ribbon.visible = fall > 0; const len = SPOUT * fall; ribbon.scale.set(1 + 0.12 * Math.sin(t * 17), Math.max(0.01, len), 1 + 0.12 * Math.cos(t * 14)); ribbon.position.set(0, -len / 2, 0);
      // water beads run outward with the fling, so you can see how hard it pulls
      dr.forEach((d, i) => { const ring = d.r < 7.2 ? rings[0] : d.r < 11.1 ? rings[1] : rings[2], f = ring.w * ring.w * d.r; if (d.r < EDGE + 0.1) { d.a += ring.w * dt; d.r += f * 1.5 * dt; d.y = 0.06; } else { d.a += (spin * EDGE * EDGE) / (d.r * d.r) * dt; d.r += 6 * dt; d.y -= (d.r - EDGE) * 1.9 * dt; } if (d.y < WATER) { d.r = 3.6 + ((i * 0.37 + t) % 1) * 5; d.y = 0; } const k = 0.7 + (i % 5) * 0.16; drops.setMatrixAt(i, mm.compose(mp.set(Math.sin(d.a) * d.r, d.y, Math.cos(d.a) * d.r), mq, ms.set(k, k * 0.8, k)));
      }); drops.instanceMatrix.needsUpdate = true;
    });

    // bowl, water and the rest of the salad
    const bowl = new LatheGeometry([[0, -15.5], [9, -15.2], [16, -13], [21, -9], [23.4, -5.4], [23.9, -4.1], [24.5, -3.7], [25.1, -4], [25, -5], [22.4, -9.8], [17, -14.2], [9, -16.4], [0, -16.6]].map((p) => new Vector2(p[0], p[1])), 64);
    const shell = new Mesh(bowl, mat('#7cc7c4', { roughness: 0.22, side: DoubleSide })); shell.receiveShadow = true; b.decor(shell);
    const pool = new Group(); pool.userData.keep = true; b.decor(pool, 0, WATER, 0);
    const water = new Mesh(new CircleGeometry(22.2, 56).rotateX(-Math.PI / 2), mat('pond', { roughness: 0.12, transparent: true, opacity: 0.86 })); water.receiveShadow = true; pool.add(water);
    const floaters: BufferGeometry[] = [], ring2 = (i: number, n: number, r: number, off = 0): [number, number] => [Math.sin((i / n) * TAU + off) * r, Math.cos((i / n) * TAU + off) * r];
    for (let i = 0; i < 17; i++) { const [x, z] = ring2(i, 17, 17.5 + (i % 3) * 1.6), k = 4.5 + (i % 4); floaters.push(lettuce(k, k * 1.3, i * 2.1, 'sprout', ['leaf', 'moss', '#8fd04f'][i % 3]).applyMatrix4(at(x, 0.15, z, 0.1 * ((i % 3) - 1), i * 2.4, 0.1))); }
    for (let i = 0; i < 6; i++) { const [x, z] = ring2(i, 6, 18.6, 0.4); floaters.push(...cucumber(2.3 + (i % 2) * 0.6, at(x, 0.2, z, 0.25, i, 0.15))); }
    for (let i = 0; i < 5; i++) { const [x, z] = ring2(i, 5, 16.8, 0.9); floaters.push(...tomato(1.5, at(x, 0.35, z, 0.6 * i, i, 0.5))); }
    for (let i = 0; i < 4; i++) { const [x, z] = ring2(i, 4, 19.4, 0.15); floaters.push(paint(new TorusGeometry(1.7, 0.36, 8, 26), 'turnip', at(x, 0.2, z, Math.PI / 2 + 0.25, 0, i)), paint(new TorusGeometry(1.15, 0.2, 6, 22), 'white', at(x, 0.25, z, Math.PI / 2 + 0.25, 0, i))); }
    const float = prop(floaters, { side: DoubleSide }); pool.add(float);
    const trim: BufferGeometry[] = []; // big leaves hanging over the rim, clear of nothing because the servers glide above them
    for (let i = 0; i < 9; i++) { const [x, z] = ring2(i, 9, 24.4, 0.3 + (i % 2) * 0.12), k = 5.5 + (i % 3) * 1.2; trim.push(lettuce(k, k * 1.35, i * 3.3, 'sprout', ['moss', 'leaf', '#8fd04f'][i % 3]).applyMatrix4(at(x, -3.5, z, 0.5, (i / 9) * TAU + 0.3 + (i % 2) * 0.12, 0.1))); }
    b.decor(prop(trim, { side: DoubleSide }));
    // the crank turns with the basket and leads every change of direction by a beat
    const crank = b.body(26, -1.5, -19); crank.quat.setFromAxisAngle(Y, Math.atan2(-26, 19)); crank.node.quaternion.copy(crank.quat); crank.prevQuat.copy(crank.quat);
    const wheel = prop([
      paint(new CylinderGeometry(4.2, 4.2, 0.8, 32), 'carrot', at(0, 0, 0, Math.PI / 2)), paint(new CylinderGeometry(3.3, 3.3, 0.9, 32), 'cream', at(0, 0, 0, Math.PI / 2)), paint(new RoundedBoxGeometry(1.1, 7.4, 1.1, 2, 0.3), 'carrot'), paint(new CylinderGeometry(0.9, 0.9, 1.7, 18), 'mustard', at(0, 0, 0.1, Math.PI / 2)),
      paint(new CylinderGeometry(0.34, 0.34, 2.4, 10), 'steel', at(0, 3, 1.2, Math.PI / 2)), paint(new CapsuleGeometry(0.75, 1.2, 6, 14), 'tomato', at(0, 3, 2.6, Math.PI / 2)),
    ], { roughness: 0.45 }); wheel.userData.keep = true; crank.decor(wheel);
    crank.decor(prop([paint(new RoundedBoxGeometry(4.6, 13, 3, 3, 0.8), 'slate', at(0, -5, -2.1)), paint(new CylinderGeometry(1, 1, 2, 16), 'steel', at(0, 0, -0.8, Math.PI / 2))]));
    b.onFrame((t, dt) => { wheel.rotation.z += (b.phase === 'play' ? spinAt(tau + 0.7) * 6 : 0.0) * dt; pool.rotation.y -= spin * 0.35 * dt + 0.02 * dt; float.position.y = Math.sin(t * 1.1) * 0.12; });
  },
};
export default level;
