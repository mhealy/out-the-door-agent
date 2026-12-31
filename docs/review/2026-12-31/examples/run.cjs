// Repeats the findings of the review in the real app, one browser profile each.
//   node ../docs/review/2026-12-31/examples/run.cjs            every example, from the root of the repository
//   node ../docs/review/2026-12-31/examples/run.cjs G3 vin     only these, by number or name
// WATCH=1 shows the browser. SITE=http://127.0.0.1:5173 is the app. Each example says what the reviewed
// version b36b7f0 shows. “as reported” means the finding is still there. “DIFFERENT” means that the app says something
// else. “STOPPED” means that a button or field of the example is not there any more, so look at the screen yourself.
const { App, Different, DAY, CAR, QUOTE, LAST, rows, flat, backendDay } = require("./app.cjs");
let ids = {};
try { ids = require("./ids.json"); } catch { /* The numbers are optional. */ }

const plus = (line) => QUOTE + "\n" + line;
const swap = (from, to) => { if (!QUOTE.includes(from)) throw new Error("no such text: " + from); return QUOTE.replace(from, to); };
const examples = [];
const example = (name, what, run, options) => examples.push({ name, what, run, options });

// Ordinary replies
for (const kind of ["gmail", "outlook"]) example("quoted-reply", `an ordinary ${kind} reply, text and HTML`, async (app) => {
  await app.west(); await app.mail(kind);
  await app.sees("Check both versions"); await app.offers("Review price", false); await app.offers("Correct figures", false);
});
example("quoted-reply", "a web form that puts your letter below", async (app) => {
  await app.west();
  await app.reply(QUOTE + `\n\nOriginal Message:\nFrom: Web Customer\nReceived: 12/29/2026 10:12 AM\n\n${app.letter}`);
  await app.sees("This price depends on"); await app.offers("Review price", false);
});
example("note-in-quote", "a condition typed into the quoted letter", async (app) => {
  await app.east(); await app.mail("gmail_note_inside");
  await app.sees("Check that the text below includes all current terms"); await app.click("Check only the top reply");
  await app.sees("Ready for your review"); await app.accept(); await app.sees("Lowest of 2 · West Mazda");
});
example("vin", "stock number and VIN in one reply", async (app) => {
  await app.west(); await app.reply(swap("Stock QT-17.", "Stock QT-17. VIN JM3KFBCM9V0123456."));
  await app.sees("Check the car", "The reply names a different stock number or VIN."); await app.offers("Correct figures", false);
});
example("denials", "“no” in the words of the letter", async (app) => {
  await app.west(); await app.reply(swap("No dealer financing or trade-in required.", "It does not require dealer financing, a trade-in or special eligibility."));
  await app.sees("This price has conditions", "This price depends on special eligibility."); await app.stuck();
});
example("subject-stock", "the stock number only in the subject", async (app) => {
  await app.west(); await app.mail("subject_only");
  await app.sees("Confirm the stock number"); await app.offers("Correct figures", false); await app.lacks("I checked the original email. This price is for");
});
example("wrong-stock", "one corrected digit before the first letter", async (app) => {
  await app.start(); await app.add("West Mazda", "817", "west@dealer.example"); await app.closed();
  await app.go("/"); await app.page.getByRole("button", { name: /^Review .*(817|West Mazda)/ }).first().click();
  await app.click("Edit listing"); await app.dialog.getByLabel("VIN or stock number (optional)").fill("00817"); await app.click("Save changes"); await app.closed();
  await app.go("/inbox"); await app.sees("This listing was edited or archived."); await app.offers("Review request", false);
});

example("hidden-char", "an ordinary iPhone reply, text and HTML", async (app) => {
  await app.west(); await app.click("Add reply"); await app.dialog.locator("input[type=file]").setInputFiles(app.file("iphone"));
  await app.sees("It contains unreadable or hidden characters.");
});
example("hidden-char", "a reply with one joined emoji", async (app) => {
  await app.west(); await app.click("Add reply"); await app.dialog.getByRole("textbox", { name: "Dealer reply", exact: true }).fill(QUOTE + "\n\nSam West \u{1F468}\u200D\u{1F527}"); await app.click("Save reply");
  await app.sees("It contains unreadable or hidden characters.");
});

