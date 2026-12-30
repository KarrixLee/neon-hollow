// Lit boards and big screens that can be blown apart (screens.ts draws them). A light knock makes one flicker; a hard one,
// or a second knock soon after, bursts its face into pieces of its own picture that fly, tumble and lie lit in the street,
// then flicker as broken ones do. The dark box behind is left: it crackles, smokes, drips sparks and, if it was big, burns.
// Every weapon can do it: FX.boardLine (a line that meets a face), FX.boardsNear (a blast near one), and lightning.ts aims at them.
import * as THREE from "three/webgpu";
import type { Town } from "../town.ts";
import type { Board } from "../screens.ts";
import { rand, type Effects } from "./effects.ts";
import { FX, hit, impact } from "./fx.ts";
import { boardShatter, crackle, swordGlass, zap } from "./sound.ts";

/** What can be tuned (F2, "Breaking: lit boards"). */
export const BOARD_BREAK = {
  /** How much one knock counts, and how much more a full one: at 1 the board bursts. */
  knock: 0.5, knockFull: 0.6,
  /** Metres a side of a piece of the face, about. */
  piece: 0.75,
  /** How fast the pieces fly out of the face, and up (m/s). */
  out: 5, up: 2.2,
  /** How long the pieces lie lit before they flicker as broken ones do, and how long before they are taken away (s). */
  lit: 2.5, keep: 45,
  /** How big the blast is (light, sparks, shake), times. */
  blast: 1,
  /** How full a charge must be to blow out a building's wall (0 to 1); less only marks it with sparks and dust. */
  wall: 0.9,
};

type Shard = { c: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; spin: THREE.Vector3; /** The three corners about its middle, on the face. */ local: THREE.Vector3[]; still: boolean; bounced: boolean; reach: number };
type Wreck = { board: Board; mesh: THREE.Mesh; shards: Shard[]; age: number; moving: boolean; torn: boolean; normal: THREE.Vector3 };

