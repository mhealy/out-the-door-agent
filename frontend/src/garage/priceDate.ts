import type { Listing, Plan } from "./model";
import { dateText } from "./ui";
import { sameListing, savedPriceMail } from "../shopping/evidence";
import type { IncomingMail, Thread } from "../shopping/schema";

// Only a date on the worksheet's own message can describe the dealer's
// timing. Receiving, filing and confirming are independent events.
type PriceDate = { source: "email" | "added" | "saved"; day: string };

export function dateOfReply(thread: Thread, mail: IncomingMail, sheet = mail.confirmationOf): PriceDate {
  const original = sheet ? thread.messages.find((item) => item.id === sheet) : mail;
  if (original?.date && !original.byHand) return { source: "email", day: original.date.slice(0, 10) };
  return { source: "added", day: (original ?? mail).receivedAt.slice(0, 10) };
}

export function dateOfPrice(plan: Plan, car: Listing): PriceDate {
  const thread = plan.shopping?.threads.find((item) => sameListing(item, car));
  const source = car.offer.quote?.source;
  const mail = thread && source && savedPriceMail(thread, source);
  if (thread && mail) return dateOfReply(thread, mail);
  // A replacement in My garage, a selective restore or an independent
  // listing has no matching email. A note edit preserves quoteAt.
  return { source: "saved", day: (car.quoteAt ?? car.updated).slice(0, 10) };
}

// Count UTC calendar days, on the same basis as the price check. A
// downloaded reference uses absolute dates so it doesn't age in place.
export function priceAge({ source, day }: PriceDate, asOf?: string) {
  const date = dateText(day);
  const text = source === "email" ? "Email dated " + date :
    (source === "added" ? "Added " : "Saved ") + date + " · Dealer date unknown";
  if (!asOf) return text;
  const days = (Date.parse(asOf) - Date.parse(day)) / 86_400_000;
  if (days < 0) return text + " · Future date, check the original";
  if (source !== "email" || !days) return text;
  return text + " · " + days + (days === 1 ? " day ago" : " days ago");
}
