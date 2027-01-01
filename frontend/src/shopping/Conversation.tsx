import { useState } from "react";
import { Link } from "react-router";
import { MailText } from "./MailText";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft, ArrowRight, ArrowUpRight, Ban, Check, CircleAlert, FileText,
  History, LockKeyhole, MailPlus, MessageSquarePlus, ShieldCheck, Sparkles,
} from "lucide-react";
import { usedMessages, waitingInGarage } from "../garage/outreach";
import { ReferenceMismatch } from "../garage/ReferenceMismatch";
import { getCapabilities } from "../garage/api";
import { requiredProducts } from "../garage/decision";
import { ProductsNotice, TaxNotice } from "../garage/DecisionNotice";
import type { Plan } from "../garage/model";
import { onDemand } from "../garage/onDemand";
import type { FileBatch } from "./documents";
import { ReviewIssues } from "../garage/QuoteReview";
import { citedTerms } from "../garage/reviewTerms";
import { WrittenRows } from "../garage/WrittenRows";
import { Alert, dateText, dateTimeText, Modal, money, Pending } from "../garage/ui";
import { useCalendarDay } from "../garage/useCalendarDay";
import { dateOfPrice, dateOfReply, priceAge } from "../garage/priceDate";
import { Composer, EarlierDraft } from "./Composer";
import { leadFor, priceChange, savedPrice, type CashSummary } from "./attention";
import { filedReply } from "./requests";
import { personalReply, privateReplyBlock, type ReplyPurpose } from "./buyerReply";
import { readingQuery } from "./useReadings";
import type { PrivateMailbox, Resolution, Save } from "./connector";
import { changedApproval } from "./evidence";
import { missingApprovedFile, missingFile } from "./fileHint";
import { filesPending, separatePrices } from "./fileSections";
import { versionsPending } from "./versions";
import { pendingRestriction, quotedHold, replyPosition } from "./replyHistory";
import { Original, CheckReplies, CheckVersions } from "./ReplyEvidence";
import { ContactPause } from "./ContactPause";
import { SetAside } from "./SetAside";
import { PriceNotices } from "./PriceNotices";
import { retiredReply } from "./priceLabels";
import { PriceReview } from "./PriceReview";
import { aiPreview, checkEdits, correctable, decide, evidence, inspect, type Decision, type Reading } from "./review";
import { areaWarning, differentArea, missingTerms } from "../garage/registrationZip";
import { vehicleConflict, vehicleWarning } from "../garage/vehicleConflict";
import { otherConversation, uncheckedMail, type IncomingMail, type Outgoing, type Thread } from "./schema";
import { AddressEdit } from "./AddressEdit";
import { useMailTask } from "./tasks";
import {
  alreadyAsked, awaiting, concerns, declined, draftFor, forgetDraftText, garageQuote, latest, mailbox, matchingCar, otherPrices, pending, reopenAside,
  sendBlock, setDecision, submitted, unresolved,
} from "./workflow";

const FileReview = onDemand("attachment review", () => import("./FileReview"));

const statusText: Record<Outgoing["status"], string> = {
  recorded: "Recorded by you", simulated: "Simulated send", submitted: "Submitted to mail server",
  refused: "Not submitted", submitting: "Checking submission", unknown: "Submission uncertain",
  verified_sent: "You verified it went out", verified_not_sent: "You verified it didn’t go out",
  discarded: "Approval cancelled",
};
const decisionText: Record<IncomingMail["decision"], string> = {
  pending: "Needs review", ignored: "Kept aside", applied: "Previously reviewed",
  superseded: "Earlier reply", withdrawn: "Offer retired",
};

