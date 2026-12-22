import { Bone, CanvasTexture, DetachedBindMode, type BufferGeometry, type Camera, Matrix4, MeshStandardMaterial, RepeatWrapping, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Vector3 } from 'three';
import { detail } from '../kit/lod';
import { B, BONES, PARENT } from './bones';
import { buildFace, type FaceInfo } from './face';
import { buildHat } from './hats';
import { varietyIndex, type Look, type Veggie } from './looks';
import { C, mix, Sculpt, shade, STRIP, V } from './sculpt';
import { buildTop, type LeafInfo } from './tops';
import { bodyOf, paintSkin, SPECS, type Body } from './veggies';

export interface Rig {
  key: string; geometry: BufferGeometry; skin: SkinMat; rest: Vector3[]; inverses: Matrix4[]; leaves: LeafInfo[]; face: FaceInfo;
  hipY: number; footX: number; loose: boolean; radius: number; top: number; tris: number; refs: number;
  /** index ranges per detail level: body with limbs, hat and leaves, then the face right behind it */
  cuts: { start: number; body: number; face: number }[];
}
interface SkinMat { key: string; material: MeshStandardMaterial; refs: number }
const PETAL: Record<Veggie, string> = { radish: '#fff3d6', carrot: '#c79bea', turnip: '#ffd24d', beet: '#ffb9cb', onion: '#ff8f6b', potato: '#cbb0f5', daikon: '#ff9db8', pumpkin: '#ffd95a' };

/** One material for everything: skin texture x vertex colour, gloss in vertex alpha, plus a soft warm rim so silhouettes pop. */
function makeMaterial(v: Veggie, variant: number) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }), cv = paintSkin(v, variant);
  if (cv) { const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.wrapS = RepeatWrapping; t.anisotropy = 4; m.map = t; }
  m.onBeforeCompile = patchShader; m.customProgramCacheKey = () => 'rootling'; return m;
}
function patchShader(sh: { fragmentShader: string }) {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <roughnessmap_fragment>', 'float glow = step(vColor.a, 0.01); float roughnessFactor = mix(mix(0.06, 0.92, vColor.a), 1.0, glow);')
    .replace('#include <emissivemap_fragment>', 'float rim = 1.0 - saturate(dot(normal, normalize(vViewPosition))); totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.86, 0.66) * rim * rim * rim * 0.3 + glow * 1.1);');
}

const skins = new Map<string, SkinMat>(), rigs = new Map<string, Rig>();
function takeSkin(v: Veggie, variant: number) {
  const key = v + variant; let s = skins.get(key);
  if (!s) { for (const [k, o] of skins) { if (skins.size < 26) break; if (!o.refs) { o.material.map?.dispose(); o.material.dispose(); skins.delete(k); } } skins.set(key, (s = { key, material: makeMaterial(v, variant), refs: 0 })); }
  return s;
}
/** Shared build for a look. Call release() when the view goes away. */
export function takeRig(look: Look): Rig {
  const variant = varietyIndex(look.hue), key = [look.veggie, variant, look.hat, look.face, look.top].join('|'); let r = rigs.get(key);
  if (!r) { for (const [k, o] of rigs) { if (rigs.size < 40) break; if (!o.refs) { o.geometry.dispose(); o.skin.refs--; rigs.delete(k); } } r = sculptRig(look, variant, key); r.skin.refs++; rigs.set(key, r); }
  else { rigs.delete(key); rigs.set(key, r); }
  r.refs++; return r;
}
export function release(r: Rig) { r.refs = Math.max(0, r.refs - 1); }

/**
 * Bones live outside the scene graph, in the character's own space: sync() turns their local poses into skin matrices in one pass.
 * A character that keeps its pose for a frame then costs neither matrix work nor a texture upload.
 */
