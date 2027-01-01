// Neon Hollow: the game's loop on top of TokyoRT's city. The city (Town) draws and streams Tokyo; this file moves the
// player through the arena, pauses, and keeps the frame rate. Spells, ghosts and effects plug in through `systems`.
import * as THREE from "three/webgpu";
import { Pace } from "../pace.ts";
import { CAPS, DETAIL, DISTANCE, LAMPS, SETTINGS, settings } from "./settings.ts";
import { Town } from "../town.ts";
import { Walls } from "../walls.ts";
import { ARENA } from "./arena.ts";
import { UNDERPASS, underpass } from "./underpass.ts";
import { SPILLED, spill } from "./spill.ts";
import { AFFLICT, EYE, FX, HELD, HURT, IMPACT, INSPECT, KNOCK, SIGNAL, SOLIDS, afflict, hurt, inWall } from "./fx.ts";
import { CUT_SPHERES, CUT_TEARS, GLASS_WARP, SLICES, SWORD_SLICES, WARP } from "../picture.ts";
import { GAIT, STUDIO, hands } from "./hands.ts";
import { dashWhoosh, footstep, landing, setPaused, slowMotion } from "./sound.ts";
import { lightning } from "./lightning.ts";
import { ghosts } from "./ghosts.ts";
import { rainSpear } from "./rainspear.ts";
import { hud } from "./hud.ts";
import { ZONE, style } from "./style.ts";
import { sakuraCards } from "./cards.ts";
import { sword } from "./sword.ts";
import { brutes } from "./brutes.ts";
import { flyers } from "./flyers.ts";
import { tanks } from "./tanks.ts";
import { tune } from "./tune.ts";
import { storm } from "./storm.ts";
import { stepLoop } from "./studio.ts";
import { rest, wake } from "./sleep.ts";
import { AFTER_FRAME, CAPTURE, startCapture, stopCapture, still } from "./capture.ts";
import { DRONE, director, directorFree, droneFrame, droneKey, droneLook, toggleDirector, cctvPicture } from "./drone.ts";
import { DEV } from "./dev.ts";
import { downloading, loading, menu as menuPages, title } from "./menu.ts";
import { fetched } from "../packed.ts";

/** Something of the game that runs every frame: spells, ghosts, effects. */
export type System = { update(dt: number, game: Game): void; /** Drops all that passes (effects, idles, holds): F2's "Clear effects". Enemies and the player stay. */ clear?(): void; /** Runs on real time, not the world's, which a hit or a slow spell slows: the hands, the HUD. */ live?: boolean };
export type Game = { town: Town; camera: THREE.PerspectiveCamera; at: THREE.Vector3; heading: number; tilt: number; paused: boolean };
export const systems: System[] = [];

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const quality: string = (globalThis as any).patch?.quality ?? "high";
const deviceMemory = (navigator as any).deviceMemory ?? 4;
/** ThreeRT's own window (tools/neon-native.ts): no browser. */
const native = !!(globalThis as any).ThreeRT;
/** ?studio: a plain backdrop, no city streamed, the F2 panel open and no enemies, for tuning the hands without a wait. */
const studio = DEV && new URLSearchParams(location.search).has("studio");
STUDIO.on = studio;
/** The city's own settings for a browser (src/main.ts), with the arena's night and rain and no traffic. */
const options = {
  /* A bare path natively: with http the city would be taken to come over a slow line (src/town.ts). */
  base: native ? new URL("city", location.href).pathname : new URL("city", location.href).href,
  memoryMiB: native || deviceMemory >= 8 ? 1216 : 704, sharp: true, exposure: 0.78, flightMiB: native ? undefined : 14, pixels: 2.5, /* The canvas at the screen's own size, so that the browser never stretches it (that looks soft). */ dots: Infinity, near: 50 * (DISTANCE[SETTINGS.far]?.[1] ?? 1), open: [180, 480, 1800].map(m => m * (DISTANCE[SETTINGS.far]?.[1] ?? 1)) as [number, number, number], coarse: 0.5,
  /* No `move`: no cars and nobody on foot, and none of their files in the release. */ fov: SETTINGS.fov,
  /* A cinematic night, not a phone's night mode: shadows are not evened out, blacks are deeper, colours stronger. */
  picture: { local: 0.24, contrast: 1.95, black: 0.03, saturation: 1.28, faint: 1.7, warm: -0.13, tint: 0.05, glow: 0.07,
    /* Less sharpening and grain: on distant windows they turn shimmer into sparkles. */ crisp: 0.55, grain: 0.25, blots: 0.3, reflections: SETTINGS.reflections, motionBlur: SETTINGS.motionBlur },
  hour: ARENA.hour, ...ARENA.weather, wet: 1,
  /* The nearest street lamps are lights, all others are baked. Each light is paid for in every pixel: 28 cost a tenth of the frames. */ /* ?lamps=0, 1 or 2 tries a mode without saving it. */ lamps: { ...(LAMPS[Number(new URLSearchParams(location.search).get("lamps") ?? SETTINGS.lamps)] ?? LAMPS[1])[1] },
  hybrid: { renderScale: innerWidth * innerHeight * devicePixelRatio ** 2 / 4 > 1600 * 900 * 1.02 ? 1 / 3 : innerWidth * devicePixelRatio > 1400 ? 0.5 : 0.5833, upscaler: "auto" },
};

