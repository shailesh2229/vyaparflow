import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { db, t } from "../src/db/client.ts";
import { env } from "../src/env.ts";
import { deliver, queueMail, runNextJob, sweep } from "../src/jobs.ts";
import { sign } from "../src/lib/crypto.ts";
import { app, business, customer, product, sale, type Shop } from "./helpers.ts";

const send = (o: { order: string; amount: number; type?: string; id?: string; signature?: string }) => {
  const raw = JSON.stringify({ event: o.type ?? "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: o.order, amount: o.amount } } } });
  return request(app).post("/api/v1/webhooks/billing").set("Content-Type", "application/json").set("x-razorpay-event-id", o.id ?? randomUUID()).set("x-razorpay-signature", o.signature ?? sign(raw, env.webhookSecret)).send(raw);
};
const checkout = async (s: Shop, plan = "pro") => (await s.post("/subscriptions/checkout", { plan })).body;
const plan = async (s: Shop) => (await s.get("/subscriptions/current")).body.plan;

describe("plan payments", () => {
  it("a signed payment upgrades once; replays change nothing", async () => {
    const s = await business("free"), o = await checkout(s), id = randomUUID();
    const rs = await Promise.all([1, 2, 3].map(() => send({ order: o.orderRef, amount: o.amount, id })));
    expect(rs.map((r) => r.body.outcome).sort()).toEqual(["applied", "duplicate", "duplicate"]);
    const before = await plan(s);
    await send({ order: o.orderRef, amount: o.amount, id });
    // A different event for an order that is already paid must not add another month either.
    expect((await send({ order: o.orderRef, amount: o.amount })).body.outcome).toBe("ignored");
    expect([before.id, (await plan(s)).periodEnd]).toEqual(["pro", before.periodEnd]);
    expect((await s.get("/subscriptions/history")).body).toHaveLength(1);
  });
  it("rejects forged signatures and wrong amounts", async () => {
    const s = await business("free"), o = await checkout(s);
    expect((await send({ order: o.orderRef, amount: o.amount, signature: "0".repeat(64) })).status).toBe(400);
    expect((await send({ order: o.orderRef, amount: 1 })).body.outcome).toBe("ignored");
    expect((await plan(s)).id).toBe("free");
  });
  it("a failed payment leaves the plan alone, and a late failure can't undo success", async () => {
    const s = await business("free"), o = await checkout(s);
    await s.post("/subscriptions/simulate", { orderRef: o.orderRef, outcome: "failure" });
    expect((await plan(s)).id).toBe("free");
    const o2 = await checkout(s, "business");
    await s.post("/subscriptions/simulate", { orderRef: o2.orderRef, outcome: "success" });
    await send({ order: o2.orderRef, amount: o2.amount, type: "payment.failed" });
    expect([(await plan(s)).id, (await s.get("/subscriptions/history")).body[0].status]).toEqual(["business", "paid"]);
  });
  it("the activity log shows each plan change once", async () => {
    const s = await business("free"), log = async () => (await s.get("/activity")).body.filter((x: any) => x.action === "plan.changed").map((x: any) => x.summary).reverse();
    const o = await checkout(s), pay = { orderRef: o.orderRef, outcome: "success" };
    await Promise.all([s.post("/subscriptions/simulate", pay), s.post("/subscriptions/simulate", pay), send({ order: o.orderRef, amount: o.amount })]);
    expect(await log()).toEqual(["Moved to the Pro plan"]);
    const again = await checkout(s);
    await s.post("/subscriptions/simulate", { orderRef: again.orderRef, outcome: "success" });
    await Promise.all([1, 2, 3].map(() => s.post("/subscriptions/cancel", { end: true })));
    expect((await plan(s)).status).toBe("cancelling");
    await s.post("/subscriptions/cancel", { end: false });
    expect(await log()).toEqual(["Moved to the Pro plan", "Renewed the Pro plan for a month", "Set the plan to end after this period", "Kept the paid plan"]);
  });
  it("falls back to Free limits after the grace period and keeps the data", async () => {
    const s = await business("pro"), p = await product(s), end = (days: number) => db.update(t.subscriptions).set({ periodEnd: new Date(Date.now() - days * 864e5) }).where(eq(t.subscriptions.orgId, s.orgId));
    await end(3); expect(await plan(s)).toMatchObject({ id: "pro", status: "past_due" });
    await end(8); expect((await plan(s)).id).toBe("free");
    expect((await s.get(`/products/${p.id}`)).status).toBe(200);
    expect((await s.get("/reports/profit")).status).toBe(402);
  });
});

describe("limits", () => {
  it("holds the product limit when requests race", async () => {
    const s = await business("free");
    await s.post("/products/import", { csv: `name,selling_price\n${Array.from({ length: 48 }, (_, i) => `Item ${i},10`).join("\n")}` });
    const rs = await Promise.all(Array.from({ length: 5 }, () => s.post("/products", { name: "Extra", sellingPrice: 100 })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 201, 402, 402, 402]);
  });
  it("Free is for one person", async () => expect((await (await business("free")).post("/invitations", { email: "x@test.example", role: "staff" })).status).toBe(402));
});

describe("background work", () => {
  it("delivers an email once, even when the job runs again", async () => {
    const mail = { key: randomUUID(), to: "a@test.example", subject: "Hi", body: "Hello" };
    await Promise.all([queueMail(db, mail), queueMail(db, mail)]);
    await deliver(mail); const [first] = await db.select().from(t.emails).where(eq(t.emails.uniqueKey, mail.key));
    await deliver(mail); const all = await db.select().from(t.emails).where(eq(t.emails.uniqueKey, mail.key));
    expect([all.length, +all[0]!.sentAt!]).toEqual([1, +first!.sentAt!]);
  });
  it("workers running side by side never take the same job", async () => {
    const keys = Array.from({ length: 8 }, () => randomUUID());
    for (const key of keys) await queueMail(db, { key, to: "b@test.example", subject: "x", body: "x" });
    const drain = async () => { while (await runNextJob()); };
    await Promise.all([drain(), drain(), drain()]);
    for (const key of keys) { const [j] = await db.select().from(t.jobs).where(eq(t.jobs.uniqueKey, `email:${key}`)); expect([j!.status, j!.attempts]).toEqual(["done", 1]); }
  });
  it("flags an overdue bill once", async () => {
    const s = await business(), p = await product(s), who = await customer(s);
    const inv = (await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { customerId: who }))).body;
    await db.update(t.invoices).set({ dueDate: "2020-01-01" }).where(eq(t.invoices.id, inv.id));
    await sweep(); await sweep();
    expect((await s.get("/notifications")).body.rows.filter((n: any) => n.type === "overdue")).toHaveLength(1);

  });
});

it("documents every route", async () => { const d = (await request(app).get("/api/v1/openapi.json")).body; expect(Object.keys(d.paths).length).toBeGreaterThan(45); });
