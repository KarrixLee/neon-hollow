// The player's hands: real hand shapes (the WebXR generic hand, MIT © 2019 Amazon, in web/neon/hands) drawn as light.
// Four looks (V switches them), an idle that breathes, sway behind the mouse, and a cast (left click, or the right trigger).
// The WebXR hand's skeleton is flat; `rig` makes chains of it, so that a finger bends as one: every pose is set from code.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { abs, dot, float, floor, fract, hash as hash0, mix, normalView, normalize, positionLocal, positionView, positionWorld, pow, select, sin, smoothstep, step, time, uniform, vec3 } from "three/tsl";
import type { Game, System } from "./game.ts";

type N = any;
const hash = hash0 as (x: N) => N;
export const LOOKS = [
  { name: "Neon Spirit", a: 0x34e6ff, b: 0x9ffcff, mode: 0 },
  { name: "Static", a: 0xff2fb4, b: 0x27e8ff, mode: 1 },
  { name: "Wire Ghost", a: 0xa66bff, b: 0xff8cf0, mode: 3 },
  { name: "Rainform", a: 0x9fd8ff, b: 0xffffff, mode: 4 },
];
/** How bright the hands are (the picture's exposure is a night's), and which look they have. */
export const HANDS = { bright: uniform(3), look: Number(localStorage.getItem("neon.hands") ?? 0) % LOOKS.length };
const shared = { mode: uniform(0), a: uniform(new THREE.Color()), b: uniform(new THREE.Color()), flash: uniform(0) };

/** The spirit: a rim of light, and within it what the look has; every hand fades out at its wrist. */
function material(own: { wrist: N; along: N; side: N }) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  const mode: N = shared.mode, a: N = shared.a, b: N = shared.b, t: N = time;
  // Static tears the hand sideways in thin bands, now and then.
  const band: N = floor(positionLocal.y.mul(300)).add(floor(t.mul(14))), torn: N = step(0.5, mode).mul(step(mode, 1.5));
  m.positionNode = positionLocal.add((vec3 as N)(step(0.92, hash(band)).mul(hash(band.add(3)).sub(0.5)).mul(0.012).mul(torn), 0, 0));
  const rim: N = pow(float(1).sub(abs(dot(normalize(normalView), normalize(positionView.negate())))), 2.2);
  const rel: N = positionWorld.sub(own.wrist), from: N = dot(rel, own.along), sideways: N = dot(rel, own.side), fade: N = smoothstep(-0.015, 0.05, from);
  const vein: N = smoothstep(0.9, 1, abs(sin(sideways.mul(520).add(sin(from.mul(110)).mul(0.9))))).mul(smoothstep(0.02, 0.07, from)), pulse: N = sin(from.mul(90).sub(t.mul(6))).mul(0.5).add(0.5);
  const c0: N = a.mul(rim.mul(2.4)).add(b.mul(vein.mul(pulse.add(0.35)).mul(0.9))).add(vec3(0.004, 0.02, 0.03)), a0: N = rim.add(0.25);
  const scan: N = step(0.45, fract(positionView.y.mul(700).add(t.mul(3)))), tear: N = step(0.93, hash(floor(positionView.y.mul(180)).add(floor(t.mul(16)).mul(7.1)))), flick: N = hash(floor(t.mul(30))).mul(0.15).add(0.85);
  const c1: N = mix(a, b, scan).mul(rim.mul(2.2).add(0.22)).mul(tear.mul(1.6).add(0.6)).mul(flick), a1: N = rim.add(0.25).mul(scan.mul(0.6).add(0.4));
  const c3: N = a.mul(rim.mul(1.6).add(0.35)), a3: N = rim.mul(0.6).add(0.2);
  const sheen: N = pow(rim, 3.5), drip: N = smoothstep(0.985, 1, sin(sideways.mul(300).add(from.mul(40)).sub(t.mul(2.5))));
  const c4: N = a.mul(sheen.mul(2.6)).add(b.mul(drip.mul(0.6))).add(vec3(0.02, 0.03, 0.05)), a4: N = sheen.mul(0.9).add(0.12);
  const pick = (x0: N, x1: N, x3: N, x4: N): N => select(mode.lessThan(0.5), x0, select(mode.lessThan(1.5), x1, select(mode.lessThan(3.5), x3, x4)));
  m.colorNode = pick(c0, c1, c3, c4).mul(shared.flash.mul(2).add(1)).mul(HANDS.bright);
  m.opacityNode = pick(a0, a1, a3, a4).mul(fade).clamp(0, 1);
  return m;
}

