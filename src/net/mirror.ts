import { Round, STEP, type Entrant } from '../game/round';
import type { LevelDef } from '../levels/types';
import { TUNE, type Character } from '../physics/character';
import { Ghost } from './ghost';
import { GroundIndex, NO_WISH, type CharState, type SnapState } from './protocol';

/**
 * A client's copy of the server's round. Obstacles run from the shared clock, `me` is simulated here for zero input lag,
 * and everyone else is projected from the server's reports to the present. It never decides who is safe or out.
 */
export class MirrorRound extends Round {
  G: GroundIndex; me: Character | null; private ghosts = new Map<number, Ghost>();
  /** we were gone too long and a bot has our body: watch it like anybody else's until the server hands it back */
  away = false; /** last tick we stood planted */ plantedAt = -999;
  constructor(def: LevelDef, field: Entrant[], quota: number, seed: number, myId: number, private startTick: number) {
    super(def, field.map((e) => ({ ...e, isBot: false })), quota, seed);
    this.G = new GroundIndex(this.level); this.me = this.chars.find((c) => c.id === myId) ?? null;
    for (const c of this.chars) { c.remote = c !== this.me; c.isBot = field.find((e) => e.id === c.id)!.isBot; }
  }
  override step(dt = STEP) {
    const L = this.level, w = L.world, me = this.me; this.tick++;
    if (this.phase === 'ready' && this.tick >= this.startTick) this.start();
    if (this.phase === 'play') { this.timeLeft = Math.max(0, this.timeLeft - dt); L.heat = 1 - this.timeLeft / this.def.duration; }
    L.step(dt);
    for (const c of this.chars) if (c.remote) { const g = this.ghosts.get(c.id); if (g && (c !== me || this.away)) g.step(); else { c.prev.copy(c.pos); c.prevYaw = c.yaw; if (c.grounded && c.ground?.reach) c.ground.carry(c.pos); } }
    const soft = me && !me.remote && me.active ? this.soften(me) : 0;
    w.step((c) => (this.phase === 'over' && c.finished ? this.cheer(c) : this.phase !== 'play' ? this.idle : this.inputs.get(c.id) ?? this.idle), dt);
    for (let i = 0; i < soft; i++) this.eased[i].c.vel.set(this.eased[i].x, this.eased[i].y, this.eased[i].z);
    if (me?.mode === 'plant') this.plantedAt = this.tick;
    if (!me || this.away || me.finished || me.eliminated) return;
    if (!me.active) { if (!me.lost && (me.respawnT -= dt) <= 0) this.respawn(me); return; }
    if (me.pos.y < L.killY) {
      if (this.def.kind === 'survival' && this.phase === 'play') { me.lost = true; me.active = false; } else this.fell(me); // the server confirms who is out
    } else if (this.def.kind === 'race' && this.phase === 'play') this.progress(me);
  }
  /** Finishing is the server's call. */
  override markSafe(c: Character) { if (this.trusted) super.markSafe(c); }
  private trusted = false;

  /** Two bodies share a bump, but a remote one cannot give way here. Halve what we feel, or everybody online shoves twice as hard. */
  private soften(me: Character): number {
    let n = 0; if (me.mode === 'dive' || me.mode === 'slide') return 0;
    for (const c of this.chars) {
      if (!c.remote || !c.active || c.mode === 'dive' || c.mode === 'slide') continue; const dx = c.pos.x - me.pos.x, dz = c.pos.z - me.pos.z, d = Math.hypot(dx, dz); if (d > TUNE.radius * 2 + 0.3 || d < 1e-3 || Math.abs(c.pos.y - me.pos.y) > TUNE.height) continue;
      const close = ((me.vel.x - c.vel.x) * dx + (me.vel.z - c.vel.z) * dz) / d; if (close <= 0) continue; const e = (this.eased[n] ??= { c, x: 0, y: 0, z: 0 }); n++; e.c = c; e.x = c.vel.x; e.y = c.vel.y; e.z = c.vel.z; c.vel.x += (dx / d) * close * 0.5; c.vel.z += (dz / d) * close * 0.5;
    }
    return n;
  }
  private eased: { c: Character; x: number; y: number; z: number }[] = [];
  /** The server moves our body itself: reports from players are always a little old, a bot's are not. */
  get replaced() { const g = this.me && this.ghosts.get(this.me.id); return !!g && g.s.active && g.s.age === 0 && (this.away || g.shownFrom(this.me!.pos) > 1.5); }
  /** My dive hit c on this screen. */
  tackled(c: Character, nx: number, nz: number) { this.ghosts.get(c.id)?.knock(nx, nz); }

  receive(r: SnapState, tick: number) {
    const c = this.chars.find((x) => x.id === r.id); if (!c) return; const s: CharState = { ...r, cp: r.cp ?? c.checkpoint, score: r.score ?? c.score };
    c.score = s.score;
    if (s.finished && !c.finished) { this.trusted = true; const was = c.active; super.markSafe(c); this.trusted = false; if (this.phase === 'over' && (this.def.kind !== 'race' || this.def.final)) c.active = was; c.place = s.place; }
    if (s.eliminated && !c.eliminated && !c.finished) { this.markOut(c); c.place = s.place; }
    let g = this.ghosts.get(c.id); if (!g) this.ghosts.set(c.id, (g = new Ghost(c, s, this)));
    if (c === this.me && !this.away) { g.s = s; return; }
    c.checkpoint = s.cp; if (tick > g.seen) g.receive(s, tick);
  }
  /** The server's final word on this round. */
  settle(safe: number[], out: number[]) {
    const by = (id: number) => this.chars.find((c) => c.id === id);
    for (const id of out) { const c = by(id); if (c && !c.eliminated && !c.finished) this.markOut(c); }
    for (const id of safe) { const c = by(id); if (c && !c.finished) { if (c.eliminated) { c.eliminated = false; this.out = this.out.filter((x) => x !== c); } this.receive({ ...(this.ghosts.get(id)?.s ?? blank(id)), finished: true, active: true, place: safe.indexOf(id) + 1 }, this.tick); } }
    out.forEach((id, i) => { const c = by(id); if (c) c.place = this.chars.length - i; });
    this.phase = this.level.phase = 'over'; if (this.def.kind !== 'race' || this.def.final) for (const c of this.safe) { c.active = true; c.lost = false; }
  }
}
const blank = (id: number): CharState => ({ id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, modeT: 0, plant: 1, cp: -1, place: 0, score: 0, age: 0, wish: NO_WISH });
