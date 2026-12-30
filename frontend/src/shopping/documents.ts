import type { Attachment } from "postal-mime";

export type StagedFiles = { file: File; index: number }[];
export type FileBatch = Map<string, StagedFiles>;

const extensions = new Map([
  ["text/plain", "txt"], ["application/pdf", "pdf"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);

// Keep opaque files separate from the plan and query cache. Names in MIME
// headers are not paths or trusted descriptions. Don't open any content here.
export function stageFiles(key: string, attachments: Attachment[], batch: FileBatch) {
  const available = attachments.flatMap(({ content, mimeType }, index) => {
    const ext = extensions.get(mimeType.toLowerCase());
    if (!ext || typeof content === "string" || !content.byteLength) return [];
    const bytes = new Uint8Array(content);
    const file = new File([bytes], "attachment-" + (index + 1) + "." + ext, { type: mimeType });
    return [{ index: index + 1, file }];
  });
  if (available.length) batch.set(key, available);
}

// A changed attachment can hide behind the same Message-ID and cover text.
// Only byte-identical messages can be skipped as repeats in this case.
export async function fileKey(data: ArrayBuffer) {
  if (!crypto.subtle) return undefined;
  const bytes = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
