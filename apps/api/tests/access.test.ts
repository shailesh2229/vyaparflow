import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { db, t } from "../src/db/client.ts";
import { registry } from "../src/lib/http.ts";
import { app, as, business, cash, customer, key, PASSWORD, product, sale, signUp, stockOf, today, type Shop } from "./helpers.ts";

const base = "/api/v1";
const link = async (to: string, subject: string) => { const jobs = await db.select().from(t.jobs); const j = jobs.filter((x) => (x.payload as any).to === to && (x.payload as any).subject.includes(subject)).at(-1)!; return new URL((j.payload as any).link).searchParams.get("token")!; };

describe("sign in", () => {
  it("never stores the password or session token as given", async () => {
    const u = await signUp();
    const [row] = await db.select().from(t.users).where(eq(t.users.id, u.userId));
    const [sess] = await db.select().from(t.sessions).where(eq(t.sessions.userId, u.userId));
    expect(row!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.cookie).not.toContain(sess!.tokenHash);
  });
  it("sets a protected cookie", async () => {
    const u = await signUp();
    const r = await request(app).post(`${base}/auth/login`).send({ email: u.email.toUpperCase(), password: PASSWORD });
    expect(r.headers["set-cookie"]![0]).toMatch(/HttpOnly.*SameSite=Lax/i);
  });
  it("answers the same for a wrong password and an unknown address", async () => {
    const u = await signUp();
    const [a, b] = await Promise.all([u.email, "nobody@test.example"].map((email) => request(app).post(`${base}/auth/login`).send({ email, password: "wrong" })));
    expect([a!.status, a!.body]).toEqual([b!.status, b!.body]);
  });
  it("refuses duplicate accounts and short passwords", async () => {
    const u = await signUp();
    expect((await request(app).post(`${base}/auth/register`).send({ name: "x", email: u.email, password: PASSWORD })).status).toBe(409);
    expect((await request(app).post(`${base}/auth/register`).send({ name: "x", email: "a@b.co", password: "short" })).body.error.fields.password).toBeTruthy();
  });
  it("ends the session on sign out and on expiry", async () => {
    const u = await signUp(), v = await signUp();
    await u.post("/auth/logout", {});
    expect((await u.get("/auth/me")).status).toBe(401);
    await db.update(t.sessions).set({ expiresAt: new Date(0) }).where(eq(t.sessions.userId, v.userId));
    expect((await v.get("/auth/me")).status).toBe(401);
  });
  it("resets a password once and signs every device out", async () => {
    const u = await signUp();
    await request(app).post(`${base}/auth/forgot-password`).send({ email: u.email });
    const token = await link(u.email, "Reset"), reset = () => request(app).post(`${base}/auth/reset-password`).send({ token, password: "a brand new one" });
    const rs = await Promise.all([reset(), reset()]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 422]);
    expect((await u.get("/auth/me")).status).toBe(401);
    expect((await request(app).post(`${base}/auth/login`).send({ email: u.email, password: "a brand new one" })).status).toBe(200);
  });
  it("won't use an email link for a password reset", async () => { const u = await signUp(); expect((await request(app).post(`${base}/auth/reset-password`).send({ token: await link(u.email, "Confirm"), password: PASSWORD })).status).toBe(422); });
  it("refuses writes sent from another site", async () => { const u = await signUp(); expect((await request(app).post(`${base}/auth/logout`).set("Cookie", u.cookie).set("Origin", "https://evil.example")).status).toBe(403); });
});

describe("one business cannot touch another", () => {
  let a: Shop, b: Shop, ids: Record<string, string>;
  beforeAll(async () => {
    [a, b] = await Promise.all([business(), business()]);
    const p = await product(a, { sku: "SAME-1" });
    await product(b, { sku: "SAME-1" });
    const cust = await customer(a), sup = (await a.post("/suppliers", { name: "S" })).body.id;
    ids = {
      products: p.id, customers: cust, suppliers: sup,
      invoices: (await a.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { customerId: cust }))).body.id,
      purchases: (await a.post("/purchases", { supplierId: sup, orderDate: today, items: [{ productId: p.id, quantity: 1, unitCost: 1 }], idempotencyKey: key() })).body.id,
      expenses: (await a.post("/expenses", { category: "Rent", amount: 1, date: today, method: "cash" })).body.id,
    };
  });
  it("every business route is closed to outsiders", async () => {
    const intruder = as(b.user.cookie), routes = registry.filter((r) => r.path.startsWith("/organizations/:orgId"));
    expect(routes.length).toBeGreaterThan(50);
    for (const r of routes) {
      const path = r.path.replace(":orgId", a.orgId).replace(":kind", "sales").replace(":id", ids.invoices!);
      const res = await intruder[r.method === "delete" ? "del" : r.method](path, r.method === "get" ? undefined : {});
      expect(res.status, `${r.method} ${r.path}`).toBe(404);
    }
  });
  it("every business route needs a session", async () => { for (const r of registry.filter((r) => r.path.startsWith("/organizations"))) expect((await request(app)[r.method](base + r.path.replace(/:\w+/g, a.orgId))).status, r.path).toBe(401); });
  it("another business's record ids are not found from your own", async () => {
    for (const [k, id] of Object.entries(ids)) {
      if (k !== "expenses") expect((await b.get(`/${k}/${id}`)).status, k).toBe(404);
      if (k !== "purchases" && k !== "invoices") expect((await b.del(`/${k}/${id}`)).status, k).toBe(404);
    }
    expect((await b.get(`/invoices/${ids.invoices}/pdf`)).status).toBe(404);
    expect((await b.post(`/invoices/${ids.invoices}/payments`, { ...cash(1), idempotencyKey: key() })).status).toBe(404);
    expect((await b.post("/inventory/adjustments", { productId: ids.products, mode: "add", quantity: 1, reason: "count" })).status).toBe(404);
  });
  it("can't bill with, or for, another business's records", async () => {
    const mine = await product(b);
    expect((await b.post("/invoices", sale([{ productId: ids.products!, quantity: 1, unitPrice: 1 }], { payment: cash(1) }))).status).toBe(404);
    expect((await b.post("/invoices", sale([{ productId: mine.id, quantity: 1, unitPrice: 1 }], { customerId: ids.customers }))).status).toBe(404);
    expect([await stockOf(a, ids.products!), await stockOf(b, mine.id)]).toEqual([99, 100]);
  });
  it("the database itself refuses a cross-business link", async () => {
    const place = (await b.get("/locations")).body[0].id;
    const e: any = await db.insert(t.stockMovements).values({ orgId: b.orgId, productId: ids.products!, locationId: place, type: "opening", quantity: 1, balanceAfter: 1, unitCost: 0 }).catch((x) => x);
    expect(e.cause.code).toBe("23503");
  });
  it("exports and lists stay inside the business", async () => { expect((await b.get("/products?q=SAME-1")).body.total).toBe(1); expect((await b.get("/customers/export")).text).not.toContain("Demo Customer"); });
});

