// Sound: recordings (web/neon/sound, listed in its MANIFEST.md) for the blows, the big enemies, the rain and the music;
// the lightning's crack and the thunder after it, and much else, are made here with Web Audio, which also stands in for a
// recording that did not load. Nothing plays until the player has clicked: a browser wants that.
//   effects, music, ambience (each with its volume) → 0.8 → compressor → soft ceiling → master volume → out
// So that it does not get noisy: few copies of one sound at once and a dozen effects in all (VOICES), a moment between
// two starts of the same one, music and air dipped under the heavy blows (duck), and one sting at a time.
import { FX, HURT, TARGETS } from "./fx.ts";

/** `out` is the effects' bus: what is made here goes into it. */
let ctx: AudioContext | undefined, out: GainNode | undefined, noise: AudioBuffer | undefined;
let musicBus: GainNode | undefined, airBus: GainNode | undefined, master: GainNode | undefined;
/** What the loud blows dip: the music's loops (not its stings) and the air. */
let musicDuck: GainNode | undefined, airDuck: GainNode | undefined;
/** Slow motion (slowMotion()): the effects and the air go through this, muffled as the world slows; and how slow it is now. */
let slowMuffle: BiquadFilterNode | undefined, slowNow = 0;
/** The zone (zoneSound()): how deep in it, the music's own dip for it, and the bus the heartbeat goes on (past the muffle). */
let zoneNow = 0, musicZone: GainNode | undefined, heartBus: GainNode | undefined;
/** The music's own gentle dip for a near thunderclap. */
let stormDuck: GainNode | undefined;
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
    out = ctx.createGain(); musicBus = ctx.createGain(); airBus = ctx.createGain(); musicBus.connect(mixed);
    slowMuffle = ctx.createBiquadFilter(); slowMuffle.type = "lowpass"; slowMuffle.frequency.value = 20000; slowMuffle.Q.value = 0.9; out.connect(slowMuffle).connect(mixed);
    musicZone = ctx.createGain(); musicZone.connect(musicBus); heartBus = ctx.createGain(); heartBus.connect(mixed);
    stormDuck = ctx.createGain(); stormDuck.connect(musicZone); musicDuck = ctx.createGain(); musicDuck.connect(stormDuck); airDuck = ctx.createGain(); airBus.connect(airDuck).connect(slowMuffle);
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

