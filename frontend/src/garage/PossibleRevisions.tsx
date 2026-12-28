import { ChevronRight, History } from "lucide-react";
import { dateText, money } from "./ui";
import { useGarage } from "./workspace";

export function PossibleRevisions() {
  const { entries, plan, show } = useGarage();
  const paused = entries.filter(({ check }) => check.issues.some(({ code }) => code === "duplicate"));
  if (!paused.length) return null;
  return <section className="possible-revisions" aria-label="Possible revisions">
    <h2><History size={20}/>Check for revisions</h2>
    <p>{paused.length} offers may repeat the same car. They’re out of comparisons.
      Open the older quote to archive it, or edit the vehicle IDs if these are different cars.</p>
    <div className="screen-only">
      {paused.map((entry) => <button key={entry.offer.id}
        onClick={() => show({ kind: "details", entry, original: plan })}>
        <span><strong>{entry.dealer}</strong>
          <span>{[entry.offer.reference || entry.vehicle, dateText(entry.quoteAt ?? entry.updated)].join(" · ")}</span>
        </span>
        <strong>{money(entry.offer.quote?.claimed_otd)}</strong>
        <ChevronRight size={17} aria-hidden/>
      </button>)}
    </div>
  </section>;
}
