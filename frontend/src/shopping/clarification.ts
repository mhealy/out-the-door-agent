import type { Quote } from "../garage/model";
import { money } from "../garage/money";
import { costQuestion, firstQuestion } from "../garage/quick";
import { reconciledCosts, type Check } from "../garage/review";
import { feeSentence } from "./unassigned";
import { cashQuestion } from "./requests";

// This affects the wording and which button comes first, never a figure,
// its evidence, the presence of a condition, or the ability to approve.
export function hasBreakdown(quote: Quote) {
  if (quote.charges.filter((c) => c.amount != null).length >= 2) return true;
  if (quote.selling_price && quote.claimed_otd && quote.charges.some((c) => c.amount != null)) return true;
  // A pasted table or a single line of shorthand may be much more
  // complete than the first reading. Don't assume the dealer left it out.
  if (!/\b(?:doc|fees?|tax\w*|ttl|tag|title|reg|registration|msrp|freight|selling|rebate)\b/i.test(quote.source)) return false;
  const figures = /(?<![\w./-])(?:\$ *\d+|\d{1,3}(?:,\d{3})+|\d+\.\d\d|\d{2,6})(?!\w|[./-]\d)/g;
  return (quote.source.match(figures)?.length ?? 0) >= 3;
}

// A reason to show the editor, never evidence of what the number means.
// Keep this separate from hasBreakdown so a single missed figure doesn't
// suppress the request for itemized costs.
export function mayHavePrice(body: string, stock: string, zip: string) {
  const figures = /(?<![\w$#./-])(?<!\d,)(\$[ \t]*)?(\d{1,3}(?:,\d{3}){1,2}|\d{4,7})(?:\.\d\d?)?(?!\w|[.,/:-]\d)/g;
  for (const match of body.matchAll(figures)) {
    const after = body.slice(match.index + match[0].length, match.index + match[0].length + 32);
    if (/^\s*(?:%|(?:miles?|mi|km|lbs?|pounds?|kg|months?)\b)/i.test(after)) continue;
    if (!match[1]) {
      const before = body.slice(Math.max(0, match.index - 48), match.index);
      if (/\b(?:zip(?: code)?|stock|vin|odometer|mileage|phone|tel|ref)\s*[:#=-]?\s*$/i.test(before)) continue;
      if (match[0] === stock || match[0] === zip || /^(?:19|20)\d\d$/.test(match[0])) continue;
    }
    return true;
  }
  return false;
}

// The dollar version is reserved for one missing fact. The buyer can
// answer only that fact, through the ordinary checked edit and review.
export function onlyCashTerms(quote: Quote, check: Check) {
  const open = check.issues.filter((i) => i.code !== "review");
  const claim = check.evidence.claimed_otd;
  return open.length === 1 && open[0].code === "terms" && !open[0].topic && !quote.reviewed &&
    quote.terms === "unknown" && check.effective_terms === "unknown" && check.status === "incomplete" &&
    !check.restrictions?.length && !check.payment_pitch && !check.deposit_request &&
    !!claim && quote.source.includes(claim) && !!reconciledCosts(quote, check);
}

export function termsToCheck(quote: Quote, check: Check, stock: string, zip: string, hasZip: boolean) {
  if (!onlyCashTerms(quote, check)) return;
  return {
    title: "Confirm cash terms", confirmCash: true,
    reason: "The figures add up. Check that the dealer requires no financing, trade-in or special eligibility for this price.",
    question: cashQuestion(money(quote.claimed_otd), stock, zip, check.valid_through, hasZip),
  };
}

// Construct the follow-up from the missing facts. No descriptions,
// unverified totals or excerpts from a seller belong in the buyer's draft.
export function questionForRows(quote: Quote, check: Check, stock: string, zip: string, exact: boolean,
  fee = exact ? feeSentence(quote, check) : undefined) {
  const open = check.issues.filter((i) => i.code !== "review");
  const has = (code: string) => open.some((i) => i.code === code);
  if (open.some((i) => i.code === "history" && i.topic === "quote_source")) {
    return "Is stock " + stock + " available? I’ll register in ZIP " + zip + ". " + costQuestion.quote_source;
  }
  if (has("history")) return "Which terms are current for stock " + stock + " and registration ZIP " + zip +
    "? Please separate the latest offer from earlier replies and confirm any conditions and the expiration date.";
  if (!open.length || check.payment_pitch || ["expired", "not_started", "math", "price_conflict"].some(has) ||
    !hasBreakdown(quote) && !check.written_lines) return;
  const topic = firstQuestion(open);
  const questions: string[] = [];
  if (topic && !(topic === "tax" && has("tax_calculation"))) questions.push(costQuestion[topic]);
  if (has("tax_calculation")) questions.push("Please show the taxable amount, rate and dollar amount of tax included.");
  if (has("conditional") && topic === "delivery") {
    questions.push(check.restrictions?.length === 1 && check.restrictions[0] === "trade"
      ? "Are both available without a trade-in?"
      : "Are both available without dealer financing, a trade or incentives?");
  } else if (has("conditional") && (!topic || topic === "tax" || topic === "added_charge")) {
    questions.push("What is the cash total without dealer financing, a trade-in or special incentives?");
  } else if (has("terms") && !has("conditional")) {
    questions.push("Can I pay this price in cash without dealer financing, a trade-in or special eligibility?");
  }
  if (has("credit")) questions.push("Which discounts are already in the selling price and which come off separately?");
  const products = has("addons") && (!topic || topic === "delivery");
  if (!has("tax_calculation") && topic !== "tax" && topic !== "added_charge" &&
    (has("partial_total") && topic !== "delivery" || has("total") || has("government") || has("dealer"))) {
    questions.push(products
      ? "Are any required products, fees, taxes or registration costs extra?"
      : "Which figure covers all required fees, taxes and registration, and is anything due later?");
  } else if (products) {
    questions.push("Which products are required, and what would I pay without optional products?");
  } else if (!questions.length && (has("unassigned") || has("price"))) {
    questions.push(fee ? "Is the " + fee.item.name + " a dealer charge or a government fee? Does the total include it in full?"
      : has("unassigned")
      ? "Could you label each amount and show which charges are required, which are optional and which are included in the total?"
      : "Could you label each amount and confirm which charges are included in the total?");
  }
  if (!questions.length) return;
  if (has("deadline") || !check.valid_through) questions.push("When does this price expire?");
  if (exact && topic === "delivery") {
    return "Thanks. I’m checking stock " + stock + " for ZIP " + zip + ". " + questions.join(" ");
  }
  const lead = exact ? "Thanks for the figures. I’m checking stock " + stock + " for registration in ZIP " + zip + "." :
    "Do these figures apply to stock " + stock + " for registration ZIP " + zip + "?";
  return lead + " " + questions.join(" ");
}
