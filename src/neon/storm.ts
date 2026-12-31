// Weather: lightning. Now and then a strike far off: the sky and the city flicker cold blue-white, sometimes with a bolt
// behind the roofs, and the thunder follows as far behind as the strike was. (The spell called Lightning is lightning.ts.)
// Between strikes it costs a timer. In a strike: a few uniforms (material.ts `world.flash*`: the sky, the city, the air,
// the rain; town.flash: what lights everything else) and one small mesh, made once and only rewritten as a strike begins.
// No new lights, no shadows or pictures of the sky drawn anew. The camera's meter is held for as long as it lasts.
import * as THREE from "three/webgpu";
import { abs, attribute, exp, float, uniform, vec3 } from "three/tsl";
import { world } from "../material.ts";
import type { Town } from "../town.ts";
import { DEV } from "./dev.ts";
import { ownThunder, thunderClap } from "./sound.ts";

type N = any;
/** The F2 panel's "Weather: lightning" (tune.ts) writes these. */
export const STORM = { /** 1 strikes come by themselves. */ on: 1, /** Seconds between two, at least and at most. */ min: 15, max: 40, /** How bright, times (tuned in the game: 1 was day). */ flash: 0.28, bolt: 1, /** Loudness of the thunder, times. */ thunder: 1 };
export type StrikeOptions = { /** Metres. */ distance?: number; /** Radians, as the player's heading. */ bearing?: number; /** From cloud to cloud: light without a bolt. */ cloud?: boolean };

/** At full flash: what lights the city, and what the sky is brightened by (radiance, before the camera). */
const CITY = new THREE.Color(0.55, 0.68, 1).multiplyScalar(0.42), SKY_LIGHT = new THREE.Color(0.55, 0.68, 1).multiplyScalar(0.3);
/** Points of the bolt and of each branch. */
const MAIN = 65, BRANCH = 17, BRANCHES = 3, POINTS = MAIN + BRANCHES * BRANCH;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export type Storm = { strike(o?: StrikeOptions): void; /** `dt` seconds; `paused`: no strike comes by itself. */ update(dt: number, paused: boolean): void; /** A strike asked for is still running (so a paused game keeps drawing it smoothly). */ readonly busy: boolean };

