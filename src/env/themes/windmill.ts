import { Vector3 } from 'three';
import { Batch, compose, type T } from '../batch';
import type { Theme } from '../kit';
import { bird, cloudCluster, pine, roundTree, sails, windmill as mill } from '../props';
import { band, farLights, ridge } from './common';

const G = -78;
const hill = (x: number, z: number) => Math.sin(x * 0.012 + 1) * 7 + Math.sin(z * 0.015 + x * 0.006) * 6 + Math.max(0, Math.abs(x) - 120) * 0.05;
/** Bold patchwork: jittered fields with crop rows, hedges, a winding stream and a lane. */
const FIELDS = `vec2 p=vWP.xz/52.+vec2(.12*sin(vWP.z*.02),.12*sin(vWP.x*.017)); vec2 id=floor(p); float r=h21(id); p.x+=.4*step(.5,fract(id.y*.5)); id=floor(p); r=h21(id+2.); vec2 f=fract(p);
  vec3 a=r<.18?vec3(.80,.56,.10):r<.34?vec3(.30,.50,.07):r<.48?vec3(.86,.70,.26):r<.6?vec3(.12,.34,.08):r<.7?vec3(.46,.26,.12):r<.8?vec3(.56,.60,.11):r<.9?vec3(.70,.20,.12):vec3(.20,.42,.07);
  float t=h21(id+5.)*6.28,rows=sq(dot(vWP.xz,vec2(cos(t),sin(t)))/3.4),n=fbm(vWP.xz*.08); c=a*(.78+.3*rows)*(.82+.36*n);
  vec2 e=min(f,1.-f)*52.; float hd=min(e.x,e.y)+1.6*vn(vWP.xz*.5); c=mix(c,vec3(.045,.15,.045)*(.8+.7*vn(vWP.xz*.9)),smoothstep(3.1,2.3,hd)*step(.2,h21(id+9.)));
  float lane=abs(vWP.x-70.+22.*sin(vWP.z*.018)); c=mix(c,vec3(.74,.58,.36),smoothstep(3.2,2.4,lane)); float riv=abs(vWP.x+58.+34.*sin(vWP.z*.013+1.)); c=mix(c,vec3(.62,.60,.30),smoothstep(10.5,8.8,riv)); float w=smoothstep(8.4,7.6,riv); c=mix(c,vec3(.10,.42,.52),w); rgh=mix(1.,.12,w); bmp=w*vec3(sin(vWP.z*.9+uT*1.3),0.,cos(vWP.x*.8+uT))*.06;`;
