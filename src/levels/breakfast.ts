import {
  BoxGeometry, BufferAttribute, CapsuleGeometry, CircleGeometry, Color, CylinderGeometry, LatheGeometry,
  Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { col, mat } from '../art/palette';
import { clamp, lerp, smooth } from '../core/rng';
import { localOn, steady, type Body, type Level, type NavNode, type Prim, type PrimOpts } from '../kit';
import type { Character } from '../physics/character';
import type { LevelDef } from './types';

// --- paint: colour lives in vertex colours, so the whole table merges into a handful of draw calls
const MATTE = mat('white', { vertexColors: true, roughness: 0.78 });
const GLOSS = mat('white', { vertexColors: true, roughness: 0.26 });
const CHROME = mat('white', { vertexColors: true, roughness: 0.22, metalness: 0.35 });
type Tint = string | ((x: number, y: number, z: number) => string);
const _c = new Color();
function paint(m: Mesh, c: Tint) {
  const p = m.geometry.attributes.position, a = new Float32Array(p.count * 3);
  if (typeof c === 'string') _c.set(col(c));
  for (let i = 0; i < p.count; i++) { if (typeof c !== 'string') _c.set(col(c(p.getX(i), p.getY(i), p.getZ(i)))); _c.toArray(a, i * 3); }
  m.geometry.setAttribute('color', new BufferAttribute(a, 3)); return m;
}
type O = PrimOpts & { m?: MeshStandardMaterial };
const done = (p: Prim, c: Tint) => { if (p.mesh) paint(p.mesh, c); return p; };
const box = (B: Body, w: number, h: number, d: number, c: Tint, o: O = {}) => done(B.box(w, h, d, { ...o, mat: o.m ?? MATTE }), c);
const cyl = (B: Body, r: number, h: number, c: Tint, o: O = {}) => done(B.cyl(r, h, { ...o, mat: o.m ?? MATTE }), c);
const pill = (B: Body, r: number, len: number, c: Tint, o: O = {}) => done(B.capsule(r, len, { ...o, mat: o.m ?? MATTE }), c);
type D = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; m?: MeshStandardMaterial; cast?: boolean; s?: [number, number, number] };
function put(B: Body, m: Mesh, c: Tint, o: D) {
  m.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0); m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0); if (o.s) m.scale.set(...o.s);
  m.castShadow = o.cast !== false; m.receiveShadow = true; B.node.add(m); return paint(m, c);
}
const torus = (B: Body, R: number, r: number, c: Tint, o: D = {}, arc = Math.PI * 2) => put(B, new Mesh(new TorusGeometry(R, r, 8, Math.round(12 + R * 4), arc), o.m ?? MATTE), c, o);
/** profile = [radius, y] pairs from the bottom up */
const lathe = (B: Body, profile: [number, number][], c: Tint, o: D = {}, seg = 30) => put(B, new Mesh(new LatheGeometry(profile.map((p) => new Vector2(...p)), seg), o.m ?? GLOSS), c, o);
const ghostCyl = (B: Body, r0: number, r1: number, h: number, c: Tint, o: D = {}, seg = 24) => put(B, new Mesh(new CylinderGeometry(r0, r1, h, seg), o.m ?? MATTE), c, o);
const blob = (B: Body, r: number, c: Tint, o: D = {}) => put(B, new Mesh(new SphereGeometry(r, 14, 10), o.m ?? MATTE), c, o);
const G = { ghost: true } as const;

/** The tablecloth itself belongs to the environment (y about -13, gently folded); props sink in a little. */
const TABLE = -13.4, frac = (x: number) => x - Math.floor(x), Y = new Vector3(0, 1, 0);

/** Named nav nodes, compiled to indexes at the end. */
class Trail {
  names: string[] = []; nodes: (Omit<NavNode, 'next'> & { to: string[] })[] = [];
  add(name: string, x: number, y: number, z: number, to: string | string[], o: Omit<NavNode, 'x' | 'y' | 'z' | 'next'> = {}) { this.names.push(name); this.nodes.push({ x, y, z, ...o, to: typeof to === 'string' ? [to] : to }); }
  compile(): NavNode[] {
    return this.nodes.map(({ to, ...n }) => ({ ...n, next: to.map((k) => { const i = this.names.indexOf(k); if (i < 0) throw new Error('nav: no node ' + k); return i; }) }));
  }
}

/** Fling everybody standing over a pad, clearing the lip in front. */
function fling(b: Level, inside: (c: Character) => boolean, y: number, lift: number, v: [number, number, number]) {
  for (const c of b.world.characters) {
    if (!c.active || c.remote || c.pos.y < y - 1.2 || c.pos.y > y + 2 || c.vel.y > 14 || !inside(c)) continue;
    c.pos.y = Math.max(c.pos.y, y + lift); c.launch(b.world, v[1], v[0], v[2], 'launch');
  }
}
const glowMat = () => new MeshStandardMaterial({ color: '#7a2a12', emissive: '#ff5a14', emissiveIntensity: 0, roughness: 0.5 });
const charge01 = (f: number) => (f < 0.08 ? 1 - f / 0.08 : smooth((f - 0.12) / 0.88) ** 2);

/** Stand on the bread, wait for the glow, fly. Returns when a pop has just happened. */
function toaster(b: Level, x: number, z: number, enamel: string, period: number, phase: number, v: [number, number, number]) {
  const W = 4.5, L = 4.9, H = -TABLE, shell = b.body(x, 0, z), glow = glowMat();
  for (const s of [-1, 1]) {
    box(shell, 0.42, H, L, enamel, { x: s * (W / 2 - 0.21), y: -H / 2, m: GLOSS, round: 0.14 });
    shell.decor(new Mesh(new BoxGeometry(0.16, 0.06, L - 1.2), glow), s * (W / 2 - 0.22), 0.02, 0);
  }
  box(shell, W - 0.5, H, 0.4, enamel, { y: -H / 2, z: L / 2 - 0.2, m: GLOSS, round: 0.12 });
  box(shell, W, H + 0.6, 0.4, 'steel', { y: (0.6 - H) / 2, z: -L / 2 + 0.2, m: CHROME, round: 0.16 });
  box(shell, W - 1, 0.24, 0.2, 'cream', { ...G, y: -1.2, z: L / 2 + 0.05, m: GLOSS });
  shell.decor(new Mesh(new BoxGeometry(W - 1.2, 0.34, 0.12), glow), 0, 0.28, -L / 2 + 0.42);
  for (const s of [-1, 1]) for (const e of [-1, 1]) blob(shell, 0.5, 'ink', { x: s * 1.6, y: -H + 0.2, z: e * 1.8 });
  // heating coils down inside the slot
  shell.decor(new Mesh(new BoxGeometry(W - 1, 0.1, L - 1), glow), 0, -1.6, 0);

  const bread = b.body(x, 0, z), rest = new Vector3(x, 0, z), p = new Vector3();
  box(bread, W - 0.96, 0.62, L - 0.94, 'honey', { y: -0.31, round: 0.2 });
  box(bread, W - 1.3, 0.1, L - 1.3, 'cream', { ...G, y: -0.01, round: 0.04 });
  ghostCyl(bread, 0.75, 0.8, 0.12, 'butter', { y: 0.05 }, 4);
  const f = (t: number) => frac(t / period + phase); let prev = 1;
  b.onStep((t, dt) => {
    const k = f(t);
    if (k < prev && prev < 1 && t > dt * 1.5) { b.world.emit('pop', null, 1, rest); fling(b, (c) => Math.abs(c.pos.x - x) < W / 2 && Math.abs(c.pos.z - z) < L / 2, 0, 0.66, v); }
    prev = k; const e = k < 0.09 ? 0.55 * (1 - (k / 0.09) ** 2) : k > 0.45 ? -0.34 * smooth((k - 0.45) / 0.45) : 0;
    bread.move(p.copy(rest).setY(e), bread.quat, dt);
  });
  b.onFrame((t) => {
    const k = f(t), q = charge01(k); glow.emissiveIntensity = 0.12 + q * 3.4;
    if (k > 0.72) shell.node.position.x += Math.sin(t * 75) * 0.07 * (k - 0.72) / 0.28;
    if (k < 0.12) shell.node.scale.y = 1 + Math.sin((k / 0.12) * Math.PI) * 0.05; else shell.node.scale.y = 1;
  });
  return (t: number) => f(t) < 0.035;
}

/** Half of a giant hand mixer: a low bar to hop with looped wires above it. */
function whisk(b: Level, x: number, y: number, z: number, len: number, speed: number, phase: number) {
  const B = b.body(x, y, z), rot = new Quaternion();
  cyl(B, 0.55, 0.9, 'steel', { y: 0.45, m: CHROME }); ghostCyl(B, 0.2, 0.2, 9, 'steel', { y: 4.6, m: CHROME }, 10);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    pill(B, 0.26, len - 0.26, 'tomato', { x: s * len / 2, y: 0.52, rz: Math.PI / 2, knock: 10, knockUp: 6, tag: 'spinner', m: GLOSS });
    for (const [w, h] of [[len - 0.1, 5.6], [len * 0.62, 5]]) torus(B, 1, 0.045, 'steel', { x: 0, y: 0.55, s: [s * w, h, 1.6], m: CHROME }, Math.PI / 2);
  }
  let a = phase; b.onStep((_t, dt) => { a += speed * dt; B.move(B.pos, rot.setFromAxisAngle(Y, a), dt); });
  return B;
}

