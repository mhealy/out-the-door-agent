import { missingTerms } from "./registrationZip";
import { FileText } from "lucide-react";
import type { Listing, Plan } from "./model";
import type { Panel } from "./workspace";

// A selective restore may leave no inbox, including in the offline file.
// Give the buyer a direct path to supply current terms for the same car.
export function MissingReply({ plan, entry, show }: {
  plan: Plan; entry: Listing; show: (panel: Panel) => void;
}) {
  return <div className="stack">
    <h3>New written quote needed</h3>
    <p><strong>{entry.dealer} · {entry.offer.reference || entry.vehicle}</strong> · {missingTerms(entry)}
      The saved price is for reference only. Get the latest itemized terms before comparing.</p>
    <div><button type="button" className="btn primary screen-only" onClick={() => show({
      kind: "offer", original: plan, listing: entry, quote: true, revision: true, sourceFirst: true,
    })}><FileText/>Add current quote</button></div>
  </div>;
}
