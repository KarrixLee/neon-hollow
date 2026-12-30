// Sound: the lightning's crack and the thunder after it are made here with Web Audio; explosions are Kenney's (CC0,
// web/neon/sound, by way of patch's library). Nothing plays until the player has clicked: a browser wants that.
let ctx: AudioContext | undefined, out: GainNode | undefined, noise: AudioBuffer | undefined;
const samples = new Map<string, Promise<AudioBuffer | undefined>>();

function audio(): AudioContext | undefined {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return undefined; }
    out = ctx.createGain(); out.gain.value = 0.8;
    const squash = ctx.createDynamicsCompressor(); squash.threshold.value = -14; squash.ratio.value = 6; out.connect(squash).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); let brown = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; brown = (brown + 0.02 * w) / 1.02; d[i] = i % 2 ? w : brown * 3.5; }
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
function sample(name: string) {
  if (!samples.has(name)) samples.set(name, fetch(new URL(`sound/${name}.ogg`, location.href)).then(r => r.arrayBuffer()).then(b => audio()!.decodeAudioData(b)).catch(() => undefined));
  return samples.get(name)!;
}
/** Quieter the farther it is, in metres. */ const far = (d: number) => 1 / (1 + d / 12);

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
/** A car goes up. */
export async function boom(distance: number) {
  const c = audio(); if (!c || !out) return; const [low, crunch] = await Promise.all([sample("explosion-low"), sample("explosion-crunch")]); const t = c.currentTime;
  for (const [b, v, rate] of [[low, 1.4, 0.8], [crunch, 1, 0.9]] as const) { if (!b) continue; const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; const g = c.createGain(); g.gain.value = v * (0.35 + far(distance)); s.connect(g).connect(out); s.start(t + distance / 340); }
}
/** Starts loading what will be wanted, so the first explosion is not late. */
export function warm() { void sample("explosion-low"); void sample("explosion-crunch"); }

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
  rush(t, big ? 0.3 : 0.11, "bandpass", 1600 * pitch, 7200 * pitch, big ? 1.1 : 0.9, 0.025, 2.4); rush(t + 0.015, big ? 0.6 : 0.09, "highpass", 6000, 2600, big ? 0.7 : 0.35, 0.006);
  if (big) { thump(t, 140, 30, 1.2, 0.55); rush(t + 0.02, 0.9, "lowpass", 1400, 100, 0.8, 0.01); clang(t, 1240, 0.12, 0.7); }
}
/** Steel finds its mark. */
export function swordClank() { const c = audio(); if (!c) return; const t = c.currentTime; clang(t, 820 + Math.random() * 120, 0.2, 0.28); clang(t + 0.012, 2150, 0.08, 0.18); thump(t, 130, 48, 0.55, 0.16); rush(t, 0.06, "highpass", 6000, 3000, 0.5, 0.002); }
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
