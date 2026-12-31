// Fictional dealer mail in the shapes that common mail programs produce.
const enc = new TextEncoder();
export const owner = "driver@shopping.example";
export const dealer = "west@dealer.example";

function qp(text: string) {
  const bytes = enc.encode(text.replace(/\r?\n/g, "\r\n"));
  let line = "", out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13 && bytes[i + 1] === 10) { out += line + "\r\n"; line = ""; i++; continue; }
    const eol = bytes[i + 1] === 13 && bytes[i + 2] === 10 || i === bytes.length - 1;
    const s = b === 61 || b > 126 || (b < 32 && b !== 9) || ((b === 32 || b === 9) && eol) ? "=" + b.toString(16).toUpperCase().padStart(2, "0") : String.fromCharCode(b);
    if (line.length + s.length > 75) { out += line + "=\r\n"; line = ""; }
    line += s;
  }
  return out + line;
}

type Opt = { from?: string; to?: string; subject?: string; id?: string; reply?: string; date?: string; extra?: string };
function head(o: Opt) {
  return "From: " + (o.from ?? "Sam West <" + dealer + ">") + "\r\nTo: " + (o.to ?? owner) + "\r\nSubject: " + (o.subject ?? "Re: Written cash price · QT-17").replace("·", "=?UTF-8?B?wrc=?=") +
    "\r\nMessage-ID: " + (o.id ?? "<CAF+abc123@mail.dealer.example>") + "\r\nDate: " + (o.date ?? "Tue, 29 Dec 2026 10:20:00 -0700") +
    (o.reply ? "\r\nIn-Reply-To: " + o.reply + "\r\nReferences: " + o.reply : "") + "\r\nMIME-Version: 1.0\r\n" + (o.extra ?? "");
}
export function alternative(o: Opt, text: string, html: string) {
  return enc.encode(head(o) + 'Content-Type: multipart/alternative; boundary="000000000000a1b2c3"\r\n\r\n' +
    '--000000000000a1b2c3\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + qp(text) +
    '\r\n--000000000000a1b2c3\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + qp(html) +
    '\r\n--000000000000a1b2c3--\r\n').buffer as ArrayBuffer;
}
export function single(o: Opt, body: string, type = "text/plain") {
  return enc.encode(head(o) + 'Content-Type: ' + type + '; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + qp(body)).buffer as ArrayBuffer;
}

// format=flowed-free Gmail wrapping: ~72 columns at spaces.
export function wrap(line: string, width = 72, prefix = "") {
  const words = line.split(" "); const out: string[] = []; let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > width) { out.push(prefix + cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  out.push(prefix + cur);
  return out.join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The buyer’s letter stands below the answer, as plain text and as HTML. We built these shapes by hand from the
// known formats of the three programs. None was captured from the program itself.
export function gmailTyped(o: Opt, typed: string[], letter: string) {
  const attribution = "On Tue, Dec 29, 2026 at 10:12\u202fAM <" + owner + "> wrote:";
  const text = [...typed.map((l) => wrap(l)), "", attribution, "", ...letter.split("\n").map((l) => l ? wrap(l, 70, "> ") : ">"), ""].join("\n");
  const html = '<div dir="ltr">' + typed.map((l) => "<div>" + (l ? esc(l) : "<br>") + "</div>").join("") + '</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Tue, Dec 29, 2026 at 10:12\u202fAM &lt;<a href="mailto:' + owner + '">' + owner +
    '</a>&gt; wrote:<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">' + letter.split("\n").map(esc).join("<br>\n") + "<br>\n</blockquote></div>\n";
  return alternative(o, text, html);
}
export function outlookTyped(o: Opt, typed: string[], letter: string) {
  const subject = (o.subject ?? "").replace(/^Re: /, "");
  const text = [...typed.flatMap((l) => l ? [l, ""] : []), "________________________________", "From: " + owner + " <" + owner + ">", "Sent: Tuesday, December 29, 2026 10:12 AM", "To: Sam West <" + dealer + ">", "Subject: " + subject, "", letter, ""].join("\n");
  const p = (s: string) => '<p class="MsoNormal">' + (s ? esc(s) : "&nbsp;") + "<o:p></o:p></p>\n";
  const html = '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {margin:0in;} --></style></head><body lang="EN-US"><div class="WordSection1">' + typed.map(p).join("") + p("") +
    '<div><div style="border:none;border-top:solid #E1E1E1 1.0pt"><p class="MsoNormal"><b>From:</b> ' + owner + ' &lt;' + owner + '&gt; <br><b>Sent:</b> Tuesday, December 29, 2026 10:12 AM<br><b>To:</b> Sam West &lt;' + dealer + '&gt;<br><b>Subject:</b> ' + subject + '<o:p></o:p></p></div></div>' + p("") + letter.split("\n").map(p).join("") + "</div></body></html>";
  return alternative(o, text, html);
}
// Replies written on an iPhone begin the quoted letter with an invisible U+FEFF.
export function iphoneTyped(o: Opt, typed: string[], letter: string) {
  const text = [...typed, "", "Sent from my iPhone", "", "> On Dec 29, 2026, at 10:12\u202fAM, " + owner + " wrote:", "> ", "> \ufeff", ...letter.split("\n").map((l) => "> " + l), ""].join("\n");
  const html = '<html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head><body dir="auto">' + typed.map((l) => '<div dir="ltr">' + (l ? esc(l) : "<br>") + "</div>").join("") + '<div dir="ltr"><br></div><div dir="ltr">Sent from my iPhone</div><div dir="ltr"><br><blockquote type="cite">On Dec 29, 2026, at 10:12\u202fAM, ' + owner +
    ' wrote:<br><br></blockquote></div><blockquote type="cite"><div dir="ltr">\ufeff' + letter.split("\n").map((l) => "<span>" + esc(l) + "</span><br>").join("") + "</div></blockquote></body></html>";
  return alternative(o, text, html);
}
