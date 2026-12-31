// The player's hands: real hand shapes (the WebXR generic hand, MIT © 2019 Amazon, in web/neon/hands) drawn as light.
// Four looks (V switches them), an idle that breathes, sway behind the mouse, and a cast (left click, or the right trigger).
// The WebXR hand's skeleton is flat; `rig` makes chains of it, so that a finger bends as one: every pose is set from code.
import { aimSound } from "./sound.ts";
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { abs, dot, float, floor, fract, hash as hash0, mix, normalView, normalize, positionLocal, positionView, positionWorld, pow, select, sin, smoothstep, step, time, uniform, vec3 } from "three/tsl";
import type { Game, System } from "./game.ts";
import { FX, SPELL } from "./fx.ts";
import { WARP } from "../picture.ts";
import { doze } from "./sleep.ts";
import { CARD, CARD_GRAB, CARD_LEFT, CARD_MOTION, FLOURISH, flourishMarks, flourishSeconds, throwPhase, throwRelease, throwSeconds } from "./cards.ts";
import { SWORD, swordHand, swordHeld, swordStep } from "./sword.ts";
import { IDLE_AT, SPARK_IDLE, SPEAR_IDLE, idleHand, stepIdles } from "./idle.ts";
import { ARROW_DRAW, ARROW_DRAW_FLAT, ARROW_HALF, ARROW_HALF_FLAT, ARROW_NOCK, ARROW_NOCK_FLAT, BOW, BOW_CARRY, BOW_HOLD, BOW_HOLD_FLAT, BOW_RELEASE, BOW_RELEASE_FLAT, BOW_STATE, fistAt, pinchAt } from "./bow.ts";

type N = any;
const hash = hash0 as (x: N) => N;
export const LOOKS = [
  { name: "Neon Spirit", a: 0x34e6ff, b: 0x9ffcff, mode: 0 },
  { name: "Static", a: 0xff2fb4, b: 0x27e8ff, mode: 1 },
  { name: "Wire Ghost", a: 0xa66bff, b: 0xff8cf0, mode: 3 },
  { name: "Rainform", a: 0x9fd8ff, b: 0xffffff, mode: 4 },
];
/** How bright the hands are (the picture's exposure is a night's), and which look they have. */
/** For tuning: a plain backdrop behind the hands in place of the city (F2 panel). */
export const STUDIO = { on: false };
export const HANDS = { bright: uniform(3), /** How big, 1 as made: they grow from the wrist. */ size: uniform(1), /** How far apart (1 as made), and how far forward of the eye (1 as made: further reaches out, toward the middle of the picture). */ apart: 1, reach: 1, look: Number(localStorage.getItem("neon.hands") ?? 0) % LOOKS.length };
const shared = { mode: uniform(0), a: uniform(new THREE.Color()), b: uniform(new THREE.Color()), flash: uniform(0) };

/** The spirit: a rim of light, and within it what the look has; every hand fades out at its wrist. */
function material(own: { wrist: N; along: N; side: N }) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  const mode: N = shared.mode, a: N = shared.a, b: N = shared.b, t: N = time;
  // Static tears the hand sideways in thin bands, now and then.
  const band: N = floor(positionLocal.y.mul(300)).add(floor(t.mul(14))), torn: N = step(0.5, mode).mul(step(mode, 1.5));
  m.positionNode = positionLocal.add((vec3 as N)(step(0.92, hash(band)).mul(hash(band.add(3)).sub(0.5)).mul(0.012).mul(torn), 0, 0));
  const rim: N = pow(float(1).sub(abs(dot(normalize(normalView), normalize(positionView.negate())))), 2.2);
  const rel: N = positionWorld.sub(own.wrist).div(HANDS.size), from: N = dot(rel, own.along), sideways: N = dot(rel, own.side), fade: N = smoothstep(-0.015, 0.05, from);
  const vein: N = smoothstep(0.9, 1, abs(sin(sideways.mul(520).add(sin(from.mul(110)).mul(0.9))))).mul(smoothstep(0.02, 0.07, from)), pulse: N = sin(from.mul(90).sub(t.mul(6))).mul(0.5).add(0.5);
  const c0: N = a.mul(rim.mul(2.4)).add(b.mul(vein.mul(pulse.add(0.35)).mul(0.9))).add(vec3(0.004, 0.02, 0.03)), a0: N = rim.add(0.25);
  const scan: N = step(0.45, fract(positionView.y.mul(700).add(t.mul(3)))), tear: N = step(0.93, hash(floor(positionView.y.mul(180)).add(floor(t.mul(16)).mul(7.1)))), flick: N = hash(floor(t.mul(30))).mul(0.15).add(0.85);
  const c1: N = mix(a, b, scan).mul(rim.mul(2.2).add(0.22)).mul(tear.mul(1.6).add(0.6)).mul(flick), a1: N = rim.add(0.25).mul(scan.mul(0.6).add(0.4));
  const c3: N = a.mul(rim.mul(1.6).add(0.35)), a3: N = rim.mul(0.6).add(0.2);
  const sheen: N = pow(rim, 3.5), drip: N = smoothstep(0.985, 1, sin(sideways.mul(300).add(from.mul(40)).sub(t.mul(2.5))));
  const c4: N = a.mul(sheen.mul(2.6)).add(b.mul(drip.mul(0.6))).add(vec3(0.02, 0.03, 0.05)), a4: N = sheen.mul(0.9).add(0.12);
  const pick = (x0: N, x1: N, x3: N, x4: N): N => select(mode.lessThan(0.5), x0, select(mode.lessThan(1.5), x1, select(mode.lessThan(3.5), x3, x4)));
  m.colorNode = pick(c0, c1, c3, c4).mul(shared.flash.mul(2).add(1)).mul(HANDS.bright);
  m.opacityNode = pick(a0, a1, a3, a4).mul(fade).clamp(0, 1);
  return m;
}

type Joint = { b: THREE.Object3D; q0: THREE.Quaternion; curl: THREE.Vector3; spread: THREE.Vector3; roll: THREE.Vector3 };
export type Hand = ReturnType<typeof rig>;
/** Makes chains of the flat skeleton, and finds the hand's frame: where the fingers point (f), where the palm faces (p). */
function rig(gltf: { scene: THREE.Object3D }) {
  const root = gltf.scene; root.updateMatrixWorld(true); let mesh!: THREE.SkinnedMesh; root.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  const B = (n: string) => root.getObjectByName(n)!, W = (n: string) => B(n).getWorldPosition(new THREE.Vector3()), wrist = B("wrist");
  const f = W("middle-finger-tip").sub(W("middle-finger-phalanx-proximal")).normalize(), across = W("pinky-finger-phalanx-proximal").sub(W("index-finger-phalanx-proximal")).normalize();
  const p = new THREE.Vector3().crossVectors(f, across).normalize(); if (W("thumb-tip").sub(W("middle-finger-metacarpal")).dot(p) < 0) p.negate(); // the thumb rests in front of the palm
  const t = W("thumb-tip").sub(W("thumb-phalanx-proximal")).normalize(), curlAxis = new THREE.Vector3().crossVectors(f, p).normalize(), thumbAxis = new THREE.Vector3().crossVectors(t, p).normalize();
  const joint = (b: THREE.Object3D, axis: THREE.Vector3): Joint => { const qw = b.getWorldQuaternion(new THREE.Quaternion()).invert(); return { b, q0: b.quaternion.clone(), curl: axis.clone().applyQuaternion(qw), spread: p.clone().applyQuaternion(qw), roll: f.clone().applyQuaternion(qw) }; };
  const chain = (names: string[]) => { let parent = wrist; for (const n of names) { parent.attach(B(n)); parent = B(n); } root.updateMatrixWorld(true); };
  const fingers = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"].map(name => { const names = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"].map(s => `${name}-${s}`); chain(names); return names.slice(1, 4).map(n => joint(B(n), curlAxis)); });
  const tn = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"]; chain(tn); const thumb = tn.slice(0, 3).map(n => joint(B(n), thumbAxis));
  const own = { wrist: uniform(new THREE.Vector3()), along: uniform(new THREE.Vector3()), side: uniform(new THREE.Vector3()) };
  mesh.material = material(own); mesh.frustumCulled = false; mesh.renderOrder = 999; mesh.castShadow = mesh.receiveShadow = false;
  const hand = Math.sign(new THREE.Vector3().crossVectors(f, across).dot(p)), group = new THREE.Group(); group.add(root);
  return { group, mesh, fingers, thumb, f, p, across, hand, own, src: new THREE.Matrix4().makeBasis(f, p, f.clone().cross(p)), tips: ["thumb-tip", "index-finger-tip", "middle-finger-tip", "ring-finger-tip", "pinky-finger-tip"].map(B), wristRest: W("wrist"), palmRest: W("middle-finger-phalanx-proximal").lerp(W("middle-finger-phalanx-intermediate"), 0.4) };
}

const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();
/** A pose's finger-by-finger layer, on top of its curl, thumb and spread (absent: nothing). `joints`: [thumb, index, middle, ring,
 *  pinky] x [base, middle, tip], radians added to that joint's bend (+ toward the palm). `splay`: each digit's base sideways, radians
 *  (+ toward the thumb's side; the thumb's: + away from the fingers). `swing`: the thumb's base carried toward the palm, radians. */
