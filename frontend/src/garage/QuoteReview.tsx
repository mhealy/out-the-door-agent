import { useId, type ReactNode, useRef, useState } from "react";
import { BadgeCheck, CircleAlert } from "lucide-react";
import type { Check } from "./api";
import type { Quote } from "./model";
import { focusNode, type Proof, QuoteFigures, WrittenSource } from "./QuoteFigures";
import { anchors } from "./source";
import { citedTerms, reviewHighlights } from "./reviewTerms";
import { money } from "./ui";
import { WrittenRows } from "./WrittenRows";

export function Excerpts({ excerpts }: { excerpts?: string[] }) {
  if (!excerpts?.length) return null;
  return <div className="clause-excerpts">
    {excerpts.map((text) => <blockquote key={text}><span className="sr-only">Dealer text </span>“{text}”</blockquote>)}
  </div>;
}

export function ReviewTerms({ source, check }: { source: string; check?: Check }) {
  const id = useId();
  const warnings = citedTerms(source, check?.issues);
  const { visible, more } = warnings.length ? { visible: [], more: [] } : reviewHighlights(source);
  if (!warnings.length && !visible.length && !more.length) return null;
  return <section aria-labelledby={id} className="review-terms">
    <h3 id={id}>Check the dealer’s terms</h3>
    {warnings.length ? <>
      <p>The price check flagged these words. Verify them against the original before relying on the offer.</p>
      <Excerpts excerpts={warnings}/>
    </> : <>
      <p>Check availability, deadlines and conditions. The reader can miss them even when the figures add up.</p>
      {!!visible.length && <div className="clause-excerpts other-terms">
        {visible.map((line) => <blockquote key={line}>{line}</blockquote>)}
      </div>}
      {!!more.length && <details>
        <summary>Show {more.length} {visible.length ? "more " : ""}{more.length === 1 ? "excerpt" : "excerpts"}</summary>
        <div className="clause-excerpts other-terms">
          {more.map((line) => <blockquote key={line}>{line}</blockquote>)}
        </div>
      </details>}
    </>}
  </section>;
}

export function DealerRequests({ check }: { check: Check }) {
  const { payment_pitch: terms, deposit_request: hold } = check;
  const id = useId();
  return <>
    {hold && <section className="deposit-note" aria-labelledby={id + "-deposit"}>
      <h3 id={id + "-deposit"}><CircleAlert size={18}/>Before paying a deposit</h3>
      <blockquote>“{hold}”</blockquote>
      <p>Confirm the hold, refund rules and credit toward the price in writing. Verify the dealer independently before using a payment link.</p>
    </section>}
    {terms && <section className="payment-pitch" aria-labelledby={id + "-payments"}>
      <h3 id={id + "-payments"}>If all payments are equal</h3>
      <blockquote>“{terms.evidence}”</blockquote>
      <dl>
        <div className="split">
          <dt>{money(terms.monthly)} × {terms.months} months</dt>
          <dd>{money(terms.scheduled)}</dd>
        </div>
        {terms.down !== null && <div className="split">
          <dt>Including {money(terms.down)} down</dt>
          <dd>{money(terms.with_down)}</dd>
        </div>}
      </dl>
      <p>The cash price is still missing. Confirm the full schedule, the last payment and any other costs.</p>
    </section>}
  </>;
}

export function ReviewIssues({ check }: { check: Check }) {
  // Two checks can point at the same line. Keep both reasons and show the
  // evidence once, next to the first reason it supports.
  const shown = new Set<string>();
  return check.issues.length ? <section className="issues">
    <h3><CircleAlert size={18}/>Before comparing</h3>
    <ul className="bullet-list">{check.issues.map(({ code, detail, excerpts }, index) => {
      const cited = excerpts?.filter((text) => !shown.has(text));
      cited?.forEach((text) => shown.add(text));
      return <li key={code + index}>{detail}<Excerpts excerpts={cited}/></li>;
    })}</ul>
  </section> : <div className="positive callout">
    <BadgeCheck /><div><strong>Ready to compare</strong>
    <p>The itemized costs match the written cash total. The vehicle and terms are marked as reviewed.</p></div>
  </div>;
}

export function QuoteBreakdown({ quote, check, revision, showRows = true }: {
  quote: Quote; check: Check; revision: ReactNode; showRows?: boolean;
}) {
  const [active, select] = useState<string | null>(null);
  const mark = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const proof: Proof = {
    links: anchors(quote.source, check.evidence, check.evidence_locations) ?? [],
    active, mark, back: () => focusNode(origin.current),
    toggle: (field, target) => {
      origin.current = target;
      select(active === field ? null : field);
    },
  };
  return <>
    <section className="stack"><h3>Price breakdown</h3>
      {showRows && <WrittenRows data={check.written_lines}/>}
      {!!proof.links.length && <p className="hint">Select an underlined amount to see it in the dealer’s words.</p>}
      <QuoteFigures quote={quote} check={check} proof={proof}/>
    </section>
    <section className="stack">
      <div className="split"><h3>Written source</h3>{revision}</div>
      <WrittenSource text={quote.source} proof={proof}/>
    </section>
  </>;
}
