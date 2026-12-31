// The Static Ray: a great ray of light that flies between the buildings, 12 to 30 m over the street. Its wings are sheets of
// rain stretched between torn neon tubes, its edges breaking up in scan-line drift (red and blue come apart from green), and
// a long ribbon of light trails behind it. A faint beam from its belly sweeps the wet street.
// It does three things, each its own function, their numbers in FLYER (F2, "Static Ray"):
//   dive     it drops across the player's place along a line; where its bolts will strike, a lock of light snaps shut on the street
//            under a column of falling scan lines, then lightning comes down, and water, arcs and a scorch are left;
//   scream   it rears up, its light parting into layers, and throws a wedge of torn signal that tears the picture and slows a
//            player who looks at it or is near;
//   climb    hit hard, it goes up fast, flinging water off its wings and leaving copies of its light and torn ribbons behind.
// Felled, it comes apart in shards and beams, into ribbons of light that flutter down in the rain. Spells find it in TARGETS.
// Nothing it throws is drawn round: thin lines, brackets, slivers, scan lines and jagged bolts.
// Everything is made here in code, at the start; no lights of its own (a new light would make every material again).
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { abs, attribute, cos, dot, exp, float, floor, fract, hash as hash0, max, mix, normalView, normalize, positionView, positionWorld, pow, sin, smoothstep, step, time, uniform, uv, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { rand } from "./effects.ts";
import { EYE, FX, SIGNAL, TARGETS, afflict, hit, hurt, impact, inWall, type Target } from "./fx.ts";
import { mixer, play } from "./sound.ts";
import { ARENA } from "./arena.ts";
import type { Game, System } from "./game.ts";

type N = any;
const hash = hash0 as (x: N) => N;

/** Every number of the Static Ray, for tuning (metres, seconds). */
export const FLYER = {
  body: {
    /** Wing tip to wing tip. */ size: 8, glow: 1, /** A tap takes 1, a full charge 3. */ health: 12, /** How near its middle a spell counts as on it (at full size). */ reach: 2.4,
    speed: 8, low: 13, high: 27, /** How far from the middle of the fight it glides. */ roam: 30, flap: 2.3, bank: 1, beam: 0.8, trail: 1,
  },
  arrive: { /** The first one comes after this; the next this long after one falls (and up to half as long again). */ first: 25, again: 40, /** How often there are two. */ pair: 0.2 },
  brain: { /** Between one thing it does and the next. */ rest: 6, /** The share of dives; the rest are screams. */ dives: 0.6 },
  dive: { speed: 17, height: 6.5, drops: 7, spacing: 3.4, warn: 0.8, radius: 1.5, hurt: 0.45, /** The lock on the street: its size (of the burst radius). */ lock: 1, /** The falling scan lines. */ column: 1, /** The lightning's width. */ bolt: 1, /** The height of the water thrown up. */ splash: 1, /** The scorch and steam stay (s). */ scorch: 2.4 },
  scream: { charge: 1.3, pulses: 3, gap: 0.45, glitch: 0.42, slow: 0.55, /** Felt within this, when looked at. */ far: 48, /** Felt within this, looked at or not. */ near: 20, /** How nearly it must be looked at (cosine). */ look: 0.75,
    /** Half the wedge's opening (degrees). */ cone: 17, /** How fast the signal runs out (m/s). */ wave: 34, /** Bars of light standing in its way. */ bars: 16, /** How far its light parts (m). */ split: 2.4, /** A round ripple in the picture too (0: none). */ ripple: 0 },
  climb: { /** A blow as charged as this sends it up; so does this much harm in two seconds. */ power: 0.75, harm: 3.5, height: 38, speed: 17, time: 2.8, /** The torn ribbons. */ ribbons: 1, /** Drops of water flung off as it pulls up. */ spray: 220 },
  death: { beams: 11, shards: 90, /** Lightning jumps between the falling pieces for this long (s). */ crackle: 2.6 },
};

const SPAN = 7, POOL = 2, IMAGES = 10, TRAIL = 56, SHREDS = 150, DROPS = 24, ARCS = 40, DOTS = 900, LINES = 9000, SHARDS = 220;
/** Seconds: to arrive; to come apart. */ const APPEAR = 1.6, DYING = 1.5;

type Look = { phase: number; amp: number; raise: number; fold: number; glitch: number; flash: number; gone: number; fade: number; charge: number; seed: number };
const look0 = (): Look => ({ phase: 0, amp: 0.8, raise: 0, fold: 0, glitch: 0, flash: 0, gone: 0, fade: 0, charge: 0, seed: Math.random() });

// ---- The shape. A point of it is a place on the wing (u across, -1 to 1; v from the front edge back, 0 to 1) and, for what
// is not the wing itself (tubes, body), an offset from there. The same sums are done on the GPU and here.
const lead = (a: number) => 1.45 - 1.75 * Math.pow(a, 1.6), chord = (a: number) => 3.1 * Math.pow(1 - a, 1.15) + 0.06;
function surface(u: number, v: number, L: Look, out: THREE.Vector3) {
  const a = Math.abs(u), wave = L.amp * Math.pow(a, 1.4) * Math.sin(L.phase - a * 2.7 - v * 1.3) + L.amp * 0.1 * v * v * Math.sin(L.phase * 2 - v * 4 + u * 5);
  return out.set(u * SPAN / 2 * (1 - 0.28 * L.fold), wave + L.raise * Math.pow(a, 1.3) * 1.7 + 0.22 * Math.pow(1 - a, 3) * Math.sin(Math.PI * v), lead(a) - v * chord(a) - L.fold * a * a * 1.7);
}

type State = "arrive" | "glide" | "lineup" | "dive" | "rise" | "scream" | "climb" | "dying" | /** Director mode's giant flyover: a straight line from `from` to `to` over `long` seconds, and gone at its end. */ "pass";
type Flyer = {
  group: THREE.Group; /** How many times its usual size (the director's giant: more than 1). */ big?: number; look: Look; busy: boolean; target: Target; state: State; t: number; wait: number; hp: number; harm: number;
  at: THREE.Vector3; vel: THREE.Vector3; goal: THREE.Vector3; yaw: number; pitch: number; roll: number; jolt: number; tear: number; rest: number;
  /** The dive: the line's start and end, and where its drops will fall. */ from: THREE.Vector3; to: THREE.Vector3; spots: THREE.Vector3[]; dropped: number; u: number; long: number;
  pulses: number; images: number; /** Torn ribbons behind it, 0 to 1. */ streak: number; /** Its light parted into red and blue layers, 0 to 1. */ part: number; layers: { mesh: THREE.Mesh; look: Look; side: number }[];
  /** Where the tail and the wing tips have been. */ tail: THREE.Vector3[]; tips: [THREE.Vector3[], THREE.Vector3[]]; head: number; filled: number; sampled: number;
};
type Image = { mesh: THREE.Mesh; look: Look; age: number; live: boolean; life: number };
type Drop = { on: boolean; from: THREE.Vector3; at: THREE.Vector3; t: number; warn: number; turn: number; seed: number };
/** A bolt come down: from the ray to the street. */
type Strike = { from: THREE.Vector3; to: THREE.Vector3; age: number; life: number; tick: number; pts: THREE.Vector3[]; forks: THREE.Vector3[][] };
/** What a bolt leaves on the street: water thrown up and arcs crawling, then a scorch and steam. */
type Mark = { at: THREE.Vector3; age: number; life: number; seed: number };
/** One pulse of the scream: a wedge of torn signal running out from `at` along `dir`. */
type Blast = { on: boolean; at: THREE.Vector3; dir: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; age: number; seed: number };
/** A sliver of light, tumbling. */
type Sliver = { p: THREE.Vector3; v: THREE.Vector3; axis: THREE.Vector3; spin: THREE.Vector3; rate: number; age: number; life: number; len: number; w: number; fall: number; r: number; g: number; b: number };
/** Beams through a ray's wings: `of` is followed. */
type Beams = { at: THREE.Vector3; of?: THREE.Vector3; dirs: THREE.Vector3[]; long: number[]; n: number; age: number; life: number };
type Arc = { pts: THREE.Vector3[]; age: number; life: number; w: number };
type Dot = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; fall: number; r: number; g: number; b: number; streak: boolean };
/** A torn strip of wing: a short ribbon that flutters down. */
type Shred = { on: boolean; pts: THREE.Vector3[]; v: THREE.Vector3; side: THREE.Vector3; age: number; life: number; phase: number; hue: number; width: number; sampled: number; ground: number };

/** Quads drawn as one mesh, filled anew every frame; `uv.y` runs across a ribbon. */
class Quads {
  readonly mesh: THREE.Mesh; private readonly pos: Float32Array; private readonly tint: Float32Array; private n = 0; private readonly most: number;
  constructor(most: number, material: THREE.Material, order: number) {
    this.most = most; const g = new THREE.BufferGeometry(), uvs = new Float32Array(most * 8), idx = new Uint32Array(most * 6);
    for (let i = 0; i < most; i++) { uvs.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8); idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); }
    this.pos = new Float32Array(most * 12); this.tint = new Float32Array(most * 16);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("tint", new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.castShadow = this.mesh.receiveShadow = false; this.mesh.onBeforeRender = () => {}; this.mesh.userData.threeRTTraced = false;
  }
  begin() { this.n = 0; }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, r: number, g: number, bl: number, al: number) {
    if (this.n >= this.most) return; const i = this.n++;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z], i * 12); for (let k = 0; k < 4; k++) this.tint.set([r, g, bl, al], i * 16 + k * 4);
  }
  end() { const g = this.mesh.geometry; g.setDrawRange(0, this.n * 6); if (!this.n) return; for (const [name, per] of [["position", 12], ["tint", 16]] as const) { const a = g.attributes[name] as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * per); a.needsUpdate = true; } }
}

