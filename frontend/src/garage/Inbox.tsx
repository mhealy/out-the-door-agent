import { useRef, useState } from "react";
import { ArrowRight, ChevronDown, ClipboardPaste, FileUp, Mail, MessagesSquare, ShieldCheck, X } from "lucide-react";
import { type Incoming, inboxFiles, inboxPacket, mergeInbox } from "./incoming";
import { Alert, Modal } from "./ui";
import "./inbox.css";

type Props = {
  items: Incoming[];
  change: (items: Incoming[]) => void;
  review: (item: Incoming) => void;
  close: () => void;
};

function Version({ text, label, use }: { text: string; label?: string; use: () => void }) {
  return <div className="inbox-version">
    <p className="inbox-summary">{text}</p>
    <details className="disclosure">
      <summary>Full {label ?? "message"}<ChevronDown size={16}/></summary>
      <blockquote className="quote-text">{text}</blockquote>
    </details>
    <button type="button" className="btn tinted" onClick={use}>
      Review {label ?? "quote"}<ArrowRight/>
    </button>
  </div>;
}

export default function Inbox({ items, change, review, close }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [pasting, paste] = useState(false);
  const [input, edit] = useState("");
  const [busy, block] = useState(false);
  const [error, fail] = useState("");
  const [status, report] = useState("");
  const [removed, undo] = useState<Incoming>();
  const dirty = !!input.trim();
  function leave() {
    if (!dirty || window.confirm("Discard the text you haven’t added to the inbox?")) close();
  }

  async function stage(files?: File[]) {
    fail("");
    report("");
    block(true);
    try {
      const additions = files ? await inboxFiles(files) : inboxPacket(input);
      const next = mergeInbox(items, additions);
      const count = next.length - items.length;
      change(next);
      undo(undefined);
      report(count ? "" : "Already in your inbox.");
      edit("");
      paste(false);
    } catch (err) {
      fail(err instanceof Error ? err.message : "Couldn’t read these messages. Try one file at a time.");
    } finally { block(false); }
  }

  return <Modal title="Review inbox" eyebrow="Private · This tab only" wide busy={busy} dirty={dirty} onClose={leave}>
    <div className="modal-body stack">
      {!items.length && <p>Open saved emails or bring in an update from an assistant. Review one message at a time before changing your garage.</p>}
      <fieldset className="stack" disabled={busy}>
        <input hidden ref={file} type="file" accept=".eml,message/rfc822,.json,application/json" multiple
          onChange={(event) => {
            const selected = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (selected.length) void stage(selected);
          }}/>
        {pasting ? <>
          <label className="field">Assistant update
            <textarea value={input} rows={6} autoComplete="off" spellCheck={false} placeholder="Paste the complete OutTheDoor inbox JSON"
              onChange={(e) => { edit(e.target.value); fail(""); }}/>
          </label>
          <p className="hint">Use the JSON from the OutTheDoor tool. For ordinary dealer text, use Check a quote.</p>
          <div className="button-line">
            <button className="btn primary" disabled={!dirty} onClick={() => void stage()}>Add to inbox</button>
            <button className="text-btn" onClick={() => { paste(false); edit(""); fail(""); }}>Cancel</button>
          </div>
        </> : <div className="inbox-add">
          <div className="button-line">
            <button className="btn primary" onClick={() => file.current?.click()}><FileUp/>Choose files</button>
            <button className="btn ghost" onClick={() => { paste(true); fail(""); report(""); }}><ClipboardPaste/>Paste update</button>
          </div>
          {!items.length && <p className="hint">Email (.eml) or inbox (.json) · Up to 8 messages</p>}
        </div>}
        {error && <Alert>{error}</Alert>}
        <p className="inbox-local hint"><ShieldCheck size={17}/>Messages stay in this tab until you check or save one. Reloading clears the inbox.{!items.length && " No mailbox connection or automatic sending."}</p>
        <div role="status" className="inbox-status">
          {status}
          {removed && <button className="text-btn" onClick={() => {
            change(mergeInbox(items, [removed])); undo(undefined); report("Message restored.");
          }}>Undo removal</button>}
        </div>
        {!!items.length && !pasting && <>
          <h3 aria-live="polite">{items.length} {items.length === 1 ? "message" : "messages"} to review</h3>
          {items.map((item) => <article className="inbox-message" key={item.id}>
            <div className="split">
              <strong>{item.origin === "email" ? <><Mail size={17}/>Saved email</> : <><MessagesSquare size={17}/>Assistant update</>}</strong>
              <button className="icon-btn" type="button" aria-label="Remove message" onClick={() => {
                change(items.filter((m) => m.id !== item.id)); undo(item); report("Message removed."); fail("");
              }}><X/></button>
            </div>
            {item.origin === "assistant" ?
              <p className="hint">Compare the wording and all conditions with the dealer’s original.</p> :
              <p className="hint">{item.attachments ? "Attachments omitted. Check them separately." :
                item.html ? "HTML converted to text. Check all fine print." : "Sender and recipient headers omitted."}</p>}
            {item.alternative ? <>
              <p className="example-note">This email contains two versions. Check both against the original before choosing one.</p>
              <Version text={item.text} label="plain text" use={() => review(item)}/>
              <Version text={item.alternative} label="HTML as text" use={() => review({ ...item, text: item.alternative! })}/>
            </> : <Version text={item.text} use={() => review(item)}/>}
          </article>)}
        </>}
        {!items.length && !pasting && <details className="disclosure">
          <summary>How do I bring in a message?<ChevronDown size={16}/></summary>
          <div className="stack">
            <p>In your mail app, download a single dealer email as an .eml file. Attachments stay separate. Open a photo or PDF directly in Check a quote.</p>
            <p>If your assistant has the OutTheDoor tool, ask it to prepare an inbox update from the selected dealer messages. Choose its JSON file or paste the update here.</p>
            <p>You can also copy a dealer’s text straight into Check a quote. No assistant is needed.</p>
          </div>
        </details>}
      </fieldset>
    </div>
    <footer className="modal-actions"><button className="btn ghost" disabled={busy} onClick={leave}>Done</button></footer>
  </Modal>;
}
