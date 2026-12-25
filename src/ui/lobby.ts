import { PAL as P } from '../art/palette';
import type { UiSound } from '../audio/audio';
import type { LevelDef } from '../levels/types';
import type { OnlineHooks, OnlineView } from '../net/online';
import { cleanCode, CODE_CHARS, enough, FIELD, SEATS, type Member, type RoomInfo } from '../net/protocol';
import { ICON, RING, sheet, slab, tag, timer, torn } from './art';
import { leaf, signal, SIGNAL, type Signal } from './emotes';
import { esc, packet } from './packets';
import { portrait } from './portrait';
import { coverPicked, coverRow, displayName, paintCover, scrubUrl, streamer } from './streamer';

/** What the lobby borrows from the rest of the interface. */
export interface LobbyHost {
  screen(html: string, back: () => void): HTMLElement; modal(html: string, back: () => void): HTMLElement; closeModal(): void; modalOpen(): boolean;
  on(e: HTMLElement, map: Record<string, (b: HTMLElement) => void>): void; node(html: string): HTMLElement; sign(title: string, back?: boolean): string;
  settings(done: () => void): void; toast(msg: string): void; sound(s: UiSound): void; quiet(ms: number): void; focus(e: HTMLElement | null): void; levels(): LevelDef[]; byPad(): boolean; name(): string; bindName(i: HTMLInputElement): void; calm(): boolean;
  /** the player's choice for new gardens: may bots take the empty places? */ bots(): boolean; setBots(on: boolean): void;
}
const PEEK = 5000, LEN = 5, BOTS = [8, 16, 24];
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`, bots = (n: number) => `${n} ${n === 1 ? 'bot' : 'bots'}`;
const tick = `<svg class="ico" viewBox="0 0 48 48" aria-hidden="true"><path d="M8 26L19 37L41 11" fill="none" stroke="${P.sprout}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const eye = `<svg class="ico" viewBox="0 0 48 48" aria-hidden="true"><g stroke="${P.ink}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"><path d="M3 24C12 10 36 10 45 24C36 38 12 38 3 24Z" fill="#fff"/><circle cx="24" cy="24" r="7.5" fill="${P.leaf}"/><circle cx="24" cy="24" r="2.5" fill="${P.ink}"/><path d="M8 42L40 6" fill="none" stroke-width="4.4"/></g></svg>`;
const wilted = `<svg class="wilt" viewBox="0 0 120 110" aria-hidden="true"><g stroke="${P.ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><path d="M56 84C54 60 60 42 78 40C86 39 92 44 93 50" fill="none" stroke-width="9"/><path d="M56 84C54 60 60 42 78 40C86 39 92 44 93 50" fill="none" stroke="${P.moss}" stroke-width="3.6"/><path d="M92 48C80 52 78 66 84 76C96 72 100 58 92 48Z" fill="${P.mustard}"/><path d="M58 62C46 56 34 60 28 72C40 78 54 74 58 62Z" fill="${P.oak}"/><path d="M14 104C16 88 36 82 58 82C80 82 100 88 102 104C80 112 36 112 14 104Z" fill="${P.soil}"/></g></svg>`;
const peg = (first = '') => `<button class="peg" role="switch" data-do="bots" aria-label="Bots" ${first}><i></i><b></b></button>`;
/** the tournament as a seed packet of its own */
const harvestPacket = () => `<span class="pk" style="--pk:${P.tomato};--pki:${P.jam}"><span class="pk-flap"></span><span class="pk-body"><span class="pk-name">Whole Harvest</span><span class="pk-art"><svg class="scene" viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="150" fill="${P.honey}"/><path fill="${P.butter}" d="M100 86L-20 40V-10H20ZM100 86L52 -20H92ZM100 86L116 -20H156ZM100 86L190 -20H230V36ZM100 86L230 70V116ZM100 86L-30 76V122Z"/><path d="M-5 118C50 106 140 106 206 118V160H-5Z" fill="${P.leaf}" stroke="${P.ink}" stroke-width="4"/>
<g stroke="${P.ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><g class="a-bob"><path d="M62 88C44 66 46 46 62 40C80 40 86 62 78 88Z" fill="${P.radish}"/><path d="M62 42C52 36 48 24 52 16C60 20 64 28 64 40C66 28 74 20 82 22C82 34 74 42 62 42Z" fill="${P.leaf}"/><path d="M84 88L92 34C100 26 112 26 118 34L122 88Z" fill="${P.carrot}"/><path d="M104 32C94 24 94 10 98 2C106 8 108 18 106 28C110 16 118 10 126 12C126 24 116 32 104 32Z" fill="${P.moss}"/><path d="M95 48h10M108 62h10" fill="none" stroke="${P.clay}" stroke-width="3"/><path d="M122 88C116 62 126 44 142 44C160 46 166 66 156 88Z" fill="${P.turnip}"/><path d="M142 46C134 38 134 26 138 18C148 24 150 34 146 44C154 36 162 34 168 38C164 48 154 50 142 46Z" fill="${P.leaf}"/></g>
<path d="M40 82H166L152 134H54Z" fill="${P.oak}"/><path d="M34 74H172V90H34Z" fill="${P.bark}"/><path d="M50 106H158M53 120H155M78 92L82 132M104 92V132M130 92L126 132" fill="none" stroke="${P.bark}" stroke-width="4"/></g></svg></span><span class="pk-foot"><b>${ICON.rosette}Tournament</b><i>Up to 4 rounds</i></span></span></span>`;

