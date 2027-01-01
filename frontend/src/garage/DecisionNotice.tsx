import { type requiredProducts, taxReversal, type unresolvedLead } from "./decision";
import type { Gap } from "./priceGap";
import { money } from "./ui";

export function TaxNotice({ gap }: { gap: Gap | null }) {
  const reversal = taxReversal(gap);
  if (!gap || !reversal) return null;
  return <p className="gap-warning"><strong>Sales tax changes the order.</strong> Before the separately listed tax, {gap.lower.dealer} is
    {" "}{money(reversal.beforeTax / 100)} higher. Its tax figure is {money(reversal.tax / 100)} lower.
    Ask both dealers to confirm the same registration ZIP, taxable amount and rate.</p>;
}

export function LeadNotice({ lead }: { lead: ReturnType<typeof unresolvedLead> }) {
  if (!lead) return null;
  return <p className="gap-warning"><strong>{lead.entry.dealer} wrote {money(lead.total)}</strong>, {money(lead.difference / 100)} below
    the lowest reviewed cash quote. It’s still out of the ranking. {lead.reason}</p>;
}

export function ProductsNotice({ products }: { products: ReturnType<typeof requiredProducts> }) {
  if (!products) return null;
  return <p className="gap-warning"><strong>{money(products.amount / 100)} in required products</strong> is already
    included in this price{products.names.length ? " (" + products.names.join(", ") + ")" : ""}.
    Ask about an equivalent car without them.</p>;
}
