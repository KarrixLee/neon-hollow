// The big screens and lit boards of the crossing shine, but their light reaches the street only by rays, and this browser may have
// none. So it is counted once, here, from where each board is, which way it faces, how big and what sort it is, into a picture of
// the light over the street at two heights (SPILL in material.ts, read once a pixel by night). Light goes through houses in it:
// it only goes forward from a board and dies within some tens of metres, so that little of it lands where it should not.
import * as THREE from "three/webgpu";
import { DataUtils } from "three/webgpu";
import { SPILL } from "../material.ts";
import type { Board } from "../screens.ts";

/** How much (0 none), how far it carries (m: half of it is gone by then), and the colour of screens and of boards. */
export const SPILLED = { strength: 0.05, reach: 22, screen: [0.62, 0.72, 1], board: [1, 0.86, 0.7] };

const N = 128, SIZE = 384, HEIGHTS = [2, 18];

export function spill(scene: THREE.Scene, floor: (x: number, z: number) => number, centre: { x: number; z: number }) {
  const ox = centre.x - SIZE / 2, oz = centre.z - SIZE / 2, cell = SIZE / N, data = SPILL.map.image.data as Uint16Array, sum = new Float32Array(N * N * 2 * 3);
  let made = -1;
  function build(boards: Board[]) {
    made = boards.length; sum.fill(0); const r = SPILLED.reach, far = r * 4, d = new THREE.Vector3(); let used = 0;
    for (const b of boards) {
      if (b.broken || b.at.x < ox - far || b.at.z < oz - far || b.at.x > ox + SIZE + far || b.at.z > oz + SIZE + far) continue; used++;
      const c = b.kind === 0 ? SPILLED.screen : SPILLED.board, power = Math.min(400, b.w * b.h) * (b.kind === 0 ? 1 : 0.6) / (r * r);
      const i0 = Math.max(0, Math.floor((b.at.x - far - ox) / cell)), i1 = Math.min(N - 1, Math.ceil((b.at.x + far - ox) / cell)), j0 = Math.max(0, Math.floor((b.at.z - far - oz) / cell)), j1 = Math.min(N - 1, Math.ceil((b.at.z + far - oz) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = ox + (i + 0.5) * cell, z = oz + (j + 0.5) * cell, g = floor(x, z);
        HEIGHTS.forEach((h, k) => {
          d.set(x - b.at.x, g + h - b.at.y, z - b.at.z); const dist = d.length(); if (dist < 0.5) return;
          const ahead = (d.x * b.normal.x + d.y * b.normal.y + d.z * b.normal.z) / dist; if (ahead <= 0) return;
          // Brightest straight before it; less the further, as 1/(1+(d/r)²).
          const e = power * ahead / (1 + (dist / r) ** 2) * Math.max(0, 1 - dist / far), o = ((k * N + j) * N + i) * 3;
          sum[o] += e * c[0]; sum[o + 1] += e * c[1]; sum[o + 2] += e * c[2];
        });
      }
    }
    for (let n = 0; n < N * N * 2; n++) { const o = n * 3; for (let q = 0; q < 3; q++) data[n * 4 + q] = DataUtils.toHalfFloat(Math.min(8, sum[o + q])); data[n * 4 + 3] = DataUtils.toHalfFloat(1); }
    SPILL.map.needsUpdate = true; SPILL.area.value.set(ox, oz, SIZE, used ? SPILLED.strength : 0); return used;
  }
  const boards = () => (scene.getObjectByName("screens")?.userData.boards ?? []) as Board[];
  let last = 0;
  return {
    update(now: number) { if (now - last < 2000) return; last = now; const b = boards(); if (b.length && b.length !== made) build(b); SPILL.area.value.w = made > 0 ? SPILLED.strength : 0; },
    rebuild: () => build(boards()),
  };
}
