import type { PDFPageProxy } from "pdfjs-dist";

import { scanPhoto, type ScanPreview } from "./scan";
import { validateDocument } from "./worksheet";

export class NeedsScan extends Error {}

async function renderPage(page: PDFPageProxy) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, 2200 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error()), "image/jpeg", 0.95);
    });
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// A second explicit action permits local OCR if a page has no selectable
// text. Do not replace the buyer's worksheet with part of a document.
export async function loadDocument(file: File, signal: AbortSignal, scan?: (message: string) => void) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a text file or PDF up to 5 MB.");
  const photos: ScanPreview[] = [];
  if (/\.txt$/i.test(file.name)) return { text: validateDocument(await file.text()), photos };
  if (!/\.pdf$/i.test(file.name)) throw new Error("Choose a .txt file or PDF.");
  const [pdf, worker, data] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    file.arrayBuffer(),
  ]);
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({
    data, useSystemFonts: false, useWorkerFetch: false, enableXfa: false,
    disableFontFace: true, maxImageSize: scan ? 32_000_000 : 0, stopAtErrors: true,
  });
  const cancel = () => { void task.destroy(); };
  signal.addEventListener("abort", cancel, { once: true });
  const pages: string[] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > 12) throw new RangeError("This PDF has more than 12 pages. Paste only the quote.");
    let size = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      const page = await doc.getPage(i);
      try {
        const content = await page.getTextContent();
        const lines = [];
        for (const item of content.items) {
          if (!("str" in item)) continue;
          size += item.str.length;
          if (size > 20_000) throw new RangeError("This file exceeds 20,000 characters. Paste just the itemized quote.");
          lines.push(item.str);
          if (item.hasEOL) lines.push("\n");
        }
        let text = lines.join("").trim();
        if (!text) {
          if (!scan) throw new NeedsScan(`Page ${i} has no selectable text. Nothing was imported. Scan the missing pages locally or enter the full quote manually.`);
          if (photos.length >= 3) throw new RangeError("This document needs more than three page scans. Enter the full quote manually.");
          scan(`Scanning PDF page ${i} of ${doc.numPages}…`);
          const file = await renderPage(page);
          text = await scanPhoto(file, signal);
          photos.push({ file, page: i });
          size += text.length;
        }
        pages.push(text);
      } finally {
        page.cleanup();
      }
    }
  } catch (reason) {
    if (reason instanceof RangeError || reason instanceof NeedsScan) throw reason;
    throw new Error("Couldn’t read every PDF page. Nothing was imported. Paste the full quote or enter the figures manually.");
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
  return { text: validateDocument(pages.join("\n")), photos };
}