export const windmill: Theme = {
  sky: { top: '#2f8fd6', mid: '#7cc6ea', low: '#d9f0ea', ground: '#a9cfae', midAt: 0.4, glow: '#6a5030', disc: '#fff4d0', discPower: 8, discSize: 0.045, clouds: { lit: '#ffffff', shade: '#b9d3ea', cover: 0.46, scale: 1.0, flat: 0.16, seed: 5 } },
  sun: { dir: [-0.58, 0.72, 0.36], color: '#ffedc4', power: 3.4 }, fill: { sky: '#a9d8f5', ground: '#a9b070', power: 0.95 }, rim: { dir: [0.6, 0.4, -0.7], color: '#a9dcff', power: 0.8 },
  fog: { color: '#cfe9ea', near: 170, far: 560 }, env: 0.4, blur: 0.004, res: 768, exposure: 0.95, eye: 30,
  far(k) {
    farLights(k, { key: { dir: [-0.58, 0.72, 0.36], color: '#ffedc4', power: 3, size: 900 }, ambient: ['#bfe0ff', 1.6] });
    ridge(k, 1500, 40, 70, 3.3, '#c3dfe6', '#a4cbdf', -400); ridge(k, 1100, -14, 46, 0.7, '#b9dcc4', '#8fc4a8', -400); const h = ridge(k, 760, -46, 24, 5.2, '#b4d494', '#8fbf6c', -400);
    for (let i = 0; i < 130; i++) { const a = k.rng.range(0, 6.28); k.far.matte.in({ x: Math.sin(a) * 750, y: h(a) - 3, z: -Math.cos(a) * 750 }, () => (i % 4 ? roundTree(k.far.matte, k.rng.range(24, 44), ['#5f9a48', '#7fae4c', '#4f8a50'][i % 3], i) : pine(k.far.matte, k.rng.range(36, 60), '#3f7a50'))); }
    for (const [a, s] of [[0.5, 1], [-0.42, 1.25], [2.4, 1.1], [-2, 1], [1.5, 0.9]]) k.far.in({ x: Math.sin(a) * 700, y: h(a) - 6, z: -Math.cos(a) * 700, ry: -a, s }, () => { mill(k.far, 120, '#fff3dc', '#c2543a'); k.far.matte.in({ y: 104, z: 22, rz: a * 3 }, () => sails(k.far.matte, 58, '#fffaf0')); });
  },
  near(k) {
    k.ground(1200, 1200, { y: G, z: -130 }, { rough: 0.95, env: 0.7, seg: [60, 60], height: hill, code: FIELDS });
    const N = k.near, S: { p: Vector3; ry: number; r: number; v: number }[] = [], cloths = ['#fff6e2', '#ffd98a', '#f6b39a'];
    const mills: [number, number, number, number, string, string, number][] = [[-94, -62, 88, 0.62, '#fff0d2', '#c2543a', 0], [100, -128, 100, -0.75, '#f7dcae', '#33628c', 1], [-108, -212, 118, 0.7, '#fff0d2', '#d08a2c', 0], [98, 16, 84, -1.0, '#fff0d2', '#c2543a', 2], [128, -290, 124, -0.6, '#fff0d2', '#c2543a', 1], [-190, -110, 104, 0.6, '#f7dcae', '#33628c', 2], [-104, 74, 90, 2.2, '#f7dcae', '#d08a2c', 1], [205, -190, 108, -0.6, '#fff0d2', '#d08a2c', 0], [0, -392, 128, 0, '#fff0d2', '#c2543a', 0]];
    for (const [x, z, h, ry, w, c, v] of mills) { const y = G + hill(x, z) - 1; N.in({ x, y, z, ry }, () => { mill(N, h, w, c); N.matte.ball(h * 0.34, '#7fb045', { sy: 0.16 }, { seg: 18 }); }); const d = h * 0.2 * 0.9; S.push({ p: new Vector3(x + Math.sin(ry) * d, y + h * 0.87, z + Math.cos(ry) * d), ry, r: h * 0.47, v }); }
    for (let v = 0; v < 3; v++) { const mine = S.filter((s) => s.v === v), b = new Batch(); sails(b, 1, cloths[v]); const m = k.many(b, k.mat({ rough: 0.8 }), mine.map((s) => ({ s: s.r }))); m.frustumCulled = false; k.ticks.push(({ t }) => { mine.forEach((s, i) => m.setMatrixAt(i, compose({ x: s.p.x, y: s.p.y, z: s.p.z, ry: s.ry, rz: t * (0.42 + (i % 3) * 0.1) + i * 1.3, s: s.r }))); m.instanceMatrix.needsUpdate = true; }); }
    let b = new Batch(); roundTree(b, 13, '#5f9a3c', 1); const tr = band(k, 62, { x: [30, 210], z: [120, -420], s: [0.7, 1.6] }); for (const t of tr) t.y = G + hill(t.x!, t.z!) - 0.5; k.many(b, k.mat({ rough: 0.9 }), tr, (i) => ['#ffffff', '#ffe9b0', '#d8f0c0'][i % 3]);
    b = new Batch(); pine(b, 20, '#2f6f45'); const pn = band(k, 60, { x: [40, 230], z: [120, -420], s: [0.7, 1.3] }); for (const t of pn) t.y = G + hill(t.x!, t.z!) - 0.5; k.many(b, k.mat({ rough: 0.9 }), pn);
    b = new Batch(); b.box(15, 9, 10, '#fbe6bf', {}, { ao: 0.25 }); b.slab([[-9, 8.6], [9, 8.6], [0, 15.5]], 11, '#c2543a', { ry: Math.PI / 2, sx: 0.72 }); b.slab([[-6.6, 8.4], [6.6, 8.4], [0, 14.4]], 17, '#c2543a', { ry: Math.PI / 2 }); b.box(2, 7, 2, '#8f5a34', { x: 4, y: 10 }); for (const x of [-4.4, 0, 4.4]) b.box(2.2, 2.6, 0.4, '#6b8a96', { x, y: 3.6, z: 5 });
    const hs = band(k, 16, { x: [44, 130], z: [60, -380], s: [0.9, 1.4], face: 0.4 }); for (const t of hs) { t.y = G + hill(t.x!, t.z!) - 0.4; t.rx = t.rz = 0; } k.many(b, k.mat({ rough: 0.85 }), hs);
    // turnip balloons
    b = new Batch(); b.lathe([[0.3, -1.5], [0.34, -1.5], [0.62, -0.95], [1.05, -0.2], [1.12, 0.25], [0.86, 0.72], [0.4, 0.98], [0, 1.05]], '#fff3e2', {}, { to: '#b3488a', seg: 24 }); for (let i = 0; i < 8; i++) b.tube([[0.33, -1.5, 0], [0.66, -0.95, 0], [1.08, -0.2, 0], [1.15, 0.25, 0], [0.88, 0.74, 0], [0.4, 1.0, 0]], 0.022, 0.022, '#ffd166', { ry: (i / 8) * 6.283 }, { seg: 12, sides: 4 });
    for (let i = 0; i < 7; i++) b.leaf(0.95, 0.4, '#3f8f3a', { y: 1.0, ry: i * 2.4, rx: -1.15 + (i % 3) * 0.25 }, { bend: 0.9, tipC: '#a6d84f', seg: 4 }); b.box(0.52, 0.4, 0.52, '#b9783f', { y: -2.35 }, { to: '#d9a066', r: 0.07 }); for (const x of [-1, 1]) for (const z of [-1, 1]) b.cyl(0.012, 0.012, 0.75, '#6b4a30', { x: x * 0.23, z: z * 0.23, y: -2 }, { seg: 4 });
    const bl: [number, number, number, number][] = [[-46, 6, -96, 8.5], [54, 22, -58, 9.5], [-58, 38, -168, 11], [48, 44, -214, 10], [-90, 20, -20, 9], [96, 52, -140, 12], [46, 66, -300, 11], [-44, 58, 60, 10]]; const bm = k.many(b, k.mat({ double: true, rough: 0.6 }), bl.map(([x, y, z, s]) => ({ x, y, z, s }))); bm.frustumCulled = false;
    k.ticks.push(({ t }) => { bl.forEach(([x, y, z, s], i) => bm.setMatrixAt(i, compose({ x: x + Math.sin(t * 0.08 + i * 2) * 5, y: y + Math.sin(t * 0.33 + i * 1.7) * 1.6, z: z + Math.cos(t * 0.07 + i) * 6, ry: t * 0.05 + i, rz: Math.sin(t * 0.4 + i) * 0.03, s }))); bm.instanceMatrix.needsUpdate = true; });
    // clouds at several heights beside the climb, and a layer between us and the ground
    const c: T[] = []; for (let i = 0; i < 18; i++) { const s = i % 2 ? 1 : -1; cloudCluster(c, k.rng, s * k.rng.range(100, 210), k.rng.range(-30, 78), 80 - i * 24, k.rng.range(14, 27), 6); } for (let i = 0; i < 5; i++) cloudCluster(c, k.rng, k.rng.range(-120, 120), k.rng.range(-52, -40), 40 - i * 78, k.rng.range(12, 18), 5);
    k.puffs(c, '#ffffff', '#a9c6e2', { detail: 3, drift: [0.9, 460], warm: '#fff6dc' });
    b = new Batch(); bird(b, '#fffaf0'); k.flyers(b, k.mat({ double: true, flap: [5.5, 0.55, 0.15] }), 13, (i, t, o) => { const g = i < 7 ? 0 : 1, j = g ? i - 7 : i, r = Math.ceil(j / 2), s = j % 2 ? 1 : -1, a = t * (0.05 + g * 0.012) + g * 2.6; const R = 120 + g * 40 + s * r * 6; o.set(Math.sin(a - r * 0.028) * R, 16 + g * 30 + Math.sin(t * 0.7 + j) * 0.6, -120 - Math.cos(a - r * 0.028) * R); }, () => 2.6);
  },
};
