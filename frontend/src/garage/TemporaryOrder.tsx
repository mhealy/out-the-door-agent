import { useState } from "react";
import { ArrowLeft, ArrowUp, FolderPlus } from "lucide-react";

import { onDemand } from "./onDemand";
import { auditOrder } from "./order";
import { jumpTo, OrderCheck } from "./OrderCheck";
import { OrderLines } from "./OrderReview";
import { PocketDisclosure } from "./Pocket";
import { quoteCard } from "./pocket";
import { Modal, money } from "./ui";
import type { Sheet } from "./visit";
import { orderStarted, type OrderInputs } from "./visitSession";

const OrderCapture = onDemand("order reader", () => import("./OrderCapture"));
export type TemporaryCheck = { sheet: Sheet; inputs: OrderInputs };

export default function TemporaryOrder({ order, update, back, close, save }: {
  order: TemporaryCheck;
  update: (inputs: OrderInputs) => void;
  back: () => void;
  close: () => void;
  save: () => void;
}) {
  const [capturing, capture] = useState(false);
  const { sheet, inputs } = order;
  const [reportFirst, showReport] = useState(() => orderStarted(inputs));
  const { marks, additions, amount, id } = inputs;
  const audit = auditOrder(sheet, marks, additions, amount);
  const patch = (data: Partial<OrderInputs>) => update({ ...inputs, ...data });
  if (capturing) return <OrderCapture exit={{ label: "Back to order", back: () => capture(false), dialog: true, dirty: true }}
    sheet={sheet} replacing={orderStarted(inputs)} close={() => capture(false)}
    apply={(result, id, delivery) => {
      update({ ...result, id, delivery });
      showReport(true);
      capture(false);
    }}/>;
  return <Modal title="Compare buyer’s order" eyebrow="Temporary check" wide dirty onBack={back} onClose={close}>
    <div className="modal-body temporary-order stack">
      <div className="check-headline">
        <div>
          <p className="kicker">{sheet.financingRequired ? "Dealer financing required" : "Reviewed quote"}{sheet.reference && " · " + sheet.reference}</p>
          <strong>{money(sheet.total, true)}</strong>
        </div>
        <span>{audit.checked} of {sheet.lines.length} prices checked</span>
      </div>
      <OrderCheck temporary reportFirst={reportFirst} sheet={sheet} audit={audit} amount={amount} setAmount={(value) => patch({ amount: value })}
        delivery={inputs.delivery}
        id={id} setId={(value) => patch({ id: value })} read={() => capture(true)} started={orderStarted(inputs)}/>
      <div className="temporary-lines">
        <OrderLines titleId="temporary-lines" sheet={sheet} marks={marks} additions={additions} checked={audit.checked}
          setMarks={(value) => patch({ marks: value })} setAdditions={(value) => patch({ additions: value })}/>
        <button type="button" className="text-btn" onClick={() => jumpTo(document.getElementById("temporary-result") ? "temporary-result" : "temporary-total")}><ArrowUp/>See order check</button>
      </div>
      <p className="hint">The order stays in this tab. Closing the check discards these entries. You can keep the quote in your garage.</p>
      <PocketDisclosure card={quoteCard(sheet)}/>
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" onClick={back}><ArrowLeft/>Back to quote</button>
      <button className="btn primary" onClick={save}><FolderPlus/>Save quote</button>
    </footer>
  </Modal>;
}
