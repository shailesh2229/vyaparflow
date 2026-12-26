import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { formatQty, isWhole, unitName, roundQty, type ADJUST_REASONS } from "@vyapar/shared";
import { t, type Db, type Tx } from "../db/client.ts";
import type { BatchUse } from "../db/schema.ts";
import { audit, notify, now, today, type Ctx } from "../lib/context.ts";
import { AppError, invalid, notFound } from "../lib/errors.ts";

export type Product = typeof t.products.$inferSelect;
export type Location = typeof t.locations.$inferSelect;
export type Move = { productId: string; quantity: number; unitCost?: number; avgCost?: number; batchCode?: string | null; expiryDate?: string | null; batchId?: string | null; batches?: BatchUse[] };
type Source = { type: "opening" | "purchase" | "sale" | "return" | "cancel" | "adjustment" | "transfer"; locationId: string; reason?: string | null; refType?: string; refId?: string; refLabel?: string | null };
const LS = t.locationStock, B = t.batches;

/** The place named by the request, or the default one. Another business's location reads as not found. */
export async function pickLocation(q: Db, orgId: string, id?: string | null): Promise<Location> {
  const [l] = await q.select().from(t.locations).where(and(eq(t.locations.orgId, orgId), id ? eq(t.locations.id, id) : eq(t.locations.isDefault, true)));
  if (!l) throw notFound("That location");
  if (l.archivedAt) throw invalid(`${l.name} is closed. Choose another location.`, { locationId: "Closed" });
  return l;
}

/**
 * Locks products in id order, so two sales sharing items queue up instead of deadlocking.
 * The product row also guards its location and batch rows, which are never written without it.
 * NO KEY UPDATE matters: bill lines already hold a foreign-key share lock on the product,
 * and a plain FOR UPDATE would make two concurrent bills wait on each other forever.
 */
export async function lockProducts(tx: Tx, orgId: string, ids: string[]): Promise<Map<string, Product>> {
  const found = await tx.select().from(t.products).where(and(eq(t.products.orgId, orgId), inArray(t.products.id, [...new Set(ids)]))).orderBy(t.products.id).for("no key update");
  const map = new Map(found.map((p) => [p.id, p]));
  for (const id of ids) if (!map.has(id)) throw notFound("A product on this list");
  return map;
}

const use = (b: typeof B.$inferSelect, quantity: number): BatchUse => ({ id: b.id, code: b.code, expiry: b.expiryDate, quantity });

/** Takes from the batch that expires first. A sale never takes from one that has already expired. */
async function takeBatches(tx: Tx, c: Ctx, p: Product, at: string, need: number, m: Move, type: Source["type"]): Promise<BatchUse[]> {
  const all = await tx.select().from(B).where(and(eq(B.orgId, c.orgId), eq(B.productId, p.id), eq(B.locationId, at), gt(B.quantity, 0))).orderBy(sql`${B.expiryDate} asc nulls last`, asc(B.createdAt), asc(B.id));
  const usable = m.batchId ? all.filter((b) => b.id === m.batchId) : type === "sale" ? all.filter((b) => !b.expiryDate || b.expiryDate >= today(c)) : all;
  const have = roundQty(usable.reduce((a, b) => a + b.quantity, 0));
  if (have < need) throw new AppError(409, "out_of_stock", m.batchId ? `That batch has ${formatQty(have, p.unit)} left.` : `Only ${formatQty(have, p.unit)} of ${p.name} can be sold. The rest has expired.`, { [p.id]: m.batchId ? `Only ${formatQty(have, p.unit)} in this batch` : `Only ${formatQty(have, p.unit)} not expired` });
  const used: BatchUse[] = [];
  let left = need;
  for (const b of usable) {
    if (left <= 0) break;
    const part = roundQty(Math.min(left, b.quantity));
    await tx.update(B).set({ quantity: roundQty(b.quantity - part) }).where(eq(B.id, b.id));
    used.push(use(b, -part));
    left = roundQty(left - part);
  }
  return used;
}

async function putBatch(tx: Tx, c: Ctx, p: Product, at: string, quantity: number, code: string | null, expiry: string | null): Promise<BatchUse> {
  const [same] = await tx.select().from(B).where(and(eq(B.orgId, c.orgId), eq(B.productId, p.id), eq(B.locationId, at), code ? eq(B.code, code) : isNull(B.code), expiry ? eq(B.expiryDate, expiry) : isNull(B.expiryDate))).limit(1);
  if (same) { await tx.update(B).set({ quantity: sql`${B.quantity} + ${quantity}` }).where(eq(B.id, same.id)); return use(same, quantity); }
  const [b] = await tx.insert(B).values({ orgId: c.orgId, productId: p.id, locationId: at, code, expiryDate: expiry, quantity, createdAt: now(c) }).returning();
  return use(b!, quantity);
}

