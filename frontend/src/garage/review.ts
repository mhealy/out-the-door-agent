import { z } from "zod/mini";
import { amountSchema, cents, quoteSchema, type Listing, type Quote, type ReviewOffer } from "./model";
import { anchors } from "./source";
import { matchesWrittenLines, writtenLines } from "./writtenLines";

const amount = z.string().check(z.regex(/^\d{1,12}(?:\.\d{1,2})?$/));
const money = z.nullable(amount);
const signed = z.nullable(z.string().check(z.regex(/^-?\d{1,12}(?:\.\d{1,2})?$/)));
const issue = z.object({
  input: z.nullish(z.literal("expires_on")),
  code: z.string(), detail: z.string(), request: z.nullable(z.string()), excerpts: z.optional(z.array(z.string())),
  topic: z.nullish(z.enum(["tax", "delivery", "added_charge", "trade_basis", "recurring", "percentage",
    "deposit_basis", "inspection", "private_offer", "membership", "loyalty", "film", "lender", "optional_products", "prior_price", "quote_source", "linked_price", "waiver"])),
});
const excerpt = z.string().check(z.minLength(1), z.maxLength(220));
const pitch = z.strictObject({
  monthly: amount, months: z.int().check(z.gte(1), z.lte(120)), down: money,
  scheduled: amount, with_down: money, evidence: excerpt,
});
const lenderComparison = z.strictObject({
  reason: z.nullable(z.enum(["duplicate", "identity", "expiry", "scope", "costs", "terms", "source", "math"])),
  dealer_price: z.nullable(amountSchema), outside_price: z.nullable(amountSchema),
  dealer_valid_through: z.nullable(z.iso.date()), dealer_issues: z.array(issue),
  rate: z.nullable(z.strictObject({
    evidence: z.string().check(z.minLength(1), z.maxLength(80)), percent: z.string().check(z.regex(/^\d{1,2}(?:\.\d{1,3})?$/)),
    months: z.int().check(z.gte(1), z.lte(120)),
  })),
});
export type LenderComparison = z.infer<typeof lenderComparison>;
const check = z.object({
  written_lines: z.nullish(writtenLines),
  lender_comparison: z.nullish(lenderComparison),
  payment_pitch: z.nullish(pitch),
  deposit_request: z.nullish(excerpt),
  id: z.string(),
  status: z.enum(["listing", "incomplete", "expired", "conditional", "mismatch", "ready"]),
  effective_terms: quoteSchema.shape.terms,
  restrictions: z.optional(z.array(quoteSchema.shape.terms)),
  valid_through: z.nullable(z.iso.date()),
  rank: z.nullable(z.int().check(z.gte(1), z.lte(25))),
  calculated_total: signed, difference: signed, delta_from_listing: signed, budget_remaining: signed,
  finance_price: z.optional(money),
  finance_review: z.optional(z.boolean()),
  subtotals: z.object({ dealer: money, government: money, addon: money, optional: money, credit: money }),
  issues: z.array(issue), evidence: z.record(z.string(), z.string()),
  evidence_locations: z.optional(z.record(z.string(), z.object({
    start: z.int().check(z.gte(0), z.lte(19999)), labeled: z.boolean(),
  }))),
});
const report = z.object({
  results: z.array(check).check(z.maxLength(25)), best_ids: z.array(z.string()).check(z.maxLength(25)),
  savings: money, as_of: z.iso.date(),
});
export type Check = z.infer<typeof check>;
export type Report = z.infer<typeof report>;

function invalid(): never {
  throw new Error("We couldn’t verify this response against your offers. Please recheck the prices.");
}

function supports(quote: Quote | null, field: string, text: string) {
  if (!quote) return false;
  const item = /^charges\.(\d+)$/.exec(field);
  const line = item && quote.charges[Number(item[1])];
  const value = field === "selling_price" || field === "claimed_otd" ? quote[field] : line?.amount;
  if (value == null) return false;
  if (/^no (?:dealer|dealership) fees$/i.test(text)) return line?.kind === "dealer" && cents(value) === 0;
  const number = text.replace(/^\$\s*/, "").replaceAll(",", "");
  return amountSchema.safeParse(number).success && cents(number) === cents(value);
}