// --- Voices ---
/** How many recordings of a kind may sound at once (the oldest gives way), by the start of their names; any other: 2. */
const KINDS: [RegExp, string, number][] = [
  [/^step-/, "step", 1], [/^land-/, "land", 1], [/^dash-/, "dash", 1], [/^ui-/, "ui", 2], [/^thunder-/, "thunder", 1], [/^card-throw/, "card", 2],
  [/swing|blade-wave/, "swing", 2], [/blade-hit|blade-clank|ghost-hit|brute-hit|hulk-plate|spear-impact/, "hit", 3], [/^glass-|board-shatter/, "glass", 2],
  [/^wall-blast/, "wall", 2], [/^explosion-/, "boom", 4],
];
export const VOICES = { /** Effects in all: past this the quietest (the farthest) is dropped. */ most: 12, /** Seconds before the same recording may start again. */ again: 0.08 };
type Voice = { name: string; kind: string; src: AudioBufferSourceNode; rate: number; level: GainNode; loud: number; at: number; ends: number };
const voices: Voice[] = [], last = new Map<string, number>();
/** The blows that dip the music and the air. */
const HEAVY = /^(wall-blast|hulk-slam|hulk-death|blade-wave|lamp-crash)/;
function drop(v: Voice, at: number) { v.level.gain.setTargetAtTime(0, at, 0.012); try { v.src.stop(at + 0.06); } catch { /* already over */ } const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); }
/** Room for one more, as loud as `loud`: false if it is the quietest of too many. */
function room(kind: string, most: number, loud: number, at: number): boolean {
  for (let i = voices.length - 1; i >= 0; i--) if (voices[i].ends <= at) voices.splice(i, 1);
  const same = voices.filter(v => v.kind === kind); if (same.length >= most) drop(same[0], at);
  if (voices.length < VOICES.most) return true;
  const quietest = voices.reduce((a, b) => b.loud < a.loud ? b : a); if (quietest.loud > loud) return false;
  drop(quietest, at); return true;
}
/** Starts a buffer as a voice of the effects (or of the air), within the limits. */
function voice(c: AudioContext, name: string, b: AudioBuffer, to: AudioNode, gain: number, rate: number, at: number, pan = 0) {
  const [, kind, most] = KINDS.find(k => k[0].test(name)) ?? [0, name, 2];
  if (!room(kind, most, gain, at)) return;
  const src = c.createBufferSource(), level = c.createGain(); src.buffer = b; src.playbackRate.value = rate * (1 - SLOW_SOUND.pitch * slowNow); level.gain.value = gain;
  if (pan) { const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); src.connect(level).connect(p).connect(to); } else src.connect(level).connect(to);
  src.start(at); voices.push({ name, kind, src, rate, level, loud: gain, at, ends: at + b.duration / rate });
}
/** How slow motion sounds: recordings drop this share of their speed (and pitch) at the slowest, and the effects are muffled down to this (Hz). */
export const SLOW_SOUND = { pitch: 0.45, muffle: 900 };
/** The world is `k` slow (0 not, 1 all but stopped; game.ts, each frame): what sounds now and what starts slows and deepens with it, and the effects are muffled. The music keeps time. */
export function slowMotion(k: number) { slowWant = Math.max(0, Math.min(1, k)); slowed(); }
/** How aiming the drawn bow sounds: the share of slow motion's slowing and muffling it reaches at the full draw. The music keeps time. */
export const AIM_SOUND = { depth: 0.5 };
/** The bow is drawn `k` (0 to 1; hands.ts, each frame): the effects slow and deepen a little with the draw, as in slow motion. */
export function aimSound(k: number) { aimWant = Math.max(0, Math.min(1, k)) * AIM_SOUND.depth; slowed(); }
let slowWant = 0, aimWant = 0;
/** Slow motion and the aim, whichever slows more. */
function slowed() {
  const k = Math.max(slowWant, aimWant); if (Math.abs(k - slowNow) < 0.02 && !(k === 0 && slowNow > 0)) return; slowNow = k;
  const c = ctx; if (!c || !slowMuffle) return; const t = c.currentTime;
  muffle(t);
  for (const v of voices) v.src.playbackRate.setTargetAtTime(v.rate * (1 - SLOW_SOUND.pitch * k), t, 0.04);
}
/** The muffle: as deep as slow motion or the zone asks, whichever asks more. */
function muffle(t: number) { if (slowMuffle) slowMuffle.frequency.setTargetAtTime(20000 * Math.pow(SLOW_SOUND.muffle / 20000, Math.max(slowNow, zoneNow * ZONE_SOUND.muffle, camNow)), t, 0.08); }
/** How the zone sounds: how far towards slow motion's muffle the world goes, how much the music dips, how loud the heart is. Kept light: the fight must still be heard. */
export const ZONE_SOUND = { muffle: 0.4, music: 0.35, heart: 0.32 };
/** The player is `depth` deep in the zone (style.ts, each frame; 0 out of it): the world is a little muffled and the music steps back. */
export function zoneSound(depth: number) {
  depth = Math.max(0, Math.min(1, depth)); if (Math.abs(depth - zoneNow) < 0.02 && !(depth === 0 && zoneNow > 0)) return; zoneNow = depth;
  const c = ctx; if (!c) return; const t = c.currentTime; muffle(t);
  musicZone?.gain.setTargetAtTime(1 - ZONE_SOUND.music * depth, t, 0.25);
}
/** The security camera's sound (director mode, drone.ts): how muffled the world is through it, its own faint hiss, the burst as it is destroyed and the hiss left under NO SIGNAL, which fades over `fade` seconds. */
export const CCTV_SOUND = { muffle: 0.35, hum: 0.012, burst: 0.22, hiss: 0.04, fade: 2.6 };
let camNow = 0, camHiss: { src: AudioBufferSourceNode; level: GainNode } | undefined, camBurst = -9;
/** One source of static at most: "on" while the camera watches, "lost" as it breaks, "off". */
export function cctvSound(state: "on" | "lost" | "off") {
  const c = state === "off" ? ctx : audio(); if (!c || !heartBus || !noise) return; const t = c.currentTime;
  camNow = state === "on" ? CCTV_SOUND.muffle : 0; muffle(t);
  if (state === "off") { if (camHiss) { camHiss.level.gain.cancelScheduledValues(t); camHiss.level.gain.setTargetAtTime(0, t, 0.03); camHiss.src.stop(t + 0.2); camHiss = undefined; } return; }
  if (!camHiss) { const src = c.createBufferSource(), high = c.createBiquadFilter(), level = c.createGain(); src.buffer = noise; src.loop = true; high.type = "highpass"; high.frequency.value = 2200; level.gain.value = 0; src.connect(high).connect(level).connect(heartBus); src.start(); camHiss = { src, level }; }
  // (Past the muffle, so the effects' volume is put on it here.)
  const g = camHiss.level.gain, v = out?.gain.value ?? 1; g.cancelScheduledValues(t);
  if (state === "on") { g.setTargetAtTime(CCTV_SOUND.hum * v, t, 0.3); return; }
  if (t - camBurst < 1) return; camBurst = t; duck(0.6);
  g.setValueAtTime(CCTV_SOUND.burst * v, t); g.setValueAtTime(CCTV_SOUND.burst * v, t + 0.4); g.linearRampToValueAtTime(CCTV_SOUND.hiss * v, t + 0.5); g.linearRampToValueAtTime(0, t + 0.5 + CCTV_SOUND.fade);
}
/** One beat of the heart, lub-dub, `level` 0 to 1: low and soft, and not muffled, so that it is what one hears. */
export function heartbeat(level: number) {
  const c = audio(); if (!c || !heartBus || level <= 0.01) return; const t = c.currentTime, g = ZONE_SOUND.heart * level * (out?.gain.value ?? 1);
  for (const [at, from, to, peak, long] of [[0, 78, 42, 1, 0.16], [0.2, 66, 38, 0.7, 0.14]]) {
    const o = c.createOscillator(), v = c.createGain(); o.frequency.setValueAtTime(from, t + at); o.frequency.exponentialRampToValueAtTime(to, t + at + long);
    v.gain.setValueAtTime(0.0001, t + at); v.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * peak), t + at + 0.015); v.gain.exponentialRampToValueAtTime(0.0001, t + at + long);
    o.connect(v).connect(heartBus); o.start(t + at); o.stop(t + at + long + 0.02);
  }
}
/** Stops what is sounding of this name. */
export function stop(name: string, at = ctx?.currentTime ?? 0) { for (const v of [...voices]) if (v.name === name) drop(v, at); }
/** Plays a recording once, its pitch a little different each time. `solo`: the one of this name still sounding stops.
 *  False if it is not (or not yet) loaded: the caller then makes the sound itself (true too when the limits leave it out). */
