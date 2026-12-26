import { z } from "zod";
import { parseExample, quoteSchema, type Loan, type Plan } from "./model";
import type { ContractInput } from "./contract";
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
  const offers = plan.listings.map(({ offer }) => offer);
  return readReport(await request("/buyer/compare", { offers, budget: plan.budget }, signal), offers, plan.budget);
}

const suggestion = z.object({
  quote: quoteSchema, reference: z.string().max(60), notes: z.array(z.string()),
  references: z.array(z.string().max(60)).max(2).default([]),
  evidence: z.record(z.string(), z.string()),
  fine_print: z.array(z.string()).default([]),
  restrictions: z.array(quoteSchema.shape.terms).default([]),
});

export async function readQuote(text: string, mode: "local" | "openai", signal?: AbortSignal) {
  const draft = suggestion.parse(await request("/buyer/read", { text, mode }, signal));
  // Only Pydantic's trimming of surrounding whitespace is expected. Never
  // replace private edits with the server's echo or evidence for another reply.
  const source = draft.quote.source;
  const start = text.indexOf(source);
  const excerpts = [...Object.values(draft.evidence), ...draft.fine_print];
  if (draft.quote.reviewed || !source || start < 0 ||
      !/^\p{White_Space}*$/u.test(text.slice(0, start) + text.slice(start + source.length)) ||
      excerpts.some((item) => !item.trim() || !source.includes(item))) {
    throw new Error("Couldn’t verify the reading against this text. Your edits are intact. Please check the quote manually.");
  }
  return { ...draft, quote: { ...draft.quote, source: text } };
}

export type PaymentPlan = {
  financed: string;
  trade_equity: string;
  minimum: string;
  interest: string;
  total_cost: string;
  interest_saved: string;
  months_saved: number;
  schedule: { number: number; interest: string; principal: string; payment: string; balance: string }[];
  alternatives: { months: number; minimum: string; interest: string }[];
};

export function estimate(input: Loan, signal?: AbortSignal) {
  return request<PaymentPlan>("/buyer/finance", input, signal);
}

export type DiscountInput = {
  cash_price: string; finance_price: string; down: string; apr: string; months: number;
  early: { after: number; fee: string } | null;
};
export type DiscountResult = {
  financed: string; discount: string; first_payment: string; last_payment: string;
  interest: string; total_cost: string; difference: string;
  offset_month: number | null; last_lower_month: number | null;
  schedule: {
    month: number; interest_paid: string; payments: string; balance: string;
    payoff: { total_cost: string; difference: string; fee: string } | null;
  }[];
};

export function checkContract(input: ContractInput, signal?: AbortSignal) {
  return request<unknown>("/buyer/finance/contract", input, signal);
}

export function discountCheck(input: DiscountInput, signal?: AbortSignal) {
  return request<DiscountResult>("/buyer/finance/discount", input, signal);
}

export type MonthlyLimit = Omit<Loan, "price" | "extra"> & { monthly: string };
export type TermLimit = {
  months: number;
  price: string | null;
  financed: string;
  debt_shortfall: string;
  extra: string;
  interest: string | null;
  first_payment: string | null;
  last_payment: string | null;
  at_price_limit: boolean;
};
export type PriceLimits = {
  selected: TermLimit;
  alternatives: TermLimit[];
  trade_equity: string;
};

export function priceLimits(input: MonthlyLimit, signal?: AbortSignal) {
  return request<PriceLimits>("/buyer/finance/limit", input, signal);
}

export type LoanSummary = Pick<PaymentPlan, "trade_equity" | "interest" | "total_cost"> & {
  first_payment: string;
  payoff_months: number;
  total_cash: string;
  premium: string;
};

export function compareLoans(loans: Loan[], signal?: AbortSignal) {
  return request<LoanSummary[]>("/buyer/finance/compare", { loans }, signal);
}