/** Goods coming back rejoin the batches they were sold from, less anything already returned. */
async function returnToBatches(tx: Tx, c: Ctx, p: Product, at: string, quantity: number, refId?: string): Promise<BatchUse[]> {
  const past = refId ? await tx.select({ batches: t.stockMovements.batches }).from(t.stockMovements).where(and(eq(t.stockMovements.orgId, c.orgId), eq(t.stockMovements.refId, refId), eq(t.stockMovements.productId, p.id))) : [];
  const out = new Map<string, BatchUse>();
  for (const b of past.flatMap((m) => m.batches ?? [])) { const e = out.get(b.id) ?? { ...b, quantity: 0 }; e.quantity = roundQty(e.quantity - b.quantity); out.set(b.id, e); }
  const back: BatchUse[] = [];
  let left = quantity;
  for (const b of [...out.values()].reverse()) {
    if (left <= 0) break;
    const part = roundQty(Math.min(left, b.quantity));
    if (part <= 0) continue;
    back.push(await putBatch(tx, c, p, at, part, b.code, b.expiry));
    left = roundQty(left - part);
  }
  if (left > 0) back.push(await putBatch(tx, c, p, at, left, null, null));
  return back;
}

/**
 * The one way stock changes. Total, location, batch and ledger rows are written together,
 * so a product's movements, its locations and its batches always add up to the same stock.
 */
export async function moveStock(tx: Tx, c: Ctx, products: Map<string, Product>, moves: Move[], src: Source) {
  const at = src.locationId, ids = moves.map((m) => m.productId);
  if (!ids.length) return [];
  const split = src.type === "sale" || src.type === "purchase" ? moves.map((m) => ({ m, p: products.get(m.productId)! })).filter(({ m, p }) => isWhole(p.unit) && !Number.isInteger(m.quantity)) : [];
  if (split.length) throw new AppError(422, "invalid", `${split[0]!.p.name} is counted in whole ${unitName(split[0]!.p.unit, 2)}.`, Object.fromEntries(split.map(({ p }) => [p.id, `Whole ${unitName(p.unit, 2)} only`])));
  const held = new Map((await tx.select().from(LS).where(and(eq(LS.orgId, c.orgId), eq(LS.locationId, at), inArray(LS.productId, ids)))).map((r) => [r.productId, r.quantity]));
  const here = (id: string) => held.get(id) ?? 0;
  const short = moves.map((m) => ({ m, p: products.get(m.productId)! })).filter(({ m, p }) => roundQty(here(p.id) + m.quantity) < 0);
  if (short.length) {
    const { m, p } = short[0]!, elsewhere = roundQty(p.stock - here(p.id));
    const more = elsewhere > 0 ? ` at this location. Another ${formatQty(elsewhere, p.unit)} is kept elsewhere.` : " left.";
    throw new AppError(409, "out_of_stock", `Only ${formatQty(here(p.id), p.unit)} of ${p.name}${more} This needs ${formatQty(-m.quantity, p.unit)}.`, Object.fromEntries(short.map(({ p }) => [p.id, `Only ${formatQty(here(p.id), p.unit)} left`])));
  }
  const done: { productId: string; batches: BatchUse[] | null }[] = [];
  for (const m of moves) {
    const p = products.get(m.productId)!, before = p.stock, after = roundQty(before + m.quantity), hereAfter = roundQty(here(p.id) + m.quantity);
    let batches: BatchUse[] | null = null;
    if (p.trackBatches && m.quantity !== 0) {
      if (m.quantity < 0) batches = await takeBatches(tx, c, p, at, -m.quantity, m, src.type);
      else if (src.type === "return" || src.type === "cancel") batches = await returnToBatches(tx, c, p, at, m.quantity, src.refId);
      else if (m.batches) { batches = []; for (const b of m.batches) batches.push(await putBatch(tx, c, p, at, Math.abs(b.quantity), b.code, b.expiry)); }
      else batches = [await putBatch(tx, c, p, at, m.quantity, m.batchCode || null, m.expiryDate ?? null)];
    }
    await tx.update(t.products).set({ stock: after, ...(m.avgCost !== undefined ? { avgCost: m.avgCost } : {}) }).where(and(eq(t.products.orgId, c.orgId), eq(t.products.id, p.id)));
    await tx.insert(LS).values({ orgId: c.orgId, locationId: at, productId: p.id, quantity: hereAfter }).onConflictDoUpdate({ target: [LS.locationId, LS.productId], set: { quantity: hereAfter } });
    await tx.insert(t.stockMovements).values({ orgId: c.orgId, productId: p.id, quantity: m.quantity, balanceAfter: after, unitCost: m.unitCost ?? p.avgCost, userId: c.userId, createdAt: now(c), batches, ...src });
    p.stock = after;
    held.set(p.id, hereAfter);
    if (m.avgCost !== undefined) p.avgCost = m.avgCost;
    done.push({ productId: p.id, batches });
    if (src.type !== "transfer" && m.quantity < 0 && p.minStock > 0 && before > p.minStock && after <= p.minStock) {
      await notify(tx, c, { type: after === 0 ? "out_of_stock" : "low_stock", permission: "inventory.view", title: after === 0 ? `${p.name} is out of stock` : `${p.name} is running low`, body: `${formatQty(after, p.unit)} left. Your minimum is ${formatQty(p.minStock, p.unit)}.`, link: `/app/products/${p.id}` });
    }
  }
  return done;
}

