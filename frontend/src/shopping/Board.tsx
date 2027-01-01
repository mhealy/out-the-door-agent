import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MakeRoom, MailSpace } from "./MakeRoom";
import { MailText } from "./MailText";
import { Link } from "react-router";
import {
  ArrowRight, ChevronRight, CircleAlert, Columns3, Inbox, LockKeyhole, MailCheck,
  MailPlus, Pause, Play, Plus, RefreshCw, ShieldCheck, Square, Unplug, X,
} from "lucide-react";
import { Alert, dateTimeText, Modal, money } from "../garage/ui";
import { pendingRestriction } from "./replyHistory";
import { sameDealer } from "../garage/identity";
import { waitingInGarage } from "../garage/outreach";
import type { Listing, Plan } from "../garage/model";
import type { Report } from "../garage/api";
import { uncheckedMail, type Thread } from "./schema";
import type { Decision } from "./review";
import { cashSummary, draftQueue, needsAttention, nextDecision, sellerStatus, type CashSummary } from "./attention";
import { BackupPanel } from "./BackupPanel";
import { DraftReview } from "./DraftReview";
import { DealerBrief } from "./DealerBrief";
import { buildBrief } from "./brief";
import { comparisonName } from "./priceLabels";
import { dateOfPrice, priceAge } from "../garage/priceDate";
import { useReadings } from "./useReadings";
import {
  actionableHolds, awaiting, closeSeller, mailbox, markWithdrawn, matchingCar, needsDealerText,
  pause, pending, reopenHeld, resume, stop, unresolved,
} from "./workflow";
import { AddDealer, AddReply, batchText, Connect, HeldMail } from "./Contacts";
import { type Command, type PrivateMailbox, type Save, failedCheck, MailError, maxBatches, refreshMailbox, withControls } from "./connector";
import { Shortlist } from "./ContactList";
import { AddressEdit } from "./AddressEdit";
import { PriceNotices, SavedTerms } from "./PriceNotices";
import { Conversation } from "./Conversation";
import type { FileBatch } from "./documents";
import { useMailTask } from "./tasks";

type Props = {
  addText: (item: Listing) => void;
  reviewPrice: (id: string) => void;
  plan: Plan; report?: Report; save: Save; picker: ReactNode;
  focus: string | null; visit: (id: string) => void; affected: string[]; retryCompare?: () => void;
};

type Panel = "space" | "dealer" | "several" | "reply" | "held" | "unlock" | "stop" | "close" | "retire" | "drafts" | "brief";

function DealerButton({ thread, plan, active, open, decision, error, summary, showAddress }: {
  summary: CashSummary; showAddress: boolean;
  thread: Thread; plan: Plan; active: boolean; open: () => void; decision?: Decision; error: boolean;
}) {
  const status = error && !thread.closed && !thread.readOnly && !pendingRestriction(plan, thread) ? "Retry check" : sellerStatus(plan, thread, decision, summary);
  const name = thread.dealer.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const color = thread.dealer.charCodeAt(0) % 4;
  const flag = needsAttention(plan, thread, summary);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const item = button.current;
    const rail = item?.parentElement;
    if (!active || !item || !rail || rail.clientWidth >= rail.scrollWidth) return;
    // Move just the horizontal list, without scrolling the full page on load.
    const middle = item.offsetLeft + item.offsetWidth / 2;
    rail.scrollLeft = middle - rail.clientWidth / 2;
  }, [active, status, plan.shopping?.threads.length]);
  return <button ref={button} className={"mail-dealer" + (active ? " current" : "")}
    aria-pressed={active} onClick={open}>
    <span className={"mail-monogram tone-" + color} aria-hidden>{name}</span>
    <span><b><span className="sr-only">Open </span>{thread.dealer}</b>
      <small>{active && <ArrowRight className="mail-selected" size={14} strokeWidth={3} aria-hidden/>}
        {thread.reference}</small>
      {showAddress && <small><bdi>{thread.recipient}</bdi></small>}
      <span className={"mail-state" + (flag ? " attention" : "")}>{status}</span>
    </span><ChevronRight size={17} aria-hidden/>
  </button>;
}

