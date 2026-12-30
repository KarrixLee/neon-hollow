// The settings page, from the pause menu: how sharp and how detailed the picture is, its look, the view, and a clean
// picture for filming. Saved in the browser; what a picture is built with (reflections, motion blur, stepping down by
// itself) takes a reload.
import { LOOK, RANGES, STORE } from "./tune.ts";
import { useVolumes } from "./sound.ts";

const KEY = "neon.settings.1";
/** Detail: how many pixels of error the city may show at a distance, times the game's own; less is finer. */
export const DETAIL = [["Extreme (finest)", 0.7], ["Ultra", 1], ["High", 1.3], ["Medium", 1.7], ["Low", 2.2]] as const;
/** Frame rate limits: none, or so many frames a second (more time for each, for a finer picture at a steady pace). */
export const CAPS = [["Off", 0], ["30 fps", 30], ["60 fps", 60]] as const;
/** How far out the city keeps its full shapes before it draws blocks and districts in simpler ones. */
export const DISTANCE = [["Near (fastest)", 0.6], ["Normal", 1], ["Far", 1.5]] as const;
/** Street lamps: how many nearest are real lights, and whether all the others are baked (lampbake.ts). Each real light costs at every pixel. */
export const LAMPS = [
  ["Full bake (weak PC, fastest)", { street: 0, baked: true }],
  ["Dynamic bake (nearest 20 real)", { street: 20, shadowed: 12, baked: true }],
  ["No bake (strong PC, nearest 40 real)", { street: 40, baked: false }],
] as const;
export const SETTINGS = {
  /** Share of the screen's pixels along each edge that is drawn; the rest is filled in from the frames before. */ res: 1,
  detail: 1, /** Steps resolution and detail down by itself when frames are slow. */ auto: false,
  far: 1, /** Volumes, 0 to 1 (sound.ts). */ master: 1, music: 1, effects: 1, ambience: 1, reflections: true, motionBlur: true, fov: 72, hud: true, fps: false, /** Index into CAPS. */ cap: 0, /** Index into LAMPS. */ lamps: 1,
  ...(() => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "{}"); /* Saved before "Extreme" came first: the same detail, one further down. */ if (s.v !== 2 && typeof s.detail === "number") s.detail++; return { ...s, v: 2 }; } catch { return {}; } })(),
};
useVolumes(SETTINGS);
const save = () => localStorage.setItem(KEY, JSON.stringify(SETTINGS));
type Look = typeof LOOK;
const PICTURE: [title: string, keys: (keyof Look)[]][] = [
  ["Night & light", ["exposure", "neon", "boards", "cityGlow", "cyber"]],
  ["Rain & wet ground", ["rainOpacity", "rainBright", "reflect", "reflectBlur"]],
  ["Motion", ["blur"]],
];

export interface SettingsHooks {
  /** Puts a share and a detail level in use now. */ quality(share: number, detail: number): void;
  fov(degrees: number): void; look: Look; apply(): void; stats: HTMLElement | null;
}

