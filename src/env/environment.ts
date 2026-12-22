import { DirectionalLight, Fog, Group, HemisphereLight, PerspectiveCamera, Vector3, type Scene, type WebGLRenderer } from 'three';
import type { ThemeId } from '../levels/types';
import { toColor } from './batch';
import { detail, SHADOW_LAYER, view } from '../kit/lod';
import { Kit } from './kit';
import { THEMES } from './themes';
export { menuStage } from './stage';

/** Half width of the shadow box in metres, map size, filter radius. A smaller box keeps the texels of a smaller map nearly as fine. */
const SHADOWS = { high: [36, 2048, 1.7], medium: [27, 1024, 1.3], low: [20, 512, 1] } as const, Y = new Vector3(0, 1, 0);
const _c = new Vector3(), WARM = new PerspectiveCamera();
/** Sky, lights, fog and giant far scenery for one theme. */
export class Environment {
  group = new Group(); sun = new DirectionalLight(); private kit: Kit;
  private right = new Vector3(); private up = new Vector3(); private dir: Vector3; private oldExposure: number; private cold = true; private quality = ''; private half = 36;
  constructor(private scene: Scene, public theme: ThemeId, private renderer?: WebGLRenderer) {
    const th = THEMES[theme] ?? THEMES.garden, k = (this.kit = new Kit(th, renderer)); this.dir = k.sunDir;
    this.oldExposure = renderer?.toneMappingExposure ?? 1; if (renderer) renderer.toneMappingExposure = k.exposure;
    scene.background = toColor(th.fog.color).clone(); scene.fog = new Fog(toColor(th.fog.color).clone(), th.fog.near, th.fog.far);
    k.bake(); th.near(k); k.finish();
    if (k.env) { scene.environment = k.env.texture; scene.environmentIntensity = th.env ?? 0.45; }

    this.sun.color.copy(toColor(th.sun.color)); this.sun.intensity = th.sun.power; this.sun.castShadow = true; const s = this.sun.shadow;
    s.camera.near = 1; s.camera.far = 230; s.bias = -0.0005; s.normalBias = 0.045; s.camera.layers.enable(SHADOW_LAYER);
    this.right.crossVectors(Y, this.dir).normalize(); this.up.crossVectors(this.dir, this.right);
    this.group.add(k.group, this.sun, this.sun.target, new HemisphereLight(toColor(th.fill.sky), toColor(th.fill.ground), th.fill.power));
    if (th.rim) { const r = new DirectionalLight(toColor(th.rim.color), th.rim.power); r.position.set(...th.rim.dir); this.group.add(r); }
    scene.add(this.group); this.refresh(); this.aim(_c.set(0, 0, 0));
  }
  /** Follow detail.quality. Called by update(), so changing the setting mid-round just works. */
  private refresh() {
    if (this.quality === detail.quality) return; this.quality = detail.quality; const [half, map, radius] = SHADOWS[detail.quality], s = this.sun.shadow, c = s.camera; this.half = half;
    c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix(); s.mapSize.set(map, map); s.radius = radius; s.normalBias = half * 2 / map * 1.3; this.sun.castShadow = detail.quality !== 'low';
  }
  /** Keep the shadow box on `c`, moved only in whole shadow texels so edges do not crawl. */
  private aim(c: Vector3) {
    const step = (this.half * 2) / this.sun.shadow.mapSize.x, a = Math.round(c.dot(this.right) / step) * step, b = Math.round(c.dot(this.up) / step) * step, d = Math.round(c.dot(this.dir));
    this.sun.target.position.set(0, 0, 0).addScaledVector(this.right, a).addScaledVector(this.up, b).addScaledVector(this.dir, d); this.sun.position.copy(this.sun.target.position).addScaledVector(this.dir, 110);
    view.at.copy(this.sun.target.position); view.sun.copy(this.dir); view.half = this.half;
  }
  /** focus = what the camera looks at. */
  update(t: number, dt: number, focus: Vector3) {
    const k = this.kit; this.refresh(); _c.copy(focus);
    if (k.hasEye) { // lean the shadow box toward what is on screen; in fly-overs follow the camera, not the player
      const far = k.eye.distanceTo(focus) > 34, l = Math.hypot(k.look.x, k.look.z) || 1;
      if (far) _c.copy(k.eye).addScaledVector(k.look, Math.min(60, k.look.y < -0.12 ? Math.max(12, (k.eye.y - focus.y) / -k.look.y) : 26));
      else { _c.x += (k.look.x / l) * this.half * 0.36; _c.z += (k.look.z / l) * this.half * 0.36; }
    }
    this.aim(_c); k.update({ t, dt, focus, eye: k.eye });
    if (this.cold && this.renderer) { this.cold = false; this.renderer.compile(this.scene, WARM); } // first frame: start every shader before waiting for any
  }
  dispose() {
    view.cam = null;     this.group.removeFromParent(); this.kit.dispose(); this.sun.shadow.map?.depthTexture?.dispose(); this.sun.dispose();
    this.scene.background = null; this.scene.fog = null; this.scene.environment = null; this.scene.environmentIntensity = 1; if (this.renderer) this.renderer.toneMappingExposure = this.oldExposure;
  }
}
