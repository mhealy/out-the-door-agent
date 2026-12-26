import { useState } from "react";
import { Link } from "react-router";
import {
  ArrowDownUp, ArrowRight, BadgeCheck, Calculator, ChevronDown, ChevronRight, ClipboardCheck,
  CircleHelp, FilePlus2, MapPin, Pencil, Plus, ScanLine, Sparkles, Wallet,
} from "lucide-react";

import { ArchiveButton } from "./ArchiveButton";
import { offerLimit } from "./model";
import { currentRequest } from "./contact";
import { FollowUps } from "./FollowUps";
import { cautionText, pairCaution } from "./priceGap";
import { DealerMark, money, Status } from "./ui";
import { visitPath } from "./visit";
import { primaryAction, sortedEntries, useGarage, type Entry } from "./workspace";

function PurchaseHero() {
  const { plan, sample, entries, show, link } = useGarage();
  return <section className={`hero ${sample ? "hero-example" : "hero-road"}`}>
    <div className="hero-content">
      <div className="hero-label">
        {sample ? <button onClick={() => show({ kind: "help" })}>Sample purchase <CircleHelp size={14}/></button>
          : <button aria-label="Edit purchase" title="Edit purchase" onClick={() => show({ kind: "settings", original: plan })}>Your purchase <Pencil size={13}/></button>}
      </div>
      <h1 className={plan.name.length > 30 ? "long-title" : ""}>{plan.name}</h1>
      <div className="hero-meta">
        {plan.location && <span><MapPin/>{plan.location}</span>}
        {plan.budget ? <span><Wallet/>{money(plan.budget)} budget</span> :
          <button className="text-btn" onClick={() => show({ kind: "settings", original: plan })}><Plus />Set budget</button>}
      </div>
      <div className="hero-cta">
        {sample ? <Link className="btn primary" to={link("/compare")}>Compare offers <ArrowRight /></Link>
          : <button className="btn primary" disabled={entries.length >= offerLimit}
            onClick={() => show({ kind: "offer", original: plan })}><Plus />Add offer</button>}
        {sample ? <button className="btn light" onClick={() => show({ kind: "create" })}>Use my quotes</button>
          : <button className="btn light" onClick={() => show({ kind: "quick", original: plan })}><ScanLine />Check a quote</button>}
      </div>
    </div>
  </section>;
}

function OfferRow({ entry }: { entry: Entry }) {
  const { plan, show, report } = useGarage();
  const { offer, check } = entry;
  const best = check.rank === 1 && report.savings !== null;
  const details = [[entry.vehicle.replace(plan.name + " ", ""), entry.color].filter(Boolean).join(" · "), entry.miles_away !== null ? `${entry.miles_away} mi` : ""]
    .filter(Boolean).join(" · ");
  return <li>
    <button className="offer-row row-grid" onClick={() => show({ kind: "details", entry, original: plan })}>
      <span className="dealer-name">
        <DealerMark listing={entry} />
        <span><strong><span className="sr-only">Review </span>{entry.dealer}</strong><span>{details}</span></span>
      </span>
      <span className="listing-price"><span className="sr-only">Listed price </span>{money(offer.advertised_price)}</span>
      <span className={`otd-price${best ? " leader" : ""}`}>
        <span className="sr-only">Out-the-door price </span>
        {offer.quote?.claimed_otd ? money(offer.quote.claimed_otd) : "—"}
      </span>
      <span className="offer-state">{best
        ? <span className="status status-best"><BadgeCheck size={14}/>{report.best_ids.length > 1 ? "Tied lowest" : "Best price"}</span>
        : <Status check={check} />}</span>
      <ChevronRight className="row-caret" size={18} />
    </button>
  </li>;
}

