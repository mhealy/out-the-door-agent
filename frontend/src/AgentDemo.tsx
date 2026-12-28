import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ArrowLeft, ArrowRight, FileSearch, History, Inbox, ListChecks, Route, Search, ShieldCheck,
} from "lucide-react";
import { apiBase as apiBaseUrl } from "./garage/transport";
import { getCapabilities } from "./garage/api";
import "./styles.css";
import "./agent.css";

import { InventoryResults, type SearchResult } from "./components/InventoryResults";
import {
  PurchaseWorkspace,
  type PurchaseWorkspaceModel,
} from "./components/PurchaseWorkspace";
import { QuoteAnalysisWorkspace } from "./components/QuoteAnalysisWorkspace";

type ApiErrorPayload = { detail?: string | { code?: string; message?: string } };
type PurchaseCreationAttempt = {
  creationId: string;
  normalizedGoal: string;
  vehicleIds: string[];
};

const exampleGoal = "Find a new 2025 or 2026 Hyundai Tucson Hybrid Limited within 40 miles of Houston under $40,000. I prefer blue and require AWD.";

const latestRunKey = "otd:last-demo";
function latestRun() {
  try {
    const value = localStorage.getItem(latestRunKey) ?? "";
    return /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : "";
  } catch { return ""; }
}

function DemoBar({ active, lab }: { active: boolean; lab: boolean }) {
  const { data } = useQuery({
    queryKey: ["capabilities"], queryFn: getCapabilities, staleTime: 60_000, retry: false,
  });
  const latest = latestRun();
  return <div className="demo-bar frame">
    <div className="demo-links">
      {active ? <Link to="/agent"><ArrowLeft/>New demo</Link> : <>
        <Link aria-current={!lab ? "page" : undefined} to="/agent"><Route/>Guided search</Link>
        <Link aria-current={lab ? "page" : undefined} to="/agent?lab=1"><FileSearch/>Quote lab</Link>
        {latest && <Link to={"/agent?purchase=" + latest}><History/>Resume latest demo</Link>}
      </>}
    </div>
    <div className="demo-mode">
      <ShieldCheck size={17}/>
      {data?.demo_mode === "sample" ? <><strong>Sample mode</strong> · No paid AI</> :
        data?.demo_mode === "live" ?
          data.ai_available ? <strong>Live AI · Paid API calls enabled</strong> : <strong>Live mode · API key unavailable</strong>
          : <strong>Demo</strong>}
      <span>Simulated delivery only</span>
    </div>
  </div>;
}

class SelectionChanged extends Error {}

async function responseError(response: Response, fallback: string): Promise<Error> {
  const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
  const detail = payload?.detail;
  if (typeof detail === "object" && (detail?.code === "candidate_not_found" || detail?.code === "invalid_purchase_selection")) {
    return new SelectionChanged("We couldn’t confirm all selected cars. Search again to check the current matches.");
  }
  const message = typeof detail === "string" ? detail : detail?.message;
  return new Error(message ?? fallback);
}

async function search(goal: string): Promise<SearchResult> {
  const response = await fetch(`${apiBaseUrl}/candidates/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ goal }),
  });
  if (!response.ok) {
    throw await responseError(response, "The inventory search could not be completed.");
  }
  return response.json() as Promise<SearchResult>;
}

async function createPurchase(
  creationId: string,
  goal: string,
  vehicleIds: string[],
): Promise<PurchaseWorkspaceModel> {
  const response = await fetch(`${apiBaseUrl}/purchase-runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: creationId, goal, vehicle_ids: vehicleIds, from_search: true }),
  });
  if (!response.ok) {
    throw await responseError(response, "The purchase workspace could not be created.");
  }
  return response.json() as Promise<PurchaseWorkspaceModel>;
}

function creationAttemptMatches(
  attempt: PurchaseCreationAttempt | null,
  normalizedGoal: string,
  vehicleIds: string[],
): attempt is PurchaseCreationAttempt {
  return attempt !== null
    && attempt.normalizedGoal === normalizedGoal
    && attempt.vehicleIds.length === vehicleIds.length
    && attempt.vehicleIds.every((vehicleId, index) => vehicleId === vehicleIds[index]);
}

