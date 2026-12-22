import type { Level, NavNode } from '../kit/level';
import type { Collider } from '../physics/collider';
import { noInput, TUNE, type Character, type Input } from '../physics/character';
import { clamp, makeRng, type Rng } from '../core/rng';
import { KDT, senseFor, slot, type Sense, type Track } from './sense';
import { jumpy, routeFor, type Edge, type Route } from './route';
import { gauss, makePersona, type Persona } from './persona';
import { rivalsFor, type Rivals } from './rivals';

const G = TUNE.gravity, RUN = TUNE.run, JUMP = TUNE.jump, NONE = -Infinity;
/** terrain ahead */
const CLEAR = 0, STEP = 1, WALL = 2, HOLE = 3;
/** answers to something swinging at you */
const GO = 0, HOP = 1, HOP_SOON = 2, STAY = 3, BACK = 4, LEFT = 5, RIGHT = 6, PLANT = 7;
const TURNS = [0.4, 0.8, 1.25, 1.8];

/** Seconds until a body at height y with speed vy comes down onto height yl, hovering for `fl` s on the way. -1 = never gets that high. */
function airTime(y: number, vy: number, yl: number, fl: number): number {
  if (fl <= 0) { const D = vy * vy + 2 * G * (y - yl); return D < 0 ? -1 : (vy + Math.sqrt(D)) / G; }
  const up = vy > 0 ? vy / G : 0, top = vy > 0 ? y + (vy * vy) / (2 * G) : y, drop = vy < -1 ? 1.3 * fl : fl < 0.17 ? 3.75 * fl * fl : 1.3 * fl - 0.11;
  if (top < yl) return -1; if (top - drop < yl) return up + (fl * (top - yl)) / drop;
  return up + fl + (-1.3 + Math.sqrt(1.69 + 2 * G * (top - drop - yl))) / G;
}

/** Floor that is about to go: crumblers that have been stepped on, pads on their way down. */
const shaky = (t: Track) => t.touched > 0 || (t.vy < -0.25 && !t.lag);

/** One per bot. Looks around about 15 times a second, steers every step. See sense.ts for eyes, route.ts for the map, persona.ts for who it is. */
export class BotBrain {
  inp: Input = noInput(); me: Persona; node = 0;
  private S: Sense; private R: Route; private V: Rivals; private race: boolean;
  private time = 0; private tick = 0; private lookDt = 4 / 60; private late: number;
  private falls = 0; private lx = 0; private lz = 0; private wasStun = false; private wasAir = false; private dizzyT = 0; private dizzy = 0;
  // where to
  private tx = 0; private ty = 0; private tz = 0; private lane = 0; private edge: Edge | null = null; private hold = false; private wx = 0; private wz = -1; private ws = 1; private turn = 1; private failed = -1;
  /** facts about the jump being lined up */
  private armed = false; private px = 0; private pz = 0; private hx = 0; private hz = -1; private gx = 0; private gy = 0; private gz = 0; private early = 0; private forget = false; private judged = -1; private missX = 0; private missZ = 0; private lateHop = 0;
  // gates and patience
  private gate = -1; private gateOk = 0; private gateErr = 0; private waitT = 0; private patience = 6; private force = 0; private back = 1;
  private best = 1e9; private mark = 1e9; private slowT = 0; private stage = 0; private offT = 0; private learnt = 0; private fallNode = -1;
  // in the air
  private ax = 0; private az = 0; private aT = 0; private aF = false; private flut = false; private diveOk = false; private lastVy = 0; private leapt = false; private pinT = 0; private flung = false; private easeX = 0; private easeZ = 0; private carryX = 0; private carryZ = 0;
  // threats
  private nearT: (Track | null)[] = []; private nearC: Collider[] = []; private w0 = new Float64Array(48); private answer = GO; private seen = 0; private tErr = 0; private tErrT = 0; private hopNow = false;
  // habits
  private funT: number; private pauseT = 0; private nextPause: number; private blindT = 0; private shoveT: number; private fidT = 0; private fx = 0; private fz = 0; private diveNow = 0; private anchorB: Track | null = null; private anX = 0; private anZ = 0;
  // arena
  private pickT = 0; private goalT = 0; private goals: { x: number; y: number; z: number }[] = []; private bad: { x: number; z: number; r: number }[] = []; private badT = 0; private goal: { x: number; y: number; z: number } | null = null; private fear = 0; private soak = 0;

  constructor(public c: Character, public level: Level, public rng: Rng, /** 0..1 */ public skill = 0.5) {
    this.me = makePersona(rng, skill); this.S = senseFor(level); this.R = routeFor(level); this.V = rivalsFor(level);
    this.race = level.nav.length > 0 && (level.def.kind === 'race' || !level.arena);
    this.late = this.me.react + rng.range(0, 0.25) + this.me.dawdle * 0.9; this.tick = rng.int(0, 4); this.lane = this.me.lane;
    this.funT = rng.range(1, 6) / (0.2 + this.me.showoff); this.nextPause = rng.range(1, 6) / (0.3 + this.me.dawdle); this.shoveT = rng.range(1.5, 7); this.back = rng.range(0.8, 2.6); this.patience = rng.range(5, 9); this.falls = c.falls;
    if (this.race) { this.node = this.R.locate(c.pos.x, c.pos.y, c.pos.z, 1e9); this.lx = c.pos.x; this.lz = c.pos.z; }
    if (c.isBot) { const r = makeRng(level.seed * 53 + c.id * 977 + 5), lob = { x: c.pos.x, z: c.pos.z, yaw: c.yaw, want: c.yaw, look: r.range(0.2, 2), step: r.range(0.3, 3), dx: 0, dz: 0 }; level.onStep((_t, dt) => { if (level.phase === 'ready' && c.active) this.lobby(dt, r, lob); }); }
  }
  /** Before the whistle: glance about, shift from foot to foot, the odd excited hop. Bots get no input until play starts, so this nudges the body directly, and has its own dice so the match does not depend on how long the intro ran. */
  private lobby(dt: number, r: Rng, s: { x: number; z: number; yaw: number; want: number; look: number; step: number; dx: number; dz: number }) {
    const { c, me } = this, g = c.ground; if (!g || !c.grounded) return;
    if ((s.look -= dt) < 0) { s.look = r.range(0.5, 2.6); s.want = r.chance(0.45) ? s.yaw : s.yaw + r.range(-1.1, 1.1); }
    c.yaw += (s.want - c.yaw) * (1 - Math.exp(-9 * dt));
    if ((s.step -= dt) < 0) { s.step = r.range(0.8, 3.2); const a = r.range(0, 6.283), q = r.range(0.15, 0.4); s.dx = s.x + Math.sin(a) * q; s.dz = s.z + Math.cos(a) * q; if (r.chance(0.08 + me.showoff * 0.35)) { c.vel.y = 6.5; return; } }
    if (s.dx || s.dz) { const x = s.dx - c.pos.x, z = s.dz - c.pos.z, d = Math.hypot(x, z); if (d < 0.06 || Math.hypot(g.vel.x, g.vel.z) > 0.1) s.dx = s.dz = 0; else { c.vel.x = (x / d) * 1.5; c.vel.z = (z / d) * 1.5; } }
  }

  think(dt: number): Input {
    const { c, inp } = this, p = c.pos, held = inp.jump; inp.dive = inp.plant = inp.jump = false; inp.mx = inp.mz = 0; this.S.update();
    if (this.level.phase !== 'play') return inp;
    this.time += dt; if (this.time < this.late) return inp;
    { const g = (c as unknown as { gust: { x: number; z: number } }).gust, k = 1 / dt; this.windX = g.x * k; this.windZ = g.z * k; }
    if (c.falls !== this.falls || Math.abs(p.x - this.lx) + Math.abs(p.z - this.lz) > 4) this.reborn(); this.lx = p.x; this.lz = p.z;
    if (c.mode === 'stun') { this.wasStun = true; this.home = this.hold = this.vault = false; this.escT = 0; this.carryX = this.carryZ = 0; this.armed = this.hopNow = false; this.diveNow = 0; return inp; }
    if (this.wasStun) { this.wasStun = false; this.tick = 0; this.answer = GO; if (this.race) this.relocate(); this.dizzyT = this.rng.range(0.1, 0.25 + this.me.clumsy * 0.7); this.dizzy = gauss(this.rng) * (0.25 + this.me.clumsy * 0.5); }
    const air = !c.grounded; if (air !== this.wasAir) { this.wasAir = air; this.tick = 0; if (!air) this.vault = false; this.homeB = null; this.home = air && !this.vault && this.hold && !this.armed && c.vel.y > 3; if (this.home) { this.homeX = p.x; this.homeY = p.y; this.homeZ = p.z; } if (air && this.struckT > 0 && c.mode !== 'dive') this.goHome(); if (air) { const e = Math.max(0, this.klutz() - 0.12) * 1.1; this.missX = gauss(this.rng) * e; this.missZ = gauss(this.rng) * e; } if (air && this.armed && c.vel.y < 1) { this.forget = this.rng.chance(this.klutz() * 1.2); if (this.rng.chance(0.3 + 0.5 * this.me.skill)) this.lateHop = 0.09; this.advance(this.edge); } if (!air) { this.flut = false; this.forget = false; if (this.rng.chance(this.klutz() * 0.7 - 0.05)) this.blindT = this.rng.range(0.1, 0.4); if (this.thrown) { this.thrown = false; if (this.race) this.relocate(); } } }
    if (!air) this.flung = this.boinged = false; else if (!this.leapt && c.vel.y > this.lastVy + 2.5) { this.boinged = c.vel.y < 8 && c.mode === 'run'; this.tick = 0; this.carryX = this.carryZ = 0; if (c.vel.y > 8) { this.flung = this.thrown = true; this.home = false; this.tick = 0; } }
    this.dizzyT -= dt; this.escT -= dt; this.struckT -= dt; this.braceT -= dt; this.sawT -= dt; this.stalkT -= dt; this.shufT -= dt; this.checkT -= dt; this.force -= dt; this.diveNow -= dt; this.blindT -= dt; this.pauseT -= dt; this.shoveT -= dt; this.funT -= dt; this.lateHop -= dt;
    if (--this.tick <= 0) { const n = air ? 3 : this.answer !== GO ? 2 : 4; this.tick = n; this.lookDt = n / 60; this.look(air); }
    if (air) this.fly(held); else { if (!this.race) this.restless(dt); this.walk(held); } this.cheer(air);
    // hanging in a crack, falling but not moving: thrash about until something gives
    if (air && c.vel.y < -4 && c.pos.distanceToSquared(c.prev) < 1e-5) { if ((this.pinT += dt) > 0.4) { this.pinT = 0; const a = this.rng.range(0, 6.28); inp.mx = Math.sin(a); inp.mz = Math.cos(a); inp.dive = true; } } else this.pinT = 0;
    this.lastVy = c.vel.y; this.leapt = inp.jump && !held; return inp;
  }