function HistoryList({ plan, thread }: { plan: Plan; thread: Thread }) {
  const answered = new Set(submitted(thread).map((item) => item.source));
  function status(mail: IncomingMail) {
    if (mail.decision !== "pending") return decisionText[mail.decision];
    if (answered.has(mail.id)) return "Answered";
    return thread.withdrawn ? retiredReply(plan, mail) : decisionText.pending;
  }
  const entries = [
    ...thread.messages.map((item) => ({ at: item.receivedAt, mail: item, out: null })),
    ...thread.outgoing.map((item) => ({ at: item.at, mail: null, out: item })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (!entries.length) return null;
  return <section className="mail-history">
    <h3><History size={17}/>Conversation <span>{entries.length}</span></h3>
    {entries.map(({ at, mail, out }) => {
      const item = mail ?? out;
      return <details key={item.id} className="mail-event">
        <summary>
          {mail ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}
          <span><b>{mail ? thread.dealer : "You"}</b>
            {mail ? status(mail) : statusText[out.status]}</span>
          <time dateTime={at}>{dateText(at)}</time>
        </summary>
        <div className="stack">
          <b>{item.subject || "Pasted reply"}</b>
          {mail ? <><p className="hint">From {mail.sender}{mail.date ? " · Dated " + dateTimeText(mail.date) : ""}</p>
            <Original mail={mail}/></> :
            <><p className="hint">To {thread.recipient} · {dateTimeText(out.at)}</p>
              <MailText label="Previous message">{out.body}</MailText></>}
          {item.messageId && <p className="hint">Message ID {item.messageId}</p>}
        </div>
      </details>;
    })}
  </section>;
}

type Props = {
  plan: Plan; thread: Thread; api?: PrivateMailbox; canSend: boolean; save: Save;
  notice: (text: string) => void; add: () => void; end: (retire: boolean) => void;
  heading: React.RefObject<HTMLHeadingElement | null>; visit: (id: string) => void;
  unlock: () => void; busy: boolean; next?: () => void;
  summary: CashSummary; checking: boolean; nextReview: boolean;
  files: FileBatch; saveIncoming: Save;
};

function VerifySubmission({ api, thread, save, plan, notice, busy: updating }: Props) {
  const { run, busy: saving, error } = useMailTask();
  const busy = updating || saving;
  const [choice, choose] = useState<Resolution>();
  const entry = unresolved(thread)!;
  const reconcile = (decision?: Resolution) => void run(async () => {
    if (!api) return;
    const next = await api.reconcile(plan, thread.listingId, decision);
    await save(next);
    choose(undefined);
    notice("Mailbox status refreshed.");
  });
  return <section className="mail-warning stack">
    <h3>This message may already be out</h3>
    <p>Don’t send another copy. Check the status first. If it’s still uncertain, verify with your mail provider.
      A missing copy in Sent alone doesn’t prove a failure.</p>
    <p>Message ID {entry.messageId}</p>
    {api && <>
      <div className="button-line">
        <button className="btn ghost" disabled={busy} onClick={() => reconcile()}>Refresh status</button>
      </div>
      <details>
        <summary>I checked with the provider</summary>
        <p>If the connection was interrupted, allow three minutes for an in-progress submission to finish.</p>
        <div className="button-line">
          <button className="text-btn" onClick={() => choose("verified_sent")}>It went out</button>
          <button className="text-btn" onClick={() => choose("verified_not_sent")}>It didn’t go out</button>
        </div>
        {choice && <button disabled={busy} className="btn ghost" onClick={() => reconcile(choice)}>
          {choice === "verified_sent" ? "Confirm it went out" : "Confirm no submission and release hold"}
        </button>}
      </details>
    </>}
    {error && <Alert>{error}</Alert>}
  </section>;
}

function DecisionCard({ result, reading, mail, action, earlier, review, confirmCash, correct, retire, aside, isolate, complete, ai, askAI, busy, plan, thread, summary }: {
  plan: Plan; thread: Thread; summary: CashSummary;
  result: Decision; reading: Reading; mail: IncomingMail; action: React.ReactNode; earlier: React.ReactNode;
  review: () => void; confirmCash: () => void; correct: () => void; retire: () => void; aside: () => void; isolate: () => void; complete: () => void;
  ai: boolean; askAI: (shared: string) => void; busy: boolean;
}) {
  const ready = result.kind === "review";
  const waiting = !!result.reply && awaiting(thread);
  // Only a short, plain request gets a preview. Leave personal numbers,
  // price claims, links and longer messages inside the original.
  const request = !!action && result.reply === "decline" && mail.body.length <= 180 &&
    !/[@$€£\n<>]|\d|https?:|www\./i.test(mail.body.replaceAll(thread.reference, ""));
  const canCorrect = !ready && correctable(plan, thread, reading);
  const editFirst = canCorrect && (result.checkRows || result.kind === "correction");
  const position = reading.section || result.top ? replyPosition(mail) : "top";
  const inline = position === "inline";
  const original = <details className="mail-proof">
    <summary>Read the original reply</summary>
    <div className="stack">
      {mail.subject && <b>{mail.subject}</b>}
      <Original mail={mail}/>
    </div>
  </details>;
  const canShare = ai && !reading.ai && result.kind === "clarify";
  const preview = canShare && aiPreview(reading.quote.source);
  const lead = result.kind === "clarify" ? leadFor(plan, thread, reading, summary.best) : null;
  const change = ready ? priceChange(plan, thread, reading) : null;
  const reason = result.kind === "clarify" ? reading.check.issues.find((issue) =>
    issue.detail === result.reason && (issue.code === "price_conflict" || issue.code === "tax_registration" ||
      issue.topic === "quote_source" || mail.fileReview?.text)) : undefined;
  const excerpts = citedTerms(reading.quote.source, [
    { excerpts: result.timing?.excerpt ? [result.timing.excerpt] : reason?.excerpts },
    { excerpts: result.feeExcerpt ? [result.feeExcerpt] : undefined },
    ...reading.check.issues.filter((issue) =>
      ["unconfirmed", "conditional", "expired", "validity", "partial_total", "charge_label", "charge_overlap", "subtotal", "credit"].includes(issue.code)),
  ]);
  const showAmount = (ready || result.kind === "clarify") && !reading.check.issues.some((i) =>
    ["history", "unconfirmed", "identity", "currency"].includes(i.code));
  return <div className={"mail-focus stack " + (waiting ? "" : ready ? "is-ready" : "is-held")}>
    <span className="mail-eyebrow">{waiting ? <MailPlus size={16}/> : ready ? <ShieldCheck size={16}/> : <CircleAlert size={16}/>}
      {waiting ? "Message on record" : reading.ai ? "AI reading · Check the original" : "Dealer reply"}</span>
    {mail.versionsCheckedAt && <p className="hint">Email versions checked by you</p>}
    {mail.matchedAt && <p className="hint">Filed by you from <b>{mail.sender}</b>. The saved dealer address is unchanged.</p>}
    <div>
      <h3>{waiting ? "Waiting for a reply" : result.kind === "clarify" && !action && /^Ask /.test(result.title)
        ? "Check the current price" : result.title}</h3>
      {request && <blockquote className="quote-text">{mail.body}</blockquote>}
      {ready && reading.confirmation && <blockquote className="quote-text">{reading.confirmation.answer}</blockquote>}
      {showAmount && reason?.code !== "price_conflict" && !reading.check.written_lines && reading.quote.claimed_otd && <div className="mail-amount">
        <strong>{money(reading.quote.claimed_otd)}</strong>
        <span>{ready ? "Written cash total" : "Quoted · out of the ranking"}</span>
      </div>}
      {lead && <p className="mail-difference"><b>{money(lead.difference / 100)} below {summary.best?.dealer}</b>
        {" "}if the dealer confirms this amount for cash. It isn’t a comparable price yet.</p>}
      {change && <p className="mail-difference">{change.cents === 0
        ? "Same total as the last quote. Check the terms for changes."
        : <><b>{money(Math.abs(change.cents) / 100)} {change.cents > 0 ? "higher" : "lower"}</b>
          {" "}than this dealer’s previous {money(change.prior)} cash quote.</>}</p>}
      {reason?.code === "tax_registration" && <p><b>Registration ZIP {mailbox(plan).zip}</b></p>}
      <p>{waiting ? "The price stays out of Compare while you wait. Check the dealer’s next reply for updated terms."
        : request ? "You can decline by email and still ask for the written price." : result.reason}</p>
      {result.vinChange && <ReferenceMismatch inbox {...result.vinChange}/>}
      {excerpts.map((line) => <blockquote className="quote-text" key={line}>{line}</blockquote>)}
      {result.kind === "hold" && reading.check.issues.some((item) =>
        item.code === "unconfirmed" && item.detail === result.reason) &&
        <p>Leave this reply open while you wait for a current offer. Use <b>Add reply</b> when it arrives.</p>}
    </div>
    {ready && <ProductsNotice products={requiredProducts(reading.quote, reading.check)}/>}
    {result.inline ? <>
      <section className="mail-letter mail-inline" aria-label="Inline answers to check">
        {mail.subject && <div className="mail-inline-subject"><span>Email subject</span>{mail.subject}</div>}
        {result.inline.map(({ field, answer }, i) => field
          ? <dl key={i}><dt>{field}</dt><dd>{answer}</dd></dl> : <div key={i}>{answer}</div>)}
      </section>
      {result.inline.some((row) => row.field) && <p className="hint">The field labels are from your request. The answers are from the reply.</p>}
      {original}
    </> : result.top && <MailText label={position === "bottom" ? "Bottom reply to check" : "Top reply to check"}>{result.top}</MailText>}
    {reading.section && <div className="mail-warning stack">
      <b>{inline ? "Checking the inline answers" : "Checking the " + position + " reply only"}</b>
      <button className="text-btn" disabled={busy} onClick={complete}>Check the whole email</button>
    </div>}
    {showAmount && <WrittenRows data={reading.check.written_lines}/>}
    {ready && !reading.check.valid_through && <p className="hint">
      {priceAge(dateOfReply(thread, mail, reading.confirmation?.sheet), reading.day)} · Check expiry
    </p>}
    {reading.check.valid_through && showAmount && !result.timing && <p className="hint">Price dated through {dateText(reading.check.valid_through)}</p>}
    {result.kind === "withdrawn" && <p className="mail-warning">No replacement, deposit or personal details have been authorized.</p>}
    {earlier}
    <div className="button-line">
      {result.top && <button disabled={busy} className="btn primary" onClick={isolate}>{inline ? "Check inline answers" : "Check only the " + position + " reply"}</button>}
      {ready && <button disabled={busy} className="btn primary" onClick={review}><FileText/>Review price</button>}
      {result.kind === "withdrawn" && <button disabled={busy} className="btn primary" onClick={retire}>Retire offer</button>}
      {editFirst && <button disabled={busy} className="btn primary" onClick={correct}>Correct figures</button>}
      {action}
      {result.confirmCash && canCorrect &&
        <button disabled={busy} className="btn ghost" onClick={confirmCash}>I confirmed cash terms</button>}
      {canCorrect && !editFirst &&
        <button disabled={busy} className={result.confirmCash ? "text-btn" : "btn ghost"} onClick={correct}>Correct figures</button>}
      {!mail.fileReview?.recheckingPrice && <button disabled={busy} className="text-btn" onClick={aside}>
        {result.vinChange || reason?.topic === "quote_source" ? "Review before setting aside" : "Keep current terms"}
      </button>}
    </div>
    {!result.inline && original}
    {!ready && reading.check.issues.length > 0 && <details className="mail-proof">
      <summary>See all price checks</summary>
      <ReviewIssues check={reading.check}/>
    </details>}
    {canShare && <details className="mail-proof" key={mail.id + (reading.section ? "-top" : "")}>
      <summary>Get a second reading with AI</summary>
      {preview ? <div className="stack">
        <p>Review the exact text below. Sharing it with OpenAI can incur API charges. No email will be sent.</p>
        <p className="hint">{preview.count > 0 && ("Removed " + preview.count + (preview.count === 1 ? " possible personal detail. " : " possible personal details. "))}
          Check for names, addresses and other private information. The original stays in your purchase for price checks.</p>
        <MailText label="Text to share with OpenAI">{preview.text}</MailText>
        <button disabled={busy} className="text-btn" onClick={() => askAI(preview.text)}><Sparkles/>Share this text with OpenAI</button>
      </div> : <p>This message is too long after removing possible personal details. No text has been shared.</p>}
    </details>}
    {reading.ai && <button className="text-btn" onClick={complete}>Return to the rule-based check</button>}
  </div>;
}

export function Conversation(props: Props) {
  const { plan, thread, api, save, notice } = props;
  const id = thread.listingId;
  const box = mailbox(plan);
  const practice = box.mode === "practice";
  const locked = box.mode === "connected" && !api;
  const [modal, show] = useState<"compose" | "price" | "edit" | "aside" | "cash">();
  const [section, setSection] = useState<string>();
  const [model, setModel] = useState<Reading>();
  const { run, busy, error } = useMailTask();
  const mail = pending(thread);
  const isolated = !!mail && section === mail.id;
  const day = useCalendarDay("utc");
  const local = useQuery(readingQuery(plan, thread, day, isolated));
  const capabilities = useQuery({ queryKey: ["capabilities"], queryFn: getCapabilities, staleTime: 60000,
    enabled: !!mail && !practice, retry: false });
  const reading = mail && filesPending(mail) ? undefined : model && mail?.id === model.id && model.day === day && isolated === !!model.section &&
    model.quote.source === evidence(mail, isolated, thread) ? model : local.data;
  const result = mail && reading && decide(plan, thread, reading);
  const block = sendBlock(plan, thread);
  const sent = submitted(thread);
  const done = practice && sent.length >= 2;
  const last = latest(thread);
  const quoted = quotedHold(thread, box.address);
  const missing = missingApprovedFile(thread);
  const previous = garageQuote(plan, thread);
  const ready = !mail && (last?.decision === "applied" || !!previous);
  const saved = ready ? savedPrice(thread, props.summary) : undefined;
  const unconfirmed = ready ? props.summary.unconfirmed.get(id) : undefined;
  const timing = ready ? props.summary.timing.get(id) : undefined;
  const needsCheck = uncheckedMail(box);
  const held = concerns(box, thread).length > 0;
  const source = otherConversation(plan, thread);
  const affected = otherPrices(plan, thread);
  const linked = source && <button disabled={props.busy || busy} className="btn ghost" onClick={() => props.visit(source.listingId)}>
    Check reply from {source.dealer}<ArrowRight/>
  </button>;
  const alsoOnHold = affected.length ? <div className="mail-warning stack">
    <strong>Also on hold</strong>
    {affected.map((other) => <b key={other.listingId}>{other.dealer} · {other.reference}</b>)}
    <p>A reply here mentions another car. Verify which car it’s about and save changes to the right offer first.</p>
  </div> : null;
  const restricted = thread.closed || thread.readOnly || box.phase !== "active";
  const pause = !restricted && pendingRestriction(plan, thread);
  const filed = !mail && filedReply(thread);
  const target = mail || filed;
  const purpose: ReplyPurpose | undefined = filed ? personalReply(filed, thread, box.zip)
    : result?.kind === "review" ? "question" : result?.reply;
  const direct = purpose && !practice && target && !privateReplyBlock(box, thread, target) ? purpose : undefined;
  const canWrite = !block && !done && !locked && !needsCheck &&
    (direct || !filed && (!mail || result?.kind === "clarify"));
  const current = matchingCar(plan, thread);
  const incomplete = changedApproval(box, thread, current);
  const mismatch = current && vehicleConflict(current);
  const logged = waitingInGarage(current, thread);
  const wait = props.busy || busy;
  const [proof, setProof] = useState<Reading>();
  const [documents, reviewDocuments] = useState<IncomingMail>();
  const close = () => { show(undefined); setProof(undefined); reviewDocuments(undefined); };
  const canCheckFiles = mail && !practice && box.mode !== "copy" &&
    !awaiting(thread) && !unresolved(thread) && !thread.withdrawn && !!current;
  const fileButton = canCheckFiles && <button disabled={wait} className={mail.fileReview ? "text-btn" : "btn primary"}
    onClick={() => reviewDocuments(mail)}>{mail.fileReview ? "Recheck attachments" : "Review attachments"}</button>;
  const question = result?.question ?? unconfirmed?.question ?? timing?.question ?? saved?.question;
  const asked = !filed && !block && !done && !awaiting(thread) && (ready || result?.kind === "clarify") &&
    alreadyAsked(thread, draftFor(plan, id, question).body);
  function composeLabel() {
    if (direct && target) return thread.draft?.source === target.id ? "Review saved draft" : "Write to dealer";
    if (asked) return "Write a new question";
    if (unconfirmed) return thread.draft ? "Review saved draft" : "Review quote request";
    if (timing) return "Review deadline question";
    if (saved?.tax) return "Review tax question";
    if (saved?.products) return "Ask about products";
    if (ready && thread.draft) return "Review saved draft";
    if (previous) return "Review price update request";
    if (ready) return "Review final ask";
    return mail ? "Review follow-up" : "Review request";
  }
  const compose = canWrite && <button disabled={wait} className={asked || direct && result?.kind === "review" ? "text-btn" :
    result?.checkRows && reading && correctable(plan, thread, reading) ? "btn ghost" : "btn primary"}
    onClick={() => show("compose")}>{composeLabel()}<ArrowRight/></button>;
  const failed = thread.outgoing[0]?.status === "refused";
  const cancelled = thread.outgoing[0]?.status === "discarded";
  return <article className="mail-card mail-thread" aria-label={"Conversation with " + thread.dealer}>
    <header className="mail-party">
      <div>
        <h2 ref={props.heading} tabIndex={-1}>{thread.dealer}</h2>
        <p>{thread.vehicle} · <b>{thread.reference}</b></p>
        <p className="hint">{thread.recipient}{" "}
          <AddressEdit plan={plan} id={id} api={api} disabled={wait} save={save} notice={notice}/>
        </p>
      </div>
      {!practice && box.mode !== "copy" && <button disabled={wait} className="btn ghost" onClick={props.add}>
        <MessageSquarePlus/>Add reply
      </button>}
    </header>
    {locked && <div className="mail-warning">Mail is locked. <button className="text-btn" onClick={props.unlock}>Unlock inbox</button></div>}
    {pause && <ContactPause key={pause.id + plan.revision} plan={plan} mail={pause} thread={thread}
      disabled={wait || locked || !current || !!unresolved(thread) || needsCheck} save={save}/>}
    {restricted && !thread.withdrawn && <div className="mail-warning">
      <strong>{thread.closed ? "Contact stopped" : thread.readOnly ? "Review only" :
        box.phase === "paused" ? "Outreach paused" : "This purchase is closed"}</strong>
      {" "}{block}
    </div>}
    {unresolved(thread) && <VerifySubmission {...props}/>}
    {current && !thread.withdrawn && <PriceNotices key={plan.revision} plan={plan} car={current} save={save} disabled={wait}/>}
    {alsoOnHold}
    {failed && !restricted && !pause && <div className="mail-warning">The server didn’t submit this message. Check the account and recipient before preparing a new draft.</div>}
    {cancelled && !restricted && !pause && <div className="mail-warning">
      The server cancelled the last approval before submission. {needsCheck
        ? "Check mail before reviewing a new draft." : "Review the latest terms before writing again."}
    </div>}
    {thread.withdrawn ? <div className="mail-focus stack">
        <h3>Offer retired</h3><p>This price is out of the ranking. No more outreach to this seller.</p>
      </div> : !current ? <p className="mail-warning">This listing was edited or archived. These messages stay with the original car. Check My garage before using a price.</p>
      : missing ? <section className="mail-focus stack is-held">
        <h3>Check the missing attachment</h3>
        <p>This earlier price is on hold. Get the complete written terms, then use <b>Add reply</b> to review the full offer.</p>
        {missing.subject && <b>{missing.subject}</b>}
        <Original mail={missing}/>
      </section> : quoted ? <section className="mail-focus stack is-held">
        <h3>Check the quoted text</h3>
        <p>This price is on hold. We couldn’t match all the quoted lines to this conversation.
          The dealer may have added terms inside an earlier message.</p>
        <p>Check the complete email in your mailbox. Add a new reply with the full current offer before comparing.</p>
        {quoted.subject && <b>{quoted.subject}</b>}
        <Original mail={quoted}/>
        {mail && !missingFile(mail) && !mail.fileReview?.recheckingPrice && <button disabled={wait} className="text-btn" onClick={() => show("aside")}>Keep current terms</button>}
      </section> : incomplete ? <section className="mail-focus stack is-held">
        <h3>Check saved price</h3>
        <p>{current.offer.quote?.claimed_otd ? <>The saved price of <b>{money(current.offer.quote.claimed_otd)}</b></>
          : "The saved price"} is on hold. We couldn’t match it to the dealer’s written terms.</p>
        <p>{box.mode === "copy" ? "Check the original inbox and restore an updated backup." :
          practice ? "Start a new practice purchase to try again." :
          <>Check the original email. Use <b>Add reply</b> with the complete current offer.</>}</p>
        <strong>{incomplete.confirmationOf ? "Dealer confirmation" : "Dealer reply"}</strong>
        {incomplete.subject && <b>{incomplete.subject}</b>}
        <Original mail={incomplete}/>
        {current.offer.quote?.source && <details className="mail-proof">
          <summary>Text used for the saved price</summary>
          <MailText label="Saved price evidence">{current.offer.quote.source}</MailText>
        </details>}
      </section> : mail && versionsPending(mail) ? <CheckVersions key={plan.revision} mail={mail}
        plan={plan} thread={thread} save={save} allowed={!!canCheckFiles && !wait} aside={() => show("aside")}/>
      : mail && filesPending(mail) ? <section className="mail-focus stack is-held">
        <span className="mail-eyebrow"><FileText size={16}/>Dealer reply</span>
        {missingFile(mail) ? <>
          <h3>Check the missing attachment</h3>
          <p>This price is on hold. Find the original worksheet or ask the dealer to resend the complete terms.</p>
        </> : mail.fileReview && !mail.fileReview.checkedPages ? <>
          <h3>Recheck the original</h3>
          <p>An earlier reading may have missed a fee or counted a page twice. Your figures are saved.
            {box.mode === "copy" ? "Use the original browser to check the files and review the price again." :
              "Check the files and review the price again before comparing."}</p>
        </> : separatePrices(mail) ? <>
          <h3>Check separate prices</h3>
          <p>More than one file appears to quote a price. These figures stay separate and the offer is on hold.
            Check the original or ask the dealer for a single, current worksheet.</p>
        </> : <>
          <h3>Check the attachments</h3>
          <p>The email may leave out prices or conditions from the files. This offer is on hold.</p>
        </>}
        {mail.subject && <b>{mail.subject}</b>}
        <Original mail={mail}/>
        <div className="button-line">
          {fileButton}
          {!missingFile(mail) && !mail.fileReview?.recheckingPrice &&
            <button disabled={wait} className="text-btn" onClick={() => show("aside")}>Keep current terms</button>}
        </div>
      </section> : mail ? result && reading ?
        <DecisionCard result={result} reading={reading} mail={mail} action={compose} busy={wait}
          plan={plan} thread={thread} summary={props.summary}
          earlier={result.kind === "sequence" ? <CheckReplies key={plan.revision} plan={plan} thread={thread} save={save}/>
            : !result.reply && awaiting(thread) ? <p className="hint">Waiting for a reply. This message was already answered.</p>
            : asked && <p>You already asked this question. The latest reply still leaves the price on hold.</p>}
          review={() => { setProof(reading); show("price"); }}
          confirmCash={() => void run(async () => {
            const checked = await checkEdits(plan, thread, reading, { ...reading.quote, terms: "cash" });
            if (decide(plan, thread, checked).kind !== "review") {
              throw new Error("The quote still needs checking. Open Correct figures to review all terms.");
            }
            setProof(checked);
            show("cash");
          })}
          correct={() => { setProof(reading); show("edit"); }} retire={() => props.end(true)}
          aside={() => show("aside")} isolate={() => { setModel(undefined); setSection(mail.id); }}
          complete={() => { setModel(undefined); setSection(undefined); }}
          ai={!practice && !!capabilities.data?.ai_available} askAI={(shared) => void run(async () => {
            setModel(await inspect(box.zip, thread, mail, new AbortController().signal, isolated, shared));
          })}/>
        : local.error ? <div className="stack">
          <Alert>Couldn’t verify this reading. The original is saved. This price stays out of Compare.</Alert>
          <button className="text-btn" onClick={() => void local.refetch()}>Check again</button>
          {!mail.fileReview?.recheckingPrice &&
            <button className="text-btn" onClick={() => show("aside")}>Keep current terms</button>}
        </div> : <Pending>Checking this reply…</Pending>
      : needsCheck || held ? <section className="mail-focus stack is-held">
        <h3>{needsCheck ? "Check remaining mail" : "Price on hold"}</h3>
        <p>{needsCheck ? "Later messages can change the offer. Finish checking your inbox first." :
          "A held message could affect this offer. Check the sender and terms before using the saved price."}</p>
      </section> : source ? <section className="mail-focus stack is-held">
        <h3>Check the stock number</h3>
        <p>A message from {source.dealer} mentions {thread.reference}.
          This price and new outreach are on hold until you check both conversations.</p>
        {linked}
      </section> : current?.needsNewQuote ? <section className="mail-focus stack is-held">
        <h3>New written quote needed</h3>
        <p>{missingTerms(current)} Add the latest itemized quote to this offer in My garage or import a new reply.</p>
      </section> : current && mismatch ? <section className="mail-focus stack is-held">
        <h3>Check the car</h3><p>{vehicleWarning(current, mismatch)}</p>
        <p>Check the original in My garage or import the correct worksheet.</p>
      </section> : current && differentArea(current, box.zip) ? <section className="mail-focus stack is-held">
        <h3>Check the ZIP</h3><p>{areaWarning}</p>
      </section> : ready && props.checking ? <Pending>Rechecking your saved price…</Pending>
      : unconfirmed ? <section className="mail-focus stack is-held">
        <h3>Check saved price</h3>
        <p>{unconfirmed.detail}</p>
        {unconfirmed.excerpt && <blockquote className="quote-text">{unconfirmed.excerpt}</blockquote>}
        <p>{awaiting(thread) ? "Waiting for the dealer. The price is still on hold."
          : "This price stays out of Compare until you have a current written offer."}</p>
        {asked && <p>You already asked for an updated quote. Check the conversation before writing again.</p>}
        {compose}
        <Link className="text-btn" to={"/compare?plan=" + plan.id}>Check in Compare <ArrowRight/></Link>
      </section> : timing ? <section className="mail-focus stack is-held">
        <h3>Confirm the deadline</h3>
        <p>{timing.detail}</p>
        {timing.excerpt && <blockquote className="quote-text">{timing.excerpt}</blockquote>}
        <p>{awaiting(thread) ? "Waiting for the dealer. The price is on hold." :
          "The saved quote stays in your history and is out of the ranking."}</p>
        {asked && <p>You already asked about this deadline. Check the conversation before writing again.</p>}
        {compose}
      </section> : saved ? <section className="mail-focus stack is-ready">
        <span className="mail-eyebrow"><Check size={16}/>{previous ? "Reviewed in garage" : "Reviewed by you"}</span>
        <div className="mail-amount"><strong>{money(saved.entry.check.calculated_total)}</strong><span>Saved cash total</span></div>
        {saved.entry.check.valid_through ? <p className="hint">Valid through {dateText(saved.entry.check.valid_through)} · Checked by UTC day.
          Confirm the dealer’s local cutoff.</p> :
          <p className="hint">{priceAge(dateOfPrice(plan, saved.entry), day)}. Confirm when this price expires.</p>}
        <TaxNotice gap={saved.tax}/>
        <ProductsNotice products={saved.products}/>
        {last?.confirmationOf && <details className="mail-proof">
          <summary>Dealer confirmation</summary>
          <p>The price breakdown comes from the earlier worksheet. You checked this reply against it.</p>
          <Original mail={last}/>
        </details>}
        <p>{awaiting(thread) ? "Waiting for a reply. This is the last price you checked."
          : done ? "Your revised quote is saved. Review current eligibility and other offers in Compare."
          : asked ? "You already asked this question. Compare the revised offer before writing again."
          : previous && canWrite ? "You already have a written price. Ask for an update if you want to check availability or negotiate."
          : canWrite ? "Check the latest rankings in Compare. You can also ask for a better itemized price without revealing your budget."
          : "Review this price alongside the other offers in Compare."}</p>
        {asked ? <div className="button-line">
          <Link className="btn primary" to={"/compare?plan=" + plan.id}>See comparison <ArrowRight/></Link>
          {compose}
        </div> : compose}
      </section> : ready ? <section className="mail-focus stack is-held">
        <h3>Check the saved offer</h3>
        <p>{previous ? "Your garage has a written quote. Check the price and conditions before using it."
          : "This reply no longer matches a verified current cash quote. Check the latest terms and dates in Compare."}</p>
        {previous && <Link className="text-btn" to={"/compare?plan=" + plan.id}>Check in Compare <ArrowRight/></Link>}
        {compose}
      </section> : restricted || pause ? null : logged || current.draft ? <section className="mail-focus stack">
        <span className="mail-eyebrow"><MailPlus size={16}/>{logged ? "Recorded in My garage" : "Draft in My garage"}</span>
        <h3>{logged ? "Waiting for a reply" : "Review your earlier draft"}</h3>
        <p>{logged ? "Add the dealer’s answer here when it arrives." : "Check the saved draft before writing again."}</p>
        <Link className="text-btn" to={"/?plan=" + plan.id}>Open My garage <ArrowRight/></Link>
      </section> : awaiting(thread) ? <section className="mail-focus stack">
        <span className="mail-eyebrow"><MailPlus size={16}/>{statusText[sent[0].status]}</span>
        <h3>Waiting for the dealer</h3>
        <p>{sent[0].status === "submitted" ? "The server accepted your message. Delivery isn’t confirmed. " : ""}
          {box.mode === "connected" ? "Check mail for a reply." : "Paste the reply or add a saved email when it arrives."}</p>
      </section> : filed ? <section className="mail-focus stack">
        <h3>Reply set aside</h3>
        <p>This reply didn’t change the price. You can reopen it to check the terms.</p>
        {compose}
      </section> : thread.garageCount ? null : <section className="mail-focus stack">
        <span className="mail-eyebrow"><FileText size={16}/>{thread.draft ? "Saved draft" : "First request"}</span>
        <h3>Get a written cash price</h3>
        {!block && <MailText label="First request">{draftFor(plan, id).body}</MailText>}
        {compose}
      </section>}
    {mail?.fileReview && !filesPending(mail) && fileButton}
    {mail && linked}
    {block && !restricted && !pause && !logged && !source && !affected.length && result?.kind !== "sequence" && !awaiting(thread) && !thread.withdrawn && !unresolved(thread) && <p className="hint">{block}</p>}
    {declined(thread) && !restricted && !pause && <button disabled={wait} className="text-btn" onClick={() =>
      void run(async () => { await save(setDecision(plan, id, false)); })}>Reopen draft</button>}
    {error && <Alert>{error}</Alert>}
    <div className="mail-foot">
      <span><LockKeyhole size={15}/>{thread.readOnly || thread.closed ? "No further outreach" : Math.min(3, usedMessages(thread)) + " of 3 messages used"}</span>
      {!thread.closed && box.phase !== "stopped" &&
        <button disabled={wait || locked} className="text-btn" onClick={() => props.end(false)}><Ban/>Stop seller</button>}
      {props.next && <button className="text-btn" onClick={props.next}>{props.nextReview ? "Next decision" : "Next dealer"}<ArrowRight/></button>}
    </div>
    {!pause && <EarlierDraft thread={thread} busy={wait} remove={() => {
      if (window.confirm("Delete the earlier draft text from this purchase?")) void run(async () => {
        await save(forgetDraftText(plan, id));
        notice("Earlier draft deleted.");
      });
    }}/> }
    {current && !thread.withdrawn && thread.messages[0]?.decision === "ignored" && <div className="mail-prior">
      <p className="hint">You set aside the latest reply from {thread.messages[0].sender}.</p>
      <button className="text-btn" disabled={wait} onClick={() => void run(async () => {
        await save(reopenAside(plan, id, thread.messages[0].id));
        notice("Reply reopened. Check the terms before comparing.");
      })}>Review the last reply again</button>
    </div>}
    <HistoryList plan={plan} thread={thread}/>
    {documents && <FileReview {...props} original={documents} close={close}
      exit={{ dialog: true, label: "Back to email", back: close }}/>}
    {modal === "compose" && <Composer plan={plan} thread={thread} save={save} notice={notice} close={close}
      question={direct ? undefined : question} purpose={direct} api={api} canSend={props.canSend}/>}
    {(modal === "price" || modal === "edit" || modal === "cash") && proof &&
      <PriceReview {...props} original={proof} correct={modal === "edit"} confirmedCash={modal === "cash"} close={close}/>}
    {modal === "aside" && mail && current && <SetAside plan={plan} thread={thread} car={current}
      mail={mail} reading={reading} vinChange={result?.vinChange} save={save} close={close}/>}
  </article>;
}
