import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CubeCamera, DoubleSide, DynamicDrawUsage, FrontSide, Group, HalfFloatType, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, type Material, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, type PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, Sphere, SphereGeometry, type Texture, Vector3, Vector4, WebGLCubeRenderTarget, type WebGLRenderer, type Camera,
} from 'three';
import { makeRng } from '../core/rng';
import { Batch, compose, Finishes, toColor, type C, type T } from './batch';
import { type Cut, freeTree, herd, slice, view } from '../kit/lod';
import { BLUR_FRAG, NOISE, SKY_FRAG, SKY_VERT } from './glsl';

export interface Sky {
  /** Colours exactly as they should look on screen. */
  top: C; mid: C; low: C; ground: C; midAt?: number;
  glow?: C; disc?: C; discPower?: number; discSize?: number; stars?: number;
  clouds?: { lit: C; shade: C; cover: number; scale: number; flat?: number; seed?: number };
}
export interface Theme {
  sky: Sky;
  /** Direction TOWARD the light. */
  sun: { dir: [number, number, number]; color: C; power: number };
  fill: { sky: C; ground: C; power: number };
  /** Second light without shadows, from behind the usual camera. */
  rim?: { dir: [number, number, number]; color: C; power: number };
  fog: { color: C; near: number; far: number; /** ground mist: [top y, bottom y, strength] */ mist?: [number, number, number] };
  exposure?: number;
  /** Strength of reflections and ambient taken from the backdrop. */
  env?: number;
  /** Lens blur of the backdrop in radians and its cube size. */
  blur?: number; res?: number; eye?: number;
  /** Fills the backdrop: painted once at load, blurred, shown at infinity. Cost does not count per frame. */
  far?(k: Kit): void;
  /** Live scenery with parallax. */
  near(k: Kit): void;
}
export interface MatOpts {
  rough?: number; metal?: number; double?: boolean; color?: C; env?: number;
  /** wind: metres of sway per (metre of height / 10) squared, in local units */
  sway?: number; flap?: [speed: number, amp: number, rootX: number];
  /** GLSL statements. In scope: vec3 c (albedo), float rgh, vec3 bmp (world normal push), vec3 emi (light), vec3 vWP, float uT. */
  code?: string; clear?: boolean;
}
export interface Frame { t: number; dt: number; focus: Vector3; eye: Vector3 }
const _m = new Matrix4();
/** Unit icosphere that carries its own coarser versions; a cloud edge is soft, so they may be rough. */
function ball(detail: number): BufferGeometry {
  const parts = [detail, detail - 1, detail - 2].filter((d) => d > 0).map((d) => new IcosahedronGeometry(1, d)), g = new BufferGeometry(), cuts: Cut[] = []; let at = 0;
  const P = new Float32Array(parts.reduce((n, p) => n + p.attributes.position.array.length, 0)); parts.forEach((p, i) => { P.set(p.attributes.position.array, at * 3); const n = p.attributes.position.count; cuts.push({ start: at, count: n, cell: i * 0.012 }); at += n; p.dispose(); });
  g.setAttribute('position', new BufferAttribute(P, 3)); g.setDrawRange(0, cuts[0].count); g.boundingSphere = new Sphere(new Vector3(), 1.05); g.userData.cuts = cuts; return g;
}

/** Compiled shaders of themes seen before. Holding on to the materials keeps their programs, so coming back does not compile again. */
const KEPT = new Map<Theme, Material[]>(), PMREM = new WeakMap<WebGLRenderer, PMREMGenerator>();
/** Everything a theme needs to build itself. Owns and frees its GPU resources. */
export class Kit {
  group = new Group(); rng = makeRng(77);
  /** Merged live scenery. */
  near = new Finishes();
  /** Merged backdrop scenery. */
  far = new Finishes(); farScene = new Scene(); farUnlit = new Batch();
  ticks: ((f: Frame) => void)[] = []; eye = new Vector3(0, 5, 8); look = new Vector3(0, 0, -1); hasEye = false;
  sunDir: Vector3; u: Record<string, { value: any }>;
  dome: WebGLCubeRenderTarget | null = null; env: { texture: Texture; dispose(): void } | null = null;
  private bin = new Set<{ dispose(): void }>(); private farBin = new Set<{ dispose(): void }>(); private baking = false; private shadeB: number[] = []; private rayB: number[] = [];
  constructor(public theme: Theme, public renderer?: WebGLRenderer) {
    this.sunDir = new Vector3(...theme.sun.dir).normalize(); const m = theme.fog.mist ?? [0, -1, 0];
    this.u = { uT: { value: 0 }, uDome: { value: null }, uMist: { value: new Vector4(...m, 0) }, uSunDir: { value: this.sunDir }, uSunC: { value: toColor(theme.sun.color).clone() }, uFog: { value: toColor(theme.fog.color).clone() }, uEye: { value: this.eye } };
  }
  own<X extends { dispose(): void }>(x: X): X { (this.baking ? this.farBin : this.bin).add(x); return x; }
  get exposure() { return this.theme.exposure ?? 1; }

