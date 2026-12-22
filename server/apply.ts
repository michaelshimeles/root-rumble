import { BufferGeometry, Quaternion, Vector3, type Mesh } from 'three';
import type { LevelDef } from '../src/levels/types';
import { Round, STEP, type Entrant } from '../src/game/round';
import { TUNE, type Character } from '../src/physics/character';
import type { Collider } from '../src/physics/collider';
import type { CharState, GroundIndex } from '../src/net/protocol';

/**
 * What honest play looks like, measured over all levels with 24 bots (metres):
 * 0.25 s 7, 1 s 21, 2 s 33, 5 s 49, 10 s 80, 20 s 143 sideways; 0.25 s 9, 1 s 24, 2 s 28 upwards; at most 2.1 s in the air with
 * nothing within 1.6 m. The limits below leave about half as much again on top.
 */
const SPRINT = { rate: 14, max: 20 }, MARATHON = { rate: 9.5, max: 45 }, CLIMB = { rate: 12, max: 20 };
const REACH = 2.2, GLIDE = 3.5, FALL = 5.5, HOVER = 3;
/** Feet this close to something solid (metres from the centre of the lower ball) really touch it; nobody goes without for AFLOAT seconds. */
const TOUCH = 1.2, AFLOAT = 7;
/** A fall costs 0.7 s on the client. In a survival round nobody gets up again, except right at kickoff (ticks). */
const DOWN = 0.5, GRACE = 60;
/** A report may claim this much more speed than its positions show, sideways and up, because a launch shows in the speed first. */
const EXTRA = 6, LIFT = 16, TOP = 26;
/** Ticks: a dive with its slide lasts at most DIVE, and the next one starts no sooner than AGAIN after it. */
const DIVE = 130, AGAIN = 24;
/** A report may claim to be this many ticks ahead of us (clock error) or behind (it sat in a queue). */
const AHEAD = 30, BEHIND = 180;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const _p = new Vector3(), _v = new Vector3(), _l = new Vector3(), _n = new Vector3(), _c = new Vector3(), _at = new Vector3(), _q = new Quaternion(), near: Collider[] = [];
/** ticks we remember where moving things were */
const PAST = BEHIND + 4;

