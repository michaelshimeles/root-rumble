import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, ConeGeometry, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion,
  RingGeometry, ShaderMaterial, SphereGeometry, TorusGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col, mat } from '../art/palette';
import { clamp, damp, lerp, makeRng, smooth } from '../core/rng';
import { localOn, lot, pace, steady, syncAt, turntable, type Body, type Level } from '../kit';
import type { Character } from '../physics/character';
import type { Collider } from '../physics/collider';
import type { LevelDef } from './types';

/*
 * Sunbeam Scramble. A giant plant saucer inside a greenhouse, ringed by planters, a bench, a potter's wheel and a see-saw.
 * Beams are data (Beam) stepped in onStep; everything that glows is drawn from that data in onFrame.
 */

const RATE = 5.6, SHARE = 0.22, GOLD_X = 3, PAY_EVERY = 0.5, DEW_POINTS = 8;
const FLOOR_Y = -14, VOID = -99;

interface Spot { x: number; z: number; r: number }
const SPOTS: Spot[] = [
  { x: 0, z: 0, r: 2.1 },          // 0 mound top
  { x: -9.9, z: -10.8, r: 2.4 },   // 1 crate
  { x: 1.4, z: -14, r: 2.3 },      // 2 bench (gold)
  { x: 13.2, z: -3, r: 2.4 },      // 3 potter's wheel, off centre so the ride carries you out
  { x: 10.4, z: 10, r: 2.5 },      // 4 seed tray
  { x: 0.5, z: 14.2, r: 2.1 },     // 5 tall pot (gold)
  { x: -14.8, z: 4, r: 2 },        // 6 far end of the see-saw
  { x: 0.4, z: -8.2, r: 2.4 },     // 7..11 on the saucer
  { x: 4.7, z: 6.7, r: 2.4 },
  { x: -7.6, z: 0.2, r: 2.3 },
  { x: 8.2, z: 1.7, r: 2.4 },
  { x: -8.2, z: 7.9, r: 2.4 },
];
const GOLD_SPOTS = [2, 5, 0];
/** straight glides between two points */
const GLIDES: [number, number, number, number][] = [
  [-9.9, -10.8, 1.4, -14], [13.2, -3, 10.4, 10], [-7.5, -3.5, 7.5, 3.5], [5.5, -6.5, -5.5, 6.5], [10.4, 10, 1.2, 7.4], [-8.2, 7.9, -7.6, -2], [-15, 4, -5.4, 4.6],
];
const DEW: [number, number, number?][] = [
  [-16.3, 4], [4.6, 13.6], [6.5, -8, 5], [-4, 8.8, 5], [-12.2, -13.2], [5, -15.7], [-2.7, -15.6], [13.1, 12.3], [7.4, 7.7], [12, -3], [0, 4.3], [-4, -2], [11.2, -7.2], [-6.5, -9], [-11.3, 1.6], [3.5, -2.2],
];
const SHROOMS = [{ x: 6.5, z: -8, land: 2 }, { x: -4, z: 8.8, land: 5 }];
const FANS: [number, number][] = [[-13.2, 13.4], [15.2, -12.2]];

interface Beam {
  gold: boolean; live: boolean; x: number; y: number; z: number; r: number;
  born: number; hot: number; end: number;
  path: ((u: number, o: { x: number; z: number }) => void) | null;
  /** 0 clear, 1 fully under a cloud */
  shade: number; crowd: number;
  field: Float32Array; fx: number; fz: number;
  /** cosmetics */
  k: number; warnK: number;
}

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** World height of the first solid thing under (x, z). Boxes may be tilted, cylinders are upright. */
const _o = new Vector3(), _d = new Vector3();
function topOf(c: Collider, x: number, z: number): number {
  const s = c.shape;
  if (s.type === 'cylinder') return Math.hypot(x - c.pos.x, z - c.pos.z) <= s.r ? c.pos.y + s.hh : VOID;
  if (s.type !== 'box') return VOID;
  _o.set(x - c.pos.x, 40, z - c.pos.z).applyQuaternion(c.inv); _d.set(0, -1, 0).applyQuaternion(c.inv);
  let near = -1e9, far = 1e9;
  for (const [o, d, h] of [[_o.x, _d.x, s.hx], [_o.y, _d.y, s.hy], [_o.z, _d.z, s.hz]]) {
    if (Math.abs(d) < 1e-7) { if (Math.abs(o) > h) return VOID; continue; }
    const a = (-h - o) / d, b = (h - o) / d; near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
  }
  return near > far ? VOID : c.pos.y + 40 - near;
}

const HALF = 19, FINE = 0.25, FN = Math.round((HALF * 2) / FINE), GRID = 0.5, GN = Math.round((HALF * 2) / GRID);
/** Height map for draping light over the scenery, plus a coarse walk grid so bots can find ramps and mushrooms. */
class Ground {
  fine = new Float32Array(FN * FN).fill(VOID);
  nav = new Float32Array(GN * GN).fill(VOID); cost = new Float32Array(GN * GN).fill(1); shroom = new Int8Array(GN * GN).fill(-1); land = new Int8Array(GN * GN).fill(-1);
  constructor(cols: Collider[]) {
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) this.fine[j * FN + i] = this.cast(cols, (i + 0.5) * FINE - HALF, (j + 0.5) * FINE - HALF);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const x = (i + 0.5) * GRID - HALF, z = (j + 0.5) * GRID - HALF, k = j * GN + i; this.nav[k] = this.cast(cols, x, z);
      SHROOMS.forEach((m, n) => { if (Math.hypot(x - m.x, z - m.z) < 1.9) this.shroom[k] = n; const s = SPOTS[m.land]; if (Math.abs(x - s.x) < 1 && Math.abs(z - s.z) < 1) this.land[k] = n; });
    }
    // stay off ledges and out of corners
    for (let k = 0; k < GN * GN; k++) for (const [, d] of NB) { const h = this.nav[k + d] ?? VOID; if (h === VOID) this.cost[k] = 4; else if (Math.abs(h - this.nav[k]) > 0.5) this.cost[k] = Math.max(this.cost[k], 1.8); }
  }
  private cast(cols: Collider[], x: number, z: number) {
    let h = VOID; for (const c of cols) if (x > c.min.x && x < c.max.x && z > c.min.z && z < c.max.z) h = Math.max(h, topOf(c, x, z)); return h;
  }
  at(x: number, z: number) {
    const i = Math.floor((x + HALF) / FINE), j = Math.floor((z + HALF) / FINE); return i < 0 || j < 0 || i >= FN || j >= FN ? VOID : this.fine[j * FN + i];
  }
  cell(x: number, z: number) { return clamp(Math.floor((z + HALF) / GRID), 1, GN - 2) * GN + clamp(Math.floor((x + HALF) / GRID), 1, GN - 2); }
  cx(k: number) { return ((k % GN) + 0.5) * GRID - HALF; }
  cz(k: number) { return (Math.floor(k / GN) + 0.5) * GRID - HALF; }
  /** Can a rootling walk from cell a to its neighbour b? Any drop is fine. */
  private ok(a: number, b: number, diag: boolean) { const h = this.nav[b]; return h > VOID && h - this.nav[a] < (diag ? 0.5 : 0.36); }
  /** Walking distance from everywhere to (x, z), in metres or so. Every step costs at least one bucket, so buckets settle in order. */
  flood(x: number, z: number, out: Float32Array) {
    const s = this.cell(x, z), buckets: number[][] = [[s]], { nav, cost, land, shroom } = this; out.fill(1e9); out[s] = 0;
    const relax = (a: number, v: number) => { if (v < out[a] - 1e-3) { out[a] = v; (buckets[Math.floor(v / GRID)] ??= []).push(a); } };
    for (let n = 0; n < buckets.length; n++) for (const b of buckets[n] ?? []) {
      const db = out[b]; if (db < n * GRID - 1e-4) continue;
      if (land[b] >= 0) for (let k = 0; k < GN * GN; k++) if (shroom[k] === land[b]) relax(k, db + 8);
      for (let i = 0; i < 8; i++) {
        const a = b + STEP_TO[i], u = a % GN; if (u < 1 || u > GN - 2 || a < GN || a >= GN * (GN - 1) || nav[a] === VOID || !this.ok(a, b, i > 3)) continue;
        relax(a, db + (i > 3 ? 1.414 : 1) * GRID * cost[a]);
      }
    }
  }
  private clear(x0: number, z0: number, x1: number, z1: number) {
    const l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 0.4); let h = this.nav[this.cell(x0, z0)];
    for (let i = 1; i <= n; i++) {
      const k = this.cell(lerp(x0, x1, i / n), lerp(z0, z1, i / n)), v = this.nav[k];
      if (v === VOID || this.shroom[k] >= 0 || v - h > 0.34 || (this.cost[k] === 4 && i > 2 && i < n - 1)) return false; h = v;
    }
    return true;
  }
  /** Next point to run at from (x, z) down a flood field. */
  toward(x: number, z: number, field: Float32Array, out: Vector3): boolean {
    let k = this.cell(x, z), best = -1; if (this.nav[k] === VOID || field[k] > 1e8) return false;
    for (let n = 0; n < 70; n++) {
      let to = k; for (const [len, d] of NB) if (field[k + d] < field[to] && this.ok(k, k + d, len > 1)) to = k + d;
      if (to === k) break; k = to;
      if (this.shroom[k] >= 0) { const m = SHROOMS[this.shroom[k]]; if (best < 0 || Math.hypot(this.cx(best) - x, this.cz(best) - z) < 2.5) { out.set(m.x, 0, m.z); return true; } break; }
      if (this.clear(x, z, this.cx(k), this.cz(k))) best = k; else if (best >= 0 && n > 24) break; else if (best < 0) best = k;
    }
    if (best < 0) return false; out.set(this.cx(best), this.nav[best], this.cz(best)); return true;
  }
}
const STEP_TO = [1, -1, GN, -GN, GN + 1, GN - 1, -GN + 1, -GN - 1];
const NB: [number, number][] = [[1, 1], [1, -1], [1, GN], [1, -GN], [1.414, GN + 1], [1.414, GN - 1], [1.414, -GN + 1], [1.414, -GN - 1]];