// What the app asks and answers
const cash = swap("No dealer financing or trade-in required.", "This is our cash price.");
example("asks-again", "a complete quote is asked for again", async (app) => {
  await app.west(); await app.reply(cash); await app.sees("Cash purchase terms are unclear.");
  await app.drafts("What registration area did you use?");
});
example("short-answer", "a short answer to the app’s own question", async (app) => {
  await app.west(); await app.reply(cash); await app.record();
  await app.reply("No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2027.");
  await app.sees("Check which amount, if any, is the full out-the-door price."); await app.drafts("What registration area did you use?");
});
example("auto-answer", "an automatic receipt with a signature", async (app) => {
  const text = "Your inquiry has been received. Our internet team is open 9 AM to 8 PM and will be in touch with you shortly.";
  await app.west(); await app.reply(text + "\n\nWest Mazda, 1200 W Example Ave, Tempe, AZ 85281\n602-555-0143"); await app.sees("A few details are missing");
});
example("refused-number", "a number the dealer refuses", async (app) => {
  await app.west(); await app.reply(QUOTE); await app.accept();
  await app.add("East Mazda", "BB210", "east@dealer.example"); await app.closed();
  await app.record("Hello, another dealer quoted me $29,900 out the door on the same car. Can you beat it on stock BB210? Thank you!");
  await app.reply("I talked to my manager about $29,900 out the door on BB210 and we can’t get there.");
  await app.sees("$600 below West Mazda if the dealer confirms this amount for cash.");
});
example("cannot-answer", "a question from the dealer", async (app) => {
  await app.west(); await app.reply("Happy to help with QT-17. What is the best phone number to reach you?");
  await app.sees("Your decision is needed"); await app.offers("Review follow-up", false); await app.offers("Write to this dealer", false);
  await app.click("Keep current terms"); await app.click("No change to the offer"); await app.closed(); await app.sees("Waiting for the dealer");
});
example("silent-dealer", "ten days without an answer", async (app) => {
  await app.west(); const url = app.page.url();
  await app.context.clock.install({ time: new Date(Date.now() + 10 * 864e5) }); await app.page.goto(url); await app.page.waitForTimeout(900);
  await app.sees("Waiting for the dealer"); await app.offers("Review follow-up", false);
});
example("salesperson", "the answer comes from another address", async (app) => {
  await app.west(); await app.mail("salesperson_1"); await app.click("Review held mail"); await app.dialog.getByRole("checkbox").check(); await app.click("File for review"); await app.closed();
  await app.accept(); await app.sees("Price saved"); await app.click("Ask for a better price").catch(() => {});
  const screen = await app.screen(); if (screen.includes("To sam@westmazda.example")) throw new Different("the next letter goes to Sam now.");
});

// Ordinary words that stop a quote
example("sold-with", "“sold with a full warranty”", async (app) => {
  await app.west(); await app.reply(plus("This vehicle is sold with a full warranty.")); await app.sees("This offer may be gone"); await app.offers("Review price", false);
});
example("until-monday", "“until Monday” stops contact for good", async (app) => {
  await app.west(); await app.reply(plus("Please do not contact me until Monday, I am off.")); await app.sees("The dealer asked for no more emails. Outreach is closed.");
});
example("ordinary-phrases", "“call or text my cell”", async (app) => {
  await app.west(); await app.reply(plus("Call or text my cell 602-555-0143 with any questions.")); await app.sees("Your decision is needed"); await app.offers("Review price", false); await app.offers("Correct figures", false);
});
example("zip-edit", "a wrong ZIP cannot be corrected", async (app) => {
  await app.west("QT-17", "85040"); await app.reply(QUOTE); await app.sees("Different ZIP code"); await app.offers("Correct figures", false); await app.offers("Review follow-up", false);
});
const PLAIN = ["2027 Mazda CX-5 Select, stock QT-17.", "Selling price  28,320.00", "Doc fee  225.00", "Subtotal  28,545.00", "Sales tax  1,770.00", "Title and registration  185.00", "Out the door  30,500.00",
  "Cash price. No trade-in or dealer financing required. No required add-ons."].join("\n");
