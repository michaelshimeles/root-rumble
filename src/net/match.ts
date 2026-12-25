import { clamp } from '../core/rng';
import { STEP } from '../game/round';
import type { LevelDef } from '../levels/types';
import type { Link } from './client';
import { MirrorRound } from './mirror';
import { applySync, Bin, capture, encState, readSnap, STATE_EVERY, type RoundInfo, type SnapState, type ToClient } from './protocol';

const TICK_MS = STEP * 1000;
/** Ticks: further behind than JUMP and we skip ahead, longer gone than GONE and the server may have put a bot in our body. */
const JUMP = 30, GONE = 125;
/** One online round on this machine: keeps the mirror on the server's clock and trades reports. */
export class NetMatch {
  round: MirrorRound; myId: number; /** set when both sides built different geometry */ mismatch = false; private cursor = -1;
  /** newest word on everybody since the last frame, so a burst after a stall counts once */
  private news = new Map<number, { s: SnapState; tick: number }>();
  /** who this dive has hit already */
  private struck = new Set<number>();
  private lastFix = { x: NaN, y: 0, z: 0, at: 0 }; private awayUntil = 0;
  /** runs before every simulation step (autopilot) */
  beforeStep: (() => void) | null = null;
  /** the server put us somewhere else. yaw: which way to look now, null for a small nudge that should not turn anybody's view */
  onPlaced: ((yaw: number | null) => void) | null = null;
  constructor(private link: Link, public info: RoundInfo, def: LevelDef, pid: number) {
    this.myId = info.field.find((e) => e.pid === pid)?.id ?? -1;
    this.round = new MirrorRound(def, info.field.map((e) => ({ id: e.id, name: e.name, isBot: !e.pid, skill: 0.5 })), info.quota, info.seed, this.myId, info.start);
    const R = this.round, w = R.level.world; if (R.me && this.startsIn < 0) link.send({ t: 'where' }); // the race is on already: after a refresh we may be far from the start
    this.mismatch = w.colliders.length !== info.colliders;
    w.onTackle = (a, b, nx, nz) => {
      if (a !== R.me || R.phase !== 'play') return;
      if (this.struck.has(b.id)) return; this.struck.add(b.id);
      if (b.mode === 'plant') { w.emit('block', b, 7); return; } // we bounced off, on this screen too
      link.send({ t: 'hit', id: b.id, nx, nz }); w.emit('shove', a, 8); if (b.mode !== 'stun') R.tackled(b, nx, nz);
    };
  }
  /** seconds until play starts, negative once it runs */
  get startsIn() { return (this.info.t0 + this.info.start * TICK_MS - this.link.serverNow()) / 1000; }
  /** Advance to the present. Returns how far we are between two steps, 0..1. */
  pump(dt: number): number {
    this.hear(); const R = this.round, me = R.me, now = this.link.serverNow(), goal = (now - this.info.t0) / TICK_MS, ahead = Math.max(0, dt / STEP), gap = goal - this.cursor - ahead;
    // a small clock error is walked off at a few percent of game speed, which nobody can see; a hitch or a long gap is skipped
    if (this.cursor < 0 || Math.abs(gap) > JUMP || (dt > 0.09 && gap > 2)) this.cursor = Math.max(this.cursor, goal, 0);
    else { const r = Math.min(0.35, 0.04 + Math.max(0, Math.abs(gap) - 1.5) * 0.05) * ahead; this.cursor += ahead + (Math.abs(gap) < 0.5 ? 0 : clamp(gap, -r, r)); } // less than half a step is noise, and following it would only ripple
    const to = Math.floor(this.cursor), late = to - R.tick;
    if (late > GONE && R.phase === 'play' && me && !me.finished && !me.eliminated && !R.away && R.replaced) { R.away = me.remote = true; this.awayUntil = now + 1500; }
    if (R.away && (now > this.awayUntil || !R.replaced)) this.wake();
    // nobody steered while we were stuck: wait where we stood (or ride along), do not run on blind
    const hold = me && !me.remote && late > 12 ? to - 3 : 0; let due = false;
    if (hold) me!.remote = true;
    while (R.tick < to) { if (hold && R.tick >= hold) me!.remote = false; this.beforeStep?.(); R.step(); if (me && me.mode !== 'dive' && me.mode !== 'slide') this.struck.clear(); if (R.tick % STATE_EVERY === 0) due = true; }
    if (due) this.report(); return this.cursor - to;
  }
  private wake() { const R = this.round; R.away = false; if (R.me) R.me.remote = false; }
  private report() { const R = this.round, me = R.me; if (!me || me.finished || me.eliminated || R.phase === 'over') return; this.link.sendBin(encState(this.info.round, R.tick, capture(me, R.G, undefined, R.inputs.get(me.id)))); }
  private hear() { if (!this.news.size) return; for (const n of this.news.values()) this.round.receive(n.s, n.tick); this.news.clear(); }
  binary(d: DataView) {
    const kind = d.getUint8(0); if (d.getUint8(1) !== this.info.round) return; const tick = d.getUint32(2);
    this.link.atLeast?.(this.info.t0 + tick * TICK_MS);
    if (kind === Bin.Snap) for (const s of readSnap(d)) { const o = this.news.get(s.id)?.s; if (o) { s.cp ??= o.cp; s.score ??= o.score; } this.news.set(s.id, { s, tick }); }
    else if (kind === Bin.Sync && !this.mismatch) applySync(d, this.round.level);
  }
  message(m: ToClient) {
    const R = this.round, me = R.me, w = R.level.world;
    if (m.t === 'over' && m.round === this.info.round) { this.hear(); if (R.away) this.wake(); R.settle(m.safe, m.out); }
    else if (m.t === 'bonk' && me?.active && !me.remote) {
      // planted when it hit, on the diver's clock, though we have let go since
      if (me.mode !== 'plant' && (R.tick - R.plantedAt) * TICK_MS < clamp(this.link.rtt ?? 100, 50, 250)) { if (me.invuln <= 0) { me.invuln = 0.35; w.emit('block', me, m.p); } } else me.bonk(w, m.nx, m.nz, m.p, m.up);
    } else if (m.t === 'fix' && me && !me.finished && !me.eliminated) {
      // reports already under way when the server overruled us are refused too, each with the same answer
      const f = this.lastFix, now = this.link.serverNow(); if (f.x === m.x && f.y === m.y && f.z === m.z && now - f.at < 1500 && !R.away) return; this.lastFix = { x: m.x, y: m.y, z: m.z, at: now };
      const far = Math.hypot(m.x - me.pos.x, m.y - me.pos.y, m.z - me.pos.z), anew = R.away || far > 5;
      this.wake(); me.reset(me.pos.set(m.x, m.y, m.z), m.yaw); me.checkpoint = Math.max(me.checkpoint, m.cp); me.active = true; me.lost = false; if (anew || far > 1.5) this.onPlaced?.(anew ? m.yaw : null);
    }
  }
}
