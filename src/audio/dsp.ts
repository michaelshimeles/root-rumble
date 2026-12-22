import { makeRng, type Rng } from '../core/rng';

/** Offline sound painting. Everything the game plays is rendered here into plain sample arrays, so it runs (and is testable) in Node. */
export type Buf = Float32Array<ArrayBuffer>;
export type Fn = (t: number) => number;
type Val = Fn | number;
const TAU = Math.PI * 2;
const fn = (v: Val): Fn => (typeof v === 'number' ? () => v : v);

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** exponential glide a -> b with time constant tau */
export const sweep = (a: number, b: number, tau: number): Fn => (t) => b + (a - b) * Math.exp(-t / tau);
export const line = (a: number, b: number, dur: number): Fn => (t) => a + (b - a) * Math.min(1, t / dur);
/** linear attack, exponential decay */
export const ad = (a: number, d: number, g = 1): Fn => (t) => g * (t < a ? t / a : Math.exp(-(t - a) / d));
/** swell up over a, hold, fall over r; total length dur */
export const hump = (a: number, r: number, dur: number, g = 1): Fn => (t) => g * Math.max(0, Math.min(1, t / a, (dur - t) / r));

/** Topology-preserving state variable filter: stable under fast sweeps. */
class Svf {
  private a1 = 0; private a2 = 0; private a3 = 0; private k = 1; private s1 = 0; private s2 = 0;
  constructor(private sr: number) {}
  set(f: number, q: number) {
    const g = Math.tan(Math.PI * Math.min(0.45, Math.max(10, f) / this.sr)); this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
  }
  run(x: number, type: FType) {
    const v3 = x - this.s2, v1 = this.a1 * this.s1 + this.a2 * v3, v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2;
    return type === 'lp' ? v2 : type === 'bp' ? v1 * this.k : x - this.k * v1 - v2;
  }
}
export type FType = 'lp' | 'bp' | 'hp';

export class Pad {
  out: Buf; rng: Rng;
  constructor(readonly sr: number, sec: number, seed: number) { this.out = new Float32Array(Math.ceil(sec * sr)); this.rng = makeRng(seed * 7919 + 17); }