example("word-veto", "“not tied to financing with us”, with every figure right", async (app) => {
  await app.west(); await app.reply(QUOTE.replace(LAST, "No required add-ons. This price is not tied to financing with us, a trade-in or any special program. Valid through January 8, 2027.")); await app.sees("This price has conditions", "This price depends on dealer financing."); await app.stuck();
});
example("typed-refused", "a subtotal, with every figure typed", async (app) => {
  await app.west(); await app.reply(PLAIN); await app.type(); await app.sees("The worksheet leaves out $28,545.00."); await app.offers("Add to Compare", false);
});
example("no-form", "a short reply without dollar signs", async (app) => {
  await app.west(); await app.reply("Hi, I can do 30,500 out the door on QT-17. That's 28,320 for the car, 225 doc, 1,770 tax and 185 title and registration. No add-ons, no trade or financing required.");
  await app.sees("Check which amount, if any, is the full out-the-door price."); await app.offers("Correct figures", false);
});
const NOTAX = QUOTE.replace("Sales tax $1,770\n", "").replace("$30,500", "$28,730");
example("no-sales-tax", "Oregon: one sentence is held, the other wins", async (app) => {
  await app.east(); await app.reply(NOTAX + "\nThere is no sales tax in Oregon."); await app.sees("sales tax isn’t accounted for");
  await app.reply(NOTAX + "\nNo sales tax is due in Oregon.");
  const older = app.page.locator("summary", { hasText: /^Check \d replies$/ });
  if (await older.count()) { await older.first().click(); await app.page.getByRole("checkbox").first().check(); await app.click("Use latest reply"); }
  await app.sees("Ready for your review");
});
const STOPS = {
  "2 keys included": ["Out the door $30,500", "Out the door $30,500. 2 keys included.", "Some digits are separated."],
  "a heading above the fees": ["Doc fee $225", "Dealer fees:\nDoc fee $225", "Some line items have no clear amount."],
  "the tax with its rate": ["Sales tax $1,770", "Sales tax at 6.25%: $1,770", "Check the tax calculation."],
  "a total named after what it includes": ["Out the door $30,500", "Total with tax and fees $30,500", "Check which amount, if any, is the full out-the-door price."],
};
for (const [what, [from, to, says]] of Object.entries(STOPS)) example("row-forms", what, async (app) => { await app.west(); await app.reply(swap(from, to)); await app.sees(says); await app.offers("Review price", false); });
example("row-forms", "dashes between name and amount", async (app) => {
  await app.west(); await app.reply(QUOTE.replace("Stock QT-17. Registration ZIP 85004.", "Stock QT-17\nZIP 85004").replace(/^(Selling price|Doc fee|Sales tax|Title and registration|Out the door) \$/gm, "$1 - $")); await app.sees("Printed rows add up"); await app.type(); await app.sees("The worksheet leaves out $28,320.00, $30,500.00."); await app.offers("Add to Compare", false);
});
example("zip-as-price", "the ZIP becomes an $85,004 charge", async (app) => {
  await app.west(); await app.reply(["Stock QT-17.", "Registration ZIP 85004", ...rows("QT-17", 28320).slice(1, 5), "Total $30,500", LAST].join("\n"));
  await app.sees("$85,004 difference", "$115,504"); await app.drafts("$85,004 difference");
});
example("zip-as-price", "the model year becomes the price", async (app) => {
  await app.east(); await app.reply("Good news. The OTD price for 2027 CX-5 QT-17 is attached."); await app.sees("$2,027", "$28,973 below East Mazda");
});

example("zip-as-price", "the ZIP becomes the total", async (app) => {
  await app.west(); await app.reply("Hi, QT-17 is still here.\n30,500 out the door for 85004.\nSelling price 28,320\nDoc fee 225\nSales tax 1,770\nTitle and registration 185\nNo add-ons, no financing or trade needed. Good through January 8, 2027.");
  await app.sees("The amounts differ", "$85,004", "a $54,504.00 difference"); await app.drafts("the written total is $85,004");
});
example("row-forms", "“good through January 8” counts as $8", async (app) => {
  await app.west(); await app.reply(QUOTE.replace(LAST, "No add-ons, no hidden fees, no financing or trade needed. Price is good through January 8")); await app.type(); await app.sees("The worksheet leaves out $8.00."); await app.offers("Add to Compare", false);
});
example("row-forms", "the total below “title and plates”", async (app) => {
  await app.west(); await app.reply("QT-17 is still here.\n$28,320.00 car\n$225.00 doc\n$1,770.00 tax\n$185.00 title and plates\n$30,500.00 out the door\n" + LAST); await app.sees("Check which amount, if any, is the full out-the-door price."); await app.type(); await app.sees("a match for $30,500.00"); await app.offers("Add to Compare", false);
});