export function play(name: string, { gain = 1, pan = 0, delay = 0, solo = false, air = false, rate = 0.92 + Math.random() * 0.16 } = {}): boolean {
  const c = audio(); if (!c || !out || !airBus) return false;
  const b = loaded.get(name); if (!b) { void sample(name); return false; }
  const at = c.currentTime + delay; if (Math.abs(at - (last.get(name) ?? -9)) < VOICES.again) return true; last.set(name, at);
  if (solo) stop(name, at);
  voice(c, name, b, air ? airBus : out, gain, rate, at, pan);
  if (HEAVY.test(name) && gain > 0.3) duck(0.8, delay);
  return true;
}
const turns = new Map<string, number>();
/** One of `base`-1 … `base`-`n`, in turn. */
function next(base: string, n: number, opts?: Parameters<typeof play>[1]) { const i = (turns.get(base) ?? 0) % n; turns.set(base, i + 1); return play(`${base}-${i + 1}`, opts); }

/** A loud blow: the music dips (about 7 dB) and the air a little, for `hold` seconds, and both come back slowly. */
let ducked = 0;
export function duck(hold = 0.7, delay = 0) {
  const c = ctx; if (!c) return; const t = c.currentTime + delay; if (t + hold <= ducked) return; ducked = t + hold;
  for (const [g, low] of [[musicDuck, 0.45], [airDuck, 0.7]] as const) {
    if (!g) continue;
    if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t); else { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); }
    g.gain.setTargetAtTime(low, t, 0.04); g.gain.setTargetAtTime(1, t + hold, 0.35);
  }
}

/** A loop held for as long as something lasts (a charge, a racing heart): `gain` 0 lets it go. False: not loaded. */
const holds = new Map<string, { src: AudioBufferSourceNode; level: GainNode }>();
function hold(name: string, gain: number, rate = 1): boolean {
  let h = holds.get(name);
  if (gain <= 0 || paused) { if (h && ctx) { h.level.gain.setTargetAtTime(0, ctx.currentTime, 0.04); h.src.stop(ctx.currentTime + 0.25); holds.delete(name); } return !!loaded.get(name); }
  const c = audio(), b = loaded.get(name); if (!c || !out || !b) return false;
  if (!h) { const src = c.createBufferSource(), level = c.createGain(); src.buffer = b; src.loop = true; level.gain.value = 0; src.connect(level).connect(out); src.start(); h = { src, level }; holds.set(name, h); }
  h.level.gain.setTargetAtTime(gain, c.currentTime, 0.08); h.src.playbackRate.setTargetAtTime(rate, c.currentTime, 0.08); return true;
}

