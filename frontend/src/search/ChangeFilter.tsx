import { ArrowRight, CalendarRange, MapPin, Star } from "lucide-react";

import { Modal } from "../garage/ui";
import type { Adjustment, Filters, Report } from "./api";
import { budgetLabel } from "./filters";
import { referenceLine, vehicle } from "./listings";
import { changeName } from "./tradeoffs";

const icons = { radius: MapPin, prefer: Star, year: CalendarRange };

export default function ChangeFilter({ options, report, filters, close, change, picked }: {
  options: Adjustment[]; report: Report; filters: Filters; close: () => void;
  change: (option: Adjustment) => void; picked: boolean;
}) {
  const external = report.source === "autodev";
  const { counts, rows } = report.results;
  const total = counts.match + counts.check + counts.outside;
  return <Modal title="Try one change" eyebrow="Search options" onClose={close}>
    <div className="modal-body stack">
      <div className="find-note">
        <strong>{budgetLabel(filters)}</strong>
        <p>Each option changes just one filter. The counts below use the same {total} {total === 1 ? "ad" : "ads"}.
          {report.status === "partial" && " This search covered only part of the inventory."}</p>
      </div>
      <p className="hint">Now · {counts.match} {counts.match === 1 ? "match" : "matches"} · {counts.check} {counts.check === 1 ? "needs" : "need"} proof</p>
      {options.map((option) => {
        const name = changeName(filters, option);
        const Icon = icons[option.kind];
        const example = option.example !== null && rows[option.example]?.ad;
        const clear = option.matches - counts.match;
        return <article className="find-change" aria-label={name} key={option.kind + option.value}>
          <h3><Icon size={18} aria-hidden/>{name}</h3>
          <p><strong>{option.matches} {option.matches === 1 ? "match" : "matches"}</strong> · {option.checks} {option.checks === 1 ? "needs" : "need"} proof</p>
          {example && <p className="hint">
            {[example.dealer || vehicle(example), referenceLine(example)].filter(Boolean).join(" · ")}
            {option.example_group === "match" ? " would match." : " would still need proof."}
          </p>}
          {option.kind === "prefer" && <p className="hint">Include cars that lack this feature or don’t confirm it.</p>}
          {option.kind === "year" && <p className="hint">Keep your model and trim choices.</p>}
          <button className={"btn " + (clear > 0 ? "tinted" : "ghost")} onClick={() => change(option)}>
            {external ? "Review filters" : "Try this change"}<span className="sr-only"> · {name}</span><ArrowRight aria-hidden/>
          </button>
        </article>;
      })}
      <p className="hint">{external ? "Review and approve a new lookup before using Auto.dev again." :
        "You can undo the change. The source is checked again, so listings may change."}
        {picked && " A new search clears your comparison picks."}</p>
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" onClick={close}>Keep current filters</button>
    </footer>
  </Modal>;
}
