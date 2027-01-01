import { saveRevision } from "./currentQuote";
import { hasQuotePrice, planSchema, type Listing, type Plan } from "./model";
import { closeRequest } from "./contact";
import { revisionChoices } from "./identity";
import type { Check } from "./review";
import { referenceKey } from "./vehicleReference";

// A quick check never finds a saved listing by name or silently replaces
// another quote. Only a separate explicit action can store this offer.
export function keepQuote(destination: Plan, item: Listing, reviewed: boolean): Plan {
  if (!item.offer.quote) throw new Error("Check a quote before saving.");
  const saved = {
    ...item, updated: new Date().toISOString(),
    offer: { ...item.offer, quote: { ...item.offer.quote, reviewed } },
  };
  return planSchema.parse({
    ...destination, name: destination.name.trim() || saved.vehicle,
    listings: [...destination.listings, saved],
  });
}

// Revision is an explicit destination, never a lookup by name. The offer
// retains its own dealer, notes, messages and history. It can gain a newly
// learned ID, but quick check cannot change an existing one.
export function revisionDestination(plan: Plan, id: string, item: Listing) {
  if (!item.offer.quote) throw new Error("Check a quote before saving.");
  if (!hasQuotePrice(item.offer.quote)) throw new Error("A revision needs a new price.");
  const previous = plan.listings.find((entry) => entry.offer.id === id);
  if (!previous) throw new Error("Choose an active offer to update.");
  if (!revisionChoices([previous], item.offer.reference).length) {
    throw new Error("The vehicle ID differs. Check the car or save a separate offer.");
  }
  return { previous, quote: item.offer.quote };
}

// Record the filing time only. No implied dealer date, new review,
// vehicle ID change, cleared follow-up or change to a live quote.
export function fileEarlierQuote(plan: Plan, id: string, item: Listing) {
  const { previous, quote } = revisionDestination(plan, id, item);
  if (!previous.offer.quote) throw new Error("There is no current quote to keep.");
  if (previous.history.length >= 20) throw new Error("This offer’s history is full. Keep the earlier message separately.");
  const record = {
    at: new Date().toISOString(), filedEarlier: true, dealer: previous.dealer, vehicle: previous.vehicle,
    reference: item.offer.reference, quote: { ...quote, reviewed: false },
  };
  return planSchema.parse({ ...plan, listings: plan.listings.map((entry) => entry === previous
    ? { ...entry, history: [record, ...entry.history] } : entry) });
}

export function keepRevision(
  plan: Plan, id: string, item: Listing, reviewed: boolean, reply = false,
) {
  const { previous, quote } = revisionDestination(plan, id, item);
  const updated = saveRevision(previous, {
    ...previous,
    offer: {
      ...previous.offer, reference: previous.offer.reference || item.offer.reference,
      quote: { ...quote, reviewed },
    },
  });
  const listing = reply ? closeRequest(updated, "reply", updated.updated) : updated;
  return planSchema.parse({ ...plan, listings: plan.listings.map((entry) => entry === previous ? listing : entry) });
}

export function otherDealer(destination: Plan, reference: string) {
  const key = referenceKey(reference);
  if (!key) return null;
  const items = [...destination.listings, ...(destination.archive ?? []).map((row) => row.listing)];
  return items.find((item) => referenceKey(item.offer.reference) === key)?.dealer ?? null;
}

export function questionsForDealer(issues: Check["issues"]) {
  return [...new Set(issues.flatMap(({ code, request }) => code !== "review" && request ? [request] : []))].join("\n\n");
}

export const depositQuestion = "Before I pay a deposit, how long will you hold the car at this price, when is it refundable and where will it be credited on the order?";

export function withDeposit(reply: string) {
  const next = reply ? reply + "\n\n" + depositQuestion : depositQuestion;
  return reply.includes(depositQuestion) || next.length > 2000 ? null : next;
}

type Topic = Check["issues"][number]["topic"];
export const costQuestion: Record<NonNullable<Topic>, string> = {
  added_charge: "Is the extra charge required? Please itemize it and include every required cost and tax in the cash total.",
  delivery: "Is delivery required? Please show freight and the full cash totals for pickup and delivery.",
  deposit_basis: "Please show the total before any deposit or down payment, then each credit and the balance due.",
  inspection: "Is the inspection required? Please include its cost and show any charges due later.",
  membership: "What would I pay without a membership or any conditional discounts?",
  loyalty: "What would I pay without the loyalty discount, dealer financing or a trade? Please include taxes and required fees.",
  prior_price: "Please confirm the current selling price and cash total together in one quote.",
  waiver: "What are the conditions? Please confirm the cash total without the waiver, including all required fees and taxes.",
  linked_price: "Please confirm availability and send the current itemized price with my own lender.",
  quote_source: "Please send your current selling price, itemized cash out-the-door total, conditions and expiration date.",
  optional_products: "Which optional products are in this price? What is the total without optional products, including all taxes and required fees?",
  film: "Is the film optional? Please show the total without it, including taxes and required fees.",
  private_offer: "What would I pay without a private offer or code? Please list any conditional discounts separately.",
  lender: "Which lender, if any, must I use? What would I pay in cash or with my own lender, including any surcharge?",
  tax: "Does that include sales tax, title and fees where I register the car? What will I owe later?",
  trade_basis: "What is the price before my trade? Please show the allowance, payoff and equity separately.",
  recurring: "What recurring charges are required, for how long, and what would it cost to cancel?",
  percentage: "What dollar amount does the percentage fee add and is it included?",
};

