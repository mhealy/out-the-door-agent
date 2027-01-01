import { dateText, money } from "./ui";
import type { Check } from "./review";
import { costQuestion } from "./quick";
import { versionLabel, type Sheet } from "./visit";

export type PocketCard = {
  sample: boolean;
  asOf: string;
  recorded?: string;
  kind: "quote" | "questions";
  dealer: string;
  car: string;
  id: string;
  heading: string;
  detail: string;
  lines: { name: string; cost: string }[];
  outside: string[];
  checks: string[];
};

export function quoteCard(sheet: Sheet): PocketCard {
  if (sheet.financingRequired) return questionCard(sheet.sample, sheet.asOf, { issues: [{ code: "conditional" }] });
  return {
    sample: sheet.sample, asOf: sheet.asOf, kind: "quote",
    dealer: sheet.dealer, recorded: sheet.recorded,
    car: [sheet.vehicle, sheet.color].filter(Boolean).join(" · "),
    id: sheet.reference,
    heading: money(sheet.total, true),
    detail: sheet.validity,
    lines: sheet.lines.map(({ name, cost }) => ({ name, cost })),
    outside: sheet.excluded,
    checks: [
      "Match the VIN, trim, mileage and equipment on the car and order.",
      "Compare each fee and product, even when the total matches. Ask for changes in writing.",
      "Separate trade, payoff, deposits, down payment and loan costs from the vehicle price.",
    ],
  };
}

// A missing or conditional price should not be promoted to a quote by
// exporting it. Keep the checklist useful without carrying a dollar amount.
type QuestionSource = Pick<Check, "deposit_request" | "payment_pitch"> & {
  issues: Pick<Check["issues"][number], "code" | "topic">[];
};

export function questionCard(sample: boolean, asOf: string, check: QuestionSource): PocketCard {
  const codes = new Set(check.issues.map((issue) => issue.code));
  const checks: string[] = [];
  if (check.deposit_request) checks.push("Before I pay a deposit, can I see the hold, refund terms and credit toward the price in writing?");
  if (check.payment_pitch) checks.push("What are the cash price, amount financed, rate, term, cash due today and total of payments?");
  if (codes.has("unconfirmed") || codes.has("expired") || codes.has("not_started") || codes.has("deadline")) {
    checks.push("Is this price approved and available today? Can I see the offer dates in writing?");
  }
  if (codes.has("identity") || codes.has("duplicate") || codes.has("history")) {
    checks.push("Which offer is current for this VIN? Please send just that quote.");
  }
  if (codes.has("unassigned") || check.issues.some(({ code, topic }) => code === "math" && topic !== "optional_products")) {
    checks.push("Will you label every amount and reconcile the total?");
  }
  if (codes.has("credit") || codes.has("conditional") || codes.has("finance_terms")) {
    checks.push("Which discounts need special approval, financing, a trade or other qualifications? What is the price without them?");
  }
  const topics = new Set(check.issues.flatMap(({ topic }) => topic ? [topic] : []));
  for (const topic of topics) checks.push(costQuestion[topic]);
  if (check.issues.some(({ code, topic }) => code === "partial_total" && !topic)) {
    checks.push("Are any costs due later? Is this before all deposits and down payments?");
  }
  checks.push(
    "Can I see the VIN, trim, equipment and mileage for the exact car?",
    "What is the itemized price in US dollars without dealer financing, before trade or down payment?",
    "Which extras are required? Please list the selling price, dealer fees, tax, title and registration for my registration area.",
    "How long is it valid? Please send a dated buyer’s order to check before signing.",
  );
  return { sample, asOf, kind: "questions", dealer: "", car: "", id: "",
    heading: "Ask before you agree", detail: "Get the full price in writing.", lines: [], outside: [], checks };
}

export function pocketFile(card: PocketCard) {
  const file = "outthedoor-" + card.kind + "-" + card.asOf;
  if (!card.recorded) return file;
  const iso = new Date(card.recorded).toISOString();
  return file + "-" + iso.slice(0, 10).replaceAll("-", "") + "-" + iso.slice(11).replace(/\D/g, "");
}

export function pocketText(card: PocketCard) {
  const quote = card.kind === "quote";
  return [
    (card.sample ? "Sample · " : "") + (quote ? "Written cash quote" : "Questions only · Price not verified"),
    "OutTheDoor · Snapshot · " + dateText(card.asOf) + " UTC",
    versionLabel(card.recorded),
    card.dealer, card.car, card.id && "VIN or stock · " + card.id, card.heading, card.detail,
    ...card.lines.map(({ name, cost }) => name + "    " + cost),
    ...(card.outside.length ? ["Optional items excluded", ...card.outside] : []),
    quote ? "Before you sign" : "Ask the dealer",
    ...card.checks.map((question, i) => String(i + 1) + ". " + question),
    "This snapshot won’t update. Confirm current terms with the dealer.",
  ].filter(Boolean).join("\n");
}

// Word-wrap with measured widths. VINs and unbroken names can run for
// dozens of characters. Split by grapheme where the browser supports it.
export function splitLines(value: string, maxWidth: number, measure: (word: string) => number) {
  const lines: string[] = [];
  let line = "";
  for (const word of value.trim().split(/\s+/)) {
    if (!word) continue;
    const joined = line ? line + " " + word : word;
    if (measure(joined) <= maxWidth) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (measure(word) <= maxWidth) continue;
    line = "";
    const parts = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter().segment(word), (part) => part.segment) : Array.from(word);
    for (const part of parts) {
      if (line && measure(line + part) > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += part;
    }
  }
  if (line) lines.push(line);
  return lines;
}