  // --- materials
  mat(o: MatOpts = {}): MeshStandardMaterial {
    const m = this.own(new MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0, side: o.double ? DoubleSide : FrontSide, envMapIntensity: o.env ?? 1 }));
    if (o.color) m.color.copy(toColor(o.color));
    const far = this.baking, key = JSON.stringify([o.sway, o.flap, o.code, far]); m.customProgramCacheKey = () => key;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uT;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 org=vec3(0.);
          #ifdef USE_INSTANCING
            org=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
          #endif
          ${o.sway ? `{ float k=max(transformed.y,0.)*.1; k=k*k*${o.sway.toFixed(3)}; float ph=org.x*.05+org.z*.04; transformed.x+=k*(sin(uT*1.1+ph)+.4*sin(uT*2.7+ph*2.)); transformed.z+=k*.6*sin(uT*.9+ph*1.7); }` : ''}
          ${o.flap ? `{ float a=max(abs(position.x)-${o.flap[2].toFixed(3)},0.),q=sin(uT*${o.flap[0].toFixed(2)}+org.x*0.+float(gl_InstanceID)*1.7)*${o.flap[1].toFixed(2)}; transformed.y+=a*sin(q); transformed.x-=sign(position.x)*a*(1.-cos(q)); }` : ''}`)
        .replace('#include <fog_vertex>', `#include <fog_vertex>
          { vec4 q=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            q=instanceMatrix*q;
          #endif
          vWP=(modelMatrix*q).xyz; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uT; uniform vec3 uSunDir,uSunC; ${NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\nfloat rgh=1.; vec3 bmp=vec3(0.),emi=vec3(0.); { vec3 c=diffuseColor.rgb; ${o.code ?? ''}\n diffuseColor.rgb=c; }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor*rgh,.04,1.);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+(viewMatrix*vec4(bmp,0.)).xyz);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=emi;');
      if (!far) s.fragmentShader = this.fogged(s.fragmentShader);
    };
    return m;
  }
  /** Live scenery fades into whatever the backdrop shows behind it, so there is no seam at the horizon. */
  private fogged(src: string) {
    return src.replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform samplerCube uDome; uniform vec4 uMist;')
      .replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        { vec3 fd=vWP-cameraPosition; float fl=length(fd),ff=smoothstep(fogNear,fogFar,fl); ff=max(ff,smoothstep(uMist.x,uMist.y,vWP.y)*uMist.z*smoothstep(8.,90.,fl));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(textureLod(uDome,fd,0.).rgb,1.)).rgb,ff); }
      #endif`);
  }
  glowMat(o: { double?: boolean } = {}) { return this.own(new MeshBasicMaterial({ vertexColors: true, side: o.double ? DoubleSide : FrontSide, fog: false })); }

  // --- live objects
  mesh(b: Batch | BufferGeometry, m: Material, t: T = {}, o: { cast?: boolean; receive?: boolean; order?: number } = {}): Mesh {
    const x = new Mesh(this.own(b instanceof Batch ? b.build() : b), m); compose(t).decompose(x.position, x.quaternion, x.scale); x.castShadow = !!o.cast; x.receiveShadow = !!o.receive; x.renderOrder = o.order ?? 0; (this.baking ? this.farScene : this.group).add(x); return x;
  }
  /** Many copies of one prop in one draw call. */
  many(b: Batch | BufferGeometry, m: Material, at: T[], tint?: (i: number) => C): InstancedMesh {
    const x = this.own(new InstancedMesh(this.own(b instanceof Batch ? b.build() : b), m, at.length)); at.forEach((t, i) => { x.setMatrixAt(i, compose(t, _m)); if (tint) x.setColorAt(i, toColor(tint(i))); });
    x.computeBoundingSphere(); (this.baking ? this.farScene : this.group).add(x); if (!this.baking) { const r = x.geometry.boundingSphere!.radius; herd(x, [r * 0.03], { scatter: at.length >= 24 && r < 14 && m.side === DoubleSide }); } return x;
  }
  /** Large ground sheet facing up. Paint it with `code`; `height` gives it relief. */
  ground(w: number, d: number, t: T, o: MatOpts & { seg?: [number, number]; height?: (x: number, z: number) => number }): Mesh {
    const g = new PlaneGeometry(w, d, ...(o.seg ?? [1, 1])).rotateX(-Math.PI / 2), P = g.attributes.position;
    if (o.height) { for (let i = 0; i < P.count; i++) P.setY(i, o.height(P.getX(i) + (t.x ?? 0), P.getZ(i) + (t.z ?? 0))); g.computeVertexNormals(); }
    const m = this.mat(o); m.vertexColors = false; return this.mesh(g, m, t, { receive: true });
  }
  /** Soft painted shadow on the ground, stretched away from the sun. All of them share one draw call. */
  shade(x: number, y: number, z: number, r: number, height = 0, strength = 0.45, spin?: number, wide = r) {
    const l = Math.hypot(this.sunDir.x, this.sunDir.z) || 1, ex = -this.sunDir.x / l, ez = -this.sunDir.z / l, cot = Math.min(1.6, l / Math.max(0.2, this.sunDir.y)), len = (height * cot) / 2;
    this.shadeB.push(x + ex * len, y, z + ez * len, spin ?? Math.atan2(ex, ez), wide * 1.25, r * 1.25 + len, strength, height > 0 ? 1 : 0);
  }
  /** Light shaft: a soft quad from `a` (top) to `b` (bottom). */
  ray(a: [number, number, number], b: [number, number, number], w0: number, w1: number, power: number) { this.rayB.push(...a, ...b, w0, w1, power, this.rng()); }
  /**
   * Camera-facing soft sprites, one draw call. `place` is GLSL with vec4 s (random 0..1 per sprite), float i, uT, uEye in scope;
   * it must set vec3 p (world centre), float r (radius), vec4 k (colour, alpha).
   */
  sprites(n: number, place: string, o: { add?: boolean; soft?: number; vars?: Record<string, { value: unknown }> } = {}) {
    const g = this.own(new InstancedBufferGeometry()), q = new PlaneGeometry(2, 2), S = new Float32Array(n * 4); for (let i = 0; i < S.length; i++) S[i] = this.rng();
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('aS', new InstancedBufferAttribute(S, 4)); g.instanceCount = n; q.dispose();
    const m = this.own(new ShaderMaterial({
      uniforms: { ...this.u, ...o.vars }, transparent: true, depthWrite: false, blending: o.add ? AdditiveBlending : NormalBlending,
      vertexShader: `attribute vec4 aS; uniform float uT; uniform vec3 uEye; varying vec2 vU; varying vec4 vK;
        vec3 wrap3(vec3 q,vec3 box){ return mod(q-uEye+box*.5,box)-box*.5+uEye; }
        void main(){ vec4 s=aS; float i=float(gl_InstanceID),r=1.; vec3 p=vec3(0.); vec4 k=vec4(1.); ${place}
        vU=position.xy; vec4 mv=viewMatrix*vec4(p,1.); mv.xy+=position.xy*r; k.a*=smoothstep(.6,3.+r,-mv.z); vK=k; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec2 vU; varying vec4 vK; void main(){ float d=length(vU); float a=pow(max(1.-d,0.),${(o.soft ?? 1.5).toFixed(2)})*vK.a; if(a<.003) discard; gl_FragColor=vec4(vK.rgb,a); }`,
    }));
    const x = new Mesh(g, m); x.frustumCulled = false; x.renderOrder = 20; this.group.add(x); return x;
  }
  /** Chunky cloud puffs: lit cotton balls that melt into the sky at their edges. */
  puffs(at: T[], lit: C, shade: C, o: { detail?: number; drift?: [number, number]; warm?: C } = {}) {
    const g = this.own(ball(o.detail ?? 4)), m = this.own(new ShaderMaterial({
      uniforms: { ...this.u, uLit: { value: toColor(lit) }, uShade: { value: toColor(shade) }, uWarm: { value: toColor(o.warm ?? lit) }, uDrift: { value: new Vector4(o.drift?.[0] ?? 0, o.drift?.[1] ?? 1000, 0, 0) }, fogNear: { value: this.theme.fog.near }, fogFar: { value: this.theme.fog.far } },
      vertexShader: `varying vec3 vN,vWP; varying float vY; uniform float uT; uniform vec4 uDrift; void main(){
        vec4 w=instanceMatrix*vec4(position,1.); vec3 o=instanceMatrix[3].xyz; float x=mod(o.x+uT*uDrift.x+uDrift.y*.5,uDrift.y)-uDrift.y*.5-o.x; if(uDrift.x!=0.) w.x+=x;
        vec3 b=normalize(position); float l=length(instanceMatrix[0].xyz); w.xyz+=normalize(mat3(instanceMatrix)*b)*l*.05*(sin(b.x*7.+o.x)+sin(b.y*8.+o.z)+sin(b.z*7.+o.y));
        vN=normalize(mat3(instanceMatrix)*(position/vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz)))); vWP=w.xyz; vY=position.y; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `varying vec3 vN,vWP; varying float vY; uniform vec3 uLit,uShade,uWarm,uSunDir; uniform samplerCube uDome; uniform float fogNear,fogFar; void main(){
        vec3 n=normalize(vN),v=vWP-cameraPosition; float l=length(v); v/=l; float d=dot(n,uSunDir)*.5+.5,f=1.-abs(dot(n,v));
        vec3 c=mix(uShade,uLit,smoothstep(.22,.8,d+vY*.12)); c=mix(c,uWarm,pow(max(dot(v,uSunDir),0.),4.)*f*.8);
        vec3 sky=textureLod(uDome,v,0.).rgb; c=mix(c,sky,max(pow(f,3.5)*.55,smoothstep(fogNear,fogFar*1.15,l)));
        gl_FragColor=linearToOutputTexel(vec4(c,1.)); }`,
    }));
    const x = this.own(new InstancedMesh(g, m, at.length)); at.forEach((t, i) => x.setMatrixAt(i, compose(t, _m))); x.computeBoundingSphere(); this.group.add(x); const D = o.drift?.[1] ?? 1000, v = o.drift?.[0] ?? 0, wrap = (q: number) => q - Math.floor(q / D) * D;
    herd(x, [], { shift: v ? (q) => wrap(q + this.u.uT.value * v + D / 2) - D / 2 - q : undefined }); return x;
  }
  /** Small flying things. Geometry faces -z, wings spread along x. */
  flyers(b: Batch, m: Material, n: number, path: (i: number, t: number, out: Vector3) => void, scale: (i: number) => number = () => 1) {
    const x = this.own(new InstancedMesh(this.own(b.build()), m, n)); x.instanceMatrix.setUsage(DynamicDrawUsage); x.frustumCulled = false; this.group.add(x);
    const a = new Vector3(), c = new Vector3();
    this.ticks.push(({ t }) => { for (let i = 0; i < n; i++) { path(i, t, a); path(i, t + 0.08, c); const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z; x.setMatrixAt(i, compose({ x: a.x, y: a.y, z: a.z, ry: Math.atan2(-dx, -dz), rx: Math.atan2(dy, Math.hypot(dx, dz) + 1e-4) * 0.6, s: scale(i) }, _m)); } x.instanceMatrix.needsUpdate = true; });
    return x;
  }

  // --- backdrop
  bake() {
    const r = this.renderer, th = this.theme, s = th.sky; if (!r) return; this.baking = true; const S = this.farScene, sg = this.own(new SphereGeometry(10, 32, 16)), c3 = (c: C) => ({ value: toColor(c) });
    const sky = new Mesh(sg, this.own(new ShaderMaterial({
      side: BackSide, depthWrite: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: { uTop: c3(s.top), uMid: c3(s.mid), uLow: c3(s.low), uGround: c3(s.ground), uSunDir: { value: this.sunDir }, uGlow: c3(s.glow ?? '#000000'), uDisc: { value: toColor(s.disc ?? '#000000').clone().multiplyScalar(s.discPower ?? 8) }, uDiscSize: { value: s.discSize ?? 0.05 }, uStars: { value: s.stars ?? 0 }, uExp: { value: this.exposure }, uMidAt: { value: s.midAt ?? 0.3 },
        uLit: c3(s.clouds?.lit ?? '#ffffff'), uShade: c3(s.clouds?.shade ?? '#ffffff'), uCloud: { value: new Vector4(s.clouds?.cover ?? 0, s.clouds?.scale ?? 1, s.clouds?.flat ?? 0.15, s.clouds?.seed ?? 3) } },
    }))); sky.frustumCulled = false; S.add(sky); th.far?.(this);
    for (const [b, m] of this.finishMats(this.far)) if (!b.empty) this.mesh(b, m, {}, { cast: m instanceof MeshStandardMaterial, receive: true });
    if (!this.farUnlit.empty) this.mesh(this.farUnlit, this.glowMat({ double: true }));
    const src = new WebGLCubeRenderTarget(1024, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter }), cam = new CubeCamera(0.5, 2000, src); cam.position.set(0, th.eye ?? 5, 0);
    const old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate; r.setRenderTarget(src); r.compile(S, cam.children[0] as PerspectiveCamera); cam.update(r, S); // all shaders at once, so the driver can work on them in parallel
    this.dome = new WebGLCubeRenderTarget(th.res ?? 768, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
    const S2 = new Scene(), blur = new Mesh(sg, this.own(new ShaderMaterial({ side: BackSide, depthTest: false, depthWrite: false, vertexShader: SKY_VERT, fragmentShader: BLUR_FRAG, uniforms: { uSrc: { value: src.texture }, uR: { value: th.blur ?? 0.006 }, uExp: { value: this.exposure } } }))); blur.frustumCulled = false; S2.add(blur);
    new CubeCamera(0.1, 100, this.dome).update(r, S2);
    let pm = PMREM.get(r); if (!pm) PMREM.set(r, (pm = new PMREMGenerator(r))); this.env = pm.fromCubemap(src.texture); src.dispose(); r.setRenderTarget(old); r.shadowMap.autoUpdate = auto;
    S.traverse((o) => { const l = o as any; if (l.isLight) l.dispose?.(); }); S.clear(); this.empty(this.farBin); this.baking = false; this.u.uDome.value = this.dome.texture;
    const dome = new Mesh(this.own(new SphereGeometry(10, 32, 16)), this.own(new ShaderMaterial({ side: BackSide, depthWrite: false, toneMapped: false, vertexShader: SKY_VERT, uniforms: this.u,
      fragmentShader: `varying vec3 vD; uniform samplerCube uDome; float n1(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); } void main(){ gl_FragColor=linearToOutputTexel(vec4(textureLod(uDome,vD,0.).rgb,1.)); gl_FragColor.rgb+=(n1(gl_FragCoord.xy)-.5)/255.; }` })));
    dome.frustumCulled = false; dome.renderOrder = 10; dome.onBeforeRender = (_r, _s, cam: Camera) => { if ((cam as any).isOrthographicCamera) return; this.eye.setFromMatrixPosition(cam.matrixWorld); this.look.set(0, 0, -1).transformDirection(cam.matrixWorld); this.hasEye = true; view.cam = cam; }; this.group.add(dome);
  }
  private finishMats(f: Finishes): [Batch, Material][] {
    return ([[f.matte, { rough: 0.85 }], [f.gloss, { rough: 0.28 }], [f.metal, { rough: 0.3, metal: 0.85 }], [f.leaf, { rough: 0.75, double: true }]] as [Batch, MatOpts][]).filter(([b]) => !b.empty).map(([b, o]) => [b, this.mat(o)] as [Batch, Material]).concat(f.glow.empty ? [] : [[f.glow, this.glowMat({ double: true })]]);
  }
  /** Turn everything collected so far into meshes. */
  finish() {
    for (const [b, m] of this.finishMats(this.near)) { const x = this.mesh(b, m); slice(x, { cells: [0.3, 0.9], min: 2500, pitch: 70 }); this.own(x.geometry); }
    if (this.shadeB.length) this.quads(this.shadeB, 8, `attribute vec4 aA,aB; varying float vA,vH; void main(){ vH=aB.w; vA=aB.z; vU=position.xy; vec2 q=position.xy*aB.xy; float c=cos(aA.w),s=sin(aA.w); vWP=aA.xyz+vec3(q.x*c+q.y*s,.12,-q.x*s+q.y*c);`,
      `varying float vA,vH; void main(){ float d=mix(length(vU),length(vec2(vU.x*(1.+.25*vU.y),vU.y)),vH),a=vA*smoothstep(1.,.25,d); vec3 c=uFog*uFog*.16;`, false);
    if (this.rayB.length) this.quads(this.rayB, 10, `attribute vec4 aA,aB; attribute vec2 aC; varying vec2 vR; void main(){ vR=aC; vU=position.xy; vec3 a=aA.xyz,b=vec3(aA.w,aB.xy),m=mix(b,a,position.y*.5+.5),s=normalize(cross(b-a,m-cameraPosition)); vWP=m+s*position.x*mix(aB.w,aB.z,position.y*.5+.5);`,
      `varying vec2 vR; void main(){ float e=1.-abs(vU.x); float a=vR.x*e*e*smoothstep(-1.,-.1,vU.y)*smoothstep(1.,.7,vU.y)*(.75+.25*sin(uT*.5+vR.y*20.)+.2*sin(vU.x*9.+vR.y*40.+uT*.2)); vec3 c=uSunC;`, true);
  }
  private quads(data: number[], size: number, vert: string, frag: string, add: boolean) {
    const n = data.length / size, g = this.own(new InstancedBufferGeometry()), q = new PlaneGeometry(2, 2); g.index = q.index; g.setAttribute('position', q.attributes.position); g.instanceCount = n; q.dispose();
    for (let o = 0, i = 0; o < size; o += 4, i++) { const w = Math.min(4, size - o), a = new Float32Array(n * w); for (let j = 0; j < n; j++) for (let k = 0; k < w; k++) a[j * w + k] = data[j * size + o + k]; g.setAttribute('a' + 'ABC'[i], new InstancedBufferAttribute(a, w)); }
    const m = this.own(new ShaderMaterial({ uniforms: { ...this.u, fogNear: { value: this.theme.fog.near }, fogFar: { value: this.theme.fog.far } }, transparent: true, depthWrite: false, side: DoubleSide, blending: add ? AdditiveBlending : NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `varying vec2 vU; varying vec3 vWP; ${vert} gl_Position=projectionMatrix*viewMatrix*vec4(vWP,1.); }`,
      fragmentShader: `varying vec2 vU; varying vec3 vWP; uniform float uT,fogNear,fogFar; uniform vec3 uFog,uSunC; ${frag} float l=distance(vWP,cameraPosition); a*=${add ? 'smoothstep(4.,30.,l)' : '1.-smoothstep(fogNear,fogFar,l)'}; if(a<.002) discard; gl_FragColor=linearToOutputTexel(vec4(c,a)); }` }));
    const x = new Mesh(g, m); x.frustumCulled = false; x.renderOrder = add ? 19 : 11; this.group.add(x);
  }
  update(f: Frame) { this.u.uT.value = f.t; for (const k of this.ticks) k(f); }
  private stale: Material[] = [];
  private empty(bin: Set<{ dispose(): void }>) { for (const x of bin) if ((x as Material).isMaterial) this.stale.push(x as Material); else x.dispose(); bin.clear(); }
  dispose() { this.empty(this.bin); for (const m of KEPT.get(this.theme) ?? []) m.dispose(); KEPT.set(this.theme, this.stale); this.stale = []; this.env?.dispose(); this.dome?.dispose(); freeTree(this.group); this.group.removeFromParent(); this.group.clear(); this.near = new Finishes(); this.far = new Finishes(); this.farUnlit = new Batch(); this.ticks = []; this.env = null; this.dome = null; }
}