// --- Stings: short cues, one at a time ---
let cue: { src: AudioBufferSourceNode; level: GainNode; rank: number; ends: number; at: number } | undefined;
/** `rank`: a greater one takes the place of a lesser still sounding. `music`: by the music's volume, else the effects'. */
function sting(name: string, gain: number, rank: number, music = true, delay = 0): boolean {
  const c = audio(); if (!c || !out || !musicBus) return false;
  const b = loaded.get(name); if (!b) { void sample(name); return false; }
  const at = c.currentTime + delay;
  if (cue && (at < cue.ends || at - cue.at < 1)) { if (rank <= cue.rank) return true; cue.level.gain.setTargetAtTime(0, at, 0.05); try { cue.src.stop(at + 0.2); } catch { /* over */ } }
  const src = c.createBufferSource(), level = c.createGain(); src.buffer = b; level.gain.value = gain; src.connect(level).connect(music ? musicBus : out); src.start(at);
  cue = { src, level, rank, at, ends: at + b.duration }; duck(Math.max(0.3, b.duration - 0.6), delay); return true;
}
/** The Hulk comes in. */
export function hulkSting() { sting("sting-hulk", 0.45, 3); }
let clearedAt = -99, combatSince = -99;
/** An enemy is purged (hud.ts): a short cue; if it was the last there is, and the fight's music is not just coming in, a breath of relief. */
export function purged() {
  const c = ctx; if (!c) return; const game = globalThis as any, now = performance.now() / 1000;
  const left = TARGETS.some(t => t.alive) || (game.NEON_TANKS?.list() ?? []).some((t: any) => t.state !== "dying") || (game.NEON_FLYERS?.list ?? []).some((f: any) => f.busy && f.state !== "dying");
  if (!left && now - combatSince > 3 && now - clearedAt > 20 && sting("sting-cleared", 0.34, 2, true, 0.5)) clearedAt = now;
  else sting("ui-purged", 0.3, 1, false);
}

// --- The player and the menus ---
/** A footfall on the wet street; `hard` 0 walking to 1 sprinting. */
export function footstep(hard = 0) { if (next("step", 6, { gain: 0.16 + 0.08 * hard })) return; const c = audio(); if (c) rush(c.currentTime, 0.07, "bandpass", 1400, 500, 0.08 + 0.05 * hard, 0.004); }
/** Down from a jump. */
export function landing() { if (next("land", 2, { gain: 0.38 })) return; const c = audio(); if (c) { thump(c.currentTime, 110, 40, 0.3, 0.14); rush(c.currentTime, 0.12, "lowpass", 2200, 300, 0.2); } }
/** The dash: air whipping past. */
export function dashWhoosh() {
  if (next("dash", 2, { gain: 0.5 })) return; const c = audio(); if (!c) return; const t = c.currentTime;
  rush(t, 0.09, "bandpass", 350, 2600, 0.35, 0.05, 1.2); rush(t + 0.09, 0.24, "bandpass", 2600, 300, 0.3, 0.01, 1.2);
}
/** A street lamp or a signal comes down. */
export function lampCrash(distance: number) { play("lamp-crash", { gain: 0.3 + 0.55 * far(distance), delay: Math.min(0.25, distance / 340) }); }
/** A power box shorts out. */
export function boxBurst(distance: number) { play("box-burst", { gain: 0.3 + 0.5 * far(distance), delay: Math.min(0.25, distance / 340) }); }

/** The pause menu is up (game.ts): its own music, and nothing that was held goes on. */
let paused = false, swapUntil = 0;
export function setPaused(on: boolean) {
  if (on === paused) return; paused = on;
  if (!ctx) return;
  swapUntil = ctx.currentTime + 0.5;
  if (on) { cctvSound("off"); for (const n of [...holds.keys()]) hold(n, 0); if (ctx.state === "running") play("ui-pause", { gain: 0.3 }); }
  tick();
}

