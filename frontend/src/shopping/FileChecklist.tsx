import { useEffect, useRef } from "react";
import { MailText } from "./MailText";

import { DocumentEntry } from "../garage/DocumentEntry";
import { readable, type StagedFile, type StagedFiles } from "./documents";
import { fileSections, mayContainSeparatePrices } from "./fileSections";
import type { IncomingMail } from "./schema";

function fileSize(size: number) {
  if (size < 1000) return size + (size === 1 ? " byte" : " bytes");
  return size < 1_000_000 ? Math.round(size / 1000) + " KB" : (size / 1_000_000).toFixed(1) + " MB";
}

export function FileLabel({ item, reviewed }: { item?: StagedFile; reviewed?: boolean }) {
  if (!item) return null;
  return <div className="mail-file-label">
    <p><bdi>{item.label}</bdi> <span className="hint">· {item.kind} · {fileSize(item.size)}</span></p>
    {!reviewed && item.reason && <p className="mail-warning">{item.reason} Paste any prices and terms below.</p>}
  </div>;
}

export function startChecklist(mail: IncomingMail) {
  const saved = fileSections(mail);
  // Preserve older, jointly checked transcriptions with no file boundaries.
  if (mail.attachments < 2 || mail.fileReview && !saved) return;
  const parts: (string | null)[] = saved ?? Array(mail.attachments).fill(null);
  return { parts, index: parts.indexOf(null), text: "", dirty: false };
}
type Checklist = NonNullable<ReturnType<typeof startChecklist>>;

export function FileChecklist({ state, change, staged, busy, setBusy, reset }: {
  state: Checklist; change: (next: Checklist) => void; staged?: StagedFiles;
  busy: boolean; setBusy: (value: boolean) => void; reset: () => void;
}) {
  const { index, text, parts } = state;
  const number = index + 1;
  const done = index < 0;
  const position = useRef<HTMLDivElement>(null);
  const previous = useRef(index);
  const total = parts.length;
  const checked = parts.filter((part) => part !== null).length;
  useEffect(() => {
    if (previous.current !== index) position.current?.focus();
    previous.current = index;
  }, [index]);

  function keep(value: string) {
    if (busy || done) return;
    const next = parts.map((part, i) => i === index ? value : part);
    change({ parts: next, index: next.indexOf(null), text: "", dirty: true });
  }

  return <section className="stack mail-files" aria-label="Check each file">
    <div tabIndex={-1} ref={position} className="split" aria-live="polite">
      <h3>{done ? "Review the full set" : "File " + number + " of " + total}</h3>
      <span className="hint">{checked} of {total} checked</span>
    </div>
    {done && mayContainSeparatePrices(parts) && <p className="mail-warning">
      Multiple files may contain prices. Saving keeps this offer on hold. No combined price or draft will be created.
    </p>}
    {!done && <FileLabel item={staged?.[index]}/>}
    {!done && <DocumentEntry key={index} purpose="mail" source={text}
      attachments={readable(staged?.filter((file) => file.index === number))}
      onText={(value) => change({ ...state, text: value, dirty: true })}
      onReset={reset} busy={busy} setBusy={setBusy}>
      {({ disabled }) => <div className="button-line">
        <button type="button" className="btn tinted" disabled={disabled} onClick={() => keep(text.trim())}>
          Keep text for file {number}
        </button>
        <button type="button" className="text-btn" disabled={busy} onClick={() => {
          if (!text.trim() || window.confirm("Remove this text and confirm the file contains no prices or terms?")) keep("");
        }}>No terms in file {number}</button>
        {parts[index] !== null && <button type="button" className="text-btn" disabled={busy}
          onClick={() => change({ ...state, index: -1, text: "" })}>Cancel edit</button>}
      </div>}
    </DocumentEntry>}
    {parts.map((part, i) => part !== null && i !== index && <section className="mail-prior stack" key={i}>
      <div className="split">
        <strong>File {i + 1} · {part ? "Text kept" : "No terms"}</strong>
        {done && <button type="button" className="text-btn" disabled={busy}
          onClick={() => change({ ...state, index: i, text: part })}>Edit file {i + 1}</button>}
      </div>
      <FileLabel item={staged?.[i]} reviewed/>
      {part && <MailText label="Text from this file">{part}</MailText>}
    </section>)}
  </section>;
}
