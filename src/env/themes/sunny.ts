import { Batch, type P3 } from '../batch';
import type { Theme } from '../kit';
import { butterfly, flowerpot, roundTree, tuft, tulip } from '../props';
import { band, farLights, ridge } from './common';

const G = -14, W = 74, Z0 = 92, Z1 = -340;
/** Bright greenhouse. */
export const sunny: Theme = {
  sky: { top: '#3f9fe0', mid: '#8fd2f2', low: '#f0faf0', ground: '#bfdc8a', midAt: 0.4, glow: '#8a7a40', disc: '#fffbe0', discPower: 10, discSize: 0.06, clouds: { lit: '#ffffff', shade: '#cfe4f2', cover: 0.42, scale: 1.0, flat: 0.2, seed: 8 } },
  sun: { dir: [0.5, 0.82, 0.28], color: '#fff6cf', power: 3.0 }, fill: { sky: '#d6f0ff', ground: '#d8c480', power: 0.8 }, rim: { dir: [-0.6, 0.35, -0.7], color: '#c9f0b0', power: 0.6 },
  fog: { color: '#e6f3d8', near: 110, far: 480 }, env: 0.32, blur: 0.012, res: 640, exposure: 0.95,
  far(k) {
    farLights(k, { key: { dir: [0.5, 0.7, 0.28], color: '#fff4c8', power: 3, size: 700 }, ambient: ['#d6f0ff', 1.7] }); ridge(k, 900, 60, 30, 0.9, '#d6eac0', '#a9d3b8'); const h = ridge(k, 420, 10, 10, 3.7, '#c5dd80', '#8fc25c');
    for (let i = 0; i < 90; i++) { const a = k.rng.range(0, 6.28), r = k.rng.range(300, 410); k.far.matte.in({ x: Math.sin(a) * r, y: h(a) - 12, z: -Math.cos(a) * r }, () => roundTree(k.far.matte, k.rng.range(44, 86), ['#6fae48', '#8fc252', '#5a9f52', '#f0a0b8'][i % 4], i)); }
  },
  near(k) {
    const S = k.near, FR = '#fdfaf0';
    k.ground(W * 2, Z0 - Z1, { y: G, z: (Z0 + Z1) / 2 }, { rough: 0.8, env: 0.7, code: `float path=smoothstep(27.,26.4,abs(vWP.x)); vec2 q=vWP.xz/8.6; q.x+=.5*step(.5,fract(q.y*.5)); vec2 id=floor(q+.5); float t=h21(id),gr=max(ln(q.x+.5,.03),ln(q.y+.5,.03)); vec3 tile=mix(vec3(.62,.27,.13),vec3(.80,.42,.22),t)*(.88+.2*vn(vWP.xz*.7)); tile=mix(tile,vec3(.58,.46,.32),gr); vec2 g=vWP.xz*1.1,gi=floor(g); float d=length(fract(g)-.3-.4*h22(gi)); vec3 gv=mix(vec3(.62,.56,.44),vec3(.88,.84,.72),h21(gi))*mix(.72,1.,smoothstep(.55,.2,d)); c=mix(gv,tile,path); rgh=mix(1.1,.8,path);` });
    for (const s of [-1, 1]) S.matte.box(2.4, 2.6, Z0 - Z1, '#f0e2c4', { x: s * 27.6, y: G, z: (Z0 + Z1) / 2 }, { r: 0.7 });
    // white frame: ribs, purlins, low brick wall, gable ends
    const b = new Batch(), eave = 34, arch: P3[] = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI; arch.push([Math.cos(a) * W, G + eave + Math.sin(a) * 42, 0]); }
    b.tube(arch, 1.15, 1.15, FR, {}, { seg: 28, sides: 6 }); for (const s of [-1, 1]) b.box(2.3, eave, 2.3, FR, { x: s * W, y: G }, { r: 0.3 }); b.tube(arch.map(([x, y]) => [x * 0.93, y - 5, 0] as P3).slice(3, 12), 0.5, 0.5, FR, {}, { seg: 16, sides: 5 });
    const ribs = []; for (let z = Z0; z >= Z1; z -= 27) ribs.push({ z }); k.many(b, k.mat({ rough: 0.45 }), ribs); const L = Z0 - Z1, zc = (Z0 + Z1) / 2;
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; S.matte.box(1.1, 1.1, L, FR, { x: Math.cos(a) * W, y: G + eave + Math.sin(a) * 42, z: zc }); } for (const s of [-1, 1]) { S.matte.box(5, 11, L, '#c9694a', { x: s * (W + 1), y: G, z: zc }, { ao: 0.2 }); S.matte.box(7, 1.6, L, '#f0e2c4', { x: s * W, y: G + 11, z: zc }, { r: 0.4 }); S.matte.box(1.2, 1.2, L, FR, { x: s * W, y: G + 23, z: zc }); }
    for (const z of [Z0 + 1, Z1 - 1]) { S.matte.box(W * 2, 11, 4, '#c9694a', { y: G, z }); S.matte.box(W * 2, 1.6, 6, '#f0e2c4', { y: G + 11, z }); for (let i = -4; i <= 4; i++) { const x = i * 16.4, h = eave + Math.sqrt(Math.max(0, 1 - (x / W) ** 2)) * 42; S.matte.box(1.5, h, 1.5, FR, { x, y: G, z }); } for (const y of [23, 34, 52]) S.matte.box(W * 2 * (y > 40 ? 0.88 : 1), 1.4, 1.4, FR, { y: G + y, z }); }
    S.in({ y: G, z: Z1 + 2 }, () => { S.matte.box(36, 48, 2, FR, {}, { r: 0.6 }); for (const s of [-1, 1]) { S.glow.box(13, 27, 0.6, '#cfeac0', { x: s * 8, y: 17, z: 1 }, { to: '#e4f6ff' }); S.matte.box(13, 11, 1, '#5f9f8c', { x: s * 8, y: 4, z: 1 }, { r: 0.4 }); S.metal.ball(1, '#e0b050', { x: s * 1.8, y: 20, z: 2.4 }, { seg: 10 }); } });
    // glass: faint sky-coloured panes, one mesh
    const gl = new Batch(); for (const s of [-1, 1]) gl.box(0.2, eave - 11, L, '#ffffff', { x: s * W, y: G + 11, z: zc }); const gm = k.mat({ rough: 0.04, env: 2.4 }); gm.transparent = true; gm.opacity = 0.16; gm.depthWrite = false; k.mesh(gl, gm, {}, { order: 5 });
    // slatted benches down both sides
    for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) S.matte.box(4.4, 1.2, L - 40, i % 2 ? '#b98350' : '#c99561', { x: s * (45 + i * 5), y: G + 12.4, z: zc }, { r: 0.3 }); for (let z = Z0 - 26; z > Z1 + 20; z -= 34) for (const x of [44, 65]) S.matte.box(2.4, 12.6, 2.4, '#8f6238', { x: s * x, y: G, z }, { ao: 0.3 }); S.matte.box(1.4, 2.2, L - 40, '#a8713f', { x: s * 43, y: G + 10.6, z: zc }); }
    const B = G + 13.6, leafM = k.mat({ double: true, rough: 0.6, sway: 0.25 }), bench = (n: number, o: [number, number], s: [number, number], up = 0) => band(k, n, { x: o, y: B + up, z: [64, Z1 + 26], s, lean: 0.02 });
    // potted seedlings, tomatoes, monsteras, aloes: pot + plant in one instanced prop
    const F = () => { const f = Object.assign(new Batch()); return { matte: f, gloss: f, metal: f, leaf: f, glow: f } as unknown as Parameters<typeof flowerpot>[0]; };
    let p = F(); flowerpot(p, 3.4); for (let i = 0; i < 9; i++) p.leaf.leaf(11 + (i % 3) * 3, 6, '#227a38', { y: 5.4, ry: i * 2.4, rx: -1.2 + (i % 4) * 0.22 }, { bend: 1.1, cup: 0.25, tipC: '#86c840', seg: 4 }); k.many(p.matte, leafM, bench(28, [47, 63], [0.8, 1.25]));
    p = F(); flowerpot(p, 3, '#5a9aa6'); p.leaf.tube([[0, 5, 0], [0.4, 14, 0], [0, 23, 0]], 0.5, 0.35, '#4f9a3c', {}, { sides: 5, seg: 5 }); p.leaf.cyl(0.35, 0.35, 23, '#c99561', { x: 1.4, y: 5 }, { seg: 5 }); for (let i = 0; i < 9; i++) p.leaf.leaf(6.4, 3.8, '#2f7a30', { y: 8 + i * 1.7, ry: i * 2.4, rx: -0.35 }, { bend: 1.2, tipC: '#86c04a', seg: 3 }); for (let i = 0; i < 6; i++) p.leaf.ball(1.75, ['#e8332a', '#ff6a2e', '#f2b52e'][i % 3], { x: Math.sin(i * 2.4 + 1) * 3, z: Math.cos(i * 2.4 + 1) * 3, y: 9 + i * 2 }, { seg: 9 }); k.many(p.matte, leafM, bench(24, [47, 63], [0.85, 1.2]));
    p = F(); flowerpot(p, 3.2, '#f0e2c4'); for (let i = 0; i < 3; i++) { p.leaf.in({ x: Math.sin(i * 2.1) * 1.3, z: Math.cos(i * 2.1) * 1.3, y: 5.2, rx: 0.1 * i, ry: i * 2 }, () => tulip(p.leaf, 11 + i, ['#ff9a3c', '#ef4a78', '#ffd84a'][i])); } k.many(p.matte, leafM, bench(20, [46, 60], [0.85, 1.25]));
    // big floor plants in front of the benches
    p = F(); flowerpot(p, 6.4); for (let i = 0; i < 11; i++) p.leaf.leaf(24 + (i % 3) * 5, 11, '#176638', { y: 10, ry: i * 2.4, rx: -1.32 + (i % 4) * 0.2 }, { bend: 1.15, cup: 0.3, tipC: '#74bf42', seg: 6 }); const big = band(k, 14, { x: [34, 38], y: G, z: [70, Z1 + 30], s: [0.7, 1.05], lean: 0.02 }); k.many(p.matte, leafM, big); for (const t of big) k.shade(t.x!, G, t.z!, 9, 10, 0.5);
    let q = new Batch(); tuft(q, 8, 8, 2, '#3f8f3a', '#b9e06a'); k.many(q, leafM, band(k, 50, { x: [30, 70], y: G - 0.2, z: [80, Z1 + 14], s: [0.5, 1.2] }));
    // hanging baskets
    q = new Batch(); q.lathe([[0, -6], [3.4, -5], [5.6, -1], [5.8, 0], [5.2, 0]], '#a8713f', {}, { seg: 16, to: '#d9a566' }); for (let i = 0; i < 3; i++) q.tube([[Math.sin(i * 2.1) * 5.6, 0, Math.cos(i * 2.1) * 5.6], [Math.sin(i * 2.1) * 2.4, 8, Math.cos(i * 2.1) * 2.4], [0, 15, 0]], 0.14, 0.14, '#8a6a4a', {}, { sides: 4, seg: 3 }); q.cyl(0.12, 0.12, 14, '#8a6a4a', { y: 15 }, { seg: 4 }); for (let i = 0; i < 18; i++) q.leaf(8 + (i % 4) * 2, 2.8, '#4f9f3f', { x: Math.sin(i * 2.4) * 3.6, z: Math.cos(i * 2.4) * 3.6, y: 0, ry: i * 2.4, rx: -0.6 + (i % 3) * 0.5 }, { bend: 1.9, tipC: '#bfe56a', seg: 4 }); for (let i = 0; i < 12; i++) q.ball(1.1, ['#ff7fa5', '#fff1d0', '#ffb52e'][i % 3], { x: Math.sin(i * 2.4) * (4 + (i % 3)), z: Math.cos(i * 2.4) * (4 + (i % 3)), y: 1.6 - (i % 3) * 1.2 }, { seg: 7 }); k.many(q, k.mat({ double: true, rough: 0.7 }), band(k, 14, { x: [36, 52], y: 20, z: [70, Z1 + 30], s: [0.9, 1.25], lean: 0 }));
    for (let i = 0; i < 7; i++) for (const s of [0, 1]) k.ray([s ? 92 : 4, 62, 70 - i * 56], [s ? 52 : -46, G, 44 - i * 56], 8, 13, 0.07); // kept off the arena: there, light means points
    q = new Batch(); butterfly(q, '#ffb52e'); k.flyers(q, k.mat({ double: true, flap: [11, 1.0, 0.05] }), 10, (i, t, o) => { const s = i % 2 ? 1 : -1, a = t * (0.34 + i * 0.013) + i * 2.1; o.set(s * (32 + 5 * Math.sin(a * 1.3)), 3 + 5 * Math.sin(a * 0.9 + i) + Math.sin(t * 2.6 + i), 18 - i * 24 + Math.sin(a) * 12); }, (i) => 1.1 + (i % 3) * 0.3);
    k.sprites(120, `p=wrap3(s.xyz*vec3(60.,36.,60.)+vec3(uT*.3+sin(uT*.21+i)*1.4,sin(uT*.17+i*2.)*1.6-uT*.05,uT*.12),vec3(60.,36.,60.)); r=.04+.07*s.w; k=vec4(1.,.98,.75,.5+.3*sin(uT*.7+i));`, { add: true });
  },
};
