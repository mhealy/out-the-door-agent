// A short-lived worker owns the decoder, OCR engine and image buffers.
// The only network requests are for packaged, same-origin recognition assets.
import { createOCREngine, supportsFastBuild } from "tesseract-wasm";
import standard from "@ocr-core/tesseract-core.wasm?url";
import fallback from "@ocr-core/tesseract-core-fallback.wasm?url";
import english from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";
import { prepareGrid, joinGrid, projectWords } from "./scanGrid";
import { scanNumbers, type ScanNumber } from "./scanNumbers";
import { scanAmounts } from "./scanAmounts";
import { rowReading, separatedColumns } from "./scanRows";
import type { ScanMessage } from "./scan";

function report(message: ScanMessage) {
  self.postMessage(message);
}

function done(text: string, hits: ScanNumber[], rows: number) {
  const preview = text.length <= 20_000 ? scanAmounts(text, hits) : { numbers: [] };
  report({ status: "done", text, rows, ...preview });
}

async function asset(path: string) {
  const response = await fetch(path, { mode: "same-origin", redirect: "error" });
  if (!response.ok) throw new Error("Unavailable scan asset");
  return response;
}

async function englishData() {
  // Vite serves .gz with Content-Encoding and the browser decodes it.
  // Static servers can hand us the original compressed file instead.
  const model = await (await asset(english)).arrayBuffer();
  const bytes = new Uint8Array(model);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return model;
  const stream = new Blob([model]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function pixels(file: Blob) {
  const photo = await createImageBitmap(file);
  try {
    // Limit working memory and normalize common phone and screenshot sizes.
    if (photo.width * photo.height > 32_000_000) throw new RangeError("Image too large");
    const side = Math.max(photo.width, photo.height);
    const scale = Math.min(2400 / side, Math.max(1, Math.min(2, 1350 / side)));
    const width = Math.max(1, Math.round(photo.width * scale));
    const height = Math.max(1, Math.round(photo.height * scale));
    const context = new OffscreenCanvas(width, height).getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.drawImage(photo, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    photo.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  try {
    const image = await pixels(data);
    report({ status: "loading" });
    const [wasmBinary, model] = await Promise.all([
      asset(supportsFastBuild() ? standard : fallback).then((res) => res.arrayBuffer()),
      englishData(),
    ]);
    const engine = await createOCREngine({ wasmBinary });
    try {
      engine.loadModel(model);
      report({ status: "reading" });
      const prepared = prepareGrid(image);
      if (prepared) {
        engine.loadImage(prepared.image);
        const text = engine.getText().trim();
        const table = text && text.length <= 20_000 &&
          joinGrid(text, engine.getTextBoxes("word"), prepared.grid);
        if (table) {
          const source = projectWords(table.words, prepared.alignment);
          const numbers = scanNumbers(table.text, source, image.width, image.height);
          done(table.text, numbers, table.rows);
          return;
        }
      }

      engine.loadImage(image);
      const text = engine.getText().trim();
      const numbers = text && text.length <= 20_000
        ? scanNumbers(text, engine.getTextBoxes("word"), image.width, image.height) : [];
      if (!prepared && separatedColumns(text)) {
        // The engine resets segmentation on load. Ask for one block of
        // horizontal lines only when a normal scan left a detached column.
        engine.loadImage(image);
        engine.setVariable("tessedit_pageseg_mode", "6");
        const lines = engine.getText().trim();
        if (lines && lines.length <= 20_000) {
          const words = engine.getTextBoxes("word");
          const rows = rowReading(text, lines, words);
          if (rows) {
            const anchors = scanNumbers(lines, words, image.width, image.height);
            done(lines, anchors, rows);
            return;
          }
        }
      }
      done(text, numbers, 0);
    } finally {
      engine.destroy();
    }
  } catch (error) {
    report({ status: "error", oversized: error instanceof RangeError });
  }
};
