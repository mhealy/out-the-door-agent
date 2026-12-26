import { BadgeCheck, CircleAlert } from "lucide-react";
import type { Check } from "./api";
import type { Quote } from "./model";
import { chargeLabels, termsText } from "./model";
import { dateText, money } from "./ui";

export function Excerpts({ excerpts }: { excerpts?: string[] }) {
  if (!excerpts?.length) return null;
  return <div className="clause-excerpts">
    {excerpts.map((text) => <blockquote key={text}><span className="sr-only">Dealer text </span>“{text}”</blockquote>)}
  </div>;
}

export function ReviewIssues({ check }: { check: Check }) {
  return check.issues.length ? <section className="issues">
    <h3><CircleAlert size={18}/>Before comparing</h3>
    <ul className="bullet-list">{check.issues.map(({ code, detail, excerpts }) =>
      <li key={code}>{detail}<Excerpts excerpts={excerpts}/></li>)}</ul>
  </section> : <div className="positive callout">
    <BadgeCheck /><div><strong>Ready to compare</strong>
    <p>The itemized costs match the written cash total. The vehicle and terms are marked as reviewed.</p></div>
  </div>;
}

export function QuoteFigures({ quote, check }: { quote: Quote; check?: Check }) {
  const valid = check?.valid_through ?? quote.expires_on;
  return <>
    <dl className="figure-list">
      <div><dt>Selling price</dt><dd>{money(quote.selling_price)}</dd></div>
      {quote.charges.map((charge, i) =>
        <div key={i} className={charge.kind === "optional" ? "muted" : ""}>
          <dt>{charge.name}<span>{chargeLabels[charge.kind]}{charge.kind === "optional" && " · excluded"}</span></dt>
          <dd>{charge.kind === "credit" && charge.amount && "−"}{money(charge.amount)}</dd>
        </div>)}
      {quote.addons === "none" && <div><dt>Required add-ons</dt><dd>None</dd></div>}
      {check && <div className="sum"><dt>Calculated total</dt><dd>{money(check.calculated_total)}</dd></div>}
      <div className="total"><dt>Written out-the-door price</dt><dd>{money(quote.claimed_otd)}</dd></div>
    </dl>
    <p className="hint">{termsText(check?.effective_terms ?? quote.terms, check?.restrictions)} · {valid ? `Expires ${dateText(valid)}` : "No expiry recorded"}</p>
  </>;
}

export function WrittenSource({ text, evidence }: { text: string; evidence?: Check["evidence"] }) {
  const terms = [...new Set(Object.values(evidence ?? {}))].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!text) return <p className="hint">Manually entered. No dealer text attached.</p>;
  // Render only text and React marks, including for untrusted HTML pasted from email.
  const tokens = terms.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = tokens.length ? text.split(new RegExp(`(?<![\\w$.,])(${tokens.join("|")})(?!\\w|[.,]\\d)`, "g")) : [text];
  return <div>
    <blockquote className="quote-text">
      {parts.map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)}
    </blockquote>
    {parts.length > 1 && <p className="hint">Highlights show matching numbers in the text. Check their meaning against the original quote.</p>}
  </div>;
}
