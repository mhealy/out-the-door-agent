import { useEffect, useId, useRef, useState } from "react";
import { MailText } from "./MailText";
import { Check, Plus } from "lucide-react";
import { missingTerms } from "../garage/registrationZip";
import type { Plan, Quote } from "../garage/model";
import { ConfirmPrinted } from "../garage/ConfirmPrinted";
import { printedChoice } from "../garage/printedChoice";
import { QuoteFields } from "../garage/QuoteFields";
import { QuoteBreakdown, ReviewIssues, ReviewTerms } from "../garage/QuoteReview";
import { Alert, Modal, money } from "../garage/ui";
import { dateOfReply, priceAge } from "../garage/priceDate";
import { useCalendarDay } from "../garage/useCalendarDay";
import type { Save } from "./connector";
import { checkEdits, correctable, decide, keepPrice, omissionNotice, unfiledCharges, type Decision, type Reading } from "./review";
import { feeSentence } from "./unassigned";
import { replyPosition } from "./replyHistory";
import { EarlierTerms } from "./ReplyEvidence";
import type { Thread } from "./schema";
import { useMailTask } from "./tasks";
import { mailbox, matchingCar, pending } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; save: Save; notice: (text: string) => void;
  original: Reading; correct: boolean; confirmedCash: boolean; close: () => void;
};

function MissingCharges({ original, draft, excerpt, add }: {
  original: Reading; draft: Quote; excerpt?: string; add: (patch: Partial<Quote>) => void;
}) {
  const items = unfiledCharges(original, draft.charges);
  const [last, setLast] = useState<{ index: number }>();
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (last === undefined) return;
    const field = status.current?.closest("form")?.querySelectorAll<HTMLSelectElement>(".line-item select")[last.index];
    field?.focus();
  }, [last]);
  if (!items.length && !last) return null;
  return <section className="mail-omissions stack">
    <p ref={status} role="status">{!items.length ? "Check the type of each added charge below." :
      excerpt ? "Is this a separate fee?" : original.check.written_lines ? "Written charges missing from the first reading" :
        "Unclassified amounts in this reply"}</p>
    {excerpt && <blockquote className="quote-text">{excerpt}</blockquote>}
    {!original.check.written_lines && <p className="hint">{excerpt
      ? "Check whether another line already includes this fee. Ask the dealer if you’re unsure."
      : "Copy only items that belong on this quote. Check with the dealer if you’re unsure what’s required."}</p>}
    {items.map((item) => <button key={item.name} type="button" disabled={draft.charges.length >= 32} className="btn ghost" onClick={() => {
      setLast({ index: draft.charges.length });
      add({ charges: [...draft.charges, item] });
    }}><Plus/>Add {item.name} · {money(item.amount)}</button>)}
  </section>;
}

function approvalText(thread: Thread, reading: Reading, { vehicleCheck }: Decision) {
  if (vehicleCheck?.kind === "subject") return <>
    I checked the original email. This price is for <b>{thread.vehicle} ({vehicleCheck.reference})</b>.{" "}
    I verified the ZIP, figures, conditions and dates. This is the current cash quote.
  </>;
  const pair = vehicleCheck && <>I checked that stock <b>{vehicleCheck.stock}</b> and VIN{" "}
    <b>{vehicleCheck.vin}</b> both identify my {thread.vehicle}. </>;
  if (reading.confirmation) return <>{pair}I checked that the dealer confirmed this same worksheet for this car and ZIP.
    The figures, conditions and dates still apply. This is the current cash quote.</>;
  return <>{pair}I checked the {pair ? "" : "car, "}ZIP, figures, conditions and dates against the latest reply.
    {thread.messages.filter((m) => m.decision === "pending").length > 1 && " It replaces the earlier terms."}
    {" "}This is the current cash quote.</>;
}

