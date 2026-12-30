// What makes the F2 panel quick to tune with: a tab for each weapon, a search, one section open at a time (remembered),
// moves that loop while their sliders are dragged, and in the studio a speed for the game's clock and a picture that sits
// clear of the panel. tune.ts builds the sections; this arranges them.
import type * as THREE from "three/webgpu";
import { BOW, BOW_STATE } from "./bow.ts";
import { CARD, CARD_MOTION, flourishSeconds, throwSeconds } from "./cards.ts";
import { FX, SPELL } from "./fx.ts";
import { PUSH } from "./hands.ts";
import { SPARK_IDLE, SPEAR_IDLE, knuckleSeconds, twirlSeconds } from "./idle.ts";
import { SWORD, swordPlay } from "./sword.ts";

// ---------------------------------------------------------------- moves that play over and over

/** A move as it loops: each step does something and gives the seconds (of the game's time) until the next. */
type Loop = () => Generator<number, never>;
let running: Generator<number, never> | undefined, wait = 0, shown: HTMLButtonElement | undefined;
const hand = (down: boolean) => (globalThis as any).NEON_HOLD?.(down);

export function stopLoop() {
  if (!running) return;
  running = undefined; shown?.classList.remove("on"); shown = undefined; SWORD.preview = "";
  /* A charge the loop was holding is dropped, not cast. */ (globalThis as any).NEON_DROP?.();
}
function startLoop(move: Loop, button: HTMLButtonElement) {
  running = move(); /* A moment, so that what was held before has let go. */ wait = 0.25; shown = button; button.classList.add("on");
}
/** A frame on (game.ts), by the game's clock: a slower game loops slower. */
export function stepLoop(dt: number) {
  if (!running || dt <= 0) return;
  wait -= dt; if (wait <= 0) wait = running.next().value;
}

/** Press, hold for `held` seconds, let go; `ready` just before the letting go, `gone` just after. */
const cast = (held: () => number, rest: () => number, ready?: () => void, gone?: () => void): Loop => function* () {
  for (;;) { hand(true); if (held() > 0) yield held(); ready?.(); hand(false); gone?.(); yield rest(); }
};
const CUT = (i: number): Loop => function* () { for (;;) yield swordPlay(i) + 0.4; };
const COMBO: Loop = function* () { for (let i = 0; ; i = (i + 1) % 3) yield swordPlay(i) + 0.3; };
const RELEASE = cast(() => 1.2, () => 2.2);
const BLADE_IDLE: Loop = function* () { for (;;) { SWORD.preview = "idle"; yield 60; } };
/** The bow counts its quick shots, the third one flat: the count is set so that the one wanted comes. */
const count = (taps: number) => () => { Object.assign(BOW_STATE, { taps, since: 1.3, lastFlat: false, queued: -1 }); };
const QUICK = cast(() => 0, () => BOW.quick + BOW.stay + 0.8, count(0));
const FLAT = cast(() => 0, () => BOW.quick + BOW.stay + 0.9, count(2));
const CHARGED = cast(() => 1.2, () => BOW.stay + 1.3, () => { BOW_STATE.lastFlat = false; BOW_STATE.since = 9; });
/** A card throw: `style` 0 the flick, 1 the sweep (-1: as the game picks them); `held` 0 a tap, else gathered into a fan. */
const THROW = (style: number, held: number): Loop => cast(() => held, () => throwSeconds(held ? 1 : 0, Math.max(0, style)) + 0.6, undefined, () => { if (style >= 0) CARD.style = style; });
const FLOURISH: Loop = function* () { for (;;) { CARD.play = true; yield flourishSeconds() + 0.6; } };
const LIGHTNING = cast(() => 1.1, () => PUSH.hold + 1.3);
const TAP = cast(() => 0, () => PUSH.hold + 0.9);
const TWIRL: Loop = function* () { for (;;) { SPEAR_IDLE.play = true; yield twirlSeconds() + 0.5; } };
const KNUCKLES: Loop = function* () { for (;;) { SPARK_IDLE.play = true; yield knuckleSeconds() + 0.5; } };

