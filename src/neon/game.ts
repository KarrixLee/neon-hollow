// Neon Hollow: the game's loop on top of TokyoRT's city. The city (Town) draws and streams Tokyo; this file moves the
// player through the arena, pauses, and keeps the frame rate. Spells, ghosts and effects plug in through `systems`.
import * as THREE from "three/webgpu";
import { Pace } from "../pace.ts";
import { Town } from "../town.ts";
import { Walls } from "../walls.ts";
import { ARENA } from "./arena.ts";
import { FX, HURT, hurt } from "./fx.ts";
import { WARP } from "../picture.ts";
import { hands } from "./hands.ts";
import { lightning } from "./lightning.ts";
import { ghosts } from "./ghosts.ts";
import { rainSpear } from "./rainspear.ts";
import { tune } from "./tune.ts";

/** Something of the game that runs every frame: spells, ghosts, effects. */
export type System = { update(dt: number, game: Game): void };
export type Game = { town: Town; camera: THREE.PerspectiveCamera; at: THREE.Vector3; heading: number; tilt: number; paused: boolean };
export const systems: System[] = [];

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const quality: string = (globalThis as any).patch?.quality ?? "high";
const deviceMemory = (navigator as any).deviceMemory ?? 4;
/** The city's own settings for a browser (src/main.ts), with the arena's night and rain and no traffic. */
const options = {
  base: new URL("city", location.href).href,
  memoryMiB: deviceMemory >= 8 ? 1216 : 704, sharp: true, exposure: 0.78, flightMiB: 14, pixels: 2.5, dots: 2.6e6, near: 50, open: [180, 480, 1800] as [number, number, number], coarse: 0.5,
  /* No `move`: no cars and nobody on foot, and none of their files in the release. */ fov: 72,
  /* A cinematic night, not a phone's night mode: shadows are not evened out, blacks are deeper, colours stronger. */
  picture: { local: 0.24, contrast: 1.95, black: 0.03, saturation: 1.28, faint: 1.7, warm: -0.13, tint: 0.05, glow: 0.07,
    /* Less sharpening and grain: on distant windows they turn shimmer into sparkles. */ crisp: 0.55, grain: 0.25, blots: 0.3, reflections: true, motionBlur: true },
  hour: ARENA.hour, ...ARENA.weather, wet: 1,
  hybrid: { renderScale: innerWidth * innerHeight * devicePixelRatio ** 2 / 4 > 1600 * 900 * 1.02 ? 1 / 3 : innerWidth * devicePixelRatio > 1400 ? 0.5 : 0.5833, upscaler: "auto" },
};

const note = $("#wait span");
const town = await Town.load(options, what => { if (note) note.textContent = `Loading ${what}`; });
const { camera, net, city } = town, canvas = town.renderer.domElement, looks = tune(town);
/* The hands come a moment after the city; till then there are none. */ hands(town.scene).then(s => systems.unshift(s), e => console.warn("no hands:", e));
/* Lightning Arc, the first spell. */ lightning(town).then(s => systems.push(s), e => console.warn("no lightning:", e));
/* Rain Spear, the second spell. */ rainSpear(town).then(s => systems.push(s), e => console.warn("no rain spear:", e));
/* The ghosts. */ ghosts(town).then(s => systems.push(s), e => console.warn("no ghosts:", e));

// The steps the frame rate may take, from sharpest to coarsest; a lower quality on patch begins further down.
// Less detail first, which costs nothing to change; fewer pixels only after that, as a change of size stops the picture for most of a second.
const steps = [[1, 1], [1, 1.3], [1, 1.7], [0.85, 1.7], [0.72, 1.8], [0.6, 2], [0.5, 2.2]].map(([share, p]) => ({ share, pixels: options.pixels * p }));
// On high it begins at full resolution: thin window frames twinkle when drawn smaller than a pixel. The pace still steps down if the frame rate needs it.
const pace = new Pace(steps, quality === "low" ? 5 : quality === "medium" ? 3 : 0, s => { town.quality = s; });

const at = new THREE.Vector3(ARENA.eye.x, 0, ARENA.eye.z), vel = new THREE.Vector3(), down = new Set<string>();
const walls = new Walls((x, z) => net.height(x, z));
const floor = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
let heading = Math.atan2(ARENA.look.z - ARENA.eye.z, ARENA.look.x - ARENA.eye.x), tilt = 0, step = 0;
at.y = floor(at.x, at.z) + 1.64;
const game: Game = { town, camera, at, heading, tilt, paused: true };

