// Spirit Blade (刀), the fourth spell: a katana of orange spirit light, built here in code. The right hand holds the tsuka
// just under the guard, the left at its end. Standing, the left runs slowly along the flat of the blade and the loop ends in
// a chiburi flick (F plays it at once); walking, both hold it ready. A click is one sharp cut (kesa-giri, kiri-age,
// yoko-giri in turn), with a short cooldown between; held, it is drawn back to the right and fills with "sword qi", and let
// go it throws a crescent wave of it (two crossed at full charge, which score the street as they go, and whoever stands
// ahead is caught: a burst of cuts crosses each in a sphere of bent space, then the picture round them breaks, picture.ts). What is animated is the blade's frame (grip point, blade direction, edge direction, camera space); the hands
// are placed on it (hands.ts asks `swordHand`). Everything is made at the start and kept in the scene.
import * as THREE from "three/webgpu";
import { abs, atan, attribute, dot, exp, float, floor, fract, mix, normalView, normalize, positionView, pow, sin, smoothstep, step, time, uniform, uv, vec2 } from "three/tsl";
import type { Town } from "../town.ts";
import { CUT_SPHERES, CUT_TEARS, GLASS_WARP, SWORD_SLICES, WARP } from "../picture.ts";
import { rand } from "./effects.ts";
import { FX, HELD, INSPECT, SOLIDS, SPELL, TARGETS, hit, impact, inWall, type Target } from "./fx.ts";
import type { Game, System } from "./game.ts";
import { PREVIEW, TINT, type Fingers } from "./hands.ts";
import { styled, weight } from "./style.ts";
import { swordClank, swordGlass, swordHit, swordHum, swordSwish, ready as chime, play } from "./sound.ts";

type N = any;
const ME = 3; SPELL.count = Math.max(SPELL.count, 4);
const DEG = Math.PI / 180;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x)), smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };

// ---------------------------------------------------------------- what is tuned (F2)

/** A place of the blade: `at` where the right fist holds it (camera space, m); `rot` degrees: x how far the blade leans
 *  forward from upright, y how far to the right (90: flat to the right, -90: flat to the left), z its turn about itself
 *  (0: edge forward). */
export type BladeKey = { at: THREE.Vector3; rot: THREE.Vector3 };
const key = (at: [number, number, number], rot: [number, number, number]): BladeKey => ({ at: v3(...at), rot: v3(...rot) });
/** How the hands hold it: `angle` turns the blade in the fist (degrees), `palm` where in the hand the handle lies (x from
 *  the wrist to the palm, y off the palm in m), `hold` from the right fist up to the guard, `gap` from the right fist down
 *  to the left (m), the blade's length and width, its colour, then the fingers: little and ring tight, index and thumb loose. */
export const SWORD_GRIP = { reverse: 1, angle: v3(-10, -3, 0), palm: v3(0.52, -0.02, 0), gap: 0.145, hold: 0.052, length: 0.66, width: 1, hue: 28, curl: [0.95, 1.2, 1.45, 1.55], thumb: 0.7, across: 0.65, spread: -0.04 };
/** Standing: the blade held across the view, and the left hand's way along it (shares of the blade's length; `off` how far
 *  off its flat, m; seconds out, back and at rest; `turn` degrees the wrist turns now and then). The loop ends with a
 *  chiburi: `flick` where the blade is snapped to, and how long the flick and the way back take. */
export const SWORD_IDLE = { pose: key([0.133, -0.028, -0.16], [16, -76, -90]), from: 0.08, to: 0.8, off: 0.022, out: 4.6, back: 2.3, rest: 1.4, turn: 70, flick: key([0.211, -0.156, -0.312], [78, 62, 90]), flickFor: 1.45, curl: [0.06, 0.04, 0.9, 1.05], thumb: 0.65, across: 0.45, spread: 0.02 };
/** Ready (standing and walking): one hand, in reverse grip, low and left of the middle (where the left hand would be), the back of the hand up, the blade out by the little finger and across to the right; running, lower. */
export const SWORD_READY = { walk: key([-0.06, -0.1, -0.27], [22, 84, 50]), run: key([-0.05, -0.155, -0.28], [18, 90, 50]) };
/** The three cuts: from, to, and how much further forward the blade leans halfway (degrees). */
export const SWORD_CUTS = [
  { from: key([0.164, -0.031, -0.28], [-18, 48, 0]), to: key([-0.039, -0.37, -0.312], [52, -118, 0]), bow: -2, twist: 0, sweep: 0 },
  { from: key([-0.039, -0.187, -0.296], [30, -115, 0]), to: key([0.156, -0.26, -0.305], [14, 52, 0]), bow: 20, twist: 25, sweep: 0 },
  { from: key([0.187, -0.101, -0.28], [2, 100, 0]), to: key([-0.078, -0.315, -0.312], [12, -102, 0]), bow: 39, twist: -25, sweep: 0 },
];
/** Gathering: drawn back up to the right (between hasso and waki-gamae, so that the blade stays in sight); and where the release ends. */
export const SWORD_CHARGE = { pose: key([0.135, -0.14, -0.19], [22, 48, 0]), end: key([-0.135, -0.19, -0.255], [44, -106, 0]), bow: 12 };
/** Seconds: into the cut's start, the beat held there, the swing, the recoil past its end, the cooldown before the next cut
 *  (from the swing's end) and the way back; how long a combo waits; the release's swing and hold; the trail; the lunge (m). */
export const SWORD_TIMING = { windup: 0.15, beat: 0.1, swing: 0.065, follow: 0.26, cooldown: 0.5, settle: 0.6, combo: 1, release: 0.06, releaseHold: 0.32, trail: 0.16, lunge: 1.5 };
/** Which cut of the three (0 to 2) is landing, for whoever it lands on. */
export const SWORD_HIT = { index: 0 };
/** The weight of a cut: the world's stop on a hit (s), the eye's nudge (degrees), the smear's width and the warped air. */
export const SWORD_FEEL = { hitStop: 0.07, /** The third cut of the combo holds it this many times as long. */ finisher: 1.8, /** A cut that fells what it hits holds the world at least this long (s). */ killStop: 0.16, /** A charged wave that lands, or a cut that kills, slows the world: for this long at full charge (s), this deep (0 to 1). */ slowmo: 0.7, slowmoDepth: 0.8, /** A kill with a cut slows it this long (s). */ killSlow: 0.3, nudge: 2.6, smear: 1, warp: 1, /** How long the air a cut warped stays warped (s), well after its smear is gone. */ air: 0.6 };
/** The world cut of a full release: how many cuts to each enemy (4 to 7), how many enemies (to 4), how wide the burst of
 *  cuts is and how far ahead one can be caught (m), the seconds between cuts and after the last before the picture breaks,
 *  how much the space is bent, how far the shards part, seconds they hang, the whole's strength, and how long the scar the
 *  waves leave on the street lasts (s). */
export const SWORD_GLASS = { cuts: 7, clusters: 4, size: 7, far: 26, stagger: 0.055, linger: 1.4, distort: 1, split: 1, hold: 5, strength: 1, scar: 2.2, /** How long each burst's area stays marked on the street (s). */ ground: 6 };

// ---------------------------------------------------------------- the blade's frame and its motion

type Frame = { at: THREE.Vector3; b: THREE.Vector3; e: THREE.Vector3 };
const frame = (): Frame => ({ at: v3(), b: v3(0, 1, 0), e: v3(0, 0, -1) });
const euler = new THREE.Euler(0, 0, 0, "ZXY");
/** The blade and edge of a key's angles (lean forward, lean right, turn). */
function aim(rx: number, ry: number, rz: number, out: Frame) {
  euler.set(-rx * DEG, rz * DEG, -ry * DEG, "ZXY"); out.b.set(0, 1, 0).applyEuler(euler); out.e.set(0, 0, -1).applyEuler(euler); return out;
}
const toFrame = (k: BladeKey, out: Frame) => { out.at.copy(k.at); return aim(k.rot.x, k.rot.y, k.rot.z, out); };
function square(f: Frame) { f.b.normalize(); f.e.addScaledVector(f.b, -f.e.dot(f.b)); if (f.e.lengthSq() < 1e-6) f.e.set(0, 0, -1).addScaledVector(f.b, f.b.z); f.e.normalize(); return f; }
function blend(a: Frame, b: Frame, t: number, out: Frame) { out.at.lerpVectors(a.at, b.at, t); out.b.lerpVectors(a.b, b.b, t).normalize(); out.e.lerpVectors(a.e, b.e, t); return square(out); }
const copy = (a: Frame, out: Frame) => { out.at.copy(a.at); out.b.copy(a.b); out.e.copy(a.e); return out; };
const swingA = frame(), swingB = frame(), flickF = frame();
type Cut = { from: BladeKey; to: BladeKey; bow: number; /** Degrees added halfway: the edge turned, and the blade swept right. */ twist?: number; sweep?: number };
const RELEASE: Cut = { get from() { return SWORD_CHARGE.pose; }, get to() { return SWORD_CHARGE.end; }, get bow() { return SWORD_CHARGE.bow; } };
const cutOf = (index: number) => (index === 3 ? RELEASE : SWORD_CUTS[index]);
/** The blade `x` (0 to 1) of the way through a swing; its edge leads the way it goes. */
function swung(K: Cut, x: number, out: Frame) {
  const put = (s: number, f: Frame) => { const a = K.from.rot, b = K.to.rot, lift = Math.sin(Math.PI * clamp01(s)); aim(a.x + (b.x - a.x) * s + K.bow * lift, a.y + (b.y - a.y) * s + (K.sweep ?? 0) * lift, a.z + (b.z - a.z) * s + (K.twist ?? 0) * lift, f); f.at.lerpVectors(K.from.at, K.to.at, s); f.at.z -= 0.08 * lift; };
  put(x, out); put(x - 0.06, swingA); put(x + 0.06, swingB); out.e.copy(swingB.b).sub(swingA.b); return square(out);
}

export const SWORD = {
  /** What F2 shows: "" none, "idle", "cut1".."cut3", "charge", "release". */
  preview: "",
  /** The blade as it is in the right hand, camera space: where the fist is, the blade's and the edge's ways. */
  held: frame(), shown: 0,
  /** What the motion asks of the hands this frame, and how far the left is off the grip and on the blade. */
  want: frame(), glide: 0, along: 0,
  /** Gathered, 0 to 1 (the stance), and the charge as given. */
  stance: 0, charge: 0,
  /** The wrist's turn now (0 to 1), for the glint. */ turning: 0,
  /** The fists' squeeze that stops a cut (0 to 1). */ squeeze: 0,
  /** In the swing itself: the blade is not drawn, its smear is. */ smearing: false,
  /** For testing: the action stands still where it is. */ frozen: false,
  /** The left hand on the sword (0 to 1): off it when the blade is only held, on it to cut, gather, or wipe the blade. */ both: 0,
};
type Act = { index: number; t: number; hit: boolean; power: number; queued: boolean; ready: boolean; from: Frame };
let act: Act | undefined, combo = 0, sinceCut = 9, idleClock = 0, still = 0, inspecting = 0, previewClock = 0, was = "";
const rest = frame(), ready = frame(), runF = frame(), target = frame();
/** Told of the moments of a cut and a release (the system below). */
const events = { swing: (_: number) => {}, strike: (_: number) => {}, release: (_: number) => {}, ready: () => {}, flick: () => {} };
const start = (index: number, power = 0): Act => ({ index, t: 0, hit: false, power, queued: false, ready: false, from: copy(SWORD.want, frame()) });
/** When a cut's swing begins and ends, and when the next may follow. */
const swingStart = (index: number) => (index === 3 ? 0.012 : SWORD_TIMING.windup + SWORD_TIMING.beat);
const swingEnd = (index: number) => swingStart(index) + (index === 3 ? SWORD_TIMING.release : SWORD_TIMING.swing);
const cooled = (a: Act) => swingEnd(a.index) + (a.index === 3 ? SWORD_TIMING.releaseHold : SWORD_TIMING.cooldown);

