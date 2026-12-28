import { z } from "zod";
import { amountSchema, cents, quoteSchema } from "./model";
import { request } from "./transport";

const suggestion = z.object({
  quote: quoteSchema, reference: z.string().max(60), notes: z.array(z.string()),
  advertised_price: amountSchema.refine((amount) => cents(amount) > 0).nullish(),
  references: z.array(z.string().max(60)).max(2).default([]),
  evidence: z.record(z.string(), z.string()),
  fine_print: z.array(z.string()).default([]),
  restrictions: z.array(quoteSchema.shape.terms).default([]),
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

export async function readQuote(text: string, mode: "local" | "openai", signal?: AbortSignal) {
  const draft = suggestion.parse(await request("/buyer/read", { text, mode }, signal));
  // Only Pydantic's trimming of surrounding whitespace is expected. Never
  // replace private edits with the server's echo or evidence for another reply.
  const source = draft.quote.source;
  const start = text.indexOf(source);
  const excerpts = [...Object.values(draft.evidence), ...draft.fine_print];
  if (draft.quote.reviewed || !source || start < 0 || !adMatches(draft) ||
      !/^\p{White_Space}*$/u.test(text.slice(0, start) + text.slice(start + source.length)) ||
      excerpts.some((item) => !item.trim() || !source.includes(item))) {
    throw new Error("Couldn’t verify the reading against this text. Your edits are intact. Please check the quote manually.");
  }
  return { ...draft, quote: { ...draft.quote, source: text } };
}
