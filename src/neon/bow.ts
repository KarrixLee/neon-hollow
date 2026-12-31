// The rain bow that the Rain Spear is loosed from: its numbers, the hands' poses on it, how far it is raised and drawn, and
// the bow itself. The shape is our own: each limb two strands of water braided round a white-hot line, curling over at the tip
// like a breaking wave, with a wrap of water where it is held. hands.ts poses the hands from BOW_STATE and fills in where they
// hold it; rainspear.ts steps the state, draws the arrow and the string, and looses it.
import * as THREE from "three/webgpu";
import { abs, dot, exp, float, floor as floorN, hash as hash0, normalView, normalize, positionView, pow, sin, smoothstep, step, time, uniform, uv, vec2 } from "three/tsl";
import { noise } from "./effects.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Timing (seconds), size (metres, camera's space) and feel; all on F2 ("Rain bow: shape and timing"). */
export const BOW = {
  form: 0.2, quick: 0.22, tapDraw: 0.38, stay: 0.28, dissolve: 0.42,
  length: 0.45, thickness: 1, brace: 0.12, bend: 0.8, turn: 28, lean: 0, rest: 0.048,
  arrow: 0.44, arrowThick: 0.55, tremble: 1,
  /** Aiming down the drawn bow: how far the view closes in (degrees) by the full draw (slow at first, most of it near the end), the last
   *  tightening when the draw is full (degrees), and how hard the view kicks back out as the arrow goes (times the other spells'). */
  zoom: 11, zoomFull: 3, zoomKick: 2.2, /** How much the picture bends as the bow is drawn (1: a little). */ distort: 1,
  twang: 1, twangTime: 0.15, snap: 0.05, kick: 0.035, /** The jolt of a quick shot (degrees, shake), just a little; and of a fully charged release. */ /** The shot pushes the archer back (m): a quick shot, and a full charge. */ pushBack: 0.25, pushBackFull: 1.4, recoil: 1.2, shake: 0.12, recoilFull: 4, shakeFull: 0.45, /** The flat quick shot kicks this much harder than the others. */ flatKick: 1.6, drips: 1,
  /** Carried while the spell is in hand: the bow's lean (degrees, top to the right) and how fast it comes up to aim and goes down again (s). */ /** The left hand pushes the bow out, away from the eye, as the string is drawn (m at the full): just a little. */ push: 0.025, /** Upright shots: both hands moved right and up (m), for a quick shot and for a charged one (the flat shot has its own poses). */ quickShift: 0.22, quickLift: -0.05, chargeShift: 0.22, chargeLift: -0.055, carryCant: 34, /** Running, it is carried flat across (degrees, top to the left). */ runCant: 90, raise: 0.12, lower: 0.35,
  /** Every third shot is loosed with the bow laid flat: how far it turns (degrees; minus is clockwise, top to the right), how much closer the hands come (share of their distance), and how fast it turns (s). */ flatRoll: -80, flatNear: 0.8, flatTurn: 0.1,
  /** Seconds after a shot before the next may be drawn or loosed. */ gap: 0.5, /** And after the flat quick shot, a longer one. */ flatGap: 1.6, /** A press shorter than this (s) is a quick shot: those go upright, upright, flat; a charged shot is always upright. */ tap: 0.3,
};
/** The bow's angles in one place, for the tuning panel: each reads and writes the value where it lives. */
export const BOW_TURN = {
  get cant() { return BOW_GRIP.cant; }, set cant(x: number) { BOW_GRIP.cant = x; },
  get turn() { return BOW.turn; }, set turn(x: number) { BOW.turn = x; },
  get lean() { return BOW.lean; }, set lean(x: number) { BOW.lean = x; },
  get flatRoll() { return BOW.flatRoll; }, set flatRoll(x: number) { BOW.flatRoll = x; },
  get carryCant() { return BOW.carryCant; }, set carryCant(x: number) { BOW.carryCant = x; },
  get runCant() { return BOW.runCant; }, set runCant(x: number) { BOW.runCant = x; },
};
/** Where the left fist carries the bow when not drawing (camera space, m). */
export const BOW_CARRY = { at: v(-0.17, -0.2, -0.34), /** Running: held across, flat, like the blade. */ run: v(-0.015, -0.125, -0.3), /** Walking: how far it swings up and down with the stride (m). */ swing: 0.03,
  /** The wrist turned from the grip pose, walking and running (degrees: tilt, turn, roll). */ rot: v(0, 0, 0), runRot: v(0, 0, 0),
  /** The bow itself turned while carried, walking and running (degrees: tilt, turn, roll); gone as it comes up to aim. */ bowRot: v(0, 0, 0), bowRunRot: v(0, 0, 0),
  /** The bow's lean, walking and running (the same as in "turn the bow"). */ get lean() { return BOW.carryCant; }, set lean(x: number) { BOW.carryCant = x; }, get runLean() { return BOW.runCant; }, set runLean(x: number) { BOW.runCant = x; } };