  // --- the slow part: decide
  private look(air: boolean) {
    const { c, me, rng } = this, p = c.pos; this.hold = false;
    if ((this.tErrT -= this.lookDt) < 0) { this.tErrT = rng.range(0.6, 1.8); this.tErr = gauss(rng) * (0.02 + 0.2 * this.klutz()); if (rng.chance(this.race ? this.klutz() ** 2 * 0.35 : me.clumsy * 0.4)) this.blindT = rng.range(0.25, 0.9); }
    if (this.race) this.follow(air); else this.roam(air);
    if (air) { if (this.home) { if (this.homeB) { this.homeX = this.homeB.body.pos.x + this.offX; this.homeZ = this.homeB.body.pos.z + this.offZ; this.homeY = this.homeB.body.pos.y + this.offY; } this.tx = this.homeX; this.ty = this.homeY; this.tz = this.homeZ; } else if (this.escT > 0) { this.tx = p.x + this.escX * 4; this.tz = p.z + this.escZ * 4; this.ty = p.y; } this.airPlan(); this.landClear(); return; }
    const dx = this.tx - p.x, dz = this.tz - p.z, d = Math.hypot(dx, dz) || 1e-3;
    if (this.checkT > 0 && this.charge()) return;
    this.ws = me.pace; if (this.hold) this.fidget(); else { this.fidT = 0; this.anchorB = null; this.wx = dx / d; this.wz = dz / d; if (!this.race && d < 1.4) this.ws = d < 0.15 ? 0 : clamp(d * 0.75, 0.15, 1); }
    if (this.dizzyT > 0 && !this.hold) { const a = this.dizzy, cs = Math.cos(a), sn = Math.sin(a), x = this.wx; this.wx = x * cs - this.wz * sn; this.wz = x * sn + this.wz * cs; }
    if (this.escT > 0 && this.probe(this.escX, this.escZ, 0.8) < WALL) { this.wx = this.escX; this.wz = this.escZ; this.ws = 1; this.hold = this.armed = false; this.dodge(); return; }
    if (this.blindT < 0) this.terrain(d); this.social(d); this.swept(); this.dodge();
  }
  /** hopping on the spot while waiting: come back down here, not where the path goes */
  private home = false; private thrown = false; private homeX = 0; private homeY = 0; private homeZ = 0;
  /** clearing something: keep the line the jump was judged on */
  private vault = false; private vX = 0; private vZ = 0; private floorY = 0;
  private escT = 0; private escX = 0; private escZ = 0; private blockT = 0;
  /** Wedged somewhere: back off a couple of metres in some open direction, then have another go. */
  private escape() {
    const { rng } = this, a0 = Math.atan2(this.wx, this.wz) + Math.PI; this.blockT = 0; this.hopNow = true; this.escT = rng.range(0.3, 0.7);
    for (let i = 0; i < 7; i++) { const a = a0 + rng.range(-0.5, 0.5) * i; this.escX = Math.sin(a); this.escZ = Math.cos(a); if (this.probe(this.escX, this.escZ, 1.4) < WALL || (i > 3 && this.S.ground(this.c.pos.x + this.escX * 3, this.c.pos.z + this.escZ * 3, this.c.pos.y + 2, 9) !== NONE)) return; }
  }
  /** The kind that looks before it leaps. */
  private get wary() { return this.me.skill - (this.me.brave - 0.5) * 0.3 > 0.45; }
  /** How clumsy right now: people get better at the bit they keep falling off. */
  private klutz() { return this.me.clumsy * (1 - this.learnt); }

  private reborn() {
    const c = this.c; if (c.falls !== this.falls) { this.falls = c.falls; if (this.fallNode === this.node) this.learnt = Math.min(0.8, this.learnt + 0.18); else { this.fallNode = this.node; this.learnt *= 0.5; } if (this.edge) this.failed = this.edge.to; }
    this.home = this.hold = this.vault = false; this.escT = 0; this.best = this.mark = 1e9; this.slowT = this.stage = 0; this.armed = this.hopNow = false; this.answer = GO; this.force = 0; this.waitT = 0; this.gate = -1; this.tick = 0; this.goal = null; this.pickT = 0; this.lane = clamp(this.me.lane * 0.5 + this.rng.range(-0.6, 0.6), -1, 1);
    if (this.race) { this.edge = null; this.node = this.R.locate(c.pos.x, c.pos.y, c.pos.z, 1e9); }
  }
  private relocate(avoid = -1) { const p = this.c.pos, n = this.R.locate(p.x, p.y, p.z, this.best, avoid); if (n !== this.node) { this.node = n; this.edge = null; this.armed = false; this.gate = -1; } }

