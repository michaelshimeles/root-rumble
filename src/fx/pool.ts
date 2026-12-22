import { type BufferGeometry, DynamicDrawUsage, InstancedInterleavedBuffer, InterleavedBufferAttribute, type Material, Mesh } from 'three';
import { instanced, Q } from './shapes';

/** Offsets into one particle's state. */
export const PX = 0, PY = 1, PZ = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, S0 = 8, S1 = 9, ATTACK = 10, RELEASE = 11, FADE = 12, GRAV = 13, DRAG = 14, ANG = 15, SPIN = 16,
  AX = 17, AY = 18, AZ = 19, FLOOR = 20, BOUNCE = 21, MODE = 22, HX = 23, HY = 24, HZ = 25, SWAY = 26, PHASE = 27, R = 28, G = 29, B = 30, ALPHA = 31, SHAPE = 32, P = 33, QQ = 34, W = 35, STRETCH = 36;
const STRIDE = 37, OUT = 16;
/** MODE values */
export const FREE = 0, AMBIENT = 1, BUZZ = 2;
export const NO_FLOOR = -1e9;
/** Half size of the box of ambient drift that travels with the camera. */
export const BOX = [13, 5.5, 13];
export type Rand = () => number;

/** Fixed-size particle set drawn with one instanced call. Integrates on the CPU, in place, with no allocation. */
export class Pool {
  n = 0; s: Float32Array; mesh: Mesh; ambient = 0;
  private out: Float32Array; private buf: InstancedInterleavedBuffer; private geo; private range = { start: 0, count: 0 }; private recycle = 0;