/** The moves a section offers to loop (`id`: its pose's name). */
function movesFor(id: string): [label: string, move: Loop][] {
  if (id === "swordCut1" || id === "swordCut2" || id === "swordCut3") return [["This cut", CUT(Number(id.slice(-1)) - 1)]];
  if (id === "swordCharge") return [["Charge and release", RELEASE]];
  if (id === "swordGlass") return [["World cut", RELEASE]];
  if (id === "swordIdle") return [["Idle", BLADE_IDLE]];
  if (id === "swordGrip" || id === "swordTiming" || id === "swordFeel") return [["Cuts 1-2-3", COMBO], ["Release", RELEASE]];
  if (id === "spearGrab" || id === "spearTwirl") return [["Twirl", TWIRL]];
  if (id.endsWith("Flat")) return [["Flat shot", FLAT]];
  if (id.startsWith("bow") || id.startsWith("arrow")) return [["Quick", QUICK], ["Flat", FLAT], ["Charged", CHARGED]];
  if (id === "grab" || id === "push" || id === "brace") return [["Charged cast", LIGHTNING], ["Tap", TAP]];
  if (id === "knuckle") return [["Knuckle roll", KNUCKLES]];
  if (id === "cardCock" || id === "cardThrow" || id === "cardFollow") return [["Flick", THROW(0, 0)]];
  if (id === "cardChest" || id === "cardSweep") return [["Sweep", THROW(1, 0)]];
  if (id === "cardFan" || id === "cardFanCards") return [["Fan throw", THROW(-1, 1.2)]];
  if (["cardToss", "cardCatch", "cardTwirl", "cardBack", "cardFlourish"].includes(id)) return [["Flourish", FLOURISH]];
  if (id === "cardMotion" || id === "cardHold" || id === "cardBurst") return [["Tap (as cast)", THROW(-1, 0)], ["Flick", THROW(0, 0)], ["Sweep", THROW(1, 0)], ["Fan", THROW(CARD_MOTION.which === 2 ? 1 : -1, 1.2)]];
  return [];
}

// ---------------------------------------------------------------- the panel

const TABS: [name: string, spell: number][] = [["Lightning", 0], ["Bow", 1], ["Cards", 2], ["Blade", 3], ["Hands & look", -1], ["World", -1]];
const tabOf = (id: string) => (["grab", "push", "brace", "knuckle"].includes(id) ? 0 : /^(spear|bow|arrow)/.test(id) ? 1 : id.startsWith("card") ? 2 : id.startsWith("sword") ? 3 : id === "g:Hands" ? 4 : 5);
const PREFIX = /^(Rain bow|Spirit Blade|Sakura Cards( flourish)?|Lightning)(: )?/;
const UI = "neon.studio.ui";
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });

/** Puts the panel's sections (each a `details` with `data-id`) under tabs, and `dock` under them all. `hold("")` lets go of
 *  whatever is held still; `studio`: loops and the speed are offered, and the weapon follows what was open last time. */
