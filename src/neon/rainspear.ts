// Rain Spear, the second spell: a javelin made of the rain itself. While it is held, the rain round the hand slows, hangs
// in mid-air and streams into the raised right hand, where a spear of water grows; let go, it flies straight along the
// view, through whatever it can, and bursts on the wet ground.
// It draws with its own few meshes (drops, mist, ripples, the spear) and one light. It does not make a second `Effects`:
// that writes the picture's blast, glitch and heat every frame, and two would overwrite each other.
import * as THREE from "three/webgpu";
import { abs, attribute, float, mix, normalLocal, normalView, normalize, positionLocal, positionView, pow, sin, smoothstep, dot, time, uv, vec2, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import { noise, rand } from "./effects.ts";
import { FX, SPELL, TARGETS, hit, type Target } from "./fx.ts";
import type { Game, System } from "./game.ts";
import { PREVIEW } from "./hands.ts";
import { spearHiss, spearReady, spearThrow, splash } from "./sound.ts";

type N = any;
const ME = 1; SPELL.count = Math.max(SPELL.count, 2);

/** Flight: metres a second, how far at most, and how long the arm whips before the spear leaves it. */
const SPEED = 60, RANGE = 45, WHIP = 0.07;
/** How long the spear is in the hand, m, at a charge of 0 to 1. */
const lengthAt = (charge: number) => 0.3 + 1.1 * charge;
/** The held spear: which way it points (camera's space), how far along it the hand grips it from the tail, and its thickest radius. */
const HOLD = { dir: new THREE.Vector3(-0.27, 0.16, -0.95).normalize(), grip: 0.36, radius: 0.021 };

/** A spindle of water along +y from 0 (tail) to 1 (tip), 1 thick at its thickest. */
function spindle() {
  const profile: [number, number][] = [[0, 0], [0.03, 0.16], [0.14, 0.34], [0.4, 0.46], [0.62, 0.55], [0.74, 1], [0.82, 0.8], [0.91, 0.4], [1, 0]];
  return new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), 14);
}
/** Glassy water: a dark core to see through, a bright rim that catches the city (cyan from one side, magenta from the other), and light that runs along it. */
function water(depthTest: boolean) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, fog: false, side: THREE.DoubleSide });
  const p: N = positionLocal, t: N = time, u: N = uv();
  m.positionNode = p.add((normalLocal as N).mul(sin(p.y.mul(46).sub(t.mul(17)).add(p.x.mul(3))).mul(0.1).add(sin(p.y.mul(19).sub(t.mul(9)).add(p.z.mul(4))).mul(0.08))));
  const facing: N = abs(dot(normalize(normalView as N), normalize((positionView as N).negate()))), rim: N = pow(float(1).sub(facing).clamp(0, 1), 2.4);
  const flow: N = smoothstep(0.25, 0.75, noise(vec2(u.x.mul(2), u.y.mul(2.2).sub(t.mul(1.7))), "b"));
  const neon: N = mix(vec3(0.25, 2, 2.9), vec3(1.6, 0.35, 1.5), smoothstep(0.55, 0.95, (normalView as N).x.negate()));
  const glint: N = pow(facing, 14).mul(flow);
  m.colorNode = vec3(0.01, 0.06, 0.11).add(neon.mul(rim.mul(1.5))).add(vec3(0.12, 0.75, 1.15).mul(flow.mul(0.4))).add(vec3(2.5, 3, 3.2).mul(glint));
  /* Faded right before the eye, where the tail would fill the picture. */
  m.opacityNode = float(0.3).add(rim.mul(0.75)).add(flow.mul(0.15)).add(glint).clamp(0, 1).mul(smoothstep(0.1, 0.3, (positionView as N).z.negate()));
  return m;
}

