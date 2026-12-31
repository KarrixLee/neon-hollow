// Sakura Cards, the third spell (桜札): playing cards of our own design, black lacquer with a neon sakura crest and pink-gold foil.
// The card is pinched between the right hand's index and middle fingers; a tap flicks one, spinning, after what the eye is
// on; held, up to five fan out from the pinched corner and fly apart, each after its own target. Real petals peel off them
// and flutter down. Where one lands on a ghost it sticks for a moment, and then the air breaks into petals of light: out
// very fast, stopped almost dead, hanging in a slow vortex, and glitching out like a failing hologram. A blossom-shaped
// ring opens, streaks shoot out, a third of the petals are see-through spirit petals, and a kill raises a swirling column. Idle, the card is passed to the
// left hand, spun there and tossed back (CARD.flourish; the hands read CARD to pose themselves).
// Everything is made at the start and kept in the scene; sounds are made here with Web Audio.
import * as THREE from "three/webgpu";
import { abs, atan, attribute, exp, float, floor, fract, max, mix, normalLocal, positionLocal, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { rand } from "./effects.ts";
import { FX, HELD, INSPECT, SPELL, TARGETS, hit, impact, inWall, type Target } from "./fx.ts";
import type { Game, System } from "./game.ts";
import { PREVIEW, RIGHT, TINT } from "./hands.ts";
import { mixer, play } from "./sound.ts";
import { SLICES, WARP } from "../picture.ts";

type N = any;
const ME = 2; SPELL.count = Math.max(SPELL.count, 3);
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- what the hands and the tuning panel share

/** How the card sits in one pose: `offset` in metres along (the card's right, its long side, toward the eye), `rot` degrees
 *  of (tilt: top toward the eye, turn: about its long side, roll: about its face), and its size (1 as made). */
export type CardPlace = { offset: THREE.Vector3; rot: THREE.Vector3; size: number };
const place = (roll = 0): CardPlace => ({ offset: v3(), rot: v3(0, 0, roll), size: 1 });
/** The right hand's pose while it holds a card (fields as SPEAR_GRAB's), and how the card sits in it: `follow` how far it lies
 *  along the fingers (0: upright in the picture), `lift` how far its middle is past the fingertips, in card heights. */
export const CARD_GRAB = { ball: v3(0.72, 0.6, 0.02), at: v3(0.155, -0.165, -0.255), F: v3(-0.2, 0.95, -0.25), P: v3(-0.55, 0.05, -0.83), curl: [0.04, 0.02, 1.15, 1.2], spread: -0.05, thumb: 0.55, across: 0.3, rot: v3(), knead: 0, kneadSpeed: 1, pull: 0, pullSize: 0.25, follow: 0.34, lift: 0.35, card: { offset: v3(0.01, -0.018, 0.1), rot: v3(16, -38, -8), size: 0.58 } };
/** The card at each other moment: fanned (`angle` degrees between neighbours), and at the flourish's four keys. */
const pa = new THREE.Vector3(), ps = new THREE.Vector3(), pn = new THREE.Vector3();
/** The fan's pivot (CARD_FAN.pivot) from the palm and fingertips, in whatever space they are in; the eye says which way the palm faces. */
export function fanPivot(palm: THREE.Vector3, tips: THREE.Vector3[], eye: THREE.Vector3, out: THREE.Vector3) {
  pa.lerpVectors(tips[1], tips[2], 0.5).sub(palm).normalize(); ps.subVectors(tips[4], tips[1]); ps.addScaledVector(pa, -ps.dot(pa)).normalize(); pn.crossVectors(pa, ps); if (pn.dot(out.subVectors(eye, palm)) < 0) pn.negate();
  const k = CARD_FAN.pivot; return out.copy(palm).addScaledVector(pa, k.x).addScaledVector(ps, k.y).addScaledVector(pn, k.z);
}
export const CARD_FAN = { angle: 13, /* Where the fan turns about, in the hand: along the fingers, across toward the little finger, off the palm (m), from the palm; the thumb is free to press it there. */ pivot: v3(-0.008, -0.022, 0.002), /* Smaller, since the fan is held close. */ card: { offset: v3(0, 0, 0.03), rot: v3(0, 0, 0), size: 0.85 } };
export const CARD_KEYS = { toss: place(), catch: place(), twirl: place(), back: place(), throw: { offset: v3(0.098, 0, 0.072), rot: v3(-10, -28, -5), size: 1 }, /** The throws: cocked back in the flick's wind-up, set flat before the chest, and leaving at the end of the sweep. */ cock: { offset: v3(), rot: v3(32, 0, -24), size: 1 } as CardPlace, chest: place(), sweep: { offset: v3(), rot: v3(22, 0, 55), size: 1 } as CardPlace };
/** The two throws, as an anime has them, taken in turn: the flick (0: cocked by the cheek, whipped down across) and the chest
 *  sweep (1: the card set flat before the chest, slashed out to the side). `which` 0 takes them in turn, 1 only the flick, 2 only
 *  the sweep. The flick: seconds of wind-up (`tapWindup` for a tap), of the whip to the release, of the swing past it, of the hold
 *  there and of the way back; the sweep's the same with `sweep` before them. `overshoot` how far a swing runs past, `bounce` how
 *  much the way back does, `arc` and `sweepArc` the bow of the whip (m), `counter` the left hand's answer (m), `fanSweep` how much
 *  bigger a full fan's throw is. Then the card: m/s, the world's stop at the release (s), the eye's kick (degrees) and punch of
 *  its view (degrees), the warped air's strength and life (s), the streak's life (s), and the ripple at the hand. */
export const CARD_MOTION = { which: 0, windup: 0.085, tapWindup: 0.04, snap: 0.05, follow: 0.14, hold: 0.11, settle: 0.3, arc: 0.055, sweepSet: 0.15, sweepTapSet: 0.11, sweepSnap: 0.06, sweepFollow: 0.15, sweepHold: 0.13, sweepSettle: 0.3, sweepArc: 0.06, overshoot: 1, bounce: 1, counter: 0.035, fanSweep: 1.3, speed: 150, stop: 0.045, kick: 1.3, punch: 4.5, trail: 1, trailLife: 0.3, streakLife: 0.17, ripple: 1 };
/** The parts of one throw's time, for a tap or a fan. */
const beats = { windup: 0, snap: 0, follow: 0, hold: 0, settle: 0 };
function times(power: number, style: number) {
  const M = CARD_MOTION, much = Math.min(1, power * 3), [tap, full] = style ? [M.sweepTapSet, M.sweepSet] : [M.tapWindup, M.windup];
  beats.windup = tap + (full - tap) * much; beats.snap = style ? M.sweepSnap : M.snap; beats.follow = style ? M.sweepFollow : M.follow; beats.hold = style ? M.sweepHold : M.hold; beats.settle = style ? M.sweepSettle : M.settle;
  return beats;
}
/** Seconds from letting go to the card leaving the fingers. */
export const throwRelease = (power: number, style = 0) => { const T = times(power, style); return T.windup + T.snap; };
export const throwSeconds = (power: number, style = 0) => { const T = times(power, style); return T.windup + T.snap + T.follow + T.hold + T.settle; };
/** Past the end and back: 0 at 0, 1 at 1, as much over on the way as `k` says. */
const backOut = (x: number, k: number) => { const u = x - 1, s = 1.7 * k; return 1 + (s + 1) * u * u * u + s * u * u; };
const phase = { cock: 0, thrown: 0, follow: 0, arc: 0 };
/** How far the hand is, `s` seconds after letting go: toward the wind-up's pose, then the release's (the sweep's end), then the flick's follow-through (laid on in that order), and along the bow. */
export function throwPhase(s: number, power: number, style = 0) {
  const M = CARD_MOTION, T = times(power, style), windup = Math.max(1e-3, T.windup), release = T.windup + T.snap, big = 1 + (M.fanSweep - 1) * Math.min(1, power);
  phase.cock = phase.thrown = phase.follow = phase.arc = 0;
  if (s < 0) return phase;
  if (s < windup) { const u = 1 - s / windup; phase.cock = (1 - u * u * u) * big; }
  else if (s < release) { const x = (s - windup) / Math.max(1e-3, T.snap); phase.cock = big; phase.thrown = x * x; phase.arc = Math.sin(Math.PI * x) * big; }
  else if (s < release + T.follow + T.hold) {
    phase.thrown = 1;
    if (style) { /* The sweep runs on past its end and comes back to it. */ const u = (s - release) / Math.max(1e-3, T.follow * 0.5), out = Math.min(1, (s - release) / Math.max(1e-3, T.follow + T.hold)); phase.cock = big; phase.thrown = 1 + 0.17 * M.overshoot * big * u * Math.exp(1 - u) * (1 - out * out); }
    else phase.follow = s < release + T.follow ? backOut((s - release) / Math.max(1e-3, T.follow), M.overshoot) * big : big;
  } else { const r = 1 - backOut(Math.min(1, (s - release - T.follow - T.hold) / Math.max(1e-3, T.settle)), M.bounce * 0.8); phase.thrown = style ? r : Math.max(0, r); phase.follow = style ? 0 : r * big; }
  return phase;
}
/** The flourish: how long each part lasts (seconds: the right hand winds up, the card flies over, settles in the left, is twirled
 *  and spun, flies back, the hands settle), how high the tosses arc (m), how many turns the thumb twirl makes and how many turns a
 *  second the fingertip spin, and the least and most seconds between two. The rest is how the hands move (hands.ts's flourishMotion):
 *  `energy` all of it; `dip` how far a hand sinks before it throws, `reach` how far it flicks or reaches across, `lift` how high the
 *  left rises to meet the card, `give` how far a catch yields, `drift` how far the right comes to the middle to wait (all metres);
 *  `snap` the wrist's flick and `roll` its turning under the twirl (degrees); `walk` the fingers' walking (radians); `lag` seconds
 *  each finger trails the one before; `overshoot` how much a hand runs past and settles; `arcHand` the bow of its path (m). */
export const FLOURISH = { windup: 0.26, toss: 0.34, catch: 0.2, twirl: 1.45, back: 0.36, settle: 0.34, arc: 0.075, turns: 1, spin: 6, min: 5, max: 10, energy: 1, dip: 0.032, reach: 0.055, lift: 0.04, give: 0.028, drift: 0.032, snap: 30, roll: 32, walk: 0.3, lag: 0.028, overshoot: 1, arcHand: 0.018 };
const PARTS = ["windup", "toss", "catch", "twirl", "back", "settle"] as const;
export const flourishSeconds = () => PARTS.reduce((s, k) => s + FLOURISH[k], 0);
/** Where each part of the flourish begins, as a share of the whole. */
export function flourishMarks() {
  const all = flourishSeconds() || 1; let at = 0; const marks = { windup: 0, toss: 0, catch: 0, twirl: 0, back: 0, settle: 0, end: 1 };
  for (const k of PARTS) { marks[k] = at / all; at += FLOURISH[k]; }
  return marks;
}
/** What the hands need to know of the card, written here every frame. */
export const CARD = {
  /** 0: no flourish; else how far through it, 0 to 1 (its parts: flourishMarks). */
  flourish: 0,
  /** Which part of the flourish it is in ("" : none). */
  part: "" as "" | (typeof PARTS)[number],
  /** The card is in (or all but in) the left hand. */
  inLeft: false,
  /** How many cards are in the fan now: 0 (the spell is not held, or it was just thrown) to 5. */
  fan: 0,
  /** Seconds since the last throw, real time. */
  thrown: 9,
  /** A flourish was cut short: 1 falling to 0 while the card snaps back to the right hand. */
  snap: 0,
  /** For the tuning panel: show the flourish frozen at this point, 0 to 1 (-1: not). */
  scrub: -1,
  /** For the tuning panel: play one flourish now. */
  play: false,
  /** Which throw is under way or was last (0 the flick, 1 the chest sweep), and how many have been let go: they take turns. */
  style: 0, count: 0,
  /** For the tuning panel: show a throw this many seconds after letting go (-1: not), which one, of a tap (power 0) or a full fan (1), and whether it runs on and on. */
  moment: -1, momentStyle: 0, momentPower: 0, looping: false,
};
/** The left hand's fingertips in the world, thumb first: hands.ts fills them and sets `seen` (without them there is no flourish). */
export const CARD_LEFT = { tips: [0, 1, 2, 3, 4].map(() => v3()), seen: false };

/** The burst, as the tuning panel has it: how wide, how many petals (both times what is made here), how long they hang before
 *  they go (seconds), and how long each takes to glitch out (seconds). */
export const BURST = { size: 1, count: 1, hang: 1.5, glitch: 0.45 };
/** Card size, metres: a poker card, 1.3 times. */
const W = 0.082, H = 0.114, THICK = 0.0011;
/** A card's height (m), for the posing page. */
export const CARD_HIGH = H;
/** Metres a second, how far at most, how long a card sticks before it bursts. */
const RANGE = 70, STICK = 0.24, /** The pace at which the homing turns were set: they keep their shape at any speed. */ PACE = 40, /** Points kept of each card's path, and how far apart (m). */ PATH = 44, APART = 1.2;
const fanCount = (charge: number) => 1 + Math.floor(Math.min(1, charge) * 4 + 1e-6);
const smooth01 = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

// ---------------------------------------------------------------- the card's face, drawn once

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/** A sakura petal from the middle outward along -y, `l` long, notched at its end. */
function petalPath(c: CanvasRenderingContext2D, l: number) {
  c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(l * 0.22, -l * 0.18, l * 0.55, -l * 0.62, l * 0.24, -l); c.lineTo(0, -l * 0.84); c.lineTo(-l * 0.24, -l); c.bezierCurveTo(-l * 0.55, -l * 0.62, -l * 0.22, -l * 0.18, 0, 0); c.closePath();
}
function blossom(c: CanvasRenderingContext2D, x: number, y: number, l: number, turn: number, fill: string | CanvasGradient, line: string, width: number, hearts = true) {
  c.save(); c.translate(x, y); c.rotate(turn);
  for (let i = 0; i < 5; i++) { c.save(); c.rotate(i * TAU / 5); petalPath(c, l); c.fillStyle = fill; c.fill(); c.lineWidth = width; c.strokeStyle = line; c.stroke(); c.restore(); }
  if (hearts) for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + TAU / 20, r = l * (i % 2 ? 0.42 : 0.3); c.strokeStyle = "#ffd27a"; c.lineWidth = Math.max(1, l * 0.022); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); c.stroke(); c.fillStyle = "#ffe3a1"; c.beginPath(); c.arc(Math.cos(a) * r, Math.sin(a) * r, l * 0.045, 0, TAU); c.fill(); }
  c.restore();
}
/** The lacquer (`lit` false) or only what glows on it (true). */
function face(lit: boolean) {
  const CW = 320, CH = 446, canvas = document.createElement("canvas"); canvas.width = CW; canvas.height = CH; const c = canvas.getContext("2d")!;
  if (lit) { c.fillStyle = "#000"; c.fillRect(0, 0, CW, CH); } else { const g = c.createRadialGradient(CW / 2, CH / 2, 10, CW / 2, CH / 2, CH * 0.7); g.addColorStop(0, "#2a0a20"); g.addColorStop(1, "#08030a"); c.fillStyle = g; c.fillRect(0, 0, CW, CH); }
  const gold = c.createLinearGradient(0, 0, CW, CH); gold.addColorStop(0, "#ffd9a0"); gold.addColorStop(0.3, "#ff8fc2"); gold.addColorStop(0.55, "#fff0d8"); gold.addColorStop(0.8, "#ff6fae"); gold.addColorStop(1, "#ffcf8a");
  // Two borders of foil.
  c.strokeStyle = gold; c.lineWidth = 13; roundRect(c, 9, 9, CW - 18, CH - 18, 24); c.stroke(); c.lineWidth = 3; roundRect(c, 28, 28, CW - 56, CH - 56, 14); c.stroke();
  // Waves of thin lines behind the crest (only faintly lit).
  c.save(); roundRect(c, 31, 31, CW - 62, CH - 62, 12); c.clip(); c.strokeStyle = lit ? "#2a0716" : "#4a1736"; c.lineWidth = 1.6;
  for (let y = 40; y < CH; y += 26) for (let x = (y / 26) % 2 < 1 ? 30 : 56; x < CW; x += 52) for (let r = 8; r <= 26; r += 9) { c.beginPath(); c.arc(x, y, r, Math.PI, TAU); c.stroke(); }
  c.restore();
  // A dark seat for the crest, and two rings.
  const mx = CW / 2, my = CH / 2;
  c.fillStyle = lit ? "#000" : "#12050e"; c.beginPath(); c.arc(mx, my, 126, 0, TAU); c.fill();
  c.strokeStyle = "#ff4f9e"; c.lineWidth = 3; c.beginPath(); c.arc(mx, my, 126, 0, TAU); c.stroke(); c.strokeStyle = gold; c.lineWidth = 1.5; c.beginPath(); c.arc(mx, my, 116, 0, TAU); c.stroke();
  const pink = c.createRadialGradient(mx, my, 4, mx, my, 108); pink.addColorStop(0, "#fff2f8"); pink.addColorStop(0.35, "#ff86bd"); pink.addColorStop(1, lit ? "#b0165c" : "#e0287a");
  if (lit) { c.shadowColor = "#ff2f8a"; c.shadowBlur = 26; }
  blossom(c, mx, my, 106, 0, pink, "#ffd7ea", 4);
  c.shadowBlur = 0;
  // Small blossoms in two corners, and the name.
  blossom(c, 62, 64, 23, 0.3, "#ff6aae", "#ffc4de", 1.5, false); blossom(c, CW - 62, CH - 64, 23, Math.PI + 0.3, "#ff6aae", "#ffc4de", 1.5, false);
  c.fillStyle = "#ffe0b0"; c.font = "600 34px 'Yu Mincho', 'Hiragino Mincho ProN', serif"; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText("桜", CW - 62, 58); c.fillText("札", CW - 62, 96); c.save(); c.translate(62, CH - 76); c.rotate(Math.PI); c.fillText("桜", 0, -19); c.fillText("札", 0, 19); c.restore();
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** A slab with rounded corners, centred, facing z. */
function cardShape() {
  const s = new THREE.Shape(), r = W * 0.09, x = -W / 2, y = -H / 2;
  s.moveTo(x + r, y); s.lineTo(x + W - r, y); s.quadraticCurveTo(x + W, y, x + W, y + r); s.lineTo(x + W, y + H - r); s.quadraticCurveTo(x + W, y + H, x + W - r, y + H);
  s.lineTo(x + r, y + H); s.quadraticCurveTo(x, y + H, x, y + H - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return new THREE.ExtrudeGeometry(s, { depth: THICK, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -THICK / 2);
}
function cardMaterial(base: THREE.Texture, lit: THREE.Texture, depthTest: boolean, glow: N) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, fog: false, side: THREE.FrontSide });
  const p: N = positionLocal, n: N = normalLocal, t: N = time;
  const edge: N = step(abs(n.z), float(0.5));
  const at: N = vec2(p.x.div(W).mul(n.z.sign()).add(0.5), p.y.div(H).add(0.5));
  // Now and then a few blocks of the face jump sideways and light up: a faint glitch, not a line across.
  const cell: N = floor(at.mul(vec2(7, 13))), tick: N = floor(t.mul(11));
  const roll: N = fract(sin(cell.x.mul(127.1).add(cell.y.mul(311.7)).add(tick.mul(74.7))).mul(43758.5453));
  const glitch: N = step(0.975, roll);
  const where: N = vec2(at.x.add(glitch.mul(0.05)), at.y);
  const b: N = (texture(base, where) as N).rgb, e: N = (texture(lit, where) as N).rgb;
  // A band of foil light that crosses it on the slant.
  const sweep: N = fract(at.x.mul(0.55).add(at.y.mul(0.35)).sub(t.mul(0.42))), shine: N = exp(sweep.sub(0.5).mul(11).pow(2).negate());
  const breathe: N = sin(t.mul(3.2)).mul(0.12).add(1);
  const front: N = b.mul(0.55).add(e.mul(glow.mul(breathe))).add((vec3 as N)(1.0, 0.45, 0.62).mul(shine).mul(e.r.add(0.035)).mul(1.4)).add((vec3 as N)(1.4, 0.3, 0.75).mul(glitch.mul(0.35)));
  const rim: N = (vec3 as N)(1.6, 0.55, 0.62).mul(glow.mul(0.6).add(0.4)).add((vec3 as N)(1.5, 1.2, 0.9).mul(exp(fract(p.y.div(H).add(p.x.div(W)).sub(t.mul(0.9))).sub(0.5).mul(9).pow(2).negate())));
  m.colorNode = mix(front, rim, edge);
  return m;
}
/** One card as it is held, by itself (the posing page); `order` as the held ones', from 990. */
export function heldCard(order = 990) { return plain(new THREE.Mesh(cardShape(), cardMaterial(face(false), face(true), false, uniform(1.1) as N)), order); }

