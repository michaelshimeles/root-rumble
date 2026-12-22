import type { Input } from '../physics/character';
import { PAL } from '../art/palette';
import { clamp, damp } from '../core/rng';

type Act = 'jump' | 'dive' | 'plant';
// no Ctrl here on purpose: Ctrl+W closes the tab
const KEYS: Record<Act, string[]> = { jump: ['Space'], dive: ['KeyE', 'KeyF'], plant: ['ShiftLeft', 'ShiftRight'] };
const PAD: Record<Act, number[]> = { jump: [0], dive: [2, 1], plant: [7, 5, 6] };
const ACTS = ['jump', 'dive', 'plant'] as const;
/** a tap counts for at least this long, so one that starts and ends between two frames is never lost */
const TAP = 0.034, PITCH = 0.42;
const editable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Keyboard + mouse, gamepad and touch, merged. */
export class Controls {
  yaw = 0; pitch = PITCH; sensitivity = 1; invertY = false;
  /** swing the camera in behind the runner once the player has left it alone for a while */
  autoAlign = true;
  /** the d-pad picks emotes online */
  dpadBusy = false;
  /** what the player used last */
  device: 'keys' | 'pad' | 'touch' = 'keys';
  private on = false; private away = false; private keys = new Set<string>(); private stale = new Set<string>(); private padWait = false;
  private mouse = 0; private drag = false; private skipMove = false; private hadLock = false; private retry = 0; private lastTouch = -1e9;
  private tap: Record<Act, number> = { jump: 0, dive: 0, plant: 0 }; private still = 0; private pad: TouchPad;

