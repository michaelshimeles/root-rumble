import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, FrontSide, Group,
  HemisphereLight, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, RingGeometry, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, Vector4,
  BackSide, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col, mat } from '../art/palette';
import { clamp, lerp, makeRng, smooth, type Rng } from '../core/rng';
import { lot, pack2, syncAt, unpack2, type Body, type Level } from '../kit';
import type { Collider } from '../physics/collider';
import { TUNE, type Character } from '../physics/character';
import type { LevelDef } from './types';

/** Inner radius, rim height, pot floor; soup kills this far under its surface; ladle neck length. */
const POT = 17, RIM = 5.2, BASE = -8.5, KILL = 0.3, ARM = 13.6;
const UP = new Vector3(0, 1, 0), AX = new Vector3(1, 0, 0);
const NRAFT = 13, NMARK = 6, NWAVE = 5;

// ------------------------------------------------------------------ geometry helpers (vertex-coloured, one draw call each)
type Paint = string | ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => string);
const cc = new Map<string, Color>();
const rgb = (c: string) => cc.get(c) ?? cc.set(c, new Color(col(c))).get(c)!;
function paint(g: BufferGeometry, c: Paint): BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k);
  const p = o.attributes.position, n = o.attributes.normal, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = rgb(typeof c === 'string' ? c : c(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)));
    a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b;
  }
  o.setAttribute('color', new BufferAttribute(a, 3)); return o;
}
const merge = (gs: BufferGeometry[]) => mergeGeometries(gs, false)!;
/** Flat slab from an outline, top face at y = 0. */
function slab(s: Shape, h: number, bevel: number, curve = 10) {
  const g = new ExtrudeGeometry(s, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: curve });
  return g.rotateX(-Math.PI / 2).translate(0, -h + bevel, 0);
}
function wavy(r: number, lobes: number, amp: number, n = 90) {
  const s = new Shape();
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, k = r * (1 + amp * Math.cos(a * lobes)); i ? s.lineTo(Math.cos(a) * k, Math.sin(a) * k) : s.moveTo(k, 0); }
  s.closePath(); return s;
}
const disc = (r: number, x: number, z: number, y: number, seg = 10) => new CircleGeometry(r, seg).rotateX(-Math.PI / 2).translate(x, y, z);

// ------------------------------------------------------------------ rafts
interface Kind { id: string; r: number; hx: number; hz: number; rc: number; h: number; free: number; life: number; tip: number; crumb: string; geo: (g: Rng) => BufferGeometry; solid: (b: Body) => Collider[] }
const hid = { hidden: true } as const;
const round = (r: number, h: number) => ({ r, hx: 0, hz: 0, rc: r, h, solid: (b: Body) => [b.cyl(r, h, { ...hid, y: -h / 2, tag: 'raft' }).collider!] });
function cracker(r: number, life: number, free: number): Kind {
  return { id: 'cracker', ...round(r, 0.6), free, life, tip: 1, crumb: '#b98546', geo: (g) => {
    const out = [paint(slab(wavy(r, Math.round(r * 7), 0.025, 126), 0.6, 0.1), (_x, y, _z, _a, ny) => (ny > 0.9 && y > -0.05 ? '#dfa253' : ny > 0.3 ? '#c98838' : '#a9682a'))];
    out.push(paint(new RingGeometry(r * 0.86, r * 0.9, 40).rotateX(-Math.PI / 2).translate(0, 0.012, 0), '#c07f35'));
    for (const [k, n] of [[0, 1], [0.34, 6], [0.68, 12]]) for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + k; out.push(paint(disc(0.13, Math.cos(a) * r * k, Math.sin(a) * r * k, 0.02, 8), '#7d4c20')); }
    for (let i = 0; i < r * 6; i++) { const a = g.range(0, 6.28), d = Math.sqrt(g()) * r * 0.85; out.push(paint(new BoxGeometry(0.13, 0.08, 0.13).rotateY(a * 3).translate(Math.cos(a) * d, 0.03, Math.sin(a) * d), '#fffaf0')); }
    return merge(out);
  } };
}
function carrot(r: number, life: number): Kind {
  return { id: 'carrot', ...round(r, 0.85), free: 0.36, life, tip: 1.35, crumb: '#e0641f', geo: () => {
    const out = [paint(slab(wavy(r, 7, 0.018, 70), 0.85, 0.09), (_x, y, _z, _a, ny) => (ny > 0.9 && y > -0.05 ? '#ff8a35' : ny > 0.3 ? '#f2701f' : '#d9591a'))];
    out.push(paint(slab(wavy(r * 0.42, 5, 0.14, 50), 0.1, 0.02).translate(0, 0.03, 0), '#ffb765'));
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; out.push(paint(new BoxGeometry(r * 0.32, 0.03, 0.05).translate(r * 0.7, 0.01, 0).rotateY(a), '#ffa956')); }
    return merge(out);
  } };
}
function bread(life: number): Kind {
  const s = new Shape(); s.moveTo(-2.1, -2.5); s.lineTo(2.1, -2.5); s.quadraticCurveTo(2.5, -2.5, 2.5, -2.05); s.lineTo(2.4, 0.7);
  s.bezierCurveTo(3.25, 0.95, 3.1, 2.6, 1.6, 2.55); s.quadraticCurveTo(0, 2.95, -1.6, 2.55); s.bezierCurveTo(-3.1, 2.6, -3.25, 0.95, -2.4, 0.7); s.lineTo(-2.5, -2.05); s.quadraticCurveTo(-2.5, -2.5, -2.1, -2.5);
  return { id: 'bread', r: 3.1, hx: 2.2, hz: 2.1, rc: 0.45, h: 0.8, free: 0.42, life, tip: 1, crumb: '#d8a764',
    solid: (b) => [b.box(4.8, 0.8, 3.4, { ...hid, y: -0.4, z: 0.8, tag: 'raft' }).collider!, b.box(5.6, 0.8, 1.9, { ...hid, y: -0.4, z: -1.65, tag: 'raft' }).collider!],
    geo: (g) => {
      const out = [paint(slab(s, 0.8, 0.12), (_x, _y, _z, _a, ny) => (ny > 0.3 ? '#a3591f' : '#824314')), paint(slab(s, 0.2, 0.02).scale(0.89, 1, 0.89).translate(0, 0.02, 0), '#f2bf72')];
      for (let i = 0; i < 34; i++) out.push(paint(disc(g.range(0.05, 0.16), g.range(-1.9, 1.9), g.range(-1.9, 1.9), 0.035, 7).scale(1, 1, g.range(0.6, 1)), g.chance(0.5) ? '#d59a4c' : '#e3ab5c'));
      return merge(out);
    } };
}
function cheese(life: number): Kind {
  return { id: 'cheese', r: 3.7, hx: 2.75, hz: 2.05, rc: 0.35, h: 1.1, free: 0.52, life, tip: 0.8, crumb: '#e0a020',
    solid: (b) => [b.box(6.2, 1.1, 4.8, { ...hid, y: -0.55, tag: 'raft' }).collider!],
    geo: (g) => {
      const s = new Shape(), a = 3.1, c = 2.4, q = 0.4; s.moveTo(-a + q, -c); s.lineTo(a - q, -c); s.quadraticCurveTo(a, -c, a, -c + q); s.lineTo(a, c - q); s.quadraticCurveTo(a, c, a - q, c); s.lineTo(-a + q, c); s.quadraticCurveTo(-a, c, -a, c - q); s.lineTo(-a, -c + q); s.quadraticCurveTo(-a, -c, -a + q, -c);
      const out = [paint(slab(s, 1.1, 0.1), (_x, _y, z, _a, ny, nz) => (z < -2.2 && (nz < -0.3 || ny > 0.3) ? '#d63a28' : ny > 0.9 ? '#ffbe2e' : ny > 0.3 ? '#ffd968' : '#f2ae2a'))];
      out.push(paint(new BoxGeometry(5.6, 0.04, 0.34).translate(0, 0, -2.2), '#e8432e'));
      const spots = [[-2, 1, 0.55], [0.4, 1.4, 0.38], [2.1, 0.7, 0.62], [-0.7, -0.2, 0.7], [1.3, -1, 0.42], [-2.3, -1.1, 0.4], [-1, 1.7, 0.24], [2.5, -1.2, 0.26]];
      for (const [x, z, r] of spots) { const k = g.range(0.9, 1.08); out.push(paint(disc(r * k, x, z, 0.012, 20), '#c98416'), paint(disc(r * k * 0.8, x + r * 0.1, z + r * 0.12, 0.024, 20), '#e59f22')); }
      for (const [x, y, r] of [[-1.6, -0.5, 0.26], [0.8, -0.6, 0.32], [2.2, -0.42, 0.2]]) out.push(paint(new CircleGeometry(r, 14).translate(x, y, 2.412), '#c98416'));
      return merge(out);
    } };
}
type RaftState = 'float' | 'mark' | 'fall' | 'held' | 'gone';
class Raft {
  st: RaftState = 'float'; t = 0; x = 0; z = 0; vx = 0; vz = 0; ux = 0; uz = 0; yaw = 0; spin = 0;
  y = 0; vy = 0; lx = 0; lz = 0; wx = 0; wz = 0; soak = 0; life = 1; n = 0; was = 0; mx = 0; mz = 0; ph = 0; warned = false; area: number;
  /** which drop this is, 0 = there from the start. Life and spin follow from it. */
  gen = 0;
  /** where it is drawn minus where it is: an online correction being worked off */
  ex = 0; ez = 0; jump = false;
  pos = new Vector3(); quat = new Quaternion(); wet = { value: 0 };
  constructor(public body: Body, public k: Kind, public cols: Collider[]) { this.area = k.hx ? 4 * (k.hx + k.rc) * (k.hz + k.rc) : Math.PI * k.r * k.r; }
  /** Distance from the centre to the edge, looking along world direction (dx,dz). */
  reach(dx: number, dz: number) {
    if (!this.k.hx) return this.k.r;
    const l = Math.hypot(dx, dz) || 1, c = Math.cos(this.yaw), s = Math.sin(this.yaw), ux = Math.abs(dx * c - dz * s) / l, uz = Math.abs(dx * s + dz * c) / l;
    return Math.min(this.k.r, (this.k.hx + this.k.rc) / (ux || 1e-6), (this.k.hz + this.k.rc) / (uz || 1e-6));
  }
  /** Clear water between a point and this raft's edge (negative = over the raft). */
  gapTo(x: number, z: number) { const dx = x - this.x, dz = z - this.z; return Math.hypot(dx, dz) - this.reach(dx, dz); }
}
const gap = (a: Raft, b: Raft) => { const dx = b.x - a.x, dz = b.z - a.z; return Math.hypot(dx, dz) - a.reach(dx, dz) - b.reach(-dx, -dz); };

