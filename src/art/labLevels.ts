import type { Level } from '../kit/level';
import * as Kit from '../kit/parts';
import * as P from './props';
import { patterned } from './textures';
import type { P3 } from './shapes';
export interface Stop { name: string; from: P3; look: P3; dummy?: P3 }
type K = typeof Kit;
type Station = [name: string, z: number, items: [x: number, make: (b: Level, k: K, x: number, z: number) => unknown][]];
const STATIONS: Station[] = [
  ['spin', 0, [[-12, (b, k, x, z) => k.spinner(b, { at: [x, 0, z], len: 4.5, speed: 1.1, skin: 'pin' })], [0, (b, k, x, z) => k.spinner(b, { at: [x, 0, z], len: 4.5, arms: 3, skin: 'hose' })], [12, (b, k, x, z) => k.spinner(b, { at: [x, 0, z], len: 4.5, height: 1.7, speed: -1, skin: 'whisk' })]]],
  ['swing', -18, [[-12, (b, k, x, z) => k.pendulum(b, { at: [x, 7.5, z], len: 6, skin: 'onions' })], [-3, (b, k, x, z) => k.pendulum(b, { at: [x, 7.5, z], len: 6, phase: 0.3, r: 1.2, skin: 'pot' })], [5, (b, k, x, z) => k.pendulum(b, { at: [x, 7.5, z], len: 6, axis: 'z', phase: 0.1, skin: 'can' })], [13, (b, k, x, z) => k.pendulum(b, { at: [x, 7.5, z], len: 6, color: 'mustard', skin: 'plain' })]]],
  ['move', -36, [[-13, (b, k, x, z) => k.mover(b, { path: [[x, 1, z], [x, 1.6, z]], period: 5, size: [5, 0.5, 3.4], skin: 'board' })], [-6.5, (b, k, x, z) => k.mover(b, { path: [[x, 1, z], [x + 1, 1, z]], period: 4, size: [4, 0.4, 4], color: 'slate' })], [0, (b, k, x, z) => k.mover(b, { path: [[x, 1, z], [x, 1, z + 1]], period: 4, size: [4, 0.4, 4], skin: 'crate' })], [6.5, (b, k, x, z) => k.mover(b, { path: [[x, 1, z], [x, 1, z + 1], [x + 1, 1, z]], loop: true, period: 4, size: [3, 2, 1.2], prim: { knock: 9 } })], [13, (b, k, x, z) => k.mover(b, { path: [[x, 1, z], [x, 1, z + 1]], period: 4, size: [3, 0.6, 5], color: 'butter', prim: { round: 0.1, surface: 'butter' } })]]],
  ['turn', -54, [[-11, (b, k, x, z) => k.turntable(b, { at: [x, 1, z], r: 4, skin: 'susan' })], [0, (b, k, x, z) => k.turntable(b, { at: [x, 1, z], r: 4, color: 'cream' })], [11, (b, k, x, z) => k.turntable(b, { at: [x, 1, z], r: 2.4, speedAt: (_t, h) => 0.5 + h })]]],
  ['logs', -72, [[-11, (b, k, x, z) => k.log(b, { at: [x, 1.2, z], r: 1.4, len: 8, skin: 'log' })], [1, (b, k, x, z) => k.log(b, { at: [x, 1.2, z], r: 1.4, len: 7, skin: 'pin' })], [11, (b, k, x, z) => k.log(b, { at: [x, 1.2, z], r: 1.2, len: 8, axis: 'z', speed: 0.6 })]]],
  ['roll', -90, [['melon', 1.3], ['tomato', 1], ['cheese', 1.2], ['pumpkin', 1.1], ['pea', 0.6], ['plain', 0.9]].map(([skin, r], i) => [-13 + i * 5.2, (b, k, x, z) => k.rollers(b, { path: [[x, +r, z - 7], [x, +r, z + 5]], r: +r, every: 3, speed: 3, xJitter: 0.4, phase: 0.55 + i * 0.05, skin: skin as Kit.RollerSkin })])],
  ['slam', -108, [[-13, (b, k, x, z) => k.slammer(b, { at: [x, 0, z], size: [3, 1.8, 3], skin: 'mallet' })], [-4.5, (b, k, x, z) => k.slammer(b, { at: [x, 0, z], size: [3.6, 2.4, 1.2], phase: 0.12, skin: 'spade' })], [4.5, (b, k, x, z) => k.slammer(b, { at: [x, 0, z], size: [3, 1.8, 3], phase: 0.3, skin: 'stamp' })], [13, (b, k, x, z) => k.slammer(b, { at: [x, 0, z], size: [2.4, 1.5, 2.4], phase: 0.75, color: 'plum', skin: 'plain' })]]],
  ['push', -126, [[-13, (b, k, x, z) => k.pusher(b, { at: [x, 1.2, z], dir: [1, 0, 0], reach: 3, size: [1, 2, 3], skin: 'drawer', phase: 0.38 })], [-3.5, (b, k, x, z) => k.pusher(b, { at: [x, 1.2, z - 2], dir: [0, 0, 1], reach: 2.5, size: [4, 2, 1], skin: 'drawer' })], [5, (b, k, x, z) => k.pusher(b, { at: [x, 1.2, z - 2], dir: [0, 0, 1], reach: 2.5, size: [2.4, 2.2, 1], skin: 'bellows', phase: 0.38 })], [13, (b, k, x, z) => k.pusher(b, { at: [x, 1.2, z], dir: [-1, 0, 0], reach: 3, size: [1, 2, 3], skin: 'bellows', color: 'pond' })]]],
  ['gates', -144, [[-12, (b, k, x, z) => k.gate(b, { at: [x, 0, z], size: [5, 2.6, 0.5], phase: 0.6, skin: 'picket' })], [-2, (b, k, x, z) => k.gate(b, { at: [x, 0, z], size: [5, 2.6, 0.5], phase: 0.62, skin: 'cutlery' })], [7, (b, k, x, z) => k.gate(b, { at: [x, 0, z], size: [0.5, 2.4, 4], phase: 0.6 })], [13, (b, k, x, z) => k.gate(b, { at: [x, 0, z], size: [3.4, 2.4, 0.5], phase: 0.05, color: 'honey' })]]],
  ['bounce', -162, [[-13, (b, k, x, z) => k.bouncer(b, { at: [x, 0.9, z], r: 2, skin: 'mushroom' })], [-6.5, (b, k, x, z) => k.bouncer(b, { at: [x, 0.9, z], r: 2, skin: 'pancake' })], [0, (b, k, x, z) => k.bouncer(b, { at: [x, 0.9, z], r: 2, skin: 'jelly' })], [5.5, (b, k, x, z) => k.bumper(b, { at: [x, 0, z], r: 1 })], [9.5, (b, k, x, z) => k.bumper(b, { at: [x, 0, z], r: 0.9, h: 1.6, skin: 'jelly' })], [13.5, (b, k, x, z) => k.bumper(b, { at: [x, 0, z], r: 0.8, h: 1.9, color: 'bark' })]]],
  ['toast', -180, [[-12, (b, k, x, z) => k.launcher(b, { at: [x, 1.6, z], size: [4, 0.4, 3], velocity: [0, 16, 0], phase: 0.5 })], [-5, (b, k, x, z) => k.launcher(b, { at: [x, 1.6, z], size: [4, 0.4, 3], velocity: [0, 14, -9], phase: 0.05, shell: 'cream' })], [3, (b, k, x, z) => k.sinker(b, { at: [x, 0.6, z], r: 2.4 })], [9, (b, k, x, z) => k.sinker(b, { at: [x, 0.6, z], r: 1.8, skin: 'cracker' })], [14, (b, k, x, z) => k.sinker(b, { at: [x, 0.6, z], r: 1.4, color: 'sprout', prim: { surface: 'bouncy' } })]]],
  ['crumb', -198, [[-13, (b, k, x, z) => k.crumbler(b, { at: [x, 0.6, z], size: [3.4, 0.5, 3.4], respawn: 2 })], [-8, (b, k, x, z) => { const c = k.crumbler(b, { at: [x, 0.6, z], size: [3.4, 0.5, 3.4], delay: 30 }); c.touched = 12; }], [-2.5, (b, k, x, z) => { const c = k.crumbler(b, { at: [x, 0.6, z], size: [4, 0.5, 3], color: 'bark', delay: 2, respawn: 1 }); c.touched = 0.01; }], [5, (b, k, x, z) => k.tilter(b, { at: [x, 2, z], size: [7, 0.4, 3] })], [12, (b, k, x, z) => k.tilter(b, { at: [x, 2, z], size: [3, 0.4, 7], axis: 'z' })]]],
  ['belts', -216, [[-12, (b, k, x, z) => k.belt(b, { at: [x, 0.6, z], size: [4, 0.6, 9], velocity: [0, 0, -4] })], [-2, (b, k, x, z) => k.belt(b, { at: [x, 0.6, z], size: [9, 0.6, 3], velocity: [3, 0, 0] })], [7.5, (b, k, x, z) => k.puddle(b, 'jam', x, 0, z, 2.4)], [13.5, (b, k, x, z) => k.puddle(b, 'butter', x, 0, z, 2.2)], [10, (b, k, x, z) => k.jet(b, { at: [x, 2, z - 6], size: [3, 4, 3], force: [0, 40, 0], on: (t) => t % 2 < 1 })]]],
];
/** Every part once per skin. Takes the kit as an argument so the same scene can be built with another version of it and compared. */
export function partsLab(b: Level, k: K = Kit): Stop[] {
  b.floor(0, -110, 60, 290, 0, { mat: patterned('soil', 'oak', 'cream') }); const stops: Stop[] = [];
  for (const [name, z, items] of STATIONS) { for (const [x, make] of items) make(b, k, x, z); for (const s of [-1, 1]) stops.push({ name: name + (s < 0 ? 'L' : 'R'), from: [s * 7.5, 4.8, z + 10.5], look: [s * 7.5, 1.4, z], dummy: [s * 7.5 + 1.8, 0, z + 4.6] }); }
  if (k.finishArch) { k.checkpointFlag(b, 0, 0, -236, 10); k.finishArch(b, 0, 0, -246, 12); stops.push({ name: 'finish', from: [0, 4.4, -224], look: [0, 2.8, -240], dummy: [2, 0, -232] }); } return stops;
}
export const SOLO: Record<string, (b: Level, u: number) => void> = {
  nothing: () => {}, spinner: (b, u) => Kit.spinner(b, { at: [u * 9, 0, 0], len: 5 }), pendulum: (b, u) => Kit.pendulum(b, { at: [u * 9, 7, 0], len: 6 }), mover: (b, u) => Kit.mover(b, { path: [[u * 9, 1, 0], [2, 1, 0]], period: 4, size: [4, 0.5, 4] }), turntable: (b, u) => Kit.turntable(b, { at: [u * 9, 1, 0], r: 4 }),
  log: (b, u) => Kit.log(b, { at: [u * 9, 1, 0], r: 1.4, len: 8 }), 'rollers (stream)': (b, u) => Kit.rollers(b, { path: [[u * 9, 1, -10], [0, 1, 8]], r: 1, every: 1.5, speed: 5 }), slammer: (b, u) => Kit.slammer(b, { at: [u * 9, 0, 0], size: [3, 1.8, 3], phase: 0.2 }), 'pusher drawer': (b, u) => Kit.pusher(b, { at: [u * 9, 1, 0], dir: [1, 0, 0], reach: 3, size: [1, 2, 3], skin: 'drawer' }), 'pusher bellows': (b, u) => Kit.pusher(b, { at: [u * 9, 1, 0], dir: [1, 0, 0], reach: 3, size: [1, 2, 3], skin: 'bellows' }),
  bouncer: (b, u) => Kit.bouncer(b, { at: [u * 9, 1, 0], r: 2 }), launcher: (b, u) => Kit.launcher(b, { at: [u * 9, 1, 0], size: [4, 0.4, 3], velocity: [0, 15, 0] }), sinker: (b, u) => Kit.sinker(b, { at: [u * 9, 1, 0], r: 2 }), crumbler: (b, u) => Kit.crumbler(b, { at: [u * 9, 1, 0], size: [3, 0.5, 3] }), 'crumbler (cracking)': (b, u) => { Kit.crumbler(b, { at: [u * 9, 1, 0], size: [3, 0.5, 3], delay: 99 }).touched = 1; },
  belt: (b, u) => Kit.belt(b, { at: [u * 9, 0.6, 0], size: [4, 0.6, 9], velocity: [0, 0, -4] }), tilter: (b, u) => Kit.tilter(b, { at: [u * 9, 2, 0], size: [7, 0.4, 3] }), gate: (b, u) => Kit.gate(b, { at: [u * 9, 0, 0], size: [5, 2.6, 0.5], phase: 0.6 }), bumper: (b, u) => Kit.bumper(b, { at: [u * 9, 0, 0], r: 1 }), puddle: (b, u) => Kit.puddle(b, 'jam', u * 9, 0, 0, 2), checkpointFlag: (b) => Kit.checkpointFlag(b, 0, 0, 0, 10), finishArch: (b) => Kit.finishArch(b, 0, 0, 0, 12),
};

