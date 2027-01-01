import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { cashQuestion, printedQuestion, suggestedDraft } from "../src/shopping/requests";
import type { Quote } from "../src/garage/model";
import { printedCashVisit } from "./inspection";
import { cashConversation } from "./shoppingInbox";

function dealerText(reference: string, total: number) {
  return [
    "Stock " + reference + ". Registration ZIP 85004.", "Selling price $" + (total - 2180).toLocaleString("en-US"),
    "Doc fee $225", "Sales tax $1,770", "Title and registration $185",
    "Out the door $" + total.toLocaleString("en-US"), "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
}

export function revisedPrice(version: number) {
  const updated = "2026-12-31T12:00:00Z";
  const vehicle = "2027 Alder Cove";
  function car(dealer: string, reference: string, price: number) {
    return { dealer, vehicle, color: "", miles_away: null, url: "", notes: "", history: [], updated,
      offer: { id: dealer, reference, advertised_price: null, quote: {
        selling_price: String(price - 2180), claimed_otd: String(price), charges: [
          { kind: "dealer", name: "Doc fee", amount: "225" },
          { kind: "government", name: "Sales tax", amount: "1770" },
          { kind: "government", name: "Title and registration", amount: "185" },
        ], addons: "none", terms: "cash", expires_on: null, source: dealerText(reference, price), reviewed: true,
      } } };
  }
  const sender = "west@dealer.example";
  const prior = dealerText("QT-17", 30500);
  const common = { sender, subject: "Private revision", receivedAt: updated, attachments: 0 };
  const messages = [
    { ...common, id: crypto.randomUUID(), body: dealerText("QT-17", 31500), decision: "pending" },
    { ...common, id: crypto.randomUUID(), body: prior, decision: "applied",
      ...(version === 11 && { alternative: prior + "\nEarlier message", versionsCheckedAt: updated }) },
  ];
  const shopping = { mode: "manual", address: "buyer@shop.example", zip: "85004", phase: "active", held: [],
    threads: [{ listingId: "West", recipient: sender, dealer: "West", vehicle, reference: "QT-17", closed: false, messages, outgoing: [] }] };
  return JSON.stringify({ format: "out-the-door", version, plan: {
    id: crypto.randomUUID(), name: "Two dealers", revision: 3, updated, location: "", budget: null, scenarios: [],
    listings: [car("West", "QT-17", 30500), car("East", "QT-22", 31000)], shopping,
  } });
}

// For controls exercising a different policy, save the complete source
// used by the app. In the v11 fixture the alternative adds a full final line.
export function approvedText(mail: { subject: string; body: string; alternative?: string }) {
  return [mail.subject, mail.alternative ?? mail.body].filter(Boolean).join("\n\n");
}

export function legacyAttachment() {
  const backup = JSON.parse(revisedPrice(10));
  const thread = backup.plan.shopping.threads[0];
  const mail = thread.messages[1];
  thread.messages = [mail];
  mail.subject = "Price for QT-17";
  mail.attachments = 1;
  mail.fileReview = { text: mail.body, at: mail.receivedAt };
  mail.body = "Worksheet attached.";
  return { backup, mail };
}

function confirmedPrice(kind: "answer" | "terms") {
  const cash = kind === "terms";
  const backup = JSON.parse(revisedPrice(cash ? 13 : 10));
  const thread = backup.plan.shopping.threads[0];
  const [answer, sheet] = thread.messages;
  const quote = backup.plan.listings[0].offer.quote;
  sheet.subject = "";
  sheet.byHand = true;
  const zip = backup.plan.shopping.zip;
  if (cash) {
    quote.expires_on = "2097-01-08";
    sheet.body = sheet.body.replace("No dealer financing or trade-in required.", "This is our cash price. Valid through January 8, 2097.");
  } else sheet.body = sheet.body.replace("Out the door", "Grand total");
  quote.source = sheet.body;
  const question = cash ? cashQuestion("$30,500", thread.reference, zip, quote.expires_on)
    : printedQuestion("$30,500", thread.reference, zip);
  const draft = suggestedDraft({ ...thread, messages: [sheet] }, backup.plan.shopping.zip, question);
  thread.outgoing.push({ ...draft, id: crypto.randomUUID(), status: "recorded", at: "2026-12-31T12:06:00Z" });
  thread.messages[0] = {
    ...answer, subject: "", byHand: true, receivedAt: "2026-12-31T12:09:00Z", decision: "applied",
    confirmationOf: sheet.id, body: cash ? "No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2097."
      : "Yes, $30,500 is the cash out-the-door price for stock QT-17. All fees included.",
  };
  return JSON.stringify(backup);
}

export async function restoredConfirmation(page: Page, offline: boolean, changed: boolean) {
  const saved = JSON.parse(confirmedPrice("terms"));
  const [reply, sheet] = saved.plan.shopping.threads[0].messages;
  if (changed) reply.body = reply.body.replace("January 8", "January 9");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const panel = page.getByRole("dialog").last();
  await click(offline ? "My garage" : "Restore a backup");
  await panel.locator("input[type=file]").setInputFiles({
    name: "answers.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)),
  });
  await click("Restore a copy");
  await expect(panel).toHaveCount(0);
  if (!offline) {
    await page.reload();
    const board = page.locator(".mail-comparison");
    if (changed) {
      await expect(board).toContainText("$31,000");
      await expect(board).not.toContainText("$30,500");
      await expect(page.locator(".mail-focus")).toContainText("Check saved price");
    } else {
      await expect(board).toContainText("$30,500");
      await page.getByText("Dealer confirmation", { exact: true }).click();
      await expect(page.locator(".mail-focus")).toContainText(reply.body);
    }
  }
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: changed ? /East · \$31,000/ : /\$500 less at West/ })).toBeVisible();
  await nav.getByRole("link", { name: "Financing", exact: true }).click();
  const selector = page.getByRole("combobox", { name: "Start with a price" });
  await expect(selector).toHaveValue(changed ? "East" : "West");
  if (changed) await expect(selector).not.toContainText("West");
  if (offline) {
    const download = page.waitForEvent("download");
    await click("Save copy");
    const file = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(file.version).toBe(13);
    expect(file.plan.listings[0].offer.quote.source).toEqual(sheet.body);
    expect(file.plan.shopping.threads[0].messages[0].body).toEqual(reply.body);
  }
}

