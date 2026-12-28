import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");
const here = import.meta.dirname;
const virtual = resolve(root, "../backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const python = existsSync(virtual) ? virtual : "python";
const read = (path) => readFileSync(resolve(root, path), "utf8");
const mark = "data:image/svg+xml;base64," + readFileSync(join(root, "public/mark.svg")).toString("base64");
const { example, licenses, ...runtime } = JSON.parse(execFileSync(
  python,
  [join(here, "runtime_assets.py")],
  {
    cwd: root, encoding: "utf8", maxBuffer: 30_000_000,
    env: { ...process.env, OTD_DEMO_MODE: "sample", OTD_OPENAI_API_KEY: "" },
  },
));

const bundled = await build({
  root, mode: "portable", configFile: false, envDir: false, publicDir: false, base: "./",
  envPrefix: "OTD_PORTABLE_BUILD_",
  define: { "process.env.NODE_ENV": '"production"' },
  resolve: { alias: {
    "@ocr-core": join(root, "node_modules/tesseract-wasm/dist"),
    "./scan.worker.ts?worker": join(root, "src/garage/scan.worker.ts?worker&inline"),
  } },
  oxc: { jsx: { runtime: "automatic" } },
  build: {
    write: false, target: "es2022", cssCodeSplit: false, assetsInlineLimit: 15_000_000,
    rolldownOptions: {
      input: join(root, "src/main.tsx"),
      output: { format: "es", codeSplitting: false },
      onwarn(warning, report) {
        // This file runs entirely in the client, with no server components.
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        report(warning);
      },
    },
    license: { fileName: "third-party-licenses.md" },
  },
});
const outputs = [bundled].flat().flatMap(({ output }) => output);
const chunks = outputs.filter((item) => item.type === "chunk");
assert.equal(chunks.length, 1, "The portable app must have one JS entry.");
const code = chunks[0].code;
const stylesheet = outputs.find((item) => item.fileName.endsWith(".css")).source.toString();
assert(!/\/api\/agent|\/agent-runs|Send text to OpenAI|OTD_OPENAI_API_KEY|OTD_AUTODEV_API_KEY|\/inventory\/(?:sources|search|recheck)/.test(code));
assert(!outputs.some((item) => item.type === "asset" && !/\.(md|css)$/.test(item.fileName)),
  "Unexpected external runtime assets. The portable file must be self-contained.");
const legal = [
  outputs.find((item) => item.fileName.endsWith(".md")).source,
  "DM Sans", read("node_modules/@fontsource-variable/dm-sans/LICENSE"),
  read("public/scan-notices.txt"), licenses,
].join("\n\n");

// Keep the large OCR and PDF modules compressed at rest. Never generate
// scripts from purchases or from imported files. Only this boot code runs inline.
async function boot() {
  const fail = () => {
    document.getElementById("opening").textContent =
      "Couldn’t open this file. Save it to your computer and open it in a current desktop browser.";
  };
  try {
    const data = document.getElementById("otd-app");
    const zip = Uint8Array.fromBase64 ? new Blob([Uint8Array.fromBase64(data.textContent)]) :
      await (await fetch("data:application/gzip;base64," + data.textContent)).blob();
    data.remove();
    const js = await new Response(zip.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const script = document.createElement("script");
    script.type = "module";
    script.src = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
    script.onload = () => URL.revokeObjectURL(script.src);
    script.onerror = fail;
    document.head.appendChild(script);
  } catch {
    fail();
  }
}

const script = "(" + boot.toString() + ")()";
const hash = createHash("sha256").update(script).digest("base64");
const csp = [
  "default-src 'none'", "img-src data: blob:", "style-src 'unsafe-inline'", "font-src data:",
  "script-src 'sha256-" + hash + "' 'wasm-unsafe-eval' blob:", "worker-src blob:",
  "connect-src data: blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join("; ");
const safe = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
const metadata = legal.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const html = [
  '<!doctype html><html lang="en"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
  '<meta name="theme-color" content="#075c50"><meta name="referrer" content="no-referrer">',
  '<link rel="icon" href="' + mark + '"><title>OutTheDoor · Offline edition</title>',
  "<style>" + stylesheet + "</style></head><body>",
  '<div id="root"><div class="pending" style="margin:auto;width:min(85%,34rem)">',
  '<img alt="OutTheDoor" src="' + mark + '" width="54">',
  '<p id="opening">Opening OutTheDoor… Save this file and open it in a desktop browser with JavaScript enabled.</p></div></div>',
  '<script id="otd-example" type="application/json">' + safe(example) + "</script>",
  '<script id="otd-engine" type="application/json">' + safe(runtime) + "</script>",
  '<script id="otd-app" type="application/octet-stream">' + gzipSync(code).toString("base64") + "</script>",
  '<template id="licenses">' + metadata + "</template>",
  "<script>" + script + "</script></body></html>",
].join("\n");
const destination = join(here, "dist", "OutTheDoor.html");
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(destination, html);
console.log("Built", destination, "(" + (Buffer.byteLength(html) / 1_000_000).toFixed(1) + " MB)");
