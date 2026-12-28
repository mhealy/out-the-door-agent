import { ChevronDown, Landmark } from "lucide-react";
import { Link } from "react-router";
import { PaymentAmounts, PairedSources } from "./OfferOptions";
import { availablePair, optionCaution, pairLink } from "./pairedLoans";
import { dateText, money } from "./ui";
import { useGarage, type Entry } from "./workspace";

export function PriceLinks() {
  const { entries, plan, replies } = useGarage();
  const active = entries.filter((entry) => availablePair(entry, replies.affected));
  if (!active.length) return null;
  return <section className="card payoff-questions stack screen-only">
    <h2>Compare both prices</h2>
    <p className="hint">Estimate dealer financing against your own lender. Confirm both offers first.</p>
    {active.map((entry) => <Link className="text-btn" key={entry.offer.id} to={pairLink(plan.id, entry.dealerOption!.id)}>
      <Landmark/>{[entry.dealer, entry.offer.reference || entry.vehicle,
        money(entry.dealerOption!.quote.claimed_otd) + " vs " + money(entry.offer.quote?.claimed_otd)].join(" · ")}
    </Link>)}
  </section>;
}

export function LinkedPrices({ entry }: { entry: Entry }) {
  const prices = entry.check.lender_comparison!;
  const { valid_through } = entry.check;
  return <>
    <div className="lender-identity">
      <h2>{entry.dealer}</h2>
      <p>{[entry.vehicle, entry.color, entry.offer.reference].filter(Boolean).join(" · ")}</p>
    </div>
    <PaymentAmounts entry={entry}/>
    <div className="example-note">
      <p><strong>Estimate only.</strong> {optionCaution(entry)} Check both dates and lender eligibility.</p>
    </div>
    <details className="disclosure">
      <summary>Check both messages <ChevronDown size={16}/></summary>
      <div className="stack">
        <PairedSources entry={entry}/>
        <p className="hint">Dealer financing · {prices.dealer_valid_through ?
          "Valid through " + dateText(prices.dealer_valid_through) : "Check expiry"}</p>
        <p className="hint">My lender · {valid_through ? "Valid through " + dateText(valid_through) : "Check expiry"}</p>
      </div>
    </details>
  </>;
}