// ---------------------------------------------------------------- light materials
const SLANT = new Vector2(0.2, 0.15), SHAFT_H = 26, CLOUD_Y = 12.5;
const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const premult = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;
const discMat = (gold: boolean) => new ShaderMaterial({
  ...premult, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  uniforms: { uC: { value: new Color(gold ? '#ff9d0a' : '#ffd94a') }, uT: { value: 0 }, uK: { value: 0 }, uWarn: { value: 0 }, uArc: { value: 0 }, uShade: { value: 0 }, uN: { value: gold ? 8 : 12 }, uRim: { value: new Color(gold ? '#ff3d00' : '#ff9410') } },
  vertexShader: 'attribute float aOn; varying vec2 vP; varying float vOn; void main(){ vP = uv; vOn = aOn; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform vec3 uC, uRim; uniform float uT, uK, uWarn, uArc, uShade, uN; varying vec2 vP; varying float vOn;
    void main(){
      float r = vP.x, a = vP.y * 6.2831853;
      float inside = 1. - smoothstep(.86, .88, r), edge = smoothstep(.86, .88, r) * (1. - smoothstep(.975, 1., r)), arc = step(vP.y, uArc);
      float rays = smoothstep(.35, .65, .5 + .5 * sin(a * uN + uT * 1.6)) * smoothstep(.12, .3, r);
      float rings = smoothstep(.8, 1., fract(r * 2. + uT * mix(-.5, 1.1, uWarn)));
      float hot = mix(.34, .62, rays) + .25 * rings + .5 * (1. - smoothstep(0., .22, r)), wait = .08 + .4 * rings;
      vec3 rim = mix(mix(uRim, vec3(1., .97, .8), .25 * rings), vec3(.3, .45, .75), uShade * .8), c = mix(uC, vec3(.4, .55, .82), uShade * .9);
      float g = mix(hot, wait, uWarn) * (1. - .6 * uShade) * inside, e = edge * mix(.22, 1., arc) * (1. - .5 * uShade);
      float k = uK * vOn; gl_FragColor = vec4((c * g + rim * e) * k, clamp(g * .75 + e, 0., 1.) * k); ${TAIL} }`,
});
const shaftMat = (gold: boolean) => new ShaderMaterial({
  ...premult, side: DoubleSide,
  uniforms: { uC: { value: new Color(gold ? '#ff8a08' : '#ffd050') }, uT: { value: 0 }, uK: { value: 0 }, uWarn: { value: 0 }, uShade: { value: 0 }, uCut: { value: 0.5 }, uSlant: { value: SLANT } },
  vertexShader: `uniform vec2 uSlant; uniform float uWarn; attribute float aCore; varying vec3 vN, vW; varying float vY, vA;
    void main(){ vY = position.y; vA = uv.x * 6.2831853 + aCore * 2.; vec3 p = position; p.xz *= mix(1., .55, aCore) * mix(1., .28, uWarn); vec4 w = modelMatrix * vec4(p, 1.); w.xz += uSlant * position.y * ${SHAFT_H.toFixed(1)}; vW = w.xyz; vN = vec3(normal.x, 0., normal.z); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 uC; uniform float uT, uK, uShade, uCut; varying vec3 vN, vW; varying float vY, vA;
    void main(){
      vec2 v = normalize(cameraPosition.xz - vW.xz); float side = pow(abs(dot(normalize(vN.xz), v)), 1.7);
      float streak = .72 + .28 * sin(vA * 8. + sin(vA * 3. + uT * .35) * 2.2 + uT * .4);
      float lift = mix(.32, 1., smoothstep(.02, .13, vY)) * (1. - .55 * smoothstep(.12, .45, vY)) * (1. - smoothstep(.45, 1., vY));
      float cut = mix(1., .08, uShade * (1. - smoothstep(uCut - .02, uCut + .05, vY)));
      float k = side * streak * lift * cut * uK * smoothstep(1.5, 7., distance(cameraPosition, vW)); gl_FragColor = vec4(uC * k * .09, k * .12); ${TAIL} }`,
});
const cloudShadowMat = () => new ShaderMaterial({
  ...premult, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms: { uK: { value: 0 }, uT: { value: 0 } },
  vertexShader: 'attribute float aOn; varying vec2 vP; varying float vOn; void main(){ vP = uv; vOn = aOn; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform float uK, uT; varying vec2 vP; varying float vOn;
    void main(){ float a = vP.y * 6.2831853, r = vP.x + .06 * sin(a * 5. + uT * .3) + .04 * sin(a * 3. - uT * .2);
      float k = .52 * (1. - smoothstep(.6, .97, r)) * uK * vOn; gl_FragColor = vec4(vec3(.02, .035, .09) * k, k); ${TAIL} }`,
});

/** A disc of light (or shade) that drapes itself over steps, ramps and planters. */
class Drape {
  mesh: Mesh; private pos: BufferAttribute; private on: BufferAttribute; private lx = 1e9; private lz = 1e9;
  constructor(b: Level, public m: ShaderMaterial, private rings: number, private segs: number, order: number) {
    const g = new BufferGeometry(), n = (rings + 1) * (segs + 1), uv = new Float32Array(n * 2), ix: number[] = [];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) { const k = i * (segs + 1) + j; uv[k * 2] = i / rings; uv[k * 2 + 1] = j / segs; if (i < rings && j < segs) ix.push(k, k + 1, k + segs + 1, k + 1, k + segs + 2, k + segs + 1); }
    g.setAttribute('position', (this.pos = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute)); g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('aOn', (this.on = new BufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage) as BufferAttribute)); g.setIndex(ix);
    this.mesh = new Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.userData.keep = true; m.side = DoubleSide; b.group.add(this.mesh);
  }
  lay(x: number, z: number, r: number, h: (x: number, z: number) => number, moving: boolean) {
    if (!moving && x === this.lx && z === this.lz) return; this.lx = x; this.lz = z; const mid = Math.max(h(x, z), -1);
    for (let i = 0, k = 0; i <= this.rings; i++) for (let j = 0; j <= this.segs; j++, k++) {
      const a = (j / this.segs) * Math.PI * 2, q = (i / this.rings) * r, px = x + Math.sin(a) * q, pz = z + Math.cos(a) * q, y = h(px, pz);
      this.pos.setXYZ(k, px, (y === VOID ? mid : y) + 0.06, pz); this.on.setX(k, y === VOID ? 0 : 1);
    }
    this.pos.needsUpdate = this.on.needsUpdate = true;
  }
}