// Omitted charges and explicit zeroes are different in both checks.
function groupedCosts(quote: Quote) {
  const linesTotal = (kind: Quote["charges"][number]["kind"]) => {
    const lines = quote.charges.filter((line) => line.kind === kind);
    return lines.length && lines.every((line) => line.amount != null)
      ? lines.reduce((sum, line) => sum + cents(line.amount!), 0) : null;
  };
  return {
    dealer: linesTotal("dealer"), government: linesTotal("government"), addon: linesTotal("addon"),
    credit: linesTotal("credit"), optional: linesTotal("optional"),
  };
}

function lineAmounts(quote: Quote, fees: ReturnType<typeof groupedCosts>, visibleGap = false) {
  if (!quote.selling_price || fees.dealer == null || fees.government == null ||
      (quote.addons !== "none" && fees.addon == null && !visibleGap) ||
      quote.charges.some((line) => line.kind === "unknown" || (line.amount == null && line.kind !== "optional"))) return null;
  const amounts = {
    selling: cents(quote.selling_price), dealer: fees.dealer, addon: fees.addon ?? 0,
    government: fees.government, credit: fees.credit ? -fees.credit : 0,
  };
  const sum = Object.values(amounts).reduce((a, b) => a + b, 0);
  return { fees, amounts, sum };
}

// A worksheet can balance without being a current eligible offer.
export function balancedWorksheet(quote: Quote) {
  if (!quote.claimed_otd) return null;
  const fees = groupedCosts(quote);
  if (quote.addons !== (fees.addon == null ? "none" : "listed")) return null;
  const result = lineAmounts(quote, fees);
  return result?.sum === cents(quote.claimed_otd) ? result : null;
}

function sameCharges(fees: ReturnType<typeof groupedCosts> | null, row: Check) {
  for (const kind of ["dealer", "government", "addon", "credit", "optional"] as const) {
    const fee = row.subtotals[kind];
    if ((fees?.[kind] ?? null) !== (fee == null ? null : cents(fee))) return false;
  }
  return true;
}

// A quote can be excluded from the ranking and still display dollar figures.
// Check any reported total or discrepancy against the submitted lines, too.
function displayedCosts(quote: Quote | null, row: Check) {
  const fees = quote && groupedCosts(quote);
  if (!sameCharges(fees, row)) return false;
  const mathIssue = row.issues.some((issue) => issue.code === "math");
  if (row.calculated_total == null) return row.difference == null && !mathIssue;
  const visibleGap = quote?.addons === "unknown" && row.status === "mismatch" &&
    mathIssue && row.issues.some((issue) => issue.code === "addons");
  const result = quote && fees && lineAmounts(quote, fees, visibleGap);
  if (!result || !quote) return false;
  const { sum } = result;
  const delta = quote.claimed_otd ? sum - cents(quote.claimed_otd) : null;
  return sum === cents(row.calculated_total) && delta === (row.difference == null ? null : cents(row.difference)) &&
    !!delta === mathIssue;
}

export function reconciledCosts(quote: Quote, row: Check) {
  if (row.calculated_total == null || row.difference == null || cents(row.difference) !== 0) return null;
  const costs = balancedWorksheet(quote);
  if (!costs || costs.sum !== cents(row.calculated_total)) return null;
  if (!sameCharges(costs.fees, row)) return null;
  return { amounts: costs.amounts, sum: costs.sum };
}

// A shortcut to human review is appropriate only when that is the
// remaining check. The next comparison still decides eligibility.
export function needsOnlyReview(offer: Listing["offer"], row: Check) {
  const { quote } = offer;
  return row.id === offer.id && !!quote && !quote.reviewed && !!quote.claimed_otd &&
    quote.terms === "cash" && row.effective_terms === "cash" && !row.restrictions?.length &&
    row.status === "incomplete" && row.issues.length === 1 && row.issues[0].code === "review" &&
    !!reconciledCosts(quote, row);
}