export function makeMesh(r: Rig): { mesh: SkinnedMesh; bones: Bone[]; sync: () => void } {
  const mesh = new SkinnedMesh(r.geometry, r.skin.material), bones = r.rest.map(() => new Bone());
  bones.forEach((b, i) => { const p = PARENT[i]; b.position.copy(r.rest[i]); if (p >= 0) b.position.sub(r.rest[p]); (b.quaternion as unknown as { _onChange(f: () => void): void })._onChange(() => {}); }); // nobody reads a bone's Euler angles back
  mesh.bindMode = DetachedBindMode; mesh.bind(new Skeleton(bones, r.inverses), new Matrix4()); mesh.skeleton.update = () => {}; const W = new Float64Array(bones.length * 16); mesh.castShadow = mesh.receiveShadow = true;
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9); // the default walks every vertex
  // the geometry is shared, so each draw picks its own slice right before it is issued
  const g = r.geometry, K = r.cuts, shades = r.key.includes('|shades|'); g.setDrawRange(0, K[0].body + K[0].face);
  mesh.onBeforeShadow = (_r, _o, cam) => { const c = K[dist2(mesh, cam) < (9 * detail.near) ** 2 ? 1 : 2]; g.setDrawRange(c.start, c.body); };
  mesh.onBeforeRender = (_r, _s, cam) => {
    const d = Math.sqrt(dist2(mesh, cam)) / detail.near, c = K[d < 9 ? 0 : d < 24 ? 1 : 2], e = mesh.matrixWorld.elements, x = W[8], y = W[9], z = W[10];
    // seen from behind the face is hidden by the head: the hip's z axis points out of the back
    const away = !shades && _d.x * (e[0] * x + e[4] * y + e[8] * z) + _d.y * (e[1] * x + e[5] * y + e[9] * z) + _d.z * (e[2] * x + e[6] * y + e[10] * z) > 0.45 * Math.hypot(x, y, z) * d * detail.near; g.setDrawRange(c.start, away ? c.body : c.body + c.face);
  };
  const sync = () => {
    const D = mesh.skeleton.boneMatrices!, rest = r.rest;
    for (let i = 0, o = 0; i < bones.length; i++, o += 16) {
      const b = bones[i], { x, y, z, w } = b.quaternion as unknown as { x: number; y: number; z: number; w: number }, sx = b.scale.x, sy = b.scale.y, sz = b.scale.z, tx = b.position.x, ty = b.position.y, tz = b.position.z, q = rest[i];
      const a0 = (1 - 2 * (y * y + z * z)) * sx, a1 = 2 * (x * y + z * w) * sx, a2 = 2 * (x * z - y * w) * sx, b0 = 2 * (x * y - z * w) * sy, b1 = (1 - 2 * (x * x + z * z)) * sy, b2 = 2 * (y * z + x * w) * sy, c0 = 2 * (x * z + y * w) * sz, c1 = 2 * (y * z - x * w) * sz, c2 = (1 - 2 * (x * x + y * y)) * sz, p = PARENT[i] * 16;
      if (p < 0) { W[o] = a0; W[o + 1] = a1; W[o + 2] = a2; W[o + 4] = b0; W[o + 5] = b1; W[o + 6] = b2; W[o + 8] = c0; W[o + 9] = c1; W[o + 10] = c2; W[o + 12] = tx; W[o + 13] = ty; W[o + 14] = tz; }
      else for (let k = 0; k < 3; k++) { const m = W[p + k], n = W[p + 4 + k], l = W[p + 8 + k]; W[o + k] = m * a0 + n * a1 + l * a2; W[o + 4 + k] = m * b0 + n * b1 + l * b2; W[o + 8 + k] = m * c0 + n * c1 + l * c2; W[o + 12 + k] = m * tx + n * ty + l * tz + W[p + 12 + k]; }
      for (let k = 0; k < 3; k++) { const m = W[o + k], n = W[o + 4 + k], l = W[o + 8 + k]; D[o + k] = m; D[o + 4 + k] = n; D[o + 8 + k] = l; D[o + 12 + k] = W[o + 12 + k] - m * q.x - n * q.y - l * q.z; } D[o + 15] = 1; D[o + 3] = D[o + 7] = D[o + 11] = 0;
    }
    if (mesh.skeleton.boneTexture) mesh.skeleton.boneTexture.needsUpdate = true;
  };
  return { mesh, bones, sync };
}

