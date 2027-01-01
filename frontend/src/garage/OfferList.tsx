import { useRef } from "react";
import {
  ArrowDownUp, BadgeCheck, CalendarClock, ChevronDown, ChevronRight, CircleHelp, FilePlus2,
  Plus, Search, X,
} from "lucide-react";

import { differentArea } from "./registrationZip";
import { vehicleConflict } from "./vehicleConflict";
import { onDemand } from "./onDemand";
import { garageBlock } from "./outreach";
import { ArchiveButton } from "./ArchiveButton";
import { deadline, orderOffers, referenceHint } from "./discovery";
import { activeOption } from "./paymentOptions";
import { firstPrice, offerLimit } from "./model";
import { dateText, DealerMark, money, Status } from "./ui";
import { useGarage, type Entry } from "./workspace";
import "./discovery.css";

const OfferFilters = onDemand("offer filters", () => import("./OfferFilters"));

function OfferRow({ entry }: { entry: Entry }) {
  const { plan, show, report, sample, replies } = useGarage();
  const { offer, check } = entry;
  const contact = garageBlock(plan, entry);
  const over = Number(check.budget_remaining) < 0;
  const pending = replies.affected.includes(offer.id);
  const best = !replies.affected.length && !over && check.rank === 1 && report.savings !== null;
  const ending = deadline(check, report.as_of);
  const code = sample ? "" : referenceHint(offer.reference);
  const price = firstPrice(offer);
  const total = offer.quote?.claimed_otd;
  const alternative = activeOption(entry);
  const sharedHold = check.issues.some(({ topic }) => topic === "linked_price");
  const pausedLoan = pending || !check.lender_comparison || check.lender_comparison.reason;
  const needsTotal = !total && !!price.amount;
  const unconfirmed = total && (check.status !== "ready" || pending);
  const details = [[entry.vehicle.replace(plan.name + " ", ""), entry.color].filter(Boolean).join(" · "), entry.miles_away !== null ? `${entry.miles_away} mi` : ""]
    .filter(Boolean).join(" · ");
  const status = pending ? <span className="status status-conditional">{entry.needsNewQuote ? "New quote needed" : vehicleConflict(entry) ? "Check car" :
    differentArea(entry, plan.shopping?.zip) ? "Check ZIP" : "Check reply"}</span> : <Status check={check} />;
  return <li>
    <button className="offer-row row-grid" onClick={() => show({ kind: "details", entry, original: plan })}>
      <span className="dealer-name">
        <DealerMark listing={entry} />
        <span><strong><span className="sr-only">Review </span>{entry.dealer}</strong>
          <span className="screen-only">{details}</span>
          {contact && <span className="screen-only"><b>{contact}</b></span>}
          <span className="print-only">{[entry.vehicle, entry.color].filter(Boolean).join(" · ")}</span>
          {(code || ending) && <span className="offer-identifiers">
            {code && <span className="stock-tag">{code}</span>}
            {ending && <span className="ending" title={"Through " + dateText(check.valid_through!) + " (UTC)"}>
              <CalendarClock size={13}/>{ending}
            </span>}
          </span>}
        </span>
      </span>
      <span className={"listing-price" + (needsTotal ? " first-amount" : "")}>
        {price.amount && <span className={sample ? "sr-only" : "price-label"}>{price.label} </span>}
        {money(price.amount)}
      </span>
      <span className={`otd-price${best ? " leader" : ""}`}>
        {sharedHold ? <span className="missing-total">Both prices on hold</span> :
          needsTotal ? <span className="missing-total">Needs total</span> : <>
          {alternative ? <span className="price-label">My lender </span> :
            unconfirmed && !sample && <span className="price-label">Dealer stated </span>}
          <span className="sr-only">Out-the-door price </span>
          {money(total)}
          {alternative && <span className="price-label">{pausedLoan ? "Dealer loan on hold" :
            "Dealer loan · " + money(alternative.quote.claimed_otd)}</span>}
        </>}
      </span>
      <span className="offer-state">{!pending && (over || best) ? <>
        {over ? <span className="status status-conditional screen-only">Over budget</span> :
          <span className="status status-best screen-only"><BadgeCheck size={14}/>{report.best_ids.length > 1 ? "Tied lowest" : "Lowest cash"}</span>}
        <span className="print-only">{status}</span>
      </> : status}</span>
      <ChevronRight className="row-caret" size={18} />
    </button>
  </li>;
}

