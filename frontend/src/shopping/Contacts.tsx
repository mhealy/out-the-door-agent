import { useState } from "react";
import { contactLimit } from "./contactLimits";
import { affectsCar } from "./priceHolds";
import { SavedTerms } from "./PriceNotices";
import { MailText } from "./MailText";
import { FileUp, LockKeyhole, ShieldCheck } from "lucide-react";
import { blankListing, offerLimit, updateListing, type Plan } from "../garage/model";
import { Alert, Modal, dateTimeText } from "../garage/ui";
import { referenceKey, vinWarning } from "../garage/vehicleReference";
import { addressSchema, referenceSchema, type Held, type Thread } from "./schema";
import { type PrivateMailbox, type Save, hasConnector, mailAllowed, privateMailbox } from "./connector";
import { MailSetup } from "./MailSetup";
import { useMailTask } from "./tasks";
import type { FileBatch } from "./documents";
import { mentionsFile } from "./fileHint";
import { addContact, capture, changeBox, dismissHeld, mailbox, matchHeld, matchSuggestion } from "./workflow";
import { useQuery } from "@tanstack/react-query";

type Props = { plan: Plan; close: () => void; save: Save };

export function AddDealer({ plan, close, save, focus, visit, several }: Props & {
  focus: string | null; visit: (id: string) => void; several: () => void;
}) {
  const candidates = plan.listings.filter((item) => !mailbox(plan).threads.some((t) => t.listingId === item.offer.id));
  const [choice, choose] = useState(candidates.find((item) => item.offer.id === focus)?.offer.id || candidates[0]?.offer.id || "");
  const existing = candidates.find((item) => item.offer.id === choice);
  const [dealer, setDealer] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [reference, setReference] = useState("");
  const [recipient, setRecipient] = useState("");
  const { busy, error, run } = useMailTask();
  const proposed = referenceKey(existing?.offer.reference || reference);
  const warning = proposed && vinWarning(proposed, existing?.vehicle || vehicle);
  const blocked = !!warning || !!(existing?.offer.quote && !existing.offer.reference);
  const limit = contactLimit(plan, recipient);
  const dirty = !!(dealer || vehicle || reference || recipient);
  const leave = () => { if (!dirty || window.confirm("Discard this unsaved contact?")) close(); };
  return <Modal title="Add a dealer" eyebrow={plan.name} busy={busy} dirty={dirty} onClose={leave}>
    <form onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        if (!referenceSchema.safeParse(proposed).success) throw new Error("Use a single stock number or VIN without spaces.");
        const car = existing || blankListing();
        const next = { ...car, vehicle: existing?.vehicle || vehicle.trim(), dealer: existing?.dealer || dealer.trim(),
          offer: { ...car.offer, reference: car.offer.reference || proposed } };
        const listings = existing ? plan.listings.map((item) => item !== existing || item.offer.reference
          ? item : updateListing(item, next)) : [...plan.listings, next];
        await save(addContact({ ...plan, listings }, next.offer.id, recipient));
        close();
        visit(next.offer.id);
      });
    }}>
      <div className="modal-body stack">
        {!!candidates.length && <label className="field">Choose a car
          <select value={choice} onChange={(e) => { choose(e.target.value); setReference(""); setRecipient(""); }}>
            {candidates.map((item) => <option key={item.offer.id} value={item.offer.id}>
              {item.dealer} · {item.vehicle} {item.offer.reference}
            </option>)}
            {plan.listings.length < offerLimit && <option value="">Add a new listing</option>}
          </select>
        </label>}
        {!existing && <>
          <label className="field">Dealer name<input required maxLength={120} value={dealer} placeholder="Dealer or store"
            onChange={(e) => setDealer(e.target.value)}/></label>
          <label className="field">Vehicle<input required maxLength={120} value={vehicle} placeholder="Year, make, model and trim"
            onChange={(e) => setVehicle(e.target.value)}/></label>
        </>}
        {!existing?.offer.reference && <label className="field">Stock number or VIN
          <input required maxLength={60} value={reference} placeholder="From the listing" onChange={(e) => setReference(e.target.value)}/>
        </label>}
        {blocked && <Alert>{warning || "Add the vehicle ID on the saved quote in your garage before contacting this seller."}</Alert>}
        <label className="field">Dealer email<input required maxLength={254} value={recipient} type="email"
          autoComplete="off" placeholder="sales@dealer.com" onChange={(e) => setRecipient(e.target.value)}/></label>
        <p className="hint">Verify the address on the dealer’s own site. One address per car. Replies cannot change who you write to.</p>
        {(limit || existing?.noOutreach) && <p className="mail-warning" role="status">
          {limit === "stopped" ? "Contact stopped for this address." : "Contact restricted by earlier activity."}
          {" "}Saving lets you review replies only.</p>}
        {!dirty && <div className="button-line">
          <button type="button" className="text-btn" onClick={several}>Add several dealers</button>
        </div>}
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button disabled={busy} className="btn ghost" type="button" onClick={leave}>Cancel</button>
        <button disabled={busy || blocked} className="btn primary" type="submit">Save contact</button>
      </footer>
    </form>
  </Modal>;
}

