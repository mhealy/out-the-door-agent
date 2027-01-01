import { describe, expect, it } from "vitest";
import { replyAtTop } from "./thread";

describe("choosing a current message locally", () => {
  const current = "Selling price $26,000.\n\nOTD $28,900.\nPlus tax, title and registration.";
  it.each([
    "  > Older quote: OTD $25,500.", "On December 1, Sales wrote:", "------ Original message ------",
    "-----Forwarded message-----", "Your offer:", "Your message:", "From: Jesse <jesse@example.test>",
  ])("retains every word above %s including the disclaimer", (separator) => {
    const source = `${current}\r\n\r\n${separator}\r\nOTD $26,100.\r\n> OTD $25,500.`;
    expect(replyAtTop(source)).toBe(current);
  });
  it.each([current, "This replaces your offer: OTD $27,000.", "We wrote: OTD $27,000.",
    "Please contact Sam@example.test", "From: Bay Auto", "OTD $30,000.\n--- Fine print ---\nAdd $1,000."])(
    "leaves a single reply intact", (body) => expect(replyAtTop(body)).toBeNull());
  it("does not invent a current reply or strip a withdrawal", () => {
    expect(replyAtTop("> OTD $27,000.")).toBe("");
    expect(replyAtTop("Sorry, that car sold.\n\nOn Monday, Dealer wrote:\n> " + current)).toBe("Sorry, that car sold.");
  });
});
