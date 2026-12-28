import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ListFilter, Plus, Search as Magnifier, TextCursorInput, X } from "lucide-react";
import { Alert, Modal, MoneyField } from "../garage/ui";
import { sourceOptions, type Filters, type Search } from "./api";
import {
  bodies, colors, conditionName, emptyChoice, featurePriority, features, initialSearch, searchSummary, setPriority,
  referenceLabel, sourceName, toDraft, toSearch, type ChoiceFields, type FilterDraft, type Priority,
} from "./filters";
import { missingBasis, missingMiles, models, parseSentence, type MilesMeaning } from "./sentence";

export function PriceBasis({ value, choose, disabled }: {
  value: Filters["price_basis"]; choose: (value: Filters["price_basis"]) => void; disabled?: boolean;
}) {
  return <div className="segment find-basis" role="group" aria-label="Price basis">
    {(["ad", "otd"] as const).map((item) => <button type="button" key={item} disabled={disabled}
      aria-pressed={item === value} onClick={() => choose(item)}>{item === "ad" ? "Ad price" : "Out the door"}</button>)}
  </div>;
}

function VehicleFields({ value, index, update, remove }: {
  value: ChoiceFields; index: number; update: (patch: Partial<ChoiceFields>) => void; remove: () => void;
}) {
  const make = Object.keys(models).find((name) => name.toLowerCase() === value.make.toLowerCase());
  const modelList = "find-model-" + index;
  return <fieldset className="choice-fields">
    <legend className="sr-only">Vehicle choice {index + 1}</legend>
    <div className="split">
      <strong>{index ? "Or vehicle " + (index + 1) : "Vehicle"}</strong>
      <button type="button" className="text-btn" onClick={remove} aria-label={"Remove vehicle " + (index + 1)}>
        <X/>Remove
      </button>
    </div>
    <div className="find-fields">
      <label className="field">Make<input value={value.make} maxLength={60} placeholder="Any" list="find-makes"
        onChange={(e) => update({ make: e.target.value })}/></label>
      <label className="field">Model<input value={value.model} maxLength={60} placeholder="Any" list={modelList}
        onChange={(e) => update({ model: e.target.value })}/></label>
      <datalist id={modelList}>{make && models[make].map((m) => <option key={m} value={m}/>)}</datalist>
      <label className="field">Trim<input value={value.trim} maxLength={60} placeholder="Any"
        onChange={(e) => update({ trim: e.target.value })}/></label>
    </div>
    <div className="find-fields two">
      <label className="field">Year from<input value={value.min_year} maxLength={4} placeholder="Any" inputMode="numeric"
        onChange={(e) => update({ min_year: e.target.value })}/></label>
      <label className="field">Through year<input value={value.max_year} maxLength={4} placeholder="Any" inputMode="numeric"
        onChange={(e) => update({ max_year: e.target.value })}/></label>
    </div>
  </fieldset>;
}

export type Edit = { search: Search; describe?: boolean };
type Answers = { basis?: Filters["price_basis"]; miles?: MilesMeaning };
type Props = { initial: Edit; close: () => void; run: (search: Search, approved: boolean) => void };

