// From the scene's light to the screen: the scene at the size that `hybrid.renderScale` says, put together over time to
// that of the window; then a camera: its meter, the glare of its lens, its white, its film and the crispness it gives a picture.
import * as THREE from "three/webgpu";
import { float, log2, luminance, max, mix, mrt, output, pass, screenSize, smoothstep, uniform, uv, vec2, vec3, vec4, velocity, uvec2, screenCoordinate, hash, sin, exp, time, floor, step } from "three/tsl";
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
  /** Air that shimmers over a fire: where (the middle of it), how much, how big as a share of the picture's height. */ /** A spell gathering, 0 to 1: the edges of the picture darken and lose some colour. */ focus: uniform(0), /** A spell gathering in the hand draws the air round it in, 0 to 1. */ suck: uniform(0), /** The player is hurt (0 to 1.5), from which side of the screen (a unit 2D direction, y down), and how long since (s). */ hurt: uniform(0), hurtDir: uniform(new THREE.Vector2(1, 0)), hurtAge: uniform(0), /** How far the pull reaches (share of the picture's height), and the ball's own radius on screen, inside which nothing bends. */ suckSize: uniform(0.25), ballR: uniform(0), heat: uniform(new THREE.Vector2(0.5, 0.5)), heatAmount: uniform(0), heatSize: uniform(0.2) };
/** Where to read the picture from, bent by WARP. */
function warped(): any {
  const p: any = uv(), aspect: any = screenSize.x.div(screenSize.y), d: any = p.sub(WARP.at).mul(vec2(aspect, 1)), r: any = d.length().max(1e-4), dir: any = d.div(r), t: any = time;
  const clear: any = smoothstep(WARP.ballR.mul(1.15), WARP.ballR.mul(1.9), r), near: any = exp(r.mul(r).mul(-45)).mul(clear), wobble: any = vec2(sin(p.y.mul(90).add(t.mul(7)).add(sin(p.x.mul(40).sub(t.mul(3))).mul(2))), sin(p.x.mul(70).sub(t.mul(6)).add(sin(p.y.mul(55).add(t.mul(4))).mul(2)))).mul(0.006).mul(near).mul(WARP.haze);
  const band: any = r.sub(WARP.radius).div(0.05), ring: any = dir.mul(exp(band.mul(band).negate())).mul(WARP.ring).mul(-0.012);
  const e: any = p.sub(WARP.blast).mul(vec2(aspect, 1)), er: any = e.length().max(1e-4), eband: any = er.sub(WARP.blastRadius).div(0.07), shock: any = e.div(er).mul(exp(eband.mul(eband).negate())).mul(WARP.blastRing).mul(-0.025);
  // Drawn in: the picture round the ball read from further out (so it looks pulled in), in ripples that run inward, turning a little.
  const spread: any = r.div(WARP.suckSize), zone: any = exp(spread.mul(spread).negate()).mul(clear).mul(WARP.suck), ripple: any = sin(r.div(WARP.suckSize).mul(14).add(t.mul(12))).mul(0.4).add(0.6);
  const pull: any = dir.mul(zone.mul(ripple).mul(0.012)).add(vec2(dir.y.negate(), dir.x).mul(zone.mul(0.005)));
  const c0: any = p.sub(0.5).mul(vec2(aspect, 1)), side: any = c0.normalize().dot(WARP.hurtDir).mul(0.5).add(0.5), rim: any = smoothstep(0.15, 0.85, c0.length()).mul(side.mul(0.7).add(0.3)).mul(WARP.hurt);
  const sting: any = vec2(sin(p.y.mul(38).add(t.mul(9))), sin(p.x.mul(31).sub(t.mul(7)))).mul(0.006).mul(rim).add(c0.mul(rim.mul(-0.02)));
  const tear: any = torn(), slide: any = tear.slide;
  const hh: any = p.sub(WARP.heat).mul(vec2(aspect, 1)).div(vec2(WARP.heatSize.mul(0.7), WARP.heatSize.mul(1.3))), over: any = exp(hh.dot(hh).negate()).mul(WARP.heatAmount);
  const shimmer: any = vec2(sin(p.y.mul(160).sub(t.mul(12)).add(sin(p.x.mul(70).add(t.mul(2))).mul(2.5))), sin(p.x.mul(110).add(t.mul(6)).add(sin(p.y.mul(90).sub(t.mul(9)))))).mul(0.0011).mul(over);
  return p.add(wobble.add(ring).add(shock).add(pull).div(vec2(aspect, 1))).add(vec2(slide, tear.jump)).add(shimmer).add(sting);
}
/** Darker and paler towards the edges, as WARP.focus says. */
function framed(c: any): any {
  const d: any = uv().sub(0.5).mul(vec2(screenSize.x.div(screenSize.y), 1)), edge: any = smoothstep(0.3, 0.95, d.length()).mul(WARP.focus);
  const side: any = d.normalize().dot(WARP.hurtDir).mul(0.5).add(0.5), beat: any = sin(WARP.hurtAge.mul(9)).mul(0.25).add(0.75), pain: any = smoothstep(0.1, 0.8, d.length()).mul(side.mul(0.75).add(0.25)).mul(WARP.hurt).mul(beat).min(1);
  const hurtful: any = mix(c, vec3(luminance(c)).mul(vec3(1.5, 0.22, 0.26)).add(vec3(0.22, 0.0, 0.02)), pain.mul(0.85));
  return mix(hurtful, mix(hurtful, vec3(luminance(hurtful)), 0.35).mul(0.55), edge);
}
/** The glitch, as a bad signal tears a picture: scan lines go in bands of all heights, which slip sideways, and red and blue come
 *  apart from green along the line, most of all where it tears. Strongest round the blast, a new tear twenty-four times a second. */
