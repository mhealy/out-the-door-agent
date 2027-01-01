import type { IncomingMail, Thread } from "./schema";

// These are prompts to check the original. They cannot establish that
// a file exists or authorize opening one.
const references = [
  /\b(?:pfa|attachments?|attaching)\b/i,
  /\.(?:pdf|docx?|jpe?g|png|webp|xlsx|heic)\b/i,
  /\b(?:see|check|review|find|in|included|sent|have|i|i['’]ve|we|we['’]ve)\s+(?:(?:a|the)\s+)?(?:attached|enclosed|pdf)\b/i,
  /\b(?:quote|order|worksheet|sheet|breakdown|price|numbers|document|pdf|files?|photos?|images?|details|offer|estimate|proposal)\s+(?:(?:is|are)\s+)?(?:attached|enclosed)\b/i,
  /\b(?:attached|enclosed)\s+(?:is|are|you|please|here|your|our|the|quote|pdf|sheet|file|worksheet|document)\b/i,
  /\b(?:attached|enclosed)\s*(?:[.!?,:]|$)/i,
];

export function mentionsFile(input: string) {
  const text = input.split(/\r?\n/).filter((line) => !/^\s*>/.test(line)).join(" ")
    .replace(/\bno\s+(?:strings\s+attached|attachments?)\b/gi, " ")
    .replace(/\b(?:isn['’]t|wasn['’]t|aren['’]t|haven['’]t|not|never)\s+attached\b/gi, " ")
    .replace(/\b(?:enclosed trailer|attached garage|(?:tow\s+)?hitch (?:is )?attached|attached\s+to\s+(?:the\s+)?(?:frame|car|vehicle|bumper))\b/gi, " ");
  return references.some((pattern) => pattern.test(text));
}

// A referenced file can be lost in forwarding. A claim about a file
// cannot change the number of MIME parts actually received.
export function missingFile(mail: Pick<IncomingMail, "attachments" | "large" | "incomplete" | "subject" | "body" | "alternative">) {
  return !mail.attachments && !mail.large && !mail.incomplete &&
    [mail.subject, mail.body, mail.alternative].some((part) => !!part && mentionsFile(part));
}

// A text-only confirmation or quoted copy cannot restate an omitted
// attachment. Keep these emails in the full evidence path.
export function fileEvidence(mail: IncomingMail) {
  return !!mail.attachments || !!mail.fileReview || missingFile(mail);
}

// Old approvals may have been based on the cover alone. Preserve them
// as history and require a complete replacement, including for a short
// confirmation that relied on an earlier sheet.
export function missingApprovedFile(thread: Thread) {
  const current = thread.messages.find((item) => item.decision !== "ignored");
  if (current?.decision !== "applied") return;
  if (!current.fileReview?.checkedPages && missingFile(current)) return current;
  const previous = current.confirmationOf && thread.messages.find((item) => item.id === current.confirmationOf);
  if (previous && !previous.fileReview?.checkedPages && missingFile(previous)) return previous;
}
