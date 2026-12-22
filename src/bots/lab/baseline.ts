import { Vector3 } from 'three';
import type { Level } from '../../kit/level';
import { noInput, type Character, type Input } from '../../physics/character';
import type { Rng } from '../../core/rng';
const _n = new Vector3(), _p = new Vector3(), _sv = new Vector3();
/** The brain the project started with, kept so run.ts can print before/after numbers. */
export class BotBrain {
  inp: Input = noInput();
  node = 0; private off = 0; private stuck = 0; private last = new Vector3(); private hold = 0; private diveT = 0; private patience = 0; private lastCp = -1; private wander = new Vector3(); private wanderT = 0;
  constructor(public c: Character, public level: Level, public rng: Rng, /** 0..1 */ public skill = 0.5) { this.off = rng.range(-1, 1); }
  think(dt: number): Input {
    const { c, level: L, inp, rng } = this; inp.dive = false; inp.plant = false; this.hold -= dt; this.diveT -= dt;
    if (L.phase !== 'play') { inp.mx = inp.mz = 0; inp.jump = false; return inp; }
    let tx = c.pos.x, tz = c.pos.z, wait = false;
    if (L.nav.length) {
      if (this.lastCp !== c.falls) { this.lastCp = c.falls; let bd = 1e9; L.nav.forEach((n, i) => { const d = Math.hypot(n.x - c.pos.x, (n.y - c.pos.y) * 2, n.z - c.pos.z); if (d < bd) { bd = d; this.node = i; } }); }
      const n = L.nav[this.node], ox = this.off * (n.spread ?? 1.2); tx = n.x + ox; tz = n.z;
      const d = Math.hypot(tx - c.pos.x, tz - c.pos.z), jumpy = n.act && n.act !== 'run';
      // jump nodes mark the take-off edge: leave only once level with it, measured along the way to the next node
      const m = L.nav[(n.next ?? [this.node + 1])[0]] ?? n, hx = m.x - n.x, hz = m.z - n.z, hl = Math.hypot(hx, hz) || 1;
      const along = ((c.pos.x - n.x) * hx + (c.pos.z - n.z) * hz) / hl;
      if (jumpy ? along > -0.35 && d < 3.5 && Math.abs(c.pos.y - n.y) < 1.5 && (c.grounded || along > 1) : d < (n.r ?? 1.6)) {
        this.patience += dt;
        if (n.go && !n.go(L.t) && this.patience < 6 && !rng.chance((1 - this.skill) * 0.012)) wait = true;
        else {
          const nx = n.next ?? [this.node + 1], k = rng.pick(nx); this.patience = 0;
          if (n.act === 'jump') this.hold = 0.5; else if (n.act === 'flutter') this.hold = 1.3; else if (n.act === 'dive') { this.hold = 0.2; this.diveT = 0.3; }
          if (k < L.nav.length) this.node = k; this.off = rng.range(-1, 1);
        }
      }
    } else if (L.arena) {
      this.wanderT -= dt; const A = L.arena;
      if (this.wanderT < 0) {
        this.wanderT = rng.range(0.4, 1.4); const gs = A.goals?.(c) ?? [];
        if (gs.length) { gs.sort((a, b) => a.distanceToSquared(c.pos) - b.distanceToSquared(c.pos)); this.wander.copy(gs[Math.min(gs.length - 1, rng.int(0, 2))]); }
        else { const a = rng.range(0, 6.28), r = A.radius * Math.sqrt(rng()) * 0.8; this.wander.set(A.center.x + Math.sin(a) * r, 0, A.center.z + Math.cos(a) * r); }
      }
      tx = this.wander.x; tz = this.wander.z;
      for (const d of A.dangers?.(c) ?? []) { const dx = c.pos.x - d.x, dz = c.pos.z - d.z, l = Math.hypot(dx, dz); if (l < d.r + 1) { tx = c.pos.x + (dx / (l || 1)) * 6; tz = c.pos.z + (dz / (l || 1)) * 6; break; } }
    }
    let dx = tx - c.pos.x, dz = tz - c.pos.z; const l = Math.hypot(dx, dz);
    if (wait || l < 0.3) { inp.mx = l > 0.8 ? dx / l * 0.5 : 0; inp.mz = l > 0.8 ? dz / l * 0.5 : 0; } else { inp.mx = dx / l; inp.mz = dz / l; }
    // reactive: jump low sweeping things
    _p.copy(c.pos); _p.y += 0.7;
    if (c.grounded && this.hold < 0) for (const k of L.world.colliders) {
      if (!k.knock || !k.enabled || k.max.y > c.pos.y + 1.7 || k.min.y > c.pos.y + 1.1) continue;
      const d = k.distance(_p, _n); if (d > 4) continue;
      const v = k.pointVelocity(_p, _sv).dot(_n) - (c.vel.x * _n.x + c.vel.z * _n.z);
      if (v > 1 && d / v < 0.3 && rng.chance(0.25 + this.skill * 0.6)) { this.hold = 0.4; break; }
    }
    // stuck
    this.stuck += dt; if (this.stuck > 1.2) { if (!wait && this.last.distanceTo(c.pos) < 0.8 && l > 1) { this.hold = 0.35; this.off = rng.range(-1, 1); } this.last.copy(c.pos); this.stuck = 0; }
    inp.jump = this.hold > 0; if (this.diveT > 0 && this.diveT < 0.12) inp.dive = true;
    return inp;
  }
}
