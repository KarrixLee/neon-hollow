// The brutes: big, hulking ghosts that come at the player and strike up close. The same ordinary bodies as the Echoes
// (MakeHuman, CC0; web/neon/ghosts/CREDITS.txt), larger and broader, burnt orange and white-hot, each holding a weapon of
// the city in one hand: a street-sign pole bent over, a broken plate at its end and a neon tube wound round it, glowing.
// They stalk, blink forward in glitch dashes, gather a blow where it can be seen, and slam or sweep; the blow knocks the
// player back (KNOCK, which game.ts applies) unless they are dashing or out of its arc. Spells find them in TARGETS.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone as cloneRig } from "three/addons/utils/SkeletonUtils.js";
import { abs, attribute, dot, float, floor, fract, hash as hash0, mix, normalView, normalize, positionLocal, positionView, positionWorld, pow, smoothstep, step, time, uniform, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { rand } from "./effects.ts";
import { FX, KNOCK, SOLIDS, TARGETS, hit, hurt, impact, type Target } from "./fx.ts";
import { mixer, play } from "./sound.ts";
import { ARENA } from "./arena.ts";
import type { Game, System } from "./game.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const BODIES = ["man", "office"], POOL = 3, IMAGES = 4, SPARKS = 600, TRAIL = 28, RINGS = 4;
/** How much bigger than the body as made: across, and up. */ const WIDE = 1.5, TALL = 1.28;
/** Seconds: to appear, to gather a blow, to bring it down (it lands at CONTACT of that), to draw the weapon back, to fall apart. */
const APPEAR = 0.7, WINDUP = 0.55, SWING = 0.17, CONTACT = 0.7, RECOVER = 0.75, DYING = 1.7;
/** The blow reaches this far (metres, along the ground); half its arc, radians; the shove it gives, metres a second along and up. */
const REACH = 3.2, ARC = { slam: 0.75, sweep: 1.45 }, SHOVE = 11, HOP = 2.2;
/** How long an afterimage lasts; how long a dash takes. */ const IMAGE_LIFE = 0.42, DASH = 0.16;

type Look = { fade: number; glitch: number; flash: number; gone: number; seed: number; charge: number; dash: number; sx: number; sz: number };
type Limb = { bone: THREE.Bone; child: THREE.Object3D };
/** The pose: upper arm, fore arm and weapon (each a turn out from ahead towards the weapon's side, and a height, radians), the spine's lean and twist, and a crouch. */
type Pose = Float32Array;
const UA = 0, UE = 1, LA = 2, LE = 3, WA = 4, WE = 5, LEAN = 6, TWIST = 7, CROUCH = 8, PARTS = 9;
const pose0 = (v: number[]) => Float32Array.from(v);
const STALK = pose0([1.45, -1.05, 0.5, -0.95, 0.4, -0.52, 0.3, 0, 0.22]);
const SLAM_UP = pose0([0.9, 1.25, 0.6, 2.0, 0.35, 2.45, -0.3, 0.1, 0.12]), SLAM_DOWN = pose0([0.15, -0.3, -0.05, -0.5, -0.02, -0.62, 0.72, -0.1, 0.45]);
const SWEEP_UP = pose0([2.0, 0.1, 2.3, 0.3, 2.45, 0.3, 0.1, 0.85, 0.3]), SWEEP_END = pose0([-0.7, -0.3, -1.1, -0.3, -1.55, -0.42, 0.45, -0.75, 0.35]);
/** Held fast: arms dragged down to the sides, the chest heaved back. */ const CHAINED = pose0([1.5, -0.75, 1.1, -1.0, 0.9, -0.8, -0.28, 0, 0.34]);
const STAGGER = pose0([1.7, -0.6, 1.2, -0.2, 1.1, 0.1, -0.45, 0.3, 0.3]);

type State = "appear" | "stalk" | "dash" | "pause" | "windup" | "swing" | "recover" | "stagger" | "bound" | "dying";
/** Its body, metres from its middle: the player cannot walk, dash or lunge closer. */
export const BODY = 1.25;
type Brute = {
  /** Its body, which the player is put back out of (game.ts, SOLIDS): it is not pushed. */ solid: { at: THREE.Vector3; radius: number; on: boolean };
  group: THREE.Group; body: number; mesh: THREE.SkinnedMesh; bones: THREE.Bone[]; look: Look; rest: Map<THREE.Bone, THREE.Quaternion>;
  head: THREE.Bone; spine: THREE.Bone; arms: { upper: THREE.Bone; lower: THREE.Bone; hand: THREE.Bone; side: number }[]; legs: { thigh: Limb; calf: Limb }[]; eyes: THREE.Mesh[]; eyeLevel: { value: number };
  busy: boolean; target: Target; hp: number; state: State; t: number; yaw: number; at: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3;
  pose: Pose; was: Pose; sweep: boolean; struckGround: boolean; landed: boolean; wait: number; nextDash: number; nextSwing: number; walk: number; stride: number; speed: number; steer: number; steerFor: number; jolt: number; flash: number; tear: number; images: number; flare: number; hurtFor: number;
  /** Whether the next blow is the one that chained it, and whether that blow felled it (it falls when let go). */ pinned: boolean; doomed: boolean;
  weapon: THREE.Group; glow: { value: number }; trail: THREE.Mesh; trailPos: Float32Array; trailAlpha: Float32Array; points: Float32Array; born: Float32Array; newest: number; lastHand: THREE.Vector3; lastDir: THREE.Vector3; tracing: boolean; tip: THREE.Vector3; dropped: THREE.Vector3; fallV: number; fallen: boolean;
};
type Image = { group: THREE.Group; body: number; bones: THREE.Bone[]; look: { fade: number; age: number; seed: number }; age: number; live: boolean };
type Spark = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; w: number; fall: number; drag: number; ember: boolean; hot: number };
type Ring = { mesh: THREE.Mesh; level: { value: number }; age: number; size: number };

