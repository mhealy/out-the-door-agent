import { Link } from "react-router";
import { CircleAlert } from "lucide-react";
import { quoteBasis } from "./continuity";
import { orderReference, prepareSheet, visitPath } from "./visit";
import { assessVisit, type Visit } from "./visitSession";
import { useGarage } from "./workspace";

// A saved estimate or a price entered by hand has no vehicle key. A prior
// visit is a reminder, never evidence for this contract, even at the same
// price. Don't transfer another vehicle's figures into the lender questions.
export function DetachedOrders({ visits, modified, onBack }: {
  visits: Visit[]; modified: boolean; onBack?: () => void;
}) {
  const { entries, plan, report, replies, sample, link } = useGarage();
  if (!visits.length) return <p className="contract-independent">
    Order and vehicle ID not compared. Check the buyer’s order and VIN against the car.
  </p>;
  return <section className="contract-order" aria-label="Order not compared">
    <h2><CircleAlert size={20}/>Order and vehicle ID not compared</h2>
    <p>These loan figures aren’t linked to a car. Check which order applies before signing.</p>
    <ul className="screen-only">
      {visits.map((visit) => {
        const entry = entries.find((row) => row.offer.id === visit.offer);
        if (!entry) return null;
        const sheet = prepareSheet(entry, report.as_of, sample, entry.check.finance_price ? "finance" : "cash");
        const current = sheet && !replies.affected.includes(visit.offer);
        const earlier = visit.basis !== quoteBasis(entry);
        const name = [entry.dealer, entry.offer.reference || entry.vehicle].filter(Boolean).join(" · ");
        const status = !current || earlier ? "Recheck the latest quote before using this order." :
          orderReference(sheet.reference, visit.inputs.id) === "different" ? "Vehicle ID differs between the order and quote." :
          assessVisit(sheet, visit.basis, visit, null).findings.length ? "The order still has open questions." :
          "The order was checked separately.";
        return <li key={visit.offer}>
          <strong>{name}</strong> · {status}{" "}
          {current && !earlier && visit.inputs.delivery && "Check the delivery condition on this order. "}
          {onBack ? <button type="button" className="text-btn" onClick={onBack}>Review visit</button> :
            <Link className="text-btn" to={current ? visitPath(plan.id, visit.offer) : link("/")} onClick={(event) => {
              if (modified && !window.confirm("Leave this check and discard these contract figures?")) event.preventDefault();
            }}>{current ? "Review visit" : "Review offers"}<span className="sr-only"> for {name}</span></Link>}
        </li>;
      })}
    </ul>
  </section>;
}
