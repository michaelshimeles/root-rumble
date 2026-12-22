import { Batch } from '../batch';
import type { Theme } from '../kit';
import { dragonfly, mushroom, roundTree, tuft } from '../props';
import { band, blend, farLights, ridge } from './common';

const W = -2; // the pond level's own water line; it hides its fallback sheet when ours is there
const WATER = `vec2 p=vWP.xz; float t=uT; vec3 v=normalize(vWP-cameraPosition); float dist=length(vWP-cameraPosition);
  vec2 g=vec2(0.); g+=vec2(1.,.4)*cos(dot(p,vec2(.21,.09))+t*.8)*.05; g+=vec2(-.5,1.)*cos(dot(p,vec2(-.13,.27))+t*.65)*.05; g+=vec2(.8,-.6)*cos(dot(p,vec2(.47,-.38))+t*1.3)*.035; g+=(vec2(vn(p*.8+t*.4),vn(p*.8-t*.35+9.))-.5)*.14;
  float ring=0.; for(int i=0;i<2;i++){ vec2 s=vec2(24.,29.)*(1.+.37*float(i)),id=floor(p/s+float(i)*.4); vec2 q=p-(id-float(i)*.4+.25+.5*h22(id+float(i)*7.))*s; float r=length(q),ph=fract(t*.13+h21(id+3.)),R=ph*12.; float w=smoothstep(1.3,0.,abs(r-R))*(1.-ph)*smoothstep(0.,.12,ph)+.6*smoothstep(1.,0.,abs(r-R*.62))*(1.-ph)*ph; ring+=w; g+=q/max(r,.2)*w*.4*sin((r-R)*3.); }
  float fr=pow(1.-max(-v.y,0.),2.6),deep=fbm(p*.03+4.); c=mix(vec3(.012,.115,.115),vec3(.05,.26,.20),deep); c=mix(c,vec3(.17,.34,.13),smoothstep(40.,90.,abs(p.x)+8.*vn(p*.07))*.65);
  float ca=vn(p*.42+g*5.+t*.12)*vn(p*.61-g*4.-t*.1+5.); c+=vec3(.12,.24,.16)*smoothstep(.3,.62,ca)*(1.-fr); emi+=vec3(.55,.62,.5)*ring*.13+vec3(1.,.8,.55)*pow(max(dot(reflect(v,normalize(vec3(g.x,1.,g.y))),uSunDir),0.),90.)*.9;
  bmp=vec3(g.x,0.,g.y)*mix(1.4,.35,smoothstep(20.,140.,dist)); rgh=1.;`;