const level: LevelDef = {
  id: 'sunbeam', name: 'Sunbeam Scramble', tagline: 'Photosynthesis is a contact sport.', hint: 'Stand in the sun to soak up points. Shove everyone else into the shade!',
  kind: 'points', duration: 75, theme: 'sunny',
  build(b) {
    b.killY = -7;
    const sawTilt = buildArena(b);
    const ground = new Ground(b.world.colliders.filter((c) => !c.sensor && c.tag !== 'bouncer'));
    const saw = sawTilt.body;
    const heightAt = (x: number, z: number) => {
      const dx = x - saw.pos.x, a = sawTilt.angle(); if (Math.abs(z - saw.pos.z) < 1.5 && Math.abs(dx) < 5 * Math.cos(a)) { const y = saw.pos.y + dx * Math.tan(a); if (dx < -0.6 || y > 0) return y; }
      return ground.at(x, z);
    };
    placeSpawns(b, ground);

    // ------------------------------------------------------------ rules
    const mkBeam = (gold: boolean): Beam => ({ gold, live: false, x: 0, y: 0, z: 0, r: 2.3, born: 0, hot: 1e9, end: 1e9, path: null, shade: 0, crowd: 0, field: new Float32Array(GN * GN), fx: 1e9, fz: 1e9, k: 0, warnK: 1 });
    const beams = [...Array.from({ length: 6 }, () => mkBeam(false)), mkBeam(true)], gold = beams[6];
    // one random stream per kind of event, by number, so nothing anybody does shifts them
    const enum Lot { Beam = 1, Dew, Cloud, Gust }
    const { rng } = b, heat = pace(b); let beamNo = 0, dewNo = 0; let newest = beams[0], playAt = -1, nextBeam = 0, lastSpot = -1; const pt = { x: 0, z: 0 };
    const goldAt = [13 + rng.range(-2, 2), 30 + rng.range(-2, 2), 47 + rng.range(-2, 2), 62 + rng.range(-1.5, 1.5)], goldOrder = rng.shuffle(GOLD_SPOTS); let golds = 0;
    const aim = (m: Beam) => { if (Math.hypot(m.x - m.fx, m.z - m.fz) > 2) { m.fx = m.x; m.fz = m.z; ground.flood(m.x, m.z, m.field); } };
    const light = (m: Beam, x: number, z: number, r: number, t: number, warn: number, life: number, path: Beam['path'] = null) => {
      m.live = true; m.x = x; m.z = z; m.r = r; m.y = heightAt(x, z); m.born = t; m.hot = t + warn; m.end = m.hot + life; m.path = path; m.shade = 0; m.crowd = 0; m.fx = 1e9; aim(m); newest = m;
    };
    const free = (x: number, z: number, d = 5.6) => beams.every((m) => !m.live || Math.hypot(m.x - x, m.z - z) > d);
    const addBeam = (t: number, warn: number, life: number, still: boolean): boolean => {
      const m = beams.find((k) => !k.live && !k.gold); if (!m) return false; const rng = lot(b, Lot.Beam, beamNo++);
      if (!still && rng.chance(0.42)) for (let tries = 0; tries < 6; tries++) {
        if (rng.chance(0.5)) { // round the saucer
          const a0 = rng.range(0, 6.283), da = rng.pick([-1, 1]) * rng.range(1.1, 1.5), R = 8.3, x = Math.sin(a0) * R, z = Math.cos(a0) * R;
          if (free(x, z)) { light(m, x, z, 2.3, t, warn, life + 1.2, (u, o) => { o.x = Math.sin(a0 + da * u) * R; o.z = Math.cos(a0 + da * u) * R; }); return true; }
        } else {
          const g = rng.pick(GLIDES), f = rng.chance(0.5), [ax, az, bx, bz] = f ? g : [g[2], g[3], g[0], g[1]];
          if (free(ax, az) && free(bx, bz, 4)) { light(m, ax, az, 2.3, t, warn, life + 1.2, (u, o) => { o.x = lerp(ax, bx, u); o.z = lerp(az, bz, u); }); return true; }
        }
      }
      const open = SPOTS.map((_, i) => i).filter((i) => i !== lastSpot && free(SPOTS[i].x, SPOTS[i].z) && !(still && (i === 5 || i === 6 || i === 2)));
      const i = open.length ? rng.pick(open) : (lastSpot + 5) % SPOTS.length; lastSpot = i; light(m, SPOTS[i].x, SPOTS[i].z, SPOTS[i].r, t, warn, life); return true;
    };
    // four beams wait in telegraph state during the countdown so everybody can pick one
    for (let i = 0; i < 4; i++) addBeam(0, 1e6, 0, true);

    const clouds = [0, 1].map((i) => ({ x: 99, z: 99, r: 4.8, dx: 1, dz: 0, start: 5 + i * 9, t: -1, fade: 0, no: i }));
    const cloudBodies = clouds.map((_, i) => buildCloud(b, i));
    const dews = DEW.map(([x, z, y]) => ({ x, z, air: y, up: false, at: 0, /** when that last changed here */ since: -9 })); let dewNext = 1.5;
    const gust = { no: 0, fan: 0, dx: 1, dz: 0, start: 6.5, phase: 'idle' as 'idle' | 'spin' | 'blow', force: 0, yaw: [2.4, -0.9], turn: [2.4, -0.9] };
    const fans = FANS.map(([x, z]) => buildFan(b, x, z)), rot = new Quaternion(), UP = new Vector3(0, 1, 0), cp = new Vector3();
    const soak = new Map<number, { pot: number; wait: number; rate: number; gold: boolean; glow: number }>();
    const soakOf = (c: Character) => { let s = soak.get(c.id); if (!s) soak.set(c.id, (s = { pot: 0, wait: hash(c.id) * PAY_EVERY, rate: 0, gold: false, glow: 0 })); return s; };
    const inside = (c: Character, m: Beam) => Math.hypot(c.pos.x - m.x, c.pos.z - m.z) < m.r + 0.1 && c.pos.y > m.y - 1.3;
    const shining = (m: Beam, t: number) => m.live && t >= m.hot && t < m.end && m.shade < 0.5;

    b.onStep((t, dt) => {
      const chars = b.world.characters, playing = b.phase === 'play', few = clamp(0.2 + chars.length / 30, 0.5, 1);
      if (playing && playAt < 0) { // kickoff: light the waiting beams, staggered so they do not all die together
        playAt = t; nextBeam = t + 1.6; let i = 0; for (const m of beams) if (m.live) { m.born = t - 1; m.hot = t + 0.25; m.end = t + (5 + 1.7 * i++) * few; }
      }
      const pt0 = t - playAt;
      if (playing) {
        if (t >= nextBeam) nextBeam = t + (addBeam(t, 1.5, lot(b, Lot.Beam, 5000 + beamNo).range(6, 8.5) * few, false) ? lerp(2.6, 2.0, heat()) : 0.2);
        if (golds < goldAt.length && pt0 >= goldAt[golds]) {
          const s = SPOTS[goldOrder[golds % goldOrder.length]]; golds++;
          for (const m of beams) if (m.live && !m.gold && Math.hypot(m.x - s.x, m.z - s.z) < 5) m.end = Math.min(m.end, t + 0.4);
          light(gold, s.x, s.z, 2.2, t, 2, 6.5); b.world.emit('score', null, 3, { x: s.x, y: gold.y + 2, z: s.z });
        }
      }
      for (const m of beams) {
        if (!m.live) continue; if (t > m.end + 0.5) { m.live = false; continue; }
        if (m.path && t > m.hot) { m.path(smooth((t - m.hot) / (m.end - m.hot)), pt); m.x = pt.x; m.z = pt.z; if (t < m.end - 0.8) aim(m); }
        m.y = Math.max(-1, heightAt(m.x, m.z)); m.crowd = 0; let s = 0;
        if (!m.gold) for (const k of clouds) if (k.t >= 0 && Math.hypot(k.x - m.x, k.z - m.z) < k.r * 0.85) s = 1;
        m.shade = s ? Math.min(1, m.shade + dt * 4) : Math.max(0, m.shade - dt * 3);
        if (m === gold && t >= m.hot && t - dt < m.hot) b.world.emit('score', null, 3, { x: m.x, y: m.y + 1, z: m.z });
        for (const c of chars) if (c.active && inside(c, m)) m.crowd++;
      }
      // soaking
      if (playing) for (const c of chars) {
        const s = soakOf(c); s.rate = 0; s.gold = false; s.wait += dt; if (!c.active) continue;
        for (const m of beams) if (shining(m, t) && inside(c, m)) { const r = (RATE * lerp(0.6, 1, few) * (m.gold ? GOLD_X : 1)) / (1 + SHARE * (m.crowd - 1)); if (r > s.rate) { s.rate = r; s.gold = m.gold; } }
        s.pot += s.rate * dt;
        if (s.wait >= PAY_EVERY && s.pot >= 1) { const n = Math.floor(s.pot); s.pot -= n; s.wait = 0; if (!net.client) b.addScore(c, n); b.world.emit('score', c, n); }
      } else for (const s of soak.values()) s.rate = 0;

      // dew
      if (playing && t > dewNext) { dewNext = t + 2.2; const next = lot(b, Lot.Dew, dewNo++).shuffle(dews).find((d) => !d.up && t > d.at); if (next && dews.filter((d) => d.up).length < 6) { next.up = true; next.since = t; } }
      if (playing) for (const d of dews) if (d.up) {
        const y = d.air ?? heightAt(d.x, d.z) + 0.8;
        for (const c of chars) if (c.active && Math.hypot(c.pos.x - d.x, c.pos.z - d.z) < 1.15 && Math.abs(c.pos.y + 0.7 - y) < 1.3) {
          d.up = false; d.at = t + 6; d.since = t; soakOf(c).pot += DEW_POINTS; b.world.emit('splash', null, 0.5, { x: d.x, y, z: d.z }); break; // paid with the next tick
        }
      }

      // clouds
      clouds.forEach((k, i) => {
        if (playing && k.t < 0 && pt0 > k.start) { const rng = lot(b, Lot.Cloud, k.no), a = rng.range(0, 6.283), off = rng.range(-7, 7); k.dx = Math.sin(a); k.dz = Math.cos(a); k.x = -k.dx * 25 + k.dz * off; k.z = -k.dz * 25 - k.dx * off; k.t = 0; }
        if (k.t >= 0) { k.t += dt; k.x += k.dx * 4.3 * dt; k.z += k.dz * 4.3 * dt; k.fade = smooth(k.t / 1.5) * smooth((11.6 - k.t) / 1.5); if (k.t > 11.6) { k.t = -1; k.start = pt0 + lot(b, Lot.Cloud, 5000 + k.no).range(2, 6); k.no += 2; k.x = 99; k.fade = 0; } }
        cloudBodies[i].move(cp.set(k.x + SLANT.x * CLOUD_Y, CLOUD_Y + Math.sin(t * 0.8 + i) * 0.25, k.z + SLANT.y * CLOUD_Y), cloudBodies[i].quat, dt);
      });

      // fans: aim at the busiest beam, spin up, blow
      if (playing && gust.phase === 'idle' && pt0 > gust.start) {
        gust.no++; gust.fan ^= 1; const [fx, fz] = FANS[gust.fan], busy = beams.filter((m) => m.live && t < m.end - 1.5).sort((p, q) => q.crowd - p.crowd)[0] ?? { x: 0, z: 0 };
        const l = Math.hypot(busy.x - fx, busy.z - fz); gust.dx = (busy.x - fx) / l; gust.dz = (busy.z - fz) / l; gust.yaw[gust.fan] = Math.atan2(-gust.dx, -gust.dz); gust.phase = 'spin'; gust.start = pt0 + 1.5;
      } else if (gust.phase === 'spin' && pt0 > gust.start) { gust.phase = 'blow'; gust.start = pt0 + 2.2; const [fx, fz] = FANS[gust.fan]; b.world.emit('fire', null, 0.6, { x: fx, y: 3, z: fz }); }
      else if (gust.phase === 'blow' && pt0 > gust.start) { gust.phase = 'idle'; gust.start = pt0 + lerp(5.5, 3.5, heat()) + lot(b, Lot.Gust, gust.no).range(0, 1.5); }
      gust.force = damp(gust.force, playing && gust.phase === 'blow' ? 1 : 0, 7, dt);
      if (gust.force > 0.1 && playing) {
        const [fx, fz] = FANS[gust.fan];
        for (const c of chars) {
          if (!c.active || c.remote) continue; const rx = c.pos.x - fx, rz = c.pos.z - fz, along = rx * gust.dx + rz * gust.dz, across = Math.abs(rx * gust.dz - rz * gust.dx);
          if (along < 0 || along > 34 || across > 2.7 || c.pos.y > 9) continue;
          // idlers drift at ~4.8 m/s, runners still make headway, planted roots hold
          const a = (c.grounded ? 40 : 11) * gust.force; c.push(gust.dx * a, 0, gust.dz * a, dt);
        }
      }
      fans.forEach((f, i) => { let d = gust.yaw[i] - gust.turn[i]; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; gust.turn[i] += clamp(d, -2.4 * dt, 2.4 * dt); f.head.move(f.head.pos, rot.setFromAxisAngle(UP, gust.turn[i]), dt); });
    });

    // online: dew and the fans' choice of beam follow the players. The fans spin up for 1.5 s, long enough to hear where the server points them.
    let met = false; const net = syncAt(b, () => [gust.no, ...gust.yaw, ...dews.map((d) => (d.up ? -1 : d.at))], ([no, y0, y1, ...drops], ago) => {
      if (no === gust.no) { gust.yaw = [y0, y1]; gust.dx = -Math.sin(gust.yaw[gust.fan]); gust.dz = -Math.cos(gust.yaw[gust.fan]); if (!met) gust.turn = [y0, y1]; met = true; }
      dews.forEach((d, i) => { const v = drops[i]; if (b.t - d.since < ago / 60 + 0.4) return; d.up = v < 0; if (!d.up) d.at = v; }); // younger changes may be news to the server
    });

    // ------------------------------------------------------------ what bots want
    const goals = (c: Character): Vector3[] => {
      const t = b.t, here = ground.cell(c.pos.x, c.pos.z), opts: { m: Beam; v: number; at: Vector3 }[] = []; let cur: Beam | null = null;
      for (const m of beams) {
        if (!m.live || (b.phase === 'play' && t > m.end - 0.5)) continue;
        const inM = inside(c, m), walk = m.field[here], eta = inM ? 0 : (walk < 1e8 ? walk : 14) / 7, rem = Math.min(m.end - Math.max(t + eta, m.hot), 5);
        if (rem < 0.5) continue; if (inM && t >= m.hot && m.shade < 0.5) cur = m;
        const a = hash(c.id * 7.3 + m.born) * 6.283, q = m.r * 0.62 * Math.sqrt(hash(c.id * 3.1 + m.born * 1.7));
        const at = new Vector3(m.x + Math.sin(a) * q, m.y, m.z + Math.cos(a) * q);
        if (m.path && t > m.hot - 0.5) { m.path(smooth((t + 0.5 - m.hot) / (m.end - m.hot)), pt); at.x += pt.x - m.x; at.z += pt.z - m.z; }
        const v = ((m.gold ? GOLD_X : 1) * rem * (m.shade > 0.5 ? 0.35 : 1)) / (1 + SHARE * Math.max(0, m.crowd - (inM ? 1 : 0))) - eta * 0.9 + hash(c.id * 1.9 + m.born * 5.1) * 1.6 + (inM ? 1.4 : 0);
        opts.push({ m, v, at });
      }
      opts.sort((p, q) => q.v - p.v); const out: Vector3[] = [], w = new Vector3();
      for (const o of opts.slice(0, cur ? 1 : 2)) {
        const direct = inside(c, o.m) || (!c.grounded && c.pos.y > o.m.y - 0.5);
        if (!direct && Math.hypot(o.at.x - c.pos.x, o.at.z - c.pos.z) > 1 && ground.toward(c.pos.x, c.pos.z, o.m.field, w)) { if (Math.hypot(w.x - o.m.x, w.z - o.m.z) > 1.2) o.at.copy(w); }
        out.push(o.at); if (o.m === cur) break;
      }
      if (!cur) for (const d of dews) if (d.up && !d.air && Math.hypot(d.x - c.pos.x, d.z - c.pos.z) < 5 && Math.abs(heightAt(d.x, d.z) - c.pos.y) < 0.7) out.push(new Vector3(d.x, heightAt(d.x, d.z), d.z));
      return out;
    };
    b.arena = { center: new Vector3(0, 0, 0), radius: 16, goals };

    b.flyover.push(
      { from: [19, 13, 17], look: [2, 1, 0] }, { from: [4, 10, 20], look: [0, 3, 2] }, { from: [-16, 8, 14], look: [-6, 1, -2] },
      { from: [-17, 8, -3], look: [0, 3, -8] }, { from: [-3, 13, 15], look: [0, 1, -4] },
    );
    dress(b);
    buildLight(b, beams, clouds, dews, gust, fans, soakOf, heightAt, () => (gold.live ? gold : newest));
  },
};
export default level;

