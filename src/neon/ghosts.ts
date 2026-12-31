// The Echoes: people who once crossed the Scramble, caught in a moment that froze. Ordinary bodies (MakeHuman, CC0; see
// web/neon/ghosts/CREDITS.txt) drawn as ghosts: dark and see-through, static and rain running in them, a red rim, two
// red points for eyes. They appear out of a glitch and turn to the player. They do not walk: they blink from place to place
// (smeared, leaving torn copies of themselves), circle and keep their distance, step out of a charged spell's line, and
// now and then come in close. They snap an arm up and fire a fast red glitch bolt (or three) that hurts.
// Lightning Arc (or any spell) finds them in TARGETS.
// Among them are Hexers, who go for the mind: acid green and violet, hung about with broken script, floating, fading from
// place to place. They lob a slow orb that leaves a pool of poison (it poisons and slows), or whisper: if they still see
// the player when the whisper ends, the player reels.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneRig } from "three/addons/utils/SkeletonUtils.js";
import { abs, attribute, dot, float, floor, fract, hash as hash0, mix, normalView, normalize, positionLocal, positionView, positionWorld, pow, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { Effects, rand } from "./effects.ts";
import { FX, TARGETS, afflict, hurt, type Target } from "./fx.ts";
import { mixer, play } from "./sound.ts";
import { noise } from "./effects.ts";
import { ARENA } from "./arena.ts";
import { WARP } from "../picture.ts";
import type { Game, System } from "./game.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const BODIES = ["office", "woman", "man"], EACH = 2, ORBS = 10, TRAIL = 6, IMAGES = 4, BARS = 220;
/** Seconds: to appear, to gather a cast, to break apart. */ const APPEAR = 0.6, WINDUP = 0.52, DYING = 0.6;
/** Seconds at the end of the wind-up in which the aim is fixed and shown: the time to step aside. */ const TELL = 0.17;
/** The bolt: metres a second, how near the eye it must pass to hurt, and how fast it can turn after it (radians a second). */ const BOLT_SPEED = 30, HIT_RADIUS = 0.55, HOMING = 0.12;
/** Hexers: how many at most, and the share of new ghosts that are one. */ const HEXERS = 2, HEX_SHARE = 0.25;
/** Seconds: a hexer's fade from one place to another, to gather a miasma, to whisper, and how long a pool of it lies. */ const BLINK = 0.55, BREW = 0.9, WHISPER = 1.05, CLOUD_LIFE = 5;
/** Metres: the pool's reach, and how far a whisper carries. */ const CLOUD_R = 2.6, EARSHOT = 20;
const HEX_ORBS = 3, CLOUDS = 4, AURA = 30, GLYPHS = 200, PUFFS = 240;
/** A dash: seconds to settle after it, how long an afterimage lasts. */ const SETTLE = 0.13, IMAGE_LIFE = 0.34;

/** What the ghost's shader reads of its own ghost: how much of it is there, how torn, how far a cast is gathered, how far it has broken apart. */
type Look = { fade: number; glitch: number; charge: number; gone: number; seed: number; /** How hard it is dashing, and how far (metres, in the mesh's own space) its body trails behind. */ dash: number; sx: number; sz: number };
/** A ghost that has hold of the security camera: how far before the lens it stands (m), how far its head is above the lens, and how wide its arms go and how far its hands turn in to take hold. */
export const GRAB = { near: 0.32, up: 0.2, wide: 0.28, inward: 0.55 };
type Arm = { upper: THREE.Bone; lower: THREE.Bone; hand: THREE.Bone; side: number };
type Ghost = {
  group: THREE.Group; body: number; look: Look; arms: Arm[]; head: THREE.Bone; spine: THREE.Bone; rest: Map<THREE.Bone, THREE.Quaternion>; eyes: THREE.Mesh[];
  busy: boolean; target: Target; hp: number; age: number; dying: number; next: number; cast: number; orb?: Orb; yaw: number; jolt: number; tear: number; raise: number; phase: number; /** Held by the director: it has hold of the security camera, and moves as it is told. */ grab?: boolean;
  mesh: THREE.SkinnedMesh; bones: THREE.Bone[];
  /** Where it stands (the drawn body sways and twitches about this). */ at: THREE.Vector3;
  /** The dash it is in (t < 0: none). */ from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; images: number; lunge: boolean;
  nextDash: number; orbit: number; twitch: number; held: number; offset: THREE.Vector3;
  /** Seconds till it steps out of the line of a charged spell (< 0: it has not noticed), and whether it has made up its mind about this charge. */ dodge: number; marked: boolean;
  /** A curse-caster, not an Echo; and what it is casting (1 a miasma, 2 a whisper). */ hex: boolean; spell: number;
  /** Seconds still held fast (Rain Spear's chains); whether the next blow is the one that bound it; and whether that blow felled it, so that it breaks when let go. */ bound: number; pinned: boolean; doomed: boolean;
  /** Shots of this cast still to come, and seconds to the next; where the shot is aimed. */ shots: number; shotIn: number; aimed: THREE.Vector3; line: THREE.Mesh; ring: THREE.Mesh;
};
type Orb = { group: THREE.Group; cross: THREE.Mesh[]; trail: THREE.Mesh[]; past: THREE.Vector3[]; level: { value: number }; v: THREE.Vector3; origin: THREE.Vector3; owner?: Ghost; power: number; age: number; life: number; state: "free" | "held" | "flying"; /** It went by while the player was dashing: it can no longer hurt. */ grazed: boolean };
/** A torn copy of a ghost, left where it was. */
type Image = { group: THREE.Group; body: number; bones: THREE.Bone[]; look: { fade: number; age: number; seed: number; red: number }; age: number; live: boolean };
type Mote = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; r: number; g: number; b: number };
type HexOrb = { group: THREE.Group; level: { value: number }; v: THREE.Vector3; age: number; live: boolean; held: boolean };
type Cloud = { at: THREE.Vector3; age: number; live: boolean; disc: THREE.Mesh; level: { value: number }; due: number };
type Bar = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; w: number; h: number; r: number; g: number; b: number };

