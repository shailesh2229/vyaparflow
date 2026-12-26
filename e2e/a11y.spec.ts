import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { demo } from "./helpers";

for (const theme of ["light", "dark"] as const) for (const [name, urls] of Object.entries({
  public: ["/", "/docs", "/contact", "/architecture", "/case-study", "/login", "/register"],
  shop: ["/app", "/app/sales", "/app/sales/new", "/app/products", "/app/inventory", "/app/inventory?tab=places"],
  office: ["/app/purchases", "/app/customers", "/app/reports", "/app/forecast", "/app/activity", "/app/settings", "/app/team"],
})) test(`${name} pages are readable and usable without a mouse, ${theme}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((t) => localStorage.setItem("vyapar.theme", t), theme);
  if (name !== "public") await demo(page, "owner");
  const found: string[] = [];
  for (const url of urls) {
    await page.goto(url);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    for (const v of r.violations) found.push(`${url} ${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((x) => `${x.target.join(" ")} ${x.any[0]?.message ?? ""}`).join(" | ")}`);
  }
  expect(found).toEqual([]);
});
