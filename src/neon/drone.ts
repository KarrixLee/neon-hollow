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
import { GRAB } from "./ghosts.ts";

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
/** Things a shot has to do later, on the game’s clock (a take (F9) runs it slower than real time, and they must come when the picture does). */
const timers: { at: number; take: number; f: () => void }[] = []; let shotClock = 0;
const later = (ms: number, f: () => void) => { timers.push({ at: shotClock + ms / 1000, take, f }); };
function runTimers(dt: number) { shotClock += dt; for (let i = timers.length - 1; i >= 0; i--) { const t = timers[i]; if (t.take !== take || !DRONE.on) timers.splice(i, 1); else if (t.at <= shotClock) { timers.splice(i, 1); t.f(); } } }
const clearAll = () => { for (const n of ["NEON_GHOSTS", "NEON_BRUTES", "NEON_FLYERS", "NEON_TANKS"]) G()[n]?.clear?.(); };

/** The CCTV shot's timings (seconds from its start) and strengths. */
export const CCTV = {
  /** The camera: metres above the ground and out from the middle of the crossing, how far down it looks (radians), its field of view (degrees). */ high: 8.7, out: 29, pitch: -0.35, fov: 95,
  /** The pan: how far either way (radians), seconds there and back, and how much of a wait at each end. */ sweep: 0.35, period: 10, wait: 0.12,
  /** When the ghosts come, how many, and seconds between their jumps (least, most). */ ghostsAt: 3, ghosts: 3, jump: [0.6, 1.2],
  /** When it grows worse: the pan stops, turns to the nearest ghost (share a second), and they jump faster. */ closeAt: 9, turn: 0.9, closeJump: [0.25, 0.55],
  /** A jump's glitch: seconds, and how strong. */ blip: 0.12, blipStrength: 0.65,
  /** The end: when a ghost comes up before the camera (it sees its body), how long it takes, how long it only stands there, how long its hands take to turn the camera up to its face, and how long till the camera is gone; how hard the grab jerks the camera and how much it trembles while held (radians). */ scareAt: 11, lunge: 0.25, stare: 0.6, adjust: 0.45, destroy: 2.1, jerk: 0.14, tremble: 0.01, /** The lens as the hands turn it to the face (degrees): closer in. */ faceFov: 46, /** At the very end it comes into the lens (s), and while it stares the feed now and then sticks (pictures a second then). */ rush: 0.3, stuck: 3,
  /** Pictures a second the camera sends (an old one sends few): the game draws only so many while it is on. */ fps: 18,
  /** NO SIGNAL: how long Play all stays on it (pressed by itself it holds until another shot). */ lostFor: 3,
};
/** The CCTV shot while it runs: its clock, what has happened, and the drone as it was before. */
const face = new THREE.Vector3();
/** How the camera swings on its mount when it is grabbed: how stiff, how damped. */
export const SPRING = { stiff: 140, damp: 8 };
/** Knocks the camera: so fast down (or up), sideways and round (radians a second), the way of each by chance. */
function kick(s: { swing: number[] }, down: number, side: number, round: number) { const r = () => (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.3); s.swing[3] += down; s.swing[4] += side * r(); s.swing[5] += round * r(); }
let cctv: { t: number; base: number; came: boolean; scared: boolean; screamed: boolean; lost: boolean; jolt: number; rushed?: boolean; swing: number[]; yaw0: number; pitch0: number; next: number; blip: number; second: number; keep: { pos: THREE.Vector3; yaw: number; pitch: number; fov: number } } | undefined;
const between = ([a, b]: number[]) => a + Math.random() * (b - a);

