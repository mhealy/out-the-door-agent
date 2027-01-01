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

export function supportingText(source: string) {
  const chunks = source.split(/[\r\n\u2028\u2029]+|(?<=[.!?;])[ \t]+/u);
  return [...new Set(chunks.map((line) => line.trim()).filter((line) =>
    line && !figure.test(line) && !identifier.test(line)))];
}