const _d = new Vector3();
/** squared distance to the camera; leaves the vector toward it in _d */
function dist2(m: SkinnedMesh, cam: Camera) { const e = m.matrixWorld.elements, c = cam.matrixWorld.elements; return _d.set(c[12] - e[12], c[13] - e[13] - 0.8, c[14] - e[14]).lengthSq(); }
const ss = (a: number, b: number, x: number) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

function sculptRig(look: Look, variant: number, key: string): Rig {
  const body = bodyOf(look.veggie), spec = body.spec, skin = SPECS[look.veggie].skins[variant], s = new Sculpt(), pos: Vector3[] = [], p = new Vector3(), n = new Vector3();
  const fy = spec.eyeY, hipY = (body.bottom + body.top) / 2 - 0.02, white = C('#ffffff');
  pos[B.hip] = V(0, hipY, 0); pos[B.mid] = V(0, fy - 0.3, 0); pos[B.up] = V(0, fy + 0.2, 0);
  // the middle of the torso stays rigid so the face never smears; waist and crown bend
  s.weights((q, o) => { if (q.y < fy) { o.a = B.hip; o.b = B.mid; o.w = ss(fy - 0.52, fy - 0.24, q.y); } else { o.a = B.mid; o.b = B.up; o.w = ss(fy + 0.14, fy + 0.46, q.y); } });
  s.grid(spec.nu, spec.nv, (u, v, o) => { body.at((u - 0.5) * Math.PI * 2, v, o.p); o.c = white; o.g = 0.62; o.u = u; o.v = STRIP + v * (1 - STRIP); }); s.end();

  buildLimbs(s, body, look.veggie, variant, pos);

  // leaves sprout from the middle of the head, or out of the hat
  const tTop = body.tAt(body.top - 0.03), crown = body.at(0, tTop, p).clone().add(body.at(Math.PI, tTop, n)).multiplyScalar(0.5).setY(spec.crown);
  pos[B.cloth] = crown.clone(); pos[B.up].x = crown.x * 0.5;
  if (look.veggie === 'pumpkin' && (look.hat === 'none' || look.hat === 'bandana' || look.hat === 'whisk')) {
    const wood = C('#7f8b3e'), dark = C('#566228'); s.rigid(B.up); s.lathe([[0.17, 1.0], [0.12, 1.05], [0.085, 1.12], [0.075, 1.19], [0.092, 1.235], [0.07, 1.245], [0, 1.24]], 15, (i, a) => (Math.cos(a * 5) > 0 ? mix(wood, C('#a9b257'), i / 7) : dark), 0.95, (q, i, a) => { const k = 1 + 0.16 * Math.cos(a * 5); q.x = q.x * k + 0.012 * i; q.z *= k; }); s.end(); crown.set(0.05, 1.22, 0);
  }
  const hat = buildHat(s, look.hat, body, crown, pos); pos[B.crown] = hat.crown.clone();
  s.rigid(B.crown); s.blob(hat.crown.x, hat.crown.y, hat.crown.z, 0.075, 0.045, 0.075, 9, 5, (d) => mix(C(spec.leaf.stem), C(spec.leaf.light), d.y)); s.end();
  const leaves = buildTop(s, look.top, spec.leaf, PETAL[look.veggie], hat.crown, hat.leaf, pos), solid = s.ix.length;
  const face = buildFace(s, body, skin, look.face, pos), all = s.ix.length, cuts = [{ start: 0, body: solid, face: all - solid }];
  for (const k of [2, 3]) { const b = s.coarse(k, 0, solid), f = s.coarse(k, solid, all); cuts.push({ start: s.ix.length, body: b.length, face: f.length }); for (const i of b) s.ix.push(i); for (const i of f) s.ix.push(i); }

  for (let i = 0; i < BONES; i++) pos[i] ??= hat.crown.clone();
  const geometry = s.build();
  return { key, geometry, skin: takeSkin(look.veggie, variant), rest: pos, inverses: pos.map((q) => new Matrix4().makeTranslation(-q.x, -q.y, -q.z)), leaves, face, hipY, footX: spec.footX, loose: hat.loose, radius: body.rMax * 0.93, top: body.top, tris: all / 3, refs: 0, cuts };
}

