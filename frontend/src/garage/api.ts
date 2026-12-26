import { z } from "zod";
import { parseExample, quoteSchema, type Loan, type Plan, type Quote } from "./model";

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

export type Capabilities = { demo_mode: "sample" | "live"; ai_available: boolean };

export function getCapabilities() {
  return request<Capabilities>("/capabilities");
}
export async function getExample() {
  return parseExample(await request("/buyer/example"));
}

export type Check = {
  id: string;
  status: "listing" | "incomplete" | "expired" | "conditional" | "mismatch" | "ready";
  effective_terms: Quote["terms"];
  restrictions?: Quote["terms"][];
  valid_through: string | null;
  rank: number | null;
  calculated_total: string | null;
  difference: string | null;
  delta_from_listing: string | null;
  budget_remaining: string | null;
  finance_price?: string | null;
  subtotals: Record<"dealer" | "government" | "addon" | "optional" | "credit", string | null>;
  issues: { code: string; detail: string; request: string | null; excerpts?: string[] }[];
  evidence: Record<string, string>;
};

export type Report = {
  results: Check[];
  best_ids: string[];
  savings: string | null;
  as_of: string;
};

export function compare(plan: Plan, signal?: AbortSignal) {
  // Limit the request to current figures and their written source. Personal notes,
  // bookmarks, quote history, dealer names and location stay in this browser.
  return request<Report>("/buyer/compare", {
    offers: plan.listings.map(({ offer }) => offer), budget: plan.budget,
  }, signal);
}

const suggestion = z.object({
  quote: quoteSchema, reference: z.string().max(60), notes: z.array(z.string()),
  evidence: z.record(z.string(), z.string()),
  fine_print: z.array(z.string()).default([]),
  restrictions: z.array(quoteSchema.shape.terms).default([]),
});

export async function readQuote(text: string, mode: "local" | "openai", signal?: AbortSignal) {
  return suggestion.parse(await request("/buyer/read", { text, mode }, signal));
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
