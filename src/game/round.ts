import { Level } from '../kit/level';
import type { LevelDef } from '../levels/types';
import { Character, noInput, type Input } from '../physics/character';
import { BotBrain } from '../bots/brain';
import { makeRng } from '../core/rng';

export const STEP = 1 / 60;
export interface Entrant { id: number; name: string; isBot: boolean; skill: number }
export type Phase = 'ready' | 'play' | 'over';

/** One level played by some entrants. Headless and deterministic for a given seed + inputs. */
export class Round {
  level: Level; chars: Character[] = []; brains = new Map<number, BotBrain>();
  phase: Phase = 'ready'; timeLeft: number;
  safe: Character[] = []; out: Character[] = [];
  /** human inputs by character id, written by the app / network each frame */
  inputs = new Map<number, Input>();
  /** steps taken since the level was built */
  tick = 0;
  protected idle = noInput(); private party = noInput(); private fallen: Character[] = []; /** left for good, see leave() */ private left = new Set<Character>();

  constructor(public def: LevelDef, entrants: Entrant[], public quota: number, public seed = 1) {
    this.level = new Level(def, seed); this.timeLeft = def.duration;
    const rng = makeRng(seed * 7 + 3), slots = rng.shuffle(this.level.spawns.map((_, i) => i));
    entrants.forEach((e, i) => {
      const s = this.level.spawns[slots[i % slots.length]], c = new Character(e.id, e.name);
      c.isBot = e.isBot; c.reset(new Vec(s.x, s.y + 0.05, s.z), s.yaw); c.invuln = 0; this.chars.push(c);
      if (e.isBot) this.brains.set(e.id, new BotBrain(c, this.level, makeRng(seed * 131 + e.id * 17), e.skill));
    });
    this.level.world.characters = this.chars;
  }
  start() { this.phase = this.level.phase = 'play'; }
  get alive() { return this.chars.filter((c) => !c.finished && !c.eliminated); }

