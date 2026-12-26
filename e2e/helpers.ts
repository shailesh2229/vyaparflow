import { expect, type Page } from "@playwright/test";

export type Demo = "owner" | "manager" | "accountant" | "staff" | "operator";
/** Signs in through the API the web app uses, so the cookie is the real one. */
export async function demo(page: Page, role: Demo) {
  const r = await page.request.post("/api/v1/auth/demo", { data: { role }, headers: { origin: "http://localhost:3187" } });
  expect(r.ok(), await r.text()).toBeTruthy();
}
let n = 0;
export const unique = (s: string) => `${s} ${Date.now().toString(36)}${process.pid.toString(36)}${n++}`;

/** Fails a test on any page error, or anything the app logs as an error. */
export function watch(page: Page) {
  const seen: string[] = [];
  page.on("pageerror", (e) => seen.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) seen.push(m.text()); });
  return () => expect(seen).toEqual([]);
}
export async function addProduct(page: Page, name: string, price: string, stock: string) {
  await page.goto("/app/products?new=1");
  if (!(await page.getByRole("dialog").isVisible().catch(() => false))) await page.getByRole("button", { name: "Add product" }).first().click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Name").fill(name);
  await d.getByLabel("Selling price").fill(price);
  await d.getByLabel(/Stock right now/).fill(stock);
  await d.getByRole("button", { name: "Add product" }).click();
  await expect(d).toBeHidden();
}
export async function register(page: Page, shop: string) {
  const email = `${unique("owner").replace(/ /g, ".")}@shop.example`;
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Test Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(`e2e-${Date.now()}-pass`);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill(shop);
  await page.getByLabel(/What do you sell/).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page).toHaveURL(/\/app/);
}
/** The shop's own API, as the signed-in person. For setting up what a test needs without clicking through it. */
export async function api(page: Page) {
  const id = (await (await page.request.get("/api/v1/auth/me")).json()).organizations[0].id, url = (p: string) => `/api/v1/organizations/${id}${p}`;
  return {
    get: async (p: string) => (await page.request.get(url(p))).json(),
    post: async (p: string, data: unknown) => { const r = await page.request.post(url(p), { data, headers: { origin: "http://localhost:3187" } }); expect(r.ok(), await r.text()).toBeTruthy(); return r.json(); },
  };
}
