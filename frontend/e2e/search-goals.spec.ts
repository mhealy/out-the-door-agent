import { expect, test, type Page } from "@playwright/test";

// Labeled practice exercises from #57. The lists below come from the buyer's
// requirements and the fictional stock sheet, never from the ranking function.
// Every other ad in this fixed 15-ad market must be ruled out.
type Goal = {
  words: string;
  matches: string[];
  checks: string[];
  answer?: string;
  exact?: string[];
  blocked?: string[];
};

const market = [
  "B-114", "S-216", "C-322", "W-428", "N-125", "E-613", "BP-721", "E-814",
  "P-851", "B-901", "W-912", "N-450", "F-323", "S-310", "P-260",
];

function prices(basis: "advertised" | "out the door", seats: "must have" | "prefer",
  miles: number, matches: string[], checks: string[]): Goal {
  return {
    words: "New 2026 Alder Cove Touring up to $31k " + basis + ", " + seats +
      " heated seats, within " + miles + " miles of 77002",
    matches, checks,
  };
}

const groups: Record<string, Goal[]> = {
  "advertised price, required and preferred equipment": [
    prices("advertised", "must have", 25, ["B-114"], ["S-216", "C-322"]),
    prices("advertised", "must have", 30, ["B-114", "W-428"], ["S-216", "C-322"]),
    prices("advertised", "prefer", 25, ["B-114", "S-216"], ["C-322"]),
    prices("advertised", "prefer", 30, ["B-114", "W-428", "S-216"], ["C-322"]),
  ],
  "written totals, required and preferred equipment": [
    prices("out the door", "must have", 25, [], ["S-216", "C-322"]),
    prices("out the door", "must have", 30, ["W-428"], ["S-216", "C-322"]),
    prices("out the door", "prefer", 25, ["S-216"], ["C-322"]),
    prices("out the door", "prefer", 30, ["W-428", "S-216"], ["C-322"]),
  ],
  "the same car at a boundary, and independent year and trim pairs": [
    { words: "2025 Alder Cove Limited up to $31k advertised within 25 mi", matches: ["N-125"], checks: [] },
    { words: "2025 Alder Cove Limited under $31k advertised", matches: [], checks: [] },
    { words: "2025 Alder Cove Limited under 25 mi of 77002", matches: [], checks: [] },
    { words: "2025 Alder Cove Limited or 2026 Alder Cove SEL within 25 mi", matches: ["E-613", "N-125"], checks: [] },
  ],
  "paint, trim, missing prices and proof of absence": [
    { words: "Alder Cove Blue up to $31k advertised", answer: "Use Blue trim", matches: [], checks: ["BP-721"] },
    { words: "Alder Cove Blue up to $31k advertised", answer: "Use blue exterior", matches: ["B-114"], checks: [] },
    { words: "2026 Alder Cove SEL with heated seats", matches: [], checks: [] },
    { words: "2026 Alder Cove Touring, no sunroof", matches: ["B-114"], checks: ["S-216"] },
  ],
  "body styles, equipment aliases and incomplete availability": [
    { words: "New electric sedan", matches: [], checks: ["F-323"], blocked: ["F-323"] },
    { words: "New truck with 4x4 and towing package", matches: ["S-310"], checks: [] },
    { words: "New 3-row minivan", matches: [], checks: ["P-260"], blocked: ["P-260"] },
    { words: "CPO 2024 Briar Coast Sport, under 21,025 miles", matches: ["E-814", "P-851"], checks: [] },
  ],
  "stale and sold units, shared VINs and incomplete IDs": [
    { words: "Used 2024 Briar Coast Sport, must have heated seats and AWD, within 30 miles",
      matches: ["E-814"], checks: ["P-851", "W-912"], blocked: ["W-912"] },
    { words: "stock B-901", matches: [], checks: [], exact: ["B-901"], blocked: ["B-901"] },
    { words: "stock W-912, within 30 mi", matches: [], checks: ["W-912"], exact: ["W-912"], blocked: ["W-912"] },
    { words: "VIN 1TEST2345R0000012 within 25 miles", matches: ["E-814", "P-851"], exact: ["E-814", "P-851"],
      checks: ["B-114", "S-216", "C-322", "N-125", "E-613", "BP-721", "N-450", "F-323", "S-310", "P-260"] },
  ],
};

type Row = { group: string; ad: { stock: string }; reviewable: boolean };

async function exercise(page: Page, goal: Goal) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Describe a car").click();
  await page.getByLabel("Describe what you want").fill(goal.words);
  await button("Review filters").click();
  if (goal.answer) await button(goal.answer).click();
  const received = page.waitForResponse((r) => r.url().endsWith("/inventory/search") && r.request().method() === "POST");
  await button("Search practice cars").click();
  const response = await received;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ source: "sample", allow_external: false });
  expect(response.request().postData()).not.toContain(goal.words);
  const { results } = await response.json();
  const rows: Row[] = results.rows;
  const ids = (group: string) => rows.filter((row) => row.group === group).map((row) => row.ad.stock);
  expect(rows.map((row) => row.ad.stock).sort()).toEqual([...market].sort());
  expect(ids("match")).toEqual(goal.matches);
  expect(ids("check").sort()).toEqual([...goal.checks].sort());
  const leads = [...goal.matches, ...goal.checks];
  expect(ids("outside").sort()).toEqual(market.filter((id) => !leads.includes(id)).sort());
  expect(results.counts).toEqual({ match: goal.matches.length, check: goal.checks.length, outside: market.length - leads.length });
  for (const row of rows) {
    if (!leads.includes(row.ad.stock) || goal.blocked?.includes(row.ad.stock)) expect(row.reviewable).toBe(false);
  }
  const area = page.getByRole("region", { name: "Search results" });
  const cards = area.getByRole("article");
  const visible = goal.exact ?? leads;
  await expect(cards).toHaveCount(visible.length);
  for (const id of visible) {
    const card = area.getByRole("article", { name: new RegExp(id + "$") });
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Review car" }))
      .toHaveCount(goal.blocked?.includes(id) ? 0 : 1);
  }
  if (visible.length) await expect(cards.first()).toHaveAccessibleName(new RegExp(visible[0] + "$"));
}

for (const [name, goals] of Object.entries(groups)) {
  test("buyer goals · " + name, async ({ page }) => {
    await page.goto("/search");
    await expect(page.getByRole("heading", { name: "1 match", exact: true })).toBeVisible();
    const posts: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") posts.push(new URL(r.url()).pathname); });
    for (const goal of goals) await test.step(goal.words + " " + (goal.answer ?? ""), () => exercise(page, goal));
    expect(posts).toEqual(goals.map(() => "/api/inventory/search"));
  });
}