function subjectPrice() {
  const backup = JSON.parse(revisedPrice(10));
  const previous = backup.plan.shopping.threads[0].messages[1];
  previous.subject = "Requested worksheet for QT-17";
  backup.plan.listings[0].offer.quote.source = approvedText(previous);
  return JSON.stringify(backup);
}

export async function omittedPrice(page: Page, version: number | "answer" | "terms" | "subject" | "renewed", offline: boolean) {
  const modal = page.getByRole("dialog").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const offer = (name: string) => page.getByRole("button", { name: new RegExp("^Review " + name) });
  const west = offer("West");
  async function restore(copy: string, omit: boolean) {
    await button(offline || !omit ? "My garage" : "Restore a backup").click();
    await modal.locator("input[type=file]").setInputFiles({
      name: "purchase.json", mimeType: "application/json", buffer: Buffer.from(copy),
    });
    await expect(modal.getByRole("button", { name: "Restore a copy" })).toBeVisible();
    if (omit) await modal.getByRole("checkbox", { name: /Include shopping inbox/ }).uncheck();
    const warning = modal.getByRole("status").filter({ hasText: "Check the original mail" });
    await expect(warning).toContainText("West · QT-17");
    await expect(warning).not.toContainText(/East|31,500|Private revision|@/);
    await button("Restore a copy").click();
    await expect(modal).toHaveCount(0);
    await expect(west).toContainText("New quote needed");
    await expect(offer("East")).not.toContainText("New quote needed");
    await west.click();
    await expect(modal).toContainText("New written quote needed");
    await expect(modal).not.toContainText(/31,500|Private revision|Review and confirm|Draft message|Dealer visit sheet/);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
  }
  const original = version === "subject" || version === "renewed" ? subjectPrice()
    : typeof version === "string" ? confirmedPrice(version) : revisedPrice(version);
  await restore(original, true);
  if (!offline) {
    await page.reload();
    await expect(west).toContainText("New quote needed");
    await button("My garage").click();
  }
  const download = page.waitForEvent("download");
  if (offline) await button("Save copy").click();
  else await modal.getByRole("button", { name: /^Download backup for / }).first().click();
  const file = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(file).version).toBe(12);
  expect(file).not.toMatch(/@|31,500|31500|Private revision|shopping|All fees included|Does the printed|Good through|special eligibility/);
  await page.reload();
  await restore(file, false);
  await offer("East").click();
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const print = await printedCashVisit(page, "QT-22");
  expect(print).toContain("31,000");
  expect(print).not.toMatch(/QT-17|West|30,500|31,500|Private revision/);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: /East · \$31,000/ })).toBeVisible();
  const difference = page.getByRole("region", { name: "Price difference" });
  await expect(difference).toHaveCount(0);
  await page.getByRole("region", { name: "Missing dealer update" }).getByRole("button", { name: "Add current quote" }).click();
  const text = modal.getByRole("textbox", { name: "Dealer text", exact: true });
  await expect(text).toBeEmpty();
  const old = dealerText("QT-17", 30500);
  const reused = version === "subject" ? [old, "Hello!\n" + old + "\nThanks, Sam"] :
    typeof version === "number" ? [old] : [];
  const current = version === "renewed" ? old.replace("Out the door", "We confirm the cash out-the-door price is")
    : dealerText("QT-17", 31500);
  for (const worksheet of [...reused, current]) {
    await text.fill(worksheet);
    await button("Find figures").click();
    await button("Use these figures").click();
    await expect(button("Save revision")).toBeDisabled();
    await modal.getByRole("checkbox", { name: /after the missing update/ }).check();
    await button("Save revision").click();
    if (worksheet !== current) await expect(modal.getByRole("alert")).toContainText("new written quote");
  }
  await expect(modal).toHaveCount(0);
  const gap = version === "renewed" ? "$500 less at West" : "$500 less at East";
  await expect(difference).toContainText(gap);
  if (!offline) await page.reload();
  await expect(difference).toContainText(gap);
  await expect(page.getByRole("region", { name: "Missing dealer update" })).toHaveCount(0);
}

