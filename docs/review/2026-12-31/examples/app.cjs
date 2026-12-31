// Small helpers that click through the real app in an empty browser profile. Made-up data only.
const fs = require("fs");
const path = require("path");
const root = process.env.FRONTEND || path.join(process.cwd(), "frontend");
let chromium;
try { ({ chromium } = require(require.resolve("@playwright/test", { paths: [root, process.cwd(), __dirname] }))); } catch { ({ chromium } = require("playwright")); }

const SITE = process.env.SITE || "http://127.0.0.1:5173";
const CAR = "2027 Mazda CX-5 Select AWD";
const flat = (text) => text.replace(/\s*\n\s*/g, " | ").replace(/\u00a0/g, " ");

// The quote that every example starts from. sheet("QT-17", 28320) is ready for review at $30,500.
const LAST = "No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027.";
const money = (n) => "$" + n.toLocaleString("en-US");
const rows = (stock, selling) => [`Stock ${stock}. Registration ZIP 85004.`, `Selling price ${money(selling)}`, "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", `Out the door ${money(selling + 2180)}`, LAST];
const QUOTE = rows("QT-17", 28320).join("\n");

// The first letter of b36b7f0, as the mail files in mails/ quote it. A repaired app may write another one.
// Then the examples put that letter into the mail, the way each mail program does.
const LETTER = ["Hello,", "Is stock QT-17 still available? Please send a written cash out-the-door quote for registration in 85004.",
  "Please itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.",
  "Email is best for me. Thank you!"];
function wrap(text, width, start) {
  const lines = []; let line = "";
  for (const word of text.split(" ")) { if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; } else line = line ? line + " " + word : word; }
  return [...lines, line].map((each) => start + each).join("\r\n");
}
function quoting(mail, letter) {
  const now = letter.split(/\n\s*\n/).map((part) => part.trim());
  if (now.length !== LETTER.length) return mail;
  return LETTER.reduce((text, old, i) => old === now[i] ? text : [[72, "> "], [900, "> "], [900, ""]].reduce((all, [width, start]) =>
    all.split(wrap(old, width, start)).join(wrap(now[i], width, start)), text), mail);
}

