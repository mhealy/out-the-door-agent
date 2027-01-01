import { ChevronDown, Download, RefreshCw } from "lucide-react";
import { garageBlock } from "./outreach";
import { dateOfPrice, priceAge } from "./priceDate";

import { holdPrice } from "../shopping/schema";
import { backup, download } from "./library";
import { activeOption } from "./paymentOptions";
import { PrivateReplies } from "./PrivateReplies";
import { currentRequest } from "./contact";
import { archiveReasons, type Listing, type Plan } from "./model";
import { QuoteFigures, WrittenSource } from "./QuoteFigures";
import { Alert, dateText, dateTimeText, money } from "./ui";

export function SavedFinancingPrice({ item }: { item: Listing }) {
  const option = item.dealerOption;
  if (!option) return null;
  return <details className="disclosure screen-only">
    <summary>{activeOption(item) ? "Dealer financing price" : "Earlier financing price"} · {money(option.quote.claimed_otd)}
      <ChevronDown size={16}/>
    </summary>
    <div className="stack">
      <p className="hint">{[option.dealer, option.vehicle, option.reference].filter(Boolean).join(" · ")}</p>
      <p className="hint">Recorded {dateTimeText(option.at)}</p>
      <QuoteFigures quote={option.quote}/>
      <WrittenSource text={option.quote.source}/>
    </div>
  </details>;
}

function SavedMessages({ item, paused }: { item: Listing; paused: boolean }) {
  if (!item.draft && !item.messages?.length) return null;
  const waiting = currentRequest(item);
  return <details className="disclosure screen-only">
    <summary>Saved correspondence<ChevronDown size={16}/></summary>
    <div className="stack">
      <p className="hint">These messages may refer to earlier prices. Verify the offer before using them.</p>
      {waiting && <p>{paused ? "Follow-up paused" : "Follow up " + dateText(waiting.due)}</p>}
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

export function SavedDetails({ item, paused = false, compact = false }: { item: Listing; paused?: boolean; compact?: boolean }) {
  const { offer, vehicle, color, updated, notes } = item;
  return <>
    {!compact && <section><h3>{vehicle}</h3>
      <p className="hint">{[color, offer.reference, "Saved " + dateText(updated)].filter(Boolean).join(" · ")}</p>
    </section>}
    {(!compact || (offer.quote?.claimed_otd && offer.advertised_price)) &&
      <p>Listed price · {money(offer.advertised_price)}</p>}
    {offer.quote && <>
      <QuoteFigures quote={offer.quote}/>
      <WrittenSource text={offer.quote.source}/>
    </>}
    {notes && <div className="screen-only"><h3>Private notes</h3><p className="notes">{notes}</p></div>}
    <SavedFinancingPrice item={item}/>
    <PrivateReplies replies={item.replies}/>
    <SavedMessages item={item} paused={paused}/>
    {item.history.map(({ at, quote, dealer, vehicle, reference, filedEarlier, dealerFinance }, index) => <details className="disclosure" key={index}>
      <summary>{dealerFinance ? "Earlier financing price" : filedEarlier ? "Filed as earlier" : "Earlier quote"} · {dateText(at)} · {money(quote.claimed_otd)}<ChevronDown size={16}/></summary>
      <div className="stack">
        <p className="hint">{[dealer, vehicle, reference].filter(Boolean).join(" · ")}</p>
        <QuoteFigures quote={quote}/>
        <WrittenSource text={quote.source}/>
      </div>
    </details>)}
  </>;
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
      const held = holdPrice(plan, item.offer.id) || item.checkLatest;
      return <details key={item.offer.id} className="card disclosure">
        <summary><span>{item.dealer}</span>{held && <b>Price on hold</b>}<ChevronDown size={18}/></summary>
        <div className="stack">
          {held && <Alert>Saved terms are for reference only. {item.needsNewQuote ?
            "An update is missing. Get a new written quote before comparing." :
            "Check the latest dealer reply before relying on this price."}</Alert>}
          {item.offer.quote?.claimed_otd && !item.offer.quote.expires_on &&
            <p className="hint">{priceAge(dateOfPrice(plan, item))}. Check expiry against the original.</p>}
          <SavedDetails item={item} paused={held || !!garageBlock(plan, item)}/>
        </div>
      </details>;
    })}
    {plan.archive?.map(({ listing, reason }) => <details key={listing.offer.id} className="card disclosure screen-only">
      <summary>{listing.dealer} · Archived · {archiveReasons[reason]}<ChevronDown size={18}/></summary>
      <div className="stack"><SavedDetails item={listing} paused/></div>
    </details>)}
    {!plan.listings.length && !plan.archive?.length && <p>No offers are saved in this purchase.</p>}
  </section>;
}