/** The bow in the left fist: moved (m: right, up, toward the eye) and turned (degrees) from where the fist puts it; `cant`: its top to the right (degrees). */
export const BOW_GRIP = { pos: v(0, 0, 0), rot: v(0, 0, 0), cant: 11 };
/** The arrow from the right hand's pinch, at the nock and at the full draw: moved (m, camera's space) and turned (degrees: tilt, turn, roll) from the line through the bow. The string follows its nock. */
export const ARROW_FIT = { nock: { pos: v(0, 0, 0), rot: v(0, 0, 0) }, full: { pos: v(0, 0, 0), rot: v(0, 0, 0) } };

/** The left hand round the bow's middle. `ball`: where the grip lies, from the wrist to the palm (x), on toward the fingertips (y), off the palm (z, m). */
export const BOW_HOLD = { ball: v(0.72, 0.2, 0.026), at: v(-0.015, -0.035, -0.4), F: v(0.42, 0.08, -0.9), P: v(0.9, 0.02, 0.43), curl: [1.05, 1.15, 1.22, 1.3], spread: -0.02, thumb: 1.3, across: 1, rot: v(0, 0, -15) };
/** The right hand pinching the arrow at the string before the draw. */
export const ARROW_NOCK = { at: v(0.12, 0.3, -0.32), F: v(-0.72, 0.3, -0.62), P: v(-0.5, -0.55, 0.67), curl: [0.55, 1.15, 1.3, 1.4], spread: 0.02, thumb: 0.35, across: 0.5, rot: v(0, 0, 0) };
/** At full draw, back by the jaw: the pinch is where this hand's fingertips come. */
/** Halfway through the draw: the hand goes nock, half, full, each tuned on its own. */
export const ARROW_HALF = { at: v(0.21, -0.125, -0.235), F: v(-0.77, 0.28, -0.56), P: v(-0.45, -0.52, 0.72), curl: [0.58, 1.22, 1.38, 1.48], spread: -0.005, thumb: 0.38, across: 0.52, rot: v(0, 0, 0) };
export const ARROW_DRAW = { at: v(0.3, -0.04, -0.15), F: v(-0.82, 0.25, -0.5), P: v(-0.4, -0.5, 0.77), curl: [0.6, 1.3, 1.45, 1.55], spread: -0.03, thumb: 0.4, across: 0.55, rot: v(0, 0, 0) };
/** The string let go: snapped back and open. */
/** The flat quick shot (every third tap): the same four, laid over. Tuned on their own. */
export const BOW_HOLD_FLAT = { ball: v(0.72, 0.2, 0.026), at: v(-0.02, -0.06, -0.32), F: v(0.42, 0.08, -0.9), P: v(0.9, 0.02, 0.43), curl: [1.05, 1.15, 1.22, 1.3], spread: -0.02, thumb: 1.3, across: 1, rot: v(0, 0, -95) };
export const ARROW_NOCK_FLAT = { at: v(0.01, -0.185, -0.08), F: v(-0.72, 0.3, -0.62), P: v(-0.5, -0.55, 0.67), curl: [0.55, 1.15, 1.3, 1.4], spread: 0.02, thumb: 0.35, across: 0.5, rot: v(0, 0, -80) };
export const ARROW_HALF_FLAT = { at: v(0.105, -0.19, -0.11), F: v(-0.77, 0.28, -0.56), P: v(-0.45, -0.52, 0.72), curl: [0.58, 1.22, 1.38, 1.48], spread: -0.005, thumb: 0.38, across: 0.52, rot: v(0, 0, -80) };
export const ARROW_DRAW_FLAT = { at: v(0.2, -0.2, -0.14), F: v(-0.82, 0.25, -0.5), P: v(-0.4, -0.5, 0.77), curl: [0.6, 1.3, 1.45, 1.55], spread: -0.03, thumb: 0.4, across: 0.55, rot: v(0, 0, -80) };
export const BOW_RELEASE_FLAT = { at: v(0.26, -0.2, -0.18), F: v(-0.62, 0.55, -0.56), P: v(-0.6, -0.55, 0.58), curl: [0.05, 0.12, 0.22, 0.3], spread: 0.18, thumb: 0.1, across: 0.1, rot: v(0, 0, -80) };
export const BOW_RELEASE = { at: v(0.35, -0.2, -0.2), F: v(-0.62, 0.55, -0.56), P: v(-0.6, -0.55, 0.58), curl: [0.05, 0.12, 0.22, 0.3], spread: 0.18, thumb: 0.1, across: 0.1, rot: v(0, 0, 0) };