export function OfferList() {
  const { entries, sample, report, view, changeView } = useGarage();
  const { sort, filter, text, expanded } = view;
  const focus = useRef(false);
  const filtering = !!text.trim() || filter !== "all";
  const compact = entries.length < 5;
  const opened = (!compact || expanded || filtering) && !sample;
  const results = (visible: Entry[]) => <OfferRows visible={visible}/>;

  return <section className="card offers-card" aria-labelledby="offers-title">
    <div className="card-heading">
      <h2 id="offers-title">Dealer offers <span className="count screen-only">{entries.length}</span></h2>
      <span className="print-only">{sample ? "Sample purchase" : "For your records"} · {dateText(report.as_of)}</span>
      <div className="offer-tools screen-only">
        {compact && !sample && (entries.length > 1 || filtering) && <button aria-expanded={opened}
          className="toggle-lookup" aria-label="Find or filter offers" title="Find or filter offers" onClick={() => {
            changeView({ text: "", filter: "all", expanded: !opened });
            focus.current = !opened;
          }}>{opened ? <X size={18}/> : <Search size={17}/>}</button>}
        {entries.length > 1 && <label className="sort">
          <ArrowDownUp size={15}/>
          <select value={sort} onChange={(event) => changeView({ sort: event.target.value })} aria-label="Sort offers">
            <option value="rank">Lowest cash</option>
            <option value="listed">Listed price</option>
            <option value="distance">Distance</option>
            <option value="dealer">Dealer A–Z</option>
            {!sample && <option value="deadline">Expiry date</option>}
            {!sample && <option value="updated">Last updated</option>}
          </select>
          <ChevronDown size={15} />
        </label>}
      </div>
    </div>
    {opened && <OfferFilters filtering={filtering} focus={focus} results={results}/>}
    {(!opened || !filtering) && results(orderOffers([...entries], report.as_of, sort))}
  </section>;
}

function OfferRows({ visible }: { visible: Entry[] }) {
  const { entries, sample, show, plan, report, replies } = useGarage();
  const canVisit = visible.some(({ check, offer }) => check.rank && !replies.affected.includes(offer.id));
  return <>
    <p className="print-only">{visible.length} of {entries.length} offers shown.
      {canVisit && " Use the dealer visit sheet to share one reviewed cash quote."}</p>
    {entries.length ? <>
      {visible.length ? <>
        <div className="offer-columns row-grid" aria-hidden>
          <span>Dealer</span><span>{sample ? "Listed" : "Price"}</span><span>Out-the-door</span><span>Status</span>
        </div>
        <ul className="offer-list">{visible.map((entry) => <OfferRow key={entry.offer.id} entry={entry}/>)}</ul>
      </> : <div className="no-offers">
        <h3>No matching offers</h3>
        <p>Try part of the VIN or a different filter.</p>
      </div>}
      {visible.some(({ check }) => deadline(check, report.as_of)) &&
        <p className="offer-clock">Dates checked on {dateText(report.as_of)} (UTC). Confirm the cutoff time with the dealer.</p>}
      <div className="offer-footer screen-only">
        <ArchiveButton/>
        <button className="text-btn" onClick={() => show({ kind: "help" })}><CircleHelp/>How prices are ranked</button>
        <span>{entries.filter(({ check }) => check.rank).length} of {entries.length} comparable</span>
      </div>
      {entries.length >= offerLimit && <p className="hint capacity">You have {offerLimit} active offers. Archive or remove an offer to make room.</p>}
    </> : plan.archive?.length ? <div className="empty-offers">
      <FilePlus2 size={36}/><h3>No active offers</h3>
      <p>Add a new listing or restore one from your archive.</p>
      <ArchiveButton/>
    </div> : <div className="empty-offers">
      <FilePlus2 size={36}/><h3>Add your first dealer offer</h3>
      <p>Start with an advertised price, paste a dealer email, or import an itemized quote. You can fill in missing details as you go.</p>
      <button className="btn primary" onClick={() => show({ kind: "offer", original: plan })}><Plus />Add offer</button>
    </div>}
  </>;
}