// A gap that is missed or invented
example("gap-silent", "a $500 gap is no longer named", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.click("Check a quote");
  await app.page.getByRole("textbox", { name: "Dealer text", exact: true }).fill(QUOTE.replace("$30,500", "$31,000") + "\nLast week this one was $28,900."); await app.click("Check quote");
  await app.sees("The worksheet leaves out $28,900.00."); await app.lacks("$500", "$30,500");
});
example("false-gap", "“Total before tax” counts as a gap", async (app) => {
  await app.west(); await app.reply(swap("Sales tax $1,770\n", "Sales tax $1,770\n").replace("\n" + LAST, "\nTotal before tax: $28,730\n" + LAST)); await app.drafts("$28,730 difference");
});

// A wrong price wins
const wins = (total) => async (app) => { await app.sees("Ready for your review"); await app.accept(); await app.sees(total, "Lowest of 2 · West Mazda"); };
example("due-higher", "a higher amount due at signing", async (app) => { await app.east(); await app.reply(plus("Total due at signing $31,000")); await wins("$30,500")(app); });
example("extra-cost", "registration is extra", async (app) => { await app.east(); await app.reply(QUOTE.replace("Title and registration $185\n", "").replace("Out the door $30,500", "Out the door $30,315, but registration is extra.")); await wins("$30,315")(app); });
example("extra-cost", "“plus registration”, with the figures typed", async (app) => {
  await app.east(); await app.reply(QUOTE.replace("Title and registration $185\n", "").replace("Out the door $30,500", "Total $30,315 plus registration"));
  await app.type({ total: "30315", lines: [["dealer", "Doc fee", "225"], ["government", "Sales tax", "1770"]] }); await app.save(); await app.sees("Lowest of 2 · West Mazda");
});