export const BOW_STATE = {
  /** How far the bow and the hands are up, 0 to 1, and how far it is drawn. */
  up: 0, draw: 0, /** How far it is raised to aim (0 carried), how flat it is laid (0 upright, 1 flat), and the shots loosed so far. */ aim: 0, flat: 0, shots: 0, flatWant: 0, /** Filled by hands.ts: how fast the archer runs, 0 to 1. */ running: 0, /** How far this is a charged shot (held past a tap), 0 to 1: both hands sit further right. */ charged: 0, /** The panel's preview of the carry: -1 off, 0 walking, 1 running. */ show: -1, /** Quick shots so far (the flat one is every third). */ taps: 0, /** Whether the last shot was the flat one (its gap is the longer). */ lastFlat: false, /** A shot let go while another waited, kept to follow it (-1: none). */ queued: -1, /** Seconds since the last shot left. */ since: 9,
  /** Seconds since the string was let go (9: not). */
  loose: 9,
  /** Whether the bow is going back into rain. */
  going: false,
  /** How long this draw has been held, s, and how strongly the last one was let go. */
  held: 0, power: 0,
  /** A draw let go but not yet loosed (a tap's short draw). */
  pending: undefined as undefined | { wait: number; power: number },
  /** For tuning and screenshots: hold the draw at this (-1: no); or hold this moment after letting go (-1: no). */
  freeze: -1, freezeLoose: -1,
  /** Filled by hands.ts (camera space): where the left fist holds the bow, and the right hand's pinch. */
  grip: v(-0.1, -0.05, -0.55), nock: v(0, -0.05, -0.45),
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x)), smooth = (x: number) => x * x * (3 - 2 * x);

/** The button let go at `power`: it is loosed once it has been drawn long enough to be seen. */
/** The gap the last shot asks before the next may be drawn or loosed. */
const gapNow = () => (BOW_STATE.lastFlat ? Math.max(BOW.gap, BOW.flatGap) : BOW.gap);
/** The button let go at `power`. One shot at a time: one let go while another waits (to be seen drawn, or for its gap)
 *  is kept and loosed after it, with a draw and a release of its own; never two at once, never one unseen. */
export function bowCast(power: number) {
  const S = BOW_STATE;
  /* After the flat shot the arm rests its full gap: presses then are let go, so the next burst starts clean. */ if (S.lastFlat && S.since < BOW.flatGap) return;
  if (S.pending) { S.queued = Math.max(S.queued, power); return; }
  begin(power, S.held);
}
function begin(power: number, held: number) {
  const S = BOW_STATE, quick = held < BOW.tap;
  /* A burst of quick shots counts from its start: after a pause it begins upright again. */ if (S.since > 1.4 || S.lastFlat) S.taps = 0;
  /* Quick shots: upright, upright, flat. A charged one is upright. */ if (quick) { S.flatWant = S.taps % 3 === 2 ? 1 : 0; S.taps++; } else S.flatWant = 0;
  S.pending = { wait: Math.max(BOW.quick - held, gapNow() - S.since, 0.06), power }; S.power = power;
}

