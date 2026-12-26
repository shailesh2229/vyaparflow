import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, rows } from "../src/db/client.ts";
import { sweep } from "../src/jobs.ts";
import { business, cash, editable, key, product, sale, stockOf, today, type Shop } from "./helpers.ts";

const plus = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
const main = async (s: Shop) => (await s.get("/locations")).body[0].id as string;
const godown = async (s: Shop, name = "Godown") => (await s.post("/locations", { name })).body.id as string;
const move = (fromId: string, toId: string, productId: string, quantity: number, idempotencyKey = key()) => ({ fromId, toId, idempotencyKey, items: [{ productId, quantity }] });
const at = async (s: Shop, id: string) => Object.fromEntries((await s.get(`/products/${id}`)).body.locations.map((l: any) => [l.name, l.quantity]));
/** Total, locations, batches and ledger must tell the same story after anything at all. */
async function adds(orgId: string) {
  expect(await rows(db, sql`select p.name from products p where p.org_id = ${orgId} and (
    p.stock <> (select coalesce(sum(quantity), 0) from location_stock where product_id = p.id) or p.stock <> (select coalesce(sum(quantity), 0) from stock_movements where product_id = p.id)
    or (p.track_batches and exists (select 1 from location_stock s where s.product_id = p.id and s.quantity <> (select coalesce(sum(quantity), 0) from batches b where b.product_id = p.id and b.location_id = s.location_id))))`)).toEqual([]);
}

describe("locations", () => {
  let s: Shop, shop: string, store: string;
  beforeAll(async () => { s = await business(); shop = await main(s); store = await godown(s); });

  it("starts every business with one main location", async () => { const list = (await (await business()).get("/locations")).body; expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ name: "Main shop", isDefault: true }); });
  it("moves stock without changing the total or its value", async () => {
    const p = await product(s);
    expect((await s.post("/transfers", move(shop, store, p.id, 30))).status).toBe(201);
    expect(await at(s, p.id)).toEqual({ "Main shop": 70, Godown: 30 });
    const after = (await s.get(`/products/${p.id}`)).body;
    expect([after.stock, after.avgCost]).toEqual([100, 4000]);
    await adds(s.orgId);
  });
  it("sells only what is at the counter, and says where the rest is", async () => {
    const p = await product(s, { openingStock: 10 });
    await s.post("/transfers", move(shop, store, p.id, 8));
    const no = await s.post("/invoices", sale([{ productId: p.id, quantity: 5, unitPrice: 6000 }], { payment: cash(30000) }));
    expect(no.status).toBe(409);
    expect(no.body.error.message).toContain("Another 8 litres is kept elsewhere");
    expect((await s.post("/invoices", sale([{ productId: p.id, quantity: 5, unitPrice: 6000 }], { locationId: store, payment: cash(30000) }))).status).toBe(201);
    expect(await at(s, p.id)).toEqual({ "Main shop": 2, Godown: 3 });
    expect((await s.get(`/products?q=${p.sku}&location=${store}`)).body.rows[0].here).toBe(3);
  });
  it("puts a cancelled sale back where it came from", async () => {
    const p = await product(s, { openingStock: 10 });
    await s.post("/transfers", move(shop, store, p.id, 6));
    const i = (await s.post("/invoices", sale([{ productId: p.id, quantity: 4, unitPrice: 6000 }], { locationId: store, payment: cash(24000) }))).body;
    await s.post(`/invoices/${i.id}/cancel`, { reason: "Mistake" });
    expect(await at(s, p.id)).toEqual({ "Main shop": 4, Godown: 6 });
    await adds(s.orgId);
  });
  it("does a repeated transfer once, and never moves more than is there", async () => {
    const p = await product(s, { openingStock: 10 }), body = move(shop, store, p.id, 4);
    const all = await Promise.all([1, 2, 3].map(() => s.post("/transfers", body)));
    expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
    expect(await at(s, p.id)).toEqual({ "Main shop": 6, Godown: 4 });
    const race = await Promise.all([1, 2, 3].map(() => s.post("/transfers", move(shop, store, p.id, 4))));
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    await adds(s.orgId);
  });
  it("transfers in opposite directions don't deadlock", async () => {
    const a = await product(s, { openingStock: 50 }), b = await product(s, { openingStock: 50 });
    for (const p of [a, b]) await s.post("/transfers", move(shop, store, p.id, 25));
    const both = (from: string, to: string, ids: string[]) => ({ fromId: from, toId: to, idempotencyKey: key(), items: ids.map((productId) => ({ productId, quantity: 1 })) });
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => s.post("/transfers", i % 2 ? both(shop, store, [a.id, b.id]) : both(store, shop, [b.id, a.id]))));
    expect(r.map((x) => x.status)).toEqual(Array(12).fill(201));
    expect(await at(s, a.id)).toEqual({ "Main shop": 25, Godown: 25 });
  });
  it("receives a delivery into the chosen location", async () => {
    const p = await product(s, { openingStock: 0 }), sup = (await s.post("/suppliers", { name: "Mill" })).body.id;
    await s.post("/purchases", { supplierId: sup, orderDate: today, locationId: store, items: [{ productId: p.id, quantity: 12, unitCost: 3000 }], receiveNow: true, idempotencyKey: key() });
    expect(await at(s, p.id)).toEqual({ Godown: 12 });
  });
  it("won't close the main location, or one that holds stock", async () => {
    expect((await s.del(`/locations/${shop}`)).status).toBe(422);
    const x = await godown(s, "Van"), p = await product(s);
    await s.post("/transfers", move(shop, x, p.id, 1));
    expect((await s.del(`/locations/${x}`)).body.error.message).toContain("still holds stock");
    await s.post("/transfers", move(x, shop, p.id, 1));
    expect((await s.del(`/locations/${x}`)).status).toBe(200);
    expect((await s.post("/transfers", move(shop, x, p.id, 1))).status).toBe(422);
    expect((await s.post("/locations", { name: "Van" })).status).toBe(201);
  });
  it("keeps one main location while two people change it", async () => {
    await Promise.all([s.post(`/locations/${store}/default`), s.post(`/locations/${shop}/default`)]);
    expect((await s.get("/locations")).body.filter((l: any) => l.isDefault)).toHaveLength(1);
    await s.post(`/locations/${shop}/default`);
  });
  it("never reaches into another business", async () => {
    const other = await business(), p = await product(other), theirs = await main(other);
    expect((await other.post("/transfers", move(theirs, store, p.id, 1))).status).toBe(404);
    expect((await other.post("/invoices", sale([{ productId: p.id, quantity: 1, unitPrice: 1 }], { locationId: store, payment: cash(1) }))).status).toBe(404);
    expect((await other.patch(`/locations/${store}`, { name: "Mine" })).status).toBe(404);
    expect((await other.get(`/products?location=${store}`)).body.rows[0].here).toBe(0);
  });
  it("staff see where stock is, but can't move it or see its value", async () => {
    const staff = await s.join("staff"), list = await staff.get("/locations");
    expect(list.body[0]).not.toHaveProperty("value");
    expect((await staff.post("/transfers", move(shop, store, (await product(s)).id, 1))).status).toBe(403);
  });
});

