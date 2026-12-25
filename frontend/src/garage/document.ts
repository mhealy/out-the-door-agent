import { validateDocument } from "./worksheet";

export async function loadDocument(file: File, signal: AbortSignal) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a text file or PDF up to 5 MB.");
  if (/\.txt$/i.test(file.name)) return validateDocument(await file.text());
  if (!/\.pdf$/i.test(file.name)) throw new Error("Choose a .txt file or a PDF containing selectable text.");
  const [pdf, worker, data] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    file.arrayBuffer(),
  ]);
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({
    data, useSystemFonts: false, useWorkerFetch: false, enableXfa: false,
    disableFontFace: true, maxImageSize: 0, stopAtErrors: true,
  });
  const cancel = () => { void task.destroy(); };
  signal.addEventListener("abort", cancel, { once: true });
  const lines: string[] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > 12) throw new RangeError("This PDF has more than 12 pages. Paste only the quote.");
    let size = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item)) continue;
        size += item.str.length;
        if (size > 20_000) throw new RangeError("This file exceeds 20,000 characters. Paste just the itemized quote.");
        lines.push(item.str);
        if (item.hasEOL) lines.push("\n");
      }
      lines.push("\n");
      page.cleanup();
    }
  } catch (reason) {
    if (reason instanceof RangeError) throw reason;
    throw new Error("Unable to open this PDF. Paste the quote text or enter the figures manually.");
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
  return validateDocument(lines.join(""));
}
