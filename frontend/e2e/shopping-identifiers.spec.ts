import { expect, test } from "@playwright/test";
import { add, click, dialog, message, open, paste, start } from "./shoppingInbox";

const car = "2027 Mazda CX-5 Select AWD";
const vin = "JM3KFBCM9V0123456";
const quote = [
  "Stock QT-17. VIN " + vin + ". Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
  "No required add-ons. No dealer financing or trade-in required.",
].join("\n");

for (const saved of ["QT-17", vin]) {
  test("confirm both identifiers for " + saved + " and stop a changed VIN", async ({ page }) => {
    await start(page);
    const west = () => add(page, "West Mazda", car, saved);
    const east = () => add(page, "East Mazda", car, "QT-22");
    if (saved === vin) {
      await east();
      await west();
    } else {
      await west();
      await east();
      await open(page, "West Mazda").click();
    }
    await paste(page, quote);
    const focus = page.locator(".mail-focus");
    await expect(focus).toContainText("Ready for your review");
    await click(page, "Review price");
    const form = dialog(page);
    const save = form.getByRole("button", { name: "Add to Compare" });
    await expect(save).toBeDisabled();
    const consent = form.getByRole("checkbox", { name: /stock QT-17 and VIN JM3KFBCM9V0123456.*2027 Mazda CX-5/i });
    await consent.check();
    await click(page, "Edit figures");
    await click(page, "Check my figures");
    await expect(consent).not.toBeChecked();
    await expect(save).toBeDisabled();
    await consent.check();
    await save.click();
    await expect(form).toHaveCount(0);
    await page.reload();
    const comparison = page.locator(".mail-comparison");
    await expect(comparison).toContainText("$30,500");
    await open(page, "West Mazda").click();
    await paste(page, quote.replace(vin, "JM3KFBCM0V0123457"));
    await expect(focus).toContainText("Check the car");
    await expect(comparison).not.toContainText("$30,500");
    await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    await expect(focus.getByRole("button", { name: "Correct figures" })).toHaveCount(0);
  });
}

test("the subject names the car once and the buyer confirms the email before comparing", async ({ page }) => {
  await start(page);
  await add(page, "West Mazda", car, "QT-17", "west@dealer.example");
  const body = quote.replace("Stock QT-17. VIN " + vin + ".", car + ".");
  const receive = async (id: number, text: string) => {
    const email = [
      "From: Sam West <west@dealer.example>", "To: buyer@inbox.example",
      "Subject: =?utf-8?B?" + Buffer.from("Re: Written cash price · QT-17").toString("base64") + "?=",
      "Message-ID: <offer-" + id + "@dealer.example>", "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 8bit", "", text, "",
    ].join("\r\n");
    await click(page, "Add reply");
    await dialog(page).locator("input[type=file]").setInputFiles({
      name: "quote.eml", mimeType: "message/rfc822", buffer: Buffer.from(email),
    });
    await expect(dialog(page)).toHaveCount(0);
  };
  await receive(1, body);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("QT-17 appears only in the subject");
  await expect(focus.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await click(page, "Review price");
  const form = dialog(page);
  const save = form.getByRole("button", { name: "Add to Compare" });
  const check = form.getByRole("checkbox", { name: /I checked the original email.*2027 Mazda CX-5 Select AWD.*QT-17/i });
  await expect(save).toBeDisabled();
  await check.check();
  await click(page, "Close");
  await click(page, "Review price");
  await expect(check).not.toBeChecked();
  await expect(save).toBeDisabled();
  await check.check();
  await save.click();
  await expect(form).toHaveCount(0);
  await page.reload();
  const comparison = page.locator(".mail-comparison");
  await expect(comparison).toContainText("$30,500");
  await receive(2, body.replace(car, car + ", stock QT-18"));
  await expect(focus).toContainText("Check the car");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(comparison).not.toContainText("$30,500");
});

test("review a printed VIN on its own row, then pause when a different VIN arrives", async ({ page }) => {
  await start(page);
  await add(page, "West Mazda", car, "QT-17");
  const body = quote.replace(" VIN " + vin + ". ", "\n*VIN*\n" + vin + "\n");
  await paste(page, body);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Ready for your review");
  await click(page, "Review price");
  const form = dialog(page);
  const confirm = form.getByRole("checkbox", { name: /stock QT-17 and VIN JM3KFBCM9V0123456/ });
  await expect(confirm).not.toBeChecked();
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await confirm.check();
  await click(page, "Add to Compare");
  await expect(form).toHaveCount(0);
  await expect(focus).toContainText("Reviewed by you");
  await page.reload();
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, body.replace(vin, "JM3KFBCM0V0123457"));
  await expect(focus).toContainText("Check the car");
  await expect(board).not.toContainText("$30,500");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  const difference = () => page.getByRole("group", { name: "VIN comparison" });
  await expect(difference()).toContainText("Positions 9, 17 differ");
  await expect(difference().locator("dd")).toHaveText([vin, "JM3KFBCM0V0123457"]);
  await expect(difference().locator("mark")).toHaveText(["9", "6", "0", "7"]);
  await click(page, "Review before setting aside");
  const aside = dialog(page);
  await expect(aside.getByRole("group", { name: "VIN comparison" })).toContainText("Positions 9, 17 differ");
  await expect(aside.getByRole("button", { name: "No change to the offer" })).toBeDisabled();
  await click(page, "Back");
  await expect(board).not.toContainText("$30,500");
});

test("ask for the missing stock alongside an unfamiliar VIN without copying a dealer price", async ({ page }) => {
  await start(page);
  await add(page, "West Mazda", car, "QT-17");
  await paste(page, quote.replace("Stock QT-17. ", ""));
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("couldn’t link this VIN to stock QT-17");
  await expect(focus.getByRole("button", { name: /Review price|Correct figures/ })).toHaveCount(0);
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await click(page, "Insert a stock question");
  await expect(message(page)).toHaveValue(/Is stock QT-17.*stock number and full VIN together.*85004/);
  await expect(message(page)).not.toHaveValue(/JM3|\$|30,500/);
  const written = await message(page).inputValue();
  await click(page, "Save draft");
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(focus).toContainText("Check the car");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review saved draft");
  await expect(message(page)).toHaveValue(written);
});
