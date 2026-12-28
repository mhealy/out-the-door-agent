import { describe, expect, it } from "vitest";
import { chargeLabels } from "./model";
import { orderAmounts } from "./orderCapture";
import { proposeOrder } from "./orderProposal";
import type { Sheet } from "./visit";

const quote: Sheet = {
  dealer: "", vehicle: "", color: "", reference: "PS415", sample: false,
  asOf: "2026-12-28", excluded: [], validity: "", total: "29500",
  lines: [
    { name: "Selling price", detail: "", amount: "27100", credit: false, cost: "$27,100.00" },
    { name: "doc fee", detail: chargeLabels.dealer, amount: "175", credit: false, cost: "$175.00" },
    { name: "tax, title and registration", detail: chargeLabels.government, amount: "2225", credit: false, cost: "$2,225.00" },
  ],
};
const head = "Cumberland · Stock #PS415 · 2026 Civic Sport";
const swap = [head, "Selling price $27,100", "Documentation fee: $175",
  "Tax, title and registration $1,329.99", "Protection package $895.01", "Total $29,500"].join("\n");
const split = ["Buyer’s order", "Stock #PS415", "Selling price $27100.00", "Doc fee 175.00",
  "State sales tax $1950", "Title fee $100", "Registration $175", "OTD $29,500"].join("\r\n");
const propose = (source: string, sheet = quote) => proposeOrder(sheet, source, orderAmounts(source));

describe("complete order suggestions for buyer review", () => {
  it("suggests a different fee, a named product and the total without mutating the quote", () => {
    const copy = structuredClone(quote);
    const proposal = propose(swap)!;
    expect(proposal.choices.map(({ field }) => field)).toEqual(["0", "1", "2", "charge", "total"]);
    expect(proposal.choices[3].name).toBe("Protection package");
    expect(proposal.audit.changes.map(x => x.delta)).toEqual([-89501, 89501]);
    expect(proposal.audit).toMatchObject({ totalChange: 0, remainder: 0, incomplete: 0 });
    expect(quote).toEqual(copy);
  });

  it("reconciles split fees by label even if the title and dealer fee have the same amount", () => {
    const source = split.replace("Title fee $100", "Title fee $175").replace("Registration $175", "Registration $100");
    const proposal = propose("\n" + source + "\n")!;
    expect(proposal.choices.map(x => x.field)).toEqual(["0", "1", "group:2", "group:2", "group:2", "total"]);
    expect(proposal.audit.changes).toEqual([]);
    expect(proposal.groups[0].parts.map(x => x.name)).toEqual(["State sales tax", "Title fee", "Registration"]);
    expect(proposal.groups[0].amount).toBe("2225.00");
  });

  it("keeps real changes, including a higher total, visible to the buyer", () => {
    const changed = swap.replace(head, "VIN: 1HGCM82633A004352").replace("Protection package", "KEY PROTECTION")
      .replace("1,329.99", "2,225").replace("Total $29,500", "Out-the-door total $30,395.01");
    const proposal = propose(changed, { ...quote, reference: "1HGCM82633A004352" })!;
    expect(proposal.audit.totalChange).toBe(89501);
    expect(proposal.audit.changes).toMatchObject([{ name: "KEY PROTECTION", separate: true, delta: 89501 }]);
  });

  it("allows an order heading but no extra heading, misplaced or unrecognized terms", () => {
    expect(propose("Buyer’s order · " + swap)?.audit.totalChange).toBe(0);
    expect(propose("Buyer’s order\nBuyer’s order · " + swap)).toBeNull();
    for (const prefix of ["Plus Fees", "Estimated Taxes", "Cashback", "Financing Only", "Lease Offer",
      "Pending Approval", "Add Ons Extra", "Payments Excluded", "Nonrefundable Deposit"]) {
      expect(propose(swap.replace("Cumberland", prefix)), prefix).toBeNull();
    }
    expect(propose(swap, { ...quote, dealer: "Another Dealer" })).toBeNull();
    expect(propose(swap, { ...quote, vehicle: "2027 Honda Civic Sport" })).toBeNull();
    expect(propose(swap, { ...quote, dealer: "Cumberland", vehicle: "2026 Honda Civic Sport" })).not.toBeNull();
  });

  it("never guesses through extra terms, truncated figures, repeated labels or incomplete identity", () => {
    const unsupported = [
      "", "PS415", "Stock #PS415-B", "Stock #PS415\nStock #PS415", "Stock #PS415 and Stock #PS435",
      "VIN PS415", "Stock #PS415 · VIN 123", "Stock #PS415 · after trade", "Stock #PS415 $1000",
      "Stock #PS415\n$299 fee excluded", "Deposit · Stock #PS415 · 2026 Civic Sport",
      "Stock #PS415\n2.9% APR", "Stock #PS415\nBuyer pays tax", "Stock #PS415\nDown payment 2500",
    ].map(prefix => swap.replace(head, prefix));
    unsupported.push(
      swap.replace("29,500", "29,500.01"), swap.replace("Total", "Financed total"),
      swap.replace("Protection package", ""), swap.replace("Protection package", "Previous balance"),
      swap.replace("Protection package", "Registration"), swap.replace("Protection package", "Doc fee"),
      swap.replace("package", "package (financing only)"), swap.replace("$895.01", "$895.01 per month"),
      swap.replace("$895.01", "$895.01\nProtection package $0"), swap.replace("$895.01", "$795.01\nProtection package $100"),
      swap.replace("$895.01", "$895.01 / $895.01"), swap.replace("$895.01", "$895.01\nDestination 9,95"),
      swap.replace("fee:", "fee: $1  "), swap.replace("$175", "$175 + $0"), swap.replace("$175", "$175\nTax 7.00%"),
      swap.replace("$175", "(-$175)"), swap.replace("Documentation fee: $175", "Window tint $175"),
      swap.replace("$175", "175"), swap.replace("$175", "$175\nExcluded"), swap.replace("$175", "$175."),
      swap.replace("Total $29,500", "Total $29,500\nOTD $29,500"), swap + "\nOffer expires today",
      ["Total $29,500", ...swap.split("\n").slice(0, -1)].join("\n"),
      split.replace("Title fee", "State tax"), split.replace("Registration", "Registration plan"),
      split.replace("Title fee $100", "Tax, title and registration $100"),
    );
    for (const source of unsupported) expect(propose(source), source).toBeNull();
  });

  it("cannot substitute missing quote evidence, conflicting eligibility, duplicate labels or a stale scan", () => {
    for (const bad of [
      { reference: "" }, { reference: "PS145" }, { financingRequired: true as const },
      { excluded: ["Protection package ($895.01)"] }, { total: "29500.01" },
      { lines: [...quote.lines, { ...quote.lines[1], amount: "0" }] },
      { lines: [...quote.lines, { ...quote.lines[1], name: "Deposit", amount: "0" }] },
    ]) expect(propose(swap, { ...quote, ...bad })).toBeNull();
    expect(proposeOrder(quote, swap.replace("$175", "$176"), orderAmounts(swap))).toBeNull();
    expect(proposeOrder(quote, swap, orderAmounts(swap).slice(1))).toBeNull();
  });

  it("does not map a payment, discount or trade to a quoted charge even with a matching name", () => {
    for (const name of ["Cash down", "Payment", "Trade", "Loan rebate", "Discount", "Interest", "Delivery after trade"]) {
      const lines = quote.lines.map((row, i) => i === 1 ? { ...row, name } : row);
      expect(propose(swap.replace("Documentation fee", name), { ...quote, lines }), name).toBeNull();
    }
  });
});