export function firstQuestion(issues: Check["issues"]): Topic {
  const topics = issues.map(({ topic }) => topic);
  // A known qualification should come before a routine plus-tax reminder.
  const first = topics.find(Boolean);
  return !first || first === "tax" ? topics.find((topic) => topic === "loyalty" || topic === "film") ?? first : first;
}

// A first message should still be useful if all the buyer has is one text.
// Build it from fixed questions, never excerpts, prices, or arbitrary dealer
// prose. Longer follow-ups for each issue remain available in the breakdown.
export function shortReply(
  reference: string, issues: string[], context?: "deposit" | "payments", topic?: Topic, dated = false,
) {
  const codes = new Set(issues.filter((code) => code !== "review"));
  const key = referenceKey(reference);
  const certain = !codes.has("identity") && !codes.has("history") && !codes.has("unconfirmed");
  const stock = /^(?=.{2,22}$)(?=.*\d)[A-Z0-9]+(?:[._/-][A-Z0-9]+)*$/.test(key) &&
    (/[A-Z]/.test(key) || key.replace(/\D/g, "").length <= 8);
  const car = certain && stock ? "vehicle " + key : "this vehicle";
  const id = car === "this vehicle" ? " Please include the VIN or stock number." : "";
  const end = dated && !codes.has("deadline") && !codes.has("expired")
    ? " What registration area did you use? Please confirm the cutoff time and time zone."
    : " What registration area did you use, and when does the price expire?";
  if (codes.has("unconfirmed")) return "Is this vehicle still available? If so, could you send the approved, itemized cash out-the-door price?" + id + end;
  if (codes.has("history")) return "Could you send the current, itemized cash out-the-door quote in a new message, without the earlier replies?" + id + end;
  if (context === "deposit" && topic !== "deposit_basis") return "Before I pay, please confirm in writing the itemized cash price for " +
    car + " and how long you’ll hold it at that price." + id +
    " Is the deposit refundable, under what conditions, and where will you credit it on the order?";
  if (context === "payments" && !topic) return "Could you send the itemized cash out-the-door price for " + car + "?" + id +
    " Separately, please confirm the amount financed, APR, term, cash due at signing and the full payment schedule, including the last payment.";
  if (codes.size === 1 && codes.has("subtotal")) return "For " + car +
    ", which charges are included in the subtotal and which are added separately? Please confirm the final cash total." + id;
  if (codes.size === 1 && codes.has("deadline")) return "Could you confirm when the price for " +
    car + " starts and ends, including the exact dates, cutoff time and time zone?" + id;
  if (codes.has("expired")) return "Could you send a current, itemized cash price for " + car +
    " with all required fees and taxes?" + id + " Please include the expiration date and cutoff time.";
  if (!codes.size) return "Could you confirm the cash total for " + car + " still stands with no extra fees or conditions? Please send the itemized buyer’s order for review." + id + end;
  const start = "Could you send the itemized cash out-the-door price for " + car +
    (codes.has("currency") ? " in US dollars" : "") + "?";
  const request = codes.has("tax_calculation") ?
    " Please show the taxable amount, the rate and the dollar amount of tax included in the total." +
      (codes.has("conditional") ? " What would I pay without dealer financing, a trade or special incentives?" : "")
    : topic === "prior_price" || topic === "deposit_basis" ? " " + costQuestion[topic]
    : codes.has("price_conflict") ? " Which total applies? Please reconcile the amount due with the itemized price."
    : topic === "optional_products" ? " " + costQuestion.optional_products
    : codes.has("math") ? " Please reconcile the listed items with the written total."
    : topic === "delivery" && codes.has("conditional") ? " " + costQuestion.delivery +
      " Are both available without dealer financing, a trade or incentives?"
    : topic ? " " + costQuestion[topic]
    : codes.has("partial_total") ? " Please include all tax, title and registration, plus any costs due later, before any deposit, trade or down payment."
    : codes.has("finance_terms") ? " Please list the minimum amount financed, APR and term required for any discount separately."
    : codes.has("credit") ? " Which discounts are in the selling price and which come off separately? Please show the total without conditional credits."
    : codes.has("conditional") ? " What would I pay without dealer financing, trade-in or special incentives, including any surcharge?"
    : codes.has("unassigned") ? " Please label each charge and separate optional products from required costs."
    : " Please show the selling price, fees, required add-ons, tax, title and registration.";
  const terms = codes.has("terms") ? " Does it require financing, a trade or rebate eligibility?" : "";
  return start + id + request + terms + end;
}