export async function restoreStopped(page: Page, offline: boolean) {
  const original = JSON.parse(revisedPrice(10));
  const seller = original.plan.shopping.threads[0];
  seller.messages = [];
  seller.closed = true;
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const modal = page.getByRole("dialog").last();
  await button(offline ? "My garage" : "Restore a backup").click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "stopped.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(original)),
  });
  await modal.getByRole("checkbox", { name: /Include shopping inbox/ }).uncheck();
  await expect(modal).toContainText("Keep contact stopped for West");
  await expect(modal).toContainText("match a guessed email address");
  await button("Restore a copy").click();
  const west = page.getByRole("button", { name: /^Review West/ });
  await expect(west).toContainText("Review only");
  await west.click();
  await expect(modal.getByRole("button", { name: /Draft message|Resume draft|Request quote/ })).toHaveCount(0);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  const download = page.waitForEvent("download");
  if (offline) await button("Save copy").click();
  else {
    await button("My garage").click();
    await modal.getByRole("button", { name: /^Download backup for / }).first().click();
  }
  const file = await readFile(await (await download).path(), "utf8");
  expect(file).not.toMatch(/@|Private revision/);
  const { version, plan } = JSON.parse(file);
  expect(version).toBe(12);
  expect(plan.shopping).toBeUndefined();
  expect(plan.contactLimits.stopped).toHaveLength(1);
  if (offline) return;
  await page.reload();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Shopping inbox" }).click();
  await page.getByLabel("Shopping email", { exact: true }).fill("buyer@shopping.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button("Start shopping inbox").click();
  await button("Add dealer").click();
  await modal.getByLabel("Choose a car").selectOption("East");
  await modal.getByLabel("Dealer email", { exact: true }).fill(seller.recipient);
  await expect(modal).toContainText("Contact stopped for this address.");
  await button("Save contact").click();
  await expect(page.locator(".mail-thread")).toContainText("Contact stopped");
  await expect(page.getByRole("button", { name: /Review request|Review price update request/ })).toHaveCount(0);
}

export async function mismatchedVehicle(page: Page, offline: boolean) {
  const modal = page.getByRole("dialog").last();
  const backup = JSON.parse(revisedPrice(10));
  const original = backup.plan.listings[0].offer.quote;
  const car = "2027 Alder Hill Sport";
  original.source = "Vehicle: " + car + "\n" + original.source;
  delete backup.plan.shopping;
  const posts: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/buyer/compare")) posts.push(r.postData() ?? ""); });
  await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "purchase.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await modal.getByRole("button", { name: "Restore a copy" }).click();
  const west = page.getByRole("button", { name: /^Review West/ });
  await expect(west).toContainText("Check car");
  if (!offline) {
    await page.reload();
    await expect(west).toContainText("Check car");
    const requests = posts.filter((post) => post.includes("QT-17"));
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.some((post) => post.includes("Alder Cove"))).toBe(false);
  }
  await expect(page.getByRole("region", { name: "Check vehicle" })).toContainText(car);
  await west.click();
  await expect(modal).toContainText("Check the car");
  await expect(modal).toContainText("2027 Alder Cove");
  await expect(modal).toContainText(car);
  await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: /Review and confirm|Draft message/ })).toHaveCount(0);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /^Review East/ }).click();
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const print = await printedCashVisit(page, "QT-22");
  expect(print).toContain("31,000");
  expect(print).not.toMatch(/QT-17|West|30,500|Alder Hill/);
}