export function AddReply({ plan, close, save, thread, notice }: Omit<Props, "save"> & {
  thread: Thread; notice: (text: string) => void; save: (next: Plan, files?: FileBatch) => Promise<Plan>;
}) {
  const [text, edit] = useState("");
  const [count, setCount] = useState(0);
  const suggested = mentionsFile(text);
  const { busy, error, run } = useMailTask();
  const leave = () => { if (!text.trim() || window.confirm("Discard this unsaved reply?")) close(); };
  async function add(files?: File[]) {
    if (files && (files.length > 12 || files.some((f) => !/\.eml$/i.test(f.name)) ||
      files.reduce((sum, f) => sum + f.size, 0) > 8_000_000)) {
      throw new Error("Select up to 12 .eml files under 8 MB combined.");
    }
    const { importMail, pasteMail } = await import("./email");
    const documents: FileBatch = new Map();
    const letters = files ? await Promise.all(files.map(async (file) =>
      importMail(await file.arrayBuffer(), mailbox(plan).address, documents))) : [pasteMail(thread.recipient, text, count)];
    const batch = capture(plan, letters);
    await save(batch.plan, documents);
    close();
    notice(batchText(batch));
  }
  return <Modal title="Add a dealer reply" eyebrow={thread.dealer + " · " + thread.reference}
    onClose={leave} busy={busy} dirty={!!text.trim()}>
    <div className="modal-body stack">
      <p>Paste the complete reply from <strong>{thread.recipient}</strong>, including any conditions in the subject.</p>
      <label className="field">Dealer reply
        <textarea rows={7} value={text} placeholder="Paste the latest dealer message…" onChange={(e) => edit(e.target.value)}/>
      </label>
      {!!text.trim() && <label className="field">Files to check
        <select aria-label="Files to check" value={count || Number(suggested)} disabled={busy}
          onChange={(event) => setCount(Number(event.target.value))}>
          {!suggested && <option value="0">No files</option>}
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>
            {i + 1} {i ? "files" : "file"}
          </option>)}
        </select>
        <span className="hint">{suggested ? "This reply may refer to a file. " : ""}
          {suggested || count ? "After saving, check each file or confirm that none adds terms." :
            "Have a PDF or photo? Choose how many files to review after saving."}</span>
      </label>}
      <div className="mail-or"><span>or</span></div>
      <label className="field"><span><FileUp size={16}/> Import saved emails for any dealer</span>
        <input disabled={busy || !!text.trim()} type="file" accept=".eml,message/rfc822" multiple onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) void run(() => add(files));
        }}/>
      </label>
      <p className="hint">Up to 12 emails and 8 MB combined. We save the text and contact details in this browser. Supported files stay available temporarily on this page. Choose one to read it. The app server checks saved text using rules. No AI request is made.</p>
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button disabled={busy} className="btn ghost" onClick={leave}>Cancel</button>
      <button disabled={busy || !text.trim()} className="btn primary" onClick={() => void run(() => add())}>Save reply</button>
    </footer>
  </Modal>;
}

export function batchText({ added, duplicates, held }: { added: number; duplicates: number; held: number },
  empty = "No new mail.") {
  const items = [added && (added === 1 ? "1 new reply" : added + " new replies"),
    held && held + " held for review", duplicates && (duplicates === 1 ? "1 duplicate skipped" : duplicates + " duplicates skipped")];
  return items.filter(Boolean).join(" · ") || empty;
}

const heldReasons: Record<Held["reason"], string> = {
  stranger: "The sender isn’t a saved dealer.",
  redirect: "Reply-To points to a different address.",
  conflict: "Two messages share an ID but their contents differ.",
  older: "The date on this email is earlier than another reply.",
  headers: "Check the sender and addresses on the original message.",
  identity: "This appears to reference a different conversation.",
  unreadable: "This message was too large or unreadable. Review it in your mail app.",
  bounce: "This may be a delivery failure. Verify the original submission in your mailbox.",
};

