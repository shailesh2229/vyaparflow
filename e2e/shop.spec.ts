import { expect, test } from "@playwright/test";
import { demo, register, unique, watch } from "./helpers";

test("another shop's bill can't be opened, even with its link", async ({ page, browser }) => {
  await demo(page, "owner");
  await page.goto("/app/sales");
  const href = await page.getByRole("row").nth(1).getByRole("link").first().getAttribute("href");
  const other = await (await browser.newContext({ baseURL: "http://localhost:3187" })).newPage();
  await register(other, unique("Other shop"));
  await other.goto(href!);
  await expect(other.getByRole("heading", { name: "Not found" })).toBeVisible();
  await other.context().close();
});
test("the dashboard and the profit report agree", async ({ page }) => {
  await demo(page, "accountant");
  await page.goto("/app");
  const card = page.getByText("Operating profit", { exact: true }).first().locator("..");
  await expect(card).toContainText("₹");
  const rupees = (s: string) => Number(/−?-?₹[\d,.]+/.exec(s)![0].replace(/[₹,]/g, "").replace("−", "-")), home = rupees(await card.innerText());
  await page.goto("/app/reports?report=profit");
  const report = page.getByText("Operating profit", { exact: true }).first().locator("..");
  await expect(report).toContainText("₹");
  expect(Math.abs(rupees(await report.innerText()) - home)).toBeLessThanOrEqual(1);
});
test("hiding amounts, dark mode and language are remembered", async ({ page }) => {
  const clean = watch(page);
  await demo(page, "owner");
  await page.goto("/app");
  await expect(page.getByText(/₹[\d,]+/).first()).toBeVisible();
  await page.getByRole("button", { name: "Hide amounts" }).click();
  await expect(page.locator("main")).toContainText("₹ •••••");
  await expect(page.locator("main")).not.toContainText(/₹\d/);
  await page.reload();
  await expect(page.locator("main")).toContainText("₹ •••••");
  await page.getByRole("button", { name: "Show amounts" }).click();
  await page.evaluate(() => { localStorage.setItem("vyapar.theme", "dark"); localStorage.setItem("vyapar.lang", "hi"); });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page.getByText("शुद्ध बिक्री").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /भुगतान|नई बिक्री/ }).or(page.getByRole("link", { name: "नई बिक्री" })).first()).toBeVisible();
  clean();
});
test("staff can't open what isn't theirs", async ({ page }) => {
  await demo(page, "staff");
  await page.goto("/app/reports");
  await expect(page.getByText(/Your role can't open this|Not found/)).toBeVisible();
  // The server refuses too: hiding a page is not protection.
  const me = await (await page.request.get("/api/v1/auth/me")).json(), org = (me.orgs ?? me.memberships ?? me.organizations)[0], id = org.orgId ?? org.id;
  expect((await page.request.get(`/api/v1/organizations/${id}/reports/profit`)).status()).toBe(403);
  const products = await (await page.request.get(`/api/v1/organizations/${id}/products`)).text();
  expect(products).toContain("sellingPrice");
  expect(products).not.toMatch(/avgCost|purchasePrice/);
});
test("without a connection the app says so", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await context.setOffline(true);
  await page.goto("/app").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "No connection" })).toBeVisible();
  // Nothing a shop owns may be kept by the browser's offline store.
  expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat().filter((p) => p.startsWith("/api") || p.startsWith("/app")))).toEqual([]);
});
