import type { FullConfig } from "@playwright/test";

export default async function checkMode(config: FullConfig) {
  // Fail before any action if the browser is pointed at a paid instance.
  const root = config.projects[0].use.baseURL;
  const response = await fetch(new URL("/api/capabilities", root), { redirect: "error", signal: AbortSignal.timeout(10_000) });
  const capabilities = await response.json();
  if (!response.ok || capabilities.demo_mode !== "sample" || capabilities.ai_available !== false) {
    throw new Error("Browser tests require an isolated sample server with no OpenAI key.");
  }
  const market = await fetch(new URL("/api/inventory/sources", root), { redirect: "error", signal: AbortSignal.timeout(10_000) });
  const sources = await market.json();
  if (!market.ok || sources.autodev !== false || sources.dealer !== false) {
    throw new Error("Browser tests require a sample server without commercial or partner data.");
  }
}
