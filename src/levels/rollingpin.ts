import {
  CanvasTexture, CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three';
import { mat } from '../art/palette';
import { clamp, lerp, smooth } from '../core/rng';
import { bumper, checkpointFlag, puddle, rollers, spinner } from '../kit';
import type { Body, Level, NavNode } from '../kit/level';
import type { LevelDef } from './types';

// The course runs down -z on a counter whose surface is y = 0. The left side is a wall with a shelf, the right side is the drop.
const frac = (x: number) => x - Math.floor(x);
const TAU = Math.PI * 2, X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const TOP = '#6fb39b', TRIM = '#4d8f7c', TILE = '#f3e3c3', TILE2 = '#e9cfa2', PAGE = '#fbeccb', DOUGH = '#f6dfae';
const SHELF = 3.2;

const WOOD = '#e2b97e';
const SPH = new SphereGeometry(1, 16, 10), PIP = new SphereGeometry(1, 10, 7), DISC = new CylinderGeometry(1, 1, 1, 22);

/** True when `ok` holds for the whole of [t, t + dur]. Used by the bots' go gates. */
const during = (t: number, dur: number, ok: (t: number) => boolean) => { for (let k = 0; k <= dur + 1e-6; k += 0.1) if (!ok(t + k)) return false; return true; };

// ---------------------------------------------------------------- lettering (browser only)
const WORDS = ['WHISK MANAGEMENT', 'THE LONG SIMMER', 'KNEAD TO KNOW', 'CRUMBS OF GLORY', 'STOCK OPTIONS', 'A SLOW BRAISE', 'FLOUR', 'COOKIES'];
let ink: MeshStandardMaterial | null = null;
function word(body: Body, i: number, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) {
  if (typeof document === 'undefined') return;
  if (!ink) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128 * WORDS.length; const g = c.getContext('2d')!;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff1d0';
    WORDS.forEach((s, k) => { g.font = '900 104px Georgia, serif'; const m = g.measureText(s).width; g.save(); g.translate(512, k * 128 + 66); g.scale(Math.min(1.5, 980 / m), 1); g.fillText(s, 0, 0); g.restore(); });
    const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace; map.anisotropy = 4; ink = new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.25, roughness: 0.7 });
  }
  const g = new PlaneGeometry(w, h), uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / WORDS.length);
  const m = new Mesh(g, ink); m.rotation.set(rx, 0, rz); body.decor(m, x, y, z, ry);
}

/**
 * Tall things on the chopping board stand between the chase camera and the player just after he passes them, so they turn to glass
 * when the camera is close. Colliders on a body are `dynamic`, which also stops the camera from zooming in on them.
 */
class Glass {
  eye = new Vector3(0, 1e6, 0);
  constructor(private b: Level) {}
  /** materials of one body, faded together. `own` is mat() for that body. */
  body(x: number, y: number, z: number) {
    const body = this.b.body(x, y, z), ms = new Map<string, MeshStandardMaterial>();
    this.b.onFrame(() => {
      const d = Math.hypot(body.pos.x - this.eye.x, body.pos.z - this.eye.z), k = lerp(0.1, 1, smooth((d - 4.6) / 1.8));
      for (const m of ms.values()) { const see = k < 0.99; if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; } m.opacity = k; }
    });
    return { body, own: (c: string) => { let m = ms.get(c); if (!m) ms.set(c, (m = mat(c).clone())); return m; } };
  }
}

// ---------------------------------------------------------------- moving parts
/**
 * Rolling pin. Lying on top carries you; only the waist-high part knocks, so any landing on the barrel is a good one.
 * axis = direction the barrel lies in, at(t) = position along the other axis.
 */
function pin(b: Level, axis: 'x' | 'z', len: number, fixed: number, at: (t: number) => number, color: string) {
  const R = 1, ax = axis === 'x', lay = new Quaternion().setFromAxisAngle(ax ? Z : X, Math.PI / 2), start = ax ? [0, R, at(0)] as const : [at(0), R, fixed] as const;
  const x0 = ax ? fixed : 0, body = b.body(...start), roll = b.body(...start);
  body.cyl(R, len, { q: lay, hidden: true, tag: 'pin' });
  const hit = { hidden: true, knock: 7.5, knockUp: 9.5, tag: 'pin' };
  body.box(ax ? len : 2 * R + 0.06, 1.05, ax ? 2 * R + 0.06 : len, { y: -0.22, ...hit });
  roll.cyl(R, len, { q: lay, color: 'oak' });
  for (const s of [-1, 1]) {
    const o = (d: number) => (ax ? { x: s * d } : { z: s * d });
    body.capsule(0.36, 1.1, { ...o(len / 2 + 0.75), q: lay, ...hit });
    roll.cyl(0.6, 0.3, { ...o(len / 2 + 0.12), q: lay, color }); roll.capsule(0.4, 1.0, { ...o(len / 2 + 0.85), q: lay, color });
    roll.cyl(R + 0.02, 0.35, { ...o(len / 2 - 0.7), q: lay, color });
  }
  // flour clinging to the wood, so you can see it turn
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, u = ((i * 0.37) % 1 - 0.5) * (len - 3), l = 1.2 + (i % 3) * 0.7, c = Math.cos(a) * R * 0.985, s = Math.sin(a) * R * 0.985;
    if (ax) roll.box(l, 0.06, 0.5, { ghost: true, round: 0, color: 'white', x: u, y: c, z: s, rx: a }); else roll.box(0.5, 0.06, l, { ghost: true, round: 0, color: 'white', x: s, y: c, z: u, rz: -a });
  }
  const p = new Vector3(), q = new Quaternion(), still = new Quaternion();
  b.onStep((t, dt) => { const k = at(t); if (ax) p.set(x0, R, k); else p.set(k, R, fixed); body.move(p, still, dt); roll.move(p, q.setFromAxisAngle(ax ? X : Z, ax ? k / R : -k / R), dt); });
}

interface Press { x: number; z: number; w: number; d: number; warn(t: number): number; clear(t: number): boolean }
/** Tenderiser or biscuit stamp. Drops to a hover, trembles, slams. Anybody underneath is squirted out backwards. */
function press(b: Level, glass: Glass, x: number, y: number, z: number, w: number, d: number, per: number, phase: number, kind: 'mallet' | 'stamp', color: string): Press {
  const UP = 5.6, HOVER = 2.7, { body, own } = glass.body(x, y + UP, z), f = (t: number) => frac(t / per + phase), p = new Vector3();
  body.box(w, 1.4, d, { y: 0.7, hidden: true, tag: 'press' });
  if (kind === 'mallet') {
    body.box(w, 1.05, d, { y: 0.87, ghost: true, mat: own('steel'), round: 0.2 });
    for (let i = 0; i < 5; i++) for (let k = 0; k < 4; k++) body.box(0.5, 0.5, 0.5, { ghost: true, round: 0, mat: own('steel'), x: (i - 2) * (w / 5.4), y: 0.36, z: (k - 1.5) * (d / 4.4), ry: 0.785 });
    body.cyl(0.62, 0.5, { y: 1.6, ghost: true, mat: own(color) }); body.capsule(0.42, 3.4, { y: 3.6, ghost: true, mat: own(color) });
  } else {
    body.box(w, 0.7, d, { y: 0.35, ghost: true, mat: own(color), round: 0.3 }); body.box(w * 0.86, 0.7, d * 0.86, { y: 1.05, ghost: true, mat: own('oak'), round: 0.3 });
    body.cyl(0.4, 1.2, { y: 1.9, ghost: true, mat: own('oak') }); body.sphere(1, { y: 3, ghost: true, mat: own('oak') });
  }
  const under = (cx: number, cz: number, cy: number, m: number) => Math.abs(cx - x) < w / 2 + m && Math.abs(cz - z) < d / 2 + m && cy < y + 1.6 && cy > y - 1;
  let struck = false;
  b.onStep((t, dt) => {
    const u = f(t); let h = UP;
    if (u >= 0.18 && u < 0.38) h = lerp(UP, HOVER, smooth((u - 0.18) / 0.2)); else if (u >= 0.38 && u < 0.6) h = HOVER + 0.3 * smooth((u - 0.38) / 0.22);
    else if (u >= 0.6 && u < 0.65) h = (HOVER + 0.3) * (1 - ((u - 0.6) / 0.05) ** 2); else if (u >= 0.65 && u < 0.83) h = 0; else if (u >= 0.83) h = UP * smooth((u - 0.83) / 0.17);
    if (u < 0.5) struck = false;
    if (!struck && u >= 0.6 && h < 1.5) {
      struck = true; b.world.emit('slam', null, 1, { x, y, z });
      for (const c of b.world.characters) if (c.active && !c.remote && under(c.pos.x, c.pos.z, c.pos.y, 0.3)) c.bonk(b.world, (c.pos.x - x) * 0.25, 1, 9, 6);
    }
    body.move(p.set(x, y + h, z), body.quat, dt);
  });
  b.onFrame((t) => { const u = f(t); if (u > 0.38 && u < 0.6) { body.node.position.x += Math.sin(t * 75) * 0.09; body.node.position.z += Math.cos(t * 62) * 0.06; } });
  return { x, z, w, d, warn: (t) => { const u = f(t); return u < 0.18 || u > 0.66 ? 0 : clamp((u - 0.18) / 0.4, 0, 1); }, clear: (t) => { const u = f(t); return u < 0.58 || u > 0.92; } };
}

