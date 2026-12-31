// Lightning Arc: the right hand casts a bolt at what it points at, and what stands in the street can be broken. The
// first hit puts a copy of our own in place of the city's part (`CityStream.remove`), which then jolts and crackles;
// cars blow apart on the third hit and burn, a vending machine bursts on the second, a hydrant breaks into a fountain,
// and the small things (bicycles, signs, crates, posts, seats) shatter on the first. Lamp posts, traffic lights and sign
// posts fall over (and what they fall on is struck); power boxes, phones and lit wall signs blow up in blue; shop windows
// burst into glass. Lit boards and screens: boards.ts. Effects: effects.ts.
import * as THREE from "three/webgpu";
import { attribute, float, floor, fract, hash as hash0, mix, positionLocal, sin, smoothstep, time, uniform, vec3 } from "three/tsl";
import type { Town } from "../town.ts";
import type { Board } from "../screens.ts";
import { BOARD_BREAK, boardBreaker } from "./boards.ts";
import { Effects, noise, rand } from "./effects.ts";
import { FX, HELD, SPELL, TARGETS, hit, impact, inWall, type Target } from "./fx.ts";
import type { Game, System } from "./game.ts";
import { APPEAR, BACK, BURST, IDLE_AT, KNUCKLE, ROLL, SNAP, SPARK_IDLE, TURN, sparkAt } from "./idle.ts";
import { boom, boxBurst, crackle, hum, lampCrash, ready, swordGlass, wallBlast, warm, zap } from "./sound.ts";

type N = any;
const hash = hash0 as (x: N) => N;
const LINEAR = (b: number) => (b / 255) ** 2.2;

/** What can be broken, and how: hits it takes, how it breaks, where its middle is (m up), how near the line of sight it is hit (m), and for a post, how tall it is (it is hit anywhere up it). */
type Style = "car" | "vending" | "hydrant" | "shatter" | "topple" | "electric" | "glass";
const BREAKABLE: { match: RegExp; hp: number; style: Style; middle: number; reach: number; tall?: number }[] = [
  { match: /^car\.(?!lamp)/, hp: 3, style: "car", middle: 0.75, reach: 2.2 },
  { match: /^prop\.vending/, hp: 2, style: "vending", middle: 0.9, reach: 1.1 },
  { match: /^prop\.hydrant/, hp: 1, style: "hydrant", middle: 0.4, reach: 0.7 },
  { match: /^(road\.(light|signal)|lamp\.pole)/, hp: 2, style: "topple", middle: 1.2, reach: 0.55, tall: 7 },
  { match: /^(road\.(lamp|pedsignal|noparking|limit|stop|crossing|mirror)|prop\.nobori)/, hp: 1, style: "topple", middle: 1, reach: 0.5, tall: 3.2 },
  { match: /^(road\.(transformer|cabinet)|box\.power|prop\.phone|open\.machine|lamp\.sign)/, hp: 2, style: "electric", middle: 0.7, reach: 0.9 },
  { match: /^ac\.(unit|small|wall)/, hp: 1, style: "electric", middle: 0.35, reach: 0.6 },
  { match: /^(shop\.(pane|case)|glass\.pane)/, hp: 1, style: "glass", middle: 1.2, reach: 1.1 },
  { match: /^(prop\.(bicycle|aboard|standsign|crates|cartons|pot|bags|stakes|rack|busstop|cone|recycling|postbox|bench|planter|scooter|trolley|pails|ash|pylon|tins|foams|bundle)|road\.(soft|guardpipe|post|stonepost|bollard|chain|guardend|meter)|open\.seat|foot\.(bin|bottles|pots|umbrellas)|shop\.lantern|sign\.)/, hp: 1, style: "shatter", middle: 0.5, reach: 0.8 },
];
const kindOf = (piece: string) => BREAKABLE.find(b => b.match.test(piece));

type Chunk = { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; low: number; still: boolean; /** What is left of a car, which burns. */ stays: boolean; age: number };
type Thing = { name: string; style: Style; middle: number; reach: number; at: THREE.Vector3; matrix: THREE.Matrix4; tint: THREE.Color; mesh?: THREE.Mesh; material?: THREE.MeshStandardNodeMaterial; glow: N; burn: N; heat: N; hp: number; bounce: number; bounceV: number; rock: number; rockV: number; /** Where it has been shoved to, and how fast it is going; which way it tips; how long it still shakes. */ shove: THREE.Vector3; shoveV: THREE.Vector3; tip: THREE.Vector3; shake: number; dead: boolean; chunks: Chunk[]; fountain: number;
  /** A post: how tall it is (m), and as it falls, how far over it is (radians) and how fast it goes. */ tall: number; fall: number; fallV: number; down: boolean };