/** A mesh that three must not cut into meshlets on the spot, that is always drawn, and so is compiled before it is wanted. */
const ready_ = <T extends THREE.Mesh>(m: T, order: number) => { m.onBeforeRender = () => {}; m.frustumCulled = false; m.renderOrder = order; m.castShadow = m.receiveShadow = false; return m; };
/** Instances that each have their own strength. */
function pool(geometry: THREE.BufferGeometry, most: number, color: N, soft: N, order: number) {
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(most), 1).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute("aFade", fade);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  m.colorNode = color; m.opacityNode = soft.mul(attribute("aFade", "float"));
  const mesh = ready_(new THREE.InstancedMesh(geometry, m, most), order); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < most; i++) mesh.setMatrixAt(i, zero);
  return { mesh, fade, most };
}

/** A drop is falling (or thrown), braking to hang in the air, or on its way into the hand. */
const FREE = 0, HANG = 1, IN = 2;
type Drop = { on: boolean; mode: number; p: THREE.Vector3; v: THREE.Vector3; from: THREE.Vector3; age: number; life: number; size: number; fall: number; drag: number; swirl: number };
type Puff = { on: boolean; p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; most: number };
type Ripple = { on: boolean; p: THREE.Vector3; age: number; life: number; size: number; most: number };
type Shot = { mesh: THREE.Mesh; on: boolean; head: THREE.Vector3; dir: THREE.Vector3; power: number; gone: number; broke: number; left: number; struck: Set<Target> };