function PurchaseGoalForm({
  goal,
  searching,
  creating,
  error,
  edited,
  onGoalChange,
  onSubmit,
}: {
  goal: string;
  searching: boolean;
  creating: boolean;
  error: string | undefined;
  edited: boolean;
  onGoalChange: (goal: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const pending = searching || creating;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (error) field.current?.focus();
  }, [error]);

  return <form className="demo-goal" onSubmit={onSubmit}>
    <div className="goal-header">
      <label htmlFor="goal">Purchase goal</label>
      {goal.trim() !== exampleGoal && <button
        type="button" className="reset-goal" disabled={pending}
        onClick={() => { onGoalChange(exampleGoal); field.current?.focus(); }}
      >Use sample goal</button>}
    </div>
    <textarea
      id="goal" ref={field} value={goal} disabled={pending} maxLength={1500}
      aria-describedby={error ? "goal-error goal-hint" : "goal-hint"}
      onChange={(event) => onGoalChange(event.target.value)}
    />
    {error && <p id="goal-error" className="error" role="alert">{error}</p>}
    {edited && <p className="search-edited" role="status">
      Your goal changed. Search again to check these requirements.
    </p>}
    <p id="goal-hint">Try sample Tucson Hybrids around Houston. Use fictional details. The server saves demo purchases.</p>
    <details className="sample-guide">
      <summary>What can I search for?</summary>
      <dl>
        <div>
          <dt>Vehicles</dt>
          <dd>This Houston sample has new 2025 and 2026 Tucson Hybrid Limiteds. Used, Blue, SEL
            and SEL Convenience searches have no matching stock here.</dd>
        </div>
        <div>
          <dt>Price and distance</dt>
          <dd>Try “under $39k advertised” or “up to $41k out the door”. “Under” excludes the exact
            limit. “Up to” includes it. Ads alone can’t confirm the final total.
            Use “within 40 miles of Houston” for distance.</dd>
        </div>
        <div>
          <dt>Equipment</dt>
          <dd>Try “must have heated seats”, “require AWD” or “no panoramic roof”.
            A missing detail can leave a car waiting for confirmation.</dd>
        </div>
        <div>
          <dt>Colors</dt>
          <dd>Try “prefer a gray interior” or “avoid red exterior”. Use “Blue trim”
            for the model variant and “prefer blue” for paint.</dd>
        </div>
      </dl>
    </details>
    <button type="submit" disabled={pending || !goal.trim()}><Search size={17}/>
      {searching ? "Searching…" : "Search inventory"}
    </button>
  </form>;
}