export const pond: Theme = {
  sky: { top: '#6fb7bd', mid: '#b5dcc9', low: '#ffe8c4', ground: '#9fc9b4', midAt: 0.3, glow: '#ff9a5c', disc: '#fff0c8', discPower: 7, discSize: 0.07, clouds: { lit: '#fff3df', shade: '#cfc7c0', cover: 0.4, scale: 0.8, flat: 0.3, seed: 21 } },
  sun: { dir: [0.6, 0.6, -0.34], color: '#ffe0ae', power: 3.1 }, fill: { sky: '#bfe8e0', ground: '#5f9a7c', power: 0.85 }, rim: { dir: [-0.3, 0.55, 0.85], color: '#ffd9b0', power: 0.85 },
  fog: { color: '#cfe3cd', near: 80, far: 420, mist: [5, -4, 0.3] }, env: 0.55, blur: 0.011, res: 768, exposure: 0.96,
  far(k) {
    farLights(k, { key: { dir: [0.6, 0.5, -0.34], color: '#ffdcae', power: 2.6, size: 700 }, ambient: ['#cfeae0', 1.6] }); ridge(k, 900, 90, 46, 2.1, '#dbe6cb', '#a8cdb9'); const h = ridge(k, 520, 26, 18, 0.4, '#cfdfb0', '#86b58c'), h2 = ridge(k, 380, 3, 6, 3.1, '#c3d69a', '#6fa368');
    for (let i = 0; i < 150; i++) { const n = i % 2, a = k.rng.range(0, 6.28), r = n ? 376 : 514; k.far.matte.in({ x: Math.sin(a) * r, y: (n ? h2 : h)(a) - 4, z: -Math.cos(a) * r }, () => roundTree(k.far.matte, k.rng.range(38, 74) * (n ? 0.75 : 1), ['#4f8f5a', '#6fa552', '#3f7f62', '#8fb35a'][i % 4], i)); }
    // weeping willows
    for (const [a, s] of [[0.62, 1], [-0.75, 1.2], [2.3, 1], [-2.5, 1.1]]) k.far.in({ x: Math.sin(a) * 300, y: -14, z: -Math.cos(a) * 300, s }, () => { k.far.matte.tube([[0, 0, 0], [6, 40, 0], [-4, 78, 4]], 9, 5, '#6b4a34'); k.far.matte.ball(42, '#5f9450', { y: 88, sy: 0.62 }, { to: '#b5cf62' }); for (let i = 0; i < 60; i++) { const q = i * 2.4, d = 20 + (i % 7) * 4.4; k.far.leaf.leaf(58 + (i % 5) * 9, 7, '#8fb84e', { x: Math.sin(q) * d, z: Math.cos(q) * d, y: 92 - (i % 7) * 3, ry: q, rx: 1.05 }, { bend: 0.9, tipC: '#4f8a4a' }); } });
  },
  near(k) {
    const w = k.ground(900, 900, { y: W, z: -130 }, { rough: 0.1, env: 1.25, code: WATER }); w.name = 'pond-water';
    const reed = k.mat({ double: true, rough: 0.75, sway: 0.22 }), pad = k.mat({ double: true, rough: 0.45 });
    // cattails
    let b = new Batch(); for (let i = 0; i < 4; i++) { const a = i * 2.2, h = 27 + (i % 3) * 6, x = Math.sin(a) * 2.2, z = Math.cos(a) * 2.2; b.tube([[x, 0, z], [x * 1.3, h * 0.5, z * 1.3], [x * 2, h, z * 2]], 0.34, 0.22, '#5f8f3a', {}, { to: '#a9c25a', seg: 5, sides: 5 }); b.tube([[x * 1.78, h * 0.8, z * 1.78], [x * 1.95, h * 0.96, z * 1.95]], 1.05, 0.95, '#7a4524', {}, { to: '#a5662f', seg: 2, sides: 8 }); b.ball(1.02, '#a5662f', { x: x * 1.95, y: h * 0.96, z: z * 1.95 }, { seg: 8 }); b.ball(1.05, '#7a4524', { x: x * 1.78, y: h * 0.8, z: z * 1.78 }, { seg: 8 }); }
    for (let i = 0; i < 9; i++) b.leaf(24 + (i % 4) * 5, 1.9, '#2f7a4a', { x: Math.sin(i * 2.4) * 2.6, z: Math.cos(i * 2.4) * 2.6, ry: i * 2.4, rx: -1.42 + (i % 3) * 0.09 }, { bend: 0.55 + (i % 3) * 0.2, tip: 0.5, cup: 0.4, tipC: '#b5d062', seg: 5 });
    const cat = band(k, 64, { x: [42, 84], y: W - 0.5, z: [80, -330], s: [0.5, 0.95] }); k.many(b, reed, cat);
    b = new Batch(); tuft(b, 15, 11, 2, '#2c7350', '#a8cf5e'); k.many(b, reed, band(k, 80, { x: [38, 88], y: W - 0.5, z: [80, -330], s: [0.5, 1.3] }));
    // lily pads and lotus flowers
    b = new Batch(); { const n = 18, r = 5; for (let i = 0; i < n; i++) b.leaf(r, r * 0.42, '#2f8a4a', { ry: 0.25 + (i / n) * 5.8 }, { bend: -0.16, cup: 0, tip: 2.6, tipC: '#8fcf5a', seg: 4 }); } k.many(b, pad, band(k, 70, { x: [32, 74], y: W + 0.18, z: [76, -330], s: [0.55, 1.5], lean: 0.02 }), (i) => ['#ffffff', '#ffe6c0', '#d6ffdf'][i % 3]);
    ['#f58ab0', '#fff3e6'].forEach((c, j) => { b = new Batch(); for (let q = 0; q < 3; q++) for (let i = 0; i < 9 - q; i++) b.leaf(4.6 - q * 0.8, 2, blend(c, '#e0447a', 0.35), { ry: (i / (9 - q)) * 6.283 + q * 0.4, rx: -0.35 - q * 0.42, y: 0.3 }, { bend: -0.6, cup: 0.4, tipC: c, seg: 4 }); b.ball(1.1, '#ffc53a', { y: 1.5, sy: 0.8 }, { seg: 8 }); k.many(b, pad, band(k, 13, { x: [34, 66], y: W + 0.4, z: [70, -325], s: [0.8, 1.35], side: j ? 1 : undefined })); });
    // mossy stones, a sunken log and a toadstool bank
    const N = k.near; for (const t of band(k, 26, { x: [44, 90], y: W - 1.5, z: [84, -335], s: [4, 12] })) { N.matte.ball(1, '#6f7a70', { ...t, sy: 0.62, sx: 1.25 }, { seg: 12, to: '#9aa88c', ao: 0.4 }); N.matte.ball(0.98, '#5f9a45', { ...t, y: t.y! + t.s! * 0.13, sy: 0.55, sx: 1.18 }, { seg: 12, to: '#a9cf5a' }); }
    for (const [x, z, a, l] of [[-58, -70, 0.7, 46], [60, -168, -0.5, 52], [-60, -262, 1.1, 40], [54, 30, 0.4, 38]]) N.in({ x, y: W + 1, z, ry: a, rx: 0.09 }, () => { N.matte.tube([[0, 0, -l / 2], [1, 1.2, 0], [0, 0, l / 2]], 5, 4.2, '#6b4a34', {}, { sides: 14, to: '#a07850' }); N.matte.cyl(4.1, 4.1, 0.5, '#d9b27a', { z: l / 2, rx: Math.PI / 2 }, { seg: 16 }); N.matte.cyl(2.4, 2.4, 0.6, '#b98a55', { z: l / 2, rx: Math.PI / 2 }, { seg: 16 }); N.matte.ball(4.6, '#6fa845', { y: 2.4, z: -4, sy: 0.6, sz: 2.4 }, { seg: 12, to: '#b5d862' }); N.matte.in({ y: 4.2, z: 9, rz: -0.2 }, () => mushroom(N.matte, 8, '#f2a516')); N.matte.in({ y: 4, z: 14, x: 1, rz: 0.2 }, () => mushroom(N.matte, 5.5, '#ff7f32')); });
    // frog-green snail-free shore at the end of the race
    N.matte.ball(1, '#4f8a3c', { y: W - 5, z: -372, sx: 150, sy: 17, sz: 40 }, { seg: 28, to: '#a5c95a' }); for (let i = 0; i < 9; i++) N.matte.in({ x: (i - 4) * 26 + 6, y: W + 6, z: -372 + (i % 3) * 7 }, () => roundTree(N.matte, 44 + (i % 3) * 10, ['#4f8f4a', '#79a848', '#3f7f55'][i % 3], i));
    b = new Batch(); dragonfly(b, '#2f9fb0'); k.flyers(b, k.mat({ double: true, rough: 0.35, flap: [46, 0.5, 0.1] }), 9, (i, t, o) => { const s = i % 2 ? 1 : -1, a = t * 0.55 + i * 1.9; o.set(s * (31 + 6 * Math.sin(a)), 4 + 3.4 * Math.sin(a * 0.7 + i) , 6 - i * 27 + 13 * Math.sin(a * 0.83 + i)); }, (i) => 1.5 + (i % 3) * 0.4);
    // drifting mist banks, then pollen
    k.sprites(34, `p=vec3((s.x-.5)*190.,${(W + 2.6).toFixed(1)}+s.w*2.5,70.-s.y*400.); p.x+=sin(uT*.05+i)*14.; float m=smoothstep(30.,48.,abs(p.x)); r=17.+13.*s.z; k=vec4(.93,.95,.86,.2*m+.05);`, { soft: 1.3 });
    k.sprites(90, `p=wrap3(s.xyz*vec3(60.,26.,60.)+vec3(uT*.4,sin(uT*.4+i*2.)*1.2,uT*.15),vec3(60.,26.,60.)); r=.05+.08*s.w; k=vec4(1.,.95,.7,.5+.4*sin(uT*1.5+i));`, { add: true });
    for (let i = 0; i < 6; i++) k.ray([70, 60, -30 - i * 56], [4, W, 8 - i * 56], 7, 20, 0.07);
  },
};
