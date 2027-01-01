// A seller giving their own number isn't asking for the buyer's. Allow
// only whole statements here. Don't strip a noun out of a longer request.
const ownPhone = /^(?:(?:please|feel free to|you can) )?(?:call(?: or text)?|text)(?: me (?:on|at))? my (?:direct )?(?:cell|phone)(?: at|:)? (?:\+?1[ .-]?)?(?:\([2-9]\d\d\)|[2-9]\d\d)[ .-]?\d{3}[ .-]?\d{4}(?: (?:with|for) (?:any )?questions)?$/i;
const ownDetails = /^(?:i|we)(?:'ll| will| can) (?:send|email|give|text) you (?:the address|(?:my|our) (?:business card|address))$/i;
const included = /^(?:i|we) can confirm (?:that )?(?:the|this|our) (?:price|total) includes tax(?:es)?, title,? (?:and|&) licen[cs]e(?: fees?)?$/i;
const footer = /^(?:please )?click here to (?:unsubscribe|opt out)$/i;
const denied = /^(?:(?:i|we) (?:do not|don't|will not|won't) (?:need|require) (?:a |any )?(?:deposit|credit (?:application|pull|check))|(?:a )?(?:deposit|credit (?:application|pull|check)) (?:is )?not (?:required|needed|necessary)|no (?:deposit|credit (?:application|pull|check))(?: (?:is )?(?:required|needed|necessary))?)$/i;
const exception = /^(?:except|unless|only|if|until|when|but|however|provided|subject to|as long as)\b/i;

function normalize(text: string) {
  return text.normalize("NFKC").replaceAll("’", "'").replace(/[‐‑]/g, "-").replace(/[ \t]+/g, " ");
}

function withoutCourtesy(text: string) {
  const parts = text.split(/(?<=[.!?])\s+|[\r\n]+/).map((s) => s.trim()).filter(Boolean);
  return parts.map((part, i) => {
    const statement = part.replace(/[.!]$/, "");
    const next = parts[i + 1];
    if (next && exception.test(next)) return part;
    if (ownPhone.test(statement) || ownDetails.test(statement) || included.test(statement) ||
      footer.test(statement) || denied.test(statement)) return ".";
    return part;
  }).join(" ");
}

const ask = /\b(?:send|share|reply with|provide|confirm|need|require|upload|e-?mail|give|drop|text|what(?:'s| is)|(?:can|could|may) (?:we|i) (?:get|have))\b/i;
const contact = /\b(?:phone|cell|mobile|(?:your|contact) number)\b/i;
const documents = /\b(?:ssn|social security|address|birth|dob|card|licen[cs]e|dl|(?:your|photo|government|state) id|pay[ -]?stubs?|income|bank (?:information|info|details|account)|routing number|(?:legal|full|your|first and last) name|(?:proof of|your) insurance)\b/i;
const direct = (what: RegExp) => new RegExp(ask.source + "[^.!?]{0,75}" + what.source, "i");
const contactRequest = direct(contact);
const documentRequest = direct(documents);
const number = /\b(?:(?:a good|the best|best) (?:number|#) to (?:reach|contact|call|text) you|(?:a )?number (?:i|we) can (?:call|reach|text) you)\b/i;
const title = /\bwhat name (?:should we |to )?(?:use|put) on the title\b/i;
const required = /\b(?:driver'?s licen[cs]e|photo id|proof of insurance|pay[ -]?stubs?) (?:is |are )?required\b/i;
const phoneRequired = /\b(?:cell|phone|mobile) number (?:is )?required\b/i;
const credit = /\b(?:credit (?:check|app(?:lication)?|pull)|(?:loan|financ(?:e|ing)) application|(?:check|pull|run) your credit)\b/i;
const deposit = /\b(?:place|leave|pay|send|put down|require|need|wire|take|hold (?:it|the car) with)\b(?:[^.!?]|\.(?=\d)){0,28}\bdeposit\b/i;
const reserve = /\bdeposit\b(?! (?:received|paid|credited|returned|refunded)\b)(?:[^.!?]|\.(?=\d)){0,32}\b(?:hold|reserve|required|needed)\b/i;
const payment = /\b(?:wire transfer|deposit (?:is |will be )?due|put down \$\s*\d+|(?:put|pay|send|charge) \$[\d,.]+ to (?:secure|hold|reserve))\b/i;
const consent = /\b(?:sign here|e-?sign|(?:reply|text) (?:yes|agree|i accept)|authori[sz]e|click (?:here|this link))\b/i;

function asksForDocuments(words: string) {
  return documentRequest.test(words) || required.test(words) || title.test(words);
}

function asksForMoney(words: string) {
  return deposit.test(words) || reserve.test(words) || payment.test(words);
}

function request(words: string) {
  if (asksForMoney(words)) return "a payment";
  if (credit.test(words)) return "a credit application or check";
  if (asksForDocuments(words) || contactRequest.test(words) || number.test(words) || phoneRequired.test(words)) return "personal details";
  if (consent.test(words)) return "an agreement or a click";
}

export function decisionRequest(text: string) {
  return request(withoutCourtesy(normalize(text)));
}

export function declineTopics(text: string) {
  const words = withoutCourtesy(normalize(text));
  return {
    documents: asksForDocuments(words),
    credit: credit.test(words),
    payment: asksForMoney(words),
  };
}

// Never use the courtesy exception to relax recipient, history or link
// checks. Writing to a seller is a separate decision from reading a price.
export function checkBeforeWriting(text: string) {
  return !!request(normalize(text).replace(/\s+/g, " "));
}
