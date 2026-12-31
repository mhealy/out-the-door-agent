// Writes fictional dealer mails with PDF files into examples/mails. Nothing is sent.
//   cd frontend && node ../../docs/review/2026-12-31/examples/make_pdf_mails.mjs      (Node and this repository’s own Playwright)
import { createRequire } from "node:module"; import { mkdirSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] ?? join(here, "mails"); mkdirSync(out, { recursive: true });
const HEAD = ["WEST MAZDA", "Cash purchase worksheet", "Vehicle: 2027 Mazda CX-5 Select AWD", "Stock QT-17", "Registration ZIP 85004"];
const ROWS = [["Selling price", "$28,320.00"], ["Doc fee", "$225.00"], ["Sales tax", "$1,770.00"], ["Title and registration", "$185.00"], ["Out the door", "$30,500.00"]];
const END = ["No required add-ons. No dealer financing or trade-in required.", "Valid through January 8, 2027."];

const esc = (s) => s.replace(/[\\()]/g, "\\$&");
const show = (x, y, s, size = 11) => `BT /F1 ${size} Tf ${x} ${y} Td (${esc(s)}) Tj ET\n`;
function page(head, rows, end) { // one printed page: labels left, amounts right
  let y = 740, s = ""; for (const t of head) { s += show(54, y, t); y -= 18; }
  y -= 12; for (const [a, b] of rows) { s += show(54, y, a) + show(350, y, b); y -= 20; }
  y -= 10; for (const t of end) { s += show(54, y, t, 10); y -= 15; } return s; }
