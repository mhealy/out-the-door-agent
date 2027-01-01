import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ArrowRight, CarFront, ChevronDown, Inbox, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { blankPlan, exampleId, type Listing, type Plan } from "../garage/model";
import type { Report } from "../garage/api";
import { Alert, Pending } from "../garage/ui";
import { beginShopping, needsDealerText } from "./workflow";
import { practicePurchase } from "./practice";
import { useMailTask } from "./tasks";
import type { Save } from "./connector";
import { Board } from "./Board";
import "./shopping.css";

type Props = {
  addText: (plan: Plan, listing: Listing) => void;
  reviewPrice: (id: string) => void;
  plans: Plan[]; selected?: Plan; focus: string | null; openGarage: () => void;
  storageReady: boolean; loading: boolean; save: Save; report?: Report; affected: string[]; retryCompare?: () => void;
};

export function inboxPath(plan: Plan, focus?: string | null) {
  return "/inbox?plan=" + plan.id + (focus ? "&offer=" + encodeURIComponent(focus) : "");
}

export default function ShoppingInbox(props: Props) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const selected = params.has("new") ? undefined : props.selected;
  if (props.loading) return <Pending>Opening your shopping inbox…</Pending>;
  const requested = params.get("plan");
  if (requested && requested !== exampleId && !params.has("new") && !selected && props.storageReady) {
    return <section className="mail-page">
      <div className="mail-card mail-recovery stack">
        <div className="mail-symbol"><Inbox size={25}/></div>
        <h1>This inbox isn’t on this device</h1>
        <p>A link opens a purchase saved in the same browser profile at the same site address.
          Check the original device before starting over. Keep its site data.</p>
        <p>If you have a JSON backup, open My garage and choose <b>Import backup</b>.
          A connected backup restores message history only. A saved HTML brief opens separately in a browser.</p>
        <div className="button-line">
          <button className="btn primary" onClick={props.openGarage}>Open My garage <ArrowRight/></button>
          <button className="btn ghost" onClick={() => void navigate("/inbox?new=1", { replace: true })}>Start a separate inbox</button>
        </div>
      </div>
    </section>;
  }
  const picker = props.plans.length > 0 && <label className="mail-picker">
    <CarFront size={18}/>
    <select aria-label="Inbox purchase" value={selected?.id || ""} onChange={(e) => {
      const choice = props.plans.find((p) => p.id === e.target.value);
      void navigate(choice ? inboxPath(choice) : "/inbox?new=1");
    }}>
      {props.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      <option value="">New purchase</option>
    </select>
    <ChevronDown size={16}/>
  </label>;

  if (selected?.shopping) {
    return <Board key={selected.id} plan={selected} picker={picker} save={props.save} focus={props.focus}
      addText={(item) => props.addText(selected, item)} affected={props.affected} retryCompare={props.retryCompare}
      reviewPrice={props.reviewPrice} report={props.report} visit={(id) => void navigate(inboxPath(selected, id), { replace: true, preventScrollReset: true })}/>;
  }
  return <section className="mail-page">
    <div className="mail-heading">
      <h1>Shopping inbox</h1>
      {picker || <button className="text-btn" onClick={props.openGarage}>Restore a backup</button>}
    </div>
    <Setup key={selected?.id ?? "new"} plan={selected} disabled={!props.storageReady} start={async (plan, practice) => {
      const saved = await props.save(plan);
      void navigate(inboxPath(saved, practice ? null : props.focus), { replace: true });
    }}/>
  </section>;
}

function Setup({ plan, disabled, start }: {
  plan?: Plan; disabled: boolean; start: (plan: Plan, practice: boolean) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [zip, setZip] = useState(() => plan?.location.match(/\b\d{5}\b/)?.[0] ?? "");
  const { busy, error, run } = useMailTask();
  const missing = plan?.listings.filter(needsDealerText) ?? [];

  if (plan?.outreach === "stopped") return <section className="mail-card stack">
    <h2>Outreach ended</h2>
    <p>This copy can’t start another inbox. Check the original purchase for mail or submission records.
      You can still review prices in My garage.</p>
  </section>;
  return <div className="mail-setup">
    <form className="mail-card mail-start stack" onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        const purchase = plan ?? { ...blankPlan(), name: name.trim(), location: zip };
        await start(beginShopping(purchase, { mode: "manual", address: address.trim(), zip }), false);
      });
    }}>
      <div className="mail-symbol"><Inbox size={25}/></div>
      <h2>{plan ? "Start with " + plan.name : "Bring your dealer replies together"}</h2>
      {plan?.outreach === "paused" && <p className="mail-warning">Outreach will stay paused until you resume it.</p>}
      {plan?.contactLimits && <p>Earlier contact restrictions stay in place. You can still add a dealer for review.</p>}
      <p>Get a draft for each car, see what’s missing from a quote and compare the cash prices you’ve checked.</p>
      {missing.length > 0 && <p className="mail-warning">
        Your figures stay saved. Once you start an inbox, prices need dealer text to enter the comparison.
        {" "}Add it for {missing[0].dealer}{missing.length > 1 && " and " + (missing.length - 1) + " more"} when you’re ready.
      </p>}
      <fieldset disabled={disabled || busy} className="stack">
        {!plan && <label className="field">Purchase name
          <input value={name} placeholder="My next car" required maxLength={120} onChange={(e) => setName(e.target.value)}/>
        </label>}
        <div className="mail-address">
          <label className="field">Shopping email
            <input value={address} type="email" autoComplete="off" placeholder="car@yourmail.com"
              required maxLength={254} onChange={(e) => setAddress(e.target.value)}/>
          </label>
          <label className="field">Registration ZIP
            <input inputMode="numeric" value={zip} autoComplete="off" placeholder="85004"
              required maxLength={5} pattern="[0-9]{5}" onChange={(e) => setZip(e.target.value)}/>
          </label>
        </div>
        <p className="hint">Use an address you own. If you plan to connect a dedicated mailbox later, enter that mailbox’s address now.
          You can start with pasted replies or saved emails.</p>
        <p className="hint">This device checks the ZIP against dealer tax statements. A price check can share
          a matching state abbreviation with the app server.</p>
        {error && <Alert>{error}</Alert>}
        <button className="btn primary" type="submit">Start shopping inbox <ArrowRight/></button>
      </fieldset>
      <div className="mail-privacy"><ShieldCheck size={18}/>This step saves a purchase in this browser. No mailbox access or sending.</div>
    </form>
    <section className="mail-card mail-practice">
      <div>
        <span className="mail-eyebrow"><Sparkles size={15}/>Interactive practice</span>
        <h2>Three dealers.<br/>Which price holds up?</h2>
        <p>Shop for a CX-5 in Phoenix. Ask for written prices and see what a second question can change.</p>
      </div>
      <div className="mail-sample" aria-hidden="true">
        <div className="mail-sample-route"><Mail size={17}/><i/><i/><i/><CarFront size={19}/></div>
        {["Hawthorn Mazda", "Lakeview Motors", "Eastline Auto"].map((title, i) => <div key={title} className="mail-sample-row">
          <span>{title.split(" ").map((w) => w[0]).join("")}</span><strong>{title}</strong>
          <small>{["HW402", "LV761", "EA119"][i]}</small>
        </div>)}
      </div>
      <div>
        <button className="btn" disabled={disabled || busy} onClick={() => void run(() => start(practicePurchase(), true))}>
          Try a shopping week <ArrowRight/>
        </button>
        <p className="mail-fine">Fictional dealers in a separate purchase. No email sent.</p>
      </div>
    </section>
  </div>;
}
