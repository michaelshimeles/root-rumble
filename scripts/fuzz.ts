/**
 * Headless monkey players: npx tsx scripts/fuzz.ts <level|all> [--secs 45] [--per 1] [--seed 1] [--top 6] [--at x,y,z]
 * `secs` is wall time per process, `per` processes per level (all levels run in parallel, at most 16 processes).
 * `--at` drops every monkey near one point, to study a single spot.
 * Counts are "natural+dropped": natural = got there by playing, dropped = started from a random point in the air.
 */
import { spawn } from 'node:child_process';
import { Vector3 } from 'three';
import { Round, STEP } from '../src/game/round';
import { makeRng } from '../src/core/rng';
import { Collider } from '../src/physics/collider';
import { noInput, type Character, type Input } from '../src/physics/character';
import type { LevelDef } from '../src/levels/types';

const A = process.argv.slice(2), num = (k: string, d: number) => { const i = A.indexOf('--' + k); return i < 0 ? d : +A[i + 1]; };
const ALL = ['sprinkler', 'rollingpin', 'windmill', 'pond', 'breakfast', 'salad', 'whack', 'sunbeam', 'soup', 'beanstalk'];
const SECS = num('secs', 45), PER = num('per', 1), SEED = num('seed', 1), TOP = num('top', 6), N = 24;
const AT = A.includes('--at') ? A[A.indexOf('--at') + 1].split(',').map(Number) : null;

interface Spot { cat: string; n: number; drop: number; at: string; note: string; key: string }
interface Result { id: string; rain: number; min: number; finishes: number; falls: number; spots: Spot[] }

