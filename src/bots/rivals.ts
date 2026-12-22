/** Shoving: is that rival worth a dive, do I survive it, and whose turn is it to be picked on? One per level, shared by every bot in it. */
import type { Level } from '../kit/level';
import { TUNE, type Character } from '../physics/character';
import { senseFor, type Sense } from './sense';

const NONE = -Infinity, LUNGE = TUNE.diveSpeed, AIR = (2 * TUNE.diveUp) / TUNE.gravity, TOUCH = 0.85;
/** speed a tackler has left after hitting somebody who was free to move */
const KEEP = LUNGE * 0.69;

export class Rivals {
  private S: Sense; private n = new Map<Character, number>(); private until = new Map<Character, number>(); private by = new Map<Character, Character>();
  /** last judge() or edgeOf(): unit direction, and seconds to contact */
  ux = 0; uz = 0; eta = 0;
  constructor(public L: Level) { this.S = senseFor(L); }
  /** How many are still in it. */
  get left() { let n = 0; for (const c of this.L.world.characters) if (!c.finished && !c.eliminated) n++; return n; }
  /** Nobody gets picked on twice in a row, and never by two at once. The person playing counts like anybody else. */
  fair(me: Character, o: Character): number {
    if ((this.until.get(o) ?? -1) > this.L.t && this.by.get(o) !== me) return -9;
    let sum = 0, k = 0; for (const c of this.L.world.characters) if (c.active) { sum += this.n.get(c) ?? 0; k++; } return -0.6 * Math.max(-1, (this.n.get(o) ?? 0) - sum / (k || 1));
  }
  claim(me: Character, o: Character, secs: number, struck: boolean) { this.by.set(o, me); this.until.set(o, this.L.t + secs); if (struck) this.n.set(o, (this.n.get(o) ?? 0) + 1); }
  private floor(x: number, y: number, z: number, down = 2.4) { return this.S.ground(x, z, y + 1, down + 1) !== NONE; }
  /**
   * Worth of diving at o right now: 0 = no, up to about 1 = straight over the edge. Sets ux, uz, eta.
   * vx, vz = speed of the floor we both ride on. careful = also survive a miss.
   */
  judge(me: Character, o: Character, vx: number, vz: number, careful: boolean): number {
    const p = me.pos, rx = o.pos.x - p.x, rz = o.pos.z - p.z, ox = o.vel.x - vx, oz = o.vel.z - vz; let t = 0.15, x = rx, z = rz, d = 1;
    for (let i = 0; i < 3; i++) { x = rx + ox * t; z = rz + oz * t; d = Math.hypot(x, z) || 1; t = Math.max(0, d - TOUCH) / LUNGE; }
    if (d < 1.2 || d > 4.4) return 0; const ux = x / d, uz = z / d, at = (q: number) => this.floor(p.x + ux * q, p.y, p.z + uz * q); this.ux = ux; this.uz = uz; this.eta = t;
    // where I come down after hitting: a hop out of the slide saves the rest
    const land = t < AIR ? d - TOUCH + (AIR - t) * KEEP : AIR * LUNGE; if (!at(land) || !at(land + 0.8) || (careful && (!at(AIR * LUNGE) || !at(AIR * LUNGE + 0.7)))) return 0;
    const gone = (q: number) => !this.floor(p.x + x + ux * q, o.pos.y, p.z + z + uz * q, 3); return (gone(1.9) ? 0.6 : 0) + (gone(2.8) ? 0.4 : 0);
  }
  /** Which way is the nearest drop from here? Returns its distance (9 = none near) and sets ux, uz. */
  edgeOf(x: number, y: number, z: number, turn: number): number {
    for (const r of [1.3, 2.3]) for (let i = 0; i < 7; i++) { const a = turn + (i / 7) * 6.283, ux = Math.sin(a), uz = Math.cos(a); if (!this.floor(x + ux * r, y, z + uz * r)) { this.ux = ux; this.uz = uz; return r; } }
    return 9;
  }
  /** How packed a landing spot is `t` seconds from now, 0 = free. Only heads low enough to come down on count. */
  packed(me: Character, x: number, y: number, z: number, t: number): number {
    let n = 0; const k = Math.min(t, 0.4); for (const o of this.L.world.characters) { if (o === me || !o.active || o.pos.y > y + 0.4 || o.pos.y < y - 6) continue; const dx = o.pos.x + o.vel.x * k - x, dz = o.pos.z + o.vel.z * k - z, d2 = dx * dx + dz * dz; if (d2 < 1.21) n += 1.15 - Math.sqrt(d2); } return n;
  }
}
const cache = new WeakMap<Level, Rivals>();
export const rivalsFor = (L: Level) => { let r = cache.get(L); if (!r) cache.set(L, (r = new Rivals(L))); return r; };
