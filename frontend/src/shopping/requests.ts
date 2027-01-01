import type { Draft, Thread } from "./schema";

export const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const latest = (thread: Thread) => thread.messages.find((item) => item.decision !== "ignored");
export const priceSubject = (reference: string) => "Written cash price · " + reference;
export const sourceId = (thread: Thread) => latest(thread)?.id ?? null;

export function suggestedDraft(thread: Thread, zip: string, question?: string, fromGarage = false): Draft {
  const source = sourceId(thread);
  const reference = thread.reference;
  const initial = "Is stock " + reference + " still available? Please send a written cash out-the-door quote for registration in " + zip +
    ".\n\nPlease itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. " +
    "Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.";
  const update = "I’m checking a quote for stock " + reference + " and registration ZIP " + zip + ". " +
    (question || "Is it still available? Please send your best current itemized cash out-the-door price " +
      "without dealer financing or a trade-in, including all required costs and the expiration date.");
  const text = source ? (question || "Could you confirm your best itemized cash out-the-door price for stock " +
    reference + " and ZIP " + zip + ", with no dealer financing or trade-in? Please include the expiration date.")
    : fromGarage ? update : initial;
  return { source, subject: (source ? "Re: " : "") + priceSubject(reference),
    body: "Hello,\n\n" + text + "\n\nEmail is best for me. Thank you!" };
}

export function printedQuestion(amount: string, stock: string, zip?: string) {
  const car = stock ? " for stock " + stock : "";
  const location = zip ? " for ZIP " + zip : "";
  return "Does the printed " + amount + " include all required fees, products, taxes and registration" + location +
    ", before any deposit, trade or down payment? Can I pay that cash price" + car +
    " without dealer financing or special eligibility?";
}
