// Director mode (F8, development builds only): a drone camera for filming the trailer, and shots it can call. The camera flies
// free and smooth (it eases into and out of every move and turn, as a drone does), the hands and the HUD go, nothing hurts the
// player, and the enemies, who go for the eye wherever it is, play to the lens:
//   WASD fly · E / Q up and down · Shift faster · [ and ] slower and faster · mouse turns · wheel zooms (a long lens or a wide one)
//   1 flyover: flyers come in and dive across, right over the camera · 2 arrival: a wave comes in before the camera
//   3 jump scare: a flyer bursts out right before the lens and screams into it · 4 orbit: circles the spot ahead, slowly · 5 slow motion on and off
//   6 flyover in the street: a big flyer comes over from behind, between the buildings (sized to fit), and the camera tracks it away
//   7 giant over the roofs: the same at seven times its size, over the buildings · 0 clears · F8 back
//   8 CCTV 2 AM: a security camera over the crossing; ghosts glitch about, a flyer destroys it, no signal (any other shot ends it)
//   Esc frees the mouse: a panel of the shots shows, and the scene runs on; a click on the city takes the look back. F9 films a take.
import * as THREE from "three/webgpu";
import { FX, SIGNAL } from "./fx.ts";
import { ARENA } from "./arena.ts";
import { CAPTURE } from "./capture.ts";
import { cctvSound } from "./sound.ts";
import { BLUR, WARP } from "../picture.ts";

/** How the drone flies; all of it smoothed, so that no move starts or stops at once. */
export const DRONE = {
  on: false, /** Metres a second (Shift: three times). */ speed: 6, /** How quickly it takes up a new speed and a new heading, per second: lower is heavier and smoother. */ ease: 2.2, turnEase: 5,
  /** Look: radians per pixel of mouse. */ look: 0.0016, /** Motion blur while filming, as a share of the game's: a turning camera smears the buildings at the full amount. */ blur: 0.35, /** Orbit: radians a second, and on or off. */ orbitSpeed: 0.12, orbit: false, /** Slow motion for the shot (FX.slow while it is on). */ slow: false, slowDepth: 0.7,
  /** Following a flyer (EYE: game.ts): kept off; the giant flyover tracks instead. */ follow: false,
  /** The giant flyover: how big, how high over the street (m), how long its line is behind and ahead of the camera (m), and its time (s). */ giant: 7, giantHigh: 12, giantBehind: 60, giantAhead: 100, giantTime: 13,
};

const pos = new THREE.Vector3(), vel = new THREE.Vector3(), centre = new THREE.Vector3(), tmp = new THREE.Vector3();
let yaw = 0, pitch = 0, wantYaw = 0, wantPitch = 0, fov = 72, wantFov = 72, orbitR = 20, orbitA = 0, orbitH = 6, label: HTMLElement | undefined, labelTimer = 0;
let ctx: { camera: THREE.PerspectiveCamera; floor: (x: number, z: number) => number; fov: () => number; solid: (p: THREE.Vector3) => boolean } | undefined;

/** Puts the director's camera on the game's camera; called once, by game.ts. */
export function director(camera: THREE.PerspectiveCamera, floor: (x: number, z: number) => number, baseFov: () => number, solid: (p: THREE.Vector3) => boolean) {
  ctx = { camera, floor, fov: baseFov, solid }; panel(); overlay();
  addEventListener("wheel", e => { if (!DRONE.on || !e.deltaY) return; wantFov = Math.max(14, Math.min(100, wantFov * Math.exp(e.deltaY * 0.0012))); }, { passive: true });
}

