import { createContext, useContext, useState } from "react";

import type { Check, Report } from "./api";
import type { Commit } from "./actions";
import type { useReplyReview } from "./useReplyReview";
import type { ReplyTarget } from "./inboxMatch";
import type { Incoming } from "./incoming";
import type { Filter } from "./offerSearch";
import type { Listing, Plan } from "./model";

export type Entry = Listing & { check: Check };
export type Panel =
  | { kind: "library" | "help" }
  | { kind: "create"; seed?: Pick<Plan, "name" | "location" | "budget"> }
  | { kind: "settings"; original: Plan; suggestedBudget?: string }
  | { kind: "delete"; original: Plan }
  | { kind: "archived"; original: Plan }
  | { kind: "inbox" }
  | { kind: "quick"; original: Plan; incoming?: Incoming; replyTo?: ReplyTarget; ad?: boolean }
  | { kind: "offer"; original: Plan; listing?: Listing; quote?: boolean; sourceFirst?: boolean; revision?: boolean; reply?: Entry }
  | { kind: "details" | "verify" | "draft" | "archive" | "remove" | "reply" | "relink" | "retire"; original: Plan; entry: Entry;
      priceMatch?: { id: string; total: string } };

type OfferView = {
  filter: Filter; sort: string; text: string; expanded: boolean; pair: string[]; hide: string[];
};
const initialView: OfferView = { filter: "all", sort: "rank", text: "", expanded: false, pair: [], hide: [] };

// Remember navigation in this tab only. Changing purchases or adding,
// removing or restoring an offer starts a fresh view with every row shown.
export function useOfferView(plan?: Plan) {
  const key = JSON.stringify([plan?.id, plan?.listings.map(({ offer }) => offer.id).sort()]);
  const [saved, keep] = useState({ key, view: initialView });
  const view = saved.key === key ? saved.view : initialView;
  function changeView(patch: Partial<OfferView>) {
    keep((current) => ({ key, view: { ...(current.key === key ? current.view : initialView), ...patch } }));
  }
  return { view, changeView };
}

export type Garage = ReturnType<typeof useOfferView> & {
  plan: Plan;
  report: Report;
  replies: ReturnType<typeof useReplyReview>;
  entries: Entry[];
  sample: boolean;
  commit: Commit;
  show: (panel: Panel | null) => void;
  link: (path: string) => string;
};

export const GarageContext = createContext<Garage | null>(null);

export function useGarage() {
  const value = useContext(GarageContext);
  if (!value) throw new Error("Garage workspace is missing.");
  return value;
}

export function sortedEntries(entries: Entry[]) {
  return [...entries].sort((a, b) => (a.check.rank ?? Infinity) - (b.check.rank ?? Infinity));
}

export function primaryAction(issues: Check["issues"]) {
  if (issues[0]?.topic === "linked_price") return "Check both messages";
  const actions: Record<string, string> = {
    quote: "Request a written quote",
    currency: "Request a US dollar quote",
    history: "Check one current reply",
    unconfirmed: "Request an approved price",
    terms: "Check purchase conditions",
    expired: "Request a fresh price",
    not_started: "Check when the price starts",
    deadline: "Confirm when the offer expires",
    partial_total: "Confirm the all-in price",
    conditional: "Ask for a cash price",
    total: "Request the written total",
    price: "Confirm the selling price",
    dealer: "Ask for a fee breakdown",
    government: "Confirm taxes and registration",
    addons: "Check required add-ons",
    credit: "Confirm discounts",
    finance_terms: "Check the borrowing requirements",
    missing_source: "Add the dealer text",
    source: "Check numbers against the quote",
    price_conflict: "Confirm which total applies",
    unassigned: "Check unexplained amounts",
    identity: "Check the vehicle",
    duplicate: "Resolve possible revisions",
    math: "Resolve a discrepancy",
    review: "Review the written quote",
  };
  return actions[issues[0]?.code] ?? "Confirm final terms";
}

export function eligibleTotal(check: Check) {
  return check.rank && check.status === "ready" ? check.calculated_total : null;
}
