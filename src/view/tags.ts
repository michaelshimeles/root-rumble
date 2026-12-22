import { type Camera, CanvasTexture, DynamicDrawUsage, GreaterDepth, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LessEqualDepth, LinearMipmapLinearFilter, Mesh, type PerspectiveCamera, PlaneGeometry, type Scene, ShaderMaterial, Vector3 } from 'three';
import { clamp, smooth } from '../core/rng';
import { EMOTES } from '../net/protocol';
import { ATLAS_W, FOOT, NAME_H, NAME_W, PAD, paintAtlas, PIC, PICS, PLANK } from './tagArt';

export interface TagEntry { id: number; name: string; human: boolean; me: boolean }
export type TagSpot = { x: number; y: number; z: number; visible: boolean };
interface Tag { id: number; me: boolean; /** row in the atlas, -1 = no label */ row: number; w: number; /** eased label visibility */ show: number; emo: number; emoT: number; seen: boolean; x: number; y: number; z: number; d: number; /** centre of the label on screen; y spans 2, x spans 2 * aspect */ sx: number; sy: number; /** size factor */ s: number; fade: number; veil: number }

const STRIDE = 16, CAP = 128, /** past this many names, only those standing clear of the others are added */ CROWD = 8;
/** heights as a share of half the screen: plank, bubble, my marker */
const H_PLANK = 0.066, H_BUBBLE = 0.152, H_ARROW = 0.06, LIFE = 2.1, HEAD = 1.88;
const UNIT = H_PLANK / PLANK, TIP = PAD + PLANK - PAD + FOOT - 3;
const _v = new Vector3();

