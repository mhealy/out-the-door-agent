import { describe, expect, it } from "vitest";
import { scanAmounts } from "./scanAmounts";
import { editNumber, moveNumbers, scanNumbers } from "./scanNumbers";

function inspect(text: string) {
  const words = text.split(/\s+/).map((token, i) => ({
    text: token, confidence: 0.99, rect: { left: i * 50, top: 5, right: i * 50 + 45, bottom: 20 },
  }));
  return scanAmounts(text, scanNumbers(text, words, 16_000, 100));
}

describe("a count for checking the original image, independent of figure extraction", () => {
  it.each([
    ["Title $40. Sale $24,500. Tax $2,400. OTD $26,940.", 4],
    ["📋 Doc $ 225\nDoc $225\nOTD $32,400.00", 3],
    ["Discount ($1,995.00)\nCredit -$500\nDealer cash 500.00-\n-$1,000.00", 4],
    ["Courtesy $0 • USD 500 • 12 USD • $0.01 • Rebate −500.00", 5],
    ["Retail price......29,605.00\nDoc prep 225.00\nTire tax 5.00\n350.00\n(9,200.00)", 5],
    ["Title:40.00\nTax:345.50\nPrice:29,120.00\nOTD:29,505.50", 4],
    ["31,495.00 CASH PRICE\nTOTAL DUE$33,249.40\nMSRP 38,000", 3],
    ["Tax 6.25% on 23,360.00 = 1,460.00\nTag $40, Doc $225", 4],
    ["NEW 2026 Mazda CX-5 2.5 S. 2025 VIN KM8JCCD18TD207266", 0],
    ["Stock #AB-123 • ZIP 90210 • 12/13/26 • 12-01-2026 • page 1/2 • 2:47PM", 0],
    ["Stock #32,659.00 • VIN Z1-123.00 • ID 42 / 11/26 • MSRP $31,225.00", 1],
    ["2026 • STK 23,000 • 11/28/2026 • #678.50 • Ref Q-123.00 • 82000-6100", 0],
    ["Doc $40,\nTitle $70\nTrade-in (9,100.00)\nOur offer $11.12", 4],
    ["Phone 313.555.0123, 313-555-0194. Est. 12.31.26. Printed 12.27.2026.", 0],
    ["57,118 mi • 8,000 miles • odometer 42,118 • 26,194 km • 15 Outback 2.51", 0],
    ["$40, 301-555-0134 for questions.\nTire tax $40, 6% local.\nTax $40. 500 mi.", 3],
    ["Doc fee $40. 2 keys included.\nDealer $40, 200 Doc fee.\nTitle $40. 3 days left.", 3],
    ["$12.50. 1 year\n$13.00 225.00\n$100. 300.00 Title", 5],
    ["EUR 100.00 • £250.00 • 1,200.00 CAD • Invoice #888.50 • 6.25 percent APR", 0],
    ["ZIP 42100 • OTD 27,905.00\nTax rate 6.25 %\n45,500 Miles • Registration $40.", 2],
    ["6.75% APR for 60 months, rate 4.95 % • APR 3.25 • 6.95 APR • 1.25 pts", 0],
  ] as const)("separates dollars from other figures in %s", (text, count) => {
    expect(inspect(text).amounts).toMatchObject({ count, fragments: 0 });
  });

  it.each([
    "$40, 301.35", "$40 301.35", "$40 ,301.35", "$40,\n301.", "$40\n,301.35",
    "$40,301. 35", "$40,301 .35", "$40,301.3 5", "$40,30", "$40,301.3", "$4O,301.35",
    "$40 , 301.35", "$40,301 . 35", "$40\u2009301.35", "40 301.35", "40301. 35",
    "25,905.", "34,215.", "25, 905.82", ".00", "S25O.50", "$O.OO",
  ])("sets %s aside for inspection without counting either piece or fixing it", (raw) => {
    const text = "Title $40.\nOTD " + raw + "\nDoc $225";
    const { amounts, numbers } = inspect(text);
    expect(amounts).toMatchObject({ count: 2, fragments: 1 });
    expect(numbers[0]).toMatchObject({ value: "$40", amount: "whole" });
    expect(numbers[1]).toMatchObject({ amount: "fragment", uncertain: true });
    expect(numbers.at(-1)).toMatchObject({ value: "$225", amount: "whole" });
    for (const item of numbers) expect(text.slice(item.start, item.start + item.value.length)).toBe(item.value);
  });

  it("calls attention to lost rows on a two-column worksheet, even with no links", () => {
    const text = "MSRP 34,215.\nOur price\nPA tax 6%\nDoc prep\nTitle/plate xfer\nTire tax\n" +
      "CASH TO DELIVER 25,905.\nStk 56642\n15 Outback 2.51\n112k\n(9,200.00)";
    expect(scanAmounts(text, [])).toMatchObject({
      amounts: { count: 1, fragments: 2, check: ["price", "tax", "dealer fees", "registration"] },
      numbers: [],
    });
    expect(inspect("No sales tax\nDoc fee included\nTitle $40.\nTire tax 1.50").amounts.check).toEqual([]);
  });

  it("leaves repeated and separated numbers intact, alongside dates, counts and term lengths", () => {
    const { amounts, numbers } = inspect("OTD $29,945. 60 months\nTitle $40.\n$225\n$225\n$1,500 2026 rebate");
    expect(amounts).toMatchObject({ count: 5, fragments: 0 });
    expect(numbers.map((item) => item.amount)).toEqual(["whole", undefined, "whole", "whole", "whole", "whole", undefined]);
  });

  it("counts beyond the link limit and maps only original links across earlier pages and corrections", () => {
    const text = "2026\n📋 Doc $225\nTax $225\nTotal 34,215.";
    const { amounts, numbers } = inspect(text);
    const prefix = "2026\n";
    const photo = { file: new Blob(), page: 2, numbers: moveNumbers(numbers, prefix.length), amounts };
    const edited = editNumber(prefix + text, [photo], photo.numbers[3], "34,215.05");
    expect(edited.text).toBe(prefix + text.replace("34,215.", "34,215.05"));
    expect(edited.photos[0].amounts).toMatchObject({ count: 2, fragments: 1 });
    const many = inspect("Doc $225\n".repeat(125).trim());
    expect(many.numbers).toHaveLength(120);
    expect(many.amounts.count).toBe(125);
  });
});