/** Sunny side up. The yolk is a dome, so brushing it from any side sends you up. */
function egg(b: Level, x: number, y: number, z: number, r: number, yolks: [number, number][], power: number, extra: [number, number, number][] = []) {
  const n = 7, a0 = b.rng.range(0, 6);
  const lobe = (lx: number, lz: number, lr: number) => {
    cyl(b.root, lr, 0.5, 'white', { x: x + lx, y: y - 0.25, z: z + lz, m: GLOSS, surface: { grip: 0.35 } });
    ghostCyl(b.root, lr + 0.16, lr + 0.02, 0.24, 'honey', { x: x + lx, y: y - 0.34, z: z + lz }, 28);
  };
  lobe(0, 0, r * 0.84); for (const e of extra) lobe(...e);
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2, lr = r * b.rng.range(0.34, 0.46); lobe(Math.sin(a) * (r - lr), Math.cos(a) * (r - lr), lr); }
  for (const [yx, yz] of yolks) {
    const R = 2.4, sink = 1.65, B = b.body(x + yx, y - sink, z + yz); let sq = 0;
    B.sphere(R, { hidden: true, surface: { bounce: power }, tag: 'bouncer' }).collider!.onTouch = (_c, nn) => { if (nn.y > 0.4) sq = 1; };
    const dome = new Mesh(new SphereGeometry(R, 26, 10, 0, Math.PI * 2, 0, Math.acos(sink / R) + 0.05), GLOSS); put(B, dome, (_x, py) => (py > R * 0.97 ? '#ffc64a' : 'mustard'), {});
    blob(B, 0.2, 'cream', { x: -0.62, y: R - 0.22, z: 0.5, s: [1.6, 0.4, 1], cast: false, m: GLOSS });
    b.onFrame((_t, dt) => { sq = Math.max(0, sq - dt * 2.4); const k = Math.sin(sq * 16) * sq * 0.16; B.node.scale.set(1 + k, 1 - k, 1 + k); });
  }
}

/** Top at y. Squashes when somebody lands. */
function trampoline(b: Level, x: number, y: number, z: number, r: number, power: number) {
  const B = b.body(x, y, z); let sq = 0;
  B.cyl(r, 0.7, { hidden: true, y: -0.35, surface: { bounce: power }, tag: 'bouncer' }).collider!.onTouch = (_c, n) => { if (n.y > 0.5) sq = 1; };
  b.onFrame((_t, dt) => { sq = Math.max(0, sq - dt * 2.6); const k = Math.sin(sq * 13) * sq * 0.3; B.node.scale.set(1 + k * 0.4, 1 - k, 1 + k * 0.4); });
  return B;
}
/** Corn flake: goes soggy and sinks to milk level while stood on. */
function flake(b: Level, x: number, y: number, z: number, r: number) {
  const B = b.body(x, y, z), pad = B.cyl(r, 0.34, { hidden: true, y: -0.17, tag: 'flake' }).collider!, p = new Vector3(), q = new Quaternion(), ax = new Vector3(0, 0, 1); let d = 0;
  b.onStep((t, dt) => {
    let n = 0; for (const c of b.world.characters) if (c.active && c.ground === pad) n++;
    d = n ? Math.max(-0.75, d - 0.5 * (1 + (n - 1) * 0.35) * dt) : Math.min(0, d + 1.2 * dt);
    B.move(p.set(x, y + d + Math.sin(t * 1.4 + x) * 0.05, z), q.setFromAxisAngle(ax, Math.sin(t + z) * 0.04), dt);
  });
  steady(b, 1, 0.75, () => d, (_i, e) => { d += e; }, () => localOn(b, pad));
  return B;
}

function chevron(B: Body, x: number, y: number, z: number, yaw: number, c = 'tomato', s = 1) {
  const q = new Quaternion().setFromAxisAngle(Y, yaw);
  for (const e of [-1, 1]) {
    const p = new Vector3(e * 0.62 * s, 0, 0).applyQuaternion(q);
    box(B, 1.9 * s, 0.06, 0.5 * s, c, { ...G, x: x + p.x, y: y + 0.03, z: z + p.z, ry: yaw - e * 0.72, round: 0, shadow: false });
  }
}
/** Cocktail sticks with an olive and a flag: marks a checkpoint. */
function flags(B: Body, x: number, y: number, z: number, w: number, yaw: number, c: string) {
  for (const e of [-1, 1]) {
    const px = x + Math.cos(yaw) * e * w / 2, pz = z - Math.sin(yaw) * e * w / 2;
    ghostCyl(B, 0.09, 0.09, 4.6, 'oak', { x: px, y: y + 2.3, z: pz }, 8); blob(B, 0.42, 'moss', { x: px, y: y + 4.7, z: pz, m: GLOSS }); blob(B, 0.16, 'tomato', { x: px, y: y + 5.1, z: pz, cast: false });
    box(B, 1.5, 0.9, 0.08, c, { ...G, x: px - Math.cos(yaw) * e * 0.8, y: y + 3.7, z: pz + Math.sin(yaw) * e * 0.8, ry: yaw, round: 0.03 });
  }
}