export function arrange(panel: HTMLElement, dock: HTMLElement[], tail: HTMLElement, o: { studio: boolean; hold: () => void }) {
  const saved: { tab?: number; open?: Record<string, string> } = (() => { try { return JSON.parse(localStorage.getItem(UI) ?? "{}") ?? {}; } catch { return {}; } })();
  let tab = TABS[saved.tab ?? -1] ? saved.tab! : o.studio ? 0 : 5, current = ""; const open: Record<string, string> = { ...saved.open };
  const remember = () => localStorage.setItem(UI, JSON.stringify({ tab, open }));
  const sections = Array.from(panel.querySelectorAll<HTMLDetailsElement>(":scope > details"));
  const head = el("div", "head"), bar = el("div", "tabs"), search = Object.assign(el("input", "search"), { type: "search", placeholder: "Search all sections…" }), list = el("div", "list"), foot = el("div", "dock");
  const weapon = (i: number) => { const spell = TABS[i][1]; if (spell >= 0) SPELL.current = spell; };
  const tabs = TABS.map(([name], i) => { const b = el("button", "", name); b.type = "button"; b.addEventListener("click", () => choose(i)); bar.append(b); return b; });

  const filter = () => {
    const q = search.value.trim().toLowerCase(); let found = 0;
    for (const s of sections) {
      const id = s.dataset.id!, full = s.dataset.title!, seen = q ? full.toLowerCase().includes(q) : tabOf(id) === tab;
      s.hidden = !seen; if (seen) found++;
      const short = full.replace("Rain bow, flat quick shot: ", "flat shot: ").replace(PREFIX, ""); s.querySelector(":scope > summary")!.textContent = q || !short ? full : short[0].toUpperCase() + short.slice(1);
    }
    none.hidden = found > 0; tabs.forEach((b, i) => b.classList.toggle("on", !q && i === tab));
  };
  const leave = () => { stopLoop(); o.hold(); };
  const show = (id: string) => { for (const s of sections) s.open = s.dataset.id === id; };
  function choose(i: number) {
    leave(); tab = i; search.value = ""; weapon(i); current = open[TABS[i][0]] ?? ""; show(current); filter(); list.scrollTop = 0; remember();
  }
  for (const s of sections) {
    const id = s.dataset.id!;
    s.addEventListener("toggle", () => {
      if (s.open) {
        if (current === id) return;
        leave(); current = id; tab = tabOf(id); open[TABS[tab][0]] = id; weapon(tab); filter(); remember(); s.scrollIntoView({ block: "nearest" });
      } else if (current === id) { leave(); current = ""; delete open[TABS[tabOf(id)][0]]; remember(); }
    });
    const moves = o.studio ? movesFor(id) : [];
    if (moves.length) {
      const row = el("div", "preview loop"); row.append(el("i", "", "Loop:"));
      for (const [label, move] of moves) {
        const b = el("button", "", label); b.type = "button";
        b.addEventListener("click", () => { const on = shown === b; stopLoop(); o.hold(); weapon(tabOf(id)); if (!on) startLoop(move, b); });
        row.append(b);
      }
      s.querySelector(":scope > summary")!.after(row);
    }
  }
  const none = el("p", "none", "Nothing by that name.");
  search.addEventListener("input", () => { filter(); list.scrollTop = 0; });
  head.append(panel.querySelector(":scope > b")!, bar, search); list.append(...sections, none, tail);
  if (o.studio) {
    const row = el("label", "row speed"), value = el("output", "", "1.00×"), input = Object.assign(el("input"), { type: "range", min: "0.1", max: "1", step: "0.05", value: "1" });
    input.addEventListener("input", () => { FX.speed = Number(input.value); value.textContent = `${FX.speed.toFixed(2)}×`; });
    row.append(el("span", "name", "Speed"), input, value); foot.append(row);
  }
  foot.append(...dock); /* The look's numbers as text are in the way here: "Copy values" gives them. */ if (o.studio) tail.hidden = true; panel.append(head, list, foot);

  // What is typed or scrolled in the panel is the panel's: not a step, a weapon change or a cast let go in the game.
  panel.addEventListener("wheel", e => e.stopPropagation(), { passive: true });
  panel.addEventListener("mouseup", e => e.stopPropagation());
  panel.addEventListener("keydown", e => {
    const t = e.target as HTMLInputElement; if (t.tagName !== "INPUT" || e.code === "F2") return;
    if (t.type !== "range" || /^(Arrow|Home|End|Page)/.test(e.code)) e.stopPropagation();
  });

  current = open[TABS[tab][0]] ?? ""; show(current); filter(); if (o.studio) weapon(tab);
}

/** In the studio, with the panel open, the picture is moved left so that the hands are in the middle of what it leaves free. */
export function clearOfPanel(camera: THREE.PerspectiveCamera, panel: HTMLElement) {
  const x = panel.hidden || innerWidth < 800 ? 0 : Math.round((panel.offsetWidth + 16) / 2), v = camera.view;
  if (!x) { if (v?.enabled) camera.clearViewOffset(); }
  else if (!v?.enabled || v.offsetX !== x || v.fullWidth !== innerWidth || v.fullHeight !== innerHeight) camera.setViewOffset(innerWidth, innerHeight, x, 0, innerWidth, innerHeight);
}