export function settings(h: SettingsHooks) {
  const panel = document.createElement("section"); panel.id = "settings"; panel.className = "panel side"; panel.hidden = true;
  panel.innerHTML = `<b>Settings</b>`;
  const section = (title: string, open = false) => { const box = document.createElement("details"), head = document.createElement("summary"); box.open = open; head.textContent = title; box.append(head); panel.append(box); return box; };
  const note = (into: HTMLElement, text: string) => { const p = document.createElement("p"); p.className = "note"; p.textContent = text; into.append(p); return p; };
  const slider = (into: HTMLElement, label: string, min: number, max: number, step: number, get: () => number, set: (x: number) => void, show = (x: number) => x.toFixed(step >= 1 ? 0 : 2)) => {
    const row = document.createElement("label"), name = document.createElement("span"), input = document.createElement("input"), value = document.createElement("output");
    row.className = "row"; name.textContent = label; Object.assign(input, { type: "range", min, max, step, value: String(get()) }); value.textContent = show(get());
    input.addEventListener("input", () => { set(Number(input.value)); value.textContent = show(Number(input.value)); });
    row.append(name, value, input); into.append(row); return input;
  };
  const check = (into: HTMLElement, label: string, get: () => boolean, set: (on: boolean) => void) => {
    const row = document.createElement("label"), input = document.createElement("input"); row.className = "check"; input.type = "checkbox"; input.checked = get();
    input.addEventListener("change", () => set(input.checked)); row.append(input, document.createTextNode(" " + label)); into.append(row); return input;
  };
  const choose = (into: HTMLElement, label: string, names: readonly string[], get: () => number, set: (i: number) => void) => {
    const row = document.createElement("label"), select = document.createElement("select"); row.className = "row";
    names.forEach((n, i) => select.append(new Option(n, String(i), false, i === get())));
    select.addEventListener("change", () => set(Number(select.value))); row.append(document.createTextNode(label), select); into.append(row);
  };
  let reloadWanted = false; const reload = document.createElement("button");
  const later = () => { reloadWanted = true; reload.hidden = false; save(); };

  // Performance and sharpness.
  const perf = section("Graphics", true);
  const px = (s: number) => `${Math.round(s * 100)}% · ${Math.round(innerWidth * devicePixelRatio * s)}×${Math.round(innerHeight * devicePixelRatio * s)}`;
  const res = slider(perf, "Render resolution", 0.5, 1.5, 0.01, () => SETTINGS.res, x => { SETTINGS.res = x; save(); if (!SETTINGS.auto) h.quality(x, SETTINGS.detail); }, px);
  note(perf, "Below 100% the game draws fewer pixels and builds the full-size picture from several frames (a temporal upscale, like DLSS without the AI). Above 100% it draws more pixels than the screen has, for a sharper picture (slower).");
  choose(perf, "Frame rate limit", CAPS.map(c => c[0]), () => SETTINGS.cap, i => { SETTINGS.cap = i; save(); });
  note(perf, "A limit of 30 gives each frame twice the time: turn resolution and detail up and it stays steady.");
  choose(perf, "City detail", DETAIL.map(d => d[0]), () => SETTINGS.detail, i => { SETTINGS.detail = i; save(); if (!SETTINGS.auto) h.quality(SETTINGS.res, i); });
  choose(perf, "View distance (far buildings simpler; reload)", DISTANCE.map(d => d[0]), () => SETTINGS.far, i => { SETTINGS.far = i; later(); });
  choose(perf, "Street lamps (reload)", LAMPS.map(l => l[0]), () => SETTINGS.lamps, i => { SETTINGS.lamps = i; later(); });
  note(perf, "Street lamps: baked light is nearly free; every real lamp costs a little at every pixel. With no bake, lamps past the nearest 40 only glow.");
  note(perf, "City detail and view distance decide how many polygons distant buildings keep: lower is faster.");
  const auto = check(perf, "Lower quality by itself when frames are slow (reload)", () => SETTINGS.auto, on => { SETTINGS.auto = on; res.disabled = on; later(); }); res.disabled = auto.checked;
  check(perf, "Reflections on wet ground (reload)", () => SETTINGS.reflections, on => { SETTINGS.reflections = on; later(); });
  check(perf, "Motion blur (reload)", () => SETTINGS.motionBlur, on => { SETTINGS.motionBlur = on; later(); });
  check(perf, "Show frame rate (H)", () => SETTINGS.fps, on => { SETTINGS.fps = on; save(); h.stats?.toggleAttribute("hidden", !on); });

  // The picture's look: the same values as F2's Look sliders.
  const look = section("Picture");
  const keep = () => { const diff = Object.fromEntries(Object.entries(h.look).filter(([k, v]) => (LOOK as any)[k] !== v)); localStorage.setItem(STORE, JSON.stringify(diff)); };
  const inputs: [keyof Look, HTMLInputElement][] = [];
  for (const [title, keys] of PICTURE) {
    const group = document.createElement("div"); group.className = "group"; group.append(Object.assign(document.createElement("i"), { textContent: title })); look.append(group);
    for (const k of keys) { const [label, min, max, step] = RANGES[k]; inputs.push([k, slider(group, label, min, max, step, () => h.look[k], x => { h.look[k] = x; h.apply(); keep(); })]); }
  }
  const back = document.createElement("button"); back.type = "button"; back.textContent = "Picture back to default";
  back.addEventListener("click", () => { for (const [k, input] of inputs) { h.look[k] = LOOK[k]; input.value = String(LOOK[k]); input.dispatchEvent(new Event("input")); } localStorage.removeItem(STORE); });
  look.append(back);

  // Loudness (sound.ts takes it up as it is moved).
  const sounds = section("Sound");
  for (const [k, label] of [["master", "Master"], ["music", "Music"], ["effects", "Effects"], ["ambience", "Rain & city"]] as const) slider(sounds, label, 0, 1, 0.01, () => SETTINGS[k], x => { SETTINGS[k] = x; save(); }, x => `${Math.round(x * 100)}%`);

  // The view, and filming.
  const view = section("Camera & filming");
  slider(view, "Field of view", 55, 100, 1, () => SETTINGS.fov, x => { SETTINGS.fov = x; save(); h.fov(x); }, x => `${x}°`);
  check(view, "Show the HUD (off for clean shots; also the C key)", () => SETTINGS.hud, on => { SETTINGS.hud = on; save(); document.body.classList.toggle("clean", !on); });
  note(view, "For filming: close other tabs, go fullscreen (F11), record with OBS using NVENC.");

  reload.type = "button"; reload.textContent = "Reload to apply"; reload.hidden = true; reload.addEventListener("click", () => location.reload());
  const close = document.createElement("button"); close.type = "button"; close.textContent = "Close"; close.addEventListener("click", () => { panel.hidden = true; });
  panel.append(reload, close); document.body.append(panel);

  document.body.classList.toggle("clean", !SETTINGS.hud); h.stats?.toggleAttribute("hidden", !SETTINGS.fps);
  addEventListener("keydown", e => { if (e.code === "KeyC" && !e.repeat && !(e.target instanceof HTMLInputElement)) { SETTINGS.hud = !SETTINGS.hud; save(); document.body.classList.toggle("clean", !SETTINGS.hud); } });
  return { toggle: () => { panel.hidden = !panel.hidden; }, get reloadWanted() { return reloadWanted; } };
}
