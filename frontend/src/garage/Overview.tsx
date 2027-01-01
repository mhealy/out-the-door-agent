import { useState } from "react";
import { garageBlock } from "./outreach";
import { Link } from "react-router";
import {
  ArrowRight, CalendarClock, Calculator, ChevronDown, ChevronRight, ClipboardCheck,
  CircleHelp, MapPin, Pencil, Plus, ScanLine, Sparkles, Wallet,
} from "lucide-react";

import { onDemand } from "./onDemand";
import { PossibleRevisions } from "./PossibleRevisions";
import { OfferList } from "./OfferList";
import { dateOfPrice, priceAge } from "./priceDate";
import { deadline, nextOffers, offerName } from "./discovery";
import { adOnly, offerLimit } from "./model";
import { availablePair, optionCaution, pairLink } from "./pairedLoans";
import { portable } from "./edition";
import { collectFollowUps, currentRequest } from "./contact";
import { useCalendarDay } from "./useCalendarDay";
import { useNarrowScreen } from "./useNarrowScreen";
import { cautionText, pairCaution, priceGap } from "./priceGap";
import { unresolvedLead } from "./decision";
import { LeadNotice, TaxNotice } from "./DecisionNotice";
import { dateText, money } from "./ui";
import { visitPath } from "./visit";
import { primaryAction, sortedEntries, useGarage, type Entry } from "./workspace";

const FollowUps = onDemand("follow-ups", () => import("./FollowUps"));
const OrderExample = onDemand("example", () => import("./SampleOrderView"));