  // --- races
  private pickEdge(i: number): Edge | null {
    const es = this.R.next[i]; if (!es.length) return null; if (es.length === 1) return es[0];
    const e = this.rng.pick(es); return e.to === this.failed && this.rng.chance(0.6) ? this.rng.pick(es) : e;
  }
  private advance(e: Edge | null) {
    this.edge = null; this.armed = false; this.gate = -1; this.waitT = 0; if (!e) { this.node = this.R.nodes.length; return; }
    this.node = e.to; this.judged = -1; this.lane = clamp(this.lane * 0.55 + this.me.lane * 0.2 + this.rng.range(-0.55, 0.55), -1, 1); this.back = this.rng.range(0.8, 2.6);
  }
  private open(n: NavNode, eta: number): boolean {
    if (!n.go || this.force > 0) return true;
    if (this.gate !== this.node) { this.gate = this.node; this.gateOk = 0; this.waitT = 0; const k = this.klutz(); this.gateErr = this.rng.chance(k * 0.5) ? this.rng.range(-0.5, 0.6) : gauss(this.rng) * 0.08 * k; this.patience = this.rng.range(5, 9); if (this.rng.chance(k * 0.05)) this.gateOk = 9; }
    if (n.go(this.level.t + eta + this.gateErr)) { this.gateOk += this.lookDt; if (this.gateOk > this.me.react * 0.8 || eta > 0.15) return true; } else if (this.gateOk < 9) this.gateOk = 0;
    this.waitT += this.lookDt; return this.gateOk >= 9 || this.waitT > this.patience;
  }
  private follow(air: boolean) {
    const { c, R, L } = this, p = c.pos, N = R.nodes; this.armed = false;
    // something threw us upward: the pad did its job, look to the next place
    if (air && this.flung && this.node < N.length) { this.flung = false; this.carryX = this.carryZ = 0; const n = N[this.node]; if (Math.hypot(n.x - p.x, n.z - p.z) < (n.r ?? 1.6) + 2.5) this.advance(this.edge ?? this.pickEdge(this.node)); }
    for (let guard = 0; guard < 4; guard++) {
      if (this.node >= N.length) { const f = L.finish; if (!f) { this.node = N.length - 1; return; } this.tx = clamp(p.x, f.x - f.w / 2 + 1.2, f.x + f.w / 2 - 1.2); this.tz = clamp(p.z, f.z - f.d / 2 + 0.5, f.z + f.d / 2 - 0.5); this.ty = f.y; break; }
      const n = N[this.node], e = this.edge && this.edge.from === this.node ? this.edge : (this.edge = this.pickEdge(this.node)); R.laneAt(this.node, this.lane); this.tx = R.px; this.ty = n.y; this.tz = R.pz;
      const dx = this.tx - p.x, dz = this.tz - p.z, d = Math.hypot(dx, dz), dy = Math.abs(p.y - n.y), eta = clamp(d / RUN, 0, 0.6);
      if (jumpy(n) && e) {
        const m = N[e.to], run = Math.hypot(m.x - n.x, m.z - n.z), al = (p.x - n.x) * e.hx + (p.z - n.z) * e.hz;
        if (al > (air ? 1.5 : Math.max(1.6, run * 0.45)) && Math.abs(p.y - m.y) < (air ? 5 : 1.5) && al < run + 6) { this.advance(e); continue; }
        if (!air) this.lineUp(n, e); break;
      }
      const rad = n.r ?? 1.6, on = this.S.of.get(c.ground!), riding = !air && !!on && on.moving && Math.abs(on.vy) + Math.hypot(on.vx, on.vz) > 0.2 && d < on.rad + 1.5;
      if (air && e && c.vel.y > -1 && d < rad + 1 && p.y > n.y + 2 && N[e.to].y > n.y + 1.5 && p.y > N[e.to].y - 0.3 && !R.pad[this.node]) { this.advance(e); continue; } // blown up to the next floor by a draught
      if (air && !R.solid[this.node]) break;
      const past = e ? (p.x - n.x) * e.hx + (p.z - n.z) * e.hz > 0 && d < rad + 2 + (n.spread ?? 1.2) : false;
      if (!(d < rad || past || riding || Math.hypot(n.x - p.x, n.z - p.z) < rad * 0.8) || dy > (air ? 4 : riding ? 4 : 2.2)) { if (n.go && d < rad + this.back + 2 && !this.open(n, eta)) this.waitAt(this.tx - (dx / d) * this.back * 0.6, this.tz - (dz / d) * this.back * 0.6); break; }
      if (!this.open(n, 0)) { this.waitAt(this.tx, this.tz); break; }
      this.advance(e);
    }
    this.progress();
  }
  private get L() { return this.level; }
  private waitAt(x: number, z: number) { this.hold = true; this.tx = x; this.tz = z; }
  /** The current node is a take-off edge: find the line, check the gate and the landing, then arm the jump. */
  private lineUp(n: NavNode, e: Edge) {
    const { c, R, S } = this, p = c.pos, m = R.nodes[e.to];
    let along = (p.x - n.x) * e.hx + (p.z - n.z) * e.hz;
    if (along > -3 && along < 3 && this.waitT < 0.3) { this.lane = R.laneOf(this.node, p.x, p.z); R.laneAt(this.node, this.lane); this.tx = R.px; this.tz = R.pz; }
    this.px = this.tx; this.pz = this.tz; R.laneAt(e.to, R.laneOf(e.to, this.px + e.hx * e.len, this.pz + e.hz * e.len)); this.gx = R.px; this.gz = R.pz; this.gy = m.y;
    let hx = this.gx - this.px, hz = this.gz - this.pz; const hl = Math.hypot(hx, hz); if (hl > 0.5) { hx /= hl; hz /= hl; } else { hx = e.hx; hz = e.hz; } this.hx = hx; this.hz = hz;
    along = (p.x - this.px) * hx + (p.z - this.pz) * hz; const lat = Math.abs((p.x - this.px) * hz - (p.z - this.pz) * hx);
    if (along < -5 || Math.abs(p.y - n.y) > 2.5) return;
    const eta = Math.max(0, -along) / RUN, sx = along > 0 ? p.x : p.x + hx * -along, sz = along > 0 ? p.z : p.z + hz * -along, jump = JUMP * (c.ground?.surface.jump ?? 1);
    let go = this.open(n, eta), ok = this.reach(sx, along < -1 ? n.y : p.y, sz, jump, TUNE.flutterTime, hx, hz, eta, this.gx, this.gy, this.gz, 7.8); const wait = go && !ok;
    if (this.force > 0) ok = go = true;
    if (go && ok && this.nearC.length && this.waitT < 3 && this.me.skill > 0.35 && this.blindT < 0 && along > -1.5 && this.roll(hx * RUN, hz * RUN, 0, 0.75) < 0.75) { ok = false; this.waitT += this.lookDt; }
    if (wait) { this.waitT += this.lookDt; if (this.rng.chance(this.lookDt * 1.6)) { this.lane = this.rng.range(-1, 1); R.laneAt(this.node, this.lane); this.px = R.px; this.pz = R.pz; } if (this.waitT > this.patience) { this.force = 1; this.waitT = 0; } else if (this.waitT > 0.05 && this.rng.chance(this.klutz() * 0.004)) this.force = 0.6; }
    if (go && ok) { this.armed = true; if (lat < 1.5 || along < -1) { this.tx = this.px + hx * 3; this.tz = this.pz + hz * 3; } return; }
    const on = S.of.get(c.ground!); if (on?.moving) { this.waitAt(p.x, p.z); return; }
    if (along > -this.back - 0.8) this.waitAt(this.px - hx * this.back, this.pz - hz * this.back);
  }
  /** Notice when nothing is getting better, and try something else, a little sillier each time. */
  private progress() {
    const { c, R, me } = this, p = c.pos; if (!c.grounded) return;
    const left = Math.hypot(this.tx - p.x, this.tz - p.z, this.ty - p.y) + (this.node < R.nodes.length ? R.rem[this.node] : 0); this.best = Math.min(this.best, left);
    if (left < this.mark - 0.8) { this.mark = left; this.slowT = 0; this.stage = 0; } else this.slowT += this.hold ? this.lookDt * 0.35 : this.lookDt;
    // off the path entirely (knocked down a level, shoved round a corner)
    const prev = this.node < R.nodes.length ? R.prev[this.node] : []; let off = prev.length ? 1e9 : 0; const n = R.nodes[Math.min(this.node, R.nodes.length - 1)];
    for (const i of prev) { const a = R.nodes[i], vx = n.x - a.x, vz = n.z - a.z, l2 = vx * vx + vz * vz || 1, u = clamp(((p.x - a.x) * vx + (p.z - a.z) * vz) / l2, 0, 1); off = Math.min(off, Math.hypot(a.x + vx * u - p.x, a.z + vz * u - p.z) + Math.max(0, Math.abs(a.y + (n.y - a.y) * u - p.y) - 1.4) * 2); }
    if (off > 4 + (n.spread ?? 1.2)) { if ((this.offT += this.lookDt) > 0.35) { this.offT = -1.5; this.relocate(); } } else this.offT = Math.min(0, this.offT + this.lookDt);
    if (this.slowT < 2.4 + this.stage * 1.6) return; this.stage++; this.lane = this.stage < 3 ? 0 : this.rng.range(-1, 1); this.turn = -this.turn;
    if (this.stage === 1) { this.relocate(); if (!this.hold) this.escape(); } else if (this.stage === 2) { this.edge = null; this.failed = -1; this.escape(); this.relocate(this.node); } else if (this.stage >= 3) { this.force = 1 + me.brave; if (this.stage > 5) { this.stage = 1; this.slowT = 0; } }
  }

  // --- arenas
  private roam(air: boolean) {
    const { c, S, rng, me, L } = this, p = c.pos, A = L.arena, dt = this.lookDt;
    if ((this.badT -= dt) < 0) { this.badT = 0.1; this.bad = A?.dangers?.(c) ?? []; } if ((this.goalT -= dt) < 0) { this.goalT = 0.25; this.goals = A?.goals?.(c) ?? []; }
    let scared = false; for (const b of this.bad) if (Math.hypot(b.x - p.x, b.z - p.z) < b.r + 0.6) scared = true; this.fear = scared ? this.fear + dt : 0; if (!scared) this.fled = false;
    const d = Math.hypot(this.tx - p.x, this.tz - p.z), on = S.of.get(c.ground!); this.pickT -= dt;
    if (this.goal && this.goals.length) { // keep hold of the same goal while it moves
      let near = 1e9, g = this.goal; for (const q of this.goals) { const e = Math.hypot(q.x - this.gx, q.z - this.gz); if (e < near) { near = e; g = q; } }
      if (near > 3) { this.goal = null; this.pickT = 0; } else {
        this.gx = g.x; this.gz = g.z; this.goal = g; if (d < 1.6 && L.def.kind === 'points') { if (c.score > this.soak) this.goalR = Math.min(1.2, this.goalR + dt); else if ((this.goalR -= dt * 1.2) < -0.4) this.goalR = 1; } this.soak = c.score; // small targets need standing right on
        if ((this.fidT -= dt) < 0) { this.fidT = rng.range(0.3, 0.9); const a = Math.atan2(-this.fx, -this.fz) + rng.range(-1, 1), r = rng.range(0.6, 1.1); this.fx = Math.sin(a) * r; this.fz = Math.cos(a) * r; if (d < 1.2 && rng.chance(0.02 + me.showoff * 0.15)) this.hopNow = !air && !this.nearC.length && this.elbowRoom(); } const w = Math.max(0, this.goalR); this.tx = g.x + this.fx * w; this.tz = g.z + this.fz * w; this.ty = g.y;
      }
    }
    if (!air && on && on.touched >= 0 && !scared && !this.goal) { // cracking tile: use up the time it has left, then hop to a fresh one
      const left = S.breakAt - on.touched - 0.3 - me.react - rng() * 0.1 - this.tErr;
      if (left > 0) { const b = on.body.pos; if ((this.fidT -= dt) < 0) { this.fidT = rng.range(0.2, 0.6); this.fx = rng.range(-0.9, 0.9); this.fz = rng.range(-0.9, 0.9); } this.tx = b.x + this.fx; this.tz = b.z + this.fz; this.ty = p.y; this.pickT = 0; this.lastOn = on; return; }
      if (this.pickT <= 0) { this.pick(); this.pickT = 0.9; } return;
    }
    // run once it sinks in, however busy we were; sharp ones also notice when the way out has gone bad
    if (this.fled && scared && !air && rng.chance(me.skill * 0.5)) for (const b of this.bad) if (Math.hypot(b.x - this.tx, b.z - this.tz) < b.r + 0.3) this.fled = false;
    const urgent = (this.fear > me.react * 0.5 && !this.fled) || (!air && !!on && shaky(on) && this.lastOn !== on); if (!air) this.lastOn = on ?? null;
    if (!air && !scared && !urgent && this.stalk()) return;
    if (air ? !this.goal && (S.ground(this.tx, this.tz, p.y + 3, 9) === NONE || (this.pickT < 0 && c.vel.y > 12.5)) /* off a bouncer: once is enough */ : this.pickT < 0 || urgent || (!this.goal && d < 0.7)) { this.pick(); if (this.fear > me.react * 0.5) this.fled = true; }
  }
  private fled = false; private goalR = 1; private lastOn: Track | null = null;
  /** Think of a dozen places to be and take the best looking one. */
  private pick() {
    const { c, S, rng, me, L, bad } = this, p = c.pos, A = L.arena, cx = A?.center.x ?? 0, cz = A?.center.z ?? 0, rad = A?.radius ?? 8, cs = L.world.characters, here = S.of.get(c.ground!); const swept = S.threats.length > 0; let top = -1e9, tx = cx, tz = cz, ty = p.y, tg: typeof this.goal = null;
    const rate = (x: number, z: number, base: number, g: typeof this.goal) => {
      const d = Math.hypot(x - p.x, z - p.z), er = Math.hypot(x - cx, z - cz), y = S.ground(x, z, p.y + 2.2, 7); let v = base - d * 0.05 - (er / rad) * (swept ? 0.5 + me.skill : 0.3) + rng() * (0.5 + (1 - me.skill) * 1.4); if (y === NONE) return;
      const t = S.hitTrack; if (t && shaky(t)) v -= t === here ? 5 : 4; if (S.ny < 0.8) v -= 1; if (!g && S.hit?.surface.bounce) v -= 4; v -= Math.max(0, p.y - y - 0.5) * 1.5; if (!g && d < 2) v -= 0.6;
      for (const b of bad) { const q = Math.hypot(x - b.x, z - b.z) - b.r; if (q < 0.8) v -= 3 + (0.8 - q) * 2; const m = Math.hypot((x + p.x) / 2 - b.x, (z + p.z) / 2 - b.z) - b.r; if (m < 0) v -= 0.8; }
      if (!g) { const k = 1.5 / (er || 1); if (er > rad - 1.3) v -= 2.5; else if (S.ground(x + (x - cx) * k, z + (z - cz) * k, p.y + 1.5, 4) === NONE) v -= 1.2; }
      if (d > 2 && S.ground((x + p.x) / 2, (z + p.z) / 2, p.y + 1.5, 5) === NONE) v -= 0.7;
      let n = 0; for (const o of cs) if (o !== c && o.active && Math.abs(o.pos.x - x) < 2 && Math.abs(o.pos.z - z) < 2) n++; v -= n * (g ? 0.25 : 0.4) * (1.2 - me.rowdy);
      if (v > top) { top = v; tx = x; tz = z; ty = y; tg = g; }
    };
    if (this.goals.length) for (let i = 0; i < 2; i++) { let g = this.goals[0], bv = -1e9, k = 0; const few = this.goals.length < 4; // short lists come best first
      for (const q of this.goals) { const v = -Math.hypot(q.x - p.x, q.z - p.z) * (few ? 0.4 : 1) + rng() * (few ? 2.5 : i ? 9 : 4) - (few ? 1.2 * k++ : 0); if (v > bv) { bv = v; g = q; } } rate(g.x, g.z, 3, g); }
    for (let i = 0; i < 9; i++) { const a = rng.range(0, 6.283), r = i < 4 ? rng.range(1.8, 3.6) : rng.range(3.5, 8); rate(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r, 0, null); }
    if (top === -1e9) { if (!c.grounded) return; tx = cx; tz = cz; } this.tx = tx; this.tz = tz; this.ty = ty; this.goal = tg; this.gx = tx; this.gz = tz; this.goalR = 1; this.pickT = tg ? rng.range(1, L.def.kind === 'points' ? 4 : 2.6) : rng.range(0.5, 1.7);
  }

