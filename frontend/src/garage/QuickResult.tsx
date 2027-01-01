import { useId, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, CircleCheck, CircleHelp, FileQuestion, Plus, Undo2 } from "lucide-react";

import type { Check } from "./api";
import { ConfirmPrinted } from "./ConfirmPrinted";
import { printedChoice, printedQuestion, type PrintedChoice } from "./printedChoice";
import { DraftDownload } from "./DraftDownload";
import { WrittenRows } from "./WrittenRows";
import { requiredProducts, productQuestion } from "./decision";
import { ProductsNotice } from "./DecisionNotice";
import { PocketDisclosure } from "./Pocket";
import { questionCard } from "./pocket";
import { adOnly, writtenPrice, type Listing } from "./model";
import { firstQuestion, questionsForDealer, shortReply, withDeposit } from "./quick";
import { DealerRequests, Excerpts, QuoteBreakdown, ReviewIssues } from "./QuoteReview";
import { reconciledCosts } from "./review";
import { CopyButton, dateText, money } from "./ui";
import { vinWarning } from "./vehicleReference";

// Only condense routine gaps. Show evidence and any unexpected issue,
// contradiction or warning in full, even on the smallest screen.
const gaps = new Map([
  ["Cash purchase terms are unclear.", "cash terms"],
  ["Check which amount, if any, is the full out-the-door price.", "the full price"],
  ["Confirm the selling price before fees.", "selling price"],
  ["Dealer fees are missing or incomplete.", "fees"],
  ["Tax and registration costs are missing or incomplete.", "tax and registration"],
  ["Required extras need clarification.", "required extras"],
]);

function routineGap({ detail, excerpts }: Check["issues"][number]) {
  return gaps.has(detail) && !excerpts?.length;
}

function routineGaps(issues: Check["issues"]) {
  return issues.length >= 3 && issues.every(routineGap);
}

function QuickIssues({ check }: { check: Check }) {
  const compact = routineGaps(check.issues);
  if (!compact) return <ReviewIssues check={check}/>;
  const labels = check.issues.map(({ detail }) => gaps.get(detail)!);
  return <details className="issues disclosure quick-gaps">
    <summary>
      <span>
        <strong><CircleAlert size={17}/>Before comparing</strong>
        Confirm {new Intl.ListFormat("en-US").format(labels)}.
      </span>
      <ChevronDown size={18}/>
    </summary>
    <ul className="bullet-list">{check.issues.map(({ code, detail }, index) => <li key={code + index}>{detail}</li>)}</ul>
  </details>;
}

function ConfirmDay({ issue, entered, confirm }: {
  issue: Check["issues"][number]; entered: string | null; confirm: (day: string) => void;
}) {
  const [day, setDay] = useState(entered ?? "");
  const help = useId();
  const mismatch = !!entered && entered === day;
  return <form className="inset stack" onSubmit={(event) => {
    event.preventDefault();
    if (day && !mismatch) confirm(day);
  }}>
    <div>
      <h3>When does this price end?</h3>
      <Excerpts excerpts={issue.excerpts}/>
      {entered && <p role="alert" id={help}>{issue.detail}</p>}
    </div>
    <p>Ask the dealer for the exact date, cutoff time and time zone. Enter the date only after they confirm it.</p>
    <div className="confirmed-cutoff">
      <label className="field">Confirmed last day
        <input type="date" min="1900-01-01" max="9999-12-31" required value={day}
          aria-invalid={mismatch || undefined} aria-describedby={entered ? help : undefined}
          onChange={(event) => setDay(event.target.value)}/>
      </label>
      <button className="btn tinted" disabled={!day || mismatch}>Use confirmed date</button>
    </div>
    <p className="hint">Dates are checked by UTC day. Confirm the price is still available before signing.</p>
  </form>;
}