/** A frame on. `charge`: how far the spell is gathered; `mine`: it is in hand; `preview`: the panel's hold. True when the arrow is to leave. */
export function stepBow(dt: number, charge: number, mine: boolean, preview: string) {
  const S = BOW_STATE; S.since += dt;
  if (mine && (S.freeze >= 0 || preview === "charge")) { S.up = 1; S.aim = 1; S.draw = S.freeze >= 0 ? clamp01(S.freeze) : 1; S.loose = 9; S.going = false; return false; }
  if (mine && (S.freezeLoose >= 0 || preview === "push")) { S.up = 1; S.aim = 1; S.draw = 0; S.power = 1; S.loose = S.freezeLoose >= 0 ? S.freezeLoose : 0.06; S.going = false; return false; }
  if (!mine) { S.pending = undefined; S.queued = -1; S.held = 0; S.draw = 0; S.going = true; S.up = Math.max(0, S.up - dt / 0.18); S.aim = 0; if (S.loose < 9) S.loose = 9; return false; }
  S.going = false; S.up = Math.min(1, S.up + dt / Math.max(0.02, BOW.form));
  S.flat += (S.flatWant - S.flat) * (1 - Math.exp(-dt * 3 / Math.max(0.02, BOW.flatTurn)));
  { const want = charge > 0 ? (S.held > BOW.tap ? 1 : 0) : S.power > 0.3 && S.flatWant < 0.5 ? 1 : 0; S.charged += (want - S.charged) * (1 - Math.exp(-dt * 8)); }
  if (S.loose < 9) { S.loose += dt; if (S.loose > 2) S.loose = 9; }
  // 1. A shot let go: drawn to its strength (seen), held for its gap, then loosed.
  if (S.pending) {
    S.aim = Math.min(1, S.aim + dt / Math.max(0.02, BOW.raise));
    /* Once the last release has been seen, the hand comes back to the string. */ if (S.loose > BOW.snap * 3) S.loose = 9;
    if (S.loose >= 9) S.draw += (Math.max(BOW.tapDraw, Math.pow(S.pending.power, 0.85)) - S.draw) * (1 - Math.exp(-dt * 25));
    S.pending.wait -= dt; if (S.pending.wait > 0 || S.loose < 9) return false;
    S.pending = undefined; S.loose = 0; S.held = 0; S.shots++; S.lastFlat = S.flatWant > 0.5; S.since = 0; if (S.lastFlat) { S.queued = -1; S.taps = 0; }
    return true;
  }
  // 2. One kept from while the last waited: drawn and loosed after its gap.
  if (S.queued >= 0) { const p = S.queued; S.queued = -1; begin(p, 0); return false; }
  // 3. Held down: drawn as the charge grows, once the last shot's gap has passed.
  /* Resting after the flat shot, a press is let go: the bow does not start to come up for it. */ if (charge > 0 && !(S.lastFlat && S.since < BOW.flatGap)) {
    S.aim = Math.min(1, S.aim + dt / Math.max(0.02, BOW.raise));
    if (S.since < gapNow()) return false;
    /* A new draw starts upright: it is laid flat only if it is let go as a quick shot. */ if (S.held === 0) { S.flatWant = 0; if (S.loose < 9 && S.loose > BOW.snap * 3) S.loose = 9; }
    S.held += dt;
    S.draw = Math.max(Math.pow(charge, 0.85), BOW.tapDraw * Math.min(1, S.held / Math.max(0.02, BOW.quick)));
    return false;
  }
  // 4. Nothing: carried; after a shot it is lowered again.
  S.held = 0; S.draw += (0 - S.draw) * (1 - Math.exp(-dt * 20));
  if (S.loose > BOW.stay) S.aim = Math.max(0, S.aim - dt / Math.max(0.02, BOW.lower));
  return false;
}