/** The crack of the bolt, and the roll of thunder a moment after: louder and sooner the nearer it struck. */
export function zap(distance: number, power = 0) {
  const c = audio(); if (!c || !out || !noise) return; const t = c.currentTime;
  // The recorded discharge and its crackle are laid over what is made here, which gives way to them (`k`), so that the two are no louder than one was.
  const near = 0.3 + 0.7 * far(distance), k = play("arc-discharge", { gain: (0.3 + 0.25 * power) * near, delay: Math.min(0.2, distance / 340) }) ? 0.55 : 1;
  if (k < 1) { play("arc-crackle", { gain: 0.22 * near, delay: 0.3 + Math.random() * 0.1 }); if (power > 0.6 && distance < 40) duck(0.6); }
  // The crack: noise through a band that falls, sharp at the start.
  const crack = c.createBufferSource(); crack.buffer = noise; const band = c.createBiquadFilter(); band.type = "bandpass"; band.Q.value = 0.8; band.frequency.setValueAtTime(5200, t); band.frequency.exponentialRampToValueAtTime(900, t + 0.25);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(k * (1.2 + power * 0.8), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
  crack.connect(band).connect(g).connect(out); crack.start(t, Math.random()); crack.stop(t + 0.35);
  // The buzz of the arc: a saw that falls, through a clipper.
  const buzz = c.createOscillator(); buzz.type = "sawtooth"; buzz.frequency.setValueAtTime(140, t); buzz.frequency.exponentialRampToValueAtTime(45, t + 0.22);
  const clip = c.createWaveShaper(); clip.curve = Float32Array.from({ length: 256 }, (_, i) => Math.tanh((i / 128 - 1) * 6)); const bg = c.createGain(); bg.gain.setValueAtTime(0.35 * k, t); bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  buzz.connect(clip).connect(bg).connect(out); buzz.start(t); buzz.stop(t + 0.25);
  // Thunder: low noise that rolls, as far behind as the strike was far.
  const roll = c.createBufferSource(); roll.buffer = noise; const low = c.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 260; const rg = c.createGain(), at = t + 0.05 + distance / 340;
  rg.gain.setValueAtTime(0.0001, at); rg.gain.exponentialRampToValueAtTime((k < 1 ? 0.75 : 1) * (0.9 * far(distance) + 0.2) * (1 + power), at + 0.06); rg.gain.exponentialRampToValueAtTime(0.0001, at + 1.8 + power * 1.2);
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
  const k = hold("arc-charge-loop", level > 0 ? 0.08 + 0.22 * level : 0, 0.85 + 0.35 * level) ? 0.5 : 1;
  if (level <= 0) { if (humming && ctx) { humming.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); const h = humming; setTimeout(() => { h.osc.stop(); h.buzz.stop(); }, 200); humming = undefined; } return; }
  const c = audio(); if (!c || !out) return;
  if (!humming) { const osc = c.createOscillator(), buzz = c.createOscillator(), gain = c.createGain(), band = c.createBiquadFilter(); osc.type = "sawtooth"; buzz.type = "square"; band.type = "bandpass"; band.Q.value = 2; band.frequency.value = 900; gain.gain.value = 0; osc.connect(band); buzz.connect(band); band.connect(gain).connect(out); osc.start(); buzz.start(); humming = { osc, buzz, gain }; }
  const t = c.currentTime; humming.osc.frequency.setTargetAtTime(110 + level * 260, t, 0.03); humming.buzz.frequency.setTargetAtTime(55 + level * 130 + Math.random() * 8, t, 0.02); humming.gain.gain.setTargetAtTime(k * (0.05 + level * 0.18), t, 0.03);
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
  if (t - (last.get("explosion") ?? -9) < VOICES.again) return; last.set("explosion", t);
  for (const [name, b, v, rate] of [["explosion-low", low, 1.4, 0.8], ["explosion-crunch", crunch, 1, 0.9]] as const) if (b) voice(c, name, b, out, level * v * (0.35 + far(distance)), rate, t + distance / 340);
  if (level * far(distance) > 0.15) duck(0.8, distance / 340);
}
/** A wall blows out, `big` 0.2 to 1.2, `distance` metres off. */
export function wallBlast(distance: number, big: number) {
  const which = turns.get("wall") ?? 0; turns.set("wall", which + 1);
  const ok = play(which % 2 ? "wall-blast-2" : "wall-blast", { gain: Math.min(1, 0.45 + 0.45 * big) * (0.3 + 0.7 * far(distance)), delay: Math.min(0.25, distance / 340) });
  void boom(distance + 22 - 14 * big, ok ? 0.5 : 1);
}
/** A lit board bursts. False: its recording is not there, and the glass must be made. */
export function boardShatter(distance: number, big: number): boolean {
  const ok = play("board-shatter", { gain: Math.min(1, 0.5 + 0.35 * big) * (0.3 + 0.7 * far(distance)), delay: Math.min(0.25, distance / 340) });
  void boom(distance + 12, ok ? 0.5 : 1); return ok;
}