export async function lightning(town: Town): Promise<System> {
  const { scene, city, net, camera } = town, fx = new Effects(scene, camera, (x, z) => net.height(x, z));
  const shapes = new Map<string, Promise<THREE.BufferGeometry>>(), things: Thing[] = [], soon: { at: number; f: () => void }[] = [];
  let clock = 0;

  /** A part's own mesh, coloured as the city colours it: its tint where the mesh says so. */
  const shape = (name: string, tint: THREE.Color) => {
    const key = `${name}#${tint.getHexString()}`;
    if (!shapes.has(key)) shapes.set(key, city.mesh(name, name.startsWith("car.") ? 40000 : 15000).then(m => {
      const n = m.position.length / 3, color = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const painted = m.surf[i * 4 + 3] >= 128; color[i * 3] = LINEAR(m.surf[i * 4]) * (painted ? tint.r : 1); color[i * 3 + 1] = LINEAR(m.surf[i * 4 + 1]) * (painted ? tint.g : 1); color[i * 3 + 2] = LINEAR(m.surf[i * 4 + 2]) * (painted ? tint.b : 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(m.position, 3)); g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3)); g.setAttribute("color", new THREE.BufferAttribute(color, 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1)); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
    }));
    return shapes.get(key)!;
  };
  /** Paint that lightning crawls over, then that burns black and glows in its cracks. */
  const own_ = (k: "glow" | "burn" | "heat") => uniform(0).onObjectUpdate(({ object }: any) => (object?.userData?.thing as Thing | undefined)?.[k].value ?? 0);
  const shared = { glow: own_("glow"), burn: own_("burn"), heat: own_("heat") };
  const paint = (o: { glow: N; burn: N; heat: N }) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.38, metalness: 0.25 }), base: N = attribute("color", "vec3"), t: N = time, p: N = positionLocal;
    const crawl: N = fract(sin(p.x.mul(13).add(p.y.mul(29)).add(p.z.mul(17)).add(floor(t.mul(24)))).mul(43758.5)).pow(18), ember: N = smoothstep(0.3, 0.62, noise((p.xz as N).add((p.y as N).mul(0.6)).mul(0.9), "b")).mul(sin(t.mul(2.3).add(p.x.mul(5))).mul(0.25).add(0.75));
    m.colorNode = mix(base, vec3(0.012, 0.011, 0.01), o.burn); m.roughnessNode = mix(float(0.38), float(0.95), o.burn);
    m.emissiveNode = vec3(0.35, 0.85, 1).mul(crawl.mul(6).add(0.25)).mul(o.glow).add(vec3(1, 0.32, 0.06).mul(ember.mul(2.2)).mul(o.heat)); return m;
  };
  const PAINT = paint(shared); PAINT.side = THREE.DoubleSide;
  /** Solid bits of metal, all one shape scaled every way: they have thickness, as no piece of a shell has. */
  const BIT = (() => { const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position as THREE.BufferAttribute, n = p.count; for (let i = 0; i < n; i++) p.setXYZ(i, p.getX(i) * rand(0.6, 1.3), p.getY(i) * rand(0.4, 0.8), p.getZ(i) * rand(0.7, 1.2)); g.computeVertexNormals();
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.06), 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1)); g.computeBoundingSphere(); return g; })();
  /** Drawn as a plain mesh: three's meshlet pipeline would cut each new one into clusters on the spot, a tenth of a second or more. */
  const plain = (m: THREE.Mesh) => { m.onBeforeRender = () => {}; return m; };
  /** Puts our own copy where the city's part was, and takes the city's away. */
  async function own(o: Thing) {
    const g = await shape(o.name, o.tint); if (o.mesh) return;
    o.material = PAINT; o.mesh = plain(new THREE.Mesh(g, o.material)); o.mesh.userData.thing = o; o.mesh.matrixAutoUpdate = false; o.mesh.matrix.copy(o.matrix); o.mesh.castShadow = o.mesh.receiveShadow = true; scene.add(o.mesh);
    city.remove(o.name, o.at.x, o.at.z);
  }
  const turnOf = (o: Thing) => new THREE.Matrix4().extractRotation(o.matrix);

  /** What the hand points at: the breakable thing nearest the line of sight, or the street. */
  function register() {
    const eye = camera.position;
    for (const c of city.find("", eye.x, eye.z, 48)) {
      const k = kindOf(c.piece); if (!k) continue; const at = new THREE.Vector3().setFromMatrixPosition(c.matrix); if (things.some(t => t.at.distanceToSquared(at) < 0.04 && t.name === c.piece)) continue;
      things.push({ name: c.piece, style: k.style, middle: k.middle, reach: k.reach, at, matrix: c.matrix, tint: c.tint, glow: { value: 0 }, burn: { value: 0 }, heat: { value: 0 }, hp: k.hp, bounce: 0, bounceV: 0, rock: 0, rockV: 0, shove: new THREE.Vector3(), shoveV: new THREE.Vector3(), tip: new THREE.Vector3(1, 0, 0), shake: 0, dead: false, chunks: [], fountain: 0, tall: k.tall ?? 0, fall: 0, fallV: 0, down: false });
    }
  }
  /** The nearest screen or board face the line of sight meets, within 90 m, and how far. */
  function boardOnSight(eye: THREE.Vector3, dir: THREE.Vector3): { board: Board; t: number } | undefined {
    const boards = (town.scene.getObjectByName("screens")?.userData.boards ?? []) as Board[]; let out: { board: Board; t: number } | undefined;
    for (const b of boards) {
      if (b.broken) continue; const denom = dir.dot(b.normal); if (denom > -0.05) continue; const t = b.at.clone().sub(eye).dot(b.normal) / denom; if (t <= 0 || t > 90 || (out && t > out.t)) continue;
      const p = eye.clone().addScaledVector(dir, t).sub(b.at); if (Math.abs(p.dot(b.right)) < b.w / 2 && Math.abs(p.y) < b.h / 2) out = { board: b, t };
    }
    return out;
  }
  /** The place up a post nearest the line of sight from `eye` along `dir`. */
  const onPost = (o: Thing, eye: THREE.Vector3, dir: THREE.Vector3) => { const w = o.at.clone().sub(eye), b = dir.y, e = dir.dot(w), s = 1 - b * b < 1e-6 ? 0 : (b * e - w.y) / (1 - b * b); return o.at.clone().setY(o.at.y + Math.max(0.3, Math.min(o.tall, s))); };
  /** The place on a thing nearest `p`: up a post, or its middle. */
  const nearest = (o: Thing, p: THREE.Vector3) => o.at.clone().setY(o.at.y + (o.tall ? Math.max(0.3, Math.min(o.tall, p.y - o.at.y)) : o.middle));
  function aim(): { thing?: Thing; target?: Target; board?: Board; point: THREE.Vector3; wall?: boolean } {
    register(); const eye = camera.position, dir = camera.getWorldDirection(new THREE.Vector3()); let best: Thing | undefined, score = Infinity;
    const seen = boardOnSight(eye, dir), onBoard = seen && { board: seen.board, point: eye.clone().addScaledVector(dir, seen.t) };
    // A ghost (or anything else in TARGETS) is aimed at as a car is, and before one if it is as near the line.
    let mark: Target | undefined;
    for (const t of TARGETS) {
      if (!t.alive) continue; const to = t.at.clone().sub(eye), d = to.length(); /* One that flies is reached farther off. */ if (d > (t.vel ? 70 : 48) || to.dot(dir) < 0) continue;
      const off = to.clone().sub(dir.clone().multiplyScalar(to.dot(dir))).length(); if (off > t.reach + d * 0.05) continue;
      const s = off / (t.reach + d * 0.05) + d * 0.012 - 0.1; if (s < score) { score = s; mark = t; }
    }
    for (const o of things) {
      if (o.dead) continue; const centre = o.tall ? onPost(o, eye, dir) : o.at.clone().setY(o.at.y + o.middle), to = centre.clone().sub(eye), d = to.length(); if (d > 48 || to.dot(dir) < 0) continue;
      const off = to.clone().sub(dir.clone().multiplyScalar(to.dot(dir))).length(); if (off > o.reach + d * 0.05) continue;
      const s = off / (o.reach + d * 0.05) + d * 0.012; if (s < score) { score = s; best = o; }
    }
    if (mark && !best && !(onBoard && seen!.t < mark.at.distanceTo(eye) - 1)) return { target: mark, point: mark.at.clone() };
    if (onBoard && (!best || seen!.t < best.at.distanceTo(eye) - 2)) return onBoard;
    if (best?.tall) return { thing: best, point: onPost(best, eye, dir) };
    if (best) { const big = best.style === "car"; return { thing: best, point: best.at.clone().add(new THREE.Vector3(rand(-0.4, 0.4) * (big ? 1 : 0.3), best.middle * (big ? rand(1.2, 1.6) : 1), rand(-0.4, 0.4) * (big ? 1 : 0.3)).applyMatrix4(turnOf(best))) }; }
    for (let s = 1; s < 70; s += 0.5) { const p = eye.clone().addScaledVector(dir, s); if (p.y <= net.height(p.x, p.z) + 0.05) return { point: p }; if (inWall(net, p)) return { point: p, wall: true }; }
    return { point: eye.clone().addScaledVector(dir, 40) };
  }

  /** Impact frames for a big blow, its lines running from `p`, if that is in sight. */
  const flash = (p: THREE.Vector3) => { const s = p.clone().project(camera); if (s.z < 1 && Math.abs(s.x) < 1 && Math.abs(s.y) < 1) impact(3, new THREE.Vector2((s.x + 1) / 2, (1 - s.y) / 2)); };

  function strike(o: Thing, point: THREE.Vector3, damage = 1, power = 0, felt = true) {
    const eye = camera.position; if (felt) { hit(eye, point, (o.style === "car" ? 0.28 : 0.2) + power * 0.3, 0.06 + power * 0.05); fx.spray(point, 40, "spark", 7, 1.5); fx.spray(point, 1, "flash", 0); } else fx.spray(point, 10, "spark", 5, 1); crackle(eye.distanceTo(point));
    if (o.dead) return;
    fx.spray(point, 8 + power * 12, "shard", 4, 1); fx.glitchAt(point, 0.18 + power * 0.2);
    const car = o.style === "car", away = point.clone().sub(eye).setY(0).normalize(), kick = 1 + power;
    o.hp -= damage; o.glow.value = 1.4; o.bounceV += (car ? 3.2 : 4) * kick; o.shoveV.addScaledVector(away, (car ? 1.1 : 1.6) * kick); o.shake = 0.35 + 0.2 * power;
    o.tip.set(away.z, 0, -away.x); o.rockV += (car ? 3.5 : 5) * kick;
    if (o.style === "glass") { if (o.hp <= 0) burstGlass(o, point); return; }
    void own(o).then(() => { if (o.hp <= 0 && !o.dead) soon.push({ at: clock + (o.style === "car" ? 0.18 : 0.05), f: () => o.style === "topple" ? topple(o, power) : breakUp(o) }); });
    // Arcs run over it for a moment.
    const r = o.style === "car" ? [0.8, 2] : [0.3, 0.3];
    for (let k = 0; k < 3; k++) { const a = o.at.clone().add(new THREE.Vector3(rand(-r[0], r[0]), o.middle * rand(0.7, 1.8), rand(-r[1], r[1])).applyMatrix4(turnOf(o))), b = o.at.clone().add(new THREE.Vector3(rand(-r[0], r[0]), o.middle * rand(0.4, 1.7), rand(-r[1], r[1])).applyMatrix4(turnOf(o))); fx.bolt(a, b, { width: 0.025, branches: 0, life: 0.14, delay: k * 0.05 }); }
  }

  /** Breaks a thing apart: a car in a grid of pieces of which the low middle stays and burns; anything else in eight that all fly. */
  function breakUp(o: Thing) {
    if (o.dead || !o.mesh) return; o.dead = true; o.glow.value = 0;
    const eye = camera.position, centre = o.at.clone().setY(o.at.y + o.middle), car = o.style === "car", ground = net.height(o.at.x, o.at.z);
    if (car) {
      flash(centre); hit(eye, centre, 1, 0.13, 30); void boom(eye.distanceTo(centre)); fx.blast.position.copy(centre).y += 1; fx.blast.intensity = 1800;
      fx.spray(centre, 1, "core", 0); fx.spray(centre, 48, "fireball", 8, 2.5); fx.dust(centre.clone().setY(ground), 18, 7); fx.spray(centre, 90, "spark", 14, 4); fx.spray(centre, 40, "neon", 11, 3); fx.spray(centre, 60, "shard", 9, 3); fx.spray(centre, 50, "glass", 9, 3);
      fx.ring(centre.clone().setY(ground + 0.08), 9); fx.blastFrom(centre); fx.glitchAt(centre, 0.7); fx.mark(centre.clone().setY(ground + 0.03), 2.8);
      // A second pop a moment later: the glitch comes back, and more shards.
      soon.push({ at: clock + 0.28, f: () => { fx.spray(centre.clone().add(new THREE.Vector3(rand(-0.6, 0.6), 0.3, rand(-1, 1))), 30, "shard", 6, 2); fx.spray(centre, 20, "neon", 8, 2); fx.spray(centre, 8, "fireball", 3, 2); fx.glitchAt(centre, 0.4); } });
      o.burn.value = 1; o.heat.value = 1;
    } else if (o.style === "vending") {
      hit(eye, centre, 0.75, 0.09, 22); void boom(eye.distanceTo(centre) + 25); fx.blast.position.copy(centre); fx.blast.intensity = 500;
      fx.spray(centre, 60, "spark", 9, 3); fx.spray(centre, 50, "neon", 8, 2.5); fx.spray(centre, 60, "shard", 7, 2.5); fx.spray(centre, 40, "glass", 7, 2); fx.spray(centre, 8, "fireball", 3, 1.5); fx.glitchAt(centre, 0.5); fx.blastFrom(centre); fx.mark(centre.clone().setY(ground + 0.03), 0.9);
      o.burn.value = 0.7; o.heat.value = 0.6;
    } else if (o.style === "electric") {
      // A short: a blue flash, a crack, lightning over it and sparks everywhere; then it burns a little.
      flash(centre); hit(eye, centre, 0.6, 0.08, 22); boxBurst(eye.distanceTo(centre)); void boom(eye.distanceTo(centre) + 20, 0.45); zap(eye.distanceTo(centre), 1); fx.flash.position.copy(centre); fx.flash.intensity = 2600; fx.blast.position.copy(centre); fx.blast.intensity = 300;
      fx.spray(centre, 1, "core", 0); fx.spray(centre, 110, "spark", 11, 3); fx.spray(centre, 60, "neon", 9, 2.5); fx.spray(centre, 30, "shard", 6, 2); fx.spray(centre, 4, "fireball", 2, 1); fx.glitchAt(centre, 0.6); fx.blastFrom(centre);
      for (let k = 0; k < 8; k++) { const a = centre.clone().add(new THREE.Vector3(rand(-1.5, 1.5), rand(-0.6, 1.5), rand(-1.5, 1.5))); fx.bolt(centre, a, { width: 0.03, branches: 2, life: 0.12, delay: k * 0.06 }); }
      for (let k = 1; k <= 10; k++) soon.push({ at: clock + k * 0.25, f: () => { fx.spray(centre, 8, "spark", 3, 1); if (k % 3 === 0) { crackle(eye.distanceTo(centre)); fx.bolt(centre, centre.clone().add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.4, 0.6), rand(-0.6, 0.6))), { width: 0.02, branches: 1, life: 0.08 }); } } });
      o.burn.value = 0.6; o.heat.value = 0.5;
    } else {
      hit(eye, centre, 0.3, 0.05, 12); fx.spray(centre, 30, "spark", 6, 2); fx.spray(centre, 14, "shard", 5, 2); fx.dust(centre.clone().setY(ground), 6, 2.5); fx.glitchAt(centre, 0.25);
      if (o.style === "hydrant") o.fountain = 18;
    }
    const g = o.mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute, col = g.attributes.color as THREE.BufferAttribute, idx = g.index!, box = g.boundingBox!, size = box.getSize(new THREE.Vector3());
    const long = size.x > size.z ? 0 : 2, cols = car ? 3 : 2, cut = box.min.y + size.y * 0.5, rel = (v: THREE.Vector3, c: number) => (v.getComponent(c) - box.min.getComponent(c)) / (size.getComponent(c) || 1);
    const keep = Array.from({ length: 11 }, (_, k) => k === 0 || Math.random() < 0.35), carCell = (v: THREE.Vector3) => { if (v.y < cut) return 0; const k = 1 + Math.min(4, Math.floor(rel(v, long) * 5)) * 2 + Math.min(1, Math.floor(rel(v, 2 - long) * 2)); return keep[k] ? 0 : k; };
    const cell = car ? carCell : (v: THREE.Vector3) => { const u = (v.getComponent(long) - box.min.getComponent(long)) / (size.getComponent(long) || 1), w = (v.getComponent(2 - long) - box.min.getComponent(2 - long)) / (size.getComponent(2 - long) || 1), h = (v.y - box.min.y) / (size.y || 1); return Math.min(cols - 1, Math.floor(u * cols)) * 4 + Math.min(1, Math.floor(w * 2)) * 2 + (h > 0.45 ? 1 : 0); };
    const P = pos.array as Float32Array, Q = nor.array as Float32Array, C = col.array as Float32Array, I = idx.array as Uint32Array, tris = idx.count / 3, where = new Uint8Array(tris), counts = new Uint32Array(car ? 11 : cols * 4), a = new THREE.Vector3();
    for (let t = 0; t < tris; t++) { const i0 = I[t * 3] * 3, i1 = I[t * 3 + 1] * 3, i2 = I[t * 3 + 2] * 3; a.set((P[i0] + P[i1] + P[i2]) / 3, (P[i0 + 1] + P[i1 + 1] + P[i2 + 1]) / 3, (P[i0 + 2] + P[i1 + 2] + P[i2 + 2]) / 3); const k = cell(a); where[t] = k; counts[k]++; }
    o.at.add(o.shove); const M = o.mesh.matrix.clone(), normalM = new THREE.Matrix3().getNormalMatrix(M); scene.remove(o.mesh);
    const kick = car ? 1 : o.style === "vending" ? 0.7 : o.style === "electric" ? 0.65 : 0.55;
    const me = M.elements, ne = normalM.elements;
    counts.forEach((count, k) => {
      if (!count) return; const n = count * 3, p = new Float32Array(n * 3), q = new Float32Array(n * 3), cc = new Float32Array(n * 3), mid = new THREE.Vector3(); let at = 0;
      for (let t = 0; t < tris; t++) if (where[t] === k) for (let j = 0; j < 3; j++, at += 3) {
        const s = I[t * 3 + j] * 3, x = P[s], z = P[s + 2], nx = Q[s], ny = Q[s + 1], nz = Q[s + 2]; let y = P[s + 1];
        if (car && k === 0) { if (y > cut) y = cut + (y - cut) * 0.55; y -= size.y * 0.035 * (1 + Math.sin(x * 5.3 + z * 3.1) * Math.sin(z * 4.7 - x * 2.3)) * Math.min(1, Math.max(0, (y - box.min.y) / size.y * 2)); }
        const wx = me[0] * x + me[4] * y + me[8] * z + me[12], wy = me[1] * x + me[5] * y + me[9] * z + me[13], wz = me[2] * x + me[6] * y + me[10] * z + me[14]; p[at] = wx; p[at + 1] = wy; p[at + 2] = wz; mid.x += wx; mid.y += wy; mid.z += wz;
        const ax = ne[0] * nx + ne[3] * ny + ne[6] * nz, ay = ne[1] * nx + ne[4] * ny + ne[7] * nz, az = ne[2] * nx + ne[5] * ny + ne[8] * nz, len = Math.hypot(ax, ay, az) || 1; q[at] = ax / len; q[at + 1] = ay / len; q[at + 2] = az / len;
        cc[at] = C[s]; cc[at + 1] = C[s + 1]; cc[at + 2] = C[s + 2];
      }
      mid.divideScalar(n); let low = 0; for (let i = 0; i < n; i++) { p[i * 3] -= mid.x; p[i * 3 + 1] -= mid.y; p[i * 3 + 2] -= mid.z; low = Math.min(low, p[i * 3 + 1]); }
      const piece = new THREE.BufferGeometry(); piece.setAttribute("position", new THREE.BufferAttribute(p, 3)); piece.setAttribute("normal", new THREE.BufferAttribute(q, 3)); piece.setAttribute("color", new THREE.BufferAttribute(cc, 3)); /* Indexed, as the paint was warmed up with. */ const seq = new Uint32Array(n); for (let i = 0; i < n; i++) seq[i] = i; piece.setIndex(new THREE.BufferAttribute(seq, 1)); piece.computeBoundingSphere();
      const mesh = plain(new THREE.Mesh(piece, o.material)); mesh.userData.thing = o; mesh.position.copy(mid); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
      const stays = car && k === 0, out = mid.clone().sub(centre).setY(0).normalize(), hard = stays ? 0.3 : rand(2.5, 6) * kick, up = stays ? rand(1.1, 1.5) : rand(4, 7.5) * kick;
      o.chunks.push({ mesh, v: out.multiplyScalar(hard).setY(up), spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(stays ? 0.5 : rand(4, 10)), low: -low * 0.6, still: false, stays, age: 0 });
    });
    // Bits of metal, thrown every way out of the blast.
    if (car) for (let i = 0; i < 24; i++) {
      const r = rand(0.05, 0.2), mesh = plain(new THREE.Mesh(BIT, o.material)); mesh.userData.thing = o; mesh.scale.set(r * rand(0.8, 2), r * rand(0.4, 1), r * rand(0.8, 1.6)); mesh.position.copy(centre).add(new THREE.Vector3(rand(-1, 1), rand(-0.3, 0.5), rand(-1, 1)).multiplyScalar(0.8)); mesh.quaternion.setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))); mesh.castShadow = true; scene.add(mesh);
      const out = mesh.position.clone().sub(centre).setY(0).normalize();
      o.chunks.push({ mesh, v: out.multiplyScalar(rand(3, 11)).setY(rand(3, 9)), spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(rand(6, 16)), low: mesh.scale.y * 0.5, still: false, stays: false, age: 0 });
    }
    if (car) {
      const left = o.chunks.filter(k => k.stays), along = new THREE.Vector3(long === 0 ? 1 : 0, 0, long === 2 ? 1 : 0).applyMatrix4(turnOf(o)), middle = new THREE.Vector3();
      fx.fire(() => left.length ? middle.set(0, 0, 0).add(left.reduce((s, k) => s.add(k.mesh.position), new THREE.Vector3()).divideScalar(left.length)) : o.at, along, size.getComponent(long) * 0.85, size.getComponent(2 - long) * 0.8, 30);
    } else if (o.style === "vending") fx.fire(() => o.at, new THREE.Vector3(1, 0, 0), 0.8, 0.5, 9);
    else if (o.style === "electric" && o.at.y - ground < 1) fx.fire(() => o.at, new THREE.Vector3(1, 0, 0), 0.5, 0.35, 5);
  }

  /** A post falls over, away from the blow, about its foot: slow, then fast; it lands with a crash, and strikes what it lands on. */
  function topple(o: Thing, power: number) {
    if (o.dead || !o.mesh) return; const box = o.mesh.geometry.boundingBox!, up = new THREE.Vector3().setFromMatrixColumn(o.matrix, 1).length();
    // Something that does not stand on the ground (a sign hung up high) breaks instead.
    if (box.min.y * up > 0.4 || (box.max.y - box.min.y) * up < 1.2) { breakUp(o); return; }
    o.dead = true; o.tall = box.max.y * up; o.fall = Math.max(0.04, o.rock); o.fallV = 0.5 + 1.2 * power; o.glow.value = 1.4;
    const eye = camera.position, foot = o.at.clone(); fx.spray(foot.clone().setY(foot.y + 0.3), 30, "spark", 5, 1.5); fx.dust(foot, 8, 2); crackle(eye.distanceTo(foot));
    // Its light goes with a pop (the city's lamp is gone with the part).
    const head = foot.clone().setY(foot.y + o.tall * 0.95); fx.spray(head, 40, "spark", 6, 1); fx.spray(head, 16, "glass", 4, 1); fx.flash.position.copy(head); fx.flash.intensity = Math.max(fx.flash.intensity, 900);
  }
  /** It has come down: a thud along its length, dust, sparks at its head; what it lies on is struck. */
  function landed(o: Thing) {
    const eye = camera.position, along = new THREE.Vector3(o.tip.z, 0, -o.tip.x).multiplyScalar(-1), foot = o.at.clone().add(o.shove), ground = net.height(foot.x, foot.z);
    const head = foot.clone().addScaledVector(along, o.tall * 0.9).setY(ground + 0.2), big = Math.min(1, o.tall / 7);
    hit(eye, head, 0.3 + 0.4 * big, 0.04, 18); lampCrash(eye.distanceTo(head)); void boom(eye.distanceTo(head) + 30 - 15 * big, 0.45);
    for (let k = 1; k <= 4; k++) fx.dust(foot.clone().addScaledVector(along, o.tall * k / 4).setY(ground), 5, 2 + 2 * big);
    fx.spray(head, 50, "spark", 7, 2); fx.spray(head, 20, "glass", 5, 1.5); fx.spray(head, 16, "shard", 5, 1.5); fx.glitchAt(head, 0.2 + 0.2 * big);
    breakAround(head, 1.6, 0.5 + 0.3 * big, o); boards.near(head, 1.2, 0.6);
    for (const t of TARGETS) if (t.alive && t.at.distanceTo(head) < t.reach + 1.4) t.struck(0.6, t.at.clone(), foot.clone());
  }
  /** A shop window bursts: it goes from the city, and its glass falls as a shower over where it was. */
  function burstGlass(o: Thing, point: THREE.Vector3) {
    if (o.dead) return; o.dead = true; const eye = camera.position; city.remove(o.name, o.at.x, o.at.z);
    swordGlass(1); hit(eye, point, 0.3, 0.04, 15); fx.spray(point, 50, "glass", 6, 1.5); fx.spray(point, 20, "spark", 4, 1); fx.glitchAt(point, 0.15);
    void shape(o.name, o.tint).then(g => {
      const box = g.boundingBox!.clone().applyMatrix4(o.matrix), size = box.getSize(new THREE.Vector3()), area = Math.max(1, size.y * Math.max(size.x, size.z)), out = point.clone().sub(eye).setY(0).normalize();
      for (let k = 0; k < Math.min(24, Math.round(area * 3)); k++) {
        const p = new THREE.Vector3(rand(box.min.x, box.max.x), rand(box.min.y, box.max.y), rand(box.min.z, box.max.z));
        soon.push({ at: clock + p.distanceTo(point) * 0.03, f: () => { fx.spray(p, 8, "glass", 2.5, 0.8); fx.spray(p.clone().addScaledVector(out, 0.2), 3, "shard", 2, 0.5); } });
      }
    });
  }

  // Warm up: the paint is drawn once at the start (a tiny triangle before the eye), and the breakable things near by are read ahead.
  const speck = new THREE.BufferGeometry(); speck.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, -0.2, 0.0001, 0, -0.2, 0, 0.0001, -0.2]), 3)); speck.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)); speck.setAttribute("color", new THREE.BufferAttribute(new Float32Array(9), 3));
  speck.setIndex([0, 1, 2]); const warmer = plain(new THREE.Mesh(speck, PAINT)); warmer.castShadow = warmer.receiveShadow = true; warmer.frustumCulled = false; camera.add(warmer); if (!camera.parent) scene.add(camera); let warming = 2;
  // One at a time, nearest first, with a pause between: reading a mesh takes a frame's worth of time or more.
  let reading = false; setInterval(() => { if (reading) return; const eye = camera.position; let best: { piece: string; tint: THREE.Color } | undefined, d = Infinity;
    for (const c of city.find("", eye.x, eye.z, 50)) if (kindOf(c.piece) && !shapes.has(`${c.piece}#${c.tint.getHexString()}`)) { const e = Math.hypot(c.matrix.elements[12] - eye.x, c.matrix.elements[14] - eye.z); if (e < d) d = e, best = c; }
    if (best) { reading = true; void shape(best.piece, best.tint).finally(() => { reading = false; }); } }, 250);

  // A cast: a tap is one hit's worth; a full charge is three, thicker, with more branches, a brighter flash and a harder kick.
  // The ball itself: a bright core in a soft halo, and a light that goes with it.
  const glowOf = (k: number) => { const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }); m.colorNode = vec3(0.55, 0.9, 1.3).mul(k); return m; };
  const ball = new THREE.Group(), core = plain(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), glowOf(6))), halo = plain(new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 12), glowOf(0.35)));
  ball.add(core, halo); ball.scale.setScalar(1e-4); scene.add(ball); HELD.push(ball); /* left in sight, tiny, so that it is ready when first thrown */
  const shots: { from: THREE.Vector3; to: THREE.Vector3; thing?: Thing; target?: Target; board?: Board; wall?: boolean; power: number; age: number; time: number; arcAt: number }[] = [];
  // Letting go: the ball leaves the hand for where it is aimed, fast and faster, a thread of lightning back to the hand; there it bursts.
  FX.casts.push(power => { if (SPELL.current !== 0) return; warm(); FX.shake = Math.min(1, FX.shake + 0.08 + 0.22 * power); if (power > 0.5) FX.stop = Math.max(FX.stop, 0.03 + 0.03 * power);
    const { thing, target, board, point, wall } = aim(), from = FX.palm.clone(), time = Math.min(0.55, Math.max(0.18, from.distanceTo(point) / (22 + 18 * power))); crackle(4);
    shots.push({ from, to: point.clone(), thing, target, board, wall, power, age: 0, time, arcAt: 0 }); FX.flying = time;
  });
  /** Strikes everything breakable within R of point (but except), the nearest first, in a ripple outward. */
  const breakAround = (point: THREE.Vector3, R: number, power: number, except?: Thing) => {
    const eye = camera.position, around = things.map(o => ({ o, d: nearest(o, point).distanceTo(point) - o.reach * 0.5 })).filter(({ o, d }) => o !== except && !o.dead && d < R).sort((a, b) => a.d - b.d);
    around.forEach(({ o, d }, i) => { const damage = Math.max(1, Math.round((1 - Math.max(0, d) / R) * (1 + 2 * power))); soon.push({ at: clock + 0.02 + i * 0.03 + Math.max(0, d) * 0.03, f: () => strike(o, nearest(o, point), damage, power * 0.6, false) }); });
    if (around.length) hit(eye, point, 0.15 + 0.1 * Math.min(4, around.length), 0, 15);
  };
  FX.breakAt = (point, radius, power) => { register(); breakAround(point, radius, power); boards.near(point, radius, power); };
  const boards = boardBreaker(town, fx, (s, f) => soon.push({ at: clock + s, f }));
  // A wall that is hit blows out: a fireball out of it, lumps of concrete that fall to the street, dust and smoke, the windows near by burst, and it burns a while.
  const RUBBLE = (() => { const g = BIT.clone(); (g.attributes.color as THREE.BufferAttribute).array.fill(0.16); return g; })();
  const rubble: Chunk[] = [], blasts: { at: THREE.Vector3; time: number }[] = [];
  FX.wallAt = (point, from, power) => {
    const eye = camera.position, back = from.clone().sub(point).normalize(), p = point.clone();
    for (let i = 0; i < 24 && inWall(net, p); i++) p.addScaledVector(back, 0.25);
    // Blows close on one another make less of each.
    // Not charged enough: only a mark on the wall, sparks and a puff of dust.
    if (power < BOARD_BREAK.wall) { const at = p.clone().addScaledVector(back, 0.1); fx.spray(at, 18, "spark", 5, 1); fx.spray(at, 6, "shard", 3, 0.5); fx.spray(at, 2, "dust", 1, 0.2); crackle(eye.distanceTo(at) + 8); return; }
    const recent = blasts.filter(b => clock - b.time < 0.5 && b.at.distanceTo(p) < 2.5).length; if (recent > 2) return; blasts.push({ at: p.clone(), time: clock }); if (blasts.length > 20) blasts.shift();
    const big = (0.45 + 0.75 * power) / (1 + recent), out = back.clone().setY(0).normalize(), far = eye.distanceTo(p), front = p.clone().addScaledVector(out, 0.4);
    if (power > 0.5) flash(p); hit(eye, p, 0.25 + 0.45 * big, 0.03 + 0.05 * big, 30); wallBlast(far, big); crackle(far);
    fx.blast.position.copy(front).addScaledVector(out, 1); fx.blast.intensity = Math.max(fx.blast.intensity, 1500 * big); fx.blastFrom(p); fx.glitchAt(p, 0.25 + 0.35 * big);
    fx.spray(front, 1, "core", 0); fx.spray(front, Math.round(6 + 26 * big), "fireball", 3 + 4 * big, 1.5); fx.spray(front, Math.round(70 * big), "spark", 10, 3); fx.spray(front, Math.round(40 * big), "shard", 7, 2); fx.spray(front, Math.round(14 * big), "smoke", 1.6, 0.4); fx.spray(front, Math.round(18 * big), "dust", 3, 0.3);
    // Lumps of the wall.
    for (let i = 0; i < Math.round(5 + 16 * big); i++) {
      const r = rand(0.05, 0.22) * (0.7 + big * 0.5), mesh = plain(new THREE.Mesh(RUBBLE, PAINT)); mesh.scale.set(r * rand(0.8, 1.8), r * rand(0.5, 1), r * rand(0.8, 1.5)); mesh.position.copy(front).add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.6, 0.6), rand(-0.6, 0.6))); mesh.quaternion.setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))); mesh.castShadow = true; scene.add(mesh);
      const v = out.clone().multiplyScalar(rand(1.5, 6) * (0.6 + big)).add(new THREE.Vector3(rand(-2, 2), rand(0, 4) * big, rand(-2, 2)));
      rubble.push({ mesh, v, spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(rand(5, 14)), low: mesh.scale.y * 0.5, still: false, stays: false, age: 0 });
    }
    while (rubble.length > 160) { const k = rubble.shift()!; scene.remove(k.mesh); }
    // The windows near by burst (each one only, not the same window on every floor).
    const R = 2 + 3 * big; let n = 0;
    for (const prefix of ["win.", "shop.pane", "glass.pane", "shop.case"]) for (const c of city.find(prefix, p.x, p.z, R + 1)) {
      const at = new THREE.Vector3().setFromMatrixPosition(c.matrix); if (at.distanceTo(p) > R || n >= 14) continue; n++;
      soon.push({ at: clock + at.distanceTo(p) * 0.04, f: () => { city.remove(c.piece, at.x, at.z, at.y); const g = at.clone().addScaledVector(out, 0.15).setY(at.y + 0.6); fx.spray(g, 16, "glass", 4, 1); fx.spray(g, 4, "spark", 3, 0.5); } });
    }
    if (n && far < 45) swordGlass(Math.min(1, 0.4 + n * 0.08));
    boards.near(p, 1.5 + 2 * big, power); breakAround(p, 1 + 1.5 * big, power);
    // It burns in the hole a while, and smokes.
    if (big > 0.6) fx.fire(() => p, new THREE.Vector3(-out.z, 0, out.x), 0.9 * big, 0.4, 6 + 6 * big);
    for (let k = 1; k <= 12; k++) soon.push({ at: clock + k * 0.35, f: () => { fx.spray(front, 2, "smoke", 0.5, 0.6); if (k % 3 === 0) fx.spray(front, 5, "spark", 2, 0.5); } });
  };
  const burst = (thing: Thing | undefined, point: THREE.Vector3, power: number, target?: Target) => {
    const eye = camera.position; if (target?.alive && target.at.distanceTo(point) < target.reach + 1.5) { point = target.at.clone(); target.struck(power, point, eye.clone()); if (power >= 0.75) flash(point); } zap(eye.distanceTo(point), power);
    for (const t of TARGETS) if (t !== target && t.alive) { const d = t.at.distanceTo(point) - t.reach; if (d < 1.2 + 2.3 * power) t.struck(power * 0.5 * (1 - Math.max(0, d) / (1.2 + 2.3 * power)), t.at.clone(), eye.clone()); }
    breakAround(point, 1.2 + 2.3 * power, power, thing); boards.near(point, 0.6 + 1.2 * power, power);
    fx.bolt(FX.palm, point, { calm: 3, width: 0.06 * (1 + power * 1.2), branches: 4 + Math.round(power * 5), life: 0.24 + power * 0.14 }); fx.flash.position.copy(point).y += 1.6; fx.flash.intensity = 420 * (1 + power * 0.7);
    if (power > 0.6) fx.bolt(FX.palm, point, { calm: 3, width: 0.03, branches: 2, life: 0.3, delay: 0.04 });
    if (thing) strike(thing, point, 1 + Math.round(power * 2), power); else { hit(eye, point, 0.15 + power * 0.25, 0.03 + power * 0.05); fx.spray(point, 30 + power * 50, "spark", 6 + power * 4, 1); fx.spray(point, 1, "flash", 0); fx.glitchAt(point, 0.1 + power * 0.25); if (power > 0.6) fx.ring(point.clone().setY(net.height(point.x, point.z) + 0.06), 3, 0.35); }
  };
  // While a spell gathers, small arcs crackle round the palm.
  let crackleAt = 0, step = 0;

  // The idle knuckle roll (idle.ts): a little ball as the one that is thrown, and small arcs of its own, filled into one mesh.
  const small = (k: number, size: number) => { const m = glowOf(k); m.depthTest = false; const mesh = plain(new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), m)); mesh.renderOrder = 1001; mesh.frustumCulled = false; return mesh; };
  const coin = new THREE.Group(); coin.add(small(5, 1), small(0.3, 2.3)); coin.renderOrder = 1001; coin.scale.setScalar(1e-4); scene.add(coin); HELD.push(coin);
  const ARCS = 14, KNOTS = 6, arcPos = new Float32Array(ARCS * (KNOTS - 1) * 12), arcGeometry = new THREE.BufferGeometry(), arcIndex = new Uint16Array(ARCS * (KNOTS - 1) * 6);
  for (let i = 0; i < ARCS * (KNOTS - 1); i++) arcIndex.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  const arcAttr = new THREE.BufferAttribute(arcPos, 3).setUsage(THREE.DynamicDrawUsage); arcGeometry.setAttribute("position", arcAttr); arcGeometry.setIndex(new THREE.BufferAttribute(arcIndex, 1));
  const arcMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }); arcMaterial.colorNode = vec3(0.45, 0.8, 1.0).mul(3.4);
  const arcs = plain(new THREE.Mesh(arcGeometry, arcMaterial)); arcs.renderOrder = 1001; arcs.frustumCulled = false; arcs.scale.setScalar(1e-4); scene.add(arcs); HELD.push(arcs);
  const at = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3(), p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), seg = new THREE.Vector3(), side = new THREE.Vector3(), view = new THREE.Vector3(), end = new THREE.Vector3();
  let arcCount = 0, arcNext = 0, lastSpark = -1, lastPart = -1;
  /** A jagged line from a to b, w wide at its root. */
  function arc(a: THREE.Vector3, b: THREE.Vector3, rough: number, w: number) {
    if (arcCount >= ARCS) return; const n = arcCount++;
    p0.copy(a);
    for (let i = 1; i < KNOTS; i++) {
      const u = i / (KNOTS - 1), r = i === KNOTS - 1 ? 0 : rough;
      p1.copy(a).lerp(b, u); p1.x += rand(-r, r); p1.y += rand(-r, r); p1.z += rand(-r, r);
      seg.subVectors(p1, p0); view.subVectors(camera.position, p0); side.crossVectors(seg, view).normalize().multiplyScalar(w * (1 - 0.6 * u));
      arcPos.set([p0.x - side.x, p0.y - side.y, p0.z - side.z, p1.x - side.x, p1.y - side.y, p1.z - side.z, p1.x + side.x, p1.y + side.y, p1.z + side.z, p0.x + side.x, p0.y + side.y, p0.z + side.z], (n * (KNOTS - 1) + i - 1) * 12);
      p0.copy(p1);
    }
  }
  const about = (out: THREE.Vector3, c: THREE.Vector3, r: number) => out.set(c.x + rand(-r, r), c.y + rand(-r, r), c.z + rand(-r, r));
  const knuckle = (out: THREE.Vector3, i: number) => out.copy(IDLE_AT.knuckles[i]).addScaledVector(IDLE_AT.back, KNUCKLE.height);
  function idleSpark(dt: number) {
    const t = SPARK_IDLE.t;
    if (t < 0 || SPELL.current !== 0) { if (lastSpark >= 0) { lastSpark = lastPart = -1; coin.scale.setScalar(1e-4); arcs.scale.setScalar(1e-4); } return; }
    const m = sparkAt(t), w = SPARK_IDLE.w, x = m.x, soft = x * x * (3 - 2 * x), r = 0.0058 * KNUCKLE.size;
    let size = 1;
    if (m.part === APPEAR) { at.copy(FX.palm); size = Math.min(1, x * 1.8) * (1 + 0.5 * Math.sin(Math.PI * Math.min(1, x * 1.4))); }
    else if (m.part === TURN) { knuckle(to, 0); at.copy(FX.palm).lerp(to, soft); at.y += Math.sin(Math.PI * x) * 0.035; }
    else if (m.part === ROLL) { knuckle(from, m.from); knuckle(to, m.to); at.copy(from).lerp(to, soft).addScaledVector(IDLE_AT.back, Math.sin(Math.PI * x) * KNUCKLE.lift); }
    else if (m.part === SNAP) { knuckle(from, 0); at.copy(from).lerp(FX.palm, soft); size = 1 - 0.6 * x; }
    else { at.copy(FX.palm); size = m.part === BURST ? Math.max(0, 1.6 - 4 * x) : 0; }
    coin.position.copy(at); coin.scale.setScalar(Math.max(1e-4, r * size * w * (1 + 0.2 * Math.sin(clock * 47))));
    // The light that goes with it.
    if (size > 0) { fx.flash.position.copy(at); fx.flash.intensity = Math.max(fx.flash.intensity, (m.part === BURST ? 9 : 1.2) * w); }
    // Sounds, once as each part is come to (not while it is scrubbed).
    if (SPARK_IDLE.scrub < 0 && m.part !== lastPart && w >= 1) { if (m.part === APPEAR || m.part === ROLL) crackle(14); else if (m.part === BURST) { crackle(2); crackle(5); } }
    lastPart = m.part;
    // The arcs, drawn anew some twenty-five times a second.
    arcNext -= dt;
    if (arcNext <= 0 || dt <= 0 || t < lastSpark) {
      arcNext = 0.04; arcCount = 0; arcPos.fill(0);
      if (m.part === BURST) {
        const far = (0.035 + 0.09 * Math.min(1, x * 2.5)) * KNUCKLE.size, fade = 1 - x;
        for (let i = 0; i < ARCS; i++) { end.set(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize(); p1.copy(at).addScaledVector(end, far * rand(0.5, 1.2)); end.copy(p1); if (Math.random() < fade) arc(at, end, 0.011, 0.002 * fade); }
        // And from fingertip to fingertip as they fling open.
        if (x < 0.5) for (let i = 1; i < 4; i++) if (Math.random() < 0.6) { arcCount = Math.min(arcCount, ARCS - 1); arc(FX.tips[i], FX.tips[i + 1], 0.006, 0.0008); }
      } else if (m.part !== BACK && size > 0) {
        for (let i = 0; i < 4; i++) arc(at, about(end, at, 0.02 * KNUCKLE.size * size), 0.004, 0.0006 * size);
        // A thread back to where it has just been.
        if (m.part === ROLL && x < 0.7) arc(at, from, 0.005, 0.0008 * (1 - x));
      }
      arcAttr.needsUpdate = true;
    }
    lastSpark = t; arcs.scale.setScalar(w > 0.5 ? 1 : 1e-4);
  }

  /* For testing. */ (globalThis as any).NEON_BREAK = { things, aim, fx, breakUp, own, strike };
  const e = new THREE.Euler(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), m3 = new THREE.Matrix4();
  return {
    clear() {
      shots.length = 0; soon.length = 0; FX.flying = 0; ball.scale.setScalar(1e-4); coin.scale.setScalar(1e-4); arcs.scale.setScalar(1e-4); lastSpark = lastPart = -1; arcCount = 0; step = 0;
      boards.clear(); for (const k of rubble) scene.remove(k.mesh); rubble.length = 0;
      // What was struck stands still and unlit; what flew off it is taken away.
      for (const o of things) {
        o.glow.value = o.heat.value = 0; o.bounce = o.bounceV = o.rock = o.rockV = o.shake = o.fountain = 0; o.shoveV.set(0, 0, 0);
        for (const k of o.chunks) { scene.remove(k.mesh); if (k.mesh.geometry !== BIT) k.mesh.geometry.dispose(); }
        o.chunks.length = 0;
      }
      fx.clear();
    },
    update(dt: number, _g: Game) {
      clock += dt;
      if (warming > 0) { warming -= dt || 0.016; if (warming <= 0) camera.remove(warmer); }
      for (let i = soon.length - 1; i >= 0; i--) if (clock >= soon[i].at) { const s = soon.splice(i, 1)[0]; s.f(); }
      // Balls in flight.
      FX.flying = 0;
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i]; s.age += dt; /* The ball follows what it was thrown at. */ if (s.target?.alive) s.to.copy(s.target.at); const k = Math.min(1, s.age / s.time), at = ball.position.copy(s.from).lerp(s.to, k * k * (0.4 + 0.6 * k)), r = 0.05 + 0.04 * s.power;
        ball.scale.setScalar(r * (1 + 0.15 * Math.sin(clock * 60))); fx.flash.position.copy(at); fx.flash.intensity = Math.max(fx.flash.intensity, 40 + 60 * s.power);
        if (clock > s.arcAt) { s.arcAt = clock + 0.05; fx.bolt(FX.palm, at, { calm: 1, width: 0.012 + 0.012 * s.power, branches: 1, life: 0.07 }); }
        if (Math.random() < dt * 40) fx.spray(at, 1, "spark", 1.5, 0.4);
        if (k >= 1) { shots.splice(i, 1); ball.scale.setScalar(1e-4); ball.position.copy(FX.palm); if (s.board) boards.knock(s.board, s.to, s.power); else { burst(s.thing, s.to, s.power, s.target); if (s.wall) FX.wallAt?.(s.to, camera.position, s.power); } } else FX.flying = Math.max(FX.flying, s.time - s.age);
      }
      if (!shots.length) ball.position.copy(FX.palm);
      // Arcs, more of them the fuller it is (from six a second to nearly thirty): round the palm, between the fingertips, from a fingertip to the charge, and near the end from the street into the hand.
      const C = SPELL.current === 0 ? FX.charge : 0; fx.gather(FX.palm, C);
      if (C > 0.1 && clock > crackleAt) {
        crackleAt = clock + 1 / (6 + 22 * C); 
        if (Math.random() < 0.25) crackle(16 - 10 * C);
      }
      // The steps of a charge: a pulse at half, and at full a burst, a chime and a flash.
      if (C >= 0.5 && step < 1) { step = 1; fx.burst(0.5); ready(0.5); } if (C >= 1 && step < 2) { step = 2; fx.burst(1); ready(1); fx.flash.intensity = 60; FX.shake = Math.min(1, FX.shake + 0.08); } if (C <= 0) step = 0;
      hum(C);
      for (const o of things) {
        if (!o.mesh) continue; o.glow.value = Math.max(0, (o.glow.value as number) - dt * 3.5);
        if (!o.dead) {
          // It jolts on its springs, and rocks.
          o.bounceV += (-o.bounce * 160 - o.bounceV * 9) * dt; o.bounce += o.bounceV * dt * 0.06; o.rockV += (-o.rock * 120 - o.rockV * 7) * dt; o.rock += o.rockV * dt * 0.03;
          // The shove slides on its tyres and stops: it does not come back.
          o.shove.addScaledVector(o.shoveV, dt); o.shoveV.multiplyScalar(Math.exp(-dt * 7)); o.shake = Math.max(0, o.shake - dt);
          const s = o.shake * o.shake * 0.12, jx = Math.sin(clock * 83) * s, jz = Math.sin(clock * 71 + 2) * s;
          // Tipped about the line on the ground under it, across the way it was hit; the shake on top.
          m4.makeTranslation(o.at.x + o.shove.x + jx, o.bounce, o.at.z + o.shove.z + jz).multiply(m2.makeRotationAxis(o.tip, o.rock)).multiply(m3.makeTranslation(-o.at.x, 0, -o.at.z));
          o.mesh.matrix.multiplyMatrices(m4, o.matrix); o.mesh.matrixWorldNeedsUpdate = true; continue;
        }
        if (o.style === "topple") {
          if (o.down) continue;
          // A stick falling about its foot: it speeds up as it goes over; it bounces once, a little, and lies.
          o.fallV += 14.7 / Math.max(1, o.tall) * Math.sin(o.fall) * dt; o.fall += o.fallV * dt;
          if (o.fall >= Math.PI / 2 - 0.03) { o.fall = Math.PI / 2 - 0.03; if (o.fallV > 1.2) { landed(o); o.fallV *= -0.18; } else { o.fallV = 0; o.down = true; } }
          m4.makeTranslation(o.at.x + o.shove.x, o.at.y, o.at.z + o.shove.z).multiply(m2.makeRotationAxis(o.tip, o.fall)).multiply(m3.makeTranslation(-o.at.x, -o.at.y, -o.at.z));
          o.mesh.matrix.multiplyMatrices(m4, o.matrix); o.mesh.matrixWorldNeedsUpdate = true; continue;
        }
        for (const k of o.chunks) {
          if (k.still) continue; k.age += dt; k.v.y -= 9.8 * dt; k.mesh.position.addScaledVector(k.v, dt); q.setFromEuler(e.set(k.spin.x * dt, k.spin.y * dt, k.spin.z * dt)); k.mesh.quaternion.premultiply(q);
          // What flies off a car trails fire and smoke.
          if (o.style === "car" && !k.stays && k.age < 1.4 && Math.random() < dt * 30) fx.spray(k.mesh.position, 1, "trail", 0.3, 0.2);
          const floor = net.height(k.mesh.position.x, k.mesh.position.z) + k.low; if (k.mesh.position.y < floor) { k.mesh.position.y = floor; if (k.v.y < -1.2) { k.v.y *= -0.3; k.v.x *= 0.6; k.v.z *= 0.6; k.spin.multiplyScalar(0.5); if (o.style === "car") fx.spray(k.mesh.position, 6, "spark", 3, 1); } else { k.v.set(0, 0, 0); k.spin.set(0, 0, 0); k.still = true; } }
        }
        if ((o.heat.value as number) > 0) o.heat.value = Math.max(o.style === "car" ? 0.12 : 0, (o.heat.value as number) - dt * (o.style === "car" ? 0.025 : 0.1));
        // A broken hydrant: a jet of water, falling as spray.
        if (o.fountain > 0) { o.fountain -= dt; const f = Math.min(1, o.fountain / 4); if (Math.random() < dt * 90 * f) fx.spray(o.at.clone().setY(o.at.y + 0.6), 1, "water", 1.2 * f, 9 * f + 2); }
      }
      idleSpark(dt);
      boards.update(dt);
      for (const k of rubble) {
        if (k.still) continue; k.age += dt; k.v.y -= 9.8 * dt; k.mesh.position.addScaledVector(k.v, dt); q.setFromEuler(e.set(k.spin.x * dt, k.spin.y * dt, k.spin.z * dt)); k.mesh.quaternion.premultiply(q);
        if (k.age < 1 && Math.random() < dt * 6) fx.spray(k.mesh.position, 1, "dust", 0.3, 0.1);
        const floor = net.height(k.mesh.position.x, k.mesh.position.z) + k.low; if (k.mesh.position.y < floor) { k.mesh.position.y = floor; if (k.v.y < -1.5) { k.v.y *= -0.3; k.v.x *= 0.5; k.v.z *= 0.5; k.spin.multiplyScalar(0.5); } else { k.v.set(0, 0, 0); k.spin.set(0, 0, 0); k.still = true; } }
        if (k.age > 8) k.still = true;
      }
      fx.update(dt);
    },
  };
}
