// The blade's style rank: every cut that lands, every wave and every kill fills a meter that climbs D, C, B, A, S, SS, SSS;
// it drains when the blade is idle and drops hard when the player is hit. Drawn in the HUD on the right, under the threat
// count: a big slanted letter that slams in with a colour split as it climbs and tears away as it falls, its name, a bar
// for the way to the next rank, and the hits of the combo. sword.ts calls styled() as its hits land, and asks rank() for
// how long a hit should hold the world (the higher the rank, the heavier). The other spells count too, for less: up close
// is where style is earned. From S up the player is in the zone: the picture's edges close in and pale (WARP.focus, which
// the picture already works out, so it costs nothing), and walking and jumping are stronger (ZONE, read by game.ts).
// Its styles are the #hud .s-* block of neon.css.
import { HURT, SPELL, TARGETS, type Target } from "./fx.ts";
import type { System } from "./game.ts";
import { WARP } from "../picture.ts";
import { heartbeat, zoneSound } from "./sound.ts";

/** Tuning (F2, "Spirit Blade: style rank"). */
export const STYLE = {
  /** Points for a cut that lands, the third cut of the combo, a wave (times its power), a cut of the world burst, and a kill. */
  cut: 30, finisher: 50, wave: 55, burst: 32, kill: 60,
  /** Points for a hit of another spell (times 0.5 + its power): from afar, style comes slower. */
  spell: 14,
  /** Points where each rank begins, D to SSS: each needs more than the last. */
  at: [0, 80, 180, 300, 450, 620, 820], top: 1000,
  /** In the zone (S and up): walking, running and jumping are this much stronger at S, SS and SSS; and the edges close in this much. */
  zoneMove: [1.12, 1.22, 1.32], zoneFocus: [0.6, 0.8, 1], /** The heart's beats a second at S, SS and SSS. */ zoneHeart: [1.15, 1.35, 1.6],
  /** A hit of another kind than the last two is worth this much more. */
  variety: 1.3,
  /** Seconds after the last hit before the meter drains; then points a second, plus this much more for each rank. */
  hold: 1.6, drain: 14, drainRank: 10,
  /** Points lost to a full hit on the player (a lighter one loses less). */
  hurt: 160,
  /** Seconds after the last hit before the hit count starts again. */
  combo: 3,
  /** At the top rank, a hit holds the world this many times as long as at the first. */
  heavier: 1.8,
};

// Made up for this game: a sound of the word, a kanji for it, and its colour.
const RANKS = [
  { id: "D", jp: "鈍", name: "DULL", color: "#7f9bb0" },
  { id: "C", jp: "冷", name: "COLD", color: "#5fe3ff" },
  { id: "B", jp: "烈", name: "BRUTAL", color: "#8a72ff" },
  { id: "A", jp: "鋭", name: "ACE", color: "#ff4fd8" },
  { id: "S", jp: "斬", name: "SAVAGE", color: "#ff8a1f" },
  { id: "SS", jp: "狂", name: "SURGE", color: "#ff2e68" },
  { id: "SSS", jp: "神", name: "SINGULARITY", color: "#ffd84a" },
];
/** The zone, eased in and out: how much stronger moving is (1 not at all), how much higher a jump goes, and how deep in it the player is (0 to 1). */
export const ZONE = { move: 1, jump: 1, depth: 0 };

/** The heart: where in its beat it is (0 to 1), and the last rate. */ let heart = 0, heartRate = 1.15;
let points = 0, since = 99, hits = 0, last: string[] = [], hurtAmount = 0, hurtAge = 0, fresh = 0, lastAt = 0;
/** Hits of the other spells: each target's struck is wrapped once (as hud.ts does), and counts when the blade is not in hand (the blade counts its own). */
const wrapped = new WeakSet<Target>();
function watch() {
  for (const t of TARGETS) {
    if (wrapped.has(t)) continue; wrapped.add(t); const struck = t.struck;
    t.struck = function (power, at, from, how) { const was = t.alive; struck.call(t, power, at, from, how); if (SPELL.current !== 3 && was) styled(`spell${SPELL.current}`, Math.min(1, Math.max(0, power)), !t.alive); };
  }
}

