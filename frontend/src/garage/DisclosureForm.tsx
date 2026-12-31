import { type ReactNode, useLayoutEffect, useRef } from "react";
import { ArrowRight, CalendarRange, CarFront, FileText, Plus, ShieldCheck, X } from "lucide-react";

import type { ContractFields } from "./contract";
import { portable } from "./edition";
import { Alert, MoneyField } from "./ui";

type Editor = { fields: ContractFields; update: (patch: Partial<ContractFields>) => void };
type Props = Editor & {
  children: ReactNode; fixed: boolean; option: boolean; pending: boolean; error?: string; run: () => void;
};

function RateFields({ fields, update, option }: Editor & { option: boolean }) {
  return <>
    <label className="contract-toggle">
      <input type="checkbox" checked={fields.compare} disabled={option} onChange={(e) => update({ compare: e.target.checked })}/>
      Compare APR and term
    </label>
    {fields.compare && <div className="fields two">
      <label className="field">Expected APR (%)
        <input required inputMode="decimal" value={fields.expected_apr} maxLength={8} disabled={option}
          placeholder="Quoted" onChange={(e) => update({ expected_apr: e.target.value.replace(/%$/, "") })}/>
      </label>
      <label className="field">Expected term
        <input type="number" min="1" max="120" required disabled={option} inputMode="numeric" aria-label="Expected term (months)"
          placeholder="Months" value={fields.expected_months} onChange={(e) => update({ expected_months: e.target.value })}/>
      </label>
    </div>}
    {fields.compare && <>
      <div className="contract-label">
        <h3>Earlier payments <span className="hint">Optional</span></h3>
        <p className="hint">Have the earlier schedule? Use equal monthly payments with a different last payment if needed.
          Leave blank to estimate from the earlier APR and term.</p>
      </div>
      <div className="fields two">
        <MoneyField label="Earlier monthly payment" positive value={fields.expected_payment} placeholder="If written"
          onChange={(expected_payment) => update({ expected_payment })}/>
        <MoneyField label="Earlier final payment" positive value={fields.expected_final_payment} placeholder="If different"
          onChange={(expected_final_payment) => update({ expected_final_payment })}/>
      </div>
    </>}
  </>;
}

function ScheduleFields({ fields: { payments }, update }: Editor) {
  const counts = useRef<(HTMLInputElement | null)[]>([]);
  const focusAfterEdit = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = focusAfterEdit.current;
    focusAfterEdit.current = null;
    if (index !== null) counts.current[index]?.focus();
  }, [payments.length]);
  function change(index: number, patch: Partial<ContractFields["payments"][number]>) {
    update({ payments: payments.map((group, i) => i === index ? { ...group, ...patch } : group) });
  }
  function add() {
    focusAfterEdit.current = payments.length;
    update({ payments: [...payments, { count: "", amount: "" }] });
  }
  function remove(index: number) {
    const remaining = payments.filter((_, i) => i !== index);
    focusAfterEdit.current = Math.min(index, remaining.length - 1);
    update({ payments: remaining });
  }
  return <>
    <div className="contract-label">
      <h2><CalendarRange/>Monthly payment schedule</h2>
      <p className="hint">Enter consecutive groups in order. If the final payment differs, give it a separate row with a count of 1.</p>
    </div>
    <div className="contract-groups">
      {payments.map(({ count, amount }, i) => <div key={i} className="contract-group">
        <label className="field">Count
          <input type="number" min="1" max="120" inputMode="numeric" value={count} placeholder="60"
            ref={(input) => { counts.current[i] = input; }}
            aria-label={"Payment count " + (i + 1)} required onChange={(e) => change(i, { count: e.target.value })}/>
        </label>
        <span aria-hidden>×</span>
        <MoneyField label={"Payment amount " + (i + 1)} placeholder="Each" positive required
          value={amount} onChange={(amount) => change(i, { amount })}/>
        {payments.length > 1 && <button type="button" className="icon-btn" aria-label={"Remove payment group " + (i + 1)}
          onClick={() => remove(i)}><X size={18}/></button>}
      </div>)}
    </div>
    {payments.length < 12 && <button className="text-btn" type="button" onClick={add}><Plus/>Add payment group</button>}
  </>;
}