export async function ghosts(town: Town): Promise<System> {
  const { scene, net, city, camera } = town;
  const loader = new GLTFLoader(), templates = await Promise.all(BODIES.map(n => loader.loadAsync(new URL(`ghosts/${n}.glb`, location.href).href)));
  const floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);

  // Shards and static (this spell's lights are never lit: they are taken out before the first picture, so they cost nothing).
  const fx = new Effects(scene, camera, (x, z) => net.height(x, z));
  for (const l of [fx.flash, fx.blast, ...((fx as any).fireLights as THREE.Light[])]) scene.remove(l);
  /** Effects writes the picture's ring and glitch every frame; ours must not wipe what the other spells wrote. */
  const updateFx = (dt: number) => {
    const g = WARP.glitch.value, r = WARP.blastRing.value, rr = WARP.blastRadius.value, h = WARP.heatAmount.value, bx = (WARP.blast.value as THREE.Vector2).x, by = (WARP.blast.value as THREE.Vector2).y;
    fx.update(dt); WARP.glitch.value = g; WARP.blastRing.value = r; WARP.blastRadius.value = rr; WARP.heatAmount.value = h; (WARP.blast.value as THREE.Vector2).set(bx, by);
  };

  // The ghost's look. One material for all: what differs is read from the object being drawn.
  const own = (k: keyof Look) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.look as Look | undefined)?.[k] ?? 0) as N;
  const fade = own("fade"), glitch = own("glitch"), charge = own("charge"), gone = own("gone"), seed = own("seed"), rush = own("dash"), sx = own("sx"), sz = own("sz"), t: N = time;
  // Slices of the body slip sideways: a few thin ones, and more and farther the more it tears.
  const slip: N = (() => {
    const tick: N = floor(t.mul(18)).add(seed.mul(91)), band: N = floor(positionLocal.y.mul(13)).add(tick.mul(7.3)), thin: N = floor(positionLocal.y.mul(55)).add(tick.mul(3.1));
    const big: N = step(float(1).sub(glitch.mul(0.55)), hash(band)).mul(hash(band.add(5)).sub(0.5)).mul(glitch.mul(0.35).add(gone.mul(0.9)));
    const small: N = step(0.975, hash(thin)).mul(hash(thin.add(9)).sub(0.5)).mul(0.07);
    // Dashing, the body trails behind it in slices: a few of them far, most hardly at all.
    const strip: N = floor(positionLocal.y.mul(24)).add(floor(t.mul(36)).mul(5.7)).add(seed.mul(131)), lag: N = pow(hash(strip), 3).add(0.05);
    return positionLocal.add((vec3 as N)(big.add(small), gone.mul(gone).mul(hash(band.add(2)).sub(0.3)).mul(0.5), 0)).add((vec3 as N)(sx, 0, sz).mul(lag));
  })();
  // A hexer tears the other way: upright strips of it slide up and down, and the whole of it wavers as if under water.
  const melt: N = (() => {
    const column: N = floor(positionLocal.x.mul(17).add(positionLocal.z.mul(9))).add(floor(t.mul(11)).mul(13.7)).add(seed.mul(57).add(500));
    const lift: N = step(float(0.9).sub(glitch.mul(0.5)).sub(charge.mul(0.15)), hash(column)).mul(hash(column.add(5)).sub(0.45)).mul(glitch.mul(0.3).add(0.12).add(gone.mul(1.2)));
    const wave: N = sin(positionLocal.y.mul(9).add(t.mul(5)).add(seed.mul(20))).mul(charge.mul(0.03).add(0.018));
    return positionLocal.add((vec3 as N)(wave, lift.add(gone.mul(gone).mul(0.35)), sin(positionLocal.y.mul(13).sub(t.mul(4))).mul(0.015))).add((vec3 as N)(sx, 0, sz).mul(0.2));
  })();
  const flesh = (hex: boolean) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    m.positionNode = hex ? melt : slip;
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), hex ? 1.8 : 2.4);
    const y: N = positionWorld.y, scan: N = smoothstep(0.35, 0.65, fract(y.mul(hex ? 9 : 24).sub(t.mul(1.7)))), roll: N = pow(fract(y.mul(0.45).sub(t.mul(hex ? -0.8 : 0.55)).add(seed)), 14);
    // Static: small blocks of the body, new twenty times a second. Rain: short bright runs falling inside it.
    const cell: N = floor(positionLocal.mul(hex ? 42 : 95)), grain: N = hash(cell.x.add(cell.y.mul(157)).add(cell.z.mul(1129)).add(floor(t.mul(20)).mul(31.7)).add(4096));
    const column: N = floor(positionLocal.x.mul(70).add(positionLocal.z.mul(41)).add(200)), drop: N = pow(fract(positionLocal.y.mul(hex ? -2.2 : 2.2).add(t.mul(hash(column).mul(1.2).add(1.6))).add(hash(column.add(17)).mul(9))), 18).mul(step(0.62, hash(column.add(3))));
    const flick: N = hash(floor(t.mul(14)).add(seed.mul(57))).mul(hex ? 0.75 : 0.25).add(hex ? 0.55 : 0.8);
    const hot: N = hex ? (vec3 as N)(0.22, 1, 0.02) : (vec3 as N)(1, 0.012, 0.09), other: N = hex ? (vec3 as N)(0.36, 0.015, 0.95) : (vec3 as N)(0.7, 0.01, 0.38);
    // A hexer's two colours crawl over it in patches.
    const height: N = hex ? sin(positionLocal.y.mul(7).add(positionLocal.x.mul(11)).sub(t.mul(3))).mul(0.5).add(0.5) : smoothstep(0.2, 1.6, positionLocal.y);
    const edge: N = mix(hot, other, height).mul(rim).mul(charge.mul(0.9).add(1.25)).mul(scan.mul(0.55).add(0.6));
    m.colorNode = (hex ? (vec3 as N)(0.008, 0.016, 0.012) : (vec3 as N)(0.012, 0.014, 0.024)).add((hex ? (vec3 as N)(0.06, 0.2, 0.03) : (vec3 as N)(0.055, 0.06, 0.085)).mul(grain.pow(8))).add(edge)
      .add((hex ? (vec3 as N)(0.2, 0.05, 0.4) : (vec3 as N)(0.16, 0.24, 0.36)).mul(drop)).add((hex ? (vec3 as N)(0.05, 0.22, 0.02) : (vec3 as N)(0.22, 0.012, 0.06)).mul(roll)).add(hot.mul(charge.mul(charge).mul(0.1)))
      .add((vec3 as N)(0.5, 0.75, 1.0).mul(step(0.86, hash(floor(y.mul(38)).add(floor(t.mul(30)).mul(13.1))))).mul(rush)).mul(flick);
    const body: N = float(0.42).add(grain.mul(0.2)).sub(scan.oneMinus().mul(0.2)).add(rim.mul(0.4)).add(drop.mul(0.3)).add(roll.mul(0.25));
    // Fading away towards the feet, and breaking into blocks as it goes.
    const block: N = floor(positionLocal.mul(16)), kept: N = step(gone, hash(block.x.add(block.y.mul(61)).add(block.z.mul(269)).add(2048)));
    m.opacityNode = body.mul(smoothstep(-0.05, 0.75, positionLocal.y).mul(0.85).add(0.15)).mul(fade).mul(kept).clamp(0, 1);
    return m;
  };
  const skin = flesh(false), hexSkin = flesh(true);
  // Its shape first into the depth, so that only its nearest surface is drawn: a glassy body, not a tangle of insides.
  const shell = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, colorWrite: false, fog: false }); shell.positionNode = slip;
  const hexShell = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, colorWrite: false, fog: false }); hexShell.positionNode = melt;

  // The torn copies a dash leaves: light only, in cyan or red, cut into slices that slide apart and drop out as they age.
  const copied = (k: keyof Image["look"]) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.image as Image["look"] | undefined)?.[k] ?? 0) as N;
  const imFade = copied("fade"), imAge = copied("age"), imSeed = copied("seed"), imRed = copied("red");
  const echo = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  {
    const band: N = floor(positionLocal.y.mul(17)).add(floor(t.mul(24)).mul(9.1)).add(imSeed.mul(211));
    echo.positionNode = positionLocal.add((vec3 as N)(hash(band).sub(0.5).mul(imAge.mul(0.55).add(0.06)).mul(step(0.45, hash(band.add(3)))), 0, 0));
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), 1.6);
    const lines: N = smoothstep(0.3, 0.7, fract(positionWorld.y.mul(30).add(t.mul(3))));
    echo.colorNode = mix(mix((vec3 as N)(0.04, 0.55, 0.9), (vec3 as N)(1.0, 0.02, 0.16), imRed.clamp(0, 1)), (vec3 as N)(0.15, 0.8, 0.12), step(1.5, imRed)).mul(rim.mul(1.3).add(0.14)).mul(lines.mul(0.8).add(0.35));
    echo.opacityNode = imFade.mul(step(imAge.mul(0.75), hash(band.add(7)))).mul(smoothstep(-0.05, 0.6, positionLocal.y).mul(0.8).add(0.2)).clamp(0, 1);
  }

  /** A soft glow: bright where it faces the eye, nothing at its edge. */
  const glowing = (r: number, g: number, b: number, power: number, level?: N) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate())));
    m.colorNode = (vec3 as N)(r, g, b); const a: N = pow(facing.clamp(0, 1), power); m.opacityNode = level ? a.mul(level) : a; return m;
  };
  const orbLevel: N = uniform(1).onObjectUpdate(({ object }: any) => object?.userData?.level?.value ?? 0);
  /** Flat light of one colour, as strong as the object's level says: shards, lines, rings. */
  const flat = (r: number, g: number, b: number) => { const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }); m.colorNode = (vec3 as N)(r, g, b); m.opacityNode = orbLevel; return m; };
  const ball = new THREE.SphereGeometry(1, 16, 12), shard = new THREE.OctahedronGeometry(1, 0), loop = new THREE.RingGeometry(0.86, 1, 6), rod = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
  const coreMat = glowing(5, 0.7, 1.1, 0.5, orbLevel), haloMat = glowing(1.3, 0.008, 0.2, 2.4, orbLevel), eyeMat = glowing(7, 0.08, 0.05, 0.5, orbLevel), glintMat = glowing(1.2, 0.0, 0.01, 2.6, orbLevel);
  const crossMat = flat(2.6, 0.04, 0.55), trailMat = flat(1.7, 0.015, 0.3), lineMat = flat(2.2, 0.02, 0.2), ringMat = flat(2.4, 0.02, 0.5);
  const extra = (m: THREE.Mesh, order: number) => { m.onBeforeRender = () => {}; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; m.renderOrder = order; return m; };
  /** A mesh with a level of its own, in the scene. */
  const lit = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number, level: { value: number }, parent: THREE.Object3D = scene) => { const m = extra(new THREE.Mesh(geometry, material), order); m.userData.level = level; m.frustumCulled = false; parent.add(m); return m; };

  // Static: little bars of red light that jump about. One draw for all of them.
  const barMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }); barMat.colorNode = (vec3 as N)(1, 1, 1);
  const barMesh = extra(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), barMat, BARS), 13) as THREE.InstancedMesh; barMesh.frustumCulled = false; scene.add(barMesh);
  const bars: Bar[] = Array.from({ length: BARS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 1, life: 0, w: 0, h: 0, r: 0, g: 0, b: 0 }));
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), J = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0), colour = new THREE.Color();
  for (let i = 0; i < BARS; i++) { barMesh.setMatrixAt(i, none); barMesh.setColorAt(i, colour.setRGB(0, 0, 0)); }
  let nextBar = 0;
  /** `n` bars about `at` (spread `sx`, `sy`, `sx` metres), flying at up to `speed`; `cyan` of them in ten are cyan. */
  const crackle = (at: THREE.Vector3, n: number, sx: number, sy: number, speed: number, width = 0.22, cyan = 0.15) => {
    for (let i = 0; i < n; i++) {
      const b = bars[nextBar]; nextBar = (nextBar + 1) % BARS; const cold = Math.random() < cyan;
      b.p.set(at.x + rand(-sx, sx), at.y + rand(-sy, sy), at.z + rand(-sx, sx)); b.v.set(rand(-1, 1), rand(-0.35, 0.35), rand(-1, 1)).multiplyScalar(speed);
      b.age = 0; b.life = rand(0.1, 0.32); b.w = width * rand(0.3, 1.4); b.h = rand(0.008, 0.028); b.r = cold ? 0.1 : rand(1.6, 3.5); b.g = cold ? 1.2 : 0.03; b.b = cold ? 2 : rand(0.1, 0.8);
    }
  };
  const updateBars = (dt: number) => {
    for (let i = 0; i < BARS; i++) {
      const b = bars[i]; if (b.age >= b.life) continue;
      b.age += dt; if (b.age >= b.life) { barMesh.setMatrixAt(i, none); continue; }
      b.p.addScaledVector(b.v, dt); b.v.multiplyScalar(Math.exp(-dt * 7)); const k = 1 - b.age / b.life, on = Math.random() < 0.8 ? k : 0;
      J.copy(b.p); J.x += rand(-0.03, 0.03); J.z += rand(-0.03, 0.03);
      barMesh.setMatrixAt(i, M.compose(J, camera.quaternion, S.set(b.w * (0.4 + 0.6 * k), b.h, 1))); barMesh.setColorAt(i, colour.setRGB(b.r * on, b.g * on, b.b * on));
    }
    barMesh.instanceMatrix.needsUpdate = true; barMesh.instanceColor!.needsUpdate = true;
  };

  // The hexer's things: broken script (signs of no language), miasma, its orb, and the pools it leaves.
  const hexEyeMat = glowing(0.8, 7, 0.1, 0.5, orbLevel), hexGlintMat = glowing(0.35, 0.02, 1.1, 2.6, orbLevel), hexCoreMat = glowing(0.7, 3.2, 0.25, 0.7, orbLevel), hexHaloMat = glowing(0.3, 0.03, 0.9, 2.2, orbLevel);
  const curseMat = flat(0.8, 0.12, 2.4);
  const script = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d")!; x.fillStyle = "#000"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "#fff"; x.lineCap = "square";
    for (let n = 0; n < 16; n++) {
      const ox = (n % 4) * 64 + 10, oy = Math.floor(n / 4) * 64 + 10, at = () => Math.floor(Math.random() * 4) * 14;
      for (let s = 0; s < 6; s++) { x.lineWidth = s < 2 ? 6 : 4; const a = at(), b = at(), l = 14 + at() * 0.7, way = Math.random(); x.beginPath(); x.moveTo(ox + a, oy + b); if (way < 0.42) x.lineTo(ox + Math.min(44, a + l), oy + b); else if (way < 0.82) x.lineTo(ox + a, oy + Math.min(44, b + l)); else x.lineTo(ox + Math.min(44, a + l * 0.7), oy + Math.min(44, b + l * 0.7)); x.stroke(); }
    }
    const tex = new THREE.CanvasTexture(c); return tex;
  })();
  const glyphGeometry = new THREE.PlaneGeometry(1, 1), glyphCount = HEXERS * AURA + GLYPHS;
  glyphGeometry.setAttribute("cell", new THREE.InstancedBufferAttribute(Float32Array.from({ length: glyphCount }, () => Math.floor(Math.random() * 16)), 1));
  const glyphMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  {
    const c: N = attribute("cell", "float"), column: N = c.sub(floor(c.div(4)).mul(4)), row: N = floor(c.div(4));
    glyphMat.colorNode = (vec3 as N)(1, 1, 1); glyphMat.opacityNode = (texture(script, uv().add((vec2 as N)(column, row)).mul(0.25)) as N).r;
  }
  const puffMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  {
    const round: N = uv().sub(0.5).length().mul(2), n: N = noise(uv().mul(0.6).add((vec2 as N)(t.mul(0.03), t.mul(-0.05))), "r");
    // Fading as it comes to the eye, so that standing in it does not blank the picture.
    puffMat.colorNode = (vec3 as N)(1, 1, 1); puffMat.opacityNode = float(1).sub(round).add(n.mul(0.5)).sub(0.05).clamp(0, 1).mul(smoothstep(0.6, 3, (positionView as N).z.negate())).mul(float(1).sub(round).clamp(0, 1));
  }
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, order: number) => {
    const m = extra(new THREE.InstancedMesh(geometry, material, count), order) as THREE.InstancedMesh; m.frustumCulled = false;
    for (let i = 0; i < count; i++) { m.setMatrixAt(i, none); m.setColorAt(i, colour.setRGB(0, 0, 0)); }
    scene.add(m); return m;
  };
  const glyphMesh = instanced(glyphGeometry, glyphMat, glyphCount, 13), puffMesh = instanced(new THREE.PlaneGeometry(1, 1), puffMat, PUFFS, 11.5);
  /** Bits that drift and fade, in one of the instanced meshes from `first` on. */
  const motes = (mesh: THREE.InstancedMesh, first: number, count: number) => {
    const all: Mote[] = Array.from({ length: count }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 1, life: 0, size: 0, grow: 0, r: 0, g: 0, b: 0 }));
    let next = 0;
    return {
      put(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, r: number, g: number, b: number) {
        const m = all[next]; next = (next + 1) % count; m.p.set(x, y, z); m.v.set(vx, vy, vz); m.age = 0; m.life = life; m.size = size; m.grow = grow; m.r = r; m.g = g; m.b = b;
      },
      update(dt: number) {
        for (let i = 0; i < count; i++) {
          const m = all[i]; if (m.age >= m.life) continue;
          m.age += dt; if (m.age >= m.life) { mesh.setMatrixAt(first + i, none); continue; }
          m.p.addScaledVector(m.v, dt); m.v.multiplyScalar(Math.exp(-dt * 1.5)); const k = m.age / m.life, on = Math.min(1, k * 5) * (1 - k);
          mesh.setMatrixAt(first + i, M.compose(m.p, camera.quaternion, S.setScalar(m.size + m.grow * m.age))); mesh.setColorAt(first + i, colour.setRGB(m.r * on, m.g * on, m.b * on));
        }
      },
      clear() { for (let i = 0; i < count; i++) { all[i].life = 0; mesh.setMatrixAt(first + i, none); } mesh.instanceMatrix.needsUpdate = true; },
    };
  };
  const glyphs = motes(glyphMesh, HEXERS * AURA, GLYPHS), puffs = motes(puffMesh, 0, PUFFS);
  /** `n` signs thrown from about `at`. */
  const scatter = (at: THREE.Vector3, n: number, spread: number, tall: number, speed: number, lift = 0.4) => {
    for (let i = 0; i < n; i++) { const violet = Math.random() < 0.45; glyphs.put(at.x + rand(-spread, spread), at.y + rand(-tall, tall), at.z + rand(-spread, spread), rand(-speed, speed), rand(-speed, speed) * 0.5 + lift, rand(-speed, speed), rand(0.5, 1.4), rand(0.06, 0.17), 0, violet ? 1.1 : 0.35, violet ? 0.2 : 2.4, violet ? 2.8 : 0.3); }
  };
  const miasma = (x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, strength = 1) => {
    const violet = Math.random() < 0.3; puffs.put(x, y, z, vx, vy, vz, life, size, grow, (violet ? 0.2 : 0.06) * strength, (violet ? 0.02 : 0.3) * strength, (violet ? 0.36 : 0.03) * strength);
  };
  const hexOrbs: HexOrb[] = Array.from({ length: HEX_ORBS }, () => {
    const group = new THREE.Group(), level = { value: 0 };
    lit(ball, hexCoreMat, 12, level, group).scale.setScalar(0.13); lit(ball, hexHaloMat, 12, level, group).scale.setScalar(0.42); group.visible = false; scene.add(group);
    return { group, level, v: new THREE.Vector3(), age: 0, live: false, held: false };
  });
  const poolMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  {
    const round: N = uv().sub(0.5).length().mul(2), a: N = noise(uv().mul(1.4).add((vec2 as N)(t.mul(0.05), 0)), "g"), b: N = noise(uv().mul(2.6).sub((vec2 as N)(0, t.mul(0.09))), "b");
    const veins: N = pow(float(1).sub(abs(a.add(b.mul(0.6)))).clamp(0, 1), 5), lip: N = smoothstep(0.7, 0.9, round.add(a.mul(0.2))).mul(float(1).sub(smoothstep(0.9, 1, round.add(a.mul(0.2)))));
    poolMat.colorNode = mix((vec3 as N)(0.08, 0.5, 0.03), (vec3 as N)(0.25, 0.02, 0.6), smoothstep(-0.3, 0.4, b));
    poolMat.opacityNode = veins.mul(0.55).add(lip).add(0.08).mul(float(1).sub(smoothstep(0.85, 1, round))).mul(orbLevel).clamp(0, 1);
  }
  const disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const clouds: Cloud[] = Array.from({ length: CLOUDS }, () => { const level = { value: 0 }, m = lit(disc, poolMat, 9, level); m.visible = false; return { at: new THREE.Vector3(), age: 0, live: false, disc: m, level, due: 0 }; });
  const spill = (at: THREE.Vector3) => {
    let c = clouds.find(c => !c.live); if (!c) c = clouds.reduce((a, b) => a.age > b.age ? a : b);
    c.live = true; c.age = 0; c.due = 0; c.at.set(at.x, floorAt(at.x, at.z), at.z); c.disc.position.set(at.x, c.at.y + 0.04, at.z); c.disc.visible = true;
    for (let i = 0; i < 26; i++) { const a = rand(0, 6.28), s = rand(1, 4.5); miasma(at.x, c.at.y + 0.3, at.z, Math.cos(a) * s, rand(0.1, 1.2), Math.sin(a) * s, rand(0.6, 1.3), rand(0.5, 1), 1.2, 1.5); }
    scatter(d.set(at.x, c.at.y + 0.4, at.z), 18, 0.3, 0.2, 2.5, 0.8); sound("splat", at);
  };

  // The bodies, made now (two of each) and reused: nothing is built while the game runs.
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qp = new THREE.Quaternion(), d = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const list: Ghost[] = [];
  const make = (body: number, hex = false): Ghost => {
    const group = cloneRig(templates[body].scene) as THREE.Group, look: Look = { fade: 0, glitch: 0, charge: 0, gone: 0, seed: Math.random(), dash: 0, sx: 0, sz: 0 };
    let mesh!: THREE.SkinnedMesh; group.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const bone = (n: string) => group.getObjectByName(n) as THREE.Bone;
    mesh.material = hex ? hexSkin : skin; extra(mesh, 10.5); mesh.userData.look = look; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 3.4);
    const depth = extra(new THREE.SkinnedMesh(mesh.geometry, hex ? hexShell : shell), 10) as THREE.SkinnedMesh; depth.userData.look = look; depth.bind(mesh.skeleton, mesh.bindMatrix); depth.boundingSphere = mesh.boundingSphere;
    depth.position.copy(mesh.position); depth.quaternion.copy(mesh.quaternion); depth.scale.copy(mesh.scale); mesh.parent!.add(depth);
    // The eyes: where the model's eyeballs are, carried by the head.
    const head = bone("head"), places = (mesh.userData.eyes ?? (mesh.parent as THREE.Object3D).userData.eyes ?? [[0.028, 1.45, 0.13], [-0.028, 1.45, 0.13]]) as number[][];
    const inverse = mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(head)], level = { value: 0 };
    const eyes = places.map(p => {
      const at = new THREE.Vector3(p[0], p[1], p[2] + 0.012).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse);
      const eye = extra(new THREE.Mesh(ball, hex ? hexEyeMat : eyeMat), 11); eye.scale.setScalar(0.0048); eye.position.copy(at); eye.userData.level = level; head.add(eye);
      const glint = extra(new THREE.Mesh(ball, hex ? hexGlintMat : glintMat), 11); glint.scale.setScalar(2.8); glint.userData.level = level; eye.add(glint); return eye;
    });
    group.updateMatrixWorld(true);
    const arms = ["r", "l"].map(s => { const hand = bone(`hand_${s}`); return { upper: bone(`upperarm_${s}`), lower: bone(`lowerarm_${s}`), hand, side: Math.sign(hand.getWorldPosition(v).x) || 1 }; });
    const spine = bone("spine_02"), rest = new Map<THREE.Bone, THREE.Quaternion>();
    for (const b of [head, spine, ...arms.flatMap(a => [a.upper, a.lower])]) rest.set(b, b.quaternion.clone());
    const line = lit(rod, lineMat, 12, { value: 0 }), ring = lit(loop, hex ? curseMat : ringMat, 12, { value: 0 });
    if (hex) group.scale.setScalar(1.07); line.visible = ring.visible = false;
    const g: Ghost = { group, body, look, arms, head, spine, rest, eyes, busy: false, target: { at: new THREE.Vector3(), reach: 0.7, alive: false, struck: () => {} }, hp: 0, age: 0, dying: -1, next: 0, cast: -1, yaw: 0, jolt: 0, tear: 0, raise: 0, phase: Math.random() * 6.28,
      hex, spell: 0, mesh, bones: mesh.skeleton.bones, at: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: -1, dur: 0.14, images: 0, lunge: false, bound: 0, pinned: false, doomed: false, nextDash: 0, orbit: 1, twitch: 1, held: 0, offset: new THREE.Vector3(), dodge: -1, marked: false, shots: 0, shotIn: 0, aimed: new THREE.Vector3(), line, ring };
    g.target.struck = power => struck(g, power); g.target.bind = seconds => bind(g, seconds);
    scene.add(group); return g;
  };
  for (let k = 0; k < EACH; k++) for (let b = 0; b < BODIES.length; b++) list.push(make(b));
  for (let k = 0; k < HEXERS; k++) list.push(make(1, true));

  // The afterimages: a few rigs of each body, posed once when they are left and still from then on.
  /** A still copy costs no matrix work while it lies unused or unmoving. */
  const thaw = (o: THREE.Object3D, on: boolean) => o.traverse(c => { c.matrixAutoUpdate = c.matrixWorldAutoUpdate = on; });
  const images: Image[] = [];
  for (let b = 0; b < BODIES.length; b++) for (let k = 0; k < IMAGES; k++) {
    const group = cloneRig(templates[b].scene) as THREE.Group, look = { fade: 0, age: 0, seed: Math.random(), red: 0 };
    let mesh!: THREE.SkinnedMesh; group.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    mesh.material = echo; extra(mesh, 10.6); mesh.userData.image = look; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.8);
    group.visible = false; scene.add(group); group.updateMatrixWorld(true); thaw(group, false);
    images.push({ group, body: b, bones: mesh.skeleton.bones, look, age: 0, live: false });
  }
  const leaveImage = (g: Ghost, red: number) => {
    let m: Image | undefined; for (const o of images) if (o.body === g.body && (!m || (!o.live && m.live) || (o.live === m.live && o.age > m.age))) m = o;
    if (!m) return;
    thaw(m.group, true); m.group.position.copy(g.group.position); m.group.quaternion.copy(g.group.quaternion);
    for (let i = 0; i < m.bones.length; i++) { m.bones[i].position.copy(g.bones[i].position); m.bones[i].quaternion.copy(g.bones[i].quaternion); }
    m.group.updateMatrixWorld(true); thaw(m.group, false);
    m.age = 0; m.live = true; m.group.visible = true; m.look.fade = 0.85; m.look.age = 0; m.look.red = red; m.look.seed = Math.random();
  };

  const orbs: Orb[] = Array.from({ length: ORBS }, () => {
    const group = new THREE.Group(), level = { value: 0 };
    lit(shard, coreMat, 12, level, group).scale.set(0.075, 0.075, 0.3); lit(ball, haloMat, 12, level, group).scale.set(0.3, 0.3, 0.55);
    // Two thin shards across it, turning: what shows of a bolt that comes straight at the eye.
    const cross = [0, 1].map(() => { const m = lit(shard, crossMat, 12, level, group); m.scale.set(0.42, 0.018, 0.018); return m; });
    const trail = Array.from({ length: TRAIL }, () => { const m = lit(rod, trailMat, 12, { value: 0 }); m.visible = false; return m; });
    scene.add(group); return { group, cross, trail, past: Array.from({ length: TRAIL + 1 }, () => new THREE.Vector3()), level, v: new THREE.Vector3(), origin: new THREE.Vector3(), power: 0, age: 0, life: 0, state: "free", grazed: false };
  });
  const freeOrb = (o: Orb) => { o.state = "free"; o.owner = undefined; o.level.value = 0; o.group.visible = false; for (const m of o.trail) m.visible = false; };

  // Sounds, made on the spot.
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  const ready = () => {
    /* ThreeRT has no userActivation and needs no click before it may play. */ if (!(globalThis as any).ThreeRT && !navigator.userActivation?.hasBeenActive) return false;
    if (!audio) { const shared = mixer(); if (!shared) return false; audio = shared.ctx; hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    return true;
  };
  /** A whisper with no words: breath through two shifting mouth-shapes, coming in syllables and growing. */
  const whisper = (at: THREE.Vector3) => {
    if (!ready()) return;
    const a = audio!, now = a.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 14), out = a.createGain(), src = a.createBufferSource(), len = WHISPER + 0.25;
    src.buffer = hiss; src.loop = true; out.connect(mixer()!.sfx); out.gain.setValueAtTime(0.001, now);
    for (let s = 0, at = 0; at < WHISPER; s++) { const step = rand(0.08, 0.17); out.gain.linearRampToValueAtTime(near * (0.25 + 0.55 * at / WHISPER), now + at + step * 0.35); out.gain.linearRampToValueAtTime(near * 0.04, now + at + step); at += step; }
    out.gain.linearRampToValueAtTime(0.001, now + len);
    for (const base of [650, 2300]) { const f = a.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 9; for (let k = 0; k <= 8; k++) f.frequency.linearRampToValueAtTime(base * rand(0.7, 1.5), now + len * k / 8); src.connect(f); f.connect(out); }
    src.start(now); src.stop(now + len);
  };
  const sound = (kind: "appear" | "cast" | "throw" | "hit" | "die" | "dash" | "fizz" | "graze" | "splat" | "lob" | "fade", at: THREE.Vector3) => {
    if (!ready() || !audio) return;
    const a = audio, now = a.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 9);
    // The big moments are recordings; the rest, and these till they are loaded, are made here.
    const rec = ({ appear: ["ghost-appear", 0.5], throw: ["ghost-cast", 0.45], hit: ["ghost-hit", 0.65], die: ["ghost-die", 0.6] } as Partial<Record<typeof kind, [string, number]>>)[kind];
    if (rec && play(rec[0], { gain: rec[1] * Math.min(1, 0.15 + near) })) return;
    const [len, from, to, vol, noisy] = ({ appear: [0.5, 2400, 500, 0.12, 1], cast: [WINDUP, 110, 1300, 0.16, 0], throw: [0.22, 1900, 120, 0.26, 0], dash: [0.2, 6500, 450, 0.34, 1], fizz: [0.18, 4200, 1500, 0.16, 1], graze: [0.3, 700, 5200, 0.22, 1], splat: [0.6, 900, 110, 0.4, 1], lob: [0.5, 220, 70, 0.14, 0], fade: [0.5, 300, 2600, 0.14, 1], hit: [0.6, 130, 40, 0.5, 0], die: [0.7, 3200, 180, 0.3, 1] } as const)[kind];
    const gain = a.createGain(), filter = a.createBiquadFilter(); gain.connect(mixer()!.sfx); filter.connect(gain);
    gain.gain.setValueAtTime(0.001, now); gain.gain.exponentialRampToValueAtTime(vol * near, now + (kind === "cast" ? len * 0.9 : 0.02)); gain.gain.exponentialRampToValueAtTime(0.001, now + len);
    // A dash and a fizzle stutter, as a broken signal does.
    if (kind === "dash" || kind === "fizz") { gain.gain.cancelScheduledValues(now); for (let k = 0; k < 9; k++) gain.gain.setValueAtTime(Math.max(0.001, vol * near * (k % 3 === 2 ? 0.05 : 1 - k / 11)), now + k * len / 9); gain.gain.setValueAtTime(0.001, now + len); }
    if (noisy) { const src = a.createBufferSource(); src.buffer = hiss; filter.type = "bandpass"; filter.Q.value = 2; filter.frequency.setValueAtTime(from, now); filter.frequency.exponentialRampToValueAtTime(to, now + len); src.connect(filter); src.start(now); src.stop(now + len); }
    else { filter.type = "lowpass"; filter.frequency.value = 1800; for (const k of [1, 1.508]) { const o = a.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(from * k, now); o.frequency.exponentialRampToValueAtTime(to * k, now + len); o.connect(filter); o.start(now); o.stop(now + len); } }
  };

  const alive = () => list.filter(g => g.busy && g.dying < 0).length;
  /** Open ground: nothing overhead (roofs are buildings too), and no car or street furniture standing there. */
  const open = (x: number, z: number) => {
    const r = net.roofs as any, i = Math.floor((x - r.x0) / r.step), j = Math.floor((z - r.z0) / r.step);
    if (i >= 0 && j >= 0 && i < r.w && j < r.h && r.data[j * r.w + i] > 0) return false;
    return !city.find("car.", x, z, 2.6).length && !city.find("prop.", x, z, 1.2).length;
  };
  /** A free spot 12 to 30 m from the player, mostly where they are looking. */
  const spot = (): [number, number] | undefined => {
    const eye = camera.position; camera.getWorldDirection(w); const facing = Math.atan2(w.z, w.x);
    for (let n = 0; n < 24; n++) {
      const a = Math.random() < 0.75 ? facing + rand(-0.75, 0.75) : rand(0, Math.PI * 2), r = rand(12, 30), x = eye.x + Math.cos(a) * r, z = eye.z + Math.sin(a) * r;
      if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) > ARENA.radius - 3) continue;
      if (list.some(g => g.busy && Math.hypot(g.group.position.x - x, g.group.position.z - z) < 3)) continue;
      if (open(x, z)) return [x, z];
    }
  };
  const burst = (at: THREE.Vector3, n: number) => { fx.spray(at, n, "shard", 3.5, 0.6); fx.spray(at, n >> 2, "neon", 4, 0.5); };
  function spawn(x: number, z: number, kind?: "echo" | "hexer"): Ghost | undefined {
    // About one in four comes as a hexer, and never more than two of those at once.
    /* One hexer is always about (if a slot is free), and others come now and then. */ const hex = kind ? kind === "hexer" : list.some(g => g.hex && !g.busy) && (Math.random() < HEX_SHARE || !list.some(g => g.hex && g.busy));
    const free = list.filter(g => !g.busy && g.hex === hex); if (!free.length) return;
    const used = (b: number) => list.filter(g => g.busy && g.body === b).length; free.sort((a, b) => used(a.body) - used(b.body) || Math.random() - 0.5);
    const g = free[0], p = g.group.position.set(x, floorAt(x, z), z);
    g.at.copy(p); g.t = -1; g.lunge = false; g.nextDash = rand(1.2, 3); g.orbit = Math.random() < 0.5 ? -1 : 1; g.twitch = rand(0.5, 2); g.held = 0; g.offset.set(0, 0, 0); g.dodge = -1; g.marked = false; g.shots = 0; g.spell = 0; Object.assign(g.look, { dash: 0, sx: 0, sz: 0 });
    g.bound = 0; g.pinned = g.doomed = false; g.group.rotation.z = 0;
    if (hex) g.nextDash = rand(3, 6);
    g.busy = true; g.hp = 1; g.age = 0; g.dying = -1; g.cast = -1; g.next = rand(1.4, 3.5); g.jolt = 0; g.tear = 1; g.raise = 0;
    g.yaw = Math.atan2(camera.position.x - x, camera.position.z - z); g.group.rotation.y = g.yaw; g.group.visible = true; Object.assign(g.look, { fade: 0, glitch: 1, charge: 0, gone: 0 });
    g.target.at.set(x, p.y + 1.05, z); g.target.alive = true; TARGETS.push(g.target);
    burst(d.set(x, p.y + 1, z), 10); sound("appear", g.target.at); return g;
  }
  const uncast = (g: Ghost) => { if (g.hex) for (const o of hexOrbs) if (o.held && o.group.userData.owner === g) freeHex(o); g.spell = 0; if (g.orb?.state === "held") freeOrb(g.orb); g.orb = undefined; g.cast = -1; g.shots = 0; g.line.visible = g.ring.visible = false; };
  const freeHex = (o: HexOrb) => { o.live = o.held = false; o.level.value = 0; o.group.visible = false; };
  const leave = (g: Ghost) => { const i = TARGETS.indexOf(g.target); if (i >= 0) TARGETS.splice(i, 1); g.target.alive = false; uncast(g); g.t = -1; g.bound = 0; g.pinned = g.doomed = false; g.group.rotation.z = 0; g.look.dash = g.look.sx = g.look.sz = 0; };
  const respawns: number[] = [];
  function struck(g: Ghost, power: number) {
    if (!g.busy || g.dying >= 0) return;
    g.hp -= (0.35 + 0.65 * Math.min(1, Math.max(0, power))) * (g.hex ? 0.5 : 1); g.tear = 1.3; g.jolt = 1; burst(g.target.at, 8 + Math.round(power * 14));
    const pinned = g.pinned; g.pinned = false;
    // A hit breaks its cast. (One held fast stays where it is held.)
    uncast(g); g.next = Math.max(g.next, rand(1.5, 3)); g.t = -1; g.lunge = false; if (g.bound <= 0) g.at.copy(g.group.position); g.offset.set(0, 0, 0); g.look.dash = g.look.sx = g.look.sz = 0; g.nextDash = Math.min(g.nextDash, rand(0.4, 1.2));
    if (g.hp > 0.001) return;
    // Felled by the very blow that chained it: it breaks only when the chains do. Any other blow ends it at once.
    if (pinned && g.bound > 0) { g.doomed = true; return; }
    die(g);
  }
  function die(g: Ghost) {
    g.dying = 0; leave(g); if (g.hex) { scatter(g.target.at, 90, 0.3, 0.9, 1.6, 0.9); for (let i = 0; i < 18; i++) miasma(g.target.at.x + rand(-0.3, 0.3), g.target.at.y + rand(-0.8, 0.6), g.target.at.z + rand(-0.3, 0.3), rand(-0.6, 0.6), rand(0.2, 1.2), rand(-0.6, 0.6), rand(0.8, 1.8), rand(0.3, 0.7), 0.6, 1.4); } burst(g.target.at, g.hex ? 12 : 36); fx.spray(g.target.at, 30, "spark", 5, 1); sound("die", g.target.at); respawns.push(clock + rand(3, 6));
  }

  /** Held fast: whatever it was doing is broken off, and it stays where it is. */
  function bind(g: Ghost, seconds: number) {
    if (!g.busy || g.dying >= 0) return;
    uncast(g); g.t = -1; g.lunge = false; g.dodge = -1; g.marked = false; g.look.dash = g.look.sx = g.look.sz = 0; g.look.charge = 0; g.raise = 0; g.offset.set(0, 0, 0); g.held = 0;
    if (g.bound <= 0) g.at.copy(g.group.position);
    g.bound = Math.max(g.bound, seconds); g.pinned = true;
  }
  /** While it is held: it wrenches against the chains, shaking and tearing, and cannot get away. */
  const strain = (g: Ghost, dt: number) => {
    g.bound -= dt;
    const wrench = Math.pow(Math.abs(Math.sin(clock * 7.3 + g.phase)), 3), p = g.group.position;
    p.set(g.at.x + rand(-0.025, 0.025), g.at.y + rand(-0.012, 0.012) + 0.03 * wrench, g.at.z + rand(-0.025, 0.025));
    g.group.rotation.z = Math.sin(clock * 31 + g.phase) * 0.045 + Math.sin(clock * 7.3 + g.phase) * 0.07;
    g.jolt = 0.35 + 0.8 * wrench; g.tear = Math.max(g.tear, 0.45 + 0.6 * wrench);
    g.target.at.set(g.at.x, g.at.y + 1.05, g.at.z);
    if (Math.random() < dt * 14) crackle(g.target.at, 2, 0.3, 0.7, 1.2, 0.2, 0.9);
    if (g.bound > 0) return;
    g.bound = 0; g.pinned = false; g.group.rotation.z = 0;
    if (g.doomed) die(g); else { g.next = Math.max(g.next, rand(0.8, 1.6)); g.nextDash = rand(0.3, 0.9); }
  };

  /** Points `bone` (whose child is `child`) along `dir`, in the ghost's own space. */
  const aim = (g: Ghost, bone: THREE.Bone, child: THREE.Object3D, dir: THREE.Vector3) => {
    const rest = g.rest.get(bone)!; qp.identity(); for (let o = bone.parent; o && o !== g.group; o = o.parent) qp.premultiply(o.quaternion);
    v.copy(child.position).normalize().applyQuaternion(rest); w.copy(dir).normalize().applyQuaternion(q2.copy(qp).invert()); bone.quaternion.copy(q.setFromUnitVectors(v, w)).multiply(rest);
  };
  /** Turns `bone` from its rest about an axis of the ghost's own space. */
  const bend = (g: Ghost, bone: THREE.Bone, pitch: number, roll: number) => {
    qp.identity(); for (let o = bone.parent; o && o !== g.group; o = o.parent) qp.premultiply(o.quaternion);
    q.setFromAxisAngle(X, pitch).multiply(q2.setFromAxisAngle(Z, roll)); bone.quaternion.copy(qp).invert().multiply(q).multiply(qp).multiply(g.rest.get(bone)!);
  };
  const pose = (g: Ghost) => {
    const k = g.raise, sway = Math.sin(clock * 1.1 + g.phase);
    // Into a dash it leans the way it goes.
    let lean = 0, side = 0;
    if (g.t >= 0) { const x = g.to.x - g.from.x, z = g.to.z - g.from.z, l = Math.hypot(x, z) || 1, s = Math.sin(g.yaw), c = Math.cos(g.yaw), much = g.look.dash * 0.4; side = (x * c - z * s) / l * much; lean = (x * s + z * c) / l * much; }
    bend(g, g.spine, -0.35 * g.jolt + 0.02 * sway + lean, 0.015 * Math.sin(clock * 0.7 + g.phase) - side);
    for (let i = 0; i < 2; i++) {
      const a = g.arms[i], s = a.side, raised = i === 0 ? k : 0;
      d.set(s * ((g.hex ? 0.5 : 0.17) + 0.02 * sway), -1, 0.03).lerp(v.set(s * 0.2, 0.02, 1), raised).addScaledVector(Z, -0.5 * g.jolt); aim(g, a.upper, a.lower, d);
      d.set(s * (g.hex ? 0.35 : 0.1), -1, g.hex ? 0.45 : 0.14).lerp(v.set(-s * 0.02, 0.16 + (g.cast >= 0 ? rand(-0.05, 0.05) : 0), 1), raised); aim(g, a.lower, a.hand, d);
    }
    // The head: down or up to the player's eye, and tipped a little to one side, as no living person holds it for long.
    const eye = camera.position, p = g.group.position, pitch = -Math.atan2(eye.y - (p.y + 1.5), Math.max(1, Math.hypot(eye.x - p.x, eye.z - p.z)));
    bend(g, g.head, Math.max(-0.5, Math.min(0.5, pitch)) + 0.08, Math.sin(clock * 0.45 + g.phase * 3) * 0.2 + (g.tear > 0.3 ? rand(-0.25, 0.25) : 0) + (g.hex ? 0.18 + (g.spell === 2 ? 0.75 * Math.min(1, g.cast * 4) + rand(-0.07, 0.07) : 0) : 0));
  };

  let clock = 0, want = 4, retarget = 18, /** No ghost starts a cast before this: they take turns. */ nextCast = 0, warm = 20, begun = 1.2;
  const ahead = new THREE.Vector3();
  const throwFrom = (g: Ghost) => {
    const a = g.arms[0]; g.group.updateMatrixWorld(true); a.hand.getWorldPosition(ahead);
    return ahead.add(v.set(camera.position.x - ahead.x, 0, camera.position.z - ahead.z).normalize().multiplyScalar(0.12));
  };

  /** Whether nothing built stands between a ghost's head and the eye. */
  const sees = (g: Ghost) => {
    const eye = camera.position, r = net.roofs as any, hx = g.group.position.x, hy = g.group.position.y + 1.55, hz = g.group.position.z, n = Math.ceil(Math.hypot(eye.x - hx, eye.z - hz) / 0.8);
    for (let k = 1; k < n; k++) {
      const u = k / n, x = hx + (eye.x - hx) * u, z = hz + (eye.z - hz) * u, i = Math.floor((x - r.x0) / r.step), j = Math.floor((z - r.z0) / r.step);
      if (i >= 0 && j >= 0 && i < r.w && j < r.h) { const top = r.data[j * r.w + i]; if (top > 0 && hy + (eye.y - hy) * u < net.height(x, z) + top) return false; }
    }
    return true;
  };
  /** Starts a hexer on a spell: a whisper if it can be heard, else (or as often) a miasma. */
  const curse = (g: Ghost, which?: "miasma" | "whisper") => {
    const far = g.group.position.distanceTo(camera.position), spell = which ? (which === "whisper" ? 2 : 1) : far < EARSHOT - 1 && Math.random() < 0.5 && sees(g) ? 2 : 1;
    if (spell === 1) {
      const o = hexOrbs.find(o => !o.live); if (!o) return;
      o.live = o.held = true; o.group.userData.owner = g; o.group.visible = true; o.level.value = 0; o.group.position.copy(throwFrom(g)); sound("cast", g.target.at);
    } else whisper(g.target.at);
    g.cast = 0; g.spell = spell; nextCast = clock + rand(1.6, 3);
  };
  const cursing = (g: Ghost, dt: number) => {
    const eye = camera.position, look = g.look, whole = g.spell === 2 ? WHISPER : BREW; g.cast += dt; const k = Math.min(1, g.cast / whole); look.charge = k;
    if (g.spell === 1) {
      g.raise += (1 - g.raise) * (1 - Math.exp(-dt * 7));
      const o = hexOrbs.find(o => o.held && o.group.userData.owner === g), hand = J.copy(throwFrom(g));
      if (o) { o.group.position.copy(hand).y += 0.12; o.level.value = k; o.group.scale.setScalar((0.2 + 0.8 * k) * (1 + 0.15 * Math.sin(clock * 17))); }
      if (Math.random() < dt * 30) miasma(hand.x + rand(-0.3, 0.3), hand.y + rand(-0.2, 0.35), hand.z + rand(-0.3, 0.3), 0, rand(0.1, 0.5), 0, 0.5, 0.2, 0.3, 1.5);
      if (k < 1) return;
      if (o) {
        // Lobbed at where the player stands.
        o.held = false; o.age = 0; o.v.set(eye.x - o.group.position.x, floorAt(eye.x, eye.z) - o.group.position.y, eye.z - o.group.position.z);
        const time = Math.max(0.7, o.v.length() / 10); o.v.divideScalar(time); o.v.y += 4.5 * time / 2; sound("lob", o.group.position);
      }
    } else {
      g.raise += (0 - g.raise) * (1 - Math.exp(-dt * 4));
      // The warning: rings open out from its tilted head, faster as it goes on.
      g.ring.visible = true; g.ring.position.copy(g.group.position).y += 1.58; g.ring.quaternion.copy(camera.quaternion); g.ring.rotateZ(clock * 2.5);
      const beat = (g.cast * (2 + 3 * k)) % 1; g.ring.scale.setScalar(0.22 + beat * (0.5 + k)); (g.ring.userData.level as { value: number }).value = (1 - beat) * (0.3 + 0.7 * k);
      if (Math.random() < dt * 25 * k) { d.subVectors(eye, g.ring.position).normalize().multiplyScalar(rand(5, 10)); glyphs.put(g.ring.position.x + rand(-0.3, 0.3), g.ring.position.y + rand(-0.3, 0.2), g.ring.position.z + rand(-0.3, 0.3), d.x, d.y, d.z, 0.5, rand(0.07, 0.14), 0, 0.9, 0.25, 2.6); }
      if (k < 1) return;
      // It takes hold only if it can still see them, they are near enough, and they are not dashing.
      if (g.group.position.distanceTo(eye) < EARSHOT && !(((FX as any).dash?.active ?? 0) > 0) && sees(g)) { afflict("dizzy", 0.7); hurt(g.target.at, 0.25); (globalThis as any).NEON_GHOSTS.cursed++; FX.busy = Math.max(FX.busy, 2); }
      scatter(g.ring.position, 20, 0.2, 0.2, 3);
    }
    g.cast = -1; g.spell = 0; g.next = rand(4.5, 7.5); g.ring.visible = false;
  };
  /** The lobbed orbs, the pools, and what a pool does to whoever stands in it. */
  const brew = (dt: number) => {
    const eye = camera.position;
    for (const o of hexOrbs) {
      if (!o.live || o.held) continue;
      const p = o.group.position; o.age += dt; o.v.y -= 4.5 * dt; p.addScaledVector(o.v, dt);
      // It wobbles as it flies, and sheds as it goes.
      const l = Math.hypot(o.v.x, o.v.z) || 1, sway = Math.cos(o.age * 11) * 1.8 * dt; p.x -= o.v.z / l * sway; p.z += o.v.x / l * sway; p.y += Math.sin(o.age * 8) * 0.6 * dt;
      o.group.scale.set(1 + 0.2 * Math.sin(o.age * 19), 1 - 0.2 * Math.sin(o.age * 19), 1 + 0.2 * Math.cos(o.age * 15));
      if (Math.random() < dt * 40) miasma(p.x, p.y, p.z, rand(-0.2, 0.2), rand(-0.3, 0.2), rand(-0.2, 0.2), 0.6, 0.35, 0.5, 1.6);
      if (Math.random() < dt * 14) scatter(p, 1, 0.15, 0.15, 0.4, 0);
      const onThem = !(((FX as any).dash?.active ?? 0) > 0) && Math.hypot(p.x - eye.x, p.z - eye.z) < 0.7 && p.y < eye.y + 0.3 && p.y > eye.y - 2;
      if (onThem || p.y <= floorAt(p.x, p.z) + 0.1 || o.age > 5) { spill(p); freeHex(o); }
    }
    let inside = false;
    for (const c of clouds) {
      if (!c.live) continue;
      c.age += dt; if (c.age >= CLOUD_LIFE) { c.live = false; c.disc.visible = false; c.level.value = 0; continue; }
      const k = Math.min(1, c.age / 0.3) * Math.min(1, (CLOUD_LIFE - c.age) / 0.9); c.level.value = k * (0.85 + 0.15 * Math.sin(clock * 6)); c.disc.scale.setScalar(CLOUD_R * (0.4 + 0.6 * Math.min(1, c.age / 0.3))); c.disc.rotation.y += dt * 0.25;
      c.due += dt * 22 * k;
      while (c.due >= 1) { c.due--; const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * CLOUD_R * 0.9; miasma(c.at.x + Math.cos(a) * r, c.at.y + rand(0.15, 0.7), c.at.z + Math.sin(a) * r, -Math.sin(a) * 0.3, rand(0.05, 0.4), Math.cos(a) * 0.3, rand(1, 1.9), rand(0.7, 1.3), 0.5); if (Math.random() < 0.12) glyphs.put(c.at.x + Math.cos(a) * r, c.at.y + 0.2, c.at.z + Math.sin(a) * r, 0, rand(0.5, 1.2), 0, 1.2, rand(0.06, 0.13), 0, 0.3, 1.8, 0.2); }
      if (c.age > 0.15 && c.age < CLOUD_LIFE - 0.3 && Math.hypot(eye.x - c.at.x, eye.z - c.at.z) < CLOUD_R && Math.abs(eye.y - 1.64 - c.at.y) < 1.8) inside = true;
    }
    if (inside) { afflict("poison", 0.6 * dt); afflict("slow", 0.8 * dt); FX.busy = Math.max(FX.busy, 0.5); }
  };
  /** The script that hangs about each hexer; it draws in and spins up round the head as it whispers. */
  const haze = () => {
    let n = 0;
    for (const g of list) {
      if (!g.hex) continue;
      const first = n++ * AURA, p = g.group.position, shown = !g.busy ? 0 : g.look.fade * (1 - g.look.gone), draw = g.spell === 2 ? Math.min(1, g.cast / WHISPER) : 0;
      for (let i = 0; i < AURA; i++) {
        if (shown <= 0.01) { glyphMesh.setMatrixAt(first + i, none); continue; }
        const h = (i * 0.618034) % 1, a = i * 2.399 + clock * (i % 2 ? 0.9 : -0.6) * (1 + draw * 4), r = (0.45 + 0.4 * ((i * 0.37) % 1)) * (1 - draw * 0.45), y = 0.25 + 1.7 * h + Math.sin(clock * 1.4 + i) * 0.09;
        // Each sign stutters: gone for a moment, or knocked out of place.
        const beat = Math.sin(Math.floor(clock * 9) * 12.9898 + i * 78.233) * 43758.5453, odd = beat - Math.floor(beat), on = odd < 0.16 ? 0 : shown * (odd > 0.93 ? 1.8 : 0.7);
        J.set(p.x + Math.cos(a) * r + (odd > 0.93 ? 0.15 : 0), p.y + y + (1.55 - y) * draw * 0.75, p.z + Math.sin(a) * r);
        glyphMesh.setMatrixAt(first + i, M.compose(J, camera.quaternion, S.setScalar(0.09 + 0.1 * ((i * 0.73) % 1))));
        glyphMesh.setColorAt(first + i, i % 3 ? colour.setRGB(0.3 * on, 2.2 * on, 0.18 * on) : colour.setRGB(1.1 * on, 0.14 * on, 3 * on));
      }
      if (shown > 0.3 && Math.random() < 0.12) miasma(p.x + rand(-0.4, 0.4), p.y + rand(0.1, 1.2), p.z + rand(-0.4, 0.4), 0, rand(0.1, 0.35), 0, 1.4, 0.6, 0.4, 0.8 * shown);
    }
    glyphMesh.instanceMatrix.needsUpdate = puffMesh.instanceMatrix.needsUpdate = true; glyphMesh.instanceColor!.needsUpdate = puffMesh.instanceColor!.needsUpdate = true;
  };
  function castNow(which?: "miasma" | "whisper") {
    const g = list.find(g => g.busy && g.dying < 0 && g.bound <= 0 && g.cast < 0 && g.t < 0 && g.hex === !!which);
    if (g) { if (g.hex) curse(g, which); else start(g); }
  }
  const inFlight = (g: Ghost) => orbs.some(o => o.state !== "free" && o.owner === g);
  function start(g: Ghost) {
    if (inFlight(g)) return;
    const o = orbs.find(o => o.state === "free"); if (!o) return;
    g.cast = 0; g.orb = o; g.shots = Math.random() < 0.28 ? 3 : 1; g.shotIn = 0; o.owner = g; o.state = "held"; o.group.visible = true; nextCast = clock + rand(1.6, 3); o.group.position.copy(throwFrom(g)); sound("cast", g.target.at);
  }
  /** Sends `o` from the hand at the point the ghost has fixed on. */
  const loose = (g: Ghost, o: Orb, power: number) => {
    o.state = "flying"; o.grazed = false; o.owner = g; o.power = power; o.age = 0; o.level.value = 1; o.group.visible = true; o.group.scale.setScalar(1); o.group.position.copy(throwFrom(g)); o.origin.copy(o.group.position);
    o.v.subVectors(g.aimed, o.group.position); o.life = o.v.length() / BOLT_SPEED + 0.7; o.v.normalize().multiplyScalar(BOLT_SPEED);
    for (const p of o.past) p.copy(o.group.position);
    crackle(o.group.position, 14, 0.08, 0.08, 5, 0.3); sound("throw", o.group.position);
  };
  /** The wind-up, the tell and the shots. */
  const casting = (g: Ghost, dt: number) => {
    const eye = camera.position, look = g.look;
    g.cast += dt; const k = Math.min(1, g.cast / WINDUP); look.charge = k; g.raise += (1.04 - g.raise) * (1 - Math.exp(-dt * 24));
    const hand = J.copy(throwFrom(g)), pulse = g.cast < WINDUP;
    // Aim follows the eye until the tell, then holds: that is the time to move.
    if (g.cast < WINDUP - TELL || !pulse) g.aimed.copy(eye);
    if (g.orb) {
      const o = g.orb; o.group.position.copy(hand); o.group.lookAt(eye); o.level.value = 0.35 + 0.65 * k; o.group.scale.setScalar((0.2 + 0.8 * k * k) * (Math.random() < 0.15 ? 1.4 : 1));
      o.cross[0].rotation.z = clock * 9; o.cross[1].rotation.z = clock * 9 + Math.PI / 2;
    }
    g.ring.visible = pulse; g.ring.position.copy(hand); g.ring.quaternion.copy(camera.quaternion); g.ring.rotateZ(Math.floor(clock * 22) * 0.5); g.ring.scale.setScalar(0.55 * (1 - k) + 0.12); (g.ring.userData.level as { value: number }).value = k * (Math.random() < 0.2 ? 0.3 : 0.9);
    if (Math.random() < dt * 45) { crackle(hand, 1, 0.35 * (1 - k) + 0.1, 0.35 * (1 - k) + 0.1, 0.4, 0.16, 0.05); }
    // The tell: a thin broken line from the hand towards where the bolt will go, stopping short of the eye.
    const tell = pulse && g.cast >= WINDUP - TELL; g.line.visible = tell;
    if (tell) {
      d.copy(g.aimed); d.y -= 1; d.sub(hand); const l = d.length(); g.line.position.copy(hand); g.line.lookAt(v.copy(hand).add(d)); g.line.scale.set(0.022, 0.022, Math.max(0.5, l - 2.2));
      (g.line.userData.level as { value: number }).value = Math.random() < 0.3 ? 0.15 : 0.9;
    }
    if (g.cast < WINDUP) return;
    g.shotIn -= dt; if (g.shotIn > 0) return;
    const o = g.orb ?? orbs.find(o => o.state === "free");
    if (o) loose(g, o, g.shots > 1 || !g.orb ? 0.25 : 0.45);
    // A burst: the two after the first are weaker and a little apart.
    g.orb = undefined; g.shots--; g.shotIn = 0.11;
    if (g.shots <= 0 || !o) { g.cast = -1; g.shots = 0; g.next = rand(3.5, 6); g.line.visible = g.ring.visible = false; }
  };

  /** Where it could blink to: a place in range of the player, apart from the others, on the same ground. */
  const place = (g: Ghost, lunge: boolean, away?: THREE.Vector3): THREE.Vector3 | undefined => {
    const eye = camera.position, p = g.at, r = Math.hypot(p.x - eye.x, p.z - eye.z), here = net.height(p.x, p.z);
    const rx = (p.x - eye.x) / (r || 1), rz = (p.z - eye.z) / (r || 1);
    camera.getWorldDirection(w); const fl = Math.hypot(w.x, w.z) || 1, fwx = w.x / fl, fwz = w.z / fl;
    let best: THREE.Vector3 | undefined, score = -1e9;
    for (let n = 0; n < 10; n++) {
      let x: number, z: number;
      if (lunge) { const a = Math.atan2(fwz, fwx) + rand(-0.5, 0.5), to = rand(6.5, 7.8); x = eye.x + Math.cos(a) * to; z = eye.z + Math.sin(a) * to; }
      else {
        // Sideways round the player, or slantwise in or out; a dodge goes straight across the line.
        const side = n < 5 ? g.orbit : -g.orbit, len = rand(3, 8);
        let out = away ? 0 : r < 10 ? rand(0.5, 1.1) : r > 22 ? rand(-1.4, -0.6) : rand(-0.7, 0.7);
        let ax = -rz * side, az = rx * side;
        if (away) { ax = away.x * (n < 5 ? 1 : -1); az = away.z * (n < 5 ? 1 : -1); out = rand(-0.25, 0.25); }
        const l = Math.hypot(ax + rx * out, az + rz * out) || 1; x = p.x + (ax + rx * out) / l * len; z = p.z + (az + rz * out) / l * len;
      }
      if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) > ARENA.radius - 3) continue;
      if (Math.abs(net.height(x, z) - here) > 0.8 || !open(x, z)) continue;
      const to = Math.hypot(x - eye.x, z - eye.z); if (to < 5.5) continue;
      let apart = 8; for (const o of list) if (o !== g && o.busy && o.dying < 0) apart = Math.min(apart, Math.hypot((o.t >= 0 ? o.to.x : o.at.x) - x, (o.t >= 0 ? o.to.z : o.at.z) - z));
      const front = ((x - eye.x) * fwx + (z - eye.z) * fwz) / to;
      const s = Math.min(apart, 6) - (lunge ? 0 : Math.max(0, 10 - to) + Math.max(0, to - 22)) + front * 2 - (n >= 5 ? 1.5 : 0) + rand(0, 2.5);
      if (s > score) { score = s; best = (best ?? new THREE.Vector3()).set(x, 0, z); }
    }
    return best;
  };
  /** Blinks `g` to `to`. */
  const dash = (g: Ghost, to: THREE.Vector3, lunge = false) => {
    if (g.hex) {
      // A hexer does not streak: it thins away where it is, and is somewhere else.
      g.from.copy(g.group.position); g.to.copy(to); g.offset.set(0, 0, 0); g.held = 0; g.t = 0; g.dur = BLINK; g.images = 0; g.dodge = -1; g.tear = 1; leaveImage(g, 2); scatter(g.target.at, 16, 0.3, 0.8, 0.7); sound("fade", g.target.at); return;
    }
    g.from.copy(g.group.position); g.to.copy(to); g.offset.set(0, 0, 0); g.held = 0; g.t = 0; g.dur = Math.max(0.1, Math.min(0.18, 0.08 + 0.012 * Math.hypot(to.x - g.from.x, to.z - g.from.z))); g.images = 0; g.lunge = lunge; g.tear = 1.2; g.dodge = -1;
    crackle(J.set(g.from.x, g.from.y + 1, g.from.z), 22, 0.3, 0.8, 3.5, 0.35, 0.3); fx.spray(J, 5, "spark", 4, 0.5); sound("dash", J);
    leaveImage(g, 0); g.images = 1;
  };
  const dashing = (g: Ghost, dt: number) => {
    if (g.hex) {
      g.t += dt;
      if (g.t >= g.dur / 2) { if (!g.images) { g.images = 1; g.at.set(g.to.x, floorAt(g.to.x, g.to.z) + 0.3, g.to.z); scatter(d.copy(g.at).setY(g.at.y + 1), 16, 0.3, 0.8, 0.7); } }
      g.group.position.copy(g.at);
      if (g.t >= g.dur) { g.t = -1; g.nextDash = rand(3.5, 7); }
      return;
    }
    g.t += dt; const u = Math.min(1, g.t / g.dur), after = Math.max(0, g.t - g.dur) / SETTLE;
    // Off at once, a hard stop a little past the mark, then back onto it.
    const s = u < 1 ? 1.05 * (1 - (1 - u) * (1 - u)) : 1.05 - 0.05 * Math.min(1, after * after * (3 - 2 * after));
    g.at.lerpVectors(g.from, g.to, s); g.at.y = floorAt(g.at.x, g.at.z) + 0.03; g.group.position.copy(g.at);
    g.look.dash = u < 1 ? 1 : Math.max(0, 1 - after * 1.6);
    // The body trails back along the path, in the mesh's own space.
    d.subVectors(g.from, g.to).setY(0); const far = d.length(); d.normalize().multiplyScalar(Math.min(2.4, far * 0.45) * g.look.dash * (u < 0.15 ? u / 0.15 : 1)).applyQuaternion(g.mesh.getWorldQuaternion(q2).invert()); g.look.sx = d.x; g.look.sz = d.z;
    if (Math.random() < dt * 90 && u < 1) crackle(J.copy(g.at).setY(g.at.y + 1), 3, 0.25, 0.8, 0.5, 0.6, 0.35);
    if (g.t >= g.dur + SETTLE) {
      g.t = -1; g.look.dash = g.look.sx = g.look.sz = 0; g.at.lerpVectors(g.from, g.to, 1); g.at.y = floorAt(g.at.x, g.at.z) + 0.03; g.nextDash = rand(1.5, 4);
      if (g.lunge) { g.lunge = false; start(g); }
    } else if (u >= 1 && g.images < 9) { g.images = 9; g.tear = 1; crackle(J.set(g.to.x, g.at.y + 1, g.to.z), 16, 0.3, 0.8, 2.5, 0.3, 0.3); }
  };
  /** Sometimes, when a charged spell is pointed near it, it gets out of the way. It decides once for each charge. */
  const watch = (g: Ghost, dt: number) => {
    if (FX.charge <= 0.3) { g.marked = false; g.dodge = -1; return; }
    if (g.cast >= 0 || g.t >= 0) return;
    const eye = camera.position; camera.getWorldDirection(w); d.subVectors(g.target.at, eye); const along = d.dot(w); d.addScaledVector(w, -along);
    if (!g.marked) { if (along > 0 && d.length() < 1.3 + along * 0.05) { g.marked = true; if (Math.random() < 0.55) g.dodge = rand(0.12, 0.45); } return; }
    if (g.dodge < 0) return;
    g.dodge -= dt; if (g.dodge > 0) return;
    // Away from the line, to whichever side of it the ghost already stands.
    d.setY(0); if (d.lengthSq() < 0.01) d.set(-w.z, 0, w.x).multiplyScalar(g.orbit);
    const to = place(g, false, d.normalize()); if (to) dash(g, to); g.dodge = -1;
  };
  /** Sometimes a lunge: in close, and a shot straight away. */
  const move = (g: Ghost, far: number) => {
    const lunge = !g.hex && far > 11 && far < 30 && clock >= nextCast - 0.8 && !inFlight(g) && Math.random() < 0.2 && !list.some(o => o !== g && o.busy && o.lunge);
    if (Math.random() < 0.25) g.orbit = -g.orbit;
    const to = place(g, lunge); if (to) { dash(g, to, lunge); if (lunge) nextCast = Math.max(nextCast, clock + 0.4); } else { g.orbit = -g.orbit; g.nextDash = rand(0.5, 1); }
  };
  function clear() { for (const g of list) { leave(g); g.busy = false; g.group.visible = false; } for (const o of orbs) freeOrb(o); for (const m of images) { m.live = false; m.group.visible = false; } for (const o of hexOrbs) freeHex(o); for (const c of clouds) { c.live = false; c.disc.visible = false; } glyphs.clear(); puffs.clear(); respawns.length = 0; want = 0; }
  /** The security camera's end: a ghost stands before the lens with its head at `headAt`, looking down into it; `reach` 0 to 1, its hands come up and take hold; `shudder` 0 to 1, how it shakes. */
  let grabbed: Ghost | undefined; const gAt = new THREE.Vector3(), gHead = new THREE.Vector3(), gDir = new THREE.Vector3();
  let twitchAt = 0; const twitched = { pitch: 0, roll: 0 };
  function grabEye(eye: THREE.Vector3, headAt: THREE.Vector3, shudder: number, reach: number, twitch = 0) {
    if (!grabbed || !grabbed.busy) { grabbed = spawn(headAt.x, headAt.z) ?? list.find(o => o.busy && o.dying < 0); if (!grabbed) return false; grabbed.grab = true; grabbed.target.alive = false; }
    const g = grabbed, r = () => Math.random() * 2 - 1, k = Math.min(1, Math.max(0, reach)), flat = Math.hypot(eye.x - headAt.x, eye.z - headAt.z);
    g.yaw = Math.atan2(eye.x - headAt.x, eye.z - headAt.z); g.group.rotation.set(0, g.yaw, 0);
    bend(g, g.spine, 0.06 + 0.22 * k + r() * 0.02 * shudder, r() * 0.03 * shudder);
    // Its arms hang, then come up and in round the camera.
    for (let i = 0; i < 2; i++) { const a = g.arms[i], s = a.side; aim(g, a.upper, a.lower, gDir.set(s * 0.17, -1, 0.03).lerp(gHead.set(s * GRAB.wide, -0.6, 1), k)); aim(g, a.lower, a.hand, gDir.set(s * 0.1, -1, 0.14).lerp(gHead.set(-s * GRAB.inward, 0.1, 1), k)); }
    // It looks down into the lens, its head tipped.
    // And once it has it, its head snaps from one wrong angle to the next, never moving between them.
    if (clock >= twitchAt) { twitchAt = clock + 0.07 + Math.random() * 0.26; twitched.pitch = r() * 0.3 * twitch; twitched.roll = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.45) * twitch; }
    bend(g, g.head, Math.max(-0.7, Math.min(0.7, Math.atan2(headAt.y - eye.y, Math.max(0.2, flat)))) + r() * 0.06 * shudder + twitched.pitch, 0.2 + r() * 0.1 * shudder + twitched.roll);
    g.group.updateMatrixWorld(true); g.head.getWorldPosition(gHead); gAt.copy(headAt).sub(gHead); g.group.position.add(gAt); g.at.copy(g.group.position);
    Object.assign(g.look, { fade: 1, glitch: 0.25 + 0.5 * shudder * Math.random(), charge: 0, gone: 0, dash: 0 }); for (const o of g.eyes) (o.userData.level as { value: number }).value = 1 + 2.5 * twitch * (0.6 + 0.4 * Math.random());
    return true;
  }
  function release() { const g = grabbed; grabbed = undefined; if (!g) return; g.grab = false; if (g.busy) { leave(g); g.busy = false; g.group.visible = false; } }
  (globalThis as any).NEON_GHOSTS = {
    /** The security camera shot (drone.ts) has a ghost take hold of the lens, and lets it go. */ grab: grabEye, release, grabLook: GRAB,
    list: () => list.filter(g => g.busy), orbs, images, clouds, hexOrbs, spawn: (x: number, z: number, kind?: "echo" | "hexer") => spawn(x, z, kind), /** An Echo fires, or with a spell named, a hexer casts it. */ castNow: (which?: "miasma" | "whisper") => castNow(which), clear, resume: () => { want = 4; }, hurt: 0, cursed: 0,
    /** For testing: makes ghost `i` of list() blink (all of them with no `i`), or lunge. */
    dash: (i?: number, lunge = false) => { const busy = list.filter(g => g.busy && g.dying < 0); let n = 0; for (const g of i === undefined ? busy : busy.slice(i, i + 1)) { if (g.bound > 0 || g.cast >= 0 || g.t >= 0) continue; const to = place(g, lunge); if (to) { dash(g, to, lunge); n++; } } return n; },
  };

  return {
    /** What they have thrown and left behind; the ghosts themselves stay (F2's Enemies sends them away). */
    clear() {
      for (const g of list) if (g.busy) { uncast(g); g.next = Math.max(g.next, rand(1.5, 3)); g.look.charge = 0; }
      for (const o of orbs) freeOrb(o); for (const o of hexOrbs) freeHex(o); for (const m of images) { m.live = false; m.group.visible = false; } for (const c of clouds) { c.live = false; c.disc.visible = false; c.level.value = 0; }
      glyphs.clear(); puffs.clear(); for (let i = 0; i < BARS; i++) { bars[i].life = 0; barMesh.setMatrixAt(i, none); } barMesh.instanceMatrix.needsUpdate = true; fx.clear();
    },
    update(dt: number, _game: Game) {
      // For the first pictures every body stands before the eye, unseen, so that its shaders are made before the first ghost.
      if (warm > 0) {
        camera.getWorldDirection(w);
        for (const g of list) if (!g.busy) { g.group.position.copy(camera.position).addScaledVector(w, 3); g.group.position.y -= 1; g.group.visible = warm > 1; g.look.fade = 0; }
        for (const o of hexOrbs) if (!o.live) { o.group.position.copy(camera.position).addScaledVector(w, 3); o.group.visible = warm > 1; }
        for (const c of clouds) if (!c.live) { c.disc.position.copy(camera.position).addScaledVector(w, 3); c.disc.visible = warm > 1; }
        for (const o of orbs) if (o.state === "free") { o.group.position.copy(camera.position).addScaledVector(w, 3); o.group.visible = warm > 1; for (const m of o.trail) { m.position.copy(o.group.position); m.visible = warm > 1; } }
        for (const g of list) if (!g.busy) for (const m of [g.line, g.ring]) { m.position.copy(camera.position).addScaledVector(w, 3); m.visible = warm > 1; }
        for (const m of images) if (!m.live) { thaw(m.group, true); m.group.position.copy(camera.position).addScaledVector(w, 3); m.group.position.y -= 1; m.group.updateMatrixWorld(true); thaw(m.group, false); m.group.visible = warm > 1; }
        for (const g of list) for (const e of g.eyes) (e.userData.level as { value: number }).value = g.busy ? (e.userData.level as { value: number }).value : 0;
        warm--; if (warm === 0) { for (const g of list) if (!g.busy) g.group.visible = g.line.visible = g.ring.visible = false; for (const o of orbs) if (o.state === "free") freeOrb(o); for (const m of images) if (!m.live) m.group.visible = false; for (const o of hexOrbs) if (!o.live) o.group.visible = false; for (const c of clouds) if (!c.live) c.disc.visible = false; }
      }
      updateFx(dt);
      if (dt <= 0) return;
      clock += dt; const eye = camera.position;
      for (const m of images) {
        if (!m.live) continue;
        m.age += dt; const k = m.age / IMAGE_LIFE; if (k >= 1) { m.live = false; m.group.visible = false; continue; }
        m.look.age = k; m.look.fade = 0.85 * (1 - k) * (Math.random() < 0.22 ? 0.2 : 1);
      }

      // Keeping three to five about.
      if (begun > 0) begun -= dt;
      else {
        if (clock > retarget && want > 0) { retarget = clock + rand(14, 24); want = 3 + Math.floor(Math.random() * 3); }
        while (respawns.length && respawns[0] <= clock) respawns.shift();
        if (alive() + respawns.length < want) { const s = spot(); if (s) { spawn(s[0], s[1]); begun = rand(0.4, 1.1); } else begun = 0.5; }
      }

      for (const g of list) {
        if (!g.busy || g.grab) continue;
        const p = g.group.position, look = g.look; g.age += dt; g.tear = Math.max(0, g.tear - dt * 2.4); g.jolt = Math.max(0, g.jolt - dt * 3);
        if (g.dying >= 0) {
          g.dying += dt; const k = Math.min(1, g.dying / DYING); look.gone = k; look.glitch = 1; look.fade = 1 - k * k; look.charge = 0; p.y += dt * 0.35;
          for (const e of g.eyes) (e.userData.level as { value: number }).value = 1 - k;
          if (k >= 1) { g.busy = false; g.group.visible = false; }
          continue;
        }
        const at = g.at, dx = eye.x - at.x, dz = eye.z - at.z, far = Math.hypot(dx, dz);
        // Left far behind: gone, and another comes nearer.
        if (far > 45) { burst(g.target.at, 16); leave(g); g.busy = false; g.group.visible = false; continue; }
        const appear = Math.min(1, g.age / APPEAR);
        if (g.bound > 0) {
          strain(g, dt);
          if (g.bound > 0) { look.fade = appear * (Math.random() < 0.12 ? 0.5 : 1); look.glitch = Math.min(1.5, g.tear); pose(g); for (const e of g.eyes) { (e.userData.level as { value: number }).value = appear; e.scale.setScalar(0.0072); } }
          continue;
        }
        // Turned to the player.
        let turn = Math.atan2(dx, dz) - g.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); g.yaw += turn * (1 - Math.exp(-dt * 9)); g.group.rotation.y = g.yaw;
        if (appear >= 1) watch(g, dt);
        if (g.t < 0 && g.cast < 0 && appear >= 1) { g.nextDash -= dt; if (g.nextDash <= 0 || far < 5) move(g, far); }
        if (g.t >= 0) dashing(g, dt);
        else {
          // Between dashes it slides round the player to keep its distance, never quite still.
          if (far > 1) {
            const inward = g.cast < 0 ? (far > 20 ? 0.7 : far < 10 ? -0.7 : 0) : 0, round = g.cast < 0 ? 0.35 * g.orbit : 0, push = -g.jolt * g.jolt * 2.2 + inward;
            const x = at.x + (dx * push - dz * round) / far * dt, z = at.z + (dz * push + dx * round) / far * dt;
            if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) < ARENA.radius && Math.abs(net.height(x, z) - net.height(at.x, at.z)) < 0.3) { at.x = x; at.z = z; }
          }
          at.y += (floorAt(at.x, at.z) + 0.03 - at.y) * (1 - Math.exp(-dt * 8));
          // A twitch: for a few frames it is a little to one side of itself.
          g.twitch -= dt;
          if (g.twitch <= 0 && g.cast < 0) { g.twitch = rand(0.6, 2.2); g.held = rand(0.05, 0.1); const a = rand(0, 6.28), r = rand(0.2, 0.5); g.offset.set(Math.cos(a) * r, 0, Math.sin(a) * r); g.tear = Math.max(g.tear, 0.8); crackle(g.target.at, 5, 0.3, 0.7, 1, 0.25, 0.4); }
          if (g.held > 0) { g.held -= dt; if (g.held <= 0) g.offset.set(0, 0, 0); }
          const float = g.hex ? 0.3 + 0.1 * Math.sin(clock * 1.3 + g.phase) : 0.04 + 0.04 * Math.sin(clock * 1.7 + g.phase), drift = 0.14 * Math.sin(clock * 0.9 + g.phase * 2);
          p.set(at.x + g.offset.x + Math.cos(g.yaw) * drift, at.y + float, at.z + g.offset.z - Math.sin(g.yaw) * drift);
        }
        g.target.at.set(p.x, p.y + 1.05, p.z);

        // Now and then a tear of its own.
        if (g.tear < 0.1 && Math.random() < dt * 0.35) g.tear = rand(0.35, 0.7);
        look.fade = appear * (appear < 1 && Math.random() < 0.3 ? 0.35 : 1) * (g.t < 0 ? 1 : g.hex ? Math.abs(1 - 2 * g.t / g.dur) : Math.random() < 0.25 ? 0.3 : 1);
        if (g.hex && Math.random() < dt * 5) look.fade *= 0.35; look.glitch = Math.min(1.5, Math.max(g.tear, 1 - appear, look.dash * 1.4));

        // Casting: the arm snaps up, the eyes flare, static gathers in the hand, a line shows the aim, and the bolt goes.
        if (g.cast < 0) { g.next -= dt; if (g.next <= 0 && g.t < 0 && appear >= 1 && far < 36 && clock >= nextCast) { if (g.hex) curse(g); else start(g); } }
        if (g.cast >= 0) pose(g);
        if (g.cast >= 0) { if (g.hex) cursing(g, dt); else casting(g, dt); }
        else { look.charge *= Math.exp(-dt * 6); g.raise += (0 - g.raise) * (1 - Math.exp(-dt * 5)); pose(g); }
        const flare = 1 + 1.7 * look.charge * look.charge * (g.cast >= 0 ? 1 : 0);
        for (const e of g.eyes) { (e.userData.level as { value: number }).value = appear * (g.t >= 0 && g.hex ? look.fade : g.t >= 0 && Math.random() < 0.4 ? 0 : 1); e.scale.set(0.0048 * flare * (1 + look.dash * 4), 0.0048 * flare, 0.0048 * flare); }
      }

      for (const o of orbs) {
        if (o.state !== "flying") continue;
        const p = o.group.position; o.age += dt;
        // It turns after the eye only a little.
        d.copy(o.v).normalize(); v.subVectors(eye, p).normalize(); const off = d.angleTo(v);
        if (off > 0.001 && off < 0.5) o.v.copy(d.lerp(v, Math.min(1, HOMING * dt / off)).normalize()).multiplyScalar(BOLT_SPEED);
        // The nearest the eye came to this step of its way, so that a slow frame cannot carry it through.
        d.copy(o.v).multiplyScalar(dt); v.subVectors(eye, p); const k = Math.max(0, Math.min(1, v.dot(d) / (d.lengthSq() || 1))); const miss = v.addScaledVector(d, -k).length();
        p.add(d); o.group.lookAt(J.copy(p).add(o.v)); o.group.scale.setScalar(Math.random() < 0.2 ? rand(0.6, 1.5) : 1); o.level.value = Math.min(1, (o.life - o.age) / 0.15);
        o.cross[0].rotation.z = clock * 17; o.cross[1].rotation.z = clock * 17 + Math.PI / 2;
        // While the player dashes a bolt goes through them: a small spark off to the side and a rush of air, no more.
        const dodging = ((FX as any).dash?.active ?? 0) > 0;
        if (dodging && !o.grazed && miss < 1.6) {
          o.grazed = true; camera.getWorldDirection(w); J.copy(eye).addScaledVector(w, 1.6); d.subVectors(o.origin, eye).cross(w); J.addScaledVector(up, -0.25).addScaledVector(d.normalize(), Math.random() < 0.5 ? 0.7 : -0.7);
          crackle(J, 9, 0.08, 0.08, 1.5, 0.09, 0.05); sound("graze", eye);
        }
        if (!dodging && !o.grazed && miss < HIT_RADIUS) { hurt(o.origin, o.power); (globalThis as any).NEON_GHOSTS.hurt++; /* No shards here: a hand's width from the eye they would fill the picture; hurt() is the effect. */ sound("hit", p); FX.busy = Math.max(FX.busy, 2); freeOrb(o); continue; }
        // The trail: the path behind it, broken and shaken.
        for (let i = TRAIL; i > 0; i--) o.past[i].copy(o.past[i - 1]);
        o.past[0].copy(p);
        for (let i = 0; i < TRAIL; i++) {
          const m = o.trail[i], a = o.past[i], b = o.past[i + 1], l = a.distanceTo(b); m.visible = l > 0.01; if (!m.visible) continue;
          m.position.copy(a); m.lookAt(b); m.position.x += rand(-0.05, 0.05); m.position.y += rand(-0.05, 0.05); const wide = 0.07 * (1 - i / TRAIL) + 0.008; m.scale.set(wide, wide, l);
          (m.userData.level as { value: number }).value = o.level.value * (1 - i / TRAIL) * (Math.random() < 0.15 ? 0.2 : 1);
        }
        if (Math.random() < dt * 40) crackle(p, 1, 0.15, 0.15, 1, 0.2, 0.1);
        const ground = p.y < net.height(p.x, p.z);
        if (ground || o.age >= o.life) { if (ground) p.y = net.height(p.x, p.z) + 0.1; crackle(p, 26, 0.25, 0.25, 6, 0.3, 0.2); fx.spray(p, 6, "spark", 4, 1); sound("fizz", p); freeOrb(o); }
      }
      brew(dt); haze(); glyphs.update(dt); puffs.update(dt);
      updateBars(dt);
    },
  };
}
