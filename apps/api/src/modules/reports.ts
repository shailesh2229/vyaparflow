import { sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { can, forecastDaily, isoDate, METHOD_LABEL, roundQty, REPORTS, type PaymentMethod, type ReportKind } from "@vyapar/shared";
import { db, iso, rows } from "../db/client.ts";
import { batchRows } from "./locations.ts";
import { localDate, type Ctx } from "../lib/context.ts";
import { AppError, invalid, notFound } from "../lib/errors.ts";
import { sendCsv, tenant } from "../lib/http.ts";
import { currentPlan } from "./plan.ts";

export const reports = Router();
const org = tenant(reports);

type Range = { from: string; to: string };
type Column = { key: string; label: string; type: "text" | "money" | "number" | "qty" | "date" | "percent" };
type Stat = { label: string; value: number; type: "money" | "number" | "percent"; previous?: number; upIsGood?: boolean };
export type Report = { columns: Column[]; rows: Record<string, unknown>[]; stats: Stat[]; chart?: { type: "bar" | "line" | "rank"; x: string; series: { key: string; label: string }[] } };

const DAY = 864e5;
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const span = (r: Range) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY) + 1;
const before = (r: Range): Range => ({ from: shift(r.from, -span(r)), to: shift(r.from, -1) });
/** Long ranges group by week or month so charts stay readable. */
const grain = (r: Range) => (span(r) > 184 ? "month" : span(r) > 45 ? "week" : "day");

/** Net sales and cost of goods per day. Tax is money held for the government, so it is never revenue. */
const daily = (c: Ctx, r: Range) => sql`(
  select issue_date as day, total - tax as net, cost_total as cost, total as gross, tax, 1 as bills from invoices where org_id = ${c.orgId} and status = 'finalized' and issue_date between ${r.from}::date and ${r.to}::date
  union all select date, -(amount - tax), -cost, -amount, -tax, 0 from sales_returns where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date)`;

export async function totals(c: Ctx, r: Range) {
  const [x] = await rows<{ net: number; cost: number; gross: number; tax: number; bills: number; expenses: number; collected: number }>(db, sql`
    select coalesce(sum(net), 0) as net, coalesce(sum(cost), 0) as cost, coalesce(sum(gross), 0) as gross, coalesce(sum(tax), 0) as tax, coalesce(sum(bills), 0) as bills,
      (select coalesce(sum(amount), 0) from expenses where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date) as expenses,
      (select coalesce(sum(amount), 0) from payments where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date) as collected
    from ${daily(c, r)} d`);
  return x!;
}

/** How the day's bills become net sales: billed, less the GST in them, less goods taken back. Returns are before GST, so the lines add up to `net` to the paisa. */
async function dayTotals(c: Ctx, day: string) {
  const [x] = await rows<{ bills: number; billed: number; gst: number; returns: number; net: number }>(db, sql`
    select coalesce(sum(bills), 0) as bills, coalesce(sum(gross) filter (where bills = 1), 0) as billed, coalesce(sum(tax) filter (where bills = 1), 0) as gst, coalesce(-sum(net) filter (where bills = 0), 0) as returns, coalesce(sum(net), 0) as net from ${daily(c, { from: day, to: day })} d`);
  return x!;
}

const series = (c: Ctx, r: Range, g: string) => rows<{ day: string; net: number; cost: number; bills: number; expenses: number }>(db, sql`
  with buckets as (select distinct date_trunc(${sql.raw(`'${g}'`)}, d)::date as b from generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d),
  s as (select date_trunc(${sql.raw(`'${g}'`)}, day)::date as b, sum(net) as net, sum(cost) as cost, sum(bills) as bills from ${daily(c, r)} d group by 1),
  e as (select date_trunc(${sql.raw(`'${g}'`)}, date)::date as b, sum(amount) as amount from expenses where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date group by 1)
  select greatest(buckets.b, ${r.from}::date)::text as day, coalesce(s.net, 0) as net, coalesce(s.cost, 0) as cost, coalesce(s.bills, 0) as bills, coalesce(e.amount, 0) as expenses from buckets left join s using (b) left join e using (b) order by 1`);