export function DisclosureForm({ children, fields, update, option, fixed, pending, error, run }: Props) {
  return <form className="contract-form screen-only" autoComplete="off" onSubmit={(event) => {
    event.preventDefault();
    run();
  }}>
    <fieldset disabled={pending} className="contract-grid">
      <section className="card stack">
        <div className="contract-label">
          <h2><CarFront/>Your side of the deal</h2>
          <p className="hint">Use the agreed price including tax and fees, before cash down, trade or loan costs. Enter 0 for any confirmed zero.</p>
        </div>
        {children}
        <div className="fields two">
          <MoneyField label="Out-the-door price" positive value={fields.price} required disabled={fixed}
            placeholder="Agreed price" onChange={(price) => update({ price })}/>
          <MoneyField label="Cash down" value={fields.down} required disabled={option}
            placeholder="Agreed incl. deposit" onChange={(down) => update({ down })}/>
        </div>
        <label className="contract-toggle">
          <input type="checkbox" checked={fields.changed_down} onChange={(e) => update({ changed_down: e.target.checked })}/>
          Cash down changed on the contract
        </label>
        {fields.changed_down && <>
          <MoneyField label="Cash down on contract" required value={fields.actual_down}
            placeholder="Total incl. deposit" onChange={(actual_down) => update({ actual_down })}/>
          <p className="hint">Keep the agreed amount above. Enter the full new cash down here, including any deposit once. Leave trade and fees separate.</p>
        </>}
        <label className="contract-toggle">
          <input type="checkbox" disabled={option} checked={fields.trade} onChange={(e) => update({ trade: e.target.checked })}/>
          Trade-in or outstanding payoff
        </label>
        {fields.trade && <div className="fields two">
          <MoneyField label="Trade allowance" required disabled={option} value={fields.trade_value}
            placeholder="Trade value" onChange={(trade_value) => update({ trade_value })}/>
          <MoneyField label="Trade payoff" required disabled={option} value={fields.trade_payoff}
            placeholder="Old balance" onChange={(trade_payoff) => update({ trade_payoff })}/>
        </div>}
        <label className="contract-toggle">
          <input type="checkbox" checked={fields.adjustments} onChange={(e) => update({ adjustments: e.target.checked })}/>
          Other costs and credits
        </label>
        {fields.adjustments && <>
          <p className="hint">Only include agreed additions or reductions outside the starting price. Exclude interest, prepaid finance charges and products you haven’t accepted.</p>
          <div className="fields two">
            <MoneyField label="Additional costs" required value={fields.additions}
              placeholder="Financed extras" onChange={(additions) => update({ additions })}/>
            <MoneyField label="Additional credits" required value={fields.credits}
              placeholder="New credits" onChange={(credits) => update({ credits })}/>
          </div>
        </>}
        <RateFields fields={fields} update={update} option={option}/>
        <p className="contract-privacy hint"><ShieldCheck/>{portable
          ? "Figures stay on this page. This check isn’t included in your backup."
          : "Only amounts, payment counts and rates go to OutTheDoor when you check. Contract details aren’t saved."}</p>
      </section>
      <section className="card stack">
        <div className="contract-label">
          <h2><FileText/>On the contract</h2>
          <p className="hint">Copy these boxes from your Truth in Lending disclosure. Use total of payments, which excludes your down payment.</p>
        </div>
        <div className="fields two">
          <MoneyField label="Amount financed" required positive value={fields.amount_financed}
            placeholder="Credit provided" onChange={(amount_financed) => update({ amount_financed })}/>
          <MoneyField label="Finance charge" required value={fields.finance_charge}
            placeholder="Cost of credit" onChange={(finance_charge) => update({ finance_charge })}/>
        </div>
        <div className="fields two">
          <MoneyField label="Total of payments" required positive value={fields.total_of_payments}
            placeholder="Total due" onChange={(total_of_payments) => update({ total_of_payments })}/>
          <label className="field">Contract APR (%)
            <input required={fields.compare} inputMode="decimal" value={fields.actual_apr} maxLength={8}
              aria-describedby="disclosed-rate-tip" placeholder={fields.compare ? "Disclosed" : "Optional"}
              onChange={(e) => update({ actual_apr: e.target.value.replace(/%$/, "") })}/>
          </label>
        </div>
        <p className="hint" id="disclosed-rate-tip">{!fields.compare && "Optional. "}Use the APR on the disclosure to check equal monthly payments against an estimate.</p>
        <ScheduleFields fields={fields} update={update}/>
        {error && <Alert>{error}</Alert>}
        <button className="btn primary" type="submit" disabled={pending}>
          {pending ? "Checking figures…" : <>Check these figures <ArrowRight/></>}
        </button>
      </section>
    </fieldset>
    <p className="contract-foot hint">For fixed monthly installment contracts with up to 120 payments. Ask the lender about irregular dates, deferred payments, prepaid charges or taxes affected by a trade.</p>
  </form>;
}