for (const line of ["Heads up, the sales desk hasn’t approved these numbers yet.", "The car was put on hold for another customer this morning.", "This offer is void if not signed by 12/19/2026.", "A young couple bought QT-17 this morning."]) example("unread-words", line, async (app) => {
  await app.east(); await app.reply(line.startsWith("This offer") ? QUOTE.replace("Valid through January 8, 2027.", line) : plus(line)); await wins("$30,500")(app);
});
example("unread-words", "“only for financed deals”, after two choices", async (app) => {
  await app.east(); await app.reply(QUOTE.replace(LAST, "This price is only for financed deals.")); await app.sees("Cash purchase terms are unclear."); await app.type(); await app.save(); await app.sees("Lowest of 2 · West Mazda");
});
example("without", "a sentence that says cash costs more", async (app) => { await app.east(); await app.reply(swap("No dealer financing or trade-in required.", "The price goes up without dealer financing or a trade-in.")); await wins("$30,500")(app); });
example("bare-charge", "a required charge without a dollar sign", async (app) => { await app.east(); await app.reply(plus("Theft recovery 795 (required)")); await wins("$30,500")(app); });
example("bare-charge", "a row without a dollar sign that is part of the total", async (app) => {
  await app.west(); await app.reply(["Stock QT-17. Registration ZIP 85004.", "Selling price 28,320", "Doc fee 225", "Cargo tray 299", "Sales tax 1,770", "Title and registration 185", "Out the door 30,799", LAST].join("\n")); await app.sees("The amounts differ", "a $299.00 difference");
});
example("bare-charge", "a corrected total without a dollar sign", async (app) => { await app.east(); await app.reply(plus("The total should read 30,995.")); await wins("$30,500")(app); });
example("two-discounts", "two discount rows above the selling price", async (app) => {
  await app.west(); await app.reply(QUOTE.replace("Selling price $28,320", "MSRP $30,120\nLess dealer discount $1,300\nLess internet discount $500\nSelling price $28,320")); await app.sees("The amounts differ", "a $1,300.00 difference"); await app.drafts("the listed items add up to $29,200 and the written total is $30,500");
});
example("pasted-again", "an earlier price comes back in the same words", async (app) => {
  const first = QUOTE.replace("$28,320", "$29,020").replace("$30,500", "$31,200");
  await app.east(); await app.reply(first); await app.accept(); await app.reply(QUOTE); await app.accept();
  await app.reply(first); await app.sees("1 duplicate skipped", "$30,500", "Lowest of 2 · West Mazda");
});
example("extra-cost", "no sales tax on the quote, and tax due at registration", async (app) => { await app.east(); await app.reply(swap("Sales tax $1,770", "Sales tax: $0.00").replace("$30,500", "$28,730") + "\nYou will pay your state's sales tax when you register the car."); await wins("$28,730")(app); });
example("extra-cost", "tax paid later, with the fees typed", async (app) => {
  await app.east(); await app.reply("Stock QT-17.\nSelling price $28,320. We add $225 admin fee and $15 temp tag. Out the door $28,560 cash. Registration ZIP 85004.\nYou take the paperwork to the license office and pay your sales tax and plates there.\n" + LAST);
  await app.type({ total: "28560", lines: [["dealer", "Admin fee", "225"], ["government", "Temp tag", "15"]] }); await app.save(); await app.sees("$28,560", "Lowest of 2 · West Mazda");
});
example("crossed-out", "a whole sheet the dealer crossed out", async (app) => { await app.east(); await app.mail("crossed_out"); await wins("$29,500")(app); });
example("crossed-out", "a banner with a loan condition", async (app) => { await app.east(); await app.mail("banner"); await app.lacks("picture"); await wins("$30,500")(app); });
example("cannot-answer", "no letter for a reply that is ready", async (app) => { await app.west(); await app.reply(QUOTE); await app.sees("Ready for your review"); await app.offers("Review follow-up", false); await app.offers("Write to this dealer", false); await app.offers("Ask the dealer first", false); });

// Attachments. The mails come from make_pdf_mails.mjs.
example("pdf-note", "a note typed onto the PDF", async (app) => {
  await app.east(); await app.mail("pdf_typed_note"); await app.attachments(); if (app.text.includes("900")) throw new Different("the note is in the text now.");
  await app.saveText(); await wins("$30,500")(app);
});
example("newer-in-mail", "the mail names a newer total than the file", async (app) => {
  await app.east(); await app.mail("pdf_newer_total_in_mail"); await app.attachments(); await app.saveText(); await wins("$30,500")(app);
});
example("other-model", "the file is about a CX-30", async (app) => {
  await app.east(); await app.mail("pdf_other_car"); await app.attachments(); if (!app.text.includes("CX-30")) throw new Error("the file was not read"); await app.saveText(); await wins("$27,312.50")(app);
});
example("see-attached", "“see attached”, pasted as text", async (app) => {
  await app.west(); await app.reply("See attached for the numbers on QT-17."); await app.sees("A few details are missing"); await app.offers("Review attachments", false); await app.drafts("Could you send the itemized cash out-the-door price for vehicle QT-17?");
});
for (const [file, what] of [["two_pages", "one worksheet in two files"], ["towing_flyer", "a quote and a flyer"]]) example("two-files", what, async (app) => {
  await app.west(); await app.mail("pdf_" + file); await app.attachments(); await app.saveText(); await app.sees("Check separate prices"); await app.offers("Review follow-up", false);
});
example("two-files", "a quote and a list with “Theft package 900”", async (app) => {
  await app.east(); await app.mail("pdf_addendum"); await app.attachments(); await app.saveText(); await wins("$30,500")(app);
});
example("pdf-pictures", "a searchable scan", async (app) => {
  await app.west(); await app.mail("pdf_searchable_scan"); await app.attachments(true); await app.saveText(); await app.sees("The amounts differ", "a $2,180.00 difference"); await app.drafts("the listed items add up to $32,680 and the written total is $30,500");
});
for (const [file, what] of [["colour_bar", "selectable text under a colour bar"], ["car_photo", "selectable text beside a picture"]]) example("pdf-pictures", what, async (app) => {
  await app.west(); await app.mail("pdf_" + file); await app.attachments(true); await app.sees("Couldn’t read every PDF page. Nothing was imported."); if (app.text) throw new Different("the text was read now.");
});