describe("what the counter relies on", () => {
  it("reads live stock for just the products on a bill", async () => {
    const s = await business(), a = await product(s), b = await product(s, { name: "Curd" });
    const r = await s.get(`/products?ids=${a.id},not-an-id&location=${await main(s)}`);
    expect(r.body.rows.map((p: any) => [p.id, p.here])).toEqual([[a.id, 100]]);
    expect((await (await business()).get(`/products?ids=${a.id},${b.id}`)).body.rows).toEqual([]);
  });
  it("won't sell half a packet, but will sell half a litre", async () => {
    const s = await business(), pack = await product(s, { unit: "pack" }), loose = await product(s);
    const bill = (id: string) => s.post("/invoices", sale([{ productId: id, quantity: 0.5, unitPrice: 100 }], { payment: cash(50) }));
    expect((await bill(pack.id)).body.error).toMatchObject({ message: "Milk is counted in whole packs.", fields: { [pack.id]: "Whole packs only" } });
    expect(await stockOf(s, pack.id)).toBe(100);
    expect((await bill(loose.id)).status).toBe(201);
  });
});

describe("batches and expiry", () => {
  let s: Shop, shop: string;
  const add = (p: string, quantity: number, batchCode: string, expiryDate: string | null, locationId?: string) => s.post("/inventory/adjustments", { productId: p, mode: "add", quantity, reason: "found", batchCode, expiryDate, locationId });
  const left = async (p: string) => Object.fromEntries((await s.get(`/products/${p}`)).body.batches.map((b: any) => [b.code ?? "none", b.quantity]));
  const buy = (p: string, quantity: number) => s.post("/invoices", sale([{ productId: p, quantity, unitPrice: 100 }], { payment: cash(100 * quantity) }));
  beforeAll(async () => { s = await business(); shop = await main(s); });

  it("sells the batch that expires first, and returns to the batches it came from", async () => {
    const p = await product(s, { unit: "pack", trackBatches: true, openingStock: 0 });
    await add(p.id, 10, "LATE", plus(60)); await add(p.id, 3, "SOON", plus(5));
    const i = (await buy(p.id, 5)).body;
    expect(await left(p.id)).toEqual({ LATE: 8 });
    const item = (await s.get(`/invoices/${i.id}`)).body.items[0].id;
    await s.post(`/invoices/${i.id}/returns`, { items: [{ itemId: item, quantity: 2 }], idempotencyKey: key() });
    await s.post(`/invoices/${i.id}/returns`, { items: [{ itemId: item, quantity: 3 }], idempotencyKey: key() });
    expect(await left(p.id)).toEqual({ SOON: 3, LATE: 10 });
    await adds(s.orgId);
  });
  it("refuses to sell what has expired, but lets you write it off", async () => {
    const p = await product(s, { unit: "pack", trackBatches: true, openingStock: 0 });
    await add(p.id, 4, "OLD", plus(-1)); await add(p.id, 2, "TODAY", today);
    const no = await buy(p.id, 3);
    expect(no.body.error).toMatchObject({ code: "out_of_stock", message: "Only 2 packs of Milk can be sold. The rest has expired." });
    expect((await s.get(`/products?q=${p.sku}&location=${shop}`)).body.rows[0].here).toBe(2);
    expect((await buy(p.id, 2)).status).toBe(201);
    const old = (await s.get("/inventory/batches?filter=expired")).body.rows.find((b: any) => b.productId === p.id);
    expect(old).toMatchObject({ code: "OLD", daysLeft: -1, quantity: 4 });
    expect((await s.post("/inventory/adjustments", { productId: p.id, mode: "remove", quantity: 9, reason: "expired", batchId: old.id })).status).toBe(409);
    await s.post("/inventory/adjustments", { productId: p.id, mode: "remove", quantity: 4, reason: "expired", batchId: old.id });
    expect(await stockOf(s, p.id)).toBe(0);
    await adds(s.orgId);
  });
  it("ten counters can't oversell the last units across batches", async () => {
    const p = await product(s, { unit: "pack", trackBatches: true, openingStock: 0 });
    await add(p.id, 3, "A", plus(3)); await add(p.id, 3, "B", plus(9));
    const r = await Promise.all(Array.from({ length: 10 }, () => buy(p.id, 2)));
    expect(r.filter((x) => x.status === 201)).toHaveLength(3);
    expect(await left(p.id)).toEqual({});
    await adds(s.orgId);
  });
  it("keeps expiry dates when stock moves to another location", async () => {
    const p = await product(s, { unit: "pack", trackBatches: true, openingStock: 0 }), store = await godown(s, "Cold room");
    await add(p.id, 2, "A", plus(3)); await add(p.id, 5, "B", plus(9));
    await s.post("/transfers", move(shop, store, p.id, 4));
    const b = (await s.get(`/products/${p.id}`)).body.batches.map((x: any) => [x.location, x.code, x.quantity]).sort();
    expect(b).toEqual([["Cold room", "A", 2], ["Cold room", "B", 2], ["Main shop", "B", 3]]);
    await adds(s.orgId);
  });
  it("records batch and expiry from a delivery, and can be switched on later", async () => {
    const p = await product(s, { openingStock: 6 }), sup = (await s.post("/suppliers", { name: "Mill" })).body.id;
    const { id } = p, rest = await editable(s, id);
    await s.patch(`/products/${id}`, { ...rest, trackBatches: true });
    expect(await left(id)).toEqual({ none: 6 });
    const po = (await s.post("/purchases", { supplierId: sup, orderDate: today, items: [{ productId: id, quantity: 5, unitCost: 3000 }], idempotencyKey: key() })).body, item = (await s.get(`/purchases/${po.id}`)).body.items[0];
    expect(item.trackBatches).toBe(true);
    await s.post(`/purchases/${po.id}/receive`, { items: [{ itemId: item.id, quantity: 5, batchCode: "M-22", expiryDate: plus(4) }], idempotencyKey: key() });
    expect(await left(id)).toEqual({ "M-22": 5, none: 6 });
    await adds(s.orgId);
    await sweep(); await sweep();
    expect((await s.get("/notifications")).body.rows.filter((n: any) => n.type === "expiry" && n.link.endsWith(id))).toHaveLength(1);
  });
});