/** A click. During a cut or its cooldown it is kept (one), and cuts the moment the cooldown ends. */
function cut() {
  SWORD.frozen = false; inspecting = 0;
  if (act && act.t < cooled(act)) { act.queued = true; return; }
  /* The next in the combo: after a cut still going, or one just settled within the combo window; after a pause, the first again. */ if (act && act.index < 3) combo = (act.index + 1) % 3; else if (sinceCut > SWORD_TIMING.combo || (act && act.index === 3)) combo = 0; else if (!act) combo = (combo + 1) % 3;
  act = start(combo);
}
function release(power: number) { SWORD.frozen = false; inspecting = 0; act = start(3, power); combo = 0; sinceCut = 9; }

/** For the studio's loop: cut `index` (0 to 2) alone, from wherever the blade is; gives the seconds till it is back at rest. */
export function swordPlay(index: number) { SWORD.preview = ""; SWORD.frozen = false; inspecting = 0; act = start(index); combo = index; sinceCut = 0; return cooled(act) + SWORD_TIMING.settle; }

/** Moves the blade on by `dt` real seconds. `moving`, `running`: the gait, 0 to 1. */
export function swordStep(dt: number, gait: { moving: number; running: number; swing: number; bounce: number }, charge: number) {
  const T = SWORD_TIMING, P = SWORD.preview, I = SWORD_IDLE, wipe = I.out + I.back + I.rest, cycle = wipe + I.flickFor;
  if (P !== was) { was = P; previewClock = 0; act = undefined; SWORD.frozen = false; if (P === "idle") { idleClock = 0; still = 1; } }
  if (P) {
    previewClock -= dt;
    if (P.startsWith("cut") && previewClock <= 0) { previewClock = 1.1; combo = Number(P[3]) - 1; act = start(combo); }
    if (P === "release" && previewClock <= 0) { previewClock = 1.8; toFrame(SWORD_CHARGE.pose, SWORD.want); act = start(3, 1); }
    charge = P === "charge" ? 1 : 0; gait = { moving: 0, running: 0, swing: 0, bounce: 0 };
  }
  SWORD.charge = charge; SWORD.stance = smooth((charge - 0.2) / 0.3);
  // F: the blade-wipe at once, from its start, and played through once even on the move.
  if (INSPECT.want && SPELL.current === ME && !act && charge <= 0) { inspecting = cycle; idleClock = 0; still = Math.max(still, 0.5); }
  inspecting = act || charge > 0 ? 0 : Math.max(0, inspecting - dt);
  // What it does when nothing else is asked: idle across the view when standing, ready when on the move.
  // The blade-wipe plays only when asked (F); standing still the blade is just held, ready.
  still = P === "idle" ? 1 : inspecting > 0 ? Math.min(1, still + dt * 4) : Math.max(0, still - dt * (gait.moving > 0.15 || act || charge > 0 ? 6 : 2.2));
  const before_ = idleClock % cycle;
  if (still <= 0) idleClock = 0; else idleClock += dt;
  const c = idleClock % cycle, k = smooth(still);
  toFrame(I.pose, rest);
  // Now and then (every other round) the wrist turns slowly and the edge catches the light.
  const second = Math.floor(idleClock / cycle) % 2 === 1, turning = second ? Math.sin(Math.PI * clamp01((c - 0.6) / 2.6)) ** 2 : 0; SWORD.turning = turning * k;
  if (turning) aim(I.pose.rot.x - turning * 8, I.pose.rot.y + turning * 9, I.pose.rot.z - turning * I.turn, rest);
  // Chiburi: a short lift, a snap out to the side, held a breath, and back.
  if (c > wipe) {
    const u = (c - wipe) / I.flickFor, much = u < 0.3 ? -0.18 * smooth(u / 0.3) : u < 0.42 ? -0.18 + 1.18 * ((u - 0.3) / 0.12) ** 2 : 1 - smooth((u - 0.62) / 0.38);
    blend(rest, toFrame(I.flick, flickF), much, rest);
    if (before_ < wipe + I.flickFor * 0.32 && c >= wipe + I.flickFor * 0.32 && k > 0.9) events.flick();
  }
  rest.at.y += Math.sin(idleClock * 1.5) * 0.004;
  toFrame(SWORD_READY.walk, ready); toFrame(SWORD_READY.run, runF); blend(ready, runF, gait.running, ready);
  ready.at.x += Math.cos(gait.swing) * 0.006 * gait.moving; ready.at.y -= gait.bounce * 0.012 * gait.moving;
  blend(ready, rest, k, target);
  // The left hand: out along the flat from the habaki, lifted off and back, a moment on the grip.
  const out = clamp01(c / I.out), home = clamp01((c - I.out) / I.back);
  SWORD.along = c < I.out ? I.from + (I.to - I.from) * smooth(out) : I.to + (I.from - I.to) * smooth(home);
  const glideWant = act || charge > 0 || c > I.out + I.back ? 0 : k * smooth(c / 0.5) * (1 - 0.35 * Math.sin(Math.PI * home));
  SWORD.glide += (glideWant - SWORD.glide) * (1 - Math.exp(-dt * (act || charge > 0 ? 30 : 7)));
  /* In reverse grip the sword is the right hand's alone: the left comes only to wipe the blade (F). */ const bothWant = still > 0.05 || SWORD_GRIP.reverse < 0.5 ? 1 : 0;
  SWORD.both += (bothWant - SWORD.both) * (1 - Math.exp(-dt * (bothWant ? 22 : 6)));
  // Gathering: drawn back, trembling.
  if (SWORD.stance > 0) {
    toFrame(SWORD_CHARGE.pose, swingA); blend(target, swingA, SWORD.stance, target);
    const t = performance.now() / 1000, q = charge * charge; target.at.x += Math.sin(t * 47) * 0.0022 * q; target.at.y += Math.sin(t * 53 + 1) * 0.0022 * q;
  }
  SWORD.smearing = false; SWORD.squeeze = 0;
  if (!act) sinceCut += dt;
  if (act) {
    const a = act, rate = SWORD.frozen ? 0 : FX.stop > 0 ? 0.12 : 1, before = a.t; a.t += dt * rate; sinceCut = 0;
    const K = cutOf(a.index), from = swingStart(a.index), end = swingEnd(a.index), free = cooled(a), wind = a.index === 3 ? from : T.windup;
    if (before < from && a.t >= from) events.swing(a.index);
    // Into the start of the cut, and a beat held there, drawing back a hair.
    if (a.t < from) { swung(K, -0.05 * clamp01((a.t - wind) / Math.max(1e-3, from - wind)), swingB); const x = clamp01(a.t / wind); blend(a.from, swingB, 1 - (1 - x) ** 3, SWORD.want); }
    // The cut: slow to leave, then all of it at once, and a dead stop.
    else if (a.t < end) { const x = (a.t - from) / (end - from); SWORD.smearing = true; swung(K, -0.05 + 1.05 * x ** 3, SWORD.want); }
    else {
      if (!a.hit) { a.hit = true; if (a.index === 3) events.release(a.power); else events.strike(a.index); }
      // Stopped by the squeeze of the fists: a small shiver past the end, and it rests there.
      const u = (a.t - end) / T.follow, over = u < 1 ? Math.sin(Math.PI * Math.min(1, u * 1.5)) * (1 - u) * 0.09 : 0;
      SWORD.squeeze = u < 1 ? 1 - u : 0;
      swung(K, 1 + over, SWORD.want);
      if (a.t >= free) {
        if (!a.ready) { a.ready = true; if (a.index < 3) events.ready(); }
        if (a.queued && a.index < 3) { combo = (a.index + 1) % 3; act = start(combo); }
        else { const s = (a.t - free) / T.settle; blend(SWORD.want, target, smooth(s), SWORD.want); if (s >= 1) act = undefined; }
      }
    }
  } else if (dt > 0) blend(SWORD.want, target, 1 - Math.exp(-dt * (c > wipe && k > 0.9 ? 60 : 14)), SWORD.want);
  return square(SWORD.want);
}

// ---------------------------------------------------------------- the hands on it

type Rig = { group: THREE.Group; f: THREE.Vector3; p: THREE.Vector3; across: THREE.Vector3; wristRest: THREE.Vector3; palmRest: THREE.Vector3 };
type Pose = Required<Fingers> & { at: THREE.Vector3; F: THREE.Vector3; P: THREE.Vector3; rot: THREE.Vector3; curl: number[]; spread: number; thumb: number; across: number };
const m4 = new THREE.Matrix4(), X = v3(), Z = v3(), twist = new THREE.Quaternion(), twistE = new THREE.Euler();
const own = frame(), lq = new THREE.Quaternion();
/** The blade's own frame (y the blade, -z the edge) as a turn. */
const turnOf = (f: Frame, out: THREE.Quaternion) => out.setFromRotationMatrix(m4.makeBasis(X.crossVectors(f.b, Z.copy(f.e).negate()), f.b, Z));
/** How the blade lies in a hand's own model: out by the thumb, the edge the way the knuckles go. */
function inHand(h: Rig) {
  own.b.copy(h.across).negate(); own.b.addScaledVector(h.f, -own.b.dot(h.f)).normalize(); own.e.copy(h.f); square(own);
  const a = SWORD_GRIP.angle; turnOf(own, lq).multiply(twist.setFromEuler(twistE.set(a.x * DEG, a.y * DEG, a.z * DEG)));
  // Reverse grip: the blade out by the little finger instead, its edge still the knuckles' way.
  if (SWORD_GRIP.reverse > 0.5) lq.multiply(twist.setFromAxisAngle(Z.set(0, 0, 1), Math.PI));
  return lq;
}
/** Where the handle lies in a hand's model. */
const fist = (h: Rig, out: THREE.Vector3) => out.copy(h.palmRest).sub(h.wristRest).multiplyScalar(SWORD_GRIP.palm.x).addScaledVector(h.p, SWORD_GRIP.palm.y).add(h.wristRest);
const hq = new THREE.Quaternion(), bq = new THREE.Quaternion(), point = v3(), normal = v3(), wrist = v3(), wrist2 = v3(), local = v3(), gF = v3(), gP = v3(), gq = new THREE.Quaternion();
const poses: Pose[] = [0, 1].map(() => ({ at: v3(), F: v3(), P: v3(), rot: v3(), curl: [0, 0, 0, 0], spread: 0, thumb: 0, across: 0, joints: [0, 1, 2, 3, 4].map(() => [0, 0, 0]), splay: [0, 0, 0, 0, 0], swing: 0 }));
/** The wrist that puts the model's point `inModel` at `at` with the hand turned `q` (camera space). */
const wristFor = (h: Rig, q: THREE.Quaternion, inModel: THREE.Vector3, at: THREE.Vector3, size: number, out: THREE.Vector3) => out.copy(h.wristRest).sub(inModel).multiplyScalar(size).applyQuaternion(q).add(at);
/** The finger-by-finger layer of the grip, taken `k` of the way to the gliding hand's. */
function layer(out: Pose, k: number) {
  const a = SWORD_GRIP as Fingers, b = SWORD_IDLE as Fingers;
  for (let d = 0; d < 5; d++) {
    for (let j = 0; j < 3; j++) { const x = a.joints?.[d]?.[j] ?? 0; out.joints[d][j] = x + ((b.joints?.[d]?.[j] ?? 0) - x) * k; }
    const s = a.splay?.[d] ?? 0; out.splay[d] = s + ((b.splay?.[d] ?? 0) - s) * k;
  }
  const w = a.swing ?? 0; out.swing = w + ((b.swing ?? 0) - w) * k;
}

/** The pose of the right (`side` 1) or left (-1) hand on the blade: its wrist in camera space, to be divided by the hands'
 *  `apart` and `reach`, and fingers. The right goes where the motion asks; the left where the right has put the blade. */
