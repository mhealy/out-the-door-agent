// What a tab does that was open while the app was updated. Start two_builds.mjs first (old: 1298575, new: b36b7f0). Then:
//   SITE=http://127.0.0.1:5180 node ../docs/review/2026-12-31/scripts/old_tab.cjs        (from the root of the repository)
const { App, SITE, QUOTE, rows } = require("../examples/app.cjs");
(async () => {
  const app = await App.open(), old = app.page;
  const serve = async (which) => { const tab = await app.context.newPage(); await tab.goto(SITE + "/__" + which); await tab.close(); };
  await serve("old");
  await old.goto(SITE + "/"); await app.click("New purchase");
  await app.dialog.getByLabel("Purchase name", { exact: true }).fill("CX-5"); await app.click("Create purchase"); await old.waitForTimeout(900);
  if (await old.getByRole("dialog").count()) { await old.keyboard.press("Escape"); await app.closed(); }
  console.log("1. A purchase in the old build, and the tab stays open.");

  await serve("new");
  app.page = await app.context.newPage(); app.page.setDefaultTimeout(8000);
  await app.page.goto(SITE + "/inbox"); await app.page.waitForTimeout(900);
  await app.page.getByLabel("Shopping email", { exact: true }).fill("driver@shopping.example");
  await app.page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await app.click("Start shopping inbox"); await app.button("Add dealer").waitFor();
  await app.add("East Mazda", "QT-22", "east@dealer.example"); await app.closed(); await app.record();
  await app.reply(rows("QT-22", 28320).join("\n")); await app.accept();
  await app.reply("Quick update: stock QT-22 has been sold."); await app.page.waitForTimeout(500);
  await app.add("West Mazda", "QT-17", "west@dealer.example"); await app.closed(); await app.record(); await app.reply(QUOTE); await app.page.waitForTimeout(500);
  console.log("2. In a new tab with the new build:", (await app.screen()).slice(0, 330));

  await old.bringToFront(); await old.getByRole("button", { name: /^Set budget$|^Edit purchase$/ }).first().click();
  const form = old.getByRole("dialog").last(); await form.getByLabel(/budget/i).first().fill("32000");
  await form.getByRole("button", { name: /^Save/ }).last().click(); await old.waitForTimeout(1500);
  const said = (await old.locator("body").innerText()).replace(/\s*\n\s*/g, " | ");
  console.log("3. After a budget in the old tab, that tab says:", /newer version[^|]*/i.exec(said)?.[0] ?? "nothing special");

  await app.page.bringToFront(); await app.page.reload(); await app.page.waitForTimeout(1500);
  const after = await app.screen(), contacts = /West Mazda/.test(after) && /East Mazda/.test(after);
  console.log("4. The inbox in the new tab:", after.slice(0, 220));
  console.log(contacts ? "\nDIFFERENT: both dealers are still there." : "\nas reported: the inbox is gone.");
  await app.close();
})().catch((error) => { console.log("NOT RUN: " + error.message.split("\n").slice(0, 3).join(" ")); process.exit(1); });
