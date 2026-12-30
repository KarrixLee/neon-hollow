// The heads-up display: drawn in the page over the picture, neon line-work in the corners and round the sight. There are
// no hit points: a hit shows as the display itself breaking up, and a warning on the side it came from. Its styles are
// the #hud block of web/neon/neon.css. It only writes to the page when something changes.
import * as THREE from "three/webgpu";
import type { Town } from "../town.ts";
import { AFFLICT, FX, HURT, SPELL, TARGETS, type Target } from "./fx.ts";
import type { System } from "./game.ts";
import { purged as purgedSound } from "./sound.ts";

// One entry a spell, in SPELL.current's order: a new spell needs only a line here (its colour, and a 24x24 line icon).
const SPELLS = [
  { name: "LIGHTNING ARC", color: "var(--hud-cyan)", jp: "雷撃", gather: "蓄電 CHARGE", icon: '<path d="M14 2 6 13h5l-2 9 9-12h-5z"/>' },
  { name: "RAIN SPEAR", color: "var(--hud-spear)", jp: "雨槍", gather: "凝水 CONDENSE", icon: '<path d="M21 3l-3 8-2-3-3-2zM15 9 4 20M7 13l-3 1M11 17l-1 3"/>' },
  { name: "SAKURA CARDS", color: "var(--hud-sakura, #ff7eb6)", jp: "桜札", gather: "展開 DEAL", icon: '<rect x="7" y="3" width="11" height="17" rx="2" transform="rotate(12 12.5 11.5)"/><path d="M12.5 8.5l1 2 2.2.3-1.6 1.6.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.6 2.2-.3zM4 8l-1 11 3 2"/>' },
  { name: "SPIRIT BLADE", color: "var(--hud-blade, #ff8a1f)", jp: "刀", gather: "練気 FOCUS", icon: '<path d="M21 3c-4 1-9 6-13 11l2 2c5-4 10-9 11-13zM6 13l5 5M8.5 15.5 3 21"/>' },
];
const ARROWS = 6;
// What a curse does to the player, as fx.ts names it.
const STATUS = [["poison", "毒", "TOXIN"], ["slow", "鈍", "SLOW"], ["dizzy", "眩", "VERTIGO"]] as const;

