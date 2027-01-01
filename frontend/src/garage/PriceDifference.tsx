import { useState } from "react";
import { garageBlock } from "./outreach";
import { Link } from "react-router";
import { Calculator, ChevronDown, MessageSquareText } from "lucide-react";

import { currentDraft, currentRequest } from "./contact";
import { TaxNotice } from "./DecisionNotice";
import { cents } from "./model";
import { cautionText, matchingTarget, sameDealer, type Gap } from "./priceGap";
import { dateText, money } from "./ui";
import { dateOfPrice, priceAge } from "./priceDate";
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
  const { lower, higher, rows, difference, caution } = gap;
  const [checked, confirm] = useState(false);
  const target = matchingTarget(gap, checked);
  const { show, plan, link, replies, report, sample } = useGarage();
  const provisional = [lower, higher].some((entry) => replies.affected.includes(entry.offer.id));
  const [open, select] = useState<Part["kind"] | null>(null);
  const sharedDealer = sameDealer(lower, higher);
  const showDates = !sample && (!lower.check.valid_through || !higher.check.valid_through);
  function name(entry: Entry) {
    if (!sharedDealer) return entry.dealer;
    return entry.dealer + " · " + (entry.offer.reference || entry.color || entry.vehicle);
  }
  const visible = rows.filter((row) => row.lower || row.higher || row.kind === "selling");
  const largest = Math.max(1, ...visible.map((row) => Math.abs(row.change)));
  const checkLower = lower.draft || currentRequest(lower) || garageBlock(plan, lower);
  const blocked = garageBlock(plan, higher);
  const resume = currentDraft(higher, eligibleTotal(higher.check));
  const remaining = plan.budget ? cents(plan.budget) - cents(lower.check.calculated_total!) : null;
  const over = remaining !== null && remaining < 0;
  const draft = target ? { id: lower.offer.id, total: target } : undefined;

  return <section aria-label="Price difference" className="card price-gap">
    <div className="gap-summary">
      <p className="kicker">{provisional ? "Saved prices · Check recent replies" : "Two reviewed cash quotes"}</p>
      <h2 aria-live="polite" aria-atomic="true">{difference ?
        <><em>{money(difference / 100)}</em> less at {name(lower)}</>
        : <>Tied at <em>{money(lower.check.calculated_total)}</em></>}</h2>
      <dl>
        {[lower, higher].map((entry) => <div className="gap-price" key={entry.offer.id}>
          <dt>{name(entry)}</dt><dd>{money(entry.check.calculated_total)}</dd>
          {showDates && <dd className="quote-age screen-only">
            {entry.check.valid_through ? "Valid through " + dateText(entry.check.valid_through)
              : priceAge(dateOfPrice(plan, entry), report.as_of)}
          </dd>}
        </div>)}
      </dl>
      {showDates && <p className="gap-warning screen-only">Confirm prices that have no end date.</p>}
      {caution && <p className="gap-warning">{cautionText[caution]}</p>}
      {!provisional && <TaxNotice gap={gap}/>}
      {over && <p className="gap-warning screen-only">Both prices exceed your budget. Even the lower price is <strong>{money(-remaining / 100)} over budget</strong>.</p>}
      {!provisional && !blocked && gap.canMatch && <label className="gap-check screen-only">
        <input type="checkbox" checked={checked} onChange={(event) => confirm(event.target.checked)}/>
        <span>I checked the trim, mileage, condition and registration terms. These cars are comparable for a price match.</span>
      </label>}
      {!provisional && <div className="button-line screen-only">
        {!blocked && !over && (target || resume) && <button className="btn" onClick={() =>
          show({ kind: "draft", original: plan, entry: higher, priceMatch: draft })}>
          <MessageSquareText/>
          <span>{resume ? "Resume draft" : `Draft a ${money(target)} offer`}<small>For {higher.dealer}</small></span>
        </button>}
        {over ? <button className="btn" onClick={() => show({
          kind: checkLower ? "details" : "draft", original: plan, entry: lower,
        })}>
          <MessageSquareText/>{checkLower ? "Review messages" : "Ask for a lower price"}
        </button> : <Link className="text-btn" to={link("/financing") + "&offer=" + lower.offer.id}><Calculator/>Estimate payments</Link>}
      </div>}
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