/** A code out of whatever was typed or pasted: the code itself, an invite link, or a chat message around either. */
export function readCode(s: string): { code: string; bad?: string } {
  const link = /[?&#]room=([a-z]{5})(?![a-z])/i.exec(s); if (link) return { code: link[1].toUpperCase() };
  if (/https?:|www\.|[?&]\w+=/i.test(s)) return { code: '', bad: 'That link has no garden code in it.' };
  const word = s.trim().length > 7 && /\s/.test(s.trim()) ? /(?:^|[^A-Z])([A-Z]{5})(?![A-Z])/.exec(s) : null; return { code: word ? word[1] : cleanCode(s) };
}
async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no permission, or a plain http address */ }
  const was = document.activeElement as HTMLElement | null, a = document.createElement('textarea'); a.value = text; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'; document.body.append(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* blocked */ } a.remove(); was?.focus({ preventScroll: true }); return ok;
}
const show = (e: Element, on: boolean) => { if ((e as HTMLElement).hidden === on) (e as HTMLElement).hidden = !on; };
const text = (e: Element, t: string) => { if (e.textContent !== t) e.textContent = t; };

/** The online home (three ways in) and the garden (who is here, what is next). show() may be called at any time and only touches what changed. */
export class Lobby {
  private v!: OnlineView; private api!: OnlineHooks; private el: HTMLElement | null = null; private kind: 'home' | 'garden' | '' = '';
  private typed = ''; private local: string | null = null; private hush: string | null = null; private pending = ''; private pendT = 0;
  private peekEnd = 0; private peekT = 0; private seats = new Map<number, HTMLElement>(); private looks = new Map<number, string>(); private mode = ''; private fill = -1; /** how many bots come back when they are switched on again */ private crowd = FIELD;
  private endsAt = 0; private span = 20; private clock = 0; private ask: { pid?: number; host?: boolean } | null = null; private sig: Signal = 'good'; private lastJoin = 0; private starting = 0; private canCopy = true;
  constructor(private h: LobbyHost) {
    streamer.watch(() => { if (this.live) this.paint(); });
    window.visualViewport?.addEventListener('resize', () => this.aboveKeyboard());
  }
  private get live() { return !!this.el?.isConnected && !this.el.classList.contains('out'); }
  private $<T extends HTMLElement = HTMLElement>(q: string) { return this.el!.querySelector<T>(q)!; }

  show(v: OnlineView, api: OnlineHooks) {
    this.v = v; this.api = api; streamer.me(v.pid); const kind = v.room ? 'garden' : 'home';
    if (v.room || v.problem || v.status === 'failed') this.pending = '';
    if (v.room?.startsIn != null) { this.endsAt = performance.now() + v.room.startsIn * 1000; this.span = Math.max(this.span, v.room.startsIn); }
    if (this.kind !== kind || !this.live) { if (this.ask) this.shut(); this.kind = kind; if (kind === 'home') this.home(); else this.garden(); }
    this.paint();
  }
  /** connection news between calls of show() */
  net(status: string, rtt: number) { if (!this.live) return; this.v = { ...this.v, status: status as OnlineView['status'], rtt }; this.wire(); }
  /** the match is starting: drop any question still open */
  leave() { if (this.ask) this.shut(); clearInterval(this.clock); }
  private paint() { paintCover(this.el!); scrubUrl(); this.wire(); if (this.kind === 'home') this.paintHome(); else this.paintGarden(this.v.room!); }
  private wire() {
    const s = this.v.status, e = this.$('.wire'); this.sig = signal(this.v.rtt, this.sig); e.dataset.q = s === 'on' ? this.sig : s === 'failed' || s === 'off' ? 'poor' : 'wait';
    text(e.querySelector('b')!, s === 'on' ? (this.sig === 'good' ? 'Connected' : SIGNAL[this.sig]) : s === 'failed' ? 'No connection' : s === 'off' ? 'Not connected' : s === 'retrying' && this.v.pid ? 'Reconnecting\u2026' : 'Connecting\u2026');
    this.el!.classList.toggle('cut', s !== 'on');
  }

