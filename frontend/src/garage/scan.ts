import type { ScanPreview } from "./scanNumbers";
import { validateDocument } from "./worksheet";
import ScanWorker from "./scan.worker.ts?worker";

type Scan = Pick<ScanPreview, "numbers" | "amounts"> & { text: string; rows: number };

export type ScanMessage =
  | { status: "loading" | "reading" }
  | ({ status: "done" } & Scan)
  | { status: "error"; oversized: boolean };

const failure = "Couldn’t read this photo. Use a clear, upright image of printed English text or enter the figures manually.";

export async function readPhoto(file: Blob, signal: AbortSignal, update: (status: string) => void) {
  const { text, numbers, amounts, rows } = await scanPhoto(file, signal, update);
  return { text, photos: [{ file, numbers, amounts }], rows };
}

export async function scanPhoto(file: Blob, signal: AbortSignal, update: (status: string) => void = () => {}) {
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose a photo up to 10 MB.");
  // Check signatures before treating user-controlled files as local images.
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const bytes = String.fromCharCode(...header);
  if (!bytes.startsWith("\xff\xd8\xff") && !bytes.startsWith("\x89PNG\r\n\x1a\n") &&
      !(bytes.startsWith("RIFF") && bytes.slice(8) === "WEBP")) {
    throw new Error("Choose a JPEG, PNG or WebP photo of the written quote.");
  }
  signal.throwIfAborted();
  const worker = new ScanWorker();
  let cancel: () => void = () => {};
  try {
    const { text, numbers, amounts, rows } = await new Promise<Scan>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = () => reject(new Error(failure));
      worker.onmessage = ({ data }: MessageEvent<ScanMessage>) => {
        switch (data.status) {
          case "loading": update("Loading the on-device reader…"); break;
          case "reading": update("Reading the photo…"); break;
          case "done": resolve(data); break;
          case "error": reject(new Error(data.oversized ? "Choose a smaller photo, up to 32 megapixels." : failure));
        }
      };
      worker.postMessage(file);
    });
    if (!text.trim()) throw new Error(failure);
    return { text: validateDocument(text), numbers, amounts, rows };
  } finally {
    signal.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
