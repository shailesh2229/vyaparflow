import { and, desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import type { z } from "zod";
import { averageCost, formatMoney, lineAmount, listQuery, paymentBody, proportion, purchaseBody, receiveBody, roundQty } from "@vyapar/shared";
import { db, t, type Tx } from "../db/client.ts";
import { audit, now, today, type Ctx } from "../lib/context.ts";
import { conflict, invalid, notFound, violated } from "../lib/errors.ts";
import { tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { like } from "./products.ts";
import { lockProducts, moveStock, pickLocation } from "./stock.ts";

export const purchases = Router();
const org = tenant(purchases);
const O = t.purchases, L = t.purchaseItems;
const TOPICS = ["products", "purchases", "suppliers", "reports"] as const;

async function lock(tx: Tx, c: Ctx, id: string) {
  const [p] = await tx.select().from(O).where(and(eq(O.orgId, c.orgId), eq(O.id, id))).for("no key update");
  if (!p) throw notFound("That order");
  return p;
}

async function receive(tx: Tx, c: Ctx, id: string, body: z.output<typeof receiveBody>) {
  const po = await lock(tx, c, id);
  const [seen] = await tx.select().from(t.purchaseReceipts).where(and(eq(t.purchaseReceipts.orgId, c.orgId), eq(t.purchaseReceipts.idempotencyKey, body.idempotencyKey)));
  if (seen) return po;
  if (po.status === "cancelled" || po.status === "received") throw conflict(po.status === "received" ? "Everything on this order has already arrived." : "This order was cancelled.");
  const items = new Map((await tx.select().from(L).where(eq(L.purchaseId, id))).map((i) => [i.id, i]));
  const place = await pickLocation(tx, c.orgId, body.locationId ?? po.locationId);
  if (new Set(body.items.map((b) => b.itemId)).size !== body.items.length) throw invalid("The same item is listed twice.");
  const products = await lockProducts(tx, c.orgId, body.items.map((b) => { const i = items.get(b.itemId); if (!i) throw notFound("An item on this order"); return i.productId; }));
  let value = 0;
  const lines = [], moves = [];
  for (const b of body.items) {
    const i = items.get(b.itemId)!, p = products.get(i.productId)!;
    const open = roundQty(i.quantity - i.receivedQty);
    if (b.quantity > open) throw invalid(`Only ${open} ${i.unit} of ${i.name} is still due.`, { [i.id]: `At most ${open}` });
    value += proportion(i.total, i.quantity, i.receivedQty, b.quantity);
    i.receivedQty = roundQty(i.receivedQty + b.quantity);
    await tx.update(L).set({ receivedQty: i.receivedQty }).where(eq(L.id, i.id));
    await tx.update(t.products).set({ purchasePrice: i.unitCost }).where(and(eq(t.products.orgId, c.orgId), eq(t.products.id, p.id)));
    moves.push({ productId: p.id, quantity: b.quantity, batchCode: b.batchCode, expiryDate: b.expiryDate, unitCost: i.unitCost, avgCost: averageCost(p.stock, p.avgCost, b.quantity, i.unitCost) });
    lines.push({ name: i.name, unit: i.unit, quantity: b.quantity });
  }
  await moveStock(tx, c, products, moves, { type: "purchase", locationId: place.id, refType: "purchase", refId: id, refLabel: po.number });
  await tx.insert(t.purchaseReceipts).values({ orgId: c.orgId, purchaseId: id, value, lines, note: body.note, date: today(c), userId: c.userId, idempotencyKey: body.idempotencyKey, createdAt: now(c) });
  const complete = [...items.values()].every((i) => i.receivedQty >= i.quantity);
  const [u] = await tx.update(O).set({ status: complete ? "received" : "partial", received: sql`${O.received} + ${value}` }).where(eq(O.id, id)).returning();
  await audit(tx, c, "purchase.received", `Received ${formatMoney(value)} of goods on ${po.number}`, "purchase", id, [{ field: "Goods received", kind: "money", before: po.received, after: po.received + value }]);
  return u!;
}
export const receivePurchase = (c: Ctx, id: string, body: z.output<typeof receiveBody>) => db.transaction((tx) => receive(tx, c, id, body));

export async function createPurchase(c: Ctx, body: z.output<typeof purchaseBody>) {
  const existing = () => db.select().from(O).where(and(eq(O.orgId, c.orgId), eq(O.idempotencyKey, body.idempotencyKey))).then((r) => r[0]);
  const again = await existing();
  if (again) return again;
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(t.suppliers).where(and(eq(t.suppliers.orgId, c.orgId), eq(t.suppliers.id, body.supplierId)));
    if (!s) throw notFound("That supplier");
    const place = await pickLocation(tx, c.orgId, body.locationId);
    const products = new Map((await tx.select().from(t.products).where(and(eq(t.products.orgId, c.orgId), sql`${t.products.id} in ${body.items.map((i) => i.productId)}`))).map((p) => [p.id, p]));
    for (const i of body.items) if (!products.has(i.productId)) throw notFound("A product on this order");
    const [o] = await tx.update(t.organizations).set({ nextPurchaseNo: sql`${t.organizations.nextPurchaseNo} + 1` }).where(eq(t.organizations.id, c.orgId)).returning();
    const number = `PO-${body.orderDate.slice(0, 4)}-${String(o!.nextPurchaseNo - 1).padStart(4, "0")}`;
    const lines = body.items.map((i, position) => { const p = products.get(i.productId)!; return { orgId: c.orgId, productId: p.id, position, name: p.name, sku: p.sku, unit: p.unit, quantity: i.quantity, unitCost: i.unitCost, total: lineAmount(i.quantity, i.unitCost) }; });
    const [po] = await tx.insert(O).values({ orgId: c.orgId, number, supplierId: s.id, locationId: place.id, orderDate: body.orderDate, expectedDate: body.expectedDate, supplierInvoiceNo: body.supplierInvoiceNo, notes: body.notes, total: lines.reduce((a, l) => a + l.total, 0), createdBy: c.userId, idempotencyKey: body.idempotencyKey, createdAt: now(c) }).returning();
    const saved = await tx.insert(L).values(lines.map((l) => ({ ...l, purchaseId: po!.id }))).returning();
    await audit(tx, c, "purchase.ordered", `Ordered ${formatMoney(po!.total)} from ${s.name} (${number})`, "purchase", po!.id);
    return body.receiveNow ? receive(tx, c, po!.id, { items: saved.map((i) => ({ itemId: i.id, quantity: i.quantity })), note: null, idempotencyKey: `${body.idempotencyKey}:all` }) : po!;
  }).catch(async (e) => { const won = violated(e)?.includes("idempotency") ? await existing() : undefined; if (won) return won; throw e; });
}