  // ---------- secrets ----------
  private get hidden() { return streamer.cover > 0 && performance.now() >= this.peekEnd; }
  private peek() { this.peekEnd = performance.now() + PEEK; clearTimeout(this.peekT); this.peekT = window.setTimeout(() => { if (this.live) this.paint(); }, PEEK + 20); this.paint(); }
  private tiles(code: string, secret: boolean, at = -1) { return Array.from({ length: LEN }, (_, i) => `<span class="lt ${code[i] ? 'on' : ''} ${i === at ? 'at' : ''}" style="--r:${[-2.4, 1.6, -1, 2.2, -1.8][i]}deg">${slab(sheet(140 + i, 0.18), 'tile')}<b>${code[i] ? (secret ? '<i class="dot"></i>' : esc(code[i])) : ''}</b></span>`).join(''); }

  // ---------- home ----------
  private home() {
    this.peekEnd = 0; const way = (d: string, face: string, seed: number, t: string, s: string, first = '') => `<button class="way" data-do="${d}" ${first}>${slab(sheet(seed, 0.16), face)}<b>${t}</b><small>${s}</small></button>`;
    const e = (this.el = this.h.screen(`<div class="scr onl">${this.h.sign('Play online')}
      <section class="panel gatep">${slab(sheet(161, 0.16), 'wood')}<p class="wire" role="status">${leaf()}<b></b></p>
        <div class="ways"><p class="oops top" role="alert" hidden></p>
          <div class="pair">${way('quick', 'enamel-r', 162, 'Quick play', 'Hop into an open garden', 'data-first')}${way('create', 'enamel-b', 163, 'Create a garden', 'Get a code for your friends')}</div>
          <div class="set botr"><span>Bots<small></small></span>${peg()}</div>
          <div class="page join">${slab(sheet(164, 0.14))}<div class="jh"><h3>Got a code?</h3><small>Type it, or paste the invite link</small></div>
            <div class="jr"><label class="code"><span class="lts" aria-hidden="true"></span><input type="text" class="ci" aria-label="Garden code, 5 letters" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" inputmode="text"/></label><button class="btn" data-do="join">${slab(sheet(165, 0.14), 'enamel-g')}<span>Join</span></button></div>
            <p class="oops code" role="alert" hidden></p></div>
          <label class="field nmf"><span>Your name</span><input type="text" class="ni" maxlength="16" autocomplete="off" spellcheck="false" enterkeyhint="done" placeholder="What do they call you?"/></label></div>
        <div class="page fail" hidden>${slab(sheet(166, 0.14))}${wilted}<h3></h3><p></p><button class="btn big" data-do="retry">${slab(sheet(167, 0.16), 'enamel-r')}<span></span></button></div>
        ${coverRow()}</section></div>`, () => this.api.close()));
    const go = (what: 'quick' | 'create' | 'join', f: () => void) => { if (this.pending) return; this.hush = this.local = null; this.pending = what; clearTimeout(this.pendT); this.pendT = window.setTimeout(() => { this.pending = ''; if (this.live) this.paint(); }, 9000); f(); if (this.live) this.paint(); };
    const join = () => { if (this.typed.length === LEN) { go('join', () => this.api.join(this.typed)); return; } this.local = this.typed ? `Codes have ${LEN} letters, this one has ${this.typed.length}.` : 'Type the 5 letters your friend sent you.'; this.paint(); this.shake(); };
    this.h.on(e, { back: () => this.api.close(), quick: () => go('quick', () => this.api.quick()), create: () => go('create', () => this.api.create()), join, cover: coverPicked, bots: () => { this.h.setBots(!this.h.bots()); this.paint(); }, retry: () => { if (/updated/i.test(this.v.problem ?? '')) location.reload(); else this.api.open(); } });
    const i = e.querySelector<HTMLInputElement>('.ci')!, end = () => { if (document.activeElement === i) i.setSelectionRange(i.value.length, i.value.length); }; i.value = this.typed;
    const take = (s: string) => { const r = readCode(s); this.hush = this.v.problem; this.local = r.bad ?? null; if (!r.bad) this.typed = r.code; i.value = this.typed; end(); this.h.sound('type'); this.paint(); if (r.bad) this.shake(); };
    i.addEventListener('input', () => take(i.value)); i.addEventListener('paste', (ev) => { const s = ev.clipboardData?.getData('text'); if (s == null) return; ev.preventDefault(); take(s); });
    i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); if (!ev.repeat) join(); } else if (ev.key === 'ArrowLeft' || ev.key === 'Home') ev.preventDefault(); });
    for (const n of ['focus', 'blur', 'click', 'select'] as const) i.addEventListener(n, () => { end(); this.boxes(); }); i.addEventListener('click', () => { if (this.h.byPad()) this.letterTray(i); });
    const n = e.querySelector<HTMLInputElement>('.ni')!; n.value = this.h.name() === 'You' ? '' : this.h.name(); this.h.bindName(n);
    e.addEventListener('focusin', () => this.aboveKeyboard()); e.addEventListener('focusout', () => this.aboveKeyboard());
  }
  private boxes() { if (!this.live || this.kind !== 'home') return; const i = this.$('.ci'), k = `${this.typed}|${streamer.cover}|${document.activeElement === i}`, b = this.$('.lts'); if (b.dataset.k === k) return; b.dataset.k = k; b.innerHTML = this.tiles(this.typed, streamer.cover > 0, document.activeElement === i ? Math.min(this.typed.length, LEN - 1) : -1); }
  private shake() { if (!this.h.calm()) this.$('.lts').animate([0, -9, 8, -6, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 340 }); }
  private paintHome() {
    const v = this.v, old = /updated/i.test(v.problem ?? ''), dead = v.status === 'failed' || old, p = v.problem && v.problem !== this.hush ? v.problem : null; if (!v.problem) this.hush = null;
    show(this.$('.ways'), !dead); show(this.$('.fail'), dead); this.boxes(); const bots = this.h.bots(); this.paintPeg(bots); text(this.$('.botr small'), bots ? 'Fill empty places' : 'Real people only');
    text(this.$('[data-do=quick] small'), bots ? 'Hop into an open garden' : 'Open gardens, people only');
    if (dead) { const twin = /another tab/i.test(v.problem ?? ''); text(this.$('.fail h3'), old ? 'There is a newer garden' : twin ? 'Growing in another tab' : 'Nobody at the gate'); text(this.$('.fail p'), old ? 'The game was updated while you were here. Refresh to get the new one.' : twin ? v.problem! : 'The game server did not answer. Check your internet and try again. Playing solo still works.'); text(this.$('.fail .btn span'), old ? 'Refresh' : 'Try again'); }
    const about = !!p && /code|that garden|closed the gate/i.test(p), io = about && /code/i.test(p!) && /[IO]/.test(this.typed);
    const line = (q: string, t: string | null) => { const o = this.$(q); if (t && o.textContent !== t) { text(o, t); if (q.endsWith('code') && !this.local) this.shake(); } else if (!t) text(o, ''); show(o, !!t); };
    line('.oops.code', this.local ?? (about ? (/no garden/i.test(p!) ? `${p} ${io ? 'Codes never use I or O.' : 'Check the letters, or ask for a new link.'}` : p) : null)); line('.oops.top', about ? null : p);
    for (const [d, a, b] of [['quick', 'Quick play', 'Looking for a garden\u2026'], ['create', 'Create a garden', 'Digging\u2026'], ['join', 'Join', 'Joining\u2026']]) { const x = this.$(`[data-do=${d}]`); text(x.querySelector(d === 'join' ? 'span' : 'b')!, this.pending === d ? b : a); x.classList.toggle('busy', this.pending === d); x.classList.toggle('dim', !!this.pending && this.pending !== d); }
    this.$('[data-do=join]').classList.toggle('ready', this.typed.length === LEN);
    if (document.activeElement === document.body || (document.activeElement as HTMLElement)?.offsetParent === null) this.h.focus(dead ? this.$('.fail .btn') : null);
  }
  /** phones slide the keyboard over the bottom of the page, which is where this panel lives */
  private aboveKeyboard() {
    if (!this.live || this.kind !== 'home') return; const p = this.$('.panel'), a = document.activeElement, vv = window.visualViewport;
    const need = vv && a instanceof HTMLInputElement && p.contains(a) ? a.closest('.page,.field')!.getBoundingClientRect().bottom - (parseFloat(p.dataset.up ?? '0') || 0) * -1 - (vv.offsetTop + vv.height) + 10 : 0;
    const up = vv && vv.height < innerHeight - 80 ? Math.max(0, need) : 0; p.dataset.up = String(up); p.style.translate = up ? `0 ${-up}px` : '';
  }
  /** a gamepad has no letters */
  private letterTray(i: HTMLInputElement) {
    const done = () => { this.shut(); this.h.focus(this.typed.length === LEN ? this.$('[data-do=join]') : i); }, e = this.h.modal(`<div class="veil"><section class="board" role="dialog" aria-label="Garden code">${slab(sheet(171, 0.16), 'wood')}${this.h.sign('Garden code')}<div class="page tray24">${slab(sheet(172, 0.14))}<div class="lts"></div><div class="abc">${[...CODE_CHARS].map((c, k) => `<button data-do="letter" data-c="${c}" ${k ? '' : 'data-first'}>${c}</button>`).join('')}</div></div>
      <div class="row"><button class="btn cream" data-do="del">${slab(sheet(173, 0.14), 'enamel-c')}<span>Rub out</span></button><button class="btn" data-do="back">${slab(sheet(174, 0.14), 'enamel-g')}<span>Done</span></button></div></section></div>`, done);
    this.ask = {}; const set = (s: string) => { this.typed = i.value = s; this.hush = this.v.problem; this.local = null; e.querySelector('.lts')!.innerHTML = this.tiles(s, streamer.cover > 0, Math.min(s.length, LEN - 1)); this.paint(); }; set(this.typed);
    this.h.on(e, { back: done, del: () => set(this.typed.slice(0, -1)), letter: (b) => { set((this.typed.length === LEN ? '' : this.typed) + b.dataset.c); if (this.typed.length === LEN) done(); } });
  }

  // ---------- garden ----------
  private get mine(): Member | undefined { return this.v.room?.members.find((m) => m.pid === this.v.pid); }
  private garden() {
    this.peekEnd = 0; this.seats.clear(); this.looks.clear(); this.mode = ''; this.fill = -1; this.starting = 0; this.typed = ''; this.local = this.hush = null;
    const share = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
    const e = (this.el = this.h.screen(`<div class="scr gard">${this.h.sign('Garden')}<p class="wire" role="status">${leaf()}<b></b></p><button class="round gear" data-do="settings" aria-label="Settings">${ICON.settings}</button>
      <section class="gcode">${slab(tag(151))}<h3></h3><div class="cv"><span class="lts"></span><button class="lid" data-do="peek">${slab(sheet(152, 0.14), 'wood')}${eye}<span>Hidden, ${matchMedia('(pointer: coarse)').matches ? 'tap' : 'click'} to show for 5 s</span></button><i class="fuse"></i></div>
        <div class="row"><button class="btn cp" data-do="copy">${slab(sheet(153, 0.14), 'enamel-b')}<span>Copy link</span></button>${share ? `<button class="btn cream" data-do="share">${slab(sheet(154, 0.14), 'enamel-c')}<span>Share</span></button>` : ''}</div></section>
      ${coverRow()}
      <section class="bedg">${slab(sheet(155, 0.12), 'wood')}<p class="cntg" aria-live="polite">${slab(torn(156, 5))}<b class="num"></b><span></span></p><div class="plot"></div></section>
      <section class="next">${slab(sheet(157, 0.12), 'wood')}<button class="pick" data-do="mode"><span class="pkw"></span></button><div class="nx"><h3></h3><button class="btn cream" data-do="mode2">${slab(sheet(158, 0.14), 'enamel-c')}<span>Change game</span></button>
        <div class="botg"><span>Bots</span>${peg()}</div><p class="fl"></p><span class="seg" role="group" aria-label="Fill up with bots to">${BOTS.map((n) => `<button data-do="fill" data-n="${n}">${n}</button>`).join('')}</span></div></section>
      <div class="soil b"></div><div class="gate"><div class="tomato" hidden>${timer()}<b class="num"></b></div>
        <button class="start" data-do="start" data-first><span class="lift"><i class="post"></i><i class="post r"></i>${slab(sheet(159, 0.18), 'enamel-r')}<b>Start</b><small>${slab(torn(160, 5))}<span></span></small></span></button>
        <div class="hold" role="status"><i class="post"></i><i class="post r"></i>${slab(sheet(168, 0.18), 'wood')}<b></b><small></small><button class="btn cream hopb" data-do="hop" hidden>${slab(sheet(169, 0.14), 'enamel-c')}<span>Play with bots instead</span></button></div></div><div class="soil f"></div></div>`, () => this.askLeave()));
    this.h.quiet(700); const pickMode = () => this.pickMode();
    this.h.on(e, {
      back: () => this.askLeave(), settings: () => this.h.settings(() => { this.h.closeModal(); this.h.focus(this.$('.gear')); }), cover: coverPicked, peek: () => { this.peek(); this.h.focus(this.$('.cp')); }, copy: () => void this.copyLink(),
      share: () => { void navigator.share({ title: 'Root Rumble', text: 'Come and grow in my garden.', url: this.v.invite ?? location.href }).catch((x: Error) => { if (x.name !== 'AbortError') void this.copyLink(); }); },
      mode: pickMode, mode2: pickMode, fill: (b) => this.setFill(+b.dataset.n!), bots: () => this.setFill(this.v.room!.opts.fill ? 0 : this.crowd), hop: () => { this.h.setBots(true); this.api.hop(true); },
      start: () => { if (this.v.status !== 'on' || performance.now() < this.starting) return; if (this.short) { this.h.toast('Bots are off, so you need one more person. Send a friend the link, or switch bots on.'); return; } this.starting = performance.now() + 3000; this.api.start(); this.paint(); window.setTimeout(() => this.live && this.kind === 'garden' && this.paint(), 3050); },
      seat: (b) => { const pid = +b.dataset.pid!; if (this.mine?.host && pid !== this.v.pid) this.askPull(pid); else if (!this.h.calm()) b.querySelector('.veg')!.animate([{ transform: 'none' }, { transform: 'translateY(-16%) rotate(6deg)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,1.7,.5,1)' }); },
    });
    clearInterval(this.clock); this.clock = window.setInterval(() => { if (!this.live || this.kind !== 'garden') { clearInterval(this.clock); return; } this.countdown(); }, 250);
  }
  /** nobody to play against yet */
  private get short() { const r = this.v.room!; return r.members.filter((m) => !m.away).length < enough(r.opts); }
  private setFill(n: number) { const r = this.v.room!; if (!this.mine?.host || r.phase === 'playing') return; if (n) this.crowd = n; this.h.setBots(n > 0); r.opts = { ...r.opts, fill: n }; this.api.opts({ fill: n }); this.paint(); }
  private paintPeg(on: boolean) { const b = this.$('.peg'); b.setAttribute('aria-checked', String(on)); text(b.querySelector('b')!, on ? 'On' : 'Off'); }
  private paintGarden(r: RoomInfo) {
    const me = this.mine, host = !!me?.host, lord = r.members.find((m) => m.host), playing = r.phase === 'playing', cut = this.v.status !== 'on', e = this.el!; e.classList.toggle('hosting', host); e.classList.toggle('open', r.open);
    text(this.$('.gard .head .sign span'), r.open ? 'Open garden' : host ? 'Your garden' : 'Garden');
    // code
    const secret = this.hidden, lts = this.$('.gcode .lts'), k = secret ? '-' : r.code; text(this.$('.gcode h3'), r.open ? 'Bring friends with this code' : 'Garden code');
    if (lts.dataset.k !== k) { lts.dataset.k = k; lts.innerHTML = this.tiles(secret ? '' : r.code, false); if (secret) lts.removeAttribute('aria-label'); else lts.setAttribute('aria-label', [...r.code].join(' ')); }
    show(this.$('.lid'), secret); this.$('.cv').classList.toggle('shut', secret); this.$('.fuse').classList.toggle('lit', streamer.cover > 0 && !secret);
    // people
    const n = r.members.length; for (const m of r.members) this.seat(m, r, host); for (const [pid, s] of this.seats) if (!r.members.some((m) => m.pid === pid)) this.uproot(pid, s);
    text(this.$('.cntg b'), String(n)); text(this.$('.cntg span'), `of ${SEATS} here`);
    // next game
    const def = this.h.levels().find((l) => l.id === r.opts.mode); if (this.mode !== r.opts.mode) { this.mode = r.opts.mode; this.$('.pkw').innerHTML = this.packetOf(r.opts.mode); }
    const pick = this.$<HTMLButtonElement>('.pick'); pick.disabled = !host || playing; pick.setAttribute('aria-label', `${def ? def.name : 'Whole Harvest'}${host ? '. Change game' : ''}`); show(this.$('[data-do=mode2]'), host); show(this.$('.botg'), host); show(this.$('.nx .seg'), host && r.opts.fill > 0); this.$('.nx').classList.toggle('crowd', r.opts.fill > 0); this.paintPeg(r.opts.fill > 0); text(this.$('.nx h3'), playing ? 'Now growing' : 'Next game');
    e.querySelectorAll<HTMLButtonElement>('.nx button').forEach((b) => { b.disabled = playing; });
    text(this.$('.fl'), host ? (r.opts.fill ? 'Fill up to' : 'Only real people play.') : r.opts.fill ? `${def ? def.name : 'A whole tournament'}, filled with bots up to ${r.opts.fill}.` : `${def ? def.name : 'A whole tournament'}, people only.`); this.paintFill(r.opts.fill);
    // gate
    const ready = performance.now() < this.starting; show(this.$('.start'), host && !playing); show(this.$('.hold'), !host || playing); const short = this.short; this.$('.start').classList.toggle('dim', cut || ready || short); text(this.$('.start b'), cut ? 'Wait\u2026' : ready ? 'Starting' : r.startsIn != null ? 'Start now' : 'Start');
    const here = Math.min(FIELD, r.members.filter((m) => !m.away).length), all = r.opts.fill ? Math.max(here, Math.min(FIELD, r.opts.fill), 2) : here, spare = n - here; text(this.$('.start small span'), cut ? 'Reconnecting' : short ? 'Needs one more person' : all > here ? `${people(here)}, ${bots(all - here)}` : spare > 0 && here === FIELD ? `${FIELD} run, ${spare} watch` : people(here));
    this.holdLine(playing, me, lord); show(this.$('.tomato'), r.startsIn != null && !playing); this.countdown();
    if (this.ask) { if (this.ask.host && !host) this.shut(); else if (this.ask.pid && !this.seats.has(this.ask.pid)) { this.shut(); this.h.toast('They have already left.'); } }
    const a = document.activeElement as HTMLElement | null; if ((a === document.body || (a && e.contains(a) && a.offsetParent === null)) && !this.h.modalOpen()) this.h.focus(host && !playing ? this.$('.start') : this.$('.cp'));
  }
  private holdLine(playing: boolean, me: Member | undefined, lord: Member | undefined) {
    const r = this.v.room!, cut = this.v.status !== 'on', b = this.$('.hold b'), s = this.$('.hold small');
    const lone = !cut && !playing && r.open && this.short; show(this.$('.hopb'), lone);
    if (lone) { text(b, 'Waiting for one more'); text(s, 'Bots are off, so it takes two to start.'); } else if (cut) { text(b, 'Reconnecting\u2026'); text(s, 'Your place is kept for a minute.'); } else if (playing) { text(b, 'A match is on'); text(s, me?.playing ? 'You are in it.' : 'You play the next one.'); }
    else if (r.startsIn != null || !lord) { text(b, 'Starting soon'); text(s, 'More may still hop in.'); } else { text(b, `Waiting for ${lord ? displayName(lord.pid, lord.name) : 'the host'}`); text(s, 'The host starts the match.'); }
  }
  private countdown() {
    const r = this.v.room; if (!r || r.startsIn == null || r.phase === 'playing') return; const left = Math.max(0, (this.endsAt - performance.now()) / 1000);
    text(this.$('.tomato b'), String(Math.ceil(left))); this.$('.ring').style.strokeDashoffset = (RING * (1 - Math.min(1, left / this.span))).toFixed(1); this.$('.tomato').classList.toggle('late', left <= 5);
  }
  private packetOf(mode: string) { const L = this.h.levels(), i = L.findIndex((l) => l.id === mode); return i < 0 ? harvestPacket() : packet(L[i], i + 1); }
  private paintFill(fill: number) {
    if (fill) this.crowd = fill;
    this.el!.querySelectorAll<HTMLElement>('.nx .seg button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.n! === fill)));
    // empty holes up to a full field; the ones bots will take already have a sprout
    const n = this.v.room!.members.length, plot = this.$('.plot'), want = Math.max(0, FIELD - n), have = plot.querySelectorAll<HTMLElement>('.free'); for (let i = have.length; i < want; i++) plot.append(this.h.node(`<div class="free" aria-hidden="true"><span class="hole"></span><span class="lip"></span><span class="bt">${ICON.sprout}</span></div>`));
    plot.querySelectorAll<HTMLElement>('.free').forEach((f, i) => { if (i >= want) f.remove(); else f.classList.toggle('bot', n + i < fill); }); this.fill = fill;
  }
  /** plant or refresh one person. Order on screen (host, me, the rest) is CSS, so nobody's element ever moves in the page */
  private seat(m: Member, r: RoomInfo, host: boolean) {
    let s = this.seats.get(m.pid); const first = this.fill < 0;
    if (!s) {
      s = this.h.node(`<button class="seat" data-do="seat" data-pid="${m.pid}" style="--i:${first ? Math.min(this.seats.size, 30) : 0}"><span class="hole"></span><span class="veg"></span><span class="lip"></span><span class="hst">Host</span><span class="wn"></span><span class="stt"></span><span class="pull">Pull out</span><bdi class="nm"></bdi></button>`); this.seats.set(m.pid, s); this.$('.plot').append(s);
      if (!first && performance.now() - this.lastJoin > 500) { this.lastJoin = performance.now(); this.h.sound('tick'); }
    }
    const key = JSON.stringify(m.look); if (this.looks.get(m.pid) !== key) { this.looks.set(m.pid, key); s.querySelector('.veg')!.innerHTML = portrait(m.look); }
    const mine = m.pid === this.v.pid, nm = displayName(m.pid, m.name), state = m.away ? 'Away' : r.phase === 'playing' ? (m.playing ? 'Playing' : 'Watching, plays next game') : '';
    text(s.querySelector('.nm')!, nm); s.title = state ? `${nm}. ${state}` : nm; text(s.querySelector('.stt')!, state === 'Playing' ? '' : m.away ? state : state && 'Plays next'); text(s.querySelector('.wn')!, m.wins ? String(m.wins) : ''); s.className = `seat${mine ? ' me' : ''}${m.host ? ' host' : ''}${m.away ? ' away' : ''}${state && !m.away && !m.playing ? ' turn' : ''}${[...nm].length > 9 ? ' long' : ''}${host && !mine ? ' can' : ''}`;
    s.setAttribute('aria-label', [nm, mine && 'you', m.host && 'host', state, m.wins && `${m.wins} won`, host && !mine && 'press to pull out'].filter(Boolean).join(', '));
  }
  private uproot(pid: number, s: HTMLElement) {
    this.seats.delete(pid); this.looks.delete(pid); if (document.activeElement === s) this.h.focus(this.$('.start').hidden ? this.$('.cp') : this.$('.start')); if (this.h.calm()) { s.remove(); return; }
    s.inert = true; s.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-30%) rotate(8deg) scale(.7)', opacity: 0 }], { duration: 240, easing: 'ease-in', fill: 'forwards' }).onfinish = () => s.remove();
  }
  private async copyLink() {
    const url = this.v.invite; if (!url) return; const b = this.$('.cp'), l = b.querySelector('span')!; this.canCopy = await copy(url); if (!b.isConnected) return;
    if (this.canCopy) { l.innerHTML = `${tick}Copied`; b.classList.add('ok'); this.h.sound('safe'); clearTimeout(+b.dataset.t!); b.dataset.t = String(window.setTimeout(() => { l.textContent = 'Copy link'; b.classList.remove('ok'); }, 1900)); return; }
    if (streamer.cover) { this.h.toast('This browser blocks copying. Show the code and read it out.'); return; }
    this.question('Invite link', `<p>This browser blocks copying. Select the link and copy it yourself.</p><input type="text" class="lnk" readonly value="${esc(url)}"/>`, null, 'Done', '.cp').querySelector<HTMLInputElement>('.lnk')!.addEventListener('focus', (ev) => (ev.target as HTMLInputElement).select());
  }

  // ---------- questions ----------
  private shut() { this.ask = null; this.h.closeModal(); }
  /** small board with a safe answer (focused) and maybe a red one */
  private question(title: string, body: string, yes: [string, () => void] | null, no: string, from: string, ask: NonNullable<Lobby['ask']> = {}) {
    const back = () => { this.shut(); if (this.live) this.h.focus(this.el!.querySelector<HTMLElement>(from)); };
    const e = this.h.modal(`<div class="veil"><section class="board slim quiz" role="alertdialog" aria-label="${esc(title)}">${slab(sheet(181, 0.16), 'wood')}${this.h.sign(esc(title), false)}<div class="page">${slab(sheet(182, 0.14))}${body}</div><div class="row">${yes ? `<button class="btn" data-do="yes">${slab(sheet(183, 0.14), 'enamel-r')}<span>${yes[0]}</span></button>` : ''}<button class="btn" data-do="no" data-first>${slab(sheet(184, 0.14), 'enamel-g')}<span>${no}</span></button></div></section></div>`, back);
    this.ask = ask; this.h.on(e, { no: back, yes: () => { this.shut(); yes?.[1](); } }); return e;
  }
  private askLeave() {
    const r = this.v.room; if (!r || r.members.length < 2) { this.api.leave(); return; }
    this.question('Leave?', `<p>${this.mine?.host ? 'Somebody else becomes the host. You can come back with the code.' : 'You can come back with the code.'}</p>`, ['Leave', () => this.api.leave()], 'Stay', '.back');
  }
  private askPull(pid: number) {
    const m = this.v.room?.members.find((x) => x.pid === pid); if (!m) return;
    this.question('Pull out?', `${portrait(m.look)}<p><bdi class="who1">${esc(displayName(m.pid, m.name))}</bdi> has to leave and cannot come back to this garden.</p>`, ['Pull out', () => this.api.kick(pid)], 'Let them stay', `.seat[data-pid="${pid}"]`, { pid, host: true });
  }
  private pickMode() {
    if (!this.mine?.host || this.v.room!.phase === 'playing') return; const now = this.v.room!.opts.mode, L = this.h.levels(), back = () => { this.shut(); if (this.live) this.h.focus(this.$('.pick')); };
    const slot = (id: string, art: string, name: string, i: number) => `<button class="slot" data-do="go" data-id="${esc(id)}" aria-label="${esc(name)}" aria-pressed="${id === now}" ${id === now ? 'data-first' : ''} style="--i:${i}">${art}</button>`;
    const e = this.h.modal(`<div class="veil"><section class="board wide seedbox" role="dialog" aria-label="Pick a game">${slab(sheet(191, 0.16), 'wood')}${this.h.sign('Pick a game')}<div class="shelf">${slot('harvest', harvestPacket(), 'Whole Harvest, a tournament', 0)}${L.map((d, i) => slot(d.id, packet(d, i + 1), d.name, i + 1)).join('')}</div></section></div>`, back);
    this.ask = { host: true }; this.h.on(e, { back, go: (b) => { this.api.opts({ mode: b.dataset.id! }); back(); } });
  }
}
