import { Activity, lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { ArrowDown, ArrowLeft, ArrowUp, BadgeCheck, CircleAlert, ClipboardCheck, FileSearch, Printer, ShieldCheck } from "lucide-react";

import { quoteBasis } from "./continuity";
import { CopyButton, dateText, money, MoneyField, Pending } from "./ui";
import { orderReference, prepareSheet, sheetText, type Sheet } from "./visit";
import { auditOrder, type Addition, type Audit, type Mark } from "./order";
import { useVisits } from "./VisitMemory";
import { emptyOrder, orderStarted, sessionFor, updateVisits, type OrderInputs } from "./visitSession";
import { OrderBreakdown, OrderLines } from "./OrderReview";
import { useGarage } from "./workspace";
import { differingPositions, referenceKey, vinWarning } from "./vehicleReference";
import "./visit.css";

const OrderCapture = lazy(() => import("./OrderCapture"));
const LoanContract = lazy(() => import("./LoanContract"));

function jumpTo(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

function ReferenceMismatch({ quoted, supplied }: { quoted: string; supplied: string }) {
  const changed = differingPositions(quoted, supplied);
  const position = changed.length === 1 ? "Position " + changed[0] + " differs."
    : changed.length > 1 ? "Positions " + changed.join(", ") + " differ."
    : "Check the length. Compare VIN to VIN or stock number to stock number.";
  function marked(value: string) {
    return Array.from(referenceKey(value), (character, i) =>
      changed.includes(i + 1) ? <mark key={i}>{character}</mark> : character);
  }
  return <div className="id-check" role="group" aria-label="Vehicle ID comparison">
    <strong>Vehicle ID differs. Confirm the exact car.</strong>
    <dl>
      <div><dt>Quote</dt><dd>{marked(quoted)}</dd></div>
      <div><dt>Order</dt><dd>{marked(supplied)}</dd></div>
    </dl>
    <p>{position}</p>
  </div>;
}

function OrderCheck({ sheet, audit, amount, setAmount, started, id, setId, read, clear }: {
  sheet: Sheet; audit: Audit; amount: string; setAmount: (value: string) => void; started: boolean;
  id: string; setId: (id: string) => void; read: () => void; clear?: () => void;
}) {
  const delta = audit.totalChange;
  const reference = orderReference(sheet.reference, id);
  const warning = vinWarning(id, sheet.vehicle);
  return <section className="order-check card stack screen-only">
    <h2 id="order-total" tabIndex={-1}><ClipboardCheck size={22}/>Check the buyer’s order</h2>
    <p>Use the total with taxes and fees, before down payment, trade-in or interest.</p>
    <div className="button-line">
      <button className="btn tinted" onClick={read}><FileSearch/>Read an order</button>
      <span className="hint">Photo, PDF or text · On this device</span>
    </div>
    <MoneyField label="Buyer’s order total" positive value={amount} onChange={setAmount} placeholder={money(sheet.total, true)}/>
    <div role="status">
      {amount && (delta === null ?
        <p className="visit-notice caution">Enter a positive amount with up to two decimal places.</p>
        : delta === 0 ? (audit.changes.length || audit.remainder ? null :
          <p className="visit-notice"><BadgeCheck/>Totals match. {audit.incomplete ? "Still check each line." : "The entered lines match."}</p>)
          : <p className="visit-notice caution"><CircleAlert/>
              {money(Math.abs(delta) / 100, true)} {delta > 0 ? "above" : "below"} the quote. Ask what changed.
            </p>)}
    </div>
    {sheet.reference ? <>
      <label className="field">VIN or stock number on order
        <input value={id} onChange={(event) => setId(event.target.value)} autoComplete="off" spellCheck={false}
          maxLength={60} placeholder={sheet.reference}/>
      </label>
      <div role="status">
        {reference === "same" ? <p className="visit-notice"><BadgeCheck/>Vehicle ID matches.</p>
          : reference === "different" && <ReferenceMismatch quoted={sheet.reference} supplied={id}/>}
        {warning && <p className="visit-notice caution"><CircleAlert/>{warning}</p>}
      </div>
    </> : <p className="visit-notice caution"><CircleAlert/>No vehicle ID on file. Confirm the VIN on the car and the order.</p>}
    {(started || reference === "different" || !!delta) && <OrderBreakdown sheet={sheet} audit={audit}
      mismatch={reference === "different"}/>}
    <button className="text-btn visit-jump" onClick={() => jumpTo("order-lines")}><ArrowUp/>Review quote items</button>
    <p className="hint">Order entries stay in this tab until you clear them or reload. The quote copy and printout omit them. Open issues carry into the private contract check.</p>
    {clear && <button type="button" className="text-btn" onClick={() => {
      if (window.confirm("Clear these order entries? Your saved quote will stay in the garage.")) clear();
    }}>Clear order check</button>}
  </section>;
}

function useOrder(sheet: Sheet | null, offer: string | undefined, basis: string | undefined) {
  const { plan } = useGarage();
  const [visits, update] = useVisits();
  const saved = sessionFor(visits, plan.id, offer);
  const inputs = saved?.basis === basis && saved ? saved.inputs : emptyOrder(sheet);
  function change(patch: Partial<OrderInputs>) {
    if (!sheet || !offer || !basis) return;
    update((previous) => {
      const current = sessionFor(previous, plan.id, offer);
      const base = current?.basis === basis ? current.inputs : emptyOrder(sheet);
      return updateVisits(previous, { plan: plan.id, offer, basis, inputs: { ...base, ...patch } });
    });
  }
  return {
    ...inputs, stale: !!saved && saved.basis !== basis,
    setAmount: (amount: string) => change({ amount }), setId: (id: string) => change({ id }),
    setMarks: (marks: Mark[]) => change({ marks }), setAdditions: (additions: Addition[]) => change({ additions }),
    reset: () => change(emptyOrder(sheet)),
  };
}

function Visit({ sheet, openContract, order }: {
  sheet: Sheet; openContract: () => void; order: ReturnType<typeof useOrder>;
}) {
  const { marks, setMarks, additions, setAdditions, amount, setAmount, id, setId } = order;
  const [reading, read] = useState(false);
  const started = marks.some(Boolean) || additions.length > 0;
  const audit = auditOrder(sheet, marks, additions, amount);
  const { link } = useGarage();
  return <div className="visit-page">
    <div className="page-heading">
      <div>
        <Link className="crumb screen-only" to={link("/")}><ArrowLeft/>Back to offers</Link>
        <h1>Dealer visit</h1>
      </div>
      <div className="button-line screen-only">
        <CopyButton label="Copy quote" value={sheetText(sheet)} className="btn ghost" />
        <button className="btn primary" onClick={() => window.print()}><Printer/>Print sheet</button>
      </div>
    </div>
    <div className="visit-grid">
      <section className="card visit-quote">
        <div className="visit-banner">
          <div>
            <p className="kicker">{sheet.sample && "Sample · "}Checked {dateText(sheet.asOf)}</p>
            <h2>{sheet.dealer}</h2>
            <p>{[sheet.vehicle, sheet.color].filter(Boolean).join(" · ")}</p>
            {sheet.reference && <p className="visit-id">VIN or stock · {sheet.reference}</p>}
          </div>
          <div>
            <p className="kicker">Written cash total</p>
            <strong>{money(sheet.total, true)}</strong>
            <button className="text-btn visit-jump screen-only" onClick={() => jumpTo("order-total")}>
              Check order total <ArrowDown/>
            </button>
          </div>
        </div>
        <OrderLines sheet={sheet} marks={marks} additions={additions} checked={audit.checked}
          setMarks={setMarks} setAdditions={setAdditions}/>
      </section>
      <OrderCheck sheet={sheet} amount={amount} setAmount={setAmount} audit={audit}
        id={id} setId={setId} read={() => read(true)} started={started}
        clear={orderStarted(order) ? order.reset : undefined}/>
    </div>
    {reading && <Suspense fallback={<Pending>Opening the order reader…</Pending>}>
      <OrderCapture sheet={sheet} replacing={!!(started || id || amount)}
        close={() => read(false)} apply={(next) => {
          setMarks(next.marks);
          setAdditions(next.additions);
          setAmount(next.amount);
          setId("");
          read(false);
          requestAnimationFrame(() => jumpTo("order-total"));
        }}/>
    </Suspense>}
    <section className="card visit-reminders">
      <h2>Before you sign</h2>
      <ol>
        <li>Match the VIN, trim, equipment and mileage on the car to the order.</li>
        <li>Check for added products and changed fees. Get every new condition in writing.</li>
        <li>Review trade value, payoff, APR and total payments separately. Keep a copy of every signed page.</li>
      </ol>
      <button className="text-btn screen-only" onClick={openContract}>
        <ClipboardCheck/>Check a loan contract
      </button>
    </section>
    <p className="visit-private screen-only hint"><ShieldCheck size={17}/>The copy and printout omit your budget, other offers, notes and original message.</p>
  </div>;
}

export default function DealerVisit() {
  const { plan, entries, report, sample, link } = useGarage();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const contract = params.get("step") === "loan";
  const [loanOpened, setLoanOpened] = useState(contract);
  const returning = useRef(false);
  useEffect(() => {
    const restore = returning.current && !contract;
    returning.current = contract;
    if (!restore) return;
    const id = requestAnimationFrame(() => jumpTo("order-total"));
    return () => cancelAnimationFrame(id);
  }, [contract]);
  function openContract() {
    const next = new URLSearchParams(params);
    next.set("step", "loan");
    setLoanOpened(true);
    setParams(next, { state: { fromVisit: true } });
  }
  function back() {
    if (location.state?.fromVisit) void navigate(-1);
    else {
      const next = new URLSearchParams(params);
      next.delete("step");
      setParams(next, { replace: true });
    }
  }
  const entry = plan.id === params.get("plan") ? entries.find((e) => e.offer.id === params.get("offer")) : null;
  const sheet = entry ? prepareSheet(entry, report.as_of, sample) : null;
  const basis = quoteBasis(entry ?? undefined);
  const [original, accept] = useState(basis);
  const order = useOrder(sheet, entry?.offer.id, basis);
  const unavailable = <section className="card empty-offers">
    <h1>No current visit sheet</h1>
    <p>Choose a current, reviewed cash quote in this browser. Expired and incomplete offers need a fresh review.</p>
    <Link className="btn primary" to={link("/")}>Back to offers</Link>
  </section>;
  // Keep transient order marks mounted through both browser and in-app
  // navigation. Never put figures, entered IDs or contract details in history.
  return <>
    {(loanOpened || contract) && <Activity mode={contract ? "visible" : "hidden"}>
      <LoanContract visitId={entry?.offer.id ?? "unavailable"} onBack={back}/>
    </Activity>}
    <div hidden={contract}>
      {!sheet ? unavailable : order.stale || original !== basis ? <section className="card empty-offers">
        <h1>This quote changed</h1>
        <p>Check the updated quote before comparing your order. Earlier checks don’t apply to this version.</p>
        <p>{sheet.dealer} · {sheet.vehicle} · {money(sheet.total, true)}</p>
        <div className="button-line">
          <button className="btn primary" onClick={() => { order.reset(); setLoanOpened(false); accept(basis); }}>Start a new visit</button>
          <Link className="btn ghost" to={link("/")}>Back to offers</Link>
        </div>
      </section> : <Visit sheet={sheet} order={order} openContract={openContract}/>}
    </div>
  </>;
}