type HeldProps = Omit<Props, "save"> & {
  items: Held[]; visit: (id: string) => void; api?: PrivateMailbox;
  save: (next: Plan, files?: FileBatch) => Promise<Plan>; notice: (text: string) => void;
  unlock: (api: PrivateMailbox, candidate: Plan) => Promise<void>;
};

export function HeldMail(props: HeldProps) {
  const [selected, setSelected] = useState(props.items[0].message.id);
  const [unlocking, unlock] = useState(false);
  if (unlocking) return <Connect plan={props.plan} close={() => unlock(false)} unlock={props.unlock}/>;
  const index = Math.max(0, props.items.findIndex((h) => h.message.id === selected));
  const item = props.items[index];
  return <CheckHeld {...props} key={item.message.id} index={index} openUnlock={() => unlock(true)}
    next={() => setSelected(props.items[(index + 1) % props.items.length].message.id)}/>;
}

function CheckHeld({ plan, items, index, next, visit, save, close, api, notice, openUnlock }: HeldProps & {
  index: number; next: () => void; openUnlock: () => void;
}) {
  const { busy, error, run } = useMailTask();
  const [verified, setVerified] = useState(false);
  const [revision] = useState(plan.revision);
  const stale = plan.revision !== revision;
  const item = items[index];
  const mail = item.message;
  const match = matchSuggestion(plan, item);
  const large = mail.large;
  const issue = mail.incomplete?.problem;
  const unreadable = item.reason === "unreadable";
  const label = large ? "Large email · " + (large.size / 1_000_000).toFixed(1) + " MB" :
    issue === "unavailable" ? "Your provider couldn’t return this email." :
    issue === "incomplete" ? "Your provider returned an incomplete email." :
    issue === "format" ? "The app couldn’t safely read this email." : heldReasons[item.reason];
  const box = mailbox(plan);
  const affected = plan.listings.filter((car) => item.reason === "unreadable" || affectsCar(plan, mail, car));
  const available = (large?.headerKey && large.size <= 8_000_000 || mail.incomplete?.headerKey) &&
    box.mode === "connected" &&
    !!mail.position && mail.position.validity === box.cursor?.validity && mail.position.uid <= box.cursor.uid;
  const prices = affected.length > 0 && <div className="mail-warning stack">
    <strong>{affected.length === 1 ? "Price on hold" : "Prices on hold"}</strong>
    {affected.map((car) => <SavedTerms key={car.offer.id} car={car}/>)}
    <p>Verify the sender and terms independently. Update any changed offer before setting this aside.</p>
  </div>;
  return <Modal title="Check this message" eyebrow={"Held separately · " + (index + 1) + " of " + items.length}
    onClose={close} busy={busy}>
    <div className="modal-body stack">
      {items.length > 1 && <button className="text-btn" disabled={busy} onClick={next}>Next held message</button>}
      <p><strong>{label}</strong></p>
      <div className="mail-meta">
        <div><span>From</span><b>{mail.sender || "Unverified sender"}</b></div>
        {mail.replyTo && <div><span>Reply-To</span><b>{mail.replyTo}</b></div>}
        {mail.date && <div><span>Dated</span><b>{dateTimeText(mail.date)}</b></div>}
        <div><span>Subject</span><b>{mail.subject || "No subject"}</b></div>
        {unreadable && mail.position && <div><span>Inbox ID</span><b>{mail.position.validity} / {mail.position.uid}</b></div>}
      </div>
      {!unreadable && prices}
      {mail.body && <MailText label="Held email text">{mail.body}</MailText>}
      {mail.alternative && <MailText label="Other version of held mail">{mail.alternative}</MailText>}
      {!!mail.attachments && <p className="hint">{mail.attachments === 1 ? "One attachment" : mail.attachments + " attachments"}. Check the original before using this message.</p>}
      {unreadable ? <>
        <p>{large ? "Only the header was checked." : "No usable copy was saved."} The sender is unverified.
          Prices and outreach are on hold.</p>
        {!available ? <p>{large && large.size > 8_000_000 ? "This email exceeds 8 MB. " : ""}
          Open it in your mail app. Add any changed terms or contact instructions to the right conversation first.</p>
          : box.more ? <p>Finish checking the remaining mail first.</p>
          : !api ? <div><button type="button" className="btn primary" onClick={openUnlock}>
            <LockKeyhole/>Unlock to read
          </button></div>
          : <section className="inset stack">
            <p>Read just this message and its attachments. The text is saved in this browser. You choose which files to open.</p>
            <div><button type="button" className="btn primary" disabled={busy || stale} onClick={() => void run(async () => {
              setVerified(false);
              const batch = await api.readHeld(plan, mail.id);
              await save(batch.plan, batch.files);
              close();
              notice(batchText(batch));
              if (batch.listing) visit(batch.listing);
            })}>{busy ? "Reading…" : large ? "Read this email" : "Retry this email"}</button></div>
          </section>}
        {error && <Alert>{error}</Alert>}
        {prices}
        <label className="check-field"><input type="checkbox" disabled={busy || stale} checked={verified}
          onChange={(e) => setVerified(e.target.checked)}/>
          <span>I checked it in my mail app. Nothing here changes my offers or who I can contact.</span></label>
      </> : match ? <section className="mail-warning stack">
        <strong>Could this be from {match.dealer}?</strong>
        <p>{match.vehicle} · {match.reference}</p>
        <p>Verify the sender and latest terms using the dealer’s published contact details.
          Filing pauses the old price for review. Future drafts still go to <b>{match.recipient}</b>.</p>
        <label className="check-field">
          <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)}/>
          <span>I independently verified this sender and car. File this as the latest reply.</span>
        </label>
        <button disabled={busy || stale || !verified} className="btn primary" onClick={() => void run(async () => {
          await save(matchHeld(plan, mail.id, match.listingId));
          close();
          visit(match.listingId);
        })}>File for review</button>
      </section> : mail.decision === "superseded" ? <p>
        This earlier message is here for reference. Check the latest original before using any price.
      </p> : <p>Verify this independently. If it changes an offer, paste the verified terms into the right conversation first.</p>}
      {!unreadable && <p className="hint">Only keep this aside if it has no effect on your offers.
        {mail.decision !== "superseded" && " Previous prices can return to the comparison."}</p>}
      {stale && <Alert>This inbox has changed. Close this message and check the latest copy.</Alert>}
      {!unreadable && error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={busy} onClick={close}>Decide later</button>
      <button className="btn ghost" disabled={busy || stale || unreadable && !verified} onClick={() => void run(async () => {
        await save(dismissHeld(plan, mail.id)); close();
      })}>Keep aside</button>
    </footer>
  </Modal>;
}

