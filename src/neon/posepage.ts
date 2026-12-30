// The hand posing page (pose.html): one of the game's hand poses, held still on a plain backdrop, its joints dragged by dots on
// the hand itself. The same rig, pose code and card as the game's (hands.ts, cards.ts), and the same saved values as the F2
// panel (tune.ts), so what is posed here is what the game shows.
import * as THREE from "three/webgpu";
import { BRACE, GRAB, HANDS, THUMB_REST, holdHand, loadHands, type CardPose, type Hand } from "./hands.ts";
import { ARROW_DRAW, ARROW_FIT, ARROW_NOCK, BOW, BOW_AXES, BOW_GRIP, BOW_HOLD, BOW_STATE, arrowPlace, bowAxes, bowMeshes, fistAt, pinchAt } from "./bow.ts";
import { uniform } from "three/tsl";
import { CARD_FAN, CARD_GRAB, CARD_HIGH, CARD_KEYS, fanPivot, heldCard } from "./cards.ts";
import { followSaved, isHand, loadPoses, LOOK, POSE_STORE, poseJSON, savedJSON, POSES, STORE, write, plain, type Pose } from "./tune.ts";

type Posed = CardPose & { joints: number[][]; splay: number[]; swing: number; off?: THREE.Vector3 };
const DIGITS = ["Thumb", "Index", "Middle", "Ring", "Pinky"], JOINTS = ["base", "middle", "tip"], DEG = Math.PI / 180;
/* The card's first, the fan before all; poses added later go to the end. */
const ORDER = ["cardFan", "cardHold", "cardCock", "cardThrow", "cardFollow", "cardChest", "cardSweep", "cardToss", "cardCatch", "cardTwirl", "cardBack", "grab", "spearGrab", "bowHold", "arrowNock", "arrowDraw", "bowRelease", "push", "brace"];
const LEFT = ["cardCatch", "cardTwirl", "brace", "bowHold"];
/* The bow and arrow's own numbers, typed in beside the pose: [heading, the vector, step]. */
const defaults = loadPoses();
const list = POSES.map((p, i) => ({ name: p[0], title: p[1], pose: p[2], fields: p[3], i })).filter(p => isHand(p.fields) && !p.name.startsWith("sword")).sort((a, b) => ((ORDER.indexOf(a.name) + 1) || 99) - ((ORDER.indexOf(b.name) + 1) || 99));
let current = list[0];
const posed = () => current.pose as unknown as Posed;
const look = { ...LOOK, ...(() => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } })() } as typeof LOOK;
HANDS.apart = look.handsApart; HANDS.reach = look.handsReach; HANDS.size.value = look.handsSize; HANDS.bright.value = 1.1;

if (!navigator.gpu) { document.body.textContent = "This page needs a browser with WebGPU."; throw new Error("no WebGPU"); }
const renderer = new THREE.WebGPURenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(0x05070d); renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement); await renderer.init();
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(72, 1, 0.01, 20), canvas = renderer.domElement;
/* A faint grid below the hands and one behind: 5 cm squares, to judge angles by. */
for (const [y, z, tilt] of [[-0.45, -0.4, 0], [-0.05, -1, Math.PI / 2]]) { const g = new THREE.GridHelper(1.6, 32, 0x17405c, 0x0f2436); g.position.set(0, y, z); g.rotation.x = tilt; g.renderOrder = -1; g.onBeforeRender = () => {}; g.frustumCulled = false; scene.add(g); }
const [L, R] = await loadHands(); scene.add(L.group, R.group);
const cards = [0, 1, 2, 3, 4].map(i => { const m = heldCard(990 + i); scene.add(m); return m; });

// ---------------------------------------------------------------- the hand and its card