// --- Weather: thunder ---
/** Weather lightning (storm.ts) brings its own thunder: then none comes by itself. */
let stormy = false;
export function ownThunder(on: boolean) { stormy = on; }
let clapped = -99;
/** A strike's thunder, as it arrives: `near` 0 (a far rumble) to 1 (a crack first), `volume` times. One at a time, not again within 5 s, and lower in a hard fight. */
export function thunderClap(near: number, volume: number) {
  const c = audio(); if (!c || !airBus || !noise || volume <= 0) return; const t = c.currentTime; if (t - clapped < 5) return; clapped = t;
  const to = airBus, k = volume * (HURT.amount > 0.05 || ducked > t ? 0.6 : 1);
  /** Noise through a falling filter, on the air's bus. */
  const roll = (type: BiquadFilterType, from: number, end: number, peak: number, attack: number, long: number) => {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise!; s.loop = true; f.type = type; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(end, t + long);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + long); s.connect(f).connect(g).connect(to); s.start(t, Math.random()); s.stop(t + long + 0.05);
  };
  if (!play(`thunder-${1 + Math.floor(Math.random() * 3)}`, { gain: (0.24 + 0.24 * near) * k, air: true, solo: true, rate: 0.75 + 0.2 * near })) roll("lowpass", 420, 90, (0.3 + 0.3 * near) * k, 0.12, 2.6);
  // The weight under it.
  const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(58, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime((0.08 + 0.14 * near) * k, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7); o.connect(g).connect(to); o.start(t); o.stop(t + 1.75);
  if (near > 0.6) {
    roll("bandpass", 3200, 600, 0.45 * near * k, 0.006, 0.4);
    if (stormDuck) { stormDuck.gain.setTargetAtTime(0.7, t, 0.08); stormDuck.gain.setTargetAtTime(1, t + 1, 0.5); }
  }
}

// --- The air and the music ---
const AMBIENCE = [["rain-loop", 0.42], ["rain-awning-loop", 0.16], ["city-hum-loop", 0.3], ["neon-buzz-loop", 0.045]] as const;
/** Thunder far off: now and then (s between, and up to so much more), never over a hard fight. */
const THUNDER = { every: 20, more: 20, gain: 0.3 };
/** The other recordings. */
const MORE = ["thunder-1", "thunder-2", "thunder-3", "ghost-appear", "ghost-cast", "ghost-hit", "ghost-die", "brute-appear", "brute-swing", "brute-slam", "brute-hit", "brute-die", "arc-charge-loop", "arc-discharge", "arc-crackle",
  "bow-draw", "bow-release", "spear-impact", "spear-chains", "card-fan", "card-throw-1", "card-throw-2", "card-burst", "blade-draw", "blade-wave", "step-1", "step-2", "step-3", "step-4", "step-5", "step-6", "land-1", "land-2", "dash-1", "dash-2",
  "glass-shop", "glass-window", "lamp-crash", "box-burst", "wall-blast-2", "ui-click", "ui-hover", "ui-pause", "ui-purged", "heartbeat-loop", "music-menu", "sting-hulk", "sting-cleared"];
/** Every recording there is. */
const ALL = ["explosion-low", "explosion-crunch", ...AMBIENCE.map(a => a[0]), "ray-glide-loop", "music-calm", "music-combat", "hulk-step", "hulk-slam", "hulk-charge", "hulk-plate", "hulk-guard-break", "hulk-death",
  "ray-dive", "ray-bolt", "ray-scream", "ray-death", "blade-swing-light", "blade-swing-medium", "blade-swing-heavy", "blade-hit", "blade-clank", "board-shatter", "wall-blast", ...MORE];
/** Starts loading what will be wanted, so the first explosion is not late. */
export function warm() { for (const n of ALL) if (ctx) void sample(n); else void bytes(n); }

const MUSIC = {
  /** Loudness of each track, under the effects. */ calm: { name: "music-calm", level: 0.24 }, combat: { name: "music-combat", level: 0.24 }, /** On the pause menu. */ menu: { name: "music-menu", level: 0.22 },
  /** Seconds one turn of a track is laid over the next. */ overlap: 2,
  /** An enemy this near (metres) means a fight; the Hulk or a Ray anywhere does too, and so does being hit. */ near: 16,
  /** Seconds without any of that before it is calm again. */ rest: 6,
};
type Track = { level: GainNode; turns: AudioBufferSourceNode[]; /** When the next turn begins; 0: not playing. */ next: number; on: boolean; offAt: number };
const tracks = new Map<string, Track>();
/** What the music and the air are doing, for tests. */
export const SOUND = { music: "" as "" | "calm" | "combat" | "menu", quietFor: 99, air: 0 };
let glide: GainNode | undefined, gliding = false, ticking = 0, ticked = 0;
let thunderAt = 0, strain = 0, hurtAge = 9;

