import { inflateSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, t } from "../src/db/client.ts";
import { business, cash, customer, key, product, sale, stockOf, today, type Shop } from "./helpers.ts";

/** The words on a PDF, in the order they were drawn. */
const pdfText = (pdf: Buffer) => {
  const out: string[] = [];
  for (let at = 0; (at = pdf.indexOf("stream\n", at)) >= 0; ) {
    const from = at + 7, to = pdf.indexOf("endstream", from); at = to + 9;
    let page = ""; try { page = inflateSync(pdf.subarray(from, to)).toString("latin1"); } catch { continue; }
    for (const m of page.matchAll(/\[([^\]]*)\] TJ/g)) out.push([...m[1]!.matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1]!, "hex").toString("latin1")).join("").trim());
  }
  return out;
};
let s: Shop, buyer: string;
beforeAll(async () => { s = await business(); buyer = await customer(s); });

describe("billing", () => {
  it("bills, deducts stock and keeps the balance (the roadmap's example)", async () => {
    const [milk, butter, paneer] = await Promise.all([product(s, { name: "Milk" }), product(s, { name: "Butter", sellingPrice: 25000 }), product(s, { name: "Paneer", sellingPrice: 30000 })]);
    const r = await s.post("/invoices", sale([{ productId: milk.id, quantity: 10, unitPrice: 6000 }, { productId: butter.id, quantity: 2, unitPrice: 25000 }, { productId: paneer.id, quantity: 3, unitPrice: 30000 }], { discount: 10000, customerId: buyer, payment: cash(100000) }));
    expect(r.status).toBe(201);
    expect([r.body.subtotal, r.body.total, r.body.paid, r.body.due]).toEqual([200000, 190000, 100000, 90000]);
    expect(await Promise.all([milk, butter, paneer].map((p) => stockOf(s, p.id)))).toEqual([90, 98, 97]);
  });
  it("two simultaneous sales of the last unit cannot both succeed", async () => {
    const p = await product(s, { openingStock: 1 });
    const rs = await Promise.all(Array.from({ length: 6 }, () => s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { payment: cash(6000) }))));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await stockOf(s, p.id)).toBe(0);
  });
  it("sales sharing products in opposite order don't deadlock", async () => {
    const [a, b] = await Promise.all([product(s), product(s)]);
    const line = (id: string) => ({ productId: id, quantity: 1, unitPrice: 100 });
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => s.post("/invoices", sale(i % 2 ? [line(a.id), line(b.id)] : [line(b.id), line(a.id)], { payment: cash(200) }))));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    expect(new Set(rs.map((r) => r.body.number)).size).toBe(10);
  });
  it("a failed sale leaves stock, numbering and bills untouched", async () => {
    const [a, b] = await Promise.all([product(s, { openingStock: 50 }), product(s, { openingStock: 1 })]);
    const count = async () => (await s.get("/invoices")).body.total;
    const before = await count();
    const [o1] = await db.select().from(t.organizations).where(eq(t.organizations.id, s.orgId));
    const r = await s.post("/invoices", sale([{ productId: a.id, quantity: 5, unitPrice: 100 }, { productId: b.id, quantity: 2, unitPrice: 100 }], { payment: cash(700) }));
    expect([r.status, r.body.error.code]).toEqual([409, "out_of_stock"]);
    const [o2] = await db.select().from(t.organizations).where(eq(t.organizations.id, s.orgId));
    expect([await stockOf(s, a.id), await count(), o2!.nextInvoiceNo]).toEqual([50, before, o1!.nextInvoiceNo]);
  });
  it("the same request sent twice makes one bill", async () => {
    const p = await product(s);
    const body = sale([{ productId: p.id, quantity: 2, unitPrice: 6000 }], { payment: cash(12000) });
    const [a, b] = await Promise.all([s.post("/invoices", body), s.post("/invoices", body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await stockOf(s, p.id)).toBe(98);
  });
  it("won't sell on credit to a stranger or take more than the bill", async () => {
    const p = await product(s), items = [{ productId: p.id, quantity: 1, unitPrice: 6000 }];
    expect((await s.post("/invoices", sale(items))).body.error.fields.customerId).toBeTruthy();
    expect((await s.post("/invoices", sale(items, { payment: cash(6001) }))).status).toBe(422);
    expect(await stockOf(s, p.id)).toBe(100);
  });
  it("keeps finalized bills unchanged when a product is edited or archived", async () => {
    const p = await product(s, { name: "Old name" });
    const inv = (await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { payment: cash(6000) }))).body;
    await s.patch(`/products/${p.id}`, { name: "New name", sellingPrice: 9900 });
    await s.del(`/products/${p.id}`);
    const after = (await s.get(`/invoices/${inv.id}`)).body;
    expect([after.items[0].name, after.items[0].unitPrice, after.total]).toEqual(["Old name", 6000, 6000]);
    expect((await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { payment: cash(6000) }))).status).toBe(422);
  });
  it("edits drafts, then locks them once finalized", async () => {
    const p = await product(s);
    const d = (await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { finalize: false }))).body;
    expect([d.status, d.number, await stockOf(s, p.id)]).toEqual(["draft", null, 100]);
    const edit = { issueDate: today, items: [{ productId: p.id, quantity: 3, unitPrice: 6000 }] };
    expect((await s.patch(`/invoices/${d.id}`, edit)).body.total).toBe(18000);
    expect((await s.post(`/invoices/${d.id}/finalize`, { payment: cash(18000) })).body.status).toBe("finalized");
    expect((await s.patch(`/invoices/${d.id}`, edit)).status).toBe(409);
    expect((await s.del(`/invoices/${d.id}`)).status).toBe(409);
    expect((await s.post(`/invoices/${d.id}/finalize`, {})).status).toBe(409);
  });
  it("writes a PDF", async () => {
    const p = await product(s);
    const inv = (await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 6000 }], { payment: cash(6000) }))).body;
    const r = await s.get(`/invoices/${inv.id}/pdf`);
    expect([r.status, r.headers["content-type"], String(r.body.subarray(0, 5))]).toEqual([200, "application/pdf", "%PDF-"]);
  });
  it("prints the same figures on the PDF as on the bill", async () => {
    const p = await product(s, { name: "Cow ghee", sellingPrice: 28500, taxBps: 500 });
    const inv = (await s.post("/invoices", sale([{ productId: p.id, quantity: 3, unitPrice: 28500 }], { customerId: buyer, discount: 5550, payment: cash(10000) }))).body, item = (await s.get(`/invoices/${inv.id}`)).body.items[0];
    await s.post(`/invoices/${inv.id}/returns`, { items: [{ itemId: item.id, quantity: 1 }], idempotencyKey: key() });
    const now = (await s.get(`/invoices/${inv.id}`)).body, words = pdfText((await s.get(`/invoices/${inv.id}/pdf`)).body), rs = (n: number) => (n / 100).toFixed(2).replace(/(\d)(\d{3}\.)/, "$1,$2");
    expect([now.subtotal, now.discount]).toEqual([85500, 5550]);
    expect(now.due).toBe(now.total - now.returned - now.paid);
    const after = (label: string) => words[words.indexOf(label) + 1];
    expect(Object.fromEntries(["Subtotal", "Discount", "Tax", "Total INR", "Returned", "Paid", "Balance due"].map((l) => [l, after(l)]))).toEqual({ Subtotal: rs(now.subtotal), Discount: `-${rs(now.discount)}`, Tax: rs(now.tax), "Total INR": rs(now.total), Returned: `-${rs(now.returned)}`, Paid: rs(now.paid), "Balance due": rs(now.due) });
    expect(words).toEqual(expect.arrayContaining(["Cow ghee", "3 litres", now.number]));
  });
});

