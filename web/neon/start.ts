// Neon Hollow's page: checks for WebGPU, says so plainly if there is none, then starts the game.
import { loading } from "../../src/neon/menu.ts";
const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
loading(0.02, "LOADING THE GAME");
function sorry(title: string, why: string) { $("#wait").setAttribute("hidden", ""); $("#sorry b").textContent = title; $("#sorry p").textContent = why; $("#sorry").removeAttribute("hidden"); }
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
if (!adapter) sorry("WebGPU is not available", "Neon Hollow needs a browser with WebGPU: a current Chrome or Edge, or Safari 26 and later." + (isSecureContext ? "" : " This page is not served securely (https or localhost), so the browser hides WebGPU from it."));
else {
  addEventListener("unhandledrejection", e => { if (!$("#wait").hasAttribute("hidden")) sorry("The game did not start", String(e.reason?.message ?? e.reason).slice(0, 300)); });
  await import("../../src/neon/game.ts").catch(e => { console.error(e); sorry("The game did not start", String(e?.message ?? e).slice(0, 300)); });
}
export {};