const level: LevelDef = {
  id: 'breakfast', name: 'Breakfast Blitz', tagline: 'The toaster is armed.', hint: 'Bounce, launch and slide to the syrup!',
  kind: 'race', duration: 130, theme: 'breakfast',
  build(b) {
    b.killY = -11.6;
    const R = b.root, nav = new Trail();

    // ================= 1. bread board and the toaster battery
    box(R, 20, 1, 19.6, 'oak', { x: 0, y: -0.5, z: 3.8, round: 0.4 });
    for (let i = -4; i <= 4; i++) box(R, 0.1, 0.05, 18.6, 'bark', { ...G, x: i * 2.2, y: 0.005, z: 3.8, round: 0, shadow: false });
    box(R, 5, 1, 6, 'oak', { ...G, x: 0, y: -0.5, z: 16, round: 0.45 }); torus(R, 1.1, 0.24, 'bark', { x: 0, y: 0, z: 17, rx: Math.PI / 2 });
    for (const [x, z] of [[-7, 0], [7, 0], [-7, 10], [7, 10]]) jar(R, x, TABLE, z, 2, 7.8, 'jam', 'gingham');
    b.spawnGrid(0, 0, 3, 8);
    chevron(R, 0, 0, -2.6, 0, 'tomato', 1.5); chevron(R, -6, 0, -2.6, 0, 'tomato', 1.2); chevron(R, 6, 0, -2.6, 0, 'tomato', 1.2);
    const TZ = -8.55, slots = [[-7.05, 'tomato', 0], [-2.35, 'butter', 0.5], [2.35, 'leaf', 0.25], [7.05, 'denim', 0.75]] as const;
    nav.add('go', 0, 0, -2.5, ['t0', 't1', 't2', 't3'], { spread: 6, r: 2.5 });
    slots.forEach(([x, c, ph], i) => {
      const popped = toaster(b, x, TZ, c, 2.8, ph, [-x * 0.22, 24, -15.5]);
      nav.add('t' + i, x, 0, TZ, 'land' + i, { r: 1.5, spread: 0.9, go: popped });
      nav.add('land' + i, x * 0.6, 0, -25.5, ['w0', 'w1', 'w2'], { r: 3, spread: 2 });
    });

    // ================= 2. landing tray, dinner plate, hand mixer
    box(R, 21, 0.8, 9.5, 'denim', { x: 0, y: -0.4, z: -24.75, round: 0.35, m: GLOSS });
    [[4, 'cream'], [2.9, 'tomato'], [1.8, 'cream'], [0.8, 'tomato']].forEach(([r, c], i) => { for (const x of [-5.4, 5.4]) ghostCyl(R, r as number, r as number, 0.04, c as string, { x, y: 0.02 + i * 0.022, z: -25, cast: false }, 36); });
    ghostCyl(R, 6, 4, 8.4, 'terracotta', { x: 0, y: -4.9, z: -25 });
    b.checkpoint(0, 0, -28.1, 16); flags(R, 0, 0, -27.2, 20, 0, 'mustard'); // far enough along to catch the longest toaster flights
    const PZ = -37.2;
    cyl(R, 8.9, 0.8, 'cream', { x: 0, y: -0.4, z: PZ, m: GLOSS });
    ghostCyl(R, 8.93, 8.93, 0.3, 'denim', { x: 0, y: -0.12, z: PZ, m: GLOSS }, 48); ghostCyl(R, 8, 8, 0.1, 'cream', { x: 0, y: 0.02, z: PZ, cast: false, m: GLOSS }, 48); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ghostCyl(R, 0.42, 0.42, 0.04, 'denim', { x: Math.sin(a) * 7.2, y: 0.075, z: PZ + Math.cos(a) * 7.2, cast: false, m: GLOSS }, 14); } ghostCyl(R, 5.2, 5.2, 0.04, 'sky', { x: 0, y: 0.07, z: PZ, cast: false, m: GLOSS }, 40); ghostCyl(R, 4.9, 4.9, 0.04, 'cream', { x: 0, y: 0.09, z: PZ, cast: false, m: GLOSS }, 40);
    lathe(R, [[5, TABLE], [4.4, TABLE + 1], [2, TABLE + 3], [2.2, -3], [8, -0.7]], 'denim', { x: 0, z: PZ });
    b.floor(0, -46.4, 2.2, 1.1, -0.05, { hidden: true, h: 0.6 }); // the slot between plate and middle pancakes
    const WZ = -38; whisk(b, -4.45, 0, WZ, 4.1, 2.3, 0); whisk(b, 4.45, 0, WZ, 4.1, -2.3, Math.PI / 2);
    mixer(R, 0, 9, WZ);
    nav.add('w0', -7, 0, -36, ['e0', 'e1'], { r: 2, spread: 0.6 }); nav.add('w1', 0, 0, -36, ['e0', 'e1', 'e2'], { r: 2, spread: 0.6 }); nav.add('w2', 7, 0, -36, ['e1', 'e2'], { r: 2, spread: 0.6 });

    // ================= 3. pancake trampolines, climbing
    const CX = [-5.5, 0, 5.5], stacks = [[-49.4, 0.9], [-57, 3.1], [-64.6, 5.3]];
    CX.forEach((x, i) => nav.add('e' + i, x * 0.85, 0, -45.2 + Math.abs(x) * 0.16, 'p0' + i, { act: 'jump', spread: 0.7 }));
    stacks.forEach(([z, y], row) => CX.forEach((x0, i) => {
      const x = x0 + (row === 1 ? (i - 1) * 0.9 : 0), r = i === 1 ? 2.65 : 2.4, pad = trampoline(b, x, y, z, r, 17.2);
      lathe(pad, [[0.01, -0.7], [r * 0.94, -0.7], [r, -0.55], [r, -0.16], [r * 0.95, -0.02], [r * 0.9, 0], [0.01, 0]], (px, py, pz) => (Math.hypot(px, pz) > r * 0.985 ? 'butter' : py > -0.1 ? '#d9924a' : '#e0a558'), { m: MATTE }, 34);
      ghostCyl(pad, 1.25, 1.35, 0.1, 'honey', { y: 0.05, m: GLOSS }, 16);
      box(pad, 0.95, 0.4, 0.95, 'cream', { ...G, y: 0.24, ry: 0.5 + i, m: GLOSS });
      let h = y - 0.72, k = 0;
      while (h > TABLE) { const rr = r - 0.12 + b.rng.range(-0.16, 0.12), ox = b.rng.range(-0.13, 0.13), oz = b.rng.range(-0.13, 0.13); cyl(R, rr, 0.66, k % 2 ? '#e0a558' : 'butter', { x: x + ox, y: h - 0.33, z: z + oz }); h -= 0.68; k++; }
      // plug the slot between touching stacks, with a bouncy lid
      if (row !== 1 && i < 2) b.box(1.8, y - 0.1 - TABLE, 2.7, { x: x + 2.75, y: (y - 0.1 + TABLE) / 2, z, hidden: true, surface: { bounce: 17.2 }, tag: 'bouncer' });
      nav.add(`p${row}${i}`, x, y, z, row < 2 ? `p${row + 1}${i}` : 'waffle', { r: 1.1, spread: 0.5 });
    }));

    // ================= 4. waffle on the cereal box, then fried eggs
    const TOP = 7.4, WAZ = -73;
    box(R, 17, 1.1, 6.6, 'honey', { x: 0, y: TOP - 0.55, z: WAZ, round: 0.3 });
    for (let i = 0; i <= 8; i++) box(R, 0.34, 0.16, 6.3, '#e8952a', { ...G, x: -8 + i * 2, y: TOP - 0.02, z: WAZ, round: 0.05, shadow: false });
    for (let i = 0; i <= 3; i++) box(R, 16.6, 0.16, 0.34, '#e8952a', { ...G, x: 0, y: TOP - 0.02, z: WAZ - 3 + i * 2, round: 0.05, shadow: false });
    cerealBox(R, 0, TABLE, WAZ, 15, TOP - 1.1 - TABLE, 5);
    b.checkpoint(0, TOP, -71.2, 13); flags(R, 0, TOP, -70.2, 16.2, 0, 'leaf'); chevron(R, 0, TOP + 0.07, -74, 0, 'jam', 1.2);
    nav.add('waffle', 0, TOP, -73, ['v0', 'v1'], { r: 3, spread: 4 });
    const EZ = -83, E2 = -96.6;
    egg(b, -4.6, TOP, EZ, 4.1, [[0, 0]], 21); egg(b, 4.6, TOP, EZ, 4.1, [[0, 0]], 21); egg(b, 0, TOP, E2, 5.7, [[-2.35, -0.3], [2.35, -0.3]], 21, [[-4.2, 2.6, 2.7], [4.2, 2.6, 2.7]]); // the two front lobes catch anyone who flies dead straight off a yolk
    eggCup(R, -4.6, EZ, TOP - 0.5, 3.1, 'tomato'); eggCup(R, 4.6, EZ, TOP - 0.5, 3.1, 'leaf'); eggCup(R, 0, E2, TOP - 0.5, 4.6, 'mustard');
    b.checkpoint(0, TOP, E2 + 4, 6); flags(R, 0, TOP - 0.3, E2 + 3, 9.6, 0, 'tomato');
    for (const i of [0, 1]) {
      const s = i ? 1 : -1;
      nav.add('v' + i, s * 3.6, TOP, -75.8, ['y' + i, 'y' + i, 'n' + i], { act: 'jump', spread: 1.5 });
      nav.add('y' + i, s * 4.5, TOP, EZ, 'egg2', { r: 0.9, spread: 0.3 });
      nav.add('n' + i, s * 2.3, TOP, EZ - 2.9, 'egg2', { act: 'flutter', spread: 0.4 });
      nav.add('yy' + i, s * 2.35, TOP, E2 - 0.3, 's' + (i ? 'R' : 'L'), { r: 0.9, spread: 0.3 });
    }
    nav.add('egg2', 0, TOP, E2 + 3.4, ['yy0', 'yy1', 'xL', 'xR'], { r: 1.8, spread: 1.6 });
    nav.add('xL', -1.5, TOP, E2 - 4.9, 'sL', { act: 'jump', spread: 0.8 }); nav.add('xR', 1.5, TOP, E2 - 4.9, 'sR', { act: 'jump', spread: 0.8 });

    // ================= 5. two-tier lazy Susan, tiers turning against each other
    const SZ = -112.9, SR = 8.7, deck = b.body(0, TOP, SZ), tier = b.body(0, TOP + 0.9, SZ), qa = new Quaternion(), qb = new Quaternion();
    cyl(deck, SR, 0.6, 'oak', { y: -0.3 }); torus(deck, SR - 0.12, 0.14, 'bark', { y: -0.05, rx: Math.PI / 2 }); ghostCyl(deck, 7.9, 7.9, 0.04, '#dda766', { y: 0.005 }, 44);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; box(deck, 0.24, 0.05, 3.3, 'bark', { ...G, x: Math.sin(a) * 6, y: 0.03, z: Math.cos(a) * 6, ry: a, round: 0, shadow: false }); }
    const FILL = ['jam', 'honey', 'moss', 'plum', 'carrot'], LID = ['gingham', 'denim', 'butter', 'leaf', 'radish'];
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; jar(deck, Math.sin(a) * 6.5, 0, Math.cos(a) * 6.5, 0.95, 2, FILL[i], LID[i], true); }
    cyl(tier, 4, 0.9, 'terracotta', { y: -0.45 }); ghostCyl(tier, 3.6, 3.6, 0.04, 'cream', { y: 0.005 }, 40); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ghostCyl(tier, 0.28, 0.28, 0.05, 'tomato', { x: Math.sin(a) * 2.9, y: 0.02, z: Math.cos(a) * 2.9 }, 12); }
    honeyPot(tier);
    b.onStep((t, dt) => { deck.move(deck.pos, qa.setFromAxisAngle(Y, t * 0.72), dt); tier.move(tier.pos, qb.setFromAxisAngle(Y, -t * 1.15), dt); });
    lathe(R, [[6, TABLE], [5.6, TABLE + 0.8], [1.6, TABLE + 3], [1.3, 0], [1.8, 5], [6, 6.7]], 'cream', { x: 0, z: SZ });
    nav.add('sL', -2.6, TOP, SZ + 7.2, ['aL', 'aL', 'iL'], { r: 2, spread: 1 }); nav.add('sR', 2.6, TOP, SZ + 7.2, ['aR', 'aR', 'iR'], { r: 2, spread: 1 });
    nav.add('aL', -6.3, TOP, SZ, ['o0', 'o1'], { r: 1.8, spread: 0.8 }); nav.add('aR', 6.3, TOP, SZ, ['o2', 'o1'], { r: 1.8, spread: 0.8 });
    nav.add('iL', -2.7, TOP + 0.9, SZ + 3.6, 'jL', { r: 2, spread: 0.4 }); nav.add('iR', 2.7, TOP + 0.9, SZ + 3.6, 'jR', { r: 2, spread: 0.4 });
    nav.add('jL', -2.7, TOP + 0.9, SZ - 1, ['o0', 'o1'], { r: 1.6, spread: 0.4 }); nav.add('jR', 2.7, TOP + 0.9, SZ - 1, ['o1', 'o2'], { r: 1.6, spread: 0.4 });
    // a tea infuser swings across the way out
    const ball = b.body(0, TOP + 10.6, SZ - SR - 0.5), swing = new Quaternion(), ZX = new Vector3(0, 0, 1), sway = (t: number) => Math.sin(t * 2.3) * 0.8;
    ghostCyl(ball, 0.07, 0.07, 8.4, 'steel', { y: -4.2, m: CHROME }, 6); ball.sphere(1.15, { hidden: true, y: -9.3, knock: 10, knockUp: 6, tag: 'pendulum' }); blob(ball, 1.12, 'steel', { y: -9.3, m: CHROME }); torus(ball, 1.14, 0.1, 'mustard', { y: -9.3, rx: Math.PI / 2, m: CHROME }); torus(ball, 0.22, 0.07, 'mustard', { y: -8, m: CHROME });
    for (let i = 0; i < 26; i++) { const y = 0.9 - (i / 25) * 1.8, a = i * 2.4, rr = Math.sqrt(1 - y * y) * 1.12; blob(ball, 0.1, 'ink', { x: Math.sin(a) * rr, y: -9.3 + y * 1.12, z: Math.cos(a) * rr }); }
    b.onStep((t, dt) => ball.move(ball.pos, swing.setFromAxisAngle(ZX, sway(t)), dt));
    for (const e of [-1, 1]) ghostCyl(R, 0.4, 0.55, TOP + 11 - TABLE, 'oak', { x: e * 12.5, y: (TOP + 11 + TABLE) / 2, z: SZ - SR - 0.5 }, 12); pill(R, 0.34, 25.6, 'oak', { ...G, x: 0, y: TOP + 10.9, z: SZ - SR - 0.5, rz: Math.PI / 2 });
    [-3.2, 0, 3.2].forEach((x, i) => nav.add('o' + i, x, TOP, SZ - 7.5, `c${i}0`, { act: 'jump', spread: 0.8, go: (t) => [0, 0.25, 0.5].every((u) => Math.abs(Math.sin(sway(t + u)) * 9.3 - x) > 2.3) }));

    // ================= 6. cereal bowl. Milk is slow, never fatal
    const BZ = -133.2, BR = 9.8, MILK = 4.95, RIM = 6.2, bowl: [number, number][] = [[4.5, TABLE], [4.2, TABLE + 1.4], [6.5, 0], [10, 3.6], [BR + 0.72, RIM - 0.2], [BR + 0.6, RIM], [BR + 0.2, RIM], [BR, RIM - 0.25], [9.4, 3.6], [6, 1]];
    lathe(R, bowl, (_x, y) => (y > RIM - 0.9 && y < RIM - 0.1 ? 'mustard' : 'denim'), { x: 0, z: BZ }, 48);
    for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; b.box(2.45, 3.4, 0.74, { hidden: true, x: Math.sin(a) * (BR + 0.37), y: RIM - 1.7, z: BZ + Math.cos(a) * (BR + 0.37), ry: a }); }
    const bed = b.cyl(BR + 0.3, 1, { hidden: true, x: 0, y: MILK - 0.42 - 0.5, z: BZ, surface: { speed: 0.48, jump: 0.98 }, tag: 'milk' });
    bed.collider!.onTouch = (c) => { if (c.airT > 0.1) b.world.emit('splash', c, 6); };
    const milk = new Mesh(new CircleGeometry(BR + 0.1, 44), GLOSS); put(R, milk, (px, py) => (Math.hypot(px, py) > BR - 1 ? '#f3e6cc' : '#fffaf0'), { x: 0, y: MILK, z: BZ, rx: -Math.PI / 2, cast: false });
    const lanes: [number, number][][] = [[[-4.6, 6.6], [-6, 2.1], [-5.4, -2.4], [-3.1, -5.7]], [[0, 6.6], [0.6, 2.7], [-0.6, -1.8], [0.4, -6.2]], [[4.6, 6.6], [6, 2.1], [5.4, -2.4], [3.6, -5.5]]];
    const LOOP = ['honey', 'carrot', 'beet', 'sprout'];
    lanes.forEach((lane, l) => lane.forEach(([x, dz], k) => {
      const z = BZ + dz, top = MILK + 0.55, to = k < 3 ? (l === 1 ? [`c${l}${k + 1}`, `c${k % 2 ? 0 : 2}${k + 1}`] : `c${l}${k + 1}`) : 'rim'; nav.add(`c${l}${k}`, x, top, z, to, { act: 'jump', r: 1.5, spread: 0.4 });
      if ((l + k) % 2) { // corn flake: soggy, sinks if you linger
        const f = flake(b, x, top, z, 1.9); lathe(f, [[0.01, -0.36], [1.5, -0.36], [1.9, -0.18], [1.84, -0.03], [1.55, 0], [0.01, -0.02]], (px, _y, pz) => (Math.hypot(px, pz) > 1.6 ? 'carrot' : 'honey'), { m: MATTE }, 13);
        for (let i = 0; i < 6; i++) blob(f, b.rng.range(0.2, 0.42), 'butter', { x: b.rng.range(-1.1, 1.1), y: 0, z: b.rng.range(-1.1, 1.1), s: [1, 0.3, 1] });
      } else {
        const h = b.body(x, top, z), p = new Vector3(), q = new Quaternion(), tilt = new Vector3(1, 0, 0), ph = b.rng.range(0, 6), c = LOOP[(l * 2 + k) % 4];
        h.cyl(1.8, 0.8, { hidden: true, y: -0.4 }); put(h, new Mesh(new TorusGeometry(1.2, 0.62, 12, 28), MATTE), c, { y: -0.52, rx: Math.PI / 2, s: [1, 1, 0.92] }); ghostCyl(h, 0.66, 0.66, 0.5, '#fffaf0', { y: -0.36 }, 16);
        for (let i = 0; i < 9; i++) { const a = i * 0.7 + ph; blob(h, 0.09, 'cream', { x: Math.sin(a) * 1.25, y: 0.03, z: Math.cos(a) * 1.25 }); }
        b.onStep((t, dt) => h.move(p.set(x + Math.sin(t * 0.8 + ph) * 0.45, top + Math.sin(t * 1.7 + ph) * 0.09, z + Math.cos(t * 0.6 + ph) * 0.3), q.setFromAxisAngle(tilt, Math.sin(t * 1.2 + ph) * 0.05), dt));
      }
    }));
    nav.add('rim', 0.5, RIM, BZ - BR - 0.2, 'mat', { r: 2.2, spread: 2 });

    // ================= 7. toast terrace, then the sausage tray climbing to the right
    const DZ = -148, UP = 9.9;
    box(R, 16, 1, 8.6, 'honey', { x: 0, y: RIM - 0.5, z: DZ, round: 0.35 }); box(R, 15.2, 0.1, 7.8, 'cream', { ...G, x: 0, y: RIM - 0.02, z: DZ, round: 0.04, shadow: false });
    lathe(R, [[5, TABLE], [4.6, TABLE + 6], [3, TABLE + 7], [3, 3], [3.4, 5.2]], 'moss', { x: 0, z: DZ - 0.5 });
    b.checkpoint(2, RIM, DZ, 7.4, -Math.PI / 2); flags(R, 2, RIM, DZ, 8.4, -Math.PI / 2, 'mustard'); chevron(R, 4.6, RIM + 0.05, DZ, -Math.PI / 2, 'jam', 1.4); chevron(R, -3.4, RIM + 0.05, DZ, -Math.PI / 2, 'jam', 1.2);
        const X0 = 8, X1 = 26.4, rise = UP - RIM, slope = Math.atan2(rise, X1 - X0);
    const ry = (x: number) => RIM + ((x - X0) / (X1 - X0)) * rise;
    const tray = b.ramp([X0, RIM, DZ], [X1, UP, DZ], 8.8, { mat: CHROME, h: 0.5 }); paint(tray.mesh!, 'steel');
    for (const s of [-1, 1]) { const e = b.ramp([X0, RIM + 1, DZ + s * 4.6], [X1, UP + 1, DZ + s * 4.6], 0.5, { mat: CHROME, h: 1.6, round: 0.2 }); paint(e.mesh!, 'steel'); }
    for (let i = 0; i < 8; i++) { const x = X0 + 1.2 + i * 2; box(R, 0.16, 0.05, 8, 'slate', { ...G, x, y: ry(x) + 0.01, z: DZ, rz: slope, round: 0, shadow: false }); }
    ghostCyl(R, 1.6, 2.4, 13, 'cream', { x: 14, y: TABLE + 6.5, z: DZ }); ghostCyl(R, 1.8, 2.6, 17, 'cream', { x: 22, y: TABLE + 8.5, z: DZ });
    box(R, 1.5, 0.06, 8.6, 'ink', { ...G, x: X0 - 0.7, y: RIM + 0.01, z: DZ, round: 0, shadow: false }); for (const e of [-1.5, 0.05]) box(R, 0.2, 0.16, 8.6, 'steel', { ...G, x: X0 + e, y: RIM, z: DZ, m: CHROME, round: 0.05 });
    const clear = sausages(b, { x0: X0, x1: X1 - 2.2, ry, slope, z: DZ, every: 1.9, speed: 4.8 });
    nav.add('mat', 1.6, RIM, DZ + 1.2, ['g0', 'g1'], { r: 2.2, spread: 2 });
    for (const i of [0, 1]) nav.add('g' + i, 4.6, RIM, DZ + (i ? 2.2 : -2.2), 'r' + i, { r: 1.4, spread: 1.2, go: (t) => clear(t, i, 4.6) });
    pan(R, X1 - 1, UP + 8.4, DZ);
    nav.add('r0', 13, ry(13), DZ - 2.2, 'q1', { r: 1.6, spread: 0.8 }); nav.add('r1', 13, ry(13), DZ + 2.2, 'q0', { r: 1.6, spread: 0.8 });
    nav.add('q0', 19, ry(19), DZ - 2.2, 'top', { r: 1.6, spread: 0.8 }); nav.add('q1', 19, ry(19), DZ + 2.2, 'top', { r: 1.6, spread: 0.8 });

    // ================= 8. butter slide. (s, w) = metres along the heading, metres to its right
    const CX2 = 34, CZ2 = -151.4, HX = -0.6, HZ = -0.8, YAW = Math.atan2(0.6, 0.8);
    const at = (s: number, w = 0): [number, number] => [CX2 + HX * s + 0.8 * w, CZ2 + HZ * s - 0.6 * w];
    box(R, 8, 0.8, 8.8, 'tomato', { x: 29.5, y: UP - 0.4, z: DZ, m: GLOSS }); cyl(R, 8.5, 0.8, 'cream', { x: CX2, y: UP - 0.4, z: CZ2, m: GLOSS });
    ghostCyl(R, 8.54, 8.54, 0.3, 'tomato', { x: CX2, y: UP - 0.12, z: CZ2, m: GLOSS }, 48); ghostCyl(R, 7.7, 7.7, 0.1, 'cream', { x: CX2, y: UP + 0.02, z: CZ2, cast: false, m: GLOSS }, 48);
    lathe(R, [[5, TABLE], [4, TABLE + 1], [1.6, TABLE + 4], [1.6, 6], [7.6, UP - 0.8]], 'tomato', { x: CX2, z: CZ2 });
    { const [x, z] = at(6.2); b.checkpoint(at(7.4)[0], UP, at(7.4)[1], 6, YAW); flags(R, x, UP, z, 11.6, YAW, 'leaf'); const [cx, cz] = at(4.4); chevron(R, cx, UP + 0.08, cz, YAW, 'carrot', 1.4); }
    { // butter knife, spinning on the big plate
      const K = b.body(CX2, UP, CZ2), spin = new Quaternion(); cyl(K, 0.8, 0.95, 'butter', { y: 0.47, m: GLOSS }); K.capsule(0.26, 6.2, { hidden: true, x: 0, y: 0.55, z: -3.4, rx: Math.PI / 2, knock: 10, knockUp: 6, tag: 'spinner' }); K.capsule(0.3, 3.2, { hidden: true, y: 0.55, z: 2.3, rx: Math.PI / 2, knock: 10, knockUp: 6, tag: 'spinner' });
      box(K, 0.42, 0.62, 6, 'steel', { ...G, y: 0.55, z: -3.5, m: CHROME, round: 0.18 }); blob(K, 0.42, 'steel', { y: 0.55, z: -6.4, s: [0.5, 0.74, 1.2], m: CHROME }); box(K, 0.34, 0.2, 4.6, 'butter', { ...G, y: 0.9, z: -3.9, m: GLOSS, round: 0.09 }); pill(K, 0.34, 3, 'jam', { ...G, y: 0.55, z: 2.4, rx: Math.PI / 2, m: GLOSS });
      b.onStep((t, dt) => K.move(K.pos, spin.setFromAxisAngle(Y, t * 1.5), dt));
    }
    const S0 = 7, S1 = 38, S2 = 41, LOW = 2.9, sy = (s: number) => (s < S1 ? lerp(UP, LOW, (s - S0) / (S1 - S0)) : LOW + (s - S1) * 0.12);
    const run = (s0: number, s1: number, w0: number, w1: number, c: Tint, o: O & { h?: number; up?: number } = {}) => {
      const u = o.up ?? 0, w = (w0 + w1) / 2, [ax, az] = at(s0, w), [bx, bz] = at(s1, w); const p = b.ramp([ax, sy(s0) + u, az], [bx, sy(s1) + u, bz], w1 - w0, { ...o, mat: o.m ?? GLOSS }); if (p.mesh) paint(p.mesh, c); return p;
    };
    const flow = (s0: number, s1: number, v: number) => { const [ax, az] = at(s0), [bx, bz] = at(s1); return new Vector3(bx - ax, sy(s1) - sy(s0), bz - az).setLength(v); };
    const butter = { grip: 0.2, speed: 1.1, belt: flow(S0, S1, 5.6) }, syrup = { grip: 1, speed: 0.55, jump: 0.8, belt: flow(S0, S1, 1.6) };
    run(S0 - 0.6, S1, -4, 4, 'butter', { surface: butter, tag: 'butter', round: 0.05 }); run(S1, S2, -6.2, 6.2, 'butter', { surface: { grip: 0.2, speed: 1.1, belt: flow(S1, S2, 5.6) }, tag: 'butter', round: 0.05 });
    for (const s of [-1, 1]) {
      run(S0 - 0.6, S1, s < 0 ? -6.2 : 4, s < 0 ? -4 : 6.2, '#a5500f', { surface: syrup, tag: 'jam', round: 0.05 });
      // the crust wall has a bite out of each side
      for (const [a, e] of s < 0 ? [[S0, 22], [30, S2]] : [[S0, 15], [23, S2]]) run(a, e, s < 0 ? -6.8 : 6.2, s < 0 ? -6.2 : 6.8, 'honey', { up: 0.9, h: 1.7, round: 0.25, m: MATTE });
    }
    for (let i = 0; i < 7; i++) { const s = 9.5 + i * 4.2, [x, z] = at(s, Math.sin(i * 2.1) * 2.4); chevron(R, x, sy(s) + 0.05, z, YAW, 'honey', 0.7); }
    const naners: [number, number][] = [[14.5, 0], [21, -3.1], [21, 3.1], [27.5, 0], [33.5, -2.9], [33.5, 2.9]];
    for (const [s, w] of naners) {
      const [x, z] = at(s, w), y = sy(s); cyl(R, 1.25, 1.5, 'cream', { x, y: y + 0.55, z, knock: 7, knockUp: 4.5, knockAlways: true, tag: 'bumper' });
      ghostCyl(R, 1.3, 1.3, 1.2, 'butter', { x, y: y + 0.5, z }, 26); ghostCyl(R, 0.62, 0.62, 0.03, 'honey', { x, y: y + 1.31, z, cast: false }, 16); for (let i = 0; i < 6; i++) blob(R, 0.09, 'soil', { x: x + Math.sin(i * 1.05) * 0.38, y: y + 1.32, z: z + Math.cos(i * 1.05) * 0.38, cast: false });
    }
    for (const s of [13, 23, 33]) { const [x, z] = at(s), h = sy(s) - 0.8 - TABLE; ghostCyl(R, 1.7, 2.6, h, 'oak', { x, y: TABLE + h / 2, z }); }
    nav.add('top', 30.5, UP, DZ - 0.8, 'lip', { r: 3, spread: 2.4 });
    const sn = (n: string, s: number, w: number, to: string | string[], o = {}) => { const [x, z] = at(s, w); nav.add(n, x, sy(s), z, to, o); };
    sn('lip', 6, 0, ['b0', 'b1'], { r: 2.2, spread: 2.5 }); sn('b0', 14.5, -2.7, 'b2', { r: 2.2, spread: 0.6 }); sn('b1', 14.5, 2.7, 'b2', { r: 2.2, spread: 0.6 }); sn('b2', 21, 0, ['b3', 'b4'], { r: 2.2, spread: 0.6 });
    sn('b3', 27.5, -2.7, 'b5', { r: 2.2, spread: 0.6 }); sn('b4', 27.5, 2.7, 'b5', { r: 2.2, spread: 0.6 }); sn('b5', 33.5, 0, 'kick', { r: 2.2, spread: 0.6 }); sn('kick', S2 - 0.6, 0, 'saucer', { act: 'jump', r: 2, spread: 2 });

    // ================= 9. spoon catapults through the doughnut into the syrup
    const LAST = 1.2, SC = 52, FV: [number, number] = [15, 27], per = 2.4, [sx, sz] = at(SC);
    cyl(R, 7.6, 0.8, 'turnip', { x: sx, y: LAST - 0.4, z: sz, m: GLOSS }); ghostCyl(R, 6.8, 6.8, 0.1, 'cream', { x: sx, y: LAST + 0.0, z: sz, cast: false, m: GLOSS }, 44); lathe(R, [[5.5, TABLE], [5, TABLE + 1], [2.4, TABLE + 3], [2.6, -3], [6.8, LAST - 0.8]], 'turnip', { x: sx, z: sz });
    { // landing mat, so rolling off the end of the slide always arrives
      const [mx, mz] = at(47); box(R, 14.4, 0.7, 7.2, 'turnip', { x: mx, y: LAST - 0.36, z: mz, ry: YAW, m: GLOSS, round: 0.3 }); const [ax, az] = at(45.6); chevron(R, ax, LAST + 0.02, az, YAW, 'plum', 1.2);
    }
    for (let i = -4; i <= 4; i++) { const a = i * 0.24, [x, z] = at(SC + Math.cos(a) * 7.3, Math.sin(a) * 7.3); box(R, 1.85, 0.8, 0.4, 'plum', { x, y: LAST + 0.35, z, ry: YAW - a, round: 0.15 }); }
    { const [x, z] = at(SC - 4); b.checkpoint(x, LAST, z, 7, YAW); flags(R, ...([at(SC - 3)[0], LAST, at(SC - 3)[1]] as [number, number, number]), 13, YAW, 'mustard'); }
    nav.add('saucer', ...([at(SC - 2)[0], LAST, at(SC - 2)[1]] as [number, number, number]), ['k0', 'k1', 'k2'], { r: 2.6, spread: 2 });
    [-4.2, 0, 4.2].forEach((w, i) => {
      const SP = i === 1 ? 56.4 : 55, popped = spoon(b, at(SP, w), LAST, YAW, per, i / 3, [HX * FV[0] - 0.8 * w * 1.1, FV[1], HZ * FV[0] + 0.6 * w * 1.1], ['tomato', 'mustard', 'leaf'][i]);
      const [x, z] = at(SP - 0.2, w); nav.add('k' + i, x, LAST, z, 'syrup', { r: 1.1, spread: 0.5, go: popped });
    });
    // the dish sits too high to jump to: the spoons are the only way in
    const FS = 74, [fx, fz] = at(FS), POOL = 4;
    lathe(R, [[5, TABLE], [4.6, TABLE + 1], [2.6, TABLE + 4], [3, -1], [8.4, 2.4], [9.4, POOL + 0.7], [9.1, POOL + 1], [8.8, POOL + 0.8], [8.6, POOL - 1]], (_x, y) => (y > POOL + 0.3 ? 'tomato' : 'cream'), { x: fx, z: fz }, 44);
    cyl(R, 8.9, 1, 'honey', { x: fx, y: POOL - 0.5, z: fz, m: GLOSS, surface: 'jam' });
    for (let i = 0; i < 6; i++) torus(R, 1.4 + i * 1.3, 0.07, 'mustard', { x: fx, y: POOL, z: fz, rx: Math.PI / 2, cast: false, m: GLOSS });
    b.finishLine(fx, POOL + 0.7, fz, 12, 12, 3); nav.add('syrup', fx, POOL, fz, 'end', { r: 1, spread: 3 }); nav.add('end', fx, POOL, fz, 'end', { r: 0.4, spread: 1 });
    doughnut(b, at, 63.6, 12.6, YAW);
    jug(R, ...at(FS + 8, 6), fx, fz, POOL);

    b.path(nav.compile());
    dressing(b);
    b.flyover = [
      { from: [at(88, 15)[0], 21, at(88, 15)[1]], look: [fx, 9, fz] },
      { from: [-6, 24, -178], look: [16, 4, -166] },
      { from: [27, 21, -124], look: [6, 6, -144] },
      { from: [19, 19, -88], look: [0, 7, -106] },
      { from: [-19, 17, -44], look: [0, 3, -62] },
      { from: [12, 11, -14], look: [0, 1, -27] },
      { from: [0, 6.5, 15], look: [0, 1, -8] },
    ];
  },
};

