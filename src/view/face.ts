import { Color, Matrix4, Vector3 } from 'three';
import { B } from './bones';
import type { Look } from './looks';
import { C, mix, shade, V, type Sculpt } from './sculpt';
import type { Body, Skin } from './veggies';

const INK = C('#2a130f'), WHITE = C('#ffffff'), SCLERA = C('#fffaf0'), MAW = C('#6b1524'), TONGUE = C('#ff7f8c'), TAU = Math.PI * 2;
type P2 = [number, number];
export interface FaceInfo { eyeN: [Vector3, Vector3]; hasEyes: [boolean, boolean] }

/** Sculpts the face straight onto the skin. Every alternative expression is present and hidden by scaling its bone to zero. */
export function buildFace(s: Sculpt, body: Body, skin: Skin, face: Look['face'], pos: Vector3[]): FaceInfo {
  const { eyeX, eyeY, eyeS } = body.spec, p = new Vector3(), n = new Vector3();
  const mouthY = eyeY - 0.125 * eyeS, lidCol = shade(C(skin.lid ?? skin.b), 0.86), info: FaceInfo = { eyeN: [V(0, 0, -1), V(0, 0, -1)], hasEyes: [true, true] };

  /** raised stroke that hugs the skin; x is world X */
  const stroke = (pts: P2[], w: number, col: Color = INK, lift = 0.012) => {
    const N = pts.length - 1, P: Vector3[] = [], Q: Vector3[] = []; for (const [x, y] of pts) { body.on(x, y, p, n); P.push(p.clone()); Q.push(n.clone()); }
    const t = new Vector3(), side = new Vector3(), hint = new Vector3(); for (const q of Q) hint.add(q);
    s.grid(3, N + 2, (u, v, o) => {
      const j = Math.round(v * (N + 2)), i = Math.min(N, Math.max(0, j - 1)), k = Math.round(u * 3); t.subVectors(P[Math.min(N, i + 1)], P[Math.max(0, i - 1)]).normalize(); side.crossVectors(Q[i], t);
      const cap = j === 0 || j === N + 2, W = cap ? w * 0.45 : w; o.p.copy(P[i]).addScaledVector(side, [-1, -0.62, 0.62, 1][k] * W).addScaledVector(Q[i], (k === 1 || k === 2) && !cap ? lift : -0.003);
      if (cap) o.p.addScaledVector(t, j === 0 ? -w * 0.8 : w * 0.8); o.c = col; o.g = 0.5;
    }); s.end(hint);
  };
  /** filled shape on the skin */
  const patch = (cx: number, cy: number, edge: (a: number) => P2, col: (a: number, r: number) => Color, lift = 0.008, nu = 16, nv = 2, g = 0.35) => {
    body.on(cx, cy, p, n); const hint = n.clone();
    s.grid(nu, nv, (u, v, o) => { const a = u * TAU, [x, y] = edge(a); body.on(cx + x * v, cy + y * v, o.p, n); o.p.addScaledVector(n, v > 0.99 ? -0.003 : lift); o.c = col(a, v); o.g = g; }); s.end(hint);
  };
  const line = (n0: number, f: (k: number) => P2) => Array.from({ length: n0 + 1 }, (_, i) => f(i / n0));

  for (const i of [0, 1]) {
    const sd = i ? 1 : -1, big = face === 'derpy' ? (i ? 0.78 : 1.2) : 1, k = eyeS * big, rx = 0.104 * k, ry = 0.136 * k, rz = 0.044 * k, ex = sd * eyeX, ey = eyeY + (face === 'derpy' ? (i ? 0.02 : -0.01) : 0);
    body.on(ex, ey, p, n); const at = p.clone(), N = n.clone().lerp(V(0, 0, -1), 0.22).normalize(), U = V(0, 1, 0).addScaledVector(N, -N.y).normalize(), R = new Vector3().crossVectors(U, N);
    info.eyeN[i] = N; for (const b of [B.eyeL, B.pupL, B.swirlL, B.arcL, B.sqzL]) pos[b + i] = at.clone(); pos[B.browL + i] = body.on(ex, ey + ry + 0.05, p) && p.clone();
    info.hasEyes[i] = face !== 'shades' && !(face === 'wink' && i === 1);
    const M = new Matrix4().makeBasis(R, U, N).setPosition(at.clone().addScaledVector(N, -0.015));

    if (info.hasEyes[i]) {
      s.m.copy(M); s.rigid(B.eyeL + i); const dome = (x: number, y: number, grow: number) => rz * grow * Math.sqrt(Math.max(0, 1 - (x / (rx * grow)) ** 2 - (y / (ry * grow)) ** 2));
      const cap = (cx: number, cy: number, ax: number, ay: number, lift: number, nu: number, nv: number, col: (x: number, y: number, r: number) => Color, g: number, skirt = 0) => {
        s.grid(nu, nv, (u, v, o) => { const a = u * TAU, x = Math.cos(a) * v, y = Math.sin(a) * v, X = cx + x * ax, Y = cy + y * ay; o.p.set(X, Y, v > 0.99 && skirt ? -skirt : dome(X, Y, 1) + lift * (1 - 0.35 * v * v)); o.c = col(x, y, v); o.g = g; }); s.end(N);
      };
      const rim = shade(C(skin.lid ?? skin.b), 0.55);
      cap(0, 0, rx * 1.09, ry * 1.07, 0, 18, 1, () => rim, 0.6, 0.006);
      cap(0, 0, rx, ry, 0.006, 18, 3, () => SCLERA, 0.12, 0.004);
      s.rigid(B.pupL + i);
      // big dark pupil, warm glow pooled at the bottom like light through a marble
      const derp = face === 'derpy', inX = (derp ? -0.16 : 0.1) * sd * rx, inY = derp ? (i ? 0.12 : -0.14) * ry : face === 'sleepy' ? -0.1 * ry : -0.02 * ry, glow = C(face === 'fierce' ? '#c24a1a' : '#a4582a'), dk = C('#1d0b0a');
      cap(inX, inY, rx * (derp ? 0.7 : 0.81), ry * (derp ? 0.7 : 0.83), 0.019, 18, 3, (_x, y, r) => (y < -0.2 && r > 0.3 && r < 0.99 ? mix(dk, glow, (-y - 0.15) * 1.25) : dk), 0.07);
      const hl = (x: number, y: number, r: number) => cap(inX + x * rx, inY + y * ry, r * 0.92, r, 0.028, 10, 1, () => WHITE, 0);
      hl(-0.3, 0.34, 0.031 * k); hl(0.27, -0.28, 0.0145 * k);
      s.rigid(B.eyeL + i);
      if (face === 'sleepy' || face === 'fierce') {
        const cut = (x: number) => (face === 'sleepy' ? 0.3 - 0.34 * x * x + 0.16 * x * sd : 0.5 - 0.42 * x * sd), G = 1.12;
        const lid = (x: number, y: number, o: Vector3) => o.set(x * rx * G, y * ry * G, Math.max(-0.004, rz * 1.0 * Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 0.036 * Math.sqrt(Math.max(0, 1 - x * x - y * y))));
        s.grid(12, 4, (u, v, o) => { const x = -Math.cos(u * Math.PI) * 0.995, e = Math.sqrt(1 - x * x), c0 = Math.min(cut(x), e); lid(x, c0 + (e - c0) * v, o.p); o.c = v < 0.1 ? shade(lidCol, 0.8) : lidCol; o.g = 0.8; }); s.end(N);
        s.grid(12, 1, (u, v, o) => { const x = -Math.cos(u * Math.PI) * 0.995, e = Math.sqrt(1 - x * x), c0 = Math.max(-e, Math.min(cut(x), e)); lid(x, Math.max(-e, c0 - v * 0.13), o.p); o.p.z += v ? 0 : 0.003; o.c = INK; o.g = 0.6; }); s.end(N);
      }
      // dizzy spiral
      s.rigid(B.swirlL + i); const turns = 2.1;
      s.grid(1, 18, (u, v, o) => { const a = v * turns * TAU, r = 0.09 + v * 0.8, w = 0.085 * (v > 0.96 ? 0.3 : 1), q = r + (u - 0.5) * 2 * w; o.p.set(Math.cos(a) * q * rx, Math.sin(a) * q * rx * 1.1, 0); o.p.z = dome(o.p.x, o.p.y, 1) + 0.016; o.c = INK; }); s.end(N);
      s.m.identity();
    }
    // closed happy arc, squeezed chevron and brow
    s.rigid(B.arcL + i); stroke(line(8, (q) => [ex + (q - 0.5) * 0.17 * eyeS, ey - 0.035 * eyeS + 0.085 * eyeS * Math.sin(q * Math.PI)]), 0.019 * eyeS);
    if (face !== 'shades') { s.rigid(B.sqzL + i); stroke([[ex + sd * 0.07 * eyeS, ey + 0.066 * eyeS], [ex + sd * 0.01, ey + 0.03 * eyeS], [ex - sd * 0.062 * eyeS, ey], [ex + sd * 0.01, ey - 0.03 * eyeS], [ex + sd * 0.07 * eyeS, ey - 0.066 * eyeS]], 0.0205 * eyeS); }
    s.rigid(B.browL + i); stroke(line(4, (q) => [ex + (q - 0.5) * 0.15 * eyeS, ey + ry + 0.05 + 0.014 * Math.sin(q * Math.PI)]), face === 'fierce' ? 0.021 : 0.015);
  }

  // mouths
  body.on(0, mouthY, p); pos[B.mouth] = p.clone(); pos[B.mouthO] = p.clone(); pos[B.frown] = p.clone(); s.rigid(B.mouth);
  const smile = (w: number, d: number, x0 = 0, tilt = 0, k = 0.0125) => stroke(line(8, (q) => [x0 + (q - 0.5) * w, mouthY + d * (4 * (q - 0.5) ** 2) - d * 0.5 + (q - 0.5) * tilt]), k);
  const maw = (w: number, h: number, y0 = mouthY) => {
    patch(0, y0, (a) => [Math.cos(a) * w, (Math.sin(a) > 0 ? 0.12 : 1) * Math.sin(a) * h + 0.3 * h * Math.cos(a) ** 2], (_a, r) => (r > 0.99 ? INK : MAW), 0.007, 16, 2);
    patch(0, y0 - h * 0.66, (a) => [Math.cos(a) * w * 0.56, Math.sin(a) * h * 0.27], () => TONGUE, 0.0125, 10, 1, 0.3);
  };
  if (face === 'happy') maw(0.062 * eyeS, 0.068 * eyeS, mouthY + 0.012);
  else if (face === 'sleepy') { patch(0, mouthY - 0.012, (a) => [Math.cos(a) * 0.027, Math.sin(a) * 0.022], (_a, r) => (r > 0.99 ? INK : MAW), 0.007, 10, 1); }
  else if (face === 'fierce') { smile(0.13 * eyeS, 0.02, 0, 0.012, 0.014); patch(0.036, mouthY - 0.014, (a) => [Math.cos(a) * 0.015, Math.sin(a) * 0.021 - 0.006], () => WHITE, 0.018, 8, 1, 0.3); }
  else if (face === 'derpy') { smile(0.12 * eyeS, 0.034, 0.005, -0.02, 0.013); patch(-0.018, mouthY - 0.05, (a) => [Math.cos(a) * 0.033, Math.sin(a) * 0.044], (_a, r) => (r > 0.99 ? shade(TONGUE, 0.8) : TONGUE), 0.017, 12, 1, 0.25); }
  else if (face === 'wink') { stroke(line(10, (q) => [(q - 0.5) * 0.13 * eyeS, mouthY - 0.026 * Math.abs(Math.sin(q * TAU)) + 0.008]), 0.0125); patch(0, mouthY - 0.036, (a) => [Math.cos(a) * 0.022, Math.sin(a) * 0.022], () => TONGUE, 0.012, 10, 1, 0.3); }
  else smile(0.115 * eyeS, 0.024, -0.012, 0.03, 0.0135);
  s.rigid(B.mouthO); patch(0, mouthY - 0.018, (a) => [Math.cos(a) * 0.05 * eyeS, Math.sin(a) * 0.058 * eyeS], (_a, r) => (r > 0.99 ? INK : MAW), 0.009, 14, 2); patch(0, mouthY - 0.05 * eyeS, (a) => [Math.cos(a) * 0.03 * eyeS, Math.sin(a) * 0.018 * eyeS], () => TONGUE, 0.0145, 10, 1, 0.3);
  s.rigid(B.frown); stroke(line(10, (q) => [(q - 0.5) * 0.125 * eyeS, mouthY - 0.02 - 0.03 * (4 * (q - 0.5) ** 2) + 0.007 * Math.sin(q * 18)]), 0.0135);

  // sunglasses wrap the skin so they fit any girth
  pos[B.shades] = body.on(0, eyeY, p) && p.clone();
  if (face === 'shades') {
    s.rigid(B.shades); const frame = C('#ffb52e'), lens = C('#1b1420');
    for (const sd of [-1, 1]) {
      const w = 0.142 * eyeS, h = 0.1 * eyeS, cx = sd * (eyeX * 0.98), cy = eyeY - 0.005, sq = (a: number, k: number): P2 => { const c = Math.cos(a), q = Math.sin(a), e = 0.62; return [Math.sign(c) * Math.abs(c) ** e * w * k, Math.sign(q) * Math.abs(q) ** e * h * k * (q < 0 ? 1.08 : 1) + sd * c * 0.012]; };
      patch(cx, cy, (a) => sq(a, 1.17), () => frame, 0.034, 14, 1, 0.3); s.grid(14, 3, (u, v, o) => { const [x, y] = sq(u * TAU, 1.17); body.on(cx + x, cy + y, o.p, n); o.p.addScaledVector(n, [-0.01, 0.03, 0.044, 0.04][Math.round(v * 3)]); if (v > 0.6) { const [x2, y2] = sq(u * TAU, v > 0.9 ? 0.95 : 1.08); body.on(cx + x2, cy + y2, o.p, n); o.p.addScaledVector(n, v > 0.9 ? 0.036 : 0.046); } o.c = frame; o.g = 0.3; }); s.end();
      patch(cx, cy, (a) => sq(a, 0.98), () => lens, 0.052, 14, 2, 0.05);
      for (const [dx, ww] of [[0.035, 0.016], [-0.005, 0.007]]) { body.on(cx, cy, p, n); const hint = n.clone(); s.grid(1, 3, (u, v, o) => { const y = (v - 0.5) * h * 1.25, x = dx + y * 0.5 + (u - 0.5) * 2 * ww; body.on(cx + x, cy + y, o.p, n); o.p.addScaledVector(n, 0.057); o.c = C('#d8c9ff'); o.g = 0.3; }); s.end(hint); }
      const temple: Vector3[] = []; for (let i = 0; i <= 6; i++) { const th = sd * (0.62 + i * 0.16), t = body.tAt(eyeY + 0.025); body.at(th, t, p); body.normal(th, t, n); temple.push(p.clone().addScaledVector(n, 0.024)); } s.tube(temple, 4, (q) => (q > 0.99 ? 0.004 : 0.016), () => frame, 0.35); s.end();
    }
    stroke(line(3, (q) => [(q - 0.5) * 0.12, eyeY + 0.02]), 0.018, frame, 0.045);
  }
  return info;
}
