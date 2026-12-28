import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, ChevronDown, LoaderCircle } from "lucide-react";

import { ConflictError } from "../garage/library";
import type { Plan } from "../garage/model";
import { PurchaseFields, RequestFields, SavedListing, useDestination, type GarageAccess } from "./PurchaseFields";
import { Alert, dateTimeText, Modal, money } from "../garage/ui";
import { recheck, type Ad, type Candidate, type Review, type Search } from "./api";
import { addToPurchase, duplicates, importListing, priceTerms, questionChanges, referenceLine, vehicle } from "./listings";
import { ListingFacts, statusText } from "./Results";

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
  const destination = useDestination({ plans, selected, storageReady }, vehicle(row.ad));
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
  const { plan } = destination;
  const existing = duplicates(plan, car);
  const conflict = existing.some((x) => x.kind !== "shared");
  const canSave = !sample && destination.valid && result?.can_save && result.state === "ready" &&
    !conflict && (!keep || !!body.trim()) && vehicle(car).length <= 120;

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
      {done ? <SavedListing done={done} keep={keep}/> : <>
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
              <PurchaseFields destination={destination} existing={existing} price={car.price}
                canLeave={canLeave} clear={() => warn("")}/>
              {vehicle(car).length > 120 && <Alert>The vehicle name is too long to save. Add a shorter description by hand.</Alert>}
              {!conflict && <p className="hint">This saves the car, dealer, link, references, distance and original ad terms in this browser and in backups. It creates no quote. Nothing was sent.</p>}
            </>}
          {!conflict && <RequestFields sample={sample} keep={keep} include={include} body={body} write={write} busy={busy}/>}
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
