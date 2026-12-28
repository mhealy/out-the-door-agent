import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { exampleOrders, readExampleOrder } from "./orderExample";
import { SampleComparison } from "./SampleComparison";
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
  const letter = version === "first" ? "A" : "B";
  return <Modal title="What changed on the order?" eyebrow="Sample · Baytown Hyundai" onClose={close}>
    <div className="modal-body sample-order stack">
      {sheet && result ? <>
        <p>The dealer quoted <strong>{money(sheet.total)}</strong>. Both orders show that same total. Compare the charges before signing.</p>
        <div className="segment" role="group" aria-label="Sample order">
          <button aria-pressed={version === "first"} onClick={() => choose("first")}>Order A</button>
          <button aria-pressed={version === "second"} onClick={() => choose("second")}>Order B</button>
        </div>
        <SampleComparison key={version} result={result} letter={letter} quote={car.offer.quote?.source ?? ""} source={source}/>
      </> : <Alert>The example documents need a fresh check. You can still check your own quote.</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" onClick={close}>Done</button>
      <button className="btn primary" onClick={start}>Check my quote<ArrowRight/></button>
    </footer>
  </Modal>;
}