export async function rainSpear(town: Town): Promise<System> {
  const { scene, camera, net } = town;
  const floor = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
  const geometry = spindle(), heldMaterial = water(false), flyMaterial = water(true);
  const haloMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  haloMaterial.colorNode = vec3(0.3, 1.3, 1.9); haloMaterial.opacityNode = pow(abs(dot(normalize(normalView as N), normalize((positionView as N).negate()))), 2.5).mul(0.3).mul(smoothstep(0.5, 2.5, (positionView as N).z.negate()));
  const held = ready_(new THREE.Mesh(geometry, heldMaterial), 1002); held.scale.setScalar(1e-4); scene.add(held);
  const shots: Shot[] = Array.from({ length: 4 }, () => { const mesh = ready_(new THREE.Mesh(geometry, flyMaterial), 996); mesh.scale.setScalar(1e-4); scene.add(mesh); /* A soft sheath of light round it in flight, so that it is seen end on too. */ mesh.add(ready_(new THREE.Mesh(geometry, haloMaterial), 996)); mesh.children[0].scale.set(3.2, 1.04, 3.2); return { mesh, on: false, head: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), power: 0, gone: 0, broke: 0, left: 0, struck: new Set<Target>() }; });

  const DROPS = 1400, MIST = 220, RIPPLES = 10, ORBIT = 34;
  const drops = pool(new THREE.IcosahedronGeometry(1, 0), DROPS + ORBIT, vec3(0.7, 1.9, 2.6), float(1), 1003);
  const round: N = (uv() as N).sub(0.5).length().mul(2);
  const mist = pool(new THREE.PlaneGeometry(2, 2), MIST, vec3(0.3, 0.75, 1), pow(float(1).sub(round).clamp(0, 1), 1.7), 995);
  const band: N = round.sub(0.82).div(0.13), inner: N = round.sub(0.5).div(0.07);
  const ripples = pool(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), RIPPLES, vec3(0.45, 1.4, 1.9), float(1).sub(band.mul(band)).clamp(0, 1).add(float(1).sub(inner.mul(inner)).clamp(0, 1).mul(0.45)).clamp(0, 1), 988);
  scene.add(drops.mesh, mist.mesh, ripples.mesh);
  // There from the start, dark: a light that comes and goes would make every material of the city again.
  const light = new THREE.PointLight(0x7fe0ff, 0, 24, 2); light.castShadow = false; scene.add(light); let flash = 0;

  const dropList: Drop[] = Array.from({ length: DROPS }, () => ({ on: false, mode: FREE, p: new THREE.Vector3(), v: new THREE.Vector3(), from: new THREE.Vector3(), age: 0, life: 1, size: 0.01, fall: 9.8, drag: 0, swirl: 0 }));
  const puffs: Puff[] = Array.from({ length: MIST }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, size: 0.1, grow: 0, most: 0 }));
  const rings: Ripple[] = Array.from({ length: RIPPLES }, () => ({ on: false, p: new THREE.Vector3(), age: 0, life: 1, size: 1, most: 1 }));
  const orbits = Array.from({ length: ORBIT }, () => ({ at: Math.random(), turn: rand(0, 6.28), speed: rand(3, 9), far: rand(1.5, 3.4), size: rand(0.0016, 0.0036) }));
  let nextDrop = 0, nextPuff = 0, nextRing = 0;
  /** A new drop (the oldest gives way). Its speed is set by the caller. */
  function drop(mode: number, x: number, y: number, z: number, size: number, life: number, fall = 9.8, drag = 0.4) {
    const d = dropList[nextDrop]; nextDrop = (nextDrop + 1) % DROPS;
    d.on = true; d.mode = mode; d.p.set(x, y, z); d.from.copy(d.p); d.v.set(0, 0, 0); d.age = 0; d.life = life; d.size = size; d.fall = fall; d.drag = drag; d.swirl = rand(0, 6.28); return d;
  }
  /** `n` drops thrown from `at`, all ways but more up than down. */
  function burstDrops(at: THREE.Vector3, n: number, speed: number, up: number, size: number, life: number) {
    for (let i = 0; i < n; i++) { const d = drop(FREE, at.x, at.y, at.z, size * rand(0.5, 1.3), life * rand(0.5, 1.2)); d.v.set(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1)); d.v.y += up * rand(0.3, 1); }
  }
  function puff(at: THREE.Vector3, size: number, grow: number, life: number, most: number, speed: number, up = 0) {
    const p = puffs[nextPuff]; nextPuff = (nextPuff + 1) % MIST; p.on = true; p.p.copy(at); p.v.set(rand(-1, 1), rand(-0.2, 0.6), rand(-1, 1)).multiplyScalar(speed); p.v.y += up; p.age = 0; p.life = life; p.size = size; p.grow = grow; p.most = most;
  }
  function ripple(at: THREE.Vector3, size: number, life: number, most: number, delay = 0) {
    const r = rings[nextRing]; nextRing = (nextRing + 1) % RIPPLES; r.on = true; r.p.set(at.x, floor(at.x, at.z) + 0.05, at.z); r.age = -delay; r.life = life; r.size = size; r.most = most;
  }

  const eye = camera.position, Y = new THREE.Vector3(0, 1, 0), grip = new THREE.Vector3(), axis = new THREE.Vector3(), tail = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), dir = new THREE.Vector3(), scale = new THREE.Vector3(), quat = new THREE.Quaternion(), matrix = new THREE.Matrix4(), camQ = new THREE.Quaternion();
  /** Where the held spear is: its tail, the way it points. */
  function hold(length: number) { grip.copy(FX.palm); axis.copy(HOLD.dir).transformDirection(camera.matrixWorld); tail.copy(grip).addScaledVector(axis, -HOLD.grip * length); }

  /** Where the view points: at a target near the line of sight, else where it meets the ground, else as far as the spear goes. */
  function aim(out: THREE.Vector3) {
    camera.getWorldDirection(dir); let best: Target | undefined, score = Infinity;
    for (const t of TARGETS) { if (!t.alive) continue; a.subVectors(t.at, eye); const d = a.length(), along = a.dot(dir); if (along < 0 || d > RANGE) continue; const off = a.addScaledVector(dir, -along).length(), room = t.reach + d * 0.04; if (off > room) continue; const s = off / room + d * 0.012; if (s < score) { score = s; best = t; } }
    if (best) return out.copy(best.at);
    for (let s = 1.5; s < RANGE; s += 0.4) { out.copy(eye).addScaledVector(dir, s); if (out.y <= floor(out.x, out.z)) return out; }
    return out.copy(eye).addScaledVector(dir, RANGE);
  }

  /* For testing. */ (globalThis as any).NEON_SPEAR = shots;
  let pending: { wait: number; power: number } | undefined;
  FX.casts.push(power => { if (SPELL.current !== ME) return; if (pending) launch(pending.power); pending = { wait: WHIP, power }; spearThrow(power); FX.shake = Math.min(1, FX.shake + 0.06 + 0.16 * power); FX.busy = Math.max(FX.busy, 2); });

  function launch(power: number) {
    const s = shots.find(x => !x.on) ?? shots[0]; const length = lengthAt(power);
    hold(length); aim(c); s.on = true; s.power = power; s.gone = 0; s.broke = 1.5; s.left = 1 + Math.floor(3 * power + 1e-6); s.struck.clear();
    s.head.copy(tail).addScaledVector(axis, length); s.dir.subVectors(c, s.head); if (s.dir.lengthSq() < 0.25) camera.getWorldDirection(s.dir); s.dir.normalize();
    burstDrops(grip, 25 + Math.round(35 * power), 3, 0.5, 0.006, 0.5); for (let i = 0; i < 4; i++) puff(grip, 0.06, 0.6, 0.35, 0.22, 0.5);
  }

  /** The end of a flight, at `at`: water thrown up, rings on the wet ground, spray; or, in the air, only a burst. */
  function land(s: Shot, at: THREE.Vector3, ground: boolean, break_ = true) {
    const P = s.power; s.on = false; s.mesh.scale.setScalar(1e-4);
    splash(eye.distanceTo(at), P); hit(eye, at, 0.18 + 0.4 * P, P > 0.5 ? 0.03 + 0.04 * P : 0, 14);
    light.position.copy(at).y += 0.8; flash = 80 + 180 * P;
    if (break_) FX.breakAt?.(at.clone(), 0.6 + 0.6 * P, P);
    if (ground) {
      // A crown of water thrown outward, a column in the middle, and spray that hangs.
      const n = 80 + Math.round(180 * P);
      for (let i = 0; i < n; i++) { const u = rand(0, 6.28), out = rand(1.2, 3.6) * (0.7 + P), d = drop(FREE, at.x + Math.cos(u) * 0.15, at.y + 0.08, at.z + Math.sin(u) * 0.15, rand(0.008, 0.02) * (0.8 + 0.5 * P), rand(0.5, 1.1)); d.v.set(Math.cos(u) * out, rand(1.5, 4.5) * (0.7 + 0.6 * P), Math.sin(u) * out); }
      for (let i = 0; i < 20 + Math.round(40 * P); i++) { const d = drop(FREE, at.x + rand(-0.12, 0.12), at.y + 0.1, at.z + rand(-0.12, 0.12), rand(0.012, 0.03), rand(0.6, 1.2)); d.v.set(rand(-0.6, 0.6), rand(3.5, 8) * (0.6 + 0.6 * P), rand(-0.6, 0.6)); }
      for (let i = 0; i < 14 + Math.round(20 * P); i++) { a.set(at.x + rand(-0.5, 0.5), at.y + rand(0.1, 0.5), at.z + rand(-0.5, 0.5)); puff(a, rand(0.2, 0.45), 1.3, rand(0.5, 1), 0.065, 1.2 + P, 0.6); }
      ripple(at, 1.6 + 2.6 * P, 0.7, 0.85); ripple(at, 1.1 + 1.8 * P, 0.8, 0.6, 0.13); ripple(at, 0.7 + 1.1 * P, 0.9, 0.45, 0.28);
    } else {
      burstDrops(at, 60 + Math.round(90 * P), 6, 1, 0.014, 0.8); for (let i = 0; i < 10; i++) puff(at, 0.3, 1.2, 0.6, 0.1, 1.2);
    }
  }

  function fly(s: Shot, dt: number) {
    const step = Math.min(SPEED * dt, RANGE - s.gone), radius = 0.6 + 0.6 * s.power;
    // In short pieces, so that nothing is stepped over in a long frame.
    for (let done = 0; done < step && s.on;) {
      const piece = Math.min(0.5, step - done); done += piece; a.copy(s.head); s.head.addScaledVector(s.dir, piece); s.gone += piece;
      // What it goes through.
      for (const t of TARGETS) {
        if (!s.on || !t.alive || s.struck.has(t)) continue; const k = Math.max(0, Math.min(piece, b.subVectors(t.at, a).dot(s.dir))); b.copy(a).addScaledVector(s.dir, k);
        if (b.distanceTo(t.at) > t.reach) continue;
        s.struck.add(t); const at = b.clone(); t.struck(s.power, at, eye.clone()); hit(eye, at, 0.12 + 0.2 * s.power, 0.035, 14);
        burstDrops(at, 40, 4.5, 1.5, 0.012, 0.6); for (let i = 0; i < 4; i++) puff(at, 0.2, 1.1, 0.45, 0.16, 0.8); splash(eye.distanceTo(at), s.power * 0.4);
        if (--s.left <= 0) { land(s, at, false); }
      }
      if (!s.on) return;
      const ground = floor(s.head.x, s.head.z);
      if (s.head.y <= ground) { c.copy(s.head).setY(ground); land(s, c, true); return; }
      // Cars and street things: spaced so that each is struck about once; only low down, where they are.
      if (s.gone >= s.broke && s.head.y - ground < 2.4) { s.broke = s.gone + radius * 2.2; FX.breakAt?.(s.head.clone(), radius, s.power); }
      // Mist and drops left behind, and the rain it passes bursts.
      puff(a, 0.1 + 0.12 * s.power, 0.7, rand(0.3, 0.6), 0.16, 0.25);
      for (let i = 0; i < 4; i++) { const k = rand(0, piece), d = drop(FREE, a.x + s.dir.x * k + rand(-0.12, 0.12), a.y + s.dir.y * k + rand(-0.12, 0.12), a.z + s.dir.z * k + rand(-0.12, 0.12), rand(0.004, 0.01), rand(0.25, 0.6), 6, 2); d.v.copy(s.dir).multiplyScalar(rand(2, 9)); d.v.x += rand(-1.6, 1.6); d.v.y += rand(-1, 1.8); d.v.z += rand(-1.6, 1.6); }
    }
    if (!s.on) return;
    if (s.gone >= RANGE - 1e-3) { land(s, s.head, false, false); return; }
    // The spear itself: longer and thicker than in the hand, drawn out as it leaves it.
    const length = lengthAt(s.power) * Math.min(2.2, 1 + s.gone / 6), r = HOLD.radius * (2.2 + 2.2 * s.power) * Math.min(1.5, 0.7 + s.gone / 8);
    s.mesh.position.copy(s.head).addScaledVector(s.dir, -length); s.mesh.quaternion.setFromUnitVectors(Y, s.dir); s.mesh.scale.set(r, length, r);
    light.position.copy(s.head); flash = Math.max(flash, 18 + 32 * s.power);
  }

  let level = 0, rainClock = 0, dripClock = 0, full = false, clock = 0;
  return {
    update(dt: number, _g: Game) {
      clock += dt; camera.getWorldQuaternion(camQ);
      const preview = PREVIEW.state === "charge" && SPELL.current === ME;
      const charge = SPELL.current !== ME ? 0 : preview ? 1 : FX.charge;
      level = charge > 0 ? charge : 0;
      spearHiss(preview ? 0 : level);
      if (pending) { pending.wait -= dt; if (pending.wait <= 0) { const p = pending.power; pending = undefined; launch(p); } }

      // The rain near the hand: it falls, brakes, hangs, and streams in.
      if (level > 0 && dt > 0) {
        rainClock += dt * (60 + 240 * level);
        for (; rainClock >= 1; rainClock--) {
          a.set(rand(-1.5, 2), rand(-0.6, 1.1), -rand(0.6, 3.2)).applyMatrix4(camera.matrixWorld);
          const d = drop(HANG, a.x, a.y, a.z, rand(0.0035, 0.008), rand(0.3, 0.75) - 0.2 * level); d.v.set(0.1, -rand(5, 8), 0);
        }
      }
      // The spear in the hand.
      const shown = pending ? pending.power : level, showing = level > 0 || pending !== undefined, length = lengthAt(shown);
      if (showing) {
        hold(length); const r = HOLD.radius * (0.45 + 0.55 * Math.min(1, shown * 1.6)) * (1 + 0.04 * Math.sin(clock * 23));
        held.position.copy(tail); held.quaternion.setFromUnitVectors(Y, axis); held.scale.set(r, length, r);
        light.position.copy(grip).addScaledVector(axis, 0.3);
      } else held.scale.setScalar(1e-4);
      if (level > 0) {
        dripClock += dt * (18 + 30 * level);
        for (; dripClock >= 1; dripClock--) { const k = rand(0.15, 0.95) * length; a.copy(tail).addScaledVector(axis, k); const d = drop(FREE, a.x, a.y, a.z, rand(0.0018, 0.0036), rand(0.25, 0.5), 5, 1); d.v.set(rand(-0.15, 0.15), rand(-0.3, 0.05), rand(-0.15, 0.15)); }
      }
      if (level >= 1 && !full && !preview) { full = true; spearReady(); FX.shake = Math.min(1, FX.shake + 0.06); for (let i = 0; i < 40; i++) { a.copy(tail).addScaledVector(axis, rand(0, length)); const d = drop(FREE, a.x, a.y, a.z, rand(0.0025, 0.0045), rand(0.2, 0.4), 3, 4); d.v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(0.8); } }
      if (level <= 0) full = false;

      for (const s of shots) if (s.on && dt > 0) fly(s, dt);
      flash *= Math.exp(-dt * 8); light.intensity = Math.max(flash, showing ? 0.4 + 2.2 * shown * shown : 0);

      // Drops.
      for (let i = 0; i < DROPS; i++) {
        const d = dropList[i];
        if (d.on) {
          d.age += dt; a.copy(d.p);
          if (d.mode === FREE) { d.v.multiplyScalar(Math.exp(-d.drag * dt)); d.v.y -= d.fall * dt; d.p.addScaledVector(d.v, dt); const y = floor(d.p.x, d.p.z); if (d.p.y < y) { d.p.y = y; d.v.y *= -0.2; d.v.x *= 0.4; d.v.z *= 0.4; d.age += dt * 3; } if (d.age >= d.life) d.on = false; }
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
        const w = d.size * (0.35 + 0.65 * near) * (d.mode === IN ? 1 - 0.5 * d.age / d.life : 1);
        drops.mesh.setMatrixAt(i, matrix.compose(d.p, quat, scale.set(w * 0.75, w * stretch, w * 0.75)));
        drops.fade.array[i] = d.mode === FREE ? Math.min(1, (1 - d.age / d.life) * 1.6) * 0.75 : d.mode === HANG ? Math.min(1, d.age * 6) * 0.8 : 0.9;
      }
      // Drops that circle the spear.
      for (let i = 0; i < ORBIT; i++) {
        const o = orbits[i], j = DROPS + i;
        if (level <= 0.08) { drops.mesh.setMatrixAt(j, matrix.makeScale(0, 0, 0)); drops.fade.array[j] = 0; continue; }
        const u = o.turn + clock * o.speed, k = (o.at + clock * 0.12) % 1, r = HOLD.radius * o.far * (1 + 0.3 * Math.sin(u * 0.7));
        b.crossVectors(axis, Y).normalize(); c.crossVectors(axis, b); a.copy(tail).addScaledVector(axis, k * length).addScaledVector(b, Math.cos(u) * r).addScaledVector(c, Math.sin(u) * r);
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
      for (const m of [drops, mist, ripples]) { m.mesh.instanceMatrix.needsUpdate = true; m.fade.needsUpdate = true; }
    },
  };
}
