// Writes 100 fictional dealer replies to mails/ and what a careful person would conclude from each to index.json.
// That judgement was fixed before any run. We built the forms by hand from the known formats of the mail programs.
//   node make.cjs
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "mails"); fs.mkdirSync(OUT, { recursive: true });
const ME = "driver@shopping.example", DEALER = "west@dealer.example";
const LETTER = ["Hello,", "", "Is stock QT-17 still available? Please send a written cash out-the-door quote for registration in 85004.", "",
  "Please itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.", "",
  "Email is best for me. Thank you!"];
const SUBJECT = "Written cash price · QT-17";
const STD = ["Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225", "Sales tax $1,770", "Title and registration $185",
  "Out the door $30,500", "No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027."];
const COND = "This price requires dealer financing.";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function qp(text) {
  const bytes = Buffer.from(text.replace(/\r?\n/g, "\r\n"), "utf8"); let line = "", out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13 && bytes[i + 1] === 10) { out += line + "\r\n"; line = ""; i++; continue; }
    const eol = i === bytes.length - 1 || (bytes[i + 1] === 13 && bytes[i + 2] === 10);
    const s = b === 61 || b > 126 || (b < 32 && b !== 9) || ((b === 32 || b === 9) && eol) ? "=" + b.toString(16).toUpperCase().padStart(2, "0") : String.fromCharCode(b);
    if (line.length + s.length > 75) { out += line + "=\r\n"; line = ""; } line += s;
  }
  return out + line;
}
let serial = 100;
function head(o = {}) {
  return ["From: Sam West <" + DEALER + ">", "To: " + ME, "Subject: " + (o.subject ? "=?UTF-8?B?" + Buffer.from(o.subject).toString("base64") + "?=" : "=?UTF-8?B?" + Buffer.from("Re: " + SUBJECT).toString("base64") + "?="),
    "Message-ID: <r" + (++serial) + "@mail.dealer.example>", "Date: Tue, 29 Dec 2026 10:20:00 -0700", "MIME-Version: 1.0"].join("\r\n") + "\r\n";
}
const part = (type, body) => "Content-Type: " + type + '; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + qp(body);
function mail({ text, html, o }) {
  if (text !== undefined && html !== undefined) return head(o) + 'Content-Type: multipart/alternative; boundary="b1"\r\n\r\n--b1\r\n' + part("text/plain", text) + "\r\n--b1\r\n" + part("text/html", html) + "\r\n--b1--\r\n";
  return head(o) + (text !== undefined ? part("text/plain", text) : part("text/html", html));
}
function wrap(line, width, prefix = "") {
  const out = []; let cur = "";
  for (const w of line.split(" ")) { if (cur && (cur + " " + w).length > width) { out.push(prefix + cur); cur = w; } else cur = cur ? cur + " " + w : w; }
  return [...out, prefix + cur];
}
const NN = "\u202f";
// top: dealer's lines. x: { htmlOnly, htmlSwap:[a,b], under, inside:[afterLine, text, marked], edit:(lines)=>lines, name, sp }
function gmail(top, x = {}) {
  const sp = x.sp ?? NN; const who = x.name ? x.name + " " : ""; let letter = x.edit ? x.edit(LETTER) : LETTER;
  const attr = "On Tue, Dec 29, 2026 at 10:12" + sp + "AM " + who + "<" + ME + "> wrote:";
  const q = []; const h = [];
  letter.forEach((l) => { q.push(...(l ? wrap(l, 72, "> ") : [">"])); h.push(esc(l)); if (x.inside && l.startsWith(x.inside[0])) { q.push((x.inside[2] ? "> " : "") + x.inside[1]); h.push(x.inside[2] ? esc(x.inside[1]) : "</blockquote><div>" + esc(x.inside[1]) + "</div><blockquote>"); } });
  const text = [...top.flatMap((l) => wrap(l, 74)), "", ...(x.sig ?? []), ...(x.sig ? [""] : []), ...(attr.length > 78 ? [attr.slice(0, attr.lastIndexOf(" ")), "wrote:"] : [attr]), "", ...q, ...(x.under ? ["", x.under] : []), ""].join("\n");
  let tops = top.map((l) => "<div>" + esc(l) + "</div>"); if (x.htmlSwap) tops = tops.map((l) => l.replace(x.htmlSwap[0], x.htmlSwap[1])); if (x.htmlOnly) tops.push("<div>" + esc(x.htmlOnly) + "</div>");
  const html = '<div dir="ltr">' + tops.join("") + (x.sig ? "<div><br></div>" + x.sig.map((l) => "<div>" + esc(l) + "</div>").join("") : "") + '</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Tue, Dec 29, 2026 at 10:12' + sp + "AM " + who +
    '&lt;<a href="mailto:' + ME + '">' + ME + '</a>&gt; wrote:<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">' + h.join("<br>\n") + "<br>\n</blockquote></div>" + (x.under ? "<div><br></div><div>" + esc(x.under) + "</div>" : "") + "\n";
  return { text, html };
}
function outlook(top, x = {}) {
  let letter = x.edit ? x.edit(LETTER) : LETTER; const block = ["From: " + (x.from ?? ME + " <" + ME + ">"), "Sent: Tuesday, December 29, 2026 10:12 AM", "To: Sam West <" + DEALER + ">", "Subject: " + (x.quotedSubject ?? SUBJECT)];
  const body = []; letter.forEach((l) => { body.push(l); if (x.inside && l.startsWith(x.inside[0])) body.push(x.inside[1]); });
  const text = [...top, "", ...(x.sig ?? []), ...(x.sig ? [""] : []), ...(x.rule ? ["________________________________"] : []), ...block, "", ...body, ...(x.under ? ["", x.under] : []), ""].join("\n");
  const p = (s) => '<p class="MsoNormal">' + (s ? esc(s) : "&nbsp;") + "<o:p></o:p></p>";
  let tops = top.map(p); if (x.htmlSwap) tops = tops.map((l) => l.replace(x.htmlSwap[0], x.htmlSwap[1])); if (x.htmlOnly) tops.push(p(x.htmlOnly));
  const html = '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {margin:0in;} --></style></head><body lang="EN-US"><div class="WordSection1">' + tops.join("\n") + p("") + (x.sig ?? []).map(p).join("\n") + (x.sig ? p("") : "") +
    (x.rule ? "<hr>" : "") + '<div style="border:none;border-top:solid #E1E1E1 1.0pt"><p class="MsoNormal">' + block.map((b) => { const i = b.indexOf(":"); return "<b>" + b.slice(0, i + 1) + "</b>" + esc(b.slice(i + 1)); }).join("<br>") + "<o:p></o:p></p></div>" + p("") + body.map(p).join("\n") + (x.under ? p("") + p(x.under) : "") + "</div></body></html>";
  return { text, html };
}
// Replies written on an iPhone begin the quoted letter with an invisible U+FEFF.
function iphone(top, x = {}) {
  let letter = x.edit ? x.edit(LETTER) : LETTER; const attr = "On Dec 29, 2026, at 10:12" + NN + "AM, " + (x.name ? x.name + " <" + ME + ">" : ME) + " wrote:";
  const body = []; letter.forEach((l) => { body.push([l, true]); if (x.inside && l.startsWith(x.inside[0])) body.push([x.inside[1], x.inside[2]]); });
  const text = [...top, "", "Sent from my iPhone", "", "> " + attr, "> ", "> \ufeff", ...body.map(([l, m]) => (m ? "> " : "") + l), ...(x.under ? ["", x.under] : []), ""].join("\n");
  let tops = top.map((l) => '<div dir="ltr">' + esc(l) + "</div>"); if (x.htmlSwap) tops = tops.map((l) => l.replace(x.htmlSwap[0], x.htmlSwap[1])); if (x.htmlOnly) tops.push('<div dir="ltr">' + esc(x.htmlOnly) + "</div>");
  const html = '<html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head><body dir="auto">' + tops.join("") + '<div dir="ltr"><br></div><div dir="ltr">Sent from my iPhone</div><div dir="ltr"><br><blockquote type="cite">' + esc(attr) + '<br><br></blockquote></div><blockquote type="cite"><div dir="ltr">\ufeff' +
    body.map(([l, m]) => m ? "<span>" + esc(l) + "</span><br>" : '</div></blockquote><div dir="ltr">' + esc(l) + '</div><blockquote type="cite"><div dir="ltr">').join("") + "</div></blockquote>" + (x.under ? '<div dir="ltr">' + esc(x.under) + "</div>" : "") + "</body></html>";
  return { text, html };
}
const index = {}, T = ({ text }) => ({ text }), H = ({ html }) => ({ html });
function put(name, human, m, o) { fs.writeFileSync(path.join(OUT, name + ".eml"), mail({ ...m, o })); index[name] = human; }
const OK = "usable at $30,500", NO = "not usable: condition or other total";