/** Kitchen drawer, opening toward +x. The front face rests at x = face; out(t) is 0..1 of its reach. Top surface is y = top. */
function drawer(b: Level, o: { face: number; top: number; z: number; d: number; h: number; reach: number; color: string; fill: string; knock?: number; out: (t: number) => number; shake?: (t: number) => number }) {
  const L = o.reach + 1, body = b.body(o.face + o.out(0) * o.reach, o.top, o.z), p = new Vector3();
  body.box(L, o.h, o.d, { x: -L / 2, y: -o.h / 2, hidden: true, knock: o.knock ?? 0, knockUp: 4.5, tag: 'drawer' });
  body.box(0.45, o.h + 0.16, o.d + 0.1, { x: -0.22, y: -o.h / 2, ghost: true, color: o.color, round: 0.14 });
  body.box(L - 0.4, o.h - 0.1, o.d - 0.3, { x: -L / 2 - 0.2, y: -o.h / 2 - 0.04, ghost: true, color: 'oak', round: 0.08 });
  for (let i = 0; i < 4; i++) body.box(L / 4 - 0.25, 0.1, o.d - 0.9, { x: -0.8 - i * (L / 4 - 0.12) - L / 8, y: -0.04, ghost: true, round: 0.04, color: o.fill });
  body.sphere(0.36, { x: 0.22, y: -o.h / 2, ghost: true, color: 'oak' });
  b.onStep((t, dt) => body.move(p.set(o.face + o.out(t) * o.reach, o.top, o.z), body.quat, dt));
  if (o.shake) { const s = o.shake; b.onFrame((t) => { const k = s(t); if (k > 0) { body.node.position.z += Math.sin(t * 80) * 0.07 * k; body.node.position.y += Math.abs(Math.sin(t * 57)) * 0.05 * k; } }); }
  return body;
}

/** Washing-up sponge: bounces you, keeps your run speed. */
function sponge(b: Level, x: number, y: number, z: number, w: number, d: number, power: number, color: string) {
  const body = b.body(x, y, z); let sq = 0;
  const { collider } = body.box(w, 0.7, d, { y: -0.35, color, round: 0.16, surface: { bounce: power }, tag: 'bouncer' });
  body.box(w + 0.04, 0.26, d + 0.04, { y: -0.6, color: 'moss', ghost: true, round: 0.1 });
  collider!.onTouch = (_c, n) => { if (n.y > 0.5) sq = 1; };
  b.onFrame((_t, dt) => { sq = Math.max(0, sq - dt * 2.6); body.node.scale.set(1 + sq * 0.08, 1 - Math.sin(sq * 11) * sq * 0.4, 1 + sq * 0.08); });
}

