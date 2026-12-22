import { type Camera, Quaternion, Vector3 } from 'three';

const hash = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
/** Smooth 1D value noise, -1..1. */
const noise = (x: number, lane: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = hash(i + lane * 57), b = hash(i + 1 + lane * 57); return a + (b - a) * u; };
const _o = new Vector3(), _q = new Quaternion();

/** Offsets the camera by noise * trauma^2, and takes last frame's offset back out if nobody re-posed the camera since. */
export class CameraShake {
  private t = 0; private on = false;
  private basePos = new Vector3(); private baseQuat = new Quaternion(); private outPos = new Vector3(); private outQuat = new Quaternion();

  apply(camera: Camera, trauma: number, dt: number) {
    if (this.on) {
      if (camera.position.equals(this.outPos)) camera.position.copy(this.basePos);
      if (camera.quaternion.equals(this.outQuat)) camera.quaternion.copy(this.baseQuat);
      this.on = false;
    }
    this.t += dt; const s = trauma * trauma; if (s < 1e-4) return;
    this.basePos.copy(camera.position); this.baseQuat.copy(camera.quaternion);
    const t = this.t * 13;
    camera.position.add(_o.set(noise(t, 1) * 0.2 * s, noise(t, 2) * 0.24 * s, 0).applyQuaternion(this.baseQuat));
    _q.set(noise(t, 3) * 0.02 * s, noise(t, 4) * 0.02 * s, noise(t * 0.8, 5) * 0.034 * s, 1).normalize(); camera.quaternion.multiply(_q);
    this.outPos.copy(camera.position); this.outQuat.copy(camera.quaternion); this.on = true;
  }
}
