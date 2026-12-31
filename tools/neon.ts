// Neon Hollow, as patch serves it.   node tools/neon.ts build | city | size | serve | all
//   build  out/neon: the page (web/neon) and the program (web/neon/start.ts and src), bundled.
//   city   out/neon/city: what a browser reads of the baked city (tools/web-pack.ts, then web-deflate.ts for the large files).
//   size   the release's size by part, against patch's 2 GB.
//   serve  out/neon on http://127.0.0.1:8080 with patch's game host headers, and byte ranges (206) as the city's stream needs.
import { spawnSync } from "node:child_process"; import { appendFileSync, createReadStream, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"; import { createServer } from "node:http"; import { createRequire } from "node:module"; import { extname, join, normalize, relative } from "node:path"; import { brotliDecompressSync } from "node:zlib";
// The release's city: city-arena, baked with  KEEP=-2,5,1,8 npm run bake -- shibuya arena --city=city-arena  (NEON_CITY to choose another).
const root = join(import.meta.dirname, ".."), /* NEON_OUT serves (or builds) another folder: a frozen copy to play while work goes on. */ out = join(root, process.env.NEON_OUT ?? "out/neon"), city = join(root, process.env.NEON_CITY ?? "city-arena"), LIMIT = 2 * 1024 ** 3;
const { build } = createRequire(join(root, "engine/package.json"))("esbuild") as { build(o: object): Promise<{ metafile: { outputs: Record<string, { entryPoint?: string }> } }> };

async function make() {
  if (existsSync(out)) for (const f of readdirSync(out)) if (f !== "city") rmSync(join(out, f), { recursive: true, force: true });
  mkdirSync(join(out, "assets"), { recursive: true });
  const r = await build({ entryPoints: [join(root, "web/neon/start.ts"), /* The hand posing page (pose.html). */ join(root, "src/neon/posepage.ts")], bundle: true, splitting: true, format: "esm", target: "es2022", outdir: join(out, "assets"), entryNames: "[name]-[hash]", chunkNames: "[name]-[hash]", minify: !process.env.NEON_PLAIN, /* NEON_RELEASE=1: the build for patch, without what only development has (src/neon/dev.ts). */ define: { NEON_RELEASE: process.env.NEON_RELEASE ? "true" : "false" }, /* NEON_PLAIN=1: readable, for profiling. */ metafile: true, logLevel: "warning", absWorkingDir: root });
  const start = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith("neon/start.ts"))![0].split("/").pop()!;
  writeFileSync(join(out, "index.html"), readFileSync(join(root, "web/neon/index.html"), "utf8").replace('src="start.js"', `src="assets/${start}"`));
  const posing = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith("neon/posepage.ts"))![0].split("/").pop()!;
  if (process.env.NEON_RELEASE) rmSync(join(out, "pose.html"), { force: true }); else writeFileSync(join(out, "pose.html"), readFileSync(join(root, "web/neon/pose.html"), "utf8").replace('src="posepage.js"', `src="assets/${posing}"`));
  cpSync(join(root, "web/neon/neon.css"), join(out, "neon.css"));
  /* The hands: the WebXR generic hand (MIT, © 2019 Amazon), with its licence. */ cpSync(join(root, "web/neon/hands"), join(out, "hands"), { recursive: true }); /* Sounds: CC0, from Kenney by way of patch's library. */ cpSync(join(root, "web/neon/sound"), join(out, "sound"), { recursive: true });
  /* The ghosts' bodies: CC0 (MakeHuman), from patch's library. */ cpSync(join(root, "web/neon/ghosts"), join(out, "ghosts"), { recursive: true });
  console.log(`out/neon: program ${(bytes(join(out, "assets")) / 1e6).toFixed(2)} MB`);
}
function pack() {
  const to = join(out, "city"), run = (...a: string[]) => { const r = spawnSync(process.execPath, a, { cwd: root, stdio: "inherit" }); if (r.status) throw new Error(`${a[0]} failed`); };
  rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
  run(join(root, "tools/web-pack.ts"), city, to, "--without", "tesla,crown");
  // No traffic and nobody on foot (src/neon/game.ts gives no `move`): the movers stay out of the release.
  run(join(root, "tools/web-deflate.ts"), city, to, "near", "far", "side", "afar", "whole", "index", "kit");
  for (const f of ["movers.bin", "movers.json"]) rmSync(join(to, f), { force: true });
  // web-pack stores the small files as Brotli for a server that sends them with Content-Encoding: br. patch serves a file as
  // stored unless its name ends in .br, so they go in plain (about 70 MB more), and any static server can serve them.
  const list = JSON.parse(readFileSync(join(to, "list.json"), "utf8")) as Record<string, { br: boolean; stored: number; bytes: number }>;
  for (const [name, f] of Object.entries(list)) if (f.br && existsSync(join(to, name))) { writeFileSync(join(to, name), brotliDecompressSync(readFileSync(join(to, name)))); f.br = false; f.stored = f.bytes; }
  writeFileSync(join(to, "list.json"), JSON.stringify(list));
}
function bytes(p: string): number { if (!existsSync(p)) return 0; const s = statSync(p); return s.isDirectory() ? readdirSync(p).reduce((a, f) => a + bytes(join(p, f)), 0) : s.size; }
function size() {
  const all = bytes(out), parts = readdirSync(join(out, "city")).map(f => [f, bytes(join(out, "city", f))] as const).sort((a, b) => b[1] - a[1]).slice(0, 12);
  for (const [f, b] of parts) console.log(`${(b / 1e6).toFixed(1).padStart(9)} MB  city/${f}`);
  console.log(`release ${(all / 1e9).toFixed(2)} GB of patch's 2 GB (${(100 * all / LIMIT).toFixed(0)} %)${all > LIMIT ? " — TOO BIG" : ""}`);
}
function serve() {
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wasm": "application/wasm", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".wav": "audio/wav" };
  // patch's game host headers, from its guide (pch guide, "Play-test it first").
  const headers = { "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline' blob: https://fonts.googleapis.com; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes", /* Local only: lets the page take a CPU profile of itself (JS Self-Profiling). */ "Document-Policy": "js-profiling" };
  // Filming (src/neon/capture.ts): the page sends a take's video in pieces, and when it is done, ffmpeg wraps it as an .mp4.
  const captures = join(process.cwd(), "captures");
  const capture = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, url: URL) => {
    const take = url.searchParams.get("take") ?? ""; if (!/^take-[\w-]+$/.test(take)) { res.writeHead(400).end("bad take"); return; } mkdirSync(captures, { recursive: true }); const raw = join(captures, `${take}.h264`);
    if (url.pathname === "/capture") { const parts: Buffer[] = []; req.on("data", d => parts.push(d)); req.on("end", () => { appendFileSync(raw, Buffer.concat(parts)); res.writeHead(200).end("ok"); }); return; }
    const fps = Math.max(1, Math.min(240, Number(url.searchParams.get("fps")) || 60)), mp4 = join(captures, `${take}.mp4`);
    const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-fflags", "+genpts", "-r", String(fps), "-i", raw, "-c", "copy", "-movflags", "+faststart", mp4], { encoding: "utf8" });
    const ok = r.status === 0 && existsSync(mp4); if (ok) rmSync(raw); console.log(ok ? `capture: ${mp4}` : `capture: ffmpeg failed: ${r.error?.message ?? r.stderr}`);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(ok ? { mp4 } : { error: r.error?.message ?? r.stderr?.slice(0, 200) }));
  };
  const server = createServer((req, res) => {
    { const url = new URL(req.url ?? "/", "http://x"); if (req.method === "POST" && (url.pathname === "/capture" || url.pathname === "/capture/done")) { capture(req, res, url); return; }
      /* A still (src/neon/capture.ts, NEON_STILL): one picture of the game, as a PNG, into captures/stills. */
      if (req.method === "POST" && url.pathname === "/still") { const name = url.searchParams.get("name") ?? ""; if (!/^[\w-]{1,60}$/.test(name)) { res.writeHead(400).end("bad name"); return; } const dir = join(captures, "stills"); mkdirSync(dir, { recursive: true }); const parts: Buffer[] = []; req.on("data", d => parts.push(d)); req.on("end", () => { const file = join(dir, `${name}.png`); writeFileSync(file, Buffer.concat(parts)); console.log(`still: ${file}`); res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ file })); }); return; } }
    let path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^([/\\])+/, ""); if (path === "" || path.endsWith("/") || path.endsWith("\\")) path += "index.html";
    const file = join(out, path); if (relative(out, file).startsWith("..") || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404, headers).end("Not found"); return; }
    const total = statSync(file).size, type = types[extname(file).toLowerCase()] ?? "application/octet-stream", m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (m) { const a = m[1] ? +m[1] : total - +m[2], b = m[1] && m[2] ? Math.min(+m[2], total - 1) : total - 1; if (a > b || a >= total) { res.writeHead(416, { ...headers, "Content-Range": `bytes */${total}` }).end(); return; } res.writeHead(206, { ...headers, "Content-Type": type, "Content-Range": `bytes ${a}-${b}/${total}`, "Content-Length": b - a + 1, "Cache-Control": "no-cache" }); createReadStream(file, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { ...headers, "Content-Type": type, "Content-Length": total, "Cache-Control": "no-cache" }); createReadStream(file).pipe(res);
  });
  /* HOST=10.10.10.1 serves it to another machine on that network as well; by default only this PC sees it. */
  const host = process.env.HOST || "127.0.0.1";
  let port = Number(process.env.PORT) || 8080; server.on("error", (e: NodeJS.ErrnoException) => { if (e.code !== "EADDRINUSE" || process.env.PORT) throw e; server.listen(++port, host); });
  server.on("listening", () => console.log(`Neon Hollow: http://${host}:${port}/`)); server.listen(port, host);
}
const what = process.argv[2];
if (what === "build" || what === "all") await make(); if (what === "city" || what === "all") pack(); if (what === "size" || what === "all") size(); if (what === "serve") serve();
if (!["build", "city", "size", "serve", "all"].includes(what)) { console.error("node tools/neon.ts build | city | size | serve | all"); process.exitCode = 2; }