export function Connect({ plan, close, unlock }: { plan: Plan; close: () => void;
  unlock: (api: PrivateMailbox, candidate: Plan) => Promise<void>;
}) {
  const configured = useQuery({
    queryKey: ["shopping-connector"], queryFn: hasConnector, retry: false, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: "always",
  });
  const { busy, error, run } = useMailTask();
  const box = mailbox(plan);
  const first = box.mode === "manual";
  const checking = configured.isFetching || configured.isPending;
  const ready = !checking && !configured.isError && configured.data && mailAllowed();
  return <Modal title={first ? "Connect a dedicated mailbox" : "Unlock this inbox"} eyebrow={box.address}
    onClose={close} busy={busy}>
    <form onSubmit={(e) => {
      e.preventDefault();
      const key = new FormData(e.currentTarget).get("owner");
      void run(async () => {
        if (!ready || typeof key !== "string" || !addressSchema.safeParse(box.address).success) return;
        const candidate = changeBox(plan, { mode: "connected" });
        await unlock(privateMailbox(candidate, key.trim()), candidate);
        close();
      });
    }}>
      <div className="modal-body stack">
        <p><strong>Use a separate mailbox just for this purchase.</strong> Checking mail passes the entire Inbox through your private server in batches, including attachments and messages from unfamiliar senders.</p>
        <p>Message text and addresses are saved in this browser and included in your purchase backups. The app server checks quotes and keeps submission records. Each send needs your approval.</p>
        {checking ? <p role="status">Checking server settings…</p> : ready ? <>
          <label className="field">Private inbox key
            <input type="password" name="owner" required minLength={32} autoComplete="off"/>
          </label>
          <p className="hint">Use the access key from your private installation. Never enter an email password here. Leaving the inbox locks the connection.</p>
          {first && <label className="check-field">
            <input required type="checkbox"/><span>I own {box.address} and want to pair it with this purchase only.</span>
          </label>}
        </> : <MailSetup allowed={mailAllowed()} unavailable={configured.isError} retry={() => void configured.refetch()}/>}
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button type="button" disabled={busy} className="btn ghost" onClick={close}>{ready ? "Cancel" : "Done"}</button>
        {ready && <button type="submit" disabled={busy} className="btn primary">
          {first ? <ShieldCheck/> : <LockKeyhole/>}{first ? "Pair mailbox" : "Unlock inbox"}
        </button>}
      </footer>
    </form>
  </Modal>;
}
