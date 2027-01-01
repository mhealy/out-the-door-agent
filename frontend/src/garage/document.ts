import type { PDFPageProxy } from "pdfjs-dist";

import { differentRows, pageLayers, repeatedPage } from "./pdfLayers";
import { pdfNotes, IncompletePage } from "./pdfNotes";
import { pageText, requiresScan } from "./pdfLayout";
import { scanPhoto } from "./scan";
import { moveNumbers, type ScanPreview } from "./scanNumbers";
import { validateDocument } from "./worksheet";

export class NeedsScan extends Error {}

export class CheckLayers extends IncompletePage {
  preview: ScanPreview;
  constructor(preview: ScanPreview) {
    super("Page " + preview.page + " has two readings that may overlap. Nothing was imported. " +
      "Check both readings against the original and enter the full terms manually.");
    this.preview = preview;
  }
}

type Operators = typeof import("pdfjs-dist").OPS;

// In the portable build Vite inlines the worker. Give PDF.js a module URL
// without allowing arbitrary data: scripts in the document's security policy.
let inlineWorker: Promise<string> | undefined;
function workerUrl(src: string) {
  if (!src.startsWith("data:")) return src;
  return inlineWorker ??= fetch(src).then(async (response) =>
    URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: "text/javascript" })));
}

async function scanPlan(page: PDFPageProxy, text: string, ops: Operators, annotationMode: number) {
  if (!text) return { scan: true, hidden: false };
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode });
  // PDF rendering modes 3 and 7 draw no glyphs. A typical searchable
  // scan uses mode 3 to put a second copy of the image into text search.
  const hidden = fnArray.some((fn, i) => fn === ops.setTextRenderingMode && [3, 7].includes(argsArray[i]?.[0]));
  return { scan: hidden || requiresScan(text, page.view, ops, fnArray, argsArray), hidden };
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
        const plan = await scanPlan(page, text || notes.text, pdf.OPS, pdf.AnnotationMode.DISABLE);
        if (plan.scan) {
          if (!scan) {
            const reason = text ? "may contain text inside an image" : "has no selectable text";
            throw new NeedsScan(`Page ${i} ${reason}. Nothing was imported. Scan the images locally or enter the full quote manually.`);
          }
          if (photos.length >= 3) throw new RangeError("This document needs more than three page scans. Enter the full quote manually.");
          scan(`Scanning PDF page ${i} of ${doc.numPages}…`);
          const file = await renderPage(page, pdf.OPS, pdf.AnnotationMode.DISABLE);
          const { text: recognized, numbers, amounts, rows: matched } = await scanPhoto(file, signal);
          const apart = !plan.hidden && !page.rotate && differentRows(runs, recognized, numbers, page.view);
          const decision = pageLayers(text, recognized, plan.hidden, apart);
          const layers: ScanPreview["layers"] = text ? { native: text, scan: recognized, decision } : undefined;
          if (decision === "uncertain") throw new CheckLayers({ file, page: i, amounts, numbers: [], layers });
          // When both versions match, use the scan's line spacing to keep
          // number corrections attached to the right occurrence and page.
          if (decision === "same") {
            size -= text.length;
            text = "";
          }
          rows += matched + (text ? layout.rows : 0);
          const start = offset + (text ? text.length + 1 : 0);
          text = [text, recognized].filter(Boolean).join("\n");
          photos.push({ file, page: i, amounts, numbers: moveNumbers(numbers, start), layers });
          size += recognized.length;
        } else rows += layout.rows;
        if (notes.text) text = [text, notes.text].filter(Boolean).join("\n");
        const repeated = repeatedPage(pages, text);
        if (repeated) {
          throw new IncompletePage("Pages " + repeated + " and " + i +
            " repeat price rows. Nothing was imported. Check for duplicate copies and enter one complete current quote manually.");
        }
        pages.push(text);
        offset += text.length + 1;
      } finally {
        page.cleanup();
      }
    }
  } catch (reason) {
    if (reason instanceof RangeError || reason instanceof NeedsScan || reason instanceof IncompletePage) throw reason;
    if (reason instanceof pdf.PasswordException) {
      throw new IncompletePage("This PDF needs a password. Nothing was imported. " +
        "Check the original in your PDF reader and enter the complete terms here.");
    }
    const page = pages.length + 1;
    throw new IncompletePage("Couldn’t read every PDF page. Nothing was imported. Check page " +
      page + " in the original and enter the full terms manually.");
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
  return { text: validateDocument(pages.join("\n")), photos, rows, notices };
}