export default function FilterDialog({ initial, close, run }: Props) {
  const [draft, set] = useState(() => toDraft(initial.search));
  const [typing, setTyping] = useState(!!initial.describe);
  const [words, write] = useState("");
  const [answers, clarify] = useState<Answers>({});
  const [message, warn] = useState("");
  const [preview, showPreview] = useState(false);
  const [share, consent] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const sample = draft.source === "sample";
  const external = draft.source === "autodev";
  // Opening a saved search checks local configuration only. Never reuse a
  // previous consent or assume a provider still has the same monthly balance.
  const sources = useQuery({ ...sourceOptions, enabled: !sample, refetchOnMount: "always" });
  const budget = sources.data?.autodev_budget;
  const checking = !sample && sources.isFetching;
  const disconnected = !sample && sources.data && !sources.data[external ? "autodev" : "dealer"];
  const other = external ? "dealer" : "autodev";
  const blocked = sample ? "" : checking ? "Checking inventory settings…" :
    sources.error || !sources.data ? "Couldn’t check inventory settings. Try again." :
    disconnected ? sourceName[draft.source] + " is off on this server. Your saved filters are unchanged." :
    !external ? "" : !budget ? "Couldn’t check the remaining requests. Try again." :
    !budget.remaining ? "This server has reached its monthly search limit." :
    draft.pages > budget.remaining ? "Reduce the pages to fit the remaining requests." : "";
  const priorities = [...draft.required, ...draft.preferred, ...draft.avoided];
  const empty = !draft.choices.length;
  function error(reason: unknown) {
    warn(reason instanceof Error ? reason.message : "Review the filters and try again.");
    requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: "nearest" }));
  }
  function update(changes: Partial<FilterDraft>) {
    set({ ...draft, ...changes });
    consent(false);
    showPreview(false);
    warn("");
  }
  function rewrite(text: string) {
    clarify({});
    write(text);
    warn("");
  }
  function describe(answer?: Answers) {
    const next = { ...answers, ...answer };
    clarify(next);
    try {
      update(parseSentence(words, draft, next.basis, next.miles));
      setTyping(false);
      showPreview(true);
      requestAnimationFrame(() => feedback.current?.closest("dialog")?.scrollTo(0, 0));
    } catch (reason) { error(reason); }
  }
  function submit() {
    if (blocked) return;
    try {
      const query = toSearch(draft);
      if (sample && query.filters.zip_code !== "77002") throw new Error("Practice distances use 77002 in Houston. Choose a connected source for other ZIP codes.");
      if (external && !share) throw new Error("Review what goes to Auto.dev and confirm this search.");
      run(query, external && share);
    } catch (reason) { error(reason); }
  }
  const problem = <div ref={feedback}>{message && <Alert>{message}</Alert>}</div>;
  const shareText = (["make", "model"] as const).flatMap((key) => {
    const value = draft.choices[0]?.[key].trim();
    return value && draft.choices.every((c) => c[key].trim() === value) ? [value] : [];
  });
  return <Modal title={typing ? "Describe a car" : "Search filters"} eyebrow={sourceName[draft.source]}
    onClose={close} wide onBack={typing ? () => { setTyping(false); warn(""); } : close}>
    <form className="find-form" noValidate onSubmit={(e) => { e.preventDefault(); if (typing) describe(); else submit(); }}>
      {typing ? <div className="modal-body stack">
        <label className="field">Describe what you want
          <textarea autoFocus value={words} maxLength={500} rows={4} placeholder="New SUV under $31k out the door, must have heated seats, prefer AWD"
            onChange={(e) => rewrite(e.target.value)}/>
        </label>
        <p className="hint">Quick fill works on this device with common phrases. It replaces your vehicle and filters, keeping the ZIP and radius unless you give new ones. Review every choice before searching.</p>
        <div className="find-phrases">
          <strong>Try a phrase</strong>
          {(sample ? [
            "New 2026 Alder Cove Touring under $31k out the door, must have heated seats",
            "Used Briar Coast Sport, up to $27k advertised, prefer AWD",
            "SUV, must have hybrid, no sunroof",
          ] : [
            "New Hyundai Tucson Hybrid Limited, under $39k out the door",
            "Used 2022–2025 Toyota RAV4 Hybrid or 2023+ Honda CR-V, under 40k miles, up to $29.5k advertised",
            "SUV, must have a third row, prefer all-wheel drive",
          ]).map((text) => <button type="button" className="find-phrase" key={text} onClick={() => rewrite(text)}>
            {text}<ArrowRight size={17}/>
          </button>)}
        </div>
        {problem}
        {message === missingBasis && <div className="button-line">
          <button type="button" className="btn ghost" onClick={() => describe({ basis: "ad" })}>Use ad price</button>
          <button type="button" className="btn ghost" onClick={() => describe({ basis: "otd" })}>Use out-the-door total</button>
        </div>}
        {message === missingMiles && <div className="button-line">
          <button type="button" className="btn ghost" onClick={() => describe({ miles: "radius" })}>Use radius</button>
          <button type="button" className="btn ghost" onClick={() => describe({ miles: "odometer" })}>Use odometer</button>
        </div>}
      </div> : <div className="modal-body stack">
        {blocked && !checking && <div className="find-caution" role="status">
          <strong>{blocked}</strong>
          <div className="button-line">
            <button type="button" className="text-btn" onClick={() => { consent(false); void sources.refetch(); }}>Check again</button>
            {sources.data?.[other] && <button type="button" className="text-btn"
              onClick={() => update({ source: other, pages: 1 })}>Use {other === "dealer" ? "dealer feed" : "Auto.dev"}</button>}
          </div>
        </div>}
        <div className="split">
          <button type="button" className="text-btn" onClick={() => { setTyping(true); clarify({}); consent(false); warn(""); }}>
            <TextCursorInput/>Describe a car
          </button>
          <button type="button" className="text-btn" onClick={() => update({
            ...toDraft(initialSearch(draft.source, false)), zip_code: sample ? "77002" : draft.zip_code,
          })}>Reset filters</button>
        </div>
        {preview && <div className="find-note" role="status">
          <strong>Review the filled filters</strong>
          <p>{(() => { try { return searchSummary(toSearch(draft).filters); } catch { return "Fill in your ZIP and check each field."; } })()}</p>
        </div>}
        <section className="find-section">
          <h3>Where to look</h3>
          <div className="find-fields">
            <label className="field">ZIP code<input inputMode="numeric" value={draft.zip_code} maxLength={5}
              placeholder="ZIP" onChange={(e) => update({ zip_code: e.target.value })}/></label>
            <label className="field">Radius rule<select value={draft.under_radius ? "under" : "within"}
              onChange={(e) => update({ under_radius: e.target.value === "under" })}>
              <option value="within">Within</option><option value="under">Under</option>
            </select></label>
            <label className="field">Radius (mi)<input inputMode="numeric" value={draft.radius} maxLength={3}
              onChange={(e) => update({ radius: e.target.value })}/></label>
          </div>
          <p className="hint">{sample ? "The practice market uses fictional distances from Houston, TX 77002." :
            "Straight-line estimates from a ZIP area. Driving times and actual routes vary."}</p>
        </section>
        <section className="find-section">
          <h3>What to drive</h3>
          <div className="find-fields two">
            <label className="field">Condition<select value={draft.condition} onChange={(e) => update({ condition: e.target.value as Filters["condition"] })}>
              {Object.entries(conditionName).map(([key, name]) => <option key={key} value={key}>{key === "used" ? "Used, including certified" : name}</option>)}
            </select></label>
            <label className="field">Body style<select value={draft.body} onChange={(e) => update({ body: e.target.value })}>
              <option value="">Any style</option>{bodies.map((body) => <option key={body}>{body}</option>)}
            </select></label>
          </div>
          <datalist id="find-makes">{Object.keys(models).map((make) => <option key={make} value={make}/>)}</datalist>
          {draft.choices.map((c, i) => <VehicleFields key={i} index={i} value={c}
            update={(values) => update({ choices: draft.choices.map((item, n) => n !== i ? item : { ...item, ...values }) })}
            remove={() => update({ choices: draft.choices.filter((_, n) => n !== i) })} />)}
          {draft.choices.length < 3 && <button type="button" className="text-btn"
            onClick={() => update({ choices: [...draft.choices, emptyChoice] })}>
            <Plus/>{empty ? "Choose year, make, model or trim" : "Add alternative"}
          </button>}
          <p className="hint">{empty ? "Leave this open to browse models in your results." :
            "Enter any make and model. Each alternative keeps its own years and trim."}</p>
          <div className="find-fields two">
            <label className="field">Max odometer (mi)<input inputMode="numeric" value={draft.max_mileage} maxLength={7}
              onChange={(e) => update({ max_mileage: e.target.value })} placeholder="Any mileage"/></label>
            <label className="field">VIN or stock number<input value={draft.reference} maxLength={40} spellCheck={false}
              onChange={(e) => update({ reference: e.target.value, ...(!e.target.value && { reference_kind: "auto" }) })} placeholder="Exact code"/></label>
          </div>
          {draft.reference && <>
            <label className="field">Check against<select value={draft.reference_kind}
              onChange={(e) => update({ reference_kind: e.target.value as Filters["reference_kind"] })}>
              <option value="auto">Auto · {referenceLabel({ ...draft, reference_kind: "auto" })}</option>
              <option value="vin">VIN</option>
              <option value="stock">Stock number</option>
            </select></label>
            <p className="hint">Checks the full code on the returned ads. Different sellers may reuse stock numbers.</p>
          </>}
        </section>
        <section className="find-section">
          <h3>Which price counts?</h3>
          <PriceBasis value={draft.price_basis} choose={(price_basis) => update({ price_basis })}/>
          <div className="find-fields two">
            <label className="field">Limit rule<select value={draft.under_price ? "under" : "inclusive"}
              onChange={(e) => update({ under_price: e.target.value === "under" })}>
              <option value="inclusive">Up to</option><option value="under">Under</option>
            </select></label>
            <MoneyField label="Price limit" placeholder="No limit" positive value={draft.price_limit}
              onChange={(amount) => update({ price_limit: amount ?? "" })}/>
          </div>
          <p className="hint">{draft.price_basis === "otd" ?
            "Only a written total can prove this limit. A listing still needs a quote, even below your budget." :
            "An ad can leave out taxes and fees. Prices with conditions still need confirmation."}</p>
        </section>
        <section className="find-section">
          <h3>Equipment & colors</h3>
          {priorities.map((feature) => <label key={feature} className="find-priority field">
            {feature}<select aria-label={feature + " priority"} value={featurePriority(draft, feature)}
              onChange={(e) => update(setPriority(draft, feature, e.target.value as Priority))}>
              <option value="required">Required</option><option value="preferred">Preferred</option>
              <option value="avoided">Avoid</option><option value="none">Remove</option>
            </select>
          </label>)}
          <label className="field">Add equipment<select value="" onChange={(e) => update(setPriority(draft, e.target.value, "required"))}>
            <option value="" disabled>Choose a feature</option>
            {features.filter((f) => !priorities.includes(f)).map((feature) => <option key={feature}>{feature}</option>)}
          </select></label>
          <p className="hint">Preferences move confirmed features up the list. Unverified requirements stay separate.</p>
          <div className="find-fields two">
            <datalist id="find-color">{colors.map((name) => <option key={name} value={name}/>)}</datalist>
            <label className="field">Required exterior<input list="find-color" maxLength={60} placeholder="Any color"
              value={draft.exterior} onChange={(e) => update({ exterior: e.target.value })}/></label>
            <label className="field">Interior to avoid<input list="find-color" maxLength={60} placeholder="None"
              value={draft.avoid_interior} onChange={(e) => update({ avoid_interior: e.target.value })}/></label>
          </div>
        </section>
        <section className="find-section">
          <h3>Search privacy</h3>
          <p className="hint">OutTheDoor checks these filters on its server. No AI or dealer contact. {external ?
            "Auto.dev receives only the ZIP, radius, condition and supported shared make and model. Your budget and other filters stay off the provider request." :
            "No search details go to an inventory service."}</p>
          {external && <>
            {budget && !sources.error && !checking && <div className="find-note">
              <strong>{budget.remaining} of {budget.limit} {budget.limit === 1 ? "request" : "requests"} left on this server this month (UTC)</strong>
              <p>Failed requests count. The provider may have a separate limit.</p>
            </div>}
            {draft.reference && <p className="hint">The VIN or stock number stays with OutTheDoor. Only the ads on these pages will be checked for it.</p>}
            <label className="field">Pages to check<select value={draft.pages} onChange={(e) => update({ pages: Number(e.target.value) })}>
              {[1, 2, 3].map((n) => <option key={n} value={n} disabled={!!budget && n > budget.remaining}>{n} · up to {20 * n} ads</option>)}
            </select></label>
            <label className="check-field"><input type="checkbox" checked={share} disabled={!!blocked} onChange={(e) => consent(e.target.checked)}/>
              <span><strong>Allow this Auto.dev search</strong>
                {[draft.zip_code || "Enter ZIP", draft.radius + " mi", conditionName[draft.condition], ...shareText].join(" · ")}.
                {" "}Up to {draft.pages} {draft.pages === 1 ? "request" : "requests"} may count toward the server’s plan.</span>
            </label>
          </>}
        </section>
        {problem}
      </div>}
      <footer className="modal-actions">
        <button className="btn ghost push-left" type="button" onClick={() => { if (typing) { setTyping(false); warn(""); } else close(); }}>
          {typing ? "Use filters" : "Cancel"}
        </button>
        <button className="btn primary" type="submit" disabled={!typing && !!blocked}>
          {typing ? <><ListFilter/>Review filters</> : <><Magnifier/>{sample ? "Search practice cars" : external ? "Search Auto.dev" : "Search dealer feed"}</>}
        </button>
      </footer>
    </form>
  </Modal>;
}
