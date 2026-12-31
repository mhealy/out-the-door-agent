import type { PDFPageProxy } from "pdfjs-dist";

import { pdfNotes, IncompletePage } from "./pdfNotes";
import { pageText, requiresScan } from "./pdfLayout";
import { scanPhoto } from "./scan";
import { moveNumbers, type ScanPreview } from "./scanNumbers";
import { validateDocument } from "./worksheet";

export class NeedsScan extends Error {}

type Operators = typeof import("pdfjs-dist").OPS;

// In the portable build Vite inlines the worker. Give PDF.js a module URL
// without allowing arbitrary data: scripts in the document's security policy.
let inlineWorker: Promise<string> | undefined;
function workerUrl(src: string) {
  if (!src.startsWith("data:")) return src;
  return inlineWorker ??= fetch(src).then(async (response) =>
    URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: "text/javascript" })));
}

async function needsScan(page: PDFPageProxy, text: string, ops: Operators) {
  if (!text) return true;
  const { fnArray, argsArray } = await page.getOperatorList();
  return requiresScan(text, page.view, ops, fnArray, argsArray);
}

async function renderPage(page: PDFPageProxy, ops: Operators, annotationMode: number) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, 2200 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    // Keep native text exactly once. Re-reading a printed fee via OCR can
    // introduce a second, slightly different fee into an otherwise valid quote.
    const textOps = new Set([ops.showText, ops.showSpacedText, ops.nextLineShowText, ops.nextLineSetSpacingShowText]);
    await page.render({
      canvas, viewport, annotationMode, operationsFilter: (index, list) => !textOps.has(list.fnArray[index]),
    }).promise;
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error()), "image/jpeg", 0.95);
    });
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// Require explicit approval for local OCR. Never apply just part of a document.
export async function loadDocument(file: File, signal: AbortSignal, scan?: (message: string) => void) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a text file or PDF up to 5 MB.");
  const photos: ScanPreview[] = [];
  const notices: string[] = [];
  let rows = 0;
  if (/\.txt$/i.test(file.name)) return { text: validateDocument(await file.text()), photos, rows, notices };
  if (!/\.pdf$/i.test(file.name)) throw new Error("Choose a .txt file or PDF.");
  const [pdf, worker, data] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    file.arrayBuffer(),
  ]);
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = await workerUrl(worker.default);
  signal.throwIfAborted();
  const task = pdf.getDocument({
    data, useSystemFonts: false, useWorkerFetch: false, enableXfa: false,
    disableFontFace: true, maxImageSize: 32_000_000, canvasMaxAreaInBytes: 16 * 1024 * 1024,
    stopAtErrors: true,
  });
  const cancel = () => { void task.destroy(); };
  signal.addEventListener("abort", cancel, { once: true });
  const pages: string[] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > 12) throw new RangeError("This PDF has more than 12 pages. Paste only the quote.");
    const { info } = await doc.getMetadata();
    if ("IsXFAPresent" in info && info.IsXFAPresent) {
      throw new IncompletePage("This PDF uses a dynamic form. Nothing was imported. Check the original fields and enter the full terms manually.");
    }
    let size = 0;
    let offset = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      const page = await doc.getPage(i);
      try {
        const notes = pdfNotes(await page.getAnnotations({ intent: "any" }), i);
        if (notes.notice) notices.push(notes.notice);
        size += notes.text.length;
        if (size > 20_000) throw new RangeError("This file exceeds 20,000 characters. Paste just the itemized quote.");
        const content = await page.getTextContent();
        const runs = content.items.filter((item) => "str" in item);
        for (const { str } of runs) {
          size += str.length;
          if (size > 20_000) throw new RangeError("This file exceeds 20,000 characters. Paste just the itemized quote.");
        }
        const layout = pageText(runs);
        let text = layout.text;
        rows += layout.rows;
        if (await needsScan(page, text || notes.text, pdf.OPS)) {
          if (!scan) {
            const reason = text ? "may contain text inside an image" : "has no selectable text";
            throw new NeedsScan(`Page ${i} ${reason}. Nothing was imported. Scan the images locally or enter the full quote manually.`);
          }
          if (photos.length >= 3) throw new RangeError("This document needs more than three page scans. Enter the full quote manually.");
          scan(`Scanning PDF page ${i} of ${doc.numPages}…`);
          const file = await renderPage(page, pdf.OPS, pdf.AnnotationMode.DISABLE);
          const { text: recognized, numbers, rows: matched } = await scanPhoto(file, signal);
          rows += matched;
          const start = offset + (text ? text.length + 1 : 0);
          text = [text, recognized].filter(Boolean).join("\n");
          photos.push({ file, page: i, numbers: moveNumbers(numbers, start) });
          size += recognized.length;
        }
        if (notes.text) text = [text, notes.text].filter(Boolean).join("\n");
        pages.push(text);
        offset += text.length + 1;
      } finally {
        page.cleanup();
      }
    }
  } catch (reason) {
    if (reason instanceof RangeError || reason instanceof NeedsScan || reason instanceof IncompletePage) throw reason;
    throw new Error("Couldn’t read every PDF page. Nothing was imported. Paste the full quote or enter the figures manually.");
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
  return { text: validateDocument(pages.join("\n")), photos, rows, notices };
}
