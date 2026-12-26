import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { can, PERMISSIONS, PLANS, type Permission, type Role } from "@vyapar/shared";
import { db, rows, t } from "../db/client.ts";
import { backupAndPrune, listBackups } from "../db/backup.ts";
import { env } from "../env.ts";
import { forbidden, notFound, notInDemo } from "../lib/errors.ts";
import { authed, open, tenant, type User } from "../lib/http.ts";
import { report } from "../lib/monitor.ts";

export const misc = Router();
const org = tenant(misc), me = authed(misc), pub = open(misc);

const visible = (role: Role) => sql.join((Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p)).map((p) => sql`${p}`), sql`, `);
org("get", "/notifications", "dashboard.view", { summary: "Alerts for your role, with read state" }, async ({ ctx }) => {
  const list = await rows<{ read: boolean }>(db, sql`
    select n.id, n.type, n.title, n.body, n.link, to_char(n.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "createdAt", r.user_id is not null as read
    from notifications n left join notification_reads r on r.notification_id = n.id and r.user_id = ${ctx.userId}
    where n.org_id = ${ctx.orgId} and n.permission in (${visible(ctx.role)}) order by n.created_at desc limit 40`);
  return { rows: list, unread: list.filter((n) => !n.read).length };
});
org("post", "/notifications/read", "dashboard.view", { summary: "Mark all alerts read" }, async ({ ctx }) => {
  await db.execute(sql`insert into notification_reads (user_id, notification_id) select ${ctx.userId}, id from notifications where org_id = ${ctx.orgId} on conflict do nothing`);
  return { ok: true };
});

const adminOnly = (u: User) => { if (!u.isPlatformAdmin) throw forbidden("This page is for platform operators."); };
/** The sample operator is open to every visitor, so it is shown the sample businesses and nothing else on the server. */
const SAMPLE_ORGS = sql`(select m.org_id from memberships m join users u on u.id = m.user_id where u.is_demo)`;
me("get", "/admin/overview", { summary: "Platform totals. Counts only, never a business's own records" }, async ({ user }) => {
  adminOnly(user);
  const demo = user.isDemo, only = (col: SQL) => (demo ? sql`${col} in ${SAMPLE_ORGS}` : sql`true`), people = demo ? sql`u.is_demo` : sql`true`;
  const [[c], orgs, failed, plans, events, backups] = await Promise.all([
    rows<any>(db, sql`select (select count(*) from organizations o where ${only(sql`o.id`)}) as businesses, (select count(*) from users u where ${people}) as users, (select count(distinct s.user_id) from sessions s join users u on u.id = s.user_id where s.last_seen_at > now() - interval '7 days' and ${people}) as "activeUsers", (select count(*) from invoices i where i.status = 'finalized' and i.finalized_at > now() - interval '30 days' and ${only(sql`i.org_id`)}) as "bills30"${demo ? sql`, 0 as queued, 0 as failed` : sql`, (select count(*) from jobs where status = 'queued') as queued, (select count(*) from jobs where status = 'failed') as failed`}`),
    rows<any>(db, sql`select o.id, o.name, o.category, coalesce(s.plan, 'free') as plan, coalesce(s.status, 'active') as status, to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "createdAt", (select count(*) from memberships m where m.org_id = o.id and m.active) as members, (select count(*) from invoices i where i.org_id = o.id and i.finalized_at > now() - interval '30 days') as bills30 from organizations o left join subscriptions s on s.org_id = o.id where ${only(sql`o.id`)} order by o.created_at desc limit 200`),
    demo ? [] : db.select({ id: t.jobs.id, type: t.jobs.type, attempts: t.jobs.attempts, lastError: t.jobs.lastError, createdAt: t.jobs.createdAt }).from(t.jobs).where(eq(t.jobs.status, "failed")).orderBy(desc(t.jobs.createdAt)).limit(20),
    rows<{ plan: keyof typeof PLANS; n: number }>(db, sql`select plan, count(*) as n from subscriptions s where (plan = 'free' or period_end > now()) and ${only(sql`s.org_id`)} group by 1`),
    db.select({ id: t.auditLogs.id, action: t.auditLogs.action, createdAt: t.auditLogs.createdAt, business: t.organizations.name }).from(t.auditLogs).leftJoin(t.organizations, eq(t.organizations.id, t.auditLogs.orgId)).where(and(sql`(${t.auditLogs.action} like 'team.%' or ${t.auditLogs.action} like 'plan.%' or ${t.auditLogs.action} like 'business.%' or ${t.auditLogs.action} like 'admin.%')`, only(sql`${t.auditLogs.orgId}`))).orderBy(desc(t.auditLogs.createdAt)).limit(15),
    demo ? [] : listBackups(env.BACKUP_DIR),
  ]);
  return { ...c, demo, backups: backups.slice(0, 7), autoBackup: env.AUTO_BACKUP === "on", mrr: plans.reduce((a, p) => a + PLANS[p.plan].price * p.n, 0), plans, businessList: orgs, failedJobs: failed, events };
});
me("post", "/admin/backups", { summary: "Take a full backup now", status: 201 }, async ({ user }) => {
  adminOnly(user);
  notInDemo(user, "Backups cover the whole server, so the sample operator can't take one.");
  const r = await backupAndPrune(env.DATABASE_URL, env.BACKUP_DIR);
  await db.insert(t.auditLogs).values({ userId: user.id, action: "admin.backup", summary: `Backed up ${r.rows} rows` });
  return { rows: r.rows };
});

