import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Inbox, Laptop, Link2, ShieldCheck } from "lucide-react";
import { openInvitation, type Invitation } from "./assistantTransfer";
import type { Incoming } from "./incoming";
import { Alert, CopyButton, Modal, Pending } from "./ui";
import "./receiveReplies.css";

type Props = { back: () => void; close: () => void; add: (items: Incoming[]) => void };

export default function ReceiveReplies({ back, close, add }: Props) {
  const [ticket, remember] = useState<Invitation>();
  const [opening, start] = useState(false);
  const [batch, receive] = useState<Incoming[]>();
  const [problem, warn] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const active = useRef(false);

  useEffect(() => () => { active.current = false; }, []);
  useEffect(() => {
    if (!ticket) return;
    let disposed = false;
    let timer: number | undefined;
    async function check(invitation: Invitation) {
      try {
        const result = await invitation.collect();
        if (disposed) return;
        if (!result) {
          timer = window.setTimeout(() => void check(invitation), 1800);
          return;
        }
        // Stop the local helper holding the batch as soon as this tab has
        // validated a copy. Nothing is filed or posted for a quote check.
        receive(result);
        remember(undefined);
      } catch (error) {
        if (!disposed) {
          warn(error instanceof Error ? error.message : "Couldn’t collect this update.");
          remember(undefined);
        }
      }
    }
    const closeTicket = () => void ticket.close();
    window.addEventListener("pagehide", closeTicket);
    void check(ticket);
    return () => {
      window.removeEventListener("pagehide", closeTicket);
      disposed = true;
      window.clearTimeout(timer);
      void ticket.close();
    };
  }, [ticket]);
  useEffect(() => {
    heading.current?.closest("dialog")?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [ticket, batch, problem]);

  async function begin() {
    if (active.current) return;
    active.current = true;
    start(true);
    warn("");
    try {
      const invitation = await openInvitation(location.origin);
      if (!active.current) void invitation.close();
      else remember(invitation);
    } catch (error) {
      if (active.current) warn(error instanceof Error ? error.message : "Check the local helper.");
    } finally {
      if (active.current) start(false);
      active.current = false;
    }
  }
  function leave(action: () => void) {
    if (!batch || window.confirm("Discard this update without adding it to your inbox?")) action();
  }

  return <Modal title="Receive from an assistant" eyebrow="Local connection" dirty={!!batch || !!ticket}
    onBack={() => leave(back)} onClose={() => leave(close)}>
    <div className="modal-body transfer stack">
      <div className="transfer-title">
        {batch ? <Inbox/> : ticket ? <Link2/> : <Laptop/>}
        <h3 tabIndex={-1} ref={heading}>{batch ? (batch.length === 1 ? "1 reply received" : batch.length + " replies received") :
          ticket ? "Waiting for replies" : "Use this computer"}</h3>
      </div>
      {batch ? <>
        <p>Check that these are the messages you requested. You’ll review them individually in your inbox.</p>
        {batch.map((row, index) => <article className="inbox-message" key={row.id}>
          <strong>Reply {index + 1}</strong>
          <p className="inbox-summary">{row.text}</p>
          <details className="disclosure">
            <summary>Read complete reply</summary>
            <p className="quote-text">{row.text}</p>
          </details>
        </article>)}
        <p className="hint">This update is in this tab. Your saved offers haven’t changed.</p>
      </> : ticket ? <>
        <p>Copy this invitation into your connected local assistant. Include only the complete dealer replies you want to share.</p>
        <label className="field">Invitation for your assistant
          <textarea readOnly value={ticket.prompt} onFocus={(e) => e.target.select()} rows={5} spellCheck={false}/>
        </label>
        <div className="button-line"><CopyButton value={ticket.prompt} label="Copy invitation"/></div>
        <p className="hint">One update · Expires at {new Date(ticket.deadline).toLocaleTimeString("en-US")}. Keep this tab open to receive replies. Cancel when you’re done.</p>
      </> : <>
        <p>Invite a local MCP assistant to drop off up to eight dealer replies. One invitation lasts five minutes. You decide which replies to keep.</p>
        <details className="disclosure" open={!!problem}>
          <summary>Set up the local helper</summary>
          <div className="stack">
            <p>In the backend environment with the assistant extra installed, run</p>
            <code>python -m app.assistant --inbox {location.origin}</code>
            <p>Connect a local MCP client to <code>http://127.0.0.1:8189/mcp</code>. Keep both apps on this computer.</p>
            <p>For a regular ChatGPT conversation, use <strong>Paste update</strong> in the inbox.</p>
          </div>
        </details>
        {problem && <Alert>{problem}</Alert>}
        {opening && <Pending>Opening invitation…</Pending>}
      </>}
      {!batch && <p className="inbox-local hint"><ShieldCheck size={17}/>This invitation can’t read the garage or your email, save an offer or contact a dealer. Your assistant provider may retain what you share.</p>}
    </div>
    <footer className="modal-actions">
      {batch ? <>
        <button className="btn ghost" onClick={() => receive(undefined)}>Discard update</button>
        <button className="btn primary" onClick={() => add(batch)}>Add to inbox</button>
      </> : ticket ?
        <button className="btn ghost" onClick={() => remember(undefined)}>Cancel invitation</button>
        : <>
          <button className="btn ghost" onClick={back}><ArrowLeft/>Back to inbox</button>
          <button className="btn primary" disabled={opening} onClick={() => void begin()}>Create invitation</button>
        </>}
    </footer>
  </Modal>;
}
