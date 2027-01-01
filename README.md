# Neon Hollow - Exorcism

**A first-person spell fight at the Shibuya Scramble Crossing, at night, in pouring rain. It runs in your browser.**

### [▶ Play it on patch](https://patch.gg/play/karrix-leee/neon-hollow)

![Spirit Blade against ghosts at the crossing](docs/img/hero.jpg)

Neon Hollow is a tech showcase, made to show how good a game in a web page can look. You stand in the middle of an empty Scramble Crossing, the screens reflect in the flooded road, and ghosts rise out of the street. You fight them with spells cast from your own hands.

You need a desktop browser with WebGPU and a graphics card. About 60 MB downloads before you can start, and more of the city streams in as you play.

| | |
|---|---|
| ![The crossing in the rain](docs/img/crossing.jpg) | ![Sakura Cards](docs/img/cards.jpg) |
| ![Lightning Arc](docs/img/lightning.jpg) | ![A Shutter Hulk](docs/img/hulk.jpg) |

![A brute closing in](docs/img/brute.jpg)

## Spells

| Key | Spell | What it does |
|---|---|---|
| 1 | **Lightning Arc** | A bolt that also breaks the street: cars burn, hydrants burst, windows shatter. |
| 2 | **Rain Spear** | A spear drawn out of the rain. Time slows while you draw it. |
| 3 | **Sakura Cards** | Flick one card, or hold to fan out five that each find their own target. |
| 4 | **Spirit Blade** | Three cuts in turn, or hold and release a wave of sword qi. Landing hits raises your style rank up to SSS. |

## Ghosts

- **Echoes**, people caught in a frozen moment, who blink from place to place and fire glitch bolts.
- **Hexers**, who poison the street and whisper at your mind.
- **Brutes**, who swing street-sign poles up close.
- **Shutter Hulks**, slow masses of the city's metal, made to be cut.
- **Static Rays**, great rays of light that dive between the buildings.

## Controls

| Input | Action |
|---|---|
| W A S D | Move |
| Shift / Space | Run / jump |
| Q | Dash (two charges) |
| Click | Cast; hold to charge, let go to release |
| 1 to 4, mouse wheel | Choose a spell |
| F / V | Weapon idle / change the hands' look |
| H / C | Frame rate / hide the HUD |
| Esc | Pause |

A controller works too.

## How it works

Neon Hollow is built on TokyoRT, which turns Tokyo's survey data into a streamed 3D city drawn with three.js. The game runs on **WebGPU** in the browser, using raster rendering: shadow maps, reflections, bloom and post-processing. It does not use browser ray tracing, which no browser ships yet.

The city is built from Tokyo survey data, down to the kerbs and signs. The game code adds:
- first-person movement and collision;
- rain, wet surfaces and lighting;
- hands and spells;
- ghosts and their AI;
- camera and screen effects.

## Building it

You need [Node 24](https://nodejs.org) or newer, Git and [Rust](https://rustup.rs). On Windows you also need the [MSVC Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with "Desktop development with C++". A GPU with WebGPU support is needed.

```sh
git clone https://github.com/KarrixLee/neon-hollow-exorcism && cd neon-hollow-exorcism
npm run setup                                                      # engine, packages, models and fonts
npm run data                                                       # Shibuya survey data
KEEP=-2,5,1,8 npm run bake -- shibuya arena --city=city-arena      # the arena
node tools/neon.ts all                                             # build the page and pack the city
node tools/neon.ts serve                                           # http://127.0.0.1:8080
```

The survey data and the baked city are made on your machine and are not in this repository. Baking takes several gigabytes of disk space and several minutes.

## Docs

- [`docs/neon-hollow/research.md`](docs/neon-hollow/research.md): research notes on browser rendering, effects, game feel and assets.
- [`docs/TokyoRT-README.md`](docs/TokyoRT-README.md): TokyoRT's original README, covering how the city is made, the bake steps and more areas.

## Credits and license

- City, engine and tools: [TokyoRT](https://github.com/threert/TokyoRT) and [ThreeRT](https://github.com/meshy-dev/ThreeRT), MIT.
- Neon Hollow's game code is also MIT. See [LICENSE](LICENSE), which keeps TokyoRT's copyright notice.
- The hands are the generic hand of [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles), MIT © 2019 Amazon ([licence](web/neon/hands/LICENSE.md)). Neon Hollow rigs and shades them in code.
- The explosion sounds are from [Kenney's Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds), CC0, by way of patch's asset library ([credits](web/neon/sound/CREDITS.md)). The lightning's crack and thunder are made in the game with Web Audio.
- The ghosts' three bodies are by Patch, made with [MPFB](https://github.com/makehumancommunity/mpfb2) from CC0 MakeHuman parts by the MakeHuman team, spamrakuen and MargaretToigo, CC0, by way of patch's asset library ([credits](web/neon/ghosts/CREDITS.txt)). Neon Hollow strips their textures and draws them as ghosts in code.
- The other sound effects and the music were generated with ElevenLabs for this game.
- City data: © MLIT Project PLATEAU, the Geospatial Information Authority of Japan and © OpenStreetMap contributors.
