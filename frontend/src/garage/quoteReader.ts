import { z } from "zod/mini";
import { amountSchema, cents, quoteSchema } from "./model";
import { request } from "./transport";

const moneyField = z.enum(["selling_price", "claimed_otd", "dealer_fees", "government_fees", "addons"]);
export type OmittedField = z.infer<typeof moneyField>;

const suggestion = z.object({
  omitted_fields: z._default(z.array(moneyField).check(z.maxLength(5)), []),
  quote: quoteSchema, reference: z.string().check(z.maxLength(60)), notes: z.array(z.string()),
  advertised_price: z.nullish(amountSchema.check(z.refine((amount) => cents(amount) > 0))),
  references: z._default(z.array(z.string().check(z.maxLength(60))).check(z.maxLength(2)), []),
  evidence: z.record(z.string(), z.string()),
  fine_print: z._default(z.array(z.string()), []),
  restrictions: z._default(z.array(quoteSchema.shape.terms), []),
});

function adMatches(draft: z.infer<typeof suggestion>) {
  const price = draft.advertised_price;
  const excerpt = draft.evidence.advertised_price;
  if (!price) return !excerpt;
  if (!excerpt) return false;
  // The excerpt can contain a model year and trim numbers as well as the
  // asking price. Use the currency token or an explicit price label only.
  const amounts = Array.from(excerpt.matchAll(/(?:\$|price\s*(?:(?:of|is|at|for)\s*)?[:=]?)\s*((?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?)(?!\w|[.,]\d)/gi));
  return amounts.length === 1 && cents(amounts[0][1].replaceAll(",", "")) === cents(price);
}

export async function readQuote(text: string, mode: "local" | "openai", signal?: AbortSignal,
  options?: { keepSupportedFields: boolean }) {
  const partial = mode === "openai" && options?.keepSupportedFields;
  const payload = partial ? { text, mode, keep_supported_fields: true } : { text, mode };
  const draft = suggestion.parse(await request("/buyer/read", payload, signal));
  // Only Pydantic's trimming of surrounding whitespace is expected. Never
  // replace private edits with the server's echo or evidence for another reply.
  const source = draft.quote.source;
  const start = text.indexOf(source);
  const excerpts = [...Object.values(draft.evidence), ...draft.fine_print];
  if ((!partial && draft.omitted_fields.length) || draft.quote.reviewed || !source || start < 0 || !adMatches(draft) ||
      !/^\p{White_Space}*$/u.test(text.slice(0, start) + text.slice(start + source.length)) ||
      excerpts.some((item) => !item.trim() || !source.includes(item))) {
    throw new Error("Couldn’t verify the reading against this text. Your edits are intact. Please check the quote manually.");
  }
  return { ...draft, quote: { ...draft.quote, source: text } };
}
