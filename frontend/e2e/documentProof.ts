import type { Page as BrowserPage } from "@playwright/test";

// Small fictional PDFs. The assertions exercise the real PDF.js worker
// and the same local file input used for a dealer's message.
type Page = {
  text: string;
  note?: { kind: "FreeText" | "Text" | "Widget" | "StrikeOut" | "Link"; value: string };
  scan?: Buffer;
};

const string = (text: string) => "(" + text.replace(/[()\\]/g, "\\$&") + ")";
const stream = (data: Buffer, options = "") => Buffer.concat([
  Buffer.from("<< " + options + " /Length " + data.length + " >>\nstream\n"), data, Buffer.from("\nendstream"),
]);

export function worksheetPdf(...pages: Page[]) {
  const objects: (string | Buffer)[] = [
    "", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  const add = (record: string | Buffer) => objects.push(record) + " 0 R";
  const fields: string[] = [];
  const kids = pages.map(({ text, note, scan }) => {
    const image = scan && add(stream(scan,
      "/Type /XObject /Subtype /Image /Width 1224 /Height 1584 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"));
    const lines = text.split("\n").map((line) => string(line) + " Tj T*");
    const ops = [
      ...(image ? ["q 612 0 0 792 0 0 cm /Im Do Q"] : []),
      "BT /F1 14 Tf 36 740 Td 22 TL", ...(image ? ["3 Tr"] : []), ...lines, "ET",
    ];
    const body = add(stream(Buffer.from(ops.join("\n"))));
    let annotation = "";
    if (note) {
      const data = note.kind === "Widget"
        ? "/FT /Tx /T (internal-identifier) /V " + string(note.value) + " /DA (/F1 12 Tf 0 g)"
        : note.kind === "Link"
          ? "/A << /S /URI /URI " + string(note.value) + " >>"
          : "/Contents " + string(note.value) + " /DA (/F1 12 Tf 0 g)";
      const ref = add("<< /Type /Annot /F 4 /Rect [36 340 500 364] /Subtype /" + note.kind + " " + data + " >>");
      if (note.kind === "Widget") fields.push(ref);
      annotation = "/Annots [" + ref + "]";
    }
    return add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> " +
      (image ? "/XObject << /Im " + image + " >> " : "") + ">> /Contents " + body + " " + annotation + " >>");
  });
  const form = fields.length ? "/AcroForm << /Fields [" + fields.join(" ") + "] /NeedAppearances true >>" : "";
  objects[0] = "<< /Type /Catalog /Pages 2 0 R " + form + " >>";
  objects[1] = "<< /Type /Pages /Count " + pages.length + " /Kids [" + kids.join(" ") + "] >>";
  const buffers = [Buffer.from("%PDF-1.7\n")];
  let offset = buffers[0].length;
  const xref = ["xref", "0 " + (objects.length + 1), "0000000000 65535 f "];
  objects.forEach((value, i) => {
    xref.push(String(offset).padStart(10, "0") + " 00000 n ");
    const record = Buffer.concat([Buffer.from((i + 1) + " 0 obj\n"), Buffer.from(value), Buffer.from("\nendobj\n")]);
    buffers.push(record);
    offset += record.length;
  });
  buffers.push(Buffer.from([...xref, "trailer", "<< /Size " + (objects.length + 1) + " /Root 1 0 R >>",
    "startxref", String(offset), "%%EOF", ""].join("\n")));
  return Buffer.concat(buffers);
}

export async function searchableSheet(page: BrowserPage, imageText: string, searchable: string) {
  const source = await page.context().newPage();
  try {
    await source.setViewportSize({ width: 1224, height: 1584 });
    await source.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<pre style="padding:58px;font:40px/1.65 Arial,sans-serif"></pre>');
    await source.locator("pre").evaluate((node, text) => { node.textContent = text; }, imageText);
    const scan = await source.screenshot({ type: "jpeg", quality: 97, scale: "css" });
    return worksheetPdf({ text: searchable, scan });
  } finally { await source.close(); }
}
