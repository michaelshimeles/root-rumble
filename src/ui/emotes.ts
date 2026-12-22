import { PAL as P } from '../art/palette';
import { EMOTES } from '../net/protocol';
import { sheet, slab, uri } from './art';

const st = `stroke="${P.ink}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"`;
const wrap = (b: string) => `<svg class="emi" viewBox="0 0 48 48" width="96" height="96" aria-hidden="true"><g ${st}>${b}</g></svg>`;
const G = 'M32 39L59 39L59 10L46 1L30 -1L13 3L1 19L0 52L12 68L31 73L49 68L57 53L39 46L35 55L28 57L20 50L20 22L27 15L40 18L40 25L32 25Z';
const tear = (x: number, y: number, a: number) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 -6C5 0 5 6 0 6C-5 6 -5 0 0 -6Z" fill="${P.sky}" stroke-width="2.4"/>`;
/** a gardening glove, a tomato, an onion, a chilli-hot beet, a heart-shaped radish and a show ribbon */
const ART: Record<(typeof EMOTES)[number], string> = {
  hello: `<g transform="rotate(12 24 28)"><path d="M13 39L5 27C2 22 8 18 12 22L15 26V12C15 7 22 7 22 12V8C22 3 29 3 29 8V11C29 7 35.5 7 35.5 12V16C35.5 12 41.5 12 41.5 17V29C41.5 34 39 37 38 39Z" fill="${P.mustard}"/><path d="M22 12V22M29 11V22M35.5 15V23" fill="none" stroke-width="2.6"/><path d="M11 38H40V46H11Z" fill="${P.moss}"/></g><path d="M4 14Q5 8 10 5M45 6Q47 9 46.5 13" fill="none"/>`,
  laugh: `<path d="M24 9C40 5 46 17 44 28C42 40 34 45 24 45C14 45 6 40 4 28C2 17 8 5 24 9Z" fill="${P.tomato}"/><path d="M24 11C17 14 12 11 11 8C16 5 20 6 22 7L21 2H27L26 7C28 6 32 5 37 8C36 11 31 14 24 11Z" fill="${P.leaf}"/><path d="M11 19L17 22L11 25M37 19L31 22L37 25" fill="none"/><path d="M13 29H35C35 37 30 41 24 41C18 41 13 37 13 29Z" fill="${P.jam}"/><path d="M18 39Q24 33 30 39Q24 43 18 39Z" fill="${P.radish}" stroke="none"/>${tear(4, 27, 28)}${tear(44, 27, -28)}`,
  cry: `<path d="M24 3C26 10 29 12 34 15C43 20 45 27 43 34C40 43 33 45 24 45C15 45 8 43 5 34C3 27 5 20 14 15C19 12 22 10 24 3Z" fill="${P.turnip}"/><path d="M24 6C17 14 13 19 12 27M24 6C31 14 35 19 36 27" fill="none" stroke="${P.plum}" stroke-width="2"/><path d="M11 27H19V44Q14 47 9 41Z" fill="${P.sky}" stroke-width="2.4"/><path d="M37 27H29V44Q34 47 39 41Z" fill="${P.sky}" stroke-width="2.4"/><path d="M9 24Q14 29 20 25M39 24Q34 29 28 25" fill="none"/><path d="M20.5 38Q24 32 27.5 38Z" fill="${P.jam}"/>`,
  angry: `<path d="M24 11C36 6 44 14 43 26C42 38 32 42 24 46C16 42 6 38 5 26C4 14 12 6 24 11Z" fill="${P.beet}"/><path d="M24 12C19 9 19 4 21 1C24 3 25 7 24 12C25 6 29 3 34 4C34 9 30 12 24 12Z" fill="${P.leaf}"/><path d="M10 18L20 24M38 18L28 24" fill="none" stroke-width="4.4"/><circle cx="16" cy="27" r="2.6" fill="${P.ink}" stroke-width="1"/><circle cx="32" cy="27" r="2.6" fill="${P.ink}" stroke-width="1"/><path d="M14 33H34V40H14Z" fill="#fff" stroke-width="2.8"/><path d="M19 33V40M24 33V40M29 33V40" stroke-width="2"/><path d="M5 11C0 9 2 3 7 5M43 11C48 9 46 3 41 5" fill="#fff" stroke-width="2.6"/>`,
  love: `<path d="M24 46C8 34 3 26 5 18C7 9 18 8 24 17C30 8 41 9 43 18C45 26 40 34 24 46Z" fill="${P.radish}"/><path d="M24 18C18 14 17 7 19 2C24 5 25 11 24 18C24 11 28 5 34 4C35 10 31 16 24 18Z" fill="${P.leaf}"/><path d="M10 21Q10 17 14 16" fill="none" stroke="#fff" stroke-width="3.6"/><path d="M19 33Q24 38 29 33" fill="none"/><circle cx="17" cy="27" r="1.9" fill="${P.ink}" stroke-width="1"/><circle cx="31" cy="27" r="1.9" fill="${P.ink}" stroke-width="1"/>`,
  gg: `<path d="M14 30L8 47L17 43L22 47L25 33Z" fill="${P.beet}"/><path d="M34 30L40 47L31 43L26 47L23 33Z" fill="${P.tomato}"/><path d="M24 1L30 4L37 4L40 10L46 14L44 21L46 28L40 32L36 37L30 36L24 39L18 36L12 37L8 32L2 28L4 21L2 14L8 10L11 4L18 4Z" fill="${P.mustard}"/><circle cx="24" cy="20" r="14.5" fill="${P.cream}" stroke-width="2.4"/><g fill="${P.jam}" stroke="none"><path transform="translate(12.5 26) scale(.178 -.178)" d="${G}"/><path transform="translate(24.8 26) scale(.178 -.178)" d="${G}"/></g>`,
};
const NAMES: Record<(typeof EMOTES)[number], string> = { hello: 'Hello', laugh: 'Laugh', cry: 'Cry', angry: 'Angry', love: 'Love', gg: 'Good game' };
/** inline SVG for emote n, in the order of EMOTES */
export const emoteArt = (n: number) => wrap(ART[EMOTES[n]] ?? ART.hello);
/** the same picture as a `data:` address, for an <img> or a canvas */
export const emoteSrc = (n: number) => uri(emoteArt(n)).slice(5, -2);

