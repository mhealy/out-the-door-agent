import { adOnly, amountSchema, cents, type Draft } from "./model";
import { firstQuestion, shortReply } from "./quick";
import { money } from "./ui";
import { eligibleTotal, type Entry } from "./workspace";

export function dealerMessage(entry: Entry, task: Draft["goal"], target: string | null = null) {
  const ref = entry.offer.reference.trim();
  const vehicle = entry.vehicle + (ref ? ` (${ref})` : "");
  const intro = `Hello ${entry.dealer},\n\nI’m interested in the ${vehicle}.`;
  const questions = entry.check.issues.flatMap((issue) =>
    issue.request && issue.code !== "review" ? [issue.request] : []);
  const { check } = entry;
  if (task === "clarify" && adOnly(entry) && !check.payment_pitch && !check.deposit_request) {
    const question = shortReply("", check.issues.map(({ code }) => code), undefined, firstQuestion(check.issues));
    return [intro, question, "Thank you!"].join("\n\n");
  }
  const total = eligibleTotal(check);
  const price = total && money(total, true);
  let lines: string[];
  if (task === "counter") {
    if (!total || !target || !amountSchema.safeParse(target).success ||
      cents(target) <= 0 || cents(target) >= cents(total)) return "";
    lines = [
      `Thank you for the written quote of ${price}. Could you do ${money(target, true)} out the door on this vehicle?`,
      "Please include all required products, fees, taxes, title and registration in that amount.",
      "Could you send an itemized buyer’s order showing the new total with no trade-in or financing requirement?",
    ];
  } else if (task === "followup") {
    lines = [
      "I’m following up on my earlier request. Is this vehicle still available?",
      "Could you send an updated, itemized out-the-door price including all required products, fees, taxes and registration, without a trade-in or financing requirement?",
    ];
  } else if (!entry.offer.quote) {
    lines = [
      "Please send your best itemized out-the-door price in writing, including the VIN or stock number.",
      "Please show the selling price, all dealer fees, required accessories, taxes, title and registration.",
      "Please list any rebates and their conditions, and confirm the total without dealer financing or a trade-in.",
    ];
  } else if (task === "negotiate") {
    const addons = entry.offer.quote.charges.filter((line) => line.kind === "addon" && Number(line.amount) > 0);
    const products = addons.length <= 3
      ? addons.map((item) => item.name.replace(/\s+/g, " ").trim()).join(", ")
      : "the required products";
    lines = [
      price ? `Thank you for the written quote of ${price} out the door.` :
        "Could you confirm your best unconditional out-the-door price?",
      ...(price && addons.length && Number(check.subtotals.addon) > 0 ? [
        `Could you remove ${products} or reduce the selling price to offset the ${money(check.subtotals.addon, true)} in required add-ons?`,
      ] : price ? ["Do you have any room to reduce the selling price?"] : []),
      "Please send a revised, itemized cash quote with all fees included and no trade-in or financing requirement.",
    ];
  } else if (task === "confirm" || !questions.length) {
    lines = [
      `Please confirm ${price ? `the ${price} written total` : "the written total"} is still available on this exact vehicle, with no additional products, fees or financing conditions at pickup.`,
      "Could you send the itemized buyer’s order for review?",
    ];
  } else {
    lines = questions;
  }
  if (check.deposit_request) {
    lines.unshift("Before any deposit, what vehicle and price will you hold, and for how long? Please confirm refund conditions and where the deposit will be credited on the order.");
  }
  if (check.payment_pitch) {
    lines.unshift("Could you send the itemized cash price separately from financing? Please include the amount financed, APR, cash due at signing and full payment schedule, including the last payment.");
  }
  if (lines !== questions || !check.issues.some((i) => i.code === "deadline" || i.code === "expired")) {
    lines.push("How long is the offer valid?");
  }
  return [intro, ...lines, "Thank you!"].join("\n\n");
}
