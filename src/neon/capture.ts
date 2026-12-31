// Filming. F9 starts and stops a take: the game is then drawn on a clock of its own, exactly 1/60 s a frame however long
// each frame really takes, and every frame goes into a video (the browser's own H.264 encoder, on the graphics card). The
// video is smooth whatever the frame rate, so every setting can be at its highest. The local server (tools/neon.ts serve)
// writes it to captures/ and wraps it as an .mp4 with ffmpeg. What is HTML (the HUD) is not in it; the hands are.
// A take is 1920×1080 (cut to 16:9 from the middle of the picture and scaled down, which the card's encoder takes); with
// ?capture=native in the address it is the canvas's own size, encoded on the processor (slower, still smooth).
// While a take runs the game goes slower than real time; the mouse is slowed by as much, so a turn looks as it was made.
export const CAPTURE = { on: false, fps: 60, frames: 0, /** How much of a mouse move is taken (game seconds per real second, smoothed). */ look: 1, bitrate: 50e6, /** Real frames a second, for the badge. */ real: 0, /** What of the HTML is drawn into the take as well (the security camera's lettering, drone.ts). */ overlay: undefined as undefined | ((pen: OffscreenCanvasRenderingContext2D, w: number, h: number) => void) };

const realRaf = window.requestAnimationFrame.bind(window), realNow = performance.now.bind(performance);
let offset = 0, queue: FrameRequestCallback[] = [], take = "", sending: Promise<unknown> = Promise.resolve(), batch: Uint8Array[] = [], bytes = 0, badge: HTMLElement | undefined, stopping = false;

function show(text: string, red = true) {
  if (!badge) { badge = document.createElement("div"); badge.style.cssText = "position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:99;font:600 13px/1.3 ui-monospace,monospace;padding:5px 10px;border-radius:6px;background:rgba(0,0,0,.6);pointer-events:none;white-space:pre"; document.body.append(badge); }
  badge.style.color = red ? "#ff5a6a" : "#9fe6ff"; badge.textContent = text; badge.hidden = !text;
}
function send() {
  if (!bytes) return; const body = new Uint8Array(bytes); let at = 0; for (const b of batch) { body.set(b, at); at += b.length; } batch = []; bytes = 0;
  const name = take; sending = sending.then(() => fetch(`/capture?take=${name}`, { method: "POST", body })).catch(e => console.error("capture: could not send", e));
}