export function QuickResult({ item, check, notes, message, editMessage, orderAction, asOf, confirmTerms }: {
  asOf: string;
  confirmTerms: (patch: { terms: "cash" } | { expires_on: string } | PrintedChoice) => void;
  orderAction?: ReactNode; item: Listing; check: Check; notes: string[]; message?: string; editMessage: (value?: string) => void;
}) {
  const replyId = useId();
  const [beforeDeposit, remember] = useState<string>();
  const { reference, quote } = item.offer;
  if (!quote) return null;
  const issues = check.issues.filter((issue) => issue.code !== "review");
  const hasRequest = !!(check.payment_pitch || check.deposit_request);
  const routine = issues.filter(routineGap);
  const deferGaps = (hasRequest || adOnly(item)) && routineGaps(routine);
  const immediate = deferGaps ? issues.filter((issue) => !routineGap(issue)) : issues;
  const missing = "No clear price labels found. Enter the figures from the written quote.";
  const written = check.written_lines;
  const price = written && !quote.claimed_otd ? { label: "Printed total", amount: written.printed } : writtenPrice(item.offer);
  const lineGap = !!Number(written?.difference);
  // The comparison checks every still unassigned amount against the latest
  // worksheet. The initial reader note can be stale after a manual edit.
  const remarks = [...new Set(notes)].filter((note) =>
    !note.startsWith("Left out amounts without a clear label") &&
    note !== "Confirm the expiration date and enter it under Valid through." &&
    !((deferGaps || price.amount) && note === missing) && !issues.some(({ detail }) => detail === note));
  const warning = vinWarning(reference, "");
  const questions = questionsForDealer(issues);
  const products = requiredProducts(quote, check);
  const codes = issues.map(({ code }) => code);
  if (lineGap && !hasRequest && !check.restrictions?.length && !firstQuestion(issues)) codes.push("math");
  const candidate = warning ? undefined : printedChoice(quote, check);
  const suggestion = products && !hasRequest ? productQuestion :
    candidate?.kind === "total" ? printedQuestion(money(candidate.amount), reference) : shortReply(reference, codes,
    check.deposit_request ? "deposit" : check.payment_pitch ? "payments" : undefined,
    firstQuestion(issues), !!check.valid_through);
  const reply = message ?? suggestion;
  function confirm(change: Parameters<typeof confirmTerms>[0]) {
    if (message !== undefined && message !== suggestion && !window.confirm("Rechecking replaces your edited reply. Continue?")) return;
    confirmTerms(change);
  }
  const added = withDeposit(reply);
  const removable = beforeDeposit !== undefined && reply === withDeposit(beforeDeposit);
  const balanced = !!reconciledCosts(quote, check);
  const needsReview = !!issues.length || !!remarks.length || warning || !balanced;
  const onlyTerms = balanced && !remarks.length && !warning && issues.length === 1 && issues[0].code === "terms"
    && quote.terms === "unknown" && !check.restrictions?.length;
  const onlyDate = balanced && !warning && !remarks.length && issues.length === 1 &&
    issues[0].code === "deadline" && issues[0].input === "expires_on";
  const expired = issues.some(({ code }) => code === "expired");
  const needsBreakdown = quote.claimed_otd && !quote.selling_price && routineGaps(issues);
  const noTotal = !quote.claimed_otd && !!price.amount;
  const Icon = needsReview ? CircleHelp : CircleCheck;
  return <section className="stack quick-result" aria-label="Quote check">
    <div className="check-headline">
      <div><span className="kicker">{price.label}{reference && " · " + reference}</span>
        <strong>{price.amount ? money(price.amount) : "Missing"}</strong>
      </div>
      <span><Icon size={18}/>{!needsReview ? "Figures add up" :
        expired ? "Expired" : onlyDate ? "Confirm date" :
        written ? lineGap ? "Check the difference" : "Check the terms" :
        noTotal ? "Full price needed" : needsBreakdown ? "Needs breakdown" :
        balanced ? "Check the terms" : check.difference != null && Number(check.difference) !== 0 ?
          "Totals differ" : "Needs review"}</span>
    </div>
    {!needsReview && <p>These figures add up to the written cash price. Verify each amount, the vehicle and all conditions before relying on it.</p>}
    <DealerRequests check={check}/>
    <WrittenRows data={written}/>
    <ConfirmPrinted row={candidate} confirm={confirm}/>
    <ProductsNotice products={products}/>
    {onlyDate ? <ConfirmDay key={quote.expires_on} issue={issues[0]} entered={quote.expires_on}
      confirm={(expires_on) => confirm({ expires_on })}/>
      : onlyTerms ? <div className="inset stack">
      <p><strong>The numbers add up.</strong> Confirm that the cash price requires no trade, dealer financing or special eligibility.</p>
      <div><button className="btn tinted" onClick={() => confirm({ terms: "cash" })}>I confirmed cash terms</button></div>
    </div> : immediate.length > 0 && <QuickIssues check={{ ...check, issues: immediate }}/>}
    {!expired && check.valid_through && !issues.some(({ code }) => code === "deadline") &&
      <p className="hint">Valid through {dateText(check.valid_through)} · Check the dealer’s local cutoff time.</p>}
    {warning && <p className="example-note">{warning}</p>}
    {!!remarks.length && <ul className="bullet-list example-note">
      {remarks.map((note, index) => <li key={index}>{note}</li>)}
    </ul>}
    {orderAction}
    <div className="quick-reply">
      <div className="button-line">
        <label htmlFor={replyId}>Reply to the dealer</label>
        {!!reply.trim() && <CopyButton value={reply} label="Copy reply" className="btn tinted"/>}
      </div>
      <div className="field">
        <textarea id={replyId} rows={6} value={reply} maxLength={2000} onChange={(event) => editMessage(event.target.value)}/>
      </div>
      <p className="hint">OutTheDoor won’t send or save this reply.
        {reply !== suggestion && <> <button className="text-btn" type="button" onClick={() => editMessage()}>Reset reply</button></>}
      </p>
      {!check.deposit_request && !issues.some(({ topic }) => topic === "deposit_basis") && (added || removable) && <div>
        {removable ? <button type="button" className="text-btn" onClick={() => {
          editMessage(beforeDeposit);
          remember(undefined);
        }}><Undo2/>Remove deposit question</button> : <button type="button" className="text-btn" onClick={() => {
          if (added) { remember(reply); editMessage(added); }
        }}><Plus/>Ask about a deposit</button>}
      </div>}
      {!!reply.trim() && <DraftDownload body={reply}/>}
    </div>
    {deferGaps && <QuickIssues check={{ ...check, issues: routine }}/>}
    {questions && <details className="disclosure">
      <summary><span><FileQuestion size={17}/> Questions for the dealer</span><ChevronDown size={18}/></summary>
      <div className="stack">
        <p className="notes">{questions}</p>
        <div className="button-line"><CopyButton value={questions} label="Copy questions" className="btn tinted"/></div>
      </div>
    </details>}
    <PocketDisclosure card={questionCard(false, asOf, check)}/>
    <QuoteBreakdown quote={quote} check={check} revision={null} showRows={false}/>
  </section>;
}