/** Walks: along the ground, round what stands in the way, over kerbs; and never out of the arena. */
function walk(dt: number, x: number, z: number, run: boolean, jump: boolean) {
  const v = run ? 6.5 : 3.2, k = 1 - Math.exp(-dt * 10), stands = at.y < floor(at.x, at.z) + 1.67;
  vel.x += (x * v - vel.x) * k; vel.z += (z * v - vel.z) * k; at.x += vel.x * dt; at.z += vel.z * dt; walls.push(at);
  const dx = at.x - ARENA.centre.x, dz = at.z - ARENA.centre.z, d = Math.hypot(dx, dz);
  if (d > ARENA.radius) { const back = (d - ARENA.radius) / d; at.x -= dx * back; at.z -= dz * back; }
  if (jump && stands) vel.y = 4.2; vel.y -= 9.8 * dt; at.y += vel.y * dt;
  const y = floor(at.x, at.z) + 1.64; if (at.y < y) { at.y += (y - at.y) * (1 - Math.exp(-dt * 14)); if (y - at.y > 0.3) at.y = y - 0.3; vel.y = Math.max(0, vel.y); }
  const speed = Math.hypot(vel.x, vel.z); step += speed * dt * 1.9; /* No head bob: the camera stays level while walking. */ return 0;
}
const dead = (v = 0) => { const a = Math.abs(v); return a < 0.15 ? 0 : Math.sign(v) * (a - 0.15) / 0.85; };
function move(dt: number) {
  const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), key = (...c: string[]) => c.some(k => down.has(k)) ? 1 : 0;
  const rx = dead(pad?.axes[2]), ry = dead(pad?.axes[3]); heading += rx * Math.abs(rx) * dt * 2.6; tilt = Math.max(-1.45, Math.min(1.45, tilt - ry * Math.abs(ry) * dt * 1.9));
  const f = key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown") - dead(pad?.axes[1]), s = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft") + dead(pad?.axes[0]), n = Math.max(1, Math.hypot(f, s)), c = Math.cos(heading), d = Math.sin(heading);
  const bob = walk(dt, (c * f - d * s) / n, (d * f + c * s) / n, !!key("ShiftLeft", "ShiftRight") || !!pad?.buttons[10]?.pressed, !!key("Space") || !!pad?.buttons[0]?.pressed);
  camera.position.copy(at); camera.position.y += Math.sin(step * Math.PI) * bob; const e = Math.cos(tilt);
  camera.lookAt(camera.position.x + Math.cos(heading) * e, camera.position.y + Math.sin(tilt), camera.position.z + Math.sin(heading) * e);
  // A hit shakes the eye: by the square of how hard, so that small ones stay small; it settles by itself.
  if (FX.shake > 0.001) { const k = FX.shake * FX.shake, t = performance.now() / 1000, n = (a: number, b: number) => Math.sin(t * a) * Math.sin(t * b + 1.7); camera.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), n(53, 17) * 0.05 * k).y += n(47, 23) * 0.04 * k; camera.rotateX(n(41, 13) * 0.025 * k); camera.rotateY(n(37, 19) * 0.025 * k); camera.rotateZ(n(29, 11) * 0.035 * k); FX.shake = Math.max(0, FX.shake - dt * 1.4); }
  camera.updateMatrixWorld();
  game.heading = heading; game.tilt = tilt;
}
/** Walls of the cells within reach, one a frame. */
function around() { for (const c of city.shells(at, 48)) if (!walls.has(c.key)) { walls.add(c.key, c.rays, c.x, c.z); return; } }