type Joint = { b: THREE.Object3D; q0: THREE.Quaternion; curl: THREE.Vector3; spread: THREE.Vector3; roll: THREE.Vector3 };
type Hand = ReturnType<typeof rig>;
/** Makes chains of the flat skeleton, and finds the hand's frame: where the fingers point (f), where the palm faces (p). */
function rig(gltf: { scene: THREE.Object3D }) {
  const root = gltf.scene; root.updateMatrixWorld(true); let mesh!: THREE.SkinnedMesh; root.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  const B = (n: string) => root.getObjectByName(n)!, W = (n: string) => B(n).getWorldPosition(new THREE.Vector3()), wrist = B("wrist");
  const f = W("middle-finger-tip").sub(W("middle-finger-phalanx-proximal")).normalize(), across = W("pinky-finger-phalanx-proximal").sub(W("index-finger-phalanx-proximal")).normalize();
  const p = new THREE.Vector3().crossVectors(f, across).normalize(); if (W("thumb-tip").sub(W("middle-finger-metacarpal")).dot(p) < 0) p.negate(); // the thumb rests in front of the palm
  const t = W("thumb-tip").sub(W("thumb-phalanx-proximal")).normalize(), curlAxis = new THREE.Vector3().crossVectors(f, p).normalize(), thumbAxis = new THREE.Vector3().crossVectors(t, p).normalize();
  const joint = (b: THREE.Object3D, axis: THREE.Vector3): Joint => { const qw = b.getWorldQuaternion(new THREE.Quaternion()).invert(); return { b, q0: b.quaternion.clone(), curl: axis.clone().applyQuaternion(qw), spread: p.clone().applyQuaternion(qw), roll: f.clone().applyQuaternion(qw) }; };
  const chain = (names: string[]) => { let parent = wrist; for (const n of names) { parent.attach(B(n)); parent = B(n); } root.updateMatrixWorld(true); };
  const fingers = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"].map(name => { const names = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"].map(s => `${name}-${s}`); chain(names); return names.slice(1, 4).map(n => joint(B(n), curlAxis)); });
  const tn = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"]; chain(tn); const thumb = tn.slice(0, 3).map(n => joint(B(n), thumbAxis));
  const own = { wrist: uniform(new THREE.Vector3()), along: uniform(new THREE.Vector3()), side: uniform(new THREE.Vector3()) };
  mesh.material = material(own); mesh.frustumCulled = false; mesh.renderOrder = 999; mesh.castShadow = mesh.receiveShadow = false;
  const hand = Math.sign(new THREE.Vector3().crossVectors(f, across).dot(p)), group = new THREE.Group(); group.add(root);
  return { group, mesh, fingers, thumb, f, p, across, hand, own, src: new THREE.Matrix4().makeBasis(f, p, f.clone().cross(p)), wristRest: W("wrist"), palmRest: W("middle-finger-phalanx-proximal").lerp(W("middle-finger-phalanx-intermediate"), 0.4) };
}

