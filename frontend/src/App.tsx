import { Activity, useEffect, useState, type ReactNode } from "react";
import { replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { createBrowserRouter, createHashRouter, Link, NavLink, Navigate, useLocation, useNavigate } from "react-router";
import {
  Calculator, CarFront, ChevronDown, CircleHelp, Columns3, LayoutDashboard,
  Download, FolderOpen, Inbox as InboxIcon, Mail, Plus, Route, Search, ShieldCheck,
} from "lucide-react";

import { onDemand } from "./garage/onDemand";
import { compare, getExample } from "./garage/api";
import { independentLoans } from "./garage/linkedChanges";
import { reviewBasis } from "./garage/continuity";
import { useReplyReview } from "./garage/useReplyReview";
import { savedFromInbox } from "./garage/pendingReplies";
import type { Incoming } from "./garage/incoming";
import { useCalendarDay } from "./garage/useCalendarDay";
import { markUrl, portable } from "./garage/edition";
import { backup, download, forget, loadLibrary, remember, rememberedPlan, save, type Library } from "./garage/library";
import { blankPlan, exampleId, type Plan } from "./garage/model";
import type { CommitOptions } from "./garage/actions";
import { eligibleTotal, GarageContext, useOfferView, type Garage, type Panel } from "./garage/workspace";
import { VisitMemory } from "./garage/VisitMemory";
import { Alert, Pending, useModalNavigation } from "./garage/ui";
import { CheckIntro, Overview } from "./garage/Overview";
import { PurchaseDialogs } from "./garage/PurchaseDialogs";
import { SavedOffers } from "./garage/SavedOffers";

const AgentDemo = portable ? null : onDemand("agent demo", () => import("./AgentDemo"));
const FindCars = portable ? null : onDemand("car search", () => import("./search/FindCars"));
const ShoppingInbox = portable ? null : onDemand("shopping inbox", () => import("./shopping/ShoppingInbox"));
const ReplyReminder = onDemand("reply reminder", () => import("./garage/ReplyReminder"));
const Comparison = onDemand("comparison", () => import("./garage/Comparison"));
const Financing = onDemand("financing", () => import("./garage/Financing"));
const LoanContract = onDemand("loan contract", () => import("./garage/LoanContract"));
const TradeComparison = onDemand("trade comparison", () => import("./garage/TradeComparison"));
const FinanceDiscount = onDemand("dealer discount", () => import("./garage/FinanceDiscount"));
const DealerVisit = onDemand("dealer visit", () => import("./garage/DealerVisit"));
const QuickCheck = onDemand("quote check", () => import("./garage/QuickCheck"));
const Inbox = onDemand("inbox", () => import("./garage/Inbox"));
const ArchiveDialog = onDemand("archive", () => import("./garage/ArchiveDialog"));
const OfferEditor = onDemand("offer editor", () => import("./garage/OfferEditor"));
const OfferDetails = onDemand("offer", () => import("./garage/OfferDetails"));

const pages = [
  { path: "/", name: "Overview", icon: LayoutDashboard },
  ...(portable ? [] : [{ path: "/search", name: "Find cars", icon: Search }]),
  ...(portable ? [] : [{ path: "/inbox", name: "Shopping inbox", icon: Mail }]),
  { path: "/compare", name: "Compare", icon: Columns3 },
  { path: "/financing", name: "Financing", icon: Calculator },
  ...(portable ? [] : [{ path: "/agent", name: "Agent demo", icon: Route }]),
];
const libraryKey = ["my-purchases"] as const;

function useReviewRevision(plan?: Plan) {
  const [previous, remember] = useState(() => reviewBasis(plan));
  const current = reviewBasis(plan, previous);
  if (previous !== current) remember(current);
  return current?.revision;
}

// Keep each checked plan paired with its own results. During a refresh,
// Activity pauses form effects (including open dialogs) and makes old
// conclusions unavailable. A failed retry can still recover the inputs.
// The parent keys this boundary by purchase and page, never by revision.
function CheckedPage({ current, failure, children }: {
  current: Garage | null; failure: boolean; children: ReactNode;
}) {
  const [last, keep] = useState(current);
  if (current && (current.plan !== last?.plan || current.report !== last?.report)) keep(current);
  const view = current ?? last;
  if (!view) return failure ? null :
    <Pending>{portable ? "Starting private checks on this device…" : "Loading…"}</Pending>;
  return <>
    {!current && !failure && <Pending>Rechecking current offers…</Pending>}
    <Activity mode={current ? "visible" : "hidden"}>
      <GarageContext.Provider value={view}>
        {children}
      </GarageContext.Provider>
    </Activity>
  </>;
}

function Workspace() {
  useModalNavigation();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const params = new URLSearchParams(search);
  const isTrade = pathname === "/financing/trade";
  const isContract = pathname === "/financing/contract";
  const isDiscount = pathname === "/financing/discount";
  const isAgent = !portable && (pathname === "/agent" || !!params.get("purchase"));
  const isSearch = !portable && !isAgent && pathname === "/search";
  const isMail = !portable && !isAgent && pathname === "/inbox";
  const [panel, show] = useState<Panel | null>(null);
  const [inbox, setInbox] = useState<Incoming[]>([]);
  const openInbox = () => show({ kind: "inbox" });
  const [notice, notify] = useState("");
  const [remembered, setRemembered] = useState(rememberedPlan);
  const library = useQuery({
    queryKey: libraryKey, queryFn: loadLibrary, retry: false, staleTime: 0,
    enabled: !isAgent || panel?.kind === "library",
  });
  const plans = library.data?.plans ?? [];
  const unreadable = library.data?.unreadable ?? 0;
  const [copies, setCopies] = useState<Record<string, number>>({});
  const needCopy = portable ? plans.filter((item) => copies[item.id] !== item.revision) : [];
  const unsaved = needCopy.length > 0;
  useEffect(() => {
    if (!unsaved && !inbox.length) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, inbox.length]);

  function exportPlan(item: Plan) {
    const filename = `outthedoor-${item.updated.slice(0, 10)}-${item.id.slice(0, 8)}.json`;
    download(backup(item), filename, "application/json");
    if (portable) {
      setCopies((current) => ({ ...current, [item.id]: item.revision }));
      notify("Check your downloads for the backup. Keep this file private.");
    }
  }
  const explicitId = params.get("plan");
  const id = explicitId || remembered || plans[0]?.id || exampleId;
  const personal = plans.find((item) => item.id === id);
  const sample = !personal;
  const example = useQuery({
    queryKey: ["example"], queryFn: getExample, staleTime: Infinity, retry: false,
    enabled: !isAgent && !isSearch && !isMail && sample && !library.isPending,
  });
  const plan = personal ?? example.data;
  const offerView = useOfferView(plan);
  const replies = useReplyReview(library.data?.plans, plan, inbox);
  const reviewDay = useCalendarDay("utc");
  const preserveForm = isTrade || isContract || isDiscount || pathname === "/financing" || pathname === "/visit";
  const revision = useReviewRevision(plan);
  const report = useQuery({
    queryKey: ["review", plan?.id, revision, reviewDay],
    queryFn: ({ signal }) => compare(plan!, signal),
    enabled: !!plan && !isAgent && !isSearch && (!isMail || !!personal), retry: false,
    staleTime: 60_000, gcTime: 0,
  });
  const link = (path: string) =>
    path === "/agent" || !plan ? path : `${path}?plan=${plan.id}`;

  useEffect(() => {
    if (!isAgent && plan && !library.isPending) {
      remember(plan.id);
      setRemembered(plan.id);
    }
  }, [isAgent, plan, library.isPending]);

  useEffect(() => {
    if (pathname !== "/" || !state?.startQuote || library.isPending) return;
    show({ kind: "quick", original: personal ?? blankPlan() });
    void navigate("/", { replace: true, state: null });
  }, [pathname, state, library.isPending, personal, navigate]);

  // A dealer switch stays in the same inbox. Let the chosen conversation
  // keep focus instead of jumping back to the account controls.
  const pageSearch = isMail ? explicitId || "" : search;
  useEffect(() => {
    window.scrollTo(0, 0);
    const checking = isContract || (pathname === "/visit" && new URLSearchParams(pageSearch).get("step") === "loan");
    const name = isAgent ? "Agent demo" : isTrade ? "Trade in or sell?" : checking ? "Loan contract" : isDiscount ? "Dealer discount" :
      pathname === "/visit" ? "Dealer visit" :
      pages.find((item) => item.path === pathname)?.name ?? "Garage";
    document.title = `${name} · OutTheDoor`;
  }, [pathname, isAgent, isContract, isDiscount, isTrade, pageSearch]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 3600);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    // A read-only detail follows fresh checks and edits in other tabs. Editors
    // keep their initial revision for optimistic conflict detection on save.
    if (panel?.kind !== "details" || library.isPending) return;
    if (report.error) {
      show(null);
      return;
    }
    if (!plan || !report.data) return;
    const i = plan.listings.findIndex((item) => item.offer.id === panel.entry.offer.id);
    if (plan.id !== panel.original.id || i === -1) {
      show(null);
      notify("This offer is no longer in this purchase.");
    } else if (panel.original !== plan || panel.entry.check !== report.data.results[i]) {
      show({ ...panel, original: plan, entry: { ...plan.listings[i], check: report.data.results[i] } });
    }
  }, [panel, plan, report.data, report.error, library.isPending]);

  useEffect(() => {
    if (portable || typeof BroadcastChannel === "undefined") return;
    const messages = new BroadcastChannel("otd:purchases");
    messages.onmessage = () => void cache.invalidateQueries({ queryKey: libraryKey });
    return () => messages.close();
  }, [cache]);

  function refresh() {
    if (!portable && typeof BroadcastChannel !== "undefined") {
      const messages = new BroadcastChannel("otd:purchases");
      messages.postMessage("updated");
      messages.close();
    }
  }

  function choose(nextId: string, toInbox = false) {
    remember(nextId);
    setRemembered(nextId);
    show(null);
    void navigate((toInbox ? "/inbox" : "/") + "?plan=" + nextId);
  }

  function closeQuick({ revision, name, location, budget }: Plan) {
    // The temporary check can be opened partway through creating a purchase.
    // Hand those details back without ever creating a local record.
    show(!revision && (name || location || budget) ? { kind: "create", seed: { name, location, budget } } : null);
  }

  async function storePlan(input: Plan, origin?: CommitOptions["restore"]) {
    const same = personal?.id === input.id && personal.revision === input.revision;
    const checked = same && report.data && !report.error ? independentLoans(personal, report.data) : undefined;
    const next = await save(input, checked, origin);
    cache.setQueryData<Library>(libraryKey, (current) => ({
      plans: [next, ...(current?.plans ?? []).filter((p) => p.id !== next.id)],
      unreadable: current?.unreadable ?? 0,
    }));
    refresh();
    return next;
  }

  async function commit(input: Plan, message: string, { addFirst, restore }: CommitOptions = {}) {
    const next = await storePlan(input, restore);
    if (next.id !== plan?.id || isAgent || isSearch) choose(next.id, isMail && !!next.shopping);
    show(addFirst ? { kind: "offer", original: next } : null);
    notify(message);
  }

  function saveIncoming(id: string) {
    return async (input: Plan, message: string) => {
      const original = plans.find((item) => item.id === input.id);
      const updated = savedFromInbox(input, original, inbox, id);
      await commit(updated, message);
      setInbox((list) => list.filter((m) => m.id !== id));
    };
  }

  async function discard(original: Plan) {
    await forget(original);
    const others = plans.filter((item) => item.id !== original.id);
    cache.setQueryData<Library>(libraryKey, (current) => ({
      plans: (current?.plans ?? plans).filter((item) => item.id !== original.id),
      unreadable: current?.unreadable ?? 0,
    }));
    cache.removeQueries({ queryKey: ["review", original.id] });
    refresh();
    if (plan?.id === original.id || remembered === original.id) choose(others[0]?.id ?? exampleId);
    else show(null);
    notify(portable ? "Purchase removed from this tab." : "Purchase removed from this browser.");
  }

  if (!isTrade && !isContract && !isDiscount && pathname !== "/visit" && !pages.some((page) => page.path === pathname)) return <Navigate to="/" replace />;
  if (isAgent && pathname !== "/agent") return <Navigate to={"/agent" + search} replace />;

  const failure = (sample && example.error) || report.error;
  const checked = plan && !library.isPending && report.data && !failure ? {
    plan, report: report.data, sample, show, link, commit, replies, ...offerView,
    entries: plan.listings.map((item, i) => ({ ...item, check: report.data!.results[i] })),
  } : null;
  const selected = params.get("offer");
  const exampleCar = checked?.sample ? checked.entries.find(({ offer }) => offer.id === "baytown-blue") : undefined;
  const visitOffer = pathname === "/visit" && explicitId === plan?.id && selected && !replies.affected.includes(selected)
    ? checked?.entries.find((entry) => entry.offer.id === selected) : undefined;
  // Keep the car in context without injecting a conditional price into
  // the calculator for reviewed cash quotes.
  const financePath = link(visitOffer?.check.finance_price ? "/financing/discount" : "/financing") +
    (visitOffer ? "&offer=" + encodeURIComponent(visitOffer.offer.id) : "");
  const returnToGarage = { dialog: true, label: "Back to garage", back: () => show(null) };
  const returnFromQuick = panel?.kind === "quick" && panel.incoming
    ? { dialog: true, label: "Back to inbox", back: openInbox }
    : panel?.kind === "quick" ? { ...returnToGarage, back: () => closeQuick(panel.original) } : returnToGarage;

  return <>
    <a className="skip" href="#main" onClick={(event) => {
      event.preventDefault();
      const main = document.getElementById("main");
      main?.focus();
      main?.scrollIntoView({ block: "start" });
    }}>Skip to content</a>
    <header className="site-header">
      <div className="navbar frame">
        <Link to={link("/")} className="wordmark" aria-label="OutTheDoor home">
          <img width="36" height="36" src={markUrl} alt="" />OutTheDoor
        </Link>
        <nav className="main-nav" aria-label="Main">
          {pages.filter(({ path }) => path === "/agent" ? isAgent : !isAgent || !["/search", "/inbox"].includes(path)).map(({ path, name, icon: Icon }) =>
            <NavLink to={path === "/financing" ? financePath : link(path)} end={path !== "/financing"} key={path}
              aria-label={path === "/inbox" ? name : undefined}><Icon size={17} aria-hidden/>{path === "/inbox" ? "Inbox" : name}</NavLink>)}
        </nav>
        <div className="nav-tools">
          {!isAgent && <div className="inbox-control">
            <button className="icon-btn inbox-btn" aria-label="Inbox" title="Review email or assistant updates"
              aria-describedby={inbox.length ? "inbox-count" : undefined}
              disabled={library.isPending} onClick={openInbox}>
              <InboxIcon/>
            </button>
            {!!inbox.length && <span id="inbox-count">{inbox.length}<span className="sr-only"> waiting for review</span></span>}
          </div>}
          <button className="icon-btn help-btn" aria-label="Help and privacy" onClick={() => show({ kind: "help" })}>
            <CircleHelp />
          </button>
          <button className="btn ghost garage-btn" onClick={() => show({ kind: "library" })}>
            <CarFront /><span>My garage</span><ChevronDown size={16} />
          </button>
          <button className="btn primary new-purchase" onClick={() => show({ kind: "create" })}>
            <Plus /><span>New purchase</span>
          </button>
        </div>
      </div>
      {portable && <div className="offline-tools">
        <div className="frame">
          <ShieldCheck size={18}/>
          <span><strong>Offline edition</strong> · {unsaved
            ? `Download ${needCopy.length === 1 ? "one purchase" : needCopy.length + " purchases"} before closing or reloading.`
            : "Purchases stay in this tab until you close or reload."}</span>
          {personal && <button className="text-btn" onClick={() => exportPlan(personal)}><Download/>Save copy</button>}
          <button className="text-btn" onClick={() => show({ kind: "library" })}>
            <FolderOpen/>{personal ? "Backups" : "Open backup"}
          </button>
        </div>
      </div>}
    </header>
    <VisitMemory plans={library.data?.plans}>
    <div id="main" tabIndex={-1}>
      {isAgent && AgentDemo ? <div className="agent-root"><AgentDemo /></div> :
        <main className="frame garage-main">
          {library.error && <Alert>{library.error.name === "VersionError"
            ? "A newer version has opened this garage. Reload the latest app to access your purchases."
            : "Browser storage is unavailable. You can explore the example, but saving needs access to site data."}</Alert>}
          {unreadable > 0 && pathname !== "/visit" && <div className="recovery-notice screen-only">
            <Alert>{unreadable === 1 ? "1 purchase needs recovery." : `${unreadable} purchases need recovery.`} Open My garage for options. Your other saved purchases are available.</Alert>
          </div>}
          {!isMail && explicitId && explicitId !== exampleId && !library.isPending && !personal &&
            <Alert>That purchase isn’t saved in this browser. This is the example garage.</Alert>}
          {sample && !library.isPending && pathname === "/" &&
            <CheckIntro start={() => show({ kind: "quick", original: blankPlan() })}
              restore={!portable && (!plans.length || !!explicitId && explicitId !== exampleId) && !library.error
                ? () => show({ kind: "library" }) : undefined}
              sample={exampleCar && checked ? { car: exampleCar, asOf: checked.report.as_of } : undefined}/>}
          {isMail && ShoppingInbox ? <ShoppingInbox plans={plans} selected={personal} focus={selected}
            addText={(original, listing) => show({ kind: "offer", original, listing, sourceFirst: true })}
            reviewPrice={(id) => {
              const entry = checked?.entries.find((car) => car.offer.id === id);
              if (entry && personal) show({ kind: "details", entry, original: personal });
              else notify("Reopen Compare to check the current offers.");
            }}
            openGarage={() => show({ kind: "library" })}
            storageReady={!library.isPending && !library.error} loading={library.isPending}
            report={personal && !report.error ? report.data : undefined} affected={replies.affected}
            retryCompare={report.error ? () => void report.refetch() : undefined}
            save={storePlan} /> : isSearch && FindCars ? <FindCars plans={plans} selected={personal} save={async (input) => {
            const next = await storePlan(input);
            if (next.id !== personal?.id) void navigate("/search?plan=" + next.id, { replace: true, preventScrollReset: true });
            return next;
          }}
            storageReady={!library.isPending && !library.error}
            manual={() => show({ kind: "quick", ad: true, original: personal ?? blankPlan() })} /> : <>
          {failure && personal && pathname !== "/visit" ?
            <SavedOffers plan={personal} loading={report.isFetching} retry={() => void report.refetch()} />
          : failure ? <section className="load-failure">
            <Alert>{sample && pathname === "/" ? "Couldn’t load the sample. " : ""}{failure.message}</Alert>
            <button className="btn primary" onClick={() => void (example.error && sample ? example : report).refetch()}>
              Try again
            </button>
          </section> : null}
          {checked || preserveForm ? <CheckedPage key={plan?.id + pathname} current={checked} failure={!!failure}>
            {/* This reminder can name a seller outside the printed selection.
                DealerVisit blocks an affected car itself, including on direct links. */}
            {(replies.affected.length > 0 || !sample && replies.messages > 0) &&
              <div className="screen-only"><ReplyReminder/></div>}
            {replies.affected.length > 0 && pathname !== "/visit" && <p className="print-only">
              <strong>Check recent replies.</strong> A saved offer may have changed or been withdrawn.
            </p>}
            {isTrade ? <TradeComparison /> : isContract ? <LoanContract /> : isDiscount ? <FinanceDiscount key={selected} /> :
              pathname === "/visit" ? <DealerVisit key={selected} /> : pathname === "/compare" ? <Comparison /> :
              pathname === "/financing" ? <Financing /> : <Overview />}
          </CheckedPage> : !failure && <Pending>{portable ? "Starting private checks on this device…" : "Loading…"}</Pending>}
          </>}
        </main>}
    </div>
    {panel && (panel.kind === "offer"
      ? <OfferEditor exit={returnToGarage} panel={panel} key={panel.listing?.offer.id ?? "new"} show={show} commit={commit} />
      : panel.kind === "inbox"
        ? <Inbox exit={returnToGarage} items={inbox} change={setInbox} plans={plans} save={saveIncoming} close={() => show(null)}
            review={(incoming, match) => show({
              kind: "quick", original: match?.plan ?? personal ?? blankPlan(), incoming, replyTo: match,
            })}/>
      : panel.kind === "quick"
        ? <QuickCheck exit={returnFromQuick} ad={panel.ad} original={panel.original} plans={plans} messages={inbox} incoming={panel.incoming}
            inbox={openInbox} close={() => panel.incoming ? openInbox() : closeQuick(panel.original)}
            replyTo={panel.replyTo} commit={panel.incoming ? saveIncoming(panel.incoming.id) : commit}/>
      : panel.kind === "archived"
        ? <ArchiveDialog exit={returnToGarage} plan={panel.original} commit={commit} close={() => show(null)} />
      : "entry" in panel
        ? <OfferDetails exit={returnToGarage} panel={panel} plans={plans} show={show} commit={commit} affected={replies.affected} entries={checked?.entries ?? []} asOf={checked?.report.as_of}
            stale={!!report.error || !report.data || panel.original.id !== plan?.id || panel.original.revision !== plan.revision ||
              (!!panel.priceMatch && !report.data?.results.some((check) => check.id === panel.priceMatch?.id &&
                eligibleTotal(check) === panel.priceMatch.total)) ||
              !report.data?.results.some((check) => check.id === panel.entry.offer.id &&
                replaceEqualDeep(panel.entry.check, check) === panel.entry.check)} />
        : <PurchaseDialogs key={panel.kind} panel={panel} plans={plans} selectedId={plan?.id ?? id}
            show={show} choose={choose} commit={commit} discard={discard}
            exportPlan={exportPlan} needCopy={needCopy} unreadable={unreadable} />)}
    </VisitMemory>
    {notice && <div className="toast" role="status">{notice}</div>}
  </>;
}

