// Rain Spear, the second spell: a spear made of the rain itself, deep-sea water at night (ultramarine, violet, a white-hot
// line in it), loosed from a bow of the same water (bow.ts). While it is drawn, the world slows, water winds into the arrow in
// ribbons as the right hand draws it back; let go, it flies straight along the view, through whatever it can, and stands a column of water where it lands.
// It draws with its own few meshes (spear, ribbons, hoops, spikes, columns, glints, drops, mist, ripples) and one light. It does
// not make a second `Effects`: that writes the picture's blast, glitch and heat every frame, and two would overwrite each other.
// Everything is made at the start and kept in the scene, so that nothing is compiled when the spell is first cast.
import * as THREE from "three/webgpu";
import { abs, attribute, dot, exp, float, floor as floorN, hash as hash0, mix, normalLocal, normalView, normalize, positionGeometry, positionLocal, positionView, positionWorld, pow, sin, smoothstep, step, time, uniform, uv, vec2, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { WARP } from "../picture.ts";
import { noise, rand } from "./effects.ts";
import { FX, HELD, KNOCK, SPELL, TARGETS, hit, impact, quake, inWall, type Target } from "./fx.ts";
import type { Game, System } from "./game.ts";
import { PREVIEW, RIGHT, SPEAR_GRAB, TINT } from "./hands.ts";
import { ARROW_DRAW, ARROW_FIT, ARROW_NOCK, BOW, BOW_GRIP, BOW_HOLD, BOW_RELEASE, BOW_STATE, arrowPlace, bowAxes, bowCast, bowMeshes, limb, stepBow, type Axes } from "./bow.ts";
import { IDLE_AT, SPEAR_IDLE, TWIRL, spearAt, twirlAngle, twirlSeconds } from "./idle.ts";
import { bowTwang, chains, chainsBreak, spearHiss, spearReady, spearStop, spearThrow, splash, whoosh } from "./sound.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const ME = 1; SPELL.count = Math.max(SPELL.count, 2);
const TAU = Math.PI * 2;

/** Flight: metres a second, and how far at most. */
const SPEED = 60, RANGE = 80;
/** How slow the world goes at a full gathering (FX.slow). */
const SLOW = 0.55;
/** How long the spear grows in flight, m, at a charge of 0 to 1. */
const lengthAt = (charge: number) => (0.45 + 1.05 * charge) * SPEAR_GRAB.length;
/** Its thickest radius (the blade's), m. */
const radiusNow = () => 0.025 * SPEAR_GRAB.thickness;
/** Which way it points before the hand has turned to hold it (camera's space). */
const READY = new THREE.Vector3(-0.27, 0.16, -0.95).normalize();

/** The colours, from one hue: the dark body, the glow round it, and what is almost white. */
const DEEP = new THREE.Color(), GLOW = new THREE.Color(), HIGH = new THREE.Color();
const uDeep = uniform(new THREE.Color()), uGlow = uniform(new THREE.Color()), uHigh = uniform(new THREE.Color());
function palette(hue: number) {
  const h = hue / 360;
  DEEP.setHSL(h, 1, 0.36); GLOW.setHSL((h + 0.028) % 1, 1, 0.52); HIGH.setHSL((h + 0.97) % 1, 0.9, 0.8);
  (uDeep.value as THREE.Color).copy(DEEP); (uGlow.value as THREE.Color).copy(GLOW); (uHigh.value as THREE.Color).copy(HIGH);
}
const deep: N = uDeep, glow: N = uGlow, high: N = uHigh;
/** How squarely a surface is seen: 1 face on, 0 at its edge. */
const facing = (): N => abs(dot(normalize(normalView as N), normalize((positionView as N).negate())));
/** Gone right before the eye, where it would fill the picture. */
const clearOfEye = (from: number, to: number): N => smoothstep(from, to, (positionView as N).z.negate());

/** The spear along +y from 0 (tail) to 1 (tip), 1 thick at its thickest: a finial, a slim shaft, a collar and a leaf of a blade. */
function spearShape() {
  const profile: [number, number][] = [[0, 0], [0.018, 0.42], [0.045, 0.16], [0.1, 0.27], [0.4, 0.33], [0.64, 0.38], [0.66, 0.9], [0.69, 0.34], [0.73, 0.7], [0.785, 1.45], [0.84, 1.18], [0.92, 0.55], [1, 0]];
  return new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), 20);
}
/** How far the spear has formed: from the grip both ways. `made` is what is there, `front` the bright edge of it. */
function forming(form: N, grip: N) {
  const y: N = (positionLocal as N).y, up: N = step(grip, y);
  const away: N = mix(grip.sub(y).div(grip.max(0.01)), y.sub(grip).div(float(1).sub(grip).max(0.01)), up);
  const lead: N = form.mul(1.06).sub(away), edge: N = lead.mul(13);
  return { made: smoothstep(0, 0.025, lead), front: exp(edge.mul(edge).negate()).mul(step(form, 0.999)) };
}
/** Water as deep as night: a dark sapphire body, violet at the rim, bands of light winding up it, a white-hot line within. */
function water(depthTest: boolean, form: N, grip: N) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, fog: false, side: THREE.FrontSide });
  const p: N = positionLocal, t: N = time, u: N = uv();
  m.positionNode = p.add((normalLocal as N).mul(sin(p.y.mul(46).sub(t.mul(17)).add(p.x.mul(3))).mul(0.09).add(sin(p.y.mul(19).sub(t.mul(9)).add(p.z.mul(4))).mul(0.07))));
  const f: N = facing(), rim: N = pow(float(1).sub(f).clamp(0, 1), 1.8), { made, front } = forming(form, grip);
  const flow: N = noise(vec2(u.x.mul(2), p.y.mul(2.6).sub(t.mul(1.9))), "g");
  const bands: N = pow(sin(u.x.mul(TAU * 2).add(p.y.mul(31)).sub(t.mul(12)).add(flow.mul(2.5))).mul(0.5).add(0.5), 5);
  const core: N = pow(f, 9), tip: N = smoothstep(0.86, 1, p.y);
  m.colorNode = deep.mul(bands.mul(1.3).add(flow.mul(0.2).add(0.12))).add(glow.mul(rim.mul(1.35).add(bands.mul(f).mul(0.5)))).add(high.mul(core.mul(1.15).add(front.mul(4)).add(tip.mul(1.1))));
  m.opacityNode = float(0.6).add(rim.mul(0.4)).add(bands.mul(0.3)).add(core).add(front).clamp(0, 1).mul(made).mul(clearOfEye(0.1, 0.3));
  return m;
}
/** A soft sheath of light round the spear, so that it is seen end on too. */
function sheath(depthTest: boolean, form: N, grip: N, most: number) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, blending: THREE.AdditiveBlending, fog: false });
  const y: N = (positionLocal as N).y;
  m.colorNode = glow.mul(0.6).add(deep);
  m.opacityNode = pow(facing(), 2.6).mul(most).mul(sin(y.mul(23).sub((time as N).mul(11))).mul(0.25).add(0.75)).mul(forming(form, grip).made).mul(clearOfEye(0.4, 1.6));
  return m;
}

/** A mesh that three must not cut into meshlets on the spot, that is always drawn, and so is compiled before it is wanted. */
const ready_ = <T extends THREE.Mesh>(m: T, order: number) => { m.onBeforeRender = () => {}; m.frustumCulled = false; m.renderOrder = order; m.castShadow = m.receiveShadow = false; return m; };
/** Instances that each have their own strength. */
function pool(geometry: THREE.BufferGeometry, most: number, color: N, soft: N, order: number) {
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(most), 1).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute("aFade", fade);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  m.colorNode = color; m.opacityNode = soft.mul(attribute("aFade", "float"));
  const mesh = ready_(new THREE.InstancedMesh(geometry, m, most), order); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < most; i++) mesh.setMatrixAt(i, zero);
  return { mesh, fade, most };
}

/** Ribbons of light that face the eye, filled anew every frame into one mesh (in the world, so the motion blur reads them right). */
function ribbons(most: number, pulse = 0.3) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(most * 6), tint = new Float32Array(most * 8), uvs = new Float32Array(most * 4), index = new Uint32Array(most * 6);
  const attr = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(tint, 4), new THREE.BufferAttribute(uvs, 2)];
  attr.forEach((a, i) => g.setAttribute(["position", "tint", "uv"][i], a.setUsage(THREE.DynamicDrawUsage)));
  const idx = new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage); g.setIndex(idx); g.setDrawRange(0, 6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const u: N = uv(), across: N = float(1).sub(abs(u.y.mul(2).sub(1))), t: N = attribute("tint", "vec4");
  const dash: N = sin(u.x.mul(17).sub((time as N).mul(23))).mul(pulse).add(0.8);
  m.colorNode = t.rgb.mul(dash).add(high.mul(pow(across, 8).mul(0.35)));
  m.opacityNode = pow(across, 1.4).mul(t.a).mul(dash);
  const mesh = ready_(new THREE.Mesh(g, m), 1001);
  const side = new THREE.Vector3(), tangent = new THREE.Vector3(), view = new THREE.Vector3(), prev = new THREE.Vector3(), next = new THREE.Vector3(), here = new THREE.Vector3();
  let points = 0, indices = 0;
  return {
    mesh,
    begin() { points = 0; indices = 0; },
    /** One ribbon of `n` points: `at(s)` for s from 0 to 1, with its half width and strength there. */
    strip(n: number, eye: THREE.Vector3, at: (s: number, out: THREE.Vector3) => void, width: (s: number) => number, alpha: (s: number) => number, color: THREE.Color, bright: number, long = 1) {
      if (points + n > most) return;
      for (let i = 0; i < n; i++) {
        const s = i / (n - 1), j = points + i; at(s, here); at(Math.max(0, s - 0.02), prev); at(Math.min(1, s + 0.02), next);
        tangent.subVectors(next, prev); view.subVectors(eye, here); const near = Math.min(1, Math.max(0, view.length() - 0.25) / 0.8);
        side.crossVectors(tangent, view).normalize().multiplyScalar(width(s));
        pos.set([here.x - side.x, here.y - side.y, here.z - side.z, here.x + side.x, here.y + side.y, here.z + side.z], j * 6);
        const a = alpha(s) * near; tint.set([color.r * bright, color.g * bright, color.b * bright, a, color.r * bright, color.g * bright, color.b * bright, a], j * 8);
        uvs.set([s * long, 0, s * long, 1], j * 4);
        if (i) { const v = (j - 1) * 2; index.set([v, v + 1, v + 3, v, v + 3, v + 2], indices); indices += 6; }
      }
      points += n;
    },
    end() {
      /* With nothing to show, one triangle of no size stays (sleep.ts then leaves the mesh out). Only what was filled goes to the GPU. */ const idle = !indices, was = g.userData.idle; g.userData.idle = idle;
      if (idle) { if (was) return; index.fill(0, 0, 6); indices = 6; }
      g.setDrawRange(0, indices); [points * 6, points * 8, points * 4, indices].forEach((n, i) => { const a = i < 3 ? attr[i] : idx; a.clearUpdateRanges(); if (n) a.addUpdateRange(0, n); else a.addUpdateRange(0, 6); a.needsUpdate = true; });
    },
  };
}

/** The thunder chains: seconds to run in and close, to come apart; a link's pitch (m); how many at once. */
const LOCK_IN = 0.16, BREAK = 0.95, PITCH = 0.162, LOCKS = 5, CHAINS = 6, LINKS = 40, MOTES = 700, ARCS = 7, KNOTS = 9, SKY = 18, WAKE = 20;
/** How long a blow of `power` holds, s. */ const holdFor = (power: number) => 1 + 1.5 * power;
/** White-blue lightning. */ const BOLT = new THREE.Color(0.5, 0.68, 1);
type Chain = { anchor: THREE.Vector3; turn: number; dir: number; h: number; tilt: number; rise: number; laps: number; seed: number; /** Filled each frame: where it meets the body, and its lengths. */ entry: number; straight: number; long: number };
type Lock = { on: boolean; target?: Target; centre: THREE.Vector3; ground: number; age: number; hold: number; power: number; broke: number; closed: boolean; count: number; R: number; cinch: number; next: number; chains: Chain[];
  /** The links as they come apart. */ p: Float32Array; v: Float32Array; q: Float32Array; spin: Float32Array; n: number; arcs: Float32Array; sky: Float32Array; wake: Float32Array };

