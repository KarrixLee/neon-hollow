// The game's effects, for every spell: bolts, sparks, fireballs that roll into smoke, fires of many tongues with a column
// of smoke lit from below, neon shards that blink like broken data, rings along the ground, scorch marks, and the
// lights that go with them. Everything is quads, filled anew each frame into a few meshes: a handful of draws in all.
import * as THREE from "three/webgpu";
import { abs, attribute, float, mix, positionView, smoothstep, texture, time, uniform, uv, vec2, vec3 } from "three/tsl";
import { WARP } from "../picture.ts";

type N = any;
/** Noise made once, in a picture that tiles: four layers of it (red the coarsest), each of four octaves. Fire and smoke read it
 *  where they would otherwise work it out for every pixel of every layer of them, which costs a frame a few milliseconds. */
const NOISE = (() => {
  const S = 128, data = new Uint8Array(S * S * 4);
  for (let c = 0; c < 4; c++) {
    const period = [4, 6, 8, 12][c], lattice = Array.from({ length: 4 }, (_, o) => { const p = period << o; return { p, v: Float32Array.from({ length: p * p }, Math.random) }; });
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let sum = 0, amp = 0.5, total = 0;
      for (const { p, v } of lattice) {
        const fx = x / S * p, fy = y / S * p, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), at = (i: number, j: number) => v[((j % p) + p) % p * p + ((i % p) + p) % p];
        sum += amp * ((at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy); total += amp; amp *= 0.55;
      }
      data[(y * S + x) * 4 + c] = Math.round(sum / total * 255);
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
/** Noise from -1 to 1 (about as the procedural one gives it), from layer `c` of the picture. */
export const noise = (at: N, c: "r" | "g" | "b" | "a"): N => (texture(NOISE, at) as N)[c].mul(2).sub(1);
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** The city's neon: magenta, cyan, a hot yellow, violet. */ const NEON = [[3, 0.25, 1.8], [0.3, 2.4, 3], [2.8, 2.2, 0.3], [2.2, 0.4, 2.6]];
/** How bright fire is drawn: the picture's night exposure is high, and many tongues overlap. */ export const FIRE = { bright: uniform(0.35) };
/** Which way the smoke drifts, metres a second. */ const WIND = new THREE.Vector3(0.7, 0, 0.3);

/** Quads drawn as one mesh, filled anew every frame. */
class Quads {
  readonly mesh: THREE.Mesh; private readonly pos: Float32Array; private readonly tint: Float32Array; private n = 0; private readonly most: number;
  constructor(most: number, material: THREE.Material, order: number) {
    this.most = most; const g = new THREE.BufferGeometry(), uvs = new Float32Array(most * 8), idx = new Uint32Array(most * 6);
    for (let i = 0; i < most; i++) { uvs.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8); idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); }
    this.pos = new Float32Array(most * 12); this.tint = new Float32Array(most * 16);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("tint", new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.castShadow = this.mesh.receiveShadow = false;
  }
  begin() { this.n = 0; }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, r: number, g: number, bl: number, al: number) {
    if (this.n >= this.most) return; const i = this.n++;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z], i * 12); for (let k = 0; k < 4; k++) this.tint.set([r, g, bl, al], i * 16 + k * 4);
  }
  /** Only what was filled goes to the GPU; the rest is not drawn. */
  end() { const g = this.mesh.geometry; g.setDrawRange(0, this.n * 6); if (!this.n) return; for (const [name, per] of [["position", 12], ["tint", 16]] as const) { const a = g.attributes[name] as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * per); a.needsUpdate = true; } }
}

