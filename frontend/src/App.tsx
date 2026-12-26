import { lazy, Suspense, useEffect, useState } from "react";
import { replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Link, NavLink, Navigate, useLocation, useNavigate } from "react-router";
import {
  Calculator, CarFront, ChevronDown, CircleHelp, Columns3, LayoutDashboard,
  Download, FolderOpen, Plus, Route, ShieldCheck,
} from "lucide-react";

import { compare, getExample } from "./garage/api";
import { useCalendarDay } from "./garage/useCalendarDay";
import { markUrl, portable } from "./garage/edition";
import { backup, download, forget, loadLibrary, remember, rememberedPlan, save, type Library } from "./garage/library";
import { exampleId, type Plan } from "./garage/model";
import { eligibleTotal, GarageContext, type Panel } from "./garage/workspace";
import { Alert, Pending } from "./garage/ui";
import { Overview } from "./garage/Overview";
import { PurchaseDialogs } from "./garage/PurchaseDialogs";
import { SavedOffers } from "./garage/SavedOffers";

const AgentDemo = portable ? null : lazy(() => import("./AgentDemo"));
const Comparison = lazy(() => import("./garage/Comparison"));
const Financing = lazy(() => import("./garage/Financing"));
const LoanContract = lazy(() => import("./garage/LoanContract"));
const FinanceDiscount = lazy(() => import("./garage/FinanceDiscount"));
const DealerVisit = lazy(() => import("./garage/DealerVisit"));
const QuickCheck = lazy(() => import("./garage/QuickCheck"));
const ArchiveDialog = lazy(() => import("./garage/ArchiveDialog"));
const OfferEditor = lazy(() => import("./garage/OfferEditor"));
const OfferDetails = lazy(() => import("./garage/OfferDetails"));

const pages = [
  { path: "/", name: "Overview", icon: LayoutDashboard },
  { path: "/compare", name: "Compare", icon: Columns3 },
  { path: "/financing", name: "Financing", icon: Calculator },
  ...(portable ? [] : [{ path: "/agent", name: "Agent demo", icon: Route }]),
];
const libraryKey = ["my-purchases"] as const;

