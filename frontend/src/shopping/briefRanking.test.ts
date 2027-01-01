import { expect, it } from "vitest";
import { blankListing, blankQuote, type Listing } from "../garage/model";
import type { Check } from "../garage/review";
import { cashSummary } from "./attention";
import { buildBrief, savedBrief } from "./brief";
import { practicePurchase } from "./practice";

const asOf = "2026-12-31";
const now = asOf + "T18:45:00.000Z";
const recorded = "2026-11-30T12:30:00.000Z";

function comparison() {
  const plan = practicePurchase();
  const box = plan.shopping!;
  box.threads = [box.threads[0]];
  const other = plan.listings[0];
  const first = { ...blankListing(), dealer: "Airport Mazda", vehicle: "2026 Mazda CX-5 Preferred AWD",
    notes: "Personal notes", url: "https://private.example/listing", quoteAt: recorded, updated: now };
  first.offer.reference = "Stock #AP-90";
  plan.listings = [other, first];
  const quote = (car: Listing, total: number, rank: number): Check => {
    car.offer.quote = { ...blankQuote(), reviewed: true, terms: "cash", addons: "none",
      selling_price: String(total - 2180), claimed_otd: String(total), source: "Fictional private worksheet",
      charges: [{ name: "Doc", kind: "dealer", amount: "225" }, { name: "Tax", kind: "government", amount: "1955" }] };
    return { id: car.offer.id, status: "ready", effective_terms: "cash", valid_through: null, rank,
      calculated_total: String(total), difference: "0", delta_from_listing: null, budget_remaining: "1987",
      finance_price: null, restrictions: [], issues: [], evidence: {},
      subtotals: { dealer: "225", government: "1955", addon: null, optional: null, credit: null } };
  };
  const checks = [quote(other, 30500, 2), quote(first, 29500, 1)];
  const build = () => buildBrief(plan, cashSummary(plan, checks, []), [], asOf);
  return { plan, box, first, other, quote, checks, build };
}

it("lists the actual garage winner once, with its identity and date on the phone and in a saved copy", () => {
  const { first, other, build } = comparison();
  const brief = build();
  expect(brief.headline).toBe("$29,500 · Airport Mazda");
  expect(brief.rows.map((row) => row.id)).toEqual([first.offer.id, other.offer.id]);
  expect(brief.rows[0]).toMatchObject({ dealer: first.dealer, vehicle: first.vehicle, reference: "AP-90",
    amount: "29500", focus: "current" });
  const html = savedBrief(brief, now);
  const document = new DOMParser().parseFromString(html, "text/html");
  const rows = document.querySelectorAll("article");
  expect(rows).toHaveLength(2);
  for (const text of ["AP-90", first.vehicle, "$29,500", "Saved Nov 30, 2026", "Dealer date unknown"]) {
    expect(rows[0].textContent).toContain(text);
  }
  expect(html).not.toMatch(/Personal notes|Fictional private|1987|1,987|@shopping|@dealer|private\.example|days ago/);
});

it("uses the exact listing for equal totals and repeated dealer names", () => {
  const { other, first, checks, quote, build } = comparison();
  first.dealer = other.dealer;
  checks[0] = quote(other, 29500, 1);
  const brief = build();
  expect(brief.caption).toContain("Tied");
  expect(brief.rows.map((row) => row.reference).sort()).toEqual(["AP-90", "HW402"]);
  expect(brief.rows.map((row) => row.amount)).toEqual(["29500", "29500"]);
});

it("keeps the winner visible without silently dropping a stop", () => {
  const { box, checks, first, quote, build } = comparison();
  box.threads[0].closed = true;
  checks[0].rank = 1;
  checks[0].valid_through = "2027-01-01";
  // Make the closed contact the cheaper car.
  checks[1] = quote(first, 31500, 2);
  const brief = build();
  const stopped = brief.rows.find((row) => row.id === box.threads[0].listingId);
  expect(brief.headline).toContain(box.threads[0].dealer);
  expect(stopped).toMatchObject({ amount: "30500", through: "2027-01-01" });
  expect(JSON.stringify(stopped)).toMatch(/contact stopped|no further outreach/i);
  const doc = new DOMParser().parseFromString(savedBrief(brief, now), "text/html");
  const contact = [...doc.querySelectorAll("article")].find((el) => el.textContent?.includes("Contact stopped"));
  expect(contact?.textContent).toContain("Reviewed cash quote · $30,500");
  expect(contact?.textContent).not.toContain("Contact stopped · $30,500");
});

