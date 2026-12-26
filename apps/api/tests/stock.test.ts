import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, rows } from "../src/db/client.ts";
import { business, cash, customer, key, product, sale, stockOf, today, type Shop } from "./helpers.ts";

let s: Shop, supplier: string;
beforeAll(async () => { s = await business(); supplier = (await s.post("/suppliers", { name: "Supplier" })).body.id; });
const order = async (productId: string, quantity: number, unitCost: number, o = {}) => (await s.post("/purchases", { supplierId: supplier, orderDate: today, items: [{ productId, quantity, unitCost }], idempotencyKey: key(), ...o })).body;

describe("purchasing", () => {
  it("adds only what arrives, in two deliveries, then closes the order", async () => {
    const p = await product(s, { openingStock: 0 }), po = await order(p.id, 100, 4000);
    expect([po.status, await stockOf(s, p.id)]).toEqual(["ordered", 0]);
    const itemId = (await s.get(`/purchases/${po.id}`)).body.items[0].id;
    const receive = (quantity: number) => s.post(`/purchases/${po.id}/receive`, { items: [{ itemId, quantity }], idempotencyKey: key() });
    expect((await receive(60)).body.status).toBe("partial");
    expect(await stockOf(s, p.id)).toBe(60);
    expect((await receive(41)).status).toBe(422);
    expect((await receive(40)).body.status).toBe("received");
    const r = (await s.get(`/purchases/${po.id}`)).body;
    expect([await stockOf(s, p.id), r.receipts.length, r.owed]).toEqual([100, 2, 400000]);
  });
  it("a retried delivery is counted once", async () => {
    const p = await product(s, { openingStock: 0 }), po = await order(p.id, 10, 100);
    const itemId = (await s.get(`/purchases/${po.id}`)).body.items[0].id, body = { items: [{ itemId, quantity: 5 }], idempotencyKey: key() };
    await Promise.all([1, 2, 3].map(() => s.post(`/purchases/${po.id}/receive`, body)));
    expect(await stockOf(s, p.id)).toBe(5);
  });
  it("pays suppliers only for goods received", async () => {
    const p = await product(s), po = await order(p.id, 10, 1000);
    const pay = (amount: number) => s.post(`/purchases/${po.id}/payments`, { ...cash(amount), idempotencyKey: key() });
    expect((await pay(1)).status).toBe(422);
    const itemId = (await s.get(`/purchases/${po.id}`)).body.items[0].id;
    await s.post(`/purchases/${po.id}/receive`, { items: [{ itemId, quantity: 4 }], idempotencyKey: key() });
    expect((await pay(4000)).body.owed).toBe(0);
    expect((await s.post(`/purchases/${po.id}/close`, {})).body.status).toBe("received");
  });
  it("uses the weighted average cost for profit, frozen at sale time", async () => {
    const p = await product(s, { openingStock: 10, purchasePrice: 1000 });
    await order(p.id, 10, 2000, { receiveNow: true });
    const inv = (await s.post("/invoices", sale([{ productId: p.id, quantity: 4, unitPrice: 5000 }], { payment: cash(20000) }))).body;
    expect(inv.costTotal).toBe(6000);
    await order(p.id, 100, 9000, { receiveNow: true });
    expect((await s.get(`/invoices/${inv.id}`)).body.costTotal).toBe(6000);
  });
});

describe("stock", () => {
  it("adjusts by count, damage and set, and refuses to go negative", async () => {
    const p = await product(s, { openingStock: 10 });
    const adjust = (mode: string, quantity: number, reason = "count") => s.post("/inventory/adjustments", { productId: p.id, mode, quantity, reason });
    expect((await adjust("remove", 2.5, "damage")).body.stock).toBe(7.5);
    expect((await adjust("set", 20)).body.stock).toBe(20);
    expect((await adjust("remove", 21)).status).toBe(409);
    expect((await adjust("set", 20)).status).toBe(422);
  });
  it("alerts once when stock crosses its minimum", async () => {
    const p = await product(s, { name: "Alerting", openingStock: 10, minStock: 5 });
    for (const q of [3, 3, 1]) await s.post("/inventory/adjustments", { productId: p.id, mode: "remove", quantity: q, reason: "damage" });
    const n = (await s.get("/notifications")).body.rows.filter((x: any) => x.title.startsWith("Alerting"));
    expect(n).toHaveLength(1);
  });
  it("the ledger always adds up to the balance", async () => {
    const bad = await rows(db, sql`select p.id from products p left join stock_movements m on m.product_id = p.id group by p.id having p.stock <> coalesce(sum(m.quantity), 0)`);
    expect(bad).toEqual([]);
  });
});