export type Fingers = { joints?: number[][]; splay?: number[]; swing?: number };
/* The layer flat, for blending: 15 joints, 5 splays, 1 swing. */ const SPLAY = 15, SWING = 20, LAYER = 21;
/** Gives a pose its layer, all zero, where it has none (for the panel's sliders). */
export function fingerLayer(p: Fingers) { p.joints ??= [0, 1, 2, 3, 4].map(() => [0, 0, 0]); p.splay ??= [0, 0, 0, 0, 0]; p.swing ??= 0; }
/** Takes the layer `w` of the way to a pose's. */
function blendFingers(out: Float32Array, pose: object, w: number) {
  const p = pose as Fingers;
  for (let d = 0; d < 5; d++) { const joint = p.joints?.[d]; for (let k = 0; k < 3; k++) out[d * 3 + k] += ((joint?.[k] ?? 0) - out[d * 3 + k]) * w; out[SPLAY + d] += ((p.splay?.[d] ?? 0) - out[SPLAY + d]) * w; }
  out[SWING] += ((p.swing ?? 0) - out[SWING]) * w;
}
/** A pose: curl of each finger (index to pinky, radians at each joint), spread, the thumb's curl and how far it turns across the palm, and the finger-by-finger layer on top (flat, as blendFingers has it). */
/** The thumb at rest, under every pose: turned in toward the index (radians, about the palm's normal) and forward over the palm (about the fingers' line). */
export const THUMB_REST = { in: 0.75, fwd: -0.45 };
function pose(h: Hand, o: { curl: number[]; spread?: number; thumb?: number; across?: number }, x: Float32Array) {
  const { curl, spread = 0, thumb = 0.3, across = 0.3 } = o;
  h.fingers.forEach((joints, i) => joints.forEach((j, k) => {
    j.b.quaternion.copy(j.q0); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.spread, -x[SPLAY + i + 1] * h.hand));
    j.b.quaternion.multiply(q.setFromAxisAngle(j.curl, curl[i] * [1, 1.15, 0.8][k] + x[(i + 1) * 3 + k])); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.spread, (1.3 - i) * spread * h.hand));
  }));
  h.thumb.forEach((j, k) => {
    j.b.quaternion.copy(j.q0); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.spread, (THUMB_REST.in - x[SPLAY]) * h.hand)).multiply(q2.setFromAxisAngle(j.roll, THUMB_REST.fwd * h.hand)).multiply(q2.setFromAxisAngle(j.roll, -x[SWING] * h.hand));
    j.b.quaternion.multiply(q.setFromAxisAngle(j.curl, thumb * [0.4, 0.8, 1][k] + x[k])); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.roll, across));
  });
}
/** Puts a hand before the eye: its wrist at `wrist`, fingers pointing `F`, palm facing `P` (all in the camera's space). */
function place(h: Hand, wrist: THREE.Vector3, F: THREE.Vector3, P: THREE.Vector3) {
  F = F.clone().normalize(); P = P.clone().sub(F.clone().multiplyScalar(P.dot(F))).normalize();
  h.group.quaternion.setFromRotationMatrix(m4.makeBasis(F, P, F.clone().cross(P)).multiply(h.src.clone().transpose()));
  const k = HANDS.size.value as number; h.group.scale.setScalar(k); h.group.position.copy(wrist).sub(h.wristRest.clone().multiplyScalar(k).applyQuaternion(h.group.quaternion));
}
/** The two hands, left and right, in the look chosen (the game, and the posing page, posepage.ts, which has no town). */
export async function loadHands(): Promise<[Hand, Hand]> {
  const loader = new GLTFLoader(), rigs = (await Promise.all(["left", "right"].map(s => loader.loadAsync(new URL(`hands/${s}.glb`, location.href).href)))).map(rig) as [Hand, Hand];
  const l = LOOKS[HANDS.look]; shared.mode.value = l.mode; (shared.a.value as THREE.Color).set(l.a); (shared.b.value as THREE.Color).set(l.b); for (const h of rigs) (h.mesh.material as THREE.MeshBasicNodeMaterial).wireframe = l.mode === 3;
  return rigs;
}
const held_ = new Float32Array(LAYER);
/** Puts a hand in a pose and holds it still, its wrist at `wrist` (camera space, `apart` and `reach` already in it), as the game holds it (the posing page). */
export function holdHand(h: Hand, p: CardPose, wrist: THREE.Vector3) {
  held_.fill(0); blendFingers(held_, p, 1); place(h, wrist, turned(p.F, p.rot), turned(p.P, p.rot)); pose(h, p, held_);
  h.group.updateMatrixWorld(true); h.own.wrist.value.copy(h.wristRest).applyMatrix4(h.group.matrixWorld); h.own.along.value.copy(h.f).transformDirection(h.group.matrixWorld); h.own.side.value.copy(h.across).transformDirection(h.group.matrixWorld);
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), clamp01 = (x: number) => Math.min(1, Math.max(0, x)), mix3 = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t), smooth = (x: number) => x * x * (3 - 2 * x);

/** Where each hand rests, in the camera's space: wide apart, so the middle of the picture is free. Curls fall off index to pinky, as a relaxed hand's do. */
const REST_R = { at: v(0.205, -0.2, -0.32), F: v(-0.2, 0.85, -0.5), P: v(-0.45, 0.05, -1), curl: [0.22, 0.3, 0.4, 0.5], spread: 0.12, thumb: 0.25, across: 0.35 };
const REST_L = { at: v(-0.235, -0.21, -0.34), F: v(0.5, 0.55, -0.65), P: v(0.85, 0.15, -0.15), curl: [0.7, 0.85, 0.95, 1.05], spread: 0.04, thumb: 0.5, across: 0.4 };
export const GRAB = { /** Where the ball sits: from the wrist to the palm (x), on toward the fingertips (y), off the palm (z, metres). */ ball: v(0.75, 0.15, 0.03), at: v(0.11, -0.1, -0.23), F: v(-0.25, 0.4, -0.88), P: v(-0.1, 0.8, 0.55), curl: [0.78, 0.82, 0.85, 0.88], spread: 0.25, thumb: 0.6, across: 0.35, /** Turned on top of F and P: degrees about x (tilt), y (turn), z (roll), in the camera's space. */ rot: v(0, 0, 0), /** How much the fingers move round the ball (1 as made), and how fast. */ knead: 1, kneadSpeed: 1, /** The air drawn into the ball: how strongly (1 as made), and how far round it (share of the screen's height). */ pull: 1, pullSize: 0.25 };
/** The release: the right hand pushes out and holds there (hold: seconds, more for a full charge) until the bolt has struck. */
export const PUSH = { at: v(0.12, -0.15, -0.44), F: v(-0.08, 0.95, -0.25), P: v(-0.15, 0, -1), curl: [-0.08, -0.08, -0.08, -0.08], spread: 0.15, thumb: 0.25, across: 0.1, rot: v(0, 0, 0), hold: 0.6 };
export const BRACE = { off: v(-0.035, -0.045, -0.055), F: v(1, 0.43, 0.01), P: v(0.38, -1, 0.1), curl: [1, 1.05, 1.1, 1.15], spread: -0.03, thumb: 1.28, across: 0.27, rot: v(0, 0, 0) };
/** Rain Spear (its idle twirl; charged and let go, it is the bow's poses in bow.ts): the right hand raised beside the head, closed round the shaft as round a javelin's (fields as GRAB's). */
export const SPEAR_GRAB = { ball: v(0.72, 0.2, 0.028), at: v(0.19, 0.05, -0.37), F: v(-0.22, 0.93, 0.28), P: v(-0.96, -0.2, -0.12), curl: [1.05, 1.15, 1.22, 1.3], spread: -0.02, thumb: 0.75, across: 0.55, rot: v(-5, -21, 0), knead: 0.15, kneadSpeed: 1, pull: 0, pullSize: 0.25, /** The spear in the fist: degrees from running through it (tip out by the little finger): tilt (+ toward the wrist), turn (+ toward the palm side), roll (round the fist's own line). */ shaft: v(3, 20, 0), /** How far from its tail the hand holds it (0 to 1), and its length and thickness (1 as made). */ grip: 0.4, length: 1, thickness: 1, /** The spell's colour: a hue, degrees (232 is a deep ultramarine). */ hue: 232 };
/** The right hand's frame in the world, filled every frame: where the fingers point, where the palm faces, and across the fist (palm x fingers: out by the little finger). */
export const RIGHT = { along: new THREE.Vector3(), palm: new THREE.Vector3(), side: new THREE.Vector3() };
/** A spell that colours the hands: they go to `a` and `b` by `amount` (0: their look's own). */
export const TINT = { a: new THREE.Color(), b: new THREE.Color(), amount: 0 };
/** Sakura Cards (the grip between two fingers is CARD_GRAB, in cards.ts): the hand while a fan is gathered, the release of the flick (CARD_THROW) with its wind-up and follow-through, the chest sweep's set and end, and the flourish's four keys. */
/** The fan, held close as one holds a hand of cards: palm to the eye, the fingers standing behind the cards, the thumb pressing the corner they turn about. */
export const CARD_FANNED: CardPose = { at: v(0.19, -0.17, -0.32), F: v(-0.3, 0.93, -0.1), P: v(-0.35, 0.05, 0.93), curl: [0.39, 0.4, 0.5, 0.6], spread: 0.06, thumb: 0.55, across: 1, rot: v(-5, -39, 0),
  /* Index and middle stand straighter behind the cards, ring and pinky follow them in, the thumb comes onto the corner. */ joints: [[-0.2, 0.3, 0.3], [-0.12, -0.12, 0], [-0.14, -0.15, 0], [-0.16, -0.24, -0.12], [-0.2, -0.32, -0.18]], splay: [-0.1, 0.24, 0.34, 0.45, 0.52], swing: 0 };