/** The server passes one emote every 0.9 s; asking faster would only look broken. */
const REST = 950;
export interface EmoteHooks { send(n: number): void; tick(): void }
/** Round button by the pause button with a tray of six. Keys 1 to 6 send at once; on a pad: up opens, left and right choose, up sends, down closes. */
export class EmotePicker {
  private el: HTMLElement | null = null; private open = false; private at = 0; private sent = -1e9; private timer = 0;
  constructor(private h: EmoteHooks) {}
  html() { return `<div class="emo"><button class="round" data-do="emotes" tabindex="-1" aria-label="Emotes" aria-expanded="false">${emoteArt(1)}</button><div class="emt" inert>${slab(sheet(49, 0.14), 'wood')}${EMOTES.map((e, i) => `<button data-do="emote" data-n="${i}" tabindex="-1" aria-label="${NAMES[e]}">${emoteArt(i)}<kbd>${i + 1}</kbd></button>`).join('')}</div></div>`; }
  mount(root: HTMLElement) { this.el = root.querySelector('.emo'); this.open = false; clearTimeout(this.timer); }
  unmount() { this.el = null; this.open = false; clearTimeout(this.timer); }
  toggle(on = !this.open) {
    const e = this.el; if (!e) return; this.open = on; e.classList.toggle('open', on); (e.querySelector('.emt') as HTMLElement).inert = !on; e.querySelector('.round')!.setAttribute('aria-expanded', String(on)); this.mark(false); clearTimeout(this.timer); if (on) this.stay();
  }
  private stay() { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.toggle(false), 4000); }
  private mark(on: boolean) { this.el?.querySelectorAll('.emt button').forEach((b, i) => b.classList.toggle('sel', on && i === this.at)); }
  send(n: number) {
    const e = this.el, t = performance.now(); if (!e || t - this.sent < REST) return; this.sent = t; this.at = n; this.h.send(n); this.toggle(false);
    e.querySelector('.emp')?.remove(); const p = document.createElement('span'); p.className = 'emp'; p.innerHTML = emoteArt(n); e.append(p); e.classList.add('rest'); window.setTimeout(() => { p.remove(); e.classList.remove('rest'); }, REST);
  }
  /** true if the press was for the picker */
  dpad(d: 'left' | 'right' | 'up' | 'down'): boolean {
    if (!this.el) return false; if (!this.open) { if (d !== 'up') return false; this.toggle(true); this.mark(true); this.h.tick(); return true; }
    if (d === 'up') this.send(this.at); else if (d === 'down') this.toggle(false); else { this.at = (this.at + (d === 'right' ? 1 : EMOTES.length - 1)) % EMOTES.length; this.mark(true); this.stay(); this.h.tick(); } return true;
  }
}

/** Connection quality from the round trip, with a little slack so it does not flicker on the line between two. */
export type Signal = 'good' | 'okay' | 'poor';
export function signal(rtt: number, was: Signal): Signal { const a = was === 'good' ? 130 : 110, b = was === 'poor' ? 210 : 240; return rtt < a ? 'good' : rtt < b ? 'okay' : 'poor'; }
export const SIGNAL: Record<Signal, string> = { good: 'Good connection', okay: 'Okay connection', poor: 'Poor connection' };
/** fresh, nibbled, wilted */
export const leaf = () => `<svg class="leaf" viewBox="0 0 40 40" aria-hidden="true"><g ${st}><path d="M20 38C20 32 20 28 20 24" fill="none" stroke-width="4"/><g class="lf"><path class="lb" d="M20 30C6 28 3 16 9 4C22 5 33 14 20 30Z"/><path d="M19 27C17 20 15 15 12 10" fill="none" stroke-width="2.4"/></g></g></svg>`;
