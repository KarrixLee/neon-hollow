// Neon Hollow's look, as live sliders (F2): how dark the night is, how much the clouds glow, how the rain shows.
// The numbers are kept in localStorage, and "Copy" puts them on the clipboard to paste back as new defaults.
import { RAIN } from "../rain.ts";
import { SKY } from "../sky.ts";
import { BLUR, GRADE, REFLECT } from "../picture.ts";
import { world } from "../material.ts";
import { HANDS } from "./hands.ts";
import type { Town } from "../town.ts";

/** Our own night: darker than TokyoRT's photographic one, with rain that shows mostly where light catches it. */
export const LOOK = { exposure: 0.73, neon: 2.2, boards: 0.35, cityGlow: 0.2, rainOpacity: 0.09, rainBright: 0.28, cyber: 0.45, blur: 0.35, hands: 3, handsApart: 1.17, handsReach: 0.81, handsSize: 0.87, reflect: 0.08, reflectBlur: 0.26 };
type Key = keyof typeof LOOK;
const RANGES: Record<Key, [label: string, min: number, max: number, step: number]> = {
  reflect: ["Wet ground: reflection", 0, 1.5, 0.01], reflectBlur: ["Wet ground: reflection blur", 0.02, 0.6, 0.01],
  exposure: ["Night exposure", 0.1, 1.2, 0.01], neon: ["Neon brightness (signs, screens, lamps)", 0.5, 5, 0.05], boards: ["Ad boards and sign faces", 0, 2, 0.01], cityGlow: ["Glow of the clouds", 0, 1.5, 0.01],
  rainOpacity: ["Rain: how much it shows", 0, 0.9, 0.01], rainBright: ["Rain: brightness", 0, 1.5, 0.01], cyber: ["Cyberpunk grade (teal shadows, magenta lights)", 0, 1, 0.01], blur: ["Motion blur", 0, 1, 0.01], hands: ["Hands: brightness", 0, 10, 0.05], handsApart: ["Hands: apart", 0.5, 1.6, 0.01], handsReach: ["Hands: how far forward", 0.6, 1.8, 0.01], handsSize: ["Hands: size", 0.6, 1.6, 0.01],
};
/* A new name whenever the defaults change, so that values saved from older ones do not hide them. */ const STORE = "neon.look.4";

export function tune(town: Town) {
  const look = { ...LOOK, ...(() => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } })() } as typeof LOOK;
  const apply = () => { REFLECT.strength.value = look.reflect; REFLECT.rough.value = look.reflectBlur; town.exposure = look.exposure; (world.lamps as any).value = look.neon; (world.boards as any).value = look.boards; HANDS.bright.value = look.hands; HANDS.apart = look.handsApart; HANDS.reach = look.handsReach; HANDS.size.value = look.handsSize; SKY.cityGlow = look.cityGlow; RAIN.opacity.value = look.rainOpacity; RAIN.bright.value = look.rainBright; GRADE.amount.value = look.cyber; BLUR.amount.value = look.blur; localStorage.setItem(STORE, JSON.stringify(look)); };
  apply();
  const panel = document.createElement("section"); panel.id = "tune"; panel.className = "panel side"; panel.hidden = true;
  panel.innerHTML = `<b>Look</b>`;
  const out = document.createElement("code");
  const show = () => { out.textContent = JSON.stringify(look); };
  for (const k of Object.keys(RANGES) as Key[]) {
    const [label, min, max, step] = RANGES[k], row = document.createElement("label"), input = document.createElement("input"), value = document.createElement("span");
    Object.assign(input, { type: "range", min, max, step, value: String(look[k]) }); value.textContent = look[k].toFixed(2);
    input.addEventListener("input", () => { look[k] = Number(input.value); value.textContent = look[k].toFixed(2); apply(); show(); });
    row.append(`${label} `, value, input); panel.append(row);
  }
  const copy = document.createElement("button"), reset = document.createElement("button"); copy.type = reset.type = "button"; copy.textContent = "Copy values"; reset.textContent = "Back to defaults";
  copy.addEventListener("click", () => { void navigator.clipboard?.writeText(JSON.stringify(look)).catch(() => {}); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy values"; }, 1200); });
  reset.addEventListener("click", () => { Object.assign(look, LOOK); apply(); panel.querySelectorAll("input").forEach((input, i) => { const k = (Object.keys(RANGES) as Key[])[i]; input.value = String(look[k]); (input.previousSibling as HTMLElement).textContent = look[k].toFixed(2); }); show(); });
  panel.append(copy, reset, out); show(); document.body.append(panel);
  return { toggle: () => { panel.hidden = !panel.hidden; } };
}