function OfferList() {
  const { entries, sample, show, plan } = useGarage();
  const [sort, setSort] = useState("rank");
  const sorted = sortedEntries(entries);
  if (sort === "listed") sorted.sort((a, b) => Number(a.offer.advertised_price ?? Infinity) - Number(b.offer.advertised_price ?? Infinity));
  if (sort === "dealer") sorted.sort((a, b) => a.dealer.localeCompare(b.dealer));
  if (sort === "distance") sorted.sort((a, b) => (a.miles_away ?? Infinity) - (b.miles_away ?? Infinity));
  if (sort === "updated") sorted.sort((a, b) => b.updated.localeCompare(a.updated));

  return <section className="card offers-card">
    <div className="card-heading">
      <h2>Dealer offers <span className="count">{entries.length}</span></h2>
      {entries.length > 1 && <label className="sort">
        <ArrowDownUp size={15}/>
        <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort offers">
          <option value="rank">Best price</option>
          <option value="listed">Listed price</option>
          <option value="distance">Distance</option>
          <option value="dealer">Dealer A–Z</option>
          {!sample && <option value="updated">Last updated</option>}
        </select>
        <ChevronDown size={15} />
      </label>}
    </div>
    {entries.length ? <>
      <div className="offer-columns row-grid" aria-hidden>
        <span>Dealer</span><span>Listed</span><span>Out-the-door</span><span>Status</span>
      </div>
      <ul className="offer-list">{sorted.map((entry) => <OfferRow key={entry.offer.id} entry={entry}/>)}</ul>
      <div className="offer-footer">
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
  </section>;
}

function BuyingBrief() {
  const { entries, report, show, link, plan } = useGarage();
  const [first, second] = sortedEntries(entries).filter((entry) => entry.check.rank);
  const tied = report.best_ids.length > 1;
  const forReview = entries.find((e) => !e.check.rank);
  const savings = report.savings;
  const caution = second && pairCaution(first, second);
  return <section className="brief">
    <svg aria-hidden viewBox="0 0 270 200" className="contours" fill="none" stroke="currentColor">
      {Array.from({ length: 22 }, (_, i) =>
        <path key={i} d={`M${4 * i} 215 C60 ${90 + 6 * i}, 164 ${172 + 4 * i}, ${200 + i * 3} 65 Q${213 + i * 3} 15 285 ${-5 + i * 6}`}/>)}
    </svg>
    <div className="brief-content">
      <h2><Sparkles size={20} />Buyer brief</h2>
      {second ? <>
        <h3>{tied ? <>A tie at <em>{money(first.check.calculated_total)}</em></>
          : <>{caution ? "Price gap" : "Save"} <em>{money(savings)}</em></>}</h3>
        <p>{caution ? <><strong>{first.dealer}</strong> quoted {money(first.check.calculated_total)}.
          {" "}{second.dealer} quoted {money(second.check.calculated_total)}. {cautionText[caution]}</>
          : tied ? `${report.best_ids.length} reviewed quotes share the lowest cash price. Compare their vehicles and terms before you choose.`
          : <><strong>{first.dealer}</strong> comes in at <strong>{money(first.check.calculated_total)}</strong> out the door, ahead of {second.dealer} at {money(second.check.calculated_total)}{Number(second.check.subtotals.addon) > 0
            ? ` with ${money(second.check.subtotals.addon)} in required add-ons.` : "."}</>}</p>
      </> : first ? <>
        <h3><em>{money(first.check.calculated_total)}</em> total</h3>
        <p>{first.dealer} has the only comparable cash quote. Get a second itemized offer to see how it stacks up.</p>
      </> : <>
        <h3>{entries.length ? "Check the details" : "Start with a price"}</h3>
        <p>{entries.length ? "No comparable cash quotes yet. Check the figures and confirm the terms to get a reliable comparison."
          : "A low advertised price can hide expensive extras. Start with a listing and ask the dealer for an itemized cash quote."}</p>
      </>}
      {first ? <Link className="brief-link" to={link("/compare")}>See price breakdown <ArrowRight /></Link>
        : forReview ? <button className="brief-link" onClick={() => show({ kind: "details", original: plan, entry: forReview })}>Review offer <ArrowRight /></button>
          : <button className="brief-link" onClick={() => show({ kind: "help" })}>How it works <ArrowRight /></button>}
    </div>
  </section>;
}

function NextSteps() {
  const { entries, link, show, plan } = useGarage();
  const unasked = entries.filter((entry) => !entry.draft && !currentRequest(entry));
  const unresolved = unasked.filter(({ check }) => check.issues.length);
  const addon = sortedEntries(unasked).find(({ check }) => check.rank && Number(check.subtotals.addon) > 0);
  const first = sortedEntries(entries).find(({ check }) => check.rank);
  if (!entries.length) return null;
  return <section className="card next-steps">
    <div className="card-heading"><h2>Next steps</h2></div>
    <ul>
      {unresolved.map((entry) => <li key={entry.offer.id}>
        <button className="next-action" onClick={() => show({
          kind: entry.check.issues[0].code === "review" ? "details" : "draft", entry, original: plan,
        })}>
          <span className="step-icon"><ScanLine/></span>
          <span><strong>{primaryAction(entry.check.issues)}</strong><span>{entry.dealer}</span></span>
          <ChevronRight/>
        </button>
      </li>)}
      {addon && <li>
        <button className="next-action" onClick={() => show({ kind: "draft", entry: addon, original: plan })}>
          <span className="step-icon"><Wallet/></span>
          <span><strong>Negotiate {money(addon.check.subtotals.addon)} in add-ons</strong><span>{addon.dealer}</span></span>
          <ChevronRight/>
        </button>
      </li>}
      <li>
        <Link className="next-action" to={link("/financing")}>
          <span className="step-icon"><Calculator/></span>
          <span><strong>Estimate monthly payments</strong><span>{first?.dealer ?? "Choose a price and term"}</span></span>
          <ChevronRight/>
        </Link>
      </li>
      {first && <li>
        <Link className="next-action" to={visitPath(plan.id, first.offer.id)}>
          <span className="step-icon"><ClipboardCheck/></span>
          <span><strong>Dealer visit sheet</strong><span>{first.dealer} · Check the buyer’s order</span></span>
          <ChevronRight/>
        </Link>
      </li>}
    </ul>
  </section>;
}

export function Overview() {
  return <>
    <PurchaseHero />
    <div className="overview-grid">
      <div className="stack">
        <OfferList />
        <FollowUps />
      </div>
      <div className="overview-side">
        <BuyingBrief />
        <NextSteps />
      </div>
    </div>
  </>;
}