describe("catalogue", () => {
  it("makes a SKU when none is given and refuses duplicates", async () => {
    const p = await product(s, { name: "Zeera" });
    expect(p.sku).toMatch(/^ZEE-\d{4}$/);
    const r = await s.post("/products", { name: "x", sku: p.sku, sellingPrice: 1 });
    expect([r.status, !!r.body.error.fields.sku]).toEqual([409, true]);
  });
  it("imports a CSV, updates by SKU, and rejects the whole file on any bad row", async () => {
    const csv = (rows: string) => ({ csv: `Name,SKU,Unit,Purchase Price,Selling Price,Tax %,Stock\n${rows}` });
    expect((await s.post("/products/import", csv('"Rice, 5kg",RICE5,pack,250,"1,299.50",5,12\nSalt,SALT,pack,10,20,0,40'))).body).toMatchObject({ created: 2, updated: 0 });
    const found = (await s.get("/products?q=RICE5")).body.rows[0];
    expect([found.name, found.sellingPrice, found.stock]).toEqual(["Rice, 5kg", 129950, 12]);
    expect((await s.post("/products/import", csv("Salt,SALT,pack,10,25,0,999"))).body).toMatchObject({ created: 0, updated: 1 });
    expect((await s.get("/products?q=SALT")).body.rows[0].stock).toBe(40);
    const bad = (await s.post("/products/import", csv("Good,GOOD1,pcs,1,2,0,1\nBad,BAD1,bushel,1,2,0,1"))).body;
    expect([bad.created, bad.errors[0].row]).toEqual([0, 3]);
    expect((await s.get("/products?q=GOOD1")).body.total).toBe(0);
  });
  it("treats wildcard characters in search as text", async () => expect((await s.get("/products?q=%25")).body.total).toBe(0));
});

describe("reports agree with hand-checked numbers", () => {
  it("nets returns, tax, cost and expenses", async () => {
    const x = await business(), buyer = await customer(x);
    const p = await product(x, { sellingPrice: 10000, purchasePrice: 6000, taxBps: 1000, openingStock: 50 });
    const inv = (await x.post("/invoices", sale([{ productId: p.id, quantity: 10, unitPrice: 10000 }], { customerId: buyer, payment: cash(50000) }))).body;
    expect(inv.total).toBe(110000);
    const itemId = (await x.get(`/invoices/${inv.id}`)).body.items[0].id;
    await x.post(`/invoices/${inv.id}/returns`, { items: [{ itemId, quantity: 2 }], restock: true, idempotencyKey: key() });
    const gone = (await x.post("/invoices", sale([{ productId: p.id, quantity: 5, unitPrice: 10000 }], { payment: cash(55000) }))).body;
    await x.post(`/invoices/${gone.id}/cancel`, { reason: "x" });
    await x.post("/expenses", { category: "Rent", amount: 7000, date: today, method: "cash" });
    const d = (await x.get("/reports/dashboard?days=30")).body;
    expect([d.net, d.profit, d.expenses, d.counts.receivable, d.today.net]).toEqual([80000, 32000, 7000, 38000, 80000]);
    const profit = (await x.get("/reports/profit")).body;
    expect(profit.rows.reduce((a: number, r: any) => a + r.left, 0)).toBe(25000);
    expect((await x.get("/reports/products")).body.rows[0]).toMatchObject({ qty: 8, net: 80000, profit: 32000 });
    expect((await x.get("/reports/inventory")).body.stats[0].value).toBe(42 * 6000);
    for (const k of ["sales", "expenses", "payments", "customers", "suppliers", "purchases", "employees"]) expect((await x.get(`/reports/${k}`)).status, k).toBe(200);
    expect((await x.get("/reports/customers")).body.rows[0]).toMatchObject({ billed: 88000, balance: 38000 });
    expect((await x.get("/reports/employees")).body.rows[0].net).toBe(80000);
    expect((await x.get("/reports/sales?format=csv")).text).toContain("Net sales (INR)");
  });
});