export function PriceReview({ plan, thread, original, correct, confirmedCash, close, save, notice }: Props) {
  const [checked, confirm] = useState(false);
  const [editing, edit] = useState(correct);
  const [draft, setDraft] = useState(original.quote);
  const [reading, setReading] = useState(original);
  const [revision] = useState(plan.revision);
  const { busy, error, run, setError } = useMailTask();
  const day = useCalendarDay("utc");
  const id = useId();
  const feedback = useRef<HTMLDivElement>(null);
  const mail = pending(thread);
  const current = matchingCar(plan, thread);
  const previous = current?.offer.quote?.claimed_otd;
  const stale = revision !== plan.revision || original.day !== day || mail?.id !== original.id;
  const dirty = draft !== original.quote;
  const leave = () => { if (!dirty || window.confirm("Discard your unsaved figures?")) close(); };
  const change = (patch: Partial<Quote>) => { setDraft({ ...draft, ...patch }); setError(""); };
  const eyebrow = thread.dealer + " · " + thread.reference;
  const heading = <>
    <p><strong>{thread.vehicle}</strong> · <span className="mail-registration">Registration ZIP {mailbox(plan).zip}</span></p>
    {mail && !reading.check.valid_through && <p className="mail-warning">
      <b>{priceAge(dateOfReply(thread, mail, reading.confirmation?.sheet), day)}</b><br/>
      {reading.confirmation ? "The date above is for the earlier worksheet. " : ""}
      Confirm the dealer will still honor this price and ask when it expires.
    </p>}
    {mail?.matchedAt && <p className="mail-warning">You filed this reply from {mail.sender}.
      Check the original terms at the dealership before relying on the price.</p>}
    {mail?.versionsCheckedAt && <p className="mail-warning">You checked two email versions. Confirm that the text below includes all the current terms.</p>}
    {mail?.fileReview && <p className="mail-warning">{mail.fileReview.text ?
      "Attachment text checked by you. Verify the transcription, fine print and cover email again." :
      "You confirmed the attachments do not change the price or terms."}</p>}
    {original.omitted?.length ? <p className="mail-warning">{omissionNotice(original)}</p> : null}
    {reading.confirmation ? <>
      <strong>Your question</strong>
      <MailText label="Sent question">{thread.outgoing.find((m) => m.id === reading.confirmation?.request)?.body ?? ""}</MailText>
      <strong>Dealer confirmation</strong>
      <MailText label="Dealer confirmation">{reading.confirmation.answer}</MailText>
      <p className="hint">The checked figures below come entirely from the earlier worksheet.</p>
    </> : <EarlierTerms thread={thread}/>}
    {reading.section && mail && <p className="mail-warning">
      {replyPosition(mail) === "inline" ? "You selected the inline answers." : "You selected the " + replyPosition(mail) + " reply."}
      {" "}Review the rest of the conversation for terms that still apply.
    </p>}
  </>;
  const warning = stale && <Alert>Time or purchase details changed. Close this view and review the latest reply.</Alert>;
  const result = decide(plan, thread, reading);
  const issues = reading !== original && result.kind !== "review";

  useEffect(() => {
    if (error || issues) feedback.current?.focus();
  }, [error, issues, reading]);

  const fee = editing ? feeSentence(original.quote, original.check) : undefined;
  const source = <details className="mail-proof" open>
    <summary>Original text being checked</summary>
    <MailText label="Price evidence">{original.quote.source}</MailText>
  </details>;
  if (editing) return <Modal key="correct" title="Correct figures" eyebrow={eyebrow} wide
    onClose={leave} busy={busy} dirty={dirty}>
    <form className="modal-body stack offer-detail" id={id} onSubmit={(event) => {
      event.preventDefault();
      if (busy || stale) return;
      void run(async () => {
        const next = await checkEdits(plan, thread, original, draft);
        setReading(next);
        confirm(false);
        if (decide(plan, thread, next).kind === "review") edit(false);
      });
    }}>
      {heading}
      <p className="hint">Use only figures and terms the dealer confirmed. The original reply stays unchanged. Edits are saved only when added to Compare.</p>
      {!issues && !fee && <ReviewTerms source={original.quote.source} check={original.check}/>}
      {!fee && source}
      <fieldset className="stack" disabled={busy || stale}>
        <ConfirmPrinted row={printedChoice(original.quote, original.check, draft)} confirm={change}/>
        <MissingCharges original={original} draft={draft} excerpt={fee?.text} add={change}/>
        {fee && source}
        <QuoteFields quote={draft} change={change} review={false}/>
      </fieldset>
      <div tabIndex={-1} ref={feedback} className="stack">
        {warning}
        {error && <Alert>{error}</Alert>}
        {issues && !stale && <>
          <strong>Last check · {result.title}</strong>
          <ReviewIssues check={reading.check}/>
        </>}
      </div>
    </form>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={busy} onClick={close}>{dirty ? "Discard edits" : "Back"}</button>
      <button className="btn primary" form={id} disabled={busy || stale}>{busy ? "Checking…" : "Check my figures"}</button>
    </footer>
  </Modal>;

  return <Modal key="review" title="Check the written price" eyebrow={eyebrow} wide
    onClose={leave} busy={busy} dirty={dirty}>
    <div className="modal-body stack offer-detail">
      {heading}
      {current?.needsNewQuote && <p className="mail-warning">{missingTerms(current)} Only use new written terms that account for any missing updates.</p>}
      {previous && <p className="mail-warning">Replaces the saved {money(previous)} quote. The previous figures move to this car’s history.</p>}
      {confirmedCash && !dirty && <p className="mail-warning">You confirmed the cash terms. Check the dealer’s words below.
        If you’re unsure about financing, a trade-in or eligibility, close this review and ask the dealer.</p>}
      {dirty && <p className="hint">Edited by you · These figures were checked against the original reply.</p>}
      <QuoteBreakdown quote={reading.quote} check={reading.check} revision={reading.ai ? "AI reading" : null}/>
      <ReviewTerms source={reading.quote.source} check={reading.check}/>
      {result.vehicleCheck?.kind === "subject" && <p className="mail-warning">
        <strong>{result.vehicleCheck.subject}</strong><br/>
        The number appears only in the subject. A reply can repeat it for a different car.
        {result.vehicleCheck.predatesLog && mail && <><br/>{priceAge(dateOfReply(thread, mail), day)}.{" "}
          This predates your log entry. Check that the price still applies.</>}
      </p>}
      <label className="check-field">
        <input type="checkbox" checked={checked} disabled={busy || stale} onChange={(e) => confirm(e.target.checked)}/>
        <span>{approvalText(thread, reading, result)}</span>
      </label>
      {warning}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      {correctable(plan, thread, original) ? <button className="btn ghost" disabled={busy || stale}
        onClick={() => { confirm(false); setError(""); edit(true); }}>Edit figures</button> :
        <button className="btn ghost" disabled={busy} onClick={leave}>Back</button>}
      <button className="btn primary" disabled={busy || !checked || stale || result.kind !== "review"} onClick={() => void run(async () => {
        await save(keepPrice(plan, thread.listingId, reading, result.vehicleCheck));
        close();
        notice("Price saved. Compare will recheck it against your other offers.");
      })}><Check/>{busy ? "Saving price…" : "Add to Compare"}</button>
    </footer>
  </Modal>;
}