const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();
/** A pose: curl of each finger (index to pinky, radians at each joint), spread, the thumb's curl and how far it turns across the palm. */
function pose(h: Hand, o: { curl: number[]; spread?: number; thumb?: number; across?: number }) {
  const { curl, spread = 0, thumb = 0.3, across = 0.3 } = o;
  h.fingers.forEach((joints, i) => joints.forEach((j, k) => { j.b.quaternion.copy(j.q0).multiply(q.setFromAxisAngle(j.curl, curl[i] * [1, 1.15, 0.8][k])); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.spread, (1.3 - i) * spread * h.hand)); }));
  h.thumb.forEach((j, k) => { j.b.quaternion.copy(j.q0).multiply(q.setFromAxisAngle(j.curl, thumb * [0.4, 0.8, 1][k])); if (k === 0) j.b.quaternion.multiply(q2.setFromAxisAngle(j.roll, across)); });
}
/** Puts a hand before the eye: its wrist at `wrist`, fingers pointing `F`, palm facing `P` (all in the camera's space). */
function place(h: Hand, wrist: THREE.Vector3, F: THREE.Vector3, P: THREE.Vector3) {
  F = F.clone().normalize(); P = P.clone().sub(F.clone().multiplyScalar(P.dot(F))).normalize();
  h.group.quaternion.setFromRotationMatrix(m4.makeBasis(F, P, F.clone().cross(P)).multiply(h.src.clone().transpose()));
  h.group.position.copy(wrist).sub(h.wristRest.clone().applyQuaternion(h.group.quaternion));
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), mix3 = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t), smooth = (x: number) => x * x * (3 - 2 * x);

