import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "react-router";
import { createAppRouter } from "./App";
import type { SearchResult } from "./components/InventoryResults";

const apiBaseUrl = "/api";
const purchaseId = "purchase-1";
const exampleGoal = "Find a new 2025 or 2026 Hyundai Tucson Hybrid Limited within 40 miles of Houston under $40,000. I prefer blue and require AWD.";
const firstCreationId = "11111111-1111-4111-8111-111111111111";
const secondCreationId = "22222222-2222-4222-8222-222222222222";

const candidates = [
  {
    id: "baytown-blue",
    vin: "KM8JCDD10SU000001",
    stock_number: "B1001",
    year: 2025,
    make: "Hyundai",
    model: "Tucson Hybrid",
    trim: "Limited",
    condition: "new",
    mileage: 8,
    advertised_price: "37800",
    msrp: "42150",
    exterior_color: "Deep Sea Blue",
    interior_color: "Gray",
    features: ["AWD"],
    dealer_id: "baytown",
    dealer_name: "Baytown Hyundai",
    latitude: null,
    longitude: null,
    distance_miles: 34,
    source_url: "https://example.test/inventory/baytown-blue",
    source_provider: "fixture",
  },
  {
    id: "houston-white",
    vin: "KM8JCDD11SU000002",
    stock_number: "H2002",
    year: 2025,
    make: "Hyundai",
    model: "Tucson Hybrid",
    trim: "Limited",
    condition: "new",
    mileage: 12,
    advertised_price: "37250",
    msrp: "41980",
    exterior_color: "White Pearl",
    interior_color: "Black",
    features: ["AWD"],
    dealer_id: "houston",
    dealer_name: "Houston Hyundai",
    latitude: null,
    longitude: null,
    distance_miles: 12,
    source_url: "https://example.test/inventory/houston-white",
    source_provider: "fixture",
  },
  {
    id: "katy-blue",
    vin: "KM8JCDD12TU000003",
    stock_number: "K3003",
    year: 2026,
    make: "Hyundai",
    model: "Tucson Hybrid",
    trim: "Limited",
    condition: "new",
    mileage: 5,
    advertised_price: "39500",
    msrp: "42900",
    exterior_color: "Blue Stone",
    interior_color: "Gray",
    features: ["AWD"],
    dealer_id: "katy",
    dealer_name: "Katy Hyundai",
    latitude: null,
    longitude: null,
    distance_miles: 28,
    source_url: "https://example.test/inventory/katy-blue",
    source_provider: "fixture",
  },
];

const searchResult = {
  interpretation: {
    criteria: {
      make: "Hyundai",
      model: "Tucson Hybrid",
      condition: "new",
      trims: ["Limited"],
      years: [2025, 2026],
      home_location: "Houston, TX",
      max_distance_miles: 40,
      max_advertised_price: "40000",
      max_otd_price: null,
      strict_limits: ["advertised"],
      required_features: ["AWD"],
      excluded_features: [],
      preferred_exterior_colors: ["Blue"],
      preferred_interior_colors: [],
      excluded_exterior_colors: [],
      excluded_interior_colors: [],
      hard_constraints: ["New", "AWD"],
      soft_preferences: ["Blue exterior"],
    },
    assumptions: [],
    unresolved_ambiguities: [],
  },
  candidates,
  qualified_count: candidates.length,
  needs_confirmation: [],
  confirmation_count: 0,
} satisfies SearchResult;

function agentRun(vehicleId: string, dealerId: string) {
  return {
    id: `run-${dealerId}`,
    run_id: `run-${dealerId}`,
    thread_id: `thread-${dealerId}`,
    vehicle_id: vehicleId,
    phase: "WAITING_FOR_APPROVAL",
    initial_action_id: `action-${dealerId}`,
    current_action_id: `action-${dealerId}`,
    interaction_id: null,
    last_message_id: null,
    error_code: null,
    created_at: "2026-08-19T20:00:00Z",
    updated_at: "2026-08-19T20:00:01Z",
    events: [],
  };
}

const purchaseWorkspace = {
  id: purchaseId,
  goal: exampleGoal,
  setup_status: "READY",
  decision_status: "GATHERING_OFFERS",
  selected_vehicle_ids: candidates.map((candidate) => candidate.id),
  children: candidates.map((vehicle) => ({
    vehicle,
    agent_run: agentRun(vehicle.id, vehicle.dealer_id),
    workflow_status: "APPROVAL_REQUIRED",
    comparison_status: "IN_PROGRESS",
    creation_error_code: null,
    active_unresolved: true,
  })),
  counts: {
    selected_vehicles: 3,
    linked_children: 3,
    quote_requests_prepared: 3,
    responses_analyzed: 0,
    verified_offers: 0,
    incomplete_offers: 0,
    pending_approvals: 3,
  },
  attention_items: candidates.map((vehicle) => ({
    category: "APPROVAL_REQUIRED",
    vehicle_id: vehicle.id,
    dealer_name: vehicle.dealer_name,
    agent_run_id: `run-${vehicle.dealer_id}`,
    action_id: `action-${vehicle.dealer_id}`,
    message: `${vehicle.dealer_name} quote request is awaiting approval.`,
    requires_buyer_action: true,
  })),
  comparison: null,
  created_at: "2026-08-19T20:00:00Z",
  updated_at: "2026-08-19T20:00:01Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function callsTo(
  fetchMock: { mock: { calls: Parameters<typeof fetch>[] } },
  url: string,
  method?: string,
) {
  return fetchMock.mock.calls.filter(([input, init]) => (
    input === url && (method === undefined || init?.method === method)
  ));
}