/* The loading bar: the town's steps, then the city streaming in round the player (in the frame loop, till it is there). */
const STEPS: Record<string, [number, string]> = { renderer: [0.1, "STARTING THE RENDERER"], materials: [0.2, "LOADING MATERIALS"], city: [0.32, "LOADING SHIBUYA"], people: [0.4, "LOADING"] };
loading(0.06, "STARTING THE RENDERER");
downloading(() => fetched.bytes);
const town = await Town.load({ ...options, studio }, what => { const [k, label] = STEPS[what] ?? [0.3, "LOADING"]; loading(k, label); });
loading(0.42, "STREAMING THE CITY"); menuPages();
const { camera, net, city } = town, canvas = town.renderer.domElement, looks = tune(town);
/* Weather: lightning and its thunder. */ const weather = storm(town);
/* The hands come a moment after the city; till then there are none. */ hands(town.scene).then(s => systems.unshift(s), e => console.warn("no hands:", e));
/* Lightning Arc, the first spell. */ lightning(town).then(s => systems.push(s), e => console.warn("no lightning:", e));
/* Rain Spear, the second spell. */ rainSpear(town).then(s => systems.push(s), e => console.warn("no rain spear:", e));
/* The ghosts. */ ghosts(town).then(s => { systems.push(s); if (studio) (globalThis as any).NEON_GHOSTS.clear(); }, e => console.warn("no ghosts:", e));
/* The brutes, who fight up close. */ brutes(town).then(s => { systems.push(s); if (studio) (globalThis as any).NEON_BRUTES.clear(); }, e => console.warn("no brutes:", e));
/* The Static Rays, who fly. */ flyers(town).then(s => { systems.push(s); if (studio) (globalThis as any).NEON_FLYERS.clear(); }, e => console.warn("no flyers:", e));
/* The Shutter Hulk, the tank. */ tanks(town).then(s => { systems.push(s); if (studio) (globalThis as any).NEON_TANKS.clear(); }, e => console.warn("no tanks:", e));
/* Sakura Cards, the third spell. */ sakuraCards(town).then(s => systems.push(s), e => console.warn("no sakura cards:", e));
/* Spirit Blade, the fourth spell. */ sword(town).then(s => systems.push(s), e => console.warn("no sword:", e));
/* The heads-up display, and the blade's style rank in it. */ hud(town).then(s => systems.push(s, style()), e => console.warn("no hud:", e));

// The steps the frame rate may take, from sharpest to coarsest; a lower quality on patch begins further down.
// Less detail first, which costs nothing to change; fewer pixels only after that, as a change of size stops the picture for most of a second.
const steps = [[1, 1], [1, 1.3], [1, 1.7], [0.85, 1.7], [0.72, 1.8], [0.6, 2], [0.5, 2.2]].map(([share, p]) => ({ share, pixels: options.pixels * p }));
// On high it begins at full resolution: thin window frames twinkle when drawn smaller than a pixel. The pace still steps down if the frame rate needs it.
/* The settings page (settings.ts) holds one resolution and detail, for steady filming, unless told to step down by itself when frames are slow. */
const auto = quality !== "high" || SETTINGS.auto, held = [{ share: SETTINGS.res, pixels: options.pixels * (DETAIL[SETTINGS.detail]?.[1] ?? 1) }];
const pace = new Pace(auto ? steps : held, quality === "low" ? 5 : quality === "medium" ? 3 : 0, s => { town.quality = s; });

const at = new THREE.Vector3(ARENA.eye.x, 0, ARENA.eye.z), vel = new THREE.Vector3(), down = new Set<string>();
const walls = new Walls((x, z) => net.height(x, z));
const floor = (x: number, z: number) => net.height(x, z) + (net.kind(x, z) === 1 ? 0.15 : 0);
let heading = Math.atan2(ARENA.look.z - ARENA.eye.z, ARENA.look.x - ARENA.eye.x), tilt = 0, step = 0;
at.y = floor(at.x, at.z) + 1.64;
const game: Game = { town, camera, at, heading, tilt, paused: true };

/** FX.slow as the world has it just now: eased, so slow motion comes and goes over a moment. */
let slow = 0;

