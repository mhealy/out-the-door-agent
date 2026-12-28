import { type FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ArrowLeft, ArrowRight, FileSearch, History, Inbox, ListChecks, Route, Search, ShieldCheck,
} from "lucide-react";
import { apiBase as apiBaseUrl } from "./garage/transport";
import { getCapabilities } from "./garage/api";
import "./styles.css";
import "./agent.css";

import type { OutreachCandidate } from "./components/OutreachApproval";
import {
  PurchaseWorkspace,
  type PurchaseWorkspaceModel,
} from "./components/PurchaseWorkspace";
import { QuoteAnalysisWorkspace } from "./components/QuoteAnalysisWorkspace";

type Criteria = {
  make: string;
  model: string;
  hard_constraints: string[];
  soft_preferences: string[];
};
type Interpretation = {
  criteria: Criteria;
  assumptions: string[];
  unresolved_ambiguities: string[];
};
type Candidate = OutreachCandidate & {
  advertised_price: string | null;
  exterior_color: string | null;
  distance_miles: number | null;
  features: string[];
};
type SearchResult = { interpretation: Interpretation; candidates: Candidate[] };
type ApiErrorPayload = { detail?: string | { message?: string } };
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

async function responseError(response: Response, fallback: string): Promise<Error> {
  const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
  const detail = payload?.detail;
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
    body: JSON.stringify({ creation_id: creationId, goal, vehicle_ids: vehicleIds }),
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
  isPending,
  onGoalChange,
  onSubmit,
}: {
  goal: string;
  isPending: boolean;
  onGoalChange: (goal: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return <form className="demo-goal" onSubmit={onSubmit}>
    <label htmlFor="goal">Purchase goal</label>
    <textarea id="goal" value={goal} disabled={isPending} maxLength={1500} onChange={(event) => onGoalChange(event.target.value)} />
    <p>This search covers sample Tucson Hybrid inventory around Houston. Use fictional details. Demo purchases are saved on the server.</p>
    <button disabled={isPending || !goal.trim()}><Search size={17}/>
      {isPending ? "Searching…" : "Search inventory"}
    </button>
  </form>;
}

function InterpretedCriteria({ interpretation }: { interpretation: Interpretation }) {
  const { criteria } = interpretation;
  return <div className="criteria">
    <p className="eyebrow">Interpreted criteria</p>
    <h2>{criteria.make} {criteria.model}</h2>
    <ul>{criteria.hard_constraints.map((item) => <li key={item}>{item}</li>)}</ul>
    {!!criteria.soft_preferences.length && <p>
      <strong>Preferences:</strong> {criteria.soft_preferences.join(", ")}
    </p>}
    {!!interpretation.assumptions.length && <p>
      <strong>Assumptions:</strong> {interpretation.assumptions.join(" ")}
    </p>}
    {!!interpretation.unresolved_ambiguities.length && <p>
      <strong>Needs clarification:</strong> {interpretation.unresolved_ambiguities.join(" ")}
    </p>}
  </div>;
}

function CandidateCard({
  candidate,
  disabled,
  onSelectionChange,
  selected,
}: {
  candidate: Candidate;
  disabled: boolean;
  onSelectionChange: (candidateId: string, selected: boolean) => void;
  selected: boolean;
}) {
  return <article className={selected ? "candidate-selected" : undefined}>
    <div className="candidate-selection-heading">
      <p className="eyebrow">{candidate.dealer_name} · {candidate.distance_miles} mi</p>
      <label className="candidate-selector">
        <input
          aria-label={`Select ${candidate.dealer_name}`}
          checked={selected}
          disabled={disabled}
          onChange={(event) => onSelectionChange(candidate.id, event.target.checked)}
          type="checkbox"
        />
        <span>{selected ? "Selected" : "Select"}</span>
      </label>
    </div>
    <h3>{candidate.year} {candidate.make} {candidate.model} {candidate.trim}</h3>
    <p className="price">
      {candidate.advertised_price
        ? `$${Number(candidate.advertised_price).toLocaleString()}`
        : "Price unavailable"}
    </p>
    <p>{candidate.exterior_color} · {candidate.features.join(" · ")}</p>
  </article>;
}

function CandidateGrid({
  candidates,
  creationError,
  isCreating,
  isRetry,
  onCreate,
  onSelectionChange,
  selectedIds,
}: {
  candidates: Candidate[];
  creationError: string | null;
  isCreating: boolean;
  isRetry: boolean;
  onCreate: () => void;
  onSelectionChange: (candidateId: string, selected: boolean) => void;
  selectedIds: Set<string>;
}) {
  const selectionCount = selectedIds.size;
  return <>
    <div className="candidate-grid-heading">
      <div>
        <h2>{candidates.length} qualified candidates</h2>
        <p>Choose two to five dealers. You’ll review each message before simulated delivery.</p>
      </div>
      <span>{selectionCount} selected</span>
    </div>
    <div className="candidate-grid">{candidates.map((candidate) => <CandidateCard
      candidate={candidate}
      disabled={isCreating || (!selectedIds.has(candidate.id) && selectionCount >= 5)}
      key={candidate.id}
      onSelectionChange={onSelectionChange}
      selected={selectedIds.has(candidate.id)}
    />)}</div>
    {!candidates.length && <p>No vehicles meet every hard constraint. No limits were relaxed.</p>}
    {!!candidates.length && <div className="purchase-start">
      <div>
        <strong>{selectionCount} dealer{selectionCount === 1 ? "" : "s"} selected</strong>
        <span>{selectionCount < 2 ? "Select at least two dealers to start." : "Starting the agent prepares messages for your approval."}</span>
      </div>
      <button
        disabled={isCreating || selectionCount < 2 || selectionCount > 5}
        onClick={onCreate}
        type="button"
      >
        {isCreating
          ? "Starting buying agent…"
          : isRetry ? "Retry buying agent" : "Start buying agent"}
      </button>
    </div>}
    {creationError && <>
      <p className="error" role="alert">{creationError}</p>
      <p>Retry checks the same purchase attempt so you won’t create a duplicate.</p>
    </>}
  </>;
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
    onSuccess: (workspace) => {
      setPurchaseAttempt(null);
      try { localStorage.setItem(latestRunKey, workspace.id); }
      catch { /* The direct purchase URL is still usable. */ }
      void navigate(`/agent?purchase=${encodeURIComponent(workspace.id)}`);
    },
    retry: false,
  });

  const orderedSelectedVehicleIds = useMemo(() => (
    searchMutation.data?.candidates
      .filter((candidate) => selectedVehicleIds.has(candidate.id))
      .map((candidate) => candidate.id.trim()) ?? []
  ), [searchMutation.data, selectedVehicleIds]);
  const normalizedGoal = goal.trim();
  const isPurchaseRetry = purchaseMutation.isError && creationAttemptMatches(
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
    setPurchaseAttempt(null);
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
        isPending={searchMutation.isPending || purchaseMutation.isPending}
        onGoalChange={setGoal}
        onSubmit={submit}
      />
      <aside className="demo-steps">
        <h2>How the demo works</h2>
        <div><ListChecks/><p><strong>Pick your shortlist</strong>Check the results against your requirements.</p></div>
        <div><Inbox/><p><strong>Review each request</strong>Approve or reject the exact message, then release a sample reply.</p></div>
        <div><FileSearch/><p><strong>Check the evidence</strong>Compare verified totals and investigate required add-ons.</p></div>
        <Link to="/" state={{ startQuote: true }}>Work with your own quotes <ArrowRight size={16}/></Link>
      </aside>
    </div>
    {searchMutation.isError && <p className="error" role="alert">{searchMutation.error.message}</p>}
    {searchMutation.data && <section className="results">
      <InterpretedCriteria interpretation={searchMutation.data.interpretation} />
      <CandidateGrid
        candidates={searchMutation.data.candidates}
        creationError={isPurchaseRetry ? purchaseMutation.error.message : null}
        isCreating={purchaseMutation.isPending}
        isRetry={isPurchaseRetry}
        onCreate={startPurchase}
        onSelectionChange={changeSelection}
        selectedIds={selectedVehicleIds}
      />
    </section>}
  </main></>;
}
