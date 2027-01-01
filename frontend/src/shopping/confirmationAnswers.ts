import type { Thread } from "./schema";

const closing = /(?:^| )(?:thank you|thanks|best|(?:kind |best )?regards|sincerely|cheers)[,.!]?$/;
const material = /\b(?:sold|pending|held|reserved|withdrawn|unavailable|expired?|invalid|changed|void|except|plus|extra|only|if|must|due|requires?|required|subject|conditions?|terms|deposit|fees?|tax(?:es)?|title|trade|loans?|financ(?:e|ing)|payments?|leases?|credit|rebates?|membership|eligible|cash|add|price|down|today)\b/;

// Keep the original reply for display. Only disregard a short greeting
// and a conventional closing. An unknown sign-off might be "Tax Extra".
// A person's name must also match the existing contact's email address.
function message(body: string, thread: Thread) {
  if (body.length > 480) return "";
  const normalized = (value: string) => value.trim().replaceAll("’", "'").replace(/\s+/g, " ").toLowerCase();
  const lines = body.trim().split(/\r?\n/).map(normalized).filter(Boolean);
  const count = lines.length;
  const person = thread.recipient.split("@")[0].toLowerCase().split(/[._+-]/).join(" ");
  const dealer = normalized(thread.dealer);
  const matches = (name: string) => name === lines.at(-1) &&
    /^[a-z'-]+(?: [a-z'-]+){0,3}$/.test(name) && !material.test(name);
  if (lines.length > 1 && matches(dealer)) lines.pop();
  if (lines.length > 1 && matches(person)) lines.pop();
  // Removing a contact line always requires an explicit sign-off.
  if (lines.length !== count && closing.exec(lines.at(-1) ?? "")?.index !== 0) return "";
  return lines.join(" ").replace(/^(?:hi(?: there)?|hey|hello|good (?:morning|afternoon|evening))[,!.] /, "")
    .replace(closing, "").trim();
}

const dollars = /\$ *(?:\d{1,3},\d{3}|\d{1,8})(?:\.\d{1,2})?(?![\d,]|\.\d)/;
const amount = (token: string) => token.replace(/[$, ]/g, "").replace(/\.00$/, "");

// The entire answer must restate one cash OTD amount for the same car.
// A bare "yes", a partial reference or a second amount never counts.
export function restatedTotal(reply: string, thread: Thread) {
  const text = message(reply, thread).replace(/^(?:yes|confirmed|that(?:'s| is) correct)[.,!]? /, "")
    .replace(/[.,!]? (?:all (?:taxes and )?fees included|everything included|including all (?:taxes and )?fees)[.!]?$/, "")
    .replace(/[.!]$/, "").replace(/\bout[ -]the[ -]door\b/g, "otd")
    .replace(/\botd for cash\b/g, "cash otd").replace(/^the cash otd /, "cash otd ");
  const token = dollars.exec(text)?.[0];
  if (!token || Number(amount(token)) <= 0) return;
  for (const prefix of ["stock ", "stock #", ""]) {
    const car = prefix + thread.reference.toLowerCase();
    if (text === "cash otd for " + car + " is " + token ||
      text === "cash otd price for " + car + " is " + token ||
      text === car + ": cash otd " + token ||
      text === car + ": " + token + " cash otd") return amount(token);
    for (const link of [" for ", " on "]) {
      if (text === token + " is the cash otd price" + link + car ||
        text === token + " cash otd" + link + car) return amount(token);
    }
  }
}

const months = "January February March April May June July August September October November December".split(" ");
const denial = /^no (?:dealer )?financing, (?:a )?trade(?:[ -]in)?,? (?:and|or) (?:rebate(?: eligibility)?|special eligibility) (?:(?:is|are) )?(?:required|needed)\b/;

// The question must still be reproduced exactly by the caller. These are
// only hints for that check. The reread worksheet supplies every figure
// and the date. A reply can repeat the ZIP and date, never add either.
export function confirmedTerms(reply: string, sent: string, zip: string, thread: Thread) {
  const token = dollars.exec(sent)?.[0];
  const date = /price through ([A-Z][a-z]+) (\d{1,2}), (\d{4}) require/.exec(sent);
  if (!token || !date) return;
  const [, month, day, year] = date;
  const index = months.indexOf(month);
  if (index < 0) return;
  const through = new Date(Date.UTC(Number(year), index, Number(day))).toISOString().slice(0, 10);
  const proof = { amount: amount(token), through };
  let text = message(reply, thread).replace(/[.!]$/, "");
  const dates = new Set([through]);
  for (const name of [month, month.slice(0, 3)]) {
    dates.add(name.toLowerCase() + " " + day + ", " + year);
    dates.add(name.toLowerCase() + " " + day.padStart(2, "0") + ", " + year);
  }
  text = text.replace(/\. (?:good|valid) through (.+)$/, (part, written) => dates.has(written) ? "" : part);
  text = text.replace(/\. (?:we used (?:zip )?|zip )(\d{5})$/, (part, area) => area === zip ? "" : part);
  for (const car of [thread.reference.toLowerCase(), "stock " + thread.reference.toLowerCase()]) {
    const start = car + ": ";
    if (text.startsWith(start)) {
      const statement = text.slice(start.length);
      if (denial.exec(statement)?.[0] === statement) return proof;
    }
    const required = denial.exec(text);
    if (required) {
      const rest = text.slice(required[0].length);
      if (rest === " on " + car || rest === " for " + car) return proof;
    }
  }
}
