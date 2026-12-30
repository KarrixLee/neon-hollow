// Sound: recordings (web/neon/sound, listed in its MANIFEST.md) for the blows, the big enemies, the rain and the music;
// the lightning's crack and the thunder after it, and much else, are made here with Web Audio, which also stands in for a
// recording that did not load. Nothing plays until the player has clicked: a browser wants that.
//   effects, music, ambience (each with its volume) → 0.8 → compressor → soft ceiling → master volume → out
import { FX, HURT, TARGETS } from "./fx.ts";

/** `out` is the effects' bus: what is made here goes into it. */
let ctx: AudioContext | undefined, out: GainNode | undefined, noise: AudioBuffer | undefined;
let musicBus: GainNode | undefined, airBus: GainNode | undefined, master: GainNode | undefined;
const samples = new Map<string, Promise<AudioBuffer | undefined>>(), loaded = new Map<string, AudioBuffer>(), files = new Map<string, Promise<ArrayBuffer | undefined>>();

/** The volumes, 0 to 1. The settings page hands over its own (it is not imported here: it would pull the whole game in
 *  before this file, and the files are not made to be read in that order). */
let SETTINGS = { master: 1, music: 1, effects: 1, ambience: 1 };
export function useVolumes(v: typeof SETTINGS) { SETTINGS = v; }
/** Puts them on the buses. */
function volumes(c: AudioContext) {
  for (const [bus, v] of [[master, SETTINGS.master], [out, SETTINGS.effects], [musicBus, SETTINGS.music], [airBus, SETTINGS.ambience]] as const) bus?.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), c.currentTime, 0.05);
}