/** The dash (Q, or a pad's B): `far` metres in `time` seconds the way one walks, or ahead; once in the air till one lands. It runs on real time. */
const DASH = { far: 11, time: 0.3, /** Dashes held in store, each coming back over the cooldown, one after the other. */ charges: 2, cooldown: 1.2, fov: 9, /** The slide it ends in, m/s, which walking then takes back. */ slide: 6, /** Petals a second it sheds. */ petals: 260 };
const petalAt = new THREE.Vector3(), petalDir = new THREE.Vector3();
const dash = { wanted: false, pad: false, left: 0, age: 9, stock: 2, air: 0, x: 0, z: 0 };
/** Starts a dash if one is wanted and may be had, and carries one on, in short steps so that no wall is passed through. True while it has the feet. */
function dashing(dt: number, x: number, z: number, stands: boolean) {
  if (stands) dash.air = 0;
  dash.stock = Math.min(DASH.charges, dash.stock + dt / DASH.cooldown); dash.age += dt;
  /* Two in a row: the second may start as the first drags to its stop; off the ground, as many as are in store. */
  if (dash.wanted && dt > 0 && dash.stock >= 1 && dash.left < DASH.time * 0.35 && (stands || dash.air < DASH.charges)) {
    const n = Math.hypot(x, z); dash.x = n > 0.2 ? x / n : Math.cos(heading); dash.z = n > 0.2 ? z / n : Math.sin(heading);
    dash.left = DASH.time; dash.age = 0; dash.stock -= 1; if (!stands) dash.air++; dashWhoosh();
  }
  if (dt > 0) dash.wanted = false;
  FX.dash.ready = Math.min(1, dash.stock); FX.dash.stock = dash.stock; FX.dash.charges = DASH.charges;
  const busy = dash.left > 0;
  if (busy) {
    /* Most of the way at once, then a drag into the stop. */ const gone = (left: number) => 1 - (left / DASH.time) ** 3, was = gone(dash.left); dash.left = Math.max(0, dash.left - dt); const far = DASH.far * (gone(dash.left) - was), n = Math.max(1, Math.ceil(far / 0.2));
    for (let i = 0; i < n; i++) { at.x += dash.x * far / n; at.z += dash.z * far / n; walls.push(at); }
    vel.set(dash.x * 3.2, 0, dash.z * 3.2); if (dash.left <= 0) vel.set(dash.x * DASH.slide, vel.y, dash.z * DASH.slide);
    // Sakura: petals in the air ahead and to the sides, left hanging as the dash goes past them; and a puff where it set off.
    if (FX.petals) { petalDir.set(-dash.x, 0, -dash.z); if (dash.age <= dt) { petalAt.set(at.x, at.y - 0.6, at.z); FX.petals(petalAt, 26, 2.2, petalDir); } for (let k = Math.min(18, Math.round(dt * DASH.petals * (0.5 + Math.random()))); k > 0; k--) { const side = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 1.3), ahead = 0.9 + Math.random() * 3.2; petalAt.set(at.x + dash.x * ahead - dash.z * side, at.y - 1.1 + Math.random() * 1.5, at.z + dash.z * ahead + dash.x * side); FX.petals(petalAt, 1, 0.6, petalDir, 2.2); } }
  }
  FX.dash.active = dash.left / DASH.time;
  return busy;
}
/** How much of a dash's look there is: in at once, gone soon after it ends. */
const rush = () => (1 - Math.exp(-dash.age * 45)) * Math.exp(-Math.max(0, dash.age - 0.16) * 6);
/** The curses (AFFLICT) as the eye has them: they come on over a moment. `clock` runs while the game does, for the dizzy sway. */
const curse = { poison: 0, slow: 0, dizzy: 0, clock: 0 };
/** A shove (KNOCK): how fast it was a frame ago, to know a new one, and the throw of the head it gives: how far, and how long since. */
const shove = { speed: 0, tip: 0, age: 9 };
/** When the last long frame was (native log). */ let lastHitch = 0;
/** Carries the player off as a blow has shoved them, in short steps so that no wall is passed through; it dies away fast. */
function shoved(dt: number) {
  shove.age += dt; if (dt <= 0) return;
  const speed = Math.hypot(KNOCK.x, KNOCK.z);
  if (speed > shove.speed + 0.5 || KNOCK.y > 0) { shove.tip = Math.min(0.11, 0.03 + Math.max(speed, KNOCK.y * 3) * 0.006); shove.age = 0; }
  vel.y += KNOCK.y; KNOCK.y = 0;
  if (speed > 0.05) { const n = Math.max(1, Math.ceil(speed * dt / 0.2)); for (let i = 0; i < n; i++) { at.x += KNOCK.x * dt / n; at.z += KNOCK.z * dt / n; walls.push(at); } const keep = Math.exp(-dt * 6); KNOCK.x *= keep; KNOCK.z *= keep; } else KNOCK.x = KNOCK.z = 0;
  shove.speed = Math.hypot(KNOCK.x, KNOCK.z);
}
/** How far through a footfall one is (0 to 1), and seconds off the ground, for the sounds of the feet. */
let feet = 0, aloft = 0;
/** Walks: along the ground, round what stands in the way, over kerbs; and never out of the arena. */
function walk(dt: number, x: number, z: number, run: boolean, jump: boolean) {
  const v = (run ? 6.5 : 3.2) * ZONE.move * (1 - Math.min(0.75, 0.6 * slow + 0.55 * curse.slow)), k = 1 - Math.exp(-dt * 10), stands = at.y < floor(at.x, at.z) + 1.67;
  const fly = dashing(dt, x, z, stands);
  if (!fly) { vel.x += (x * v - vel.x) * k; vel.z += (z * v - vel.z) * k; at.x += vel.x * dt; at.z += vel.z * dt; walls.push(at); }
  shoved(dt);
  if (FX.lunge > 0.001 && dt > 0) { const far = FX.lunge * (1 - Math.exp(-dt * 20)), n = Math.max(1, Math.ceil(far / 0.2)); for (let i = 0; i < n; i++) { at.x += Math.cos(heading) * far / n; at.z += Math.sin(heading) * far / n; walls.push(at); } FX.lunge -= far; }
  /* Heavy bodies stand: the player is put back out of them, and loses the speed that went into them. */ for (const s of SOLIDS) { if (!s.on) continue; const ox = at.x - s.at.x, oz = at.z - s.at.z, l = Math.hypot(ox, oz); if (l >= s.radius) continue; const nx = l > 1e-3 ? ox / l : Math.cos(heading + Math.PI), nz = l > 1e-3 ? oz / l : Math.sin(heading + Math.PI); at.x = s.at.x + nx * s.radius; at.z = s.at.z + nz * s.radius; const into = vel.x * nx + vel.z * nz; if (into < 0) { vel.x -= into * nx; vel.z -= into * nz; } const kin = KNOCK.x * nx + KNOCK.z * nz; if (kin < 0) { KNOCK.x -= kin * nx; KNOCK.z -= kin * nz; } walls.push(at); }
  const dx = at.x - ARENA.centre.x, dz = at.z - ARENA.centre.z, d = Math.hypot(dx, dz);
  if (d > ARENA.radius) { const back = (d - ARENA.radius) / d; at.x -= dx * back; at.z -= dz * back; }
  /* 1.4 m up (was 0.9), with the same quick fall. */ if (jump && stands) vel.y = 5.2 * ZONE.jump; vel.y = fly && !stands ? 0 : vel.y - 9.8 * dt; at.y += vel.y * dt;
  const y = floor(at.x, at.z) + 1.64; if (at.y < y) { at.y += (y - at.y) * (1 - Math.exp(-dt * 14)); if (y - at.y > 0.3) at.y = y - 0.3; vel.y = Math.max(0, vel.y); }
  const speed = Math.hypot(vel.x, vel.z), before = step; step += speed * dt * 1.9; /* No head bob: the camera stays level while walking. */
  /* The feet are heard off the walk's step counter, as often as the hands' stride goes (GAIT): not in the air, nor in a dash. */
  const running = Math.max(0, Math.min(1, (speed - 3.8) / 2));
  if (stands && !fly && speed > 0.8) { feet += (step - before) / (speed * 1.9) * (GAIT.walkSteps + (GAIT.runSteps - GAIT.walkSteps) * running); if (feet >= 1) { feet %= 1; footstep(running); } } else if (speed <= 0.8) feet = 0.6;
  if (!stands) aloft += dt; else { if (aloft > 0.25 && dt > 0) landing(); aloft = 0; }
  return 0;
}
const dead = (v = 0) => { const a = Math.abs(v); return a < 0.15 ? 0 : Math.sign(v) * (a - 0.15) / 0.85; };
function move(dt: number) {
  const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), key = (...c: string[]) => c.some(k => down.has(k)) ? 1 : 0;
  const b = !!pad?.buttons[1]?.pressed; if (b && !dash.pad && !game.paused) dash.wanted = true; dash.pad = b;
  const rx = dead(pad?.axes[2]), ry = dead(pad?.axes[3]); heading += rx * Math.abs(rx) * dt * 2.6; tilt = Math.max(-1.45, Math.min(1.45, tilt - ry * Math.abs(ry) * dt * 1.9));
  const f = key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown") - dead(pad?.axes[1]), s = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft") + dead(pad?.axes[0]), n = Math.max(1, Math.hypot(f, s)), c = Math.cos(heading), d = Math.sin(heading);
  const bob = walk(dt, (c * f - d * s) / n, (d * f + c * s) / n, !!key("ShiftLeft", "ShiftRight") || !!pad?.buttons[10]?.pressed, !!key("Space") || !!pad?.buttons[0]?.pressed);
  camera.position.copy(at); camera.position.y += Math.sin(step * Math.PI) * bob; const e = Math.cos(tilt);
  camera.lookAt(camera.position.x + Math.cos(heading) * e, camera.position.y + Math.sin(tilt), camera.position.z + Math.sin(heading) * e);
  // A hit shakes the eye: by the square of how hard, so that small ones stay small; it settles by itself.
  if (FX.shake > 0.001) { const k = FX.shake * FX.shake, t = performance.now() / 1000, n = (a: number, b: number) => Math.sin(t * a) * Math.sin(t * b + 1.7); camera.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), n(53, 17) * 0.05 * k).y += n(47, 23) * 0.04 * k; camera.rotateX(n(41, 13) * 0.025 * k); camera.rotateY(n(37, 19) * 0.025 * k); camera.rotateZ(n(29, 11) * 0.035 * k); FX.shake = Math.max(0, FX.shake - dt * 1.4); }
  // A heavy blow: slower and wider than the shake, felt in the whole body.
  if (FX.quake > 0.001) { const k = FX.quake * FX.quake, t = performance.now() / 1000, n = (a: number, b: number) => Math.sin(t * a) * 0.65 + Math.sin(t * b + 2.1) * 0.35; camera.position.y += n(31, 57) * 0.09 * k; camera.rotateX(n(27, 49) * 0.032 * k); camera.rotateY(n(23, 43) * 0.022 * k); camera.rotateZ(n(19, 37) * 0.048 * k); FX.quake = Math.max(0, FX.quake - dt * 1.8); }
  // A throw's recoil: the eye is kicked up and back, and springs down again. It begins as the spear leaves, after the aim is taken.
  if (FX.recoil.age < 0.6) { const r = FX.recoil; r.age += dt; const k = (1 - Math.exp(-r.age * 70)) * Math.exp(-r.age * 8) * Math.cos(r.age * 7) / 0.68; camera.rotateX((1.2 + 3.6 * r.power) * Math.PI / 180 * k); camera.translateZ((0.04 + 0.12 * r.power) * k); }
  // A dash dips the eye and leans it the way it goes.
  { const k = rush(), side = dash.z * Math.cos(heading) - dash.x * Math.sin(heading); WARP.dash.value = k > 0.01 ? k : 0; camera.position.y -= 0.13 * k; camera.rotateZ(-side * 0.075 * k); }
  // A card's throw jerks the eye after it: there in a frame or two, gone in a fifth of a second.
  if (FX.kick.age < 0.5) { const a = FX.kick.age, k = (1 - Math.exp(-a * 70)) * Math.exp(-a * 15) * 1.6; camera.rotateY(FX.kick.yaw * k); camera.rotateX(FX.kick.pitch * k); FX.kick.age += dt; }
  // A sword cut rolls the eye after it, and it springs back.
  if (FX.tip.age < 0.35) { const a = FX.tip.age; camera.rotateZ(-FX.tip.roll * (1 - Math.exp(-a * 90)) * Math.exp(-a * 14) * Math.cos(a * 16) * 1.5); FX.tip.age += dt; }
  // Knocked back: the head is thrown back, and comes up again.
  if (shove.age < 0.7) camera.rotateX(shove.tip * (1 - Math.exp(-shove.age * 40)) * Math.exp(-shove.age * 7));
  // Dizzy: the eye rolls and drifts, over where the player looks, which stays as it is.
  if (curse.dizzy > 0.001) { const k = curse.dizzy, t = curse.clock; camera.rotateY(Math.sin(t * 0.9 + 1) * 0.045 * k); camera.rotateX(Math.sin(t * 1.7) * 0.028 * k); camera.rotateZ(Math.sin(t * 1.3) * 0.08 * k); }
  // A blow knocks the head away from where it came, with a little roll, and it springs back.
  if (HURT.kick > 0.001) { camera.updateMatrixWorld(); const l = camera.worldToLocal(HURT.from.clone()), n = Math.hypot(l.x, l.z) || 1, side = l.x / n, front = -l.z / n, a = HURT.age, k = Math.min(1, HURT.kick) * 0.15 * (1 - Math.exp(-a * 80)) * Math.exp(-a * 9) * Math.cos(a * 12); camera.rotateY(side * k); camera.rotateX(Math.max(0, front) * k * 0.8 - Math.max(0, -front) * k * 0.6); camera.rotateZ((side >= 0 ? 1 : -1) * k * 0.45); HURT.kick = Math.max(0, HURT.kick - dt * 1.6); }
  camera.updateMatrixWorld();
  game.heading = heading; game.tilt = tilt;
}
/** Walls of the cells within reach, one a frame. */
function around() { for (const c of city.shells(at, 48)) if (!walls.has(c.key)) { walls.add(c.key, c.rays, c.x, c.z); return; } }

