import { clamp, makeRng } from '../core/rng';
import { EMOTES } from '../net/protocol';
import type { GameEvent } from '../physics/world';
import type { Track, UiSound } from './audio';
import { NoteBank, Player } from './music';
import { COMPOST, RECIPES, RULES, UI, type Bank } from './sfx';
import { work, type Done, type Job } from './worker';

const VOICES = 24, OTHERS = 14, LOOKAHEAD = 0.35, CEIL = 0.87, KNEE = 0.68;
interface Voice { kind: string; mine: boolean; pri: number; vol: number; start: number; end: number; g: GainNode; srcs: AudioBufferSourceNode[] }
type Clip = Bank | 'compost';

/**
 * Mixer + voices + music on any audio context, live or offline.
 *   song bus > duck > music volume --+--> limiter > soft clip > out
 *   event voices > glue compressor --+
 *   ui stings ------ sfx volume -----+      both also feed a small barn reverb
 */
export class Rig {
  private musicIn: GainNode; private duckG: GainNode; private musicVol: GainNode; private sfxIn: GainNode; private uiIn: GainNode; private sfxVol: GainNode;
  private notes: NoteBank; private clips = new Map<string, AudioBuffer>(); private rng = makeRng(4242); private queue: Job[] = [];
  private voices: Voice[] = []; private lastAt = new Map<string, [number, number]>(); private dying: Player[] = [];
  player: Player | null = null; track: Track = 'none'; private heat = 0; private silent = false;
  peakVoices = 0; dropped = 0; stolen = 0;