it.each(["held", "missing", "unavailable", "unreviewed", "unchecked"] as const)(
  "never recreates an independent price from raw fields when %s", (why) => {
    const { first, plan, checks, box } = comparison();
    if (why === "held") first.needsNewQuote = true;
    if (why === "missing") first.offer.quote!.source = "";
    if (why === "unreviewed") first.offer.quote!.reviewed = false;
    if (why === "unchecked") box.more = true;
    const brief = buildBrief(plan, cashSummary(plan, checks, []), [], why === "unavailable" ? undefined : asOf);
    expect(JSON.stringify(brief)).not.toMatch(/Airport Mazda|AP-90|29500|29,500/);
    expect(savedBrief(brief, now)).not.toContain("$29,500");
  },
);

it("a garage reference containing a message or address cannot enter the export as an ID", () => {
  const { first, build } = comparison();
  first.offer.reference = "Call back private@dealer.example";
  first.vehicle += " <img src=x> contact@dealer.example";
  const html = savedBrief(build(), now);
  expect(html).toContain("Airport Mazda");
  expect(html).not.toMatch(/Call back|dealer\.example|<img/);
  expect(html).toContain("&lt;img");
});

it("keeps a ranked car distinct from a previous conversation for the same listing", () => {
  const { other, box, build } = comparison();
  const previous = box.threads[0].dealer;
  other.dealer = "Airport South";
  other.vehicle = "2026 Mazda CX-50";
  other.offer.reference = "AP-91";
  const { rows } = build();
  expect(rows.find((r) => r.dealer === previous)).toMatchObject({ action: "Listing changed" });
  expect(rows.find((r) => r.dealer === previous)?.amount).toBeUndefined();
  expect(rows.find((r) => r.dealer === "Airport South")).toMatchObject({ reference: "AP-91",
    amount: "30500", garage: true });
});

it("shows every ranked vehicle once with the lowest at the top even if it was entered last", () => {
  const { first, checks, plan, quote, build } = comparison();
  for (let i = 0; i < 23; i++) {
    const item = { ...blankListing(), dealer: "Branch " + i, vehicle: first.vehicle };
    item.offer.reference = "B-" + (1200 + i);
    plan.listings.unshift(item);
    checks.unshift(quote(item, 31000 + i, i + 3));
  }
  const brief = build();
  expect(brief.rows).toHaveLength(25);
  expect(brief.rows[0]).toMatchObject({ reference: "AP-90", amount: "29500" });
  expect(new Set(brief.rows.map((r) => r.id)).size).toBe(25);
  expect(brief.rows.every((r) => r.amount)).toBe(true);
  const doc = new DOMParser().parseFromString(savedBrief(brief, now), "text/html");
  expect(doc.querySelectorAll("article")).toHaveLength(25);
  expect(doc.querySelector("article")?.textContent).toContain("AP-90");
});

it("shows the date of an applied email rather than today's export time or private content", () => {
  const { other, box, build } = comparison();
  box.threads[0].messages = [{ id: crypto.randomUUID(), subject: "", body: other.offer.quote!.source,
    sender: box.threads[0].recipient, date: "2026-10-01T00:00:00Z", receivedAt: now,
    decision: "applied", attachments: 0 }];
  const brief = build();
  expect(brief.rows[1]).toMatchObject({ date: "Email dated Oct 1, 2026" });
  const html = savedBrief(brief, now);
  expect(html).toContain("Email dated Oct 1, 2026");
  expect(html).not.toMatch(/Fictional private|days ago|@hawthorn|@shopping/);
});
