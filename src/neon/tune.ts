// Neon Hollow's look, as live sliders (F2): how dark the night is, how much the clouds glow, how the rain shows,
// and the two hand poses of a charging spell. The sliders sit in folding sections, one open at a time.
// The numbers are kept in localStorage, and "Copy" puts them on the clipboard to paste back as new defaults.
import * as THREE from "three/webgpu";
import { RAIN } from "../rain.ts";
import { STORM } from "./storm.ts";
import { SKY } from "../sky.ts";
import { BLUR, GRADE, REFLECT } from "../picture.ts";
import { world } from "../material.ts";
import { STUDIO, BRACE, CARD_BACK, CARD_CATCH, CARD_CHEST, CARD_COCK, CARD_FOLLOW, CARD_SWEEP, CARD_FANNED, CARD_THROW, CARD_TOSS, CARD_TWIRL, GRAB, HANDS, PREVIEW, PUSH, SPEAR_GRAB, fingerLayer, type Fingers } from "./hands.ts";
import type { Idle } from "./idle.ts";
import { ARROW_DRAW, ARROW_DRAW_FLAT, ARROW_HALF, ARROW_HALF_FLAT, ARROW_FIT, ARROW_NOCK, ARROW_NOCK_FLAT, BOW, BOW_CARRY, BOW_GRIP, BOW_HOLD, BOW_HOLD_FLAT, BOW_RELEASE, BOW_RELEASE_FLAT, BOW_STATE, BOW_TURN } from "./bow.ts";
import { BURST, CARD, CARD_FAN, CARD_GRAB, CARD_KEYS, CARD_MOTION, FLOURISH, flourishMarks, throwRelease, throwSeconds } from "./cards.ts";
import { FX, SPELL } from "./fx.ts";
import { BOARD_BREAK } from "./boards.ts";
import { FLYER } from "./flyers.ts";
import { arrange, clearOfPanel, stopLoop } from "./studio.ts";
import { STYLE } from "./style.ts";
import { DEV } from "./dev.ts";
import { SWORD, SWORD_CHARGE, SWORD_CUTS, SWORD_FEEL, SWORD_GLASS, SWORD_GRIP, SWORD_IDLE, SWORD_READY, SWORD_TIMING } from "./sword.ts";
import { TANK } from "./tanks.ts";
import { KNUCKLE, SPARK_IDLE, SPEAR_IDLE, TWIRL } from "./idle.ts";
import type { Town } from "../town.ts";
import { BAKED } from "../lampbake.ts";

/** Our own night: darker than TokyoRT's photographic one, with rain that shows mostly where light catches it. */
export const LOOK = { exposure: 0.73, neon: 2.2, boards: 0.35, cityGlow: 0.2, rainOpacity: 0.09, rainBright: 0.28, cyber: 0.45, blur: 0.35, hands: 3, handsApart: 1.17, handsReach: 0.81, handsSize: 0.87, reflect: 0.08, reflectBlur: 0.26, baked: 1, storm: 1, stormMin: 15, stormMax: 40, stormFlash: 0.28, stormBolt: 1, thunder: 1 };
type Key = keyof typeof LOOK;
export const RANGES: Record<Key, [label: string, min: number, max: number, step: number]> = {
  baked: ["Baked lamp light (lamps far off)", 0, 3, 0.01],
  storm: ["Strikes come by themselves (0 off, 1 on)", 0, 1, 1], stormMin: ["Seconds between strikes: least", 3, 120, 1], stormMax: ["Seconds between strikes: most", 3, 180, 1], stormFlash: ["Flash brightness", 0, 3, 0.05], stormBolt: ["Bolt brightness", 0, 3, 0.05], thunder: ["Thunder volume", 0, 2, 0.05],
  reflect: ["Reflection", 0, 1.5, 0.01], reflectBlur: ["Reflection blur", 0.02, 0.6, 0.01],
  exposure: ["Night exposure", 0.1, 1.2, 0.01], neon: ["Neon brightness (signs, screens, lamps)", 0.5, 5, 0.05], boards: ["Ad boards and sign faces", 0, 2, 0.01], cityGlow: ["Glow of the clouds", 0, 1.5, 0.01],
  rainOpacity: ["Rain: how much it shows", 0, 0.9, 0.01], rainBright: ["Rain: brightness", 0, 1.5, 0.01], cyber: ["Cyberpunk grade (teal shadows, magenta lights)", 0, 1, 0.01], blur: ["Motion blur", 0, 1, 0.01], hands: ["Brightness", 0, 10, 0.05], handsApart: ["Apart", 0.5, 1.6, 0.01], handsReach: ["How far forward", 0.6, 1.8, 0.01], handsSize: ["Size", 0.6, 1.6, 0.01],
};
const GROUPS: [title: string, keys: Key[]][] = [
  ["Night & light", ["exposure", "neon", "boards", "baked", "cityGlow", "cyber"]],
  ["Rain & wet ground", ["rainOpacity", "rainBright", "reflect", "reflectBlur"]],
  ["Weather: lightning", ["storm", "stormMin", "stormMax", "stormFlash", "stormBolt", "thunder"]],
  ["Camera", ["blur"]],
  ["Hands", ["hands", "handsApart", "handsReach", "handsSize"]],
];
/* A new name whenever the defaults change, so that values saved from older ones do not hide them. */ export const STORE = "neon.look.4", POSE_STORE = "neon.pose.2";