export async function startCapture(canvas: HTMLCanvasElement) {
  if (CAPTURE.on || stopping) return;
  if (typeof VideoEncoder === "undefined") { show("Recording needs Chrome's video encoder (not here)"); setTimeout(() => show(""), 4000); return; }
  const native = new URLSearchParams(location.search).get("capture") === "native", fps = CAPTURE.fps, w = native ? canvas.width & ~1 : 1920, h = native ? canvas.height & ~1 : 1080; let config: VideoEncoderConfig | undefined;
  for (const hardware of ["prefer-hardware", "no-preference"]) for (const codec of ["avc1.640034", "avc1.640033", "avc1.4d0034", "avc1.42003e"]) { if (config) break; const c: VideoEncoderConfig = { codec, width: w, height: h, bitrate: CAPTURE.bitrate, framerate: fps, hardwareAcceleration: hardware, latencyMode: "quality", avc: { format: "annexb" } } as VideoEncoderConfig; if ((await VideoEncoder.isConfigSupported(c)).supported) config = c; }
  if (!config) { show(`The encoder cannot take ${w}×${h}`); setTimeout(() => show(""), 4000); return; }
  take = `take-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
  const encoder = new VideoEncoder({ output: chunk => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); batch.push(b); bytes += b.length; if (bytes > 4e6) send(); }, error: e => { console.error("capture:", e); CAPTURE.on = false; } });
  encoder.configure(config);
  // What is encoded: the canvas itself, or the middle 16:9 of it, scaled.
  const scaled = native ? undefined : new OffscreenCanvas(w, h), pen = scaled?.getContext("2d", { alpha: false }); if (pen) pen.imageSmoothingQuality = "high";
  CAPTURE.on = true; CAPTURE.frames = 0; CAPTURE.look = 1;
  // The game's clock is ours from here: a frame is asked for, and we say when it is and when it is drawn.
  let vt = realNow(); offset = 0; performance.now = () => realNow() - offset; window.requestAnimationFrame = cb => { queue.push(cb); return 0; };
  console.log(`capture: ${take}, ${w}×${h} at ${fps} fps, ${config.codec}, ${config.hardwareAcceleration}`);
  let last = realNow();
  while (CAPTURE.on) {
    vt += 1000 / fps; offset = realNow() - vt;
    const calls = queue.splice(0); for (const cb of calls) { try { cb(vt); } catch (e) { console.error(e); } }
    if (calls.length) {
      // Taken from the canvas in the same task in which it was drawn, before it is shown.
      if (pen) { const k = Math.min(canvas.width / w, canvas.height / h), sw = w * k, sh = h * k; pen.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, w, h); CAPTURE.overlay?.(pen, w, h); }
      const frame = new VideoFrame(scaled ?? canvas, { timestamp: Math.round(CAPTURE.frames * 1e6 / fps), duration: Math.round(1e6 / fps), visibleRect: { x: 0, y: 0, width: w, height: h } });
      encoder.encode(frame, { keyFrame: CAPTURE.frames % (fps * 2) === 0 }); frame.close(); CAPTURE.frames++;
    }
    while (encoder.encodeQueueSize > 2) await new Promise(r => setTimeout(r, 1));
    // A real frame between ours, so that the picture is shown and the mouse and keys are read.
    await new Promise<void>(r => realRaf(() => r()));
    const now = realNow(), real = Math.max(1, now - last); last = now; CAPTURE.real += (1000 / real - CAPTURE.real) * 0.1;
    CAPTURE.look += (Math.min(1, Math.max(0.05, (1000 / fps) / real)) - CAPTURE.look) * 0.2;
    const s = CAPTURE.frames / fps; show(`● REC  ${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}  ·  ${CAPTURE.frames} frames  ·  ${CAPTURE.real.toFixed(0)} fps real  ·  F9 stops`);
  }
  // Done: the real clock is given back (the game's own stays as far on as it got, so that it does not jump), and the take is closed.
  stopping = true; window.requestAnimationFrame = realRaf as typeof window.requestAnimationFrame; for (const cb of queue.splice(0)) realRaf(cb);
  show(`■ Saving ${take}…`, false);
  try { if (encoder.state !== "closed") { await encoder.flush(); encoder.close(); } } catch (e) { console.error(e); }
  send(); await sending;
  const r = await fetch(`/capture/done?take=${take}&fps=${fps}`, { method: "POST" }).then(r => r.json()).catch(() => undefined) as { mp4?: string; error?: string } | undefined;
  const said = r?.mp4 ? `Saved ${r.mp4}  (${(CAPTURE.frames / fps).toFixed(1)} s)` : `Saved captures/${take}.h264 (${r?.error ?? "no mp4"})`; console.log("capture:", said);
  show(said, false); setTimeout(() => show(""), 7000); stopping = false;
}
export function stopCapture() { CAPTURE.on = false; }

/** Called once each, by game.ts, right after the next picture is drawn: in the same task, while the canvas still holds it. */
export const AFTER_FRAME: (() => void)[] = [];
/** A still for the game's page (development builds; the dev server saves it as captures/stills/<name>.png): the picture as it is
 *  drawn, cut to `aspect` (16:9 by default) round its middle and scaled to `width` (2560). */
export async function still(canvas: HTMLCanvasElement, name: string, width = 2560, aspect = 16 / 9): Promise<string | undefined> {
  const frame = await new Promise<VideoFrame>(r => AFTER_FRAME.push(() => r(new VideoFrame(canvas, { timestamp: 0 }))));
  const W = frame.displayWidth, H = frame.displayHeight, cw = Math.min(W, H * aspect), ch = cw / aspect, out = new OffscreenCanvas(width, Math.round(width / aspect));
  out.getContext("2d")!.drawImage(frame, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, out.width, out.height); frame.close();
  const blob = await out.convertToBlob({ type: "image/png" }), r = await fetch(`/still?name=${encodeURIComponent(name)}`, { method: "POST", body: blob }).then(r => r.json()).catch(() => undefined);
  return r?.file;
}
