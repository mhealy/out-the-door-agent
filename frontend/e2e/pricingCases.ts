import { readFileSync } from "node:fs";

// Same fictional dealer texts used in the API and portable adapter tests.
type Message = { id: string; text: string };
const { pairs, contributions, reference } = JSON.parse(
  readFileSync("../backend/tests/integration/examples/buyer_review_followup.json", "utf8"),
) as { pairs: Message[]; contributions: Message[]; reference: Message };

export function pricingCase(key: string) {
  const entry = [reference, ...pairs, ...contributions].find(({ id }) => id === key);
  if (!entry) throw new Error("Missing fictional quote " + key);
  return entry.text;
}
