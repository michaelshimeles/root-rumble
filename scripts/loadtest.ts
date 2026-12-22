/**
 * Fill a server with people over real sockets and see how it holds up.
 *   npx tsx scripts/loadtest.ts [--rooms 10] [--players 24] [--seconds 45] [--rebuild 75] [--port 5195] [--workers 1] [--mode harvest] [--cores 1] [--server dist-server/server.mjs] [--url ws://host/ws]
 * Starts its own server on 127.0.0.1 unless --url is given. Bots run the course (races) or trot in circles (other rounds).
 * cores: hold the server to this many processor cores (Linux), to see what a small machine would do.
 * rebuild: every garden starts a new match about this often, because building levels is what used to hold everybody up.
 */
import { spawn } from 'node:child_process';
import { cpus, loadavg } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import WebSocket from 'ws';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';
import { Round, STEP } from '../src/game/round';
import { ClockSync } from '../src/net/client';
import { Bin, encPing, encState, NO_WISH, VERSION, type CharState, type RoundInfo, type ToClient, type ToServer } from '../src/net/protocol';
import { defaultLook } from '../src/view/looks';

const TICK = STEP * 1000, now = () => performance.now(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type P3 = [number, number, number];
interface Course { spawns: Record<number, P3>; path: P3[] }
interface Report { late: number[]; rtt: number[]; own: number[]; bytesIn: number; bytesOut: number; snaps: number; missed: number; fixes: number; bonks: number; rounds: number; overs: number; errors: Record<string, number>; players: number }
const quant = (a: number[], q: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN);

/** Builds courses for the bots, away from the threads that measure. */
async function builder() {
  Level.headless = true; const levels = await loadLevels(), port = parentPort!;
  port.on('message', (m: { to: number; key: number; info: RoundInfo }) => {
    const def = levels.find((l) => l.id === m.info.level)!, R = new Round(def, m.info.field.map((e) => ({ id: e.id, name: '', isBot: false, skill: 1 })), m.info.quota, m.info.seed), nav = R.level.nav, path: P3[] = [];
    if (def.kind === 'race') { for (let i = 0, n = 0; i < nav.length && n++ < 400; i = nav[i].next?.[0] ?? i + 1) path.push([nav[i].x, nav[i].y, nav[i].z]); const f = R.level.finish; if (f) path.push([f.x, f.y, f.z]); }
    port.postMessage({ to: m.to, key: m.key, course: { spawns: Object.fromEntries(R.chars.map((c) => [c.id, [c.pos.x, c.pos.y, c.pos.z]])), path } satisfies Course });
  });
}

/** Some gardens full of bots. */
async function crowd(W: { me: number; url: string; rooms: number; players: number; mode: string; rebuild: number; crowds: number }) {
  const port = parentPort!, late: number[] = [], rtt: number[] = [], own: number[] = [], errors: Record<string, number> = {}, S = { bytesIn: 0, bytesOut: 0, snaps: 0, missed: 0, fixes: 0, bonks: 0, rounds: 0, overs: 0 }; let measuring = false, stopping = false, nextKey = 1; const waiting = new Map<number, (c: Course) => void>();
  const bad = (k: string) => (errors[k] = (errors[k] ?? 0) + 1);
  class Bot {
    ws!: WebSocket; pid = 0; clock = new ClockSync(); code = ''; full = 0; info: RoundInfo | null = null; id = -1; pos: P3 = [0, 0, 0]; at = 0; leg = 0; ready = false; lastSnap = 0; nextState = 0; nextPing = 0; pings = 0; playing = false; onCourse: Course | null = null;
    constructor(private garden: Garden, private n: number) {}
    async open() { const ws = (this.ws = new WebSocket(W.url, { perMessageDeflate: false })); ws.binaryType = 'arraybuffer'; ws.on('error', (e) => bad('socket ' + (e as NodeJS.ErrnoException).code)); ws.on('close', (c) => { if (!stopping) bad('closed ' + c); }); ws.on('message', (d, bin) => (bin ? this.bin(d as ArrayBuffer) : this.text(d.toString()))); await new Promise((r) => ws.once('open', r).once('close', r)); this.send({ t: 'hello', v: VERSION, name: `Bot ${this.n}`, look: defaultLook() }); for (let i = 0; i < 100 && !this.pid; i++) await sleep(20); if (!this.pid) bad('no welcome'); }
    send(m: ToServer) { if (this.ws?.readyState !== 1) return; const s = JSON.stringify(m); S.bytesOut += s.length; this.ws.send(s); }
    raw(b: ArrayBuffer) { if (this.ws?.readyState !== 1) return; S.bytesOut += b.byteLength; this.ws.send(b); }
    text(s: string) {
      if (measuring) S.bytesIn += s.length; const m = JSON.parse(s) as ToClient;
      if (m.t === 'welcome') this.pid = m.pid; else if (m.t === 'room') { this.code = m.room?.code ?? ''; this.full = m.room?.members.length ?? 0; this.playing = m.room?.phase === 'playing'; } else if (m.t === 'error') bad(`${m.code}: ${m.text}`); else if (m.t === 'bonk') S.bonks++;
      else if (m.t === 'fix') { if (this.ready) S.fixes++; this.pos = [m.x, m.y, m.z]; this.ready = true; } else if (m.t === 'over' && this.n === 0) S.overs++;
      else if (m.t === 'round') { this.info = m.info; this.id = m.info.field.find((e) => e.pid === this.pid)?.id ?? -1; this.ready = false; this.leg = 0; this.lastSnap = 0; if (this.n === 0) { S.rounds++; const i = m.info; this.garden.course = null; const key = nextKey++; waiting.set(key, (c) => { if (this.info === i) this.garden.course = c; }); port.postMessage({ k: 'build', key, info: i }); } }
    }
    bin(b: ArrayBuffer) {
      const d = new DataView(b), kind = d.getUint8(0), t = now(); if (measuring) S.bytesIn += b.byteLength;
      if (kind === Bin.Pong) { const sent = d.getFloat64(1); this.clock.add(sent, d.getFloat64(9), t); if (measuring && this.pings > 8) rtt.push(t - sent); return; }
      if (kind !== Bin.Snap || !this.info || d.getUint8(1) !== this.info.round) return; const tick = d.getUint32(2); if (this.lastSnap && tick - this.lastSnap > 3) S.missed += (tick - this.lastSnap) / 3 - 1; this.lastSnap = tick;
      if (measuring) { S.snaps++; if (this.pings > 8) late.push(t + this.clock.offset - (this.info.t0 + tick * TICK)); }
    }
    /** walk the course at 7 m/s, or trot around the start */
    step(t: number) {
      if (t >= this.nextPing) { this.nextPing = t + (this.pings++ < 8 ? 150 : 1000); this.raw(encPing(t)); } const I = this.info, C = this.garden.course; if (t < this.nextState || !I || this.id < 0 || !C) return; this.nextState = Math.max(this.nextState + TICK * 2, t);
      const tick = Math.floor((t + this.clock.offset - I.t0) / TICK); if (tick < 0) return; const s0 = C.spawns[this.id]; if (!this.ready || this.onCourse !== C) { if (!s0) return; this.pos = [...s0]; this.at = tick; this.leg = 0; this.ready = true; this.onCourse = C; }
      const dt = Math.min(0.2, Math.max(0, tick - this.at) * STEP), p = this.pos; let vx = 0, vz = 0; this.at = tick;
      if (tick > I.start) {
        if (C.path.length) { let go = 7 * dt; while (go > 0 && this.leg < C.path.length) { const q = C.path[this.leg], dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dy, dz); if (l <= go + 0.01) { p[0] = q[0]; p[1] = q[1]; p[2] = q[2]; go -= l; this.leg++; } else { p[0] += (dx / l) * go; p[1] += (dy / l) * go; p[2] += (dz / l) * go; vx = (dx / l) * 7; vz = (dz / l) * 7; go = 0; } } }
        else { const a = tick * 0.05 + this.n; vx = Math.cos(a) * 3; vz = Math.sin(a) * 3; p[0] += vx * dt; p[2] += vz * dt; }
      }
      const st: CharState = { id: this.id, mode: 'run', grounded: true, fluttering: false, active: true, finished: false, eliminated: false, lost: false, on: -1, x: p[0], y: p[1], z: p[2], vx, vy: 0, vz, yaw: Math.atan2(-vx, -vz), modeT: 0, plant: 1.2, cp: -1, place: 0, score: 0, age: 0, wish: vx || vz ? 64 : NO_WISH }; this.raw(encState(I.round, tick, st));
    }
  }
  class Garden {
    bots: Bot[] = []; course: Course | null = null; constructor() { for (let i = 0; i < W.players; i++) this.bots.push(new Bot(this, i)); }
    async open() { for (let i = 0; i < this.bots.length; i += 6) await Promise.all(this.bots.slice(i, i + 6).map((b) => b.open())); await this.play(); }
    async play() {
      const [a, ...rest] = this.bots; for (const b of this.bots) if (b.code) b.send({ t: 'leave' }); await sleep(120); this.course = null; a.send({ t: 'create' }); for (let i = 0; i < 100 && !a.code; i++) await sleep(20); if (!a.code) { bad('no garden'); return; }
      a.send({ t: 'opts', opts: { mode: W.mode, fill: 24 } }); for (const b of rest) b.send({ t: 'join', code: a.code }); for (let i = 0; i < 100 && a.full < W.players; i++) await sleep(20); a.send({ t: 'start' });
    }
  }
  const gardens = Array.from({ length: W.rooms }, () => new Garden()); let lastBeat = now();
  const beat = setInterval(() => { const t = now(); if (measuring) own.push(Math.max(0, t - lastBeat - 5)); lastBeat = t; gardens.forEach((g) => g.bots.forEach((b) => b.step(t))); }, 5);
  port.on('message', async (m: { k: string; key: number; course: Course }) => {
    if (m.k === 'course') { waiting.get(m.key)?.(m.course); waiting.delete(m.key); }
    else if (m.k === 'measure') { measuring = true; let i = 0; const gap = (W.rebuild * 1000) / W.rooms; if (W.rebuild) setTimeout(() => setInterval(() => { if (!stopping) void gardens[i++ % gardens.length].play(); }, gap), Math.max(0, (gap * W.me) / W.crowds - gap / 2)); }
    else if (m.k === 'stop') { measuring = false; stopping = true; clearInterval(beat); for (const a of [late, rtt, own]) a.sort((x, y) => x - y); port.postMessage({ k: 'report', r: { ...S, late, rtt, own, errors, players: gardens.reduce((n, g) => n + g.bots.filter((b) => b.pid).length, 0) } satisfies Report }); for (const g of gardens) for (const b of g.bots) b.ws.close(); }
  });
  for (let i = 0; i < gardens.length; i++) { await gardens[i].open(); await sleep(60); } port.postMessage({ k: 'open' });
}