// ---------------------------------------------------------------- the level
const level: LevelDef = {
  id: 'rollingpin', name: 'Rolling Pin Alley', tagline: 'Somebody is baking. Badly.', hint: 'Cross the counter to the cookie tin!',
  kind: 'race', duration: 130, theme: 'kitchen',
  build(b) {
    const G = { ghost: true } as const, FLAT = { ghost: true, round: 0 } as const;
    const pip = (x: number, y: number, z: number, r: number, color: string) => { const m = new Mesh(PIP, mat(color)); m.scale.setScalar(r); m.castShadow = m.receiveShadow = true; b.decor(m, x, y, z); };
    const blob = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string) => { const m = new Mesh(SPH, mat(color)); m.scale.set(sx, sy, sz); m.castShadow = true; m.receiveShadow = true; return b.decor(m, x, y, z); };
    const disc = (x: number, y: number, z: number, rx: number, rz: number, color: string, h = 0.03, ry = 0) => { const m = new Mesh(DISC, mat(color)); m.scale.set(rx, h, rz); m.castShadow = m.receiveShadow = true; return b.decor(m, x, y, z, ry); };
    const flour = (x: number, z: number, r: number, y = 0) => { for (let i = 0; i < 5; i++) { const a = b.rng.range(0, TAU), d = i ? r * 0.75 : 0; disc(x + Math.sin(a) * d, y + 0.01, z + Math.cos(a) * d, r * b.rng.range(0.45, 0.8), r * b.rng.range(0.35, 0.7), 'white', 0.012, a).castShadow = false; } };

    // ---- nav graph
    const nav: NavNode[] = [], add = (n: NavNode) => nav.push(n) - 1;
    const cp = (z: number, w: number, y = 0, x = 0) => {
      b.checkpoint(x, y, z, w);
      checkpointFlag(b, x, y, z, w);
    };

    // ---- counter, shelf and wall
    const slab = (x0: number, x1: number, z0: number, z1: number) => {
      const w = x1 - x0, d = z0 - z1, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      b.floor(x, z, w, d, 0, { h: 1.2, color: TOP, round: 0.3 });
      b.box(w - 0.9, 0.5, d - 0.9, { x, y: -1.4, z, color: TRIM, ...G });
    };
    const cupboards = (x1: number, z0: number, z1: number) => { // fronts below the counter lip, seen when you look over the edge
      b.box(8, 12, z0 - z1 - 1, { x: x1 - 5, y: -7.4, z: (z0 + z1) / 2, color: 'cream', ...G });
      const n = Math.max(1, Math.round((z0 - z1) / 8)), s = (z0 - z1 - 1) / n;
      for (let i = 0; i < n; i++) { const z = z0 - 0.5 - s * (i + 0.5); b.box(0.3, 9, s - 0.8, { x: x1 - 0.95, y: -7.2, z, color: TILE2, ...G }); pip(x1 - 0.6, -4.5, z - s / 2 + 1.2, 0.4, 'mustard'); }
    };
    slab(-14, 8, 15, -109); slab(-12, 11.6, -104, -109);
    cupboards(8, 15, -103);
    b.box(6, SHELF + 0.6, 123, { x: -11, y: (SHELF - 0.6) / 2, z: -46.5, color: 'oak', round: 0.2 });
    b.box(0.25, 0.35, 122.6, { x: -7.95, y: SHELF - 0.35, z: -46.5, color: 'honey', ...G });
    b.box(1, 15.2, 124, { x: -14.5, y: 7.6, z: -47, color: TILE, round: 0 });
    for (let i = -2; i < 39; i++) for (let k = 0; k < 4; k++) if ((i + k) & 1) b.box(0.12, 2.8, 2.8, { x: -13.98, y: SHELF + 1.5 + k * 3 - 0.1, z: 7.4 - i * 3, color: (i * 7 + k * 3) % 11 === 0 ? 'terracotta' : TILE2, ghost: true, round: 0 });
    b.box(1.6, 0.5, 124.4, { x: -14.4, y: 15.4, z: -47, color: 'oak', ...G });

    // ================================================================ A. flour-dusted start
    b.spawnGrid(0, 0, 2, 8);
    for (const [x, z, r] of [[-4, 3, 2.6], [3, 0, 3], [5.5, 5, 1.8], [-1, -5, 2.4], [-5.5, -4, 1.6]] as const) flour(x, z, r);
    // flour bag tipped over on the shelf, still pouring
    { const lean = -0.32; b.box(4.6, 5.6, 4, { x: -10.6, y: SHELF + 2.9, z: -5.6, rz: lean, color: 'cream', round: 0.6 }); b.box(4.7, 1, 4.1, { x: -10.95, y: SHELF + 1.8, z: -5.6, rz: lean, color: 'denim', ...G, round: 0.25 }); b.box(3.4, 1.4, 3, { x: -9.5, y: SHELF + 6, z: -5.6, rz: lean, color: 'cream', ...G, round: 0.4 }); b.box(3.9, 1.5, 0.12, { x: -10.4, y: SHELF + 3.5, z: -3.58, rz: lean, color: 'tomato', ...G, round: 0.05 }); word(b.root, 6, 3.6, 1.1, -10.4, SHELF + 3.5, -3.5, 0, 0, lean); }
    blob(-8.6, SHELF + 0.1, -5.6, 1.5, 0.7, 1.9, 'white'); for (const [x, y, q] of [[-7.9, 2.9, 1.25], [-7.75, 2.1, 1.05], [-7.6, 1.3, 1.15], [-7.4, 0.7, 1.5]] as const) blob(x, y, -5.6, 0.45, 0.9, q, 'white'); blob(-7, 0, -5.4, 1.7, 0.75, 2.3, 'white'); blob(-6.2, 0, -7.4, 1, 0.35, 1.1, 'white');
    // wooden-spoon gateway with bunting
    for (const s of [-1, 1]) { b.cyl(0.24, 8, { x: s * 7.4, y: 4, z: -3.4, color: 'oak' }); blob(s * 7.4, 8.6, -3.4, 1.05, 1.5, 0.42, 'oak'); }
    b.cyl(0.05, 14.8, { x: 0, y: 7, z: -3.4, rz: Math.PI / 2, color: 'bark', ...G });
    for (let i = 0; i < 11; i++) b.box(0.95, 0.95, 0.06, { x: -6.2 + i * 1.24, y: 6.75, z: -3.4, rz: Math.PI / 4, color: ['tomato', 'butter', 'leaf', 'cream'][i % 4], ...G, round: 0.02 });
    add({ x: 0, y: 0, z: -5.5, spread: 5, r: 2 });

    // ================================================================ B. the rolling pins
    // sheet of rolled dough under the first pin, with biscuits already cut out of it
    b.box(12.5, 0.05, 15, { ...FLAT, x: 0, y: 0.01, z: -15.5, color: DOUGH }); disc(0, 0.012, -8.4, 6, 2.4, DOUGH, 0.045); disc(0, 0.012, -22.6, 6, 2, DOUGH, 0.045);
    for (const [x, z] of [[-4, -11], [-1, -13.5], [3.4, -12], [4.4, -18], [-3, -18.5], [0.8, -20]] as const) { disc(x, 0.03, z, 1.05, 1.05, TOP, 0.03); disc(x + 0.15, 0.03, z + 1.5, 0.35, 0.35, 'white', 0.034); }
    // two pins, always rolling opposite ways: hop, land, hop
    const p0 = (t: number) => -11.4 + 2.9 * Math.sin((t / 3.3) * TAU), p1 = (t: number) => -19.4 - 2.9 * Math.sin((t / 3.3) * TAU);
    pin(b, 'x', 11, 0, p0, 'tomato'); pin(b, 'x', 11, 0, p1, 'beet');
    add({ x: 0, y: 0, z: -24.6, spread: 5, r: 2 }); cp(-25, 13.7); // 1
    // one pin sweeping the whole counter
    const p2 = (t: number) => 6.2 * Math.sin((t / 4.5) * TAU + 1);
    pin(b, 'z', 9.4, -33.6, p2, 'denim');
    for (const [x, z, r] of [[-5, -30, 1.6], [2, -34, 2.6], [5.5, -38, 1.5], [-3, -38, 2], [0, -46, 2.6], [-6, -45, 1.4], [6, -49, 1.6]] as const) flour(x, z, r);
    const past2 = (x: number) => (t: number) => during(t + 0.15, 1.3, (s) => Math.abs(p2(s) - x) > 1.75);
    const L1 = add({ x: -5, y: 0, z: -26.8, r: 1.3, spread: 0.9, go: past2(-5) }), R1 = add({ x: 5, y: 0, z: -26.8, r: 1.3, spread: 0.9, go: past2(5) });
    nav[1].next = [L1, R1];
    const L2 = add({ x: -4.6, y: 0, z: -39.6, spread: 1 }), R2 = add({ x: 4.6, y: 0, z: -39.6, spread: 1 }); nav[L1].next = [L2]; nav[R1].next = [R2];
    // a pair that claps together and springs apart
    const clap = (t: number) => 2.4 * Math.sin((t / 3.8) * TAU), pl = (t: number) => -3.7 - clap(t), pr = (t: number) => 3.7 + clap(t);
    pin(b, 'z', 8.6, -46.8, pl, 'moss'); pin(b, 'z', 8.6, -46.8, pr, 'mustard');
    const mid = add({ x: 0, y: 0, z: -40.8, r: 1.2, spread: 0.7, go: (t) => during(t + 0.1, 1.3, (s) => pr(s) > 1.75) });
    const outL = add({ x: -6.4, y: 0, z: -40.8, r: 1.2, spread: 0.6, go: (t) => during(t + 0.1, 1.3, (s) => pl(s) > -4.6) }), outR = add({ x: 6.2, y: 0, z: -40.8, r: 1.2, spread: 0.5, go: (t) => during(t + 0.1, 1.3, (s) => pr(s) < 4.5) });
    nav[L2].next = [mid, outL]; nav[R2].next = [mid, outR];
    const m2 = add({ x: 0, y: 0, z: -52.6, spread: 1.4 }), l2 = add({ x: -6, y: 0, z: -52.6, spread: 0.8 }), r2 = add({ x: 6, y: 0, z: -52.6, spread: 0.8 });
    nav[mid].next = [m2]; nav[outL].next = [l2]; nav[outR].next = [r2];

    // ================================================================ C. chopping board
    cp(-53.6, 13.7);
    const BY = 0.6, lanes = [-4.9, 0, 4.9];
    b.box(15.4, 3, 26, { x: 0, y: BY - 1.5, z: -69, hidden: true }); b.box(15.4, BY + 0.1, 26, { x: 0, y: (BY - 0.1) / 2, z: -69, color: 'oak', ...G, round: 0.25 });
    b.ramp([0, 0, -54.6], [0, BY, -56.4], 14.6, { h: 0.3, color: 'oak', round: 0.05 });
    const glass = new Glass(b);
    const rowZ = [-60.4, -66.6, -72.8, -79], dead = [1, 2, 0, 1], off = [0, 0.17, 0.83, 0], presses: (Press | null)[] = [], T: number[][] = [], S: number[][] = [];
    const edge = (x: number, z: number, w: number, d: number, c: string) => { for (const s of [-1, 1]) { b.box(w, 0.05, 0.16, { ...FLAT, x, y: BY + 0.02, z: z + s * d / 2, color: c }); b.box(0.16, 0.05, d, { ...FLAT, x: x + s * w / 2, y: BY + 0.02, z, color: c }); } };
    b.box(14.8, 0.05, 1.8, { ...FLAT, x: 0, y: BY + 0.01, z: -57.5, color: WOOD });
    rowZ.forEach((z, i) => {
      b.box(14.8, 0.05, i < 3 ? 2.6 : 1.2, { ...FLAT, x: 0, y: BY + 0.01, z: z - (i < 3 ? 3.1 : 2.3), color: WOOD }); // safe strip
      let n = 0;
      lanes.forEach((x, j) => {
        if (j === dead[i]) { presses.push(null); return; }
        edge(x, z, 4.4, 3.2, 'clay');
        for (let k = 0; k < 3; k++) b.box(0.08, 0.04, 1.6, { ...FLAT, x: x - 1 + k * 0.9, y: BY + 0.01, z: z + (k - 1) * 0.3, ry: 0.5 - k * 0.35, color: 'bark' });
        presses.push(press(b, glass, x, BY, z, 4.3, 3.3, 2.6, n++ * 0.5 + off[i], i % 2 ? 'stamp' : 'mallet', [['tomato', '', 'denim'], ['beet', 'mustard', ''], ['', 'moss', 'tomato'], ['denim', '', 'beet']][i][j]));
      });
      S.push(lanes.map((x, j) => add({ x, y: BY, z: z + 2.25, r: 1.1, spread: 1, go: presses[i * 3 + j] ? (t) => during(t, 0.5, presses[i * 3 + j]!.clear) : undefined })));
      T.push(lanes.map((x) => add({ x, y: BY, z: z - 2.1, r: 1.1, spread: 0.9 })));
    });
    S.forEach((r, i) => r.forEach((n, j) => { nav[n].next = [T[i][j]]; if (i < 3) nav[T[i][j]].next = lanes.map((_, k) => k).filter((k) => k !== dead[i + 1]).sort((p, q) => Math.abs(p - j) - Math.abs(q - j)).map((k) => S[i + 1][k]); }));
    nav[m2].next = [S[0][0], S[0][2]]; nav[l2].next = [S[0][0]]; nav[r2].next = [S[0][2]];
    // loaf, cheese, loaf, cheese: too tall to jump
    const loaf = (x: number, z: number) => { const { body, own } = glass.body(x, BY, z), M = { ghost: true, mat: own('cream') }; body.box(4.2, 2.6, 3, { y: 1.3, mat: own('bark'), round: 0.9 }); body.box(0.3, 2.2, 2.6, { ...M, x: 2.05, y: 1.25, round: 0.14 }); for (let k = 0; k < 4; k++) body.box(0.25, 0.3, 2.2, { ...M, x: -1.4 + k * 0.85, y: 2.52, ry: 0.4, round: 0.1 }); };
    const cheese = (x: number, z: number) => {
      const { body, own } = glass.body(x, BY, z), M = { ghost: true, mat: own('butter') }; body.cyl(1.95, 2.6, { y: 1.3, mat: own('tomato') }); body.cyl(1.7, 0.1, { ...M, y: 2.62 }); body.box(1.9, 1.4, 0.12, { ...M, y: 1.3, z: 1.93, round: 0.05 });
      for (const [dx, dz, r] of [[0.6, 0.5, 0.35], [-0.7, 0.2, 0.25], [0.1, -0.8, 0.3]] as const) body.cyl(r, 0.06, { ghost: true, mat: own('tomato'), x: dx, y: 2.66, z: dz });
    };
    loaf(lanes[1], rowZ[0]); cheese(lanes[2], rowZ[1]); loaf(lanes[0], rowZ[2]); cheese(lanes[1], rowZ[3]);
    // growing red patch under every press
    {
      const live = presses.filter((p) => p !== null), warn = new InstancedMesh(DISC, new MeshStandardMaterial({ color: '#d8261c', transparent: true, opacity: 0.5, depthWrite: false, roughness: 1 }), live.length), M = new Matrix4(); warn.frustumCulled = false; b.decor(warn); warn.onBeforeRender = (_r, _s, cam) => { glass.eye.setFromMatrixPosition(cam.matrixWorld); };
      b.onFrame((t) => { live.forEach((p, i) => { const k = p.warn(t); warn.setMatrixAt(i, M.makeScale(Math.max(0.001, k * p.w * 0.47), 0.03, Math.max(0.001, k * p.d * 0.47)).setPosition(p.x, BY + 0.05, p.z)); }); warn.instanceMatrix.needsUpdate = true; });
    }

    // ================================================================ D. jam and butter
    cp(-84.4, 13.7);
    // three ways through: hop the biscuits, wade the jam, or gamble on the butter
    for (const [x, z, r] of [[-5.2, -90, 2.9], [-1, -89.4, 2.4], [-1.2, -93.6, 3.4], [-5.4, -95.2, 2.7], [-1.4, -98.6, 3.6], [-5.6, -100, 2.6], [-2.2, -102.4, 2.6], [1.4, -91.6, 1.6], [1.7, -101.4, 1.7], [-6.6, -92.6, 1.5]] as const) puddle(b, 'jam', x, 0, z, r);
    for (const [x, z, r] of [[1.6, -88.2, 0.7], [2.6, -95.4, 0.8], [-7.2, -87.4, 0.6], [-0.6, -105, 0.7], [2.9, -98.6, 0.6], [-6.8, -103, 0.8]] as const) disc(x, 0.03, z, r, r * 0.85, 'jam', 0.06);
    for (const [x, z, r] of [[-3.4, -90.6, 0.5], [0.6, -94.4, 0.6], [-4, -97.4, 0.45], [-6.6, -96.6, 0.4], [-3.4, -103, 0.5]] as const) blob(x, 0.05, z, r, 0.2, r * 0.9, 'beet');
    const BIS = [[-1.4, -89.2], [-5, -92.4], [-1.9, -96.2], [-5.7, -99.3], [-2.2, -102.7]] as const;
    for (const [x, z] of BIS) { b.cyl(1.5, 0.32, { x, y: 0.16, z, color: 'honey' }); for (let i = 0; i < 12; i++) disc(x + Math.sin(i * 0.5236) * 1.45, 0.16, z + Math.cos(i * 0.5236) * 1.45, 0.24, 0.24, 'honey', 0.3); for (let i = 0; i < 5; i++) disc(x + Math.sin(i * 1.257) * 0.7, 0.33, z + Math.cos(i * 1.257) * 0.7, 0.1, 0.1, 'bark', 0.02); }
    // the spoon keeps stirring
    const spoon = spinner(b, { at: [0.4, 0, -99.4], len: 4.3, arms: 1, speed: 1.75, height: 0.7, thick: 0.24, knock: 8, color: 'oak' });
    { const m = new Mesh(SPH, mat('oak')); m.scale.set(0.75, 0.22, 1.05); m.castShadow = true; spoon.decor(m, 0, 0.7, 4.2); }
    for (const [x, z, r] of [[4.9, -87.6, 1.9], [5.3, -90, 1.9], [5.6, -92.6, 1.9], [5.4, -95.2, 2], [5.3, -97.8, 1.9], [5.6, -100.4, 1.9], [5.3, -102.6, 1.6]] as const) puddle(b, 'butter', x, 0, z, r);
    for (const [x, z, a] of [[4.7, -89, 0.1], [6.2, -93.9, 0.1], [4.9, -98.4, -0.1], [5.6, -101.8, 0.05]] as const) b.box(0.25, 0.05, 2.6, { ...FLAT, x, y: 0.07, z, ry: a, color: 'cream' });
    // pepper and salt mills: pinball
    const mill = (x: number, z: number, c: string, top: string) => { bumper(b, { at: [x, 0, z], r: 0.8, h: 1.9, color: c, knock: 8 }); b.cyl(0.95, 0.35, { x, y: 0.18, z, color: top, ...G }); b.cyl(0.6, 0.5, { x, y: 2.1, z, color: top, ...G }); b.sphere(0.8, { x, y: 2.9, z, color: c, ...G }); b.sphere(0.25, { x, y: 3.8, z, color: 'steel', ...G }); };
    mill(6.75, -91.4, 'bark', 'soil'); mill(3.9, -96.2, 'cream', 'oak'); mill(6.8, -101, 'bark', 'soil');
    // tipped jam jar pouring over the shelf side
    { const lay = new Quaternion().setFromAxisAngle(Z, Math.PI / 2 + 0.12); b.cyl(1.7, 4, { x: -9.6, y: SHELF + 1.7, z: -89.4, q: lay, color: 'jam' }); b.cyl(1.76, 1.5, { x: -10, y: SHELF + 1.7, z: -89.4, q: lay, color: 'cream', ...G }); b.cyl(1.5, 0.3, { x: -7.5, y: SHELF + 1.4, z: -89.4, q: lay, color: 'beet', ...G }); b.box(0.35, 3.6, 1.6, { x: -7.8, y: 1.6, z: -89.4, color: 'jam', ...G, round: 0.16 }); }
    // butter dish
    b.box(3.2, 0.3, 4.2, { x: -9.9, y: SHELF + 0.15, z: -100, color: 'white' }); b.box(2, 1.3, 3.2, { x: -9.9, y: SHELF + 0.95, z: -100, color: 'butter' });
    const hop = BIS.map(([x, z]) => add({ x, y: 0.32, z, spread: 0.25, act: 'jump' })), d0 = add({ x: -1, y: 0, z: -85.6, spread: 0.8, act: 'jump' }), d3 = add({ x: -1.6, y: 0, z: -105.2, spread: 1.5, r: 2 });
    const u0 = add({ x: 4.6, y: 0, z: -85.8, spread: 0.8 }), u1 = add({ x: 4.5, y: 0, z: -91.4, spread: 0.5, r: 1.8 }), u2 = add({ x: 6.3, y: 0, z: -96.2, spread: 0.4, r: 1.8 }), u4 = add({ x: 4.7, y: 0, z: -101, spread: 0.5, r: 1.8 }), u3 = add({ x: 5, y: 0, z: -104.8, spread: 1, r: 2 });
    nav[T[3][0]].next = [d0]; nav[T[3][1]].next = [d0, u0]; nav[T[3][2]].next = [u0, u0, d0]; nav[d0].next = [hop[0]]; hop.forEach((n, i) => (nav[n].next = [hop[i + 1] ?? d3])); nav[u0].next = [u1]; nav[u1].next = [u2]; nav[u2].next = [u4]; nav[u4].next = [u3];

    // ================================================================ E. over the sink
    cp(-106.2, 17.2, 0, 1.8);
    const GZ = [-112.9, -118.5, -124.1], bx = (i: number) => (t: number) => 0.2 + 3.4 * Math.sin((t / 5) * TAU + i * 1.9);
    // boards gliding sideways
    GZ.forEach((z, i) => {
      const body = b.body(0, 0, z), p = new Vector3(), at = bx(i);
      body.box(4.4, 0.55, 3.6, { y: -0.275, color: ['honey', 'oak', 'terracotta'][i] }); body.box(4.2, 0.04, 0.14, { ...FLAT, y: 0.01, z: 1.3, color: 'bark' }); body.box(4.2, 0.04, 0.14, { ...FLAT, y: 0.01, z: -1.3, color: 'bark' }); body.cyl(0.4, 0.04, { ...G, x: 1.7, y: 0.012, color: 'bark' });
      b.onStep((t, dt) => body.move(p.set(at(t), 0, z), body.quat, dt));
    });
    GZ.forEach((z, i) => { const x1 = i === 1 ? 6.6 : 12.4; b.cyl(0.12, x1 + 11, { x: (x1 - 11) / 2, y: -0.9, z, rz: Math.PI / 2, color: 'steel', ...G }); if (i === 1) b.cyl(0.2, 7, { x: x1, y: -4.3, z, color: 'steel', ...G }); }); // rails they glide on
    // drawers that open in a wave: run it in one go or get shut in
    const EO = (i: number) => (t: number) => { const u = frac(t / 4 - i * 0.18); return u < 0.12 ? smooth(u / 0.12) : u < 0.56 ? 1 : u < 0.68 ? 1 - smooth((u - 0.56) / 0.12) : 0; };
    GZ.forEach((z, i) => drawer(b, { face: -10.4, top: 0, z, d: 4.2, h: 1.7, reach: 4.8, color: 'sky', fill: ['gingham', 'butter', 'leaf'][i], out: EO(i), shake: (t) => { const u = frac(t / 4 - i * 0.18); return u > 0.44 && u < 0.56 ? 1 : 0; } }));
    b.box(5, 16, 24, { x: -13, y: -4.8, z: -118.5, color: 'cream', round: 0.2 }); b.box(5.6, 0.5, 24.4, { x: -13, y: 3.3, z: -118.5, color: 'oak', ...G });
    for (const z of GZ) { b.box(0.3, 1.8, 4.6, { x: -10.45, y: 1.6, z, color: 'sky', ...G }); pip(-10.2, 1.6, z, 0.34, 'mustard'); b.box(0.3, 5.4, 4.6, { x: -10.45, y: -4.8, z, color: TILE2, ...G }); }
    // the big bounce: sponge, mug, far side
    const mugX = (t: number) => 9.2 + 1.5 * Math.sin((t / 3.6) * TAU); sponge(b, 9.4, 0.18, -107.6, 3.2, 2.6, 20, 'carrot');
    {
      const mug = b.body(mugX(0), 0, -117.4), p = new Vector3(), q = new Quaternion(), t = new Mesh(new TorusGeometry(1.4, 0.35, 10, 20), mat('tomato')); t.castShadow = true;
      mug.cyl(1.7, 8, { y: -4.52, color: 'tomato' }); mug.cyl(1.77, 0.3, { y: -0.62, color: 'cream', ...G }); mug.decor(t, 2, -3.2, 0); mug.box(2.6, 0.26, 2.6, { y: -0.42, color: 'moss', ...G, round: 0.1 });
      mug.box(2.5, 0.6, 2.5, { y: -0.12, color: 'carrot', round: 0.16, surface: { bounce: 20 }, tag: 'bouncer' });
      b.onStep((t, dt) => mug.move(p.set(mugX(t), 0, -117.4), q.setFromAxisAngle(Z, Math.cos((t / 3.6) * TAU) * -0.05), dt));
    }
    // basin, suds, tap
    b.box(1.4, 9, 21, { x: 13, y: -5.2, z: -118.5, color: 'white', ...G, round: 0.4 }); for (const z of [-108.6, -128.4]) b.box(24, 9, 1, { x: 1, y: -6.2, z, color: 'white', ...G, round: 0.3 });
    b.box(24, 0.4, 20, { x: 1, y: -7.6, z: -118.5, color: 'sky', ...G });
    for (let i = 0; i < 26; i++) { const r = b.rng.range(0.5, 1.5); blob(b.rng.range(-9, 11), -7.4, b.rng.range(-127, -110), r, r * 0.55, r, 'white'); }
    b.cyl(0.8, 5, { x: -12.4, y: 5.8, z: -115.7, color: 'steel', ...G });
    { const t = new Mesh(new TorusGeometry(4, 0.62, 12, 24, Math.PI), mat('steel')); t.castShadow = true; b.decor(t, -8.4, 8, -115.7); b.cyl(0.75, 1.2, { x: -4.4, y: 7.5, z: -115.7, color: 'steel', ...G }); for (const s of [-1, 1]) b.capsule(0.35, 1.6, { x: -12.4, y: 6.4, z: -115.7 + s * 1.6, rx: Math.PI / 2, color: s > 0 ? 'tomato' : 'denim', ...G }); }
    {
      const N = 16, bub = new InstancedMesh(SPH, new MeshStandardMaterial({ color: '#dff6ff', transparent: true, opacity: 0.45, roughness: 0.15, depthWrite: false }), N + 1), M = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3(); bub.frustumCulled = false; b.decor(bub);
      const seed = Array.from({ length: N }, () => [b.rng.range(-8, 11), b.rng.range(-127, -110), b.rng.range(0.15, 0.5), b.rng(), b.rng.range(0.05, 0.11)]);
      b.onFrame((t) => { seed.forEach(([x, z, r, ph, v], i) => { const u = frac(t * v + ph), k = r * Math.min(1, u * 8) * (u > 0.97 ? 1.35 : 1); bub.setMatrixAt(i, M.compose(p.set(x + Math.sin(t + i) * 0.7, -7 + u * 13, z), q, s.set(k, k, k))); }); const u = frac(t / 1.6); bub.setMatrixAt(N, M.compose(p.set(-4.4, 6.9 - 14 * u * u, -115.7), q, s.set(0.22, 0.34, 0.22))); bub.instanceMatrix.needsUpdate = true; });
    }
    const wet = new Map<number, number>(); b.zone(26, 1.4, 21, 1, -6.9, -118.5, (c) => { if (b.t - (wet.get(c.id) ?? -9) > 1) { wet.set(c.id, b.t); b.world.emit('splash', c, 1); } });
    // nav: three ways over. Board nodes follow the boards.
    const eB = add({ x: 0.2, y: 0, z: -104.8, spread: 2.5, r: 2 }), eD = add({ x: -7.4, y: 0, z: -105.6, spread: 0.6, r: 1.4 }), eS = add({ x: 9.4, y: 0, z: -104.6, spread: 0.4, r: 1.1 });
    nav[d3].next = [eB, eD]; nav[u3].next = [eB, eB, eS];
    const onto = (i: number) => (t: number) => Math.abs(bx(i)(t + 0.45) - (i ? bx(i - 1)(t) : 0.2)) < 3.2;
    const track = (i: number, z: number, o: Partial<NavNode>): NavNode => ({ y: 0, z, spread: 0.5, act: 'jump', ...o, get x() { const me = i < 0 ? 0.2 : bx(i)(b.t); return i > 1 ? me : clamp(bx(i + 1)(b.t + 0.45), me - (i < 0 ? 4 : 1.7), me + (i < 0 ? 4 : 1.7)); } });
    const e0 = add(track(-1, -108.4, { go: onto(0) })), e1 = add(track(0, -114.2, { go: onto(1) })), e2 = add(track(1, -119.8, { go: onto(2) })), e3 = add(track(2, -125.4, {}));
    nav[eB].next = [e0]; nav[e0].next = [e1]; nav[e1].next = [e2]; nav[e2].next = [e3];
    const open = (i: number) => (t: number) => during(t + 0.2, 0.5, (s) => EO(i)(s) > 0.8);
    const f0 = add({ x: -7.6, y: 0, z: -108.4, act: 'jump', spread: 0.6, go: (t) => EO(0)(t + 0.25) > 0.8 && EO(0)(t + 1) > 0.9 }), f1 = add({ x: -7.6, y: 0, z: -114.4, act: 'jump', spread: 0.6, go: open(1) }), f2 = add({ x: -7.6, y: 0, z: -120, act: 'jump', spread: 0.6, go: open(2) }), f3 = add({ x: -7.4, y: 0, z: -125.6, act: 'jump', spread: 0.6 });
    nav[eD].next = [f0]; nav[f0].next = [f1]; nav[f1].next = [f2]; nav[f2].next = [f3];
    const s0 = add({ x: 9.4, y: 0.2, z: -107.4, spread: 0.2, r: 1.5 }), s1 = add({ y: 0.2, z: -117.4, spread: 0.1, r: 1.2, get x() { return mugX(b.t + 0.3); } }); nav[eS].next = [s0]; nav[s0].next = [s1];
    const land = add({ x: 1, y: 0, z: -130, spread: 2, r: 2 }); nav[e3].next = [land]; nav[f3].next = [land]; nav[s1].next = [land];

    // ================================================================ F. spice drawers
    slab(-14, 11.6, -128, -133); slab(6.6, 11.6, -126.4, -130); slab(-9, 5.2, -131, -160); cupboards(11.6, -127.5, -133); cupboards(5.2, -133, -160);
    cp(-130.6, 9, 0, 1);
    const FZ = [-136.2, -142.2, -148.2, -154.2], FP = 2.7, FF = -4.4;
    const fu = (i: number) => (t: number) => frac(t / FP - [0, 0.45, 0.2, 0.68][i]);
    const punch = (i: number) => (t: number) => { const u = fu(i)(t); return u < 0.4 ? 0 : u < 0.6 ? 0.07 * smooth((u - 0.4) / 0.08) : u < 0.68 ? lerp(0.07, 1, smooth((u - 0.6) / 0.08)) : u < 0.78 ? 1 : 1 - smooth((u - 0.78) / 0.22); };
    b.box(5.6, 7.2, 25.4, { x: FF - 2.85, y: 3.6, z: -145.2, color: 'bark', round: 0.25 }); b.box(6.4, 0.5, 26.2, { x: FF - 2.7, y: 7.4, z: -145.2, color: 'oak' });
    FZ.forEach((z, i) => {
      drawer(b, { face: FF + 0.25, top: 1.65, z, d: 4.2, h: 1.55, reach: 7.6, color: ['tomato', 'mustard', 'moss', 'denim'][i], fill: ['soil', 'honey', 'leaf', 'plum'][i], knock: 12, out: punch(i), shake: (t) => { const u = fu(i)(t); return u > 0.4 && u < 0.6 ? 1 : 0; } });
      b.box(8.2, 0.04, 0.14, { ...FLAT, x: FF + 4.1, y: 0.01, z: z + 2.2, color: 'clay' }); b.box(8.2, 0.04, 0.14, { ...FLAT, x: FF + 4.1, y: 0.01, z: z - 2.2, color: 'clay' });
      for (let r = 0; r < 2; r++) for (const s of [-1, 1]) { b.box(0.3, 2.1, 2.5, { x: FF + 0.05, y: 3.2 + r * 2.4, z: z + s * 1.45, color: ['cream', 'butter', 'sprout', 'turnip'][(i + r + (s > 0 ? 1 : 0)) % 4], ...G }); pip(FF + 0.3, 3.2 + r * 2.4, z + s * 1.45, 0.27, 'mustard'); }
    });
    for (const z of [-136.2, -148.2]) for (const s of [-1, 1]) b.box(1.1, 1.1, 1.1, { x: 4.6, y: 0.55, z: z + s * 0.75, ry: s * 0.12, color: 'white', round: 0.12 }); // sugar cubes: a lucky backstop
    for (const [x, y, z, c] of [[-7, 7.65, -136, 'jam'], [-6.6, 7.65, -141, 'mustard'], [-7.2, 7.65, -150, 'moss'], [-6.8, 7.65, -154, 'honey']] as const) { b.cyl(1.3, 2.8, { x, y: y + 1.4, z, color: c, ...G }); b.cyl(1.4, 0.6, { x, y: y + 3, z, color: 'cream', ...G }); }
    const shut = (i: number) => (t: number) => during(t, 0.6, (s) => { const u = fu(i)(s); return u < 0.57 || u > 0.95; });
    let prev = land;
    [-133.1, -139.2, -145.2, -151.2, -157.6].forEach((z, i) => { const n = add({ x: i ? 0.2 : 0.4, y: 0, z, r: 1.1, spread: i ? 2.2 : 2, go: i < 4 ? shut(i) : undefined }); nav[prev].next = [n]; prev = n; });

    // ================================================================ G. cookbook climb
    slab(-9, 9, -157.8, -166); cupboards(9, -158, -200); cp(-159.8, 11);
    const H = 1.3, END = -200, book = (i: number, c: string, x: number, w: number, y: number, z0: number, z1: number) => {
      const d = z0 - z1, z = (z0 + z1) / 2, o = { x, z, ghost: true } as const;
      b.box(i < 0 ? w : 14.2, H, d, { x: i < 0 ? x : 0, y: y + H / 2, z, hidden: true }); // flush sides, or bots and people perch on slivers
      b.box(w, 0.2, d, { ...o, y: y + H - 0.1, color: c, round: 0.08 }); b.box(w, 0.2, d, { ...o, y: y + 0.1, color: c, round: 0.08 });
      b.box(w - 0.5, H - 0.36, d - 0.4, { ...o, y: y + H / 2, z: z - 0.1, color: PAGE, round: 0.02 }); b.box(w, H - 0.04, 0.5, { ...o, y: y + H / 2, z: z0 - 0.2, color: c, round: 0.22 });
      for (const s of [-1, 1]) b.box(0.28, H - 0.02, 0.5, { ...o, x: x + s * (w / 2 - (w > 6 ? 1 : 0.35)), y: y + H / 2, z: z0 - 0.17, color: 'butter', round: 0.1 });
      if (i >= 0) word(b.root, i, 9.5, 0.9, x, y + H / 2, z0 + 0.06);
      b.box(w - 1.4, 0.03, 0.2, { ...o, y: y + H + 0.005, z: z0 - 0.75, color: 'butter', round: 0 });
    };
    const R1z = -163.4, R2z = -169.4, R3z = -175, R4z = -181, SL = -5.2, SR = 5.2;
    book(0, 'beet', 0, 14.6, 0, R1z, END); book(1, 'denim', 0.2, 14.2, H, R2z, END); book(2, 'mustard', -0.1, 14, 2 * H, R2z - 0.05, END); book(3, 'moss', 0.1, 13.8, 3 * H, R3z, END); book(4, 'tomato', -0.1, 13.6, 4 * H, R4z, END); book(5, 'plum', 0, 13.4, 5 * H, R4z - 0.05, END);
    book(-1, 'sprout', SL, 3.8, H, R2z + 2.8, R2z); book(-1, 'turnip', SR, 3.8, 4 * H, R4z + 2.8, R4z); // the way up the tall steps
    // cherry tomatoes tumbling down both sides
    const r = 0.9, tumble = (x: number, side: number, steps: [number, number][]): [number, number, number][] => {
      let y = 6 * H; const p: [number, number, number][] = [[x, y + r, -189]];
      for (const [z, to] of steps) { p.push([x, y + r, z + 0.25], [x, to + r, z + 0.95]); y = to; }
      const z = steps[steps.length - 1][0] + 1.7; p.push([x, y + r, z], [side * 10.6, y + r, z], [side * 11.6, -10, z]); return p;
    };
    const roll = { r, every: 5, speed: 6.4, knock: 6, color: 'tomato', xJitter: 0.8 };
    rollers(b, { ...roll, path: tumble(SL + 0.6, -1, [[R4z, 4 * H], [R3z, 3 * H], [R2z, 2 * H], [R2z + 2.8, H]]), phase: 0 }); rollers(b, { ...roll, path: tumble(SR - 0.6, 1, [[R4z, 5 * H], [R4z + 2.8, 4 * H], [R3z, 3 * H], [R2z, H]]), phase: 0.5 });
    // wobbling jelly on a saucer: land on it and skip the first tall step
    const jx = (t: number) => 3.6 + 2 * Math.sin((t / 4.2) * TAU), JZ = R2z + 2.2;
    {
      const body = b.body(jx(0), H + 0.75, JZ), p = new Vector3(); let sq = 0; const { collider } = body.cyl(1.15, 0.7, { y: -0.35, color: 'radish', surface: { bounce: 17.5 }, tag: 'bouncer' }); body.cyl(0.8, 0.25, { y: 0.08, color: 'radish', ...G }); body.cyl(1.6, 0.12, { y: -0.67, color: 'cream' });
      collider!.onTouch = (_c, n) => { if (n.y > 0.5) sq = 1; }; b.onStep((t, dt) => body.move(p.set(jx(t), H + 0.75, JZ), body.quat, dt));
      b.onFrame((t, dt) => { sq = Math.max(0, sq - dt * 2); const k = 1 - Math.sin(sq * 14) * sq * 0.35 + Math.sin(t * 5) * 0.04; body.node.scale.set(2 - k, k, 2 - k); });
    }
    const g0 = add({ x: 0, y: 0, z: R1z + 1.4, act: 'jump', spread: 4 }); nav[prev].next = [g0];
    const gl = add({ x: SL, y: H, z: R2z + 4.2, act: 'jump', spread: 1 }), gl2 = add({ x: SL, y: 2 * H, z: R2z + 1.4, act: 'jump', spread: 1 }), gl3 = add({ x: SL + 0.6, y: 3 * H, z: R2z - 1.4, spread: 1 }), gb = add({ x: 1.5, y: 3 * H, z: R3z + 1.4, act: 'jump', spread: 3 });
    const gj0 = add({ y: H, z: JZ + 2.4, act: 'jump', spread: 0.2, go: (t) => Math.abs(jx(t + 0.4) - jx(t)) < 1.4, get x() { return jx(b.t + 0.3); } }), gj = add({ y: H + 0.75, z: JZ, r: 1.3, spread: 0.1, get x() { return jx(b.t); } });
    nav[g0].next = [gl, gl, gj0]; nav[gl].next = [gl2]; nav[gl2].next = [gl3]; nav[gl3].next = [gb]; nav[gj0].next = [gj]; nav[gj].next = [gb];
    const gr = add({ x: SR, y: 4 * H, z: R4z + 4.2, act: 'jump', spread: 1 }), gr2 = add({ x: SR, y: 5 * H, z: R4z + 1.4, act: 'jump', spread: 1 }); nav[gb].next = [gr]; nav[gr].next = [gr2]; prev = add({ x: SR - 0.8, y: 6 * H, z: R4z - 1.6, spread: 1 }); nav[gr2].next = [prev];
    // cookie tin on its side: the arch you run into
    const TY = 6 * H, tin = mat('tomato', { side: DoubleSide }), mouth = -189.4;
    { const m = new Mesh(new CylinderGeometry(5.6, 5.6, 8, 40, 1, true), tin); m.rotation.x = Math.PI / 2; m.castShadow = true; m.position.set(0, TY + 3.7, mouth - 4); b.root.node.add(m); }
    for (const [rr, tube, z, c] of [[5.7, 0.42, mouth, 'butter'], [5.68, 0.16, mouth - 1.4, 'cream'], [5.68, 0.16, mouth - 6.6, 'cream']] as const) { const m = new Mesh(new TorusGeometry(rr, tube, 10, 44), mat(c)); m.castShadow = true; b.decor(m, 0, TY + 3.7, z); }
    b.cyl(5.6, 0.3, { x: 0, y: TY + 3.7, z: mouth - 8, rx: Math.PI / 2, color: 'butter' });
    for (let i = 0; i < 10; i++) { const a = -0.35 + (i / 9) * (Math.PI + 0.7); pip(Math.cos(a) * 5.7, TY + 3.7 + Math.sin(a) * 5.7, mouth + 0.35, 0.36, i % 2 ? 'tomato' : 'cream'); }
    const cookie = (x: number, yy: number, z: number, R: number, rx = 0, rz = 0) => { const q = new Quaternion().setFromAxisAngle(X, rx).multiply(new Quaternion().setFromAxisAngle(Z, rz)); b.cyl(R, 0.5, { x, y: yy, z, q, color: 'honey', ...G }); for (let i = 0; i < 6; i++) { const a = i * 1.9, d = R * (0.25 + (i % 3) * 0.24), v = new Vector3(Math.sin(a) * d, 0.24, Math.cos(a) * d).applyQuaternion(q); pip(x + v.x, yy + v.y, z + v.z, R * 0.12, 'soil'); } };
    for (let i = 0; i < 4; i++) { cookie(-3.4, TY + 0.25 + i * 0.5, mouth - 5.8, 1.3); cookie(3.5, TY + 0.25 + i * 0.5, mouth - 5.6, 1.3); } cookie(0, TY + 1.9, mouth - 7, 1.9, 1.25); cookie(-1.8, TY + 4.2, mouth - 7.4, 1.5, 1.45); cookie(2, TY + 4.4, mouth - 7.4, 1.6, 1.4);
    for (let i = 0; i < 9; i++) for (let k = 0; k < 2; k++) b.box(1, 0.05, 0.9, { ...FLAT, x: -4 + i, y: TY + 0.03, z: mouth + 0.2 - k * 0.9, color: (i + k) % 2 ? 'ink' : 'white' });
    b.box(6.4, 1.5, 0.35, { x: 0, y: TY + 10.1, z: mouth + 0.1, color: 'denim', ...G }); word(b.root, 7, 5.8, 1.15, 0, TY + 10.1, mouth + 0.29);
    b.finishLine(0, TY, mouth - 1.6, 10, 3.4, 7);
    add({ x: 0, y: TY, z: -186, spread: 2.5, r: 2 }); nav[prev].next = [nav.length - 1]; add({ x: 0, y: TY, z: mouth - 2.4, spread: 1.5 });
    b.path(nav);

    // ================================================================ dressing on the shelf and wall
    const jar = (x: number, z: number, r: number, h: number, c: string, lid: string, label = 'cream') => { b.cyl(r, h, { x, y: SHELF + h / 2, z, color: c }); b.cyl(r * 1.02, h * 0.4, { x, y: SHELF + h * 0.42, z, color: label, ...G }); b.cyl(r * 1.08, 0.5, { x, y: SHELF + h + 0.2, z, color: lid, ...G }); };
    jar(-10.6, 11.6, 1.7, 4.6, 'terracotta', 'cream', 'butter'); jar(-10.4, 6.6, 1.7, 4.2, 'honey', 'gingham'); jar(-11.2, 2.4, 1.5, 3.2, 'moss', 'mustard'); jar(-10.2, -0.8, 1.2, 2.4, 'beet', 'oak');
    // egg box
    b.box(4.2, 1, 6.4, { x: -10.7, y: SHELF + 0.5, z: -11.9, color: 'turnip' }); for (let i = 0; i < 2; i++) for (let k = 0; k < 3; k++) blob(-11.7 + i * 2, SHELF + 1.35, -13.9 + k * 2, 0.85, 1.15, 0.85, (i + k) % 3 ? TILE2 : 'white');
    // crock of utensils
    b.cyl(2, 3.8, { x: -10.8, y: SHELF + 1.9, z: -18, color: 'denim' }); b.cyl(2.12, 0.5, { x: -10.8, y: SHELF + 3.7, z: -18, color: 'cream', ...G });
    for (const [dx, dz, tz, c] of [[-0.6, 0.5, 0.18, 'oak'], [0.7, 0.2, -0.22, 'honey'], [0, -0.8, 0.05, 'oak']] as const) { b.cyl(0.2, 7, { x: -10.8 + dx * 1.6, y: SHELF + 6, z: -18 + dz * 1.4, rz: tz, color: c, ...G }); blob(-10.8 + dx * 1.6 - Math.sin(tz) * 3.9, SHELF + 9.7, -18 + dz * 1.4, 0.95, 1.4, 0.4, c); }
    // herb pots
    const herb = (x: number, z: number) => { b.cyl(1.3, 2, { x, y: SHELF + 1, z, color: 'terracotta' }); b.cyl(1.5, 0.5, { x, y: SHELF + 2, z, color: 'clay', ...G }); for (let i = 0; i < 11; i++) { const a = i * 2.4, d = 0.35 + (i % 4) * 0.33; blob(x + Math.sin(a) * d, SHELF + 2.7 + ((i * 7) % 5) * 0.42, z + Math.cos(a) * d, 0.72, 0.5, 0.72, i % 3 ? 'leaf' : 'moss'); } };
    herb(-10.6, -21.9); herb(-10.8, -105.6);
    // cheese, lemons, bread bin (blocks the shelf)
    b.box(4, 2.2, 3, { x: -10.8, y: SHELF + 1.1, z: -25.6, color: 'butter' }); for (const [x, yy, z] of [[-9.1, 1.4, -24.05], [-10.4, 0.7, -24.05], [-11.8, 1.5, -24.05]] as const) b.sphere(0.35, { x, y: SHELF + yy, z, color: 'mustard', ...G });
    for (const [x, z] of [[-9.6, -29.5], [-11.8, -30.3], [-10.6, -32]] as const) { b.sphere(1.05, { x, y: SHELF + 1, z, color: 'butter' }); b.sphere(0.3, { x: x + 0.95, y: SHELF + 1, z, color: 'butter', ...G }); }
    b.box(5.6, 4.6, 7, { x: -10.9, y: SHELF + 2.3, z: -38.4, color: 'sprout', round: 1 }); b.box(5.8, 0.3, 7.2, { x: -10.9, y: SHELF + 1.3, z: -38.4, color: 'moss', ...G }); b.capsule(0.22, 2, { x: -8, y: SHELF + 2.6, z: -38.4, rx: Math.PI / 2, color: 'mustard', ...G });
    // the high road past the chopping board: hop up from the left pin
    for (const [x, z, h, c, l] of [[-12.4, -57, 2.6, 'mustard', 'tomato'], [-9.6, -62.5, 2.2, 'beet', 'cream'], [-12.2, -68, 3, 'leaf', 'oak'], [-9.7, -73.5, 2.4, 'carrot', 'denim'], [-12.3, -79, 2.8, 'plum', 'butter']] as const) jar(x, z, 1.2, h, c, l);
    for (let i = 0; i < 7; i++) b.box(1.2, 0.04, 0.5, { ...FLAT, x: i % 2 ? -11.6 : -10.4, y: SHELF + 0.01, z: -48 - i * 5.4, ry: i % 2 ? 0.5 : -0.5, color: 'butter' });
    // toaster (end of the high road)
    b.box(4.8, 4, 4.4, { x: -11.2, y: SHELF + 2, z: -95, color: 'gingham', round: 0.9 }); for (const s of [-1, 1]) { b.box(3.4, 0.2, 0.8, { x: -11.2, y: SHELF + 3.95, z: -95 + s * 0.9, color: 'ink', ...G }); b.box(2.8, 2.2, 0.5, { x: -11.2, y: SHELF + 4.3, z: -95 + s * 0.9, color: 'oak', ...G, round: 0.24 }); } b.sphere(0.35, { x: -8.7, y: SHELF + 2.4, z: -95, color: 'cream', ...G });
    // rail with swaying ladles
    b.cyl(0.14, 60, { x: -12.9, y: 13, z: -32, rx: Math.PI / 2, color: 'steel', ...G });
    for (const [z, c, k] of [[-6, 'steel', 0], [-27, 'mustard', 1], [-48, 'steel', 2]] as const) { const m = b.body(-12.9, 13, z); m.cyl(0.13, 4.4, { y: -2.2, color: c, ...G }); m.sphere(0.95, { y: -4.9, color: c, ...G }); b.onFrame((t) => { m.node.rotation.x = Math.sin(t * 1.3 + k) * 0.12; }); }
    // beside the books
    for (const [x, z, c] of [[-8.3, -164.8, 'butter'], [8.3, -164.8, 'sprout']] as const) { b.sphere(0.9, { x, y: 0.85, z, color: c, ...G }); }

    b.killY = -8.6;
    b.flyover = [
      { from: [11, 17, -168], look: [0, 9, -192] }, { from: [15, 11, -136], look: [-2, 1, -150] }, { from: [16, 10, -104], look: [0, 0, -120] },
      { from: [14, 9, -60], look: [-1, 1, -74] }, { from: [12, 8, -22], look: [-1, 1, -38] }, { from: [8, 11, -4], look: [-1, 1, -18] }, { from: [0, 5.5, 13], look: [0, 1.5, -8] },
    ];
  },
};
export default level;
