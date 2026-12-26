import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { parseCsv } from "@vyapar/shared";
import { db, t } from "../src/db/client.ts";
import { dailySummaries } from "../src/jobs.ts";
import { business, cash, customer, editable, key, product, sale, today, type Shop } from "./helpers.ts";

const ago = (n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

describe("figures agree everywhere", () => {
  let s: Shop;
  beforeAll(async () => {
    s = await business("business", { taxInclusive: true });
    const p = await product(s, { sellingPrice: 11800, purchasePrice: 7000, taxBps: 1800, openingStock: 200 }), c = await customer(s);
    const bill = (o: Record<string, unknown>, quantity = 2) => s.post("/invoices", sale([{ productId: p.id, quantity, unitPrice: 11800 }], o));
    await bill({ payment: cash(23600) });
    await bill({ customerId: c, payment: cash(3600) });
    await bill({ customerId: c, issueDate: ago(3), discount: 1111, payment: null }, 3);
    await bill({ issueDate: ago(12), payment: cash(11800) }, 1);
    const back = (await bill({ payment: cash(23600) })).body, item = (await s.get(`/invoices/${back.id}`)).body.items[0].id;
    await s.post(`/invoices/${back.id}/returns`, { items: [{ itemId: item, quantity: 1 }], idempotencyKey: key() });
    const gone = (await bill({ payment: cash(23600) })).body;
    await s.post(`/invoices/${gone.id}/cancel`, { reason: "Mistake" });
    for (const [amount, date] of [[5000, today], [2500, ago(5)], [9999, ago(20)]] as const) await s.post("/expenses", { category: "Rent", amount, date, method: "cash" });
  });
  const stat = (r: any, label: string) => r.body.stats.find((x: any) => x.label === label)?.value;

  it.each([["the last 7 days", ago(6), today], ["one day", today, today], ["a range of my own", ago(13), ago(2)]])("dashboard equals the reports for %s", async (_n, from, to) => {
    const q = `?from=${from}&to=${to}`, d = (await s.get(`/reports/dashboard${q}`)).body;
    const [sales, profit, expenses, products, payments] = await Promise.all(["sales", "profit", "expenses", "products", "payments"].map((k) => s.get(`/reports/${k}${q}`)));
    const sum = (r: any, k: string) => r.body.rows.reduce((a: number, x: any) => a + x[k], 0);
    expect(d.range).toEqual({ from, to });
    expect(d.net).toBe(stat(sales, "Net sales")); expect(d.net).toBe(sum(sales, "net")); expect(d.net).toBe(sum(products, "net")); expect(d.net).toBe(d.series.reduce((a: number, x: any) => a + x.net, 0));
    expect(d.profit).toBe(stat(profit, "Gross profit")); expect(d.profit).toBe(sum(profit, "profit")); expect(d.profit).toBe(sum(products, "profit"));
    expect(d.expenses).toBe(stat(expenses, "Total spent"));
    expect(d.operating).toBe(d.profit - d.expenses); expect(d.operating).toBe(stat(profit, "Operating profit"));
    expect(d.bills).toBe(stat(sales, "Bills"));
    expect(d.methods.reduce((a: number, x: any) => a + x.amount, 0)).toBe(sum(payments, "net"));
  });
  it("shows how today's billing becomes net sales, line by line, to the paisa", async () => {
    const shop = await business("business"), ghee = await product(shop, { sellingPrice: 28500, taxBps: 500 }), milk = await product(shop, { sellingPrice: 6600 });
    const day = async () => (await shop.get("/reports/dashboard")).body.today, buyer = await customer(shop);
    const old = (await shop.post("/invoices", sale([{ productId: milk.id, quantity: 3, unitPrice: 6600 }], { issueDate: ago(1), payment: cash(19800) }))).body;
    expect(await day()).toMatchObject({ bills: 0, billed: 0, gst: 0, returns: 0, net: 0 });
    expect((await shop.post("/invoices", sale([{ productId: ghee.id, quantity: 1, unitPrice: 28500 }], { customerId: buyer, payment: cash(10000) }))).body).toMatchObject({ total: 29925, paid: 10000, due: 19925 });
    await shop.post(`/invoices/${old.id}/returns`, { items: [{ itemId: (await shop.get(`/invoices/${old.id}`)).body.items[0].id, quantity: 2 }], idempotencyKey: key() });
    expect(await day()).toEqual({ bills: 1, billed: 29925, gst: 1425, returns: 13200, net: 15300, yesterday: 19800 });
    // Goods that carried GST, a price that includes it, a discount, and a cancelled bill.
    for (const x of [await day(), (await s.get("/reports/dashboard")).body.today]) expect(x.billed - x.gst - x.returns).toBe(x.net);
  });
  it("files for a spreadsheet hold the same figures as the books", async () => {
    const books = (await db.select().from(t.invoices).where(eq(t.invoices.orgId, s.orgId))), rows = parseCsv((await s.get("/invoices/export")).text), head = rows[0]!, col = (n: string) => rows.slice(1).map((r) => Math.round(Number(r[head.indexOf(n)]) * 100)).reduce((a, b) => a + b, 0);
    expect(rows).toHaveLength(books.length + 1);
    for (const k of ["subtotal", "discount", "tax", "total", "returned", "paid"] as const) expect(col(k), k).toBe(books.reduce((a, i) => a + i[k], 0));
    const q = `?from=${ago(13)}&to=${today}`, json = (await s.get(`/reports/profit${q}`)).body, csv = parseCsv((await s.get(`/reports/profit${q}&format=csv`)).text);
    json.columns.forEach((c: any, n: number) => { if (c.type === "money") expect(csv.slice(1).map((r) => Math.round(Number(r[n]) * 100)), c.label).toEqual(json.rows.map((r: any) => r[c.key])); });
  });
  it("splits sales into paid at the counter and on credit", async () => {
    const { split } = (await s.get(`/reports/dashboard?from=${ago(3)}&to=${today}`)).body;
    expect(split).toEqual({ cash: 23600 + 3600 + 11800, credit: 20000 + 35400 - 1111, creditBills: 2 });
  });
  it("values stock the same on the dashboard, the product list, the report and the locations", async () => {
    const d = (await s.get("/reports/dashboard")).body, places = (await s.get("/locations")).body;
    expect(d.stock.cost).toBe((await s.get("/products")).body.summary.value);
    expect(d.stock.cost).toBe(stat(await s.get("/reports/inventory"), "Value at cost"));
    expect(d.stock.cost).toBe(places.reduce((a: number, l: any) => a + l.value, 0));
    expect(d.stock).toMatchObject({ products: 1, idle: 0 });
  });
  it("gives staff the shop's day without a single cost figure", async () => {
    const d = (await (await s.join("staff")).get("/reports/dashboard")).body;
    for (const k of ["profit", "operating", "expenses", "stock", "payable"]) expect(d).not.toHaveProperty(k);
    expect(d.activity).toEqual([]);
    expect(d.series[0]).not.toHaveProperty("profit");
  });
  it("refuses a backwards or endless range", async () => { expect((await s.get(`/reports/dashboard?from=${today}&to=${ago(2)}`)).status).toBe(422); expect((await s.get(`/reports/dashboard?from=2001-01-01&to=${today}`)).status).toBe(422); });
});

describe("forecast", () => {
  it("waits for enough history, then says what to reorder", async () => {
    const s = await business(), p = await product(s, { openingStock: 1000, minStock: 5 });
    expect((await s.get("/reports/forecast")).body).toMatchObject({ ready: false, need: 14 });
    for (let d = 28; d >= 1; d--) await s.post("/invoices", sale([{ productId: p.id, quantity: 2, unitPrice: 6000 }], { issueDate: ago(d), payment: cash(12000) }));
    await s.post("/inventory/adjustments", { productId: p.id, mode: "set", quantity: 10, reason: "count" });
    const f = (await s.get("/reports/forecast?days=14")).body;
    expect(f).toMatchObject({ ready: true, total: 168000, recent: 168000, missed: 0 });
    expect(f.products[0]).toMatchObject({ perDay: 2, need: 28, daysLeft: 5, suggest: 23 });
    expect((await (await s.join("staff")).get("/reports/forecast")).status).toBe(403);
  });
});

describe("activity log", () => {
  it("keeps the values before and after an edit", async () => {
    const s = await business(), p = await product(s);
    const { id } = p, rest = await editable(s, id);
    await s.patch(`/products/${id}`, { ...rest, sellingPrice: 6500, name: "Full cream milk" });
    const [e] = (await s.get("/activity")).body;
    expect(e).toMatchObject({ action: "product.updated", changes: [{ field: "Name", before: "Milk", after: "Full cream milk" }, { field: "Selling price", kind: "money", before: 6000, after: 6500 }] });
    await s.post("/inventory/adjustments", { productId: id, mode: "set", quantity: 90, reason: "count" });
    expect((await s.get("/activity")).body[0].changes).toEqual([{ field: "Stock at Main shop", kind: "number", before: 100, after: 90 }]);
    await s.post("/products/bulk", { ids: [id], action: "price", percent: 10 });
    expect((await s.get("/activity")).body[0].changes).toEqual([{ field: "Full cream milk: selling price", kind: "money", before: 6500, after: 7150 }]);
  });
  it("can't be rewritten or erased, even from inside the database", async () => {
    const s = await business();
    const code = async (p: Promise<unknown>) => p.then(() => "allowed", (e) => String(e.cause.message));
    expect(await code(db.update(t.auditLogs).set({ summary: "x" }).where(eq(t.auditLogs.orgId, s.orgId)))).toContain("append-only");
    expect(await code(db.delete(t.auditLogs).where(eq(t.auditLogs.orgId, s.orgId)))).toContain("append-only");
    await db.delete(t.organizations).where(eq(t.organizations.id, s.orgId));
    expect(await db.select().from(t.auditLogs).where(eq(t.auditLogs.orgId, s.orgId))).toEqual([]);
  });
});

describe("exports and mail", () => {
  it("lets only the owner download everything, and only their own", async () => {
    const s = await business(), other = await business(); await product(s, { name: "Mine" }); await product(other, { name: "Theirs" });
    const r = await s.get("/export");
    expect(r.body.products.map((p: any) => p.name)).toEqual(["Mine"]);
    expect(r.text).not.toContain("password");
    expect((await (await s.join("manager")).get("/export")).status).toBe(403);
  });
  it("sends the morning summary once a day, to owners who asked", async () => {
    const s = await business(); await product(s, { openingStock: 1, minStock: 5 });
    const morning = new Date(`${today}T09:30:00+05:30`), mine = async () => (await db.select().from(t.jobs).where(sql`${t.jobs.uniqueKey} like ${`email:daily:${s.orgId}:%`}`));
    await dailySummaries(morning); expect(await mine()).toHaveLength(0);
    await s.patch("", { name: "Shop", category: "Dairy", dailyEmail: true });
    await dailySummaries(new Date(`${today}T05:00:00+05:30`)); expect(await mine()).toHaveLength(0);
    await dailySummaries(morning); await dailySummaries(morning);
    const [job, ...more] = await mine();
    expect(more).toEqual([]);
    expect((job!.payload as any).body).toContain("1 product needs restocking");
  });
});
