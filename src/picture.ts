// From the scene's light to the screen: the scene at the size that `hybrid.renderScale` says, put together over time to
// that of the window; then a camera: its meter, the glare of its lens, its white, its film and the crispness it gives a picture.
import * as THREE from "three/webgpu";
import { float, log2, luminance, max, mix, mrt, output, pass, screenSize, smoothstep, uniform, uv, vec2, vec3, vec4, velocity, uvec2, screenCoordinate, hash, sin, cos, atan, fract, exp, time, floor, step } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { ssr } from "three/addons/tsl/display/SSRNode.js";
import { dot, getNormalFromDepth, getViewPosition, normalize, pow, sample } from "three/tsl";
import { world } from "./material.ts";
import { createExposureMeter, createMotionResolve, createWhiteBalance } from "@threert/three/hybrid";

/** Fitted to what 65 photographs of Tokyo streets measure - how bright their darkest, middle and brightest parts are, how
 *  strong their colours, how much there is to see at each size - by the same numbers of 24 views of ours that were chosen by chance. */
export const CAMERA = {
  /** What the meter makes of the middle of a picture, and how far it goes there from the exposure for open ground: 0 not at all, 1 all the way. */ key: 0.282, adapt: 0.72,
  /** How much its parts are evened out against each other. */ local: 0.34, /** And how much more what lies far below the rest, from so many stops on: a camera of today shows the underside of a bridge from the street, not a black hole. */ lift: 0.5, from: 1.2,
  /** The film: contrast round middle grey, the light that is white on it, how late it bends towards that, and what is black. */ contrast: 1.75, white: 1.95, shoulder: 0.885, black: 0.021,
  /** Share of the film that sees the colours one by one: they go deeper in the dark and pale in the light. */ each: 0.58, saturation: 1.04, /** How much deeper it shows weak colours: a wall that is nearly grey is cream or blue on a photograph, and what is red is no redder. */ faint: 1.5, warm: -0.068, tint: 0.036,
  /** Sunlight is yellow and shade is blue, but a camera's picture of them is nearly grey: how much of a weak cast it takes away, and up to which (in stops between blue and red). */ even: 0.08, cast: 0.45, /** The same for what is bluish: shade. */ shade: 0.38,
  /** And in the dark, where a street's shade lies and its sky does not: photographs show asphalt in the shade as grey as in the sun (0.05 stops between red and blue in the middle of 46), and the film deepens what cast is left. The green goes up with it, or grey comes out purple. */ deep: 0.85, reach: 1.25,
  /** And how much of the cast that all of the picture has: a street that lies in the shade comes out grey as well. */ balance: 0.55,
  /** How far fine detail is brought out against what is round it. */ crisp: 1.3, /** Light that the lens scatters. */ glow: 0.03, /** Noise of the sensor, in steps of L*: where nothing is to be seen a photograph has 0.4 to 0.7. */ grain: 0.55, /** Noise in its colours, in steps of a* and b*, in blots of three pixels: flat grey has 0.6 to 0.8 of it on a photograph. */ blots: 0.75,
};
/** A grade a game may lay over the film (src/neon/tune.ts): shadows towards one colour, what is bright towards another. 0 leaves TokyoRT as it was. */
export const GRADE = { amount: uniform(0), shadows: uniform(new THREE.Color(0.2, 0.75, 1)), lights: uniform(new THREE.Color(1, 0.3, 0.8)) };
/** Reflections of the street in what is wet and faces up, traced in the picture (Neon Hollow): how strong, and how rough the water is. */
/** Motion blur from the pass's motion vectors (Neon Hollow): 0 none, 1 as far as things moved in a frame. */
export const BLUR = { amount: uniform(0.35), /** The longest streak, as a share of the picture's width: a flick of the mouse is not a smear. */ most: uniform(0.025) };
/** The air bends round a hand that casts: haze while it gathers, a ring that runs out when it lets go, and the colours part at the edge.
 *  `at` is where, in the picture (0 to 1, y up); `haze` and `ring` how much; `radius` how far the ring has run, as a share of the picture's height. */
export const WARP = { at: uniform(new THREE.Vector2(0.7, 0.25)), haze: uniform(0), ring: uniform(0), radius: uniform(0), split: uniform(0),
  /** A blast somewhere else: its own ring, and the glitch, which tears the picture in bands and blocks round it (0 to 1). */ blast: uniform(new THREE.Vector2(0.5, 0.5)), blastRing: uniform(0), blastRadius: uniform(0), glitch: uniform(0),
  /** Air that shimmers over a fire: where (the middle of it), how much, how big as a share of the picture's height. */ /** A spell gathering, 0 to 1: the edges of the picture darken and lose some colour. */ focus: uniform(0), /** The zone (style rank S and up), 0 to 1, and its colour: focus lines close in from the edges, the edges drain to ink of that colour, the middle grows vivid, and it all beats like a heart. */ zone: uniform(0), zoneTint: uniform(new THREE.Color(1, 0.5, 0.1)), /** The heart's beat in the zone, 0 to 1 (style.ts plays it, in time with the sound of it). */ zoneBeat: uniform(0), /** Aiming down the drawn bow, 0 to 1 (hands.ts): the picture bulges a little like a lens and its edges waver. */ aim: uniform(0), /** A spell gathering in the hand draws the air round it in, 0 to 1. */ suck: uniform(0), /** The player is hurt (0 to 1.5), from which side of the screen (a unit 2D direction, y down), and how long since (s). */ hurt: uniform(0), hurtDir: uniform(new THREE.Vector2(1, 0)), hurtAge: uniform(0), /** Water on the lens while Rain Spear gathers (0 to 1), and the colour its edges go. */ wet: uniform(0), wetTint: uniform(new THREE.Color(0.35, 0.45, 1)), /** Impact frames: 0 or 1 now, whether this frame is the negative, where its lines run from (0 to 1, y down). */ impact: uniform(0), impactFlip: uniform(0), impactAt: uniform(new THREE.Vector2(0.5, 0.5)), /** The player dashes (0 to 1): the picture streaks out from its middle, bows, and its colours part. */ dash: uniform(0), /** Curses on the player, 0 to 1 (game.ts eases them): poison sickens the edges, dizzy doubles and twists the picture, heavy (slowed) smears motion more. */ poison: uniform(0), dizzy: uniform(0), heavy: uniform(0), /** A glitch over the whole picture, as when the player is hit (0 to 1). */ shatter: uniform(0), /** How far the pull reaches (share of the picture's height), and the ball's own radius on screen, inside which nothing bends. */ suckSize: uniform(0.25), ballR: uniform(0), heat: uniform(new THREE.Vector2(0.5, 0.5)), heatAmount: uniform(0), heatSize: uniform(0.2), /** A small quick ripple where a card leaves the hand: where (0 to 1, y down), how far it has run (share of the height), how strong. */ shockAt: uniform(new THREE.Vector2(0.5, 0.5)), shockRadius: uniform(0), shock: uniform(0), /** The picture as a security camera has it (drone.ts, director mode): 0 off, 1 on; its brief glitches, 0 to 1; and no signal at all, 0 or 1. */ cctv: uniform(0), cctvGlitch: uniform(0), cctvLost: uniform(0), /** Spirit Blade gathering (0 to 1): the edges of the picture go warm. */ warm: uniform(0) };
