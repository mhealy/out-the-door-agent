import { ChevronDown, Download, RefreshCw } from "lucide-react";

import { backup, download } from "./library";
import { currentRequest } from "./contact";
import type { Listing, Plan } from "./model";
import { QuoteFigures, WrittenSource } from "./QuoteReview";
import { Alert, dateText, money } from "./ui";

function SavedMessages({ item }: { item: Listing }) {
  if (!item.draft && !item.messages?.length) return null;
  const waiting = currentRequest(item);
  return <details className="disclosure screen-only">
    <summary>Saved correspondence<ChevronDown size={16}/></summary>
    <div className="stack">
      <p className="hint">These messages may refer to earlier prices. Verify the offer before using them.</p>
      {waiting && <p>Follow up {dateText(waiting.due)}</p>}
      {item.draft && <article>
        <h3>Unsent draft · {dateText(item.draft.at)}</h3>
        <p className="hint">{item.draft.dealer} · {item.draft.vehicle}</p>
        <p className="notes">{item.draft.body}</p>
      </article>}
      {item.messages?.map((sent) => <article key={sent.id}>
        <h3>Recorded as sent · {dateText(sent.sentAt)}</h3>
        <p className="hint">{sent.dealer} · {sent.vehicle}</p>
        <p className="notes">{sent.body}</p>
        {sent.outcome?.note && <p className="notes">Private note · {sent.outcome.note}</p>}
      </article>)}
    </div>
  </details>;
}

export function SavedOffers({ plan, retry, loading }: { plan: Plan; retry: () => void; loading: boolean }) {
  return <section className="saved-offers stack">
    <div>
      <p className="kicker">{plan.name} · Read only</p>
      <h1>Saved offers</h1>
    </div>
    <Alert>We cannot verify current prices. Showing the figures saved in this browser without rankings or recommendations.</Alert>
    <div className="button-line">
      <button className="btn primary" disabled={loading} onClick={retry}>
        <RefreshCw/>{loading ? "Rechecking…" : "Try again"}
      </button>
      <button className="btn ghost" onClick={() =>
        download(backup(plan), "outthedoor-backup.json", "application/json")}>
        <Download/>Download backup
      </button>
    </div>
    {plan.listings.map((item) => {
      const { offer, dealer, vehicle, color, updated, notes } = item;
      return <details key={offer.id} className="card disclosure">
        <summary><span>{dealer}</span><ChevronDown size={18} /></summary>
        <div className="stack">
          <div><h2>{vehicle}</h2>
            <p className="hint">{[color, offer.reference, "Saved " + dateText(updated)].filter(Boolean).join(" · ")}</p>
          </div>
          <p>Listed price · {money(offer.advertised_price)}</p>
          {offer.quote && <>
            <QuoteFigures quote={offer.quote}/>
            <WrittenSource text={offer.quote.source}/>
          </>}
          {notes && <div><h3>Private notes</h3><p className="notes">{notes}</p></div>}
          <SavedMessages item={item}/>
        </div>
      </details>;
    })}
    {!plan.listings.length && <p>No offers are saved in this purchase.</p>}
  </section>;
}