export default function AgentDemo() {
  const [goal, setGoal] = useState(exampleGoal);
  const [params] = useSearchParams();
  const purchaseId = params.get("purchase")?.trim();
  const lab = params.get("lab") === "1";
  const navigate = useNavigate();
  const [purchaseAttempt, setPurchaseAttempt] = useState<PurchaseCreationAttempt | null>(null);
  const [selectedVehicleIds, setSelectedVehicleIds] = useState<Set<string>>(new Set());
  const searchMutation = useMutation({ mutationFn: search });
  const purchaseMutation = useMutation({
    mutationFn: ({ creationId, purchaseGoal, vehicleIds }: {
      creationId: string;
      purchaseGoal: string;
      vehicleIds: string[];
    }) => createPurchase(creationId, purchaseGoal, vehicleIds),
    onError: (error) => {
      if (error instanceof SelectionChanged) setPurchaseAttempt(null);
    },
    onSuccess: (workspace) => {
      setPurchaseAttempt(null);
      try { localStorage.setItem(latestRunKey, workspace.id); }
      catch { /* The direct purchase URL is still usable. */ }
      void navigate(`/agent?purchase=${encodeURIComponent(workspace.id)}`);
    },
    retry: false,
  });

  const normalizedGoal = goal.trim();
  const changed = searchMutation.variables !== undefined && searchMutation.variables.trim() !== normalizedGoal;
  // Edits cannot carry an old shortlist into a different purchase. Ignore
  // outer whitespace so a retry still uses the original creation ID.
  const staleSelection = purchaseMutation.error instanceof SelectionChanged ? purchaseMutation.error : null;
  const result = changed || staleSelection ? undefined : searchMutation.data;
  const results = useRef<HTMLElement>(null);
  useEffect(() => {
    if (searchMutation.data) results.current?.focus();
  }, [searchMutation.data]);

  const orderedSelectedVehicleIds = useMemo(() => (
    result?.candidates
      .filter((candidate) => selectedVehicleIds.has(candidate.id))
      .map((candidate) => candidate.id.trim()) ?? []
  ), [result, selectedVehicleIds]);
  const isPurchaseRetry = !purchaseMutation.isPending && creationAttemptMatches(
    purchaseAttempt,
    normalizedGoal,
    orderedSelectedVehicleIds,
  );

  if (purchaseId) {
    return <>
      <DemoBar active lab={false}/>
      <PurchaseWorkspace apiBaseUrl={apiBaseUrl} purchaseId={purchaseId} key={purchaseId}/>
    </>;
  }
  if (lab) {
    return <>
      <DemoBar active={false} lab/>
      <main className="frame demo-lab"><h1>Quote lab</h1><QuoteAnalysisWorkspace apiBaseUrl={apiBaseUrl}/></main>
    </>;
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A repeated search can follow a lost response. Retain the last attempt
    // until the buyer starts a genuinely different purchase.
    setSelectedVehicleIds(new Set());
    purchaseMutation.reset();
    searchMutation.mutate(goal);
  };
  const changeSelection = (candidateId: string, selected: boolean) => {
    setSelectedVehicleIds((current) => {
      const next = new Set(current);
      if (selected) next.add(candidateId);
      else next.delete(candidateId);
      return next;
    });
  };
  const startPurchase = () => {
    if (orderedSelectedVehicleIds.length < 2 || orderedSelectedVehicleIds.length > 5) return;
    const creationId = creationAttemptMatches(
      purchaseAttempt,
      normalizedGoal,
      orderedSelectedVehicleIds,
    )
      ? purchaseAttempt.creationId
      : globalThis.crypto.randomUUID();
    setPurchaseAttempt({
      creationId,
      normalizedGoal,
      vehicleIds: [...orderedSelectedVehicleIds],
    });
    purchaseMutation.mutate({
      creationId,
      purchaseGoal: normalizedGoal,
      vehicleIds: orderedSelectedVehicleIds,
    });
  };

  return <>
    <DemoBar active={false} lab={false}/>
    <main className="frame demo-home">
    <h1>Try the buying agent</h1>
    <p className="summary">Follow a sample purchase from inventory search to a written price. No real dealerships are contacted.</p>
    <div className="demo-search">
      <PurchaseGoalForm
        goal={goal}
        searching={searchMutation.isPending}
        creating={purchaseMutation.isPending}
        error={changed ? undefined : (staleSelection ?? searchMutation.error)?.message}
        edited={changed && !!searchMutation.data}
        onGoalChange={setGoal}
        onSubmit={submit}
      />
      <aside className="demo-steps">
        <h2>How the demo works</h2>
        <div><ListChecks/><p><strong>Pick your shortlist</strong>Choose two to five matching dealers or preview a question for a single car.</p></div>
        <div><Inbox/><p><strong>Review each request</strong>Approve or reject the exact message, then release a sample reply.</p></div>
        <div><FileSearch/><p><strong>Check the evidence</strong>Compare verified totals and investigate required add-ons.</p></div>
        <Link to="/" state={{ startQuote: true }}>Work with your own quotes <ArrowRight size={16}/></Link>
      </aside>
    </div>
    {result && <section className="results" ref={results} tabIndex={-1} aria-label="Sample inventory results">
      <InventoryResults
        result={result}
        creationError={isPurchaseRetry ? purchaseMutation.error?.message ?? null : null}
        isCreating={purchaseMutation.isPending}
        isRetry={isPurchaseRetry}
        onCreate={startPurchase}
        onSelectionChange={changeSelection}
        selectedIds={selectedVehicleIds}
      />
    </section>}
  </main></>;
}