const NOTHING = new BufferGeometry(), LONG = 96;
/** Where a character was lately and when, so that things two people did at different delays can be compared. */
export class Trail {
  private at = new Float64Array(LONG * 4); private n = 0;
  clear() { this.n = 0; }
  get last() { return this.n ? this.at[((this.n - 1) % LONG) * 4] : -1e9; }
  add(tick: number, p: Vector3) { if (this.n && tick <= this.last) { if (tick < this.last) return; this.n--; } this.at.set([tick, p.x, p.y, p.z], (this.n++ % LONG) * 4); }
  /** Visit positions between two ticks, newest first. */
  each(from: number, to: number, f: (x: number, y: number, z: number, tick: number) => void) { for (let i = this.n - 1; i >= 0 && i > this.n - LONG; i--) { const o = (i % LONG) * 4, t = this.at[o]; if (t < from) return; if (t <= to) f(this.at[o + 1], this.at[o + 2], this.at[o + 3], t); } }
  /** Highest speed its positions show since a tick, sideways or up and down, measured over at least four ticks so trembling does not count. */
  speed(from: number, up = false) {
    let best = 0; const A = this.at, first = Math.max(0, this.n - LONG + 1);
    for (let i = this.n - 1, j = i; i > first; i--) { const a = (i % LONG) * 4; if (A[a] < from) break; j = Math.min(j, i - 1); while (j > first && A[a] - A[(j % LONG) * 4] < 4) j--; const b = (j % LONG) * 4, dt = A[a] - A[b]; if (dt < 4) break; best = Math.max(best, (up ? Math.abs(A[a + 2] - A[b + 2]) : Math.hypot(A[a + 1] - A[b + 1], A[a + 3] - A[b + 3])) / (dt * STEP)); }
    return best;
  }
}
/** The server's round: a player's run only counts if it went past the checkpoints. */
export class ServerRound extends Round {
  private moving = new Map<Collider, number>(); private past: Float32Array[];
  constructor(def: LevelDef, field: Entrant[], quota: number, seed: number) {
    super(def, field, quota, seed); for (const c of this.level.world.colliders) if (c.dynamic) this.moving.set(c, this.moving.size); this.past = Array.from({ length: PAST }, () => new Float32Array(this.moving.size * 7)); this.level.group.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).geometry = NOTHING; }); // shapes to look at: 11 MB a level that nobody here sees
  }
  /** tick at which play started */ kickoff = Infinity; private trails = new Map<Character, Trail>();
  trail(c: Character) { let t = this.trails.get(c); if (!t) this.trails.set(c, (t = new Trail())); return t; }
  override start() { super.start(); this.kickoff = this.tick; }
  /** Something solid within m metres of somebody standing at p. */
  solid(p: Vector3, m: number) { this.level.world.gather(p, m, near); _c.set(p.x, p.y + TUNE.radius, p.z); for (const k of near) if (!k.sensor && k.distance(_c, _n) < m) return true; return false; }
  override step(dt = STEP) {
    // whoever was down at kickoff and never got up is out, however quiet they are about it
    if (this.phase === 'play' && this.def.kind === 'survival' && this.tick > this.kickoff + GRACE + 90) for (const c of this.chars) if (c.remote && !c.active && !c.finished && !c.eliminated) c.lost = true;
    super.step(dt); for (const c of this.chars) if (c.active && !c.remote) this.trail(c).add(this.tick, c.pos); const a = this.past[this.tick % PAST]; for (const [c, i] of this.moving) { const p = c.pos, q = c.quat, o = i * 7; a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = q.x; a[o + 4] = q.y; a[o + 5] = q.z; a[o + 6] = q.w; } }
  /** Where a point fixed to a moving thing was at an earlier tick. */
  place(c: Collider, local: Vector3, tick: number, out: Vector3) { const i = this.moving.get(c); if (i === undefined || tick >= this.tick || tick <= this.tick - PAST || tick < 1) return out.copy(local).applyQuaternion(c.quat).add(c.pos); const a = this.past[tick % PAST], o = i * 7; return out.copy(local).applyQuaternion(_q.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6])).add(_n.set(a[o], a[o + 1], a[o + 2])); }
  private judged: Character | null = null; private was = -1; private skipped = new Map<Character, number>();
  /** Checkpoints a runner may miss in total. Levels let a good launch skip one now and then. */
  get slack() { return Math.max(1, Math.round(this.level.checkpoints.length * 0.4)); }
  private mayPass(c: Character, from: number, to: number) { const miss = to - from - 1; return miss <= 2 && miss + (this.skipped.get(c) ?? 0) <= this.slack; }
  /** Note a player's position. Called for every report, so a burst of late packets cannot jump over a checkpoint. */
  trace(c: Character) { if (this.phase === 'play' && this.def.kind === 'race' && c.active && !c.finished && !c.eliminated) this.progress(c); }
  protected override progress(c: Character) {
    if (!c.remote) return super.progress(c);
    const was = (this.was = c.checkpoint); this.judged = c; super.progress(c); this.judged = null;
    if (c.checkpoint > was + 1) { if (this.mayPass(c, was, c.checkpoint)) this.skipped.set(c, (this.skipped.get(c) ?? 0) + c.checkpoint - was - 1); else c.checkpoint = was; }
  }
  override markSafe(c: Character) {
    if (this.judged === c) { const K = this.level.checkpoints.length; if (K && !(this.mayPass(c, this.was, K) || (c.checkpoint === K - 1 && this.mayPass(c, this.was, K - 1)))) return; }
    super.markSafe(c);
  }
  /** Standing in the finish without having earned it. */
  unearned(c: Character) { const f = this.level.finish; return !!f && !c.finished && c.active && this.safe.length < this.quota && Math.abs(c.pos.x - f.x) < f.w / 2 && Math.abs(c.pos.z - f.z) < f.d / 2 && c.pos.y > f.y - 1 && c.pos.y < f.y + f.h; }
}