/** The picture itself broken like glass along the cuts that Spirit Blade's full release makes in the world: up to eight straight lines, each `lines[i]` a
 *  point on it (from the middle of the picture, in its heights, y down) and its normal. `count` how many have been drawn
 *  (the one being drawn in part), `split` how far the shards have parted, `fall` how far they have fallen, `flash` a flash. */
export const GLASS_WARP = { lines: Array.from({ length: 8 }, () => uniform(new THREE.Vector4(9, 9, 1, 0))), count: uniform(0), split: uniform(0), fall: uniform(0), flash: uniform(0), strength: uniform(1), /** The bright seam along the cuts, 0 to 1. */ seam: uniform(1), /** Where the picture breaks: round these only, each `xy` from the middle (in heights, y down) and `z` its radius (0: none). */ spots: Array.from({ length: 4 }, () => uniform(new THREE.Vector4(0, 0, 0, 0))) };
/** For each pixel: which side of every cut it lies on names its shard; each shard is read a little turned and shifted. */
let glassNodes: any;
function glass(): { offset: any; apart: any; shade: any; glow: any; amount: any } {
  if (glassNodes) return glassNodes;
  const aspect: any = screenSize.x.div(screenSize.y), p: any = uv().sub(0.5).mul(vec2(aspect, 1)), count: any = GLASS_WARP.count;
  let id: any = float(0), crack: any = float(0), core: any = float(0), nearest: any = float(9);
  GLASS_WARP.lines.forEach((line, i) => {
    const l: any = line, drawn: any = count.sub(i).clamp(0, 1), from: any = p.sub(l.xy), d: any = from.dot(l.zw), along: any = from.x.mul(l.w.negate()).add(from.y.mul(l.z));
    // It streaks across from one side: only what its point has passed is cut.
    const has: any = step(0.001, drawn).mul(step(along, drawn.mul(2.6).sub(1.3))), far: any = d.abs(), fresh: any = drawn.oneMinus().mul(2).add(1);
    id = id.add(step(0, d).mul(step(0.999, drawn)).mul(1 << i));
    crack = crack.add(exp(far.mul(-190).div(fresh)).mul(has)); core = core.add(smoothstep(0.0028, 0.0004, far).mul(has));
    nearest = nearest.min(mix(float(9), far, has));
  });
  // Only round the spots: each shard turns about the middle of the spot it is in.
  let inside: any = float(0), mid: any = vec2(0);
  for (const s of GLASS_WARP.spots) {
    const spot: any = s, r: any = spot.z.max(1e-4), m: any = float(1).sub(smoothstep(r.mul(0.7), r, p.sub(spot.xy).length())).mul(step(0.001, spot.z)), wins: any = step(inside, m);
    mid = mix(mid, spot.xy, wins); inside = inside.max(m);
  }
  const shard: any = id.add(17), h = (k: number): any => hash(shard.mul(31).add(k)), on: any = step(0.001, count).mul(inside), split: any = GLASS_WARP.split.mul(GLASS_WARP.strength), fall: any = GLASS_WARP.fall;
  const turn: any = h(3).sub(0.5).mul(split.mul(0.05).add(fall.mul(0.22))), shift: any = vec2(h(1).sub(0.5), h(2).sub(0.5)).mul(split.mul(0.05)).add(vec2(h(4).sub(0.5).mul(fall.mul(0.07)), fall.mul(fall).mul(h(5).mul(0.22).add(0.08)).negate()));
  const offset: any = vec2(mid.y.sub(p.y), p.x.sub(mid.x)).mul(turn).add(shift).mul(on).div(vec2(aspect, 1));
  const edge: any = smoothstep(0.022, 0, nearest).mul(split.min(1));
  return glassNodes = {
    offset,
    apart: vec2(h(6).sub(0.5), h(7).sub(0.5)).mul(split.mul(0.004).add(edge.mul(0.012))).mul(on),
    // Each shard catches the light its own way.
    shade: mix(float(1), h(8).mul(0.75).add(0.62).mul(fall.mul(0.35).oneMinus()), split.min(1).mul(on)),
    glow: vec3(1.0, 0.36, 0.04).mul(crack.min(1.5).mul(0.85)).add(vec3(1.0, 0.92, 0.75).mul(core.min(1))).mul(GLASS_WARP.strength).mul(GLASS_WARP.seam).mul(on),
    amount: split.mul(0.5).add(edge).min(1).mul(on),
  };
}
/** The warped air behind what cuts it (Sakura Cards): lines on the screen, each from `line.xy` to `line.zw` (x in heights of the picture, y down), and `look`: its strength at each end and its half width at each end. */
export const SLICES = Array.from({ length: 10 }, () => ({ line: uniform(new THREE.Vector4()), look: uniform(new THREE.Vector4(0, 0, 0.01, 0.01)) }));
/** The same for Spirit Blade: along its smears and behind its waves. */
export const SWORD_SLICES = Array.from({ length: 12 }, () => ({ line: uniform(new THREE.Vector4()), look: uniform(new THREE.Vector4(0, 0, 0.01, 0.01)) }));
/** How the air is bent along the lines (in heights of the picture), how the colours part there, and how much of it there is: of the lines that cross a pixel, the strongest. */
let sliceNodes: any;
function sliced(): { offset: any; apart: any; amount: any } {
  if (sliceNodes) return sliceNodes;
  const p: any = uv().mul(vec2(screenSize.x.div(screenSize.y), 1)), t: any = time;
  let best: any = float(0), offset: any = vec2(0), apart: any = vec2(0);
  for (const s of [...SLICES, ...SWORD_SLICES]) {
    const line: any = s.line, look: any = s.look, pa: any = p.sub(line.xy), ba: any = line.zw.sub(line.xy), h: any = pa.dot(ba).div(ba.dot(ba).max(1e-6)).clamp(0, 1), d: any = pa.sub(ba.mul(h));
    const wide: any = mix(look.z, look.w, h), k: any = mix(look.x, look.y, h), far: any = d.length().div(wide), fall: any = exp(far.mul(far).negate()).mul(k);
    const n: any = vec2(ba.y.negate(), ba.x).div(ba.length().max(1e-4)), side: any = d.dot(n).div(wide), along: any = pa.dot(ba).div(ba.length().max(1e-4));
    // Pushed apart either side of the cut, like a lens drawn along it, with a fine shimmer running back down it.
    const bend: any = sin(side.mul(2.4)).mul(0.4).add(sin(along.mul(110).sub(t.mul(40)).add(side.mul(2))).mul(0.14)).mul(fall).mul(wide);
    const wins: any = step(best, fall);
    offset = mix(offset, n.mul(bend), wins); apart = mix(apart, n.mul(fall.mul(wide).mul(0.11)), wins); best = max(best, fall);
  }
  return sliceNodes = { offset, apart, amount: best.min(1) };
}
/** Spirit Blade's tears in space, one along each cut in the world: `line` on the screen from `line.xy` to `line.zw` (x in heights
 *  of the picture, y down), `look`: strength, seconds since it was made, half width (in heights). */