export function swordHand(side: number, h: Rig, size: number): Pose {
  const out = poses[side > 0 ? 0 : 1], G = SWORD_GRIP, src = side > 0 ? SWORD.want : SWORD.held;
  turnOf(src, bq); hq.copy(bq).multiply(gq.copy(inHand(h)).invert());
  point.copy(src.at); if (side < 0) point.addScaledVector(src.b, -G.gap);
  wristFor(h, hq, fist(h, local), point, size, wrist);
  out.F.copy(h.f).applyQuaternion(hq); out.P.copy(h.p).applyQuaternion(hq);
  for (let i = 0; i < 4; i++) out.curl[i] = G.curl[i] + SWORD.squeeze * 0.16; out.thumb = G.thumb + SWORD.squeeze * 0.1; out.across = G.across; out.spread = G.spread;
  const g = side < 0 ? SWORD.glide : 0;
  layer(out, smooth(g));
  if (g > 0.001) {
    const I = SWORD_IDLE;
    // On the flat that faces the eye: two fingers laid across it from below, the palm to the blade.
    point.copy(src.at).addScaledVector(src.b, G.hold + 0.04 + SWORD.along * G.length);
    normal.crossVectors(src.b, src.e).normalize(); if (normal.dot(point) > 0) normal.negate();
    point.addScaledVector(normal, I.off);
    gP.copy(normal).negate();
    gF.crossVectors(normal, src.b).normalize(); if (gF.y < 0) gF.negate(); gF.addScaledVector(src.b, 0.25).normalize();
    // The wrist: back from the first two fingertips along the fingers, a little off the blade.
    wrist2.copy(point).addScaledVector(gF, -0.158 * size).addScaledVector(normal, 0.012);
    const k = smooth(g); wrist.lerp(wrist2, k); out.F.lerp(gF, k); out.P.lerp(gP, k);
    for (let i = 0; i < 4; i++) out.curl[i] += (I.curl[i] - out.curl[i]) * k; out.thumb += (I.thumb - out.thumb) * k; out.across += (I.across - out.across) * k; out.spread += (I.spread - out.spread) * k;
  }
  out.at.copy(wrist); return out;
}
/** After the right hand is placed: where the blade in it is (camera space). */
export function swordHeld(h: Rig, drawn: number) {
  const size = h.group.scale.x, q = h.group.quaternion, H = SWORD.held;
  fist(h, H.at).multiplyScalar(size).applyQuaternion(q).add(h.group.position);
  hq.copy(q).multiply(inHand(h)); H.b.set(0, 1, 0).applyQuaternion(hq); H.e.set(0, 0, -1).applyQuaternion(hq); SWORD.shown = drawn;
}

// ---------------------------------------------------------------- what is drawn

const facing = (): N => abs(dot(normalize(normalView as N), normalize((positionView as N).negate())));
const still_ = <T extends THREE.Mesh>(m: T, order: number) => { m.onBeforeRender = () => {}; m.frustumCulled = false; m.renderOrder = order; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; return m; };
const basic = (additive: boolean, depthTest = false) => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, fog: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, forceSinglePass: additive });

const DEEP = new THREE.Color(), GLOW = new THREE.Color(), HOT = new THREE.Color();
const uDeep = uniform(new THREE.Color()), uGlow = uniform(new THREE.Color()), uHot = uniform(new THREE.Color());
const uCharge = uniform(0), uGlint = uniform(-1), uFlash = uniform(0);
const deep: N = uDeep, glow: N = uGlow, hot: N = uHot;
function palette(hue: number) {
  DEEP.setHSL((hue - 14) / 360, 1, 0.3); GLOW.setHSL(hue / 360, 1, 0.5); HOT.setHSL((hue + 12) / 360, 1, 0.82);
  (uDeep.value as THREE.Color).copy(DEEP); (uGlow.value as THREE.Color).copy(GLOW); (uHot.value as THREE.Color).copy(HOT);
}

/** The blade along +y from 0 (the guard) to 1 (the point), its edge toward -z, curved back; x and z in metres. */
function bladeShape() {
  const ROWS = 48, pos: number[] = [], uvs: number[] = [], index: number[] = [];
  for (let i = 0; i <= ROWS; i++) {
    const y = i / ROWS, tip = clamp01((y - 0.88) / 0.12), wide = 0.031 * (1 - 0.2 * y), spine = wide / 2, edge = -wide / 2 + wide * tip ** 1.7, ridge = spine - wide * 0.34 * (1 - tip), thick = 0.0042 * (1 - 0.35 * y) * (1 - tip * 0.9), bend = 0.042 * y ** 1.8;
    for (const [x, z, u] of [[0, spine, 0], [thick, ridge, 0.34], [0, edge, 1], [-thick, ridge, 0.34], [0, spine, 0]]) { pos.push(x, y, z + bend); uvs.push(u, y); }
    if (i) for (let k = 0; k < 4; k++) { const a = (i - 1) * 5 + k, b = i * 5 + k; index.push(a, b, b + 1, a, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index); g.computeVertexNormals(); return g;
}
function bladeMaterial() {
  const m = basic(false), u: N = uv(), t: N = time, rim: N = pow(float(1).sub(facing()).clamp(0, 1), 1.6);
  // The hamon: a wavy line of white heat along the edge's side; and the edge itself.
  const wave: N = sin(u.y.mul(52)).mul(0.055).add(sin(u.y.mul(131).add(2)).mul(0.025)).add(0.66), line: N = exp(pow(u.x.sub(wave).mul(26), 2).negate()), keen: N = smoothstep(0.86, 1, u.x);
  const run: N = pow(sin(u.y.mul(17).sub(t.mul(5))).mul(0.5).add(0.5), 8), fire: N = sin(u.y.mul(61).sub(t.mul(19)).add(u.x.mul(9))).mul(sin(u.y.mul(27).sub(t.mul(11)).sub(u.x.mul(5)))).mul(0.5).add(0.5);
  const glint: N = exp(pow(u.y.sub(uGlint).mul(17), 2).negate());
  m.colorNode = deep.mul(run.mul(0.5).add(0.35)).add(glow.mul(rim.mul(1.3).add(smoothstep(0.66, 1, u.x).mul(0.45)).add((uCharge as N).mul(fire.mul(1.5).add(0.25))))).add(hot.mul(line.mul(0.9).add(keen.mul(1.2)).add(glint.mul(5)).add((uCharge as N).mul(keen.add(line)).mul(0.7)).add((uFlash as N).mul(3))));
  m.opacityNode = float(0.55).add(rim.mul(0.4)).add(line.mul(0.5)).add(keen).add(glint).add((uCharge as N).mul(0.3)).clamp(0, 1);
  return m;
}
/** The handle: dark, translucent, wound in a diamond braid of light. */
function wrapMaterial() {
  const m = basic(false), u: N = uv(), rim: N = pow(float(1).sub(facing()).clamp(0, 1), 1.8);
  const a: N = abs(fract(u.y.mul(8).add(u.x.mul(3))).sub(0.5)), b: N = abs(fract(u.y.mul(8).sub(u.x.mul(3))).sub(0.5)), braid: N = smoothstep(0.34, 0.5, a.max(b));
  m.colorNode = deep.mul(0.08).add(glow.mul(rim.mul(1.1).add(braid.mul(0.35))));
  m.opacityNode = float(0.72).add(rim.mul(0.28)).add(braid.mul(0.2)).clamp(0, 1);
  return m;
}
function fittingMaterial() {
  const m = basic(false), rim: N = pow(float(1).sub(facing()).clamp(0, 1), 1.4);
  m.colorNode = deep.mul(0.3).add(glow.mul(rim.mul(2.2))).add(hot.mul(pow(rim, 5).mul(1.6)));
  m.opacityNode = float(0.6).add(rim.mul(0.4)).clamp(0, 1); return m;
}
/** Soft cards of light, each with its own strength: flames off the blade, embers, sparks. */
function motes(most: number, order: number, depthTest: boolean, square_ = false) {
  const g = new THREE.PlaneGeometry(1, 1), fade = new THREE.InstancedBufferAttribute(new Float32Array(most), 1).setUsage(THREE.DynamicDrawUsage); g.setAttribute("aFade", fade);
  const m = basic(true, depthTest), q: N = (uv() as N).sub(0.5).mul(2), soft: N = square_ ? step(abs(q.x).max(abs(q.y)), 0.82) : pow(float(1).sub(q.length()).clamp(0, 1), 1.6), a: N = attribute("aFade", "float");
  m.colorNode = mix(deep.mul(1.6), glow.mul(2), a).add(hot.mul(pow(soft, 3).mul(1.8))); m.opacityNode = soft.mul(a);
  const mesh = still_(new THREE.InstancedMesh(g, m, most), order); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < most; i++) mesh.setMatrixAt(i, zero);
  const p = new Float32Array(most * 3), v = new Float32Array(most * 3), age = new Float32Array(most).fill(9), life = new Float32Array(most).fill(1), sx = new Float32Array(most), sy = new Float32Array(most), pull = new Float32Array(most);
  let next = 0; const M = new THREE.Matrix4(), P = v3(), S = v3(), flat = new THREE.Quaternion();
  return {
    mesh,
    /** All out: the next update hides them. */ clear() { age.fill(9); life.fill(1); },
    put(x: number, y: number, z: number, vx: number, vy: number, vz: number, lasts: number, wide: number, high: number, fall = 0) { const k = next, j = k * 3; next = (next + 1) % most; p[j] = x; p[j + 1] = y; p[j + 2] = z; v[j] = vx; v[j + 1] = vy; v[j + 2] = vz; age[k] = 0; life[k] = lasts; sx[k] = wide; sy[k] = high; pull[k] = fall; },
    /** `face`: the eye's turn (world space), or none for camera space. */
    update(dt: number, face?: THREE.Quaternion) {
      for (let i = 0; i < most; i++) {
        const j = i * 3; age[i] += dt; const k = age[i] / life[i];
        if (k >= 1) { mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); fade.array[i] = 0; continue; }
        v[j + 1] -= pull[i] * dt; p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
        const s = 1 - 0.55 * k; mesh.setMatrixAt(i, M.compose(P.set(p[j], p[j + 1], p[j + 2]), face ?? flat, S.set(sx[i] * s, sy[i] * s, 1))); fade.array[i] = Math.min(1, age[i] * 30 + 0.2) * (1 - k) ** 1.3;
      }
      mesh.instanceMatrix.needsUpdate = true; fade.needsUpdate = true;
    },
  };
}
/** The smear a cut leaves: a band between two curves, filled when it is cut. u along the swing, v from hilt to point. */
const TRAIL = 30;
function trail() {
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage), uvs = new Float32Array(TRAIL * 4), index: number[] = [];
  for (let i = 0; i < TRAIL; i++) { uvs.set([i / (TRAIL - 1), 0, i / (TRAIL - 1), 1], i * 4); if (i) { const a = i * 2 - 2; index.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
  g.setAttribute("position", pos); g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); g.setIndex(index);
  const head = uniform(0), fade = uniform(0), m = basic(true), u: N = uv(), behind: N = (head as N).sub(u.x);
  // Only what the blade has passed, the newest brightest, thinned at its ends to a crescent, streaked along its way.
  const shape: N = smoothstep(0, 0.015, behind).mul(float(1).sub(behind.mul(1.6)).clamp(0, 1).pow(1.6)), band: N = pow(u.y, 2.2).mul(smoothstep(1, 0.93, u.y).mul(0.6).add(0.4));
  const streaks: N = sin(u.y.mul(47).add(u.x.mul(9))).mul(0.15).add(0.85);
  m.colorNode = mix(deep.mul(2), glow.mul(2.1), u.y).add(hot.mul(pow(u.y, 9).mul(2.4))); m.opacityNode = shape.mul(band).mul(streaks).mul(fade).mul(0.8).clamp(0, 1);
  return { mesh: still_(new THREE.Mesh(g, m), 1001), pos, head, fade, air: 0, age: 9, swing: 0.06 };
}
/** A wave of sword qi: a crescent about 4 m across, seen from behind as an arc, its middle leading. */
function waveShape() {
  const N_ = 44, pos: number[] = [], uvs: number[] = [], index: number[] = [];
  for (let i = 0; i <= N_; i++) {
    const u = i / N_, a = (u - 0.5) * 2.5, thick = 1.0 * Math.sin(Math.PI * u) ** 0.8;
    for (const [r, v] of [[2.1 - thick, 0], [2.1, 1]]) { pos.push(Math.sin(a) * r, (Math.cos(a) * r - 2.1) * 0.6 + 0.4, (1 - Math.cos(a)) * 1.3 + (1 - v) * thick * 0.7); uvs.push(u, v); }
    if (i) { const k = i * 2 - 2; index.push(k, k + 1, k + 3, k, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index); return g;
}
function wave(shape: THREE.BufferGeometry) {
  const fade = uniform(0), m = basic(true, true), u: N = uv(), t: N = time, ends: N = sin(u.x.mul(Math.PI)).clamp(0, 1);
  const flame: N = sin(u.x.mul(47).add(u.y.mul(8)).sub(t.mul(31))).mul(sin(u.x.mul(23).sub(t.mul(17)).sub(u.y.mul(13)))).mul(0.5).add(0.5);
  m.colorNode = deep.mul(2.5).add(glow.mul(pow(u.y, 1.6).mul(3.5).add(flame.mul(1.6)))).add(hot.mul(pow(u.y, 6).mul(7)));
  m.opacityNode = pow(u.y, 0.75).add(flame.mul(0.35).mul(u.y)).mul(pow(ends, 0.45)).mul(fade).clamp(0, 1);
  return { mesh: still_(new THREE.Mesh(shape, m), 1002), fade, on: false, gone: 0, power: 0, width: 1, pos: v3(), dir: v3(0, 0, -1), struck: new Set<Target>(), broke: 0, walled: false, roll: 0 };
}
/** Where a cut lands: a stroke of light along the cut, a thin lens sharp at both ends (white-hot in its middle line), facing
 *  the eye and rolled the way the cut went on the screen. It shoots out to its length and thins as it goes. */
function ring() {
  const fade = uniform(0), m = basic(true), u: N = uv();
  const across: N = abs(u.y.mul(2).sub(1)), width: N = pow(sin(u.x.mul(Math.PI)).clamp(0, 1), 1.6), edge: N = across.div(width.max(0.001));
  const core: N = smoothstep(0.3, 0.0, edge), halo: N = smoothstep(1, 0.15, edge);
  m.colorNode = glow.mul(halo.mul(2.6)).add(hot.mul(core.mul(7)));
  m.opacityNode = core.add(halo.mul(0.5)).mul(fade).clamp(0, 1);
  return { mesh: still_(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m), 1003), fade, age: 9, at: v3(), roll: 0, len: 2, thick: 0.2, life: 0.22 };
}

/** One cut of the full release, out in the world: a long thin blade of light drawn from one end to the other (uv.y 0 to 1
 *  across it) and the thin sheet of its plane (uv.y 2 at the line to 3 at its far edge). Places are from `at`. */
const SPAN = 20, BURSTS = 4, EACH = 7;
function slashMaterial() {
  const head = uniform(0), fade = uniform(0), flare = uniform(0), m = basic(true, true), u: N = uv(), t: N = time;
  const behind: N = (head as N).sub(u.x), drawn: N = smoothstep(-0.004, 0.004, behind), tip: N = exp(behind.max(0).mul(-11)).mul((head as N).lessThan(0.999).select(float(1), float(0)));
  const across: N = abs(u.y.mul(2).sub(1)).clamp(0, 1), core: N = smoothstep(0.42, 0.08, across), halo: N = pow(float(1).sub(across), 1.5);
  const w: N = u.y.sub(2).clamp(0, 1), ends: N = pow(sin(u.x.mul(Math.PI)).clamp(0, 1), 0.6), streaks: N = sin(w.mul(31).add(u.x.mul(17)).sub(t.mul(23))).mul(0.3).add(0.7), isSheet: N = smoothstep(1.4, 1.6, u.y);
  const blade: N = mix(deep.mul(1.8), glow.mul(1.7), halo).add(hot.mul(core.mul((flare as N).mul(4).add(1.5)).add(tip.mul(6))));
  const sheet: N = mix(glow.mul(2.4), deep.mul(2), w).add(hot.mul(pow(float(1).sub(w), 9).mul(2)));
  m.colorNode = mix(blade, sheet, isSheet);
  const solid: N = core.add(halo.mul(0.5)).clamp(0, 1), thin: N = pow(float(1).sub(w), 2.2).mul(streaks).mul(ends).mul((flare as N).mul(0.5).add(tip).add(0.1));
  m.opacityNode = mix(solid, thin, isSheet).mul(drawn).mul(fade).clamp(0, 1);
  return { m, head, fade, flare };
}
function slash(look: ReturnType<typeof slashMaterial>) {
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array((SPAN + 1) * 12), 3).setUsage(THREE.DynamicDrawUsage), uvs = new Float32Array((SPAN + 1) * 8), index: number[] = [];
  for (let i = 0; i <= SPAN; i++) for (let s = 0; s < 2; s++) {
    const base = s * (SPAN + 1) * 2 + i * 2;
    uvs.set([i / SPAN, s * 2, i / SPAN, s * 2 + 1], base * 2);
    if (i) index.push(base - 2, base - 1, base + 1, base - 2, base + 1, base);
  }
  g.setAttribute("position", pos); g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); g.setIndex(index);
  return { mesh: still_(new THREE.Mesh(g, look.m), 1002), pos, on: false, from: v3(), to: v3(), side: v3(), at: v3() };
}
/** The scar a wave scores in the street as it goes: a decal laid on the ground, `uv.x` metres along it, `uv.y` -1 to 1
 *  across. A bright gouge with molten edges, scan lines beside it, circuit traces lighting outward, a pulse that runs its
 *  length, and at the end it breaks up into blocks. */
