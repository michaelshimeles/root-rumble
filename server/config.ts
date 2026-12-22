/** Settings from the environment, all optional. server/README.md explains them. */
import { availableParallelism, totalmem } from 'node:os';
import { resolve } from 'node:path';

const E = process.env, num = (v: string | undefined, d: number, min = 0, max = 1e9) => { const n = v === undefined || v.trim() === '' ? NaN : Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
/** memory this process may use, container limits included */
const ram = Math.min(totalmem(), process.constrainedMemory?.() || Infinity) / 1048576;
/** measured with scripts/loadtest.ts: a match needs about MATCH_MB and a few percent of one core */
export const MATCH_MB = 80, BASE_MB = 180, PER_CORE = 4;

export interface Config { port: number; host: string; pace: number; dist: string; origins: string[]; trust: { hops: number; header: string }; maxRooms: number; maxPeople: number; perAddress: number; seatsPer: number; gardensPer: number; lateLimit: number; workers: boolean; spare: number; log: boolean }
export function readConfig(): Config {
  const t = (E.TRUST_PROXY ?? '').trim().toLowerCase(), hops = /^\d+$/.test(t) ? Math.min(9, +t) : t === 'true' || t === 'yes' ? 1 : 0, header = !hops && t && !/^(0|no|false)$/.test(t) ? t : '';
  const fit = Math.max(1, Math.min(200, Math.floor((ram * 0.85 - BASE_MB) / MATCH_MB), availableParallelism() * PER_CORE)), maxRooms = num(E.MAX_ROOMS, fit, 1, 2000);
  return {
    port: num(E.PORT, 5192, 0, 65535), host: E.HOST || '0.0.0.0', pace: num(E.PACE, 1, 0.05, 10), dist: resolve(E.DIST || 'dist'), origins: (E.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().toLowerCase().replace(/\/+$/, '')).filter(Boolean),
    trust: { hops, header }, maxRooms, maxPeople: num(E.MAX_PEOPLE, Math.min(2000, maxRooms * 60), 1, 20000), perAddress: num(E.MAX_PER_ADDRESS, 40, 1), seatsPer: num(E.SEATS_PER_ADDRESS, 12, 1), gardensPer: num(E.GARDENS_PER_ADDRESS, 3, 1), lateLimit: num(E.LATE_LIMIT, 9, 3, 200), workers: E.WORKERS !== '0', spare: num(E.SPARE_WORKERS, 1, 0, 16), log: E.LOG !== '0',
  };
}
/** One JSON object per line. Never names, addresses or garden codes. */
export const makeLog = (on: boolean) => (ev: string, data: Record<string, unknown> = {}) => { if (on) process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ev, ...data }) + '\n'); };