// ---------------------------------------------------------------- petals and light

/** One notched petal, a little cupped, its base at -y and its tip at +y; 1 long. */
function petalShape() {
  const right: [number, number][] = [[0.17, 0.1], [0.34, 0.3], [0.43, 0.54], [0.4, 0.78], [0.29, 0.95], [0.17, 1]];
  const ring: [number, number][] = [[0, 0], ...right, [0, 0.83], ...right.slice().reverse().map(([x, y]) => [-x, y] as [number, number])];
  const pos: number[] = [], uvs: number[] = [], index: number[] = [];
  const add = (x: number, y: number) => { pos.push(x, y - 0.5, x * x * 1.1 + (y - 0.5) ** 2 * 0.35); uvs.push(x + 0.5, y); };
  add(0, 0.48); for (const [x, y] of ring) add(x, y);
  for (let i = 0; i < ring.length; i++) index.push(0, 1 + i, 1 + (i + 1) % ring.length);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index); return g;
}
/** A mesh that three must not cut into meshlets on the spot, that is always drawn, and so is compiled before it is wanted. */
const plain = <T extends THREE.Mesh>(m: T, order: number) => { m.onBeforeRender = () => {}; m.frustumCulled = false; m.renderOrder = order; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; return m; };
// A petal at the end of its life is a hologram that fails: it flickers, jumps sideways in steps, tears into rows, splits into
// red and cyan copies, shrinks to scanline slivers and pops out. `g` (0 to 1) is how far into that it is. The shaders do the
// light of it; the steps and the stretching are done where its matrix is made (failing).
const hash = (x: N): N => fract(sin(x).mul(43758.5453));
/** A number that changes 24 times a second, different for every `seed`; `salt` gives more of them. */
const dice = (seed: N, salt: N | number): N => hash(floor((time as N).mul(24).add(seed.mul(13))).mod(61).mul(12.9898).add(seed.mul(78.233)).add((float as N)(salt).mul(4.137)));
/** 0 while flickered out. */
const flicker = (g: N, seed: N): N => step(g.mul(0.62), dice(seed, 1));
/** 1 on the rows of a sliver, of `rows` across `y`: all of them until it fails. */
const sliver = (g: N, seed: N, y: N, rows: number): N => step(fract(y.mul(rows).add(dice(seed, 2))), float(1).sub(g.mul(0.72)));
const HOLO_CYAN = (): N => (vec3 as N)(0.3, 1.5, 1.9);

/** The same, for a matrix: a jump sideways (in the petal's own sizes) and a stretch, in steps of a twenty-second. */
const failed = { jump: 0, x: 1, y: 1 };
const fr = (x: number) => x - Math.floor(x);
function failing(g: number, age: number, seed: number) {
  const t = Math.floor(age * 22 + seed * 7), one = fr(Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453), two = fr(Math.sin(t * 39.346 + seed * 11.135) * 24634.6345);
  failed.jump = Math.round((one - 0.5) * 6) * Math.min(1, 0.35 + g); failed.x = failed.y = 1;
  if (two < 0.2 + g * 0.3) { failed.x = 3; failed.y = 0.14; } else if (two < 0.3 + g * 0.45) { failed.x = 0.16; failed.y = 2.5; }
  return failed;
}
/** How far gone, for one that lives `life` and takes about `long` to fail. */
const failingAt = (age: number, life: number, long: number) => { const l = Math.min(long, life * 0.4); return l > 0 ? Math.min(1, Math.max(0, (age - life + l) / l)) : 0; };

/** Instances, each with four numbers of its own (`aData`: strength, how far into failing, seed, heat). */
function pool(geometry: THREE.BufferGeometry, most: number, material: (data: N) => { color: N; opacity: N }, order: number, additive = true) {
  const data = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute("aData", data);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false, side: THREE.DoubleSide, /* Added light is the same in any order: one draw, not back then front. */ forceSinglePass: additive });
  const { color, opacity } = material(attribute("aData", "vec4")); m.colorNode = color; m.opacityNode = opacity;
  const mesh = plain(new THREE.InstancedMesh(geometry, m, most), order); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < most; i++) mesh.setMatrixAt(i, zero);
  const array = data.array as Float32Array, live = new Uint8Array(most); let next = 0, used = false;
  return {
    mesh, most,
    /** The next slot (the oldest gives way). */
    take() { const i = next; next = (next + 1) % most; return i; },
    set(i: number, matrix: THREE.Matrix4, a: number, b = 0, c = 0, d = 0) { mesh.setMatrixAt(i, matrix); array[i * 4] = a; array[i * 4 + 1] = b; array[i * 4 + 2] = c; array[i * 4 + 3] = d; live[i] = 1; used = true; },
    hide(i: number) { if (!live[i]) return; live[i] = 0; array[i * 4] = 0; mesh.setMatrixAt(i, zero); used = true; },
    send() { if (!used) return; used = false; mesh.instanceMatrix.needsUpdate = true; data.needsUpdate = true; },
  };
}

