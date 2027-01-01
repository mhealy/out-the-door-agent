import { Link } from "react-router";
import { ArrowLeft, ArrowRight, Calculator, ChevronRight, Download, Plus, Printer } from "lucide-react";

import { differentArea } from "./registrationZip";
import { vehicleConflict } from "./vehicleConflict";
import { download } from "./library";
import { PossibleRevisions } from "./PossibleRevisions";
import { ArchiveButton } from "./ArchiveButton";
import { offerLimit, termsText } from "./model";
import { priceGap, sameDealer } from "./priceGap";
import { PriceDifference } from "./PriceDifference";
import { LeadNotice } from "./DecisionNotice";
import { unresolvedLead } from "./decision";
import { dateText, money, Status } from "./ui";
import { dateOfPrice, priceAge } from "./priceDate";
import { eligibleTotal, sortedEntries, useGarage, type Entry } from "./workspace";
import { useNarrowScreen } from "./useNarrowScreen";
import { visitPath } from "./visit";
import { exportRows } from "./worksheet";

type Row = { label: string; value: (e: Entry) => string | null; style?: string; private?: boolean };

const prices: Row[] = [
  { label: "Listed price", value: ({ offer }) => offer.advertised_price, style: "listed" },
  { label: "Selling price", value: ({ offer }) => offer.quote?.selling_price ?? null },
  { label: "Dealer fees", value: ({ check }) => check.subtotals.dealer },
  { label: "Required add-ons", value: ({ offer, check }) => check.subtotals.addon ?? (offer.quote?.addons === "none" ? "0" : null) },
  { label: "Tax & registration", value: ({ check }) => check.subtotals.government },
  { label: "Extra discounts", value: ({ check }) => check.subtotals.credit, style: "credits" },
  { label: "Calculated total", value: ({ check }) => check.calculated_total, style: "calculated" },
  { label: "Written total", value: ({ offer }) => offer.quote?.claimed_otd ?? null, style: "written" },
  { label: "Change vs. listing", value: ({ check }) => check.delta_from_listing },
  { label: "Budget left", private: true, value: ({ check }) => check.budget_remaining },
  { label: "Optional · excluded", value: ({ check }) => check.subtotals.optional },
];

const exportPrices = prices.filter((row) => !row.private);

function csv(entries: Entry[]) {
  return exportRows([
    ["Dealer", "Vehicle", "Color", "VIN or stock", "Status", "Cash rank", ...exportPrices.map((r) => r.label), "Terms", "Valid through", "Checks"],
    ...entries.map((e) => [e.dealer, e.vehicle, e.color, e.offer.reference, e.check.status,
      e.check.rank ? String(e.check.rank) : null, ...exportPrices.map((r) => r.value(e)),
      termsText(e.check.effective_terms, e.check.restrictions), e.check.valid_through,
      e.check.issues.map((issue) => issue.detail).join(" ")]),
  ]);
}