// ---------------------------------------------------------------- set pieces
/** Jam jar with a cloth-covered lid. y = its foot. */
function jar(B: Body, x: number, y: number, z: number, r: number, h: number, fill: string, lid: string, solid = false) {
  cyl(B, r, h, fill, { x, y: y + h / 2, z, m: GLOSS, ghost: !solid });
  ghostCyl(B, r * 1.03, r * 1.03, h * 0.42, 'cream', { x, y: y + h * 0.45, z, cast: false }, 26); ghostCyl(B, r * 0.32, r * 0.32, 0.02, fill, { x, y: y + h * 0.45, z: z + r * 1.04, rx: Math.PI / 2, cast: false }, 12);
  cyl(B, r * 1.08, h * 0.16, lid, { x, y: y + h * 1.06, z, ghost: !solid }); ghostCyl(B, r * 1.1, r * 1.34, h * 0.1, lid, { x, y: y + h * 0.96, z }, 11);
}
function honeyPot(B: Body) {
  B.cyl(1.35, 2.2, { hidden: true, y: 1.1 });
  lathe(B, [[0.9, 0], [1.35, 0.5], [1.4, 1.3], [1.05, 1.9], [1.2, 2.2], [0.9, 2.2]], 'honey', {}, 22); lathe(B, [[1.12, 1.85], [1.3, 2.1], [1.28, 2.3], [0.2, 2.35]], 'mustard', {}, 22);
  ghostCyl(B, 0.1, 0.1, 3.4, 'oak', { x: 0.5, y: 3.2, rz: -0.35 }, 8); for (let i = 0; i < 4; i++) ghostCyl(B, 0.34, 0.34, 0.13, 'oak', { x: 0.98 + i * 0.07, y: 4.5 + i * 0.19, rz: -0.35 }, 12);
}
function mixer(B: Body, x: number, y: number, z: number) {
  pill(B, 2.3, 8.5, 'cream', { ...G, x, y: y + 2.6, z: z + 0.6, rx: Math.PI / 2, m: GLOSS }); box(B, 11, 1.4, 3.2, 'tomato', { ...G, x, y: y + 0.9, z, round: 0.6, m: GLOSS });
  pill(B, 0.65, 6.4, 'tomato', { ...G, x, y: y + 7.4, z: z + 0.6, rx: Math.PI / 2, m: GLOSS }); for (const s of [-1, 1]) pill(B, 0.6, 2, 'tomato', { ...G, x, y: y + 5.8, z: z + 0.6 + s * 3.2, m: GLOSS });
  for (const s of [-1, 1]) ghostCyl(B, 0.8, 0.6, 1.2, 'steel', { x: x + s * 4.45, y: y + 0.1, z, m: CHROME }, 14);
  for (let i = 0; i < 4; i++) box(B, 0.3, 0.12, 1.6, 'steel', { ...G, x: x - 1.2 + i * 0.8, y: y + 4.95, z: z - 2, m: CHROME });
}
function cerealBox(B: Body, x: number, y: number, z: number, w: number, h: number, d: number) {
  const f = z + d / 2 + 0.04; box(B, w, h, d, 'carrot', { x, y: y + h / 2, z, round: 0.12 }); box(B, w - 1, h - 1, 0.1, 'butter', { ...G, x, y: y + h / 2, z: f, round: 0.04 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box(B, 0.5, 1.7, 0.1, 'carrot', { ...G, x: x + Math.sin(a) * 4.5, y: y + h - 5.6 + Math.cos(a) * 4.5, z: f + 0.06, rz: -a, round: 0.04, shadow: false }); }
  ghostCyl(B, 3.4, 3.4, 0.1, 'mustard', { x, y: y + h - 5.6, z: f + 0.08, rx: Math.PI / 2, cast: false }, 32);
  for (const s of [-1, 1]) blob(B, 0.34, 'ink', { x: x + s * 1.1, y: y + h - 5.1, z: f + 0.1, s: [1, 1.5, 0.4], cast: false }); torus(B, 1.2, 0.14, 'ink', { x, y: y + h - 6, z: f + 0.14, rz: Math.PI, cast: false }, Math.PI);
  for (let i = 0; i < 7; i++) torus(B, 0.62, 0.26, LOOPS[i % 4], { x: x - 6 + i * 2, y: y + 2.2 + (i % 2) * 1.1, z: f + 0.15, rx: 0.2, ry: 0.3 * (i % 3) });
}
const LOOPS = ['tomato', 'leaf', 'cream', 'beet'];
function eggCup(B: Body, x: number, z: number, top: number, r: number, c: string) {
  const h = top - TABLE; lathe(B, [[r * 0.95, 0], [r * 0.9, 0.5], [r * 0.3, 1.6], [r * 0.24, h * 0.55], [r * 0.6, h * 0.7], [r * 1.02, h * 0.86], [r * 0.98, h]], (_x, y) => (y > h * 0.84 ? 'cream' : c), { x, y: TABLE, z });
}

/** Bangers tumbling out of a tilted pan, two down one side, then two down the other: weave or hop. Returns "is the lower half of this lane free for a run starting now?" for the bots. */
function sausages(b: Level, o: { x0: number; x1: number; ry: (x: number) => number; slope: number; z: number; every: number; speed: number }) {
  const r = 0.46, len = 3.2, vx = o.speed * Math.cos(o.slope), drop = 0.62, roll = (o.x1 - o.x0 + 0.7) / vx, life = drop + roll + 0.5, n = Math.ceil(life / o.every) + 1, base = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), Z = new Vector3(0, 0, 1);
  const cy = (x: number) => o.ry(x) + r / Math.cos(o.slope), lane = (i: number) => Math.floor(i / 2) % 2;
  for (let k = 0; k < n; k++) {
    const B = b.body(o.x1, TABLE - 10, o.z), p = new Vector3(), q = new Quaternion(), hit = pill(B, r, len, 'clay', { q: base, knock: 8.5, knockUp: 5.5, tag: 'roller', m: GLOSS }).collider!;
    for (const e of [-1, 0, 1]) torus(B, r - 0.02, 0.06, 'soil', { z: e * 1.05, cast: false }); for (const e of [-1, 1]) blob(B, 0.13, 'soil', { z: e * (len / 2 + r) });
    let last = -1; B.enabled = false;
    b.onStep((t, dt) => {
      const s = t / o.every - k, cyc = Math.floor(s / n), age = (s - cyc * n) * o.every, idx = cyc * n + k;
      if (age > life || idx < 0) { if (B.enabled) B.enabled = false; last = -1; return; }
      const z = o.z + (lane(idx) ? 2.2 : -2.2), x = Math.min(o.x1, o.x1 - (age - drop) * vx);
      if (age < drop) p.set(x, cy(x) + 15 * (drop * drop - age * age), z);
      else if (age < drop + roll) p.set(x, cy(Math.max(x, o.x0)), z);
      else { const u = age - drop - roll; p.set(o.x0 - 0.7, cy(o.x0) - 15 * u * u, z); } // down the slot
      q.setFromAxisAngle(Z, ((Math.min(age, drop + roll) - drop) * vx) / r);
      if (last !== idx) { B.enabled = true; B.teleport(p, q); last = idx; b.world.emit('fire', null, 0.4, p); } else B.move(p, q, dt);
      hit.enabled = age < drop + roll - 0.3;
    });
  }
  return (t: number, side: number, from: number) => {
    for (let u = 0; u < (12 - from) / 7.6; u += 0.08) for (let i = Math.floor((t + u) / o.every); i >= 0; i--) {
      const age = t + u - i * o.every; if (age > drop + roll) break;
      if (lane(i) === side && Math.abs(Math.min(o.x1, o.x1 - (age - drop) * vx) - from - u * 7.6) < 1.5) return false;
    }
    return true;
  };
}
function pan(B: Body, x: number, y: number, z: number) {
  const o = { x, y, z, rz: 0.5 }; ghostCyl(B, 5, 4.3, 1.3, 'ink', { ...o, m: CHROME }, 36); ghostCyl(B, 4.7, 4.7, 0.1, 'slate', { ...o, x: x - 0.33, y: y + 0.62, cast: false }, 32);
  box(B, 11, 0.6, 1.3, 'bark', { ...G, x: x + 9.4, y: y + 5.1, z, rz: 0.5, round: 0.28 });
  for (let i = 0; i < 3; i++) pill(B, 0.6, 2.6, 'clay', { ...G, x: x - 1 + i * 1.5, y: y + 0.75 + i * 0.8, z: z - 1.4 + i * 1.3, rx: Math.PI / 2, m: GLOSS });
}

