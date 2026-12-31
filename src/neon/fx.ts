// What the game's systems share for the feel of a hit: a shake of the camera, a moment in which the world all but stops,
// where the charge in the right hand is, and who wants to know when the hand casts.
import * as THREE from "three/webgpu";

export const FX = {
  /** Director mode (drone.ts, F8): the eye is a filming drone; nothing hurts or curses the player, the hands are hidden and cast nothing. */
  director: false,
  /** How much the camera shakes, 0 to 1. It falls off by itself; the shake goes with its square, so small hits stay small. */
  shake: 0,
  /** A heavier, slower shake on top, 0 to 1, for blows that shake the whole street (game.ts). */
  quake: 0,
  /** The eye's kick as something heavy is thrown: `power` 0 to 1, `age` seconds since (game.ts plays it: up and back, and a wider view). */
  recoil: { power: 0, age: 9 },
  /** A jerk of the eye (radians: pitch up, yaw left) and a punch of its field of view (degrees), each `age` seconds old; game.ts applies them and they die away. */
  kick: { pitch: 0, yaw: 0, age: 9 },
  punch: { fov: 0, age: 9 },
  /** Called just before the picture is taken, with the eye where it will be taken from. */
  frame: [] as (() => void)[],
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
  /** Set by boards.ts: the first lit board or screen that the line a→b meets is knocked, as hard as `power`, and where it was met is given back (undefined: none). A shot that flies calls it for each step. */
  boardLine: undefined as undefined | ((a: THREE.Vector3, b: THREE.Vector3, power: number) => THREE.Vector3 | undefined),
  /** Set by boards.ts: every lit board within `radius` of `point` is knocked (breakAt does this too). */
  boardsNear: undefined as undefined | ((point: THREE.Vector3, radius: number, power: number) => void),
  /** Set by Lightning Arc: a blow on a building's wall at `point`, come from `from`, as hard as `power`: the wall blows out (fire, falling concrete, dust, the windows near by). */
  wallAt: undefined as undefined | ((point: THREE.Vector3, from: THREE.Vector3, power: number) => void),
  /** How slow the world goes just now, 0 (not) to 1 (all but stopped); a spell that is gathered sets it each frame. The eye and the hands keep real time. */
  slow: 0,
  /** The whole game's clock, 1 as made: the studio's speed slider slows it (game.ts, and what runs on its own clock). */
  speed: 1,
  /** The player's dash (game.ts): `ready` 0 to 1 through its cooldown (1: can dash), `active` above 0 while dashing (1 falling to 0), when orbs miss. */
  dash: { ready: 1, active: 0, stock: 2, charges: 2 },
  /** Metres the player is still to lunge forward (a sword cut that lands); game.ts moves them and counts it down. */
  lunge: 0,
  /** A roll of the eye (radians, + to the right) that springs back, `age` seconds old: it goes the way a cut goes. */
  tip: { roll: 0, age: 9 },
  /** Set by Sakura Cards: `n` petals at `at`, drifting at `speed` (m/s) along `dir` if given. They share its pool of petals, so their cost is bounded. */
  petals: undefined as undefined | ((at: THREE.Vector3, n: number, speed: number, dir?: THREE.Vector3, size?: number) => void),
};

/** Whether a point is inside a building, by the city's map of roof heights. */
export function inWall(net: { height(x: number, z: number): number; top(x: number, z: number): number }, p: THREE.Vector3) { const t = net.top(p.x, p.z); return t > 0 && p.y < net.height(p.x, p.z) + t; }

/** Impact frames, as an anime draws a blow that lands: the picture goes to hard black and white (and its negative) for a few frames,
 *  with lines that run out from `at` (where in the picture, 0 to 1, y down). Seldom: no sooner than 0.5 s after the last. */
export const IMPACT = { frames: 0, at: new THREE.Vector2(0.5, 0.5), last: -9, strength: 1 };
export function impact(frames = 4, at?: THREE.Vector2, strength = 1) {
  const now = performance.now() / 1000; if (now - IMPACT.last < 0.5 && IMPACT.frames <= 0) return;
  IMPACT.last = now; IMPACT.frames = Math.max(IMPACT.frames, frames); IMPACT.strength = strength; if (at) IMPACT.at.copy(at); else IMPACT.at.set(0.5, 0.5);
}

/** A hit at `from`, `strength` 0 to 1 as felt from right beside it: farther away it is felt less (half as much `far` metres on). */
export function hit(eye: THREE.Vector3, from: THREE.Vector3, strength: number, stop = 0, far = 10) {
  const near = 1 / (1 + Math.max(0, eye.distanceTo(from) - 4) / far);
  FX.shake = Math.min(1, FX.shake + strength * near); FX.busy = Math.max(FX.busy, 2 + strength * 4); FX.stop = Math.max(FX.stop, stop * near);
}

