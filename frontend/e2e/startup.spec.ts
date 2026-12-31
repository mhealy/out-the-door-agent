import { gzipSync } from "node:zlib";
import { expect, test, type Response } from "@playwright/test";

test("the whole production garage stays within the initial script budget", async ({ page }) => {
  const scripts = new Map<string, Response>();
  page.on("response", (response) => {
    // Include static modulepreloads and scripts fetched during startup.
    if (new URL(response.url()).pathname.endsWith(".js")) scripts.set(response.url(), response);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Price gap/ })).toBeVisible();
  test.skip(await page.locator('script[src="/@vite/client"]').count() > 0, "Measure the production bundles only.");
  await page.waitForLoadState("networkidle");
  const sizes = await Promise.all(Array.from(scripts, async ([url, response]) => {
    const body = await response.body();
    return { script: new URL(url).pathname, bytes: body.length, gzip: gzipSync(body, { level: 5 }).length };
  }));
  const report = JSON.stringify(sizes);
  expect(sizes.length).toBeGreaterThan(0);
  // Catch both a single oversized bundle and eager loading spread across files.
  // These checks are independent of CI timing, caches and server compression.
  expect.soft(Math.max(...sizes.map((row) => row.bytes)), report).toBeLessThan(500_000);
  expect.soft(sizes.reduce((n, row) => n + row.bytes, 0), report).toBeLessThan(555_000);
  expect.soft(sizes.reduce((n, row) => n + row.gzip, 0), report).toBeLessThan(175_000);
});
