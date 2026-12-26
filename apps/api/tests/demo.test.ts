import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, t } from "../src/db/client.ts";
import { env } from "../src/env.ts";
import { sweep } from "../src/jobs.ts";
import { registry } from "../src/lib/http.ts";
import { app, as, business, customer, product, sale, signUp, type Client, type Shop } from "./helpers.ts";

const demoEnv = { demo: env.demo, devTools: env.devTools };
afterEach(() => { Object.assign(env, demoEnv); });

describe("the public demo is walled off from real businesses", () => {
  let real: Shop, sample: Shop, operator: Client, boss: Client, bill: string;
  const makeDemo = (id: string, more = {}) => db.update(t.users).set({ isDemo: true, ...more }).where(eq(t.users.id, id));
  const mailTo = async (to: string) => (await db.select().from(t.jobs)).filter((j) => (j.payload as any).to === to).length;
  beforeAll(async () => {
    const tag = randomUUID().slice(0, 8);
    real = await business("business", { name: `Real shop ${tag}` });
    sample = await business("business", { name: `Sample shop ${tag}` });
    [operator, boss] = await Promise.all([signUp("Sample operator"), signUp("Real operator")]);
    await Promise.all([makeDemo(sample.user.userId), makeDemo(operator.userId, { isPlatformAdmin: true }), db.update(t.users).set({ isPlatformAdmin: true }).where(eq(t.users.id, boss.userId))]);
    const p = await product(sample), c = await customer(sample);
    bill = (await sample.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { customerId: c }))).body.id;
  });

  it("a sample account is a stranger to every route of a real business", async () => {
    const visitor = as(sample.user.cookie, `/api/v1/organizations/${real.orgId}`);
    for (const r of registry.filter((r) => r.path.startsWith("/organizations/:orgId"))) {
      const res = await visitor[r.method === "delete" ? "del" : r.method](r.path.replace("/organizations/:orgId", "").replace(":kind", "sales").replace(/:\w+/g, randomUUID()), r.method === "get" ? undefined : {});
      expect(res.status, `${r.method} ${r.path}`).toBe(404);
    }
    expect((await sample.user.get("/auth/me")).body.organizations.map((o: any) => o.id)).toEqual([sample.orgId]);
  });
  it("the sample operator sees sample shops only; a real one sees everything", async () => {
    const seen = await operator.get("/admin/overview"), all = await boss.get("/admin/overview");
    expect(seen.status).toBe(200);
    expect(seen.text).toContain(sample.orgId);
    expect(seen.text).not.toContain(real.orgId);
    expect(seen.text).not.toContain("Real shop");
    const samples = await db.selectDistinct({ id: t.memberships.orgId }).from(t.memberships).innerJoin(t.users, eq(t.users.id, t.memberships.userId)).where(eq(t.users.isDemo, true));
    expect(seen.body.businesses).toBe(samples.length);
    expect(seen.body).toMatchObject({ failedJobs: [], backups: [], queued: 0, failed: 0 });
    expect(all.text).toContain(real.orgId);
    expect(all.body.businesses).toBeGreaterThan(seen.body.businesses);
  });
  it("the sample operator can't copy the server's data or touch its jobs", async () => {
    expect((await operator.post("/admin/backups", {})).body.error.code).toBe("demo");
    expect((await operator.post(`/admin/jobs/${randomUUID()}/retry`, {})).body.error.code).toBe("demo");
  });
  it("no sample account can send mail to a real person", async () => {
    const someone = `${randomUUID()}@somewhere.example`;
    expect((await sample.post("/invitations", { email: someone, role: "staff" })).body.error.code).toBe("demo");
    expect((await sample.post(`/invoices/${bill}/email`, {})).body.error.code).toBe("demo");
    expect(await mailTo(someone)).toBe(0);
    expect((await db.select().from(t.jobs)).filter((j) => (j.payload as any).invoice?.id === bill)).toHaveLength(0);
  });
  it("it can't open a business, join one, or lock other visitors out", async () => {
    expect((await sample.user.post("/organizations", { name: "Mine now", category: "Dairy" })).body.error.code).toBe("demo");
    await real.post("/invitations", { email: sample.user.email, role: "manager" });
    const [mail] = (await db.select().from(t.jobs)).filter((j) => (j.payload as any).to === sample.user.email && /invited/.test((j.payload as any).subject));
    expect((await sample.user.post("/invitations/accept", { token: new URL((mail!.payload as any).link).searchParams.get("token") })).body.error.code).toBe("demo");
    expect(await db.select().from(t.memberships).where(and(eq(t.memberships.orgId, real.orgId), eq(t.memberships.userId, sample.user.userId)))).toHaveLength(0);
    const helper = await sample.join("staff"), m = (await sample.get("/members")).body.members.find((x: any) => x.userId === helper.userId);
    expect((await sample.patch(`/members/${m.id}`, { active: false })).body.error.code).toBe("demo");
    expect((await sample.user.patch("/auth/me", { name: "Someone else" })).body.error.code).toBe("demo");
  });
  it("one visitor can't see or sign out another", async () => {
    await db.insert(t.sessions).values({ tokenHash: randomUUID(), userId: sample.user.userId, userAgent: "Another visitor", expiresAt: new Date(Date.now() + 864e5) });
    const list = await sample.user.get("/auth/sessions"), [other] = await db.select().from(t.sessions).where(and(eq(t.sessions.userId, sample.user.userId), eq(t.sessions.userAgent, "Another visitor")));
    expect(list.body).toHaveLength(1);
    expect(list.text).not.toContain("Another visitor");
    expect((await sample.user.del(`/auth/sessions/${other!.id}`)).body.error.code).toBe("demo");
  });
  it("on a public server the practice payment works for sample shops only", async () => {
    Object.assign(env, { devTools: false, demo: true });
    expect((await real.post("/subscriptions/checkout", { plan: "business" })).status).toBe(503);
    const [order] = await db.insert(t.subscriptionPayments).values({ orgId: real.orgId, plan: "business", amount: 99900, orderRef: `order_${randomUUID().slice(0, 12)}` }).returning();
    expect((await real.post("/subscriptions/simulate", { orderRef: order!.orderRef, outcome: "success" })).status).toBe(404);
    const o = (await sample.post("/subscriptions/checkout", { plan: "pro" })).body;
    expect((await sample.post("/subscriptions/simulate", { orderRef: o.orderRef, outcome: "success" })).status).toBe(200);
  });
  it("switching the demo off closes the sessions already open", async () => {
    Object.assign(env, { demo: false });
    expect((await sample.user.get("/auth/me")).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/demo").send({ role: "owner" })).status).toBe(404);
    expect((await real.user.get("/auth/me")).status).toBe(200);
  });
  it("sample plans are carried forward, real ones are not", async () => {
    const soon = new Date(Date.now() + 864e5);
    await db.update(t.subscriptions).set({ periodEnd: soon }).where(inArray(t.subscriptions.orgId, [real.orgId, sample.orgId]));
    await sweep();
    const at = async (id: string) => +(await db.select().from(t.subscriptions).where(eq(t.subscriptions.orgId, id)))[0]!.periodEnd!;
    expect(await at(sample.orgId)).toBeGreaterThan(Date.now() + 15 * 864e5);
    expect(await at(real.orgId)).toBe(+soon);
  });
});
