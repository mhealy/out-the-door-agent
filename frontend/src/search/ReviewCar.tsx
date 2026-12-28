import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, ChevronDown, CircleCheck, LoaderCircle, ShieldCheck } from "lucide-react";

import { ConflictError } from "../garage/library";
import { blankPlan, offerLimit, type Plan } from "../garage/model";
import { Alert, dateTimeText, Modal, money } from "../garage/ui";
import { recheck, type Ad, type Candidate, type Review, type Search } from "./api";
import { addToPurchase, duplicates, importListing, priceTerms, questionChanges, referenceLine, vehicle } from "./listings";
import { ListingFacts, statusText } from "./Results";

export type GarageAccess = {
  plans: Plan[]; selected?: Plan; save: (value: Plan) => Promise<Plan>; storageReady: boolean;
};

const stopped = {
  replaced: "This listing now describes a different car or seller. Start a fresh search to choose a vehicle.",
  removed: "The source now marks this car sold or removed. Any saved offer is unchanged.",
  not_found: "This listing is no longer in the results for this seller. That alone doesn’t mean it sold.",
  blocked: "The refreshed car no longer qualifies for review. Check the details in a new search.",
  display_only: "This source allows viewing only. No listing or draft was saved.",
  ...statusText,
};

export default function ReviewCar({ plans, selected, save, storageReady, search, row, close, refresh }: GarageAccess & {
  search: Search; row: Candidate; close: () => void; refresh: () => void;
}) {
  const sample = search.source === "sample";
  const [destination, choose] = useState<Plan>(() => selected ?? blankPlan());
  const [name, rename] = useState(vehicle(row.ad).slice(0, 120));
  const [previous, setPrevious] = useState(row.ad);
  const [result, report] = useState<Review>();
  const [busy, wait] = useState(true);
  const [message, warn] = useState("");
  const [body, write] = useState("");
  const [earlier, setEarlier] = useState("");
  const [keep, include] = useState(true);
  const [done, saved] = useState<Plan>();
  const panel = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  function feedback(text: string) {
    warn(text);
    requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "nearest" }));
  }
  function showReview(value: Review, prior: Ad) {
    setPrevious(prior);
    report(value);
    write(value.draft ?? "");
    requestAnimationFrame(() => panel.current?.closest("dialog")?.scrollTo({ top: 0 }));
  }

  async function check(ad: Ad) {
    const id = ++run.current;
    wait(true);
    warn("");
    try {
      const current = await recheck(search, ad);
      if (id === run.current) showReview(current, ad);
    } catch {
      if (id === run.current) feedback("Couldn’t recheck the car. Try again when the source is available.");
    } finally {
      if (id === run.current) wait(false);
    }
  }

  useEffect(() => {
    void check(row.ad);
    return () => { run.current++; };
  }, []);

  const current = result?.candidate;
  const car = current?.ad ?? previous;
  const isNew = !destination.revision;
  const plan = isNew ? { ...destination, name: name.trim() } : destination;
  const samePlan = isNew || plans.find((p) => p.id === destination.id)?.revision === destination.revision;
  const existing = duplicates(plan, car);
  const conflict = existing.some((x) => x.kind !== "shared");
  const tooMany = plan.listings.length >= offerLimit;
  const canSave = !sample && samePlan && !tooMany && result?.can_save && result.state === "ready" &&
    storageReady && !conflict && !!plan.name && (!keep || !!body.trim()) && vehicle(car).length <= 120;

  const edited = result?.state === "ready" && body !== result.draft;
  const dirty = !done && (edited || !!earlier);
  function canLeave() {
    return !dirty || window.confirm("Discard the changes to this unsent request?");
  }
  function leave() {
    if (canLeave()) close();
  }
  async function commit() {
    if (!canSave || busy) return;
    wait(true);
    warn("");
    try {
      // The buyer may have spent several minutes editing the request. A
      // second local read protects against a replacement during that time.
      const latest = await recheck(search, car);
      if (latest.state !== "ready" || !latest.can_save) {
        // Preserve the buyer's wording for reference. Never turn it into
        // a new request after a change of terms or vehicle identity.
        if (edited && body.trim()) setEarlier(body);
        showReview(latest, car);
        return;
      }
      const entry = importListing(search.source, latest, keep ? body.trim() : null);
      saved(await save(addToPurchase(plan, entry)));
      requestAnimationFrame(() => panel.current?.closest("dialog")?.scrollTo({ top: 0 }));
    } catch (reason) {
      feedback(reason instanceof ConflictError ? reason.message :
        "Couldn’t verify or save the listing. Check the source and browser storage. Your draft is still here.");
    } finally { wait(false); }
  }

  return <Modal title={done ? "Listing saved" : result?.state === "changed" ? "This listing changed" : "Review car"}
    eyebrow={sample ? "Practice only" : "Dealer feed"} onClose={leave} busy={busy} dirty={dirty}>
    <div className="modal-body stack">
      <div>
        <h3>{vehicle(car)}</h3>
        <p>{car.dealer} · {referenceLine(car)}</p>
      </div>
      {done ? <>
        <div className="find-note" role="status"><strong><CircleCheck size={18} aria-hidden/> Added to {done.name}</strong>
          <p>Listing only. {keep && "The request is saved as a draft. "}Nothing was sent.</p>
        </div>
        <p>When the dealer replies, open this offer and add their written quote. The ad alone won’t enter the price ranking.</p>
      </> : <>
        {busy && <p className="working" role="status"><LoaderCircle className="spin" aria-hidden/>Rechecking the listing…</p>}
        {earlier && <details className="disclosure">
          <summary>Earlier draft · for reference only<ChevronDown size={16} aria-hidden/></summary>
          <p className="hint">Based on the previous listing. Saving or leaving this screen discards this version.</p>
          <p style={{ whiteSpace: "pre-wrap" }}>{earlier}</p>
        </details>}
        {result?.state === "changed" && current ? <>
          <div className="find-caution" role="alert">
            <strong>Review the new details before continuing</strong>
            <ul>{questionChanges(previous, current.ad).map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
          <ListingFacts row={current} filters={search.filters}/>
        </> : result?.state === "ready" && current ? <>
          <div className="find-note">
            <strong>{car.price ? money(car.price) + " advertised" : "Price unknown"}</strong>
            <p>{priceTerms(car)}. Confirm availability and the full cost.</p>
            {current.missing.length > 0 && <ul>{current.missing.map((s) => <li key={s}>{s}</li>)}</ul>}
          </div>
          <details className="disclosure">
            <summary>Checked {dateTimeText(result.observed_at)}<ChevronDown size={16} aria-hidden/></summary>
            <ListingFacts row={current} filters={search.filters}/>
          </details>
          {sample ? <p className="hint">This fictional car and example request stay out of your personal garage. Nothing was sent.</p> :
            <>
              <label className="field">Save to purchase
                <select value={isNew ? "" : plan.id} onChange={(e) => {
                  choose(plans.find((p) => p.id === e.target.value) ?? blankPlan());
                  warn("");
                }}>
                  <option value="">New purchase</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.location && " · " + p.location}</option>)}
                </select>
              </label>
              {isNew && <label className="field">Purchase name<input maxLength={120} value={name} onChange={(e) => rename(e.target.value)}/></label>}
              {!samePlan && <Alert>The purchase changed in another tab. Select the purchase again before saving.</Alert>}
              {tooMany && <Alert>This purchase is full. Choose another or archive an offer.</Alert>}
              {!storageReady && <Alert>Browser storage isn’t available for this listing.</Alert>}
              {vehicle(car).length > 120 && <Alert>The vehicle name is too long to save. Add a shorter description by hand.</Alert>}
              {existing.map(({ item, archived, kind, priceChanged }) => <div key={item.offer.id} className="find-caution">
                <strong>{kind === "shared" ? "Same VIN, another seller" : kind === "replaced" ? "This reference was reused" : "Already in this purchase"}</strong>
                <p>{item.dealer} · {item.offer.reference}{archived && " · Archived"}</p>
                {priceChanged && <p>Previous ad {money(item.inventory ? item.inventory.price : item.offer.advertised_price)} · Current ad {money(car.price)}</p>}
                {item.offer.quote?.claimed_otd && <p>Saved written total {money(item.offer.quote.claimed_otd)}</p>}
                <p>{kind === "shared" ? "Confirm who holds this car. Saving adds a separate seller." : "Existing offers stay unchanged."}</p>
                <Link className="text-btn" onClick={(e) => { if (!canLeave()) e.preventDefault(); }}
                  to={"/?plan=" + plan.id}>Open purchase<ArrowRight/></Link>
              </div>)}
              {!conflict && <p className="hint">This saves the car, dealer, link, references, distance and original ad terms in this browser and in backups. It creates no quote. Nothing was sent.</p>}
            </>}
          {!sample && !conflict && <label className="check-field"><input type="checkbox" checked={keep} onChange={(e) => include(e.target.checked)}/>
            <span><strong>Include an unsent request</strong>You choose when and how to send it.</span></label>}
          {keep && !conflict && <label className="field">Unsent request
            <textarea value={body} rows={8} maxLength={6000} disabled={busy} onChange={(e) => write(e.target.value)}/>
          </label>}
          {keep && !conflict && <p className="hint"><ShieldCheck size={16} aria-hidden/> The suggested text omits your budget and ZIP. Check it before sharing.</p>}
        </> : result && result.state !== "changed" && result.state !== "ready" ?
          <Alert>{stopped[result.state]}</Alert> : null}
      </>}
      <div ref={panel}>{message && <Alert>{message}</Alert>}</div>
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" disabled={busy} onClick={leave}>{done ? "Keep looking" : "Back to results"}</button>
      {done ? <Link className="btn primary" to={"/?plan=" + done.id}>Open purchase<ArrowRight/></Link> :
        result?.state === "ready" ? !sample && !conflict && <button disabled={busy || !canSave} className="btn primary" onClick={commit}>
          <Check aria-hidden/>Save to garage
        </button> : result?.state === "changed" && current ?
          <button className="btn primary" disabled={busy} onClick={() => void check(current.ad)}>Review updated car</button> :
          message ? <button className="btn primary" disabled={busy} onClick={() => void check(previous)}>Try again</button> :
          result && <button className="btn primary" disabled={busy} onClick={() => { if (canLeave()) refresh(); }}>Refresh results</button>}
    </footer>
  </Modal>;
}