/** The bow's own axes in the camera's space: x to its side, y up its limbs, z from the mark back to the archer. */
export const BOW_AXES = { origin: v(0, 0, 0), x: v(1, 0, 0), y: v(0, 1, 0), z: v(0, 0, 1), /** Where the arrow lies on the bow, and the string's middle at rest. */ rest: v(0, 0, 0), braced: v(0, 0, 0) };
const turning = new THREE.Quaternion(), euler = new THREE.Euler();
/** The arrow as drawn `d`, in the camera's space: its nock into `tail`, the way it points into `axis`. */
export function arrowPlace(d: number, tail: THREE.Vector3, axis: THREE.Vector3) {
  const F = ARROW_FIT, k = smooth(clamp01(d)), DEG = Math.PI / 180, a = F.nock.rot, b = F.full.rot;
  tail.copy(F.nock.pos).lerp(F.full.pos, k).add(BOW_STATE.nock);
  axis.copy(BOW_AXES.rest).sub(BOW_STATE.nock).normalize().applyQuaternion(turning.setFromEuler(euler.set((a.x + (b.x - a.x) * k) * DEG, (a.y + (b.y - a.y) * k) * DEG, (a.z + (b.z - a.z) * k) * DEG)));
}
/** Where a left fist holds the bow (the grip as BOW_HOLD.ball says) and where a right hand's thumb and first finger meet, in the world. */
type Hand = { group: THREE.Group; palmRest: THREE.Vector3; wristRest: THREE.Vector3; p: THREE.Vector3; tips: THREE.Object3D[] };
const t1 = v(0, 0, 0), t2 = v(0, 0, 0), t3 = v(0, 0, 0);
export function fistAt(L: Hand, size: number, out: THREE.Vector3) {
  out.copy(L.palmRest).applyMatrix4(L.group.matrixWorld); t1.set(0, 0, 0); for (const b of L.tips) t1.add(b.getWorldPosition(t2)); t1.divideScalar(L.tips.length);
  t3.copy(L.wristRest).applyMatrix4(L.group.matrixWorld).lerp(out, BOW_HOLD.ball.x).lerp(t1, BOW_HOLD.ball.y).addScaledVector(t2.copy(L.p).transformDirection(L.group.matrixWorld), BOW_HOLD.ball.z * size);
  return out.copy(t3);
}
export function pinchAt(R: Hand, out: THREE.Vector3) { R.tips[0].getWorldPosition(out); return out.add(R.tips[1].getWorldPosition(t1)).multiplyScalar(0.5); }
/** Stands the bow in the fist: canted, turned so that its curve is seen, and thrown forward a moment by the release. */
export function bowAxes() {
  const A = BOW_AXES, S = BOW_STATE, DEG = Math.PI / 180, aim = smooth(S.aim), carried = BOW.carryCant + (BOW.runCant - BOW.carryCant) * S.running, c = (carried + (BOW_GRIP.cant - carried) * aim - BOW.flatRoll * smooth(S.flat) * aim) * DEG, t = BOW.turn * DEG;
  const u = S.loose < 9 ? S.loose / 0.045 : 0, jolt = u > 0 ? u * Math.exp(1 - u) * (0.5 + 0.5 * S.power) : 0;
  A.y.set(Math.sin(c), Math.cos(c), 0);
  A.z.set(Math.sin(t), -0.06, Math.cos(t)).addScaledVector(A.y, -A.z.dot(A.y)).normalize();
  A.x.crossVectors(A.y, A.z).normalize();
  const tip = (BOW.lean + 16 * jolt) * DEG; if (tip) { A.y.applyAxisAngle(A.x, -tip); A.z.applyAxisAngle(A.x, -tip); }
  { const carried = 1 - aim, q = BOW_CARRY.bowRot.clone().lerp(BOW_CARRY.bowRunRot, S.running).multiplyScalar(carried * DEG); if (q.x || q.y || q.z) { turning.setFromEuler(euler.set(q.x, q.y, q.z)); A.x.applyQuaternion(turning); A.y.applyQuaternion(turning); A.z.applyQuaternion(turning); } }
  const r = BOW_GRIP.rot; if (r.x || r.y || r.z) { turning.setFromEuler(euler.set(r.x * DEG, r.y * DEG, r.z * DEG)); A.x.applyQuaternion(turning); A.y.applyQuaternion(turning); A.z.applyQuaternion(turning); }
  A.origin.copy(S.grip).add(BOW_GRIP.pos);
  A.rest.copy(A.origin).addScaledVector(A.y, BOW.rest);
  A.braced.copy(A.rest).addScaledVector(A.z, BOW.brace);
  return A;
}