const say = (text: string, ms = 1600) => {
  label ??= Object.assign(document.createElement("div"), { id: "director" }); if (!label.isConnected) document.body.append(label);
  label.textContent = text; label.classList.add("on"); clearTimeout(labelTimer); labelTimer = window.setTimeout(() => label?.classList.remove("on"), ms);
};
const HELP = "DIRECTOR · WASD fly · E/Q up, down · Shift fast · [ ] speed · wheel zoom · 1 flyover · 2 arrival · 3 jump scare · 4 orbit · 5 slow-mo · 6 street flyover · 7 giant over the roofs · 8 CCTV 2 AM · 0 clear · Esc: the shot panel · F8 exit";
/** The giant being tracked (the giant flyover). */
let tracked: any, rumble = 0, blurWas = 0.35;
/** The reel: plays the shots one after another until something else is asked for. */ let reel = 0;

/** The shot panel (shown while the mouse is free in director mode): a button for each shot. */
function panel() {
  if (document.getElementById("director-panel")) return; const el = Object.assign(document.createElement("div"), { id: "director-panel" });
  const shots: [string, string, string][] = [["Digit2", "Arrival", "a wave comes in"], ["Digit1", "Flyover", "flyers dive over the lens"], ["Digit6", "Flyover in the street", "between the buildings, sized to fit"], ["Digit7", "Giant over the roofs", "seven times its size, overhead"], ["Digit3", "Jump scare", "one screams in the lens"], ["Digit4", "Orbit", "circle the spot ahead"], ["Digit5", "Slow motion", "on / off"], ["Digit8", "CCTV 2 AM", "security cam, then it gets destroyed"], ["Digit0", "Clear", "send the enemies away"], ["reel", "Play all", "the shots, one after another"]];
  el.innerHTML = '<b>DIRECTOR</b>' + shots.map(([k, name, what]) => `<button data-shot="${k}"><span>${name}</span><i>${what}</i></button>`).join("") + '<p>Click the city to look around · WASD fly · F8 exit</p>';
  el.addEventListener("click", e => { const b = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null; if (!b) return; e.stopPropagation(); const k = b.dataset.shot!; if (k === "reel") playReel(); else { reel++; droneKey(k); } b.blur(); });
  document.body.append(el);
}
/** Free mouse (true) or look (false), while the director is on: game.ts tells it. */
export function directorFree(free: boolean) { document.body.classList.toggle("director-free", free && DRONE.on); }

async function playReel() {
  if (!ctx) return; stopCctv(); const mine = ++reel, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), go = () => mine === reel && DRONE.on, cam = ctx.camera;
  const g = ctx.floor(cam.position.x, cam.position.z), at = pos.clone(), a0 = yaw; say("PLAY ALL");
  const steps: [string, number][] = [["Digit0", 1200], ["Digit2", 3000], ["Digit5", 5000], ["Digit5", 1500], ["Digit0", 1200], ["Digit1", 8500], ["Digit0", 1200], ["Digit6", 11000], ["Digit0", 1200], ["Digit3", 4500], ["Digit0", 800], ["Digit4", 9000], ["Digit4", 300], ["Digit0", 1200], ["Digit8", (CCTV.scareAt + CCTV.destroy + CCTV.lostFor) * 1000], ["Digit0", 800]];
  while (go()) for (const [k, ms] of steps) { if (!go()) return; if (k === "Digit2" || k === "Digit3" || k === "Digit1" || k === "Digit4" || k === "Digit6") { pos.set(at.x, k === "Digit4" ? g + 18 : g + 1.6, at.z); vel.set(0, 0, 0); yaw = wantYaw = a0; pitch = wantPitch = k === "Digit1" ? 0.35 : k === "Digit4" ? -0.4 : k === "Digit6" ? 0.2 : 0.04; } droneKey(k); await wait(ms); }
}