export async function adjustStock(tx: Tx, c: Ctx, input: { productId: string; mode: "add" | "remove" | "set"; quantity: number; reason: keyof typeof ADJUST_REASONS; note?: string | null; locationId?: string | null; batchId?: string | null; batchCode?: string | null; expiryDate?: string | null }) {
  const place = await pickLocation(tx, c.orgId, input.locationId);
  const products = await lockProducts(tx, c.orgId, [input.productId]);
  const p = products.get(input.productId)!;
  const [row] = await tx.select().from(LS).where(and(eq(LS.locationId, place.id), eq(LS.productId, p.id)));
  const was = row?.quantity ?? 0;
  const delta = roundQty(input.mode === "add" ? input.quantity : input.mode === "remove" ? -input.quantity : input.quantity - was);
  if (delta === 0) throw new AppError(422, "invalid", "That leaves the stock unchanged.", { quantity: "No change" });
  await moveStock(tx, c, products, [{ productId: p.id, quantity: delta, batchId: input.batchId, batchCode: input.batchCode, expiryDate: input.expiryDate }], { type: "adjustment", locationId: place.id, reason: [input.reason, input.note].filter(Boolean).join(": ") });
  await audit(tx, c, "stock.adjusted", `${delta > 0 ? "Added" : "Removed"} ${formatQty(Math.abs(delta), p.unit)} of ${p.name}`, "product", p.id, [{ field: `Stock at ${place.name}`, kind: "number", before: was, after: roundQty(was + delta) }]);
  return { stock: p.stock };
}

/** Moves goods between two places. The total never changes, and neither does what they cost. */
export async function transferStock(tx: Tx, c: Ctx, input: { fromId: string; toId: string; note?: string | null; idempotencyKey: string; items: { productId: string; quantity: number }[] }) {
  const X = t.stockTransfers;
  const from = await pickLocation(tx, c.orgId, input.fromId), to = await pickLocation(tx, c.orgId, input.toId);
  const products = await lockProducts(tx, c.orgId, input.items.map((i) => i.productId));
  const [x] = await tx.insert(X).values({ orgId: c.orgId, fromId: from.id, toId: to.id, note: input.note, userId: c.userId, idempotencyKey: input.idempotencyKey, createdAt: now(c), lines: input.items.map((i) => { const p = products.get(i.productId)!; return { productId: p.id, name: p.name, unit: p.unit, quantity: i.quantity }; }) }).onConflictDoNothing().returning();
  // The product locks above make a repeat of the same request wait, then land here.
  if (!x) { const [seen] = await tx.select().from(X).where(and(eq(X.orgId, c.orgId), eq(X.idempotencyKey, input.idempotencyKey))); return seen!; }
  const ref = { type: "transfer" as const, refType: "transfer", refId: x.id, reason: input.note };
  const out = await moveStock(tx, c, products, input.items.map((i) => ({ productId: i.productId, quantity: -i.quantity })), { ...ref, locationId: from.id, refLabel: `To ${to.name}` });
  await moveStock(tx, c, products, input.items.map((i, n) => ({ productId: i.productId, quantity: i.quantity, batches: out[n]!.batches ?? undefined })), { ...ref, locationId: to.id, refLabel: `From ${from.name}` });
  await audit(tx, c, "stock.transferred", `Moved ${input.items.length === 1 ? formatQty(input.items[0]!.quantity, products.get(input.items[0]!.productId)!.unit) + " of " + products.get(input.items[0]!.productId)!.name : `${input.items.length} products`} from ${from.name} to ${to.name}`);
  return x;
}

/** Turning tracking on puts what is already on the shelf in one undated batch; turning it off forgets the batches. */
export async function setBatchTracking(tx: Tx, c: Ctx, p: Product, on: boolean) {
  if (on === p.trackBatches) return;
  await tx.delete(B).where(and(eq(B.orgId, c.orgId), eq(B.productId, p.id)));
  if (on) await tx.execute(sql`insert into batches (org_id, product_id, location_id, quantity) select org_id, product_id, location_id, quantity from location_stock where org_id = ${c.orgId} and product_id = ${p.id} and quantity > 0`);
}
export const stockValue = sql<number>`round(${t.products.stock} * ${t.products.avgCost})`;
