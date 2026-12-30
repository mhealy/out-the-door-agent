import { z } from "zod";
import { amountSchema, cents, type Quote } from "./model";

export const writtenLines = z.object({
  printed: amountSchema, sum: amountSchema,
  difference: z.string().regex(/^-?\d{1,8}(?:\.\d{1,2})?$/),
  lines: z.array(z.object({
    number: z.number().int().min(1).max(20_000),
    kind: z.enum(["price", "total", "charge", "credit"]),
    token: z.string().max(30).regex(/^(?:\$[ \t]*)?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?$/),
    text: z.string().min(1).max(200),
    amount: amountSchema,
  })).min(3).max(34),
});
export type WrittenLines = z.infer<typeof writtenLines>;

// This is a check of the original rows, independent of edited worksheet
// subtotals. An amount must cover its entire token in one exact source row.
export function matchesWrittenLines(quote: Quote, data: WrittenLines) {
  const source = quote.source.trim().split("\n");
  let previous = 0, price = 0, printed = 0, sum = 0, charges = 0;
  for (const { number, text, token, amount, kind } of data.lines) {
    if (number <= previous || source[number - 1]?.trim() !== text) return false;
    previous = number;
    const value = cents(amount);
    const parsed = token.replace(/^\$\s*/, "").replaceAll(",", "");
    if (!amountSchema.safeParse(parsed).success || cents(parsed) !== value) return false;
    const left = text.startsWith(token) && /^[\s·…:–—=-]|^\.{2}/.test(text.slice(token.length));
    const before = text.slice(0, -token.length);
    if (!left && !(text.endsWith(token) && /(?:[\s·…:=]|\.{2})[-−]?$/.test(before))) return false;
    if ((kind === "credit") !== (!left && /[-−]$/.test(before))) return false;
    if (kind === "total") {
      if (printed || !value) return false;
      printed = value;
    } else {
      if (kind === "price") {
        if (price || !value) return false;
        price = value;
      }
      if (kind === "charge") charges++;
      sum += kind === "credit" ? -value : value;
    }
  }
  return !!(price && printed && charges) && sum > 0 && sum === cents(data.sum) &&
    printed === cents(data.printed) && sum - printed === cents(data.difference) &&
    (!quote.claimed_otd || cents(quote.claimed_otd) === printed) &&
    (!quote.selling_price || cents(quote.selling_price) === price);
}