function buildLimbs(s: Sculpt, body: Body, veggie: Veggie, variant: number, pos: Vector3[]) {
  const spec = body.spec, skin = spec.skins[variant], foot = C(skin.foot), sole = shade(foot, 0.7), L = spec.leaf, deep = C(L.deep), light = C(L.light), stem = C(L.stem), p = new Vector3();
  for (const i of [0, 1]) {
    const sd = i ? 1 : -1, fx = sd * spec.footX, fb = B.footL + i; pos[fb] = V(fx, 0.1, 0.015);
    // chunky root foot with toe nubs
    s.rigid(fb); s.blob(fx + sd * 0.012, 0.078, -0.05, 0.108, 0.086, 0.158, 14, 7, (d) => mix(sole, foot, d.y * 1.2 + 0.9), 0.75, (q, d) => { const a = Math.atan2(d.x, -d.z), f = Math.max(0, -d.z), toe = Math.abs(Math.cos(a * 2.6)); q.z += (toe - 1) * 0.04 * f; q.y = Math.max(0, q.y + (d.y > 0 ? 0.014 * toe * f : 0)); }); s.end();
    const top = body.bottom + 0.22, inX = Math.min(Math.abs(fx) * 0.85, body.radius(top) * 0.6) * sd; s.blend(fb, B.hip, (q) => (q.y - 0.09) / (top - 0.13));
    s.tube([V(fx, 0.05, 0.02), V(fx, 0.1, 0.02), V((fx + inX) / 2 + sd * 0.012, (0.1 + top) / 2, 0.012), V(inX, top, 0), V(inX * 0.9, top + 0.02, 0)], 8, (q) => (q > 0.99 ? 0.002 : 0.078 + 0.012 * q), (q) => mix(foot, C(skin.c), q * 0.6), 0.8); s.end();

    // leaf-mitten arm, bound straight out to the side
    body.at(sd * 1.62, body.tAt(spec.armY), p); const x0 = p.x - sd * 0.045, y0 = p.y, z0 = p.z, ab = B.armL + i, hb = B.handL + i, len = 0.4; pos[ab] = V(x0, y0, z0); pos[hb] = V(x0 + sd * 0.15, y0, z0);
    const w = (q: number) => (q < 0.3 ? 0.03 : q > 0.99 ? 0.006 : 0.03 + 0.078 * Math.pow(Math.sin(Math.PI * Math.pow((q - 0.3) / 0.7, 0.85)), 0.62));
    s.blend(ab, hb, (q) => (Math.abs(q.x - x0) - 0.09) / 0.1);
    s.grid(8, 8, (u, v, o) => { const a = u * Math.PI * 2, W = v < 0.01 ? 0.032 : w(v); o.p.set(x0 + sd * v * len, y0 + Math.cos(a) * W, z0 + Math.sin(a) * (v < 0.3 ? 0.03 : 0.036 * Math.min(1, W * 16))); o.c = v < 0.3 ? mix(stem, light, v * 2) : Math.abs(Math.cos(a)) < 0.2 ? mix(light, stem, 0.35) : mix(deep, light, 0.35 + v * 0.5); o.g = 0.8; }); s.end();
    s.rigid(hb); s.blob(x0 + sd * 0.215, y0 + 0.082, z0 - 0.012, 0.034, 0.062, 0.03, 6, 4, (d) => mix(deep, light, 0.4 + d.y * 0.4), 0.8, (q, d) => { q.x -= sd * d.y * 0.024; }); s.end();
  }

  // whatever trails behind, since that is the side players see
  const back = (y: number) => body.at(Math.PI, body.tAt(y), new Vector3()), split = (o: Vector3, r: number) => s.blend(B.tail, B.tailTip, (q) => (q.distanceTo(o) - r * 0.3) / (r * 0.4));
  const trail = (o: Vector3, pts: number[][], r: number, c0: string, c1: string, sides = 8) => { const path = [o.clone().add(V(0, 0.02, -0.05)), ...pts.map((q) => o.clone().add(V(q[0], q[1], q[2])))]; pos[B.tail] = o.clone(); pos[B.tailTip] = path[Math.floor(path.length / 2)].clone(); split(o, path[path.length - 1].distanceTo(o)); s.tube(path, sides, (q) => (q > 0.99 ? 0.003 : r * (1 - q * 0.72) + 0.004), (q) => mix(C(c0), C(c1), q), 0.8); s.end(); };
  if (spec.tail === 'thin') trail(back(body.bottom + 0.13), [[0, -0.02, 0.07], [0.015, -0.03, 0.16], [0.04, 0.0, 0.25], [0.05, 0.075, 0.31], [0.035, 0.15, 0.31], [0.0, 0.18, 0.27]], 0.058, skin.c, skin.foot);
  else if (spec.tail === 'long') trail(back(body.bottom + 0.22), [[0, -0.05, 0.06], [-0.02, -0.08, 0.15], [-0.05, -0.05, 0.25], [-0.06, 0.03, 0.34], [-0.03, 0.12, 0.38], [0.02, 0.18, 0.35], [0.03, 0.17, 0.29]], 0.066, skin.b, skin.d);
  else if (spec.tail === 'nub') trail(back(body.bottom + 0.12), [[0, -0.01, 0.05], [0.01, 0.0, 0.12], [0.02, 0.045, 0.18], [0.02, 0.1, 0.2]], 0.05, skin.c, skin.b);
  else if (spec.tail === 'hairs') { const o = back(body.bottom + 0.06); for (let i = 0; i < 6; i++) { const a = (i / 5 - 0.5) * 2.2, d = V(Math.sin(a), 0, Math.cos(a)); trail(o.clone().add(V(Math.sin(a) * 0.13, 0, -0.03 + Math.cos(a) * 0.03)), [[d.x * 0.05, -0.03, d.z * 0.05], [d.x * 0.1, -0.05, d.z * 0.12], [d.x * 0.14, -0.02 + 0.02 * (i % 2), d.z * 0.17]], 0.02, skin.foot, skin.a, 4); } pos[B.tail] = o; pos[B.tailTip] = o.clone().add(V(0, -0.04, 0.1)); }
  else if (spec.tail === 'vine') { const o = V(0.03, 1.08, 0.08), pts: number[][] = [[0, 0.03, 0.08], [0.01, 0.05, 0.18]]; for (let i = 0; i <= 13; i++) { const q = i / 13, a = q * 11, r = 0.075 * (1 - q * 0.45); pts.push([0.02 + Math.sin(a) * r, 0.05 - r + Math.cos(a) * r + 0.02, 0.24 + q * 0.26]); } trail(o, pts, 0.021, '#8c9a4a', '#8fd14a', 5); }
  else { const o = back(0.5); pos[B.tail] = o; pos[B.tailTip] = o.clone(); s.rigid(B.tail); s.blob(o.x + 0.06, 0.52, o.z - 0.005, 0.035, 0.035, 0.06, 6, 4, () => C('#cfe08a')); s.end(); for (const k of [-1, 1]) { s.blob(o.x + 0.06 + k * 0.035, 0.56, o.z + 0.045, 0.04, 0.02, 0.028, 7, 4, () => light, 0.8, (q, d) => { q.y += k * d.x * 0.02; }); s.end(); } }

  // soil that heaves up around the waist when planted
  pos[B.mound] = V(0, 0, 0); s.rigid(B.mound); const soil = C('#6b4128'), crumb = C('#94623c'), R = body.rMax;
  s.lathe([[R * 1.5, -0.04], [R * 1.36, 0.045], [R * 1.16, 0.12], [R * 0.98, 0.13], [R * 0.7, 0.02]], 16, (i, a) => mix(soil, crumb, 0.5 + 0.5 * Math.sin(a * 7 + i * 2.3)), 1, (q, i, a) => { const k = 1 + 0.05 * Math.sin(a * 5 + i) + 0.03 * Math.sin(a * 7 + i * 3); q.x *= k; q.z *= k; if (i > 0 && i < 4) q.y += 0.03 * Math.sin(a * 6 + i * 1.7) + 0.02 * Math.sin(a * 10); }); s.end(V(0, 1, 0));
}