const v = () => new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const wristR = v(), wristL = v(), rightAt = v(), rightUp = v(), rightN = v(), along = v(), up = v(), t1 = v(), t2 = v(), t3 = v(), palm = v(), basis = new THREE.Matrix4(), spin = new THREE.Quaternion(), euler = new THREE.Euler();
const tips = [0, 1, 2, 3, 4].map(v);
const hand = (): Hand => (LEFT.includes(current.name) ? L : R);
const wristOf = (at: THREE.Vector3, out: THREE.Vector3) => out.set(at.x * HANDS.apart, at.y, at.z * HANDS.reach);
/** Stands a card with its long side along `u` and its face to `n` (as cards.ts does). */
function stand(u: THREE.Vector3, n: THREE.Vector3, out: THREE.Quaternion) { t1.copy(u).normalize(); t2.copy(n).addScaledVector(t1, -n.dot(t1)).normalize(); t3.crossVectors(t1, t2); out.setFromRotationMatrix(basis.makeBasis(t3, t1, t2)); }
type Place = { offset: THREE.Vector3; rot: THREE.Vector3; size: number };
function adjust(c: THREE.Object3D, p: Place) {
  c.position.addScaledVector(t1.set(1, 0, 0).applyQuaternion(c.quaternion), p.offset.x).addScaledVector(t1.set(0, 1, 0).applyQuaternion(c.quaternion), p.offset.y).addScaledVector(t1.set(0, 0, 1).applyQuaternion(c.quaternion), p.offset.z);
  c.quaternion.multiply(spin.setFromEuler(euler.set(p.rot.x * DEG, p.rot.y * DEG, -p.rot.z * DEG)));
}
/** The card or fan where the game has it in this pose (cards.ts's grip and hand, at rest at that moment; the eye at the origin). */
function layCards() {
  const name = current.name, fan = name === "cardFan", keys = { cardCock: CARD_KEYS.cock, cardThrow: CARD_KEYS.throw, cardChest: CARD_KEYS.chest, cardSweep: CARD_KEYS.sweep, cardToss: CARD_KEYS.toss, cardBack: CARD_KEYS.back, cardCatch: CARD_KEYS.catch, cardTwirl: CARD_KEYS.twirl } as Record<string, Place>;
  const n = fan ? 5 : name === "cardHold" || keys[name] ? 1 : 0;
  cards.forEach((c, i) => { c.visible = i < n; }); if (!n) return;
  const h = hand(); h.tips.forEach((b, i) => b.getWorldPosition(tips[i]));
  if (name === "cardCatch" || name === "cardTwirl") {
    const c = cards[0]; rightN.copy(tips[1]).negate().normalize(); rightAt.copy(tips[1]).addScaledVector(Y, name === "cardTwirl" ? 0.012 : CARD_HIGH * 0.3);
    if (name === "cardTwirl") c.quaternion.setFromUnitVectors(t1.set(0, 0, 1), t2.copy(Y).addScaledVector(rightN, 0.45).normalize()); else stand(Y, rightN, c.quaternion);
    c.position.copy(rightAt); adjust(c, keys[name]); c.scale.setScalar(keys[name].size); return;
  }
  const g = CARD_GRAB, pinch = fan ? 1 : 0, mean = v(); for (const t of tips) mean.addScaledVector(t, 0.2);
  palm.copy(h.wristRest).applyMatrix4(h.group.matrixWorld).lerp(t1.copy(h.palmRest).applyMatrix4(h.group.matrixWorld), g.ball.x).lerp(mean, g.ball.y).addScaledVector(t2.copy(h.p).transformDirection(h.group.matrixWorld), g.ball.z * (HANDS.size.value as number));
  fanPivot(palm, tips, t1.set(0, 0, 0), t3);
  rightAt.lerpVectors(tips[1], tips[2], 0.5).lerp(palm, 0.08).lerp(t3, pinch);
  along.copy(h.f).transformDirection(h.group.matrixWorld); rightUp.copy(Y).lerp(along, g.follow * (1 - pinch)).normalize();
  rightN.copy(rightAt).negate().normalize().addScaledVector(X, -0.22).normalize(); rightUp.addScaledVector(rightN, -rightUp.dot(rightN)).normalize();
  const sweep = name === "cardChest" || name === "cardSweep";
  for (let i = 0; i < n; i++) {
    const c = cards[i], turn = (i - (n - 1) / 2) * CARD_FAN.angle * DEG;
    if (sweep) {
      /* The sweep's card lies flat along the fingers. */ up.copy(Y).addScaledVector(rightN, 0.55).normalize(); up.addScaledVector(along, -up.dot(along)).normalize();
      stand(along, up, c.quaternion); c.position.copy(rightAt).addScaledVector(along, CARD_HIGH * 0.3);
    } else {
      up.copy(rightUp).applyAxisAngle(rightN, -turn); stand(up, rightN, c.quaternion); c.position.copy(rightAt).addScaledVector(up, CARD_HIGH * g.lift).addScaledVector(rightN, i * 0.0016);
      adjust(c, fan ? CARD_FAN.card : g.card);
    }
    const key = keys[name]; if (key) adjust(c, key);
    c.scale.setScalar(fan ? CARD_FAN.card.size : name === "cardToss" || name === "cardBack" ? key.size : g.card.size * (name === "cardCock" ? key.size : 1));
  }
}
function arrange() {
  const p = posed(), brace = current.name === "brace";
  const bowed = BOW_POSES.includes(current.name);
  L.group.visible = hand() === L || bowed; R.group.visible = hand() === R || brace || bowed;
  if (bowed) {
    // Both hands on the bow: the pose being edited in its own hand, the other as it goes with it.
    const hold = BOW_HOLD as unknown as CardPose, right = (current.name === "bowHold" ? ARROW_NOCK : p) as unknown as CardPose;
    holdHand(L, hold, wristOf(hold.at, wristL)); holdHand(R, right, wristOf(right.at, wristR));
  } else if (brace) {
    const s = HANDS.size.value as number, g = GRAB as unknown as CardPose; wristOf(g.at, wristR); holdHand(R, g, wristR);
    holdHand(L, p, wristOf(t1.copy(g.at).addScaledVector(BRACE.off, s), wristL));
  } else holdHand(hand(), p, wristOf(p.at, hand() === L ? wristL : wristR));
  layCards(); layBow();
}

