# Neon Hollow: research notes (2026-12-29)

An original browser tech showcase: spell combat on real Tokyo streets, built on TokyoRT. No story, and no copied designs from any commercial game.

## 1. The key correction: ray tracing is native-only
- In TokyoRT, ray-traced shadows, bounced light and reflections (plus DLSS) run in the **native desktop app**, not the browser.
- The **browser build** uses WebGPU raster rendering: shadow maps that follow the camera, sky light, no street reflections, half-size wall textures, detail up to about 50 m, and dynamic resolution to hold 60 fps. It starts at about 130 MB and streams the rest.
- ThreeRT's HYBRID.md says it "is not a browser library": the hybrid ray tracer runs in a native host (JavaScriptCore with Rust/wgpu).
- Hardware ray tracing isn't in any shipping browser yet. A WGSL ray-query proposal was accepted as a proposal in October 2026, and a Chromium prototype has been mentioned.
- **Honest pitch:** "Runs in the browser on WebGPU, with a ray-traced native build." Use the native build for the hero video.
- Not verified: whether the second half of HYBRID.md mentions browser plans, and browser frame rates on specific GPUs.

## 2. Browser support (WebGPU)
- Chrome and Edge: Windows x64 and macOS since version 113.
- Firefox: Windows since 141, Apple-silicon Macs since 145/147.
- Safari: on by default in macOS 26.
- Sources: https://github.com/gpuweb/gpuweb/wiki/Implementation-Status and https://web.dev/blog/webgpu-supported-major-browsers
- Comparable browser demos:
  - A community port of the UE 5.8 animation sample running in the browser through WASM and WebGPU.
  - PlayCanvas Gaussian splats.
  - three.js WebGPU indie games.
  - None of these are AAA-grade, so a polished demo would stand out.

## 3. ThreeRT hooks useful for gameplay
- `userData.threeRTEffect` marks particles (sprites, points, additive meshes) as effects.
- Emissive surfaces and point/spot/rect lights get traced shadows and light in the native build.
- Up to 8 volume fields (`threeRTVolume`) are available for fog.
- Bloom and tone mapping stay in the three.js chain. Draw UI after tone mapping.
- Call `compileAsync` before first use, because each new material costs about 2 ms of shader preparation (warm up on a loading screen).
- Rapier physics is included, which helps with colliders.

## 4. Effects in three.js r188 WebGPU
- **Post-processing:** use three.js's own `RenderPipeline` with `pass()`, not pmndrs postprocessing (WebGL-only). It includes bloom, `RGBShiftNode` and `ChromaticAberrationNode`.
- **Glitch:** a custom TSL `Fn` that quantizes UVs into blocks, offsets random blocks by a hash of block and time, and adds scanlines.
- **Particles and trails:** three.quarks (MIT, `three.quarks/webgpu`), or TSL compute shaders.
- **Dissolve deaths:** a noise threshold with an emissive edge, plus dust particles and selective bloom through MRT (Codrops "Gommage" tutorial).
- **Rain:** the official example `webgpu_compute_particles_rain`. For wet roads: lower roughness, darker albedo, a puddle mask, and procedural ripple normals.
- **Fog:** height or exponential fog in TSL. The `webgpu_volume_lighting` example is heavier.
- The TSL API changes between releases, so check names against r188.

## 5. Game feel (the hands are the hardest part)
- Key poses per spell: wind-up → fast release → follow-through, kept short because players see them constantly.
- On release:
  - a 2–5° FOV punch that eases back over about 150 ms;
  - rotational screen shake that decays (driven by a "trauma" value);
  - 1–2 overexposed impact frames;
  - 3–5 frames of hit-stop on the enemy.
- Play the sound on the release frame, not when the button is pressed.
- Gesture sources: webcam capture with MediaPipe (most natural), or poses keyed in Blender.
- References: "Juice It or Lose It" (GDC 2012), "The Art of Screenshake", "Juicing Your Cameras With Math" (GDC 2016), and GDC first-person animation talks.

## 6. Assets (check each license before shipping)
- **FPS arms, CC0 (OpenGameArt):** "fps arms rigged only", "Low Poly FPS Rifle and Hands" (glTF), "Low Poly Arms (Rigged)". Avoid "PSX First Person Arms" until its license is clear.
- **Spirits, CC0:** Quaternius Ultimate Monsters, or a simple mesh with a translucent fresnel ghost shader.
- **Mixamo:** free to use in games, but no redistribution of raw files. Its AI/ML terms are unverified.
- **Sound:** Kenney (CC0), Freesound (filter to CC0), Sonniss GDC bundles (royalty-free).

## 7. Blender MCP (optional)
- Package `mcp-for-blender` (formerly `blender-mcp`). Needs Blender 3.0+, Python 3.10+ and uv.
- Windows install:
  1. `winget install --id=astral-sh.uv -e`
  2. `uvx mcp-for-blender setup`
  3. Enable the add-on in Blender and start its server (localhost:9876).
  4. `claude mcp add blender uvx mcp-for-blender` (on Windows you may need the `cmd /c` wrapper).
- Good for basic rigs, simple keyframes and `.glb` export. Weak at weight painting and expressive hand animation.
- Its socket has no authentication, so keep it on localhost and save your work before running scripts.
