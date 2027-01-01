import { z } from "zod/mini";
import { amountSchema, cents, type Quote } from "./model";

export const writtenLines = z.object({
  printed: amountSchema, sum: amountSchema,
  difference: z.string().check(z.regex(/^-?\d{1,8}(?:\.\d{1,2})?$/)),
  lines: z.array(z.object({
    number: z.int().check(z.gte(1), z.lte(20_000)),
    kind: z.enum(["price", "total", "charge", "credit", "list", "discount", "subtotal"]),
    token: z.string().check(z.maxLength(30), z.regex(/^(?:\$[ \t]*)?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?$/)),
    text: z.string().check(z.minLength(1), z.maxLength(200)),
    amount: amountSchema,
  })).check(z.minLength(3), z.maxLength(34)),
});
export type WrittenLines = z.infer<typeof writtenLines>;

function tokenSign(text: string, token: string) {
  const whole = (value: string) =>
    text.startsWith(value) && /^(?:[\s·…:–—=-]|\.{2})/.test(text.slice(value.length)) ||
    text.endsWith(value) && /(?:[\s·…:=]|\.{2})$/.test(text.slice(0, -value.length));
  if (whole("-" + token) || whole("−" + token) || whole("(" + token + ")")) return -1;
  return whole(token) ? 1 : 0;
}

// This is a check of the original rows, independent of edited worksheet
// subtotals. An amount must cover its entire token in one exact source row.
export function matchesWrittenLines(quote: Quote, data: WrittenLines) {
  const source = quote.source.trim().split("\n");
  let previous = 0, price = 0, printed = 0, sum = 0, charges = 0;
  let net: number | undefined, discounts = 0, subtotal = 0;
  for (const { number, text, token, amount, kind } of data.lines) {
    const parts = text.split("\n");
    const last = number + parts.length - 1;
    if (number <= previous || last > source.length || parts.length > 3 ||
      source.slice(number - 1, last).join("\n").trim() !== text ||
      (parts.length === 3 && parts[1].trim()) ||
      (parts.length > 1 && ![token, "-" + token, "−" + token, "(" + token + ")"].includes(parts.at(-1)!.trim()))) return false;
    previous = last;
    const value = cents(amount);
    const parsed = token.replace(/^\$\s*/, "").replaceAll(",", "");
    if (!amountSchema.safeParse(parsed).success || cents(parsed) !== value) return false;
    const sign = tokenSign(text, token);
    if (!sign || kind !== "discount" && (kind === "credit") !== (sign < 0)) return false;
    if (kind === "list") {
      if (!value || number !== data.lines[0].number) return false;
      net = value;
    } else if (kind === "discount") {
      if (!value || net === undefined || price) return false;
      discounts++;
      net -= value;
    } else if (net !== undefined && !price && kind !== "price") {
      return false;
    } else if (kind === "subtotal") {
      if (!price || !charges || subtotal || printed || !value || value !== sum) return false;
      subtotal = charges;
    } else if (kind === "total") {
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
  if (net !== undefined && (!discounts || net !== price)) return false;
  if (subtotal && (charges <= subtotal || data.lines.at(-1)?.kind !== "total")) return false;
  return !!(price && printed && charges) && sum > 0 && sum === cents(data.sum) &&
    printed === cents(data.printed) && sum - printed === cents(data.difference) &&
    (!quote.claimed_otd || cents(quote.claimed_otd) === printed) &&
    (!quote.selling_price || cents(quote.selling_price) === price);
}