/** What each line is worth after returns, for product, category and team breakdowns. */
const lines = (c: Ctx, r: Range) => sql`(
  select it.product_id, it.category, i.customer_id, i.finalized_by, it.quantity as qty, it.total - it.tax as net, it.cost from invoice_items it join invoices i on i.id = it.invoice_id
    where it.org_id = ${c.orgId} and i.status = 'finalized' and i.issue_date between ${r.from}::date and ${r.to}::date
  union all select ri.product_id, it.category, i.customer_id, i.finalized_by, -ri.quantity, -(ri.amount - ri.tax), -ri.cost from sales_return_items ri join sales_returns sr on sr.id = ri.return_id join invoice_items it on it.id = ri.invoice_item_id join invoices i on i.id = it.invoice_id
    where ri.org_id = ${c.orgId} and sr.date between ${r.from}::date and ${r.to}::date)`;

const col = (key: string, label: string, type: Column["type"] = "text"): Column => ({ key, label, type });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

const build: Record<ReportKind, (c: Ctx, r: Range) => Promise<Report>> = {
  async sales(c, r) {
    const [now, prev, s] = await Promise.all([totals(c, r), totals(c, before(r)), series(c, r, grain(r))]);
    return {
      columns: [col("day", "Period", "date"), col("bills", "Bills", "number"), col("net", "Net sales", "money")], rows: s.map(({ day, bills, net }) => ({ day, bills, net })),
      stats: [{ label: "Net sales", value: now.net, previous: prev.net, type: "money", upIsGood: true }, { label: "Bills", value: now.bills, previous: prev.bills, type: "number", upIsGood: true }, { label: "Average bill", value: now.bills ? Math.round(now.net / now.bills) : 0, previous: prev.bills ? Math.round(prev.net / prev.bills) : 0, type: "money", upIsGood: true }, { label: "Tax billed", value: now.tax, type: "money" }],
      chart: { type: "bar", x: "day", series: [{ key: "net", label: "Net sales" }] },
    };
  },
  async profit(c, r) {
    const [now, prev, s] = await Promise.all([totals(c, r), totals(c, before(r)), series(c, r, grain(r))]);
    return {
      columns: [col("day", "Period", "date"), col("net", "Net sales", "money"), col("cost", "Cost of goods", "money"), col("profit", "Gross profit", "money"), col("margin", "Margin", "percent"), col("expenses", "Expenses", "money"), col("left", "Operating profit", "money")],
      rows: s.map((x) => ({ ...x, profit: x.net - x.cost, margin: pct(x.net - x.cost, x.net), left: x.net - x.cost - x.expenses })),
      stats: [{ label: "Gross profit", value: now.net - now.cost, previous: prev.net - prev.cost, type: "money", upIsGood: true }, { label: "Gross margin", value: pct(now.net - now.cost, now.net), type: "percent" }, { label: "Expenses", value: now.expenses, previous: prev.expenses, type: "money", upIsGood: false }, { label: "Operating profit", value: now.net - now.cost - now.expenses, previous: prev.net - prev.cost - prev.expenses, type: "money", upIsGood: true }],
      chart: { type: "line", x: "day", series: [{ key: "net", label: "Net sales" }, { key: "profit", label: "Gross profit" }] },
    };
  },
  async products(c, r) {
    const costs = can(c.role, "costs.view");
    const list = await rows<any>(db, sql`select p.name, p.sku, p.unit, coalesce(sum(l.qty), 0) as qty, coalesce(sum(l.net), 0) as net, coalesce(sum(l.net - l.cost), 0) as profit, p.stock from products p left join ${lines(c, r)} l on l.product_id = p.id where p.org_id = ${c.orgId} and (p.archived_at is null or l.qty is not null) group by p.id order by net desc, p.name`);
    const sold = list.filter((x) => x.qty > 0);
    return {
      columns: [col("name", "Product"), col("sku", "SKU"), col("qty", "Sold", "qty"), col("net", "Net sales", "money"), ...(costs ? [col("profit", "Gross profit", "money")] : []), col("stock", "In stock", "qty")], rows: list,
      stats: [{ label: "Products sold", value: sold.length, type: "number" }, { label: "Not sold in this period", value: list.length - sold.length, type: "number" }],
      chart: { type: "rank", x: "name", series: [{ key: "net", label: "Net sales" }] },
    };
  },
  async inventory(c) {
    const list = await rows<any>(db, sql`select name, sku, unit, stock, round(avg_cost) as cost, round(stock * avg_cost) as value, round(stock * selling_price) as retail from products where org_id = ${c.orgId} and archived_at is null order by value desc, name`);
    const sum = (k: string) => list.reduce((a, x) => a + x[k], 0);
    return {
      columns: [col("name", "Product"), col("sku", "SKU"), col("stock", "In stock", "qty"), col("cost", "Average cost", "money"), col("value", "Value at cost", "money"), col("retail", "Value at selling price", "money")], rows: list,
      stats: [{ label: "Value at cost", value: sum("value"), type: "money" }, { label: "Value at selling price", value: sum("retail"), type: "money" }, { label: "Out of stock", value: list.filter((x) => x.stock === 0).length, type: "number" }],
      chart: { type: "rank", x: "name", series: [{ key: "value", label: "Value at cost" }] },
    };
  },
  async expenses(c, r) {
    const [list, now, prev] = await Promise.all([rows<any>(db, sql`select category, count(*) as entries, sum(amount) as amount from expenses where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date group by 1 order by 3 desc`), totals(c, r), totals(c, before(r))]);
    return { columns: [col("category", "Category"), col("entries", "Entries", "number"), col("amount", "Amount", "money"), col("share", "Share", "percent")], rows: list.map((x) => ({ ...x, share: pct(x.amount, now.expenses) })), stats: [{ label: "Total spent", value: now.expenses, previous: prev.expenses, type: "money", upIsGood: false }], chart: { type: "rank", x: "category", series: [{ key: "amount", label: "Amount" }] } };
  },
  async payments(c, r) {
    const [list, now, prev] = await Promise.all([rows<any>(db, sql`select method, count(*) filter (where amount > 0) as entries, coalesce(sum(amount) filter (where amount > 0), 0) as received, coalesce(-sum(amount) filter (where amount < 0), 0) as refunded, sum(amount) as net from payments where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date group by 1 order by net desc`), totals(c, r), totals(c, before(r))]);
    return { columns: [col("method", "Method"), col("entries", "Payments", "number"), col("received", "Received", "money"), col("refunded", "Refunded", "money"), col("net", "Net", "money")], rows: list.map((x) => ({ ...x, method: METHOD_LABEL[x.method as PaymentMethod] })), stats: [{ label: "Collected", value: now.collected, previous: prev.collected, type: "money", upIsGood: true }, { label: "Billed", value: now.gross, previous: prev.gross, type: "money", upIsGood: true }], chart: { type: "rank", x: "method", series: [{ key: "net", label: "Collected" }] } };
  },
  async customers(c, r) {
    const list = await rows<any>(db, sql`select c.name, count(i.id) filter (where i.issue_date between ${r.from}::date and ${r.to}::date) as bills, coalesce(sum(i.total - i.returned) filter (where i.issue_date between ${r.from}::date and ${r.to}::date), 0) as billed, coalesce(sum(i.total - i.returned - i.paid), 0) as balance from customers c left join invoices i on i.org_id = c.org_id and i.customer_id = c.id and i.status = 'finalized' where c.org_id = ${c.orgId} and c.archived_at is null group by c.id order by billed desc, c.name`);
    return { columns: [col("name", "Customer"), col("bills", "Bills", "number"), col("billed", "Billed", "money"), col("balance", "Owes now", "money")], rows: list, stats: [{ label: "Customers billed", value: list.filter((x) => x.bills > 0).length, type: "number" }, { label: "Owed to you now", value: list.reduce((a, x) => a + x.balance, 0), type: "money" }], chart: { type: "rank", x: "name", series: [{ key: "billed", label: "Billed" }] } };
  },
  async suppliers(c, r) {
    const list = await rows<any>(db, sql`select s.name, (select count(*) from purchases p where p.org_id = s.org_id and p.supplier_id = s.id and p.status <> 'cancelled' and p.order_date between ${r.from}::date and ${r.to}::date) as orders, (select coalesce(sum(pr.value), 0) from purchase_receipts pr join purchases p on p.id = pr.purchase_id where pr.org_id = s.org_id and p.supplier_id = s.id and pr.date between ${r.from}::date and ${r.to}::date) as received, (select coalesce(sum(p.received - p.paid), 0) from purchases p where p.org_id = s.org_id and p.supplier_id = s.id and p.status <> 'cancelled') as balance from suppliers s where s.org_id = ${c.orgId} and s.archived_at is null order by received desc, s.name`);
    return { columns: [col("name", "Supplier"), col("orders", "Orders", "number"), col("received", "Goods received", "money"), col("balance", "You owe now", "money")], rows: list, stats: [{ label: "Goods received", value: list.reduce((a, x) => a + x.received, 0), type: "money" }, { label: "You owe now", value: list.reduce((a, x) => a + x.balance, 0), type: "money" }], chart: { type: "rank", x: "name", series: [{ key: "received", label: "Goods received" }] } };
  },
  async purchases(c, r) {
    const g = sql.raw(`'${grain(r)}'`);
    const list = await rows<any>(db, sql`with b as (select distinct date_trunc(${g}, d)::date as b from generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d), x as (select date_trunc(${g}, date)::date as b, count(*) as deliveries, sum(value) as value from purchase_receipts where org_id = ${c.orgId} and date between ${r.from}::date and ${r.to}::date group by 1) select greatest(b.b, ${r.from}::date)::text as day, coalesce(x.deliveries, 0) as deliveries, coalesce(x.value, 0) as value from b left join x using (b) order by 1`);
    return { columns: [col("day", "Period", "date"), col("deliveries", "Deliveries", "number"), col("value", "Goods received", "money")], rows: list, stats: [{ label: "Goods received", value: list.reduce((a, x) => a + x.value, 0), type: "money" }, { label: "Deliveries", value: list.reduce((a, x) => a + x.deliveries, 0), type: "number" }], chart: { type: "bar", x: "day", series: [{ key: "value", label: "Goods received" }] } };
  },
  async employees(c, r) {
    const list = await rows<any>(db, sql`select u.name, m.role, (select count(*) from invoices i where i.org_id = m.org_id and i.finalized_by = u.id and i.status = 'finalized' and i.issue_date between ${r.from}::date and ${r.to}::date) as bills, coalesce(sum(l.net), 0) as net from memberships m join users u on u.id = m.user_id left join ${lines(c, r)} l on l.finalized_by = u.id where m.org_id = ${c.orgId} group by m.id, u.id order by net desc`);
    return { columns: [col("name", "Team member"), col("role", "Role"), col("bills", "Bills", "number"), col("net", "Net sales", "money")], rows: list, stats: [{ label: "Net sales", value: list.reduce((a, x) => a + x.net, 0), type: "money" }], chart: { type: "rank", x: "name", series: [{ key: "net", label: "Net sales" }] } };
  },
};