  /** Runs f(t, i) over a time span with a 3 ms fade at the end so nothing clicks. */
  private paint(at: number, dur: number, f: (t: number) => number) {
    const { out, sr } = this, i0 = Math.max(0, Math.round(at * sr)), n = Math.min(out.length - i0, Math.round(dur * sr)), fade = 0.003 * sr;
    for (let i = 0; i < n; i++) { const y = f(i / sr); out[i0 + i] += n - i < fade ? (y * (n - i)) / fade : y; }
  }
  /** Sine with optional harmonic amplitudes h[0..]. */
  tone(at: number, dur: number, f: Val, a: Fn, h: number[] = [1]) {
    const F = fn(f), dt = 1 / this.sr; let ph = this.rng() * 0.02;
    this.paint(at, dur, (t) => { ph += F(t) * dt; let s = 0; for (let k = 0; k < h.length; k++) s += h[k] * Math.sin(TAU * ph * (k + 1)); return s * a(t); });
  }
  /** Struck object: decaying partials [freq, amp, decay seconds]. */
  modes(at: number, g: number, list: [number, number, number][]) {
    for (const [f, a, d] of list) {
      if (f > this.sr * 0.45) continue;
      const w = (TAU * f) / this.sr, r = Math.exp(-1 / (d * this.sr)), c = 2 * r * Math.cos(w), r2 = r * r; let y1 = 0, y2 = -Math.sin(w) / r;
      this.paint(at, Math.min(d * 7, this.out.length / this.sr), () => { const y = c * y1 - r2 * y2; y2 = y1; y1 = y; return y * a * g; });
    }
  }
  noise(at: number, dur: number, type: FType, f: Val, q: number, a: Fn) {
    const F = fn(f), flt = new Svf(this.sr), r = this.rng; let n = 0;
    this.paint(at, dur, (t) => { if ((n++ & 15) === 0) flt.set(F(t), q); return flt.run(r() * 2 - 1, type) * a(t); });
  }
  /** Little cartoon throat: saw source through moving vowel formants [F1, F2]. */
  voice(at: number, dur: number, f: Fn, a: Fn, vowels: [number, number][], rasp = 0.12) {
    const b1 = new Svf(this.sr), b2 = new Svf(this.sr), b3 = new Svf(this.sr), dt = 1 / this.sr, r = this.rng, m = vowels.length - 1; let ph = 0, n = 0;
    this.paint(at, dur, (t) => {
      if ((n++ & 15) === 0) {
        const u = Math.min(m, (t / dur) * m), i = Math.min(Math.max(0, m - 1), Math.floor(u)), k = u - i, A = vowels[i], B = vowels[Math.min(m, i + 1)];
        b1.set(A[0] + (B[0] - A[0]) * k, 5); b2.set(A[1] + (B[1] - A[1]) * k, 7); b3.set(3900, 5);
      }
      const inc = f(t) * dt; ph += inc; if (ph >= 1) ph -= 1;
      const x = saw(ph, inc) + (r() * 2 - 1) * rasp;
      return (b1.run(x, 'bp') + b2.run(x, 'bp') * 0.8 + b3.run(x, 'bp') * 0.22 + x * 0.05) * a(t);
    });
  }
  /** Karplus-Strong string on a banjo head. bright 0..1, t60 = ring time. */
  pluck(at: number, midi: number, g = 1, t60 = 0.9, bright = 0.6, thock = 1) {
    const { sr, rng: r } = this, f = hz(midi), P = sr / f, S = 0.5 - bright * 0.36, D = P - S, N = Math.floor(D - 0.2), d = D - N, C = (1 - d) / (1 + d);
    const len = Math.min(Math.round((t60 * 1.25 + 0.05) * sr), this.out.length - Math.round(at * sr)); if (len <= 0) return;
    const rho = 10 ** (-3 / (f * t60)), line = new Float32Array(N + 1), ex = new Float32Array(N), y = new Float32Array(len);
    // excitation: noise softened by pick hardness, then notched at the picking point
    let lp = 0; const soft = 0.25 + bright * 0.6, pick = Math.max(1, Math.round(N * 0.14));
    for (let i = 0; i < N; i++) { lp += soft * ((r() * 2 - 1) * 0.75 + (i < N * 0.5 ? 0.35 : -0.35) - lp); ex[i] = lp; }
    let w = 0, x1 = 0, ax = 0, ay = 0;
    for (let i = 0; i < len; i++) {
      const old = line[w], lpd = (1 - S) * old + S * x1; x1 = old;
      const ap = C * lpd + ax - C * ay; ax = lpd; ay = ap;
      const e = i < N ? ex[i] - 0.85 * ex[(i - pick + N) % N] : 0, v = e + rho * ap;
      line[w] = v; w = w + 1 >= N ? 0 : w + 1; y[i] = v;
    }
    const body: [number, number, number][] = [[310, 2.5, 0.6], [760, 2.2, 0.85], [1850, 1.6, 1], [3400, 1.3, 0.7]], fs = body.map(([bf, q]) => { const s = new Svf(sr); s.set(bf, q); return s; });
    let i = 0; const cut = len / sr;
    this.paint(at, cut, () => { const x = y[i++]; let s = x * 0.35; for (let k = 0; k < 4; k++) s += fs[k].run(x, 'bp') * body[k][2]; return s * g * 0.5; });
    if (thock) { this.noise(at, 0.03, 'bp', 1300, 1.2, ad(0.0006, 0.005, 0.5 * g * thock)); this.modes(at, 0.12 * g * thock, [[f < 300 ? 290 : 420, 1, 0.022]]); }
  }
  /** Kazoo: hum through a wax-paper buzz. dark 0..1 closes it down to a farmhand humming along. */
  kazoo(at: number, midi: number | Fn, dur: number, g = 1, dark = 0, scoop = 1.2, atk = 0.018) {
    const { sr, rng: r } = this, M = typeof midi === 'number' ? () => midi : midi, f0 = hz(M(dur * 0.5)), T = 1024;
    const pk = (f: number, c: number, w: number) => 1 / (1 + ((f - c) / w) ** 2), K = Math.max(1, Math.min(28, Math.floor(9500 / f0))), A = new Float32Array(T + 1), B = new Float32Array(T + 1);
    for (let k = 1; k <= K; k++) {
      const f = f0 * k, roll = 1 / (1 + (f / 4300) ** 4), a = k ** -1.7, b = k ** -0.5 * (pk(f, 820, 420) + 0.75 * pk(f, 1900, 520) + 0.32 * pk(f, 3100, 700) + 0.1) * roll;
      for (let i = 0; i <= T; i++) { const s = Math.sin((TAU * k * i) / T + k * k * 0.35); A[i] += a * s; B[i] += b * s; }
    }
    const buzz = new Svf(sr), p1 = r() * TAU, p2 = r() * TAU, vib = 0.16 + r() * 0.1, rate = 5.1 + r() * 0.7, rel = Math.min(0.05, dur * 0.3); let ph = r(); buzz.set(3300, 0.9);
    this.paint(at, dur, (t) => {
      const v = vib * Math.min(1, Math.max(0, t - 0.16) / 0.25), m = M(t) - scoop * Math.exp(-t / 0.028) + v * Math.sin(TAU * rate * t) + 0.05 * Math.sin(TAU * 2.7 * t + p1) + 0.03 * Math.sin(TAU * 7.3 * t + p2);
      ph += hz(m) / sr; if (ph >= 1) ph -= 1;
      const x = ph * T, i = x | 0, k = x - i, a = A[i] + (A[i + 1] - A[i]) * k, b = B[i] + (B[i + 1] - B[i]) * k, open = (1 - dark) * (0.55 + 0.45 * Math.min(1, t / 0.06));
      const rasp = buzz.run(r() * 2 - 1, 'bp') * (ph < 0.3 ? 0.4 : 0.03) * (1 - dark * 0.8), e = Math.min(1, t / atk) * (0.78 + 0.22 * Math.exp(-t / 0.12)) * Math.min(1, Math.max(0, dur - t) / rel);
      return g * e * Math.tanh(0.9 * (a * (1 - open) * 0.7 + b * open * 0.8 + rasp * 0.5));
    });
  }
  /** Breath across a stoneware jug: scooped, round, a little spit at the front. */
  jug(at: number, midi: number, dur: number, g = 1) {
    const f = hz(midi), rel = Math.min(0.06, dur * 0.3), e: Fn = (t) => Math.min(1, t / 0.014) * (0.42 + 0.58 * Math.exp(-t / 0.2)) * Math.min(1, Math.max(0, dur - t) / rel), dt = 1 / this.sr; let ph = 0;
    this.paint(at, dur, (t) => {
      ph += f * 2 ** ((-3.2 * Math.exp(-t / 0.018) + 0.12 * Math.sin(t * 27)) / 12) * dt; const p = TAU * ph;
      return g * e(t) * 0.8 * Math.tanh(1.5 * (0.85 * Math.sin(p) + 0.55 * Math.sin(2 * p + 0.4) + 0.34 * Math.sin(3 * p + 1) + 0.18 * Math.sin(4 * p) + 0.09 * Math.sin(5 * p + 2)));
    });
    this.noise(at, dur, 'bp', f * 3.02, 5, (t) => 0.5 * g * e(t)); this.noise(at, 0.05, 'lp', 900, 0.8, ad(0.002, 0.012, 0.6 * g));
  }

