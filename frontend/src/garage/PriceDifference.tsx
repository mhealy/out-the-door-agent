import { useState } from "react";
import { Link } from "react-router";
import { Calculator, ChevronDown, MessageSquareText } from "lucide-react";

import { currentDraft } from "./contact";
import { cents } from "./model";
import { cautionText, sameDealer, type Gap } from "./priceGap";
import { money } from "./ui";
import { eligibleTotal, useGarage, type Entry } from "./workspace";
import "./priceDifference.css";

type Part = Gap["rows"][number];
const change = (amount: number) => (amount < 0 ? "−" : amount > 0 ? "+" : "") + money(Math.abs(amount) / 100);

function Items({ entry, label, kind }: { entry: Entry; label: string; kind: Part["kind"] }) {
  const quote = entry.offer.quote!;
  return <div>
    <h4>{label}</h4>
    {kind === "selling" ? <p>{money(quote.selling_price, true)}</p> : <>
      {quote.charges.filter((row) => row.kind === kind).map((row, i) =>
        <p key={i}>{row.name} <strong>{kind === "credit" && "−"}{money(row.amount, true)}</strong></p>)}
      {!quote.charges.some((row) => row.kind === kind) && <p>None</p>}
    </>}
  </div>;
}

export function PriceDifference({ gap }: { gap: Gap }) {
  const { lower, higher, rows, target, difference, caution } = gap;
  const { show, plan, link } = useGarage();
  const [open, select] = useState<Part["kind"] | null>(null);
  const sharedDealer = sameDealer(lower, higher);
  function name(entry: Entry) {
    if (!sharedDealer) return entry.dealer;
    return entry.dealer + " · " + (entry.offer.reference || entry.color || entry.vehicle);
  }
  const visible = rows.filter((row) => row.lower || row.higher || row.kind === "selling");
  const largest = Math.max(1, ...visible.map((row) => Math.abs(row.change)));
  const resume = currentDraft(higher, eligibleTotal(higher.check));
  const over = plan.budget && cents(plan.budget) < cents(lower.check.calculated_total!);
  const draft = target ? { id: lower.offer.id, total: target } : undefined;

  return <section aria-label="Price difference" className="card price-gap">
    <div className="gap-summary">
      <p className="kicker">Two reviewed cash quotes</p>
      <h2 aria-live="polite" aria-atomic="true">{difference ?
        <><em>{money(difference / 100)}</em> less at {name(lower)}</>
        : <>Tied at <em>{money(lower.check.calculated_total)}</em></>}</h2>
      <dl>
        {[lower, higher].map((entry) => <div className="split" key={entry.offer.id}>
          <dt>{name(entry)}</dt><dd>{money(entry.check.calculated_total)}</dd>
        </div>)}
      </dl>
      {caution && <p className="gap-warning">{cautionText[caution]}</p>}
      {over && <p className="gap-warning">Both prices exceed your budget.</p>}
      <div className="button-line screen-only">
        {(target || resume) && <button className="btn" onClick={() =>
          show({ kind: "draft", original: plan, entry: higher, priceMatch: draft })}>
          <MessageSquareText/>
          <span>{resume ? "Resume draft" : `Draft a ${money(target)} offer`}<small>For {higher.dealer}</small></span>
        </button>}
        <Link className="text-btn" to={link("/financing") + "&offer=" + lower.offer.id}><Calculator/>Estimate payments</Link>
      </div>
    </div>
    <div className="gap-chart">
      <h3>{name(higher)} vs. {name(lower)}</h3>
      <p className="hint screen-only">Select a row to see what each dealer included.</p>
      <div className="gap-lines">
        {visible.map(({ kind, label, change: delta }) => <div key={kind}>
          <button className={"gap-part " + (delta > 0 ? "increase" : delta < 0 ? "decrease" : "equal")}
            aria-expanded={open === kind} onClick={() => select(open === kind ? null : kind)}>
            <span><ChevronDown size={15}/>{label}</span>
            <span className="gap-bar" aria-hidden>
              {!!delta && <i style={{ width: Math.abs(delta) * 49 / largest + "%" }}/>}
            </span>
            <strong>{delta ? change(delta) : "Same"}</strong>
          </button>
          {open === kind && <div className="gap-expand screen-only">
            <Items entry={higher} label={name(higher)} kind={kind}/>
            <Items entry={lower} label={name(lower)} kind={kind}/>
          </div>}
        </div>)}
      </div>
      <div className="split gap-sum">
        <span>Out-the-door difference</span><strong>{change(difference)}</strong>
      </div>
    </div>
  </section>;
}