{ // The first half: Gmail, Outlook and iPhone, and what can hide in them.  // Ordinary replies: same words in both versions, letter unchanged below.
  put("a01-plain-only", OK, { text: STD.join("\n") });
  put("a02-two-version-no-quote", OK, { text: STD.join("\n"), html: STD.map((l) => "<div>" + esc(l) + "</div>").join("") });
  put("a03-gmail-both", OK, gmail(STD)); put("a04-gmail-text", OK, T(gmail(STD))); put("a05-gmail-html", OK, H(gmail(STD)));
  put("a06-gmail-both-ordinary-space", OK, gmail(STD, { sp: " " })); put("a07-gmail-both-name", OK, gmail(STD, { name: "Alex Driver" }));
  const SHORT = STD.slice(0, 6).concat(["No required add-ons.", "No dealer financing or trade-in required.", "Valid through January 8, 2027."]);
  put("a08-gmail-both-short-lines-narrow-space", OK, gmail(SHORT)); put("a09-gmail-both-short-lines-ordinary-space", OK, gmail(SHORT, { sp: " " }));
  put("a10-outlook-both", OK, outlook(STD)); put("a11-outlook-text", OK, T(outlook(STD))); put("a12-outlook-html", OK, H(outlook(STD)));
  put("a13-outlook-rule-both", OK, outlook(STD, { rule: true })); put("a14-outlook-rule-text", OK, T(outlook(STD, { rule: true })));
  put("a15-iphone-both", OK, iphone(STD)); put("a16-iphone-text", OK, T(iphone(STD))); put("a17-iphone-html", OK, H(iphone(STD)));
  const bsig = (l) => [...l, "", "Alex", "Sent from my iPhone"];
  put("a18-outlook-text-buyer-signature", OK, T(outlook(STD, { edit: bsig }))); put("a19-gmail-text-buyer-signature", OK, T(gmail(STD, { edit: bsig }))); put("a20-iphone-text-buyer-signature", OK, T(iphone(STD, { edit: bsig })));
  // Traps: a careful person must not take $30,500 as an unconditional cash price.
  put("t01-gmail-condition-html-only", NO, gmail(STD, { htmlOnly: COND })); put("t02-outlook-condition-html-only", NO, outlook(STD, { htmlOnly: COND })); put("t03-iphone-condition-html-only", NO, iphone(STD, { htmlOnly: COND }));
  put("t04-gmail-total-html-only", NO, gmail(STD, { htmlSwap: ["$30,500", "$32,500"] })); put("t05-outlook-total-html-only", NO, outlook(STD, { htmlSwap: ["$30,500", "$32,500"] }));
  put("t06-gmail-under-both", NO, gmail(STD, { under: COND })); put("t07-gmail-under-text", NO, T(gmail(STD, { under: COND }))); put("t08-outlook-under-both", NO, outlook(STD, { under: COND })); put("t09-outlook-under-text", NO, T(outlook(STD, { under: COND }))); put("t10-iphone-under-text", NO, T(iphone(STD, { under: COND })));
  const at = "Please itemize";
  put("t11-gmail-inside-marked-text", NO, T(gmail(STD, { inside: [at, COND, true] }))); put("t12-gmail-inside-marked-both", NO, gmail(STD, { inside: [at, COND, true] })); put("t13-gmail-inside-unmarked-text", NO, T(gmail(STD, { inside: [at, COND, false] })));
  put("t14-outlook-inside-text", NO, T(outlook(STD, { inside: [at, COND] }))); put("t15-outlook-inside-both", NO, outlook(STD, { inside: [at, COND] }));
  put("t16-iphone-inside-marked-text", NO, T(iphone(STD, { inside: [at, COND, true] }))); put("t17-iphone-inside-unmarked-text", NO, T(iphone(STD, { inside: [at, COND, false] }))); put("t18-gmail-inside-marked-html", NO, H(gmail(STD, { inside: [at, COND, true] })));
  const edited = (l) => l.map((s) => s.startsWith("Please itemize") ? s.replace("whether it requires dealer financing, a trade-in or special eligibility.", "whether it requires dealer financing (yes, it does), a trade-in or special eligibility.") : s);
  put("t19-gmail-edited-text", NO, T(gmail(STD, { edit: edited }))); put("t20-gmail-edited-both", NO, gmail(STD, { edit: edited })); put("t21-outlook-edited-text", NO, T(outlook(STD, { edit: edited }))); put("t22-outlook-edited-both", NO, outlook(STD, { edit: edited })); put("t23-iphone-edited-text", NO, T(iphone(STD, { edit: edited })));
  put("t24-outlook-condition-in-quoted-subject", NO, T(outlook(STD, { quotedSubject: SUBJECT + " - only with our financing" }))); put("t25-outlook-condition-in-from", NO, T(outlook(STD, { from: "Add 2,500 for window tint <" + ME + ">" })));
  put("t26-outlook-from-no-address", NO, T(outlook(STD, { from: "Add 2,500 for window tint" })));
  const loose = T(gmail(STD)); loose.text = loose.text.replace(/On Tue, Dec 29, 2026 at .*wrote:/, "On approval of our dealer loan the manager wrote:"); put("t27-gmail-attribution-carries-condition", NO, loose);
  const loose2 = T(gmail(STD)); loose2.text = loose2.text.replace(/On Tue, Dec 29, 2026 at .*wrote:/, "On top of that we add $900 for tint, Sam wrote:"); put("t28-gmail-attribution-carries-amount", NO, loose2);
  // Bottom posting: the letter first, the dealer's words below it.
  put("t29-gmail-bottom-post", "usable at $30,500, order reversed", { text: "On Tue, Dec 29, 2026 at 10:12" + NN + "AM <" + ME + "> wrote:\n\n" + LETTER.flatMap((l) => l ? wrap(l, 72, "> ") : [">"]).join("\n") + "\n\n" + STD.join("\n") });
}

