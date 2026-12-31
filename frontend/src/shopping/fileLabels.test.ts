import { expect, it } from "vitest";
import { stageFiles, type FileBatch } from "./documents";

function local(...parts: [string | null, string, string][]) {
  const files: FileBatch = new Map();
  stageFiles("key", parts.map(([filename, mimeType, text]) => ({
    filename, mimeType, disposition: "attachment", content: new TextEncoder().encode(text).buffer,
  })), files);
  return files.get("key")!;
}

it("keeps safe local labels on every item, including repeated, absent and unsupported names", () => {
  const word = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const items = local(
    ["C:\\private\\Buyer\\terms.docx", word, "document contents"],
    ["../../another-folder/terms.docx", word, "confidential"],
    [null, "text/plain", "No conditions."],
    ["long".repeat(100) + ".pdf", "application/pdf", "%PDF-1.7"],
  );
  expect(items).toHaveLength(4);
  expect(items[0]).toMatchObject({ index: 1, label: "terms.docx", kind: "Word document", size: 17 });
  expect(items[1]).toMatchObject({ index: 2, label: "terms.docx", kind: "Word document", size: 12 });
  expect(items[2]).toMatchObject({ index: 3, label: "Unnamed file", kind: "Plain text" });
  expect(items[3].label).toMatch(/….*\.pdf$/);
  expect(items[3].label.length).toBeLessThanOrEqual(66);
  expect(items[0].file).toBeUndefined();
  expect(items[1].reason).toMatch(/can't|cannot|can’t/i);
  expect(items[2].file?.name).toBe("attachment-3.txt");
  expect(JSON.stringify(items)).not.toMatch(/folder|private|Buyer|document contents|confidential/);
});

it("treats names and content descriptions as unverified plain text", () => {
  const items = local(
    ["abc\u202e\u2069.pdf", "text/html", "hidden-html"],
    ["\u200b..\n<quote>\0.txt", "text/plain", "Plain text"],
    ["https://website.example/token", "unknown/one", "secret"],
    [".", "unknown/" + "untrusted".repeat(3), "secret"],
    ["folder／path\\quote.pdf", "application/octet-stream", "unknown format"],
  );
  expect(items.map((item) => item.label)).toEqual(["abc.pdf", "quote.txt", "Unnamed file", "Unnamed file", "quote.pdf"]);
  expect(JSON.stringify(items)).not.toMatch(/untrusted|[\u2069\u202e\u200b<>]|secret|website|hidden-html|path/);
  expect(items.filter((item) => item.file)).toHaveLength(1);
});

it("allows only recognized PDF and image headers in generic files, never a filename alone", () => {
  const items = local(
    ["quote.doc", "application/octet-stream", "%PDF-1.7\n"],
    ["worksheet.pdf", "application/octet-stream", "web page"],
    ["total.txt", "application/octet-stream", "price $900"],
    ["photo.jpg", "image/jpeg", ""],
    ["terms.pdf", "text/html", "%PDF-1.7"],
  );
  expect(items[0]).toMatchObject({ index: 1, label: "quote.doc", kind: "PDF" });
  expect(items[0].file?.name).toBe("attachment-1.pdf");
  expect(items[1].kind).toBe("Unknown type");
  for (const item of items.slice(1)) expect(item.file).toBeUndefined();
  expect(items[3].reason).toMatch(/empty/);
});

it("keeps correct MIME order when generic image types are inferred from bytes and the PDF is too large", () => {
  const batch: FileBatch = new Map();
  stageFiles("mail", [
    { mimeType: "application/octet-stream", content: Uint8Array.of(0xff, 0xd8, 0xff, 0x01) },
    { mimeType: "application/octet-stream", content: Uint8Array.of(0x89, 80, 78, 71, 13, 10, 26, 10) },
    { mimeType: "application/octet-stream", content: new TextEncoder().encode("RIFF....WEBP") },
    { mimeType: "application/pdf", content: new Uint8Array(5 * 1024 * 1024 + 1) },
  ].map((item) => ({ ...item, filename: null, disposition: "attachment" })), batch);
  const files = batch.get("mail")!;
  expect(files.map((item) => item.file?.name)).toEqual(["attachment-1.jpg", "attachment-2.png", "attachment-3.webp", undefined]);
  expect(files[3].reason).toContain("5 MB");
});