// Holds and decisions
example("hold-missed", "“QT-17 sold this morning” from a colleague", async (app) => {
  await app.east(); await app.reply(QUOTE); await app.accept(); await app.mail("colleague_sold"); await app.sees("One message needs a closer look.", "Lowest of 2 · West Mazda");
});
example("hold-missed", "a second mail from a salesperson you filed", async (app) => {
  await app.east(); await app.mail("salesperson_1"); await app.click("Review held mail"); await app.dialog.getByRole("checkbox").check(); await app.click("File for review"); await app.closed(); await app.accept();
  await app.mail("salesperson_2"); await app.sees("One message needs a closer look.", "$30,500", "Lowest of 2 · West Mazda");
});
const latest = async (app) => { const older = app.page.locator("details", { has: app.page.locator("summary", { hasText: /^Check \d replies$/ }) }).first(); await older.locator("summary").first().click(); await older.getByRole("checkbox").check(); await app.click("Use latest reply"); await app.page.waitForTimeout(700); };
example("hold-lifted", "a sold car comes back when you accept another", async (app) => {
  await app.start(); await app.add("West Mazda", "QT-22", "fleet@westmazda.example"); await app.closed(); await app.record(); await app.reply(rows("QT-22", 27400).join("\n")); await app.accept();
  await app.add("West Mazda", "QT-17", "west@dealer.example"); await app.closed(); await app.record();
  await app.reply("Quick update: stock QT-22 has been sold. I will send you the numbers for the other one today."); await app.sees("No current cash offers yet");
  await app.reply(QUOTE); await latest(app); await app.accept(); await app.sees("$29,580", "Lowest of 2 · West Mazda");
});
example("locked-car", "“sold, but we have another one”", async (app) => {
  await app.west(); await app.reply("I am sorry, stock QT-17 has been sold."); await app.click("Retire offer"); await app.click("Retire and stop"); await app.closed();
  await app.reply(rows("QT-22", 27400).join("\n")); await app.go("/"); await app.garage("West Mazda", "QT-22", rows("QT-22", 27400).join("\n"));
  await app.sees("QT-22 is out of the ranking."); await app.go("/inbox"); await app.lacks("Stock QT-22. Registration ZIP 85004."); await app.offers("Keep current terms", false); await app.offers("Review price", false);
});
example("keep-undo", "one wrong click brings the old price back", async (app) => {
  await app.east(); await app.reply(QUOTE); await app.accept();
  await app.reply("The number I sent you for stock QT-17 was wrong, sorry. This replaces it:\n" + QUOTE.replace("$28,320", "$29,720").replace("$30,500", "$31,900")); await app.sees("$1,400 higher than this dealer’s previous $30,500 cash quote.");
  await app.click("Keep current terms"); await app.lacks("Your saved price is $30,500"); await app.click("No change to the offer"); await app.closed(); await app.sees("$30,500", "Lowest of 2 · West Mazda"); await app.offers("Review again", false);
});
example("same-car-twice", "the same car under two addresses", async (app) => {
  await app.east(); await app.reply(QUOTE); await app.accept(); await app.add("West Mazda", "QT-17", "sam@westmazda.example"); await app.closed();
  await app.reply("Stock QT-17 is sold."); await app.click("Retire offer"); await app.click("Retire and stop"); await app.closed(); await app.sees("$30,500", "Lowest of 2 · West Mazda");
});
example("undated", "a mail from October wins, and the price window does not name its date", async (app) => {
  await app.east(); await app.mail("october"); await app.click("Review price"); await app.sees("No expiry recorded"); await app.lacks("Oct 1", "October");
  await app.dialog.getByRole("checkbox").check(); await app.click("Add to Compare"); await app.closed(); await app.sees("$30,500", "Lowest of 2 · West Mazda");
});
example("saved-offers", "a price on hold while the price check is unreachable", async (app) => {
  await app.east(); await app.reply(QUOTE); await app.accept(); await app.reply("Sorry, stock QT-17 sold this morning."); await app.sees("This offer may be gone"); await app.lacks("Lowest of 2 · West Mazda");
  await app.page.route((url) => url.pathname.startsWith("/api/"), (route) => route.abort()); await app.go("/"); await app.sees("Saved offers");
  const offer = app.page.locator("details.card", { hasText: "West Mazda" }).first(); await offer.locator("summary").first().click(); await app.sees("$30,500", "Expires Jan 8, 2027"); const text = flat(await offer.innerText());
  if (/on hold|newer reply|sold|waiting|paused/i.test(text)) throw new Different(`it says: ${text.slice(0, 260)}`);
});
example("brief-winner", "the brief names a car it does not list", async (app) => {
  await app.west(); await app.reply(QUOTE); await app.accept(); await app.go("/"); await app.garage("Airport Mazda", "AP-90", rows("AP-90", 27320).join("\n"), "2026 Mazda CX-5 Preferred AWD");
  await app.go("/inbox"); await app.click("View brief"); await app.sees("$29,500 · Airport Mazda", "1 DEALER"); await app.lacks("AP-90");
});
const between = (text, a, b) => text.slice(Math.max(0, text.indexOf(a)), text.indexOf(b) > 0 ? text.indexOf(b) : undefined);
example("notices-vanish", "a third offer hides the tax notice", async (app) => {
  const sheet = (stock, selling, tax) => rows(stock, selling).join("\n").replace("$1,770", "$" + tax.toLocaleString("en-US")).replace(/Out the door .*/, "Out the door $" + (selling + 410 + tax).toLocaleString("en-US"));
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.garage("West Mazda", "QT-17", sheet("QT-17", 28320, 1770)); await app.garage("East Mazda", "BB210", sheet("BB210", 28000, 2250));
  await app.sees("Sales tax changes the order"); await app.garage("North Mazda", "CC310", sheet("CC310", 28380, 1773)); await app.lacks("Sales tax changes the order");
});

