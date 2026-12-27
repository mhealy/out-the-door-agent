import { versionLabel } from "./visit";
import { type PocketCard, splitLines } from "./pocket";
import { dateText } from "./ui";

const width = 420;
const inset = 24;
const available = width - 2 * inset;
const dark = "#083e37", ink = "#152f2b", green = "#076153", mint = "#dcf7a3";
const font = (size: number, weight: number) => `${weight} ${size}px "DM Sans Variable", system-ui, sans-serif`;

// Work exclusively from the same restricted fields as the readable text.
// Measure once before drawing so even a long worksheet fits on the canvas.
function layout(ctx: CanvasRenderingContext2D, card: PocketCard, paint: boolean) {
  let y = 0;
  function line(value: string, x: number, top: number, size: number, weight: number, color: string,
                max = available, align: CanvasTextAlign = "left") {
    if (!paint) return;
    ctx.font = font(size, weight);
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.fillStyle = color;
    ctx.fillText(value, x, top, max);
  }
  function paragraph(value: string, size: number, weight: number, color: string, height: number,
                     x = inset, space = available) {
    ctx.font = font(size, weight);
    const lines = splitLines(value, space, (word) => ctx.measureText(word).width);
    for (const text of lines) {
      line(text, x, y, size, weight, color, space);
      y += height;
    }
  }
  function rule() {
    if (!paint) return;
    ctx.fillStyle = "#dbe7e2";
    ctx.fillRect(inset, y, available, 1);
  }
  const quote = card.kind === "quote";
  if (paint) {
    // A flat field keeps text sharp and compresses far better on phones
    // than dithered canvas gradients.
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, width, ctx.canvas.height);
    ctx.strokeStyle = "#ffffff10";
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.arc(width + 45, 185, 110 + i * 9, Math.PI, Math.PI * 1.6);
      ctx.stroke();
    }
    // The road mark from the app header. No image or network dependency.
    ctx.save();
    ctx.translate(inset - 5, 13);
    ctx.scale(.98, .98);
    ctx.fillStyle = "#fffcef";
    ctx.fill(new Path2D("M6 30 16 10h5L13 30H6Zm21 0-5-13 2-7 10 20h-7Z"));
    ctx.fillStyle = "#ffbd69";
    ctx.fill(new Path2D("M19 30 20 24h2l1 6h-4Zm1.25-9 .45-3.5h.8L22 21h-1.75Z"));
    ctx.restore();
  }
  line("OutTheDoor", inset + 35, 22, 19, 770, "#fffcef", 135);
  line(dateText(card.asOf) + " · UTC", width - inset, 24, 13.5, 600, "#dcf3ec", 170, "right");
  y = 70;
  const title = (card.sample ? "SAMPLE   /   " : "") + (quote ? "WRITTEN CASH QUOTE" : "QUESTIONS ONLY   /   PRICE NOT VERIFIED");
  line(title, inset, y, 13, 720, mint);
  y += 22;
  line(card.heading, inset - 1, y, quote ? 44 : 32, 770, "white");
  y += quote ? 56 : 47;
  if (card.dealer) paragraph(card.dealer, 21, 700, "#ffffff", 28);
  if (card.car) paragraph(card.car, 16, 560, "#eef9f7", 22);
  if (card.id) paragraph("VIN or stock · " + card.id, 15, 560, "#eef9f7", 21);
  if (card.recorded) paragraph(versionLabel(card.recorded), 14, 540, "#dcf3ec", 20);
  y += 10;
  paragraph(card.detail, 15, 620, "#ddf5cc", 21);
  y += 21;
  if (paint) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, y, width, ctx.canvas.height);
  }
  if (quote) {
    y += 23;
    line("Check each line on the order", inset, y, 20, 740, ink);
    y += 34;
    for (const item of card.lines) {
      rule();
      y += 12;
      ctx.font = font(17, 700);
      const space = Math.min(171, Math.ceil(ctx.measureText(item.cost).width) + 3);
      const start = y;
      line(item.cost, width - inset, y, 17, 700, item.cost.startsWith("−") ? green : ink, space, "right");
      paragraph(item.name, 16.5, 520, ink, 23, inset, available - space - 12);
      y = Math.max(start + 23, y) + 9;
    }
    rule();
    if (card.outside.length) {
      y += 17;
      line("Optional items excluded", inset, y, 15, 710, "#6e4617");
      y += 24;
      for (const product of card.outside) paragraph(product, 15, 520, "#6e4617", 22);
    }
  }
  y += 22;
  line(quote ? "Before you sign" : "Ask the dealer", inset, y, 21, 740, ink);
  y += 36;
  card.checks.forEach((question, index) => {
    if (paint) {
      ctx.beginPath();
      ctx.fillStyle = "#e1f3eb";
      ctx.arc(inset + 12, y + 11, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    line(String(index + 1), inset + 12, y + 4, 14, 750, green, 22, "center");
    paragraph(question, 16.5, 520, ink, 23, inset + 35, available - 35);
    y += 15;
  });
  y += 8;
  if (paint) {
    ctx.fillStyle = "#f0f6f2";
    ctx.fillRect(0, y, width, ctx.canvas.height);
  }
  y += 16;
  paragraph("This snapshot won’t update. Confirm current terms with the dealer.", 14, 600, dark, 20);
  return Math.ceil(y + 15);
}

export async function pocketImage(card: PocketCard): Promise<Blob> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image unavailable");
  const height = layout(ctx, card, false);
  // Cap memory on phones. Never cut off the last fees or conditions.
  const scale = Math.min(2, 8192 / height);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.min(8192, Math.ceil(height * scale));
  ctx.scale(scale, scale);
  layout(ctx, card, true);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    canvas.width = canvas.height = 0;
    if (blob) resolve(blob);
    else reject(new Error("Image unavailable"));
  }, "image/png"));
}
