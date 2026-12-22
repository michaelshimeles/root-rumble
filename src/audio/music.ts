import { makeRng, type Rng } from '../core/rng';
import { HOLD, takes, type Ins } from './band';
import { compose, heat, parse, SONGS, stepLen, type Ev, type Song } from './songs';
import { work } from './worker';

export type SongName = keyof typeof SONGS;
/** channel strip per player: level, pan */
const DESK: Record<Ins, [number, number]> = {
  ban: [0.8, -0.26], mut: [0.72, 0.3], jug: [0.6, 0], kaz: [0.56, 0.08], hum: [0.21, -0.12], stomp: [0.72, 0], clap: [0.6, 0.2], spoon: [0.8, 0.45],
  board: [0.7, -0.42], pot: [0.56, 0.36], pan: [0.55, -0.34], lid: [0.6, 0.28], can: [0.48, -0.2], seed: [0.9, 0.52],
};

/** Rendered notes, shared by all songs. Oldest are dropped past the memory cap. */
export class NoteBank {
  private map = new Map<string, AudioBuffer>(); private bytes = 0; /** notes the worker had not finished in time */ late = 0;
  constructor(private ctx: BaseAudioContext, private cap = 48e6) {}
  has(i: Ins, n: number) { return this.map.has(i + n); }
  get(i: Ins, n: number): AudioBuffer {
    const k = i + n, b = this.map.get(k); if (b) { this.map.delete(k); this.map.set(k, b); return b; }
    this.late++; return this.put(i, n, work({ sr: this.ctx.sampleRate, note: [i, n] }));
  }
  put(i: Ins, n: number, d: Float32Array<ArrayBuffer>) {
    const k = i + n, had = this.map.get(k); if (had) return had;
    const b = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate); b.copyToChannel(d, 0); this.map.set(k, b); this.bytes += d.length * 4;
    for (const [old, o] of this.map) { if (this.bytes <= this.cap || old === k) break; this.map.delete(old); this.bytes -= o.length * 4; }
    return b;
  }
}

/** Plays one song forever into its own bus, a step at a time, just ahead of the clock. */
export class Player {
  readonly bus: GainNode; readonly song: Song; private chan = {} as Record<Ins, AudioNode>;
  private rng: Rng; private part = 0; private bar = 0; private step = 0; private pass = 0; private evs: Ev[]; /** every note this song needs, in order of appearance */ readonly needs: [Ins, number][] = [];
  /** time of the next unscheduled step */
  next: number; slips = 0; notes = 0; loops: number[] = []; deadAt = Infinity; readonly born: number;

  constructor(private ctx: BaseAudioContext, private bank: NoteBank, public name: SongName, out: AudioNode, at: number, seed: number) {
    this.song = SONGS[name]; this.bus = ctx.createGain(); this.bus.connect(out); this.rng = makeRng(seed); this.next = at; this.born = ctx.currentTime;
    for (const k of Object.keys(DESK) as Ins[]) { const g = ctx.createGain(), p = ctx.createStereoPanner(); g.gain.value = DESK[k][0] * this.song.gain; p.pan.value = DESK[k][1]; g.connect(p).connect(this.bus); this.chan[k] = g; }
    this.evs = compose(this.song, 0, 0, 0, this.rng);
    const dry = makeRng(seed + 1), seen = new Set<string>();
    this.song.form.forEach((f, fi) => { for (let b = 0; b < parse(this.song.parts[f.s]).bars; b++) for (const e of compose(this.song, fi, b, 0, dry)) if (!seen.has(e.i + e.n)) { seen.add(e.i + e.n); this.needs.push([e.i, e.n]); } });
  }
  /** Semitones above C the band is in right now, so stings can match. */
  get key() { return (this.song.key + (this.song === SONGS.final ? (this.song.form[this.part].t ?? 0) + 5 : 0)) % 12; }

  pump(now: number, until: number, intensity: number, silent = false) {
    // a long stall: pick the tune up where it stopped instead of machine-gunning the backlog
    if (this.next < now - 0.02) { this.next = now + 0.04; this.slips++; }
    const S = this.song, bpm = S.bpm * (1 + S.push * intensity);
    while (this.next < until) {
      if (!silent) for (const e of this.evs) if (e.s === this.step) { const h = heat(e.hot, intensity); if (h > 0.02) this.note(e, h, bpm, now); }
      this.next += stepLen(S, this.step, bpm);
      if (++this.step < 16) continue;
      this.step = 0;
      if (++this.bar >= parse(S.parts[S.form[this.part].s]).bars) { this.bar = 0; if (++this.part >= S.form.length) { this.part = S.loopFrom; this.pass++; this.loops.push(this.next); } }
      this.evs = compose(S, this.part, this.bar, this.pass, this.rng);
    }
  }
  private note(e: Ev, h: number, bpm: number, now: number) {
    const c = this.ctx, t = Math.max(now, this.next + e.o), src = c.createBufferSource(), g = c.createGain(), v = e.v * h; this.notes++;
    src.buffer = this.bank.get(e.i, e.n); g.gain.setValueAtTime(v * v * 0.4 + v * 0.6, t); src.connect(g).connect(this.chan[e.i]); src.start(t);
    if (takes(e.i)) src.playbackRate.value = 0.98 + this.rng() * 0.04;
    const hold = HOLD[e.i]; if (hold) { const end = t + Math.min(hold - 0.14, (e.d * 15) / bpm), rel = e.i === 'hum' ? 0.07 : 0.022; g.gain.setTargetAtTime(0, end, rel); src.stop(end + rel * 7); }
    src.onended = () => { src.disconnect(); g.disconnect(); };
  }
  fade(at: number, tau: number) { this.bus.gain.cancelScheduledValues(at); this.bus.gain.setTargetAtTime(0, at, tau); this.deadAt = at + tau * 8; }
  dispose() { this.bus.disconnect(); }
}