  step(dt = STEP) {
    const L = this.level, w = L.world; this.tick++;
    if (this.phase === 'play') { this.timeLeft = Math.max(0, this.timeLeft - dt); L.heat = 1 - this.timeLeft / this.def.duration; }
    L.step(dt);
    w.step((c) => (this.phase === 'over' && c.finished ? this.cheer(c) : this.phase !== 'play' ? this.idle : c.isBot ? this.brains.get(c.id)!.think(dt) : this.inputs.get(c.id) ?? this.idle), dt);
    for (const c of this.chars) {
      if (c.finished || c.eliminated) continue;
      if (c.remote) { // its owner handles falls and respawns; we only judge
        if (this.phase !== 'play') continue; if (L.def.kind === 'survival') { if (c.lost || c.pos.y < L.killY) this.fallen.push(c); } else if (L.def.kind === 'race' && c.active) this.progress(c); continue;
      }
      if (!c.active) { if ((c.respawnT -= dt) <= 0 && !c.remote) this.respawn(c); continue; }
      if (c.pos.y < L.killY) this.fallen.push(c);
      else if (L.def.kind === 'race' && this.phase === 'play') this.progress(c);
    }
    // whoever dropped furthest was off first, whatever their id
    if (this.fallen.length) { this.fallen.sort((a, b) => a.pos.y - b.pos.y || this.luck(a) - this.luck(b)); for (const c of this.fallen) this.fell(c); this.fallen.length = 0; }
    if (this.phase === 'play') this.judge();
  }
  protected cheer(c: Character): Input { this.party.jump = (this.level.t + c.id * 0.37) % 0.9 < 0.3; return this.party; }
  /** seeded tie-break, so nobody wins ties by player number */
  private luck(c: Character) { const x = Math.sin(this.seed * 12.9898 + c.id * 78.233) * 43758.5453; return x - Math.floor(x); }
  protected progress(c: Character) {
    const L = this.level, f = L.finish;
    for (let i = L.checkpoints.length - 1; i > c.checkpoint; i--) {
      const k = L.checkpoints[i], s = Math.sin(k.yaw), co = Math.cos(k.yaw), dx = c.pos.x - k.x, dz = c.pos.z - k.z;
      const side = dx * co - dz * s, fwd = -(dx * s + dz * co);
      if (Math.abs(side) < k.w / 2 + 1 && fwd > -1 && fwd < 6 && Math.abs(c.pos.y - k.y) < 5) { c.checkpoint = i; L.world.emit('checkpoint', c, 1); break; }
    }
    if (f && Math.abs(c.pos.x - f.x) < f.w / 2 && Math.abs(c.pos.z - f.z) < f.d / 2 && c.pos.y > f.y - 1 && c.pos.y < f.y + f.h && this.safe.length < this.quota) this.markSafe(c);
  }
  markSafe(c: Character) { c.finished = true; c.active = false; this.safe.push(c); c.place = this.safe.length; this.level.world.emit('finish', c, c.place); }
  /** Call worst first: the order gives everyone their final place. */
  markOut(c: Character) { c.eliminated = true; c.active = false; this.out.push(c); c.place = this.chars.length - this.out.length + 1; this.level.world.emit('out', c, 1); }
  protected fell(c: Character) {
    const w = this.level.world;
    if (this.level.def.kind === 'survival' && this.phase === 'play') { this.markOut(c); return; }
    if (this.phase === 'over') { c.active = false; c.respawnT = 1e9; return; }
    c.falls++; c.active = false; c.respawnT = 0.7; w.emit('fall', c, 1);
  }
  respawn(c: Character) {
    const L = this.level, k = L.checkpoints[c.checkpoint];
    if (k) { const off = (((c.id * 0.618) % 1) - 0.5) * k.w * 0.7; c.reset(new Vec(k.x + Math.cos(k.yaw) * off, k.y + 1.2, k.z - Math.sin(k.yaw) * off), k.yaw); }
    else { const s = L.spawns[c.id % L.spawns.length]; c.reset(new Vec(s.x, s.y + 1.2, s.z), s.yaw); }
    c.active = true; L.world.emit('respawn', c, 1);
  }
  private judge() {
    const kind = this.def.kind, alive = this.alive;
    // people left, and there is a place for everybody who stayed: nothing to play for any more
    if (this.left.size && kind !== 'survival' && alive.length + this.safe.length <= this.quota) { alive.sort((a, b) => this.rankKey(b) - this.rankKey(a)); return this.split(alive, alive.length); }
    if (kind === 'race') {
      if (this.safe.length >= this.quota || alive.length === 0) return this.end();
      if (this.timeLeft <= 0) { // time up: furthest along fill the remaining places
        alive.sort((a, b) => this.rankKey(b) - this.rankKey(a)); while (this.safe.length < this.quota && alive.length) this.markSafe(alive.shift()!); this.end();
      }
    } else if (kind === 'survival') {
      if (alive.length <= this.quota) {
        // several fell in the same step: bring back the latest so the quota is always met
        for (let i = this.out.length - 1; i >= 0 && alive.length + this.safe.length < this.quota; i--) { const c = this.out[i]; if (this.left.has(c)) continue; this.out.splice(i, 1); c.eliminated = false; this.markSafe(c); }
        for (const c of alive) this.markSafe(c); return this.end();
      }
      if (this.timeLeft <= 0) { alive.sort((a, b) => b.score - a.score || b.pos.y - a.pos.y || this.luck(a) - this.luck(b)); this.split(alive, this.def.final ? this.quota : alive.length); }
    } else if (this.timeLeft <= 0) { alive.sort((a, b) => b.score - a.score || this.luck(a) - this.luck(b)); this.split(alive, this.quota); }
  }
  /** Hand a character to the AI (its player left or went quiet), and back again. */
  toBot(c: Character, skill = 0.5) { if (!c.remote) return; c.remote = c.lost = false; c.isBot = true; const live = !c.finished && !c.eliminated; if (live) { const y = c.yaw; c.reset(c.pos.clone(), y); if (!c.active) { c.active = false; c.respawnT = 0.2; } } this.brains.set(c.id, new BotBrain(c, this.level, makeRng(this.seed * 131 + c.id * 17 + this.tick), skill)); }
  /** Its player went quiet and no bots are wanted: the body stays where it is and does nothing. */
  toIdle(c: Character) { if (!c.remote) return; c.remote = c.lost = c.isBot = false; if (c.finished || c.eliminated) return; const y = c.yaw, up = c.active; c.reset(c.pos.clone(), y); if (!up) c.respawnT = 0.2; }
  /** Its player is not coming back and no bots are wanted. Somebody has to win, so the last one standing gets through all the same. */
  leave(c: Character) { if (c.finished || c.eliminated || this.phase === 'over') return; this.toIdle(c); if (this.alive.length === 1 && !this.safe.length) this.markSafe(c); else { this.left.add(c); this.markOut(c); } }
  toRemote(c: Character) { c.remote = true; c.isBot = false; c.lost = false; this.brains.delete(c.id); }
  /** Higher = further along. Live positions for races, score for points. */
  rankKey(c: Character): number {
    if (c.finished) return 1e6 - c.place; if (this.def.kind !== 'race') return c.score;
    const f = this.level.finish!; return (c.checkpoint + 1) * 1000 - Math.hypot(f.x - c.pos.x, f.z - c.pos.z, (f.y - c.pos.y) * 2);
  }
  private split(best: Character[], n: number) { for (const c of best.slice(0, n)) this.markSafe(c); for (const c of best.slice(n).reverse()) this.markOut(c); this.end(); }
  protected end() {
    for (const c of this.alive.sort((a, b) => this.rankKey(a) - this.rankKey(b))) this.markOut(c);
    this.phase = this.level.phase = 'over'; if (this.def.kind !== 'race' || this.def.final) for (const c of this.safe) c.active = true;
  }
}
import { Vector3 as Vec } from 'three';
