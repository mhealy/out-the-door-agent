import { afterEach, describe, expect, it, vi } from "vitest";
import { choicesLabel, featurePriority, initialSearch, providerNames, setPriority, toDraft, toSearch } from "./filters";
import { parseSentence } from "./sentence";
import { readSaved, removeSearch, saveSearch, searchKey } from "./saved";
import { runSearch } from "./api";

const sample = initialSearch("sample");
const dealer = initialSearch("dealer");
afterEach(() => localStorage.removeItem(searchKey));

describe("one set of filters", () => {
  it("shows exactly the common names the provider can receive after normalizing spaces", () => {
    const car = toDraft(sample).choices[0];
    const choices = [
      { ...car, make: "  Hyundai ", model: "Santa   Fe", trim: "SEL" },
      { ...car, make: "Hyundai", model: " Santa Fe ", trim: "Limited" },
    ];
    const filters = toSearch({ ...toDraft(sample), source: "autodev", choices }).filters;
    expect(filters.choices.map((c) => c.model)).toEqual(["Santa Fe", "Santa Fe"]);
    expect(providerNames(choices)).toEqual(["Hyundai", "Santa Fe"]);
    expect(providerNames([{ ...choices[0], model: "" }, choices[1]])).toEqual(["Hyundai"]);
    expect(providerNames([{ ...choices[0], make: "hyundai" }, choices[1]])).toEqual(["Santa Fe"]);
    expect(providerNames([])).toEqual([]);
    expect(providerNames([{ ...car, make: "Škoda", model: "Enyaq iV" }])).toEqual(["Škoda", "Enyaq iV"]);
    for (const model of ["A,B", "RX*", "1TEST2345T0000001", "1test2345t0000001"]) {
      expect(providerNames([{ ...car, model }])).toEqual(["Alder"]);
    }
  });

  it("cannot spend a provider request just because the submitted source is external", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected request"));
    try {
      const external = { ...sample, source: "autodev" as const, allow_external: true };
      await expect(runSearch(external, new AbortController().signal)).rejects.toThrow(/confirm this search/i);
      expect(network).not.toHaveBeenCalled();
    } finally { network.mockRestore(); }
  });

  it("keeps practice defaults separate from real searches and round trips a reviewed request", () => {
    expect(sample.filters).toMatchObject({
      zip_code: "77002", required: ["Heated seats"], price_limit: "31000",
      choices: [{ make: "Alder", model: "Cove", trim: "Touring", min_year: 2026, max_year: 2026 }],
    });
    expect(dealer.filters).toMatchObject({ zip_code: "", price_limit: null, choices: [], required: [] });
    expect(toSearch(toDraft(sample))).toEqual(sample);
    expect(() => toSearch(toDraft(dealer))).toThrow(/ZIP/);
    expect(choicesLabel(sample.filters)).toBe("New 2026 Alder Cove Touring");
  });
  it("lets a buyer change a feature's priority without making it both required and excluded", () => {
    let fields = sample.filters;
    for (const priority of ["preferred", "avoided", "required", "none"] as const) {
      fields = setPriority(fields, "Heated seats", priority);
      expect(featurePriority(fields, "Heated seats")).toBe(priority);
      expect([...fields.required, ...fields.preferred, ...fields.avoided]).toHaveLength(priority === "none" ? 0 : 1);
    }
    expect(sample.filters.required).toEqual(["Heated seats"]);
  });
  it.each([
    ["zip_code", "1234"], ["zip_code", "90210-5555"], ["radius", "0"], ["radius", "1.5"],
    ["radius", "501"], ["price_limit", "1e6"], ["price_limit", "2.991"], ["price_limit", "0"],
    ["max_mileage", "1,2"], ["max_mileage", "20.5"], ["reference", "Stock 123"],
  ])("does not quietly broaden an invalid %s of %s", (key, value) => {
    expect(() => toSearch({ ...toDraft(sample), [key]: value })).toThrow();
  });
  it("requires each alternative to constrain the search", () => {
    const form = toDraft(sample);
    form.choices.push({ make: " ", model: "", trim: "", min_year: "", max_year: "" });
    expect(() => toSearch(form)).toThrow(/choice/);
    form.choices[1] = { make: "Briar", model: "Coast", trim: "Sport", min_year: "2026", max_year: "2024" };
    expect(() => toSearch(form)).toThrow(/year/);
  });
});