// Screens and stored data
example("two-logs", "Overview asks for a quote that the inbox has requested", async (app) => {
  await app.west(); await app.sees("Waiting for the dealer"); await app.go("/"); await app.sees("Request a written quote");
});
example("small-things", "after Stop seller it still waits for the dealer", async (app) => {
  await app.west(); await app.click("Stop seller"); await app.click("Confirm stop"); await app.closed(); await app.sees("Waiting for the dealer"); await app.lacks("Contact with this dealer has ended."); await app.offers("Stop seller", false);
});
example("budget-price", "your private budget as the price", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.click("New purchase"); const form = app.dialog;
  await form.getByLabel("Purchase name", { exact: true }).fill("Family SUV"); await form.getByLabel(/budget/i).first().fill("33017"); await app.click("Create purchase"); await app.page.waitForTimeout(700);
  if (await app.page.getByRole("dialog").count()) await app.page.keyboard.press("Escape"); await app.go("/financing");
  const price = await app.page.getByLabel("Out-the-door price", { exact: true }).inputValue(); if (!/33,?017/.test(price)) throw new Different(`the price field says “${price}”.`);
});
example("small-things", "printing with an offer open names every dealer", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.garage("West Mazda", "QT-17", QUOTE); await app.garage("East Mazda", "QT-22", rows("QT-22", 28820).join("\n"));
  await app.page.getByRole("button", { name: /^Review .*(QT-17|West Mazda)/ }).first().click(); await app.dialog.waitFor(); await app.page.emulateMedia({ media: "print" });
  const paper = await app.page.evaluate(() => document.body.innerText); if (!paper.includes("East Mazda")) throw new Different("East Mazda is not on the paper.");
});
example("small-things", "the name breaks at 1280 pixels", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.page.waitForTimeout(500);
  const lines = await app.page.locator(".wordmark").first().evaluate((name) => { const box = document.createRange(); box.selectNodeContents([...name.childNodes].find((node) => node.nodeType === 3)); return new Set([...box.getClientRects()].map((r) => Math.round(r.top))).size; });
  if (lines < 2) throw new Different("the name is on one line.");
}, { viewport: { width: 1280, height: 900 } });
example("loan-row", "typing 1 turns 59 into 591", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/financing/contract"); await app.click("Start blank"); const first = app.page.getByLabel("Payment count 1", { exact: true });
  await first.fill("59"); await app.click("Add payment group"); await app.page.waitForTimeout(300); await app.page.keyboard.type("1"); const now = await first.inputValue(); if (now !== "591") throw new Different(`the first count says ${now}.`);
});
example("small-things", "the CSV holds '-500 as text", async (app) => {
  await app.page.goto(require("./app.cjs").SITE + "/"); await app.click("New purchase"); await app.dialog.getByLabel("Purchase name", { exact: true }).fill("CX-5"); await app.click("Create purchase"); await app.page.waitForTimeout(700);
  if (await app.page.getByRole("dialog").count()) { await app.page.keyboard.press("Escape"); await app.closed(); }
  await app.click("Add offer"); const form = app.dialog; await form.getByLabel("Dealer name").fill("West Mazda"); await form.getByLabel("Vehicle", { exact: true }).fill(CAR); await form.getByLabel("VIN or stock number (optional)").fill("QT-17");
  await app.click("Written quote"); await form.locator("textarea:visible").first().fill(QUOTE); await form.getByRole("button", { name: /^(Find figures|Check quote)$/ }).click(); await app.click("Use these figures"); await form.getByLabel(/Listed price|Advertised price/).first().fill("31000");
  await form.getByRole("checkbox", { name: /I reviewed/ }).check(); await form.getByRole("button", { name: /^Save/ }).last().click(); await app.closed(); await app.page.getByRole("link", { name: "Compare", exact: true }).click(); await app.page.waitForTimeout(900);
  const [file] = await Promise.all([app.page.waitForEvent("download"), app.click("Export CSV")]); const text = require("fs").readFileSync(await file.path(), "utf8"); if (!text.includes("'-500")) throw new Different("there is no '-500 in the file.");
});

