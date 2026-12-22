import { Vector3 } from 'three';
import type { Collider } from './collider';
import { Character, TUNE, type Input } from './character';

export type EventKind = 'jump' | 'land' | 'dive' | 'bonk' | 'block' | 'bounce' | 'launch' | 'flutter' | 'plant' | 'unplant'
  | 'shove' | 'fall' | 'respawn' | 'finish' | 'out' | 'checkpoint' | 'score' | 'slam' | 'splash' | 'pop' | 'fire' | 'crumble';
/** Drained once per rendered frame by audio + fx. `who` is null for obstacle events. */
export interface GameEvent { kind: EventKind; who: Character | null; x: number; y: number; z: number; power: number }

const _c = new Vector3(), _n = new Vector3();
export class World {
  colliders: Collider[] = [];
  characters: Character[] = [];
  events: GameEvent[] = [];
  /** Online: a character simulated here tackled one simulated elsewhere. n points from a to b. */
  onTackle: ((a: Character, b: Character, nx: number, nz: number) => void) | null = null;

  emit(kind: EventKind, who: Character | null, power = 1, at?: { x: number; y: number; z: number }) {
    if (this.events.length > 400) return;
    const p = at ?? who!.pos;
    this.events.push({ kind, who, x: p.x, y: p.y, z: p.z, power });
  }
  near(p: Vector3, m: number, out: Collider[]) {
    out.length = 0;
    const cs = this.colliders;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (c.enabled && p.x + m > c.min.x && p.x - m < c.max.x && p.z + m > c.min.z && p.z - m < c.max.z && p.y + m + 0.6 > c.min.y && p.y - m < c.max.y) out.push(c);
    }
  }
  /** Everything a character at p could meet this step within m metres, counting how far moving things swept. */
  gather(p: Vector3, m: number, out: Collider[]) {
    out.length = 0; const cs = this.colliders, r = TUNE.radius + m, top = TUNE.height + m;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i], k = c.reach;
      if (c.enabled && p.x + r + k > c.min.x && p.x - r - k < c.max.x && p.z + r + k > c.min.z && p.z - r - k < c.max.z && p.y + top + k > c.min.y && p.y - m - k < c.max.y) out.push(c);
    }
  }
  private under: Collider[] = [];
  /** The solid directly below somebody standing at p. */
  floorUnder(p: Vector3): Collider | null {
    this.gather(p, 0.3, this.under); let best = TUNE.radius + 0.3, hit: Collider | null = null; _c.set(p.x, p.y + TUNE.radius, p.z);
    for (const c of this.under) { if (c.sensor) continue; const d = c.distance(_c, _n); if (d < best && _n.y > TUNE.groundNormal) { best = d; hit = c; } } return hit;
  }
  step(inputs: (c: Character) => Input, dt: number) {
    // a body whose owner stopped calling move() has stopped
    for (const c of this.colliders) { if (c.reach > 0 && !c.fresh) c.place(c.pos, c.quat); c.fresh = false; }
    const cs = this.characters;
    for (const c of cs) if (c.active && !c.remote) c.step(this, inputs(c), dt);
    this.bump();
  }
  private px: number[] = []; private pz: number[] = [];
  /** Characters shove, dive-tackle and head-hop each other. */
  private bump() {
    const cs = this.characters, D = TUNE.radius * 2, H = TUNE.height, px = this.px, pz = this.pz;
    for (let i = 0; i < cs.length; i++) px[i] = pz[i] = 0;
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i]; if (!a.active) continue;
      for (let j = i + 1; j < cs.length; j++) {
        const b = cs[j]; if (!b.active) continue;
        const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, dz = b.pos.z - a.pos.z;
        if (Math.abs(dy) > H || Math.abs(dx) > D || Math.abs(dz) > D) continue;
        const d = Math.sqrt(dx * dx + dz * dz); if (d >= D) continue;
        if (Math.abs(dy) > H * 0.68) { // stomp
          const top = dy > 0 ? b : a, bot = dy > 0 ? a : b;
          if (!top.grounded && top.vel.y < 0 && top.vel.y < bot.vel.y - 1 && !top.remote) {
            if (!top.hop()) continue; this.emit('bounce', top, 7);
            // slide off, or one landing turns into a pogo stick
            const k = ((dy > 0 ? 1 : -1) * 2.5) / (d || 1); top.vel.x += dx * k; top.vel.z += dz * k; if (!bot.grounded && bot.vel.y > 0) bot.vel.y = 0;
          }
          continue;
        }
        const ia = a.remote || a.mode === 'plant' ? 0 : 1, ib = b.remote || b.mode === 'plant' ? 0 : 1, sum = ia + ib;
        if (sum === 0) continue;
        // exactly on top of each other: pick a direction from the ids so a stack bursts outward, the same way every time
        let nx = 1, nz = 0; if (d > 1e-3) { nx = dx / d; nz = dz / d; } else { const t = a.id * 2.4 + b.id * 1.1; nx = Math.cos(t); nz = Math.sin(t); }
        const pen = (D - d) * 0.5;
        px[i] -= (nx * pen * ia) / sum; pz[i] -= (nz * pen * ia) / sum;
        px[j] += (nx * pen * ib) / sum; pz[j] += (nz * pen * ib) / sum;
        const rel = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
        if (rel <= 0) continue;
        const ta = rel > 6 && (a.mode === 'dive' || a.mode === 'slide'), tb = rel > 6 && (b.mode === 'dive' || b.mode === 'slide');
        let hitA = false, hitB = false;
        // whoever simulates the tackler decides, so a hit is never judged twice
        if (ta && !a.remote) { if (b.remote) this.onTackle?.(a, b, nx, nz); else hitB = b.bonk(this, nx, nz, 7, 4); }
        if (tb && !b.remote) { if (a.remote) this.onTackle?.(b, a, -nx, -nz); else hitA = a.bonk(this, -nx, -nz, 7, 4); }
        if (hitB) this.emit('shove', a, rel); if (hitA) this.emit('shove', b, rel);
        // the one who got tackled already has a new velocity; the tackler gives up speed. Diving into a rooted body rebounds.
        const e = (ta && b.mode === 'plant') || (tb && a.mode === 'plant') ? 1.35 : 0.62, imp = rel * e;
        if (!hitA) { a.vel.x -= (nx * imp * ia) / sum; a.vel.z -= (nz * imp * ia) / sum; }
        if (!hitB) { b.vel.x += (nx * imp * ib) / sum; b.vel.z += (nz * imp * ib) / sum; }
      }
    }
    // bounded per step, so a pile spreads instead of exploding
    for (let i = 0; i < cs.length; i++) {
      const l = Math.sqrt(px[i] * px[i] + pz[i] * pz[i]); if (l < 1e-6) continue;
      const k = Math.min(1, 0.12 / l); cs[i].shift(this, px[i] * k, pz[i] * k);
    }
  }
}
