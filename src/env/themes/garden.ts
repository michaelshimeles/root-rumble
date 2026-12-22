import { Batch } from '../batch';
import type { Kit, Theme } from '../kit';
import { butterfly, daisy, flowerpot, mushroom, roundTree, snail, sunflower, tuft, tulip, windmill, sails } from '../props';
import { band, farLights, ridge } from './common';

const G = -14;
/** One long picket fence wall, instanced. */
function fence(k: Kit) {
  const b = new Batch(), w = 7.4, h = 25; b.slab([[-w / 2, 0], [w / 2, 0], [w / 2, h - 4.6], [0, h], [-w / 2, h - 4.6]], 1.2, '#e9d3ab', {}, { to: '#fff2d6', bevel: 0.35 });
  for (const y of [5.5, 16.5]) b.cyl(0.42, 0.36, 0.5, '#a08a68', { y, z: 0.9, rx: Math.PI / 2 }, { seg: 7 });
  const at = [], step = 9.3; for (let z = 78; z > -336; z -= step) for (const s of [-1, 1]) at.push({ x: s * 66, y: G - 0.5 + k.rng() * 0.9, z, ry: (-s * Math.PI) / 2, rz: (k.rng() - 0.5) * 0.035 });
  for (let x = -62; x <= 62; x += step) at.push({ x, y: G - 0.4 + k.rng() * 0.8, z: -338, rz: (k.rng() - 0.5) * 0.03 }, { x, y: G - 0.4 + k.rng() * 0.8, z: 80, ry: Math.PI, rz: (k.rng() - 0.5) * 0.03 });
  k.many(b, k.mat({ rough: 0.8, code: 'float g=fbm(vec2((vWP.x+vWP.z)*.9,vWP.y*.07)); c*=.86+.22*g; c=mix(c,vec3(.36,.42,.18),smoothstep(-9.,-14.5,vWP.y)*.55*g);' }), at, () => ['#ffffff', '#fbeedd', '#fff8ec'][k.rng.int(0, 2)]);
  const m = k.near.matte; for (const s of [-1, 1]) for (const y of [5.5, 16.5]) m.box(1.2, 3.2, 420, '#dcc497', { x: s * 67.6, y: G + y - 1.6, z: -129 }); for (const z of [-339.6, 81.6]) for (const y of [5.5, 16.5]) m.box(136, 3.2, 1.2, '#dcc497', { y: G + y - 1.6, z });
}
function shed(k: Kit) {
  const m = k.near.matte, g = k.near.glow; k.near.in({ x: 6, y: G, z: -306, ry: 0.08 }, () => {
    for (let i = 0; i < 12; i++) m.box(6.1, 34, 40, i % 2 ? '#5f8f86' : '#6b9c92', { x: (i - 5.5) * 6 }, { to: '#7fb0a4', ao: 0.35, r: 0.4 });
    m.slab([[-39, 33], [39, 33], [0, 56]], 39, '#5f8f86', {}, { to: '#7fb0a4' });
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) m.box(9.4, 1.6, 48, i % 2 ? '#c2543a' : '#d0673f', { x: s * (4.2 + i * 7.6), y: 56.2 - i * 4.6, rz: -s * 0.545 }, { r: 0.5 });
    m.box(20, 28, 1.6, '#f3dfb4', { x: -12, z: 20.2 }, { r: 0.4 }); m.box(17, 26, 1.8, '#b4573a', { x: -12, y: 0.4, z: 20.8 }, { r: 0.4, ao: 0.25 }); for (const y of [5, 20]) m.box(15, 1.6, 0.8, '#8f3f2a', { x: -12, y, z: 21.9 }); k.near.metal.ball(1, '#ffd166', { x: -5.8, y: 13.5, z: 22.6 }, { seg: 10 });
    m.box(18, 16, 1.6, '#f3dfb4', { x: 18, y: 10, z: 20.2 }, { r: 0.4 }); g.box(15, 13, 0.6, '#ffe3a0', { x: 18, y: 11.5, z: 20.9 }); m.box(1, 13, 1, '#f3dfb4', { x: 18, y: 11.5, z: 21.2 }); m.box(15, 1, 1, '#f3dfb4', { x: 18, y: 17.5, z: 21.2 }); m.box(21, 3, 5, '#8f5a34', { x: 18, y: 6.6, z: 22.4 }, { r: 0.4 });
    for (let i = 0; i < 7; i++) m.ball(2, ['#ef4a78', '#ffd166', '#fff1d0'][i % 3], { x: 10 + i * 2.7, y: 10.4 + (i % 2), z: 23 }, { seg: 8 });
  }); k.shade(6, G, -306, 42, 34, 0.5);
}
export const garden: Theme = {
  sky: { top: '#5fb3dc', mid: '#a9dbe0', low: '#ffe3ae', ground: '#c9cf86', midAt: 0.34, glow: '#ffb45e', disc: '#ffe9b8', discPower: 6, discSize: 0.06, clouds: { lit: '#fff6e2', shade: '#e8b99c', cover: 0.5, scale: 1.15, flat: 0.2, seed: 11 } },
  sun: { dir: [0.66, 0.62, 0.4], color: '#ffd89a', power: 3.5 }, fill: { sky: '#bfe3f2', ground: '#b98a4a', power: 0.85 }, rim: { dir: [-0.5, 0.45, -0.8], color: '#ffc98a', power: 0.9 },
  fog: { color: '#f3e2b2', near: 130, far: 620 }, env: 0.36, exposure: 0.96, blur: 0.006, res: 768,
  far(k) {
    farLights(k, { key: { dir: [0.66, 0.5, 0.4], color: '#ffd89a', power: 3.2, size: 700 }, ambient: ['#bfdcf0', 1.5] });
    ridge(k, 900, 82, 34, 1.3, '#dcd8a6', '#b9cfae'); const h2 = ridge(k, 640, 42, 22, 4.1, '#cfcf84', '#9fc07a'); const h3 = ridge(k, 430, 14, 13, 2.2, '#b9c468', '#8fb455');
    for (let i = 0; i < 150; i++) { const near = i % 3 === 0, a = k.rng.range(0, 6.28), r = near ? 426 : 632, h = (near ? h3 : h2)(a) - 3; k.far.matte.in({ x: Math.sin(a) * r, y: h, z: -Math.cos(a) * r }, () => roundTree(k.far.matte, k.rng.range(20, 38) * (near ? 0.8 : 1), ['#6fa04a', '#86ad4c', '#5f9455', '#c79a45'][k.rng.int(0, 3)], i)); }
    k.far.in({ x: 210, y: 16, z: -360, ry: -0.5, s: 1.1 }, () => { const m = k.far.matte; m.box(60, 34, 34, '#f1dcb4', {}, { ao: 0.2 }); m.slab([[-34, 33], [34, 33], [0, 58]], 38, '#b9583a'); m.box(8, 24, 8, '#a5613f', { x: 16, y: 44 }); for (const x of [-18, 0, 18]) m.box(8, 11, 1, '#6b8a96', { x, y: 14, z: 17 }); m.box(26, 24, 26, '#e2c795', { x: 42 }); m.slab([[-16, 23], [16, 23], [0, 36]], 30, '#a94f34', { x: 42 }); });
    k.far.in({ x: -260, y: 20, z: -420, ry: 0.5 }, () => { windmill(k.far, 78, '#f3e0b8', '#c2543a'); k.far.matte.in({ y: 68, z: 17, rz: 0.4 }, () => sails(k.far.matte, 40, '#fff6e2')); });
  },
  near(k) {
    k.ground(700, 760, { y: G, z: -130 }, { rough: 0.95, env: 0.4, seg: [40, 44], height: (x, z) => { const o = Math.max(0, Math.abs(x) - 26); return Math.sin(x * 0.05 + z * 0.021) * 0.5 + Math.sin(z * 0.047) * 0.4 + Math.min(5, Math.max(0, o - 44) * 0.06); },
      code: `float s=sq(vWP.x/26.+.25+.02*sin(vWP.z*.05)),n=fbm(vWP.xz*.045),f=vn(vWP.xz*vec2(2.6,.8)),f2=vn(vWP.zx*vec2(3.1,1.1)); c=mix(vec3(.135,.29,.045),vec3(.24,.43,.07),s); c=mix(c,vec3(.42,.5,.1),smoothstep(.45,.85,n)*.6); c*=.72+.5*f*f2+.18*n;
        vec2 q=vWP.xz*.42; vec2 id=floor(q),o=h22(id); float d=length(fract(q)-.25-o*.5),a=fwidth(q.x)+fwidth(q.y); float on=step(.86,h21(id+3.))*smoothstep(.55,.7,vn(vWP.xz*.03+9.)); vec3 fl=mix(vec3(1.,.95,.85),vec3(1.,.72,.12),step(.95,h21(id+8.))); c=mix(c,fl,on*smoothstep(.13+a,.13-a,d)*clamp(1.3-a*2.,0.,1.));` });
    fence(k); shed(k);
    const leafy = k.mat({ double: true, rough: 0.7, sway: 0.16 }), low = k.mat({ double: true, rough: 0.75, sway: 0.5 });
    let b = new Batch(); sunflower(b, 24, { tilt: 0.12 }); const sf = band(k, 26, { x: [46, 58], y: G, s: [0.8, 1.15], face: 0.75 }); k.many(b, leafy, sf); for (const t of sf) k.shade(t.x!, G, t.z!, 4, 18, 0.34);
    b = new Batch(); sunflower(b, 46, { tilt: 0.2, petal: '#ffb52e' }); k.many(b, leafy, band(k, 12, { x: [74, 84], y: G, s: [0.85, 1.1], face: 0.6 }));
    const tl = band(k, 54, { x: [33, 60], y: G, s: [0.65, 1.1] }); ['#ee3f70', '#ff7a2a', '#b45ac4'].forEach((c, j) => { b = new Batch(); tulip(b, 17, c); k.many(b, low, tl.filter((_, i) => Math.floor(i / 4) % 3 === j)); }); for (const t of tl) k.shade(t.x!, G, t.z!, 2.6, 8, 0.26);
    b = new Batch(); daisy(b, 13); k.many(b, low, band(k, 54, { x: [29, 58], y: G, s: [0.6, 1.1] }));
    b = new Batch(); tuft(b, 9, 9); k.many(b, low, band(k, 150, { x: [27, 64], y: G - 0.3, s: [0.5, 1.35] }), (i) => ['#ffffff', '#e8ffd0', '#fff2b0'][i % 3]);
    const N = k.near, pots: [number, number, number, number, string][] = [[-42, 14, 9, 0.2, '#ef4a78'], [44, -64, 10, 0.5, '#ffd166'], [-44, -150, 11, 1, '#ff7f32'], [40, -232, 9, 0, '#c86ad0']];
    for (const [x, z, r, a, c] of pots) { N.in({ x, y: G, z, ry: a }, () => { flowerpot(N, r); for (let i = 0; i < 6; i++) N.leaf.in({ x: Math.sin(i * 2.4) * r * 0.5, z: Math.cos(i * 2.4) * r * 0.5, y: r * 1.7, ry: i * 2, rx: 0.1 * (i % 3) }, () => (i % 2 ? daisy(N.leaf, r * 1.4, c) : tuft(N.leaf, r * 1.2, 5, i))); }); k.shade(x, G, z, r * 1.1, r * 2.4, 0.55); }
    N.in({ x: -38, y: G, z: -84, ry: 0.7 }, () => snail(N, 11, '#c8623a')); k.shade(-38, G, -84, 5, 5, 0.5); N.in({ x: 36, y: G, z: -182, ry: -2.2 }, () => snail(N, 9, '#6b3a78')); k.shade(36, G, -182, 4, 4, 0.5);
    for (const [x, z, h, c] of [[-31, -40, 9, '#e8432e'], [-35, -47, 6, '#e8432e'], [33, -118, 10, '#f2a516'], [37, -126, 6.5, '#f2a516'], [-33, -214, 9, '#e8432e'], [33, 24, 8, '#e8432e']] as const) { N.matte.in({ x, y: G, z }, () => mushroom(N.matte, h, c)); k.shade(x, G, z, h * 0.42, h * 0.7, 0.5); }
    // watering can
    N.in({ x: 38, y: G, z: -18, ry: -0.6 }, () => { const g = N.metal, c = '#5a9aa6'; g.cyl(8, 7, 13, c, {}, { seg: 28, ao: 0.3, to: '#86c0c4' }); g.ring(7, 0.5, '#d6ecec', { y: 13 }); g.cyl(6.6, 6.6, 0.2, '#1f3a44', { y: 12.4 }); g.tube([[0, 3, 7], [0, 8, 13], [0, 15, 17]], 1.7, 1.1, c); g.cyl(1, 3.4, 3, '#d9a441', { y: 14.6, z: 16.6, rx: 0.65 }); g.tube([[0, 12, -6.4], [0, 14, -14], [0, 5, -13], [0, 2, -7.6]], 0.7, 0.7, '#d9a441'); g.tube([[0, 13, 6], [0, 20, 2], [0, 20, -3], [0, 13, -6]], 0.6, 0.6, '#d9a441'); }); k.shade(38, G, -18, 9, 13, 0.55);
    // trowel left standing in the lawn
    N.in({ x: -36, y: G - 2, z: -118, ry: 0.5, rx: 0.16, rz: 0.12 }, () => { N.metal.slab([[0, -3], [4.4, 4], [4.6, 11], [2.6, 13.4], [-2.6, 13.4], [-4.6, 11], [-4.4, 4]], 0.7, '#b9c6c9', {}, { bevel: 0.3 }); N.metal.tube([[0, 12, 0], [0, 16, 1.2], [0, 19, 0]], 0.7, 0.7, '#b9c6c9'); N.gloss.lathe([[0.9, 18.6], [1.5, 19.4], [1.3, 23], [1.9, 28], [1.4, 30.4], [0, 31]], '#e4572e'); }); k.shade(-36, G, -118, 4, 24, 0.45);
    b = new Batch(); butterfly(b, '#ffffff'); k.flyers(b, k.mat({ double: true, flap: [11, 1.0, 0.05] }), 14, (i, t, o) => { const s = i % 2 ? 1 : -1, a = t * (0.32 + i * 0.013) + i * 2.1; o.set(s * (34 + 5 * Math.sin(a * 1.3)), 0 + 5 * Math.sin(a * 0.9 + i) + Math.sin(t * 2.6 + i), 12 - i * 19 + Math.sin(a) * 12); }, (i) => 1.1 + (i % 3) * 0.35).geometry.name = 'butterfly';
    k.sprites(110, `p=wrap3(s.xyz*vec3(70.,40.,70.)+vec3(uT*.5+sin(uT*.3+i),sin(uT*.4+i*2.)*1.2,uT*.2),vec3(70.,40.,70.)); r=.05+.09*s.w; k=vec4(1.,.86,.5,.5+.4*sin(uT*1.3+i));`, { add: true });
    for (let i = 0; i < 9; i++) { const z = 20 - i * 34, x = -44 + (i % 3) * 8; k.ray([x + 66, 48, z + 30], [x, G, z], 3, 9, 0.055); }
  },
};
