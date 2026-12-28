import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { reporters } from "./e2e/checks";

const python = existsSync("../backend/.venv/bin/python") ? ".venv/bin/python" : "python";
const api = "http://127.0.0.1:8174";
const compose = process.env.OTD_TEST_COMPOSE === "1";
const site = compose ? "http://127.0.0.1:5197" : "http://127.0.0.1:5177";

export default defineConfig({
  reporter: reporters,
  testDir: "./e2e",
  globalSetup: "./e2e/check-mode.ts",
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: site,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath: process.env.OTD_CHROMIUM },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: compose ? undefined : [
    {
      command: `${python} ../frontend/e2e/server.py`,
      cwd: "../backend",
      url: api + "/health",
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
      env: { OTD_OPENAI_API_KEY: "", OTD_DEMO_MODE: "sample" },
    },
    {
      command: "npm run e2e:serve",
      url: site,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
      env: { OTD_API_TARGET: api, VITE_PUBLIC_API_URL: "" },
    },
  ],
});