/** F8: in and out. Going in, the drone starts where the eye is; going out, the eye is the player's again. */
export function toggleDirector(): boolean {
  if (!ctx) return false; const cam = ctx.camera;
  DRONE.on = !DRONE.on; FX.director = DRONE.on; document.body.classList.toggle("director", DRONE.on);
  if (DRONE.on) {
    pos.copy(cam.position); vel.set(0, 0, 0); const d = cam.getWorldDirection(tmp); wantYaw = yaw = Math.atan2(d.z, d.x); wantPitch = pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    blurWas = BLUR.amount.value as number; BLUR.amount.value = blurWas * DRONE.blur; wantFov = fov = ctx.fov(); DRONE.orbit = false; DRONE.slow = false; DRONE.follow = false; say(HELP, 7000);
  } else { stopCctv(); BLUR.amount.value = blurWas; reel++; DRONE.follow = false; directorFree(false); cam.fov = ctx.fov(); cam.updateProjectionMatrix(); FX.slow = 0; label?.classList.remove("on"); }
  return DRONE.on;
}

/** The mouse, while the director is on. */
export function droneLook(dx: number, dy: number) {
  const k = DRONE.look * (fov / 72); /* zoomed in, the turn is finer */ wantYaw += dx * k; wantPitch = Math.max(-1.5, Math.min(1.5, wantPitch - dy * k));
  if (DRONE.orbit && Math.abs(dx) + Math.abs(dy) > 2) { DRONE.orbit = false; say("ORBIT OFF"); }
}

/** The point on the ground straight ahead (or 25 m ahead along the ground, looking up or level). */
function ahead(far = 25): THREE.Vector3 {
  const c = ctx!.camera, d = c.getWorldDirection(new THREE.Vector3()), g = ctx!.floor(c.position.x, c.position.z);
  if (d.y < -0.08) { const t = Math.min(80, (c.position.y - g) / -d.y); return new THREE.Vector3(c.position.x + d.x * t, 0, c.position.z + d.z * t); }
  const h = Math.hypot(d.x, d.z) || 1; return new THREE.Vector3(c.position.x + d.x / h * far, 0, c.position.z + d.z / h * far);
}
const G = () => globalThis as any;
/** Counts the takes of the security camera: what a shot before one still had to come is dropped. */
let take = 0;
const later = (ms: number, f: () => void) => { const mine = take; window.setTimeout(() => { if (DRONE.on && mine === take) f(); }, ms); };
const clearAll = () => { for (const n of ["NEON_GHOSTS", "NEON_BRUTES", "NEON_FLYERS", "NEON_TANKS"]) G()[n]?.clear?.(); };

/** The CCTV shot's timings (seconds from its start) and strengths. */
export const CCTV = {
  /** The camera: metres above the ground and out from the middle of the crossing, how far down it looks (radians), its field of view (degrees). */ high: 8.7, out: 29, pitch: -0.35, fov: 95,
  /** The pan: how far either way (radians), seconds there and back, and how much of a wait at each end. */ sweep: 0.35, period: 10, wait: 0.12,
  /** When the ghosts come, how many, and seconds between their jumps (least, most). */ ghostsAt: 3, ghosts: 3, jump: [0.6, 1.2],
  /** When it grows worse: the pan stops, turns to the nearest ghost (share a second), and they jump faster. */ closeAt: 9, turn: 0.9, closeJump: [0.25, 0.55],
  /** A jump's glitch: seconds, and how strong. */ blip: 0.12, blipStrength: 0.65,
  /** When the flyer is in the lens, how far off (m), how long till the camera is gone, and how hard it is knocked about (radians). */ scareAt: 11, scareFar: 2.8, destroy: 0.6, knock: 0.07,
  /** NO SIGNAL: how long Play all stays on it (pressed by itself it holds until another shot). */ lostFor: 3,
};
/** The CCTV shot while it runs: its clock, what has happened, and the drone as it was before. */
let cctv: { t: number; base: number; came: boolean; scared: boolean; screamed: boolean; lost: boolean; next: number; blip: number; second: number; keep: { pos: THREE.Vector3; yaw: number; pitch: number; fov: number } } | undefined;
const between = ([a, b]: number[]) => a + Math.random() * (b - a);

