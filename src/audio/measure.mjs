// node src/audio/measure.mjs [outDir] [--only track,solo,sfx,emote,mix,live] [--songs menu,race]
// Renders every track and effect offline in headless Chromium (needs the dev server on 5190), then measures levels (BS.1770 loudness, 4x true peak) and draws spectrograms. Writes .wav files you can listen to.
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '.artifacts/audio', oi = process.argv.indexOf('--only'), only = oi < 0 ? null : process.argv[oi + 1].split(','), want = (k) => !only || only.includes(k), si = process.argv.indexOf('--songs'), songs = si < 0 ? ['menu', 'race', 'survival', 'final', 'victory'] : process.argv[si + 1].split(',');
mkdirSync(dir, { recursive: true }); const SR = 48000, dB = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity), f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));
const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=user-gesture-required', '--mute-audio'] }), p = await b.newPage(); let bad = 0; const fail = (m) => { bad++; console.log('  FAIL ' + m); };
p.on('pageerror', (e) => fail('page error ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('  console:', m.text()); });
await p.goto('http://localhost:5190/package.json');
await p.evaluate(async () => {
  const { Rig } = await import('/src/audio/rig.ts'), sfx = await import('/src/audio/sfx.ts'), { makeRng } = await import('/src/core/rng.ts');
  const pack = (ab) => { const n = ab.length, out = new Float32Array(n * 2), L = ab.getChannelData(0), R = ab.getChannelData(1); for (let i = 0; i < n; i++) { out[i * 2] = L[i]; out[i * 2 + 1] = R[i]; } const u = new Uint8Array(out.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  // drives the real mixer with a pretend clock, exactly as the live engine would every 25 ms
  window.session = async (sec, vol, script) => {
    const ctx = new OfflineAudioContext(2, Math.ceil(sec * 48000), 48000); let t = 0; const rig = new Rig(ctx, () => t, 3); rig.setVolumes(...vol); const rng = makeRng(99), info = { peak: 0, loops: [] };
    let P = null; for (t = 0; t < sec; t += 0.025) { script(rig, t, rng); if (rig.player) rig.player.dispose = () => {}; /* the render starts after the script, so nothing may be unplugged early */ rig.pump(0); P = rig.player ?? P; info.peak = Math.max(info.peak, rig.active); }
    info.loops = P?.loops ?? []; info.health = rig.health; info.notes = P?.notes ?? 0; const ab = await ctx.startRendering(); return { data: pack(ab), info };
  };
  window.kinds = { ev: Object.keys(sfx.RULES), ui: Object.keys(sfx.UI), bank: Object.keys(sfx.RECIPES) };
});
const wav = (x) => { const n = x.length * 2, h = Buffer.alloc(44 + n); h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n, 40); for (let i = 0; i < x.length; i++) h.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i] || 0)) * 32767), 44 + i * 2); return h; };
const clips = new Map();
const grab = async (name, f, arg) => { const r = await p.evaluate(f, arg), raw = Buffer.from(r.data, 'base64'), x = new Float32Array(new Uint8Array(raw).buffer); clips.set(name, x); writeFileSync(`${dir}/${name}.wav`, wav(x)); return { x, info: r.info }; };
const stats = (x) => { let pk = 0, s = 0, nan = 0, sq = 0; const w = 0.05 * SR * 2; let best = 0, acc = 0; for (let i = 0; i < x.length; i++) { const v = x[i]; if (!Number.isFinite(v)) { nan++; continue; } pk = Math.max(pk, Math.abs(v)); s += v; sq += v * v; acc += v * v; if (i >= w) acc -= x[i - w] ** 2; if (acc > best) best = acc; } return { pk, dc: s / x.length, rms: Math.sqrt(sq / x.length), loud: Math.sqrt(best / w), nan }; };
// ITU-R BS.1770-4: K-weighting, 400 ms blocks every 100 ms, absolute gate -70, relative gate -10; loudness range per EBU 3342
const lufs = (n) => {
  const x = clips.get(n), N = x.length / 2, e = new Float64Array(N + 1);
  for (let c = 0; c < 2; c++) { let a1 = 0, a2 = 0, b1 = 0, b2 = 0; for (let i = 0; i < N; i++) { const w = x[i * 2 + c] + 1.69065929318241 * a1 - 0.73248077421585 * a2, v0 = 1.53512485958697 * w - 2.69169618940638 * a1 + 1.19839281085285 * a2; a2 = a1; a1 = w; const v = v0 + 1.99004745483398 * b1 - 0.99007225036621 * b2, y = v - 2 * b1 + b2; b2 = b1; b1 = v; e[i + 1] += y * y; } }
  for (let i = 0; i < N; i++) e[i + 1] += e[i];
  const L = (z) => -0.691 + 10 * Math.log10(z + 1e-12), blocks = (d) => { const o = []; for (let i = 0; i + d <= N; i += SR / 10) o.push((e[i + d] - e[i]) / d); return o; }, mean = (a) => a.reduce((p, q) => p + q, 0) / (a.length || 1);
  const m = blocks(0.4 * SR), g1 = m.filter((z) => L(z) > -70), I = L(mean(g1.filter((z) => L(z) > L(mean(g1)) - 10))), st = blocks(3 * SR).filter((z) => L(z) > -70), g2 = st.filter((z) => L(z) > L(mean(st)) - 20).map(L).sort((p, q) => p - q);
  let tp = 0, top = 0; const H = 12; for (const v of x) top = Math.max(top, Math.abs(v)); for (let c = 0; c < 2; c++) for (let i = H; i < N - H; i++) { if (Math.abs(x[i * 2 + c]) < top * 0.8) continue; for (let f = 0.25; f < 1; f += 0.25) { let v = 0; for (let k = -H + 1; k <= H; k++) { const u = f - k, q = Math.PI * u; v += x[(i + k) * 2 + c] * (Math.sin(q) / q) * (0.5 + 0.5 * Math.cos(q / (H + 1))); } tp = Math.max(tp, Math.abs(v)); } }
  return { I, LRA: g2.length ? g2[Math.floor(g2.length * 0.95)] - g2[Math.floor(g2.length * 0.1)] : 0, M: Math.max(...m.map(L)), tp: dB(tp) };
};
await p.evaluate(() => {
  window.fft = (re, im) => { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } } for (let l = 2; l <= n; l <<= 1) { const a = (-2 * Math.PI) / l, h = l >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += l) { const j = i + h, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - q; re[i] += r; im[i] += q; } } } };
  // log-frequency spectrogram 40 Hz..16 kHz, 80 dB range, plus mean energy per band
  window.spectro = (b64, sec, draw) => {
    const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), x = new Float32Array(u.buffer), N = Math.min(x.length, Math.round(sec * 48000)), F = 4096, W = 1200, Hh = 400, cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = W + 60; cv.height = Hh + 24; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    const img = g.createImageData(W, Hh), re = new Float64Array(F), im = new Float64Array(F), B = [[20, 120], [120, 500], [500, 2000], [2000, 6000], [6000, 16000]], acc = [0, 0, 0, 0, 0]; let ref = 0; const cols = [];
    for (let c = 0; c < W; c++) { const at = Math.floor((c / W) * N) - F / 2; for (let i = 0; i < F; i++) { re[i] = (x[at + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / F)); im[i] = 0; } fft(re, im); const m = new Float64Array(F / 2); for (let i = 0; i < F / 2; i++) { m[i] = re[i] ** 2 + im[i] ** 2; const f = (i * 48000) / F; B.forEach(([a, z], q) => { if (f >= a && f < z) acc[q] += m[i]; }); } cols.push(m); for (const v of m) if (v > ref) ref = v; }
    if (draw) { for (let c = 0; c < W; c++) for (let y = 0; y < Hh; y++) { const f0 = 40 * 400 ** ((Hh - 1 - y) / Hh), f1 = 40 * 400 ** ((Hh - y) / Hh), a = Math.floor((f0 * F) / 48000), z = Math.max(a, Math.floor((f1 * F) / 48000)); let v = 0; for (let i = a; i <= z; i++) v = Math.max(v, cols[c][i]); const k = Math.max(0, 1 + (10 * Math.log10(v / ref + 1e-12)) / 80), o = (y * W + c) * 4; img.data[o] = 255 * Math.min(1, k * 1.7); img.data[o + 1] = 255 * Math.max(0, k * 1.8 - 0.75); img.data[o + 2] = 255 * (k < 0.4 ? k * 1.4 : Math.max(0, 1.1 - k * 1.3) + Math.max(0, k * 4 - 3)); img.data[o + 3] = 255; } g.putImageData(img, 60, 0); g.fillStyle = '#fff'; g.font = '12px monospace'; for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const y = Hh - (Math.log(f / 40) / Math.log(400)) * Hh; g.fillText(f + '', 4, y + 4); g.fillRect(52, y, 8, 1); } for (let i = 0; i <= 10; i++) g.fillText(((N / 48000) * i / 10).toFixed(2), 60 + (W * i) / 10 - (i === 10 ? 30 : 0), Hh + 16); }
    const tot = acc.reduce((p, q) => p + q, 0); return { png: draw ? cv.toDataURL('image/png').split(',')[1] : null, bands: acc.map((v) => 10 * Math.log10(v / tot + 1e-9)) };
  };
});
const look = async (n, sec, draw = true) => { const x = clips.get(n), m = new Float32Array(Math.min(x.length / 2, Math.round(sec * SR))); for (let i = 0; i < m.length; i++) m[i] = (x[i * 2] + x[i * 2 + 1]) / 2; const r = await p.evaluate(([d, s, w]) => window.spectro(d, s, w), [Buffer.from(m.buffer).toString('base64'), sec, draw]); if (r.png) writeFileSync(`${dir}/${n}.png`, Buffer.from(r.png, 'base64')); return r.bands; };
const check = (n, s, minLoud) => { if (s.nan) fail(`${n}: ${s.nan} NaN`); if (dB(s.pk) > -1) fail(`${n}: peak ${f1(dB(s.pk))}`); if (Math.abs(s.dc) > 0.001) fail(`${n}: DC ${s.dc}`); if (s.loud < minLoud) fail(`${n}: silent`); };