/* The poses: each field a vector, a list of curls, or a number, written into GRAB and BRACE in place (hands.ts reads them every frame). */
export type Pose = { [key: string]: THREE.Vector3 | number[] | number[][] | number | Pose };
type Range = [min: number, max: number, step: number];
/** A pose field: its key, a heading over its sliders (for a number, its label), each slider's range, and each slider's name. */
type Field = [key: string, label: string, ranges: Range | Range[], names?: string[]];
const UNIT: Range = [-1, 1, 0.01], CURL: Range = [0, 1.6, 0.01], XYZ = ["x", "y", "z"];
const ROT: Field = ["rot", "Rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]];
const FINGERS: Field[] = [["curl", "Fingers", CURL, ["Index curl", "Middle curl", "Ring curl", "Pinky curl"]], ["thumb", "Thumb curl", [0, 2, 0.01]], ["across", "Thumb across palm", [-0.5, 1.8, 0.01]], ["spread", "Finger spread", [-0.3, 0.6, 0.01]]];
const DIRECTION: Field[] = [["F", "Direction (advanced): fingers point", UNIT, XYZ], ["P", "Direction (advanced): palm faces", UNIT, XYZ]];
const AT: Field = ["at", "Wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.15, 0.005], [-0.7, 0, 0.005]], XYZ];
/** A hand's pose while it has to do with a card: turn, place, fingers. */
const HAND: Field[] = [ROT, AT, ...FINGERS, ...DIRECTION];
/** How the card sits in the fingers in one pose (cards.ts's CardPlace, at `key`). */
const card = (key: string, what = "Card in the fingers"): Field[] => [[`${key}.offset`, `${what}: position (m)`, [-0.1, 0.1, 0.002], ["Right", "Along card", "Toward eye"]], [`${key}.rot`, `${what}: angle (degrees)`, [-180, 180, 1], ["Tilt", "Turn", "Roll"]], [`${key}.size`, `${what}: size`, [0.3, 2, 0.01]]];
/** A hand pose and a card's place, as one section: the fields of the card are read from and written to the same CardPlace. */
const withCard = (hand: object, at: object) => new Proxy({} as Pose, {
  get: (_, k) => (k === "card" ? at : (hand as any)[k]), set: (_, k, x) => { (hand as any)[k] = x; return true; },
  ownKeys: () => [...Object.keys(hand).filter(k => k !== "card"), "card"], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});
const CARD_SECTION = "card";
/** A wrist of the rain bow's poses, free to go anywhere before the eye. */
const BOW_AT = (who: string): Field => ["at", who + " (camera space, m)", [[-0.6, 0.6, 0.005], [-0.5, 0.3, 0.005], [-1, 0, 0.005]], XYZ];
export const POSES: [name: string, title: string, pose: Pose, fields: Field[]][] = [
  ["grab", "Spell grip (right hand round the ball)", GRAB as unknown as Pose, [ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ],
    ["ball", "Ball on the palm", [[0, 1, 0.01], [0, 1, 0.01], [-0.02, 0.08, 0.005]], ["Wrist→palm", "→Fingertips", "Off palm"]],
    ...FINGERS, ["knead", "Fingers moving: amount", [0, 3, 0.01]], ["kneadSpeed", "Fingers moving: speed", [0, 3, 0.01]], ["pull", "Pull round the ball: strength", [0, 3, 0.01]], ["pullSize", "Pull round the ball: size", [0.05, 0.6, 0.01]], ...DIRECTION]],
  ["push", "Release push (right hand after letting go)", PUSH as unknown as Pose, [ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ], ["hold", "Hold for (seconds)", [0.1, 10, 0.05]], ...FINGERS, ...DIRECTION]],
  ["brace", "Wrist brace (left hand on the right wrist)", BRACE as unknown as Pose, [ROT, ["off", "Left wrist from the right wrist (m)", [-0.2, 0.2, 0.005], XYZ], ...FINGERS, ...DIRECTION]],
  ["spearGrab", "Rain bow: twirl grip, spear size and colour", SPEAR_GRAB as unknown as Pose, [
    ["shaft", "Spear angle (degrees)", [-180, 180, 1], ["Tilt (+ to wrist)", "Turn (+ to palm)", "Roll (round fist)"]], ["grip", "Grip along the shaft (tail to tip)", [0.05, 0.95, 0.01]], ["length", "Spear length", [0.4, 2, 0.01]], ["thickness", "Spear thickness", [0.4, 2.5, 0.01]], ["hue", "Rain Spear colour (hue)", [0, 360, 1]],
    ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ],
    ["ball", "Where the shaft sits in the hand", [[0, 1, 0.01], [0, 1, 0.01], [-0.02, 0.08, 0.005]], ["Wrist→palm", "→Fingertips", "Off palm"]],
    ...FINGERS, ["knead", "Fingers moving: amount", [0, 3, 0.01]], ["kneadSpeed", "Fingers moving: speed", [0, 3, 0.01]], ...DIRECTION]],
  ["bowTurn", "Rain bow: turn the bow (start here)", BOW_TURN as unknown as Pose, [
    ["cant", "Aiming: top of the bow to the right (degrees)", [-90, 90, 1]], ["turn", "Aiming: turn its face to you or away (degrees)", [-90, 90, 1]], ["lean", "Aiming: top toward you or away (degrees)", [-45, 45, 1]],
    ["flatRoll", "Flat quick shot: lay it over (degrees, minus = clockwise)", [-110, 110, 1]], ["carryCant", "Carried, walking: lean (degrees)", [-110, 90, 1]], ["runCant", "Carried, running: lean (degrees; -80 flat across)", [-110, 90, 1]]]],
  ["bowShape", "Rain bow: shape and timing", BOW as unknown as Pose, [
    ["form", "Bow forms and hands come up (s)", [0.05, 0.8, 0.01]], ["quick", "A tap's short draw (s)", [0.05, 0.6, 0.01]], ["tapDraw", "A tap draws this far", [0, 1, 0.01]], ["stay", "Stays up after loosing (s)", [0, 1.5, 0.01]], ["dissolve", "Goes back into rain (s)", [0.05, 1, 0.01]],
    ["length", "Bow length (m)", [0.3, 1, 0.01]], ["thickness", "Bow thickness", [0.4, 2.5, 0.05]], ["turn", "Turned to show its curve (degrees)", [0, 80, 1]], ["lean", "Leans to the mark (degrees)", [-30, 30, 1]],
    ["brace", "String from the grip at rest (m)", [0.03, 0.2, 0.002]], ["bend", "Limbs bend with the draw", [0, 2, 0.05]], ["rest", "Arrow above the grip (m)", [-0.02, 0.12, 0.002]], ["arrow", "Arrow length (m)", [0.2, 0.9, 0.01]], ["arrowThick", "Arrow thickness", [0.2, 1.5, 0.05]],
    ["tremble", "Tremble at full draw", [0, 3, 0.05]], ["zoom", "Aim: zoom in by full draw (degrees)", [0, 25, 0.5]], ["zoomFull", "Aim: extra zoom when full (degrees)", [0, 8, 0.25]], ["zoomKick", "Aim: kick back out on release", [0, 5, 0.1]], ["distort", "Aim: picture bends", [0, 3, 0.05]], ["twang", "String twang", [0, 3, 0.05]], ["twangTime", "Twang settles in (s)", [0.05, 0.6, 0.01]], ["snap", "Right hand snaps back (s)", [0.01, 0.2, 0.005]], ["kick", "Bow kicks forward (m)", [0, 0.1, 0.002]], ["recoil", "Quick shot: recoil (degrees)", [0, 4, 0.1]], ["shake", "Camera shake", [0, 0.6, 0.01]], ["recoilFull", "Charged release: recoil (degrees)", [0, 8, 0.05]], ["flatKick", "Flat quick shot: recoil times", [0.5, 4, 0.05]], ["shakeFull", "Charged release: shake", [0, 1, 0.01]], ["drips", "Drips off the tips", [0, 3, 0.05]], ["push", "Left hand pushes out as you draw (m)", [0, 0.12, 0.001]], ["pushBack", "Quick shot: pushes you back (m)", [0, 2, 0.01]], ["pushBackFull", "Full charge: pushes you back (m)", [0, 5, 0.05]], ["quickShift", "Quick shot: both hands to the right (m)", [-0.2, 0.3, 0.005]], ["quickLift", "Quick shot: both hands up (m)", [-0.2, 0.2, 0.005]], ["chargeShift", "Charged shot: both hands to the right (m)", [-0.2, 0.3, 0.005]], ["chargeLift", "Charged shot: both hands up (m)", [-0.2, 0.2, 0.005]], ["carryCant", "Carried: lean (degrees)", [-60, 90, 1]], ["runCant", "Running: lean (degrees; -80 flat across)", [-110, 90, 1]], ["raise", "Raise to aim (s)", [0.02, 0.6, 0.01]], ["lower", "Lower after a shot (s)", [0.05, 1.5, 0.01]], ["flatRoll", "Flat quick shot (every third tap): turn (degrees, minus = clockwise)", [-110, 110, 1]], ["flatNear", "Flat shot: hands closer (share)", [0.4, 1.2, 0.01]], ["flatTurn", "Flat shot: turn time (s)", [0.02, 0.5, 0.01]], ["gap", "Gap between shots (s)", [0, 2, 0.01]], ["flatGap", "Gap after the flat quick shot (s)", [0, 4, 0.01]], ["tap", "Quick shot: press shorter than (s)", [0.1, 0.8, 0.01]]]],
  ["bowGrip", "Rain bow: the bow in the left hand", BOW_GRIP as unknown as Pose, [["pos", "Bow in the grip (m)", [-0.3, 0.3, 0.002], ["Right", "Up", "Toward eye"]], ["rot", "Bow in the grip (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["cant", "Cant: top to the right (degrees)", [-60, 60, 1]]]],
  ["arrowFit", "Rain bow: the arrow in the right hand", ARROW_FIT as unknown as Pose, [["nock.pos", "At nock: from the pinch (m)", [-0.3, 0.3, 0.002], XYZ], ["nock.rot", "At nock: rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll (round itself)"]], ["full.pos", "At full draw: from the pinch (m)", [-0.3, 0.3, 0.002], XYZ], ["full.rot", "At full draw: rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll (round itself)"]]]],
  ["bowHold", "Rain bow: left hand on the grip", BOW_HOLD as unknown as Pose, [["ball", "Where the grip sits in the hand", [[0, 1, 0.01], [0, 1, 0.01], [-0.02, 0.08, 0.002]], ["Wrist→palm", "→Fingertips", "Off palm"]], ROT, BOW_AT("Left wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowNock", "Rain bow: right hand nocking", ARROW_NOCK as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowHalf", "Rain bow: right hand at half draw", ARROW_HALF as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowDraw", "Rain bow: right hand at full draw", ARROW_DRAW as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["bowRelease", "Rain bow: right hand letting go", BOW_RELEASE as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["bowHoldFlat", "Rain bow, flat quick shot: left hand on the grip", BOW_HOLD_FLAT as unknown as Pose, [ROT, BOW_AT("Left wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowNockFlat", "Rain bow, flat quick shot: right hand nocking", ARROW_NOCK_FLAT as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowHalfFlat", "Rain bow, flat quick shot: right hand at half draw", ARROW_HALF_FLAT as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["arrowDrawFlat", "Rain bow, flat quick shot: right hand at full draw", ARROW_DRAW_FLAT as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["bowReleaseFlat", "Rain bow, flat quick shot: right hand letting go", BOW_RELEASE_FLAT as unknown as Pose, [ROT, BOW_AT("Right wrist"), ...FINGERS, ...DIRECTION]],
  ["bowCarry", "Rain bow: carried (walking, running)", BOW_CARRY as unknown as Pose, [BOW_AT("Left wrist, walking"), ["run", "Left wrist, running (camera space, m)", [[-0.6, 0.6, 0.005], [-0.5, 0.3, 0.005], [-1, 0, 0.005]], XYZ], ["swing", "Walking: swing up and down (m)", [0, 0.1, 0.001]], ["rot", "Left wrist, walking: turn (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["runRot", "Left wrist, running: turn (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["bowRot", "Bow, walking: rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["bowRunRot", "Bow, running: rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["lean", "Bow lean, walking (degrees)", [-110, 110, 1]], ["runLean", "Bow lean, running (degrees; 90 flat, top right)", [-110, 110, 1]]]],
  ["cardHold", "Sakura Cards: hold (right hand, two fingers)", CARD_GRAB as unknown as Pose, [...card("card"), ["follow", "Card leans along the fingers", [0, 1, 0.01]], ["lift", "Card past the fingertips (card heights)", [-0.3, 0.8, 0.01]], ...HAND]],
  ["cardFan", "Sakura Cards: fan (full charge)", withCard(CARD_FANNED, CARD_FAN.card), [...card("card", "Fan in the fingers"), ...HAND]],
  ["cardFanCards", "Sakura Cards: fan spread", CARD_FAN as unknown as Pose, [["angle", "Degrees between cards", [0, 30, 0.5]], ["pivot", "Pivot in the hand (m)", [[-0.1, 0.25, 0.002], [-0.15, 0.1, 0.002], [-0.04, 0.08, 0.001]], ["Along fingers", "Toward little finger", "Off palm"]]]],
  ["cardCock", "Sakura Cards: throw A, flick (wind-up)", withCard(CARD_COCK, CARD_KEYS.cock), [...card("card", "Card cocked back"), ...HAND]],
  ["cardThrow", "Sakura Cards: throw A, flick (release)", withCard(CARD_THROW, CARD_KEYS.throw), [...card("card", "Where the card leaves from"), ...HAND]],
  ["cardFollow", "Sakura Cards: throw A, flick (follow-through)", CARD_FOLLOW as unknown as Pose, HAND],
  ["cardChest", "Sakura Cards: throw B, sweep (set at the chest)", withCard(CARD_CHEST, CARD_KEYS.chest), [...card("card", "Card held flat"), ...HAND]],
  ["cardSweep", "Sakura Cards: throw B, sweep (end: release and follow-through)", withCard(CARD_SWEEP, CARD_KEYS.sweep), [...card("card", "Where the card leaves from"), ...HAND]],
  ["cardMotion", "Sakura Cards: throw motion", CARD_MOTION as unknown as Pose, [
    ["windup", "A flick: wind-up (s)", [0.01, 0.4, 0.005]], ["tapWindup", "A flick: wind-up of a tap (s)", [0, 0.2, 0.005]], ["snap", "A flick: whip to the release (s)", [0.015, 0.3, 0.005]], ["follow", "A flick: swing past (s)", [0.03, 0.5, 0.01]], ["hold", "A flick: hold there (s)", [0, 0.6, 0.01]], ["settle", "A flick: way back (s)", [0.05, 1, 0.01]], ["arc", "A flick: arc of the whip (m)", [0, 0.15, 0.005]],
    ["sweepSet", "B sweep: set at the chest (s)", [0.01, 0.5, 0.005]], ["sweepTapSet", "B sweep: set of a tap (s)", [0, 0.4, 0.005]], ["sweepSnap", "B sweep: the sweep (s)", [0.015, 0.3, 0.005]], ["sweepFollow", "B sweep: swing past (s)", [0.03, 0.5, 0.01]], ["sweepHold", "B sweep: hold there (s)", [0, 0.6, 0.01]], ["sweepSettle", "B sweep: way back (s)", [0.05, 1, 0.01]], ["sweepArc", "B sweep: bow forward (m)", [0, 0.15, 0.005]],
    ["overshoot", "Overshoot", [0, 3, 0.05]], ["bounce", "Bounce on the way back", [0, 3, 0.05]], ["counter", "Left hand's answer (m)", [0, 0.1, 0.005]], ["fanSweep", "Fan throw: how much bigger", [1, 2, 0.05]],
    ["speed", "Card speed (m/s)", [30, 300, 5]], ["stop", "World stop at release (s)", [0, 0.2, 0.005]], ["kick", "Camera kick (degrees)", [0, 5, 0.1]], ["punch", "FOV punch (degrees)", [0, 12, 0.5]], ["trail", "Warped air: strength", [0, 3, 0.05]], ["trailLife", "Warped air: fades over (s)", [0.05, 1, 0.01]], ["streakLife", "Streak: fades over (s)", [0.03, 0.8, 0.01]], ["ripple", "Ripple at the hand", [0, 3, 0.05]]]],
  ["cardBurst", "Sakura Cards: burst", BURST as unknown as Pose, [["size", "Burst size", [0.4, 2, 0.05]], ["count", "Petal count", [0.25, 2, 0.05]], ["hang", "Hang time (s)", [0.5, 4, 0.05]], ["glitch", "Glitch-out length (s)", [0.05, 1.2, 0.05]]]],
  ["cardToss", "Sakura Cards flourish: right toss (wind-up)", withCard(CARD_TOSS, CARD_KEYS.toss), [...card("card"), ...HAND]],
  ["cardCatch", "Sakura Cards flourish: left catch", withCard(CARD_CATCH, CARD_KEYS.catch), [...card("card"), ...HAND]],
  ["cardTwirl", "Sakura Cards flourish: left twirl", withCard(CARD_TWIRL, CARD_KEYS.twirl), [...card("card"), ...HAND]],
  ["cardBack", "Sakura Cards flourish: right catch back", withCard(CARD_BACK, CARD_KEYS.back), [...card("card"), ...HAND]],
  ["cardFlourish", "Sakura Cards flourish: timing and playback", FLOURISH as unknown as Pose, [
    ["windup", "Right hand winds up (s)", [0.05, 1.5, 0.01]], ["toss", "Card flies to the left (s)", [0.1, 1.5, 0.01]], ["catch", "Left hand settles (s)", [0, 1.5, 0.01]], ["twirl", "Twirl and fingertip spin (s)", [0.3, 5, 0.05]], ["back", "Card flies back (s)", [0.1, 1.5, 0.01]], ["settle", "Hands settle after (s)", [0.1, 1.5, 0.01]],
    ["energy", "Hand motion: all of it", [0, 2, 0.05]], ["dip", "Anticipation: depth (m)", [0, 0.1, 0.002]], ["reach", "Flick and reach across (m)", [0, 0.15, 0.005]], ["lift", "Left rises to meet it (m)", [0, 0.12, 0.005]], ["give", "Catch: give (m)", [0, 0.08, 0.002]], ["drift", "Right drifts to the middle (m)", [0, 0.15, 0.005]], ["snap", "Wrist snap (degrees)", [0, 70, 1]], ["roll", "Wrist roll under the twirl (degrees)", [0, 80, 1]], ["walk", "Fingers walking (amount)", [0, 0.8, 0.01]], ["lag", "Fingers trail by (s each)", [0, 0.09, 0.002]], ["overshoot", "Overshoot and settle", [0, 3, 0.05]], ["arcHand", "Bow of the hand's path (m)", [0, 0.08, 0.002]],
    ["arc", "Toss arc height (m)", [0, 0.25, 0.005]], ["turns", "Thumb twirl: turns", [0, 5, 1]], ["spin", "Fingertip spin: turns a second", [0, 15, 0.5]], ["min", "Seconds between flourishes: least", [1, 30, 0.5]], ["max", "Seconds between flourishes: most", [1, 60, 0.5]]]],
];
/* A hand pose's finger-by-finger sliders (hands.ts's Fingers). */
const DIGITS = ["Thumb", "Index", "Middle", "Ring", "Pinky"], JOINTS = ["base", "middle", "tip"], BEND: Range = [-0.6, 1.6, 0.01], SIDE: Range = [-1.4, 1.4, 0.01], SWUNG: Range = [-1.5, 1.5, 0.01];
/** A place of the sword: where the fist holds it, and how the blade stands. */
const BLADE = (key: string, what: string): Field[] => [[`${key}.at`, `${what}: grip (camera space, m)`, [[-0.5, 0.5, 0.005], [-0.45, 0.25, 0.005], [-0.7, -0.04, 0.005]], XYZ], [`${key}.rot`, `${what}: blade (degrees)`, [-180, 180, 1], ["Lean forward", "Lean right", "Turn (edge)"]]];
const sword = (name: string, title: string, pose: object, fields: Field[]): [string, string, Pose, Field[]] => [name, title, pose as Pose, fields];
POSES.push(
  sword("swordGrip", "Spirit Blade: grip and blade", SWORD_GRIP, [["reverse", "Reverse grip (1 yes, 0 no)", [0, 1, 1]], ["angle", "Blade's angle in the fist (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]], ["palm", "Handle in the hand", [[0, 1.3, 0.01], [-0.1, 0.1, 0.002], [0, 1, 0.01]], ["Wrist→palm", "Off palm", "(unused)"]], ["hold", "Right fist below the guard (m)", [0.03, 0.2, 0.002]], ["gap", "Left fist below the right (m)", [0.06, 0.2, 0.005]], ["length", "Blade length (m)", [0.4, 1, 0.01]], ["width", "Blade width", [0.5, 2, 0.05]], ["hue", "Colour (hue)", [0, 60, 1]], ...FINGERS]),
  sword("swordIdle", "Spirit Blade: idle and the left hand", SWORD_IDLE, [...BLADE("pose", "Standing"), ["from", "Glide from (share of blade)", [0, 1, 0.01]], ["to", "Glide to", [0, 1, 0.01]], ["off", "Fingers off the flat (m)", [0, 0.08, 0.002]], ["out", "Glide out (s)", [0.5, 8, 0.1]], ["back", "Way back (s)", [0.3, 5, 0.1]], ["rest", "On the grip (s)", [0, 5, 0.1]], ["turn", "Wrist turn (degrees)", [-180, 180, 1]], ...BLADE("flick", "Chiburi flick to"), ["flickFor", "Chiburi (s)", [0.4, 3, 0.05]], ["curl", "Gliding hand: fingers", CURL, ["Index", "Middle", "Ring", "Pinky"]], ["thumb", "Gliding hand: thumb", [0, 1.4, 0.01]]]),
  sword("swordReady", "Spirit Blade: ready (walking, running)", SWORD_READY, [...BLADE("walk", "Walking"), ...BLADE("run", "Running")]),
  ...SWORD_CUTS.map((c, i) => sword(`swordCut${i + 1}`, `Spirit Blade: cut ${i + 1} (${["kesa-giri", "kiri-age", "yoko-giri"][i]})`, c, [...BLADE("from", "Start"), ...BLADE("to", "End"), ["bow", "Leans forward halfway (degrees)", [-90, 120, 1]], ["twist", "Edge turned halfway (degrees)", [-120, 120, 1]], ["sweep", "Swept right halfway (degrees)", [-120, 120, 1]]])),
  sword("swordCharge", "Spirit Blade: charge stance and release", SWORD_CHARGE, [...BLADE("pose", "Charge"), ...BLADE("end", "Release ends"), ["bow", "Release leans forward halfway (degrees)", [-90, 120, 1]]]),
  sword("swordTiming", "Spirit Blade: timing", SWORD_TIMING, [["swing", "Swing speed: seconds a swing takes", [0.03, 0.2, 0.005]], ["cooldown", "Cooldown between cuts (s)", [0.1, 0.8, 0.01]], ["windup", "Wind-up (s)", [0.01, 0.3, 0.005]], ["beat", "Beat held before the swing (s)", [0, 0.2, 0.005]], ["follow", "Recoil (s)", [0.02, 0.6, 0.01]], ["settle", "Way back (s)", [0.05, 1, 0.01]], ["combo", "Combo waits (s)", [0.2, 2, 0.05]], ["release", "Release swing (s)", [0.03, 0.2, 0.005]], ["releaseHold", "Release hold (s)", [0, 1, 0.01]], ["trail", "Smear fades (s)", [0.03, 0.6, 0.01]], ["lunge", "Lunge on a hit (m)", [0, 3, 0.1]]]),
  sword("swordStyle", "Spirit Blade: style rank (D to SSS)", STYLE, [["cut", "Points: a cut", [0, 100, 1]], ["finisher", "Points: the third cut", [0, 150, 1]], ["wave", "Points: a wave", [0, 150, 1]], ["burst", "Points: a cut of the world burst", [0, 40, 1]], ["kill", "Points: a kill", [0, 200, 1]], ["spell", "Points: another spell's hit", [0, 60, 1]], ["variety", "Another kind of hit counts more", [1, 2, 0.05]], ["hold", "Drains after (s)", [0.2, 5, 0.1]], ["drain", "Drains (points/s)", [0, 80, 1]], ["drainRank", "Drains faster each rank", [0, 40, 1]], ["hurt", "Lost when hit", [0, 400, 5]], ["combo", "Hit count resets after (s)", [0.5, 8, 0.1]], ["heavier", "Hit-stop at SSS (times)", [1, 3, 0.05]]]),
  sword("swordFeel", "Spirit Blade: impact", SWORD_FEEL, [["hitStop", "Hit-stop (s)", [0, 0.2, 0.005]], ["finisher", "Third cut's hit-stop (times)", [1, 4, 0.05]], ["killStop", "Hit-stop on a kill (s)", [0, 0.4, 0.005]], ["slowmo", "Slow motion: charged hit (s at full)", [0, 2, 0.05]], ["slowmoDepth", "Slow motion: how slow (0 to 1)", [0, 0.95, 0.05]], ["killSlow", "Slow motion: kill with a cut (s)", [0, 1.5, 0.05]], ["nudge", "Camera nudge (degrees)", [0, 8, 0.1]], ["smear", "Smear width", [0.2, 1.4, 0.05]], ["warp", "Warped air", [0, 3, 0.05]], ["air", "Warped air lasts (s)", [0.05, 2, 0.01]]]),
  sword("boardBreak", "Breaking: lit boards, screens and walls", BOARD_BREAK, [["wall", "Charge needed to blow out a wall", [0, 1, 0.05]], ["knock", "One knock counts (1 bursts it)", [0.1, 1, 0.05]], ["knockFull", "A full one counts more", [0, 1, 0.05]], ["piece", "Piece size (m)", [0.3, 2, 0.05]], ["out", "Pieces fly out (m/s)", [0, 15, 0.1]], ["up", "Pieces fly up (m/s)", [0, 8, 0.1]], ["lit", "Pieces lie lit for (s)", [0, 15, 0.1]], ["keep", "Pieces stay for (s)", [5, 120, 1]], ["blast", "Blast size", [0.2, 3, 0.05]]]),
  sword("flyer", "Static Ray (flying spirit)", FLYER, [
    ["body.size", "Wingspan (m)", [3, 14, 0.1]], ["body.glow", "Brightness", [0.2, 3, 0.05]], ["body.health", "Health (a tap 1, a full charge 3)", [1, 40, 1]], ["body.reach", "How near counts as a hit (m)", [1, 5, 0.1]], ["body.speed", "Glide speed (m/s)", [2, 20, 0.5]], ["body.low", "Glides no lower than (m)", [6, 30, 0.5]], ["body.high", "Glides no higher than (m)", [10, 45, 0.5]], ["body.roam", "How far it roams (m)", [14, 50, 1]], ["body.flap", "Wing beat", [0.5, 6, 0.1]], ["body.bank", "Banking", [0, 2, 0.05]], ["body.beam", "Light on the street", [0, 2.5, 0.05]], ["body.trail", "Tail light", [0, 2.5, 0.05]],
    ["arrive.first", "First comes after (s)", [2, 180, 1]], ["arrive.again", "Next, after one falls (s)", [3, 180, 1]], ["arrive.pair", "Chance of two", [0, 1, 0.05]], ["brain.rest", "Between abilities (s)", [1, 20, 0.5]], ["brain.dives", "Share of dives (rest scream)", [0, 1, 0.05]],
    ["dive.speed", "Dive: speed (m/s)", [6, 35, 0.5]], ["dive.height", "Dive: lowest height (m)", [3, 15, 0.5]], ["dive.drops", "Dive: number of drops", [1, 16, 1]], ["dive.spacing", "Dive: between drops (m)", [1, 8, 0.1]], ["dive.warn", "Dive: warning (s)", [0.2, 2.5, 0.05]], ["dive.radius", "Dive: burst radius (m)", [0.5, 4, 0.1]], ["dive.hurt", "Dive: hurt", [0, 1, 0.05]], ["dive.lock", "Dive: lock size", [0.4, 2, 0.05]], ["dive.column", "Dive: scan-line column", [0, 2, 0.05]], ["dive.bolt", "Dive: lightning width", [0.3, 3, 0.05]], ["dive.splash", "Dive: water thrown up", [0, 3, 0.05]], ["dive.scorch", "Dive: scorch and steam (s)", [0.8, 6, 0.1]],
    ["scream.charge", "Scream: telegraph (s)", [0.3, 3, 0.05]], ["scream.pulses", "Scream: pulses", [1, 6, 1]], ["scream.gap", "Scream: between pulses (s)", [0.15, 1.5, 0.05]], ["scream.glitch", "Scream: screen glitch", [0, 1, 0.05]], ["scream.slow", "Scream: slow", [0, 1, 0.05]], ["scream.far", "Scream: felt when looked at within (m)", [10, 70, 1]], ["scream.near", "Scream: felt anyway within (m)", [0, 40, 1]], ["scream.cone", "Scream: wedge half angle (degrees)", [6, 40, 1]], ["scream.wave", "Scream: signal speed (m/s)", [10, 80, 1]], ["scream.bars", "Scream: light bars", [0, 40, 1]], ["scream.split", "Scream: layers part (m)", [0, 3, 0.05]], ["scream.ripple", "Scream: round ripple in the picture", [0, 1, 0.05]],
    ["climb.power", "Climb: charge that sends it up", [0, 1.01, 0.05]], ["climb.harm", "Climb: or harm in 2 s", [1, 20, 0.5]], ["climb.height", "Climb: to (m)", [20, 60, 1]], ["climb.speed", "Climb: speed (m/s)", [6, 35, 0.5]], ["climb.time", "Climb: stays up (s)", [1, 8, 0.1]], ["climb.ribbons", "Climb: torn ribbons", [0, 2, 0.05]], ["climb.spray", "Climb: water flung off", [0, 500, 10]], ["death.beams", "Death: beams", [0, 24, 1]], ["death.shards", "Death: shards", [0, 200, 5]], ["death.crackle", "Death: lightning between pieces (s)", [0, 6, 0.1]]]),
  sword("swordGlass", "Spirit Blade: world cut (full charge)", SWORD_GLASS, [["cuts", "Cuts on each enemy", [4, 7, 1]], ["clusters", "Enemies at once", [1, 4, 1]], ["size", "Burst size (m)", [1.5, 12, 0.1]], ["far", "Reach (m)", [8, 40, 1]], ["scar", "Ground scar lasts (s)", [0.3, 4, 0.1]], ["ground", "Area stays on the street (s)", [0.5, 15, 0.1]], ["stagger", "Between cuts (s)", [0, 0.12, 0.005]], ["linger", "Cuts stand before the break (s)", [0, 2.5, 0.01]], ["distort", "Space tear: distortion", [0, 3, 0.05]], ["split", "Shards part", [0, 3, 0.05]], ["hold", "Hang (s)", [0, 1.5, 0.01]], ["strength", "Strength", [0, 2, 0.05]]]),
);
POSES.push(sword("tankHulk", "Shutter Hulk (tank)", TANK, [["hp", "Core health", [20, 600, 5]], ["bare", "Plates left when shots work", [0, 9, 1]], ["speed", "Walk (m/s)", [0.3, 4, 0.05]], ["turn", "Turns (rate)", [0.5, 8, 0.1]], ["reach", "Spells' reach (m)", [0.5, 2.5, 0.05]], ["near", "Stands off the player (m)", [1.5, 4, 0.05]], ["first", "First comes after (s)", [3, 180, 1]], ["again", "Next after one falls (s)", [5, 300, 1]], ["melee", "Cut damage", [1, 40, 0.5]], ["armored", "Cut while armoured (share)", [0.05, 1, 0.05]], ["third", "Third cut (times)", [1, 4, 0.1]], ["exposed", "Guard broken: damage (times)", [1, 8, 0.1]], ["shotArmored", "Shot, armoured", [0, 20, 0.5]], ["shot", "Shot, bare", [1, 60, 0.5]], ["blastArmored", "Blade wave, armoured", [0, 40, 0.5]], ["blast", "Blade wave, bare", [1, 80, 0.5]], ["window", "Combo: most between cuts (s)", [0.8, 5, 0.1]], ["kneel", "Kneels (s)", [0.5, 5, 0.1]], ["rise", "Gets up (s)", [0.1, 2, 0.05]], ["stop", "Hit-stop (times the blade's)", [0, 4, 0.05]], ["rock", "Rocks back", [0, 3, 0.05]], ["slam.range", "Slam: begins within (m)", [2, 10, 0.1]], ["slam.windup", "Slam: wind-up (s)", [0.4, 3, 0.05]], ["slam.down", "Slam: fall (s)", [0.05, 0.6, 0.01]], ["slam.recover", "Slam: recovery (s)", [0.2, 4, 0.1]], ["slam.cooldown", "Slam: between (s)", [0, 12, 0.1]], ["slam.ahead", "Slam: lands ahead (m)", [0.5, 5, 0.1]], ["slam.radius", "Slam: under the fists (m)", [0.5, 5, 0.1]], ["slam.wave", "Wave: reaches (m)", [3, 25, 0.5]], ["slam.waveSpeed", "Wave: speed (m/s)", [3, 40, 0.5]], ["slam.damage", "Slam: hurt", [0, 1.5, 0.05]], ["slam.knock", "Slam: knock (m/s)", [0, 30, 0.5]], ["slam.hop", "Slam: hop (m/s)", [0, 8, 0.1]], ["slam.jump", "Wave: jump clears above (m)", [0, 1.2, 0.05]], ["charge.from", "Charge: from (m)", [2, 15, 0.5]], ["charge.to", "Charge: to (m)", [5, 40, 0.5]], ["charge.windup", "Charge: wind-up (s)", [0.3, 3, 0.05]], ["charge.speed", "Charge: speed (m/s)", [3, 30, 0.5]], ["charge.length", "Charge: length (m)", [3, 30, 0.5]], ["charge.width", "Charge: half width (m)", [0.5, 3, 0.1]], ["charge.damage", "Charge: hurt", [0, 1.5, 0.05]], ["charge.knock", "Charge: knock (m/s)", [0, 30, 0.5]], ["charge.hop", "Charge: hop (m/s)", [0, 8, 0.1]], ["charge.recover", "Charge: recovery (s)", [0.2, 4, 0.1]], ["charge.cooldown", "Charge: between (s)", [1, 30, 0.5]], ["guard.from", "Guard: when farther than (m)", [3, 30, 0.5]], ["guard.until", "Guard: drops within (m)", [2, 20, 0.5]], ["guard.speed", "Guard: walk (m/s)", [0.3, 5, 0.1]], ["guard.block", "Guard: shot damage (share)", [0, 1, 0.05]], ["guard.after", "Guard: kept after a shot (s)", [0.5, 8, 0.1]], ["slam.cracks", "Slam: cracks", [3, 24, 1]], ["slam.chunks", "Slam: asphalt flung", [0, 180, 5]], ["slam.dust", "Slam: dust wall (times)", [0, 2, 0.05]], ["charge.shake", "Charge: rumble", [0, 1, 0.05]], ["charge.jolt", "Charge: footfall jolt", [0, 1, 0.05]], ["charge.gougeLife", "Charge: gouges last (s)", [0.5, 12, 0.1]], ["charge.ghosts", "Charge: afterimages", [0, 8, 1]], ["charge.ghostGap", "Charge: afterimages apart (m)", [0.5, 4, 0.1]], ["charge.ghostLife", "Charge: afterimage lasts (s)", [0.1, 2, 0.05]], ["charge.ghostGlow", "Charge: afterimage brightness", [0, 3, 0.05]], ["charge.wake", "Charge: wake (times)", [0, 2, 0.05]], ["death.shards", "Death: light shards", [0, 150, 5]], ["death.beams", "Death: beams", [0, 40, 1]], ["death.beamLength", "Death: beam length (m)", [1, 16, 0.5]]]));
/* The idles (idle.ts), one section each: timing, then the key hand poses, each under its own key. */
const posed = (key: string, what: string): Field[] => [[key + ".at", what + ": wrist (m)", [[-0.4, 0.4, 0.005], [-0.4, 0.15, 0.005], [-0.7, 0, 0.005]], XYZ], [key + ".F", what + ": fingers point", UNIT, XYZ], [key + ".P", what + ": palm faces", UNIT, XYZ], [key + ".curl", what + ": fingers", CURL, ["Index curl", "Middle curl", "Ring curl", "Pinky curl"]]];
POSES.push(
  ["spearTwirl", "Rain bow: twirl (F)", TWIRL as unknown as Pose, [
    ["spins", "Turns in the right hand", [0, 6, 1]], ["rev", "Seconds a turn", [0.15, 1.2, 0.01]], ["left", "Pass to the left hand (0 no, 1 yes)", [0, 1, 1]], ["plane", "Wheel turned to face the eye (degrees)", [0, 90, 1]], ["lean", "Wheel leans (degrees)", [-60, 60, 1]], ["bow", "Bow length in the twirl (m)", [0.2, 0.9, 0.01]], ["close", "Bow closer to the eye (m)", [-0.15, 0.3, 0.005]], ["show", "Bow turned from facing you (degrees)", [-90, 90, 1]],
    ["form", "Rise and form (s)", [0.05, 1, 0.01]], ["settle", "Stop, flick and hold (s)", [0.05, 1.5, 0.01]], ["out", "Let go (s)", [0.05, 1, 0.01]], ["flick", "Tip flick (degrees)", [0, 60, 1]], ["wrist", "Wrist rolling", [0, 2, 0.05]], ["fingers", "Fingers opening and passing it", [0, 2, 0.05]],
    ["drops", "Drops flung off", [0, 3, 0.05]], ["trail", "Ribbon trail", [0, 3, 0.05]], ["min", "Seconds between, by itself: least", [1, 30, 0.5]], ["max", "Seconds between: most", [1, 60, 0.5]],
    ...posed("spin", "Right hand spinning"), ...posed("pass", "Right hand at the pass"), ...posed("catch", "Left hand")]],
  ["knuckle", "Lightning: knuckle roll", KNUCKLE as unknown as Pose, [
    ["appear", "Spark appears (s)", [0.05, 1, 0.01]], ["turn", "Hand turns over (s)", [0.05, 1, 0.01]], ["hop", "Knuckle to knuckle (s, six hops)", [0.04, 0.5, 0.005]], ["snap", "Snaps shut (s)", [0.05, 0.6, 0.01]], ["burst", "Open burst (s)", [0.05, 1, 0.01]], ["back", "Back to rest (s)", [0.05, 1, 0.01]],
    ["size", "Spark size", [0.3, 3, 0.05]], ["lift", "Hop height (m)", [0, 0.08, 0.002]], ["height", "Above the knuckles (m)", [0, 0.05, 0.001]], ["min", "Seconds between, by itself: least", [1, 30, 0.5]], ["max", "Seconds between: most", [1, 60, 0.5]],
    ...posed("palm", "Spark in the palm"), ...posed("roll", "Rolling on the knuckles"), ...posed("open", "Burst")]],
);
const IDLES: Record<string, Idle> = { spearTwirl: SPEAR_IDLE, knuckle: SPARK_IDLE };
const AXES = ["x", "y", "z"] as const;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const list = (x: any[]): any[] => x.map(c => (Array.isArray(c) ? list(c) : r3(c)));
export const plain = (p: Pose): any => Object.fromEntries(Object.entries(p).map(([k, x]) => [k, x instanceof THREE.Vector3 ? [r3(x.x), r3(x.y), r3(x.z)] : Array.isArray(x) ? list(x) : typeof x === "object" ? plain(x) : r3(x)]));
/** Numbers of a saved list into a pose's, lists within lists too; what is missing or not a number stays. */
function fill(x: any[], s: unknown) { if (Array.isArray(s)) s.forEach((c: unknown, i: number) => { if (i >= x.length) return; if (Array.isArray(x[i])) fill(x[i], c); else if (Number.isFinite(c)) x[i] = c; }); }
export function write(p: Pose, saved: any) {
  if (!saved || typeof saved !== "object") return;
  for (const [k, x] of Object.entries(p)) {
    const s = saved[k];
    if (x instanceof THREE.Vector3) { if (Array.isArray(s) && s.length === 3 && s.every(Number.isFinite)) x.fromArray(s); }
    else if (Array.isArray(x)) fill(x, s);
    else if (typeof x === "object") write(x, s);
    else if (Number.isFinite(s)) p[k] = s;
  }
}
export const poseJSON = () => JSON.stringify(Object.fromEntries(POSES.map(([name, , pose]) => [name, plain(pose)])));
/** What is kept in the browser: only the values that differ from the defaults, so that defaults changed later still show. */
export function savedJSON() {
  const out: any = {}, defaults = loadPoses();
  POSES.forEach(([name, , pose], i) => { const now = plain(pose), was = defaults[i] ?? {}, d: any = {}; for (const k of Object.keys(now)) if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) d[k] = now[k]; if (Object.keys(d).length) out[name] = d; });
  return JSON.stringify(out);
}
/** Hand poses are those with curls: they have the finger-by-finger layer. */
export const isHand = (fields: Field[]) => fields.some(f => f[0] === "curl");
let poseDefaults: any[] | undefined;
/** Writes what is saved (a string as the panel saves it; null: nothing is) over the poses. */
export function followSaved(text: string | null) {
  try { const saved = text ? JSON.parse(text) : undefined; POSES.forEach(([name, , pose], i) => { write(pose, poseDefaults?.[i]); if (saved) write(pose, saved[name]); }); } catch { /* not ours */ }
}
/** Takes the poses' defaults (what hands.ts and cards.ts start with), then writes the saved ones over them; gives the defaults, in POSES' order. */
export function loadPoses() {
  if (!poseDefaults) {
    for (const [, , pose, fields] of POSES) if (isHand(fields)) fingerLayer(pose as unknown as Fingers);
    const defaults = POSES.map(([, , pose]) => plain(pose)); poseDefaults = defaults;
    // Values kept by the old store (every pose whole) come over once, but not the Spirit Blade's, whose defaults have moved since.
    let text = localStorage.getItem(POSE_STORE), moved = false;
    if (text === null) { const old = localStorage.getItem("neon.pose.1"); if (old) { try { const o = JSON.parse(old); for (const k of Object.keys(o)) if (k.startsWith("sword")) delete o[k]; text = JSON.stringify(o); moved = true; } catch { /* not ours */ } } }
    followSaved(text); if (moved) localStorage.setItem(POSE_STORE, savedJSON());
  }
  return poseDefaults;
}

export function tune(town: Town) {
  const look = { ...LOOK, ...(() => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } })() } as typeof LOOK;
  const apply = () => { REFLECT.strength.value = look.reflect; REFLECT.rough.value = look.reflectBlur; BAKED.strength.value = look.baked; Object.assign(STORM, { on: look.storm, min: look.stormMin, max: look.stormMax, flash: look.stormFlash, bolt: look.stormBolt, thunder: look.thunder }); town.exposure = look.exposure; (world.lamps as any).value = look.neon; (world.boards as any).value = look.boards; HANDS.bright.value = look.hands; HANDS.apart = look.handsApart; HANDS.reach = look.handsReach; HANDS.size.value = look.handsSize; SKY.cityGlow = look.cityGlow; RAIN.opacity.value = look.rainOpacity; RAIN.bright.value = look.rainBright; GRADE.amount.value = look.cyber; BLUR.amount.value = look.blur; localStorage.setItem(STORE, JSON.stringify(look)); };
  apply();
  const poseDefaults = loadPoses();
  const savePose = () => { localStorage.setItem(POSE_STORE, savedJSON()); };

  const panel = document.createElement("section"); panel.id = "tune"; panel.className = "panel side"; panel.hidden = true;
  panel.innerHTML = `<b>Look</b>`;
  const out = document.createElement("code");
  const show = () => { out.textContent = JSON.stringify(look); };
  /* Every slider can be set back from its value: Reset calls these. */ const refresh: (() => void)[] = [];
  const slider = (into: HTMLElement, label: string, [min, max, step]: Range, get: () => number, set: (x: number) => void, tight = false) => {
    const row = document.createElement("label"), name = document.createElement("span"), input = document.createElement("input"), value = document.createElement("input");
    row.className = tight ? "row tight" : "row"; name.textContent = label; name.className = "name";
    const digits = step >= 1 ? 0 : step < 0.01 ? 3 : 2, put = () => { input.value = String(get()); value.value = get().toFixed(digits); };
    Object.assign(input, { type: "range", min, max, step }); Object.assign(value, { type: "number", className: "value", min, max, step }); put();
    input.addEventListener("input", () => { set(Number(input.value)); value.value = Number(input.value).toFixed(digits); });
    /* Typed in: taken on Enter or on leaving the box, kept within the slider's range. */ value.addEventListener("change", () => { const x = value.valueAsNumber; if (Number.isFinite(x)) set(Math.min(max, Math.max(min, x))); put(); });
    row.append(name, value, input); into.append(row); refresh.push(put);
  };
  const section = (title: string, id: string) => {
    const box = document.createElement("details"), head = document.createElement("summary"); box.name = "tune"; box.dataset.id = id; box.dataset.title = title; head.textContent = title; box.append(head); panel.append(box); return box;
  };
  const button = (label: string, act: (b: HTMLButtonElement) => void) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", () => act(b)); return b; };
  const copied = (b: HTMLButtonElement, text: string) => { const was = b.textContent; void navigator.clipboard?.writeText(text).catch(() => {}); b.textContent = "Copied"; setTimeout(() => { b.textContent = was; }, 1200); };

  GROUPS.forEach(([title, keys]) => {
    const box = section(title, "g:" + title);
    for (const k of keys) slider(box, RANGES[k][0], RANGES[k].slice(1) as Range, () => look[k], x => { look[k] = x; apply(); show(); });
    /* The pause menu steps aside, so that it is seen. */ if (keys.includes("storm")) box.append(button("Strike now", () => { const menu = document.querySelector<HTMLElement>("#pause"); if (menu) { menu.style.visibility = "hidden"; setTimeout(() => { if (!PREVIEW.state) menu.style.visibility = ""; }, 6000); } (globalThis as any).NEON_STORM?.strike(); }));
  });
  // Holding the hands in one state while they are tuned: the pause menu steps aside so they can be seen.
  const holds: HTMLButtonElement[] = [], hold = (state: typeof PREVIEW.state, shown?: HTMLButtonElement) => { stopLoop(); PREVIEW.state = state; if (!state) SWORD.preview = ""; if (!state) { BOW_STATE.freeze = BOW_STATE.freezeLoose = -1; BOW_STATE.show = -1; CARD.scrub = -1; CARD.moment = -1; CARD.looping = false; SPEAR_IDLE.scrub = SPARK_IDLE.scrub = -1; } const menu = document.querySelector<HTMLElement>("#pause"); if (menu) menu.style.visibility = state ? "hidden" : ""; for (const b of holds) b.classList.toggle("on", shown ? b === shown : !state && b.dataset.state === ""); };
  /** The scrub slider's value, and where in the flourish each of its poses is seen. */
  let scrub = 0; const at = (name: string) => { const m = flourishMarks(); return name === "cardToss" ? m.toss * 0.98 : name === "cardCatch" ? (m.catch + m.twirl) / 2 : name === "cardTwirl" ? m.twirl + (m.back - m.twirl) * 0.65 : m.back + (m.settle - m.back) * 0.84; };
  /** Holds a throw at a section's own moment, or runs it on and on. */
  const throwShow = (name: string, label: string, state: string) => {
    CARD.looping = name === "cardMotion" && !!state; CARD.momentPower = label.endsWith("fan") ? 1 : 0;
    CARD.momentStyle = name === "cardChest" || name === "cardSweep" || label.startsWith("Play B") ? 1 : 0;
    CARD.moment = !state ? -1 : name === "cardCock" ? throwRelease(0) - CARD_MOTION.snap : name === "cardThrow" ? throwRelease(0) : name === "cardFollow" ? throwRelease(0) + CARD_MOTION.follow + CARD_MOTION.hold * 0.5 : name === "cardChest" ? throwRelease(0, 1) - CARD_MOTION.sweepSnap : name === "cardSweep" ? throwRelease(0, 1) : name === "cardMotion" ? 0 : -1;
  };
  const fold = (into: HTMLElement, title: string) => { const box = document.createElement("details"), head = document.createElement("summary"); head.textContent = title; box.append(head); into.append(box); return box; };
  /** One folding list per digit: its three joints, its splay, and for the thumb its swing. */
  const fingerSliders = (into: HTMLElement, pose: Required<Fingers>) => {
    const all = fold(into, "Fingers, joint by joint");
    DIGITS.forEach((digit, d) => {
      const box = fold(all, digit), joints = pose.joints[d];
      JOINTS.forEach((joint, k) => slider(box, `${digit}: ${joint}`, BEND, () => joints[k], v => { joints[k] = v; savePose(); }));
      if (d) slider(box, `${digit}: splay (+ to thumb)`, SIDE, () => pose.splay[d], v => { pose.splay[d] = v; savePose(); });
      else {
        slider(box, "Thumb: swing to palm", SWUNG, () => pose.swing, v => { pose.swing = v; savePose(); });
        slider(box, "Thumb: swing sideways (+ out)", SWUNG, () => pose.splay[0], v => { pose.splay[0] = v; savePose(); });
      }
    });
  };
  let swept = 0;
  for (const [pname, title, pose, fields] of POSES) {
    const box = section(title, pname);
    const row = document.createElement("div"); row.className = "preview"; row.append(Object.assign(document.createElement("i"), { textContent: "Hold the hands:" }));
    const cards = pname.startsWith(CARD_SECTION), flourish = ["cardToss", "cardCatch", "cardTwirl", "cardBack"].includes(pname);
    if (pname.startsWith("sword")) {
      row.firstChild!.textContent = "Show:";
      for (const [label, what] of [["Off", ""], ["Idle", "idle"], ["Cut 1", "cut1"], ["Cut 2", "cut2"], ["Cut 3", "cut3"], ["Charge", "charge"], ["Release", "release"]]) {
        const b = button(label, () => { if (what) SPELL.current = 3; SWORD.preview = what; CARD.scrub = CARD.moment = -1; hold(what ? "hold" : "", b); });
        b.dataset.state = what; holds.push(b); row.append(b);
      }
      if (pname === "swordGlass") row.append(button("Cut the world", () => (globalThis as any).NEON_SWORD?.glass()));
    }
    const burst = pname === "cardBurst", states: [string, typeof PREVIEW.state][] = burst ? [["Off", ""], ["Show a hit", "hold"], ["Show a kill", "hold"]] : !cards ? [["Off", ""], ["Charging", "charge"], ["Release", "push"]] : flourish ? [["Off", ""], ["Show this moment", "hold"]] : pname === "cardFlourish" ? [["Off", ""], ["Play flourish", "hold"]] : pname === "cardHold" ? [["Off", ""], ["Holding", "hold"]] : pname === "cardCock" ? [["Off", ""], ["Wind-up", "hold"]] : pname === "cardThrow" ? [["Off", ""], ["Release", "hold"]] : pname === "cardFollow" ? [["Off", ""], ["Follow-through", "hold"]] : pname === "cardChest" ? [["Off", ""], ["Set", "hold"]] : pname === "cardSweep" ? [["Off", ""], ["Release", "hold"]] : pname === "cardMotion" ? [["Off", ""], ["Play A tap", "hold"], ["Play A fan", "hold"], ["Play B tap", "hold"], ["Play B fan", "hold"]] : [["Off", ""], ["Fan", "charge"]];
    if (pname === "flyer") {
      // Not the hands' business: bring one in and have it do each thing.
      row.firstChild!.textContent = "Try:";
      for (const what of ["spawn", "dive", "scream", "climb", "kill", "clear"]) row.append(button(what[0].toUpperCase() + what.slice(1), () => { const F = (globalThis as any).NEON_FLYERS; F?.[what](); if (what === "clear") F?.resume(); }));
    }
    const idle = IDLES[pname], bowed = pname.startsWith("bow") || pname.startsWith("arrow");
    if (pname === "bowCarry") {
      // Carried: shown walking or running while you stand.
      for (const [label, show] of [["Off", -1], ["Walking", 0], ["Running", 1]] as const) {
        const b = button(label, () => { SPELL.current = 1; hold(show >= 0 ? "hold" : "", b); BOW_STATE.freeze = BOW_STATE.freezeLoose = -1; BOW_STATE.aim = 0; BOW_STATE.show = show; });
        b.dataset.state = show >= 0 ? "hold" : ""; holds.push(b); row.append(b);
      }
    } else if (bowed) {
      // The bow held at a moment of the draw.
      for (const [label, draw, after] of [["Off", -1, -1], ["Nock", 0, -1], ["Half draw", 0.5, -1], ["Full draw", 1, -1], ["Release", -1, 0.06], ["Flat full draw", 1, -1]] as const) {
        const state = label === "Off" ? "" : "hold", b = button(label, () => { if (state) SPELL.current = 1; CARD.scrub = CARD.moment = -1; hold(state, b); BOW_STATE.freeze = draw; BOW_STATE.freezeLoose = after; /* A flat section shows the flat shot. */ BOW_STATE.flat = BOW_STATE.flatWant = state && (pname.endsWith("Flat") || label.startsWith("Flat")) ? 1 : 0; if (!state) { BOW_STATE.up = 0; BOW_STATE.loose = 9; } });
        b.dataset.state = state; holds.push(b); row.append(b);
      }
    } else if (idle) {
      // An idle: play it through, or hold it at any moment.
      let seen = 0;
      const off = button("Off", b => { idle.scrub = -1; idle.t = -1; hold("", b); }), play = button("Play", b => { SPELL.current = idle.spell; SPEAR_IDLE.scrub = SPARK_IDLE.scrub = -1; idle.play = true; hold("hold", b); });
      off.dataset.state = ""; play.dataset.state = "hold"; holds.push(off, play); row.append(off, play); box.append(row); hold("");
      slider(box, "Scrub (start to end)", [0, 1, 0.005], () => seen, v => { seen = v; SPELL.current = idle.spell; hold("hold"); idle.scrub = v; });
    } else for (const [label, state] of pname.startsWith("sword") || pname === "flyer" ? [] : states) {
      const b = button(label, () => { /* A section shows its own spell. */ if (state) SPELL.current = cards ? 2 : pname.startsWith("spear") ? 1 : 0; CARD.scrub = flourish && state ? at(pname) : -1; if (pname === "cardFlourish" && state) CARD.play = true; throwShow(pname, label, state); hold(state, b); if (burst && state) (globalThis as any).NEON_CARDS?.preview(label === "Show a kill"); });
      b.dataset.state = state; holds.push(b); row.append(b);
    }
    if (!idle) { box.append(row); hold(""); }
    if (pname === "cardFlourish") slider(box, "Scrub the flourish (start to end)", [0, 1, 0.005], () => scrub, v => { scrub = v; SPELL.current = 2; CARD.scrub = v; hold("hold"); });
    if (pname === "cardMotion") {
      // Which throw a cast takes.
      const turns = document.createElement("div"); turns.className = "preview"; turns.append(Object.assign(document.createElement("i"), { textContent: "A cast throws:" }));
      const picks = ["Alternate (A, B, A…)", "Only flick", "Only sweep"].map((label, i) => button(label, () => { CARD_MOTION.which = i; savePose(); mark(); }));
      const mark = () => picks.forEach((b, i) => b.classList.toggle("on", i === CARD_MOTION.which));
      turns.append(...picks); box.append(turns); mark(); refresh.push(mark);
      slider(box, "Scrub the previewed throw (start to end)", [0, 1, 0.005], () => swept, v => { swept = v; SPELL.current = 2; CARD.looping = false; CARD.moment = v * throwSeconds(CARD.momentPower, CARD.momentStyle); hold("hold"); });
    }
    for (const [key, label, ranges, names] of fields) {
      const path = key.split("."), prop = path.pop()!, obj = path.reduce((o, k) => o[k] as Pose, pose), x = obj[prop], range = (i: number) => (Array.isArray(ranges[0]) ? (ranges as Range[])[i] : ranges as Range);
      if (x === undefined) continue;
      if (typeof x === "number") { slider(box, label, range(0), () => obj[prop] as number, v => { obj[prop] = v; savePose(); }); continue; }
      const group = document.createElement("div"); group.className = "group"; group.append(Object.assign(document.createElement("i"), { textContent: label })); box.append(group);
      if (x instanceof THREE.Vector3) AXES.forEach((a, i) => slider(group, names?.[i] ?? a, range(i), () => x[a], v => { x[a] = v; savePose(); }, true));
      else (x as number[]).forEach((_, i) => slider(group, names?.[i] ?? String(i), range(i), () => (x as number[])[i], v => { (x as number[])[i] = v; savePose(); }, true));
    }
    if (isHand(fields)) fingerSliders(box, pose as unknown as Required<Fingers>);
    /* Only this section, so that what is pasted back is short. */ box.append(button("Copy pose", b => copied(b, JSON.stringify({ [pname]: plain(pose) }))));
  }

  const copy = button("Copy values", b => copied(b, JSON.stringify(look)));
  const reset = button("Back to defaults", () => {
    Object.assign(look, LOOK); apply(); show();
    POSES.forEach(([, , pose], i) => write(pose, poseDefaults[i])); localStorage.setItem(POSE_STORE, "{}");
    for (const put of refresh) put();
  });
  /* The idle card swap, played now as it plays in the game: the flourish section's own Play button, which runs it even while paused. */ const swap = button("Play card swap", () => holds.find(h => h.textContent === "Play flourish")?.click());
  /* The city or a plain backdrop behind the hands. */ const scenery = button(STUDIO.on ? "Background: plain" : "Background: city", b => { STUDIO.on = !STUDIO.on; b.textContent = STUDIO.on ? "Background: plain" : "Background: city"; b.classList.toggle("on", STUDIO.on); });
  /* For tuning in peace: no ghost, brute, Ray or Hulk comes, and those there go. */ let calm = town.studio; const enemies = button(calm ? "Enemies: off" : "Enemies: on", b => { calm = !calm; b.textContent = calm ? "Enemies: off" : "Enemies: on"; b.classList.toggle("on", calm); const G = (globalThis as any).NEON_GHOSTS, B = (globalThis as any).NEON_BRUTES, F = (globalThis as any).NEON_FLYERS, H = (globalThis as any).NEON_TANKS; if (calm) { G?.clear?.(); B?.clear?.(); F?.clear?.(); H?.clear?.(); } else { G?.resume?.(); B?.resume?.(); F?.resume?.(); H?.resume?.(); } });
  /* A Hulk to practise on: the others go, and it stands still ahead and never attacks. */ const dummy = button("Training Hulk", () => { if (!calm) enemies.click(); (globalThis as any).NEON_TANKS?.dummy(); });
  /* The posing page: the joints dragged on the hand itself. What it saves shows here at once. */ const posing = button("Pose hands…", () => { window.open("pose.html", "neon-pose"); });
  /* The page is the browser's: ThreeRT opens no second window. */ if ((globalThis as any).ThreeRT) posing.hidden = true;
  addEventListener("storage", e => { if (e.key !== POSE_STORE) return; followSaved(e.newValue); for (const put of refresh) put(); });
  const foot = document.createElement("div"); foot.className = "foot"; foot.append(enemies, dummy, scenery, swap, copy, reset);
  enemies.classList.toggle("on", calm);
  /* Every effect, idle and held pose is dropped (game.ts). */ const clearAll = () => { hold(""); SPEAR_IDLE.t = SPARK_IDLE.t = -1; (globalThis as any).NEON_CLEAR?.(); };
  addEventListener("keydown", e => { if (e.code !== "Backspace" || e.repeat || !DEV || (e.target as HTMLElement | null)?.matches?.("input:not([type=range]), textarea, select, [contenteditable]")) return; e.preventDefault(); clearAll(); });
  const tools = document.createElement("div"); tools.className = "foot"; tools.append(button("Clear effects (Backspace)", b => { clearAll(); b.blur(); }));
  /* The studio: this page without the city, for tuning. What is saved here is what the game reads. */
  if (town.studio) { scenery.hidden = true; panel.hidden = false; tools.append(button("Reload studio", () => location.reload())); }
  else if (!(globalThis as any).ThreeRT) tools.append(button("Open studio…", () => { window.open("?studio", "neon-studio"); }));
  show(); document.body.append(panel);
  arrange(panel, [tools, foot], out, { studio: town.studio, hold: () => hold("") });
  /* With the look's groups under Hands, where it is used. */ panel.querySelector('[data-id="g:Hands"]')!.append(posing);
  if (town.studio) { panel.classList.add("studio"); FX.frame.push(() => clearOfPanel(town.camera, panel)); }
  return { look, apply, toggle: () => { panel.hidden = !panel.hidden; if (panel.hidden) hold(""); } };
}
