import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, FileSearch, ShieldCheck } from "lucide-react";

import { DocumentEntry } from "./DocumentEntry";
import { deliveryTerms, type DeliveryConcern } from "./deliveryTerms";
import { DeliveryNotice } from "./DeliveryNotice";
import {
  allowedTarget, capturePreview, orderAmounts, suggestedLines, unchangedLines,
  type CapturedOrder, type Choice, type PriceToken,
} from "./orderCapture";
import { cents } from "./model";
import { suggestedGroups, toggleGroup } from "./orderGrouping";
import { OrderIdentity, type OrderIdChoice } from "./OrderIdentity";
import { proposeOrder } from "./orderProposal";
import { orderIdentifiers, vinWarning } from "./vehicleReference";
import { OrderSubtotal } from "./OrderSubtotal";
import { Alert, Modal, money } from "./ui";
import type { Sheet } from "./visit";
import "./orderCapture.css";

type Stage = "text" | "matches" | "review";
const titles = { text: "Read an order", matches: "Match the amounts", review: "Check your choices" };

function Matches({ numbers, sheet, choices, update }: {
  numbers: PriceToken[]; sheet: Sheet; choices: Choice[]; update: (next: Choice[]) => void;
}) {
  const suggestions = suggestedLines(numbers, sheet);
  const used = new Set(choices.map((c) => c.field.replace(/^group:/, "")));
  const groups = suggestedGroups(numbers, sheet);
  const existing = [
    { field: "total", label: "Order total", cost: money(sheet.total, true) },
    ...sheet.lines.map(({ name, cost }, i) => ({ field: String(i), label: name, cost })),
  ];

  function patch(i: number, change: Partial<Choice>) {
    update(choices.map((row, j) => i === j ? { ...row, ...change } : row));
  }

  return <>
    {groups.map((group) => {
      const selected = choices[group.indexes[0]].field === group.field;
      const next = toggleGroup(choices, group);
      if (next === choices) return null;
      const line = sheet.lines[group.line];
      return <div className="order-group" key={group.field}>
        <h3>{selected ? "Grouped on the order" : "Quoted together?"}</h3>
        <p>The quote lists <strong>{line.name}</strong> at <strong>{line.cost}</strong>. Check that these lines cover the same fees.</p>
        <OrderSubtotal parts={group.parts} amount={group.amount}/>
        <button type="button" className={selected ? "text-btn" : "btn tinted"} onClick={() => update(next)}>
          {selected ? "Undo grouping" : `Combine ${group.parts.length} amounts`}
        </button>
      </div>;
    })}
    <ol className="price-tokens">
    {numbers.map((token, i) => {
      const { field, name } = choices[i];
      const match = existing.find((option) => option.field === suggestions[i] && !used.has(option.field));
      const skip = field === "skip";
      const add = field === "credit" || field === "charge";
      return <li key={token.start} className={skip ? "aside-token" : field ? "chosen-token" : ""}>
        <div className="token-source">
          <span className="token-index">{i + 1}</span>
          <p>{token.before}<mark>{token.raw}</mark>{token.after}</p>
        </div>
        {field.startsWith("group:") ? <p className="hint">
          Included in {sheet.lines[Number(field.slice(6))].name}
        </p> : <div className="token-choice">
          <select aria-label={`Use amount ${i + 1}`} aria-describedby={`value-${i}`} value={field}
            onChange={(e) => patch(i, { field: e.target.value, name: "" })}>
            <option value="">Choose a line</option>
            <option value="skip">Leave out</option>
            <optgroup label="Written quote">
              {existing.map((item) => <option key={item.field} value={item.field}
                disabled={!allowedTarget(token, item.field, sheet) || (field !== item.field && used.has(item.field))}>
                {item.label} · {item.cost}
              </option>)}
            </optgroup>
            <optgroup label="New on the order">
              <option value="charge" disabled={!allowedTarget(token, "charge", sheet)}>New charge</option>
              <option value="credit" disabled={!allowedTarget(token, "credit", sheet)}>New discount</option>
            </optgroup>
          </select>
          <span id={`value-${i}`} className="sr-only">{token.raw}</span>
          {!field && match && <button className="text-btn" onClick={(e) => {
            e.currentTarget.parentElement?.querySelector("select")?.focus({ preventScroll: true });
            patch(i, { field: match.field });
          }}><Check/> Use as {match.label}</button>}
        </div>}
        {token.negative && !skip && <p className="hint">Looks negative. Use only as a discount or correct the text.</p>}
        {add && <label className="field">Name for amount {i + 1}
          <input value={name} autoComplete="off" spellCheck={false} maxLength={80} onChange={(e) => patch(i, { name: e.target.value })}
            placeholder={field === "charge" ? "e.g. Glass protection" : "e.g. Additional discount"}/>
        </label>}
      </li>;
    })}
    </ol>
  </>;
}