const SCAR = 110, STEP = 0.4, WIDE = 0.75;
function scar() {
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(SCAR * 9), 3).setUsage(THREE.DynamicDrawUsage), uvs = new Float32Array(SCAR * 6), index: number[] = [];
  for (let i = 0; i < SCAR; i++) {
    for (let k = 0; k < 3; k++) uvs.set([i * STEP, k - 1], (i * 3 + k) * 2);
    if (i) for (let k = 0; k < 2; k++) { const a = (i - 1) * 3 + k, b = i * 3 + k; index.push(a, b, b + 1, a, b + 1, a + 1); }
  }
  g.setAttribute("position", pos); g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); g.setIndex(index);
  const long = uniform(0), age = uniform(0), life = uniform(2), seed = uniform(0), m = basic(true, true), u: N = uv(), t: N = time, x: N = u.x, y: N = u.y, far: N = abs(y);
  const dice = (cell: N, k: number): N => fract(sin(cell.x.mul(127.1).add(cell.y.mul(311.7)).add((seed as N).mul(74.7)).add(k)).mul(43758.5453));
  // How long ago the wave was here: it travels 40 m a second, the world's time.
  const since: N = (age as N).sub(x.div(40)).max(0), ends: N = smoothstep(0, 0.6, x).mul(smoothstep(0, 1.6, (long as N).sub(x)));
  // The gouge: a thin core, ragged molten edges, cooling from white-orange to dark red.
  const jag: N = sin(x.mul(11).add((seed as N))).mul(0.018).add(sin(x.mul(29)).mul(0.012)), mid: N = abs(y.add(jag));
  const cool: N = smoothstep(0, (life as N).mul(0.8), since), core: N = smoothstep(0.07, 0.02, mid), molten: N = exp(mid.mul(-13));
  const burn: N = mix(hot.mul(2.6), deep.mul(1.4), cool).mul(core).add(mix(glow.mul(1.3), deep.mul(0.8), cool).mul(molten));
  // Two thin scan lines each side.
  const line = (at: number): N => smoothstep(0.022, 0.006, abs(far.sub(at)));
  const rails: N = line(0.24).add(line(0.34).mul(0.6)).mul(step(0.18, dice(floor(vec2(x.mul(2.2), y.sign())), 3)));
  // Circuit traces: in cells beside the cut, a run along or a step outward with a pad at its end, lit as a pulse goes out.
  const cell: N = floor(vec2(x.mul(3.2), y.mul(5))), f: N = fract(vec2(x.mul(3.2), y.mul(5))), kind: N = dice(cell, 11);
  const along: N = smoothstep(0.1, 0.04, abs(f.y.sub(0.5))).mul(step(kind, 0.3)), out_: N = smoothstep(0.1, 0.04, abs(f.x.sub(0.5))).mul(step(0.3, kind)).mul(step(kind, 0.55)), pad: N = step(f.sub(0.5).abs().x.max(f.sub(0.5).abs().y), 0.18).mul(step(0.55, kind)).mul(step(kind, 0.64));
  const reach: N = exp(far.sub(since.mul(1.6).fract()).mul(7).pow(2).negate()), traces: N = along.add(out_).add(pad).mul(smoothstep(0.34, 0.45, far)).mul(smoothstep(1, 0.6, far)).mul(reach.mul(1.6).add(0.25)).mul(smoothstep(0.02, 0.12, since));
  // The scan pulse that runs its length after the wave has passed.
  const at: N = (age as N).sub(0.25).mul(26), pulse: N = exp(x.sub(at).mul(1.4).pow(2).negate()).mul(step(0, at)).mul(smoothstep(0.62, 0.3, far));
  // Glitching, then gone block by block.
  const block: N = floor(vec2(x.mul(9), y.mul(7))), gone: N = smoothstep((life as N).mul(0.55), life as N, since), stays: N = step(gone, dice(block, 29).mul(0.98).add(0.01));
  const flick: N = step(0.93, dice(block.add(floor(t.mul(14))), 41)).mul(molten.add(rails)).mul(1.5);
  m.colorNode = burn.add(mix(glow.mul(1.5), deep.mul(1.8), cool).mul(rails)).add(mix(glow.mul(1.2), deep.mul(2), cool).mul(traces)).add(hot.mul(pulse.mul(1.4))).add(glow.mul(flick));
  m.opacityNode = core.add(molten.mul(0.9)).add(rails.mul(0.8)).add(traces.mul(0.75)).add(pulse.mul(0.5)).add(flick).mul(ends).mul(stays).mul(step(since, life as N)).mul(step(x.div(40), age as N)).clamp(0, 1);
  return { mesh: still_(new THREE.Mesh(g, m), 987), pos, long, age, life, seed, on: false, spark: 0, gone: 0, at: v3(), dir: v3() };
}

/** What a full release leaves on the street round each burst: a ring of the area, and a gouge under each knife,
 *  lit as that knife lands, that stays a while and then goes out block by block. One draw for a burst. */
const FIELD_CUTS = 7, FIELD_GRID = 28;
function field() {
  const g = new THREE.PlaneGeometry(2, 2, FIELD_GRID, FIELD_GRID).rotateX(-Math.PI / 2), pos = g.getAttribute("position") as THREE.BufferAttribute, flat = Float32Array.from(pos.array as Float32Array);
  pos.setUsage(THREE.DynamicDrawUsage);
  const age = uniform(9), life = uniform(6), wide = uniform(4), seed = uniform(0), m = basic(true, true);
  const ends = Array.from({ length: FIELD_CUTS }, () => uniform(new THREE.Vector4(0, 0, 0, 0))), born = Array.from({ length: FIELD_CUTS }, () => uniform(99));
  const p: N = uv().sub(0.5).mul(2).mul(vec2(1, -1)).mul(wide as N), r: N = p.length().div(wide as N), t: N = time, A: N = age;
  const dice = (cell: N, k: number): N => fract(sin(cell.x.mul(127.1).add(cell.y.mul(311.7)).add((seed as N).mul(74.7)).add(k)).mul(43758.5453));
  const cool: N = smoothstep(0.15, (life as N).mul(0.7), A);
  // The gouges: each drawn along its length in 60 ms as its knife lands, white-hot, cooling to the blade's colour.
  let core: N = float(0), molten: N = float(0), wake: N = float(0);
  for (let k = 0; k < FIELD_CUTS; k++) {
    const e: N = ends[k], a: N = vec2(e.x, e.y), ba: N = vec2(e.z, e.w).sub(a), since: N = A.sub(born[k] as N);
    const h: N = p.sub(a).dot(ba).div(ba.dot(ba).max(1e-4)).clamp(0, 1), grown: N = step(h, since.div(0.06));
    const jag: N = sin(h.mul(37).add(float(k * 1.7))).mul(0.025), d: N = p.sub(a).sub(ba.mul(h)).length().add(jag).abs();
    const lit: N = step(0, since).mul(grown).mul(smoothstep(0, 0.12, h).mul(smoothstep(1, 0.88, h)).add(0.15).min(1));
    core = core.add(smoothstep(0.07, 0.015, d).mul(lit)); molten = molten.add(exp(d.mul(-7)).mul(lit));
    wake = wake.max(exp(since.mul(-5)).mul(step(0, since)).mul(exp(d.mul(-2.2))));
  }
  // The area: a dashed ring with ticks, a faint inner ring, and circuit traces between, a pulse running out from the middle.
  const ang: N = atan(p.y, p.x).div(Math.PI * 2).add(0.5), on: N = step(0, A);
  const rim: N = smoothstep(0.018, 0.004, r.sub(0.94).abs()).mul(step(0.35, fract(ang.mul(48).add(t.mul(0.4))))).add(smoothstep(0.012, 0.003, r.sub(0.985).abs()).mul(0.7));
  const ticks: N = smoothstep(0.012, 0.004, fract(ang.mul(24)).sub(0.5).abs().mul(0.08)).mul(step(0.86, r)).mul(step(r, 0.92)), inner: N = smoothstep(0.01, 0.003, r.sub(0.58).abs()).mul(0.45);
  const cell: N = floor(p.mul(2.4)), f: N = fract(p.mul(2.4)), kind: N = dice(cell, 11);
  const traces: N = smoothstep(0.09, 0.03, f.y.sub(0.5).abs()).mul(step(kind, 0.22)).add(smoothstep(0.09, 0.03, f.x.sub(0.5).abs()).mul(step(0.22, kind)).mul(step(kind, 0.4))).mul(step(r, 0.9));
  const pulse: N = exp(r.sub(A.mul(1.8).fract().mul(1.1)).mul(9).pow(2).negate()), grow: N = smoothstep(0, 0.25, A.sub(r.mul(0.25)));
  // Glitching, then gone block by block.
  const block: N = floor(p.mul(3)), gone: N = smoothstep((life as N).mul(0.6), life as N, A), stays: N = step(gone, dice(block, 29).mul(0.98).add(0.01));
  const flick: N = step(0.94, dice(block.add(floor(t.mul(12))), 41)).mul(molten.add(rim)).mul(1.2);
  const area: N = rim.add(ticks).add(inner).mul(grow), circuit: N = traces.mul(pulse.mul(1.4).add(0.18)).mul(grow);
  m.colorNode = mix(hot.mul(3), deep.mul(1.5), cool).mul(core).add(mix(glow.mul(1.6), deep.mul(1.1), cool).mul(molten)).add(glow.mul(area.mul(1.3).add(circuit))).add(hot.mul(wake.mul(1.5))).add(glow.mul(flick));
  m.opacityNode = core.add(molten.mul(0.8)).add(area.mul(0.85)).add(circuit.mul(0.6)).add(wake.mul(0.6)).add(flick).mul(stays).mul(on).mul(step(A, life as N)).mul(smoothstep(1, 0.97, r)).clamp(0, 1);
  return { mesh: still_(new THREE.Mesh(g, m), 986), pos, flat, age, life, wide, seed, ends, born, on: false };
}