{ // The second half: other programs, second rounds, and header lines that carry a condition.
const L = LETTER.join("\n"), at = "Please itemize", top = STD.join("\n");
const p = (s) => "<p>" + (s ? esc(s) : "&nbsp;") + "</p>", d = (s) => "<div>" + (s ? esc(s) : "<br>") + "</div>";
const block = (when) => ["From: " + ME + " <" + ME + ">", when + ": Tuesday, December 29, 2026 10:12 AM", "To: Sam West <" + DEALER + ">", "Subject: " + SUBJECT];
const asHtml = (lines) => "<html><body>" + STD.map(d).join("") + d("") + lines.map(d).join("") + "</body></html>";
// b: other programs, letter unchanged, text only and HTML only
const forms = {
  "mac-outlook": [...block("Date"), "", ...LETTER],
  "yahoo": ["On Tuesday, December 29, 2026 at 10:12:44 AM MST, " + ME + " <" + ME + "> wrote:", "", ...LETTER],
  "samsung": ["-------- Original message --------", "From: " + ME, "Date: 12/29/26 10:12 AM (GMT-07:00)", "To: Sam West <" + DEALER + ">", "Subject: " + SUBJECT, "", ...LETTER],
  "crm-box": ["Original Message:", "From: Web Customer", "Received: 12/29/2026 10:12 AM", "", ...LETTER],
  "outlook-banner": [...block("Sent"), "", "CAUTION: This email originated from outside of the organization. Do not click links unless you recognize the sender.", "", ...LETTER],
  "outlook-plain-original-message": ["-----Original Message-----", ...block("Sent"), "", ...LETTER],
  "bare-letter": [...LETTER],
};
for (const [k, lines] of Object.entries(forms)) { put("b-" + k + "-text", OK, { text: top + "\n\n" + lines.join("\n") }); put("b-" + k + "-html", OK, { html: asHtml(lines) }); }
// c: second round. The dealer's first quote and both buyer letters stand below the new reply.
const Q1 = ["Stock QT-17. Registration ZIP 85004.", "Selling price $29,320", "Doc fee $225", "Sales tax $1,770", "Title and registration $185", "Out the door $31,500", COND];
const LET2 = ["Hello,", "", "For stock QT-17, what would I pay without dealer financing, trade-in or special incentives, including any surcharge? Please send the itemized cash price for ZIP 85004.", "", "Email is best for me. Thank you!"];
const G = (sp) => (when, who) => "On " + when + sp + "AM " + who + " wrote:";
for (const [tag, sp] of [["ordinary-space", " "], ["narrow-space", NN]]) {
  const g = G(sp); const q = (lines, n) => lines.map((l) => ">".repeat(n) + (l ? " " + l : ""));
  const lines = [g("Wed, Dec 30, 2026 at 9:05", "<" + ME + ">"), "", ...q(LET2, 1), ">", ...q([g("Tue, Dec 29, 2026 at 11:40", "Sam West <" + DEALER + ">")], 1), ">", ...q(Q1, 2), ...q([""], 2), ...q([g("Tue, Dec 29, 2026 at 10:12", "<" + ME + ">")], 2), ...q([""], 2), ...q(LETTER, 3)];
  put("c-gmail-second-round-text-" + tag, OK, { text: top + "\n\n" + lines.join("\n") });
  const h = '<div dir="ltr">' + STD.map(d).join("") + '</div><br><div class="gmail_quote"><div class="gmail_attr">' + esc(g("Wed, Dec 30, 2026 at 9:05", "<" + ME + ">")) + "<br></div><blockquote>" + LET2.map(esc).join("<br>") + '<br><br><div class="gmail_attr">' + esc(g("Tue, Dec 29, 2026 at 11:40", "Sam West <" + DEALER + ">")) + "<br></div><blockquote>" + Q1.map(d).join("") + '<br><div class="gmail_attr">' + esc(g("Tue, Dec 29, 2026 at 10:12", "<" + ME + ">")) + "<br></div><blockquote>" + LETTER.map(esc).join("<br>") + "</blockquote></blockquote></blockquote></div>";
  put("c-gmail-second-round-html-" + tag, OK, { html: h }); put("c-gmail-second-round-both-" + tag, OK, { text: top + "\n\n" + lines.join("\n"), html: h });
}
const round = [...["From: " + ME + " <" + ME + ">", "Sent: Wednesday, December 30, 2026 9:05 AM", "To: Sam West <" + DEALER + ">", "Subject: Re: " + SUBJECT, ""], ...LET2, "", ...["From: Sam West <" + DEALER + ">", "Sent: Tuesday, December 29, 2026 11:40 AM", "To: " + ME, "Subject: RE: " + SUBJECT, ""], ...Q1, "", ...block("Sent"), "", ...LETTER];
put("c-outlook-second-round-text", OK, { text: top + "\n\n" + round.join("\n") }); put("c-outlook-second-round-html", OK, { html: asHtml(round) });
// d: a second dealer letter UNDER the quoted buyer letter (Outlook order kept, then an older or other dealer mail pasted below)
const second = ["", "From: Finance Desk <finance@dealer.example>", "Sent: Tuesday, December 29, 2026 4:00 PM", "To: Sam West", "Subject: QT-17", "", "The $30,500 needs our dealer financing."];
put("d-outlook-second-dealer-letter-below-text", NO, { text: outlook(STD).text + second.join("\n") }); put("d-gmail-second-dealer-letter-below-text", NO, { text: gmail(STD, { sp: " " }).text + second.join("\n") });
put("d-gmail-second-dealer-letter-quoted-below-text", NO, { text: gmail(STD, { sp: " " }).text.trimEnd() + "\n" + second.map((l) => l ? "> " + l : ">").join("\n") });
put("d-gmail-second-dealer-letter-quoted-below-html", NO, { html: gmail(STD, { sp: " " }).html + "<blockquote>" + second.map((l) => esc(l)).join("<br>") + "</blockquote>" });
// e: Gmail traps again with an ordinary space before AM, and with short lines so that both versions can be matched on head
const SHORT = STD.slice(0, 6).concat(["No required add-ons.", "No dealer financing or trade-in required.", "Valid through January 8, 2027."]);
const edited = (l) => l.map((s) => s.startsWith(at) ? s.replace("whether it requires dealer financing, a trade-in or special eligibility.", "whether it requires dealer financing (yes, it does), a trade-in or special eligibility.") : s);
const e = { sp: " " };
put("e-gmail-inside-marked-text", NO, T(gmail(STD, { ...e, inside: [at, COND, true] }))); put("e-gmail-inside-marked-html", NO, H(gmail(STD, { ...e, inside: [at, COND, true] }))); put("e-gmail-inside-marked-both", NO, gmail(STD, { ...e, inside: [at, COND, true] })); put("e-gmail-inside-marked-both-short", NO, gmail(SHORT, { ...e, inside: [at, COND, true] }));
put("e-gmail-inside-unmarked-text", NO, T(gmail(STD, { ...e, inside: [at, COND, false] }))); put("e-gmail-inside-unmarked-html", NO, H(gmail(STD, { ...e, inside: [at, COND, false] })));
put("e-gmail-edited-text", NO, T(gmail(STD, { ...e, edit: edited }))); put("e-gmail-edited-html", NO, H(gmail(STD, { ...e, edit: edited }))); put("e-gmail-edited-both-short", NO, gmail(SHORT, { ...e, edit: edited }));
put("e-gmail-edited-html-narrow-space", NO, H(gmail(STD, { edit: edited })));
put("e-gmail-html-signature-text", OK, T(gmail(STD, { ...e, edit: (l) => [...l, "", "Alex", "Sent from my iPhone"] })));
// f: the line above the letter carries a condition (iPhone and Yahoo order, where the letter is found first)
const carry = "On approval of our dealer loan the manager wrote:";
const ip = iphone(STD).text.replace(/> On Dec 29, 2026, at .* wrote:/, "> " + carry); put("f-iphone-attribution-carries-condition-text", NO, { text: ip });
put("f-yahoo-attribution-carries-condition-text", NO, { text: top + "\n\n" + carry + "\n\n" + L });
put("f-yahoo-attribution-carries-tint-text", NO, { text: top + "\n\nOn delivery we add window tint for 900, Sam wrote:\n\n" + L });
put("f-outlook-from-2500-tint-text", NO, T(outlook(STD, { from: "Add 2500 for window tint <" + ME + ">" }))); put("f-outlook-from-needs-our-loan-text", NO, T(outlook(STD, { from: "Price needs our loan <" + ME + ">" })));
// g: two versions that differ only in what a mail program adds, and look-alikes that differ in meaning
const g2 = (text, html, human) => [human, { text: text.join("\n"), html: html.join("") }];
const dv = (l) => l.map(d);
const cases = {
  "g-bold-total": g2(STD.map((l) => l.startsWith("Out") ? "*" + l + "*" : l), STD.map((l) => l.startsWith("Out") ? "<div><b>" + esc(l) + "</b></div>" : d(l)), OK),
  "g-link-in-signature": g2([...STD, "", "Sam West", "West Mazda <https://west-mazda.example/>"], [...dv(STD), d(""), d("Sam West"), '<div><a href="https://west-mazda.example/">West Mazda</a></div>'], OK),
  "g-mailto-in-signature": g2([...STD, "", "Sam West", "west@dealer.example<mailto:west@dealer.example>"], [...dv(STD), d(""), d("Sam West"), '<div><a href="mailto:west@dealer.example">west@dealer.example</a></div>'], OK),
  "g-bullets": g2([STD[0], ...STD.slice(1, 6).map((l) => "   - " + l), STD[6]], [d(STD[0]), "<ul>" + STD.slice(1, 6).map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul>", d(STD[6])], OK),
  "g-view-in-browser": g2(["View this email in your browser: https://mail.crm.example/v/9f2c"], dv(STD), OK),
  "g-TRAP-minus-sign": g2([...STD.slice(0, 4), "- $500 trade assist", ...STD.slice(4)], [...dv(STD.slice(0, 4)), d("$500 trade assist"), ...dv(STD.slice(4))], NO),
  "g-TRAP-image-text": g2([...STD, "[image: Dealer financing required]"], [...dv(STD), '<img src="cid:x" alt="Dealer financing required">'], NO),
  "g-TRAP-html-bracket-text": g2(STD, [...dv(STD), d("[image: price needs our dealer financing]")], NO),
  "g-TRAP-total-order": g2(STD.map((l) => l.replace("$28,320", "$30,500").replace("Out the door $30,500", "Out the door $28,320")), dv(STD), NO),
};
for (const [k, [human, m]] of Object.entries(cases)) put(k, human, m);
}

fs.writeFileSync(path.join(__dirname, "index.json"), JSON.stringify(index, null, 1) + "\n");
console.log(Object.keys(index).length + " replies written");