/** Checks one player's reports against what a rootling can do. Time comes from the reports' own ticks, so packets that arrive in a heap are fine. */
export class Guard {
  private sprint = SPRINT.max; private marathon = MARATHON.max; private climb = CLIMB.max;
  /** time of the last report */ tick: number; private spawn: Vector3;
  /** last time and place with something solid within reach */
  private footTick: number; private foot: Vector3; private lo: number; private hi: number; private hoverTick: number; private touchTick: number;
  /** caught flying: only a real landing counts as ground from now on */ private grounding = false;
  private ride = -1; private local = new Vector3(); /** where its last report put it, at the time of that report */ private last: Vector3;
  /** time of the last report on its feet, and how long after that we heard it was down */
  private upTick: number; private fellIn = 0;
  private diveAt = -1e9; private diveFrom = -1e9; private diveMode = ''; private diveT = 0; private tired = false; /** counts dives */ dives = 0;
  /** set while we wait for the player to adopt a position we sent */
  fixing = false;
  /** why the last report was turned down, for the log. 'soon' needs no answer: it will be right in a moment */
  why = '';
  constructor(private R: ServerRound, private c: Character, private G: GroundIndex) {
    this.tick = this.upTick = this.footTick = this.hoverTick = this.touchTick = R.tick; this.spawn = c.pos.clone(); this.foot = c.pos.clone(); this.last = c.pos.clone(); this.lo = this.hi = c.pos.y;
  }
  /** We moved it ourselves: measure from here on, and only believe reports from nearby. fresh: respawned or handed back. A mere correction does not end a flight. */
  moved(fixing: boolean, fresh: boolean) {
    const c = this.c, T = this.R.trail(c); this.fixing = fixing; this.ride = -1; this.foot.copy(c.pos); this.last.copy(c.pos); this.tick = this.upTick = Math.max(this.tick, this.R.tick); T.clear(); T.add(this.tick, c.pos);
    if (fresh) { this.footTick = this.hoverTick = this.touchTick = this.tick; this.lo = this.hi = c.pos.y; this.grounding = false; } else if (this.why === 'flight') this.grounding = true;
  }
  /** Is it in a dive, or was it a moment ago? */
  diving() { return !this.tired && this.tick - this.diveAt < 20 && this.tick - this.diveFrom < DIVE; }

