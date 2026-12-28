import { CircleHelp } from "lucide-react";
import { money } from "../garage/ui";
import type { OutreachCandidate } from "./OutreachApproval";

type Criteria = {
  make: string;
  model: string;
  condition: "new" | "used" | "either";
  years: number[];
  trims: string[];
  home_location: string;
  max_distance_miles: number;
  max_advertised_price: string | null;
  max_otd_price: string | null;
  strict_limits: ("distance" | "advertised" | "otd")[];
  required_features: string[];
  excluded_features: string[];
  preferred_exterior_colors: string[];
  preferred_interior_colors: string[];
  excluded_exterior_colors: string[];
  excluded_interior_colors: string[];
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
  interior_color: string | null;
  distance_miles: number | null;
  features: string[];
};
type PendingCandidate = { listing: Candidate; questions: string[] };
export type SearchResult = {
  interpretation: Interpretation;
  candidates: Candidate[];
  qualified_count: number;
  needs_confirmation: PendingCandidate[];
  confirmation_count: number;
};

function InterpretedCriteria({ interpretation }: { interpretation: Interpretation }) {
  const { criteria, assumptions, unresolved_ambiguities: questions } = interpretation;
  const {
    condition, years = [], trims = [], home_location: location, max_distance_miles: radius,
    required_features: required = [], excluded_features: excluded = [],
    preferred_exterior_colors: exterior = [], preferred_interior_colors: interior = [],
    excluded_exterior_colors: outside = [], excluded_interior_colors: inside = [],
    max_advertised_price: ad, max_otd_price: otd, strict_limits: strict = [],
  } = criteria;
  const colors = (values: string[], side: string) => values.map((color) => color + " " + side);
  const exclude = [...excluded, ...colors(outside, "exterior"), ...colors(inside, "interior")];
  const prefer = [...colors(exterior, "exterior"), ...colors(interior, "interior")];
  const description = [
    condition === "new" ? "New" : condition === "used" ? "Used" : "New or used",
    years.join(" or "), trims.join(" or "),
    strict.includes("distance") ? "Less than " + radius + " mi from " + location : "Within " + radius + " mi of " + location,
  ].filter(Boolean);
  const limits = (exclusive: boolean) => [
    ad != null && strict.includes("advertised") === exclusive && money(ad) + " advertised",
    otd != null && strict.includes("otd") === exclusive && money(otd) + " out the door",
  ].filter(Boolean).join(" · ");
  const under = limits(true);
  const upTo = limits(false);
  return <div className="criteria">
    <div className="search-heading">
      <div>
        <p className="eyebrow">Sample search</p>
        <h2>{criteria.make} {criteria.model}</h2>
      </div>
      <button type="button" className="edit-search" onClick={() => document.getElementById("goal")?.focus()}>
        Edit search
      </button>
    </div>
    <p className="criteria-area">{description.join(" · ")}</p>
    <dl className="search-limits">
      {under && <div><dt>Under</dt><dd>{under}</dd></div>}
      {upTo && <div><dt>Up to</dt><dd>{upTo}</dd></div>}
      {!!required.length && <div><dt>Required</dt><dd>{required.join(", ")}</dd></div>}
      {!!exclude.length && <div><dt>Exclude</dt><dd>{exclude.join(", ")}</dd></div>}
      {!!prefer.length && <div><dt>Prefer</dt><dd>{prefer.join(", ")}</dd></div>}
    </dl>
    <details>
      <summary>Search details{assumptions.length || questions.length ? " and assumptions" : ""}</summary>
      <ul>{criteria.hard_constraints.map((item) => <li key={item}>{item}</li>)}</ul>
      {!!criteria.soft_preferences.length && <p>
        <strong>Preferences</strong> {criteria.soft_preferences.join(", ")}
      </p>}
      {!!assumptions.length && <p><strong>Assumptions</strong> {assumptions.join(" ")}</p>}
      {!!questions.length && <p><strong>Needs clarification</strong> {questions.join(" ")}</p>}
    </details>
  </div>;
}

function priceText(candidate: Candidate) {
  return candidate.advertised_price && Number(candidate.advertised_price) > 0
    ? money(candidate.advertised_price) : "Price unavailable";
}

function vehicleTitle(candidate: Candidate) {
  return [candidate.year, candidate.make, candidate.model, candidate.trim].filter(Boolean).join(" ");
}

function SampleQuestion({ car, criteria }: { car: Candidate; criteria: Criteria }) {
  // Build the example from the listing and equipment, never the buyer’s
  // original wording, dollar limits, location or internal review questions.
  const reference = [
    car.stock_number && "stock " + car.stock_number,
    car.vin && "VIN " + car.vin,
  ].filter(Boolean).join(", ");
  const questions = [
    !reference && "Could you confirm the VIN or stock number?",
    criteria.trims.length && !car.trim ? "Which trim is it?" : "",
    !Number(car.advertised_price) && "What is the advertised price?",
    car.distance_miles == null && "What is the dealership address?",
    !!criteria.excluded_interior_colors.length && "What color is the interior?",
    !!criteria.excluded_exterior_colors.length && "What color is the exterior?",
    ...criteria.required_features.map(feature => "Does this car include " + feature + "?"),
    ...criteria.excluded_features.map(feature => "Can you confirm this car has no " + feature + "?"),
  ].filter(Boolean);
  return <details className="sample-question">
    <summary aria-label={"Preview a question for " + car.dealer_name}>Preview a question</summary>
    <div role="region" aria-label={"Sample question for " + car.dealer_name}>
      <strong>Example only · Nothing sent</strong>
      <p>Hello {car.dealer_name}, is the {vehicleTitle(car)}{reference && " (" + reference + ")"} still available?</p>
      {!!questions.length && <p>{questions.join(" ")}</p>}
      <p>Could you send an itemized out-the-door price in writing? Please include all required products,
        dealer fees, taxes, title and registration. Show the total without a trade or dealer financing
        and list any conditional discounts separately.</p>
    </div>
  </details>;
}

