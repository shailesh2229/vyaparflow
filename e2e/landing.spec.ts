import { expect, test } from "@playwright/test";
import { watch } from "./helpers";

test("a visitor opens the live demo from the homepage and is let in as staff", async ({ page }) => {
  const clean = watch(page);
  await page.goto("/");
  await page.getByRole("main").getByRole("button", { name: "Try Live Demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Staff/ }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("region", { name: "Live demo" })).toContainText("You are signed in as Imran Sheikh (Staff).");
  await expect(page.getByText("Net sales").first()).toBeVisible();
  await expect(page.getByText("Gross profit")).toHaveCount(0);
  clean();
});
test("switching role and leaving the demo", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /^Staff/ }).click();
  await page.getByRole("button", { name: "Switch role" }).click();
  await page.getByRole("menuitem", { name: /Owner/ }).click();
  await expect(page.getByRole("region", { name: "Live demo" })).toContainText("You are signed in as Asha Patel (Owner).");
  await expect(page.getByText("Operating profit").first()).toBeVisible();
  await page.getByRole("button", { name: "Exit demo" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
});
test("the preview does what it says", async ({ page }) => {
  await page.goto("/");
  const p = page.locator("#preview");
  await expect(p.getByText("₹9,235")).toBeVisible();
  await p.getByRole("tab", { name: "Khata" }).click();
  await p.getByRole("button", { name: "Take payment" }).first().click();
  await p.getByRole("tab", { name: "Home" }).click();
  await expect(p.getByText("₹7,395")).toBeVisible();
});
test("every public page opens, and every link on it leads somewhere", async ({ page, request }) => {
  const seen = new Set<string>();
  for (const url of ["/", "/docs", "/privacy", "/terms", "/contact", "/login", "/register"]) {
    expect((await page.goto(url))?.status(), url).toBe(200);
    for (const a of await page.locator("a[href^='/']").all()) seen.add((await a.getAttribute("href"))!);
  }
  for (const href of seen) {
    expect((await request.get(href.split("#")[0]!)).status(), href).toBe(200);
    if (href.includes("#")) { await page.goto(href); await expect(page.locator(`[id="${href.split("#")[1]}"]`), href).toHaveCount(1); }
  }
});
test("no page shows an address or a link that isn't real", async ({ page }) => {
  // These tests build without a support address, GitHub or portfolio link, so none may appear.
  for (const url of ["/", "/contact", "/privacy", "/terms", "/docs", "/architecture", "/case-study"]) {
    await page.goto(url);
    await expect(page.locator("a[href^='mailto:']"), url).toHaveCount(0);
    expect(await page.locator("body").innerText(), url).not.toMatch(/@|\.example|undefined|null/);
  }
  await expect(page.locator("footer").getByRole("link", { name: /GitHub|Portfolio/ })).toHaveCount(0);
  await page.goto("/contact");
  await expect(page.getByText("Our support address isn't ready yet.")).toBeVisible();
});
test("developers can reach the architecture, the case study and the API from the footer", async ({ page }) => {
  for (const [link, heading] of [["Architecture", "Architecture"], ["Case study", "Case study"]] as const) {
    await page.goto("/");
    await page.locator("footer").getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  await page.locator("footer").getByRole("link", { name: "API documentation" }).click();
  await expect(page.getByText("VyaparFlow API").first()).toBeVisible();
});
test("a slow connection sees that the sample shop is on its way", async ({ page }) => {
  await page.route("**/auth/demo", async (r) => { await new Promise((ok) => setTimeout(ok, 600)); await r.continue(); });
  await page.route("**/reports/dashboard**", async (r) => { await new Promise((ok) => setTimeout(ok, 900)); await r.continue(); });
  await page.goto("/");
  await page.getByRole("main").getByRole("button", { name: "Try Live Demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Owner/ }).click();
  await expect(page.getByRole("dialog").getByText("Preparing your sample business.")).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator(".skeleton").first()).toBeVisible();
  await expect(page.getByText("Operating profit").first()).toBeVisible();
  await expect(page.getByText("Preparing your sample business.")).toHaveCount(0);
});
test("the walkthrough video is there, starts only when asked, and plays", async ({ page, request }) => {
  await page.goto("/");
  const video = page.locator("video");
  expect(await video.evaluate((v: HTMLVideoElement) => [v.autoplay, v.controls, v.networkState === v.NETWORK_IDLE && v.readyState === 0])).toEqual([false, true, true]);
  for (const f of ["poster.jpg", "captions.vtt"]) expect((await request.get(`/walkthrough/${f}`)).status(), f).toBe(200);
  const part = await request.get("/walkthrough/walkthrough.mp4", { headers: { range: "bytes=0-99" } });
  expect([part.status(), part.headers()["content-type"]]).toEqual([206, "video/mp4"]);
});