export async function paySupplier(c: Ctx, id: string, body: z.output<typeof paymentBody>) {
  return db.transaction(async (tx) => {
    const po = await lock(tx, c, id);
    const [seen] = await tx.select().from(t.supplierPayments).where(and(eq(t.supplierPayments.orgId, c.orgId), eq(t.supplierPayments.idempotencyKey, body.idempotencyKey)));
    if (seen) return po;
    const owed = po.received - po.paid;
    if (body.amount > owed) throw invalid(owed <= 0 ? "Nothing is owed on this order. You can pay for goods once they arrive." : `Only ${formatMoney(owed)} is owed for goods received.`, { amount: `At most ${formatMoney(Math.max(0, owed))}` });
    await tx.insert(t.supplierPayments).values({ orgId: c.orgId, purchaseId: id, amount: body.amount, method: body.method, reference: body.reference, date: today(c), userId: c.userId, idempotencyKey: body.idempotencyKey, createdAt: now(c) });
    const [u] = await tx.update(O).set({ paid: sql`${O.paid} + ${body.amount}` }).where(eq(O.id, id)).returning();
    await audit(tx, c, "purchase.paid", `Paid ${formatMoney(body.amount)} for ${po.number}`, "purchase", id, [{ field: "You owe", kind: "money", before: owed, after: owed - body.amount }]);
    return u!;
  });
}

const shape = (p: typeof O.$inferSelect) => { const { orgId: _o, idempotencyKey: _k, ...r } = p; return { ...r, owed: p.status === "cancelled" ? 0 : p.received - p.paid }; };