function NeedsConfirmation({
  rows, count, criteria,
}: { rows: PendingCandidate[]; count: number; criteria: Criteria }) {
  if (!rows.length) return null;
  const shared = rows[0].questions.filter((question) =>
    rows.every((row) => row.questions.includes(question)));
  return <section aria-labelledby="confirm-title" className="check-listings">
    <div className="check-listings-head">
      <h2 id="confirm-title"><CircleHelp size={20} aria-hidden/>Needs confirmation</h2>
      <span>{count > rows.length && "Showing " + rows.length + " of "}{count} {count === 1 ? "car" : "cars"}</span>
    </div>
    <p>{count === 1 ? "This ad is missing a detail you need." : "These ads are missing details you need."} Only confirmed matches can go on the shortlist.</p>
    {shared.length > 0 && <ul className="check-questions">
      {shared.map((question) => <li key={question}>{question}</li>)}
    </ul>}
    <ul className="check-listing-rows">{rows.map(({ listing, questions }) =>
      <li key={listing.id}>
        <div>
          <strong>{listing.dealer_name}{listing.distance_miles !== null && " · " + listing.distance_miles + " mi"}</strong>
          <p>{vehicleTitle(listing)}{listing.stock_number && " · #" + listing.stock_number}</p>
          {questions.filter((q) => !shared.includes(q)).map((q) =>
            <p key={q} className="check-question">{q}</p>)}
        </div>
        <span>{priceText(listing)}{Number(listing.advertised_price) > 0 && " advertised"}</span>
        <SampleQuestion car={listing} criteria={criteria}/>
      </li>
    )}</ul>
  </section>;
}

function CandidateCard({
  candidate,
  single,
  disabled,
  onSelectionChange,
  selected,
}: {
  candidate: Candidate;
  single: Criteria | null;
  disabled: boolean;
  onSelectionChange: (candidateId: string, selected: boolean) => void;
  selected: boolean;
}) {
  return <article className={selected ? "candidate-selected" : undefined}>
    <div className="candidate-selection-heading">
      <p className="eyebrow">{candidate.dealer_name} · {candidate.distance_miles} mi</p>
      {!single && <label className="candidate-selector">
        <input
          aria-label={`Select ${candidate.dealer_name}`}
          checked={selected}
          disabled={disabled}
          onChange={(event) => onSelectionChange(candidate.id, event.target.checked)}
          type="checkbox"
        />
        <span>{selected ? "Selected" : "Select"}</span>
      </label>}
    </div>
    <h3>{vehicleTitle(candidate)}</h3>
    <p className="car-reference">{[
      candidate.stock_number && "Stock " + candidate.stock_number,
      candidate.vin && "VIN ending " + candidate.vin.slice(-6),
    ].filter(Boolean).join(" · ")}</p>
    <p className="price">{priceText(candidate)}{Number(candidate.advertised_price) > 0 && <small> advertised</small>}</p>
    <p className="car-equipment">{[candidate.exterior_color, candidate.interior_color && candidate.interior_color + " interior",
      ...candidate.features].filter(Boolean).join(" · ")}</p>
    {single && <SampleQuestion car={candidate} criteria={single}/>}
  </article>;
}

export function InventoryResults({
  result,
  creationError,
  isCreating,
  isRetry,
  onCreate,
  onSelectionChange,
  selectedIds,
}: {
  result: SearchResult;
  creationError: string | null;
  isCreating: boolean;
  isRetry: boolean;
  onCreate: () => void;
  onSelectionChange: (candidateId: string, selected: boolean) => void;
  selectedIds: Set<string>;
}) {
  const selectionCount = selectedIds.size;
  const { candidates, needs_confirmation: pending = [], qualified_count: count = candidates.length } = result;
  const heading = count > candidates.length ? "Showing " + candidates.length + " of " + count + " qualified candidates"
    : !count ? "No confirmed matches" : count === 1 ? "1 qualified candidate" : count + " qualified candidates";
  return <>
    <InterpretedCriteria interpretation={result.interpretation} />
    <div className="candidate-grid-heading">
      <div>
        <h2>{heading}</h2>
        {candidates.length >= 2 && <p>Choose two to five dealers. You’ll review each message before simulated delivery.</p>}
        {candidates.length === 1 && <p>Preview a question for this car. The buying agent compares at least two dealers.</p>}
        {!count && !pending.length && <p>No cars in this sample meet all your requirements. Your limits are unchanged.</p>}
      </div>
    </div>
    {!!candidates.length && <div className="candidate-grid">{candidates.map((candidate) => <CandidateCard
      candidate={candidate}
      single={candidates.length === 1 ? result.interpretation.criteria : null}
      disabled={isCreating || (!selectedIds.has(candidate.id) && selectionCount >= 5)}
      key={candidate.id}
      onSelectionChange={onSelectionChange}
      selected={selectedIds.has(candidate.id)}
    />)}</div>}
    {candidates.length >= 2 && <div className="purchase-start">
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
    <NeedsConfirmation rows={pending} count={result.confirmation_count ?? pending.length} criteria={result.interpretation.criteria}/>
    {creationError && <>
      <p className="error" role="alert">{creationError}</p>
      <p>Retry checks the same purchase attempt so you won’t create a duplicate.</p>
    </>}
  </>;
}