/** A loop that never ends, faded in. */
function loop(c: AudioContext, b: AudioBuffer, to: AudioNode, gain: number, fade: number) {
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(gain, c.currentTime + fade);
  s.connect(g).connect(to); s.start(); return g;
}
/** Fades a track in or out, and lays its next turn over the end of this one. */
function track(c: AudioContext, which: "calm" | "combat" | "menu", on: boolean) {
  const { name, level } = MUSIC[which], b = loaded.get(name); if (!b || !musicDuck) return;
  let t = tracks.get(which); if (!t) { t = { level: c.createGain(), turns: [], next: 0, on: false, offAt: 0 }; t.level.gain.value = 0; t.level.connect(musicDuck); tracks.set(which, t); }
  // To and from the menu one goes out fast before the other comes in: the two are never heard together.
  const now = c.currentTime, fade = which === "menu" ? (on ? 2 : 0.3) : paused ? 0.3 : which === "combat" ? (on ? 1 : 3.5) : (on ? 4 : 1.5);
  if (on !== t.on) { t.on = on; t.level.gain.cancelScheduledValues(now); t.level.gain.setValueAtTime(t.level.gain.value, now); t.level.gain.setTargetAtTime(on ? level : 0, on ? Math.max(now, swapUntil) : now, fade / 3); if (!on) t.offAt = now + fade * 2; }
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
  SOUND.quietFor = fight ? 0 : SOUND.quietFor + dt;
  const was = SOUND.music; SOUND.music = paused ? "menu" : SOUND.quietFor < MUSIC.rest ? "combat" : "calm"; if (SOUND.music === "combat" && was !== "combat") combatSince = now;
  track(c, "calm", SOUND.music === "calm"); track(c, "combat", SOUND.music === "combat"); track(c, "menu", SOUND.music === "menu");
  // Thunder far off, only when no hard fight is on: nobody close, nothing just hit, no blast just gone off.
  if (!thunderAt) thunderAt = now + 8;
  if (!paused && !stormy && now >= thunderAt) {
    const hard = HURT.amount > 0.05 || c.currentTime < ducked + 3 || TARGETS.some(t => t.alive && t.at.distanceTo(eye) < MUSIC.near);
    if (hard) thunderAt = now + 5; else { next("thunder", 3, { gain: THUNDER.gain, air: true }); thunderAt = now + THUNDER.every + Math.random() * THUNDER.more; }
  }
  // There are no hit points: blows that come close on one another are what being nearly done for is. The heart races till they are shaken off.
  if (HURT.amount > 0 && HURT.age < hurtAge) strain = Math.min(2.4, strain + HURT.amount * 0.6); hurtAge = HURT.age;
  if (!paused) strain = Math.max(0, strain - dt * 0.2);
  hold("heartbeat-loop", strain > 1.2 ? 0.2 + 0.2 * Math.min(1, strain - 1.2) : 0);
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
  // The menus' buttons: a tick as the pointer comes on one, a click as it is pressed.
  const UI = "button, summary, select, input[type=checkbox]"; let over: Element | null = null;
  const ui = (name: string, gain: number) => { if (ctx?.state === "running") play(name, { gain }); };
  addEventListener("pointerover", e => { const on = (e.target as Element)?.closest?.(UI) ?? null; if (on && on !== over) ui("ui-hover", 0.14); over = on; });
  addEventListener("click", e => { if ((e.target as Element)?.closest?.(UI)) ui("ui-click", 0.28); });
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
  if (level <= 0) { if (hissing && ctx) { stop("bow-draw"); hissing.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04); hissing.src.stop(ctx.currentTime + 0.3); hissing = undefined; } return; }
  const c = audio(); if (!c || !out || !noise) return;
  if (!hissing) { const src = c.createBufferSource(); src.buffer = noise; src.loop = true; const band = c.createBiquadFilter(); band.type = "bandpass"; band.Q.value = 1.4; const gain = c.createGain(); gain.gain.value = 0; src.connect(band).connect(gain).connect(out); src.start(); hissing = { src, band, gain }; play("bow-draw", { gain: 0.55, solo: true }); }
  const t = c.currentTime; hissing.band.frequency.setTargetAtTime(500 + level * 3200 + Math.sin(t * 19) * 180, t, 0.03); hissing.gain.gain.setTargetAtTime(0.08 + level * 0.32, t, 0.05);
  if (t > dripped) { dripped = t + 0.14 - level * 0.09 + Math.random() * 0.05; plink(t, 700 + Math.random() * 900 + level * 600, 0.03 + level * 0.05); }
}
/** The spear is full. */
export function spearReady() { const c = audio(); if (!c) return; const t = c.currentTime; plink(t, 900, 0.18); plink(t + 0.07, 1350, 0.14); plink(t + 0.14, 1800, 0.1); }
/** The throw: a sharp wet whoosh. */
export function spearThrow(power = 0) { const c = audio(); if (!c) return; const t = c.currentTime; if (power > 0.6) duck(0.6); rush(t, 0.35 + 0.15 * power, "bandpass", 3800, 450, 0.7 + 0.6 * power, 0.03, 1.2); rush(t, 0.12, "highpass", 2500, 5000, 0.35); thump(t, 120, 38, 0.3 + 0.5 * power, 0.28);
  // As it leaves the hand: a deep "thoom" and the crack of water torn apart.
  const go = t + 0.065; thump(go, 85, 24, 0.7 + 1.1 * power, 0.45 + 0.3 * power); thump(go, 160, 45, 0.35 + 0.45 * power, 0.16);
  rush(go, 0.09 + 0.05 * power, "highpass", 6500, 1800, 0.6 + 0.8 * power, 0.002); rush(go + 0.01, 0.5 + 0.4 * power, "lowpass", 900, 90, 0.5 + 0.7 * power, 0.008); }