/** A chain link: a ring of iron drawn out into an oval, long along y. */
function linkShape() {
  const g = new THREE.TorusGeometry(0.06, 0.025, 6, 12), p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (Math.abs(y) > 0.012) p.setY(i, y + Math.sign(y) * 0.045); }
  return g;
}

/** Spirit chains of iron and lightning that form out of motes, run from the ground and the air, close round a target, hold it, and come apart into light. All links are one draw, the motes another. */
function chainLocks(scene: THREE.Scene, eye: THREE.Vector3, floor: (x: number, z: number) => number, feel: { close(at: THREE.Vector3, power: number): void; open(at: THREE.Vector3): void; anchor(at: THREE.Vector3): void; wisp(at: THREE.Vector3, size: number): void }) {
  const MOST = LOCKS * CHAINS * LINKS;
  // Of the family of the spirit hands and the ghosts: a dark core seen partly through, a bright rim, light flowing in it, a flicker.
  // Per link: how charged, how far along, which chain, how much of it is there.
  const geometry = linkShape(), about = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute("aLink", about);
  const iron = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  {
    const a: N = attribute("aLink", "vec4"), f: N = facing(), rim: N = pow(float(1).sub(f).clamp(0, 1), 1.9), t: N = time, p: N = positionLocal;
    const run: N = pow(sin(a.y.mul(5.2).sub(t.mul(24)).add(a.z.mul(9))).mul(0.5).add(0.5), 14);
    const flow: N = pow(sin(a.y.mul(13).sub(t.mul(6.5)).add(p.x.mul(34)).add(sin(p.y.mul(31).add(t.mul(4))).mul(1.4))).mul(0.5).add(0.5), 7);
    const flick: N = hash(floorN(t.mul(22)).add(floorN(a.y.mul(6))).add(a.z.mul(91))).mul(0.3).add(0.75), band: N = smoothstep(0.3, 0.7, sin((positionWorld as N).y.mul(90).sub(t.mul(9))).mul(0.5).add(0.5)).mul(0.25).add(0.8);
    // Coming apart (and coming to be) it is there in blocks, fewer and fewer.
    const block: N = floorN(p.mul(48)), there: N = step(float(1).sub(a.w), hash(block.x.add(block.y.mul(61)).add(block.z.mul(269)).add(floorN(a.z.mul(97).add(a.y.mul(13)))).add(2048)).mul(0.999));
    iron.positionNode = p.add((normalLocal as N).mul(sin(p.y.mul(44).add(t.mul(11)).add(a.y.mul(7))).mul(0.0035)));
    iron.colorNode = deep.mul(0.012).add(glow.mul(rim.mul(a.x.mul(0.25).add(0.42)))).add(vec3(0.22, 0.04, 0.65).mul(pow(rim, 3))).add(deep.mul(flow.mul(0.9))).add(high.mul(flow.mul(f).mul(0.18)))
      .add(vec3(0.6, 0.95, 2.2).mul(run.mul(rim.add(0.2)).add(a.x.sub(1.1).max(0).mul(0.45)).add(pow(rim, 7).mul(0.25)))).mul(flick).mul(band);
    iron.opacityNode = float(0.46).add(rim.mul(0.45)).add(flow.mul(0.2)).add(run.mul(0.4)).clamp(0, 1).mul(a.w.sqrt()).mul(there).mul(clearOfEye(0.15, 0.9));
  }
  const links = ready_(new THREE.InstancedMesh(geometry, iron, MOST), 12); links.instanceMatrix.setUsage(THREE.DynamicDrawUsage); links.userData.threeRTTraced = false;
  const none = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < MOST; i++) links.setMatrixAt(i, none);
  const tone: N = sin((positionWorld as N).x.mul(7).add((positionWorld as N).y.mul(11))).mul(0.5).add(0.5);
  const motes = pool(new THREE.IcosahedronGeometry(1, 0), MOTES, mix(vec3(0.35, 0.8, 3.2), vec3(1.5, 0.45, 3), tone), float(1), 1003); motes.mesh.userData.threeRTTraced = false;
  const bolts = ribbons(LOCKS * (ARCS * KNOTS + SKY * 2 + CHAINS * WAKE));
  scene.add(links, motes.mesh, bolts.mesh);

  const list: Lock[] = Array.from({ length: LOCKS }, () => ({ on: false, centre: new THREE.Vector3(), ground: 0, age: 0, hold: 1, power: 0, broke: -1, closed: false, count: 4, R: 0.4, cinch: 0, next: 0,
    chains: Array.from({ length: CHAINS }, () => ({ anchor: new THREE.Vector3(), turn: 0, dir: 1, h: 0, tilt: 0, rise: 0, laps: 1, seed: Math.random(), entry: 0, straight: 1, long: 1 })),
    p: new Float32Array(CHAINS * LINKS * 3), v: new Float32Array(CHAINS * LINKS * 3), q: new Float32Array(CHAINS * LINKS * 4), spin: new Float32Array(CHAINS * LINKS * 3), n: 0, arcs: new Float32Array(ARCS * KNOTS * 3), sky: new Float32Array(SKY * 3), wake: new Float32Array(CHAINS * WAKE * 3) }));
  /** `fall`: m/s² down (below 0 it rises, as a spirit's mote does). */
  const bit = { p: new Float32Array(MOTES * 3), v: new Float32Array(MOTES * 3), age: new Float32Array(MOTES).fill(9), life: new Float32Array(MOTES), size: new Float32Array(MOTES), fall: new Float32Array(MOTES), drag: new Float32Array(MOTES) };
  let nextBit = 0, clock = 0, used = 0;
  const P = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), T = new THREE.Vector3(), SX = new THREE.Vector3(), SZ = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), M = new THREE.Matrix4(), UP = new THREE.Vector3();

  function put(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, fall: number, drag: number) {
    const k = nextBit, j = k * 3; nextBit = (nextBit + 1) % MOTES; bit.p[j] = x; bit.p[j + 1] = y; bit.p[j + 2] = z; bit.v[j] = vx; bit.v[j + 1] = vy; bit.v[j + 2] = vz; bit.age[k] = 0; bit.life[k] = life; bit.size[k] = size; bit.fall[k] = fall; bit.drag[k] = drag;
  }
  function sparks(at: THREE.Vector3, n: number, speed: number, up: number, life: number, size: number) {
    for (let i = 0; i < n; i++) { UP.set(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.25, 1)); put(at.x, at.y, at.z, UP.x, UP.y + up, UP.z, life * rand(0.5, 1.3), size * rand(0.6, 1.4), 9, 2.5); }
  }
  /** A mote that hangs and drifts up. */
  function wisp(at: THREE.Vector3, spread: number, speed: number, life: number, size: number) {
    put(at.x + rand(-spread, spread), at.y + rand(-spread, spread), at.z + rand(-spread, spread), rand(-speed, speed), rand(-speed, speed), rand(-speed, speed), life * rand(0.6, 1.3), size * rand(0.6, 1.5), -rand(0.4, 1.8), 2.2);
  }
  /** A mote that comes in to `at` from round about: what a link is made of. */
  function gather(at: THREE.Vector3, far: number, life: number, size: number) {
    UP.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(far * rand(0.5, 1)); put(at.x + UP.x, at.y + UP.y, at.z + UP.z, -UP.x / life, -UP.y / life, -UP.z / life, life, size, 0, 0);
  }
  /** Where each chain meets the body and how long it is, as the body and the slack are now. */
  function measure(l: Lock, c: Chain, R: number) {
    const dx = c.anchor.x - l.centre.x, dz = c.anchor.z - l.centre.z, far = Math.hypot(dx, dz);
    c.entry = Math.atan2(dz, dx) + c.dir * Math.acos(Math.min(0.95, R / (far || 1)));
    c.straight = Math.hypot(l.centre.x + Math.cos(c.entry) * R - c.anchor.x, l.centre.y + c.h - c.anchor.y, l.centre.z + Math.sin(c.entry) * R - c.anchor.z);
    c.long = c.straight + c.laps * TAU * R;
  }
  /** The point `s` metres along chain `c`, from its anchor: straight (sagging till it closes, humming after) to the body, then round it. */
  function path(l: Lock, c: Chain, R: number, s: number, out: THREE.Vector3) {
    if (s <= c.straight) {
      const u = s / c.straight, bow = Math.sin(Math.PI * u), since = Math.max(0, l.age - LOCK_IN), hum = Math.sin(clock * 61 + c.seed * 20) * (l.closed ? 0.12 * Math.exp(-since * 9) + 0.012 : 0);
      out.set(l.centre.x + Math.cos(c.entry) * R, l.centre.y + c.h, l.centre.z + Math.sin(c.entry) * R).sub(c.anchor).multiplyScalar(u).add(c.anchor);
      out.y += bow * (hum - 0.45 * (1 - l.cinch)); out.x += bow * hum * Math.cos(c.entry); out.z += bow * hum * Math.sin(c.entry);
      out.y = Math.max(out.y, l.ground + 0.04);
    } else {
      const round = (s - c.straight) / R, th = c.entry + c.dir * round;
      out.set(l.centre.x + Math.cos(th) * R, l.centre.y + c.h + c.tilt * Math.sin(round) + c.rise * round / (c.laps * TAU), l.centre.z + Math.sin(th) * R);
    }
    return out;
  }
  /** The turn of a link at `s`: long along the chain, every other one a quarter turn round. */
  function lie(l: Lock, c: Chain, R: number, s: number, i: number, out: THREE.Quaternion) {
    path(l, c, R, Math.max(0, s - 0.03), A); path(l, c, R, s + 0.03, B); T.subVectors(B, A).normalize();
    SX.crossVectors(T, Y); if (SX.lengthSq() < 1e-4) SX.set(1, 0, 0); SX.normalize(); SZ.crossVectors(SX, T);
    if (i % 2) { A.copy(SX); SX.copy(SZ); SZ.copy(A).negate(); }
    return out.setFromRotationMatrix(M.makeBasis(SX, T, SZ));
  }
  /** A jagged line of `n` points from a to b, into `into` at point `at`. */
  function jag(into: Float32Array, at: number, n: number, a: THREE.Vector3, b: THREE.Vector3, rough: number) {
    for (let i = 0; i < n; i++) { const u = i / (n - 1), r = i === 0 || i === n - 1 ? 0 : rough * (0.4 + 0.6 * Math.sin(Math.PI * u)), j = (at + i) * 3; into[j] = a.x + (b.x - a.x) * u + rand(-r, r); into[j + 1] = a.y + (b.y - a.y) * u + rand(-r, r); into[j + 2] = a.z + (b.z - a.z) * u + rand(-r, r); }
  }
  // One set of closures for every line of light: they read what these say.
  let line = list[0].arcs, first = 0, knots = KNOTS, wide = 0.02, shine = 1, tail = false;
  const along = (s: number, out: THREE.Vector3) => { const x = s * (knots - 1), i = Math.min(knots - 2, Math.floor(x)), f = x - i, j = (first + i) * 3; out.set(line[j] + (line[j + 3] - line[j]) * f, line[j + 1] + (line[j + 4] - line[j + 1]) * f, line[j + 2] + (line[j + 5] - line[j + 2]) * f); };
  const widthOf = (s: number) => wide * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(0.95, s * 0.9 + 0.05))), alphaOf = (s: number) => tail ? shine * s : shine;
  function stroke(data: Float32Array, at: number, n: number, width: number, alpha: number, color: THREE.Color, bright: number, fading = false) { line = data; first = at; knots = n; wide = width; shine = alpha; tail = fading; bolts.strip(n, eye, along, widthOf, alphaOf, color, bright); }

  /** It comes apart: each link drifts off on its own, thinning into motes and wisps. */
  function burst(l: Lock) {
    l.broke = 0; l.n = 0;
    for (let k = 0; k < l.count; k++) {
      const c = l.chains[k]; measure(l, c, l.R);
      for (let i = 0; i < LINKS; i++) {
        const s = (i + 0.5) * PITCH; if (s > c.long) break; const n = l.n++, j = n * 3;
        lie(l, c, l.R, s, i, Q); path(l, c, l.R, s, P); Q.toArray(l.q, n * 4); P.toArray(l.p, j);
        T.subVectors(P, l.centre).normalize().multiplyScalar(rand(0.6, 2.6)); l.v[j] = T.x + rand(-0.4, 0.4); l.v[j + 1] = T.y + rand(0, 1); l.v[j + 2] = T.z + rand(-0.4, 0.4);
        UP.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(1, 5)).toArray(l.spin, j);
        wisp(P, 0.05, 1, 0.8, 0.012);
        if (i % 9 === 4) feel.wisp(P, 0.16);
      }
    }
    feel.open(l.centre);
  }

  return {
    /** All chains and motes gone. */
    clear() { for (const l of list) { l.on = false; l.target = undefined; } bit.age.fill(9); bit.life.fill(0); this.update(0); },
    /** Chains `target` for a blow of `power`. One already chained has its chains closed afresh. */
    lock(target: Target, power: number) {
      const l = list.find(l => l.on && l.broke < 0 && l.target === target) ?? list.find(l => !l.on) ?? list.reduce((a, b) => a.age > b.age ? a : b);
      l.on = true; l.target = target; l.centre.copy(target.at); l.ground = floor(target.at.x, target.at.z); l.age = 0; l.hold = holdFor(power); l.power = power; l.broke = -1; l.closed = false; l.next = 0; l.cinch = 0;
      l.count = 4 + Math.round((CHAINS - 4) * power); l.R = 0.34 + (target.reach - 0.7) * 0.6;
      const base = rand(0, TAU);
      for (let k = 0; k < l.count; k++) {
        const c = l.chains[k], a = base + k / l.count * TAU + rand(-0.25, 0.25), air = k % 2 === 1, far = rand(1.7, 2.8);
        c.anchor.set(l.centre.x + Math.cos(a) * far, 0, l.centre.z + Math.sin(a) * far); c.anchor.y = air ? l.centre.y + rand(0.7, 1.7) : floor(c.anchor.x, c.anchor.z) + 0.03;
        c.turn = a; c.dir = k % 4 < 2 ? 1 : -1; c.h = -0.55 + 1.0 * (k / (l.count - 1)) + rand(-0.07, 0.07); c.tilt = rand(-0.2, 0.2); c.rise = rand(-0.2, 0.2); c.laps = rand(1.05, 1.35); c.seed = Math.random();
        for (let i = 0; i < 14; i++) gather(c.anchor, 0.7, rand(0.1, 0.22), rand(0.008, 0.02));
        feel.anchor(c.anchor);
      }
      chains(eye.distanceTo(target.at), power, LOCK_IN);
    },
    update(dt: number) {
      clock += dt; let n = 0;
      bolts.begin();
      for (const l of list) {
        if (!l.on) continue;
        l.age += dt;
        if (l.broke < 0) {
          if (l.target!.alive) l.centre.copy(l.target!.at);
          if (!l.target!.alive || l.age >= LOCK_IN + l.hold) burst(l);
        }
        if (l.broke >= 0) {
          l.broke += dt; if (l.broke >= BREAK) { l.on = false; l.target = undefined; continue; }
          const k = l.broke / BREAK, size = 1 - 0.45 * k, drag = Math.exp(-dt * 2.4), there = (1 - k) ** 1.3;
          for (let i = 0; i < l.n && n < MOST; i++, n++) {
            const j = i * 3;
            l.v[j] *= drag; l.v[j + 2] *= drag; l.v[j + 1] = l.v[j + 1] * drag + 1.6 * dt; l.p[j] += l.v[j] * dt; l.p[j + 1] += l.v[j + 1] * dt; l.p[j + 2] += l.v[j + 2] * dt;
            T.fromArray(l.spin, j); const turn = T.length(); Q.fromArray(l.q, i * 4).premultiply(Q2.setFromAxisAngle(T.divideScalar(turn || 1), turn * dt)).toArray(l.q, i * 4);
            links.setMatrixAt(n, M.compose(P.fromArray(l.p, j), Q, S.set(size, size * (1 + 0.5 * k), size)));
            about.array[n * 4] = 2 * (1 - k) + 0.3; about.array[n * 4 + 1] = i * PITCH; about.array[n * 4 + 2] = (i * 0.137) % 1; about.array[n * 4 + 3] = there;
            if (Math.random() < dt * 1.6 * (1 - k)) wisp(P, 0.05, 0.4, 0.6, 0.01);
          }
          continue;
        }
        // Running in, loose and wide; then it closes hard, bounces once, and holds.
        const run = Math.min(1, l.age / LOCK_IN), since = l.age - LOCK_IN;
        l.cinch = since < 0 ? run * run * run * 0.5 : 1;
        const loose = since < 0 ? 1.9 - 0.6 * run : 1 + 0.3 * Math.exp(-since * 16) * Math.cos(since * 38) + 0.025 * Math.sin(clock * 29) * Math.pow(Math.abs(Math.sin(clock * 7.3)), 3);
        const R = l.R * loose, ending = Math.max(0, (since - l.hold + 0.35) / 0.35);
        if (since >= 0 && !l.closed) {
          l.closed = true; feel.close(l.centre, l.power);
          sparks(l.centre, 40 + Math.round(40 * l.power), 7, 1.5, 0.55, 0.014);
          for (let i = 0; i < 30; i++) wisp(l.centre, 0.35, 2.2, 0.9, 0.013);
        }
        const charge = since < 0 ? 1.1 : 0.25 + 2.2 * Math.exp(-since * 8) + 0.9 * ending * (Math.sin(clock * 55) > 0 ? 1 : 0.2);
        const wake = since < 0 ? 1 : Math.max(0, 1 - since / 0.5);
        for (let k = 0; k < l.count; k++) {
          const c = l.chains[k]; measure(l, c, R);
          const head = c.long * Math.min(1, 1 - (1 - run) ** 2);
          for (let i = 0; i < LINKS && n < MOST; i++) {
            const s = (i + 0.5) * PITCH; if (s > head) break;
            // A link just made is thin and small, and fills in behind the head.
            const made = since < 0 ? Math.min(1, 0.15 + (head - s) / 1.4) : 1;
            lie(l, c, R, s, i, Q); path(l, c, R, s, P); links.setMatrixAt(n, M.compose(P, Q, S.setScalar(0.65 + 0.35 * made)));
            about.array[n * 4] = charge + (since < 0 && head - s < 0.5 ? 1.2 : 0); about.array[n * 4 + 1] = s; about.array[n * 4 + 2] = c.seed; about.array[n * 4 + 3] = made; n++;
            if (since >= 0 && Math.random() < dt * 0.35) wisp(P, 0.06, 0.25, 0.7, 0.008);
          }
          if (since < 0) { path(l, c, R, head, P); for (let i = 0; i < 2; i++) if (Math.random() < dt * 80) gather(P, 0.45, 0.14, 0.012); if (Math.random() < dt * 60) wisp(P, 0.1, 0.5, 0.5, 0.011); }
          // The afterglow where it ran: a soft wake that stays a moment.
          if (wake > 0) { for (let i = 0; i < WAKE; i++) { path(l, c, R, Math.max(0, head - 3 * (1 - i / (WAKE - 1))), P); P.toArray(l.wake, (k * WAKE + i) * 3); } stroke(l.wake, k * WAKE, WAKE, 0.09 + 0.04 * l.power, 0.24 * wake, k % 2 ? GLOW : DEEP, 1.3, true); }
        }
        // Small lightning that jumps along the chains, and from them to the street; drawn anew twenty times a second.
        l.next -= dt;
        if (l.next <= 0) {
          l.next = 0.05;
          for (let k = 0; k < ARCS; k++) {
            const c = l.chains[Math.floor(Math.random() * l.count)], s = rand(0, c.long - 0.3); path(l, c, R, s, A);
            if (k === 0) { A.copy(c.anchor); A.y += rand(0.25, 0.7); B.copy(c.anchor); B.x += rand(-0.7, 0.7); B.z += rand(-0.7, 0.7); B.y = floor(B.x, B.z) + 0.02; } else path(l, c, R, Math.min(c.long, s + rand(0.3, 1)), B);
            jag(l.arcs, k * KNOTS, KNOTS, A, B, 0.11);
            if (Math.random() < 0.3) sparks(A, 2, 2.5, 0.8, 0.35, 0.008);
          }
          // The strike from above as it closes.
          if (since >= 0 && since < 0.3) { A.copy(l.centre); A.y += 11; A.x += rand(-1.5, 1.5); A.z += rand(-1.5, 1.5); B.copy(l.centre); jag(l.sky, 0, SKY, A, B, 0.4); }
        }
        const lively = since < 0 ? 0.8 : Math.min(1, 0.5 + Math.exp(-since * 4) + ending);
        for (let k = 0; k < ARCS; k++) stroke(l.arcs, k * KNOTS, KNOTS, 0.012 + 0.016 * l.power, lively * (Math.random() < 0.25 ? 0.15 : 1), BOLT, 3.2);
        if (since >= 0 && since < 0.3) { const f = (1 - since / 0.3) * (Math.random() < 0.2 ? 0.3 : 1); stroke(l.sky, 0, SKY, (0.09 + 0.12 * l.power) * f, f, BOLT, 4); stroke(l.sky, 0, SKY, 0.45 * f, 0.35 * f, GLOW, 2); }
      }
      bolts.end();
      for (let i = n; i < used; i++) links.setMatrixAt(i, none);
      used = n; links.instanceMatrix.needsUpdate = true; about.needsUpdate = true;
      for (let k = 0; k < MOTES; k++) {
        const j = k * 3; if (bit.age[k] < bit.life[k]) bit.age[k] += dt;
        if (bit.age[k] >= bit.life[k]) { motes.mesh.setMatrixAt(k, none); motes.fade.array[k] = 0; continue; }
        const drag = Math.exp(-dt * bit.drag[k]); bit.v[j] *= drag; bit.v[j + 2] *= drag; bit.v[j + 1] = bit.v[j + 1] * (bit.fall[k] < 0 ? drag : 1) - bit.fall[k] * dt;
        P.set(bit.p[j] += bit.v[j] * dt, bit.p[j + 1] += bit.v[j + 1] * dt, bit.p[j + 2] += bit.v[j + 2] * dt);
        T.set(bit.v[j], bit.v[j + 1], bit.v[j + 2]); const speed = T.length(), w = bit.size[k] * Math.min(1, P.distanceTo(eye) / 1.5), u = bit.age[k] / bit.life[k];
        Q.setFromUnitVectors(Y, T.divideScalar(speed || 1)); motes.mesh.setMatrixAt(k, M.compose(P, Q, S.set(w * 0.7, w * (1 + Math.min(8, speed)), w * 0.7))); motes.fade.array[k] = Math.min(1, u * 6) * (1 - u) * (0.75 + 0.25 * Math.sin(clock * 30 + k));
      }
      motes.mesh.instanceMatrix.needsUpdate = true; motes.fade.needsUpdate = true;
    },
  };
}