// ================================================================ scenery
type V3 = [number, number, number];
/** Visual only mesh on a body; plain meshes with a shared material are merged by the level afterwards. */
function put(n: Body, g: BufferGeometry, m: string | Material, p: V3, s: number | V3 = 1, r: V3 = [0, 0, 0], shadow = true): Mesh {
  const o = new Mesh(g, typeof m === 'string' ? mat(m) : m); o.position.set(...p); o.rotation.set(...r); if (typeof s === 'number') o.scale.setScalar(s); else o.scale.set(...s);
  o.castShadow = shadow; o.receiveShadow = true; n.node.add(o); return o;
}
const lathe = (pts: [number, number][], seg = 40) => new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg);
/** Upturned flower pot profile, y = 0 at the top face. */
const upturned = (r: number, h: number, flare = 0.09, seg = 36) => { const R = r + h * flare; return lathe([[0, 0], [r - 0.12, 0], [r, -0.12], [R, -h * 0.78], [R + 0.35, -h * 0.78], [R + 0.45, -h], [R, -h]].reverse() as [number, number][], seg); };

const GRASS = '#549d30', WOOD = '#b5773e';
function buildArena(b: Level): { body: Body; angle: () => number } {
  const R = b.root, rng = makeRng(77);
  // the saucer
  b.cyl(12.5, 1.2, { y: -0.6, color: GRASS });
  put(R, lathe([[0, -1.9], [11.6, -1.9], [12.7, -1.2], [13.05, -0.5], [13.05, -0.12], [12.85, -0.04], [12.45, -0.04]], 56), 'terracotta', [0, 0, 0]);
  put(R, upturned(6.5, -FLOOR_Y - 1.9, 0.22), 'clay', [0, -1.9, 0], 1, [0, 0, 0], false);
  // stepping stones on the running lane, clover elsewhere
  const slab = new CylinderGeometry(1, 1.06, 0.08, 9), flat = new CylinderGeometry(1, 1, 0.03, 18);
  for (let i = 0; i < 15; i++) { const a = (i / 15) * 6.283 + rng.range(-0.08, 0.08), q = 8.7 + rng.range(-0.7, 0.7); put(R, slab, i % 3 ? '#cdb98e' : '#b8a478', [Math.sin(a) * q, 0.0, Math.cos(a) * q], [rng.range(0.55, 0.95), 1, rng.range(0.55, 0.85)], [0, rng.range(0, 3), 0], false); }
  for (let i = 0; i < 26; i++) { const a = rng.range(0, 6.283), q = rng.range(5.6, 11.6); put(R, flat, i % 2 ? '#62ab34' : '#458a26', [Math.sin(a) * q, 0.002 + i * 0.0006, Math.cos(a) * q], [rng.range(0.6, 1.8), 1, rng.range(0.6, 1.6)], [0, a, 0], false); }

  // mound
  const tiers: [number, number, string][] = [[5, 0.9, '#3c8430'], [3.6, 1.8, '#52992f'], [2.3, 2.7, '#74b93a']];
  for (const [r, h, c] of tiers) { b.cyl(r, h, { y: h / 2, color: 'soil', shadow: true }); put(R, new CylinderGeometry(r + 0.1, r + 0.02, 0.26, 40), c, [0, h - 0.11, 0]); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283, s = Math.sin(a), c = Math.cos(a); plank(b, [s * 8.1, 0, c * 8.1], [s * 2.05, 2.72, c * 2.05], 2.5); }

  // crate of moss (NW) with its ramp, and the ramp on to the bench
  planter(b, -9.75, -10.75, 6.5, 6.5, 2.1, 3.2, WOOD, '#458a26');
  plank(b, [-10.3, 0, -1.6], [-10.3, 2.12, -7.6], 2.9);
  plank(b, [-7.9, 2.1, -12.8], [-3.2, 4.22, -12.8], 2.5);
  put(R, upturned(3.6, 11, 0.1), 'terracotta', [-10.4, -1.1, -11.4], 1, [0, 0, 0], false);
  // bench (N)
  b.box(9, 0.5, 5, { x: 1, y: 3.95, z: -14, color: WOOD, round: 0.12 });
  for (let i = 0; i < 5; i++) put(R, new BoxGeometry(8.8, 0.05, 0.86), i % 2 ? '#bd7f45' : '#b0743c', [1, 4.2, -16 + i], 1, [0, 0, 0], false);
  for (const x of [-3, 5]) for (const z of [-16, -12.1]) put(R, new BoxGeometry(0.5, 18, 0.5), 'pine', [x, -5.2, z], 1, [0, 0, 0], z > -13);
  put(R, new BoxGeometry(8.4, 0.5, 0.25), 'pine', [1, 3.3, -11.75]);
  // seed tray (SE) with two ramps
  planter(b, 10.2, 10, 7, 6, 1.5, 2.4, 'pine', 'soil');
  plank(b, [2.4, 0, 10.5], [6.9, 1.52, 10.5], 2.8); plank(b, [11.6, 0, 2.5], [11.6, 1.52, 7.2], 2.8);
  put(R, upturned(3.4, 11.6, 0.1), 'clay', [10.8, -0.9, 10.6], 1, [0, 0, 0], false);
  // pots as giant stairs to the tallest one (S)
  b.cyl(2.8, 6, { x: 0.5, y: 1.5, z: 14.2, hidden: true }); put(R, upturned(2.82, 18, 0.07), 'terracotta', [0.5, 4.5, 14.2]);
  b.cyl(1.5, 4.5, { x: 4.6, y: 0.75, z: 13.6, hidden: true }); put(R, upturned(1.52, 16, 0.06), 'clay', [4.6, 3, 13.6]);
  put(R, new TorusGeometry(2.2, 0.07, 6, 36), 'cream', [0.5, 4.5, 14.2], 1, [Math.PI / 2, 0, 0], false);

  // potter's wheel
  turntable(b, { at: [12, 0.12, -3], r: 4, h: 0.8, color: 'cream', speedAt: (_t, h) => 0.38 + h * 0.3 });
  put(R, new CylinderGeometry(1, 2.4, 13.4, 20), 'slate', [12, FLOOR_Y + 6.7, -3], 1, [0, 0, 0], false);

  // mushrooms: the dome bounces from any side, so running into one is enough
  for (const [i, m] of SHROOMS.entries()) {
    const body = b.body(m.x, 0, m.z), RR = 2.6, top = 1; let sq = 0;
    const { collider } = body.sphere(RR, { y: top - RR, hidden: true, surface: { bounce: i ? 18.5 : 18 }, tag: 'bouncer' });
    collider!.onTouch = (_c, n) => { if (n.y > 0.5) sq = 1; };
    const th = Math.acos((RR - 0.8) / RR); put(body, new SphereGeometry(RR, 36, 10, 0, Math.PI * 2, 0, th), i ? 'carrot' : 'tomato', [0, top - RR + 0.03, 0]);
    put(body, new TorusGeometry(Math.sin(th) * RR - 0.05, 0.13, 8, 36), 'cream', [0, 0.22, 0], 1, [Math.PI / 2, 0, 0]); put(body, new CylinderGeometry(1.35, 1.5, 0.3, 24), 'cream', [0, 0.1, 0]);
    for (let k = 0; k < 9; k++) { const a = k * 2.4, e = k === 0 ? 0 : 0.2 + (k % 3) * 0.17; const y = Math.cos(e) * RR, h = Math.sin(e) * RR; put(body, new SphereGeometry(1, 10, 6), 'cream', [Math.sin(a) * h, top - RR + y + 0.01, Math.cos(a) * h], [0.3 - (k % 3) * 0.05, 0.07, 0.3 - (k % 3) * 0.05], [Math.cos(a) * e, 0, -Math.sin(a) * e], false); }
    b.onFrame((_t, dt) => { sq = Math.max(0, sq - dt * 2.6); const k = 1 - Math.sin(sq * 13) * sq * 0.4; body.node.scale.set(1 + (1 - k) * 0.35, k, 1 + (1 - k) * 0.35); });
  }

  // see-saw over the edge: rests with its near end on the saucer, tips when somebody walks out
  const rest = 0.215, saw = b.body(-12, 1.1, 4); let a = rest, w = 0; const q = new Quaternion(), Z = new Vector3(0, 0, 1);
  const { collider } = saw.box(10, 0.36, 3, { y: -0.18, color: 'mustard', tag: 'seesaw' });
  for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) put(saw, new BoxGeometry(0.34, 0.05, 2.9), 'gingham', [x, 0.01, 0], 1, [0, 0, 0], false);
  put(R, new CylinderGeometry(0.62, 0.62, 3.6, 18), 'bark', [-12, 0.12, 4], 1, [Math.PI / 2, 0, 0]); put(R, new CylinderGeometry(0.9, 1.6, 14, 16), 'bark', [-12.4, -7.3, 4], 1, [0, 0, 0], false);
  // angle about +z: positive lifts +x, so the resting pose is negative
  a = -rest; saw.teleport(saw.pos, q.setFromAxisAngle(Z, a));
  b.onStep((_t, dt) => {
    let m = 0; for (const c of b.world.characters) if (c.active && c.ground === collider) m -= c.pos.x - saw.pos.x;
    w += (clamp(m, -14, 14) * 0.2 - (a + rest) * 1.6 - w * 1.9) * dt; a += w * dt; if (a < -rest) { a = -rest; w = Math.max(0, w); } else if (a > 0.27) { a = 0.27; w = Math.min(0, w); }
    // tan(a) is measured along +x, matching heightAt
    saw.move(saw.pos, q.setFromAxisAngle(Z, a), dt);
  });
  steady(b, 1, rest + 0.1, () => a, (_i, d) => { a += d; }, () => localOn(b, collider));
  return { body: saw, angle: () => a };
}

