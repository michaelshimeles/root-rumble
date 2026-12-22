// Dev-only turntable: /view-lab.html?set=veggies|tops|hats|faces|hues|poses|crowd|film&state=run&yaw=30&zoom=1&still=2.5
import { ACESFilmicToneMapping, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { makeRng } from '../core/rng';
import { Character, noInput, type Input } from '../physics/character';
import { Collider } from '../physics/collider';
import { World } from '../physics/world';
import { FACES, HATS, TOPS, VEGGIES, defaultLook, randomLook, varietyHue, type Look, type Veggie } from './looks';
import { RootlingView, type PoseKind } from './rootling';

const P = new URLSearchParams(location.search), num = (k: string, d: number) => +(P.get(k) ?? d), set = P.get('set') ?? 'veggies', STEP = 1 / 60;
const veg = (P.get('veg') ?? 'radish') as Veggie, look = (o: Partial<Look>): Look => ({ ...defaultLook(), hue: varietyHue(num('v', 0)), ...o });
const TOP_FOR: Record<Veggie, Look['top']> = { radish: 'leafy', carrot: 'fern', turnip: 'leafy', beet: 'curly', onion: 'mohawk', potato: 'sprout', daikon: 'leafy', pumpkin: 'flower' };

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.toneMapping = ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap; document.body.append(renderer.domElement);
const scene = new Scene(); scene.background = new Color(P.get('bg') ?? '#bfe0c8');
const sun = new DirectionalLight('#fff0d0', 2.6); sun.position.set(num('sx', 6), 10, num('sz', 8)); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 40 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; scene.add(sun, new HemisphereLight('#cdeeff', '#c08a50', 1.5));
const floor = new Mesh(new PlaneGeometry(80, 80), new MeshStandardMaterial({ color: '#a8c46a' })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

type Tick = (dt: number) => void; const ticks: Tick[] = [], views: RootlingView[] = []; const yaw = (num('yaw', 180) * Math.PI) / 180;
const cell = (l: Look, x: number, z: number) => { const v = new RootlingView(l), h = new Group(); h.position.set(x, 0, z); h.rotation.y = yaw; h.add(v.root); scene.add(h); views.push(v); return v; };
const posed = (l: Look, x: number, z: number, k: PoseKind = 'idle') => { const v = cell(l, x, z); let t = 0; ticks.push((dt) => v.pose(k, (t += dt), dt)); };

/** real physics on a flat floor, shown on a treadmill */
function actor(l: Look, x: number, z: number, state: string, lead = 0) {
  const v = cell(l, x, z), w = new World(), g = new Collider({ type: 'box', hx: 500, hy: 1, hz: 500 }); g.place(new Vector3(0, -1, 0), new Quaternion()); w.colliders.push(g); (g as any).update?.();
  const c = new Character(0, 'x'); c.reset(new Vector3(0, state === 'fall' ? 14 : 0, 0), 0); w.characters.push(c); let t = -0.6;
  const inp = (): Input => { const i = noInput(); if (t < 0) { if (state !== 'idle' && state !== 'plant' && state !== 'hop') i.mz = -1; return i; }
    if (state !== 'idle' && state !== 'plant' && state !== 'hop' && state !== 'stun') i.mz = -1; if (state === 'walk') i.mz = -0.4; if (state === 'turn') { i.mx = Math.sin(t * 3); i.mz = -Math.cos(t * 3); }
    if (state === 'jump' || state === 'hop') i.jump = t < 0.35; if (state === 'flutter') i.jump = true; if (state === 'dive') i.dive = t < 0.1; if (state === 'plant') i.plant = t < 1.2; return i; };
  let hit = false; const run = (dt: number) => { for (let k = 0; k < Math.round(dt / STEP); k++) { t += STEP; if (state === 'stun' && t >= 0 && !hit) { hit = true; c.invuln = 0; c.bonk(w, 0.3, 1, 9, 6); } w.step(inp, STEP); v.update(c, 0, c.pos.y, 0, c.yaw, t, STEP); if (t > 2.4) { t = -0.3; hit = false; } } };
  run(0.6 + STEP); run(lead); return { run, c };
}
let cols = 4, rows = 1, gap = 1.9, rowGap = 2.4;
const grid = (n: number, perRow: number, f: (i: number, x: number, z: number) => void) => { cols = Math.min(n, perRow); rows = Math.ceil(n / perRow); for (let i = 0; i < n; i++) f(i, ((i % perRow) - (cols - 1) / 2) * gap, (Math.floor(i / perRow) - (rows - 1) / 2) * rowGap); };

if (set === 'veggies') { gap = 1.7; grid(num('n', 8), 8, (k, x, z) => { const i = (k + num('from', 0)) % 8; posed(look({ veggie: VEGGIES[i], top: TOP_FOR[VEGGIES[i]] }), x, z); }); }
else if (set === 'one') grid(1, 1, (_i, x, z) => posed(look({ veggie: veg, top: (P.get('top') as Look['top']) ?? TOP_FOR[veg], hat: (P.get('hat') as Look['hat']) ?? 'none', face: (P.get('face') as Look['face']) ?? 'happy' }), x, z));
else if (set === 'tops') grid(6, 6, (i, x, z) => posed(look({ veggie: veg, top: TOPS[i] }), x, z));
else if (set === 'hats') { rowGap = 3.4; gap = 1.7; grid(num('n', 8), 8, (i, x, z) => posed(look({ veggie: VEGGIES[(Math.floor(i / 8) + num('from', 0)) % 8], hat: HATS[i % 8], top: TOPS[i % 6] }), x, z)); }
else if (set === 'faces') { gap = 1.6; grid(num('n', 6), 6, (i, x, z) => posed(look({ veggie: VEGGIES[(Math.floor(i / 6) + num('from', 0)) % 8], face: FACES[i % 6] }), x, z)); }
else if (set === 'hues') { gap = 1.5; rowGap = 2; grid(24, 6, (i, x, z) => { const v = VEGGIES[(Math.floor(i / 6) + num('from', 0)) % 8]; posed(look({ veggie: v, hue: varietyHue(i % 6), top: TOP_FOR[v] }), x, z); }); }
else if (set === 'poses') grid(5, 5, (i, x, z) => posed(look({ veggie: VEGGIES[(i + num('from', 0)) % 8], top: TOP_FOR[VEGGIES[(i + num('from', 0)) % 8]] }), x, z, (['idle', 'cheer', 'sad', 'wave', 'run'] as const)[i]));
else if (set === 'film') { const n = num('n', 8), dt = num('dt', 0.06), from = num('from', 0); grid(n, n, (i, x, z) => { actor(look({ veggie: veg, top: (P.get('top') as Look['top']) ?? TOP_FOR[veg], hat: (P.get('hat') as Look['hat']) ?? 'none' }), x, z, P.get('state') ?? 'run', from + i * dt); }); }
else if (set === 'live') { const S = ['run', 'jump', 'flutter', 'dive', 'stun', 'plant', 'turn', 'idle']; grid(8, 8, (i, x, z) => { const a = actor(look({ veggie: VEGGIES[i], top: TOP_FOR[VEGGIES[i]] }), x, z, S[i]); let acc = 0; ticks.push((dt) => { acc += dt; while (acc > STEP) { a.run(STEP); acc -= STEP; } }); }); }
else { gap = 1.5; rowGap = 1.9; const r = makeRng(num('seed', 5)); grid(24, 8, (_i, x, z) => { const l = randomLook(r); actor(l, x, z, r.pick(['run', 'run', 'jump', 'dive', 'stun', 'plant', 'idle', 'flutter']), r() * 1.2); }); }

const cam = new PerspectiveCamera(num('fov', 26), 1, 0.1, 200), zoom = num('zoom', 1), pitch = (num('pitch', 9) * Math.PI) / 180;
function frame() {
  renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; const w = cols * gap, h = 2.5 + (rows - 1) * rowGap * Math.max(0.35, Math.sin(pitch)), tan = Math.tan((cam.fov * Math.PI) / 360), d = Math.max(w / (2 * tan * cam.aspect), h / (2 * tan)) / zoom + (rows * rowGap) / 2, ty = num('ty', 0.95);
  cam.position.set(0, ty + Math.sin(pitch) * d, Math.cos(pitch) * d); cam.lookAt(0, ty, 0); cam.updateProjectionMatrix(); renderer.render(scene, cam);
}
const still = P.get('still'); if (still) { for (let t = 0; t < +still; t += STEP) for (const f of ticks) f(STEP); frame(); } else { let last = performance.now(); const loop = (now: number) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; for (const f of ticks) f(dt); frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
const tris = views.map((v) => v.triangles), info = `${set} ${P.get('state') ?? ''} | per character: 1 mesh, ${Math.min(...tris)}-${Math.max(...tris)} tris | scene calls ${renderer.info.render.calls} incl. shadows`;
document.getElementById('t')!.textContent = info; (window as any).__lab = { ready: true, info, views };
