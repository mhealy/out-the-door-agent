const weekday = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]{0,6}";
const month = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]{0,6}";
const dated = "(?:" + weekday + ",? )?(?:" + month + " [0-9]{1,2}|[0-9]{1,2} " + month + "),? [0-9]{4}";
const clock = "(?:,? (?:at )?[0-9]{1,2}:[0-9]{2}(?: [AP]M)?)?";
export const sentDate = new RegExp("^(?:Sent|Date): " + dated + clock + "$", "i");
const zoned = " at [0-9]{1,2}:[0-9]{2}:[0-9]{2} [AP]M (?:[ECMP][SD]T|UTC|GMT)";
export const byline = new RegExp("^On (?:" + dated + "(?:" + zoned + "|" + clock + ")|" + weekday + "),? (.+) wrote:$", "i");
const wrote = new RegExp("^On (?:" + dated + clock + "|" + weekday + ")" +
  ",?(?: [\\p{L}'-]{1,40}){0,4}(?: <[^<>\\s@]{1,64}@[^<>\\s@]{1,100}>)? wrote:$", "iu");

// A line that starts "On" may be an added condition. Match a dated
// attribution, not a whole sentence that happens to end with "wrote:".
export function attributed(line: string) {
  return line.length < 280 && wrote.test(line) &&
    !/\b(?:financ\w*|fee|cash|only|required|tax|extra|rebate|credit|plus|trade|deposit)\b/i.test(line);
}

// Only a complete quoted block can be separated by a buyer. A note below it
// could be a new term. Support wrapped "On [date], [name]\n<address> wrote:".
export function newestSection(body: string) {
  const parts = body.split("\n");
  for (let i = 1; i < parts.length; i++) {
    const line = parts[i].trim();
    const single = attributed(line);
    const second = parts[i + 1]?.trim();
    const wrapped = !single && /^on /i.test(line) && second?.startsWith("<") && attributed(line + " " + second);
    if (!single && !wrapped) continue;
    const older = parts.slice(i + (single ? 1 : 2)).filter((s) => s.trim());
    if (!older.length || !older.every((s) => s.trimStart().startsWith(">"))) return null;
    return parts.slice(0, i).join("\n").trim() || null;
  }
  return null;
}

type Letter = { body: string; alternative?: string; versionsCheckedAt?: string; htmlWarning?: string; formatting?: true };
const lines = (text: string) => text.split("\n").map((s) => s.trim().replace(/[ \t]+/g, " "))
  .filter(Boolean).join("\n");
// A proposed wrap match is not permission to omit anything. The thread
// still has to prove both histories and the buyer sees both originals.
export const quoteStart = /^[ \t]*(?:>|From: .+\n[ \t]*(?:Sent|Date):|-+ *Original message *-+|Original Message:|_{8,80}\nFrom: |On .{1,280}(?:\n(?!>).{1,180})? wrote:)/im;
const reflow = (text: string) => text.replace(/^[ \t]*>+(?=[ \t]|$)|^_{8,80}(?=\nFrom: )/gm, "")
  .trim().replace(/\s+/g, " ");

// These differences are useful only when the HTML really used the
// corresponding tags. Keep that evidence as a flag, never a link target.
// Recheck the complete pair even when re-opening a checked backup.
const pricedRow = /^(?:selling price|doc fee|sales tax|title and registration|out the door) \$(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{2})?$/i;
function decoration(plain: string, html: string, last: boolean) {
  if (pricedRow.test(html)) {
    if (plain === "*" + html + "*") return "bold";
    if (plain === "- " + html) return "list";
  }
  if (!last || !plain.startsWith(html)) return;
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(html) &&
    plain === html + "<mailto:" + html + ">") return "link:mailto:" + html;
  if (!/^[a-z][a-z .'&-]{0,69}$/i.test(html)) return;
  const url = /^ <(https:\/\/(?:[a-z][a-z-]{0,62}\.)+[a-z]{2,24}\/?)>$/.exec(plain.slice(html.length));
  if (url) return "link:" + url[1];
}

export function formattedPair(body: string, alternative: string, tags?: string[]) {
  if (quoteStart.test(body) || quoteStart.test(alternative)) return false;
  const plain = lines(body).split("\n");
  const html = lines(alternative).split("\n");
  if (plain.length !== html.length || tags && tags.length !== html.length) return false;
  let changed = false, bullets = 0, lastBullet = -1;
  for (const [index, line] of html.entries()) {
    if (plain[index] === line) continue;
    const mark = decoration(plain[index], line, index === html.length - 1);
    if (!mark || tags && tags[index] !== mark) return false;
    if (mark === "list") {
      if (bullets && index !== lastBullet + 1) return false;
      lastBullet = index;
      bullets++;
    }
    changed = true;
  }
  if (bullets && (bullets < 2 || tags && tags.filter((tag) => tag === "list").length !== bullets)) return false;
  return changed;
}

// Never pick between conflicting figures or allow a shorter variant to
// suppress conditions. Without a formatting match we need a line prefix,
// a complete reflow or the same current section. If both
// histories differ, only a matching current section can be selected.
export function versionCandidate({ body, alternative, htmlWarning, formatting }: Letter) {
  if (htmlWarning || !alternative || !body.trim()) return;
  if (formatting) return formattedPair(body, alternative) ? { kind: "formatted", text: body } : undefined;
  const a = lines(body), b = lines(alternative);
  const top = newestSection(body);
  const other = newestSection(alternative);
  if (top && other && lines(top) === lines(other)) return { kind: "current", text: top };
  if (b.startsWith(a + "\n")) return { kind: "html", text: alternative };
  if (a.startsWith(b + "\n")) return { kind: "plain", text: body };
  if (quoteStart.test(body) && quoteStart.test(alternative) && reflow(body) === reflow(alternative)) {
    return { kind: "wrapped", text: body };
  }
}

export function coverText(mail: Letter) {
  return mail.versionsCheckedAt ? versionCandidate(mail)?.text ?? "" : mail.body;
}

export function versionsPending(mail: Letter) {
  return !!mail.htmlWarning || !!mail.alternative && !(mail.versionsCheckedAt && versionCandidate(mail));
}