/** Plank ramp with grip battens. */
function plank(b: Level, p: V3, q: V3, w: number) {
  b.ramp(p, q, w, { h: 0.34, color: WOOD, round: 0.08 });
  const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], n = Math.round(Math.hypot(dx, dz) / 0.95), yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  const g = new BoxGeometry(w * 0.92, 0.07, 0.16); g.rotateX(pitch); g.rotateY(yaw);
  for (let i = 1; i < n; i++) put(b.root, g, '#6e4524', [lerp(p[0], q[0], i / n), lerp(p[1], q[1], i / n) + 0.02, lerp(p[2], q[2], i / n)], 1, [0, 0, 0], false);
}
/** Raised bed: solid box, planks round the rim, a bed of soil or moss on top. */
function planter(b: Level, x: number, z: number, w: number, d: number, top: number, h: number, wood: string, bed: string) {
  b.box(w, h, d, { x, y: top - h / 2, z, color: wood, round: 0.14 });
  put(b.root, new BoxGeometry(w - 0.9, 0.06, d - 0.9), bed, [x, top, z], 1, [0, 0, 0], false);
  for (let i = 1; i < 4; i++) { const y = top - (h * i) / 4; for (const s of [-1, 1]) { put(b.root, new BoxGeometry(w + 0.04, 0.07, 0.05), 'ink', [x, y, z + (s * d) / 2], 1, [0, 0, 0], false); put(b.root, new BoxGeometry(0.05, 0.07, d + 0.04), 'ink', [x + (s * w) / 2, y, z], 1, [0, 0, 0], false); } }
}

