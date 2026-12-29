# Hand motion: numbers and sources

The research behind the hand motion in `src/neon/hands.ts`. Values marked (est.) are estimates from geometry, not measurements.

## Moving

- **Steps per second.**
  - Walking: about 2.0 Hz at 1.3–1.9 m/s (2.35 Hz at 1.87 m/s).
  - Jogging at about 3 m/s: 2.6–2.8 Hz.
  - Running: 2.75–3.25 Hz.
  - The game walks at 3.2 m/s and sprints at 6.5 m/s, so it uses 2.2 Hz and 3.1 Hz.
- **Arm swing and the legs.**
  - The arms swing once per stride, the opposite way to the legs.
  - Each hand is furthest forward when the other foot strikes the ground (Yegian 2019).
  - Arm swing is mostly passive, so it catches up with a change of pace about a step later (Pontzer 2009).
- **Elbow bend.** About 35° walking and about 92° running, with a wide spread between people (Yegian, Tucker, Gillinov & Lieberman, JEB 2019).
- **Body bob.**
  - About 5 cm walking and 8–9 cm running, once per step (Herman 2014).
  - The head counters most of it (Pozzo 1990), and games use 30–60% of it for comfort.
- **Jumping.**
  - At takeoff the arms swing forward and up.
  - On landing the body dips as deep as the landing was hard, reaching the bottom after about 0.15–0.25 s.

## Hands

- **Relaxed resting curl** (Neff & Seidel 2006), as bends at the knuckle / middle joint / tip joint:

  | Finger | Knuckle | Middle joint | Tip joint |
  |---|---|---|---|
  | Index | 40° | 50° | 35° |
  | Middle | 42° | 50° | 38° |
  | Ring | 42° | 50° | 38° |
  | Pinky | 29° | 42° | 40° |

  - The thumb's base is spread 42° and bent 28°.
- **Joint coupling.** The tip joint bends about ⅔ as much as the middle joint (Lin, Wu & Huang 2000).
- **Joint limits** (Bullock 2012).
  - Knuckles bend about 90° and bend back 30–40°.
  - Middle joints bend more than 90° and barely bend back.
  - Tip joints can be pushed back up to 30°.
- **Settling.**
  - Fingers relax over about 0.4 s, and the wrist over about 0.45 s.
  - Stagger the joints and fingers by 30–60 ms each (est.).

## Games

- **Overwatch** (GDC 2017, Matt Boehm).
  - Additive layers driven by springs.
  - Damping about 0.5 of critical, tuned per hero.
- **Titanfall.**
  - Keep view bob subtle.
  - The landing spring's depth follows the height of the fall.
  - Tilts start early so the player can anticipate them.
- **Common practice.**
  - Bob is a figure 8: side to side once per stride, up and down once per step, with a little noise.
  - Breathing at rest is 12–18 breaths a minute.
  - When a sprint stops, the hands swing forward briefly, then recover.
  - Sway is strongest left-right, then up-down, then roll.

## Our choices

- **Anime sprint.** The user asked for an exaggerated sprint with flat knife hands instead of fists.
  - Each hand chops up into view and holds at the top of the swing.
  - The swing is quick through the middle, using `snap`.

## Sources

- [Neff & Seidel 2006](https://www.cs.ucdavis.edu/~neff/papers/amdo_06_NeffSeidel.pdf)
- [Pontzer 2009](https://dash.harvard.edu/server/api/core/bitstreams/7312037c-83b3-6bd4-e053-0100007fdf3b/content)
- [Yegian dissertation](https://dash.harvard.edu/server/api/core/bitstreams/e0b446bc-6e94-458d-a283-10bf68bd1c31/content)
- [Bullock 2012](https://www.eng.yale.edu/grablab/pubs/Bullock_BIOROB2012.pdf)
- [Arm swing in human locomotion (Wikipedia)](https://en.wikipedia.org/wiki/Arm_swing_in_human_locomotion)
- [Hanley, biomechanics of distance running](https://eprints.leedsbeckett.ac.uk/id/eprint/7491/6/TheBiomechanicsOfDistanceRunningAM-HANLEY.pdf)
- [Overwatch GDC talk](https://www.gdcvault.com/play/1024319/)
- [Titanfall interview](https://www.gamedeveloper.com/design/designer-interview-getting-i-titanfall-i-s-controls-just-right)
- [MocapOnline first-person animation guide](https://mocaponline.com/blogs/mocap-news/first-person-animation-guide)
- [sreitich FPP animation](https://sreitich.github.io/fpp-animation)
