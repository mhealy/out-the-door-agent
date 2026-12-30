import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, LoaderCircle, ScanText, Sparkles } from "lucide-react";

import { getCapabilities } from "./api";
import { readQuote } from "./quoteReader";
import { DocumentEntry } from "./DocumentEntry";
import { portable } from "./edition";
import { Excerpts } from "./QuoteReview";
import { chargeLabels, termsText, type Listing } from "./model";
import { Alert, dateText, money } from "./ui";
import { applyReading } from "./worksheet";
import { referenceKey, vinWarning } from "./vehicleReference";

type Reading = Awaited<ReturnType<typeof readQuote>>;
type Reader = "local" | "openai";

function Preview({ reading, listing, apply, cancel }: {
  reading: Reading; listing: Listing; apply: () => void; cancel: () => void;
}) {
  const { quote, evidence, reference, notes } = reading;
  const rows = [
    { label: "Advertised price", value: reading.advertised_price ?? null, source: evidence.advertised_price },
    { label: "Selling price", value: quote.selling_price, source: evidence.selling_price },
    ...quote.charges.map((c, i) => ({
      label: `${c.name} · ${chargeLabels[c.kind]}`, value: c.amount, source: evidence[`charges.${i}`],
    })),
    { label: "Written total", value: quote.claimed_otd, source: evidence.claimed_otd },
  ].filter((row) => row.value !== null);
  const references = [...new Set([reference, ...reading.references].filter(Boolean))];
  const expected = referenceKey(listing.offer.reference);
  const differs = expected && references.length && !references.some((value) => referenceKey(value) === expected);
  const warning = references.map((value) => vinWarning(value, listing.vehicle)).find(Boolean);
  return <div className="reading-preview inset stack" role="region" aria-label="Suggested figures">
    <h4>{rows.length ? "Suggested figures" : "No clear figures found"}</h4>
    {rows.length > 0 && <>
      <dl className="figure-list">{rows.map((row, i) => <div key={i}>
        <dt>{row.label}{row.source && <span>“{row.source}”</span>}</dt>
        <dd>{money(row.value)}</dd>
      </div>)}</dl>
      <p className="hint">{[termsText(quote.terms, reading.restrictions), ...references, quote.expires_on && `Expires ${dateText(quote.expires_on)}`].filter(Boolean).join(" · ")}</p>
    </>}
    {reading.fine_print.length > 0 && <div className="reading-terms">
      <strong>Check the fine print</strong>
      <Excerpts excerpts={reading.fine_print}/>
    </div>}
    {!!differs && <Alert>The reference differs from your listing. Check the vehicle. Your original reference will stay in place.</Alert>}
    {reading.advertised_price && listing.offer.advertised_price &&
      Number(reading.advertised_price) !== Number(listing.offer.advertised_price) &&
      <p className="example-note">The ad differs from your listed price. Your original {money(listing.offer.advertised_price)} stays on the listing.</p>}
    {warning && <p className="example-note">{warning}</p>}
    {notes.length > 0 && <ul className="bullet-list">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
    {rows.length > 0 && <p className="hint">Using these figures replaces the worksheet below, including any edits. Check every amount and condition before marking it reviewed.</p>}
    <div className="button-line">
      {rows.length > 0 && <button type="button" className="btn primary" onClick={apply}><Check />Use these figures</button>}
      <button type="button" className="btn ghost" onClick={cancel}>Dismiss</button>
    </div>
  </div>;
}

export function QuoteSource({ listing, onText, onApply, busy, setBusy, instant = false, inbox, ad, shopping, sourceFirst }: {
  listing: Listing; onText: (value: string) => void; instant?: boolean; ad?: boolean;
  inbox?: () => void; shopping?: boolean; sourceFirst?: boolean;
  onApply: (listing: Listing, reading: Reading) => void;
  busy: boolean; setBusy: (value: boolean) => void;
}) {
  const source = listing.offer.quote?.source ?? "";
  const request = useRef<AbortController | null>(null);
  const [activity, setActivity] = useState<Reader | null>(null);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const label = ad ? "Check ad" : instant ? "Check quote" : "Find figures";
  const billing = "This OpenAI request may still be billed. “" + label + "” uses no OpenAI credits.";
  const capabilities = useQuery({ queryKey: ["capabilities"], queryFn: getCapabilities, retry: false, staleTime: 60_000 });
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    setReading(null);
    setConsent(false);
    setError("");
  }

  async function run(action: Reader, prepare: () => void) {
    if (request.current) return;
    prepare();
    const current = new AbortController();
    request.current = current;
    setActivity(action);
    setBusy(true);
    try {
      const result = await readQuote(source, action, current.signal);
      if (current.signal.aborted) return;
      if (instant) onApply(applyReading(listing, result), result);
      else setReading(result);
    } catch (reason) {
      if (!current.signal.aborted) {
        const problem = reason instanceof Error && reason.name !== "ZodError"
          ? reason.message : "Couldn’t read this quote. Try a shorter excerpt or enter it manually.";
        setError(action === "openai" ? problem + " " + billing : problem);
      }
    } finally {
      request.current = null;
      setActivity(null);
      setBusy(false);
    }
  }

  return <DocumentEntry purpose={instant ? "quick" : shopping ? "shopping" : "quote"} source={source}
    sourceFirst={sourceFirst} inbox={inbox}
    onText={onText} onReset={reset} busy={busy} setBusy={setBusy}>
    {({ disabled, prepare, clearLinks }) => <>
      {activity ? <div className="button-line">
        <span role="status" className="working"><LoaderCircle className="spin"/>Reading quote…</span>
        <button type="button" className="text-btn" onClick={() => {
          request.current?.abort();
          if (activity === "openai") setError("You stopped waiting. " + billing);
        }}>
          {activity === "openai" ? "Stop waiting" : "Stop"}
        </button>
      </div> : <div className="button-line">
        <button type="button" className={instant ? "btn primary" : "btn tinted"}
          disabled={disabled} onClick={() => void run("local", prepare)}>
          <ScanText/>{label}
        </button>
        {!portable && capabilities.data?.ai_available &&
          <button type="button" disabled={disabled} className="btn ghost" onClick={() => setConsent(true)}>
            <Sparkles/>Read with OpenAI
          </button>}
      </div>}
      {!portable && consent && <div className="stack inset">
        <p>Send the displayed dealer text to OpenAI for a one-time reading? This uses the server’s paid API account. Suggestions need your review.</p>
        <div className="button-line">
          <button type="button" className="btn primary" disabled={disabled}
            onClick={() => void run("openai", prepare)}>Send text to OpenAI</button>
          <button type="button" className="btn ghost" onClick={() => setConsent(false)}>Cancel</button>
        </div>
      </div>}
      {error && <Alert>{error}</Alert>}
      {reading && <Preview reading={reading} listing={listing} apply={() => {
        if (reading.quote.source !== source) clearLinks();
        onApply(applyReading(listing, reading), reading);
        reset();
      }} cancel={reset} />}
    </>}
  </DocumentEntry>;
}