// Pausing: Esc, losing the pointer lock, or leaving the window. Resume takes the pointer again.
const menu = $("#pause"), sensitivity = Number(localStorage.getItem("neon.sensitivity") ?? 1);
/** Being hurt fades over about a second and a half; the picture is told how much, and from which side of it. */
const seen = new THREE.Vector3();
/** How many impact frames of the present blow have been shown, and which blow that is. */
let shown = 0, which = 0;
/** The picture breaks up just after a hit, and flickers back a few times. */
function shatter(a: number) { if (HURT.amount <= 0 || a > 0.95) return 0; const s = Math.min(1, 0.6 + HURT.amount * 0.5); return s * Math.max(0.85 * Math.max(0, 1 - a / 0.4) ** 1.3, a > 0.3 && Math.sin(Math.floor(a * 18) * 91.7) > 0.55 ? 0.55 * (1 - a) : 0); }
function feel(dt: number) {
  // Impact frames are counted in frames drawn, not in time: two in ink and paper, one in the negative, then as before.
  const strikes = !game.paused && IMPACT.frames > 0; if (IMPACT.last !== which) { which = IMPACT.last; shown = 0; }
  WARP.impact.value = strikes ? 1 : 0; if (strikes) { WARP.impactFlip.value = shown === 2 ? 1 : 0; (WARP.impactAt.value as THREE.Vector2).copy(IMPACT.at); shown++; IMPACT.frames--; }
  WARP.shatter.value = Math.max(shatter(HURT.age), SIGNAL.glitch); SIGNAL.glitch = Math.max(0, SIGNAL.glitch - dt * 0.9);
  // A pulse of the broadcast: its ripple runs out over whatever the spells have set.
  if (SIGNAL.warp > 0) { SIGNAL.age += dt; SIGNAL.warp = Math.max(0, 1 - SIGNAL.age / 0.7); (WARP.blast.value as THREE.Vector2).copy(SIGNAL.at); WARP.blastRing.value = SIGNAL.warp ** 1.5; WARP.blastRadius.value = SIGNAL.age * 1.5; if (SIGNAL.warp <= 0) WARP.blastRing.value = 0; }
  curse.clock += dt; const ease = 1 - Math.exp(-dt * 4);
  for (const [kind, fall] of [["poison", 0.25], ["slow", 0.5], ["dizzy", 0.2]] as const) { AFFLICT[kind] = Math.max(0, AFFLICT[kind] - dt * fall); curse[kind] += (AFFLICT[kind] - curse[kind]) * ease; }
  WARP.poison.value = curse.poison; WARP.dizzy.value = curse.dizzy; WARP.heavy.value = curse.slow;
  HURT.amount = Math.max(0, HURT.amount - dt * (0.45 + HURT.amount * 0.4)); HURT.age += dt; WARP.hurt.value = HURT.amount; WARP.hurtAge.value = HURT.age;
  if (HURT.amount > 0) { seen.copy(HURT.from); camera.worldToLocal(seen); const x = seen.x, y = -seen.y, n = Math.hypot(x, y) || 1; (WARP.hurtDir.value as THREE.Vector2).set(x / n, y / n); }
}
function pause(on: boolean) { /* The studio never pauses: the hands are tried while the panel is open. */ if (studio && on) { down.clear(); return; } game.paused = on; setPaused(on); menu?.toggleAttribute("hidden", !on); if (on) down.clear(); }
async function play() { try { await canvas.requestPointerLock(); pause(false); } catch { /* the browser said no; stay paused */ } }
/* In director mode a free mouse does not pause: the shot panel shows and the scene runs on (drone.ts). */
document.addEventListener("pointerlockchange", () => { const locked = document.pointerLockElement === canvas; if (DRONE.on) { directorFree(!locked); if (!locked) down.clear(); return; } if (!locked && ready) pause(true); });
addEventListener("blur", () => { if (ready) pause(true); });
$("#resume")?.addEventListener("click", () => void play());
$("#restart")?.addEventListener("click", () => { at.set(ARENA.eye.x, floor(ARENA.eye.x, ARENA.eye.z) + 1.64, ARENA.eye.z); vel.set(0, 0, 0); heading = Math.atan2(ARENA.look.z - ARENA.eye.z, ARENA.look.x - ARENA.eye.x); tilt = 0; dash.left = 0; dash.stock = DASH.charges; AFFLICT.poison = AFFLICT.slow = AFFLICT.dizzy = 0; KNOCK.set(0, 0, 0); void play(); });
const slider = $("#sensitivity") as HTMLInputElement | null; if (slider) { slider.value = String(sensitivity); slider.addEventListener("input", () => localStorage.setItem("neon.sensitivity", slider.value)); }
canvas.addEventListener("click", () => { if (game.paused && ready) void play(); else if (DRONE.on && document.pointerLockElement !== canvas) void canvas.requestPointerLock()?.catch?.(() => undefined); });
/* In the studio the pointer is free, for the panel: a press on the picture casts (hands.ts hears it let go). */
if (studio) canvas.addEventListener("mousedown", e => { if (e.button === 0 && !document.pointerLockElement) (globalThis as any).NEON_HOLD?.(true); });
/* Natively F11 takes the whole screen and gives it back (a browser does so by itself). */
if (native) addEventListener("keydown", e => { if (e.code === "F11" && !e.repeat) void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(err => console.warn(err)); });
addEventListener("keydown", e => { if (e.code === "KeyF" && !e.repeat && !game.paused) INSPECT.want = true; if (e.code === "Space") e.preventDefault(); if (e.code === "F2" && DEV) { e.preventDefault(); looks.toggle(); if (!game.paused) { pause(true); void document.exitPointerLock?.(); } return; } if (game.paused) return;
  /* Director mode (F8, drone.ts): a filming drone; its keys are its own. */ if (e.code === "F8" && DEV && !e.repeat) { e.preventDefault(); if (!toggleDirector()) { dash.wanted = false; if (document.pointerLockElement !== canvas) pause(true); } down.clear(); return; } if (DRONE.on) { if (!e.repeat) droneKey(e.code); down.add(e.code); return; }
  down.add(e.code); if (e.code === "KeyQ" && !e.repeat) dash.wanted = true; if (e.code === "KeyH") $("#stats")?.toggleAttribute("hidden"); });