/** The camera's lettering, made once; hidden (and nothing of it animating) except while the shot runs. */
let osd: HTMLElement | undefined, stamp: HTMLElement | undefined;
function overlay() {
  if (osd) return; osd = Object.assign(document.createElement("div"), { id: "cctv" });
  osd.innerHTML = '<p class="rec"><i></i>REC</p><p class="cam">CAM 03</p><p class="place">SHIBUYA SCRAMBLE</p><p class="time"></p><p class="nosignal">NO SIGNAL</p>';
  stamp = osd.querySelector<HTMLElement>(".time")!; document.body.append(osd);
}
/** The same lettering drawn into a take (F9), which has nothing of the HTML. */
function lettering(pen: OffscreenCanvasRenderingContext2D, w: number, h: number) {
  if (!cctv) return; const s = h * 0.03, edge = h * 0.05; pen.save(); pen.font = `600 ${s}px ui-monospace, Consolas, monospace`; pen.textBaseline = "middle"; pen.fillStyle = "#f2f4f2"; pen.shadowColor = "#000"; pen.shadowOffsetX = pen.shadowOffsetY = 2; pen.shadowBlur = 3;
  pen.textAlign = "right"; pen.fillText("SHIBUYA SCRAMBLE", w - edge, edge); pen.textAlign = "left"; pen.fillText("CAM 03", edge, edge + (cctv.lost ? 0 : s * 1.6));
  if (cctv.lost) { pen.textAlign = "center"; pen.fillStyle = "rgba(10, 24, 70, 0.85)"; pen.fillRect(w / 2 - s * 6, h / 2 - s * 1.7, s * 12, s * 3.4); pen.fillStyle = "#f2f4f2"; pen.font = `700 ${s * 1.8}px ui-monospace, Consolas, monospace`; pen.fillText("NO SIGNAL", w / 2, h / 2); }
  else { pen.fillText(stamp!.textContent!, edge, h - edge); pen.fillText("REC", edge + s, edge); if (cctv.t % 1 < 0.5) { pen.fillStyle = "#ff2b2b"; pen.beginPath(); pen.arc(edge + s * 0.35, edge, s * 0.35, 0, Math.PI * 2); pen.fill(); } }
  pen.restore();
}

/** A place for the camera: out from the middle of the crossing towards where the player starts, or the nearest way round from there that is in the open and sees the middle. */
function mount(): THREE.Vector3 {
  const { x: cx, z: cz } = ARENA.centre, a0 = Math.atan2(ARENA.eye.z - cz, ARENA.eye.x - cx), p = new THREE.Vector3(), q = new THREE.Vector3(), mid = new THREE.Vector3(cx, ctx!.floor(cx, cz) + 1.5, cz);
  for (const da of [0, 0.25, -0.25, 0.5, -0.5, 0.9, -0.9, 1.6, -1.6, Math.PI]) for (const far of [CCTV.out, CCTV.out - 4, CCTV.out - 8]) {
    p.set(cx + Math.cos(a0 + da) * far, 0, cz + Math.sin(a0 + da) * far); p.y = ctx!.floor(p.x, p.z) + CCTV.high;
    let clear = true; for (let i = 0; clear && i <= 16; i++) clear = !ctx!.solid(q.lerpVectors(p, mid, i / 16));
    if (clear) return p;
  }
  return p.set(cx, ctx!.floor(cx, cz) + CCTV.high, cz + CCTV.out);
}