/** Loads the hands into `scene`; resolves to the system that moves them. */
export async function hands(scene: THREE.Scene): Promise<System> {
  const loader = new GLTFLoader(), [L, R] = (await Promise.all(["left", "right"].map(s => loader.loadAsync(new URL(`hands/${s}.glb`, location.href).href)))).map(rig);
  // They go with the camera: a group that is given the camera's matrix every frame.
  const view = new THREE.Group(); view.matrixAutoUpdate = false; view.add(L.group, R.group); scene.add(view);
  // What the right hand holds: a charge of light, and sparks round it.
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false }); glow.colorNode = (shared.b as N).mul(HANDS.bright).mul(4);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), glow); orb.renderOrder = 1000; orb.frustumCulled = false; view.add(orb);
  const spark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false }); spark.colorNode = (shared.a as N).mul(HANDS.bright).mul(2.5);
  const S = 90, sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.0011, 0), spark, S), seeds = Array.from({ length: S }, () => [Math.random() * 6.28, Math.random() * 6.28, 0.012 + Math.random() * 0.04, 0.6 + Math.random() * 2]);
  sparks.renderOrder = 1000; sparks.frustumCulled = false; view.add(sparks);

  const apply = () => { const l = LOOKS[HANDS.look]; shared.mode.value = l.mode; (shared.a.value as THREE.Color).set(l.a); (shared.b.value as THREE.Color).set(l.b); for (const h of [L, R]) { const m = h.mesh.material as THREE.MeshBasicNodeMaterial; m.wireframe = l.mode === 3; m.needsUpdate = true; } };
  apply();
  // The look's name shows for a moment when it changes.
  const label = document.createElement("div"); label.id = "look"; label.hidden = true; document.body.append(label); let hide = 0;
  let game: Game | undefined, cast = -9, clock = 0;
  const fire = () => { if (game && !game.paused && clock - cast > 0.45) cast = clock; };
  addEventListener("mousedown", e => { if (e.button === 0 && document.pointerLockElement) fire(); });
  addEventListener("keydown", e => {
    if (e.code !== "KeyV" || !game || game.paused) return;
    HANDS.look = (HANDS.look + 1) % LOOKS.length; localStorage.setItem("neon.hands", String(HANDS.look)); apply();
    label.textContent = `Hands · ${LOOKS[HANDS.look].name}`; label.hidden = false; clearTimeout(hide); hide = setTimeout(() => { label.hidden = true; }, 1400) as unknown as number;
  });
  let trigger = false, heading = NaN, tilt = 0; const sway = new THREE.Vector2(), last = new THREE.Vector3(); let pace = 0;

  return {
    update(dt: number, g: Game) {
      game = g; clock += dt; const t = clock;
      const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), rt = (pad?.buttons[7]?.value ?? 0) > 0.5; if (rt && !trigger) fire(); trigger = rt;
      // Sway: the hands lag behind a turn of the head, and settle.
      if (Number.isNaN(heading)) { heading = g.heading; tilt = g.tilt; last.copy(g.at); }
      const turn = g.heading - heading, nod = g.tilt - tilt; heading = g.heading; tilt = g.tilt; const k = 1 - Math.exp(-dt * 9);
      sway.x += (Math.max(-0.035, Math.min(0.035, -turn * 0.5)) - sway.x) * k; sway.y += (Math.max(-0.03, Math.min(0.03, -nod * 0.4)) - sway.y) * k;
      const speed = dt > 0 ? Math.hypot(g.at.x - last.x, g.at.z - last.z) / dt : 0; last.copy(g.at); pace += dt * Math.min(speed, 7) * 1.6; const step = Math.min(1, speed / 6) * 0.006, walk = Math.sin(pace) * step, walk2 = Math.abs(Math.cos(pace)) * step;
      const s = t - cast, push = s < 0 ? 0 : s < 0.09 ? smooth(s / 0.09) : s < 0.6 ? 1 - smooth((s - 0.09) / 0.51) : 0; shared.flash.value = push * 0.35;
      const b = Math.sin(t * 1.4) * 0.004 + walk2, b2 = Math.sin(t * 1.2 + 1) * 0.004 - walk2, idle = Math.sin(t * 2.1) * 0.05, off = v(sway.x + walk, sway.y, 0);
      place(R, mix3(v(0.15, -0.2 + b, -0.31), v(0.11, -0.15, -0.42), push).add(off), mix3(v(-0.2, 0.85, -0.5), v(-0.08, 0.95, -0.25), push), mix3(v(-0.45, 0.05, -1), v(-0.15, 0, -1), push));
      pose(R, { curl: [0.22, 0.3, 0.4, 0.5].map(c => (c + idle) * (1 - push) - 0.08 * push), spread: 0.12 + push * 0.12, thumb: 0.25 - push * 0.2, across: 0.35 - push * 0.3 });
      place(L, mix3(v(-0.19, -0.205 + b2, -0.34), v(-0.21, -0.24, -0.31), push).add(off), v(0.5, 0.55, -0.65), v(0.85, 0.15, -0.15));
      pose(L, { curl: [0.7, 0.85, 0.95, 1.05].map(c => c + idle * 0.5 + push * 0.2), spread: 0.04, thumb: 0.5, across: 0.4 });
      view.matrix.copy(g.camera.matrixWorld); view.updateMatrixWorld(true);
      for (const h of [L, R]) { h.own.wrist.value.copy(h.wristRest).applyMatrix4(h.group.matrixWorld); h.own.along.value.copy(h.f).transformDirection(h.group.matrixWorld); h.own.side.value.copy(h.across).transformDirection(h.group.matrixWorld); }
      orb.position.copy(R.palmRest).applyMatrix4(R.group.matrix).add(v3.copy(R.p).applyQuaternion(R.group.quaternion).multiplyScalar(0.045 + push * 0.3)); orb.scale.setScalar((1 + 0.15 * Math.sin(t * 9)) * (1 + push * 1.5)); orb.updateMatrix();
      for (let i = 0; i < S; i++) { const [a0, bb, r, sp] = seeds[i], u = a0 + t * sp; m4.makeTranslation(orb.position.x + Math.cos(u) * r * Math.sin(bb + t), orb.position.y + Math.sin(u * 1.3) * r, orb.position.z + Math.sin(u) * r * Math.cos(bb)); sparks.setMatrixAt(i, m4); }
      sparks.instanceMatrix.needsUpdate = true; view.updateMatrixWorld(true);
    },
  };
}
