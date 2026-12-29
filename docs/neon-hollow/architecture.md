# Neon Hollow: where the game hooks into TokyoRT

Mapped on 2026-12-29, before `npm run setup`. `engine/` (ThreeRT) was still empty, so nothing inside the engine has been checked yet. Paths are relative to the repo root.

## Browser build (our target)
- `npm run play` launches the **native** ray-traced app. We don't use it for the game.
- The browser build is `node tools/web.ts build`. It bundles `web/play/start.ts` and `app.ts` into `web/dist/play/`.
  - `start.ts` checks for WebGPU, sets `VIEW` (`?place=`, `?hour=`), then imports `src/main.ts`.
- There is no local dev server. The steps (from `docs/TokyoRT-README.md`) are:
  1. `node tools/web-pack.ts city web-city` (makes the `*-small.bc7` files).
  2. Optionally `web-deflate.ts` and `web-start.ts`.
  3. `node tools/web.ts build`.
  4. Serve `web/dist` with `web-city` at `/city/3` from a static server that answers Range requests (206).

## Main loop and objects
- `src/town.ts` creates the scene (:40), the camera (:46, FOV 60) and the `HybridRenderer` (:53, raster in the browser).
- The loop is in `src/main.ts:172-199`: `move(dt)`, then `town.frame(dt)`.
  - There is no hook registry. Either add our update before `town.frame`, or write our own entry that calls `Town.load` and `town.frame` (as `src/film.ts` and `src/still.ts` do) and point `start.ts` at it.
- Add objects with `town.scene.add()`.
- Browser sun shadows come only from layer 5 (`RAYS`), so call `mesh.layers.enable(5)` on anything that should cast.
- Node materials compile asynchronously and aren't drawn until they're ready. Warm them up on a loading screen.
- Set `fog: false` on effects. Existing effects use `userData.threeRTComposite = true` and `threeRTTraced = false` (see `src/rain.ts`).
- Light budget: 20 street spots and 6 headlight spots (`src/lamps.ts`). Their shadows are off in the browser.

## Controls and collision (already there)
- `walk()` (`main.ts:126-130`) handles gravity, jumping, kerb steps and a 1.64 m eye height. Pointer lock is at `main.ts:111`, WASD and gamepad in `move()`.
- Collision and queries:
  - `net.height(x,z)` ground height;
  - `floor()` (adds kerbs);
  - `net.top` roof heights;
  - `net.sees()` line of sight;
  - `net.kind` (pavement or crossing);
  - `Walls.push` circle-versus-wall slide (`src/walls.ts`).
- There's no mesh raycast and no Rapier. Use `net.sees` and `Walls` for spells and ghosts.
- For our game: keep walk mode and pointer lock; drop fly mode, rise (G) and the `#bar` buttons.

## Weather and night (already there)
- Night: `?hour=21`. Rain: `VIEW.sky=2` gives rain 0.85, or set the TownOptions `rain`, `cover`, `mist` and `wet`.
- Wet roads (darkening, puddles, ripple rings) are in `src/material.ts:496-505`, using the `world.wet` and `world.rain` uniforms.
- Rain streaks are in `src/rain.ts`.

## Post-processing
- The chain is in `src/picture.ts`:
  - scene pass with MRT and velocity (:26);
  - temporal resolve (:27);
  - exposure and a small bloom (`glow` 0.03, :33);
  - tone curve and grain;
  - `RenderPipeline` (:44).
- Where to add our effects:
  - Bloom: at :33.
  - Motion blur: from the existing velocity texture.
  - Chromatic aberration and glitch: wrap the final vec4 at :44.
- Don't wrap the chain in `Fn` (comment at :36).
- There are **no street reflections** in the browser, only the sky environment map. Our wet-road reflection pass is new work.

## Traffic: we want none
- `VIEW.move = undefined` skips Movers and Flow, which also removes the traffic-light lenses and the far-off lamps.
- `move: {cars:0, people:0}` keeps the signals. Prefer this.
- Keep `bake/flow.ts`, because `web-pack` requires its output.
- Real car models carry brand badges, which is another reason to keep cars off.

## Signs and screens
- Adverts and brands are made up (`bake/signs.ts`, `bake/city/adverts.ts`), and the photos are CC0.
- Station names and survey building names are real place data, which is fine.

## Publishing on Patch (patch.gg): rules that shape the build
From `pch guide`, read 2026-12-29.
- **Self-contained, at most 2 GB in all.** Every script and data file must be in the release, and nothing can load from other hosts, because the content security policy only allows `connect-src 'self'`. The streamed city data therefore ships inside the release.
  - Measure the `web-pack` output for the arena, and shrink the arena box if it's over budget.
- Precompressed `name.ext.gz` and `.br` files are served with Content-Encoding. A single-dot `.gz` is sent as stored, for the game to unpack itself.
- The page is cross-origin isolated, so threads (SharedArrayBuffer) work. Test locally with the COOP/COEP headers from the guide, or with `pch check --serve`.
- Entry point is `index.html` at the top of the release. Use relative asset paths.
- Esc opens a pause menu in the game's own look, which stops the clock. It also opens when pointer lock is let go and on blur. It has Resume, Restart, the controls, volume and sensitivity. Don't build Stop or Fullscreen buttons, because Patch's bar has them.
- Lock the pointer on click (catch the rejection), and pause on `pointerlockchange`.
- Support a controller (first-person games are expected to): standard mapping, deadzone 0.15, rumble on hits.
- Quality: read `window.patch?.quality ?? "high"` and listen for `qualitychange`. Below high, drop shadows, post effects, view distance and particles. Size the canvas by devicePixelRatio, capped at 2.
- Zero console errors, including 404s (give the page a favicon).
- Say on the game's page that it needs WebGPU.
- No webcam unless the recipe declares `"permissions": ["camera"]`. Our MediaPipe gesture capture is a dev tool, so leave it out of the release.
- Play-test with `pch check` before publishing, then use `pch publish`.