async function main() {
  const A = process.argv.slice(2), arg = (k: string, d: string) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; }, num = (k: string, d: number) => +arg(k, String(d));
  const rooms = num('rooms', 10), players = num('players', 24), seconds = num('seconds', 45), given = arg('url', ''), port = num('port', 5195), base = given ? given.replace(/^ws/, 'http').replace(/\/ws$/, '') : `http://127.0.0.1:${port}`; let server: ReturnType<typeof spawn> | null = null;
  if (!given) {
    const file = arg('server', ''), run = [process.execPath, ...(file ? [file] : ['--import', 'tsx', 'server/index.ts'])], cores = num('cores', 0), cmd = cores ? ['taskset', '-c', `2-${cores + 1}`, ...run] : run; server = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', A.includes('--log') ? 'inherit' : 'ignore', 'inherit'], env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', WORKERS: arg('workers', '1'), MAX_ROOMS: arg('max', '200'), MAX_PEOPLE: '5000', LOG: A.includes('--log') ? '1' : '0' } }); server.on('exit', (c) => { if (c) console.log('server exited with', c); });
    process.on('exit', () => server?.kill('SIGKILL'));
    for (let i = 0; i < 100; i++) { if (await fetch(base + '/healthz').then((r) => r.ok, () => false)) break; await sleep(100); }
  }
  const health = async () => (await (await fetch(base + '/healthz')).json()) as Record<string, number>, idle = await health();
  const make = (data: object) => new Worker(new URL(import.meta.url), { workerData: { loadtest: true, ...data } }), build = make({ role: 'builder' }), n = Math.min(8, Math.max(1, Math.ceil(rooms / 3))), crowds: Worker[] = [], reports: Report[] = []; let open = 0;
  build.on('message', (m: { to: number }) => crowds[m.to]?.postMessage({ k: 'course', ...m }));
  await new Promise<void>((done) => { for (let i = 0; i < n; i++) { const mine = Math.floor(rooms / n) + (i < rooms % n ? 1 : 0), w = make({ role: 'crowd', me: i, url: given || `ws://127.0.0.1:${port}/ws`, rooms: mine, players, mode: arg('mode', 'harvest'), rebuild: num('rebuild', 75), crowds: n }); crowds.push(w); w.on('error', (e) => { console.log('crowd failed', e); process.exit(1); }); w.on('message', (m: { k: string; key: number; info: RoundInfo; r: Report }) => { if (m.k === 'build') build.postMessage({ to: i, key: m.key, info: m.info }); else if (m.k === 'open') { if (++open === n) done(); } else if (m.k === 'report') reports.push(m.r); }); } });
  await sleep(1000); const cpu0 = server?.pid ? await cpu(server.pid) : 0, t0 = now(); for (const w of crowds) w.postMessage({ k: 'measure' }); let top = 0, late = 0, matches = 0, main = 0;
  while (now() - t0 < seconds * 1000) { await sleep(1000); const h = await health(); top = Math.max(top, h.mb); late = Math.max(late, h.late99); main = Math.max(main, h.main); matches = Math.max(matches, h.matches); }
  const secs = (now() - t0) / 1000, used = server?.pid ? ((await cpu(server.pid)) - cpu0) / secs : 0; for (const w of crowds) w.postMessage({ k: 'stop' }); while (reports.length < n) await sleep(50);
  const all = (k: 'late' | 'rtt' | 'own') => Float64Array.from(reports.flatMap((r) => r[k])).sort() as unknown as number[], sum = (k: 'bytesIn' | 'bytesOut' | 'snaps' | 'missed' | 'fixes' | 'bonks' | 'rounds' | 'overs' | 'players') => reports.reduce((a, r) => a + r[k], 0), errors: Record<string, number> = {}; for (const r of reports) for (const [k, v] of Object.entries(r.errors)) errors[k] = (errors[k] ?? 0) + v;
  const f = (a: number[]) => `p50 ${quant(a, 0.5).toFixed(1)} p95 ${quant(a, 0.95).toFixed(1)} p99 ${quant(a, 0.99).toFixed(1)} max ${quant(a, 1).toFixed(0)}`, people = sum('players');
  console.log(`${rooms} gardens x ${players} (${people} connected, ${matches} matches) for ${secs.toFixed(0)} s, machine load ${loadavg()[0].toFixed(0)} of ${cpus().length}, ${sum('rounds')} rounds started, ${sum('overs')} finished`);
  console.log(`  snapshot lateness ms   ${f(all('late'))}   (server's own worst 10 s p99: ${late})\n  ping round trip ms     ${f(all('rtt'))}\n  this tester's delay ms ${f(all('own'))}`);
  console.log(`  memory MB idle ${idle.mb} peak ${top} (${((top - idle.mb) / rooms).toFixed(0)} per garden) | cpu ${(used * 100).toFixed(0)}% of one core, socket thread busy up to ${main}% | per player down ${(sum('bytesIn') / secs / people / 1024).toFixed(1)} up ${(sum('bytesOut') / secs / people / 1024).toFixed(1)} KB/s, server out ${((sum('bytesIn') / secs) * 8 / 1e6).toFixed(1)} Mbit/s`);
  console.log(`  snapshots ${sum('snaps')} skipped ${sum('missed')} | positions overruled ${sum('fixes')} tackled ${sum('bonks')} | errors ${JSON.stringify(errors)}`);
  server?.kill('SIGTERM'); await sleep(900); process.exit(0);
}
/** cpu seconds a process has used, all threads */
async function cpu(pid: number) { try { const { readFile } = await import('node:fs/promises'), s = (await readFile(`/proc/${pid}/stat`, 'utf8')).split(') ')[1].split(' '); return (+s[11] + +s[12]) / 100; } catch { return 0; } }

if (isMainThread) await main(); else if (workerData?.role === 'builder') await builder(); else if (workerData?.role === 'crowd') await crowd(workerData);