  /** send = hand a render job to a worker; without it jobs run in small slices inside pump() */
  constructor(readonly ctx: BaseAudioContext, private clock: () => number = () => ctx.currentTime, private seed = 1, private send: ((j: Job) => void) | null = null) {
    const gain = (v: number, to?: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    // master: limiter for the loud moments, then a curve that can never pass CEIL
    const clip = ctx.createWaveShaper(), N = 4097, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) { const x = ((i / (N - 1)) * 2 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < KNEE ? a : KNEE + (CEIL - KNEE) * Math.tanh((a - KNEE) / (CEIL - KNEE))); }
    clip.curve = curve; clip.connect(ctx.destination);
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -7; lim.knee.value = 5; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.14;
    lim.connect(gain(0.5 * 0.78, clip)); // the curve spans +-2; 0.78 takes back the compressor's built-in makeup
    const mix = gain(1, lim);
    this.musicVol = gain(0, mix); this.duckG = gain(1, this.musicVol); this.musicIn = gain(1, this.duckG);
    this.sfxVol = gain(0, mix); this.uiIn = gain(1, this.sfxVol);
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -18; glue.knee.value = 10; glue.ratio.value = 4; glue.attack.value = 0.004; glue.release.value = 0.16;
    glue.connect(gain(0.86, this.sfxVol)); this.sfxIn = gain(1, glue);
    const barn = ctx.createConvolver(); barn.buffer = this.barn(); barn.connect(mix); this.musicVol.connect(gain(0.16, barn)); this.sfxVol.connect(gain(0.12, barn));
    this.notes = new NoteBank(ctx);
  }
  // ------------------------------------------------ rendering ahead of need
  private ask(j: Job) { if (this.send) this.send(j); else this.queue.push(j); }
  /** All effects, most urgent first. Call after play() so the first song's notes jump the queue. */
  preload() {
    const first: Bank[] = ['click', 'hover', 'type', 'reveal', 'tick', 'go', 'jump', 'land', 'yip'], sr = this.ctx.sampleRate;
    for (const k of [...first, ...(Object.keys(RECIPES) as Bank[]).filter((x) => !first.includes(x))]) for (let t = 0; t < RECIPES[k].takes; t++) this.ask({ sr, clip: [k, t] });
    for (let t = 0; t < COMPOST.takes; t++) this.ask({ sr, clip: ['compost', t] });
  }
  /** a finished render comes home */
  receive(d: Done) { if ('note' in d) this.notes.put(d.note[0], d.note[1], d.data); else this.store(d.clip.join(''), d.data); }
  /** the worker died: do it here instead */
  standalone(rest: Job[]) { this.send = null; this.queue.push(...rest); }
  private store(id: string, d: Float32Array<ArrayBuffer>) { let b = this.clips.get(id); if (!b) { b = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate); b.copyToChannel(d, 0); this.clips.set(id, b); } return b; }
  get health() { return { late: this.notes.late, slips: this.player?.slips ?? 0, peakVoices: this.peakVoices, dropped: this.dropped, stolen: this.stolen, waiting: this.queue.length }; }
  /** Small wooden room: a few plank reflections and a short dark tail. */
  private barn() {
    const sr = this.ctx.sampleRate, n = Math.round(0.5 * sr), b = this.ctx.createBuffer(2, n, sr), r = makeRng(77);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / sr; lp += (0.55 - 0.7 * t) * ((r() * 2 - 1) * Math.exp(-t / 0.085) - lp); d[i] = t < 0.006 ? 0 : lp * 0.5; } for (let k = 0; k < 7; k++) d[Math.round((0.007 + r() * 0.045) * sr)] += (r() < 0.5 ? -1 : 1) * (0.7 - k * 0.07); }
    return b;
  }

  // ------------------------------------------------ levels
  setVolumes(music: number, sfx: number) {
    const t = this.clock(), v = (x: number) => clamp(x, 0, 1) ** 1.6; this.silent = music <= 0;
    this.musicVol.gain.setTargetAtTime(v(music) * 1.32, t, 0.03); this.sfxVol.gain.setTargetAtTime(v(sfx) * 1.1, t, 0.03);
  }
  duck(depth: number, hold: number, at = this.clock()) { const g = this.duckG.gain; g.cancelScheduledValues(at); g.setTargetAtTime(1 - depth, at, 0.025); g.setTargetAtTime(1, at + hold, 0.28); }
  setIntensity(k: number) { this.heat = clamp(k, 0, 1) || 0; }

  // ------------------------------------------------ music
  play(t: Track) {
    this.heat = 0; if (t === this.track) return; this.track = t;
    const now = this.clock(), old = this.player; this.player = null; if (old) { old.fade(now, t === 'victory' ? 0.07 : 0.24); this.dying.push(old); }
    if (t === 'none') return;
    const p = (this.player = new Player(this.ctx, this.notes, t, this.musicIn, now + 0.42, this.seed++ * 97 + 5)), g = p.bus.gain;
    for (const note of p.needs) if (!this.notes.has(...note)) this.ask({ sr: this.ctx.sampleRate, note });
    if (old && t !== 'victory') { g.setValueAtTime(0.3, now); g.setTargetAtTime(1, now + 0.3, 0.25); }
  }
  /** Schedule music up to the look-ahead and use a little spare time to pre-render sounds. */
  pump(budgetMs = 5, ahead = LOOKAHEAD) {
    // a fresh song waits a moment before scheduling so the worker can deliver its first bar
    const now = this.clock(), P = this.player; P?.pump(now, now + (now < P.born + 0.4 ? Math.min(ahead, 0.12) : ahead), this.heat, this.silent);
    while (this.dying.length && this.dying[0].deadAt < now) this.dying.shift()!.dispose();
    const t0 = performance.now(); while (this.queue.length && performance.now() - t0 < budgetMs) { const j = this.queue.shift()!; if (!('note' in j) || !this.notes.has(...j.note)) this.receive({ ...j, data: work(j) }); }
  }

  // ------------------------------------------------ effects
  private clip(k: Clip, take: number) {
    return this.clips.get(k + take) ?? this.store(k + take, work({ sr: this.ctx.sampleRate, clip: [k, take] }));
  }
  private take(k: Clip) { return this.rng.int(0, (k === 'compost' ? COMPOST : RECIPES[k]).takes - 1); }
  /** Semitones to move a clip written in C into the band's key, by the shorter way. */
  private keyShift() { const k = this.player?.key ?? 0; return 2 ** ((k > 6 ? k - 12 : k) / 12); }
  get active() { const t = this.clock(); return this.voices.filter((v) => v.end > t).length; }

  ui(s: UiSound) {
    const [g, cd, depth, hold, key] = UI[s], t = this.clock(), last = this.lastAt.get('ui' + s); if (last && t - last[0] < cd) return; this.lastAt.set('ui' + s, [t, 1]);
    if (depth) this.duck(depth, hold, t);
    const small = s === 'hover' || s === 'type' || s === 'click'; // stings always sound exactly right; little ticks wander
    this.voice('ui', true, small ? 7 : s === 'join' || s === 'leave' ? 4 : 9, g, 0, 0, this.uiIn, [[this.clip(s, this.take(s)), (key ? this.keyShift() : 1) * (small ? this.rng.range(0.96, 1.05) : 1), 1, 0]]);
  }
  onEvent(e: GameEvent, isMe: boolean, dist: number, pan: number) {
    const R = RULES[e.kind]; if (!R) return; const t = this.clock(), r = this.rng;
    const over = Math.max(0, (Number.isFinite(dist) ? dist : 99) - 8), near = isMe ? 1 : 1 / (1 + (over / (R.far ? 15 : 9)) ** 1.5), [pg, pr] = R.pow?.(Number.isFinite(e.power) ? e.power : 1) ?? [1, 1];
    // the more of the crowd is already talking, the quieter each newcomer: 24 rootlings stay a patter under the tune
    let busy = 0; if (!isMe) for (const v of this.voices) if (!v.mine && v.end > t) busy++;
    const vol = R.g * pg * near * (isMe || (e.kind === 'score' && !e.who) ? 1 : e.who ? 0.5 / (1 + busy / 5) : 0.75 / (1 + busy / 14)) * r.range(0.9, 1.05); if (vol < 0.016) return;
    const slot = (isMe ? 'me' : '') + e.kind, last = this.lastAt.get(slot);
    if (last && t - last[0] < (isMe ? (e.kind === 'score' ? 0.09 : 0.035) : R.cd) && vol < last[1] * 1.6) { this.dropped++; return; }
    if (!isMe) { let n = 0, low: Voice | null = null; for (const v of this.voices) if (v.kind === e.kind && !v.mine && v.end > t) { n++; if (!low || v.vol < low.vol) low = v; } if (n >= R.max) { if (!low || vol < low.vol * 1.3) { this.dropped++; return; } this.kill(low, t); } }
    this.lastAt.set(slot, [t, vol]);
    const id = e.who?.id ?? 0, k: Clip = e.kind === 'out' ? 'compost' : e.kind, layers: [AudioBuffer, number, number, number][] = [[this.clip(k, this.take(k)), pr * (e.kind === 'score' && !e.who ? 0.5 : 1) * (R.key ? this.keyShift() : r.range(0.95, 1.055)), 1, 0]];
    // every rootling keeps its own throat (take) and size (pitch) for life
    if (e.who && R.say && r.chance(R.say[isMe ? 1 : 2])) { const [say] = R.say; layers.push([this.clip(say, (id * 7 + 1) % 4), 2 ** ((((id * 5) % 13) - 6) / 14) * r.range(0.96, 1.04), 0.85, e.kind === 'bonk' || e.kind === 'out' ? 0.03 : 0.012]); }
    this.voice(e.kind, isMe, R.pri + (isMe ? 3 : 0), vol, clamp(pan || 0, -1, 1) * (isMe ? 0.3 : 0.8), isMe ? 0 : over, this.sfxIn, layers, isMe || !e.who ? 0 : r() * 0.02);
  }
  private chatter = 0; private chatAt = 0;
  /** Emotes of others share one budget: never closer than a beat apart, two at a time, and the longer the crowd keeps at it the softer it gets. */
  emote(n: number, isMe: boolean, dist: number, pan: number) {
    const k = EMOTES[n]; if (!k) return; const t = this.clock(), r = this.rng, over = Math.max(0, (Number.isFinite(dist) ? dist : 99) - 8);
    this.chatter *= Math.exp(-(t - this.chatAt) / 2.5); this.chatAt = t; const vol = (isMe ? 0.85 : (0.6 / (1 + (over / 10) ** 1.5)) / (1 + this.chatter * 0.45)) * r.range(0.92, 1.04); if (vol < 0.03) return;
    const slot = isMe ? 'me-emote' : 'emote', last = this.lastAt.get(slot), same = this.lastAt.get(slot + n); let live = 0; for (const v of this.voices) if (v.kind === 'emote' && !v.mine && v.end > t) live++;
    if ((last && t - last[0] < (isMe ? 0.3 : 0.16)) || (!isMe && (live >= 2 || (same && t - same[0] < 0.6)))) { this.dropped++; return; }
    this.lastAt.set(slot, [t, vol]); this.lastAt.set(slot + n, [t, vol]); if (!isMe) this.chatter++;
    this.voice('emote', isMe, isMe ? 6 : 2, vol, clamp(pan || 0, -1, 1) * (isMe ? 0.3 : 0.8), isMe ? 0 : over, this.sfxIn, [[this.clip(k, this.take(k)), k === 'love' || k === 'gg' ? this.keyShift() : r.range(0.9, 1.12), 1, 0]]);
  }
  private kill(v: Voice, t: number) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.006); for (const s of v.srcs) try { s.stop(Math.max(t, v.start) + 0.04); } catch { /* already over */ } v.end = t; this.stolen++; }
  private voice(kind: string, mine: boolean, pri: number, vol: number, pan: number, over: number, out: AudioNode, layers: [AudioBuffer, number, number, number][], delay = 0) {
    const c = this.ctx, now = this.clock(), t = now + delay; this.voices = this.voices.filter((v) => v.end > now);
    const crowd = mine ? this.voices : this.voices.filter((v) => !v.mine);
    if (this.voices.length >= VOICES || crowd.length >= (mine ? VOICES : OTHERS)) {
      if (!crowd.length) { this.dropped++; return; }
      let w = crowd[0]; for (const v of crowd) if (v.pri + v.vol < w.pri + w.vol) w = v;
      if (w.pri + w.vol >= pri + vol) { this.dropped++; return; }
      this.kill(w, now); this.voices = this.voices.filter((v) => v !== w);
    }
    const g = c.createGain(), p = c.createStereoPanner(), srcs: AudioBufferSourceNode[] = []; g.gain.value = vol; p.pan.value = pan; let tail: AudioNode = p, end = t, left = layers.length, air: BiquadFilterNode | null = null;
    if (over > 4) { air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(900, 15000 * Math.exp(-over / 22)); air.Q.value = 0.5; p.connect(air); tail = air; }
    g.connect(p); tail.connect(out);
    for (const [b, rate, lg, d] of layers) {
      const s = c.createBufferSource(), at = t + d; s.buffer = b; s.playbackRate.value = rate; let lgain: GainNode | null = null;
      if (lg !== 1) { lgain = c.createGain(); lgain.gain.value = lg; s.connect(lgain).connect(g); } else s.connect(g);
      s.start(at); srcs.push(s); end = Math.max(end, at + b.duration / rate); s.onended = () => { s.disconnect(); lgain?.disconnect(); if (--left === 0) { g.disconnect(); p.disconnect(); air?.disconnect(); } };
    }
    this.voices.push({ kind, mine, pri, vol, start: t, end, g, srcs }); this.peakVoices = Math.max(this.peakVoices, this.voices.length);
  }
}