function startCctv() {
  stopCctv(); take++; clearAll(); DRONE.orbit = false; DRONE.slow = false; FX.slow = 0; FX.shake = 0; tracked = undefined; clearTimeout(labelTimer); label?.classList.remove("on");
  const keep = { pos: pos.clone(), yaw: wantYaw, pitch: wantPitch, fov: wantFov };
  pos.copy(mount()); vel.set(0, 0, 0); const base = Math.atan2(ARENA.centre.z - pos.z, ARENA.centre.x - pos.x); yaw = wantYaw = base; pitch = wantPitch = CCTV.pitch; fov = wantFov = CCTV.fov;
  cctv = { t: 0, base, came: false, scared: false, screamed: false, lost: false, next: 0, blip: 0, second: -1, keep };
  WARP.cctv.value = 1; WARP.cctvGlitch.value = 0; WARP.cctvLost.value = 0; stamp!.textContent = "2026-12-31 02:00:00";
  osd!.className = "on"; document.body.classList.add("cctv"); CAPTURE.overlay = lettering; cctvSound("on");
}
/** Puts back all the security camera changed: the picture, the lettering, the sound, and the drone and its lens. */
function stopCctv() {
  if (!cctv || !ctx) return; const { keep } = cctv; cctv = undefined; take++;
  WARP.cctv.value = WARP.cctvGlitch.value = WARP.cctvLost.value = 0; osd!.className = ""; document.body.classList.remove("cctv"); CAPTURE.overlay = undefined; cctvSound("off"); FX.shake = 0; SIGNAL.glitch = 0;
  pos.copy(keep.pos); vel.set(0, 0, 0); yaw = wantYaw = keep.yaw; pitch = wantPitch = keep.pitch; fov = wantFov = keep.fov; place();
}
/** The camera where the drone is. */
function place() {
  const cam = ctx!.camera, e = Math.cos(pitch); cam.position.copy(pos); cam.lookAt(pos.x + Math.cos(yaw) * e, pos.y + Math.sin(pitch), pos.z + Math.sin(yaw) * e);
  if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
}
/** The shake of the camera (FX.shake), falling off. */
function shake(cam: THREE.PerspectiveCamera, dt: number) {
  if (FX.shake <= 0.001) return; const k = FX.shake * FX.shake, t = performance.now() / 1000, n = (a: number, b: number) => Math.sin(t * a) * Math.sin(t * b + 1.7); cam.updateMatrix(); cam.position.addScaledVector(tmp.setFromMatrixColumn(cam.matrix, 0), n(53, 17) * 0.05 * k).y += n(47, 23) * 0.04 * k; cam.rotateX(n(41, 13) * 0.025 * k); cam.rotateY(n(37, 19) * 0.025 * k); cam.rotateZ(n(29, 11) * 0.035 * k); FX.shake = Math.max(0, FX.shake - dt * 1.4);
}