export function AppFailure() {
  return <main className="frame load-failure">
    <img src={markUrl} width={46} alt="" />
    <h1>We couldn’t open this view</h1>
    <p>{portable ? "Reloading starts an empty garage. Reopen a downloaded backup from My garage." :
      "Reload to try again. Keep this browser’s site data to preserve saved purchases."}</p>
    <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
    {!portable && <a className="text-btn" href="/">Go to overview</a>}
  </main>;
}

// Some phone previewers and plain HTTP sites cannot generate secure IDs.
// Stop before loading a purchase or sending any text to the API.
function BrowserHelp() {
  return <main className="frame load-failure browser-help">
    <img src={markUrl} width={46} alt=""/>
    <h1>Open OutTheDoor in a secure browser</h1>
    <p>This view can’t create secure purchase IDs. Use an up-to-date browser
      {portable ? " to open the downloaded HTML file directly. A file preview may not run the app."
        : " over HTTPS or open localhost on the computer running the app. A local network address over plain HTTP won’t work."}</p>
    <p>Keep the original browser’s site data. To move a purchase, download a backup from My garage on the original device.</p>
  </main>;
}

// One router per app. Both histories use the same dialog navigation
// rules. Only the portable file needs hash-based addresses.
export function createAppRouter() {
  const create = portable ? createHashRouter : createBrowserRouter;
  const supported = typeof globalThis.crypto?.randomUUID === "function";
  return create([{ path: "*", Component: supported ? Workspace : BrowserHelp, ErrorBoundary: AppFailure }]);
}
