import { createContext, useContext } from "react";

import type { Check, Report } from "./api";
import type { Commit } from "./actions";
import type { Listing, Plan } from "./model";

export type Entry = Listing & { check: Check };
export type Panel =
  | { kind: "library" | "help" | "create" }
  | { kind: "settings" | "delete"; original: Plan }
  | { kind: "offer"; original: Plan; listing?: Listing; quote?: boolean }
  | { kind: "details" | "draft" | "remove"; original: Plan; entry: Entry };

export type Garage = {
  plan: Plan;
  report: Report;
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
  const actions: Record<string, string> = {
    quote: "Request a written quote",
    terms: "Check purchase conditions",
    expired: "Request a fresh price",
    conditional: "Ask for a cash price",
    total: "Request the written total",
    price: "Confirm the selling price",
    dealer: "Ask for a fee breakdown",
    government: "Confirm taxes and registration",
    addons: "Check required add-ons",
    credit: "Confirm discounts",
    source: "Check numbers against the quote",
    identity: "Check the vehicle",
    math: "Resolve a discrepancy",
    review: "Review the written quote",
  };
  return actions[issues[0]?.code] ?? "Confirm final terms";
}

export function dealerMessage(entry: Entry, task: "clarify" | "negotiate" | "confirm") {
  const ref = entry.offer.reference.trim();
  const vehicle = entry.vehicle + (ref ? ` (${ref})` : "");
  const intro = `Hello ${entry.dealer},\n\nI’m interested in the ${vehicle}.`;
  const questions = entry.check.issues.flatMap((issue) =>
    issue.request && issue.code !== "review" ? [issue.request] : []);
  let lines: string[];
  if (!entry.offer.quote) {
    lines = [
      "Please send your best itemized out-the-door price in writing, including the VIN or stock number.",
      "Please show the selling price, all dealer fees, required accessories, taxes, title and registration.",
      "Please list any rebates and their conditions, and confirm the total without dealer financing or a trade-in.",
    ];
  } else if (task === "negotiate") {
    lines = [
      "Is there room to lower the out-the-door price?",
      ...(entry.check.subtotals.addon != null ? [
        "Could you remove the required products or offset their cost in the selling price?",
      ] : []),
      "Please send a revised, itemized cash quote with all fees included and no trade-in or financing requirement.",
    ];
  } else if (task === "confirm" || !questions.length) {
    lines = [
      "Please confirm the written total is still available on this exact vehicle, with no additional products, fees or financing conditions at pickup.",
      "Could you send the itemized buyer’s order for review?",
    ];
  } else {
    lines = questions;
  }
  return `${intro}\n\n${lines.join("\n\n")}\n\nHow long is the offer valid?\n\nThank you!`;
}