const BN = ['sub', 'low', 'mid', 'pres', 'air'], bands = (v) => v.map((x, i) => `${BN[i]} ${f1(x)}`).join('  ');
if (want('track')) {
  console.log('TRACKS at default volumes (music .6)   peak dBFS | LUFS-I | LRA | DC | notes | loop at | jump at loop vs typical');
  for (const [n, sec] of [['menu', 104], ['race', 76], ['survival', 100], ['final', 90], ['victory', 74]].filter(([n]) => songs.includes(n))) for (const k of n === 'menu' || n === 'victory' ? [0] : [0, 1]) {
    const name = `track-${n}${k ? '-hot' : ''}`, { x, info } = await grab(name, ([n, sec, k]) => window.session(sec, [0.6, 0.8], (r, t) => { if (t === 0) r.play(n); if (k) r.setIntensity(k); }), [n, sec, k]), s = stats(x), l = lufs(name); check(name, s, 0.01);
    const at = info.loops[0], win = (t0, d) => { let m = 0, e = 0, c = 0; for (let i = Math.round(t0 * SR) * 2; i < Math.round((t0 + d) * SR) * 2; i++) { m = Math.max(m, Math.abs(x[i] - x[i - 2])); e += x[i] ** 2; c++; } return [m, Math.sqrt(e / c)]; };
    const seam = at ? win(at - 0.02, 0.04) : [0, 0], whole = win(1, sec - 2), pre = win(at - 1.6, 1.6), post = win(at, 1.6); if (!at) fail(name + ' never looped'); if (seam[0] > whole[0]) fail(name + ' click at loop');
    // longest hole in the music, ignoring the first half second
    let hole = 0, run = 0; for (let i = SR; i < x.length; i += 480) { let m = 0; for (let j = i; j < i + 480 && j < x.length; j++) m = Math.max(m, Math.abs(x[j])); run = m < 0.004 ? run + 0.005 : 0; hole = Math.max(hole, run); }
    console.log(`  ${name.padEnd(20)} ${f1(dB(s.pk)).padStart(6)} | ${f1(l.I)} | ${f1(l.LRA)} | ${s.dc.toExponential(1)} | ${info.notes} | ${at?.toFixed(2)}s | ${seam[0].toFixed(3)} vs ${whole[0].toFixed(3)} | bar before/after ${f1(dB(pre[1]))}/${f1(dB(post[1]))} dB | longest hole ${hole.toFixed(2)}s\n      ${bands(await look(name, 30, !k))}  true peak ${f1(l.tp)}`);
  }
}
if (only?.includes('solo')) {
  console.log('BALANCE: each player alone, LUFS-I over 45 s, relative to the full band');
  const ins = ['kaz', 'ban', 'mut', 'jug', 'hum', 'stomp', 'clap', 'spoon', 'board', 'pot', 'pan', 'lid', 'can', 'seed'];
  for (const n of songs) { const out = []; let full = 0; for (const i of [null, ...ins]) { await grab('solo-' + n, ([n, i]) => window.session(45, [0.6, 0.8], (r, t) => { if (t === 0) { r.play(n); if (i) for (const k in r.player.chan) if (k !== i) r.player.chan[k].gain.value = 0; } }), [n, i]); const L = lufs('solo-' + n).I; if (!i) full = L; else if (Number.isFinite(L)) out.push(`${i} ${f1(L - full)}`); } console.log(`  ${n.padEnd(9)} ${f1(full)} | ${out.join('  ')}`); }
}
if (want('sfx')) {
  console.log('EFFECTS at default volume (sfx .8), as me / from another rootling 15 m away    peak dBFS, loudest 50 ms RMS dBFS, momentary LUFS, seconds audible');
  const k = await p.evaluate(() => window.kinds);
  for (const [grp, list] of [['ui', k.ui], ['ev', k.ev]]) for (const kind of list) {
    const one = async (me, dist, tag) => { const name = `${grp}-${kind}${tag}`, pw = { land: 12, bonk: 11, bounce: 15, launch: 17, shove: 9 }[kind] ?? 1, r = await grab(name, ([grp, kind, me, dist, pw]) => window.session(4.2, [0, 0.8], (rig, t) => { if (Math.abs(t - 0.2) < 0.012) { if (grp === 'ui') rig.ui(kind); else rig.onEvent({ kind, who: { id: me ? 0 : 5 }, x: 0, y: 0, z: 0, power: pw }, me, dist, 0.6); } }), [grp, kind, me, dist, pw]), s = stats(r.x); let e = r.x.length; while (e > 0 && Math.abs(r.x[e - 1]) < 0.003) e--; check(name, s, me ? 0.008 : 0.001); return { s, l: lufs(name), len: e / 2 / SR - 0.2 }; };
    const a = await one(true, 7, ''), o = grp === 'ev' ? await one(false, 15, '-far') : null; const bv = await look(`${grp}-${kind}`, grp === 'ui' ? 3.6 : 1.6);
    console.log(`  ${(grp + ' ' + kind).padEnd(16)} ${f1(dB(a.s.pk)).padStart(6)} ${f1(dB(a.s.loud)).padStart(6)} ${f1(a.l.M).padStart(6)} LUFS ${a.len.toFixed(2)}s${o ? `   | far ${f1(dB(o.s.pk)).padStart(6)} ${f1(dB(o.s.loud)).padStart(6)}` : ' '.repeat(24)}  ${bands(bv)}`);
  }
}
if (want('emote')) {
  console.log('EMOTES at default volume, as me / from another rootling 15 m away    peak dBFS, loudest 50 ms RMS, momentary LUFS, seconds audible');
  const names = ['hello', 'laugh', 'cry', 'angry', 'love', 'gg'], play = async (name, n, me, dist) => { const r = await grab(name, ([n, me, dist]) => window.session(2.5, [0, 0.8], (rig, t) => { if (Math.abs(t - 0.2) < 0.012) rig.emote(n, me, dist, 0.6); }), [n, me, dist]), s = stats(r.x); let e = r.x.length; while (e > 0 && Math.abs(r.x[e - 1]) < 0.003) e--; check(name, s, me ? 0.008 : 0.001); return `${f1(dB(s.pk)).padStart(6)} ${f1(dB(s.loud)).padStart(6)} ${f1(lufs(name).M).padStart(6)} LUFS ${(e / 2 / SR - 0.2).toFixed(2)}s`; };
  for (let n = 0; n < 6; n++) console.log(`  ${names[n].padEnd(8)} ${await play('em-' + names[n], n, true, 8)}   | far ${await play(`em-${names[n]}-far`, n, false, 15)}   ${bands(await look('em-' + names[n], 1.5))}`);
  // everybody mashing the button as fast as the server lets them, with and without the band
  const spam = (name, mus, people) => grab(name, ([mus, people]) => window.session(20, [mus, 0.8], (r, t, g) => { if (t === 0) { r.play('race'); for (let i = 0; i < 24; i++) (r.nextAt ??= [])[i] = 2 + g() * 0.9; } for (let i = 0; i < people; i++) if (t >= r.nextAt[i]) { r.nextAt[i] = t + 0.9 + g() * 0.05; r.emote(g.int(0, 5), false, g.range(5, 40), g.range(-1, 1)); } }), [mus, people]);
  const band = (await spam('em-band', 0.6, 0), lufs('em-band')), crowd = await spam('em-crowd', 0, 24), c = lufs('em-crowd'), both = await spam('em-both', 0.6, 24), l = lufs('em-both'); check('em-both', stats(both.x), 0.01); await look('em-both', 20);
  console.log(`  24 others spamming for 18 s: band ${f1(band.I)} LUFS, emotes alone ${f1(c.I)}, together ${f1(l.I)} (loudest 400 ms ${f1(l.M)}), peak ${f1(dB(stats(both.x).pk))}, most voices ${both.info.health.peakVoices}, dropped ${both.info.health.dropped}`); if (c.I > band.I) fail('emotes drown the band');
}
if (want("mix") || only?.includes("switch")) {
  console.log('STAMPEDE: hot race song + 24 rootlings, events per second, both volumes at 1');
  for (const rate of only?.includes("switch") ? [] : [40, 160]) { const { x, info } = await grab(`mix-${rate}`, (rate) => window.session(20, [1, 1], (r, t, g) => { if (t === 0) { r.play('race'); } r.setIntensity(1); for (let i = 0; i < rate * 0.025; i++) if (g() < 1) { const id = g.int(0, 23), kind = g.pick(window.kinds.ev); r.onEvent({ kind, who: { id }, x: 0, y: 0, z: 0, power: g.range(1, 20) }, id === 0, id === 0 ? 7 : g.range(5, 45), g.range(-1, 1)); } if (Math.abs(t - 8) < 0.012) r.ui('safe'); if (Math.abs(t - 14) < 0.012) r.ui('win'); }), rate), s = stats(x), l = lufs(`mix-${rate}`); check('mix', s, 0.01); console.log(`  ${rate}/s: peak ${f1(dB(s.pk))} dBFS, true peak ${f1(l.tp)}, ${f1(l.I)} LUFS, LRA ${f1(l.LRA)}, most voices ${info.health.peakVoices}, dropped ${info.health.dropped}, stolen ${info.health.stolen}`); if (info.health.peakVoices > 24) fail('too many voices'); await look(`mix-${rate}`, 12); }
  // a real round: 24 bots, events and camera distances recorded from the headless simulation (see trace.json)
  if (existsSync(`${dir}/trace.json`)) { const tr = JSON.parse(readFileSync(`${dir}/trace.json`)), { x, info } = await grab('mix-real', (tr) => window.session(40, [0.6, 0.8], (r, t) => { if (t === 0) { r.play('race'); tr.i = 0; } while (tr.i < tr.ev.length && tr.ev[tr.i][0] <= t) { const [, kind, id, me, dist, pan, power] = tr.ev[tr.i++]; r.onEvent({ kind, who: id < 0 ? null : { id }, x: 0, y: 0, z: 0, power }, me, dist, pan); } }), tr), s = stats(x), l = lufs('mix-real'); check('mix-real', s, 0.01); console.log(`  real round (${tr.ev.length} events in 40 s, busiest second ${tr.busy}): peak ${f1(dB(s.pk))}, ${f1(l.I)} LUFS, LRA ${f1(l.LRA)}, most voices ${info.health.peakVoices}, dropped ${info.health.dropped}, stolen ${info.health.stolen}`); await look('mix-real', 20);
    const part = async (n, who, mus) => { await grab('part-' + n, ([tr, who, mus]) => window.session(40, [mus, who ? 0.8 : 0], (r, t) => { if (t === 0) { r.play('race'); tr.i = 0; } while (tr.i < tr.ev.length && tr.ev[tr.i][0] <= t) { const [, kind, id, me, dist, pan, power] = tr.ev[tr.i++]; if (who !== 'all' && (who === 'me') !== me) continue; r.onEvent({ kind, who: id < 0 ? null : { id }, x: 0, y: 0, z: 0, power }, me, dist, pan); } }), [tr, who, mus]); return lufs('part-' + n); };
    const M = await part('music', '', 0.6), me = await part('me', 'me', 0), O = await part('crowd', 'crowd', 0); console.log(`    alone: music ${f1(M.I)} LUFS, crowd ${f1(O.I)}, my own effects ${f1(me.I)} (loudest 400 ms ${f1(me.M)})`); }
  const r = await grab('mix-switch', () => window.session(16, [0.6, 0.8], (r, t) => { const at = (q) => Math.abs(t - q) < 0.012; if (t === 0) r.play('menu'); if (at(4)) r.play('race'); if (at(8)) r.play('victory'); if (at(12)) r.play('none'); })); const tail = stats(r.x.subarray(Math.round(15.2 * SR) * 2)); check('switch', stats(r.x), 0.01); console.log(`  menu > race > victory > none: peak ${f1(dB(stats(r.x).pk))}, after none ${f1(dB(tail.pk))} dBFS`); await look('mix-switch', 16);
}
if (want('live')) {
  console.log('LIVE engine in the page'); await p.setContent('<button style="width:300px;height:200px">x</button>');
  await p.evaluate(async () => { const { AudioEngine } = await import('/src/audio/audio.ts'); const a = (window.A = new AudioEngine()); a.ui('click'); a.play('race'); a.onEvent({ kind: 'jump', who: null, x: 0, y: 0, z: 0, power: 1 }, true, 1, 0); addEventListener('pointerdown', () => a.unlock(), { once: true }); });
  await p.click('button'); await p.waitForTimeout(6000); const h1 = await p.evaluate(() => ({ state: window.A.ctx.state, t: window.A.ctx.currentTime, notes: window.A.rig.player.notes, clips: window.A.rig.clips.size, ...window.A.rig.health }));
  await p.evaluate(() => { window.A.play('final'); window.A.setIntensity(1); }); await p.waitForTimeout(5000); console.log('  ', JSON.stringify(h1)); console.log('  ', JSON.stringify(await p.evaluate(() => ({ track: window.A.rig.track, notes: window.A.rig.player.notes, dying: window.A.rig.dying.length, ...window.A.rig.health }))));
}
console.log(bad ? `${bad} FAILURES` : 'ALL CHECKS PASS'); await b.close(); process.exit(bad ? 1 : 0);
