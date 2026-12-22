/** Headless playtest: npx tsx scripts/sim.ts <level|all> [--seeds 3] [--n 24] [--quota 16] [--trace] */
import { Round, STEP } from '../src/game/round';
import type { LevelDef } from '../src/levels/types';
const A = process.argv.slice(2), num = (k: string, d: number) => { const i = A.indexOf('--' + k); return i < 0 ? d : +A[i + 1]; };
const ALL = ['sprinkler', 'rollingpin', 'windmill', 'pond', 'breakfast', 'salad', 'whack', 'sunbeam', 'soup', 'beanstalk'];
const ids = !A[0] || A[0] === 'all' ? ALL : [A[0]], N = num('n', 24), seeds = num('seeds', 3);
for (const id of ids) for (let seed = 1; seed <= seeds; seed++) {
  let def: LevelDef; try { def = (await import(`../src/levels/${id}.ts`)).default; } catch (e) { console.log(id, 'LOAD FAILED', (e as Error).message); break; }
  // races: let everybody try to finish so we learn how completable it is
  const quota = def.kind === 'race' ? num('quota', N) : def.final ? 1 : num('quota', Math.round(N * 0.6)), t0 = performance.now();
  const R = new Round(def, Array.from({ length: N }, (_, i) => ({ id: i, name: 'b' + i, isBot: true, skill: 0.25 + (0.7 * i) / N })), quota, seed);
  for (let i = 0; i < 180; i++) R.step(); R.start(); const fin: number[] = [], outs: number[] = [], ev: Record<string, number> = {}, falls = new Map<string, number>(); let T = 0, nan = false;
  while (R.phase !== 'over' && T < def.duration + 5) {
    const s0 = R.safe.length, o0 = R.out.length; R.step(); T += STEP; for (let i = s0; i < R.safe.length; i++) fin.push(T); for (let i = o0; i < R.out.length; i++) outs.push(T);
    for (const e of R.level.world.events) { ev[e.kind] = (ev[e.kind] ?? 0) + 1; if (e.kind === 'fall' || e.kind === 'out') { const k = `${Math.round(e.x / 6) * 6},${Math.round(e.z / 6) * 6}`; falls.set(k, (falls.get(k) ?? 0) + 1); } } R.level.world.events.length = 0;
    for (const c of R.chars) if (!Number.isFinite(c.pos.x + c.pos.y + c.pos.z)) nan = true;
    if (A.includes('--trace') && Math.abs(T % 10) < STEP) console.log('  t', T.toFixed(0), R.alive.slice(0, 6).map((c) => `${c.name}@${c.pos.x.toFixed(0)},${c.pos.y.toFixed(1)},${c.pos.z.toFixed(0)} cp${c.checkpoint}`).join(' | '));
  }
  const f = (a: number[]) => (a.length ? `first ${a[0].toFixed(1)}s median ${a[a.length >> 1].toFixed(1)}s last ${a[a.length - 1].toFixed(1)}s` : 'none');
  const real = def.kind === 'race' ? fin.filter((x) => x < def.duration - 0.1) : fin;
  console.log(`${id} seed ${seed} [${def.kind}] ${nan ? 'NaN!!! ' : ''}${def.kind === 'race' ? `finished ${real.length}/${N}: ${f(real)}` : `out ${outs.length}/${N}: ${f(outs)}; ended ${T.toFixed(1)}s`} | falls/char ${(R.chars.reduce((a, c) => a + c.falls, 0) / N).toFixed(1)} | ${Object.entries(ev).filter(([k]) => ['bonk', 'fall', 'bounce', 'launch', 'block', 'shove'].includes(k)).map(([k, n]) => k + ' ' + n).join(' ')} | colliders ${R.level.world.colliders.length} | ${((performance.now() - t0) / (T / STEP)).toFixed(2)}ms/step`);
  const top = [...falls].sort((a, b) => b[1] - a[1]).slice(0, 5); if (top.length) console.log('   fall hot spots (x,z):', top.map(([k, n]) => `${k} x${n}`).join('  '));
}