export function storm(town: Town): Storm {
  const { scene, camera, picture } = town;
  // The bolt: a ribbon along each path, two corners at every point.
  const pos = new Float32Array(POINTS * 6), power = new Float32Array(POINTS * 2), across = new Float32Array(POINTS * 2), index: number[] = [];
  for (let i = 0; i < POINTS; i++) { across[i * 2] = -1; across[i * 2 + 1] = 1; }
  for (let p = 0, from = 0; p <= BRANCHES; p++) { const n = p ? BRANCH : MAIN; for (let i = from; i < from + n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2); from += n; }
  const g = new THREE.BufferGeometry(), corners = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), powers = new THREE.BufferAttribute(power, 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", corners); g.setAttribute("power", powers); g.setAttribute("across", new THREE.BufferAttribute(across, 1)); g.setIndex(index);
  const level = uniform(0), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const x: N = attribute("across", "float");
  /* A thin white core, and a faint blue glow round it. */ m.colorNode = vec3(0.68, 0.78, 1).mul(level); m.opacityNode = exp(x.mul(x).mul(-50)).add(float(1).sub(abs(x)).pow(2).mul(0.04)).mul(attribute("power", "float") as N);
  const mesh = new THREE.Mesh(g, m); mesh.onBeforeRender = () => {}; mesh.frustumCulled = mesh.castShadow = mesh.receiveShadow = mesh.matrixAutoUpdate = false; mesh.userData.threeRTTraced = false; mesh.renderOrder = 980; scene.add(mesh);

  /** Frames the bolt is drawn, all in one point, so that its pipeline is made while the city loads. */ let warm = 90;
  let since = 0, pick = Math.random(), age = -1, thunder = -1, held = 0, manual = false, near = 0, strength = 1, bolted = false;
  /** The flickers: from, to (s), how bright. */ let pulses: [number, number, number][] = [];

  const main = Array.from({ length: MAIN }, () => new THREE.Vector3()), branch = Array.from({ length: BRANCH }, () => new THREE.Vector3());
  const axis = new THREE.Vector3(), side = new THREE.Vector3(), eye = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
  /** Fills `path` from its first to its last point: each middle pushed aside, again and again. */
  function jag(path: THREE.Vector3[], rough: number) {
    for (let step = path.length - 1; step > 1; step >>= 1) {
      for (let i = 0; i + step < path.length; i += step) {
        const a = path[i], b = path[i + step], mid = path[i + step / 2].lerpVectors(a, b, rand(0.4, 0.6)), l = a.distanceTo(b);
        side.subVectors(b, a).cross(axis.subVectors(eye, a)).normalize(); mid.addScaledVector(side, rand(-1, 1) * l * rough); mid.y += rand(-0.25, 0.25) * l * rough;
      }
      rough *= 0.9;
    }
  }
  /** Writes a path's ribbon from point `at` on: `width` half of it at its start, `bright` how strong; both fall off by `taper`. */
  function ribbon(path: THREE.Vector3[], at: number, width: number, bright: number, taper: number) {
    path.forEach((p, i) => {
      const k = 1 - taper * i / (path.length - 1), o = (at + i) * 6;
      side.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).cross(axis.subVectors(eye, p)).normalize().multiplyScalar(width * k);
      pos[o] = p.x - side.x; pos[o + 1] = p.y - side.y; pos[o + 2] = p.z - side.z; pos[o + 3] = p.x + side.x; pos[o + 4] = p.y + side.y; pos[o + 5] = p.z + side.z;
      power[(at + i) * 2] = power[(at + i) * 2 + 1] = bright * k;
    });
  }
  /** The bolt's shape, from high up down behind the roofs, `d` metres off along `b`. */
  function shape(b: number, d: number) {
    eye.copy(camera.position);
    const cx = Math.cos(b), cz = Math.sin(b), lean = rand(-0.18, 0.18) * d;
    from.set(eye.x + cx * d - cz * lean, eye.y + d * rand(0.55, 0.85), eye.z + cz * d + cx * lean);
    to.set(eye.x + cx * d + rand(-40, 40), eye.y - 5, eye.z + cz * d + rand(-40, 40));
    main[0].copy(from); main[MAIN - 1].copy(to); jag(main, 0.2); ribbon(main, 0, d * 0.016, 1, 0.3);
    const count = 1 + Math.floor(Math.random() * BRANCHES), height = from.y - to.y;
    for (let k = 0; k < BRANCHES; k++) {
      const i = Math.floor(rand(6, 40)), long = height * rand(0.18, 0.34), lie = (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 0.9) * long;
      branch[0].copy(main[i]); branch[BRANCH - 1].copy(main[i]).add(to.set(-cz * lie, -long * rand(0.5, 1), cx * lie)); jag(branch, 0.22);
      ribbon(branch, MAIN + k * BRANCH, d * 0.009, k < count ? 0.55 : 0, 0.85);
    }
    corners.needsUpdate = powers.needsUpdate = true;
  }

  function strike(o: StrikeOptions = {}) {
    const d = Math.max(100, o.distance ?? rand(600, 1500)), look = camera.getWorldDirection(eye), ahead = Math.atan2(look.z, look.x);
    // Most come where the player can see them.
    const b = o.bearing ?? ahead + (Math.random() < 0.65 ? rand(-0.9, 0.9) : rand(-Math.PI, Math.PI));
    bolted = !(o.cloud ?? Math.random() < 0.25); near = Math.min(1, Math.max(0, 1 - (d - 600) / 900)); strength = (0.75 + 0.35 * near) * (bolted ? 1 : 0.6);
    if (bolted) shape(b, d);
    (world.flashFrom.value as THREE.Vector3).set(Math.cos(b), bolted ? 0.55 : rand(0.35, 0.9), Math.sin(b)).normalize();
    // Bright, dim, bright again, and sometimes once more; then it dies away.
    pulses = []; let t = 0; const flicker = (dim: number, long: number, bright: number) => { t += dim; pulses.push([t, t + long, bright]); t += long; };
    flicker(0, rand(0.05, 0.075), 1); flicker(rand(0.04, 0.065), rand(0.07, 0.11), rand(0.75, 1)); if (Math.random() < 0.4) flicker(rand(0.04, 0.08), rand(0.04, 0.07), rand(0.5, 0.8));
    age = 0; held = 0.3; thunder = Math.min(5, Math.max(1, d / 343)); since = 0; pick = Math.random();
  }

  /** The light of the strike at `flash` (0 to 1), and of the bolt at `bolt`. */
  function light(flash: number, bolt: number) {
    const k = flash * strength * STORM.flash;
    (world.flash.value as THREE.Color).copy(CITY).multiplyScalar(k); (world.flashSky.value as THREE.Color).copy(SKY_LIGHT).multiplyScalar(k); town.flash = k;
    level.value = 5 * bolt * STORM.bolt;
  }

  const self: Storm = {
    strike(o) { manual = true; strike(o); },
    get busy() { return manual && (age >= 0 || thunder >= 0); },
    update(dt, paused) {
      dt = Math.min(0.1, dt); ownThunder(STORM.on > 0);
      if (!paused && STORM.on > 0) { since += dt; if (since >= STORM.min + pick * Math.max(0, STORM.max - STORM.min)) { manual = false; strike(); } }
      if (thunder >= 0 && (!paused || manual)) { thunder -= dt; if (thunder < 0) thunderClap(near, STORM.thunder); }
      if (warm > 0) warm--;
      if (age >= 0) {
        // The first frame shows the first flicker, however long it took.
        const end = pulses[pulses.length - 1][1], on = pulses.find(p => age >= p[0] && age < p[1]);
        let flash = 0.12, bolt = 0.08;
        if (on) flash = bolt = on[2]; else if (age >= end) { const after = age - end; flash = 0.6 * Math.exp(-after / 0.18); bolt = 0.6 * Math.exp(-after / 0.05); }
        if (age > end + 0.65) { age = -1; flash = bolt = 0; } else age += dt;
        light(flash, bolted ? bolt : 0);
      } else if (held > 0) held -= dt;
      mesh.visible = warm > 0 || (age >= 0 && bolted);
      /* The camera does not make up for a flash, and so has nothing to get over after it. */ picture.still = age >= 0 || held > 0;
    },
  };
  if (DEV) (globalThis as any).NEON_STORM = { strike: (o?: StrikeOptions) => self.strike(o), settings: STORM };
  return self;
}