export async function restoredZip(page: Page, offline: boolean, omit: boolean, where: "rate" | "total") {
  const backup = JSON.parse(revisedPrice(10));
  const plan = backup.plan;
  const quote = plan.listings[0].offer.quote;
  const thread = plan.shopping.threads[0];
  const body = where === "rate"
    ? quote.source.replace("Sales tax $1,770", "Sales tax $1,770 (your rate in 90047)")
    : quote.source.replace(" Registration ZIP 85004.", "")
      .replace("Out the door $30,500", "Cash OTD for 90047 is $30,500");
  expect(body).toContain("90047");
  thread.messages = [{ ...thread.messages[1], body }];
  quote.source = approvedText(thread.messages[0]);
  const modal = page.getByRole("dialog").last();
  await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "rates.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  if (omit) await modal.getByRole("checkbox", { name: /Include shopping inbox/ }).uncheck();
  await modal.getByRole("button", { name: "Restore a copy" }).click();
  const west = page.getByRole("button", { name: /^Review West/ });
  await expect(west).toContainText(omit ? "New quote needed" : "Check ZIP");
  if (!offline) await page.reload();
  await expect(west).toContainText(omit ? "New quote needed" : "Check ZIP");
  await expect(page.getByRole("region", { name: omit ? "Missing dealer update" : "Check registration" })).toContainText("West");
  await west.click();
  if (!omit) await expect(modal).toContainText("different ZIP");
  await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: /Review and confirm|Draft message/ })).toHaveCount(0);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /^Review East/ }).click();
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const sheet = await printedCashVisit(page, "QT-22");
  expect(sheet).toContain("31,000");
  expect(sheet).not.toMatch(/West|QT-17|30,500|90047/);
}

export async function restoredTax(
  page: Page, offline: boolean, kind: "same" | "different" | "omit" | "unavailable",
  charge?: "itemized" | "rate" | "county" | "countyRate" | "wrapped",
) {
  const modal = page.getByRole("dialog").last();
  const backup = JSON.parse(revisedPrice(10));
  const plan = backup.plan;
  const quote = plan.listings[0].offer.quote;
  const matching = kind === "same";
  const westPrice = charge ? "30,500" : "28,730";
  quote.source = quote.source.replace(" Registration ZIP 85004.", "");
  if (charge) {
    const charges = {
      rate: "Sales tax:\n$1,770.00 (TX rate)", itemized: "Texas sales tax: $1,770.",
      county: "Sales tax for Denver comes to $1,770.00",
      countyRate: "Sales tax (7% Denver County) $1,770",
      wrapped: "Denver\nCounty sales tax $1,770",
    };
    quote.source = quote.source.replace("Sales tax $1,770", charges[charge]);
  } else {
    quote.charges.splice(1, 1);
    quote.claimed_otd = "28730";
    quote.source = quote.source.replace("Sales tax $1,770\n", "").replace("30,500", "28,730") + "\nNo sales tax is due in Oregon.";
  }
  const thread = plan.shopping.threads[0];
  thread.messages = [{ ...thread.messages[1], body: quote.source }];
  quote.source = approvedText(thread.messages[0]);
  const county = charge === "county" || charge === "countyRate" || charge === "wrapped";
  plan.shopping.zip = county ? kind === "different" ? "80903" : "80202"
    : kind === "different" ? "85004" : charge ? "75201" : "97205";
  // Keep the independent comparison car registered in the buyer’s area.
  const east = plan.listings[1].offer.quote;
  east.source = east.source.replace("85004", plan.shopping.zip);
  // A free-form location and a previous approval do not establish a match.
  plan.location = county ? "Denver, CO 80202" : charge ? "Dallas, TX 75201" : "Portland, OR 97205";
  let blocked = false;
  const lookup = county ? /\/assets\/registrationCounties-[\w-]+\.js$/ : /\/assets\/registration-[\w-]+\.js$/;
  if (kind === "unavailable") await page.route(lookup, (route) => {
    blocked = true;
    return route.abort();
  });
  await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "purchase.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  if (kind === "omit") await modal.getByRole("checkbox", { name: /Include shopping inbox/ }).uncheck();
  await modal.getByRole("button", { name: "Restore a copy" }).click();
  const west = page.getByRole("button", { name: /^Review West/ });
  const lost = (charge === "itemized" || charge === "countyRate" || charge === "wrapped") && kind === "omit";
  if (lost) {
    await expect(west).toContainText("New quote needed");
    await expect(page.getByRole("region", { name: "Missing registration evidence" })).toContainText("registration address");
    if (!offline) await page.reload();
    await expect(west).toContainText("New quote needed");
  }
  await west.click();
  if (lost) await expect(modal).toContainText("registration address");
  if (!matching) {
    if (!lost) await expect(modal).toContainText("registration address");
    await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Review and confirm" })).toHaveCount(0);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: /^Review East/ }).click();
  }
  expect(blocked).toBe(kind === "unavailable");
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const sheet = await printedCashVisit(page, matching ? "QT-17" : "QT-22");
  expect(sheet).toContain(matching ? westPrice : "31,000");
  if (!matching) expect(sheet).not.toMatch(/QT-17|West|28,730|30,500/);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare", exact: true }).click();
  const gap = page.getByRole("region", { name: "Price difference" });
  if (matching) {
    await expect(gap).toContainText(charge ? "$500 less at West" : "$2,270 less at West");
    await expect(gap).toContainText("$" + westPrice);
  } else {
    await expect(page.getByRole("heading", { name: /East · \$31,000/ })).toBeVisible();
    await expect(gap).toHaveCount(0);
  }
}

