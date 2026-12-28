import { useId, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, CircleCheck, CircleHelp, FileQuestion, Plus, Undo2 } from "lucide-react";

import type { Check } from "./api";
import { DraftDownload } from "./DraftDownload";
import { PocketDisclosure } from "./Pocket";
import { questionCard } from "./pocket";
import type { Listing } from "./model";
import { questionsForDealer, shortReply, withDeposit } from "./quick";
import { DealerRequests, QuoteBreakdown, ReviewIssues } from "./QuoteReview";
import { reconciledCosts } from "./review";
import { CopyButton, money } from "./ui";
import { vinWarning } from "./vehicleReference";

// Only condense routine gaps. Show evidence and any unexpected issue,
// contradiction or warning in full, even on the smallest screen.
const gaps = new Map([
  ["Cash purchase terms are unclear.", "cash terms"],
  ["No written out-the-door total.", "the full price"],
  ["Missing selling price.", "selling price"],
  ["Dealer fees are missing or incomplete.", "fees"],
  ["Tax and registration costs are missing or incomplete.", "tax and registration"],
  ["Required extras need clarification.", "required extras"],
]);

function routineGaps(issues: Check["issues"]) {
  return issues.length >= 3 && issues.every(({ detail, excerpts }) => gaps.has(detail) && !excerpts?.length);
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
    <ul className="bullet-list">{check.issues.map(({ code, detail }) => <li key={code}>{detail}</li>)}</ul>
  </details>;
}

export function QuickResult({ item, check, notes, message, editMessage, orderAction, asOf }: {
  asOf: string;
  orderAction?: ReactNode; item: Listing; check: Check; notes: string[]; message?: string; editMessage: (value?: string) => void;
}) {
  const replyId = useId();
  const [beforeDeposit, remember] = useState<string>();
  const { reference, quote } = item.offer;
  if (!quote) return null;
  const issues = check.issues.filter((issue) => issue.code !== "review");
  const hasRequest = !!(check.payment_pitch || check.deposit_request);
  const deferGaps = hasRequest && routineGaps(issues);
  const missing = "No clear price labels found. Enter the figures from the written quote.";
  const remarks = [...new Set(notes)].filter((note) =>
    !(deferGaps && note === missing) && !issues.some(({ detail, code }) =>
      detail === note || (code === "unassigned" && note.startsWith("Left out amounts without a clear label"))));
  const warning = vinWarning(reference, "");
  const questions = questionsForDealer(issues);
  const suggestion = shortReply(reference, issues.map(({ code }) => code),
    check.deposit_request ? "deposit" : check.payment_pitch ? "payments" : undefined,
    issues.find(({ topic }) => topic)?.topic);
  const reply = message ?? suggestion;
  const added = withDeposit(reply);
  const removable = beforeDeposit !== undefined && reply === withDeposit(beforeDeposit);
  const balanced = !!reconciledCosts(quote, check);
  const needsReview = !!issues.length || !!remarks.length || warning || !balanced;
  const Icon = needsReview ? CircleHelp : CircleCheck;
  return <section className="stack quick-result" aria-label="Quote check">
    <div className="check-headline">
      <div><span className="kicker">Written total{reference && " · " + reference}</span>
        <strong>{quote.claimed_otd ? money(quote.claimed_otd) : "Missing"}</strong>
      </div>
      <span><Icon size={18}/>{!needsReview ? "Figures add up" :
        balanced ? "Check the terms" : check.difference != null && Number(check.difference) !== 0 ?
          "Totals differ" : "Needs review"}</span>
    </div>
    {!needsReview && <p>These figures add up to the written cash price. Verify each amount, the vehicle and all conditions before relying on it.</p>}
    <DealerRequests check={check}/>
    {issues.length > 0 && !deferGaps && <QuickIssues check={{ ...check, issues }}/>}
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
    {deferGaps && <QuickIssues check={{ ...check, issues }}/>}
    {questions && <details className="disclosure">
      <summary><span><FileQuestion size={17}/> Questions for the dealer</span><ChevronDown size={18}/></summary>
      <div className="stack">
        <p className="notes">{questions}</p>
        <div className="button-line"><CopyButton value={questions} label="Copy questions" className="btn tinted"/></div>
      </div>
    </details>}
    <PocketDisclosure card={questionCard(false, asOf, check)}/>
    <QuoteBreakdown quote={quote} check={check} revision={null}/>
  </section>;
}
