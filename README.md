# Neon Hollow

**A first-person spell fight at the Shibuya Scramble Crossing, at night, in pouring rain. It runs in your browser.**

Neon Hollow is a tech showcase. It's meant to show how stunning a game in a web page can look. There's no story: you stand in the middle of an empty Scramble Crossing, the neon screens reflect in the flooded road, and ghosts rise out of the crosswalks. You fight them with spells cast from your own hands.

> Status: in development. The arena is being set up; gameplay is not playable yet.

## What it will have

- **A real place.** The crossing, Hachiko square and the railway bridge are built from Tokyo survey data by [TokyoRT](https://github.com/threert/TokyoRT), down to the kerbs, signs and cracks in the road.
- **Rain and reflections.** Heavy rain, splashes and puddle ripples, on a mirror-like wet road that reflects every neon screen.
- **Hand-cast spells.** Four spells on keys 1 to 4:
  - **Lightning Arc**
  - **Spirit Flame**
  - **Rain Spear**, which hurls frozen raindrops
  - **Overload**, a charged ultimate that releases all three at once

  Each spell has animated first-person hands, trails, bursts and light that hits the street.
- **Ghosts:**
  - **Static Shards:** fast spirits made of torn neon.
  - **Rainforms:** figures made of falling water, nearly invisible until light hits them.
  - **The Broadcast:** a giant that assembles itself from the static on the crossing's screens.
- **Game feel.** Hit-stop, screen shake, FOV punch, motion blur, chromatic aberration and glitch on big hits.
- **Showcase extras.** An FPS overlay, effect on/off toggles for before/after comparison, a photo mode and slow motion.

## How it works

Neon Hollow is built on TokyoRT, which turns Tokyo's survey data into a streamed 3D city drawn with three.js. The game runs on **WebGPU** in the browser, using raster rendering: shadow maps, reflections, bloom and post-processing. It does not use browser ray tracing, which no browser ships yet.

The game code adds:
- first-person movement and collision;
- rain, wet surfaces and lighting;
- hands and spells;
- ghosts and their AI;
- camera and screen effects.

## Building it

You need [Node 24](https://nodejs.org) or newer, Git and [Rust](https://rustup.rs). On Windows you also need the [MSVC Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with "Desktop development with C++". A GPU with WebGPU support is needed. The minimum hasn't been measured yet; development uses an NVIDIA RTX 3070.

```sh
git clone https://github.com/KarrixLee/neon-hollow && cd neon-hollow
npm run setup                    # engine, packages, models and fonts
npm run data                     # Shibuya and Harajuku survey data
npm run bake -- shibuya crossing # the arena: 64 cells around the Scramble Crossing
npm run play
```

The survey data and the baked city are made on your machine and are not in this repository. The arena is expected to take roughly 9 GB of disk space and several minutes to bake (an estimate from TokyoRT's figures, not yet measured).

## Docs

- [`docs/neon-hollow/research.md`](docs/neon-hollow/research.md): research notes on browser rendering, effects, game feel and assets.
- [`docs/TokyoRT-README.md`](docs/TokyoRT-README.md): TokyoRT's original README, covering how the city is made, the bake steps and more areas.

## Credits and license

- City, engine and tools: [TokyoRT](https://github.com/threert/TokyoRT) and [ThreeRT](https://github.com/meshy-dev/ThreeRT), MIT.
- Neon Hollow's game code is also MIT. See [LICENSE](LICENSE), which keeps TokyoRT's copyright notice.
- The hands are the generic hand of [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles), MIT © 2019 Amazon ([licence](web/neon/hands/LICENSE.md)). Neon Hollow rigs and shades them in code.
- The explosion sounds are from [Kenney's Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds), CC0, by way of patch's asset library ([credits](web/neon/sound/CREDITS.md)). The lightning's crack and thunder are made in the game with Web Audio.
- The ghosts' three bodies are by Patch, made with [MPFB](https://github.com/makehumancommunity/mpfb2) from CC0 MakeHuman parts by the MakeHuman team, spamrakuen and MargaretToigo, CC0, by way of patch's asset library ([credits](web/neon/ghosts/CREDITS.txt)). Neon Hollow strips their textures and draws them as ghosts in code.
- Other third-party assets (models, sounds) will be listed here with their licenses as they are added.