export async function restoredExpiration(page: Page, offline: boolean, scenario: "lapsed" | "heading" | (() => Promise<void>)) {
  const crossMidnight = typeof scenario === "function" ? scenario : undefined;
  const modal = page.getByRole("dialog").last();
  const backup = JSON.parse(revisedPrice(10));
  const west = backup.plan.listings[0].offer.quote;
  const expired = crossMidnight
    ? "I can do this figure through January 16, 2027."
    : scenario === "heading" ? "*PRICE VALID THROUGH*\nDecember 20, 2001" : "These figures expired on December 20, 2001.";
  west.source += "\n" + expired;
  west.expires_on = "2099-01-08";
  const thread = backup.plan.shopping.threads[0];
  thread.messages = [{ ...thread.messages[1], body: west.source }];
  west.source = approvedText(thread.messages[0]);
  async function restore(copy: Buffer) {
    await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
    await modal.locator("input[type=file]").setInputFiles({
      name: "purchase.json", mimeType: "application/json", buffer: copy,
    });
    await modal.getByRole("button", { name: "Restore a copy" }).click();
  }
  await restore(Buffer.from(JSON.stringify(backup)));
  if (crossMidnight) {
    await expect(page.getByRole("link", { name: "Dealer visit sheet for West" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Price gap.*500/ })).toBeVisible();
    await expect(page.getByText(/West quoted \$30,500/)).toBeVisible();
    await expect(page.getByText(/Jan 16, 2027.*UTC.*local cutoff/)).toBeVisible();
    await crossMidnight();
    await expect(page.getByRole("link", { name: "Dealer visit sheet for East" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Dealer visit sheet for West" })).toHaveCount(0);
  }
  for (const reopen of crossMidnight ? [false] : [false, true]) {
    if (reopen && offline) {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save copy", exact: true }).first().click();
      const copy = await readFile(await (await download).path());
      await page.reload();
      await restore(copy);
    } else if (reopen) await page.reload();
    await page.getByRole("button", { name: /^Review West/ }).click();
    await expect(modal).toContainText(expired);
    await expect(modal).toContainText(crossMidnight ? "2027-01-16" : "2001-12-20");
    if (crossMidnight) await expect(modal).toContainText("2027-01-17 (UTC)");
    await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Review and confirm" })).toHaveCount(0);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("link", { name: "Dealer visit sheet for East" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "$31,000 total" })).toBeVisible();
    await expect(page.getByText(/East has the only comparable cash quote/)).toBeVisible();
  }
  await page.getByRole("button", { name: /^Review East/ }).click();
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const sheet = await printedCashVisit(page, "QT-22");
  expect(sheet).toContain("31,000");
  expect(sheet).not.toMatch(/West|QT-17|30,500/);
}

export type PaymentCase = "higher" | "unspecified" | "net" | "included" | "gross";

export async function restoredPayment(page: Page, offline: boolean, kind: PaymentCase) {
  const text = {
    higher: "The total goes up if you bring your own financing.",
    unspecified: "This is a finance-only offer.",
    net: "Fees shown are after applying your trade-in credit.",
    included: "Your trade-in credit is included in this total.",
    gross: "The price is before any trade-in credit.",
  }[kind];
  await restoredCondition(page, offline, text, kind === "gross", kind === "unspecified"
    ? (source) => source.replace(/\.$/, "") + "\n• " + text
    : (source) => source + "\n" + text);
}

export async function restoredSale(page: Page, offline: boolean, sold: boolean) {
  const text = sold ? "It sold this morning." : "The other one sold. It hasn’t sold.";
  await restoredCondition(page, offline, text, !sold, (source) => source + "\n" + text);
}

export async function restoredRecord(page: Page, offline: boolean, hasFee: boolean) {
  const code = "VIN number:\n225";
  await restoredCondition(page, offline, code, hasFee, (source) =>
    source.replace("Doc fee $225", hasFee ? code + "\nDoc fee $225" : code));
}

export const priceExamples = [
  "extension", "trade", "sentence", "swapped", "last week", "counteroffer",
  "other car", "former fee", "current answer", "waiver", "waived",
  "stock as credit", "extra as credit", "denied credit", "real credit",
  "seller confirms", "buyer cent", "seller freight", "seller trade",
  "printed discount", "printed discount error", "signed fee",
  "filled fees", "switched names", "empty heading",
  "expired day first", "expired time first",
] as const;

export async function restoredEvidence(page: Page, offline: boolean, kind: typeof priceExamples[number]) {
  if (kind === "expired day first" || kind === "expired time first") {
    const line = kind === "expired day first" ? "Price good until: 4 Jan 2001."
      : "Price good until: 5pm on 4 January 2001.";
    return restoredCondition(page, offline, line, false, (source, quote) => {
      quote.expires_on = "2099-12-31";
      return source + "\n" + line;
    });
  }
  if (kind === "filled fees" || kind === "switched names" || kind === "empty heading") {
    const note = kind === "switched names" ? "Match each fee to its original line" : "Dealer fees:";
    return restoredCondition(page, offline, note, kind === "filled fees", (source, quote) => {
      if (kind === "switched names") {
        const [, tax, title] = quote.charges;
        [tax.name, title.name] = [title.name, tax.name];
      }
      return source.replace("Doc fee $225", "Dealer fees:\nOnly $225, documentation fee")
        .replace("Sales tax $1,770", "Sales tax:\n$1,770.00 (your rate in 85004)")
        .replace("Title and registration $185", "Title and registration:\n$185 (that's DMV, not us)") +
        (kind === "empty heading" ? "\nDealer fees:" : "");
    });
  }
  if (kind === "printed discount" || kind === "printed discount error" || kind === "signed fee") {
    const exact = kind === "printed discount";
    const label = kind === "signed fee" ? "Doc fee $225-" : "Dealer discount 1,750." + (exact ? "00" : "01") + "-";
    return restoredCondition(page, offline, label, exact, (source) => kind === "signed fee"
      ? source.replace("Doc fee $225", label)
      : source.replace("Selling price", "M.S.R.P. 30,070.00\n" + label + "\nSelling price"));
  }
  if (kind === "seller confirms" || kind === "buyer cent" || kind === "seller freight" || kind === "seller trade") {
    const chat = cashConversation("Alder Cove");
    const text = {
      "seller confirms": chat,
      "buyer cent": chat.replace("28,320 on", "28,320.01 on"),
      "seller freight": chat + "\nDealer: Plus freight.",
      "seller trade": chat + "\nDealer: Only if you have a trade.",
    }[kind];
    const result = kind === "seller trade" ? "trade" : kind === "seller confirms";
    return restoredCondition(page, offline, text, result, () => text);
  }
  if (kind === "stock as credit" || kind === "extra as credit" || kind === "real credit" || kind === "denied credit") {
    const code = "Written price for QT-17";
    const extra = kind === "extra as credit" ? "Miscellaneous $17" : kind === "denied credit" ? "No dealer discount $17." : "";
    const clear = kind === "real credit";
    return restoredCondition(page, offline, extra || code, clear, (body, quote) => {
      quote.selling_price = "28337";
      quote.charges.push({ kind: "credit", name: "Dealer discount", amount: "17" });
      return [code, body.replace("28,320", "28,337"), clear ? "Additional dealer discount -$17" : extra]
        .filter(Boolean).join("\n");
    });
  }
  if (kind === "waiver" || kind === "waived") {
    const note = "Required wheel locks $499 " + (kind === "waived" ? "waived." : "waived.\nOnly if approved.");
    return restoredCondition(page, offline, note, kind === "waived", (body) => body + "\n" + note);
  }
  const sentence = kind === "swapped" || kind === "sentence";
  const text = {
    "last week": "Last week’s selling price $28,320",
    counteroffer: "You: Selling price $28,320",
    "other car": "A similar car has a selling price of $28,320",
    "former fee": "Previous doc fee $225",
    "current answer": "This replaces the previous quote. Selling price $28,320",
    extension: "Office extension 225",
    trade: "Your trade is worth $28,320.",
    sentence: "That's 28,320.00 for the car, 225 doc, 1,770 tax and 185 title and plates.",
    swapped: "That's 28,320.00 for the car, 1,770 doc, 225 tax and 185 title and plates.",
  }[kind];
  const fee = kind === "extension" || kind === "former fee";
  await restoredCondition(page, offline, text, kind === "sentence" || kind === "current answer", (source) =>
    sentence ? [source.split("\n")[0], text, ...source.split("\n").slice(-2)].join("\n")
      : source.replace(fee ? "Doc fee $225" : "Selling price $28,320", text));
}

async function restoredCondition(page: Page, offline: boolean, text: string, outcome: boolean | "trade",
  edit: (body: string, quote: Quote) => string) {
  const clear = outcome === true;
  const backup = JSON.parse(revisedPrice(10));
  const west = backup.plan.listings[0].offer.quote;
  const thread = backup.plan.shopping.threads[0];
  // The held offer may still have a sticker price. It must never show
  // a discount from that ad, or prevent checking the other dealer.
  backup.plan.listings[0].offer.advertised_price = "32000";
  thread.messages = [{ ...thread.messages[1], body: edit(west.source, west) }];
  west.source = approvedText(thread.messages[0]);
  const modal = page.getByRole("dialog").last();
  await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "condition.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await modal.getByRole("button", { name: "Restore a copy" }).click();
  const heading = page.getByRole("heading", { name: clear ? /Price gap.*500/ : "$31,000 total" });
  await expect(heading).toBeVisible();
  if (!offline) await page.reload();
  await expect(heading).toBeVisible();
  if (!clear) {
    const brief = page.locator(".brief");
    if (outcome === "trade") {
      // A complete, conditional price is a lead, separate from any cash savings.
      await expect(brief).toContainText(/West wrote \$30,500.*\$500 below.*out of the ranking.*trade-in/);
      await expect(brief).not.toContainText(/\bsav(?:e|ings?)\b|\$1,500|price gap/i);
    } else {
      await expect(brief).not.toContainText("$500");
      await expect(brief).not.toContainText("$30,500");
    }
    await expect(page.getByText(/East has the only comparable cash quote/)).toBeVisible();
  }
  await page.getByRole("button", { name: /^Review West/ }).click();
  if (!clear) {
    await expect(modal).toContainText(text);
    await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Review and confirm" })).toHaveCount(0);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: /^Review East/ }).click();
  }
  await modal.getByRole("link", { name: "Dealer visit sheet" }).click();
  const sheet = await printedCashVisit(page, clear ? "QT-17" : "QT-22");
  expect(sheet).toContain(clear ? "30,500" : "31,000");
  if (!clear) expect(sheet).not.toMatch(/West|QT-17|30,500/);
}

export async function missingWorksheet(page: Page, offline: boolean) {
  const backup = JSON.parse(revisedPrice(10));
  const thread = backup.plan.shopping.threads[0];
  const approved = thread.messages[1];
  approved.body += "\nSee attached for conditions.";
  thread.messages = [approved];
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const panel = page.getByRole("dialog").last();
  await click(offline ? "My garage" : "Restore a backup");
  await panel.locator("input[type=file]").setInputFiles({
    name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await click("Restore a copy");
  await expect(panel).toHaveCount(0);
  if (!offline) {
    await page.reload();
    await expect(page.locator(".mail-focus")).toContainText("Check the missing attachment");
    await expect(page.locator(".mail-focus")).toContainText("No file arrived");
    await expect(page.getByRole("button", { name: /Review price|Review before setting aside|Review follow-up/ })).toHaveCount(0);
    await expect(page.locator(".mail-comparison")).toContainText("$31,000");
    await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  }
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: /East · \$31,000/ })).toBeVisible();
  const notice = page.getByRole("region", { name: "Shopping inbox update" });
  await expect(notice).toContainText("West");
  await expect(notice).toContainText("missing attachment");
  if (offline) {
    const download = page.waitForEvent("download");
    await click("Save copy");
    const saved = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(saved.version).toBe(12);
    expect(saved.plan.shopping.threads[0].messages[0]).toMatchObject({
      decision: "applied", attachments: 0, body: approved.body,
    });
  }
}

export async function changedAnswer(page: Page, offline: boolean, changed: boolean) {
  const saved = JSON.parse(revisedPrice(10));
  const contact = saved.plan.shopping.threads[0];
  const [newer, prior] = contact.messages;
  contact.messages = [{ ...prior, subject: "", body: changed ? newer.body : prior.body }];
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const panel = page.getByRole("dialog").last();
  await click(offline ? "My garage" : "Restore a backup");
  await panel.locator("input[type=file]").setInputFiles({
    name: "offers.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)),
  });
  await click("Restore a copy");
  await expect(panel).toHaveCount(0);
  if (!offline) {
    await page.reload();
    const board = page.locator(".mail-comparison");
    if (changed) {
      await expect(board).toContainText("$31,000");
      await expect(board).not.toContainText(/30,500|31,500/);
      const focus = page.locator(".mail-focus");
      await expect(focus).toContainText("Check saved price");
      await expect(focus).toContainText("$30,500");
      await expect(focus).toContainText("$31,500");
      await expect(page.locator(".mail-history")).toContainText("Previously reviewed");
      await expect(page.locator(".mail-history")).not.toContainText("Used for comparison");
      await expect(focus.getByRole("button", { name: /Review price|Review before setting aside|Review follow-up/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Add reply", exact: true })).toBeVisible();
    } else {
      await expect(board).toContainText("$30,500");
      await expect(page.locator(".mail-focus")).not.toContainText("Check saved price");
    }
  }
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: changed ? /East · \$31,000/ : /\$500 less at West/ })).toBeVisible();
  if (!changed) {
    await expect(page.getByRole("row", { name: "Written total $30,500 $31,000" })).toBeVisible();
    await expect(page.getByRole("row", { name: "Cash comparison Lowest price Ranked #2" })).toBeVisible();
  }
  if (changed) {
    const notice = page.getByRole("region", { name: "Shopping inbox update" });
    await expect(notice).toContainText("West");
    await expect(notice).toContainText("saved price");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
    await page.getByRole("button", { name: /^Review West/ }).click();
    await expect(panel.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: /^Review East/ }).click();
    await panel.getByRole("link", { name: "Dealer visit sheet" }).click();
    const sheet = await printedCashVisit(page, "QT-22");
    expect(sheet).toContain("31,000");
    expect(sheet).not.toMatch(/West|QT-17|30,500|31,500/);
  }
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Financing", exact: true }).click();
  const selector = page.getByRole("combobox", { name: "Start with a price" });
  await expect(selector).toHaveValue(changed ? "East" : "West");
  if (changed) await expect(selector).not.toContainText("West");
  if (changed && !offline) {
    await nav.getByRole("link", { name: "Compare", exact: true }).click();
    await page.getByRole("link", { name: "Open shopping inbox" }).first().click();
    const focus = page.locator(".mail-focus");
    await expect(focus).toContainText("Check saved price");
    await click("Add reply");
    await panel.getByRole("textbox", { name: "Dealer reply", exact: true }).fill(newer.body);
    await click("Save reply");
    await expect(panel).toHaveCount(0);
    await expect(focus).toContainText("Ready for your review");
    await expect(page.locator(".mail-comparison")).not.toContainText(/30,500|31,500/);
    await click("Review price");
    await expect(panel).toContainText("$31,500");
    await panel.getByRole("checkbox").check();
    await click("Add to Compare");
    await expect(page.locator(".mail-comparison")).toContainText("Lowest of 2 · East");
    await page.reload();
    await expect(page.locator(".mail-comparison")).toContainText("$500 below West");
    await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  }
  if (offline) {
    const download = page.waitForEvent("download");
    await click("Save copy");
    const restored = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(restored.version).toBe(changed ? 13 : 10);
    expect(restored.plan.shopping.threads[0].messages[0].body).toEqual(changed ? newer.body : prior.body);
    expect(restored.plan.listings[0].offer.quote.source).toEqual(prior.body);
  }
}
