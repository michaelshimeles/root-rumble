/** Serves the built game with safe headers, and answers who is asking. */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Config } from './config';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8' };
const PACK = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest', '.txt']), pack = { gzip: promisify(gzip), br: promisify(brotliCompress) };
interface File { mtime: number; size: number; raw: Buffer; gz: Buffer | null; br: Buffer | null; type: string; tag: string; csp: string | null }

/** Only our own files run. Inline scripts are allowed by their hash, taken from the page itself. */
function policy(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return ["default-src 'none'", `script-src 'self' ${hashes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' data: blob:", "worker-src 'self' blob:", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'"].join('; ');
}
export function makeStatic(dist: string) {
  const cache = new Map<string, File>(), loading = new Map<string, Promise<File | null>>();
  const load = async (f: string): Promise<File | null> => {
    const st = await stat(f).catch(() => null); if (!st?.isFile()) { cache.delete(f); return null; } const had = cache.get(f); if (had && had.mtime === st.mtimeMs && had.size === st.size) return had;
    const raw = await readFile(f), ext = extname(f), small = PACK.has(ext) && raw.length > 800;
    const file: File = { mtime: st.mtimeMs, size: st.size, raw, gz: small ? await pack.gzip(raw, { level: 7 }) : null, br: small ? await pack.br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }) : null, type: TYPES[ext] ?? 'application/octet-stream', tag: `"${createHash('sha1').update(raw).digest('base64url').slice(0, 20)}"`, csp: ext === '.html' ? policy(raw.toString('utf8')) : null };
    cache.set(f, file); return file;
  };
  const get = (f: string) => { let p = loading.get(f); if (!p) loading.set(f, (p = load(f).finally(() => loading.delete(f)))); return p; };
  void get(join(dist, 'index.html')).catch(() => {});
  /** connect-src names this host outright because older Safari does not count web sockets as 'self' */
  return async (q: IncomingMessage, r: ServerResponse, path: string) => {
    const host = /^[\w.:[\]-]+$/.test(q.headers.host ?? '') ? q.headers.host : '';
    if (q.method !== 'GET' && q.method !== 'HEAD') { r.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
    let f = join(dist, path); if (path.includes('\0') || (f !== dist && !f.startsWith(dist + sep))) { r.writeHead(404).end('Not found'); return; } if (path.endsWith('/') || !extname(path)) f = join(dist, 'index.html');
    const file = await get(f).catch(() => null); if (!file) { r.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(f.endsWith(`${sep}index.html`) ? 'The game is not built yet. Run: npm run build' : 'Not found'); return; }
    const h: Record<string, string> = { 'content-type': file.type, etag: file.tag, vary: 'Accept-Encoding', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' };
    if (file.csp) h['content-security-policy'] = `${file.csp}; connect-src 'self'${host ? ` ws://${host} wss://${host}` : ''}`;
    if (q.headers['if-none-match'] === file.tag) { r.writeHead(304, h).end(); return; }
    const can = String(q.headers['accept-encoding'] ?? ''), br = file.br && /\bbr\b/.test(can) ? file.br : null, gz = !br && file.gz && /\bgzip\b/.test(can) ? file.gz : null, body = br ?? gz ?? file.raw; if (br || gz) h['content-encoding'] = br ? 'br' : 'gzip';
    r.writeHead(200, { ...h, 'content-length': String(body.length) }); r.end(q.method === 'HEAD' ? undefined : body);
  };
}

const LOCAL = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^(::1$|f[cd]|fe[89ab])/i;
/**
 * Who is asking, for limits and bans. '' means the address says nothing: without TRUST_PROXY a private address may be a proxy that
 * everybody comes through. With it, only entries our own proxies added count, because the rest is whatever the visitor typed.
 */
export function addressOf(q: { headers: IncomingMessage['headers']; socket: { remoteAddress?: string } }, trust: Config['trust']): string {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(',') : v ?? ''); let a = '';
  if (trust.header) a = one(q.headers[trust.header]).split(',')[0].trim();
  else if (trust.hops) { const l = one(q.headers['x-forwarded-for']).split(',').map((s) => s.trim()).filter(Boolean); a = l[l.length - trust.hops] ?? ''; }
  else { a = (q.socket.remoteAddress ?? '').replace(/^::ffff:/i, ''); if (LOCAL.test(a)) return ''; }
  a = a.replace(/^::ffff:/i, '').replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').toLowerCase(); if (!a || a.length > 45) return '';
  if (!a.includes(':')) return a; const [head, tail = ''] = a.split('::'), h = head.split(':').filter(Boolean), t = tail.split(':').filter(Boolean); // one home gets a whole /64
  return [...h, ...(a.includes('::') ? Array(Math.max(0, 8 - h.length - t.length)).fill('0') : []), ...t].slice(0, 4).map((s) => s.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
/** Pages on other sites may not use this server unless they are listed. Programs without an Origin header are let in. */
export function originOk(q: IncomingMessage, allowed: string[]): boolean {
  const o = String(q.headers.origin ?? '').toLowerCase(); if (!o || allowed.includes('*') || allowed.includes(o)) return true; if (allowed.length) return false;
  try { return new URL(o).host === String(q.headers.host ?? '').toLowerCase(); } catch { return false; }
}
