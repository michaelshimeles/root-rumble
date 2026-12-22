/** Root Rumble game server: serves ./dist and runs every garden on one port. Settings: server/README.md. */
import { createServer } from 'node:http';
import { isMainThread, workerData } from 'node:worker_threads';
import { WebSocketServer, type WebSocket } from 'ws';
import { Level } from '../src/kit/level';
import { loadLevels } from '../src/levels';
import { makeLog, readConfig } from './config';
import { addressOf, makeStatic, originOk } from './http';
import { Hub } from './hub';
import { Pool } from './pool';
import { Stats } from './stats';
import { runWorker } from './worker';

/** a snapshot is dropped for somebody this far behind; somebody this much further behind is gone */
const LAGGING = 48 * 1024, STUCK = 1024 * 1024;

async function main() {
  Level.headless = true; const C = readConfig(), log = makeLog(C.log), clock = process.hrtime.bigint(), now = () => Number(process.hrtime.bigint() - clock) / 1e6, stats = new Stats(now, C.lateLimit), levels = await loadLevels(); if (!levels.length) throw new Error('no levels');
  const pool = C.workers ? new Pool(new URL(import.meta.url), clock, C.spare, stats, log) : null;
  const hub = new Hub({ levels, now, pace: C.pace, launch: pool?.launch, maxRooms: C.maxRooms, maxPeople: C.maxPeople, perAddress: { seats: C.seatsPer, gardens: C.gardensPer }, strained: () => stats.strained, log });
  const files = makeStatic(C.dist); let closing = false;

  const http = createServer({ headersTimeout: 10000, requestTimeout: 20000, maxHeaderSize: 8192 }, (q, r) => {
    let path: string; try { path = decodeURIComponent(new URL(q.url ?? '/', 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
    if (path === '/healthz') { const m = process.memoryUsage(); r.writeHead(closing ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: !closing, up: Math.round(process.uptime()), people: hub.online, gardens: hub.rooms.size, matches: hub.playing, full: hub.rooms.size >= C.maxRooms || stats.strained, late99: stats.lateness(0.99), main: stats.main, mb: Math.round(m.rss / 1048576) })); return; }
    files(q, r, path).catch(() => { if (!r.headersSent) r.writeHead(500); r.end(); });
  });
  http.on('clientError', (_e, s) => { if (s.writable) s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else s.destroy(); });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false }), per = new Map<string, number>(); let hinted = false;
  http.on('upgrade', (q, socket, head) => {
    const no = (code: number, why: string, data = {}) => { log('refused', { why, ...data }); socket.end(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); }; socket.on('error', () => socket.destroy());
    if ((q.url ?? '').split('?')[0] !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
    if (!originOk(q, C.origins)) return no(403, 'origin', { hint: 'see ALLOWED_ORIGINS' }); if (closing || wss.clients.size >= C.maxPeople + 100) return no(503, 'full');
    const ip = addressOf(q, C.trust); if (!ip && !hinted && q.headers['x-forwarded-for'] && !C.trust.hops && !C.trust.header) { hinted = true; log('hint', { text: 'Behind a proxy? Set TRUST_PROXY so that limits work per visitor.' }); }
    if (ip && (per.get(ip) ?? 0) >= C.perAddress) return no(429, 'too many from one address'); wss.handleUpgrade(q, socket, head, (ws) => welcome(ws, ip));
  });
  function welcome(ws: WebSocket, ip: string) {
    if (ip) per.set(ip, (per.get(ip) ?? 0) + 1); ws.binaryType = 'nodebuffer'; let alive = 2;
    const put = (d: string | ArrayBuffer) => { if (ws.readyState !== 1) return; if (ws.bufferedAmount > STUCK) { ws.terminate(); return; } stats.bytes += typeof d === 'string' ? d.length : d.byteLength; stats.msgs++; ws.send(d); };
    const s = hub.connect({ ip, text: put, bin: (b) => { if (ws.bufferedAmount < LAGGING) put(b); }, close: (code, why) => { ws.close(code, why); setTimeout(() => ws.terminate(), 2000).unref(); } });
    const beat = setInterval(() => { if (--alive < 0 || !s.person) { ws.terminate(); return; } ws.ping(); }, 10000);
    ws.on('pong', () => (alive = 2)).on('error', () => ws.terminate()).on('close', () => { clearInterval(beat); if (ip) { const k = (per.get(ip) ?? 1) - 1; if (k > 0) per.set(ip, k); else per.delete(ip); } s.closed(); });
    ws.on('message', (data: Buffer, isBinary) => { alive = 2; try { if (isBinary) s.binary(data); else s.text(data.toString()); } catch (e) { log('message_failed', { error: String((e as Error)?.stack ?? e).slice(0, 400) }); } });
  }

  const timers = [setInterval(() => { stats.sample(); hub.tick(); }, pool ? 20 : 4), setInterval(() => hub.sweep(), 5000), setInterval(() => { if (hub.online || hub.rooms.size) log('stats', { people: hub.online, gardens: hub.rooms.size, matches: hub.playing, late50: stats.lateness(0.5), late99: stats.lateness(0.99), main: stats.main, mb: Math.round(process.memoryUsage().rss / 1048576), kbps: Math.round(stats.bytes / 1024 / 60) }); stats.bytes = stats.msgs = 0; }, 60000)];
  const stop = (why: string) => { if (closing) return; closing = true; log('stopping', { why }); for (const t of timers) clearInterval(t); hub.shutdown(); http.close(); pool?.close(); setTimeout(() => { for (const c of wss.clients) c.terminate(); http.closeAllConnections(); setTimeout(() => process.exit(0), 50); }, 600); };
  process.on('SIGTERM', () => stop('SIGTERM')).on('SIGINT', () => stop('SIGINT'));
  process.on('uncaughtException', (e) => log('uncaught', { error: String(e?.stack ?? e).slice(0, 800) })).on('unhandledRejection', (e) => log('unhandled', { error: String((e as Error)?.stack ?? e).slice(0, 800) }));
  http.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${C.port} is taken. Set PORT to another one.` : e.message); process.exit(1); });
  http.listen(C.port, C.host, () => { const a = http.address(), port = typeof a === 'object' && a ? a.port : C.port; log('listening', { port, host: C.host, levels: levels.length, maxRooms: C.maxRooms, workers: C.workers }); if (C.log) console.log(`Root Rumble is on http://localhost:${port}`); });
}

if (isMainThread) await main(); else if (workerData?.rootRumble) await runWorker();
