/** Draws every identical-looking moving thing in a level with one InstancedMesh, so ten pendulums cost the same as one. */
import { type BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Object3D } from 'three';
import type { Level } from '../kit/level';
import { PAINT } from './shapes';

export interface PoolItem {
  /** anything with a pose in level space; body.node, or a loose Object3D you animate in `pre` */
  node: Object3D;
  local?: Matrix4;
  /** multiplies the vertex colours; animate it in `pre` for glows */
  tint?: Color;
  visible?: boolean;
  /** empty child of a body node; clear(), remove or hide it (or the node) and the look goes too, as it would for a real mesh */
  tag?: Object3D;
  /** cosmetic animation, called once per rendered frame; move node or tint here */
  pre?: (t: number, dt: number, me: PoolItem) => void;
}
interface Look { mesh: InstancedMesh; items: PoolItem[] }
/** Matrices are written when the renderer updates the scene graph, so any nudge a level gives body.node in its own onFrame still counts. */
class PoolRoot extends Group {
  looks = new Map<string, Look>();
  updateMatrixWorld(force?: boolean) { for (const l of this.looks.values()) write(l); super.updateMatrixWorld(force); }
}
const pools = new WeakMap<Level, PoolRoot>(), _m = new Matrix4(), WHITE = new Color(1, 1, 1);

function write(l: Look) {
  const { mesh, items } = l; let n = 0;
  for (const it of items) {
    if (it.visible === false || !it.node.visible || (it.tag && (it.tag.parent !== it.node || !it.tag.visible))) continue;
    _m.compose(it.node.position, it.node.quaternion, it.node.scale); if (it.local) _m.multiply(it.local);
    mesh.setMatrixAt(n, _m); if (mesh.instanceColor) mesh.setColorAt(n, it.tint ?? WHITE); n++;
  }
  mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
/** Same key = same geometry = one draw call. The geometry callback only runs the first time a key is seen in a level. */
export function pooled(b: Level, key: string, geo: () => BufferGeometry, item: PoolItem, o: { shadow?: boolean; material?: Material; order?: number } = {}): PoolItem {
  let root = pools.get(b); if (!root) { root = new PoolRoot(); pools.set(b, root); b.group.add(root); }
  let l = root.looks.get(key); if (item.pre) b.onFrame((t, dt) => item.pre!(t, dt, item));
  if (!l) {
    const g = geo(), mesh = new InstancedMesh(g, o.material ?? PAINT, 4); mesh.name = key; mesh.castShadow = o.shadow !== false; mesh.receiveShadow = true;
    mesh.frustumCulled = false; mesh.renderOrder = o.order ?? 0; mesh.count = 0; g.addEventListener('dispose', () => mesh.dispose());
    if (item.tint) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(12).fill(1), 3);
    root.add(mesh); root.looks.set(key, (l = { mesh, items: [] }));
  }
  if (item.node.parent) { item.tag = new Object3D(); item.tag.name = 'look:' + key; item.node.add(item.tag); } // loose poses have no parent
  l.items.push(item);
  if (l.items.length > l.mesh.instanceMatrix.count) {
    const cap = l.items.length * 2; l.mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    if (l.mesh.instanceColor) l.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  }
  return item;
}
