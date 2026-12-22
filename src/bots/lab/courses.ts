/** Torture courses for the bots. Nav is written the way a level author would: node coordinates, acts, a few go() gates. */
import { Vector3 } from 'three';
import * as K from '../../kit';
import type { Level, NavNode } from '../../kit/level';
import type { LevelDef, LevelKind } from '../../levels/types';

const course = (id: string, build: (b: Level) => void, kind: LevelKind = 'race', duration = 150): LevelDef => ({ id, name: id, tagline: '', hint: '', kind, duration, theme: 'garden', build });
/** Deck of depth d starting at z going to -z, returns the far edge. */
const deck = (b: Level, z: number, d: number, w = 12, x = 0, y = 0) => { b.floor(x, z - d / 2, w, d, y); return z - d; };
const start = (b: Level) => { deck(b, 16, 20, 14); b.spawnGrid(0, 0, 2, 8); return -4; };
const end = (b: Level, z: number, nav: NavNode[], y = 0, x = 0) => { deck(b, z, 18, 14, x, y); b.checkpoint(x, y, z - 2, 10); nav.push({ x, y, z: z - 3, spread: 4 }, { x, y, z: z - 14, spread: 4 }); b.finishLine(x, y, z - 13, 14, 3); b.path(nav); };

/** Static gaps, widening. The last two need flutter. */
const gaps = course('gaps', (b) => {
  let z = start(b); const nav: NavNode[] = [];
  [3, 4, 4.5, 5, 5.5, 6.5, 7.5].forEach((g, i) => { nav.push({ x: 0, y: 0, z, act: g > 6 ? 'flutter' : 'jump', spread: 4 }); z -= g; b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 3, spread: 4 }); z = deck(b, z, i % 2 ? 8 : 10, 12); });
  nav.push({ x: 0, y: 0, z, act: 'jump', spread: 4 }); end(b, z - 4, nav);
});
/** Side-to-side platforms, then ferries that must be waited for and ridden. */
const movers = course('movers', (b) => {
  let z = start(b); const nav: NavNode[] = [];
  nav.push({ x: 0, y: 0, z, act: 'jump', spread: 3 });
  K.mover(b, { path: [[-4, 0, z - 6], [4, 0, z - 6]], period: 6, size: [5, 0.8, 5] }); nav.push({ x: 0, y: 0, z: z - 6 }); nav.push({ x: 0, y: 0, z: z - 8.3, act: 'jump', spread: 1.5 });
  K.mover(b, { path: [[4, 0, z - 15], [-4, 0, z - 15]], period: 7, size: [5, 0.8, 5] }); nav.push({ x: 0, y: 0, z: z - 15 }); nav.push({ x: 0, y: 0, z: z - 17.3, act: 'jump', spread: 1.5 });
  z -= 21; b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 4, spread: 3 }); z = deck(b, z, 10);
  // two ferries, half a period apart
  const e = z; for (const s of [-1, 1]) K.mover(b, { path: [[s * 3.5, 0, e - 4], [s * 3.5, 0, e - 16]], period: 8, phase: s > 0 ? 0.5 : 0, size: [5, 0.8, 5], hold: 0.25 });
  const at = nav.length; nav.push({ x: 0, y: 0, z: e + 3, spread: 4, next: [at + 1, at + 4] });
  for (const s of [-1, 1]) nav.push({ x: s * 3.5, y: 0, z: e, act: 'jump', spread: 1.5 }, { x: s * 3.5, y: 0, z: e - 4 }, { x: s * 3.5, y: 0, z: e - 18, act: 'jump', next: [at + 7] });
  z -= 21; end(b, z, nav);
});
/** Low bars to jump, high bars to run under, both at once, on decks you can be knocked off. */
const spinners = course('spinners', (b) => {
  let z = start(b); const nav: NavNode[] = [];
  const S = [[1.2, 0.55], [-1.5, 0.55], [1.6, 1.85], [1.3, 0.55]] as const;
  for (const [sp, h] of S) { nav.push({ x: 0, y: 0, z, act: 'jump', spread: 4 }); z -= 3.5; b.checkpoint(0, 0, z - 1.5, 9); const c = z - 9; z = deck(b, z, 18, 11); K.spinner(b, { at: [0, 0, c], len: 5.5, speed: sp, height: h }); nav.push({ x: 0, y: 0, z: c + 7, spread: 4 }, { x: 3, y: 0, z: c, spread: 1.4 }, { x: 0, y: 0, z: c - 6, spread: 3 }); }
  K.spinner(b, { at: [-7, 0, z + 9], len: 11, speed: -1.1, height: 1.9, arms: 1 });
  nav.push({ x: 0, y: 0, z, act: 'jump', spread: 4 }); end(b, z - 4, nav);
});
/** Weights over a 5 m bridge. */
const pendulums = course('pendulums', (b) => {
  let z = start(b); const nav: NavNode[] = [{ x: 0, y: 0, z: z + 1, spread: 2 }]; const z0 = z; z = deck(b, z, 34, 5); b.checkpoint(0, 0, z0 - 17, 5);
  [0, 0.3, 0.55, 0.8].forEach((p, i) => { K.pendulum(b, { at: [0, 9, z0 - 6 - i * 7.5], len: 7.8, r: 1, arc: 0.8, period: 2.8 + i * 0.2, phase: p }); nav.push({ x: 0, y: 0, z: z0 - 9.5 - i * 7.5, spread: 1.6 }); });
  end(b, z, nav);
});
/** Pushers from the sides of a 7 m deck, then slammers. Half the slammers have go() gates and half do not. */
const smash = course('smash', (b) => {
  let z = start(b); const nav: NavNode[] = []; const z0 = z; z = deck(b, z, 62, 7);
  for (let i = 0; i < 4; i++) { const s = i % 2 ? 1 : -1, pz = z0 - 6 - i * 6; K.pusher(b, { at: [s * 5.2, 1, pz], dir: [-s, 0, 0], reach: 5, size: [3, 1.6, 2.6], period: 2.6 + i * 0.3, phase: i * 0.21 }); nav.push({ x: 0, y: 0, z: pz + 3, spread: 2 }); }
  b.checkpoint(0, 0, z0 - 28, 7);
  for (let i = 0; i < 4; i++) { const pz = z0 - 34 - i * 7, sl = K.slammer(b, { at: [0, 0, pz], size: [7, 1.4, 3], period: 3 + i * 0.3, phase: i * 0.27 }); nav.push({ x: 0, y: 0, z: pz + 3.2, spread: 2.4, go: i < 2 ? (t) => !sl.down(t) && !sl.down(t + 0.5) : undefined }); }
  end(b, z, nav);
});
/** Lily pads that sink and crackers that crumble. */
const pads = course('pads', (b) => {
  let z = start(b); const nav: NavNode[] = [{ x: 0, y: 0, z, act: 'jump', spread: 3 }];
  for (let i = 0; i < 6; i++) { z -= i ? 4.6 : 4.3; for (const x of [-4.5, 0, 4.5]) K.sinker(b, { at: [x, 0, z], r: 1.7, depth: 5, sink: 1 }); const a = nav.length; nav.push({ x: i % 2 ? 0 : -4.5, y: 0, z, act: 'jump', spread: 0.6, next: i < 5 ? [a + 2, a + 3] : [a + 2] }, { x: i % 2 ? 4.5 : 0, y: 0, z, act: 'jump', spread: 0.6, next: i < 5 ? [a + 2, a + 3] : [a + 2] }); if (!i) nav[0].next = [1, 2]; }
  { const a = nav.length; nav[a - 2].next = nav[a - 1].next = [a]; }
  z -= 4.2; b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 3, spread: 3 }); z = deck(b, z, 9); nav.push({ x: 0, y: 0, z, act: 'jump', spread: 3 });
  for (let i = 0; i < 4; i++) { z -= 5.5; for (const x of [-3.6, 0, 3.6]) K.crumbler(b, { at: [x, 0, z], size: [3.4, 0.5, 3], delay: 0.9, respawn: 2.5 }); nav.push({ x: 0, y: 0, z: z - 1.2, act: 'jump', spread: 3.6 }); }
  end(b, z - 4.6, nav);
});
/** Logs both ways, belts with and against, turntables, butter with a bend in it. */
const rolling = course('rolling', (b) => {
  let z = start(b); const nav: NavNode[] = [{ x: 0, y: 0, z, act: 'jump', spread: 3 }];
  for (let i = 0; i < 2; i++) { z -= 4; K.log(b, { at: [0, -1.2, z], r: 1.5, len: 11, axis: 'x', speed: i ? -1.6 : 1.6 }); nav.push({ x: 0, y: 0.3, z: z - 0.4, act: 'jump', spread: 3 }); z -= 1.2; }
  z -= 3; b.checkpoint(0, 0, z - 2, 9); nav.push({ x: 0, y: 0, z: z - 3, spread: 2 }); z = deck(b, z, 8); nav.push({ x: 0, y: 0, z: z + 0.5, spread: 0.3, act: 'jump' });
  K.log(b, { at: [0, -1.4, z - 9], r: 1.7, len: 15, axis: 'z', speed: 0.9 }); nav.push({ x: 0, y: 0.3, z: z - 4, spread: 0.2 }, { x: 0, y: 0.3, z: z - 16.3, spread: 0.2, act: 'jump' }); z -= 19;
  b.checkpoint(0, 0, z - 2, 9); nav.push({ x: 0, y: 0, z: z - 3, spread: 3 }); z = deck(b, z, 7);
  K.belt(b, { at: [-3, 0, z - 8], size: [5.8, 1, 16], velocity: [0, 0, 4] }); K.belt(b, { at: [3, 0, z - 8], size: [5.8, 1, 16], velocity: [3, 0, -3] }); const a = nav.length;
  nav.push({ x: 0, y: 0, z: z + 1, spread: 3, next: [a + 1, a + 2] }, { x: -3, y: 0, z: z - 15, spread: 1.6, next: [a + 3] }, { x: 3, y: 0, z: z - 15, spread: 1.2, next: [a + 3] }); z -= 16;
  nav.push({ x: 0, y: 0, z: z - 3, spread: 3 }); z = deck(b, z, 5); K.turntable(b, { at: [0, 0, z - 5.4], r: 5, speed: 1.3 }); K.turntable(b, { at: [0, 0, z - 15.8], r: 5, speed: -1.6 });
  nav.push({ x: 0, y: 0, z: z - 5.4 }, { x: 0, y: 0, z: z - 15.8 }); z -= 21.2; b.checkpoint(0, 0, z - 2, 9); nav.push({ x: 0, y: 0, z: z - 3, spread: 2 }); z = deck(b, z, 5);
  b.floor(0, z - 6, 8, 12, 0, { surface: 'butter' }); b.floor(5, z - 15, 18, 6, 0, { surface: 'butter' }); nav.push({ x: 0, y: 0, z: z - 13, spread: 1.5, r: 2.5 }, { x: 10, y: 0, z: z - 15, spread: 1.5, r: 2.5 }); z -= 18;
  end(b, z, nav, 0, 10);
});
/** Steps, ramps, a corner, a lift. */
const climb = course('climb', (b) => {
  let z = start(b); const nav: NavNode[] = []; let y = 0;
  for (const h of [1, 1.3, 1.6]) { nav.push({ x: 0, y, z: z + 1.2, act: 'jump', spread: 4 }); y += h; nav.push({ x: 0, y, z: z - 1.5, spread: 4 }); z = deck(b, z, 5, 11, 0, y); }
  b.checkpoint(0, y, z + 2.5, 9); b.ramp([0, y, z], [0, y + 5, z - 10], 6); nav.push({ x: 0, y, z: z + 0.5, spread: 2 }); y += 5; z -= 10; nav.push({ x: 0, y, z: z - 2, spread: 2 }); deck(b, z, 7, 24, 8, y); b.checkpoint(0, y, z - 3.5, 6);
  nav.push({ x: 10, y, z: z - 3.5, spread: 2 }, { x: 17, y, z: z - 3.5, spread: 1.6 }); const lz = z - 7 - 2.6, l = K.mover(b, { path: [[17, y, lz], [17, y + 6, lz]], period: 7, hold: 0.3, size: [6, 0.6, 5] });
  nav.push({ x: 17, y, z: z - 6, spread: 1.6, go: () => l.pos.y < y + 0.9 }, { x: 17, y, z: lz, spread: 1.6 }); y += 6; end(b, lz - 2.6, nav, y, 17);
});
/** A high narrow route over a wide slow one. Falling off the first lands you on the second. */
const forks = course('forks', (b) => {
  let z = start(b); const nav: NavNode[] = [{ x: 0, y: 0, z: z + 2, spread: 3, next: [1, 6] }];
  nav.push({ x: -3, y: 0, z: z - 1, spread: 1, act: 'jump' }, { x: -3, y: 1.5, z: z - 4, spread: 0.7 }, { x: -3, y: 1.5, z: z - 14, act: 'jump', spread: 0.7 }, { x: -3, y: 1.5, z: z - 20, spread: 0.7 }, { x: -3, y: 1.5, z: z - 33, spread: 0.7, next: [9] });
  nav.push({ x: 3, y: 0, z: z - 4, spread: 3 }, { x: 3, y: 0, z: z - 18, spread: 3 }, { x: 3, y: 0, z: z - 32, spread: 3 });
  b.floor(-3, z - 9, 2.6, 11, 1.5, { h: 0.6 }); b.floor(-3, z - 25.5, 2.6, 15, 1.5, { h: 0.6 }); K.bumper(b, { at: [3, 0, z - 9], r: 0.9 }); K.bumper(b, { at: [5.5, 0, z - 15], r: 0.9 }); K.bumper(b, { at: [1, 0, z - 22], r: 0.9 }); K.spinner(b, { at: [4, 0, z - 28], len: 4, speed: 1.4 });
  z = deck(b, z, 38, 16); nav.push({ x: 0, y: 0, z: z + 1, spread: 5 }); end(b, z, nav);
});
/** Bouncy caps, the toaster plate, and a lane of melons coming at you. */
const flings = course('flings', (b) => {
  let z = start(b); const nav: NavNode[] = [{ x: 0, y: 0, z, act: 'jump', spread: 2 }];
  K.bouncer(b, { at: [0, 0, z - 4], r: 2.6, power: 17 }); nav.push({ x: 0, y: 0, z: z - 4 }); z -= 10; let y = 3; nav.push({ x: 0, y, z: z - 2.5, spread: 2.5 }); z = deck(b, z, 9, 11, 0, y); b.checkpoint(0, y, z + 5, 8);
  K.launcher(b, { at: [0, y, z - 2.5], size: [7, 0.6, 5], velocity: [0, 15, -11], period: 3.5 }); nav.push({ x: 0, y, z: z - 2.5, spread: 2 }); z -= 16; nav.push({ x: 0, y, z, spread: 3 }); z = deck(b, z + 5.5, 12, 11, 0, y); b.checkpoint(0, y, z + 5, 8);
  b.ramp([0, y, z], [0, y + 6, z - 24], 10); K.rollers(b, { path: [[0, y + 7.1, z - 26], [0, y + 1.1, z], [0, y + 1.1, z + 5]], r: 1.1, every: 1.4, speed: 7, xJitter: 3.6 });
  nav.push({ x: 0, y, z: z + 1, spread: 3.5 }, { x: 0, y: y + 3, z: z - 12, spread: 3.5 }, { x: 0, y: y + 6, z: z - 25, spread: 3.5 }); z -= 24; end(b, z, nav, y + 6);
});
/** The fair one: a bit of everything at the difficulty a real level should have. */
const fair = course('fair', (b) => {
  let z = start(b); const nav: NavNode[] = [];
  nav.push({ x: 0, y: 0, z, act: 'jump', spread: 4 }); z -= 4; b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 4, spread: 4 }); K.spinner(b, { at: [0, 0, z - 9], len: 5, speed: 1.3 }); nav.push({ x: 0, y: 0, z: z - 14, spread: 4 }); z = deck(b, z, 18);
  nav.push({ x: 0, y: 0, z, act: 'jump', spread: 3 }); K.mover(b, { path: [[-3, 0, z - 6], [3, 0, z - 6]], period: 6, size: [7, 0.8, 5] }); nav.push({ x: 0, y: 0, z: z - 6, spread: 1.5 }, { x: 0, y: 0, z: z - 8.4, act: 'jump', spread: 2 }); z -= 12.5;
  b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 3, spread: 3 }); const z1 = z; z = deck(b, z, 24, 8); K.pendulum(b, { at: [0, 9, z1 - 7], len: 7.8, arc: 0.9, period: 3 }); K.pendulum(b, { at: [0, 9, z1 - 13], len: 7.8, arc: 0.9, period: 3.4, phase: 0.4 }); K.pusher(b, { at: [5.7, 1, z1 - 19], dir: [-1, 0, 0], reach: 4.5, size: [3, 1.6, 2.6], period: 3 });
  nav.push({ x: 0, y: 0, z: z1 - 10, spread: 2.5 }, { x: 0, y: 0, z: z1 - 16, spread: 2.5 }, { x: 0, y: 0, z, act: 'jump', spread: 2.5 }); z -= 5; b.checkpoint(0, 0, z - 2, 10); nav.push({ x: 0, y: 0, z: z - 3, spread: 3 }); const z2 = z; z = deck(b, z, 12);
  nav.push({ x: 0, y: 0, z: z2 - 10.8, act: 'jump', spread: 4 }, { x: 0, y: 1.4, z: z - 2, spread: 4 }); z = deck(b, z, 8, 12, 0, 1.4); nav.push({ x: 0, y: 1.4, z, act: 'jump', spread: 3 }); end(b, z - 4.5, nav, 0.4);
});