/** The bow's string let go: a plucked note that drops, and the slap of it. */
export function bowTwang(power = 0) {
  const c = audio(); if (!c || !out) return; const t = c.currentTime, under = play("bow-release", { gain: 0.45 + 0.25 * power }) ? 0.5 : 1;
  for (const [k, v] of [[1, 1], [2.02, 0.45], [3.07, 0.2]]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = "triangle"; o.frequency.setValueAtTime((150 + 70 * power) * k * 1.25, t); o.frequency.exponentialRampToValueAtTime((150 + 70 * power) * k, t + 0.05);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(under * (0.16 + 0.2 * power) * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 / k + 0.05); o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
  }
  if (under === 1) rush(t, 0.05, "bandpass", 4200, 1800, 0.3 + 0.3 * power, 0.002, 1.5);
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
  const c = audio(); if (!c) return; const t = c.currentTime;
  // With the recording, the small rattle is left to it, and the iron and the thunder under it are turned down.
  const rec = play("spear-chains", { gain: Math.min(0.8, (0.45 + 0.25 * power) * (0.3 + far(distance))) }), k = (0.3 + far(distance)) * (rec ? 0.65 : 1); if (power > 0.5 && distance < 30) duck(0.6);
  if (!rec) for (let i = 0; i < 9; i++) { const at = t + i / 9 * lock + Math.random() * 0.015; rush(at, 0.035, "bandpass", 2400 + Math.random() * 2600, 1800, 0.35 * k, 0.002, 4); clang(at, 500 + Math.random() * 500, 0.05 * k, 0.08); }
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
  const c = audio(); if (!c) return; const t = c.currentTime + Math.min(0.2, distance / 340);
  const k = (0.35 + far(distance)) * (play("spear-impact", { gain: Math.min(0.8, (0.3 + 0.4 * power) * (0.35 + far(distance))), delay: Math.min(0.2, distance / 340) }) ? 0.6 : 1);
  thump(t, 90, 30, (0.4 + 0.8 * power) * k, 0.35 + 0.35 * power);
  rush(t, 0.5 + 0.5 * power, "lowpass", 2600, 300, (0.6 + 0.8 * power) * k); rush(t + 0.02, 0.7 + 0.4 * power, "highpass", 3500, 1800, (0.2 + 0.25 * power) * k, 0.06);
  for (let i = 0; i < 4 + Math.round(8 * power); i++) plink(t + 0.08 + Math.random() * (0.4 + 0.4 * power), 600 + Math.random() * 1400, 0.07 * k * Math.random());
}

// --- Spirit Blade ---
/** The blade through the air; the release (3) is bigger. */
export function swordSwish(index = 0) {
  const c = audio(); if (!c) return; const t = c.currentTime, big = index === 3, pitch = [1, 1.18, 0.86, 0.7][index] ?? 1;
  // The full release is its own great slash, with the blow and the ring under it.
  if (big && play("blade-wave", { gain: 0.9 })) { thump(t, 140, 30, 0.8, 0.55); clang(t, 1240, 0.06, 0.7); return; }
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
  const c = audio(); if (!c) return; const t = c.currentTime;
  if (play(much >= 0.8 ? "glass-shop" : "glass-window", { gain: 0.25 + 0.4 * Math.min(1, much) })) { if (much >= 1) thump(t, 90, 26, 0.5, 0.5); return; } rush(t, 0.05 + 0.2 * much, "highpass", 7500, 3500, 0.25 + 0.5 * much, 0.002);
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
