// The idle "inspect" animations of the Rain Spear (a staff twirl) and Lightning Arc (a spark walked over the knuckles): their
// timing, their hand poses and where each moment of them is. hands.ts steps them and poses the hands; rainspear.ts and
// lightning.ts draw what the hands hold. Everything is a function of the time since it began, so F2 can scrub to any moment.
import * as THREE from "three/webgpu";
import { INSPECT } from "./fx.ts";

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export type IdlePose = { at: THREE.Vector3; F: THREE.Vector3; P: THREE.Vector3; rot: THREE.Vector3; curl: number[]; spread: number; thumb: number; across: number };
const pose = (at: THREE.Vector3, F: THREE.Vector3, P: THREE.Vector3, curl: number[], spread = 0.08, thumb = 0.45, across = 0.35): IdlePose => ({ at, F, P, rot: v(0, 0, 0), curl, spread, thumb, across });

/** Rain Spear's twirl. Seconds: `form` up into the grip, `rev` a turn of the wheel, `settle` the stop, the flick and the hold, `out` letting go.
 *  `spins` turns in the right hand, then (`left` 1) half a turn in the left and half back in the right. `plane`: how far the wheel is
 *  turned to face the eye (degrees), `lean` its tip to the side. `spin`, `pass`, `catch`: the right hand spinning, the right hand at
 *  the pass, the left hand taking it. What is twirled is the rain bow: `bow` its length there (m), `close` how far toward the eye
 *  the spinning, passing and catching hands are brought from their places (m). */
export const TWIRL = {
  form: 0.24, rev: 0.4, spins: 2, left: 1, settle: 0.5, out: 0.3, plane: 56, lean: 6, bow: 0.42, close: 0.14, /** Degrees the twirling bow is turned about its limbs from facing the eye, so its curve shows. */ show: 35, flick: 22, wrist: 1, fingers: 1, drops: 1, trail: 1, min: 6, max: 10,
  spin: pose(v(0.18, -0.11, -0.6), v(-0.3, 0.55, -0.78), v(-0.95, 0.05, 0.3), [0.55, 0.65, 0.8, 0.95], 0.12, 0.35, 0.4),
  pass: pose(v(0.075, -0.125, -0.59), v(-0.75, 0.4, -0.55), v(-0.35, 0.2, 0.9), [0.3, 0.4, 0.55, 0.7], 0.06, 0.25, 0.25),
  catch: pose(v(-0.07, -0.14, -0.57), v(0.4, 0.55, -0.73), v(0.92, 0.05, 0.4), [0.65, 0.75, 0.9, 1.05], 0.08, 0.4, 0.4),
};
/** Lightning's knuckle roll. Seconds: `appear` the spark in the palm, `turn` the hand over, `hop` from one knuckle to the next
 *  (six of them), `snap` shut, `burst` open, `back` to rest. `size`: of the spark; `lift`: how high it hops (m). */
export const KNUCKLE = {
  appear: 0.24, turn: 0.18, hop: 0.1, snap: 0.14, burst: 0.26, back: 0.24, size: 1, lift: 0.022, height: 0.019, min: 8, max: 14,
  palm: pose(v(0.095, -0.115, -0.34), v(-0.3, 0.5, -0.8), v(-0.2, 0.8, 0.55), [0.4, 0.45, 0.5, 0.55], 0.06, 0.35, 0.3),
  roll: pose(v(0.085, -0.09, -0.32), v(-0.35, 0.72, -0.6), v(0.05, -0.62, -0.78), [0.5, 0.55, 0.62, 0.7], 0.08, 0.5, 0.45),
  open: pose(v(0.085, -0.095, -0.36), v(-0.3, 0.9, -0.32), v(-0.15, 0.25, 0.95), [-0.06, -0.05, -0.02, 0.02], 0.02, 0.1, 0.05),
};
/** The hand half turned over, and shut on the spark. */
const KNUCKLE_MID = pose(v(0.09, -0.095, -0.325), v(-0.35, 0.65, -0.68), v(-0.96, 0.1, -0.12), [0.45, 0.5, 0.58, 0.66]);
const FIST = [1.25, 1.35, 1.4, 1.45];

