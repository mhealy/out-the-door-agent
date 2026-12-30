// Only a complete quoted block can be separated by a buyer. A note below it
// could be a new term. Support wrapped "On [date], [name]\n<address> wrote:".
export function newestSection(body: string) {
  const parts = body.split("\n");
  for (let i = 1; i < parts.length; i++) {
    const line = parts[i].trim();
    const single = /^on .{1,180} wrote:\s*$/i.test(line);
    const wrapped = /^on .{1,180}[,\d].{0,60}$/i.test(line) &&
      /^<[^<>\s@]{1,64}@[^<>\s@]{1,100}>\s+wrote:\s*$/i.test(parts[i + 1]?.trim() ?? "");
    if (!single && !wrapped) continue;
    const older = parts.slice(i + (single ? 1 : 2)).filter((s) => s.trim());
    if (!older.length || !older.every((s) => s.trimStart().startsWith(">"))) return null;
    return parts.slice(0, i).join("\n").trim() || null;
  }
  return null;
}

type Letter = { body: string; alternative?: string; versionsCheckedAt?: string };
const lines = (text: string) => text.split("\n").map((s) => s.trim().replace(/[ \t]+/g, " "))
  .filter(Boolean).join("\n");

// Never pick between conflicting figures or allow a shorter variant to
// suppress conditions. An exact whole-line prefix is required. If both
// histories differ, only a matching current section can be selected.
export function versionCandidate({ body, alternative }: Letter) {
  if (!alternative || !body.trim()) return;
  const a = lines(body), b = lines(alternative);
  const top = newestSection(body);
  const other = newestSection(alternative);
  if (top && other && lines(top) === lines(other)) return { kind: "current", text: top };
  if (b.startsWith(a + "\n")) return { kind: "html", text: alternative };
  if (a.startsWith(b + "\n")) return { kind: "plain", text: body };
}

export function coverText(mail: Letter) {
  return mail.versionsCheckedAt ? versionCandidate(mail)?.text ?? "" : mail.body;
}

export function versionsPending(mail: Letter) {
  return !!mail.alternative && !(mail.versionsCheckedAt && versionCandidate(mail));
}
