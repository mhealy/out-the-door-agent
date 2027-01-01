// Display only. Neither the list of highlights nor the choice of which
// figure rows to repeat is used to check, price or rank an offer.
type Citation = { excerpts?: string[] };

export function citedTerms(source: string, issues: Citation[] = []) {
  const lines = issues.flatMap((issue) => issue.excerpts ?? []);
  return [...new Set(lines.filter((text) => text.trim() && source.includes(text)))];
}

// Leave ordinary rows in the price breakdown. Keep the whole line if it
// contains even one extra word, including a condition after the amount.
const figure = /^(?:(?:selling|sale|vehicle|base) price|doc(?:umentation)? fee|dealer fee|(?:sales )?tax|title(?: (?:and|&) registration)?|registration|otd|out[ -]the[ -]door)(?:\s*[:=])?\s*\$?\d[\d,]*(?:\.\d{1,2})?[.;]?$/i;
const identifier = /^(?:stock(?: number)?[\s:#]+(?=[\w-]*\d)[\w-]+|(?:registration )?zip(?: code)?[\s:]+\d{5})[.;]?$/i;

const deadline = /^(?:(?:price|offer|quote)\s+)?(?:good (?:thru|through|until)|valid (?:thru|through|until)|expires?(?: on)?|expiry|expiration(?: date)?)$/i;
const terms = /^(?:(?:dealer )?financing|trade[ -]?in|add[ -]?ons?)(?:\s*(?:\/|&|and)\s*trade[ -]?in)?(?: required)?$/i;
const briefAnswer = /^(?:(?:yes|no|none)(?:[.,;!]|$| (?:to all|except|unless|if|but|only)\b)|(?:neither|not|correct|right|maybe|tbd|n\/a)\b)/i;
const calendar = /^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const relative = /^(?:\d|(?:today|tomorrow|tonight|end of|close|noon|midnight|tbd)\b)/i;

// Keep short answers attached before de-duplicating. "Required? No."
// and "Required? Yes." must remain two different pieces of evidence.
function paired(first: string, second: string) {
  const label = first.replace(/^\*{1,2}|[:*]{1,3}$/g, "").trim();
  if (priceHeading.test(first)) return standalonePrice.test(second);
  if (deadline.test(label)) return relative.test(second) || calendar.test(second.replace(/^(?:this|next) /i, ""));
  return (first.endsWith("?") || terms.test(label)) && briefAnswer.test(second);
}

export function supportingText(source: string) {
  const chunks = source.split(/([\r\n\u2028\u2029]+|(?<=[.!?;])[ \t]+)/u);
  const lines = new Set<string>();
  for (let i = 0; i < chunks.length; i += 2) {
    let line = chunks[i].trim();
    if (!line || figure.test(line) || identifier.test(line)) continue;
    const next = chunks[i + 2]?.trim();
    if (next && paired(line, next) && /^(?:[ \t]+|\r\n?|[\n\u2028\u2029])$/u.test(chunks[i + 1])) {
      // Use the original whitespace too. Every displayed excerpt should
      // be searchable verbatim in the source, including a pasted PDF.
      line = (chunks[i] + chunks[i + 1] + chunks[i + 2]).trim();
      i += 2;
    }
    lines.add(line);
  }
  return [...lines];
}

// Display hints only. Keep repeated price rows and greetings available
// without using up the first screen with them.
const heading = /^\*{0,2}(?:vehicle|price details):?\*{0,2}$/i;
const priceHeading = /^\*{0,2}(?:cash )?(?:out[ -]the[ -]door|o\.?t\.?d\.?)(?: (?:total|price))?(?: \((?:zip )?\d{5}\))?:?\*{0,2}$/i;
const greeting = /^(?:(?:hi|hello|dear)(?: [\p{L}'-]+){0,3},?|thank you(?: for choosing [\p{L} '-]{1,50})?[!.]?)$/iu;
const standalonePrice = /^\$[\d,]+(?:\.\d{2})?$/;

const condition = /\b(?:requir\w*|mandat\w*|must|need|only|unless|subject|approv\w*|qualif\w*|except|terms|proof|bring)\b/i;
const payment = /\b(?:extra|cash|surcharge|exclud\w*|includ\w*|add[ -]?ons?|financ\w*|loan|lender|trade|rebate|deposit|down payment|resident\w*)\b/i;
const availability = /\b(?:sold|availab\w*|pending|hold|deliver\w*|pick[ -]?up|valid|expir\w*|through|thru|until|deadline|revised)\b/i;

export function reviewHighlights(source: string) {
  const lines = supportingText(source);
  const shown = new Set<string>();
  const content: string[] = [];
  for (const line of lines) {
    if (heading.test(line)) continue;
    const dollar = line.indexOf("$");
    if (dollar > 0 && priceHeading.test(line.slice(0, dollar).trimEnd()) && standalonePrice.test(line.slice(dollar))) continue;
    if (dollar >= 0 || condition.test(line) || payment.test(line) || availability.test(line)) shown.add(line);
    else if (greeting.test(line)) continue;
    content.push(line);
  }
  // Unfamiliar language matters too. Preserve both ends of the message
  // without pushing a late condition into a closed disclosure.
  if (content.length) shown.add(content[content.length - 1]);
  for (const line of content) {
    if (shown.size >= 5) break;
    shown.add(line);
  }
  return {
    visible: lines.filter((line) => shown.has(line)),
    more: lines.filter((line) => !shown.has(line)),
  };
}