function Selection({ sheet, order, replacing }: { sheet: Sheet; order: CapturedOrder; replacing: boolean }) {
  return <>
    {replacing && <p className="example-note">Applying this replaces your current check, including any amounts and the vehicle ID you typed. Cancel to keep them.</p>}
    <table className="order-preview" aria-label="Order choices">
      <thead><tr><th scope="col">Item</th><th scope="col">Quote</th><th scope="col">Order</th></tr></thead>
      <tbody>
        {sheet.lines.map((line, i) => {
          const mark = order.marks[i];
          const orderLine = mark && mark !== "same" ? mark : null;
          return <Fragment key={i}>
            <tr>
              <th scope="row">{line.name}</th><td>{line.cost}</td>
              <td className={orderLine && cents(orderLine.amount) !== cents(line.amount) ? "price-edit" : ""}>
                {mark === "same" ? line.cost :
                  orderLine ? (line.credit ? "−" : "") + money(orderLine.amount, true) : <em>Check later</em>}
              </td>
            </tr>
            {orderLine?.parts && <tr><td colSpan={3}>
              <OrderSubtotal parts={orderLine.parts} amount={orderLine.amount}/>
            </td></tr>}
          </Fragment>;
        })}
        {order.additions.map((line) => <tr key={line.id}>
          <th scope="row">{line.name}</th><td>Not listed</td>
          <td className="price-edit">{line.credit ? "−" : ""}{money(line.amount, true)}</td>
        </tr>)}
      </tbody>
      <tfoot><tr>
        <th scope="row">Total</th><td>{money(sheet.total, true)}</td>
        <td>{order.amount ? money(order.amount, true) : <em>Check later</em>}</td>
      </tr></tfoot>
    </table>
    <p className="hint">Check the paper for missed items and terms. Applying discards the order text and photo.</p>
  </>;
}

