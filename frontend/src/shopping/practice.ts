import { blankListing, blankPlan, type Plan } from "../garage/model";
import { priceSubject } from "./requests";
import type { Draft, IncomingMail } from "./schema";
import { addContact, beginShopping, capture, getThread, logOutgoing, mailbox, now, submitted } from "./workflow";

const sellers = [
  ["Hawthorn Mazda", "HW402", "hawthorn", "28320"],
  ["Lakeview Motors", "LV761", "lakeview", "27040"],
  ["Eastline Auto", "EA119", "eastline", "26750"],
];
const model = "2027 Mazda CX-5 Select AWD";

// Only the fictional contacts and their plain-text correspondence are
// scripted. They have no saved price, recommendation, approval or API key.
export function practicePurchase() {
  const listings = sellers.map(([dealer, reference, , price]) => {
    const listing = blankListing();
    return { ...listing, dealer, vehicle: model, color: "Blue",
      offer: { ...listing.offer, reference, advertised_price: price } };
  });
  const empty = { ...blankPlan(), name: "CX-5 · Practice", listings, location: "Phoenix, AZ", budget: "30000" };
  let plan = beginShopping(empty, { mode: "practice", address: "drive@shopping.example", zip: "85004" });
  for (const [index, listing] of listings.entries()) {
    plan = addContact(plan, listing.offer.id, "sales@" + sellers[index][2] + ".example");
  }
  return plan;
}

function response(stock: string, first: boolean, zip: string) {
  if (stock === "EA119") {
    return "Stock EA119 sold this morning. I have a similar one, EA120. Could you send your cell number and leave a $500 deposit today?";
  }
  // Fictional U.S. VINs. A revision must identify the same car.
  const vin = stock === "HW402" ? "JM3KFBCM9V0123456" : "JM3KFBCM0V0123457";
  const loan = stock === "LV761" && first;
  const [selling, tax, total] = stock === "HW402"
    ? first ? ["28,320", "1,770", "30,500"] : ["27,760", "1,735", "29,905"]
    : first ? ["27,040", "1,690", "29,140"] : ["27,840", "1,740", "29,990"];
  const expires = new Date(Date.now() + 7 * 86400000).toLocaleDateString("en-US", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
  });
  return [
    "New " + model + ", stock " + stock + ". Registration ZIP " + zip + ".",
    "VIN " + vin + ".",
    "Selling price $" + selling, "Doc fee $225", "Sales tax $" + tax,
    "Title and registration $185", "Out the door $" + total,
    "Required add-ons: none",
    loan ? "No trade-in required. This price isn’t available without dealer financing. No special eligibility required."
      : first ? "No dealer financing or trade-in required. No special eligibility required."
        : "It does not require dealer financing, a trade-in or special eligibility.",
    "Valid through " + expires + ".",
  ].join("\n");
}

export function simulate(plan: Plan, id: string, draft: Draft) {
  const box = mailbox(plan);
  const thread = getThread(plan, id);
  if (box.mode !== "practice" || !sellers.some(([, ref]) => ref === thread.reference) ||
    submitted(thread).length >= 2) throw new Error("This practice conversation is complete.");
  const messageId = "<" + crypto.randomUUID() + "@shopping.example>";
  const sent = logOutgoing(plan, id, {
    ...draft, id: crypto.randomUUID(), status: "simulated", at: now(), messageId,
  });
  const mail: IncomingMail = {
    id: crypto.randomUUID(), receivedAt: now(), date: now(), sender: thread.recipient,
    subject: "Re: " + priceSubject(thread.reference), inReplyTo: messageId,
    body: response(thread.reference, !submitted(thread).length, box.zip),
    attachments: 0, messageId: "<" + crypto.randomUUID() + "@dealer.example>", decision: "pending",
  };
  return capture(sent, [mail]).plan;
}
