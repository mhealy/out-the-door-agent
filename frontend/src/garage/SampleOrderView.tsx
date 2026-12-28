import { useState } from "react";
import { ArrowRight, ChevronDown, CircleAlert, ListChecks, MessageCircle } from "lucide-react";
import { exampleOrders, readExampleOrder } from "./orderExample";
import { Alert, Modal, money } from "./ui";
import { prepareSheet } from "./visit";
import type { Entry } from "./workspace";
import "./sampleOrder.css";

type Props = { car: Entry; asOf: string; close: () => void; start: () => void };

export default function SampleOrderView({ car, asOf, close, start }: Props) {
  const [version, choose] = useState<keyof typeof exampleOrders>("first");
  const sheet = prepareSheet(car, asOf, true);
  const source = exampleOrders[version];
  const result = sheet && readExampleOrder(sheet, source);
  const grouped = result?.kind === "split";
  const letter = version === "first" ? "A" : "B";
  return <Modal title="What changed on the order?" eyebrow="Sample · Baytown Hyundai" onClose={close}>
    <div className="modal-body sample-order stack">
      {sheet && result ? <>
        <p>The dealer quoted <strong>{money(sheet.total)}</strong>. Both orders show that same total. Compare the charges before signing.</p>
        <div className="segment" role="group" aria-label="Sample order">
          <button aria-pressed={version === "first"} onClick={() => choose("first")}>Order A</button>
          <button aria-pressed={version === "second"} onClick={() => choose("second")}>Order B</button>
        </div>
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
        <details key={version} className="disclosure">
          <summary>Original documents <ChevronDown size={17}/></summary>
          <div className="stack">
            <h3>Written quote</h3>
            <blockquote className="quote-text">{car.offer.quote?.source}</blockquote>
            <h3>Order {letter}</h3>
            <blockquote className="quote-text">{source}</blockquote>
          </div>
        </details>
      </> : <Alert>The example documents need a fresh check. You can still check your own quote.</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" onClick={close}>Done</button>
      <button className="btn primary" onClick={start}>Check my quote<ArrowRight/></button>
    </footer>
  </Modal>;
}
