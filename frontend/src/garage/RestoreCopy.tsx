import { useMemo, useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";

import { portable } from "./edition";
import { backupStatus, forReference, pricesAtRisk } from "./backupReview";
import type { BackupPreview } from "./library";
import { markerPrivacy } from "../shopping/contactLimits";
import { savedCars } from "../shopping/priceHolds";
import type { Listing, Plan } from "./model";
import { activeOption } from "./paymentOptions";
import { PersonalDetails } from "./PersonalDetails";
import { estimateChoice, findDetails, restoreSelection, type ImportEdits } from "./privacy";
import { dateTimeText, money } from "./ui";

type Props = {
  source: Plan;
  preview?: BackupPreview;
  openSaved?: () => void;
  pending: boolean;
  onRestore: (copy: Plan) => void;
  cancel?: () => void;
};

type Edits = { edits: ImportEdits; setEdits: (edits: ImportEdits) => void };

function ReviewText({ edits, setEdits, id, label, original }: Edits & { id: string; label: string; original: string }) {
  if (!original) return null;
  const text = edits.text.get(id) ?? original;
  function edit(value: string) {
    setEdits({ ...edits, text: new Map(edits.text).set(id, value) });
  }
  return <>
    <label className="field">{label}
      <textarea rows={4} value={text} maxLength={20_000} onChange={(e) => edit(e.target.value)}/>
    </label>
    <PersonalDetails text={text} disabled={false} onApply={edit}/>
    {text !== original && <div className="hint">
      Edited quote · review again before comparing.{" "}
      <button type="button" className="text-btn" onClick={() => edit(original)}>Undo edits</button>
    </div>}
  </>;
}

function OfferChoice({ item, edits, setEdits, affected }: Edits & { item: Listing; affected?: boolean }) {
  const { id, reference, quote, advertised_price } = item.offer;
  const included = !edits.excluded.includes(id);
  const option = activeOption(item);
  const changedPair = option && ((edits.text.get(id + ":dealer") ?? option.quote.source) !== option.quote.source ||
    (edits.text.get(id) ?? quote?.source) !== quote?.source);
  return <div className="restore-item stack">
    <label className="check-field">
      <input type="checkbox" checked={included} onChange={() => setEdits({
        ...edits, keepOlder: [], excluded: included ? [...edits.excluded, id] : edits.excluded.filter((other) => other !== id),
      })}/>
      <span><strong>Include {item.dealer}</strong>
        {[item.vehicle, reference, money(quote ? quote.claimed_otd : advertised_price)].filter(Boolean).join(" · ")}
        {included && affected && <strong>New written quote needed</strong>}
      </span>
    </label>
    {included && quote && <>
      <ReviewText original={quote.source} edits={edits} setEdits={setEdits} id={id} label={"Dealer text for " + item.dealer}/>
      {option && <>
        <strong>Dealer financing · {money(option.quote.claimed_otd)}</strong>
        <ReviewText original={option.quote.source} edits={edits} setEdits={setEdits} id={id + ":dealer"}
          label={"Financing text for " + item.dealer}/>
        {changedPair ? <p className="example-note" role="status">
          {item.dealer} will need a new written quote in this copy. Either message could change the cash price.
          Undo your edits to check both originals.
        </p> : <p className="hint">Editing either message pauses both prices. This copy will need a new written quote.</p>}
        <details className="disclosure"><summary>Financing figures and fee labels<ChevronDown size={16}/></summary>
          <div><p>Selling price · {money(option.quote.selling_price)}</p>
            {option.quote.charges.map((line, i) => <p key={i}>{line.name} · {money(line.amount)}</p>)}
          </div>
        </details>
      </>}
      <details className="disclosure">
        <summary>Figures and fee labels<ChevronDown size={16}/></summary>
        <div>
          <p>Listed price · {money(advertised_price)}</p>
          <p>Selling price · {money(quote.selling_price)}</p>
          {quote.charges.map((line, index) => <p key={index}>{line.name} · {money(line.amount)}</p>)}
          <p>Written total · {money(quote.claimed_otd)}</p>
        </div>
      </details>
    </>}
  </div>;
}

function EstimateChoices({ source, edits, setEdits }: Edits & { source: Plan }) {
  if (!source.scenarios.length) return null;
  return <details className="disclosure">
    <summary>Review saved estimates ({source.scenarios.length})<ChevronDown size={16}/></summary>
    <div className="stack">
      <p className="hint">Check the names and figures for personal details. Changing a choice here only affects this copy.</p>
      {source.scenarios.map((option) => {
        const { id, name, loan } = option;
        const { locked, older, include } = estimateChoice(source, edits, option);
        if (locked) return <p key={id} className="hint">Left out with the excluded offer or budget.</p>;
        const key = older ? "keepOlder" : "skipEstimates";
        const current = edits[key] ?? [];
        return <label key={id} className="check-field">
          <input type="checkbox" checked={include} onChange={() => setEdits({ ...edits,
            [key]: current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
          })}/>
          <span><strong>Include {name} · {money(loan.price)}</strong>
            {older && "I checked that this older estimate can be kept separately."}</span>
        </label>;
      })}
    </div>
  </details>;
}

function OmittedMail({ source, copy }: { source: Plan; copy: Plan }) {
  const removed = source.shopping?.threads.filter((t) =>
    !copy.shopping?.threads.some(({ listingId }) => t.listingId === listingId)) ?? [];
  const held = savedCars(copy).filter((car) => car.needsNewQuote)
    .map(({ dealer, offer, vehicle }) => dealer + " · " + (offer.reference || vehicle)).join(", ");
  const stopped = removed.filter((t) => t.closed).map((t) => t.dealer + " · " + t.reference).join(", ");
  const dropped = !!source.shopping && (!copy.shopping || removed.length > 0 ||
    source.shopping.held.length > copy.shopping.held.length);
  if (!held && !dropped && !copy.outreach && !copy.contactLimits) return null;
  return <div role="status">
    {dropped &&
      <p>Excluded conversations leave out inbox addresses, replies and drafts. Earlier contact restrictions still apply.</p>}
    {copy.outreach && <p>Outreach stays {copy.outreach} in this copy.</p>}
    {copy.contactLimits && <p>{markerPrivacy}</p>}
    {held && <p><strong>Check the original mail for {held}.</strong> This copy is missing a dealer update or registration details.
      Each affected price stays on hold until you add a new written quote.</p>}
    {stopped && <p><strong>Keep contact stopped for {stopped}.</strong></p>}
  </div>;
}

export default function RestoreCopy({ source, preview, openSaved, pending, onRestore, cancel }: Props) {
  const [expanded, toggle] = useState(false);
  const [edits, setEdits] = useState<ImportEdits>({ excluded: [], omitBudget: false, text: new Map() });
  const alerts = useMemo(() => source.listings.reduce((count, item) => {
    const { offer } = item;
    if (edits.excluded.includes(offer.id)) return count;
    return count + findDetails(edits.text.get(offer.id) ?? offer.quote?.source ?? "").length +
      findDetails(edits.text.get(offer.id + ":dealer") ?? activeOption(item)?.quote.source ?? "").length;
  }, 0), [source, edits]);
  const copy = useMemo(() => restoreSelection(source, edits), [source, edits]);
  const status = useMemo(() => preview && backupStatus(preview), [preview]);
  const conflict = status === "older" || status === "different" || status === "unreadable";
  const [missing, setMissing] = useState(false);
  const protect = conflict || missing;
  const affected = useMemo(() => preview && protect ? pricesAtRisk(preview) : null, [preview, protect]);
  const held = affected && [...affected].filter((id) => !edits.excluded.includes(id)).length;
  const omitted = source.scenarios.length - copy.scenarios.length;
  const older = source.scenarios.some((option) => estimateChoice(source, edits, option).older);
  const count = source.listings.length - edits.excluded.length;
  const archived = source.archive?.length ?? 0;
  return <section className="restore-copy stack" aria-label={cancel ? "Review backup" : "Review recovery"}>
    {preview && (conflict ? <div className="restore-disclosure restore-conflict">
      <h3>{status === "older" ? "This backup is older" : status === "unreadable" ?
        "We can’t check the saved purchase" : "This file differs from the saved purchase"}</h3>
      <p>File revision {preview.file.revision} · {dateTimeText(source.updated)}
        {preview.origin.current && <><br/>Saved revision {preview.origin.current.revision} · {dateTimeText(preview.origin.current.updated)}</>}</p>
      <p>This file may miss a price change or a request to stop contact.
        {!!held && (held === 1 ? " One car needs a new written quote." : ` ${held} cars need new written quotes.`)}
        {" "}Outreach stays off and drafts are left out of this copy.</p>
      {preview.origin.current && <button type="button" className="btn primary" disabled={pending}
        onClick={openSaved}>Open saved purchase</button>}
    </div> : <div className="hint">
      <strong>Last change in file · {dateTimeText(source.updated)}</strong><br/>
      {status === "unknown" ? "No original here to check against. Check for later replies and contact stops before relying on this file." :
        status === "match" ? "This file matches the purchase saved here." :
          "The written terms match. Check the purchase details, notes and estimates."}
    </div>)}
    {status === "unknown" && !!(source.listings.length || archived || source.shopping) && <label className="check-field">
      <input type="checkbox" checked={missing} disabled={pending} onChange={(e) => setMissing(e.target.checked)}/>
      <span><strong>I may be missing later messages</strong>
        Hold prices, leave out drafts and keep outreach off in this copy.</span>
    </label>}
    <div className="restore-disclosure">
      <h3><ShieldCheck size={19}/>{portable ? "Checked on this device" : "Before the server checks prices"}</h3>
      {portable ? <p>This copy stays in this tab. The portable edition sends nothing to a server or OpenAI.</p> :
        <p>Opening the copy sends active quote text for both payment methods, vehicle IDs, prices, fee labels, terms and any included budget to the app server for checks. This does not call OpenAI.</p>}
      <p>Notes, earlier quotes and archived offers stay on this device.</p>
      {source.shopping?.mode === "copy" && <p>A connected backup opens as history only. It can’t reconnect or send email.</p>}
      {source.shopping && <label className="check-field">
        <input type="checkbox" disabled={pending} checked={!edits.omitMail} onChange={(event) =>
          setEdits({ ...edits, omitMail: !event.target.checked })}/>
        <span>Include shopping inbox addresses{!protect && source.shopping.mode !== "copy" && ", drafts"} and messages. {portable ?
          "This tab keeps the history but can’t show it. Open the backup in the server edition to read messages." :
          "Opening the inbox sends pending replies to the app server for price checks."}
          {" "}Editing active quote text or excluding an offer leaves its conversation out.
          Quote text and history can still contain personal details.
          {edits.omitMail && " Prices without dealer text will need a new review."}</span>
      </label>}
      <OmittedMail source={source} copy={copy}/>
      {(omitted > 0 || older) && <div role="status">
        {omitted > 0 && <p><strong>{omitted} saved {omitted === 1 ? "estimate" : "estimates"} left out.</strong>
          {" "}Excluded offers and private price limits leave their estimates behind.</p>}
        {older && <p>Some older estimates have no recorded price source. They start unchecked.
          Review saved estimates under Review active offers to choose which to keep.</p>}
      </div>}
    </div>
    {alerts > 0 && <p className="example-note">{alerts} possible personal {alerts === 1 ? "detail" : "details"} in active text.
      Check names, addresses and other details yourself.</p>}
    {(source.budget || !!source.listings.length || !!source.scenarios.length) && <>
      <button type="button" aria-expanded={expanded} className="btn ghost" disabled={pending}
        onClick={() => toggle(!expanded)}>Review active offers <ChevronDown size={17}/></button>
      {expanded && <fieldset className="restore-options stack" disabled={pending}>
        <legend className="sr-only">Choose what to include</legend>
        <p className="hint">Unchecked offers and their history are left out of the new copy. Edits apply only to active text. Your original stays unchanged.</p>
        {source.budget && <label className="check-field">
          <input type="checkbox" checked={!edits.omitBudget} onChange={(event) =>
            setEdits({ ...edits, keepOlder: [], omitBudget: !event.target.checked })}/>
          <span>Include my budget of {money(source.budget)}</span>
        </label>}
        <EstimateChoices source={source} edits={edits} setEdits={setEdits}/>
        {source.listings.map((item) => <OfferChoice item={item} edits={edits} key={item.offer.id}
          affected={affected?.has(item.offer.id)} setEdits={setEdits}/>)}
      </fieldset>}
    </>}
    <p>A new copy with {count} active {count === 1 ? "offer" : "offers"}{archived ? ` and ${archived} archived` : ""} will be added to this {portable ? "tab" : "browser"}.</p>
    {protect && <p role="status" className="hint">
      <strong>Backup copy · {held ? "Affected prices on hold · " : ""}Outreach off</strong>
    </p>}
    <div className="button-line">
      {cancel && <button type="button" className="btn ghost" disabled={pending} onClick={cancel}>Cancel restore</button>}
      <button type="button" className={conflict ? "btn ghost" : "btn primary"} disabled={pending}
        onClick={() => onRestore(affected ? forReference(copy, affected) : copy)}>
        {cancel ? "Restore a copy" : "Recover a copy"}
      </button>
    </div>
  </section>;
}