/** What a quad looks like inside: round and soft; soft across only (a bolt); a square of light; a ring; a puff that billows. */
function material(additive: boolean, shape: "round" | "ribbon" | "square" | "ring" | "puff", order = 0) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false, side: THREE.DoubleSide, /* Added light is the same in any order: one draw, not back then front. */ forceSinglePass: additive });
  const tint: N = attribute("tint", "vec4"), p: N = uv(), across: N = abs(p.y.mul(2).sub(1)), round: N = p.sub(0.5).length().mul(2), edge: N = abs(p.x.mul(2).sub(1)).max(across), band: N = round.sub(0.85).div(0.12);
  let soft: N;
  if (shape === "puff") { const t: N = time.mul(0.35).add(order), n: N = noise(p.mul(0.65).add(vec2(t.mul(0.05), order * 0.37)), "r").mul(0.65).add(noise(p.mul(1.3).sub(vec2(t.mul(0.04), t.mul(0.07))), "g").mul(0.45)); soft = float(1).sub(round.mul(1.05)).add(n.mul(0.6)).sub(0.1).clamp(0, 1).pow(1.3).mul(smoothstep(0.8, 3.5, (positionView as N).z.negate())); }
  else if (shape === "ribbon") soft = float(1).sub(across).clamp(0, 1).pow(1.6);
  else if (shape === "square") soft = float(1).sub(edge.pow(8)).mul(0.6).add(edge.pow(6).mul(0.8));
  else if (shape === "ring") soft = float(1).sub(band.mul(band)).clamp(0, 1);
  else soft = float(1).sub(round).clamp(0, 1).pow(1.4);
  m.colorNode = tint.rgb; m.opacityNode = tint.a.mul(soft); return m;
}
/** A tongue of fire on an upright quad: noise climbs it fast, it narrows to a flickering tip, and burns from white at the
 *  root through orange to red. tint: r how hot, g a seed, a how much. */
function flameMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const tint: N = attribute("tint", "vec4"), p: N = uv(), seed: N = tint.g.mul(37), t: N = time;
  const n1: N = noise(vec2(p.x.mul(0.55).add(seed.mul(0.13)), p.y.mul(0.38).sub(t.mul(0.55))), "b"), n2: N = noise(vec2(p.x.mul(1.5).add(seed.mul(0.29)), p.y.mul(1).sub(t.mul(1.15))), "a");
  const x: N = p.x.sub(0.5).mul(2).add(n1.mul(0.4).mul(p.y.add(0.15))), y: N = p.y;
  const body: N = float(1).sub(y.mul(1.08)).sub(abs(x).mul(float(1.1).add(y.mul(1.9)))).add(n1.mul(0.5)).add(n2.mul(0.22)).mul(smoothstep(0, 0.1, y));
  const d: N = body.clamp(0, 1);
  const col: N = mix(mix(vec3(0.32, 0.025, 0.004), vec3(1.15, 0.26, 0.02), smoothstep(0.06, 0.4, d)), vec3(1.7, 0.85, 0.22), smoothstep(0.66, 0.97, d));
  m.colorNode = col.mul(tint.r).mul(FIRE.bright); m.opacityNode = smoothstep(0.05, 0.28, d).mul(tint.a).mul(0.85); return m;
}

type Kind = "water" | "spark" | "neon" | "shard" | "glass" | "ember" | "flash" | "core" | "fireball" | "trail" | "smoke" | "dust";
type Bit = { kind: Kind; p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; drag: number; fall: number; hue: number; heat: number; smokes: boolean };
/** Size, life, growth a second, drag, fall (negative rises): for each kind. */
const KINDS: Record<Kind, () => [number, number, number, number, number]> = {
  water: () => [rand(0.04, 0.08), rand(0.9, 1.5), 0.35, 0.3, 9.8], spark: () => [0.03, rand(0.25, 0.5), 0, 0.5, 9.8], neon: () => [0.035, rand(0.4, 0.9), 0, 0.6, 7], shard: () => [rand(0.05, 0.16), rand(0.5, 1.3), 0, 1.6, 3], glass: () => [0.035, rand(0.5, 1.1), 0, 0.3, 9.8],
  ember: () => [rand(0.025, 0.05), rand(1.5, 3.5), 0, 0.9, -0.5], flash: () => [0.5, 0.1, 5, 0, 0], core: () => [1.5, 0.2, 26, 0, 0],
  fireball: () => [rand(0.8, 1.4), rand(0.8, 1.4), 2.2, 3.4, -2.6], trail: () => [rand(0.18, 0.3), rand(0.3, 0.5), 0.7, 1, -1], smoke: () => [rand(1, 1.6), rand(3.8, 6), 1.05, 0.55, -0.45], dust: () => [rand(0.4, 0.7), rand(1.4, 2.6), 1.5, 2.4, 0.5],
};
export type Fire = { at: () => THREE.Vector3; along: THREE.Vector3; length: number; width: number; left: number; age: number; tongues: { u: number; v: number; s: number; seed: number }[] };
type Bolt = { from: THREE.Vector3; to: THREE.Vector3; age: number; life: number; width: number; branches: number; calm: number; paths: THREE.Vector3[][]; next: number };