export const CARD_THROW = { at: v(0.07, -0.11, -0.36), F: v(-0.15, 0.3, -0.95), P: v(-0.35, -0.92, -0.15), curl: [-0.06, -0.04, 1.1, 1.2], spread: 0.08, thumb: 0.4, across: 0.3, rot: v(0, 0, 0), hold: 0.3 };
/** The flick, cocked: drawn up and back by the right cheek, the wrist curled, the card behind. */
export const CARD_COCK = { at: v(0.15, -0.13, -0.27), F: v(0.15, 0.8, 0.45), P: v(-0.9, 0.25, -0.35), curl: [0.3, 0.26, 1.2, 1.3], spread: -0.04, thumb: 0.6, across: 0.35, rot: v(0, 0, 0) };
/** The flick, past the release: swept across and down, the palm turned down, the fingers flung straight. */
export const CARD_FOLLOW = { at: v(-0.01, -0.11, -0.32), F: v(-0.75, 0.45, -0.48), P: v(0.1, -0.6, -0.8), curl: [-0.14, -0.12, 0.35, 0.5], spread: 0.22, thumb: 0.08, across: 0.05, rot: v(0, 0, 0) };
/** The chest sweep, set: low before the chest near the middle, the fingers across the body, palm down, the card flat between two of them. */
export const CARD_CHEST = { at: v(0.08, -0.1, -0.26), F: v(-0.97, 0.12, -0.2), P: v(0.05, -0.85, 0.52), curl: [0.04, 0.02, 1.1, 1.2], spread: -0.05, thumb: 0.5, across: 0.3, rot: v(0, 0, 0) };
/** The chest sweep's end, where the card leaves: the arm flung out to the side and forward in one flat backhand. */
export const CARD_SWEEP = { at: v(0.12, -0.09, -0.33), F: v(0.55, 0.5, -0.67), P: v(0, -0.55, -0.83), curl: [-0.1, -0.08, 0.7, 0.85], spread: 0.16, thumb: 0.15, across: 0.1, rot: v(0, 0, 0) };
/** The right hand winding up to pass the card (wrist cocked in), and open to take it back. */
export const CARD_TOSS = { at: v(0.17, -0.14, -0.36), F: v(-0.8, 0.55, -0.22), P: v(-0.4, -0.4, -0.82), curl: [0.12, 0.1, 1.1, 1.2], spread: -0.02, thumb: 0.55, across: 0.3, rot: v(0, 0, 0) };
export const CARD_BACK = { at: v(0.13, -0.13, -0.39), F: v(-0.5, 0.82, -0.28), P: v(-0.68, 0.05, -0.73), curl: [0, 0, 1.1, 1.2], spread: 0.16, thumb: 0.5, across: 0.25, rot: v(0, 0, 0) };
/** The left hand catching it between two fingers, and twirling it. */
export const CARD_CATCH = { at: v(-0.22, -0.14, -0.27), F: v(0.45, 0.85, -0.28), P: v(0.66, -0.05, -0.75), curl: [0.08, 0.14, 0.9, 1.02], spread: 0.1, thumb: 0.45, across: 0.3, rot: v(0, 0, 0) };
export const CARD_TWIRL = { at: v(-0.18, -0.145, -0.25), F: v(0.25, 0.92, -0.3), P: v(0.45, 0.35, -0.82), curl: [0.02, 0.45, 0.95, 1.08], spread: 0.08, thumb: 0.35, across: 0.25, rot: v(0, 0, 0) };
export type CardPose = Fingers & { at: THREE.Vector3; F: THREE.Vector3; P: THREE.Vector3; rot: THREE.Vector3; curl: number[]; spread: number; thumb: number; across: number };
/** Where a hand is in the flourish at `k`: from one pose to the next (undefined: whatever it would otherwise do), `x` of the way. */
function cardKey(right: boolean, k: number): { a?: CardPose; b?: CardPose; x: number } {
  const m = flourishMarks(), end = m.back + (m.settle - m.back) * 0.85;
  const keys: [number, CardPose | undefined][] = right
    ? [[0, undefined], [m.toss, CARD_TOSS], [m.toss + (m.catch - m.toss) * 0.6, CARD_BACK], [m.catch, CARD_GRAB], [m.back, CARD_GRAB], [end, CARD_BACK], [1, undefined]]
    : [[0, undefined], [m.toss + (m.catch - m.toss) * 0.5, CARD_CATCH], [m.twirl, CARD_CATCH], [m.twirl + (m.back - m.twirl) * 0.2, CARD_TWIRL], [m.twirl + (m.back - m.twirl) * 0.85, CARD_TWIRL], [m.back, CARD_CATCH], [m.back + (m.settle - m.back) * 0.4, CARD_CATCH], [1, undefined]];
  let i = 0; while (i < keys.length - 2 && k >= keys[i + 1][0]) i++;
  const [from, a] = keys[i], [to, b] = keys[i + 1];
  return { a, b, x: ease(k, from, to) };
}
/** 0 before `a`, 1 after `b`, and between them leaving and arriving at rest. */
const ease = (s: number, a: number, b: number) => { const x = clamp01((s - a) / (b - a || 1e-3)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** Up at `a`..`b`, down again at `c`..`d`. */
const during = (s: number, a: number, b: number, c: number, d: number) => ease(s, a, b) * (1 - ease(s, c, d));
/** What is left of a knock at `at`: sharp to 1 in `tau` seconds, then dying away. */
const knock = (s: number, at: number, tau = 0.065) => { const u = (s - at) / tau; return u > 0 ? u * Math.exp(1 - u) : 0; };
/** A hand that has run past where it was going at `at`, swinging back and settling. */
const ring = (s: number, at: number) => { const u = s - at; return u > 0 ? Math.sin(u * 22) * Math.exp(-u / 0.13) : 0; };
/** The same, for where `ring` is another thing. */ const swingBack = ring;
const moved = { at: new THREE.Vector3(), rot: new THREE.Vector3(), curl: [0, 0, 0, 0], spread: 0, thumb: 0, across: 0 };
/** What a hand does on top of the flourish's poses, at `k` (0 to 1): a move of the wrist (camera space, m), a turn of it (degrees:
 *  x + fingers toward the eye, y, z + fingers to the left), and what the fingers add. Of `k` alone, so the scrub shows any moment. */
function flourishMotion(right: boolean, k: number) {
  const F = FLOURISH, m = flourishMarks(), T = flourishSeconds(), s = k * T, TAU = Math.PI * 2;
  /* When: the right lets go, the left catches, the twirl begins, the left lets go, the right catches. */
  const go = m.toss * T, got = m.catch * T, spin = m.twirl * T, flick = m.back * T, home = (m.back + (m.settle - m.back) * 0.85) * T;
  const { at, rot, curl } = moved, over = F.overshoot; at.set(0, 0, 0); rot.set(0, 0, 0); curl.fill(0); moved.spread = moved.thumb = moved.across = 0;
  const move = (w: number, x: number, y: number, z: number) => { at.x += x * w; at.y += y * w; at.z += z * w; };
  const turn = (w: number, x: number, y: number, z: number) => { rot.x += x * w; rot.y += y * w; rot.z += z * w; };
  /* Each finger is a little later than the one before it, and all of them later than the wrist. */
  const fingers = (f: (t: number, i: number) => number) => { for (let i = 0; i < 4; i++) curl[i] += f(s - F.lag * (i + 1), i); };
  if (right) {
    // The toss: sinks and cocks back, whips across toward the left, and trails open.
    const wind = during(s, 0, go * 0.8, go * 0.78, go + 0.06), whip = during(s, go * 0.76, go + 0.07, go + 0.08, go + 0.36);
    move(wind, F.reach * 0.55, -F.dip, F.dip * 0.6); turn(wind, F.snap * 0.6, -8, -F.snap * 0.8);
    move(whip, -F.reach * 0.6, F.dip * 0.55, -F.reach * 0.5); turn(whip, -F.snap * 0.7, F.snap * 0.45, F.snap * 0.75);
    move(ring(s, go + 0.11) * over, -0.008, 0.004, 0); turn(ring(s, go + 0.11) * over, 0, 0, F.snap * 0.22);
    fingers((t, i) => (i < 2 ? 0.22 : 0.15) * during(t, go * 0.2, go * 0.75, go * 0.78, go) - (i < 2 ? 0.2 : 0.75) * during(t, go - 0.03, go + 0.07, go + 0.2, go + 0.55));
    moved.thumb += 0.2 * wind - 0.3 * whip; moved.spread += 0.2 * during(s, go - 0.02, go + 0.08, go + 0.22, go + 0.55);
    // Waiting while the left plays: it comes to the middle, opens, and its fingers will not keep still.
    const wait = during(s, got - 0.04, spin + 0.45, flick - 0.05, home - 0.06), bob = Math.sin((s - spin) * TAU * 0.85);
    move(wait, -F.drift, 0.012 + 0.008 * bob, -0.01); turn(wait, -6 + 4 * bob, 10, 6 + 5 * Math.sin((s - spin) * TAU * 0.6));
    fingers((t, i) => wait * ((i < 2 ? 0.02 : -0.4) + F.walk * (i < 2 ? 0.6 : 0.8) * Math.sin(t * TAU * 1.7 - i * 1.2)));
    moved.thumb += wait * (-0.15 + 0.18 * Math.sin(s * TAU * 1.7 + 1.5)); moved.spread += 0.12 * wait;
    // The catch: reaching out for it, and giving with it.
    const meet = during(s, flick + 0.02, home - 0.02, home + 0.03, home + 0.3), give = knock(s, home);
    move(meet, -F.reach * 0.3, F.lift * 0.6, -0.018); turn(meet, -10, 6, F.snap * 0.3);
    move(give, F.give * 0.7, -F.give, F.give * 0.6); turn(give, F.snap * 0.45, -4, -F.snap * 0.35);
    move(ring(s, home + 0.12) * over, 0, 0.007, 0); turn(ring(s, home + 0.12) * over, -4, 0, 3);
    fingers((t, i) => -(i < 2 ? 0.2 : 0.4) * during(t, flick, home - 0.08, home - 0.04, home + 0.02) + (i < 2 ? 0.22 : 0.3) * knock(t, home - 0.02, 0.08));
  } else {
    // Rising to meet it: a small dip first, then up and across toward the card, opening, and closing on it.
    const ready = during(s, 0, go * 0.7, go * 0.7, go + 0.08), meet = during(s, go * 0.6, got - 0.04, got + 0.02, got + 0.3), give = knock(s, got);
    move(ready, -0.012, -F.dip * 0.7, 0.008); turn(ready, 10, 0, 8);
    move(meet, F.reach * 0.25, F.lift, -0.025); turn(meet, -12, -8, -F.snap * 0.25);
    move(give, -F.give * 0.7, -F.give, F.give * 0.6); turn(give, F.snap * 0.5, 4, F.snap * 0.4);
    move(ring(s, got + 0.11) * over, 0.004, 0.009, 0); turn(ring(s, got + 0.11) * over, -5, 0, -4);
    fingers((t, i) => -(i < 2 ? 0.3 : 0.65) * during(t, go - 0.04, got - 0.1, got - 0.05, got + 0.02) + (i < 2 ? 0.22 : 0.35) * knock(t, got - 0.025, 0.08));
    moved.thumb += -0.3 * meet + 0.3 * give; moved.spread += 0.2 * during(s, go, got - 0.08, got - 0.04, got + 0.06);
    // Under the twirl the wrist rolls with the card; under the spin it stirs and bobs, the fingers walking to keep it.
    const x = clamp01((s - spin) / (flick - spin || 1e-3)), t0 = s - spin, round = TAU * ease(x, 0, 0.45), play = during(s, spin - 0.05, spin + 0.18, flick - 0.3, flick - 0.1), flat = during(x, 0.4, 0.55, 0.8, 0.92);
    turn(1, F.roll * 0.35 * (1 - Math.cos(round)) * 0.5, -F.roll * 0.8 * (1 - Math.cos(round)) * 0.5, F.roll * Math.sin(round));
    move(1, 0.014 * Math.sin(round), 0.012 * (1 - Math.cos(round)) * 0.5, 0);
    move(flat, 0.011 * Math.sin(t0 * TAU * 1.5), 0.008 + 0.009 * Math.sin(t0 * TAU * 2.1), 0.008 * Math.cos(t0 * TAU * 1.5)); turn(flat, F.roll * 0.25 * Math.cos(t0 * TAU * 1.5), 0, F.roll * 0.3 * Math.sin(t0 * TAU * 1.5));
    /* The index bears the spinning card: it walks less. */ fingers((t, i) => play * F.walk * (i === 0 ? 1 - 0.75 * flat : 1) * Math.sin((t - spin) * TAU * 2.2 - i * 1.5));
    moved.thumb += play * 0.22 * Math.sin(t0 * TAU * 2.2 + 1.4); moved.across += play * 0.18 * Math.sin(t0 * TAU * 1.1); moved.spread += play * 0.1 * Math.sin(t0 * TAU * 1.6);
    // The toss back: cocks, flicks it away, and follows it open.
    const wind = during(s, flick - 0.26, flick - 0.08, flick - 0.07, flick + 0.04), whip = during(s, flick - 0.05, flick + 0.09, flick + 0.15, flick + 0.5);
    move(wind, -F.reach * 0.35, -F.dip * 0.8, 0.012); turn(wind, F.snap * 0.45, 8, F.snap * 0.7);
    move(whip, F.reach * 0.35, F.dip * 0.7, -F.reach * 0.45); turn(whip, -F.snap * 0.7, -F.snap * 0.35, -F.snap * 0.75);
    move(ring(s, flick + 0.12) * over, 0.007, 0.004, 0); turn(ring(s, flick + 0.12) * over, 0, 0, -F.snap * 0.2);
    fingers((t, i) => 0.25 * during(t, flick - 0.22, flick - 0.08, flick - 0.07, flick) - (i < 2 ? 0.25 : 0.7) * during(t, flick - 0.02, flick + 0.08, flick + 0.2, flick + 0.55));
    moved.thumb += -0.25 * whip; moved.spread += 0.2 * whip;
  }
  // Nothing of it is left at either end.
  const whole = F.energy * during(s, 0, 0.06, T - 0.16, T);
  at.multiplyScalar(whole); rot.multiplyScalar(whole); for (let i = 0; i < 4; i++) curl[i] *= whole; moved.spread *= whole; moved.thumb *= whole; moved.across *= whole;
  return moved;
}
const SPELL_NAMES = ["Lightning Arc", "Rain Spear", "Sakura Cards", "Spirit Blade"];
const euler = new THREE.Euler(), turned = (d: THREE.Vector3, r: THREE.Vector3) => d.clone().applyEuler(euler.set(r.x * DEG, r.y * DEG, r.z * DEG)), DEG = Math.PI / 180;
/** A knife hand: fingers straight and together, the last joints barely bent. */ const KNIFE = [-0.04, -0.04, -0.02, 0.02];
/** The gait's numbers: steps a second walking and sprinting, how far a hand swings (m), how high a sprinting hand chops, how quickly a hand follows (1/s). */
/** For tuning the poses: holds the hands in one state ("charge": fully gathered, "push": the release), on their own clock, so it works while the game is paused. "" for none. */
export const PREVIEW = { state: "" as "" | "charge" | "push" | "hold" };
export const GAIT = { walkSteps: 2.2, runSteps: 3.1, walkSwing: 0.03, runSwing: 0.1, runRise: 0.13, follow: 22 };
/** Which way the picture counts up: y from the bottom (true) or from the top (false, as measured: the pull sat at the ball's mirror height). */ const WARP_UP = false;
/** Seconds to gather a spell fully. */ const CHARGE = 0.9;
/** Anime timing: quick through the middle of a swing, a hold at either end. */ const snap = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.45);

/** Loads the hands into `scene`; resolves to the system that moves them. */
export async function hands(scene: THREE.Scene): Promise<System> {
  const [L, R] = await loadHands();
  // They go with the camera: a group that is given the camera's matrix every frame.
  const view = new THREE.Group(); view.matrixAutoUpdate = false; view.add(L.group, R.group); scene.add(view);
  /* With the plain backdrop the city, its rain and everything else in the world are not drawn at all, so that tuning runs light: only the hands and what they hold (the cards and spear, drawn from 990 on). After the systems have run, for that picture only (sleep.ts): what its owner has put away in the meantime stays away. In the studio (?studio) there is no city, and every effect is seen. */
  FX.frame.push(() => { if (!game) return; const drops = (game.town as any).drops as THREE.Mesh | undefined; if (drops) (drops.material as THREE.Material).visible = !STUDIO.on;
    if (STUDIO.on && !game.town.studio) for (const c of scene.children) if (c !== view && c.visible && c.renderOrder < 990 && !(c as THREE.Light).isLight) doze(c); });
  // The plain backdrop: dark blue, lighter towards the top, with a faint grid of 10 cm and 50 cm to judge angles by. It goes with the eye, 1.2 m in front: behind the hands, before the street.
  const studio = new THREE.MeshBasicNodeMaterial({ fog: false, /* What a spell throws past 1.2 m is still seen. */ depthWrite: false }), sp: N = positionLocal, line = (k: number, w: number): N => { const g: N = (fract as any)(sp.xy.mul(k)).sub(0.5).abs(); return smoothstep(0.5 - w, 0.5, g.x.max(g.y)); };
  studio.colorNode = mix(vec3(0.0006, 0.0008, 0.0016), vec3(0.002, 0.0028, 0.005), smoothstep(-1.2, 1.6, sp.y)).add(vec3(0.0015, 0.003, 0.0045).mul(line(10, 0.03))).add(vec3(0.003, 0.006, 0.009).mul(line(2, 0.015)));
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), studio); backdrop.position.z = -1.2; backdrop.renderOrder = -1; backdrop.frustumCulled = false; backdrop.onBeforeRender = () => {}; backdrop.scale.setScalar(1e-4); view.add(backdrop);
  // What the right hand holds: a charge of light, and sparks round it.
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false }); glow.colorNode = (shared.b as N).mul(HANDS.bright).mul(4);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), glow); orb.renderOrder = 1000; orb.frustumCulled = false; view.add(orb);
  const spark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false }); spark.colorNode = (shared.a as N).mul(HANDS.bright).mul(2.5);
  let warming = 3; const S = 90, sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.0011, 0), spark, S), seeds = Array.from({ length: S }, () => [Math.random() * 6.28, Math.random() * 6.28, 0.012 + Math.random() * 0.04, 0.6 + Math.random() * 2]);
  sparks.renderOrder = 1000; sparks.frustumCulled = false; view.add(sparks);

  const apply = () => { const l = LOOKS[HANDS.look]; shared.mode.value = l.mode; (shared.a.value as THREE.Color).set(l.a); (shared.b.value as THREE.Color).set(l.b); for (const h of [L, R]) { const m = h.mesh.material as THREE.MeshBasicNodeMaterial; m.wireframe = l.mode === 3; m.needsUpdate = true; } };
  apply();
  // The look's name shows for a moment when it changes.
  const label = document.createElement("div"); label.id = "look"; label.hidden = true; document.body.append(label); let hide = 0;
  let game: Game | undefined, cast = -9, clock = 0, holding = false, charge = 0, held = 0, fov0: number | undefined, /** The aim's last tightening at the full draw, eased in and out (0 to 1). */ fullK = 0, /** How far the aim has closed the view in (degrees): in with the draw, out fast but not in one frame; below 0, the kick out as the arrow goes. */ aimZoom = 0; const cup = new THREE.Vector3(), m3v = new THREE.Vector3(), rightAt = new THREE.Vector3(); let lastPower = 0, previewAt = 0, castSpell = 0;
  /** The flourish as the hands have it: how far through, and how much of it shows (it lets go over a moment when cut short). */ let flourishAt = 0, flourishing = 0;
  // Casting time: holding gathers the spell (full in CHARGE seconds); letting go casts it, as strong as it was gathered.
  /* A click that comes too soon after the last cast is kept, not lost: it starts the moment the hands are ready (and if already let go, casts as a tap). */ let early = false, earlyUp = false; const rested = () => clock - cast > (SPELL.current === 3 ? 0.03 : 0.3);
  const press = () => { if (!game || game.paused || FX.director) return; if (rested()) holding = true; else { early = true; earlyUp = false; } };
  const release = () => { if (early && !holding) { earlyUp = true; return; } if (!holding) return; holding = false; const power = charge; lastPower = power; castSpell = SPELL.current; held = 0; charge = 0; FX.charge = 0; cast = clock; for (const f of FX.casts) f(power); };
  const fire = (power = 0) => { press(); if (holding) { charge = power; release(); } };
  /* The studio's loop, stopped: a charge it holds is dropped, not cast. */ (globalThis as any).NEON_DROP = () => { holding = early = false; charge = 0; FX.charge = 0; };
  /* For testing. */ (globalThis as any).NEON_CAST = fire; (globalThis as any).NEON_HOLD = (on: boolean) => on ? press() : release(); (globalThis as any).NEON_HANDS = { get clock() { return clock; }, get cast() { return cast; }, warp: WARP, GRAB, BRACE, PUSH, SPEAR_GRAB, CARD_GRAB, CARD_FANNED, CARD_THROW, CARD_COCK, CARD_FOLLOW, CARD_CHEST, CARD_SWEEP, CARD_TOSS, CARD_BACK, CARD_CATCH, CARD_TWIRL, PREVIEW, SPELL };
  addEventListener("mousedown", e => { if (e.button === 0 && document.pointerLockElement) press(); });
  addEventListener("mouseup", e => { if (e.button === 0) release(); });
  addEventListener("keydown", e => {
    if (e.code !== "KeyV" || !game || game.paused) return;
    HANDS.look = (HANDS.look + 1) % LOOKS.length; localStorage.setItem("neon.hands", String(HANDS.look)); apply();
    announce(`Hands · ${LOOKS[HANDS.look].name}`);
  });
  // Which spell the hands hold: 1 and 2 pick one, the wheel and a pad's bumpers go round. Not while one is being gathered.
  const announce = (text: string) => { label.textContent = text; label.hidden = false; clearTimeout(hide); hide = setTimeout(() => { label.hidden = true; }, 1400) as unknown as number; };
  const choose = (n: number) => {
    if (!game || game.paused || holding || FX.charge > 0) return; const next = ((n % SPELL.count) + SPELL.count) % SPELL.count; if (next === SPELL.current) return;
    SPELL.current = next; announce(`Spell · ${SPELL_NAMES[next] ?? next + 1}`);
  };
  addEventListener("keydown", e => { const n = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code); if (n >= 0 && !FX.director && n < SPELL.count && !e.repeat) choose(n); });
  let wheeled = 0, bumpers = 0;
  addEventListener("wheel", e => { if (!e.deltaY || FX.director || performance.now() - wheeled < 160) return; wheeled = performance.now(); choose(SPELL.current + Math.sign(e.deltaY)); }, { passive: true });
  let trigger = false, heading = NaN, tilt = 0; const sway = new THREE.Vector2(), last = new THREE.Vector3();
  // The gait: smoothed speed, the phase of the stride, how much in the air, and the dip of a landing (a spring).
  let speed = 0, phase = 0, air = 0, rise = 0, dip = 0, dipV = 0, swayV = new THREE.Vector2(), kick = 0, kickV = 0, wasRunning = 0; const lagR = { at: new THREE.Vector3(), curl: [] as number[], ready: false, extra: new Float32Array(LAYER) }, lagL = { at: new THREE.Vector3(), curl: [] as number[], ready: false, extra: new Float32Array(LAYER) };
  /* Each hand's finger-by-finger layer, as blended this frame. */ const layerR = new Float32Array(LAYER), layerL = new Float32Array(LAYER);
  /** How far the right hand has taken up the card's grip, 0 to 1. */ let dealing = 0;
  /** And the sword's. */ let drawn = 0;

  return {
    /* Real time: a spell that slows the world does not slow the hands that gather it. */ live: true,
    clear() {
      holding = false; charge = held = lastPower = 0; cast = -9; previewAt = 0; PREVIEW.state = ""; FX.charge = 0; TINT.amount = 0; flourishAt = flourishing = 0;
      dip = dipV = kick = kickV = 0; sway.set(0, 0); swayV.set(0, 0); lagR.ready = lagL.ready = false;
      for (const s of [SPEAR_IDLE, SPARK_IDLE]) { s.play = false; s.scrub = s.t = -1; s.w = 0; s.next = Math.max(s.next, 6); }
      orb.visible = sparks.visible = false;
    },
    update(dt: number, g: Game) {
      if (PREVIEW.state) { const now = performance.now() / 1000; dt = Math.min(0.05, now - (previewAt || now)) * FX.speed; previewAt = now; if (PREVIEW.state === "charge") { charge = 1; cast = -9; } else if (PREVIEW.state === "push") { charge = 0; cast = clock + dt - 0.2; lastPower = 1; } else { charge = 0; cast = -9; } } else if (previewAt) { previewAt = 0; charge = 0; cast = -9; }
      game = g; clock += dt; const t = clock; if (early && rested() && !g.paused) { early = false; holding = true; if (earlyUp) { earlyUp = false; release(); } } g.camera.updateMatrixWorld();
      const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), rt = (pad?.buttons[7]?.value ?? 0) > 0.5; if (rt && !trigger) press(); if (!rt && trigger) release(); trigger = rt; const bump = (pad?.buttons[5]?.pressed ? 1 : 0) - (pad?.buttons[4]?.pressed ? 1 : 0); if (bump && !bumpers) choose(SPELL.current + bump); bumpers = bump; if (g.paused && holding) { holding = false; charge = 0; FX.charge = 0; }
      if (holding) { charge = Math.min(1, charge + dt / CHARGE); FX.charge = charge; }
      // While previewing, the hands need their own (unpaused) clock; pressing is not involved.
      // Sway: the hands lag behind a turn of the head, and settle.
      if (Number.isNaN(heading)) { heading = g.heading; tilt = g.tilt; last.copy(g.at); }
      // A spring (about 1.3 turns a second, half damped, as Overwatch's hands are) pulled by how fast the head turns: the hands lag, overshoot a little, settle.
      const turn = g.heading - heading, nod = g.tilt - tilt; heading = g.heading; tilt = g.tilt; const spin = dt > 0 ? turn / dt : 0, pitch = dt > 0 ? nod / dt : 0, w0 = 8.5, z0 = 0.5;
      const pullX = Math.max(-0.035, Math.min(0.035, -spin * 0.012)), pullY = Math.max(-0.03, Math.min(0.03, -pitch * 0.009));
      swayV.x += ((pullX - sway.x) * w0 * w0 - 2 * z0 * w0 * swayV.x) * dt; swayV.y += ((pullY - sway.y) * w0 * w0 - 2 * z0 * w0 * swayV.y) * dt; sway.x += swayV.x * dt; sway.y += swayV.y * dt;
      // The gait. Speed from how far the eye went; the stride's phase runs with the feet.
      const flat = dt > 0 ? Math.hypot(g.at.x - last.x, g.at.z - last.z) / dt : 0, vy = dt > 0 ? (g.at.y - last.y) / dt : 0; last.copy(g.at); speed += (Math.min(flat, 8) - speed) * (1 - Math.exp(-dt * 4)); /* the arms swing of themselves, and catch up with a change of pace in about a step */
      const moving = smooth(clamp01((speed - 0.3) / 2.2)), running = smooth(clamp01((speed - 3.8) / 2)), walking = moving * (1 - running);
      /* in the air the stride stops */ phase += dt * (1 - air) * Math.PI * (GAIT.walkSteps + (GAIT.runSteps - GAIT.walkSteps) * running); const swing = Math.sin(phase), bounce = Math.abs(Math.cos(phase)), across8 = Math.cos(phase) * 0.004 * moving; /* a figure 8: side to side once a stride, up and down once a step */
      // In the air, and the landing: a spring that dips the hands and lets them come back.
      const up = Math.abs(vy) > 0.9 ? 1 : 0, was = air; air += (up - air) * (1 - Math.exp(-dt * (up ? 10 : 6))); rise = Math.min(rise, vy);
      // Takeoff surges the hands up; a landing dips them as deep as it was hard, deepest after about a fifth of a second.
      if (was < 0.1 && up === 1 && vy > 0) dipV += 0.35 * (1 - running); if (was > 0.5 && up === 0) { dipV -= Math.min(0.7, 0.18 - rise * 0.06); rise = 0; } /* In steps of at most 1/60 s, so that a slow frame cannot throw the spring off. */ for (let n = Math.min(8, Math.ceil(dt * 60)), k = 0, h = dt / Math.max(1, n); k < n; k++) { dipV += (-dip * 170 - dipV * 17) * h; dip += dipV * h; }
      // Stopping from a sprint: the hands swing on forward a moment, and come back.
      if (wasRunning - running > dt * 1.5) kickV -= 0.9 * (wasRunning - running) / Math.max(dt, 1e-3) * dt; wasRunning = running; kickV += (-kick * 120 - kickV * 13) * dt; kick += kickV * dt;
      // The spear has its own grip and throw; which release is shown is the one that was cast, even if the spell is changed during it.
      // The tuning panel's throw: one moment of it, or running on and on.
      const scrubbed = CARD.moment >= 0 && SPELL.current === 2; if (scrubbed && CARD.looping) CARD.moment = (CARD.moment + dt) % (throwSeconds(CARD.momentPower, CARD.momentStyle) + 0.6);
      const spear = SPELL.current === 1, cards = SPELL.current === 2, as = PREVIEW.state ? SPELL.current : castSpell, thrown = as === 1, dealt = as === 2, grab = spear ? SPEAR_GRAB : cards ? CARD_GRAB : GRAB, out = dealt ? CARD_THROW : PUSH;
      /* The rain bow (bow.ts): how far it is up, how far drawn, and the snap of the hand after letting go. */ const bowUp = smooth(BOW_STATE.up), bowDraw = BOW_STATE.draw, loose = BOW_STATE.loose, snapped = loose < 9 ? ease(loose, 0, BOW.snap) : 0;
      // The card's hold is a pose of its own, taken as soon as the spell is; its flourish goes over that.
      if (CARD.flourish > 0) { flourishAt = CARD.flourish; flourishing = 1; } else flourishing = Math.max(0, flourishing - dt / 0.12);
      dealing += ((cards ? 1 : 0) - dealing) * (1 - Math.exp(-dt * 12));
      // Spirit Blade: the blade is what moves (sword.ts), and the hands are placed on it.
      const blade = SPELL.current === 3; drawn += ((blade ? 1 : 0) - drawn) * (1 - Math.exp(-dt * 11)); if (drawn < 0.01) { drawn = 0; SWORD.shown = 0; }
      // The spear's twirl and the knuckle roll (idle.ts): by F or now and then; gathering and casting cut them short.
      stepIdles(dt, SPELL.current, holding || charge > 0 || FX.charge > 0 || t - cast < 0.8 || PREVIEW.state === "charge" || PREVIEW.state === "push", !PREVIEW.state && !g.paused);
      const idling = Math.max(SPEAR_IDLE.w, SPARK_IDLE.w);
      // A card's throw is a motion of its own (cards.ts's throwPhase); its flash and the view's kick come at the release, not at the letting go.
      const style = scrubbed ? CARD.momentStyle : CARD.style, cardPower = scrubbed ? CARD.momentPower : lastPower, gonefor = scrubbed ? CARD.moment : t - cast, tossing = (dealt || scrubbed) && gonefor >= 0 && gonefor < throwSeconds(cardPower, style), toss = throwPhase(tossing ? gonefor : -1, cardPower, style);
      const cs = t - cast - (dealt ? throwRelease(lastPower, style) : 0); let pulse = cs < 0 ? 0 : cs < 0.09 ? smooth(cs / 0.09) : cs < 0.6 ? 1 - smooth((cs - 0.09) / 0.51) : 0, H = Math.max(PUSH.hold + 0.2 * lastPower, FX.flying > 0 ? cs + 0.2 : 0), push = cs < 0 ? 0 : cs < 0.09 ? smooth(cs / 0.09) : cs < H ? 1 : cs < H + 0.45 ? 1 - smooth((cs - H) / 0.45) : 0; if (PREVIEW.state === "push") { push = 1; pulse = 0; } if (dealt) { push = 0; pulse *= 0.6; } if (blade || as === 3) { push = 0; pulse *= 0.3; } if (thrown) { push = 0; pulse *= 0.25; } const ch = smooth(charge), tremble = ch * ch; /** The left hand holds the right wrist: while it gathers, and through the push. */ const brace = Math.max(spear || cards || blade ? 0 : ch, thrown || dealt ? 0 : push); shared.flash.value = Math.max(pulse * 0.35, ch * (0.2 + 0.1 * Math.sin(t * 31)));
      const still = 1 - moving, breathe = Math.sin(t * 1.4) * 0.004 * still, idle = Math.sin(t * 2.1) * 0.05 * still;
      if (drawn > 0) swordStep(dt, { moving, running, swing: phase, bounce }, blade ? charge : 0);
      for (const side of [1, -1]) {
        const h = side > 0 ? R : L, rest = side > 0 ? REST_R : REST_L, at = rest.at.clone(), F = rest.F.clone(), P = rest.P.clone();
        let curl = rest.curl.map(c => c + idle * (side > 0 ? 1 : 0.5)), spread = rest.spread, thumb = rest.thumb, across = rest.across;
        const extra = side > 0 ? layerR : layerL; extra.fill(0);
        at.y += side > 0 ? breathe : -breathe; at.x += across8; at.z += kick;
        // Walking: a small swing against the other hand, forward and a little up, and the bob of each step.
        const w = side * swing; at.add(v(0, w * 0.008 - bounce * 0.007, -w * GAIT.walkSwing).multiplyScalar(walking)); curl = curl.map(c => c - walking * 0.06);
        // Walking, the left hand goes down out of sight; the right keeps the charge. It comes back to stand, and to sprint.
        if (side < 0) { at.y -= 0.24 * walking; at.z += 0.05 * walking; }
        // Sprinting like an anime hero: flat knife hands, fingers together, thumb along the index, palms in; each chops up into view, holds, and snaps back.
        const sprint = running * (1 - air); if (sprint > 0) {
          const u = snap(side * swing), fwd = Math.max(u, 0), knife = { at: v(side * (0.2 - 0.035 * fwd), -0.25 + GAIT.runRise * u - bounce * 0.012, -0.34 - GAIT.runSwing * u), F: v(-side * 0.12, 0.45 + 0.35 * u, -0.85 + 0.12 * u), P: v(-side, -0.05, 0.08) };
          at.lerp(knife.at, sprint); F.lerp(knife.F, sprint); P.lerp(knife.P, sprint);
          curl = curl.map((c, i) => c + (KNIFE[i] - c) * sprint); spread += (-0.07 - spread) * sprint; thumb += (0.35 - thumb) * sprint; across += (0.6 * h.hand - across) * sprint;
        }
        // Jumping: see above; landing dips them.
        /* In the air the hands go down and loosen, the more so from a sprint. */ at.add(v(side * 0.015 * air, -(0.03 + 0.11 * running) * air + dip, 0.02 * air * running)); curl = curl.map(c => c * (1 - 0.3 * air)); spread += 0.08 * air;
        // Sakura Cards: the right hand holds its card up wherever the gait takes it.
        /** Goes `w` of the way to a pose. */
        const toward = (p: CardPose, w: number) => { at.lerp(p.at, w); F.lerp(turned(p.F, p.rot), w); P.lerp(turned(p.P, p.rot), w); curl = curl.map((c, i) => c + (p.curl[i] - c) * w); spread += (p.spread - spread) * w; thumb += (p.thumb - thumb) * w; across += (p.across - across) * w; blendFingers(extra, p, w); };
        if (side > 0 && dealing > 0.01) { const gait = v(across8, breathe - bounce * 0.007 * moving + dip - 0.05 * running * air, kick - side * swing * 0.012 * moving); toward(CARD_GRAB, dealing); at.addScaledVector(gait, dealing); }
        // Gathering (right hand): drawn back, palm turned forward, fingers bent into a claw that trembles more as the charge grows. The left comes up a little.
        if (side > 0 && cards && ch > 0) { toward(CARD_FANNED, ch); at.add(v(Math.sin(t * 47), Math.sin(t * 53 + 1), 0).multiplyScalar(0.002 * tremble)); }
        if (side > 0 && !cards && !blade && !spear && ch > 0) {
          at.lerp(grab.at, ch).add(v(Math.sin(t * 47), Math.sin(t * 53 + 1), 0).multiplyScalar(0.003 * tremble));
          F.lerp(turned(grab.F, grab.rot), ch); P.lerp(turned(grab.P, grab.rot), ch);
          // Each finger flexes on its own slow rhythm round the ball, as fingers knead something they hold; a fine tremble on top when it is full.
          curl = curl.map((c, i) => c + (grab.curl[i] - c) * ch + (Math.sin(t * (2.3 + i * 0.37) * grab.kneadSpeed + i * 1.9) * 0.09 + Math.sin(t * (4.1 + i * 0.5) * grab.kneadSpeed + i * 0.7) * 0.04) * grab.knead * ch + Math.sin(t * 40 + i) * 0.03 * tremble);
          blendFingers(extra, grab, ch);
          spread += (grab.spread + Math.sin(t * 1.7) * 0.05 - spread) * ch; thumb += (grab.thumb + Math.sin(t * 2.9 + 2) * 0.07 - thumb) * ch; across += (grab.across - across) * ch;
        }
        if (side < 0 && brace > 0) {
          const k = smooth(brace), r = rightAt, s = HANDS.size.value as number, o = BRACE.off; at.lerp(v(r.x / HANDS.apart + o.x * s, r.y + o.y * s, r.z / HANDS.reach + o.z * s), k);
          F.lerp(turned(BRACE.F, BRACE.rot), k); P.lerp(turned(BRACE.P, BRACE.rot), k); curl = curl.map((c, i) => c + (BRACE.curl[i] - c) * k); spread += (BRACE.spread - spread) * k; thumb += (BRACE.thumb - thumb) * k; across += (BRACE.across - across) * k; blendFingers(extra, BRACE, k);
        }
        if (flourishing > 0 && cards) {
          const { a, b, x } = cardKey(side > 0, flourishAt), w = flourishing;
          // The gait goes on under the poses: each is taken with its sway added.
          const gait = v(across8, side * breathe - bounce * 0.007 * moving + dip - 0.05 * running * air, kick - side * swing * 0.012 * moving);
          const to = (p: CardPose, much: number) => toward({ ...p, at: p.at.clone().add(gait) }, much);
          if (a && b) { to(a, w); to(b, x * w); at.y += Math.sin(x * Math.PI) * FLOURISH.arcHand * Math.min(1, a.at.distanceTo(b.at) * 20) * w; } else if (a) to(a, (1 - x) * w); else if (b) to(b, x * w);
          // And the hands' own moving: throwing, reaching, giving, working the card.
          const move = flourishMotion(side > 0, flourishAt), r = move.rot.multiplyScalar(w);
          at.addScaledVector(move.at, w); F.copy(turned(F, r)); P.copy(turned(P, r));
          curl = curl.map((c, i) => Math.max(-0.22, Math.min(1.5, c + move.curl[i] * w))); spread += move.spread * w; thumb = Math.max(0, thumb + move.thumb * w); across += move.across * w;
        }
        // Sakura Cards' throws: wound up, whipped through the release, flung on past it, and back with a little bounce; the left answers.
        if (cards && tossing) {
          const gait = v(across8, side * breathe - bounce * 0.007 * moving + dip - 0.05 * running * air, kick - side * swing * 0.012 * moving);
          if (side > 0) {
            const to = (p: CardPose, much: number) => { if (much) toward({ ...p, at: p.at.clone().add(gait) }, much); };
            to(CARD_FANNED, smooth(cardPower) * (1 - ease(gonefor, 0, throwRelease(cardPower, style) - (style ? CARD_MOTION.sweepSnap : CARD_MOTION.snap))));
            if (style) { to(CARD_CHEST, toss.cock); to(CARD_SWEEP, toss.thrown); /* The bow of the slash: forward, round the chest. */ at.z -= toss.arc * CARD_MOTION.sweepArc; }
            else { to(CARD_COCK, toss.cock); to(CARD_THROW, toss.thrown); to(CARD_FOLLOW, toss.follow); /* Up and out to the right before it comes across. */ at.x += toss.arc * CARD_MOTION.arc * 0.8; at.y += toss.arc * CARD_MOTION.arc; }
            // A fan keeps its thumb-and-index pinch (CARD_FANNED's fingers) till it leaves, and then they fling open.
            const pinch = smooth(Math.min(1, cardPower * 1.4)) * (1 - ease(gonefor, throwRelease(cardPower, style), throwRelease(cardPower, style) + 0.05));
            if (pinch) { curl = curl.map((c, i) => c + (CARD_FANNED.curl[i] - c) * pinch); spread += (CARD_FANNED.spread - spread) * pinch; thumb += (CARD_FANNED.thumb - thumb) * pinch; across += (CARD_FANNED.across - across) * pinch; blendFingers(extra, CARD_FANNED, pinch); }
            curl = curl.map(c => Math.max(-0.24, Math.min(1.5, c))); thumb = Math.max(0, thumb);
          } else {
            const m = CARD_MOTION.counter, f = style ? toss.thrown : toss.follow, c = toss.cock * (1 - Math.max(0, Math.min(1, toss.thrown)));
            /* The sweep's left hand gets out of the card's way, then is flung back the other way. */ if (style) at.add(v(m * (-1.2 * c - 1.3 * f), m * (-1.6 * c - 0.6 * f), m * (0.5 * c + 0.6 * f))); else at.add(v(m * (0.5 * c - f), m * (0.5 * c - 0.7 * f), m * (-0.8 * c + f)));
            spread += 0.12 * f; curl = curl.map(x => x - 0.2 * c + 0.25 * f);
          }
        }
        // Spirit Blade: both hands go where the sword is (the right leads; the left is laid on it after).
        if (drawn > 0) { const p = swordHand(side, h, HANDS.size.value as number); p.at.x /= HANDS.apart; p.at.z /= HANDS.reach; if (side < 0) { p.at.x -= sway.x; p.at.y -= sway.y; } p.at.y += dip - 0.05 * air; toward(p, smooth(drawn) * (side < 0 ? smooth(SWORD.both) : 1)); if (side < 0) at.y -= smooth(drawn) * (1 - smooth(SWORD.both)) * 0.5; }
        // The rain bow: the left hand comes up gripping it; the right pinches the string, draws to the jaw and snaps open.
        if (bowUp > 0.001) {
          const gait = v(across8 * 0.5, side * breathe * 0.4 - bounce * 0.004 * moving + dip - 0.03 * running * air, 0);
          const aim = smooth(BOW_STATE.aim), flat = smooth(BOW_STATE.flat);
          const to = (p: CardPose, much: number) => { if (much > 0.001) toward({ ...p, at: p.at.clone().add(gait) }, much); };
          /* Upright, then as far as it is laid flat (every third quick shot) its own tuned poses. */ const both = (up: CardPose, laid: CardPose, much: number) => { to(up, much); to(laid, much * flat); };
          if (side < 0) {
            /* Carried at the side: swung up and down with the stride when walking, held flat across when running; then raised to aim. */
            /* The panel can show it walking or running while standing still. */ const shown = BOW_STATE.show, running_ = shown >= 0 ? shown : running, walking_ = shown >= 0 ? 1 - shown : walking, phase_ = shown >= 0 ? t * 9 : phase;
            BOW_STATE.running = running_;
            const swung = BOW_CARRY.swing * walking_ * Math.sin(phase_), roll = -Math.max(-40, Math.min(30, BOW.carryCant + (BOW.runCant - BOW.carryCant) * running_ - 11)) /* the wrist turns only a little; the bow lies over in the fist */;
            toward({ ...BOW_HOLD, at: BOW_CARRY.at.clone().lerp(BOW_CARRY.run, running_).add(gait).add(v(0, swung, 0)), rot: v(BOW_HOLD.rot.x + swung * 300, BOW_HOLD.rot.y, BOW_HOLD.rot.z + roll).add(BOW_CARRY.rot.clone().lerp(BOW_CARRY.runRot, running_)) }, bowUp);
            both(BOW_HOLD, BOW_HOLD_FLAT, bowUp * aim); /* Upright shots moved as tuned, quick or charged. */ { const c = BOW_STATE.charged, w = bowUp * aim * (1 - flat); at.x += (BOW.quickShift + (BOW.chargeShift - BOW.quickShift) * c) * w; at.y += (BOW.quickLift + (BOW.chargeLift - BOW.quickLift) * c) * w; } /* The bow arm pushes out against the draw. */ at.z -= BOW.push * smooth(bowDraw) * bowUp * aim; const u = loose < 9 ? loose / 0.045 : 0; at.z -= BOW.kick * (u > 0 ? u * Math.exp(1 - u) : 0) * bowUp;
          } else {
            /* Carried, the bow is the left hand's alone: the right is out of sight until it comes to the string. */ at.y -= 0.6 * bowUp * (1 - aim);
            both(ARROW_NOCK, ARROW_NOCK_FLAT, bowUp * aim); /* Nock, then half, then full draw. */ both(ARROW_HALF, ARROW_HALF_FLAT, bowUp * aim * smooth(Math.min(1, bowDraw * 2))); both(ARROW_DRAW, ARROW_DRAW_FLAT, bowUp * aim * smooth(Math.max(0, bowDraw * 2 - 1))); both(BOW_RELEASE, BOW_RELEASE_FLAT, bowUp * aim * snapped); { const c = BOW_STATE.charged, w = bowUp * aim * (1 - flat); at.x += (BOW.quickShift + (BOW.chargeShift - BOW.quickShift) * c) * w; at.y += (BOW.quickLift + (BOW.chargeLift - BOW.quickLift) * c) * w; }
            // Held at the full, the arm shakes with it.
            const shake = 0.0016 * BOW.tremble * clamp01((bowDraw - 0.8) / 0.2) * bowUp; at.x += Math.sin(t * 47) * shake; at.y += Math.sin(t * 53 + 1) * shake;
          }
        }
        if (idling > 0) {
          const gait = v(across8, side * breathe - bounce * 0.007 * moving + dip - 0.05 * running * air, kick - side * swing * 0.012 * moving);
          const move = idleHand(side > 0, SPEAR_GRAB, (p, w) => toward({ ...p, at: p.at.clone().add(gait) }, w));
          if (move) {
            at.add(move.at); F.copy(turned(F, move.rot)); P.copy(turned(P, move.rot));
            curl = curl.map((c, i) => Math.max(-0.22, Math.min(1.5, c + move.curl[i]))); spread += move.spread; thumb = Math.max(0, thumb + move.thumb);
          }
        }
        // The cast (right hand): a palm strike that the gait gives way to.
        if (side > 0 && push > 0) { at.lerp(out.at, push).add(v(Math.sin(t * 43), Math.sin(t * 51), 0).multiplyScalar(0.004 * pulse)); F.lerp(turned(out.F, out.rot), push); P.lerp(turned(out.P, out.rot), push); curl = curl.map((c, i) => c + (out.curl[i] - c) * push); spread += (out.spread - spread) * push; thumb += (out.thumb - thumb) * push; across += (out.across - across) * push; blendFingers(extra, out, push); }
        // Follow-through: the hand trails what it is asked a little, and each finger settles a moment after the one before.
        const lag = side > 0 ? lagR : lagL, ka = 1 - Math.exp(-dt * GAIT.follow); if (!lag.ready) { lag.at.copy(at); lag.curl = curl.slice(); lag.extra.set(extra); lag.ready = true; }
        /* In a flourish the hand keeps closer to what it is asked, or its snaps are smoothed away. */ const sharp = cards && tossing ? 9 : drawn > 0.6 ? 14 : 0; lag.at.lerp(at, 1 - (1 - ka) ** (1 + flourishing + idling * 2 + sharp + (bowUp > 0.5 ? (loose < 0.3 ? 4 : 1) : 0))); lag.curl = lag.curl.map((c, i) => c + (curl[i] - c) * (1 - Math.exp(-dt * (16 - i * 2.2) * (1 + sharp * 0.5 + idling))));
        /* The layer settles with its finger's curl; the thumb's at once, as its curl does. */
        for (let d = 0; d < 5; d++) { const a = d ? 1 - Math.exp(-dt * (16 - (d - 1) * 2.2) * (1 + sharp * 0.5)) : 1; for (let k = 0; k < 3; k++) lag.extra[d * 3 + k] += (extra[d * 3 + k] - lag.extra[d * 3 + k]) * a; lag.extra[SPLAY + d] += (extra[SPLAY + d] - lag.extra[SPLAY + d]) * a; }
        lag.extra[SWING] = extra[SWING];
        const placed = lag.at.clone().add(v(sway.x, sway.y, 0)).multiply(v(HANDS.apart, 1, HANDS.reach)); if (side > 0) rightAt.copy(placed); place(h, placed, F, P); pose(h, { curl: lag.curl, spread, thumb, across }, lag.extra);
        if (side > 0 && drawn > 0) swordHeld(h, drawn);
      }
      backdrop.scale.setScalar(STUDIO.on ? 1 : 1e-4); view.matrix.copy(g.camera.matrixWorld); view.visible = !FX.director; view.updateMatrixWorld(true);
      // Where the left fist holds the bow, and where the right hand's thumb and first finger meet (the arrow's nock).
      if (BOW_STATE.up > 0.001) { view.worldToLocal(fistAt(L, HANDS.size.value as number, BOW_STATE.grip)); view.worldToLocal(pinchAt(R, BOW_STATE.nock)); }
      for (const h of [L, R]) { h.own.wrist.value.copy(h.wristRest).applyMatrix4(h.group.matrixWorld); h.own.along.value.copy(h.f).transformDirection(h.group.matrixWorld); h.own.side.value.copy(h.across).transformDirection(h.group.matrixWorld); }
      RIGHT.along.copy(R.f).transformDirection(R.group.matrixWorld); RIGHT.palm.copy(R.p).transformDirection(R.group.matrixWorld); RIGHT.side.crossVectors(RIGHT.palm, RIGHT.along).normalize();
      { const l = LOOKS[HANDS.look]; (shared.a.value as THREE.Color).set(l.a).lerp(TINT.a, TINT.amount); (shared.b.value as THREE.Color).set(l.b).lerp(TINT.b, TINT.amount); }
      held = holding || PREVIEW.state === "charge" ? Math.max(held, ch) : held * Math.exp(-dt * 7); const show = held > 0.02 && !spear && !cards && !blade && !((thrown || dealt) && push > 0); /* Drawn in the first frames whatever the hand does, so that no pipeline is made at the first cast. */ orb.visible = sparks.visible = show || warming-- > 0;
      { const size = HANDS.size.value as number, palm = v3.copy(R.palmRest).applyMatrix4(R.group.matrixWorld), tips = cup.set(0, 0, 0); for (const b of R.tips) tips.add(b.getWorldPosition(m3v)); tips.divideScalar(R.tips.length);
        const normal = m3v.copy(R.p).transformDirection(R.group.matrixWorld); orb.position.copy(R.wristRest).applyMatrix4(R.group.matrixWorld).lerp(palm, grab.ball.x).lerp(tips, grab.ball.y).addScaledVector(normal, (grab.ball.z + (spear || cards ? 0 : pulse * 0.3)) * size); view.worldToLocal(orb.position); }
      orb.scale.setScalar((0.25 + 0.75 * held) * (1 + 0.15 * Math.sin(t * (9 + 20 * ch))) * (1 + ch * 1.2) * (charge >= 1 ? 1 + 0.12 * Math.sin(t * 31.4) : 1) * (cs >= 0 && cs < 0.07 ? 0.55 : 1) * (1 + pulse * 1.5) * (HANDS.size.value as number)); orb.updateMatrix();
      for (let i = 0; i < S; i++) { const [a0, bb, r0, sp] = seeds[i], u = a0 + t * sp * (1 + 3 * ch), r = r0 * (1 - 0.45 * ch) * held * (HANDS.size.value as number); m4.makeTranslation(orb.position.x + Math.cos(u) * r * Math.sin(bb + t), orb.position.y + Math.sin(u * 1.3) * r, orb.position.z + Math.sin(u) * r * Math.cos(bb)); sparks.setMatrixAt(i, m4); }
      sparks.instanceMatrix.needsUpdate = true; view.updateMatrixWorld(true);
      // What the idles need of the hands: the left hand's grip (where the spear sits in it), and the right hand's knuckles.
      { const at = IDLE_AT.left.copy(L.palmRest).applyMatrix4(L.group.matrixWorld), tips = cup.set(0, 0, 0); for (const b of L.tips) tips.add(b.getWorldPosition(m3v)); tips.divideScalar(L.tips.length);
        v3.copy(L.wristRest).applyMatrix4(L.group.matrixWorld).lerp(at, SPEAR_GRAB.ball.x).lerp(tips, SPEAR_GRAB.ball.y).addScaledVector(m3v.copy(L.p).transformDirection(L.group.matrixWorld), SPEAR_GRAB.ball.z * (HANDS.size.value as number)); at.copy(v3);
        IDLE_AT.back.copy(RIGHT.palm).negate(); R.fingers.forEach((joints, i) => joints[0].b.getWorldPosition(IDLE_AT.knuckles[i])); }
      // The air round the hand bends while it casts, and a ring runs out from it as it lets go; the colours part.
      orb.getWorldPosition(FX.palm); R.tips.forEach((b, i) => b.getWorldPosition(FX.tips[i]));
      L.tips.forEach((b, i) => b.getWorldPosition(CARD_LEFT.tips[i])); CARD_LEFT.seen = true;
      // The view closes in a little as it gathers, and kicks back out as it lets go.
      if (!FX.director) { const cam = g.camera as THREE.PerspectiveCamera; fov0 ??= cam.fov; fullK += ((spear && charge >= 1 ? 1 : 0) - fullK) * (1 - Math.exp(-dt * 6)); { const to = spear ? BOW.zoom * ch ** 1.6 + BOW.zoomFull * fullK * (1 + 0.08 * Math.sin(t * 5)) - 2.2 * BOW.zoomKick * pulse : 0; aimZoom += (to - aimZoom) * (1 - Math.exp(-dt * 14)); } const want = spear || Math.abs(aimZoom) > 0.01 ? fov0 - aimZoom : fov0 - 3 * ch + 2.2 * pulse; if (Math.abs(cam.fov - want) > 1e-3) { cam.fov = want; cam.updateProjectionMatrix(); } WARP.focus.value = ch; const aim = spear ? ch ** 1.6 : 0; WARP.aim.value = aim * BOW.distort * (1 + fullK * (0.15 + 0.1 * Math.sin(t * 5))); aimSound(aim); } const seen = FX.palm.clone().project(g.camera), ring = !dealt && !thrown && as !== 3 && cs >= 0 && cs < 0.55 ? (1 - cs / 0.55) ** 2 : 0;
      (WARP.at.value as THREE.Vector2).set((seen.x + 1) / 2, WARP_UP ? (seen.y + 1) / 2 : (1 - seen.y) / 2); WARP.haze.value = ch * 0.15 + pulse * 0.7 + ring * 0.35; WARP.suck.value = (blade ? 0 : ch) * grab.pull * (charge >= 1 ? 1 + 0.15 * Math.sin(t * 31.4) : 1); WARP.suckSize.value = grab.pullSize; { const cam = g.camera as THREE.PerspectiveCamera, deep = Math.max(0.05, -orb.position.z); WARP.ballR.value = orb.visible ? 0.011 * orb.scale.x / (deep * 2 * Math.tan(cam.fov * DEG / 2)) : 0; }; WARP.ring.value = ring; WARP.radius.value = Math.max(0, cs) * 1.5; WARP.split.value = ch * 0.55 + pulse * 0.6 + ring * 0.4;
    },
  };
}