/** A spoon balanced on a cork. A sugar cube drops on the handle; whoever is in the bowl leaves. */
function spoon(b: Level, [x, z]: [number, number], y: number, yaw: number, period: number, phase: number, v: [number, number, number], c: string) {
  const B = b.body(x, y, z), cube = b.body(x, y, z), glow = glowMat(), at = new Vector3(x, y, z), qy = new Quaternion().setFromAxisAngle(Y, yaw), qx = new Quaternion(), q = new Quaternion(), X = new Vector3(1, 0, 0), p = new Vector3(), w = new Vector3(), piv = 3.1, end = 7.6, bend = 0.3, high = 0.34 + (end - 1.9) * Math.tan(bend), hinge = new Vector3(0, 0.6, -piv);
  // built with the bowl flat at the origin; the pivot is `piv` ahead and the handle rises out over the edge
  lathe(B, [[0.4, 0.07], [1.5, 0.08], [1.95, 0.24], [2.05, 0.32], [2, 0.38]], 'steel', { m: CHROME }, 28); ghostCyl(B, 1.62, 1.62, 0.05, c, { y: 0.09, cast: false }, 26);
  const len = end - 1.9; box(B, 0.62, 0.22, len / Math.cos(bend), 'steel', { ...G, y: 0.34 + (len / 2) * Math.tan(bend), z: -1.9 - len / 2, rx: bend, m: CHROME, round: 0.1 }); ghostCyl(B, 0.85, 0.85, 0.24, 'steel', { y: high, z: -end, rx: bend, m: CHROME }, 18);
  { const f = new Vector3(0, 0, -piv).applyQuaternion(qy); ghostCyl(b.root, 0.55, 0.6, 0.62, 'oak', { x: x + f.x, y: y + 0.3, z: z + f.z }, 14); }
  const halo = new Mesh(new TorusGeometry(1.8, 0.09, 6, 30), glow); halo.rotation.x = Math.PI / 2; b.decor(halo, x, y + 0.12, z); halo.rotation.x = Math.PI / 2;
  box(cube, 1.5, 1.5, 1.5, 'white', { ...G, round: 0.16 });
  const f = (t: number) => frac(t / period + phase), tail = new Vector3(0, 0, -end).applyQuaternion(qy).add(at); let prev = 1;
  b.onStep((t, dt) => {
    const k = f(t), s = k * period;
    if (k < prev && prev < 1 && t > dt * 1.5) { b.world.emit('pop', null, 1.2, at); fling(b, (ch) => Math.hypot(ch.pos.x - x, ch.pos.z - z) < 2.35, y, 0.9, v); }
    prev = k;
    // the handle snaps down on the hit, then springs back
    const a = s < 0.1 ? -0.6 * (s / 0.1) : s < 0.3 ? -0.6 : -0.6 * (1 - smooth((s - 0.3) / 0.45)); q.copy(qy).multiply(qx.setFromAxisAngle(X, a));
    B.move(p.copy(hinge).applyQuaternion(q).negate().add(w.copy(hinge).applyQuaternion(qy)).add(at), q, dt);
    const T = period - s, sit = y + high + 0.9, low = sit - 2.7; // the cube rides down, is hauled back up, hangs, drops
    const ch = s < 0.1 ? lerp(sit, low, s / 0.1) : s < 1.5 ? lerp(low, sit + 3.4, smooth((s - 0.25) / 1.2)) : sit + 3.4 - 15 * Math.max(0, 0.476 - T) ** 2;
    cube.move(p.set(tail.x, ch, tail.z), qy, dt);
  });
  b.onFrame((t) => { glow.emissiveIntensity = 0.12 + charge01(f(t)) * 3.4; });
  return (t: number) => f(t) < 0.035;
}

