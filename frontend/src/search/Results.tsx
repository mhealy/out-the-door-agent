import { useState } from "react";
import { ArrowRight, Check, ChevronDown, CircleCheck, CircleHelp, Columns2, ExternalLink, MapPin, MinusCircle, Plus, Split, Undo2, X } from "lucide-react";
import { cents, type Plan } from "../garage/model";
import { Alert, dateTimeText, money } from "../garage/ui";
import { adKey, type Ad, type Adjustment, type Candidate, type Filters, type Group, type Report } from "./api";
import EquipmentBrowser from "./EquipmentBrowser";
import ModelBrowser from "./ModelBrowser";
import ChangeFilter from "./ChangeFilter";
import { applyAdjustment } from "./tradeoffs";
import { CarArt } from "./CarArt";
import { duplicates, priceTerms, referenceLine, vehicle } from "./listings";
import { sourceName } from "./filters";
import { adLabel, availability, distance, feeRoom, groupText, identity, moneyGap } from "./facts";
import { orders, type Sort } from "./sort";
import { NextPage, PageControls, useDealerPages } from "./DealerPages";
import CompareAds from "./CompareAds";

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

const groupIcon = { match: CircleCheck, check: CircleHelp, outside: MinusCircle };

export function ListingFacts({ row, filters }: { row: Candidate; filters: Filters }) {
  const { ad } = row;
  const facts = [
    ["Vehicle", identity(ad)], ["Dealer", [ad.dealer, ad.city, ad.state, ad.dealer_zip].filter(Boolean).join(" · ")],
    ["Reference", referenceLine(ad)], ["Advertised", ad.price ? money(ad.price) + " · " + priceTerms(ad) : "Price unknown"],
    ["MSRP", ad.msrp ? money(ad.msrp) : null], ["Example written total", row.example_total && money(row.example_total)],
    ["Location", distance(ad, filters.radius) + (ad.distance_basis === "zip" ? " between ZIP areas" : ad.distance_basis === "location" ? " from ZIP area to listing" : "")],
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
  const inactive = ad.availability === "removed" || ad.availability === "sold";
  const reasons = group === "match" ? row.preferences.length ?
    ["Preferred " + row.preferences.join(", ")] :
    row.confirmed.filter((x) => !["Vehicle choice", "Ad fits", "Written total fits", "Within radius", "New", "Used"].includes(x))
    : [...row.conflicts, ...row.missing].filter((text) => !inactive || text !== availability[ad.availability] + ".");
  const canAsk = (report.can_save || sample) && row.reviewable;
  const allowance = !total && feeRoom(filters, ad);
  const ident = adLabel(ad);
  return <article aria-label={ident} className={"find-card card find-" + group}>
    <div className="find-card-content">
      <div className="find-visual">
        {!sample && <span>Illustration</span>}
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
          <span><MapPin aria-hidden size={15}/>{distance(ad, filters.radius)}</span>
        </p>
        <p className="find-meta">{identity(ad)}</p>
      </div>
    </div>
    <div className="find-proof">
      {sample && inactive && <p className="find-warning">{availability[ad.availability]}</p>}
      {ad.price_terms !== "unconditional" && ad.price && <p className="find-warning">{priceTerms(ad)}</p>}
      {total && <p>Example written total <strong>{money(total)}</strong>
        {limit && <span className={cents(total) > cents(limit) || (filters.under_price && cents(total) === cents(limit)) ? "find-over" : ""}>
          {" · "}{moneyGap(limit, total, filters.under_price)}</span>}
      </p>}
      {allowance && <p>{allowance}</p>}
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
          {canAsk && <DealerLink ad={ad}/>}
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

type Reference = NonNullable<Report["results"]["reference"]>;
const hitCount = ({ counts }: Reference) => counts.match + counts.check + counts.outside;

function ReferenceResults({ info, code, total, focused, toggle, edit }: {
  info: Reference; code: string; total: number; focused: boolean; toggle: () => void; edit: () => void;
}) {
  const { counts, sellers, inactive, unreported } = info;
  const hits = hitCount(info);
  const vin = info.kind === "vin";
  const id = vin ? "VIN" : "stock number";
  const headline = hits === 0 ? "No ad reports" : hits === 1 ? "1 ad reports" : hits + " ads report";
  return <div className={inactive || sellers > 1 ? "find-caution" : "find-note"}>
    <div role="status">
      <h2>{headline} this {id}</h2>
      <p className="find-id">{vin ? code.toUpperCase() : code}</p>
      {hits > 0 && <p>{counts.match} {counts.match === 1 ? "match" : "matches"} · {counts.check} {counts.check === 1 ? "needs" : "need"} proof · {counts.outside} ruled out</p>}
    </div>
    {sellers > 1 && <strong>{vin ? sellers + " sellers report the same VIN. Confirm who has the car." :
      sellers + " sellers use this stock number. Check the VINs before comparing cars."}</strong>}
    {inactive > 0 && <p>{inactive} marked sold or removed.</p>}
    {!hits && <p>This only covers the ads checked. Verify the {id} and the seller before ruling out the car.</p>}
    {unreported > 0 && <p>{unreported} {unreported === 1 ? "ad omits" : "ads omit"} the {id}.</p>}
    <div className="button-line">
      {total > hits && <button className="text-btn" onClick={toggle}>
        {focused ? "See all results" : "Back to ID check"}<ArrowRight aria-hidden/>
      </button>}
      <button className="text-btn" onClick={edit}>Edit ID or filters</button>
    </div>
  </div>;
}

export function Results({ report, filters, change: tryOption, undo, review, edit, plan, refresh }: {
  report: Report; filters: Filters; change: (option: Adjustment) => void; undo?: { label: string; apply: () => void };
  review: (item: Candidate) => void; edit: (value?: Filters) => void; plan?: Plan; refresh: () => void;
}) {
  const [group, filter] = useState<Group | "leads">("leads");
  const [picks, change] = useState<Candidate[]>([]);
  const [compare, show] = useState(false);
  const [explore, preview] = useState(false);
  const [browse, openCatalog] = useState(false);
  const [focus, setFocus] = useState(true);
  const [equipment, checkFeatures] = useState(false);
  const { catalog, reference, coverage } = report.results;
  const exact = focus && reference;
  const { counts, rows, alternatives, repeated, distinct_vins: vins } = report.results;
  const options = alternatives.filter((option) =>
    !(report.source === "autodev" && option.kind === "radius") && applyAdjustment(filters, option));
  const wider = options.find((option) => option.kind === "radius" && option.matches > 0);
  const eligible = counts.match;
  const leads = eligible + counts.check;
  const all = leads + counts.outside;
  const primary = reference ? all : leads;
  const visible = rows.filter((x) => exact ? x.reference_fit === "exact" :
    group === "leads" ? !!reference || x.group !== "outside" : x.group === group);
  const showing = exact ? hitCount(exact) : group === "leads" ? primary : counts[group];
  const section = exact ? "exact" : group === "leads" && reference ? "all" : group;
  const view = useDealerPages(report, filters, section, visible, showing);
  const sort = view.order;
  function selectGroup(value: typeof group) {
    filter(value);
    view.go(1);
  }
  const partial = report.status === "partial";
  const sample = report.source === "sample";
  const groups = { leads: reference ? "All results" : "All leads", ...groupText };
  const shortlist = picks.map((picked) => rows.find((row) => row.ad === picked.ad) ?? picked);
  const selected = new Set(shortlist.map(adKey));
  const excluded = shortlist.filter((row) => row.group === "outside").length;
  const full = shortlist.length === 3;
  const count = shortlist.length;
  const yearWindow = filters.choices[0];
  const hasEquipment = coverage.length > 0 && group !== "outside";
  const hasModels = !!catalog?.items.length && !filters.reference && group !== "outside" &&
    filters.choices.length <= 1 && !yearWindow?.make && !yearWindow?.model && !yearWindow?.trim;
  const remove = (row: Candidate) => change(picks.filter((x) => adKey(x) !== adKey(row)));
  if (view.changed) return <section className="find-intro card">
    <Alert>Inventory changed. Reload to see a consistent set of results.</Alert>
    <p className="hint">Your filters and saved offers are unchanged. Start a new comparison with current listings.</p>
    <button className="btn primary" onClick={refresh}>Reload these filters</button>
  </section>;
  return <section className="find-list" aria-label="Search results">
    {partial && <div role="status" className="find-caution">
      <strong>Partial results</strong>
      <p>Checked {all + repeated} ads{report.total !== null && " of " + report.total} on {report.pages} {report.pages === 1 ? "page" : "pages"}.
        {report.skipped > 0 && " Skipped " + report.skipped + " unreadable " + (report.skipped === 1 ? "row." : "rows.")}
        {report.interrupted && " " + statusText[report.interrupted]} Counts apply only to these results.</p>
    </div>}
    {reference && filters.reference && <ReferenceResults info={reference} code={filters.reference} total={all} focused={focus} edit={() => edit()}
      toggle={() => { setFocus(!focus); selectGroup("leads"); }}/>}
    {!exact && <><div className="find-lead">
      <div className="find-tally" role="status">
        <h2>{eligible ? eligible === 1 ? "1 match" : eligible + " matches" : "No confirmed matches"}</h2>
        <p>{counts.check > 0 ? counts.check + " " + (counts.check === 1 ? "listing needs" : "listings need") + " proof" :
          leads ? "All current leads meet the selected filters" : "No leads in these results"}<span> · {all} {all === 1 ? "ad" : "ads"} checked</span></p>
      </div>
      {options.length > 0 && <button className="text-btn find-explore" onClick={() => preview(true)}>
        <Split aria-hidden/>Try one change</button>}
    </div>
    <div className="find-tabs" role="group" aria-label="Show results">
      {(["leads", "match", "check", "outside"] as const).map((key) =>
        <button type="button" key={key} onClick={() => selectGroup(key)} aria-pressed={group === key}>
          {groups[key]} <span>{key === "leads" ? primary : counts[key]}</span>
        </button>)}
    </div></>}
    {(visible.length > 1 || hasModels || hasEquipment) && <div className="find-order">
      {hasModels && <button className="btn ghost find-browse" onClick={() => openCatalog(true)}>
        Browse {catalog.models} {catalog.models === 1 ? "model" : "models"}<ArrowRight aria-hidden/>
      </button>}
      {hasEquipment && <button className="btn ghost find-browse" onClick={() => checkFeatures(true)}>
        Check equipment<ArrowRight aria-hidden/>
      </button>}
      {visible.length > 1 && <>
        <p id="find-priority">{view.paged && "All pages · "}{group === "leads" && "Matches first · "}
          {sort === "best" ? "Preferences, then distance" : sort === "price" ? "Unconditional prices first" : "Unknowns last"}</p>
        <select aria-label={view.paged ? "Sort across all pages" : "Sort shown ads"} aria-describedby="find-priority" value={sort}
          onChange={(e) => view.changeOrder(e.target.value as Sort)}>
          {Object.entries(orders).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </>}
    </div>}
    {view.paged && <PageControls view={view}/>}
    {count > 0 && <div className="find-picks" role="group" aria-label="Cars to compare">
      <div className="find-chips">{shortlist.map((row) => <button type="button" key={adKey(row)}
        className={row.group === "outside" ? "find-excluded" : undefined}
        aria-label={"Remove " + adLabel(row.ad) + (row.group === "outside" ? " · ruled out" : "")}
        title={adLabel(row.ad)} onClick={() => remove(row)}>
        <span>{row.ad.stock || row.ad.dealer || row.ad.vin || vehicle(row.ad)}</span><X aria-hidden size={14}/></button>)}</div>
      {excluded > 0 && <span className="find-warning" role="status">{excluded} {excluded === 1 ? "pick" : "picks"} ruled out</span>}
      <button type="button" className="text-btn" onClick={() => change([])}>Clear picks</button>
      {count >= 2 ? <button type="button" className="btn primary" onClick={() => show(true)}>
        <Columns2 aria-hidden/>Compare {count} cars</button> : <span className="find-pick" role="status">Choose one more to compare</span>}
    </div>}
    {!exact && eligible === 0 && <div className="find-note">
      <p>{filters.price_basis === "otd" && filters.price_limit ? "An ad alone can’t prove an out-the-door total. " : ""}
        {leads ? "Check what’s missing before ruling a car out." : all ? "See the ruled-out cars for the exact conflicts, or edit your filters." :
          partial ? "We couldn’t confirm how many cars are available. Try another source or check an ad yourself." :
            "No ads came back from this source. Try another source or edit your search."}</p>
      {wider && <button type="button" className="text-btn" onClick={() => tryOption(wider)}>
        Extend to {filters.under_radius && "under "}{wider.value} mi for {wider.matches === 1 ? "1 match" : wider.matches + " matches"}<ArrowRight aria-hidden/>
      </button>}
      {!wider && <button type="button" className="text-btn" onClick={() => edit()}>Review search limits<ArrowRight aria-hidden/></button>}
    </div>}
    {undo && <button type="button" className="text-btn" onClick={undo.apply}><Undo2/>{undo.label}</button>}
    {view.failed && <div className="find-note">
      <p role="alert">Couldn’t load this page. Your comparison picks are still here.</p>
      <button className="text-btn" onClick={view.retry}>Retry this page</button>
    </div>}
    {view.rows.map((row) => {
      const key = adKey(row);
      const picked = selected.has(key);
      return <ResultCard key={filters.price_basis + key} row={row} filters={filters} report={report} plan={plan}
        picked={picked} full={full} review={() => review(row)}
        pick={() => picked ? remove(row) : change([...picks, row])}/>;
    })}
    <NextPage view={view}/>
    {!exact && !visible.length && (group !== "leads" || !!leads) && <p className="find-empty">No ads in this group.</p>}
    <p className="hint find-bottom">{sourceName[report.source]} · Checked {dateTimeText(report.observed_at)}.
      {" "}{all} distinct {all === 1 ? "ad" : "ads"} · {vins} unique {vins === 1 ? "VIN" : "VINs"} supplied.
      {repeated > 0 && " Removed " + repeated + " exact repeats."}
      {" "}Counts refer to ads. A vehicle may be listed by more than one seller.
      {" "}{sample ? "Illustrations, distances and replies are fictional." : "Illustrations aren’t dealer photos. Distances are straight-line ZIP estimates."}
    </p>
    {compare && <CompareAds list={shortlist} close={() => show(false)} filters={filters} sample={sample}/>}
    {equipment && <EquipmentBrowser items={coverage} total={leads} filters={filters} partial={partial} close={() => checkFeatures(false)}
      review={(next) => { checkFeatures(false); edit(next); }}/>}
    {browse && catalog && <ModelBrowser catalog={catalog} partial={partial} years={yearWindow} close={() => openCatalog(false)}
      review={(choices) => { openCatalog(false); edit({ ...filters, choices }); }}/>}
    {explore && <ChangeFilter close={() => preview(false)} options={options} report={report} filters={filters}
      picked={count > 0} change={(option) => { preview(false); tryOption(option); }}/>}
  </section>;
}