function ComparisonTable({ entries, printing }: { entries: Entry[]; printing?: boolean }) {
  const { show, plan, report, replies, sample } = useGarage();
  const rows = (printing ? exportPrices : prices).filter((r) => r.style === "written" || r.style === "calculated" || entries.some((entry) => r.value(entry) != null));
  const best = (e: Entry) => !replies.affected.length && e.check.rank === 1 && report.savings !== null && (printing || Number(e.check.budget_remaining) >= 0);
  return <table className="price-table">
    <caption className="sr-only">Itemized dealer offers in US dollars</caption>
    <thead><tr>
      <th scope="col">Cost breakdown</th>
      {entries.map((entry) => <th scope="col" key={entry.offer.id} className={best(entry) ? "low" : ""}>
        <button onClick={() => show({ kind: "details", entry, original: plan })}>
          <strong>{entry.dealer} <ChevronRight size={16}/></strong>
          <span>{[entry.vehicle, entry.color].filter(Boolean).join(" · ")}</span>
          {entry.offer.reference && <span className="vehicle-reference">{entry.offer.reference}</span>}
        </button>
        {entry.needsNewQuote ? <span className="status status-conditional">New quote needed</span> : <Status check={entry.check}/>}
      </th>)}
    </tr></thead>
    <tbody>
      {rows.map(({ label, value, style }) => <tr key={label} className={style}>
        <th scope="row">{label}</th>
        {entries.map((entry) => <td key={entry.offer.id} className={best(entry) ? "low" : ""}>
          {style === "credits" && value(entry) && "−"}{money(value(entry))}
        </td>)}
      </tr>)}
      <tr><th scope="row">Conditions</th>
        {entries.map((e) => <td key={e.offer.id}>{e.offer.quote ? termsText(e.check.effective_terms, e.check.restrictions) : "—"}</td>)}
      </tr>
      {!sample && entries.some((e) => e.offer.quote?.claimed_otd && !e.check.valid_through) &&
        <tr className="price-dates"><th scope="row">Price source</th>
          {entries.map((e) => <td key={e.offer.id}>{e.offer.quote?.claimed_otd
            ? priceAge(dateOfPrice(plan, e), printing ? undefined : report.as_of) : "—"}</td>)}
        </tr>}
      <tr><th scope="row">Valid through</th>
        {entries.map((e) => <td key={e.offer.id}>{e.check.valid_through ? dateText(e.check.valid_through) : "—"}</td>)}
      </tr>
      <tr className="checks"><th scope="row">Cash comparison</th>
        {entries.map((e) => <td key={e.offer.id}>
          {replies.affected.includes(e.offer.id) ? <strong>{e.needsNewQuote ?
            "Previous figures only. Get a new written quote." : vehicleConflict(e) ?
              "The worksheet may describe a different car." : differentArea(e, plan.shopping?.zip) ?
              "Check the registration ZIP before using this price." : "Check reply before using this price."}</strong> : e.check.rank
            ? <strong>{best(e) ? report.best_ids.length > 1 ? "Tied for lowest" : "Lowest price" :
                !printing && Number(e.check.budget_remaining) < 0 ? "Over budget" : report.savings === null ? "Only eligible quote" : `Ranked #${e.check.rank}`}</strong>
            : <ul>{e.check.issues.map((item, index) => <li key={item.code + index}>{item.detail}</li>)}</ul>}
        </td>)}
      </tr>
      <tr className="screen-only"><th scope="row">Offer details</th>
        {entries.map((entry) => <td key={entry.offer.id}>
          <button className="text-btn" onClick={() => show({ kind: "details", entry, original: plan })}>
            {entry.offer.quote ? "Review quote" : "View listing"} <ArrowRight/>
          </button>
        </td>)}
      </tr>
    </tbody>
  </table>;
}

