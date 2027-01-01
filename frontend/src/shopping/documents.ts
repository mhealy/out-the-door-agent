import type { Attachment } from "postal-mime";

export type StagedFile = {
  index: number; label: string; kind: string; size: number; file?: File; reason?: string;
};
export type StagedFiles = StagedFile[];
export type FileBatch = Map<string, StagedFiles>;

const extensions = new Map([
  ["text/plain", "txt"], ["application/pdf", "pdf"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);

const kinds = new Map([
  ["application/pdf", "PDF"], ["text/plain", "Plain text"], ["image/jpeg", "JPEG image"],
  ["image/png", "PNG image"], ["image/webp", "WebP image"], ["image/heic", "HEIC image"],
  ["text/html", "HTML"], ["application/msword", "Word document"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Word document"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Excel workbook"],
  ["application/zip", "ZIP archive"], ["message/rfc822", "Attached email"],
]);

// Only a local clue for matching the file to the original. Never trust a
// filename as a path, type, HTML, evidence, or a reason to open anything.
function displayName(raw: string | null) {
  const name = (raw ?? "").normalize("NFKC").replace(/\p{C}/gu, "").trim();
  if (/^[a-z][\w+.-]*:\/\//i.test(name) || /^(?:data|mailto):/i.test(name)) return "Unnamed file";
  const last = name.split(/[\\/:]/).at(-1) ?? "";
  const safe = last.replace(/[<>"|]/g, "").replace(/^[.\s]+/, "").replace(/\s+/g, " ").trim();
  const chars = Array.from(safe);
  return chars.length > 64 ? chars.slice(0, 43).join("") + "…" + chars.slice(-20).join("") : safe || "Unnamed file";
}

function genericType(data: Uint8Array) {
  const bytes = String.fromCharCode(...data.subarray(0, 12));
  if (bytes.startsWith("%PDF-")) return "application/pdf";
  if (bytes.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (bytes.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP") return "image/webp";
  return "";
}

export function stageFiles(key: string, attachments: Attachment[], batch: FileBatch) {
  const staged = attachments.map(({ content, mimeType, filename }, i): StagedFile => {
    const index = i + 1;
    const data = typeof content === "string" ? null : new Uint8Array(content);
    const type = mimeType.toLowerCase();
    const mime = data && type === "application/octet-stream" ? genericType(data) : type;
    const size = data?.byteLength ?? 0;
    const info = { index, label: displayName(filename), kind: kinds.get(mime) ?? "Unknown type", size };
    const ext = extensions.get(mime);
    if (!data || !ext) return { ...info, reason: "This app can’t read this format. Check it in the original email." };
    if (!size) return { ...info, reason: "This file is empty. Check the original email." };
    if (!mime.startsWith("image/") && size > 5 * 1024 * 1024) {
      return { ...info, reason: "This file is over the 5 MB reading limit. Check the original email." };
    }
    return { ...info, file: new File([data], "attachment-" + index + "." + ext, { type: mime }) };
  });
  if (staged.length) batch.set(key, staged);
}

export function readable(staged?: StagedFiles) {
  return staged?.flatMap(({ index, file }) => file ? [{ index, file }] : []);
}

// A changed attachment can hide behind the same Message-ID and cover text.
// Only byte-identical messages can be skipped as repeats in this case.
export async function fileKey(data: ArrayBuffer) {
  if (!crypto.subtle) return undefined;
  const bytes = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