/** A hit of the blade landed: `kind` cut, finisher, wave, burst; `power` 0 to 1 (a wave's); `killed` if it felled what it hit. */
export function styled(kind: "cut" | "finisher" | "wave" | "burst" | `spell${number}`, power = 1, killed = false) {
  const r = Math.max(0, rank()), now = performance.now();
  let gain = kind === "cut" ? STYLE.cut : kind === "finisher" ? STYLE.finisher : kind === "wave" ? STYLE.wave * (0.5 + 0.5 * power) : kind === "burst" ? STYLE.burst : STYLE.spell * (0.5 + power);
  if (!last.includes(kind)) gain *= STYLE.variety;
  /* Many hits of one cast at once (cards, a blast) count as less than as many casts. */ if (kind.startsWith("spell") && kind === last[last.length - 1] && now - lastAt < 120) gain *= 0.5;
  if (killed) gain += kind.startsWith("spell") ? STYLE.kill * 0.6 : STYLE.kill;
  gain *= 1 - 0.04 * r; // the top is harder to reach
  points = Math.min(STYLE.top, points + gain); since = 0; hits++; fresh++; lastAt = now;
  last.push(kind); if (last.length > 2) last.shift();
}

/** The rank now, 0 (D) to 6 (SSS), or -1 when there is none; and how much heavier a hit is for it (1 to STYLE.heavier). */
export function rank() { if (points <= 0) return -1; let r = 0; while (r + 1 < STYLE.at.length && points >= STYLE.at[r + 1]) r++; return r; }
export function weight() { const r = rank(); return r < 0 ? 1 : 1 + (STYLE.heavier - 1) * r / (RANKS.length - 1); }

