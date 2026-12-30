import type { VisitFinding } from "./order";

export type DeliveryConcern = "return" | "cancel" | "approval" | "conditional";
export type FundingStatus = "unknown" | "pending" | "final";

export const fundingQuestion =
  "Can the lender confirm the financing is final in writing, including any conditions for returning the car or getting my trade back?";
export const beforeDelivery =
  "Get final approval in writing before taking delivery or handing over your trade.";

const details: Record<DeliveryConcern, string> = {
  return: "The order says you may have to return the vehicle if financing falls through.",
  cancel: "The order mentions cancellation if financing falls through.",
  approval: "The order indicates financing may still need approval.",
  conditional: "The order mentions conditional delivery. The financing may still change.",
};

export function deliveryFinding(kind: DeliveryConcern): VisitFinding {
  return { detail: details[kind], question: fundingQuestion };
}

// Look for explicit language about delivery or unwinding a financed sale.
// An amount, a heading about payments or a missing clause proves nothing.
// Keep the actual text in the reader only, including its original line wraps.
const fails = String.raw`(?:if|when) (?:(?:the|your) )?(?:(?:loan|funding|credit|financing) (?:fails?|falls through|is denied|is not (?:approved|obtained|secured)|isn['’]t approved|cannot be (?:obtained|arranged))|(?:we|seller|dealer) (?:cannot|can['’]t|fail to) (?:assign|secure|obtain|arrange) (?:this contract|the loan|financing))`;
const returnCar = String.raw`(?:(?:the )?(?:buyer|purchaser|customer|you) )?(?:shall|must|will have to|agree to) (?:return (?:the |this )?(?:car|vehicle)|bring (?:the |this )?(?:car|vehicle) back)`;
const cancel = String.raw`(?:(?:the )?(?:seller|dealer|we) )?(?:may|can|has the right to) (?:cancel|rescind|unwind) (?:this |the )?(?:sale|agreement|transaction|contract)`;

function consequence(action: string) {
  return new RegExp(String.raw`\b(?:${fails},? ${action}|${action} ${fails})\b`, "i");
}

const signals: [DeliveryConcern, RegExp][] = [
  ["return", consequence(returnCar)],
  ["cancel", consequence(cancel)],
  ["approval", /\b(?:(?:delivery(?: of the vehicle)?|sale|purchase|transaction|contract|agreement) (?:is )?(?:subject to|contingent (?:on|upon)|conditional on|pending) (?:final )?(?:lender|bank|loan|credit|financing) approval|(?:loan|credit|lender|financing) approval (?:is )?(?:still )?pending|(?:funding|financing) (?:is not|isn['’]t) (?:yet )?final)\b/i],
  ["conditional", /\b(?:conditional|spot)(?: |-)delivery\b/i],
];

// Match PDF line wraps directly so the indices refer to the original text.
const readings = signals.map(([kind, pattern]) => ({
  kind, pattern: new RegExp(pattern.source.replaceAll(" ", "\\s+"), "gi"),
}));

function citation(source: string, start: number, end: number) {
  const prefix = source.slice(Math.max(0, start - 42), start).match(/[^.!?;\r\n]*$/)![0];
  const left = start - prefix.length;
  const following = source.slice(end, left + 220);
  const stop = following.search(/[.!?;](?=\s|$)|[\r\n]/);
  return source.slice(left, stop < 0 ? left + 220 : end + stop + 1).trim();
}

export function deliveryTerms(source: string): { kind: DeliveryConcern; excerpt: string } | null {
  for (const { kind, pattern } of readings) {
    for (const match of source.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      const before = source.slice(Math.max(0, start - 35), start).replace(/\s+/g, " ");
      const after = source.slice(end, end + 48).replace(/\s+/g, " ");
      if (/\b(?:no|without|not|never) (?:a |an )?$/i.test(before) ||
          /^ (?:does not apply|doesn['’]t apply|(?:is )?(?:not applicable|waived|excluded))\b/i.test(after)) continue;
      return { kind, excerpt: citation(source, start, end) };
    }
  }
  return null;
}
