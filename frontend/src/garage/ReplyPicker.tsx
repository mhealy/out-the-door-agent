import { useState } from "react";
import { ArrowLeft, ArrowRight, CarFront, MessagesSquare } from "lucide-react";

import type { Commit } from "./actions";
import { DealerReply } from "./DealerReply";
import { isCurrentMatch, replyTargets, type ReplyTarget } from "./inboxMatch";
import { writtenPrice, type Plan } from "./model";
import { replyReference } from "./replyIdentity";
import { Alert, dateText, Modal, money } from "./ui";

type Props = {
  plans: Plan[]; incoming: string; commit: Commit; exit: () => void;
  review?: (target: ReplyTarget) => void;
};

// A stock number can be shared across dealers or purchases. Even a single
// apparent match needs a deliberate choice and a separate save.
export function ReplyPicker({ plans, incoming, commit, exit, review }: Props) {
  const [match, choose] = useState<ReplyTarget>();
  const targets = replyTargets(plans);
  const waiting = targets.filter(({ request }) => request);
  const others = targets.filter(({ request }) => !request);
  const back = review ? "Back to inbox" : "Back to check";
  if (match) return <DealerReply original={match.plan} plans={plans} entry={match.listing} incoming={incoming}
    commit={commit} stale={!isCurrentMatch(match, plans)} enterQuote={review ? () => review(match) : undefined}
    exit={exit} exitLabel={back} reselect={() => choose(undefined)}/>;

  function choice(target: ReplyTarget) {
    const { listing, request, plan } = target;
    const reference = replyReference(listing);
    const price = writtenPrice(listing.offer);
    return <button key={plan.id + ":" + listing.offer.id} onClick={() => choose(target)}>
      {request ? <MessagesSquare/> : <CarFront/>}
      <span><strong>{[listing.dealer, reference].filter(Boolean).join(" · ")}</strong>
        {[plan.name, listing.vehicle !== plan.name && listing.vehicle, listing.color,
          price.amount && price.label + " " + money(price.amount), request && "Sent " + dateText(request.sentAt)].filter(Boolean).join(" · ")}</span>
      <ArrowRight/>
    </button>;
  }

  return <Modal title={waiting.length ? "Choose a follow-up or offer" : "Choose an offer"}
    eyebrow="Private · Match this reply" onClose={exit}>
    <div className="modal-body stack">
      <blockquote className="quote-text">{incoming}</blockquote>
      <p>Which dealer and car is this about? You’ll review the change before saving.</p>
      {waiting.length > 0 && <div className="response-choices">
        <h3>Waiting for a reply</h3>
        {waiting.map(choice)}
      </div>}
      {others.length > 0 && <div className="response-choices">
        {waiting.length > 0 && <h3>Other offers</h3>}
        {others.map(choice)}
      </div>}
      {!targets.length && <Alert>No active offers remain. Check your garage before recording this reply.</Alert>}
    </div>
    <footer className="modal-actions"><button className="btn ghost" onClick={exit}><ArrowLeft/>{back}</button></footer>
  </Modal>;
}