// ---------------------------------------------------------------- the rain bow

/* The bow, its string and the arrow, shown with the bow's poses, where the game would have them. */
const BOW_POSES = ["bowHold", "arrowNock", "arrowDraw", "bowRelease"];
const bow = bowMeshes(uniform(new THREE.Color(0x1420a0)), uniform(new THREE.Color(0x3a4cff)), uniform(new THREE.Color(0xc8b8ff))); scene.add(bow.mesh);
const string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v(), v(), v()]), new THREE.LineBasicNodeMaterial({ color: 0xd8d0ff, depthTest: false }));
const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 10).translate(0, 0.5, 0), new THREE.MeshBasicNodeMaterial({ color: 0x8a7cff, depthTest: false, transparent: true, opacity: 0.85 }));
const point = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.045, 10), new THREE.MeshBasicNodeMaterial({ color: 0xf0ecff, depthTest: false, transparent: true }));
for (const o of [string, shaft, point]) { o.renderOrder = 1002; o.frustumCulled = false; scene.add(o); }
const nocked = v(), aimed = v();
function layBow() {
  const name = current.name, on = BOW_POSES.includes(name), draw = name === "arrowDraw" ? 1 : 0, loosed = name === "bowRelease";
  bow.mesh.visible = string.visible = on; shaft.visible = point.visible = on && !loosed; if (!on) return;
  BOW_STATE.draw = draw; BOW_STATE.loose = 9;
  fistAt(L, HANDS.size.value as number, BOW_STATE.grip); pinchAt(R, BOW_STATE.nock);
  const A = bowAxes(); bow.update(camera, 1, 0, draw, performance.now() / 1000, A, 1);
  /* The mesh is built in the eye's space, which here is the world's. */ bow.mesh.matrix.identity(); bow.mesh.matrixWorldNeedsUpdate = true;
  arrowPlace(draw, nocked, aimed);
  const tipAt = (side: number) => { const H = BOW.length / 2, y = side * H * (1 - 0.07 * BOW.bend * draw), z = (BOW.brace + 0.16 * H) * (1 + 0.75 * BOW.bend * draw) - H * (0.16 * (1 - 0.6 * draw)); return v().copy(A.origin).addScaledVector(A.y, y).addScaledVector(A.z, z); };
  const at = string.geometry.getAttribute("position") as THREE.BufferAttribute, ends = [tipAt(1), loosed ? v().copy(BOW_AXES.braced) : nocked, tipAt(-1)];
  ends.forEach((p, i) => at.setXYZ(i, p.x, p.y, p.z)); at.needsUpdate = true;
  shaft.position.copy(nocked); shaft.quaternion.setFromUnitVectors(Y, aimed); shaft.scale.set(1, BOW.arrow, 1);
  point.position.copy(nocked).addScaledVector(aimed, BOW.arrow); point.quaternion.copy(shaft.quaternion);
}