export async function hud(town: Town): Promise<System> {
  const root = document.createElement("div"); root.id = "hud"; root.setAttribute("aria-hidden", "true");
  root.innerHTML = `
    <div class="h-jolt">
      <div class="h-box h-place">
        <div class="h-jp">渋谷スクランブル交差点</div>
        <div class="h-sub">// SHIBUYA SCRAMBLE</div>
        <div class="h-row"><i class="h-dot"></i><b class="h-clock"></b><span>降雨 RAIN 94%</span></div>
        <div class="h-row h-dim"><span>35.6595N 139.7005E</span><span>方位 <b class="h-bearing"></b></span></div>
      </div>
      <div class="h-box h-threat">
        <div class="h-count"><span>脅威<small>THREAT</small></span><b class="h-alive">00</b></div>
        <div class="h-count h-purged"><span>浄化<small>PURGED</small></span><b class="h-dead">00</b></div>
        <div class="h-state">スキャン中 · SCANNING</div>
      </div>
      <div class="h-sight">
        <svg viewBox="-48 -48 96 96">
          <circle class="h-spin" r="30"/>
          <path class="h-lines" d="M0-13v-6M0 13v6M-13 0h-6M13 0h6"/>
          <circle class="h-track" r="23"/>
          <circle class="h-charge" r="23" transform="rotate(-90)" pathLength="100"/>
          <path class="h-tick h-half" d="M0 27v9M-4 39h8"/>
          <path class="h-tick h-full" d="M0-27v-9M-4-39h8M-27 0h-7M27 0h7"/>
          <circle class="h-point" r="2.6"/>
        </svg>
        <div class="h-read"><b></b><span></span></div>
      </div>
      <div class="h-status">${STATUS.map(([id, jp, name]) => `<div class="h-chip h-${id}"><b>${jp}</b><div><span>${name}</span><u><i></i></u></div></div>`).join("")}</div>
      <div class="h-bar">
        <div class="h-dash"><kbd>Q</kbd><div><b>瞬身</b><span>DASH</span></div><div class="h-cells"><u><i></i></u><u><i></i></u></div></div>
        <div class="h-spells"></div>
      </div>
    </div>
    <div class="h-streaks"></div>
    <div class="h-arrows">${'<div class="h-arrow"><i></i><span></span></div>'.repeat(ARROWS)}</div>
    ${["left", "right", "top", "bottom"].map(s => `<div class="h-warn h-${s}"><div><b>警告</b><span>SIGNAL BREACH</span></div></div>`).join("")}`;
  document.body.append(root); document.body.classList.add("hud-on");

  const q = <T extends Element = HTMLElement>(s: string) => root.querySelector(s) as unknown as T;
  const jolt = q(".h-jolt"), clock = q(".h-clock"), bearing = q(".h-bearing"), alive = q(".h-alive"), dead = q(".h-dead"), threat = q(".h-threat"), state = q(".h-state");
  const sight = q(".h-sight"), arc = q<SVGElement>(".h-charge"), percent = q(".h-read b"), gather = q(".h-read span"), spells = q(".h-spells");
  const dash = q(".h-dash"), cells = Array.from(root.querySelectorAll<HTMLElement>(".h-cells i")), dashName = q(".h-dash span"), streaks = q(".h-streaks");
  let ready = 200, dashing = false;
  const arrows = Array.from(root.querySelectorAll<HTMLElement>(".h-arrow")).map(el => ({ el, text: el.lastElementChild as HTMLElement, spin: el.firstElementChild as HTMLElement, on: false, far: -1 }));
  const warns = Array.from(root.querySelectorAll<HTMLElement>(".h-warn"));
  const chips = STATUS.map(([id]) => { const el = q(`.h-${id}`); return { id, el, bar: el.querySelector("i") as HTMLElement, on: false, left: -1 }; });
  const swaying = Array.from(root.querySelectorAll<HTMLElement>(".h-box, .h-status, .h-bar")); let swayed = false;

  // What was last written, so that the page is only touched when something changes.
  const was = new Map<Element, string>();
  const write = (el: Element, text: string) => { if (was.get(el) !== text) { was.set(el, text); el.textContent = text; } };
  const two = (n: number) => String(n).padStart(2, "0");

  // A ghost counts as purged when it goes shortly after a spell landed on it; one that only wandered too far does not.
  const hitAt = new WeakMap<Target, number>(), wrapped = new WeakSet<Target>(), seen = new Set<Target>();
  let purged = 0, night = 2 * 3600 + 47 * 60, charge = -1, spell = -1, count = 0, hidden = false, amount = 0, age = 0, shaken = false, jitterAt = 0, panel: HTMLElement | null = null;
  const v = new THREE.Vector3();

  function slots() {
    count = SPELL.count; spell = -1;
    spells.innerHTML = SPELLS.slice(0, count).map((s, i) => `<div class="h-slot" style="--hud-own: ${s.color}"><kbd>${i + 1}</kbd><svg viewBox="0 0 24 24">${s.icon}</svg><div><b>${s.jp}</b><span>${s.name}</span></div></div>`).join("");
  }
  function choose(first: boolean) {
    spell = SPELL.current;
    Array.from(spells.children).forEach((el, i) => el.classList.toggle("h-on", i === spell));
    root.style.setProperty("--hud-accent", SPELLS[spell]?.color ?? "var(--hud-cyan)");
    write(gather, SPELLS[spell]?.gather ?? "CHARGE");
    if (first) return;
    const glitch = [{ transform: "translate(-9px, 0) skewX(-18deg)", opacity: 0.2 }, { transform: "translate(7px, -2px) skewX(12deg)", opacity: 1 }, { transform: "translate(-4px, 1px)", opacity: 0.5 }, { transform: "none", opacity: 1 }];
    spells.children[spell]?.animate(glitch, { duration: 260, easing: "steps(4, jump-none)" }); sight.animate(glitch, { duration: 200, easing: "steps(4, jump-none)" });
  }

  /** The warning at the edge the hit came from. */
  function warn() {
    v.copy(HURT.from).applyMatrix4(town.camera.matrixWorldInverse);
    const side = Math.abs(v.x) > Math.abs(v.z) * 0.45 ? (v.x < 0 ? 0 : 1) : v.z < 0 ? 2 : 3;
    warns[side].animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 0.15, offset: 0.14 }, { opacity: 1, offset: 0.22 }, { opacity: 0.35, offset: 0.34 }, { opacity: 0.95, offset: 0.45 }, { opacity: 0.8, offset: 0.7 }, { opacity: 0 }], { duration: 1100 });
  }

  /** Arrows at the edge of the view towards the living that are out of it. */
  function point() {
    const camera = town.camera, w = innerWidth, h = innerHeight; let n = 0;
    for (const t of TARGETS) {
      if (!t.alive || n >= ARROWS) continue;
      v.copy(t.at).applyMatrix4(camera.matrixWorldInverse);
      const x = v.x, y = v.y, z = v.z, far = Math.round(v.length());
      if (z < 0) { v.applyMatrix4(camera.projectionMatrix); if (Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.94) continue; }
      const a = Math.abs(x) + Math.abs(y) < 0.01 ? -Math.PI / 2 : Math.atan2(y, x), c = Math.cos(a), s = -Math.sin(a), arrow = arrows[n++];
      arrow.el.style.transform = `translate3d(${(w * (0.5 + c * 0.4)).toFixed(0)}px, ${(h * (0.5 + s * 0.36)).toFixed(0)}px, 0)`;
      arrow.spin.style.transform = `rotate(${Math.atan2(s, c).toFixed(2)}rad)`;
      if (arrow.far !== far) { arrow.far = far; arrow.text.textContent = `${far}m`; }
      if (!arrow.on) { arrow.on = true; arrow.el.classList.add("h-on"); }
    }
    for (; n < ARROWS; n++) if (arrows[n].on) { arrows[n].on = false; arrows[n].el.classList.remove("h-on"); }
  }

  /** The curse's chips: in with a glitch, a bar that drains, out with one; and the corners of the display sway with the dizziness. */
  function afflicted(now: number) {
    for (const chip of chips) {
      const value = Math.min(1, AFFLICT[chip.id]), on = value > 0.05, left = Math.round(value * 100);
      if (on && left !== chip.left) { chip.left = left; chip.bar.style.transform = `scaleX(${left / 100})`; }
      if (on === chip.on) continue;
      chip.on = on; chip.el.classList.toggle("h-on", on);
      const frames = [{ visibility: "visible", transform: "translateX(-34px) skewX(-30deg)", opacity: 0 }, { visibility: "visible", transform: "translateX(14px) skewX(18deg)", opacity: 1 }, { visibility: "visible", transform: "translateX(-6px)", opacity: 0.3 }, { visibility: "visible", transform: "none", opacity: 1 }];
      chip.el.animate(on ? frames : frames.reverse(), { duration: 280, easing: "steps(3, jump-none)" });
    }
    const k = Math.max(0, AFFLICT.dizzy - 0.25) / 0.75;
    if (k <= 0 && !swayed) return;
    swayed = k > 0; const t = now / 1000;
    const move = swayed ? `${(Math.sin(t * 1.7) * 14 * k).toFixed(1)}px ${(Math.sin(t * 2.3) * 8 * k).toFixed(1)}px` : "", turn = swayed ? `${(Math.sin(t * 1.3) * 1.4 * k).toFixed(2)}deg` : "";
    // Not the sight, which must stay where the spells go.
    for (const el of swaying) { el.style.translate = move; el.style.rotate = turn; }
  }

  return {
    /** Warnings, shakes and curse chips that are mid-way. */
    clear() {
      for (const a of root.getAnimations({ subtree: true })) if (!(a as CSSAnimation).animationName) a.cancel();
      for (const chip of chips) { chip.on = false; chip.left = -1; chip.el.classList.remove("h-on"); }
      for (const el of swaying) el.style.translate = el.style.rotate = ""; swayed = false;
      shaken = false; amount = 0; dashing = false; jolt.style.transform = jolt.style.opacity = ""; root.style.removeProperty("--hud-split"); root.classList.remove("h-hurt");
    },
    update(dt, game) {
      // Out of the way of the pause menu and the tuning panel.
      panel ??= document.getElementById("tune");
      const away = game.paused || (!!panel && !panel.hidden);
      if (away !== hidden) { hidden = away; root.classList.toggle("h-away", away); }
      if (away) return;
      const now = performance.now();

      if (count !== SPELL.count) slots();
      if (spell !== SPELL.current) choose(spell < 0);

      night = (night + dt) % 86400;
      write(clock, `${two(night / 3600 | 0)}:${two((night / 60 | 0) % 60)}:${two((night | 0) % 60)}`);
      write(bearing, `${String((Math.round(game.heading * 180 / Math.PI + 90) % 360 + 360) % 360).padStart(3, "0")}°`);

      let living = 0;
      for (const t of TARGETS) {
        if (!t.alive) continue;
        living++; seen.add(t);
        if (!wrapped.has(t)) { wrapped.add(t); const struck = t.struck; t.struck = (power, at, from, how) => { hitAt.set(t, performance.now()); struck.call(t, power, at, from, how); }; }
      }
      for (const t of seen) if (!t.alive) {
        seen.delete(t);
        if (now - (hitAt.get(t) ?? -1e9) < 1500) { purged++; purgedSound(); dead.animate([{ transform: "scale(1.9)", opacity: 0.2 }, { transform: "scale(1)", opacity: 1 }], { duration: 320, easing: "steps(5, jump-none)" }); }
      }
      write(alive, two(living)); write(dead, two(purged));
      if (was.get(threat) !== String(living > 0)) { was.set(threat, String(living > 0)); threat.classList.toggle("h-danger", living > 0); write(state, living ? "敵性反応 · HOSTILES" : "反応なし · CLEAR"); }

      const c = Math.round(Math.min(1, Math.max(0, FX.charge)) * 100);
      if (c !== charge) {
        charge = c; arc.style.strokeDashoffset = String(100 - c); write(percent, `${String(c).padStart(3, "0")}%`);
        sight.classList.toggle("h-held", c > 0); sight.classList.toggle("h-half-on", c >= 50); sight.classList.toggle("h-full-on", c >= 100);
      }

      point();
      afflicted(now);

      // The dash: its bar refills, flashes as it comes back, and the display streaks while it lasts.
      const d = (FX as any).dash, stock = Math.max(0, d?.stock ?? 2), full = Math.floor(stock * 100), going = (d?.active ?? 0) > 0;
      if (full !== ready) {
        if (Math.floor(full / 100) > Math.floor(ready / 100)) dash.animate([{ filter: "brightness(4)", transform: "scale(1.18)" }, { filter: "brightness(1)", transform: "none" }], { duration: 420, easing: "ease-out" });
        ready = full; cells.forEach((c, i) => { c.style.transform = `scaleX(${Math.min(1, Math.max(0, stock - i))})`; }); dash.classList.toggle("h-cool", full < 100); write(dashName, full < 100 ? "COOLING" : full >= 200 ? "DASH ×2" : "DASH");
      }
      if (going && !dashing) {
        jolt.animate([{ transform: "none" }, { transform: "scale(1.045, 0.985) skewX(-5deg)", opacity: 0.55, offset: 0.25 }, { transform: "scale(1.02) skewX(2deg)", offset: 0.65 }, { transform: "none" }], { duration: 340, easing: "ease-out" });
        streaks.animate([{ opacity: 0, transform: "scale(0.85)" }, { opacity: 0.8, offset: 0.2 }, { opacity: 0, transform: "scale(1.2)" }], { duration: 380, easing: "ease-out" });
      }
      dashing = going;

      // A hit: a warning from that side, and the whole display jumps and splits its colours while it lasts.
      if (HURT.amount > 0.02 && (HURT.amount > amount + 0.01 || HURT.age < age)) warn();
      amount = HURT.amount; age = HURT.age;
      if (amount > 0.04) {
        if (now >= jitterAt) {
          jitterAt = now + 45; shaken = true;
          const k = Math.min(1.2, amount), jump = () => (Math.random() - 0.5) * 2 * k;
          jolt.style.transform = `translate3d(${(jump() * 9).toFixed(1)}px, ${(jump() * 4).toFixed(1)}px, 0) skewX(${(Math.random() < 0.2 ? jump() * 3 : 0).toFixed(1)}deg)`;
          jolt.style.opacity = Math.random() < 0.14 * k ? "0.35" : "1";
          root.style.setProperty("--hud-split", `${(k * (2 + Math.random() * 4)).toFixed(1)}px`);
          root.classList.add("h-hurt");
        }
      } else if (shaken) { shaken = false; jolt.style.transform = jolt.style.opacity = ""; root.style.removeProperty("--hud-split"); root.classList.remove("h-hurt"); }
    },
  };
}