describe("roles", () => {
  let s: Shop, staff: Awaited<ReturnType<Shop["join"]>>, accountant: typeof staff, manager: typeof staff, p: any;
  beforeAll(async () => { s = await business(); [staff, accountant, manager] = await Promise.all([s.join("staff"), s.join("accountant"), s.join("manager")]) as any; p = await product(s); });
  it("staff can bill but not manage, even by calling the API directly", async () => {
    const inv = await staff.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { payment: cash(6000) }));
    expect(inv.status).toBe(201);
    const tries = await Promise.all([staff.post("/products", { name: "x", sellingPrice: 1 }), staff.post(`/invoices/${inv.body.id}/cancel`, { reason: "x" }), staff.get("/expenses"), staff.get("/reports/profit"), staff.get("/reports/sales"), staff.get("/suppliers"), staff.get("/members"), staff.post("/subscriptions/checkout", { plan: "pro" }), staff.post("/subscriptions/cancel", {}), staff.patch("", { name: "x", category: "y" }), staff.get("/activity"), staff.get("/products/export")]);
    expect(tries.map((r) => r.status)).toEqual(tries.map(() => 403));
  });
  it("staff never receive cost or profit figures", async () => {
    const all = await Promise.all(["/products", `/products/${p.id}`, "/invoices", "/reports/dashboard", "/inventory/movements", "/inventory/low-stock"].map((x) => staff.get(x)));
    for (const r of all) { expect(r.status).toBe(200); expect(r.text).not.toMatch(/avgCost|purchasePrice|costTotal|unitCost|"cost"|profit|payable|expenses/); }
  });
  it("accountants see profit and record expenses but can't change stock or cancel", async () => {
    expect((await accountant.get("/reports/profit")).status).toBe(200);
    expect((await accountant.post("/expenses", { category: "Rent", amount: 5, date: today, method: "upi" })).status).toBe(201);
    expect((await accountant.post("/inventory/adjustments", { productId: p.id, mode: "add", quantity: 1, reason: "found" })).status).toBe(403);
  });
  it("managers run the shop but not the team, plan or settings", async () => {
    expect((await manager.patch(`/products/${p.id}`, { name: "Milk", sellingPrice: 6100, unit: "litre" })).status).toBe(200);
    expect((await Promise.all([manager.get("/members"), manager.get("/subscriptions/current"), manager.patch("", { name: "x", category: "y" })])).map((r) => r.status)).toEqual([403, 403, 403]);
  });
  it("removing access takes effect at once", async () => {
    const temp = await s.join("staff"), m = (await s.get("/members")).body.members.find((x: any) => x.userId === temp.userId);
    expect((await temp.get("/products")).status).toBe(200);
    expect((await s.patch(`/members/${m.id}`, { active: false })).status).toBe(200);
    expect((await temp.get("/products")).status).toBe(404);
  });
  it("an owner can't lock themselves out", async () => { const me = (await s.get("/members")).body.members.find((x: any) => x.role === "owner"); expect((await s.patch(`/members/${me.id}`, { role: "staff" })).status).toBe(403); });
  it("operator pages are for operators only", async () => expect((await s.user.get("/admin/overview")).status).toBe(403));
});

describe("invitations", () => {
  it("brings a colleague in with the chosen role, once", async () => {
    const s = await business(), u = await signUp("Colleague"), other = await signUp();
    expect((await s.post("/invitations", { email: u.email, role: "owner" })).status).toBe(422);
    expect((await s.post("/invitations", { email: u.email, role: "manager" })).status).toBe(201);
    const token = await link(u.email, "invited you");
    expect((await other.post("/invitations/accept", { token })).status).toBe(403);
    expect((await u.post("/invitations/accept", { token })).body.orgId).toBe(s.orgId);
    expect((await u.post("/invitations/accept", { token })).status).toBe(422);
    expect((await u.get(`/organizations/${s.orgId}`)).body.role).toBe("manager");
  });
});
