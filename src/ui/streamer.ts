import { cleanName } from '../net/protocol';
import { BOT_NAMES } from '../view/looks';

/** Streamer mode. 0 = off, 1 = garden code and link hidden, 2 = other people's names swapped as well. */
export type Cover = 0 | 1 | 2;
const KEY = 'rr.streamer';
const read = (): Cover => { try { const n = Number(localStorage.getItem(KEY)); return n === 1 || n === 2 ? n : 0; } catch { return 0; } };
let cover: Cover = read(), self = 0;
const watchers = new Set<() => void>();

export const streamer = {
  get cover() { return cover; },
  set(v: Cover) { if (v === cover) return; cover = v; try { localStorage.setItem(KEY, String(v)); } catch { /* private mode */ } scrubUrl(); watchers.forEach((f) => f()); },
  watch(f: () => void) { watchers.add(f); },
  /** my own pid: my name is never swapped */
  me(pid: number) { if (pid) self = pid; },
};
/** An invite link leaves the code in the address bar, which is on stream too. `?online` still finds the garden again after a refresh. */
export function scrubUrl() {
  if (!cover) return; const u = new URL(location.href); if (!u.searchParams.has('room')) return;
  u.searchParams.delete('room'); u.searchParams.set('online', ''); try { history.replaceState(history.state, '', u); } catch { /* sandboxed frame */ }
}
/** The name to put on screen. Strangers can type anything, so streamers may swap other people's names for made-up ones. pid 0 = bot. */
export function displayName(pid: number, name: string): string {
  if (!pid || pid === self) return cleanName(name);
  if (cover === 2) { const n = BOT_NAMES.length, lap = Math.floor(pid / n); return BOT_NAMES[pid % n] + (lap ? ` ${lap + 1}` : ''); }
  const c = cleanName(name); return c === 'You' ? `Rootling ${pid}` : c; // the default name, which would read as "that is me"
}

const LABEL = ['Off', 'Code', '+ Names'], NOTE = ['Hides your garden code', 'Code and link are hidden', 'Other names are made up'];
/** Settings row, also used in the lobby. The owner handles data-do="cover" with coverPicked(). */
export const coverRow = () => `<div class="set cover" role="group" aria-label="Streamer mode"><span>Streamer mode<small></small></span><span class="seg">${LABEL.map((t, i) => `<button data-do="cover" data-n="${i}">${t}</button>`).join('')}</span></div>`;
export function paintCover(e: HTMLElement) { e.querySelectorAll<HTMLElement>('.cover').forEach((r) => { r.querySelector('small')!.textContent = NOTE[cover]; r.querySelectorAll<HTMLElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.n! === cover))); }); }
export const coverPicked = (b: HTMLElement) => streamer.set(+b.dataset.n! as Cover);
