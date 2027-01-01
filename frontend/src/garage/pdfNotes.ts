// PDF.js keeps annotations and form entries separate from printed text.
// Import visible words only. Field identifiers, authors, action targets,
// URLs and other metadata do not belong in the dealer's price evidence.
type Entry = {
  subtype?: string;
  annotationFlags?: number;
  contentsObj?: { str?: unknown };
  fieldType?: string;
  fieldValue?: unknown;
  password?: boolean;
  hidden?: boolean;
  fileSelect?: boolean;
  hasAppearance?: boolean;
};

export class IncompletePage extends Error {}

export function pdfNotes(entries: Entry[], page: number) {
  const notes: string[] = [];
  let fields = 0;
  function stop(what: string): never {
    throw new IncompletePage("Page " + page + " " + what +
      ". Nothing was imported. Check the original and enter the complete current terms manually.");
  }
  if (entries.length > 200) stop("has too many notes or fields to check");
  let size = 0;
  for (const entry of entries) {
    const type = entry?.subtype;
    // Popups display their parent note. Links are never opened or followed.
    if (type === "Link" || type === "Popup") continue;
    if (type === "StrikeOut") stop("has text crossed out");
    const field = type === "Widget";
    if (!field && !["Text", "FreeText", "Highlight", "Underline"].includes(type ?? "")) {
      stop("has a mark or attachment that could change the printed text");
    }
    const value = field ? entry.fieldValue : entry.contentsObj?.str;
    if (field && (entry.password || entry.fileSelect || entry.fieldType !== "Tx")) {
      stop("has a form field that cannot be safely read");
    }
    if (value == null || (typeof value === "string" && !value.trim())) {
      // Some forms draw a value in the appearance stream without exposing it.
      if (field && entry.hasAppearance) stop("has a form field that cannot be read in full");
      if (field || type === "Highlight" || type === "Underline") continue;
      stop("has a note that cannot be read");
    }
    // Invisible, hidden and no-view flags. Never surface their values.
    if (entry.hidden || ((entry.annotationFlags ?? 0) & (1 | 2 | 32))) {
      stop("has a hidden note or form field");
    }
    if (typeof value !== "string" || (size += value.length) > 20_000) {
      stop("has a note or form field that cannot be read in full");
    }
    const text = value.replace(/\r\n?/g, "\n").trim();
    if (/[\0\uFFFD]/.test(text)) stop("has unreadable characters in a note or field");
    if (!/\p{L}{2}/u.test(text.replace(/\bUSD\b/gi, ""))) {
      // Never pair a free-floating dollar amount or checked box with a
      // nearby printed label just because that would balance the quote.
      stop("has " + (field ? "a form field" : "a note") + " whose value cannot be matched to a printed label");
    }
    if (field) fields++;
    notes.push((field ? "Form entry" : "PDF note") + " · page " + page + "\n" + text);
  }
  const kinds = [notes.length > fields && "a note", fields && "a form field"].filter(Boolean).join(" and ");
  return {
    text: notes.join("\n"),
    notice: kinds ? "Page " + page + " has " + kinds + ". Check the added text against the original." : "",
  };
}
