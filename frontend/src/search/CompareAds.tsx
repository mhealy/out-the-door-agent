import { Fragment, useState } from "react";
import { dateTimeText, Modal, money } from "../garage/ui";
import type { Candidate, Filters, Report } from "./api";
import { adLabel, availability, budgetPosition, distance, feeRoom, groupText, identity } from "./facts";
import { budgetLabel, sourceName } from "./filters";
import { canReview, ListingAction } from "./ListingAction";
import { priceTerms, referenceLine, vehicle } from "./listings";

type Field = [label: string, read: (row: Candidate) => string, caution?: (row: Candidate) => boolean];
const equipment = { listed: "Listed", absent: "Reported absent", unknown: "Unconfirmed" };

function priorities(filters: Filters): Field[] {
  const rows: Field[] = [];
  for (const [names, priority] of [[filters.required, "Required"], [filters.avoided, "Avoid"], [filters.preferred, "Preferred"]] as const) {
    for (const name of names) rows.push([name + " · " + priority, (row) => {
      const observation = row.equipment[name];
      return observation === "listed" || observation === "absent" ? equipment[observation] : equipment.unknown;
    }]);
  }
  return rows;
}

export default function CompareAds({ list, filters, close, report, review }: {
  list: Candidate[]; filters: Filters; close: () => void; report: Report; review: (row: Candidate) => void;
}) {
  const [differences, toggle] = useState(false);
  const sample = report.source === "sample";
  const actions = list.some((row) => canReview(row, report) || row.ad.url);
  const facts: Field[] = [
    ["Advertised", (row) => row.ad.price ? money(row.ad.price) : "Unknown"],
    ["Price terms", (row) => priceTerms(row.ad)],
    ["Written total", (row) => row.example_total ? money(row.example_total) + " (example)" : "Not supplied"],
    ...priorities(filters),
    ["Vehicle", (row) => vehicle(row.ad)], ["Reference", (row) => referenceLine(row.ad) || "Unreported"],
    ["Distance", (row) => distance(row.ad, filters.radius)],
    ["Location", (row) => [row.ad.city, row.ad.state, row.ad.dealer_zip].filter(Boolean).join(" · ") || "Unknown"],
    ["Details", (row) => identity(row.ad)],
    ["Interior", (row) => row.ad.interior || "Unknown"],
    ["Status", (row) => availability[row.ad.availability]],
    ["Source update", (row) => row.ad.updated_at ? dateTimeText(row.ad.updated_at) : "Unknown"],
    ["Equipment listed", (row) => row.ad.features.join(", ") || "Unknown"],
    ["Still needed", (row) => row.missing.join(" ") || "Confirm availability and written terms."],
    ["Conflicts", (row) => row.conflicts.join(" ") || "None listed"],
  ];
  if (list.some((row) => !row.example_total && feeRoom(filters, row.ad))) {
    facts.splice(3, 0, ["Room for fees", (row) => row.example_total ? "See example total" : feeRoom(filters, row.ad) || "Unknown"]);
  }
  if (filters.price_limit) {
    facts.splice(3, 0, [
      filters.price_basis === "ad" ? "Against ad limit" : "Against total limit",
      (row) => budgetPosition(filters, row)!.label,
      (row) => budgetPosition(filters, row)!.over,
    ]);
  }
  const fields = facts.map(([field, read, caution]) => ({ field, values: list.map(read), caution }))
    .filter(({ field, values }) => !differences || field === "Price terms" || new Set(values).size > 1);
  return <Modal title="Compare listings" eyebrow={sample ? "Practice · fictional cars" : sourceName[report.source]} onClose={close} wide>
    <div className="modal-body stack">
      <div className="find-note">
        <p>{budgetLabel(filters)}. These ads don’t change the ranked quotes in your garage.</p>
        {!sample && !report.can_save && <p>{report.status === "partial" && "Partial results · "}Viewing only. Check availability and terms with the seller.</p>}
      </div>
      {list.some((row) => row.shared_vin) && <p className="find-warning">Check the VIN. Another seller may be advertising the same vehicle.</p>}
      <label className="find-diff"><input type="checkbox" checked={differences} onChange={(e) => toggle(e.target.checked)}/>
        Show differences only</label>
      <div className="find-compare" style={{ "--columns": list.length } as React.CSSProperties}>
        <div className="find-columns">{list.map(({ ad, group }, i) =>
          <div key={i} className={"find-" + group}>
            <strong>{ad.dealer || "Seller unknown"}</strong>
            <span>{ad.stock || (ad.vin ? "…" + ad.vin.slice(-6) : vehicle(ad))}</span>
            <span className="find-badge">{groupText[group]}</span>
          </div>)}</div>
        {actions && <div className="find-columns find-actions">{list.map((row, i) =>
          <div key={i}><ListingAction row={row} report={report} compact review={() => review(row)}/></div>
        )}</div>}
        {fields.map(({ field, values, caution }) => <Fragment key={field}>
          <h3>{field}</h3>
          <div className="find-columns">{values.map((value, i) =>
            <p key={i} className={caution?.(list[i]) ? "find-over" : undefined}>
              <span className="sr-only">{adLabel(list[i].ad)} </span>{value}
            </p>)}</div>
        </Fragment>)}
      </div>
    </div>
    <footer className="modal-actions"><button className="btn primary" onClick={close}>Back to results</button></footer>
  </Modal>;
}