// ---------------------------------------------------------------- the view

const view = { game: false, target: v(), turn: 0, lift: 0, far: 0.32 };
const middle = (out: THREE.Vector3) => { const h = hand(); out.set(0, 0, 0); for (const j of h.fingers[1]) out.add(j.b.getWorldPosition(t1)); return out.divideScalar(3); };
/** From the eye's side, close on the hand. */
function frameHand() { arrange(); view.game = false; middle(view.target); view.target.y += 0.015; t2.copy(view.target).negate(); view.turn = Math.atan2(t2.x, t2.z); view.lift = Math.asin(t2.y / t2.length()); view.far = current.name === "cardFan" ? 0.36 : 0.3; }
function aim() {
  const w = innerWidth, h = innerHeight;
  if (view.game) { camera.position.set(0, 0, 0); camera.quaternion.identity(); camera.fov = 72; camera.clearViewOffset(); }
  else {
    camera.fov = 50; camera.position.set(Math.sin(view.turn) * Math.cos(view.lift), Math.sin(view.lift), Math.cos(view.turn) * Math.cos(view.lift)).multiplyScalar(view.far).add(view.target); camera.lookAt(view.target);
    /* Centred between the two side panels. */ camera.setViewOffset(w, h, (280 - 210) / 2, 0, w, h);
  }
  camera.aspect = w / h; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}
const resize = () => renderer.setSize(innerWidth, innerHeight); addEventListener("resize", resize); resize();

// ---------------------------------------------------------------- dots on the joints