// ---------------------------------------------------------------- parent: fan out and merge
if (!A.includes('--child')) {
  const ids = !A[0] || A[0] === 'all' || A[0].startsWith('--') ? ALL : A[0].split(',');
  const jobs = ids.flatMap((id) => Array.from({ length: PER }, (_, k) => ({ id, seed: SEED + k * 1000 }))), res: Result[] = [];
  const run = (j: { id: string; seed: number }) => new Promise<void>((ok) => {
    const args = ['tsx', 'scripts/fuzz.ts', j.id, '--child', '--secs', '' + SECS, '--seed', '' + j.seed, ...(AT ? ['--at', AT.join(',')] : [])];
    const p = spawn('npx', args, { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
    p.stdout.on('data', (d) => (s += d)); p.on('close', () => { try { res.push(JSON.parse(s.slice(s.indexOf('{"id"')))); } catch { console.log(j.id, 'CRASHED', s.slice(0, 400)); } ok(); });
  });
  await Promise.all(Array.from({ length: 16 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await run(j); }));
  for (const id of ids) {
    const rs = res.filter((r) => r.id === id), m = new Map<string, Spot>(); if (!rs.length) continue;
    for (const r of rs) for (const s of r.spots) { const o = m.get(s.key); if (o) { o.n += s.n; o.drop += s.drop; } else m.set(s.key, s); }
    const sum = (k: 'min' | 'finishes' | 'falls' | 'rain') => rs.reduce((a, r) => a + r[k], 0);
    console.log(`\n== ${id}: ${sum('min').toFixed(0)} character-minutes, ${sum('falls')} falls, ${sum('finishes')} finishes, rim drops ${(sum('rain') * 100).toFixed(0)}% covered`);
    for (const cat of [...new Set([...m.values()].map((s) => s.cat))].sort()) {
      const l = [...m.values()].filter((s) => s.cat === cat).sort((a, b) => b.n * 3 + b.drop - a.n * 3 - a.drop);
      console.log(`  ${cat}: ${l.reduce((a, s) => a + s.n, 0)}+${l.reduce((a, s) => a + s.drop, 0)} in ${l.length} spots`);
      if (!cat.startsWith('zz') || A.includes('--all')) for (const s of l.slice(0, TOP)) console.log(`     ${s.n}+${s.drop} @ ${s.at} ${s.note}`);
    }
  }
  process.exit(0);
}

// ---------------------------------------------------------------- child: one level
const id = A[0], def: LevelDef = (await import(`../src/levels/${id}.ts`)).default, rng = makeRng(SEED * 97 + 11), rnd = () => rng();
const race = def.kind === 'race', spots = new Map<string, Spot>(); let steps = 0, finishes = 0, falls = 0;
const f1 = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
function note(cat: string, p: { x: number; y: number; z: number }, natural: boolean, text = '', key = '') {
  const k = `${cat}|${key || [p.x, p.y, p.z].map((v) => Math.round(v / 3)).join()}`;
  let s = spots.get(k); if (!s) spots.set(k, (s = { cat, n: 0, drop: 0, at: f1(p), note: text, key: k })); if (natural) s.n++; else s.drop++;
}

type Style = 'rain' | 'rand' | 'wall' | 'back' | 'edge' | 'fwd' | 'cut' | 'idle' | 'home' | 'escape';
interface Monkey {
  c: Character; inp: Input; style: Style; natural: boolean; left: number; seg: number; dx: number; dz: number; jump: number; dive: number; plant: boolean; node: number;
  hx: number; hy: number; hz: number; still: number; from: Vector3; esc: number; far: number; home: number; stand: Collider | null; standT: number;
  inside: number; air: number; miss: string; hang: Vector3; hangT: number; crackT: number; honest: boolean; lastD: number; lastP: Vector3; lastT: number; thrown: boolean; cp: number; idleT: number; oob: boolean; cd: number;
}
const _s = new Vector3(), _s2 = new Vector3(), rain: Vector3[] = []; let rained = 0;
const styles: Style[] = ['rand', 'rand', 'wall', 'back', 'edge', 'fwd', 'fwd', 'fwd', 'cut', 'cut'], end = performance.now() + SECS * 1000;

for (let game = 0; performance.now() < end; game++) {
  const R = new Round(def, Array.from({ length: N }, (_, i) => ({ id: i, name: 'm' + i, isBot: false, skill: 0 })), N + 1, SEED + game), L = R.level, W = L.world, any = R as any;
  any.judge = () => {}; // nobody wins, the round just runs its full time
  if (!race) any.fell = (c: Character) => { c.falls++; c.active = false; c.respawnT = 0.7; W.emit('fall', c, 1); };
  for (let i = 0; i < 60; i++) R.step(); R.start(); W.events.length = 0;

  // --- how far is it to the finish, along the bots' route
  const nav = L.nav, D = nav.map(() => Infinity), next = nav.map((n, i) => (n.next ?? [i + 1]).filter((j) => j < nav.length)), len = (a: number, b: number) => Math.hypot(nav[a].x - nav[b].x, nav[a].y - nav[b].y, nav[a].z - nav[b].z);
  if (race) { const F = L.finish!; let e = 0; nav.forEach((n, i) => { if (Math.hypot(n.x - F.x, n.z - F.z) < Math.hypot(nav[e].x - F.x, nav[e].z - F.z)) e = i; }); D[e] = 0; for (let k = 0; k < nav.length; k++) nav.forEach((_, i) => { for (const j of next[i]) D[i] = Math.min(D[i], D[j] + len(i, j)); }); }
  /** distance left at p, or -1 when p is not on the course */
  const progress = (p: Vector3, rad = 2.6, up = 1.4) => {
    let best = rad, d = -1;
    for (let i = 0; i < nav.length; i++) for (const j of next[i]) {
      const a = nav[i], b = nav[j], ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z, l2 = ex * ex + ez * ez, t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / l2));
      if (Math.abs(p.y - a.y - ey * t) > up) continue; const q = Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t); if (q < best && Number.isFinite(D[j])) { best = q; d = D[j] + (1 - t) * len(i, j); }
    }
    return d;
  };
  const cpD = L.checkpoints.map((k) => progress(new Vector3(k.x, k.y, k.z), 9, 3)), cpAt = (d: number) => { let r = -1; cpD.forEach((x, i) => { if (x >= 0 && d <= x + 1) r = i; }); return r; };
  const lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9); for (const c of W.colliders) if (!c.sensor && Math.abs(c.pos.x) + Math.abs(c.pos.y) + Math.abs(c.pos.z) < 1000 && c.max.x - c.min.x < 200) { lo.min(c.min); hi.max(c.max); }
  const solid = W.colliders.filter((c) => !c.sensor && Math.abs(c.pos.x) + Math.abs(c.pos.z) < 1000);

  // --- drop points along the rim of everything solid, where the cracks are
  if (!rain.length) {
    const seen = new Set<string>(), put = (x: number, y: number, z: number) => { const k = `${Math.round(x / 0.45)},${Math.round(y / 0.7)},${Math.round(z / 0.45)}`; if (seen.has(k) || y < L.killY + 1) return; seen.add(k); if (!solid.some((s) => s.distance(_s.set(x, y + 0.45, z), _s2) < 0.3 || s.distance(_s.set(x, y + 0.95, z), _s2) < 0.3)) rain.push(new Vector3(x, y, z)); };
    for (const k of solid) for (const o of [0.15, 0.45, 0.8]) { const x0 = k.min.x - o, x1 = k.max.x + o, z0 = k.min.z - o, z1 = k.max.z + o, y = k.max.y - 0.25; for (let x = x0; x <= x1; x += 0.45) { put(x, y, z0); put(x, y, z1); } for (let z = z0; z <= z1; z += 0.45) { put(x0, y, z); put(x1, y, z); }
      if (k.shape.type !== 'box') { const R0 = (k.max.x - k.min.x) / 2 + o; for (let a = 0; a < 6.28; a += 0.45 / R0) put(k.pos.x + Math.cos(a) * R0, y, k.pos.z + Math.sin(a) * R0); } }
    for (let i = rain.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rain[i], rain[j]] = [rain[j], rain[i]]; }
  }

  // --- respawn check: everybody stands still at every checkpoint for 3 s, at different times
  if (game % 6 === 0 && !AT && def.kind !== 'survival') {
    const M = L.checkpoints.length + 1;
    for (let k = 0; k < M * 2; k++) {
      const where = new Map<number, number>(), begun = new Map<number, Vector3>(), bad = new Set<number>(); W.events.length = 0;
      for (const c of R.chars) { const i = ((c.id + k) % M) - 1; c.checkpoint = i; c.eliminated = c.finished = false; where.set(c.id, i); R.respawn(c); begun.set(c.id, c.pos.clone()); R.inputs.set(c.id, noInput()); }
      W.events.length = 0;
      for (let s = 0; s < 190; s++) {
        R.step(); steps += N;
        for (const e of W.events) if (e.who && !bad.has(e.who.id) && (e.kind === 'fall' || e.kind === 'bonk')) { bad.add(e.who.id); note(`respawn-${e.kind}`, begun.get(e.who.id)!, true, `cp${where.get(e.who.id)} after ${(s / 60).toFixed(1)}s`, `cp${where.get(e.who.id)}`); }
        W.events.length = 0;
      }
    }
  }

  const fresh = (c: Character): Monkey => ({ c, inp: noInput(), style: 'rand', natural: true, left: 0, seg: 0, dx: 0, dz: 0, jump: 0, dive: 0, plant: false, node: -1, hx: 0, hy: 0, hz: 0, still: 0, from: new Vector3(), esc: 0, far: 0, home: 0, stand: null, standT: 0, inside: 0, air: 0, hang: new Vector3(), hangT: 0, crackT: 0, honest: false, miss: 'never near it', lastD: -1, lastP: new Vector3(), lastT: 0, thrown: false, cp: -1, idleT: 0, oob: false, cd: 0 });
  const ms = R.chars.map(fresh); R.inputs.clear(); for (const m of ms) R.inputs.set(m.c.id, m.inp);
  const nearNode = (p: Vector3) => { let b = -1, bd = 1e9; nav.forEach((n, i) => { const d = Math.hypot(n.x - p.x, (n.y - p.y) * 2, n.z - p.z); if (d < bd) { bd = d; b = i; } }); return b; };
  function begin(m: Monkey) {
    const c = m.c, r = rnd(); Object.assign(m, fresh(c), { inp: m.inp }); c.eliminated = c.finished = false; c.active = true;
    m.style = styles[Math.floor(rnd() * styles.length)]; m.left = 8 + rnd() * 14;
    if (def.kind === 'survival' && rnd() < 0.25) { m.style = 'idle'; m.left = 60; }
    if (!AT && rnd() < 0.45) { // straight down beside an edge, then try to walk away
      const q = rain[rained++ % rain.length]; c.reset(q, rnd() * 6.28); c.checkpoint = cpAt(progress(c.pos, 12, 14)); m.natural = false; m.style = 'rain'; m.left = 99; m.dx = m.dz = 0; m.seg = 0.4;
    } else if (AT) { c.checkpoint = cpAt(progress(new Vector3(...AT), 9, 4)); c.reset(new Vector3(AT[0] + (rnd() - 0.5) * 3, AT[1] + rnd() * 2, AT[2] + (rnd() - 0.5) * 3), 0); m.natural = false; } else if (r < 0.2) { c.checkpoint = -1; m.honest = true; R.respawn(c); } else if (r < 0.45 && L.checkpoints.length) { m.honest = true; c.checkpoint = Math.floor(rnd() * L.checkpoints.length); R.respawn(c); } else if (r < 0.7 && nav.length) { // on the route
      const i = Math.floor(rnd() * nav.length); c.reset(new Vector3(nav[i].x, nav[i].y + 0.4, nav[i].z), rnd() * 6.28); c.checkpoint = cpAt(D[i]); m.node = i;
    } else if (r < 0.8 && !nav.length) { c.checkpoint = -1; R.respawn(c); } else { // anywhere above something solid
      const k = solid[Math.floor(rnd() * solid.length)], x = Math.max(lo.x, Math.min(hi.x, k.min.x + rnd() * (k.max.x - k.min.x))), z = Math.max(lo.z, Math.min(hi.z, k.min.z + rnd() * (k.max.z - k.min.z)));
      let y = k.max.y + 0.3 + rnd() * 9; for (let i = 0; i < 60 && solid.some((s) => s.distance(_s.set(x, y + 0.7, z), _s2) < 0.8); i++) y += 1.5; // never start inside something
      c.reset(new Vector3(x, y, z), rnd() * 6.28); c.checkpoint = cpAt(progress(c.pos, 12, 14)); m.natural = false;
    }
    m.cp = c.checkpoint; m.from.copy(c.pos); c.prev.copy(c.pos); m.cd = 0.5;
  }
  for (const m of ms) begin(m);

  const steer = (m: Monkey, a: number, s = 1) => { m.dx = Math.cos(a) * s; m.dz = Math.sin(a) * s; };
  const toward = (m: Monkey, x: number, z: number, wob = 0.5) => steer(m, Math.atan2(z - m.c.pos.z, x - m.c.pos.x) + (rnd() - 0.5) * wob);
  /** pick what to do for the next little while */
  function think(m: Monkey) {
    const c = m.c, p = c.pos; m.jump = 0; m.dive = 0; m.plant = false; m.seg = 0.2 + rnd() * 1.8;
    switch (m.style) {
      case 'rain': if (m.esc++ === 0) { steer(m, rnd() * 6.283); m.seg = 1.8; m.jump = rnd() < 0.4 ? 1 : 0; break; } // lean one way first, then try everything
        m.style = 'escape'; m.still = m.far = 0; m.hx = p.x; m.hy = p.y; m.hz = p.z; think(m); break;
      case 'idle': m.dx = m.dz = 0; m.seg = 1; break;
      case 'rand': steer(m, rnd() * 6.283, rnd() < 0.8 ? 1 : 0.4); m.jump = rnd() < 0.5 ? 1 + Math.floor(rnd() * 3) : 0; m.dive = rnd() < 0.2 ? 1 : 0; m.plant = rnd() < 0.05; break;
      case 'wall': if (Math.hypot(c.vel.x, c.vel.z) > 3 || rnd() < 0.25) steer(m, rnd() * 6.283); m.seg = 1 + rnd() * 2; m.jump = rnd() < 0.5 ? 2 : 0; m.dive = rnd() < 0.15 ? 1 : 0; break;
      case 'edge': steer(m, rnd() * 6.283); m.seg = 2 + rnd() * 2; m.jump = rnd() < 0.25 ? 3 : 0; break;
      case 'back': case 'fwd': case 'cut': case 'home': {
        if (!nav.length) { const a = L.arena; if (a) toward(m, a.center.x, a.center.z, m.style === 'home' ? 1 : 5); else steer(m, rnd() * 6.283); m.jump = rnd() < 0.5 ? 1 : 0; break; }
        const at = nearNode(p);
        if (m.style === 'back') { const b = nav[Math.max(0, at - 1 - Math.floor(rnd() * 3))]; toward(m, b.x, b.z, 0.8); m.jump = rnd() < 0.3 ? 1 : 0; m.dive = rnd() < 0.1 ? 1 : 0; } else if (m.style === 'cut') { // straight at something further on, long jumps
          let best = at; for (let k = 0; k < 12; k++) { const i = Math.floor(rnd() * nav.length), q = Math.hypot(nav[i].x - p.x, nav[i].z - p.z); if (q < 28 && D[i] < D[best] - 5) best = i; }
          toward(m, nav[best].x, nav[best].z, 0.2); m.seg = 0.8 + rnd() * 1.4; m.jump = rnd() < 0.8 ? 3 : 1; m.dive = rnd() < 0.35 ? 2 : 0;
        } else if (m.style === 'home') { // 1.5 s at a time: at one of the closest nodes, or anywhere
          if (rnd() < 0.55) { const l = nav.map((n, i) => [Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z), i]).sort((a, b) => a[0] - b[0]), n = nav[l[Math.floor(rnd() * Math.min(6, l.length))][1]]; toward(m, n.x, n.z, 0.4); } else steer(m, rnd() * 6.283);
          m.seg = 0.6 + rnd() * 1.6; m.jump = rnd() < 0.8 ? 1 + Math.floor(rnd() * 3) : 0; m.dive = rnd() < 0.25 ? 2 : 0;
        }
        break;
      }
      case 'escape': steer(m, (m.esc = m.esc + 1) * 2.4 + rnd() * 0.5); m.seg = 0.45; m.jump = rnd() < 0.75 ? 1 + Math.floor(rnd() * 3) : 0; m.dive = rnd() < 0.3 ? 1 : 0;
    }
  }
  function drive(m: Monkey, t: number) {
    const c = m.c, i = m.inp;
    if (m.style === 'fwd' && nav.length) {
      if (m.node < 0 || rnd() < 0.002) m.node = nearNode(c.pos);
      const n = nav[m.node], d = Math.hypot(n.x - c.pos.x, n.z - c.pos.z); m.seg -= STEP;
      if (d < (n.r ?? 1.6) * 0.7 && Math.abs(n.y - c.pos.y) < 2.5 && next[m.node].length) { const ok = next[m.node]; if (n.act && n.act !== 'run' && rnd() < 0.95) { m.jump = n.act === 'dive' ? 3 : 3; m.seg = 0.9; m.dive = n.act === 'dive' ? 2 : 0; } m.node = ok[Math.floor(rnd() * ok.length)]; }
      if (m.seg < 0) { m.jump = rnd() < 0.12 ? 1 : 0; m.dive = 0; m.seg = 0.5; if (rnd() < 0.12) m.node = nearNode(c.pos); }
      toward(m, nav[m.node].x, nav[m.node].z, 0.5);
    } else if ((m.seg -= STEP) <= 0) think(m);
    i.mx = m.dx; i.mz = m.dz; i.plant = m.plant;
    // 1 mash, 2 fast mash, 3 hold (flutter)
    i.jump = m.jump === 0 ? false : m.jump === 3 ? t % 1.3 < 1.2 : t % (m.jump === 1 ? 0.45 : 0.16) < (m.jump === 1 ? 0.25 : 0.08);
    i.dive = m.dive === 0 ? false : m.dive === 1 ? t % 0.4 < 0.1 : !c.grounded && c.airT > 0.45;
  }

  const T0 = L.t; let t = 0; const _c = new Vector3(), n = new Vector3(), near: Collider[] = [];
  while (t < def.duration && performance.now() < end) {
    for (const m of ms) drive(m, t + m.c.id * 0.13);
    const before = ms.map((m) => [m.c.pos.x, m.c.pos.y, m.c.pos.z, m.c.active ? 1 : 0, m.c.checkpoint]);
    R.step(); t += STEP; steps += N;
    for (const e of W.events) if (e.who && (e.kind === 'launch' || e.kind === 'bounce' || e.kind === 'bonk')) { ms[e.who.id].thrown = true; ms[e.who.id].air = 0; }
    W.events.length = 0; R.safe.length = R.out.length = 0;
    for (const m of ms) {
      const c = m.c, p = c.pos, b = before[c.id]; m.cd -= STEP;
      if (!Number.isFinite(p.x + p.y + p.z + c.vel.x + c.vel.y + c.vel.z)) { note('NaN', { x: b[0], y: b[1], z: b[2] }, m.natural, m.style); begin(m); continue; }
      if (c.finished) { finishes++; const miss = L.checkpoints.length - 1 - m.cp; if (m.natural && miss > 0 && m.from.distanceTo(p) > 12) note('finish-skips-checkpoints', p, true, `had cp${m.cp} of ${L.checkpoints.length - 1}, started ${f1(m.from)} ${m.style}`); begin(m); continue; }
      if (c.eliminated || !c.active) { falls++; if (m.style === 'idle') m.idleT = 0; if (m.home > 0) note('zz-got-home-by-falling', m.lastP, m.natural); begin(m); continue; }
      const sp = c.vel.length(), hop = Math.hypot(p.x - b[0], p.y - b[1], p.z - b[2]);
      if (sp > 45) note('speed>45', p, m.natural, sp.toFixed(0)); if (hop > 1.3 && m.cd < 0) note('teleport', p, m.natural, `${hop.toFixed(1)}m in a step from ${f1({ x: b[0], y: b[1], z: b[2] })}`);
      // --- checkpoints
      { const k = L.checkpoints[m.cp + 1]; if (k) { const s = Math.sin(k.yaw), co = Math.cos(k.yaw), dx = p.x - k.x, dz = p.z - k.z, fwd = -(dx * s + dz * co); if (fwd > -1 && fwd < 6 && Math.abs(dx * co - dz * s) < 30 && Math.abs(p.y - k.y) < 20) m.miss = `side ${(dx * co - dz * s).toFixed(1)} up ${(p.y - k.y).toFixed(1)} (${f1(p)}) w ${k.w}`; } }
      if (c.checkpoint !== b[4]) {
        const skipped = c.checkpoint - m.cp - 1, all = Math.max(1, ...D.filter(Number.isFinite)); if (m.honest && skipped > 0) note('checkpoint-skip', p, true, `cp${m.cp} -> cp${c.checkpoint}, ${((100 * (cpD[m.cp + 1] - cpD[c.checkpoint])) / all).toFixed(0)}% of the course, from ${f1(m.from)}`, `${m.cp}>${c.checkpoint}`); m.cp = c.checkpoint;
      }
      // --- inside something, through something
      const ground = c.ground; _c.set(p.x, p.y + 0.7, p.z); W.near(p, 0.2, near); let deep = 0, what: Collider | null = null;
      for (const k of near) if (!k.sensor) { const d = k.distance(_c, n); if (d < deep) { deep = d; what = k; } }
      m.inside = deep < -0.15 ? m.inside + 1 : 0;
      if (m.inside === (what?.dynamic ? 60 : 4)) note(what!.dynamic ? 'inside-moving' : 'inside-solid', p, m.natural, `${what!.shape.type} at ${f1(what!.pos)} depth ${(-deep).toFixed(2)}`);
      if (c.grounded && ground && !ground.dynamic && ground.reach === 0) { m.stand = ground; m.standT = t; } else if (m.stand && t - m.standT < 0.7) {
        const s = m.stand; if (s.enabled && s.shape.type === 'box' && p.y + 1.4 < s.min.y + 0.3 && s.max.y - s.min.y < 3) { const q = _c.copy(p).sub(s.pos).applyQuaternion(s.inv); if (Math.abs(q.x) < s.shape.hx - 0.5 && Math.abs(q.z) < s.shape.hz - 0.5 && t - m.standT < 0.35) { note('fell-through', p, m.natural, `box at ${f1(s.pos)}`); m.stand = null; } }
      }
      // --- floating in place, or propped up between two walls with no floor
      if (!c.grounded && p.distanceTo(m.hang) < 0.06) { if ((m.hangT += STEP) > 0.8 && m.style !== 'escape') { note('HANGING', p, m.natural, `${m.style} between ${near.filter((k) => !k.sensor && k.distance(_c.set(p.x, p.y + 0.45, p.z), n) < 0.5).map((k) => k.shape.type + (k.dynamic ? '*' : '') + f1(k.pos)).join(' ')}`); m.style = 'escape'; m.seg = m.still = m.far = m.hangT = 0; m.hx = p.x; m.hy = p.y; m.hz = p.z; } } else { m.hang.copy(p); m.hangT = 0; }
      m.crackT = c.grounded && ground && ground.distance(_c.set(p.x, p.y + 0.45, p.z), n) > 0.3 && n.y < 0.6 ? m.crackT + STEP : 0;
      if (m.crackT > 1) { m.crackT = -9; note('CRACK', p, m.natural, `${m.style} between ${near.filter((k) => !k.sensor && k.distance(_c.set(p.x, p.y + 0.45, p.z), n) < 0.5).map((k) => k.shape.type + (k.dynamic ? '*' : '') + f1(k.pos)).join(' ')}`); }
      // --- out of the world
      m.air = c.grounded ? 0 : m.air + STEP; if (m.air > 10) { note('endless-air', p, m.natural, `${m.style}, ${m.c.pos.distanceTo(m.from).toFixed(0)}m from start`); begin(m); continue; }
      if (!m.oob && (p.x < lo.x - 35 || p.x > hi.x + 35 || p.z < lo.z - 35 || p.z > hi.z + 35 || p.y > hi.y + 25)) { m.oob = true; note('out-of-world', p, m.natural, m.style); }
      // --- route progress: shortcuts and missed checkpoints
      const d = race && c.grounded ? progress(p) : -1;
      if (d >= 0) {
        if (m.natural && m.lastD - d > 22 && t - m.lastT < 5 && Math.hypot(p.x - m.lastP.x, p.z - m.lastP.z) < 45) note(m.thrown ? 'zz-shortcut-launched' : 'shortcut', m.lastP, true, `-> ${f1(p)} saves ${(m.lastD - d - p.distanceTo(m.lastP)).toFixed(0)}m ${m.style}`, m.lastD - d - p.distanceTo(m.lastP) < 14 ? 'small' : '');
        m.lastD = d; m.lastP.copy(p); m.lastT = t; m.thrown = false;
        for (let i = m.cp + 1; i < cpD.length; i++) if (m.honest && cpD[i] >= 0 && d < cpD[i] - 9 && d > cpD[i] - 25) { note('missed-checkpoint', p, true, `cp${i} never fired, has cp${m.cp}; passed it at ${m.miss}`, `cp${i}`); m.cp = i; }
        if (m.home > 0) { note('zz-got-home', m.from, m.natural); begin(m); continue; }
      }
      // --- wedged
      if (m.style === 'idle') { m.idleT += STEP; if (m.idleT > 40 && def.kind === 'survival') { const a = L.arena!; note(p.y > a.center.y + 1.8 || Math.hypot(p.x - a.center.x, p.z - a.center.z) > a.radius + 3 ? 'safe-perch' : 'zz-idle-40s-on-the-floor', p, m.natural, `idle 40 s, seed ${SEED + game} t ${t.toFixed(0)}`); begin(m); } continue; }
      const moved = Math.hypot(p.x - m.hx, p.y - m.hy, p.z - m.hz);
      if (m.style === 'escape') {
        m.far = Math.max(m.far, moved); m.still += STEP;
        if (m.far > 1.1 && m.left > 60) { begin(m); continue; } else if (m.far > 1.1) { m.style = 'rand'; m.still = 0; m.hx = p.x; m.hy = p.y; m.hz = p.z; } else if (m.still > 4.5) { note('WEDGED', p, m.natural, `${c.grounded ? 'grounded' : 'midair'} moved ${m.far.toFixed(2)}m, seed ${SEED + game} t ${t.toFixed(0)}`); begin(m); continue; }
      } else if (moved > 0.9) { m.hx = p.x; m.hy = p.y; m.hz = p.z; m.still = 0; } else if ((m.still += STEP) > 2.2) { m.style = 'escape'; m.seg = 0; m.still = 0; m.far = 0; m.hx = p.x; m.hy = p.y; m.hz = p.z; }
      // --- episode over: if we are off the route, can we get back?
      if ((m.left -= STEP) <= 0 && m.style !== 'escape') {
        if (!race || d >= 0) { begin(m); continue; }
        if (m.home === 0) { m.home = 1; m.from.copy(p); m.lastP.copy(p); m.style = 'home'; m.left = 25; m.seg = 0; } else { note('STRANDED', p, m.natural, `25 s of trying, off the route since ${f1(m.from)}`); begin(m); }
      }
    }
  }
  void T0; L.dispose();
}
const out: Result = { id, rain: rained / Math.max(1, rain.length), min: (steps * STEP) / 60, finishes, falls, spots: [...spots.values()] };
process.stdout.write(JSON.stringify(out) + '\n');
