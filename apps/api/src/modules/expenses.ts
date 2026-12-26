import { and, desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { expenseBody, formatMoney, listQuery } from "@vyapar/shared";
import { db, t } from "../db/client.ts";
import { audit, diff, today } from "../lib/context.ts";
import { invalid, notFound } from "../lib/errors.ts";
import { sendCsv, tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { like } from "./products.ts";

export const expenses = Router();
const org = tenant(expenses);
const E = t.expenses;
const WATCH = { category: ["Category", "text"], amount: ["Amount", "money"], date: ["Date", "date"], method: ["Paid by", "text"], description: ["What for", "text"] } as const;
const where = (orgId: string, q: { q: string; category: string; from?: string; to?: string }) => and(eq(E.orgId, orgId), q.category ? eq(E.category, q.category) : undefined, q.q ? sql`(${E.description} ilike ${like(q.q)} or ${E.category} ilike ${like(q.q)})` : undefined, q.from ? sql`${E.date} >= ${q.from}` : undefined, q.to ? sql`${E.date} <= ${q.to}` : undefined);

org("get", "/expenses", "expenses.manage", { summary: "Search and list expenses", query: listQuery }, async ({ ctx, query: q }) => {
  const w = where(ctx.orgId, q);
  const [list, [n], cats] = await Promise.all([
    db.select({ id: E.id, category: E.category, amount: E.amount, date: E.date, method: E.method, description: E.description, user: t.users.name }).from(E).leftJoin(t.users, eq(t.users.id, E.userId)).where(w).orderBy(desc(E.date), desc(E.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)`, sum: sql<number>`coalesce(sum(${E.amount}), 0)` }).from(E).where(w),
    db.select({ category: E.category, amount: sql<number>`sum(${E.amount})` }).from(E).where(w).groupBy(E.category).orderBy(sql`2 desc`),
  ]);
  return { rows: list, total: n!.n, summary: { total: n!.sum, categories: cats } };
});
org("get", "/expenses/export", "expenses.manage", { summary: "Expenses as CSV", query: listQuery }, async ({ ctx, query: q, res }) => {
  const list = await db.select().from(E).where(where(ctx.orgId, q)).orderBy(desc(E.date)).limit(20000);
  sendCsv(res, "expenses", [["date", "category", "description", "method", "amount"], ...list.map((e) => [e.date, e.category, e.description, e.method, e.amount / 100])]);
});
org("post", "/expenses", "expenses.manage", { summary: "Record an expense", body: expenseBody, status: 201 }, async ({ ctx, body }) => {
  if (body.date > today(ctx)) throw invalid("The date can't be in the future.", { date: "In the future" });
  const [e] = await db.insert(E).values({ ...body, orgId: ctx.orgId, userId: ctx.userId }).returning();
  await audit(db, ctx, "expense.created", `Spent ${formatMoney(body.amount)} on ${body.category}`, "expense", e!.id);
  publish(ctx.orgId, "expenses", "reports");
  return e;
});
org("patch", "/expenses/:id", "expenses.manage", { summary: "Edit an expense", body: expenseBody }, async ({ ctx, params, body }) => {
  if (body.date > today(ctx)) throw invalid("The date can't be in the future.", { date: "In the future" });
  const [old] = await db.select().from(E).where(and(eq(E.orgId, ctx.orgId), eq(E.id, params.id!)));
  const [e] = await db.update(E).set(body).where(and(eq(E.orgId, ctx.orgId), eq(E.id, params.id!))).returning();
  if (!e) throw notFound("That expense");
  await audit(db, ctx, "expense.updated", `Edited an expense: ${body.category}, ${formatMoney(body.amount)}`, "expense", e.id, diff(old, e, WATCH));
  publish(ctx.orgId, "expenses", "reports");
  return e;
});
org("delete", "/expenses/:id", "expenses.manage", { summary: "Delete an expense" }, async ({ ctx, params }) => {
  const [e] = await db.delete(E).where(and(eq(E.orgId, ctx.orgId), eq(E.id, params.id!))).returning();
  if (!e) throw notFound("That expense");
  await audit(db, ctx, "expense.deleted", `Deleted an expense: ${e.category}, ${formatMoney(e.amount)}`, undefined, undefined, diff(e, undefined, WATCH));
  publish(ctx.orgId, "expenses", "reports");
  return { ok: true };
});