/** A drop is falling (or thrown), braking to hang in the air, on its way into the arrow, or into the forming bow (its `v` then says where). */
const FREE = 0, HANG = 1, IN = 2, BOUND = 3;
type Drop = { on: boolean; mode: number; p: THREE.Vector3; v: THREE.Vector3; from: THREE.Vector3; age: number; life: number; size: number; fall: number; drag: number; swirl: number; /** The ground under it, looked up once, as it first comes down. */ ground: number };
type Puff = { on: boolean; p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; most: number };
type Ripple = { on: boolean; p: THREE.Vector3; age: number; life: number; size: number; most: number };
/** A ring of water in the air, square to `dir`, running out from `from` to `to` metres across. */
type Hoop = { on: boolean; p: THREE.Vector3; dir: THREE.Vector3; age: number; life: number; from: number; to: number; most: number };
type Spike = { turn: number; far: number; high: number; wide: number; wait: number; burst: boolean };
type Burst = { on: boolean; p: THREE.Vector3; age: number; power: number; spikes: Spike[] };
type Flash = { p: THREE.Vector3; age: number; life: number; size: number };
type Shot = { mesh: THREE.Mesh; on: boolean; head: THREE.Vector3; dir: THREE.Vector3; from: THREE.Vector3; power: number; gone: number; broke: number; left: number; struck: Set<Target>; /** Its trail: how much is left of it once the spear is gone. */ trail: number; ringAt: number };

