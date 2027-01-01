import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, FileUp, LoaderCircle, Mail, ScanText } from "lucide-react";

import { portable } from "./edition";
import { CheckLayers, loadDocument, NeedsScan } from "./document";
import { PhotoProof } from "./PhotoProof";
import { PersonalDetails } from "./PersonalDetails";
import { readPhoto } from "./scan";
import { editNumber, type ScanNumber, type ScanPreview } from "./scanNumbers";
import { replyAtTop } from "./thread";
import { Alert } from "./ui";

type Activity = "file" | "photo" | "scanPdf";
type Controls = { disabled: boolean; prepare: () => void; clearLinks: () => void };

function textProblem(text: string, order: boolean) {
  if (text.length > 20_000) return order
    ? "Text unchanged. Paste up to 20,000 characters."
    : "Text unchanged. Paste one complete offer of up to 20,000 characters.";
  if (/[\0\uFFFD]/.test(text)) return order
    ? "Text unchanged. Paste readable order text."
    : "Text unchanged. Paste readable quote text or import a PDF.";
  return "";
}

// File, photo and text editing are on-device. Only the quote-specific
// controls outside this component can ask for a server reading.
export function DocumentEntry({ purpose, source, sourceFirst, onText, onReset, busy, setBusy, children, inbox, attachments }: {
  purpose: "quote" | "quick" | "order" | "mail" | "shopping"; source: string; sourceFirst?: boolean;
  attachments?: { index: number; file: File }[];
  inbox?: () => void;
  onText: (text: string) => void; onReset: () => void;
  busy: boolean; setBusy: (busy: boolean) => void;
  children: (controls: Controls) => ReactNode;
}) {
  const order = purpose === "order";
  const instant = purpose === "quick";
  const mail = purpose === "mail";
  const textBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!sourceFirst) return;
    textBox.current?.focus({ preventScroll: true });
    textBox.current?.scrollIntoView({ block: "center" });
  }, [sourceFirst]);
  const top = order ? null : replyAtTop(source);
  const [thread, setThread] = useState<{ original: string; kept: string } | null>(null);
  const [rejected, setRejected] = useState(false);
  const [conflict, setConflict] = useState<ScanPreview | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [matchedRows, setMatchedRows] = useState(0);
  const [notices, setNotices] = useState<string[]>([]);
  const [photos, setPhotos] = useState<ScanPreview[]>([]);
  const [scanCandidate, setScanCandidate] = useState<File | null>(null);
  const [scanStatus, setScanStatus] = useState("");
  const request = useRef<AbortController | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    setScanCandidate(null);
    setConflict(null);
    textBox.current?.setCustomValidity("");
    setRejected(false);
    onReset();
    setError("");
  }
  function correct(target: ScanNumber, value: string) {
    if (busy || rejected) return;
    try {
      const next = editNumber(source, photos, target, value);
      reset();
      setThread(null);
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
    setThread(null);
    setMatchedRows(0);
    if (rejected) {
      // A manual transcription can refer to the rejected PDF. Never keep
      // the previous document's boxes or notes beside the new text.
      setPhotos(conflict ? [conflict] : []);
      setNotices([]);
    } else clearLinks();
    onText(next);
  }
  async function run(action: Activity, selected: File) {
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
      const { text, rows, photos, notices } = action === "photo"
        ? { ...await readPhoto(selected, current.signal, setScanStatus), notices: [] }
        : await loadDocument(selected, current.signal, action === "scanPdf" ? setScanStatus : undefined);
      current.signal.throwIfAborted();
      setThread(null);
      setNotices(notices);
      setMatchedRows(rows);
      setPhotos(photos);
      onText(text);
    } catch (reason) {
      const { aborted, reason: cause } = current.signal;
      if (aborted && cause !== "timeout" && cause !== "stop") return;
      if (!aborted && reason instanceof NeedsScan) setScanCandidate(selected);
      if (!aborted && reason instanceof CheckLayers) setConflict(reason.preview);
      const message = cause === "timeout" ? "This took too long. Try a shorter excerpt or enter the figures manually."
        : cause === "stop" ? "Import stopped. Nothing was added."
        : reason instanceof Error ? reason.message : "Couldn’t read this file. Try another file or enter the figures manually.";
      // Preserve earlier work, but don't fall back to it on a failed retry,
      // a cancelled scan or a second submission path outside this component.
      const previous = source.trim() ? " The previous text is still here. Check it, edit it or try another file." : "";
      textBox.current?.setCustomValidity(previous.trim());
      setRejected(true);
      setError(message + previous);
    } finally {
      window.clearTimeout(timeout);
      request.current = null;
      setActivity(null);
      setBusy(false);
    }
  }
  const previews = conflict ? [conflict] : rejected || activity ? [] : photos;
  return <section className="quote-source stack">
    {mail && attachments?.map(({ index, file }) => {
      const image = file.type.startsWith("image/");
      const ext = file.name.split(".").at(-1)?.toUpperCase();
      return <button key={index} type="button" className="btn tinted" disabled={busy} onClick={() => {
        if (!source || window.confirm("Replace the text below with this attachment?")) void run(image ? "photo" : "file", file);
      }}>
        <ScanText/>{image ? "Scan" : "Read"} attachment {index} · {ext}
      </button>;
    })}
    <div className="split">
      <h3>{order ? "Buyer’s order" : mail ? "Check this file" : "Written quote"}</h3>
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
        {inbox && <button type="button" className="text-btn" disabled={busy || !!source}
          onClick={inbox}><Mail/>Email or assistant update</button>}
      </div>
    </div>
    {previews.map((photo) => <PhotoProof key={photo.page ?? "photo"} {...photo} correct={correct} disabled={busy || rejected} order={order}
      dismiss={() => conflict ? setConflict(null) : setPhotos(photos.filter((item) => item !== photo))}/>)}
    {!rejected && !activity && notices.map((notice) => <p className="example-note" role="status" key={notice}>{notice}</p>)}
    {!rejected && !activity && matchedRows > 0 && <p className="example-note">Matched {matchedRows} price rows using the printed columns. Check each label and amount against the original.</p>}
    {purpose === "shopping" && <p className="hint">Keep the complete price and conditions for this car.
      You can save figures on their own. Add the dealer text to compare them.</p>}
    <label className="field">{order ? "Order text" : mail ? "Attachment text" : purpose === "quote" ? "Dealer text (optional)" : "Dealer text"}
      <textarea ref={textBox} rows={instant || order ? 7 : 5} autoComplete="off" spellCheck={false}
        placeholder={order ? "Paste itemized prices or scan the order." :
        mail ? "Read the file above or paste its prices and conditions here." : instant
        ? "Paste one dealer reply here, or import a photo or document."
        : "Paste one itemized quote here or enter the figures below."}
        value={source} readOnly={busy} aria-invalid={rejected} onChange={(event) => {
          reset();
          // maxLength would silently discard the end of pasted dealer terms.
          const next = event.target.value;
          const problem = textProblem(next, order);
          if (problem) {
            event.target.setCustomValidity(problem);
            setRejected(true);
            setError(problem);
          } else {
            editTranscript(next);
          }
        }} />
    </label>
    <p className="hint">{order
      ? "The file and its text stay on this device. Check all figures against the paper before using them."
      : portable
        ? "All reading and checks run on this device. Backups include dealer text, so remove personal details first."
        : mail ? "Remove personal details. Check every amount against the original."
        : "Remove personal details first. The file stays on this device. The app server checks the text when you read or save a quote."}</p>
    {top !== null && <div className="inset stack" role="region" aria-label="Choose one dealer reply">
      <strong>Choose one dealer reply</strong>
      <p>Older messages can contain outdated prices or your own offer. Keep one current reply with all its terms.</p>
      {top ? <>
        <details className="disclosure">
          <summary>Preview top reply</summary>
          <blockquote className="quote-text">{top}</blockquote>
        </details>
        <div className="button-line">
          <button type="button" className="btn tinted" disabled={busy || rejected} onClick={() => {
            reset();
            editTranscript(top);
            setThread({ original: source, kept: top });
          }}>Keep top reply</button>
          <span className="hint">Or edit the text above.</span>
        </div>
      </> : <p className="hint">Paste the dealer’s latest reply on its own, without the email header or quote marks.</p>}
    </div>}
    {thread?.kept === source && <div className="button-line" role="status">
      <span className="hint">Only the top reply remains. You can undo this until you edit it.</span>
      <button type="button" disabled={busy || rejected} className="text-btn" onClick={() => {
        reset();
        editTranscript(thread.original);
      }}>Restore full thread</button>
    </div>}
    <PersonalDetails text={source} disabled={busy || rejected} onApply={(next) => {
      reset();
      editTranscript(next);
      textBox.current?.focus();
    }}/>
    {activity ? <div className="button-line">
      <span role="status" className="working"><LoaderCircle className="spin"/>{activity === "file" ? "Opening file…" : scanStatus}</span>
      <button type="button" className="text-btn" onClick={() => request.current?.abort("stop")}>Stop</button>
    </div> : children({ disabled: !source.trim() || busy || rejected || top !== null, prepare: reset, clearLinks })}
    {error && <Alert>{error}</Alert>}
    {scanCandidate && <div className="button-line">
      <button type="button" className="btn tinted" disabled={busy} onClick={() => void run("scanPdf", scanCandidate)}>
        <ScanText/>Scan PDF on this device
      </button>
      {!source.trim() && <button type="button" className="text-btn" onClick={reset}>Dismiss</button>}
    </div>}
    {rejected && !!source.trim() &&
      <button type="button" className="text-btn" onClick={reset}>Keep previous text</button>}
  </section>;
}
