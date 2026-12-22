/** Keyboard and gamepad navigation: arrows / d-pad / stick move a spatial focus, Enter or A presses, Esc or B goes back. */
export interface NavHooks {
  /** element whose controls are live, or null while the round itself has the input */
  active(): HTMLElement | null;
  back(): void; pause(): void; spectate(d: 1 | -1): void; skip(): boolean; moved(): void; device(d: 'keys' | 'pad' | 'touch'): void;
  /** during a round: number keys 1 to 6 (n from 0), and the d-pad, true if the press was used up */
  emote(n: number): void; dpad(d: Dir): boolean;
}
export type Dir = 'left' | 'right' | 'up' | 'down';
const KEYS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const isRange = (e: Element | null): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'range';
const isText = (e: Element | null): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === 'text';

export class Nav {
  private quietT = 0; private quietMax = 0;
  /** Ignore confirm presses for a moment, longer while they keep coming: someone is still mashing jump from the round. */
  quiet(ms: number) { const t = performance.now(); this.quietT = t + ms; this.quietMax = t + 3500; }
  private hushed() { const t = performance.now(); if (t >= this.quietT) return false; this.quietT = Math.min(this.quietMax, Math.max(this.quietT, t + 450)); return true; }
  private held = new Set<string>(); private repeat = 0; private polling = false;
  constructor(private root: HTMLElement, private h: NavHooks) {
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('keyup', (e) => { if (e.code === 'Space' && performance.now() < this.quietT && this.h.active()) e.preventDefault(); });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.root.dataset.nav = 'mouse'; }, { passive: true });
    addEventListener('pointerdown', (e) => { this.root.dataset.nav = 'mouse'; h.device(e.pointerType === 'touch' ? 'touch' : 'keys'); }, { passive: true });
    addEventListener('gamepadconnected', () => this.poll()); if (typeof navigator !== 'undefined' && navigator.getGamepads?.().some((g) => g?.connected)) this.poll();
  }
  private items() { const a = this.h.active(); return a ? [...a.querySelectorAll<HTMLElement>('button,input')].filter((e) => !(e as HTMLButtonElement).disabled && e.tabIndex >= 0 && e.offsetParent !== null) : []; }
  focus(e: HTMLElement | null | undefined) { if (!e) return; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }

  move(d: Dir) {
    const list = this.items(), cur = document.activeElement as HTMLElement | null; this.root.dataset.nav = 'keys'; if (!list.length) return;
    if (!cur || !list.includes(cur)) { this.focus(list.find((e) => e.hasAttribute('data-first')) ?? list[0]); return; }
    const a = cur.getBoundingClientRect(), hz = d === 'left' || d === 'right', sg = d === 'right' || d === 'down' ? 1 : -1; let best: HTMLElement | null = null, bs = 1e9;
    for (const e of list) {
      if (e === cur) continue; const b = e.getBoundingClientRect();
      const main = hz ? (sg > 0 ? b.left - a.right : a.left - b.right) : sg > 0 ? b.top - a.bottom : a.top - b.bottom, c = hz ? b.left + b.width / 2 - a.left - a.width / 2 : b.top + b.height / 2 - a.top - a.height / 2;
      if (c * sg <= 2 || main < -Math.min(hz ? a.width : a.height, hz ? b.width : b.height) * 0.6) continue;
      const gap = hz ? Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) : Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right)), off = Math.abs(hz ? b.top + b.height / 2 - a.top - a.height / 2 : b.left + b.width / 2 - a.left - a.width / 2);
      const s = Math.max(0, main) + gap * 3 + off * 0.4; if (s < bs) { bs = s; best = e; }
    }
    if (best) { this.focus(best); this.h.moved(); }
  }
  private nudge(e: HTMLInputElement, s: number) { e.value = String(+e.value + s * Math.max(+e.step || 0.01, (+e.max - +e.min) / 20)); e.dispatchEvent(new Event('input', { bubbles: true })); }

  private key(e: KeyboardEvent) {
    if (e.isComposing) return; const act = this.h.active(), el = document.activeElement;
    this.h.device('keys');
    if (act && !isText(el) && (e.code === 'Enter' || e.code === 'Space') && (e.repeat || this.hushed())) { e.preventDefault(); return; }
    if (e.code === 'Escape' || (e.code === 'KeyP' && !isText(el))) {
      if (e.repeat) return; if (act) { if (e.code === 'Escape') { e.preventDefault(); this.h.back(); } else this.h.pause(); } else this.h.pause(); return;
    }
    if (!act) {
      const em = /^(?:Digit|Numpad)([1-6])$/.exec(e.code); if (em && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) this.h.emote(+em[1] - 1);
      if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) this.h.skip();
      else if (e.code === 'KeyQ' || e.code === 'ArrowLeft') this.h.spectate(-1); else if (e.code === 'KeyE' || e.code === 'ArrowRight') this.h.spectate(1);
      return;
    }
    const d = KEYS[e.code];
    if (d) { const side = d === 'left' || d === 'right'; if (side && (isRange(el) || isText(el))) { this.root.dataset.nav = 'keys'; return; } e.preventDefault(); this.move(d); }
    else if (e.code === 'Tab') { this.root.dataset.nav = 'keys'; this.trap(e); }
    else if (e.code === 'Enter' && isText(el)) { e.preventDefault(); this.move('down'); }
    else if ((e.code === 'Enter' || e.code === 'Space') && (!el || el === document.body)) { e.preventDefault(); this.move('down'); }
  }
  private trap(e: KeyboardEvent) {
    const l = this.items(); if (!l.length) return; const i = l.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (e.shiftKey ? i === 0 : i === l.length - 1)) { e.preventDefault(); this.focus(l[e.shiftKey ? l.length - 1 : 0]); }
  }

  private poll() {
    if (this.polling) return; this.polling = true;
    const tick = () => {
      const g = navigator.getGamepads().find((p) => p?.connected); if (!g) { this.polling = false; this.held.clear(); return; } requestAnimationFrame(tick);
      const now = new Set<string>(), b = (i: number) => !!g.buttons[i]?.pressed, ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0;
      if (b(14) || ax < -0.55) now.add('left'); if (b(15) || ax > 0.55) now.add('right'); if (b(12) || ay < -0.55) now.add('up'); if (b(13) || ay > 0.55) now.add('down');
      for (const [i, n] of [[0, 'a'], [1, 'b'], [4, 'lb'], [5, 'rb'], [9, 'start'], [12, 'dup'], [13, 'ddown'], [14, 'dleft'], [15, 'dright']] as const) if (b(i)) now.add(n);
      const hit = (n: string) => now.has(n) && !this.held.has(n), act = this.h.active(), el = document.activeElement as HTMLElement | null; if (now.size) this.h.device('pad');
      if (hit('start')) { if (act && !act.dataset.pause) { /* nothing to pause */ } else this.h.pause(); }
      else if (!act) { const p = (['up', 'down', 'left', 'right'] as const).find((d) => hit('d' + d)); if (p && this.h.dpad(p)) { this.held = now; return; } if (hit('a')) this.h.skip(); if (hit('lb') || hit('left')) this.h.spectate(-1); if (hit('rb') || hit('right')) this.h.spectate(1); }
      else {
        const t = performance.now(), dir = (['left', 'right', 'up', 'down'] as const).find((d) => now.has(d));
        if (dir && (hit(dir) || t > this.repeat)) { this.repeat = t + (hit(dir) ? 380 : 110); if (isRange(el) && (dir === 'left' || dir === 'right')) this.nudge(el, dir === 'right' ? 1 : -1); else this.move(dir); }
        if (hit('a') && !this.hushed()) { this.root.dataset.nav = 'keys'; if (el && this.items().includes(el)) el.click(); else this.move('down'); }
        if (hit('b')) this.h.back();
        if (hit('lb') || hit('rb')) act.querySelector<HTMLElement>(hit('rb') ? '[data-tabnext]' : '[data-tabprev]')?.click();
      }
      this.held = now;
    }; requestAnimationFrame(tick);
  }
}