  // --- jumping: where will I come down?
  /** Can a leap from (x,y,z) heading (hx,hz) at t0 land? Sets ax, az (steer there), aT, aF (needs flutter). */
  private reach(x: number, y: number, z: number, vy: number, fl: number, hx: number, hz: number, t0: number, gx: number, gy: number, gz: number, run: number): boolean {
    const S = this.S, top = Math.max(y + (vy > 0 ? (vy * vy) / (2 * G) : 0), y) + 0.1, low = Math.min(y, gy) - 3, gd = Math.hypot(gx - x, gz - z), n = fl > 0.03 ? 2 : 1, careful = this.c.grounded && this.me.skill > 0.4 && this.waitT < this.patience * 0.7; let edge = -1, f2 = 0;
    const floor = (px: number, pz: number, t: number) => {
      const k = slot(t), g = S.ground(px, pz, top, top - low, k); if (g === NONE || S.ny <= 0.6) return NONE; const m = S.hitTrack;
      // coming down past us, or already higher than our arc: we would end up underneath it
      if (m && m.moving && t - t0 > 0.2) for (const q of [0.3, 0.6]) { const h = (t - t0) * q; if (S.ground(x + (px - x) * q, z + (pz - z) * q, y + 9, 13, slot(t0 + h)) > y + vy * h - (G / 2) * h * h * (f2 ? 0.5 : 1) + 0.15 && S.hitTrack === m) return NONE; }
      // a platform nobody has seen go round yet: careful bots leave slack for it setting off or turning back
      if (careful && m && m.touched > 0 && m.touched + t > S.breakAt - 0.1) return NONE; // somebody is already on that one, it will be gone
      if (careful && m && m.roams && !m.lag) { if (m.rest > 0.4) return NONE; for (const j of [k - 2, k + 2]) if (j > 0 && j < 13 && S.ground(px, pz, top, top - low, j) === NONE) return NONE; }
      return g;
    };
    if (gd > 1.5) for (let f = 0; f < n; f++) { f2 = f; // keep running and see what is there
      let T = airTime(y, vy, gy, f ? fl : 0); if (T < 0) T = airTime(y, vy, y, f ? fl : 0); if (T <= 0) continue;
      let g = floor(x + hx * run * T, z + hz * run * T, t0 + T); if (g === NONE) continue;
      if (Math.abs(g - gy) > 0.4) { T = airTime(y, vy, g, f ? fl : 0); if (T <= 0) continue; g = floor(x + hx * run * T, z + hz * run * T, t0 + T); if (g === NONE) continue; }
      const d = run * T, a = d < 0.8 || floor(x + hx * (d - 0.8), z + hz * (d - 0.8), t0 + T) !== NONE, b = floor(x + hx * (d + 0.6), z + hz * (d + 0.6), t0 + T) !== NONE;
      if (a && b) { this.ax = x + hx * d; this.az = z + hz * d; this.aT = T; this.aF = f > 0; return true; }
      if (edge < 0 && b) edge = f;
    }
    for (let f = 0; f < n; f++) { f2 = f; // ease off and drop onto the goal itself
      const T = airTime(y, vy, gy, f ? fl : 0); if (T <= 0 || (gd > run * T && gd > 0.6)) continue; const g = floor(gx, gz, t0 + T);
      if (g !== NONE && Math.abs(g - gy) < 1.6) { this.ax = gx; this.az = gz; this.aT = T; this.aF = f > 0; return true; }
    }
    for (const m of S.movers) { // a floor that will be passing by
      if (!m.moving || Math.abs(m.body.pos.x - gx) > 16 || Math.abs(m.body.pos.z - gz) > 16) continue;
      for (let f = 0; f < n; f++) {
        f2 = f; let T = airTime(y, vy, gy, f ? fl : 0); if (T <= 0) continue; const k = slot(t0 + T), P = m.at(k, S.tick), o = k * 8, qx = P[o], qz = P[o + 2]; if (Math.hypot(qx - gx, qz - gz) > m.rad + 3.5) break;
        const bx = x - qx, bz = z - qz, bd = Math.hypot(bx, bz) || 1; if (this.c.grounded && (bd < 1.2 || (qx - x) * hx + (qz - z) * hz < 0)) break;
        for (const q of [0, m.rad * 0.35]) { const r = Math.min(q, bd), lx = qx + (bx / bd) * r, lz = qz + (bz / bd) * r, d = bd - r; if (d > run * T) continue; const g = floor(lx, lz, t0 + T); if (g === NONE) continue; if (Math.abs(g - gy) > 0.4) { T = airTime(y, vy, g, f ? fl : 0); if (T <= 0 || d > run * T) continue; } this.ax = lx; this.az = lz; this.aT = T; this.aF = f > 0; return true; }
      }
    }
    if (edge >= 0) { const T = airTime(y, vy, gy, edge ? fl : 0); if (T > 0) { this.ax = x + hx * run * T; this.az = z + hz * run * T; this.aT = T; this.aF = edge > 0; return true; } }
    return false;
  }
  private airPlan() {
    const { c, S, me } = this, p = c.pos, v = c.vel; const gx = this.tx, gy = this.ty, gz = this.tz;
    let hx = gx - p.x, hz = gz - p.z; const d = Math.hypot(hx, hz); if (d > 0.3) { hx /= d; hz /= d; } else { const s = Math.hypot(v.x, v.z) || 1; hx = v.x / s; hz = v.z / s; }
    this.diveOk = false; const fl = this.forget ? 0 : c.flutterLeft, near = this.nearC.length > 0 && me.skill > 0.3;
    if (this.vault) { // T for dropping and for hanging; hang only if that dodges it better
      const drop = airTime(p.y, v.y, Math.min(this.floorY, p.y), 0), soft = near && v.y < 0.5 && fl > 0.05 && this.roll(this.vX, this.vZ, -2, 0.5) < 9 && this.roll(this.vX, this.vZ, -3, 0.5) === 9, T = Math.max(0.12, drop > 0 ? drop : 0.12);
      if (S.ground(p.x + this.vX * T, p.z + this.vZ * T, p.y + 0.5, 3.5, slot(T)) !== NONE) { this.flut = soft; this.ax = p.x + this.vX * T; this.az = p.z + this.vZ * T; this.aT = T; return; }
      this.vault = false;
    }
    if (this.reach(p.x, p.y, p.z, v.y, fl, hx, hz, 0, gx, gy, gz, Math.max(RUN, Math.min(12, Math.hypot(v.x, v.z))))) {
      this.flut = this.aF;
      // about to come down on something nasty: hang in the air a moment longer
      if (!this.flut && v.y < 0 && fl > 0.05 && near && this.roll(v.x, v.z, -2, Math.min(0.5, this.aT + 0.1)) < 9 && this.roll(v.x, v.z, -3, 0.5) === 9) this.flut = true;
      return;
    }
    this.flut = v.y < 1 && !this.forget; let bx = p.x + hx * 20, bz = p.z + hz * 20, bd = 14; const T = airTime(p.y, v.y, gy, fl), k = slot(T);
    for (const m of S.movers) if (m.roams) { const P = m.at(k, S.tick), o = k * 8, e = Math.hypot(P[o] - gx, P[o + 2] - gz) * 0.5 + Math.hypot(P[o] - p.x, P[o + 2] - p.z); if (e < bd && Math.abs(P[o + 1] - gy) < 4) { bd = e; bx = P[o]; bz = P[o + 2]; } } // it left without us: chase it
    if (bd === 14 && T > 0.1) for (let i = 0, bv = 0.2; i < 14; i++) { const a = ((i + 1) >> 1) * (i & 1 ? 0.45 : -0.45), cs = Math.cos(a), sn = Math.sin(a), r = RUN * T * (i % 3 ? 0.9 : 0.55), x = hx * cs - hz * sn, z = hx * sn + hz * cs, w = 1.3 + cs; if (w > bv && S.ground(p.x + x * r, p.z + z * r, p.y + 0.3, 5, k) !== NONE) { bv = w; bx = p.x + x * r; bz = p.z + z * r; } } // anything to stand on?
    this.ax = bx; this.az = bz; this.aT = Math.max(0.1, T);
    // last resort: a dive buys three more metres if there is something to belly-flop onto
    const yl = Math.max(gy, p.y - 3), away = v.x * hx + v.z * hz < -2, up = Math.max(v.y, 2.53), D = up * up + 2 * G * (p.y - yl);
    if (D > 0 && d > 2.5 && c.mode === 'run' && (away || (v.y < -2 && p.y - yl < 1.2))) { const T = (up + Math.sqrt(D)) / G; for (const j of [1, 0.75]) if (S.ground(p.x + hx * 12 * T * j, p.z + hz * 12 * T * j, p.y + 0.4, 3.5, slot(T)) !== NONE) this.diveOk = true; }
  }
  private fly(held: boolean) {
    const { c, inp } = this, p = c.pos, v = c.vel; this.aT = Math.max(0.05, this.aT - 1 / 60);
    if (this.lateHop > 0 && c.airT < 0.1 && !held) { this.lateHop = 0; inp.jump = true; }
    if (v.y > 0.2) inp.jump = held || inp.jump;
    else if (this.flut) { // a press just before touchdown counts as the next jump, so do not start one there
      const t = TUNE.buffer + 0.03, reach = -v.y * t + (G / 2) * t * t; inp.jump = held || this.S.ground(p.x + v.x * t * 0.6, p.z + v.z * t * 0.6, p.y + 0.4, 0.4 + reach) === NONE;
    }
    const fade = Math.exp(-0.7 * c.airT), fx = this.carryX * fade, fz = this.carryZ * fade; let x = (this.ax + this.missX - p.x) / this.aT - fx, z = (this.az + this.missZ - p.z) / this.aT - fz; { const k = 0.5 * Math.min(this.aT, 0.5); x -= this.windX * k; z -= this.windZ * k; } /* platforms lend us their speed when we leave */ const s = Math.hypot(x, z), cap = Math.max(RUN, Math.hypot(v.x - fx, v.z - fz)); if (s > cap) { x *= cap / s; z *= cap / s; } inp.mx = x / cap; inp.mz = z / cap;
    if (c.mode === 'dive' && this.struckT > 0 && this.prey) { const dx = this.prey.pos.x - p.x, dz = this.prey.pos.z - p.z, l = Math.hypot(dx, dz) || 1; if (dx * v.x + dz * v.z > 0) { inp.mx = dx / l; inp.mz = dz / l; } }
    if (c.mode === 'run' && ((this.diveOk && this.rng.chance(0.02 + 0.3 * this.me.skill)) || (this.diveNow > 0 && this.diveNow < 0.1))) { inp.dive = true; const l = Math.hypot(inp.mx, inp.mz) || 1; inp.mx /= l; inp.mz /= l; }
  }

