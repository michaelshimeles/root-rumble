import { Batch } from '../batch';
import type { Kit, Theme } from '../kit';
import { curtain, egg, flowerpot, jar, milkBottle, mug, pan, tuft } from '../props';
import { farLights } from './common';
import { dresser, panRail, pendant, plant, shell, windows, type Room } from './room';

const G = -14, ROOM: Room = { half: [330, 380], floor: -125, ceil: 170, wall: '#f6e3bd', panel: '#7fa58c', trim: '#fff6e0', boards: ['#a8693f', '#c98a55'], sky: '#fff6da', low: '#cfe39a', power: 2.6 };
const WOOD = `float w=11.,x=vWP.x/w,id=floor(x),z=vWP.z*.055+h21(vec2(id,3.))*9.,jz=floor(z); float g=fbm(vec2(vWP.x*1.1+id*17.,vWP.z*.05+id*5.)),g2=vn(vec2(vWP.x*5.,vWP.z*.16+id)); float t=h21(vec2(id,jz)); c=mix(vec3(.40,.19,.072),vec3(.62,.34,.15),t*.65+g*.45); c*=.84+.26*g2; c*=1.-.55*ln(x,.012)-.5*ln(z,.0035); rgh=.75+.4*g2;`;
/** Splashback wall, shelf, hanging pans. Runs the whole course on the left. */
function wall(k: Kit) {
  const m = k.near.matte, X = -74, len = 470, zc = -130;
  k.mesh(new Batch().box(4, 230, len, '#ffffff').build(), k.mat({ rough: 0.22, env: 1.2, code: `vec2 q=vec2(vWP.z,vWP.y+14.)/9.; vec2 id=floor(q+.5); float gr=max(ln(q.x+.5,.03),ln(q.y+.5,.03)),r=h21(id),d=length(fract(q+.5)-.5);
    c=mix(vec3(.84,.77,.62),vec3(.92,.86,.74),r); vec3 blu=mix(vec3(.10,.33,.36),vec3(.17,.44,.44),r); float row=id.y; c=mix(c,blu,step(abs(row-2.),.5)); c=mix(c,mix(blu,vec3(.80,.34,.16),step(.5,fract(id.x*.5))),step(.84,h21(id+4.))*step(2.5,row)*(smoothstep(.34,.32,d)-smoothstep(.2,.18,d)+smoothstep(.1,.08,d)));
    c=mix(c,vec3(.66,.55,.40),gr); rgh=mix(1.,3.4,gr); bmp=vec3(0.,(r-.5)*.06,(h21(id+9.)-.5)*.06);` }), { x: X - 2, y: G, z: zc }, { receive: true });
  m.box(5, 4, len, '#c98d53', { x: X + 1, y: G, z: zc }, { r: 1 }); m.box(20, 2.6, len, '#a8693f', { x: X + 9, y: 17, z: zc }, { to: '#c98d53', r: 0.6 });
  for (let z = 70; z > -340; z -= 52) { m.slab([[0, 0], [15, 0], [15, -1.6], [3, -13], [0, -13]], 2.2, '#8f5a34', { x: X, y: 17, z }, { bevel: 0.3 }); }
  k.near.metal.cyl(0.55, 0.55, len, '#e0b060', { x: X + 9, y: 13, z: zc - len / 2, rx: Math.PI / 2 }, { seg: 8 });
  const cu = ['#d9793f', '#e58c4c', '#c4632f'], S = k.near; let i = 0;
  for (let z = 62; z > -330; z -= 26, i++) if (i % 5 === 4) S.in({ x: X + 11, y: 13, z, ry: Math.PI / 2, rz: 0.05 }, () => { S.matte.cyl(0.7, 0.7, 12, '#a8713f', { y: -12 }, { seg: 8 }); S.gloss.ball(3.4, '#c98d53', { y: -14, sy: 1.3, sz: 0.4 }, { seg: 14 }); }); else S.in({ x: X + 11, y: 12.6, z, ry: Math.PI / 2, rz: ((i * 7) % 5 - 2) * 0.03 }, () => pan(S, 4.6 + ((i * 3) % 4) * 0.6, cu[i % 3]));
  const fills = ['#e4572e', '#ffcf5a', '#8fbf6a', '#f3dfb4', '#a3214f', '#d98a3a']; i = 0;
  for (let z = 74; z > -335; z -= 13, i++) S.in({ x: X + 10, y: 19.6, z }, () => (i % 7 === 3 ? (flowerpot(S, 3.6), S.leaf.in({ y: 6 }, () => tuft(S.leaf, 9, 9, i, '#3f8f3a', '#b5df5a'))) : i % 7 === 6 ? mug(S, 4, fills[(i * 3) % 6], '#fff1d0') : jar(S, 4.2, 11 + (i % 3) * 3, fills[(i * 5) % 6], i % 2 ? '#8f5a34' : '#d8413a', i % 2 ? '#fff1d0' : undefined)));
}
function endWindow(k: Kit) { // the bright window everybody runs toward
  const m = k.near.matte, z = -342; m.box(190, 230, 4, '#f6e3bd', { x: 0, y: G, z: z - 3 }); m.box(190, 26, 6, '#7fa58c', { y: G, z: z - 2 }); m.box(190, 3, 9, '#fff6e0', { y: G + 26, z: z - 1 });
  k.near.glow.box(76, 92, 1, '#d7efae', { y: G + 36, z: z + 0.4 }, { to: '#fff8e0' }); for (let i = 0; i < 7; i++) k.near.glow.ball(12 + (i % 3) * 4, ['#a9d070', '#c2dd86', '#93c266'][i % 3], { x: (i - 3) * 12, y: G + 38 + (i % 2) * 4, z: z + 0.9, sz: 0.02 }, { seg: 14 });
  for (const x of [-40, 0, 40]) m.box(x ? 5 : 2.6, 96, 4, '#fff6e0', { x, y: G + 34, z: z + 3 }, { r: 0.6 }); for (const y of [34, 64, 96, 127]) m.box(82, y === 34 || y === 127 ? 5 : 2.4, 4, '#fff6e0', { y: G + y, z: z + 3 }, { r: 0.6 }); m.box(104, 4, 20, '#fff6e0', { y: G + 31, z: z + 8 }, { r: 1 });
  for (const s of [-1, 1]) curtain(m, 30, 112, '#e4572e', { x: s * 52, y: G + 26, z: z + 8 }, 6); k.near.metal.cyl(1, 1, 140, '#c98d53', { x: 70, y: G + 137, z: z + 8, rz: Math.PI / 2 }, { seg: 8 });
  for (const [x, c] of [[-26, '#d0673f'], [0, '#5a9aa6'], [25, '#d0673f']] as const) k.near.in({ x, y: G + 35, z: z + 9 }, () => { flowerpot(k.near, 6, c); k.near.leaf.in({ y: 10 }, () => tuft(k.near.leaf, 15, 12, x, '#3f8f3a', '#b5df5a')); });
}
export const kitchen: Theme = {
  sky: { top: '#f3e2c0', mid: '#f3e2c0', low: '#f3e2c0', ground: '#d9b98a' },
  sun: { dir: [0.62, 0.66, 0.3], color: '#ffe2b0', power: 3.0 }, fill: { sky: '#cfe0ea', ground: '#b98556', power: 0.95 }, rim: { dir: [-0.4, 0.5, -0.8], color: '#a9d3e6', power: 0.8 },
  fog: { color: '#ecd6ac', near: 150, far: 640 }, env: 0.42, blur: 0.017, res: 512, exposure: 0.95,
  far(k) {
    farLights(k, { key: { dir: [0.75, 0.5, 0.25], color: '#ffdca0', power: 1.5, size: 460 }, ambient: ['#ffe9cf', 1.5], points: [{ at: [60, 60, -120], color: '#ffd090', power: 900 }] }); shell(k, ROOM);
    windows(k, ROOM, { side: 'x', at: [-190, -40, 110, 260], w: 86, h: 130, y: -20 }); windows(k, ROOM, { side: 'z', at: [-200, 200], w: 86, h: 130, y: -20 }); dresser(k, 20, -125, 345, Math.PI, '#5f8f86');
    const m = k.far.matte; k.far.in({ x: 210, y: -125, z: -40 }, () => { m.box(150, 6, 250, '#b9783f', { y: 66 }, { r: 2 }); for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(9, 66, 9, '#a8693f', { x: x * 66, z: z * 112 }); for (let i = 0; i < 4; i++) m.in({ x: -96, z: -90 + i * 58 }, () => { m.box(34, 4, 34, '#d98a4a', { y: 40 }); m.box(4, 56, 34, '#d98a4a', { x: -16, y: 40 }); for (const a of [-1, 1]) for (const b of [-1, 1]) m.box(4, 40, 4, '#c47a3f', { x: a * 14, z: b * 14 }); }); k.far.in({ y: 72 }, () => { k.far.gloss.lathe([[9, 0], [24, 9], [32, 22], [30, 22], [20, 9], [0, 5]], '#fffaf0'); for (let i = 0; i < 9; i++) k.far.gloss.ball(9, ['#e8432e', '#ff9a3c', '#9ac94a'][i % 3], { x: Math.sin(i * 2.4) * 14, z: Math.cos(i * 2.4) * 14, y: 20 + (i % 3) * 4 }, { seg: 12 }); }); k.far.in({ x: 30, y: 72, z: 74 }, () => plant(k, 0, 0, 0, 1.3, '#5a9aa6')); });
    for (const z of [-130, -20, 90]) pendant(k, 190, 78, z, '#d9793f', 6, 170); panRail(k, 120, 120, 180, 0.4, 5); plant(k, 300, -30, 185, 1.6); plant(k, 300, -30, 35, 1.3, '#5a9aa6'); plant(k, -200, -125, 330, 4);
    k.far.in({ x: 292, y: -125, z: -300 }, () => { m.box(70, 180, 80, '#8fc0bd', {}, { r: 9 }); k.far.metal.box(3, 34, 5, '#fff', { x: -37, y: 104, z: -28 }); m.box(72, 1.5, 82, '#5f8f86', { y: 92 }); });
  },
  near(k) {
    k.ground(152, 480, { x: -1, y: G, z: -130 }, { rough: 0.62, env: 0.8, code: WOOD + `float fl=smoothstep(.52,.8,fbm(vWP.xz*.045+3.)*.8+.35*fbm(vWP.xz*.33)); c=mix(c,vec3(.93,.87,.76),fl*.72*step(-60.,vWP.x)); rgh=mix(rgh,1.5,fl);` });
    k.near.matte.box(7, 9, 480, '#9c5f36', { x: 74.5, y: G - 8.6, z: -130 }, { to: '#cf9259', r: 2.4 }); wall(k); endWindow(k);
    const S = k.near, sh = (x: number, z: number, r: number, h: number) => k.shade(x, G, z, r, h, 0.5);
    const put = (x: number, z: number, ry: number, r: number, h: number, f: () => void) => { S.in({ x, y: G, z, ry }, f); sh(x, z, r, h); };
    const crock = () => { S.gloss.lathe([[0, 0], [8, 0], [9.4, 3], [9.4, 13], [8.6, 16], [9.2, 17.4], [8.2, 17.6], [7.8, 14]], '#5a9aa6', {}, { ao: 0.35, to: '#8fc4c4', seg: 32 }); S.gloss.lathe([[9.46, 7], [9.52, 7.2], [9.52, 9.4], [9.46, 9.6]], '#fff1d0', {}, { seg: 32 }); [['#c98d53', 0.16, 0.5], ['#d9a066', -0.2, 2.2], ['#a8693f', 0.22, 4]].forEach(([c, r, a]) => S.matte.in({ y: 9, ry: a as number, rx: r as number }, () => { S.matte.cyl(0.8, 0.9, 25, c as string, {}, { seg: 9 }); S.matte.ball(3.2, c as string, { y: 27, sy: 1.5, sz: 0.4 }, { seg: 14 }); })); S.matte.in({ y: 9, ry: 5.2, rx: 0.22 }, () => { S.matte.cyl(0.7, 0.8, 17, '#e4572e', {}, { seg: 9 }); S.metal.tube([[0, 17, 0], [3.4, 24, 0], [0, 31, 0], [-3.4, 24, 0], [0, 17, 0]], 0.25, 0.25, '#dfe8e8', {}, { seg: 24, sides: 5 }); S.metal.tube([[0, 17, 0], [0, 24, 3.4], [0, 31, 0], [0, 24, -3.4], [0, 17, 0]], 0.25, 0.25, '#dfe8e8', {}, { seg: 24, sides: 5 }); }); };
    const flour = () => { S.matte.box(17, 27, 11, '#f7e7c6', {}, { r: 3.2, ao: 0.3, to: '#fff6e0' }); S.matte.box(17.4, 5, 7, '#f7e7c6', { y: 25.5, rz: 0.04 }, { r: 1.6 }); S.matte.box(12, 9, 0.5, '#e4572e', { y: 9, z: 5.5 }, { r: 0.2 }); for (let i = 0; i < 3; i++) S.leaf.leaf(6, 2.4, '#fff1d0', { x: 0, y: 11 + i * 1.6, z: 5.9, rx: -Math.PI / 2, rz: (i - 1) * 0.6 }, { bend: 0, cup: 0 }); S.matte.ball(9, '#fff8ea', { x: 9, z: 7, sy: 0.22 }, { seg: 16 }); };
    const bowl = (c: string, fruit: string[]) => { S.gloss.lathe([[5, 0], [5.4, 0.6], [10, 5], [12.4, 11], [12.9, 11.4], [12, 11.4], [9.2, 5.4], [0, 2.4]], c, {}, { ao: 0.3, seg: 36 }); for (let i = 0; i < 9; i++) S.gloss.ball(4.2, fruit[i % fruit.length], { x: Math.sin(i * 2.4) * 6.4 * (i ? 1 : 0), z: Math.cos(i * 2.4) * 6.4 * (i ? 1 : 0), y: 10 + (i > 5 ? 4.6 : i % 2), sz: 1.12 }, { seg: 14, ao: 0.2 }); };
    const eggs = () => { S.matte.box(18, 5, 36, '#b9c0b4', {}, { r: 1.4, ao: 0.3 }); for (let i = 0; i < 12; i++) if (i !== 7) egg(S, 3, ['#f0cfa8', '#fbead0', '#dca878'][i % 3], { x: (i % 2 ? 1 : -1) * 4.2, y: 2.6, z: (Math.floor(i / 2) - 2.5) * 5.8 }); };
    const board = () => { S.matte.in({ rx: -0.16 }, () => { S.matte.box(24, 34, 2.4, '#d9a066', {}, { r: 1.1, to: '#e8b57c' }); S.matte.box(6, 9, 2.4, '#e8b57c', { y: 32 }, { r: 1.1 }); for (let i = 0; i < 4; i++) S.matte.box(1, 33, 2.5, '#c08548', { x: -9 + i * 6, y: 0.4 }); S.matte.cyl(1.6, 1.6, 2.6, '#8f5a34', { y: 38, z: -1.3, rx: Math.PI / 2 }, { seg: 12 }); }); };
    const plates = () => { for (let i = 0; i < 6; i++) S.gloss.lathe([[4, 0], [5, 0.2], [10.6, 1.8], [10.6, 2.2], [5, 0.9], [0, 0.8]], ['#fffaf0', '#8fc4c4', '#ffd166'][i % 3], { y: i * 1.35, x: Math.sin(i * 3) * 0.3 }, { seg: 32 }); S.in({ y: 8.4 }, () => mug(S, 5, '#ffd166', '#fff1d0')); };
    const kettle = () => { const c = '#e4572e'; S.gloss.lathe([[0, 0], [9.5, 0], [11, 2], [10.4, 8], [7.4, 14], [4, 16.4], [3.6, 17]], c, {}, { ao: 0.4, seg: 36 }); S.gloss.lathe([[4.4, 16.6], [3.8, 17.8], [1, 18.8], [0, 18.9]], '#c23a2c', {}, { seg: 28 }); S.gloss.ball(1.3, '#2b2118', { y: 20 }, { seg: 10 }); S.gloss.tube([[0, 6, 8.6], [0, 9, 13], [0, 14, 15.5]], 2.3, 1.2, c, {}, { sides: 12 }); S.matte.tube([[0, 14, 7], [0, 24, 6], [0, 27, 0], [0, 24, -6], [0, 14, -7]], 0.9, 0.9, '#3a2a22', {}, { seg: 18 }); };
    put(-47, 6, 0.5, 9, 17, crock); put(-50, 40, 0.5, 9, 27, flour); put(-46, -34, 0.35, 11, 10, () => bowl('#fffaf0', ['#ffd84a', '#ffcf3a', '#b5d84a'])); put(-60, -58, Math.PI / 2, 12, 20, board); put(-44, -84, 0.2, 9, 5, eggs); put(-48, -122, 0.6, 9, 27, flour); put(-46, -160, -0.6, 11, 17, kettle); put(-47, -198, 1, 9, 17, crock); put(-46, -236, 0, 11, 10, () => bowl('#e8b04a', ['#e8432e', '#ff9a3c', '#9ac94a'])); put(-60, -262, Math.PI / 2, 12, 20, board); put(-46, -290, 0, 9, 27, flour);
    put(42, 28, 0, 11, 11, plates); put(46, -12, 0, 7, 32, () => milkBottle(S, 7.4, 34)); put(40, -46, -0.5, 11, 10, () => bowl('#5a9aa6', ['#e8432e', '#e8432e', '#ff6a3a'])); put(45, -82, -0.4, 11, 17, kettle); put(41, -118, 1.4, 9, 5, eggs); put(46, -152, 0, 8, 22, () => jar(S, 8, 23, '#f2a516', '#d8413a', '#fff1d0')); put(42, -190, -0.3, 11, 11, plates); put(46, -226, -0.5, 9, 27, flour); put(43, -262, 0.4, 9, 17, crock);
    for (let i = 0; i < 5; i++) k.ray([112, 74, 30 - i * 74], [14, G, -22 - i * 74], 15, 30, 0.1);
    k.sprites(170, `p=wrap3(s.xyz*vec3(60.,36.,60.)+vec3(uT*.35+sin(uT*.21+i)*1.4,sin(uT*.17+i*2.)*1.6-uT*.08,uT*.12),vec3(60.,36.,60.)); r=.035+.07*s.w; k=vec4(1.,.9,.68,.45+.3*sin(uT*.7+i));`, { add: true });
  },
};
