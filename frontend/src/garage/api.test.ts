import { afterEach, describe, expect, it, vi } from "vitest";

import { getCapabilities } from "./api";
import { readQuote } from "./quoteReader";
import { blankQuote } from "./model";

afterEach(() => vi.unstubAllGlobals());

function supply(data: unknown) {
  const response = vi.fn(async () => Response.json(data));
  vi.stubGlobal("fetch", response);
  return response;
}

describe("matching reader responses to what the buyer approved", () => {
  const source = "Selling price $24,500.\nNo required extras.";
  const good = {
    quote: { ...blankQuote(), source, selling_price: "24500" },
    reference: "", notes: [], evidence: { selling_price: "Selling price $24,500" },
    fine_print: ["No required extras."],
  };

  it.each(["local", "openai"] as const)("keeps the original whitespace after a %s read", async (mode) => {
    const text = "\u0085\u2002 \n" + source + "\n\n ";
    const response = supply(good);
    const draft = await readQuote(text, mode, new AbortController().signal);
    expect(draft.quote.source).toBe(text);
    expect(draft.quote.reviewed).toBe(false);
    expect(response).toHaveBeenCalledOnce();
  });

  it("keeps partial fields only in a requested AI correction", async () => {
    supply({ ...good, omitted_fields: ["government_fees"] });
    await expect(readQuote(source, "local")).rejects.toThrow();
    await expect(readQuote(source, "openai")).rejects.toThrow();
    expect((await readQuote(source, "openai", undefined, { keepSupportedFields: true })).omitted_fields)
      .toEqual(["government_fees"]);
    supply({ ...good, omitted_fields: ["A dealer-supplied message"] });
    await expect(readQuote(source, "openai", undefined, { keepSupportedFields: true })).rejects.toThrow();
  });

  it.each([
    { quote: { ...good.quote, source: "Earlier email with private information." } },
    { quote: { ...good.quote, reviewed: true } },
    { evidence: { selling_price: "A different seller's price." } },
    { fine_print: ["Financing is required."] },
    { evidence: { selling_price: "" } },
  ])("refuses to apply stale text or unverified evidence", async (patch) => {
    supply({ ...good, ...patch });
    await expect(readQuote(source, "local")).rejects.toThrow(/verify|match/i);
  });

  it("does not enable paid reading based on ambiguous capabilities", async () => {
    for (const data of [{ ai_available: "false", demo_mode: "live" }, { ai_available: true }, {}]) {
      supply(data);
      await expect(getCapabilities()).rejects.toThrow();
    }
    const data = { demo_mode: "sample", ai_available: false };
    supply(data);
    expect(await getCapabilities()).toEqual(data);
  });
});

it("a listed amount needs its own matching price evidence in the original text", async () => {
  const text = "New 2026 Civic sedan $25,920 plus tax, title and $399 film.";
  const draft = {
    quote: { ...blankQuote(), source: text }, notes: [], reference: "",
    advertised_price: "25920", evidence: { advertised_price: "New 2026 Civic sedan $25,920" },
  };
  supply(draft);
  expect((await readQuote(text, "local")).advertised_price).toEqual("25920");
  for (const invalid of [
    { evidence: {} }, { advertised_price: "2500" }, { advertised_price: "2026" },
    { advertised_price: "399" }, { advertised_price: "2592" }, { advertised_price: "0" },
  ]) {
    supply({ ...draft, ...invalid });
    await expect(readQuote(text, "local")).rejects.toThrow();
  }
});