// ------------------------------------------------------------------ shaders
const NOISE = /* glsl */ `
float sHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(sHash(i), sHash(i+vec2(1,0)), f.x), mix(sHash(i+vec2(0,1)), sHash(i+vec2(1,1)), f.x), f.y); }
float sFbm(vec2 p){ return sNoise(p)*.55 + sNoise(p*2.1+3.7)*.29 + sNoise(p*4.3+9.1)*.16; }
`;
/** Wet stain creeping in from the edge, then cracks. */
function raftMat(r: Raft, seed: number): Material {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), u = { uSoak: r.wet, uRad: { value: r.k.r }, uSeed: { value: seed } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRp = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRp; uniform float uSoak, uRad, uSeed; float rWet;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float n = sFbm(vRp.xz*1.1 + uSeed), e = clamp(length(vRp.xz)/uRad, 0., 1.);
        rWet = max(smoothstep(0., .16, uSoak*1.45 - (1.-e)*.72 - n*.5), smoothstep(-.12, -.4, vRp.y)*.6);
        float cr = 1. - smoothstep(.0, .035, abs(sNoise(vRp.xz*.8 + uSeed*3.) - .5)); cr = max(cr, 1. - smoothstep(.0, .03, abs(sNoise(vRp.zx*1.1 + uSeed*5.) - .47)));
        diffuseColor.rgb *= .93 + .14*sNoise(vRp.xz*2.3 + uSeed);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.40, .23, .15), rWet*.92);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10, .025, .01), cr*smoothstep(.52, .8, uSoak)*.85); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .28, rWet);');
  };
  m.customProgramCacheKey = () => 'soup-raft'; return m;
}
function soupMat(u: Record<string, { value: unknown }>): Material {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uT; uniform vec4 uWave[${NWAVE}];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += .05*sin(position.x*.6+uT*1.1) + .05*sin(position.z*.75-uT*.9) + .03*sin((position.x+position.z)*1.3+uT*1.7);
      for (int i=0;i<${NWAVE};i++){ float d = length(position.xz-uWave[i].xy) - uWave[i].z*7.; transformed.y += uWave[i].w*exp(-d*d*.7)*exp(-uWave[i].z*1.3); }
      vW = transformed;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform float uT, uSwirl, uHeat; uniform vec4 uWave[${NWAVE}], uRa[${NRAFT}], uRb[${NRAFT}], uMark[${NMARK}]; vec3 sGlow; float sH;${NOISE}
      vec2 sSpin(vec2 p){ float r = length(p), a = uSwirl*(1.35 - .75*r/17.) + r*.17, c = cos(a), s = sin(a); return mat2(c, s, -s, c)*p; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 p = vW.xz, q = sSpin(p); float rr = length(p);
        vec2 w = vec2(sFbm(q*.24 + uT*.05), sFbm(q*.24 + 9. - uT*.04));
        float n = sFbm(q*.33 + w*2.2 + vec2(0., uT*.05)); sH = n;
        vec3 c = mix(vec3(.30,.020,.003), vec3(.50,.068,.004), smoothstep(.22,.52,n)); c = mix(c, vec3(.62,.125,.006), smoothstep(.5,.80,n));
        // floating oil: round golden lenses with a bright rim
        vec2 g = q*.8 + w*.9, id = floor(g), f = fract(g); float oil = 0., rim = 0.;
        for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++){ vec2 o = vec2(x,y); float h = sHash(id+o); vec2 k = o + .5 + .36*vec2(sin(uT*.35+h*40.), cos(uT*.3+h*70.)) - f; float d = length(k) - .30*h*h*h - .02; oil = max(oil, smoothstep(.02,-.02,d)); rim = max(rim, smoothstep(.035,.0,abs(d))); }
        c = mix(c, vec3(.78,.23,.010), oil*.55); c += vec3(.34,.13,.015)*rim*.4;
        // herbs
        vec2 hq = q*1.7; vec2 hi = floor(hq); float hh = sHash(hi+17.); vec2 hd = fract(hq)-.5; float ha = hh*6.283; hd = mat2(cos(ha),sin(ha),-sin(ha),cos(ha))*hd; c = mix(c, vec3(.05,.17,.02), step(.80,hh)*smoothstep(.02,-.02,length(hd*vec2(1.,2.8))-.21));
        // froth against the copper and around every raft
        float fr = smoothstep(15.7,17.,rr + (sNoise(q*1.4+uT*.2)-.5)*1.6), sh = 1.;
        for (int i=0;i<${NRAFT};i++){ if (uRa[i].w < .01) continue; vec2 d = p-uRa[i].xy; float cs = cos(uRa[i].z), sn = sin(uRa[i].z); d = vec2(d.x*cs-d.y*sn, d.x*sn+d.y*cs); vec2 e = abs(d)-uRb[i].xy; float sd = length(max(e,0.))+min(max(e.x,e.y),0.)-uRb[i].z;
          float wob = (sNoise(p*2.2+uT*.7)-.5)*.35; fr = max(fr, smoothstep(.62,.12,sd+wob)*smoothstep(-.55,-.05,sd+wob)*uRa[i].w); sh = min(sh, mix(1., .55, smoothstep(.28,.0,sd)*uRa[i].w)); }
        float cells = smoothstep(.30,.62,sNoise(p*3.1+uT*.35)); c = mix(c, vec3(.80,.36,.10)*(.65+.35*cells), fr*.78); c *= sh;
        for (int i=0;i<${NWAVE};i++){ float d = length(p-uWave[i].xy)-uWave[i].z*7.; c += vec3(1.,.55,.2)*exp(-d*d*2.2)*uWave[i].w*1.3*exp(-uWave[i].z*1.5); }
        // landing shadow with a closing ring; w > 1 paints a hot (steam) mark instead
        for (int i=0;i<${NMARK};i++){ float k = uMark[i].w; if (k < .01) continue; float d = length(p-uMark[i].xy); if (k < 1.5) { c *= mix(1., .20, smoothstep(uMark[i].z*(.35+.65*k)+.35, uMark[i].z*(.35+.65*k)-.35, d)*min(1.,k*1.6)); c = mix(c, vec3(1.,.93,.7), smoothstep(.16,.05,abs(d-uMark[i].z*(1.9-.85*k)))*(.6+.4*sin(uT*14.))); } else { float h = smoothstep(uMark[i].z,0.,d)*(k-1.); c = mix(c, vec3(1.,.82,.5), h*(.55+.35*sNoise(p*4.+uT*5.))); } }
        diffuseColor.rgb = c; sGlow = c*(.55 + .25*smoothstep(.45,.75,n) + uHeat*.15); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 q = vW.xz; float e = .12, t = uT*.55; float a = sNoise(q*1.3+t)+.2*sNoise(q*2.9-t*1.3), bx = sNoise((q+vec2(e,0.))*1.3+t)+.2*sNoise((q+vec2(e,0.))*2.9-t*1.3), bz = sNoise((q+vec2(0.,e))*1.3+t)+.2*sNoise((q+vec2(0.,e))*2.9-t*1.3);
        normal = normalize((viewMatrix*vec4(normalize(vec3((a-bx)/e*.07, 1., (a-bz)/e*.07)), 0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= .22; reflectedLight.indirectSpecular *= .3;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sGlow;');
  };
  m.customProgramCacheKey = () => 'soup-surface'; return m;
}
/** Hammered copper. With `cut` it dissolves where it would stand between the follow camera and the soup. */
function copper(o: { cut?: boolean; inside?: boolean }, uS: { value: number }) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.72, side: o.inside ? BackSide : FrontSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uS = uS;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uS;${NOISE}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float th = atan(vW.x, vW.z); vec2 g = vec2(th*17.5, vW.y*1.05)*2., id = floor(g), f = fract(g), v = vec2(0.); float bd = 9.;
        for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++){ vec2 k = vec2(x,y), c = mod(id+k, 219.911); vec2 q = f - k - .5 - .36*(vec2(sHash(c+3.1), sHash(c+8.7))*2.-1.); float d = dot(q,q); if (d < bd) { bd = d; v = q; } }
        vec3 T = vec3(cos(th),0.,-sin(th)); float wall = smoothstep(.6,.2,abs(inverseTransformDirection(normal, viewMatrix).y));
        normal = normalize(normal + (viewMatrix*vec4(T*v.x + vec3(0.,v.y,0.),0.)).xyz*.85*exp(-bd*7.)*wall); }`)
      .replace('#include <clipping_planes_fragment>', !o.cut ? '#include <clipping_planes_fragment>' : `#include <clipping_planes_fragment>
      { float cr = length(cameraPosition.xz); if (cr > 15.5 && cr < 28. && cameraPosition.y < uS + 9.5 && vW.y > uS + .14) { float d = distance(cameraPosition, vW), h = fract(52.9829189*fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715)))); if (d < 11. + h*3.) discard; } }`);
  };
  m.customProgramCacheKey = () => 'soup-copper' + !!o.cut; return m;
}

/** Camera-facing soft puffs. */
const puffMat = () => new ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: /* glsl */ `varying vec2 vP; varying float vK; void main(){ vP = position.xy; vK = fract(instanceMatrix[3].x*.37 + instanceMatrix[3].z*.71); vec4 c = viewMatrix*modelMatrix*vec4(instanceMatrix[3].xyz,1.); c.xy += position.xy*length(instanceMatrix[0].xyz)*1.5; gl_Position = projectionMatrix*c; }`,
  fragmentShader: /* glsl */ `varying vec2 vP; varying float vK; ${NOISE} void main(){ float r = length(vP), n = sFbm(vP*1.7 + vK*20.); float a = smoothstep(1., .1, r + (n-.5)*.75)*.34; if (a < .005) discard; gl_FragColor = vec4(mix(vec3(1.,.80,.58), vec3(1.,.95,.88), n), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`,
});

// ------------------------------------------------------------------ the level
interface Wave { x: number; z: number; age: number; amp: number }
interface Pepper { body: Body; on: boolean; no: number; /** raft it will hit next, -1 = soup, -2 = not known yet */ land: number; t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; b: number; ax: Vector3; q: Quaternion; tx: number; tz: number }
interface Jet { st: 0 | 1 | 2; t: number; x: number; z: number; raft: Raft | null }
interface Look { p(): number; S(): number; swirl(): number; rafts: Raft[]; peppers: Pepper[]; jets: Jet[]; waves: Wave[]; crumbs: { x: number; z: number; r: number; c: string }[]; ladleDip(): number; bowl: Vector3; twist(): number }

const level: LevelDef = {
  id: 'soup', name: "Soup's On", tagline: 'Last veg floating wins.', hint: 'Stay out of the soup. Soggy rafts sink!',
  kind: 'survival', final: true, duration: 150, theme: 'soup',
  build(b) {
    const rng = b.rng, chars = () => b.world.characters;
    let p = 0, S = 0, T = 0;                // seconds of play, soup surface height, level time
    /** catching up with the server: only what lasts is stepped, nothing is heard, seen or felt */
    let quiet = false;
    const say: typeof b.world.emit = (...a) => { if (!quiet) b.world.emit(...a); };
    // separate random streams, indexed by event number, so nothing anybody does shifts them
    const enum Lot { Life = 1, Drop, Ladle, Jet, Pepper, Bounce }
    const soupAt = (s: number) => (s < 110 ? s * 0.028 : Math.min(4.7, 3.08 + (s - 110) * 0.06));

    // --- the pot: tall invisible sides so nobody leaves except downward. Not static, so the camera can look through.
    const pot = b.body(0, 0, 0);
    for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; pot.box(3.9, 44, 1, { ...hid, x: Math.sin(a) * (POT + 0.5), y: 12, z: Math.cos(a) * (POT + 0.5), ry: a, tag: 'pot' }); }

    // --- rafts
    const kinds: Kind[] = [cheese(90), cheese(96), bread(62), bread(68), bread(64), cracker(3.3, 55, 0.42), cracker(3.4, 60, 0.42), cracker(3.0, 53, 0.42), carrot(2.7, 82), carrot(2.5, 78), cracker(2.2, 44, 0.4), carrot(2.0, 70), bread(62)];
    const byCol = new Map<Collider, Raft>();
    const rafts = kinds.map((k, i) => {
      const body = b.body(0, 0, 0), cols = k.solid(body), r = new Raft(body, k, cols);
      const m = new Mesh(k.geo(rng), raftMat(r, i * 7.3 + 1)); m.castShadow = m.receiveShadow = true; m.userData.keep = true; body.node.add(m);
      for (const c of cols) byCol.set(c, r);
      r.ph = rng.range(0, 40); r.yaw = rng.range(0, 6.28); r.spin = rng.range(-0.05, 0.05); return r;
    });
    const born = (r: Raft, gen: number) => { const R = lot(b, Lot.Life, gen * 16 + rafts.indexOf(r)); r.gen = gen; r.life = r.k.life * R.range(0.85, 1.15); if (gen) r.spin = R.range(-0.08, 0.08); };
    const freshen = (r: Raft, gen: number) => { born(r, gen); r.soak = 0; r.warned = false; r.y = r.k.free; r.vy = r.vx = r.vz = r.lx = r.lz = r.wx = r.wz = 0; r.n = r.was = 0; };
    const afloat = () => rafts.filter((r) => r.st === 'float');

    // --- drifting: a few discs on a slow current. MST links keep every gap jumpable.
    let flow = 0, flowWant = 0, swirl = 0;
    const pushers: { x: number; z: number; r: number }[] = [];
    const swim: Raft[] = [], inTree: boolean[] = [], best: number[] = [], from: number[] = [];
    let widest = 0;
    function drift(dt: number, relax = false) {
      swim.length = 0; for (const r of rafts) if (r.st !== 'gone' && r.st !== 'held') swim.push(r);
      const n = swim.length; let cx = 0, cz = 0, A = 0;
      for (const r of swim) { r.ux = flow * r.z; r.uz = -flow * r.x; cx += r.x * r.area; cz += r.z * r.area; A += r.area; }
      if (A) { cx /= A; cz /= A; }
      const tug = (a: Raft, c: Raft, v: number) => { const dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1, w = c.area / (a.area + c.area); a.ux += (dx / l) * v * w * 2; a.uz += (dz / l) * v * w * 2; c.ux -= (dx / l) * v * (1 - w) * 2; c.uz -= (dz / l) * v * (1 - w) * 2; };
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const g = gap(swim[i], swim[j]); if (g < 1.9) tug(swim[i], swim[j], -Math.min(1.5, (1.9 - g) * 0.9)); }
      for (let i = 0; i < n; i++) { inTree[i] = false; best[i] = i ? 1e9 : 0; from[i] = -1; }
      widest = 0;
      for (let k = 0; k < n; k++) {
        let u = -1; for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
        inTree[u] = true;
        if (from[u] >= 0) { if (swim[u].st === 'float' && swim[from[u]].st === 'float') widest = Math.max(widest, best[u]); if (best[u] > 2.9) tug(swim[u], swim[from[u]], Math.min(2.4, (best[u] - 2.9) * 0.7)); }
        for (let i = 0; i < n; i++) if (!inTree[i]) { const g = gap(swim[u], swim[i]); if (g < best[i]) { best[i] = g; from[i] = u; } }
      }
      const cl = Math.hypot(cx, cz), ck = cl > 1.5 ? Math.min(0.35, (cl - 1.5) * 0.12) / cl : 0;
      for (const r of swim) {
        r.ux -= cx * ck; r.uz -= cz * ck;
        r.ux += Math.sin(p * 0.21 + r.ph) * 0.16; r.uz += Math.cos(p * 0.17 + r.ph * 1.7) * 0.16;
        for (const o of pushers) { const dx = r.x - o.x, dz = r.z - o.z, l = Math.hypot(dx, dz) || 1, g = l - r.reach(-dx, -dz) - o.r; if (g < 0.8) { const v = Math.min(2.2, (0.8 - g) * 1.6); r.ux += (dx / l) * v; r.uz += (dz / l) * v; } }
        const d = Math.hypot(r.x, r.z), room = POT - 0.55 - r.reach(r.x, r.z) - d; if (room < 1) { const v = Math.min(1.6, (1 - room) * 0.9) / (d || 1); r.ux -= r.x * v; r.uz -= r.z * v; }
        const sp = Math.hypot(r.ux, r.uz); if (sp > 2.9) { r.ux *= 2.9 / sp; r.uz *= 2.9 / sp; } // still comfortable to run against
        const k = 1 - Math.exp(-(relax ? 8 : 1.5) * dt); r.vx += (r.ux - r.vx) * k; r.vz += (r.uz - r.vz) * k;
        r.x += r.vx * dt; r.z += r.vz * dt; r.yaw += (flow + r.spin) * dt;
      }
      // hard limits, eased so nobody gets jerked
      const lim = relax ? 1 : 1.6 * dt;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = swim[i], c = swim[j], g = gap(a, c); if (g > 0.7) continue;
        const dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1, m = Math.min(lim, 0.7 - g), w = c.area / (a.area + c.area);
        a.x -= (dx / l) * m * w; a.z -= (dz / l) * m * w; c.x += (dx / l) * m * (1 - w); c.z += (dz / l) * m * (1 - w);
      }
      for (const r of swim) { const d = Math.hypot(r.x, r.z), over = d + r.reach(r.x, r.z) - (POT - 0.35); if (over > 0) { const m = Math.min(over, relax ? 1 : 2.5 * dt) / (d || 1); r.x -= r.x * m; r.z -= r.z * m; } }
    }
    // starting layout: rough rings, then let them settle
    const order = [0, 5, 8, 2, 10, 1, 6, 3, 9, 7, 4, 11], spin0 = rng.range(0, 6.28);
    order.forEach((ri, i) => { const r = rafts[ri], inner = i % 4 === 0, a = spin0 + (inner ? (i / 4) * 2.09 + 0.5 : ((i - Math.floor(i / 4) - 1) / 9) * 6.283), d = inner ? 4.6 : 12.2; r.x = Math.sin(a) * d; r.z = Math.cos(a) * d; });
    rafts[12].st = 'gone'; for (const r of rafts) freshen(r, 0);
    for (let i = 0; i < 500; i++) drift(1 / 30, true);
    // some start damp, so they do not all give out together
    rng.shuffle(rafts).forEach((r, i) => { r.vx = r.vz = 0; r.soak = (i / NRAFT) * 0.38; });
    rafts[12].body.enabled = false;

    // --- spawns: 24 places on the big ones, facing the middle
    const seats: [number, number][] = [[0, 4], [1, 4], [2, 3], [3, 3], [4, 3], [5, 3], [6, 2], [7, 2]];
    for (const [ri, n] of seats) { const r = rafts[ri]; for (let i = 0; i < n; i++) { const a = r.ph + (i / n) * 6.283, x = r.x + Math.sin(a) * 1.35, z = r.z + Math.cos(a) * 1.35; b.spawns.push({ x, y: r.k.free, z, yaw: Math.atan2(x, z) }); } }

    // --- cosmetics shared with onFrame
    const waves: Wave[] = [], crumbs: Look['crumbs'] = [];
    const wave = (x: number, z: number, amp: number) => { if (quiet) return; waves.push({ x, z, age: 0, amp }); if (waves.length > NWAVE) waves.shift(); };
    const rock = (x: number, z: number, amp: number, reach = 9) => { if (!quiet) for (const r of rafts) if (r.st === 'float') { const dx = r.x - x, dz = r.z - z, d = Math.hypot(dx, dz) || 1; if (d > reach) continue; const k = amp * (1 - d / reach); r.wx += (dx / d) * k; r.wz += (dz / d) * k; r.vy += k * 0.8; } };

    // --- the ladle. Local frame: bowl at the origin, neck along +z, handle rising from the elbow at z = ARM.
    const ladle = b.body(0, 12, 0), LK = { hidden: true, tag: 'ladle', knockUp: 5.5 } as const;
    const bowlC = ladle.cyl(2.15, 1, { ...LK, knock: 11 }).collider!;
    const neckC = ladle.capsule(0.25, ARM - 2, { ...LK, y: 0.1, z: (ARM + 2) / 2, rx: Math.PI / 2, knock: 11 }).collider!;
    ladle.capsule(0.42, 14, { ...LK, y: 8.6, z: ARM + 1.5, rx: Math.atan2(2.4, 14), knock: 7 });
    type Mode = 'rest' | 'sweep' | 'stir' | 'scoop';
    const L = { mode: 'rest' as Mode, t: 0, rest: 8, no: 0, yaw: rng.range(0, 6.28), om: 0, top: 0.5, dir: rng.chance(0.5) ? 1 : -1, turns: 1.2, turned: 0, x: 0, y: 12, z: 0, pitch: 0.3, fx: 0, fy: 12, fz: 0, fp: 0.3, fyaw: 0, tyaw: 0, end: 0, raft: null as Raft | null, ground: 0, done: false,
      /** the next move, made up LEAD seconds early so that every client hears the server's choice in time */ plan: null as { m: Mode; a: number; raft: Raft | null } | null };
    const LEAD = 0.75; let ladleJump = false;
    const lp = new Vector3(), lq = new Quaternion(), qa = new Quaternion(), va = new Vector3();
    const minGap = (x: number, z: number, skip: Raft | null = null) => { let g = POT - 0.5 - Math.hypot(x, z); for (const r of rafts) if (r !== skip && r.st !== 'gone' && r.st !== 'held') g = Math.min(g, r.gapTo(x, z)); return g; };
    const begin = (m: Mode) => { L.mode = m; L.t = 0; L.turned = 0; L.om = 0; L.done = false; L.fx = L.x; L.fy = L.y - S; L.fz = L.z; L.fp = L.pitch; L.fyaw = L.yaw; };
    const turnTo = (a: number) => { let d = (a - L.fyaw) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return L.fyaw + d; };
    const pickYaw = (o: number, score: (a: number) => number) => { let bs = -1e9, by = 0; for (let i = 0; i < 16; i++) { const a = o + (i / 16) * 6.283, s = score(a); if (s > bs) { bs = s; by = a; } } return by; };
    const PROGRAM: Mode[] = ['sweep', 'scoop', 'stir', 'sweep', 'scoop', 'scoop', 'sweep', 'stir', 'sweep', 'scoop'];
    /** Room between the neck's line at yaw a and the nearest rootling. */
    const lonely = (a: number) => { let g = 4; for (const c of chars()) if (c.active) { const s = -(c.pos.x * Math.sin(a) + c.pos.z * Math.cos(a)), off = Math.abs(c.pos.x * Math.cos(a) - c.pos.z * Math.sin(a)); if (s > -1) g = Math.min(g, off); } return g; };
    function planMove() {
      const m: Mode = p > 78 ? (L.no % 3 === 2 ? 'stir' : 'sweep') : PROGRAM[L.no % PROGRAM.length], R = lot(b, Lot.Ladle, L.no), o = R.range(0, 6.28);
      if (m === 'scoop') {
        const able = afloat().filter((r) => r.k.r <= 3.45 && r.soak < 0.7);
        if (afloat().length > 3 && able.length) {
          const busy = able.filter((r) => r.n > 0), r = busy.length && R.chance(0.75) ? R.pick(busy) : R.pick(able);
          // come in from the side with the most open soup, neck toward the middle when possible
          L.plan = { m, raft: r, a: pickYaw(o, (a) => { let g = 9; for (let s = r.k.r + 2.4; s < r.k.r + 7; s += 1.1) g = Math.min(g, minGap(r.x + Math.sin(a) * s, r.z + Math.cos(a) * s, r)); return g; }) }; return;
        }
      }
      L.plan = m === 'stir' ? { m, raft: null, a: pickYaw(o, (a) => minGap(-Math.sin(a) * 12, -Math.cos(a) * 12) + lonely(a) * 1.5) } : { m: 'sweep', raft: null, a: pickYaw(o, lonely) };
    }
    function nextMove() {
      if (!L.plan) planMove(); const P = L.plan!, m: Mode = P.m === 'scoop' && P.raft!.st !== 'float' ? 'sweep' : P.m; L.no++; L.plan = null; L.raft = m === 'scoop' ? P.raft : null;
      begin(m); L.tyaw = turnTo(P.a);
      if (m === 'sweep') { L.dir = -L.dir; L.top = Math.min(1.5, 0.55 + p * 0.011); L.turns = p < 20 ? 1.1 : p < 70 ? 1.5 : 2.2; }
      else if (m === 'stir') { L.dir = -L.dir; L.top = 0.22 + Math.min(0.08, p * 0.001); L.end = 9.5; }
    }
    /** Lerp from where the move began. e = eased 0..1 */
    const blend = (e: number, x: number, y: number, z: number, pitch: number, yaw: number) => { L.x = lerp(L.fx, x, e); L.y = S + lerp(L.fy, y, e); L.z = lerp(L.fz, z, e); L.pitch = lerp(L.fp, pitch, e); L.yaw = lerp(L.fyaw, yaw, e); };
    function moveLadle(dt: number) {
      L.t += dt; pushers.length = 0; flowWant = 0; const t = L.t;
      if (L.mode === 'rest') {
        if (t < 1.6) { const e = smooth(t / 1.6); L.y = S + lerp(L.fy, 10.5, e); L.pitch = lerp(L.fp, 0.3, e); L.yaw += L.om * dt; L.om *= Math.exp(-2 * dt); }
        else { L.y = S + 10.5 + Math.sin(T * 0.9) * 0.3; L.pitch = 0.3 + Math.sin(T * 0.7) * 0.03; }
        const e = 1 - Math.exp(-1.2 * dt); L.x += (-Math.sin(L.yaw) * 7 - L.x) * e; L.z += (-Math.cos(L.yaw) * 7 - L.z) * e;
        if (b.phase === 'play') { if (t > L.rest - LEAD && !L.plan) planMove(); if (t > L.rest) nextMove(); }
      } else if (L.mode === 'sweep') {
        const low = 1.12;
        if (t < 1.5) { const e = smooth(t / 1.5); blend(e, -Math.sin(L.tyaw) * ARM, 5, -Math.cos(L.tyaw) * ARM, 0, L.tyaw); }
        else {
          const h = t < 2.3 ? 5 + Math.sin((t - 1.5) * 22) * 0.06 : lerp(5, low, smooth((t - 2.3) / 0.55)), left = L.turns * 6.283 - L.turned;
          const want = t < 2.3 ? -0.12 : t < 2.7 ? 0 : L.top * smooth((t - 2.7) / 1.4) * clamp(left / 0.7, 0.25, 1); L.om = want * L.dir; L.yaw += L.om * dt; if (t > 2.7) L.turned += Math.abs(L.om) * dt;
          L.pitch = 0; L.x = -Math.sin(L.yaw) * ARM; L.z = -Math.cos(L.yaw) * ARM; L.y = S + h;
          if (t > 2.3 && !L.done) { L.done = true; say('fire', null, 1, va.set(L.x, L.y, L.z)); }
          if (left <= 0 || p > 140) { begin('rest'); L.om = L.dir * L.top * 0.25; L.rest = lerp(3.2, 1.2, clamp(p / 80, 0, 1)); }
        }
      } else if (L.mode === 'stir') {
        const ph = 0.6;
        if (t < 1.8) { blend(smooth(t / 1.8), -Math.sin(L.tyaw) * 12, t < 1.2 ? 4 : lerp(4, 0.05, smooth((t - 1.2) / 0.6)), -Math.cos(L.tyaw) * 12, ph, L.tyaw); }
        else {
          if (!L.done) { L.done = true; wave(L.x, L.z, 0.35); say('splash', null, 1.5, va.set(L.x, S, L.z)); }
          const k = smooth((t - 1.8) / 1.5) * (1 - smooth((t - L.end) / 1)); L.om = L.top * L.dir * k; L.yaw += L.om * dt; flowWant = L.dir * L.top * 0.8 * smooth((t - 1.6) / 1);
          L.x = -Math.sin(L.yaw) * 12; L.z = -Math.cos(L.yaw) * 12; L.y = S + 0.05 + Math.sin(t * 3) * 0.08; L.pitch = ph;
          if (t > L.end + 0.6) { begin('rest'); L.rest = 2; }
        }
        if (t > 0.7) pushers.push({ x: L.x, z: L.z, r: 2.1 });
      } else if (L.mode === 'scoop') {
        const r = L.raft!, dx = Math.sin(L.tyaw), dz = Math.cos(L.tyaw), far = r.k.r + 2.5, ph = 0.36, deep = -0.55 - r.k.h - 0.45;
        if (t < 3.6 && r.st !== 'float') { begin('rest'); L.rest = 1; L.raft = null; return; }
        if (t < 1.7) blend(smooth(t / 1.7), r.x + dx * far, 4.5, r.z + dz * far, ph, L.tyaw);
        else if (t < 3.6) {
          const s = lerp(far, 0, smooth((t - 2.3) / 1.2)); L.x = r.x + dx * s; L.z = r.z + dz * s; L.y = S + lerp(4.5, deep, smooth((t - 1.7) / 0.6) ** 1.5); L.pitch = ph; L.yaw = L.tyaw;
          if (t > 2.15 && !L.done) { L.done = true; wave(L.x, L.z, 0.4); rock(L.x, L.z, 0.5); say('splash', null, 2, va.set(L.x, S, L.z)); }
        } else {
          if (r.st === 'float') { r.st = 'held'; r.t = 0; L.fx = r.x; L.fz = r.z; wave(r.x, r.z, 0.5); say('slam', null, 0.8, va.set(r.x, S, r.z)); }
          const u = t - 3.6; L.x = L.fx; L.z = L.fz;
          L.y = S + lerp(deep, 6.2, smooth(u / 2.1)) + (u > 2.6 ? (u - 2.6) ** 2 * 5 : 0); L.pitch = ph + smooth((u - 1.7) / 1) * 0.85;
          if (u > 4.6) { if (r.st === 'held') r.st = 'gone'; L.raft = null; begin('rest'); L.rest = lerp(2.4, 1.4, clamp(p / 80, 0, 1)); }
        }
        if (t < 3.6) for (let s = 1.2; s < 5; s += 1.2) pushers.push({ x: r.x + dx * (far + s - 1.2), z: r.z + dz * (far + s - 1.2), r: s < 2 ? 2 : 0.7 });
      }
      // the first sweep is a shove you can survive on a big raft, the last one clears the deck
      const might = clamp((p - 8) / 65, 0, 1); bowlC.knock = neckC.knock = L.mode === 'sweep' ? lerp(4, 10.5, might) : 4.5; bowlC.knockUp = neckC.knockUp = lerp(3.6, 5.5, might);
      // harmless on its way up; under the soup it must not trip anyone; hoisting a raft, it must not swat the riders
      bowlC.enabled = L.mode !== 'rest' && !(L.mode === 'scoop' && L.t > 2.2);
      neckC.enabled = L.mode !== 'rest' && !(L.mode === 'scoop' && L.t > 3.4 && L.t < 5.8);
      lq.setFromAxisAngle(UP, L.yaw).multiply(qa.setFromAxisAngle(AX, -L.pitch)); if (quiet) return;
      if (ladleJump) { ladleJump = false; ladle.teleport(lp.set(L.x, L.y, L.z), lq); } else ladle.move(lp.set(L.x, L.y, L.z), lq, dt);
    }

    // --- new rafts drop in, less and less often
    const wanted = (s: number) => (s < 15 ? 11 : s < 50 ? lerp(11, 6, (s - 15) / 35) : s < 74 ? lerp(6, 3, (s - 50) / 24) : s < 102 ? 2.4 : 0);
    let dropAt = 10, dropNo = 1;
    function supply() {
      let have = 0, good = 0; for (const r of rafts) { if (r.st === 'mark' || r.st === 'fall') { have++; good++; } else if (r.st === 'float' && r.soak < 0.86) { have++; if (r.soak < 0.6 && r !== L.raft) good++; } }
      if (p > 102 || !((p > dropAt && have < Math.floor(wanted(p))) || (good < 2 && p < 96))) return;
      const pool = rafts.filter((r) => r.st === 'gone' && (p < 50 || r.k.r > 2.3)); if (!pool.length) return;
      const R = lot(b, Lot.Drop, dropNo), r = R.pick(pool); let bs = -1e9;
      for (let i = 0; i < 40; i++) { const a = R.range(0, 6.283), d = Math.sqrt(R()) * (POT - 0.9 - r.k.r), x = Math.sin(a) * d, z = Math.cos(a) * d, g = minGap(x, z) - r.k.r, s = -Math.abs(g - 2.2) - (g < 0.6 ? 6 : 0) - d * 0.05; if (s > bs) { bs = s; r.x = x; r.z = z; } }
      r.yaw = R.range(0, 6.28); freshen(r, dropNo++); r.st = 'mark'; r.t = 0; r.ex = r.ez = 0; dropAt = p + lerp(2, 6, clamp(p / 80, 0, 1));
    }

    // --- floating, tipping, soaking, breaking
    const n3 = new Vector3(), FALL = 24, FALLT = Math.sqrt((2 * FALL) / 30);
    /** what lasts: which state it is in and how soggy */
    function age(r: Raft, dt: number) {
      const k = r.k; if (r.st === 'gone') return; r.t += dt;
      if (r.st === 'mark') { if (r.t > 1.3) { r.st = 'fall'; r.t = 0; } }
      else if (r.st === 'fall') { if (r.t >= FALLT) { r.st = 'float'; r.t = 0; if (!quiet) splashDown(r); } }
      else if (r.st === 'float' && b.phase === 'play') {
        r.soak += (dt / r.life) * (1 + 0.15 * r.n) * (1 + p / 80) * (p > 100 ? 1.7 : 1);
        if (r.soak > 0.74 && !r.warned) { r.warned = true; say('crumble', null, 0.4, r.pos); }
        if (r.soak >= 1) { r.st = 'gone'; if (quiet) return; crumbs.push({ x: r.x, z: r.z, r: k.r, c: k.crumb }); if (crumbs.length > 6) crumbs.shift(); wave(r.x, r.z, 0.3); say('crumble', null, 1, r.pos); }
      }
    }
    function splashDown(r: Raft) { r.y = r.k.free * 0.6; r.vy = -2.6; wave(r.x, r.z, 0.55); rock(r.x, r.z, 0.9); say('slam', null, 0.8, va.set(r.x, S, r.z)); say('splash', null, 2, va); }
    /** bob, tip and place the body: springs that follow the load, so they never need a word from the server */
    function float(r: Raft, t: number, dt: number) {
      const k = r.k, solid = r.st !== 'gone' && r.st !== 'mark'; if (!solid) { if (r.body.enabled) r.body.enabled = false; return; }
      const fresh = !r.body.enabled || r.jump; if (fresh) { r.body.enabled = true; r.jump = false; r.ex = r.ez = 0; } else { const e = Math.exp(-6 * dt); r.ex *= e; r.ez *= e; }
      const put = () => { if (fresh) r.body.teleport(r.pos, r.quat); else r.body.move(r.pos, r.quat, dt); };
      const kn = r.st === 'fall' ? 8 : 0; if (r.cols[0].knock !== kn) for (const c of r.cols) { c.knock = kn; c.knockUp = kn ? 3 : 5; }
      if (r.st === 'fall') { r.pos.set(r.x + r.ex, S + Math.max(FALL - 15 * r.t * r.t, k.free * 0.6), r.z + r.ez); r.quat.setFromAxisAngle(UP, r.yaw); return put(); }
      if (r.st === 'held') { // riding on the ladle's bowl, tipping with it
        const e = smooth(r.t / 0.5); n3.set(0, 0.52 + k.h, 0).applyQuaternion(lq); r.pos.set(L.x + n3.x * e + r.ex, Math.max(L.y + n3.y, S + r.y * (1 - e)), L.z + n3.z * e + r.ez);
        r.quat.copy(lq).multiply(qa.setFromAxisAngle(UP, r.yaw - L.yaw)); if (!fresh) r.quat.copy(qa.copy(r.body.quat).slerp(r.quat, 1 - Math.exp(-7 * dt))); return put();
      }
      (r.body as Body & { touched?: number }).touched = r.soak > 0.77 || (L.mode === 'scoop' && r === L.raft && L.t > 0.7) ? 1 : 0; // bots read this as shaky ground
      const sink = smooth((r.soak - 0.8) / 0.2), dip = Math.min(0.2, (r.n * 0.8) / r.area), want = k.free - r.soak * 0.1 - dip - sink * 0.42 + Math.sin(t * 1.3 + r.ph) * 0.05 + Math.sin(t * 2.3 + r.ph * 2) * 0.03;
      if (r.n > r.was) r.vy -= Math.min(0.5, ((r.n - r.was) * 8) / r.area); r.was = r.n;
      r.vy += ((want - r.y) * 26 - r.vy * 5) * dt; r.y += r.vy * dt;
      const max = (k.free + 0.16 + sink * 0.5) / k.r, g = (0.42 * k.tip * (1 + r.soak * 0.8)) / (k.r * k.r), shake = r.soak > 0.74 ? 0.02 + 0.03 * (r.soak - 0.74) / 0.26 : 0;
      const tx = clamp(r.mx * g, -max, max) + Math.sin(t * 0.9 + r.ph) * 0.02 + Math.sin(t * 41) * shake, tz = clamp(r.mz * g, -max, max) + Math.cos(t * 0.8 + r.ph * 1.3) * 0.02 + Math.cos(t * 37) * shake;
      r.wx += ((tx - r.lx) * 24 - r.wx * 4.5) * dt; r.wz += ((tz - r.lz) * 24 - r.wz * 4.5) * dt; r.lx += r.wx * dt; r.lz += r.wz * dt;
      let l = Math.hypot(r.lx, r.lz); if (l > max) { r.lx *= max / l; r.lz *= max / l; r.wx *= 0.5; r.wz *= 0.5; l = max; }
      if (l > 1e-5) r.quat.setFromAxisAngle(n3.set(r.lz / l, 0, -r.lx / l), l).multiply(qa.setFromAxisAngle(UP, r.yaw)); else r.quat.setFromAxisAngle(UP, r.yaw);
      r.pos.set(r.x + r.ex, S + r.y, r.z + r.ez); put();
    }

    // --- steam jets: between rafts they carry you, under a raft they toss it
    const jets: Jet[] = [0, 1].map(() => ({ st: 0, t: 0, x: 0, z: 0, raft: null })); let jetAt = 9, jetNo = 0;
    function steam(dt: number) {
      if (b.phase === 'play' && p > jetAt && p < 110) {
        const j = jets.find((q) => q.st === 0);
        if (j) {
          jetAt = p + lerp(5.5, 3.6, clamp(p / 80, 0, 1)); j.st = 1; j.t = 0; j.raft = null; const R = lot(b, Lot.Jet, jetNo++), f = afloat().filter((r) => r.soak < 0.75 && r !== L.raft);
          if (f.length && p > 18 && R.chance(0.4)) { j.raft = R.pick(f); j.x = j.raft.x; j.z = j.raft.z; }
          else { let bs = -1e9; for (let i = 0; i < 24; i++) { const a = R.range(0, 6.283), d = Math.sqrt(R()) * 13.5, x = Math.sin(a) * d, z = Math.cos(a) * d, s = -Math.abs(minGap(x, z) - 1.7); if (s > bs) { bs = s; j.x = x; j.z = z; } } }
        }
      }
      for (const j of jets) {
        if (!j.st) continue; j.t += dt;
        if (j.raft) { if (j.raft.st !== 'float') { j.st = 0; continue; } j.x = j.raft.x; j.z = j.raft.z; } else { const c = Math.cos(flow * dt), s = Math.sin(flow * dt), x = j.x * c + j.z * s; j.z = j.z * c - j.x * s; j.x = x; }
        if (j.st === 1) {
          if (j.raft && !quiet) { j.raft.vy += Math.sin(T * 33) * 5 * dt; }
          if (j.t > 1.6) {
            j.st = 2; j.t = 0; say('pop', null, 1.4, va.set(j.x, S, j.z)); wave(j.x, j.z, 0.35);
            if (j.raft && !quiet) { j.raft.vy = 3; for (const c of chars()) if (c.active && !c.remote && c.ground && byCol.get(c.ground) === j.raft && c.mode !== 'plant') { const dx = c.pos.x - j.x, dz = c.pos.z - j.z, l = Math.hypot(dx, dz) || 1; c.launch(b.world, 11, c.vel.x + (dx / l) * 1.5, c.vel.z + (dz / l) * 1.5, 'launch'); } }
          }
        } else if (j.t > (j.raft ? 0.6 : 2.3)) j.st = 0;
        else if (!j.raft && !quiet) for (const c of chars()) {
          if (!c.active || c.remote || c.grounded || c.pos.y > S + 6.5 || Math.hypot(c.pos.x - j.x, c.pos.z - j.z) > 1.8) continue;
          if (c.vel.y < 2) c.launch(b.world, 8, undefined, undefined, 'launch'); else c.vel.y = Math.min(9, c.vel.y + 55 * dt); c.flutterLeft = TUNE.flutterTime;
        }
      }
    }

    // --- peppercorn showers
    const peppers: Pepper[] = Array.from({ length: 12 }, () => { const body = b.body(0, -20, 0); body.sphere(0.55, { hidden: true, knock: 4.5, knockUp: 3.6, tag: 'pepper' }); body.enabled = false; return { body, on: false, no: 0, land: -2, t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, b: 0, ax: new Vector3(1, 0, 0), q: new Quaternion(), tx: 0, tz: 0 }; });
    let rainAt = 15, rainLeft = 0, grain = 0, pepNo = 0, aimed = 0; const pv = new Vector3(), aims = [0, 0, 0, 0];
    /** Three corns ahead, about a second, so the server's choice is known everywhere before one falls. */
    function takeAim(no: number) {
      const R = lot(b, Lot.Pepper, no), live = chars().filter((c) => c.active), f = afloat(); let x: number, z: number;
      if (live.length && R.chance(0.3)) { const c = R.pick(live); x = c.pos.x + R.range(-2.8, 2.8); z = c.pos.z + R.range(-2.8, 2.8); }
      else { const r = f.length ? R.pick(f) : null, a = R.range(0, 6.283), d = r ? R.range(0, r.k.r) : R.range(0, 14); x = (r?.x ?? 0) + Math.sin(a) * d; z = (r?.z ?? 0) + Math.cos(a) * d; }
      const l = Math.hypot(x, z), k = l > POT - 1.2 ? (POT - 1.2) / l : 1; aims[no & 3] = pack2(x * k, z * k, POT);
    }
    /** Settle early which raft it lands on: at an edge, a hair's breadth would send it elsewhere on every machine. */
    function foresee(q: Pepper) {
      const u = (q.vy + Math.sqrt(Math.max(0, q.vy * q.vy + 44 * (q.y - S - 0.9)))) / 22; q.land = -1;
      for (const r of rafts) if (r.st === 'float' && r.gapTo(q.x + (q.vx - r.vx) * u, q.z + (q.vz - r.vz) * u) < 0.1) { q.land = rafts.indexOf(r); break; }
    }
    function pepper(dt: number) {
      if (b.phase === 'play' && p > rainAt && p < 125) { rainLeft = Math.round(3 + p / 14); rainAt = p + lerp(15, 11, clamp(p / 80, 0, 1)); grain = 0.8; }
      while (aimed < pepNo + Math.min(3, rainLeft)) takeAim(aimed++);
      if (rainLeft > 0 && (grain -= dt) <= 0) {
        const q = peppers.find((k) => !k.on); grain = 0.32;
        if (q) {
          const R = lot(b, Lot.Pepper, pepNo + 5000); [q.x, q.z] = unpack2(aims[pepNo & 3], POT); rainLeft--; q.no = pepNo++;
          q.on = true; q.t = 0; q.b = 0; q.land = -2; q.y = S + 32; q.vx = q.vz = 0; q.vy = -10; q.ax.set(R.range(-1, 1), 0, R.range(-1, 1)).normalize();
        }
      }
      for (const q of peppers) {
        if (!q.on) continue; q.t += dt; q.vy -= 22 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        if (q.land === -2 && (q.b || q.y < S + 14)) foresee(q);
        if (q.vy < 0 && q.land >= 0) {
          const r = rafts[q.land], top = S + r.k.free - r.soak * 0.1 + 0.45; // the raft at rest: its bobbing differs a little on every machine
          if (r.st === 'float' && q.y <= top && q.y > top - 1.2 && r.gapTo(q.x, q.z) < 0.6) {
            q.y = top; q.b++; q.land = q.b < 3 ? -2 : -1; q.vy = q.b === 1 ? 7.5 : 5; const a = lot(b, Lot.Bounce, q.no * 4 + q.b).range(0, 6.283); q.vx = Math.sin(a) * 3.2 + r.vx; q.vz = Math.cos(a) * 3.2 + r.vz; q.ax.set(q.vz, 0, -q.vx).normalize();
            if (!quiet) r.vy -= 6 / r.area; say('land', null, 5, pv.set(q.x, top, q.z));
          }
        }
        const l = Math.hypot(q.x, q.z); if (l > POT - 0.6) { q.vx = -q.x / l * 2; q.vz = -q.z / l * 2; }
        if (q.y < S - 1.2) { q.on = false; say('splash', null, 0.5, pv.set(q.x, S, q.z)); wave(q.x, q.z, 0.12); }
      }
    }
    function showPeppers(dt: number) {
      for (const q of peppers) {
        if (!q.on) { if (q.body.enabled) q.body.enabled = false; continue; }
        q.q.premultiply(qa.setFromAxisAngle(q.ax, (q.b ? 6 : 2.5) * dt)); pv.set(q.x, q.y, q.z); if (q.body.enabled && q.body.pos.distanceToSquared(pv) < 4) q.body.move(pv, q.q, dt); else { q.body.enabled = true; q.body.teleport(pv, q.q); }
      }
    }

    // --- one step
    const wet = new Set<number>();
    /** Everything that lasts, one tick. A client runs the last few again whenever the server's state comes in. */
    function advance(dt: number) {
      S = soupAt(p); moveLadle(dt);
      flow += (flowWant - flow) * (1 - Math.exp(-(flowWant ? 0.7 : 0.3) * dt)); swirl += (flow + 0.012) * dt;
      if (b.phase === 'play') { supply(); drift(dt); }
      for (const r of rafts) age(r, dt);
      if (!quiet) for (const r of rafts) float(r, T, dt);
      steam(dt); pepper(dt);
    }
    b.onStep((t, dt) => {
      if (b.phase === 'play') p += dt; T = t;
      for (const r of rafts) { r.n = 0; r.mx = r.mz = 0; }
      for (const c of chars()) if (c.active && c.ground) { const r = byCol.get(c.ground); if (r) { r.n++; r.mx += c.pos.x - r.x; r.mz += c.pos.z - r.z; } }
      advance(dt); showPeppers(dt); b.killY = S - KILL;
      if (net.client) { crowds.copyWithin(NRAFT, 0); rafts.forEach((r, i) => (crowds[i] = r.n)); known++; }
      for (const w of waves) w.age += dt;
      for (const c of chars()) {
        const under = c.pos.y < S - 0.05 && !c.grounded;
        if ((under || c.eliminated) && !wet.has(c.id)) { wet.add(c.id); if (Math.hypot(c.pos.x, c.pos.z) < POT + 1) { b.world.emit('splash', c, 2, pv.set(c.pos.x, S, c.pos.z)); wave(c.pos.x, c.pos.z, 0.22); } }
        else if (c.active && c.pos.y > S + 0.4) wet.delete(c.id);
      }
    });

    // --- online: the whole state in short, then the ticks since are played again with the crowds we saw
    const DT = 1 / 60, BACK = 90, crowds = new Uint8Array(NRAFT * BACK); let known = 0; // crowds: newest tick first
    const MODES: Mode[] = ['rest', 'sweep', 'stir', 'scoop'], STATES: RaftState[] = ['float', 'mark', 'fall', 'held', 'gone'], NUMS = ['t', 'rest', 'no', 'yaw', 'om', 'top', 'turns', 'turned', 'x', 'y', 'z', 'pitch', 'fx', 'fy', 'fz', 'fp', 'fyaw', 'tyaw', 'end'] as const;
    const turn = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; }, at = (r: Raft | null | undefined) => (r ? rafts.indexOf(r) + 1 : 0);
    const save = (): number[] => {
      const P = L.plan, o: number[] = NUMS.map((k) => L[k]);
      o.push((((MODES.indexOf(L.mode) * 2 + (L.done ? 1 : 0)) * 2 + (L.dir > 0 ? 1 : 0)) * 14 + at(L.raft)) * 14 + at(P?.raft), P ? MODES.indexOf(P.m) : 0, P?.a ?? 0);
      o.push(flow, swirl, dropAt, dropNo, jetAt, jetNo, rainAt, rainLeft, grain, pepNo, aimed, ...aims);
      for (const j of jets) o.push(j.st * 16 + at(j.raft), j.t, pack2(j.x, j.z, POT));
      for (const r of rafts) o.push(STATES.indexOf(r.st) + r.gen * 8, r.st === 'float' ? r.soak : r.t, pack2(r.x, r.z, POT), pack2(r.vx, r.vz, 6), turn(r.yaw));
      for (const q of peppers) o.push(q.on ? 1 + q.b * 2 + (q.land + 2) * 16 + q.no * 256 : 0, pack2(q.x, q.z, POT + 2), pack2(q.y - S, q.vy, 40), pack2(q.vx, q.vz, 8)); return o;
    };
    const load = (a: number[]) => {
      let i = 0; const n = () => a[i++], raft = (k: number) => (k ? rafts[k - 1] : null); for (const k of NUMS) L[k] = n();
      let c = n(); const pr = c % 14; c = Math.floor(c / 14); L.raft = raft(c % 14); c = Math.floor(c / 14); L.dir = c & 1 ? 1 : -1; L.done = !!(c & 2); L.mode = MODES[c >> 2];
      const pm = n(), pa = n(); L.plan = pm ? { m: MODES[pm], a: pa, raft: raft(pr) } : null;
      flow = n(); swirl = n(); dropAt = n(); dropNo = n(); jetAt = n(); jetNo = n(); rainAt = n(); rainLeft = n(); grain = n(); pepNo = n(); aimed = n(); for (let k = 0; k < 4; k++) aims[k] = n();
      for (const j of jets) { c = n(); j.st = (c >> 4) as Jet['st']; j.raft = raft(c & 15); j.t = n(); [j.x, j.z] = unpack2(n(), POT); }
      for (const r of rafts) {
        c = n(); const g = c >> 3, v = n(); if (g !== r.gen) freshen(r, g); r.st = STATES[c & 7]; if (r.st === 'float') { r.soak = v; if (v < 0.7) r.warned = false; } else r.t = v;
        [r.x, r.z] = unpack2(n(), POT); [r.vx, r.vz] = unpack2(n(), 6); r.yaw += turn(n() - r.yaw);
      }
      for (const q of peppers) { c = n(); q.on = !!c; q.b = (c >> 1) & 7; q.land = ((c >> 4) & 15) - 2; q.no = c >> 8; [q.x, q.z] = unpack2(n(), POT + 2); [q.y, q.vy] = unpack2(n(), 40); q.y += S; [q.vx, q.vz] = unpack2(n(), 8); }
    };
    const net = syncAt(b, save, (a, ago) => {
      if (b.phase !== 'play' || p - ago * DT <= DT / 2 || ago >= BACK) return;
      const was = rafts.map((r) => ({ x: r.x, z: r.z, st: r.st, gen: r.gen, n: r.n })), p1 = p, T1 = T, yaw = L.yaw; quiet = true;
      p -= ago * DT; T -= ago * DT; S = soupAt(p); load(a);
      for (let k = ago - 1; k >= 0; k--) { p += DT; T += DT; rafts.forEach((r, i) => (r.n = k < known ? crowds[k * NRAFT + i] : 0)); advance(DT); }
      quiet = false; p = p1; T = T1; S = soupAt(p); if (Math.hypot(L.x - ladle.pos.x, L.y - ladle.pos.y, L.z - ladle.pos.z) > 0.6 || Math.abs(turn(L.yaw - yaw)) > 0.08) ladleJump = true;
      rafts.forEach((r, i) => {
        const w = was[i]; r.n = w.n; if (r.gen !== w.gen || (w.st === 'gone' || w.st === 'mark') !== (r.st === 'gone' || r.st === 'mark')) { r.ex = r.ez = 0; r.jump = true; if (r.st === 'float') r.y = r.k.free * 0.8; return; }
        r.ex += w.x - r.x; r.ez += w.z - r.z; if (Math.hypot(r.ex, r.ez) > 2.5) r.jump = true; // too far to slide
      });
    });

    // --- what bots need to know
    const under = (c: Character) => { let r: Raft | null = c.ground ? byCol.get(c.ground) ?? null : null; if (!r) { let g = 0.4; for (const q of rafts) if (q.st === 'float') { const d = q.gapTo(c.pos.x, c.pos.z); if (d < g) { g = d; r = q; } } } return r; };
    const sound = (r: Raft) => r.st === 'float' && r.soak < 0.75 && !(L.mode === 'scoop' && r === L.raft);
    b.arena = {
      center: new Vector3(0, 0, 0), radius: POT - 2,
      goals: (c) => {
        const here = under(c), on = (r: Raft, a: number, d: number) => new Vector3(r.x + Math.sin(a) * d * r.k.r, S + r.y, r.z + Math.cos(a) * d * r.k.r);
        if (here && sound(here)) { const a = c.id * 2.4 + Math.floor(p / 4); return [on(here, a, 0.28), on(here, a + 2.1, 0.28), on(here, a + 4.2, 0.28)]; }
        const near = rafts.filter((r) => r !== here && sound(r)).sort((x, y) => x.gapTo(c.pos.x, c.pos.z) + x.soak * 2 - y.gapTo(c.pos.x, c.pos.z) - y.soak * 2).slice(0, 2).map((r) => on(r, 0, 0));
        return near.length ? near : here ? [on(here, 0, 0)] : [];
      },
      dangers: (c) => {
        const out: { x: number; z: number; r: number }[] = [], here = under(c);
        if (L.mode === 'sweep' && L.t > 2 && L.y < S + 4) { const a = L.yaw + L.om * 0.5; out.push({ x: -Math.sin(a) * ARM, z: -Math.cos(a) * ARM, r: 2.2 }); }
        if (L.mode === 'stir') { const a = L.yaw + L.om * 0.8; out.push({ x: -Math.sin(a) * 12, z: -Math.cos(a) * 12, r: 2.2 }); }
        for (const r of rafts) if (r !== here && r.st === 'float' && !sound(r)) out.push({ x: r.x, z: r.z, r: r.k.r * 0.8 });
        return out;
      },
    };
    (b as Level & { debug?: unknown }).debug = { rafts, ladle: L, get p() { return p; }, get S() { return S; }, get widest() { return widest; }, get flow() { return flow; } };

    b.flyover = [
      { from: [9, -9.5, 40], look: [2, -5.5, 0] }, { from: [15, 1, 34], look: [1, -0.5, 0] }, { from: [14, 10.5, 20], look: [0, 1, -2] },
      { from: [-3, 6.5, 14], look: [0, 1, -4] }, { from: [-15, 7.5, 8], look: [2, 0, -2] }, { from: [-13, 13, 17], look: [0, 0, 0] },
    ];
    dress(b, ladle, { p: () => p, S: () => S, swirl: () => swirl, rafts, peppers, jets, waves, crumbs, ladleDip: () => (L.mode === 'stir' && L.t > 1.8 ? 1 : 0), bowl: ladle.pos, twist: () => (rainLeft > 0 ? 1 : 0) });
  },
};
export default level;

// ------------------------------------------------------------------ looks only, nothing below touches gameplay
function dress(b: Level, ladle: Body, G: Look) {
  const own = makeRng(b.seed * 31 + 7), keep = <T extends Mesh>(m: T, cast = true, recv = true) => { m.userData.keep = true; m.castShadow = cast; m.receiveShadow = recv; return m; };
  const uS = { value: 0 };

  // ladle: blue enamel, cream lining, wooden grip
  {
    const V = (x: number, y: number) => new Vector2(x, y);
    const outer = new LatheGeometry([V(0.01, -0.68), V(0.9, -0.6), V(1.6, -0.3), V(2.05, 0.12), V(2.2, 0.48)], 36), lip = new TorusGeometry(2.2, 0.09, 8, 36).rotateX(Math.PI / 2).translate(0, 0.5, 0);
    const inner = new LatheGeometry([V(2.12, 0.48), V(1.95, 0.14), V(1.5, -0.2), V(0.85, -0.47), V(0.01, -0.55)], 36);
    const neck = new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0.3, 1.9), new Vector3(0, 0.1, 3), new Vector3(0, 0.1, 7), new Vector3(0, 0.1, ARM - 1.5), new Vector3(0, 0.35, ARM - 0.4), new Vector3(0, 1.4, ARM + 0.25), new Vector3(0, 5, ARM + 0.9), new Vector3(0, 15.6, ARM + 2.7)]), 70, 0.26, 12);
    const lean = Math.atan2(2.4, 14), grip = new CapsuleGeometry(0.75, 9, 6, 16).rotateX(lean).translate(0, 20, ARM + 3.45), band = new CylinderGeometry(0.62, 0.5, 0.9, 16).rotateX(lean).translate(0, 15.2, ARM + 2.62);
    const g = merge([paint(outer, 'denim'), paint(lip, '#fff1d0'), paint(inner, '#fff1d0'), paint(disc(1.85, 0, 0, 0.02, 28), '#f07a1f'), paint(neck, 'denim'), paint(grip, 'oak'), paint(band, 'mustard')]);
    ladle.node.add(keep(new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, side: DoubleSide }))));
  }

  // the pot
  const patina = (g: BufferGeometry, lo: string, hi: string, y0: number, y1: number) => { const o = paint(g, lo), p = o.attributes.position, a = o.attributes.color, A = rgb(lo), C = rgb(hi); for (let i = 0; i < p.count; i++) { const h = clamp((p.getY(i) - y0) / (y1 - y0), 0, 1); a.setXYZ(i, lerp(A.r, C.r, h), lerp(A.g, C.g, h), lerp(A.b, C.b, h)); } return o; };
  const inside = patina(new CylinderGeometry(POT, POT, RIM + 3, 88, 9, true).translate(0, (RIM - 3) / 2, 0), '#8f3d1c', '#e98f55', -0.5, RIM);
  b.decor(keep(new Mesh(inside, copper({ inside: true }, uS)), false));
  const H = RIM - BASE, shell = [
    patina(new CylinderGeometry(POT + 0.55, POT + 0.1, H, 80, 10, true).translate(0, BASE + H / 2, 0), '#7d3a22', '#e8864a', BASE, RIM),
    paint(new TorusGeometry(POT + 0.28, 0.42, 12, 96).rotateX(Math.PI / 2).translate(0, RIM, 0), '#f0a35e'), paint(new TorusGeometry(POT + 0.62, 0.22, 8, 96).rotateX(Math.PI / 2).translate(0, RIM - 1.5, 0), '#c4652f'),
  ];
  for (const s of [-1, 1]) {
    shell.push(paint(new TorusGeometry(3, 0.55, 12, 28, Math.PI).rotateZ(-Math.PI / 2).rotateY(s > 0 ? 0 : Math.PI).rotateX(Math.PI / 2).translate(s * (POT + 0.6), RIM - 3.4, 0), '#ffd166'));
    for (const z of [-3, 3]) shell.push(paint(new CylinderGeometry(1.1, 1.1, 0.5, 18).rotateZ(Math.PI / 2).translate(s * (POT + 0.6), RIM - 3.4, z), '#d99a2b'), paint(new SphereGeometry(0.42, 12, 8).translate(s * (POT + 0.95), RIM - 3.4, z), '#ffe09a'));
  }
  b.decor(keep(new Mesh(merge(shell), copper({ cut: true }, uS))));
  // litre marks inside, swallowed one by one as the soup climbs
  for (let k = 0; k < 4; k++) for (let i = 0; i < 9; i++) { const a = (k / 4) * 6.283 + 0.7, y = 0.5 + i * 0.5, w = i % 2 ? 0.9 : 1.8, m = new Mesh(new PlaneGeometry(w, 0.1), mat('cream')); m.receiveShadow = true; b.decor(m, Math.sin(a) * (POT - 0.09) + Math.cos(a) * (w / 2 - 0.9), y, Math.cos(a) * (POT - 0.09) - Math.sin(a) * (w / 2 - 0.9), a + Math.PI); }

  // soup
  const ra = Array.from({ length: NRAFT }, () => new Vector4()), rb = Array.from({ length: NRAFT }, () => new Vector4()), mk = Array.from({ length: NMARK }, () => new Vector4()), wv = Array.from({ length: NWAVE }, () => new Vector4(0, 0, 9, 0));
  const u = { uT: { value: 0 }, uSwirl: { value: 0 }, uHeat: { value: 0 }, uWave: { value: wv }, uRa: { value: ra }, uRb: { value: rb }, uMark: { value: mk } };
  const soup = b.decor(keep(new Mesh(new RingGeometry(0.01, POT + 0.02, 72, 26).rotateX(-Math.PI / 2), soupMat(u)), false)); soup.frustumCulled = false;
  const glow = new HemisphereLight('#000000', '#ff7a26', 1.1); b.group.add(glow);

  // burner, standing on the range top that the 'soup' environment lays at this height
  const top = -12.6;
  b.cyl(20, 0.5, { ghost: true, y: top + 0.25, color: 'ink' }); b.cyl(15, 1.6, { ghost: true, y: top + 1.2, color: 'steel' }); b.cyl(11, 0.7, { ghost: true, y: top + 2.3, color: 'mustard' });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283 + 0.2; b.box(1.1, 1, 12, { ghost: true, color: 'ink', x: Math.sin(a) * 16.5, y: BASE - 0.5, z: Math.cos(a) * 16.5, ry: a, round: 0.2 }); b.box(1.1, BASE - top, 1.1, { ghost: true, color: 'ink', x: Math.sin(a) * 22, y: (BASE + top) / 2, z: Math.cos(a) * 22, ry: a, round: 0.2 }); }
  const flames = keep(new InstancedMesh(paint(new LatheGeometry([[0.01, 0], [0.62, 0.35], [0.72, 0.9], [0.5, 1.7], [0.22, 2.7], [0.01, 3.7]].map(([x, y]) => new Vector2(x, y)), 9), (_x, y) => (y < 0.6 ? '#2f7dff' : y < 1.3 ? '#58b4ff' : y < 2.2 ? '#ffc36b' : '#ff8a3c')), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.82 }), 48), false, false); b.decor(flames);
  const dummy = new Matrix4(), Q = new Quaternion(), P = new Vector3(), K = new Vector3();

  // things a cook leaves beside a pot: garlic, a tomato, bay leaves, a salt cellar, a pepper mill
  const side = new Group(); side.userData.keep = true; b.decor(side);
  {
    const g: BufferGeometry[] = [], put = (x: BufferGeometry, c: Paint, px: number, py: number, pz: number, ry = 0) => g.push(paint(x.rotateY(ry).translate(px, top + py, pz), c));
    for (const [x, z, k] of [[-27, 19, 1], [-33.5, 14, 0.8]]) { for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; put(new SphereGeometry(2.5 * k, 14, 10).scale(0.8, 1.1, 0.8), i % 2 ? '#fff1d0' : '#f1dcc4', x + Math.cos(a) * 2.2 * k, 2.6 * k, z + Math.sin(a) * 2.2 * k); } put(new ConeGeometry(1.5 * k, 5 * k, 10), '#e8cfa8', x, 6.4 * k, z); }
    put(new SphereGeometry(5.4, 28, 18).scale(1, 0.84, 1), 'tomato', 30, 4.4, 17); for (let i = 0; i < 5; i++) put(new ConeGeometry(0.7, 4, 6).rotateZ(1.25).translate(1.7, 0, 0), 'moss', 30, 8.9, 17, i * 1.256);
    put(new SphereGeometry(4.2, 28, 18).scale(1, 0.86, 1), '#ff6a3d', 37, 3.5, 7); for (let i = 0; i < 5; i++) put(new ConeGeometry(0.55, 3, 6).rotateZ(1.25).translate(1.3, 0, 0), 'moss', 37, 7, 7, i * 1.256 + 0.4);
    put(new CylinderGeometry(4, 4.6, 9, 24), 'turnip', 29, 4.5, -17); put(new SphereGeometry(4, 24, 10, 0, 6.3, 0, 1.57), 'steel', 29, 9, -17); for (let i = 0; i < 7; i++) put(new SphereGeometry(0.32, 8, 6), 'ink', 29 + Math.cos(i * 1.05) * (i ? 1.7 : 0), 12.7, -17 + Math.sin(i * 1.05) * (i ? 1.7 : 0));
    for (const [x, z, a] of [[-25, -21, 0.5], [-20, 25, 2.1], [21, 25, 1.2]]) put(new SphereGeometry(3.2, 14, 8).scale(1.5, 0.08, 0.6), 'pine', x, 0.4, z, a);
    // mill body
    const V = (x: number, y: number) => new Vector2(x, y);
    put(new LatheGeometry([V(0, 0), V(5, 0), V(5, 2), V(3.6, 4), V(3, 9), V(3.9, 13), V(3.9, 14.5), V(2.6, 15.6), V(2.6, 16.4), V(0, 16.4)], 28).scale(1.25, 1.25, 1.25), (_x, y) => (y < top + 2.4 ? 'bark' : 'clay'), -30, 0, -9);
    side.add(keep(new Mesh(merge(g), new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }))));
  }
  const V2 = (x: number, y: number) => new Vector2(x, y);
  const mill = keep(new Mesh(merge([paint(new LatheGeometry([V2(0, 0), V2(3.7, 0), V2(4.1, 1.6), V2(3.2, 4), V2(1.2, 5.2), V2(0, 5.4)], 24), 'clay'), paint(new SphereGeometry(1.1, 14, 10).translate(0, 6, 0), 'mustard'), paint(new CapsuleGeometry(0.45, 7, 4, 10).rotateZ(Math.PI / 2).translate(3.4, 4.8, 0), 'steel'), paint(new SphereGeometry(1, 12, 8).translate(7.4, 5.4, 0), 'bark')]), new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })));
  mill.position.set(-30, top + 20.6, -9); mill.scale.setScalar(1.25); side.add(mill);

  // instanced bits
  const inst = (g: BufferGeometry, m: Material, n: number, cast = false) => { const o = keep(new InstancedMesh(g, m, n), cast, false); o.instanceMatrix.setUsage(DynamicDrawUsage); o.frustumCulled = false; b.decor(o); for (let i = 0; i < n; i++) o.setMatrixAt(i, dummy.makeScale(0, 0, 0)); return o; };
  const bubbles = inst(new SphereGeometry(1, 14, 8, 0, 6.3, 0, 1.6), new MeshStandardMaterial({ color: '#ff9a3c', emissive: '#d14a0c', emissiveIntensity: 0.55, roughness: 0.08, transparent: true, opacity: 0.86 }), 64);
  const puffs = inst(new PlaneGeometry(2, 2), puffMat(), 80);
  const corn = new IcosahedronGeometry(0.55, 2); { const q = corn.attributes.position; for (let i = 0; i < q.count; i++) { P.fromBufferAttribute(q, i); const k = 1 + 0.12 * Math.sin(P.x * 13 + P.y * 9) * Math.cos(P.z * 12 - P.y * 6); q.setXYZ(i, P.x * k, P.y * k, P.z * k); } corn.computeVertexNormals(); }
  const corns = inst(corn, mat('#3b2820', { flatShading: true, roughness: 0.9 }), G.peppers.length, true);
  const blobs = inst(new CircleGeometry(1, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#2a0d04', transparent: true, opacity: 0.42, depthWrite: false }), G.peppers.length);
  const bits = inst(new CylinderGeometry(1, 0.86, 0.42, 6), new MeshStandardMaterial({ roughness: 0.5 }), 30, true); for (let i = 0; i < 30; i++) bits.setColorAt(i, rgb('bark'));

  const B = Array.from({ length: 64 }, () => ({ x: 0, z: 0, r: 0, t: -own.range(0, 3), life: 1 }));
  const F = Array.from({ length: 80 }, () => ({ x: 0, y: 0, z: 0, r: 0, vy: 0, t: 0, life: 0 }));
  const C = Array.from({ length: 30 }, () => ({ x: 0, y: -9, z: 0, vx: 0, vz: 0, vy: 0, r: 0, a: 0, t: 9 })); let ci = 0, drip = 0;
  const clear = (x: number, z: number) => { let g = 9; for (const r of G.rafts) if (r.st === 'float') g = Math.min(g, r.gapTo(x, z)); return g; };
  b.onFrame((t, dt) => {
    const S = G.S(), p = G.p(); uS.value = S; soup.position.y = S; u.uT.value = t; u.uSwirl.value = G.swirl(); u.uHeat.value = clamp(p / 110, 0, 1);
    G.rafts.forEach((r, i) => {
      r.wet.value = r.soak; const on = r.st === 'float' ? 1 : 0; ra[i].set(r.body.node.position.x, r.body.node.position.z, r.yaw, on); rb[i].set(r.k.hx, r.k.hz, r.k.rc, r.soak);
    });
    let m = 0; for (const r of G.rafts) if (m < 4 && (r.st === 'mark' || r.st === 'fall')) mk[m++].set(r.x, r.z, r.k.r, clamp((r.st === 'fall' ? 1.3 + r.t : r.t) / 2.5, 0.05, 1));
    for (const j of G.jets) if (m < NMARK && j.st) mk[m++].set(j.x, j.z, (j.raft ? j.raft.k.r : 0) + 2, 1 + (j.st === 1 ? clamp(j.t / 1.6, 0.05, 1) : 1)); while (m < NMARK) mk[m++].w = 0;
    for (let i = 0; i < NWAVE; i++) { const w = G.waves[i]; w && w.age < 4 ? wv[i].set(w.x, w.z, w.age, w.amp) : wv[i].set(0, 0, 9, 0); }
    glow.intensity = 1 + Math.sin(t * 2.1) * 0.08 + p * 0.003;

    // bubbles: swell, wobble, pop. They crowd where steam is about to break out.
    B.forEach((q, i) => {
      q.t += dt; const hot = G.jets.find((j) => j.st === 1 || (j.st === 2 && j.raft));
      if (q.t > q.life) { const near = hot && i < 26; let tries = 0; do { const a = own.range(0, 6.283), d = near ? own.range(0, 1.9) + (hot!.raft ? hot!.raft.k.r + 0.2 : 0) : Math.sqrt(own()) * 16.3; q.x = (near ? hot!.x : 0) + Math.sin(a) * d; q.z = (near ? hot!.z : 0) + Math.cos(a) * d; q.r = near ? own.range(0.25, 0.6) : own.range(0.14, 0.55); } while (++tries < 6 && (clear(q.x, q.z) < q.r || Math.hypot(q.x, q.z) > POT - 0.6)); q.life = near ? own.range(0.3, 0.6) : own.range(0.9, 2.4) * (1 - 0.3 * u.uHeat.value); q.t = tries >= 6 ? q.life - 0.3 : 0; if (tries >= 6) q.r = 0; }
      const f = clamp(q.t / q.life, 0, 1), k = q.t < 0 ? 0 : q.r * Math.sin(Math.min(f * 1.15, 1) * 1.57) * (f > 0.94 ? 1.25 : 1);
      bubbles.setMatrixAt(i, dummy.compose(P.set(q.x, S - 0.05, q.z), Q.identity(), K.set(k, k * (0.75 + 0.25 * f) + 1e-4, k)));
    }); bubbles.instanceMatrix.needsUpdate = true;

    // steam: jets first, idle wisps with what is left
    F.forEach((q, i) => {
      q.t += dt;
      if (q.t > q.life) {
        const js = G.jets.filter((j) => j.st === 2), j = js.length && i < 56 ? js[i % js.length] : null; q.t = 0;
        if (j) { const a = own.range(0, 6.283), d = own() * (j.raft ? j.raft.k.r + 0.4 : 0.9); q.x = j.x + Math.sin(a) * d; q.z = j.z + Math.cos(a) * d; q.y = S; q.vy = j.raft ? own.range(3, 6) : own.range(8, 12); q.r = own.range(0.45, 0.9); q.life = own.range(0.4, 0.75); }
        else if (i >= 56) { const a = own.range(0, 6.283), d = own.range(9, 16); q.x = Math.sin(a) * d; q.z = Math.cos(a) * d; q.y = S - 0.4; q.vy = own.range(0.8, 1.7); q.r = own.range(0.5, 1.1); q.life = own.range(2.5, 5); } else { q.life = own.range(0.05, 0.3); q.r = 0; }
      }
      const f = q.t / q.life, k = q.r * (0.45 + f * 1.3) * Math.sin(Math.min(1, f * 1.02) * 3.1416) ** 0.6; puffs.setMatrixAt(i, dummy.compose(P.set(q.x + Math.sin(t + i) * 0.25 * f, q.y + q.vy * q.t, q.z), Q.identity(), K.setScalar(q.r ? Math.max(k || 0, 1e-4) : 0)));
    }); puffs.instanceMatrix.needsUpdate = true;

    G.peppers.forEach((q, i) => {
      corns.setMatrixAt(i, q.on ? dummy.compose(q.body.node.position, q.body.node.quaternion, K.setScalar(1)) : dummy.makeScale(0, 0, 0));
      if (q.on && q.y > S) { let y = S + 0.12; for (const r of G.rafts) if (r.st === 'float' && r.gapTo(q.x, q.z) < 0) y = r.body.node.position.y - (q.x - r.x) * r.lx - (q.z - r.z) * r.lz + 0.06; blobs.setMatrixAt(i, dummy.compose(P.set(q.x, y, q.z), Q.identity(), K.setScalar(clamp(1.25 - (q.y - y) * 0.028, 0.3, 1.1)))); }
      else blobs.setMatrixAt(i, dummy.makeScale(0, 0, 0));
    }); corns.instanceMatrix.needsUpdate = blobs.instanceMatrix.needsUpdate = true;

    // a raft gives up: wet chunks bob apart and go under
    while (G.crumbs.length) { const c = G.crumbs.shift()!; for (let i = 0; i < 10; i++) { const q = C[ci], a = (i / 10) * 6.283 + own(), d = c.r * own.range(0.25, 0.75); q.x = c.x + Math.sin(a) * d; q.z = c.z + Math.cos(a) * d; q.y = S + 0.15; q.vx = Math.sin(a) * own.range(0.4, 1.3); q.vz = Math.cos(a) * own.range(0.4, 1.3); q.vy = own.range(0.4, 1.6); q.r = c.r * own.range(0.15, 0.32); q.a = a; q.t = 0; bits.setColorAt(ci, rgb(c.c).clone().multiplyScalar(own.range(0.35, 0.6))); ci = (ci + 1) % 30; } bits.instanceColor!.needsUpdate = true; }
    C.forEach((q, i) => { if (q.t > 4) { bits.setMatrixAt(i, dummy.makeScale(0, 0, 0)); return; } q.t += dt; q.vy += ((S - q.t * 0.4 - q.y) * 14 - q.vy * 3) * dt; q.x += q.vx * dt; q.z += q.vz * dt; q.y += q.vy * dt; q.vx *= 0.985; q.vz *= 0.985; bits.setMatrixAt(i, dummy.compose(P.set(q.x, q.y, q.z), Q.set(Math.sin(q.a) * 0.3 * Math.min(1, q.t), Math.sin(q.a * 3), Math.cos(q.a) * 0.3 * Math.min(1, q.t), 1).normalize(), K.set(q.r, 1, q.r * 0.8))); }); bits.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < 48; i++) { const a = (i / 48) * 6.283, f = 0.75 + 0.35 * Math.sin(t * 11 + i * 2.4) + 0.15 * Math.sin(t * 23 + i); flames.setMatrixAt(i, dummy.compose(P.set(Math.sin(a) * 15.2, top + 1.7, Math.cos(a) * 15.2), Q.setFromAxisAngle(K.set(Math.cos(a), 0, -Math.sin(a)), 0.98), K.set(1.15, f * 1.3, 1.15))); } flames.instanceMatrix.needsUpdate = true;
    drip = lerp(drip, G.twist(), 1 - Math.exp(-3 * dt)); mill.rotation.y += drip * dt * 5; mill.position.y = top + 20.6 + drip * Math.abs(Math.sin(t * 9)) * 0.25;
  });
}