function ComparisonLink({ plan, summary, asOf, loading, retry, children }: {
  children?: ReactNode;
  plan: Plan; summary: CashSummary; asOf?: string; loading: boolean; retry?: () => void;
}) {
  const { best, ranked, gap } = summary;
  return <div className="mail-comparison">
    <div><span className="mail-eyebrow"><Columns3 size={15}/>Cash comparison</span>
      {uncheckedMail(mailbox(plan)) ? <p>No current cash offers. Prices are on hold until the mail check finishes.</p>
        : retry ? <>
        <p>Couldn’t check the saved prices.</p>
        <button className="text-btn" onClick={retry}>Retry comparison</button>
      </> : best ? <>
        <strong>{money(best.check.calculated_total)}</strong>
        <p>{ranked.length === 1 ? "One reviewed price" : gap?.difference === 0 ? "Tied for lowest" :
          "Lowest of " + ranked.length} · {comparisonName(plan, best)}</p>
        {!best.check.valid_through && <p>{priceAge(dateOfPrice(plan, best), asOf)}. Check expiry.</p>}
        {gap && !!gap.difference && <p>{gap.caution ? "Check the vehicles before comparing totals." :
          money(gap.difference / 100) + " below " + comparisonName(plan, gap.higher) + "."}</p>}
      </> : <p>{loading ? "Checking saved prices…" : "No current cash offers yet. Check a written price to add it here."}</p>}
    </div>
    {children}
    <Link className="text-btn" to={"/compare?plan=" + plan.id}>Compare offers <ArrowRight/></Link>
  </div>;
}

function CheckHold({ plan, locked, busy }: { plan: Plan; locked: boolean; busy: boolean }) {
  const box = mailbox(plan);
  if (!uncheckedMail(box)) return null;
  if (box.mode === "copy") return <p className="mail-warning">
    This backup was made before all mail was checked. Finish checking in the original browser.
  </p>;
  if (!box.checkIssue) return <p className="mail-warning">
    {(locked ? "Unlock and check " : "Check ") + (box.more ? "the rest of your mail" : "your mailbox") +
      " before relying on prices or sending a message."}
  </p>;
  const saved = plan.listings.filter((car) => car.offer.quote?.claimed_otd != null)
    .map((car) => <SavedTerms key={car.offer.id} car={car}/>);
  return <section aria-label="Saved prices on hold" className="mail-warning mail-check-hold stack">
    <div role="status">
      <b>{busy ? "Checking mail…" : box.checkIssue === "mailbox_changed" ? "Inbox reset" : "Inbox unavailable"} · Prices on hold</b>
      {!busy && <p>{new MailError(box.checkIssue).message}</p>}
    </div>
    <p>Saved prices may have changed. Finish checking mail before comparing or contacting dealers.</p>
    {saved.length <= 2 ? saved : <details><summary>View {saved.length} saved totals</summary>{saved}</details>}
  </section>;
}

function MissingText({ plan, affected, addText, disabled }: Pick<Props, "plan" | "affected" | "addText"> & { disabled: boolean }) {
  const missing = plan.listings.filter((item) => needsDealerText(item) && !affected.includes(item.offer.id));
  if (!missing.length) return null;
  const actions = missing.map((item) => <button key={item.offer.id} className="text-btn" disabled={disabled}
    onClick={() => addText(item)}>Add dealer text · {item.dealer} · {item.offer.reference || item.vehicle} <ArrowRight/></button>);
  return <div className="mail-missing">
    {missing.length === 1 ? actions : <details>
      <summary>{missing.length} prices need dealer text</summary>
      {actions}
    </details>}
  </div>;
}

