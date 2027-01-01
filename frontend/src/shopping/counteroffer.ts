import { currentRequest, trackedTarget } from "../garage/contact";
import { cents, type Listing, type Quote } from "../garage/model";
import { submitted } from "./replyHistory";
import type { IncomingMail, Thread } from "./schema";

// A bare ZIP, stock number or phone number in the buyer's letter is
// not a bid. For amounts without a currency sign require a price label.
const dollarAmount = /(?<![\w.,])(?:\$ *)?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?(?!\w|[.,]\d)/g;
const value = (token: string) => cents(token.replace(/[$, ]/g, ""));

function normalize(text: string) {
  return text.toLowerCase().replaceAll("’", "'").trim().replace(/\s+/g, " ")
    .replace(/\bout[ -]the[ -]door\b/g, "otd");
}

function namedAmount(letter: string, target: number) {
  const text = normalize(letter);
  for (const match of text.matchAll(dollarAmount)) {
    if (value(match[0]) !== target) continue;
    if (match[0].includes("$") || /^\s*(?:cash )?otd\b/.test(text.slice(match.index + match[0].length)) ||
      /\botd(?: (?:price|total))?(?: (?:of|is))?[ :=-]*$/.test(text.slice(0, match.index))) return true;
  }
  return false;
}

// The whole short answer must agree. "If we can do ...", "Deal?"
// and "Yes, I asked about ..." cannot turn a bid into an offer.
// Even an agreement here only permits the ordinary itemization checks.
function directAnswer(body: string, reference: string, target: number) {
  const text = normalize(body);
  const match = [...text.matchAll(dollarAmount)].find((item) => value(item[0]) === target);
  if (!match) return false;
  const car = (part: string) => part.replaceAll(reference.toLowerCase(), "#car").trim();
  const before = car(text.slice(0, match.index))
    .replace(/^(?:for )?(?:stock )?#car\b[.:, ]*/, "");
  const after = car(text.slice(match.index + match[0].length)).replace(/[.!]$/, "");
  if (!/^(?:cash )?(?:otd(?: price)?)?(?: (?:on|for) (?:stock )?#car)?$/.test(after)) return false;
  return /^(?:yes|deal|agreed|accepted|approved|done)[!.,]?$/.test(before) ||
    /^(?:we|i) (?:accept|agree to) (?:your|the) offer of$/.test(before) ||
    /^(?:yes[,.!]? )?(?:we|i)(?: can| will|'ll) (?:do|match|honou?r|accept|offer)$/.test(before) ||
    /^(?:our|your) (?:cash )?(?:otd )?(?:price|total) is$/.test(before);
}

export function repeatsBuyerBid(car: Listing, thread: Thread, mail: IncomingMail, quote: Quote, body: string) {
  if (!quote.claimed_otd || (quote.selling_price && quote.charges.some((fee) => fee.amount != null))) return false;
  const received = Date.parse(mail.receivedAt);
  const sent = submitted(thread).find((item) =>
    item.source !== mail.id && Date.parse(item.at) <= received);
  const target = cents(quote.claimed_otd);
  // A buyer may start the negotiation in the garage. The sent text
  // must still support that earlier target. A draft alone never counts.
  const request = !sent && currentRequest(car);
  const prior = request && Date.parse(request.sentAt) <= received && trackedTarget(request);
  const repeated = sent ? namedAmount(sent.body, target) : !!prior && cents(prior) === target;
  return repeated && !directAnswer(body, thread.reference, target);
}