function audio(): AudioContext | undefined {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return undefined; }
    const mixed = ctx.createGain(); mixed.gain.value = 0.8;
    const squash = ctx.createDynamicsCompressor(); squash.threshold.value = -14; squash.ratio.value = 6;
    // Many blows at once still go over full scale after the compressor: what would is bent under it. (Halved into the curve, which reaches twice full scale.)
    const half = ctx.createGain(), ceiling = ctx.createWaveShaper(); half.gain.value = 0.5;
    ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = (i / 1024 - 1) * 2, a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); });
    master = ctx.createGain(); mixed.connect(squash).connect(half).connect(ceiling).connect(master).connect(ctx.destination);
    out = ctx.createGain(); musicBus = ctx.createGain(); airBus = ctx.createGain(); for (const bus of [out, musicBus, airBus]) bus.connect(mixed);
    master.gain.value = SETTINGS.master; out.gain.value = SETTINGS.effects; musicBus.gain.value = SETTINGS.music; airBus.gain.value = SETTINGS.ambience;
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); let brown = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; brown = (brown + 0.02 * w) / 1.02; d[i] = i % 2 ? w : brown * 3.5; }
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
/** The shared context and the effects' bus, for those who make their own sounds (the enemies). */
export function mixer(): { ctx: AudioContext; sfx: AudioNode } | undefined { const c = audio(); return c && out ? { ctx: c, sfx: out } : undefined; }
/** The file's bytes, asked for once. */
function bytes(name: string) {
  if (!files.has(name)) files.set(name, fetch(new URL(`sound/${name}.ogg`, location.href)).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${name}.ogg`))).catch(e => { console.warn("no sound file:", e); return undefined; }));
  return files.get(name)!;
}
function sample(name: string) {
  if (!samples.has(name)) samples.set(name, bytes(name).then(b => b && audio()!.decodeAudioData(b)).then(b => { if (b) loaded.set(name, b); return b; }).catch(e => { console.warn("no sound:", name, e); return undefined; }));
  return samples.get(name)!;
}
/** Quieter the farther it is, in metres. */ const far = (d: number) => 1 / (1 + d / 12);

const last = new Map<string, number>(), playing = new Map<string, AudioBufferSourceNode>();
/** Plays a recording once, its pitch a little different each time. `solo`: the one of this name still sounding stops.
 *  False if it is not (or not yet) loaded: the caller then makes the sound itself. */
export function play(name: string, { gain = 1, pan = 0, delay = 0, solo = false, rate = 0.92 + Math.random() * 0.16 } = {}): boolean {
  const c = audio(); if (!c || !out) return false;
  const b = loaded.get(name); if (!b) { void sample(name); return false; }
  const at = c.currentTime + delay; if (at - (last.get(name) ?? -9) < 0.045) return true; last.set(name, at);
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain;
  if (pan) { const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); s.connect(g).connect(p).connect(out); } else s.connect(g).connect(out);
  if (solo) { try { playing.get(name)?.stop(at); } catch { /* already over */ } }
  playing.set(name, s); s.start(at); return true;
}

/** The crack of the bolt, and the roll of thunder a moment after: louder and sooner the nearer it struck. */
export function zap(distance: number, power = 0) {
  const c = audio(); if (!c || !out || !noise) return; const t = c.currentTime;
  // The crack: noise through a band that falls, sharp at the start.
  const crack = c.createBufferSource(); crack.buffer = noise; const band = c.createBiquadFilter(); band.type = "bandpass"; band.Q.value = 0.8; band.frequency.setValueAtTime(5200, t); band.frequency.exponentialRampToValueAtTime(900, t + 0.25);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.2 + power * 0.8, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
  crack.connect(band).connect(g).connect(out); crack.start(t, Math.random()); crack.stop(t + 0.35);
  // The buzz of the arc: a saw that falls, through a clipper.
  const buzz = c.createOscillator(); buzz.type = "sawtooth"; buzz.frequency.setValueAtTime(140, t); buzz.frequency.exponentialRampToValueAtTime(45, t + 0.22);
  const clip = c.createWaveShaper(); clip.curve = Float32Array.from({ length: 256 }, (_, i) => Math.tanh((i / 128 - 1) * 6)); const bg = c.createGain(); bg.gain.setValueAtTime(0.35, t); bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  buzz.connect(clip).connect(bg).connect(out); buzz.start(t); buzz.stop(t + 0.25);
  // Thunder: low noise that rolls, as far behind as the strike was far.
  const roll = c.createBufferSource(); roll.buffer = noise; const low = c.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 260; const rg = c.createGain(), at = t + 0.05 + distance / 340;
  rg.gain.setValueAtTime(0.0001, at); rg.gain.exponentialRampToValueAtTime((0.9 * far(distance) + 0.2) * (1 + power), at + 0.06); rg.gain.exponentialRampToValueAtTime(0.0001, at + 1.8 + power * 1.2);
  roll.connect(low).connect(rg).connect(out); roll.start(at, Math.random()); roll.stop(at + 1.9);
}
/** A short crackle: what hums in metal that lightning went through. */
export function crackle(distance: number) {
  const c = audio(); if (!c || !out || !noise) return; const t = c.currentTime;
  for (let k = 0; k < 6; k++) {
    const s = c.createBufferSource(); s.buffer = noise; const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2500; const g = c.createGain(), at = t + Math.random() * 0.35;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.4 * far(distance), at + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    s.connect(hp).connect(g).connect(out); s.start(at, Math.random()); s.stop(at + 0.05);
  }
}
/** The hum of a spell that gathers: it rises in pitch and grows as the charge does, and stops when it is let go. */
let humming: { osc: OscillatorNode; buzz: OscillatorNode; gain: GainNode } | undefined;
export function hum(level: number) {
  if (level <= 0) { if (humming && ctx) { humming.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); const h = humming; setTimeout(() => { h.osc.stop(); h.buzz.stop(); }, 200); humming = undefined; } return; }
  const c = audio(); if (!c || !out) return;
  if (!humming) { const osc = c.createOscillator(), buzz = c.createOscillator(), gain = c.createGain(), band = c.createBiquadFilter(); osc.type = "sawtooth"; buzz.type = "square"; band.type = "bandpass"; band.Q.value = 2; band.frequency.value = 900; gain.gain.value = 0; osc.connect(band); buzz.connect(band); band.connect(gain).connect(out); osc.start(); buzz.start(); humming = { osc, buzz, gain }; }
  const t = c.currentTime; humming.osc.frequency.setTargetAtTime(110 + level * 260, t, 0.03); humming.buzz.frequency.setTargetAtTime(55 + level * 130 + Math.random() * 8, t, 0.02); humming.gain.gain.setTargetAtTime(0.05 + level * 0.18, t, 0.03);
}
/** The spell is full: a bright rising chime, `level` 1, or a soft tick at half. */
export function ready(level = 1) {
  const c = audio(); if (!c || !out) return; const t = c.currentTime;
  for (const [f0, f1, k] of level >= 1 ? [[880, 1760, 1], [1320, 2640, 0.5]] as const : [[660, 990, 0.5]] as const) {
    const o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * k * level, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45); o.connect(g).connect(out); o.start(t); o.stop(t + 0.5);
  }
}
/** A car goes up (`level`: less of it, under another recording). */
export async function boom(distance: number, level = 1) {
  const c = audio(); if (!c || !out) return; const [low, crunch] = await Promise.all([sample("explosion-low"), sample("explosion-crunch")]); const t = c.currentTime;
  for (const [b, v, rate] of [[low, 1.4, 0.8], [crunch, 1, 0.9]] as const) { if (!b) continue; const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; const g = c.createGain(); g.gain.value = level * v * (0.35 + far(distance)); s.connect(g).connect(out); s.start(t + distance / 340); }
}
/** A wall blows out, `big` 0.2 to 1.2, `distance` metres off. */
export function wallBlast(distance: number, big: number) {
  const ok = play("wall-blast", { gain: Math.min(1, 0.45 + 0.45 * big) * (0.3 + 0.7 * far(distance)), delay: Math.min(0.25, distance / 340) });
  void boom(distance + 22 - 14 * big, ok ? 0.5 : 1);
}
/** A lit board bursts. False: its recording is not there, and the glass must be made. */
export function boardShatter(distance: number, big: number): boolean {
  const ok = play("board-shatter", { gain: Math.min(1, 0.5 + 0.35 * big) * (0.3 + 0.7 * far(distance)), delay: Math.min(0.25, distance / 340) });
  void boom(distance + 12, ok ? 0.5 : 1); return ok;
}

// --- The air and the music ---
const AMBIENCE = [["rain-loop", 0.42], ["rain-awning-loop", 0.16], ["city-hum-loop", 0.3]] as const;
/** Every recording there is. */
const ALL = ["explosion-low", "explosion-crunch", ...AMBIENCE.map(a => a[0]), "ray-glide-loop", "music-calm", "music-combat", "hulk-step", "hulk-slam", "hulk-charge", "hulk-plate", "hulk-guard-break", "hulk-death",
  "ray-dive", "ray-bolt", "ray-scream", "ray-death", "blade-swing-light", "blade-swing-medium", "blade-swing-heavy", "blade-hit", "blade-clank", "board-shatter", "wall-blast"];
/** Starts loading what will be wanted, so the first explosion is not late. */
export function warm() { for (const n of ALL) if (ctx) void sample(n); else void bytes(n); }

const MUSIC = {
  /** Loudness of each track, under the effects. */ calm: { name: "music-calm", level: 0.24 }, combat: { name: "music-combat", level: 0.24 },
  /** Seconds one turn of a track is laid over the next. */ overlap: 2,
  /** An enemy this near (metres) means a fight; the Hulk or a Ray anywhere does too, and so does being hit. */ near: 16,
  /** Seconds without any of that before it is calm again. */ rest: 6,
};
type Track = { level: GainNode; turns: AudioBufferSourceNode[]; /** When the next turn begins; 0: not playing. */ next: number; on: boolean; offAt: number };
const tracks = new Map<string, Track>();
/** What the music and the air are doing, for tests. */
export const SOUND = { music: "" as "" | "calm" | "combat", quietFor: 99, air: 0 };
let glide: GainNode | undefined, gliding = false, ticking = 0, ticked = 0;

/** A loop that never ends, faded in. */
function loop(c: AudioContext, b: AudioBuffer, to: AudioNode, gain: number, fade: number) {
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(gain, c.currentTime + fade);
  s.connect(g).connect(to); s.start(); return g;
}
/** Fades a track in or out, and lays its next turn over the end of this one. */
function track(c: AudioContext, which: "calm" | "combat", on: boolean) {
  const { name, level } = MUSIC[which], b = loaded.get(name); if (!b || !musicBus) return;
  let t = tracks.get(which); if (!t) { t = { level: c.createGain(), turns: [], next: 0, on: false, offAt: 0 }; t.level.gain.value = 0; t.level.connect(musicBus); tracks.set(which, t); }
  const now = c.currentTime, fade = which === "combat" ? (on ? 1 : 3.5) : (on ? 4 : 1.5);
  if (on !== t.on) { t.on = on; t.level.gain.cancelScheduledValues(now); t.level.gain.setTargetAtTime(on ? level : 0, now, fade / 3); if (!on) t.offAt = now + fade * 2; }
  if (!on && t.next && now > t.offAt) { for (const s of t.turns) s.stop(); t.turns.length = 0; t.next = 0; }
  if (on && (!t.next || now > t.next - 1)) {
    const at = Math.max(now, t.next), s = c.createBufferSource(), g = c.createGain(), o = MUSIC.overlap; s.buffer = b;
    if (t.next) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + o); }
    g.gain.setValueAtTime(1, at + b.duration - o); g.gain.linearRampToValueAtTime(0, at + b.duration);
    s.connect(g).connect(t.level); s.start(at); t.turns.push(s); if (t.turns.length > 2) t.turns.shift(); t.next = at + b.duration - o;
  }
}
/** Four times a second: the volumes, the air, the music that suits, and the hum of a Ray's wings. */
function tick() {
  const c = ctx; if (!c || c.state !== "running") return;
  volumes(c);
  const now = performance.now() / 1000, dt = Math.min(1, now - ticked); ticked = now;
  for (let i = SOUND.air; i < AMBIENCE.length; i++) { const [name, gain] = AMBIENCE[i], b = loaded.get(name); if (!b) break; loop(c, b, airBus!, gain, 3); SOUND.air++; }
  const eye = FX.palm, game = globalThis as any, rays: any[] = (game.NEON_FLYERS?.list ?? []).filter((f: any) => f.state !== "dying");
  const fight = HURT.amount > 0.05 || rays.length > 0 || !!game.NEON_TANKS?.list().length || TARGETS.some(t => t.alive && t.at.distanceTo(eye) < MUSIC.near);
  SOUND.quietFor = fight ? 0 : SOUND.quietFor + dt; SOUND.music = SOUND.quietFor < MUSIC.rest ? "combat" : "calm";
  track(c, "calm", SOUND.music === "calm"); track(c, "combat", SOUND.music === "combat");
  // The wings: the nearest Ray's, louder the nearer it is.
  const wing = loaded.get("ray-glide-loop");
  if (wing && !gliding) { glide = loop(c, wing, out!, 0, 0.1); gliding = true; }
  const nearest = Math.min(Infinity, ...rays.map(f => f.at.distanceTo(eye)));
  glide?.gain.setTargetAtTime(rays.length ? 0.6 / (1 + nearest / 14) : 0, c.currentTime, 0.3);
}
/** The first click or key: the context may run, the recordings are decoded, and the air and the music begin. */
function begin() {
  const c = audio(); if (!c) return; warm();
  if (!ticking) { ticked = performance.now() / 1000; ticking = setInterval(tick, 250) as unknown as number; }
}
if (typeof addEventListener === "function" && typeof location !== "undefined") {
  warm();
  addEventListener("pointerdown", begin); addEventListener("keydown", begin);
  if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", () => { if (ctx) void (document.hidden ? ctx.suspend() : ctx.resume()); });
}

// --- Rain Spear ---
/** Noise through a filter whose pitch and loudness go from one value to another: what water in a hurry sounds like. */
function rush(at: number, long: number, type: BiquadFilterType, from: number, to: number, peak: number, attack = 0.01, q = 0.8) {
  if (!ctx || !out || !noise) return;
  const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + long);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + long);
  s.connect(f).connect(g).connect(out); s.start(at, Math.random()); s.stop(at + long + 0.02);
}
/** A drop's ring: a short sine that rises. */
function plink(at: number, pitch: number, peak: number) {
  if (!ctx || !out) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(pitch, at); o.frequency.exponentialRampToValueAtTime(pitch * 2.2, at + 0.07);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09); o.connect(g).connect(out); o.start(at); o.stop(at + 0.1);
}
/** Water drawn in while the spear gathers: a hiss that rises with the charge; 0 stops it. */
let hissing: { src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode } | undefined, dripped = 0;
export function spearHiss(level: number) {
  if (level <= 0) { if (hissing && ctx) { hissing.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04); hissing.src.stop(ctx.currentTime + 0.3); hissing = undefined; } return; }
  const c = audio(); if (!c || !out || !noise) return;
  if (!hissing) { const src = c.createBufferSource(); src.buffer = noise; src.loop = true; const band = c.createBiquadFilter(); band.type = "bandpass"; band.Q.value = 1.4; const gain = c.createGain(); gain.gain.value = 0; src.connect(band).connect(gain).connect(out); src.start(); hissing = { src, band, gain }; }
  const t = c.currentTime; hissing.band.frequency.setTargetAtTime(500 + level * 3200 + Math.sin(t * 19) * 180, t, 0.03); hissing.gain.gain.setTargetAtTime(0.08 + level * 0.32, t, 0.05);
  if (t > dripped) { dripped = t + 0.14 - level * 0.09 + Math.random() * 0.05; plink(t, 700 + Math.random() * 900 + level * 600, 0.03 + level * 0.05); }
}
/** The spear is full. */
export function spearReady() { const c = audio(); if (!c) return; const t = c.currentTime; plink(t, 900, 0.18); plink(t + 0.07, 1350, 0.14); plink(t + 0.14, 1800, 0.1); }
/** The throw: a sharp wet whoosh. */
export function spearThrow(power = 0) { const c = audio(); if (!c) return; const t = c.currentTime; rush(t, 0.35 + 0.15 * power, "bandpass", 3800, 450, 0.7 + 0.6 * power, 0.03, 1.2); rush(t, 0.12, "highpass", 2500, 5000, 0.35); thump(t, 120, 38, 0.3 + 0.5 * power, 0.28);
  // As it leaves the hand: a deep "thoom" and the crack of water torn apart.
  const go = t + 0.065; thump(go, 85, 24, 0.7 + 1.1 * power, 0.45 + 0.3 * power); thump(go, 160, 45, 0.35 + 0.45 * power, 0.16);
  rush(go, 0.09 + 0.05 * power, "highpass", 6500, 1800, 0.6 + 0.8 * power, 0.002); rush(go + 0.01, 0.5 + 0.4 * power, "lowpass", 900, 90, 0.5 + 0.7 * power, 0.008); }
/** The bow's string let go: a plucked note that drops, and the slap of it. */
export function bowTwang(power = 0) {
  const c = audio(); if (!c || !out) return; const t = c.currentTime;
  for (const [k, v] of [[1, 1], [2.02, 0.45], [3.07, 0.2]]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = "triangle"; o.frequency.setValueAtTime((150 + 70 * power) * k * 1.25, t); o.frequency.exponentialRampToValueAtTime((150 + 70 * power) * k, t + 0.05);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime((0.16 + 0.2 * power) * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 / k + 0.05); o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
  }
  rush(t, 0.05, "bandpass", 4200, 1800, 0.3 + 0.3 * power, 0.002, 1.5);
}
/** A low blow under the water's noise: a sine that falls. */
function thump(at: number, from: number, to: number, peak: number, long: number) {
  if (!ctx || !out) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + long);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + long); o.connect(g).connect(out); o.start(at); o.stop(at + long + 0.02);
}
/** A bar of iron struck: a few partials that are not in tune with one another. */
function clang(at: number, pitch: number, peak: number, long: number) {
  if (!ctx || !out) return;
  for (const [k, v] of [[1, 1], [1.83, 0.6], [2.71, 0.45], [4.12, 0.25]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "triangle"; o.frequency.setValueAtTime(pitch * k, at); o.frequency.exponentialRampToValueAtTime(pitch * k * 0.97, at + long);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * v), at + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, at + long * (1.1 - 0.15 * k)); o.connect(g).connect(out); o.start(at); o.stop(at + long + 0.02); }
}
/** Chains run out and lock: a rattle, and then iron meeting iron under a clap of thunder. `lock`: seconds till they close. */
export function chains(distance: number, power = 0, lock = 0.16) {
  const c = audio(); if (!c) return; const t = c.currentTime, k = 0.3 + far(distance);
  for (let i = 0; i < 9; i++) { const at = t + i / 9 * lock + Math.random() * 0.015; rush(at, 0.035, "bandpass", 2400 + Math.random() * 2600, 1800, 0.35 * k, 0.002, 4); clang(at, 500 + Math.random() * 500, 0.05 * k, 0.08); }
  const at = t + lock; clang(at, 196, (0.28 + 0.25 * power) * k, 0.9); clang(at + 0.035, 277, (0.2 + 0.15 * power) * k, 0.7); thump(at, 70, 22, (0.8 + 0.8 * power) * k, 0.7);
  rush(at, 0.16, "highpass", 7000, 1500, (0.7 + 0.5 * power) * k, 0.002); rush(at + 0.03, 1.1 + 0.8 * power, "lowpass", 700, 70, (0.7 + 0.7 * power) * k, 0.05);
}
/** The chains come apart into light: a ring of small iron, and a breath going up. */
export function chainsBreak(distance: number) {
  const c = audio(); if (!c) return; const t = c.currentTime, k = 0.3 + far(distance);
  for (let i = 0; i < 8; i++) clang(t + Math.random() * 0.22, 900 + Math.random() * 1500, 0.05 * k * Math.random() + 0.015, 0.22);
  rush(t, 0.6, "bandpass", 900, 4200, 0.4 * k, 0.08, 2); thump(t, 110, 35, 0.4 * k, 0.25);
  for (let i = 0; i < 6; i++) plink(t + 0.05 + Math.random() * 0.4, 1200 + Math.random() * 1600, 0.04 * k);
}

/** The twirled spear going round: a soft rush of wet air, one a turn, long seconds of it. */
export function whoosh(long = 0.4) { const c = audio(); if (!c) return; const t = c.currentTime; rush(t, long * 0.62, "bandpass", 450, 1500, 0.17, long * 0.3, 2.2); rush(t + long * 0.4, long * 0.55, "bandpass", 1500, 420, 0.12, 0.05, 2.2); }
/** It stops dead in the hand: a clap of the grip and a drop's ring. */
export function spearStop() { const c = audio(); if (!c) return; const t = c.currentTime; thump(t, 150, 60, 0.22, 0.12); rush(t, 0.07, "highpass", 3000, 5000, 0.2, 0.002); plink(t + 0.03, 1500, 0.07); }

/** A splash, `distance` metres off. */
export function splash(distance: number, power = 0) {
  const c = audio(); if (!c) return; const t = c.currentTime + Math.min(0.2, distance / 340), k = 0.35 + far(distance);
  thump(t, 90, 30, (0.4 + 0.8 * power) * k, 0.35 + 0.35 * power);
  rush(t, 0.5 + 0.5 * power, "lowpass", 2600, 300, (0.6 + 0.8 * power) * k); rush(t + 0.02, 0.7 + 0.4 * power, "highpass", 3500, 1800, (0.2 + 0.25 * power) * k, 0.06);
  for (let i = 0; i < 4 + Math.round(8 * power); i++) plink(t + 0.08 + Math.random() * (0.4 + 0.4 * power), 600 + Math.random() * 1400, 0.07 * k * Math.random());
}

// --- Spirit Blade ---
/** The blade through the air; the release (3) is bigger. */
export function swordSwish(index = 0) {
  const c = audio(); if (!c) return; const t = c.currentTime, big = index === 3, pitch = [1, 1.18, 0.86, 0.7][index] ?? 1;
  if (play(["blade-swing-light", "blade-swing-light", "blade-swing-medium", "blade-swing-heavy"][index] ?? "blade-swing-light", { gain: big ? 0.9 : 0.55 })) {
    // The release keeps its blow and its ring under the recording.
    if (big) { thump(t, 140, 30, 1.0, 0.55); clang(t, 1240, 0.08, 0.7); }
    return;
  }
  rush(t, big ? 0.3 : 0.11, "bandpass", 1600 * pitch, 7200 * pitch, big ? 1.1 : 0.9, 0.025, 2.4); rush(t + 0.015, big ? 0.6 : 0.09, "highpass", 6000, 2600, big ? 0.7 : 0.35, 0.006);
  if (big) { thump(t, 140, 30, 1.2, 0.55); rush(t + 0.02, 0.9, "lowpass", 1400, 100, 0.8, 0.01); clang(t, 1240, 0.12, 0.7); }
}
/** The blade goes into something: a heavy, wet blow. */
export function swordHit() { const c = audio(); if (!c) return; if (play("blade-hit", { gain: 0.95 })) thump(c.currentTime, 130, 48, 0.4, 0.16); else swordClank(); }
/** Steel meets steel (armour, a board's frame). */
export function swordClank() { const c = audio(); if (!c || play("blade-clank", { gain: 0.6 })) return; const t = c.currentTime; clang(t, 820 + Math.random() * 120, 0.2, 0.28); clang(t + 0.012, 2150, 0.08, 0.18); thump(t, 130, 48, 0.55, 0.16); rush(t, 0.06, "highpass", 6000, 3000, 0.5, 0.002); }
/** A pane cut, or coming apart. */
export function swordGlass(much = 1) {
  const c = audio(); if (!c) return; const t = c.currentTime; rush(t, 0.05 + 0.2 * much, "highpass", 7500, 3500, 0.25 + 0.5 * much, 0.002);
  for (let i = 0; i < Math.round(1 + 7 * much); i++) clang(t + Math.random() * 0.12 * much, 1800 + Math.random() * 3200, 0.02 + 0.04 * much, 0.12);
  if (much >= 1) thump(t, 90, 26, 0.9, 0.5);
}
/** The hum of the qi gathering: two tones that rise with the charge and beat against each other; 0 stops it. */
let blade: { a: OscillatorNode; b: OscillatorNode; gain: GainNode } | undefined;
export function swordHum(level: number) {
  if (level <= 0) { if (blade && ctx) { blade.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03); blade.a.stop(ctx.currentTime + 0.2); blade.b.stop(ctx.currentTime + 0.2); blade = undefined; } return; }
  const c = audio(); if (!c || !out) return;
  if (!blade) { const a = c.createOscillator(), b = c.createOscillator(), gain = c.createGain(), low = c.createBiquadFilter(); a.type = "sawtooth"; b.type = "triangle"; low.type = "lowpass"; low.frequency.value = 1800; gain.gain.value = 0; a.connect(low); b.connect(low); low.connect(gain).connect(out); a.start(); b.start(); blade = { a, b, gain }; }
  const t = c.currentTime; blade.a.frequency.setTargetAtTime(90 + level * 300, t, 0.04); blade.b.frequency.setTargetAtTime((90 + level * 300) * 1.5 + 3 + level * 9, t, 0.04); blade.gain.gain.setTargetAtTime(0.04 + level * 0.14, t, 0.04);
}