export function Board({ plan, report, affected, retryCompare, save, picker, focus, visit: select, addText, reviewPrice }: Props) {
  const box = mailbox(plan);
  const { threads } = box;
  const duplicates = threads.map((thread) => threads.some((other) => other !== thread &&
    other.reference === thread.reference && sameDealer(other, thread)));
  const readings = useReadings(plan);
  const summary = cashSummary(plan, report?.results, affected);
  const practice = box.mode === "practice";
  const connected = box.mode === "connected";
  const [start] = useState(() => (threads.find(unresolved) ?? threads.find((t) => needsAttention(plan, t, summary)))?.listingId);
  const open = threads.find((t) => t.listingId === (focus || start)) || threads[0];
  const chosen = !!focus && !threads.some((t) => t.listingId === focus) && plan.listings.some((v) => v.offer.id === focus);
  const [panel, show] = useState<Panel | undefined>(() => chosen && !practice && box.phase === "active" ? "dealer" : undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const [destination, target] = useState("");
  function visit(id: string) {
    reportNotice("");
    target(id);
    select(id);
  }

  // Wait for both the route change and the native dialog's focus restoration.
  // Background price checks or newly arrived mail must never steal focus.
  useLayoutEffect(() => {
    const node = heading.current;
    if (!destination || destination !== open?.listingId || !node || panel) return;
    target("");
    node.focus({ preventScroll: true });
    const position = node.getBoundingClientRect();
    if (position.top < 16 || position.bottom > window.innerHeight * .65) {
      node.scrollIntoView({ block: "center" });
    }
  }, [destination, open?.listingId, panel]);

  const [snapshot, remember] = useState(plan.revision);
  const [connection, setConnection] = useState<{ api: PrivateMailbox; canSend: boolean }>();
  // At most one file-bearing batch in memory. No binary data in IndexedDB,
  // React Query, downloaded backups, global caches or subsequent purchases.
  const [files, stage] = useState<FileBatch>(new Map());
  const lock = () => { setConnection(undefined); stage(new Map()); reportNotice(""); };
  const api = connection?.api;
  const locked = connected && !api;
  const [notice, reportNotice] = useState("");
  const [unsynced, setUnsynced] = useState(false);
  const checking = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ page: number; stopping?: boolean }>();
  useEffect(() => () => checking.current?.abort(), []);
  const { error, setError, run, busy } = useMailTask();
  const held = actionableHolds(box);
  const attention = threads.filter((t) => needsAttention(plan, t, summary)).length;
  const waiting = threads.filter((t) => !t.closed && !t.readOnly && !pendingRestriction(plan, t) && matchingCar(plan, t) &&
    (awaiting(t) || waitingInGarage(matchingCar(plan, t), t))).length;
  const drafts = draftQueue(plan, readings.map(({ reading }) => reading));
  const canAdd = !practice && box.phase === "active" && threads.length < 25 &&
    (plan.listings.length < 25 || plan.listings.some((car) => !threads.some((t) => t.listingId === car.offer.id)));
  const next = open && nextDecision(plan, open, summary);
  const confirmPanel = panel === "stop" || panel === "close" || panel === "retire";

  const present = (name: Panel) => {
    reportNotice("");
    setError("");
    remember(plan.revision);
    show(name);
  };
  const close = () => { show(undefined); setError(""); };
  const common = { plan, save, close };

  async function unlock(client: PrivateMailbox, candidate: Plan) {
    try {
      const current = await client.syncStops(candidate, connected ? await client.status() : await client.connect());
      await save(withControls(candidate, current));
      setUnsynced(false);
      setConnection({ api: client, canSend: current.send_enabled });
    } catch (error) {
      const held = failedCheck(plan, error);
      if (held !== plan) await save(held);
      throw error;
    }
    if (panel !== "held") reportNotice("Mailbox unlocked on this page. Choose Check mail to read replies.");
  }

  function control(action: Command, retire = false) {
    reportNotice("");
    void run(async () => {
      if (confirmPanel && snapshot !== plan.revision) throw new Error("This purchase changed. Close this dialog and review the latest version.");
      let next: Plan;
      if (action === "pause") next = pause(plan);
      else if (action === "resume") next = resume(plan);
      else if (action === "stop") next = stop(plan);
      else next = retire ? markWithdrawn(plan, open.listingId, pending(open)!.id) : closeSeller(plan, open.listingId);
      if (connected) {
        if (!api) throw new MailError("owner_required");
        next = withControls(next, action === "close"
          ? await api.control(action, open.listingId, open.recipient) : await api.control(action));
      }
      await save(next);
      close();
    });
  }

  async function saveIncoming(next: Plan, incoming?: FileBatch, previous = plan) {
    // Keep the evidence and local stop even if the server is unavailable.
    const saved = await save(next);
    if (incoming?.size) stage(incoming);
    if (api && mailbox(saved).threads.some((t) => t.closed &&
      !mailbox(previous).threads.find((prior) => prior.listingId === t.listingId)?.closed)) {
      try {
        await api.syncStops(saved, await api.status());
      } catch {
        setUnsynced(true);
        checking.current?.abort();
        lock();
      }
    }
    return saved;
  }

  function checkMail() {
    void run(async () => {
      if (!api) return;
      const controller = new AbortController();
      checking.current = controller;
      reportNotice("");
      try {
        const result = await refreshMailbox(plan, {
          api, signal: controller.signal, save: saveIncoming,
          access: (status) => setConnection({ api, canSend: status.send_enabled }),
          progress: (page) => setProgress({ page }),
        });
        const counts = batchText(result, "No new mail. Only the Inbox was checked. Look in spam and other folders for missing replies.");
        reportNotice(result.more
          ? (result.added + result.held + result.duplicates ? counts + ". " : "") + "More mail to check."
          : counts);
      } catch (error) {
        if (error instanceof MailError && error.code === "owner_required") lock();
        throw error;
      } finally {
        checking.current = null;
        setProgress(undefined);
      }
    });
  }

  const addButton = canAdd && <button className="text-btn" disabled={busy} onClick={() => present("dealer")}>
    <Plus/>Add dealer
  </button>;
  return <section className={"mail-page mail-board" + (practice ? " training" : "")}>
    <header className="mail-heading">
      <h1>Shopping inbox</h1>
      {picker}
    </header>
    <section className="mail-account" aria-label="Shopping account">
      <div className="mail-source">
        <div className="mail-symbol">{connected ? <MailCheck/> : <Inbox/>}</div>
        <div>
          <b>{box.address}</b>{" "}
          <AddressEdit plan={plan} disabled={busy} save={save} notice={reportNotice}/>
          <p>{practice ? "Practice · No real email" : connected ? locked ? "Mailbox locked" : connection?.canSend ?
            "Connected · Approval required" : "Connected · Read only" : box.mode === "copy" ? "Restored mail history" :
              "Saved emails & drafts"} · ZIP {box.zip}</p>
          {box.checkedAt && <p>Last completed check {dateTimeText(box.checkedAt)}</p>}
          {connected && <p>Inbox only · Look in spam and other folders for missing replies.</p>}
        </div>
      </div>
      <div className="button-line">
        {connected && api && <>
          <button className="btn primary" disabled={busy} onClick={checkMail}><RefreshCw size={16}/>
            {box.checkIssue === "mailbox_changed" ? "Recheck from start" :
              box.checkIssue ? "Retry mail check" : box.more ? "Check next batch" : "Check mail"}</button>
          <button className="text-btn" disabled={busy} onClick={lock}><LockKeyhole/>Lock</button>
        </>}
        {(locked || box.mode === "manual" && box.phase !== "stopped") &&
          <button className="btn ghost" disabled={busy} onClick={() => present("unlock")}><Unplug/>{locked ? "Unlock inbox" : "Connect mailbox"}</button>}
        {box.phase !== "stopped" ? <>
          {box.phase === "paused" ?
            <button className="text-btn" disabled={busy || locked} onClick={() => control("resume")}><Play/>Resume outreach</button> :
            <button className="text-btn" disabled={busy || locked} onClick={() => control("pause")}><Pause/>Pause outreach</button>}
          <button className="text-btn" disabled={busy || locked} onClick={() => present("stop")}><Square/>End outreach</button>
        </> : <span className="mail-state">Outreach ended</span>}
      </div>
    </section>
    {practice && <p className="mail-brief">
      <ShieldCheck size={17}/><span><b>Practice week</b> · Try each request, check the replies, then compare. Every simulated send reveals a fictional response.</span>
    </p>}
    {box.phase === "paused" && <p className="mail-warning">Outreach is paused for all dealers. You can still review incoming mail.</p>}
    {unsynced && <Alert>Mail saved. A contact stop is saved only in this browser. Unlock to retry syncing it to the server.</Alert>}
    <CheckHold plan={plan} locked={locked} busy={!!checking.current}/>
    <MailSpace box={box} busy={busy} open={() => present("space")}/>
    {held.length > 0 && <div className="mail-warning mail-hold">
      <span><CircleAlert size={17}/> {held.length === 1 ? "One message needs a closer look." : held.length + " messages need a closer look."}</span>
      <button className="btn ghost" disabled={busy} onClick={() => present("held")}>Review held mail</button>
    </div>}
    {plan.listings.filter((car) => !threads.some((t) => matchingCar(plan, t) === car)).map((car) =>
      <PriceNotices key={car.offer.id + plan.revision} plan={plan} car={car} save={save} disabled={busy}/>)}
    {!!error && !panel && (!box.checkIssue || error !== new MailError(box.checkIssue).message) && <Alert>{error}</Alert>}
    {busy && !panel && (progress ? <div className="button-line">
      <span role="status" className="hint">{progress.stopping ? "Finishing this batch…" :
        "Checking mail · Batch " + progress.page + " of up to " + maxBatches}</span>
      {progress.page < maxBatches && !progress.stopping && <button className="text-btn" onClick={() => {
        checking.current?.abort();
        setProgress({ ...progress, stopping: true });
      }}>Stop after this batch</button>}
    </div> : <p role="status" className="hint">Updating your inbox…</p>)}
    {notice && <div className="mail-toast">
      <p role="status">{notice}</p>
      <button className="icon-btn" onClick={() => reportNotice("")} aria-label="Dismiss inbox notice"><X size={18}/></button>
    </div>}
    {!open ? <section className="mail-card mail-empty stack">
      <div className="mail-symbol"><MailPlus/></div>
      <h2>Add your first dealer</h2>
      <p>Choose a saved car or enter the listing details. You’ll get a request for the full cash price to review.</p>
      {canAdd && <div className="button-line contact-choices">
        {addButton}
        <button className="btn ghost" disabled={busy} onClick={() => present("several")}>Add several dealers</button>
      </div>}
      <MissingText plan={plan} affected={affected} addText={addText} disabled={busy}/>
      <Link className="text-btn" to={"/search?plan=" + plan.id}>Find cars <ArrowRight/></Link>
    </section> : <div className="mail-grid">
      <div className="mail-side">
        <section className="mail-card mail-list" aria-label="Dealer conversations">
          <header><h2>Dealers <span>{threads.length}</span></h2>
            <button className="text-btn" disabled={busy} onClick={() => present("brief")}>View brief</button>
            {addButton}
          </header>
          <div className="mail-counts">
            {attention ? attention + " to review · " : ""}{waiting ? waiting + " waiting · " : ""}
            {box.phase !== "active" ? "Outreach " + box.phase : drafts.length > 1 && !locked ?
              <button className="text-btn" disabled={busy} onClick={() => present("drafts")}>
                Review {drafts.length} drafts <ArrowRight/>
              </button> : drafts.length + (drafts.length === 1 ? " draft ready" : " drafts ready")}
          </div>
          <div className={"mail-rail" + (threads.length <= 3 && !duplicates.some(Boolean) ? " compact" : "")}>
            {threads.map((thread, i) => <DealerButton key={thread.listingId} thread={thread} summary={summary}
              showAddress={duplicates[i]} decision={readings[i].decision} error={!!readings[i].error}
              active={thread === open} plan={plan} open={() => visit(thread.listingId)}/>)}
          </div>
        </section>
        <ComparisonLink plan={plan} summary={summary} asOf={report?.as_of} loading={!report} retry={retryCompare}>
          <MissingText plan={plan} affected={affected} addText={addText} disabled={busy}/>
        </ComparisonLink>
      </div>
      <Conversation key={open.listingId} heading={heading} visit={visit} plan={plan} files={files} saveIncoming={saveIncoming} thread={open} api={api} canSend={!!connection?.canSend}
        summary={summary} checking={!report && !retryCompare} nextReview={!!next && needsAttention(plan, next, summary)}
        save={save} notice={reportNotice} add={() => present("reply")} unlock={() => present("unlock")} busy={busy}
        end={(retire) => present(retire ? "retire" : "close")} next={next ? () => visit(next.listingId) : undefined}/>
    </div>}
    {box.held.some((h) => h.dismissed) && <details className="mail-card mail-held-list">
      <summary>Messages kept aside</summary>
      {box.held.filter((h) => h.dismissed).map(({ message }) => <details key={message.id}>
        <summary>{message.sender} · {message.subject}</summary>
        <MailText label="Message to review">{message.body || "Open this message in your original mailbox."}</MailText>
        <button className="text-btn" disabled={busy} onClick={() => void run(async () => {
          await save(reopenHeld(plan, message.id));
          reportNotice("Message reopened. Check held mail before relying on these prices.");
        })}>Review held message again</button>
      </details>)}
    </details>}
    <BackupPanel key={plan.revision} plan={plan} disabled={busy}/>
    {panel === "space" && <MakeRoom {...common} notice={reportNotice}/>}
    {panel === "dealer" && <AddDealer {...common} focus={focus} visit={visit} several={() => present("several")}/>}
    {panel === "several" && <Shortlist {...common} visit={visit}/>}
    {panel === "brief" && <DealerBrief brief={buildBrief(plan, summary, readings.map((item) => item.reading), report?.as_of)}
      checking={(!report && !retryCompare) || readings.some((item) => item.loading)}
      close={close} visit={visit} reviewPrice={reviewPrice} held={() => present("held")}/>}
    {panel === "drafts" && <DraftReview {...common} visit={visit} items={drafts} notice={reportNotice}
      api={api} canSend={!!connection?.canSend}/>}
    {panel === "reply" && open && <AddReply {...common} save={saveIncoming} thread={open} notice={reportNotice}/>}
    {panel === "held" && held[0] && <HeldMail {...common} save={saveIncoming} items={held}
      api={api} unlock={unlock} notice={reportNotice} visit={visit}/>}
    {panel === "unlock" && <Connect plan={plan} close={close} unlock={unlock}/>}
    {confirmPanel && <Modal title={panel === "stop" ? "End all outreach?" : panel === "retire" ? "Retire this offer?" : "Stop contacting this seller?"}
      eyebrow={panel === "stop" ? plan.name : open.dealer} busy={busy} onClose={close}>
      <div className="modal-body stack">
        {panel !== "stop" && <p className="mail-target">
          <b>{open.vehicle} · {open.reference}</b><br/><bdi>{open.recipient}</bdi>
        </p>}
        <p>{panel === "stop" ? "This permanently ends new drafts and submissions for this purchase. To take a break, use Pause instead."
          : panel === "retire" ? "This closes contact and moves the offer to Archived offers in My garage. Its price stays out of comparison, even if you restore it."
          : "This permanently stops new requests to this address for this purchase. You’ll keep the price and correspondence. To take a break from all dealers, use Pause outreach."}</p>
        <p>This cannot recall a message already being submitted or stop a draft in another mail app.</p>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn danger" disabled={busy} onClick={() => control(panel === "stop" ? "stop" : "close", panel === "retire")}>
          {panel === "stop" ? "End all outreach" : panel === "retire" ? "Retire and stop" : "Confirm stop"}
        </button>
      </footer>
    </Modal>}
  </section>;
}
