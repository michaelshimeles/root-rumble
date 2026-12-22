import { Batch, type T } from '../batch';
import type { Kit, Theme } from '../kit';
import { bird, cloudCluster } from '../props';
import { farLights, ridge } from './common';

const SEA = -40;
/** Twisting giant stalk that runs off the top of the screen. */
function stalk(k: Kit, x: number, z: number, h: number, r: number, seed: number) {
  const S = k.near, y0 = SEA - 14, turns = h / 46; const spiral = (R: number, ph: number, n: number): [number, number, number][] => Array.from({ length: n + 1 }, (_, i) => { const u = i / n, a = u * turns * 6.283 + ph + seed, w = R * (1 - u * 0.35); return [Math.sin(a) * w + Math.sin(u * 5 + seed) * 9, u * h, Math.cos(a) * w + Math.cos(u * 4 + seed) * 7]; });
  S.in({ x, y: y0, z }, () => {
    for (let j = 0; j < 3; j++) S.matte.tube(spiral(r * 0.62, (j / 3) * 6.283, 18), r * 0.62, r * 0.34, ['#3f8a45', '#57a24c', '#2f7448'][j], {}, { seg: 46, sides: 7, to: ['#7fc05a', '#9ad062', '#66ad55'][j] });
    const mid = spiral(0, 0, 40); for (let i = 5; i < 40; i += 3) { const [cx, cy, cz] = mid[i], a = i * 2.4 + seed, L = r * (3.4 + (i % 3) * 0.7); S.leaf.leaf(L, L * 0.62, '#2f8a48', { x: cx + Math.sin(a) * r * 0.7, y: cy, z: cz + Math.cos(a) * r * 0.7, ry: a, rx: -0.45 }, { bend: 1.25, cup: 0.28, tipC: '#a8dc62', seg: 6 }); }
    for (let i = 7; i < 40; i += 7) { const [cx, cy, cz] = mid[i], a = i * 1.7 + seed; const px = cx + Math.sin(a) * r * 1.35, pz = cz + Math.cos(a) * r * 1.35; for (let q = 0; q < 4; q++) S.gloss.ball(r * 0.34, '#7fc04a', { x: px, y: cy - q * r * 0.46, z: pz, sz: 0.85 }, { seg: 10, to: '#c5e87a' }); S.matte.tube([[cx, cy + r * 0.5, cz], [px, cy + r * 0.7, pz], [px, cy, pz]], r * 0.07, r * 0.07, '#57a24c', {}, { sides: 5 }); }
    for (let i = 9; i < 40; i += 9) { const [cx, cy, cz] = mid[i], a = i * 3.1 + seed; S.matte.tube(Array.from({ length: 12 }, (_, q) => { const w = r * (1.2 + q * 0.13), b = q * 0.9; return [cx + Math.sin(a) * w + Math.sin(b) * r * 0.32 * (1 - q / 14), cy + q * r * 0.11 + Math.cos(b) * r * 0.32 * (1 - q / 14), cz + Math.cos(a) * w]; }), r * 0.09, r * 0.03, '#8fcf5a', {}, { seg: 30, sides: 5 }); }
  });
}
/** Farmhouse roof poking out of the clouds: chimney, weather vane, one lit attic window. */
function roof(k: Kit, x: number, z: number, ry: number, s: number) { const S = k.near, m = S.matte; S.in({ x, y: SEA - 6, z, ry, s }, () => {
  m.slab([[-34, 0], [34, 0], [0, 34]], 66, '#f0d0a8', {}, { to: '#ffe2bd' }); for (const q of [-1, 1]) for (let i = 0; i < 7; i++) m.box(8.6, 1.8, 76, i % 2 ? '#b8483a' : '#cf5c40', { x: q * (3.6 + i * 6), y: 34.6 - i * 6, rz: -q * 0.785 }, { r: 0.6 });
  m.box(10, 26, 10, '#b5604a', { x: 13, y: 20, z: -14 }, { to: '#d98a6a' }); m.box(12.4, 3, 12.4, '#f0d0a8', { x: 13, y: 45, z: -14 }, { r: 0.6 }); S.glow.cyl(6, 6, 0.5, '#ffd27a', { y: 12, z: 33.2, rx: Math.PI / 2 }, { seg: 24 }); m.ring(6.4, 1, '#fff1d0', { y: 12, z: 33.6, rx: Math.PI / 2 }, { seg: 28 }); m.box(0.9, 12, 0.9, '#fff1d0', { y: 6, z: 33.8 }); m.box(12, 0.9, 0.9, '#fff1d0', { y: 11.6, z: 33.8 });
  S.metal.cyl(0.6, 0.6, 20, '#d9a441', { y: 34, z: 26 }, { seg: 8 }); S.metal.box(18, 0.8, 0.8, '#d9a441', { y: 45, z: 26 }); S.metal.cyl(2.2, 0, 4, '#d9a441', { x: 9, y: 45.4, z: 26, rz: -Math.PI / 2 }, { seg: 4 }); S.metal.in({ y: 55, z: 26 }, () => { S.metal.ball(4, '#ffc85a', { sz: 0.28, sy: 0.86 }, { seg: 16 }); S.metal.cyl(1.2, 0, 4.4, '#ffc85a', { y: -2.6, rx: Math.PI, sz: 0.3 }, { seg: 8 }); for (const q of [-0.6, 0, 0.6]) S.metal.ball(2.6, '#ffc85a', { x: Math.sin(q) * 5, y: 1.6 + Math.cos(q) * 3.6, rz: -q, sx: 0.42, sz: 0.2 }, { seg: 10 }); }); }); }
