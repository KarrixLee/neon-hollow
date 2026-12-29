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
  /** Seconds the ball has still to fly before it bursts (0: none in the air); the hand holds its push till then. */
  flying: 0,
  /** The right hand's fingertips, thumb first, in the world. */
  tips: [0, 1, 2, 3, 4].map(() => new THREE.Vector3()),
  /** Called when the right hand casts, with how far it was charged (0 a tap, 1 full). */
  casts: [] as ((power: number) => void)[],
  /** How far the spell in the hand is charged now, 0 to 1 (0 when it is not held). */
  charge: 0,
  /** Seconds in which effects are heavy, and the frame rate says nothing of the scene. */
  busy: 0,
};

/** A hit at `from`, `strength` 0 to 1 as felt from right beside it: farther away it is felt less (half as much `far` metres on). */
export function hit(eye: THREE.Vector3, from: THREE.Vector3, strength: number, stop = 0, far = 10) {
  const near = 1 / (1 + Math.max(0, eye.distanceTo(from) - 4) / far);
  FX.shake = Math.min(1, FX.shake + strength * near); FX.busy = Math.max(FX.busy, 2 + strength * 4); FX.stop = Math.max(FX.stop, stop * near);
}