export default function OrderCapture({ sheet, replacing, apply, close }: {
  sheet: Sheet; replacing: boolean; apply: (order: CapturedOrder, reference: string, delivery?: DeliveryConcern) => void; close: () => void;
}) {
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const [stage, go] = useState<Stage>("text");
  const [numbers, setNumbers] = useState<PriceToken[]>([]);
  const [choices, update] = useState<Choice[]>([]);
  const [undo, remember] = useState<{ choices: Choice[]; count: number; suggested?: true }>();
  const batch = unchangedLines(numbers, sheet, choices);
  const [identity, choose] = useState<OrderIdChoice>("");
  const { ids, incomplete } = orderIdentifiers(stage !== "text" && sheet.reference ? source : "");
  const singleId = !incomplete && ids.length === 1;
  const [checked, confirm] = useState(false);
  const start = useRef<HTMLDivElement>(null);
  const { problem, result, remaining, count } = capturePreview(sheet, numbers, choices);
  const delivery = stage !== "text" && deliveryTerms(source);
  const proposal = stage === "matches" && !delivery && singleId && remaining === numbers.length &&
    !vinWarning(ids[0], sheet.vehicle) ? proposeOrder(sheet, source, numbers) : null;
  const dirty = source.length > 0;
  useEffect(() => {
    const modal = start.current?.closest("dialog");
    modal?.scrollTo(0, 0);
    modal?.focus({ preventScroll: true });
  }, [stage]);

  function find() {
    try {
      const next = orderAmounts(source);
      setNumbers(next);
      if (!choices.length) update(next.map(() => ({ field: "", name: "" })));
      go("matches");
    } catch (reason) {
      warn(reason instanceof Error ? reason.message : "Check the order text.");
    }
  }

  return <Modal title={titles[stage]} eyebrow="Temporary order check" wide busy={busy} dirty={dirty}
    onBack={stage === "text" ? undefined : () => go(stage === "review" ? "matches" : "text")}
    onClose={() => {
      if (!dirty || window.confirm("Discard the order text and these choices?")) close();
    }}>
    <div ref={start} hidden={stage !== "text"}>
      <div className="modal-body stack">
        <p className="capture-info"><ShieldCheck/>Check itemized prices without uploading your order. Your quote won’t change.</p>
        <DocumentEntry purpose="order" source={source} onReset={() => warn("")} busy={busy} setBusy={setBusy}
          onText={(value) => { setSource(value); choose(""); confirm(false); remember(undefined); update([]); setNumbers([]); }}>
          {({ disabled, prepare }) => <>
            <p className="hint">Look for a $ sign or two decimal places. The reader can miss lines. Verify the vehicle and contract terms yourself.</p>
            <button type="button" className="btn primary capture-find" disabled={disabled} onClick={() => {
              prepare(); find();
            }}><FileSearch/>Find amounts</button>
          </>}
        </DocumentEntry>
        {error && <Alert>{error}</Alert>}
      </div>
    </div>
    {stage === "matches" && <>
      <div className="modal-body stack">
        <OrderIdentity quoted={sheet.reference} ids={ids} incomplete={incomplete} choice={identity}/>
        {delivery && <DeliveryNotice {...delivery}/>}
        {proposal ? <div className="order-suggestions">
          <h3>Suggestions for all {numbers.length} amounts</h3>
          <p>Review them together, or match each line yourself below. Check the total before trade, down payment and interest.</p>
        </div> : <>
          <p>Choose a line for each amount. Use the total before trade, down payment and interest. Leave out loan figures and unrelated amounts.</p>
          <p className="hint">Suggestions use the printed labels. The menu shows quoted prices for reference. Check every match against the order.</p>
        </>}
        {(undo || batch.count > 1) && <div className="button-line">
          <button className={undo ? "text-btn" : "btn tinted"} onClick={() => {
            update(undo ? undo.choices : batch.choices);
            remember(undo ? undefined : { choices, count: batch.count });
          }}>{undo ? `Undo ${undo.count} matches` : `Match ${batch.count} unchanged amounts`}</button>
          <span className="hint">{undo?.suggested ? "Clear all suggestions and choose manually." : "Same label, sign and price only."}</span>
        </div>}
        <Matches sheet={sheet} numbers={numbers} choices={choices} update={(next) => { remember(undefined); update(next); }}/>
        {problem && <Alert>{problem}</Alert>}
      </div>
      <footer className="modal-actions capture-actions">
        {!proposal && <span role="status" className="hint">{remaining ? `${remaining} of ${numbers.length} to choose` : `${count} selected`}</span>}
        <button className="btn ghost" onClick={() => go("text")}><ArrowLeft/>Back to text</button>
        <button className="btn primary" disabled={!result && !proposal} onClick={() => {
          if (proposal) {
            remember({ choices, count: numbers.length, suggested: true });
            update(proposal.choices);
          }
          confirm(false);
          go("review");
        }}>
          {proposal ? "Review suggested matches" : "Review choices"} <ChevronRight/>
        </button>
      </footer>
    </>}
    {stage === "review" && result && <>
      <div className="modal-body stack">
        {undo?.suggested ? <div className="order-suggestions">
          <h3>Check these suggestions</h3>
          <p>Compare each line to the original. Use Back to matches to correct a choice.</p>
        </div> : <h3>{count} selected · {numbers.length - count} left out</h3>}
        <OrderIdentity quoted={sheet.reference} ids={ids} incomplete={incomplete} choice={identity}
          onChoose={(next) => { choose(next); confirm(false); }}/>
        {delivery && <DeliveryNotice {...delivery}/>}
        <Selection sheet={sheet} order={result} replacing={replacing}/>
        <details className="disclosure screen-only">
          <summary>Original order text <ChevronRight size={16}/></summary>
          <blockquote className="quote-text" dir="auto">{source}</blockquote>
        </details>
        <label className="check-field">
          <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)}/>
          <span><strong>I checked each selection against the order</strong>Use these choices for this visit only.</span>
        </label>
      </div>
      <footer className="modal-actions capture-actions">
        <button className="btn ghost" onClick={() => go("matches")}><ArrowLeft/>Back to matches</button>
        <button className="btn primary" disabled={!checked || (singleId && !identity)}
          onClick={() => apply(result, identity === "use" && singleId ? ids[0] : "", delivery ? delivery.kind : undefined)}>
          <Check/>{replacing ? "Replace order check" : "Apply to order check"}
        </button>
      </footer>
    </>}
  </Modal>;
}
