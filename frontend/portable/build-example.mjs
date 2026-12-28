import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runnerImport } from "vite";

const here = import.meta.dirname;
const root = resolve(here, "..");
const virtual = resolve(root, "../backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const snapshot = execFileSync(existsSync(virtual) ? virtual : "python", [join(here, "runtime_assets.py"), "--example"], {
  cwd: root, encoding: "utf8", env: { ...process.env, OTD_DEMO_MODE: "sample", OTD_OPENAI_API_KEY: "", OPENAI_API_KEY: "" },
});

// Resolve the same TypeScript reader and React components as the app at
// build time. A reader error should fail the build, never yield canned prices.
const { module: renderer } = await runnerImport(join(here, "example.tsx"), {
  root, configFile: false, envDir: false, publicDir: false, oxc: { jsx: { runtime: "automatic" } },
});
const read = (path, format = "utf8") => readFileSync(join(root, path)).toString(format);
const font = read("node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2", "base64");
const markup = renderer.handout(JSON.parse(snapshot), {
  mark: "data:image/svg+xml;base64," + read("public/mark.svg", "base64"),
  style: [
    `@font-face { font-family: DM; font-weight: 100 1000; src: url(data:font/woff2;base64,${font}); }`,
    read("src/garage/sampleOrder.css"),
    read("portable/example.css"),
  ].join("\n"),
  notices: ["DM Sans", read("node_modules/@fontsource-variable/dm-sans/LICENSE"),
    "Lucide", read("node_modules/lucide-react/LICENSE")].join("\n"),
});

const html = "<!doctype html>" + markup;
assert(!/<script|<iframe|<form|<a\s/i.test(html));
assert(Buffer.byteLength(html) < 100_000, "Keep the example phone-sized.");
const destination = join(here, "dist", "OutTheDoor-Example.html");
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(destination, html);
console.log("Built", destination, "(" + Buffer.byteLength(html) + " bytes)");