const routers: ReturnType<typeof createAppRouter>[] = [];

async function renderApp() {
  if (!window.location.search) window.history.replaceState({}, "", "/agent");
  const router = createAppRouter();
  routers.push(router);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // The first visit to /agent loads the optional screen. Wait for that
  // module, then use the same UI and request assertions on every route.
  await act(() => vi.dynamicImportSettled());
}

afterEach(() => {
  for (const router of routers.splice(0)) router.dispose();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("durable purchase workspace routing", () => {
  it("selects candidates and creates exactly one durable purchase without browser-created child runs", async () => {
    vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(firstCreationId);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/quotes/fixtures` && init?.method === undefined) {
        return jsonResponse([]);
      }
      if (input === `${apiBaseUrl}/candidates/search` && init?.method === "POST") {
        return jsonResponse(searchResult);
      }
      if (input === `${apiBaseUrl}/purchase-runs` && init?.method === "POST") {
        return jsonResponse(purchaseWorkspace, 201);
      }
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse(purchaseWorkspace);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await renderApp();

    fireEvent.click(await screen.findByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();

    const startButton = screen.getByRole("button", { name: "Start buying agent" });
    expect(startButton).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    expect(startButton).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Katy Hyundai" }));
    expect(startButton).toBeEnabled();
    fireEvent.click(startButton);

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    expect(window.location.search).toBe(`?purchase=${purchaseId}`);
    expect(callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST")).toHaveLength(1);
    expect(callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST")[0]?.[1]).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creation_id: firstCreationId,
        goal: exampleGoal,
        vehicle_ids: ["baytown-blue", "houston-white", "katy-blue"],
        from_search: true,
      }),
    });
    expect(callsTo(fetchMock, `${apiBaseUrl}/agent-runs`, "POST")).toHaveLength(0);
  });

  it("retries an ambiguous create with the same logical creation identity", async () => {
    const randomUuid = vi.spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValueOnce(firstCreationId)
      .mockReturnValueOnce(secondCreationId);
    let createCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/quotes/fixtures` && init?.method === undefined) {
        return jsonResponse([]);
      }
      if (input === `${apiBaseUrl}/candidates/search` && init?.method === "POST") {
        return jsonResponse(searchResult);
      }
      if (input === `${apiBaseUrl}/purchase-runs` && init?.method === "POST") {
        createCalls += 1;
        if (createCalls === 1) {
          throw new TypeError("The create response was lost");
        }
        return jsonResponse(purchaseWorkspace, 201);
      }
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse(purchaseWorkspace);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await renderApp();

    fireEvent.click(await screen.findByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Katy Hyundai" }));
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));

    expect(await screen.findByRole("button", { name: "Retry buying agent" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry buying agent" }));

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    expect(window.location.search).toBe(`?purchase=${purchaseId}`);
    const createRequests = callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST");
    expect(createRequests).toHaveLength(2);
    const payloads = createRequests.map(([, init]) => JSON.parse(String(init?.body)) as {
      creation_id: string;
      goal: string;
      vehicle_ids: string[];
    });
    expect(payloads[0]).toEqual(payloads[1]);
    expect(payloads[0]?.creation_id).toBe(firstCreationId);
    expect(randomUuid).toHaveBeenCalledTimes(1);
    expect(callsTo(fetchMock, `${apiBaseUrl}/agent-runs`, "POST")).toHaveLength(0);
  });

  it("uses a new creation identity when a failed attempt changes vehicle selection", async () => {
    const randomUuid = vi.spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValueOnce(firstCreationId)
      .mockReturnValueOnce(secondCreationId);
    let createCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/quotes/fixtures` && init?.method === undefined) {
        return jsonResponse([]);
      }
      if (input === `${apiBaseUrl}/candidates/search` && init?.method === "POST") {
        return jsonResponse(searchResult);
      }
      if (input === `${apiBaseUrl}/purchase-runs` && init?.method === "POST") {
        createCalls += 1;
        if (createCalls === 1) {
          throw new TypeError("The create response was lost");
        }
        return jsonResponse(purchaseWorkspace, 201);
      }
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse(purchaseWorkspace);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await renderApp();

    fireEvent.click(await screen.findByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));
    expect(await screen.findByRole("button", { name: "Retry buying agent" })).toBeEnabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select Katy Hyundai" }));
    expect(screen.getByRole("button", { name: "Start buying agent" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    const createRequests = callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST");
    const payloads = createRequests.map(([, init]) => JSON.parse(String(init?.body)) as {
      creation_id: string;
      vehicle_ids: string[];
    });
    expect(payloads).toEqual([
      {
        creation_id: firstCreationId,
        goal: exampleGoal,
        vehicle_ids: ["baytown-blue", "houston-white"],
        from_search: true,
      },
      {
        creation_id: secondCreationId,
        goal: exampleGoal,
        vehicle_ids: ["baytown-blue", "houston-white", "katy-blue"],
        from_search: true,
      },
    ]);
    expect(randomUuid).toHaveBeenCalledTimes(2);
  });

  it("normalizes only outer goal whitespace when matching an ambiguous retry", async () => {
    const randomUuid = vi.spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValueOnce(firstCreationId)
      .mockReturnValueOnce(secondCreationId);
    let createCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/quotes/fixtures` && init?.method === undefined) {
        return jsonResponse([]);
      }
      if (input === `${apiBaseUrl}/candidates/search` && init?.method === "POST") {
        return jsonResponse(searchResult);
      }
      if (input === `${apiBaseUrl}/purchase-runs` && init?.method === "POST") {
        createCalls += 1;
        if (createCalls === 1) throw new TypeError("The create response was lost");
        return jsonResponse(purchaseWorkspace, 201);
      }
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse(purchaseWorkspace);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await renderApp();

    fireEvent.click(await screen.findByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));
    expect(await screen.findByRole("button", { name: "Retry buying agent" })).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Purchase goal"), {
      target: { value: `  ${exampleGoal}  ` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry buying agent" }));

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    const payloads = callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST")
      .map(([, init]) => JSON.parse(String(init?.body)) as { creation_id: string; goal: string });
    expect(payloads).toHaveLength(2);
    expect(payloads[0]?.creation_id).toBe(firstCreationId);
    expect(payloads[1]?.creation_id).toBe(firstCreationId);
    expect(payloads[1]?.goal).toBe(exampleGoal);
    expect(randomUuid).toHaveBeenCalledTimes(1);
  });

  it("uses a new creation identity when a failed attempt changes the material goal", async () => {
    const changedGoal = `${exampleGoal} I prefer a gray interior.`;
    const randomUuid = vi.spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValueOnce(firstCreationId)
      .mockReturnValueOnce(secondCreationId);
    let createCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/quotes/fixtures` && init?.method === undefined) {
        return jsonResponse([]);
      }
      if (input === `${apiBaseUrl}/candidates/search` && init?.method === "POST") {
        return jsonResponse(searchResult);
      }
      if (input === `${apiBaseUrl}/purchase-runs` && init?.method === "POST") {
        createCalls += 1;
        if (createCalls === 1) throw new TypeError("The create response was lost");
        return jsonResponse({ ...purchaseWorkspace, goal: changedGoal }, 201);
      }
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse({ ...purchaseWorkspace, goal: changedGoal });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await renderApp();

    fireEvent.click(await screen.findByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));
    expect(await screen.findByRole("button", { name: "Retry buying agent" })).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Purchase goal"), { target: { value: changedGoal } });
    // A fresh identity must also come with a new shortlist. Re-selecting
    // the same dealers isolates the goal change from a selection change.
    expect(screen.queryByRole("button", { name: "Start buying agent" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Select Baytown Hyundai" })).toBeNull();
    expect(callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Search inventory" }));
    expect(await screen.findByText("3 qualified candidates")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Baytown Hyundai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Houston Hyundai" }));
    expect(screen.getByRole("button", { name: "Start buying agent" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Start buying agent" }));

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    const payloads = callsTo(fetchMock, `${apiBaseUrl}/purchase-runs`, "POST")
      .map(([, init]) => JSON.parse(String(init?.body)) as { creation_id: string; goal: string });
    expect(payloads.map(({ creation_id: creationId }) => creationId)).toEqual([
      firstCreationId,
      secondCreationId,
    ]);
    expect(payloads[1]?.goal).toBe(changedGoal);
    expect(randomUuid).toHaveBeenCalledTimes(2);
  });

  it("reloads a purchase directly from its durable URL without search or browser run grouping", async () => {
    window.history.replaceState({}, "", `/?purchase=${purchaseId}`);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (input === `${apiBaseUrl}/purchase-runs/${purchaseId}` && init?.method === undefined) {
        return jsonResponse(purchaseWorkspace);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });

    await renderApp();

    expect(await screen.findByRole("heading", { name: "Buying agent" })).toBeVisible();
    expect(screen.getByText(exampleGoal)).toBeVisible();
    expect(callsTo(fetchMock, `${apiBaseUrl}/purchase-runs/${purchaseId}`)).toHaveLength(1);
    expect(callsTo(fetchMock, `${apiBaseUrl}/candidates/search`, "POST")).toHaveLength(0);
    expect(callsTo(fetchMock, `${apiBaseUrl}/agent-runs`, "POST")).toHaveLength(0);
    expect(callsTo(fetchMock, `${apiBaseUrl}/offer-comparisons`, "POST")).toHaveLength(0);
    expect(callsTo(fetchMock, `${apiBaseUrl}/quotes/fixtures`)).toHaveLength(0);
  });
});