  // --- feet
  /** What is ahead along (hx,hz) within `far` metres. */
  private stepAt = 0; private stepTr: Track | null = null; private rise = 0;
  private probe(hx: number, hz: number, far: number): number {
    const { c, S } = this, p = c.pos, drop = Math.max(1.3, p.y - this.ty + 1.3); let y = p.y, tan = Math.sqrt(Math.max(0, 1 - c.groundN.y ** 2)) / Math.max(0.5, c.groundN.y), last = 0;
    for (let s = 0.6; ; s = Math.min(far, s + 0.7)) {
      const g = S.ground(p.x + hx * s, p.z + hz * s, p.y + 2.05, 2.05 + drop), ny = S.ny; this.stepAt = s; this.stepTr = S.hitTrack; this.rise = g - p.y; if (this.nearC.length && this.solidAt(p.x + hx * s, y, p.z + hz * s)) return WALL; if (g === NONE || (ny > 0 && ny < 0.6 && g < y - 0.15)) return HOLE; if (ny === 0) return WALL;
      const t = Math.sqrt(1 - ny * ny) / ny; if (g - y > (s - last) * Math.max(t, tan) + 0.3) return g - p.y > 1.95 ? WALL : STEP;
      y = g; tan = t; last = s; if (s >= far - 0.01) return CLEAR;
    }
  }
  /** Presses and pistons between strokes, and bumpers: nothing to stand on, but in the way all the same. */
  private solidAt(x: number, y: number, z: number) { for (let i = 0; i < this.nearC.length; i++) { const t = this.nearT[i]; if ((!t || t.rest > 0.15) && this.S.clearance(t, this.nearC[i], 0, x, y, z) < -0.05) return true; } return false; }
  private terrain(dist: number) {
    const { c, S } = this, p = c.pos, grip = c.ground?.surface.grip ?? 1, sp = Math.hypot(c.vel.x, c.vel.z), far = clamp(Math.min(dist + 0.2, 0.75 + (sp * sp) / (96 * Math.max(grip, 0.2)) + sp * 0.06), 0.65, 3.2);
    if (grip < 0.5) return; // on butter the arrive speed in walk() does the job
    let r = this.probe(this.wx, this.wz, far); const on = S.of.get(c.ground!), st = this.stepTr;
    if (r === STEP && st && ((st.vy > 0.3 && this.rise + st.vy * 0.4 > 1.8) || (st.vy < -0.5 && this.rise > 0.5))) r = WALL; // that lift has left, or is still on its way down
    if (r === WALL && st?.moving && this.slowT < 5 && this.race) { this.hold = true; this.tx = p.x - this.wx * 1.2; this.tz = p.z - this.wz * 1.2; this.fidget(); return; } // lifts and gates come back, wait
    if (r === CLEAR) { // keep a shoulder's width from the drop
      if (this.armed) return; const s = this.tick & 1 ? 1 : -1; for (const k of [s, -s]) { const g = S.ground(p.x + this.wx * 0.4 - this.wz * 0.75 * k, p.z + this.wz * 0.4 + this.wx * 0.75 * k, p.y + 1, 2.4); if (g === NONE) { if (this.race) this.lane *= 0.8; const q = 0.45 * k * (1 - this.klutz() * 0.5); this.wx += this.wz * q; this.wz -= this.wx * q; const l = Math.hypot(this.wx, this.wz) || 1; this.wx /= l; this.wz /= l; break; } }
      return;
    }
    if (r === STEP) { if (!this.hold && this.stepAt < 1.5) this.hopNow = true; return; }
    if (this.armed && r === HOLE) return;
    if (this.hold) { this.ws = 0; this.fidT = 0; return; }
    if (c.ground?.tag === 'launcher' && this.slowT < 6) { this.hold = true; this.fidget(); return; } // stay on the plate, it does the jumping
    const hx = this.wx, hz = this.wz; let gx = this.tx, gy = this.ty, gz = this.tz; const n = this.race && this.node < this.R.nodes.length ? this.R.nodes[this.node] : null, across = !!n && jumpy(n) && !!this.edge && !!on?.moving;
    const tryTurn = (a: number) => { const cs = Math.cos(a), sn = Math.sin(a), x = hx * cs - hz * sn, z = hx * sn + hz * cs; if (this.probe(x, z, Math.min(far, 1.5)) > STEP) return false; this.wx = x; this.wz = z; this.turn = a > 0 ? 1 : -1; return true; };
    if (!on?.moving && (tryTurn(TURNS[0] * this.turn) || tryTurn(-TURNS[0] * this.turn))) return;
    if (r === HOLE) { // hop it if there is somewhere to come down
      let ux = hx, uz = hz; if (across) { gx = this.gx; gy = this.gy; gz = this.gz; const l = Math.hypot(gx - p.x, gz - p.z) || 1; ux = (gx - p.x) / l; uz = (gz - p.z) / l; }
      const wait = !this.race && !(on && shaky(on)) && this.wary && this.nearC.length > 0 && this.roll(ux * 7.4, uz * 7.4, 0, 0.9) < 9; // something will be there before I am
      if (!wait && (!across || this.open(n!, 0)) && this.reach(p.x, p.y, p.z, JUMP * (c.ground?.surface.jump ?? 1), TUNE.flutterTime, ux, uz, 0, gx, gy, gz, 7.4)) { if (across) { this.advance(this.edge); this.tx = gx; this.ty = gy; this.tz = gz; } this.wx = ux; this.wz = uz; this.hopNow = true; return; }
    }
    if (this.force > 0) { this.hopNow = true; return; }
    if (!on?.moving) for (let i = 1; i < TURNS.length; i++) if (tryTurn(TURNS[i] * this.turn) || tryTurn(-TURNS[i] * this.turn)) { if (this.race) this.lane *= 0.9; return; }
    this.pickT = Math.min(this.pickT, 0.1); if (!on?.moving && (this.blockT += this.lookDt) > 0.7) { this.escape(); return; } this.hold = true; this.tx = p.x; this.tz = p.z; this.fidget();
  }
  /** Waiting, the way people wait: never quite still. */
  private fidget() {
    const { c, rng, S } = this, p = c.pos, on = S.of.get(c.ground!) ?? null, plate = c.ground?.tag === 'launcher';
    if (on && on.moving) { if (this.anchorB !== on) { this.anchorB = on; this.anX = p.x - on.body.pos.x; this.anZ = p.z - on.body.pos.z; } this.tx = on.body.pos.x + this.anX; this.tz = on.body.pos.z + this.anZ; } if (plate && on) { this.tx = on.body.pos.x; this.tz = on.body.pos.z; }
    if ((this.fidT -= this.lookDt) <= 0) { this.fidT = rng.range(0.25, 0.8); const a = rng.range(0, 6.28), r = rng.range(0.4, 1.1); this.fx = Math.sin(a) * r; this.fz = Math.cos(a) * r; if (rng.chance(0.05 + this.me.showoff * 0.25)) this.hopNow = !on?.moving && this.elbowRoom(); }
    const dx = this.tx + this.fx - p.x, dz = this.tz + this.fz - p.z, d = Math.hypot(dx, dz) || 1; this.wx = dx / d; this.wz = dz / d; this.ws = d > 2.5 ? this.me.pace : clamp(d * 0.8, 0.12, 0.6);
    if (this.probe(this.wx, this.wz, 0.8) > STEP) { this.fx = -this.fx; this.fz = -this.fz; this.ws = 0; }
  }

