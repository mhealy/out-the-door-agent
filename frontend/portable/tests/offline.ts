import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

export async function loadArtifact(page: Page, name: string) {
  const artifact = new URL("../dist/" + name, import.meta.url);
  const errors: string[] = [];
  const requests: string[] = [];
  const direct = process.env.OTD_PORTABLE_TEST_ORIGIN !== "local";
  const url = direct ? artifact.href : "http://localhost/" + name;
  // Some managed test hosts disallow file URLs. Also support replaying
  // these exact bytes as a document with every network connection offline.
  if (!direct) await page.route(url, route => route.fulfill({ path: fileURLToPath(artifact) }));
  page.on("pageerror", e => errors.push(e.message.slice(0, 160)));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });
  page.context().on("request", req => {
    if (req.url() !== url && /^https?:/.test(req.url())) requests.push(req.url().slice(0, 100));
  });
  await page.goto(url);
  const verify = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  };
  await verify();
  return verify;
}