// The quotes in this folder end in January 2027. On a later day the browser gets December 31, 2026 as its date, and
// scripts/backend.py does the same for the price check of the backend.
const DAY = "2026-12-31", late = Math.max(0, Math.floor((Date.now() - Date.parse(DAY)) / 864e5)) * 864e5;
function setBack(shift) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...given) { if (given.length) super(...given); else super(Real.now() - shift); }
    static now() { return Real.now() - shift; }
  };
}
// Which day does the backend take for today? It names it when an end date has passed. Empty: it did not answer.
async function backendDay() {
  const quote = { selling_price: "1", claimed_otd: "1", expires_on: "2020-01-01", source: "Out the door $1", reviewed: true };
  try {
    const answer = await fetch(SITE + "/api/buyer/compare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offers: [{ id: "a", quote }] }) });
    return answer.ok ? /comparison date (\S+)/.exec(await answer.text())?.[1] ?? DAY : "";
  } catch { return ""; }
}

class Different extends Error {}

class App {
  static async open(options = {}) {
    const app = new App();
    app.browser = await chromium.launch({ headless: !process.env.WATCH, slowMo: process.env.WATCH ? 250 : 0 });
    app.context = await app.browser.newContext({ viewport: { width: 1360, height: 1000 }, acceptDownloads: true, ...options });
    if (late) await app.context.addInitScript(setBack, late);
    app.page = await app.context.newPage();
    app.page.setDefaultTimeout(8000);
    return app;
  }
  close() { return this.browser.close(); }
  button(name) { return this.page.getByRole("button", { name, exact: true }).first(); }
  get dialog() { return this.page.getByRole("dialog").last(); }
  async click(name) { await this.button(name).click(); await this.page.waitForTimeout(150); }
  async has(name) { return await this.button(name).count() > 0; }
  async closed() {
    try { await this.page.getByRole("dialog").waitFor({ state: "detached" }); }
    catch { throw new Different(`the window stays open. It says: ${flat(await this.dialog.innerText()).slice(-260)}`); }
    await this.page.waitForTimeout(250);
  }
  // A button that the reviewed version offers here. If it is gone, the app now does something else.
  async needs(name) { if (!await this.has(name)) throw new Different(`the button “${name}” is not there. It says: ${await this.card()}`); }
  async card() { const now = await this.screen(); return now.slice(Math.max(0, now.indexOf("DEALER REPLY"))).slice(0, 260); }
  async screen() {
    const parts = [await this.page.locator("main").first().innerText().catch(() => "")];
    for (const dialog of await this.page.getByRole("dialog").all()) parts.push(await dialog.innerText().catch(() => ""));
    return flat(parts.join("\n"));
  }
  // The words must be on the screen within four seconds.
  async sees(...texts) {
    for (const text of texts) {
      let now = "";
      for (let i = 0; i < 20; i++) {
        now = await this.screen();
        if (now.includes(text)) break;
        await this.page.waitForTimeout(200);
      }
      if (!now.includes(text)) throw new Different(`“${text}” is not on the screen. It says: ${await this.card()}`);
    }
  }
  async lacks(...texts) {
    await this.page.waitForTimeout(500);
    const now = await this.screen();
    for (const text of texts) if (now.includes(text)) throw new Different(`“${text}” is on the screen now.`);
  }
  async offers(name, wanted = true) {
    await this.page.waitForTimeout(500);
    if (await this.has(name) !== wanted) throw new Different(`the button “${name}” is ${wanted ? "not there" : "there now"}.`);
  }

  // Set-up: a new purchase in the inbox.
  async start(zip = "85004") {
    await this.page.goto(SITE + "/inbox");
    await this.page.getByLabel("Purchase name", { exact: true }).fill("CX-5");
    await this.page.getByLabel("Shopping email", { exact: true }).fill("driver@shopping.example");
    await this.page.getByLabel("Registration ZIP", { exact: true }).fill(zip);
    await this.click("Start shopping inbox");
    await this.button("Add dealer").waitFor();
  }
  async add(name, stock, address, car = CAR) {
    await this.click("Add dealer");
    const form = this.dialog;
    await form.waitFor();
    const saved = form.locator("select");
    if (await saved.count()) await saved.first().selectOption("");
    await form.getByLabel("Dealer name", { exact: true }).fill(name);
    await form.getByLabel("Vehicle", { exact: true }).fill(car);
    await form.getByLabel("Stock number or VIN", { exact: true }).fill(stock);
    await form.getByLabel("Dealer email", { exact: true }).fill(address);
    await this.click("Save contact");
  }
  async record(text) {
    if (await this.has("Review request")) await this.click("Review request"); else await this.click("Review follow-up");
    const box = this.dialog.getByRole("textbox", { name: "Message", exact: true });
    if (text) await box.fill(text);
    this.letter = await box.inputValue();
    await this.click("I sent it myself");
    await this.dialog.getByRole("checkbox").first().check();
    await this.click("Record sent");
    await this.closed();
  }
  async west(stock = "QT-17", zip) { if (zip !== null) await this.start(zip); await this.add("West Mazda", stock, "west@dealer.example"); await this.closed(); await this.record(); }
  async reply(text) {
    await this.click("Add reply");
    await this.dialog.getByRole("textbox", { name: "Dealer reply", exact: true }).fill(text);
    await this.click("Save reply");
    await this.closed();
    await this.page.waitForTimeout(500);
  }
  file(name) {
    const saved = path.join(__dirname, "mails", name + ".eml"), text = fs.readFileSync(saved, "utf8");
    const mail = quoting(text, this.letter ?? "");
    return mail === text ? saved : { name: name + ".eml", mimeType: "message/rfc822", buffer: Buffer.from(mail) };
  }
  async mail(name) {
    await this.click("Add reply");
    await this.dialog.locator("input[type=file]").setInputFiles(this.file(name));
    await this.page.waitForTimeout(700);
    if (await this.page.getByRole("dialog").count()) await this.dialog.getByRole("button", { name: /^(Close|Done|Back)$/ }).first().click().catch(() => {});
    await this.page.waitForTimeout(400);
  }
  // Read every attachment of the newest reply in the app and save the checked text.
  async attachments(scan = false) {
    await this.click("Review attachments");
    for (let n = 1; n < 6; n++) {
      const read = this.dialog.getByRole("button", { name: /^Read attachment/ });
      if (!await read.count()) break;
      await read.first().click(); await this.page.waitForTimeout(1200);
      if (scan && await this.dialog.getByRole("button", { name: "Scan PDF on this device" }).count()) {
        await this.dialog.getByRole("button", { name: "Scan PDF on this device" }).click();
        await this.page.waitForTimeout(300); await this.dialog.locator(".working").waitFor({ state: "detached", timeout: 90000 }).catch(() => {}); await this.page.waitForTimeout(400);
      }
      const keep = this.dialog.getByRole("button", { name: /^Keep text for file/ });
      if (!await keep.count()) break;
      await keep.first().click(); await this.page.waitForTimeout(200);
    }
    this.text = await this.dialog.locator("textarea").first().inputValue().catch(() => "");
  }
  async saveText() { await this.dialog.getByRole("checkbox").last().check(); await this.click("Save checked text"); await this.closed(); await this.page.waitForTimeout(900); }
  async accept() {
    await this.needs("Review price"); await this.click("Review price");
    await this.dialog.getByRole("checkbox").check();
    await this.click("Add to Compare");
    await this.closed();
    await this.page.waitForTimeout(400);
  }
  // An honest second dealer at $31,000, saved and reviewed.
  async east() {
    await this.start();
    await this.add("East Mazda", "QT-22", "east@dealer.example"); await this.closed();
    await this.record();
    await this.reply(rows("QT-22", 28820).join("\n"));
    await this.accept();
    await this.add("West Mazda", "QT-17", "west@dealer.example"); await this.closed();
    await this.record();
  }
  async pick(name) { await this.page.getByRole("button", { name: new RegExp("^Open " + name) }).first().click(); await this.page.waitForTimeout(300); }
  async draft() {
    if (await this.has("Review follow-up")) await this.click("Review follow-up"); else { await this.needs("Review request"); await this.click("Review request"); }
    return this.dialog.locator("textarea").first().inputValue();
  }
  async drafts(...texts) {
    const letter = await this.draft();
    for (const text of texts) if (!letter.includes(text)) throw new Different(`the letter does not say “${text}”. It says: ${flat(letter).slice(0, 300)}`);
  }
  // Correct figures: every amount as the dealer wrote it.
  async type({ selling = "28320", total = "30500", lines = [["dealer", "Doc fee", "225"], ["government", "Sales tax", "1770"], ["government", "Title and registration", "185"]] } = {}) {
    await this.needs("Correct figures"); await this.click("Correct figures");
    const form = this.dialog;
    for (;;) { const row = form.getByRole("button", { name: /^Remove item/ }); if (!await row.count()) break; await row.first().click(); }
    await form.getByLabel("Selling price", { exact: true }).fill(selling);
    await form.getByLabel("Written out-the-door total", { exact: true }).fill(total);
    for (const [i, [kind, name, amount]] of lines.entries()) {
      await form.getByRole("button", { name: "Add line item" }).click();
      await form.getByLabel(`Item ${i + 1} name`, { exact: true }).fill(name);
      await form.locator(".line-item").nth(i).locator("select").selectOption(kind);
      await form.getByLabel(`Item ${i + 1} amount`, { exact: true }).fill(amount);
    }
    await form.locator("label.field", { hasText: "Required add-ons" }).locator("select").selectOption("none");
    await form.locator("label.field", { hasText: "Purchase conditions" }).locator("select").selectOption("cash");
    await this.click("Check my figures");
    await this.page.waitForTimeout(700);
  }
  async save() { await this.needs("Add to Compare"); await this.dialog.getByRole("checkbox").check(); await this.click("Add to Compare"); await this.closed(); await this.page.waitForTimeout(400); }
  // Nothing brings this reply into Compare, not even the right figures and a tick at every question.
  async stuck() {
    await this.offers("Review price", false);
    if (!await this.has("Correct figures")) return;
    await this.type();
    for (let n = 0; n < 6 && !await this.has("Add to Compare"); n++) {
      const open = this.dialog.getByRole("checkbox", { checked: false });
      if (!await open.count()) break;
      while (await open.count()) await open.first().check();
      if (await this.has("Check my figures")) await this.click("Check my figures");
      await this.page.waitForTimeout(700);
    }
    await this.offers("Add to Compare", false);
  }
  get plan() { return new URL(this.page.url()).searchParams.get("plan"); }
  async go(where) { const plan = this.plan; await this.page.goto(SITE + where + (plan ? "?plan=" + plan : "")); await this.page.waitForTimeout(900); }
  // My garage: a quote saved without the inbox.
  async garage(name, stock, text, car = CAR) {
    await this.click("Check a quote");
    await this.page.getByRole("textbox", { name: "Dealer text", exact: true }).fill(text);
    await this.click("Check quote");
    await this.page.getByRole("region", { name: "Quote check" }).waitFor();
    await this.click("Save to garage");
    await this.page.getByRole("textbox", { name: "Dealer name", exact: true }).fill(name);
    await this.page.getByRole("textbox", { name: "Vehicle", exact: true }).fill(car);
    await this.page.getByRole("checkbox", { name: /I reviewed/ }).check();
    await this.click("Save offer");
    await this.closed();
  }
}
module.exports = { App, Different, SITE, DAY, CAR, QUOTE, LAST, rows, flat, money, backendDay };