/** A heavy shake from a blow at `from`, `strength` 0 to 1 as felt beside it, half as much `far` metres on. */
export function quake(eye: THREE.Vector3, from: THREE.Vector3, strength: number, far = 10) {
  FX.quake = Math.min(1, Math.max(FX.quake, strength / (1 + Math.max(0, eye.distanceTo(from) - 4) / far))); FX.busy = Math.max(FX.busy, 2);
}

/** Something a spell can hit that is not part of the city: a ghost, say. Spells aim at the nearest one along the line of sight
 *  (as they aim at cars), and call `struck` when they land. Whoever owns it pushes it into TARGETS and takes it out when it is gone. */
export type Target = {
  /** Its middle, in the world (kept up to date by its owner). */
  at: THREE.Vector3;
  /** How far from `at` a spell still counts as on it, metres. */
  reach: number;
  /** A spell landed on it: `power` 0 (a tap) to 1 (a full charge), at `point`, from the eye at `from`. `how`: a cut of the
   *  blade itself, something that flew, or a wave or burst of cuts (left out: a shot). Most take no notice. */
  struck(power: number, point: THREE.Vector3, from: THREE.Vector3, how?: "melee" | "shot" | "blast"): void;
  /** Holds it fast for `seconds` (of the world's time): it cannot move, dash, cast or strike, and strains; what it was doing is broken off.
   *  Call it just before `struck`: if that blow would fell it, it falls only when it is let go. `from`: the eye. */
  bind?(seconds: number, from: THREE.Vector3): void;
  /** False once it is no longer there to be aimed at. */
  alive: boolean;
  /** How fast it is going, metres a second, for one that moves fast enough that a shot in flight must lead it. */
  vel?: THREE.Vector3;
  /** True while a shot that goes through things (the rain spear's arrow) stops on it instead: armour. */
  stops?(): boolean;
};
export const TARGETS: Target[] = [];

/** The player is hit (there are no hit points): `strength` 0 to 1, from `from` in the world. The picture reddens and warps
 *  from that side, and the view jolts; it fades over a second or two. */
export function hurt(from: THREE.Vector3, strength: number) {
  if (FX.director) return;
  HURT.amount = Math.min(1.5, HURT.amount + strength); HURT.from.copy(from); HURT.age = 0; HURT.kick = Math.min(1.2, HURT.kick + strength); FX.shake = Math.min(1, FX.shake + 0.6 * strength); FX.stop = Math.max(FX.stop, 0.05 + 0.06 * strength); FX.busy = Math.max(FX.busy, 2);
  impact(strength > 0.5 ? 4 : 3, undefined, 1);
}
/** How hurt the player is just now (it falls by itself, in picture.ts's owner), and from where. */
/** What a curse does to the player, each 0 to 1, falling by itself (in game.ts): poison (a sick tint that throbs at the edges), slow (walking slows), dizzy (the view sways and doubles). A ghost adds to them with afflict(). */
/** A shove of the player, metres a second along the ground (x, z), added by a blow; game.ts adds it to walking and lets it die away. */
export const KNOCK = new THREE.Vector3();
/** Where the flyers take the player's eye to be (game.ts sets it each frame): the camera, except while the director's drone follows a flyer, when it is where the player stands, so that the flyer does not turn on the drone. */
export const EYE = new THREE.Vector3();
/** What the hands hold, that stands in the scene by itself rather than in the hands' group (the bow and its string, the spear, the cards, the blade): director mode (drone.ts) hides it while the picture is drawn. */
export const HELD: THREE.Object3D[] = [];
/** Bodies the player cannot walk, dash or lunge through (the Hulk): game.ts pushes the player out of each that is on. */
export const SOLIDS: { at: THREE.Vector3; radius: number; on: boolean }[] = [];
/** F (inspect): true for one frame when the player asks the spell in hand to play its idle animation. Each spell that has one starts it when it sees this with itself in hand. */
export const INSPECT = { want: false };
export const AFFLICT = { poison: 0, slow: 0, dizzy: 0 };
export function afflict(kind: "poison" | "slow" | "dizzy", amount: number) { if (FX.director) return; AFFLICT[kind] = Math.min(1, AFFLICT[kind] + amount); }
export const HURT = { amount: 0, from: new THREE.Vector3(), age: 0, /** The jolt of the head, away from the hit: falls fast. */ kick: 0 };

/** A broadcast that gets into the picture (the Static Ray's scream): `glitch` tears the whole of it (0 to 1), and `warp` (1 as a
 *  pulse passes, `age` seconds old) sends a ripple out from `at` (in the picture, 0 to 1, y down). game.ts plays and fades both. */
export const SIGNAL = { glitch: 0, warp: 0, age: 9, at: new THREE.Vector2(0.5, 0.5) };

/** Which spell the hands hold: 0 Lightning Arc, 1 the next. A spell's FX.casts handler acts only when it is its own. */
export const SPELL = { current: 0, count: 1 };