/** A jagged path from `a` to `b`: the middle pushed aside, again and again; across the bolt only, and little for its first `calm` metres. */
function jag(a: THREE.Vector3, b: THREE.Vector3, rough: number, depth: number, calm: number): THREE.Vector3[] {
  let pts = [a.clone(), b.clone()]; const axis = b.clone().sub(a).normalize();
  for (let d = 0; d < depth; d++) {
    const next: THREE.Vector3[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], l = p.distanceTo(q), mid = p.clone().lerp(q, rand(0.4, 0.6)), off = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)); off.addScaledVector(axis, -off.dot(axis)); next.push(mid.add(off.multiplyScalar(l * rough * Math.min(1, Math.max(0.05, mid.distanceTo(a) / calm)))), q); }
    pts = next; rough *= 0.92;
  }
  return pts;
}

export class Effects {
  private readonly bolts = new Quads(6000, material(true, "ribbon"), 990); private readonly sparks = new Quads(3000, material(true, "round"), 991); private readonly fireballs = new Quads(700, material(true, "puff", 3), 992);
  private readonly smoke = new Quads(1500, material(false, "puff", 7), 989); private readonly shards = new Quads(2400, material(true, "ribbon"), 993); private readonly rings = new Quads(16, material(true, "ring"), 988);
  private readonly flames = new Quads(500, flameMaterial(), 994); private readonly scorch = new Quads(64, material(false, "puff", 11), 987);
  // Lights are there from the start, dark: a light that comes and goes would make every material of the city again.
  readonly flash = new THREE.PointLight(0x9fe6ff, 0, 40, 2); readonly blast = new THREE.PointLight(0xff8a3a, 0, 50, 2); private readonly fireLights = [0, 1, 2].map(() => new THREE.PointLight(0xff7a2e, 0, 26, 2));
  private readonly bits: Bit[] = []; private readonly boltList: Bolt[] = []; private readonly ringList: { at: THREE.Vector3; age: number; life: number; most: number }[] = []; private readonly marks: { at: THREE.Vector3; r: number; turn: number }[] = [];
  readonly fires: Fire[] = []; private glitch = 0; private readonly blastAt = new THREE.Vector3(); private blastAge = 9; private warming = 2; private clock = 0;
  private readonly camera: THREE.Camera; private readonly ground: (x: number, z: number) => number;
  constructor(scene: THREE.Scene, camera: THREE.Camera, ground: (x: number, z: number) => number) {
    this.camera = camera; this.ground = ground;
    for (const q of [this.bolts, this.sparks, this.fireballs, this.smoke, this.shards, this.rings, this.flames, this.scorch]) scene.add(q.mesh);
    for (const l of [this.flash, this.blast, ...this.fireLights]) { l.castShadow = false; scene.add(l); }
  }

