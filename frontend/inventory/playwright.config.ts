import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { reporters } from "../e2e/checks";

const python = existsSync("../backend/.venv/bin/python") ? ".venv/bin/python" : "python";
const site = "http://127.0.0.1:5178";
const api = "http://127.0.0.1:8178";
const env = {
  OTD_OPENAI_API_KEY: "", OPENAI_API_KEY: "", OTD_AUTODEV_API_KEY: "",
  OTD_DEMO_MODE: "sample", OTD_AUTODEV_ENABLED: "false", OTD_INVENTORY_CSV: "",
};
const gracefulShutdown = { signal: "SIGTERM" as const, timeout: 5000 };

// Use a unique server and a single worker. The fictional dealership changes
// its price, VIN and stock status between requests in each test.
export default defineConfig({
  reporter: reporters,
  testDir: ".",
  testMatch: "journey.spec.ts",
  timeout: 45_000,
  forbidOnly: !!process.env.CI,
  workers: 1,
  use: {
    baseURL: site,
    launchOptions: { executablePath: process.env.OTD_CHROMIUM },
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: `${python} ../frontend/inventory/server.py`, cwd: "../../backend", url: api + "/health", env, gracefulShutdown },
    {
      command: "vite build --outDir .vite/inventory && vite preview --outDir .vite/inventory --host 127.0.0.1 --port 5178 --strictPort --bypass-lock",
      cwd: "..", url: site, gracefulShutdown,
      env: { ...env, OTD_API_TARGET: api, VITE_PUBLIC_API_URL: "" },
    },
  ],
});
