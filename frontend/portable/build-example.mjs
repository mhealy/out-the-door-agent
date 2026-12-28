import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runnerImport } from "vite";

const here = import.meta.dirname;
const root = resolve(here, "..");
const virtual = resolve(root, "../backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const interpreter = existsSync(virtual) ? virtual : "python";
const env = {
  ...process.env, OTD_DEMO_MODE: "sample", OTD_OPENAI_API_KEY: "", OPENAI_API_KEY: "",
  OTD_INVENTORY_CSV: "", OTD_AUTODEV_ENABLED: "false", OTD_AUTODEV_API_KEY: "",
  OTD_DATABASE_URL: "sqlite://", PYTHONPATH: resolve(root, "../backend"),
};

// Resolve the same TypeScript reader and React components as the app at
// build time. A reader error should fail the build, never yield canned prices.
const read = (path, format = "utf8") => readFileSync(join(root, path)).toString(format);
const font = read("node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2", "base64");
for (const [entry, method, files, name, args] of [
  ["example.tsx", "handout", ["src/garage/sampleOrder.css", "portable/example.css"], "Example", [join(here, "runtime_assets.py"), "--example"]],
  ["search-example.tsx", "searchExample", ["portable/search-example.css"], "Search", [join(here, "search_cases.py")]],
]) {
  const snapshot = execFileSync(interpreter, args, { cwd: root, encoding: "utf8", env });
  const { module: renderer } = await runnerImport(join(here, entry), {
    root, configFile: false, envDir: false, publicDir: false, oxc: { jsx: { runtime: "automatic" } },
  });
  const markup = renderer[method](JSON.parse(snapshot), {
    mark: "data:image/svg+xml;base64," + read("public/mark.svg", "base64"),
    style: [
      `@font-face { font-family: DM; font-weight: 100 1000; src: url(data:font/woff2;base64,${font}); }`,
      ...files.map((file) => read(file)),
    ].join("\n"),
    notices: ["DM Sans", read("node_modules/@fontsource-variable/dm-sans/LICENSE"),
      "Lucide", read("node_modules/lucide-react/LICENSE")].join("\n"),
  });
  const html = "<!doctype html>" + markup;
  assert(!/<script|<iframe|<form|<a\s/i.test(html));
  assert(Buffer.byteLength(html) < 100_000, "Keep the example phone-sized, got " + Buffer.byteLength(html));
  const destination = join(here, "dist", "OutTheDoor-" + name + ".html");
  mkdirSync(join(here, "dist"), { recursive: true });
  writeFileSync(destination, html);
  console.log("Built", destination, "(" + Buffer.byteLength(html) + " bytes)");
}
