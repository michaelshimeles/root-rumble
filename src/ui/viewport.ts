/**
 * The part of the page people can really see. Phone browsers lay a page out for a window larger than the one they show: address bars,
 * tab bars and the headers of in-app browsers lie on top of it. So the game measures what is left and puts itself in there.
 * It may also run in a frame (gameplane.dev does that). A frame hears nothing about bars or notches, so it asks the page around it.
 */
export interface Box { top: number; right: number; bottom: number; left: number }
/** What the window is made of, so tests can make one up. All in CSS pixels. */
export interface Scene { width: number; height: number; /** visible part of the outer window */ view: { x: number; y: number; w: number; h: number }; /** where our frame lies in the outer window, null when we are not in one */ frame: { x: number; y: number; w: number; h: number } | null; outer: { w: number; h: number }; notch: Box }

/** How far to stay away from each edge of our own window: `hidden` is out of sight, `safe` is what notches and home bars take of the rest. */
export function measure(s: Scene): { hidden: Box; safe: Box } {
  const f = s.frame ?? { x: 0, y: 0, w: s.width, h: s.height }, v = s.view, k = f.w > 0 ? s.width / f.w : 1, px = (n: number) => (n > 1 ? Math.round(n * k) : 0);
  const hidden = { top: px(v.y - f.y), left: px(v.x - f.x), right: px(f.x + f.w - v.x - v.w), bottom: px(f.y + f.h - v.y - v.h) };
  // a notch counts from the edge of the outer window; whatever lies between that edge and us already keeps us clear of it
  const safe = { top: px(s.notch.top - f.y) - hidden.top, left: px(s.notch.left - f.x) - hidden.left, right: px(s.notch.right - (s.outer.w - f.x - f.w)) - hidden.right, bottom: px(s.notch.bottom - (s.outer.h - f.y - f.h)) - hidden.bottom };
  for (const e of ['top', 'left', 'right', 'bottom'] as const) safe[e] = Math.max(0, safe[e]);
  return { hidden, safe };
}

const typing = () => { const a = document.activeElement; return a instanceof HTMLInputElement && a.type === 'text'; };
/** The window whose edges are the edges of the browser's, if it lets us look. */
function around(): Window | null { try { const p = window.parent; return p !== window && p === window.top && p.document && window.frameElement ? p : null; } catch { return null; } }
function notch(w: Window): Box {
  const d = w.document, e = d.createElement('div'); e.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding:${['top', 'right', 'bottom', 'left'].map((x) => `env(safe-area-inset-${x},0px)`).join(' ')}`;
  d.body.append(e); const c = w.getComputedStyle(e), n = (v: string) => parseFloat(v) || 0, b = { top: n(c.paddingTop), right: n(c.paddingRight), bottom: n(c.paddingBottom), left: n(c.paddingLeft) }; e.remove(); return b;
}
function look(): Scene | null {
  const p = around(), w = p ?? window, v = w.visualViewport, r = p ? window.frameElement!.getBoundingClientRect() : null; if (v && v.scale > 1.01) return null; // zoomed in on purpose
  return { width: innerWidth, height: innerHeight, view: v ? { x: v.offsetLeft, y: v.offsetTop, w: v.width, h: v.height } : { x: 0, y: 0, w: w.innerWidth, h: w.innerHeight }, frame: r && { x: r.left, y: r.top, w: r.width, h: r.height }, outer: { w: w.innerWidth, h: w.innerHeight }, notch: notch(w) };
}

/** Keeps `parts` inside the visible window, and tells the styles how big it is (--vh, one percent of its height) and where notches are (--sat and so on). */
export function fitWindow(parts: HTMLElement[], changed: () => void) {
  let was = '';
  const fit = () => {
    if (typing()) return; // the keyboard covers half the screen for a moment; the lobby moves its panel out of the way itself
    const s = look(); if (!s) return; const { hidden: h, safe } = measure(s), height = s.height - h.top - h.bottom, width = s.width - h.left - h.right, now = [height, width, ...Object.values(h), ...Object.values(safe)].join();
    if (now === was || height < 80 || width < 80) return; was = now; const root = document.documentElement.style;
    for (const p of parts) p.style.inset = `${h.top}px ${h.right}px ${h.bottom}px ${h.left}px`;
    root.setProperty('--vh', `${height / 100}px`); root.setProperty('--sat', `${safe.top}px`); root.setProperty('--sar', `${safe.right}px`); root.setProperty('--sab', `${safe.bottom}px`); root.setProperty('--sal', `${safe.left}px`); changed();
  };
  // sizes settle a moment after the event that announces them, above all when a phone is turned
  let t: ReturnType<typeof setTimeout>[] = []; const soon = () => { fit(); t.forEach(clearTimeout); t = [120, 450, 1000].map((ms) => setTimeout(fit, ms)); };
  /** Safari scrolls a page that has nothing to scroll when the keyboard opens or the phone is turned, and leaves it there */
  const settle = () => { if (!typing() && (scrollX || scrollY)) scrollTo(0, 0); soon(); };
  for (const w of [window, around()]) { if (!w) continue; for (const e of ['resize', 'orientationchange', 'pageshow'] as const) w.addEventListener(e, settle); w.visualViewport?.addEventListener('resize', soon); w.visualViewport?.addEventListener('scroll', soon); }
  document.addEventListener('fullscreenchange', settle); document.addEventListener('focusout', () => setTimeout(settle, 60)); soon();
}

// ---------- the whole screen ----------
type Full = HTMLElement & { webkitRequestFullscreen?(): void }; type Doc = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?(): void };
/** The page around us fills the screen, not our frame alone, or its own buttons would be gone. A tap in here counts out there too. */
const doc = () => (around() ?? window).document as Doc;
/** A phone or tablet whose browser can get out of the way. iPhones cannot: there, only an installed app has the screen to itself. */
export const canFill = () => matchMedia('(pointer: coarse)').matches && (filled() || !matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) && !!(doc().fullscreenEnabled || doc().webkitFullscreenEnabled);
export const filled = () => !!(doc().fullscreenElement ?? doc().webkitFullscreenElement);
/** Only works from inside a tap. Being refused is fine, the game plays in a window as well. */
export function fillScreen(on: boolean) {
  if (on === filled()) return; const d = doc(), e = d.documentElement as Full;
  try { if (!on) void (d.exitFullscreen ? d.exitFullscreen().catch(() => {}) : d.webkitExitFullscreen?.()); else if (e.requestFullscreen) void e.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); else e.webkitRequestFullscreen?.(); } catch { /* refused */ }
}
/** Invites and level links skip the menu, and with it the Play button that asks for the whole screen. So the first touch anywhere asks, until it worked once. Whoever leaves after that meant to. */
export function fillOnTouch(want: () => boolean) {
  const d = doc(), events = ['fullscreenchange', 'webkitfullscreenchange'];
  const ask = (e: PointerEvent) => { if (e.pointerType === 'touch' && want() && canFill() && !(e.target as Element).closest?.('[data-do=full]')) fillScreen(true); };
  const done = () => { if (!filled()) return; removeEventListener('pointerup', ask, true); for (const e of events) d.removeEventListener(e, done); };
  addEventListener('pointerup', ask, true); for (const e of events) d.addEventListener(e, done);
}