function Workspace() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const params = new URLSearchParams(search);
  const isContract = pathname === "/financing/contract";
  const isDiscount = pathname === "/financing/discount";
  const isAgent = !portable && (pathname === "/agent" || !!params.get("purchase"));
  const [panel, show] = useState<Panel | null>(null);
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
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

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
    enabled: !isAgent && sample && !library.isPending,
  });
  const plan = personal ?? example.data;
  const reviewDay = useCalendarDay("utc");
  const preserveForm = isContract || isDiscount || pathname === "/financing" || pathname === "/visit";
  const report = useQuery({
    queryKey: ["review", plan?.id, plan?.revision, reviewDay],
    queryFn: ({ signal }) => compare(plan!, signal),
    enabled: !!plan && !isAgent, retry: false,
    staleTime: 60_000, gcTime: 0,
    // Keep unsaved loan or order inputs mounted but hidden while refreshing
    // the same purchase at midnight. Never carry results across revisions.
    placeholderData: (previous, query) => preserveForm && query?.queryKey[1] === plan?.id &&
      query?.queryKey[2] === plan?.revision ? previous : undefined,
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
    window.scrollTo(0, 0);
    const checking = isContract || (pathname === "/visit" && new URLSearchParams(search).get("step") === "loan");
    const name = isAgent ? "Agent demo" : checking ? "Loan contract" : isDiscount ? "Dealer discount" :
      pathname === "/visit" ? "Dealer visit" :
      pages.find((item) => item.path === pathname)?.name ?? "Garage";
    document.title = `${name} · OutTheDoor`;
  }, [pathname, isAgent, isContract, isDiscount, search]);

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

  function choose(nextId: string) {
    remember(nextId);
    setRemembered(nextId);
    show(null);
    void navigate("/?plan=" + nextId);
  }

  async function commit(input: Plan, message: string, addFirst = false) {
    const next = await save(input);
    // Only the offers and budget go to the checker. Preserve its result across
    // local-only changes to messages, purchase labels or financing scenarios.
    if (!report.error && !report.isPlaceholderData && report.data && plan?.id === input.id &&
        input.listings.length === plan.listings.length &&
        input.listings.every((item, index) => item.offer === plan.listings[index].offer)) {
      const key = ["review", next.id, next.revision, reviewDay];
      if (input.budget === plan.budget) {
        cache.setQueryData(key, report.data, { updatedAt: report.dataUpdatedAt });
      } else if (pathname === "/financing") {
        // Only budget_remaining depends on the budget. Remove that figure
        // until the new checks arrive, keeping the active estimator mounted.
        const results = report.data.results.map((row) => ({ ...row, budget_remaining: null }));
        cache.setQueryData(key, { ...report.data, results }, { updatedAt: 1 });
      }
    }
    cache.setQueryData<Library>(libraryKey, (current) => ({
      plans: [next, ...(current?.plans ?? []).filter((p) => p.id !== next.id)],
      unreadable: current?.unreadable ?? 0,
    }));
    refresh();
    if (next.id !== plan?.id || isAgent) choose(next.id);
    show(addFirst ? { kind: "offer", original: next } : null);
    notify(message);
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

  if (!isContract && !isDiscount && pathname !== "/visit" && !pages.some((page) => page.path === pathname)) return <Navigate to="/" replace />;
  if (isAgent && pathname !== "/agent") return <Navigate to={"/agent" + search} replace />;

  const failure = (sample && example.error) || report.error;
  const ready = plan && report.data && !library.isPending;
  // Saving lender comparisons updates the purchase, not the dealer's terms.
  const discountOffer = isDiscount && params.get("offer");
  const discountKey = discountOffer ?
    discountOffer + ":" + plan?.listings.find((entry) => entry.offer.id === discountOffer)?.updated : "custom";
  const entries = ready ? plan.listings.map((item, i) => ({ ...item, check: report.data!.results[i] })) : [];
  return <>
    <a className="skip" href="#main" onClick={portable ? (e) => {
      e.preventDefault();
      document.getElementById("main")?.focus();
    } : undefined}>Skip to content</a>
    <header className="site-header">
      <div className="navbar frame">
        <Link to={link("/")} className="wordmark" aria-label="OutTheDoor home">
          <img width="36" height="36" src={markUrl} alt="" />OutTheDoor
        </Link>
        <nav className="main-nav" aria-label="Main">
          {pages.map(({ path, name, icon: Icon }) =>
            <NavLink to={link(path)} end={path !== "/financing"} key={path}><Icon size={17} aria-hidden/>{name}</NavLink>)}
        </nav>
        <div className="nav-tools">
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
    <div id="main" tabIndex={-1}>
      {isAgent && AgentDemo ? <Suspense fallback={<Pending />}>
        <div className="agent-root"><AgentDemo /></div>
      </Suspense> :
        <main className="frame garage-main">
          {library.error && <Alert>{library.error.name === "VersionError"
            ? "A newer version has opened this garage. Reload the latest app to access your purchases."
            : "Browser storage is unavailable. You can explore the example, but saving needs access to site data."}</Alert>}
          {unreadable > 0 && pathname !== "/visit" && <div className="recovery-notice screen-only">
            <Alert>{unreadable === 1 ? "1 purchase needs recovery." : `${unreadable} purchases need recovery.`} Open My garage for options. Your other saved purchases are available.</Alert>
          </div>}
          {explicitId && explicitId !== exampleId && !library.isPending && !personal &&
            <Alert>That purchase isn’t saved in this browser. This is the example garage.</Alert>}
          {failure && personal && pathname !== "/visit" ?
            <SavedOffers plan={personal} loading={report.isFetching} retry={() => void report.refetch()} />
          : failure ? <section className="load-failure">
            <Alert>{failure.message}</Alert>
            <button className="btn primary" onClick={() => void (example.error && sample ? example : report).refetch()}>
              Try again
            </button>
          </section> : ready ?
            <GarageContext.Provider key={plan.id} value={{ plan, report: report.data, entries, sample, show, link, commit }}>
              {report.isPlaceholderData && <Pending>Rechecking current offers…</Pending>}
              <div hidden={report.isPlaceholderData} inert={report.isPlaceholderData}>
                <Suspense fallback={<Pending />}>
                  {isContract ? <LoanContract /> : isDiscount ? <FinanceDiscount key={discountKey} /> :
                    pathname === "/visit" ? <DealerVisit /> : pathname === "/compare" ? <Comparison /> :
                    pathname === "/financing" ? <Financing /> : <Overview />}
                </Suspense>
              </div>
            </GarageContext.Provider>
            : <Pending>{portable ? "Starting private checks on this device…" : "Loading…"}</Pending>}
        </main>}
    </div>
    <Suspense fallback={<Pending>Opening…</Pending>}>
      {panel && (panel.kind === "offer"
        ? <OfferEditor panel={panel} key={panel.listing?.offer.id ?? "new"} show={show} commit={commit} />
        : panel.kind === "quick"
          ? <QuickCheck original={panel.original} plans={plans} commit={commit} close={() => show(null)} />
        : panel.kind === "archived"
          ? <ArchiveDialog plan={panel.original} commit={commit} close={() => show(null)} />
        : "entry" in panel
          ? <OfferDetails panel={panel} show={show} commit={commit}
              stale={!!report.error || report.isPlaceholderData || panel.original.id !== plan?.id || panel.original.revision !== plan.revision ||
                (!!panel.priceMatch && !report.data?.results.some((check) => check.id === panel.priceMatch?.id &&
                  eligibleTotal(check) === panel.priceMatch.total)) ||
                !report.data?.results.some((check) => check.id === panel.entry.offer.id &&
                  replaceEqualDeep(panel.entry.check, check) === panel.entry.check)} />
          : <PurchaseDialogs key={panel.kind} panel={panel} plans={plans} selectedId={plan?.id ?? id}
              show={show} choose={choose} commit={commit} discard={discard}
              exportPlan={exportPlan} needCopy={needCopy} unreadable={unreadable} />)}
    </Suspense>
    {notice && <div className="toast" role="status">{notice}</div>}
  </>;
}

export function App() {
  const Router = portable ? HashRouter : BrowserRouter;
  return <Router><Workspace /></Router>;
}
