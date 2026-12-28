import { expect, it } from "vitest";
import { deliveryFinding, deliveryTerms } from "./deliveryTerms";

it.each([
  ["Delivery subject to lender approval.", "approval"],
  ["Delivery of the vehicle is subject to FINAL\n lender approval.", "approval"],
  ["This transaction is contingent upon financing approval.", "approval"],
  ["Loan approval is still pending.", "approval"],
  ["Financing is not yet final.", "approval"],
  ["Customer acknowledges conditional delivery.", "conditional"],
  ["Conditional delivery agreement", "conditional"],
  ["SPOT DELIVERY", "conditional"],
  ["This is a spot-delivery agreement.", "conditional"],
  ["Seller may cancel this sale if financing is not approved.", "cancel"],
  ["If we cannot assign this contract, we may cancel the sale.", "cancel"],
  ["If funding fails, purchaser must return the vehicle.", "return"],
  ["Buyer must return vehicle if financing falls through.", "return"],
  ["If the loan isn't approved, you must bring the car back.", "return"],
])("shows the caller exactly which words suggested a condition in %s", (words, kind) => {
  const source = "Customer number 459102\r\n" + words + "\r\nInvoice #12589";
  const finding = deliveryTerms(source);
  expect(finding?.kind).toBe(kind);
  expect(finding?.excerpt).toBe(words);
  expect(source).toContain(finding?.excerpt);
});

it.each([
  "Financing is final. No further approval required.",
  "Conditional delivery does not apply.",
  "No spot delivery. You have full financing approval.",
  "This is not a conditional delivery.",
  "Delivery is not subject to lender approval.",
  "This order is subject to vehicle availability.",
  "Home delivery subject to approval by the warehouse.",
  "Your loan has been approved and funded.",
  "If you change your mind you can return the car.",
  "Please return the vehicle for a safety inspection.",
  "Seller may cancel if title is missing.",
  "A financing offer may be available separately.",
  "Receipt for down payment. Customer takes delivery today.",
  "Return the car if the check bounces.",
  "The dealer will return your trade-in after delivery.",
])("does not infer a funding condition from %s", (words) => {
  expect(deliveryTerms(words)).toBeNull();
});

it("prioritizes a return clause, keeps evidence bounded and emits only fixed question text", () => {
  const sentence = "If funding fails, purchaser must return the vehicle.";
  const source = "Delivery subject to lender approval. " + sentence + " Contact customer 738451. " + "X".repeat(10000);
  const finding = deliveryTerms(source);
  expect(finding).toEqual({ kind: "return", excerpt: sentence });
  const warning = deliveryFinding(finding!.kind);
  expect(warning.detail).toMatch(/return/i);
  expect(warning.question).toMatch(/final.*writing/i);
  expect(JSON.stringify(warning)).not.toMatch(/738451|purchaser|hundred|If funding fails/);
  expect(deliveryTerms("Delivery subject to lender approval " + "n".repeat(900))!.excerpt.length).toBeLessThanOrEqual(220);
});

it("does not let one waived condition hide a second risk", () => {
  const text = "Conditional delivery does not apply. If financing is denied, you must return the car.";
  expect(deliveryTerms(text)?.kind).toBe("return");
});