export const CUT_TEARS = Array.from({ length: 16 }, () => ({ line: uniform(new THREE.Vector4()), look: uniform(new THREE.Vector4(0, 0, 0.05, 0)) }));
/** The sphere of bent space round each enemy the release cuts: `xy` on the screen (as CUT_TEARS), `z` its radius, `w` its strength. */
export const CUT_SPHERES = Array.from({ length: 4 }, () => uniform(new THREE.Vector4()));
/** Along a tear the two sides of the picture slide past each other and are drawn apart, ripples run out from it, and the colours part. */
let tearNodes: any;
function tears(): { offset: any; apart: any; amount: any } {
  if (tearNodes) return tearNodes;
  const p: any = uv().mul(vec2(screenSize.x.div(screenSize.y), 1));
  let offset: any = vec2(0), apart: any = vec2(0), most: any = float(0);
  for (const s of CUT_TEARS) {
    const line: any = s.line, look: any = s.look, pa: any = p.sub(line.xy), ba: any = line.zw.sub(line.xy), long: any = ba.length().max(1e-4), way: any = ba.div(long), n: any = vec2(way.y.negate(), way.x);
    const h: any = pa.dot(ba).div(long.mul(long)), ends: any = smoothstep(0, 0.12, h).mul(smoothstep(1, 0.88, h));
    const d: any = pa.dot(n), far: any = d.abs().div(look.z), side: any = step(0, d).mul(2).sub(1), fall: any = exp(far.mul(-1.6)).mul(ends).mul(look.x);
    const ripple: any = sin(far.mul(7).sub(look.y.mul(42))).mul(exp(far.mul(-0.7))).mul(ends).mul(look.x);
    // Where tears cross, the strongest has the pixel: added up they would crumple the picture.
    const wins: any = step(most, fall);
    offset = mix(offset, way.mul(side.mul(fall).mul(0.03)).add(n.mul(side.mul(fall).mul(-0.012).add(ripple.mul(side).mul(0.006)))), wins);
    apart = mix(apart, n.mul(fall.mul(0.005)), wins);
    most = most.max(fall);
  }
  // A lens of bent space: what is behind it is drawn towards its middle, with a ripple on its skin.
  for (const s of CUT_SPHERES) {
    const ball: any = s, q: any = p.sub(ball.xy), d: any = q.length().max(1e-4), r: any = ball.z.max(1e-4), u: any = d.div(r), out: any = q.div(d), here: any = step(0.001, ball.z);
    const lens: any = sin(u.clamp(0, 1).mul(Math.PI)), skin: any = exp(u.sub(1).mul(11).pow(2).negate()), ripple: any = sin(u.mul(26).sub((time as any).mul(31))).mul(0.35).add(1);
    offset = offset.add(out.mul(r.mul(lens.mul(-0.11)).add(skin.mul(ripple).mul(0.012))).mul(ball.w).mul(here));
    apart = apart.add(out.mul(skin.mul(0.006).add(lens.mul(0.0015))).mul(ball.w).mul(here));
    most = most.max(skin.add(lens.mul(0.4)).mul(ball.w).mul(here));
  }
  return tearNodes = { offset, apart, amount: most.mul(1.4).min(1) };
}
/** Water on the lens: one layer of round drops in a grid of `cells` to the screen's height, some columns sliding down (+y) with a trail. */
function drops(cells: number, speed: number, seed: number): { bend: any; mask: any; rim: any; dark: any; light: any } {
  const q: any = uv().mul(vec2(screenSize.x.div(screenSize.y), 1)).mul(cells), col: any = floor(q.x), own: any = hash(col.add(seed)), moving: any = step(0.55, own), t: any = time;
  const s: any = vec2(q.x, q.y.add(8000).sub(t.mul(own.mul(speed)).add(sin(t.mul(2.3).add(col)).mul(0.08 * speed)).mul(moving))), id: any = floor(s), f: any = fract(s).sub(0.5), n: any = id.x.mul(8191).add(id.y).mul(3).add(seed);
  const h0: any = hash(n), h1: any = hash(n.add(1)), here: any = step(h0.add(0.001), WARP.wet.mul(speed ? 0.2 : 0.16)), r: any = mix(float(0.1), float(0.36), h1.mul(h1).mul(h1));
  const mid: any = vec2(hash(n.add(2)).sub(0.5), fract(h1.mul(7.3)).sub(0.5)).mul(r.mul(-2).add(1)), away: any = f.sub(mid), flat: any = away.div(r), /* Heavier at the bottom, never quite round. */ d: any = vec2(flat.x.mul(float(1.12).sub(flat.y.mul(0.28))), flat.y.mul(0.86).add(flat.x.mul(flat.x).mul(flat.y).mul(0.2))), len: any = d.length(), mask: any = smoothstep(1, 0.82, len).mul(here);
  const up: any = away.y.negate(), trail: any = smoothstep(r.mul(0.45), r.mul(0.1), away.x.abs()).mul(step(0, up)).mul(smoothstep(0.6, 0, up)).mul(here).mul(speed ? moving : float(0)).mul(mask.oneMinus());
  // A drop is a small lens: what is behind it comes through upside down and a little larger.
  const bend: any = d.mul(r).mul(-1.25).mul(mask).add(vec2(away.x.mul(-1.6), 0).mul(trail)).div(cells), edge: any = smoothstep(0.55, 1, len).mul(mask), spot: any = d.sub(vec2(-0.35, -0.45));
  return { bend, mask: mask.max(trail.mul(0.6)), rim: d.mul(edge), dark: edge, light: exp(spot.dot(spot).mul(-22)).mul(mask).add(smoothstep(0.45, 0.85, d.y).mul(mask).mul(0.35)) };
}
/** The wet lens (WARP.wet): two layers of drops, and frosted glass towards the edges. */
let wetNodes: any;
function lens(): { offset: any; mask: any; apart: any; dark: any; light: any; edge: any } {
  if (wetNodes) return wetNodes;
  const aspect: any = screenSize.x.div(screenSize.y), big = drops(12, 0.9, 17), small = drops(30, 0, 91), free: any = big.mask.oneMinus(), mask: any = big.mask.add(small.mask.mul(free));
  const edge: any = smoothstep(0.34, 0.98, uv().sub(0.5).mul(vec2(aspect, 1)).length()).mul(WARP.wet), at: any = uvec2(screenCoordinate.xy.div(2)), seed: any = at.y.mul(4099).add(at.x);
  const frost: any = vec2(hash(seed), hash(seed.add(7777777))).sub(0.5).mul(0.0045).mul(edge).mul(mask.oneMinus());
  return wetNodes = { offset: big.bend.add(small.bend.mul(free)).div(vec2(aspect, 1)).add(frost), mask, apart: big.rim.add(small.rim.mul(free)).mul(0.005), dark: big.dark.add(small.dark.mul(free)), light: big.light.add(small.light.mul(free)), edge };
}
/** The security camera's look (WARP.cctv): how far its wide lens bows the picture, how far red and blue part (share of the width), how dark its scan lines are, its noise, and how dark its corners go. */
export const CCTV_LOOK = { distort: 0.12, chroma: 0.0022, scan: 0.2, noise: 0.07, vignette: 0.65, /** How many rows of pixels the camera has, top to bottom: an old one has few. */ lines: uniform(300) };
/** The bar that rolls up a glitching feed, 0 to 1. */
function rollBar(): any { const t: any = time, d: any = fract(uv().y.add(t.mul(0.55))).sub(0.5).div(0.05); return exp(d.mul(d).negate()).mul(WARP.cctvGlitch); }
/** Where the camera's lens reads from: bowed (the middle larger, the corners where they were), and in a glitch torn in horizontal bands. */
function lensed(q: any): any {
  const aspect: any = screenSize.x.div(screenSize.y), c: any = q.sub(0.5), w: any = c.mul(vec2(aspect, 1)), r2: any = w.dot(w).div(aspect.mul(aspect).add(1).mul(0.25));
  const bowed: any = c.mul(float(1).sub(r2.oneMinus().mul(WARP.cctv).mul(CCTV_LOOK.distort))).add(0.5);
  const g: any = WARP.cctvGlitch, t: any = time, tick: any = floor(t.mul(18)).mod(997), band: any = floor(uv().y.mul(26)).add(tick.mul(61)), line: any = floor(screenCoordinate.y.div(3)).add(tick.mul(1301));
  const slip: any = step(float(1).sub(g.mul(0.5)), hash(band)).mul(hash(band.add(7001)).sub(0.5).mul(0.14)), jitter: any = hash(line).sub(0.5).mul(0.009);
  const read: any = bowed.add(vec2(slip.add(jitter).mul(g).add(rollBar().mul(0.018)), 0)), cells: any = (vec2 as any)(CCTV_LOOK.lines.mul(aspect), CCTV_LOOK.lines);
  // Its few pixels: each the same all over.
  return mix(read, floor(read.mul(cells)).add(0.5).div(cells), step(0.5, WARP.cctv));
}
/** The security camera's picture over the finished one: nearly grey with a green cast, black crushed, lamps lifted, scan lines, noise, dark corners; and static where there is no signal. */
function feed(c: any): any {
  const l: any = luminance(c), grey: any = mix(vec3(l), c, 0.14), crushed: any = max(grey.sub(0.004), 0), toned: any = crushed.mul(crushed.mul(0.9).add(1.12)).mul(vec3(0.9, 1.05, 0.95)).add(vec3(0.0016, 0.0032, 0.0024));
  const t: any = time, frame: any = floor(t.mul(24)).mod(997), lines: any = sin(uv().y.mul(CCTV_LOOK.lines).mul(Math.PI * 2)).mul(0.5).add(0.5).mul(CCTV_LOOK.scan).oneMinus();
  const corner: any = smoothstep(0.42, 1.08, uv().sub(0.5).mul(vec2(screenSize.x.div(screenSize.y), 1)).length()).mul(CCTV_LOOK.vignette).oneMinus();
  const two: any = floor(uv().mul((vec2 as any)(CCTV_LOOK.lines.mul(screenSize.x.div(screenSize.y)), CCTV_LOOK.lines))), grain: any = hash(two.y.mul(4096).add(two.x).add(frame.mul(7919))).sub(0.5).mul(CCTV_LOOK.noise).mul(l.add(0.012).sqrt());
  const seen: any = max(toned.add(grain).add(rollBar().mul(0.06)).mul(lines).mul(corner), 0);
  // No signal: coarse static, bluish, with its lines and a slow dark band.
  const three: any = floor(screenCoordinate.xy.div(3)), snow: any = hash(three.y.mul(4096).add(three.x).add(frame.mul(15731))), row: any = hash(three.y.add(frame.mul(3571))), slow: any = smoothstep(0, 0.35, fract(uv().y.sub(t.mul(0.3))));
  const none: any = vec3(0.7, 0.85, 1.2).mul(snow.mul(snow).mul(0.2).add(0.006)).mul(row.mul(0.6).add(0.7)).mul(slow.mul(0.45).add(0.55));
  return mix(mix(c, seen, WARP.cctv), none, WARP.cctvLost);
}
/** Where to read the picture from, bent by WARP. */
let warpedNode: any;
function warped(): any {
  if (warpedNode) return warpedNode;
  const p: any = uv(), aspect: any = screenSize.x.div(screenSize.y), d: any = p.sub(WARP.at).mul(vec2(aspect, 1)), r: any = d.length().max(1e-4), dir: any = d.div(r), t: any = time;
  const clear: any = smoothstep(WARP.ballR.mul(1.15), WARP.ballR.mul(1.9), r), near: any = exp(r.mul(r).mul(-45)).mul(clear), wobble: any = vec2(sin(p.y.mul(90).add(t.mul(7)).add(sin(p.x.mul(40).sub(t.mul(3))).mul(2))), sin(p.x.mul(70).sub(t.mul(6)).add(sin(p.y.mul(55).add(t.mul(4))).mul(2)))).mul(0.006).mul(near).mul(WARP.haze);
  const band: any = r.sub(WARP.radius).div(0.05), ring: any = dir.mul(exp(band.mul(band).negate())).mul(WARP.ring).mul(-0.012);
  const e: any = p.sub(WARP.blast).mul(vec2(aspect, 1)), er: any = e.length().max(1e-4), eband: any = er.sub(WARP.blastRadius).div(0.07), shock: any = e.div(er).mul(exp(eband.mul(eband).negate())).mul(WARP.blastRing).mul(-0.025);
  // Drawn in: the picture round the ball read from further out (so it looks pulled in), in ripples that run inward, turning a little.
  const spread: any = r.div(WARP.suckSize), zone: any = exp(spread.mul(spread).negate()).mul(clear).mul(WARP.suck), ripple: any = sin(r.div(WARP.suckSize).mul(14).add(t.mul(12))).mul(0.4).add(0.6);
  const pull: any = dir.mul(zone.mul(ripple).mul(0.012)).add(vec2(dir.y.negate(), dir.x).mul(zone.mul(0.005)));
  const c0: any = p.sub(0.5).mul(vec2(aspect, 1)), side: any = c0.normalize().dot(WARP.hurtDir).mul(0.5).add(0.5), rim: any = smoothstep(0.15, 0.85, c0.length()).mul(side.mul(0.7).add(0.3)).mul(WARP.hurt);
  const sting: any = vec2(sin(p.y.mul(38).add(t.mul(9))), sin(p.x.mul(31).sub(t.mul(7)))).mul(0.006).mul(rim).add(c0.mul(rim.mul(-0.02)));
  const aimed: any = p.sub(0.5).mul(c0.dot(c0).sub(0.3).mul(WARP.aim).mul(0.06)).add(vec2(sin(p.y.mul(60).add(t.mul(5))), sin(p.x.mul(50).sub(t.mul(4)))).mul(0.0025).mul(smoothstep(0.35, 0.9, c0.length())).mul(WARP.aim));
  const tear: any = torn(), bow: any = p.sub(0.5).mul(c0.dot(c0).sub(0.3).mul(WARP.dash).mul(0.09));
  const hh: any = p.sub(WARP.heat).mul(vec2(aspect, 1)).div(vec2(WARP.heatSize.mul(0.7), WARP.heatSize.mul(1.3))), over: any = exp(hh.dot(hh).negate()).mul(WARP.heatAmount);
  const shimmer: any = vec2(sin(p.y.mul(160).sub(t.mul(12)).add(sin(p.x.mul(70).add(t.mul(2))).mul(2.5))), sin(p.x.mul(110).add(t.mul(6)).add(sin(p.y.mul(90).sub(t.mul(9)))))).mul(0.0011).mul(over);
  // Dizzy: the middle of the picture turns a little one way and the other.
  const swirl: any = vec2(c0.y.negate(), c0.x).mul(exp(c0.dot(c0).mul(-3)).mul(sin(t.mul(1.1))).mul(0.085).mul(WARP.dizzy)).div(vec2(aspect, 1));
  const at: any = p.sub(WARP.shockAt).mul(vec2(aspect, 1)), ar: any = at.length().max(1e-4), aband: any = ar.sub(WARP.shockRadius).div(0.028), burst: any = at.div(ar).mul(exp(aband.mul(aband).negate())).mul(WARP.shock).mul(-0.022);
  return warpedNode = lensed(p.add(swirl).add(wobble.add(ring).add(shock).add(pull).add(burst).add(sliced().offset).add(tears().offset).div(vec2(aspect, 1))).add(tear.offset).add(shimmer).add(sting).add(lens().offset).add(bow).add(aimed).add(glass().offset));
}
/** Darker and paler towards the edges, as WARP.focus says. */
function framed(c: any): any {
  const d: any = uv().sub(0.5).mul(vec2(screenSize.x.div(screenSize.y), 1)), edge: any = smoothstep(0.3, 0.95, d.length()).mul(WARP.focus);
  const side: any = d.normalize().dot(WARP.hurtDir).mul(0.5).add(0.5), beat: any = sin(WARP.hurtAge.mul(9)).mul(0.25).add(0.75), pain: any = smoothstep(0.1, 0.8, d.length()).mul(side.mul(0.75).add(0.25)).mul(WARP.hurt).mul(beat).min(1);
  const hurtful: any = mix(c, vec3(luminance(c)).mul(vec3(1.5, 0.22, 0.26)).add(vec3(0.22, 0.0, 0.02)), pain.mul(0.85));
  const seen: any = mix(hurtful, mix(hurtful, vec3(luminance(hurtful)), 0.35).mul(0.55), edge);
  // Through water: the edges go towards WARP.wetTint and darker, the drops have a dark rim and a glint.
  const water: any = lens(), tinted: any = mix(seen, vec3(luminance(seen)).mul(WARP.wetTint).mul(1.7).add((WARP.wetTint as any).mul(0.025)), water.edge.mul(0.7)).mul(water.edge.mul(-0.35).add(1));
  // A dash: streaks of light from the middle, outwards.
  const turn: any = atan(d.y, d.x).mul(19).add(64), spoke: any = floor(turn).add(floor((time as any).mul(30)).mul(131)), streak: any = step(0.72, hash(spoke)).mul(smoothstep(0.5, 0.1, fract(turn).sub(0.5).abs())).mul(smoothstep(0.3, 0.85, d.length())).mul(WARP.dash);
  const warmth: any = smoothstep(0.22, 0.95, d.length()).mul(WARP.warm), heated: any = mix(tinted, vec3(luminance(tinted)).mul(vec3(2.1, 0.8, 0.22)).add(vec3(0.05, 0.012, 0)), warmth.mul(0.75));
  return zoned(poisoned(heated.mul(water.dark.mul(-0.28).add(1)).add(vec3(0.5, 0.6, 0.8).mul(water.light.mul(0.35))).add(heated.mul(water.mask.mul(0.22))).add(vec3(0.35, 0.6, 0.9).mul(streak.mul(0.15)))));
}
/** The zone (WARP.zone): what the player sees deep in a fight. Only arithmetic in the pass that is drawn anyway: no extra samples. */
function zoned(c: any): any {
  const e: any = uv().sub(0.5).mul(2).length(), z: any = WARP.zone, beat: any = WARP.zoneBeat, l: any = luminance(c);
  // The edges: colour drains and they darken a little, closing in on each beat of the heart; the middle is a touch more vivid.
  const reach: any = smoothstep(float(0.7).sub(beat.mul(0.22)), 1.45, e).mul(z.mul(0.7).add(beat.mul(0.3))).min(1);
  const vivid: any = mix(vec3(l), c, float(1).add(z.mul(0.25)));
  const drained: any = mix(vec3(l), vec3(l).mul(WARP.zoneTint), 0.25).mul(0.6);
  return mix(vivid, drained, reach.mul(0.8));
}
/** Poison (WARP.poison): colour drains, and a green and violet sickness creeps in from the edges in veins, throbbing 1.2 times a second. */
function poisoned(c: any): any {
  const d: any = uv().sub(0.5).mul(vec2(screenSize.x.div(screenSize.y), 1)), r: any = d.length(), a: any = atan(d.y, d.x), t: any = time;
  const throb: any = sin(t.mul(7.54)).mul(0.22).add(0.78), reach: any = r.add(sin(a.mul(7).add(t.mul(0.9))).mul(0.045)).add(sin(a.mul(13).sub(t.mul(0.6))).mul(0.03)), edge: any = smoothstep(0.28, 0.92, reach).mul(WARP.poison);
  const net: any = sin(d.x.mul(23).add(sin(d.y.mul(17).add(t.mul(0.7))).mul(2.6))).add(sin(d.y.mul(29).add(sin(d.x.mul(19).sub(t.mul(0.5))).mul(2.6)))), vein: any = smoothstep(0.42, 0.02, net.abs()).mul(smoothstep(0.34, 0.95, reach)).mul(WARP.poison).mul(throb);
  const tint: any = mix(vec3(0.16, 0.62, 0.1), vec3(0.42, 0.08, 0.6), smoothstep(-0.5, 0.5, sin(a.mul(3).add(t.mul(0.45))))), pale: any = mix(c, vec3(luminance(c)).mul(vec3(0.9, 1.08, 0.85)), WARP.poison.mul(0.4));
  const sick: any = mix(pale, vec3(luminance(pale)).mul(tint).mul(2.2).add(tint.mul(0.07)), edge.mul(throb).mul(0.92)).mul(edge.mul(throb).mul(-0.35).add(1));
  return mix(sick, tint.mul(0.012), vein.mul(0.7));
}
/** Where the second picture of double vision lies from the first: slowly round in a circle. */
function double(): any { const t: any = time; return vec2(cos(t.mul(1.9)), sin(t.mul(2.3)).mul(0.65)).mul(WARP.dizzy.mul(0.024)); }
/** The glitch, as a bad signal tears a picture. A new tear twenty-four times a second, and each its own mix: strips that slip
 *  along lines, columns or a slant; a smear of one column's or row's pixels; a strip shown twice; the picture losing its vertical hold.
 *  Red and blue come apart from green, each tear in its own direction. WARP.glitch is strongest round the blast; WARP.shatter is everywhere. */