  constructor(private el: HTMLElement) {
    this.pad = new TouchPad(el.parentElement ?? document.body, { look: (x, y) => this.look(x * 0.0052, y * 0.0044), press: (a) => { this.tap[a] = TAP; } });
    if (matchMedia('(hover: none) and (pointer: coarse)').matches) this.use('touch');
    addEventListener('keydown', (e) => {
      if (editable(e.target)) return; this.away = false; this.use('keys');
      if (this.on) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
        if (!e.repeat) for (const a of ACTS) if (KEYS[a].includes(e.code)) this.tap[a] = TAP;
      }
      if (!e.repeat) this.stale.delete(e.code); this.keys.add(e.code);
    });
    // macOS swallows the keyup of anything held together with Cmd
    addEventListener('keyup', (e) => { if (e.code.startsWith('Meta') || e.code.startsWith('OS')) this.keys.clear(); this.keys.delete(e.code); this.stale.delete(e.code); });
    addEventListener('blur', () => { this.away = true; this.release(); }); addEventListener('focus', () => { this.away = false; });
    addEventListener('pagehide', () => this.release()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });

    el.addEventListener('mousedown', (e) => this.mouseDown(e)); el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mouseup', (e) => { this.mouse &= ~(1 << e.button); this.drag = false; });
    addEventListener('mousemove', (e) => {
      if (!this.on || !(this.locked || this.drag)) return; if (this.skipMove) { this.skipMove = false; return; }
      const x = e.movementX, y = e.movementY; if (Math.abs(x) > 400 || Math.abs(y) > 400) return; // browsers report a bogus jump now and then
      if (x || y) this.look(x * 0.0026, y * 0.0022);
    });
    document.addEventListener('pointerlockchange', () => { this.skipMove = true; if (this.locked) { this.hadLock = true; clearTimeout(this.retry); this.retry = 0; } else { this.mouse = 0; this.drag = false; } });
    // after Esc browsers refuse a new lock for about a second; try once more then
    document.addEventListener('pointerlockerror', () => { if (this.retry || !this.hadLock) return; this.retry = window.setTimeout(() => { if (this.on && !this.away && this.device === 'keys') this.lock(); }, 1400); });

    addEventListener('pointerdown', (e) => {
      this.away = false; if (e.pointerType !== 'touch') return; this.lastTouch = performance.now(); const was = this.device; this.use('touch');
      if (this.on && was !== 'touch' && e.target === el) this.pad.down(e); // the touch that revealed the pad already steers
    });
    this.pad.root.addEventListener('mousedown', (e) => { if (performance.now() - this.lastTouch < 1200) return; this.use('keys'); this.mouseDown(e); });
  }

  /** Off = the player has no body right now (menus, pause, reveal). */
  get enabled() { return this.on; }
  set enabled(on: boolean) {
    if (on === this.on) return; this.on = on;
    if (on) {
      (document.activeElement as HTMLElement | null)?.blur?.(); // or Space would press the last menu button
      // a button still down from the menu must be let go before it counts; running keys may carry over
      for (const a of ACTS) for (const k of KEYS[a]) if (this.keys.has(k)) this.stale.add(k);
      this.padWait = true; this.still = 0; if (this.hadLock && this.device === 'keys') { this.retry = 0; this.lock(); }
    } else { this.mouse = 0; this.drag = false; this.tap.jump = this.tap.dive = this.tap.plant = 0; clearTimeout(this.retry); this.retry = 0; }
    this.pad.show(on && this.device === 'touch');
  }
  look(dx: number, dy: number) {
    this.still = 0; this.yaw -= dx * this.sensitivity; this.pitch = clamp(this.pitch + dy * this.sensitivity * (this.invertY ? -1 : 1), -0.25, 1.3);
  }
  /** camera-relative -> world */
  read(dt: number): Input {
    if (!this.on || this.away) return { mx: 0, mz: 0, jump: false, dive: false, plant: false };
    const k = (c: string) => this.keys.has(c), out: Record<Act, boolean> = { jump: false, dive: false, plant: false };
    let x = +(k('KeyD') || k('ArrowRight')) - +(k('KeyA') || k('ArrowLeft')), y = +(k('KeyW') || k('ArrowUp')) - +(k('KeyS') || k('ArrowDown'));
    for (const a of ACTS) out[a] = KEYS[a].some((c) => k(c) && !this.stale.has(c)) || this.pad.held(a) || this.tap[a] > 0;
    if (this.mouse & 1) out.dive = true; if (this.mouse & 4) out.plant = true;
    x += this.pad.x; y += this.pad.y;

    const g = this.gamepad();
    if (g) {
      const [lx, ly] = stick(g.axes[0], g.axes[1]), [rx, ry] = stick(g.axes[2], g.axes[3]), b = (i: number) => !!g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.35);
      x += lx; y += -ly; if (!this.dpadBusy) { x += +b(15) - +b(14); y += +b(12) - +b(13); } const r = Math.hypot(rx, ry); if (r > 0) this.look(rx * r * 3.4 * dt, ry * r * 2.3 * dt);
      const any = ACTS.some((a) => PAD[a].some(b)); if (!any) this.padWait = false; if (!this.padWait) for (const a of ACTS) if (PAD[a].some(b)) out[a] = true;
      if (any || lx || ly || r) this.use('pad');
    }
    for (const a of ACTS) this.tap[a] = Math.max(0, this.tap[a] - dt);

    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    this.align(x, y, dt);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return { mx: x * c - y * s, mz: -x * s - y * c, ...out };
  }

  /** Turn toward where the runner is heading. Mouse players look for themselves, so it waits longest and turns slowest for them. */
  private align(x: number, y: number, dt: number) {
    const keys = this.device === 'keys', wait = keys ? 2.2 : 0.9; this.still += dt;
    const l = Math.hypot(x, y); if (!this.autoAlign || this.still < wait || l < 0.3 || this.pad.looking) return;
    const side = Math.atan2(x, y); if (Math.abs(side) > 2.4) return; // running at the camera: leave it
    const ease = clamp((this.still - wait) / 1.2, 0, 1); this.yaw -= Math.sin(clamp(side, -Math.PI / 2, Math.PI / 2)) * l * (keys ? 0.55 : 0.95) * ease * dt;
    if (!keys) this.pitch = damp(this.pitch, PITCH, 0.5 * ease, dt);
  }
  private get locked() { return document.pointerLockElement === this.el; }
  private use(d: 'keys' | 'pad' | 'touch') { if (d === this.device) return; this.device = d; this.pad.show(this.on && d === 'touch'); }
  private release() { this.keys.clear(); this.stale.clear(); this.mouse = 0; this.drag = false; this.tap.jump = this.tap.dive = this.tap.plant = 0; this.pad.release(); }
  private mouseDown(e: MouseEvent) {
    if (!this.on || performance.now() - this.lastTouch < 1200) return; // ignore the fake mouse events that follow a touch
    this.use('keys');
    if (e.button === 2) this.tap.plant = TAP; else if (e.button === 0 && this.locked) this.tap.dive = TAP;
    if (this.locked || e.button === 2) this.mouse |= 1 << e.button;
    if (!this.locked) { this.drag = true; clearTimeout(this.retry); this.retry = 0; this.lock(); } // this click only grabs the mouse, it does not dive
  }
  private lock() { if (this.locked || !this.el.requestPointerLock) return; try { (this.el.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* dragging still looks around */ } }
  /** the pad being used, if several are plugged in */
  private gamepad(): Gamepad | null {
    let first: Gamepad | null = null;
    for (const g of navigator.getGamepads?.() ?? []) { if (!g?.connected) continue; first ??= g; if (g.buttons.some((b) => b.pressed) || g.axes.slice(0, 4).some((a) => Math.abs(a) > 0.3)) return g; }
    return first;
  }
}
/** Round dead zone, rescaled so motion starts from zero at its edge and reaches 1 a little before the rim. */
function stick(x = 0, y = 0): [number, number] { const l = Math.hypot(x, y); if (l < 0.16) return [0, 0]; const k = Math.min(1, (l - 0.16) / 0.78) / l; return [x * k, y * k]; }