  // --- other people, and showing off
  private social(dist: number) {
    const { c, rng, me, S } = this, p = c.pos, cs = this.level.world.characters, free = !this.hold && !this.armed;
    let shove = false;
    for (let i = 0; i < cs.length; i++) {
      const o = cs[i]; if (o === c || !o.active) continue; const dx = o.pos.x - p.x, dz = o.pos.z - p.z; if (dx > 4 || dx < -4 || dz > 4 || dz < -4 || Math.abs(o.pos.y - p.y) > 1) continue;
      const d = Math.hypot(dx, dz) || 0.1, f = (dx * this.wx + dz * this.wz) / d;
      if (free && d < 1.5 && f > 0.6 && o.vel.x * this.wx + o.vel.z * this.wz < 6) { const side = dx * this.wz - dz * this.wx > 0 ? 1 : -1; this.wx -= this.wz * 0.35 * side; this.wz += this.wx * 0.35 * side; }
      if (o.mode === 'dive' && this.sawT < 0) this.beware(o, dx, dz);
      if (this.race && this.shoveT < 0 && me.rowdy > 0.4 && d > 1.4 && d < 3.4 && f > 0.85 && o.invuln < 0 && !shove) { shove = true; const ok = (q: number) => S.ground(p.x + (dx / d) * q, p.z + (dz / d) * q, p.y + 1, 2.5) !== NONE && !S.hitTrack?.moving; if (ok(2) && ok(4) && (me.skill < 0.4 || !this.nearC.length || this.roll((dx / d) * 11, (dz / d) * 11, -1, 0.8) === 9) && (rng.chance(me.clumsy * 0.6) || (ok(5.5) && ok(7.5)))) { this.wx = dx / d; this.wz = dz / d; this.diveNow = 0.1; } }
    }
    if (shove) this.shoveT = this.diveNow > 0 ? rng.range(6, 16) / (0.5 + me.rowdy) : 0.3;
    if (!this.race && this.shoveT < 0 && !this.armed && this.strike()) return;
    if (!free || dist < 2) return;
    if (this.funT < 0) { // skip, hop or belly-flop for the sheer joy of it, but only with floor to spare
      this.funT = rng.range(2, 7) / (0.15 + me.showoff * 1.3); const ok = (d: number) => S.ground(p.x + this.wx * d, p.z + this.wz * d, p.y + 1.5, 3) !== NONE;
      if ((dist > 6 || !this.race) && ok(3.5) && ok(6.5) && ok(8.5) && (!this.nearC.length || (this.seen === 0 && this.roll(this.wx * RUN, this.wz * RUN, 0, 1) === 9)) && this.elbowRoom() && this.V.packed(c, p.x + this.wx * 6, p.y, p.z + this.wz * 6, 0.4) === 0) { this.hopNow = true; if (me.showoff > 0.5 && ok(11) && rng.chance(0.4)) this.diveNow = rng.range(0.4, 0.6); }
    }
    const f = this.level.finish; if (this.race && f && this.node >= this.R.nodes.length - 1 && Math.hypot(f.x - p.x, f.z - p.z) < 6 && rng.chance(0.04 + me.showoff * 0.1)) this.diveNow = 0.1;
    if ((this.nextPause -= this.lookDt) < 0) { this.nextPause = rng.range(3, 9) / (0.3 + me.dawdle); if (rng.chance(0.1 + me.dawdle * 1.2)) this.pauseT = rng.range(0.4, 0.7 + me.dawdle); }
    if (this.pauseT > 0 && !this.nearC.length) { this.ws = 0.28; const a = Math.sin(this.time * 5) * 0.9, x = this.wx; this.wx = x * Math.cos(a) - this.wz * Math.sin(a); this.wz = x * Math.sin(a) + this.wz * Math.cos(a); if (this.probe(this.wx, this.wz, 0.9) > STEP) this.pauseT = 0; }
  }

  // --- arena manners
  /** struckT: just tackled somebody. checkT: running into them on foot. stalkT: getting behind them. braceT: roots down. sawT: already reacted to a dive. */
  private prey: Character | null = null; private struckT = 0; private checkT = 0; private stalkT = 0; private lineT = 0; private braceT = 0; private sawT = 0; private keen = 0; private boinged = false; private dig = -1; private windX = 0; private windZ = 0;
  private homeB: Track | null = null; private offX = 0; private offY = 0; private offZ = 0; private strikeX = 0; private strikeY = 0; private strikeZ = 0;
  /** Room for a hop nobody asked for: nobody close by, or on their way down over my head. */
  private elbowRoom(r = 2.1) { const p = this.c.pos; for (const o of this.level.world.characters) { if (o === this.c || !o.active) continue; const dx = o.pos.x - p.x, dz = o.pos.z - p.z, dy = o.pos.y - p.y; if (dx * dx + dz * dz < r * r && dy > -1.5 && dy < 4) return false; } return true; }
  /** Appetite for shoving: personality first, but everybody gets ideas once there are only a few left. */
  private hunger() { const n = this.V.left, last = this.level.def.kind === 'survival'; return this.me.rowdy * 0.8 + (!last ? 0 : n <= 3 ? 0.42 : n <= 6 ? 0.3 : n <= 10 ? 0.12 : 0); }
  /** Breather between shoves: long in a crowd, short in a showdown. */
  private rest(E: number) { return (this.V.left > 8 ? this.rng.range(12, 26) : this.rng.range(3, 8)) / (0.4 + E); }
  /** Dive at whoever stands in the right place at the wrong time. */
  private strike(): boolean {
    const { c, me, rng, V } = this, p = c.pos, E = (this.keen = this.hunger()); if (E < 0.3 || c.mode !== 'run' || this.fear > 0) { this.shoveT = 0.5; return false; }
    const points = this.level.def.kind === 'points', careful = me.skill > 0.45 || me.brave < 0.4; let bv = 0.45 - E * 0.15, bx = 0, bz = 0, who: Character | null = null;
    for (const o of this.level.world.characters) {
      if (o === c || !o.active || !o.grounded || o.invuln > 0 || o.mode === 'plant') continue; const dx = o.pos.x - p.x, dz = o.pos.z - p.z; if (dx > 4.4 || dx < -4.4 || dz > 4.4 || dz < -4.4 || Math.abs(o.pos.y - p.y) > 0.7) continue;
      const f = V.fair(c, o); if (f < -5) continue; const j = V.judge(c, o, this.carryX, this.carryZ, careful); if (j === 0 && !points) continue; const v = j + f + (points ? 0.5 : 0) + rng() * 0.2; if (v > bv && V.eta > 0) { bv = v; bx = V.ux; bz = V.uz; who = o; }
    }
    if (!who || (me.skill > 0.4 && this.nearC.length && this.roll(bx * 11, bz * 11, -1, 0.8) < 9)) return false;
    const a = gauss(rng) * 0.12 * me.clumsy, cs = Math.cos(a), sn = Math.sin(a); this.wx = bx * cs - bz * sn; this.wz = bx * sn + bz * cs; this.ws = 1; this.hold = false; this.diveNow = 0.1; this.prey = who; this.struckT = 1.3; this.strikeX = p.x; this.strikeY = p.y; this.strikeZ = p.z; this.strikeB = this.S.of.get(c.ground!) ?? null; if (this.strikeB) { const b = this.strikeB.body.pos; this.offX = p.x - b.x; this.offY = p.y - b.y; this.offZ = p.z - b.z; }
    V.claim(c, who, rng.range(3, 6), true); this.shoveT = this.rest(E); this.stalkT = 0; return true;
  }
  /** Get the rival between me and the drop. True while busy with it. */
  private stalk(): boolean {
    const { c, V, S, rng } = this, p = c.pos, cs = this.level.world.characters; if (this.shoveT > 0 || this.race || this.level.def.kind === 'points') return false;
    if (this.stalkT <= 0) {
      if (this.prey && this.stalkT > -0.1) { this.prey = null; this.shoveT = rng.range(0.6, 2.2); return false; }
      this.prey = null; if ((this.keen = this.hunger()) < 0.3) return false; let bv = -1.2; for (const o of cs) { if (o === c || !o.active || !o.grounded || Math.abs(o.pos.y - p.y) > 1) continue; const d = Math.hypot(o.pos.x - p.x, o.pos.z - p.z); if (d > 9) continue; const v = V.fair(c, o) - d * 0.1 + rng() * 0.5; if (v > bv) { bv = v; this.prey = o; } }
      if (!this.prey) { this.shoveT = 0.6; return false; } this.stalkT = rng.range(1.5, 3); this.lineT = 0; V.claim(c, this.prey, this.stalkT, false);
    }
    const o = this.prey!; if (!o.active || Math.abs(o.pos.y - p.y) > 1.6) { this.stalkT = 0; return false; }
    if ((this.lineT -= this.lookDt) > 0) return true; this.lineT = 0.2;
    const e = V.edgeOf(o.pos.x, o.pos.y, o.pos.z, this.turn), dx = o.pos.x - p.x, dz = o.pos.z - p.z, d = Math.hypot(dx, dz) || 1, ux = e < 9 ? V.ux : dx / d, uz = e < 9 ? V.uz : dz / d;
    if (e < 2 && d < 3.2 && d > 1 && (dx * ux + dz * uz) / d > 0.8 && o.mode !== 'plant' && rng.chance(0.5)) { this.checkT = 0.7; V.claim(c, o, 3, true); this.stalkT = 0; this.shoveT = this.rest(this.keen); return true; }
    for (const q of [3, 2.1]) { const x = o.pos.x - ux * q, z = o.pos.z - uz * q; if (S.ground(x, z, p.y + 1.2, 2.6) !== NONE && S.ground((x + p.x) / 2, (z + p.z) / 2, p.y + 1.2, 2.6) !== NONE) { this.tx = x; this.tz = z; this.ty = p.y; this.goal = null; return true; } }
    this.stalkT = 0; return false;
  }
  /** Shoulder first, and stop short of the edge. */
  private charge(): boolean {
    const { c, S } = this, p = c.pos, o = this.prey; if (!o || !o.active || c.mode !== 'run') { this.checkT = 0; return false; }
    const dx = o.pos.x + o.vel.x * 0.1 - p.x, dz = o.pos.z + o.vel.z * 0.1 - p.z, d = Math.hypot(dx, dz) || 1, v = Math.hypot(c.vel.x - this.carryX, c.vel.z - this.carryZ), q = 0.4 + v * 0.055; this.wx = dx / d; this.wz = dz / d; this.ws = 1; this.hold = false; this.tick = 1;
    if (d > 4 || S.ground(p.x + this.wx * q, p.z + this.wz * q, p.y + 1, 2.4) === NONE) { this.checkT = 0; this.escT = 0.25; this.escX = -this.wx; this.escZ = -this.wz; this.wx = this.escX; this.wz = this.escZ; return true; } return true;
  }
  /** Sliding toward a drop after a tackle: hop out of it and turn round in the air. */
  private save() {
    const { c, S, inp } = this, p = c.pos, v = Math.hypot(c.vel.x, c.vel.z) || 1, ux = c.vel.x / v, uz = c.vel.z / v; inp.mx = -ux * 0.5; inp.mz = -uz * 0.5;
    for (const q of [0.7, 1.4, 2.2]) if (S.ground(p.x + ux * q, p.z + uz * q, p.y + 1, 2.6) === NONE) { inp.jump = true; return; }
  }
  private goHome() { this.home = true; this.homeB = this.strikeB; this.homeX = this.strikeX; this.homeY = this.strikeY; this.homeZ = this.strikeZ; }
  private strikeB: Track | null = null;
  /** Somebody is flying at me. */
  private beware(o: Character, dx: number, dz: number) {
    const { c, me, rng } = this, vx = o.vel.x - c.vel.x, vz = o.vel.z - c.vel.z, v = Math.hypot(vx, vz) || 1, near = -(dx * vx + dz * vz) / v; if (o.modeT < me.react * 0.7 || near < 0.6 || v < 5 || Math.abs(dx * vz - dz * vx) / v > 1.1 || c.mode !== 'run') return;
    this.sawT = 0.7; if (!rng.chance(0.05 + 0.85 * me.skill)) return; const t = (near - 0.85) / v; if (t > 0.13 && rng.chance(0.6 - me.planter * 0.45)) this.hopNow = true; else if (c.plantLeft > 0.3) this.braceT = Math.max(0.2, t + 0.2);
  }
  /** Wind or a running floor taking me toward a drop: some plant, the rest lean (walk() does that). */
  private swept() {
    const { c, S, me, rng } = this, p = c.pos, b = c.ground?.surface.belt, x = this.windX * TUNE.windDrift + (b?.x ?? 0), z = this.windZ * TUNE.windDrift + (b?.z ?? 0), v = Math.hypot(x, z); if (v < 2.5 || c.plantLeft < 0.4 || this.braceT > 0 || c.mode === 'dive') return;
    if ([1.4, 2.6].some((q) => S.ground(p.x + (x / v) * q, p.z + (z / v) * q, p.y + 1, 3) === NONE) && rng.chance((0.1 + 0.5 * me.planter) * (0.3 + me.skill))) this.braceT = rng.range(0.3, 0.6);
  }
  /** Somebody is standing where I come down: aim for a gap in the crowd instead of bouncing from head to head. Off a head, get right out of there. Arenas only: on a course the landing spot matters more. */
  private landClear() {
    const { c, V, S, boinged } = this, p = c.pos, T = boinged ? this.aT + c.flutterLeft * 0.7 : this.aT; if (c.mode !== 'run' || this.race) return; const now = V.packed(c, this.ax, p.y, this.az, T); if (now === 0) return;
    const reach = RUN * Math.max(T, 0.15) * 0.9 + 0.3, k = slot(T), rings = boinged ? 3 : 2; let best = now * 6, bx = this.ax, bz = this.az;
    for (let j = 0; j < rings; j++) for (let i = 0; i < 9; i++) {
      const r = 1.2 + j * 1.15, a = ((i + j * 0.5) / 9) * 6.283, x = this.ax + Math.sin(a) * r, z = this.az + Math.cos(a) * r, far = Math.hypot(x - p.x, z - p.z), v = V.packed(c, x, p.y, z, T) * 6 + r * 0.3 + Math.max(0, far - reach) * 3; if (v < best && S.ground(x, z, p.y + 0.5, 5, k) !== NONE && S.ny > 0.7) { best = v; bx = x; bz = z; }
    }
    this.ax = bx; this.az = bz; if (c.flutterLeft > 0.05 && !this.forget && (boinged || best > 1.6)) { this.flut = true; this.aT = Math.max(this.aT, Math.min(T, Math.hypot(bx - p.x, bz - p.z) / RUN)); }
  }

