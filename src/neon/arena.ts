// Neon Hollow's one arena: the Scramble Crossing at Shibuya. Data, not code: where the player begins, which way they look,
// and the circle they stay inside. Metres, in the city's own x and z (tools/shibuya.json "scramble").
export const ARENA = {
  name: "Shibuya Scramble Crossing",
  /** Where the player stands at the start, and a point they look towards. */
  eye: { x: 24, z: 3357 }, look: { x: -14, z: 3318, up: 7 },
  /** The fight stays inside this circle; past its edge the player is pushed softly back. */
  centre: { x: 2, z: 3338 }, radius: 62,
  /** Night, and a downpour. */
  /** Heavy mist also hides where the release's city ends, about a kilometre out. */
  hour: 21, weather: { cover: 1, rain: 0.95, mist: 7 },
};