/** Everything a business has entered, for safekeeping or for moving elsewhere. Sign-in details are not part of it. */
const MINE = ["products", "locations", "location_stock", "batches", "customers", "suppliers", "invoices", "invoice_items", "payments", "sales_returns", "sales_return_items", "purchases", "purchase_items", "purchase_receipts", "supplier_payments", "stock_transfers", "stock_movements", "expenses", "audit_logs"];
org("get", "/export", "data.export", { summary: "Download all of this business's records as JSON" }, async ({ ctx, res }) => {
  const data: Record<string, unknown> = { business: ctx.org, exportedAt: new Date().toISOString() };
  await db.transaction(async (tx) => { for (const name of MINE) data[name] = (await rows<{ r: unknown }>(tx, sql`select row_to_json(x) as r from ${sql.identifier(name)} x where org_id = ${ctx.orgId}`)).map((x) => x.r); }, { isolationLevel: "repeatable read", accessMode: "read only" });
  res.attachment(`vyaparflow-${ctx.org.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.json`).json(data);
});

me("post", "/admin/jobs/:id/retry", { summary: "Queue a failed job again" }, async ({ user, params }) => {
  adminOnly(user);
  notInDemo(user, "The sample operator can look, but not retry jobs.");
  const [j] = await db.update(t.jobs).set({ status: "queued", attempts: 0, runAt: new Date() }).where(eq(t.jobs.id, params.id!)).returning();
  if (!j) throw notFound("That job");
  await db.insert(t.auditLogs).values({ userId: user.id, action: "admin.job_retried", summary: `Retried a ${j.type} job` });
  return { ok: true };
});

pub("get", "/dev/mail", { summary: "Mail sent while developing locally. Off in production" }, async () => {
  if (!env.devTools) throw notFound();
  return db.select().from(t.emails).orderBy(desc(t.emails.createdAt)).limit(30);
});
/** A page that broke in someone's browser. Anyone can call this, so it is limited, kept short and treated as text. */
misc.use("/client-errors", rateLimit({ windowMs: 15 * 60_000, limit: 20, legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""), handler: (_q, res) => void res.status(204).end() }));
pub("post", "/client-errors", { summary: "Report that a page broke in the browser", body: z.object({ name: z.string().regex(/^\w{1,40}$/).catch("Error"), message: z.string().max(5000).default(""), page: z.string().regex(/^\/[\w/-]{0,120}$/).catch("/") }) }, async ({ body }) => {
  const page = body.page.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id");
  console.error("browser:", JSON.stringify({ name: body.name, message: body.message.slice(0, 300), page }));
  void report(body.name, `the page ${page}`);
});
pub("get", "/health", { summary: "Is the API up and can it reach the database" }, async () => { await db.execute(sql`select 1`); return { ok: true, demo: env.demo }; });
