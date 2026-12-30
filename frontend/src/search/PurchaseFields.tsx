import { useState } from "react";
import { Link } from "react-router";
import { ArrowRight, CircleCheck, ShieldCheck } from "lucide-react";
import { blankPlan, offerLimit, type Plan } from "../garage/model";
import { Alert, money } from "../garage/ui";
import type { duplicates } from "./listings";

export type GarageAccess = {
  plans: Plan[]; selected?: Plan; save: (value: Plan) => Promise<Plan>; storageReady: boolean;
};

export function useDestination({ plans, selected, storageReady }: Omit<GarageAccess, "save">, seed: string) {
  const [destination, choose] = useState<Plan>(() => selected ?? blankPlan());
  const [custom, rename] = useState<string>();
  const name = custom ?? seed.slice(0, 120);
  const isNew = !destination.revision;
  const plan = isNew ? { ...destination, name: name.trim() } : destination;
  const samePlan = isNew || plans.find((p) => p.id === destination.id)?.revision === destination.revision;
  const tooMany = plan.listings.length >= offerLimit;
  const valid = samePlan && !tooMany && !!plan.name && storageReady;
  return { plans, storageReady, name, rename, plan, choose, isNew, samePlan, tooMany, valid };
}

export function PurchaseFields({ destination, existing, price, canLeave, clear }: {
  destination: ReturnType<typeof useDestination>; existing: ReturnType<typeof duplicates>;
  price: string | null; canLeave: () => boolean; clear: () => void;
}) {
  const { plans, storageReady, name, rename, plan, choose, isNew, samePlan, tooMany } = destination;
  return <>
    <label className="field">Save to purchase
      <select value={isNew ? "" : plan.id} onChange={(e) => {
        choose(plans.find((p) => p.id === e.target.value) ?? blankPlan());
        clear();
      }}>
        <option value="">New purchase</option>
        {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.location && " · " + p.location}</option>)}
      </select>
    </label>
    {isNew && <label className="field">Purchase name<input maxLength={120} value={name} onChange={(e) => rename(e.target.value)}/></label>}
    {!samePlan && <Alert>The purchase changed in another tab. Select the purchase again before saving.</Alert>}
    {tooMany && <Alert>This purchase is full. Choose another or archive an offer.</Alert>}
    {!storageReady && <Alert>Browser storage isn’t available for this listing.</Alert>}
    {existing.map(({ item, archived, kind, priceChanged }) => <div key={item.offer.id} className="find-caution">
      <strong>{kind === "shared" ? "Same VIN, another seller" : kind === "replaced" ? "This reference was reused" : "Already in this purchase"}</strong>
      <p>{item.dealer} · {item.offer.reference}{archived && " · Archived"}</p>
      {priceChanged && <p>Previous ad {money(item.inventory ? item.inventory.price : item.offer.advertised_price)} · Current ad {money(price)}</p>}
      {item.offer.quote?.claimed_otd && <p>Saved written total {money(item.offer.quote.claimed_otd)}</p>}
      <p>{kind === "shared" ? "Confirm who holds this car. Saving adds a separate seller." : "Existing offers stay unchanged."}</p>
      <Link className="text-btn" onClick={(e) => { if (!canLeave()) e.preventDefault(); }}
        to={"/?plan=" + plan.id}>Open purchase<ArrowRight/></Link>
    </div>)}
  </>;
}

export function RequestFields({ sample = false, keep, include, body, write, busy }: {
  sample?: boolean; keep: boolean; include: (value: boolean) => void;
  body: string; write: (value: string) => void; busy: boolean;
}) {
  return <>
    {!sample && <label className="check-field"><input type="checkbox" checked={keep} onChange={(e) => include(e.target.checked)}/>
      <span><strong>Include an unsent request</strong>You choose when and how to send it.</span></label>}
    {keep && <label className="field">Unsent request
      <textarea value={body} rows={8} maxLength={6000} disabled={busy} onChange={(e) => write(e.target.value)}/>
    </label>}
    {keep && <p className="hint"><ShieldCheck size={16} aria-hidden/> The suggested text omits your budget and ZIP. Check it before sharing.</p>}
  </>;
}

export function SavedListing({ done, keep }: { done: Plan; keep: boolean }) {
  return <>
    <div className="find-note" role="status"><strong><CircleCheck size={18} aria-hidden/> Added to {done.name}</strong>
      <p>Listing only. {keep && "The request is saved as a draft. "}Nothing was sent.</p>
    </div>
    <p>When the dealer replies, open this offer and add their written quote. The ad alone won’t enter the price ranking.</p>
  </>;
}
