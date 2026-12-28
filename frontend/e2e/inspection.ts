import AxeBuilder from "@axe-core/playwright";
import { expect, type BrowserContext, type Page } from "@playwright/test";

export async function photographedQuote(context: BrowserContext, reply: string) {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 1220, height: 680 });
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><pre style="font:36px/1.65 Arial,sans-serif;padding:48px;background:white"></pre>');
    const text = page.locator("pre");
    await text.evaluate((node, value) => { node.textContent = value; }, reply);
    return await text.screenshot({ type: "jpeg", quality: 93 });
  } finally { await page.close(); }
}

export async function printedText(page: Page, expectedPages?: number) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(await page.pdf({ format: "Letter" })) });
  try {
    const document = await task.promise;
    if (expectedPages !== undefined) expect(document.numPages).toBe(expectedPages);
    const lines: string[] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const content = await (await document.getPage(i)).getTextContent();
      lines.push(content.items.map((item) => "str" in item ? item.str : "").join(" "));
    }
    return lines.join("\n").replace(/\s+/g, " ");
  } finally {
    await task.destroy();
  }
}

export async function expectAccessible(page: Page) {
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(({ id, nodes }) => ({
    id, nodes: nodes.map((n) => n.target.join()).slice(0, 5),
  }))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