export function CheckIntro({ start, sample, restore }: {
  start: () => void; sample?: { car: Entry; asOf: string }; restore?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <section className="hero hero-example welcome">
      <div className="hero-content">
        <h1>Is that the full price?</h1>
        <p>Use a text, photo or PDF to check a dealer’s math, spot missing fees and draft a reply.</p>
        <div className="hero-cta">
          <button className="btn primary" onClick={start}>
            <ScanLine/>Check a quote
          </button>
          {sample && <button className="try-example" onClick={() => setOpen(true)}>
            Try an example <ArrowRight size={16}/>
          </button>}
        </div>
      </div>
    </section>
    {restore && <div className="backup-entry screen-only">
      <span>Purchases stay in this browser.</span>
      <button className="text-btn" onClick={restore}>Restore a backup <ArrowRight size={15}/></button>
    </div>}
    {open && sample && <OrderExample exit={{ label: "Back to garage", back: () => setOpen(false), dialog: true }}
      car={sample.car} asOf={sample.asOf} close={() => setOpen(false)}
      start={() => { setOpen(false); start(); }}/>}
  </>;
}

function SampleIntro() {
  const { plan, show, link } = useGarage();
  return <section className="sample-intro">
    <div>
      <button className="sample-label" onClick={() => show({ kind: "help" })}>Sample purchase <CircleHelp size={14}/></button>
      <h2>{plan.name}</h2>
      <div className="hero-meta">
        {plan.location && <span><MapPin/>{plan.location}</span>}
        {plan.budget && <span><Wallet/>{money(plan.budget)} budget</span>}
      </div>
    </div>
    <div className="button-line">
      <Link className="btn tinted" to={link("/compare")}>Compare offers <ArrowRight /></Link>
      <button className="btn ghost" onClick={() => show({ kind: "create" })}>Use my quotes</button>
    </div>
  </section>;
}

function PurchaseHero({ due }: { due: number }) {
  const { plan, entries, show } = useGarage();
  return <section className={entries.length ? "hero hero-road working" : "hero hero-road"}>
  <div className="hero-content">
    <div className="hero-label">
      <button onClick={() => show({ kind: "settings", original: plan })}>Edit purchase <Pencil size={13}/></button>
    </div>
    <h1 className={plan.name.length > 30 ? "long-title" : ""}>{plan.name}</h1>
    <div className="hero-meta">
      {plan.location && <span><MapPin/>{plan.location}</span>}
      {plan.budget ? <span><Wallet/>{money(plan.budget)} budget</span> :
        <button className="text-btn" onClick={() => show({ kind: "settings", original: plan })}><Plus />Set budget</button>}
    </div>
    <div className="hero-cta">
      <button className="btn primary" onClick={() => show({ kind: "quick", original: plan })}><ScanLine/>Check a quote</button>
      <button className="btn light" disabled={entries.length >= offerLimit}
        onClick={() => show({ kind: "offer", original: plan })}><Plus/>Add offer</button>
      {!!due && <button className="due-jump" onClick={() => {
        const destination = document.getElementById("followups-title");
        destination?.focus({ preventScroll: true });
        destination?.scrollIntoView({ block: "start" });
      }}>
        <CalendarClock size={17}/>{due} follow-up{due === 1 ? "" : "s"} due <ArrowRight size={16}/>
      </button>}
    </div>
  </div>
  </section>;
}

function pendingAds(entries: Entry[]) {
  return !!entries.length && entries.length <= 2 && entries.every((entry) =>
    adOnly(entry) && !entry.draft && !currentRequest(entry) &&
    !entry.check.payment_pitch && !entry.check.deposit_request &&
    !entry.check.issues.some(({ code }) =>
      ["identity", "duplicate", "history", "expired", "unconfirmed", "currency"].includes(code)));
}

function BuyingBrief({ onlyAds }: { onlyAds: boolean }) {
  const { entries, report, show, link, plan, sample } = useGarage();
  const [first, second] = sortedEntries(entries).filter((entry) => entry.check.rank);
  const tied = report.best_ids.length > 1;
  const forReview = entries.find((e) => !e.check.rank);
  const remaining = first?.check.budget_remaining;
  const over = Number(remaining) < 0;
  const gap = report.savings;
  const ask = over && !(first.draft || currentRequest(first) || garageBlock(plan, first));
  const caution = second && pairCaution(first, second);
  const lowerLead = unresolvedLead(first, entries, []);
  const paired = entries.filter((entry) => availablePair(entry, []));
  const focus = paired.length === 1 && (!first || first.offer.id === paired[0].offer.id) && !second && !over ? paired[0] : undefined;

  return <section className="brief">
    <svg aria-hidden viewBox="0 0 270 200" className="contours" fill="none" stroke="currentColor">
      {Array.from({ length: 22 }, (_, i) =>
        <path key={i} d={`M${4 * i} 215 C60 ${90 + 6 * i}, 164 ${172 + 4 * i}, ${200 + i * 3} 65 Q${213 + i * 3} 15 285 ${-5 + i * 6}`}/>)}
    </svg>
    <div className="brief-content">
      <h2><Sparkles size={20} />Buyer brief</h2>
      {focus ? <>
        <h3>Two prices, one car</h3>
        <p><strong>{offerName(focus, entries)}</strong> quoted <strong>{money(focus.dealerOption?.quote.claimed_otd)}</strong> with dealer financing
          {" "}and <strong>{money(focus.offer.quote?.claimed_otd)}</strong> with your lender. Interest can change which costs less.</p>
        <p>{optionCaution(focus)} Compare estimates while you check.</p>
      </> : over ? <>
        <h3><em>{money(Math.abs(Number(remaining)))}</em> over budget</h3>
        <p><strong>{offerName(first, entries)}</strong> has the lowest reviewed cash total at <strong>{money(first.check.calculated_total)}</strong>.
          {" "}{ask ? "Ask for a lower written price before planning a visit." : "Review your messages before planning a visit."}</p>
      </> : second ? <>
        <h3>{tied ? <>A tie at <em>{money(first.check.calculated_total)}</em></>
          : <>Price gap <em>{money(gap)}</em></>}</h3>
        <p>{caution ? <><strong>{offerName(first, entries)}</strong> quoted {money(first.check.calculated_total)}.
          {" "}{offerName(second, entries)} quoted {money(second.check.calculated_total)}. {cautionText[caution]}</>
          : tied ? `${report.best_ids.length} reviewed quotes share the lowest cash price. Compare their vehicles and terms before you choose.`
          : <><strong>{offerName(first, entries)}</strong> quoted <strong>{money(first.check.calculated_total)}</strong> out the door, compared with {offerName(second, entries)} at {money(second.check.calculated_total)}{Number(second.check.subtotals.addon) > 0
            ? ` with ${money(second.check.subtotals.addon)} in required add-ons.` : "."}</>}</p>
      </> : onlyAds ? <>
        <h3>Get the full price</h3>
        <p>{entries.length === 1 ? "You saved an ad." : "You saved " + entries.length + " ads."} Ask for an itemized price including tax and fees before comparing.</p>
      </> : first ? <>
        <h3><em>{money(first.check.calculated_total)}</em> total</h3>
        <p>{offerName(first, entries)} has the only comparable cash quote. Get a second itemized offer to see how it stacks up.</p>
      </> : <>
        <h3>{entries.length ? "Check the details" : "Start with a price"}</h3>
        <p>{entries.length ? "No comparable cash quotes yet. Check the figures and confirm the terms to get a reliable comparison."
          : "A low advertised price can hide expensive extras. Start with a listing and ask the dealer for an itemized cash quote."}</p>
      </>}
      <TaxNotice gap={priceGap(first, second)}/>
      <LeadNotice lead={lowerLead}/>
      {first && !over && <p className="brief-context">
        {remaining != null && <strong>{Number(remaining) ? money(remaining) + " under budget" : "Exactly at your budget"}</strong>}
        {!tied && <span>{first.check.valid_through
          ? "End date " + dateText(first.check.valid_through) + ". We check by UTC day. Confirm the local cutoff."
          : (sample ? "" : priceAge(dateOfPrice(plan, first), report.as_of) + ". ") + "Confirm when this price expires."}</span>}
      </p>}
      {focus ? <div className="brief-actions">
        <Link className="brief-link" to={pairLink(plan.id, focus.dealerOption!.id)}>Compare both prices <ArrowRight/></Link>
        <button className="brief-link" onClick={() => show({ kind: "details", original: plan, entry: focus })}>Review offer <ArrowRight/></button>
      </div> : onlyAds ? <div className="brief-actions">
        {entries.map((entry) => <button key={entry.offer.id} className="brief-link"
          onClick={() => show({ kind: "draft", original: plan, entry })}>
          Draft for {offerName(entry, entries)} <ArrowRight/>
        </button>)}
      </div> : first ? <div className="brief-actions">
        {over && <button className="brief-link" onClick={() => show({ kind: ask ? "draft" : "details", original: plan, entry: first })}>
          {ask ? "Ask for a lower price" : "Review messages"} <ArrowRight/>
        </button>}
        <Link className="brief-link" to={link("/compare")}>See price breakdown <ArrowRight /></Link>
        {!over && !tied && <Link className="brief-link" to={visitPath(plan.id, first.offer.id)}>
          Dealer visit sheet<span className="sr-only"> for {offerName(first, entries)}</span> <ClipboardCheck/>
        </Link>}
      </div>
        : forReview ? <button className="brief-link" onClick={() => show({ kind: "details", original: plan, entry: forReview })}>Review offer <ArrowRight /></button>
          : <button className="brief-link" onClick={() => show({ kind: "help" })}>How it works <ArrowRight /></button>}
      {!focus && paired.length > 0 && <div className="brief-actions">
        {paired.slice(0, 2).map((entry) => <Link key={entry.offer.id} className="brief-link"
          to={pairLink(plan.id, entry.dealerOption!.id)}>Compare both prices at {offerName(entry, entries)} <ArrowRight/></Link>)}
      </div>}
    </div>
  </section>;
}

function NextSteps() {
  const { entries, link, show, plan, report } = useGarage();
  const [expanded, expand] = useState(false);
  const available = entries.filter((entry) => !garageBlock(plan, entry));
  const unasked = available.filter((entry) => !entry.draft && !currentRequest(entry));
  const unresolved = nextOffers(available, report.as_of);
  const visible = expanded ? unresolved : unresolved.slice(0, 3);
  const addon = sortedEntries(unasked).find(({ check }) => check.rank && !deadline(check, report.as_of) && Number(check.subtotals.addon) > 0);
  const first = sortedEntries(entries).find(({ check }) => check.rank);
  const over = Number(first?.check.budget_remaining) < 0;
  if (!entries.length || (over && !visible.length && !addon)) return null;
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
      {!over && <li>
        <Link className="next-action" to={link("/financing")}>
          <span className="step-icon"><Calculator/></span>
          <span><strong>Estimate monthly payments</strong><span>{first ? offerName(first, entries) : "Choose a price and term"}</span></span>
          <ChevronRight/>
        </Link>
      </li>}
    </ul>
  </section>;
}

export function Overview() {
  const { sample, entries, replies, plan } = useGarage();
  const narrow = useNarrowScreen(1010);
  const today = useCalendarDay("local");
  const contactable = entries.filter((row) => !garageBlock(plan, row));
  const followUps = collectFollowUps(contactable.filter((row) => !replies.affected.includes(row.offer.id)), today);
  const due = followUps.filter(({ kind }) => kind === "today" || kind === "overdue").length;
  const briefFirst = narrow && !sample && entries.length > 0;
  const current = !replies.affected.length;
  const onlyAds = current && !sample && contactable.length === entries.length && pendingAds(entries);
  return <>
    {sample ? <SampleIntro/> : <PurchaseHero due={due}/>}
    <PossibleRevisions/>
    <div className={current ? (sample || !entries.length ? "overview-grid" : "overview-grid active-purchase") : "stack"}>
      {briefFirst && current && <BuyingBrief onlyAds={onlyAds}/>}
      <div className="stack">
        <OfferList />
        {!!followUps.length && <FollowUps rows={followUps}/>}
      </div>
      <div className="overview-side">
        {!briefFirst && current && <BuyingBrief onlyAds={onlyAds}/>}
        {current && !onlyAds && <NextSteps />}
        {sample && !portable && <Link className="demo-entry" to="/agent">
          <span><strong>Agent demo</strong>
            <span>Try a guided search with simulated dealers.</span>
          </span>
          <ArrowRight size={18} aria-hidden/>
        </Link>}
      </div>
    </div>
  </>;
}
