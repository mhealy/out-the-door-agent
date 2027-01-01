import { expect, type Page } from "@playwright/test";

export const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
export const dialog = (page: Page) => page.getByRole("dialog");
export const open = (page: Page, dealer: string) => page.getByRole("button", { name: new RegExp("^Open " + dealer) });
export const message = (page: Page) => dialog(page).getByRole("textbox", { name: "Message", exact: true });

export async function start(page: Page, zip = "85004") {
  await page.goto("/inbox");
  await page.getByLabel("Purchase name", { exact: true }).fill("Cash comparison");
  await page.getByLabel("Shopping email", { exact: true }).fill("buyer@inbox.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill(zip);
  await click(page, "Start shopping inbox");
}

export async function add(page: Page, dealer: string, vehicle: string, reference: string, address = reference + "@dealer.example") {
  await click(page, "Add dealer");
  await dialog(page).getByLabel("Dealer name", { exact: true }).fill(dealer);
  await dialog(page).getByLabel("Vehicle", { exact: true }).fill(vehicle);
  await dialog(page).getByLabel("Stock number or VIN", { exact: true }).fill(reference);
  await dialog(page).getByLabel("Dealer email", { exact: true }).fill(address);
  await click(page, "Save contact");
  const contact = open(page, dealer).filter({ has: page.getByText(reference, { exact: true }) });
  await expect(contact).toHaveAttribute("aria-pressed", "true");
}

export async function paste(page: Page, body: string) {
  await click(page, "Add reply");
  await dialog(page).getByRole("textbox", { name: "Dealer reply", exact: true }).fill(body);
  await click(page, "Save reply");
  await expect(dialog(page)).toHaveCount(0);
}

export async function review(page: Page) {
  await click(page, "Review price");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
}

export const cashConversation = (model: string) => [
  "You: Is the 28,320 on the " + model + " with financing?",
  "Dealer: No, that is the straight cash price.",
  "Dealer: Stock QT-17. Selling price $28,320.00",
  "Dealer: Doc fee $225.00",
  "Dealer: Sales tax $1,770.00",
  "Dealer: Title and registration $185.00",
  "Dealer: Out the door $30,500.00",
  "Dealer: No add-ons required. No trade needed.",
].join("\n");
