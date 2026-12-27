import { useState } from "react";
import { Link } from "react-router";
import {
  ArrowRight, CalendarClock, Calculator, ChevronDown, ChevronRight, ClipboardCheck,
  CircleHelp, MapPin, Pencil, Plus, ScanLine, Sparkles, Wallet,
} from "lucide-react";

import { PossibleRevisions } from "./PossibleRevisions";
import { OfferList } from "./OfferList";
import { deadline, nextOffers, offerName } from "./discovery";
import { offerLimit } from "./model";
import { currentRequest } from "./contact";
import { FollowUps } from "./FollowUps";
import { cautionText, pairCaution } from "./priceGap";
import { money } from "./ui";
import { visitPath } from "./visit";
import { primaryAction, sortedEntries, useGarage } from "./workspace";

function PurchaseHero() {
  const { plan, sample, entries, show, link } = useGarage();
  return <section className={`hero ${sample ? "hero-example" : "hero-road"}`}>
    <div className="hero-content">
      <div className="hero-label">
        {sample ? <button onClick={() => show({ kind: "help" })}>Sample purchase <CircleHelp size={14}/></button>
          : <button onClick={() => show({ kind: "settings", original: plan })}>Edit purchase <Pencil size={13}/></button>}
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
        <p>{caution ? <><strong>{offerName(first, entries)}</strong> quoted {money(first.check.calculated_total)}.
          {" "}{offerName(second, entries)} quoted {money(second.check.calculated_total)}. {cautionText[caution]}</>
          : tied ? `${report.best_ids.length} reviewed quotes share the lowest cash price. Compare their vehicles and terms before you choose.`
          : <><strong>{offerName(first, entries)}</strong> comes in at <strong>{money(first.check.calculated_total)}</strong> out the door, ahead of {offerName(second, entries)} at {money(second.check.calculated_total)}{Number(second.check.subtotals.addon) > 0
            ? ` with ${money(second.check.subtotals.addon)} in required add-ons.` : "."}</>}</p>
      </> : first ? <>
        <h3><em>{money(first.check.calculated_total)}</em> total</h3>
        <p>{offerName(first, entries)} has the only comparable cash quote. Get a second itemized offer to see how it stacks up.</p>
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
  const { entries, link, show, plan, report } = useGarage();
  const [expanded, expand] = useState(false);
  const unasked = entries.filter((entry) => !entry.draft && !currentRequest(entry));
  const unresolved = nextOffers(entries, report.as_of);
  const visible = expanded ? unresolved : unresolved.slice(0, 3);
  const addon = sortedEntries(unasked).find(({ check }) => check.rank && !deadline(check, report.as_of) && Number(check.subtotals.addon) > 0);
  const first = sortedEntries(entries).find(({ check }) => check.rank);
  if (!entries.length) return null;
  return <section className="card next-steps" aria-labelledby="next-title">
    <div className="card-heading"><h2 id="next-title">Next steps</h2></div>
    <ul>
      {visible.map((entry) => {
        const ending = deadline(entry.check, report.as_of);
        const review = ["review", "duplicate"].includes(entry.check.issues[0]?.code) || entry.check.rank !== null;
        return <li key={entry.offer.id}>
          <button className="next-action" onClick={() => show({
            kind: review ? "details" : "draft", entry, original: plan,
          })}>
            <span className={ending ? "step-icon ending" : "step-icon"}>{ending ? <CalendarClock/> : <ScanLine/>}</span>
            <span>
              <strong>{entry.check.rank ? "Check price before expiry" : primaryAction(entry.check.issues)}</strong>
              <span>{offerName(entry, entries)}{ending && ` · ${ending}`}</span>
            </span>
            <ChevronRight/>
          </button>
        </li>;
      })}
      {unresolved.length > 3 && <li className="expand-steps">
        <button className="text-btn" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? "Show fewer" : `Show ${unresolved.length - 3} more`} <ChevronDown/>
        </button>
      </li>}
      {addon && <li>
        <button className="next-action" onClick={() => show({ kind: "draft", entry: addon, original: plan })}>
          <span className="step-icon"><Wallet/></span>
          <span><strong>Negotiate {money(addon.check.subtotals.addon)} in add-ons</strong><span>{offerName(addon, entries)}</span></span>
          <ChevronRight/>
        </button>
      </li>}
      <li>
        <Link className="next-action" to={link("/financing")}>
          <span className="step-icon"><Calculator/></span>
          <span><strong>Estimate monthly payments</strong><span>{first ? offerName(first, entries) : "Choose a price and term"}</span></span>
          <ChevronRight/>
        </Link>
      </li>
      {first && <li>
        <Link className="next-action" to={visitPath(plan.id, first.offer.id)}>
          <span className="step-icon"><ClipboardCheck/></span>
          <span><strong>Dealer visit sheet</strong><span>{offerName(first, entries)} · Check the buyer’s order</span></span>
          <ChevronRight/>
        </Link>
      </li>}
    </ul>
  </section>;
}

export function Overview() {
  return <>
    <PurchaseHero />
    <PossibleRevisions/>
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
