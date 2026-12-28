import { Fragment, useState } from "react";
import { ArrowRight, Check, ChevronDown, CircleCheck, CircleHelp, Columns2, ExternalLink, MapPin, MinusCircle, Plus, Split, Undo2 } from "lucide-react";
import { cents, type Plan } from "../garage/model";
import { dateTimeText, Modal, money } from "../garage/ui";
import type { Ad, Adjustment, Candidate, Choice, Filters, Group, Report } from "./api";
import ModelBrowser from "./ModelBrowser";
import ChangeFilter from "./ChangeFilter";
import { applyAdjustment } from "./tradeoffs";
import { CarArt } from "./CarArt";
import { duplicates, priceTerms, referenceLine, vehicle } from "./listings";
import { budgetLabel, sourceName } from "./filters";

export const statusText = {
  disabled: "This inventory source is off. Choose a connected source or check an ad yourself.",
  unavailable: "The inventory source isn’t responding. Your filters are still here.",
  access: "The inventory provider didn’t accept this server’s access. Try another source.",
  rate_limited: "The inventory provider needs a pause. Try again later.",
  quota: "This server has reached its monthly inventory limit.",
  invalid: "The inventory source returned data we couldn’t verify.",
  unsupported_area: "We can’t measure a radius from that ZIP. Check the ZIP or choose another area.",
  partial: "Only part of this inventory could be checked.",
  ok: "",
};

const availability = {
  sold: "Reported sold", removed: "Listing removed", in_transit: "In transit",
  listed: "Listed · confirm availability", unknown: "Availability unknown",
};
const groupText = { match: "Matches", check: "Needs proof", outside: "Ruled out" };
const groupIcon = { match: CircleCheck, check: CircleHelp, outside: MinusCircle };

function distance(ad: Ad) {
  const miles = ad.distance_miles;
  if (miles === null) return "Distance unknown";
  if (ad.distance_basis === "sample") return miles + " mi";
  if (miles === 0 && ad.distance_basis === "zip") return "Same ZIP area";
  return "≈ " + (miles < 0.1 ? "<0.1" : miles.toFixed(1)) + " mi";
}

function identity(ad: Ad) {
  return [ad.certified ? "Certified pre-owned" : ad.condition === "used" ? "Used" : ad.condition === "new" ? "New" : "Condition unknown",
    ad.mileage === null ? "Mileage unknown" : ad.mileage.toLocaleString("en-US") + " mi", ad.exterior].filter(Boolean).join(" · ");
}

function moneyGap(limit: string, amount: string, strict: boolean) {
  const diff = cents(limit) - cents(amount);
  if (!diff) return strict ? "At your strict limit" : "At your limit";
  return money(Math.abs(diff) / 100) + (diff < 0 ? " over your limit" : " below your limit");
}

