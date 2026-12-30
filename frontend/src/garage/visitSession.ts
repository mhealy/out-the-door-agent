import { cents, quoteSchema, type Listing } from "./model";
import { quoteBasis } from "./continuity";
import { referenceKey } from "./vehicleReference";
import { auditOrder, dollars, visitFindings, type Addition, type Mark, type VisitFinding } from "./order";
import type { Sheet } from "./visit";
import { deliveryFinding, type DeliveryConcern } from "./deliveryTerms";

export type OrderInputs = { marks: Mark[]; additions: Addition[]; id: string; amount: string; delivery?: DeliveryConcern };
export type Visit = { plan: string; offer: string; basis: string; inputs: OrderInputs };

export function emptyOrder(sheet: Sheet | null): OrderInputs {
  return { marks: sheet?.lines.map(() => null) ?? [], additions: [], id: "", amount: "" };
}

export function orderStarted({ marks, additions, id, amount, delivery }: OrderInputs) {
  return marks.some(Boolean) || !!(additions.length || id || amount || delivery);
}

export function sessionFor(visits: Visit[], plan: string, offer?: string) {
  return visits.find((item) => item.plan === plan && item.offer === offer);
}

export function updateVisits(previous: Visit[], next: Visit) {
  const rest = previous.filter((row) => row.plan !== next.plan || row.offer !== next.offer);
  return orderStarted(next.inputs) ? [...rest, next] : rest;
}

// The garage may assign a new offer ID or match a revision. A matching
// total alone does not tie the order lines to that vehicle and worksheet.
export function carryVisit(plan: string, saved: Listing, original: Listing["offer"], inputs: OrderInputs): Visit | null {
  const basis = quoteBasis(saved);
  const { reference, quote } = saved.offer;
  if (!basis || !orderStarted(inputs) || !quote?.reviewed || !original.quote ||
      referenceKey(reference) !== referenceKey(original.reference)) return null;
  const checked = quoteSchema.parse({ ...original.quote, reviewed: true });
  if (JSON.stringify(checked) !== JSON.stringify(quoteSchema.parse(quote))) return null;
  return { plan, offer: saved.offer.id, basis, inputs };
}

export type OrderSummary = { findings: VisitFinding[]; change: number | null; overBudget: number | null };

// Only derive findings from the exact document checked in this tab. The
// private budget delta stays separate from copyable questions and print.
export function assessVisit(sheet: Sheet, basis: string, visit: Visit | undefined, budget: string | null): OrderSummary {
  if (!visit || visit.basis !== basis) {
    return {
      findings: [{
        detail: visit ? "Order entries belong to an earlier quote. Check the revised order." :
          "No order checked against this quote in this tab.",
        question: "Can we match the vehicle, itemization and total on the order to the quote?",
      }],
      change: null, overBudget: null,
    };
  }
  const { marks, additions, amount, id, delivery } = visit.inputs;
  const audit = auditOrder(sheet, marks, additions, amount);
  const gap = budget && audit.totalChange !== null ? cents(amount) - cents(budget) : 0;
  const findings = visitFindings(sheet, audit, id);
  if (delivery) findings.unshift(deliveryFinding(delivery));
  return {
    findings, change: audit.totalChange,
    overBudget: gap > 0 ? gap : null,
  };
}

// A matching loan discrepancy may be the same change flowing through to
// principal. The arithmetic alone cannot establish its cause.
export function linkedIncrease(change: number | null, difference: string, includeDown = false) {
  if (!change || cents(difference) !== change) return null;
  const base = includeDown ? "cash plus borrowing" : "amount financed";
  return "The order and " + base + " both moved " + (change > 0 ? "up " : "down ") + dollars(Math.abs(change)) +
    ". This could be the same change. Match the itemizations before counting it twice.";
}
