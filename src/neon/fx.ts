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
  /** Set by Lightning Arc, which owns what breaks in the street: strike everything breakable within `radius` metres of `point`, as hard as `power` (0 to 1). Other spells call it to break things too. */
  breakAt: undefined as undefined | ((point: THREE.Vector3, radius: number, power: number) => void),
};

/** A hit at `from`, `strength` 0 to 1 as felt from right beside it: farther away it is felt less (half as much `far` metres on). */
export function hit(eye: THREE.Vector3, from: THREE.Vector3, strength: number, stop = 0, far = 10) {
  const near = 1 / (1 + Math.max(0, eye.distanceTo(from) - 4) / far);
  FX.shake = Math.min(1, FX.shake + strength * near); FX.busy = Math.max(FX.busy, 2 + strength * 4); FX.stop = Math.max(FX.stop, stop * near);
}

/** Something a spell can hit that is not part of the city: a ghost, say. Spells aim at the nearest one along the line of sight
 *  (as they aim at cars), and call `struck` when they land. Whoever owns it pushes it into TARGETS and takes it out when it is gone. */
export type Target = {
  /** Its middle, in the world (kept up to date by its owner). */
  at: THREE.Vector3;
  /** How far from `at` a spell still counts as on it, metres. */
  reach: number;
  /** A spell landed on it: `power` 0 (a tap) to 1 (a full charge), at `point`, from the eye at `from`. */
  struck(power: number, point: THREE.Vector3, from: THREE.Vector3): void;
  /** False once it is no longer there to be aimed at. */
  alive: boolean;
};
export const TARGETS: Target[] = [];

/** The player is hit (there are no hit points): `strength` 0 to 1, from `from` in the world. The picture reddens and warps
 *  from that side, and the view jolts; it fades over a second or two. */
export function hurt(from: THREE.Vector3, strength: number) {
  HURT.amount = Math.min(1.5, HURT.amount + strength); HURT.from.copy(from); HURT.age = 0; FX.shake = Math.min(1, FX.shake + 0.35 * strength); FX.busy = Math.max(FX.busy, 2);
}
/** How hurt the player is just now (it falls by itself, in picture.ts's owner), and from where. */
export const HURT = { amount: 0, from: new THREE.Vector3(), age: 0 };

/** Which spell the hands hold: 0 Lightning Arc, 1 the next. A spell's FX.casts handler acts only when it is its own. */
export const SPELL = { current: 0, count: 1 };
