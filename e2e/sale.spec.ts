import { expect, test } from "@playwright/test";
import { addProduct, api, demo, register, unique, watch } from "./helpers";

test("payment is blocked above the stock, and a finished sale takes the stock down", async ({ page }) => {
  const clean = watch(page), name = unique("Test ghee");
  await demo(page, "owner");
  await addProduct(page, name, "250", "5");
  await page.goto("/app/sales/new");
  await page.getByPlaceholder("Search or scan a product").fill(name);
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  const bill = page.getByLabel("Bill", { exact: true }), qty = bill.getByLabel(`Quantity of ${name}`), pay = bill.getByRole("button", { name: /Take payment/ });
  await qty.fill("6");
  await expect(bill.getByText(/Only 5 .*left/).first()).toBeVisible();
  await expect(pay).toBeDisabled();
  await qty.fill("0");
  await expect(pay).toBeDisabled();
  await qty.fill("2");
  await bill.getByLabel(`Price of ${name}`).fill("");
  await expect(pay).toBeDisabled();
  await bill.getByLabel(`Price of ${name}`).fill("-250");
  await expect(bill.getByLabel(`Price of ${name}`)).toHaveValue("");
  await expect(pay).toBeDisabled();
  await bill.getByLabel(`Price of ${name}`).fill("250");
  await expect(pay).toContainText("₹500");
  await pay.click();
  await expect(page.getByText("₹500.00 billed")).toBeVisible();
  await page.goto(`/app/products?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("3");
  clean();
});

test("a sale on credit goes to the khata, and a payment clears it", async ({ page }) => {
  await register(page, unique("Khata shop"));
  await addProduct(page, "Rice", "100", "50");
  await page.goto("/app/sales/new");
  await page.getByRole("button", { name: /^Rice/ }).first().click();
  const bill = page.getByLabel("Bill", { exact: true });
  await bill.getByRole("radio", { name: "On credit" }).or(bill.getByRole("button", { name: "On credit" })).first().click();
  await expect(bill.getByRole("button", { name: /^Save .*to Khata/ })).toBeDisabled();
  await bill.getByRole("button", { name: /Choose customer/ }).click();
  await page.getByPlaceholder("Name or phone").fill("Meera");
  await page.getByRole("option", { name: /Add “Meera”/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Add customer/ }).click();
  await bill.getByRole("button", { name: /^Save .*to Khata/ }).click();
  await expect(page.getByText(/added to their khata/)).toBeVisible();
  await page.goto("/app/customers");
  await page.getByRole("link", { name: "Meera" }).click();
  await expect(page.getByText("Owes you")).toBeVisible();
  await page.getByRole("button", { name: "Receive payment" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Amount").fill("500");
  await expect(d.getByText(/more than/)).toBeVisible();
  await d.getByLabel("Amount").fill("100");
  await d.getByRole("button", { name: /Record payment/ }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText("₹0.00").first()).toBeVisible();
});

test("two counters: a sale on one screen updates the stock on the other", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage(), b = await (await browser.newContext()).newPage(), name = unique("Shared paneer");
  await demo(a, "owner"); await demo(b, "staff");
  await addProduct(a, name, "90", "8");
  await b.goto(`/app/products?q=${encodeURIComponent(name)}`);
  const row = b.getByRole("row", { name: new RegExp(name) });
  await expect(row).toContainText("8");
  await a.goto("/app/sales/new");
  await a.getByPlaceholder("Search or scan a product").fill(name);
  await a.getByRole("button", { name: new RegExp(name) }).first().click();
  await a.getByRole("button", { name: /Take payment/ }).first().click();
  await expect(a.getByText("₹90.00 billed")).toBeVisible();
  await expect(row).toContainText("7");
  await a.context().close(); await b.context().close();
});

test("on a short laptop screen the pay button is always in reach", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  for (const p of [/^Buffalo milk ₹/, /^Fresh curd ₹/, /^Toned milk ₹/]) await page.getByRole("button", { name: p }).click();
  const bill = page.getByLabel("Bill", { exact: true });
  await bill.getByText("Part paid", { exact: true }).click();
  await expect(bill.getByLabel("Paid now")).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(bill.getByRole("button", { name: /^Save .*to Khata/ })).toBeInViewport({ ratio: 1 });
});

test("a product's name stays clear of its price and stock", async ({ page }) => {
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  await expect(page.getByText(/ in all$/).first()).toBeVisible();
  for (const width of [1360, 1100, 768, 375]) {
    await page.setViewportSize({ width, height: 860 });
    const covered = await page.locator("li > button:has(> .line-clamp-2)").evaluateAll((tiles) => tiles.filter((t) => { const [name, foot] = [...t.children].filter((c) => !c.matches(".absolute")).map((c) => c.getBoundingClientRect()), box = t.getBoundingClientRect(); return name!.bottom > foot!.top + 0.5 || foot!.bottom > box.bottom || [...t.querySelectorAll("span")].some((x) => x.getBoundingClientRect().right > box.right + 12); }).map((t) => t.textContent));
    expect(covered, `at ${width}px`).toEqual([]);
  }
});

test("part paid: the bill says what is paid, what is left, and saves exactly that", async ({ page }) => {
  const clean = watch(page);
  await register(page, unique("Part shop"));
  const shop = await api(page);
  await shop.post("/products", { name: "Table butter", sellingPrice: 28500, taxBps: 500, unit: "pack", openingStock: 5 });
  await shop.post("/customers", { name: "Hotel Swagat" });
  await page.goto("/app/sales/new");
  await page.getByRole("button", { name: /^Table butter/ }).click();
  const bill = page.getByLabel("Bill", { exact: true }), lines = bill.getByLabel("What will be saved");
  await expect(lines).toHaveCount(0);
  await expect(bill.getByRole("button", { name: /Take payment/ })).toContainText("₹299.25");
  await bill.getByText("On credit", { exact: true }).click();
  await expect(lines).toHaveText("Invoice total₹299.25Paid now₹0.00Remaining balance₹299.25");
  await bill.getByText("Part paid", { exact: true }).click();
  await bill.getByLabel("Paid now").fill("100");
  await expect(lines).toHaveText("Invoice total₹299.25Paid now₹100.00Remaining balance₹199.25");
  await bill.getByRole("button", { name: /Choose customer/ }).click();
  await page.getByRole("option", { name: /Hotel Swagat/ }).click();
  await bill.getByRole("button", { name: "Save ₹199.25 to Khata" }).click();
  await expect(page.getByText("₹199.25 added to their khata.")).toBeVisible();
  // Home explains the day in the same figures, and the "i" beside it opens without a mouse.
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Net sales today ₹285.00");
  for (const x of ["Today's billing₹299.25", "Less GST₹14.25", "Less returns₹0.00", "Net sales₹285.00"]) await expect(page.locator("main dl").first()).toContainText(x);
  await page.getByRole("button", { name: "What net sales means" }).press("Enter");
  await expect(page.getByText(/GST is left out/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/GST is left out/)).toBeHidden();
  clean();
});
