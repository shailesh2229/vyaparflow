import { and, eq, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import { contactBody, listQuery, paymentBody } from "@vyapar/shared";
import { db, rows, t } from "../db/client.ts";
import { audit, diff } from "../lib/context.ts";
import { invalid, notFound } from "../lib/errors.ts";
import { sendCsv, tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { settleCustomer } from "./invoices.ts";
import { like } from "./products.ts";

export const contacts = Router();
const org = tenant(contacts);

const WATCH = { name: ["Name", "text"], phone: ["Phone", "text"], email: ["Email", "text"], address: ["Address", "text"], gstin: ["GSTIN", "text"], tag: ["Group", "text"], notes: ["Notes", "text"] } as const;
const customerRows = (orgId: string, q: { q: string; filter: string; category: string; sort: string; dir: string; limit: number; offset: number }) => rows<any>(db, sql`
  select *, count(*) over () as full_count from (
    select c.id, c.name, c.phone, c.email, c.tag, coalesce(sum(i.total - i.returned), 0) as billed, coalesce(sum(i.total - i.returned - i.paid), 0) as balance, count(i.id) as bills, max(i.issue_date)::text as "lastBill"
    from customers c left join invoices i on i.org_id = c.org_id and i.customer_id = c.id and i.status = 'finalized'
    where c.org_id = ${orgId} and c.archived_at is null ${q.q ? sql`and (c.name ilike ${like(q.q)} or c.phone ilike ${like(q.q)} or c.email ilike ${like(q.q)})` : sql``} ${q.category ? sql`and c.tag = ${q.category}` : sql``}
    group by c.id) x ${q.filter === "owing" ? sql`where balance > 0` : sql``}
  order by ${{ balance: sql`balance`, billed: sql`billed`, last: sql`"lastBill"` }[q.sort] ?? sql`lower(name)`} ${q.dir === "desc" ? sql`desc nulls last` : sql`asc nulls last`}, id limit ${q.limit} offset ${q.offset}`);
const supplierRows = (orgId: string, q: { q: string; filter: string; sort: string; dir: string; limit: number; offset: number }) => rows<any>(db, sql`
  select *, count(*) over () as full_count from (
    select c.id, c.name, c.phone, c.email, c.tag, coalesce(sum(p.received), 0) as billed, coalesce(sum(p.received - p.paid), 0) as balance, count(p.id) as bills, max(p.order_date)::text as "lastBill"
    from suppliers c left join purchases p on p.org_id = c.org_id and p.supplier_id = c.id and p.status <> 'cancelled'
    where c.org_id = ${orgId} and c.archived_at is null ${q.q ? sql`and (c.name ilike ${like(q.q)} or c.phone ilike ${like(q.q)} or c.email ilike ${like(q.q)})` : sql``}
    group by c.id) x ${q.filter === "owing" ? sql`where balance > 0` : sql``}
  order by ${{ balance: sql`balance`, billed: sql`billed`, last: sql`"lastBill"` }[q.sort] ?? sql`lower(name)`} ${q.dir === "desc" ? sql`desc nulls last` : sql`asc nulls last`}, id limit ${q.limit} offset ${q.offset}`);

for (const kind of ["customers", "suppliers"] as const) {
  const table = t[kind], one = kind === "customers" ? "customer" : "supplier", One = kind === "customers" ? "That customer" : "That supplier";
  const viewPerm = kind === "customers" ? "customers.manage" : "suppliers.view", editPerm = kind === "customers" ? "customers.manage" : "purchases.manage";
  const load = kind === "customers" ? customerRows : supplierRows;

  org("get", `/${kind}`, viewPerm, { summary: `Search and list ${kind} with balances`, query: listQuery }, async ({ ctx, query: q }) => {
    const [list, tags, [s]] = await Promise.all([
      load(ctx.orgId, { ...q, limit: q.pageSize, offset: (q.page - 1) * q.pageSize }),
      db.selectDistinct({ tag: table.tag }).from(table).where(and(eq(table.orgId, ctx.orgId), sql`${table.tag} is not null`)),
      kind === "customers"
        ? rows<any>(db, sql`select coalesce(sum(total - returned - paid), 0) as balance, count(distinct customer_id) as owing from invoices where org_id = ${ctx.orgId} and status = 'finalized' and total - returned - paid > 0`)
        : rows<any>(db, sql`select coalesce(sum(received - paid), 0) as balance, count(distinct supplier_id) as owing from purchases where org_id = ${ctx.orgId} and status <> 'cancelled' and received - paid > 0`),
    ]);
    return { rows: list.map(({ full_count: _f, ...r }) => r), total: list[0]?.full_count ?? 0, tags: tags.map((x) => x.tag), summary: s };
  });
  org("get", `/${kind}/export`, "reports.view", { summary: `${One.replace("That ", "")} list as CSV` }, async ({ ctx, res }) => {
    const list = await load(ctx.orgId, { q: "", filter: "", category: "", sort: "", dir: "asc", limit: 20000, offset: 0 });
    sendCsv(res, kind, [["name", "phone", "email", "group", kind === "customers" ? "billed" : "received", "outstanding", "last_date"], ...list.map((r) => [r.name, r.phone, r.email, r.tag, r.billed / 100, r.balance / 100, r.lastBill])]);
  });
  org("post", `/${kind}`, editPerm, { summary: `Add a ${one}`, body: contactBody, status: 201 }, async ({ ctx, body }) => {
    const [c] = await db.insert(table).values({ ...body, orgId: ctx.orgId }).returning();
    await audit(db, ctx, `${one}.created`, `Added ${one} ${c!.name}`, one, c!.id);
    publish(ctx.orgId, kind);
    return c;
  });
  org("patch", `/${kind}/:id`, editPerm, { summary: `Edit a ${one}`, body: contactBody }, async ({ ctx, params, body }) => {
    const [old] = await db.select().from(table).where(and(eq(table.orgId, ctx.orgId), eq(table.id, params.id!)));
    const [c] = await db.update(table).set(body).where(and(eq(table.orgId, ctx.orgId), eq(table.id, params.id!))).returning();
    if (!c) throw notFound(One);
    await audit(db, ctx, `${one}.updated`, `Edited ${one} ${c.name}`, one, c.id, diff(old, c, WATCH));
    publish(ctx.orgId, kind);
    return c;
  });
  org("delete", `/${kind}/:id`, kind === "customers" ? "invoices.cancel" : "purchases.manage", { summary: `Archive a ${one}` }, async ({ ctx, params }) => {
    const [b] = kind === "customers"
      ? await rows<{ n: number }>(db, sql`select count(*) as n from invoices where org_id = ${ctx.orgId} and customer_id = ${params.id} and status = 'finalized' and total - returned - paid > 0`)
      : await rows<{ n: number }>(db, sql`select count(*) as n from purchases where org_id = ${ctx.orgId} and supplier_id = ${params.id} and status in ('ordered', 'partial') or (org_id = ${ctx.orgId} and supplier_id = ${params.id} and status <> 'cancelled' and received > paid)`);
    if (b!.n > 0) throw invalid(kind === "customers" ? "This customer still owes money. Settle their bills first." : "This supplier has an open order or an unpaid balance.");
    const [c] = await db.update(table).set({ archivedAt: new Date() }).where(and(eq(table.orgId, ctx.orgId), eq(table.id, params.id!), isNull(table.archivedAt))).returning();
    if (!c) throw notFound(One);
    await audit(db, ctx, `${one}.archived`, `Archived ${one} ${c.name}`, one, c.id);
    publish(ctx.orgId, kind);
    return { ok: true };
  });
  org("get", `/${kind}/:id`, viewPerm, { summary: `A ${one} and their running statement` }, async ({ ctx, params }) => {
    const [c] = await db.select().from(table).where(and(eq(table.orgId, ctx.orgId), eq(table.id, params.id!)));
    if (!c) throw notFound(One);
    const list = await rows<{ kind: string; date: string; label: string; ref: string; amount: number }>(db, kind === "customers" ? sql`
      select * from (
        select 'bill' as kind, i.issue_date::text as date, i.number as label, i.id as ref, i.total as amount, i.finalized_at as at from invoices i where i.org_id = ${ctx.orgId} and i.customer_id = ${c.id} and i.status = 'finalized'
        union all select case when p.amount < 0 then 'refund' else 'payment' end, p.date::text, i.number || ', ' || case p.method when 'upi' then 'UPI' when 'bank' then 'bank transfer' else p.method::text end, i.id, -p.amount, p.created_at from payments p join invoices i on i.id = p.invoice_id where p.org_id = ${ctx.orgId} and i.customer_id = ${c.id} and i.status = 'finalized'
        union all select 'return', r.date::text, i.number, i.id, -r.amount, r.created_at from sales_returns r join invoices i on i.id = r.invoice_id where r.org_id = ${ctx.orgId} and i.customer_id = ${c.id} and i.status = 'finalized'
      ) x order by date, at, kind` : sql`
      select * from (
        select 'goods' as kind, r.date::text as date, p.number as label, p.id as ref, r.value as amount, r.created_at as at from purchase_receipts r join purchases p on p.id = r.purchase_id where r.org_id = ${ctx.orgId} and p.supplier_id = ${c.id} and p.status <> 'cancelled'
        union all select 'payment', s.date::text, p.number || ', ' || case s.method when 'upi' then 'UPI' when 'bank' then 'bank transfer' else s.method::text end, p.id, -s.amount, s.created_at from supplier_payments s join purchases p on p.id = s.purchase_id where s.org_id = ${ctx.orgId} and p.supplier_id = ${c.id} and p.status <> 'cancelled'
      ) x order by date, at, kind`);
    let balance = 0;
    const statement = list.map(({ kind, date, label, ref, amount }) => ({ kind, date, label, ref, amount, balance: (balance += amount) }));
    return { ...c, balance, billed: list.filter((x) => x.kind === "bill" || x.kind === "goods" || x.kind === "return").reduce((a, x) => a + x.amount, 0), statement: statement.reverse() };
  });
}

org("post", "/customers/:id/payments", "payments.record", { summary: "Take one payment against all unpaid bills, oldest first", body: paymentBody, status: 201 }, async ({ ctx, params, body }) => {
  const out = await settleCustomer(ctx, params.id!, body, body.idempotencyKey);
  publish(ctx.orgId, "invoices", "customers", "reports");
  return out;
});
