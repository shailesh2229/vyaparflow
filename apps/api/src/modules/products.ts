import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { adjustBody, bulkProductBody, can, createProductBody, listQuery, parseCsv, productBody, UNITS } from "@vyapar/shared";
import { db, rows, t, type Tx } from "../db/client.ts";
import { audit, diff, localDate, now, type Ctx } from "../lib/context.ts";
import { AppError, conflict, notFound, violated } from "../lib/errors.ts";
import { sendCsv, tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { assertLimit } from "./plan.ts";
import { adjustStock, lockProducts, moveStock, pickLocation, setBatchTracking, stockValue, type Product } from "./stock.ts";

export const products = Router();
const org = tenant(products);
const P = t.products;

/** Staff never receive cost figures, not even hidden in a response. */
const view = (c: Ctx, p: Product) => { const { avgCost, purchasePrice, orgId: _o, ...rest } = p; return can(c.role, "costs.view") ? { ...rest, avgCost, purchasePrice } : rest; };
export const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

const WATCH = { name: ["Name", "text"], sku: ["SKU", "text"], barcode: ["Barcode", "text"], category: ["Category", "text"], unit: ["Unit", "text"], purchasePrice: ["Buying price", "money"], sellingPrice: ["Selling price", "money"], taxBps: ["Tax", "percent"], minStock: ["Low stock warning", "number"], trackBatches: ["Expiry tracking", "flag"] } as const;

const dup = (e: unknown): never => {
  const v = violated(e) ?? "";
  if (v.includes("sku")) throw conflict("Another product already uses this SKU.", "duplicate", { sku: "Already used by another product" });
  if (v.includes("barcode")) throw conflict("Another product already has this barcode.", "duplicate", { barcode: "Already used by another product" });
  throw e;
};

export async function createProduct(tx: Tx, c: Ctx, body: z.output<typeof createProductBody>) {
  await assertLimit(tx, c, "products");
  const { openingStock, locationId, batchCode, expiryDate, ...data } = body;
  let sku = data.sku;
  while (!sku) {
    const [o] = await tx.update(t.organizations).set({ nextSkuNo: sql`${t.organizations.nextSkuNo} + 1` }).where(eq(t.organizations.id, c.orgId)).returning({ n: t.organizations.nextSkuNo });
    const candidate = `${data.name.normalize("NFKD").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "PRD"}-${String(o!.n - 1).padStart(4, "0")}`;
    const [taken] = await tx.select({ id: P.id }).from(P).where(and(eq(P.orgId, c.orgId), eq(P.sku, candidate)));
    if (!taken) sku = candidate;
  }
  const [p] = await tx.insert(P).values({ ...data, sku, orgId: c.orgId, avgCost: data.purchasePrice, createdAt: now(c) }).returning();
  if (openingStock > 0) await moveStock(tx, c, new Map([[p!.id, p!]]), [{ productId: p!.id, quantity: openingStock, batchCode, expiryDate }], { type: "opening", locationId: (await pickLocation(tx, c.orgId, locationId)).id });
  await audit(tx, c, "product.created", `Added ${p!.name}`, "product", p!.id);
  return p!;
}

const where = (c: Ctx, q: z.output<typeof listQuery>): SQL => and(
  eq(P.orgId, c.orgId), q.ids ? inArray(P.id, q.ids) : undefined, q.filter === "archived" ? isNotNull(P.archivedAt) : isNull(P.archivedAt),
  q.q ? sql`(${P.name} ilike ${like(q.q)} or ${P.sku} ilike ${like(q.q)} or ${P.barcode} = ${q.q})` : undefined,
  q.category ? eq(P.category, q.category) : undefined,
  q.filter === "low" ? sql`${P.stock} > 0 and ${P.stock} <= ${P.minStock}` : undefined, q.filter === "out" ? sql`${P.stock} = 0` : undefined,
  q.filter === "attention" ? sql`${P.stock} <= ${P.minStock}` : undefined,
)!;

org("get", "/products", "products.view", { summary: "Search and list products", query: listQuery }, async ({ ctx, query: q }) => {
  const costs = can(ctx.role, "costs.view");
  const col = { name: sql`lower(${P.name})`, sku: P.sku, stock: P.stock, price: P.sellingPrice, created: P.createdAt, ...(costs ? { value: stockValue } : {}) }[q.sort] ?? sql`lower(${P.name})`;
  const [list, [n], cats, [tot]] = await Promise.all([
    db.select().from(P).where(where(ctx, q)).orderBy(q.dir === "desc" ? desc(col) : asc(col), P.id).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)` }).from(P).where(where(ctx, q)),
    db.selectDistinct({ c: P.category }).from(P).where(and(eq(P.orgId, ctx.orgId), isNotNull(P.category))).orderBy(P.category),
    db.select({
      count: sql<number>`count(*)`, value: sql<number>`coalesce(sum(${stockValue}), 0)`, retail: sql<number>`coalesce(sum(round(${P.stock} * ${P.sellingPrice})), 0)`,
      low: sql<number>`count(*) filter (where ${P.stock} > 0 and ${P.stock} <= ${P.minStock})`, out: sql<number>`count(*) filter (where ${P.stock} = 0)`,
    }).from(P).where(and(eq(P.orgId, ctx.orgId), isNull(P.archivedAt))),
  ]);
  const { value, ...summary } = tot!;
  // For the billing screen: what is on the shelf at the counter doing the selling, leaving out anything expired.
  const here = q.location ? new Map((await rows<{ id: string; n: number }>(db, sql`select s.product_id as id, case when p.track_batches then coalesce((select sum(b.quantity) from batches b where b.product_id = p.id and b.location_id = s.location_id and (b.expiry_date is null or b.expiry_date >= ${localDate(ctx)})), 0) else s.quantity end as n from location_stock s join products p on p.id = s.product_id where s.org_id = ${ctx.orgId} and s.location_id = ${q.location}`)).map((r) => [r.id, r.n])) : null;
  return { rows: list.map((p) => (here ? { ...view(ctx, p), here: here.get(p.id) ?? 0 } : view(ctx, p))), total: n!.n, categories: cats.map((c) => c.c), summary: costs ? { ...summary, value } : summary };
});

org("get", "/products/export", "products.manage", { summary: "Products as CSV" }, async ({ ctx, res }) => {
  const list = await db.select().from(P).where(and(eq(P.orgId, ctx.orgId), isNull(P.archivedAt))).orderBy(P.name);
  sendCsv(res, "products", [["name", "sku", "barcode", "category", "unit", "purchase_price", "selling_price", "tax_percent", "min_stock", "stock"], ...list.map((p) => [p.name, p.sku, p.barcode, p.category, p.unit, p.purchasePrice / 100, p.sellingPrice / 100, p.taxBps / 100, p.minStock, p.stock])]);
});

org("post", "/products", "products.manage", { summary: "Add a product", body: createProductBody, status: 201 }, async ({ ctx, body }) => {
  const p = await db.transaction((tx) => createProduct(tx, ctx, body)).catch(dup);
  publish(ctx.orgId, "products");
  return view(ctx, p);
});

const importBody = z.object({ csv: z.string().min(1, "Choose a CSV file").max(2_000_000, "That file is too large") });
org("post", "/products/import", "products.manage", { summary: "Import products from CSV; existing SKUs are updated", body: importBody }, async ({ ctx, body }) => {
  const [head, ...data] = parseCsv(body.csv);
  const cols = (head ?? []).map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_").replace(/_+$/, ""));
  if (!cols.includes("name") || !cols.includes("selling_price")) throw new AppError(422, "bad_csv", "The first row needs at least the columns name and selling_price.");
  if (data.length > 2000) throw new AppError(422, "bad_csv", "Import up to 2,000 products at a time.");
  const errors: { row: number; message: string }[] = [];
  const good: { row: number; stock: number; data: z.output<typeof productBody> }[] = [];
  const seen = new Set<string>();
  data.forEach((cells, i) => {
    const row = i + 2;
    const get = (k: string) => cells[cols.indexOf(k)]?.trim() ?? "";
    const num = (k: string) => (get(k) === "" ? 0 : Number(get(k).replace(/[₹,\s%]/g, "")));
    const unit = get("unit").toLowerCase() || "pcs";
    const r = createProductBody.safeParse({ name: get("name"), sku: get("sku"), barcode: get("barcode"), category: get("category"), unit, purchasePrice: Math.round(num("purchase_price") * 100), sellingPrice: get("selling_price") === "" ? NaN : Math.round(num("selling_price") * 100), taxBps: Math.round(num("tax_percent") * 100), minStock: num("min_stock"), openingStock: num("stock") });
    if (!r.success) return void errors.push({ row, message: r.error.issues[0]!.path[0] === "unit" ? `Unit must be one of ${UNITS.join(", ")}` : `${String(r.error.issues[0]!.path[0] ?? "row").replace(/([A-Z])/g, " $1").toLowerCase()}: ${r.error.issues[0]!.message}` });
    const { openingStock, trackBatches: _t, locationId: _l, batchCode: _b, expiryDate: _e, ...rest } = r.data;
    if (rest.sku && seen.has(rest.sku)) return void errors.push({ row, message: `SKU ${rest.sku} appears twice in this file` });
    if (rest.sku) seen.add(rest.sku);
    good.push({ row, stock: openingStock, data: rest });
  });
  // All or nothing: a half-imported catalogue is harder to fix than a rejected file.
  if (errors.length) return { created: 0, updated: 0, errors: errors.slice(0, 50) };
  const out = await db.transaction(async (tx) => {
    let created = 0, updated = 0;
    for (const g of good) {
      const [ex] = g.data.sku ? await tx.select({ id: P.id }).from(P).where(and(eq(P.orgId, ctx.orgId), eq(P.sku, g.data.sku))) : [];
      if (ex) { await tx.update(P).set({ ...g.data, sku: g.data.sku!, updatedAt: new Date() }).where(and(eq(P.orgId, ctx.orgId), eq(P.id, ex.id))); updated++; }
      else { await createProduct(tx, ctx, { ...g.data, openingStock: g.stock }); created++; }
    }
    await audit(tx, ctx, "product.imported", `Imported ${created} new and ${updated} existing products`);
    return { created, updated, errors: [] };
  }).catch(dup);
  publish(ctx.orgId, "products");
  return out;
});

org("post", "/products/bulk", "products.manage", { summary: "Archive, restore, recategorise or reprice many products", body: bulkProductBody }, async ({ ctx, body }) => {
  await db.transaction(async (tx) => {
    const scope = and(eq(P.orgId, ctx.orgId), inArray(P.id, body.ids));
    const old = await tx.select().from(P).where(scope).orderBy(P.id).for("no key update");
    if (body.action === "restore") {
      const [n] = await tx.select({ n: sql<number>`count(*)` }).from(P).where(and(scope, isNotNull(P.archivedAt)));
      if (n!.n) await assertLimit(tx, ctx, "products", 0, n!.n);
    }
    if (body.action === "price" && body.percent === undefined) throw new AppError(422, "invalid", "Enter a percentage.", { percent: "Enter a percentage" });
    const fresh = new Map((await tx.update(P).set({
      updatedAt: new Date(),
      ...(body.action === "archive" ? { archivedAt: new Date() } : body.action === "restore" ? { archivedAt: null } : body.action === "category" ? { category: body.category } : { sellingPrice: sql`round(${P.sellingPrice} * (100 + ${body.percent}::numeric) / 100)` }),
    }).where(scope).returning()).map((p) => [p.id, p]));
    const n = `${old.length} product${old.length === 1 ? "" : "s"}`;
    const changes = old.slice(0, 50).flatMap((p) => diff(p, fresh.get(p.id), { sellingPrice: ["Selling price", "money"], category: ["Category", "text"] }).map((d) => ({ ...d, field: `${p.name}: ${d.field.toLowerCase()}` })));
    await audit(tx, ctx, `product.${body.action}`, { archive: `Archived ${n}`, restore: `Restored ${n}`, category: `Moved ${n} to ${body.category ?? "no category"}`, price: `Changed the price of ${n} by ${body.percent}%` }[body.action], undefined, undefined, changes);
  });
  publish(ctx.orgId, "products");
  return { ok: true };
});

org("get", "/products/:id", "products.view", { summary: "One product with its stock history" }, async ({ ctx, params }) => {
  const [p] = await db.select().from(P).where(and(eq(P.orgId, ctx.orgId), eq(P.id, params.id!)));
  if (!p) throw notFound("That product");
  const [sold] = await rows<{ qty: number; revenue: number; profit: number }>(db, sql`
    select coalesce(sum(it.quantity - it.returned_qty), 0) as qty, coalesce(sum(round((it.total - it.tax) * (it.quantity - it.returned_qty) / it.quantity)), 0) as revenue,
      coalesce(sum(round((it.total - it.tax - it.cost) * (it.quantity - it.returned_qty) / it.quantity)), 0) as profit
    from invoice_items it join invoices i on i.id = it.invoice_id where it.org_id = ${ctx.orgId} and it.product_id = ${p.id} and i.status = 'finalized' and i.issue_date > current_date - 30`);
  const { profit, ...s } = sold!;
  const [places, batches] = await Promise.all([
    rows(db, sql`select l.id, l.name, s.quantity from location_stock s join locations l on l.id = s.location_id where s.org_id = ${ctx.orgId} and s.product_id = ${p.id} and l.archived_at is null order by l.is_default desc, l.name`),
    p.trackBatches ? rows(db, sql`select b.id, b.code, b.expiry_date::text as "expiryDate", b.quantity, l.id as "locationId", l.name as location, b.expiry_date - ${localDate(ctx)}::date as "daysLeft" from batches b join locations l on l.id = b.location_id where b.org_id = ${ctx.orgId} and b.product_id = ${p.id} and b.quantity > 0 order by b.expiry_date asc nulls last, b.created_at`) : [],
  ]);
  return { ...view(ctx, p), locations: places, batches, sold30: can(ctx.role, "costs.view") ? { ...s, profit } : s, movements: await movements(ctx, { productId: p.id, limit: 50 }) };
});
org("patch", "/products/:id", "products.manage", { summary: "Edit a product", body: productBody }, async ({ ctx, params, body }) => {
  const { sku, ...rest } = body;
  const p = await db.transaction(async (tx) => {
    const old = (await lockProducts(tx, ctx.orgId, [params.id!]).catch(() => { throw notFound("That product"); })).get(params.id!)!;
    if (body.trackBatches !== undefined) await setBatchTracking(tx, ctx, old, body.trackBatches);
    const [p] = await tx.update(P).set({ ...rest, ...(sku ? { sku } : {}), updatedAt: new Date() }).where(and(eq(P.orgId, ctx.orgId), eq(P.id, params.id!))).returning();
    if (!p) throw notFound("That product");
    await audit(tx, ctx, "product.updated", `Edited ${p.name}`, "product", p.id, diff(old, p, WATCH));
    return p;
  }).catch(dup);
  publish(ctx.orgId, "products");
  return view(ctx, p);
});
org("delete", "/products/:id", "products.manage", { summary: "Archive a product; past bills keep it" }, async ({ ctx, params }) => {
  const [p] = await db.update(P).set({ archivedAt: new Date() }).where(and(eq(P.orgId, ctx.orgId), eq(P.id, params.id!))).returning();
  if (!p) throw notFound("That product");
  await audit(db, ctx, "product.archive", `Archived ${p.name}`, "product", p.id);
  publish(ctx.orgId, "products");
  return { ok: true };
});

async function movements(c: Ctx, o: { productId?: string; type?: string; q?: string; from?: string; to?: string; location?: string; limit: number; offset?: number }) {
  const cost = can(c.role, "costs.view") ? sql`, m.unit_cost as "unitCost"` : sql``;
  return rows<Record<string, unknown>>(db, sql`
    select m.id, m.type, m.quantity, m.balance_after as "balanceAfter", l.name as location, m.batches, m.reason, m.ref_type as "refType", m.ref_id as "refId", m.ref_label as "refLabel", p.id as "productId", p.name as product, p.sku, p.unit, u.name as "user",
      to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "createdAt" ${cost}, count(*) over () as full_count
    from stock_movements m join products p on p.id = m.product_id join locations l on l.id = m.location_id left join users u on u.id = m.user_id
    where m.org_id = ${c.orgId} ${o.productId ? sql`and m.product_id = ${o.productId}` : sql``} ${o.type ? sql`and m.type = ${o.type}` : sql``} ${o.location ? sql`and m.location_id = ${o.location}` : sql``}
      ${o.q ? sql`and (p.name ilike ${like(o.q)} or p.sku ilike ${like(o.q)} or m.ref_label ilike ${like(o.q)})` : sql``}
      ${o.from ? sql`and (m.created_at at time zone ${c.org.timezone})::date >= ${o.from}` : sql``} ${o.to ? sql`and (m.created_at at time zone ${c.org.timezone})::date <= ${o.to}` : sql``}
    order by m.created_at desc, m.id limit ${o.limit} offset ${o.offset ?? 0}`);
}
org("get", "/inventory/movements", "inventory.view", { summary: "The stock ledger", query: listQuery }, async ({ ctx, query: q }) => {
  const list = await movements(ctx, { q: q.q, type: q.filter, location: q.location, from: q.from, to: q.to, limit: q.pageSize, offset: (q.page - 1) * q.pageSize });
  return { rows: list.map(({ full_count: _f, ...r }) => r), total: (list[0]?.full_count as number) ?? 0 };
});
org("get", "/inventory/low-stock", "inventory.view", { summary: "Products at or below their minimum" }, async ({ ctx }) =>
  (await db.select().from(P).where(and(eq(P.orgId, ctx.orgId), isNull(P.archivedAt), sql`${P.stock} <= ${P.minStock} and ${P.minStock} > 0`)).orderBy(P.stock)).map((p) => view(ctx, p)));
org("post", "/inventory/adjustments", "inventory.manage", { summary: "Correct stock after a count, damage or loss", body: adjustBody, status: 201 }, async ({ ctx, body }) => {
  const out = await db.transaction((tx) => adjustStock(tx, ctx, body));
  publish(ctx.orgId, "products", "notifications");
  return out;
});
