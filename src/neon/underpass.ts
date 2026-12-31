// Under the railway's viaduct by the crossing it was black from the street to the deck: the street lamps stand by the roads, and
// those that stand under the viaduct are taller than it. Here the deck gets what such underpasses have, tubes fixed under it,
// as a picture of where the viaduct is (UNDER in material.ts: one look-up per pixel by night) and the tubes themselves as a
// few glowing bars, all made at the start. Where the viaduct is comes from the sleepers of its tracks, as the city brings them.
import * as THREE from "three/webgpu";
import { DataUtils } from "three/webgpu";
import { UNDER } from "../material.ts";

/** How bright the light under the deck is (0 none), its colour, how wide the deck is taken to be either side of a track (m), how far
 *  below the sleepers its underside is (m), how high a track must be over the street to count as on a viaduct (m), and the tubes. */
export const UNDERPASS = { strength: 0.55, half: 7.5, deck: 1.6, over: 3.5, tubes: true, tubeEvery: 9, tubeGlow: 3 };

/** The picture of the viaduct is made in material.ts at this size. */ const N = 192, SIZE = 384, TUBES = 64;

type City = { loaded: number; each(piece: string, f: (x: number, y: number, z: number, turn: number, sx: number) => void): void };

export function underpass(scene: THREE.Scene, city: () => City | undefined, floor: (x: number, z: number) => number, centre: { x: number; z: number }) {
  const ox = centre.x - SIZE / 2, oz = centre.z - SIZE / 2, cell = SIZE / N;
  const cover = new Float32Array(N * N), deck = new Float32Array(N * N), data = UNDER.map.image.data as Uint16Array;
  // The tubes: thin glowing bars across the underside, a fixed pool.
  const bar = new THREE.BoxGeometry(1.6, 0.06, 0.14), glow = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.82, 0.9, 1).multiplyScalar(UNDERPASS.tubeGlow) });
  const tubes = new THREE.InstancedMesh(bar, glow, TUBES); tubes.count = 0; tubes.frustumCulled = false; tubes.visible = false; scene.add(tubes);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  let loaded = -1;
  function build(c: City) {
    loaded = c.loaded; cover.fill(0); deck.fill(0); const spots: [number, number, number, number][] = [];
    c.each("rail.sleeper", (x, y, z, turn) => {
      if (x < ox - 10 || z < oz - 10 || x > ox + SIZE + 10 || z > oz + SIZE + 10) return;
      const g = floor(x, z); if (y - g < UNDERPASS.over) return;
      const under = y - UNDERPASS.deck, r = UNDERPASS.half, i0 = Math.max(0, Math.floor((x - r - ox) / cell)), i1 = Math.min(N - 1, Math.ceil((x + r - ox) / cell)), j0 = Math.max(0, Math.floor((z - r - oz) / cell)), j1 = Math.min(N - 1, Math.ceil((z + r - oz) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(ox + (i + 0.5) * cell - x, oz + (j + 0.5) * cell - z), k = Math.min(1, Math.max(0, (r - d) / 3)); if (k <= 0) continue;
        const n = j * N + i; if (k > cover[n]) cover[n] = k; deck[n] = Math.max(deck[n], under);
      }
      spots.push([x, under, z, turn]);
    });
    for (let n = 0; n < N * N; n++) { data[n * 4] = DataUtils.toHalfFloat(cover[n]); data[n * 4 + 1] = DataUtils.toHalfFloat(deck[n]); data[n * 4 + 2] = 0; data[n * 4 + 3] = DataUtils.toHalfFloat(1); }
    UNDER.map.needsUpdate = true;
    UNDER.area.value.set(ox, oz, SIZE, spots.length ? UNDERPASS.strength : 0);
    // A tube every few metres along the tracks, across them, a hand under the deck.
    const kept: [number, number, number, number][] = [];
    for (const s of spots) if (kept.length < TUBES && kept.every(k => Math.hypot(k[0] - s[0], k[2] - s[2]) > UNDERPASS.tubeEvery)) kept.push(s);
    kept.forEach(([x, y, z, turn], i) => { q.setFromAxisAngle(up, turn); m.compose(p.set(x, y - 0.08, z), q, one); tubes.setMatrixAt(i, m); });
    tubes.count = kept.length; tubes.instanceMatrix.needsUpdate = true; tubes.visible = UNDERPASS.tubes && kept.length > 0;
    return spots.length;
  }
  // The city comes in pieces: look again whenever more of it has come, but not more than once a second.
  let last = 0;
  return {
    update(now: number, night: number) {
      const c = city(); if (c && c.loaded !== loaded && now - last > 1000) { last = now; build(c); }
      UNDER.area.value.w = loaded >= 0 && tubes.count > 0 ? UNDERPASS.strength : 0; tubes.visible = UNDERPASS.tubes && tubes.count > 0 && night > 0.05;
    },
    rebuild() { const c = city(); return c ? build(c) : 0; },
    get tubes() { return tubes.count; },
  };
}