  /** Somebody right above: jumping now would only knock heads on feet. */
  private underfoot() { const p = this.c.pos; for (const o of this.level.world.characters) { if (o === this.c || !o.active) continue; const dx = o.pos.x - p.x, dz = o.pos.z - p.z, dy = o.pos.y - p.y; if (dy > 0.8 && dy < 3.2 && dx * dx + dz * dz < 1) return true; } return false; }

  // --- signs of life
  private stX = 0; private stZ = 0; private stT = 0; private shufT = 0; private shX = 0; private shZ = 0; private cheered = false;
  /** Nobody stands on one spot for long: shuffle to the emptiest side. */
  private restless(dt: number) {
    const { c, rng, S, V } = this, p = c.pos, x = p.x, z = p.z; if (this.shufT > 0) return; if (Math.hypot(x - this.stX, z - this.stZ) > 0.5) { this.stX = x; this.stZ = z; this.stT = 0; return; }
    if ((this.stT += dt) < 1.1 || (this.lastOn && shaky(this.lastOn))) return; this.stT = rng.range(0.2, 0.6); let bv = 1e9; const a0 = rng.range(0, 6.283);
    for (let i = 0; i < 6; i++) { const a = a0 + i * 1.047, ux = Math.sin(a), uz = Math.cos(a), v = V.packed(c, x + ux * 1.1, p.y, z + uz * 1.1, 0.2) + rng() * 0.3; if (v < bv && S.ground(x + ux * 1.5, z + uz * 1.5, p.y + 0.8, 1.8) !== NONE) { bv = v; this.shX = ux; this.shZ = uz; } }
    if (bv < 1e9) this.shufT = rng.range(0.25, 0.45);
  }
  /** Time is nearly up and we are through: jump for joy. */
  private cheer(air: boolean) {
    const L = this.level, k = L.def.kind; if (k === 'race' || this.cheered) return; const left = (1 - L.heat) * L.def.duration; if (left > 0.75 || air || left > 0.35 + this.me.dawdle * 0.3 + this.me.showoff * 0.1) return;
    this.cheered = true; if (k === 'points') { let n = 0, up = 0; for (const o of L.world.characters) { n++; if (o.score > this.c.score) up++; } if (up > n / 2) return; } this.inp.jump = true;
  }

