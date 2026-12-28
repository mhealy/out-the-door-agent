import { z } from "zod";
import { amountSchema, cents, parseExample, quoteSchema, type Loan, type Plan } from "./model";
import { readTrade, type TradeInput } from "./trade";
import type { ContractInput } from "./contract";
import {
  readDiscount, readLimits, readLoanComparison, readPayments, type DiscountInput, type MonthlyLimit,
} from "./financeReport";
export type {
  DiscountInput, DiscountResult, LoanSummary, MonthlyLimit, PaymentPlan, PriceLimits, TermLimit,
} from "./financeReport";
import { reviewOffers } from "./paymentOptions";
import { possibleRevisions } from "./identity";
import { readReport } from "./review";
export type { Check, Report } from "./review";

export const apiBase = (import.meta.env.VITE_PUBLIC_API_URL || "/api").replace(/\/$/, "");

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // Use a literal build-time check so Vite omits the worker chunk from the server edition.
  if (import.meta.env.MODE === "portable") {
    const { localRequest } = await import("./portable");
    return localRequest<T>(path, body, signal);
  }
  const timeout = AbortSignal.timeout(path === "/buyer/read" ? 95_000 : 18_000);
  const response = await fetch(apiBase + path, {
    ...(body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((reason) => {
    if (signal?.aborted) throw reason;
    throw new Error(timeout.aborted
      ? "The request timed out. Your entry is still here."
      : "Can’t reach OutTheDoor. Check the connection and try again.");
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || value === null) {
    const detail = value?.detail;
    const error = Array.isArray(detail) ? detail[0]?.msg : detail?.message;
    throw new Error(typeof error === "string" ? error.replace(/^Value error, /, "")
      : "Unable to load these details. Try again in a moment.");
  }
  return value as T;
}

const capabilities = z.object({ demo_mode: z.enum(["sample", "live"]), ai_available: z.boolean() });
export type Capabilities = z.infer<typeof capabilities>;

export async function getCapabilities() {
  return capabilities.parse(await request("/capabilities"));
}
export async function getExample() {
  return parseExample(await request("/buyer/example"));
}

export async function compare(plan: Plan, signal?: AbortSignal) {
  // Limit the request to current figures and their written source. Personal notes,
  // bookmarks, quote history, dealer names and location stay in this browser.
  const offers = reviewOffers(plan);
  const conflicts = possibleRevisions(plan.listings);
  const body = { offers, budget: plan.budget, possible_revisions: conflicts.length ? conflicts : undefined };
  return readReport(await request("/buyer/compare", body, signal), offers, plan.budget, conflicts);
}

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

export async function estimate(input: Loan, signal?: AbortSignal) {
  return readPayments(await request("/buyer/finance", input, signal), input);
}

export async function checkTrade(input: TradeInput, signal?: AbortSignal) {
  return readTrade(await request("/buyer/finance/trade", input, signal), input);
}

export function checkContract(input: ContractInput, signal?: AbortSignal) {
  return request<unknown>("/buyer/finance/contract", input, signal);
}

export async function discountCheck(input: DiscountInput, signal?: AbortSignal) {
  return readDiscount(await request("/buyer/finance/discount", input, signal), input);
}

export async function priceLimits(input: MonthlyLimit, signal?: AbortSignal) {
  return readLimits(await request("/buyer/finance/limit", input, signal), input);
}

export async function compareLoans(loans: Loan[], signal?: AbortSignal) {
  return readLoanComparison(await request("/buyer/finance/compare", { loans }, signal), loans);
}
