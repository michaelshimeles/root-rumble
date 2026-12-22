import { blend, type C } from '../batch';
import type { Kit, Theme } from '../kit';
import { jar, mug, pan } from '../props';
import { farGlow, farLights } from './common';
import { dresser, panRail, pendant, plant, shelfJars, shell, windows, type Room } from './room';

const G = -12.6, ROOM: Room = { half: [330, 330], floor: -135, ceil: 190, wall: '#4f6ea8', panel: '#35548c', trim: '#93a8d6', boards: ['#5a4038', '#6b4c40'], ceiling: '#48587f', sky: '#b4d0ff', low: '#5577b8', power: 1.7, curtain: '#7a4a78' };
/** Ring of gas flames with a cast-iron grate. */
function burner(k: Kit, x: number, z: number, r: number, lit = true) {
  const S = k.near; S.in({ x, y: G, z }, () => { S.gloss.cyl(r * 1.35, r * 1.3, 0.5, '#23283a', {}, { seg: 36 }); S.metal.cyl(r * 0.62, r * 0.56, 2, '#6a6f80', {}, { seg: 28 }); S.metal.cyl(r * 0.5, r * 0.46, 0.8, '#d9a35a', { y: 2 }, { seg: 28 });
    for (let i = 0; i < 6; i++) { S.matte.box(1.5, 1.5, r * 1.05, '#1b1f2c', { x: Math.sin(i * 1.047) * r * 0.92, z: Math.cos(i * 1.047) * r * 0.92, y: 4.4, ry: i * 1.047 }, { r: 0.4 }); S.matte.box(1.5, 4.6, 1.5, '#1b1f2c', { x: Math.sin(i * 1.047) * r * 1.4, z: Math.cos(i * 1.047) * r * 1.4 }, { r: 0.4 }); } S.matte.ring(r * 1.4, 0.8, '#1b1f2c', { y: 5.1 }, { seg: 40 }); });
  if (lit) flames.push([x, z, r * 0.62]);
}
let flames: [number, number, number][] = [];
function pot(k: Kit, x: number, z: number, r: number, h: number, c: C, y: number) { const S = k.near; S.in({ x, y, z }, () => { S.gloss.lathe([[0, 0], [r * 0.92, 0], [r, h * 0.08], [r, h * 0.94], [r * 1.05, h], [r * 1.02, h * 1.03]], c, {}, { ao: 0.45, seg: 40, to: blend(c, '#ffffff', 0.12) }); S.gloss.lathe([[r * 1.04, h * 1.02], [r * 0.9, h * 1.12], [r * 0.4, h * 1.22], [0, h * 1.24]], blend(c, '#ffffff', 0.08), {}, { seg: 40 }); S.metal.ball(r * 0.14, '#e8b45a', { y: h * 1.32 }, { seg: 12 }); for (const s of [-1, 1]) S.metal.tube([[s * r * 0.98, h * 0.78, -r * 0.3], [s * r * 1.3, h * 0.8, 0], [s * r * 0.98, h * 0.78, r * 0.3]], r * 0.07, r * 0.07, '#e8b45a', {}, { sides: 8 }); }); }
/** Stove top at night: cool moonlit room, everything near us lit by flame. */
export const soup: Theme = {
  sky: { top: '#1d2748', mid: '#24305a', low: '#2f3c6b', ground: '#1f2745' },
  sun: { dir: [-0.42, 0.82, 0.42], color: '#ffd2a0', power: 3.1 }, fill: { sky: '#6f8fe0', ground: '#ff7a2e', power: 1.25 }, rim: { dir: [0.55, 0.35, -0.75], color: '#7fa8ff', power: 2.0 },
  fog: { color: '#2b3560', near: 120, far: 520 }, env: 0.5, blur: 0.016, res: 512, exposure: 1.02,
  far(k) {
    farLights(k, { key: { dir: [0.8, 0.5, -0.3], color: '#86a8ff', power: 0.75, size: 420 }, ambient: ['#6a86e0', 1.25], points: [{ at: [-190, 70, -190], color: '#ffa04a', power: 620 }, { at: [200, 60, 170], color: '#ffa04a', power: 520 }, { at: [0, -40, 0], color: '#ff7a30', power: 120 }] }); shell(k, ROOM);
    windows(k, ROOM, { side: 'x', at: [-160, 0], w: 96, h: 160, y: -30 }); windows(k, ROOM, { side: '-z', at: [120], w: 96, h: 160, y: -30 }); windows(k, ROOM, { side: 'z', at: [-90], w: 96, h: 160, y: -30 }); dresser(k, -120, -135, -300, 0, '#46669a'); dresser(k, 130, -135, 300, Math.PI, '#46669a');
    k.far.glow.ball(15, '#fff8e0', { x: 322, y: 92, z: 20, sx: 0.05 }, { seg: 20 }); for (const [x, y, z, p] of [[-190, 84, -190, 7], [-95, 96, -220, 6], [200, 80, 170, 7], [120, 98, 230, 6], [-230, 84, 120, 6]] as const) pendant(k, x, y, z, '#d9793f', p, 190);
    panRail(k, -200, 130, -90, 0.9, 6); shelfJars(k, -318, 40, 60, Math.PI / 2, 9); shelfJars(k, -318, 84, 60, Math.PI / 2, 9); plant(k, 290, -50, 90, 2); plant(k, 60, -40, -300, 1.8, '#d0673f');
    for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.283; farGlow(k, 6, 6, ['#ffd58a', '#ffb45a', '#ffe9b8'][i % 3], 5, { x: Math.sin(a) * 250, y: 122 + 12 * Math.cos(a * 6), z: -Math.cos(a) * 250, ry: -a }); }
    k.far.in({ x: -300, y: -135, z: 200 }, () => { k.far.matte.box(60, 90, 90, '#6b4c40', {}, { r: 2 }); for (let i = 0; i < 3; i++) { k.far.gloss.cyl(5, 5, 24 + i * 8, '#fff1d0', { x: 10, y: 90, z: -24 + i * 24 }, { seg: 12 }); k.far.glow.ball(4, '#ffd890', { x: 10, y: 120 + i * 8, z: -24 + i * 24, sy: 1.8 }, { seg: 10 }); } });
  },
  near(k) {
    flames = []; const S = k.near;
    // enamel range top, brushed edge, tiled splashback far behind
    k.ground(300, 270, { y: G, z: 0 }, { rough: 0.3, env: 2, code: `float n=fbm(vWP.xz*.05),sp=vn(vWP.xz*7.); c=mix(vec3(.028,.036,.068),vec3(.055,.068,.12),n); c+=smoothstep(.93,.99,sp)*.12; float d=length(vWP.xz); vec3 warm=vec3(1.,.34,.06); float pulse=.92+.05*sin(uT*7.)+.04*sin(uT*11.3+1.); emi+=warm*pulse*(.62*pow(smoothstep(74.,14.,d),2.)+.05*smoothstep(130.,30.,d)); vec2 e=vec2(150.,135.)-abs(vWP.xz); float ed=min(e.x,e.y); c=mix(c,vec3(.55,.58,.66),smoothstep(6.,5.,ed)); rgh=.8+.8*sp;` });
    S.metal.box(306, 16, 6, '#8a90a6', { y: G - 16, z: 137 }, { r: 2 }); S.metal.box(306, 16, 6, '#8a90a6', { y: G - 16, z: -137 }, { r: 2 }); for (const s of [-1, 1]) S.metal.box(6, 16, 276, '#8a90a6', { y: G - 16, x: s * 152 }, { r: 2 });
    for (let i = 0; i < 6; i++) S.in({ x: -110 + i * 44, y: G - 9, z: 141 }, () => { S.metal.cyl(7, 6.4, 5, '#d9a35a', { rx: Math.PI / 2 }, { seg: 24 }); S.matte.box(1.4, 9, 1.2, '#2b2118', { y: -4, z: 5 }); });
    for (const [x, z, R] of [[-94, -72, 17], [94, -72, 17], [-94, 78, 15], [94, 78, 15], [0, -98, 13]]) burner(k, x, z, R); const put = (x: number, z: number, R: number, h: number) => k.shade(x, G, z, R, h, 0.55);
    pot(k, -94, -72, 24, 34, '#33628c', G + 6); pot(k, 94, 78, 22, 26, '#c2432e', G + 6); put(-94, -72, 24, 20); put(94, 78, 22, 16);
    S.in({ x: 94, y: G + 6, z: -72, ry: 0.5 }, () => { S.matte.lathe([[0, 0], [22, 0], [27, 8], [27.6, 8.4], [26, 8.4], [21, 1.6], [0, 1.4]], '#2b2f3f', {}, { seg: 40 }); S.matte.box(7, 3, 40, '#2b2f3f', { y: 5, z: 44 }, { r: 1.4 }); S.gloss.ball(16, '#fffaf0', { y: 2.2, sy: 0.12 }, { seg: 28 }); S.gloss.ball(6, '#ffb52e', { x: 2, y: 4, sy: 0.6 }, { seg: 18 }); }); put(94, -72, 26, 6);
    S.in({ x: -94, y: G + 6, z: 78 }, () => { const c = '#e08a3a'; S.metal.lathe([[0, 0], [16, 0], [18, 4], [17, 13], [12, 22], [6, 25], [0, 27]], c, {}, { seg: 40 }); S.matte.ball(2.4, '#2b2118', { y: 29 }, { seg: 10 }); S.metal.tube([[15, 9, 0], [23, 14, 0], [27, 23, 0]], 3.6, 2, c, {}, { sides: 12 }); S.matte.tube([[-11, 21, 0], [-10, 37, 0], [0, 41, 0], [10, 37, 0], [11, 21, 0]], 1.4, 1.4, '#2b2118', {}, { seg: 20 }); }); put(-94, 78, 18, 18);
    pot(k, 0, -98, 17, 15, '#6b8a4a', G + 6); put(0, -98, 17, 12);
    // spice jars, mug and hanging pans at the back of the range
    const sp: C[] = ['#e4572e', '#ffcf5a', '#8fbf6a', '#a3214f', '#d98a3a']; for (let i = 0; i < 11; i++) { const x = -70 + i * 14; if (Math.abs(x) < 24) continue; S.in({ x, y: G, z: -122 }, () => (i === 9 ? mug(S, 6, '#5a9aa6', '#fff1d0') : jar(S, 5, 14 + (i % 3) * 3, sp[i % 5], i % 2 ? '#8f5a34' : '#d8413a', '#fff1d0'))); }
    S.metal.cyl(0.9, 0.9, 270, '#e0a860', { x: 135, y: 48, z: -128, rz: Math.PI / 2 }, { seg: 8 }); for (let i = 0; i < 8; i++) S.in({ x: -112 + i * 32, y: 47.4, z: -128, rz: ((i * 5) % 3 - 1) * 0.04 }, () => pan(S, 8.5 + (i % 3), ['#e08a4a', '#d9793f', '#c8693a'][i % 3]));
    // flames: soft tongues, blue at the root
    const F = flames.length, list = flames.map(([x, z, R]) => `vec3(${x.toFixed(1)},${z.toFixed(1)},${R.toFixed(2)})`).join(','); k.sprites(F * 40, `vec3 f[${F}]=vec3[](${list}); int j=int(i)%${F}; float a=floor(i/${F}.)/20.*6.2832,o=step(20.,floor(i/${F}.)); float l=o>.5?.55:0.; vec3 c=f[j]; float fl=.8+.25*sin(uT*(9.+3.*s.x)+i); p=vec3(c.x+sin(a)*(c.z+l),${(G + 3).toFixed(1)}+o*1.5*fl,c.y+cos(a)*(c.z+l)); r=o>.5?1.5*fl:2.1; k=o>.5?vec4(1.,.55,.16,.55):vec4(.18,.42,1.,.75);`, { add: true, soft: 1.8 });
    k.sprites(F, `vec3 f[${F}]=vec3[](${list}); vec3 c=f[int(i)]; p=vec3(c.x,${(G + 3.4).toFixed(1)},c.y); r=c.z*1.7; k=vec4(.55,.5,.9,.3+.03*sin(uT*8.+i));`, { add: true, soft: 1.8 });
    // steam: over the back pots and curling up all round the action
    k.sprites(54, `float l=fract(uT*(.035+.03*s.y)+s.z),a=s.x*6.2832,R=mix(27.,46.,s.w); if(int(i)%3==0){ vec2 c=int(i)%2==0?vec2(-94.,-72.):vec2(94.,78.); p=vec3(c.x+(s.x-.5)*18.+sin(uT*.4+l*5.+i)*5.*l,24.+l*46.,c.y+(s.w-.5)*18.); r=7.+15.*l; } else { p=vec3(sin(a)*R+sin(uT*.35+l*4.+i)*5.*l,${(G + 4).toFixed(1)}+l*46.,cos(a)*R+cos(uT*.3+l*4.+i)*5.*l); r=5.+12.*l; } k=vec4(mix(vec3(1.,.72,.5),vec3(.72,.78,1.),smoothstep(0.,.7,l)),.15*smoothstep(0.,.18,l)*(1.-l));`, { soft: 1.35 });
    k.sprites(70, `float l=fract(uT*(.06+.05*s.y)+s.z),a=s.x*6.2832,R=mix(20.,60.,s.w); p=vec3(sin(a+l)*R,${(G + 2).toFixed(1)}+l*34.,cos(a+l)*R); r=.1+.12*s.y; k=vec4(1.,.5,.14,.9*(1.-l)*smoothstep(0.,.05,l));`, { add: true, soft: 1.6 });
  },
};