describe("payments, returns and cancellation", () => {
  const credit = async (qty = 4, price = 5000, tax = 0) => { const p = await product(s, { taxBps: tax }); return { p, inv: (await s.post("/invoices", sale([{ productId: p.id, quantity: qty, unitPrice: price }], { customerId: buyer }))).body }; };
  it("part payments leave the right balance and can't overshoot", async () => {
    const { inv } = await credit();
    expect((await s.post(`/invoices/${inv.id}/payments`, { ...cash(7000), idempotencyKey: key() })).body.due).toBe(13000);
    expect((await s.post(`/invoices/${inv.id}/payments`, { ...cash(13001), idempotencyKey: key() })).status).toBe(422);
    expect((await s.post(`/invoices/${inv.id}/payments`, { ...cash(13000), idempotencyKey: key() })).body.due).toBe(0);
  });
  it("a retried payment is recorded once", async () => {
    const { inv } = await credit(), body = { ...cash(5000), idempotencyKey: key() };
    await Promise.all([1, 2, 3].map(() => s.post(`/invoices/${inv.id}/payments`, body)));
    const r = (await s.get(`/invoices/${inv.id}`)).body;
    expect([r.paid, r.payments.length]).toEqual([5000, 1]);
  });
  it("concurrent payments can't overpay a bill", async () => {
    const { inv } = await credit();
    const rs = await Promise.all([1, 2].map(() => s.post(`/invoices/${inv.id}/payments`, { ...cash(15000), idempotencyKey: key() })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 422]);
  });
  it("cancelling restores stock once and refunds what was paid", async () => {
    const { p, inv } = await credit();
    await s.post(`/invoices/${inv.id}/payments`, { ...cash(8000), idempotencyKey: key() });
    const rs = await Promise.all([1, 2].map(() => s.post(`/invoices/${inv.id}/cancel`, { reason: "Mistake" })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    const r = (await s.get(`/invoices/${inv.id}`)).body;
    expect([await stockOf(s, p.id), r.paid, r.payments.map((x: any) => x.amount)]).toEqual([100, 0, [8000, -8000]]);
  });
  it("part returns restock, shrink the balance, then refund the rest", async () => {
    const { p, inv } = await credit(3, 3333, 500);
    await s.post(`/invoices/${inv.id}/payments`, { ...cash(inv.total), idempotencyKey: key() });
    const itemId = (await s.get(`/invoices/${inv.id}`)).body.items[0].id;
    const back = (quantity: number, restock = true) => s.post(`/invoices/${inv.id}/returns`, { items: [{ itemId, quantity }], restock, idempotencyKey: key() });
    const a = await back(1), b = await back(2, false);
    expect(a.body.amount + b.body.amount).toBe(inv.total);
    expect((await back(1)).status).toBe(422);
    const r = (await s.get(`/invoices/${inv.id}`)).body;
    expect([await stockOf(s, p.id), r.due, r.paid]).toEqual([98, 0, 0]);
    expect((await s.post(`/invoices/${inv.id}/cancel`, { reason: "x" })).status).toBe(409);
  });
  it("settles a customer's oldest bills first", async () => {
    const who = await customer(s, "Khata"), p = await product(s);
    const bill = async () => (await s.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 10000 }], { customerId: who }))).body.id;
    const [first, second] = [await bill(), await bill()], k = key();
    expect((await s.post(`/customers/${who}/payments`, { ...cash(15000), idempotencyKey: k })).body.bills).toBe(2);
    await s.post(`/customers/${who}/payments`, { ...cash(15000), idempotencyKey: k });
    expect([(await s.get(`/invoices/${first}`)).body.due, (await s.get(`/invoices/${second}`)).body.due]).toEqual([0, 5000]);
    const c = (await s.get(`/customers/${who}`)).body;
    expect([c.balance, c.statement[0].balance]).toEqual([5000, 5000]);
  });
  it("queues one email however many times it is asked", async () => {
    const { inv } = await credit();
    await Promise.all([1, 2, 3].map(() => s.post(`/invoices/${inv.id}/email`, {})));
    const [n] = await db.select({ n: sql<number>`count(*)` }).from(t.jobs).where(sql`${t.jobs.uniqueKey} like ${`email:invoice:${inv.id}%`}`);
    expect(n!.n).toBe(1);
  });
});