export default function Comparison() {
  const { entries, plan, report, sample, link, show, replies, view: { hide, pair }, changeView } = useGarage();
  const mobile = useNarrowScreen(700);
  const ranked = sortedEntries(entries);
  const selected = ranked.filter((e) => !hide.includes(e.offer.id));
  const shown = selected.length ? selected : ranked;
  // On a phone the pair also chooses the two table columns. Wider tables
  // can show all offers, with any two shown cash quotes in the chart.
  // Keep a buyer-selected vehicle in the picker even if its terms change.
  // Substituting another car could silently change the chart or visit link.
  const options = mobile ? ranked : shown.filter((entry) => pair.includes(entry.offer.id) || eligibleTotal(entry.check));
  const first = options.find((e) => e.offer.id === pair[0]) ?? options[0];
  const second = options.find((e) => e !== first && e.offer.id === pair[1]) ?? options.find((e) => e !== first);
  const focus = first && second ? [first, second] : [];
  const visible = mobile ? focus.length ? focus : ranked : shown;
  const context = pair.length ? sortedEntries(focus) : visible;
  const comparable = context.filter((entry) => eligibleTotal(entry.check));
  const gap = priceGap(first, second, plan.budget);
  const cheaper = unresolvedLead(comparable[0], context, replies.affected);
  const pending = cheaper?.entry ?? context.find((entry) => !eligibleTotal(entry.check));
  const many = visible.length > 3;
  const provisional = visible.some((row) => replies.affected.includes(row.offer.id));
  const visit = !provisional && comparable.find((item) => Number(item.check.budget_remaining) >= 0);
  return <div className="compare-page">
    <div className="page-heading">
      <div>
        <Link className="crumb" to={link("/")}><ArrowLeft />{plan.name}{sample && " · Sample"}</Link>
        <h1>Compare offers</h1>
      </div>
      {entries.length > 0 && <div className="button-line screen-only">
        {!provisional && <><button className="btn ghost" onClick={() => download(csv(visible), `outthedoor-${report.as_of}.csv`, "text/csv;charset=utf-8")}><Download />Export CSV</button>
        <button className="btn ghost" onClick={() => window.print()}><Printer/>Print</button></>}
        {!sample && <button className="btn primary" disabled={entries.length >= offerLimit}
          onClick={() => show({ kind: "offer", original: plan })}><Plus/>Add offer</button>}
      </div>}
    </div>
    {entries.length > 0 && <div className="comparison-privacy screen-only hint">
      <span>Print and CSV leave out your budget. They include dealer names and vehicle IDs.</span>
      {visit && <Link className="text-btn" to={visitPath(plan.id, visit.offer.id)}>
        Single quote sheet for {visit.dealer} <ArrowRight size={15}/>
      </Link>}
    </div>}
    <PossibleRevisions/>
    {entries.length ? <>
      {pair.length > 0 && <div className="split screen-only pair-status">
        <p className="hint">Your selected pair · Rankings use all {entries.length} offers.</p>
        <button className="text-btn" onClick={() => changeView({ hide: [], pair: [] })}>Reset comparison</button>
      </div>}
      <p className="print-only kicker">
        {visible.length < entries.length ? "Selected offers" : "All offers"} · {dateText(report.as_of)}
      </p>
      {options.length > 2 && <div className="pair-picker screen-only">
        {focus.map((item, index) => <label key={index} className="field">Offer {index + 1}
          <select value={item.offer.id} onChange={(event) => changeView({
            pair: focus.map((e, i) => i === index ? event.target.value : e.offer.id),
            hide: mobile ? [] : hide,
          })}>
            {options.map((e) => <option value={e.offer.id} key={e.offer.id} disabled={e === focus[1-index]}>
              {[e.dealer, e.offer.reference, e.vehicle, e.color].filter(Boolean).join(" · ")}
            </option>)}
          </select>
        </label>)}
      </div>}
      {gap ? <PriceDifference gap={gap} key={[gap.lower.offer.id, gap.higher.offer.id, plan.revision, report.as_of].join(":")}/> :
        <div className="compare-intro">
          <div>
            <p className="kicker">{
              entries.length === 1 ? "1 offer" : `${visible.length} of ${entries.length} offers shown`} · {dateText(report.as_of)}</p>
            <h2>{!comparable.length ? "No comparable cash quotes in this view" : comparable.length === 1 ?
              `${comparable[0].dealer} · ${money(comparable[0].check.calculated_total)} out the door` :
              "Check the itemization before comparing totals"}</h2>
            {cheaper ? <LeadNotice lead={cheaper}/> : <p>Choose two reviewed cash quotes to see the price difference.</p>}
          </div>
          {provisional ? <p>These are saved figures. Check recent replies before planning a visit.</p> : pending ? <button className="btn primary screen-only" onClick={() =>
            show({ kind: "details", original: plan, entry: pending })}>Review {pending.dealer} <ArrowRight/></button>
            : first && Number(first.check.budget_remaining) < 0 ?
              <button className="btn primary screen-only" onClick={() => show({ kind: "details", original: plan, entry: first })}>
                Review price <ArrowRight/>
              </button>
            : <Link className="btn primary screen-only" to={link("/financing") + (first ? "&offer=" + first.offer.id : "")}>
              <Calculator/>Estimate payments
            </Link>}
        </div>}
      {entries.length > 2 && !mobile && <div className="selection screen-only">
        <strong>Show</strong>
        {ranked.map((e) => {
          const id = e.offer.id;
          const checked = visible.includes(e);
          const repeated = ranked.some((other) => other !== e && sameDealer(e, other));
          return <label key={id}>
            <input type="checkbox" checked={checked} disabled={checked && visible.length === 1}
              onChange={() => changeView({
                hide: checked ? [...hide, id] : hide.filter((item) => item !== id),
                pair: pair.includes(id) ? [] : pair,
              })} />
            {e.dealer}{repeated && " · " + (e.offer.reference || e.color || e.vehicle)}
          </label>;
        })}
        {hide.length > 0 && !pair.length && <button className="text-btn" onClick={() => changeView({ hide: [] })}>Show all</button>}
      </div>}
      <div className="card table-scroll screen-only" role="region" aria-label="Side-by-side costs" tabIndex={0}>
        <ComparisonTable entries={visible}/>
      </div>
      <div className="print-only">
        {Array.from({ length: Math.ceil(visible.length / 3) }, (_, i) =>
          <section key={i} className="print-group"><ComparisonTable printing entries={visible.slice(i * 3, i * 3 + 3)}/></section>)}
      </div>
      <div className="comparison-foot">
        <ArchiveButton/>
        <p>Amounts in USD. A dash means an amount is unavailable or doesn’t apply. Rankings use all reviewed, reconciled, current cash quotes in the active list, including hidden columns. Check that trim, mileage and equipment match your needs.</p>
        {visible.length < entries.length && <p className="screen-only">Print and CSV include only the offers shown.</p>}
        {many && <p className="screen-only">Scroll across or hide offers to narrow the table.</p>}
        <button className="text-btn screen-only" onClick={() => show({ kind: "help" })}>How prices are ranked <ArrowRight /></button>
      </div>
    </> : <div className="card empty-offers">
      <h2>{plan.archive?.length ? "No active offers" : "Start with an offer"}</h2>
      <ArchiveButton/>
      <p>Add a listing or a written quote to compare costs here.</p>
      <button className="btn primary" onClick={() => show({ kind: "offer", original: plan })}><Plus />Add offer</button>
    </div>}
  </div>;
}