/** The CCTV shot, a frame of it: its clock runs on the game's, so a take (F9) has it in step. */
function cctvFrame(dt: number) {
  const s = cctv!, cam = ctx!.camera; s.t += dt; s.blip -= dt;
  if (s.t < CCTV.closeAt) yaw = s.base + CCTV.sweep * Math.max(-1, Math.min(1, Math.sin(s.t / CCTV.period * Math.PI * 2) * (1 + CCTV.wait)));
  else if (!s.scared) {
    let near: THREE.Vector3 | undefined, d = Infinity; for (const g of G().NEON_GHOSTS?.list() ?? []) { const p = g.group.position as THREE.Vector3, far = p.distanceTo(pos); if (g.dying < 0 && far < d) { d = far; near = p; } }
    if (near) { const k = 1 - Math.exp(-dt * CCTV.turn), aim = Math.atan2(near.z - pos.z, near.x - pos.x) - yaw; yaw += Math.atan2(Math.sin(aim), Math.cos(aim)) * k; pitch += (Math.max(-0.7, Math.min(-0.15, Math.atan2(near.y + 1 - pos.y, Math.hypot(near.x - pos.x, near.z - pos.z)))) - pitch) * k; }
  }
  if (!s.came && s.t >= CCTV.ghostsAt) {
    s.came = true; s.blip = CCTV.blip; s.next = s.t + between(CCTV.jump);
    const c = Math.cos(s.base), sn = Math.sin(s.base); for (let i = 0; i < CCTV.ghosts; i++) { const ahead = 20 + (i % 2) * 5, side = (i - (CCTV.ghosts - 1) / 2) * 6; G().NEON_GHOSTS?.spawn(pos.x + c * ahead - sn * side, pos.z + sn * ahead + c * side); }
  }
  if (s.came && !s.scared && s.t >= s.next) {
    s.next = s.t + between(s.t < CCTV.closeAt ? CCTV.jump : CCTV.closeJump);
    // One of them jumps; one that is casting cannot, so another is asked.
    const n = G().NEON_GHOSTS?.list().length ?? 0, from = Math.floor(Math.random() * n); for (let i = 0; i < n; i++) if (G().NEON_GHOSTS.dash((from + i) % n)) { s.blip = CCTV.blip; break; }
  }
  if (s.scared && !s.screamed) { s.screamed = true; G().NEON_FLYERS?.scream(); }
  if (!s.scared && s.t >= CCTV.scareAt) {
    s.scared = true; const e = Math.cos(pitch) * CCTV.scareFar; G().NEON_FLYERS?.spawn(pos.x + Math.cos(yaw) * e, pos.y + Math.sin(pitch) * CCTV.scareFar, pos.z + Math.sin(yaw) * e);
  }
  const gone = Math.max(0, Math.min(1, (s.t - CCTV.scareAt) / CCTV.destroy));
  if (!s.lost && s.t >= CCTV.scareAt + CCTV.destroy) { s.lost = true; FX.shake = 0; SIGNAL.glitch = 0; clearAll(); WARP.cctvLost.value = 1; osd!.className = "on lost"; cctvSound("lost"); }
  WARP.cctvGlitch.value = s.lost ? 0 : s.scared ? 0.4 + 0.6 * gone : s.blip > 0 ? CCTV.blipStrength : 0;
  place();
  if (s.scared && !s.lost) { const knock = CCTV.knock * (0.3 + 0.7 * gone); FX.shake = Math.max(FX.shake, 0.9); cam.rotateX((Math.random() - 0.5) * knock); cam.rotateY((Math.random() - 0.5) * knock); cam.rotateZ((Math.random() - 0.5) * knock * 2.5 + gone * 0.12); shake(cam, dt); }
  const second = Math.floor(s.t); if (second !== s.second) { s.second = second; stamp!.textContent = `2026-12-31 02:${String(Math.floor(second / 60) % 60).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`; }
}

