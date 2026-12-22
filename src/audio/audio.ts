import type { GameEvent } from '../physics/world';
import { Rig } from './rig';
import type { Done, Job } from './worker';
export type Track = 'menu' | 'race' | 'survival' | 'final' | 'victory' | 'none';
export type UiSound = 'hover' | 'click' | 'tick' | 'go' | 'safe' | 'out' | 'reveal' | 'win' | 'roundover' | 'type' | 'join' | 'leave';

/** All sound is synthesised in code; no files. Every method is safe before unlock(), in Node, and on machines with no audio device. */
export class AudioEngine {
  music = 0.6; sfx = 0.8;
  private ctx: AudioContext | null = null; private rig: Rig | null = null; private want: Track = 'none'; private heat = 0; private wokeAt = -1e9;

  /** call from the first user gesture */
  unlock() {
    if (this.ctx) { this.wake(); return; }
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return;
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' }); this.rig = new Rig(this.ctx, undefined, (Date.now() % 9973) + 1, this.worker());
      this.rig.setVolumes(this.music, this.sfx); this.rig.play(this.want); this.rig.setIntensity(this.heat); this.rig.preload();
      this.wake(); setInterval(() => { if (this.ctx?.state === 'running') this.guard((r) => r.pump()); }, 25);
      // The game freezes in a hidden tab, so the band stops too (and background timers cannot make it stutter).
      document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend().catch(() => {}); else this.wake(); });
      // A touch pointerdown does not count as a gesture everywhere; keep trying until one does.
      const evs = ['pointerup', 'touchend', 'click', 'keydown'] as const, retry = () => { if (this.ctx?.state === 'running') for (const e of evs) removeEventListener(e, retry, true); else this.wake(); };
      for (const e of evs) addEventListener(e, retry, true);
    } catch (err) { console.warn('audio unavailable', err); this.rig = null; }
  }
  setVolumes(music: number, sfx: number) { this.music = music; this.sfx = sfx; this.guard((r) => r.setVolumes(music, sfx)); }
  play(t: Track) { this.want = t; this.heat = 0; this.guard((r) => r.play(t)); }
  /** 0..1, race tension in the last seconds: extra players join in and the tempo creeps up */
  setIntensity(k: number) { this.heat = k; this.guard((r) => r.setIntensity(k)); }
  ui(s: UiSound) { if (this.awake()) this.guard((r) => r.ui(s)); }
  /** dist = metres from the camera, pan -1..1 */
  onEvent(e: GameEvent, isMe: boolean, dist: number, pan: number) { if (this.awake()) this.guard((r) => r.onEvent(e, isMe, dist, pan)); }

  /** n indexes EMOTES; dist and pan as in onEvent */
  emote(n: number, isMe: boolean, dist: number, pan: number) { if (this.awake()) this.guard((r) => r.emote(n, isMe, dist, pan)); }

  private worker(): ((j: Job) => void) | null {
    try {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), open = new Map<string, Job>(), id = (j: Job) => ('note' in j ? 'n' + j.note.join() : 'c' + j.clip.join());
      w.onmessage = (e: MessageEvent<Done>) => { open.delete(id(e.data)); this.guard((r) => r.receive(e.data)); };
      w.onerror = () => { w.terminate(); this.guard((r) => r.standalone([...open.values()])); open.clear(); };
      return (j) => { if (!open.has(id(j))) { open.set(id(j), j); w.postMessage(j); } };
    } catch { return null; }
  }
  private wake() { this.wokeAt = performance.now(); void this.ctx?.resume().catch(() => {}); }
  /** A stopped clock would stack every effect on one instant, so drop them, except in the blink between the first click and the device starting. */
  private awake() { return !!this.ctx && (this.ctx.state === 'running' || performance.now() - this.wokeAt < 300); }
  private guard(f: (r: Rig) => void) { if (!this.rig) return; try { f(this.rig); } catch (err) { console.warn('audio', err); } }
}
