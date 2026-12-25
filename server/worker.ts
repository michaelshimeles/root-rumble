/** A thread that runs one match at a time for pool.ts. */
import { parentPort, workerData } from 'node:worker_threads';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';
import type { ToClient } from '../src/net/protocol';
import { Game, unpackState, type Person, type Stage } from './game';
import { eachState, type FromWorker, type Seen, type ToWorker } from './pool';

export async function runWorker() {
  Level.headless = true; const port = parentPort!, base = workerData.clock as bigint, now = () => Number(process.hrtime.bigint() - base) / 1e6; let game: Game | null = null, stage: Desk | null = null, timer: NodeJS.Timeout | null = null;
  const say = (m: FromWorker) => port.postMessage(m);
  /** stands in for the room */
  class Desk implements Stage {
    all = new Map<number, Person>(); private told = '';
    constructor(public opts: Stage['opts'], public pace: number) {}
    get people() { return [...this.all.values()]; }
    seated(pid: number) { return this.all.get(pid); }
    see(s: Seen) { const p = this.all.get(s.pid); if (p) Object.assign(p, s); else this.all.set(s.pid, { ...s, token: '', wins: 0, room: null, ip: '', send: (m: ToClient) => say({ k: 'to', pid: s.pid, m }), sendBin: () => {} }); return this.all.get(s.pid)!; }
    cast(m: ToClient) { if (m.t === 'round') this.inform(true); say({ k: 'cast', m }); }
    castBin(b: ArrayBuffer, due = 0) { port.postMessage({ k: 'bin', b, due } satisfies FromWorker, [b]); }
    won(pid: number) { say({ k: 'won', pid }); }
    stirred(pid: number) { say({ k: 'stirred', pid }); }
    /** the room shows who is still in it */
    inform(force = false) { if (!game?.info) return; const playing = this.people.filter((p) => game!.playing(p)).map((p) => p.pid), key = playing.join(); if (key === this.told && !force) return; this.told = key; say({ k: 'info', info: game.info, playing }); }
  }
  const end = () => { if (timer) clearTimeout(timer); timer = null; game = null; stage = null; };
  const crash = (e: unknown) => { say({ k: 'crash', error: String((e as Error)?.stack ?? e) }); end(); };
  const loop = () => { try { if (!game) return; game.tick(); stage!.inform(); if (game.done) { say({ k: 'done', refused: game.refused }); end(); return; } timer = setTimeout(loop, Math.max(0, game.wait)); } catch (e) { crash(e); } };
  const levels = await loadLevels();
  port.on('message', (m: ToWorker) => {
    try {
      if (m.k === 'start') { end(); stage = new Desk(m.opts, m.pace); for (const s of m.people) stage.see(s); game = new Game(stage, m.field.map((pid) => stage!.seated(pid)!), levels, now, m.seed); stage.inform(true); loop(); return; }
      if (!game || !stage) return;
      if (m.k === 'states') eachState(m.b, (pid, d) => { const p = stage!.seated(pid), u = unpackState(d); if (p) game!.onState(p, u.round, u.tick, u.s); });
      else if (m.k === 'seen') { const p = stage.see(m.p); if (m.hello) game.welcome(p); }
      else if (m.k === 'gone') { const p = stage.seated(m.pid); if (p) { game.gone(p); stage.all.delete(m.pid); } }
      else if (m.k === 'hit') { const p = stage.seated(m.pid); if (p) game.onHit(p, m.to, m.nx, m.nz); }
      else if (m.k === 'emote') { const p = stage.seated(m.pid); if (p) game.emote(p, m.n); }
      else if (m.k === 'where') { const p = stage.seated(m.pid); if (p) game.where(p); }
      else if (m.k === 'stop') end();
    } catch (e) { crash(e); }
  });
  say({ k: 'ready' });
}