org("get", "/purchases", "suppliers.view", { summary: "Search and list purchase orders", query: listQuery }, async ({ ctx, query: q }) => {
  const state = { open: sql`${O.status} in ('ordered', 'partial')`, received: sql`${O.status} = 'received'`, unpaid: sql`${O.status} <> 'cancelled' and ${O.received} > ${O.paid}`, cancelled: sql`${O.status} = 'cancelled'` }[q.filter];
  const where = and(eq(O.orgId, ctx.orgId), state, q.q ? sql`(${O.number} ilike ${like(q.q)} or ${t.suppliers.name} ilike ${like(q.q)} or ${O.supplierInvoiceNo} ilike ${like(q.q)})` : undefined);
  const [list, [n], [s]] = await Promise.all([
    db.select({ p: O, supplier: t.suppliers.name }).from(O).innerJoin(t.suppliers, eq(t.suppliers.id, O.supplierId)).where(where).orderBy(desc(O.orderDate), desc(O.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)` }).from(O).innerJoin(t.suppliers, eq(t.suppliers.id, O.supplierId)).where(where),
    db.select({ owed: sql<number>`coalesce(sum(${O.received} - ${O.paid}) filter (where ${O.status} <> 'cancelled'), 0)`, open: sql<number>`count(*) filter (where ${O.status} in ('ordered', 'partial'))`, incoming: sql<number>`coalesce(sum(${O.total} - ${O.received}) filter (where ${O.status} in ('ordered', 'partial')), 0)` }).from(O).where(eq(O.orgId, ctx.orgId)),
  ]);
  return { rows: list.map(({ p, supplier }) => ({ ...shape(p), supplier })), total: n!.n, summary: s };
});
org("post", "/purchases", "purchases.manage", { summary: "Place an order, optionally receiving it at once", body: purchaseBody, status: 201 }, async ({ ctx, body }) => { const p = await createPurchase(ctx, body); publish(ctx.orgId, ...TOPICS); return shape(p); });
org("get", "/purchases/:id", "suppliers.view", { summary: "One order with receipts and payments" }, async ({ ctx, params }) => {
  const id = params.id!;
  const [r] = await db.select({ p: O, supplier: t.suppliers }).from(O).innerJoin(t.suppliers, eq(t.suppliers.id, O.supplierId)).where(and(eq(O.orgId, ctx.orgId), eq(O.id, id)));
  if (!r) throw notFound("That order");
  const [items, receipts, payments] = await Promise.all([
    db.select({ item: L, trackBatches: t.products.trackBatches }).from(L).innerJoin(t.products, eq(t.products.id, L.productId)).where(eq(L.purchaseId, id)).orderBy(L.position).then((r) => r.map((x) => ({ ...x.item, trackBatches: x.trackBatches }))),
    db.select({ id: t.purchaseReceipts.id, value: t.purchaseReceipts.value, lines: t.purchaseReceipts.lines, note: t.purchaseReceipts.note, createdAt: t.purchaseReceipts.createdAt, user: t.users.name }).from(t.purchaseReceipts).leftJoin(t.users, eq(t.users.id, t.purchaseReceipts.userId)).where(eq(t.purchaseReceipts.purchaseId, id)).orderBy(t.purchaseReceipts.createdAt),
    db.select({ id: t.supplierPayments.id, amount: t.supplierPayments.amount, method: t.supplierPayments.method, reference: t.supplierPayments.reference, createdAt: t.supplierPayments.createdAt, user: t.users.name }).from(t.supplierPayments).leftJoin(t.users, eq(t.users.id, t.supplierPayments.userId)).where(eq(t.supplierPayments.purchaseId, id)).orderBy(t.supplierPayments.createdAt),
  ]);
  return { ...shape(r.p), supplier: { id: r.supplier.id, name: r.supplier.name, phone: r.supplier.phone }, items, receipts, payments };
});
org("post", "/purchases/:id/receive", "purchases.manage", { summary: "Receive all or part of an order", body: receiveBody }, async ({ ctx, params, body }) => { const p = await receivePurchase(ctx, params.id!, body); publish(ctx.orgId, ...TOPICS); return shape(p); });
org("post", "/purchases/:id/payments", "purchases.pay", { summary: "Record a payment to the supplier", body: paymentBody, status: 201 }, async ({ ctx, params, body }) => { const p = await paySupplier(ctx, params.id!, body); publish(ctx.orgId, "purchases", "suppliers", "reports"); return shape(p); });
org("post", "/purchases/:id/close", "purchases.manage", { summary: "Stop waiting for what hasn't arrived" }, async ({ ctx, params }) => {
  const u = await db.transaction(async (tx) => {
    const po = await lock(tx, ctx, params.id!);
    if (po.status !== "ordered" && po.status !== "partial") throw conflict("This order is already closed.");
    const [u] = await tx.update(O).set({ status: po.status === "ordered" ? "cancelled" : "received" }).where(eq(O.id, po.id)).returning();
    await audit(tx, ctx, "purchase.closed", po.status === "ordered" ? `Cancelled ${po.number}` : `Closed ${po.number} with items still due`, "purchase", po.id);
    return u!;
  });
  publish(ctx.orgId, ...TOPICS);
  return shape(u);
});