const rangeQuery = z.object({ from: isoDate.optional(), to: isoDate.optional(), format: z.enum(["json", "csv"]).default("json") });
function range(c: Ctx, q: { from?: string; to?: string }, days = 30): Range {
  const to = q.to ?? localDate(c);
  const r = { from: q.from ?? shift(to, 1 - days), to };
  if (r.from > r.to) throw invalid("The start date is after the end date.");
  if (span(r) > 1100) throw invalid("Choose a range of up to three years.");
  return r;
}

org("get", "/reports/dashboard", "dashboard.view", { summary: "Everything the home screen shows, trimmed to your role", query: z.object({ days: z.coerce.number().refine((n) => [7, 30, 90].includes(n)).default(30), from: isoDate.optional(), to: isoDate.optional() }) }, async ({ ctx, query }) => {
  const r = range(ctx, query, query.days), day = localDate(ctx), costs = can(ctx.role, "costs.view");
  const due = sql`total - returned - paid`;
  const [now, prev, today, yesterday, s, [k], low, overdue, recent, top, methods, categories, [split], [stock], activity, expiring] = await Promise.all([
    totals(ctx, r), totals(ctx, before(r)), dayTotals(ctx, day), totals(ctx, { from: shift(day, -1), to: shift(day, -1) }), series(ctx, r, grain(r)),
    rows<any>(db, sql`select (select count(*) from customers where org_id = ${ctx.orgId} and archived_at is null) as customers, (select count(*) from products where org_id = ${ctx.orgId} and archived_at is null) as products, (select count(*) from invoices where org_id = ${ctx.orgId} and status = 'finalized') as bills,
      (select coalesce(sum(${due}), 0) from invoices where org_id = ${ctx.orgId} and status = 'finalized') as receivable, (select coalesce(sum(received - paid), 0) from purchases where org_id = ${ctx.orgId} and status <> 'cancelled') as payable,
      (select count(*) from products where org_id = ${ctx.orgId} and archived_at is null and min_stock > 0 and stock <= min_stock) as low, (select count(*) from invoices where org_id = ${ctx.orgId} and status = 'finalized' and due_date < ${day} and ${due} > 0) as "overdueCount"`),
    rows<any>(db, sql`select id, name, unit, stock, min_stock as "minStock" from products where org_id = ${ctx.orgId} and archived_at is null and min_stock > 0 and stock <= min_stock order by stock / min_stock, name limit 5`),
    rows<any>(db, sql`select customer_id as "customerId", min(customer_name) as customer, min(id::text) as "invoiceId", count(*) as bills, min(due_date)::text as "dueDate", sum(${due}) as due from invoices where org_id = ${ctx.orgId} and status = 'finalized' and due_date < ${day} and ${due} > 0 group by customer_id, case when customer_id is null then id end order by min(due_date) limit 5`),
    rows<any>(db, sql`select id, number, customer_name as customer, issue_date::text as "issueDate", due_date::text as "dueDate", total, status, ${due} as due from invoices where org_id = ${ctx.orgId} and status = 'finalized' order by finalized_at desc limit 6`),
    rows<any>(db, sql`select p.id, p.name, p.unit, sum(l.qty) as qty, sum(l.net) as net from ${lines(ctx, r)} l join products p on p.id = l.product_id group by p.id having sum(l.net) > 0 order by net desc limit 5`),
    rows<any>(db, sql`select method, sum(amount) as amount from payments where org_id = ${ctx.orgId} and date between ${r.from}::date and ${r.to}::date group by 1 having sum(amount) > 0 order by 2 desc`),
    rows<any>(db, sql`select coalesce(category, 'Other') as category, sum(net) as net from ${lines(ctx, r)} l group by 1 having sum(net) > 0 order by 2 desc limit 6`),
    // Bills made in this period, tax included: what was paid on the day of the bill, and what went to the khata.
    rows<any>(db, sql`select coalesce(sum(least(greatest(spot, 0), worth)), 0) as cash, coalesce(sum(worth - least(greatest(spot, 0), worth)), 0) as credit, count(*) filter (where worth > spot) as "creditBills" from (
      select i.total - i.returned as worth, coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id and p.date = i.issue_date), 0) as spot from invoices i where i.org_id = ${ctx.orgId} and i.status = 'finalized' and i.issue_date between ${r.from}::date and ${r.to}::date) x`),
    costs ? rows<any>(db, sql`select coalesce(sum(round(p.stock * p.avg_cost)), 0) as cost, coalesce(sum(round(p.stock * p.selling_price)), 0) as retail, count(*) filter (where p.stock > 0) as products,
      coalesce(sum(round(p.stock * p.avg_cost)) filter (where not exists (select 1 from invoice_items it join invoices i on i.id = it.invoice_id where it.product_id = p.id and i.status = 'finalized' and i.issue_date > ${day}::date - 30)), 0) as idle from products p where p.org_id = ${ctx.orgId} and p.archived_at is null`) : [],
    can(ctx.role, "audit.view") ? rows<any>(db, sql`select a.id, a.action, a.summary, a.entity, a.entity_id as "entityId", u.name as "user", ${iso(sql`a.created_at`)} as "createdAt" from audit_logs a left join users u on u.id = a.user_id where a.org_id = ${ctx.orgId} order by a.created_at desc limit 7`) : [],
    batchRows(ctx, { within: 7, limit: 5 }),
  ]);
  const gross = now.net - now.cost, grossBefore = prev.net - prev.cost;
  const { payable, ...counts } = k!;
  return {
    range: r, grain: grain(r), today: { ...today, yesterday: yesterday.net }, net: now.net, netPrevious: prev.net, bills: now.bills, counts, low, overdue, recent, top, categories, split, activity, expiring: expiring.map(({ full_count: _f, ...b }) => b), expiringCount: expiring[0]?.full_count ?? 0, generatedAt: new Date().toISOString(),
    methods: methods.map((x) => ({ ...x, label: METHOD_LABEL[x.method as PaymentMethod] })),
    series: s.map((x) => (costs ? { day: x.day, net: x.net, profit: x.net - x.cost, expenses: x.expenses } : { day: x.day, net: x.net })),
    ...(costs ? { payable, stock, profit: gross, profitPrevious: grossBefore, expenses: now.expenses, expensesPrevious: prev.expenses, operating: gross - now.expenses, operatingPrevious: grossBefore - prev.expenses } : {}),
  };
});

