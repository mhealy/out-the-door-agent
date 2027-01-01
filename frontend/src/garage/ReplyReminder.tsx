import { areaWarning, differentArea, includesStateTax } from "./registrationZip";
import { vehicleConflict, vehicleWarning } from "./vehicleConflict";
import { Inbox } from "lucide-react";
import { Link } from "react-router";
import { missingApprovedFile, missingFile } from "../shopping/fileHint";
import { changedApproval } from "../shopping/evidence";
import { noticesFor } from "../shopping/priceHolds";
import { holdPrice, uncheckedMail } from "../shopping/schema";
import { portable } from "./edition";
import { useAction } from "./actions";
import { clearReminder } from "./pendingReplies";
import { replyReference } from "./replyIdentity";
import { MissingReply } from "./MissingReply";
import { Alert } from "./ui";
import { useGarage } from "./workspace";
import "./replyReminder.css";

export default function ReplyReminder() {
  const { replies, sample, plan, entries, commit, show } = useGarage();
  const { run, error, pending } = useAction();
  const open = () => show({ kind: "inbox" });
  const [id, ...others] = replies.affected;
  const entry = entries.find((row) => row.offer.id === id);
  if (!entry) return replies.messages && !sample ? <div className="reply-count screen-only">
    <span>Comparisons use saved quotes only.</span>
    <button className="text-btn" onClick={open}><Inbox/>{replies.messages} {replies.messages === 1 ? "message" : "messages"} to review</button>
  </div> : null;
  const waiting = replies.waiting.includes(id);
  if (entry.needsNewQuote) return <section className="reply-reminder" aria-label={includesStateTax(entry) ? "Missing registration evidence" : "Missing dealer update"}>
    <Inbox size={24}/><MissingReply plan={plan} entry={entry} show={show}/>
  </section>;
  const mismatch = vehicleConflict(entry);
  if (mismatch) return <section className="reply-reminder" aria-label="Check vehicle">
    <Inbox size={24}/>
    <div>
      <h2>Check the car at {entry.dealer}</h2>
      <p>{vehicleWarning(entry, mismatch)} This quote is out of the ranking.</p>
      <button className="text-btn screen-only" onClick={() => show({ kind: "details", entry, original: plan })}>Check saved quote</button>
    </div>
  </section>;
  if (differentArea(entry, plan.shopping?.zip)) return <section className="reply-reminder" aria-label="Check registration">
    <Inbox size={24}/>
    <div>
      <h2>Check the ZIP for {entry.dealer}</h2>
      <p>{areaWarning}</p>
      <button className="text-btn screen-only" onClick={() => show({ kind: "details", entry, original: plan })}>Check saved quote</button>
    </div>
  </section>;
  if (holdPrice(plan, id)) {
    const contact = plan.shopping?.threads.find((thread) => thread.listingId === id);
    const withdrawn = contact?.withdrawn;
    const changed = contact && plan.shopping && changedApproval(plan.shopping, contact, entry);
    const missing = contact && (missingApprovedFile(contact) || contact.messages.some((mail) =>
      mail.decision === "pending" && !mail.fileReview && missingFile(mail)));
    const source = contact || noticesFor(plan, id).find((item) => !item.reviewed)?.source;
    return <section className="reply-reminder" aria-label="Shopping inbox update">
      <Inbox size={24}/>
      <div>
        <h2>{withdrawn ? "Offer withdrawn" : plan.shopping && uncheckedMail(plan.shopping)
          ? "Check remaining mail" : "Check the latest dealer reply"}</h2>
        <p><strong>{entry.dealer}</strong> · {replyReference(entry)} is out of the ranking.
          {withdrawn ? " The prior price is kept for reference." : " Your saved figures haven’t changed."}</p>
        {changed && <p>The saved price doesn’t match the dealer’s written terms.
          Check the original inbox for a complete current quote.</p>}
        {missing && <p>Check the missing attachment in your mailbox. Review the complete offer in the shopping inbox.</p>}
        {portable && contact?.messages.some((mail) => mail.decision === "pending" && mail.fileReview?.recheckingPrice) &&
          <p>Use the original app to check the attachments and review this price again. The offline copy keeps your transcript.</p>}
        {!portable && <Link className="text-btn screen-only" to={"/inbox?plan=" + plan.id + (source ? "&offer=" + source.listingId : "")}>
          Open shopping inbox
        </Link>}
      </div>
    </section>;
  }
  return <section className="reply-reminder" aria-label="Check recent replies">
    <Inbox size={24}/>
    <div>
      <h2>{entry.offer.quote ? "Which price is current?" : "Is this listing current?"}</h2>
      <p>A reply may be about your offer at <strong>{entry.dealer}</strong> ({replyReference(entry)}).
        {others.length > 0 && ` Check ${others.length} other ${others.length === 1 ? "offer" : "offers"} too.`}
        {" "}Use the latest written terms before relying on these figures.</p>
      {!waiting && <p>The unread text wasn’t saved. Bring the reply back or check the original before continuing.</p>}
      {error && <Alert>{error}</Alert>}
      <div className="button-line screen-only">
        <button className="btn primary" disabled={pending} onClick={open}>
          {waiting ? "Continue reviewing" : "Bring back a reply"}
        </button>
        {!waiting && <button className="text-btn" disabled={pending} onClick={() => void run(async () => {
          if (entry.checkLatest) await commit(clearReminder(plan, id), "Reminder cleared. Your saved price hasn’t changed.");
          replies.release(plan.id, id);
        })}>I checked the latest reply</button>}
      </div>
    </div>
  </section>;
}
