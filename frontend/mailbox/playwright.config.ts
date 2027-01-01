import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { reporters } from "../e2e/checks";

const python = existsSync("../backend/.venv/bin/python") ? ".venv/bin/python" : "python";
const api = "http://127.0.0.1:8182";
const site = "http://127.0.0.1:5182";
const gracefulShutdown = { signal: "SIGTERM" as const, timeout: 5000 };

// One buyer and one temporary database. The test uses both desktop and phone
// widths during the same purchase. Do not record keys or mail in traces.
export default defineConfig({
  reporter: reporters,
  testDir: ".",
  testMatch: "journey.spec.ts",
  timeout: 90_000,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: site,
    viewport: { width: 1366, height: 900 },
    launchOptions: { executablePath: process.env.OTD_CHROMIUM },
    trace: "off",
  },
  webServer: [
    { command: python + " ../frontend/mailbox/server.py", cwd: "../../backend", url: api + "/health", gracefulShutdown },
    {
      command: "vite build --outDir .vite/mailbox && vite preview --outDir .vite/mailbox --host 127.0.0.1 --port 5182 --strictPort --bypass-lock",
      cwd: "..", url: site, gracefulShutdown, env: { OTD_API_TARGET: api, VITE_PUBLIC_API_URL: "" },
    },
  ],
});
