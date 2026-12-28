import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { reporters } from "../e2e/checks";

const python = existsSync("../backend/.venv/bin/python") ? ".venv/bin/python" : "python";
const site = "http://127.0.0.1:5187";
const api = "http://127.0.0.1:8174";
const env = { OTD_OPENAI_API_KEY: "", OPENAI_API_KEY: "", OTD_DEMO_MODE: "sample" };
const gracefulShutdown = { signal: "SIGTERM" as const, timeout: 5000 };

// Both transports run on loopback, with no external account or service.
export default defineConfig({
  reporter: reporters,
  testDir: ".",
  testMatch: "delivery.spec.ts",
  globalSetup: "../e2e/check-mode.ts",
  timeout: 35_000,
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
    { command: `${python} ../frontend/e2e/server.py`, cwd: "../../backend", url: api + "/health", env, gracefulShutdown },
    { command: `${python} -m app.assistant --inbox ${site}`, cwd: "../../backend", port: 8189, env, gracefulShutdown },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5187 --strictPort --bypass-lock",
      cwd: "..", url: site, gracefulShutdown,
      env: { ...env, OTD_API_TARGET: api, VITE_PUBLIC_API_URL: "" },
    },
  ],
});