const VERT = /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute vec4 iD; varying vec2 vUv; varying float vA; uniform float uBehind;
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
void main() {
  vec2 c = position.xy; vUv = vec2(mix(iB.x, iB.z, c.x * 0.5 + 0.5), mix(iB.w, iB.y, c.y * 0.5 + 0.5)); vA = iA.w * mix(1.0, iD.z, uBehind);
  vec4 mv = viewMatrix * vec4(iA.xyz, 1.0), q = projectionMatrix * mv, n = projectionMatrix * vec4(mv.xyz * max(0.2, 1.0 - 0.7 / max(length(mv.xyz), 0.01)), 1.0);
  vec2 o = turn(iC.xy + turn(c * iC.zw, iD.y), iD.x); q.xy += o * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * q.w;
  q.z = n.z / n.w * q.w; gl_Position = q; // depth from a little nearer, so a tag is not cut by its owner's own leaves
}`;
// the canvas is shown exactly as painted: no lights, no tone mapping, no fog
const FRAG = /* glsl */`uniform sampler2D uMap; varying vec2 vUv; varying float vA; void main() { gl_FragColor = texture2D(uMap, vUv, -0.7) * vA; }`;

/** Name labels, emote bubbles and the marker over my own head. One instanced quad batch drawn twice: solid, and faint where scenery is in front. */
export class Tags {
  /** false hides everything */
  on = true;
  private group = new Group(); private geo = new InstancedBufferGeometry(); private mats: ShaderMaterial[]; private map: CanvasTexture | null = null;
  private out = new Float32Array(CAP * STRIDE); private buf = new InstancedInterleavedBuffer(this.out, STRIDE, 1); private range = { start: 0, count: 0 }; private n = 0;
  private tags: Tag[] = []; private byId = new Map<number, Tag>(); private atlasH = 1; private time = 0; private crowd = 0;
  /** tag indices, nearest first; survives between frames so sorting stays cheap */
  private order: Int16Array = new Int16Array(0); private kept: Int16Array = new Int16Array(0);

  constructor(private scene: Scene) {
    const quad = new PlaneGeometry(2, 2); this.geo.index = quad.index; this.geo.setAttribute('position', quad.attributes.position); this.buf.setUsage(DynamicDrawUsage);
    (['iA', 'iB', 'iC', 'iD'] as const).forEach((k, i) => this.geo.setAttribute(k, new InterleavedBufferAttribute(this.buf, 4, i * 4))); this.geo.instanceCount = 0;
    this.mats = [1, 0].map((behind) => new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uMap: { value: null }, uBehind: { value: behind } }, transparent: true, premultipliedAlpha: true, depthWrite: false, depthFunc: behind ? GreaterDepth : LessEqualDepth, toneMapped: false }));
    this.mats.forEach((m, i) => { const q = new Mesh(this.geo, m); q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = 30 + i; q.raycast = () => {}; this.group.add(q); }); this.group.visible = false; scene.add(this.group);
  }

  /** Call at the start of a round. Paints the labels once. */
  set(entries: TagEntry[]) {
    this.clear(); if (!entries.length || typeof document === 'undefined') return;
    const named = entries.filter((e) => e.human && !e.me), { canvas, widths } = paintAtlas(named.map((e) => e.name)); this.atlasH = canvas.height;
    const t = (this.map = new CanvasTexture(canvas)); t.flipY = false; t.premultiplyAlpha = true; t.minFilter = LinearMipmapLinearFilter; for (const m of this.mats) m.uniforms.uMap.value = t;
    for (const e of entries) { const row = named.indexOf(e), tag: Tag = { id: e.id, me: e.me, row, w: e.me ? 90 : row < 0 ? 0 : widths[row] + PAD * 2, show: 0, emo: -1, emoT: 0, seen: false, x: 0, y: 0, z: 0, d: 1e9, sx: 0, sy: 0, s: 1, fade: 0, veil: 1 }; this.tags.push(tag); this.byId.set(e.id, tag); }
    this.order = Int16Array.from(this.tags.keys()); this.kept = new Int16Array(this.tags.length);
  }
  /** n indexes EMOTES. */
  emote(id: number, n: number) { const t = this.byId.get(id); if (!t || !(n >= 0 && n < EMOTES.length)) return; t.emo = n; t.emoT = 0; }

  /** Call every frame once the camera is final. `positions` gives the feet, and may hand back the same object every time. */
  update(positions: (id: number) => TagSpot | null, camera: Camera, dt: number) {
    if (!this.on || !this.tags.length) { this.group.visible = false; return; }
    camera.updateMatrixWorld(); const tags = this.tags, order = this.order, P = camera.projectionMatrix.elements, aspect = (camera as PerspectiveCamera).aspect || P[5] / P[0], e = camera.matrixWorld.elements, narrow = clamp(aspect / 1.1, 0.6, 1); this.time += dt; this.n = 0; let mine: Tag | null = null;
    for (const t of tags) {
      if (t.emo >= 0 && (t.emoT += dt) > LIFE) t.emo = -1;
      const q = positions(t.id); t.seen = !!q && q.visible; if (!q || !t.seen) { t.show = 0; t.d = 1e9; continue; }
      t.x = q.x; t.y = q.y; t.z = q.z; _v.set(t.x - e[12], t.y + HEAD - e[13], t.z - e[14]); t.d = _v.length(); const ahead = -(_v.x * e[8] + _v.y * e[9] + _v.z * e[10]);
      if (ahead < 0.3) { t.seen = false; t.show = 0; t.d = 1e9; continue; }
      t.sx = ((_v.x * e[0] + _v.y * e[1] + _v.z * e[2]) * P[0] * aspect) / ahead; t.sy = ((_v.x * e[4] + _v.y * e[5] + _v.z * e[6]) * P[5]) / ahead;
      if (Math.abs(t.sx) > aspect + 0.4 || t.sy > 1.1 || t.sy < -1.4) { t.seen = false; t.show = 0; t.d = 1e9; continue; }
      t.s = clamp(Math.sqrt(9 / t.d), 0.74, 1.2) * narrow; t.fade = smooth((t.d - 1.8) / 1.4); if (t.me) mine = t;
    }
    // nearest first, with a small bonus for labels already up so neighbours do not flicker
    for (let i = 1; i < order.length; i++) { const k = order[i], a = tags[k], da = a.d * (a.show > 0.5 ? 0.92 : 1); let j = i - 1; while (j >= 0) { const b = tags[order[j]]; if (b.d * (b.show > 0.5 ? 0.92 : 1) <= da) break; order[j + 1] = order[j]; j--; } order[j + 1] = k; }

    // my marker claims its place first, and names that would lie across my body turn to glass
    let kept = 0, near = 0, bw = 0, bh = 0; if (mine) { this.kept[kept++] = tags.indexOf(mine); const k = P[5] / mine.d; bw = 0.5 * k; bh = 0.8 * k; } const ease = 1 - Math.exp(-11 * dt);
    for (let i = 0; i < order.length; i++) {
      const t = tags[order[i]]; if (!t.seen) break; if (mine && t !== mine && (t.x - mine.x) ** 2 + (t.y - mine.y) ** 2 + (t.z - mine.z) ** 2 < 25) near++; if (t.row < 0) continue;
      const hw = t.w * 0.5 * UNIT * t.s, hh = H_PLANK * 0.5 * t.s, cy = t.sy + hh * 1.6; let worst = 0; const air = kept < CROWD ? 1 : 1.7;
      for (let k = 0; k < kept; k++) { const o = tags[this.kept[k]], ow = o.w * 0.5 * UNIT * o.s, oh = H_PLANK * 0.5 * o.s, dx = Math.min((hw + ow) * (air * 0.3 + 0.7) - Math.abs(t.sx - o.sx), 2 * hw, 2 * ow), dy = Math.min((hh + oh) * air - Math.abs(cy - o.sy - oh * 1.6), 2 * hh, 2 * oh); if (dx > 0 && dy > 0) worst = Math.max(worst, (dx * dy) / (4 * Math.min(hw * hh, ow * oh))); }
      const slack = (kept < CROWD ? 0.16 : 0) + (t.show > 0.5 ? 0.12 : 0), up = worst <= slack && t.d < 40; if (up) this.kept[kept++] = order[i];
      t.veil = 1; if (mine) { const dx = Math.min(hw + bw - Math.abs(t.sx - mine.sx), 2 * hw, 2 * bw), dy = Math.min(hh + bh - Math.abs(cy - mine.sy + bh), 2 * hh); if (dx > 0 && dy > 0) t.veil = 1 - 0.68 * smooth((dx * dy) / (4 * hw * hh) / 0.3); }
      t.show += ((up ? 1 : 0) - t.show) * ease; if (t.show < 0.01) t.show = 0;
    }
    this.crowd += (Math.min(1, near / 2) - this.crowd) * (1 - Math.exp(-4 * dt));

    // far to near, so the nearest ends up on top; then my marker; bubbles over everything
    for (let i = order.length - 1; i >= 0; i--) { const t = tags[order[i]]; if (!t.seen || !t.show) continue; const a = t.show * t.veil * t.fade * (1 - smooth((t.d - 28) / 11)); if (a > 0.01) this.name(t, a); }
    if (mine && mine.emo < 0) { const h = H_ARROW * mine.s, bob = 0.012 * Math.sin(this.time * 4.2); this.pic(mine, 1, mine.fade * (0.55 + 0.45 * this.crowd), 0, h + 0.012 + bob, h, 0, 0.06 * Math.sin(this.time * 2.1), 0.8); }
    for (let i = order.length - 1; i >= 0; i--) { const t = tags[order[i]]; if (t.seen && t.emo >= 0) this.bubble(t, narrow); }

    this.geo.instanceCount = this.n; this.group.visible = this.n > 0; if (!this.n) return;
    this.range.count = this.n * STRIDE; this.buf.updateRanges.length = 0; this.buf.updateRanges.push(this.range); this.buf.needsUpdate = true;
  }
  /** Drops the round's labels and frees the texture. */
  clear() { this.tags.length = 0; this.byId.clear(); this.map?.dispose(); this.map = null; for (const m of this.mats) m.uniforms.uMap.value = null; this.geo.instanceCount = this.n = 0; this.group.visible = false; }
  dispose() { this.clear(); this.scene.remove(this.group); this.geo.dispose(); for (const m of this.mats) m.dispose(); }

  private put(t: Tag, alpha: number, u0: number, v0: number, u1: number, v1: number, x: number, y: number, hw: number, hh: number, swing: number, spin: number, behind: number) {
    if (this.n >= CAP) return; const g = this.out, o = this.n++ * STRIDE;
    g[o] = t.x; g[o + 1] = t.y + HEAD; g[o + 2] = t.z; g[o + 3] = alpha; g[o + 4] = u0; g[o + 5] = v0; g[o + 6] = u1; g[o + 7] = v1; g[o + 8] = x; g[o + 9] = y; g[o + 10] = hw; g[o + 11] = hh; g[o + 12] = swing; g[o + 13] = spin; g[o + 14] = behind;
  }
  private name(t: Tag, alpha: number) {
    const k = UNIT * t.s * (0.8 + 0.2 * t.show), x = (t.row % 2) * NAME_W, y = PIC * 2 + (t.row >> 1) * NAME_H, H = this.atlasH;
    this.put(t, alpha, x / ATLAS_W, y / H, (x + t.w) / ATLAS_W, (y + NAME_H) / H, 0, (TIP - NAME_H / 2) * k, t.w * 0.5 * k, NAME_H * 0.5 * k, 0, 0, 0.32);
  }
  private pic(t: Tag, i: number, alpha: number, x: number, y: number, h: number, swing: number, spin: number, behind: number) {
    const u = ((i % 4) * PIC + 1) / ATLAS_W, v = ((i >> 2) * PIC + 1) / this.atlasH; this.put(t, alpha, u, v, u + (PIC - 2) / ATLAS_W, v + (PIC - 2) / this.atlasH, x, y, h, h, swing, spin, behind);
  }
  private bubble(t: Tag, narrow: number) {
    const T = t.emoT, left = LIFE - T, a = t.fade * (1 - smooth((t.d - 48) / 14)); if (a <= 0.01) return;
    const pop = left < 0.16 ? Math.max(0, left / 0.16) * (1.25 - (0.25 * left) / 0.16) : 1 - Math.exp(-8.5 * T) * Math.cos(21 * T), h = H_BUBBLE * narrow * clamp(Math.sqrt(9 / t.d), 0.42, 1.12) * pop, swing = 0.3 * Math.exp(-4.5 * T) * Math.sin(17 * T) + 0.03 * Math.sin(T * 4.5), lift = t.show * (TIP + 2) * UNIT * t.s;
    // each picture moves in character, inside its bubble
    let x = 0, y = 0, spin = 0, k = 1; const n = t.emo;
    if (n === 0) spin = 0.3 * Math.sin(T * 13); else if (n === 1) { y = 0.05 * Math.abs(Math.sin(T * 15)); spin = 0.1 * Math.sin(T * 7.5); } else if (n === 2) { spin = 0.09 * Math.sin(T * 6); y = -0.03 * Math.abs(Math.sin(T * 9)); }
    else if (n === 3) { x = 0.035 * Math.sin(T * 47); k = 1 + 0.07 * Math.sin(T * 12); } else if (n === 4) k = 1 + 0.16 * Math.max(0, Math.sin(T * 9)) ** 3; else { spin = 0.13 * Math.sin(T * 8); y = 0.05 * Math.abs(Math.sin(T * 8)); }
    this.pic(t, 0, a, 0.06 * h, lift + 0.95 * h, h, swing, 0, 0.85); this.pic(t, PICS.indexOf(EMOTES[n]), a, (0.06 + x) * h, lift + (1.05 + y) * h, h * 0.6 * k, swing, spin, 0.85);
  }
}
