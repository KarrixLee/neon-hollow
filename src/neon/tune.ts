// Neon Hollow's look, as live sliders (F2): how dark the night is, how much the clouds glow, how the rain shows,
// and the two hand poses of a charging spell. The sliders sit in folding sections, one open at a time.
// The numbers are kept in localStorage, and "Copy" puts them on the clipboard to paste back as new defaults.
import * as THREE from "three/webgpu";
import { RAIN } from "../rain.ts";
import { SKY } from "../sky.ts";
import { BLUR, GRADE, REFLECT } from "../picture.ts";
import { world } from "../material.ts";
import { BRACE, GRAB, HANDS, PREVIEW, PUSH, SPEAR_GRAB, SPEAR_THROW } from "./hands.ts";
import { SPELL } from "./fx.ts";
import type { Town } from "../town.ts";

/** Our own night: darker than TokyoRT's photographic one, with rain that shows mostly where light catches it. */
export const LOOK = { exposure: 0.73, neon: 2.2, boards: 0.35, cityGlow: 0.2, rainOpacity: 0.09, rainBright: 0.28, cyber: 0.45, blur: 0.35, hands: 3, handsApart: 1.17, handsReach: 0.81, handsSize: 0.87, reflect: 0.08, reflectBlur: 0.26 };
type Key = keyof typeof LOOK;
const RANGES: Record<Key, [label: string, min: number, max: number, step: number]> = {
  reflect: ["Reflection", 0, 1.5, 0.01], reflectBlur: ["Reflection blur", 0.02, 0.6, 0.01],
  exposure: ["Night exposure", 0.1, 1.2, 0.01], neon: ["Neon brightness (signs, screens, lamps)", 0.5, 5, 0.05], boards: ["Ad boards and sign faces", 0, 2, 0.01], cityGlow: ["Glow of the clouds", 0, 1.5, 0.01],
  rainOpacity: ["Rain: how much it shows", 0, 0.9, 0.01], rainBright: ["Rain: brightness", 0, 1.5, 0.01], cyber: ["Cyberpunk grade (teal shadows, magenta lights)", 0, 1, 0.01], blur: ["Motion blur", 0, 1, 0.01], hands: ["Brightness", 0, 10, 0.05], handsApart: ["Apart", 0.5, 1.6, 0.01], handsReach: ["How far forward", 0.6, 1.8, 0.01], handsSize: ["Size", 0.6, 1.6, 0.01],
};
const GROUPS: [title: string, keys: Key[]][] = [
  ["Night & light", ["exposure", "neon", "boards", "cityGlow", "cyber"]],
  ["Rain & wet ground", ["rainOpacity", "rainBright", "reflect", "reflectBlur"]],
  ["Camera", ["blur"]],
  ["Hands", ["hands", "handsApart", "handsReach", "handsSize"]],
];
/* A new name whenever the defaults change, so that values saved from older ones do not hide them. */ const STORE = "neon.look.4", POSE_STORE = "neon.pose.1";