/** The shots, on the number keys while the director is on. */
export function droneKey(code: string): boolean {
  if (!DRONE.on || !ctx) return false;
  if (code === "Digit8") { startCctv(); return true; }
  if (/^Digit[0-7]$/.test(code)) stopCctv();
  const cam = ctx.camera, d = cam.getWorldDirection(new THREE.Vector3()), h = Math.hypot(d.x, d.z) || 1, fx = d.x / h, fz = d.z / h;
  switch (code) {
    case "Digit1": { // Flyover: three come in ahead, then each dives across the camera's place in turn.
      say("SHOT · FLYOVER");
      for (let i = 0; i < 3; i++) later(i * 350, () => { const a = (i - 1) * 0.5, x = cam.position.x + (fx * Math.cos(a) - fz * Math.sin(a)) * 32, z = cam.position.z + (fz * Math.cos(a) + fx * Math.sin(a)) * 32; G().NEON_FLYERS?.spawn(x, ctx!.floor(x, z) + 12, z); });
      for (let i = 0; i < 3; i++) later(2200 + i * 900, () => G().NEON_FLYERS?.dive());
      return true;
    }
    case "Digit2": { // Arrival: a wave comes up before the camera, one after another, in an arc.
      say("SHOT · ARRIVAL"); const c = ahead(18), sx = -fz, sz = fx;
      const wave: [string, number, number, number][] = [["ghost", -6, 2, 0], ["ghost", 6, 1, 300], ["brute", -3, -2, 700], ["brute", 4, -3, 1000], ["ghost", -9, 5, 1300], ["ghost", 9, 4, 1500], ["tank", 0, 7, 2000]];
      for (const [kind, side, back, ms] of wave) later(ms, () => { const x = c.x + sx * side + fx * back, z = c.z + sz * side + fz * back; kind === "ghost" ? G().NEON_GHOSTS?.spawn(x, z) : kind === "brute" ? G().NEON_BRUTES?.spawn(x, z) : G().NEON_TANKS?.spawn?.(x, z); });
      return true;
    }
    case "Digit3": { // Jump scare: a flyer bursts into being just before the lens, at its height, and screams straight into it.
      say("SHOT · JUMP SCARE"); const x = cam.position.x + fx * 5, z = cam.position.z + fz * 5; G().NEON_FLYERS?.spawn(x, cam.position.y + d.y * 5, z);
      FX.shake = Math.max(FX.shake, 0.55); later(250, () => G().NEON_FLYERS?.scream()); later(450, () => { FX.shake = Math.max(FX.shake, 0.8); });
      return true;
    }
    case "Digit4": { // Orbit: round the spot ahead, at the height the camera is now.
      DRONE.orbit = !DRONE.orbit;
      if (DRONE.orbit) { centre.copy(ahead(18)); centre.y = ctx.floor(centre.x, centre.z) + 1.5; orbitR = Math.max(4, Math.hypot(pos.x - centre.x, pos.z - centre.z)); orbitA = Math.atan2(pos.z - centre.z, pos.x - centre.x); orbitH = pos.y - centre.y; vel.set(0, 0, 0); }
      say(DRONE.orbit ? "ORBIT ON · WASD or mouse to stop" : "ORBIT OFF"); return true;
    }
    case "Digit6": case "Digit7": { // Giant flyover: from behind the camera, low over the street ahead, and on down it; the camera tracks it once it is in front.
      const lane = G().NEON_FLYERS?.lane(cam.position, Math.atan2(fz, fx), DRONE.giantBehind, DRONE.giantAhead, DRONE.giant, code === "Digit7"); if (!lane) return true;
      say(lane.over ? (code === "Digit7" ? "SHOT · GIANT OVER THE ROOFS" : "SHOT · GIANT FLYOVER (over the roofs: no street wide enough this way)") : `SHOT · GIANT FLYOVER (between the buildings, ${(lane.big * 8).toFixed(0)} m wings)`, 2600);
      tracked = G().NEON_FLYERS?.pass(lane.from, lane.to, DRONE.giantTime * (lane.big < DRONE.giant ? 0.8 : 1), lane.big); DRONE.orbit = false; return true;
    }
    case "Digit5": DRONE.slow = !DRONE.slow; say(DRONE.slow ? "SLOW MOTION ON" : "SLOW MOTION OFF"); if (!DRONE.slow) FX.slow = 0; return true;
    case "Digit0": say("CLEARED"); clearAll(); return true;
    case "BracketLeft": DRONE.speed = Math.max(0.5, DRONE.speed / 1.5); say(`SPEED ${DRONE.speed.toFixed(1)} m/s`); return true;
    case "BracketRight": DRONE.speed = Math.min(60, DRONE.speed * 1.5); say(`SPEED ${DRONE.speed.toFixed(1)} m/s`); return true;
  }
  return false;
}