export async function flyers(town: Town): Promise<System> {
  const { scene, net, camera } = town;
  const floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  let clock = 0;

  // ---------------------------------------------------------------- materials
  const own = (k: keyof Look) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.look as Look | undefined)?.[k] ?? 0) as N;
  const phase = own("phase"), amp = own("amp"), raise = own("raise"), fold = own("fold"), glitch = own("glitch"), flash = own("flash"), gone = own("gone"), fade = own("fade"), charge = own("charge"), seed = own("seed");
  const bright = uniform(1) as N, t: N = time;
  const st: N = attribute("st", "vec2"), off: N = attribute("off", "vec3");
  const au: N = abs(st.x), v: N = st.y;
  /** The shape in motion (as `surface`), with lines of it slipping sideways when the signal is bad or it is coming apart. */
  const moved: N = (() => {
    const wave: N = amp.mul(pow(au, 1.4)).mul(sin(phase.sub(au.mul(2.7)).sub(v.mul(1.3)))).add(amp.mul(0.1).mul(v).mul(v).mul(sin(phase.mul(2).sub(v.mul(4)).add(st.x.mul(5)))));
    const chordN: N = pow(float(1).sub(au).max(0), 1.15).mul(3.1).add(0.06), leadN: N = float(1.45).sub(pow(au, 1.6).mul(1.75));
    const base: N = (vec3 as N)(st.x.mul(SPAN / 2).mul(fold.mul(-0.28).add(1)), wave.add(raise.mul(pow(au, 1.3)).mul(1.7)).add(pow(float(1).sub(au).max(0), 3).mul(0.22).mul(sin(v.mul(Math.PI)))), leadN.sub(v.mul(chordN)).sub(fold.mul(au).mul(au).mul(1.7)));
    const p: N = base.add(off);
    const tick: N = floor(t.mul(18)).add(seed.mul(97)), band: N = floor(p.z.mul(11)).add(tick.mul(13.7)).add(4096), strip: N = floor(st.x.mul(17)).add(seed.mul(311)).add(900);
    const slip: N = step(float(0.93).sub(glitch.mul(0.35)), hash(band)).mul(hash(band.add(5)).sub(0.5)).mul(glitch.mul(0.9).add(0.12).add(gone.mul(2.5)));
    // Coming apart: each strip of the wing goes its own way.
    const torn: N = (vec3 as N)(hash(strip).sub(0.5), hash(strip.add(1)).sub(0.75), hash(strip.add(2)).sub(0.5)).mul(gone.mul(gone).mul(4));
    return p.add((vec3 as N)(slip, 0, 0)).add(torn);
  })();

  const additive = (m: THREE.MeshBasicNodeMaterial) => { m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending; m.fog = false; return m; };
  const cyan: N = (vec3 as N)(0.05, 0.75, 1.25), magenta: N = (vec3 as N)(1.15, 0.06, 0.75), violet: N = (vec3 as N)(0.3, 0.12, 1.1), white: N = (vec3 as N)(0.9, 1.1, 1.25);
  /** What is left of it while it comes apart: whole strips go out, one after another. */
  const left: N = step(gone.mul(1.15), hash(floor(st.x.mul(34)).add(floor(v.mul(3)).mul(71)).add(seed.mul(53)).add(2048)));
  const flick: N = hash(floor(t.mul(17)).add(seed.mul(41))).mul(0.25).add(0.87);

  // The wing: a sheet of falling rain between lines of light.
  const sheet = additive(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true }));
  {
    sheet.positionNode = moved;
    const hue: N = mix(cyan, violet, smoothstep(0.15, 0.65, au)).add(magenta.mul(smoothstep(0.55, 1, au).mul(0.9)));
    /** The lines of the wing seen a little to one side (for the colours that drift apart). */
    const lines = (d: N): N => {
      const x: N = st.x.add(d), ax: N = abs(x), y: N = v.add(d.mul(2));
      const front: N = exp(y.max(0).mul(-22)).mul(1.3);
      // The back edge: ragged, its thread of light following the tears.
      const rag: N = hash(floor(x.mul(46)).add(700)).mul(0.16).add(sin(x.mul(23).add(t.mul(2.2))).mul(0.035)).add(0.82);
      const back: N = exp(abs(y.sub(rag)).mul(-42)).mul(0.9);
      const waves: N = pow(sin(y.mul(17).add(ax.mul(9)).sub(t.mul(2.6))).mul(0.5).add(0.5), 9).mul(0.28).mul(step(y, rag));
      return front.add(back).add(waves);
    };
    const spread: N = glitch.mul(0.02).add(0.006);
    const r: N = lines(spread), g: N = lines(float(0)), b: N = lines(spread.negate());
    const rag: N = hash(floor(st.x.mul(46)).add(700)).mul(0.16).add(sin(st.x.mul(23).add(t.mul(2.2))).mul(0.035)).add(0.82);
    const inside: N = smoothstep(0.0, 0.05, rag.add(0.012).sub(v));
    // Sheets of rain running from the front edge to the back.
    const col: N = floor(st.x.mul(130).add(200)), own_: N = hash(col.add(31));
    const rain: N = pow(fract(v.mul(1.6).sub(t.mul(own_.mul(0.9).add(0.55))).add(own_.mul(7))), 9).mul(step(0.45, hash(col.add(77)))).mul(inside);
    const scan: N = smoothstep(0.2, 0.8, fract(positionWorld.y.mul(9).sub(t.mul(1.7)))).mul(0.45).add(0.65);
    const roll: N = pow(fract(st.y.mul(0.6).add(au.mul(0.5)).sub(t.mul(0.35)).add(seed)), 14);
    const body: N = hue.mul(float(0.13).add(roll.mul(0.5)).add(exp(au.mul(-4)).mul(0.08)).add(charge.mul(0.25))).mul(inside).add(hue.add(white.mul(0.5)).mul(rain).mul(1.25));
    const edge: N = hue.mul(1.6).mul((vec3 as N)(r, g, b)).add((vec3 as N)(r.sub(g).max(0), 0, b.sub(g).max(0)).mul(1.4)).add(white.mul(g.mul(g).mul(0.16)));
    sheet.colorNode = body.add(edge).mul(scan).mul(charge.mul(0.8).add(1)).add(white.mul(flash).mul(inside).mul(0.7)).mul(flick).mul(bright);
    sheet.opacityNode = fade.mul(left).mul(float(1).sub(smoothstep(0.96, 1, au))).clamp(0, 1);
  }
  const facing = (): N => abs(dot(normalize(normalView), normalize(positionView.negate())));
  // The tubes: a white-hot core, torn here and there, flickering like a failing sign; and a soft halo round it.
  const tubeHue: N = mix(mix(cyan, violet, smoothstep(0.2, 0.7, au)), magenta, smoothstep(0.55, 0.95, au));
  const fail: N = step(0.07, hash(floor(st.x.mul(9).add(v.mul(5))).add(floor(t.mul(11)).mul(37)).add(seed.mul(19)).add(3000))).mul(0.8).add(0.2);
  const core = additive(new THREE.MeshBasicNodeMaterial());
  core.positionNode = moved; core.colorNode = tubeHue.mul(2.2).add(white.mul(0.9)).add(white.mul(flash.mul(3).add(charge.mul(1.6)))).mul(fail).mul(bright); core.opacityNode = fade.mul(left);
  const halo = additive(new THREE.MeshBasicNodeMaterial());
  halo.positionNode = moved; halo.colorNode = tubeHue.mul(charge.mul(1.2).add(0.95)).add(white.mul(flash)).mul(fail).mul(bright); halo.opacityNode = pow(facing().clamp(0, 1), 2).mul(fade).mul(left);
  // The body: dark light with a bright rim.
  const flesh = additive(new THREE.MeshBasicNodeMaterial());
  {
    const rim: N = pow(float(1).sub(facing()).clamp(0, 1), 2), lines: N = smoothstep(0.35, 0.65, fract(positionWorld.y.mul(14).sub(t.mul(1.3)))).mul(0.6).add(0.45);
    const along: N = sin(off.z.mul(7).add(t.mul(5))).mul(0.5).add(0.5);
    flesh.positionNode = moved;
    flesh.colorNode = mix(cyan, magenta, smoothstep(-0.2, -1.6, off.z)).mul(rim.mul(1.7).add(along.mul(along).mul(0.16)).add(0.03)).add(white.mul(pow(rim, 5)).mul(0.8)).mul(lines).add(white.mul(flash.add(charge.mul(0.5)))).mul(bright);
    flesh.opacityNode = fade.mul(left);
  }
  // The copies left behind as it climbs: the wing's lines only, in cyan and red apart, cut into lines that drop out.
  const echo = additive(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true }));
  {
    echo.positionNode = moved;
    const edge: N = max(exp(v.mul(-13)), exp(abs(v.sub(0.82)).mul(-24))), ribs: N = pow(cos(st.x.mul(12)).mul(0.5).add(0.5), 18).mul(step(v, 0.82));
    const lines: N = smoothstep(0.3, 0.7, fract(positionWorld.y.mul(7).add(t.mul(3))));
    echo.colorNode = mix(cyan, magenta, smoothstep(0.1, 0.9, au)).mul(edge.add(ribs.mul(0.5)).add(0.035)).mul(lines.mul(0.8).add(0.3)).mul(bright);
    echo.opacityNode = fade.mul(step(0.8, v).oneMinus().add(edge).clamp(0, 1));
  }
  // The layers its light parts into as it calls: its lines in red alone and in blue alone.
  const layer = (rgb: N) => {
    const m = additive(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true }));
    m.positionNode = moved;
    const edge: N = max(exp(v.mul(-13)), exp(abs(v.sub(0.82)).mul(-24))), ribs: N = pow(cos(st.x.mul(12)).mul(0.5).add(0.5), 18).mul(step(v, 0.82));
    const lines: N = step(0.32, fract(positionWorld.y.mul(5).sub(t.mul(4)).add(seed.mul(9))));
    m.colorNode = rgb.mul(edge.add(ribs.mul(0.6)).add(0.05)).mul(lines.mul(0.85).add(0.15)).mul(bright);
    m.opacityNode = fade.mul(step(0.86, v).oneMinus().add(edge).clamp(0, 1));
    return m;
  };
  const layerRed = layer((vec3 as N)(1.6, 0.0, 0.12)), layerBlue = layer((vec3 as N)(0.0, 1.3, 1.7));
  // What is drawn anew each frame: ribbons (soft across), slivers (sharp diamonds), flares (soft, drawn long and thin),
  // fragments of picture (rows of scan lines slipping, their colours apart), and dark marks.
  const tinted = (shape: "ribbon" | "sliver" | "flare" | "frag" | "mark") => {
    const m = additive(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true })), tint: N = attribute("tint", "vec4"), p: N = uv(), x: N = abs(p.x.mul(2).sub(1)), y: N = abs(p.y.mul(2).sub(1));
    m.colorNode = tint.rgb;
    if (shape === "ribbon") m.opacityNode = tint.a.mul(float(1).sub(y).clamp(0, 1).pow(1.5));
    else if (shape === "sliver") { const d: N = float(1).sub(x.add(y)).clamp(0, 1); m.colorNode = tint.rgb.mul(d.mul(d).mul(1.6).add(1)); m.opacityNode = tint.a.mul(smoothstep(0, 0.35, d)); }
    else if (shape === "flare") m.opacityNode = tint.a.mul(pow(float(1).sub(x).clamp(0, 1), 2)).mul(pow(float(1).sub(y).clamp(0, 1), 2));
    else if (shape === "mark") { m.blending = THREE.NormalBlending; m.opacityNode = tint.a; }
    else {
      const row: N = floor(positionWorld.y.mul(11)).add(floor(t.mul(15)).mul(13)).add(4096), slip: N = hash(row).sub(0.5).mul(0.55), long: N = hash(row.add(3)).mul(0.2).add(0.22);
      const part = (d: number): N => {
        const q: N = p.x.add(slip).add(d);
        return smoothstep(long, long.add(0.12), abs(q.sub(0.5))).oneMinus().mul(sin(q.mul(23).add(hash(row.add(9)).mul(6.3))).mul(0.4).add(0.6));
      };
      const r: N = part(0.09), g: N = part(0), b: N = part(-0.09);
      m.colorNode = tint.rgb.mul(g).add((vec3 as N)(r.sub(g).max(0).mul(2.6), 0, b.sub(g).max(0).mul(2.8)));
      m.opacityNode = tint.a.mul(smoothstep(0.35, 0.6, fract(positionWorld.y.mul(11))).mul(0.85).add(0.15)).mul(float(1).sub(y.mul(y).mul(y)).clamp(0, 1));
    }
    return m;
  };
  const ribbons = new Quads(LINES, tinted("ribbon"), 985), dots = new Quads(DOTS, tinted("sliver"), 986), glows = new Quads(40, tinted("flare"), 984), frags = new Quads(360, tinted("frag"), 984.5), marks = new Quads(420, tinted("mark"), 983);
  const layersOf = [marks, glows, frags, ribbons, dots];
  scene.add(...layersOf.map(q => q.mesh));

  // ---------------------------------------------------------------- geometry
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), rest = look0(); rest.amp = 0;
  /** Gives a geometry its place on the wing: `st` (one for all of it, or per vertex) and `off`, its offset from there. */
  const onWing = (g: THREE.BufferGeometry, sts: (i: number) => [number, number], offs: (i: number, out: THREE.Vector3) => THREE.Vector3) => {
    const n = g.attributes.position.count, a = new Float32Array(n * 2), o = new Float32Array(n * 3), pos = new Float32Array(n * 3), p = V(0, 0, 0), q = V(0, 0, 0);
    for (let i = 0; i < n; i++) { const [u, w] = sts(i); offs(i, q); surface(u, w, rest, p).add(q); a.set([u, w], i * 2); o.set([q.x, q.y, q.z], i * 3); pos.set([p.x, p.y, p.z], i * 3); }
    g.setAttribute("st", new THREE.BufferAttribute(a, 2)); g.setAttribute("off", new THREE.BufferAttribute(o, 3)); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.deleteAttribute("uv"); return g;
  };
  const wing = (() => {
    const NU = 72, NV = 12, g = new THREE.BufferGeometry(), idx: number[] = [], n = (NU + 1) * (NV + 1);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const k = i * (NV + 1) + j; idx.push(k, k + NV + 1, k + 1, k + 1, k + NV + 1, k + NV + 2); }
    g.setIndex(idx); return onWing(g, i => [Math.floor(i / (NV + 1)) / NU * 2 - 1, (i % (NV + 1)) / NV], (_, o) => o.set(0, 0, 0));
  })();
  /** A tube along points given as a place on the wing and an offset; `r` its radius, thinning to `end` of it. */
  const tube = (pts: { u: number; v: number; o: THREE.Vector3 }[], r: number, sides: number, end = 0.4) => {
    const pos: number[] = [], nor: number[] = [], sts: [number, number][] = [], offs: THREE.Vector3[] = [], idx: number[] = [];
    const at = pts.map(p => surface(p.u, p.v, rest, V(0, 0, 0)).add(p.o)), side = V(0, 0, 0), up = V(0, 0, 0), way = V(0, 0, 0);
    pts.forEach((p, i) => {
      way.subVectors(at[Math.min(pts.length - 1, i + 1)], at[Math.max(0, i - 1)]).normalize(); side.set(0, 1, 0).cross(way); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize(); up.crossVectors(way, side);
      const k = i / (pts.length - 1), rr = r * (1 - (1 - end) * Math.abs(k * 2 - 1) ** 2);
      for (let s = 0; s < sides; s++) { const a = s / sides * Math.PI * 2, n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)); nor.push(n.x, n.y, n.z); pos.push(0, 0, 0); sts.push([p.u, p.v]); offs.push(p.o.clone().addScaledVector(n, rr)); }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sides; s++) { const a = i * sides + s, b = i * sides + (s + 1) % sides; idx.push(a, b, a + sides, b, b + sides, a + sides); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    return onWing(g, i => sts[i], (i, o) => o.copy(offs[i]));
  };
  const paths: { pts: { u: number; v: number; o: THREE.Vector3 }[]; r: number; glow: boolean }[] = [];
  const line = (u0: number, v0: number, u1: number, v1: number, n: number, r: number, o = V(0, 0, 0), bow = 0, glow = true) =>
    paths.push({ r, glow, pts: Array.from({ length: n + 1 }, (_, i) => { const k = i / n; return { u: u0 + (u1 - u0) * k, v: v0 + (v1 - v0) * k + bow * Math.sin(Math.PI * k), o: o.clone() }; }) });
  // The front edge in lengths, with gaps where the tube is torn.
  for (const [a, b] of [[-0.98, -0.66], [-0.62, -0.31], [-0.29, -0.03], [0.03, 0.34], [0.37, 0.7], [0.74, 0.98]]) line(a, 0.015, b, 0.015, 14, 0.055);
  // Ribs that sweep back and out from the spine, some broken off short.
  for (const s of [-1, 1]) { line(s * 0.07, 0.16, s * 0.82, 0.5, 18, 0.026, V(0, 0.03, 0), -0.1); line(s * 0.08, 0.36, s * 0.52, 0.8, 14, 0.022, V(0, 0.03, 0), -0.08); line(s * 0.06, 0.56, s * 0.24, 0.86, 9, 0.02, V(0, 0.03, 0), -0.04); line(s * 0.6, 0.6, s * 0.76, 0.86, 6, 0.014, V(0, 0, 0), 0, false); line(s * 0.3, 0.5, s * 0.38, 0.86, 5, 0.012, V(0, 0, 0), 0.04, false); }
  line(0, 0.04, 0, 0.98, 20, 0.04, V(0, 0.17, 0));
  // The two feelers at the front, curled in.
  for (const s of [-1, 1]) paths.push({ r: 0.05, glow: true, pts: Array.from({ length: 13 }, (_, i) => { const k = i / 12; return { u: s * 0.09, v: 0.02, o: V(s * (0.22 * Math.sin(k * 2.6) - 0.1 * k * k), 0.06 * k - 0.22 * k * k, 0.95 * Math.sin(k * 1.9)) }; }) });
  const tubesGeo = mergeGeometries(paths.map(p => tube(p.pts, p.r, 5)))!;
  const halosGeo = mergeGeometries(paths.filter(p => p.glow).map(p => tube(p.pts, p.r * 5, 7, 0.55)))!;
  const bodyGeo = (() => {
    const hull = new THREE.SphereGeometry(1, 16, 12); hull.scale(0.4, 0.27, 1.25);
    const tail = new THREE.ConeGeometry(0.17, 1.9, 8, 4, true); tail.rotateX(-Math.PI / 2); tail.translate(0, 0, -1.9);
    const parts = [hull, tail];
    for (const s of [-1, 1]) { const eye = new THREE.SphereGeometry(0.07, 8, 6); eye.scale(1, 0.6, 1.8); eye.translate(s * 0.27, 0.1, 0.95); parts.push(eye); }
    return mergeGeometries(parts.map(g => { const p = (g.attributes.position.array as Float32Array).slice(); return onWing(g, () => [0, 0.45], (i, o) => o.fromArray(p, i * 3)); }))!;
  })();

  const extra = (m: THREE.Mesh, order: number, look: Look) => { m.onBeforeRender = () => {}; m.castShadow = m.receiveShadow = false; m.frustumCulled = false; m.userData.threeRTTraced = false; m.userData.look = look; m.renderOrder = order; return m; };

  // ---------------------------------------------------------------- the pool
  const list: Flyer[] = [];
  const make = (): Flyer => {
    const look = look0(), group = new THREE.Group(); group.rotation.order = "YXZ";
    for (const [geo, mat, order] of [[wing, sheet, 12], [bodyGeo, flesh, 12.1], [halosGeo, halo, 12.2], [tubesGeo, core, 12.3]] as const) group.add(extra(new THREE.Mesh(geo, mat), order, look));
    group.visible = false; scene.add(group);
    const layers = ([[wing, layerRed, -1], [tubesGeo, layerRed, -1], [wing, layerBlue, 1], [tubesGeo, layerBlue, 1]] as const).map(([geo, mat, side]) => { const l = look0(), mesh = extra(new THREE.Mesh(geo, mat), 11.95, l); mesh.rotation.order = "YXZ"; mesh.visible = false; scene.add(mesh); return { mesh, look: l, side }; });
    const points = () => Array.from({ length: TRAIL }, () => V(0, 0, 0));
    const f: Flyer = { group, look, busy: false, target: { at: V(0, 0, 0), vel: V(0, 0, 0), reach: 2.4, alive: false, struck: () => {} }, state: "glide", t: 0, wait: 0, hp: 0, harm: 0,
      at: V(0, 0, 0), vel: V(0, 0, 1), goal: V(0, 0, 0), yaw: 0, pitch: 0, roll: 0, jolt: 0, tear: 0, rest: 0, from: V(0, 0, 0), to: V(0, 0, 0), spots: [], dropped: 0, u: 0, long: 1, pulses: 0, images: 0, streak: 0, part: 0, layers,
      tail: points(), tips: [points(), points()], head: 0, filled: 0, sampled: 0 };
    f.target.struck = (power, _point, from) => struck(f, power, from);
    return f;
  };
  for (let i = 0; i < POOL; i++) list.push(make());

  const images: Image[] = Array.from({ length: IMAGES }, () => { const look = look0(), mesh = extra(new THREE.Mesh(wing, echo), 11.9, look); mesh.rotation.order = "YXZ"; mesh.visible = false; scene.add(mesh); return { mesh, look, age: 0, live: false, life: 0.6 }; });
  let nextImage = 0;
  const leaveImage = (f: Flyer, life = 0.6) => {
    const m = images[nextImage]; nextImage = (nextImage + 1) % IMAGES;
    Object.assign(m.look, f.look, { gone: 0, glitch: 0.8, fade: 0.8 }); m.mesh.position.copy(f.group.position); m.mesh.rotation.copy(f.group.rotation); m.mesh.scale.copy(f.group.scale); m.mesh.visible = true; m.age = 0; m.life = life; m.live = true;
  };

  const drops: Drop[] = Array.from({ length: DROPS }, () => ({ on: false, from: V(0, 0, 0), at: V(0, 0, 0), t: 0, warn: 1, turn: 0, seed: 0 }));
  const arcs: Arc[] = Array.from({ length: ARCS }, () => ({ pts: Array.from({ length: 7 }, () => V(0, 0, 0)), age: 1, life: 0, w: 0 }));
  const strikes: Strike[] = Array.from({ length: DROPS }, () => ({ from: V(0, 0, 0), to: V(0, 0, 0), age: 1, life: 0, tick: -1, pts: Array.from({ length: 15 }, () => V(0, 0, 0)), forks: Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => V(0, 0, 0))) }));
  const scorches: Mark[] = Array.from({ length: DROPS }, () => ({ at: V(0, 0, 0), age: 1, life: 0, seed: 0 }));
  const blasts: Blast[] = Array.from({ length: 8 }, () => ({ on: false, at: V(0, 0, 0), dir: V(0, 0, 1), side: V(1, 0, 0), up: V(0, 1, 0), age: 0, seed: 0 }));
  const slivers: Sliver[] = Array.from({ length: SHARDS }, () => ({ p: V(0, 0, 0), v: V(0, 0, 0), axis: V(0, 1, 0), spin: V(1, 0, 0), rate: 0, age: 1, life: 0, len: 1, w: 0.1, fall: 0, r: 0, g: 0, b: 0 }));
  const fans: Beams[] = Array.from({ length: 5 }, () => ({ at: V(0, 0, 0), dirs: Array.from({ length: 24 }, () => V(0, 1, 0)), long: Array.from({ length: 24 }, () => 0), n: 0, age: 1, life: 0 }));
  const bits: Dot[] = Array.from({ length: DOTS - 260 }, () => ({ p: V(0, 0, 0), v: V(0, 0, 0), age: 1, life: 0, size: 0, fall: 0, r: 0, g: 0, b: 0, streak: false }));
  const shreds: Shred[] = Array.from({ length: SHREDS }, () => ({ on: false, pts: Array.from({ length: 7 }, () => V(0, 0, 0)), v: V(0, 0, 0), side: V(1, 0, 0), age: 0, life: 1, phase: 0, hue: 0, width: 0.1, sampled: 0, ground: 0 }));
  let nextArc = 0, nextStrike = 0, nextScorch = 0, nextBlast = 0, nextSliver = 0, nextFan = 0, nextBit = 0, nextShred = 0, crackle = 0;

  /** `n` slivers of light bursting from `at`. */
  const shatter = (at: THREE.Vector3, n: number, speed: number, len: number, life: number, fall = 3) => {
    for (let i = 0; i < n; i++) {
      const s = slivers[nextSliver]; nextSliver = (nextSliver + 1) % SHARDS; const c = Math.random() < 0.45 ? [0.3, 2, 3] : Math.random() < 0.6 ? [2.8, 0.2, 1.8] : [3, 3.3, 3.8];
      s.v.set(rand(-1, 1), rand(-0.6, 0.9), rand(-1, 1)).normalize(); s.axis.copy(s.v); s.spin.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); s.p.copy(at).addScaledVector(s.v, rand(0.2, 1.2));
      s.v.multiplyScalar(speed * rand(0.35, 1)); s.rate = rand(-7, 7); s.age = 0; s.life = life * rand(0.5, 1.3); s.len = len * rand(0.35, 1.4); s.w = len * rand(0.05, 0.16); s.fall = fall; s.r = c[0]; s.g = c[1]; s.b = c[2];
    }
  };
  /** `n` beams out of `at` (or of `of`, followed): all ways, or up and down only. */
  const beams = (at: THREE.Vector3, n: number, long: number, life: number, upright: boolean, of?: THREE.Vector3) => {
    const B = fans[nextFan]; nextFan = (nextFan + 1) % fans.length; B.at.copy(at); B.of = of; B.age = 0; B.life = life; B.n = Math.min(B.dirs.length, Math.round(n));
    for (let i = 0; i < B.n; i++) { if (upright) B.dirs[i].set(rand(-0.1, 0.1), Math.random() < 0.6 ? 1 : -1, rand(-0.1, 0.1)).normalize(); else B.dirs[i].set(rand(-1, 1), rand(-0.7, 0.9), rand(-1, 1)).normalize(); B.long[i] = long * rand(0.35, 1.25); }
  };
  /** Water flung off the whole of its wings. */
  const waterOff = (f: Flyer, n: number) => {
    f.group.updateMatrixWorld(true);
    for (let i = 0; i < n; i++) { const u = rand(-0.95, 0.95); surface(u, rand(0.3, 1), f.look, p_).applyMatrix4(f.group.matrixWorld); spray(p_, 1, 0.25, 8, -rand(1, 6), 0.075, 14, true, 1.1, Math.random() < 0.7 ? [0.9, 1.7, 2.4] : [2.2, 2.6, 3.2]); }
  };
  /** A jagged arc from `a` to `b`, gone in a moment. */
  const arc = (a: THREE.Vector3, b: THREE.Vector3, w: number, life = 0.16, rough = 0.18) => {
    const k = arcs[nextArc]; nextArc = (nextArc + 1) % ARCS; k.age = 0; k.life = life; k.w = w; const l = a.distanceTo(b) * rough;
    k.pts.forEach((p, i) => { const s = i / (k.pts.length - 1); p.lerpVectors(a, b, s); if (i && i < k.pts.length - 1) p.set(p.x + rand(-l, l), p.y + rand(-l, l), p.z + rand(-l, l)); });
  };
  /** `n` glowing drops or sparks from `at`, flying at up to `speed`, `up` more upwards. */
  const spray = (at: THREE.Vector3, n: number, spread: number, speed: number, up: number, size: number, fall = 9, streak = true, life = 0.7, rgb?: [number, number, number]) => {
    for (let i = 0; i < n; i++) {
      const s = bits[nextBit]; nextBit = (nextBit + 1) % bits.length; const c = rgb ?? (Math.random() < 0.6 ? [0.3, 1.8, 2.8] : Math.random() < 0.6 ? [2.4, 0.2, 1.7] : [2, 2.4, 2.8]);
      s.p.set(at.x + rand(-spread, spread), at.y + rand(-spread, spread) * 0.4, at.z + rand(-spread, spread)); s.v.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); s.v.y += up;
      s.age = 0; s.life = life * rand(0.5, 1.3); s.size = size * rand(0.6, 1.4); s.fall = fall; s.r = c[0]; s.g = c[1]; s.b = c[2]; s.streak = streak;
    }
  };

  // ---------------------------------------------------------------- sound: recordings for its blows, the rest made on the spot
  const RECORDED: Partial<Record<Kind, [name: string, gain: number]>> = { dive: ["ray-dive", 0.8], burst: ["ray-bolt", 0.8], scream: ["ray-scream", 0.75], die: ["ray-death", 1] };
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  type Kind = "arrive" | "charge" | "scream" | "dive" | "drop" | "burst" | "struck" | "climb" | "die";
  const sound = (kind: Kind, at: THREE.Vector3) => {
    if (!(globalThis as any).ThreeRT && !navigator.userActivation?.hasBeenActive) return;
    if (!audio) { const shared = mixer(); if (!shared) return; audio = shared.ctx; hiss = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    const au_ = audio, now = au_.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 25);
    const c = at.clone().applyMatrix4(camera.matrixWorldInverse), out = au_.createStereoPanner(); out.pan.value = Math.max(-0.8, Math.min(0.8, c.x / (Math.hypot(c.x, c.z) || 1))); out.connect(mixer()!.sfx);
    const voice = (type: OscillatorType | "noise", f0: number, f1: number, len: number, vol: number, rise = 0.01, delay = 0) => {
      const start = now + delay, gain = au_.createGain(), f = au_.createBiquadFilter(); gain.connect(out); f.connect(gain); f.type = type === "noise" ? "bandpass" : "lowpass"; f.Q.value = type === "noise" ? 1.4 : 0.7;
      gain.gain.setValueAtTime(0.001, start); gain.gain.exponentialRampToValueAtTime(Math.max(0.002, vol * near), start + rise); gain.gain.exponentialRampToValueAtTime(0.001, start + len);
      if (type === "noise") { const s = au_.createBufferSource(); s.buffer = hiss; f.frequency.setValueAtTime(f0, start); f.frequency.exponentialRampToValueAtTime(f1, start + len); s.connect(f); s.start(start, Math.random()); s.stop(start + len); }
      else { const o = au_.createOscillator(); o.type = type; f.frequency.value = 3200; o.frequency.setValueAtTime(f0, start); o.frequency.exponentialRampToValueAtTime(f1, start + len); o.connect(f); o.start(start); o.stop(start + len); }
    };
    // Its voice: two sines a little apart, sliding, as a whale's call through a bad radio.
    const call = (f0: number, f1: number, len: number, vol: number, delay = 0) => { voice("sine", f0, f1, len, vol, len * 0.3, delay); voice("triangle", f0 * 1.015, f1 * 0.985, len, vol * 0.7, len * 0.3, delay); voice("sawtooth", f0 / 2, f1 / 2, len, vol * 0.18, len * 0.4, delay); };
    const rec = RECORDED[kind];
    if (rec && play(rec[0], { gain: rec[1] * Math.min(1, 0.15 + near), pan: out.pan.value, solo: kind === "scream" })) {
      if (kind === "burst") voice("sine", 130, 30, 0.45, 0.6); else if (kind === "die") voice("sine", 90, 28, 1.2, 0.7);
      return;
    }
    if (kind === "arrive") { call(220, 520, 1.6, 0.4); voice("noise", 400, 2600, 1.4, 0.12, 0.9); }
    else if (kind === "charge") { call(160, 980, FLYER.scream.charge, 0.5); voice("noise", 500, 6000, FLYER.scream.charge, 0.18, FLYER.scream.charge * 0.9); }
    else if (kind === "scream") { call(1250, 310, 0.5, 0.7); voice("square", 93, 61, 0.35, 0.25); voice("noise", 5200, 900, 0.4, 0.45); }
    else if (kind === "dive") { call(700, 240, 1.2, 0.45); voice("noise", 300, 3200, 1.1, 0.25, 0.6); }
    else if (kind === "drop") voice("sine", 2200, 500, Math.max(0.2, FLYER.dive.warn), 0.16, FLYER.dive.warn * 0.7);
    else if (kind === "burst") { voice("sine", 130, 30, 0.45, 0.8); voice("noise", 4200, 300, 0.35, 0.7, 0.004); voice("square", 220, 50, 0.1, 0.2); voice("noise", 8000, 3000, 0.2, 0.3, 0.004, 0.04); }
    else if (kind === "struck") { call(640, 380, 0.3, 0.35); voice("noise", 3200, 700, 0.15, 0.35, 0.004); }
    else if (kind === "climb") { call(380, 1100, 1.1, 0.45); voice("noise", 700, 5000, 0.8, 0.3, 0.1); }
    else { call(720, 90, 2.4, 0.7); voice("noise", 6000, 200, 2, 0.4, 0.02); voice("sine", 90, 28, 1.2, 0.9); for (let i = 0; i < 7; i++) voice("sine", rand(900, 2600), rand(600, 2000), 0.25, 0.12, 0.005, 0.2 + i * 0.16); }
  };

  // ---------------------------------------------------------------- where it may fly
  const p_ = V(0, 0, 0);
  /** Whether there is air for its wings all about `p`. */
  const airy = (p: THREE.Vector3, room = 4) => {
    for (const [x, z] of [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]]) if (inWall(net, p_.set(p.x + x, p.y, p.z + z))) return false;
    return true;
  };
  const airyWay = (a: THREE.Vector3, b: THREE.Vector3, room = 4) => {
    const n = Math.max(2, Math.ceil(a.distanceTo(b) / 3)), q = V(0, 0, 0);
    for (let i = 0; i <= n; i++) if (!airy(q.lerpVectors(a, b, i / n), room)) return false;
    return true;
  };
  /** A new place to glide to: round the middle of the fight, drawn towards the player, mostly where they look. */
  const wander = (f: Flyer) => {
    const eye = EYE, B = FLYER.body, dir = camera.getWorldDirection(p_.clone()), facingA = Math.atan2(dir.z, dir.x);
    const cx = ARENA.centre.x * 0.4 + eye.x * 0.6, cz = ARENA.centre.z * 0.4 + eye.z * 0.6;
    for (let n = 0; n < 30; n++) {
      const a = Math.random() < 0.55 ? facingA + rand(-1, 1) : rand(0, Math.PI * 2), r = rand(12, B.roam), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const g = V(x, floorAt(x, z) + rand(B.low, B.high), z);
      if (g.distanceTo(f.at) < 14 || !airy(g, 5) || !airyWay(f.at, g, 3)) continue;
      f.goal.copy(g); return;
    }
    // Nowhere found: back over the middle, high.
    f.goal.set(ARENA.centre.x, floorAt(ARENA.centre.x, ARENA.centre.z) + B.high, ARENA.centre.z);
  };

  // ---------------------------------------------------------------- life
  const tally = { dives: 0, screams: 0, climbs: 0, dropsHit: 0, screamsFelt: 0, killed: 0, hits: 0 };
  let arriveAt = FLYER.arrive.first, on = true;
  const alive = () => list.filter(f => f.busy && f.state !== "dying").length;
  const become = (f: Flyer, state: State, wait = 0) => { f.state = state; f.t = 0; f.wait = wait; };
  const untarget = (f: Flyer) => { const i = TARGETS.indexOf(f.target); if (i >= 0) TARGETS.splice(i, 1); f.target.alive = false; };
  const remove = (f: Flyer) => { untarget(f); f.busy = false; f.group.visible = false; f.part = f.streak = 0; for (const l of f.layers) l.mesh.visible = false; };

  /** Brings one in: at a place if said, else from high up at the edge of the arena. */
  function spawn(x?: number, y?: number, z?: number): Flyer | undefined {
    const f = list.find(f => !f.busy); if (!f) return;
    if (x !== undefined && z !== undefined) f.at.set(x, y ?? floorAt(x, z) + FLYER.body.high, z);
    else {
      const eye = EYE, dir = camera.getWorldDirection(V(0, 0, 0)), facingA = Math.atan2(dir.z, dir.x);
      let found = false;
      for (let n = 0; n < 24 && !found; n++) { const a = facingA + rand(-0.9, 0.9), r = rand(28, 40); f.at.set(eye.x + Math.cos(a) * r, 0, eye.z + Math.sin(a) * r); f.at.y = floorAt(f.at.x, f.at.z) + FLYER.body.high + 9; found = airy(f.at, 5); }
      if (!found) f.at.set(ARENA.centre.x, floorAt(ARENA.centre.x, ARENA.centre.z) + FLYER.body.high + 9, ARENA.centre.z);
    }
    f.big = 1; f.busy = true; f.hp = FLYER.body.health; f.harm = 0; f.jolt = 0; f.tear = 1.3; f.roll = f.pitch = 0; f.head = f.filled = f.sampled = 0; f.rest = rand(3.5, 5.5);
    f.vel.set(EYE.x - f.at.x, 0, EYE.z - f.at.z).normalize().multiplyScalar(FLYER.body.speed); f.yaw = Math.atan2(f.vel.x, f.vel.z);
    Object.assign(f.look, look0(), { phase: rand(0, 6) }); become(f, "arrive"); wander(f);
    f.group.position.copy(f.at); f.group.visible = true; f.target.at.copy(f.at); f.target.alive = true; TARGETS.push(f.target);
    beams(f.at, 14, 14, 0.9, true); shatter(f.at, 24, 9, 1.1, 0.8, 0); spray(f.at, 60, 2, 6, 0, 0.07, 3, true, 1.2); sound("arrive", f.at); return f;
  }

  function struck(f: Flyer, power: number, from: THREE.Vector3) {
    if (!f.busy || f.state === "dying") return;
    const p = Math.min(1, Math.max(0, power)), harm = 1 + 2 * p;
    f.hp -= harm; f.harm += harm; f.look.flash = 1; f.tear = 1.4; f.jolt = Math.min(1.5, f.jolt + 0.5 + p); tally.hits++;
    // Knocked a little away from the eye.
    p_.subVectors(f.at, from).normalize(); f.vel.addScaledVector(p_, 2 + 4 * p);
    spray(f.at, 18 + Math.round(34 * p), 0.8, 8, 1, 0.06, 7); shed(f, 3 + Math.round(5 * p), 0.6); shatter(f.at, 7 + Math.round(16 * p), 9 + 6 * p, 0.6 + 0.6 * p, 0.35); beams(f.at, 3 + 3 * p, 3 + 3 * p, 0.18, false); sound("struck", f.at);
    if (f.hp <= 0) { die(f); return; }
    if (f.state !== "climb" && (p >= FLYER.climb.power || f.harm >= FLYER.climb.harm)) climb(f);
  }

  /** `n` torn strips from places on its wings, flung at `burst` of full. */
  function shed(f: Flyer, n: number, burst: number) {
    f.group.updateMatrixWorld(true);
    for (let i = 0; i < n; i++) {
      const s = shreds[nextShred]; nextShred = (nextShred + 1) % SHREDS;
      const u = rand(-0.95, 0.95), w = rand(0.05, 0.85); surface(u, w, f.look, s.pts[0]).applyMatrix4(f.group.matrixWorld);
      // Each already has a length, along the wing, so that it is a ribbon from the start.
      const next = surface(u, Math.min(1, w + rand(0.15, 0.4)), f.look, V(0, 0, 0)).applyMatrix4(f.group.matrixWorld);
      for (let k = 1; k < s.pts.length; k++) s.pts[k].lerpVectors(s.pts[0], next, k / (s.pts.length - 1));
      s.v.subVectors(s.pts[0], f.at).normalize().multiplyScalar(rand(2, 8) * burst).addScaledVector(f.vel, 0.4); s.v.y += rand(0, 4.5) * burst;
      s.side.set(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize(); s.on = true; s.age = 0; s.life = rand(2.6, 5.5); s.phase = rand(0, 6.3); s.hue = Math.abs(u); s.width = rand(0.09, 0.32); s.sampled = 0; s.ground = floorAt(s.pts[0].x, s.pts[0].z) + 0.04;
    }
  }

  function die(f: Flyer) {
    become(f, "dying"); untarget(f); tally.killed++;
    // Shards and beams through the tearing wings, a rain of light; the wings go to ribbons, and lightning jumps among them.
    const X = FLYER.death;
    shed(f, 90, 1); spray(f.at, 150, 1.6, 12, 2, 0.08, 6, true, 1.6); spray(f.at, 40, 2.5, 3, 0, 0.14, 1.5, false, 2.2);
    shatter(f.at, Math.round(X.shards), 19, 2.6, 1.2); beams(f.at, X.beams, 22, 1.2, false, f.at); crackle = X.crackle;
    for (let i = 0; i < 8; i++) arc(f.at, p_.set(f.at.x + rand(-6, 6), f.at.y + rand(-4, 4), f.at.z + rand(-6, 6)), 0.09, 0.3);
    const seen = f.at.clone().project(camera); if (seen.z < 1 && Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1) impact(3, new THREE.Vector2((seen.x + 1) / 2, (1 - seen.y) / 2), 0.9);
    hit(camera.position, f.at, 0.45, 0.06, 40); FX.busy = Math.max(FX.busy, 3); sound("die", f.at);
    arriveAt = Math.max(arriveAt, clock + FLYER.arrive.again * rand(1, 1.5));
  }

  // ---------------------------------------------------------------- what it does
  /** Picks a line across the player's place that is clear of walls, and flies to its start. */
  function strafe(f: Flyer): boolean {
    const eye = EYE, D = FLYER.dive, ground = floorAt(eye.x, eye.z);
    // Across the view rather than straight at the eye, so that the row is seen coming.
    const dir = camera.getWorldDirection(V(0, 0, 0)), across = Math.atan2(dir.z, dir.x) + Math.PI / 2;
    for (let n = 0; n < 16; n++) {
      const a = (n < 8 ? across + (Math.random() < 0.5 ? Math.PI : 0) + rand(-0.6, 0.6) : rand(0, Math.PI * 2)), x = Math.cos(a), z = Math.sin(a);
      const from = V(eye.x - x * 26, ground + FLYER.body.low + 2, eye.z - z * 26), to = V(eye.x + x * 26, from.y, eye.z + z * 26), mid = V(eye.x, ground + D.height, eye.z);
      // Take the end it is nearer to.
      if (f.at.distanceToSquared(to) < f.at.distanceToSquared(from)) { const s = from.clone(); from.copy(to); to.copy(s); }
      if (!airy(from, 3.5) || !airyWay(from, mid, 3) || !airyWay(mid, to, 3)) continue;
      f.from.copy(from); f.to.copy(to);
      const count = Math.max(1, Math.round(D.drops)), ux = (to.x - from.x) / 52, uz = (to.z - from.z) / 52;
      f.spots = Array.from({ length: count }, (_, i) => { const d = (i - (count - 1) / 2) * D.spacing, sx = eye.x + ux * d, sz = eye.z + uz * d; return V(sx, floorAt(sx, sz), sz); });
      become(f, "lineup", 4); f.goal.copy(from); return true;
    }
    return false;
  }
  /** The run itself: along the line, dipping over the player, letting the drops fall ahead of it. */
  function diving(f: Flyer, dt: number) {
    const D = FLYER.dive, ground = floorAt(EYE.x, EYE.z);
    f.u += dt * D.speed / f.long;
    const u = Math.min(1, f.u), dip = Math.pow(Math.sin(Math.PI * u), 1.4);
    p_.lerpVectors(f.from, f.to, u); p_.y += (ground + D.height - f.from.y) * dip;
    f.vel.subVectors(p_, f.at).divideScalar(Math.max(1e-3, dt)); f.at.copy(p_);
    // A drop is let go when the ray is as far short of its spot as it flies while the drop falls, less a little.
    const dx = f.to.x - f.from.x, dz = f.to.z - f.from.z, len2 = dx * dx + dz * dz || 1;
    while (f.dropped < f.spots.length) {
      const s = f.spots[f.dropped], where = ((s.x - f.from.x) * dx + (s.z - f.from.z) * dz) / len2;
      if (u < where - D.speed * D.warn * 0.75 / f.long) break;
      letFall(f, s); f.dropped++;
    }
    if (u >= 1) { become(f, "rise"); waterOff(f, Math.round(FLYER.climb.spray * 0.4)); wander(f); f.rest = FLYER.brain.rest * rand(0.7, 1.4); }
  }
  function letFall(f: Flyer, at: THREE.Vector3) {
    const d = drops.find(d => !d.on); if (!d) return;
    d.on = true; d.at.copy(at); d.from.copy(f.at); d.from.y -= 0.4; d.t = 0; d.warn = Math.max(0.15, FLYER.dive.warn); d.seed = rand(1, 90);
    // The lock lies cornerwise to the run.
    d.turn = Math.atan2(f.to.z - f.from.z, f.to.x - f.from.x) + rand(-0.15, 0.15); sound("drop", at);
  }
  /** A charged drop meets the street. */
  function burst(d: Drop) {
    const D = FLYER.dive, eye = EYE; d.on = false;
    const at = d.at.clone(); at.y += 0.08;
    const k = strikes[nextStrike]; nextStrike = (nextStrike + 1) % strikes.length; k.from.copy(d.from); k.to.copy(at); k.age = 0; k.life = 0.34; k.tick = -1;
    const m = scorches[nextScorch]; nextScorch = (nextScorch + 1) % scorches.length; m.at.copy(at); m.age = 0; m.life = Math.max(0.8, D.scorch); m.seed = d.seed;
    spray(at, 30, 0.3, 6, 4, 0.045, 14, true, 0.55, [0.9, 1.7, 2.4]); spray(at, 12, 0.3, 9, 5, 0.035, 16, true, 0.6); shatter(at, 7, 10, 0.7, 0.28, 8);
    arc(at, V(at.x + rand(-1.2, 1.2), at.y + rand(2, 4), at.z + rand(-1.2, 1.2)), 0.06, 0.22, 0.2);
    hit(eye, at, 0.16, 0, 8); sound("burst", at); FX.busy = Math.max(FX.busy, 1.5);
    if (Math.hypot(eye.x - at.x, eye.z - at.z) < D.radius && eye.y - at.y < 3.5 && !(FX.dash.active > 0)) { hurt(at, D.hurt); tally.dropsHit++; }
  }

  const mouth = (f: Flyer, out: THREE.Vector3) => out.set(0, -0.1, 1.3).applyMatrix4(f.group.matrixWorld);

  /** It stops, rears up and calls: static is drawn into it while it gathers, then wedges of torn signal run at the player. */
  function scream(f: Flyer) { become(f, "scream"); f.pulses = 0; tally.screams++; sound("charge", f.at); }
  function screaming(f: Flyer, dt: number) {
    const S = FLYER.scream, eye = EYE, gather = f.t < S.charge;
    f.vel.multiplyScalar(Math.exp(-dt * 3)); f.vel.y += Math.sin(f.t * 3) * dt * 0.5;
    f.at.addScaledVector(f.vel, dt);
    f.look.charge = gather ? f.t / S.charge : Math.max(0.3, f.look.charge - dt * 1.2);
    // The telegraph: short arcs about it (the static drawn in, and its parting light, are drawn each frame).
    if (gather) { if (Math.random() < dt * 30) { const q = V(f.at.x + rand(-5, 5), f.at.y + rand(-3, 3), f.at.z + rand(-5, 5)); arc(q, f.at, 0.035, 0.1); } return; }
    const n = Math.min(Math.round(S.pulses), 1 + Math.floor((f.t - S.charge) / S.gap));
    while (f.pulses < n) {
      f.pulses++; sound("scream", f.at); f.look.flash = 0.25;
      const k = blasts[nextBlast]; nextBlast = (nextBlast + 1) % blasts.length; k.on = true; k.age = 0; k.seed = rand(1, 90);
      mouth(f, k.at); k.dir.set(eye.x, eye.y - 0.5, eye.z).sub(k.at).normalize(); k.side.set(-k.dir.z, 0, k.dir.x).normalize(); k.up.crossVectors(k.side, k.dir).normalize();
      shatter(k.at, 10, 12, 0.9, 0.3, 0);
      // Felt by one who looks at it, or is near.
      const to = V(0, 0, 0).subVectors(f.at, eye), far = to.length(), seen = camera.getWorldDirection(V(0, 0, 0)).dot(to.divideScalar(far || 1));
      if (far < S.near || (far < S.far && seen > S.look)) {
        SIGNAL.glitch = Math.max(SIGNAL.glitch, S.glitch); if (S.ripple > 0) { SIGNAL.warp = S.ripple; SIGNAL.age = 0; }
        if (f.pulses === 1) { afflict("slow", S.slow); tally.screamsFelt++; }
        FX.shake = Math.min(1, FX.shake + 0.18);
      }
      const s = f.at.clone().project(camera); if (s.z < 1) SIGNAL.at.set((s.x + 1) / 2, (1 - s.y) / 2); else SIGNAL.at.set(0.5, 0.5);
    }
    if (f.t >= S.charge + S.pulses * S.gap + 0.5) { become(f, "glide"); wander(f); f.rest = FLYER.brain.rest * rand(0.8, 1.5); }
  }

  /** Hit hard: up and away, fast, leaving copies of itself. */
  function climb(f: Flyer) {
    const C = FLYER.climb, eye = EYE;
    become(f, "climb", C.time); f.harm = 0; f.images = 0; f.tear = 1.5; tally.climbs++;
    const away = V(f.at.x - eye.x, 0, f.at.z - eye.z).normalize();
    f.goal.set(f.at.x + away.x * 8, floorAt(f.at.x, f.at.z) + C.height, f.at.z + away.z * 8);
    if (!airy(f.goal, 4)) f.goal.set(f.at.x, f.goal.y, f.at.z);
    leaveImage(f, 0.9); waterOff(f, Math.round(C.spray)); shed(f, 14, 0.45); f.streak = 1; sound("climb", f.at);
  }

  // ---------------------------------------------------------------- moving
  const want = V(0, 0, 0), old = V(0, 0, 0);
  /** Flies towards its goal at `speed`, turning no harder than `turn` allows. */
  function fly(f: Flyer, dt: number, speed: number, turn: number) {
    want.subVectors(f.goal, f.at); const d = want.length(); want.multiplyScalar(speed / (d || 1));
    f.vel.lerp(want, 1 - Math.exp(-dt * turn));
    // A wall ahead: up and over.
    p_.copy(f.at).addScaledVector(f.vel, 0.8); if (!airy(p_, 3)) { f.vel.y += dt * 16; f.vel.x *= Math.exp(-dt * 2); f.vel.z *= Math.exp(-dt * 2); }
    f.at.addScaledVector(f.vel, dt);
    return d;
  }

  const update1 = (f: Flyer, dt: number) => {
    const L = f.look, B = FLYER.body, eye = EYE; f.t += dt;
    f.jolt = Math.max(0, f.jolt - dt * 2.5); f.tear = Math.max(0, f.tear - dt * 2); L.flash = Math.max(0, L.flash - dt * 5); f.harm = Math.max(0, f.harm - dt * FLYER.climb.harm / 2);
    old.copy(f.vel);
    let amp = 0.75, raise = 0.05, fold = 0, flap = B.flap;
    if (f.state !== "scream") L.charge = Math.max(0, L.charge - dt * 3);
    if (f.state === "arrive" || f.state === "glide" || f.state === "rise") {
      const d = fly(f, dt, f.state === "rise" ? B.speed * 1.4 : B.speed, f.state === "rise" ? 2 : 0.9);
      if (d < 7 || f.t > 9) { f.t = 0; wander(f); }
      if (f.state !== "glide" && f.t > (f.state === "arrive" ? APPEAR + 1 : 1.2)) become(f, "glide");
      // Slow swells, and now and then a long glide with the wings held.
      amp = 0.55 + 0.35 * Math.sin(clock * 0.33 + L.seed * 9);
      if (f.state === "rise") { amp = 1.05; flap = B.flap * 1.5; }
      f.rest -= dt;
      if (f.state === "glide" && f.rest <= 0) {
        const far = f.at.distanceTo(eye);
        if (far < 60) { if (Math.random() < FLYER.brain.dives) { if (!strafe(f)) scream(f); } else scream(f); }
        else f.rest = 1;
      }
    } else if (f.state === "pass") {
      // The giant: on its line, slow beats of its great wings; a roar as it comes over, and a cry over the head.
      f.u = Math.min(1, f.u + dt / f.long); f.vel.subVectors(f.to, f.from).divideScalar(f.long); f.at.lerpVectors(f.from, f.to, f.u); f.at.y += Math.sin(f.u * Math.PI * 3) * 1.2;
      amp = 1.1; flap = B.flap * 0.35; raise = 0.15;
      const near = f.at.distanceTo(camera.position);
      if (f.dropped === 0 && near < 45) { f.dropped = 1; sound("dive", f.at); } else if (f.dropped === 1 && near < 18) { f.dropped = 2; sound("scream", f.at); }
      if (f.u >= 1) { remove(f); return; }
    } else if (f.state === "lineup") {
      const d = fly(f, dt, B.speed * 1.7, 2.6);
      amp = 1; flap = B.flap * 1.4;
      if (d < 5 || f.t > f.wait) {
        if (d > 20) { become(f, "glide"); f.rest = 2; wander(f); }
        else { f.from.copy(f.at); f.long = Math.max(10, f.from.distanceTo(f.to) * 1.04); f.u = 0; f.dropped = 0; become(f, "dive"); tally.dives++; sound("dive", f.at); }
      }
    } else if (f.state === "dive") { diving(f, dt); amp = 0.25; fold = 0.75; raise = 0.1; flap = B.flap * 2; }
    else if (f.state === "scream") {
      screaming(f, dt); const gather = f.t < FLYER.scream.charge;
      amp = 0.28; raise = gather ? 0.8 * Math.min(1, f.t / FLYER.scream.charge) : 0.55 + 0.35 * Math.sin((f.t - FLYER.scream.charge) / FLYER.scream.gap * Math.PI * 2); flap = gather ? B.flap * 3.5 : B.flap * 5;
    } else if (f.state === "climb") {
      fly(f, dt, FLYER.climb.speed, 4); amp = 1.15; fold = 0.35; flap = B.flap * 2.4;
      if (f.t < 1.1 && Math.floor(f.t / 0.09) > f.images) { f.images = Math.floor(f.t / 0.09); leaveImage(f, 0.7); shed(f, 3, 0.2); waterOff(f, 8); }
      if (f.t >= f.wait || f.at.distanceTo(f.goal) < 3) { become(f, "glide"); wander(f); f.rest = Math.min(f.rest, rand(2, 4)); }
    } else {
      // Coming apart: it slows, sags, and goes out strip by strip.
      const k = Math.min(1, f.t / DYING); f.vel.multiplyScalar(Math.exp(-dt * 2)); f.vel.y -= dt * 3; f.at.addScaledVector(f.vel, dt);
      amp = 1.3; raise = 0.5 * k; flap = B.flap * 3; L.gone = Math.pow(k, 0.8); L.fade = 1 - k * k * k; L.flash = Math.max(0, 1 - f.t * 2.5); f.tear = 1.5;
      // The wings give way twice more, light breaking out of the tears.
      for (const when of [0.5, 0.95]) if (f.t >= when && f.t - dt < when) { p_.set(rand(-3, 3), rand(-0.5, 0.5), rand(-1, 1)).applyQuaternion(f.group.quaternion).add(f.at); beams(p_, FLYER.death.beams * 0.6, 12, 0.45, false); shatter(p_, Math.round(FLYER.death.shards * 0.3), 13, 1.8, 0.8); }
      if (Math.random() < dt * 40) shed(f, 1, 0.5);
      if (Math.random() < dt * 12) arc(f.at, p_.set(f.at.x + rand(-4, 4), f.at.y + rand(-2.5, 2), f.at.z + rand(-4, 4)), 0.05);
      if (k >= 1) { remove(f); return; }
    }

    // It does not fly through the player's face, nor into another.
    for (const o of list) if (o !== f && o.busy && f.state === "glide") { const d = f.at.distanceTo(o.at); if (d < 10 && d > 0.01) f.vel.addScaledVector(p_.subVectors(f.at, o.at), dt * (10 - d) / d); }

    // It heads where it goes (but to the player as it calls), and banks into its turns.
    const scr = f.state === "scream", hx = scr ? eye.x - f.at.x : f.vel.x, hz = scr ? eye.z - f.at.z : f.vel.z, flat = Math.hypot(hx, hz);
    let turn = flat > 0.1 ? Math.atan2(hx, hz) - f.yaw : 0; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const yawStep = turn * (1 - Math.exp(-dt * (scr ? 4 : 5))); f.yaw += yawStep;
    // Calling, it rears up, so that the whole of its open wings is shown to the player.
    const pitch = scr ? Math.max(0, Math.min(1.1, 1.25 - Math.atan2(f.at.y - eye.y, flat))) : Math.max(-0.9, Math.min(0.9, Math.atan2(f.vel.y, Math.hypot(f.vel.x, f.vel.z))));
    f.pitch += (pitch - f.pitch) * (1 - Math.exp(-dt * 3));
    const bank = f.state === "dying" ? f.roll + dt * 0.8 : Math.max(-1, Math.min(1, -yawStep / Math.max(1e-3, dt) * 0.75 * B.bank));
    f.roll += (bank - f.roll) * (1 - Math.exp(-dt * 2.2));

    const ease = 1 - Math.exp(-dt * 4);
    L.phase += dt * flap; L.amp += (amp - L.amp) * ease; L.raise += (raise - L.raise) * ease; L.fold += (fold - L.fold) * ease;
    if (f.state !== "dying") {
      L.fade = Math.min(1, L.fade + dt / APPEAR) ; if (f.state === "arrive" && f.t < APPEAR && Math.random() < 0.18) L.fade *= 0.4;
      if (f.tear < 0.1 && Math.random() < dt * 0.5) f.tear = rand(0.4, 0.9);
    }
    const calling = f.state === "scream";
    f.part += ((calling ? (f.t < FLYER.scream.charge ? (f.t / FLYER.scream.charge) ** 1.5 : 1) : 0) - f.part) * (1 - Math.exp(-dt * (calling ? 9 : 5)));
    if (calling) f.tear = Math.max(f.tear, 0.25 + 0.3 * f.part);
    f.streak = f.state === "climb" ? 1 : Math.max(0, f.streak - dt * 0.7);
    L.glitch = Math.min(1.5, Math.max(f.tear, f.state === "arrive" ? 1 - f.t / APPEAR : 0));

    const s = B.size / SPAN * (f.big ?? 1);
    f.group.scale.setScalar(s); f.group.position.copy(f.at); f.group.position.y += 0.25 * Math.sin(L.phase - 1.2) * L.amp * s;
    if (f.jolt > 0.6) { f.group.position.x += rand(-0.15, 0.15); f.group.position.y += rand(-0.15, 0.15); f.group.position.z += rand(-0.15, 0.15); }
    f.group.rotation.set(-f.pitch, f.yaw, f.roll + (f.jolt > 0 ? Math.sin(f.t * 30) * f.jolt * 0.08 : 0));
    f.group.updateMatrixWorld(true);
    // The parted layers: red one way, blue the other, jumping a little.
    for (const l of f.layers) {
      const show = f.part > 0.04 && f.state !== "dying"; l.mesh.visible = show; if (!show) continue;
      const jump = Math.sin(Math.floor(clock * 17) * 12.7 + l.side * 3), far = FLYER.scream.split * f.part * (1 + 0.5 * jump + (L.flash > 0.05 ? 0.8 : 0));
      right.setFromMatrixColumn(camera.matrixWorld, 0); l.mesh.position.copy(f.group.position).addScaledVector(right, l.side * far); l.mesh.position.y += l.side * far * 0.18 * jump;
      l.mesh.rotation.copy(f.group.rotation); l.mesh.scale.copy(f.group.scale); Object.assign(l.look, L, { glitch: 0.6, fade: 0.6 * f.part * L.fade, charge: 0 });
    }
    f.target.at.copy(f.group.position); f.target.reach = B.reach * s; f.target.vel!.copy(f.state === "scream" ? p_.set(0, 0, 0) : f.vel);

    // Where its tail and wing tips have been.
    f.sampled -= dt;
    if (f.sampled <= 0 || f.filled < 2) {
      f.sampled = 0.025; f.head = (f.head + 1) % TRAIL; f.filled = Math.min(TRAIL, f.filled + 1);
    }
    f.tail[f.head].set(0, 0, -1.7).applyMatrix4(f.group.matrixWorld);
    for (let i = 0; i < 2; i++) surface(i ? 0.99 : -0.99, 0.3, L, f.tips[i][f.head]).applyMatrix4(f.group.matrixWorld);
    // Rain off the wings.
    if (f.state !== "dying" && Math.random() < dt * 45) { const u = rand(-0.9, 0.9); surface(u, rand(0.75, 1), L, p_).applyMatrix4(f.group.matrixWorld); spray(p_, 1, 0.05, 0.6, 0, 0.022, 9, true, 0.9, [0.35, 0.8, 1.4]); }
  };

  // ---------------------------------------------------------------- drawing what is made anew each frame
  const A = V(0, 0, 0), Bq = V(0, 0, 0), C = V(0, 0, 0), D_ = V(0, 0, 0), side = V(0, 0, 0), seg = V(0, 0, 0), toEye = V(0, 0, 0), right = V(0, 0, 0), up = V(0, 0, 0), m0 = V(0, 0, 0), m1 = V(0, 0, 0), prevSide = V(0, 0, 0);
  /** A piece of ribbon from `p` to `q`, turned to the eye, `w0` and `w1` wide at its ends. */
  const strip = (p: THREE.Vector3, q: THREE.Vector3, w0: number, w1: number, r: number, g: number, b: number, a: number) => {
    seg.subVectors(q, p); toEye.subVectors(camera.position, p); side.crossVectors(seg, toEye).normalize();
    ribbons.quad(A.copy(p).addScaledVector(side, -w0), Bq.copy(q).addScaledVector(side, -w1), C.copy(q).addScaledVector(side, w1), D_.copy(p).addScaledVector(side, w0), r, g, b, a);
  };
  /** Turned to the eye, `sx` half wide and `sy` half high. */
  const face = (p: THREE.Vector3, sx: number, sy: number, r: number, g: number, b: number, a: number, Q = glows) => {
    Q.quad(A.copy(p).addScaledVector(right, -sx).addScaledVector(up, -sy), Bq.copy(p).addScaledVector(right, sx).addScaledVector(up, -sy), C.copy(p).addScaledVector(right, sx).addScaledVector(up, sy), D_.copy(p).addScaledVector(right, -sx).addScaledVector(up, sy), r, g, b, a);
  };
  /** A sharp sliver centred on `p` along `axis` (unit), `len` half long. */
  const q0 = V(0, 0, 0), q1 = V(0, 0, 0);
  const sliver = (p: THREE.Vector3, axis: THREE.Vector3, len: number, w: number, r: number, g: number, b: number, a: number) => {
    q0.copy(p).addScaledVector(axis, -len); q1.copy(p).addScaledVector(axis, len); seg.subVectors(q1, q0); toEye.subVectors(camera.position, p); side.crossVectors(seg, toEye).normalize();
    dots.quad(A.copy(q0).addScaledVector(side, -w), Bq.copy(q1).addScaledVector(side, -w), C.copy(q1).addScaledVector(side, w), D_.copy(q0).addScaledVector(side, w), r, g, b, a);
  };
  /** A line lying on the street from `p` to `q`, `w` half wide. */
  const flat = (p: THREE.Vector3, q: THREE.Vector3, w: number, r: number, g: number, b: number, a: number) => {
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1, sx = -dz / l * w, sz = dx / l * w;
    ribbons.quad(A.set(p.x - sx, p.y, p.z - sz), Bq.set(q.x - sx, q.y, q.z - sz), C.set(q.x + sx, q.y, q.z + sz), D_.set(p.x + sx, p.y, p.z + sz), r, g, b, a);
  };
  /** A number 0 to 1 that is always the same for the same two. */
  const rnd = (i: number, seed: number) => { const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };

  const trails = (f: Flyer) => {
    const L = f.look, B = FLYER.body, s = B.size / SPAN, k = L.fade * B.trail * B.glow; if (k <= 0.01) return;
    const n = f.filled, get = (arr: THREE.Vector3[], i: number) => arr[(f.head - i + TRAIL) % TRAIL];
    // The tail: a long ribbon that sways, red and blue drifting apart from it in places; and two threads that wind round it.
    const tailAt = (i: number, out: THREE.Vector3, off: number) => { const q = i / TRAIL; out.copy(get(f.tail, i)); out.y += Math.sin(clock * 4 - i * 0.28) * 0.5 * q * s; out.addScaledVector(right, Math.sin(clock * 3 - i * 0.22 + off) * (0.5 * q) * s); return out; };
    for (let i = 0; i < n - 1; i++) {
      const q = i / TRAIL, w = (0.34 * (1 - q) ** 1.2 * Math.min(1, 0.3 + i * 0.12) + 0.02) * s, a = (1 - q) ** 1.4 * k;
      tailAt(i, m0, 0); tailAt(i + 1, m1, 0);
      const torn = Math.sin(i * 12.9 + Math.floor(clock * 14) * 7.7) > 0.86, slip = torn ? Math.sin(i * 4.1 + clock * 40) * 0.5 : 0.07 * q;
      const c0 = 0.15 + 1.6 * q, c1 = 1.5 - 1.3 * q;
      strip(m0, m1, w, w * 0.96, c0, c1, 2, a * 0.9); strip(m0, m1, w * 0.25, w * 0.25, 2.2, 2.5, 3, a);
      if (torn || i % 3 === 0) { p_.copy(right).multiplyScalar(slip + 0.08); strip(A.copy(m0).add(p_).clone(), m1.clone().add(p_), w * 0.5, w * 0.5, 2.6, 0.05, 0.25, a * 0.65); p_.negate(); strip(m0.clone().add(p_), m1.clone().add(p_), w * 0.5, w * 0.5, 0.05, 0.4, 2.8, a * 0.65); }
      for (const off of [2.1, 4.2]) { tailAt(i, m0, off); tailAt(i + 1, m1, off); strip(m0, m1, 0.035 * s, 0.035 * s, off > 3 ? 2.2 : 0.2, off > 3 ? 0.15 : 1.6, off > 3 ? 1.6 : 2.4, a * 0.6); }
    }
    for (let t = 0; t < 2; t++) for (let i = 0; i < Math.min(n, 30) - 1; i++) { const a = (1 - i / 30) ** 1.6 * k * 0.8; strip(get(f.tips[t], i), get(f.tips[t], i + 1), 0.11 * s * (1 - i / 30), 0.11 * s * (1 - (i + 1) / 30), 2, 0.12, 1.4, a); }
    // Climbing: long ribbons torn from its tips and tail, breaking up behind it.
    const torn = f.streak * FLYER.climb.ribbons * L.fade;
    if (torn > 0.02) {
      [f.tips[0], f.tips[1], f.tail].forEach((arr, j) => {
        const drift = (i: number, out: THREE.Vector3) => { const q = i / TRAIL; out.copy(get(arr, i)); out.y -= q * q * 2.5 * s; return out.addScaledVector(right, (Math.sin(clock * 7 - i * 0.9 + j * 2.1) * 1.1 + (rnd(i, j + 5) - 0.5) * 1.6) * Math.min(1, q * 3) * s); };
        for (let i = 0; i < n - 1; i++) {
          const cell = rnd(Math.floor((i + Math.floor(clock * 30)) / 2), j + 1); if (cell < 0.4) continue;
          const q = i / TRAIL, w = (0.3 * (1 - q) * (0.3 + cell) * Math.abs(Math.sin(i * 1.3 + clock * 9 + j)) + 0.02) * s, a = (1 - q) * torn * 0.9, hue = (j + (cell > 0.6 ? 1 : 0)) % 2;
          drift(i, m0); drift(i + 1, m1);
          // (Faded near the eye, where a piece of it would be a slab across the picture.)
          const clear = Math.max(0, Math.min(1, (m0.distanceTo(camera.position) - 3) / 9));
          strip(m0, m1, w, w * 0.25, hue ? 2.3 : 0.1, hue ? 0.15 : 1.5, hue ? 1.7 : 2.6, a * 0.8 * clear); strip(m0, m1, 0.02 * s, 0.02 * s, 2.4, 2.8, 3.6, a * clear);
          // Flecks torn off it.
          if (cell > 0.75) sliver(m0.addScaledVector(right, (cell - 0.87) * 9 * s), UP, (0.12 + 0.3 * (1 - q)) * s, 0.05 * s, hue ? 3 : 0.4, hue ? 0.3 : 2.2, hue ? 2 : 3.2, a);
        }
      });
    }
    // A wide streak of light across it, so that it reads against the night; a glint at its mouth.
    const away = L.fade * B.glow * Math.max(0, Math.min(1, (camera.position.distanceTo(f.group.position) - 8) / 14));
    face(f.group.position, 8 * s, 2.4 * s, 0.09, 0.22, 0.5, 0.75 * away);
    p_.set(0, -0.1, 0.7).applyMatrix4(f.group.matrixWorld);
    face(p_, (1.6 + 1.4 * L.charge) * s, (0.12 + 0.02 * L.charge) * s, 0.5 + 0.4 * L.charge, 1.4 + 0.4 * L.charge, 2.2 + 0.4 * L.charge, 0.7 * L.fade);
    face(p_, (0.14 + 0.04 * L.charge) * s, (0.6 + 0.5 * L.charge) * s, 0.4 + 0.8 * L.charge, 1.2 + 0.8 * L.charge, 2 + 0.8 * L.charge, 0.5 * L.fade);
    if (f.state === "scream" && f.t < FLYER.scream.charge) gathering(f);
  };
  /** Gathering to scream: lines of static drawn into its mouth, and two faint lines feeling out toward the player. */
  const gathering = (f: Flyer) => {
    const S = FLYER.scream, k = f.t / S.charge, at = mouth(f, V(0, 0, 0)), from = V(0, 0, 0), to = V(0, 0, 0);
    for (let i = 0; i < 40; i++) {
      const run = (f.t * (1.3 + rnd(i, 4)) + rnd(i, 1)) % 1, far = 1 + 8 * (1 - run * run), y = (rnd(i, 2) - 0.5) * 7 * (1 - run * run), a = rnd(i, 3) * Math.PI * 2, x = Math.cos(a) * far, l = (0.25 + 1.1 * rnd(i, 5)) * Math.sign(x || 1);
      from.copy(at).addScaledVector(right, x); from.y += y; from.z += Math.sin(a) * far * 0.3; to.copy(from).addScaledVector(right, l * (1 - run * 0.6));
      const hue = i % 3; strip(from, to, 0.028, 0.028, hue === 1 ? 2.6 : 0.4, hue === 1 ? 0.2 : 2, hue === 2 ? 3.6 : 2.2, k * Math.min(1, run * 3));
    }
    const eye = EYE, tick = Math.floor(clock * 14), dist = at.distanceTo(eye), open = Math.tan(S.cone * Math.PI / 180) * dist;
    for (const sx of [-1, 1]) {
      from.copy(at);
      for (let i = 1; i <= 10; i++) {
        const q = i / 10 * k * 0.85; to.lerpVectors(at, eye, q); to.y -= 1.2 * q; to.addScaledVector(right, sx * open * q + (rnd(i, tick + sx) - 0.5) * 0.6);
        if (rnd(i, tick * 3 + sx) > 0.25) strip(from, to, 0.02, 0.02, sx < 0 ? 2.4 : 0.3, sx < 0 ? 0.2 : 1.8, sx < 0 ? 1.6 : 2.8, 0.55 * k * (1 - q)); from.copy(to);
      }
    }
  };
  /** The light under it: a faint beam that swings slowly, and where it meets the wet street. */
  const beam = (f: Flyer) => {
    const B = FLYER.body, k = f.look.fade * B.beam * (f.state === "dying" ? 0 : f.state === "dive" ? 0.3 : 1); if (k <= 0.01) return;
    const top = p_.set(0, -0.35, 0.3).applyMatrix4(f.group.matrixWorld).clone(), h = top.y - floorAt(top.x, top.z);
    const spot = V(top.x + Math.sin(clock * 0.7 + f.look.seed * 9) * h * 0.3 + f.vel.x * 0.25, 0, top.z + Math.cos(clock * 0.53 + f.look.seed * 5) * h * 0.3 + f.vel.z * 0.25);
    // Not onto a roof.
    if (net.top(spot.x, spot.z) > 0) return;
    spot.y = floorAt(spot.x, spot.z) + 0.07;
    const R = 2.2 + h * 0.08, near = Math.min(1, camera.position.distanceTo(spot) / 16);
    strip(top, spot, 0.2, R * 0.9, 0.12, 0.5, 0.85, 0.11 * k * near); strip(top, spot, 0.06, R * 0.25, 0.5, 0.9, 1.4, 0.12 * k * near);
    // Lines of the signal where it meets the street, of uneven lengths, running across.
    const tick = Math.floor(clock * 7);
    for (let i = 0; i < 9; i++) {
      const z = ((i / 9 + clock * 0.22) % 1) * 2 - 1, w = R * (0.35 + 1.1 * rnd(i, tick)) * (1 - 0.6 * Math.abs(z)), x = spot.x + (rnd(i, tick + 50) - 0.5) * R * 0.8, a = (1 - z * z) * k;
      m0.set(x - w, spot.y, spot.z + z * R); m1.set(x + w, spot.y, spot.z + z * R);
      flat(m0, m1, 0.22, 0.05, 0.3, 0.55, 0.45 * a); flat(m0, m1, 0.04, i % 3 ? 0.2 : 1.6, i % 3 ? 1 : 0.1, i % 3 ? 1.6 : 1, 0.7 * a);
    }
  };

  /** Where a bolt will strike: cross lines and corner brackets closing on the spot, scan lines falling down the way to it, a
   *  count of ticks above it, and at last the faint first feeler of the lightning. */
  const lock = (d: Drop) => {
    const D = FLYER.dive, k = d.t / d.warn, R = D.radius * D.lock, snap = Math.min(1, k / 0.55), ease = 1 - (1 - snap) ** 3, hot = k * k;
    const r = 0.15 + 2.8 * hot, g = 2 - 1.75 * hot, b = 2.9 - 1.4 * hot, blink = k < 0.55 ? 0.9 : Math.floor(d.t * (10 + 26 * k)) % 2 ? 1 : 0.5;
    const turn = d.turn + Math.PI / 4 + (1 - ease) * 1.1, ux = Math.cos(turn), uz = Math.sin(turn), y = d.at.y + 0.07;
    const at = (out: THREE.Vector3, a: number, c: number) => out.set(d.at.x + ux * a - uz * c, y, d.at.z + uz * a + ux * c);
    // Corner brackets: they come in turning, and snap shut a little past their place.
    const h = R * (2.2 - 1.35 * ease) * (k > 0.55 && k < 0.68 ? 0.86 : 1), leg = h * 0.55, pop = k > 0.55 && k < 0.66 ? 2 : 1;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      at(m0, sx * h, sz * h);
      for (const [a, c] of [[sx * (h - leg), sz * h], [sx * h, sz * (h - leg)]]) { at(m1, a, c); flat(m0, m1, 0.055 * pop, r, g, b, blink); flat(m0, m1, 0.22 * pop, r * 0.5, g * 0.5, b * 0.5, 0.35 * blink); }
    }
    // The cross: thin lines from well outside, reaching in to the middle.
    const out = R * (3 - 1.6 * ease), inn = R * (1.5 - 1.35 * ease);
    for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { at(m0, a * out, c * out); at(m1, a * inn, c * inn); flat(m0, m1, 0.022, r, g, b, blink); flat(m0, m1, 0.1, r * 0.4, g * 0.4, b * 0.6, 0.3 * blink); }
    // Its heart: a small cross of light that swells as the time runs out.
    at(m0, -R * 0.35 * k, 0); at(m1, R * 0.35 * k, 0); flat(m0, m1, 0.07, 3, 3, 3.6, hot); at(m0, 0, -R * 0.35 * k); at(m1, 0, R * 0.35 * k); flat(m0, m1, 0.07, 3, 3, 3.6, hot);
    // The column: scan lines falling from the ray to the spot, between two faint rails.
    const c = D.column * Math.min(1, k * 4);
    // (Faded right before the eye, where a line of it would cross the whole picture.)
    const clear = (p: THREE.Vector3) => Math.max(0, Math.min(1, (p.distanceTo(camera.position) - 2.5) / 7));
    if (c > 0.01) {
      for (let i = 0; i < 18; i++) {
        const q = (i / 18 + d.t * 1.5) % 1, w = R * (0.12 + 0.45 * q) * (0.6 + 0.8 * rnd(i, d.seed)), slip = rnd(i, Math.floor(d.t * 16) + d.seed) > 0.85 ? (rnd(i, d.seed + 3) - 0.5) * 0.8 : 0;
        m0.lerpVectors(d.from, d.at, q); m0.addScaledVector(right, -w + slip); m1.copy(m0).addScaledVector(right, w * 2);
        strip(m0, m1, 0.018, 0.018, r, g, b, c * blink * Math.min(1, q * 3) * 0.7 * clear(m0.lerp(m1, 0)));
      }
      for (const s of [-1, 1]) { m0.copy(d.from).addScaledVector(right, s * R * 0.2); m1.copy(d.at).addScaledVector(right, s * R * 0.55); strip(m0, m1, 0.008, 0.01, r, g, b, 0.2 * c * blink * clear(m1)); }
    }
    // The count: ticks above the spot, going out one by one.
    const lit = Math.ceil(5 * (1 - k));
    for (let i = 0; i < 5; i++) {
      m0.set(d.at.x, d.at.y + 1.25, d.at.z).addScaledVector(right, (i - 2) * 0.17); m1.copy(m0); m1.y += i < lit ? 0.34 : 0.1;
      strip(m0, m1, 0.045, 0.045, i < lit ? r : 0.3, i < lit ? g : 0.4, i < lit ? b : 0.6, i < lit ? blink : 0.35);
    }
    // The first feeler of the bolt, stepping down.
    if (k > 0.55) {
      const reach = (k - 0.55) / 0.45, tick = Math.floor(d.t * 30); m0.copy(d.from);
      for (let i = 1; i <= 10; i++) { m1.lerpVectors(d.from, d.at, i / 10 * reach); m1.x += (rnd(i, tick) - 0.5) * 1.1; m1.z += (rnd(i, tick + 9) - 0.5) * 1.1; strip(m0, m1, 0.025, 0.025, 1.4, 2.4, 3.4, 0.35 + 0.5 * reach); m0.copy(m1); }
    }
  };
  const bolts = (dt: number) => {
    const wide = FLYER.dive.bolt;
    for (const k of strikes) {
      if (k.age >= k.life) continue;
      k.age += dt; if (k.age >= k.life) continue;
      const u = k.age / k.life, tick = Math.floor(k.age / 0.045), a = (1 - u) ** 0.5 * (tick % 2 && u > 0.4 ? 0.35 : 1) * Math.max(0.4, Math.min(1, Math.hypot(camera.position.x - k.to.x, camera.position.z - k.to.z) / 7));
      if (tick !== k.tick) {
        k.tick = tick; const n = k.pts.length - 1;
        k.pts.forEach((p, i) => { p.lerpVectors(k.from, k.to, i / n); if (i && i < n) { const j = i % 2 ? 0.95 : 0.5; p.x += rand(-j, j); p.y += rand(-0.3, 0.3); p.z += rand(-j, j); } });
        k.forks.forEach(fork => { const root = k.pts[2 + Math.floor(Math.random() * (n - 3))], dx = rand(-1, 1), dz = rand(-1, 1); fork[0].copy(root); for (let i = 1; i < fork.length; i++) fork[i].set(fork[i - 1].x + dx * rand(0.3, 0.9), fork[i - 1].y - rand(0.1, 0.8), fork[i - 1].z + dz * rand(0.3, 0.9)); });
      }
      for (let i = 0; i < k.pts.length - 1; i++) {
        strip(k.pts[i], k.pts[i + 1], 0.11 * wide, 0.11 * wide, 3.4, 4, 5, a); strip(k.pts[i], k.pts[i + 1], 0.5 * wide, 0.5 * wide, 0.3, 1.5, 3, 0.55 * a);
        m0.copy(k.pts[i]).addScaledVector(right, 0.14 * wide); m1.copy(k.pts[i + 1]).addScaledVector(right, 0.14 * wide); strip(m0, m1, 0.13 * wide, 0.13 * wide, 2.6, 0.1, 1.6, 0.7 * a);
      }
      for (const fork of k.forks) for (let i = 0; i < fork.length - 1; i++) { const w = 0.055 * wide * (1 - i / fork.length); strip(fork[i], fork[i + 1], w, w * 0.8, 1.4, 2.6, 4, a); strip(fork[i], fork[i + 1], w * 4, w * 3, 1.4, 0.1, 1.6, 0.35 * a); }
      // The lance of it, and its foot: a flat blaze across and a spike up.
      if (u < 0.3) strip(k.from, k.to, 0.15 * wide, 0.6 * wide, 0.5, 1.2, 2.4, 0.35 * a * (1 - u / 0.3));
      m0.copy(k.to); m0.y += 0.25; face(m0, (2 + 3 * u) * wide, 0.28 * (1 - u), 2.2, 3, 4.2, a); sliver(m1.set(k.to.x, k.to.y + 1.4 * (1 - u), k.to.z), UP, 1.6 * (1 - u * 0.5), 0.3 * (1 - u) * wide, 3, 3.6, 5, a);
    }
  };
  const UP = V(0, 1, 0), c0 = V(0, 0, 0), prev = V(0, 0, 0), tip = V(0, 0, 0);
  /** What the bolts leave: a crown of water and arcs crawling the wet street, a dark scorch with glowing cracks, and steam. */
  const aftermath = (dt: number) => {
    const D = FLYER.dive, R = D.radius;
    for (const m of scorches) {
      if (m.age >= m.life) continue;
      m.age += dt; if (m.age >= m.life) continue;
      const k = 1 - m.age / m.life, seed = m.seed, near = Math.min(1, camera.position.distanceTo(m.at) / 6);
      c0.copy(m.at); c0.y -= 0.03;
      // The scorch: a torn patch, spiked, never round.
      for (let i = 0; i < 16; i++) {
        const edge = (j: number, out: THREE.Vector3) => { const a = (j % 16) / 16 * Math.PI * 2 + rnd(j % 16, seed) * 0.3, rr = R * (j % 2 ? 0.2 + 0.3 * rnd(j % 16, seed + 1) : 0.45 + 0.9 * rnd(j % 16, seed + 1) ** 2); return out.set(c0.x + Math.cos(a) * rr, c0.y, c0.z + Math.sin(a) * rr); };
        edge(i, m0); edge(i + 1, m1); marks.quad(c0, m0, m1, c0, 0.004, 0.005, 0.012, 0.7 * Math.min(1, k * 2.5));
      }
      // Cracks still glowing in it, white going to magenta.
      for (let j = 0; j < 7; j++) {
        const a = j / 7 * Math.PI * 2 + rnd(j, seed + 2) * 0.8, len = R * (0.5 + 0.8 * rnd(j, seed + 3)), flick = 0.7 + 0.3 * Math.sin(clock * 30 + j * 5);
        prev.set(c0.x, c0.y + 0.02, c0.z);
        for (let i = 1; i <= 4; i++) {
          const q = i / 4, off = (rnd(i * 9 + j, seed) - 0.5) * 0.45;
          tip.set(c0.x + Math.cos(a) * len * q - Math.sin(a) * off, c0.y + 0.02, c0.z + Math.sin(a) * len * q + Math.cos(a) * off);
          flat(prev, tip, 0.045 * (1 - q * 0.7), 1.1 + 2.4 * k * k, 0.15 + 1.6 * k * k * k, 0.9 + 1.2 * k * k, k ** 1.3 * flick); prev.copy(tip);
        }
      }
      // Arcs crawling out over the wet ground, branching, jumping.
      if (m.age < 0.8) {
        const grow = Math.min(1, m.age / 0.4), a0 = 1 - m.age / 0.8, tick = Math.floor(m.age * 18);
        for (let j = 0; j < 6; j++) {
          const a = j / 6 * Math.PI * 2 + rnd(j, seed + 4) * 1.1, len = R * (1.1 + 1.6 * rnd(j, seed + 5)) * grow;
          prev.copy(m.at);
          for (let i = 1; i <= 7; i++) {
            const q = i / 7, off = (rnd(i + j * 11, tick + seed) - 0.5) * 0.75, x = m.at.x + Math.cos(a) * len * q - Math.sin(a) * off, z = m.at.z + Math.sin(a) * len * q + Math.cos(a) * off;
            tip.set(x, floorAt(x, z) + 0.09, z); strip(prev, tip, 0.02, 0.02, 1.8, 3, 4, a0); strip(prev, tip, 0.09, 0.09, 1.3, 0.1, 1.7, 0.3 * a0);
            if (i === 3 || i === 5) { const b = a + (rnd(i, j + tick) > 0.5 ? 1 : -1) * 0.9, l = len * 0.28; m0.set(x + Math.cos(b) * l * 0.5 + (rnd(i, tick) - 0.5) * 0.3, tip.y, z + Math.sin(b) * l * 0.5); m1.set(x + Math.cos(b) * l, tip.y, z + Math.sin(b) * l); strip(tip, m0, 0.018, 0.018, 1.4, 2.6, 3.8, a0); strip(m0, m1, 0.012, 0.012, 1.4, 2.6, 3.8, a0 * 0.7); }
            prev.copy(tip);
          }
        }
      }
      // The crown of water: jets of uneven height and reach.
      if (m.age < 0.75) {
        const u = m.age / 0.75, head = Math.min(1, u * 1.35), tail = Math.max(0, u * 1.35 - 0.5);
        for (let j = 0; j < 22; j++) {
          const a = j / 22 * Math.PI * 2 + (rnd(j, seed + 6) - 0.5) * 0.9, reach = R * (0.35 + 1.3 * rnd(j, seed + 7)), high = (0.3 + 2 * rnd(j, seed + 8) ** 2) * D.splash, cx = Math.cos(a), cz = Math.sin(a);
          const on = (s: number, out: THREE.Vector3) => out.set(m.at.x + cx * reach * (0.2 + 0.8 * s), m.at.y + high * 4 * s * (1 - s), m.at.z + cz * reach * (0.2 + 0.8 * s));
          for (let i = 0; i < 7; i++) {
            // The higher part of a jet breaks into drops.
            if (i > 1 && rnd(i + j * 7, seed) < 0.15 + u * 0.6) continue;
            const s0 = tail + (head - tail) * i / 7, s1 = tail + (head - tail) * (i + 0.85) / 7, w = 0.05 * (1 - u) + 0.008, jag = (rnd(i + j * 5, seed + 2) - 0.5) * 0.14;
            on(s0, m0); on(s1, m1); m1.x += jag; m1.y += jag; strip(m0, m1, w * 0.5, w * (0.7 + i * 0.12), 0.8, 1.7, 2.5, 0.85 * (1 - u * u) * near);
          }
          on(head, m0); sliver(m0, UP, 0.14 * (1 - u) + 0.03, 0.045 * (1 - u) + 0.01, 1.8, 2.6, 3.4, (1 - u) * near);
        }
      }
      // Steam, rising in thin crooked wisps.
      const rise = Math.min(1, m.age * 2.5) * k;
      for (let j = 0; j < 7; j++) {
        const a = rnd(j, seed + 9) * Math.PI * 2, rr = R * 0.8 * rnd(j, seed + 10), base = m.age * (0.35 + 0.5 * rnd(j, seed + 11));
        prev.set(m.at.x + Math.cos(a) * rr, m.at.y + base * 0.3, m.at.z + Math.sin(a) * rr);
        for (let i = 1; i <= 4; i++) {
          tip.set(prev.x + Math.sin(clock * 3 + i * 1.7 + j) * 0.14, prev.y + 0.2 + base * 0.25, prev.z + Math.cos(clock * 2.3 + i + j * 2) * 0.14);
          strip(prev, tip, 0.07 + i * 0.07, 0.14 + i * 0.07, 0.3, 0.4, 0.55, 0.3 * rise * near * (1 - i / 5)); prev.copy(tip);
        }
      }
    }
  };
  /** The scream's wedges: fragments of picture and scan lines running at the player, bars of light left standing, static. */
  const wedges = (dt: number) => {
    const S = FLYER.scream, eye = EYE, open = Math.tan(S.cone * Math.PI / 180), at = V(0, 0, 0), to = V(0, 0, 0);
    for (const k of blasts) {
      if (!k.on) continue;
      k.age += dt; const life = S.far / S.wave + 0.45; if (k.age >= life) { k.on = false; continue; }
      const front = Math.min(S.far, k.age * S.wave), fade = Math.min(1, (life - k.age) / 0.45), seed = k.seed, tick = Math.floor(clock * 18);
      /** A place in the wedge: `d` out, `x` and `y` across it (-1 to 1): wider than it is high. */
      const place = (out: THREE.Vector3, d: number, x: number, y: number) => out.copy(k.at).addScaledVector(k.dir, d).addScaledVector(k.side, x * (d * open * 1.35 + 0.8)).addScaledVector(k.up, y * (d * open * 0.75 + 0.6));
      // Faded right before the eye, so that it sweeps past without blinding.
      const clear = (p: THREE.Vector3) => Math.max(0, Math.min(1, (p.distanceTo(eye) - 2.5) / 8));
      for (let i = 0; i < 26; i++) {
        const d = front * (1 - 0.5 * rnd(i, seed)); if (d < 1) continue;
        place(at, d, rnd(i, seed + 1) * 2 - 1, rnd(i, seed + 2) * 2 - 1);
        const w = (0.45 + 1.5 * rnd(i, seed + 3)) * (0.45 + d * 0.045), h = (0.1 + 0.4 * rnd(i, seed + 4) ** 2) * (0.5 + d * 0.03), hue = rnd(i, seed + 5);
        if (rnd(i, tick + seed) > 0.14) face(at, w, h, hue < 0.45 ? 0.15 : hue < 0.8 ? 1.9 : 1.6, hue < 0.45 ? 1.4 : hue < 0.8 ? 0.15 : 1.9, hue < 0.45 ? 2.2 : hue < 0.8 ? 1.3 : 2.3, 0.9 * fade * clear(at), frags);
      }
      // The front of it: scan lines in lengths, broken, their red and blue apart.
      for (let row = 0; row < 7; row++) {
        const y = row / 3 - 1, d = front - rnd(row, seed) * 2.2; if (d < 1) continue;
        for (let i = 0; i < 8; i++) {
          if (rnd(i + row * 9, tick * 0.5 + seed) < 0.3) continue;
          const jump = (rnd(row * 13 + i, tick) - 0.5) * 0.22, x = i / 4 - 1;
          place(at, d, x, y + jump); place(to, d, x + 0.23, y + jump); const a = fade * clear(at) * (row % 3 ? 0.65 : 1), w = 0.025 + d * 0.0016;
          strip(at, to, w, w, 1.6, 2.6, 3.4, a);
          m0.copy(at).addScaledVector(k.up, 0.16); m1.copy(to).addScaledVector(k.up, 0.16); strip(m0, m1, w * 1.8, w * 1.8, 2.6, 0.05, 0.4, a * 0.6);
          m0.copy(at).addScaledVector(k.up, -0.16); m1.copy(to).addScaledVector(k.up, -0.16); strip(m0, m1, w * 1.8, w * 1.8, 0.05, 0.5, 2.8, a * 0.6);
        }
      }
      // The edges of the wedge, torn.
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        at.copy(k.at);
        for (let i = 1; i <= 8; i++) {
          place(to, front * i / 8, sx * (1 + (rnd(i, tick + sx) - 0.5) * 0.3), sy * (1 + (rnd(i, tick + sy * 3) - 0.5) * 0.3));
          if (rnd(i * 3 + sx + sy * 2, tick) > 0.3) strip(at, to, 0.03, 0.03, sx < 0 ? 2.2 : 0.2, sx < 0 ? 0.15 : 1.7, sx < 0 ? 1.6 : 2.8, 0.45 * fade * clear(to)); at.copy(to);
        }
      }
      // Static filling it.
      for (let i = 0; i < 44; i++) {
        const d = front * Math.sqrt(rnd(i, tick + seed + 7)); place(at, d, rnd(i, tick + 1) * 2 - 1, rnd(i, tick + 2) * 2 - 1); to.copy(at).addScaledVector(k.side, 0.25 + 1.4 * rnd(i, tick + 3));
        strip(at, to, 0.02, 0.02, 1.8, 2.4, 3.2, 0.7 * fade * clear(at));
      }
      // Bars of light standing in the air where it has passed, flickering out.
      for (let i = 0; i < Math.round(S.bars); i++) {
        const d = 3 + (S.far * 0.75 - 3) * ((i + rnd(i, seed + 8)) / Math.max(1, Math.round(S.bars))), since = k.age - d / S.wave; if (since < 0 || since > 0.45) continue;
        place(at, d, rnd(i, seed + 9) * 2.2 - 1.1, (rnd(i, seed + 10) - 0.5) * 0.8);
        const h = (1.2 + 3.2 * rnd(i, seed + 11)) * (1 - since), a = (1 - since / 0.45) * clear(at) * (rnd(i, tick) > 0.2 ? 1 : 0.25), hue = i % 3;
        m0.copy(at); m0.y -= h; m1.copy(at); m1.y += h;
        strip(m0, m1, 0.05, 0.05, 2.6, 3.2, 4, a); strip(m0, m1, 0.35, 0.35, hue === 1 ? 2.4 : 0.1, hue === 1 ? 0.1 : 1.4, hue === 2 ? 3 : 1.8, 0.5 * a);
      }
    }
  };
  /** Slivers flying, and beams out of a ray. */
  const shards = (dt: number) => {
    for (const s of slivers) {
      if (s.age >= s.life) continue;
      s.age += dt; if (s.age >= s.life) continue;
      s.v.multiplyScalar(Math.exp(-dt * 2.4)); s.v.y -= s.fall * dt; s.p.addScaledVector(s.v, dt); s.axis.applyAxisAngle(s.spin, s.rate * dt);
      const k = 1 - s.age / s.life, a = Math.min(1, k * 2) * (Math.random() < 0.1 ? 0.3 : 1);
      sliver(s.p, s.axis, s.len * (0.4 + 0.6 * k), s.w * k + 0.01, s.r, s.g, s.b, a);
      strip(m0.copy(s.p).addScaledVector(s.axis, -s.len * k), m1.copy(s.p).addScaledVector(s.axis, s.len * k), 0.012, 0.012, 3, 3.4, 4, a);
    }
    for (const B of fans) {
      if (B.age >= B.life) continue;
      B.age += dt; if (B.age >= B.life) continue;
      if (B.of) B.at.copy(B.of);
      const u = B.age / B.life, grow = Math.min(1, B.age / 0.09), a = (1 - u) ** 1.4, tick = Math.floor(clock * 20);
      for (let i = 0; i < B.n; i++) {
        const l = B.long[i] * grow, flick = rnd(i, tick) > 0.18 ? 1 : 0.3, w = (0.25 + 0.6 * rnd(i, 3)) * (1 - u), hue = i % 3;
        m0.copy(B.at).addScaledVector(B.dirs[i], l * u * 0.35); m1.copy(B.at).addScaledVector(B.dirs[i], l);
        strip(m0, m1, w, 0.01, hue === 1 ? 2.8 : 0.5, hue === 1 ? 0.3 : 2.2, hue === 2 ? 4 : 2.6, 0.8 * a * flick); strip(m0, m1, w * 0.2, 0.004, 4, 4.5, 5.5, a * flick);
      }
      if (B.life > 0.8) { face(B.at, 7 + 9 * u, 0.3 * (1 - u), 2, 3, 4.5, a); face(B.at, 0.25 * (1 - u), 4 + 3 * u, 3, 2, 4, a * 0.7); }
    }
    // Lightning jumping between the falling pieces.
    if (crackle > 0) {
      crackle -= dt;
      if (Math.random() < dt * 26) {
        const live = shreds.filter(s => s.on); if (live.length > 1) {
          const s = live[Math.floor(Math.random() * live.length)];
          for (let n = 0; n < 16; n++) { const o = live[Math.floor(Math.random() * live.length)], d = s.pts[0].distanceTo(o.pts[0]); if (d > 1.2 && d < 7) { arc(s.pts[0], o.pts[Math.floor(Math.random() * 3)], 0.035, 0.11, 0.16); break; } }
        }
      }
    }
  };

  const draw = (dt: number) => {
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    for (const q of layersOf) q.begin();
    for (const f of list) if (f.busy) { trails(f); beam(f); }
    // Where the bolts will strike, then the bolts and what they leave.
    for (const d of drops) {
      if (!d.on) continue;
      d.t += dt; if (d.t >= d.warn) { burst(d); continue; }
      lock(d);
    }
    bolts(dt); aftermath(dt); wedges(dt); shards(dt);
    for (const a of arcs) {
      if (a.age >= a.life) continue;
      a.age += dt; const k = Math.max(0, 1 - a.age / a.life), flick = Math.random() < 0.3 ? 0.35 : 1;
      for (let i = 0; i < a.pts.length - 1; i++) { strip(a.pts[i], a.pts[i + 1], a.w, a.w, 1.2, 2.6, 3.6, k * flick); strip(a.pts[i], a.pts[i + 1], a.w * 5, a.w * 5, 0.5, 0.1, 1.2, k * 0.4 * flick); }
    }
    for (const s of bits) {
      if (s.age >= s.life) continue;
      s.age += dt; if (s.age >= s.life) continue;
      s.v.multiplyScalar(Math.exp(-dt * 1.4)); s.v.y -= s.fall * dt; s.p.addScaledVector(s.v, dt);
      const ground = net.height(s.p.x, s.p.z) + 0.02; if (s.p.y < ground) { s.p.y = ground; s.v.y *= -0.3; s.v.x *= 0.5; s.v.z *= 0.5; }
      const k = 1 - s.age / s.life;
      if (s.streak) { const l = Math.min(0.6, s.v.length() * 0.04) + s.size; m0.copy(s.p).addScaledVector(p_.copy(s.v).normalize(), -l); strip(m0, s.p, s.size * 0.08, s.size * 0.35, s.r, s.g, s.b, Math.min(1, k * 2)); }
      else sliver(s.p, UP, s.size * 1.7, s.size * 0.45, s.r, s.g, s.b, Math.min(1, k * 2));
    }
    // Torn strips: they flutter down, swaying, and lie a moment on the street as they go out.
    for (const s of shreds) {
      if (!s.on) continue;
      s.age += dt; if (s.age >= s.life) { s.on = false; continue; }
      const head = s.pts[0], lies = head.y <= s.ground + 0.01;
      s.v.multiplyScalar(Math.exp(-dt * 2.1)); s.v.y -= 3.6 * dt;
      if (!lies) {
        const sway = Math.sin(s.age * 6 + s.phase);
        head.addScaledVector(s.v, dt).addScaledVector(s.side, sway * 2.2 * dt); head.y += Math.abs(Math.cos(s.age * 6 + s.phase)) * 0.7 * dt;
        if (head.y < s.ground) head.y = s.ground;
      }
      // The rest of it is drawn after the head.
      const spread = 0.26 + s.width;
      for (let i = 1; i < s.pts.length; i++) {
        const p = s.pts[i], q = s.pts[i - 1]; seg.subVectors(p, q); const l = seg.length(); if (l > spread) p.copy(q).addScaledVector(seg, spread / l);
        if (!lies) { p.y -= dt * 0.25; p.addScaledVector(s.side, Math.sin(s.age * 7 + s.phase - i * 0.9) * 1.1 * dt); if (p.y < s.ground) p.y = s.ground; }
      }
      const k = 1 - s.age / s.life, fl = Math.sin(s.age * 9 + s.phase * 3), on_ = Math.random() < 0.08 ? 0.15 : 1, a = Math.min(1, k * 1.8) * on_, hue = s.hue;
      const r = 0.1 + 2.3 * hue * hue, g = 1.6 - 1.45 * hue, b = 2.4 - 0.7 * hue;
      for (let i = 0; i < s.pts.length - 1; i++) {
        const w = (j: number) => s.width * Math.abs(0.25 + 0.75 * Math.sin(s.age * 5 + s.phase + j * 0.7)) * (1 - j / s.pts.length);
        strip(s.pts[i], s.pts[i + 1], w(i), w(i + 1), r, g, b, a * (0.75 + 0.25 * fl));
        if (i % 2 === 0) strip(s.pts[i], s.pts[i + 1], 0.012, 0.012, 2.4, 2.8, 3.4, a);
      }
    }
    // A blank quad in each for the first moments, so that no shader waits for the first of them.
    if (warm > 0) { const p = m0.copy(camera.position).addScaledVector(camera.getWorldDirection(m1), 2); for (const q of layersOf) q.quad(p, p, p, p, 0, 0, 0, 0); }
    for (const q of layersOf) q.end();
  };

  // For the first pictures everything stands before the eye, too small to see, so that its shaders are made before the first ray.
  let warm = 24;
  const warming = () => {
    const a = camera.getWorldDirection(V(0, 0, 0)).multiplyScalar(3).add(camera.position), showing = warm > 1;
    for (const f of list) if (!f.busy) { f.group.position.copy(a); f.group.scale.setScalar(1e-4); f.group.visible = showing; for (const l of f.layers) { l.mesh.position.copy(a); l.mesh.scale.setScalar(1e-4); l.mesh.visible = showing; } }
    for (const m of images) if (!m.live) { m.mesh.position.copy(a); m.mesh.scale.setScalar(1e-4); m.mesh.visible = showing; }
    warm--;
  };

  const effectsGone = () => {
    for (const m of images) { m.live = false; m.mesh.visible = false; }
    for (const d of drops) d.on = false; for (const a of arcs) a.life = 0; for (const k of strikes) k.life = 0; for (const m of scorches) m.life = 0; for (const k of blasts) k.on = false; for (const s of slivers) s.life = 0; for (const B of fans) B.life = 0; crackle = 0; for (const b of bits) b.life = 0; for (const s of shreds) s.on = false;
    for (const q of layersOf) { q.begin(); q.end(); }
  };
  function clear() { for (const f of list) remove(f); effectsGone(); SIGNAL.glitch = SIGNAL.warp = 0; on = false; }

  const first = (state?: State) => list.find(f => f.busy && f.state !== "dying" && f.state !== state);
  /** The giant's line is clear: every 3 m along it, its middle and its wing tips (to each side, across the line) and a little above and below stand in open air. */
  const clearLane = (a: THREE.Vector3, b: THREE.Vector3, half: number) => {
    const n = Math.max(2, Math.ceil(a.distanceTo(b) / 3)), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, sx = -dz / l, sz = dx / l, q = V(0, 0, 0);
    for (let i = 0; i <= n; i++) { q.lerpVectors(a, b, i / n); for (const [o, h] of [[0, 0], [half, 0], [-half, 0], [half * 0.5, 0], [-half * 0.5, 0], [0, 3], [0, -3]]) if (inWall(net, p_.set(q.x + sx * o, q.y + h, q.z + sz * o))) return false; }
    return true;
  };
  (globalThis as any).NEON_FLYERS = {
    spawn: (x?: number, y?: number, z?: number) => spawn(x, y, z), clear, resume: () => { on = true; arriveAt = clock + 8; },
    get list() { return list.filter(f => f.busy); },
    /** For testing: the first ray begins at once. */
    dive: () => { const f = first("dive"); return !!f && strafe(f); },
    scream: () => { const f = first(); if (!f) return false; scream(f); return true; },
    climb: () => { const f = first(); if (!f) return false; climb(f); return true; },
    /** Director mode: a giant (`big` times its size) flies straight from `from` to `to` in `seconds`, and is gone at the end. */
    /** Director mode: the giant's line past `eye`, heading `angle` (radians in x-z): the lowest one near that heading that is clear of the
     *  buildings with room for its wings, made smaller (down to 2) to go between them; over the roofs at full size if no street will take it. */
    lane: (eye: THREE.Vector3, angle: number, behind: number, ahead: number, big = 7, roofs = false) => {
      const g = floorAt(eye.x, eye.z), line = (a: number, up: number) => { const x = Math.cos(a), z = Math.sin(a); return [V(eye.x - x * behind, g + up, eye.z - z * behind), V(eye.x + x * ahead, g + up + 2, eye.z + z * ahead)]; };
      if (!roofs) for (const up of [8, 10, 13, 16, 20, 25]) for (const k of [1, 0.7, 0.5, 0.36, 0.28].map(k => Math.max(2, big * k))) for (const da of [0, 0.05, -0.05, 0.1, -0.1, 0.16, -0.16]) {
        const [from, to] = line(angle + da, up), seen = V(0, 0, 0).lerpVectors(from, to, Math.max(0, (behind - 20) / (behind + ahead))); if (clearLane(seen, to, FLYER.body.size * k * 0.42)) return { from, to, big: k, over: false };
      }
      let top = 0; for (let i = -behind; i <= ahead; i += 4) { const x = eye.x + Math.cos(angle) * i, z = eye.z + Math.sin(angle) * i; top = Math.max(top, net.height(x, z) + net.top(x, z) - g); }
      const [from, to] = line(angle, top + 10); return { from, to, big, over: true };
    },
    pass: (from: THREE.Vector3, to: THREE.Vector3, seconds: number, big = 7) => { const f = spawn(from.x, from.y, from.z); if (!f) return undefined; f.big = big; f.from.copy(from); f.to.copy(to); f.long = seconds; f.u = 0; f.dropped = 0; f.tear = 0; become(f, "pass"); return f; },
    kill: () => { const f = first(); if (!f) return false; die(f); return true; },
    tally, FLYER,
  };

  return {
    /** The drops, sparks, strips and copies; the rays themselves stay, and drop what they were doing. */
    clear() {
      effectsGone(); SIGNAL.glitch = SIGNAL.warp = 0;
      for (const f of list) if (f.busy) { if (f.state === "dying") remove(f); else { f.head = f.filled = 0; f.look.charge = f.part = f.streak = 0; for (const l of f.layers) l.mesh.visible = false; if (f.state !== "glide") { become(f, "glide"); wander(f); } f.rest = Math.max(f.rest, 3); } }
    },
    update(dt: number, _game: Game) {
      bright.value = FLYER.body.glow;
      if (warm > 0) warming();
      if (dt <= 0) return;
      clock += dt;
      // One about, now and then two.
      if (on && clock >= arriveAt && alive() === 0) { spawn(); if (Math.random() < FLYER.arrive.pair) spawn(); arriveAt = clock + 5; }
      for (const m of images) {
        if (!m.live) continue;
        m.age += dt; const k = m.age / m.life; if (k >= 1) { m.live = false; m.mesh.visible = false; continue; }
        m.look.fade = 0.7 * (1 - k) * (Math.random() < 0.15 ? 0.3 : 1); m.look.glitch = 0.5 + k;
      }
      for (const f of list) if (f.busy) update1(f, dt);
      draw(dt);
    },
  };
}