// Pausing: Esc, losing the pointer lock, or leaving the window. Resume takes the pointer again.
const menu = $("#pause"), sensitivity = Number(localStorage.getItem("neon.sensitivity") ?? 1);
/** Being hurt fades over about a second and a half; the picture is told how much, and from which side of it. */
const seen = new THREE.Vector3();
function feel(dt: number) {
  HURT.amount = Math.max(0, HURT.amount - dt * (0.45 + HURT.amount * 0.4)); HURT.age += dt; WARP.hurt.value = HURT.amount; WARP.hurtAge.value = HURT.age;
  if (HURT.amount > 0) { seen.copy(HURT.from); camera.worldToLocal(seen); const x = seen.x, y = -seen.y, n = Math.hypot(x, y) || 1; (WARP.hurtDir.value as THREE.Vector2).set(x / n, y / n); }
}
function pause(on: boolean) { game.paused = on; menu?.toggleAttribute("hidden", !on); if (on) down.clear(); }
async function play() { try { await canvas.requestPointerLock(); pause(false); } catch { /* the browser said no; stay paused */ } }
document.addEventListener("pointerlockchange", () => { if (document.pointerLockElement !== canvas && ready) pause(true); });
addEventListener("blur", () => { if (ready) pause(true); });
$("#resume")?.addEventListener("click", () => void play());
$("#restart")?.addEventListener("click", () => { at.set(ARENA.eye.x, floor(ARENA.eye.x, ARENA.eye.z) + 1.64, ARENA.eye.z); vel.set(0, 0, 0); heading = Math.atan2(ARENA.look.z - ARENA.eye.z, ARENA.look.x - ARENA.eye.x); tilt = 0; void play(); });
const slider = $("#sensitivity") as HTMLInputElement | null; if (slider) { slider.value = String(sensitivity); slider.addEventListener("input", () => localStorage.setItem("neon.sensitivity", slider.value)); }
canvas.addEventListener("click", () => { if (game.paused && ready) void play(); });
addEventListener("keydown", e => { if (e.code === "Space") e.preventDefault(); if (e.code === "F2") { e.preventDefault(); looks.toggle(); if (!game.paused) { pause(true); void document.exitPointerLock?.(); } return; } if (game.paused) return; down.add(e.code); if (e.code === "KeyH") $("#stats")?.toggleAttribute("hidden"); });
addEventListener("keyup", e => down.delete(e.code));
addEventListener("pointermove", e => { if (document.pointerLockElement !== canvas) return; const k = 0.0021 * Number(slider?.value ?? sensitivity); heading += e.movementX * k; tilt = Math.max(-1.45, Math.min(1.45, tilt - e.movementY * k)); });
addEventListener("resize", () => town.resize());
let startPressed = false;

let ready = false, f = 0, last = performance.now(), since = last, meant = NaN, sum = 0, count = 0;
const opened = performance.now(), stats = $("#stats");
town.renderer.setAnimationLoop((time: number) => {
  const now = performance.now(), took = now - last, dt = Math.min(0.1, Math.max(0, Number.isNaN(meant) ? 0 : time - meant) / 1000); meant = time; last = now; f++;
  // A pad's Start pauses and resumes; its bottom button resumes from the menu.
  const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), start = !!pad?.buttons[9]?.pressed;
  if (start && !startPressed && ready) pause(!game.paused); startPressed = start; if (game.paused && ready && pad?.buttons[0]?.pressed) pause(false);
  const live = ready && !game.paused ? dt : 0;
  /* A hit stops the world (not the eye) for a moment. */ const world = FX.stop > 0 ? live * 0.07 : live; FX.stop = Math.max(0, FX.stop - live);
  move(live); around(); for (const s of systems) s.update(world, game); feel(live); town.frame(dt, ready ? 2.5 : 30);
  if (!ready && f > 8 && (town.there || now - opened > 90000)) {
    ready = true; town.complete(); $("#wait")?.setAttribute("hidden", ""); pause(true); console.log(`ready after ${((now - opened) / 1000).toFixed(1)} s`);
    void (town.renderer.backend as any).device?.queue?.onSubmittedWorkDone?.();
  }
  // A burst of effects is not the scene: the detail is not changed for it (a change of detail costs the city a stall the first time).
  FX.busy = Math.max(0, FX.busy - dt); if (ready) { if (FX.busy <= 0) pace.frame(took); sum += took; count++; }
  if (ready && now - since > 500 && stats && !stats.hasAttribute("hidden")) { const r = town.report; stats.textContent = `${(1000 * count / sum).toFixed(0)} fps · ${(sum / count).toFixed(1)} ms\n${(r.triangles / 1e6).toFixed(1)} M triangles · streaming ${r.waiting + r.missing + r.behind}`; since = now; sum = count = 0; }
});
(globalThis as any).NEON_HURT = (x: number, y: number, z: number, s = 0.5) => hurt(new THREE.Vector3(x, y, z), s);
(globalThis as any).NEON = Object.assign(game, { fx: FX, /** For testing: turn to face a place, and go to one. */ face: (x: number, y: number, z: number) => { heading = Math.atan2(z - at.z, x - at.x); tilt = Math.atan2(y - at.y, Math.hypot(x - at.x, z - at.z)); }, go: (x: number, z: number) => { at.set(x, floor(x, z) + 1.64, z); vel.set(0, 0, 0); } });