module.exports = { examples, flat, between, CAR };
if (require.main === module) (async () => {
  const wanted = process.argv.slice(2);
  for (const each of wanted) if (!examples.some(({ name }) => name === each || ids[name] === each)) console.log(`No example for ${each}. Follow “To repeat it” in the finding.`);
  const today = await backendDay();
  if (today !== DAY) {
    console.log(today ? `NOT RUN: the backend takes ${today} for today, and the quotes here end in January 2027. Start it with scripts/backend.py.` : "NOT RUN: start the backend and the frontend first.");
    process.exitCode = 1; return;
  }
  const chosen = examples.filter(({ name }) => !wanted.length || wanted.includes(name) || wanted.includes(ids[name]));
  let same = 0, other = 0, stopped = 0, failed = 0;
  for (const { name, what, run, options } of chosen) {
    const app = await App.open(options);
    const title = `${(ids[name] || "").padEnd(4)}${name}: ${what}`;
    try { await run(app); same++; console.log("as reported  " + title); }
    catch (error) {
      if (error instanceof Different) { other++; console.log("DIFFERENT    " + title + "\n             " + error.message); }
      else {
        const screen = await app.screen().catch(() => ""), step = error.message.split("\n").find((line) => line.includes("waiting for"))?.replace(/\u001b\[\d+m/g, "").trim() ?? error.message.split("\n")[0];
        if (screen && /Timeout/.test(error.message)) { stopped++; console.log("STOPPED      " + title + "\n             " + step.slice(0, 160) + ". It says: " + screen.slice(Math.max(0, screen.indexOf("DEALER REPLY"))).slice(0, 220)); }
        else { failed++; console.log("NOT RUN      " + title + "\n             " + error.message.split("\n")[0].slice(0, 300)); }
      }
    }
    if (process.env.SHOTS) await app.page.screenshot({ path: `${process.env.SHOTS}/${name}-${same + other + stopped + failed}.png`, fullPage: true }).catch(() => {});
    await app.close();
  }
  console.log(`\n${same} as reported, ${other} different, ${stopped} stopped early, ${failed} not run`);
  process.exitCode = failed ? 1 : 0;
})();
