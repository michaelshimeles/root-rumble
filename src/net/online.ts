import type { App } from '../game/app';
import type { Look } from '../view/looks';
import { NetClient, type Status } from './client';
import { NetMatch } from './match';
import { cleanCode, type RoomInfo, type RoomOpts, type ToClient } from './protocol';
import { streamer } from '../ui/streamer';

export interface OnlineView { status: Status; pid: number; rtt: number; room: RoomInfo | null; /** last thing that went wrong, for people */ problem: string | null; /** where friends can join */ invite: string | null }
/** Everything the lobby screen can ask for. */
export interface OnlineHooks { open(): void; quick(): void; create(): void; /** from an open garden into another one, with or without bots */ hop(bots: boolean): void; join(code: string): void; leave(): void; start(): void; opts(o: Partial<RoomOpts>): void; kick(pid: number): void; emote(n: number): void; close(): void }

const wsUrl = () => (import.meta.env.VITE_SERVER as string | undefined) ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
/** Glue between the socket, the lobby screen and the game. */
export class Online implements OnlineHooks {
  client: NetClient; room: RoomInfo | null = null; match: NetMatch | null = null; private problem: string | null = null; private wanted: (() => void) | null = null; private open_ = false;
  /** a round is being shown or prepared */ private inRound = false; /** we left: hear nothing about the old garden until the server confirms */ private deaf = false; /** garden an invite link asked for */ private goal = '';
  constructor(private app: App) {
    this.client = new NetClient(wsUrl(), () => ({ name: app.settings.name || 'Rootling', look: app.look })); const p = app.params; this.client.lag = +(p.get('lag') ?? 0); this.client.jitter = +(p.get('jitter') ?? 0);
    this.client.onStatus = (s) => { if (s === 'failed') { this.problem = this.client.replaced ? 'You opened the game in another tab. Carry on there, or try again here.' : 'Could not reach the garden server.'; this.room = null; if (this.app.mode !== 'podium') this.drop(); } this.app.ui.net(s, this.client.rtt); this.show(); };
    this.client.onMessage = (m) => this.message(m); this.client.onBinary = (d) => { if (!this.deaf) this.match?.binary(d); };
  }
  /** true while the lobby or an online match owns the screen */
  get busy() { return this.open_; }
  get view(): OnlineView { const r = this.room; return { status: this.client.status, pid: this.client.pid, rtt: Math.round(this.client.rtt), room: r, problem: this.problem, invite: r ? `${location.origin}${location.pathname}?room=${r.code}` : null }; }
  private show() { if (this.open_ && !this.match && !this.inRound && this.app.mode === 'menu') this.app.ui.showOnline(this.view, this); }
  private act(f: () => void) { this.problem = null; if (this.client.status === 'on') f(); else { this.wanted = f; this.client.connect(); } this.show(); }
  /** the page was refreshed while we had a seat */
  get seated() { return this.client.known; }
  open() { this.open_ = true; this.problem = null; this.client.connect(); this.show(); }
  close() { if (this.room) this.client.send({ t: 'leave' }); this.open_ = this.inRound = this.deaf = false; this.goal = ''; this.room = null; this.match = null; this.wanted = null; this.forget(); this.client.close(); this.app.cancel(); this.app.toMenu(); }
  quick() { this.act(() => this.client.send({ t: 'quick', bots: this.app.settings.bots })); }
  create() { this.act(() => this.client.send({ t: 'create', bots: this.app.settings.bots })); }
  hop(bots: boolean) { if (!this.room?.open || this.match) return; this.forget(); this.act(() => { this.client.send({ t: 'leave' }); this.client.send({ t: 'quick', bots }); }); }
  /** or a refresh would walk straight back in */
  private forget() { const u = new URL(location.href); if (!u.searchParams.has('room')) return; u.searchParams.delete('room'); try { history.replaceState(history.state, '', u); } catch { /* sandboxed frame */ } }
  join(code: string) { this.open_ = true; this.goal = cleanCode(code); this.act(() => this.client.send({ t: 'join', code })); }
  leave() { this.deaf = true; this.goal = ''; this.client.send({ t: 'leave' }); this.room = null; this.forget(); this.drop(); this.show(); }
  start() { this.client.send({ t: 'start' }); }
  opts(o: Partial<RoomOpts>) { this.client.send({ t: 'opts', opts: o }); }
  kick(pid: number) { this.client.send({ t: 'kick', pid }); }
  emote(n: number) { this.client.send({ t: 'emote', n }); }
  look(name: string, look: Look) { if (this.client.status === 'on') this.client.send({ t: 'look', name, look }); }
  /** back from a match to the lobby */
  drop() { if (!this.match && !this.inRound && this.app.mode === 'menu') return; this.match = null; this.inRound = false; this.app.toLobby(); this.show(); }

  private message(m: ToClient) {
    // left while the line was down: say so now, and ignore the old garden until it has let go of us
    if (m.t === 'welcome' && this.deaf) this.client.send({ t: 'leave' }); if (m.t === 'room' && !m.room) this.deaf = false; if (this.deaf && m.t !== 'welcome' && m.t !== 'error') return;
    if (m.t === 'room' && m.room && this.goal) { const g = this.goal; this.goal = ''; if (m.room.code !== g) { this.client.send({ t: 'leave' }); this.client.send({ t: 'join', code: g }); return; } }
    if (m.t === 'welcome') { streamer.me(m.pid); const f = this.wanted; this.wanted = null; f?.(); this.show(); }
    else if (m.t === 'error') { this.problem = m.text; if (m.code === 'version') this.client.close(); this.goal = ''; if (m.code === 'kicked') { this.room = null; this.forget(); this.drop(); } this.show(); }
    else if (m.t === 'room') { const had = this.room; this.room = m.room; if (had && m.room && had.members.length !== m.room.members.length && !this.match) this.app.audio.ui(m.room.members.length > had.members.length ? 'join' : 'leave'); if (!m.room && had) this.drop(); else if (m.room && had?.phase === 'playing' && m.room.phase === 'lobby' && this.app.mode !== 'podium') this.drop(); this.show(); }
    else if (m.t === 'round') { const def = this.app.levels.find((l) => l.id === m.info.level); if (!def || !this.open_ || !this.room) return; if (this.match?.info.t0 === m.info.t0) return; this.inRound = true; this.match = null; void this.app.playNet(m.info, def); }
    else if (m.t === 'victory') { if (!this.room) return; this.match = null; this.inRound = false; void this.app.netVictory(m); }
    else if (m.t === 'emote') this.app.emote(m.id, m.n);
    else this.match?.message(m);
  }
}