// ---------------------------------------------------------------- sound

let ctx: AudioContext | undefined, out: GainNode | undefined, hiss: AudioBuffer | undefined;
/** Its own loudness into the game's shared effects (sound.ts), so that the volumes and the ceiling hold for the cards too. */
function audio(): AudioContext | undefined {
  const shared = mixer(); if (!shared) return undefined;
  if (ctx !== shared.ctx) {
    ctx = shared.ctx; out = ctx.createGain(); out.gain.value = 0.45; out.connect(shared.sfx);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}
function note(at: number, freq: number, peak: number, long: number, type: OscillatorType = "sine", to = freq) {
  const c = ctx!; const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq, at); if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, at + long);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + long); o.connect(g).connect(out!); o.start(at); o.stop(at + long + 0.02);
}
function air(at: number, from: number, to: number, peak: number, long: number, q = 1.4) {
  const c = ctx!; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = hiss!; f.type = "bandpass"; f.Q.value = q;
  f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + long); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + long * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, at + long);
  s.connect(f).connect(g).connect(out!); s.start(at, Math.random() * 0.5); s.stop(at + long + 0.02);
}
/** Far things are quieter. */ const near = (d: number) => 1 / (1 + d / 14);
/** Each new card of the fan: a soft bell, a step higher. */
function chime(n: number) { if (!audio()) return; const t = ctx!.currentTime, f = [784, 880, 1047, 1175, 1319][n - 1] ?? 1319; note(t, f, 0.16, 0.5); note(t + 0.005, f * 2.01, 0.06, 0.35); note(t, f * 3.02, 0.02, 0.2); air(t, 3000, 5000, 0.08, 0.06, 3); }
function fwip(power: number, count: number) { if (!audio()) return; const t = ctx!.currentTime; const card = turns++ % 2 ? "card-throw-2" : "card-throw-1"; /* The recording is the flick of paper; under it, the body of the throw. */ if (play(card, { gain: 0.55 + 0.2 * power })) { note(t, 210, 0.2 + 0.2 * power, 0.12, "triangle", 70); air(t + 0.03, 5200, 900, 0.25, 0.3, 2.5); return; } /* The blade's shk: very short, very high. */ air(t, 11000, 5500, 0.9, 0.045, 1.1); air(t + 0.012, 8000, 2400, 0.6, 0.07, 2); note(t, 2900, 0.09, 0.05, "square", 900); for (let i = 0; i < Math.min(3, count); i++) air(t + i * 0.025, 1800, 7500, 0.55 + 0.3 * power, 0.13); air(t + 0.03, 5200, 900, 0.3, 0.3, 2.5); note(t, 210, 0.2 + 0.2 * power, 0.12, "triangle", 70); }
function tick(distance: number) { if (!audio()) return; const t = ctx!.currentTime; air(t, 4200, 2500, 0.5 * near(distance), 0.05, 2); note(t, 1568, 0.09 * near(distance), 0.18); }
let turns = 0;
/** The burst: a sharp breath, then a slow scatter of high bells. */
function bloom(distance: number, power: number) {
  if (!audio()) return; const t = ctx!.currentTime + Math.min(0.15, distance / 340), k = near(distance);
  if (!play("card-burst", { gain: (0.45 + 0.3 * power) * (0.3 + 0.7 * k), delay: Math.min(0.15, distance / 340) })) air(t, 7000, 700, (0.5 + 0.4 * power) * k, 0.25, 0.8); note(t, 130, (0.3 + 0.4 * power) * k, 0.3, "sine", 40);
  [1047, 1319, 1568, 2093, 1760, 2637, 2349, 3136].forEach((f, i) => note(t + 0.04 + i * 0.085 + Math.random() * 0.03, f, (0.085 - i * 0.007) * k, 0.9));
}

// ---------------------------------------------------------------- the spell

type Petal = { on: boolean; p: THREE.Vector3; /** The throw of a burst, which drag stops dead. */ b: THREE.Vector3; v: THREE.Vector3; e: THREE.Euler; w: THREE.Vector3; age: number; life: number; size: number; phase: number };
/** A petal of light: of the cloud, of the opening blossom's ring, of the streak shot outward, or of a kill's rising column. */
const CLOUD = 0, RING = 1, STREAK = 2, COLUMN = 3;
type Bit = { on: boolean; kind: number; c: THREE.Vector3; /** Where it is from the middle of its burst. */ o: THREE.Vector3; b: THREE.Vector3; e: THREE.Euler; w: THREE.Vector3; /** How a ring's petal lies. */ q: THREE.Quaternion; age: number; life: number; size: number; seed: number; swirl: number; /** Seconds it takes to fail, and the street under it. */ fail: number; floor: number; /** See-through, as the hands are. */ spirit: boolean };
type Dust = { on: boolean; p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; seed: number };
type Flash = { on: boolean; p: THREE.Vector3; age: number; life: number; size: number; roll: number; most: number; delay: number; /** A soft flash, not a blossom. */ glow: boolean };
type Shot = {
  mesh: THREE.Mesh; state: "" | "fly" | "stuck"; p: THREE.Vector3; dir: THREE.Vector3; normal: THREE.Vector3; goal: THREE.Vector3; target?: Target; power: number;
  age: number; gone: number; spin: number; shed: number; broke: number; offset: THREE.Vector3; ground: boolean; lead: boolean; size: number;
  /** Where it has been: x, y, z and when (real seconds), a ring; `count` points written since it was thrown. */
  path: Float32Array; count: number;
};