/** Each frame while on, in place of the player's walk: flies, turns and zooms, all eased, and puts the camera there. */
export function droneFrame(dt: number, down: Set<string>) {
  if (!ctx || !DRONE.on) return; if (cctv) { cctvFrame(dt); return; } const cam = ctx.camera, key = (c: string) => (down.has(c) ? 1 : 0);
  const f = key("KeyW") - key("KeyS"), s = key("KeyD") - key("KeyA"), u = key("KeyE") - key("KeyQ"), fast = down.has("ShiftLeft") || down.has("ShiftRight") ? 3 : 1;
  if (DRONE.orbit && (f || s)) { DRONE.orbit = false; say("ORBIT OFF"); }
  // The giant flyover: once it is ahead of the camera, the camera turns after it; and the ground shakes as it comes over.
  if (tracked && (!tracked.busy || tracked.state !== "pass")) tracked = undefined;
  if (tracked) {
    const at = tracked.at as THREE.Vector3, dx = at.x - pos.x, dy = at.y - pos.y, dz = at.z - pos.z, far = Math.hypot(dx, dy, dz);
    rumble = Math.max(0, 1 - far / 35) * 0.06; /* a gentle rumble: the camera is moved, not turned, so that nothing smears */
    if (dx * Math.cos(yaw) + dz * Math.sin(yaw) > 0) { const aim = Math.atan2(dz, dx); wantYaw = yaw + Math.atan2(Math.sin(aim - yaw), Math.cos(aim - yaw)); wantPitch = Math.max(-0.2, Math.atan2(dy, Math.hypot(dx, dz))); }
  }
  if (DRONE.orbit) {
    orbitA += DRONE.orbitSpeed * dt; orbitH += u * DRONE.speed * 0.5 * dt;
    const to = tmp.set(centre.x + Math.cos(orbitA) * orbitR, centre.y + orbitH, centre.z + Math.sin(orbitA) * orbitR); pos.lerp(to, 1 - Math.exp(-dt * 3));
    const dx = centre.x - pos.x, dy = centre.y - pos.y, dz = centre.z - pos.z; wantYaw = Math.atan2(dz, dx); wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
    // The shortest way round to the heading it wants.
    yaw += Math.atan2(Math.sin(wantYaw - yaw), Math.cos(wantYaw - yaw)) * (1 - Math.exp(-dt * 4)); wantYaw = yaw + Math.atan2(Math.sin(wantYaw - yaw), Math.cos(wantYaw - yaw));
  } else {
    const c = Math.cos(yaw), sn = Math.sin(yaw), v = DRONE.speed * fast, n = Math.max(1, Math.hypot(f, s));
    tmp.set((c * f - sn * s) / n * v, u * v * 0.6, (sn * f + c * s) / n * v); vel.lerp(tmp, 1 - Math.exp(-dt * DRONE.ease)); pos.addScaledVector(vel, dt);
    const g = ctx.floor(pos.x, pos.z) + 0.4; if (pos.y < g) { pos.y = g; vel.y = Math.max(0, vel.y); }
  }
  const k = 1 - Math.exp(-dt * DRONE.turnEase * (tracked ? 0.55 : 1)); yaw += (wantYaw - yaw) * k; pitch += (wantPitch - pitch) * k; fov += (wantFov - fov) * (1 - Math.exp(-dt * 4));
  cam.position.copy(pos); const e = Math.cos(pitch); cam.lookAt(pos.x + Math.cos(yaw) * e, pos.y + Math.sin(pitch), pos.z + Math.sin(yaw) * e);
  shake(cam, dt);
  if (rumble > 0.001) { const t = performance.now() / 1000; cam.position.y += Math.sin(t * 37) * Math.sin(t * 11 + 1.3) * rumble; cam.position.x += Math.sin(t * 29 + 0.7) * rumble * 0.5; }
  rumble = 0;
  if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
  if (DRONE.slow) FX.slow = DRONE.slowDepth;
}

/* For testing and for framing stills: put the drone at a place and heading at once (yaw and pitch in radians, fov in degrees). */
(globalThis as any).NEON_DRONE = {
  look: droneLook, get pose() { return { x: pos.x, y: pos.y, z: pos.z, yaw, pitch, fov }; },
  set(x: number, y: number, z: number, yaw_: number, pitch_: number, fov_ = fov) { stopCctv(); pos.set(x, y, z); vel.set(0, 0, 0); yaw = wantYaw = yaw_; pitch = wantPitch = pitch_; fov = wantFov = fov_; DRONE.orbit = false; },
};
