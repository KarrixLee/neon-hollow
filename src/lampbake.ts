// The light of the street lamps that are no lights, baked seen from above. A lamp is in the bake by as much as its light is
// not lit: so it is lit from as far as it is known, and nothing changes when it becomes a light.
import * as THREE from "three/webgpu";
import { If, attribute, cameraPosition, clamp, dot, float, length, max, mix, normalize, positionGeometry, pow, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";

type N = any;
/** The cone of a street lamp, as the lights and the bake have it. */
export const CONE = { angle: 1.25, penumbra: 0.9 };
export const WARM = 0xffc48a, WHITE = 0xe8efff;
/** The square of ground that is baked, in metres on a side and in texels, and the height over the ground at which light on walls is taken. */
const SIDE = 512, TEXELS = 1024, WALL = 1.8, /** Lamps in one bake at most. */ POSTS = 2048, /** Farther to the side than this no lamp's cone meets the ground or the lower walls. */ WIDE = 30;
/* Half floats: red the warm lamps' light on level ground, green the white ones', blue and alpha the way (x, z) that light comes on a wall. */
const target = new THREE.RenderTarget(TEXELS, TEXELS, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
export const BAKED = {
  /** The tuning panel's "Baked lamp light". */ strength: uniform(1), /** 1 while there is a bake. */ on: uniform(0),
  /** How much the wet ground shines with it, against the matte light. */ shine: uniform(1), /** Its corner, x and z, and its side. */ region: uniform(new THREE.Vector4(0, 0, SIDE, 0)),
};
const warm = new THREE.Color(WARM), white = new THREE.Color(WHITE), lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** What one lamp puts on the ground at `xz` (its height `gy`), in the bake's four numbers: the same falloff as three's spot light. */
function share(lamp: N, power: N, isWarm: N, xz: N, gy: N): N {
  const inner = Math.cos(CONE.angle * (1 - CONE.penumbra)), outer = Math.cos(CONE.angle);
  const from = (y: N): [N, N] => {
    const d: N = lamp.xyz.sub(vec3(xz.x, y, xz.y)), r: N = max(length(d), 0.1), way: N = d.div(r), cut: N = clamp(r.div(lamp.w).pow(4).oneMinus(), 0, 1);
    return [power.mul(smoothstep(outer, inner, way.y)).mul(cut.mul(cut)).div(max(r.mul(r), 0.01)), way];
  };
  const [e, l] = from(gy), [w, m] = from(gy.add(WALL)), up: N = e.mul(max(l.y, 0));
  return vec4(up.mul(isWarm), up.mul(isWarm.oneMinus()), m.xz.mul(w).mul(mix(float(lum(white)), float(lum(warm)), isWarm)));
}

/** How much of the bake counts at `p`, `off` metres from the eye: farther than lamps are sure to be known, or outside the square, the old glow serves. */
export function bakedCover(p: N, off: N): N {
  const q: N = p.xz.sub(BAKED.region.xy).div(SIDE).sub(0.5).abs(), edge: N = smoothstep(0.5, 0.45, max(q.x, q.y));
  return edge.mul(smoothstep(160, 100, off)).mul(BAKED.on);
}

/** Irradiance from the baked lamps at `p` with normal `n`, the ground under it at `gy`. To be called inside a shader's function. */
export function bakedLight(p: N, n: N, gy: N): N {
  const light: N = vec3(0).toVar(), uvb: N = p.xz.sub(BAKED.region.xy).div(SIDE);
  If((BAKED.on as N).greaterThan(0).and(max(uvb.x.sub(0.5).abs(), uvb.y.sub(0.5).abs()).lessThan(0.5)), () => {
    const s: N = (texture(target.texture, uvb) as N).level(0).toVar();
    const lit: N = vec3(warm.r, warm.g, warm.b).mul(s.x).add(vec3(white.r, white.g, white.b).mul(s.y)), tint: N = lit.div(max(dot(lit, vec3(0.2126, 0.7152, 0.0722)), 1e-4));
    // Level ground gets what was baked for it, a wall what comes its way. Nothing above the lamps is lit by them.
    const level: N = clamp(n.y, 0, 1), high: N = p.y.sub(gy), under: N = mix(smoothstep(8, 3, high), smoothstep(3.5, 1.2, high), level);
    light.assign(max(lit.mul(n.y).add(tint.mul(dot(n.xz, s.zw))), 0).mul(under).mul(BAKED.strength));
  });
  return light;
}

/** The shine of the baked lamps on wet level ground at `p` (normal `n`, roughness `rough`), as light that leaves it toward the eye: on wet asphalt by night
 *  that is most of what a lamp shows, and without it a lamp's pool would still come on as it became a light. Where the light comes from is
 *  guessed: from high up, leaning the way the bake says the lamps stand. The highlight is broad, so the guess does not show far off. */
export function bakedShine(p: N, n: N, gy: N, rough: N): N {
  const shine: N = vec3(0).toVar(), uvb: N = p.xz.sub(BAKED.region.xy).div(SIDE);
  If((BAKED.on as N).greaterThan(0).and(n.y.greaterThan(0.7)).and(max(uvb.x.sub(0.5).abs(), uvb.y.sub(0.5).abs()).lessThan(0.5)), () => {
    const s: N = (texture(target.texture, uvb) as N).level(0).toVar(), lit: N = vec3(warm.r, warm.g, warm.b).mul(s.x).add(vec3(white.r, white.g, white.b).mul(s.y));
    const side: N = s.zw.div(max(length(s.zw), 1e-4)), l: N = normalize(vec3(side.x.mul(0.7), 1, side.y.mul(0.7))), v: N = normalize(cameraPosition.sub(p)), h: N = normalize(l.add(v));
    // GGX, as three's lights have it, but never as sharp as still water: where the lamp truly is is not known.
    const r: N = max(rough, 0.3), a2: N = r.mul(r).mul(r).mul(r), nh: N = clamp(dot(n, h), 0, 1), d: N = nh.mul(nh).mul(a2.sub(1)).add(1), D: N = a2.div(d.mul(d).mul(Math.PI));
    const F: N = pow(clamp(dot(v, h), 0, 1).oneMinus(), 5).mul(0.96).add(0.04), nv: N = max(dot(n, v), 0.05), low: N = smoothstep(1.5, 0.3, p.y.sub(gy));
    shine.assign(lit.mul(D).mul(F).div(nv.mul(4 * 0.76)).mul(low).mul(BAKED.strength).mul(BAKED.shine));
  });
  return shine;
}

export type Burning = { at: THREE.Vector3; power: number; reach: number; warm: boolean };
export class LampBake {
  private readonly lamp = new THREE.InstancedBufferAttribute(new Float32Array(POSTS * 4), 4); private readonly kind = new THREE.InstancedBufferAttribute(new Float32Array(POSTS * 2), 2);
  private readonly geometry = new THREE.InstancedBufferGeometry(); private readonly mesh: THREE.Mesh; private readonly camera = new THREE.OrthographicCamera(); private readonly clear = new THREE.Color();
  private readonly renderer: THREE.WebGPURenderer; private posts: readonly Burning[] = []; private fresh = false;
  /** How much of each post's light is lit as a light, as it was last drawn. */
  private readonly taken = new Map<Burning, number>(); private readonly now = new Map<Burning, number>();
  /** `ground`: the ground's height at a place, as a node. */
  constructor(renderer: THREE.WebGPURenderer, ground: (p: N) => N) {
    this.renderer = renderer; const quad = new THREE.PlaneGeometry(2, 2); this.geometry.index = quad.index; this.geometry.setAttribute("position", quad.attributes.position); this.geometry.setAttribute("lamp", this.lamp); this.geometry.setAttribute("kind", this.kind);
    // A square under each lamp, as wide as its light goes, added to what the others put there.
    const material = new THREE.NodeMaterial(), lamp: N = attribute("lamp", "vec4"), kind: N = attribute("kind", "vec2"), xz: N = lamp.xz.add((positionGeometry as N).xy.mul(lamp.w.min(WIDE))), to: N = xz.sub(BAKED.region.xy).div(SIDE);
    material.vertexNode = vec4(to.x.mul(2).sub(1), float(1).sub(to.y.mul(2)), 0, 1);
    const place: N = xz.toVarying("vBaked"); material.fragmentNode = share(lamp, kind.x, kind.y, place, ground(vec3(place.x, 0, place.y)).x);
    Object.assign(material, { transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }); material.fog = false;
    this.mesh = new THREE.Mesh(this.geometry, material); this.mesh.frustumCulled = false; this.mesh.onBeforeRender = () => {}; this.mesh.userData.threeRTMeshlets = false;
  }
  /** Other lamps, or another square, round `x, z`: the next `draw` bakes them. */
  set(posts: readonly Burning[], x: number, z: number) {
    this.posts = posts.slice(0, POSTS); BAKED.region.value.set(x - SIDE / 2, z - SIDE / 2, SIDE, 0); this.fresh = true;
    this.posts.forEach((p, i) => this.lamp.setXYZW(i, p.at.x, p.at.y, p.at.z, p.reach)); this.lamp.needsUpdate = true; this.geometry.instanceCount = this.posts.length;
  }
  /** Once a frame: `slots` are the lamps that are lights, and by how much each is lit. Draws only when something has changed. */
  draw(slots: readonly { post?: Burning; on: number }[]) {
    const { now, taken } = this; now.clear(); for (const s of slots) if (s.post && s.on > 0) now.set(s.post, s.on);
    let changed = this.fresh || now.size !== taken.size; if (!changed) for (const [p, on] of now) if (taken.get(p) !== on) { changed = true; break; }
    if (!changed) return;
    this.fresh = false; taken.clear(); for (const [p, on] of now) taken.set(p, on);
    this.posts.forEach((p, i) => this.kind.setXY(i, p.power * (1 - (now.get(p) ?? 0)), p.warm ? 1 : 0)); this.kind.needsUpdate = true;
    const r = this.renderer, was = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear; r.getClearColor(this.clear as any); r.setRenderTarget(target); r.setClearColor(0x000000, 0); r.clear(); r.autoClear = false; if (this.posts.length) r.render(this.mesh, this.camera); r.autoClear = auto; r.setRenderTarget(was); r.setClearColor(this.clear, alpha);
    BAKED.on.value = 1;
  }
}
