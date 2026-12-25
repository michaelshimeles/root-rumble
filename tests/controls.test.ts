/** The view: how it follows the runner, how it comes round in a turn, and what a thumb on the glass does. The page is a stand-in. */
import { PerspectiveCamera, Vector3 } from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FollowCam } from '../src/game/camera';
import { Round } from '../src/game/round';
import { Sharpness } from '../src/game/sharpness';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';

type On = Record<string, ((e: any) => void)[]>;
const DEG = 180 / Math.PI, DT = 1 / 60, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const BUTTONS: Record<string, { left: number; top: number }> = { jump: { left: 700, top: 250 }, dive: { left: 600, top: 290 }, plant: { left: 640, top: 180 } };
class El {
  on: On = {}; dataset: Record<string, string> = {}; style: Record<string, string> = {}; className = ''; innerHTML = ''; offsetWidth = 120; parentElement: El | null = null; classList = { toggle() {}, add() {}, remove() {} };
  addEventListener(t: string, f: (e: any) => void) { (this.on[t] ??= []).push(f); } append() {} requestPointerLock() {}
  getBoundingClientRect() { const b = BUTTONS[this.dataset.act]; return b ? { ...b, right: b.left + 90, bottom: b.top + 90, width: 90, height: 90 } : { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }; }
  querySelector() { return new El(); } querySelectorAll() { return Object.keys(BUTTONS).map((a) => { const e = new El(); e.dataset.act = a; return e; }); }
}
let win: On, clock = 0, Controls: typeof import('../src/game/input').Controls;
beforeAll(async () => {
  vi.stubGlobal('HTMLElement', El); vi.stubGlobal('innerWidth', 844); vi.stubGlobal('innerHeight', 390); vi.stubGlobal('window', globalThis); vi.stubGlobal('matchMedia', () => ({ matches: false })); vi.stubGlobal('performance', { now: () => clock });
  vi.stubGlobal('addEventListener', (t: string, f: (e: any) => void) => { (win[t] ??= []).push(f); }); vi.stubGlobal('document', { body: new El(), head: new El(), hidden: false, activeElement: null, pointerLockElement: null, addEventListener() {}, getElementById: () => null, createElement: () => new El() });
  ({ Controls } = await import('../src/game/input'));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { win = {}; clock = 5000; });

/** Controls with fingers. */
function hands(device: 'touch' | 'keys') {
  const el = new El(), c: any = new Controls(el as any); c.device = device; const fire = (t: string, id: number, x: number, y: number) => { const e = { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, target: c.on ? c.pad.root : el, preventDefault() {} }; for (const f of [...(t === 'pointerdown' ? c.pad.root.on[t] ?? [] : []), ...(win[t] ?? [])]) if (!(t === 'pointerdown' && !c.on && c.pad.root.on[t]?.includes(f))) f(e); };
  return { c, el, down: (id: number, x: number, y: number) => fire('pointerdown', id, x, y), move: (id: number, x: number, y: number) => fire('pointermove', id, x, y), up: (id: number) => fire('pointerup', id, 0, 0), key: (code: string, on = true) => win[on ? 'keydown' : 'keyup'].forEach((f) => f({ code, target: null, repeat: false, preventDefault() {} })), wait: (s: number) => { let i = c.read(DT); for (let t = DT; t < s; t += DT) { clock += DT * 1000; i = c.read(DT); } return i; } };
}
/** Somebody keeps running `deg` to the left of where the view points. When is the view within `near` degrees? */
function round(device: 'touch' | 'keys', deg: number, near: number) {
  const { c } = hands(device); c.enabled = true; c.still = 100; const to = deg / DEG; let jolt = 0, last = 0;
  for (let t = 0; t < 8; t += DT) { let a = wrap(c.yaw - to); if (device === 'keys') a = Math.round(a / (Math.PI / 4)) * (Math.PI / 4); c.pad.x = Math.sin(a); c.pad.y = Math.cos(a); const y = c.yaw; c.read(DT); const v = ((c.yaw - y) / DT) * DEG; jolt = Math.max(jolt, Math.abs(v - last)); last = v; if (Math.abs(wrap(to - c.yaw)) * DEG < near) return { t, jolt }; }
  return { t: Infinity, jolt };
}

describe('the view comes round in a turn', () => {
  it('in good time, on a phone and with keys only', () => { expect(round('touch', 90, 15).t).toBeLessThan(1.8); expect(round('touch', 135, 15).t).toBeLessThan(2.4); expect(round('keys', 90, 25).t).toBeLessThan(1.3); expect(round('keys', 135, 25).t).toBeLessThan(1.9); });
  it('without a jolt', () => { for (const d of ['touch', 'keys'] as const) for (const a of [45, 90, 135]) expect(round(d, a, 15).jolt).toBeLessThan(20); });
  it('but not for a quick step to the side, nor for running at the camera', () => { const { c, key, wait } = hands('keys'); c.enabled = true; wait(1); key('KeyD'); wait(0.25); key('KeyD', false); wait(0.5); expect(Math.abs(c.yaw) * DEG).toBeLessThan(8); c.face(0); key('KeyS'); wait(5); expect(Math.abs(c.yaw) * DEG).toBeLessThan(1); });
  it('nor all the way round for somebody who keeps going sideways', () => { for (const d of ['touch', 'keys'] as const) { const { c } = hands(d); c.enabled = true; c.still = 100; c.pad.x = 1; for (let t = 0; t < 4; t += DT) c.read(DT); expect(Math.abs(c.yaw) * DEG).toBeGreaterThan(70); expect(Math.abs(c.yaw) * DEG).toBeLessThan(135); c.pad.x = 0; c.pad.y = 1; for (let t = 0; t < 0.3; t += DT) c.read(DT); const y = c.yaw; c.pad.x = -1; c.pad.y = 0; for (let t = 0; t < 1; t += DT) c.read(DT); expect(c.yaw).toBeGreaterThan(y + 0.5); } });
  it('never while the runner cannot run', () => { const { c, wait } = hands('touch'); c.enabled = true; c.follow = false; c.pad.x = 1; wait(3); expect(c.yaw).toBeCloseTo(0, 5); });
  it('leaves a mouse player the angle they chose', () => { const { c, key, wait } = hands('keys'); c.enabled = true; (globalThis as any).document.pointerLockElement = c.el; const m = (x: number) => win.mousemove.forEach((f) => f({ movementX: x, movementY: 0 })); m(-100); const y = c.yaw; expect(y).toBeCloseTo(0.26, 5); key('KeyD'); wait(5); expect(c.yaw).toBeCloseTo(y, 5); (globalThis as any).document.pointerLockElement = null; });
  it('swings in behind the runner on request', () => { const { c, key, wait } = hands('keys'); c.enabled = true; c.facing = Math.PI * 0.9; key('KeyQ'); wait(0.45); expect(Math.abs(wrap(c.yaw - c.facing)) * DEG).toBeLessThan(3); });
});

describe('looking with the mouse', () => {
  it('keeps every bit of a hard flick and drops a jump out of nowhere', () => { const { c } = hands('keys'); c.enabled = true; (globalThis as any).document.pointerLockElement = c.el; const m = (x: number) => win.mousemove.forEach((f) => f({ movementX: x, movementY: 0 })); m(5); m(900); expect(c.yaw).toBeCloseTo(-0.013, 4); c.face(0); for (const x of [40, 180, 450, 450, 100]) m(x); expect(c.yaw).toBeCloseTo(-1220 * 0.0026, 4); (globalThis as any).document.pointerLockElement = null; });
});

describe('thumbs', () => {
  it('a finger that only rests on the glass does not hold the view still, one that looks does', () => { const a = hands('touch'); a.c.enabled = true; a.wait(1); a.down(1, 150, 250); a.move(1, 250, 250); a.down(2, 500, 100); a.wait(1.5); expect(Math.abs(a.c.yaw) * DEG).toBeGreaterThan(30); const y = a.c.yaw; a.move(2, 520, 100); a.wait(0.3); expect(a.c.yaw).toBeCloseTo(y - 20 * 0.0085, 1); });
  it('counts a thumb that was in place before the start', () => { const { c, down, move, wait } = hands('touch'); down(1, 150, 250); c.enabled = true; expect(wait(0.1).mz).toBeCloseTo(0, 5); move(1, 150, 180); expect(wait(0.05).mz).toBeLessThan(-0.9); });
  it('does not count one that has left, or lies on the right', () => { const { c, down, move, up, wait } = hands('touch'); down(1, 150, 250); up(1); down(2, 600, 100); c.enabled = true; move(1, 150, 180); move(2, 600, 40); expect(wait(0.1).mz).toBeCloseTo(0, 5); });
  it('reaches full speed from the very edge of the screen', () => { const { c, down, move, wait } = hands('touch'); c.enabled = true; down(1, 20, 250); move(1, 4, 250); const i = wait(DT); expect(Math.hypot(i.mx, i.mz)).toBeGreaterThan(0.9); }); // 0.3 without allowing for the edge
  it('holds a flutter through a slip off the rim, and still rolls onto the next button', () => { const { c, down, move, wait } = hands('touch'); c.enabled = true; down(1, 745, 295); move(1, 697, 312); expect(wait(0.2)).toMatchObject({ jump: true, dive: false }); move(1, 645, 335); expect(wait(0.2)).toMatchObject({ jump: false, dive: true }); });
  it('looks around with a thumb that keeps hold of jump', () => { const { c, down, move, wait } = hands('touch'); c.enabled = true; down(1, 745, 295); move(1, 745, 150); move(1, 700, 120); expect(c.yaw).toBeGreaterThan(0.2); expect(wait(0.1).jump).toBe(true); });
  it('has nothing left to press once the runner is out, and looks around everywhere', () => { const { c, down, move, wait } = hands('touch'); c.enabled = true; c.watching(true); down(1, 100, 250); move(1, 60, 250); expect(c.yaw).toBeCloseTo(40 * 0.0085, 5); down(2, 745, 295); expect(wait(0.1)).toMatchObject({ mx: 0, jump: false }); });
});

describe('the camera behind the runner', () => {
  /** run along `path(t)` and note where the runner is on the screen */
  const film = (path: (t: number, v: Vector3) => void, secs: number, speed = 8) => { const cam = new PerspectiveCamera(62, 16 / 9, 0.1, 600), f = new FollowCam(cam), p = new Vector3(), q = new Vector3(), out: { x: number; fov: number }[] = []; for (let t = 0; t < secs; t += DT) { path(t, p); f.update(p, 0, 0.42, null, DT, speed); cam.updateMatrixWorld(true); q.copy(p).setY(p.y + 1).project(cam); out.push({ x: q.x / 2, fov: cam.fov }); } return out; };
  it('keeps the runner in the middle through a sharp turn', () => { const xs = film((t, v) => { if (t < 2) v.set(0, 0, -8 * t); else v.set(8 * (t - 2), 0, -16); }, 5).map((o) => Math.abs(o.x)); expect(Math.max(...xs)).toBeLessThan(0.025); expect(xs.at(-1)).toBeLessThan(0.004); });
  it('steps back on an upright phone', () => { const far = (aspect: number) => { const f = new FollowCam(new PerspectiveCamera(62, aspect, 0.1, 600)); for (let i = 0; i < 60; i++) f.update(new Vector3(), 0, 0.42, null, DT); return f.cam.position.distanceTo(f.focus); }; expect(far(0.46)).toBeGreaterThan(far(2) * 1.2); });
  it('does not zoom for a jump', () => { const fs = film((t, v) => v.set(0, Math.max(0, 11.5 * (t % 0.8) - 15 * (t % 0.8) ** 2), -8 * t), 3).slice(90).map((o) => o.fov); expect(Math.max(...fs) - Math.min(...fs)).toBeLessThan(0.1); });
});

describe('the camera and the floor', () => {
  it.each(['salad', 'whack'])('%s: looking up from the arena floor never puts the camera under it', async (id) => {
    Level.headless = true; const def = (await loadLevels()).find((l) => l.id === id)!, R = new Round(def, Array.from({ length: 4 }, (_, i) => ({ id: i, name: 'b' + i, isBot: false, skill: 1 })), 1, 3); R.start(); for (let i = 0; i < 60; i++) R.step();
    const me = R.chars.find((c) => c.active && c.grounded)!, f = new FollowCam(new PerspectiveCamera(62, 16 / 9, 0.1, 600)); let low = Infinity; for (let i = 0; i < 24; i++) { f.snap(); f.update(me.pos, (i / 24) * Math.PI * 2, -0.25, R.level.world, DT); low = Math.min(low, f.cam.position.y - me.pos.y); } expect(low).toBeGreaterThan(0);
  });
});

describe('sharpness', () => {
  /** play for a while on a machine that needs ms(scale) per frame */
  const play = (s: Sharpness, ms: (scale: number, i: number) => number, secs = 120) => { let changes = 0; for (let t = 0, i = 0; t < secs; i++) { const f = ms(s.scale, i) / 1000; t += f; if (s.frame(f)) changes++; } return changes; };
  it('leaves a machine alone that keeps up', () => { for (const ms of [8.3, 16.7]) expect(play(new Sharpness(), () => ms)).toBe(0); });
  it('notices a screen that misses every other beat', () => { const s = new Sharpness(); play(s, (k, i) => (25 * k * k <= 16.7 ? 16.7 : i % 2 ? 33.3 : 16.7)); expect(s.scale).toBeLessThan(0.9); expect(s.scale).toBeGreaterThan(0.7); });
  it('settles instead of going up and down', () => { expect(play(new Sharpness(), (k) => (24 * k * k <= 16.7 ? 16.7 : 33.3), 300)).toBeLessThanOrEqual(3); });
  it('gives the pixels back where fewer do not help, and remembers', () => { let gaveUp = 0; const s = new Sharpness(() => gaveUp++); play(s, () => 33.3); expect(s.scale).toBe(1); expect(gaveUp).toBe(1); s.round(); expect(play(s, () => 33.3)).toBe(0); });
  it('tries one step up in the next round', () => { const s = new Sharpness(); play(s, (k) => 30 * k * k); const was = s.scale; expect(was).toBeLessThan(0.9); expect(s.round()).toBe(true); expect(s.scale).toBeCloseTo(was + 0.12, 5); });
});