function doughnut(b: Level, at: (s: number, w?: number) => [number, number], s: number, y: number, yaw: number) {
  const [x, z] = at(s), B = b.root, Rm = 5.9, r = 1.75, q = new Quaternion().setFromAxisAngle(Y, yaw), v = new Vector3();
  put(B, new Mesh(new TorusGeometry(Rm, r, 18, 52), MATTE), 'oak', { x, y, z, ry: yaw });
  put(B, new Mesh(new TorusGeometry(Rm, r * 0.94, 18, 52), GLOSS), 'soil', { x: x + 0.6 * 0.3, y, z: z + 0.8 * 0.3, ry: yaw }); put(B, new Mesh(new TorusGeometry(Rm, r * 0.94, 18, 52), GLOSS), 'soil', { x: x - 0.6 * 0.3, y, z: z - 0.8 * 0.3, ry: yaw });
  const SPR = ['cream', 'tomato', 'butter', 'leaf', 'carrot', 'turnip'];
  for (let i = 0; i < 90; i++) {
    const a = b.rng.range(0, Math.PI * 2), e = b.rng.range(-0.95, 0.95), front = i % 3 ? 1 : -1, rr = Rm + Math.sin(e) * r * 0.97; v.set(Math.cos(a) * rr, Math.sin(a) * rr, front * (Math.cos(e) * r * 0.97 + 0.3)).applyQuaternion(q);
    put(B, new Mesh(new CapsuleGeometry(0.11, 0.42, 2, 6), MATTE), SPR[i % 6], { x: x + v.x, y: y + v.y, z: z + v.z, ry: yaw, rz: b.rng.range(0, 3), cast: false });
  }
  // two wooden forks hold it up, with chequered bunting between them
  for (const e of [-1, 1]) {
    const [px, pz] = at(s, e * 8); ghostCyl(B, 0.42, 0.55, y + 4 - TABLE, 'oak', { x: px, y: (y + 4 + TABLE) / 2, z: pz }, 12); blob(B, 1, 'honey', { x: px, y: y + 4.6, z: pz, m: GLOSS });
    const [hx, hz] = at(s, e * 7.3); ghostCyl(B, 0.26, 0.26, 1.8, 'oak', { x: hx, y, z: hz, rz: Math.PI / 2, ry: yaw }, 8);
  }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { const w = -7.5 + i, sag = Math.sin(((i + 0.5) / 16) * Math.PI) * 1.1, [px, pz] = at(s, w); box(B, 1, 0.9, 0.1, (i + j) % 2 ? 'ink' : 'white', { ...G, x: px, y: y + 9.3 - sag - j * 0.9, z: pz, ry: yaw, round: 0 }); }
  for (const e of [-1, 1]) { const [px, pz] = at(s, e * 8); ghostCyl(B, 0.2, 0.3, 6, 'oak', { x: px, y: y + 6.6, z: pz }, 8); }
}
function jug(B: Body, x: number, z: number, fx: number, fz: number, pool: number) {
  const top = 19, tx = lerp(x, fx, 0.62), tz = lerp(z, fz, 0.62), dir = Math.atan2(fx - x, fz - z);
  const J = new Mesh(new LatheGeometry([[2.4, -3.6], [3, -3.4], [3.3, -1.6], [3, 1], [1.9, 2.6], [2, 3.6], [2.5, 4.1], [2.2, 4.1], [1.6, 2.8]].map((p) => new Vector2(...(p as [number, number]))), 30), GLOSS);
  J.quaternion.setFromAxisAngle(Y, dir).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.75)); J.position.set(x, top, z); J.castShadow = J.receiveShadow = true; B.node.add(J); paint(J, (_x, y) => (y > 2.4 ? 'terracotta' : 'clay'));
  ghostCyl(B, 0.42, 0.7, top - 1 - pool, 'honey', { x: tx, y: (top - 1 + pool) / 2, z: tz, m: GLOSS }, 14); blob(B, 1.5, 'honey', { x: tx, y: pool, z: tz, s: [1, 0.35, 1], m: GLOSS });
}

