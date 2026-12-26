import { makeRng } from '../core/rng';
import type { LevelDef } from '../levels/types';
import type { OnlineHooks, OnlineView } from '../net/online';
import { FACES, HATS, TOPS, VARIETIES, VEGGIES, randomLook, varietyHue, varietyIndex, type Look } from '../view/looks';
import { ICON, RING, arrow, gauge, rosette, sheet, slab, sprig, stake, strings, tag, timer, torn } from './art';
import { EmotePicker, SIGNAL, leaf, signal, type Signal } from './emotes';
import { Lobby } from './lobby';
import { Nav } from './nav';
import { esc, KIND, kindIcon, packet, scene, themeArt } from './packets';
import { chip, portrait } from './portrait';
import { coverPicked, coverRow, paintCover } from './streamer';
import { injectStyle } from './style';
import { installFont } from './type';
import { canFill, fillOnTouch, fillScreen } from './viewport';
import { wordmark } from './wordmark';

export { displayName, streamer } from './streamer';
export { emoteArt, emoteSrc } from './emotes';

export interface Settings { music: number; sfx: number; sensitivity: number; invertY: boolean; quality: 'low' | 'medium' | 'high'; name: string; /** online, bots take the empty places */ bots: boolean; /** phones: hide the browser while playing */ full: boolean }
export interface Stats { wins: number; games: number; streak: number; best: number }
export interface UIHooks {
  play(): void; practice(levelId: string): void; setLook(l: Look): void; setSettings(s: Settings): void;
  /** opening/closing the wardrobe moves the menu camera */
  screen(s: 'main' | 'wardrobe' | 'practice' | 'settings' | 'online'): void;
  spectate(dir: 1 | -1): void; pause(on: boolean): void; quit(): void; sound(s: import('../audio/audio').UiSound): void;
  /** "Play online" on the main menu */
  online?(): void;
  /** the player picked emote n, in the order of EMOTES */
  emote?(n: number): void;
}
export interface HudState {
  kind: LevelDef['kind']; final: boolean; timeLeft: number; quota: number; safe: number; alive: number; total: number;
  /** my live rank in a race / points round, 1-based */
  rank: number; score: number; scores?: { name: string; score: number; me: boolean }[];
  plant: number /* 0..1 stamina */; spectating: string | null; me: 'in' | 'safe' | 'out';
}
export interface ResultRow { id: number; name: string; look: Look; safe: boolean; me: boolean; place: number }

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));
const clock = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NAME_MAX = 16;
type Part = 'veggie' | 'hat' | 'face' | 'top';
const PARTS: { id: Part; tab: string; all: readonly string[]; names: Record<string, string> }[] = [
  { id: 'veggie', tab: 'Veg', all: VEGGIES, names: {} },
  { id: 'hat', tab: 'Hat', all: HATS, names: { none: 'No hat', flowerpot: 'Flowerpot', strawhat: 'Straw hat' } },
  { id: 'face', tab: 'Face', all: FACES, names: {} },
  { id: 'top', tab: 'Leaves', all: TOPS, names: {} },
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const keyCaps = (...k: string[]) => k.map((x) => `<kbd>${x}</kbd>`).join('');
type Device = 'keys' | 'pad' | 'touch';

interface Hud { el: HTMLElement; total: number; last: Record<string, unknown>; $: (s: string) => HTMLElement }

/** DOM overlay on #ui. Promises resolve when the screen has finished. */
export class UI {
  private host: HTMLElement; private L: Record<'hud' | 'card' | 'screen' | 'modal' | 'toast', HTMLElement>;
  private nav: Nav; private look: Look | null = null; private stats: Stats = { wins: 0, games: 0, streak: 0, best: 0 }; private levels: LevelDef[] = [];
  /** an online match is on: nothing here may stop the clock */
  online = false; private booted = false; private h: Hud | null = null; private inRound = false; private pausedAt = -1; private spectating = false; private device: Device = 'keys';
  private onBack: (() => void) | null = null; private onSkip: (() => void) | null = null; private modalBack: (() => void) | null = null;
  private lobby: Lobby; private emo: EmotePicker; private wire: { status: string; rtt: number } = { status: 'on', rtt: 0 }; private sig: Signal = 'good'; private emoTold = false; private fromLobby = false;
  private part: Part = 'veggie'; private bannerT = 0; private toastT = 0; private lookQ = 0; private setQ = 0;

  constructor(root: HTMLElement, private hooks: UIHooks, public settings: Settings) {
    installFont(); injectStyle();
    this.host = document.createElement('div'); this.host.className = 'rr'; this.host.dataset.nav = 'mouse';
    const layer = (n: string) => { const d = document.createElement('div'); d.className = 'layer ' + n; this.host.append(d); return d; };
    this.L = { hud: layer('hud'), card: layer('card'), screen: layer('screen'), modal: layer('modal'), toast: layer('toast') }; this.L.toast.setAttribute('role', 'status'); root.append(this.host);
    this.setDevice(matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys');
    this.emo = new EmotePicker({ send: (n) => { this.hooks.sound('click'); this.hooks.emote?.(n); }, tick: () => this.hooks.sound('hover') });
    this.nav = new Nav(this.host, {
      active: () => (this.L.modal.lastElementChild as HTMLElement) ?? this.L.screen.querySelector<HTMLElement>(':scope > .live') ?? null,
      back: () => { if (performance.now() - this.pausedAt < 250) return; const f = this.L.modal.childElementCount ? this.modalBack : this.onBack; if (f) { this.hooks.sound('click'); f(); } },
      pause: () => this.togglePause(), spectate: (d) => { if (this.spectating) { this.hooks.sound('click'); this.hooks.spectate(d); } },
      skip: () => { if (!this.onSkip) return false; this.onSkip(); return true; }, moved: () => this.hooks.sound('hover'), device: (d) => this.setDevice(d),
      emote: (n) => this.emo.send(n), dpad: (d) => this.emo.dpad(d),
    });
    this.lobby = new Lobby({
      screen: (h, back) => this.screen(h, back), modal: (h, back) => this.modal(h, back), closeModal: () => this.closeModal(), modalOpen: () => !!this.L.modal.childElementCount, on: (e, m) => this.on(e, m), node: (h) => this.node(h), sign: (t, back) => this.sign(t, back),
      settings: (done) => this.settingsPanel(done), toast: (m) => this.toast(m), sound: (s) => this.hooks.sound(s), quiet: (ms) => this.nav.quiet(ms), focus: (e) => e?.focus({ preventScroll: true }), levels: () => this.levels, byPad: () => this.device === 'pad', name: () => this.settings.name, bindName: (i) => this.bindName(i), calm, bots: () => this.settings.bots, setBots: (on) => { this.settings = { ...this.settings, bots: on }; this.pushSettings(); },
    });
    this.host.addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b) this.hooks.sound('click'); if (b?.closest('.hud')) b.blur(); });
    fillOnTouch(() => this.settings.full);
    // browsers send no click for a second finger, and the first one is on the stick for the whole round
    this.host.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch' || e.isPrimary) return; const b = (e.target as Element).closest<HTMLElement>('.hud button'); if (b && document.elementFromPoint(e.clientX, e.clientY)?.closest('button') === b) b.click(); });
    this.host.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('.hud')) e.preventDefault(); }); // or Space would press the button instead of jumping
    this.host.addEventListener('pointerover', (e) => { const b = (e.target as Element).closest('button'); if (e.pointerType === 'mouse' && b && !b.contains(e.relatedTarget as Node)) this.hooks.sound('hover'); });
    // Esc under pointer lock never reaches the page, it only drops the lock
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.inRound && !this.L.modal.childElementCount) this.togglePause(); });
    const away = () => { if (!this.online && this.inRound && this.h && !this.L.modal.childElementCount) this.togglePause(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); }); addEventListener('blur', away);
  }

  // ---------- plumbing ----------
  private setDevice(d: Device) { if (d !== this.device || !this.host.dataset.device) { this.device = d; this.host.dataset.device = d; } }
  private node(html: string): HTMLElement { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; }
  /** swap the content of a layer; whatever was there animates out on its own */
  private put(layer: HTMLElement, html: string | null): HTMLElement {
    for (const c of [...layer.children] as HTMLElement[]) { if (c.classList.contains('out')) continue; c.classList.add('out'); c.classList.remove('live'); c.inert = true; setTimeout(() => c.remove(), calm() ? 0 : 420); }
    document.getElementById('boot')?.remove(); const e = html ? this.node(html) : document.createElement('div'); if (html) layer.append(e); return e;
  }
  private screen(html: string, back: (() => void) | null = null) { this.onSkip = null; this.onBack = back; const e = this.put(this.L.screen, html); e.classList.add('live'); this.focusFirst(e); return e; }
  private focusFirst(e: HTMLElement) { const f = e.querySelector<HTMLElement>('[data-first]'); if (f) requestAnimationFrame(() => f.isConnected && !e.inert && f.focus({ preventScroll: true })); else (document.activeElement as HTMLElement | null)?.blur?.(); }
  private on(e: HTMLElement, map: Record<string, (b: HTMLElement) => void>) { e.addEventListener('click', (ev) => { const b = (ev.target as Element).closest<HTMLElement>('[data-do]'); if (b && e.contains(b)) map[b.dataset.do!]?.(b); }); }
  private sign(title: string, back = true) { return `<header class="head">${back ? `<button class="round back" data-do="back" aria-label="Back">${ICON.back}</button>` : ''}<h2 class="sign">${slab(sheet(title.length * 7, 0.1), 'enamel-g')}<span>${title}</span></h2></header>`; }

  // ---------- main menu ----------
  showMenu(look: Look, stats: Stats, levels: LevelDef[]) { this.look = { ...look }; this.stats = stats; this.levels = levels; this.endRound(); this.put(this.L.card, null); this.main(this.fromLobby ? 'online' : 'play'); this.fromLobby = false; }
  private main(first: 'play' | 'online' | 'wardrobe' | 'practice' | 'settings' | 'how') {
    const s = this.stats, f = (n: string) => (n === first ? 'data-first' : '');
    const lab = (id: 'wardrobe' | 'practice' | 'settings' | 'how', text: string, seed: number, r: number) => `<button class="stake" data-do="${id}" ${f(id)} style="--r:${r}deg;--d:${seed % 5}"><span class="lift">${slab(stake(seed), 'wood')}<span class="stk">${ICON[id]}<b>${text}</b></span></span></button>`;
    const e = this.screen(`<div class="scr menu ${first === 'play' ? '' : 'again'}"><h1 class="mark">${wordmark()}</h1>
      <button class="ptag me" data-do="wardrobe" aria-label="Your rootling, ${esc(this.settings.name)}. Open wardrobe"><span class="lift">${slab(tag(3))}<span class="who"><small>Grown as</small><b>${esc(this.settings.name || 'You')}</b></span></span></button>
      <div class="ptag tally"><span class="lift">${slab(tag(8))}${s.games ? `<dl><div><dt>Wins</dt><dd>${s.wins}</dd></div><div><dt>Streak</dt><dd>${s.streak}</dd></div><div><dt>Best</dt><dd>${s.best}</dd></div></dl>` : '<span class="who"><small>Village show</small><b>First harvest</b></span>'}</span></div>
      <div class="soil b"></div><nav class="bed" aria-label="Main menu">${lab('wardrobe', 'Wardrobe', 11, -3)}${lab('practice', 'Practice', 23, 2)}
      <button class="play" data-do="play" ${f('play')}><span class="lift"><i class="post"></i><i class="post r"></i>${slab(sheet(5, 0.18), 'enamel-r')}<b><em>Play </em>SOLO</b><small>${slab(torn(14, 5))}<span>You and 23 bots</span></small></span></button>
      <button class="play net" data-do="online" ${f('online')}><span class="lift"><i class="post"></i><i class="post r"></i>${slab(sheet(6, 0.18), 'enamel-b')}<b><em>Play </em>ONLINE</b><small>${slab(torn(15, 5))}<span>Friends or strangers</span></small></span></button>
      ${lab('settings', 'Settings', 37, -2)}${lab('how', 'How to play', 42, 3)}</nav><div class="soil f"></div></div>`);
    if (this.booted) this.nav.quiet(1200); this.booted = true;
    const fill = () => { if (this.settings.full && canFill()) fillScreen(true); };
    this.on(e, { play: () => { fill(); this.hooks.play(); }, online: () => { fill(); this.hooks.online?.(); }, wardrobe: () => this.wardrobe(), practice: () => this.practice(), settings: () => { this.hooks.screen('settings'); this.settingsPanel(() => { this.closeModal(); this.hooks.screen('main'); e.querySelector('.who b')!.textContent = this.settings.name; this.focusOn('settings'); }); }, how: () => this.howTo(() => { this.closeModal(); this.focusOn('how'); }) });
  }
  private focusOn(d: string) { this.L.screen.querySelector<HTMLElement>(`.live [data-do="${d}"]`)?.focus({ preventScroll: true }); }

  // ---------- wardrobe ----------
  private wardrobe() {
    this.hooks.screen('wardrobe'); const done = () => { this.hooks.screen('main'); this.main('wardrobe'); };
    const nameField = (c: string) => `<label class="field ${c}"><span>Name</span><input type="text" maxlength="${NAME_MAX}" autocomplete="off" spellcheck="false" enterkeyhint="done"/></label>`;
    const e = this.screen(`<div class="scr ward">${this.sign('Wardrobe')}${nameField('tall')}
      <section class="panel">${slab(sheet(61, 0.16), 'wood')}
        <button hidden data-tabprev data-do="prev" tabindex="-1"></button><button hidden data-tabnext data-do="next" tabindex="-1"></button>
        <div class="tabs" role="tablist">${PARTS.map((p, i) => `<button role="tab" class="tab t${i}" data-do="tab" data-part="${p.id}"><span>${p.tab}</span></button>`).join('')}</div>
        <div class="page">${slab(sheet(62, 0.14))}<div class="opts" role="group"></div>
          <label class="hue"><span>Colour</span><span class="chips"><span class="strip"></span><input type="range" min="0" max="5" step="1" aria-label="Colour"/></span><output></output></label>
          ${nameField('wide')}</div>
        <div class="row"><button class="btn cream" data-do="rand">${slab(sheet(63, 0.14), 'enamel-c')}<span>${ICON.dice}Randomise</span></button><button class="btn" data-do="back">${slab(sheet(64, 0.14), 'enamel-g')}<span>Done</span></button></div>
      </section></div>`, done);
    const hue = e.querySelector<HTMLInputElement>('input[type=range]')!; hue.value = String(varietyIndex(this.look!.hue)); e.querySelectorAll<HTMLInputElement>('input[type=text]').forEach((i) => { i.value = this.settings.name; this.bindName(i); });
    const step = (d: number) => { const i = PARTS.findIndex((p) => p.id === this.part); this.part = PARTS[(i + d + PARTS.length) % PARTS.length].id; this.options(e, true); this.nav.focus(e.querySelector<HTMLElement>('.opt[aria-pressed=true]')); };
    this.on(e, { back: done, tab: (b) => { this.part = b.dataset.part as Part; this.options(e, true); }, prev: () => step(-1), next: () => step(1),
      opt: (b) => { (this.look as unknown as Record<string, string>)[this.part] = b.dataset.v!; this.lookChanged(e); },
      rand: () => { this.look = randomLook(makeRng((Math.random() * 2 ** 31) | 0)); hue.value = String(varietyIndex(this.look.hue)); this.lookChanged(e); } });
    hue.addEventListener('input', () => { this.look!.hue = varietyHue(+hue.value); this.lookChanged(e); });
    this.options(e, true); this.nav.focus(e.querySelector<HTMLElement>('.opt[aria-pressed=true]'));
  }
  private bindName(i: HTMLInputElement) { i.addEventListener('input', () => { this.hooks.sound('type'); this.settings = { ...this.settings, name: i.value.trim().slice(0, NAME_MAX) || 'You' }; this.pushSettings(); }); i.addEventListener('focus', () => i.select()); }
  private lookChanged(e: HTMLElement) { this.options(e, false); if (!this.lookQ) this.lookQ = requestAnimationFrame(() => { this.lookQ = 0; this.hooks.setLook({ ...this.look! }); }); }
  private pushSettings() { if (!this.setQ) this.setQ = requestAnimationFrame(() => { this.setQ = 0; this.hooks.setSettings({ ...this.settings }); }); }
  /** every tile previews the current look with one thing changed */
  private options(e: HTMLElement, rebuild: boolean) {
    const p = PARTS.find((x) => x.id === this.part)!, look = this.look!, box = e.querySelector<HTMLElement>('.opts')!;
    e.querySelectorAll<HTMLElement>('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.part === p.id)));
    const art = (v: string) => portrait({ ...look, [p.id]: v } as Look);
    if (rebuild) { box.setAttribute('aria-label', p.tab); box.classList.toggle('six', p.all.length === 6); box.innerHTML = p.all.map((v, i) => `<button class="opt" data-do="opt" data-v="${v}"><span class="pic">${slab(sheet(70 + i, 0.16), 'tile')}${art(v)}</span><b>${p.names[v] ?? cap(v)}</b></button>`).join(''); box.scrollLeft = 0; }
    else box.querySelectorAll<HTMLElement>('.opt').forEach((o) => { o.querySelector('svg')!.outerHTML = art(o.dataset.v!); });
    box.querySelectorAll<HTMLElement>('.opt').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.v === look[p.id])));
    const st = e.querySelector<HTMLElement>('.strip')!, kind = VARIETIES[look.veggie][varietyIndex(look.hue)]; if (st.dataset.v !== look.veggie) { st.dataset.v = look.veggie; st.innerHTML = VARIETIES[look.veggie].map((_, i) => `<i style="background:${chip(look.veggie, varietyHue(i))}"></i>`).join(''); }
    e.querySelector<HTMLElement>('.hue')!.style.setProperty('--now', chip(look.veggie, look.hue)); e.querySelector('.hue output')!.textContent = kind; e.querySelector('.hue input')!.setAttribute('aria-valuetext', kind);
  }

  // ---------- practice ----------
  private practice() {
    this.hooks.screen('practice'); const done = () => { this.hooks.screen('main'); this.main('practice'); };
    const e = this.screen(`<div class="scr prac"><div class="rack">${this.sign('Practice')}<div class="shelf">${this.levels.map((d, i) => `<button class="slot" data-do="go" data-id="${esc(d.id)}" ${i ? '' : 'data-first'} style="--i:${i}" aria-label="${esc(d.name)}, ${KIND[d.kind]}. ${esc(d.hint)}">${packet(d, i + 1)}</button>`).join('') || '<p class="none">No seeds in stock.</p>'}</div><p class="about" aria-live="polite">${slab(torn(9, 5))}<span></span></p></div></div>`, done);
    const about = e.querySelector<HTMLElement>('.about span')!, tell = (t: EventTarget | null) => { const b = (t as Element | null)?.closest?.<HTMLElement>('.slot'), d = b && this.levels.find((l) => l.id === b.dataset.id); if (d) about.innerHTML = `<b>${esc(d.tagline)}</b> ${esc(d.hint)}`; };
    e.addEventListener('focusin', (ev) => tell(ev.target)); e.addEventListener('pointerover', (ev) => tell(ev.target)); tell(e.querySelector('.slot'));
    this.on(e, { back: done, go: (b) => { if (this.settings.full && canFill()) fillScreen(true); b.classList.add('picked'); this.hooks.practice(b.dataset.id!); } });
  }

  // ---------- modals ----------
  private modal(html: string, back: () => void) { const e = this.put(this.L.modal, html); this.modalBack = back; this.focusFirst(e); return e; }
  private closeModal() { this.modalBack = null; for (const c of [...this.L.modal.children] as HTMLElement[]) c.remove(); (document.activeElement as HTMLElement | null)?.blur?.(); }

  private settingsPanel(done: () => void) {
    const s = this.settings, slider = (k: 'music' | 'sfx' | 'sensitivity', label: string, min: number, max: number, first = '') => `<label class="set"><span>${label}</span><span class="furrow"><input type="range" data-k="${k}" min="${min}" max="${max}" step="0.05" value="${s[k]}" ${first}/><output></output></span></label>`;
    const e = this.modal(`<div class="veil"><section class="board sett" role="dialog" aria-label="Settings">${strings()}${slab(sheet(81, 0.16), 'wood')}${this.sign('Settings')}<div class="page">${slab(sheet(82, 0.14))}
      ${slider('music', 'Music', 0, 1, 'data-first')}${slider('sfx', 'Sound effects', 0, 1)}${slider('sensitivity', 'Look speed', 0.3, 2.5)}
      <div class="set"><span>Flip look up/down</span><button class="peg" role="switch" data-do="invert" aria-label="Flip look up and down"><i></i><b></b></button></div>
      <div class="set"><span>Picture quality</span><span class="seg" role="group" aria-label="Picture quality">${(['low', 'medium', 'high'] as const).map((q) => `<button data-do="q" data-q="${q}">${cap(q)}</button>`).join('')}</span></div>
      ${canFill() ? '<div class="set"><span>Full screen</span><button class="peg" role="switch" data-do="full" aria-label="Full screen"><i></i><b></b></button></div>' : ''}
      <label class="set field"><span>Your name</span><input type="text" maxlength="${NAME_MAX}" autocomplete="off" spellcheck="false" enterkeyhint="done"/></label>${coverRow()}</div>
      <div class="row"><button class="btn" data-do="back">${slab(sheet(84, 0.14), 'enamel-g')}<span>Done</span></button></div></section></div>`, done);
    const paint = () => { const v = this.settings; e.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((i) => { const k = i.dataset.k as 'music'; i.style.setProperty('--v', String((+i.value - +i.min) / (+i.max - +i.min))); (i.nextElementSibling as HTMLElement).textContent = k === ('sensitivity' as string) ? `${v[k].toFixed(1)}x` : `${Math.round(v[k] * 100)}%`; });
      for (const [k, on] of [['invert', v.invertY], ['full', v.full]] as const) { const p = e.querySelector<HTMLElement>(`[data-do=${k}]`); if (!p) continue; p.setAttribute('aria-checked', String(on)); p.querySelector('b')!.textContent = on ? 'On' : 'Off'; } e.querySelectorAll<HTMLElement>('.seg button').forEach((b) => b.dataset.q && b.setAttribute('aria-pressed', String(b.dataset.q === v.quality))); paintCover(e); };
    e.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((i) => { i.addEventListener('input', () => { this.settings = { ...this.settings, [i.dataset.k!]: +i.value }; paint(); this.pushSettings(); }); i.addEventListener('change', () => i.dataset.k === 'sfx' && this.hooks.sound('safe')); });
    const name = e.querySelector<HTMLInputElement>('input[type=text]')!; name.value = s.name; this.bindName(name);
    this.on(e, { back: done, cover: (b) => { coverPicked(b); paint(); }, full: () => { this.settings = { ...this.settings, full: !this.settings.full }; fillScreen(this.settings.full); paint(); this.pushSettings(); }, invert: () => { this.settings = { ...this.settings, invertY: !this.settings.invertY }; paint(); this.pushSettings(); }, q: (b) => { this.settings = { ...this.settings, quality: b.dataset.q as Settings['quality'] }; paint(); this.pushSettings(); } }); paint();
  }

  private howTo(done: () => void) {
    const rows: [string, string, string, string][] = [
      ['Run', keyCaps('W', 'A', 'S', 'D'), keyCaps('Left stick'), ''], ['Look', keyCaps('Click') + 'then ' + keyCaps('Mouse'), keyCaps('Right stick'), `${keyCaps('Q')}or a click of the right stick looks straight ahead.`], ['Jump', keyCaps('Space'), keyCaps('A'), 'Keep holding to flutter on your leaves.'],
      ['Dive', keyCaps('E', 'Click'), keyCaps('X'), 'A long lunge. Good for last-second finishes.'], ['Plant', keyCaps('Shift'), keyCaps('RT'), 'Root yourself so nothing can knock you over.'], ['Pause', keyCaps('Esc', 'P'), keyCaps('Start'), ''],
    ];
    const step = (l: Look, t: string, p: string, seed: number) => `<li>${slab(sheet(seed, 0.14), 'tile')}${portrait(l)}<div><b>${t}</b><p>${p}</p></div></li>`, L = (veggie: Look['veggie'], face: Look['face'], hat: Look['hat'], top: Look['top']): Look => ({ veggie, face, hat, top, hue: 0 });
    const e = this.modal(`<div class="veil"><section class="board wide" role="dialog" aria-label="How to play">${strings()}${slab(sheet(91, 0.16), 'wood')}${this.sign('How to play')}<div class="page">${slab(sheet(92, 0.14))}<div class="two">
      <ol class="steps">${step(L('radish', 'happy', 'none', 'leafy'), 'Get planted', '24 roots start the harvest. Each round only some go through.', 93)}${step(L('potato', 'derpy', 'none', 'sprout'), 'Dodge the compost', 'Races: reach the end. Survival: stay up. Points: score the most.', 94)}${step(L('carrot', 'shades', 'strawhat', 'leafy'), 'Be the Top Crop', 'Last root left after the final round wins the show.', 95)}</ol>
      <div class="keys"><table class="kk"><thead><tr><th></th><th>Keys</th><th>Gamepad</th></tr></thead><tbody>${rows.map(([a, k, g, n]) => `<tr><th>${a}</th><td>${k}</td><td>${g}</td></tr>${n ? `<tr class="note"><td colspan="3">${n}</td></tr>` : ''}`).join('')}</tbody></table>
      <table class="tk"><tbody>${[['Run', 'Left thumb on the grass'], ['Look', 'Drag anywhere on the right'], ['Jump', 'Tap to hop, hold to flutter on your leaves'], ['Dive', 'A long lunge for last-second finishes'], ['Plant', 'Hold it so nothing can knock you over']].map(([a, t]) => `<tr><th>${a}</th><td>${t}</td></tr>`).join('')}</tbody></table></div></div></div>
      <div class="row"><button class="btn" data-do="back" data-first>${slab(sheet(96, 0.14), 'enamel-g')}<span>Got it</span></button></div></section></div>`, done);
    this.on(e, { back: done });
  }

  private togglePause() {
    if (this.L.modal.childElementCount) { if ((this.L.modal.lastElementChild as HTMLElement).dataset.pause && performance.now() - this.pausedAt > 250) this.resume(); return; }
    if (!this.inRound) return; this.pausedAt = performance.now(); this.hooks.pause(true); this.pauseMenu('resume');
  }
  private pauseMenu(first: string) {
    const b = (d: string, t: string, face: string, seed: number) => `<button class="btn big" data-do="${d}" ${d === first ? 'data-first' : ''}>${slab(sheet(seed, 0.16), face)}<span>${t}</span></button>`;
    const net = this.online, quit = net ? 'Leave garden' : 'Quit', title = net ? 'Tea break' : 'Paused';
    const e = this.modal(`<div class="veil" data-pause="1"><section class="board slim" role="dialog" aria-label="${title}">${strings()}${slab(sheet(101, 0.16), 'wood')}${this.sign(title, false)}${net ? '<p class="fair">The match goes on. The others keep playing while you are here.</p>' : ''}<div class="stack">${b('resume', 'Resume', 'enamel-g', 102)}${b('settings', 'Settings', 'enamel-b', 103)}${b('quit', quit, 'enamel-r', 104)}</div></section></div>`, () => this.resume());
    this.on(e, { resume: () => this.resume(), settings: () => this.settingsPanel(() => this.pauseMenu('settings')), quit: (q) => { if (q.dataset.sure) { this.closeModal(); this.endRound(); this.hooks.quit(); } else { q.dataset.sure = '1'; q.querySelector('span')!.textContent = net ? 'Really leave?' : 'Really quit?'; } } });
  }
  private resume() { this.closeModal(); this.hooks.pause(false); }
  private endRound() { this.inRound = false; this.spectating = false; if (this.L.modal.childElementCount) this.closeModal(); this.emo.unmount(); if (this.h) { this.h = null; this.put(this.L.hud, null); } }

  // ---------- round flow ----------
  /** Round reveal card (spin through levels, land on def). */
  async showReveal(def: LevelDef, pool: LevelDef[], round: number, alive: number, quota: number) {
    this.lobby.leave(); if (this.L.modal.childElementCount) this.closeModal(); this.put(this.L.card, null); const rng = makeRng(Date.now()), still = calm(), others = rng.shuffle(pool.filter((l) => l !== def)), deck = still || !others.length ? [] : Array.from({ length: 8 }, (_, i) => others[i % others.length]);
    const no = (d: LevelDef) => pool.indexOf(d) + 1, seeds = Array.from({ length: alive }, (_, i) => `<i class="${i < quota ? 'go' : ''}" style="--i:${i}"></i>`).join('');
    const e = this.screen(`<div class="scr reveal" style="--pk:${themeArt(def.theme).bg}"><div class="spot"><div class="deck"><div class="cardx hit">${packet(def, no(def))}<span class="blurb">${slab(torn(21, 5))}<span>${esc(def.tagline)}</span></span></div>${deck.map((d, i) => `<div class="cardx" style="--r:${rng.range(-7, 7).toFixed(1)}deg;z-index:${2 + i}">${packet(d, no(d))}</div>`).join('')}</div>
      <div class="rno ${def.final ? 'fin' : ''}">${strings()}${slab(sheet(110 + round, 0.12), 'enamel-g')}<small>Round${def.final ? ' ' + round : ''}</small><b>${def.final ? 'Final' : round}</b></div>
      <div class="odds">${slab(tag(24))}<p><b>${alive}</b> in, <b>${quota}</b> ${def.final && quota === 1 ? 'Top Crop' : quota === 1 ? 'goes through' : 'go through'}</p><div class="seeds">${seeds}</div></div></div></div>`);
    const cards = [...e.querySelectorAll<HTMLElement>('.cardx:not(.hit)')].reverse(); if (!still) await wait(420);
    for (let i = 0; i < cards.length; i++) {
      if (!e.isConnected) return; const s = i % 2 ? 1 : -1, z = 90 + i * i * 4.2; this.hooks.sound('tick');
      cards[i].animate([{ transform: 'rotate(var(--r))' }, { transform: `translate(${s * 62}%, -8%) rotate(${s * 16}deg)`, offset: 0.5 }, { transform: `translate(${s * 150}%, 26%) rotate(${s * 44}deg)`, opacity: 0 }], { duration: Math.max(240, z * 2), easing: 'cubic-bezier(.3,.1,.6,1)', fill: 'forwards' }); await wait(z);
    }
    e.classList.add('landed'); this.hooks.sound('click'); await wait(still ? 2300 : 2100);
  }
  showIntro(def: LevelDef) {
    this.endRound(); this.put(this.L.screen, null); this.onBack = null; this.inRound = true;
    this.put(this.L.card, `<div class="intro"><div class="ibox">${slab(arrow(33), 'wood')}<span class="ipic">${scene(def.theme)}</span><div><em>${kindIcon(def.kind)}${def.final ? 'Final' : KIND[def.kind]}</em><h2>${esc(def.name)}</h2><p>${esc(def.hint)}</p></div></div></div>`);
  }
  countdown(n: number) {
    this.inRound = true; if (this.L.screen.childElementCount) { this.put(this.L.screen, null); this.onBack = null; }
    let c = this.L.card.querySelector<HTMLElement>('.count:not(.out)'); if (!c) c = this.put(this.L.card, `<div class="count" role="status"><div class="disc">${slab(sheet(120, 0.5), 'paper')}</div></div>`);
    const d = c.querySelector<HTMLElement>('.disc')!; d.querySelectorAll('.stamp').forEach((s) => s.remove()); c.classList.toggle('go', !n);
    d.append(this.node(`<span class="stamp" style="--r:${n % 2 ? -9 : 7}deg"><b>${n || 'Go!'}</b></span>`)); d.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1)', offset: 0.28 }, { transform: 'scale(.9)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: calm() ? 0 : 420, easing: 'ease-out' });
    if (!n) { const me = c; setTimeout(() => { if (me.isConnected && me.matches('.go:not(.out)')) this.put(this.L.card, null); }, 700); }
  }

  // ---------- HUD ----------
  hud(s: HudState | null) {
    if (!s) { this.endRound(); return; }
    // somebody who joins halfway goes from the lobby straight into the round
    if (!this.h && this.L.screen.childElementCount) { this.lobby.leave(); this.put(this.L.screen, null); this.onBack = null; }
    this.inRound = true; const h = this.h ?? this.mountHud(s), k = h.last, set = (key: string, v: unknown, f: () => void) => { if (k[key] !== v) { k[key] = v; f(); } };
    const sec = Math.ceil(s.timeLeft); h.total = Math.max(h.total, s.timeLeft);
    set('sec', sec, () => { h.$('.clock b').textContent = sec <= 10 ? String(sec) : clock(sec); h.$('.ring').style.strokeDashoffset = String((RING * (1 - s.timeLeft / h.total)).toFixed(1)); h.el.classList.toggle('late', sec <= 10); if (sec <= 10 && sec > 0) this.hooks.sound('tick'); });
    const left = s.kind === 'survival';
    set('n', left ? s.alive : s.safe, () => { const b = h.$('.cnt b'); b.textContent = String(left ? s.alive : s.safe); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); });
    set('q', s.quota, () => { h.$('.cnt i.of').textContent = left ? (s.quota === 1 ? '1 wins' : `${s.quota} stay`) : `of ${s.quota}`; });
    if (!left) set('rank', s.rank, () => { h.$('.rank').hidden = !s.rank; h.$('.rank b').textContent = ordinal(s.rank); }); // once I am out, the place of whoever I watch would read as mine
    if (s.scores) this.scoreList(h, s);
    const pl = Math.round(Math.max(0, Math.min(1, s.plant)) * 60); set('plant', pl, () => { h.$('.rg').setAttribute('width', String(12 + pl * 2.65)); h.$('.gauge').classList.toggle('low', pl < 20); h.$('.gauge').classList.toggle('used', pl < 60); });
    set('me', s.me, () => { h.el.dataset.me = s.me; });
    set('spec', s.spectating, () => { this.spectating = !!s.spectating && s.me !== 'in'; const b = h.$('.spec'); b.classList.toggle('on', this.spectating); b.inert = !this.spectating; if (s.spectating) h.$('.spec b').textContent = s.spectating; });
  }
  private mountHud(s: HudState): Hud {
    const net = this.online, tell = net && !this.emoTold; if (net) this.emoTold = true;
    const el = this.put(this.L.hud, `<div class="hudx k-${s.kind}" data-me="${s.me}">
      <div class="tl"><div class="cnt">${slab(arrow(41), 'wood')}<span>${{ race: 'Safe', survival: 'Rooted', points: 'Safe' }[s.kind]}</span><p><b class="num">0</b><i class="of"></i></p></div>${s.kind === 'survival' ? '' : `<div class="rank">${slab(sheet(43, 0.12), 'enamel-b')}<b></b></div>`}</div>
      <div class="clock">${timer()}<b class="num"></b></div>
      <div class="tr">${net ? `<div class="trow"><span class="sigl" role="img">${leaf()}<b></b></span>${this.emo.html()}` : ''}<button class="round" data-do="pause" tabindex="-1" aria-label="${net ? 'Menu' : 'Pause'}">${ICON.pause}</button>${net ? '</div>' : ''}${s.kind === 'points' ? `<ol class="scores">${slab(torn(45, 9))}</ol>` : ''}</div>
      <div class="bc"><div class="spec">${slab(sheet(47, 0.14), 'wood')}<button class="round sm" data-do="prev" tabindex="-1" aria-label="Previous root">${ICON.prev}</button><p><small>Watching <span class="k">${keyCaps('Q', 'E')}</span></small><b></b></p><button class="round sm" data-do="next" tabindex="-1" aria-label="Next root">${ICON.next}</button></div><div class="gauge">${gauge()}<small>Plant</small></div></div>
      <div class="hints">${slab(sheet(49, 0.14))}<p><span class="k">${keyCaps('W', 'A', 'S', 'D')}</span><span class="g">${keyCaps('L')}</span>Run</p><p><span class="k">${keyCaps('Space')}</span><span class="g">${keyCaps('A')}</span>Jump, hold to flutter</p><p><span class="k">${keyCaps('E')}</span><span class="g">${keyCaps('X')}</span>Dive</p><p><span class="k">${keyCaps('Click')}</span><span class="g">${keyCaps('R')}</span>Look around</p><p><span class="k">${keyCaps('Shift')}</span><span class="g">${keyCaps('RT')}</span>Plant</p>${tell ? `<p><span class="k">${keyCaps('1')}to ${keyCaps('6')}</span><span class="g">${keyCaps('D-pad up')}</span>Emotes</p>` : ''}</div>${net ? `<div class="recon" role="status">${slab(sheet(48, 0.14), 'enamel-r')}${leaf()}<span></span></div>` : ''}</div>`);
    if (net) { this.emo.mount(el); if (tell) el.querySelector('.emo')!.append(this.node('<span class="say">Say hello!</span>')); this.paintWire(el); }
    this.on(el, { pause: () => this.togglePause(), prev: () => this.hooks.spectate(-1), next: () => this.hooks.spectate(1), emotes: () => { el.querySelector('.say')?.remove(); this.emo.toggle(); }, emote: (b) => this.emo.send(+b.dataset.n!) });
    const hints = el.querySelector<HTMLElement>('.hints')!; setTimeout(() => hints.classList.add('gone'), 7000);
    const cache: Record<string, HTMLElement> = {}; return (this.h = { el, total: s.timeLeft, last: {}, $: (q) => (cache[q] ??= el.querySelector<HTMLElement>(q)!) });
  }
  private scoreList(h: Hud, s: HudState) {
    const rows = s.scores!.map((r, i) => ({ ...r, no: i + 1 })); if (s.me === 'in' && !rows.some((r) => r.me)) rows.push({ name: this.settings.name || 'You', score: s.score, me: true, no: s.rank });
    const key = rows.map((r) => `${r.no}|${r.name}|${r.score}|${r.me}`).join('\n'); if (h.last.scores === key) return; h.last.scores = key; const ol = h.$('.scores');
    while (ol.querySelectorAll('li').length < rows.length) ol.append(this.node('<li><i></i><span></span><b></b></li>')); const li = ol.querySelectorAll<HTMLElement>('li');
    li.forEach((e, i) => { const r = rows[i]; e.hidden = !r; if (!r) return; const [a, b, c] = e.children; if (a.textContent !== String(r.no)) a.textContent = String(r.no); if (b.textContent !== r.name) b.textContent = r.name; if (c.textContent !== String(r.score)) c.textContent = String(r.score); e.className = r.me ? 'me' : ''; });
  }

  banner(kind: 'safe' | 'out' | 'over' | 'win') {
    const word = { safe: 'Safe!', out: 'Composted!', over: 'Round over', win: 'Top Crop!' }[kind], letters = [...word].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join(''), sprigs = Array.from({ length: 8 }, (_, i) => { const a = ((i * 45 + 22) * Math.PI) / 180; return `<i class="sp" style="--x:${Math.sin(a).toFixed(2)};--y:${(-Math.cos(a)).toFixed(2)};--a:${i * 45 + 22}deg;--i:${i}">${sprig()}</i>`; }).join('');
    const body = { safe: `${sprigs}<div class="bpaper">${slab(torn(51, 9))}<b class="ink">${word}</b></div>`, out: `<div class="heap"></div><b class="fall edge">${letters}</b><b class="fall">${letters}</b>`, over: `${strings()}<div class="bpaper">${slab(sheet(53, 0.16), 'enamel-g')}<b>${word}</b></div>`, win: `${sprigs}${rosette('1st')}<div class="bpaper">${slab(torn(55, 9), 'jam')}<b>${word}</b></div>` }[kind];
    const e = this.put(this.L.card, `<div class="banner b-${kind}" role="status" aria-label="${word}"><div class="bin" aria-hidden="true">${body}</div></div>`); clearTimeout(this.bannerT); this.bannerT = window.setTimeout(() => { if (e.isConnected && !e.classList.contains('out')) this.put(this.L.card, null); }, kind === 'over' ? 2100 : 1700);
  }

  /** Connection news, as often as you like: a leaf in the corner of the HUD, and a banner while the line is down. */
  net(status: string, rtt: number) { this.wire = { status, rtt }; this.lobby.net(status, rtt); if (this.h && this.online) this.paintWire(this.h.el); }
  private paintWire(el: HTMLElement) {
    const s = el.querySelector<HTMLElement>('.sigl'), down = this.wire.status !== 'on'; if (!s) return; this.sig = signal(this.wire.rtt, this.sig); const q = down ? 'poor' : this.sig, k = `${q}${down}`; if (s.dataset.k === k) return; s.dataset.k = k; s.dataset.q = q;
    s.setAttribute('aria-label', down ? 'No connection' : SIGNAL[q]); s.querySelector('b')!.textContent = down ? 'Offline' : cap(q); const r = el.querySelector<HTMLElement>('.recon')!; r.classList.toggle('on', down); r.dataset.q = 'wait'; r.querySelector('span')!.textContent = down ? 'Connection lost. Reconnecting\u2026' : '';
  }

  async showResults(rows: ResultRow[], round: number) {
    this.put(this.L.card, null); const safe = rows.filter((r) => r.safe).length, lost = rows.length - safe, me = rows.find((r) => r.me), still = calm();
    const e = this.screen(`<div class="scr results n${rows.length > 16 ? 24 : rows.length > 9 ? 16 : rows.length > 5 ? 9 : 5}"><div class="rtop"><header class="rhead">${slab(sheet(130 + round, 0.12), 'enamel-g')}<h2>Round ${round}</h2></header><p class="rsum"><span><b class="num">${rows.length}</b> in the tray</span></p></div>
      <div class="tray">${slab(sheet(131, 0.18), 'traybg')}${rows.map((r, i) => `<div class="cell ${r.me ? 'me' : ''}" style="--i:${i}"><div class="hole"></div><div class="veg">${portrait(r.look)}</div><div class="lip"></div><span class="nm">${r.me ? '<em>You</em>' : esc(r.name)}</span></div>`).join('')}</div><div class="heap"></div><p class="verdict"></p></div>`);
    // one press hurries the drop along, a second leaves; presses left over from the round are ignored
    let hurry = 0, wake = () => {}; const born = performance.now(), nap = (ms: number, level = 1) => (hurry >= level ? wait(30) : new Promise<void>((r) => { const t = setTimeout(r, ms); wake = () => { if (hurry >= level) { clearTimeout(t); r(); } }; }));
    this.onSkip = () => { if (performance.now() - born > 1300) { hurry++; wake(); } }; e.addEventListener('pointerdown', () => this.onSkip?.()); e.classList.remove('live');
    await nap(still ? 300 : 1000); if (!e.isConnected) return;
    const cells = [...e.querySelectorAll<HTMLElement>('.cell')], floor = e.getBoundingClientRect().bottom; let gone = 0; const sum = e.querySelector<HTMLElement>('.rsum')!;
    const order = makeRng(round * 31 + rows.length).shuffle(rows.map((_, i) => i).filter((i) => !rows[i].safe)).sort((a, b) => +rows[a].me - +rows[b].me);
    for (const i of order) {
      const c = cells[i], v = c.querySelector<HTMLElement>('.veg')!, box = v.getBoundingClientRect(), dir = i % 2 ? 1 : -1; c.classList.add('lost');
      if (!still) v.animate([{ transform: 'none' }, { transform: `translateY(-38%) rotate(${dir * 14}deg)`, offset: 0.3, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: `translate(${dir * 30}%, ${floor - box.top}px) rotate(${dir * 200}deg)` }], { duration: 820, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'forwards' });
      gone++; if (gone === 1 || i === order[order.length - 1]) this.hooks.sound('out'); await nap(order.length > 8 ? 95 : 150);
    }
    await nap(still ? 0 : 520); if (!e.isConnected) return; for (const [i, r] of rows.entries()) if (r.safe) cells[i].classList.add('kept');
    sum.innerHTML = `<span class="g">${ICON.sprout}<b class="num">${safe}</b> still rooted</span><span class="r"><b class="num">${lost}</b> composted</span>`;
    const v = e.querySelector<HTMLElement>('.verdict')!; if (me) { v.innerHTML = `${slab(torn(57, 7))}<b>${me.safe ? "You're through!" : "You're compost"}</b>`; v.classList.add(me.safe ? 'yes' : 'no'); this.hooks.sound(me.safe ? 'safe' : 'tick'); }
    await nap(1900, 2); this.onSkip = null;
  }

  /** resolves with what the player picked */
  showVictory(winner: string, _look: Look, won: boolean, place: number, stats: Stats): Promise<'again' | 'menu'> {
    this.stats = stats; this.endRound(); this.put(this.L.card, null); if (won) this.hooks.sound('win');
    return new Promise((done) => {
      const pick = (r: 'again' | 'menu') => { this.onBack = null; done(r); };
      const e = this.screen(`<div class="scr victory ${won ? 'won' : ''}"><div class="vtop">${rosette(won ? '1st' : place > 0 ? ordinal(place) : 'Fin')}<div class="vname">${slab(torn(61, 9), won ? 'jam' : 'paper')}<h2>${won ? 'You are Top Crop!' : `<span>${esc(winner)}</span> is Top Crop`}</h2></div></div>
        <div class="ptag tally big"><span class="lift">${slab(tag(66))}<dl>${place > 0 ? `<div><dt>Place</dt><dd>${ordinal(place)}</dd></div>` : ''}<div><dt>Wins</dt><dd>${stats.wins}</dd></div><div><dt>Streak</dt><dd>${stats.streak}</dd></div><div><dt>Best</dt><dd>${stats.best}</dd></div></dl></span></div>
        <div class="soil b"></div><div class="soil f"></div><div class="vbtn"><button class="btn big" data-do="again" data-first>${slab(sheet(67, 0.16), 'enamel-r')}<span>${this.online ? 'Back to the garden' : 'Play again'}</span></button><button class="btn big" data-do="menu">${slab(sheet(68, 0.16), 'enamel-b')}<span>${this.online ? 'Leave' : 'Main menu'}</span></button></div></div>`, () => pick('menu'));
      this.on(e, { again: () => pick('again'), menu: () => pick('menu') }); this.nav.quiet(1200);
    });
  }

  /** Online home and lobby. Called again on every change; only what changed is touched. */
  showOnline(v: OnlineView, on: OnlineHooks) {
    if (v.room && this.L.screen.querySelector(':scope > .reveal.live')) return; // room news while the next round is being announced
    if (!this.fromLobby) { this.fromLobby = true; this.hooks.screen('online'); } this.lobby.show(v, on);
  }
  toast(msg: string) { const e = this.put(this.L.toast, `<div class="slip">${slab(torn(71, 5))}<span>${esc(msg)}</span></div>`); clearTimeout(this.toastT); this.toastT = window.setTimeout(() => e.isConnected && this.put(this.L.toast, null), 2600); }
  clear() { this.onBack = this.onSkip = null; this.put(this.L.screen, null); this.put(this.L.card, null); }
}