  /** Block DC, trim the silent tail, set perceived loudness (K-weighted 40 ms peak, linear) with a hard cap on sample peak. */
  done(loud: number, cap = 0.95): Buf {
    let x = this.out, end = x.length; const sr = this.sr, R = Math.exp((-TAU * 24) / sr); let x1 = 0, y1 = 0;
    for (let i = 0; i < x.length; i++) { const y = x[i] - x1 + R * y1; x1 = x[i]; y1 = y; x[i] = y; }
    let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i])); if (!(pk > 0)) return x;
    while (end > 64 && Math.abs(x[end - 1]) < pk * 0.0012) end--;
    x = x.slice(0, end); const fo = Math.round(Math.min(end * 0.2, 0.12 * sr)), k = Math.min(loud / Math.max(1e-6, loudness(x, sr)), cap / pk);
    for (let i = 0; i < end; i++) x[i] *= k * Math.min(1, i / 12) * Math.min(1, (end - i) / fo) ** 1.5;
    return x;
  }
}
/** band-limited saw (polyBLEP) */
function saw(p: number, d: number) {
  let v = 2 * p - 1; if (d <= 0) return v;
  if (p < d) { const t = p / d; v -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1; }
  return v;
}
/** Loudest 40 ms of a clip after ITU-R BS.1770 K-weighting, linear RMS. */
export function loudness(x: Buf, sr: number) {
  let a1 = 0, a2 = 0, b1 = 0, b2 = 0, ms = 0, best = 0; const k = 1 - Math.exp(-1 / (0.04 * sr));
  for (let i = 0; i < x.length; i++) {
    const w = x[i] + 1.69065929 * a1 - 0.73248077 * a2, s = 1.53512486 * w - 2.69169619 * a1 + 1.19839281 * a2; a2 = a1; a1 = w;
    const v = s + 1.99004745 * b1 - 0.99007225 * b2, y = v - 2 * b1 + b2; b2 = b1; b1 = v;
    ms += k * (y * y - ms); if (ms > best) best = ms;
  }
  return Math.sqrt(best);
}
