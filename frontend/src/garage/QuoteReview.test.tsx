import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import type { Check } from "./review";
import { ReviewIssues } from "./QuoteReview";

const check: Check = {
  id: "west", status: "incomplete", effective_terms: "cash", valid_through: null,
  rank: null, calculated_total: null, difference: null, delta_from_listing: null, budget_remaining: null,
  subtotals: { dealer: "225", government: "1955", addon: null, optional: null, credit: null },
  issues: [], evidence: {},
};

it("drops a resolved payment conflict when another conflict with the same code remains", () => {
  const amount = { code: "price_conflict", detail: "Another price applies.", request: null, excerpts: ["Amount due $30,800"] };
  const payment = { code: "price_conflict", detail: "Balance differs.", request: null, excerpts: ["Deposit paid $500"] };
  const terms = { code: "terms", detail: "Confirm cash terms.", request: null };
  const view = render(<ReviewIssues check={{ ...check, issues: [terms, payment, amount] }}/>);
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  view.rerender(<ReviewIssues check={{ ...check, issues: [amount] }}/>);
  expect(screen.queryByText(/Deposit paid/)).toBeNull();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByText(/Amount due/)).toBeVisible();
});
