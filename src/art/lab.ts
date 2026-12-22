/** Kit lab: /src/art/lab.html?view=props|parts . Lines everything up beside a 1.4 m stand-in. window.__lab drives it from scripts. */
import { ACESFilmicToneMapping, CapsuleGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { Level } from '../kit/level';
import type { LevelDef } from '../levels/types';
import { partsLab, propsLab, SOLO, type Stop } from './labLevels';
import { mat } from './palette';

const q = new URLSearchParams(location.search), renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), scene = new Scene(), cam = new PerspectiveCamera(62, 1, 0.1, 600);
document.body.append(renderer.domElement); renderer.toneMapping = ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
scene.background = new Color('#8fd3e8'); scene.fog = new Fog('#cfe8dc', 60, 190);
const sun = new DirectionalLight('#fff0d0', 2.6), sc = sun.shadow.camera; sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sc.left = sc.bottom = -32; sc.right = sc.top = 32; sc.far = 120; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target, new HemisphereLight('#cdeeff', '#c08a50', 1.5));

let level: Level | null = null, stops: Stop[] = [], live = true, last = 0;
const look = new Vector3();
function load(build: (b: Level) => Stop[] | void, theme: LevelDef['theme'] = 'garden') {
  level?.dispose(); stops = []; level = new Level({ id: 'lab', name: 'lab', tagline: '', hint: '', kind: 'race', duration: 60, theme, build(b) { stops = build(b) || []; } });
  level.phase = 'play'; scene.add(level.group);
  for (const s of stops) if (s.dummy) { const d = new Mesh(new CapsuleGeometry(0.42, 0.56, 6, 16), mat('turnip')); d.position.set(s.dummy[0], s.dummy[1] + 0.7, s.dummy[2]); d.castShadow = true; level.group.add(d); }
}
function size() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
function draw() { sun.target.position.copy(look); sun.position.set(look.x + 24, look.y + 46, look.z + 18); renderer.render(scene, cam); }
function view(from: number[], at: number[]) { cam.position.set(from[0], from[1], from[2]); look.set(at[0], at[1], at[2]); cam.lookAt(look); draw(); }
function advance(s: number) { if (!level) return; for (let i = 0; i < Math.round(s * 60); i++) level.step(1 / 60); level.frame(1, Math.min(0.05, s)); draw(); }
/** Draw calls and triangles for one part by itself, with an empty level subtracted. */
function cost(name: string, n = 1) {
  const count = () => { advance(0.7); view([0, 6, 16], [0, 0, 0]); return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; };
  load((b) => { for (let i = 0; i < n; i++) SOLO[name](b, i * 0.01); }); return count();
}
const show = () => (q.get('view') === 'props' ? load(propsLab) : load(partsLab));
addEventListener('resize', size); size(); show(); { const s = stops[+(q.get('stop') ?? 0)] ?? stops[0]; view(s.from, s.look); }
(window as any).__lab = { load, view, advance, cost, show, solo: Object.keys(SOLO), get level() { return level; }, get stops() { return stops; }, get info() { return renderer.info.render; }, freeze: () => { live = false; } };
const loop = (t: number) => { requestAnimationFrame(loop); const dt = Math.min(0.05, (t - last) / 1000); last = t; if (live) advance(dt || 0.016); }; requestAnimationFrame(loop);