  // --- things that swing, slam, roll and punch
  /** Time of the first hit if I move at (vx,vz), jumping at `jumpAt` (-1 never, -2 falling, -3 fluttering). 9 = safe. */
  private roll(vx: number, vz: number, jumpAt: number, lim: number): number {
    const { c, S, nearT, nearC, w0 } = this, p = c.pos, n = nearC.length, gn = c.groundN, slope = c.grounded ? -(vx * gn.x + vz * gn.z) / Math.max(0.5, gn.y) : 0, K = Math.round(lim / KDT);
    for (let k = 0; k <= K; k++) {
      const t = k * KDT, x = p.x + vx * t, z = p.z + vz * t, a = t - jumpAt; let y = p.y + slope * t; if (jumpAt === -2) y = p.y + c.vel.y * t - (G / 2) * t * t; else if (jumpAt === -3) { const h = Math.min(t, c.flutterLeft), f = t - h; y = p.y - 1.3 * h - 1.3 * f - (G / 2) * f * f; } else if (jumpAt >= 0 && a > 0) y = Math.max(y, p.y + slope * jumpAt + JUMP * a - (G / 2) * a * a);
      const q = slot(t * (1 + this.tErr));
      for (let i = 0; i < n; i++) {
        const tr = nearT[i], d = S.clearance(tr, nearC[i], q, x, y, z) + TUNE.radius, sx = S.nx * d, sy = S.nyy * d, sz = S.nz * d, j = i * 3;
        if (k) { // closest pass between the two looks, seen from the thing
          const ax = w0[j], ay = w0[j + 1], az = w0[j + 2], ex = sx - ax, ey = sy - ay, ez = sz - az, l2 = ex * ex + ey * ey + ez * ez, u = l2 > 1e-6 ? clamp(-(ax * ex + ay * ey + az * ez) / l2, 0, 1) : 1, mx = ax + ex * u, my = ay + ey * u, mz = az + ez * u, m = Math.hypot(mx, my, mz);
          if (m < TUNE.radius + 0.1 || d < TUNE.radius) { const al = Math.hypot(ax, ay, az) || 1; /* only its own speed counts: slow things nudge, they do not knock, but they do spoil a jump */ if (!tr || nearC[i].knockAlways || q < 1 || (jumpAt >= 0 && a > 0) || S.sweep(tr, q, x, y + 0.7, z, ax / al, ay / al, az / al) > 0.12) return t - KDT * (1 - u); }
        }
        w0[j] = sx; w0[j + 1] = sy; w0[j + 2] = sz;
      }
    }
    return 9;
  }
  private dodge() {
    const { c, S, me, rng, nearT, nearC } = this, p = c.pos; nearT.length = nearC.length = 0;
    for (const t of S.threats) { const q = t.body.pos, r = t.rad + 6.5, dx = q.x - p.x, dz = q.z - p.z; if (dx > r || dx < -r || dz > r || dz < -r || q.y - p.y > t.rad + 3 || p.y - q.y > t.rad + 3) continue; for (const k of t.hurt) if (k.enabled && nearC.length < 16) { nearT.push(t); nearC.push(k); } }
    for (const k of S.bumpers) if (k.enabled && Math.abs(k.pos.x - p.x) < 6 && Math.abs(k.pos.z - p.z) < 6 && Math.abs(k.pos.y - p.y) < 3 && nearC.length < 16) { nearT.push(null); nearC.push(k); }
    const was = this.answer; this.answer = GO; if (!nearC.length || this.blindT > 0 || c.invuln > 0.7) { this.seen = 0; return; }
    if (this.armed && (p.x - this.px) * this.hx + (p.z - this.pz) * this.hz > -2) return;
    const on = c.ground, tr = S.of.get(on!), bx = tr?.vx ?? 0, bz = tr?.vz ?? 0, s = RUN * this.ws * (on?.surface.speed ?? 1), vx = this.wx * s, vz = this.wz * s, still = this.ws < 0.1;
    const tired = Math.min(0.3, this.slowT * 0.08), hor = clamp(0.42 + 0.36 * me.skill + (1 - me.brave) * 0.12 - tired, 0.3, 0.8), go = this.roll(still ? bx : vx, still ? bz : vz, -1, 0.8);
    if (go > hor) { this.seen = 0; this.dig = -1; return; } if (this.hopNow) return;
    this.seen += this.lookDt; if (this.seen < me.react && was === GO) return;
    if (was === PLANT && c.mode === 'plant' && this.roll(bx, bz, -1, 0.5) < 9) { this.answer = PLANT; return; }
    // sharp bots in an arena often just wait for it and root at the last moment
    if (!this.race && this.dig < 0) this.dig = c.plantLeft > 0.5 && rng.chance(0.1 + 0.65 * me.skill ** 2) ? 1 : 0; if (this.dig === 1 && !this.race && c.plantLeft > 0.3 && c.mode === 'run') { if (go < 0.27) this.answer = PLANT; return; }
    let top = -9, act = GO; const safe = (x: number, z: number) => S.ground(p.x + x * 0.3, p.z + z * 0.3, p.y + 1.2, 2.8) !== NONE;
    const offer = (a: number, x: number, z: number, jumpAt: number, prog: number, bias: number) => {
      const hit = a === GO ? go : this.roll(x, z, jumpAt, jumpAt < 0 ? 0.8 : 1); let v = prog * (0.3 + 0.4 * me.brave) + bias + (a === was ? 0.12 : 0) + rng() * 0.12 * (1 - me.skill); if (hit < 9) v -= 1.5 - hit; if (a !== GO && v > top && a !== STAY && !safe(x, z)) v -= 1.3; if (v > top) { top = v; act = a; if (a === HOP) { this.vX = x; this.vZ = z; } }
    };
    offer(GO, vx, vz, -1, 1, -0.1); if (c.mode === 'run') { offer(HOP, vx, vz, 0, 1, me.showoff * 0.08 - 0.02); offer(HOP_SOON, vx, vz, 0.15, 1, 0); offer(HOP_SOON, vx, vz, 0.3, 1, 0); }
    offer(STAY, bx, bz, -1, 0, -0.03 * tired); if (top < 0.05) { offer(HOP, bx, bz, 0, 0, -0.05); const l = Math.hypot(this.wx, this.wz) || 1, ux = this.wx / l, uz = this.wz / l, q = RUN * 0.72; offer(BACK, -ux * RUN + bx, -uz * RUN + bz, -1, -0.8, 0); offer(LEFT, (ux + uz) * q, (uz - ux) * q, -1, 0.6, 0); offer(RIGHT, (ux - uz) * q, (uz + ux) * q, -1, 0.6, 0); }
    if (go < 0.45 && c.plantLeft > 0.35 && c.mode === 'run' && -0.2 + me.planter * 0.6 > top && rng.chance(0.25 + me.skill * 0.75)) act = PLANT; else if (!this.race && act !== PLANT && top < 0.1 && go < 0.3 && c.plantLeft > 0.3 && c.mode === 'run' && rng.chance(me.skill ** 2)) act = PLANT;
    this.answer = act === HOP_SOON ? GO : act; if (act === HOP) { this.hopNow = this.vault = true; this.answer = GO; }
  }

  private walk(held: boolean) {
    const { c, inp } = this, p = c.pos, g = c.ground, surf = g?.surface, top = RUN * (surf?.speed ?? 1), grip = surf?.grip ?? 1;
    // ride: carried along with the floor. slip: floor sliding away under the feet (belts, rolling logs), which we walk against
    let rideX = 0, rideZ = 0, slipX = 0, slipZ = 0; if (g) { const w = g.angVel, rx = p.x - g.pos.x, ry = p.y - g.pos.y, rz = p.z - g.pos.z; rideX = g.vel.x + w.y * rz; rideZ = g.vel.z - w.y * rx; slipX = -w.z * ry + (surf!.belt?.x ?? 0); slipZ = w.x * ry + (surf!.belt?.z ?? 0); }
    this.carryX = rideX + slipX; this.carryZ = rideZ + slipZ;
    { const w = Math.hypot(this.windX, this.windZ) * TUNE.windDrift, k = TUNE.windDrift * (w > TUNE.windMax ? TUNE.windMax / w : 1); slipX += this.windX * k; slipZ += this.windZ * k; } // lean into the wind
    if (c.mode === 'slide' && this.struckT > 0) { this.save(); return; }
    let wx = this.wx, wz = this.wz, sp = this.ws; const l = Math.hypot(wx, wz) || 1; wx /= l; wz /= l;
    // ease into turns; snap only when something is coming
    const k = this.answer !== GO || this.hopNow || this.diveNow > 0 ? 1 : 0.22; this.easeX += (wx * sp - this.easeX) * k; this.easeZ += (wz * sp - this.easeZ) * k; const el = Math.hypot(this.easeX, this.easeZ);
    if (el > 0.03) { wx = this.easeX / el; wz = this.easeZ / el; sp = Math.min(sp, el * 1.15); }
    if (this.shufT > 0 && this.answer === GO && !this.armed && this.diveNow <= 0 && this.checkT <= 0) { wx = this.shX; wz = this.shZ; sp = 0.6; }
    if (this.armed) this.takeOff();
    switch (this.answer) { case STAY: sp = 0; break; case PLANT: inp.plant = true; sp = 0; break; case BACK: wx = -wx; wz = -wz; sp = 1; break; case LEFT: { const x = wx; wx = (wx + wz) * 0.707; wz = (wz - x) * 0.707; sp = 1; break; } case RIGHT: { const x = wx; wx = (wx - wz) * 0.707; wz = (wz + x) * 0.707; sp = 1; break; } }
    const under = this.hopNow && !this.race && this.underfoot(); if (under) sp = 0; // wait for them to pass
    if (this.braceT > 0 && !this.hopNow) { inp.plant = true; sp = 0; }
    const gx = rideX + slipX, gz = rideZ + slipZ; let mx: number, mz: number;
    if (sp < 0.7) { mx = (wx * sp * top - slipX) / top; mz = (wz * sp * top - slipZ) / top; } else { // as fast as possible along the wanted line, over ground
      const dot = wx * gx + wz * gz, D = dot * dot + top * top * sp * sp - gx * gx - gz * gz, s = D > 0 ? dot + Math.sqrt(D) : 0; if (s > 0.5) { mx = (wx * s - gx) / top; mz = (wz * s - gz) / top; } else { mx = wx - gx / top; mz = wz - gz / top; }
    }
    if (grip < 0.5 && this.answer === GO) { // slippery: push on the difference between how we slide and how we want to
      const d = Math.hypot(this.tx - p.x, this.tz - p.z), want = Math.min(top, Math.sqrt(2 * 60 * grip * 0.75 * d + 9)), rx = (c.vel.x - gx) / top, rz = (c.vel.z - gz) / top, ex = (wx * want) / top - rx, ez = (wz * want) / top - rz, e = Math.hypot(ex, ez), a2 = Math.min(0.98, rx * rx + rz * rz);
      if (e > 0.05) { const ux = ex / e, uz = ez / e, b = rx * ux + rz * uz, k = -b + Math.sqrt(Math.max(0, b * b + 1 - a2)); mx = rx + ux * k; mz = rz + uz * k; }
    }
    const m = Math.hypot(mx, mz); if (m > 1) { mx /= m; mz /= m; } inp.mx = mx; inp.mz = mz;
    if (this.hopNow && !held && !under) { inp.jump = true; this.floorY = p.y; this.hopNow = false; }
    if (this.diveNow > 0 && this.diveNow <= 0.1 && c.mode === 'run') { inp.dive = true; this.diveNow = 0; inp.mx = wx; inp.mz = wz; }
  }
  /** Every step while a jump is armed: go when the floor really ends, give or take this bot's judgement. */
  private takeOff() {
    const { c, S, rng } = this, p = c.pos, a = (p.x - this.px) * this.hx + (p.z - this.pz) * this.hz; if (a < -4 || c.mode !== 'run') return;
    if (this.judged !== this.node) { this.judged = this.node; const k = this.klutz(); this.early = 0.42 + Math.abs(gauss(rng)) * 1.2 * k + rng() * 0.12; if (rng.chance(k * 0.14)) this.early = -0.6; this.forget = rng.chance(k * 0.6); }
    const g = this.early < 0 ? S.ground(p.x - this.hx * 0.4, p.z - this.hz * 0.4, p.y + 0.7, 1.7) : S.ground(p.x + this.hx * this.early, p.z + this.hz * this.early, p.y + 0.7, 1.7);
    if (g !== NONE && a < 1.2 && S.ground(p.x + this.hx * 1.3, p.z + this.hz * 1.3, p.y + 2.05, 2.05) < p.y + 0.3) return;
    const act = this.R.nodes[this.node].act, gx = this.gx, gy = this.gy, gz = this.gz; this.hopNow = true; if (act === 'dive') this.diveNow = rng.range(0.38, 0.55); const f = this.forget; this.advance(this.edge); this.forget = f && act !== 'flutter'; this.tx = gx; this.ty = gy; this.tz = gz;
  }
}
