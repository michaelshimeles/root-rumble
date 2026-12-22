// Dev-only: /src/view/tag-lab.html?set=crowd|line|emotes|atlas|far&t=0.5&n=24&dist=8&yaw=0&pitch=24&run&bare
import { ACESFilmicToneMapping, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import { makeRng } from '../core/rng';
import { Character } from '../physics/character';
import { EMOTES } from '../net/protocol';
import { installFont } from '../ui/type';
import { randomLook } from './looks';
import { RootlingView } from './rootling';
import { paintAtlas } from './tagArt';
import { Tags, type TagSpot } from './tags';

const P = new URLSearchParams(location.search), num = (k: string, d: number) => +(P.get(k) ?? d), set = P.get('set') ?? 'crowd', STEP = 1 / 60;
const NAMES = ['Me', 'Mia', 'محمد الفلاح', 'さつまいも大好き太郎', '🥕Carrot King🥕', 'WWWWWWWWWWWWWWWW', '<b>bold</b><img>', 'שלום גן ירק!', 'Zoë Ångström', '👨‍🌾🌱🧅', 'Дмитрий', 'ii', '무우와 당근', 'Ravi प्रसाद', 'xX_BeetSlayer_Xx', 'กะหล่ำปลี', '蘿蔔特工隊', 'Jo', 'Leek Skywalker', 'Ελένη', 'Q', 'T-Rex 2000', 'Señor Rábano', 'the quiet onion'];
installFont(); await document.fonts.ready; await new Promise((r) => setTimeout(r, 200));

if (set === 'atlas') { const { canvas } = paintAtlas(NAMES.slice(1)); document.body.append(canvas); document.body.style.cssText = 'background:#7fae7a;overflow:auto'; canvas.style.width = '1024px'; (window as any).__lab = { ready: true }; }
else {
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(num('dpr', 1)); renderer.toneMapping = ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; document.body.append(renderer.domElement);
  const scene = new Scene(); scene.background = new Color(P.get('bg') ?? '#bfe0c8'); const sun = new DirectionalLight('#fff0d0', 2.6); sun.position.set(6, 12, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 50 }); sun.shadow.normalBias = 0.04; scene.add(sun, new HemisphereLight('#cdeeff', '#c08a50', 1.5));
  const floor = new Mesh(new PlaneGeometry(300, 300), new MeshStandardMaterial({ color: P.get('floor') ?? '#a8c46a' })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const n = num('n', set === 'emotes' ? 6 : 24), r = makeRng(num('seed', 4)), tags = new Tags(scene), running = P.has('run'), dist = num('dist', 8.2), pitch = num('pitch', 24) * Math.PI / 180, yaw = num('yaw', 0) * Math.PI / 180;
  const list = Array.from({ length: n }, (_, i) => {
    const v = new RootlingView(P.has('veg') ? { ...randomLook(r), veggie: P.get('veg') as 'radish', hat: 'none' } : randomLook(r)), c = new Character(i, NAMES[i]); scene.add(v.root); let x = 0, z = 0;
    if (set === 'emotes') { x = (i - (n - 1) / 2) * 1.75; } else if (set === 'line') { x = ((i % 8) - 3.5) * 1.4; z = -Math.floor(i / 8) * 1.8; } else if (set === 'far') { x = (r() - 0.5) * 14; z = -i * 2; } else if (i) { x = (r() - 0.5) * 9; z = -r() * 12 + 4; }
    c.pos.set(x, 0, z); c.grounded = true; c.yaw = set === 'emotes' ? yaw : 0; if (running) { c.vel.set(0, 0, -8); c.gait = 1; } return { v, c };
  });
  if (P.has('wall')) { const w = new Mesh(new BoxGeometry(5, 3.4, 0.6), new MeshStandardMaterial({ color: '#b4512f' })); w.position.set(-2.5, 1.7, -1.4); w.castShadow = true; scene.add(w); }
  tags.set(list.map(({ c }, i) => ({ id: i, name: NAMES[i], human: set === 'emotes' ? false : !P.has('bots') || i % 3 !== 1, me: i === 0 && set !== 'emotes' })));
  const cam = new PerspectiveCamera(62, 1, 0.1, 600), at: TagSpot = { x: 0, y: 0, z: 0, visible: true }, where = (i: number) => { const p = list[i].c.pos; at.x = p.x; at.y = p.y; at.z = p.z; return at; }, focus = new Vector3(0, 1.35, 0);
  const size = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
  const frame = (dt: number) => { for (const { v, c } of list) v.update(c, c.pos.x, c.pos.y, c.pos.z, c.yaw, 0, dt); cam.position.set(0, focus.y + Math.sin(pitch) * dist, Math.cos(pitch) * dist); cam.lookAt(focus); tags.update(where, cam, dt); };
  const say = (i: number, k: number) => { if (!P.has('bare')) tags.emote(i, k); list[i].v.gesture(EMOTES[k]); };
  size(); for (let t = 0; t < 1.2; t += STEP) frame(STEP);
  if (set === 'emotes') list.forEach((_, i) => say(i, i % 6)); else if (P.has('say')) for (let i = 0; i < n; i++) if (P.get('say') === 'all' || i < num('say', 0)) say(i, i % 6);
  for (let t = 0; t < num('t', 0.5); t += STEP) frame(STEP); renderer.render(scene, cam);
  const calls = renderer.info.render.calls; tags.on = false; tags.update(where, cam, 0); renderer.render(scene, cam); const without = renderer.info.render.calls; tags.on = true; frame(STEP); renderer.render(scene, cam);
  // cost and garbage of update() alone, then the texture count after clear()
  const cost = (k: number) => { const t0 = performance.now(); for (let i = 0; i < k; i++) tags.update(where, cam, 0); return (performance.now() - t0) / k; };
  (window as any).__lab = { ready: true, info: `tag draw calls ${calls - without}`, cost, tags, renderer, scene, cam, say, frame, free: () => { const a = renderer.info.memory.textures; tags.clear(); renderer.render(scene, cam); return [a, renderer.info.memory.textures]; } };
  if (P.has('live')) { let last = performance.now(); const loop = (now: number) => { frame(Math.min(0.1, (now - last) / 1000)); last = now; renderer.render(scene, cam); requestAnimationFrame(loop); }; requestAnimationFrame(loop); setInterval(() => say(Math.floor(Math.random() * n), Math.floor(Math.random() * 6)), 250); }
}
