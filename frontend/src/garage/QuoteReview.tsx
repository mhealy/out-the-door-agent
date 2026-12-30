import { Fragment, useId, type ReactNode, type RefObject, useRef, useState } from "react";
import { ArrowDown, BadgeCheck, CircleAlert, CornerLeftUp, TextQuote } from "lucide-react";
import type { Check } from "./api";
import type { Quote } from "./model";
import { chargeLabels, termsText } from "./model";
import { anchors, contextFor, type Anchor } from "./source";
import { dateText, money } from "./ui";
import { WrittenRows } from "./WrittenRows";

export function Excerpts({ excerpts }: { excerpts?: string[] }) {
  if (!excerpts?.length) return null;
  return <div className="clause-excerpts">
    {excerpts.map((text) => <blockquote key={text}><span className="sr-only">Dealer text </span>“{text}”</blockquote>)}
  </div>;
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
    <ul className="bullet-list">{check.issues.map(({ code, detail, excerpts }) => {
      const cited = excerpts?.filter((text) => !shown.has(text));
      cited?.forEach((text) => shown.add(text));
      return <li key={code}>{detail}<Excerpts excerpts={cited}/></li>;
    })}</ul>
  </section> : <div className="positive callout">
    <BadgeCheck /><div><strong>Ready to compare</strong>
    <p>The itemized costs match the written cash total. The vehicle and terms are marked as reviewed.</p></div>
  </div>;
}

type Proof = {
  links: Anchor[];
  active: string | null;
  toggle: (field: string, origin: HTMLButtonElement) => void;
  mark: RefObject<HTMLElement | null>;
  back: () => void;
};

function focusNode(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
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

export function QuoteFigures({ quote, check, proof }: { quote: Quote; check?: Check; proof?: Proof }) {
  const valid = check?.valid_through ?? quote.expires_on;
  function row(field: string, title: string, value: string, kind = "", category = "") {
    const anchor = proof?.links.find((item) => item.field === field);
    const snippet = anchor && proof?.active === field && contextFor(quote.source, anchor);
    return <div className={kind + (anchor ? " linked-figure" : "")} key={field}>
      <dt>{title}{category && <span>{category}</span>}</dt>
      <dd>{anchor && proof ?
        <button className="figure-link" aria-expanded={!!snippet} aria-label={`Show source for ${title}, ${value}`}
          onClick={(event) => proof.toggle(field, event.currentTarget)}>
          {value}<TextQuote size={14} aria-hidden/>
        </button> : value}</dd>
      {snippet && proof && <dd className="source-detail">
        <section aria-label={`Source for ${title}`}>
          <p className="kicker">{anchor.labeled ? "Dealer text" : "Amount match only · Check the label"}</p>
          <blockquote>{snippet.before}<strong>{snippet.value}</strong>{snippet.after}</blockquote>
          <button className="text-btn" onClick={() => focusNode(proof.mark.current)}>
            Show in full text <ArrowDown size={14}/>
          </button>
        </section>
      </dd>}
    </div>;
  }
  return <>
    <dl className="figure-list">
      {row("selling_price", "Selling price", money(quote.selling_price))}
      {quote.charges.map((charge, i) => row(`charges.${i}`, charge.name,
        (charge.kind === "credit" && charge.amount ? "−" : "") + money(charge.amount),
        charge.kind === "optional" ? "muted" : "",
        chargeLabels[charge.kind] + (charge.kind === "optional" ? " · excluded" : "")))}
      {quote.addons === "none" && <div><dt>Required add-ons</dt><dd>None</dd></div>}
      {check && <div className="sum"><dt>Calculated total</dt><dd>{money(check.calculated_total)}</dd></div>}
      {row("claimed_otd", "Written out-the-door price", money(quote.claimed_otd), "total")}
    </dl>
    <p className="hint">{termsText(check?.effective_terms ?? quote.terms, check?.restrictions)} · {valid ? `Expires ${dateText(valid)}` : "No expiry recorded"}</p>
  </>;
}

export function WrittenSource({ text, proof }: { text: string; proof?: Proof }) {
  if (!text) return <p className="hint">No dealer text attached.</p>;
  const links = proof?.links ?? [];
  // Slice the original text at verified positions. Repeated amounts and
  // untrusted markup elsewhere in a dealer email remain ordinary text.
  return <div>
    <blockquote className="quote-text">
      {links.map(({ field, start, end }, index) => {
        const active = proof?.active === field;
        return <Fragment key={field}>
          {text.slice(links[index - 1]?.end ?? 0, start)}
          <mark ref={active ? proof.mark : undefined} className={active ? "selected" : ""} tabIndex={-1}>{text.slice(start, end)}</mark>
          {active && <button aria-label="Back to figure" title="Back to figure" className="back-to-figure" onClick={proof.back}>
            <CornerLeftUp size={15} aria-hidden/>
          </button>}
        </Fragment>;
      })}
      {text.slice(links.at(-1)?.end ?? 0)}
    </blockquote>
    {!!links.length && <p className="hint">Highlights show the exact amounts used for this offer. Check their meaning against the original quote.</p>}
  </div>;
}