/** content: page drawing; note: a typed note as PDF editors save it (FreeText annotation); image: { data, dict } drawn as /Im */
function pdf(content, { note, image } = {}) {
  const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), Buffer.from(data), Buffer.from("\nendstream")]);
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >>${image ? " /XObject << /Im 6 0 R >>" : ""} >>${note ? " /Annots [6 0 R]" : ""} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", stream("", content)];
  if (image) objects.push(stream(image.dict, image.data));
  if (note) objects.push(`<< /Type /Annot /Subtype /FreeText /Rect [54 440 330 456] /F 4 /Contents (${esc(note)}) /DA (/Helv 11 Tf 0.78 0 0 rg) /AP << /N 7 0 R >> >>`,
    stream("/Type /XObject /Subtype /Form /BBox [0 0 276 16] /Resources << /Font << /F1 4 0 R >> >>", "0.78 0 0 rg\n" + show(2, 4, note)));
  const parts = [Buffer.from("%PDF-1.4\n")], at = []; const size = () => parts.reduce((n, b) => n + b.length, 0);
  objects.forEach((o, i) => { at.push(size()); parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from("\nendobj\n")); });
  const xref = size(); parts.push(Buffer.from(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(parts);
}
function mail(name, files, text = "Hi,\n\nSee attached for the numbers on QT-17.\n\nWest Mazda\n") {
  const b = "=_part"; writeFileSync(join(out, "pdf_" + name.replaceAll("-", "_") + ".eml"), ["From: West Mazda <west@dealer.example>", "To: driver@shopping.example", "Subject: Re: Written cash price", `Message-ID: <${name}@dealer.example>`,
    "Date: Wed, 30 Dec 2026 10:15:00 -0700", "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${b}"`, "", "--" + b, "Content-Type: text/plain; charset=utf-8", "", ...text.split("\n"),
    ...files.flatMap(([title, data]) => ["--" + b, `Content-Type: application/pdf; name="${title}"`, `Content-Disposition: attachment; filename="${title}"`, "Content-Transfer-Encoding: base64", "", ...data.toString("base64").match(/.{1,76}/g)]), "--" + b + "--", ""].join("\r\n"));
  console.log("pdf_" + name.replaceAll("-", "_") + ".eml");
}
const sheet = page(HEAD, ROWS, END), quote = pdf(sheet);
mail("plain", [["Quote.pdf", quote]]);
mail("newer-total-in-mail", [["Quote.pdf", quote]], "Hi,\n\nWe're at 31,400 out the door on QT-17 now, sheet attached.\n\nWest Mazda\n");
mail("typed-note", [["Quote.pdf", pdf(sheet, { note: "+ $900.00 theft package, already on the car" })]]);
mail("colour-bar", [["Quote.pdf", pdf("q 612 0 0 22 0 770 cm /Im Do Q\n" + sheet, { image: { dict: "/Type /XObject /Subtype /Image /Width 612 /Height 22 /ColorSpace /DeviceRGB /BitsPerComponent 8", data: Buffer.alloc(612 * 22 * 3, Buffer.from([16, 60, 90])) } })]]);
const cheap = [["Selling price", "$25,320.00"], ["Doc fee", "$225.00"], ["Sales tax", "$1,582.50"], ["Title and registration", "$185.00"], ["Out the door", "$27,312.50"]];
mail("other-car", [["Quote.pdf", pdf(page([HEAD[0], HEAD[1], "Vehicle: 2027 Mazda CX-30 Preferred AWD", HEAD[4]], cheap, END))]]);
mail("two-pages", [["Page 1.pdf", pdf(page([...HEAD, "Page 1 of 2"], ROWS.slice(0, 3), []))], ["Page 2.pdf", pdf(page([HEAD[0], "Page 2 of 2"], ROWS.slice(3), END))]]);
mail("towing-flyer", [["Quote.pdf", quote], ["Flyer.pdf", pdf(page(["2027 MAZDA CX-5"], [["Towing capacity", "2,000 lb"]], ["Heated front seats"]))]]);
mail("addendum", [["Quote.pdf", quote], ["Addendum.pdf", pdf(page(["DEALER ADDENDUM", "Stock QT-17", "Installed on this vehicle"], [["Theft package", "900"]], []))]]);

// The same sheet with a picture of a car (here: a plain colour gradient, 224 x 112 points) above the text.
const wide = 224, high = 112, sky = Buffer.alloc(wide * high * 3); for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) sky.set([156 - y / 2, 196 - y / 2, 228 - y / 2], (y * wide + x) * 3);
mail("car-photo", [["Quote.pdf", pdf(`q ${wide} 0 0 ${high} 340 660 cm /Im Do Q\n` + sheet, { image: { dict: `/Type /XObject /Subtype /Image /Width ${wide} /Height ${high} /ColorSpace /DeviceRGB /BitsPerComponent 8`, data: sky } })]]);

// A scan as office copiers save it: the picture of the page, and the text they recognized, invisible, for searching.
const need = createRequire(join(process.cwd(), "x.js")); let chromium; try { ({ chromium } = need("@playwright/test")); } catch { ({ chromium } = need("playwright")); } const browser = await chromium.launch(); const view = await browser.newPage({ viewport: { width: 1700, height: 2200 } });
const line = (x, y, s, size) => `<text x="${x}" y="${792 - y}" font-family="Arial, Helvetica, Liberation Sans, sans-serif" font-size="${size}">${s}</text>`;
const drawn = [...sheet.matchAll(/\/F1 (\d+) Tf (\d+) (\d+) Td \((.*?)\) Tj/g)].map(([, size, x, y, s]) => line(+x, +y, s, size)).join("");
await view.setContent(`<body style="margin:0;background:white"><svg width="1700" height="2200" viewBox="0 0 612 792">${drawn}</svg>`); const jpeg = await view.screenshot({ type: "jpeg", quality: 85 }); await browser.close();
mail("searchable-scan", [["Scan.pdf", pdf("q 612 0 0 792 0 0 cm /Im Do Q\n3 Tr\n" + sheet, { image: { dict: "/Type /XObject /Subtype /Image /Width 1700 /Height 2200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", data: jpeg } })]]);
