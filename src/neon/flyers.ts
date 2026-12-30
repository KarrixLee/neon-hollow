// The Static Ray: a great ray of light that flies between the buildings, 12 to 30 m over the street. Its wings are sheets of
// rain stretched between torn neon tubes, its edges breaking up in scan-line drift (red and blue come apart from green), and
// a long ribbon of light trails behind it. A faint beam from its belly sweeps the wet street.
// It does three things, each its own function, their numbers in FLYER (F2, "Static Ray"):
//   dive     it drops across the player's place along a line, and lets fall a row of charged drops that burst where rings warned;
//   scream   it stops, opens its wings and sends out pulses that tear the picture and slow a player who looks at it or is near;
//   climb    hit hard, it goes up fast, leaving copies of its light behind.
// Felled, it comes apart into ribbons of light that flutter down in the rain. Spells find it in TARGETS.
// Everything is made here in code, at the start; no lights of its own (a new light would make every material again).
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { abs, attribute, cos, dot, exp, float, floor, fract, hash as hash0, max, mix, normalView, normalize, positionView, positionWorld, pow, sin, smoothstep, step, time, uniform, uv, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { rand } from "./effects.ts";
import { FX, SIGNAL, TARGETS, afflict, hit, hurt, impact, inWall, type Target } from "./fx.ts";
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
  dive: { speed: 17, height: 6.5, drops: 7, spacing: 3.4, warn: 0.8, radius: 1.5, hurt: 0.45 },
  scream: { charge: 1.3, pulses: 3, gap: 0.45, glitch: 0.42, slow: 0.55, /** Felt within this, when looked at. */ far: 48, /** Felt within this, looked at or not. */ near: 20, /** How nearly it must be looked at (cosine). */ look: 0.75, ring: 34 },
  climb: { /** A blow as charged as this sends it up; so does this much harm in two seconds. */ power: 0.75, harm: 3.5, height: 38, speed: 17, time: 2.8 },
};

const SPAN = 7, POOL = 2, IMAGES = 10, TRAIL = 56, SHREDS = 150, DROPS = 24, ARCS = 40, RINGS = 14, DOTS = 700, LINES = 2600;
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

