// The Echoes: people who once crossed the Scramble, caught in a moment that froze. Ordinary bodies (MakeHuman, CC0; see
// web/neon/ghosts/CREDITS.txt) drawn as ghosts: dark and see-through, static and rain running in them, a red rim, two
// red points for eyes. They appear out of a glitch, turn to the player, and now and then throw a red orb that hurts.
// Lightning Arc (or any spell) finds them in TARGETS.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneRig } from "three/addons/utils/SkeletonUtils.js";
import { abs, dot, float, floor, fract, hash as hash0, mix, normalView, normalize, positionLocal, positionView, positionWorld, pow, smoothstep, step, time, uniform, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { Effects, rand } from "./effects.ts";
import { FX, TARGETS, hurt, type Target } from "./fx.ts";
import { ARENA } from "./arena.ts";
import { WARP } from "../picture.ts";
import type { Game, System } from "./game.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const BODIES = ["office", "woman", "man"], EACH = 2, ORBS = 8, TRAIL = 5;
/** Seconds: to appear, to gather a cast, to break apart. */ const APPEAR = 0.6, WINDUP = 0.8, DYING = 0.6;
const ORB_SPEED = 9, HIT_RADIUS = 0.7;

/** What the ghost's shader reads of its own ghost: how much of it is there, how torn, how far a cast is gathered, how far it has broken apart. */
type Look = { fade: number; glitch: number; charge: number; gone: number; seed: number };
type Arm = { upper: THREE.Bone; lower: THREE.Bone; hand: THREE.Bone; side: number };
type Ghost = {
  group: THREE.Group; body: number; look: Look; arms: Arm[]; head: THREE.Bone; spine: THREE.Bone; rest: Map<THREE.Bone, THREE.Quaternion>; eyes: THREE.Mesh[];
  busy: boolean; target: Target; hp: number; age: number; dying: number; next: number; cast: number; orb?: Orb; yaw: number; jolt: number; tear: number; raise: number; phase: number;
};
type Orb = { group: THREE.Group; trail: THREE.Mesh[]; past: THREE.Vector3[]; level: { value: number }; v: THREE.Vector3; age: number; life: number; state: "free" | "held" | "flying"; hit: boolean };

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
  const fade = own("fade"), glitch = own("glitch"), charge = own("charge"), gone = own("gone"), seed = own("seed"), t: N = time;
  // Slices of the body slip sideways: a few thin ones, and more and farther the more it tears.
  const slip: N = (() => {
    const tick: N = floor(t.mul(18)).add(seed.mul(91)), band: N = floor(positionLocal.y.mul(13)).add(tick.mul(7.3)), thin: N = floor(positionLocal.y.mul(55)).add(tick.mul(3.1));
    const big: N = step(float(1).sub(glitch.mul(0.55)), hash(band)).mul(hash(band.add(5)).sub(0.5)).mul(glitch.mul(0.35).add(gone.mul(0.9)));
    const small: N = step(0.975, hash(thin)).mul(hash(thin.add(9)).sub(0.5)).mul(0.07);
    return positionLocal.add((vec3 as N)(big.add(small), gone.mul(gone).mul(hash(band.add(2)).sub(0.3)).mul(0.5), 0));
  })();
  const skin = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  {
    skin.positionNode = slip;
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), 2.4);
    const y: N = positionWorld.y, scan: N = smoothstep(0.35, 0.65, fract(y.mul(24).sub(t.mul(1.7)))), roll: N = pow(fract(y.mul(0.45).sub(t.mul(0.55)).add(seed)), 14);
    // Static: small blocks of the body, new twenty times a second. Rain: short bright runs falling inside it.
    const cell: N = floor(positionLocal.mul(95)), grain: N = hash(cell.x.add(cell.y.mul(157)).add(cell.z.mul(1129)).add(floor(t.mul(20)).mul(31.7)).add(4096));
    const column: N = floor(positionLocal.x.mul(70).add(positionLocal.z.mul(41)).add(200)), drop: N = pow(fract(positionLocal.y.mul(2.2).add(t.mul(hash(column).mul(1.2).add(1.6))).add(hash(column.add(17)).mul(9))), 18).mul(step(0.62, hash(column.add(3))));
    const flick: N = hash(floor(t.mul(14)).add(seed.mul(57))).mul(0.25).add(0.8);
    const hot: N = (vec3 as N)(1, 0.012, 0.09), magenta: N = (vec3 as N)(0.7, 0.01, 0.38);
    const edge: N = mix(hot, magenta, smoothstep(0.2, 1.6, positionLocal.y)).mul(rim).mul(charge.mul(0.9).add(1.25)).mul(scan.mul(0.55).add(0.6));
    skin.colorNode = (vec3 as N)(0.012, 0.014, 0.024).add((vec3 as N)(0.055, 0.06, 0.085).mul(grain.pow(8))).add(edge)
      .add((vec3 as N)(0.16, 0.24, 0.36).mul(drop)).add((vec3 as N)(0.22, 0.012, 0.06).mul(roll)).add(hot.mul(charge.mul(charge).mul(0.1))).mul(flick);
    const body: N = float(0.42).add(grain.mul(0.2)).sub(scan.oneMinus().mul(0.2)).add(rim.mul(0.4)).add(drop.mul(0.3)).add(roll.mul(0.25));
    // Fading away towards the feet, and breaking into blocks as it goes.
    const block: N = floor(positionLocal.mul(16)), kept: N = step(gone, hash(block.x.add(block.y.mul(61)).add(block.z.mul(269)).add(2048)));
    skin.opacityNode = body.mul(smoothstep(-0.05, 0.75, positionLocal.y).mul(0.85).add(0.15)).mul(fade).mul(kept).clamp(0, 1);
  }
  // Its shape first into the depth, so that only its nearest surface is drawn: a glassy body, not a tangle of insides.
  const shell = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, colorWrite: false, fog: false }); shell.positionNode = slip;

  /** A soft glow: bright where it faces the eye, nothing at its edge. */
  const glowing = (r: number, g: number, b: number, power: number, level?: N) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const facing: N = abs(dot(normalize(normalView), normalize(positionView.negate())));
    m.colorNode = (vec3 as N)(r, g, b); const a: N = pow(facing.clamp(0, 1), power); m.opacityNode = level ? a.mul(level) : a; return m;
  };
  const orbLevel: N = uniform(1).onObjectUpdate(({ object }: any) => object?.userData?.level?.value ?? 0);
  const ball = new THREE.SphereGeometry(1, 16, 12);
  const coreMat = glowing(3, 0.2, 0.5, 0.8, orbLevel), haloMat = glowing(0.9, 0.006, 0.14, 2.8, orbLevel), eyeMat = glowing(7, 0.08, 0.05, 0.5, orbLevel), glintMat = glowing(1.2, 0.0, 0.01, 2.6, orbLevel);
  const extra = (m: THREE.Mesh, order: number) => { m.onBeforeRender = () => {}; m.castShadow = m.receiveShadow = false; m.userData.threeRTTraced = false; m.renderOrder = order; return m; };

  // The bodies, made now (two of each) and reused: nothing is built while the game runs.
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qp = new THREE.Quaternion(), d = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const list: Ghost[] = [];
  const make = (body: number): Ghost => {
    const group = cloneRig(templates[body].scene) as THREE.Group, look: Look = { fade: 0, glitch: 0, charge: 0, gone: 0, seed: Math.random() };
    let mesh!: THREE.SkinnedMesh; group.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const bone = (n: string) => group.getObjectByName(n) as THREE.Bone;
    mesh.material = skin; extra(mesh, 10.5); mesh.userData.look = look; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.4);
    const depth = extra(new THREE.SkinnedMesh(mesh.geometry, shell), 10) as THREE.SkinnedMesh; depth.userData.look = look; depth.bind(mesh.skeleton, mesh.bindMatrix); depth.boundingSphere = mesh.boundingSphere;
    depth.position.copy(mesh.position); depth.quaternion.copy(mesh.quaternion); depth.scale.copy(mesh.scale); mesh.parent!.add(depth);
    // The eyes: where the model's eyeballs are, carried by the head.
    const head = bone("head"), places = (mesh.userData.eyes ?? (mesh.parent as THREE.Object3D).userData.eyes ?? [[0.028, 1.45, 0.13], [-0.028, 1.45, 0.13]]) as number[][];
    const inverse = mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(head)], level = { value: 0 };
    const eyes = places.map(p => {
      const at = new THREE.Vector3(p[0], p[1], p[2] + 0.012).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse);
      const eye = extra(new THREE.Mesh(ball, eyeMat), 11); eye.scale.setScalar(0.0048); eye.position.copy(at); eye.userData.level = level; head.add(eye);
      const glint = extra(new THREE.Mesh(ball, glintMat), 11); glint.scale.setScalar(2.8); glint.userData.level = level; eye.add(glint); return eye;
    });
    group.updateMatrixWorld(true);
    const arms = ["r", "l"].map(s => { const hand = bone(`hand_${s}`); return { upper: bone(`upperarm_${s}`), lower: bone(`lowerarm_${s}`), hand, side: Math.sign(hand.getWorldPosition(v).x) || 1 }; });
    const spine = bone("spine_02"), rest = new Map<THREE.Bone, THREE.Quaternion>();
    for (const b of [head, spine, ...arms.flatMap(a => [a.upper, a.lower])]) rest.set(b, b.quaternion.clone());
    const g: Ghost = { group, body, look, arms, head, spine, rest, eyes, busy: false, target: { at: new THREE.Vector3(), reach: 0.7, alive: false, struck: () => {} }, hp: 0, age: 0, dying: -1, next: 0, cast: -1, yaw: 0, jolt: 0, tear: 0, raise: 0, phase: Math.random() * 6.28 };
    g.target.struck = power => struck(g, power);
    scene.add(group); return g;
  };
  for (let k = 0; k < EACH; k++) for (let b = 0; b < BODIES.length; b++) list.push(make(b));

  const orbs: Orb[] = Array.from({ length: ORBS }, () => {
    const group = new THREE.Group(), level = { value: 0 };
    for (const [mat, size] of [[coreMat, 0.07], [haloMat, 0.24]] as const) { const m = extra(new THREE.Mesh(ball, mat), 12); m.scale.setScalar(size); m.userData.level = level; group.add(m); }
    const trail = Array.from({ length: TRAIL }, (_, i) => { const m = extra(new THREE.Mesh(ball, haloMat), 12); m.scale.setScalar(0.15 * (1 - i / (TRAIL + 1))); m.userData.level = level; scene.add(m); return m; });
    scene.add(group); return { group, trail, past: trail.map(() => new THREE.Vector3()), level, v: new THREE.Vector3(), age: 0, life: 0, state: "free", hit: false };
  });
  const freeOrb = (o: Orb) => { o.state = "free"; o.level.value = 0; o.group.visible = false; for (const m of o.trail) m.visible = false; };

  // Sounds, made on the spot.
  let audio: AudioContext | undefined, hiss: AudioBuffer;
  const sound = (kind: "appear" | "cast" | "throw" | "hit" | "die", at: THREE.Vector3) => {
    if (!navigator.userActivation?.hasBeenActive) return;
    if (!audio) { audio = new AudioContext(); hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    const a = audio, now = a.currentTime, near = 1 / (1 + at.distanceTo(camera.position) / 9);
    const [len, from, to, vol, noisy] = ({ appear: [0.5, 2400, 500, 0.12, 1], cast: [WINDUP, 90, 420, 0.14, 0], throw: [0.45, 900, 160, 0.18, 0], hit: [0.6, 130, 40, 0.5, 0], die: [0.7, 3200, 180, 0.3, 1] } as const)[kind];
    const gain = a.createGain(), filter = a.createBiquadFilter(); gain.connect(a.destination); filter.connect(gain);
    gain.gain.setValueAtTime(0.001, now); gain.gain.exponentialRampToValueAtTime(vol * near, now + (kind === "cast" ? len * 0.9 : 0.02)); gain.gain.exponentialRampToValueAtTime(0.001, now + len);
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
  function spawn(x: number, z: number): Ghost | undefined {
    const free = list.filter(g => !g.busy); if (!free.length) return;
    const used = (b: number) => list.filter(g => g.busy && g.body === b).length; free.sort((a, b) => used(a.body) - used(b.body) || Math.random() - 0.5);
    const g = free[0], p = g.group.position.set(x, floorAt(x, z), z);
    g.busy = true; g.hp = 1; g.age = 0; g.dying = -1; g.cast = -1; g.next = rand(2.2, 5); g.jolt = 0; g.tear = 1; g.raise = 0;
    g.yaw = Math.atan2(camera.position.x - x, camera.position.z - z); g.group.rotation.y = g.yaw; g.group.visible = true; Object.assign(g.look, { fade: 0, glitch: 1, charge: 0, gone: 0 });
    g.target.at.set(x, p.y + 1.05, z); g.target.alive = true; TARGETS.push(g.target);
    burst(d.set(x, p.y + 1, z), 10); sound("appear", g.target.at); return g;
  }
  const leave = (g: Ghost) => { const i = TARGETS.indexOf(g.target); if (i >= 0) TARGETS.splice(i, 1); g.target.alive = false; if (g.orb?.state === "held") freeOrb(g.orb); g.orb = undefined; g.cast = -1; };
  const respawns: number[] = [];
  function struck(g: Ghost, power: number) {
    if (!g.busy || g.dying >= 0) return;
    g.hp -= 0.35 + 0.65 * Math.min(1, Math.max(0, power)); g.tear = 1.3; g.jolt = 1; burst(g.target.at, 8 + Math.round(power * 14));
    // A hit breaks its cast.
    if (g.orb?.state === "held") freeOrb(g.orb); g.orb = undefined; g.cast = -1; g.next = Math.max(g.next, rand(1.5, 3));
    if (g.hp > 0.001) return;
    g.dying = 0; leave(g); burst(g.target.at, 36); fx.spray(g.target.at, 30, "spark", 5, 1); sound("die", g.target.at); respawns.push(clock + rand(3, 6));
  }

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
    bend(g, g.spine, -0.35 * g.jolt + 0.02 * sway, 0.015 * Math.sin(clock * 0.7 + g.phase));
    for (let i = 0; i < 2; i++) {
      const a = g.arms[i], s = a.side, raised = i === 0 ? k : 0;
      d.set(s * (0.17 + 0.02 * sway), -1, 0.03).lerp(v.set(s * 0.28, -0.12, 0.95), raised).addScaledVector(Z, -0.5 * g.jolt); aim(g, a.upper, a.lower, d);
      d.set(s * 0.1, -1, 0.14).lerp(v.set(-s * 0.02, 0.22, 1), raised); aim(g, a.lower, a.hand, d);
    }
    // The head: down or up to the player's eye, and tipped a little to one side, as no living person holds it for long.
    const eye = camera.position, p = g.group.position, pitch = -Math.atan2(eye.y - (p.y + 1.5), Math.max(1, Math.hypot(eye.x - p.x, eye.z - p.z)));
    bend(g, g.head, Math.max(-0.5, Math.min(0.5, pitch)) + 0.08, Math.sin(clock * 0.45 + g.phase * 3) * 0.2 + (g.tear > 0.3 ? rand(-0.25, 0.25) : 0));
  };

  let clock = 0, want = 4, retarget = 18, /** No ghost starts a cast before this: they take turns. */ nextCast = 0, warm = 20, begun = 1.2;
  const ahead = new THREE.Vector3();
  const throwFrom = (g: Ghost) => {
    const a = g.arms[0]; g.group.updateMatrixWorld(true); a.hand.getWorldPosition(ahead);
    return ahead.add(v.set(camera.position.x - ahead.x, 0, camera.position.z - ahead.z).normalize().multiplyScalar(0.12));
  };

  function castNow(only?: Ghost) { const g = only ?? list.find(g => g.busy && g.dying < 0 && g.cast < 0); if (g) start(g); }
  function start(g: Ghost) {
    const o = orbs.find(o => o.state === "free"); if (!o) return;
    g.cast = 0; g.orb = o; o.state = "held"; o.group.visible = true; nextCast = clock + rand(2, 3.5); o.group.position.copy(throwFrom(g)); sound("cast", g.target.at);
  }
  function clear() { for (const g of list) { leave(g); g.busy = false; g.group.visible = false; } for (const o of orbs) freeOrb(o); respawns.length = 0; want = 0; }
  (globalThis as any).NEON_GHOSTS = { list: () => list.filter(g => g.busy), orbs, spawn: (x: number, z: number) => spawn(x, z), castNow: () => castNow(), clear, resume: () => { want = 4; }, hurt: 0 };

  return {
    update(dt: number, _game: Game) {
      // For the first pictures every body stands before the eye, unseen, so that its shaders are made before the first ghost.
      if (warm > 0) {
        camera.getWorldDirection(w);
        for (const g of list) if (!g.busy) { g.group.position.copy(camera.position).addScaledVector(w, 3); g.group.position.y -= 1; g.group.visible = warm > 1; g.look.fade = 0; }
        for (const o of orbs) if (o.state === "free") { o.group.position.copy(camera.position).addScaledVector(w, 3); o.group.visible = warm > 1; for (const m of o.trail) { m.position.copy(o.group.position); m.visible = warm > 1; } }
        for (const g of list) for (const e of g.eyes) (e.userData.level as { value: number }).value = g.busy ? (e.userData.level as { value: number }).value : 0;
        warm--; if (warm === 0) { for (const g of list) if (!g.busy) g.group.visible = false; for (const o of orbs) if (o.state === "free") freeOrb(o); }
      }
      updateFx(dt);
      if (dt <= 0) return;
      clock += dt; const eye = camera.position;

      // Keeping three to five about.
      if (begun > 0) begun -= dt;
      else {
        if (clock > retarget && want > 0) { retarget = clock + rand(14, 24); want = 3 + Math.floor(Math.random() * 3); }
        while (respawns.length && respawns[0] <= clock) respawns.shift();
        if (alive() + respawns.length < want) { const s = spot(); if (s) { spawn(s[0], s[1]); begun = rand(0.4, 1.1); } else begun = 0.5; }
      }

      for (const g of list) {
        if (!g.busy) continue;
        const p = g.group.position, look = g.look; g.age += dt; g.tear = Math.max(0, g.tear - dt * 2.4); g.jolt = Math.max(0, g.jolt - dt * 3);
        if (g.dying >= 0) {
          g.dying += dt; const k = Math.min(1, g.dying / DYING); look.gone = k; look.glitch = 1; look.fade = 1 - k * k; look.charge = 0; p.y += dt * 0.35;
          for (const e of g.eyes) (e.userData.level as { value: number }).value = 1 - k;
          if (k >= 1) { g.busy = false; g.group.visible = false; }
          continue;
        }
        const dx = eye.x - p.x, dz = eye.z - p.z, far = Math.hypot(dx, dz);
        // Left far behind: gone, and another comes nearer.
        if (far > 45) { burst(g.target.at, 16); leave(g); g.busy = false; g.group.visible = false; continue; }
        // Turned to the player; from far off it drifts in, very slowly.
        let turn = Math.atan2(dx, dz) - g.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); g.yaw += turn * (1 - Math.exp(-dt * 4)); g.group.rotation.y = g.yaw;
        const drift = far > 17 && g.cast < 0 ? 0.35 : 0, push = -g.jolt * g.jolt * 2.2 + drift;
        if (push && far > 1) { const x = p.x + dx / far * push * dt, z = p.z + dz / far * push * dt; if (Math.hypot(x - ARENA.centre.x, z - ARENA.centre.z) < ARENA.radius) { p.x = x; p.z = z; } }
        const ground = floorAt(p.x, p.z); p.y += (ground + 0.03 + 0.03 * Math.sin(clock * 1.3 + g.phase) - p.y) * (1 - Math.exp(-dt * 8));
        g.target.at.set(p.x, p.y + 1.05, p.z);

        const appear = Math.min(1, g.age / APPEAR);
        // Now and then a tear of its own.
        if (g.tear < 0.1 && Math.random() < dt * 0.35) g.tear = rand(0.35, 0.7);
        look.fade = appear * (appear < 1 && Math.random() < 0.3 ? 0.35 : 1); look.glitch = Math.max(g.tear, 1 - appear);
        for (const e of g.eyes) (e.userData.level as { value: number }).value = appear;

        // Casting: the arm comes up, the orb grows in the hand, and is thrown where the eye is now.
        if (g.cast < 0) { g.next -= dt; if (g.next <= 0 && appear >= 1 && far < 36 && clock >= nextCast) start(g); }
        if (g.cast >= 0) { g.cast += dt; look.charge = Math.min(1, g.cast / WINDUP); g.raise += (1 - g.raise) * (1 - Math.exp(-dt * 8)); }
        else { look.charge *= Math.exp(-dt * 6); g.raise += (0 - g.raise) * (1 - Math.exp(-dt * 4)); }
        pose(g);
        if (g.cast >= 0 && g.orb) {
          const o = g.orb; o.group.position.copy(throwFrom(g)); o.level.value = look.charge; o.group.scale.setScalar((0.25 + 0.75 * look.charge) * (1 + 0.12 * Math.sin(clock * 38)));
          if (Math.random() < dt * 14) fx.spray(o.group.position, 1, "neon", 0.8, 0.2);
          if (g.cast >= WINDUP) {
            o.state = "flying"; o.age = 0; o.hit = false; o.level.value = 1; o.group.scale.setScalar(1);
            o.v.subVectors(eye, o.group.position); o.life = o.v.length() / ORB_SPEED + 1.5; o.v.normalize().multiplyScalar(ORB_SPEED);
            for (let i = 0; i < TRAIL; i++) { o.past[i].copy(o.group.position); o.trail[i].visible = true; o.trail[i].position.copy(o.group.position); }
            g.orb = undefined; g.cast = -1; g.next = rand(4, 7); sound("throw", o.group.position);
          }
        }
      }

      for (const o of orbs) {
        if (o.state !== "flying") continue;
        const p = o.group.position; o.age += dt;
        for (let i = TRAIL - 1; i > 0; i--) o.past[i].lerp(o.past[i - 1], 1 - Math.exp(-dt * 30));
        o.past[0].lerp(p, 1 - Math.exp(-dt * 30)); for (let i = 0; i < TRAIL; i++) o.trail[i].position.copy(o.past[i]);
        // The nearest the eye came to this step of its way, so that a slow frame cannot carry it through.
        d.copy(o.v).multiplyScalar(dt); v.subVectors(eye, p); const k = Math.max(0, Math.min(1, v.dot(d) / (d.lengthSq() || 1))); const miss = v.addScaledVector(d, -k).length();
        p.add(d); o.group.scale.setScalar(1 + 0.15 * Math.sin(clock * 45)); o.level.value = Math.min(1, (o.life - o.age) / 0.4);
        if (!o.hit && miss < HIT_RADIUS) { hurt(p, 0.45); (globalThis as any).NEON_GHOSTS.hurt++; /* No shards here: a hand's width from the eye they would fill the picture; hurt() is the effect. */ sound("hit", p); FX.busy = Math.max(FX.busy, 2); freeOrb(o); continue; }
        if (p.y < net.height(p.x, p.z)) { burst(p, 14); freeOrb(o); continue; }
        if (o.age >= o.life) freeOrb(o);
      }
    },
  };
}
