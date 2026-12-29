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
