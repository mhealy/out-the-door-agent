import { defineConfig } from "@playwright/test";
import { reporters } from "../e2e/checks";

export default defineConfig({
  reporter: reporters,
  testDir: "./tests",
  workers: 2,
  forbidOnly: !!process.env.CI,
  timeout: 85_000,
  expect: { timeout: 15_000 },
  use: {
    offline: true,
    launchOptions: { executablePath: process.env.OTD_CHROMIUM },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