const disc = (b: Level, r = 14) => { b.cyl(r, 1, { y: -0.5 }); b.spawnRing(0, 0, 0, r * 0.65); };
const aSpin = course('a-spin', (b) => { disc(b); b.arena = { center: new Vector3(), radius: 13 }; K.spinner(b, { at: [0, 0, 0], len: 13, speed: 1, speedAt: (_t, h) => 1 + h * 1.6 }); K.spinner(b, { at: [0, 0, 0], len: 13, arms: 1, height: 1.95, speedAt: (_t, h) => -0.7 - h }); }, 'survival', 75);
const aSun = course('a-sun', (b) => {
  disc(b, 15); const g = [new Vector3(), new Vector3(), new Vector3()]; b.arena = { center: new Vector3(), radius: 14, goals: () => g };
  b.onStep((t, dt) => { g.forEach((p, i) => p.set(Math.sin(t * 0.35 + i * 2.1) * (5 + i * 2.4), 0, Math.cos(t * 0.27 + i * 1.7) * (5 + i * 2.4))); for (const c of b.world.characters) if (c.active && g.some((p) => Math.hypot(p.x - c.pos.x, p.z - c.pos.z) < 2.4)) b.addScore(c, dt * 10); });
  K.spinner(b, { at: [0, 0, 0], len: 9, speed: 1.1 });
}, 'points', 60);
const aCrumb = course('a-crumb', (b) => {
  const tiles: ReturnType<typeof K.crumbler>[] = []; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (Math.hypot(i, j) < 4.6) tiles.push(K.crumbler(b, { at: [i * 4.05, 0, j * 4.05], size: [4, 0.5, 4], delay: 1.7, respawn: 4.5 }));
  b.spawnRing(0, 0, 0, 12); b.arena = { center: new Vector3(), radius: 18 };
}, 'survival', 75);
const aSlam = course('a-slam', (b) => {
  disc(b); const hot: { x: number; z: number; r: number }[] = []; const S = Array.from({ length: 7 }, (_, i) => { const a = i * 0.9, r = i ? 7.5 : 0; const at: [number, number, number] = [Math.sin(a) * r, 0, Math.cos(a) * r]; return { at, s: K.slammer(b, { at, size: [5, 1.4, 5], period: 3.2 + i * 0.35, phase: i * 0.31 }) }; });
  b.arena = { center: new Vector3(), radius: 13, dangers: () => { hot.length = 0; for (const { at, s } of S) if (s.down(b.t) || s.down(b.t + 0.5)) hot.push({ x: at[0], z: at[2], r: 3.4 }); return hot; } };
}, 'survival', 60);

export const RACES = [gaps, movers, spinners, pendulums, smash, pads, rolling, climb, forks, flings, fair];
export const ARENAS = [aSpin, aSun, aCrumb, aSlam];
