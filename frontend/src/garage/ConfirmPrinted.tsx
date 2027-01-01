import type { PrintedChoice, printedChoice } from "./printedChoice";
import { money } from "./ui";

export function ConfirmPrinted({ row, confirm }: {
  row: ReturnType<typeof printedChoice>; confirm: (patch: PrintedChoice) => void;
}) {
  if (!row || row.kind !== "price" && row.kind !== "total") return null;
  const total = row.kind === "total";
  return <section className="inset stack" aria-label="Check the original rows">
    <strong>{total ? "Is this the full out-the-door price?" : "Is this the selling price before fees?"}</strong>
    <blockquote className="quote-text">{row.text}</blockquote>
    <p>{total ? "Confirm with the dealer that it includes taxes, registration, fees and required products before any deposit, trade or down payment." :
      "Confirm this is the price after included discounts and before taxes or additional charges."}</p>
    <div><button type="button" className="btn tinted" onClick={() =>
      confirm(total ? { claimed_otd: row.amount } : { selling_price: row.amount })}>
      I confirmed the {money(row.amount)} {total ? "total" : "price"}
    </button></div>
  </section>;
}
