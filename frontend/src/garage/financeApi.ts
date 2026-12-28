import type { Loan } from "./model";
import { request } from "./transport";
import { readTrade, type TradeInput } from "./trade";
import type { ContractInput } from "./contract";
import {
  readDiscount, readLimits, readLoanComparison, readPayments, type DiscountInput, type MonthlyLimit,
} from "./financeReport";
export type {
  DiscountInput, DiscountResult, LoanSummary, MonthlyLimit, PaymentPlan, PriceLimits, TermLimit,
} from "./financeReport";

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
