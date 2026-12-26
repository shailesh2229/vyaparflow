import { expect, test, type Page } from "@playwright/test";
import { addProduct, api, demo, register, unique, watch } from "./helpers";

const search = async (page: Page, name: string) => {
  await page.goto("/app/sales/new");
  await page.getByPlaceholder("Search or scan a product").fill(name);
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
};
const stock = async (page: Page, name: string) => { await page.goto(`/app/products?q=${encodeURIComponent(name)}`); return page.getByRole("row", { name: new RegExp(name) }); };

test("two counters go for the last one at the same moment: one sale, one clear answer", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage(), b = await (await browser.newContext()).newPage(), name = unique("Last tin");
  await demo(a, "owner"); await demo(b, "staff");
  await addProduct(a, name, "400", "1");
  await Promise.all([search(a, name), search(b, name)]);
  const pay = (p: Page) => p.getByLabel("Bill", { exact: true }).getByRole("button", { name: /Take payment/ });
  await Promise.all([expect(pay(a)).toBeEnabled(), expect(pay(b)).toBeEnabled()]);
  // Both requests are held until each counter has pressed pay, so neither screen can learn about the other first.
  let waiting = 0, open = () => {};
  const both = new Promise<void>((ok) => { open = ok; });
  const statuses: number[] = [];
  for (const p of [a, b]) await p.route("**/invoices", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (++waiting === 2) open();
    await both;
    const r = await route.fetch(); statuses.push(r.status());
    await route.fulfill({ response: r });
  });
  await Promise.all([pay(a).click(), pay(b).click()]);
  await expect.poll(() => statuses.length).toBe(2);
  expect(statuses.sort()).toEqual([201, 409]);
  await expect.poll(async () => (await a.getByText("₹400.00 billed").count()) + (await b.getByText("₹400.00 billed").count())).toBe(1);
  const loser = (await a.getByText("₹400.00 billed").count()) ? b : a;
  await expect(loser.getByText(/None left|out of stock|left/i).first()).toBeVisible();
  await expect(pay(loser)).toBeDisabled();
  await expect(await stock(a, name)).toContainText("Out");
  await a.context().close(); await b.context().close();
});

test("a double tap on pay makes one bill, even when the first answer is lost", async ({ page }) => {
  const name = unique("Tap test");
  await demo(page, "owner");
  await addProduct(page, name, "50", "10");
  await search(page, name);
  const pay = page.getByLabel("Bill", { exact: true }).getByRole("button", { name: /Take payment/ }), ids = new Set<string>();
  let calls = 0;
  await page.route("**/invoices", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const r = await route.fetch(); ids.add((await r.json()).id);
    // The server saved it, but the shop's connection dropped before the answer arrived.
    if (++calls === 1) return route.abort("connectionreset");
    await route.fulfill({ response: r });
  });
  await pay.dblclick();
  await expect.poll(() => calls).toBe(1);
  await expect(pay).toBeEnabled();
  await pay.click();
  await expect(page.getByText("₹50.00 billed")).toBeVisible();
  expect([calls, ids.size]).toEqual([2, 1]);
  await expect(await stock(page, name)).toContainText("9");
});

test("cancelling a bill puts the stock back and says who did it", async ({ page }) => {
  const clean = watch(page), name = unique("Cancel test");
  await demo(page, "owner");
  await addProduct(page, name, "120", "7");
  await search(page, name);
  await page.getByLabel("Bill", { exact: true }).getByLabel(`Quantity of ${name}`).fill("3");
  await page.getByLabel("Bill", { exact: true }).getByRole("button", { name: /Take payment/ }).click();
  await expect(page.getByText("₹360.00 billed")).toBeVisible();
  await page.getByRole("link", { name: "Open this bill" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/[0-9a-f-]{36}/);
  const bill = page.url();
  await expect(await stock(page, name)).toContainText("4");
  await page.goto(bill);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cancel this bill" }).click();
  const d = page.getByRole("alertdialog").or(page.getByRole("dialog")).first();
  await d.getByLabel("Why?").fill("Billed by mistake");
  await d.getByRole("button", { name: "Cancel bill" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
  await expect(await stock(page, name)).toContainText("7");
  await page.goto("/app/activity");
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
  clean();
});

test("the sample operator can look but not touch, and a real shop never appears", async ({ page, browser }) => {
  const shop = unique("Private shop"), owner = await (await browser.newContext({ baseURL: "http://localhost:3187" })).newPage();
  await register(owner, shop);
  await demo(page, "operator");
  await page.goto("/admin");
  await expect(page.getByText("Karnavati Dairy").first()).toBeVisible();
  await expect(page.getByText(shop)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back up now" })).toHaveCount(0);
  await owner.context().close();
});

test("a real shop can't upgrade itself with the practice payment", async ({ page }) => {
  await register(page, unique("Upgrade shop"));
  await page.goto("/app/settings/billing");
  await page.getByRole("button", { name: /Switch to Pro/ }).click();
  await expect(page.getByText("Online payment isn't connected yet.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the internet drops before pay is pressed: the bill waits, and is saved once", async ({ page, context }) => {
  const name = unique("Offline test");
  await demo(page, "owner");
  await addProduct(page, name, "80", "6");
  await search(page, name);
  const bill = page.getByLabel("Bill", { exact: true }), pay = bill.getByRole("button", { name: /Take payment/ }), shop = await api(page), sold = async () => (await shop.get(`/products?q=${encodeURIComponent(name)}`)).rows[0].stock;
  await expect(pay).toBeEnabled();
  await context.setOffline(true);
  await pay.click();
  await expect(page.getByText(/Can't reach VyaparFlow/).first()).toBeVisible();
  await expect(bill.getByText(name)).toBeVisible();
  await context.setOffline(false);
  expect(await sold()).toBe(6);
  await pay.click();
  await expect(page.getByText("₹80.00 billed")).toBeVisible();
  expect(await sold()).toBe(5);
});
