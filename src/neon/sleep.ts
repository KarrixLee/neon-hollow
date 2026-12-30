// Effects that have nothing to show are left out of the frame. They stay parked in the scene (their pipelines are made at
// the start), but the renderer would still go through each of them every frame and send its buffers to the GPU again.
import type * as THREE from "three/webgpu";

/** Frames a mesh is drawn before it may sleep, so that its pipeline is made while the city loads. */
const WARM = 90;
const seen = new WeakMap<THREE.Object3D, number>(), asleep: THREE.Object3D[] = [];
/** Parked at a ten-thousandth of its size (by its scale, or by a matrix set by hand). */
function tiny(o: any): boolean {
  const s = o.scale, m = o.matrix.elements, T = 1e-3;
  if (o.matrixAutoUpdate) return Math.abs(s.x) < T && Math.abs(s.y) < T && Math.abs(s.z) < T;
  return Math.abs(m[0]) + Math.abs(m[1]) + Math.abs(m[2]) < T && Math.abs(m[4]) + Math.abs(m[5]) + Math.abs(m[6]) < T && Math.abs(m[8]) + Math.abs(m[9]) + Math.abs(m[10]) < T;
}
/** Draws nothing: no indices, no size, or every instance of no size. */
function empty(o: any): boolean {
  if (o.geometry.drawRange.count === 0 || o.geometry.userData.idle || tiny(o)) return true;
  if (!o.isInstancedMesh) return false;
  const a = o.instanceMatrix.array as Float32Array;
  for (let i = 0, end = o.count * 16; i < end; i += 16) if (a[i] !== 0 || a[i + 1] !== 0 || a[i + 2] !== 0 || a[i + 4] !== 0 || a[i + 5] !== 0 || a[i + 6] !== 0 || a[i + 8] !== 0 || a[i + 9] !== 0 || a[i + 10] !== 0) return false;
  return true;
}
function look(o: any) {
  if (!o.visible) return;
  /* A thing of no size takes what hangs on it along. */ if (o.isMesh ? (o.children.length === 0 ? empty(o) : tiny(o)) : o.isGroup && tiny(o)) { const n = seen.get(o) ?? 0; if (n < WARM) seen.set(o, n + 1); else { o.visible = false; asleep.push(o); return; } }
  for (const c of o.children) look(c);
}
/** Leaves `o` out of this picture only: wake() shows it again before the systems run, so that they find it as they left it. */
export function doze(o: THREE.Object3D) { o.visible = false; asleep.push(o); }
/** Before the systems run: what slept is as they left it. */
export function wake() { for (const o of asleep) o.visible = true; asleep.length = 0; }
/** After them, before the picture is drawn. */
export function rest(scene: THREE.Scene) { look(scene); }
