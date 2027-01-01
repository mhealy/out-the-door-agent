import { ChevronDown, CircleAlert, ListChecks, MessageCircle } from "lucide-react";
import type { readExampleOrder } from "./orderExample";
import { money } from "./ui";

type Props = {
  result: NonNullable<ReturnType<typeof readExampleOrder>>;
  letter: "A" | "B"; quote: string; source: string;
};

// The app and the script-free handout render the same comparison.
export function SampleComparison({ result, letter, quote, source }: Props) {
  const grouped = result.kind === "split";
  return <>
    <section aria-live="polite" aria-atomic="true" className={grouped ? "example-result" : "example-result caution"}>
      <h3>{grouped ? <><ListChecks/>Same fees, separate lines</> : <><CircleAlert/>Same total, different charges</>}</h3>
      <table aria-label={"Quote and order " + letter}>
        <thead><tr><th scope="col">Item</th><th scope="col">Quote</th><th scope="col">Order {letter}</th></tr></thead>
        <tbody>
          {result.parts.map(({ name, amount }) => <tr key={name}>
            <th scope="row">{name}</th><td>Grouped</td><td>{money(amount)}</td>
          </tr>)}
          {result.audit.changes.map((line) => <tr key={line.name}>
            <th scope="row">{line.name}</th>
            <td>{line.separate ? "Absent" : money(line.original / 100)}</td>
            <td>{money(line.actual / 100)}</td>
          </tr>)}
        </tbody>
        <tfoot><tr>
          <th scope="row">{grouped ? "Combined fees" : "Total price"}</th>
          <td>{money(result.quoted)}</td>
          <td>{money(result.ordered)}</td>
        </tr></tfoot>
      </table>
      <p>{result.kind === "swap"
        ? <>The dealer added a <strong>{money(result.extra / 100)} product</strong> and lowered the tax and registration line by the same amount. Ask about both.</>
        : <>The three lines add up to the quoted {money(result.quoted)}. Itemizing these fees doesn’t add a new cost.</>}</p>
    </section>
    <div className="example-ask">
      <h3><MessageCircle size={18}/>What to ask</h3>
      <p>{!grouped
        ? "“Was the protection package optional? Please show how you calculated tax and send the order without the package.”"
        : "“Can you confirm the fees use my registration address and include all required taxes?”"}</p>
    </div>
    <details className="disclosure">
      <summary>Original documents <ChevronDown size={17}/></summary>
      <div className="stack">
        <h3>Written quote</h3>
        <blockquote className="quote-text">{quote}</blockquote>
        <h3>Order {letter}</h3>
        <blockquote className="quote-text">{source}</blockquote>
      </div>
    </details>
  </>;
}