export async function sword(town: Town): Promise<System> {
  const scene = town.scene, camera = town.camera as THREE.PerspectiveCamera;
  const blade = still_(new THREE.Mesh(bladeShape(), bladeMaterial()), 996);
  const handle = still_(new THREE.Mesh(new THREE.CylinderGeometry(0.0148, 0.0156, 0.255, 20, 1).translate(0, -0.1275, 0), wrapMaterial()), 995);
  const fitting = fittingMaterial();
  const guard = still_(new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.007, 28), fitting), 997);
  const ringOf = still_(new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0036, 8, 32).rotateX(Math.PI / 2), fitting), 997);
  const habaki = still_(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.03, 0.033).translate(0, 0.018, 0), fitting), 997);
  const pommel = still_(new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0135, 0.018, 20).translate(0, -0.262, 0), fitting), 997);
  const parts = [handle, blade, guard, ringOf, habaki, pommel]; HELD.push(...parts);
  const flames = motes(150, 1000, false), embers = motes(420, 1001, true), bits = motes(240, 1001, true, true);
  const trails = [trail(), trail(), trail()], rings = Array.from({ length: 14 }, ring);
  const shape = waveShape(), waves = [0, 1, 2, 3].map(() => wave(shape));
  const looks = Array.from({ length: BURSTS * EACH }, slashMaterial), slashes = Array.from({ length: BURSTS * EACH }, (_, i) => slash(looks[i])), scars = Array.from({ length: 4 }, scar), fields = Array.from({ length: BURSTS }, field);
  let nextScar = 0;
  for (const m of [...slashes.map(s => s.mesh), ...scars.map(s => s.mesh), ...fields.map(F => F.mesh)]) { m.matrixAutoUpdate = false; m.matrix.makeScale(1e-4, 1e-4, 1e-4); scene.add(m); }
  const net = town.net, floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  for (const m of [...parts, flames.mesh, ...trails.map(t => t.mesh)]) { m.matrixAutoUpdate = false; m.matrix.makeScale(1e-4, 1e-4, 1e-4); scene.add(m); }
  for (const m of [...waves.map(w => w.mesh), ...rings.map(r => r.mesh)]) { m.scale.setScalar(1e-4); scene.add(m); }
  scene.add(embers.mesh, bits.mesh);
  const light = new THREE.PointLight(0xff8a20, 0, 16, 2); light.castShadow = false; scene.add(light);

  const lineOf = v3(), rollQ = new THREE.Quaternion(), zAxis = v3(0, 0, 1);
  const eye = camera.position, a = v3(), b = v3(), c = v3(), dir = v3(), q = new THREE.Quaternion(), camQ = new THREE.Quaternion(), S = v3(), P = v3(), f = frame(), held = frame();
  /** Seconds (real) of slow motion left after a charged hit or a kill. */ let slowmo = 0;
  let nextTrail = 0, nextRing = 0, flash = 0, flameClock = 0, emberClock = 0, full = false, tint = 0, before = performance.now();
  /** The world cut under way: seconds since the release (-1: none), the bursts (their middles), the cuts in each, and
   *  what has happened of it. */
  const glass = { t: -1, fell: false, slowing: false, bursts: 0, cuts: 0, from: v3(), at: Array.from({ length: BURSTS }, v3), /** Whom each burst was cut round (it goes where they go), and where they were last. */ who: [] as (Target | undefined)[], was: Array.from({ length: BURSTS }, v3) };

  const park = (m: THREE.Mesh) => { m.matrix.makeScale(1e-4, 1e-4, 1e-4); m.matrixWorldNeedsUpdate = true; };
  /** Sparks where it lands. */
  function sparks(at: THREE.Vector3, n: number, speed: number, along?: THREE.Vector3) {
    for (let i = 0; i < n; i++) { if (along && i % 4) a.copy(along).multiplyScalar(rand(0.55, 1.5) * (i % 2 ? 1 : -0.35)).add(c.set(rand(-1, 1), rand(-0.5, 1), rand(-1, 1)).multiplyScalar(0.28)).normalize().multiplyScalar(speed * rand(0.6, 1.5)); else a.set(rand(-1, 1), rand(-0.7, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); const s = rand(0.012, 0.05); embers.put(at.x, at.y, at.z, a.x, a.y + 1, a.z, rand(0.18, 0.55), s, s, 8); }
  }
  function stroke(at: THREE.Vector3, roll: number, len: number, thick: number, life: number) { const r = rings[nextRing]; nextRing = (nextRing + 1) % rings.length; Object.assign(r, { age: 0, roll, len, thick, life }); r.at.copy(at); }
  /** A hit's mark at `at`: a long stroke the way the cut went (`roll`, radians on the screen; left out, any way), a short one
   *  across it, and, `big`, a third that crosses it; and the line in the world the cut went along, for sparks. */
  function burstRing(at: THREE.Vector3, roll = rand(0, Math.PI), big = false) {
    stroke(at, roll, big ? 3.4 : 2.3, big ? 0.3 : 0.2, big ? 0.3 : 0.22);
    stroke(at, roll + Math.PI / 2 + rand(-0.4, 0.4), big ? 1.3 : 0.75, big ? 0.13 : 0.08, 0.15);
    if (big) stroke(at, roll + rand(0.45, 0.8) * (Math.random() < 0.5 ? 1 : -1), 2.6, 0.12, 0.28);
    camera.getWorldQuaternion(camQ); return lineOf.set(Math.cos(roll), Math.sin(roll), 0).applyQuaternion(camQ);
  }
  /** The way each cut goes on the screen (radians), from its start to its end. */
  const cutRoll = (index: number) => { const K = SWORD_CUTS[index] ?? SWORD_CUTS[0]; return Math.atan2(K.to.at.y - K.from.at.y, K.to.at.x - K.from.at.x); };

  events.swing = index => {
    swordSwish(index);
    const t = trails[nextTrail]; nextTrail = (nextTrail + 1) % trails.length; t.age = 0; t.swing = swingEnd(index) - swingStart(index);
    const K = cutOf(index), L = SWORD_GRIP.length, /* A crescent along the outer part of the blade, not a fan from the hilt. */ inner = 1.02 - Math.min(0.9, 0.42 * SWORD_FEEL.smear);
    for (let i = 0; i < TRAIL; i++) {
      swung(K, i / (TRAIL - 1), f);
      for (let v = 0; v < 2; v++) { a.copy(f.at).addScaledVector(f.b, SWORD_GRIP.hold + L * (v ? 1.06 : inner)); t.pos.setXYZ(i * 2 + v, a.x, a.y, a.z); }
    }
    t.pos.needsUpdate = true; FX.busy = Math.max(FX.busy, 1);
    // The eye goes with the cut and springs back.
    const n = SWORD_FEEL.nudge * DEG, way = [[1, -0.5, 1], [-1, 0.5, -1], [1, 0, 0.6], [1.3, -0.2, 1.2]][index];
    FX.kick.yaw = way[0] * n * 0.6; FX.kick.pitch = way[1] * n * 0.6; FX.kick.age = 0; FX.tip.roll = way[2] * n; FX.tip.age = 0;
    FX.punch.fov = index === 3 ? 7 : 2.6; FX.punch.age = 0;
  };
  let taken = false;
  events.flick = () => { if (SPELL.current === ME && !SWORD.preview) swordSwish(1); };

  events.strike = index => {
    if (SWORD.preview || SWORD.frozen) return;
    camera.getWorldDirection(dir); const flat = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / flat, fz = dir.z / flat;
    let struck = false, killed = false, near = Infinity;
    SWORD_HIT.index = index;
    for (const t of TARGETS.slice()) {
      if (!t.alive) continue; const dx = t.at.x - eye.x, dz = t.at.z - eye.z, d = Math.hypot(dx, dz);
      if (d - t.reach * 0.5 > 3 || Math.abs(t.at.y - eye.y) > 2.2 || (d > 0.6 && (dx * fx + dz * fz) / d < 0.5)) continue;
      const at = t.at.clone(); at.x -= dx / (d || 1) * 0.35; at.z -= dz / (d || 1) * 0.35; at.y += rand(-0.2, 0.3);
      t.struck(0.25, at, eye.clone(), "melee"); const fell = !t.alive; if (fell) killed = true; { const line = burstRing(at, cutRoll(index) + rand(-0.15, 0.15), index === 2 || !t.alive).clone(); sparks(at, 44, 6.5, line); } struck = true;
      /* The lunge stops short of it: of its body, if it has one the player cannot walk into (the Hulk), else a step from its middle. */ let stopAt = 1.1; for (const o of SOLIDS) if (o.on && Math.hypot(o.at.x - t.at.x, o.at.z - t.at.z) < 1.5) stopAt = Math.max(stopAt, o.radius + 0.5);
      near = Math.min(near, d - stopAt);
      /* The hit holds the world: longer for the combo's last cut, for a kill, and the higher the style rank (style.ts). */
      hit(eye, at, 0.5, SWORD_FEEL.hitStop * weight() * (index === 2 ? SWORD_FEEL.finisher : 1), 10); if (fell) { FX.stop = Math.max(FX.stop, SWORD_FEEL.killStop * weight()); slowmo = Math.max(slowmo, SWORD_FEEL.killSlow); }
      styled(index === 2 ? "finisher" : "cut", 1, fell); flash = Math.max(flash, 70); light.position.copy(at);
    }
    // And what of the street is within its reach.
    a.copy(eye).addScaledVector(dir, 3.2); if (FX.boardLine?.(eye.clone(), a.clone(), 0.5) && !struck) swordClank();
    a.copy(eye).addScaledVector(dir, 2); FX.breakAt?.(a.clone(), 0.8, 0.2);
    if (struck) { swordHit(); FX.lunge = Math.max(0, Math.min(SWORD_TIMING.lunge, near)); uFlash.value = 0.5; if (index === 2 || killed) impact(2, undefined, 0.8); }
  };
  events.ready = () => { if (!SWORD.preview) document.querySelector("#hud .h-slot:nth-child(4)")?.animate([{ filter: "brightness(2.6)", transform: "scale(1.09)" }, { filter: "brightness(1)", transform: "none" }], { duration: 220, easing: "ease-out" }); };

  /** Sends a wave out along the view, rolled `roll` radians. */
  function launch(power: number, roll: number, width: number) {
    const w = waves.find(x => !x.on) ?? waves[0]; camera.getWorldDirection(w.dir);
    camera.getWorldQuaternion(q); w.mesh.quaternion.copy(q).multiply(camQ.setFromAxisAngle(a.set(0, 0, 1), roll));
    w.pos.copy(eye).addScaledVector(w.dir, 1.4).y -= 0.2; w.on = true; w.gone = 0; w.power = power; w.width = width; w.struck.clear(); w.broke = 0; w.walled = false; w.roll = roll;
  }
  events.release = power => {
    const whole = power >= 0.99;
    if (whole) { launch(1, 0.62, 1); launch(1, -0.62, 1); camera.getWorldDirection(dir); score(eye, dir, -0.7); score(eye, dir, 0.7); } else launch(power, 0.2, 0.7 + 0.3 * power);
    FX.shake = Math.min(1, FX.shake + (whole ? 0.6 : 0.22 + 0.15 * power)); FX.stop = Math.max(FX.stop, whole ? 0.12 : 0.03); FX.busy = Math.max(FX.busy, 2.5);
    uFlash.value = 1; flash = whole ? 260 : 120; a.copy(eye).addScaledVector(camera.getWorldDirection(dir), 1.5); light.position.copy(a);
    GLASS_WARP.flash.value = whole ? 0.8 : 0.25 * power;
    if (whole) { impact(4, undefined, 1); shatter(); }
  };

  /** Whoever stands ahead, nearest the crosshair first, gets a burst of cuts crossing through them; with nobody there, one
   *  burst at the aim point. They are held while it is done, and fall apart as the picture breaks. */
  function shatter() {
    const G = SWORD_GLASS, n = Math.max(4, Math.min(EACH, Math.round(G.cuts))), turn = rand(0, Math.PI);
    camera.updateMatrixWorld(); camera.getWorldDirection(dir); camera.getWorldQuaternion(q);
    const right = v3(1, 0, 0).applyQuaternion(q), up = v3(0, 1, 0).applyQuaternion(q), ahead = dir.clone();
    const off = (k: Target) => { b.subVectors(k.at, eye); return b.dot(ahead) / (b.length() || 1); };
    const foes = TARGETS.filter(k => k.alive && k.at.distanceTo(eye) < G.far && off(k) > 0.82).sort((x, y) => off(y) - off(x)).slice(0, Math.max(1, Math.min(BURSTS, Math.round(G.clusters))));
    glass.from.copy(eye); glass.t = 0; glass.fell = false; glass.cuts = n; glass.bursts = Math.max(1, foes.length);
    GLASS_WARP.count.value = 0; GLASS_WARP.split.value = 0; GLASS_WARP.fall.value = 0;
    for (const s of slashes) { s.on = false; park(s.mesh); }
    glass.who = foes.slice(); if (foes.length) foes.forEach((k, i) => { glass.at[i].copy(k.at); glass.was[i].copy(k.at); });
    else { const at = glass.at[0].copy(eye).addScaledVector(ahead, 10); at.y = Math.max(at.y, floorAt(at.x, at.z) + 1.1); }
    // Held from the first, so that the waves do not fell them before the cuts do.
    for (const k of foes) k.bind?.(1.4, eye);
    for (let c_ = 0; c_ < glass.bursts; c_++) {
      const middle = glass.at[c_];
      for (let j = 0; j < n; j++) {
        const s = slashes[c_ * EACH + j];
        // Angles spread round the half turn and taken out of order; each leans in depth.
        const angle = turn + c_ * 0.9 + ((j * 3) % n + rand(-0.3, 0.3)) / n * Math.PI, lean = rand(0.15, 0.7) * (j % 2 ? 1 : -1);
        const way = v3().addScaledVector(right, Math.cos(angle)).addScaledVector(up, Math.sin(angle)).addScaledVector(ahead, lean).normalize();
        const long = G.size * rand(0.85, 1.3);
        s.at.copy(middle).add(a.set(rand(-0.22, 0.22), rand(-0.3, 0.3), rand(-0.22, 0.22)));
        s.from.copy(s.at).addScaledVector(way, -long / 2); s.to.copy(s.at).addScaledVector(way, long / 2);
        // Drawn from either end.
        if (Math.random() < 0.5) { a.copy(s.from); s.from.copy(s.to); s.to.copy(a); }
        // The way its plane stands off the line, at a roll of its own.
        s.side.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).addScaledVector(way, -s.side.dot(way)).normalize();
        s.on = true; shapeSlash(s);
      }
    }
  }
  /** When the cut `j` of every burst is made, and when the picture breaks. */
  /* Knife by knife: the cut j of the burst c is the (j x bursts + c)th to be made, all in one quick run. */
  const bornAt = (j: number, c = 0) => 0.3 + (j * Math.max(1, glass.bursts) + c) * Math.max(0, SWORD_GLASS.stagger), brokeAt = () => bornAt(glass.cuts) + SWORD_GLASS.linger;
  /** The blade's strips, facing the eye as it was at the release. */
  function shapeSlash(s: (typeof slashes)[number]) {
    const way = b.subVectors(s.to, s.from).normalize(), wide = v3(), p = v3();
    for (let i = 0; i <= SPAN; i++) {
      const u = i / SPAN, belly = Math.sin(Math.PI * u) ** 0.55;
      p.lerpVectors(s.from, s.to, u); wide.subVectors(p, glass.from); const d = wide.length(); wide.cross(way).normalize();
      // Never thinner to the eye than a hair, however far.
      const half = Math.max(0.028, d * 0.0038) * belly + 0.001;
      p.sub(s.at);
      for (let v = 0; v < 2; v++) { const k = i * 2 + v, off = v ? half : -half; s.pos.setXYZ(k, p.x + wide.x * off, p.y + wide.y * off, p.z + wide.z * off); }
      for (let v = 0; v < 2; v++) { const k = (SPAN + 1) * 2 + i * 2 + v, off = v * belly * 0.3; s.pos.setXYZ(k, p.x + s.side.x * off, p.y + s.side.y * off, p.z + s.side.z * off); }
    }
    s.pos.needsUpdate = true;
  }
  /** Lays a scar on the street from `from` the way `way` goes, over the next 40 m. */
  function score(from: THREE.Vector3, way: THREE.Vector3, side: number) {
    const s = scars[nextScar]; nextScar = (nextScar + 1) % scars.length;
    const flat = Math.hypot(way.x, way.z) || 1, fx = way.x / flat, fz = way.z / flat, rx = -fz, rz = fx;
    s.at.set(from.x + rx * side + fx * 0.8, 0, from.z + rz * side + fz * 0.8); s.at.y = floorAt(s.at.x, s.at.z); s.dir.set(fx, 0, fz);
    for (let i = 0; i < SCAR; i++) {
      // The two part a little as they go.
      const d = i * STEP, over = side * d * 0.06;
      for (let k = 0; k < 3; k++) { const w = (k - 1) * WIDE, x = s.at.x + fx * d + rx * (w + over), z = s.at.z + fz * d + rz * (w + over); s.pos.setXYZ(i * 3 + k, x - s.at.x, floorAt(x, z) + 0.035 - s.at.y, z - s.at.z); }
    }
    s.pos.needsUpdate = true; s.on = true; s.age.value = 0; s.long.value = 0; s.gone = 0; s.spark = 0; s.seed.value = Math.random() * 60; s.life.value = Math.max(0.3, SWORD_GLASS.scar);
  }
  /** Lays the field of the burst `c_` on the street under it: the ring of its area, and under each of its knives a gouge
   *  as long as that knife, which lights when the knife lands. */
  function lay(c_: number) {
    const F = fields[c_], mid = glass.at[c_], cx = mid.x, cz = mid.z, cy = floorAt(cx, cz), R = SWORD_GLASS.size * 0.62;
    for (let i = 0; i < F.pos.count; i++) { const x = F.flat[i * 3] * R, z = F.flat[i * 3 + 2] * R; F.pos.setXYZ(i, x, floorAt(cx + x, cz + z) + 0.045 - cy, z); }
    F.pos.needsUpdate = true; F.mesh.matrix.makeTranslation(cx, cy, cz); F.mesh.matrixWorldNeedsUpdate = true;
    F.wide.value = R; F.age.value = 0; F.life.value = Math.max(0.5, SWORD_GLASS.ground); F.seed.value = Math.random() * 60; F.on = true;
    for (let j = 0; j < FIELD_CUTS; j++) {
      const s = slashes[c_ * EACH + j], e = F.ends[j].value as THREE.Vector4;
      if (j >= glass.cuts || !s.on) { e.set(0, 0, 0, 0); F.born[j].value = 99; continue; }
      // The knife's line seen from above, as long as the knife, through the point under it.
      let dx = s.to.x - s.from.x, dz = s.to.z - s.from.z; const flat = Math.hypot(dx, dz), long = s.from.distanceTo(s.to) * 0.9;
      if (flat < 0.05) { dx = s.side.x; dz = s.side.z; } const n_ = Math.hypot(dx, dz) || 1; dx = dx / n_ * long / 2; dz = dz / n_ * long / 2;
      const ox = s.at.x - cx, oz = s.at.z - cz;
      e.set(ox - dx, oz - dz, ox + dx, oz + dz); F.born[j].value = bornAt(j, c_) - bornAt(0, c_);
    }
  }
  function fielding(dt: number) {
    for (const F of fields) {
      if (!F.on) { park(F.mesh); continue; }
      const age = (F.age.value as number) + dt; F.age.value = age;
      if (age > (F.life.value as number)) { F.on = false; park(F.mesh); }
    }
  }
  /** Moves the scars on by `dt` of the world's time: each grows behind its wave, throws sparks and smoke where it is being
   *  cut, and sheds blocks of light. */
  function scarring(dt: number) {
    for (const s of scars) {
      if (!s.on) { park(s.mesh); continue; }
      const age = (s.age.value as number) + dt; s.age.value = age;
      const head = Math.min((SCAR - 1) * STEP, age * 40), life = s.life.value as number; s.long.value = head;
      if (age > life + head / 40) { s.on = false; park(s.mesh); continue; }
      s.mesh.matrix.makeTranslation(s.at); s.mesh.matrixWorldNeedsUpdate = true;
      // At the head: water and sparks off the wet street.
      for (; s.gone < head; s.gone += 0.7) {
        a.copy(s.at).addScaledVector(s.dir, s.gone); a.y = floorAt(a.x, a.z) + 0.05;
        for (let k = 0; k < 3; k++) { const w = rand(0.012, 0.035); embers.put(a.x, a.y, a.z, rand(-1.6, 1.6), rand(1.2, 3.6), rand(-1.6, 1.6), rand(0.2, 0.55), w, w * rand(1, 2.5), 11); }
        if (Math.random() < 0.2) embers.put(a.x, a.y, a.z, rand(-0.15, 0.15), rand(0.25, 0.7), rand(-0.15, 0.15), rand(0.5, 1.1), rand(0.12, 0.26), rand(0.25, 0.55));
      }
      // Behind it: data fragments that lift off and blink out, fewer as it cools.
      s.spark += dt * 70 * Math.max(0, 1 - age / life);
      for (; s.spark >= 1; s.spark--) {
        a.copy(s.at).addScaledVector(s.dir, Math.random() * head); a.x += rand(-0.4, 0.4); a.z += rand(-0.4, 0.4); a.y = floorAt(a.x, a.z) + rand(0.05, 0.25);
        const w = rand(0.02, 0.06); bits.put(a.x, a.y, a.z, 0, rand(0.15, 0.8), 0, rand(0.12, 0.4), w, w * (Math.random() < 0.3 ? 0.3 : 1));
      }
    }
  }
  /** When the cut `j` of every burst is made: whoever it goes through is held and struck. */
  function appear(j: number, only: number) {
    swordGlass(j === 0 && only === 0 ? 0.5 : 0.22); if ((j * glass.bursts + only) % 2 === 0) swordSwish(2);
    FX.shake = Math.min(1, FX.shake + 0.05);
    for (let c_ = only; c_ <= only; c_++) {
      const s = slashes[c_ * EACH + j], way = v3().subVectors(s.to, s.from), long = way.length(); way.divideScalar(long || 1);
      flash = Math.max(flash, 130); light.position.copy(s.at);
      if (j === 0) { burstRing(glass.at[c_]); FX.breakAt?.(glass.at[c_].clone(), SWORD_GLASS.size / 2, 0.4); lay(c_); }
      sparks(s.to, 6, 5);
      for (const k of TARGETS.slice()) {
        if (!k.alive) continue; b.subVectors(k.at, s.from); const on = Math.min(long, Math.max(0, b.dot(way))); b.addScaledVector(way, -on);
        if (b.length() > 0.6 + k.reach * 0.5) continue;
        const at = v3().copy(s.from).addScaledVector(way, on);
        sparks(at, 14, 6); k.bind?.(1.2, eye); k.struck(0.3, at, eye.clone(), "blast"); hit(eye, at, 0.18, 0.02, 25); styled("burst", 1, !k.alive);
      }
    }
  }
  /** A burst's middle on the screen (from the middle of it, in heights, y down), and as z its radius there. False if behind. */
  const burstSeen = (at: THREE.Vector3, out: THREE.Vector3) => {
    if (!onScreen(at, out)) return false;
    out.set(out.x - camera.aspect / 2, out.y - 0.5, Math.min(0.5, SWORD_GLASS.size / 2 / (out.z * 2 * Math.tan(camera.fov * DEG / 2))));
    return true;
  };
  /** The picture's lines from the bursts' cuts, and the spots round which it breaks. */
  function project() {
    camera.updateMatrixWorld();
    const aspect = camera.aspect;
    for (let i = 0; i < 4; i++) {
      const spot = GLASS_WARP.spots[i].value as THREE.Vector4;
      if (i < glass.bursts && burstSeen(glass.at[i], e0)) spot.set(e0.x, e0.y, e0.z * 1.45, 0); else spot.set(0, 0, 0, 0);
    }
    for (let i = 0; i < 8; i++) {
      const line = GLASS_WARP.lines[i].value as THREE.Vector4; line.set(9, 9, 1, 0);
      const c_ = i % glass.bursts, j = Math.floor(i / glass.bursts), s = slashes[c_ * EACH + j]; if (j >= glass.cuts || !s.on || !onLine(s.from, s.to, a, b)) continue;
      const x0 = a.x - aspect / 2, y0 = a.y - 0.5, dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy); if (long < 0.02) continue;
      const nx = -dy / long, ny = dx / long, off = x0 * nx + y0 * ny;
      line.set(nx * off, ny * off, nx, ny);
    }
  }
  function breaking(real: number) {
    if (glass.t < 0) return;
    const was_ = glass.t; glass.t += real; const t = glass.t, G = SWORD_GLASS, n = glass.cuts;
    const broke = brokeAt(), fall = broke + G.hold, end = fall + 0.24, gone = end + 0.1;
    /* Each burst, and its cuts, go with the one it was cut round, as long as they stand. */
    for (let c_ = 0; c_ < glass.bursts; c_++) { const k = glass.who[c_]; if (!k || !k.alive) continue; a.subVectors(k.at, glass.was[c_]); glass.was[c_].copy(k.at); if (a.lengthSq() < 1e-10) continue; glass.at[c_].add(a); for (let j = 0; j < EACH; j++) { const sl = slashes[c_ * EACH + j]; sl.at.add(a); sl.from.add(a); sl.to.add(a); } }
    for (let j = 0; j < n; j++) for (let c_ = 0; c_ < glass.bursts; c_++) if (was_ < bornAt(j, c_) && t >= bornAt(j, c_)) appear(j, c_);
    for (let j = 0; j < EACH; j++) {
      for (let c_ = 0; c_ < BURSTS; c_++) {
        const look = looks[c_ * EACH + j], age = t - bornAt(j, c_), after = t - broke, left = after < 0 ? 1 : Math.max(0, 1 - after / 0.3);
        const x = clamp01(age / 0.035); look.head.value = 1 - (1 - x) ** 2;
        look.fade.value = age < 0 ? 0 : left * G.strength * (after >= 0 ? 1 : 0.6 + 0.4 * Math.exp(-age * 10)); look.flare.value = after >= 0 ? Math.exp(-after * 12) : Math.exp(-age * 12);
        const s = slashes[c_ * EACH + j];
        if (!s.on || age < 0 || left <= 0) { park(s.mesh); continue; }
        s.mesh.matrix.makeTranslation(s.at); s.mesh.matrixWorldNeedsUpdate = true;
      }
    }
    if (was_ < broke && t >= broke) { project(); swordGlass(1); FX.shake = Math.min(1, FX.shake + 0.35); GLASS_WARP.flash.value = 0.2; }
    const apart = t < broke ? 0 : 1 - Math.exp(-(t - broke) * 28), falling = smooth((t - fall) / 0.24), broken_ = t >= broke && t < end;
    /* The shards are where the bursts are in the world, each frame: not a pane on the picture. */ if (broken_) project();
    GLASS_WARP.count.value = broken_ ? 8 : 0;
    GLASS_WARP.split.value = broken_ ? apart * G.split * (1 + falling * 0.8) : 0; GLASS_WARP.fall.value = broken_ ? falling : 0; GLASS_WARP.strength.value = G.strength;
    // The bright seam along the break soon cools.
    GLASS_WARP.seam.value = broken_ ? Math.exp(-(t - broke) * 9) : 0;
    // The world all but stops from the last cut till the shards fall (the waves have had time to get away).
    if (t > broke - G.linger && t < broke + 0.25) { FX.slow = 0.85; glass.slowing = true; } else if (glass.slowing) { FX.slow = 0; glass.slowing = false; }
    // As the shards fall, what was caught in a burst falls apart.
    /* (At the break, not when the shards at last fall: they may hang a long while.) */ if (!glass.fell && t >= broke + 0.25) {
      glass.fell = true; let any = false;
      for (const k of TARGETS.slice()) {
        if (!k.alive || !glass.at.some((at, i) => i < glass.bursts && at.distanceTo(k.at) < G.size / 2 + k.reach * 0.5)) continue;
        const at = k.at.clone(); sparks(at, 40, 7, burstRing(at, undefined, true).clone()); any = true; k.struck(1, at, eye.clone(), "blast"); hit(eye, at, 0.5, 0.06, 30); styled("finisher", 1, !k.alive);
      }
      if (any) impact(4, undefined, 1);
      swordClank();
    }
    if (t >= gone) { glass.t = -1; for (const s of slashes) { s.on = false; park(s.mesh); } }
  }

  FX.casts.push(power => { if (SPELL.current !== ME) return; if (power < 0.25) cut(); else release(power); });
  /* For testing. */ (globalThis as any).NEON_SWORD = { mark: (x: number, y: number, z: number, roll?: number, big = false) => burstRing(v3(x, y, z), roll, big), SWORD, fields, READY: SWORD_READY, IDLE: SWORD_IDLE, waves, glass: shatter, cut, release, GLASS: SWORD_GLASS, FEEL: SWORD_FEEL, TIMING: SWORD_TIMING,
    state: () => ({ act: act && { index: act.index, t: act.t, queued: act.queued }, combo, glass: glass.t, bursts: glass.t < 0 ? [] : glass.at.slice(0, glass.bursts).map(v => v.toArray().map(x => +x.toFixed(1))), targets: TARGETS.map(k => k.at.toArray().map(x => +x.toFixed(1))), idle: idleClock }),
    /** Holds the cut `index` (0 to 2, 3 the release) at `t` seconds of it, with its smear; false to let go. */
    freeze: (index: number | false, t = 0) => { if (index === false) { SWORD.frozen = false; act = undefined; for (const x of trails) x.age = 9; return; } act = start(index, 1); act.hit = true; act.t = t; SWORD.frozen = true; for (const x of trails) x.age = 9; if (t >= swingStart(index)) { events.swing(index); trails[(nextTrail + trails.length - 1) % trails.length].age = Math.min(t, swingEnd(index) + 0.02) - swingStart(index); } },
    /** Jumps the idle loop to `t` seconds. */ idle: (t: number) => { idleClock = t; still = 1; } };

  /** Puts a mesh of the view at `at`, turned `turn`, scaled. */
  const put = (m: THREE.Mesh, at: THREE.Vector3, turn: THREE.Quaternion, x: number, y: number, z: number) => { m.matrix.compose(at, turn, S.set(x, y, z)).premultiply(camera.matrixWorld); m.matrixWorldNeedsUpdate = true; };
  const inView = (m: THREE.Mesh) => { m.matrix.copy(camera.matrixWorld); m.matrixWorldNeedsUpdate = true; };

  // Just before the picture is taken: the heat over the blade (over what the fires have set), and the warped air along the
  // smears and behind the waves.
  const heat = { on: false, at: new THREE.Vector2(), much: 0 };
  const p0 = v3(), p1 = v3(), e0 = v3(), e1 = v3(); let used = 0;
  /** A world point on the picture (x in heights of it, y down) and its depth (z). */
  const onScreen = (world: THREE.Vector3, out: THREE.Vector3) => { out.copy(world).applyMatrix4(camera.matrixWorldInverse); const depth = -out.z; if (depth < 0.15) return false; out.applyMatrix4(camera.projectionMatrix); out.set((out.x + 1) / 2 * camera.aspect, (1 - out.y) / 2, depth); return true; };
  /** The same for a line that may pass behind the eye: cut off there first. False if none of it is ahead. */
  const n0 = v3(), n1 = v3();
  const onLine = (from: THREE.Vector3, to: THREE.Vector3, out0: THREE.Vector3, out1: THREE.Vector3) => {
    n0.copy(from).applyMatrix4(camera.matrixWorldInverse); n1.copy(to).applyMatrix4(camera.matrixWorldInverse);
    const NEAR = -0.3; if (n0.z > NEAR && n1.z > NEAR) return false;
    if (n0.z > NEAR) n0.lerp(n1, (n0.z - NEAR) / (n0.z - n1.z)); else if (n1.z > NEAR) n1.lerp(n0, (n1.z - NEAR) / (n1.z - n0.z));
    for (const [v, out] of [[n0, out0], [n1, out1]]) { v.applyMatrix4(camera.projectionMatrix); out.set((v.x + 1) / 2 * camera.aspect, (1 - v.y) / 2, 0); }
    return true;
  };
  const slice = (from: THREE.Vector3, to: THREE.Vector3, k0: number, k1: number, wide: number) => {
    if (used >= SWORD_SLICES.length || k0 + k1 <= 0.01 || !onScreen(from, e0) || !onScreen(to, e1)) return;
    const half = (depth: number) => Math.min(0.09, wide / (depth * 2 * Math.tan(camera.fov * DEG / 2)));
    SWORD_SLICES[used].line.value.set(e0.x, e0.y, e1.x, e1.y); SWORD_SLICES[used].look.value.set(k0, k1, half(e0.z), half(e1.z)); used++;
  };
  FX.frame.push(() => {
    if (heat.on) { (WARP.heat.value as THREE.Vector2).copy(heat.at); WARP.heatAmount.value = heat.much; WARP.heatSize.value = 0.22; }
    used = 0; const W = SWORD_FEEL.warp;
    if (W > 0) {
      for (const t of trails) {
        const head = t.head.value as number, much = t.air * W; if (much <= 0.01) continue;
        const at = (s: number, out: THREE.Vector3) => out.fromBufferAttribute(t.pos, Math.round(clamp01(s) * (TRAIL - 1)) * 2 + 1).applyMatrix4(camera.matrixWorld);
        const top = Math.min(1, head);
        for (let k = 0; k < 4; k++) slice(at(top * k / 4, p0), at(top * (k + 1) / 4, p1), much * (0.3 + 0.17 * k), much * (0.47 + 0.17 * k), 0.03);
      }
      for (const w of waves) {
        if (!w.on) continue; const size = w.mesh.scale.x, much = (w.fade.value as number) * W * 1.2;
        const at = (u: number, out: THREE.Vector3) => { const g = (u - 0.5) * 2.5; return out.set(Math.sin(g) * 2.1, (Math.cos(g) - 1) * 1.26 + 0.4, (1 - Math.cos(g)) * 1.3 + 0.5).multiplyScalar(size).applyQuaternion(w.mesh.quaternion).add(w.pos); };
        for (let k = 0; k < 4; k++) slice(at(k / 4, p0), at((k + 1) / 4, p1), much, much, 0.3 * size);
      }
    }
    // Space is bent in a sphere round each burst, and torn along each of its cuts, till the picture breaks there.
    const G = SWORD_GLASS, broke = brokeAt(), left = 1 - clamp01((glass.t - broke) / 0.3), since = glass.t - bornAt(0);
    for (let i = 0; i < CUT_SPHERES.length; i++) {
      const ball = CUT_SPHERES[i].value as THREE.Vector4; ball.set(0, 0, 0, 0);
      if (glass.t < 0 || i >= glass.bursts || since < 0 || left <= 0 || !burstSeen(glass.at[i], e0)) continue;
      ball.set(e0.x + camera.aspect / 2, e0.y + 0.5, e0.z * (1.15 - 0.55 * Math.exp(-since * 16)), (0.8 + 0.5 * Math.exp(-since * 9)) * left * G.distort);
    }
    for (let i = 0; i < CUT_TEARS.length; i++) {
      const T = CUT_TEARS[i]; T.look.value.set(0, 0, 0.05, 0);
      if (glass.t < 0) continue;
      const c_ = i % glass.bursts, j = Math.floor(i / glass.bursts), s = slashes[c_ * EACH + j], age = glass.t - bornAt(j, c_);
      if (j >= glass.cuts || !s.on || age < 0 || left <= 0 || !onLine(s.from, p1.lerpVectors(s.from, s.to, looks[c_ * EACH + j].head.value as number), e0, e1) || !burstSeen(glass.at[c_], p0)) continue;
      T.line.value.set(e0.x, e0.y, e1.x, e1.y);
      // As big as its burst is to the eye; hard as it is made, then it holds, still trembling.
      const big = Math.min(1.2, Math.max(0.35, p0.z * 4));
      T.look.value.set((0.75 + 0.7 * Math.exp(-age * 9)) * left * G.distort * big, age, (0.022 + 0.025 * Math.exp(-age * 7)) * big, 0);
    }
    for (let i = used; i < SWORD_SLICES.length; i++) SWORD_SLICES[i].look.value.set(0, 0, 0.01, 0.01);
  });

  return {
    /* The update that follows parks everything whose state is off. */
    clear() {
      act = undefined; combo = 0; sinceCut = 9; inspecting = 0; idleClock = 0; still = 0;
      Object.assign(SWORD, { preview: "", frozen: false, stance: 0, charge: 0, turning: 0, squeeze: 0, smearing: false, glide: 0 }); was = "";
      for (const w of waves) { w.on = false; w.struck.clear(); }
      for (const t of trails) { t.age = 9; t.air = 0; }
      for (const r of rings) r.age = 9;
      flames.clear(); embers.clear(); bits.clear();
      for (const s of slashes) { s.on = false; park(s.mesh); } for (const l of looks) l.fade.value = 0;
      for (const s of scars) s.on = false; for (const f of fields) f.on = false;
      glass.t = -1; glass.fell = false; glass.slowing = false; uFlash.value = 0; uCharge.value = 0; flash = 0; light.intensity = 0; full = false; tint = 0; heat.on = false;
    },
    update(dt: number, g: Game) {
      const now = performance.now(), passed = Math.min(0.05, (now - before) / 1000) * FX.speed; before = now;
      const real = g.paused && !PREVIEW.state ? 0 : passed, mine = SPELL.current === ME; if (!mine) SWORD.shown = 0;
      /* The slow motion of a charged hit (the world cut's own, when it runs, wins). */ if (slowmo > 0 && real > 0) { slowmo = Math.max(0, slowmo - real); if (!glass.slowing) FX.slow = slowmo > 0 ? SWORD_FEEL.slowmoDepth * Math.min(1, slowmo / 0.15) : 0; }
      // Taken up: the blade is heard leaving its sheath of light.
      if (mine && !taken && !g.paused) play("blade-draw", { gain: 0.45 }); taken = mine; const shown = SWORD.shown;
      camera.updateMatrixWorld(); palette(SWORD_GRIP.hue); light.color.copy(GLOW);
      const charge = mine ? SWORD.charge : 0, stance = mine ? SWORD.stance : 0, much = stance * charge;
      uCharge.value = much; uFlash.value = (uFlash.value as number) > 0.002 ? (uFlash.value as number) * Math.exp(-real * 9) : 0;
      uGlint.value = SWORD.turning > 0.05 ? SWORD.turning * 1.3 - 0.15 : -1;
      swordHum(SWORD.preview || g.paused || stance <= 0 ? 0 : charge);
      if (charge >= 1 && !full && !SWORD.preview) { full = true; chime(1); FX.shake = Math.min(1, FX.shake + 0.1); uFlash.value = 0.8; } if (charge < 0.5) full = false;
      // The hands take the blade's colour; the screen's edges warm and close in.
      const fading = tint > 0; tint = shown > 0.01 ? shown * (0.65 + 0.3 * charge) : Math.max(0, tint - real * 3);
      if (tint > 0.01 && (mine || TINT.amount < tint)) { TINT.amount = tint; TINT.a.copy(GLOW).multiplyScalar(0.7); TINT.b.copy(HOT); } else if (fading && mine) TINT.amount = 0;
      WARP.warm.value = much;

      // The blade, in the hand (it grows out of the fist as it is taken up).
      copy(SWORD.held, held); square(held);
      if (shown > 0.01) {
        turnOf(held, q); const L = SWORD_GRIP.length, grown = smooth(shown), W = SWORD_GRIP.width;
        a.copy(held.at).addScaledVector(held.b, SWORD_GRIP.hold);
        // The blade stays in sight through the swing, the smear behind it.
        put(blade, a, q, W, L * grown, W);
        for (const m of [guard, ringOf, habaki, handle, pommel]) put(m, a, q, grown, 1, grown);
        inView(flames.mesh);
      } else { for (const m of parts) park(m); park(flames.mesh); }
      // Flames of qi off the blade: a few always, many as it gathers.
      if (shown > 0.9 && real > 0 && !SWORD.smearing) {
        flameClock += real * (7 + 170 * much);
        for (; flameClock >= 1; flameClock--) {
          const s = Math.random() * SWORD_GRIP.length;
          a.copy(held.at).addScaledVector(held.b, SWORD_GRIP.hold + s).addScaledVector(held.e, rand(-0.022, 0.008));
          const wide = rand(0.006, 0.014) + 0.016 * much * Math.random();
          flames.put(a.x, a.y, a.z, rand(-0.03, 0.03), rand(0.04, 0.12) + 0.22 * much, rand(-0.02, 0.02), rand(0.22, 0.5), wide, wide * rand(1.6, 3.2));
        }
      }
      flames.update(real);
      for (const t of trails) {
        if (!SWORD.frozen) t.age += real * (FX.stop > 0 ? 0.3 : 1);
        const x = clamp01(t.age / t.swing), after = Math.max(0, t.age - t.swing);
        t.head.value = x ** 3 + after * 1.4; t.fade.value = t.age < 9 && after < SWORD_TIMING.trail ? 1 - after / SWORD_TIMING.trail : 0;
        const airFor = Math.max(SWORD_TIMING.trail, SWORD_FEEL.air); t.air = t.age < 9 && after < airFor ? (1 - after / airFor) ** 1.5 : 0;
        if ((t.fade.value as number) > 0) inView(t.mesh); else park(t.mesh);
      }
      camera.getWorldQuaternion(camQ);
      for (const r of rings) {
        r.age += real * (FX.stop > 0 ? 0.15 : 1); const k = r.age / r.life;
        if (k >= 1) { r.mesh.scale.setScalar(1e-4); r.fade.value = 0; continue; }
        const out_ = 1 - (1 - Math.min(1, k * 2.2)) ** 4;
        r.mesh.position.copy(r.at); r.mesh.quaternion.copy(camQ).multiply(rollQ.setFromAxisAngle(zAxis, r.roll));
        r.mesh.scale.set(r.len * (0.2 + 0.8 * out_), r.thick * (1 - 0.8 * k), 1); r.fade.value = (1 - k) ** 1.3;
      }

      // Waves in flight, on the world's time.
      let lit = false;
      for (const w of waves) {
        if (!w.on) { w.mesh.scale.setScalar(1e-4); w.fade.value = 0; continue; }
        const step_ = 40 * dt, from = c.copy(w.pos); w.pos.addScaledVector(w.dir, step_); w.gone += step_;
        const size = w.width * Math.min(1, 0.35 + w.gone / 5), half = 1.95 * size;
        if (dt > 0) for (const t of TARGETS.slice()) {
          if (!t.alive || w.struck.has(t)) continue; a.subVectors(t.at, from); const along = a.dot(w.dir); if (along < -0.8 || along > step_ + 0.8) continue;
          a.addScaledVector(w.dir, -along); if (a.length() > half + t.reach) continue;
          w.struck.add(t); const at = t.at.clone(); t.struck(w.power, at, eye.clone(), "blast"); styled("wave", w.power, !t.alive); if (w.power >= 0.4) slowmo = Math.max(slowmo, SWORD_FEEL.slowmo * w.power); { const line = burstRing(at, w.roll, !t.alive || w.power >= 0.99).clone(); sparks(at, 30 + Math.round(30 * w.power), 7, line); } swordClank();
          hit(eye, at, 0.35 + 0.35 * w.power, 0.03 + 0.04 * w.power, 25); flash = Math.max(flash, 160);
          if (w.power >= 0.99) { b.copy(at).project(camera); impact(3, new THREE.Vector2((b.x + 1) / 2, (1 - b.y) / 2)); }
        }
        w.broke -= step_; if (w.broke <= 0 && dt > 0) { w.broke = 3; FX.breakAt?.(w.pos.clone(), 1.2 * size, w.power); }
        if (dt > 0) { FX.boardLine?.(from, w.pos, w.power); if (!w.walled && inWall(net, w.pos)) { w.walled = true; FX.wallAt?.(w.pos.clone(), from, w.power); } }
        // Embers shed along its arc.
        emberClock += dt * 260 * size;
        for (; emberClock >= 1; emberClock--) {
          const u = rand(-1.2, 1.2), r = 2.1 * size; a.set(Math.sin(u) * r, ((Math.cos(u) - 1) * 1.26 + 0.4) * size, (1 - Math.cos(u)) * 1.3 * size).applyQuaternion(w.mesh.quaternion).add(w.pos);
          const s = rand(0.02, 0.09); embers.put(a.x, a.y, a.z, w.dir.x * rand(1, 6) + rand(-0.8, 0.8), rand(-0.4, 1.4), w.dir.z * rand(1, 6) + rand(-0.8, 0.8), rand(0.25, 0.8), s, s, 1.5);
        }
        w.mesh.position.copy(w.pos); w.mesh.scale.setScalar(size); w.fade.value = Math.min(1, (40 - w.gone) / 8);
        if (!lit) { light.position.copy(w.pos); flash = Math.max(flash, 90); lit = true; }
        if (w.gone >= 40) w.on = false;
      }
      embers.update(dt, camQ); bits.update(dt, camQ); scarring(dt); fielding(dt);
      breaking(real);
      GLASS_WARP.flash.value = (GLASS_WARP.flash.value as number) > 0.004 ? (GLASS_WARP.flash.value as number) * Math.exp(-real * 13) : 0;

      flash *= Math.exp(-real * 7); const glowing = shown > 0.01 ? 0.3 + 1.8 * much : 0;
      if (glowing > flash) light.position.copy(held.at).addScaledVector(held.b, 0.3).applyMatrix4(camera.matrixWorld);
      light.intensity = Math.max(flash, glowing);
      heat.on = shown > 0.5 && much > 0.02;
      if (heat.on) { P.copy(held.at).addScaledVector(held.b, SWORD_GRIP.hold + SWORD_GRIP.length * 0.5).applyMatrix4(camera.matrixWorld).project(camera); heat.at.set((P.x + 1) / 2, (1 - P.y) / 2); heat.much = 1.6 * much; }
    },
  };
}