export async function brutes(town: Town): Promise<System> {
  const { scene, net, city, camera } = town;
  const loader = new GLTFLoader(), templates = await Promise.all(BODIES.map(n => loader.loadAsync(new URL(`ghosts/${n}.glb`, location.href).href)));
  const floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  let clock = 0;

  // ---- Materials, all made now. What differs from one to another is read from the object being drawn.
  const own = (k: keyof Look) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.look as Look | undefined)?.[k] ?? 0) as N;
  const fade = own("fade"), glitch = own("glitch"), flash = own("flash"), gone = own("gone"), seed = own("seed"), charge = own("charge"), rush = own("dash"), sx = own("sx"), sz = own("sz"), t: N = time;
  // Heavy slices: broad bands of the body stand off to one side, and jump.
  const slip: N = (() => {
    const tick: N = floor(t.mul(12)).add(seed.mul(91)), band: N = floor(positionLocal.y.mul(8)).add(tick.mul(7.3)), thin: N = floor(positionLocal.y.mul(38)).add(tick.mul(3.1));
    const big: N = step(float(0.86).sub(glitch.mul(0.45)), hash(band)).mul(hash(band.add(5)).sub(0.5)).mul(glitch.mul(0.4).add(0.09).add(gone.mul(0.7)));
    const small: N = step(0.94, hash(thin)).mul(hash(thin.add(9)).sub(0.5)).mul(0.13);
    const strip: N = floor(positionLocal.y.mul(20)).add(floor(t.mul(36)).mul(5.7)).add(seed.mul(131)), lag: N = pow(hash(strip), 3).add(0.05);
    return positionLocal.add((vec3 as N)(big.add(small), gone.mul(hash(band.add(2))).mul(-0.25), 0)).add((vec3 as N)(sx, 0, sz).mul(lag));
  })();
  const skin = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  {
    skin.positionNode = slip;
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), 1.9);
    const y: N = positionWorld.y, scan: N = smoothstep(0.35, 0.65, fract(y.mul(15).sub(t.mul(1.1)))), roll: N = pow(fract(y.mul(0.5).add(t.mul(0.45)).add(seed)), 10);
    const cell: N = floor(positionLocal.mul(60)), grain: N = hash(cell.x.add(cell.y.mul(157)).add(cell.z.mul(1129)).add(floor(t.mul(22)).mul(31.7)).add(4096));
    // Seams where the heat shows through: coarse blocks that come and go.
    const lump: N = floor(positionLocal.mul(17)), heat: N = step(0.9, hash(lump.x.add(lump.y.mul(73)).add(lump.z.mul(311)).add(floor(t.mul(7)).mul(17.3)).add(2048)));
    const flick: N = hash(floor(t.mul(15)).add(seed.mul(57))).mul(0.3).add(0.8);
    const ember: N = (vec3 as N)(0.6, 0.055, 0.001), white: N = (vec3 as N)(1.0, 0.56, 0.24);
    const edge: N = mix(ember, white, pow(rim, 6).mul(0.8)).mul(rim).mul(charge.mul(0.9).add(1.05)).mul(scan.mul(0.5).add(0.65));
    skin.colorNode = (vec3 as N)(0.022, 0.004, 0.001).add(edge).add(white.mul(pow(grain, 16)).mul(1.3)).add(ember.mul(heat).mul(charge.mul(0.9).add(0.42)))
      .add(ember.mul(roll).mul(0.5)).add(white.mul(flash).mul(1.6)).add(white.mul(step(0.86, hash(floor(y.mul(30)).add(floor(t.mul(30)).mul(13.1))))).mul(rush.add(gone.mul(0.6)))).mul(flick);
    const body: N = float(0.66).add(grain.mul(0.18)).sub(scan.oneMinus().mul(0.14)).add(rim.mul(0.4)).add(heat.mul(0.25));
    const block: N = floor(positionLocal.mul(13)), kept: N = step(gone, hash(block.x.add(block.y.mul(61)).add(block.z.mul(269)).add(2048)));
    skin.opacityNode = body.mul(smoothstep(-0.05, 0.55, positionLocal.y).mul(0.7).add(0.3)).mul(fade).mul(kept).clamp(0, 1);
  }
  // Its shape first into the depth, so that only its nearest surface is drawn.
  const shell = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, colorWrite: false, fog: false }); shell.positionNode = slip;

  const copied = (k: keyof Image["look"]) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.image as Image["look"] | undefined)?.[k] ?? 0) as N;
  const imFade = copied("fade"), imAge = copied("age"), imSeed = copied("seed");
  const echo = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  {
    const band: N = floor(positionLocal.y.mul(11)).add(floor(t.mul(24)).mul(9.1)).add(imSeed.mul(211));
    echo.positionNode = positionLocal.add((vec3 as N)(hash(band).sub(0.5).mul(imAge.mul(0.7).add(0.08)).mul(step(0.4, hash(band.add(3)))), 0, 0));
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), 1.5);
    const lines: N = smoothstep(0.3, 0.7, fract(positionWorld.y.mul(22).add(t.mul(3))));
    echo.colorNode = mix((vec3 as N)(0.8, 0.22, 0.02), (vec3 as N)(0.5, 0.025, 0.0), imAge).mul(rim.mul(1.4).add(0.16)).mul(lines.mul(0.8).add(0.35));
    echo.opacityNode = imFade.mul(step(imAge.mul(0.7), hash(band.add(7)))).mul(smoothstep(-0.05, 0.5, positionLocal.y).mul(0.8).add(0.2)).clamp(0, 1);
  }

  const levelNode: N = uniform(1).onObjectUpdate(({ object }: any) => object?.userData?.level?.value ?? 0);
  const facingNode = () => abs(dot(normalize(normalView), normalize(positionView.negate()))) as N;
  /** A soft glow: bright where it faces the eye, nothing at its edge. */
  const glowing = (r: number, g: number, b: number, power: number) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    m.colorNode = (vec3 as N)(r, g, b); m.opacityNode = (pow(facingNode().clamp(0, 1), power) as N).mul(levelNode); return m;
  };
  const tubeMat = glowing(2.5, 0.52, 0.025, 0.4), haloMat = glowing(0.8, 0.11, 0.001, 2.2), eyeMat = glowing(6, 3.2, 1.1, 0.5);
  // The pole itself: dark steel, its edges lit by the tube wound round it.
  const steelMat = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  {
    const rim: N = pow(float(1).sub(facingNode()).clamp(0, 1), 2), rust: N = hash(floor(positionLocal.y.mul(46)).add(floor(positionLocal.x.mul(46)).mul(91)).add(2048));
    steelMat.colorNode = (vec3 as N)(0.035, 0.035, 0.042).add((vec3 as N)(0.05, 0.02, 0.008).mul(rust)).add((vec3 as N)(0.9, 0.22, 0.01).mul(rim).mul(levelNode));
  }
  const trailMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  { const a: N = attribute("a", "float"); trailMat.colorNode = mix((vec3 as N)(0.6, 0.06, 0.0), (vec3 as N)(1.7, 0.6, 0.1), pow(a, 3)); trailMat.opacityNode = a.clamp(0, 1); }
  const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }); ringMat.colorNode = (vec3 as N)(2.6, 0.8, 0.07); ringMat.opacityNode = levelNode;
  const extra = (m: THREE.Mesh, order: number) => { m.onBeforeRender = () => {}; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; m.renderOrder = order; return m; };

  // ---- Sparks and embers: one instanced draw, each a short streak along its flight.
  const sparkMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }); sparkMat.colorNode = (vec3 as N)(1, 1, 1);
  const sparkMesh = extra(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sparkMat, SPARKS), 13) as THREE.InstancedMesh; sparkMesh.frustumCulled = false; scene.add(sparkMesh);
  const sparks: Spark[] = Array.from({ length: SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 1, life: 0, w: 0, fall: 0, drag: 0, ember: false, hot: 0 }));
  const M = new THREE.Matrix4(), BX = new THREE.Vector3(), BY = new THREE.Vector3(), BZ = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0), colour = new THREE.Color();
  for (let i = 0; i < SPARKS; i++) { sparkMesh.setMatrixAt(i, none); sparkMesh.setColorAt(i, colour.setRGB(0, 0, 0)); }
  let nextSpark = 0;
  /** `n` sparks from about `at` (within `spread`), flying at up to `speed`, `up` more upwards; embers are slow, small and long-lived. */
  const spray = (at: THREE.Vector3, n: number, spread: number, speed: number, up: number, ember = false) => {
    for (let i = 0; i < n; i++) {
      const s = sparks[nextSpark]; nextSpark = (nextSpark + 1) % SPARKS;
      s.p.set(at.x + rand(-spread, spread), at.y + rand(-spread, spread), at.z + rand(-spread, spread)); s.v.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); s.v.y += up;
      s.age = 0; s.ember = ember; s.life = ember ? rand(0.8, 2.2) : rand(0.2, 0.6); s.w = ember ? rand(0.018, 0.05) : rand(0.008, 0.02); s.fall = ember ? rand(-0.5, 2.5) : 11; s.drag = ember ? 2.2 : 1.2; s.hot = Math.random();
    }
  };
  const updateSparks = (dt: number) => {
    for (let i = 0; i < SPARKS; i++) {
      const s = sparks[i]; if (s.age >= s.life) continue;
      s.age += dt; if (s.age >= s.life) { sparkMesh.setMatrixAt(i, none); continue; }
      s.v.multiplyScalar(Math.exp(-dt * s.drag)); s.v.y -= s.fall * dt; s.p.addScaledVector(s.v, dt);
      const ground = net.height(s.p.x, s.p.z) + 0.02; if (s.p.y < ground) { s.p.y = ground; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; }
      const k = 1 - s.age / s.life, speed = s.v.length();
      BZ.subVectors(camera.position, s.p).normalize(); BX.copy(s.v).multiplyScalar(1 / (speed || 1)); BY.crossVectors(BZ, BX).normalize();
      const long = s.ember ? s.w : Math.min(0.4, speed * 0.035) + s.w;
      M.makeBasis(BX.multiplyScalar(long), BY.multiplyScalar(s.w), BZ); M.setPosition(s.p); sparkMesh.setMatrixAt(i, M);
      const on = s.ember && Math.random() < 0.15 ? 0.2 : Math.min(1, k * 2);
      sparkMesh.setColorAt(i, colour.setRGB((2.4 + s.hot * 1.4) * on, (0.45 + s.hot * s.hot * 2 * k) * on, (0.02 + (s.hot > 0.85 ? 1.6 * k : 0)) * on));
    }
    sparkMesh.instanceMatrix.needsUpdate = true; sparkMesh.instanceColor!.needsUpdate = true;
  };

  // ---- Shockwaves along the ground.
  const hoop = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  const rings: Ring[] = Array.from({ length: RINGS }, () => { const level = { value: 0 }, mesh = extra(new THREE.Mesh(hoop, ringMat), 12); mesh.userData.level = level; mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh); return { mesh, level, age: 1, size: 1 }; });
  let nextRing = 0;
  const shock = (at: THREE.Vector3, size: number) => { const r = rings[nextRing]; nextRing = (nextRing + 1) % RINGS; r.mesh.position.copy(at).y += 0.05; r.mesh.visible = true; r.age = 0; r.size = size; };

  // ---- The weapon: a pole along +y from its grip, bent over near the end, a broken sign plate there, a tube wound round it.
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, sides: number) => {
    const d = b.clone().sub(a), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, sides, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const spine3 = [V(0, -0.28, 0), V(0, 0.45, 0), V(0, 1.02, 0), V(0.08, 1.24, 0), V(0.27, 1.38, 0.02), V(0.4, 1.36, 0.03)];
  const steel: THREE.BufferGeometry[] = [], tubes: THREE.BufferGeometry[] = [], halos: THREE.BufferGeometry[] = [];
  for (let i = 1; i < spine3.length; i++) steel.push(rod(spine3[i - 1], spine3[i], 0.035, 8));
  // The plate: an octagonal sign, a bite torn out of it.
  const plate = new THREE.Shape(); [[0.3, 0.02], [0.3, 0.19], [0.17, 0.31], [0.02, 0.27], [-0.03, 0.14], [-0.17, 0.16], [-0.1, 0.02], [-0.3, -0.13], [-0.14, -0.3], [-0.02, -0.19], [0.08, -0.32], [0.18, -0.3], [0.3, -0.17]].forEach(([x, y], i) => i ? plate.lineTo(x, y) : plate.moveTo(x, y));
  const face = new THREE.ExtrudeGeometry(plate, { depth: 0.035, bevelEnabled: false }); face.translate(0.14, 1.17, -0.018); steel.push(face);
  const outline = plate.getPoints();
  for (let i = 0; i < outline.length; i++) if (i % 4 !== 3) { const a = outline[i], b = outline[(i + 1) % outline.length]; tubes.push(rod(V(a.x + 0.14, a.y + 1.17, 0.022), V(b.x + 0.14, b.y + 1.17, 0.022), 0.011, 5)); halos.push(rod(V(a.x + 0.14, a.y + 1.17, 0.022), V(b.x + 0.14, b.y + 1.17, 0.022), 0.045, 6)); }
  // The tube, wound round the upper pole, broken in two places.
  const wind = (u: number) => V(Math.cos(u * 24) * 0.062, 0.3 + u * 0.72, Math.sin(u * 24) * 0.062);
  for (let i = 0; i < 48; i++) if (i !== 17 && i !== 33) { tubes.push(rod(wind(i / 48), wind((i + 1) / 48), 0.015, 5)); if (i % 2 === 0) halos.push(rod(V(0, wind(i / 48).y - 0.02, 0), V(0, wind((i + 2) / 48).y, 0), 0.12, 8)); }
  // Jagged ends of glass past the bend.
  for (const [a, b] of [[V(0.4, 1.36, 0.03), V(0.55, 1.44, 0.06)], [V(0.4, 1.36, 0.03), V(0.51, 1.27, -0.03)], [V(0, 1.02, 0), V(-0.14, 1.19, 0.04)]]) { tubes.push(rod(a, b, 0.014, 4)); halos.push(rod(a, b, 0.055, 6)); }
  const flat = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); n.clearGroups(); return n; }))!;
  const steelGeo = flat(steel), tubeGeo = flat(tubes), haloGeo = flat(halos);
  /** Where along the weapon the trail is drawn from, and its end. */ const INNER = V(0.02, 0.75, 0), TIP = V(0.22, 1.45, 0);

  // ---- The bodies, made now and reused.
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qp = new THREE.Quaternion(), d = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), eul = new THREE.Euler();
  const X = V(1, 0, 0), Yup = V(0, 1, 0), Z = V(0, 0, 1);
  const ball = new THREE.SphereGeometry(1, 12, 8);
  const list: Brute[] = [];
  const make = (body: number): Brute => {
    const group = cloneRig(templates[body].scene) as THREE.Group, look: Look = { fade: 0, glitch: 0, flash: 0, gone: 0, seed: Math.random(), charge: 0, dash: 0, sx: 0, sz: 0 };
    let mesh!: THREE.SkinnedMesh; group.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const bone = (n: string) => group.getObjectByName(n) as THREE.Bone;
    mesh.material = skin; extra(mesh, 10.5); mesh.userData.look = look; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 3.4);
    const depth = extra(new THREE.SkinnedMesh(mesh.geometry, shell), 10) as THREE.SkinnedMesh; depth.userData.look = look; depth.bind(mesh.skeleton, mesh.bindMatrix); depth.boundingSphere = mesh.boundingSphere;
    depth.position.copy(mesh.position); depth.quaternion.copy(mesh.quaternion); depth.scale.copy(mesh.scale); mesh.parent!.add(depth);
    const head = bone("head"), places = (mesh.userData.eyes ?? (mesh.parent as THREE.Object3D).userData.eyes ?? [[0.028, 1.5, 0.135], [-0.028, 1.5, 0.135]]) as number[][];
    const inverse = mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(head)], eyeLevel = { value: 0 };
    const eyes = places.map(p => {
      const at = new THREE.Vector3(p[0], p[1], p[2] + 0.012).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse);
      const eye = extra(new THREE.Mesh(ball, eyeMat), 11); eye.scale.set(0.012, 0.0045, 0.006); eye.position.copy(at); eye.userData.level = eyeLevel; head.add(eye); return eye;
    });
    group.updateMatrixWorld(true);
    const arms = ["r", "l"].map(s => { const hand = bone(`hand_${s}`); return { upper: bone(`upperarm_${s}`), lower: bone(`lowerarm_${s}`), hand, side: Math.sign(hand.getWorldPosition(v).x) || 1 }; });
    const legs = ["r", "l"].map(s => ({ thigh: { bone: bone(`thigh_${s}`), child: bone(`calf_${s}`) }, calf: { bone: bone(`calf_${s}`), child: bone(`foot_${s}`) } }));
    const spine = bone("spine_02"), rest = new Map<THREE.Bone, THREE.Quaternion>();
    for (const o of [head, spine, ...arms.flatMap(x => [x.upper, x.lower]), ...legs.flatMap(x => [x.thigh.bone, x.calf.bone])]) rest.set(o, o.quaternion.clone());
    group.rotation.order = "YXZ"; group.scale.setScalar(1e-4); scene.add(group);

    const glow = { value: 1 }, weapon = new THREE.Group();
    for (const [geo, mat, order] of [[steelGeo, steelMat, 10], [tubeGeo, tubeMat, 12], [haloGeo, haloMat, 12]] as const) { const m = extra(new THREE.Mesh(geo, mat), order); m.userData.level = glow; m.frustumCulled = false; weapon.add(m); }
    weapon.scale.setScalar(1e-4); scene.add(weapon);

    const trailPos = new Float32Array(TRAIL * 6), trailAlpha = new Float32Array(TRAIL * 2), tg = new THREE.BufferGeometry(), idx: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    tg.setAttribute("position", new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage)); tg.setAttribute("a", new THREE.BufferAttribute(trailAlpha, 1).setUsage(THREE.DynamicDrawUsage)); tg.setIndex(idx);
    const trail = extra(new THREE.Mesh(tg, trailMat), 12.5); trail.frustumCulled = false; scene.add(trail);

    const g: Brute = { solid: { at: new THREE.Vector3(), radius: BODY, on: false }, group, body, mesh, bones: mesh.skeleton.bones, look, rest, head, spine, arms, legs, eyes, eyeLevel,
      busy: false, target: { at: new THREE.Vector3(), reach: 1.05, alive: false, struck: () => {} }, hp: 0, state: "appear", t: 0, yaw: 0, at: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      pose: STALK.slice(), was: STALK.slice(), sweep: false, struckGround: false, landed: false, wait: 0, nextDash: 0, nextSwing: 0, walk: 0, stride: 0, speed: 0, steer: 0, steerFor: 0, jolt: 0, flash: 0, tear: 0, images: 0, flare: 0, hurtFor: 0, pinned: false, doomed: false,
      weapon, glow, trail, trailPos, trailAlpha, points: new Float32Array(TRAIL * 6), born: new Float32Array(TRAIL).fill(-9), newest: 0, lastHand: new THREE.Vector3(), lastDir: new THREE.Vector3(0, 0, 1), tracing: false, tip: new THREE.Vector3(), dropped: new THREE.Vector3(), fallV: 0, fallen: false };
    g.solid.at = g.at; SOLIDS.push(g.solid);
    g.target.struck = power => struck(g, power); g.target.bind = seconds => bind(g, seconds);
    return g;
  };
  for (let i = 0; i < POOL; i++) list.push(make(i % BODIES.length));

  // ---- Afterimages: still copies, posed once when they are left.
  const thaw = (o: THREE.Object3D, on: boolean) => o.traverse(x => { x.matrixAutoUpdate = x.matrixWorldAutoUpdate = on; });
  const images: Image[] = [];
  for (let body = 0; body < BODIES.length; body++) for (let k = 0; k < IMAGES; k++) {
    const group = cloneRig(templates[body].scene) as THREE.Group, look = { fade: 0, age: 0, seed: Math.random() };
    let mesh!: THREE.SkinnedMesh; group.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    mesh.material = echo; extra(mesh, 10.6); mesh.userData.image = look; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.8);
    group.rotation.order = "YXZ"; group.scale.setScalar(1e-4); scene.add(group); group.updateMatrixWorld(true); thaw(group, false);
    images.push({ group, body, bones: mesh.skeleton.bones, look, age: 0, live: false });
  }
  const leaveImage = (g: Brute) => {
    let m: Image | undefined; for (const o of images) if (o.body === g.body && (!m || (!o.live && m.live) || (o.live === m.live && o.age > m.age))) m = o;
    if (!m) return;
    thaw(m.group, true); m.group.position.copy(g.group.position); m.group.quaternion.copy(g.group.quaternion); m.group.scale.copy(g.group.scale);
    for (let i = 0; i < m.bones.length; i++) { m.bones[i].position.copy(g.bones[i].position); m.bones[i].quaternion.copy(g.bones[i].quaternion); }
    m.group.updateMatrixWorld(true); thaw(m.group, false);
    m.age = 0; m.live = true; m.group.visible = true; m.look.fade = 0.8; m.look.age = 0; m.look.seed = Math.random();
  };

  // ---- Sounds, made on the spot.
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  type Kind = "appear" | "step" | "dash" | "wind" | "whoosh" | "crunch" | "ground" | "whiff" | "struck" | "die" | "clank";
  const sound = (kind: Kind, at: THREE.Vector3) => {
    /* ThreeRT has no userActivation and needs no click before it may play. */ if (!(globalThis as any).ThreeRT && !navigator.userActivation?.hasBeenActive) return;
    if (!audio) { const shared = mixer(); if (!shared) return; audio = shared.ctx; hiss = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    const au = audio, now = au.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 10);
    c.copy(at).applyMatrix4(camera.matrixWorldInverse);
    const out = au.createStereoPanner(); out.pan.value = Math.max(-0.8, Math.min(0.8, c.x / (Math.hypot(c.x, c.z) || 1))); out.connect(mixer()!.sfx);
    /** One voice: noise through a filter, or an oscillator, sliding from `f0` to `f1`, swelling to `vol` over `rise` and dying by `len`. */
    const voice = (type: OscillatorType | "noise", f0: number, f1: number, len: number, vol: number, rise = 0.01, delay = 0, filter: BiquadFilterType = "lowpass") => {
      const start = now + delay, gain = au.createGain(), f = au.createBiquadFilter(); gain.connect(out); f.connect(gain); f.type = filter; f.Q.value = filter === "bandpass" ? 1.6 : 0.7;
      gain.gain.setValueAtTime(0.001, start); gain.gain.exponentialRampToValueAtTime(Math.max(0.002, vol * near), start + rise); gain.gain.exponentialRampToValueAtTime(0.001, start + len);
      if (type === "noise") { const s = au.createBufferSource(); s.buffer = hiss; f.frequency.setValueAtTime(f0, start); f.frequency.exponentialRampToValueAtTime(f1, start + len); s.connect(f); s.start(start, Math.random()); s.stop(start + len); }
      else { const o = au.createOscillator(); o.type = type; f.frequency.value = 2200; o.frequency.setValueAtTime(f0, start); o.frequency.exponentialRampToValueAtTime(f1, start + len); o.connect(f); o.start(start); o.stop(start + len); }
    };
    // The heavy moments are recordings; the rest, and these till they are loaded, are made here.
    const rec = ({ appear: ["brute-appear", 0.65], whoosh: ["brute-swing", 0.65], ground: ["brute-slam", 0.85], struck: ["brute-hit", 0.7], die: ["brute-die", 0.75] } as Partial<Record<Kind, [string, number]>>)[kind];
    if (rec && play(rec[0], { gain: rec[1] * Math.min(1, 0.15 + near), pan: out.pan.value })) return;
    if (kind === "step") { voice("sine", 85, 34, 0.22, 0.45); voice("noise", 500, 120, 0.1, 0.18); }
    else if (kind === "dash") { voice("sine", 120, 30, 0.3, 0.7); voice("noise", 5200, 300, 0.22, 0.35, 0.01, 0, "bandpass"); voice("square", 180, 45, 0.12, 0.12); }
    else if (kind === "appear") { voice("noise", 300, 3400, 0.6, 0.2, 0.4, 0, "bandpass"); voice("sawtooth", 40, 75, 0.7, 0.2, 0.35); }
    else if (kind === "wind") { voice("sawtooth", 70, 430, WINDUP + 0.1, 0.3, WINDUP * 0.95); voice("sawtooth", 106, 652, WINDUP + 0.1, 0.18, WINDUP * 0.95); voice("noise", 600, 5200, WINDUP + 0.05, 0.14, WINDUP, 0, "bandpass"); }
    else if (kind === "whoosh") voice("noise", 250, 2600, 0.26, 0.6, 0.12, 0, "bandpass");
    else if (kind === "crunch") { voice("sine", 140, 28, 0.5, 1); voice("noise", 2600, 110, 0.35, 0.9, 0.005); voice("square", 95, 40, 0.18, 0.3); voice("noise", 6500, 2500, 0.12, 0.35, 0.005, 0.05, "bandpass"); }
    else if (kind === "ground") { voice("sine", 90, 30, 0.45, 0.8); voice("noise", 1800, 90, 0.5, 0.55, 0.005); voice("triangle", 620, 590, 0.6, 0.2, 0.005); voice("triangle", 941, 900, 0.4, 0.13, 0.005); }
    else if (kind === "whiff") { voice("noise", 3200, 500, 0.3, 0.35, 0.05, 0, "bandpass"); voice("sine", 900, 220, 0.2, 0.12); }
    else if (kind === "struck") { voice("noise", 3000, 700, 0.14, 0.35, 0.005, 0, "bandpass"); voice("square", 160, 60, 0.14, 0.2); }
    else if (kind === "clank") { voice("triangle", 520, 480, 0.5, 0.3, 0.005); voice("triangle", 787, 750, 0.35, 0.2, 0.005); voice("noise", 4000, 900, 0.12, 0.3, 0.005); }
    else { voice("sawtooth", 130, 24, 1.4, 0.45, 0.03); voice("noise", 1400, 60, 1.5, 0.45, 0.05); voice("noise", 5000, 800, 0.8, 0.15, 0.3, 0.2, "bandpass"); }
  };

  // ---- Where they may stand.
  const open = (x: number, z: number) => {
    if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) > ARENA.radius - 1) return false;
    const r = net.roofs as any, i = Math.floor((x - r.x0) / r.step), j = Math.floor((z - r.z0) / r.step);
    if (i >= 0 && j >= 0 && i < r.w && j < r.h && r.data[j * r.w + i] > 0) return false;
    return !city.find("car.", x, z, 2.2).length && !city.find("prop.", x, z, 0.8).length;
  };
  /** A free spot 20 to 30 m from the player, mostly where they are looking. */
  const spot = (): [number, number] | undefined => {
    const eye = camera.position; camera.getWorldDirection(w); const facing = Math.atan2(w.z, w.x);
    for (let n = 0; n < 30; n++) {
      const turn = Math.random() < 0.8 ? facing + rand(-0.7, 0.7) : rand(0, Math.PI * 2), r = rand(20, 30), x = eye.x + Math.cos(turn) * r, z = eye.z + Math.sin(turn) * r;
      if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) > ARENA.radius - 3) continue;
      if (list.some(g => g.busy && Math.hypot(g.at.x - x, g.at.z - z) < 4)) continue;
      if (open(x, z)) return [x, z];
    }
  };

  // ---- Life.
  const alive = () => list.filter(g => g.busy && g.state !== "dying").length;
  const become = (g: Brute, state: State, wait = 0) => { g.state = state; g.t = 0; g.wait = wait; g.was.set(g.pose); };
  function spawn(x: number, z: number): Brute | undefined {
    const g = list.find(g => !g.busy); if (!g) return;
    g.at.set(x, floorAt(x, z), z); g.group.position.copy(g.at); g.yaw = Math.atan2(camera.position.x - x, camera.position.z - z); g.group.rotation.set(0, g.yaw, 0);
    g.group.scale.set(WIDE, TALL, WIDE); g.group.visible = true; g.weapon.scale.setScalar(1); g.weapon.visible = true; g.trail.visible = true;
    g.busy = true; g.hp = 1; g.pinned = g.doomed = false; g.pose.set(STALK); g.nextDash = rand(0.2, 0.8); g.nextSwing = 0; g.jolt = g.flash = 0; g.tear = 1.4; g.flare = 0; g.steer = 0; g.steerFor = 0; g.walk = 0; g.stride = 0; g.speed = 0; g.tracing = false; g.born.fill(-9); g.fallen = false;
    Object.assign(g.look, { fade: 0, glitch: 1.4, flash: 0, gone: 0, charge: 0, dash: 0, sx: 0, sz: 0 }); become(g, "appear");
    g.target.at.set(x, g.at.y + 1.35, z); g.target.alive = true; TARGETS.push(g.target);
    spray(a.copy(g.target.at), 40, 0.5, 4, 1); sound("appear", g.target.at); return g;
  }
  const untarget = (g: Brute) => { const i = TARGETS.indexOf(g.target); if (i >= 0) TARGETS.splice(i, 1); g.target.alive = false; };
  const remove = (g: Brute) => { g.solid.on = false; untarget(g); g.busy = false; g.group.visible = g.weapon.visible = g.trail.visible = false; g.born.fill(-9); };
  let respawnAt = 8, want = 1, retarget = 30, nextSwing = 0;
  const tally = { swings: 0, landed: 0, dodged: 0, missed: 0, killed: 0 };

  function struck(g: Brute, power: number) {
    if (!g.busy || g.state === "dying") return;
    const p = Math.min(1, Math.max(0, power)), full = p >= 0.75;
    // Three taps, or a full charge and a half.
    g.hp -= 0.34 + 0.34 * p; g.flash = 1; g.tear = 1.5; g.jolt = 1; spray(g.target.at, 14 + Math.round(p * 30), 0.3, 6, 1); sound("struck", g.target.at);
    const pinned = g.pinned; g.pinned = false;
    // Thrown back a step (not one held in chains).
    d.set(g.at.x - camera.position.x, 0, g.at.z - camera.position.z).normalize().multiplyScalar(0.25 + 0.55 * p); a.copy(g.at).add(d);
    if (g.state !== "dash" && g.state !== "bound" && open(a.x, a.z)) g.at.copy(a);
    if (g.hp <= 0.001) {
      // Felled by the very blow that chained it: it falls when the chains break. Any other blow ends it at once.
      if (pinned && g.state === "bound") { g.doomed = true; return; }
      die(g); return;
    }
    if (g.state === "bound") return;
    // A hit on the wind-up does not stop it, unless it is a full charge. A blow already falling lands.
    if (g.state === "windup") { if (full) { become(g, "stagger", 0.95); g.nextSwing = clock + rand(1.2, 2); g.look.charge = 0; } }
    else if (g.state !== "swing") { g.look.dash = g.look.sx = g.look.sz = 0; become(g, "stagger", full ? 0.75 : 0.35); }
  }

  function die(g: Brute) {
    become(g, "dying"); untarget(g); tally.killed++; g.pinned = g.doomed = false; g.look.dash = g.look.sx = g.look.sz = 0; g.tracing = false;
    g.dropped.copy(g.weapon.position); g.fallV = 1; g.fallen = false; spray(g.target.at, 70, 0.4, 5, 2); spray(g.target.at, 50, 0.6, 2, 1, true); shock(a.set(g.at.x, floorAt(g.at.x, g.at.z), g.at.z), 2.2); sound("die", g.target.at);
    respawnAt = Math.max(respawnAt, clock + rand(7, 12));
  }
  /** Held fast: a dash, a wind-up or a blow in the air is broken off. */
  function bind(g: Brute, seconds: number) {
    if (!g.busy || g.state === "dying") return;
    const left = g.state === "bound" ? g.wait - g.t : 0;
    g.look.dash = g.look.sx = g.look.sz = g.look.charge = 0; g.tracing = false; g.born.fill(-9); g.speed = 0; g.pinned = true;
    become(g, "bound", Math.max(left, seconds));
  }

  // ---- Posing.
  const chain = (bone: THREE.Bone, group: THREE.Object3D) => { qp.identity(); for (let o = bone.parent; o && o !== group; o = o.parent) qp.premultiply(o.quaternion); };
  /** Points `bone` (whose child is `child`) along `dir`, in the body's own space. */
  const aim = (g: Brute, bone: THREE.Bone, child: THREE.Object3D, dir: THREE.Vector3) => {
    const rest = g.rest.get(bone)!; chain(bone, g.group);
    v.copy(child.position).normalize().applyQuaternion(rest); w.copy(dir).normalize().applyQuaternion(q2.copy(qp).invert()); bone.quaternion.copy(q.setFromUnitVectors(v, w)).multiply(rest);
  };
  /** Turns `bone` from its rest about axes of the body's own space. */
  const bend = (g: Brute, bone: THREE.Bone, pitch: number, roll: number, yaw = 0) => {
    chain(bone, g.group); q.setFromAxisAngle(Yup, yaw).multiply(q2.setFromAxisAngle(X, pitch)).multiply(q2.setFromAxisAngle(Z, roll)); bone.quaternion.copy(qp).invert().multiply(q).multiply(qp).multiply(g.rest.get(bone)!);
  };
  const toward = (out: THREE.Vector3, side: number, az: number, el: number) => out.set(side * Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  /** Moves the pose towards `goal`, at `rate` a second. */
  const ease = (g: Brute, goal: Pose, rate: number, dt: number) => { const k = 1 - Math.exp(-dt * rate); for (let i = 0; i < PARTS; i++) g.pose[i] += (goal[i] - g.pose[i]) * k; };
  const pose = (g: Brute) => {
    const p = g.pose, right = g.arms[0], left = g.arms[1], s = right.side, breath = Math.sin(clock * 2.1 + g.look.seed * 9), dying = g.state === "dying" ? Math.min(1, g.t / 0.7) : 0;
    const going = Math.min(1, g.speed / 1.4), swing = Math.sin(g.walk) * going;
    const crouch = p[CROUCH] + dying * 0.9;
    bend(g, g.spine, p[LEAN] + 0.025 * breath - 0.3 * g.jolt + dying * 0.9, 0.05 * Math.sin(g.walk) * going, -s * p[TWIST]);
    for (let i = 0; i < 2; i++) {
      const leg = g.legs[i], k = i ? -1 : 1, stepping = Math.sin(g.walk) * k * going, lift = Math.max(0, Math.cos(g.walk) * k) * going;
      bend(g, leg.thigh.bone, -crouch * 0.8 - stepping * 0.5 + (i ? 0.12 : -0.12) * (1 - going), (i ? left.side : s) * 0.09);
      bend(g, leg.calf.bone, crouch * 1.55 + lift * 0.85, 0);
    }
    toward(d, s, p[UA], p[UE] - dying * 0.6); aim(g, right.upper, right.lower, d);
    toward(d, s, p[LA], p[LE] - dying * 0.6); aim(g, right.lower, right.hand, d);
    // The empty hand: held wide, swinging against the walk, thrown out ahead as the blow is gathered.
    const reach = g.state === "windup" ? 1 : g.state === "swing" ? 0.4 : 0;
    toward(d, left.side, 1.3 - reach * 0.9, -1.0 + reach * 0.75 + 0.2 * g.jolt - swing * 0.15 - dying * 0.3); aim(g, left.upper, left.lower, d);
    toward(d, left.side, 0.4 - reach * 0.2, -0.75 + reach * 0.9 - dying * 0.6); aim(g, left.lower, left.hand, d);
    const eye = camera.position, pitch = -Math.atan2(eye.y - (g.at.y + 1.5 * TALL), Math.max(1, Math.hypot(eye.x - g.at.x, eye.z - g.at.z)));
    bend(g, g.head, Math.max(-0.5, Math.min(0.5, pitch)) + 0.1 + dying * 0.6, g.tear > 0.6 ? rand(-0.3, 0.3) : 0.08 * breath);
    return crouch;
  };

  /** Puts the weapon in the hand, and draws its arc behind it while `tracing`. */
  const wield = (g: Brute, dt: number) => {
    const hand = g.arms[0].hand, s = g.arms[0].side;
    toward(d, s, g.pose[WA], g.pose[WE]).applyAxisAngle(Yup, g.yaw);
    hand.getWorldPosition(a);
    // The plate and the bend (+x in the weapon's own space) lean the way the edge would.
    g.weapon.position.copy(a); g.weapon.quaternion.setFromUnitVectors(Yup, d); g.weapon.updateMatrixWorld(true);
    g.tip.copy(TIP).applyMatrix4(g.weapon.matrixWorld);
    // Never through the street.
    const ground = net.height(g.tip.x, g.tip.z) + 0.06;
    if (g.tip.y < ground) { b.subVectors(g.tip, a); const l = b.length(), y = Math.max(-l, Math.min(l, ground - a.y)), flatLen = Math.hypot(b.x, b.z) || 1, h = Math.sqrt(Math.max(0, l * l - y * y)); c.set(b.x / flatLen * h, y, b.z / flatLen * h).normalize(); q.setFromUnitVectors(b.normalize(), c); g.weapon.quaternion.premultiply(q); d.applyQuaternion(q); g.weapon.updateMatrixWorld(true); g.tip.copy(TIP).applyMatrix4(g.weapon.matrixWorld); }
    if (g.tracing) {
      // Several samples between the last frame and this, so that a fast swing draws a round arc.
      const steps = 4;
      for (let k = 1; k <= steps; k++) {
        const u = k / steps; g.newest = (g.newest + 1) % TRAIL; const o = g.newest * 6;
        b.copy(g.lastHand).lerp(a, u); c.copy(g.lastDir).lerp(d, u).normalize();
        g.points[o] = b.x + c.x * INNER.y; g.points[o + 1] = b.y + c.y * INNER.y; g.points[o + 2] = b.z + c.z * INNER.y;
        g.points[o + 3] = b.x + c.x * 1.5; g.points[o + 4] = b.y + c.y * 1.5; g.points[o + 5] = b.z + c.z * 1.5;
        g.born[g.newest] = clock - dt * (1 - u);
      }
    }
    g.lastHand.copy(a); g.lastDir.copy(d);
  };
  const drawTrail = (g: Brute) => {
    let px = 0, py = 0, pz = 0, have = false;
    for (let i = 0; i < TRAIL; i++) {
      // Newest first; spent samples fold onto the last live one.
      const j = (g.newest - i + TRAIL) % TRAIL, o = j * 6, k = 1 - (clock - g.born[j]) / 0.2, at = i * 6;
      if (k > 0) { for (let n = 0; n < 6; n++) g.trailPos[at + n] = g.points[o + n]; px = g.points[o + 3]; py = g.points[o + 4]; pz = g.points[o + 5]; have = true; }
      else { if (!have) { px = g.tip.x; py = g.tip.y; pz = g.tip.z; } g.trailPos[at] = g.trailPos[at + 3] = px; g.trailPos[at + 1] = g.trailPos[at + 4] = py; g.trailPos[at + 2] = g.trailPos[at + 5] = pz; }
      const alpha = k > 0 ? k * k * (1 - i / TRAIL) : 0; g.trailAlpha[i * 2] = alpha * 0.08; g.trailAlpha[i * 2 + 1] = alpha * 0.6;
    }
    g.trail.geometry.attributes.position.needsUpdate = true; g.trail.geometry.attributes.a.needsUpdate = true;
  };

  // ---- The blow.
  const windup = (g: Brute) => {
    become(g, "windup"); g.sweep = Math.random() < 0.45; g.struckGround = false; g.landed = false; g.tracing = true; g.lastHand.copy(g.weapon.position); g.born.fill(-9); g.speed = 0; g.look.dash = g.look.sx = g.look.sz = 0; nextSwing = clock + WINDUP + rand(0.7, 1.4); tally.swings++; sound("wind", g.target.at);
  };
  /** The moment the blow is where it lands. */
  const contact = (g: Brute) => {
    const eye = camera.position, dx = eye.x - g.at.x, dz = eye.z - g.at.z, far = Math.hypot(dx, dz);
    let off = Math.atan2(dx, dz) - g.yaw; off = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    const inArc = far < REACH && off < (g.sweep ? ARC.sweep : ARC.slam) && Math.abs(eye.y - 1.6 - g.at.y) < 2.5, dashing = ((FX as any).dash?.active ?? 0) > 0;
    if (inArc && !dashing) {
      g.landed = true; tally.landed++;
      hurt(a.set(g.at.x, g.at.y + 1.6, g.at.z), 0.7);
      const n = far || 1; KNOCK.x += dx / n * SHOVE; KNOCK.z += dz / n * SHOVE; KNOCK.y += HOP;
      impact(4); hit(eye, a, 0.8, 0.08); sound("crunch", a);
      // Sparks off to the side of the eye, where they can be seen and do not fill it.
      camera.getWorldDirection(w); b.copy(eye).addScaledVector(w, 1.3).addScaledVector(Yup, -0.55); spray(b, 26, 0.25, 6, 1); FX.busy = Math.max(FX.busy, 2);
      return;
    }
    if (dashing && far < REACH + 4) {
      tally.dodged++; sound("whiff", eye); camera.getWorldDirection(w); b.copy(eye).addScaledVector(w, 1.8).addScaledVector(Yup, -0.5); spray(b, 16, 0.3, 3, 0.5);
    } else tally.missed++;
  };
  /** A blow that met nothing drives into the ground. */
  const slamGround = (g: Brute) => {
    g.struckGround = true;
    // Ahead of the brute (a sweep ends off to its far side).
    const turn = g.yaw + (g.sweep ? -g.arms[0].side * 0.7 : 0);
    a.set(g.at.x + Math.sin(turn) * 2.4, 0, g.at.z + Math.cos(turn) * 2.4); a.y = floorAt(a.x, a.z) + 0.05;
    spray(a, 90, 0.2, 8, 3.5); spray(a, 24, 0.4, 2.5, 1.5, true); shock(a, 2.6); sound("ground", a); hit(camera.position, a, 0.4, 0.03); FX.breakAt?.(a.clone(), 1.2, 0.6);
  };
  const swinging = (g: Brute) => {
    const u = Math.min(1, g.t / SWING), k = u * u * (3 - 2 * u) * 0.4 + u * u * 0.6, from = g.sweep ? SWEEP_UP : SLAM_UP, to = g.sweep ? SWEEP_END : SLAM_DOWN;
    for (let i = 0; i < PARTS; i++) g.pose[i] = from[i] + (to[i] - from[i]) * k;
  };

  // ---- Moving.
  const dash = (g: Brute, far: number) => {
    const eye = camera.position, toward = Math.atan2(eye.x - g.at.x, eye.z - g.at.z), len = Math.min(rand(4, 6), far - 2.5);
    if (len < 1) return false;
    for (const off of [rand(-0.25, 0.25), 0.55, -0.55, 1.1, -1.1]) {
      const x = g.at.x + Math.sin(toward + off) * len, z = g.at.z + Math.cos(toward + off) * len;
      if (!open(x, z) || Math.abs(net.height(x, z) - net.height(g.at.x, g.at.z)) > 0.8) continue;
      g.from.copy(g.at); g.to.set(x, floorAt(x, z), z); g.images = 0; g.tear = 1.3; become(g, "dash"); sound("dash", g.at);
      leaveImage(g); g.images = 1; spray(a.set(g.at.x, g.at.y + 0.1, g.at.z), 18, 0.3, 4, 1); return true;
    }
    return false;
  };
  /** Walks at `speed` towards the player, going round what stands in the way. */
  const walk = (g: Brute, dt: number, speed: number) => {
    const eye = camera.position, toward = Math.atan2(eye.x - g.at.x, eye.z - g.at.z);
    g.steerFor -= dt;
    if (g.steerFor <= 0) {
      g.steerFor = 0.3; g.steer = 0;
      for (const off of [0, 0.7, -0.7, 1.4, -1.4]) if (open(g.at.x + Math.sin(toward + off) * 1.2, g.at.z + Math.cos(toward + off) * 1.2)) { g.steer = off; break; }
    }
    g.at.x += Math.sin(toward + g.steer) * speed * dt; g.at.z += Math.cos(toward + g.steer) * speed * dt;
  };

  const update1 = (g: Brute, dt: number) => {
    const eye = camera.position, look = g.look; g.t += dt;
    g.jolt = Math.max(0, g.jolt - dt * 3); g.flash = Math.max(0, g.flash - dt * 6); g.tear = Math.max(0, g.tear - dt * 2.2);
    const dx = eye.x - g.at.x, dz = eye.z - g.at.z, far = Math.hypot(dx, dz);
    if (far > 55 && g.state !== "dying") { remove(g); return; }
    g.solid.on = g.busy && g.state !== "dying" && g.state !== "appear";
    let turnRate = 7;
    g.speed = 0; g.flare += ((g.state === "windup" || g.state === "swing" ? 1 : 0) - g.flare) * (1 - Math.exp(-dt * (g.state === "windup" ? 5 : 8)));
    if (g.state === "appear") { ease(g, STALK, 8, dt); if (g.t >= APPEAR) become(g, "stalk"); }
    else if (g.state === "stalk" || g.state === "pause") {
      ease(g, STALK, 7, dt);
      if (far < 3.0 && clock >= g.nextSwing && clock >= nextSwing) windup(g);
      else if (g.state === "pause") { if (g.t >= g.wait) become(g, "stalk"); }
      else {
        g.nextDash -= dt;
        if (far > 5 && g.nextDash <= 0) { if (!dash(g, far)) g.nextDash = 0.5; }
        else if (far > 2.5) { g.speed = 1.7; walk(g, dt, g.speed); }
      }
    } else if (g.state === "dash") {
      turnRate = 12;
      const u = Math.min(1, g.t / DASH), s = 1 - (1 - u) * (1 - u);
      g.at.lerpVectors(g.from, g.to, s); look.dash = 1 - Math.max(0, u - 0.7) / 0.3;
      d.subVectors(g.from, g.to).setY(0).normalize().multiplyScalar(1.4 * look.dash).applyQuaternion(g.mesh.getWorldQuaternion(q2).invert()); look.sx = d.x; look.sz = d.z;
      if (u > 0.45 && g.images < 2) { g.images = 2; leaveImage(g); } if (u > 0.8 && g.images < 3) { g.images = 3; leaveImage(g); }
      if (u >= 1) {
        look.dash = look.sx = look.sz = 0; g.at.copy(g.to); shock(g.at, 1.3); spray(a.set(g.at.x, g.at.y + 0.1, g.at.z), 20, 0.4, 3, 1.5); sound("step", g.at); hit(eye, g.at, 0.18, 0);
        g.nextDash = rand(0.5, 1.3); become(g, "pause", far < 4 ? 0.2 : rand(0.4, 0.8));
      }
    } else if (g.state === "windup") {
      // Turns after the player until just before the blow: then it is aimed, and can be stepped out of.
      turnRate = g.t < WINDUP - 0.16 ? 8 : 0;
      ease(g, g.sweep ? SWEEP_UP : SLAM_UP, 9, dt); look.charge = Math.min(1, g.t / WINDUP);
      if (g.t < WINDUP - 0.16 && far > 2.4 && far < 5) { g.speed = 0.9; walk(g, dt, g.speed); }
      if (Math.random() < dt * 60) spray(g.tip, 2, 0.15, 1.5, 0.5);
      if (g.t >= WINDUP) { become(g, "swing"); sound("whoosh", g.target.at); }
    } else if (g.state === "swing") {
      turnRate = 0; swinging(g);
      // A short step into it.
      if (g.t < SWING * CONTACT && far > 2.6) { g.at.x += Math.sin(g.yaw) * 4 * dt; g.at.z += Math.cos(g.yaw) * 4 * dt; }
      if (g.t >= SWING * CONTACT && g.t - dt < SWING * CONTACT) contact(g);
      if (g.t >= SWING) { if (!g.landed && !g.struckGround) slamGround(g); g.nextSwing = clock + rand(1.3, 2.3); become(g, "recover"); }
    } else if (g.state === "recover") {
      turnRate = 1.5; look.charge = Math.max(0, look.charge - dt * 3);
      if (g.t > 0.3) { ease(g, STALK, 6, dt); g.tracing = false; }
      if (g.t >= RECOVER) become(g, "stalk");
    } else if (g.state === "bound") {
      // Wrenching against the chains: it heaves and shakes, and gets nowhere.
      turnRate = 0; const wrench = Math.pow(Math.abs(Math.sin(clock * 6.1 + look.seed * 9)), 3);
      ease(g, CHAINED, 16, dt); g.pose[LEAN] += (wrench * 0.5 + rand(-0.08, 0.08)) * dt * 9; g.pose[TWIST] += Math.sin(clock * 6.1 + look.seed * 9) * dt * 5; g.pose[UE] += rand(-1, 1) * dt * 5; g.pose[LE] += rand(-1, 1) * dt * 5;
      g.jolt = Math.max(g.jolt, 0.25 + 0.5 * wrench); g.tear = Math.max(g.tear, 0.35 + 0.7 * wrench);
      if (g.t >= g.wait) { g.pinned = false; if (g.doomed) die(g); else { g.nextDash = rand(0.3, 0.8); g.nextSwing = clock + rand(0.6, 1.2); become(g, "stalk"); } }
    } else if (g.state === "stagger") {
      turnRate = 2; g.tracing = false; look.charge = Math.max(0, look.charge - dt * 6);
      ease(g, STAGGER, 14, dt); if (g.t >= g.wait) { g.nextDash = rand(0.2, 0.8); become(g, "stalk"); }
    } else {
      // Dying: the knees go, it topples forward, and breaks up from within into embers.
      turnRate = 0; const k = Math.min(1, g.t / DYING); ease(g, STAGGER, 4, dt);
      look.gone = Math.max(0, (k - 0.2) / 0.8); look.fade = 1 - look.gone * look.gone; look.glitch = 0.6 + k; look.charge = 0; g.eyeLevel.value = Math.max(0, 1 - k * 1.6);
      a.set(g.at.x + Math.sin(g.yaw) * k * 0.7, g.at.y + 1.4 * (1 - k * 0.8), g.at.z + Math.cos(g.yaw) * k * 0.7);
      if (Math.random() < dt * 40) spray(a, 6, 0.5, 1.2, 0.6, true); if (Math.random() < dt * 14) spray(a, 6, 0.4, 3, 1);
      if (g.t - dt < 0.65 && g.t >= 0.65) { sound("ground", g.at); hit(eye, g.at, 0.35, 0); shock(g.at, 1.8); spray(b.set(a.x, g.at.y + 0.2, a.z), 40, 0.6, 3.5, 2, true); }
      if (k >= 1) { remove(g); return; }
    }
    // Two do not stand in one place. The player does not push one: they are put back out of it (SOLIDS).
    if (g.state !== "dash" && g.state !== "bound" && g.state !== "dying") {
      for (const o of list) if (o !== g && o.busy && o.state !== "dying") { const x = g.at.x - o.at.x, z = g.at.z - o.at.z, l = Math.hypot(x, z); if (l < 1.7) { const push = (1.7 - l) * dt * 3 / (l || 1); g.at.x += x * push; g.at.z += z * push; } }
      g.at.y += (floorAt(g.at.x, g.at.z) - g.at.y) * (1 - Math.exp(-dt * 10));
    }
    let turn = Math.atan2(dx, dz) - g.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); g.yaw += turn * (1 - Math.exp(-dt * turnRate));
    // Heavy footfalls.
    if (g.speed > 0) { g.walk += dt * g.speed * 3.4; const n = Math.floor((g.walk + Math.PI / 2) / Math.PI); if (n !== g.stride) { g.stride = n; sound("step", g.at); hit(eye, g.at, 0.07, 0, 6); } }

    const appear = g.state === "appear" ? Math.min(1, g.t / APPEAR) : 1;
    if (g.state !== "dying") {
      look.fade = appear * (appear < 1 && Math.random() < 0.3 ? 0.35 : 1);
      if (g.tear < 0.1 && Math.random() < dt * 0.6) g.tear = rand(0.4, 0.9);
      look.glitch = Math.min(1.5, Math.max(g.tear, 1 - appear, look.dash * 1.4));
      g.eyeLevel.value = appear;
    }
    look.flash = g.flash;
    const crouch = pose(g);
    g.group.position.set(g.at.x, g.at.y - TALL * 0.72 * (1 - Math.cos(crouch * 0.8)) + 0.03 * Math.abs(Math.cos(g.walk)) * Math.min(1, g.speed), g.at.z);
    if (g.jolt > 0.5) { g.group.position.x += rand(-0.05, 0.05); g.group.position.z += rand(-0.05, 0.05); }
    g.group.rotation.set(g.state === "dying" ? Math.min(1, g.t / 0.7) ** 2 * 0.35 : 0, g.yaw, 0);
    g.group.updateMatrixWorld(true);
    if (g.state === "dying") {
      // The weapon falls by itself.
      if (!g.fallen) {
        g.fallV += 9.8 * dt; g.dropped.y -= g.fallV * dt; w.set(Math.sin(g.yaw), 0, Math.cos(g.yaw)); q.setFromUnitVectors(Yup, w); g.weapon.quaternion.rotateTowards(q, dt * 3); g.weapon.position.copy(g.dropped);
        const ground = net.height(g.dropped.x, g.dropped.z) + 0.07; if (g.dropped.y <= ground) { g.fallen = true; g.weapon.position.y = ground; g.weapon.quaternion.copy(q); spray(g.weapon.position, 30, 0.3, 4, 2); sound("clank", g.weapon.position); }
      }
      g.glow.value = Math.max(0, 1 - g.t / DYING) * (Math.random() < 0.3 ? 0.2 : 1);
    } else {
      wield(g, dt);
      // The weapon flickers like a failing sign, and flares as the blow is gathered.
      g.glow.value = appear * (0.75 + g.flare * (1 + 0.5 * Math.sin(clock * 55))) * (Math.random() < 0.06 ? 0.25 : 1);
    }
    g.target.at.set(g.at.x, g.at.y + 1.35, g.at.z);
  };

  function clear() { for (const g of list) remove(g); for (const m of images) { m.live = false; m.group.visible = false; } want = 0; }
  (globalThis as any).NEON_BRUTES = {
    list: () => list.filter(g => g.busy), spawn: (x: number, z: number) => spawn(x, z), clear, resume: () => { want = 1; }, tally,
    /** For testing: the first brute that can, begins its blow now (`sweep`: which kind). */
    strikeNow: (sweep?: boolean) => { const g = list.find(g => g.busy && g.state !== "dying" && g.state !== "swing" && g.state !== "bound"); if (!g) return false; g.yaw = Math.atan2(camera.position.x - g.at.x, camera.position.z - g.at.z); windup(g); if (sweep !== undefined) g.sweep = sweep; return true; },
  };

  // For the first pictures everything stands before the eye, too small to see, so that its shaders are made before the first brute.
  let warm = 24;
  const warming = () => {
    camera.getWorldDirection(w); a.copy(camera.position).addScaledVector(w, 3);
    for (const g of list) if (!g.busy) { g.group.position.copy(a); g.weapon.position.copy(a); g.group.visible = g.weapon.visible = g.trail.visible = warm > 1; }
    for (const m of images) if (!m.live) { thaw(m.group, true); m.group.position.copy(a); m.group.updateMatrixWorld(true); thaw(m.group, false); m.group.visible = warm > 1; }
    for (const r of rings) if (r.age >= 1) { r.mesh.position.copy(a); r.mesh.scale.setScalar(1e-4); r.mesh.visible = warm > 1; }
    warm--;
  };

  return {
    /** The sparks, rings, afterimages and smears; the brutes themselves stay. */
    clear() {
      for (const m of images) { m.live = false; m.group.visible = false; }
      for (let i = 0; i < SPARKS; i++) { sparks[i].life = 0; sparkMesh.setMatrixAt(i, none); } sparkMesh.instanceMatrix.needsUpdate = true;
      for (const r of rings) { r.age = 1; r.level.value = 0; r.mesh.visible = false; }
      for (const g of list) { g.born.fill(-9); if (g.busy) drawTrail(g); }
    },
    update(dt: number, _game: Game) {
      if (warm > 0) warming();
      if (dt <= 0) return;
      clock += dt;
      for (const m of images) {
        if (!m.live) continue;
        m.age += dt; const k = m.age / IMAGE_LIFE; if (k >= 1) { m.live = false; m.group.visible = false; continue; }
        m.look.age = k; m.look.fade = 0.8 * (1 - k) * (Math.random() < 0.2 ? 0.25 : 1);
      }
      // One about, sometimes two.
      if (clock > retarget && want > 0) { retarget = clock + rand(20, 35); want = Math.random() < 0.45 ? 2 : 1; }
      if (clock >= respawnAt && alive() < want) { const s = spot(); if (s) spawn(s[0], s[1]); respawnAt = clock + rand(3, 6); }
      for (const g of list) if (g.busy) { update1(g, dt); if (g.busy) drawTrail(g); }
      for (const r of rings) {
        if (r.age >= 1 || !r.mesh.visible) continue;
        r.age += dt / 0.4; if (r.age >= 1) { r.mesh.visible = false; continue; }
        r.mesh.scale.setScalar(0.2 + r.size * (1 - (1 - r.age) ** 3)); r.level.value = (1 - r.age) ** 2;
      }
      updateSparks(dt);
    },
  };
}