function placeSpawns(b: Level, g: Ground) {
  const cand: { x: number; y: number; z: number }[] = [];
  const add = (x: number, z: number) => { const k = g.cell(x, z), y = g.nav[k]; if (y > VOID && g.cost[k] === 1 && g.shroom[k] < 0 && NB.every(([, d]) => Math.abs(g.nav[k + d] - y) < 0.05 && g.shroom[k + d] < 0) && !(Math.abs(z - 4) < 2.2 && x < -5) && Math.hypot(x - 12, z + 3) > 4.4) cand.push({ x, y, z }); };
  for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.283; add(Math.sin(a) * 10.9, Math.cos(a) * 10.9); add(Math.sin(a + 0.1) * 6.6, Math.cos(a + 0.1) * 6.6); }
  for (const s of [-1, 1]) for (const u of [-1, 1]) { add(-9.75 + s * 1.7, -10.4 + u * 1.7); add(10.2 + s * 2, 10 + u * 1.6); } add(-1, -14); add(4, -14);
  // farthest-point pick keeps 24 of them well apart
  const out = [cand[0]]; while (out.length < 24 && out.length < cand.length) { let bi = 0, bd = -1; cand.forEach((c, i) => { const d = Math.min(...out.map((o) => Math.hypot(o.x - c.x, o.z - c.z))); if (d > bd) { bd = d; bi = i; } }); out.push(cand[bi]); }
  for (const s of out) b.spawns.push({ x: s.x, y: s.y, z: s.z, yaw: Math.atan2(s.x, s.z) });
}

function buildCloud(b: Level, i: number): Body {
  const body = b.body(99, CLOUD_Y, 99), g = new SphereGeometry(1, 14, 10), m = mat('white', { roughness: 1, emissive: new Color('#8ea6c4'), emissiveIntensity: 0.25 }), r = makeRng(9 + i);
  for (let k = 0; k < 9; k++) { const a = (k / 8) * 6.283, q = k === 8 ? 0 : 2.3 + r.range(-0.3, 0.3), s = k === 8 ? 2.3 : r.range(1.2, 1.8); put(body, g, m, [Math.sin(a) * q, r.range(-0.2, 0.3) + (k === 8 ? 0.5 : 0), Math.cos(a) * q * 0.85], [s, s * 0.72, s], [0, 0, 0], false); }
  return body;
}

interface Fan { head: Body; blades: Mesh; spin: number; w: number }
function buildFan(b: Level, x: number, z: number): Fan {
  const head = b.body(x, 3.1, z), pole = new CylinderGeometry(0.34, 0.5, 17, 14); put(b.root, pole, 'pine', [x, -5.6, z], 1, [0, 0, 0], false);
  put(head, new CylinderGeometry(0.7, 0.9, 1.5, 18), 'pine', [0, 0, 1], 1, [Math.PI / 2, 0, 0], false);
  for (const [r, zz] of [[2.35, 0.25], [2.35, -0.45], [1.5, -0.62], [0.7, -0.7]] as [number, number][]) put(head, new TorusGeometry(r, 0.09, 6, 32), 'steel', [0, 0, zz], 1, [0, 0, 0], false);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; put(head, new CylinderGeometry(0.045, 0.045, 2.35, 5), 'steel', [Math.sin(a) * 1.18, Math.cos(a) * 1.18, -0.6], 1, [0, 0, -a], false); put(head, new CylinderGeometry(0.05, 0.05, 0.75, 5), 'steel', [Math.sin(a) * 2.35, Math.cos(a) * 2.35, -0.1], 1, [Math.PI / 2, 0, 0], false); }
  // four paddles as one geometry so the rotor is a single draw
  const p: number[] = [], n: number[] = [], uv: number[] = []; const one = new SphereGeometry(1, 12, 8).toNonIndexed();
  for (let i = 0; i < 4; i++) { const g = one.clone().applyMatrix4(new Matrix4().makeRotationZ((i * Math.PI) / 2).multiply(new Matrix4().makeTranslation(0, 1.2, 0)).multiply(new Matrix4().makeRotationY(0.5)).multiply(new Matrix4().makeScale(0.62, 0.95, 0.07))); p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  const blades = put(head, g, 'mustard', [0, 0, -0.1], 1, [0, 0, 0], false); blades.userData.keep = true;
  return { head, blades, spin: 0, w: 1 };
}

/** Overgrown clutter around the arena; the greenhouse itself comes from the 'sunny' environment. No colliders, no shadows. */
function dress(b: Level) {
  const R = b.root, rng = makeRng(4242), ball = new SphereGeometry(1, 8, 6), stick = new CylinderGeometry(1, 1, 1, 7), bar = new BoxGeometry(1, 1, 1);
  const beam = (p: V3, q: V3, t: number, c = 'cream') => { const a = new Vector3(...p), d = new Vector3(...q).sub(a), o = put(R, bar, c, [0, 0, 0], [t, d.length(), t], [0, 0, 0], false); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()); };
  // tomato vines up canes, all round
  const vine = (x: number, z: number, top: number) => {
    beam([x, FLOOR_Y, z], [x + 0.3, top + 1.5, z], 0.22, 'honey'); let px = x, pz = z;
    for (let y = FLOOR_Y + 1, i = 0; y < top; y += 1.15, i++) {
      const a = i * 2.2 + x, qx = x + Math.sin(a) * 0.5, qz = z + Math.cos(a) * 0.5; beam([px, y - 1.15, pz], [qx, y, qz], 0.26, 'moss'); px = qx; pz = qz;
      if (y < -9) continue; const s = rng.range(0.9, 1.5);
      for (const k of [0, 2.1, 4.2]) put(R, ball, k ? 'moss' : 'leaf', [qx + Math.sin(a + k) * s * 1.1, y + 0.1, qz + Math.cos(a + k) * s * 1.1], [s * 0.55, 0.12, s * 1.15], [-0.35, a + k, 0.2], false);
      if (i % 3 === 1) for (let n = 0; n < 2; n++) put(R, ball, rng.chance(0.7) ? 'tomato' : 'mustard', [qx + rng.range(-0.8, 0.8), y - 0.7 - n * 0.6, qz + rng.range(-0.8, 0.8)], [0.62, 0.55, 0.62], [0, 0, 0], false);
    }
  };
  for (const s of [-1, 1]) for (const z of [-14, 13, 20]) vine(s * (21 + rng.range(0, 2)), z + s * 2, rng.range(4, 9));
  for (const x of [-13, -6, 14]) vine(x, -24, rng.range(7, 11)); vine(9, 24, 4);

  // trellis with beans behind the bench
  for (let i = -4; i <= 4; i++) { beam([1 + i * 1.1, 3.6, -16.75], [1 + i * 1.1, 8.6 - Math.abs(i) * 0.25, -16.75], 0.12, 'cream'); }
  for (let j = 0; j < 4; j++) beam([-3.8, 4.7 + j * 1.1, -16.8], [5.8, 4.7 + j * 1.1, -16.8], 0.11, 'cream');
  for (let i = 0; i < 34; i++) { const x = rng.range(-3.8, 5.8), y = rng.range(4.2, 8.4); put(R, ball, i % 3 ? 'leaf' : 'moss', [x, y, -16.95 + rng.range(-0.2, 0.15)], [rng.range(0.3, 0.55), rng.range(0.35, 0.6), 0.09], [0.2, 0, rng.range(-0.8, 0.8)], false); }

  // seedlings and labels in the beds; tiny, so nobody expects to bump into them
  const sprig = (x: number, y: number, z: number, s: number) => { put(R, stick, 'sprout', [x, y + 0.16 * s, z], [0.035 * s, 0.34 * s, 0.035 * s], [0, 0, 0], false); for (const k of [-1, 1]) put(R, ball, 'sprout', [x + k * 0.15 * s, y + 0.35 * s, z], [0.17 * s, 0.035, 0.1 * s], [0, 0, k * 0.4], false); };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) if (rng.chance(0.8)) sprig(7.5 + i * 1.08, 1.52, 7.8 + j * 1.1, rng.range(0.7, 1.15));
  for (let i = 0; i < 16; i++) { const a = rng.range(0, 6.283), q = rng.pick([4.3, 2.95]); sprig(Math.sin(a) * q, q > 4 ? 0.9 : 1.8, Math.cos(a) * q, rng.range(0.8, 1.2)); }
  for (let i = 0; i < 40; i++) { const a = rng.range(0, 6.283), q = rng.range(11, 12.3), x = Math.sin(a) * q, z = Math.cos(a) * q; put(R, new ConeGeometry(0.09, 0.42, 4), i % 2 ? 'sprout' : 'moss', [x, 0.18, z], rng.range(0.7, 1.4), [rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3)], false); }
  for (const [x, y, z, c] of [[13.3, 1.5, 7.3, 'cream'], [-12.7, 2.1, -7.9, 'cream'], [7.1, 1.5, 12.7, 'butter']] as [number, number, number, string][]) { put(R, bar, c, [x, y + 0.75, z], [0.75, 1.5, 0.1], [0, 0.4, 0.06]); put(R, bar, 'ink', [x + 0.02, y + 1.1, z + 0.07], [0.45, 0.07, 0.04], [0, 0.4, 0.06], false); put(R, bar, 'ink', [x + 0.02, y + 0.9, z + 0.07], [0.35, 0.07, 0.04], [0, 0.4, 0.06], false); }

  // on the floor: watering can, stacked pots, trowel
  const can = (x: number, z: number) => {
    const y = FLOOR_Y; put(R, new CylinderGeometry(3.4, 3.8, 6.5, 28), 'denim', [x, y + 3.25, z], 1, [0, 0, 0], false); put(R, new TorusGeometry(3.45, 0.2, 8, 32), 'steel', [x, y + 6.4, z], 1, [Math.PI / 2, 0, 0], false);
    put(R, new TorusGeometry(2.7, 0.3, 8, 28, Math.PI), 'steel', [x, y + 6.4, z], 1, [0, 0.5, 0], false); beam([x + 2.5, y + 2, z + 1], [x + 8, y + 8, z + 3.2], 0.9, 'denim'); put(R, new CylinderGeometry(1.5, 0.5, 1.2, 18), 'steel', [x + 8.4, y + 8.4, z + 3.4], 1, [0.35, 0, -0.75], false);
  };
  can(-18, 20);
  for (const [x, z, s] of [[18.5, -20, 1], [-19.5, -18, 0.8], [19, 21, 0.9]] as V3[]) for (let k = 0; k < 4; k++) put(R, new CylinderGeometry(2.6 * s, 1.9 * s, 3.6 * s, 22), k % 2 ? 'terracotta' : 'clay', [x + k * 0.12, FLOOR_Y + (1.8 + k * 2.1) * s, z], 1, [0, 0, 0.02 * k], false);

  // sunflowers that watch the action
  for (const [x, z, y] of [[-19, -5, 7.5], [19.5, 5, 7], [8.5, -21, 9], [-7, 21, 7]] as V3[]) {
    const m = 1.1; beam([x, FLOOR_Y, z], [x * 0.98, y - 0.4, z * 0.98], 0.5, 'moss'); for (let k = 0; k < 6; k++) { const a = k * 2.3 + x; put(R, ball, 'moss', [x + Math.sin(a) * 1.7, y - 3.2 - k * 1.7, z + Math.cos(a) * 1.7], [0.95, 0.14, 1.9], [-0.3, a, 0], false); }
    const h = b.body(x * 0.98, y, z * 0.98), petal = new SphereGeometry(1, 7, 5);
    for (let k = 0; k < 28; k++) { const a = (k / 14) * 6.283 + (k > 13 ? 0.22 : 0), q = k > 13 ? 1.75 : 1.95; put(h, petal, k > 13 ? 'mustard' : 'butter', [Math.sin(a) * q * m, Math.cos(a) * q * m, k > 13 ? 0.05 : -0.05], [0.36, 0.98, 0.1], [0.12, 0, -a], false); }
    put(h, new SphereGeometry(1.35, 18, 8), 'bark', [0, 0, -0.05], [1, 1, 0.34], [0, 0, 0], false); put(h, new TorusGeometry(1.1, 0.16, 6, 22), 'soil', [0, 0, -0.35], 1, [0, 0, 0], false);
    h.node.userData.flower = true;
  }
}