addEventListener("keyup", e => down.delete(e.code));
/* Filming: F9 starts and stops a take (capture.ts). */ addEventListener("keydown", e => { if (e.code !== "F9" || e.repeat || !DEV) return; e.preventDefault(); if (CAPTURE.on) stopCapture(); else void startCapture(canvas); });
director(camera, floor, () => SETTINGS.fov, p => inWall(net, p));
/* Light under the railway’s viaduct (underpass.ts). */ const under = underpass(town.scene, () => (town as any).city, floor, ARENA.centre), screenLight = spill(town.scene, floor, ARENA.centre); if (DEV) (globalThis as any).NEON_SPILL = { tune: SPILLED, rebuild: screenLight.rebuild }; if (DEV) (globalThis as any).NEON_UNDER = { tune: UNDERPASS, rebuild: under.rebuild, get tubes() { return under.tubes; } };
/* The city's light and weather, to look at (development builds). */ if (DEV) import("../material.ts").then(m => { (globalThis as any).NEON_WORLD = m.world; (globalThis as any).NEON_TREES = m.TREES; (globalThis as any).NEON_FAR = m.FAR; });
/* For the game's page: NEON_STILL("name") saves a clean still (development builds). */ if (DEV) (globalThis as any).NEON_STILL = (name: string, width?: number, aspect?: number) => still(canvas, name, width, aspect);
addEventListener("pointermove", e => { if (document.pointerLockElement !== canvas) return; if (DRONE.on) { droneLook(e.movementX, e.movementY); return; } const k = 0.0021 * Number(slider?.value ?? sensitivity) * (CAPTURE.on ? CAPTURE.look : 1) * /* zoomed in (aiming the bow), the look slows with it */ Math.min(1, camera.fov / SETTINGS.fov); heading += e.movementX * k; tilt = Math.max(-1.45, Math.min(1.45, tilt - e.movementY * k)); });
addEventListener("resize", () => town.resize());
let startPressed = false;