/** The point `s` (0 the grip, 1 the tip) along the upper (side 1) or lower (-1) limb, in the bow's own axes, drawn `d`. */
export function limb(side: number, s: number, d: number, t: number, out: THREE.Vector3) {
  const H = BOW.length / 2, hook = smooth(clamp01((s - 0.66) / 0.34)), bend = BOW.bend * d;
  const y = side * H * (s - 0.07 * bend * s * s);
  // The belly swells toward the mark by the grip, the limb sweeps back (at rest the tips come back BOW.brace, so the string is straight), and the tip turns away again; drawing bends it all back.
  const z = (BOW.brace + 0.16 * H) * (1 + 0.75 * bend) * s * s - H * (0.16 * hook * hook * (1 - 0.6 * d) + 0.09 * Math.sin(Math.PI * Math.min(1, s * 2.1)));
  return out.set(Math.sin(s * 17 - t * 6 + side) * 0.0022 * s * (1 - s) * 4, y, z);
}
/** The curl over the tip, `u` from the tip (0) inward. */
export function crest(side: number, u: number, d: number, t: number, out: THREE.Vector3) {
  limb(side, 1, d, t, out);
  const R = BOW.length * 0.072 * (1 - 0.62 * u), a = u * Math.PI * 1.65;
  out.y += side * R * Math.sin(a); out.z += -BOW.length * 0.072 + R * Math.cos(a);
  out.x += Math.sin(u * 9 - t * 8) * 0.0025 * u;
  return out;
}