// Treat even optional calculations as claims. Require an exact source span,
// matching dollar amounts and months, and recompute every displayed sum.
function supportedPitch(terms: z.infer<typeof pitch>, quote: Quote | null) {
  if (!quote || quote.claimed_otd != null || !quote.source.includes(terms.evidence)) return false;
  const { monthly, months, scheduled, down, with_down } = terms;
  const evidence = terms.evidence.replace(/\s+/g, " ");
  const values = [...evidence.matchAll(/\$\s*([0-9,]+(?:\.[0-9]{1,2})?)/g)].map((m) => cents(m[1].replaceAll(",", "")));
  const count = evidence.match(/\b(\d+) months?\b/i);
  const total = cents(monthly) * months;
  if (!count || Number(count[1]) !== months || cents(monthly) <= 0 || cents(monthly) >= 10_000_000 ||
      values[0] !== cents(monthly) || total !== cents(scheduled)) return false;
  if (down === null) return values.length === 1 && with_down === null;
  return values.length === 2 && values[1] === cents(down) && with_down !== null && cents(with_down) === total + cents(down);
}

function matchesLenders(offer: ReviewOffer, row: Check, asOf: string) {
  const { dealer_option: option, quote } = offer;
  const pair = row.lender_comparison;
  const linked = row.issues.find(({ topic }) => topic === "linked_price");
  if (!option) return pair == null && !linked;
  if (!pair || !quote?.claimed_otd || !option.claimed_otd) return false;
  const { dealer_price, outside_price, rate, dealer_valid_through: expires, dealer_issues } = pair;
  if (dealer_issues.some((i) => i.excerpts?.some((line) => !line || !option.source.includes(line)))) return false;
  const warning = dealer_issues.find(({ topic }) => topic === "linked_price");
  // A notice about both prices has to be on both sides of this same
  // comparison. Only the dealer option can supply its supporting words.
  if (linked || warning) {
    if (!pair.reason || linked?.code !== "unconfirmed" || linked.excerpts?.length ||
        warning?.code !== "unconfirmed" || !warning.excerpts?.length) return false;
  }
  if (pair.reason) return dealer_price === null && outside_price === null && !rate;
  if (!dealer_price || !outside_price || cents(dealer_price) !== cents(option.claimed_otd) ||
      cents(outside_price) !== cents(quote.claimed_otd)) return false;
  if ((expires && expires < asOf) || (row.valid_through && row.valid_through < asOf) ||
      (option.expires_on && (!expires || expires > option.expires_on)) ||
      (quote.expires_on && quote.expires_on < asOf)) return false;
  if (row.restrictions?.length || row.status === "conditional" || row.status === "mismatch" || row.status === "expired") return false;
  if ([...row.issues, ...dealer_issues].some((i) => i.code === "tax_registration" || i.topic === "waiver")) return false;
  if (dealer_issues.some(({ code }) => ["duplicate", "identity", "math", "source", "expired", "not_started"].includes(code))) return false;
  if (!rate) return true;
  if (!option.source.includes(rate.evidence)) return false;
  const proof = /^(\d{1,2}(?:\.\d{1,3})?)%(?:\s+apr)?\s+for\s+(\d{1,3})\s+months?$/i.exec(rate.evidence);
  return proof?.[1] === rate.percent && Number(proof[2]) === rate.months;
}

// The service decides eligibility. A result can only be used for the saved
// quote and amount it describes, even if an older API or proxy misbehaves.
function matches(row: Check, offer: ReviewOffer, asOf: string, budget: string | null) {
  const { quote } = offer;
  if (row.written_lines && (!quote || row.calculated_total !== null || row.rank !== null ||
    row.finance_price != null || !matchesWrittenLines(quote, row.written_lines))) return false;
  if (!matchesLenders(offer, row, asOf)) return false;
  if (row.deposit_request && !quote?.source.includes(row.deposit_request)) return false;
  if (row.payment_pitch && !supportedPitch(row.payment_pitch, quote)) return false;
  if (row.issues.some((issue) => issue.excerpts?.some((line) => !line || !quote?.source.includes(line)))) return false;
  const links = anchors(quote?.source ?? "", row.evidence, row.evidence_locations);
  if (!links || links.some(({ field }) => !supports(quote, field, row.evidence[field]))) return false;
  const eligible = row.status === "ready";
  if ((!quote) !== (row.status === "listing") ||
      eligible !== (row.rank !== null) || eligible !== (row.issues.length === 0)) return false;
  // An old offer or a different currency cannot establish a USD price,
  // even if each typed figure would balance and the car has a saved ad.
  const separate = row.issues.some(({ code, topic }) =>
    code === "history" || code === "currency" || topic === "linked_price");
  if (separate && (row.calculated_total != null || row.written_lines || Object.keys(row.evidence).length ||
      row.payment_pitch || row.budget_remaining != null)) return false;
  const waiver = row.issues.some(({ topic }) => topic === "waiver");
  if (waiver && (row.calculated_total != null || row.written_lines || row.budget_remaining != null ||
      row.finance_price != null || row.finance_review)) return false;
  const delta = !separate && !waiver && quote?.claimed_otd && offer.advertised_price
    ? cents(quote.claimed_otd) - cents(offer.advertised_price) : null;
  if (delta !== (row.delta_from_listing == null ? null : cents(row.delta_from_listing))) return false;
  if (!eligible && row.finance_price == null && !row.finance_review) return displayedCosts(quote, row);
  if (!quote?.claimed_otd || !reconciledCosts(quote, row) ||
      (row.valid_through && row.valid_through < asOf) ||
      (quote.expires_on && (!row.valid_through || row.valid_through > quote.expires_on))) return false;
  if (row.finance_review) {
    const codes = row.issues.map(({ code }) => code);
    return !quote.reviewed && row.finance_price == null && financeOnly(quote, row) &&
      codes.length === 2 && codes.includes("conditional") && codes.includes("review");
  }
  if (!quote.reviewed) return false;
  if (eligible) {
    const remaining = budget ? cents(budget) - cents(quote.claimed_otd) : null;
    return row.effective_terms === "cash" && quote.terms === "cash" &&
      !row.restrictions?.length && row.finance_price == null &&
      remaining === (row.budget_remaining == null ? null : cents(row.budget_remaining));
  }
  return reviewedFinancePrice(quote, row);
}