/** "Clear effects" (F2, Backspace): done at the start of the next frame, when what slept (sleep.ts) is awake. */
let wipe = false;
(globalThis as any).NEON_CLEAR = () => { wipe = true; };
function clearAll() {
  for (const s of systems) s.clear?.();
  FX.shake = FX.quake = FX.stop = FX.flying = FX.charge = FX.busy = FX.slow = FX.lunge = slow = 0; FX.recoil.age = FX.kick.age = FX.punch.age = FX.tip.age = shove.age = dash.age = 9;
  dash.left = 0; shove.speed = 0; KNOCK.set(0, 0, 0); IMPACT.frames = 0; SIGNAL.glitch = SIGNAL.warp = 0; HURT.amount = HURT.kick = 0; HURT.age = 9; AFFLICT.poison = AFFLICT.slow = AFFLICT.dizzy = curse.poison = curse.slow = curse.dizzy = 0; INSPECT.want = false;
  // Only how much there is of each: the sizes (suckSize, heatSize) are left as they are.
  for (const u of [WARP.haze, WARP.ring, WARP.split, WARP.blastRing, WARP.glitch, WARP.focus, WARP.suck, WARP.hurt, WARP.wet, WARP.impact, WARP.impactFlip, WARP.dash, WARP.poison, WARP.dizzy, WARP.heavy, WARP.shatter, WARP.ballR, WARP.heatAmount, WARP.shock, WARP.warm, GLASS_WARP.count, GLASS_WARP.split, GLASS_WARP.fall, GLASS_WARP.flash]) u.value = 0;
  for (const s of [...SLICES, ...SWORD_SLICES]) s.look.value.set(0, 0, 0.01, 0.01);
  for (const s of CUT_TEARS) s.look.value.set(0, 0, 0.05, 0);
  for (const s of CUT_SPHERES) s.value.set(0, 0, 0, 0);
  /* The last frames are not blended into the next. */ town.picture.reset();
}