describe("optional on-device quick fill always returns to editable filters", () => {
  it("understands ad and final limits, strict and inclusive, without sending raw text", () => {
    const draft = parseSentence(
      "New 2026 Alder Cove Touring under $31k out the door within 25 miles of 77002, must have heated seats and AWD, prefer a sunroof",
      toDraft(dealer),
    );
    expect(toSearch(draft)).toEqual({
      ...sample, source: "dealer",
      filters: { ...sample.filters, price_basis: "otd", under_price: true, required: ["Heated seats", "AWD"], preferred: ["Sunroof"] },
    });
    const result = parseSentence("up to $30,000.75 advertised, CPO SUV, under 30 miles from 00601, no sunroof", toDraft(sample));
    expect(toSearch(result).filters).toMatchObject({
      price_limit: "30000.75", price_basis: "ad", under_price: false, condition: "cpo", choices: [],
      body: "SUV", avoided: ["Sunroof"], zip_code: "00601", radius: 30, under_radius: true,
    });
  });
  it("does not cross year and trim pairs", () => {
    const result = parseSentence("new 2025 Alder Cove Limited or 2026 Alder Cove SEL, up to $32k ad price", toDraft(sample));
    expect(toSearch(result).filters).toMatchObject({
      choices: [
        { make: "Alder", model: "Cove", trim: "Limited", min_year: 2025, max_year: 2025 },
        { make: "Alder", model: "Cove", trim: "SEL", min_year: 2026, max_year: 2026 },
      ], price_limit: "32000", required: [], zip_code: "77002",
    });
  });
  it("can start with a use case or a known reference, keeping a leading-zero ZIP", () => {
    const result = parseSentence("used SUV, up to 45k on the odometer, must have a third row, prefer all-wheel drive, grey exterior, no black interior, within 40 mi of 02116", toDraft(sample));
    expect(toSearch(result).filters).toMatchObject({
      condition: "used", body: "SUV", required: ["Third row"], preferred: ["AWD"], exterior: "Gray",
      avoid_interior: "Black", zip_code: "02116", radius: 40, max_mileage: 45000, price_limit: null,
    });
    const stock = parseSentence("stock #S-216", toDraft(sample));
    expect(toSearch(stock).filters).toMatchObject({ reference: "S-216", reference_kind: "stock", choices: [], required: [], condition: "any" });
  });
  it.each([
    "stock S1,234", "vin 1TEST2345R0000,012", "near 77,002",
    "under $30,000 advertised, stock S1,234", "stock 01,234, under 20,000 miles",
    "stock A1,2345", "under $30,00", "under 1,200,50 miles",
  ])("does not guess an identifier or a badly grouped amount in %s", (text) => {
    expect(() => parseSentence(text, toDraft(dealer))).toThrow(/VIN|reference|stock|amount|filter|miles/i);
  });
  it("interprets grouping separators only inside amounts and leaves stock punctuation intact", () => {
    const phrase = "under $30,000.75 advertised, stock #001.S-216, up to 25,000 miles on the odometer, near 00601";
    expect(toSearch(parseSentence(phrase, toDraft(dealer))).filters).toMatchObject({
      price_limit: "30000.75", under_price: true, reference: "001.S-216", max_mileage: 25000, zip_code: "00601",
    });
  });
  it("asks before treating a final period as part of a stock number but never includes it in a VIN", () => {
    const stock = "stock B-901.";
    expect(() => parseSentence(stock, toDraft(sample))).toThrow(/period.*stock number/i);
    expect(parseSentence(stock, toDraft(sample), { stockPeriod: "remove" }).reference).toBe("B-901");
    expect(parseSentence(stock, toDraft(sample), { stockPeriod: "keep" }).reference).toBe("B-901.");
    expect(toSearch({ ...toDraft(sample), reference: "B-901.", reference_kind: "stock" }).filters.reference).toBe("B-901.");
    for (const mark of [".", "?", "!"]) {
      const parsed = parseSentence("VIN 1TEST2345R0000012" + mark, toDraft(sample));
      expect(parsed).toMatchObject({ reference: "1TEST2345R0000012", reference_kind: "vin" });
    }
  });
  it("keeps VIN and stock number separate even if both look like a VIN", () => {
    for (const kind of ["stock", "vin"] as const) {
      const fields = parseSentence(kind + " 1test2345t0000001", toDraft(sample));
      expect(toSearch(fields).filters).toMatchObject({ reference: "1TEST2345T0000001", reference_kind: kind });
    }
    expect(() => toSearch({ ...toDraft(sample), reference: "T-234", reference_kind: "vin" })).toThrow(/vin/i);
    expect(toSearch({ ...toDraft(sample), reference: "", reference_kind: "vin" }).filters.reference_kind).toBe("auto");
  });
  it("supports common real models without treating model suffixes as equipment", () => {
    const a = parseSentence("new Hyundai Tucson Hybrid Limited, under $39k OTD", toDraft(sample));
    expect(toSearch(a).filters.choices).toMatchObject([{make: "Hyundai", model: "Tucson Hybrid", trim: "Limited"}]);
    const b = parseSentence("used Toyota RAV4 Hybrid or Honda CR-V, up to $29.5k advertised", toDraft(sample));
    expect(toSearch(b).filters).toMatchObject({
      choices: [{ make: "Toyota", model: "RAV4 Hybrid" }, { make: "Honda", model: "CR-V" }],
      price_limit: "29500",
    });
  });
  it("keeps year ranges, aliases, trims and strict odometer limits with the right cars", () => {
    const typed = "I'm looking for a used 2022–2024 Honda CRV EX-L or 2023+ Toyota Rav 4 XLE, under 45k miles within 30 mi of 02116, under $30k OTD";
    expect(toSearch(parseSentence(typed, toDraft(dealer))).filters).toMatchObject({
      condition: "used", zip_code: "02116", radius: 30, max_mileage: 44999, price_basis: "otd",
      price_limit: "30000", under_price: true, under_radius: false,
      choices: [
        { make: "Honda", model: "CR-V", trim: "EX-L", min_year: 2022, max_year: 2024 },
        { make: "Toyota", model: "RAV4", trim: "XLE", min_year: 2023, max_year: null },
      ],
    });
    const lightTruck = parseSentence("CPO 2021 or newer Ford F150 XLT, up to 42,500 mi", toDraft(sample));
    expect(toSearch(lightTruck).filters).toMatchObject({ condition: "cpo", max_mileage: 42500,
      choices: [{ make: "Ford", model: "F-150", trim: "XLT", min_year: 2021, max_year: null }] });
  });
  it("resolves familiar model spellings and asks how to apply a shared year window", () => {
    const text = "used 2022–2025 CRV EX-L or Rav 4, under $30k OTD";
    expect(() => parseSentence(text, toDraft(sample))).toThrow(/year.*all/i);
    const shared = toSearch(parseSentence(text, toDraft(sample), { years: "all" }));
    expect(shared.filters.choices).toEqual([
      { make: "Honda", model: "CR-V", trim: "EX-L", min_year: 2022, max_year: 2025 },
      { make: "Toyota", model: "RAV4", trim: null, min_year: 2022, max_year: 2025 },
    ]);
    const single = toSearch(parseSentence(text, toDraft(sample), { years: "as_written" }));
    expect(single.filters.choices[1]).toMatchObject({ min_year: null, max_year: null });
    const pair = toSearch(parseSentence("2025+ CX50 or 2024 Honda CR-V Hybrid", toDraft(sample)));
    expect(pair.filters.choices).toMatchObject([
      { make: "Mazda", model: "CX-50", min_year: 2025, max_year: null },
      { make: "Honda", model: "CR-V Hybrid", min_year: 2024, max_year: 2024 },
    ]);
    expect(() => parseSentence("2025 Atlas", toDraft(sample))).toThrow(/make/i);
    expect(() => parseSentence("Honda RAV4", toDraft(sample))).toThrow(/make/i);
    expect(() => parseSentence("1500", toDraft(sample))).toThrow(/filter|model/i);
  });
  it("preserves a comma-separated list of exclusions or preferences only with clarification", () => {
    for (const [word, key] of [["no", "avoided"], ["prefer", "preferred"]] as const) {
      const text = word + " sunroof, AWD, heated seats";
      expect(() => parseSentence(text, toDraft(sample))).toThrow(/priority/i);
      const together = toSearch(parseSentence(text, toDraft(sample), { list: { AWD: "keep", "Heated seats": "keep" } }));
      expect(together.filters[key]).toEqual(["Sunroof", "AWD", "Heated seats"]);
      expect(together.filters.required).toEqual([]);
      const split = toSearch(parseSentence(text, toDraft(sample), { list: { AWD: "require" } }));
      expect(split.filters[key]).toEqual(["Sunroof"]);
      expect(split.filters.required).toEqual(["AWD", "Heated seats"]);
    }
    const f = toSearch(parseSentence("no sunroof and AWD, prefer a tow hitch, must have heated seats", toDraft(sample)));
    expect(f.filters).toMatchObject({ avoided: ["Sunroof", "AWD"], preferred: ["Tow hitch"], required: ["Heated seats"] });
    expect(toSearch(parseSentence("prefer AWD, under $32k ad price, heated seats", toDraft(sample))).filters)
      .toMatchObject({ required: ["Heated seats"], preferred: ["AWD"] });
    expect(() => parseSentence("avoid sunroof, AWD, prefer a tow hitch, roof rails", toDraft(sample),
      { list: { AWD: "require" } })).toThrow(/Roof rails/i);
  });
  it("keeps blue paint and a trim named Blue independent", () => {
    const text = "Alder Cove Blue";
    expect(() => parseSentence(text, toDraft(sample))).toThrow(/blue.*trim.*exterior/i);
    const trim = toSearch(parseSentence(text, toDraft(sample), { blue: "trim" }));
    expect(trim.filters.exterior).toBeNull();
    expect(trim.filters.choices[0].trim).toBe("Blue");
    const paint = toSearch(parseSentence(text, toDraft(sample), { blue: "exterior" }));
    expect(paint.filters.exterior).toBe("Blue");
    expect(paint.filters.choices[0].trim).toBeNull();
  });
  it("recognizes common body and budget phrases while keeping the original price rule", () => {
    const f = toSearch(parseSentence("I'm looking for a used 3-row SUV with AWD and a budget of $32.5k out the door", toDraft(sample)));
    expect(f.filters).toMatchObject({ body: "SUV", condition: "used", price_basis: "otd", price_limit: "32500",
      under_price: false, required: ["Third row", "AWD"] });
    expect(() => parseSentence("budget of $35k", toDraft(sample))).toThrow(/ad price/i);
    expect(() => parseSentence("Stockholm", toDraft(sample))).toThrow(/filter|reference/i);
  });
  it("keeps a year range without requiring the buyer to name a model", () => {
    const broad = parseSentence("I need a 2022 through 2025 SUV, must have AWD, at most 30k miles, prefer a third row", toDraft(sample));
    expect(toSearch(broad).filters).toMatchObject({
      choices: [{ min_year: 2022, max_year: 2025, make: null, model: null }], body: "SUV",
      max_mileage: 30000, preferred: ["Third row"], required: ["AWD"],
    });
  });
  it("keeps the ZIP, radius and strict travel rule across requests until they are explicitly changed", () => {
    const prior = parseSentence("New SUV under 25 miles from 02116", toDraft(dealer));
    const next = parseSentence("Used Honda CR-V", prior);
    expect(toSearch(next).filters).toMatchObject({
      zip_code: "02116", radius: 25, under_radius: true, condition: "used", body: null,
    });
    expect(toSearch(parseSentence("Used Honda CR-V within 30 mi", next)).filters)
      .toMatchObject({ zip_code: "02116", radius: 30, under_radius: false });
  });
  it("asks whether a small unqualified mileage is travel or an odometer", () => {
    const text = "new SUV, under 200 miles";
    expect(() => parseSentence(text, toDraft(sample))).toThrow(/radius.*odometer/i);
    const car = toSearch(parseSentence(text, toDraft(sample), { miles: "odometer" })).filters;
    expect(car).toMatchObject({ max_mileage: 199, radius: 25, under_radius: false });
    const area = toSearch(parseSentence(text, toDraft(sample), { miles: "radius" })).filters;
    expect(area).toMatchObject({ max_mileage: null, radius: 200, under_radius: true });
    expect(() => parseSentence("under 600 miles", toDraft(sample))).toThrow(/radius.*odometer/i);
    expect(() => parseSentence("under 600 miles", toDraft(sample), { miles: "radius" })).toThrow(/500/);
    expect(() => parseSentence("under 100 mi and under 150 miles", toDraft(sample), { miles: "radius" })).toThrow(/one|filter/i);
  });
  it("keeps an explicit blue exterior out of trim and leaves ambiguous styling for review", () => {
    const rated = toSearch(parseSentence("Alder Cove blue exterior", toDraft(sample)));
    expect(rated.filters.exterior).toBe("Blue");
    expect(rated.filters.choices[0].trim).toBeNull();
    const trimmed = toSearch(parseSentence("Alder Cove Blue, red exterior", toDraft(sample)));
    expect(trimmed.filters.choices[0].trim).toBe("Blue");
    expect(trimmed.filters.exterior).toBe("Red");
    const answered = toSearch(parseSentence("under $31k", toDraft(sample), { basis: "otd" }));
    expect(answered.filters).toMatchObject({price_basis: "otd", price_limit: "31000", under_price: true});
  });
  it.each([
    ["near 90210 within 25 miles of 77002", /ZIP|location/i],
    ["within 25 miles of 77002 near 90210", /ZIP|location/i],
    ["under $39k OTD, up to 5999999.99k advertised", /price/i],
    ["stock ending in 1234", /filter|stock/i],
    ["under $30k advertised, must have AWD, prefer a sunroof or heated seats", /filter|feature/i],
    ["under $31k", /ad.*out.the.door/i], ["$490 per month", /monthly/i],
    ["35 minutes drive", /mile/i], ["about $31k advertised", /limit|filter/i],
    ["within 0 miles", /mile|radius/i], ["under $31,00 advertised", /limit|amount|filter/i],
    ["used SUV, under $27k miles on the odometer", /mile|odometer|filter/i],
    ["2025 to 2023 Toyota Camry", /year/i], ["2022-2024 or 2026 Ford F150", /year|choice/i],
    ["under 700 miles from 77002", /radius/i], ["within 700 miles", /mile|radius/i],
    ["under 0 miles on the odometer", /odometer/i], ["under 1.5 miles", /mile/i],
    ["under 39,00 miles", /mile|amount|filter/i],
    ["new and used", /condition|filter/i], ["new under $20k advertised up to $22k OTD", /one|price/i],
    ["new 2026 Alder Cove Touring or a bigger car", /choice|model|filter/i],
    ["New Hyundai Tucson Hybrid Nonsense", /trim|filter/i],
    ["I need something fun", /filter/i], ["heated seats or AWD", /feature|filter/i],
    ["must have AWD, no all-wheel drive", /priority|feature/i],
    ["no black seats and no red paint", /color|filter/i], ["VIN ending in 123", /reference|VIN|filter/i],
    ["used SUV within 30 miles of 77002 except red", /filter/i],
    ["", /describe|type/i], ["a".repeat(1200), /short|character/i],
  ] as const)("asks before acting on %s", (words, reason) => {
    const draft = toDraft(sample);
    expect(() => parseSentence(words, draft)).toThrow(reason);
    expect(draft).toEqual(toDraft(sample));
  });
});

describe("saved search privacy and recovery", () => {
  it("saves just a named filter set in this browser, never results, consent or a raw sentence", () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const query = { ...sample, source: "autodev" as const, rows: ["raw seller"], allow_external: true, sentence: "private text" };
    const saved = saveSearch("Weekend test", query);
    expect(readSaved()).toEqual([saved]);
    expect(saved.search).toEqual({ ...sample, source: "autodev" });
    const text = localStorage.getItem(searchKey)!;
    for (const omitted of ["allow_external", "raw seller", "private text", "draft"]) expect(text).not.toContain(omitted);
    expect(removeSearch(saved.id)).toEqual([]);
    expect(localStorage.getItem(searchKey)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("won't overwrite unreadable filters", () => {
    localStorage.setItem(searchKey, "broken");
    expect(() => saveSearch("A new one", sample)).toThrow();
    expect(localStorage.getItem(searchKey)).toBe("broken");
  });
});
