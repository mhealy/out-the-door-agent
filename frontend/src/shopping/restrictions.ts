import type { IncomingMail, Thread } from "./schema";

export function pendingRestriction(thread: Thread) {
  return thread.messages.find((message) => message.contactPause);
}

// Only direct instructions, never a footer offering an unsubscribe link.
// A limitation narrows an instruction. It does not grant permission to send.
const contact = /^(?:do not|don't|never) (?:e-?mail|contact|message|reach out to) (?:me|us|this address)\b/i;
const sending = /^stop (?:e-?mailing|contacting|messaging|sending (?:me |us )?(?:e-?mails?|messages?)(?: to)?) (?:me|us|this address)\b/i;
const remove = /^(?:unsubscribe (?:me|us)|(?:remove|take) (?:me|us) (?:from|off) (?:your|the|this) (?:(?:mailing|e-?mail|contact) )?list)\b/i;
const short = /^(?:no more (?:e-?mails?|messages?)|stop sending (?:me |us )?(?:e-?mails?|messages?))\b/i;
const phone = /^ (?:by|on|at|via|over|using) (?:my |the )?(?:phone|cell|text|sms|number)\b/i;
const temporary = /\b(?:until|till|before|after(?! (?:this|that|today)\b)|unless|while|during|if|for now|for (?:a|one|\d+) (?:hours?|days?|weeks?|months?)|today|tonight|tomorrow|(?:this|next) (?:week|weekend|month|morning|afternoon|evening)|on (?:weekends|holidays|(?:mon|tues|wednes|thurs|fri|satur|sun)days?))\b/i;
const limited = /\b(?:about|regarding|concerning|at (?:this|my|the) (?:e-?mail|address)|payments?|cards?|bank|account|social security|licen[cs]e|passwords?|documents?)\b/i;
const final = /\b(?:again|ever|any ?more|any longer|any further|under any circumstances|for any reason|from now on|after (?:this|that|today)|(?:about|regarding) (?:it|this|(?:(?:this|the|a|any) )?(?:cars?|vehicles?|trucks?|deal|purchase|quote|offer|request)))\b/i;

function instruction(sentence: string) {
  const words = sentence.trim().replace(/^(?:re:\s*)?(?:please,? )?/i, "");
  if (remove.test(words) || /^stop(?:,? please)?$/i.test(words)) return "stop";
  const directed = contact.exec(words) ?? sending.exec(words);
  const start = directed ?? short.exec(words);
  if (!start) return;
  const tail = words.slice(start[0].length);
  if (phone.test(tail) && !/\be-?mails?\b/i.test(tail)) return;
  if (temporary.test(tail)) return "pause";
  if (final.test(tail) || /^never\b/i.test(words)) return "stop";
  if (limited.test(tail)) return "pause";
  if (directed || /^(?:,? please)?$/i.test(tail)) return "stop";
}

export function contactRequest(mail: IncomingMail) {
  let pause = false;
  for (const part of [mail.subject, mail.body, mail.alternative ?? "", mail.fileReview?.text ?? ""]) {
    const lines = part.split("\n").map((line) => line.trim().replaceAll("’", "'").replace(/[ \t]+/g, " "));
    for (const [index, line] of lines.entries()) {
      if (/^on .{1,180} wrote:$|^-{2,}\s*original message/i.test(line)) break;
      if (line.startsWith(">") || !line) continue;
      // Email clients can wrap just before a time or topic. Do not merge
      // separate instructions or let quoted history qualify a direct stop.
      const next = lines[index + 1];
      const continuation = next && /^(?:until|before|unless|while|about|regarding|during|till|if)\b/i.test(next);
      for (const sentence of (continuation ? line + " " + next : line).split(/[.!?;]+(?:\s+|$)/)) {
        const result = instruction(sentence);
        if (result === "stop") return "stop";
        if (result === "pause") pause = true;
      }
    }
  }
  if (pause) return "pause";
}
