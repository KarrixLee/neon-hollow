// What the game's systems share for the feel of a hit: a shake of the camera, a moment in which the world all but stops,
// where the charge in the right hand is, and who wants to know when the hand casts.
import * as THREE from "three/webgpu";

export const FX = {
  /** How much the camera shakes, 0 to 1. It falls off by itself; the shake goes with its square, so small hits stay small. */
  shake: 0,
  /** Seconds left in which the world (not the eye) all but stops: a hit lands with weight. */
  stop: 0,
  /** Where the charge in the right hand is, in the world. */
  palm: new THREE.Vector3(),
  /** Called when the right hand casts. */
  casts: [] as (() => void)[],
};

/** A hit at `from`, `strength` 0 to 1 as felt from right beside it: farther away it is felt less. */
export function hit(eye: THREE.Vector3, from: THREE.Vector3, strength: number, stop = 0) {
  const near = 1 / (1 + Math.max(0, eye.distanceTo(from) - 4) / 10);
  FX.shake = Math.min(1, FX.shake + strength * near); FX.stop = Math.max(FX.stop, stop * near);
}