export const beanstalk: Theme = {
  sky: { top: '#3f55b0', mid: '#ee7f98', low: '#ffc06a', ground: '#e88f92', midAt: 0.36, glow: '#ff8a3a', disc: '#fff0b8', discPower: 9, discSize: 0.11, stars: 0.35, clouds: { lit: '#ffd9b8', shade: '#c08ac0', cover: 0.5, scale: 0.62, flat: 0.35, seed: 17 } },
  sun: { dir: [0.74, 0.5, 0.2], color: '#ffcb8e', power: 3.3 }, fill: { sky: '#b7a6f0', ground: '#ff9a7a', power: 1.05 }, rim: { dir: [-0.6, 0.4, -0.7], color: '#ff9ac0', power: 1.2 },
  fog: { color: '#f2a08c', near: 150, far: 520, mist: [-24, -46, 0.5] }, env: 0.42, blur: 0.005, res: 768, exposure: 0.92, eye: 10,
  far(k) {
    farLights(k, { key: { dir: [0.74, 0.3, 0.2], color: '#ffb87a', power: 2.6, size: 900 }, ambient: ['#ffd0dc', 2.3] });
    // cloud banks to the horizon
    ridge(k, 1500, -20, 60, 2.2, '#ffb27a', '#f08f96', -300); ridge(k, 1100, -70, 46, 5.1, '#ffbd88', '#d880a8', -400); for (let i = 0; i < 210; i++) { const a = k.rng.range(0, 6.28), R = k.rng.range(560, 1050), s = k.rng.range(34, 96); k.far.matte.ball(s, '#cf86b8', { x: Math.sin(a) * R, y: -R * 0.095 - 20 + k.rng.range(-8, 14), z: -Math.cos(a) * R, sx: 1.7, sy: 0.7 }, { seg: 14, to: '#fff0e0' }); }
    for (const [a, w] of [[0.7, 1], [-0.95, 1.2], [2.6, 1.1]]) for (let i = 0; i < 12; i++) { const s = (62 - i * 3.4) * w; k.far.matte.ball(s, '#cf86b8', { x: Math.sin(a) * 900 + Math.sin(i * 2.4) * 52, y: -90 + i * 25, z: -Math.cos(a) * 900 + Math.cos(i * 2.4) * 52, sy: 0.85 }, { seg: 16, to: '#fff0e0' }); }
  },
  near(k) {
    // sea of clouds: billows come from the shader, big puffs break the surface
    k.ground(1100, 1100, { y: SEA, z: -90 }, { rough: 1, env: 0.6, seg: [80, 80], height: (x, z) => Math.sin(x * 0.045 + Math.sin(z * 0.03) * 2) * 3.4 + Math.sin(z * 0.052 + x * 0.013) * 3.4,
      code: `vec2 p=vWP.xz*.024+vec2(uT*.010,uT*.005); p+=.35*vec2(vn(p*2.1),vn(p*2.1+7.)); float h=0.; vec2 g=vec2(0.); for(int o=0;o<2;o++){ vec2 q=p*(1.+1.7*float(o))+float(o)*5.3,i0=floor(q); float sw=0.,sb=0.; vec2 mg=vec2(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c=i0+vec2(x,y); vec2 d=q-c-.5-.32*(h22(c)*2.-1.); float b=max(0.,1.-dot(d,d)*(.85+.5*h21(c+3.))),e=exp(b*9.); sw+=e; sb+=e*b; mg+=e*d; } float w=o==0?1.:.38; h+=sb/sw*w; g+=mg/sw*w; } h/=1.38;
        float lit=clamp(.5+dot(normalize(vec3(g.x,.42,g.y)),uSunDir)*.62-.2,0.,1.); c=mix(vec3(.40,.17,.46),vec3(.95,.47,.42),smoothstep(.25,.75,h)); c=mix(c,vec3(1.,.86,.70),lit*smoothstep(.3,.9,h)); bmp=vec3(g.x,0.,g.y)*1.25; emi+=vec3(.30,.08,.16)*(1.-smoothstep(.2,.7,h))*.3;` });
    const near: T[] = []; for (let i = 0; i < 26; i++) { const a = i * 2.399, R = 96 + ((i * 37) % 100) * 1.5; cloudCluster(near, k.rng, Math.sin(a) * R, SEA + k.rng.range(0, 7), -60 + Math.cos(a) * R * 1.35, k.rng.range(16, 30), 5); }
    for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1; cloudCluster(near, k.rng, s * k.rng.range(118, 210), k.rng.range(-6, 74), 90 - i * 36, k.rng.range(12, 22), 5); }
    k.puffs(near, '#fff0de', '#b374b4', { detail: 3, drift: [0.55, 560], warm: '#ffd08a' });
    for (const [x, z, h, r, s] of [[-108, -58, 210, 8, 0], [112, -112, 230, 9.5, 2], [104, 66, 190, 7, 4], [-116, 84, 200, 7.5, 1], [-128, -214, 230, 10, 3], [98, -262, 220, 8.5, 5]]) stalk(k, x, z, h, r, s);
    roof(k, 74, -186, -0.5, 1); roof(k, -96, -150, 0.6, 0.86); roof(k, -120, 24, 1.2, 0.8);
    // clothes line of bunting between stalks would hide the race, so only birds and drifting seeds cross the sky
    let b = new Batch(); bird(b, '#fff3e6'); k.flyers(b, k.mat({ double: true, flap: [4.6, 0.5, 0.15] }), 14, (i, t, o) => { const g = i % 2, j = Math.floor(i / 2), n = Math.ceil(j / 2), s = j % 2 ? 1 : -1, a = t * (g ? 0.045 : 0.06) + g * 3 - n * 0.03, R = 112 + g * 46 + s * n * 6; o.set(Math.sin(a) * R, 18 + g * 34 + Math.sin(t * 0.8 + j) * 0.7, -30 - Math.cos(a) * R); }, () => 2.4);
    b = new Batch(); b.ball(0.09, '#8a5a3a', {}, { seg: 6 }); b.cyl(0.02, 0.02, 0.9, '#d9b48a', {}, { seg: 4 }); for (let i = 0; i < 10; i++) b.leaf(0.62, 0.06, '#fff6e6', { y: 0.9, ry: i * 0.628, rx: -0.75 }, { bend: 0.4, seg: 2 }); const n = 30, sd = Array.from({ length: n }, () => [k.rng.range(-50, 50), k.rng.range(-20, 50), k.rng.range(-60, 60), k.rng.range(0.6, 1.2)]); k.flyers(b, k.mat({ double: true }), n, (i, t, o) => { const e = k.eye, [x, y, z] = sd[i], w = (v: number, c: number, B: number) => ((((v - c + B / 2) % B) + B) % B) - B / 2 + c; o.set(w(x + t * 1.1 + Math.sin(t * 0.5 + i), e.x, 90), w(y + t * 0.25 + Math.sin(t * 0.7 + i) * 0.8, e.y + 4, 44), w(z + Math.cos(t * 0.4 + i), e.z, 90)); }, (i) => sd[i][3]);
    k.sprites(120, `p=wrap3(s.xyz*vec3(70.,44.,70.)+vec3(uT*.8+sin(uT*.3+i),sin(uT*.4+i*2.)*1.2+uT*.1,uT*.3),vec3(70.,44.,70.)); r=.05+.09*s.w; k=vec4(1.,.82,.5,.55+.4*sin(uT*1.3+i));`, { add: true });
    k.sprites(10, `p=vec3(sin(i*2.4)*(96.+s.x*60.),-26.+s.y*8.,-60.+cos(i*2.4)*(130.+s.z*60.)); r=40.+20.*s.w; k=vec4(1.,.72,.6,.16);`, { soft: 1.4 });
  },
};
