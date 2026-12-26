import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, Check, FileUp, LoaderCircle, ScanText, Sparkles } from "lucide-react";

import { getCapabilities, readQuote } from "./api";
import { portable } from "./edition";
import { loadDocument, NeedsScan } from "./document";
import { Excerpts } from "./QuoteReview";
import { PhotoProof } from "./PhotoProof";
import { PersonalDetails } from "./PersonalDetails";
import { readPhoto } from "./scan";
import { editNumber, type ScanNumber, type ScanPreview } from "./scanNumbers";
import { chargeLabels, termsText, type Listing } from "./model";
import { Alert, dateText, money } from "./ui";
import { applyReading } from "./worksheet";
import { referenceKey, vinWarning } from "./vehicleReference";

type Reading = Awaited<ReturnType<typeof readQuote>>;
type Activity = "file" | "photo" | "scanPdf" | "local" | "openai";

function Preview({ reading, listing, apply, cancel }: {
  reading: Reading; listing: Listing; apply: () => void; cancel: () => void;
}) {
  const { quote, evidence, reference, notes } = reading;
  const rows = [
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
    {warning && <p className="example-note">{warning}</p>}
    {notes.length > 0 && <ul className="bullet-list">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
    {rows.length > 0 && <p className="hint">Using these figures replaces the worksheet below, including any edits. Check every amount and condition before marking it reviewed.</p>}
    <div className="button-line">
      {rows.length > 0 && <button type="button" className="btn primary" onClick={apply}><Check />Use these figures</button>}
      <button type="button" className="btn ghost" onClick={cancel}>Dismiss</button>
    </div>
  </div>;
}

export function QuoteSource({ listing, onText, onApply, busy, setBusy, instant = false }: {
  listing: Listing; onText: (value: string) => void; instant?: boolean;
  onApply: (listing: Listing, reading: Reading) => void;
  busy: boolean; setBusy: (value: boolean) => void;
}) {
  const source = listing.offer.quote?.source ?? "";
  const textBox = useRef<HTMLTextAreaElement>(null);
  const [rejected, setRejected] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [matchedRows, setMatchedRows] = useState(0);
  const [photos, setPhotos] = useState<ScanPreview[]>([]);
  const [scanCandidate, setScanCandidate] = useState<File | null>(null);
  const [scanStatus, setScanStatus] = useState("");
  const request = useRef<AbortController | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const capabilities = useQuery({ queryKey: ["capabilities"], queryFn: getCapabilities, retry: false, staleTime: 60_000 });
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    setScanCandidate(null);
    textBox.current?.setCustomValidity("");
    setRejected(false);
    setReading(null);
    setConsent(false);
    setError("");
  }
  function correct(target: ScanNumber, value: string) {
    if (busy || rejected) return;
    try {
      const next = editNumber(source, photos, target, value);
      reset();
      setPhotos(next.photos);
      onText(next.text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Use the transcription to edit this number.");
    }
  }
  function clearLinks() {
    // Free edits and redactions may move, replace or delete repeated values.
    // Never try to reattach an old box to the wrong number or restore a value.
    setPhotos((items) => items.map((item) => item.numbers.length ? { ...item, numbers: [] } : item));
  }
  function editTranscript(next: string) {
    setMatchedRows(0);
    clearLinks();
    onText(next);
  }
  async function run(action: Activity, selected?: File) {
    if (request.current) return;
    reset();
    const current = new AbortController();
    request.current = current;
    setActivity(action);
    setScanStatus(action === "scanPdf" ? "Opening PDF…" : "Opening photo…");
    setBusy(true);
    const timeout = window.setTimeout(() => current.abort("timeout"),
      action === "file" ? 25_000 : action === "photo" ? 45_000 : 100_000);
    try {
      if (selected) {
        const { text, photos, rows } = action === "photo"
          ? await readPhoto(selected, current.signal, setScanStatus)
          : await loadDocument(selected, current.signal, action === "scanPdf" ? setScanStatus : undefined);
        if (!current.signal.aborted) {
          setMatchedRows(rows);
          setPhotos(photos);
          onText(text);
        }
      } else if (action === "local" || action === "openai") {
        const result = await readQuote(source, action, current.signal);
        if (current.signal.aborted) return;
        if (instant) onApply(applyReading(listing, result), result);
        else setReading(result);
      }
    } catch (reason) {
      if (selected && reason instanceof NeedsScan && !current.signal.aborted) {
        setScanCandidate(selected);
        setError(reason.message);
      } else if (current.signal.reason === "timeout") setError("This took too long. Enter the quote manually or try a shorter excerpt.");
      else if (!current.signal.aborted) setError(reason instanceof Error && reason.name !== "ZodError"
        ? reason.message : "Couldn’t read this quote. Try a shorter excerpt or enter it manually.");
    } finally {
      window.clearTimeout(timeout);
      request.current = null;
      setActivity(null);
      setBusy(false);
    }
  }
  return <section className="quote-source stack">
    <div className="split">
      <h3>Written quote</h3>
      <input ref={file} type="file" hidden accept=".txt,.pdf,text/plain,application/pdf" onChange={(event) => {
        const selected = event.target.files?.[0];
        event.target.value = "";
        if (selected && (!source || window.confirm("Replace the text below with this document?"))) void run("file", selected);
      }}/>
      <input ref={camera} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(event) => {
        const selected = event.target.files?.[0];
        event.target.value = "";
        if (selected && (!source || window.confirm("Replace the text below if the photo scan succeeds?"))) void run("photo", selected);
      }}/>
      <div className="button-line">
        <button type="button" className="text-btn" disabled={busy} onClick={() => camera.current?.click()}><Camera />Scan photo</button>
        <button type="button" className="text-btn" disabled={busy} onClick={() => file.current?.click()}><FileUp />Import PDF or TXT</button>
      </div>
    </div>
    {photos.map((photo) => <PhotoProof key={photo.page ?? "photo"} {...photo} correct={correct} disabled={busy || rejected}
      dismiss={() => setPhotos(photos.filter((item) => item !== photo))}/>)}
    {matchedRows > 0 && <p className="example-note">Matched {matchedRows} price rows using the printed columns. Check each label and amount against the PDF.</p>}
    <label className="field">{instant ? "Dealer text" : "Dealer text (optional)"}
      <textarea ref={textBox} rows={instant ? 7 : 5} placeholder={instant
        ? "Paste one dealer reply here, or import a photo or document."
        : "Paste one itemized quote here or enter the figures below."}
        value={source} readOnly={busy} aria-invalid={rejected} onChange={(event) => {
          reset();
          // maxLength would silently discard the end of pasted dealer terms.
          const next = event.target.value;
          const problem = next.length > 20_000
            ? "Text unchanged. Paste one complete offer of up to 20,000 characters."
            : /[\0\uFFFD]/.test(next) ? "Text unchanged. Paste readable quote text or import a PDF." : "";
          if (problem) {
            event.target.setCustomValidity(problem);
            setRejected(true);
            setError(problem);
          } else {
            editTranscript(next);
          }
        }} />
    </label>
    <p className="hint">{portable
      ? "All reading and checks run on this device. Backups include dealer text, so remove personal details first."
      : "Remove personal details first. The file stays on this device. The app server checks the text when you read or save a quote."}</p>
    <PersonalDetails text={source} disabled={busy || rejected} onApply={(next) => {
      reset();
      editTranscript(next);
      textBox.current?.focus();
    }}/>
    {activity ? <div className="button-line">
      <span role="status" className="working"><LoaderCircle className="spin"/>{activity === "file" ? "Opening file…" :
        activity === "photo" || activity === "scanPdf" ? scanStatus : "Reading quote…"}</span>
      <button type="button" className="text-btn" onClick={() => request.current?.abort()}>
        {activity === "openai" ? "Stop waiting" : "Stop"}
      </button>
    </div> : <div className="button-line">
      <button type="button" className={instant ? "btn primary" : "btn tinted"}
        disabled={!source.trim() || busy || rejected} onClick={() => void run("local")}>
        <ScanText/>{instant ? "Check quote" : "Find figures"}
      </button>
      {!portable && capabilities.data?.ai_available && <button type="button" disabled={!source.trim() || busy || rejected} className="btn ghost"
        onClick={() => setConsent(true)}><Sparkles />Read with OpenAI</button>}
    </div>}
    {!portable && consent && <div className="stack inset">
      <p>Send the displayed dealer text to OpenAI for a one-time reading? This uses the server’s paid API account. Suggestions need your review.</p>
      <div className="button-line">
        <button type="button" className="btn primary" onClick={() => void run("openai")}>Send text to OpenAI</button>
        <button type="button" className="btn ghost" onClick={() => setConsent(false)}>Cancel</button>
      </div>
    </div>}
    {error && <Alert>{error}</Alert>}
    {scanCandidate && <div className="button-line">
      <button type="button" className="btn tinted" disabled={busy} onClick={() => void run("scanPdf", scanCandidate)}>
        <ScanText/>Scan PDF on this device
      </button>
      <button type="button" className="text-btn" onClick={reset}>Dismiss</button>
    </div>}
    {rejected && <button type="button" className="text-btn" onClick={reset}>Keep previous text</button>}
    {reading && <Preview reading={reading} listing={listing} apply={() => {
      if (reading.quote.source !== source) clearLinks();
      onApply(applyReading(listing, reading), reading);
      reset();
    }} cancel={reset} />}
  </section>;
}