// ================================================================ glow
function buildLight(
  b: Level, beams: Beam[], clouds: { x: number; z: number; r: number; fade: number }[], dews: { x: number; z: number; air?: number; up: boolean }[],
  gust: { fan: number; dx: number; dz: number; phase: string; force: number }, fans: Fan[], soakOf: (c: Character) => { rate: number; gold: boolean; glow: number }, heightAt: (x: number, z: number) => number, star: () => Beam,
) {
  // outer sheath and bright core in one geometry
  const half = (core: number) => { const g = new CylinderGeometry(0.86, 1, 1, 40, 1, true).translate(0, 0.5, 0).toNonIndexed(); g.setAttribute('aCore', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(core), 1)); return g; };
  const tube = mergeGeometries([half(0), half(1)])!;
  const looks = beams.map((m) => {
    const disc = new Drape(b, discMat(m.gold), 9, 56, 3), sm = shaftMat(m.gold), shaft = new Mesh(tube, sm); shaft.frustumCulled = false; shaft.renderOrder = 5; b.group.add(shaft);
    return { disc, shaft, u: sm.uniforms };
  });
  const shades = clouds.map(() => new Drape(b, cloudShadowMat(), 10, 48, 2));

  // motes: one Points for all beams
  const PER = 34, N = PER * beams.length, mg = new BufferGeometry(), mp = new BufferAttribute(new Float32Array(N * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute, ma = new BufferAttribute(new Float32Array(N), 1).setUsage(DynamicDrawUsage) as BufferAttribute;
  mg.setAttribute('position', mp); mg.setAttribute('aK', ma);
  const motes = new Points(mg, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'attribute float aK; varying float vK; void main(){ vK = aK; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = (90. + 60. * fract(position.x * 7.)) * step(.01, aK) / max(1., -p.z); }',
    fragmentShader: `varying float vK; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = pow(max(0., 1. - d), 1.8) * vK; gl_FragColor = vec4(vec3(1., .86, .45) * a, 1.); ${TAIL} }`,
  })); motes.frustumCulled = false; motes.renderOrder = 6; b.group.add(motes);

  const inst = (g: BufferGeometry, m: Material, n: number, order = 4) => { const o = new InstancedMesh(g, m, n); o.count = 0; o.frustumCulled = false; o.renderOrder = order; o.instanceMatrix.setUsage(DynamicDrawUsage); b.group.add(o); return o; };
  // soaking cue: ring at the feet and leaves spiralling up
  const halo = inst(new RingGeometry(0.62, 0.86, 28).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ffe680', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }), 24);
  const LEAVES = 5, leaf = inst(new SphereGeometry(1, 6, 4).scale(0.13, 0.03, 0.27), new MeshStandardMaterial({ color: col('sprout'), emissive: '#9be02a', emissiveIntensity: 0.9, roughness: 0.6 }), 24 * LEAVES);
  const gleam = inst(new SphereGeometry(1, 6, 4).scale(0.13, 0.03, 0.27), new MeshStandardMaterial({ color: '#ffc02e', emissive: '#ff9a00', emissiveIntensity: 1.1, roughness: 0.4 }), 24 * LEAVES);
  const drop = inst(lathe([[0, 0.95], [0.1, 0.7], [0.3, 0.35], [0.42, 0], [0.36, -0.26], [0.2, -0.41], [0, -0.46]].reverse() as [number, number][], 18), new MeshStandardMaterial({ color: '#8fe3ff', roughness: 0.08, metalness: 0.1, emissive: '#2aa7d8', emissiveIntensity: 0.55, transparent: true, opacity: 0.88 }), DEW.length);
  const dropRing = inst(new CircleGeometry(0.75, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#6fd6ff', transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false }), DEW.length);
  const STREAKS = 60, wind = inst(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.62, depthWrite: false, side: DoubleSide }), STREAKS, 7);
  // a little sun drops down the golden beam: readable from anywhere in the arena
  const rays = [new SphereGeometry(0.62, 18, 12).toNonIndexed()]; for (let i = 0; i < 10; i++) rays.push(new ConeGeometry(0.2, i % 2 ? 0.5 : 0.75, 6).translate(0, i % 2 ? 1 : 1.12, 0).rotateZ((i / 10) * Math.PI * 2).toNonIndexed());
  const token = new Mesh(mergeGeometries(rays)!, new MeshStandardMaterial({ color: '#ff9a00', emissive: '#d85a00', emissiveIntensity: 0.55, roughness: 0.5, envMapIntensity: 0.3, transparent: true })); token.renderOrder = 8; token.visible = false; b.group.add(token);
  const M = new Matrix4(), P = new Vector3(), Q = new Quaternion(), S = new Vector3(), Y = new Vector3(0, 1, 0), Q2 = new Quaternion(), X = new Vector3(1, 0, 0), look = new Vector3(0, 0, 0);
  const vee = new BufferGeometry(); vee.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0.7, 1.7, 0, -0.5, 1.7, 0, -1.15, 0, 0, 0.7, 1.7, 0, -1.15, 0, 0, 0.05, 0, 0, 0.7, -1.7, 0, -1.15, -1.7, 0, -0.5, 0, 0, 0.7, 0, 0, 0.05, -1.7, 0, -1.15]), 3));
  const VEES = 12, chev = inst(vee, new MeshBasicMaterial({ color: '#e9fbff', transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), VEES, 3);
  const flowers = b.bodies.filter((o) => o.node.userData.flower);

  b.onFrame((t, dt) => {
    const G = beams[beams.length - 1]; token.visible = G.k > 0.05;
    if (token.visible) { const wait = clamp((G.hot - t) / 2, 0, 1), out = smooth((t - G.end) / 0.5); token.position.set(G.x + 0.5, G.y + 4 + wait * wait * 12 + out * 6 + Math.sin(t * 2.5) * 0.15, G.z + 0.4); token.rotation.y = t * 2.2; token.scale.setScalar((1.15 + 0.1 * Math.sin(t * 8)) * (1 - out)); }
    // the star attraction: sunflowers turn to it
    const s = star(); look.x = damp(look.x, s.x, 1.6, dt); look.y = damp(look.y, s.y + 1, 1.6, dt); look.z = damp(look.z, s.z, 1.6, dt);
    for (const f of flowers) { const dx = look.x - f.pos.x, dz = look.z - f.pos.z; f.node.quaternion.setFromAxisAngle(Y, Math.atan2(-dx, -dz)).multiply(Q2.setFromAxisAngle(X, Math.atan2(look.y - f.pos.y, Math.hypot(dx, dz)) + Math.sin(t * 0.9 + f.pos.x) * 0.05)); }

    beams.forEach((m, i) => {
      const L = looks[i], hot = m.live && t >= m.hot && t < m.end, warn = m.live && t < m.hot; m.k = damp(m.k, hot ? 1 : warn ? 0.55 : 0, hot ? 9 : 5, dt); m.warnK = damp(m.warnK, hot ? 0 : warn ? 1 : m.warnK, 12, dt);
      const on = m.k > 0.01; L.disc.mesh.visible = L.shaft.visible = on; if (!on) return;
      const du = L.disc.m.uniforms, wait = m.hot - m.born, pulse = m.gold ? 1 + 0.12 * Math.sin(t * 7) : 1;
      L.disc.lay(m.x, m.z, m.r, heightAt, !!m.path || m.x < -9);
      du.uT.value = t; du.uK.value = Math.min(1, m.k * (warn ? 1.8 : 1)); du.uWarn.value = m.warnK; du.uShade.value = m.shade; du.uArc.value = warn ? (wait > 1e4 ? 1 : 1 - (m.hot - t) / wait) : clamp((m.end - t) / (m.end - m.hot), 0, 1);
      L.shaft.position.set(m.x, m.y, m.z); L.shaft.scale.set(m.r, SHAFT_H, m.r); const u = L.u;
      u.uT.value = t; u.uWarn.value = m.warnK; u.uK.value = m.k * pulse * (m.gold ? 2 : 1); u.uShade.value = m.shade; u.uCut.value = (CLOUD_Y - m.y) / SHAFT_H;
    });
    for (let i = 0; i < beams.length; i++) {
      const m = beams[i], k = m.k * (1 - m.warnK) * (1 - m.shade);
      for (let j = 0; j < PER; j++) {
        const n = i * PER + j, h1 = hash(n), h2 = hash(n + 0.37), u = (h2 + t * (0.05 + h1 * 0.09)) % 1, a = h1 * 40 + t * (0.2 + h2 * 0.5), r = m.r * Math.sqrt(hash(n + 0.71)) * 0.95, y = u * 8;
        mp.setXYZ(n, m.x + Math.sin(a) * r + SLANT.x * y, m.y + 0.2 + y, m.z + Math.cos(a) * r + SLANT.y * y); ma.setX(n, k * Math.sin(u * Math.PI) * (0.55 + 0.45 * Math.sin(t * 3 + h1 * 60)) * (m.gold ? 1.5 : 1));
      }
    }
    mp.needsUpdate = ma.needsUpdate = true;
    clouds.forEach((k, i) => { const o = shades[i]; o.mesh.visible = k.fade > 0.01; if (o.mesh.visible) { o.lay(k.x, k.z, k.r * 1.1, heightAt, true); o.m.uniforms.uK.value = k.fade; o.m.uniforms.uT.value = t; } });

    let nh = 0, nl = 0, ng = 0;
    for (const c of b.world.characters) {
      const k = soakOf(c); k.glow = damp(k.glow, c.active && k.rate > 0 ? 1 : 0, 9, dt); if (k.glow < 0.03 || !c.active || nh >= 24) continue;
      const beat = 1 + 0.16 * Math.sin(t * 9 + c.id); M.compose(P.set(c.pos.x, c.pos.y + 0.1, c.pos.z), Q.identity(), S.setScalar(k.glow * beat * (k.gold ? 1.25 : 1))); halo.setMatrixAt(nh++, M);
      for (let j = 0; j < LEAVES; j++) {
        const u = (t * 0.85 + j / LEAVES + hash(c.id)) % 1, a = u * 7 + j * 2.5 + c.id, z = Math.sin(u * Math.PI) * k.glow * (k.gold ? 1.5 : 1.1);
        M.compose(P.set(c.pos.x + Math.sin(a) * (0.85 - u * 0.35), c.pos.y + 0.2 + u * 2.2, c.pos.z + Math.cos(a) * (0.85 - u * 0.35)), Q.setFromAxisAngle(Y, a + 1.2).multiply(Q2.setFromAxisAngle(X, 0.6)), S.setScalar(z));
        if (k.gold) gleam.setMatrixAt(ng++, M); else leaf.setMatrixAt(nl++, M);
      }
    }
    halo.count = nh; leaf.count = nl; gleam.count = ng; halo.instanceMatrix.needsUpdate = leaf.instanceMatrix.needsUpdate = gleam.instanceMatrix.needsUpdate = true;

    let nd = 0;
    for (const d of dews) if (d.up) {
      const g = heightAt(d.x, d.z), y = d.air ?? g + 0.8; Q.setFromAxisAngle(Y, t); M.compose(P.set(d.x, y + Math.sin(t * 2.4 + d.x) * 0.14, d.z), Q, S.setScalar(1.15 + 0.06 * Math.sin(t * 5 + d.z))); drop.setMatrixAt(nd, M);
      M.compose(P.set(d.x, (d.air ? y - 0.7 : g + 0.08), d.z), Q.identity(), S.setScalar(1 + 0.2 * Math.sin(t * 4 + d.x))); dropRing.setMatrixAt(nd++, M);
    }
    drop.count = dropRing.count = nd; drop.instanceMatrix.needsUpdate = dropRing.instanceMatrix.needsUpdate = true;

    // fans and wind
    fans.forEach((f, i) => { const act = gust.fan === i && gust.phase !== 'idle'; f.w = damp(f.w, act ? (gust.phase === 'blow' ? 34 : 18) : 1.5, 2.5, dt); f.spin += f.w * dt; f.blades.rotation.z = f.spin; });
    const [fx, fz] = FANS[gust.fan], show = gust.phase === 'spin' ? 0.35 : gust.force; let nw = 0;
    if (show > 0.05) for (let j = 0; j < STREAKS; j++) {
      const h = hash(j + 0.13), u = (h * 7 + t * (gust.phase === 'spin' ? 0.35 : 0.95)) % 1, side = (hash(j + 0.57) - 0.5) * 5, along = 2 + u * 30, x = fx + gust.dx * along + gust.dz * side, z = fz + gust.dz * along - gust.dx * side, g = Math.max(heightAt(x, z), 0);
      M.compose(P.set(x, g + 0.35 + hash(j + 0.91) * 2.6 + Math.sin(t * 5 + j) * 0.12, z), Q.setFromAxisAngle(Y, Math.atan2(gust.dx, gust.dz) - Math.PI / 2).multiply(Q2.setFromAxisAngle(X, j % 2 ? 0.2 : -1.2)), S.set((1.8 + h * 2.6) * show, 0.09, 1)); wind.setMatrixAt(nw++, M);
    }
    wind.count = nw; wind.instanceMatrix.needsUpdate = true;
    let nv = 0; const vk = gust.phase === 'spin' ? 1 : gust.force, yaw = Math.atan2(gust.dx, gust.dz);
    if (vk > 0.05) for (let j = 0; j < VEES; j++) {
      const along = 4 + ((j + (t * (gust.phase === 'spin' ? 0.8 : 2.6)) % 1) * 28) / VEES, x = fx + gust.dx * along, z = fz + gust.dz * along, y = heightAt(x, z), y2 = heightAt(x + gust.dx, z + gust.dz); if (y === VOID || y2 === VOID) continue;
      const tip = Math.abs(y2 - y) < 0.6 ? Math.atan(y - y2) : 0, k = smooth((along - 4) / 3) * smooth((32 - along) / 3) * vk; M.compose(P.set(x, y + 0.09, z), Q.setFromAxisAngle(Y, yaw).multiply(Q2.setFromAxisAngle(X, tip)), S.set(k, 1, k)); chev.setMatrixAt(nv++, M);
    }
    chev.count = nv; chev.instanceMatrix.needsUpdate = true;
  });
}