/** One of the two animations as it runs: `t` seconds in (below 0: not playing), `w` how much of it shows (it lets go over 0.12 s when cut short). */
export type Idle = { play: boolean; scrub: number; t: number; w: number; next: number; spell: number };
export const SPEAR_IDLE: Idle = { play: false, scrub: -1, t: -1, w: 0, next: 6, spell: 1 };
export const SPARK_IDLE: Idle = { play: false, scrub: -1, t: -1, w: 0, next: 9, spell: 0 };
/** Where the hands are, in the world, filled by hands.ts every frame: the left hand's grip, the right hand's four knuckles and the back of it. */
export const IDLE_AT = { left: v(0, 0, 0), knuckles: [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)], back: v(0, 1, 0) };

export const twirlTurns = () => Math.max(0, Math.round(TWIRL.spins)) + (TWIRL.left >= 0.5 ? 1 : 0);
export const twirlSeconds = () => TWIRL.form + twirlTurns() * TWIRL.rev + TWIRL.settle + TWIRL.out;
export const knuckleSeconds = () => KNUCKLE.appear + KNUCKLE.turn + 6 * KNUCKLE.hop + KNUCKLE.snap + KNUCKLE.burst + KNUCKLE.back;

function step(s: Idle, dt: number, spell: number, busy: boolean, auto: boolean, total: number, min: number, max: number) {
  const mine = spell === s.spell, asked = (INSPECT.want && mine) || s.play; s.play = false;
  if (asked && mine && !busy) { s.t = 0; s.w = 1; }
  if (mine && s.scrub >= 0) { s.t = Math.min(0.999, s.scrub) * total; s.w = 1; return; }
  if (!mine || busy) s.next = Math.max(s.next, mine ? 3 + Math.random() * 3 : 4);
  if (s.t < 0) { s.w = 0; if (mine && !busy && auto && (s.next -= dt) <= 0) { s.t = 0; s.w = 1; s.next = min + Math.random() * Math.max(0, max - min); } return; }
  // Cut short: it holds where it was and lets go.
  if (!mine || busy || s.w < 1) { s.w = Math.max(0, s.w - dt / 0.12); if (s.w <= 0) s.t = -1; return; }
  s.t += dt; if (s.t >= total) { s.t = -1; s.w = 0; s.next = min + Math.random() * Math.max(0, max - min); }
}
/** Both, a frame on. `busy`: the hands are gathering or casting. `auto`: it may begin by itself. */
export function stepIdles(dt: number, spell: number, busy: boolean, auto: boolean) {
  step(SPEAR_IDLE, dt, spell, busy, auto, twirlSeconds(), TWIRL.min, TWIRL.max);
  step(SPARK_IDLE, dt, spell, busy, auto, knuckleSeconds(), KNUCKLE.min, KNUCKLE.max);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** 0 before `a`, 1 after `b`, leaving and arriving at rest. */
const ease = (s: number, a: number, b: number) => { const x = clamp01((s - a) / (b - a || 1e-3)); return x * x * x * (x * (x * 6 - 15) + 10); };
const during = (s: number, a: number, b: number, c: number, d: number) => ease(s, a, b) * (1 - ease(s, c, d));

/** How far round the wheel has gone at `t`, radians: quickly up to speed, then even, and stopped short. */
export function twirlAngle(t: number) {
  const n = twirlTurns(), long = n * TWIRL.rev; if (!n) return 0;
  const a = Math.min(0.4, 0.3 * TWIRL.rev / long), d = Math.min(0.2, 0.12 * TWIRL.rev / long), x = clamp01((t - TWIRL.form) / long), top = 1 / (1 - a / 2 - d / 2);
  const gone = x < a ? top * x * x / (2 * a) : x < 1 - d ? top * (x - a / 2) : 1 - top * (1 - x) ** 2 / (2 * d);
  return gone * n * Math.PI * 2;
}
/** The spear at `t`: how much of it has formed, how far it has left the grip for the wheel, how far it is the left hand's, the flick of the tip (degrees). */
export const spearNow = { form: 0, wheel: 0, left: 0, flick: 0, angle: 0, /** When the wheel stops. */ stop: 0 };
export function spearAt(t: number) {
  const T = TWIRL, stop = T.form + twirlTurns() * T.rev, total = twirlSeconds(), give = T.form + Math.max(0, Math.round(T.spins)) * T.rev, take = give + 0.5 * T.rev, u = t - stop, m = spearNow;
  m.stop = stop; m.angle = twirlAngle(t);
  m.form = ease(t, 0, T.form * 0.9) * (1 - ease(t, total - T.out, total - 0.02));
  m.wheel = during(t, T.form * 0.7, T.form + 0.3 * T.rev, stop - 0.22 * T.rev, stop);
  /* The bow is the left hand's: it gives it to the right to spin, and takes it back once the wheel stops. */ m.left = T.left >= 0.5 ? 1 - during(t, T.form * 0.55, T.form * 0.95, stop + 0.05 * T.rev, stop + 0.3 * T.rev) : 0;
  m.flick = u > 0 ? T.flick * Math.sin(u * 26) * Math.exp(-u / 0.085) : 0;
  return m;
}
/** The knuckle roll at `t`: which part, and how far through it (0 to 1). */
export const sparkNow = { part: 0, x: 0, /** In the roll: from knuckle `from` to `to`. */ from: 0, to: 0 };
export const APPEAR = 0, TURN = 1, ROLL = 2, SNAP = 3, BURST = 4, BACK = 5;
const ORDER = [0, 1, 2, 3, 2, 1, 0];
export function sparkAt(t: number) {
  const K = KNUCKLE, long = [K.appear, K.turn, 6 * K.hop, K.snap, K.burst, K.back], m = sparkNow;
  let p = 0, at = 0; while (p < BACK && t >= at + long[p]) at += long[p++];
  m.part = p; m.x = clamp01((t - at) / (long[p] || 1e-3));
  if (p === ROLL) { const s = Math.min(5.999, m.x * 6), i = Math.floor(s); m.from = ORDER[i]; m.to = ORDER[i + 1]; m.x = s - i; } else m.from = m.to = 0;
  return m;
}

const moved = { at: v(0, 0, 0), rot: v(0, 0, 0), curl: [0, 0, 0, 0], spread: 0, thumb: 0 };
const still = () => { moved.at.set(0, 0, 0); moved.rot.set(0, 0, 0); moved.curl.fill(0); moved.spread = moved.thumb = 0; };
type Toward = (p: IdlePose, much: number) => void;
type Key = [at: number, pose: IdlePose | undefined];
/** Goes along the keys (undefined: whatever the hand would otherwise do), `w` of it showing. */
function along(keys: Key[], t: number, w: number, toward: Toward) {
  let i = 0; while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
  const [from, a] = keys[i], [to, b] = keys[i + 1], x = ease(t, from, to);
  if (a && b) { toward(a, w); toward(b, x * w); } else if (a) toward(a, (1 - x) * w); else if (b) toward(b, x * w);
}
const closer = (p: IdlePose): IdlePose => ({ ...p, at: p.at.clone().setZ(p.at.z + TWIRL.close) });
const shut: IdlePose = pose(v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), FIST);
/** Poses one hand for whichever is playing, and gives what its moving adds (camera space m, degrees, radians). `ready`: the spear's grip. */
export function idleHand(right: boolean, ready: IdlePose, toward: Toward) {
  if (SPEAR_IDLE.t >= 0) {
    const T = TWIRL, t = SPEAR_IDLE.t, w = SPEAR_IDLE.w, r = T.rev, total = twirlSeconds(), stop = T.form + twirlTurns() * r, give = T.form + Math.max(0, Math.round(T.spins)) * r, take = give + 0.5 * r, pass = T.left >= 0.5;
    still();
    if (right) {
      const keys: Key[] = pass
        ? [[0, undefined], [T.form * 0.55, T.pass], [T.form, ready], [T.form + 0.35 * r, T.spin], [stop - 0.5 * r, T.spin], [stop, T.pass], [stop + 0.3 * r, T.pass], [Math.min(total - 0.02, stop + 0.3 * r + 0.28), undefined], [total, undefined]]
        : [[0, undefined], [T.form, ready], [T.form + 0.35 * r, T.spin], [stop - 0.5 * r, T.spin], [stop, ready], [total - T.out, ready], [total, undefined]];
      // The twirl's own places are brought in toward the eye (the grip it begins and ends in stays).
      for (const k of keys) if (k[1] && k[1] !== ready) k[1] = closer(k[1]);
      along(keys, t, w, toward);
    } else if (pass) {
      /* The left holds it out to be taken, and again to take it back. */ const much = Math.max(during(t, 0, T.form * 0.45, T.form * 0.6, T.form), during(t, stop - 0.25 * r, stop, stop + 0.35 * r, stop + 0.6 * r)) * w; if (much > 0) toward(closer(T.catch), much);
    }
    const s = spearAt(t), a = s.angle, holds = right ? 1 - s.left : s.left, turning = s.wheel * holds * w, u = t - stop;
    // The wrist rolls with the wheel, and the fingers open and pass the shaft along.
    moved.rot.set(14 * Math.sin(a), 0, 16 * Math.cos(a)).multiplyScalar(turning * T.wrist);
    moved.at.set(0.014 * Math.cos(a), 0.016 * Math.sin(a), 0).multiplyScalar(turning * T.wrist);
    for (let i = 0; i < 4; i++) moved.curl[i] = 0.24 * Math.sin(a - i * 1.15) * turning * T.fingers;
    moved.thumb = 0.18 * Math.sin(a + 1.6) * turning * T.fingers; moved.spread = 0.08 * turning * T.fingers;
    // The stop: the hand is carried past, and snaps back.
    if (right && u > 0) { const k = Math.sin(u * 30) * Math.exp(-u / 0.08) * w; moved.at.y -= 0.022 * k; moved.at.z -= 0.03 * k; moved.rot.x -= 10 * k; for (let i = 0; i < 4; i++) moved.curl[i] += 0.14 * Math.exp(-u / 0.12) * w; }
    return moved;
  }
  if (SPARK_IDLE.t >= 0 && right) {
    const K = KNUCKLE, t = SPARK_IDLE.t, w = SPARK_IDLE.w, turned = K.appear + K.turn, rolled = turned + 6 * K.hop, shutAt = rolled + K.snap, total = knuckleSeconds();
    still(); shut.at.copy(K.open.at); shut.F.copy(K.open.F); shut.P.copy(K.open.P); shut.across = 0.6; shut.thumb = 0.9; shut.spread = -0.03;
    along([[0, undefined], [K.appear * 0.85, K.palm], [K.appear, K.palm], [K.appear + K.turn * 0.5, KNUCKLE_MID], [turned, K.roll], [rolled, K.roll], [rolled + K.snap * 0.6, shut], [shutAt, shut], [shutAt + K.burst * 0.25, K.open], [total - K.back, K.open], [total, undefined]], t, w, toward);
    const s = sparkAt(t);
    if (s.part === ROLL) {
      // The finger that has the spark dips as it lands, and the one it goes to lifts to meet it.
      moved.curl[s.from] += 0.3 * Math.sin(Math.PI * Math.min(1, s.x * 1.6)) * w;
      moved.curl[s.to] -= 0.34 * Math.sin(Math.PI * s.x) * w;
      moved.rot.z = 7 * (1.5 - (s.from + (s.to - s.from) * s.x)) * w;
    }
    if (s.part === BURST) { const k = Math.exp(-s.x * 5) * Math.sin(s.x * 24) * w; moved.at.z -= 0.02 * k; moved.at.y += 0.008 * k; }
    return moved;
  }
  return undefined;
}
/* For testing. */ (globalThis as any).NEON_IDLE = { SPEAR_IDLE, SPARK_IDLE, TWIRL, KNUCKLE };