export type Breaker = ReturnType<typeof boardBreaker>;
export function boardBreaker(town: Town, fx: Effects, later: (seconds: number, f: () => void) => void) {
  const { scene, camera, net } = town;
  const all = () => (scene.getObjectByName("screens")?.userData.boards ?? []) as Board[];
  const knocks = new Map<Board, number>(), wrecks: Wreck[] = [];
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), dq = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

  /** Where on a board's face (its right, its up, out of it) a point is. */
  const local = (b: Board, p: THREE.Vector3) => { v0.subVectors(p, b.at); return [v0.dot(b.right), v0.y, v0.dot(b.normal)] as const; };
  /** The first face the line a→b meets (a little beyond its edge counts), and where. */
  function onLine(a: THREE.Vector3, b: THREE.Vector3): { board: Board; point: THREE.Vector3 } | undefined {
    const d = v1.subVectors(b, a); let best: Board | undefined, bt = Infinity;
    for (const k of all()) {
      if (k.broken) continue; const denom = d.dot(k.normal); if (Math.abs(denom) < 1e-6) continue;
      const t = v0.subVectors(k.at, a).dot(k.normal) / denom; if (t < 0 || t > 1 || t >= bt) continue;
      const px = a.x + d.x * t - k.at.x, py = a.y + d.y * t - k.at.y, pz = a.z + d.z * t - k.at.z;
      if (Math.abs(px * k.right.x + pz * k.right.z) < k.w / 2 + 0.25 && Math.abs(py) < k.h / 2 + 0.25) { best = k; bt = t; }
    }
    return best && { board: best, point: a.clone().addScaledVector(v1.subVectors(b, a), bt) };
  }
  /** How far a point is from a board's face. */
  const away = (b: Board, p: THREE.Vector3) => { const [u, v, n] = local(b, p); return Math.hypot(Math.max(0, Math.abs(u) - b.w / 2), Math.max(0, Math.abs(v) - b.h / 2), n); };

  /** A knock on a board at `point`: it flickers, or, with enough, it bursts. */
  function knock(b: Board, point: THREE.Vector3, power: number) {
    if (b.broken || !b.mesh) return; const eye = camera.position, far = eye.distanceTo(point), now = (knocks.get(b) ?? 0) + BOARD_BREAK.knock + BOARD_BREAK.knockFull * power; knocks.set(b, now); zap(far, power);
    fx.flash.position.copy(point).addScaledVector(b.normal, 1.5); fx.flash.intensity = Math.max(fx.flash.intensity, 900 * (1 + power)); fx.spray(point, 40 + 40 * power, "spark", 8, 2); fx.spray(point, 1, "flash", 0); fx.glitchAt(point, 0.3 + 0.3 * power);
    if (now < 1) {
      // Torn for a moment, then whole again; the knock wears off in a few seconds.
      const a = b.mesh.geometry.attributes.board as THREE.BufferAttribute; for (let i = 0; i < 4; i++) a.setW(b.first + i, 2); a.needsUpdate = true;
      later(0.35, () => { if (b.broken) return; for (let i = 0; i < 4; i++) a.setW(b.first + i, 1); a.needsUpdate = true; });
      later(4, () => { if (!b.broken) knocks.set(b, Math.max(0, (knocks.get(b) ?? 0) - BOARD_BREAK.knock)); });
      hit(eye, point, 0.2, 0.02, 30); return;
    }
    burst(b, point, power);
  }

  /** The face bursts: it goes, and pieces of its picture fly; the box behind it sparks, smokes and burns. */
  function burst(b: Board, point: THREE.Vector3, power: number) {
    const g = b.mesh!.geometry, P = g.attributes.position as THREE.BufferAttribute, M = g.attributes.board as THREE.BufferAttribute; b.broken = true; knocks.delete(b);
    const corner = [0, 1, 2, 3].map(i => new THREE.Vector3().fromBufferAttribute(P, b.first + i)), mark = [M.getX(b.first), M.getY(b.first), M.getZ(b.first)];
    // The face is taken away (its four corners put together), and only those few numbers are sent again.
    for (let i = 0; i < 4; i++) P.setXYZ(b.first + i, b.at.x, b.at.y, b.at.z); P.addUpdateRange(b.first * 3, 12); P.needsUpdate = true;
    const eye = camera.position, far = eye.distanceTo(point), big = Math.min(2.2, Math.max(0.35, Math.sqrt(b.w * b.h) / 3.5)) * BOARD_BREAK.blast, out = b.normal;
    // The blast.
    const s = point.clone().project(camera); if (s.z < 1 && Math.abs(s.x) < 1 && Math.abs(s.y) < 1 && far < 60) impact(3, new THREE.Vector2((s.x + 1) / 2, (1 - s.y) / 2));
    hit(eye, point, 0.35 + 0.35 * big, 0.05 + 0.04 * big, 35); if (!boardShatter(far, big) && far < 40) swordGlass(Math.min(1, 0.5 + 0.4 * big)); crackle(far);
    fx.blast.position.copy(point).addScaledVector(out, 1.2); fx.blast.intensity = Math.max(fx.blast.intensity, 900 * big);
    fx.flash.position.copy(point).addScaledVector(out, 2); fx.flash.intensity = Math.max(fx.flash.intensity, 2400 * big);
    const front = point.clone().addScaledVector(out, 0.3), n = (k: number) => Math.round(k * big);
    fx.spray(front, 1, "core", 0); fx.spray(front, n(110), "spark", 12, 3); fx.spray(front, n(70), "neon", 10, 2.5); fx.spray(front, n(80), "glass", 9, 2.5); fx.spray(front, n(40), "shard", 8, 2); fx.spray(front, n(10), "fireball", 4, 1.5);
    fx.glitchAt(point, 0.55 + 0.25 * Math.min(1, big)); fx.blastFrom(point); FX.busy = Math.max(FX.busy, 4);
    // A second pop, somewhere else on it.
    later(0.22 + rand(0, 0.12), () => { const p = b.at.clone().addScaledVector(b.right, rand(-0.4, 0.4) * b.w).setY(b.at.y + rand(-0.3, 0.3) * b.h).addScaledVector(out, 0.3); fx.spray(p, n(50), "spark", 9, 2); fx.spray(p, n(20), "neon", 7, 2); fx.spray(p, n(5), "fireball", 3, 1); fx.glitchAt(p, 0.35); crackle(eye.distanceTo(p)); fx.flash.position.copy(p); fx.flash.intensity = Math.max(fx.flash.intensity, 1200 * big); });
    // Lightning runs over what is left for a second; sparks and bits of glass drip from its bottom edge; smoke rises.
    const spot = () => b.at.clone().addScaledVector(b.right, rand(-0.5, 0.5) * b.w).setY(b.at.y + rand(-0.5, 0.5) * b.h).addScaledVector(out, 0.05);
    for (let k = 0; k < 10; k++) later(0.05 + k * 0.11, () => fx.bolt(spot(), spot(), { width: 0.03 + 0.02 * big, branches: 2, life: 0.12, calm: 0.4 }));
    for (let k = 1; k <= 16; k++) later(k * 0.2, () => { const at = b.at.clone().addScaledVector(b.right, rand(-0.45, 0.45) * b.w).setY(b.at.y - b.h / 2).addScaledVector(out, 0.1); fx.spray(at, 10, "spark", 2, 0.4); if (k % 2) fx.spray(at, 5, "glass", 1.5, 0.4); if (k % 4 === 0) crackle(eye.distanceTo(at) + 6); });
    for (let k = 0; k < 24; k++) later(0.3 + k * 0.25, () => fx.spray(b.at.clone().addScaledVector(b.right, rand(-0.4, 0.4) * b.w).setY(b.at.y + b.h * 0.4).addScaledVector(out, 0.3), 2, "smoke", 0.4, 0.9));
    if (b.w * b.h > 8) fx.fire(() => b.at.clone().setY(b.at.y - b.h / 2 + 0.05).addScaledVector(out, 0.15), b.right, b.w * 0.5, 0.25, 7);

    // The pieces: a grid over the face, its inner points jittered, each cell cut in two along one diagonal or the other.
    const cols = Math.max(2, Math.min(9, Math.round(b.w / BOARD_BREAK.piece))), rows = Math.max(2, Math.min(7, Math.round(b.h / BOARD_BREAK.piece)));
    const grid: { u: number; v: number }[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) grid.push({ u: (i + (i > 0 && i < cols ? rand(-0.35, 0.35) : 0)) / cols, v: (j + (j > 0 && j < rows ? rand(-0.35, 0.35) : 0)) / rows });
    const at = (k: { u: number; v: number }) => corner[0].clone().addScaledVector(v0.subVectors(corner[1], corner[0]), k.u).addScaledVector(v1.subVectors(corner[3], corner[0]), k.v);
    const tris: { u: number; v: number }[][] = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = grid[j * (cols + 1) + i], b_ = grid[j * (cols + 1) + i + 1], c = grid[(j + 1) * (cols + 1) + i + 1], d = grid[(j + 1) * (cols + 1) + i];
      if (Math.random() < 0.5) tris.push([a, b_, c], [a, c, d]); else tris.push([a, b_, d], [b_, c, d]);
    }
    // Each piece is drawn on both sides: its front is the picture, its back the dark of the board's box.
    const count = tris.length * 6, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), mk = new Float32Array(count * 4), shards: Shard[] = [];
    const hitAt = point.clone();
    tris.forEach((t, i) => {
      const corners = t.map(at), c = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3);
      for (let k = 0; k < 6; k++) { const s = k < 3 ? t[k] : t[5 - k], o = (i * 6 + k); uv[o * 2] = s.u; uv[o * 2 + 1] = s.v; mk.set([mark[0], mark[1], mark[2], k < 3 ? 1 : 0], o * 4); }
      const off = c.clone().sub(hitAt), d = off.length(), radial = off.clone().addScaledVector(out, -off.dot(out)).normalize(), near = 1 / (1 + d * 0.35);
      const v = out.clone().multiplyScalar(BOARD_BREAK.out * rand(0.4, 1.1) * (0.6 + 0.6 * power) * (0.5 + near)).addScaledVector(radial, rand(0.5, 3) * (0.7 + power)).add(new THREE.Vector3(0, BOARD_BREAK.up * rand(0.3, 1.3), 0));
      shards.push({ c, q: new THREE.Quaternion(), v, spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(rand(3, 11)), local: corners.map(p => p.sub(c)), still: false, bounced: false, reach: 0 });
    });
    const geometry = new THREE.BufferGeometry(), dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", dyn(pos, 3)); geometry.setAttribute("normal", dyn(nor, 3)); geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geometry.setAttribute("board", new THREE.BufferAttribute(mk, 4));
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1));
    const mesh = new THREE.Mesh(geometry, b.mesh!.material); mesh.userData.threeRTMeshlets = false; mesh.onBeforeRender = () => {}; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
    const w: Wreck = { board: b, mesh, shards, age: 0, moving: true, torn: false, normal: out.clone() }; lay(w); wrecks.push(w);
    // Only so many lie about at once.
    while (wrecks.length > 8) drop(wrecks.shift()!);
  }
  /** Writes where each piece's corners are now, and which way it faces. */
  function lay(w: Wreck) {
    const pos = (w.mesh.geometry.attributes.position as THREE.BufferAttribute), nor = (w.mesh.geometry.attributes.normal as THREE.BufferAttribute), P = pos.array as Float32Array, Q = nor.array as Float32Array;
    w.shards.forEach((s, i) => {
      const n = v1.copy(w.normal).applyQuaternion(s.q);
      for (let k = 0; k < 6; k++) { const o = (i * 6 + k) * 3, p = v0.copy(s.local[k < 3 ? k : 5 - k]).applyQuaternion(s.q).add(s.c), f = k < 3 ? 1 : -1; P[o] = p.x; P[o + 1] = p.y; P[o + 2] = p.z; Q[o] = n.x * f; Q[o + 1] = n.y * f; Q[o + 2] = n.z * f; }
    });
    pos.needsUpdate = nor.needsUpdate = true;
  }
  function drop(w: Wreck) { scene.remove(w.mesh); w.mesh.geometry.dispose(); }

  const lowest = (s: Shard) => { let low = 0; for (const p of s.local) low = Math.min(low, v0.copy(p).applyQuaternion(s.q).y); return low; };
  function update(dt: number) {
    for (let i = wrecks.length - 1; i >= 0; i--) {
      const w = wrecks[i]; w.age += dt;
      if (w.age > BOARD_BREAK.keep) { drop(w); wrecks.splice(i, 1); continue; }
      if (!w.torn && w.age > BOARD_BREAK.lit) { w.torn = true; const a = w.mesh.geometry.attributes.board as THREE.BufferAttribute; for (let k = 0; k < a.count; k++) if (a.getW(k) > 0.5) a.setW(k, 2); a.needsUpdate = true; }
      if (!w.moving) continue; let moving = false;
      for (const s of w.shards) {
        if (s.still) continue; moving = true;
        s.v.y -= 9.8 * dt; s.v.multiplyScalar(Math.exp(-0.5 * dt)); s.c.addScaledVector(s.v, dt);
        dq.setFromEuler(new THREE.Euler(s.spin.x * dt, s.spin.y * dt, s.spin.z * dt)); s.q.premultiply(dq);
        // The ground under it, or the roof, for a board on a roof.
        const floor = net.height(s.c.x, s.c.z) + (w.board.kind === 2 ? net.top(s.c.x, s.c.z) : 0) + 0.02, low = lowest(s);
        if (s.c.y + low > floor) continue;
        if (!s.bounced && s.v.y < -2.5) {
          s.bounced = true; s.c.y = floor - low; s.v.y *= -0.25; s.v.x *= 0.45; s.v.z *= 0.45; s.spin.multiplyScalar(0.35);
          if (Math.random() < 0.3) { fx.spray(s.c, 4, "spark", 2, 0.5); fx.spray(s.c, 3, "glass", 1.5, 0.6); }
          continue;
        }
        // It comes to lie flat, face up or face down, as it fell.
        const n = v1.copy(w.normal).applyQuaternion(s.q); dq.setFromUnitVectors(n, n.y >= 0 ? UP : DOWN); s.q.premultiply(dq); s.c.y = floor + 0.004 * (w.shards.indexOf(s) % 5); s.still = true;
      }
      // Pieces that never land (thrown off a roof into the dark) are left where they are after a while.
      if (w.age > 8) for (const s of w.shards) s.still = true;
      lay(w); if (!moving) w.moving = false;
    }
  }
  function clear() {
    knocks.clear(); for (const w of wrecks) drop(w); wrecks.length = 0;
  }
  /** Boards whose face is within `radius` of `point` are knocked, the nearer the harder. */
  function near(point: THREE.Vector3, radius: number, power: number) {
    for (const b of all()) { if (b.broken || b.at.distanceTo(point) > radius + Math.max(b.w, b.h)) continue; const d = away(b, point); if (d >= radius) continue; const [u, v] = local(b, point); knock(b, b.at.clone().addScaledVector(b.right, Math.max(-b.w / 2, Math.min(b.w / 2, u))).setY(b.at.y + Math.max(-b.h / 2, Math.min(b.h / 2, v))), power * (1 - 0.5 * d / radius) + 0.3); }
  }
  FX.boardLine = (a, b, power) => { const h = onLine(a, b); if (!h) return undefined; knock(h.board, h.point, power); return h.point; };
  FX.boardsNear = near;
  /* For testing. */ (globalThis as any).NEON_BOARDS = { all, knock, burst, wrecks, onLine };
  return { knock, near, onLine, update, clear };
}