/** The camera's lettering, made once; hidden (and nothing of it animating) except while the shot runs. */
let osd: HTMLElement | undefined, stamp = "", board: HTMLCanvasElement | undefined, drawn = "";
/** A security camera's own letters, five dots by seven. */
const FONT: Record<string, string> = {
  0: "01110100011001110101110011000101110", 1: "00100011000010000100001000010001110", 2: "01110100010000100010001000100011111", 3: "11111000100010000010000011000101110", 4: "00010001100101010010111110001000010",
  5: "11111100001111000001000011000101110", 6: "00110010001000011110100011000101110", 7: "11111000010001000100010000100001000", 8: "01110100011000101110100011000101110", 9: "01110100011000101111000010001001100",
  A: "01110100011000111111100011000110001", B: "11110100011000111110100011000111110", C: "01110100011000010000100001000101110", E: "11111100001000011110100001000011111", G: "01110100011000010111100011000101111",
  H: "10001100011000111111100011000110001", I: "01110001000010000100001000010001110", L: "10000100001000010000100001000011111", M: "10001110111010110101100011000110001", N: "10001100011100110101100111000110001",
  O: "01110100011000110001100011000101110", R: "11110100011000111110101001001010001", S: "01111100001000001110000010000111110", U: "10001100011000110001100011000101110", Y: "10001100010101000100001000010000100",
  ":": "00000011000110000000011000110000000", "-": "00000000000000011111000000000000000",
};
/** Writes `text` at (x, y) on the camera's own small picture, each dot `k` of its pixels, white edged in black. */
function write(pen: CanvasRenderingContext2D, text: string, x: number, y: number, k = 1, colour = "#f4f6f2") {
  const dots = (fill: string, dx: number, dy: number) => { pen.fillStyle = fill; let cx = x; for (const ch of text) { const g = FONT[ch]; if (g) for (let i = 0; i < 35; i++) if (g[i] === "1") pen.fillRect(cx + (i % 5) * k + dx, y + Math.floor(i / 5) * k + dy, k, k); cx += 6 * k; } };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) dots("#000", dx, dy); dots(colour, 0, 0);
}
/** How wide text is in those pixels. */ const wide = (text: string, k = 1) => (text.length * 6 - 1) * k;
/** Draws the lettering onto the small picture when anything on it has changed (240 rows: the camera's own, shown pixel for pixel large). */
function letters() {
  if (!board || !cctv) return; const h = 240, w = Math.round(h * innerWidth / Math.max(1, innerHeight)), blink = cctv.t % 1 < 0.5, key = `${w} ${stamp} ${blink} ${cctv.lost}`; if (key === drawn) return; drawn = key;
  if (board.width !== w) { board.width = w; board.height = h; } const pen = board.getContext("2d")!; pen.clearRect(0, 0, w, h); const m = 10;
  write(pen, "SHIBUYA SCRAMBLE", w - m - wide("SHIBUYA SCRAMBLE"), m);
  if (cctv.lost) { write(pen, "CAM 03", m, m); const t = "NO SIGNAL", tw = wide(t, 2); pen.fillStyle = "rgba(10, 24, 80, 0.9)"; pen.fillRect((w - tw) / 2 - 10, h / 2 - 15, tw + 20, 30); write(pen, t, Math.round((w - tw) / 2), h / 2 - 7, 2); return; }
  write(pen, "REC", m + 10, m); if (blink) { pen.fillStyle = "#000"; pen.fillRect(m - 1, m, 8, 7); pen.fillStyle = "#ff2b2b"; pen.fillRect(m, m + 1, 6, 5); }
  write(pen, "CAM 03", m, m + 11); write(pen, stamp, m, h - m - 7);
}
function overlay() {
  if (osd) return; osd = Object.assign(document.createElement("div"), { id: "cctv" });
  board = document.createElement("canvas"); osd.append(board); document.body.append(osd);
}
/** The same lettering drawn into a take (F9), which has nothing of the HTML. */
function lettering(pen: OffscreenCanvasRenderingContext2D, w: number, h: number) {
  if (!cctv || !board) return; letters(); pen.save(); pen.imageSmoothingEnabled = false; pen.drawImage(board, 0, 0, w, h); pen.restore();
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
  cctv = { t: 0, base, came: false, scared: false, screamed: false, lost: false, jolt: 0, swing: [0, 0, 0, 0, 0, 0], yaw0: 0, pitch0: 0, next: 0, blip: 0, second: -1, keep };
  WARP.cctv.value = 1; WARP.cctvGlitch.value = 0; WARP.cctvLost.value = 0; stamp = "2026-12-31 02:00:00"; drawn = "";
  osd!.className = "on"; document.body.classList.add("cctv"); CAPTURE.overlay = lettering; cctvSound("on");
}
/** Puts back all the security camera changed: the picture, the lettering, the sound, and the drone and its lens. */
function stopCctv() {
  if (!cctv || !ctx) return; const { keep } = cctv; cctv = undefined; take++;
  G().NEON_GHOSTS?.release(); WARP.cctv.value = WARP.cctvGlitch.value = WARP.cctvLost.value = 0; osd!.className = ""; document.body.classList.remove("cctv"); CAPTURE.overlay = undefined; cctvSound("off"); FX.shake = 0; SIGNAL.glitch = 0;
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
  if (!s.scared && s.t >= CCTV.scareAt) { s.scared = true; s.yaw0 = yaw; s.pitch0 = pitch; for (const g of G().NEON_GHOSTS?.list() ?? []) if (!g.grab) g.group.visible = false; }
  const after = s.t - CCTV.scareAt, come = Math.min(1, after / CCTV.lunge), took = after - CCTV.lunge - CCTV.stare, turned = Math.max(0, Math.min(1, took / CCTV.adjust)), up = turned * turned * (3 - 2 * turned);
  // Its hands take hold of the camera: a scream, and a jerk that dies away into a trembling.
  if (s.scared && !s.screamed && took >= 0) { s.screamed = true; s.jolt = 1; G().NEON_FLYERS?.scream(); kick(s, -2.4, 1.3, 2.6); }
  // Where its head is: before the lens and a little above it, rising into place from below; and the camera, turned by its hands up to the face.
  const rushed = Math.max(0, Math.min(1, (after - (CCTV.destroy - CCTV.rush)) / CCTV.rush));
  if (rushed > 0 && !s.rushed) { s.rushed = true; s.jolt = 1; G().NEON_FLYERS?.scream(); kick(s, 2.6, 1.4, 3.2); }
  // While it stares the feed sticks now and then, a picture held too long.
  fpsNow = s.scared && took > CCTV.adjust && rushed === 0 && Math.sin(s.t * 23.7) * Math.sin(s.t * 9.1) > 0.45 ? CCTV.stuck : CCTV.fps;
  if (s.scared) { const e = 1 - (1 - come) ** 3, far = GRAB.near + (1 - e) * 0.9 - (GRAB.near - 0.07) * rushed * rushed; face.set(pos.x + Math.cos(s.yaw0) * far, pos.y + GRAB.up - (1 - e) * 1.4, pos.z + Math.sin(s.yaw0) * far); yaw = s.yaw0; pitch = s.pitch0 + (Math.atan2(face.y - pos.y, far) + 0.04 - s.pitch0) * up; fov = CCTV.fov + (CCTV.faceFov - CCTV.fov) * up; }
  const gone = Math.max(0, Math.min(1, (s.t - CCTV.scareAt) / CCTV.destroy));
  if (!s.lost && s.t >= CCTV.scareAt + CCTV.destroy) { s.lost = true; FX.shake = 0; SIGNAL.glitch = 0; G().NEON_GHOSTS?.release(); clearAll(); WARP.cctvLost.value = 1; osd!.className = "on lost"; cctvSound("lost"); }
  // While it holds on the picture stays clear enough to see its face; near the end it breaks up.
  WARP.cctvGlitch.value = s.lost ? 0 : s.scared ? Math.max(0.12 * s.jolt, Math.max(0, gone - 0.65) / 0.35) : s.blip > 0 ? CCTV.blipStrength : 0;
  place();
  if (s.scared && !s.lost) {
    G().NEON_GHOSTS?.grab(pos, face, 0.25 + 0.75 * s.jolt, took >= 0 ? Math.min(1, took / 0.12) : 0, up);
    // The camera on its mount: the grab yanks it, it swings back on a spring past where it was and settles; held, it trembles smoothly.
    s.jolt *= Math.exp(-dt * 6); const w = s.swing, h = Math.min(dt, 1 / 30); for (let i = 0; i < 3; i++) { w[i + 3] += (-SPRING.stiff * w[i] - SPRING.damp * w[i + 3]) * h; w[i] += w[i + 3] * h; }
    const held = took >= 0 ? 1 : 0.3, t = s.t, sh = (a: number, b: number) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.3) * 0.4;
    cam.rotateX(w[0] + sh(41, 67) * CCTV.tremble * held); cam.rotateY(w[1] + sh(37, 59) * CCTV.tremble * held); cam.rotateZ(w[2] + sh(29, 53) * CCTV.tremble * 1.5 * held + up * 0.09);
  }
  letters(); const second = Math.floor(s.t); if (second !== s.second) { s.second = second; stamp = `2026-12-31 02:${String(Math.floor(second / 60) % 60).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`; }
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
    case "Digit0": /* Back to a calm street: no enemies, and no slow motion, orbit or shake left over from a shot. */ say("CLEARED"); clearAll(); DRONE.slow = false; FX.slow = 0; DRONE.orbit = false; FX.shake = 0; tracked = undefined; return true;
    case "BracketLeft": DRONE.speed = Math.max(0.5, DRONE.speed / 1.5); say(`SPEED ${DRONE.speed.toFixed(1)} m/s`); return true;
    case "BracketRight": DRONE.speed = Math.min(60, DRONE.speed * 1.5); say(`SPEED ${DRONE.speed.toFixed(1)} m/s`); return true;
  }
  return false;
}

/** Each frame while on, in place of the player's walk: flies, turns and zooms, all eased, and puts the camera there. */
export function droneFrame(dt: number, down: Set<string>) {
  if (!ctx || !DRONE.on) return; runTimers(dt); if (cctv) { cctvFrame(dt); return; } const cam = ctx.camera, key = (c: string) => (down.has(c) ? 1 : 0);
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

/** While the security camera runs, how much time a picture drawn now stands for, or -1 not to draw this time (it sends CCTV.fps a second). */
let owed = 0, fpsNow = 0;
export function cctvPicture(dt: number): number { if (!cctv || CCTV.fps <= 0) { owed = 0; return dt; } owed += dt; if (owed < 1 / (fpsNow || CCTV.fps)) return -1; const t = owed; owed = 0; return t; }