export async function rainSpear(town: Town): Promise<System> {
  const { scene, camera, net } = town; const pushed = new THREE.Vector3();
  const floor = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  palette(SPEAR_GRAB.hue);

  // The spear: in the hand (over it, forming), and in flight.
  const geometry = spearShape(), uForm = uniform(1), uGrip = uniform(0.4);
  const held = ready_(new THREE.Mesh(geometry, water(false, uForm, uGrip)), 1002); held.scale.setScalar(1e-4); scene.add(held);
  const heldSheath = ready_(new THREE.Mesh(geometry, sheath(false, uForm, uGrip, 0.14)), 1001); heldSheath.scale.set(2.6, 1.02, 2.6); held.add(heldSheath);
  const flyMaterial = water(true, float(1), float(0.5)), flySheath = sheath(true, float(1), float(0.5), 0.4);
  const shots: Shot[] = Array.from({ length: 4 }, () => {
    const mesh = ready_(new THREE.Mesh(geometry, flyMaterial), 996); mesh.scale.setScalar(1e-4); scene.add(mesh);
    const s = ready_(new THREE.Mesh(geometry, flySheath), 996); s.scale.set(3.6, 1.06, 3.6); mesh.add(s);
    return { mesh, on: false, head: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), from: new THREE.Vector3(), power: 0, gone: 0, broke: 0, left: 0, struck: new Set<Target>(), trail: 0, ringAt: 0 };
  });

  const DROPS = 1800, MIST = 240, RIPPLES = 14, ORBIT = 34, HOOPS = 24, HELD_HOOPS = 4, BURSTS = 3, SPIKES = 12, FLASHES = 6, GLINTS = 1 + 4 + FLASHES;
  const drops = pool(new THREE.IcosahedronGeometry(1, 0), DROPS + ORBIT, glow.mul(1.1).add(high.mul(0.4)), float(1), 1003);
  const round: N = (uv() as N).sub(0.5).length().mul(2);
  const mist = pool(new THREE.PlaneGeometry(2, 2), MIST, deep.mul(0.9).add(glow.mul(0.7)).add(high.mul(0.08)), pow(float(1).sub(round).clamp(0, 1), 1.7), 995);
  const band: N = round.sub(0.82).div(0.13), inner: N = round.sub(0.5).div(0.07);
  const ripples = pool(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), RIPPLES, glow.mul(1.4).add(high.mul(0.2)), float(1).sub(band.mul(band)).clamp(0, 1).add(float(1).sub(inner.mul(inner)).clamp(0, 1).mul(0.45)).clamp(0, 1), 988);
  // Hoops: thin rings of water, rough with light that runs round them.
  const around: N = sin((uv() as N).x.mul(TAU * 5).sub((time as N).mul(19))).mul(0.35).add(0.65);
  const hoops = pool(new THREE.TorusGeometry(1, 0.034, 5, 64), HOOPS, glow.mul(1.3).add(deep).add(high.mul(pow(facing(), 4).mul(0.6))), around.mul(clearOfEye(0.25, 0.9)), 1000);
  // Spikes that erupt round where it lands, and the column of water in the middle.
  const su: N = uv();
  const spikeRim: N = pow(float(1).sub(facing()).clamp(0, 1), 1.5);
  const spikes = pool(new THREE.LatheGeometry([[1, 0], [0.62, 0.16], [0.4, 0.45], [0.18, 0.75], [0, 1]].map(([r, y]) => new THREE.Vector2(r, y)), 9), BURSTS * SPIKES,
    deep.mul(1.6).add(glow.mul(spikeRim.mul(3))).add(high.mul(smoothstep(0.55, 1, (positionGeometry as N).y).mul(2))), spikeRim.mul(0.7).add(0.3), 992);
  const streak: N = noise(vec2(su.x.mul(3), su.y.mul(1.6).sub((time as N).mul(2.6))), "g").mul(0.5).add(0.5), grain: N = noise(vec2(su.x.mul(7), su.y.mul(3).sub((time as N).mul(4.1))), "r").mul(0.5).add(0.5);
  const columns = pool(new THREE.LatheGeometry([[1.7, 0], [0.8, 0.07], [0.55, 0.25], [0.45, 0.55], [0.62, 0.78], [0.5, 0.9], [0.06, 1]].map(([r, y]) => new THREE.Vector2(r, y)), 24), BURSTS * 2,
    deep.mul(1.3).add(glow.mul(streak.mul(2.2))).add(high.mul(pow(grain, 4).mul(3))), smoothstep(0.3, 0.7, streak.mul(0.6).add(grain.mul(0.4))).mul(0.75).add(0.3).mul(float(1).sub((positionGeometry as N).y.mul(0.85))).mul(clearOfEye(0.5, 2)), 993);
  // Glints: a star of light, facing the eye.
  const q: N = (uv() as N).sub(0.5).mul(2);
  const ray = (a: N, b: N): N => exp(abs(a).mul(-34)).mul(float(1).sub(abs(b)).clamp(0, 1).pow(2));
  const halo: N = exp(q.length().mul(-7));
  const glints = pool(new THREE.PlaneGeometry(2, 2), GLINTS, high.mul(1.5).mul(halo.add(ray(q.x, q.y)).add(ray(q.y, q.x))).add(glow.mul(1.2)), ray(q.x, q.y).add(ray(q.y, q.x)).add(halo.mul(1.3)).clamp(0, 1), 1004);
  const trails = ribbons(900), strung = ribbons(160, 0.04), bow = bowMeshes(deep, glow, high);
  scene.add(bow.mesh, strung.mesh); strung.mesh.renderOrder = 998; HELD.push(bow.mesh, strung.mesh, held);
  scene.add(drops.mesh, mist.mesh, ripples.mesh, hoops.mesh, spikes.mesh, columns.mesh, glints.mesh, trails.mesh);
  // There from the start, dark: a light that comes and goes would make every material of the city again.
  const light = new THREE.PointLight(GLOW, 0, 24, 2); light.castShadow = false; scene.add(light); let flash = 0;

  const dropList: Drop[] = Array.from({ length: DROPS }, () => ({ on: false, mode: FREE, p: new THREE.Vector3(), v: new THREE.Vector3(), from: new THREE.Vector3(), age: 0, life: 1, size: 0.01, fall: 9.8, drag: 0, swirl: 0, ground: NaN }));
  const puffs: Puff[] = Array.from({ length: MIST }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, size: 0.1, grow: 0, most: 0 }));
  const rings: Ripple[] = Array.from({ length: RIPPLES }, () => ({ on: false, p: new THREE.Vector3(), age: 0, life: 1, size: 1, most: 1 }));
  const hoopList: Hoop[] = Array.from({ length: HOOPS - HELD_HOOPS }, () => ({ on: false, p: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), age: 0, life: 1, from: 0, to: 1, most: 1 }));
  const bursts: Burst[] = Array.from({ length: BURSTS }, () => ({ on: false, p: new THREE.Vector3(), age: 0, power: 0, spikes: Array.from({ length: SPIKES }, () => ({ turn: 0, far: 1, high: 1, wide: 0.1, wait: 0, burst: false })) }));
  const flashes: Flash[] = Array.from({ length: FLASHES }, () => ({ p: new THREE.Vector3(), age: 1, life: 1, size: 0 }));
  const orbits = Array.from({ length: ORBIT }, () => ({ at: Math.random(), turn: rand(0, 6.28), speed: rand(3, 9), far: rand(1.5, 3.4), size: rand(0.0016, 0.0036) }));
  let nextDrop = 0, nextPuff = 0, nextRing = 0, nextHoop = 0, nextBurst = 0, nextFlash = 0;
  /** A new drop (the oldest gives way). Its speed is set by the caller. */
  function drop(mode: number, x: number, y: number, z: number, size: number, life: number, fall = 9.8, drag = 0.4) {
    const d = dropList[nextDrop]; nextDrop = (nextDrop + 1) % DROPS;
    d.on = true; d.mode = mode; d.p.set(x, y, z); d.from.copy(d.p); d.v.set(0, 0, 0); d.age = 0; d.life = life; d.size = size; d.fall = fall; d.drag = drag; d.swirl = rand(0, 6.28); d.ground = NaN; return d;
  }
  /** `n` drops thrown from `at`, all ways but more up than down. */
  function burstDrops(at: THREE.Vector3, n: number, speed: number, up: number, size: number, life: number) {
    for (let i = 0; i < n; i++) { const d = drop(FREE, at.x, at.y, at.z, size * rand(0.5, 1.3), life * rand(0.5, 1.2)); d.v.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); d.v.y += up * rand(0.3, 1); }
  }
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  /** Two directions square to `n` and to each other, in e1 and e2. */
  function square(n: THREE.Vector3) { e1.crossVectors(n, Math.abs(n.y) < 0.95 ? Y : Z).normalize(); e2.crossVectors(n, e1); }
  /** `n` drops flung out sideways from a line along `dir` at `at`. */
  function ringDrops(at: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, size: number, life: number, from = 0.05) {
    square(dir);
    for (let i = 0; i < n; i++) { const u = rand(0, TAU), c = Math.cos(u), s = Math.sin(u), x = e1.x * c + e2.x * s, y = e1.y * c + e2.y * s, z = e1.z * c + e2.z * s, k = speed * rand(0.6, 1.2), d = drop(FREE, at.x + x * from, at.y + y * from, at.z + z * from, size * rand(0.6, 1.3), life * rand(0.6, 1.2), 3, 3); d.v.set(x * k, y * k, z * k).addScaledVector(dir, rand(0, speed * 0.4)); }
  }
  function puff(at: THREE.Vector3, size: number, grow: number, life: number, most: number, speed: number, up = 0) {
    const p = puffs[nextPuff]; nextPuff = (nextPuff + 1) % MIST; p.on = true; p.p.copy(at); p.v.set(rand(-1, 1), rand(-0.2, 0.6), rand(-1, 1)).multiplyScalar(speed); p.v.y += up; p.age = 0; p.life = life; p.size = size; p.grow = grow; p.most = most;
  }
  function ripple(at: THREE.Vector3, size: number, life: number, most: number, delay = 0) {
    const r = rings[nextRing]; nextRing = (nextRing + 1) % RIPPLES; r.on = true; r.p.set(at.x, floor(at.x, at.z) + 0.05, at.z); r.age = -delay; r.life = life; r.size = size; r.most = most;
  }
  function hoop(at: THREE.Vector3, dir: THREE.Vector3, from: number, to: number, life: number, most: number, delay = 0) {
    const h = hoopList[nextHoop]; nextHoop = (nextHoop + 1) % hoopList.length; h.on = true; h.p.copy(at); h.dir.copy(dir); h.from = from; h.to = to; h.age = -delay; h.life = life; h.most = most;
  }
  function glint(at: THREE.Vector3, size: number, life: number) {
    const f = flashes[nextFlash]; nextFlash = (nextFlash + 1) % FLASHES; f.p.copy(at); f.age = 0; f.life = life; f.size = size;
  }

  const locks = chainLocks(scene, camera.position, floor, {
    anchor: at => glint(at, 0.55, 0.22),
    close: (at, power) => {
      quake(camera.position, at, 0.55 + 0.4 * power, 30); hit(camera.position, at, 0.4 + 0.35 * power, 0.035 + 0.035 * power, 30);
      light.position.copy(at).y += 0.6; flash = Math.max(flash, 130 + 170 * power); glint(at, 1 + 0.9 * power, 0.2);
    },
    open: at => { chainsBreak(camera.position.distanceTo(at)); glint(at, 1.2, 0.25); light.position.copy(at); flash = Math.max(flash, 130); },
    wisp: (at, size) => puff(at, size, 0.45, rand(0.6, 1.1), 0.13, 0.3, 0.55),
  });

  const eye = camera.position, grip = new THREE.Vector3(), axis = new THREE.Vector3(), tail = new THREE.Vector3(), tip = new THREE.Vector3(), kept = READY.clone(), shaft = new THREE.Vector3(), turn = new THREE.Euler(0, 0, 0, "ZYX");
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), dir = new THREE.Vector3(), scale = new THREE.Vector3(), quat = new THREE.Quaternion(), spin = new THREE.Quaternion(), matrix = new THREE.Matrix4(), camQ = new THREE.Quaternion(), camInv = new THREE.Quaternion();
  const camX = new THREE.Vector3(), camY = new THREE.Vector3(), camZ = new THREE.Vector3(), from = new THREE.Vector3(), color = new THREE.Color();
  /** Where the twirled spear is in the right hand: its tail, the way it points. */
  function hold(length: number, charge: number) {
    grip.copy(FX.palm);
    if (RIGHT.side.lengthSq() < 0.5) axis.copy(kept).applyQuaternion(camQ);
    else {
      const DEG = Math.PI / 180, r = SPEAR_GRAB.shaft; turn.set(r.x * DEG, r.y * DEG, r.z * DEG); shaft.set(0, 0, 1).applyEuler(turn);
      axis.set(0, 0, 0).addScaledVector(RIGHT.palm, shaft.x).addScaledVector(RIGHT.along, shaft.y).addScaledVector(RIGHT.side, shaft.z);
      // While the hand is still on its way up, the spear already points ahead.
      const k = Math.min(1, charge * 1.3); b.copy(READY).applyQuaternion(camQ); axis.lerpVectors(b, axis.normalize(), k * k * (3 - 2 * k)).normalize();
      kept.copy(axis).applyQuaternion(camInv.copy(camQ).invert());
    }
    tail.copy(grip).addScaledVector(axis, -SPEAR_GRAB.grip * length);
  }

  /** Where the view points: at a target near the line of sight, else where it meets the ground, else as far as the spear goes. */
  function aim(out: THREE.Vector3) {
    camera.getWorldDirection(dir); let best: Target | undefined, score = Infinity;
    for (const t of TARGETS) { if (!t.alive) continue; a.subVectors(t.at, eye); const d = a.length(), along = a.dot(dir); if (along < 0 || d > RANGE) continue; const off = a.addScaledVector(dir, -along).length(), room = t.reach + d * 0.04; if (off > room) continue; const s = off / room + d * 0.012; if (s < score) { score = s; best = t; } }
    /* One in flight is led: aimed where it will be as the arrow gets there. */ if (best) return best.vel ? out.copy(best.at).addScaledVector(best.vel, best.at.distanceTo(eye) / SPEED) : out.copy(best.at);
    for (let s = 1.5; s < RANGE; s += 0.4) { out.copy(eye).addScaledVector(dir, s); if (out.y <= floor(out.x, out.z)) return out; }
    return out.copy(eye).addScaledVector(dir, RANGE);
  }

  /* For testing. */ (globalThis as any).NEON_SPEAR = shots;
  /* Every shot through the bow, in turn (bow.ts keeps one let go while another waits). */ FX.casts.push(power => { if (SPELL.current !== ME) return; bowCast(power); FX.busy = Math.max(FX.busy, 2); });
  /** The arrow on the string: its nock and the way it points (world), from where the hands are. */
  const arrow = { tail: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, -1) };
  function aimArrow() {
    bowAxes(); arrowPlace(BOW_STATE.draw, arrow.tail, arrow.axis);
    arrow.tail.applyMatrix4(camera.matrixWorld); arrow.axis.transformDirection(camera.matrixWorld);
  }

  function launch(power: number) {
    const s = shots.find(x => !x.on && x.trail <= 0) ?? shots.find(x => !x.on) ?? shots[0]; const length = BOW.arrow; aimArrow(); tail.copy(arrow.tail); axis.copy(arrow.axis);
    spearThrow(power); bowTwang(power);
    aim(c); s.on = true; s.power = power; s.gone = 0; s.broke = 1.5; s.ringAt = 3.5; s.trail = 1; s.left = 1 + Math.floor(3 * power + 1e-6); s.struck.clear();
    s.head.copy(tail).addScaledVector(axis, length); s.dir.subVectors(c, s.head); if (s.dir.lengthSq() < 0.25) camera.getWorldDirection(s.dir); s.dir.normalize(); s.from.copy(s.head);
    // The air breaks where it leaves: rings square to the throw, spray and mist flung out sideways.
    // (Well out from the bow, which is just before the eye, so that neither the rings nor the flash fill the picture.)
    a.copy(s.head).addScaledVector(s.dir, 1.6);
    hoop(a, s.dir, 0.05, 0.25 + 0.3 * power, 0.3, 0.55); hoop(a, s.dir, 0.03, 0.12 + 0.18 * power, 0.24, 0.45, 0.05);
    b.copy(a).addScaledVector(s.dir, 1.4); hoop(b, s.dir, 0.1, 0.4 + 0.55 * power, 0.35, 0.4, 0.03);
    ringDrops(a, s.dir, 40 + Math.round(60 * power), 3 + 3 * power, 0.006, 0.45, 0.15);
    for (let i = 0; i < 6; i++) puff(a, 0.07, 0.8, 0.35, 0.14, 1.2);
    if (power > 0.6) glint(a, 0.2 * power, 0.16);
    // The recoil, as it leaves (the aim is already taken): a small jerk of the eye and a short shake, the world held for a few frames.
    /* A quick shot jolts just a little; a charged release far more. */ const full = BOW_STATE.lastFlat || power < 0.45 ? 0 : (power - 0.45) / 0.55, flatKick = BOW_STATE.lastFlat ? BOW.flatKick : 1; FX.kick.pitch = (BOW.recoil * flatKick + (BOW.recoilFull - BOW.recoil) * full) * Math.PI / 180; FX.kick.yaw = 0; FX.kick.age = 0; FX.shake = Math.max(FX.shake, BOW.shake + (BOW.shakeFull - BOW.shake) * full); FX.stop = Math.max(FX.stop, 0.035 + 0.045 * power); FX.busy = Math.max(FX.busy, 2);
    /* And the archer is pushed back along the ground (a shove dies away at 6 per second: so many metres is six times as fast). */ { camera.getWorldDirection(pushed); pushed.y = 0; if (pushed.lengthSq() > 1e-6) { pushed.normalize(); const m = BOW.pushBack * flatKick + (BOW.pushBackFull - BOW.pushBack) * full; KNOCK.addScaledVector(pushed, -6 * m); } }
  }

  /** The end of a flight, at `at`: a column of water, spikes out of the ground, a crown, rings and spray; in the air, only a burst. */
  function land(s: Shot, at: THREE.Vector3, ground: boolean, break_ = true) {
    const P = s.power; s.on = false; s.mesh.scale.setScalar(1e-4);
    splash(eye.distanceTo(at), P); hit(eye, at, 0.3 + 0.55 * P, P > 0.5 ? 0.04 + 0.05 * P : 0, 16);
    light.position.copy(at).y += 1.2; flash = 140 + 320 * P;
    if (break_) FX.breakAt?.(at.clone(), 0.6 + 0.6 * P, P);
    a.copy(at); a.y += ground ? 0.5 : 0; glint(a, 0.8 + 1.1 * P, 0.22);
    if (ground) {
      const u0 = rand(0, TAU), R = 0.55 + 0.9 * P, burst = bursts[nextBurst]; nextBurst = (nextBurst + 1) % BURSTS;
      burst.on = true; burst.p.copy(at); burst.age = 0; burst.power = P;
      burst.spikes.forEach((k, i) => { k.turn = u0 + i / SPIKES * TAU + rand(-0.15, 0.15); k.far = R * rand(0.7, 1.35); k.high = rand(0.5, 1.25) * (0.5 + 0.9 * P); k.wide = rand(0.07, 0.13) * (0.7 + 0.6 * P); k.wait = 0.03 + k.far * 0.07 + rand(0, 0.04); k.burst = false; });
      // A crown of water thrown outward, a geyser in the middle, and spray that hangs.
      const n = 90 + Math.round(230 * P);
      for (let i = 0; i < n; i++) { const u = rand(0, TAU), out = rand(1.5, 4.2) * (0.7 + P), d = drop(FREE, at.x + Math.cos(u) * 0.2, at.y + 0.08, at.z + Math.sin(u) * 0.2, rand(0.008, 0.022) * (0.8 + 0.5 * P), rand(0.5, 1.1)); d.v.set(Math.cos(u) * out, rand(1.5, 5) * (0.7 + 0.6 * P), Math.sin(u) * out); }
      for (let i = 0; i < 40 + Math.round(110 * P); i++) { const d = drop(FREE, at.x + rand(-0.18, 0.18), at.y + rand(0.1, 1.2), at.z + rand(-0.18, 0.18), rand(0.012, 0.032), rand(0.7, 1.5)); d.v.set(rand(-0.9, 0.9), rand(4, 11) * (0.55 + 0.55 * P), rand(-0.9, 0.9)); }
      // Drops that are stopped in the air, and hang there.
      for (let i = 0; i < 60 + Math.round(120 * P); i++) { const d = drop(FREE, at.x, at.y + 0.3, at.z, rand(0.006, 0.014), rand(0.9, 1.8), 0.9, 4.5); d.v.set(rand(-1, 1), rand(-0.1, 1.3), rand(-1, 1)).multiplyScalar((3 + 6 * P) * rand(0.5, 1)); }
      for (let i = 0; i < 18 + Math.round(26 * P); i++) { a.set(at.x + rand(-0.7, 0.7), at.y + rand(0.1, 0.7), at.z + rand(-0.7, 0.7)); puff(a, rand(0.25, 0.55), 1.5, rand(0.6, 1.3), 0.06, 1.5 + P, 0.6); }
      for (let i = 0; i < 8; i++) { a.set(at.x, at.y + 0.4 + i * (0.25 + 0.2 * P), at.z); puff(a, 0.25, 0.7, rand(0.5, 1), 0.1, 0.3, 0.8); }
      ripple(at, 3.2 + 3.8 * P, 0.45, 0.6); ripple(at, 1.8 + 2.8 * P, 0.75, 0.85, 0.08); ripple(at, 1.1 + 1.8 * P, 0.85, 0.6, 0.2); ripple(at, 0.7 + 1.1 * P, 1, 0.45, 0.36);
      a.copy(at).y += 0.18; hoop(a, Y, 0.2, 2.3 + 2.7 * P, 0.42, 0.6); a.y += 0.5 + 0.7 * P; hoop(a, Y, 0.15, 0.8 + P, 0.4, 0.7, 0.08);
    } else {
      burstDrops(at, 80 + Math.round(120 * P), 7, 1, 0.014, 0.9); ringDrops(at, s.dir, 60, 5, 0.01, 0.6); hoop(at, s.dir, 0.1, 1.2 + P, 0.4, 0.9); for (let i = 0; i < 14; i++) puff(at, 0.3, 1.4, 0.7, 0.1, 1.4);
    }
  }

  function fly(s: Shot, dt: number) {
    const step_ = Math.min(SPEED * dt, RANGE - s.gone), radius = 0.6 + 0.6 * s.power;
    // In short pieces, so that nothing is stepped over in a long frame.
    for (let done = 0; done < step_ && s.on;) {
      const piece = Math.min(0.5, step_ - done); done += piece; a.copy(s.head); s.head.addScaledVector(s.dir, piece); s.gone += piece;
      // What it goes through.
      for (const t of TARGETS) {
        if (!s.on || !t.alive || s.struck.has(t)) continue; const k = Math.max(0, Math.min(piece, b.subVectors(t.at, a).dot(s.dir))); b.copy(a).addScaledVector(s.dir, k);
        if (b.distanceTo(t.at) > t.reach) continue;
        s.struck.add(t); const at = b.clone(); t.bind?.(LOCK_IN + holdFor(s.power), eye.clone()); t.struck(s.power, at, eye.clone()); if (t.bind && t.alive) locks.lock(t, s.power);
        /* Armour: the arrow goes no further. */ if (t.stops?.()) { hit(eye, at, 0.4, 0.04, 30); land(s, at, false); break; }
        hit(eye, at, 0.6 + 0.35 * s.power, 0.05 + 0.05 * s.power, 30); quake(eye, at, 0.5 + 0.5 * s.power, 30);
        burstDrops(at, 40, 4.5, 1.5, 0.012, 0.6); ringDrops(at, s.dir, 36, 5, 0.01, 0.5); hoop(at, s.dir, 0.1, 0.9 + 0.5 * s.power, 0.3, 1); glint(at, 0.5 + 0.5 * s.power, 0.2); for (let i = 0; i < 4; i++) puff(at, 0.2, 1.1, 0.45, 0.16, 0.8); splash(eye.distanceTo(at), s.power * 0.4);
        // A full one through something: the picture goes to black and white for a few frames.
        if (s.power >= 0.99) { c.copy(at).project(camera); impact(3, new THREE.Vector2((c.x + 1) / 2, (1 - c.y) / 2)); }
        if (--s.left <= 0) { land(s, at, false); }
      }
      if (!s.on) return;
      // A lit board in the way bursts, and the shot ends there; so does a wall, which blows out.
      { const met = FX.boardLine?.(a, s.head, s.power); if (met) { s.head.copy(met); land(s, met, false); return; } }
      if (inWall(net, s.head)) { c.copy(s.head); FX.wallAt?.(c, a, s.power); land(s, c, false); return; }
      const ground = floor(s.head.x, s.head.z);
      if (s.head.y <= ground) { c.copy(s.head).setY(ground); s.gone -= piece; s.head.copy(c); land(s, c, true); s.gone += piece; return; }
      // Cars and street things: spaced so that each is struck about once; only low down, where they are.
      if (s.gone >= s.broke && s.head.y - ground < 2.4) { s.broke = s.gone + radius * 2.2; FX.breakAt?.(s.head.clone(), radius, s.power); }
      // Mist left behind, and the rain it passes is blasted outward.
      puff(a, 0.1 + 0.14 * s.power, 0.8, rand(0.3, 0.65), 0.15, 0.25);
      ringDrops(a, s.dir, 6, 3.5 + 3.5 * s.power, 0.007, 0.45, 0.1);
      for (let i = 0; i < 2; i++) { const k = rand(0, piece), d = drop(FREE, a.x + s.dir.x * k + rand(-0.1, 0.1), a.y + s.dir.y * k + rand(-0.1, 0.1), a.z + s.dir.z * k + rand(-0.1, 0.1), rand(0.004, 0.01), rand(0.25, 0.6), 6, 2); d.v.copy(s.dir).multiplyScalar(rand(4, 12)); }
      if (s.gone >= s.ringAt) { s.ringAt += 5; hoop(s.head, s.dir, 0.08, 0.35 + 0.35 * s.power, 0.3, 0.45); }
    }
    if (!s.on) return;
    if (s.gone >= RANGE - 1e-3) { land(s, s.head, false, false); return; }
    // The spear itself: longer and thicker than in the hand, drawn out as it leaves it.
    const length = BOW.arrow + (lengthAt(s.power) * Math.min(2.2, 1 + s.gone / 6) - BOW.arrow) * Math.min(1, s.gone / 5), r = radiusNow() * (1.8 + 1.8 * s.power) * Math.min(1.5, BOW.arrowThick * 0.6 + s.gone / 8);
    s.mesh.position.copy(s.head).addScaledVector(s.dir, -length); s.mesh.quaternion.setFromUnitVectors(Y, s.dir); s.mesh.scale.set(r, length, r);
    light.position.copy(s.head); flash = Math.max(flash, 40 + 70 * s.power);
  }

  /** The water winding into the hand while it gathers: four ribbons from round about, turning faster as they near it. */
  const SOURCES = [new THREE.Vector3(-0.6, -0.42, -0.45), new THREE.Vector3(0.5, -0.38, -0.55), new THREE.Vector3(-0.42, 0.3, -0.8), new THREE.Vector3(0.32, 0.34, -0.5)];
  function streams(level: number, length: number) {
    camX.setFromMatrixColumn(camera.matrixWorld, 0); camY.setFromMatrixColumn(camera.matrixWorld, 1); camZ.setFromMatrixColumn(camera.matrixWorld, 2);
    SOURCES.forEach((o, k) => {
      // Close in: the arrow is just before the eye, and long ribbons would hide the bow.
      from.copy(grip).addScaledVector(camX, o.x * 0.38).addScaledVector(camY, o.y * 0.38).addScaledVector(camZ, o.z * 0.38);
      // Each ends a little along the shaft from the grip.
      c.copy(grip).addScaledVector(axis, (k - 1.2) * 0.09 * length); b.subVectors(c, from).normalize(); square(b);
      const reach = 0.55 + 0.45 * level, thin = 0.34 * (1 - 0.4 * Math.max(0, level - 0.85) / 0.15);
      trails.strip(30, eye, (s, out) => {
        const q = 1 - reach * (1 - s), u = s * 9 + k * 1.7 + clock * 8, r = (1 - q) * 0.06 + 0.007;
        out.lerpVectors(from, c, q).addScaledVector(e1, Math.cos(u) * r).addScaledVector(e2, Math.sin(u) * r);
      }, s => (0.002 + 0.012 * Math.sin(Math.PI * Math.pow(s, 0.75))) * (0.4 + 0.6 * level) * thin, s => 0.8 * Math.min(1, level * 1.6) * Math.min(1, s * 2.5) * (1 - 0.35 * s), k % 2 ? GLOW : DEEP, 1.5, 1.4);
    });
  }
  /** Behind a spear in flight: a long ribbon along its way, and two that wind round it. */
  function trail(s: Shot) {
    const long = Math.min(s.gone, 18), P = s.power, fade = s.trail; if (long < 0.05) return;
    square(s.dir);
    trails.strip(26, eye, (k, out) => { out.copy(s.head).addScaledVector(s.dir, -long * k); }, k => (0.03 + 0.085 * (0.4 + P) * (1 - k)) * Math.min(1, 0.15 + k * 8) * (1 + (1 - fade)), k => (1 - k) ** 1.3 * fade * 0.85, DEEP, 2.2, long);
    for (const side of [0, Math.PI]) trails.strip(64, eye, (k, out) => {
      const d = long * k, u = (s.gone - d) * 3.4 + side, r = (0.07 + 0.09 * P) * Math.min(1, d * 1.4) * (1 + d * 0.07 + (1 - fade) * 1.5);
      out.copy(s.head).addScaledVector(s.dir, -d).addScaledVector(e1, Math.cos(u) * r).addScaledVector(e2, Math.sin(u) * r);
    }, k => (0.008 + 0.022 * P) * (1 - k * 0.6), k => (1 - k) * fade, GLOW, 1.7, long * 0.6);
  }

  /* The idle twirl (idle.ts). The wheel stands in a plane fixed to the eye: ahead runs in it and level, rise in it and up. */
  const twirl = { grip: new THREE.Vector3(), tail: new THREE.Vector3(), tip: new THREE.Vector3(), axis: new THREE.Vector3(), ahead: new THREE.Vector3(), rise: new THREE.Vector3(), way: new THREE.Vector3(), flick: new THREE.Vector3(), length: 0, at: 0.5, start: 0, angle: 0, form: 0, wheel: 0, speed: 0, t: -1, clock: 0, turns: 0, stopped: false };
  /** Works out where the twirled spear is, into the twirl record. */
  function twirlHold() {
    const t = SPEAR_IDLE.t, m = spearAt(t), T = TWIRL, DEG = Math.PI / 180;
    twirl.length = T.bow; twirl.form = m.form; twirl.wheel = m.wheel; twirl.angle = m.angle;
    // As the grip has it.
    hold(twirl.length, 1);
    twirl.ahead.set(-Math.sin(T.plane * DEG), 0, -Math.cos(T.plane * DEG)); twirl.rise.set(0, 1, 0).applyAxisAngle(twirl.ahead, T.lean * DEG);
    twirl.ahead.applyQuaternion(camQ); twirl.rise.applyQuaternion(camQ);
    // The wheel begins from where the spear already points, and ends there: the tip goes forward and down.
    twirl.start = Math.atan2(axis.dot(twirl.rise), axis.dot(twirl.ahead)); const phi = twirl.start - m.angle;
    twirl.way.set(0, 0, 0).addScaledVector(twirl.ahead, Math.cos(phi)).addScaledVector(twirl.rise, Math.sin(phi));
    twirl.axis.copy(axis).lerp(twirl.way, m.wheel).normalize();
    // The flick of the tip after the stop.
    if (m.flick) twirl.axis.applyAxisAngle(twirl.flick.set(1, 0, 0).applyQuaternion(camQ), -m.flick * DEG);
    twirl.grip.copy(grip).lerp(IDLE_AT.left, m.left);
    // A bow is held at its middle.
    twirl.at = 0.5;
    twirl.tail.copy(twirl.grip).addScaledVector(twirl.axis, -twirl.at * twirl.length);
    twirl.tip.copy(twirl.tail).addScaledVector(twirl.axis, twirl.length);
  }
  /** What the twirl flings and sounds: drops off both ends along the way they go, a whoosh a turn, a sharp stop. */
  function twirlWater(dt: number) {
    const t = SPEAR_IDLE.t, moved = t - twirl.t, running = SPEAR_IDLE.w >= 1 && moved > 0 && moved < 0.2;
    twirl.speed = Math.min(1.5, Math.abs(twirlAngle(t) - twirlAngle(t - 0.03)) / 0.03 * TWIRL.rev / TAU);
    const turns = Math.floor((twirlAngle(t) + Math.PI * 1.4) / TAU);
    if (running && turns > twirl.turns && twirl.wheel > 0.3) whoosh(TWIRL.rev);
    twirl.turns = turns;
    if (running && twirl.t < spearAt(t).stop && t >= spearAt(t).stop) {
      spearStop(); glint(twirl.tip, 0.13, 0.22); ringDrops(twirl.tip, twirl.axis, Math.round(34 * TWIRL.drops), 0.9, 0.0028, 0.4, 0.01); hoop(twirl.tip, twirl.axis, 0.015, 0.16, 0.22, 0.8); flash = Math.max(flash, 6);
    }
    twirl.t = t;
    if (twirl.wheel < 0.3 || dt <= 0) return;
    twirl.clock += dt * 150 * TWIRL.drops * twirl.speed * SPEAR_IDLE.w;
    const phi = twirl.start - twirl.angle;
    for (; twirl.clock >= 1; twirl.clock--) {
      const end = Math.random() < 0.72 ? 1 : -1, far = end > 0 ? (1 - twirl.at) * twirl.length : twirl.at * twirl.length;
      // Along the way the end is going, and a little outward.
      a.set(0, 0, 0).addScaledVector(twirl.ahead, Math.sin(phi) * end).addScaledVector(twirl.rise, -Math.cos(phi) * end);
      const d = drop(FREE, twirl.grip.x + twirl.axis.x * far * end, twirl.grip.y + twirl.axis.y * far * end, twirl.grip.z + twirl.axis.z * far * end, rand(0.0018, 0.0042), rand(0.22, 0.5), 3.5, 2.5);
      d.v.copy(a).multiplyScalar(rand(0.9, 2.2)).addScaledVector(twirl.axis, end * rand(0.3, 1.1));
    }
  }
  /* The ribbon each end draws: where that end was a little while ago, about where the grip is now. So it is a smear of the wheel, and can be scrubbed. */
  let smear = 0, smearLong = 0;
  const smearAt = (s: number, out: THREE.Vector3) => { const phi = twirl.start - twirlAngle(SPEAR_IDLE.t - s * smearLong); out.copy(twirl.grip).addScaledVector(twirl.ahead, Math.cos(phi) * smear).addScaledVector(twirl.rise, Math.sin(phi) * smear); };
  const smearWide = (s: number) => Math.abs(smear) * 0.085 * (1 - s) + 0.002, smearBright = (s: number) => (1 - s) ** 1.6 * twirl.wheel * SPEAR_IDLE.w * Math.min(1, twirl.speed) * TWIRL.trail;
  function smears() {
    if (twirl.wheel <= 0.05 || TWIRL.trail <= 0) return;
    smearLong = Math.min(TWIRL.rev * 0.45, SPEAR_IDLE.t - TWIRL.form); if (smearLong <= 0.01) return;
    smear = (1 - twirl.at) * twirl.length * 0.97; trails.strip(34, eye, smearAt, smearWide, smearBright, GLOW, 2.6);
    smear = -twirl.at * twirl.length * 0.97; trails.strip(34, eye, smearAt, smearWide, s => smearBright(s) * 0.6, DEEP, 2.6);
  }

  /* The bow in the left fist, its string and the lines of light in its limbs; drips off its tips, drops into it as it forms and off it as it goes. */
  const local = new THREE.Vector3(), mid = new THREE.Vector3(), endA = new THREE.Vector3(), endB = new THREE.Vector3();
  let dripBow = 0, gatherBow = 0, upWas = 0, twangFrom = 0, size = 1;
  /** Where the bow stands just now (camera's space): in the left fist, or going round in the twirl, or on its way between. */
  const stand: Axes = { origin: new THREE.Vector3(), x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  const inFist = new THREE.Quaternion(), inTwirl = new THREE.Quaternion(), normal = new THREE.Vector3(), basis = new THREE.Matrix4();
  /** A point of a limb in the world. */
  function onBow(side: number, s: number, d: number, out: THREE.Vector3) {
    limb(side, s, d, clock, local).multiplyScalar(size);
    return out.copy(stand.origin).addScaledVector(stand.x, local.x).addScaledVector(stand.y, local.y).addScaledVector(stand.z, local.z).applyMatrix4(camera.matrixWorld);
  }
  /** `spun`: how far the bow is the twirl's (0: the fist's; 1: the twirl's). */
  function drawBow(dt: number, real: number, spun: number) {
    const B = BOW_STATE, A = bowAxes(), fisted = Math.min(1, B.up), w = spun > 0 && fisted > 0 ? spun * spun * (3 - 2 * spun) : spun > 0 ? 1 : 0;
    const up = Math.max(B.up, spun > 0 ? twirl.form * spun : 0), rising = up >= upWas && !B.going;
    stand.origin.copy(A.origin); inFist.setFromRotationMatrix(basis.makeBasis(A.x, A.y, A.z)); size = 1;
    if (w > 0) {
      // In the twirl the limbs sweep round in the wheel's plane, so that the bow's curve is seen as it goes.
      camInv.copy(camQ).invert();
      stand.y.copy(twirl.axis).applyQuaternion(camInv); normal.crossVectors(twirl.ahead, twirl.rise).applyQuaternion(camInv);
      /* The string toward the eye all the way round (never flipping), turned a little about the limbs so the curve still shows. */
      local.copy(twirl.grip).applyMatrix4(camera.matrixWorldInverse).negate().normalize(); stand.z.copy(local).addScaledVector(stand.y, -local.dot(stand.y));
      if (stand.z.lengthSq() < 1e-4) stand.z.crossVectors(normal, stand.y); stand.z.normalize().applyAxisAngle(stand.y, TWIRL.show * Math.PI / 180); stand.x.crossVectors(stand.y, stand.z).normalize();
      inTwirl.setFromRotationMatrix(basis.makeBasis(stand.x, stand.y, stand.z));
      /* Before the wheel turns and once it has stopped, the bow is held as it is carried: no turn back at the end. */ inTwirl.slerp(inFist, 1 - twirl.wheel);
      stand.origin.lerp(local.copy(twirl.grip).applyMatrix4(camera.matrixWorldInverse), w); inFist.slerp(inTwirl, w); /* Its twirl size only while the wheel turns: before and after, the size it is carried at. */ size += (twirl.length / BOW.length - 1) * w * twirl.wheel;
    }
    stand.x.set(1, 0, 0).applyQuaternion(inFist); stand.y.set(0, 1, 0).applyQuaternion(inFist); stand.z.set(0, 0, 1).applyQuaternion(inFist);
    // The limbs spring back after the release, and shiver.
    let d = B.draw;
    if (w > 0.5) d = 0;
    else if (B.loose < 9) d = twangFrom * Math.exp(-B.loose / 0.03) * Math.cos(B.loose * 150);
    else twangFrom = B.draw;
    const dissolving = B.going && w <= 0, formed = dissolving ? 1 : Math.min(1, up * 1.05), going = dissolving ? 1 - up : 0;
    bow.update(camera, up > 0.01 ? formed : 0, going, d, clock, stand, size);
    strung.begin();
    if (up > 0.3 && going < 0.75) {
      const seen = Math.min(1, (up - 0.3) / 0.4) * (1 - going / 0.75);
      onBow(1, 1, d, endA); onBow(-1, 1, d, endB);
      // The string: a V to the pinch while it is drawn; let go, it flies past straight and rings down.
      // At rest (and in the twirl) it runs straight from tip to tip.
      if (w > 0.5) mid.lerpVectors(endA, endB, 0.5);
      /* Carried, the right hand is away: the string runs straight; it is taken only as the hand comes up to aim. */ else if (B.loose >= 9) { arrowPlace(B.draw, mid, local); const on = Math.min(1, Math.max(0, (B.aim - 0.15) / 0.5)); mid.lerp(A.braced, 1 - on * on * (3 - 2 * on)).applyMatrix4(camera.matrixWorld); }
      else {
        const k = Math.exp(-B.loose * 4 / Math.max(0.03, BOW.twangTime)) * Math.cos(B.loose * Math.PI * 2 * 26) * BOW.twang;
        mid.copy(A.braced).addScaledVector(A.z, -0.07 * k).addScaledVector(A.x, 0.008 * k * Math.sin(B.loose * 90)).applyMatrix4(camera.matrixWorld);
      }
      const glowing = 1 + 0.8 * B.draw + (B.loose < 0.2 ? 2 * (1 - B.loose / 0.2) : 0);
      for (const end of [endA, endB]) {
        strung.strip(14, eye, (s, out) => { out.lerpVectors(end, mid, s); }, () => 0.0011, () => 0.95 * seen, HIGH, 2.4 * glowing);
        strung.strip(14, eye, (s, out) => { out.lerpVectors(end, mid, s); }, () => 0.0042, () => 0.3 * seen, GLOW, 1.2 * glowing);
      }
      // The white-hot line in each limb.
      for (const side of [1, -1]) strung.strip(24, eye, (s, out) => { onBow(side, s * Math.min(1, formed), d, out); }, s => 0.0021 * BOW.thickness * (1 - 0.7 * s), s => seen * (1 - 0.6 * s), HIGH, 1.1 * glowing);
    }
    strung.end();
    if (up > 0.15 && dt > 0) {
      // Drips that fall from the tips.
      dripBow += dt * 16 * BOW.drips * up;
      for (; dripBow >= 1; dripBow--) { onBow(Math.random() < 0.65 ? -1 : 1, rand(0.85, 1), d, a); const p = drop(FREE, a.x, a.y, a.z, rand(0.0013, 0.0028), rand(0.25, 0.55), 4, 0.5); p.v.set(rand(-0.05, 0.05), rand(-0.2, 0), rand(-0.05, 0.05)); }
    }
    // Water drawn into it out of the air as it forms.
    if (up > 0 && rising && up < 1) {
      gatherBow += real * 420;
      for (; gatherBow >= 1; gatherBow--) {
        onBow(Math.random() < 0.5 ? 1 : -1, rand(0, Math.min(1, up * 1.2)), d, a);
        const p = drop(BOUND, a.x + rand(-0.25, 0.25), a.y + rand(-0.05, 0.4), a.z + rand(-0.25, 0.25), rand(0.0016, 0.0036), rand(0.08, 0.18)); p.v.copy(a);
      }
    }
    // And falling off it as it goes back into rain.
    if (dissolving && up > 0.05 && up < upWas) {
      for (let i = Math.ceil((upWas - up) * 160); i > 0; i--) { onBow(Math.random() < 0.5 ? 1 : -1, rand(0, 1), 0, a); const p = drop(FREE, a.x, a.y, a.z, rand(0.0018, 0.0042), rand(0.3, 0.7), 6, 0.6); p.v.set(rand(-0.35, 0.35), rand(-0.3, 0.35), rand(-0.35, 0.35)); }
    }
    upWas = up;
  }

  /* For testing: the bow's numbers and state, and the draw held still at `draw` (0 to 1), or the moment `after` seconds from the release; freeze() lets go. */
  (globalThis as any).NEON_BOW = { BOW, BOW_GRIP, ARROW_FIT, BOW_HOLD, ARROW_NOCK, ARROW_DRAW, BOW_RELEASE, state: BOW_STATE,
    freeze(draw = -1, after = -1) { if (draw >= 0 || after >= 0) SPELL.current = ME; BOW_STATE.freeze = draw; BOW_STATE.freezeLoose = after; PREVIEW.state = draw >= 0 || after >= 0 ? "hold" : ""; if (draw < 0 && after < 0) { BOW_STATE.loose = 9; BOW_STATE.up = 0; } } };

  let level = 0, rainClock = 0, dripClock = 0, full = false, clock = 0, wet = 0, tint = 0, slowing = false, before = performance.now();
  return {
    /* The update that follows parks everything whose state is off. */
    clear() {
      for (const s of shots) { s.on = false; s.trail = 0; s.struck.clear(); s.mesh.scale.setScalar(1e-4); }
      for (const list of [dropList, puffs, rings, hoopList, bursts]) for (const x of list) x.on = false;
      for (const f of flashes) f.age = f.life;
      locks.clear(); flash = 0; light.intensity = 0; full = false; level = wet = tint = rainClock = dripClock = dripBow = gatherBow = upWas = 0; slowing = false; twirl.t = -1;
      Object.assign(BOW_STATE, { up: 0, draw: 0, aim: 0, flat: 0, flatWant: 0, taps: 0, lastFlat: false, since: 9, loose: 9, going: false, held: 0, pending: undefined, queued: -1, freeze: -1, freezeLoose: -1 });
    },
    update(dt: number, _g: Game) {
      // Real time, for what is on the screen; `dt` is the world's, which the spell itself slows.
      const now = performance.now(), real = Math.min(0.1, (now - before) / 1000) * FX.speed; before = now;
      clock += dt; camera.getWorldQuaternion(camQ); palette(SPEAR_GRAB.hue); light.color.copy(GLOW);
      const mine = SPELL.current === ME, frozen = mine && (BOW_STATE.freeze >= 0 || BOW_STATE.freezeLoose >= 0), preview = frozen || (PREVIEW.state === "charge" && mine);
      // The bow runs on real time (the spell slows the world, not the archer); it holds still while the game is paused.
      const loosed = stepBow(dt > 0 || PREVIEW.state || frozen ? real : 0, mine ? FX.charge : 0, mine, PREVIEW.state);
      const charge = !mine ? 0 : BOW_STATE.freeze >= 0 ? BOW_STATE.freeze : PREVIEW.state === "charge" ? 1 : FX.charge;
      level = charge > 0 ? charge : 0;
      // Previewed from the tuning panel while paused, the twirl's water runs on real time.
      if (dt <= 0 && PREVIEW.state === "hold" && SPEAR_IDLE.t >= 0 && SPEAR_IDLE.scrub < 0) dt = real;
      spearHiss(preview ? 0 : level);
      // The world slows as it gathers; the eye gets wet; the hands take the spell's colour.
      if (level > 0 && !preview) { FX.slow = SLOW * Math.min(1, level * 1.4); slowing = true; } else if (slowing) { FX.slow = 0; slowing = false; }
      const want = preview ? 0 : level > 0 ? 0.7 * Math.min(1, level * 1.25) : 0;
      wet = level > 0 ? wet + (want - wet) * (1 - Math.exp(-real * 9)) : Math.max(0, wet - real / 0.6);
      WARP.wet.value = preview ? 0 : wet; WARP.wetTint.value.copy(GLOW).lerp(DEEP, 0.4);
      tint = level > 0 ? level * level * (3 - 2 * level) : Math.max(0, tint - real / 0.5);
      TINT.amount = tint; TINT.a.copy(DEEP).multiplyScalar(0.75); TINT.b.copy(GLOW).lerp(HIGH, 0.2);

      if (loosed) launch(BOW_STATE.power);

      // The rain near the hand: it falls, brakes, hangs, and streams in.
      if (level > 0 && dt > 0) {
        rainClock += dt * (90 + 340 * level);
        for (; rainClock >= 1; rainClock--) {
          a.set(rand(-1.5, 2), rand(-0.6, 1.1), -rand(0.6, 3.2)).applyMatrix4(camera.matrixWorld);
          const d = drop(HANG, a.x, a.y, a.z, rand(0.0035, 0.008), rand(0.3, 0.75) - 0.2 * level); d.v.set(0.1, -rand(5, 8), 0);
        }
      }
      // The arrow on the string: it forms from the nock as the bow comes up, and goes with the hands.
      /* Only when the bow is raised to aim: carried, it has no arrow. */ const B = BOW_STATE, showing = B.up > 0.25 && B.aim > 0.3 && B.loose >= 9 && mine, formed = Math.min(1, Math.max(0, (Math.min(B.up, B.aim) - 0.3) / 0.55));
      const shown = level, length = BOW.arrow, r = radiusNow() * BOW.arrowThick * (0.7 + 0.3 * Math.min(1, shown * 1.6));
      if (showing) {
        aimArrow(); tail.copy(arrow.tail); axis.copy(arrow.axis); grip.copy(tail).addScaledVector(axis, length * 0.45);
        const beat = 1 + 0.05 * Math.sin(clock * 23);
        held.position.copy(tail); held.quaternion.setFromUnitVectors(Y, axis); held.scale.set(r * beat, length, r * beat);
        uForm.value = formed; uGrip.value = 0.05;
        tip.copy(tail).addScaledVector(axis, length);
        light.position.copy(tip);
      } else held.scale.setScalar(1e-4);
      // The idle twirl: the spear forms in the hand, spins and is let go; a charge takes it over in a moment.
      const twirling = SPEAR_IDLE.t >= 0 && mine;
      if (twirling) {
        const w = SPEAR_IDLE.w;
        // (This works out the twirl in the same vectors as the arrow's, which are put back after.)
        twirlHold(); if (showing) { tail.copy(arrow.tail); axis.copy(arrow.axis); grip.copy(tail).addScaledVector(axis, length * 0.45); }
        else { light.position.copy(twirl.grip); if (w > 0.5) twirlWater(dt); }
      } else twirl.t = -1;
      drawBow(dt, real, twirling ? SPEAR_IDLE.w : 0);
      if (level > 0 && dt > 0) {
        dripClock += dt * (24 + 45 * level);
        for (; dripClock >= 1; dripClock--) { const k = rand(0.15, 0.95) * length; a.copy(tail).addScaledVector(axis, k); const d = drop(FREE, a.x, a.y, a.z, rand(0.0018, 0.0036), rand(0.25, 0.5), 5, 1); d.v.set(rand(-0.15, 0.15), rand(-0.3, 0.05), rand(-0.15, 0.15)); }
      }
      // Full: a ring of drops bursts off it, a hoop runs out, and the tip flashes.
      if (level >= 1 && !full && !preview) {
        full = true; spearReady();
        a.copy(tail).addScaledVector(axis, length * 0.9); ringDrops(a, axis, 50, 0.7, 0.0022, 0.35, 0.02); hoop(a, axis, 0.015, 0.13, 0.3, 0.8);
        glint(tip, 0.1, 0.3); flash = Math.max(flash, 18);
      }
      if (level <= 0) full = false;

      locks.update(dt);
      for (const s of shots) { if (s.on && dt > 0) fly(s, dt); if (!s.on && s.trail > 0) s.trail = Math.max(0, s.trail - dt / 0.35); }
      flash *= Math.exp(-dt * 7); light.intensity = Math.max(flash, showing ? 0.4 + 2 * shown * shown : twirling ? 1.2 * twirl.form * SPEAR_IDLE.w : 0);

      // Ribbons.
      trails.begin();
      if (level > 0) streams(level, length);
      for (const s of shots) if (s.trail > 0) trail(s);
      if (twirling && !showing) smears();
      trails.end();

      // Hoops: four that travel the shaft, spinning, and those loosed into the air.
      for (let i = 0; i < HELD_HOOPS; i++) {
        const k = (clock * 0.75 + i / HELD_HOOPS) % 1;
        // From the ends in toward the blade and past: each tipped a little, and turning.
        const along = 0.25 + 0.71 * k;
        if (level <= 0.15 || !showing) { hoops.mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0)); hoops.fade.array[i] = 0; continue; }
        a.copy(tail).addScaledVector(axis, along * length); quat.setFromUnitVectors(Z, axis);
        spin.setFromAxisAngle(b.set(Math.cos(clock * 7 + i * 1.9), Math.sin(clock * 7 + i * 1.9), 0), 0.38); quat.multiply(spin);
        const R = radiusNow() * BOW.arrowThick * (1.7 + 0.9 * Math.sin(Math.PI * k));
        hoops.mesh.setMatrixAt(i, matrix.compose(a, quat, scale.set(R, R, R))); hoops.fade.array[i] = 0.55 * Math.min(1, level * 1.5) * Math.sin(Math.PI * k);
      }
      for (let i = 0; i < hoopList.length; i++) {
        const h = hoopList[i], j = HELD_HOOPS + i; if (h.on) { h.age += dt; if (h.age >= h.life) h.on = false; }
        if (!h.on || h.age < 0) { hoops.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); hoops.fade.array[j] = 0; continue; }
        const k = h.age / h.life, R = h.from + (h.to - h.from) * (1 - (1 - k) ** 3), thick = Math.max(0.15, 1 - k) * Math.min(1, 0.25 / R + 0.35);
        quat.setFromUnitVectors(Z, h.dir); hoops.mesh.setMatrixAt(j, matrix.compose(h.p, quat, scale.set(R, R, R * thick))); hoops.fade.array[j] = h.most * (1 - k) ** 1.4;
      }
      // Columns and spikes where spears landed.
      for (let i = 0; i < BURSTS; i++) {
        const u = bursts[i]; if (u.on) { u.age += dt; if (u.age >= 1.3) u.on = false; }
        const P = u.power, rise = 1 - (1 - Math.min(1, u.age / 0.2)) ** 3, over = Math.max(0, (u.age - 0.35) / 0.8);
        for (let n = 0; n < 2; n++) {
          const j = i * 2 + n;
          if (!u.on || over >= 1) { columns.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); columns.fade.array[j] = 0; continue; }
          const H = (2.6 + 4 * P) * (n ? 0.62 : 1) * rise * (1 - 0.45 * over * over), R = (0.22 + 0.3 * P) * (n ? 2.1 : 1) * (0.7 + 0.5 * rise) * (n ? 1 + over : 1 - 0.6 * over);
          quat.setFromAxisAngle(Y, u.age * (n ? -5 : 7)); columns.mesh.setMatrixAt(j, matrix.compose(u.p, quat, scale.set(R, H, R))); columns.fade.array[j] = (1 - over) ** 1.3 * (n ? 0.55 : 0.95);
        }
        for (let n = 0; n < SPIKES; n++) {
          const k = u.spikes[n], j = i * SPIKES + n, age = u.age - k.wait;
          const tall = age < 0 ? 0 : age < 0.11 ? 1 - (1 - age / 0.11) ** 3 : Math.max(0, 1 - ((age - 0.11) / 0.5) ** 1.6);
          if (!u.on || tall <= 0.01) { spikes.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); spikes.fade.array[j] = 0; continue; }
          const x = Math.cos(k.turn), z = Math.sin(k.turn); a.set(u.p.x + x * k.far, 0, u.p.z + z * k.far); a.y = floor(a.x, a.z) - 0.02; b.set(x * 0.38, 1, z * 0.38).normalize(); quat.setFromUnitVectors(Y, b);
          // As it falls back, its head breaks into spray.
          if (!k.burst && age > 0.16) { k.burst = true; c.copy(a).addScaledVector(b, k.high); for (let m = 0; m < 9; m++) { const d = drop(FREE, c.x + rand(-0.05, 0.05), c.y - rand(0, k.high * 0.4), c.z + rand(-0.05, 0.05), rand(0.008, 0.02), rand(0.4, 0.9)); d.v.set(x * rand(0.2, 2) + rand(-0.6, 0.6), rand(0.3, 2.6), z * rand(0.2, 2) + rand(-0.6, 0.6)); } }
          spikes.mesh.setMatrixAt(j, matrix.compose(a, quat, scale.set(k.wide, k.high * tall, k.wide))); spikes.fade.array[j] = Math.min(1, tall * 1.5) * 0.9;
        }
      }
      // Glints: at the held tip once it is formed, at the head of each in flight, and where things happen.
      const star = (j: number, at: THREE.Vector3, size: number, strength: number, roll: number) => {
        if (strength <= 0 || size <= 0) { glints.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); glints.fade.array[j] = 0; return; }
        quat.copy(camQ).multiply(spin.setFromAxisAngle(Z, roll)); glints.mesh.setMatrixAt(j, matrix.compose(at, quat, scale.setScalar(size))); glints.fade.array[j] = strength;
      };
      // The arrowhead glows as the draw grows, and burns at the full.
      star(0, tip, (0.018 + 0.02 * level * level) * (1 + 0.14 * Math.sin(clock * 17)), showing ? level * level : 0, clock * 0.7);
      shots.forEach((s, i) => star(1 + i, s.head, (0.24 + 0.3 * s.power) * (1 + eye.distanceTo(s.head) / 16), s.on ? 1 : 0, 0.4 + s.gone * 0.3));
      flashes.forEach((f, i) => { if (f.age < f.life) f.age += dt; const k = Math.min(1, f.age / f.life); star(5 + i, f.p, f.size * (0.4 + 0.6 * Math.sqrt(k)), k >= 1 ? 0 : (1 - k) ** 1.5, 0.3 + k * 0.6); });

      // Drops.
      for (let i = 0; i < DROPS; i++) {
        const d = dropList[i];
        if (d.on) {
          d.age += dt; a.copy(d.p);
          if (d.mode === BOUND) { const k = d.age / d.life; if (k >= 1) d.on = false; else d.p.copy(d.from).lerp(d.v, k * k); }
          else if (d.mode === FREE) { d.v.multiplyScalar(Math.exp(-d.drag * dt)); d.v.y -= d.fall * dt; d.p.addScaledVector(d.v, dt); if (d.v.y < 0 && Number.isNaN(d.ground)) d.ground = floor(d.p.x, d.p.z); const y = d.ground; if (d.p.y < y) { d.p.y = y; d.v.y *= -0.2; d.v.x *= 0.4; d.v.z *= 0.4; d.age += dt * 3; } if (d.age >= d.life) d.on = false; }
          else if (d.mode === HANG) {
            d.v.multiplyScalar(Math.exp(-dt * 13)); d.p.addScaledVector(d.v, dt);
            if (level <= 0) { d.mode = FREE; d.age = 0; d.life = 0.7; } // let go of: it falls again
            else if (d.age >= d.life) { d.mode = IN; d.from.copy(d.p); d.age = 0; d.life = rand(0.22, 0.42); }
          } else {
            const k = d.age / d.life; if (k >= 1 || level <= 0) { d.on = false; }
            else { b.copy(tail).addScaledVector(axis, length * (0.2 + 0.5 * ((d.swirl * 0.159) % 1))); const q = k * k; d.p.copy(d.from).lerp(b, q); const w = Math.sin(k * Math.PI) * 0.14, u = d.swirl + k * 5; d.p.x += Math.cos(u) * w; d.p.y += Math.sin(u) * w; }
          }
        }
        if (!d.on) { drops.mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0)); drops.fade.array[i] = 0; continue; }
        // Drawn out along the way it goes, the more the faster.
        b.subVectors(d.p, a); const moved = b.length(), speed = dt > 0 ? moved / dt : 0, stretch = 1 + Math.min(9, speed * 0.7);
        if (moved > 1e-5) quat.setFromUnitVectors(Y, b.divideScalar(moved)); else quat.identity();
        /* Smaller right before the eye, so that none covers the picture. */ const near = Math.min(1, d.p.distanceTo(eye) / 0.9);
        const w = d.size * (0.35 + 0.65 * near) * (d.mode === IN || d.mode === BOUND ? 1 - 0.5 * d.age / d.life : 1);
        drops.mesh.setMatrixAt(i, matrix.compose(d.p, quat, scale.set(w * 0.75, w * stretch, w * 0.75)));
        drops.fade.array[i] = d.mode === FREE ? Math.min(1, (1 - d.age / d.life) * 1.6) * 0.75 : d.mode === HANG ? Math.min(1, d.age * 6) * 0.8 : 0.9;
      }
      // Drops that circle the spear.
      for (let i = 0; i < ORBIT; i++) {
        const o = orbits[i], j = DROPS + i;
        if (level <= 0.08) { drops.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); drops.fade.array[j] = 0; continue; }
        const u = o.turn + clock * o.speed, k = (o.at + clock * 0.12) % 1, R = radiusNow() * BOW.arrowThick * o.far * (1 + 0.3 * Math.sin(u * 0.7));
        square(axis); a.copy(tail).addScaledVector(axis, k * length).addScaledVector(e1, Math.cos(u) * R).addScaledVector(e2, Math.sin(u) * R);
        drops.mesh.setMatrixAt(j, matrix.compose(a, camQ, scale.setScalar(o.size * Math.min(1, level * 2)))); drops.fade.array[j] = 0.9;
      }
      // Mist.
      for (let i = 0; i < MIST; i++) {
        const p = puffs[i]; if (p.on) { p.age += dt; if (p.age >= p.life) p.on = false; }
        if (!p.on) { mist.mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0)); mist.fade.array[i] = 0; continue; }
        const k = p.age / p.life; p.v.multiplyScalar(Math.exp(-dt * 2.5)); p.p.addScaledVector(p.v, dt);
        mist.mesh.setMatrixAt(i, matrix.compose(p.p, camQ, scale.setScalar(p.size + p.grow * p.age))); mist.fade.array[i] = p.most * (1 - k) * Math.min(1, p.age * 20 + 0.3) * Math.min(1, p.p.distanceTo(eye) / 3);
      }
      // Rings on the wet ground.
      for (let i = 0; i < RIPPLES; i++) {
        const r = rings[i]; if (r.on) { r.age += dt; if (r.age >= r.life) r.on = false; }
        if (!r.on || r.age < 0) { ripples.mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0)); ripples.fade.array[i] = 0; continue; }
        const k = r.age / r.life, s = r.size * (1 - (1 - k) ** 3) + 0.05;
        ripples.mesh.setMatrixAt(i, matrix.compose(r.p, quat.identity(), scale.set(s, 1, s))); ripples.fade.array[i] = r.most * (1 - k) ** 1.5;
      }
      for (const m of [drops, mist, ripples, hoops, spikes, columns, glints]) { m.mesh.instanceMatrix.needsUpdate = true; m.fade.needsUpdate = true; }
    },
  };
}
