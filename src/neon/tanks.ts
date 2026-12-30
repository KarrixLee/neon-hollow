// The Shutter Hulk: a slow, heavy walking mass of the city's metal (rolled shop shutters, vending-machine panels, sign
// plates, cable bundles), held together by a spirit core that burns through the gaps. The tank, made to be cut: its armour
// plates come off under the blade, a full three-cut combo breaks its guard (it kneels, the core bare), and shots mostly
// glance off it while it is armoured. It slams (a ring runs out along the street), charges behind its plates, and walks up
// behind them when shot at from afar. One at a time. Built here from boxes; everything is made at the start and reused.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { abs, atan, attribute, cameraPosition, dot, exp, float, fract, length, max, mix, mx_noise_float, normalWorld, normalize, positionLocal, positionWorld, pow, smoothstep, step, time, uniform, uv, vec2, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { rand } from "./effects.ts";
import { FX, KNOCK, SPELL, TARGETS, hit, hurt, impact, quake, type Target } from "./fx.ts";
import { ARENA } from "./arena.ts";
import { swordClank } from "./sound.ts";
import { SWORD_FEEL, SWORD_HIT } from "./sword.ts";
import type { Game, System } from "./game.ts";

type N = any;

/** The Hulk's numbers (F2, "Shutter Hulk"). Health is the core's; damage is of that. Metres, seconds. */
export const TANK = {
  /** Its core's health; with this many plates left or fewer it counts as bare, and shots work on it. */
  hp: 130, bare: 3,
  speed: 1.15, turn: 2.4, /** How far from its front a spell still counts as on it. */ reach: 1.2, /** It and the player stand at least this far apart. */ near: 2.5,
  /** Seconds before the first comes, and from one's end to the next. */ first: 35, again: 60,
  /** A cut on bare metal; a cut while armoured is this share of it; the third cut counts this many times. */ melee: 9, armored: 0.45, third: 2,
  /** How many times the damage while its guard is broken. */ exposed: 3,
  /** A shot (a tap to a full charge scales it) and the blade's waves: while armoured, and once it is open. */ shotArmored: 1.5, shot: 13, blastArmored: 5, blast: 18,
  /** Cuts 1, 2, 3 must follow one another within this; how long it kneels, and takes to get up. */ window: 2.6, kneel: 1.5, rise: 0.6,
  /** The world's stop on a cut, as a share of the blade's own; how far a blow rocks it. */ stop: 1.35, rock: 1,
  slam: { range: 4.4, windup: 1.35, down: 0.18, recover: 1.3, ahead: 2.2, radius: 2.4, wave: 10, waveSpeed: 12, damage: 0.8, knock: 13, hop: 2.6, jump: 0.3, cooldown: 3.5 },
  charge: { from: 5, to: 14, windup: 0.9, speed: 11, length: 11, width: 1.6, damage: 0.7, knock: 15, hop: 2.4, recover: 1.2, cooldown: 7 },
  guard: { from: 9, until: 5.5, speed: 1.6, block: 0.35, after: 2.5 },
};

/** Pelvis height; thigh and shin; upper arm. */ const HIP = 1.38, LEG = 0.66, UPPER = 0.66;
const APPEAR = 1.5, DYING = 0.75, SPARKS = 700, DEBRIS_LIFE = 6;

// The pose: the torso's lean and twist, a crouch, each arm (shoulder forward and out, elbow), the head, and a kneel.
const LEAN = 0, TWIST = 1, CROUCH = 2, ASX = 3, ASZ = 4, AE = 5, BSX = 6, BSZ = 7, BE = 8, HEAD = 9, KNEEL = 10, PARTS = 11;
const pose = (lean: number, twist: number, crouch: number, sx: number, sz: number, e: number, head: number, kneel = 0) => Float32Array.of(lean, twist, crouch, sx, sz, e, sx, sz, e, head, kneel);
const STAND = pose(0.14, 0, 0.18, -0.05, 0.14, -0.4, 0.05), SLAM_UP = pose(-0.3, 0, 0.05, -2.85, 0.12, -0.35, -0.25), SLAM_DOWN = pose(0.75, 0, 0.75, -1.55, 0.06, -0.1, 0.1);
const GUARD = pose(0.1, 0, 0.25, -0.78, -0.52, 0.55, 0.12), CHARGE = pose(0.55, 0, 0.6, -1.25, -0.5, 0.75, -0.3), KNEEL_DOWN = pose(0.42, 0.12, 0, -0.35, 0.55, -0.25, 0.45, 1), DEATH = pose(-0.4, 0, 0.2, -0.3, 1.0, -0.6, -0.5);

type State = "appear" | "walk" | "slamUp" | "slamDown" | "recover" | "chargeWind" | "charge" | "guard" | "broken" | "rise" | "dying";
/** A part of it: at home on a joint, or loose and flying. */
type Piece = {
  mesh: THREE.Mesh; home: THREE.Object3D; at: THREE.Vector3; turn: THREE.Quaternion; armor: boolean; /** Which goes first. */ order: number;
  loose: boolean; /** Seconds it still hangs, cracked, before it flies. */ hold: number; v: THREE.Vector3; spin: THREE.Vector3; age: number; rest: number; off: THREE.Vector3;
  look: { crack: number; bend: number }; wob: number;
};
type Spark = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; w: number; fall: number; hot: number };
type Wave = { ring: THREE.Mesh; wall: THREE.Mesh; level: { value: number }; at: THREE.Vector3; r: number; on: boolean; met: boolean };