  /** Adopt a report. False = not possible, the character stays where we had it. */
  take(s: CharState, tick: number): boolean {
    const R = this.R, c = this.c, L = R.level, still = L.def.kind === 'survival', no = (why: string) => { this.why = why; return false; }; let on = s.on >= 0 ? this.G.get(s.on) : undefined; if (s.on >= 0 && !on?.dynamic) return no('ride');
    // _p: where that is now. _at: where it was when the player saw it, which is what we measure steps with: the ride may have gone far since
    _l.set(s.x, s.y, s.z); _p.copy(_l); _at.copy(_l); _v.set(s.vx, s.vy, s.vz); if (on) { _p.applyQuaternion(on.quat).add(on.pos); R.place(on, _l, tick, _at); }
    // nobody rides a thing they are nowhere near: then it is just a place in the world
    if (on && on.distance(_c.set(_p.x, _p.y + TUNE.radius, _p.z), _n) > REACH) { on = undefined; _p.copy(_at); }
    const now = clamp(tick, R.tick - BEHIND, R.tick + AHEAD), dt = Math.max(0, now - this.tick) * STEP; this.tick = Math.max(this.tick, now); const since = (this.tick - this.upTick) * STEP;
    this.sprint = Math.min(SPRINT.max, this.sprint + SPRINT.rate * dt); this.marathon = Math.min(MARATHON.max, this.marathon + MARATHON.rate * dt); this.climb = Math.min(CLIMB.max, this.climb + CLIMB.rate * dt);

    if (this.fixing) { if (!s.active || Math.hypot(_p.x - c.pos.x, _p.z - c.pos.z) > 4 || Math.abs(_p.y - c.pos.y) > 4) return no('fixing'); this.fixing = false; }
    if (R.phase === 'ready' && Math.hypot(_p.x - this.spawn.x, _p.z - this.spawn.z) > 9) return no('early');
    // on the same platform only our own steps count, not where it carried us
    const same = on && this.ride === s.on, d = same ? Math.hypot(_l.x - this.local.x, _l.z - this.local.z) : Math.hypot(_at.x - this.last.x, _at.z - this.last.z), up = same ? 0 : _at.y - this.last.y;
    const tooFar = d > this.sprint || d > this.marathon || up > this.climb, late = still && R.phase === 'play' && this.tick > R.kickoff + GRACE;
    if (!s.active) {
      // it says it fell. That takes it nowhere: it stays where it last stood until it may get up again
      if (tooFar) return no(up > this.climb ? 'climb' : 'speed'); if (c.active) { c.falls++; c.active = false; this.fellIn = since; }
      // in a survival round there is no getting up. How deep it fell decides who was off first
      if (still && R.phase === 'play' && (s.lost || late)) { c.lost = true; c.pos.y = Math.min(c.pos.y, _p.y); } return true;
    }
    if (!c.active) {
      if (late) { c.lost = true; return no('soon'); } if (since < DOWN) return no('soon'); if (!this.mayRespawn(_p, this.fellIn)) return no('respawn'); this.stand(_p);
    } else if (since > 0.65 && !still && Math.hypot(_at.x - this.last.x, _at.z - this.last.z) > 8 && this.mayRespawn(_p, since - 0.65)) this.stand(_p); // a slow machine can fall and respawn between two reports
    else { if (tooFar) return no(up > this.climb ? 'climb' : 'speed'); this.sprint -= d; this.marathon -= d; if (up > 0) this.climb -= up; }
    if (R.phase === 'play' && !this.footed(s, on)) return no('flight');

    this.ride = on ? s.on : -1; this.local.copy(_l); this.last.copy(_at); this.upTick = this.tick; const T = R.trail(c); T.add(this.tick, _at); if (on) _v.add(on.pointVelocity(_p, _n));
    // others bounce off this speed, so it has to be one we have seen
    const flat = Math.hypot(_v.x, _v.z), most = Math.min(TOP, T.speed(this.tick - 24) + EXTRA), rise = T.speed(this.tick - 24, true) + LIFT; if (flat > most) { _v.x *= most / flat; _v.z *= most / flat; } _v.y = clamp(_v.y, -Math.max(rise, TUNE.maxFall), rise);
    c.prev.copy(c.pos); c.pos.copy(_p); c.vel.copy(_v); c.prevYaw = c.yaw; c.yaw = s.yaw; if (c.mode !== s.mode) c.setMode(s.mode); c.modeT = s.modeT; c.plantLeft = Math.min(s.plant, TUNE.plantMax);
    this.dive(s); c.active = true; c.lost = false; c.grounded = s.grounded; c.fluttering = s.fluttering; c.ground = s.grounded ? on ?? L.world.floorUnder(c.pos) : null; return true;
  }
  /** Back to where it last had something under its feet. */
  retreat(out: Vector3) { return out.copy(this.foot); }
  /** It starts over at p. */
  private stand(p: Vector3) { this.footTick = this.hoverTick = this.touchTick = this.tick; this.foot.copy(p); this.lo = this.hi = p.y; this.diveMode = ''; this.R.trail(this.c).clear(); }