let streamPeak = 1, ready = false, f = 0, last = performance.now(), since = last, meant = NaN, sum = 0, count = 0;
const opened = performance.now(), stats = $("#stats");
const setup = settings({ quality: (share, d) => { town.quality = { share, pixels: options.pixels * (DETAIL[d]?.[1] ?? 1) }; }, fov: f => { camera.fov = f; camera.updateProjectionMatrix(); }, look: looks.look, apply: looks.apply, stats });
$("#open-settings")?.addEventListener("click", () => setup.toggle());
let drawnAt = 0;
/** Frames a second while paused or in the background. */ const IDLE_FPS = 8;
town.renderer.setAnimationLoop((time: number) => {
  /* A frame rate limit (Settings): frames come at the display's pace, and those too soon are let go by. Filming has its own clock. */
  /* Paused (which leaving the window also does): a few frames a second are enough, and the GPU is left to the rest of the PC. */
  const idle = !CAPTURE.on && !studio && ready && game.paused && !weather.busy;
  const cap: number = CAPTURE.on ? 0 : idle ? IDLE_FPS : CAPS[SETTINGS.cap]?.[1] ?? 0;
  if (cap && ready) { const every = 1000 / cap; if (time - drawnAt < every - 2) return; drawnAt = Math.max(drawnAt + every, time - every); }
  const now = performance.now(), took = now - last, dt = Math.min(0.1, Math.max(0, Number.isNaN(meant) ? 0 : time - meant) / 1000) * FX.speed; meant = time; last = now; f++;
  // A pad's Start pauses and resumes; its bottom button resumes from the menu.
  const pad = navigator.getGamepads?.().find(p => p?.mapping === "standard"), start = !!pad?.buttons[9]?.pressed;
  if (start && !startPressed && ready) pause(!game.paused); startPressed = start; if (game.paused && ready && pad?.buttons[0]?.pressed) pause(false);
  const live = ready && !game.paused ? dt : 0;
  /* A hit stops the world (not the eye) for a moment; a spell that gathers slows it. */ slow += (Math.min(0.95, FX.slow) - slow) * (1 - Math.exp(-live * 20)); const world = (FX.stop > 0 ? live * 0.07 : live) * (1 - slow); slowMotion(slow); FX.stop = Math.max(0, FX.stop - live);
  if (DRONE.on) droneFrame(live, down); else move(live); EYE.copy(DRONE.on && DRONE.follow ? at : camera.position); around(); wake(); if (wipe) { wipe = false; clearAll(); } stepLoop(live); for (const s of systems) s.update(s.live ? live : world, game); INSPECT.want = false; feel(live);
  // A dash's punch in the field of view, over what the hands have set, for this picture only.
  const fov = camera.fov, punch = DASH.fov * rush() - 6 * curse.slow /* slowed, the view narrows */ + (FX.recoil.age < 0.6 ? (2 + 6 * FX.recoil.power) * (1 - Math.exp(-FX.recoil.age * 60)) * Math.exp(-FX.recoil.age * 10) : 0) + (FX.punch.age < 0.4 ? FX.punch.fov * (1 - Math.exp(-FX.punch.age * 80)) * Math.exp(-FX.punch.age * 13) * 1.4 : 0); FX.punch.age += live; if (Math.abs(punch) > 0.01) { camera.fov = fov + punch; camera.updateProjectionMatrix(); }
  for (const f of FX.frame) f(); if (ready) rest(town.scene);
  const hide = FX.director; if (hide) for (const o of HELD) { o.userData.shown = o.visible; o.visible = false; }
  weather.update(dt, !ready || studio || game.paused);
  screenLight.update(performance.now()); under.update(performance.now(), (town as any).clock?.night ?? 1); { const shown = cctvPicture(dt); if (shown >= 0) town.frame(shown, ready ? 2.5 : 30); } for (const f of AFTER_FRAME.splice(0)) f(); if (hide) for (const o of HELD) o.visible = o.userData.shown; if (Math.abs(punch) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (!ready) { const st = city.stats, left = st.waiting + st.close * 4 + (town.there ? 0 : 1); streamPeak = Math.max(streamPeak, left, 1); loading(0.42 + 0.56 * (1 - left / streamPeak), st.close ? "STREAMING THE CITY" : "COMPILING SHADERS"); }
  if (!ready && f > 8 && (studio || town.there || now - opened > 90000)) {
    ready = true; town.complete(); if (studio) { $("#wait")?.setAttribute("hidden", ""); pause(false); $("#pause")?.setAttribute("hidden", ""); } else { pause(true); title(() => void play()); } console.log(`ready after ${((now - opened) / 1000).toFixed(1)} s`);
    void (town.renderer.backend as any).device?.queue?.onSubmittedWorkDone?.();
  }
  // A burst of effects is not the scene: the detail is not changed for it (a change of detail costs the city a stall the first time).
  /* Native: a long frame is written to the log, with what the city was doing, to find the stalls. */ if ((globalThis as any).ThreeRT && ready && took > 80) { const r: any = town.report, st: any = (town as any).store?.stats ?? {}; console.log(`hitch ${took.toFixed(0)} ms, ${((now - lastHitch) / 1000).toFixed(1)} s since the last: ` + JSON.stringify({ loading: st.loading, queued: st.queued, resident: st.resident, behind: r.behind, pressure: r.pressure, memory: r.memory, near: r.near, close: r.close, missing: r.missing, waiting: r.waiting, unlit: r.unlit, gpu: r.gpu, why: r.why, effects: FX.busy > 0 })); lastHitch = now; }
  FX.busy = Math.max(0, FX.busy - dt); if (ready) { if (FX.busy <= 0 && !idle) pace.frame(cap ? took * cap / 60 : took); sum += took; count++; }
  if (ready && now - since > 500 && stats && !stats.hasAttribute("hidden")) { const r = town.report; stats.textContent = `${(1000 * count / sum).toFixed(0)} fps · ${(sum / count).toFixed(1)} ms\n${(r.triangles / 1e6).toFixed(1)} M triangles · streaming ${r.waiting + r.missing + r.behind}`; since = now; sum = count = 0; }
});
(globalThis as any).NEON_HURT = (x: number, y: number, z: number, s = 0.5) => hurt(new THREE.Vector3(x, y, z), s);
(globalThis as any).NEON_AFFLICT = (kind: "poison" | "slow" | "dizzy", amount = 1) => afflict(kind, amount);
(globalThis as any).NEON = Object.assign(game, { fx: FX, knock: KNOCK, impact: IMPACT, hurt: HURT, /** For testing: turn to face a place, and go to one. */ face: (x: number, y: number, z: number) => { heading = Math.atan2(z - at.z, x - at.x); tilt = Math.atan2(y - at.y, Math.hypot(x - at.x, z - at.z)); }, go: (x: number, z: number) => { at.set(x, floor(x, z) + 1.64, z); vel.set(0, 0, 0); } });