// ---------- touch ----------
type Finger = { id: number; kind: 'stick' | 'look' | 'act'; act?: Act; x: number; y: number };
interface TouchHooks { look(dx: number, dy: number): void; press(a: Act): void }

const svg = (d: string) => `<svg viewBox="0 0 48 48" aria-hidden="true">${d}</svg>`;
const ICON: Record<Act, string> = {
  // leaf-copter, a carrot going in head first, a sprout with its roots down
  jump: svg('<path d="M24 41V22" class="tp-s"/><path d="M24 24C23 13 13 8 4 10c2 10 11 15 20 14Z"/><path d="M24 24c1-11 11-16 20-14-2 10-11 15-20 14Z"/><path d="m15 40 9-9 9 9" class="tp-s"/>'),
  dive: svg('<g transform="rotate(-48 24 24)"><path d="M24 46c-7-9-10-19-9-28q9-6 18 0c1 9-2 19-9 28Z"/><path d="m24 14-7-10M24 14V1m0 13 7-10" class="tp-s"/><path d="M17 25h6m3 7h5" class="tp-c"/></g>'),
  plant: svg('<path d="M24 22V10" class="tp-s"/><path d="M24 14C22 6 14 3 8 5c1 7 9 11 16 9Z"/><path d="M24 14c2-8 10-11 16-9-1 7-9 11-16 9Z"/><path d="M5 24h38M24 24v20m-9-20c0 8-3 10-6 15m24-15c0 8 3 10 6 15" class="tp-s"/>'),
};
const CSS = `
.rr-touch{position:absolute;inset:0;display:none;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;
--b:clamp(54px,17vmin,88px);--r:max(18px,env(safe-area-inset-right));--l:max(18px,env(safe-area-inset-left));--d:max(18px,calc(env(safe-area-inset-bottom) + 6px))}
.rr-touch.tp-on{display:block}
.rr-touch>.tp-b,.rr-touch>.tp-ring{position:absolute;box-sizing:border-box;border-radius:50%}
.rr-touch .tp-b{width:var(--w);height:var(--w);background:var(--f);border:3px solid ${PAL.ink};box-shadow:3px 5px 0 rgba(43,33,24,.36);transition:transform .16s cubic-bezier(.3,1.7,.5,1),filter .16s;display:grid;place-items:center;color:${PAL.cream}}
.rr-touch .tp-b::before{content:"";position:absolute;inset:5%;border:2px solid var(--rim,${PAL.cream});border-radius:50%;opacity:.9}
.rr-touch .tp-b::after{content:"";position:absolute;left:17%;top:11%;width:32%;height:17%;border-radius:50%;background:#fff;opacity:.26;transform:rotate(-32deg)}
.rr-touch .tp-b svg{width:54%;height:54%;margin-top:-15%;fill:currentColor}.rr-touch .tp-s{fill:none;stroke:currentColor;stroke-width:4;stroke-linecap:round;stroke-linejoin:round}.rr-touch .tp-c{fill:none;stroke:var(--f);stroke-width:2.6;stroke-linecap:round}
.rr-touch .tp-b b{position:absolute;bottom:13%;font:400 calc(var(--w)*.165)/1 Rootcut,"American Typewriter",Rockwell,"Roboto Slab",Georgia,serif}
.rr-touch .tp-b.tp-on{transform:translate(2px,4px) scale(.93);filter:brightness(1.14);box-shadow:1px 1px 0 rgba(43,33,24,.36);transition-duration:.04s}
.rr-touch .tp-jump{--w:calc(var(--b)*1.5);--f:${PAL.moss};right:var(--r);bottom:var(--d)}
.rr-touch .tp-dive{--w:calc(var(--b)*1.08);--f:${PAL.tomato};right:calc(var(--r) + var(--b)*1.62);bottom:var(--d)}
.rr-touch .tp-plant{--w:calc(var(--b)*1.08);--f:${PAL.bark};--rim:${PAL.butter};right:calc(var(--r) + var(--b)*.92);bottom:calc(var(--d) + var(--b)*1.42)}
.rr-touch .tp-ring{width:calc(var(--b)*1.9);height:calc(var(--b)*1.9);left:calc(var(--l) + var(--b)*1.05);bottom:calc(var(--d) + var(--b)*1.05);margin:calc(var(--b)*-.95);border:3px solid ${PAL.ink};background:radial-gradient(circle,rgba(255,241,208,.2) 57%,${PAL.oak} 58% 92%,${PAL.bark} 93%);box-shadow:2px 4px 0 rgba(43,33,24,.3);opacity:.5;transition:opacity .25s;pointer-events:none}
.rr-touch .tp-ring.tp-on{opacity:.95;transition-duration:.05s}
.rr-touch .tp-knob{position:absolute;left:50%;top:50%;width:47%;height:47%;margin:-23.5%;box-sizing:border-box;border-radius:50%;border:3px solid ${PAL.ink};background:${PAL.radish};box-shadow:1px 3px 0 rgba(43,33,24,.4)}
.rr-touch .tp-knob::before{content:"";position:absolute;inset:26%;border-radius:0 100% 0 100%;background:${PAL.sprout};border:2px solid ${PAL.ink}}
.rr-touch .tp-knob::after{content:"";position:absolute;left:15%;top:11%;width:30%;height:16%;border-radius:50%;background:#fff;opacity:.45;transform:rotate(-32deg)}
@media (max-aspect-ratio:4/5){.rr-touch{--d:max(84px,calc(env(safe-area-inset-bottom) + 72px))}} /* clear of the plant gauge */
@media (prefers-reduced-motion:reduce){.rr-touch *{transition:none!important}}`;