  /** aligned: iB carries the flight direction instead of a spin axis. */
  constructor(public cap: number, base: BufferGeometry, public material: Material, private kind: 'spin' | 'aligned' | 'quad', order: number, private rand: Rand) {
    this.s = new Float32Array(cap * STRIDE); this.out = new Float32Array(cap * OUT);
    this.buf = new InstancedInterleavedBuffer(this.out, OUT, 1); this.buf.setUsage(DynamicDrawUsage);
    this.geo = instanced(base); (['iA', 'iB', 'iC', 'iD'] as const).forEach((k, i) => this.geo.setAttribute(k, new InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.mesh = new Mesh(this.geo, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.matrixAutoUpdate = false; this.mesh.raycast = () => {};
  }
  /** Offset of a fresh particle. When full, the oldest non-ambient ones are reused. */
  add(): number {
    if (this.n < this.cap) return this.n++ * STRIDE;
    for (let i = 0; i < this.cap; i++) { const o = (this.recycle++ % this.cap) * STRIDE; if (this.s[o + MODE] !== AMBIENT) return o; }
    return 0;
  }
  clear(mode = -1) { const s = this.s; for (let i = 0; i < this.n; i++) if (mode < 0 || s[i * STRIDE + MODE] === mode) s[i * STRIDE + AGE] = 1e9; }

  update(dt: number, cx: number, cy: number, cz: number) {
    const s = this.s, g = this.out, quad = this.kind === 'quad', aligned = this.kind === 'aligned', rand = this.rand; let w = 0; this.recycle = 0; this.ambient = 0;
    for (let i = 0; i < this.n; i++) {
      let o = i * STRIDE; const age = (s[o + AGE] += dt), life = s[o + LIFE]; if (age >= life) continue;
      if (w !== i) { s.copyWithin(w * STRIDE, o, o + STRIDE); o = w * STRIDE; }
      const d = w++ * OUT, mode = s[o + MODE], shape = s[o + SHAPE], t = Math.max(0, age / life); let size = 0;
      if (mode === AMBIENT) {
        this.ambient++; const sw = s[o + SWAY], ph = s[o + PHASE] + age * 0.9;
        let rx = s[o] + (s[o + VX] + Math.sin(ph) * sw) * dt - cx, ry = s[o + 1] + (s[o + VY] + Math.sin(ph * 1.7) * sw * 0.4) * dt - cy, rz = s[o + 2] + (s[o + VZ] + Math.cos(ph * 0.8) * sw) * dt - cz;
        rx -= 2 * BOX[0] * Math.round(rx / (2 * BOX[0])); ry -= 2 * BOX[1] * Math.round(ry / (2 * BOX[1])); rz -= 2 * BOX[2] * Math.round(rz / (2 * BOX[2]));
        s[o] = rx + cx; s[o + 1] = ry + cy; s[o + 2] = rz + cz; s[o + ANG] += s[o + SPIN] * dt;
        const edge = 1 - Math.max(Math.abs(rx) / BOX[0], Math.abs(ry) / BOX[1], Math.abs(rz) / BOX[2]); size = s[o + S0] * Math.min(1, edge * 4) * Math.min(1, age * 1.5);
      } else if (age >= 0) {
        if (mode === BUZZ) {
          s[o + VX] += ((s[o + HX] - s[o]) * 16 + (rand() - 0.5) * 130) * dt; s[o + VY] += ((s[o + HY] - s[o + 1]) * 16 + (rand() - 0.5) * 90) * dt; s[o + VZ] += ((s[o + HZ] - s[o + 2]) * 16 + (rand() - 0.5) * 130) * dt;
        }
        const k = 1 / (1 + s[o + DRAG] * dt); s[o + VX] *= k; s[o + VY] = (s[o + VY] - s[o + GRAV] * dt) * k; s[o + VZ] *= k;
        const sw = s[o + SWAY] * Math.min(1, age * 2), ph = s[o + PHASE] + age * 3.4;
        s[o] += (s[o + VX] + Math.sin(ph) * sw) * dt; s[o + 1] += s[o + VY] * dt; s[o + 2] += (s[o + VZ] + Math.cos(ph * 1.13) * sw) * dt; s[o + ANG] += s[o + SPIN] * dt;
        const pop = s[o + ATTACK] > 0 ? Math.min(1, t / s[o + ATTACK]) : 1, rel = s[o + RELEASE] > 0 ? Math.min(1, (1 - t) / s[o + RELEASE]) : 1, e = 1 - (1 - t) ** 3, back = pop < 1 ? 1 + 2.4 * (pop - 1) ** 3 + 1.4 * (pop - 1) ** 2 : 1;
        size = (s[o + S0] + (s[o + S1] - s[o + S0]) * e) * Math.max(0, back) * rel * (2 - rel);
        const fl = s[o + FLOOR] + (quad ? 0 : size * 0.4);
        if (s[o + 1] < fl && s[o + VY] < 0 && s[o + FLOOR] > NO_FLOOR) {
          if (s[o + BOUNCE] < 0) s[o + AGE] = 1e9; // droplets die on the surface
          s[o + 1] = fl; s[o + VY] *= -s[o + BOUNCE]; s[o + VX] *= 0.62; s[o + VZ] *= 0.62; s[o + SPIN] *= 0.5; s[o + SWAY] = 0;
          if (s[o + VY] < 0.5) { s[o + VY] = 0; s[o + SPIN] = 0; }
        }
      }
      g[d] = s[o]; g[d + 1] = s[o + 1]; g[d + 2] = s[o + 2]; g[d + 3] = size;
      let ax = s[o + AX], ay = s[o + AY], az = s[o + AZ], b3 = s[o + ANG];
      if ((aligned && mode !== AMBIENT) || (quad && shape === Q.STREAK)) {
        const v = Math.hypot(s[o + VX], s[o + VY], s[o + VZ]); if (v > 0.3) { ax = s[o + AX] = s[o + VX] / v; ay = s[o + AY] = s[o + VY] / v; az = s[o + AZ] = s[o + VZ] / v; }
        b3 = 1 + Math.min(1.2, v * s[o + STRETCH]);
      } else if (aligned) b3 = 1;
      g[d + 4] = ax; g[d + 5] = ay; g[d + 6] = az; g[d + 7] = b3;
      g[d + 8] = s[o + R]; g[d + 9] = s[o + G]; g[d + 10] = s[o + B]; g[d + 11] = s[o + ALPHA] * (s[o + FADE] > 0 && mode !== AMBIENT ? Math.min(1, (1 - t) / s[o + FADE]) : 1);
      g[d + 12] = shape; g[d + 13] = quad ? t : s[o + P]; g[d + 14] = quad ? s[o + P] * (shape === Q.STREAK ? 1 - t * 0.7 : 1) : s[o + QQ]; g[d + 15] = s[o + W];
    }
    this.n = w; this.geo.instanceCount = w;
    if (w > 0) { this.range.start = 0; this.range.count = w * OUT; this.buf.updateRanges.length = 0; this.buf.updateRanges.push(this.range); this.buf.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); this.material.dispose(); }
}