function torn(): { slide: any; shift: any; jump: any; lines: any } {
  const p: any = uv(), aspect: any = screenSize.x.div(screenSize.y), e: any = p.sub(WARP.blast).mul(vec2(aspect, 1)), er: any = e.length(), t: any = time;
  const tick: any = floor(t.mul(24)), g: any = WARP.glitch.mul(exp(er.mul(er).mul(-5)).mul(0.85).add(0.15));
  const coarse: any = floor(p.y.mul(mix(float(6), float(16), hash(tick.mul(0.37))))).add(tick.mul(7.1)), fine: any = floor(p.y.mul(mix(float(60), float(180), hash(tick.mul(0.71).add(3))))).add(tick.mul(13.7));
  const band: any = step(float(1).sub(g.mul(0.55)), hash(coarse)), line: any = step(float(1).sub(g.mul(0.3)), hash(fine.add(0.5)));
  // Scan-line jitter: every line of the screen its own small slip, the more of them the stronger it is.
  const scan: any = floor(p.y.mul(screenSize.y)), jitter: any = step(float(1).sub(g.mul(0.4)), hash(scan.add(tick.mul(0.13)))).mul(hash(scan.mul(1.7).add(tick)).sub(0.5)).mul(0.012).mul(g);
  // Horizontal shake of the whole picture, and in a strong glitch a jump, as a picture that loses its hold.
  const shake: any = hash(tick.add(9.1)).sub(0.5).mul(0.012).mul(g), jump: any = step(0.6, g).mul(step(0.55, hash(tick.add(4.4)))).mul(hash(tick.add(6.6)).sub(0.5)).mul(0.035).mul(g);
  const slide: any = hash(coarse.add(5.3)).sub(0.5).mul(0.06).mul(band).add(hash(fine.add(2.1)).sub(0.5).mul(0.018).mul(line)).mul(g).add(jitter).add(shake);
  // Colour drift: red and blue swing apart from green and back, and come furthest apart where the picture tears.
  const drift: any = sin(t.mul(37)).mul(0.35).add(0.65), shift: any = g.mul(float(0.0035).mul(drift).add(band.max(line).mul(0.012)));
  // Faint dark scan lines, and the odd bright one.
  const lines: any = sin(p.y.mul(screenSize.y).mul(1.5708)).mul(0.5).add(0.5).mul(0.12).mul(g).sub(line.mul(0.25).mul(g));
  return { slide, shift, jump, lines };
}
export const REFLECT = { strength: uniform(1), rough: uniform(0.12) };
/** Motion blur: samples along the motion, shortened to BLUR.most, each pixel starting at another point between them so that what is left of the steps is grain, which the temporal filter takes away. */
function blurred(light: any, velocity: any): any {
  const N = 10, v: any = velocity.xy.mul(BLUR.amount).toVar(), len: any = v.length(), short: any = v.mul((BLUR.most as any).div(len.max(1e-5)).min(1)), j: any = hash(uvec2(screenCoordinate.xy).x.add(uvec2(screenCoordinate.xy).y.mul(4099)));
  const from: any = warped(); let sum: any = vec3(0); for (let k = 0; k < N; k++) sum = sum.add(light.sample(from.sub(short.mul(j.add(k).div(N).sub(0.5)))).rgb);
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
      const depth: any = view.getTextureNode("depth"), inverse: any = uniform(camera.projectionMatrixInverse), normal: any = getNormalFromDepth(uv(), depth.value, inverse), /* What SSR samples at the places it tries: a normal it can read anywhere. */ normals: any = (sample as any)((at: any) => getNormalFromDepth(at, depth.value, inverse)), up: any = smoothstep(0.86, 0.97, dot(normal, this.up)), wet: any = (world.wet as any).mul(up);
      const traced: any = ssr(view.getTextureNode(), depth, normals, { metalnessNode: wet, roughnessNode: REFLECT.rough, camera }); traced.resolutionScale = 0.5; traced.maxDistance.value = 90; traced.thickness.value = 0.8; traced.quality.value = 0.55;
      const toEye: any = normalize(getViewPosition(uv(), depth.sample(uv()).r, inverse)).negate(), fresnel: any = pow(dot(normal, toEye).clamp(0, 1).oneMinus(), 3).mul(0.85).add(0.15);
      mirrored = traced.rgb.mul(wet).mul(fresnel).mul(REFLECT.strength);
    } this.meter = createExposureMeter(light, { middleGrey: 0.2, minimum: 0.12, maximum: 128, brighten: 0.5, dim: 0.22 }); this.balance = createWhiteBalance(light, { strength: balance, limit: 0.7, settle: 0.8, reference: this.white.z.div(this.white.x) as any });
    // Equal steps for 16 stops, from 2^-10 to 2^6 times the grey of open ground.
    if (options.raw) { this.pipeline = new THREE.RenderPipeline(renderer, vec4(log2(light.rgb.mul(this.level).div(this.white).max(1e-5)).add(10).div(16).clamp(0, 1), 1)); this.pipeline.outputColorTransform = false; return; }
    // `level` is the exposure of open ground at this hour. At night what is dark stays so.
    const by = (day: number, night: number) => mix(float(night), float(day), this.day), /* At night it does not go as far: what is dark stays so. */ whole: any = this.meter.gain.min(by(128, 24)), evened: any = this.meter.localGain({ strength: Math.max(local, 1e-3), shadows: 3, highlights: 1.4 }).div(this.meter.gain), parts = evened.mul((log2 as any)(evened).div(Math.max(local, 1e-3)).sub(from).clamp(0, 5).mul(this.day.mul(lift)).exp2());
    const gain = whole.mul(parts).mul(this.level.div(whole).pow(by(1 - adapt, 0.62))).mul(this.bias).mul(key / 0.2), bent: any = options.motionBlur ? blurred(light, view.getTextureNode("velocity")) : light.sample(warped()).rgb, apart: any = uv().sub(WARP.at).mul(WARP.split.mul(0.006)).mul(exp(uv().sub(WARP.at).length().mul(uv().sub(WARP.at).length()).mul(-6))).add(vec2(torn().shift, 0)), parted: any = vec3((light as any).sample(warped().add(apart)).r, bent.g, (light as any).sample(warped().sub(apart)).b), seen = framed(mix(bent, parted, WARP.split.add(WARP.glitch.mul(3)).add(WARP.hurt.mul(0.7)).min(1)).add(mirrored).mul(gain).mul(float(1).sub(torn().lines))), shines = (glow ? seen.add(bloom(vec4(seen.min(24), 1), glow, 0.55, 1.1).rgb) : seen).div(this.white).mul(mix(vec3(1), this.balance.gain, this.day)).mul(this.own).mul(vec3(1 + warm, 1 - tint, 1 - warm));
    // Through (black, 0), middle grey and (white, 1), with a toe and a shoulder: the curve of T. Lottes, "Advanced Techniques and Optimization of HDR Color Pipelines", GDC 2016.
    const mid = 0.18, A = hi ** (a * shoulder), M = mid ** (a * shoulder), b = (hi ** a * mid - mid ** a) / ((A - M) * mid), c = (A * mid ** a - hi ** a * M * mid) / ((A - M) * mid), stretch = mid / (mid - black);
    // No `Fn` round this: the renderer looks for the scene's pass in what the picture is made of, and does not look into functions.
    const px = vec2(1).div(screenSize), at = (x: number, y: number) => log2(luminance((light as any).sample(uv().add(px.mul(vec2(x, y)))).rgb).max(1e-5)), edge: any = log2(luminance(light.rgb).max(1e-5)).mul(4).sub(at(1, 0)).sub(at(-1, 0)).sub(at(0, 1)).sub(at(0, -1)).mul(crisp / 4), /* As far as a camera takes it: the grain of a wall comes out, and a leaf against the sky gets no more than a thin rim. */ sharp = edge.div(edge.div(0.42).pow2().add(1).sqrt()).exp2();
    /* No colour is so pure that the other layers of the film see nothing of it: what shines strongly goes pale, not garish. */
    const dark: any = smoothstep(0.34, 0.09, luminance(shines)), leans: any = (log2 as any)(shines.z.max(1e-5).div(shines.x.max(1e-5))), /* More of the blue than of the yellow, and nothing of what is blue itself: a street in the shade is grey on a photograph, its sky is not. */ back: any = leans.clamp(-cast, 0).mul(greyed / 2).add(mix(leans.clamp(0, cast * 1.3).mul(shade / 2).mul(smoothstep(1.7, 0.7, leans)), leans.clamp(0, reach).mul(deep / 2).mul(smoothstep(2.3, 1.3, leans)), dark)).mul(this.day), pure = shines.mul(vec3(back.exp2(), back.mul(dark).mul(0.24).exp2(), back.negate().exp2())).mul(sharp), lit: any = max(mix(pure, vec3(luminance(pure)), 0.08).sub(black), 1e-6).mul(stretch), grey: any = luminance(lit), x: any = vec4(lit, grey).pow(a), y: any = x.div(x.pow(shoulder).mul(b).add(c)).min(1), full: any = lit.mul(y.w.div(grey)), peak: any = max(full.x, full.y, full.z, 1), /* What is brighter than the film can show in its own colour goes pale. */ even = mix(vec3(1), full.div(peak), float(1).div(peak)), toned = mix(even, y.xyz, each);
    const top: any = max(toned.x, max(toned.y, toned.z)).max(1e-4), pale: any = smoothstep(0.42, 0.08, top.sub(toned.x.min(toned.y).min(toned.z)).div(top)), film: any = max(mix(vec3(luminance(toned)), toned, (mix as any)(float(saturation), float(saturation * faint), pale)), 0), Y: any = luminance(film), spot = uvec2(screenCoordinate.xy), seed = spot.y.mul(8192).add(spot.x).add(this.frame.mul(15731743)), one = (i: number) => hash(seed.add(i * 536870923 >>> 0)), noise = one(0).add(one(1)).add(one(2)).sub(1.5).mul(2);
    // A sensor sees one colour at a time and guesses the others from what is round it, so its noise in them is wider than its noise in the light. Red goes up as green goes down: the light stays.
    const wide: any = screenCoordinate.xy.div(3), corner: any = uvec2(wide.floor()), into: any = wide.fract(), ease: any = into.mul(into).mul(into.mul(-2).add(3)), blot = (k: number) => { const v = (i: number, j: number) => hash(corner.y.add(j).mul(8192).add(corner.x.add(i)).add(this.frame.mul(9973341)).add(k * 715827883 >>> 0)); return (mix as any)((mix as any)(v(0, 0), v(1, 0), ease.x), (mix as any)(v(0, 1), v(1, 1), ease.x), ease.y).sub(0.5).mul(5.3 * blots); };
    const root: any = Y.max(1e-4).pow(-1 / 3), reds: any = blot(1).mul(0.0188).mul(root), blues: any = blot(2).mul(0.015).mul(root), grainy: any = film.mul(vec3(1, 1, 1).add(vec3(reds, reds.mul(-0.3), blues).mul(Y.mul(-0.6).add(1))));
    const L: any = luminance(grainy), graded: any = mix(grainy, grainy.mul(mix(GRADE.shadows as any, GRADE.lights as any, smoothstep(0.05, 0.6, L)).mul(1.6)), (GRADE.amount as any).mul(smoothstep(0.0, 0.04, L)));
    this.pipeline = new THREE.RenderPipeline(renderer, vec4((max as any)(graded.add(noise.mul(by(1, 1.7)).mul(grain * 3 / 116).mul(Y.pow(2 / 3)).mul(Y.mul(-0.55).add(1))), 0), 1));
  }
  /** Up, as the camera sees it: for what faces up. */ private readonly up = uniform(new THREE.Vector3(0, 1, 0)); private camera!: THREE.Camera;
  /** Draws the scene with a share of the window's pixels along each edge, where nothing else does that. What is put together over time still has all of them. */
  set share(s: number) { this.view.setResolutionScale(s); }
  /** After a cut: nothing of the last picture is worth keeping. */
  reset() { this.meter.reset(); this.balance.reset(); this.resolve.reset(); }
  /** `light`: what falls on open ground. */
  render(dt: number, level: number, bias: number, night = 0, light?: THREE.Color) {
    if (light) { const grey = Math.max(1e-6, 0.2126 * light.r + 0.7152 * light.g + 0.0722 * light.b), /* A camera takes the colour of a day's light for white, and half of what the evening adds to it. */ to = (v: number) => { const e = Math.log(Math.max(1e-3, v / grey)), all = Math.max(-0.18, Math.min(0.18, e)); return Math.exp((all + (e - all) * 0.45) * (1 - night)); }; this.white.value.set(to(light.r), to(light.g), to(light.b)); }
    this.up.value.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse); this.frame.value = (this.frame.value + 1) % 65536; this.level.value = level; this.day.value = 1 - night; this.bias.value = bias; this.meter.advance(dt); this.balance.advance(dt); this.pipeline.render();
  }
}