/** On-screen controls: a stick that appears under the left thumb, drag anywhere else to look, and three enamel buttons. One finger each. */
class TouchPad {
  root = document.createElement('div');
  /** stick, -1..1, y up */
  x = 0; y = 0;
  private ring: HTMLElement; private knob: HTMLElement; private btn = {} as Record<Act, HTMLElement>;
  private fingers = new Map<number, Finger>(); private baseX = 0; private baseY = 0; private shown = false;

  constructor(host: HTMLElement, private hooks: TouchHooks) {
    if (!document.getElementById('rr-touch-css')) { const s = document.createElement('style'); s.id = 'rr-touch-css'; s.textContent = CSS; document.head.append(s); }
    this.root.className = 'rr-touch'; this.root.innerHTML = `<div class="tp-ring"><div class="tp-knob"></div></div>${(['plant', 'dive', 'jump'] as const).map((a) => `<div class="tp-b tp-${a}" data-act="${a}" role="button" aria-label="${a[0].toUpperCase() + a.slice(1)}">${ICON[a]}<b>${a[0].toUpperCase() + a.slice(1)}</b></div>`).join('')}`;
    this.ring = this.root.querySelector('.tp-ring')!; this.knob = this.root.querySelector('.tp-knob')!; this.root.querySelectorAll<HTMLElement>('[data-act]').forEach((e) => { this.btn[e.dataset.act as Act] = e; }); host.append(this.root);
    this.root.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') this.down(e); }); this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS still zooms and selects on touchstart whatever touch-action says
    this.root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    addEventListener('pointermove', (e) => this.move(e)); for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, (e) => this.up(e.pointerId));
  }
  get looking() { for (const f of this.fingers.values()) if (f.kind === 'look') return true; return false; }
  held(a: Act) { for (const f of this.fingers.values()) if (f.act === a) return true; return false; }
  show(on: boolean) { if (on === this.shown) return; this.shown = on; this.root.classList.toggle('tp-on', on); if (!on) this.release(); }
  release() { this.fingers.clear(); this.x = this.y = 0; this.paint(); }

  down(e: PointerEvent) {
    e.preventDefault(); const act = this.under(e.clientX, e.clientY), left = e.clientX < innerWidth * 0.44, stick = [...this.fingers.values()].some((f) => f.kind === 'stick');
    const f: Finger = { id: e.pointerId, kind: act ? 'act' : left && !stick ? 'stick' : 'look', x: e.clientX, y: e.clientY }; if (act) { f.act = act; this.hooks.press(act); }
    this.fingers.set(e.pointerId, f); if (f.kind === 'stick') { this.baseX = f.x; this.baseY = f.y; this.x = this.y = 0; } this.paint();
  }
  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
    if (f.kind === 'look') this.hooks.look(dx, dy);
    else if (f.kind === 'act') { const a = this.under(f.x, f.y); if (a && a !== f.act) { f.act = a; this.hooks.press(a); this.paint(); } } // thumb rolls from one button to the next
    else {
      const R = this.radius(); let sx = f.x - this.baseX, sy = f.y - this.baseY, l = Math.hypot(sx, sy);
      if (l > R * 1.05) { const k = (l - R * 1.05) / l; this.baseX += sx * k; this.baseY += sy * k; sx -= sx * k; sy -= sy * k; l = R * 1.05; } // the ring trails along, so reversing is always one short flick
      const v = l < R * 0.14 ? 0 : Math.min(1, (l - R * 0.14) / (R * 0.72)); this.x = l ? (sx / l) * v : 0; this.y = l ? (-sy / l) * v : 0; this.paint();
    }
  }
  private up(id: number) { const f = this.fingers.get(id); if (!f) return; this.fingers.delete(id); if (f.kind === 'stick') this.x = this.y = 0; this.paint(); }
  private radius() { return (this.ring.offsetWidth || 120) * 0.42; }
  /** Buttons are round and a little generous; the nearest one wins where they overlap. */
  private under(x: number, y: number): Act | undefined {
    if (!this.shown) return; let best: Act | undefined, bd = 1.16;
    for (const a of ['jump', 'dive', 'plant'] as const) { const r = this.btn[a].getBoundingClientRect(), d = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) / (r.width / 2 || 1); if (d < bd) { bd = d; best = a; } }
    return best;
  }
  private paint() {
    const f = [...this.fingers.values()].find((q) => q.kind === 'stick'), s = this.ring.style; this.ring.classList.toggle('tp-on', !!f);
    if (f) { const b = this.root.getBoundingClientRect(); s.left = `${this.baseX - b.left}px`; s.top = `${this.baseY - b.top}px`; s.bottom = 'auto'; } else s.left = s.top = s.bottom = '';
    const R = this.radius(); this.knob.style.transform = f ? `translate(${this.x * R}px,${-this.y * R}px)` : '';
    for (const a of ['jump', 'dive', 'plant'] as const) this.btn[a].classList.toggle('tp-on', this.held(a));
  }
}
