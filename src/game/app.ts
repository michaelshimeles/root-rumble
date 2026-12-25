import { ACESFilmicToneMapping, Group, type Mesh, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { AudioEngine } from '../audio/audio';
import { BotBrain } from '../bots/brain';
import { clamp, lerp, makeRng, smooth, wrapAngle } from '../core/rng';
import { Environment, menuStage } from '../env/environment';
import { Fx } from '../fx/fx';
import { loadLevels } from '../levels';
import type { LevelDef } from '../levels/types';
import { noInput, type Character } from '../physics/character';
import { fitWindow } from '../ui/viewport';
import { displayName, streamer, UI, wait, type Settings, type Stats } from '../ui/ui';
import { detail, setDetail } from '../kit/lod';
import { BOT_NAMES, defaultLook, FACES, HATS, randomLook, TOPS, VEGGIES, type Look } from '../view/looks';
import { RootlingView } from '../view/rootling';
import { FollowCam, spring } from './camera';
import { NetMatch } from '../net/match';
import { Tags } from '../view/tags';
import { Online } from '../net/online';
import { EMOTES, type RoundInfo, type ToClient } from '../net/protocol';
import { planHarvest, QUOTAS } from './harvest';
import { Controls } from './input';
import { Round, STEP, type Entrant } from './round';
import { Sharpness } from './sharpness';

/** Saved values are only trusted when they have the right type, and are one of `lists[key]` where that is given. */
const load = <T extends object>(k: string, d: T, lists: Partial<Record<keyof T, readonly unknown[]>> = {}): T => {
  const out = { ...d };
  try { const raw = JSON.parse(localStorage.getItem('rr.' + k) ?? '{}') ?? {}; for (const n of Object.keys(d) as (keyof T)[]) { const v = raw[n]; if (typeof v === typeof d[n] && (typeof v !== 'number' || Number.isFinite(v)) && (!lists[n] || lists[n]!.includes(v))) out[n] = v; } } catch { /* keep defaults */ }
  return out;
};
const save = (k: string, v: unknown) => { try { localStorage.setItem('rr.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
const _v = new Vector3(), _r = new Vector3();

/** a phone or tablet: a small bright screen, a warm battery and no fan */
const HANDHELD = matchMedia('(hover: none) and (pointer: coarse)').matches;
export class App {
  renderer: WebGLRenderer; scene = new Scene(); camera = new PerspectiveCamera(62, 1, 0.1, 600);
  controls: Controls; cam = new FollowCam(this.camera); audio = new AudioEngine(); fx: Fx; ui: UI; env: Environment | null = null;
  settings = load<Settings>('settings', { music: 0.6, sfx: 0.8, sensitivity: 1, invertY: false, quality: HANDHELD ? 'medium' : 'high', name: 'You', bots: true, full: true }, { quality: ['low', 'medium', 'high'] });
  stats = load<Stats>('stats', { wins: 0, games: 0, streak: 0, best: 0 }); look = load<Look>('look', defaultLook(), { veggie: VEGGIES, hat: HATS, face: FACES, top: TOPS });
  levels: LevelDef[] = []; round: Round | null = null; views = new Map<number, RootlingView>(); looks = new Map<number, Look>();
  online: Online; /** my character id in the current round, -1 when only watching */ me = 0;
  mode: 'menu' | 'intro' | 'round' | 'podium' = 'menu'; paused = false; speed = 1;
  private acc = 0; private last = 0; private time = 0; private introT = 0; private watch = -1; private stage = new Group(); private hero: RootlingView | null = null; private run = 0; private screen = 'main'; private mound: Group | null = null; private menuX = 0; private menuY = 0; private hudOn = false; private tuned = ''; /** was I on my feet in the last frame? */ private wasUp = true; private watchV = 0; private autoBrain: BotBrain | null = null;
  params = new URLSearchParams(location.search);

  constructor(private host: HTMLElement, uiRoot: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.renderer.debug.checkShaderErrors = import.meta.env.DEV; host.append(this.renderer.domElement);
    this.renderer.toneMapping = ACESFilmicToneMapping; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap;
    this.controls = new Controls(this.renderer.domElement); this.fx = new Fx(this.scene); this.scene.add(this.stage);
    this.ui = new UI(uiRoot, {
      play: () => void this.playHarvest(), practice: (id) => void this.playSingle(id), setLook: (l) => { this.look = l; save('look', l); this.online.look(this.settings.name, l); if (this.mode === 'menu') this.buildHero(); },
      setSettings: (s) => { if (s.name !== this.settings.name) this.online?.look(s.name, this.look); this.settings = s; save('settings', s); this.applySettings(); }, screen: (s) => { this.screen = s; }, spectate: (d) => this.cycleWatch(d), online: () => this.online.open(), emote: (n) => this.online.emote(n),
      pause: (on) => { this.held = on; this.paused = on && !this.ui.online;
        this.controls.enabled = !on; if (on) document.exitPointerLock?.(); }, quit: () => { this.run++; if (this.online.match) this.online.leave(); else this.toMenu(); }, sound: (s) => this.audio.ui(s),
    }, this.settings);
    this.controls.onStray = () => { if (this.mode === 'round') this.ui.toast('Click to look around with the mouse.'); };
    this.online = new Online(this); streamer.watch(() => this.rename());
    const un = () => { this.audio.unlock(); removeEventListener('pointerdown', un); removeEventListener('keydown', un); }; addEventListener('pointerdown', un); addEventListener('keydown', un);
    fitWindow([host, uiRoot], () => this.resize()); this.applySettings();
  }
  applySettings() { const s = this.settings; if (this.tuned !== s.quality) setDetail(s.quality); this.audio.setVolumes(s.music, s.sfx); this.controls.sensitivity = s.sensitivity; this.controls.invertY = s.invertY; this.fx.quality = s.quality; if (this.tuned === s.quality) return; this.tuned = s.quality; this.sharp.reset(); this.sunlight(); this.resize(); }
  /** toggled on the light, not the renderer, so live materials notice */
  private sunlight() { if (this.env) this.env.sun.castShadow = this.settings.quality !== 'low'; }
  resize() { const w = this.host.clientWidth || innerWidth, h = this.host.clientHeight || innerHeight, q = this.settings.quality; this.renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? (HANDHELD ? 1.5 : 1.25) : 0.85) * this.sharp.scale); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  async start() {
    this.levels = await loadLevels(); const one = this.params.get('level');
    requestAnimationFrame((t) => { this.last = t; this.loop(t); });
    this.speed = +(this.params.get('speed') ?? 1);
    if (one) void this.playSingle(one); else if (this.params.has('harvest')) void this.playHarvest(); else { this.toMenu(); const room = this.params.get('room'); if (room) this.online.join(room); else if (this.params.has('online') || this.online.seated) this.online.open(); }
  }
  setTheme(def: LevelDef['theme']) { this.env?.dispose(); this.env = new Environment(this.scene, def, this.renderer); this.sunlight(); }
  clearRound() { this.round?.level.dispose(); this.round = null; for (const v of this.views.values()) v.dispose(); this.views.clear(); this.tags.clear(); this.hudOn = false; this.fx.clear(); this.autoBrain = null; this.wasUp = true; this.watchV = 0; if (this.sharp.round()) this.resize(); }
  buildHero(look = this.look) { this.camera.fov = 62; this.camera.updateProjectionMatrix(); this.hero?.dispose(); this.hero = new RootlingView(look); this.stage.add(this.hero.root); if (!this.mound) this.stage.add((this.mound = menuStage())); }
  clearStage() { this.hero?.dispose(); this.hero = null; this.mound?.traverse((o) => (o as Mesh).geometry?.dispose()); this.mound?.removeFromParent(); this.mound = null; }
  toMenu() { this.clearRound(); this.mode = 'menu'; this.screen = 'main'; this.paused = false; this.controls.enabled = false; document.exitPointerLock?.(); this.setTheme('garden'); this.buildHero(); this.ui.hud(null); this.ui.showMenu(this.look, this.stats, this.levels); this.audio.play('menu'); }

  /** Whatever was about to happen, does not. */
  cancel() { this.run++; }
  /** The menu scene without the menu, behind the online lobby. */
  toLobby() { this.run++; this.clearRound(); this.mode = 'menu'; this.screen = 'online'; this.paused = false; this.controls.enabled = false; document.exitPointerLock?.(); this.setTheme('garden'); this.buildHero(); this.ui.hud(null); this.ui.clear(); this.ui.online = this.held = false; this.audio.play('menu'); }
  /** One round run by the server. Times come from its clock, so a slow machine just sees less of the intro. */
  async playNet(info: RoundInfo, def: LevelDef) {
    const run = ++this.run, ok = () => run === this.run, net = this.online, left = () => (info.t0 + info.start * STEP * 1000 - net.client.serverNow()) / 1000, till = async (s: number) => { while (left() > s && ok()) await wait(Math.min(50, Math.max(4, (left() - s) * 1000))); };
    this.paused = false; this.hudOn = false; this.ui.hud(null); this.controls.enabled = false; this.ui.online = true; this.held = false; this.controls.dpadBusy = true;
    // counted once per game I am in, however often the page is refreshed
    if (info.field.some((e) => e.pid === net.client.pid) && this.net.game !== info.game) { this.net = { game: info.game, streak: this.stats.streak, done: false }; save('net', this.net); this.stats.games++; this.stats.streak = 0; save('stats', this.stats); }
    if (left() > 8.5) { this.audio.ui('reveal'); await Promise.race([this.ui.showReveal(def, this.levels, info.round, info.field.length, info.quota), till(6.4)]); if (!ok()) return; }
    // names other people typed go through streamer mode before anything shows them
    this.field = info.field; info = { ...info, field: info.field.map((e) => ({ ...e, name: this.shown(e) })) };
    this.clearRound(); this.clearStage(); this.setTheme(def.theme); const M = (net.match = new NetMatch(net.client, info, def, net.client.pid)), R = (this.round = M.round); this.me = M.myId; M.onPlaced = (yaw) => { if (yaw !== null) { this.controls.face(yaw); this.controls.pitch = 0.42; } this.cam.snap(); }; this.scene.add(R.level.group); if (M.mismatch) console.error('level differs from the server copy:', def.id);
    this.looks.clear(); for (const e of info.field) this.looks.set(e.id, e.look); for (const c of R.chars) { const v = new RootlingView(this.looks.get(c.id)!); this.views.set(c.id, v); this.scene.add(v.root); }
    this.nameTags();
    const me = R.me ?? undefined; this.watch = me ? me.id : R.chars[0].id; this.controls.face(me ? me.yaw : R.chars[0].yaw); this.controls.pitch = 0.42; this.cam.framing = def.kind === 'race' ? 'race' : 'arena'; this.cam.snap();
    if (this.params.has('auto') && me) { const b = new BotBrain(me, R.level, makeRng(info.seed), 0.9); M.beforeStep = () => R.inputs.set(me.id, b.think(STEP)); }
    this.audio.play(def.final ? 'final' : def.kind === 'race' ? 'race' : 'survival'); this.tip();
    if (left() > 3.6) { this.mode = 'intro'; this.introT = 0; this.ui.showIntro(def); await till(2.6); if (!ok()) return; } this.mode = 'round'; this.controls.enabled = !this.held; if (!me && this.net.game !== info.game) this.ui.toast('You are watching this one. You play in the next game.');
    for (const n of [3, 2, 1]) if (left() > n * 0.8 - 0.3) { await till(n * 0.8); if (!ok()) return; this.ui.countdown(n); this.audio.ui('tick'); } await till(0); if (!ok()) return; if (left() > -2) { this.ui.countdown(0); this.audio.ui('go'); } else if (!this.held) this.ui.clear();
    this.hudOn = true; await this.follow(R, def, me, ok); if (!ok()) return; this.controls.enabled = false; this.paused = false; this.hudOn = false; this.ui.hud(null);
    if (!def.final) await this.ui.showResults(this.rows(R), info.round);
  }
  /** the online game last counted in my stats, and the streak I brought to it */
  private net = load('net', { game: '', streak: 0, done: false }); private field: RoundInfo['field'] = []; private held = false;
  private shown(e: { pid: number; name: string }) { return e.pid && e.pid !== this.online.client.pid ? displayName(e.pid, e.name) : e.name; }
  private nameTags() { this.tags.set(this.field.map((e) => ({ id: e.id, name: this.shown(e), human: !!e.pid, me: e.id === this.me }))); }
  /** streamer mode was switched during a round */
  private rename() { if (!this.online.match) return; for (const e of this.field) { const c = this.round?.chars.find((x) => x.id === e.id); if (c) c.name = this.shown(e); } this.nameTags(); }
  async netVictory(m: Extract<ToClient, { t: 'victory' }>) {
    const run = ++this.run, won = m.place === 1; this.ui.online = true;
    if (won && this.net.game === m.game && !this.net.done) { this.net.done = true; save('net', this.net); this.stats.wins++; this.stats.streak = this.net.streak + 1; this.stats.best = Math.max(this.stats.best, this.stats.streak); save('stats', this.stats); }
    this.podium(m.look); const pick = await this.ui.showVictory(this.shown(m), m.look, won, m.place, this.stats); if (run !== this.run) return; if (pick === 'menu') this.online.close(); else this.online.drop();
  }
  private podium(look: Look) { this.clearRound(); this.mode = 'podium'; this.ui.hud(null); this.controls.enabled = false; document.exitPointerLock?.(); this.setTheme('garden'); this.screen = 'main'; this.buildHero(look); this.audio.play('victory'); this.fx.confetti(0, 3, 0, 2); }
  private tags = new Tags(this.scene); private spot = { x: 0, y: 0, z: 0, visible: false }; private wireAt = 0;
  private tagAt = (id: number) => { const v = this.views.get(id), s = this.spot; if (!v) return null; s.x = v.root.position.x; s.y = v.root.position.y; s.z = v.root.position.z; s.visible = v.root.visible; return s; };
  emote(id: number, n: number) {
    const v = this.views.get(id); if (!v?.root.visible || !EMOTES[n]) return; this.tags.emote(id, n); v.gesture(EMOTES[n]);
    _r.set(1, 0, 0).applyQuaternion(this.camera.quaternion); const d = _v.copy(v.root.position).sub(this.camera.position).length() || 1; this.audio.emote(n, id === this.me, d, clamp(_v.dot(_r) / d, -1, 1));
  }

  entrants(n: number, rng = makeRng(Date.now())): Entrant[] {
    const names = rng.shuffle(BOT_NAMES); this.looks.clear(); this.looks.set(this.me, this.look);
    return Array.from({ length: n }, (_, i) => { if (i) this.looks.set(i, randomLook(rng)); return { id: i, name: i ? names[(i - 1) % names.length] : this.settings.name || 'You', isBot: i > 0, skill: i ? 0.25 + 0.7 * rng() : 0.9 }; });
  }
  async playSingle(id: string) {
    this.controls.dpadBusy = false; this.me = 0; this.ui.online = false;
    const run = ++this.run, def = this.levels.find((l) => l.id === id); if (!def) return this.toMenu(); const n = +(this.params.get('bots') ?? 23) + 1;
    const r = await this.playRound(def, this.entrants(n, makeRng(+(this.params.get('seed') ?? Date.now()))), def.final ? 1 : Math.max(1, Math.round(n * 0.6)), 1, run); if (r && run === this.run) this.toMenu();
  }
  async playHarvest() {
    this.controls.dpadBusy = false; this.me = 0; this.ui.online = false;
    const run = ++this.run, rng = makeRng(Date.now()), plan = planHarvest(this.levels, rng); let field = this.entrants(24, rng), place = 24;
    // the streak is only kept by winning, so quitting early loses it too
    const streak = this.stats.streak; this.stats.streak = 0; this.stats.games++; save('stats', this.stats);
    for (let i = 0; i < plan.length; i++) {
      const res = await this.playRound(plan[i], field, QUOTAS[i], i + 1, run); if (!res || run !== this.run) return;
      const safe = new Set(res.safe.map((c) => c.id)); const mine = res.out.find((c) => c.id === this.me); if (mine) place = mine.place;
      field = field.filter((e) => safe.has(e.id)); if (i === plan.length - 1) break;
    }
    const w = field[0], won = w.id === this.me; if (won) { this.stats.wins++; this.stats.streak = streak + 1; place = 1; } this.stats.best = Math.max(this.stats.best, this.stats.streak); save('stats', this.stats);
    this.podium(this.looks.get(w.id)!);
    const pick = await this.ui.showVictory(w.name, this.looks.get(w.id)!, won, place, this.stats); if (run !== this.run) return; if (pick === 'again') void this.playHarvest(); else this.toMenu();
  }
  private async playRound(def: LevelDef, field: Entrant[], quota: number, no: number, run: number): Promise<Round | null> {
    const fast = this.params.has('fast'), ok = () => run === this.run; this.ui.hud(null); this.controls.enabled = false;
    if (!fast) { this.audio.ui('reveal'); await this.ui.showReveal(def, this.levels, no, field.length, quota); if (!ok()) return null; }
    this.clearRound(); this.clearStage(); this.setTheme(def.theme); const R = (this.round = new Round(def, field, quota, +(this.params.get('seed') ?? Math.floor(Math.random() * 1e6)))); this.scene.add(R.level.group);
    for (const c of R.chars) { const v = new RootlingView(this.looks.get(c.id)!); this.views.set(c.id, v); this.scene.add(v.root); }
    this.tags.set([{ id: this.me, name: this.settings.name || 'You', human: true, me: true }]); // bots look like me now and then
    const me = R.chars.find((c) => c.id === this.me); this.watch = me ? this.me : R.chars[0].id; this.controls.face(me ? me.yaw : R.chars[0].yaw); this.controls.pitch = 0.42; this.cam.framing = def.kind === 'race' ? 'race' : 'arena'; this.cam.snap(); if (this.params.has('auto') && me) this.autoBrain = new BotBrain(me, R.level, makeRng(9), 0.95);
    this.audio.play(def.final ? 'final' : def.kind === 'race' ? 'race' : 'survival'); this.tip();
    if (!fast) { this.mode = 'intro'; this.introT = 0; this.ui.showIntro(def); await this.gameWait(4.2, ok); if (!ok()) return null; }
    this.mode = 'round'; this.controls.enabled = true;
    if (!fast) for (const n of [3, 2, 1]) { this.ui.countdown(n); this.audio.ui('tick'); await this.gameWait(0.8, ok); if (!ok()) return null; }
    this.ui.countdown(0); this.audio.ui('go'); R.start(); this.hudOn = true; await this.follow(R, def, me, ok); if (!ok()) return null;
    this.controls.enabled = false; this.paused = false; this.hudOn = false; this.ui.hud(null);
    if (!def.final) { await this.ui.showResults(this.rows(R), no); if (!ok()) return null; } return R;
  }
  /** From kickoff to the end of the closing banner. */
  private async follow(R: Round, def: LevelDef, me: Character | undefined, ok: () => boolean) {
    let told = false;
    const tell = () => { told = true; if (!me) return; const k = me.finished ? (def.final ? 'win' : 'safe') : 'out'; this.ui.banner(k); this.audio.ui(k); if (me.finished) this.fx.confetti(me.pos.x, me.pos.y + 2, me.pos.z, def.final ? 2 : 1); };
    while (R.phase !== 'over') { await wait(50); if (!ok()) return; if (me && !told && this.phaseOf(R) !== 'over' && (me.finished || me.eliminated)) { tell(); void wait(1600).then(() => ok() && this.round === R && this.watchBest()); } }
    if (def.final && R.safe[0]) this.behold(R.safe[0]); if (me && !told) tell(); else { this.audio.ui('roundover'); this.ui.banner('over'); }
    await this.gameWait(2.4, ok);
  }
  private told = load('tips', { turn: false, look: false });
  /** What a phone player cannot guess, one tip per round and each of them only once. */
  private tip() {
    if (!HANDHELD || this.params.has('auto')) return; const t = this.told, k = !t.turn && this.camera.aspect < 0.8 ? 'turn' : !t.look ? 'look' : null; if (!k) return; t[k] = true; save('tips', t);
    this.ui.toast(k === 'turn' ? 'Turn your phone sideways to see more.' : 'Drag on the right to look around. Hold Jump to flutter down.');
  }
  private rows(R: Round) { return R.chars.map((c) => ({ id: c.id, name: c.name, look: this.looks.get(c.id)!, safe: c.finished, me: c.id === this.me, place: c.place })); }
  private phaseOf(R: Round) { return R.phase; }
  /** waits in game time so pausing works */
  private async gameWait(s: number, ok: () => boolean) { const end = this.time + s; while (this.time < end && ok()) await wait(16); }
  /** out of it myself: watch whoever is in front */
  private watchBest() { const R = this.round; if (!R) return; const a = R.alive; if (a.length) this.behold(a.reduce((p, c) => (R.rankKey(c) > R.rankKey(p) ? c : p))); }
  private behold(w: Character) { if (this.watch === w.id) return; this.watch = w.id; this.watchV = 0; this.controls.face(w.yaw); this.cam.snap(); }
  cycleWatch(d: 1 | -1) { const R = this.round; if (!R) return; const a = R.alive; if (!a.length) return; const i = a.findIndex((c) => c.id === this.watch); this.behold(a[(i + d + a.length) % a.length]); }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop); const raw = Math.min(0.1, (now - this.last) / 1000); this.last = now; const dt = this.paused ? 0 : raw * this.speed; this.time += dt; this.frame(dt); this.adapt((now - this.lastRaw) / 1000); this.lastRaw = now; this.renderer.render(this.scene, this.camera);
  };
  private lastRaw = 0;
  private sharp = new Sharpness(() => { if (detail.quality === 'high') setDetail('medium'); });
  private adapt(s: number) { if (!document.hidden && !this.paused && this.mode === 'round' && !this.params.has('noscale') && this.sharp.frame(s)) this.resize(); }
  private frame(dt: number) {
    const R = this.round, t = this.time;
    if (R && (this.mode === 'round' || this.mode === 'intro')) {
      const me = R.chars.find((c) => c.id === this.me), net = this.online.match?.round === R ? this.online.match : null; let n = 0; if (!net) this.acc += dt;
      const C = this.controls; // In an arena the thing to look at is the middle, not the way I happen to dodge. And nobody turns before the start or while falling.
      C.follow = !!me?.active && R.phase === 'play' && R.def.kind === 'race'; if (me) C.facing = me.yaw; else C.read(dt); C.watching(!me || me.finished || me.eliminated);
      if (me && !net?.beforeStep) R.inputs.set(this.me, this.autoBrain ? noInput() : this.controls.read(dt));
      if (!net) while (this.acc >= STEP && n++ < 10 * Math.max(1, this.speed)) { if (this.autoBrain) R.inputs.set(this.me, this.autoBrain.think(STEP)); R.step(); this.acc -= STEP; } if (this.acc > STEP) this.acc = 0; const a = net ? net.pump(dt) : this.acc / STEP;
      // back on my feet somewhere else: look down the course from there, not wherever I was looking when I fell
      if (me?.active && !this.wasUp && R.phase === 'play') { C.face(R.level.checkpoints[me.checkpoint]?.yaw ?? me.yaw); this.cam.snap(); } this.wasUp = !me || me.active;
      R.level.frame(a, dt);
      for (const c of R.chars) { if (!c.active) { c.prev.copy(c.pos); c.prevYaw = c.yaw; } /* nobody moves it now, so there is nothing to blend, and the camera may still be on it */ const v = this.views.get(c.id)!; v.root.visible = c.active; if (c.active) { v.update(c, lerp(c.prev.x, c.pos.x, a), lerp(c.prev.y, c.pos.y, a), lerp(c.prev.z, c.pos.z, a), c.prevYaw + wrapAngle(c.yaw - c.prevYaw) * a, t, dt); if (c.grounded && dt) this.fx.runDust(c.pos.x, c.pos.y, c.pos.z, c.gait * 8); } }
      let w: Character | undefined = R.chars.find((c) => c.id === this.watch); if (w && w.id !== this.me && (w.finished || w.eliminated) && R.phase === 'play') { this.cycleWatch(1); w = R.chars.find((c) => c.id === this.watch); }
      if (this.mode === 'intro') this.flyover(dt);
      else if (w) { _v.set(lerp(w.prev.x, w.pos.x, a), Math.max(R.level.killY, lerp(w.prev.y, w.pos.y, a)), lerp(w.prev.z, w.pos.z, a));
        // Behind whoever we watch, unless we are looking around ourselves. In an arena they turn all the time and the view would never rest.
        if (this.autoBrain || (w.id !== this.me && R.def.kind === 'race' && performance.now() - C.lookedAt > 2500)) { const [off, v] = spring(wrapAngle(C.yaw - w.yaw), this.watchV, 0, 3, dt); this.watchV = v; C.yaw = w.yaw + off; } else this.watchV = 0;
        this.cam.update(_v, C.yaw, C.pitch, R.level.world, dt, Math.hypot(w.vel.x, w.vel.z)); }
      _r.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
      for (const e of R.level.world.events) { const mine = !!e.who && e.who.id === this.watch, dx = e.x - this.camera.position.x, dy = e.y - this.camera.position.y, dz = e.z - this.camera.position.z, d = Math.hypot(dx, dy, dz) || 1; this.fx.onEvent(e, mine); this.audio.onEvent(e, mine, d, clamp((dx * _r.x + dz * _r.z) / d, -1, 1)); } R.level.world.events.length = 0;
      if (this.hudOn) this.pushHud(R, me);
      this.fx.ambient(R.def.theme, this.mode === 'intro' ? this.camera.position : this.cam.focus); this.env?.update(t, dt, w ? w.pos : this.cam.focus);
    } else { this.hero?.pose(this.mode === 'podium' ? 'cheer' : 'idle', t, dt); if (this.hero) this.hero.root.rotation.y = Math.PI + Math.sin(t * 0.5) * 0.3;
      // the wardrobe panel sits on the right, or along the bottom on narrow screens
      const ward = this.screen === 'wardrobe' || this.screen === 'online', tall = this.camera.aspect < 1, k = 1 - Math.exp(-6 * dt); this.menuX += ((ward && !tall ? (this.screen === 'online' && this.host.clientHeight <= 480 ? 3.7 : 1.25) : 0) - this.menuX) * k; this.menuY += ((ward && tall ? -1.15 : 0) - this.menuY) * k;
      this.camera.position.set(this.menuX, 1.6 + this.menuY, tall ? 6.6 : 5.2); this.camera.lookAt(this.menuX, 1 + this.menuY, 0); this.fx.ambient('garden', _v.set(0, 1, 1)); this.env?.update(t, dt, _v.set(0, 0, 0)); }
    this.fx.update(t, dt, this.camera); this.tags.update(this.tagAt, this.camera, dt);
    if (this.online.busy && performance.now() > this.wireAt) { this.wireAt = performance.now() + 1000; this.ui.net(this.online.client.status, this.online.client.rtt); }
  }
  private pushHud(R: Round, me?: Character) {
    const sub = me && !me.finished && !me.eliminated ? me : R.chars.find((c) => c.id === this.watch), rank = sub && !me?.finished && !me?.eliminated ? 1 + R.chars.filter((c) => c !== sub && !c.eliminated && R.rankKey(c) > R.rankKey(sub)).length : 0;
    const scores = R.def.kind === 'points' ? [...R.chars].sort((a, b) => b.score - a.score).slice(0, 5).map((c) => ({ name: c.name, score: Math.floor(c.score), me: c.id === this.me })) : undefined;
    this.audio.setIntensity(R.timeLeft < 20 ? 1 - R.timeLeft / 20 : 0);
    this.ui.hud({ kind: R.def.kind, final: !!R.def.final, timeLeft: R.timeLeft, quota: R.quota, safe: R.safe.length, alive: R.alive.length, total: R.chars.length, rank, score: Math.floor(sub?.score ?? 0), scores, plant: (me?.plantLeft ?? 0) / 1.2, spectating: this.watch !== this.me ? R.chars.find((c) => c.id === this.watch)?.name ?? null : null, me: !me || me.eliminated ? 'out' : me.finished ? 'safe' : 'in' });
  }
  private flyover(dt: number) {
    const L = this.round!.level; this.introT += dt / 4.2; const u = smooth(clamp(this.introT, 0, 1));
    const s = L.spawns[0], end = L.finish ?? { x: 0, y: 0, z: 0 };
    if (L.flyover.length > 1) { const f = u * (L.flyover.length - 1), i = Math.min(L.flyover.length - 2, Math.floor(f)), k = f - i, A = L.flyover[i], B = L.flyover[i + 1]; this.camera.position.set(lerp(A.from[0], B.from[0], k), lerp(A.from[1], B.from[1], k), lerp(A.from[2], B.from[2], k)); this.camera.lookAt(lerp(A.look[0], B.look[0], k), lerp(A.look[1], B.look[1], k), lerp(A.look[2], B.look[2], k)); }
    else if (L.finish) { const x = lerp(end.x, s.x, u), y = lerp(end.y, s.y, u), z = lerp(end.z, s.z, u); this.camera.position.set(x + 13 * (1 - u), y + 13 - 6 * u, z + 12); this.camera.lookAt(x, y + 1, z - 6 * u); }
    else { const a = u * 2.4, r = (L.arena?.radius ?? 14) * 1.9 - u * 5; this.camera.position.set(Math.sin(a) * r, 15 - u * 5, Math.cos(a) * r); this.camera.lookAt(0, 0, 0); }
  }
}