/* The poses: each field a vector, a list of curls, or a number, written into GRAB and BRACE in place (hands.ts reads them every frame). */
type Pose = Record<string, THREE.Vector3 | number[] | number>;
type Range = [min: number, max: number, step: number];
/** A pose field: its key, a heading over its sliders (for a number, its label), each slider's range, and each slider's name. */
type Field = [key: string, label: string, ranges: Range | Range[], names?: string[]];
const UNIT: Range = [-1, 1, 0.01], CURL: Range = [0, 1.6, 0.01], XYZ = ["x", "y", "z"];
const ROT: Field = ["rot", "Rotation (degrees)", [-180, 180, 1], ["Tilt", "Turn", "Roll"]];
const FINGERS: Field[] = [["curl", "Fingers", CURL, ["Index curl", "Middle curl", "Ring curl", "Pinky curl"]], ["thumb", "Thumb curl", [0, 1.4, 0.01]], ["across", "Thumb across palm", [-0.5, 1, 0.01]], ["spread", "Finger spread", [-0.3, 0.6, 0.01]]];
const DIRECTION: Field[] = [["F", "Direction (advanced): fingers point", UNIT, XYZ], ["P", "Direction (advanced): palm faces", UNIT, XYZ]];
const POSES: [name: "grab" | "push" | "brace" | "spearGrab" | "spearThrow", title: string, pose: Pose, fields: Field[]][] = [
  ["grab", "Spell grip (right hand round the ball)", GRAB as unknown as Pose, [ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ],
    ["ball", "Ball on the palm", [[0, 1, 0.01], [0, 1, 0.01], [-0.02, 0.08, 0.005]], ["Wrist→palm", "→Fingertips", "Off palm"]],
    ...FINGERS, ["knead", "Fingers moving: amount", [0, 3, 0.01]], ["kneadSpeed", "Fingers moving: speed", [0, 3, 0.01]], ["pull", "Pull round the ball: strength", [0, 3, 0.01]], ["pullSize", "Pull round the ball: size", [0.05, 0.6, 0.01]], ...DIRECTION]],
  ["push", "Release push (right hand after letting go)", PUSH as unknown as Pose, [ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ], ["hold", "Hold for (seconds)", [0.1, 2, 0.05]], ...FINGERS, ...DIRECTION]],
  ["brace", "Wrist brace (left hand on the right wrist)", BRACE as unknown as Pose, [ROT, ["off", "Left wrist from the right wrist (m)", [-0.2, 0.2, 0.005], XYZ], ...FINGERS, ...DIRECTION]],
  ["spearGrab", "Rain Spear: grip (right hand raised)", SPEAR_GRAB as unknown as Pose, [
    ["hue", "Rain Spear colour (hue)", [0, 360, 1]], ["shaft", "Spear angle (degrees)", [-180, 180, 1], ["Tilt (+ to wrist)", "Turn (+ to palm)", "Roll (round fist)"]], ["grip", "Grip along the shaft (tail to tip)", [0.05, 0.95, 0.01]], ["length", "Spear length", [0.4, 2, 0.01]], ["thickness", "Spear thickness", [0.4, 2.5, 0.01]],
    ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ],
    ["ball", "Where the shaft sits in the hand", [[0, 1, 0.01], [0, 1, 0.01], [-0.02, 0.08, 0.005]], ["Wrist→palm", "→Fingertips", "Off palm"]],
    ...FINGERS, ["knead", "Fingers moving: amount", [0, 3, 0.01]], ["kneadSpeed", "Fingers moving: speed", [0, 3, 0.01]], ...DIRECTION]],
  ["spearThrow", "Rain Spear: throw (right hand after letting go)", SPEAR_THROW as unknown as Pose, [ROT, ["at", "Right wrist (camera space, m)", [[-0.4, 0.4, 0.005], [-0.4, 0.1, 0.005], [-0.6, 0, 0.005]], XYZ], ["hold", "Hold for (seconds)", [0.1, 2, 0.05]], ...FINGERS, ...DIRECTION]],
];
const AXES = ["x", "y", "z"] as const;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const plain = (p: Pose) => Object.fromEntries(Object.entries(p).map(([k, x]) => [k, x instanceof THREE.Vector3 ? [r3(x.x), r3(x.y), r3(x.z)] : Array.isArray(x) ? x.map(r3) : r3(x)]));
function write(p: Pose, saved: any) {
  if (!saved || typeof saved !== "object") return;
  for (const [k, x] of Object.entries(p)) {
    const s = saved[k];
    if (x instanceof THREE.Vector3) { if (Array.isArray(s) && s.length === 3 && s.every(Number.isFinite)) x.fromArray(s); }
    else if (Array.isArray(x)) { if (Array.isArray(s)) s.forEach((c: unknown, i: number) => { if (i < x.length && Number.isFinite(c)) x[i] = c as number; }); }
    else if (Number.isFinite(s)) p[k] = s;
  }
}
const poseJSON = () => JSON.stringify(Object.fromEntries(POSES.map(([name, , pose]) => [name, plain(pose)])));