/** Where a bow stands: the middle of its grip and its axes. */
export type Axes = { origin: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 };
/** Tubes of water in the camera's space, rebuilt each frame into one mesh. */
export function bowMeshes(deep: N, glow: N, high: N) {
  const SIDES = 7, ALONG = 34, TUBES = 7, VERTS = TUBES * ALONG * (SIDES + 1);
  const pos = new Float32Array(VERTS * 3), nor = new Float32Array(VERTS * 3), uvs = new Float32Array(VERTS * 2), index: number[] = [];
  for (let k = 0; k < TUBES; k++) for (let i = 0; i < ALONG - 1; i++) for (let j = 0; j < SIDES; j++) { const a = k * ALONG * (SIDES + 1) + i * (SIDES + 1) + j, b = a + SIDES + 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  const attr = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(nor, 3), new THREE.BufferAttribute(uvs, 2)];
  attr.forEach((a, i) => g.setAttribute(["position", "normal", "uv"][i], a.setUsage(THREE.DynamicDrawUsage)));
  g.setIndex(index);

  const uForm = uniform(1), uGone = uniform(0), uFull = uniform(0), form: N = uForm, gone: N = uGone, full: N = uFull;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false, side: THREE.FrontSide });
  const u: N = uv(), t: N = time;
  const f: N = abs(dot(normalize(normalView as N), normalize((positionView as N).negate()))), rim: N = pow(float(1).sub(f).clamp(0, 1), 1.8);
  // It forms from the grip outward, with a bright edge; it goes back into rain in pieces, from the tips in.
  const lead: N = form.mul(1.08).sub(u.y), made: N = smoothstep(0, 0.06, lead), front: N = exp(lead.mul(11).mul(lead.mul(11)).negate()).mul(step(form, 0.999));
  const grain: N = hash(floorN(u.x.mul(5)).add(floorN(u.y.mul(46).add(t.mul(3))).mul(13)).add(7));
  const there: N = step(gone.mul(1.6).sub(float(1).sub(u.y).mul(0.6)), grain.add(0.001));
  const flow: N = noise(vec2(u.x.mul(2), u.y.mul(5).sub(t.mul(1.9))), "g");
  const bands: N = pow(sin(u.x.mul(Math.PI * 2).add(u.y.mul(38)).sub(t.mul(11)).add(flow.mul(2.5))).mul(0.5).add(0.5), 5);
  const core: N = pow(f, 9);
  m.colorNode = deep.mul(bands.mul(1.3).add(flow.mul(0.2).add(0.14))).add(glow.mul(rim.mul(1.3).add(bands.mul(f).mul(0.5)))).add(high.mul(core.mul(0.55).add(front.mul(4)).add(gone.mul(0.6)).add(full.mul(bands).mul(0.5))));
  m.opacityNode = float(0.55).add(rim.mul(0.4)).add(bands.mul(0.3)).add(core.mul(0.6)).add(front).clamp(0, 1).mul(made).mul(there).mul(smoothstep(0.1, 0.3, (positionView as N).z.negate()));
  const mesh = new THREE.Mesh(g, m);
  mesh.onBeforeRender = () => {}; mesh.frustumCulled = false; mesh.renderOrder = 998; mesh.castShadow = mesh.receiveShadow = false; mesh.userData.threeRTTraced = false;
  mesh.matrixAutoUpdate = false;
  const park = () => { mesh.matrix.makeScale(1e-4, 1e-4, 1e-4); mesh.matrixWorldNeedsUpdate = true; };
  park();

  const p = v(0, 0, 0), before = v(0, 0, 0), after = v(0, 0, 0), T = v(0, 0, 0), N1 = v(0, 0, 0), N2 = v(0, 0, 0), n = v(0, 0, 0);
  let tube = 0, size = 1, axes: Axes = BOW_AXES;
  /** One tube: its middle line in the bow's axes at k from 0 to 1, its radius there, and the `s` along the limb it forms by. */
  function write(line: (k: number, out: THREE.Vector3) => void, radius: (k: number) => number, along: (k: number) => number) {
    const A = axes, base = tube++ * ALONG * (SIDES + 1);
    const into = (k: number, out: THREE.Vector3) => { line(k, n); out.copy(A.origin).addScaledVector(A.x, n.x * size).addScaledVector(A.y, n.y * size).addScaledVector(A.z, n.z * size); };
    for (let i = 0; i < ALONG; i++) {
      const k = i / (ALONG - 1); into(k, p); into(Math.max(0, k - 0.01), before); into(Math.min(1, k + 0.01), after);
      T.subVectors(after, before).normalize(); N1.crossVectors(T, Math.abs(T.dot(A.x)) < 0.9 ? A.x : A.z).normalize(); N2.crossVectors(T, N1);
      const r = radius(k), s = along(k);
      for (let j = 0; j <= SIDES; j++) {
        const a = j / SIDES * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), o = base + i * (SIDES + 1) + j;
        const nx = N1.x * c + N2.x * q, ny = N1.y * c + N2.y * q, nz = N1.z * c + N2.z * q;
        pos[o * 3] = p.x + nx * r; pos[o * 3 + 1] = p.y + ny * r; pos[o * 3 + 2] = p.z + nz * r;
        nor[o * 3] = nx; nor[o * 3 + 1] = ny; nor[o * 3 + 2] = nz;
        uvs[o * 2] = j / SIDES; uvs[o * 2 + 1] = s;
      }
    }
  }
  return {
    mesh,
    /** Rebuilt in the camera's space: `formed` 0 to 1, `going` back into rain 0 to 1, drawn `d`; standing as `stand` says, `scale` times BOW's size. */
    update(camera: THREE.Camera, formed: number, going: number, d: number, clock: number, stand: Axes, scale: number) {
      if (formed <= 0.001) { park(); return; }
      axes = stand; size = scale;
      tube = 0; uForm.value = formed; uGone.value = going; uFull.value = smooth(clamp01((d - 0.85) / 0.15));
      const th = BOW.thickness, TAU = Math.PI * 2;
      for (const side of [1, -1]) {
        // The two strands of a limb, wound round each other and running toward the tip.
        for (const half of [0, Math.PI]) write((k, out) => {
          limb(side, k, d, clock, out); const a = k * TAU * 2.3 - clock * 3.2 + half + side, r = 0.0078 * th * (1 - 0.7 * k) * Math.min(1, 0.25 + k * 3);
          out.x += Math.cos(a) * r; out.z += Math.sin(a) * r;
        }, k => th * (0.0068 - 0.0042 * k) * (1 + 0.14 * Math.sin(k * 31 - clock * 9 + half)), k => k);
        write((k, out) => crest(side, k, d, clock, out), k => th * 0.0046 * (1 - k) + 0.0004, k => 0.93 + 0.07 * k);
      }
      // The wrap under the fist: a coil of water.
      write((k, out) => { const a = k * TAU * 4.5 + clock * 1.5; out.set(Math.cos(a) * 0.0115 * th, (k - 0.5) * 0.11, Math.sin(a) * 0.0115 * th - 0.004); }, k => th * 0.0042 * Math.sin(Math.PI * (0.08 + 0.84 * k)), k => Math.abs(k - 0.5) * 0.2);
      for (const a of attr) a.needsUpdate = true;
      mesh.matrix.copy(camera.matrixWorld); mesh.matrixWorldNeedsUpdate = true;
    },
  };
}
