import { expect, it } from "vitest";
import { cashSummary } from "./attention";
import { buildBrief, savedBrief } from "./brief";
import { practicePurchase, simulate } from "./practice";
import { capture, changeThread, draftFor, getThread, markWithdrawn, pending } from "./workflow";

const timestamp = "2027-03-08T19:15:28.000Z";
const day = timestamp.slice(0, 10);

it("groups unresolved decisions ahead of unstarted conversations and never infers a checked price", () => {
  const start = practicePurchase();
  const [first, second, third] = start.shopping!.threads;
  const initial = simulate(start, second.listingId, draftFor(start, second.listingId));
  const more = simulate(initial, third.listingId, draftFor(initial, third.listingId));
  const current = getThread(more, third.listingId);
  const stopped = markWithdrawn(more, current.listingId, pending(current)!.id);
  const brief = buildBrief(stopped, cashSummary(stopped, [], []), [], day);
  expect(brief.rows.map((r) => r.id)).toEqual([second.listingId, first.listingId, third.listingId]);
  expect(brief.rows.map((r) => r.action)).toEqual(["Check reply", "Review request", "Retired"]);
  expect(brief.headline).toBe("No verified cash prices yet");
  expect(brief.decisions).toBe(1);
  expect(JSON.stringify(brief)).not.toMatch(/29140|29,140|@|85004|30000/);
});

it("keeps a missing submission receipt first and cannot mislabel it as sent", () => {
  const start = practicePurchase();
  const seller = start.shopping!.threads[2];
  const first = simulate(start, seller.listingId, draftFor(start, seller.listingId));
  const current = getThread(first, seller.listingId);
  const plan = changeThread(first, seller.listingId, {
    outgoing: [{ ...current.outgoing[0], status: "unknown" }],
  });
  const brief = buildBrief(plan, cashSummary(plan, [], []), [], undefined);
  expect(brief.rows[0]).toMatchObject({ id: seller.listingId, action: "Verify submission" });
  expect(brief.rows[0].detail).toContain("Check the receipt");
  expect(brief.headline).toContain("Recheck");
  expect(brief.rows[0].amount).toBeUndefined();
});

it("exports only the selected decision facts and timestamp, with no remote requests, HTML interpretation or private fields", () => {
  const original = practicePurchase();
  const seller = original.shopping!.threads[0];
  const plan = capture(original, [{
    id: crypto.randomUUID(), sender: seller.recipient, body: "private financing. Secret customer text",
    subject: "Hidden from snapshot", attachments: 0, receivedAt: timestamp, decision: "pending",
  }]).plan;
  plan.name = "Personal purchase name";
  plan.listings[0].notes = "Never expose this note";
  plan.listings[0].url = "https://dealer.example/anything";
  plan.shopping!.threads[0].dealer = plan.listings[0].dealer = 'Smith & <img src="https://outside.example" onerror="bad()">';
  const current = buildBrief(plan, cashSummary(plan, [], []), [], day);
  const html = savedBrief(current, timestamp);
  expect(html).toContain(timestamp);
  expect(html).toContain("Saved copy");
  expect(html).toContain("Practice");
  expect(html).not.toMatch(/Secret customer|Hidden from snapshot|Never expose|Personal purchase|@shopping|@hawthorn|30000|30,000|85004|dealer.example/);
  expect(html).toContain("Smith &amp; &lt;img");
  const document = new DOMParser().parseFromString(html, "text/html");
  expect(document.querySelector("img, iframe, script, form, a, link, object, video, [src]")).toBeNull();
  expect(document.querySelector("meta[http-equiv]")?.getAttribute("content")).toContain("default-src 'none'");
  expect(html.length).toBeLessThan(16_000);
});
