import { and, eq, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import { can, listQuery, locationBody, transferBody } from "@vyapar/shared";
import { db, iso, rows, t } from "../db/client.ts";
import { audit, diff, localDate, type Ctx } from "../lib/context.ts";
import { conflict, invalid, notFound, violated } from "../lib/errors.ts";
import { tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { like } from "./products.ts";
import { transferStock } from "./stock.ts";

export const locations = Router();
const org = tenant(locations);
const L = t.locations;
const dup = (e: unknown): never => { if (violated(e) === "locations_org_name") throw conflict("Another location already has this name.", "duplicate", { name: "Already used" }); throw e; };

org("get", "/locations", "inventory.view", { summary: "Shops, godowns and warehouses with what each one holds" }, async ({ ctx }) => {
  const cost = can(ctx.role, "costs.view") ? sql`, coalesce(sum(round(s.quantity * p.avg_cost)), 0) as value` : sql``;
  return rows(db, sql`select l.id, l.name, l.address, l.is_default as "isDefault", count(p.id) filter (where s.quantity > 0) as products ${cost}
    from locations l left join location_stock s on s.location_id = l.id left join products p on p.id = s.product_id and p.archived_at is null
    where l.org_id = ${ctx.orgId} and l.archived_at is null group by l.id order by l.is_default desc, l.name`);
});
org("post", "/locations", "inventory.manage", { summary: "Add a location", body: locationBody, status: 201 }, async ({ ctx, body }) => {
  const [l] = await db.insert(L).values({ ...body, orgId: ctx.orgId }).returning().catch(dup);
  await audit(db, ctx, "location.created", `Added the location ${l!.name}`);
  publish(ctx.orgId, "products");
  return l;
});
org("patch", "/locations/:id", "inventory.manage", { summary: "Rename a location", body: locationBody }, async ({ ctx, params, body }) => {
  const where = and(eq(L.orgId, ctx.orgId), eq(L.id, params.id!));
  const [old] = await db.select().from(L).where(where);
  if (!old) throw notFound("That location");
  const [l] = await db.update(L).set(body).where(where).returning().catch(dup);
  await audit(db, ctx, "location.updated", `Edited the location ${l!.name}`, undefined, undefined, diff(old, l, { name: ["Name", "text"], address: ["Address", "text"] }));
  publish(ctx.orgId, "products");
  return l;
});
org("post", "/locations/:id/default", "inventory.manage", { summary: "Make this the place sales and deliveries use unless another is chosen" }, async ({ ctx, params }) => {
  await db.transaction(async (tx) => {
    const all = await tx.select().from(L).where(eq(L.orgId, ctx.orgId)).orderBy(L.id).for("no key update");
    const l = all.find((x) => x.id === params.id && !x.archivedAt);
    if (!l) throw notFound("That location");
    await tx.update(L).set({ isDefault: false }).where(and(eq(L.orgId, ctx.orgId), eq(L.isDefault, true)));
    await tx.update(L).set({ isDefault: true }).where(eq(L.id, l.id));
    await audit(tx, ctx, "location.updated", `Made ${l.name} the main location`);
  });
  publish(ctx.orgId, "products");
  return { ok: true };
});
org("delete", "/locations/:id", "inventory.manage", { summary: "Close an empty location; its history stays" }, async ({ ctx, params }) => {
  await db.transaction(async (tx) => {
    const [l] = await tx.select().from(L).where(and(eq(L.orgId, ctx.orgId), eq(L.id, params.id!), isNull(L.archivedAt))).for("update");
    if (!l) throw notFound("That location");
    if (l.isDefault) throw invalid("This is your main location. Make another one the main location first.");
    const [n] = await rows<{ n: number }>(tx, sql`select count(*) as n from location_stock where location_id = ${l.id} and quantity > 0`);
    if (n!.n) throw invalid(`${l.name} still holds stock. Move it out first.`);
    await tx.update(L).set({ archivedAt: new Date(), name: `${l.name} (closed ${l.id.slice(0, 4)})` }).where(eq(L.id, l.id));
    await audit(tx, ctx, "location.closed", `Closed ${l.name}`);
  });
  publish(ctx.orgId, "products");
  return { ok: true };
});

org("get", "/transfers", "inventory.view", { summary: "Stock moved between locations, newest first" }, async ({ ctx }) =>
  rows(db, sql`select x.id, x.lines, x.note, f.name as "from", o.name as "to", u.name as "user", ${iso(sql`x.created_at`)} as "createdAt"
    from stock_transfers x join locations f on f.id = x.from_id join locations o on o.id = x.to_id left join users u on u.id = x.user_id where x.org_id = ${ctx.orgId} order by x.created_at desc limit 50`));
org("post", "/transfers", "inventory.manage", { summary: "Move stock from one location to another", body: transferBody, status: 201 }, async ({ ctx, body }) => {
  const x = await db.transaction((tx) => transferStock(tx, ctx, body));
  publish(ctx.orgId, "products");
  return { id: x.id };
});

/** Batches still on a shelf, earliest expiry first. */
export const batchRows = (c: Ctx, o: { q?: string; within?: number; limit: number; offset?: number }) => rows<{ id: string; productId: string; product: string; unit: string; code: string | null; expiryDate: string | null; quantity: number; location: string; daysLeft: number | null; full_count: number }>(db, sql`
  select b.id, p.id as "productId", p.name as product, p.unit, b.code, b.expiry_date::text as "expiryDate", b.quantity, l.id as "locationId", l.name as location, b.expiry_date - ${localDate(c)}::date as "daysLeft", count(*) over () as full_count
  from batches b join products p on p.id = b.product_id join locations l on l.id = b.location_id
  where b.org_id = ${c.orgId} and b.quantity > 0 and p.archived_at is null ${o.within === undefined ? sql`` : sql`and b.expiry_date <= ${localDate(c)}::date + ${o.within}::int`} ${o.q ? sql`and (p.name ilike ${like(o.q)} or b.code ilike ${like(o.q)})` : sql``}
  order by b.expiry_date asc nulls last, p.name limit ${o.limit} offset ${o.offset ?? 0}`);
org("get", "/inventory/batches", "inventory.view", { summary: "Batches in stock by expiry date", query: listQuery }, async ({ ctx, query: q }) => {
  const list = await batchRows(ctx, { q: q.q, within: { expired: -1, soon: 30 }[q.filter], limit: q.pageSize, offset: (q.page - 1) * q.pageSize });
  return { rows: list.map(({ full_count: _f, ...r }) => r), total: list[0]?.full_count ?? 0 };
});