export function ListingFacts({ row, filters }: { row: Candidate; filters: Filters }) {
  const { ad } = row;
  const facts = [
    ["Vehicle", identity(ad)], ["Dealer", [ad.dealer, ad.city, ad.state, ad.dealer_zip].filter(Boolean).join(" · ")],
    ["Reference", referenceLine(ad)], ["Advertised", ad.price ? money(ad.price) + " · " + priceTerms(ad) : "Price unknown"],
    ["MSRP", ad.msrp ? money(ad.msrp) : null], ["Example written total", row.example_total && money(row.example_total)],
    ["Location", distance(ad) + (ad.distance_basis === "zip" ? " between ZIP areas" : ad.distance_basis === "location" ? " from ZIP area to listing" : "")],
    ["Status", availability[ad.availability]], ["Source update", ad.updated_at ? dateTimeText(ad.updated_at) : "No update date"],
    ["Colors", (ad.exterior || "Unknown exterior") + " · " + (ad.interior || "Unknown interior")],
    ["Listed equipment", ad.features.join(", ") || "Unreported"],
    ["Confirmed absent", ad.absent_features.length ? ad.absent_features.join(", ") : null],
    ["Confirmed filters", row.confirmed.length ? row.confirmed.join(" · ") : null],
    ["Preferences met", filters.preferred.length ? row.preferences.join(", ") || "None confirmed" : null],
  ];
  return <dl className="find-facts">
    {facts.map(([key, value]) => value && <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function DealerLink({ ad }: { ad: Ad }) {
  return ad.url && <a className="text-btn" href={ad.url} target="_blank" rel="noreferrer noopener">
    Open listing<ExternalLink aria-hidden/>
  </a>;
}

function SavedStatus({ ad, plan }: { ad: Ad; plan: Plan }) {
  const records = duplicates(plan, ad);
  const saved = records.find((record) => record.kind !== "shared");
  if (!saved) return records.length ? <p className="find-warning">Same VIN as a different seller in {plan.name}.</p> : null;
  const { item, archived, kind, priceChanged } = saved;
  const prior = item.inventory ? item.inventory.price : item.offer.advertised_price;
  return <p className={priceChanged || kind === "replaced" ? "find-warning" : "find-reasons"}>
    {kind === "replaced" ? "Vehicle ID differs from a saved listing" : archived ? "Archived" : "Saved"} in {plan.name}
    {priceChanged && kind === "same" && " · " + (prior ? "Previous ad " + money(prior) : "New price listed")}
  </p>;
}

function ResultCard({ row, report, filters, pick, picked, full, review, plan }: {
  row: Candidate; report: Report; filters: Filters; pick: () => void;
  picked: boolean; full: boolean; review: () => void; plan?: Plan;
}) {
  const { ad, group, example_total: total } = row;
  const sample = report.source === "sample";
  const limit = filters.price_limit;
  const Icon = groupIcon[group];
  const title = group !== "match" ? groupText[group] :
    limit ? filters.price_basis === "ad" ? "Ad fits" : "Written total fits" : "Matches filters";
  const reasons = group === "match" ? row.preferences.length ?
    ["Preferred " + row.preferences.join(", ")] :
    row.confirmed.filter((x) => !["Vehicle choice", "Ad fits", "Written total fits", "Within radius", "New", "Used"].includes(x))
    : [...row.conflicts, ...row.missing];
  const canAsk = (report.can_save || sample) && row.reviewable;
  const showGap = filters.price_basis === "otd" && limit && ad.price && !total && ad.price_terms === "unconditional";
  const inactive = ad.availability === "removed" || ad.availability === "sold";
  const ident = [ad.dealer, ad.stock ?? ad.vin].filter(Boolean).join(" ");
  return <article aria-label={ident || vehicle(ad)} className={"find-card card find-" + group}>
    <div className="find-card-content">
      <div className="find-visual">
        <CarArt ad={ad}/>
        <span>{ad.stock ? "Stock " + ad.stock : ad.vin ? "VIN · " + ad.vin.slice(-6) : "No vehicle ID"}</span>
      </div>
      <div className="find-card-main">
        <div className="find-card-head">
          <div>
            <span className="find-badge"><Icon aria-hidden/>{title}</span>
            <h3>{vehicle(ad)}</h3>
          </div>
          <div className="find-price">
            <strong>{ad.price ? money(ad.price) : "Ask"}</strong>
            <span>{ad.price ? "Advertised" : "Price unknown"}</span>
          </div>
        </div>
        <p className="find-dealer"><strong>{ad.dealer || "Seller unknown"}</strong>
          <span><MapPin aria-hidden size={15}/>{distance(ad)}</span>
        </p>
        <p className="find-meta">{identity(ad)}</p>
      </div>
    </div>
    <div className="find-proof">
      {ad.price_terms !== "unconditional" && ad.price && <p className="find-warning">{priceTerms(ad)}</p>}
      {total && <p>Example written total <strong>{money(total)}</strong>
        {limit && <span className={cents(total) > cents(limit) || (filters.under_price && cents(total) === cents(limit)) ? "find-over" : ""}>
          {" · "}{moneyGap(limit, total, filters.under_price)}</span>}
      </p>}
      {showGap && <p>Ad is {moneyGap(limit, ad.price!, filters.under_price)} before taxes and fees.</p>}
      {reasons.length > 0 && <p className="find-reasons">
        {group === "match" && <Check size={15} aria-hidden/>}
        {reasons.slice(0, 2).join(group === "match" ? " · " : " ")}
        {reasons.length > 2 && " +" + (reasons.length - 2) + " more"}
      </p>}
      {row.shared_vin && <p className="find-warning">Another seller lists this same VIN.</p>}
      {row.conflicting_ads && <p className="find-warning">This seller’s ads disagree. Verify the vehicle before acting.</p>}
      {report.source === "dealer" && plan && <SavedStatus ad={ad} plan={plan}/>}
      {!sample && <p className="find-time">
        {availability[ad.availability]} · {ad.updated_at ? "Updated " + dateTimeText(ad.updated_at) : "Update time unknown"}
      </p>}
    </div>
    <div className="find-card-footer">
      <details className="find-details">
        <summary className="text-btn">Details<ChevronDown aria-hidden/></summary>
        <div className="stack">
          <ListingFacts row={row} filters={filters}/>
          {!!(row.conflicts.length + row.missing.length) && <ul>{[...row.conflicts, ...row.missing].map((reason) =>
            <li key={reason}>{reason}</li>)}</ul>}
          <p className="hint">{sourceName[report.source]} · Checked {dateTimeText(report.observed_at)}. Confirm availability and all charges before traveling.</p>
          {!inactive && <DealerLink ad={ad}/>}
        </div>
      </details>
      <div className="button-line">
        {!inactive && <button className={"btn " + (picked ? "tinted" : "ghost")} onClick={pick}
          disabled={!picked && full} aria-label={"Compare " + ident} aria-pressed={picked}>
          {picked ? <Check aria-hidden/> : <Plus aria-hidden/>}Compare
        </button>}
        {canAsk ? <button className={"btn " + (group === "match" ? "primary" : "tinted")} onClick={review}>
          Review car<ArrowRight aria-hidden/>
        </button> : !inactive && ad.url && <DealerLink ad={ad}/>}
      </div>
    </div>
  </article>;
}

function CompareAds({ list, filters, close, sample }: {
  list: Candidate[]; filters: Filters; close: () => void; sample: boolean;
}) {
  const facts: [string, (row: Candidate) => string][] = [
    ["Vehicle", (row) => vehicle(row.ad)], ["Reference", (row) => referenceLine(row.ad) || "Unreported"],
    ["Advertised", (row) => row.ad.price ? money(row.ad.price) : "Unknown"],
    ["Price terms", (row) => priceTerms(row.ad)],
    ["Written total", (row) => row.example_total ? money(row.example_total) + " (example)" : "Not supplied"],
    ["Distance", (row) => distance(row.ad)], ["Details", (row) => identity(row.ad)],
    ["Status", (row) => availability[row.ad.availability]],
    ["Source update", (row) => row.ad.updated_at ? dateTimeText(row.ad.updated_at) : "Unknown"],
    ["Equipment listed", (row) => row.ad.features.join(", ") || "Unknown"],
    ["What fits", (row) => row.confirmed.join(", ") || "Unconfirmed"],
    ["Still needed", (row) => row.missing.join(" ") || "Confirm availability and written terms."],
    ["Conflicts", (row) => row.conflicts.join(" ") || "None listed"],
  ];
  return <Modal title="Compare listings" eyebrow={sample ? "Practice · fictional cars" : "Dealer ads"} onClose={close} wide>
    <div className="modal-body stack">
      <div className="find-note">{budgetLabel(filters)}. These ads don’t change the ranked quotes in your garage.</div>
      {list.some((row) => row.shared_vin) && <p className="find-warning">Check the VIN. Two sellers may be advertising the same vehicle.</p>}
      <div className="find-compare" style={{ "--columns": list.length } as React.CSSProperties}>
        <div className="find-columns">{list.map(({ ad }, i) => <strong key={i}>{ad.dealer || vehicle(ad)}</strong>)}</div>
        {facts.map(([field, read]) => <Fragment key={field}>
          <h3>{field}</h3>
          <div className="find-columns">{list.map((row, i) => <p key={i}><span className="sr-only">{row.ad.dealer} </span>{read(row)}</p>)}</div>
        </Fragment>)}
      </div>
    </div>
    <footer className="modal-actions"><button className="btn primary" onClick={close}>Back to results</button></footer>
  </Modal>;
}

export function Results({ report, filters, change: tryOption, undo, review, edit, plan, chooseModels }: {
  report: Report; filters: Filters; change: (option: Adjustment) => void; undo?: { label: string; apply: () => void };
  review: (item: Candidate) => void; edit: () => void; plan?: Plan;
  chooseModels: (vehicles: Choice[]) => void;
}) {
  const [group, filter] = useState<Group | "leads">("leads");
  const [shortlist, change] = useState<Candidate[]>([]);
  const [compare, show] = useState(false);
  const [explore, preview] = useState(false);
  const [browse, openCatalog] = useState(false);
  const { catalog } = report.results;
  const { counts, rows, alternatives, repeated, distinct_vins: vins } = report.results;
  const options = alternatives.filter((option) =>
    !(report.source === "autodev" && option.kind === "radius") && applyAdjustment(filters, option));
  const wider = options.find((option) => option.kind === "radius" && option.matches > 0);
  const eligible = counts.match;
  const leads = eligible + counts.check;
  const all = leads + counts.outside;
  const visible = rows.filter((x) => group === "leads" ? x.group !== "outside" : x.group === group);
  const showing = group === "leads" ? leads : counts[group];
  const partial = report.status === "partial";
  const sample = report.source === "sample";
  const groups = { leads: "All leads", ...groupText };
  const full = shortlist.length === 3;
  const count = shortlist.length;
  return <section className="find-list" aria-label="Search results">
    {partial && <div role="status" className="find-caution">
      <strong>Partial results</strong>
      <p>Checked {all + repeated} ads{report.total !== null && " of " + report.total} on {report.pages} {report.pages === 1 ? "page" : "pages"}.
        {report.skipped > 0 && " Skipped " + report.skipped + " unreadable " + (report.skipped === 1 ? "row." : "rows.")}
        {report.interrupted && " " + statusText[report.interrupted]} Counts apply only to these results.</p>
    </div>}
    <div className="find-lead">
      <div className="find-tally" role="status">
        <h2>{eligible ? eligible === 1 ? "1 match" : eligible + " matches" : "No confirmed matches"}</h2>
        <p>{counts.check > 0 ? counts.check + " " + (counts.check === 1 ? "listing needs" : "listings need") + " proof" :
          leads ? "All current leads meet the selected filters" : "No leads in these results"}<span> · {all} {all === 1 ? "ad" : "ads"} checked</span></p>
      </div>
      {count >= 2 ? <button type="button" className="btn primary" onClick={() => show(true)}>
        <Columns2 aria-hidden/>Compare {count} cars</button> : count === 1 ? <span className="find-pick" role="status">Choose one more to compare</span> :
        options.length ? <button className="text-btn find-explore" onClick={() => preview(true)}>
          <Split aria-hidden/>Try one change</button> :
          <span className="find-sort">Preferences first, then distance</span>}
    </div>
    <div className="find-tabs" role="group" aria-label="Show results">
      {(["leads", "match", "check", "outside"] as const).map((key) =>
        <button type="button" key={key} onClick={() => filter(key)} aria-pressed={group === key}>
          {groups[key]} <span>{key === "leads" ? leads : counts[key]}</span>
        </button>)}
    </div>
    {count > 0 && <div className="find-picks split">
      <span>{shortlist.map((x) => x.ad.dealer || x.ad.stock).join(" · ")}{full && " · 3 of 3"}</span>
      <button className="text-btn" onClick={() => change([])}>Clear picks</button>
    </div>}
    {catalog?.items.length && !filters.choices.length && !filters.reference && group !== "outside" ?
      <button className="btn ghost find-browse" onClick={() => openCatalog(true)}>
        Browse {catalog.models} {catalog.models === 1 ? "model" : "models"}<ArrowRight aria-hidden/>
      </button> : null}
    {eligible === 0 && <div className="find-note">
      <p>{filters.price_basis === "otd" && filters.price_limit ? "An ad alone can’t prove an out-the-door total. " : ""}
        {leads ? "Check what’s missing before ruling a car out." : all ? "See the ruled-out cars for the exact conflicts, or edit your filters." :
          "No ads came back from this source. Try another source or edit your search."}</p>
      {wider && <button type="button" className="text-btn" onClick={() => tryOption(wider)}>
        Extend to {filters.under_radius && "under "}{wider.value} mi for {wider.matches === 1 ? "1 match" : wider.matches + " matches"}<ArrowRight aria-hidden/>
      </button>}
      {!wider && <button type="button" className="text-btn" onClick={edit}>Review search limits<ArrowRight aria-hidden/></button>}
    </div>}
    {undo && <button type="button" className="text-btn" onClick={undo.apply}><Undo2/>{undo.label}</button>}
    {showing > visible.length && <p className="hint">Showing {visible.length} of {showing}. Narrow your search to see more detail.</p>}
    {visible.map((row) => <ResultCard key={rows.indexOf(row)} row={row} filters={filters} report={report} plan={plan}
      picked={shortlist.includes(row)} full={full} review={() => review(row)} pick={() => change(
        shortlist.includes(row) ? shortlist.filter((x) => x !== row) : [...shortlist, row],
      )}/>)}
    {!visible.length && (group !== "leads" || !!leads) && <p className="find-empty">No ads in this group.</p>}
    <p className="hint find-bottom">{sourceName[report.source]} · Checked {dateTimeText(report.observed_at)}.
      {" "}{all} distinct {all === 1 ? "ad" : "ads"} · {vins} unique {vins === 1 ? "VIN" : "VINs"} supplied.
      {repeated > 0 && " Removed " + repeated + " exact repeats."}
      {" "}Counts refer to ads. A vehicle may be listed by more than one seller.
      {" "}{sample ? "Illustrations, distances and replies are fictional." : "Illustrations aren’t dealer photos. Distances are straight-line ZIP estimates."}
    </p>
    {compare && <CompareAds list={shortlist} close={() => show(false)} filters={filters} sample={sample}/>}
    {browse && catalog && <ModelBrowser catalog={catalog} partial={partial} close={() => openCatalog(false)}
      review={(vehicles) => { openCatalog(false); chooseModels(vehicles); }}/>}
    {explore && <ChangeFilter close={() => preview(false)} options={options} report={report} filters={filters}
      picked={count > 0} change={(option) => { preview(false); tryOption(option); }}/>}
  </section>;
}