// ---------------------------------------------------------------- the rest of breakfast, well clear of the race line
function dressing(b: Level) {
  const R = b.root, rg = b.rng, T = TABLE;
  const mug = (x: number, z: number, c: string, drink: string, s = 1, ry = 0) => {
    lathe(R, [[3.6 * s, 0], [4.2 * s, 0.6 * s], [4.4 * s, 8.6 * s], [4.6 * s, 9 * s], [4.2 * s, 9 * s], [4 * s, 7 * s]], (_x, y) => (y > 5.4 * s && y < 6.6 * s ? 'cream' : c), { x, y: T, z }); ghostCyl(R, 4.1 * s, 4.1 * s, 0.1, drink, { x, y: T + 7.9 * s, z, cast: false, m: GLOSS });
    torus(R, 2.3 * s, 0.62 * s, c, { x: x + Math.cos(ry) * 5 * s, y: T + 4.6 * s, z: z - Math.sin(ry) * 5 * s, ry, m: GLOSS });
  };
  mug(-21, -4, 'moss', 'soil', 1.25, Math.PI); mug(22, -98, 'tomato', 'soil', 1.2, 0); mug(-27, -174, 'mustard', 'soil', 1.1, Math.PI);
  // coffee pot
  lathe(R, [[5, 0], [5.4, 1], [4.6, 9], [3.6, 13], [3.9, 13.6], [3.4, 14.6], [0.8, 16], [1, 17], [0.1, 17.6]], (_x, y) => (y > 13 ? 'steel' : 'denim'), { x: 26, y: T, z: -34 }); torus(R, 3.4, 0.7, 'ink', { x: 31, y: T + 7.5, z: -34 }); ghostCyl(R, 0.7, 1.5, 7, 'denim', { x: 20.4, y: T + 9.4, z: -34, rz: 0.7, m: GLOSS }, 16);
  // orange juice
  lathe(R, [[3.4, 0], [3.9, 0.4], [4.6, 12.5], [4.3, 12.5], [4.2, 11]], (_x, y) => (y > 11.2 ? '#fff1d0' : 'carrot'), { x: 21, y: T, z: 7 }); ghostCyl(R, 4.25, 4.25, 0.1, 'honey', { x: 21, y: T + 11, z: 7, cast: false, m: GLOSS }); ghostCyl(R, 0.35, 0.35, 17, 'tomato', { x: 22, y: T + 11, z: 7, rz: -0.22 }, 10);
  const slice = (x: number, y: number, z: number, r: number, ry: number, c = 'carrot') => { ghostCyl(R, r, r, 0.7, c, { x, y, z, rx: Math.PI / 2, ry }, 28); ghostCyl(R, r * 0.88, r * 0.88, 0.76, 'butter', { x, y, z, rx: Math.PI / 2, ry }, 28); for (let i = 0; i < 4; i++) box(R, r * 1.6, 0.14, 0.8, 'cream', { ...G, x, y, z, ry, rz: (i / 4) * Math.PI, round: 0 }); };
  slice(17.2, T + 12.6, 7, 2.4, Math.PI / 2 - 0.2);
  // salt and pepper
  for (const [x, z, c] of [[-22, -104, 'cream'], [-27, -110, 'ink']] as const) { lathe(R, [[2.6, 0], [2.7, 0.6], [2, 8.5], [2.3, 9], [2.2, 11], [0.2, 11.8]], (_x, y) => (y > 8.6 ? 'steel' : c), { x, y: T, z }); for (let i = 0; i < 5; i++) blob(R, 0.2, 'ink', { x: x + Math.sin(i * 1.26) * 0.9, y: T + 11.5, z: z + Math.cos(i * 1.26) * 0.9, cast: false }); }
  // fruit
  const berry = (x: number, z: number, r: number, y = T) => { lathe(R, [[0.05, 0], [r * 0.6, r * 0.5], [r, r * 1.5], [r * 0.8, r * 2], [0.05, r * 2.15]], 'tomato', { x, y, z, rz: rg.range(-0.5, 0.5), rx: rg.range(-0.5, 0.5) }, 14); for (let i = 0; i < 6; i++) { const a = i * 1.05; box(R, r * 0.3, 0.1, r * 0.95, 'leaf', { ...G, x: x + Math.sin(a) * r * 0.45, y: y + r * 2.12, z: z + Math.cos(a) * r * 0.45, ry: a, round: 0.03 }); } };
  for (const [x, z, r] of [[-15, -30, 1.7], [-18, -33.5, 1.4], [-14.5, -34.5, 1.2], [17, -58, 1.8], [20, -61, 1.4], [-17, -124, 1.7], [-20, -127, 1.5], [30, -206, 1.6]]) berry(x, z, r);
  for (let i = 0; i < 34; i++) { const g = [[-16, -78], [17, -118], [-17, -160], [6, -170], [15, -20]][i % 5], x = g[0] + rg.range(-3.6, 3.6), z = g[1] + rg.range(-3.6, 3.6), r = rg.range(0.6, 0.95); blob(R, r, i % 7 ? 'denim' : 'plum', { x, y: T + r, z }); }
  // croissants and sugar
  const croissant = (x: number, z: number, s: number, ry: number) => { for (let i = -4; i <= 4; i++) { const a = i * 0.32, rr = (1.9 - Math.abs(i) * 0.33) * s; blob(R, rr, i % 2 ? 'oak' : 'mustard', { x: x + Math.sin(a + ry) * 4.4 * s, y: T + rr * 0.85, z: z + Math.cos(a + ry) * 4.4 * s, s: [0.9, 1, 0.9] }); } };
  croissant(-20, -44, 1.3, 1.2); croissant(20, -140, 1.35, -1.4); croissant(22, -194, 1.5, 0.5); croissant(-14, -178, 1.4, 1.9);
  for (let i = 0; i < 16; i++) { const g = i < 9 ? [16, -44] : [-15, -92], l = i % 9 > 5 ? 1 : 0; box(R, 1.7, 1.7, 1.7, 'white', { ...G, x: g[0] + ((i % 3) - 1) * 2 + rg.range(-0.2, 0.2), y: T + 0.85 + l * 1.7, z: g[1] + ((Math.floor(i / 3) % 2) * 2) + l * 0.7, ry: rg.range(-0.4, 0.4), round: 0.16 }); }
  // cutlery and napkins lying along the edges
  const knife = (x: number, z: number, ry: number) => { const q = new Vector3(0, 0, 1).applyAxisAngle(Y, ry); box(R, 1.8, 0.4, 13, 'steel', { ...G, x: x - q.x * 5, y: T + 0.35, z: z - q.z * 5, ry, m: CHROME, round: 0.18 }); box(R, 1.5, 0.9, 9, 'jam', { ...G, x: x + q.x * 6, y: T + 0.5, z: z + q.z * 6, ry, round: 0.4 }); };
  const fork = (x: number, z: number, ry: number) => { const q = new Vector3(0, 0, 1).applyAxisAngle(Y, ry), s = new Vector3(1, 0, 0).applyAxisAngle(Y, ry); box(R, 1.1, 0.5, 14, 'steel', { ...G, x: x + q.x * 4, y: T + 0.4, z: z + q.z * 4, ry, m: CHROME, round: 0.2 }); box(R, 3.4, 0.5, 2.2, 'steel', { ...G, x: x - q.x * 3.6, y: T + 0.45, z: z - q.z * 3.6, ry, m: CHROME, round: 0.2 }); for (let i = -1; i <= 1; i++) box(R, 0.55, 0.45, 5, 'steel', { ...G, x: x - q.x * 7 + s.x * i * 1.3, y: T + 0.5, z: z - q.z * 7 + s.z * i * 1.3, ry, m: CHROME, round: 0.18 }); };
  box(R, 13, 0.3, 26, 'sprout', { ...G, x: -19, y: T + 0.12, z: -19, ry: 0.08, round: 0.1 }); fork(-20, -18, 0.08); knife(17, -76, -0.1); fork(-30, -84, 0.05); knife(-10, -214, 1.1); knife(36, -120, 0.2); box(R, 14, 0.3, 24, 'turnip', { ...G, x: 34, y: T + 0.12, z: -120, ry: 0.2, round: 0.1 });
  jar(R, -15, T, -58, 3, 7.4, 'plum', 'butter'); jar(R, 21, T, -72, 3.4, 8.4, 'jam', 'gingham'); jar(R, 16, T, -210, 3.2, 8, 'carrot', 'denim'); jar(R, -33, T, -36, 3.4, 8, 'moss', 'tomato');
  // vase of daisies
  lathe(R, [[3, 0], [4, 2], [4.2, 5], [2, 8.5], [2.6, 10], [2.2, 10]], 'turnip', { x: 29, y: T, z: -53 });
  for (let i = 0; i < 6; i++) { const a = i * 1.05, h = 18 + (i % 3) * 3, x = 29 + Math.sin(a) * 4, z = -53 + Math.cos(a) * 4; ghostCyl(R, 0.2, 0.2, h - 8, 'moss', { x: 29 + Math.sin(a) * 2.6, y: T + h / 2 + 4, z: -53 + Math.cos(a) * 2.6, rx: Math.cos(a) * 0.24, rz: -Math.sin(a) * 0.24 }, 6); for (let k = 0; k < 8; k++) { const e = k * 0.785; blob(R, 1, 'white', { x: x + Math.sin(e) * 1.6, y: T + h, z: z + Math.cos(e) * 1.6, s: [0.9, 0.3, 0.9] }); } blob(R, 1.05, 'mustard', { x, y: T + h + 0.2, z, s: [1, 0.6, 1] }); }
  for (let i = 0; i < 70; i++) { const s = rg.range(0.18, 0.5), sd = rg.chance(0.5) ? 1 : -1; box(R, s * 1.6, s, s, i % 3 ? 'oak' : 'honey', { ...G, x: sd * rg.range(9, 30), y: T + s / 2, z: rg.range(-215, 12), ry: rg.range(0, 3), round: 0.05, shadow: false }); }

  // steam off the coffee
  const wisp = new MeshStandardMaterial({ color: '#fff6e4', transparent: true, opacity: 0.3, depthWrite: false, roughness: 1 }), geo = new SphereGeometry(1, 10, 8);
  for (const [x, z, y] of [[-21, -4, -3], [22, -98, -3.4], [-27, -174, -4.2]]) for (let i = 0; i < 3; i++) {
    const m = new Mesh(geo, wisp); m.userData.keep = true; b.decor(m, x, y, z);
    b.onFrame((t) => { const u = frac(t * 0.16 + i / 3); m.position.set(x + Math.sin(t * 0.7 + i * 2 + u * 4) * 1.1 * u, y + u * 9, z + Math.cos(t * 0.5 + i) * 0.7); m.scale.setScalar(clamp(Math.sin(u * Math.PI), 0.01, 1) * (0.9 + u * 1.3)); });
  }
}
export default level;
