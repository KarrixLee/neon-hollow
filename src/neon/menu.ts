// The game's screens outside play: the loading screen, which becomes the title (a click enters), and the pause menu's pages.
// Only the page (index.html, neon.css #wait and #pause); game.ts says how far loading is and what a click on the title does.
import { DEV } from "./dev.ts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);

// Made for this game: what to know before the first fight.
const TIPS = [
  "Hold the mouse button to charge a spell. Let go to release it.",
  "Spirit Blade: three cuts in a row. The third hits hardest.",
  "Charge the blade all the way and let go: it cuts the world itself.",
  "Q dashes. Dash through an attack and it misses you.",
  "The Shutter Hulk's plates turn shots. Cut them off with the blade first.",
  "Land hits without being hit and the style rank climbs to SSS.",
  "Cars, lamps, boards, signs and walls can all be broken.",
  "Press C to hide the HUD for clean shots.",
  "A fully charged hit slows the world for a heartbeat.",
];

let shown = 0, tipAt = 0, tip = 0;

/** How far loading is, 0 to 1 (it never goes back), and what is loading now. */
export function loading(fraction: number, what: string) {
  const bar = $(".w-bar i"), pct = $(".w-pct"), step = $(".w-step");
  shown = Math.max(shown, Math.min(1, fraction));
  if (bar) bar.style.transform = `scaleX(${shown.toFixed(3)})`;
  if (pct) pct.textContent = `${Math.round(shown * 100)}%`;
  if (step && step.textContent !== what) step.textContent = what;
  const now = performance.now();
  if (now - tipAt > 5000) { tipAt = now; const el = $(".w-tip"); if (el) { el.textContent = `TIP · ${TIPS[tip++ % TIPS.length]}`; el.animate([{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { duration: 400, easing: "ease-out" }); } }
}

/** Loading is done: the title waits for a click (a key works too), and `enter` is called from that click (the pointer can be taken in it). */
export function title(enter: () => void) {
  loading(1, "READY");
  const wait = $("#wait"), start = $(".w-start"); if (!wait) { enter(); return; }
  wait.classList.add("w-ready"); start?.removeAttribute("hidden");
  const go = () => {
    wait.removeEventListener("click", go); removeEventListener("keydown", key);
    wait.classList.add("w-out"); enter();
    setTimeout(() => wait.setAttribute("hidden", ""), 450);
  };
  const key = (e: KeyboardEvent) => { if (e.code === "Enter" || e.code === "Space") go(); };
  wait.addEventListener("click", go); addEventListener("keydown", key);
}

/** The pause menu's pages (Controls, Credits), and what only development shows. */
export function menu() {
  const pause = $("#pause"); if (!pause) return;
  const tabs = Array.from(pause.querySelectorAll<HTMLButtonElement>("nav [data-page]")), pages = Array.from(pause.querySelectorAll<HTMLElement>(".p-page"));
  for (const tab of tabs) tab.addEventListener("click", () => {
    for (const t of tabs) t.classList.toggle("p-on", t === tab);
    for (const p of pages) { const on = p.dataset.page === tab.dataset.page; p.hidden = !on; if (on) p.animate([{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" }); }
  });
  if (!DEV) for (const el of Array.from(pause.querySelectorAll(".dev"))) el.remove();
}
