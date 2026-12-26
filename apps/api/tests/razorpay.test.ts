import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for api.razorpay.com that behaves like the parts we use. */
const calls: { url: string; auth: string; body: any }[] = [];
let payment = { status: "captured", amount: 49900, order_id: "" };
const fake = createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c)).on("end", () => {
    calls.push({ url: `${req.method} ${req.url}`, auth: req.headers.authorization ?? "", body: raw && JSON.parse(raw) });
    const out = req.url === "/v1/orders" ? { id: `order_${calls.length}abc` } : req.url!.endsWith("/capture") ? { status: "captured" } : { id: req.url!.split("/").pop(), ...payment };
    res.setHeader("content-type", "application/json").end(JSON.stringify(out));
  });
});
const SECRET = "test-key-secret", signed = (o: string, p: string) => createHmac("sha256", SECRET).update(`${o}|${p}`).digest("hex");
let h: typeof import("./helpers.ts");
beforeAll(async () => {
  await new Promise<void>((ok) => fake.listen(0, ok));
  Object.assign(process.env, { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_API_URL: `http://localhost:${(fake.address() as AddressInfo).port}` });
  h = await import("./helpers.ts");
});
beforeEach(() => { payment = { status: "captured", amount: 49900, order_id: "" }; });
afterAll(() => void fake.close());

describe("Razorpay test mode", () => {
  const start = async () => { const s = await h.business("free"), o = (await s.post("/subscriptions/checkout", { plan: "pro" })).body; payment.order_id = o.orderRef; return { s, o, plan: async () => (await s.get("/subscriptions/current")).body.plan.id }; };
  it("creates the order on the server, at our price, and never shows the secret", async () => {
    const { o } = await start(), c = calls.findLast((x) => x.url === "POST /v1/orders")!;
    expect(o).toMatchObject({ amount: 49900, simulated: false, keyId: "rzp_test_abc" });
    expect(JSON.stringify(o)).not.toContain(SECRET);
    expect(c.body).toMatchObject({ amount: 49900, currency: "INR" });
    expect(Buffer.from(c.auth.slice(6), "base64").toString()).toBe(`rzp_test_abc:${SECRET}`);
  });
  it("changes the plan once for a genuine payment, however often it is confirmed", async () => {
    const { s, o, plan } = await start(), body = { orderRef: o.orderRef, paymentRef: "pay_1", signature: signed(o.orderRef, "pay_1") };
    const all = await Promise.all([s.post("/subscriptions/verify", body), s.post("/subscriptions/verify", body), s.post("/subscriptions/verify", body)]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await plan()).toBe("pro");
    const ends = Date.parse((await s.get("/subscriptions/current")).body.plan.periodEnd);
    expect((ends - Date.now()) / 864e5).toBeLessThan(32);
  });
  it("refuses a forged signature, a smaller payment, and someone else's order", async () => {
    const { s, o, plan } = await start(), ok = signed(o.orderRef, "pay_2");
    expect((await s.post("/subscriptions/verify", { orderRef: o.orderRef, paymentRef: "pay_2", signature: "0".repeat(64) })).status).toBe(400);
    payment.amount = 100;
    expect((await s.post("/subscriptions/verify", { orderRef: o.orderRef, paymentRef: "pay_2", signature: ok })).status).toBe(400);
    expect((await (await h.business("free")).post("/subscriptions/verify", { orderRef: o.orderRef, paymentRef: "pay_2", signature: ok })).status).toBe(404);
    expect(await plan()).toBe("free");
  });
  it("captures an authorized payment and waits for one that isn't", async () => {
    const { s, o, plan } = await start(), body = { orderRef: o.orderRef, paymentRef: "pay_3", signature: signed(o.orderRef, "pay_3") };
    payment.status = "created"; expect((await s.post("/subscriptions/verify", body)).status).toBe(409); expect(await plan()).toBe("free");
    payment.status = "authorized"; expect((await s.post("/subscriptions/verify", body)).status).toBe(200); expect(await plan()).toBe("pro");
    expect(calls.at(-1)).toMatchObject({ url: "POST /v1/payments/pay_3/capture", body: { amount: 49900 } });
  });
  it("won't start with a live key", async () => {
    vi.resetModules(); const was = process.env.RAZORPAY_KEY_ID; process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
    await expect(import("../src/env.ts")).rejects.toThrow("test keys"); process.env.RAZORPAY_KEY_ID = was;
  });
});

describe("API reference", () => {
  it("serves Swagger UI and a document that covers every route", async () => {
    const { default: request } = await import("supertest");
    const page = await request(h.app).get("/api/v1/docs");
    expect(page.text).toContain("swagger-ui-bundle.js");
    expect((await request(h.app).get("/api/v1/docs/swagger-ui-bundle.js")).status).toBe(200);
    const doc = (await request(h.app).get("/api/v1/openapi.json")).body;
    expect(doc.paths["/organizations/{orgId}/transfers"].post.requestBody).toBeTruthy();
    expect(doc.paths["/organizations/{orgId}/invoices"].get.security).toEqual([{ session: [] }]);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(60);
  });
});