type Pick = { d: number; k: number };
const dotsBox = document.querySelector<HTMLElement>("#dots")!, tip = document.querySelector<HTMLElement>("#tip")!;
const dot = () => dotsBox.appendChild(document.createElement("i"));
const dots = DIGITS.flatMap((_, d) => JOINTS.map((__, k) => ({ d, k, el: dot(), x: 0, y: 0 }))), wristDot = { el: dot(), x: 0, y: 0 }; wristDot.el.className = "wrist";
const boneOf = (d: number, k: number) => (d ? hand().fingers[d - 1][k] : hand().thumb[k]).b;
function screen(p: THREE.Vector3) { p.project(camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; }
let selected: Pick | undefined, hover: Pick | "wrist" | undefined;
const same = (a: Pick | "wrist" | undefined, d: number, k: number) => !!a && a !== "wrist" && a.d === d && a.k === k;
function placeDots() {
  for (const o of dots) { const s = screen(boneOf(o.d, o.k).getWorldPosition(t1)); o.x = s.x; o.y = s.y; o.el.style.left = `${s.x}px`; o.el.style.top = `${s.y}px`; o.el.className = same(selected, o.d, o.k) ? "sel" : same(hover, o.d, o.k) ? "hover" : ""; }
  const h = hand(), s = screen(t1.copy(h.wristRest).applyMatrix4(h.group.matrixWorld)); wristDot.x = s.x; wristDot.y = s.y; wristDot.el.style.left = `${s.x}px`; wristDot.el.style.top = `${s.y}px`; wristDot.el.className = hover === "wrist" ? "wrist hover" : "wrist";
}
function under(x: number, y: number): Pick | "wrist" | undefined {
  let best: Pick | "wrist" | undefined, near = 13;
  for (const o of dots) { const d = Math.hypot(o.x - x, o.y - y) - (same(selected, o.d, o.k) ? 2 : 0); if (d < near) { near = d; best = { d: o.d, k: o.k }; } }
  if (Math.hypot(wristDot.x - x, wristDot.y - y) < near) best = "wrist";
  return best;
}
const label = (p: Pick) => `${DIGITS[p.d]}: ${JOINTS[p.k]}`;
const r3 = (x: number) => Math.round(x * 1000) / 1000, clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const readout = (p: Pick) => { const q = posed(); return `${label(p)} · bend ${q.joints[p.d][p.k].toFixed(2)}${p.k ? "" : p.d ? ` · splay ${q.splay[p.d].toFixed(2)}` : ` · swing ${q.swing.toFixed(2)} · sideways ${q.splay[0].toFixed(2)}`}`; };

// ---------------------------------------------------------------- saving, undo

type Step = { name: string; before: any; after: any };
const undone: Step[] = [], done: Step[] = [];
let before: string | undefined;
const save = () => localStorage.setItem(POSE_STORE, savedJSON());
const begin = () => { before ??= JSON.stringify(plain(current.pose)); };
function end() {
  if (before === undefined) return; const after = JSON.stringify(plain(current.pose));
  if (after !== before) { done.push({ name: current.name, before: JSON.parse(before), after: JSON.parse(after) }); if (done.length > 200) done.shift(); undone.length = 0; save(); }
  before = undefined; refresh();
}
const edit = (change: () => void) => { begin(); change(); end(); };
function travel(from: Step[], to: Step[], side: "before" | "after") {
  const step = from.pop(); if (!step) return; const p = list.find(x => x.name === step.name)!;
  if (p !== current) choose(p); write(p.pose, step[side]); to.push(step); save(); refresh();
}
const undo = () => travel(done, undone, "before"), redo = () => travel(undone, done, "after");
addEventListener("storage", e => { if (e.key === POSE_STORE) { followSaved(e.newValue); refresh(); } });

// ---------------------------------------------------------------- the panels

const $ = <K extends keyof HTMLElementTagNameMap>(tag: K, into: HTMLElement, text = "") => { const e = into.appendChild(document.createElement(tag)); e.textContent = text; return e; };
const press = (into: HTMLElement, text: string, act: (b: HTMLButtonElement) => void) => { const b = $("button", into, text); b.type = "button"; b.addEventListener("click", () => { act(b); b.blur(); }); return b; };
const poses = document.querySelector<HTMLElement>("#poses")!, side = document.querySelector<HTMLElement>("#side")!;
$("h2", poses, "Pose");
const buttons = list.map(p => press(poses, p.title.replace("Sakura Cards", "Cards"), () => choose(p)));
function choose(p: (typeof list)[number]) { current = p; selected = undefined; buttons.forEach((b, i) => b.classList.toggle("on", list[i] === p)); if (view.game) arrange(); else frameHand(); refresh(); }

const viewBar = $("div", side); viewBar.className = "bar";
press(viewBar, "Game view", () => { view.game = true; }); press(viewBar, "Close up", () => frameHand());
const joint = $("div", side), wristBox = $("div", side), bowBox = $("div", side);
const bar = () => { const d = $("div", side); d.className = "bar"; return d; };
const history = bar(), undoButton = press(history, "Undo", undo), redoButton = press(history, "Redo", redo);
const resets = bar();
const resetFinger = press(resets, "Reset finger", () => edit(() => {
  const d = selected!.d, q = posed(), base = defaults[current.i];
  q.joints[d].splice(0, 3, ...base.joints[d]); q.splay[d] = base.splay[d];
  if (d) q.curl[d - 1] = base.curl[d - 1]; else { q.swing = base.swing; q.thumb = base.thumb; q.across = base.across; }
}));
press(resets, "Reset pose to default", () => edit(() => write(current.pose, defaults[current.i])));
press(bar(), "Copy pose", b => { const text = JSON.stringify({ [current.name]: plain(current.pose as Pose) }); void navigator.clipboard?.writeText(text).then(() => { b.textContent = "Copied"; }, () => { b.textContent = "Copy failed: see the console"; console.log(text); }); setTimeout(() => { b.textContent = "Copy pose"; }, 1500); });
$("h2", side, "Controls");
for (const line of ["Drag a dot: down bends, up straightens.", "Any dot, sideways: spread that finger (thumb: swing to palm; with Ctrl: thumb sideways).", "Shift: fine.", "Yellow square or Alt-drag: move the hand. Ctrl-drag the square: turn it.", "Arrows: move; PageUp / PageDown: nearer, farther.", "Drag empty space: orbit. Wheel: zoom. Double-click: reset view.", "Ctrl+Z / Ctrl+Y: undo, redo."]) $("p", side, line);

let puts: (() => void)[] = [];
function field(into: HTMLElement, text: string, get: () => number, set: (x: number) => void, step = 0.01) {
  const row = $("label", into); $("span", row, text); const input = $("input", row); input.type = "number"; input.step = String(step);
  input.addEventListener("change", () => { const x = Number(input.value); if (input.value !== "" && Number.isFinite(x)) edit(() => set(x)); else put(); });
  const put = () => { if (document.activeElement !== input) input.value = String(r3(get())); }; put(); puts.push(put);
}
let shown = "";
/** The arrow (in the right hand's pinch) and the bow (in the left fist): their offsets, saved as the F2 panel saves them. */
function bowFields() {
  bowBox.textContent = ""; if (!BOW_POSES.includes(current.name)) return;
  const set = (change: () => void) => { change(); save(); };
  const three = (title: string, get: () => THREE.Vector3, names: string[], step: number) => {
    $("h2", bowBox, title);
    (["x", "y", "z"] as const).forEach((a, i) => { const row = $("label", bowBox); $("span", row, names[i]); const input = $("input", row); input.type = "number"; input.step = String(step);
      input.addEventListener("change", () => { const x = Number(input.value); if (input.value !== "" && Number.isFinite(x)) set(() => { get()[a] = x; }); });
      const put = () => { if (document.activeElement !== input) input.value = String(r3(get()[a])); }; put(); puts.push(put); });
  };
  const place = (title: string, at: { pos: THREE.Vector3; rot: THREE.Vector3 }) => { three(title + " (m)", () => at.pos, ["x", "y", "z"], 0.005); three(title + " turn (degrees)", () => at.rot, ["Tilt", "Turn", "Roll"], 1); };
  if (current.name !== "arrowDraw") place("Arrow at nock", ARROW_FIT.nock); else place("Arrow at full draw", ARROW_FIT.full);
  place("Bow in the grip", BOW_GRIP);
  const row = $("label", bowBox); $("span", row, "Cant (degrees)"); const cant = $("input", row); cant.type = "number"; cant.value = String(BOW_GRIP.cant);
  cant.addEventListener("change", () => set(() => { BOW_GRIP.cant = Number(cant.value) || 0; })); puts.push(() => { if (document.activeElement !== cant) cant.value = String(BOW_GRIP.cant); });
  const copies = $("div", bowBox); copies.className = "bar";
  for (const [label, key, what] of [["Copy arrow", "arrowFit", ARROW_FIT], ["Copy bow grip", "bowGrip", BOW_GRIP]] as const) press(copies, label, b => { const text = JSON.stringify({ [key]: plain(what as unknown as Pose) }); void navigator.clipboard?.writeText(text).then(() => { b.textContent = "Copied"; }, () => { console.log(text); }); setTimeout(() => { b.textContent = label; }, 1500); });
}
function refresh() {
  const q = posed(), p = selected, key = `${current.name} ${p?.d} ${p?.k}`;
  undoButton.disabled = !done.length; redoButton.disabled = !undone.length; resetFinger.disabled = !p;
  if (key !== shown) {
    shown = key; puts = []; joint.textContent = ""; wristBox.textContent = "";
    $("h2", joint, p ? label(p) : "Joint: click a dot");
    if (p) {
      field(joint, "Bend (rad)", () => posed().joints[p.d][p.k], x => { posed().joints[p.d][p.k] = x; });
      if (!p.k) {
        if (p.d) field(joint, "Splay (+ to thumb)", () => posed().splay[p.d], x => { posed().splay[p.d] = x; });
        else { field(joint, "Swing to palm", () => posed().swing, x => { posed().swing = x; }); field(joint, "Sideways (+ out)", () => posed().splay[0], x => { posed().splay[0] = x; }); }
      }
      if (p.d) field(joint, "Whole finger curl", () => posed().curl[p.d - 1], x => { posed().curl[p.d - 1] = x; });
      else { field(joint, "Whole thumb curl", () => posed().thumb, x => { posed().thumb = x; }); field(joint, "Thumb across palm", () => posed().across, x => { posed().across = x; }); }
    }
    const at = q.off ? "off" : "at";
    $("h2", wristBox, q.off ? "Wrist from the right wrist (m)" : "Wrist (m)");
    for (const a of ["x", "y", "z"] as const) field(wristBox, a, () => posed()[at]![a], x => { posed()[at]![a] = x; }, 0.005);
    $("h2", wristBox, "Turn (degrees)");
    (["x", "y", "z"] as const).forEach((a, i) => field(wristBox, ["Tilt", "Turn", "Roll"][i], () => posed().rot[a], x => { posed().rot[a] = x; }, 1));
    bowFields();
  }
  for (const put of puts) put();
}

// ---------------------------------------------------------------- the mouse and the keys

type Drag = { kind: "joint" | "move" | "turn" | "orbit"; x: number; y: number; sign: number };
let drag: Drag | undefined;
/** Which way the digit's tip goes across the screen as a value rises: so that it follows the mouse. */
function way(d: number, set: (by: number) => void) {
  const x = () => { arrange(); return screen(hand().tips[d].getWorldPosition(t2)).x; };
  const a = x(); set(0.05); const b = x(); set(-0.05); return b - a < 0 ? -1 : 1;
}
canvas.addEventListener("pointerdown", e => {
  if (e.button !== 0) return; canvas.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur();
  const hit = under(e.clientX, e.clientY);
  if (hit === "wrist") drag = { kind: e.ctrlKey ? "turn" : "move", x: e.clientX, y: e.clientY, sign: 1 };
  else if (hit) {
    selected = hit; const q = posed(), d = hit.d;
    const sign = d ? way(d, by => { q.splay[d] += by; }) : e.ctrlKey ? way(0, by => { q.splay[0] += by; }) : way(0, by => { q.swing += by; });
    drag = { kind: "joint", x: e.clientX, y: e.clientY, sign }; refresh();
  } else drag = { kind: e.altKey ? "move" : "orbit", x: e.clientX, y: e.clientY, sign: 1 };
  if (drag.kind !== "orbit") begin();
});
canvas.addEventListener("pointermove", e => {
  if (!drag) { hover = under(e.clientX, e.clientY); canvas.style.cursor = hover ? "grab" : "default"; showTip(e, hover); return; }
  const fine = e.shiftKey ? 0.2 : 1, dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (!dx && !dy) return;
  const q = posed();
  if (drag.kind === "joint") {
    const { d, k } = selected!;
    q.joints[d][k] = clamp(q.joints[d][k] + dy * 0.008 * fine, -1.2, 2);
    if (dx) { /* Sideways on any dot of a finger spreads that finger (at its base). */ const by = dx * 0.005 * fine * drag.sign; if (d) q.splay[d] = clamp(q.splay[d] + by, -1.4, 1.4); else if (e.ctrlKey) q.splay[0] = clamp(q.splay[0] + by, -1.2, 1.2); else q.swing = clamp(q.swing + by, -1.5, 1.5); }
  } else if (drag.kind === "move") {
    const depth = -t1.copy(hand() === L ? wristL : wristR).applyMatrix4(camera.matrixWorldInverse).z, per = 2 * depth * Math.tan(camera.fov * DEG / 2) / innerHeight * fine;
    t2.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(dx * per).addScaledVector(t3.set(0, 1, 0).applyQuaternion(camera.quaternion), -dy * per);
    const at = q.off ?? q.at, s = q.off ? HANDS.size.value as number : HANDS.apart; at.x += t2.x / s; at.y += t2.y / (q.off ? s : 1); at.z += t2.z / (q.off ? s : HANDS.reach);
  } else if (drag.kind === "turn") { q.rot.y += dx * 0.4 * fine; q.rot.x += dy * 0.4 * fine; }
  else { if (view.game) { frameHand(); } view.turn -= dx * 0.008; view.lift = clamp(view.lift + dy * 0.008, -1.45, 1.45); return; }
  save(); refresh(); if (drag.kind === "joint") showTip(e, selected);
});
const release = () => { if (!drag) return; drag = undefined; end(); };
canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", release);
canvas.addEventListener("pointerleave", () => { if (!drag) { hover = undefined; tip.hidden = true; } });
function showTip(e: MouseEvent, p: Pick | "wrist" | undefined) {
  tip.hidden = !p; if (!p) return; tip.textContent = p === "wrist" ? "Wrist: drag to move, Ctrl-drag to turn" : readout(p); tip.style.left = `${e.clientX + 16}px`; tip.style.top = `${e.clientY + 12}px`;
}
canvas.addEventListener("wheel", e => { e.preventDefault(); if (view.game) frameHand(); view.far = clamp(view.far * Math.exp(e.deltaY * 0.001), 0.1, 1.5); }, { passive: false });
canvas.addEventListener("dblclick", e => { if (!under(e.clientX, e.clientY)) frameHand(); });
addEventListener("keydown", e => {
  if (e.target instanceof HTMLInputElement) return;
  if ((e.ctrlKey || e.metaKey) && (e.code === "KeyZ" || e.code === "KeyY")) { e.preventDefault(); if (e.code === "KeyY" || e.shiftKey) redo(); else undo(); return; }
  const move = ({ ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] } as Record<string, number[]>)[e.code];
  if (!move) return; e.preventDefault(); const by = e.shiftKey ? 0.001 : 0.005;
  edit(() => { const q = posed(), at = q.off ?? q.at; at.x += move[0] * by; at.y += move[1] * by; at.z += move[2] * by; });
});

choose(current); frameHand();
renderer.setAnimationLoop(() => { arrange(); aim(); renderer.render(scene, camera); placeDots(); });
/* For testing. */ (globalThis as any).POSE = { view, dots, hand, THUMB_REST, posed, refresh, pivot: rightAt, palm, choose: (name: string) => choose(list.find(p => p.name === name)!), pose: () => plain(current.pose as Pose) };