export async function tanks(town: Town): Promise<System> {
  const { scene, net, city, camera } = town;
  const floorAt = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  let clock = 0;
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const a = V(), b = V(), c = V(), w = V(), d = V(), q = new THREE.Quaternion(), Y = V(0, 1, 0);

  // ---- Materials, all made now.
  /** Where the core is, how brightly it burns, and the whole body's flash as a blow lands. */
  const coreAt = uniform(V(0, -100, 0)), coreHeat = uniform(1), flash = uniform(0);
  const own = (k: keyof Piece["look"]) => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.look as Piece["look"] | undefined)?.[k] ?? 0) as N;
  const crack = own("crack"), bend = own("bend");
  // Painted steel, wet: lit by the night from above, by the city's neon on its edges, and by its own core from within.
  const steel = new THREE.MeshBasicNodeMaterial({ fog: false });
  {
    const tint: N = attribute("color", "vec3"), lit: N = attribute("lit", "float"), n: N = normalWorld, p: N = positionLocal;
    const view: N = normalize((cameraPosition as N).sub(positionWorld)), facing: N = abs(dot(n, view)), rim: N = pow(float(1).sub(facing).clamp(0, 1), 3);
    const sky: N = n.y.mul(0.5).add(0.5), side: N = max(dot(n, normalize(vec3(0.6, 0.35, 0.7))), 0), other: N = max(dot(n, normalize(vec3(-0.7, 0.2, -0.5))), 0);
    const grime: N = mx_noise_float(p.mul(5.3)).mul(0.35).add(mx_noise_float(p.mul(21)).mul(0.25)).add(0.85);
    const drops: N = pow(mx_noise_float(vec3(p.x.mul(38), p.y.mul(9).add((time as N).mul(2.6)), p.z.mul(38))).clamp(0, 1), 3);
    const neon: N = mix(vec3(1.0, 0.08, 0.55), vec3(0.06, 0.65, 1.0), smoothstep(-0.5, 0.5, n.x.add(n.z.mul(0.4))));
    const paint: N = tint.mul(sky.mul(0.1).add(side.mul(0.12)).add(0.025)).mul(grime).add(vec3(0.012, 0.002, 0.018).mul(other)).add(neon.mul(rim).mul(0.09)).add(vec3(0.5, 0.65, 0.8).mul(drops.mul(facing.oneMinus().add(0.15))).mul(0.05));
    const to: N = (coreAt as N).sub(positionWorld), far: N = length(to), inner: N = max(dot(n, to.div(far.add(0.001))), 0).mul(exp(far.mul(far).mul(-2.1)));
    const flick: N = mx_noise_float(vec2((time as N).mul(7), 3.1)).mul(0.25).add(1);
    const glow: N = vec3(1.7, 0.36, 0.025).mul(inner).mul(coreHeat as N).mul(flick);
    // Cracks: thin burning lines where a plate is about to go.
    const seam: N = float(1).sub(smoothstep(0.015, 0.075, abs(mx_noise_float(p.mul(4.2))))).mul(crack);
    steel.colorNode = paint.add(glow).add(tint.mul(lit).mul(0.7)).add(vec3(2.4, 0.75, 0.1).mul(seam)).add(vec3(0.9, 0.5, 0.28).mul(flash as N).mul(rim.add(0.08)));
    // A blow dents a plate inwards at its middle.
    steel.positionNode = p.sub(vec3(0, 0, bend.mul(exp(p.x.mul(p.x).add(p.y.mul(p.y)).mul(-6)))));
  }
  const level = uniform(1).onObjectUpdate(({ object }: any) => object?.userData?.level?.value ?? 0) as N;
  const additive = () => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const facingNode = () => abs(dot(normalWorld as N, normalize((cameraPosition as N).sub(positionWorld)))) as N;
  // The core: molten, seething.
  const coreMat = new THREE.MeshBasicNodeMaterial({ fog: false });
  {
    const p: N = positionLocal, t: N = time, n1: N = mx_noise_float(p.mul(7).add(vec3(0, t.mul(-1.7), t.mul(0.6)))), n2: N = mx_noise_float(p.mul(15).sub(vec3(t.mul(1.2), t.mul(2.3), 0)));
    const hot: N = smoothstep(-0.15, 0.6, n1.add(n2.mul(0.5)));
    coreMat.colorNode = mix(vec3(0.75, 0.07, 0.002), vec3(3, 1.35, 0.28), hot).mul(level);
  }
  const haloMat = additive(); haloMat.colorNode = vec3(1, 0.22, 0.015); haloMat.opacityNode = (pow(facingNode().clamp(0, 1), 3) as N).mul(level).mul(mx_noise_float(vec2((time as N).mul(5), 1.7)).mul(0.2).add(0.9));
  const eyeMat = new THREE.MeshBasicNodeMaterial({ fog: false }); eyeMat.colorNode = vec3(6, 2.4, 0.4).mul(level);
  const sparkMat = additive(); sparkMat.colorNode = vec3(1, 1, 1);
  // The ground's warning: a ring of the danger's edge, a disc that fills as the blow comes.
  const fill = uniform(0), warnAt = uniform(0);
  const discMat = additive(), stripMat = additive();
  {
    const p: N = positionLocal, r: N = length(vec2(p.x, p.z)), t: N = time, ang: N = atan(p.z, p.x);
    const edge: N = float(1).sub(smoothstep(0.015, 0.05, abs(r.sub(0.955)))), ticks: N = step(0.5, fract(ang.mul(5.093).add(t.mul(0.9)))).mul(float(1).sub(smoothstep(0.02, 0.05, abs(r.sub(0.85)))));
    const inside: N = step(r, fill as N).mul(pow(r.div(max(fill as N, 0.001)).clamp(0, 1), 3).mul(0.6).add(0.08)), lip: N = float(1).sub(smoothstep(0.0, 0.035, abs(r.sub(fill as N))));
    discMat.colorNode = mix(vec3(2.2, 0.36, 0.02), vec3(3.4, 1.5, 0.25), lip);
    discMat.opacityNode = edge.add(ticks.mul(0.6)).add(inside.mul(0.7)).add(lip.mul(0.8)).mul(step(r, 1)).mul(warnAt as N).mul(0.75).clamp(0, 1);
    const u: N = uv(), x: N = abs(u.x.sub(0.5)).mul(2), along: N = u.y.oneMinus(), chevron: N = step(0.55, fract(along.mul(9).add(x.mul(0.9)).sub(t.mul(3.5))));
    const sides: N = smoothstep(0.86, 0.97, x);
    stripMat.colorNode = vec3(2.2, 0.36, 0.02);
    stripMat.opacityNode = sides.mul(0.8).add(chevron.mul(x.oneMinus()).mul(0.45)).add(step(along, fill as N).mul(0.22)).mul(along.mul(12).clamp(0, 1)).mul(along.oneMinus().mul(10).clamp(0, 1)).mul(warnAt as N).clamp(0, 1);
  }
  const waveRing = additive(), waveWall = additive();
  waveRing.colorNode = vec3(2.8, 0.95, 0.1); waveRing.opacityNode = level.mul(smoothstep(0.72, 0.99, length(vec2(positionLocal.x, positionLocal.z))));
  { const h: N = positionLocal.y, ang: N = atan(positionLocal.z, positionLocal.x), torn: N = mx_noise_float(vec2(ang.mul(9), (time as N).mul(9).sub(h.mul(3)))).mul(0.6).add(0.75);
    waveWall.colorNode = mix(vec3(2.6, 0.7, 0.04), vec3(1.2, 1.5, 2), h.clamp(0, 1)); waveWall.opacityNode = level.mul(pow(h.oneMinus().clamp(0, 1), 2)).mul(torn).clamp(0, 1); }

  /** A mesh drawn plain: three's meshlet pipeline would cut each new one into clusters on the spot. */
  const plain = (m: THREE.Mesh, order = 0) => { m.onBeforeRender = () => {}; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; m.renderOrder = order; return m; };

  // ---- Geometry: boxes and rods, each painted.
  type Part = THREE.BufferGeometry;
  const paintOn = (g: THREE.BufferGeometry, colour: number[], lit = 0): Part => {
    const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); n.clearGroups();
    const count = n.attributes.position.count, col = new Float32Array(count * 3), l = new Float32Array(count).fill(lit);
    for (let i = 0; i < count; i++) col.set(colour, i * 3);
    n.setAttribute("color", new THREE.BufferAttribute(col, 3)); n.setAttribute("lit", new THREE.BufferAttribute(l, 1)); return n;
  };
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, colour: number[], lit = 0, roll = 0, cuts = 1) => {
    const g = new THREE.BoxGeometry(sx, sy, sz, cuts, cuts, 1); if (roll) g.rotateZ(roll); g.translate(x, y, z); return paintOn(g, colour, lit);
  };
  const rod = (from: THREE.Vector3, to: THREE.Vector3, r: number, colour: number[], lit = 0, sides = 6) => {
    const dir = to.clone().sub(from), l = dir.length(), g = new THREE.CylinderGeometry(r, r, l, sides, 1, false);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize())); g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2); return paintOn(g, colour, lit);
  };
  const STEEL = [0.19, 0.2, 0.23], DARK = [0.07, 0.07, 0.085], RUST = [0.3, 0.13, 0.05], RED = [0.55, 0.03, 0.04], BLUE = [0.04, 0.16, 0.5], WHITE = [0.6, 0.62, 0.66], YELLOW = [0.75, 0.48, 0.02], CABLE = [0.025, 0.025, 0.03];
  const merged = (parts: Part[]) => mergeGeometries(parts)!;
  /** A rolled-down shop shutter: a backing sheet and its slats, a yellow-and-black strip or a tag at the foot. Faces +z. */
  const shutter = (wide: number, tall: number, colour: number[], strip = false) => {
    const parts = [box(wide, tall, 0.05, 0, 0, 0, colour, 0, 0, 8)], slats = Math.round(tall / 0.11);
    for (let i = 0; i < slats; i++) parts.push(box(wide * 0.98, tall / slats * 0.55, 0.035, 0, -tall / 2 + (i + 0.5) * tall / slats, 0.035, colour.map(v => v * (i % 3 === 1 ? 0.75 : 1.15)), 0, 0, 6));
    for (const s of [-1, 1]) parts.push(box(0.06, tall * 1.04, 0.11, s * wide / 2, 0, 0.01, DARK));
    parts.push(box(wide * 1.04, 0.09, 0.11, 0, tall / 2, 0.01, DARK));
    if (strip) for (let i = 0; i < 7; i++) parts.push(box(wide / 9, 0.11, 0.02, (i - 3) * wide / 7.4, -tall / 2 + 0.1, 0.075, i % 2 ? DARK : YELLOW, 0, -0.6));
    return merged(parts);
  };
  /** A vending machine's front: a lit window of cans, buttons, a coin slot. Faces +z. */
  const vending = (wide: number, tall: number, colour: number[]) => {
    const parts = [box(wide, tall, 0.14, 0, 0, 0, colour, 0, 0, 6), box(wide * 0.8, tall * 0.42, 0.02, 0, tall * 0.18, 0.075, WHITE, 0.35, 0, 4)];
    const cans = [RED, BLUE, YELLOW, [0.05, 0.4, 0.2]];
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { const x = (i - 1.5) * wide * 0.18, y = tall * (0.27 - r * 0.19); parts.push(box(wide * 0.09, tall * 0.11, 0.03, x, y, 0.095, cans[(i + r * 2) % 4], 0.12), box(wide * 0.09, 0.02, 0.03, x, y - tall * 0.085, 0.095, [0.1, 0.8, 1], 0.6)); }
    parts.push(box(wide * 0.5, tall * 0.12, 0.05, -wide * 0.1, -tall * 0.3, 0.07, DARK), box(0.07, 0.16, 0.04, wide * 0.32, -tall * 0.18, 0.08, STEEL));
    return merged(parts);
  };
  /** A street sign: a plate with a lit frame and strokes of letters that are no words. Faces +z. */
  const sign = (wide: number, tall: number, colour: number[], ink: number[]) => {
    const parts = [box(wide, tall, 0.06, 0, 0, 0, colour, 0, 0, 6)];
    for (const s of [-1, 1]) parts.push(box(wide * 0.92, 0.025, 0.02, 0, s * tall * 0.42, 0.04, ink, 0.55), box(0.025, tall * 0.84, 0.02, s * wide * 0.46, 0, 0.04, ink, 0.55));
    const cell = wide * 0.24;
    for (let k = 0; k < 3; k++) for (let i = 0; i < 5; i++) { const flat = i % 2 === 0; parts.push(box(flat ? cell * rand(0.5, 0.85) : 0.028, flat ? 0.028 : tall * rand(0.2, 0.45), 0.02, (k - 1) * cell * 1.15 + (flat ? 0 : rand(-0.35, 0.35) * cell), flat ? (i / 4 - 0.5) * tall * 0.55 : rand(-0.12, 0.12) * tall, 0.042, ink, 0.45)); }
    return merged(parts);
  };
  /** A bundle of cables from `from` to `to`, sagging. */
  const cables = (from: THREE.Vector3, to: THREE.Vector3, n: number, sag: number) => Array.from({ length: n }, (_, k) => {
    const mid = from.clone().lerp(to, 0.5).add(V(rand(-0.12, 0.12), -sag * rand(0.6, 1.3), rand(-0.1, 0.1))), off = V(rand(-0.07, 0.07), rand(-0.07, 0.07), rand(-0.07, 0.07));
    const curve = new THREE.CatmullRomCurve3([from.clone().add(off), mid, to.clone().add(off)]);
    return paintOn(new THREE.TubeGeometry(curve, 8, 0.022 + 0.012 * (k % 2), 4, false), k % 4 === 3 ? RUST : CABLE);
  });

  // ---- The body: joints, and pieces on them.
  const joint = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const root = new THREE.Group(), pelvis = joint(root, 0, HIP, 0), torso = joint(pelvis, 0, 0.12, 0), headAt = joint(torso, 0, 1.6, 0.18);
  const legs = [1, -1].map(s => { const thigh = joint(pelvis, s * 0.45, 0, 0), knee = joint(thigh, 0, -LEG, 0); return { s, thigh, knee }; });
  const arms = [1, -1].map(s => { const shoulder = joint(torso, s * 0.98, 1.2, 0), elbow = joint(shoulder, 0, -UPPER, 0); return { s, shoulder, elbow }; });
  const pieces: Piece[] = [];
  const piece = (home: THREE.Object3D, geo: THREE.BufferGeometry, x: number, y: number, z: number, armor = false, order = 0, ry = 0, rx = 0, rz = 0) => {
    const mesh = plain(new THREE.Mesh(geo, steel)) as THREE.Mesh, look = { crack: 0, bend: 0 }; mesh.userData.look = look; mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); home.add(mesh);
    const p: Piece = { mesh, home, at: mesh.position.clone(), turn: mesh.quaternion.clone(), armor, order, loose: false, hold: 0, v: V(), spin: V(), age: 0, rest: 0, off: V(), look, wob: 0 };
    pieces.push(p); return p;
  };
  // The hips: a junction box and its cables up into the chest, which is a cage open enough for the core to show.
  piece(pelvis, merged([box(1.0, 0.36, 0.6, 0, 0, 0, DARK), box(0.5, 0.2, 0.66, 0, 0.02, 0, RUST), box(1.14, 0.12, 0.3, 0, -0.04, 0, STEEL), ...cables(V(-0.35, 0.1, 0.2), V(-0.2, 0.75, 0.15), 3, 0.05), ...cables(V(0.35, 0.1, 0.2), V(0.24, 0.75, 0.1), 3, 0.05)]), 0, 0, 0);
  {
    const cage: Part[] = [box(0.16, 1.15, 0.2, 0, 0.78, -0.34, DARK), box(1.55, 0.2, 0.5, 0, 1.33, -0.08, DARK), box(1.05, 0.16, 0.46, 0, 0.24, -0.06, DARK)];
    for (const s of [-1, 1]) {
      cage.push(rod(V(s * 0.68, 1.3, -0.1), V(s * 0.5, 0.24, -0.02), 0.085, STEEL), rod(V(s * 0.66, 1.28, 0.28), V(s * 0.46, 0.28, 0.3), 0.045, RUST), rod(V(s * 0.6, 1.33, -0.3), V(s * 0.1, 0.3, -0.36), 0.05, STEEL));
      for (let i = 0; i < 3; i++) cage.push(rod(V(s * (0.63 - i * 0.05), 1.05 - i * 0.3, 0.2), V(s * 0.3, 0.98 - i * 0.3, 0.38), 0.033, DARK), rod(V(s * (0.63 - i * 0.05), 1.05 - i * 0.3, -0.25), V(s * (0.63 - i * 0.05), 1.05 - i * 0.3, 0.2), 0.033, DARK));
      cage.push(...cables(V(s * 0.3, 1.45, -0.3), V(s * 0.85, 1.2, -0.05), 4, 0.25), ...cables(V(s * 0.45, 1.3, -0.42), V(s * 0.15, 0.2, -0.4), 3, 0.18));
    }
    piece(torso, merged(cage), 0, 0, 0);
  }
  piece(headAt, merged([box(0.6, 0.36, 0.42, 0, 0, 0, DARK), box(0.66, 0.08, 0.48, 0, 0.2, 0, RUST), box(0.66, 0.06, 0.48, 0, -0.19, 0, STEEL), rod(V(0.22, 0.2, -0.1), V(0.34, 0.55, -0.18), 0.02, STEEL), rod(V(-0.18, 0.2, -0.1), V(-0.22, 0.4, -0.12), 0.02, RUST), box(0.08, 0.3, 0.1, -0.34, 0, 0, STEEL), box(0.08, 0.3, 0.1, 0.34, 0, 0, STEEL)]), 0, 0, 0);
  for (const g of arms) {
    piece(g.shoulder, merged([rod(V(0, 0.02, 0), V(0, -UPPER, 0), 0.17, DARK, 0, 8), box(0.4, 0.34, 0.4, 0, 0, 0, STEEL), rod(V(0.12, -0.05, 0.12), V(0.1, -UPPER, 0.14), 0.05, RUST), ...cables(V(-g.s * 0.1, 0.05, -0.18), V(0, -UPPER, -0.16), 3, 0)]), 0, 0, 0);
    piece(g.elbow, merged([box(0.34, 0.66, 0.34, 0, -0.34, 0, DARK), box(0.4, 0.1, 0.4, 0, -0.08, 0, RUST), box(0.56, 0.42, 0.52, 0, -0.86, 0.02, STEEL), box(0.6, 0.12, 0.56, 0, -0.92, 0.02, DARK), ...[-0.18, 0, 0.18].map(x => box(0.13, 0.16, 0.1, x, -0.95, 0.31, RUST))]), 0, 0, 0);
  }
  for (const g of legs) {
    piece(g.thigh, merged([rod(V(0, 0.05, 0), V(0, -LEG, 0), 0.19, DARK, 0, 8), box(0.34, 0.4, 0.42, g.s * 0.04, -0.3, -0.02, STEEL), ...cables(V(-g.s * 0.14, 0, -0.16), V(0, -LEG, -0.18), 2, 0)]), 0, 0, 0);
    piece(g.knee, merged([box(0.38, 0.62, 0.4, 0, -0.3, -0.02, STEEL), box(0.44, 0.08, 0.46, 0, -0.38, -0.02, DARK), box(0.56, 0.2, 0.78, 0, -0.62, 0.1, DARK), box(0.6, 0.07, 0.82, 0, -0.69, 0.1, RUST), rod(V(0, 0, -0.24), V(0, -0.55, -0.22), 0.045, RUST)]), 0, 0, 0);
  }
  // The armour, in the order it tends to go.
  const shieldA = piece(arms[0].elbow, shutter(0.9, 1.36, STEEL, true), arms[0].s * 0.03, -0.46, 0.34, true, 0);
  const shieldB = piece(arms[1].elbow, shutter(0.9, 1.36, [0.09, 0.19, 0.23], true), arms[1].s * 0.03, -0.46, 0.34, true, 1);
  piece(torso, sign(1.0, 0.44, [0.03, 0.09, 0.4], WHITE), 0, 0.24, 0.5, true, 2, 0, 0.1);
  piece(torso, vending(0.74, 0.66, RED), 0.98, 1.46, 0.03, true, 3, 0.15, -0.25, -0.3);
  piece(torso, sign(0.78, 0.6, YELLOW, DARK), -0.98, 1.48, 0.05, true, 4, -0.15, -0.3, 0.32);
  const chest = piece(torso, merged([-1, 1].map(s => shutter(0.52, 0.88, [0.17, 0.17, 0.2]).translate(s * 0.31, 0, 0))), 0, 0.93, 0.5, true, 5); // Split down the middle: the core burns through.
  for (const g of legs) piece(g.knee, sign(0.46, 0.56, g.s > 0 ? [0.5, 0.05, 0.05] : [0.55, 0.56, 0.6], g.s > 0 ? WHITE : RED), 0, -0.14, 0.27, true, g.s > 0 ? 6 : 7);
  piece(torso, vending(1.25, 1.0, BLUE), 0, 0.82, -0.56, true, 8, Math.PI);
  const ARMOR = pieces.filter(p => p.armor).length;

  // The core, its halo, the head's eye and the joints' embers: these do not come off.
  const coreLevel = { value: 1 }, haloLevel = { value: 1 }, eyeLevel = { value: 1 };
  const lamp = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, lv: { value: number }, order: number) => { const x = plain(new THREE.Mesh(geo, m), order); x.userData.level = lv; parent.add(x); return x; };
  const core = lamp(torso, new THREE.IcosahedronGeometry(0.31, 3), coreMat, coreLevel, 0); core.position.set(0, 0.8, 0.04);
  const halo = lamp(torso, new THREE.SphereGeometry(0.43, 20, 14), haloMat, haloLevel, 12); halo.position.copy(core.position);
  const eyeGeo = new THREE.BoxGeometry(0.34, 0.05, 0.02), jointGeo = new THREE.IcosahedronGeometry(0.11, 1);
  const eye_ = lamp(headAt, eyeGeo, eyeMat, eyeLevel, 0); eye_.position.set(0, 0.02, 0.22);
  const embers = [...arms.map(g => lamp(g.elbow, jointGeo, coreMat, coreLevel, 0)), ...legs.map(g => lamp(g.knee, jointGeo, coreMat, coreLevel, 0))];
  const lamps = [core, halo, eye_, ...embers];
  const flareLevel = { value: 0 }, flare = lamp(scene, new THREE.SphereGeometry(1, 24, 16), haloMat, flareLevel, 14); flare.visible = false;
  root.rotation.order = "YXZ"; root.visible = false; scene.add(root);

  // ---- The ground's warnings, the waves and the sparks.
  const disc = plain(new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), discMat), 11);
  const strip = plain(new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), stripMat), 11);
  disc.visible = strip.visible = false; disc.frustumCulled = strip.frustumCulled = false; scene.add(disc, strip);
  const ringGeo = new THREE.RingGeometry(0.7, 1, 72, 1).rotateX(-Math.PI / 2), wallGeo = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true).translate(0, 0.5, 0);
  const waves: Wave[] = Array.from({ length: 2 }, () => {
    const lv = { value: 0 }, ring = plain(new THREE.Mesh(ringGeo, waveRing), 12), wall = plain(new THREE.Mesh(wallGeo, waveWall), 12);
    ring.userData.level = wall.userData.level = lv; ring.frustumCulled = wall.frustumCulled = false; ring.visible = wall.visible = false; scene.add(ring, wall);
    return { ring, wall, level: lv, at: V(), r: 0, on: false, met: false };
  });
  const sparkMesh = plain(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sparkMat, SPARKS), 13) as THREE.InstancedMesh; sparkMesh.frustumCulled = false; scene.add(sparkMesh);
  const sparks: Spark[] = Array.from({ length: SPARKS }, () => ({ p: V(), v: V(), age: 1, life: 0, w: 0, fall: 0, hot: 0 }));
  const M = new THREE.Matrix4(), BX = V(), BY = V(), BZ = V(), none = new THREE.Matrix4().makeScale(0, 0, 0), colour = new THREE.Color();
  for (let i = 0; i < SPARKS; i++) { sparkMesh.setMatrixAt(i, none); sparkMesh.setColorAt(i, colour.setRGB(0, 0, 0)); }
  let nextSpark = 0, liveSparks = 0;
  /** `n` sparks from about `at`, flying at up to `speed`, `up` more upwards, leaning along `lean`; embers are slow and long-lived. */
  const spray = (at: THREE.Vector3, n: number, spread: number, speed: number, up: number, ember = false, lean?: THREE.Vector3) => {
    for (let i = 0; i < n; i++) {
      const s = sparks[nextSpark]; nextSpark = (nextSpark + 1) % SPARKS;
      s.p.set(at.x + rand(-spread, spread), at.y + rand(-spread, spread), at.z + rand(-spread, spread)); s.v.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize(); if (lean) s.v.add(lean); s.v.multiplyScalar(speed * rand(0.3, 1)); s.v.y += up;
      s.age = 0; s.life = ember ? rand(0.7, 1.9) : rand(0.2, 0.6); s.w = ember ? rand(0.018, 0.045) : rand(0.009, 0.022); s.fall = ember ? rand(-0.5, 2.5) : 11; s.hot = Math.random();
    }
    liveSparks = 2;
  };
  const updateSparks = (dt: number) => {
    if (liveSparks <= 0) return;
    liveSparks -= dt;
    for (let i = 0; i < SPARKS; i++) {
      const s = sparks[i]; if (s.age >= s.life) continue;
      s.age += dt; if (s.age >= s.life) { sparkMesh.setMatrixAt(i, none); continue; }
      s.v.multiplyScalar(Math.exp(-dt * 1.4)); s.v.y -= s.fall * dt; s.p.addScaledVector(s.v, dt);
      const ground = net.height(s.p.x, s.p.z) + 0.02; if (s.p.y < ground) { s.p.y = ground; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; }
      const k = 1 - s.age / s.life, speed = s.v.length();
      BZ.subVectors(camera.position, s.p).normalize(); BX.copy(s.v).multiplyScalar(1 / (speed || 1)); BY.crossVectors(BZ, BX).normalize();
      const long = Math.min(0.45, speed * 0.04) + s.w;
      M.makeBasis(BX.multiplyScalar(long), BY.multiplyScalar(s.w), BZ); M.setPosition(s.p); sparkMesh.setMatrixAt(i, M);
      const on = Math.min(1, k * 2);
      sparkMesh.setColorAt(i, colour.setRGB((2.4 + s.hot * 1.6) * on, (0.6 + s.hot * s.hot * 2.2 * k) * on, (0.05 + (s.hot > 0.8 ? 2 * k : 0)) * on));
    }
    sparkMesh.instanceMatrix.needsUpdate = true; sparkMesh.instanceColor!.needsUpdate = true;
  };

  // ---- Sounds, made on the spot.
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  type Kind = "appear" | "step" | "wind" | "slam" | "rev" | "scrape" | "glance" | "plate" | "break" | "die" | "fall";
  const sound = (kind: Kind, at: THREE.Vector3) => {
    if (!(globalThis as any).ThreeRT && !navigator.userActivation?.hasBeenActive) return;
    if (!audio) { audio = new AudioContext(); hiss = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    void audio.resume();
    const au = audio, now = au.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 11);
    c.copy(at).applyMatrix4(camera.matrixWorldInverse);
    const out = au.createStereoPanner(); out.pan.value = Math.max(-0.8, Math.min(0.8, c.x / (Math.hypot(c.x, c.z) || 1))); out.connect(au.destination);
    const voice = (type: OscillatorType | "noise", f0: number, f1: number, len: number, vol: number, rise = 0.01, delay = 0, filter: BiquadFilterType = "lowpass") => {
      const start = now + delay, gain = au.createGain(), f = au.createBiquadFilter(); gain.connect(out); f.connect(gain); f.type = filter; f.Q.value = filter === "bandpass" ? 1.8 : 0.7;
      gain.gain.setValueAtTime(0.001, start); gain.gain.exponentialRampToValueAtTime(Math.max(0.002, vol * near), start + rise); gain.gain.exponentialRampToValueAtTime(0.001, start + len);
      if (type === "noise") { const s = au.createBufferSource(); s.buffer = hiss; f.frequency.setValueAtTime(f0, start); f.frequency.exponentialRampToValueAtTime(f1, start + len); s.connect(f); s.start(start, Math.random()); s.stop(start + len); }
      else { const o = au.createOscillator(); o.type = type; f.frequency.value = 2600; o.frequency.setValueAtTime(f0, start); o.frequency.exponentialRampToValueAtTime(f1, start + len); o.connect(f); o.start(start); o.stop(start + len); }
    };
    if (kind === "step") { voice("sine", 70, 28, 0.35, 0.8); voice("noise", 900, 120, 0.18, 0.3); voice("triangle", 330, 300, 0.2, 0.08, 0.005, 0.03); }
    else if (kind === "appear") { voice("sawtooth", 34, 80, 1.5, 0.3, 0.9); for (let i = 0; i < 9; i++) voice("triangle", rand(300, 900), rand(280, 850), 0.2, 0.18, 0.004, 0.2 + i * 0.13); voice("sine", 90, 26, 0.6, 0.9, 0.01, APPEAR - 0.05); }
    else if (kind === "wind") { const l = TANK.slam.windup; voice("sawtooth", 45, 190, l + 0.1, 0.35, l * 0.95); voice("noise", 300, 3000, l, 0.16, l * 0.9, 0, "bandpass"); voice("square", 30, 62, l, 0.12, l * 0.6); }
    else if (kind === "slam") { voice("sine", 110, 22, 1.1, 1); voice("noise", 3000, 80, 0.8, 1, 0.004); voice("triangle", 410, 380, 0.9, 0.3, 0.004); voice("triangle", 633, 600, 0.7, 0.18, 0.004); voice("noise", 800, 5000, 0.5, 0.2, 0.05, 0.05, "bandpass"); }
    else if (kind === "rev") { const l = TANK.charge.windup; voice("sawtooth", 60, 210, l, 0.3, l * 0.9); voice("noise", 1500, 5500, l, 0.2, l * 0.8, 0, "bandpass"); }
    else if (kind === "scrape") { const l = TANK.charge.length / TANK.charge.speed; voice("noise", 5200, 2600, l, 0.55, 0.05, 0, "bandpass"); voice("sawtooth", 95, 70, l, 0.25, 0.05); voice("square", 1270, 1180, l, 0.05, 0.1); }
    else if (kind === "glance") { voice("triangle", 1900, 1750, 0.25, 0.22, 0.003); voice("triangle", 3100, 2900, 0.16, 0.1, 0.003); voice("noise", 7000, 3000, 0.07, 0.3, 0.002, 0, "highpass"); }
    else if (kind === "plate") { voice("noise", 5000, 600, 0.25, 0.6, 0.003, 0, "bandpass"); voice("triangle", 240, 190, 0.45, 0.4, 0.004); voice("triangle", 567, 520, 0.3, 0.2, 0.004); }
    else if (kind === "fall") { voice("triangle", rand(420, 700), 380, 0.22, 0.16, 0.003); voice("noise", 2500, 600, 0.09, 0.16, 0.003); }
    else if (kind === "break") { voice("sine", 160, 24, 0.9, 1); voice("noise", 6000, 200, 0.6, 0.8, 0.004); voice("sawtooth", 520, 70, 0.9, 0.3, 0.01); voice("triangle", 880, 870, 0.8, 0.2, 0.004, 0.05); }
    else { voice("sine", 120, 18, 2, 1, 0.01); voice("noise", 8000, 60, 1.8, 1, 0.005); voice("sawtooth", 300, 30, 1.4, 0.4, 0.02); for (let i = 0; i < 10; i++) voice("triangle", rand(500, 2400), rand(400, 2000), rand(0.2, 0.7), 0.14, 0.004, rand(0, 0.5)); }
  };

  // ---- Where it may stand: clear of walls, cars and street things for its width.
  const open = (x: number, z: number, wide = 0.9) => {
    if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) > ARENA.radius - 1.5) return false;
    const r = net.roofs as any;
    for (const [dx, dz] of [[0, 0], [wide, 0], [-wide, 0], [0, wide], [0, -wide]]) { const i = Math.floor((x + dx - r.x0) / r.step), j = Math.floor((z + dz - r.z0) / r.step); if (i >= 0 && j >= 0 && i < r.w && j < r.h && r.data[j * r.w + i] > 0) return false; }
    return !city.find("car.", x, z, 2.4).length && !city.find("prop.", x, z, 1).length;
  };
  const spot = (): [number, number] | undefined => {
    const eye = camera.position; camera.getWorldDirection(w); const facing = Math.atan2(w.z, w.x);
    for (let n = 0; n < 30; n++) {
      const turn = Math.random() < 0.8 ? facing + rand(-0.6, 0.6) : rand(0, Math.PI * 2), r = rand(15, 24), x = eye.x + Math.cos(turn) * r, z = eye.z + Math.sin(turn) * r;
      if (open(x, z, 1.4)) return [x, z];
    }
  };

  // ---- Its life. There is one, made now.
  const T = TANK, at = V(), from = V(), goal = V(), dirC = V(), slamAt = V();
  const now_ = STAND.slice();
  let busy = false, state: State = "walk", t = 0, yaw = 0, hp = 0, walk = 0, stride = 0, speed = 0, steer = 0, steerFor = 0, want = 1, nextAt = TANK.first;
  let chain = 0, lastCut = -9, lastShot = -9, lastGlance = -9, nextSlam = 0, nextCharge = 0, guardSince = 0, chargeGone = 0, struckPlayer = false;
  /** A blow rocks it: a spring of pitch and yaw. */ let rock = 0, rockV = 0, sway = 0, swayV = 0, slide = 0;
  const slideDir = V();
  const tally = { hits: 0, plates: 0, breaks: 0, glances: 0, kills: 0, slams: 0, charges: 0, guards: 0, landed: 0, dodged: 0 };
  const target: Target = { at: V(), reach: T.reach, alive: false, struck: () => {} };
  const become = (s: State) => { state = s; t = 0; };
  const platesLeft = () => pieces.reduce((n, p) => n + (p.armor && !p.loose ? 1 : 0), 0);
  const exposed = () => state === "broken" || state === "rise";
  const forward = (out: THREE.Vector3) => out.set(Math.sin(yaw), 0, Math.cos(yaw));

  /** Puts every piece back where it belongs. */
  const restore = () => {
    for (const p of pieces) { p.home.add(p.mesh); p.mesh.position.copy(p.at); p.mesh.quaternion.copy(p.turn); p.mesh.scale.setScalar(1); p.mesh.visible = true; p.loose = false; p.hold = 0; p.look.crack = 0; p.look.bend = 0; p.wob = 0; }
  };
  /** Lets a piece go from the body, to fly at `v`. */
  const free = (p: Piece, v: THREE.Vector3, spin: number) => {
    p.loose = true; p.hold = 0; scene.attach(p.mesh); p.v.copy(v); p.spin.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spin); p.age = 0; p.rest = 0;
  };
  /** Knocks `n` armour plates loose, those the blow can get at first. `first`: this one before any other. */
  const knock = (n: number, point: THREE.Vector3, first?: Piece) => {
    const left = pieces.filter(p => p.armor && !p.loose && p.hold <= 0); if (!left.length) return;
    const score = new Map(left.map(p => [p, p === first ? -9 : p.order * 0.28 + p.mesh.getWorldPosition(a).distanceTo(point) * 0.7 + rand(0, 0.5)]));
    left.sort((x, y) => score.get(x)! - score.get(y)!);
    for (const p of left.slice(0, n)) { p.hold = 0.07; p.look.crack = 1; tally.plates++; }
  };
  /** A plate has hung long enough: it flies, out from the core and away from the blade. */
  const fling = (p: Piece) => {
    p.mesh.getWorldPosition(a); core.getWorldPosition(b); d.subVectors(a, b); d.y *= 0.4; d.normalize();
    w.subVectors(camera.position, a).setY(0).normalize(); c.crossVectors(w, Y).multiplyScalar(d.dot(c.crossVectors(w, Y)) >= 0 ? 1 : -1);
    d.multiplyScalar(rand(2.5, 4)).addScaledVector(c, rand(2, 4)).addScaledVector(w, rand(0.3, 1.6)); d.y += rand(2.8, 4.8);
    free(p, d, 7); spray(a, 34, 0.25, 7, 1.5); spray(a, 8, 0.2, 2.5, 1, true); sound("plate", a);
  };
  const updatePieces = (dt: number) => {
    for (const p of pieces) {
      if (p.hold > 0) { p.hold -= dt; if (p.hold <= 0) fling(p); continue; }
      if (!p.loose || !p.mesh.visible) continue;
      p.age += dt; p.look.crack = Math.max(0, 1 - p.age * 0.8);
      const m = p.mesh;
      if (p.rest < 1) {
        p.v.y -= 12 * dt; m.position.addScaledVector(p.v, dt);
        const s = p.spin.length(); if (s > 0.01) m.quaternion.premultiply(q.setFromAxisAngle(a.copy(p.spin).divideScalar(s), s * dt));
        const ground = floorAt(m.position.x, m.position.z) + 0.1;
        if (m.position.y < ground) {
          m.position.y = ground;
          if (p.v.y < -2) { spray(m.position, 12, 0.15, 3.5, 1); sound("fall", m.position); }
          p.v.y *= -0.3; p.v.x *= 0.6; p.v.z *= 0.6; p.spin.multiplyScalar(0.55); if (Math.abs(p.v.y) < 0.8) p.v.y = 0;
        }
        // Lying: it settles flat on its broad side.
        if (m.position.y - ground < 0.25 && p.v.lengthSq() < 4) { b.set(0, 0, 1).applyQuaternion(m.quaternion); c.set(0, b.y >= 0 ? 1 : -1, 0); m.quaternion.premultiply(q.identity().slerp(new THREE.Quaternion().setFromUnitVectors(b, c), Math.min(1, dt * 8))); p.rest += dt * 0.8; }
      }
      const gone = (p.age - DEBRIS_LIFE) / 0.8; if (gone > 0) { m.scale.setScalar(Math.max(0.001, 1 - gone)); if (gone >= 1) m.visible = false; }
    }
  };

  const untarget = () => { const i = TARGETS.indexOf(target); if (i >= 0) TARGETS.splice(i, 1); target.alive = false; };
  const hideWarnings = () => { disc.visible = strip.visible = false; warnAt.value = 0; };
  function spawn(x: number, z: number) {
    restore(); busy = true; hp = T.hp; chain = 0; rock = rockV = sway = swayV = slide = 0; speed = walk = stride = 0;
    at.set(x, floorAt(x, z), z); yaw = Math.atan2(camera.position.x - x, camera.position.z - z); now_.set(STAND); become("appear"); nextSlam = clock + 3; nextCharge = clock + 4; lastShot = -9;
    root.visible = true; for (const l of lamps) l.visible = true; flare.visible = false; flareLevel.value = 0;
    // Its parts come to it from round about.
    for (const p of pieces) p.off.set(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().multiplyScalar(rand(1.5, 3.5));
    target.at.set(x, at.y + 1.8, z); target.alive = true; if (!TARGETS.includes(target)) TARGETS.push(target);
    a.copy(at).y += 0.2; spray(a, 90, 1.2, 4, 3, true); sound("appear", target.at); return true;
  }
  function remove() { untarget(); busy = false; root.visible = false; hideWarnings(); flare.visible = false; coreAt.value.set(0, -100, 0); for (const p of pieces) { p.mesh.visible = false; p.hold = 0; } }

  function die() {
    become("dying"); untarget(); hideWarnings(); tally.kills++; hp = 0; sound("break", target.at); nextAt = clock + rand(0.85, 1.3) * T.again;
    FX.stop = Math.max(FX.stop, 0.16); FX.busy = Math.max(FX.busy, 3);
  }
  /** The core bursts: everything it held together goes flying. */
  function burst() {
    core.getWorldPosition(a); const heart = a.clone();
    for (const p of pieces) {
      if (p.loose) continue;
      p.mesh.getWorldPosition(b); d.subVectors(b, heart).normalize().multiplyScalar(rand(4, 9)); d.y += rand(2.5, 6.5); free(p, d, 10); p.look.crack = 1;
    }
    for (const l of lamps) l.visible = false; coreAt.value.set(0, -100, 0);
    spray(heart, 220, 0.5, 13, 2); spray(heart, 110, 0.6, 5, 2, true);
    flare.position.copy(heart); flare.visible = true; flareLevel.value = 1; t = 0;
    wave(b.set(at.x, floorAt(at.x, at.z), at.z), true);
    const eye = camera.position; hit(eye, heart, 0.9, 0.12, 20); quake(eye, heart, 0.7, 14); impact(5); sound("die", heart); FX.breakAt?.(b.set(at.x, at.y + 0.8, at.z).clone(), 2.6, 0.7);
  }

  /** A ring runs out along the street from `p`; `harmless`: for show (its own death). */
  function wave(p: THREE.Vector3, harmless = false) {
    const v = waves.find(x => !x.on) ?? waves[0]; v.on = true; v.met = harmless; v.r = 0.6; v.at.copy(p); v.ring.visible = v.wall.visible = true;
  }
  const dashing = () => FX.dash.active > 0;
  /** The blow finds the player. `away`: which way they are thrown. */
  const strikePlayer = (away: THREE.Vector3, damage: number, shove: number, hop: number) => {
    const eye = camera.position; tally.landed++;
    hurt(b.set(at.x, at.y + 1.8, at.z), damage); const n = Math.hypot(away.x, away.z) || 1; KNOCK.x += away.x / n * shove; KNOCK.z += away.z / n * shove; KNOCK.y += hop;
    impact(4); hit(eye, eye, 0.8, 0.09); quake(eye, eye, 0.55);
    camera.getWorldDirection(w); c.copy(eye).addScaledVector(w, 1.3); c.y -= 0.55; spray(c, 30, 0.3, 6, 1);
  };
  const updateWaves = (dt: number) => {
    for (const v of waves) {
      if (!v.on) continue;
      const before = v.r; v.r += T.slam.waveSpeed * dt;
      const k = (v.r - 0.6) / (T.slam.wave - 0.6); if (k >= 1) { v.on = false; v.ring.visible = v.wall.visible = false; continue; }
      v.level.value = 1 - k * k * 0.8 - (k > 0.85 ? (k - 0.85) / 0.15 * 0.3 : 0);
      v.ring.position.copy(v.at).y += 0.07; v.ring.scale.set(v.r, 1, v.r); v.wall.position.copy(v.at); v.wall.scale.set(v.r, 0.85 - 0.5 * k, v.r);
      // Spray and grit thrown up along its front.
      for (let i = 0; i < 3; i++) { const ang = rand(0, Math.PI * 2); a.set(v.at.x + Math.cos(ang) * v.r, v.at.y + 0.1, v.at.z + Math.sin(ang) * v.r); spray(a, 2, 0.1, 2.5, 2.5); }
      if (v.met) continue;
      const eye = camera.position, far = Math.hypot(eye.x - v.at.x, eye.z - v.at.z);
      if (far <= v.r + 0.4 && far >= before - 0.4) {
        v.met = true;
        const off = eye.y - floorAt(eye.x, eye.z) - 1.64;
        if (dashing() || off > T.slam.jump || Math.abs(off) > 3) { tally.dodged++; continue; }
        strikePlayer(d.set(eye.x - v.at.x, 0, eye.z - v.at.z), T.slam.damage, T.slam.knock, T.slam.hop);
      }
    }
  };

  // ---- Being hit.
  function struck(power: number, point: THREE.Vector3, src: THREE.Vector3, how: "melee" | "shot" | "blast" = "shot") {
    if (!busy || state === "dying") return;
    const p = Math.min(1, Math.max(0, power)), open_ = exposed(), bare = platesLeft() <= T.bare;
    d.set(at.x - src.x, 0, at.z - src.z).normalize(); // Away from whoever struck.
    // Where the blow meets it: on its near side, at the height the blow came in.
    const where = V(at.x - d.x * 0.75, Math.min(at.y + 2.6, Math.max(at.y + 0.5, point.y)), at.z - d.z * 0.75);
    tally.hits++;
    let damage = 0;
    if (how === "melee") {
      const index = SWORD_HIT.index, third = index === 2, side = index === 1 ? -1 : 1;
      // The combo: cut 1, then 2, then 3, each soon after the last.
      if (!open_) chain = index === 0 ? 1 : index === chain && clock - lastCut < T.window ? chain + 1 : 0; else chain = 0;
      lastCut = clock;
      damage = T.melee * (third ? T.third : 1) * (open_ ? T.exposed : bare ? 1 : T.armored);
      // Heavy: the world stops a moment, sparks sheet off along the cut, the plates buckle, the whole body rocks back.
      FX.stop = Math.max(FX.stop, SWORD_FEEL.hitStop * T.stop * (third ? 1.6 : 1) * (open_ ? 1.3 : 1));
      FX.shake = Math.min(1, FX.shake + (third ? 0.35 : 0.12));
      rockV -= (third ? 6.5 : 3.2) * T.rock; swayV += side * (third ? 3.5 : 2.4) * T.rock; slide = Math.max(slide, third ? 3.2 : 1.3); slideDir.copy(d);
      flash.value = third ? 1.4 : 0.9;
      c.crossVectors(d, Y).multiplyScalar(side * 1.3); c.y = index === 1 ? 0.7 : -0.4;
      spray(where, third ? 90 : 45, 0.18, third ? 11 : 8, 1.5, false, c); if (open_) spray(where, 30, 0.2, 5, 2, true);
      for (const x of pieces) if (x.armor && !x.loose) { const near = x.mesh.getWorldPosition(a).distanceTo(where); if (near < 1.5) { x.look.bend = Math.min(0.17, x.look.bend + (third ? 0.09 : 0.05) * (1 - near / 1.8)); x.wob = 1; x.look.crack = Math.max(x.look.crack, third ? 0.8 : 0.45); } }
      if (!open_) knock(third ? 2 : 1, where);
      swordClank(); if (third) sound("plate", where);
    } else {
      const blast = how === "blast";
      // Its raised plates turn what comes from ahead.
      const guarded = state === "guard" && forward(a).dot(d) < -0.4;
      if (!blast) lastShot = clock;
      damage = (blast ? (open_ || bare ? T.blast : T.blastArmored) : (open_ || bare ? T.shot : T.shotArmored)) * (0.3 + 0.7 * p) * (open_ ? T.exposed : 1) * (guarded && !open_ ? T.guard.block : 1);
      if (open_ || bare) { spray(where, 30, 0.2, 7, 1.5); rockV -= 2.5 * p; flash.value = Math.max(flash.value, 0.7); slide = Math.max(slide, p); slideDir.copy(d); }
      else {
        // It glances off the plates.
        tally.glances++; spray(where, 16 + Math.round(p * 20), 0.1, 9, 0.5, false, c.copy(d).negate()); rockV -= 0.9 * p; flash.value = Math.max(flash.value, 0.25); slide = Math.max(slide, p * 0.7); slideDir.copy(d);
        if (clock - lastGlance > 0.08) { lastGlance = clock; sound("glance", where); }
        if (blast && p >= 0.9 && !guarded) knock(2, where);
      }
    }
    hp -= damage;
    if (hp <= 0.001) { die(); return; }
    if (how === "melee" && chain >= 3) breakGuard(where);
  }
  function breakGuard(where: THREE.Vector3) {
    chain = 0; tally.breaks++; become("broken"); hideWarnings(); speed = 0;
    // The front of its chest blows open, if it is still on.
    if (!chest.loose && chest.hold <= 0) knock(1, where, chest);
    FX.stop = Math.max(FX.stop, 0.14); FX.shake = Math.min(1, FX.shake + 0.4); impact(3); sound("break", where);
    core.getWorldPosition(a); spray(a, 80, 0.4, 8, 2); spray(a, 40, 0.4, 3, 1.5, true); rockV -= 5;
  }
  target.struck = struck;
  FX.casts.push(() => { if (busy && SPELL.current !== 3 && state !== "dying") lastShot = clock; });

  // ---- Attacks.
  /** Both arms up, the ground marked where they will fall. */
  function slamBegin() { become("slamUp"); tally.slams++; speed = 0; struckPlayer = false; sound("wind", target.at); }
  function slamUp(dt: number) {
    const S = T.slam, k = Math.min(1, t / S.windup);
    ease(SLAM_UP, 6, dt); if (k > 0.8) { rock += rand(-1, 1) * dt * 1.5; }
    forward(a); slamAt.set(at.x + a.x * S.ahead, 0, at.z + a.z * S.ahead); slamAt.y = floorAt(slamAt.x, slamAt.z);
    disc.visible = true; disc.position.copy(slamAt).y += 0.06; disc.scale.set(S.radius, 1, S.radius); fill.value = k; warnAt.value = Math.min(1, k * 4) * (k > 0.75 && Math.sin(clock * 40) > 0 ? 1.3 : 0.9);
    if (Math.random() < dt * 30) { core.getWorldPosition(b); spray(b, 3, 0.7, 1.5, 1, true); }
    if (t >= S.windup) become("slamDown");
  }
  function slamDown() {
    const S = T.slam, k = Math.min(1, t / S.down);
    for (let i = 0; i < PARTS; i++) now_[i] = SLAM_UP[i] + (SLAM_DOWN[i] - SLAM_UP[i]) * k * k;
    if (t < S.down) return;
    hideWarnings();
    const eye = camera.position; spray(a.copy(slamAt).setY(slamAt.y + 0.15), 130, 0.7, 10, 4); spray(a, 30, 0.8, 3, 2, true);
    wave(slamAt); sound("slam", slamAt); hit(eye, slamAt, 0.55, 0.05, 14); quake(eye, slamAt, 0.8, 12); FX.breakAt?.(slamAt.clone(), 2, 0.8);
    // Beneath the fists themselves.
    if (Math.hypot(eye.x - slamAt.x, eye.z - slamAt.z) < S.radius && Math.abs(eye.y - 1.64 - slamAt.y) < 2) { if (dashing()) tally.dodged++; else { waves.forEach(v => { if (v.on && v.at.equals(slamAt)) v.met = true; }); strikePlayer(d.set(eye.x - at.x, 0, eye.z - at.z), S.damage, S.knock, S.hop); } }
    become("recover");
  }
  /** The plates come down in front, and it goes, straight. */
  function chargeBegin() { become("chargeWind"); tally.charges++; speed = 0; struckPlayer = false; chargeGone = 0; sound("rev", target.at); }
  function chargeWind(dt: number) {
    const C = T.charge, k = Math.min(1, t / C.windup);
    ease(CHARGE, 8, dt);
    // It takes aim till just before it goes.
    if (t < C.windup - 0.25) { dirC.set(camera.position.x - at.x, 0, camera.position.z - at.z).normalize(); }
    strip.visible = true; strip.position.set(at.x, floorAt(at.x, at.z) + 0.07, at.z); strip.rotation.y = Math.atan2(dirC.x, dirC.z); strip.scale.set(C.width * 1.5, 1, C.length + 1); fill.value = k; warnAt.value = Math.min(1, k * 4);
    for (const g of legs) if (Math.random() < dt * 30) { g.knee.getWorldPosition(a); a.y = floorAt(a.x, a.z) + 0.05; spray(a, 3, 0.2, 4, 1, false, b.copy(dirC).negate()); }
    if (t >= C.windup) { become("charge"); from.copy(at); sound("scrape", at); }
  }
  function charge(dt: number) {
    const C = T.charge, eye = camera.position;
    ease(CHARGE, 12, dt);
    const go = C.speed * Math.min(1, 0.3 + t * 5) * dt, x = at.x + dirC.x * go, z = at.z + dirC.z * go;
    const blocked = !open(x, z, 0.8);
    if (!blocked) { at.x = x; at.z = z; chargeGone += go; }
    walk += dt * 9; speed = 1;
    warnAt.value = Math.max(0, warnAt.value - dt * 3); if (warnAt.value <= 0) strip.visible = false;
    // Sparks dragged from the foot of its plates.
    for (const s of [-0.75, 0.75]) { a.set(at.x + dirC.x * 1.0 - dirC.z * s, floorAt(at.x, at.z) + 0.06, at.z + dirC.z * 1.0 + dirC.x * s); spray(a, 5, 0.12, 6, 1.5, false, b.copy(dirC).negate()); }
    if (!struckPlayer) {
      const dx = eye.x - at.x, dz = eye.z - at.z, ahead = dx * dirC.x + dz * dirC.z, across = dz * dirC.x - dx * dirC.z;
      if (ahead > -0.4 && ahead < 2 && Math.abs(across) < C.width && Math.abs(eye.y - 1.64 - at.y) < 2) {
        struckPlayer = true;
        if (dashing()) tally.dodged++; else strikePlayer(d.copy(dirC).addScaledVector(b.set(-dirC.z, 0, dirC.x), across >= 0 ? 0.7 : -0.7), C.damage, C.knock, C.hop);
      }
    }
    if (chargeGone >= C.length || blocked || t > C.length / C.speed + 0.6) {
      if (blocked) { forward(a); b.copy(at).addScaledVector(a, 1.2); b.y += 1.2; spray(b, 60, 0.6, 7, 2); FX.breakAt?.(b.clone(), 1.6, 0.8); sound("plate", b); rockV -= 4; }
      hideWarnings(); become("recover"); nextCharge = clock + C.cooldown;
    }
  }

  // ---- Moving and posing.
  function ease(to: Float32Array, rate: number, dt: number) { const k = 1 - Math.exp(-dt * rate); for (let i = 0; i < PARTS; i++) now_[i] += (to[i] - now_[i]) * k; }
  const step_ = (dt: number, pace: number) => {
    const eye = camera.position, toward = Math.atan2(eye.x - at.x, eye.z - at.z);
    steerFor -= dt;
    if (steerFor <= 0) { steerFor = 0.35; steer = 0; for (const off of [0, 0.7, -0.7, 1.4, -1.4]) if (open(at.x + Math.sin(toward + off) * 1.5, at.z + Math.cos(toward + off) * 1.5)) { steer = off; break; } }
    speed = pace; at.x += Math.sin(toward + steer) * pace * dt; at.z += Math.cos(toward + steer) * pace * dt; walk += dt * pace * 2.3;
  };
  const apply = () => {
    const p = now_, breath = Math.sin(clock * 1.6), going = Math.min(1, speed), swing = Math.sin(walk) * going, kneel = p[KNEEL], crouch = p[CROUCH];
    const bob = Math.abs(Math.cos(walk)) * 0.07 * going;
    pelvis.position.y = HIP - 2 * LEG * (1 - Math.cos(crouch * 0.6)) - kneel * 0.6 + bob;
    for (let i = 0; i < 2; i++) {
      const g = legs[i], k = i ? -1 : 1, stepping = Math.sin(walk) * k * going, lift = Math.max(0, Math.cos(walk) * k) * going;
      // Kneeling: the left knee up before it, the right one down on the street.
      g.thigh.rotation.set(-crouch * 0.6 * (1 - kneel) - stepping * 0.48 + kneel * (i ? 0.15 : -1.45), 0, g.s * 0.05);
      g.knee.rotation.set(crouch * 1.2 * (1 - kneel) + lift * 0.9 + kneel * (i ? 1.55 : 1.45), 0, -g.s * 0.02);
    }
    torso.rotation.set(p[LEAN] + 0.02 * breath + rock * 0.09, p[TWIST] + 0.09 * swing + sway * 0.09, 0.04 * Math.sin(walk) * going + sway * 0.03);
    headAt.rotation.set(p[HEAD] - rock * 0.07, -sway * 0.08, 0);
    for (let i = 0; i < 2; i++) {
      const g = arms[i], sx = p[i ? BSX : ASX], sz = p[i ? BSZ : ASZ], e = p[i ? BE : AE];
      g.shoulder.rotation.set(sx + (i ? swing : -swing) * 0.28 + rock * 0.05, 0, g.s * sz);
      g.elbow.rotation.set(e, 0, -g.s * sz * (sz < 0 ? 0.85 : 0.5));
    }
    for (const x of pieces) if (x.armor && !x.loose && x.wob > 0.01) { x.mesh.position.set(x.at.x + rand(-0.03, 0.03) * x.wob, x.at.y + rand(-0.03, 0.03) * x.wob, x.at.z - 0.06 * x.wob); }
  };

  function update1(dt: number) {
    const eye = camera.position; t += dt;
    const dx = eye.x - at.x, dz = eye.z - at.z, far = Math.hypot(dx, dz);
    if (far > 75 && state !== "dying") { remove(); nextAt = clock + 15; return; }
    speed = 0; let turnRate = T.turn;
    // The blow's rocking: a stiff, heavy spring.
    rockV += (-rock * 90 - rockV * 9) * dt; rock += rockV * dt; swayV += (-sway * 70 - swayV * 8) * dt; sway += swayV * dt;
    if (slide > 0.01) { const x = at.x + slideDir.x * slide * dt, z = at.z + slideDir.z * slide * dt; if (open(x, z, 0.7)) { at.x = x; at.z = z; } slide *= Math.exp(-dt * 7); }
    for (const x of pieces) if (x.wob > 0) { x.wob = Math.max(0, x.wob - dt * 4); if (x.wob <= 0.01 && !x.loose) { x.wob = 0; x.mesh.position.copy(x.at); x.look.crack = 0; } }

    if (state === "appear") {
      const k = Math.min(1, t / APPEAR), e = (1 - k) ** 2;
      for (const p of pieces) { const late = Math.max(0, Math.min(1, e * 1.3 - (p.armor ? 0 : 0.1))); p.mesh.position.copy(p.at).addScaledVector(p.off, late); p.mesh.quaternion.copy(p.turn); if (late > 0) p.mesh.rotateY(late * p.off.x * 2).rotateX(late * p.off.z); p.look.crack = e; }
      ease(STAND, 6, dt);
      if (Math.random() < dt * 50) { a.set(at.x + rand(-1.5, 1.5), at.y + rand(0, 2.6), at.z + rand(-1.5, 1.5)); spray(a, 3, 0.1, 2, 0.5, true); }
      if (k >= 1) { for (const p of pieces) { p.mesh.position.copy(p.at); p.mesh.quaternion.copy(p.turn); p.look.crack = 0; } become("walk"); hit(eye, at, 0.3, 0); quake(eye, at, 0.35, 10); }
    } else if (state === "walk") {
      ease(STAND, 5, dt);
      // Just come into reach: it does not strike at once.
      if (far > T.slam.range) nextSlam = Math.max(nextSlam, clock + 0.6);
      if (far < T.slam.range && clock >= nextSlam) slamBegin();
      else if (far >= T.charge.from && far <= T.charge.to && clock >= nextCharge) { nextCharge = clock + 2; if (Math.random() < 0.7) chargeBegin(); }
      else if (far > T.guard.from && clock - lastShot < T.guard.after) { become("guard"); tally.guards++; guardSince = clock; }
      else if (far > 3) step_(dt, T.speed);
    } else if (state === "guard") {
      ease(GUARD, 7, dt);
      if (far > 3) step_(dt, T.guard.speed);
      if (far < T.guard.until || (clock - lastShot > T.guard.after && clock - guardSince > 1.5)) become("walk");
    } else if (state === "slamUp") { turnRate = t < T.slam.windup - 0.35 ? T.turn * 1.4 : 0; slamUp(dt); }
    else if (state === "slamDown") { turnRate = 0; slamDown(); }
    else if (state === "recover") {
      turnRate = 0.6; if (t > 0.45) ease(STAND, 3, dt);
      if (t >= T.slam.recover) { nextSlam = clock + T.slam.cooldown; become("walk"); }
    } else if (state === "chargeWind") { turnRate = 0; let turn = Math.atan2(dirC.x, dirC.z) - yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); yaw += turn * (1 - Math.exp(-dt * 8)); chargeWind(dt); }
    else if (state === "charge") { turnRate = 0; charge(dt); }
    else if (state === "broken") {
      turnRate = 0; ease(KNEEL_DOWN, 9, dt);
      if (Math.random() < dt * 25) { core.getWorldPosition(a); spray(a, 3, 0.25, 2, 1.5, true); }
      if (t >= T.kneel) become("rise");
    } else if (state === "rise") {
      turnRate = 0.8; ease(STAND, 4, dt);
      if (t >= T.rise) { nextSlam = clock + 1.2; nextCharge = Math.max(nextCharge, clock + 3); become("walk"); }
    } else if (state === "dying") {
      turnRate = 0;
      if (lamps[0].visible) {
        // The core swells and the whole of it shudders apart.
        ease(DEATH, 8, dt); rock += rand(-1, 1) * dt * 14; sway += rand(-1, 1) * dt * 14; flash.value = 0.5 + t;
        core.getWorldPosition(a); if (Math.random() < dt * 80) spray(a, 6, 0.5, 6, 1);
        for (const x of pieces) if (!x.loose) x.look.crack = Math.min(1, t / DYING * 1.4);
        if (t >= DYING) burst();
      } else {
        const k = Math.min(1, t / 0.4); flare.scale.setScalar(0.5 + 4.5 * (1 - (1 - k) ** 3)); flareLevel.value = (1 - k) ** 2;
        if (k >= 1) flare.visible = false;
        if (t > DEBRIS_LIFE + 1) remove();
        return;
      }
    }
    // It does not stand in the player: heavy as it is, it gives way.
    if (state !== "charge" && state !== "dying" && far < T.near && far > 0.01) { const x = at.x - dx / far * (T.near - far), z = at.z - dz / far * (T.near - far); if (open(x, z, 0.7)) { at.x = x; at.z = z; } }
    at.y += (floorAt(at.x, at.z) - at.y) * (1 - Math.exp(-dt * 8));
    let turn = Math.atan2(dx, dz) - yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); yaw += turn * (1 - Math.exp(-dt * turnRate));
    // Each footfall is felt.
    if (speed > 0 && state !== "charge") { const n = Math.floor((walk + Math.PI / 2) / Math.PI); if (n !== stride) { stride = n; const g = legs[n & 1]; g.knee.getWorldPosition(a); a.y = floorAt(a.x, a.z) + 0.05; spray(a, 10, 0.3, 2.5, 1); sound("step", a); quake(eye, a, 0.22, 5); } }

    apply();
    root.position.copy(at); root.rotation.set(rock * 0.025, yaw, 0);
    root.updateMatrixWorld(true);
    // The core burns hotter the less there is over it.
    const bareness = 1 - platesLeft() / ARMOR, open_ = exposed(), pulse = 1 + Math.sin(clock * (open_ ? 14 : 3.2)) * (open_ ? 0.25 : 0.08);
    const k = state === "appear" ? Math.min(1, t / APPEAR) : 1, dy = state === "dying" ? t / DYING : 0;
    coreLevel.value = k * (0.8 + bareness * 0.2 + (open_ ? 0.2 : 0) + dy * 1.8) * pulse; haloLevel.value = k * (0.2 + bareness * 0.15 + (open_ ? 0.12 : 0) + dy) * pulse; eyeLevel.value = open_ ? 0.15 + 0.3 * Math.random() : k;
    core.scale.setScalar((open_ ? 1.06 : 1) * pulse + dy * 0.6); halo.scale.copy(core.scale);
    if (lamps[0].visible) { core.getWorldPosition(coreAt.value as THREE.Vector3); coreHeat.value = k * (0.7 + bareness * 0.25 + (open_ ? 0.15 : 0) + dy * 2) * pulse; }
    // Where spells aim: the front of its chest.
    d.set(eye.x - at.x, 0, eye.z - at.z).normalize();
    target.at.set(at.x + d.x * 0.75, at.y + 1.95 - now_[KNEEL] * 0.55, at.z + d.z * 0.75); target.reach = T.reach;
  }

  const clearDebris = () => { for (const p of pieces) if (p.loose) p.mesh.visible = false; };
  const clear = () => { remove(); for (const v of waves) { v.on = false; v.ring.visible = v.wall.visible = false; } want = 0; };
  (globalThis as any).NEON_TANKS = {
    list: () => busy ? [{ state, hp, plates: platesLeft(), chain, at: at.toArray(), yaw }] : [], spawn, clear, resume: () => { want = 1; nextAt = clock + TANK.first; }, tally, TANK,
    /** For testing: begins an attack now, or takes a blow. */
    slamNow: () => { if (busy && state !== "dying") slamBegin(); }, chargeNow: () => { if (busy && state !== "dying") { dirC.set(camera.position.x - at.x, 0, camera.position.z - at.z).normalize(); chargeBegin(); } },
    hit: (how: "melee" | "shot" | "blast", power = 0.25) => { if (busy) struck(power, target.at.clone(), camera.position.clone(), how); },
    /** For testing: no attacks of its own for `seconds`. */ hold: (seconds: number) => { nextSlam = nextCharge = clock + seconds; },
  };

  // For the first pictures everything stands before the eye, too small to see, so that its shaders are made before the first comes.
  let warm = 24;
  const extras = [disc, strip, flare, ...waves.flatMap(v => [v.ring, v.wall])];
  const warming = () => {
    warm--; if (busy) return;
    camera.getWorldDirection(w); a.copy(camera.position).addScaledVector(w, 3);
    root.visible = warm > 0; root.position.copy(a); root.scale.setScalar(warm > 0 ? 1e-4 : 1);
    for (const m of extras) { m.visible = warm > 0; m.position.copy(a); m.scale.setScalar(1e-4); }
  };

  return {
    /** The sparks, waves, warnings and fallen parts; the Hulk itself stays. */
    clear() {
      for (let i = 0; i < SPARKS; i++) { sparks[i].life = 0; sparkMesh.setMatrixAt(i, none); } sparkMesh.instanceMatrix.needsUpdate = true;
      for (const v of waves) { v.on = false; v.ring.visible = v.wall.visible = false; }
      clearDebris(); if (busy && state === "dying") remove(); flash.value = 0;
    },
    update(dt: number, _game: Game) {
      if (warm > 0) warming();
      if (dt <= 0) return;
      clock += dt;
      flash.value = Math.max(0, flash.value - dt * 7);
      if (!busy && want > 0 && clock >= nextAt) { const s = spot(); if (s) spawn(s[0], s[1]); else nextAt = clock + 3; }
      if (busy) update1(dt);
      updatePieces(dt); updateWaves(dt); updateSparks(dt);
    },
  };
}
