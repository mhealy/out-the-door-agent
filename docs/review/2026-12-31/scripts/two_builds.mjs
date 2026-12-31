// Serves two builds of the app at one address, one after the other. It shows what a tab does that was open during an update.
//   node two_builds.mjs OLD_DIST OLD_API NEW_DIST NEW_API [PORT]
//   node ../docs/review/2026-12-31/scripts/two_builds.mjs ../old/frontend/dist http://127.0.0.1:8001 frontend/dist http://127.0.0.1:8000 5180
// It starts with the old build. Open http://127.0.0.1:5180/__new or /__old to switch, then open the app in another tab.
import http from "node:http";
import path from "node:path";
import { readFile, stat } from "node:fs/promises";

const [oldDist, oldApi, newDist, newApi, port = "5180"] = process.argv.slice(2);
if (!newApi) { console.error("Needs: OLD_DIST OLD_API NEW_DIST NEW_API [PORT]"); process.exit(2); }
const builds = { old: [path.resolve(oldDist), new URL(oldApi)], new: [path.resolve(newDist), new URL(newApi)] };
let now = "old";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/__old" || url.pathname === "/__new") { now = url.pathname.slice(3); res.end("Serving the " + now + " build. Open the app in another tab.\n"); return; }
  const [dist, api] = builds[now];
  if (url.pathname.startsWith("/api/")) {
    const forward = http.request({ host: api.hostname, port: api.port, path: req.url.slice(4), method: req.method, headers: { ...req.headers, host: api.host } },
      (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
    forward.on("error", () => { res.writeHead(502); res.end("{}"); });
    req.pipe(forward); return;
  }
  let file = path.join(dist, path.normalize(decodeURIComponent(url.pathname)));
  const found = file.startsWith(dist) && await stat(file).then((s) => s.isFile(), () => false);
  // As in frontend/nginx.conf: a missing script answers 404, every other address gets the start page.
  if (!found) { if (url.pathname.startsWith("/assets/")) { res.writeHead(404); res.end("not found"); return; } file = path.join(dist, "index.html"); }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  res.end(await readFile(file));
}).listen(Number(port), "127.0.0.1", () => console.log(`http://127.0.0.1:${port} serves the old build. /__new switches.`));