/* For testing: sets the points (rank) at once. */ (globalThis as any).NEON_STYLE = { set: (p: number) => { points = p; since = 0; }, ZONE, focus: () => WARP.zone.value };
export function style(): System {
  let root: HTMLElement | null = null, letter: HTMLElement, jp: HTMLElement, name: HTMLElement, bar: HTMLElement, count: HTMLElement, label: HTMLElement;
  let shown = -1, fill = -1, counted = -1, on = false;

  function build() {
    const jolt = document.querySelector("#hud .h-jolt"); if (!jolt) return false;
    root = document.createElement("div"); root.className = "s-meter";
    root.innerHTML = `<div class="s-rank"><b></b></div><div class="s-side"><div class="s-jp"></div><div class="s-name"></div><div class="s-bar"><i></i></div></div><div class="s-hits"><b>0</b><span>HITS</span></div>`;
    jolt.append(root);
    const q = (s: string) => root!.querySelector(s) as HTMLElement;
    letter = q(".s-rank b"); jp = q(".s-jp"); name = q(".s-name"); bar = q(".s-bar i"); count = q(".s-hits b"); label = q(".s-hits span");
    return true;
  }

  function show(r: number, was: number) {
    const R = RANKS[r];
    root!.style.setProperty("--s-own", R.color); root!.dataset.rank = R.id;
    letter.textContent = R.id; letter.dataset.t = R.id; jp.textContent = R.jp; name.textContent = R.name;
    if (r > was) {
      // Up: the letter slams in, too big, split into its colours, and the side text glitches after it.
      letter.animate([
        { transform: "scale(2.6) skewX(-24deg)", opacity: 0, filter: "brightness(3) blur(3px)" },
        { transform: "scale(0.86) skewX(-8deg)", opacity: 1, filter: "brightness(2.2)", offset: 0.35 },
        { transform: "scale(1.08) skewX(-14deg)", offset: 0.6 },
        { transform: "scale(1) skewX(-12deg)", filter: "brightness(1)" },
      ], { duration: 360, easing: "cubic-bezier(.2,1.4,.4,1)" });
      root!.querySelector(".s-side")!.animate([
        { transform: "translateX(-30px) skewX(-30deg)", opacity: 0 }, { transform: "translateX(10px) skewX(14deg)", opacity: 1 },
        { transform: "translateX(-4px)", opacity: 0.4 }, { transform: "none", opacity: 1 },
      ], { duration: 300, easing: "steps(4, jump-none)" });
      root!.classList.remove("s-up"); void root!.offsetWidth; root!.classList.add("s-up");
    } else {
      // Down: it tears sideways and flickers.
      letter.animate([
        { transform: "translateX(18px) skewX(30deg)", opacity: 0.2, clipPath: "inset(40% 0 20% 0)" },
        { transform: "translateX(-12px) skewX(-30deg)", opacity: 1, clipPath: "inset(0 0 55% 0)", offset: 0.3 },
        { transform: "translateX(6px) skewX(-6deg)", opacity: 0.35, clipPath: "inset(30% 0 0 0)", offset: 0.6 },
        { transform: "skewX(-12deg)", opacity: 1, clipPath: "inset(0)" },
      ], { duration: 320, easing: "steps(4, jump-none)" });
    }
  }

  return {
    live: true,
    clear() { points = 0; since = 99; hits = 0; fresh = 0; last = []; },
    update(dt, game) {
      if (!root && !build()) return;
      watch();
      // The zone: from S up, eased in fast and out slowly.
      { const r = rank(), z = r - 4, want = z >= 0 ? 1 : 0, k = 1 - Math.exp(-dt * (want ? 6 : 2)); ZONE.depth += (want - ZONE.depth) * k;
        const move = z >= 0 ? STYLE.zoneMove[z] : 1, focus = z >= 0 ? STYLE.zoneFocus[z] : 0; ZONE.move += (move - ZONE.move) * k; ZONE.jump = 1 + (ZONE.move - 1) * 0.8;
        WARP.zone.value = focus * ZONE.depth; if (z >= 0) (WARP.zoneTint.value as any).set(RANKS[r].color); root!.classList.toggle("s-zone", ZONE.depth > 0.5); }
      if (game.paused) { zoneSound(0); WARP.zoneBeat.value = 0; return; }
      // The heart: beats while in the zone, faster the higher the rank, the picture's edges closing in on each beat.
      { const z = rank() - 4; if (z >= 0) heartRate = STYLE.zoneHeart[z];
        heart += dt * heartRate; if (heart >= 1) { heart %= 1; if (ZONE.depth > 0.3) heartbeat(ZONE.depth * (0.7 + 0.15 * Math.max(0, z))); }
        const s_ = heart / heartRate; WARP.zoneBeat.value = (Math.exp(-s_ * 14) + 0.7 * Math.exp(-Math.abs(s_ - 0.2) * 20)) * ZONE.depth;
        zoneSound(ZONE.depth); }

      // A hit on the player costs style, and ends the count.
      if (HURT.amount > 0.02 && (HURT.amount > hurtAmount + 0.01 || HURT.age < hurtAge)) {
        const how = Math.min(1, Math.max(0.3, HURT.amount - hurtAmount));
        points = Math.max(0, points - STYLE.hurt * how); hits = 0;
        root!.animate([{ filter: "hue-rotate(140deg) brightness(2)", transform: "translateX(-14px)" }, { filter: "none", transform: "none" }], { duration: 380, easing: "steps(5, jump-none)" });
      }
      hurtAmount = HURT.amount; hurtAge = HURT.age;

      since += dt;
      if (since > STYLE.hold) points = Math.max(0, points - dt * (STYLE.drain + STYLE.drainRank * Math.max(0, rank())));
      if (since > STYLE.combo) hits = 0;

      const r = rank(), visible = r >= 0;
      if (visible !== on) { on = visible; root!.classList.toggle("s-on", on); }
      if (r >= 0 && r !== shown) { show(r, shown); shown = r; }
      if (r < 0) shown = -1;

      const lo = STYLE.at[Math.max(0, r)], hi = STYLE.at[r + 1] ?? STYLE.top, f = r < 0 ? 0 : Math.round(100 * Math.min(1, (points - lo) / (hi - lo)));
      if (f !== fill) { fill = f; bar.style.transform = `scaleX(${(f / 100).toFixed(2)})`; }
      if (hits !== counted) {
        counted = hits; count.textContent = String(hits); label.textContent = hits === 1 ? "HIT" : "HITS";
        root!.classList.toggle("s-counting", hits > 1);
        if (fresh > 0 && hits > 1) count.animate([{ transform: "scale(1.7)", color: "#fff" }, { transform: "scale(1)" }], { duration: 180, easing: "ease-out" });
      }
      if (fresh > 0) { fresh = 0; bar.parentElement!.animate([{ filter: "brightness(3)" }, { filter: "brightness(1)" }], { duration: 200 }); }
      // The bar's draining shows as a flicker in its last second before a rank is lost.
      root!.classList.toggle("s-draining", since > STYLE.hold && r >= 0 && f < 20);
    },
  };
}