export async function sakuraCards(town: Town): Promise<System> {
  const { scene, camera, net } = town;
  const floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  const eye = camera.position;

  // The cards: five in the hand (drawn over everything near, the fingers' light over them), sixteen to throw.
  const base = face(false), lit = face(true), shape = cardShape();
  const uHeld = uniform(1.1);
  const heldMaterial = cardMaterial(base, lit, false, uHeld as N), flyMaterial = cardMaterial(base, lit, true, float(2.4));
  const held = Array.from({ length: 5 }, (_, i) => { const m = plain(new THREE.Mesh(shape, heldMaterial), 990 + i); m.scale.setScalar(1e-4); scene.add(m); HELD.push(m); return m; });
  const shots: Shot[] = Array.from({ length: 16 }, () => {
    const mesh = plain(new THREE.Mesh(shape, flyMaterial), 996); mesh.scale.setScalar(1e-4); scene.add(mesh);
    return { mesh, state: "", p: v3(), dir: v3(0, 0, -1), normal: v3(0, 1, 0), goal: v3(), power: 0, age: 0, gone: 0, spin: 0, shed: 0, broke: 0, offset: v3(), ground: false, lead: false, size: 1, path: new Float32Array(PATH * 4), count: 0 };
  });

  const PETALS = 1100, BITS = 1600, DUST = 1800, FLASHES = 16, SLASHES = 18;
  // Real petals: soft pink, paler at the base, a fine vein of light down the middle. Failing, rows of them turn to cyan and red light.
  const petals = pool(petalShape(), PETALS, d => {
    const u: N = uv(), vein: N = exp(u.x.sub(0.5).mul(16).pow(2).negate()).mul(float(1).sub(u.y));
    const soft: N = mix((vec3 as N)(0.85, 0.45, 0.58), (vec3 as N)(0.9, 0.08, 0.32), smoothstep(0.1, 0.95, u.y)).mul(d.w.add(0.65)).add((vec3 as N)(0.3, 0.2, 0.25).mul(vein));
    const g: N = d.y, holo: N = mix(HOLO_CYAN(), (vec3 as N)(1.9, 0.15, 0.6), step(0.55, dice(d.z, floor(u.y.mul(7)))));
    return { color: mix(soft, holo, smoothstep(0.0, 0.3, g)), opacity: d.x.mul(flicker(g, d.z)).mul(sliver(g, d.z, u.y, 6)) };
  }, 993, false);
  // Digital petals: the same outline cut into pixels, with scanlines. The quad is half as big again as the petal, to have room
  // to tear. A third are spirit petals instead (d.w has 2 added), as the hands are: see-through, a rim of pale light going to
  // cyan at the edge, a faint core, a shimmer, and an afterglow that trails from the base.
  const bits = pool(new THREE.PlaneGeometry(1, 1), BITS, d => {
    const g: N = d.y, GRID = 7, u0: N = (uv() as N).sub(0.5).mul(1.5).add(0.5);
    const spirit: N = step(1.5, d.w), heat: N = d.w.sub(spirit.mul(2));
    // Rows torn sideways.
    const row: N = floor(u0.y.mul(8)), torn: N = step(dice(d.z, row), g.mul(0.75)).mul(dice(d.z, row.add(31)).sub(0.5)).mul(0.6);
    const u: N = vec2(u0.x.add(torn), u0.y);
    /** The petal's pixels at `at`. */
    const shape = (at: N): N => {
      const cell: N = floor(at.mul(GRID)), q: N = cell.add(0.5).div(GRID), inCell: N = fract(at.mul(GRID)), x: N = abs(q.x.sub(0.5)), y: N = q.y;
      const half: N = sin(y.mul(0.86).add(0.04).mul(Math.PI)).max(0).pow(0.8).mul(0.47).mul(smoothstep(-0.15, 0.55, y));
      const inside: N = step(x, half).mul(step(y, float(0.99).sub(max(float(0), float(0.2).sub(x))))).mul(step(0, y));
      const h: N = hash(cell.x.mul(12.9898).add(cell.y.mul(78.233)).add(d.z.mul(437.58)));
      return inside.mul(step(g.mul(0.45), h)).mul(step(0.09, inCell.x)).mul(step(0.09, inCell.y));
    };
    const split: N = vec2((step as N)(0.001, g).mul(g.mul(0.14).add(0.09)), 0), mid: N = shape(u), red: N = shape(u.add(split)), cyan: N = shape(u.sub(split));
    const h: N = hash(floor(u.x.mul(GRID)).mul(12.9898).add(floor(u.y.mul(GRID)).mul(78.233)).add(d.z.mul(437.58)));
    const flick: N = step(0.1, fract(sin(floor((time as N).mul(13)).add(d.z.mul(91.7))).mul(43758.5453))).mul(0.6).add(0.4);
    const scan: N = sin(u.y.mul(GRID * TAU * 0.5).sub((time as N).mul(9))).mul(0.18).add(0.86);
    const pinks: N = mix((vec3 as N)(1.0, 0.5, 0.72), (vec3 as N)(1.0, 0.06, 0.36), smoothstep(0.15, 0.85, u.y.add(h.mul(0.35)).sub(0.12))).mul(h.mul(0.7).add(0.85)).mul(heat.mul(1.8).add(1.25)).add((vec3 as N)(0.9, 0.8, 0.85).mul(heat.mul(heat)));
    // Failing, it flashes between pink, cyan and white.
    const turned: N = smoothstep(0.0, 0.45, g).mul(step(0.4, dice(d.z, 3)));
    const body: N = mix(pinks, mix(HOLO_CYAN(), (vec3 as N)(1.8, 1.9, 2.0), step(0.82, dice(d.z, 4))), turned);
    const copies: N = (vec3 as N)(1.7, 0.05, 0.3).mul(red.sub(mid).max(0)).add((vec3 as N)(0.05, 1.25, 1.8).mul(cyan.sub(mid).max(0)));
    // The spirit petal: smooth, not pixels.
    const sx: N = u.x.sub(0.5), sy: N = u.y, wide: N = sin(sy.mul(0.86).add(0.04).mul(Math.PI)).max(0).pow(0.8).mul(0.47).mul(smoothstep(-0.15, 0.55, sy));
    const edge: N = wide.sub(abs(sx)).min(float(0.99).sub(max(float(0), float(0.2).sub(abs(sx)))).sub(sy)).min(sy);
    const rim: N = float(1).sub(edge.div(0.2).clamp(0, 1)).pow(2.4).mul(smoothstep(-0.035, 0.015, edge)), core: N = exp(sx.mul(9).pow(2).add(sy.sub(0.42).mul(4.5).pow(2)).negate()).mul(0.4);
    const tail: N = sy.add(0.25).div(0.55).clamp(0, 1), trail: N = exp(sx.mul(float(13).sub(tail.mul(7))).pow(2).negate()).mul(tail.mul(tail)).mul(float(1).sub(smoothstep(0.18, 0.42, sy))).mul(0.55);
    const shimmer: N = sin((time as N).mul(8).add(d.z.mul(40)).add(sy.mul(15))).mul(0.22).add(0.88);
    const pale: N = mix((vec3 as N)(1.65, 0.95, 1.3), (vec3 as N)(0.4, 1.45, 1.85), smoothstep(0.3, 1.0, sy.add(abs(sx).mul(1.1)).add(sin((time as N).mul(2.3).add(d.z.mul(9))).mul(0.16))));
    const veil: N = smoothstep(-0.02, 0.04, edge);
    const ghost: N = pale.mul(rim).add((vec3 as N)(1.3, 0.35, 0.8).mul(core)).add((vec3 as N)(0.5, 0.65, 1.0).mul(trail)).add((vec3 as N)(1.0, 0.25, 0.55).mul(veil.mul(0.07))).mul(shimmer).mul(heat.add(1));
    const solid: N = body.mul(mid).add(copies).mul(scan).mul(flick), soft: N = mix(ghost, ghost.r.add(ghost.g).mul(0.5).mul(HOLO_CYAN()).mul(0.8), turned).add(copies.mul(g));
    const cover: N = mix(max(mid, max(red, cyan)), step(0.004, rim.add(core).add(trail).add(veil).add(max(red, cyan).mul(g))), spirit);
    return { color: mix(solid, soft, spirit), opacity: cover.mul(flicker(g, d.z)).mul(sliver(g, d.z, u.y, 5)).mul(d.x) };
  }, 1001);
  const dust = pool(new THREE.PlaneGeometry(1, 1), DUST, d => ({ color: mix(mix((vec3 as N)(1.6, 0.14, 0.62), (vec3 as N)(1.7, 1.1, 1.2), step(0.82, d.z)), HOLO_CYAN(), smoothstep(0.0, 0.3, d.y)), opacity: d.x.mul(flicker(d.y, d.z)) }), 1002);
  // A blossom of thin light that opens where a card bursts, and a white-pink point in its middle (d.w); or, with d.y, a soft
  // flash of light. It fails as the petals do (d.z).
  const flowers = pool(new THREE.PlaneGeometry(2, 2), FLASHES, d => {
    const g: N = d.z, at: N = (uv() as N).sub(0.5).mul(2), row: N = floor(at.y.mul(11)), seed: N = float(0.37);
    const q: N = vec2(at.x.add(step(dice(seed, row), g.mul(0.8)).mul(dice(seed, row.add(17)).sub(0.5)).mul(0.5)), at.y), r: N = q.length(), a: N = (atan as N)(q.y, q.x);
    const lobe: N = abs(sin(a.mul(2.5))).pow(0.55).mul(0.3).add(0.55).sub(exp(abs(fract(a.mul(5 / TAU).add(0.25)).sub(0.5)).mul(-14)).mul(0.1));
    const line: N = exp(r.sub(lobe).mul(34).pow(2).negate()), inner: N = exp(r.sub(lobe.mul(0.55)).mul(48).pow(2).negate()).mul(0.6), core: N = exp(r.mul(-11)).mul(d.w);
    const glyph: N = line.add(inner).add(core).mul(float(1).sub(d.y)), glow: N = exp(r.mul(r).mul(-6)).mul(float(1).sub(r).max(0)).mul(d.y);
    const lines: N = mix((vec3 as N)(1.5, 0.22, 0.65), HOLO_CYAN(), step(0.5, dice(seed, row.add(5))).mul(smoothstep(0.0, 0.4, g)));
    const color: N = mix(lines.mul(line.add(inner)).add((vec3 as N)(2.2, 1.5, 1.7).mul(core)), (vec3 as N)(2.2, 0.85, 1.45), d.y);
    return { color, opacity: glyph.add(glow).clamp(0, 1).mul(d.x).mul(flicker(g, seed)).mul(sliver(g, seed, at.y, 9)) };
  }, 1003);
  // Thin cuts of light: slashes across what was hit, and the streak behind a card in flight.
  const blade = (): N => { const u: N = uv(); return float(1).sub(abs(u.y.mul(2).sub(1))).max(0).pow(2.5); };
  const slashes = pool(new THREE.PlaneGeometry(1, 1), SLASHES, d => {
    const u: N = uv(), along: N = float(1).sub(abs(u.x.mul(2).sub(1))).max(0).pow(0.8);
    return { color: (vec3 as N)(2.0, 0.35, 0.9).add((vec3 as N)(1.2, 1.2, 1.2).mul(blade().pow(4))), opacity: blade().mul(along).mul(d.x) };
  }, 1004);
  // The line a card cuts: white in its middle, pink about it; and the disc its spin smears into.
  const streaks = pool(new THREE.PlaneGeometry(1, 1), 16 * PATH, d => ({ color: (vec3 as N)(2.2, 0.2, 0.85).add((vec3 as N)(1.6, 2.0, 1.7).mul(blade().pow(3))), opacity: blade().mul(d.x) }), 994);
  const whirls = pool(new THREE.PlaneGeometry(2, 2), 16, d => {
    const q: N = (uv() as N).sub(0.5).mul(2), r: N = q.length(), a: N = (atan as N)(q.y, q.x);
    const rim: N = exp(r.sub(0.82).mul(9).pow(2).negate()), swipe: N = fract(a.mul(2 / TAU).sub((time as N).mul(17))).pow(2.5), smear: N = smoothstep(0.95, 0.3, r).mul(0.18);
    return { color: (vec3 as N)(2.0, 0.45, 1.0).add((vec3 as N)(0.8, 1.2, 0.9).mul(swipe.mul(rim))), opacity: rim.mul(swipe.mul(0.85).add(0.15)).add(smear.mul(swipe)).mul(d.x) };
  }, 997);
  scene.add(petals.mesh, bits.mesh, dust.mesh, flowers.mesh, slashes.mesh, streaks.mesh, whirls.mesh);
  // There from the start, dark: a light that comes and goes would make every material of the city again.
  const light = new THREE.PointLight(new THREE.Color(1, 0.22, 0.55), 0, 18, 2); light.castShadow = false; scene.add(light); let glowing = 0;

  const petalList: Petal[] = Array.from({ length: PETALS }, () => ({ on: false, p: v3(), b: v3(), v: v3(), e: new THREE.Euler(), w: v3(), age: 0, life: 1, size: 0.02, phase: 0 }));
  const bitList: Bit[] = Array.from({ length: BITS }, () => ({ on: false, kind: CLOUD, c: v3(), o: v3(), b: v3(), e: new THREE.Euler(), w: v3(), q: new THREE.Quaternion(), age: 0, life: 1, size: 0.05, seed: 0, swirl: 0, fail: 0.4, floor: -1e9, spirit: false }));
  const dustList: Dust[] = Array.from({ length: DUST }, () => ({ on: false, p: v3(), v: v3(), age: 0, life: 1, size: 0.01, seed: 0 }));
  const flashList: Flash[] = Array.from({ length: FLASHES }, () => ({ on: false, p: v3(), age: 0, life: 1, size: 1, roll: 0, most: 1, delay: 0, glow: false }));
  const slashList: Flash[] = Array.from({ length: SLASHES }, () => ({ on: false, p: v3(), age: 0, life: 1, size: 1, roll: 0, most: 1, delay: 0, glow: false }));

  const matrix = new THREE.Matrix4(), basis = new THREE.Matrix4(), quat = new THREE.Quaternion(), spin = new THREE.Quaternion(), camQ = new THREE.Quaternion(), turnE = new THREE.Euler();
  const scale = v3(), a = v3(), b = v3(), c = v3(), d_ = v3(), q_ = v3(), mid = v3();
  const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1), camX = v3(), camY = v3();

  function petal(at: THREE.Vector3, size: number, life: number) {
    const p = petalList[petals.take()]; p.on = true; p.p.copy(at); p.b.set(0, 0, 0); p.v.set(0, 0, 0); p.age = 0; p.life = life; p.size = size; p.phase = rand(0, TAU);
    p.e.set(rand(0, TAU), rand(0, TAU), rand(0, TAU)); p.w.set(rand(-4, 4), rand(-3, 3), rand(-4, 4)); return p;
  }
  /** A puff of real petals: thrown fast, stopped at once, then fluttering down. */
  function puff(at: THREE.Vector3, n: number, speed: number, size = 0.035) {
    for (let i = 0; i < n; i++) { const p = petal(at, size * rand(0.7, 1.4), rand(1.6, 2.8)); p.b.set(rand(-1, 1), rand(-0.45, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.35, 1)); p.v.set(rand(-0.2, 0.2), rand(-0.1, 0.2), rand(-0.2, 0.2)); }
  }
  FX.petals = (at, n, speed, dir, size = 1) => { for (let i = 0; i < n; i++) { const p = petal(at, rand(0.018, 0.034) * size, rand(1.2, 2.2)); p.b.set(rand(-1, 1), rand(-0.3, 0.8), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); if (dir) p.b.addScaledVector(dir, speed); p.v.set(rand(-0.25, 0.25), rand(-0.1, 0.25), rand(-0.25, 0.25)); } };
  function speck(x: number, y: number, z: number, size: number, life: number) {
    const s = dustList[dust.take()]; s.on = true; s.p.set(x, y, z); s.v.set(rand(-0.12, 0.12), rand(-0.02, 0.22), rand(-0.12, 0.12)); s.age = 0; s.life = life; s.size = size; s.seed = Math.random(); return s;
  }
  function flower(at: THREE.Vector3, size: number, life: number, most: number) { const f = flashList[flowers.take()]; f.on = true; f.p.copy(at); f.age = 0; f.life = life; f.size = size; f.roll = rand(0, TAU); f.most = most; f.glow = false; return f; }
  function slash(at: THREE.Vector3, size: number, roll: number, delay: number) { const f = slashList[slashes.take()]; f.on = true; f.p.copy(at); f.age = 0; f.life = 0.3; f.size = size; f.roll = roll; f.most = 1; f.delay = delay; }

  // The burst into petals of light: out very fast, stopped hard, left to hang in a slow vortex, then failing one by one. Bursts
  // close together in time and place are one: the cards of a fan make one blossoming (and, if one of them kills, one column),
  // not five on top of each other.
  type Boom = { at: THREE.Vector3; t: number; kill: boolean };
  const booms: Boom[] = []; let livingBits = 0;
  function bit(kind: number, at: THREE.Vector3, floor_: number, life: number, size: number) {
    const p = bitList[bits.take()]; p.on = true; p.kind = kind; p.c.copy(at); p.o.set(0, 0, 0); p.b.set(0, 0, 0); p.age = 0; p.life = life; p.size = size; p.seed = Math.random(); p.floor = floor_;
    p.fail = BURST.glitch * rand(0.55, 1); p.swirl = rand(0.55, 1.15); p.spirit = kind !== STREAK && Math.random() < 0.33;
    p.e.set(rand(-0.8, 0.8), rand(-0.8, 0.8), rand(0, TAU)); p.w.set(rand(-1.6, 1.6), rand(-1.6, 1.6), rand(-1.2, 1.2));
    return p;
  }
  /** The petals that fly all ways, and their dust. */
  function cloud(at: THREE.Vector3, ground: number, n: number, power: number, reach: number) {
    for (let i = 0; i < n; i++) {
      const p = bit(CLOUD, at, ground, BURST.hang + rand(-0.05, 0.5), rand(0.1, 0.18) * (0.85 + 0.3 * power) * (i % 9 ? 1 : 1.6));
      // All ways, a little flattened; a few stragglers close in, the rest out to a shell. With drag 12 a speed of 12 goes a metre.
      p.b.set(rand(-1, 1), rand(-0.75, 0.9), rand(-1, 1)).normalize().multiplyScalar(rand(15, 27) * reach * (i % 5 ? 1 : rand(0.25, 0.6)) * (0.8 + 0.3 * power));
      p.o.copy(p.b).multiplyScalar(0.006);
    }
    for (let i = 0; i < n * 0.7; i++) { const s = speck(at.x, at.y, at.z, rand(0.006, 0.018), rand(0.5, 1.6)); s.v.set(rand(-1, 1), rand(-0.7, 1), rand(-1, 1)).normalize().multiplyScalar(rand(3, 18) * reach); }
  }
  /** A blossom opening: a flat disc of petals thrown out, its rim in five lobes, tipped so that it is seen. */
  function ring(at: THREE.Vector3, ground: number, n: number, radius: number, turn: number) {
    const normal = a.subVectors(eye, at).normalize(); normal.y += 0.9; normal.normalize();
    const u = b.crossVectors(Y, normal).normalize(), w = c.crossVectors(normal, u);
    for (let i = 0; i < n; i++) {
      const th = TAU * (i + rand(-0.2, 0.2)) / n, lobe = 0.68 + 0.32 * Math.abs(Math.cos(2.5 * th)) ** 0.6;
      const p = bit(RING, at, ground, BURST.hang * 0.6 + rand(0, 0.3), 0.19 * rand(0.85, 1.15));
      d_.copy(u).multiplyScalar(Math.cos(th + turn)).addScaledVector(w, Math.sin(th + turn));
      p.b.copy(d_).multiplyScalar(radius * lobe * 10); p.o.copy(d_).multiplyScalar(0.05); p.w.copy(d_);
      // Lying in the disc, its tip outward.
      q_.crossVectors(d_, normal); p.q.setFromRotationMatrix(basis.makeBasis(q_, d_, normal));
    }
  }
  /** A brief burst of long petals shot straight out. */
  function rays(at: THREE.Vector3, ground: number, n: number, reach: number) {
    for (let i = 0; i < n; i++) {
      const p = bit(STREAK, at, ground, rand(0.24, 0.45), rand(0.09, 0.14));
      p.b.set(rand(-1, 1), rand(-0.35, 0.8), rand(-1, 1)).normalize().multiplyScalar(rand(26, 46) * reach); p.fail = Math.min(p.fail, 0.16);
    }
  }
  /** A kill: three arms of petals winding up out of the street, fast and then hanging. */
  function column(at: THREE.Vector3, ground: number, n: number, reach: number) {
    a.set(at.x, ground, at.z);
    for (let i = 0; i < n; i++) {
      const h = (i + Math.random()) / n, p = bit(COLUMN, a, ground, BURST.hang + 0.6 + rand(0, 0.55), rand(0.13, 0.21) * (i % 8 ? 1 : 1.5));
      // o: how far out, how high, and the angle it starts at.
      p.o.set((0.4 + 0.65 * h * h + rand(-0.08, 0.08)) * reach, (0.1 + 5.8 * h + rand(-0.12, 0.12)) * reach, (i % 3) * TAU / 3 + h * 7.5 + rand(-0.22, 0.22));
      // It goes up after the snap, from the foot.
      p.age = -(0.18 + h * 0.4 + rand(0, 0.05));
    }
  }
  /** `big`: 1 where a card meets a target, less for one that only meets the street. `killed`: the target died of it. */
  function burst(at: THREE.Vector3, power: number, big: number, killed = false) {
    while (booms.length && real - booms[0].t > 2) booms.shift();
    let close_: Boom | undefined; for (const e of booms) if (real - e.t < 0.45 && e.at.distanceTo(at) < 2.5) close_ = e;
    // The more is in the air, the less each new one adds.
    const spare = Math.max(0.35, 1 - livingBits / BITS) / (1 + 0.25 * Math.max(0, booms.length - (close_ ? 1 : 0)));
    // (A kill that grows out of a burst just made adds less: that one's petals are still there.)
    const reach = BURST.size, many = BURST.count * Math.min(1, spare * 1.25) * (close_ ? 0.65 : 1), ground = floorAt(at.x, at.z) + 0.03;
    if (close_ && !(killed && !close_.kill)) { cloud(at, ground, Math.round(14 * many), power, reach); puff(at, 3, 12 * reach, 0.04); glowing = Math.max(glowing, 8 + 16 * power); return; }
    if (close_) close_.kill = true; else if (big >= 1) booms.push({ at: at.clone(), t: real, kill: killed });
    const full = big >= 1, out_ = reach * (killed ? 1.3 : 1);
    cloud(at, ground, Math.round((killed ? 240 + 130 * power : 130 + 110 * power) * big * many), power, out_);
    puff(at, Math.round((killed ? 50 + 30 * power : 22 + 22 * power) * big * many), 13 * out_, 0.045);
    light.position.copy(at); light.position.y += 0.4; glowing = Math.max(glowing, (12 + 26 * power) * (killed ? 1.8 : 1));
    if (!full) { flower(at, (0.6 + 0.9 * power) * reach, 0.55, 0.8); return; }
    const turn = rand(0, TAU);
    ring(at, ground, Math.round((killed ? 90 + 30 * power : 50 + 24 * power) * many), (killed ? 3.6 : 2.3) * reach * (0.8 + 0.2 * power), turn);
    if (killed) ring(at, ground, Math.round(46 * many), 2.1 * reach, turn + 0.63);
    rays(at, ground, Math.round((killed ? 46 : 24) * many), out_);
    if (killed) column(at, ground, Math.round((140 + 60 * power) * many), reach);
    // The flash, the glyph and its echo, and the cuts.
    flower(at, (1.3 + 0.9 * power) * (killed ? 1.6 : 1) * reach, 0.18, killed ? 1 : 0.85).glow = true;
    flower(at, (1.2 + 1.0 * power) * (killed ? 1.5 : 1) * reach, 0.7, 1); flower(at, (0.6 + 0.6 * power) * (killed ? 1.4 : 1) * reach, 1.15, 0.6);
    const roll = rand(0, TAU);
    for (let i = 0; i < 2 + Math.round(power * 2) + (killed ? 2 : 0); i++) slash(at, (1.8 + 1.8 * power * rand(0.7, 1.2)) * out_, roll + i * rand(0.7, 1.3), i * 0.045);
  }

  // ------------------------------------------------------------ aiming and throwing

  const fwd = v3();
  /** The targets to be had, the nearest to the line of sight first; `cone` widens what counts as near it. */
  function marks(cone: number): Target[] {
    camera.getWorldDirection(fwd); const found: { t: Target; s: number }[] = [];
    for (const t of TARGETS) { if (!t.alive) continue; a.subVectors(t.at, eye); const d = a.length(), along = a.dot(fwd); if (along < 0 || d > RANGE) continue; const off = a.addScaledVector(fwd, -along).length(), room = t.reach + d * cone; if (off > room) continue; found.push({ t, s: off / room + d * 0.01 }); }
    return found.sort((x, y) => x.s - y.s).map(f => f.t);
  }
  /** Where the view meets the ground, or as far as a card goes. */
  function ahead(out: THREE.Vector3) {
    camera.getWorldDirection(fwd);
    for (let s = 1.5; s < RANGE; s += 0.4) { out.copy(eye).addScaledVector(fwd, s); if (out.y <= floorAt(out.x, out.z)) return out; }
    return out.copy(eye).addScaledVector(fwd, RANGE);
  }
  function throwCards(power: number) {
    const n = fanCount(power), found = marks(n > 1 ? 0.45 : 0.09), goal = ahead(v3());
    camera.getWorldQuaternion(camQ); camX.set(1, 0, 0).applyQuaternion(camQ); camY.set(0, 1, 0).applyQuaternion(camQ); camera.getWorldDirection(fwd);
    // The middle of the fan first gets the nearest to the line of sight.
    const order = [...Array(n).keys()].sort((x, y) => Math.abs(x - (n - 1) / 2) - Math.abs(y - (n - 1) / 2));
    for (let i = 0; i < n; i++) {
      const s = shots.find(x => !x.state) ?? shots[0], side = i - (n - 1) / 2, rank = order.indexOf(i);
      s.state = "fly"; s.age = 0; s.gone = 0; s.power = power; s.spin = rand(0, TAU); s.shed = 0; s.broke = 2; s.ground = false; s.lead = rank === 0; s.count = 0;
      s.target = found.length ? found[rank % found.length] : undefined;
      // From where the fingers have it at this moment (the pose's CardPlace is already in that).
      const inHand = i < shownFan;
      s.p.copy(inHand ? held[i].position : FX.palm); s.size = inHand ? held[i].scale.x : 1;
      mark(s, s.p);
      s.goal.copy(s.target ? s.target.at : goal);
      // Spread: they leave wide of each other and curve in (or keep their spread, where there is nothing to curve to).
      if (!s.target) s.goal.addScaledVector(camX, side * 0.1 * Math.max(4, s.goal.distanceTo(s.p)));
      s.dir.subVectors(s.goal, s.p).normalize();
      // (The sweep flings it outward first.)
      if (s.target) s.dir.addScaledVector(camX, side * 0.26 + (CARD.style ? 0.24 : n === 1 ? 0.03 : 0)).addScaledVector(camY, (CARD.style ? 0.01 : 0.05) + 0.03 * Math.abs(side)).normalize();
      // Its flat: banked, so that the eye sees an ellipse of it and not a line.
      // The sweep's flies flat, spinning about the upright.
      if (CARD.style) s.normal.copy(Y).addScaledVector(fwd, -0.22).addScaledVector(camX, -side * 0.12).normalize();
      else s.normal.copy(Y).addScaledVector(fwd, -0.75).addScaledVector(camX, -side * 0.28 - 0.15).normalize();
    }
    fwip(power, n);
    // The release: the world holds its breath, the eye is jerked after the card, the air at the hand rings.
    const M = CARD_MOTION, hard = 0.7 + 0.6 * power;
    FX.stop = Math.max(FX.stop, M.stop * (0.7 + 0.5 * power)); FX.shake = Math.min(1, FX.shake + 0.16 + 0.14 * power); FX.busy = Math.max(FX.busy, 2);
    // Toward where the hand is going: the flick ends to the left, the sweep to the right.
    FX.kick.pitch = -M.kick * DEG * hard * (CARD.style ? 0.3 : 1); FX.kick.yaw = M.kick * DEG * hard * (CARD.style ? -1.2 : 0.8); FX.kick.age = 0;
    FX.punch.fov = M.punch * hard; FX.punch.age = 0;
    released.copy(shownFan ? held[0].position : FX.palm); rippleAge = 0; ripplePower = power;
  }

  // ------------------------------------------------------------ the path a card has cut, and the warped air along it

  function mark(s: Shot, at: THREE.Vector3) { const i = (s.count % PATH) * 4; s.path[i] = at.x; s.path[i + 1] = at.y; s.path[i + 2] = at.z; s.path[i + 3] = real; s.count++; }
  const released = v3(); let rippleAge = 9, ripplePower = 0;
  const e0 = v3(), e1 = v3(), e2 = v3(), seenAt = v3(), tail = v3(), middle = v3(), head = v3();
  /** Point `n` of a shot's path, counted from its throw. */
  const point = (s: Shot, n: number, out: THREE.Vector3) => out.fromArray(s.path, (n % PATH) * 4);
  /** Where in the picture (0 to 1, y down) a point of the world is, x widened to the picture's shape; `z` how far before the eye (m). A point behind is brought to just before it, along the line to `other`. */
  function onScreen(p: THREE.Vector3, other: THREE.Vector3, out: THREE.Vector3) {
    out.copy(p).applyMatrix4(camera.matrixWorldInverse);
    if (out.z > -0.15) { seenAt.copy(other).applyMatrix4(camera.matrixWorldInverse); if (seenAt.z > -0.15) return false; out.lerp(seenAt, (out.z + 0.15) / (out.z - seenAt.z)); }
    const far = -out.z; out.applyMatrix4(camera.projectionMatrix);
    out.set((out.x + 1) / 2 * camera.aspect, (1 - out.y) / 2, far); return true;
  }
  /* Once the eye is where this picture is taken from: the warped air's lines, and the ripple. */
  FX.frame.push(() => {
    const M = CARD_MOTION, life = Math.max(0.05, M.trailLife);
    camera.updateMatrixWorld();
    let used = 0;
    const wide = (far: number) => Math.min(0.055, Math.max(0.012, 0.045 / Math.sqrt(far)));
    const put = (from: THREE.Vector3, to: THREE.Vector3, k0: number, k1: number) => {
      if (used >= SLICES.length || k0 + k1 <= 0.01) return;
      if (!onScreen(from, to, e0) || !onScreen(to, from, e1)) return;
      SLICES[used].line.value.set(e0.x, e0.y, e1.x, e1.y); SLICES[used].look.value.set(k0, k1, wide(e0.z), wide(e1.z)); used++;
    };
    for (const s of shots) {
      if (!s.count) continue;
      const last = s.count - 1; if (real - s.path[(last % PATH) * 4 + 3] >= life) continue;
      let first = last; const oldest = Math.max(0, s.count - PATH);
      while (first > oldest && real - s.path[((first - 1) % PATH) * 4 + 3] < life) first--;
      if (first === last) { if (last === oldest) continue; first = last - 1; }
      const half = (first + last) >> 1;
      point(s, first, tail); point(s, half, middle); point(s, last, head);
      const k = (n: number) => M.trail * Math.max(0, 1 - (real - s.path[(n % PATH) * 4 + 3]) / life);
      put(head, middle, k(last), k(half)); if (half !== first) put(middle, tail, k(half), k(first) * 0.6);
    }
    for (let i = used; i < SLICES.length; i++) SLICES[i].look.value.set(0, 0, 0.01, 0.01);
    const x = rippleAge / 0.2;
    if (x < 1 && onScreen(released, released, e2)) { (WARP.shockAt.value as THREE.Vector2).set(e2.x / camera.aspect, e2.y); WARP.shockRadius.value = 0.02 + 0.22 * (1 - (1 - x) ** 2) * (1 + 0.4 * ripplePower); WARP.shock.value = M.ripple * (1 - x) ** 1.5; }
    else WARP.shock.value = 0;
  });

  /** The card meets a target (or the street): it sticks there, and bursts a moment later. */
  function stick(s: Shot, t: Target | undefined, at: THREE.Vector3) {
    s.state = "stuck"; s.age = 0; s.target = t; s.p.copy(at); if (t) s.offset.subVectors(at, t.at); s.ground = !t;
    tick(eye.distanceTo(at)); hit(eye, at, 0.08 + 0.1 * s.power, 0, 14); flower(at, 0.16 + 0.1 * s.power, 0.22, 0.9);
    for (let i = 0; i < 10; i++) { const k = speck(at.x, at.y, at.z, rand(0.006, 0.012), rand(0.2, 0.5)); k.v.set(rand(-1, 1), rand(-0.5, 1), rand(-1, 1)).multiplyScalar(3); }
  }
  /** The stuck card goes off. */
  function release(s: Shot) {
    const t = s.target, at = s.p, P = s.power; s.state = ""; s.mesh.scale.setScalar(1e-4);
    if (t) {
      const was = t.alive; if (was) t.struck(P, at.clone(), eye.clone());
      const killed = was && !t.alive;
      burst(at, P, 1, killed); bloom(eye.distanceTo(at), P); hit(eye, at, 0.18 + 0.3 * P + (killed ? 0.2 : 0), 0.02 + 0.03 * P + (killed ? 0.03 : 0), 16);
      if (P >= 0.99) { c.copy(at).project(camera); if (c.z < 1) impact(3, new THREE.Vector2((c.x + 1) / 2, (1 - c.y) / 2)); }
    } else {
      // In the ground, or at the end of its flight: it goes to petals where it is.
      puff(at, 12 + Math.round(10 * P), 6); burst(at, P * 0.4, 0.3); tick(eye.distanceTo(at));
    }
  }

  function fly(s: Shot, dt: number) {
    s.age += dt;
    if (s.state === "stuck") {
      if (s.target?.alive) s.p.copy(s.target.at).add(s.offset);
      if (s.age >= (s.ground ? 0.45 : STICK)) release(s);
      return;
    }
    const step_ = CARD_MOTION.speed * dt;
    if (s.target) { if (s.target.alive) s.goal.copy(s.target.at); else s.target = undefined; }
    const last = ((s.count - 1) % PATH) * 4; let apart = last >= 0 ? Math.hypot(s.p.x - s.path[last], s.p.y - s.path[last + 1], s.p.z - s.path[last + 2]) : 0;
    for (let done = 0; done < step_;) {
      const piece = Math.min(0.35, step_ - done); done += piece;
      // It turns toward what it is after, harder the farther it has flown, so that it cannot miss for ever: by the way gone, not the time, so the curve is one at any speed.
      a.subVectors(s.goal, s.p); const left = a.length(), flown = s.gone / PACE;
      if (s.target || flown < 0.1) s.dir.lerp(a.divideScalar(left || 1), 1 - Math.exp(-piece / PACE * (3 + flown * 55 + (left < 3 ? 25 : 0)))).normalize();
      b.copy(s.p); s.p.addScaledVector(s.dir, piece); s.gone += piece; apart += piece;
      if (apart >= APART) { apart = 0; mark(s, s.p); }
      // What it meets on the way: its own mark, or whoever is in the line.
      for (const t of TARGETS) {
        if (!t.alive) continue; const k = Math.max(0, Math.min(piece, c.subVectors(t.at, b).dot(s.dir))); c.copy(b).addScaledVector(s.dir, k);
        if (c.distanceTo(t.at) > (t === s.target ? Math.min(0.3, t.reach * 0.45) : t.reach * 0.6)) continue;
        mark(s, c); stick(s, t, c); return;
      }
      { const met = FX.boardLine?.(b, s.p, s.power); if (met) { s.p.copy(met); mark(s, s.p); stick(s, undefined, c.copy(met)); return; } }
      if (inWall(net, s.p)) { FX.wallAt?.(s.p.clone(), b, s.power); s.p.copy(b); mark(s, s.p); stick(s, undefined, c.copy(b)); return; }
      const ground = floorAt(s.p.x, s.p.z);
      if (s.p.y <= ground + 0.02) { s.p.y = ground + 0.03; mark(s, s.p); stick(s, undefined, c.copy(s.p)); FX.breakAt?.(s.p.clone(), 0.5, s.power); puff(s.p, 8, 5); return; }
      // Street things it cuts through, low down (the middle card of a fan answers for them all).
      if (s.lead && s.gone >= s.broke && s.p.y - ground < 2.2) { s.broke = s.gone + 1.3; FX.breakAt?.(s.p.clone(), 0.5, s.power); }
      // Petals peel off it as it goes.
      s.shed += piece;
      for (; s.shed > 0.22; s.shed -= 0.22) { d_.copy(s.p).addScaledVector(s.dir, -s.shed); const p = petal(d_, rand(0.022, 0.042), rand(1.1, 2.4)); p.v.set(rand(-0.5, 0.5), rand(-0.35, 0.5), rand(-0.5, 0.5)); p.b.copy(s.dir).multiplyScalar(rand(0.5, 3.5)); }
      if (Math.random() < piece * 1.5) speck(s.p.x, s.p.y, s.p.z, rand(0.004, 0.01), rand(0.3, 0.8));
    }
    if (dt > 0) mark(s, s.p);
    if (s.gone >= RANGE || s.age > 2.5) { stick(s, undefined, c.copy(s.p)); release(s); }
  }

  // ------------------------------------------------------------ the card in the hand

  const rightAt = v3(), rightUp = v3(), rightN = v3(), leftAt = v3(), leftUp = v3(), leftN = v3(), lastP = v3(), snapP = v3(), homeP = v3(), axis = v3(), holdP = v3();
  const cardQ = new THREE.Quaternion(), lastQ = new THREE.Quaternion(), snapQ = new THREE.Quaternion(), homeQ = new THREE.Quaternion(), leftQ = new THREE.Quaternion(), flatQ = new THREE.Quaternion(), holdQ = new THREE.Quaternion();
  /** The turn that stands a card with its long side along `up` and its face to `n`. */
  function stand(up: THREE.Vector3, n: THREE.Vector3, out: THREE.Quaternion) {
    a.copy(up).normalize(); b.copy(n).addScaledVector(a, -n.dot(a)).normalize(); c.crossVectors(a, b); return out.setFromRotationMatrix(basis.makeBasis(c, a, b));
  }
  /** Moves and turns a card as a pose's CardPlace says, `much` of the way (0 to 1). */
  function adjust(position: THREE.Vector3, turn: THREE.Quaternion, p: CardPlace, much: number) {
    if (much <= 0) return;
    position.addScaledVector(a.set(1, 0, 0).applyQuaternion(turn), p.offset.x * much).addScaledVector(a.set(0, 1, 0).applyQuaternion(turn), p.offset.y * much).addScaledVector(a.set(0, 0, 1).applyQuaternion(turn), p.offset.z * much);
    turn.multiply(spin.setFromEuler(turnE.set(p.rot.x * DEG * much, p.rot.y * DEG * much, -p.rot.z * DEG * much)));
  }
  /** Where the right hand pinches (the corner the fan turns about), and which way the card stands there. */
  const fanAt = new THREE.Vector3();
  function grip(pinch = 0) {
    /* One card is held between the index and middle fingers; a fan, as it opens, under the thumb that presses its corner (a little toward the index behind). */ fanPivot(FX.palm, FX.tips, eye, fanAt);
    rightAt.lerpVectors(FX.tips[1], FX.tips[2], 0.5).lerp(FX.palm, 0.08).lerp(fanAt, pinch);
    rightUp.copy(Y).applyQuaternion(camQ); /* One card leans with the fingers; a fan, as it opens, stands up. */ if (RIGHT.along.lengthSq() > 0.5) rightUp.lerp(RIGHT.along, CARD_GRAB.follow * (1 - pinch)).normalize();
    rightN.subVectors(eye, rightAt).normalize(); camX.set(1, 0, 0).applyQuaternion(camQ); rightN.addScaledVector(camX, -0.22).normalize();
    rightUp.addScaledVector(rightN, -rightUp.dot(rightN)).normalize();
  }

  let real = 0, before = performance.now(), since = 9, shownFan = 0, nextFlourish = rand(4, 7), flourishing = -1, shed = 0, tint = 0, popped = true, caught = false, sizeNow = 1;
  const spread = [0, 0, 0, 0, 0];
  const flatAt = v3(), along = v3(), flatN = v3(), sweptQ = new THREE.Quaternion();
  /** A throw let go and not yet out of the fingers: how far it was charged. */
  let pending: number | undefined;
  const pink = new THREE.Color(1, 0.22, 0.52), rose = new THREE.Color(1, 0.62, 0.78);

  /** The arc of a toss from one hand to the other, lying near flat and spinning. */
  function toss(card: THREE.Mesh, from: THREE.Vector3, fromQ: THREE.Quaternion, to: THREE.Vector3, toQ: THREE.Quaternion, x: number) {
    const s = smooth01(x), arc = Math.sin(Math.PI * x);
    card.position.lerpVectors(from, to, s).addScaledVector(c.copy(Y).applyQuaternion(camQ), arc * FLOURISH.arc);
    card.quaternion.slerpQuaternions(fromQ, toQ, s);
    card.quaternion.multiply(spin.setFromAxisAngle(X, -1.2 * arc)).multiply(spin.setFromAxisAngle(Z, TAU * 2 * s));
  }
  /** The card, somewhere in the flourish at `k` (0 to 1). */
  function flourish(card: THREE.Mesh, k: number, dt: number) {
    const L = CARD_LEFT.tips, m = flourishMarks();
    leftUp.copy(Y).applyQuaternion(camQ); leftN.subVectors(eye, L[1]).normalize();
    leftAt.copy(L[1]).addScaledVector(leftUp, H * 0.3); stand(leftUp, leftN, leftQ);
    homeP.copy(card.position); homeQ.copy(card.quaternion); holdP.copy(card.position); holdQ.copy(card.quaternion);
    let size = CARD_GRAB.card.size;
    if (k < m.toss) {
      // Wind-up in the right hand: toward the toss's pose.
      const x = smooth01(k / (m.toss || 1)); adjust(card.position, card.quaternion, CARD_KEYS.toss, x); size += (CARD_KEYS.toss.size - size) * x;
    } else if (k < m.catch) {
      const x = (k - m.toss) / (m.catch - m.toss || 1);
      adjust(homeP, homeQ, CARD_KEYS.toss, 1); adjust(leftAt, leftQ, CARD_KEYS.catch, 1); toss(card, homeP, homeQ, leftAt, leftQ, x);
      size = CARD_KEYS.toss.size + (CARD_KEYS.catch.size - CARD_KEYS.toss.size) * x; caught = false;
    } else if (k < m.twirl) {
      // Settling in the left hand.
      const x = smooth01((k - m.catch) / (m.twirl - m.catch || 1));
      card.position.copy(leftAt); card.quaternion.copy(leftQ); adjust(card.position, card.quaternion, CARD_KEYS.catch, 1);
      size = CARD_KEYS.catch.size;
      card.position.y -= Math.sin(Math.PI * x) * 0.006;
      if (!caught) { caught = true; if (CARD.scrub < 0) tick(0.4); }
    } else if (k < m.back) {
      // Round about the axis from thumb to middle finger, then flat on the index tip, spinning.
      const x = (k - m.twirl) / (m.back - m.twirl || 1), seconds = x * FLOURISH.twirl;
      const twirl = smooth01(x / 0.45), flat = smooth01((x - 0.4) / 0.15) * (1 - smooth01((x - 0.85) / 0.15)), tw = Math.sin(Math.PI * twirl);
      axis.subVectors(L[2], L[0]).normalize();
      card.quaternion.copy(leftQ).premultiply(spin.setFromAxisAngle(axis, TAU * FLOURISH.turns * twirl));
      card.position.copy(leftAt).lerp(mid.lerpVectors(L[0], L[2], 0.5).addScaledVector(leftUp, H * 0.25), tw);
      if (flat > 0) {
        flatQ.setFromUnitVectors(Z, c.copy(Y).applyQuaternion(camQ).addScaledVector(leftN, 0.45).normalize()).multiply(spin.setFromAxisAngle(Z, seconds * FLOURISH.spin * TAU));
        card.quaternion.slerp(flatQ, flat); card.position.lerp(mid.copy(L[1]).addScaledVector(leftUp, 0.012), flat);
        if (dt > 0 && Math.random() < dt * 22) { const p = petal(card.position, rand(0.008, 0.014), rand(0.6, 1.2)); p.v.set(rand(-0.15, 0.15), rand(-0.05, 0.15), rand(-0.15, 0.15)); }
      }
      // The catch's pose gives way to the twirl's, and that to the toss back.
      const into = smooth01(x / 0.12);
      adjust(card.position, card.quaternion, CARD_KEYS.catch, 1 - into); adjust(card.position, card.quaternion, CARD_KEYS.twirl, into);
      size = CARD_KEYS.catch.size + (CARD_KEYS.twirl.size - CARD_KEYS.catch.size) * into;
    } else if (k < m.settle) {
      const x = (k - m.back) / (m.settle - m.back || 1);
      adjust(leftAt, leftQ, CARD_KEYS.twirl, 1); adjust(homeP, homeQ, CARD_KEYS.back, 1);
      // It flies to the back pose, and eases from it into the hold as it settles.
      toss(card, leftAt, leftQ, homeP, homeQ, Math.min(1, x / 0.85));
      if (x > 0.85) { const e = smooth01((x - 0.85) / 0.15); card.position.lerp(holdP, e); card.quaternion.slerp(holdQ, e); }
      size = CARD_KEYS.twirl.size + (CARD_GRAB.card.size - CARD_KEYS.twirl.size) * x;
    }
    // Else it is back between the right fingers, and goes where they go.
    card.scale.setScalar(size);
  }

  /** Draws what is in the hand. `dt` is real time. */
  function hand(dt: number, charge: number, preview: boolean) {
    const mine = SPELL.current === ME && FX.tips[1].lengthSq() > 0;
    const scrubbed = CARD.moment >= 0, busy = charge > 0 || since < 0.8 || preview || scrubbed || pending !== undefined;
    // The flourish: now and then, when nothing else is asked of the hands.
    if (INSPECT.want && mine) CARD.play = true;
    if (CARD.play) { CARD.play = false; if (mine) { flourishing = 0; caught = false; } }
    if (!mine) { flourishing = -1; CARD.snap = 0; nextFlourish = rand(4, 7); }
    else if (CARD.scrub >= 0) flourishing = Math.min(0.9999, CARD.scrub);
    else if (busy) {
      if (flourishing >= 0) { flourishing = -1; CARD.snap = 1; snapP.copy(lastP); snapQ.copy(lastQ); }
      nextFlourish = Math.max(nextFlourish, rand(4, 8));
    } else if (flourishing < 0) { nextFlourish -= dt; if (nextFlourish <= 0 && CARD_LEFT.seen) { flourishing = 0; caught = false; nextFlourish = rand(FLOURISH.min, Math.max(FLOURISH.min, FLOURISH.max)); } }
    else {
      // The card clicks into the right hand as it is caught; the hands settle after it.
      const m = flourishMarks(), caughtBack = m.back + (m.settle - m.back) * 0.85, was = flourishing; flourishing += dt / flourishSeconds();
      if (was < caughtBack && flourishing >= caughtBack) tick(0.4); if (flourishing >= 1) flourishing = -1;
    }
    const k = flourishing, m = flourishMarks();
    CARD.flourish = Math.max(0, k); CARD.part = k < 0 ? "" : k < m.toss ? "windup" : k < m.catch ? "toss" : k < m.twirl ? "catch" : k < m.back ? "twirl" : k < m.settle ? "back" : "settle";
    CARD.inLeft = k >= m.toss + (m.catch - m.toss) * 0.7 && k < m.back + (m.settle - m.back) * 0.3;
    CARD.snap = Math.max(0, CARD.snap - dt / 0.12);

    // Let go: the cards stay between the fingers through the wind-up and the whip; then the hand is empty, and a new card is drawn out of petals.
    const style = scrubbed ? CARD.momentStyle : CARD.style, power = scrubbed ? CARD.momentPower : pending ?? 0, release = throwRelease(power, style), winding = scrubbed ? CARD.moment <= release + 1e-4 : pending !== undefined;
    const drawAt = throwRelease(0, style) + times(0, style).follow + times(0, style).hold, gone = scrubbed ? !winding && CARD.moment < drawAt : !winding && since < drawAt;
    const n = !mine || gone ? 0 : winding ? fanCount(power) : charge > 0 ? fanCount(charge) : 1;
    CARD.fan = n;
    if (charge > 0 && !preview && (n > shownFan || shownFan === 0) && n > 0) { chime(n); if (n === 2) play("card-fan", { gain: 0.5 }); FX.shake = Math.min(1, FX.shake + 0.03); }
    if (!n) { for (const h of held) h.scale.setScalar(1e-4); shownFan = 0; popped = false; return; }
    /* A fan in a throw stays in its pinch until it leaves. */ grip(winding ? Math.min(1, power * 1.4) : charge > 0 ? Math.min(1, charge * 1.4) : 0);
    if (n > shownFan && shownFan > 0) for (let i = shownFan; i < n; i++) { spread[i] = spread[i - 1]; flower(held[i - 1].position, 0.07, 0.25, 0.7); }
    shownFan = n;
    const drawn = winding || scrubbed ? 1 : Math.min(1, (since - drawAt) / 0.14); sizeNow = drawn < 1 ? 0.3 + 0.7 * (1 - (1 - drawn) ** 3) : 1;
    if (!popped && drawn > 0) { popped = true; if (since < 1) for (let i = 0; i < 6; i++) { const s = speck(rightAt.x + rand(-0.02, 0.02), rightAt.y + rand(0, 0.06), rightAt.z + rand(-0.02, 0.02), rand(0.002, 0.005), rand(0.2, 0.45)); s.v.multiplyScalar(0.6); } }

    // The fan opens card by card about the pinched corner.
    const fanness = winding ? Math.min(1, power * 1.4) : charge > 0 ? Math.min(1, charge * 1.4) : 0, grab = CARD_GRAB.card, fan = CARD_FAN.card;
    // In a throw: how much of the card is as the wind-up has it, and as it is when it leaves; the sweep's lies flat along the fingers.
    const throwing = winding ? throwPhase(scrubbed ? CARD.moment : since, power, style) : undefined, going = Math.max(0, Math.min(1, throwing?.thrown ?? 0)), cocked = Math.min(1, throwing?.cock ?? 0) * (1 - going);
    const flat = style && winding ? Math.min(1, cocked + going) : 0;
    for (let i = 0; i < 5; i++) {
      const h = held[i];
      if (i >= n) { h.scale.setScalar(1e-4); spread[i] = 0; continue; }
      const want = (i - (n - 1) / 2) * CARD_FAN.angle * DEG; spread[i] += (want - spread[i]) * (1 - Math.exp(-dt * 16));
      d_.copy(rightUp).applyAxisAngle(rightN, -spread[i]); stand(d_, rightN, h.quaternion);
      h.position.copy(rightAt).addScaledVector(d_, H * CARD_GRAB.lift).addScaledVector(rightN, i * 0.0016);
      adjust(h.position, h.quaternion, grab, 1 - fanness); adjust(h.position, h.quaternion, fan, fanness);
      if (flat > 0) {
        along.copy(RIGHT.along); flatN.copy(Y).applyQuaternion(camQ).addScaledVector(rightN, 0.55).normalize(); flatN.addScaledVector(along, -flatN.dot(along)).normalize(); along.applyAxisAngle(flatN, -spread[i]);
        stand(along, flatN, sweptQ); flatAt.copy(rightAt).addScaledVector(along, H * 0.3).addScaledVector(flatN, i * 0.0016);
        adjust(flatAt, sweptQ, grab, (1 - fanness) * (1 - flat)); h.position.lerp(flatAt, flat); h.quaternion.slerp(sweptQ, flat);
      }
      const keyA = style ? CARD_KEYS.chest : CARD_KEYS.cock, keyB = style ? CARD_KEYS.sweep : CARD_KEYS.throw;
      adjust(h.position, h.quaternion, keyA, cocked); adjust(h.position, h.quaternion, keyB, going);
      h.scale.setScalar((grab.size + (fan.size - grab.size) * fanness) * (1 + (keyA.size - 1) * cocked) * sizeNow);
      if (charge >= 1) { h.position.x += Math.sin(real * 47 + i * 2) * 0.0005; h.position.y += Math.sin(real * 53 + i) * 0.0005; }
    }

    const first = held[0];
    if (flourishing >= 0 && CARD_LEFT.seen) flourish(first, flourishing, CARD.scrub >= 0 ? 0 : dt);
    else if (CARD.snap > 0) { const s = CARD.snap * CARD.snap; first.position.lerp(snapP, s); first.quaternion.slerp(snapQ, s); }
    lastP.copy(first.position); lastQ.copy(first.quaternion);

    // Petals drift off it now and then, more while it gathers.
    shed += dt * (1.6 + 14 * charge);
    for (; shed >= 1; shed--) {
      const h = held[Math.floor(Math.random() * n)];
      d_.set(rand(-W, W) * 0.5, rand(-0.2, 0.55) * H, 0).applyQuaternion(h.quaternion).add(h.position);
      const p = petal(d_, rand(0.006, 0.012), rand(0.9, 1.8)); p.v.set(rand(-0.06, 0.09), rand(-0.05, 0.1), rand(-0.08, 0.05));
    }
  }

  FX.casts.push(power => {
    if (SPELL.current !== ME) return;
    if (pending !== undefined) throwCards(pending);
    // The two throws take turns.
    CARD.style = CARD_MOTION.which ? (CARD_MOTION.which === 2 ? 1 : 0) : CARD.count++ % 2;
    pending = power; since = 0; CARD.thrown = 0; flourishing = -1; CARD.flourish = 0; CARD.part = ""; CARD.inLeft = false; FX.busy = Math.max(FX.busy, 2);
  });

  /* For testing. */ (globalThis as any).NEON_CARDS = { CARD, CARD_MOTION, CARD_GRAB, CARD_FAN, CARD_KEYS, CARD_LEFT, FLOURISH, shots, petals: petalList, bits: bitList, burst: (x: number, y: number, z: number, p = 1, killed = false) => burst(v3(x, y, z), p, 1, killed),
    /** For the tuning panel: a burst (or a kill's) a few metres ahead. */
    preview: (killed: boolean) => { camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); const at = v3().copy(eye).addScaledVector(fwd, 7); at.y = floorAt(at.x, at.z) + 1.05; booms.length = 0; burst(at, 1, 1, killed); bloom(7, 1); } };

  return {
    /* The update that follows hides every instance whose state is off. */
    clear() {
      pending = undefined; since = 9; rippleAge = 9; glowing = 0; light.intensity = 0; tint = 0; booms.length = 0; flourishing = -1; nextFlourish = rand(4, 7); shownFan = 0; popped = true;
      for (const s of shots) { s.state = ""; s.count = 0; s.mesh.scale.setScalar(1e-4); }
      for (const list of [petalList, bitList, dustList, flashList, slashList]) for (const x of list) x.on = false;
      Object.assign(CARD, { play: false, snap: 0, flourish: 0, part: "", inLeft: false, thrown: 9, scrub: -1, moment: -1, looping: false });
    },
    update(dt: number, g: Game) {
      // Real time for what is in the hand; `dt` is the world's.
      const now = performance.now(), passed = Math.min(0.1, (now - before) / 1000) * FX.speed; before = now;
      const rd = g.paused && !PREVIEW.state && CARD.scrub < 0 ? 0 : passed; real += rd; since += rd; CARD.thrown = since;
      camera.updateMatrixWorld(); camera.getWorldQuaternion(camQ);
      const preview = PREVIEW.state === "charge" && SPELL.current === ME;
      const charge = SPELL.current !== ME ? 0 : preview ? 1 : FX.charge;
      // The hands take the spell's colour while it gathers, and a touch of it while it is held. (Another spell's own colour, fading out, gives way.)
      const want = SPELL.current !== ME ? 0 : charge > 0 ? 0.55 + 0.4 * charge : 0.35;
      tint += (want - tint) * (1 - Math.exp(-passed * 9));
      if (tint > 0.01 && (SPELL.current === ME || TINT.amount < tint)) { TINT.amount = tint; TINT.a.copy(pink).multiplyScalar(0.8); TINT.b.copy(rose); }
      uHeld.value = 1.05 + 0.7 * charge + (charge >= 1 ? 0.2 * Math.sin(real * 14) : 0);

      rippleAge += rd;
      hand(rd, charge, preview);
      // The peak of the whip: it leaves the fingers.
      if (pending !== undefined && since >= throwRelease(pending, CARD.style)) { throwCards(pending); pending = undefined; for (const h of held) h.scale.setScalar(1e-4); shownFan = 0; popped = false; }
      for (const s of shots) if (s.state && dt > 0) fly(s, dt);
      // With the world stopped for tuning, a burst shown from the panel still moves.
      if (g.paused && PREVIEW.state) dt = passed;
      camX.set(1, 0, 0).applyQuaternion(camQ);

      // Cards in flight: a blur of spin, and the line each has cut, which outlives it a moment.
      const linger = Math.max(0.02, CARD_MOTION.streakLife);
      for (let i = 0; i < shots.length; i++) {
        const s = shots[i];
        for (let j = 0; j < PATH; j++) {
          const slot = i * PATH + j, n = s.count - 1 - j;
          if (n < 1 || j >= PATH - 1) { streaks.hide(slot); continue; }
          const k = 1 - (real - s.path[(n % PATH) * 4 + 3]) / linger;
          if (k <= 0) { streaks.hide(slot); continue; }
          point(s, n, d_); point(s, n - 1, q_); b.subVectors(d_, q_); const long = b.length();
          if (long < 0.02) { streaks.hide(slot); continue; }
          mid.copy(d_).add(q_).multiplyScalar(0.5); a.subVectors(eye, mid); const far = a.length(); c.crossVectors(b, a).normalize(); a.crossVectors(b, c).normalize();
          matrix.makeBasis(b.multiplyScalar(1.03), c.multiplyScalar(Math.min(0.11, 0.006 + far * 0.008) * (0.3 + 0.7 * k) * (1 + 0.4 * s.power)), a).setPosition(mid);
          streaks.set(slot, matrix, Math.min(1, k * 1.5));
        }
        if (!s.state) { whirls.hide(i); continue; }
        s.mesh.position.copy(s.p);
        if (s.state === "fly") {
          s.spin += dt * 170; s.mesh.quaternion.setFromUnitVectors(Z, s.normal).multiply(spin.setFromAxisAngle(Z, s.spin)); const size = Math.min(2.1, s.size + s.gone * 0.2); s.mesh.scale.setScalar(size);
          whirls.set(i, matrix.compose(s.p, quat.setFromUnitVectors(Z, s.normal), scale.setScalar(H * 0.66 * size)), Math.min(0.9, s.gone * 0.5));
        } else {
          // Stuck: stood edge-first in what it hit, trembling, brighter.
          stand(Y, d_.subVectors(eye, s.p).normalize(), s.mesh.quaternion);
          s.mesh.quaternion.multiply(spin.setFromAxisAngle(Z, 0.6 + Math.sin(s.age * 90) * 0.12 * Math.max(0, 1 - s.age * 5))).multiply(spin.setFromAxisAngle(Y, 0.5));
          s.mesh.scale.setScalar(1.5);
          whirls.hide(i);
        }
      }

      // Real petals.
      for (let i = 0; i < PETALS; i++) {
        const p = petalList[i];
        if (p.on) { p.age += dt; if (p.age >= p.life) p.on = false; }
        if (!p.on) { petals.hide(i); continue; }
        // The throw dies away fast; what is left falls slowly, swaying.
        const k = Math.exp(-11 * dt); p.p.addScaledVector(p.b, (1 - k) / 11); p.b.multiplyScalar(k);
        p.v.x *= Math.exp(-dt * 1.4); p.v.z *= Math.exp(-dt * 1.4); p.v.y += (-0.34 - p.v.y) * (1 - Math.exp(-dt * 1.8));
        const sway = Math.sin(p.age * 3.4 + p.phase) * 0.22;
        p.p.addScaledVector(p.v, dt); p.p.x += Math.cos(p.phase) * sway * dt; p.p.z += Math.sin(p.phase) * sway * dt;
        const ground = floorAt(p.p.x, p.p.z) + 0.012;
        if (p.p.y < ground) { p.p.y = ground; p.v.set(0, 0, 0); p.e.x = -Math.PI / 2; } else { p.e.x += p.w.x * dt * 0.7; p.e.y += p.w.y * dt * 0.7; p.e.z += p.w.z * dt * 0.7; }
        const fade = Math.min(1, p.p.distanceTo(eye) / 0.22), gone = failingAt(p.age, p.life, BURST.glitch * (0.6 + 0.4 * fr(p.phase)));
        scale.setScalar(p.size); quat.setFromEuler(p.e); a.copy(p.p);
        if (gone > 0) { const f = failing(gone, p.age, fr(p.phase)); a.addScaledVector(camX, f.jump * p.size * 0.6); scale.x *= f.x; scale.y *= f.y; if (f.x !== 1) quat.copy(camQ); }
        petals.set(i, matrix.compose(a, quat, scale), 0.95 * fade, gone, fr(p.phase), Math.max(0, 0.6 - p.age * 0.5));
      }
      // Petals of light.
      let living = 0;
      for (let i = 0; i < BITS; i++) {
        const p = bitList[i];
        if (p.on) { p.age += dt; if (p.age >= p.life) p.on = false; }
        if (!p.on) { bits.hide(i); continue; }
        living++;
        if (p.age < 0) { bits.hide(i); continue; }
        const x = p.age / p.life;
        let sx = p.size, sy = p.size;
        if (p.kind === COLUMN) {
          const up = 1 - Math.exp(-p.age * 5.5), th = p.o.z + p.age * 1.1 + 3.2 * (1 - Math.exp(-p.age * 4)), r = p.o.x * (0.3 + 0.7 * up) + 0.06 * p.age;
          a.set(p.c.x + Math.cos(th) * r, p.c.y + p.o.y * up + 0.14 * p.age, p.c.z + Math.sin(th) * r);
          const tumble = dt * (1.5 + 7 * Math.exp(-p.age * 7)); p.e.x += p.w.x * tumble; p.e.y += p.w.y * tumble; p.e.z += p.w.z * tumble;
          quat.setFromEuler(p.e).premultiply(camQ); sy *= 1 + 2.2 * Math.exp(-p.age * 11);
        } else {
          // Snap: the throw, under hard drag.
          const drag = p.kind === RING ? 10 : p.kind === STREAK ? 7 : 12, k = Math.exp(-drag * dt); p.o.addScaledVector(p.b, (1 - k) / drag); p.b.multiplyScalar(k);
          const hang = smooth01((p.age - 0.08) / 0.5), fast = p.b.length();
          if (p.kind === CLOUD) {
            // Hang: a slow turn about the upright, a slow fall and a sway.
            const turn = p.swirl * hang * dt * (1.5 - x), cos = Math.cos(turn), sin_ = Math.sin(turn), ox = p.o.x, oz = p.o.z;
            const widen = 1 + 0.09 * hang * dt; p.o.x = (ox * cos - oz * sin_) * widen; p.o.z = (ox * sin_ + oz * cos) * widen;
            p.o.y -= hang * dt * (0.08 + 0.22 * smooth01(x * 2 - 0.6));
          } else if (p.kind === RING) p.o.addScaledVector(p.w, 0.3 * hang * dt);
          a.copy(p.c).add(p.o);
          if (p.kind === CLOUD) { a.x += Math.sin(p.age * 2.6 + p.seed * TAU) * 0.035 * hang; a.y += Math.sin(p.age * 3.3 + p.seed * 17) * 0.02 * hang; }
          // Drawn out along the throw while it is fast.
          if (p.kind === STREAK) { b.copy(p.b).divideScalar(fast || 1); quat.setFromUnitVectors(Y, b); sx *= 0.45; sy *= 1 + fast * 0.55; }
          else if (fast > (p.kind === RING ? 6 : 2)) { b.copy(p.b).divideScalar(fast); quat.setFromUnitVectors(Y, b); sx *= 0.65; sy *= 1 + Math.min(3.5, fast * 0.3); }
          else if (p.kind === RING) quat.copy(p.q);
          else { const tumble = dt * (1 + 7 * Math.exp(-p.age * 9)); p.e.x += p.w.x * tumble; p.e.y += p.w.y * tumble; p.e.z += p.w.z * tumble; quat.setFromEuler(p.e).premultiply(camQ); }
        }
        if (p.spirit) {
          // A spirit petal is bigger, and once it has slowed it does not tumble: it sways, its afterglow behind it.
          sx *= 1.45; sy *= 1.45;
          if (p.kind !== RING && p.age > 0.22) quat.copy(camQ).multiply(spin.setFromAxisAngle(Z, (p.kind === CLOUD ? Math.PI : 0) + Math.sin(p.age * 2.2 + p.seed * 9) * 0.6));
        }
        if (a.y < p.floor) a.y = p.floor + p.seed * 0.06;
        // Failing: upright to the screen, jumping and stretching.
        const gone = failingAt(p.age, p.life, p.fail);
        if (gone > 0) {
          const f = failing(gone, p.age, p.seed), wide = p.spirit ? 1.45 : 1; quat.copy(camQ); a.addScaledVector(camX, f.jump * p.size * 0.85); sx = p.size * f.x * wide; sy = p.size * f.y * wide;
          // Now and then a pixel is left behind.
          if (dt > 0 && Math.random() < dt * 3) speck(a.x + rand(-0.5, 0.5) * p.size, a.y + rand(-0.5, 0.5) * p.size, a.z, p.size * 0.12, rand(0.2, 0.6));
        }
        const near_ = Math.min(1, Math.max(0, a.distanceTo(eye) - 0.3) / 1.2);
        bits.set(i, matrix.compose(a, quat, scale.set(sx * 1.5, sy * 1.5, p.size)), near_ * 0.95, gone, p.seed, Math.max(0, 1 - p.age / 0.18) + (p.spirit ? 2 : 0));
      }
      livingBits = living;
      // Pixel dust.
      for (let i = 0; i < DUST; i++) {
        const s = dustList[i];
        if (s.on) { s.age += dt; if (s.age >= s.life) s.on = false; }
        if (!s.on) { dust.hide(i); continue; }
        if (s.v.lengthSq() > 0.09) s.v.multiplyScalar(Math.exp(-dt * 6)); else s.v.y += 0.05 * dt;
        s.p.addScaledVector(s.v, dt);
        const k = s.age / s.life, blink = Math.sin(s.age * 31 + s.seed * 40) > -0.45 ? 1 : 0.15, gone = failingAt(s.age, s.life, BURST.glitch);
        scale.setScalar(s.size * (1 - 0.4 * k)); a.copy(s.p);
        if (gone > 0) { const f = failing(gone, s.age, s.seed); a.addScaledVector(camX, f.jump * s.size * 1.5); scale.x *= f.x * 1.6; scale.y *= f.y; }
        dust.set(i, matrix.compose(a, camQ, scale), (1 - 0.6 * k) * blink * Math.min(1, s.p.distanceTo(eye) / 0.3), gone, s.seed, 0);
      }
      // Blossoms of light.
      for (let i = 0; i < FLASHES; i++) {
        const f = flashList[i];
        if (f.on) { f.age += dt; if (f.age >= f.life) f.on = false; }
        if (!f.on) { flowers.hide(i); continue; }
        const k = f.age / f.life, R = f.size * (0.15 + 0.85 * (1 - (1 - k) ** 5)), gone = f.glow ? 0 : smooth01((k - 0.55) / 0.45);
        // Failing, it stops turning and lies level, so that its rows run across.
        quat.copy(camQ); if (!gone) quat.multiply(spin.setFromAxisAngle(Z, f.roll + k * 0.9));
        flowers.set(i, matrix.compose(f.p, quat, scale.setScalar(R)), f.most * (1 - (gone ? 0.55 : k)) ** (f.glow ? 2.2 : 1.3), f.glow ? 1 : 0, gone, Math.max(0, 1 - k * 3));
      }
      // Slashes: they shoot out to their length, then thin to nothing.
      for (let i = 0; i < SLASHES; i++) {
        const f = slashList[i];
        if (f.on) { if (f.delay > 0) f.delay -= dt; else f.age += dt; if (f.age >= f.life) f.on = false; }
        if (!f.on || f.delay > 0) { slashes.hide(i); continue; }
        const k = f.age / f.life, long = f.size * (1 - (1 - Math.min(1, k * 3.5)) ** 3);
        quat.copy(camQ).multiply(spin.setFromAxisAngle(Z, f.roll));
        slashes.set(i, matrix.compose(f.p, quat, scale.set(Math.max(0.01, long), 0.045 * (1 - k) + 0.004, 1)), 1 - k * k);
      }
      for (const m of [petals, bits, dust, flowers, slashes, streaks, whirls]) m.send();
      glowing *= Math.exp(-dt * 3);
      const inHand = SPELL.current === ME && charge > 0 ? 0.3 + 1.2 * charge * charge : 0;
      if (glowing < 1 && inHand) light.position.copy(FX.palm);
      light.intensity = Math.max(glowing, inHand);
    },
  };
}