  spray(at: THREE.Vector3, n: number, kind: Kind, speed: number, up = 0, heat = 0) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); v.y += up; const [size, life, grow, drag, fall] = KINDS[kind]();
      this.bits.push({ kind, p: at.clone(), v, age: 0, life, size, grow, drag, fall, hue: Math.random(), heat, smokes: (kind === "fireball" && Math.random() < 0.75) || (kind === "trail" && Math.random() < 0.5) });
    }
  }
  /** Dust thrown out along the ground, all round. */
  dust(at: THREE.Vector3, n: number, speed: number) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), [size, life, grow, drag, fall] = KINDS.dust(); this.bits.push({ kind: "dust", p: at.clone().add(new THREE.Vector3(Math.cos(a) * 0.8, 0.2, Math.sin(a) * 0.8)), v: new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(speed * rand(0.6, 1)), age: 0, life, size, grow, drag, fall, hue: 0, heat: 0.4, smokes: false }); } }
  bolt(from: THREE.Vector3, to: THREE.Vector3, o: { width?: number; branches?: number; life?: number; calm?: number; delay?: number } = {}) { this.boltList.push({ from: from.clone(), to: to.clone(), age: -(o.delay ?? 0), life: o.life ?? 0.24, width: o.width ?? 0.06, branches: o.branches ?? 4, calm: o.calm ?? 0.01, paths: [], next: 0 }); }
  /** A spell gathering at `at`, `level` 0 to 1 (0: none): streaks of light flow into it, rings close on it. Call every frame. */
  gather(at: THREE.Vector3, level: number) { this.gatherAt.copy(at); this.gatherLevel = level; }
  /** The moment a charge is full (or half): a ring bursts out of it. */
  burst(size = 1) { this.gatherRings.push({ age: 0, life: 0.2, out: true, size }); }
  private readonly gatherAt = new THREE.Vector3(); private gatherLevel = 0; private ringClock = 0;
  private readonly inflow: { d: THREE.Vector3; t: THREE.Vector3; r: number; age: number; life: number }[] = []; private readonly gatherRings: { age: number; life: number; out: boolean; size: number }[] = [];
  /** A thin streak from `a` to `b`, as wide as it is said: no narrowing near the eye, as a bolt has. */
  private streak(a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, g: number, bl: number, al: number) {
    const { seg, toEye, side, A, B, C, D } = this; seg.subVectors(b, a); toEye.subVectors(this.camera.position, a); side.crossVectors(seg, toEye).normalize().multiplyScalar(w);
    this.bolts.quad(A.copy(a).sub(side), B.copy(b).sub(side), C.copy(b).add(side), D.copy(a).add(side), r, g, bl, al);
  }
  ring(at: THREE.Vector3, most: number, life = 0.5) { this.ringList.push({ at: at.clone(), age: 0, life, most }); }
  mark(at: THREE.Vector3, r: number) { this.marks.push({ at: at.clone(), r, turn: rand(0, 6.28) }); }
  /** A fire of many tongues over a footprint `length` along `along` by `width`, for `seconds`. */
  fire(at: () => THREE.Vector3, along: THREE.Vector3, length: number, width: number, seconds: number): Fire {
    const tongues = Array.from({ length: 16 }, (_, i) => ({ u: (i / 15 - 0.5) * 0.95 + rand(-0.04, 0.04), v: rand(-0.5, 0.5), s: rand(0.7, 1.15), seed: Math.random() }));
    const f: Fire = { at, along: along.clone().setY(0).normalize(), length, width, left: seconds, age: 0, tongues }; this.fires.push(f); return f;
  }
  /** The picture tears for a moment round `at`; more if `amount` is more. */
  glitchAt(at: THREE.Vector3, amount: number) { this.glitch = Math.max(this.glitch, amount); this.blastAt.copy(at); }
  /** A blast at `at`: the picture's ring runs out from it. */
  blastFrom(at: THREE.Vector3) { this.blastAt.copy(at); this.blastAge = 0; }

  private readonly A = new THREE.Vector3(); private readonly B = new THREE.Vector3(); private readonly C = new THREE.Vector3(); private readonly D = new THREE.Vector3();
  private readonly right = new THREE.Vector3(); private readonly up = new THREE.Vector3(); private readonly side = new THREE.Vector3(); private readonly toEye = new THREE.Vector3(); private readonly seg = new THREE.Vector3();
  /** A segment of a bolt: a ribbon turned to the eye, thinner the nearer it is, so that it never fills the picture. */
  private ribbon(p: THREE.Vector3, r: THREE.Vector3, w: number, br: number, al: number, eye: THREE.Vector3) {
    const { seg, toEye, side, A, B, C, D } = this; seg.subVectors(r, p); toEye.subVectors(eye, p); const near = Math.min(1, Math.max(0.04, toEye.length() / 6));
    side.crossVectors(seg, toEye).normalize().multiplyScalar(w * near); this.bolts.quad(A.copy(p).sub(side), B.copy(r).sub(side), C.copy(r).add(side), D.copy(p).add(side), 0.45 * br, 0.8 * br, 1.0 * br, al);
  }
  private face(Q: Quads, p: THREE.Vector3, s: number, r: number, g: number, b: number, a: number) {
    const { A, B, C, D } = this, R = this.side.copy(this.right).multiplyScalar(s), U = this.seg.copy(this.up).multiplyScalar(s);
    Q.quad(A.copy(p).sub(R).sub(U), B.copy(p).add(R).sub(U), C.copy(p).add(R).add(U), D.copy(p).sub(R).add(U), r, g, b, a);
  }
  /** A thin band across the picture, `dx`, `dy` from `p` along the eye's right and up. */
  private slab(p: THREE.Vector3, dx: number, dy: number, w: number, h: number, r: number, g: number, b: number) {
    const { A, B, C, D } = this, R = this.side.copy(this.right), U = this.seg.copy(this.up), o = this.mid.copy(p).addScaledVector(R, dx).addScaledVector(U, dy); R.multiplyScalar(w); U.multiplyScalar(h);
    this.shards.quad(A.copy(o).sub(R).sub(U), B.copy(o).add(R).sub(U), C.copy(o).add(R).add(U), D.copy(o).sub(R).add(U), r, g, b, 1);
  }
  private readonly mid = new THREE.Vector3();
  private flat(Q: Quads, p: THREE.Vector3, s: number, turn: number, r: number, g: number, b: number, a: number) {
    const c = Math.cos(turn) * s, n = Math.sin(turn) * s, { A, B, C, D } = this; Q.quad(A.set(p.x - c + n, p.y, p.z - n - c), B.set(p.x + c + n, p.y, p.z + n - c), C.set(p.x + c - n, p.y, p.z + n + c), D.set(p.x - c - n, p.y, p.z - n + c), r, g, b, a);
  }

  /** Everything that is under way is gone, and the scorch marks with it. */
  clear() {
    for (const list of [this.bits, this.boltList, this.ringList, this.marks, this.fires, this.inflow, this.gatherRings]) list.length = 0;
    this.gatherLevel = 0; this.glitch = 0; this.blastAge = 9; for (const l of [this.flash, this.blast, ...this.fireLights]) l.intensity = 0;
    for (const q of [this.bolts, this.sparks, this.fireballs, this.smoke, this.shards, this.rings, this.flames, this.scorch]) { q.begin(); q.end(); }
  }

  update(dt: number) {
    const eye = this.camera.position, ground = this.ground; this.clock += dt; const t = this.clock;
    this.flash.intensity *= Math.exp(-dt * 16); this.blast.intensity *= Math.exp(-dt * 6);
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0); this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    for (const q of [this.bolts, this.sparks, this.fireballs, this.smoke, this.shards, this.rings, this.flames, this.scorch]) q.begin();

    // Gathering: streaks spiral in, faster as they come (ease-in), more of them the fuller it is; rings close on it; the light in the hand grows.
    const L = this.gatherLevel, G = this.gatherAt;
    if (L > 0) {
      for (let n = 0; n > 0; n--) { if (n < 1 && Math.random() > n) break; const d = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); this.inflow.push({ d, t: new THREE.Vector3().crossVectors(d, this.up).normalize(), r: rand(0.05, 0.11), age: 0, life: rand(0.2, 0.32) }); }
      this.ringClock -= dt; if (this.ringClock <= 0) { this.ringClock = 0.3 - 0.17 * L; this.gatherRings.push({ age: 0, life: 0.32 - 0.08 * L, out: false, size: 1 }); }
      this.flash.position.copy(G); this.flash.intensity = Math.max(this.flash.intensity, 14 * L * L * (0.7 + 0.3 * Math.random()));
    }
    for (let i = this.inflow.length - 1; i >= 0; i--) {
      const s = this.inflow[i]; s.age += dt * (L > 0 ? 1 : 2.5); const k = s.age / s.life; if (k >= 1) { this.inflow.splice(i, 1); continue; }
      const at = (q: number) => { const dist = s.r * (1 - q * q), a = q * 1.3; return this.mid.copy(s.d).multiplyScalar(Math.cos(a)).addScaledVector(s.t, Math.sin(a)).multiplyScalar(dist).add(G); };
      const head = at(k).clone(), tail = at(Math.max(0, k - 0.14)).clone(), b = 0.35 + 1.1 * k;
      this.streak(tail, head, 0.00045, 0.2 * b, 0.75 * b, 1.4 * b, Math.min(1, k * 3) * 0.85);
    }
    for (let i = this.gatherRings.length - 1; i >= 0; i--) {
      const r = this.gatherRings[i]; r.age += dt; const k = r.age / r.life; if (k >= 1 || (!r.out && L <= 0)) { this.gatherRings.splice(i, 1); continue; }
      if (r.out) this.face(this.rings, G, (0.012 + 0.07 * Math.sqrt(k)) * r.size, 0.5, 1.5, 2.4, (1 - k) * 0.8);
      else this.face(this.rings, G, 0.006 + (0.028 + 0.01 * L) * (1 - k * k), 0.15 + 0.2 * L, 0.6 + 0.4 * L, 1.1 + 0.5 * L, (0.1 + 0.5 * k) * (0.5 + 0.5 * L));
    }

    // Bolts: a new jagged path every few hundredths of a second, flickering out.
    for (let i = this.boltList.length - 1; i >= 0; i--) {
      const b = this.boltList[i]; b.age += dt; if (b.age < 0) continue; if (b.age > b.life) { this.boltList.splice(i, 1); continue; }
      if (b.age >= b.next) { b.next = b.age + 0.045; const main = jag(b.from, b.to, 0.13, b.width > 0.04 ? 6 : 4, b.calm); b.paths = [main]; for (let k = 0; k < b.branches; k++) { const s = main[Math.floor(rand(0.2, 0.85) * main.length)], l = b.from.distanceTo(b.to) * rand(0.1, 0.3), end = s.clone().add(b.to.clone().sub(b.from).normalize().multiplyScalar(l * 0.6)).add(new THREE.Vector3(rand(-1, 1), rand(-1, 0.5), rand(-1, 1)).multiplyScalar(l)); b.paths.push(jag(s, end, 0.2, 4, 0.01)); } }
      const k = b.age / b.life, flick = [1, 0.35, 1, 0.7, 0.9, 0.4, 0.6, 0.2][Math.min(7, Math.floor(k * 8))] * (1 - k * 0.5);
      b.paths.forEach((path, j) => { const w = b.width * (j ? 0.45 : 1); for (let s = 1; s < path.length; s++) { this.ribbon(path[s - 1], path[s], w * 4, 0.22 * flick, 0.5, eye); this.ribbon(path[s - 1], path[s], w, 3 * flick, 1, eye); } });
    }

    // Fires: tongues across the footprint, tallest in the middle, flickering each on its own; glow behind them, light on the street, smoke above.
    const lit = this.fires.filter(f => f.left > 0).sort((a, b) => a.at().distanceToSquared(eye) - b.at().distanceToSquared(eye)); let haze = 0;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.age += dt; f.left -= dt; if (f.left <= 0) { this.fires.splice(i, 1); continue; }
      const s = Math.min(1, f.left / 7) * Math.min(1, f.age / 0.6), base = f.at(), under = ground(base.x, base.z), y0 = base.y - under > 1.5 ? base.y : under, across = new THREE.Vector3(-f.along.z, 0, f.along.x);
      this.toEye.subVectors(eye, base).setY(0).normalize(); const side = new THREE.Vector3(this.toEye.z, 0, -this.toEye.x);
      const tongue = (p: THREE.Vector3, h: number, w: number, hot: number, seed: number) => { const { A, B, C, D } = this, half = side.clone().multiplyScalar(w / 2); this.flames.quad(A.copy(p).sub(half), B.copy(p).add(half), C.copy(p).add(half).setY(p.y + h), D.copy(p).sub(half).setY(p.y + h), hot, seed, 0, 1); };
      // The mass of it: wide soft flames behind.
      for (let k = 0; k < 4; k++) { const u = (k / 3 - 0.5) * 0.7, h = (1.6 + 1.6 * s) * (0.85 + 0.15 * Math.sin(t * 2.3 + k * 1.7)); tongue(base.clone().addScaledVector(f.along, u * f.length).setY(y0 - 0.1), h, h * 1.15, 0.16 * s + 0.05, 0.5 + k * 0.11); }
      for (const g of f.tongues) {
        const env = 1 - (g.u * 2) ** 2 * 0.55, flick = 0.78 + 0.22 * Math.sin(t * (6 + g.seed * 5) + g.seed * 40) * Math.sin(t * (2.7 + g.seed * 3)), h = (0.7 + 2.6 * s * env) * g.s * flick;
        tongue(base.clone().addScaledVector(f.along, g.u * f.length).addScaledVector(across, g.v * f.width).setY(y0 + 0.05), h, h * (0.5 + g.seed * 0.35), 0.55 + 0.45 * s, g.seed);
      }
      // The street glows under it.
      this.flat(this.sparks, new THREE.Vector3(base.x, y0 + 0.04, base.z), f.length * 0.9, 0, 0.3 * s, 0.08 * s, 0.015 * s, 0.55 * (0.85 + 0.15 * Math.sin(t * 17)));
      // Smoke climbs, lit from below; embers rise; now and then something pops.
      const top = base.clone().setY(y0 + 1.6 + 1.2 * s);
      if (Math.random() < dt * 11 * s) this.spray(top.clone().addScaledVector(f.along, rand(-0.4, 0.4) * f.length), 1, "smoke", 0.4, 1.5 * s + 0.3, s);
      if (Math.random() < dt * 14 * s) this.spray(base.clone().addScaledVector(f.along, rand(-0.5, 0.5) * f.length).setY(y0 + 0.6), 1, "ember", 1.2, 2 + 2 * s);
      if (Math.random() < dt * 0.8 * s) { const p = base.clone().addScaledVector(f.along, rand(-0.5, 0.5) * f.length).setY(y0 + 0.8); this.spray(p, 18, "spark", 4, 2); this.spray(p, 3, "fireball", 1.5, 1); }
      const li = lit.indexOf(f); if (li >= 0 && li < this.fireLights.length) { const l = this.fireLights[li]; l.position.copy(base).setY(y0 + 1.4); l.intensity = 220 * s * (0.72 + 0.28 * Math.sin(t * 23 + li) * Math.sin(t * 7.3 + li)); }
      if (li === 0) { const seen = base.clone().setY(y0 + 1.5 + 1.5 * s).project(this.camera); if (seen.z < 1) { (WARP.heat.value as THREE.Vector2).set((seen.x + 1) / 2, (1 - seen.y) / 2); haze = s / (1 + base.distanceTo(eye) / 15); WARP.heatSize.value = Math.min(0.5, 2.2 / Math.max(1, base.distanceTo(eye))); } }
    }
    this.fireLights.forEach((l, i) => { if (i >= lit.length) l.intensity *= Math.exp(-dt * 4); }); WARP.heatAmount.value = haze;

    // Sparks, fireballs, smoke, shards: all turned to the eye.
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]; b.age += dt;
      if (b.age > b.life) { if (b.smokes) { const [size, life, grow, drag, fall] = KINDS.smoke(); this.bits.push({ kind: "smoke", p: b.p.clone(), v: b.v.clone().multiplyScalar(0.4).setY(0.8), age: 0, life: life * 0.7, size: b.size + b.grow * b.age * 0.8, grow: grow * 0.8, drag, fall, hue: 0, heat: 0.5, smokes: false }); } this.bits.splice(i, 1); continue; }
      b.v.multiplyScalar(Math.exp(-b.drag * dt)); b.v.y -= b.fall * dt; b.p.addScaledVector(b.v, dt); if (b.kind === "smoke" || b.kind === "ember" || b.kind === "dust") b.p.addScaledVector(WIND, dt * Math.min(1, b.age));
      const floor = ground(b.p.x, b.p.z); if (b.p.y < floor) { b.p.y = floor; b.v.y *= -0.35; b.v.x *= 0.5; b.v.z *= 0.5; }
      const k = b.age / b.life, s = b.size + b.grow * b.age;
      switch (b.kind) {
        case "water": this.face(this.sparks, b.p, s, 0.18, 0.26, 0.34, (1 - k) * 0.5); break;
        case "spark": this.face(this.sparks, b.p, s, 3, 2, 1.1, 1 - k); break;
        case "glass": this.face(this.sparks, b.p, s, 2.5, 3.5, 4, 1 - k); break;
        case "ember": this.face(this.sparks, b.p, s, 5, 1.4, 0.3, (1 - k) * (0.55 + 0.45 * Math.sin(b.age * 25 + b.hue * 9))); break;
        case "flash": this.face(this.sparks, b.p, s, 1.2, 1.6, 2, (1 - k) ** 2 * 0.6); break;
        case "core": this.face(this.fireballs, b.p, s, 3, 2.6, 2, (1 - k) ** 1.5 * 0.9); break;
        case "neon": { const c = NEON[Math.floor(b.hue * NEON.length)]; this.face(this.sparks, b.p, s, c[0], c[1], c[2], 1 - k); break; }
        // Torn scan lines of a broken signal, not cards: thin and wide, red apart to one side and cyan to the other; they flicker, and now and then jump sideways.
        case "shard": { if (Math.random() < 0.35) break; const c = NEON[Math.floor(b.hue * NEON.length)], f = (1 - k) * (Math.random() < 0.15 ? 1.8 : 1), wide = s * (2.5 + 5 * ((b.hue * 7.31) % 1)), tall = s * 0.16, jump = Math.random() < 0.12 ? (Math.random() - 0.5) * wide * 1.5 : 0, apart = tall * 1.6;
          this.slab(b.p, jump - apart, 0, wide, tall, 1.6 * f, 0.1 * f, 0.15 * f); this.slab(b.p, jump + apart, apart * 0.5, wide, tall, 0.1 * f, 1.1 * f, 1.6 * f); this.slab(b.p, jump, 0, wide * 0.9, tall * 0.7, c[0] * 0.5 * f, c[1] * 0.5 * f, c[2] * 0.5 * f); break; }
        case "fireball": case "trail": {
          // White, then yellow, orange, a deep red as it cools.
          const c = k < 0.12 ? [3.2, 2.5, 1.4] : k < 0.45 ? [2.2, 0.85, 0.14] : [0.9, 0.18, 0.03], w = k < 0.12 ? k / 0.12 : k < 0.45 ? (k - 0.12) / 0.33 : 1, prev = k < 0.12 ? [4, 3.6, 3] : k < 0.45 ? [3.2, 2.5, 1.4] : [2.2, 0.85, 0.14], fade = (1 - k) ** 0.8;
          this.face(this.fireballs, b.p, s, prev[0] + (c[0] - prev[0]) * w, prev[1] + (c[1] - prev[1]) * w, prev[2] + (c[2] - prev[2]) * w, fade * 0.7); break;
        }
        case "smoke": { const glow = b.heat * Math.max(0, 1 - k * 1.8) ** 2; this.face(this.smoke, b.p, s, 0.035 + 0.45 * glow, 0.03 + 0.11 * glow, 0.028 + 0.02 * glow, Math.min(1, b.age * 2) * (1 - k) ** 1.2 * 0.72); break; }
        case "dust": this.face(this.smoke, b.p, s, 0.05, 0.045, 0.04, Math.min(1, b.age * 4) * (1 - k) * 0.4); break;
      }
    }
    // Rings along the ground; scorch marks stay.
    for (let i = this.ringList.length - 1; i >= 0; i--) { const r = this.ringList[i]; r.age += dt; if (r.age > r.life) { this.ringList.splice(i, 1); continue; } const k = r.age / r.life; this.flat(this.rings, r.at, r.most * (1 - (1 - k) ** 3), 0, 1.0, 0.42, 0.12, (1 - k) ** 2 * 0.45); }
    for (const m of this.marks) this.flat(this.scorch, m.at, m.r, m.turn, 0.006, 0.005, 0.005, 0.88);

    // Warm up: a quad of each kind for the first moments, so no shader waits for the first cast.
    if (this.warming > 0) { this.warming -= dt || 0.016; const p = eye.clone().addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()), 0.5); for (const q of [this.bolts, this.sparks, this.fireballs, this.smoke, this.shards, this.rings, this.flames, this.scorch]) q.quad(p, p, p, p, 0, 0, 0, 0); }
    for (const q of [this.bolts, this.sparks, this.fireballs, this.smoke, this.shards, this.rings, this.flames, this.scorch]) q.end();

    // The picture's ring and glitch.
    this.blastAge += dt; this.glitch *= Math.exp(-dt * 9); const seen = this.blastAt.clone().project(this.camera), front = seen.z < 1;
    (WARP.blast.value as THREE.Vector2).set((seen.x + 1) / 2, (1 - seen.y) / 2); WARP.glitch.value = this.glitch > 0.01 ? this.glitch : 0; WARP.blastRing.value = front && this.blastAge < 0.6 ? (1 - this.blastAge / 0.6) ** 2 : 0; WARP.blastRadius.value = this.blastAge * 1.4;
  }
}