  /** Tell one dive from the next. One that comes sooner than anybody can get up again does not count. */
  private dive(s: CharState) {
    const busy = s.mode === 'dive' || s.mode === 'slide'; if (busy) {
      if (!this.diveMode || (s.mode === 'dive' && (this.diveMode === 'slide' || s.modeT < this.diveT - 0.05))) { this.tired = this.tick - this.diveFrom < AGAIN; if (!this.tired) { this.dives++; this.diveFrom = this.tick; } }
      this.diveAt = this.tick; this.diveT = s.modeT;
    }
    this.diveMode = busy ? s.mode : '';
  }
  /**
   * Can this dive have hit b with (nx, nz) pointing at them? What the player saw of b was as old as both delays together, so b may have been
   * anywhere on its way since then, or a little beyond.
   * off: how far b was from where the hit says it was. may: how far that can honestly be. lunge: speed our own positions show along the hit. own: the same in any direction.
   */
  reach(b: Character, nx: number, nz: number) {
    const R = this.R, A = R.trail(this.c), B = R.trail(b), t = Math.max(this.tick, R.tick - 45), wait = clamp(R.tick - t, 0, 24) + (b.remote ? clamp(R.tick - B.last, 0, 24) : 0) + 5, x = this.last.x + nx * TUNE.radius * 2, z = this.last.z + nz * TUNE.radius * 2; let off = Infinity, lunge = 0;
    const see = (px: number, py: number, pz: number) => { if (Math.abs(py - this.last.y) < 3) off = Math.min(off, Math.hypot(px - x, pz - z)); };
    B.each(t - wait, t + 12, see); if (off === Infinity) see(b.pos.x, b.pos.y, b.pos.z);
    // fastest stretch of at least three ticks since just before the dive began
    const from = this.diveFrom - 5, X: number[] = []; A.each(from, Infinity, (px, _py, pz, k) => { X.push(px, pz, k); }); for (let i = 0; i < X.length; i += 3) for (let j = i + 3; j < X.length; j += 3) { const dt = (X[i + 2] - X[j + 2]) * STEP; if (dt < 0.045) continue; lunge = Math.max(lunge, ((X[i] - X[j]) * nx + (X[i + 1] - X[j + 1]) * nz) / dt); if (dt > 0.2) break; }
    const speed = Math.min(TOP, B.speed(t - wait - 12)); return { off, may: 1.6 + speed * Math.min(wait, 27) * STEP, lunge, speed, wait, own: A.speed(from) };
  }

  /** Respawns go to the start or to a checkpoint it reached. The next one counts too if it was all but there when it fell, `gap` seconds after we last saw it. */
  private mayRespawn(p: Vector3, gap: number) {
    const L = this.R.level, c = this.c, ks = L.checkpoints;
    for (let i = Math.min(c.checkpoint + 1, ks.length - 1); i >= 0; i--) {
      const k = ks[i]; if (i > c.checkpoint) {
        const dx = c.pos.x - k.x, dz = c.pos.z - k.z, s = Math.sin(k.yaw), o = Math.cos(k.yaw), side = Math.abs(dx * o - dz * s) - k.w / 2 - 1, ahead = -(dx * s + dz * o);
        if (Math.hypot(Math.max(0, side), Math.max(0, -1 - ahead, ahead - 6), Math.max(0, Math.abs(c.pos.y - k.y) - 5)) > 2 + 12 * Math.min(gap, 0.5)) continue;
      }
      if (Math.hypot(p.x - k.x, p.z - k.z) < k.w / 2 + 6 && Math.abs(p.y - k.y) < 6) return true;
    }
    return L.spawns.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 8 && Math.abs(p.y - q.y) < 6);
  }
  /** False for somebody who has been up in the air for longer than any jump, launch or fall lasts. */
  private footed(s: CharState, on: Collider | undefined): boolean {
    const y = _p.y, R = this.R, touch = R.solid(_p, TOUCH); if (touch) { this.touchTick = this.tick; if (s.grounded) this.grounding = false; } let ok = !this.grounding && (touch || !!on || R.solid(_p, REACH));
    // somebody else is as good as a floor, as long as they are not in the air themselves
    if (!ok && !this.grounding) for (const o of R.chars) if (o !== this.c && o.active && Math.abs(o.pos.y - y) < 3 && Math.hypot(o.pos.x - _p.x, o.pos.z - _p.z) < 2 && R.solid(o.pos, REACH)) { ok = true; break; }
    // floating at one height above a floor is not falling either
    this.lo = Math.min(this.lo, y); this.hi = Math.max(this.hi, y); if ((s.grounded && touch) || this.hi - this.lo > 0.5) { this.lo = this.hi = y; this.hoverTick = this.tick; }
    if (ok) { this.footTick = this.tick; this.foot.copy(_p); return (this.tick - this.hoverTick) * STEP < HOVER && (this.tick - this.touchTick) * STEP < AFLOAT; }
    const air = (this.tick - this.footTick) * STEP; return air < GLIDE || (air < FALL && y < this.foot.y - 1);
  }
}
