import { expect, test } from "@playwright/test";
import { demo } from "./helpers";

const PAGES = ["/app", "/app/sales", "/app/sales/new", "/app/products", "/app/inventory", "/app/inventory?tab=places", "/app/inventory?tab=expiry", "/app/purchases", "/app/customers", "/app/expenses", "/app/reports", "/app/forecast", "/app/team", "/app/activity", "/app/settings", "/app/settings/billing"];
test("nothing runs off the side of a phone", async ({ page }) => {
  test.setTimeout(120_000);
  await demo(page, "owner");
  for (const url of ["/", "/docs", "/contact", "/architecture", "/case-study", ...PAGES]) {
    await page.goto(url);
    await expect(page.locator("h1").first(), url).toBeVisible();
    await page.waitForLoadState("networkidle");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide, `${url} is ${wide}px too wide`).toBeLessThanOrEqual(0);
  }
});
test("a bill can be made with a thumb", async ({ page }) => {
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  await page.getByRole("button", { name: /^Buffalo milk/ }).click();
  await page.getByRole("button", { name: /View bill/ }).click();
  await page.getByRole("button", { name: /Take payment/ }).last().click();
  await expect(page.getByText(/ billed$/)).toBeVisible();
});
test("the chart's figures stay on the screen when touched", async ({ page }) => {
  await demo(page, "owner");
  await page.goto("/app");
  const chart = page.locator(".recharts-surface").first();
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width - 14, box.y + box.height / 2);
  const tip = page.locator(".recharts-tooltip-wrapper").first();
  await expect(tip).toContainText("₹");
  const t = (await tip.boundingBox())!, w = page.viewportSize()!.width;
  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(w);
});
test("categories: the chosen one is brought into view and stays on screen while scrolling", async ({ page }) => {
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  const row = page.getByRole("group", { name: "Category" }), w = page.viewportSize()!.width;
  await expect(row).toBeVisible();
  const all = row.locator("button[aria-pressed]"), last = all.last(), name = (await last.innerText()).trim();
  for (const h of await all.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(40);
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => { const b = (await last.boundingBox())!; return b.x >= 0 && b.x + b.width <= w; }, { message: name }).toBe(true);
  await all.first().click();
  await expect.poll(async () => (await all.first().boundingBox())!.x).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole("button", { name: /^Buffalo milk/ })).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect.poll(async () => Math.round((await row.boundingBox())!.y)).toBeLessThan(70);
  await expect(row).toBeInViewport();
});

/** Nothing here can open a real keyboard. On Android the page shrinks to what is left above it, so the test does the same. */
test("with the keyboard open the field being typed in and the pay button are both on screen", async ({ page }) => {
  const full = page.viewportSize()!, open = { width: full.width, height: 400 };
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  expect(await page.locator("meta[name=viewport]").getAttribute("content")).toContain("interactive-widget=resizes-content");
  await page.setViewportSize(open);
  await page.getByPlaceholder("Search or scan a product").fill("milk");
  await page.getByRole("button", { name: /^Buffalo milk/ }).click();
  await expect(page.getByRole("button", { name: /View bill/ })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(full);
  await page.getByRole("button", { name: /View bill/ }).click();
  const bill = page.getByRole("dialog", { name: "Bill" }), pay = bill.getByRole("button", { name: /Take payment/ });
  await expect(pay).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(350);
  await page.setViewportSize(open);
  for (const field of [bill.getByLabel(/^Quantity of/), bill.getByLabel(/^Price of/), bill.getByLabel("Discount"), bill.getByLabel("Note on the bill")]) {
    await field.tap();
    await expect(field).toBeFocused();
    await field.scrollIntoViewIfNeeded();
    const f = (await field.boundingBox())!, p = (await pay.boundingBox())!;
    expect(f.y).toBeGreaterThanOrEqual(0);
    expect(f.y + f.height).toBeLessThanOrEqual(p.y);
    expect(p.y + p.height).toBeLessThanOrEqual(open.height);
    // Below 16px an iPhone zooms the page in and leaves it there.
    expect(await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  }
});
test("on an iPhone, where the keyboard covers the page, the bill moves up above it", async ({ page }) => {
  await page.addInitScript(() => {
    const v = window.visualViewport!; let kb = 0;
    Object.defineProperty(v, "height", { get: () => innerHeight - kb });
    (window as any).keyboard = (h: number) => { kb = h; v.dispatchEvent(new Event("resize")); };
  });
  await demo(page, "staff");
  await page.goto("/app/sales/new");
  await page.getByRole("button", { name: /^Buffalo milk/ }).click();
  const height = page.viewportSize()!.height, above = async (name: RegExp) => { const b = (await page.getByRole("button", { name }).last().boundingBox())!; return b.y + b.height; };
  await page.evaluate(() => (window as any).keyboard(330));
  await expect.poll(() => above(/View bill/)).toBeLessThanOrEqual(height - 330);
  await page.getByRole("button", { name: /View bill/ }).click();
  await expect.poll(() => above(/Take payment/)).toBeLessThanOrEqual(height - 330);
  await page.evaluate(() => (window as any).keyboard(0));
  await expect.poll(() => above(/Take payment/)).toBeGreaterThan(height - 120);
});

for (const width of [375, 390, 768]) test(`part-paid billing fits a ${width}px screen in all three languages`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 768 ? 1024 : 667 });
  await demo(page, "staff");
  for (const [lang, view, save] of [["en", /View bill/, /^Save ₹.* to Khata/], ["hi", /बिल देखें/, /खाते में लिखें/], ["gu", /બિલ જુઓ/, /ખાતામાં લખો/]] as const) {
    await page.goto("/app/sales/new");
    await page.evaluate((l) => localStorage.setItem("vyapar.lang", l), lang);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    for (const p of [/^Table butter 500 g/, /^Buffalo milk/]) await page.getByRole("button", { name: p }).click();
    await page.getByRole("button", { name: view }).click();
    const sheet = page.getByRole("dialog"), pay = sheet.getByRole("button", { name: save });
    await sheet.getByRole("radiogroup").first().getByRole("radio").nth(1).click();
    await sheet.locator("input[inputmode=decimal]").last().fill("100");
    await page.waitForTimeout(320);
    await expect(pay).toBeInViewport({ ratio: 1 });
    await expect(sheet.locator("dl").last()).toBeInViewport({ ratio: 1 });
    await expect(sheet.locator("dl").last().locator("dd").nth(1)).toHaveText("₹100.00");
    // Nothing wider than the screen, and no button whose words are cut off.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), lang).toBeLessThanOrEqual(0);
    expect(await sheet.locator("button").evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent)), lang).toEqual([]);
  }
});