/** What the coming days are likely to bring, from the last eight full weeks. Today is left out because it isn't over. */
org("get", "/reports/forecast", "reports.view", { summary: "Expected sales, and what to reorder before it runs out", query: z.object({ days: z.coerce.number().refine((n) => [7, 14, 30].includes(n)).default(14) }) }, async ({ ctx, query: { days } }) => {
  const last = shift(localDate(ctx), -1), r = { from: shift(last, -55), to: last };
  const [s, sold, stock, [first]] = await Promise.all([
    series(ctx, r, "day"),
    rows<{ id: string; ago: number; qty: number }>(db, sql`select x.product_id as id, ${last}::date - x.day as ago, sum(x.qty) as qty from (
      select it.product_id, i.issue_date as day, it.quantity as qty from invoice_items it join invoices i on i.id = it.invoice_id where it.org_id = ${ctx.orgId} and i.status = 'finalized' and i.issue_date between ${r.from}::date and ${r.to}::date
      union all select ri.product_id, sr.date, -ri.quantity from sales_return_items ri join sales_returns sr on sr.id = ri.return_id join invoice_items it on it.id = ri.invoice_item_id join invoices i on i.id = it.invoice_id where ri.org_id = ${ctx.orgId} and i.status = 'finalized' and sr.date between ${r.from}::date and ${r.to}::date) x group by 1, 2`),
    rows<{ id: string; name: string; unit: string; stock: number; minStock: number; onOrder: number }>(db, sql`select p.id, p.name, p.unit, p.stock, p.min_stock as "minStock", coalesce((select sum(pi.quantity - pi.received_qty) from purchase_items pi join purchases o on o.id = pi.purchase_id where pi.product_id = p.id and o.status in ('ordered', 'partial')), 0) as "onOrder" from products p where p.org_id = ${ctx.orgId} and p.archived_at is null`),
    rows<{ day: string | null }>(db, sql`select min(issue_date)::text as day from invoices where org_id = ${ctx.orgId} and status = 'finalized'`),
  ]);
  // Days before the shop's first bill are not slow days, they are no data.
  const start = first?.day && first.day > r.from ? span({ from: r.from, to: first.day }) - 1 : 0, net = first?.day ? s.slice(start).map((x) => x.net) : [];
  if (net.length < 14) return { ready: false as const, have: net.length, need: 14 };
  const expected = forecastDaily(net, days), test = forecastDaily(net.slice(0, -14), 14), real = net.slice(-14).reduce((a, b) => a + b, 0);
  const daily = new Map<string, number[]>();
  for (const x of sold) { const d = daily.get(x.id) ?? Array<number>(net.length).fill(0); if (x.ago < net.length) d[net.length - 1 - x.ago] = x.qty; daily.set(x.id, d); }
  const products = stock.filter((p) => daily.has(p.id)).map((p) => {
    const next = forecastDaily(daily.get(p.id)!, days).map((n) => Math.max(0, n)), need = next.reduce((a, b) => a + b, 0), perDay = need / days;
    return { ...p, perDay: roundQty(perDay), need: roundQty(need), daysLeft: perDay > 0 ? Math.floor(p.stock / perDay) : null, suggest: Math.max(0, Math.ceil(need + p.minStock - p.stock - p.onOrder)) };
  }).filter((p) => p.perDay > 0).sort((a, b) => a.daysLeft! - b.daysLeft!);
  return {
    ready: true as const, days, total: expected.reduce((a, b) => a + b, 0), recent: net.slice(-days).reduce((a, b) => a + b, 0), recentDays: Math.min(days, net.length),
    missed: net.length >= 28 && real > 0 ? Math.round((Math.abs(test.reduce((a, b) => a + b, 0) - real) / real) * 100) : null,
    series: [...s.slice(-28).map((x, i, a) => ({ day: x.day, net: x.net, expected: i === a.length - 1 ? x.net : null })), ...expected.map((n, i) => ({ day: shift(last, i + 1), net: null, expected: n }))], products,
  };
});

org("get", "/reports/:kind", "reports.view", { summary: "A report as data or CSV", query: rangeQuery }, async ({ ctx, params, query, res }) => {
  const kind = params.kind as ReportKind;
  if (!Object.hasOwn(REPORTS, kind)) throw notFound("That report");
  if (REPORTS[kind].advanced && !(await currentPlan(db, ctx.orgId)).advancedReports) throw new AppError(402, "plan_limit", `The ${REPORTS[kind].label.toLowerCase()} report is part of the Pro plan.`);
  const r = range(ctx, query);
  const out = await build[kind](ctx, r);
  if (query.format === "json") return { ...out, range: r, previous: before(r) };
  sendCsv(res, `${kind}-${r.from}-to-${r.to}`, [out.columns.map((c) => c.label + (c.type === "money" ? " (INR)" : c.type === "percent" ? " (%)" : "")), ...out.rows.map((x) => out.columns.map((c) => (c.type === "money" ? (x[c.key] as number) / 100 : (x[c.key] as string | number))))]);
  return undefined;
});