export function tune(town: Town) {
  const look = { ...LOOK, ...(() => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } })() } as typeof LOOK;
  const apply = () => { REFLECT.strength.value = look.reflect; REFLECT.rough.value = look.reflectBlur; town.exposure = look.exposure; (world.lamps as any).value = look.neon; (world.boards as any).value = look.boards; HANDS.bright.value = look.hands; HANDS.apart = look.handsApart; HANDS.reach = look.handsReach; HANDS.size.value = look.handsSize; SKY.cityGlow = look.cityGlow; RAIN.opacity.value = look.rainOpacity; RAIN.bright.value = look.rainBright; GRADE.amount.value = look.cyber; BLUR.amount.value = look.blur; localStorage.setItem(STORE, JSON.stringify(look)); };
  apply();
  /* The poses' defaults are what hands.ts starts with, taken before the saved ones are written over them. */
  const poseDefaults = POSES.map(([, , pose]) => plain(pose));
  try { const saved = JSON.parse(localStorage.getItem(POSE_STORE) ?? "{}"); for (const [name, , pose] of POSES) write(pose, saved[name]); } catch { /* nothing saved, or not ours */ }
  const savePose = () => { localStorage.setItem(POSE_STORE, poseJSON()); };

  const panel = document.createElement("section"); panel.id = "tune"; panel.className = "panel side"; panel.hidden = true;
  panel.innerHTML = `<b>Look</b>`;
  const out = document.createElement("code");
  const show = () => { out.textContent = JSON.stringify(look); };
  /* Every slider can be set back from its value: Reset calls these. */ const refresh: (() => void)[] = [];
  const slider = (into: HTMLElement, label: string, [min, max, step]: Range, get: () => number, set: (x: number) => void, tight = false) => {
    const row = document.createElement("label"), name = document.createElement("span"), input = document.createElement("input"), value = document.createElement("output");
    row.className = tight ? "row tight" : "row"; name.textContent = label; name.className = "name";
    const digits = step >= 1 ? 0 : step < 0.01 ? 3 : 2, put = () => { input.value = String(get()); value.textContent = get().toFixed(digits); };
    Object.assign(input, { type: "range", min, max, step }); put();
    input.addEventListener("input", () => { set(Number(input.value)); value.textContent = Number(input.value).toFixed(digits); });
    row.append(name, value, input); into.append(row); refresh.push(put);
  };
  const section = (title: string, open = false) => {
    const box = document.createElement("details"), head = document.createElement("summary"); box.name = "tune"; box.open = open; head.textContent = title; box.append(head); panel.append(box); return box;
  };
  const button = (label: string, act: (b: HTMLButtonElement) => void) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", () => act(b)); return b; };
  const copied = (b: HTMLButtonElement, text: string) => { const was = b.textContent; void navigator.clipboard?.writeText(text).catch(() => {}); b.textContent = "Copied"; setTimeout(() => { b.textContent = was; }, 1200); };

  GROUPS.forEach(([title, keys], i) => {
    const box = section(title, i === 0);
    for (const k of keys) slider(box, RANGES[k][0], RANGES[k].slice(1) as Range, () => look[k], x => { look[k] = x; apply(); show(); });
  });
  // Holding the hands in one state while they are tuned: the pause menu steps aside so they can be seen.
  const holds: HTMLButtonElement[] = [], hold = (state: typeof PREVIEW.state) => { PREVIEW.state = state; const menu = document.querySelector<HTMLElement>("#pause"); if (menu) menu.style.visibility = state ? "hidden" : ""; for (const b of holds) b.classList.toggle("on", b.dataset.state === state); };
  for (const [pname, title, pose, fields] of POSES) {
    const box = section(title);
    const row = document.createElement("div"); row.className = "preview"; row.append(Object.assign(document.createElement("i"), { textContent: "Hold the hands:" }));
    for (const [label, state] of [["Off", ""], ["Charging", "charge"], ["Release", "push"]] as const) { const b = button(label, () => { /* A section shows its own spell. */ if (state) SPELL.current = pname.startsWith("spear") ? 1 : 0; hold(state); }); b.dataset.state = state; holds.push(b); row.append(b); }
    box.append(row); hold("");
    for (const [key, label, ranges, names] of fields) {
      const x = pose[key], at = (i: number) => (Array.isArray(ranges[0]) ? (ranges as Range[])[i] : ranges as Range);
      if (x === undefined) continue;
      if (typeof x === "number") { slider(box, label, at(0), () => pose[key] as number, v => { pose[key] = v; savePose(); }); continue; }
      const group = document.createElement("div"); group.className = "group"; group.append(Object.assign(document.createElement("i"), { textContent: label })); box.append(group);
      if (x instanceof THREE.Vector3) AXES.forEach((a, i) => slider(group, names?.[i] ?? a, at(i), () => x[a], v => { x[a] = v; savePose(); }, true));
      else x.forEach((_, i) => slider(group, names?.[i] ?? String(i), at(i), () => x[i], v => { x[i] = v; savePose(); }, true));
    }
    box.append(button("Copy pose", b => copied(b, poseJSON())));
  }

  const copy = button("Copy values", b => copied(b, JSON.stringify(look)));
  const reset = button("Back to defaults", () => {
    Object.assign(look, LOOK); apply(); show();
    POSES.forEach(([, , pose], i) => write(pose, poseDefaults[i])); localStorage.removeItem(POSE_STORE);
    for (const put of refresh) put();
  });
  const foot = document.createElement("div"); foot.className = "foot"; foot.append(copy, reset);
  panel.append(foot, out); show(); document.body.append(panel);
  return { toggle: () => { panel.hidden = !panel.hidden; if (panel.hidden) hold(""); } };
}