type State = "arrive" | "glide" | "lineup" | "dive" | "rise" | "scream" | "climb" | "dying";
type Flyer = {
  group: THREE.Group; look: Look; busy: boolean; target: Target; state: State; t: number; wait: number; hp: number; harm: number;
  at: THREE.Vector3; vel: THREE.Vector3; goal: THREE.Vector3; yaw: number; pitch: number; roll: number; jolt: number; tear: number; rest: number;
  /** The dive: the line's start and end, and where its drops will fall. */ from: THREE.Vector3; to: THREE.Vector3; spots: THREE.Vector3[]; dropped: number; u: number; long: number;
  pulses: number; images: number;
  /** Where the tail and the wing tips have been. */ tail: THREE.Vector3[]; tips: [THREE.Vector3[], THREE.Vector3[]]; head: number; filled: number; sampled: number;
};
type Image = { mesh: THREE.Mesh; look: Look; age: number; live: boolean; life: number };
type Drop = { on: boolean; from: THREE.Vector3; at: THREE.Vector3; t: number; warn: number };
type Arc = { pts: THREE.Vector3[]; age: number; life: number; w: number };
type Ring = { on: boolean; at: THREE.Vector3; age: number; life: number; from: number; to: number; flat: boolean; r: number; g: number; b: number; a: number };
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
  // What is drawn anew each frame: ribbons, round glows, rings.
  const tinted = (shape: "ribbon" | "round" | "ring") => {
    const m = additive(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true })), tint: N = attribute("tint", "vec4"), p: N = uv(), round: N = p.sub(0.5).length().mul(2), band: N = round.sub(0.9).div(0.075);
    m.colorNode = tint.rgb;
    m.opacityNode = tint.a.mul(shape === "ribbon" ? float(1).sub(abs(p.y.mul(2).sub(1))).clamp(0, 1).pow(1.5) : shape === "round" ? float(1).sub(round).clamp(0, 1).pow(1.6) : exp(band.mul(band).negate()));
    return m;
  };
  const ribbons = new Quads(LINES, tinted("ribbon"), 985), dots = new Quads(DOTS, tinted("round"), 986), hoops = new Quads(80, tinted("ring"), 984);
  scene.add(ribbons.mesh, dots.mesh, hoops.mesh);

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
    const points = () => Array.from({ length: TRAIL }, () => V(0, 0, 0));
    const f: Flyer = { group, look, busy: false, target: { at: V(0, 0, 0), vel: V(0, 0, 0), reach: 2.4, alive: false, struck: () => {} }, state: "glide", t: 0, wait: 0, hp: 0, harm: 0,
      at: V(0, 0, 0), vel: V(0, 0, 1), goal: V(0, 0, 0), yaw: 0, pitch: 0, roll: 0, jolt: 0, tear: 0, rest: 0, from: V(0, 0, 0), to: V(0, 0, 0), spots: [], dropped: 0, u: 0, long: 1, pulses: 0, images: 0,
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

  const drops: Drop[] = Array.from({ length: DROPS }, () => ({ on: false, from: V(0, 0, 0), at: V(0, 0, 0), t: 0, warn: 1 }));
  const arcs: Arc[] = Array.from({ length: ARCS }, () => ({ pts: Array.from({ length: 7 }, () => V(0, 0, 0)), age: 1, life: 0, w: 0 }));
  const rings: Ring[] = Array.from({ length: RINGS }, () => ({ on: false, at: V(0, 0, 0), age: 0, life: 1, from: 0, to: 1, flat: true, r: 0, g: 0, b: 0, a: 0 }));
  const bits: Dot[] = Array.from({ length: DOTS - 120 }, () => ({ p: V(0, 0, 0), v: V(0, 0, 0), age: 1, life: 0, size: 0, fall: 0, r: 0, g: 0, b: 0, streak: false }));
  const shreds: Shred[] = Array.from({ length: SHREDS }, () => ({ on: false, pts: Array.from({ length: 7 }, () => V(0, 0, 0)), v: V(0, 0, 0), side: V(1, 0, 0), age: 0, life: 1, phase: 0, hue: 0, width: 0.1, sampled: 0, ground: 0 }));
  let nextArc = 0, nextRing = 0, nextBit = 0, nextShred = 0;

  const ring = (at: THREE.Vector3, from: number, to: number, life: number, flat: boolean, r: number, g: number, b: number, a = 1) => {
    const k = rings[nextRing]; nextRing = (nextRing + 1) % RINGS; k.on = true; k.at.copy(at); k.age = 0; k.life = life; k.from = from; k.to = to; k.flat = flat; k.r = r; k.g = g; k.b = b; k.a = a;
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

  // ---------------------------------------------------------------- sound, made on the spot
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  type Kind = "arrive" | "charge" | "scream" | "dive" | "drop" | "burst" | "struck" | "climb" | "die";
  const sound = (kind: Kind, at: THREE.Vector3) => {
    if (!(globalThis as any).ThreeRT && !navigator.userActivation?.hasBeenActive) return;
    if (!audio) { audio = new AudioContext(); hiss = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    void audio.resume();
    const au_ = audio, now = au_.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 25);
    const c = at.clone().applyMatrix4(camera.matrixWorldInverse), out = au_.createStereoPanner(); out.pan.value = Math.max(-0.8, Math.min(0.8, c.x / (Math.hypot(c.x, c.z) || 1))); out.connect(au_.destination);
    const voice = (type: OscillatorType | "noise", f0: number, f1: number, len: number, vol: number, rise = 0.01, delay = 0) => {
      const start = now + delay, gain = au_.createGain(), f = au_.createBiquadFilter(); gain.connect(out); f.connect(gain); f.type = type === "noise" ? "bandpass" : "lowpass"; f.Q.value = type === "noise" ? 1.4 : 0.7;
      gain.gain.setValueAtTime(0.001, start); gain.gain.exponentialRampToValueAtTime(Math.max(0.002, vol * near), start + rise); gain.gain.exponentialRampToValueAtTime(0.001, start + len);
      if (type === "noise") { const s = au_.createBufferSource(); s.buffer = hiss; f.frequency.setValueAtTime(f0, start); f.frequency.exponentialRampToValueAtTime(f1, start + len); s.connect(f); s.start(start, Math.random()); s.stop(start + len); }
      else { const o = au_.createOscillator(); o.type = type; f.frequency.value = 3200; o.frequency.setValueAtTime(f0, start); o.frequency.exponentialRampToValueAtTime(f1, start + len); o.connect(f); o.start(start); o.stop(start + len); }
    };
    // Its voice: two sines a little apart, sliding, as a whale's call through a bad radio.
    const call = (f0: number, f1: number, len: number, vol: number, delay = 0) => { voice("sine", f0, f1, len, vol, len * 0.3, delay); voice("triangle", f0 * 1.015, f1 * 0.985, len, vol * 0.7, len * 0.3, delay); voice("sawtooth", f0 / 2, f1 / 2, len, vol * 0.18, len * 0.4, delay); };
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
    const eye = camera.position, B = FLYER.body, dir = camera.getWorldDirection(p_.clone()), facingA = Math.atan2(dir.z, dir.x);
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
  const remove = (f: Flyer) => { untarget(f); f.busy = false; f.group.visible = false; };

  /** Brings one in: at a place if said, else from high up at the edge of the arena. */
  function spawn(x?: number, y?: number, z?: number): Flyer | undefined {
    const f = list.find(f => !f.busy); if (!f) return;
    if (x !== undefined && z !== undefined) f.at.set(x, y ?? floorAt(x, z) + FLYER.body.high, z);
    else {
      const eye = camera.position, dir = camera.getWorldDirection(V(0, 0, 0)), facingA = Math.atan2(dir.z, dir.x);
      let found = false;
      for (let n = 0; n < 24 && !found; n++) { const a = facingA + rand(-0.9, 0.9), r = rand(28, 40); f.at.set(eye.x + Math.cos(a) * r, 0, eye.z + Math.sin(a) * r); f.at.y = floorAt(f.at.x, f.at.z) + FLYER.body.high + 9; found = airy(f.at, 5); }
      if (!found) f.at.set(ARENA.centre.x, floorAt(ARENA.centre.x, ARENA.centre.z) + FLYER.body.high + 9, ARENA.centre.z);
    }
    f.busy = true; f.hp = FLYER.body.health; f.harm = 0; f.jolt = 0; f.tear = 1.3; f.roll = f.pitch = 0; f.head = f.filled = f.sampled = 0; f.rest = rand(3.5, 5.5);
    f.vel.set(camera.position.x - f.at.x, 0, camera.position.z - f.at.z).normalize().multiplyScalar(FLYER.body.speed); f.yaw = Math.atan2(f.vel.x, f.vel.z);
    Object.assign(f.look, look0(), { phase: rand(0, 6) }); become(f, "arrive"); wander(f);
    f.group.position.copy(f.at); f.group.visible = true; f.target.at.copy(f.at); f.target.alive = true; TARGETS.push(f.target);
    ring(f.at, 1, 9, 0.8, false, 0.3, 1.4, 2.2, 0.8); spray(f.at, 60, 2, 6, 0, 0.07, 3, true, 1.2); sound("arrive", f.at); return f;
  }

  function struck(f: Flyer, power: number, from: THREE.Vector3) {
    if (!f.busy || f.state === "dying") return;
    const p = Math.min(1, Math.max(0, power)), harm = 1 + 2 * p;
    f.hp -= harm; f.harm += harm; f.look.flash = 1; f.tear = 1.4; f.jolt = Math.min(1.5, f.jolt + 0.5 + p); tally.hits++;
    // Knocked a little away from the eye.
    p_.subVectors(f.at, from).normalize(); f.vel.addScaledVector(p_, 2 + 4 * p);
    spray(f.at, 18 + Math.round(34 * p), 0.8, 8, 1, 0.06, 7); shed(f, 3 + Math.round(5 * p), 0.6); ring(f.at, 0.5, 3 + 3 * p, 0.3, false, 1.6, 2, 2.4, 0.7); sound("struck", f.at);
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
    // A flash, rings, a rain of light; the wings go to ribbons.
    shed(f, 90, 1); spray(f.at, 150, 1.6, 12, 2, 0.08, 6, true, 1.6); spray(f.at, 40, 2.5, 3, 0, 0.14, 1.5, false, 2.2);
    ring(f.at, 1, 14, 0.55, false, 2, 2.4, 3, 1); ring(f.at, 0.5, 8, 0.8, false, 2.4, 0.3, 1.8, 0.8);
    ring(f.at, 0.2, 5.5, 0.22, false, 5, 6, 7, 1);
    for (let i = 0; i < 8; i++) arc(f.at, p_.set(f.at.x + rand(-6, 6), f.at.y + rand(-4, 4), f.at.z + rand(-6, 6)), 0.09, 0.3);
    const seen = f.at.clone().project(camera); if (seen.z < 1 && Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1) impact(3, new THREE.Vector2((seen.x + 1) / 2, (1 - seen.y) / 2), 0.9);
    hit(camera.position, f.at, 0.45, 0.06, 40); FX.busy = Math.max(FX.busy, 3); sound("die", f.at);
    arriveAt = Math.max(arriveAt, clock + FLYER.arrive.again * rand(1, 1.5));
  }

  // ---------------------------------------------------------------- what it does
  /** Picks a line across the player's place that is clear of walls, and flies to its start. */
  function strafe(f: Flyer): boolean {
    const eye = camera.position, D = FLYER.dive, ground = floorAt(eye.x, eye.z);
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
    const D = FLYER.dive, ground = floorAt(camera.position.x, camera.position.z);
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
    if (u >= 1) { become(f, "rise"); wander(f); f.rest = FLYER.brain.rest * rand(0.7, 1.4); }
  }
  function letFall(f: Flyer, at: THREE.Vector3) {
    const d = drops.find(d => !d.on); if (!d) return;
    d.on = true; d.at.copy(at); d.from.copy(f.at); d.from.y -= 0.4; d.t = 0; d.warn = Math.max(0.15, FLYER.dive.warn); sound("drop", at);
  }
  /** A charged drop meets the street. */
  function burst(d: Drop) {
    const D = FLYER.dive, eye = camera.position; d.on = false;
    const at = d.at.clone(); at.y += 0.08;
    ring(at, 0.2, D.radius * 1.9, 0.4, true, 0.5, 2, 3, 1); ring(at, 0.1, D.radius * 1.2, 0.28, true, 2.6, 0.3, 1.8, 1);
    spray(at, 34, 0.3, 6, 4, 0.045, 14, true, 0.55); spray(at, 10, 0.5, 2, 2.5, 0.025, 4, false, 1);
    for (let i = 0; i < 4; i++) { const a = rand(0, 6.3), r = rand(0.8, 1.6) * D.radius; arc(p_.copy(at), V(at.x + Math.cos(a) * r, at.y + rand(0, 0.3), at.z + Math.sin(a) * r), 0.05, rand(0.14, 0.26), 0.25); }
    arc(at, V(at.x + rand(-0.6, 0.6), at.y + rand(2.5, 4), at.z + rand(-0.6, 0.6)), 0.08, 0.2, 0.12);
    hit(eye, at, 0.16, 0, 8); sound("burst", at); FX.busy = Math.max(FX.busy, 1.5);
    if (Math.hypot(eye.x - at.x, eye.z - at.z) < D.radius && eye.y - at.y < 3.5 && !(FX.dash.active > 0)) { hurt(at, D.hurt); tally.dropsHit++; }
  }

  /** It stops, opens up and calls: rings close on it while it gathers, then pulses run out. */
  function scream(f: Flyer) { become(f, "scream"); f.pulses = 0; tally.screams++; sound("charge", f.at); }
  function screaming(f: Flyer, dt: number) {
    const S = FLYER.scream, eye = camera.position, gather = f.t < S.charge;
    f.vel.multiplyScalar(Math.exp(-dt * 3)); f.vel.y += Math.sin(f.t * 3) * dt * 0.5;
    f.at.addScaledVector(f.vel, dt);
    f.look.charge = gather ? f.t / S.charge : Math.max(0.3, f.look.charge - dt * 1.2);
    // The telegraph: rings closing in, faster and faster.
    if (gather) { const every = 0.34 - 0.2 * f.t / S.charge; if (Math.floor(f.t / every) !== Math.floor((f.t - dt) / every)) ring(f.at, 8, 1.5, 0.4, false, 0.3, 1.3, 2.2, 0.3); if (Math.random() < dt * 30) { const q = V(f.at.x + rand(-5, 5), f.at.y + rand(-3, 3), f.at.z + rand(-5, 5)); arc(q, f.at, 0.035, 0.1); } return; }
    const n = Math.min(Math.round(S.pulses), 1 + Math.floor((f.t - S.charge) / S.gap));
    while (f.pulses < n) {
      f.pulses++; sound("scream", f.at); f.look.flash = 0.25;
      ring(f.at, 1, S.ring, 0.9, false, 0.5, 1.8, 2.8, 0.5); ring(f.at, 1, S.ring * 0.93, 0.9, false, 2.4, 0.15, 1.4, 0.3); ring(f.at, 0.5, S.ring * 0.5, 0.6, false, 1.6, 2, 2.4, 0.22);
      // Felt by one who looks at it, or is near.
      const to = V(0, 0, 0).subVectors(f.at, eye), far = to.length(), seen = camera.getWorldDirection(V(0, 0, 0)).dot(to.divideScalar(far || 1));
      if (far < S.near || (far < S.far && seen > S.look)) {
        SIGNAL.glitch = Math.max(SIGNAL.glitch, S.glitch); SIGNAL.warp = 1; SIGNAL.age = 0;
        if (f.pulses === 1) { afflict("slow", S.slow); tally.screamsFelt++; }
        FX.shake = Math.min(1, FX.shake + 0.18);
      }
      const s = f.at.clone().project(camera); if (s.z < 1) SIGNAL.at.set((s.x + 1) / 2, (1 - s.y) / 2); else SIGNAL.at.set(0.5, 0.5);
    }
    if (f.t >= S.charge + S.pulses * S.gap + 0.5) { become(f, "glide"); wander(f); f.rest = FLYER.brain.rest * rand(0.8, 1.5); }
  }

  /** Hit hard: up and away, fast, leaving copies of itself. */
  function climb(f: Flyer) {
    const C = FLYER.climb, eye = camera.position;
    become(f, "climb", C.time); f.harm = 0; f.images = 0; f.tear = 1.5; tally.climbs++;
    const away = V(f.at.x - eye.x, 0, f.at.z - eye.z).normalize();
    f.goal.set(f.at.x + away.x * 8, floorAt(f.at.x, f.at.z) + C.height, f.at.z + away.z * 8);
    if (!airy(f.goal, 4)) f.goal.set(f.at.x, f.goal.y, f.at.z);
    leaveImage(f, 0.9); sound("climb", f.at);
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
    const L = f.look, B = FLYER.body, eye = camera.position; f.t += dt;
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
      if (f.t < 1.1 && Math.floor(f.t / 0.09) > f.images) { f.images = Math.floor(f.t / 0.09); leaveImage(f, 0.7); }
      if (f.t >= f.wait || f.at.distanceTo(f.goal) < 3) { become(f, "glide"); wander(f); f.rest = Math.min(f.rest, rand(2, 4)); }
    } else {
      // Coming apart: it slows, sags, and goes out strip by strip.
      const k = Math.min(1, f.t / DYING); f.vel.multiplyScalar(Math.exp(-dt * 2)); f.vel.y -= dt * 3; f.at.addScaledVector(f.vel, dt);
      amp = 1.3; raise = 0.5 * k; flap = B.flap * 3; L.gone = Math.pow(k, 0.8); L.fade = 1 - k * k * k; L.flash = Math.max(0, 1 - f.t * 2.5); f.tear = 1.5;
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
    L.glitch = Math.min(1.5, Math.max(f.tear, f.state === "arrive" ? 1 - f.t / APPEAR : 0));

    const s = B.size / SPAN;
    f.group.scale.setScalar(s); f.group.position.copy(f.at); f.group.position.y += 0.25 * Math.sin(L.phase - 1.2) * L.amp * s;
    if (f.jolt > 0.6) { f.group.position.x += rand(-0.15, 0.15); f.group.position.y += rand(-0.15, 0.15); f.group.position.z += rand(-0.15, 0.15); }
    f.group.rotation.set(-f.pitch, f.yaw, f.roll + (f.jolt > 0 ? Math.sin(f.t * 30) * f.jolt * 0.08 : 0));
    f.group.updateMatrixWorld(true);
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
  const face = (p: THREE.Vector3, s: number, r: number, g: number, b: number, a: number, Q = dots) => {
    Q.quad(A.copy(p).addScaledVector(right, -s).addScaledVector(up, -s), Bq.copy(p).addScaledVector(right, s).addScaledVector(up, -s), C.copy(p).addScaledVector(right, s).addScaledVector(up, s), D_.copy(p).addScaledVector(right, -s).addScaledVector(up, s), r, g, b, a);
  };
  /** Flat on the street, `sx` by `sz`, turned by `turn`. */
  const lay = (p: THREE.Vector3, sx: number, sz: number, turn: number, r: number, g: number, b: number, a: number, Q = dots) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    Q.quad(A.set(p.x - c * sx + s * sz, p.y, p.z - s * sx - c * sz), Bq.set(p.x + c * sx + s * sz, p.y, p.z + s * sx - c * sz), C.set(p.x + c * sx - s * sz, p.y, p.z + s * sx + c * sz), D_.set(p.x - c * sx - s * sz, p.y, p.z - s * sx + c * sz), r, g, b, a);
  };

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
    // A glow about the whole of it, so that it reads against the night.
    face(f.group.position, 4.8 * s, 0.07, 0.16, 0.36, 0.55 * L.fade * B.glow * Math.max(0, Math.min(1, (camera.position.distanceTo(f.group.position) - 8) / 14)));
    face(p_.set(0, -0.1, 0.7).applyMatrix4(f.group.matrixWorld), (0.6 + 0.8 * L.charge) * s, 0.3 + 0.5 * L.charge, 1 + 0.6 * L.charge, 1.5 + 0.6 * L.charge, 0.4 * L.fade);
    if (f.state === "dying" && f.t < 0.35) { const k = 1 - f.t / 0.35; face(f.group.position, 4 + 9 * (1 - k), 2.4, 2.8, 3.6, k * k); face(f.group.position, 1.5, 6, 6, 7, k); }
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
    lay(spot, R * 1.7, R * 1.7, 0, 0.05, 0.3, 0.55, 0.4 * k); lay(spot, R * 0.7, R * 0.7, 0, 0.35, 0.8, 1.2, 0.25 * k);
    // Lines of the signal crossing the patch of light.
    for (let i = 0; i < 4; i++) { const z = ((i / 4 + clock * 0.35) % 1) * 2 - 1, w = R * Math.sqrt(Math.max(0, 1 - z * z)); if (w > 0.2) lay(A.set(spot.x, spot.y + 0.01, spot.z + z * R).clone(), w * 1.2, 0.07, 0, i % 2 ? 1.2 : 0.1, i % 2 ? 0.05 : 0.9, i % 2 ? 0.8 : 1.4, 0.45 * k); }
  };

  const draw = (dt: number) => {
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    ribbons.begin(); dots.begin(); hoops.begin();
    for (const f of list) if (f.busy) { trails(f); beam(f); }
    // Falling drops, and the rings that say where they land.
    for (const d of drops) {
      if (!d.on) continue;
      d.t += dt; if (d.t >= d.warn) { burst(d); continue; }
      const k = d.t / d.warn, R = FLYER.dive.radius, beat = 0.75 + 0.25 * Math.sin(d.t * (18 + 30 * k));
      const g = m0.copy(d.at); g.y += 0.06;
      lay(g, R * 1.1, R * 1.1, 0, 0.3 + 2 * k, 1.6 - 0.9 * k, 2.4 - 0.8 * k, beat, hoops);
      lay(g, R * (2.1 - 1 * k), R * (2.1 - 1 * k), 0, 0.3, 1.4, 2.2, 0.5 * (1 - k), hoops);
      lay(g, R * k, R * k, 0, 1.6, 0.15, 1.1, 0.75 * beat); lay(g, R * 1.3, R * 1.3, 0, 0.1, 0.5, 0.9, 0.5);
      // The drop: it starts where it was let go and falls onto its ring, faster and faster.
      const q = k * k * 0.75 + k * 0.25, back = Math.max(0, q - 0.12);
      const head = m1.set(d.from.x + (d.at.x - d.from.x) * Math.min(1, k * 1.6), d.from.y + (d.at.y - d.from.y) * q, d.from.z + (d.at.z - d.from.z) * Math.min(1, k * 1.6));
      const tail = V(d.from.x + (d.at.x - d.from.x) * Math.min(1, Math.max(0, k - 0.12) * 1.6), d.from.y + (d.at.y - d.from.y) * back, d.from.z + (d.at.z - d.from.z) * Math.min(1, Math.max(0, k - 0.12) * 1.6));
      strip(tail, head, 0.02, 0.2, 0.4, 1.8, 3, 0.9); face(head, 0.45, 0.5, 1.8, 3, 1); face(head, 0.14, 4, 5, 6, 1);
      if (Math.random() < dt * 25) arc(head, V(head.x + rand(-0.6, 0.6), head.y + rand(-0.6, 0.9), head.z + rand(-0.6, 0.6)), 0.025, 0.07, 0.3);
    }
    for (const k of rings) {
      if (!k.on) continue;
      k.age += dt; const u = k.age / k.life; if (u >= 1) { k.on = false; continue; }
      const size = k.from + (k.to - k.from) * (1 - (1 - u) ** 2), a = k.a * (k.from > k.to ? u : (1 - u) ** 1.3);
      if (k.flat) lay(k.at, size, size, 0, k.r, k.g, k.b, a, hoops); else face(k.at, size, k.r, k.g, k.b, a, hoops);
    }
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
      else face(s.p, s.size, s.r, s.g, s.b, Math.min(1, k * 2));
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
    if (warm > 0) { const p = m0.copy(camera.position).addScaledVector(camera.getWorldDirection(m1), 2); for (const q of [ribbons, dots, hoops]) q.quad(p, p, p, p, 0, 0, 0, 0); }
    ribbons.end(); dots.end(); hoops.end();
  };

  // For the first pictures everything stands before the eye, too small to see, so that its shaders are made before the first ray.
  let warm = 24;
  const warming = () => {
    const a = camera.getWorldDirection(V(0, 0, 0)).multiplyScalar(3).add(camera.position), showing = warm > 1;
    for (const f of list) if (!f.busy) { f.group.position.copy(a); f.group.scale.setScalar(1e-4); f.group.visible = showing; }
    for (const m of images) if (!m.live) { m.mesh.position.copy(a); m.mesh.scale.setScalar(1e-4); m.mesh.visible = showing; }
    warm--;
  };

  const effectsGone = () => {
    for (const m of images) { m.live = false; m.mesh.visible = false; }
    for (const d of drops) d.on = false; for (const a of arcs) a.life = 0; for (const r of rings) r.on = false; for (const b of bits) b.life = 0; for (const s of shreds) s.on = false;
    for (const q of [ribbons, dots, hoops]) { q.begin(); q.end(); }
  };
  function clear() { for (const f of list) remove(f); effectsGone(); SIGNAL.glitch = SIGNAL.warp = 0; on = false; }

  const first = (state?: State) => list.find(f => f.busy && f.state !== "dying" && f.state !== state);
  (globalThis as any).NEON_FLYERS = {
    spawn: (x?: number, y?: number, z?: number) => spawn(x, y, z), clear, resume: () => { on = true; arriveAt = clock + 8; },
    get list() { return list.filter(f => f.busy); },
    /** For testing: the first ray begins at once. */
    dive: () => { const f = first("dive"); return !!f && strafe(f); },
    scream: () => { const f = first(); if (!f) return false; scream(f); return true; },
    climb: () => { const f = first(); if (!f) return false; climb(f); return true; },
    kill: () => { const f = first(); if (!f) return false; die(f); return true; },
    tally, FLYER,
  };

  return {
    /** The drops, sparks, strips and copies; the rays themselves stay, and drop what they were doing. */
    clear() {
      effectsGone(); SIGNAL.glitch = SIGNAL.warp = 0;
      for (const f of list) if (f.busy) { if (f.state === "dying") remove(f); else { f.head = f.filled = 0; f.look.charge = 0; if (f.state !== "glide") { become(f, "glide"); wander(f); } f.rest = Math.max(f.rest, 3); } }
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