export function propsLab(b: Level): Stop[] {
  b.floor(0, -30, 60, 100, 0, { mat: patterned('grass', 'leaf') });
  const rows: [string, (() => ReturnType<typeof P.carrot>)[]][] = [
    ['veg', [() => P.carrot(), () => P.carrot({ pose: 'buried' }), () => P.tomato(), () => P.onion(), () => P.radish(), () => P.pumpkin(), () => P.peaPod()]],
    ['larder', [() => P.egg(), () => P.egg({ cup: true, cracked: true }), () => P.cheese(), () => P.bread(), () => P.butterDish(), () => P.jar(), () => P.jar({ color: 'mustard', label: 'HONEY', lid: 'denim' })]],
    ['kitchen', [() => P.mug(), () => P.fork(), () => P.spoon({ pose: 'stand' }), () => P.knife({ pose: 'stand' }), () => P.whisk({ pose: 'stand' }), () => P.woodenSpoon({ pose: 'stand' }), () => P.rollingPin(), () => P.teaTowel()]],
    ['pots', [() => P.flowerpot(), () => P.flowerpot({ plant: 'herb' }), () => P.flowerpot({ plant: 'daisy' }), () => P.flowerpot({ plant: 'cactus' }), () => P.flowerpot({ tipped: true }), () => P.trowel(), () => P.wateringCan()]],
    ['packets', [0, 1, 2, 3, 4, 5, 6, 7].map((k) => () => P.seedPacket({ kind: k, stake: k % 3 === 2 }))],
    ['flowers', [() => P.daisy(), () => P.sunflower({ h: 6 }), () => P.grassTuft(), () => P.grassTuft({ variant: 2 }), () => P.mushroom({ twin: true }), () => P.clover(), () => P.leafyBush(), () => P.pebbles()]],
    ['wood', [() => P.fencePanel({ w: 6 }), () => P.crate(), () => P.crate({ fill: 'potato', label: 'SPUDS' }), () => P.basket(), () => P.signpost(), () => P.signpost({ dir: 'left', text: 'JUMP' }), () => P.peg()]],
    ['critters', [() => P.ladybird(), () => P.bee(), () => P.snail(), () => P.hoseCoil()]],
  ];
  const stops: Stop[] = [];
  rows.forEach(([name, fs], i) => {
    const z = 12 - i * 12, gap = 6; fs.forEach((f, j) => b.decor(f(), (j - (fs.length - 1) / 2) * gap, 0, z, 0));
    for (const s of [-1, 1]) stops.push({ name: name + (s < 0 ? 'L' : 'R'), from: [s * 11, 4.2, z + 11], look: [s * 11, 1.2, z], dummy: [s * 11 + 2.9, 0, z + 1.5] });
  });
  b.decor(P.stringLights({ from: [-14, 6, 0], to: [0, 6, 0] }), 0, 0, -76); b.decor(P.bunting({ from: [0, 6, 0], to: [14, 6, 0] }), 0, 0, -76); return stops;
}