let tornNode: any;
function torn(): { offset: any; shift: any; lines: any; strength: any } {
  if (tornNode) return tornNode;
  const p: any = uv(), aspect: any = screenSize.x.div(screenSize.y), e: any = p.sub(WARP.blast).mul(vec2(aspect, 1)), er: any = e.length(), t: any = time;
  const tick: any = floor(t.mul(24)), g: any = max(WARP.glitch.mul(exp(er.mul(er).mul(-5)).mul(0.85).add(0.15)), WARP.shatter), on: any = step(0.12, g), one = (k: number): any => hash(tick.add(k * 7919));
  // Which way the strips lie this time: along the lines (45%), upright (25%) or on a slant.
  const kind: any = one(1), col: any = step(0.45, kind).mul(step(kind, 0.7)), slant: any = step(0.7, kind), lie: any = col.oneMinus(), lean: any = step(0.5, one(2)).mul(2).sub(1).mul(one(3).mul(0.5).add(0.25)).mul(slant);
  const across: any = p.x.mul(mix(lean, float(1), col)).add(p.y.mul(lie)).add(2), along: any = vec2(lie, mix(lean.negate(), float(1), col));
  const coarse: any = floor(across.mul(mix(float(6), float(18), one(4)))).add(tick.mul(37)), fine: any = floor(across.mul(mix(float(60), float(170), one(5)))).add(tick.mul(211));
  const band: any = step(float(1).sub(g.mul(0.5)), hash(coarse)), line: any = step(float(1).sub(g.mul(0.28)), hash(fine.add(50021)));
  const slip: any = hash(coarse.add(5003)).sub(0.5).mul(0.075).mul(band).add(hash(fine.add(2003)).sub(0.5).mul(0.024).mul(line)).mul(g);
  // Smear: in half of them a row of the screen where one column's pixels are dragged sideways, else pixels that run down as if sorted.
  const x0: any = one(6).mul(0.7), y0: any = one(7).mul(0.85), sideways: any = step(0.5, one(8)), smearOn: any = on.mul(step(0.3, one(9)));
  const row: any = step(y0, p.y).mul(step(p.y, y0.add(g.mul(one(10)).mul(0.09)))).mul(step(x0, p.x)).mul(step(p.x, x0.add(0.45))).mul(sideways);
  const thread: any = floor(p.x.mul(screenSize.x).div(3)), top: any = y0.add(hash(thread.add(tick.mul(3))).mul(0.06)), fall: any = step(top, p.y).mul(step(p.y, top.add(hash(thread.mul(7).add(3)).mul(g).mul(0.28)))).mul(step(x0, p.x)).mul(step(p.x, x0.add(0.3))).mul(sideways.oneMinus());
  const smear: any = vec2(x0.sub(p.x).mul(row), top.sub(p.y).mul(fall)).mul(smearOn);
  // A strip shown twice.
  const y1: any = one(11).mul(0.9), tall: any = one(12).mul(0.06).add(0.03), twice: any = step(y1, p.y).mul(step(p.y, y1.add(tall))).mul(step(0.65, one(13))).mul(on);
  // Loss of vertical hold: the picture rolls up, with the dark bar between two frames.
  const rolls: any = step(0.45, g).mul(step(0.8, one(14))), roll: any = one(15).mul(0.2).add(0.04).mul(rolls), seam: any = p.y.sub(roll.oneMinus()).div(0.014), bar: any = exp(seam.mul(seam).negate()).mul(rolls);
  const rolled: any = fract(p.y.add(roll)).sub(p.y).mul(rolls);
  // Every line of the screen its own small slip, and the whole picture's shake.
  const scan: any = floor(p.y.mul(screenSize.y)), jitter: any = step(float(1).sub(g.mul(0.35)), hash(scan.add(tick.mul(1301)))).mul(hash(scan.mul(3).add(tick)).sub(0.5)).mul(0.011).mul(g).mul(lie);
  const shake: any = vec2(one(16).sub(0.5), one(17).sub(0.5)).mul(0.01).mul(g);
  const offset: any = along.mul(slip).add(smear).add(vec2(jitter, rolled.sub(tall.mul(twice)))).add(shake);
  const drift: any = sin(t.mul(37)).mul(0.35).add(0.65), turn: any = hash(coarse.add(9001)).mul(6.283), split: any = band.max(line).max(twice);
  const shift: any = along.mul(drift.mul(0.0035)).add(vec2(cos(turn), sin(turn)).mul(split.mul(0.013))).mul(g);
  // Faint dark scan lines, the odd bright one, and the sync bar.
  const lines: any = sin(p.y.mul(screenSize.y).mul(1.5708)).mul(0.5).add(0.5).mul(0.12).mul(g).sub(line.mul(0.25).mul(g)).add(bar.mul(0.85));
  return tornNode = { offset, shift, lines, strength: g.min(1) };
}
/** An impact frame: ink and paper only, the outlines kept so what is struck still reads, speed lines bursting from WARP.impactAt; WARP.impactFlip gives the negative. */
function struck(colour: any, light: any): any {
  const aspect: any = screenSize.x.div(screenSize.y), at: any = warped(), px: any = vec2(1.9).div(screenSize), log = (o: any): any => log2(luminance(light.sample(at.add(o)).rgb).max(1e-4));
  const here: any = log(vec2(0, 0)), line: any = step(1.5, here.sub(log(vec2(px.x, 0))).abs().add(here.sub(log(vec2(0, px.y))).abs())), tone: any = step(0.055, luminance(colour));
  const d: any = uv().sub(WARP.impactAt).mul(vec2(aspect, 1)), r: any = d.length(), turn: any = atan(d.y, d.x).div(6.2832).add(0.5).mul(150), spoke: any = floor(turn).add(floor((time as any).mul(30)).mul(157));
  const wedge: any = fract(turn).sub(0.5).abs(), ray: any = step(0.55, hash(spoke)).mul(step(wedge, smoothstep(0, 0.6, r.sub(hash(spoke.add(71)).mul(0.35).add(0.1))).mul(0.5)));
  const ink: any = max(mix(tone, tone.oneMinus(), line).sub(ray).abs(), smoothstep(0.075, 0.03, r.add(hash(spoke).mul(0.03))));
  return mix(colour, vec3(mix(float(0.004), float(0.86), mix(ink, ink.oneMinus(), WARP.impactFlip))), WARP.impact);
}
/** The cuts over the finished picture, and the flash. */
function broken(c: any): any { const g = glass(); return mix(c.mul(g.shade).add(g.glow), vec3(1.0, 0.82, 0.55), GLASS_WARP.flash.mul(0.85)); }
export const REFLECT = { strength: uniform(1), rough: uniform(0.12) };
/** Motion blur: samples along the motion, shortened to BLUR.most, each pixel starting at another point between them so that what is left of the steps is grain, which the temporal filter takes away. */
function blurred(light: any, velocity: any): any {
  const N = 10, v: any = velocity.xy.mul(BLUR.amount.mul(WARP.heavy.add(1))).toVar(), len: any = v.length(), moved: any = v.mul((BLUR.most as any).div(len.max(1e-5)).min(1)), j: any = hash(uvec2(screenCoordinate.xy).x.add(uvec2(screenCoordinate.xy).y.mul(4099)));
  const from: any = warped(), short: any = moved.add(from.sub(0.5).mul(WARP.dash.mul(0.13))); let sum: any = vec3(0); for (let k = 0; k < N; k++) sum = sum.add(light.sample(from.sub(short.mul(j.add(k).div(N).sub(0.5)))).rgb);
  return sum.div(N);
}
export type PictureOptions = Partial<typeof CAMERA> & { /** Screen-space reflections on wet ground: for a browser, which traces no rays. */ reflections?: boolean; /** Blur what moves across the picture. */ motionBlur?: boolean; /** The light itself, for fitting the camera. */ raw?: boolean };
export class Picture {
  /** No two cameras agree on what is white: how much more red, green and blue this one sees. */ readonly own = uniform(new THREE.Vector3(1, 1, 1));
  private readonly pipeline: THREE.RenderPipeline; private readonly view: ReturnType<typeof pass>; private readonly meter: ReturnType<typeof createExposureMeter>; private readonly balance: ReturnType<typeof createWhiteBalance>; private readonly resolve: ReturnType<typeof createMotionResolve>; private readonly level = uniform(1); private readonly bias = uniform(1); private readonly frame = uniform(0, "uint"); /** 1 by day, 0 at night. */ private readonly day = uniform(1); /** The colour of the light, as far as the camera takes it for white. */ private readonly white = uniform(new THREE.Vector3(1, 1, 1));
  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, options: PictureOptions = {}) {
    const { key, adapt, local, contrast: a, white: hi, shoulder, black, each, saturation, faint, warm, tint, crisp, glow, grain, blots, even: greyed, cast, shade, deep, reach, balance, lift, from } = { ...CAMERA, ...options };
    const view = this.view = pass(scene, camera); view.setMRT(mrt({ output, velocity }));
    this.resolve = createMotionResolve(view.getTextureNode(), view.getTextureNode("depth"), view.getTextureNode("velocity"), camera);
    const light = this.resolve.getTextureNode(); this.camera = camera;
    // What is wet and faces up mirrors what is on the screen: normals from the depth, rays marched through it at half size.
    let mirrored: any = vec3(0);
    if (options.reflections) {
      const depth: any = view.getTextureNode("depth"), inverse: any = uniform(camera.projectionMatrixInverse), normal: any = getNormalFromDepth(uv(), depth.value, inverse), /* What SSR samples at the places it tries: a normal it can read anywhere. */ /* What is within 1.2 m of the eye is the hands and what they hold, which are not out in the street: no ray stops on them (a hit needs a normal facing the ray, and they have none), so the water shows the street behind them, and they mirror nothing themselves. */ near: any = (at: any) => step(-1.2, getViewPosition(at, depth.sample(at).r, inverse).z), normals: any = (sample as any)((at: any) => getNormalFromDepth(at, depth.value, inverse).mul(near(at).oneMinus())), up: any = smoothstep(0.86, 0.97, dot(normal, this.up)), wet: any = (world.wet as any).mul(up).mul(near(uv()).oneMinus());
      const traced: any = ssr(view.getTextureNode(), depth, normals, { metalnessNode: wet, roughnessNode: REFLECT.rough, camera }); traced.resolutionScale = 0.5; traced.maxDistance.value = 90; traced.thickness.value = 0.8; traced.quality.value = 0.55;
      const toEye: any = normalize(getViewPosition(uv(), depth.sample(uv()).r, inverse)).negate(), fresnel: any = pow(dot(normal, toEye).clamp(0, 1).oneMinus(), 3).mul(0.85).add(0.15);
      mirrored = traced.rgb.mul(wet).mul(fresnel).mul(REFLECT.strength);
    } this.meter = createExposureMeter(light, { middleGrey: 0.2, minimum: 0.12, maximum: 128, brighten: 0.5, dim: 0.22 }); this.balance = createWhiteBalance(light, { strength: balance, limit: 0.7, settle: 0.8, reference: this.white.z.div(this.white.x) as any });
    // Equal steps for 16 stops, from 2^-10 to 2^6 times the grey of open ground.
    if (options.raw) { this.pipeline = new THREE.RenderPipeline(renderer, vec4(log2(light.rgb.mul(this.level).div(this.white).max(1e-5)).add(10).div(16).clamp(0, 1), 1)); this.pipeline.outputColorTransform = false; return; }
    // `level` is the exposure of open ground at this hour. At night what is dark stays so.
    const by = (day: number, night: number) => mix(float(night), float(day), this.day), /* At night it does not go as far: what is dark stays so. */ whole: any = this.meter.gain.min(by(128, 24)), evened: any = this.meter.localGain({ strength: Math.max(local, 1e-3), shadows: 3, highlights: 1.4 }).div(this.meter.gain), parts = evened.mul((log2 as any)(evened).div(Math.max(local, 1e-3)).sub(from).clamp(0, 5).mul(this.day.mul(lift)).exp2());
    const gain = whole.mul(parts).mul(this.level.div(whole).pow(by(1 - adapt, 0.62))).mul(this.bias).mul(key / 0.2), bent: any = options.motionBlur ? blurred(light, view.getTextureNode("velocity")) : light.sample(warped()).rgb, apart: any = uv().sub(WARP.at).mul(WARP.split.mul(0.006)).mul(exp(uv().sub(WARP.at).length().mul(uv().sub(WARP.at).length()).mul(-6))).add(torn().shift).add(uv().sub(0.5).mul(WARP.shatter.mul(0.016).add(WARP.dash.mul(0.006)))).add(lens().apart).add(double().mul(0.25)).add(sliced().apart.add(tears().apart).div(vec2(screenSize.x.div(screenSize.y), 1))).add(glass().apart).add(vec2(WARP.cctv.mul(CCTV_LOOK.chroma).add(WARP.cctvGlitch.mul(0.01)), 0)), parted: any = vec3((light as any).sample(warped().add(apart)).r, bent.g, (light as any).sample(warped().sub(apart)).b), seen = framed(mix(mix(bent, parted, WARP.split.add(torn().strength.mul(3)).add(WARP.hurt.mul(0.7)).add(lens().mask).add(sliced().amount).add(tears().amount).add(glass().amount).add(WARP.dash.mul(0.2)).add(WARP.dizzy.mul(0.35)).add(WARP.cctv).min(1)), (light as any).sample(warped().add(double())).rgb, WARP.dizzy.mul(0.4)).add(mirrored.mul(torn().strength.mul(-0.8).add(1))).mul(gain).mul(float(1).sub(torn().lines))), shines = (glow ? seen.add(bloom(vec4(seen.min(24), 1), glow, 0.55, 1.1).rgb) : seen).div(this.white).mul(mix(vec3(1), this.balance.gain, this.day)).mul(this.own).mul(vec3(1 + warm, 1 - tint, 1 - warm));
    // Through (black, 0), middle grey and (white, 1), with a toe and a shoulder: the curve of T. Lottes, "Advanced Techniques and Optimization of HDR Color Pipelines", GDC 2016.
    const mid = 0.18, A = hi ** (a * shoulder), M = mid ** (a * shoulder), b = (hi ** a * mid - mid ** a) / ((A - M) * mid), c = (A * mid ** a - hi ** a * M * mid) / ((A - M) * mid), stretch = mid / (mid - black);
    // No `Fn` round this: the renderer looks for the scene's pass in what the picture is made of, and does not look into functions.
    const px = vec2(1).div(screenSize), at = (x: number, y: number) => log2(luminance((light as any).sample(uv().add(px.mul(vec2(x, y)))).rgb).max(1e-5)), edge: any = log2(luminance(light.rgb).max(1e-5)).mul(4).sub(at(1, 0)).sub(at(-1, 0)).sub(at(0, 1)).sub(at(0, -1)).mul(crisp / 4), /* As far as a camera takes it: the grain of a wall comes out, and a leaf against the sky gets no more than a thin rim. */ sharp = edge.div(edge.div(0.42).pow2().add(1).sqrt()).exp2();
    /* No colour is so pure that the other layers of the film see nothing of it: what shines strongly goes pale, not garish. */
    const dark: any = smoothstep(0.34, 0.09, luminance(shines)), leans: any = (log2 as any)(shines.z.max(1e-5).div(shines.x.max(1e-5))), /* More of the blue than of the yellow, and nothing of what is blue itself: a street in the shade is grey on a photograph, its sky is not. */ back: any = leans.clamp(-cast, 0).mul(greyed / 2).add(mix(leans.clamp(0, cast * 1.3).mul(shade / 2).mul(smoothstep(1.7, 0.7, leans)), leans.clamp(0, reach).mul(deep / 2).mul(smoothstep(2.3, 1.3, leans)), dark)).mul(this.day), /* Its edges are those of the picture where nothing has moved it: not where it is torn, streaked or seen through a drop. */ pure = shines.mul(vec3(back.exp2(), back.mul(dark).mul(0.24).exp2(), back.negate().exp2())).mul(mix(sharp, float(1), max(torn().strength, lens().mask).max(WARP.dash).max(WARP.dizzy).min(1))), lit: any = max(mix(pure, vec3(luminance(pure)), 0.08).sub(black), 1e-6).mul(stretch), grey: any = luminance(lit), x: any = vec4(lit, grey).pow(a), y: any = x.div(x.pow(shoulder).mul(b).add(c)).min(1), full: any = lit.mul(y.w.div(grey)), peak: any = max(full.x, full.y, full.z, 1), /* What is brighter than the film can show in its own colour goes pale. */ even = mix(vec3(1), full.div(peak), float(1).div(peak)), toned = mix(even, y.xyz, each);
    const top: any = max(toned.x, max(toned.y, toned.z)).max(1e-4), pale: any = smoothstep(0.42, 0.08, top.sub(toned.x.min(toned.y).min(toned.z)).div(top)), film: any = max(mix(vec3(luminance(toned)), toned, (mix as any)(float(saturation), float(saturation * faint), pale)), 0), Y: any = luminance(film), spot = uvec2(screenCoordinate.xy), seed = spot.y.mul(8192).add(spot.x).add(this.frame.mul(15731743)), one = (i: number) => hash(seed.add(i * 536870923 >>> 0)), noise = one(0).add(one(1)).add(one(2)).sub(1.5).mul(2);
    // A sensor sees one colour at a time and guesses the others from what is round it, so its noise in them is wider than its noise in the light. Red goes up as green goes down: the light stays.
    const wide: any = screenCoordinate.xy.div(3), corner: any = uvec2(wide.floor()), into: any = wide.fract(), ease: any = into.mul(into).mul(into.mul(-2).add(3)), blot = (k: number) => { const v = (i: number, j: number) => hash(corner.y.add(j).mul(8192).add(corner.x.add(i)).add(this.frame.mul(9973341)).add(k * 715827883 >>> 0)); return (mix as any)((mix as any)(v(0, 0), v(1, 0), ease.x), (mix as any)(v(0, 1), v(1, 1), ease.x), ease.y).sub(0.5).mul(5.3 * blots); };
    const root: any = Y.max(1e-4).pow(-1 / 3), reds: any = blot(1).mul(0.0188).mul(root), blues: any = blot(2).mul(0.015).mul(root), grainy: any = film.mul(vec3(1, 1, 1).add(vec3(reds, reds.mul(-0.3), blues).mul(Y.mul(-0.6).add(1))));
    const L: any = luminance(grainy), graded: any = mix(grainy, grainy.mul(mix(GRADE.shadows as any, GRADE.lights as any, smoothstep(0.05, 0.6, L)).mul(1.6)), (GRADE.amount as any).mul(smoothstep(0.0, 0.04, L)));
    this.pipeline = new THREE.RenderPipeline(renderer, vec4((max as any)(feed(broken(struck(graded, light))).add(noise.mul(by(1, 1.7)).mul(grain * 3 / 116).mul(Y.pow(2 / 3)).mul(Y.mul(-0.55).add(1))), 0), 1));
  }
  /** Up, as the camera sees it: for what faces up. */ private readonly up = uniform(new THREE.Vector3(0, 1, 0)); private camera!: THREE.Camera;
  /** Draws the scene with a share of the window's pixels along each edge, where nothing else does that. What is put together over time still has all of them. */
  set share(s: number) { this.view.setResolutionScale(s); }
  /** The exposure and white stay as they are (a flash of lightning, neon/storm.ts): it is not made up for, and leaves nothing behind. */ still = false;
  /** After a cut: nothing of the last picture is worth keeping. */
  reset() { this.meter.reset(); this.balance.reset(); this.resolve.reset(); }
  /** `light`: what falls on open ground. */
  render(dt: number, level: number, bias: number, night = 0, light?: THREE.Color) {
    if (light) { const grey = Math.max(1e-6, 0.2126 * light.r + 0.7152 * light.g + 0.0722 * light.b), /* A camera takes the colour of a day's light for white, and half of what the evening adds to it. */ to = (v: number) => { const e = Math.log(Math.max(1e-3, v / grey)), all = Math.max(-0.18, Math.min(0.18, e)); return Math.exp((all + (e - all) * 0.45) * (1 - night)); }; this.white.value.set(to(light.r), to(light.g), to(light.b)); }
    this.up.value.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse); this.frame.value = (this.frame.value + 1) % 65536; this.level.value = level; this.day.value = 1 - night; this.bias.value = bias; this.meter.advance(this.still ? 0 : dt); this.balance.advance(this.still ? 0 : dt); this.pipeline.render();
  }
}