function financeOnly(quote: Quote, row: Check) {
  return row.status === "conditional" && row.rank === null && row.effective_terms === "finance" &&
    quote.terms !== "trade" && quote.terms !== "other" &&
    row.restrictions?.length === 1 && row.restrictions[0] === "finance";
}

export function reviewedFinancePrice(quote: Quote, row: Check) {
  return quote.reviewed && !!quote.claimed_otd && financeOnly(quote, row) && !row.finance_review &&
    row.issues.length === 1 && row.issues[0].code === "conditional" &&
    row.finance_price != null && cents(row.finance_price) === cents(quote.claimed_otd);
}

export function readReport(
  data: unknown, offers: ReviewOffer[], budget: string | null = null, conflicts: string[] = [], requireSource = false,
): Report {
  const parsed = report.safeParse(data);
  if (!parsed.success) invalid();
  const { results, best_ids, savings, as_of } = parsed.data;
  const byId = new Map(results.map((row) => [row.id, row]));
  if (results.length !== offers.length || byId.size !== offers.length) invalid();
  const ordered = offers.map((offer) => {
    const row = byId.get(offer.id);
    if (!row || !byId.delete(offer.id) || !matches(row, offer, as_of, budget)) invalid();
    if (requireSource) {
      const { quote, dealer_option } = offer;
      const pair = row.lender_comparison;
      if (quote && !quote.source.trim() && (row.rank || row.finance_price || row.finance_review ||
          !row.issues.some((i) => i.code === "missing_source"))) invalid();
      if (pair && !pair.reason && (!quote?.source.trim() || !dealer_option?.source.trim())) invalid();
    }
    if (conflicts.includes(row.id) && (row.status !== "mismatch" || row.finance_price != null ||
        !row.issues.some(({ code }) => code === "duplicate"))) invalid();
    return row.rank === null ? { ...row, budget_remaining: null } : row;
  });

  // Cross-check summary claims against the rows, rejecting the entire report
  // if the winner, tie, ordering or price gap contradicts the supplied ranks.
  const ranked = ordered.filter((v) => v.rank !== null).sort((a, b) => a.rank! - b.rank!);
  const best = new Set(ranked.filter((v) => v.rank === 1).map((v) => v.id));
  if (best.size !== best_ids.length || !best_ids.every((id) => best.delete(id))) invalid();
  const prices = ranked.map((v) => cents(v.calculated_total!));
  for (const [i, row] of ranked.entries()) {
    if (i && prices[i] < prices[i - 1]) invalid();
    if (row.rank !== (prices[i] === prices[i - 1] ? ranked[i - 1].rank : i + 1)) invalid();
  }
  if (ranked.length < 2 ? savings !== null :
    savings === null || cents(savings) !== prices[1] - prices[0]) invalid();
  return { ...parsed.data, results: ordered };
}
