// Neon Hollow in a window of its own, on ThreeRT's hybrid host: ray traced, and without a browser.
//   npm run neon:native [-- <options>]     builds out/neon-native and opens it
//   --size 1536x864     the window, in Windows' logical pixels (at 125 % scaling that is 1920x1080). F11: the whole screen.
//   --build-only        no window          --no-build   opens what was built
//   --build-host        compiles the program anew (cargo), also given with --with-dlss, --with-fsr or --with-oidn
//   NEON_CITY           the baked city (default: city-arena, as for tools/neon.ts)
// The engine's program (at 7db9baf) panics in the middle of a fight, in wgpu's compaction of ray structures. The fix is
// tools/neon-native-host.patch: apply it in engine/ (git apply ../tools/neon-native-host.patch) and give --build-host,
// or put a program built with it in out/neon-host, which is taken before the engine's.
// Other options go to the program (--quality, --upscaler, --render-scale, --target-fps, --present-mode, --timeout …).
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { node, root, run } from "./step.ts";

const words = process.argv.slice(2), take = (w: string) => { const i = words.indexOf(w); if (i >= 0) words.splice(i, 1); return i >= 0; };
const buildOnly = take("--build-only"), noBuild = take("--no-build"), sdks = ["--with-dlss", "--with-fsr", "--with-oidn"].filter(take), buildHost = take("--build-host") || sdks.length > 0;
if (!words.includes("--size")) words.push("--size", "1536x864");
const engine = join(root, "engine"), city = resolve(root, process.env.NEON_CITY ?? "city-arena"), out = join(root, "out/neon-native"), site = join(out, "site"), app = join(out, sdks.length ? "app-vendor" : "app");
const program = join(app, "threert-hybrid.exe"), own = join(root, "out/neon-host"), ready = existsSync(join(own, "threert-hybrid.exe")) ? own : join(engine, "out/hybrid");

/** What the game reads, laid out as the web release has it. The city is linked, not copied: it is gigabytes. */
function stage() {
  if (!existsSync(join(city, "world.json"))) { console.error(`${join(city, "world.json")} is missing: npm run data, then KEEP=-2,5,1,8 npm run bake -- shibuya arena --city=city-arena (or set NEON_CITY)`); process.exit(1); }
  rmSync(site, { recursive: true, force: true }); mkdirSync(join(site, "city"), { recursive: true });
  // No traffic and nobody on foot (src/neon/game.ts gives no `move`).
  for (const f of readdirSync(city)) if (!f.startsWith("movers.")) try { linkSync(join(city, f), join(site, "city", f)); } catch { copyFileSync(join(city, f), join(site, "city", f)); }
  for (const d of ["hands", "sound", "ghosts"]) cpSync(join(root, "web/neon", d), join(site, d), { recursive: true });
  cpSync(join(root, "web/neon/neon.css"), join(site, "neon.css"));
  // The page is only markup here: the program runs the entry itself.
  writeFileSync(join(site, "index.html"), readFileSync(join(root, "web/neon/index.html"), "utf8").replace(/\s*<script[^>]*><\/script>/, ""));
}

if (!noBuild) {
  stage();
  // The program itself does not depend on the game: one that the engine has built already is taken as it is.
  const reuse = !buildHost && existsSync(join(ready, "threert-hybrid.exe"));
  node("the program", "cli/threert.ts", ["build", "--renderer", "hybrid", "--entry", join(root, "web/neon/start.ts"), "--html", join(site, "index.html"), "--assets", site, "--out", app, ...sdks, ...(reuse ? ["--js-only"] : [])], { cwd: engine });
  if (reuse) for (const f of readdirSync(ready)) if (/\.(exe|dll)$/i.test(f)) copyFileSync(join(ready, f), join(app, f));
}
if (!buildOnly) run("Neon Hollow", program, words, { cwd: app });
