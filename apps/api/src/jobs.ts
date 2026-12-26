import { and, eq, sql } from "drizzle-orm";
import { formatMoney, formatQty } from "@vyapar/shared";
import { db, rows, t, type Db } from "./db/client.ts";
import { env } from "./env.ts";
import { backupAndPrune, listBackups } from "./db/backup.ts";
import { refreshSamples } from "./db/demo.ts";
import { localDate, notify } from "./lib/context.ts";
import { report } from "./lib/monitor.ts";
import { invoicePdf } from "./modules/pdf.ts";
import { publish } from "./realtime.ts";

type Mail = { key: string; to: string; subject: string; body: string; link?: string; invoice?: { orgId: string; id: string } };
const MAX_ATTEMPTS = 5;

/** Queued in the caller's transaction, so mail is sent only if the business change commits. The key makes a repeat a no-op. */
export async function queueMail(q: Db, mail: Mail) {
  await q.insert(t.jobs).values({ type: "email", payload: mail, uniqueKey: `email:${mail.key}` }).onConflictDoNothing();
}

export async function deliver(mail: Mail) {
  await db.insert(t.emails).values({ uniqueKey: mail.key, to: mail.to, subject: mail.subject, body: mail.body, link: mail.link }).onConflictDoNothing();
  const [row] = await db.select().from(t.emails).where(eq(t.emails.uniqueKey, mail.key));
  if (row?.sentAt) return;
  if (env.RESEND_API_KEY) {
    const attachments = mail.invoice ? [await invoicePdf(mail.invoice.orgId, mail.invoice.id).then((p) => ({ filename: `${p.number}.pdf`, content: p.buffer.toString("base64") }))] : undefined;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": mail.key },
      body: JSON.stringify({ from: env.MAIL_FROM, to: mail.to, subject: mail.subject, text: mail.link ? `${mail.body}\n\n${mail.link}` : mail.body, attachments }),
    });
    if (!r.ok) throw new Error(`Mail provider answered ${r.status}`);
  } else if (env.production) throw new Error("No mail provider is configured");
  await db.update(t.emails).set({ sentAt: new Date() }).where(eq(t.emails.uniqueKey, mail.key));
}

/** Claims one due job. SKIP LOCKED lets several workers run side by side without taking the same one. */
export async function runNextJob(): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [job] = await tx.select().from(t.jobs).where(and(eq(t.jobs.status, "queued"), sql`${t.jobs.runAt} <= now()`)).orderBy(t.jobs.runAt).limit(1).for("update", { skipLocked: true });
    if (!job) return false;
    const attempts = job.attempts + 1;
    try {
      if (job.type === "email") await deliver(job.payload as Mail);
      await tx.update(t.jobs).set({ status: "done", attempts, lastError: null }).where(eq(t.jobs.id, job.id));
    } catch (e) {
      if (attempts >= MAX_ATTEMPTS) void report(`An ${job.type} job failed ${MAX_ATTEMPTS} times and was given up`, "worker");
      await tx.update(t.jobs).set({
        attempts, lastError: String((e as Error).message).slice(0, 500), status: attempts >= MAX_ATTEMPTS ? "failed" : "queued", runAt: new Date(Date.now() + 2 ** attempts * 5000),
      }).where(eq(t.jobs.id, job.id));
    }
    return true;
  });
}

/** One email a day to owners who asked for it. The date in the key makes a second sweep, or a second worker, a no-op. */
export async function dailySummaries(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  if (hour < 8) return 0;
  const orgs = await db.select().from(t.organizations).where(eq(t.organizations.dailyEmail, true));
  let sent = 0;
  for (const org of orgs) {
    const day = localDate({ org }, now), before = localDate({ org }, new Date(+now - 864e5));
    const [x] = await rows<{ net: number; bills: number; low: number; overdue: number; owed: number; expiring: number }>(db, sql`select
      (select coalesce(sum(total - tax), 0) from invoices where org_id = ${org.id} and status = 'finalized' and issue_date = ${before}) as net, (select count(*) from invoices where org_id = ${org.id} and status = 'finalized' and issue_date = ${before}) as bills,
      (select count(*) from products where org_id = ${org.id} and archived_at is null and min_stock > 0 and stock <= min_stock) as low,
      (select count(*) from invoices where org_id = ${org.id} and status = 'finalized' and due_date < ${day} and total - returned - paid > 0) as overdue, (select coalesce(sum(total - returned - paid), 0) from invoices where org_id = ${org.id} and status = 'finalized' and due_date < ${day}) as owed,
      (select count(*) from batches b join products p on p.id = b.product_id where b.org_id = ${org.id} and b.quantity > 0 and p.archived_at is null and b.expiry_date <= ${day}::date + 7) as expiring`);
    const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const lines = [`Yesterday: ${formatMoney(x!.net)} in ${s(x!.bills, "bill")}, before tax.`, x!.overdue ? `${s(x!.overdue, "bill is", "bills are")} overdue, worth ${formatMoney(x!.owed)}.` : "No bill is overdue.", x!.low ? `${s(x!.low, "product needs", "products need")} restocking.` : "Nothing is running low.", ...(x!.expiring ? [`${s(x!.expiring, "batch expires", "batches expire")} within a week.`] : [])];
    const owners = await db.select({ id: t.users.id, email: t.users.email, name: t.users.name }).from(t.memberships).innerJoin(t.users, eq(t.users.id, t.memberships.userId)).where(and(eq(t.memberships.orgId, org.id), eq(t.memberships.role, "owner"), eq(t.memberships.active, true), eq(t.users.isDemo, false), sql`${t.users.emailVerifiedAt} is not null`));
    for (const u of owners) { await queueMail(db, { key: `daily:${org.id}:${u.id}:${day}`, to: u.email, subject: `${org.name}: your morning summary`, body: `Namaste ${u.name},\n\n${lines.join("\n")}`, link: `${env.WEB_ORIGIN}/app` }); sent++; }
  }
  return sent;
}

/** Keeps the last seven daily backups. */
async function nightlyBackup() {
  if (env.AUTO_BACKUP === "off" || env.NODE_ENV === "test") return;
  const [newest] = await listBackups(env.BACKUP_DIR);
  if (!newest || Date.now() - Date.parse(newest.createdAt) > 23 * 36e5) await backupAndPrune(env.DATABASE_URL, env.BACKUP_DIR);
}

/** Sign-ins and email links that ended a while ago are only clutter. */
export const tidy = () => db.execute(sql`with s as (delete from sessions where expires_at < now() - interval '1 day') delete from verification_tokens where expires_at < now() - interval '7 days'`);

/** Daily sweep: one overdue alert per bill, one per batch about to expire, one renewal reminder per billing period. */
export async function sweep() {
  // The sample shops never pay, so their plan is carried forward. Otherwise a public demo loses its reports after a month.
  await db.execute(sql`update subscriptions set period_end = now() + interval '21 days', status = 'active' where plan <> 'free' and period_end < now() + interval '3 days' and org_id in (select m.org_id from memberships m join users u on u.id = m.user_id where u.is_demo)`);
  const overdue = await rows<{ org_id: string; id: string; number: string; name: string; due: number }>(db, sql`
    select i.org_id, i.id, i.number, coalesce(i.customer_name, 'Walk-in') as name, i.total - i.returned - i.paid as due
    from invoices i join organizations o on o.id = i.org_id
    where i.status = 'finalized' and i.due_date < (now() at time zone o.timezone)::date and i.total - i.returned - i.paid > 0
      and not exists (select 1 from notifications n where n.org_id = i.org_id and n.dedupe_key = 'overdue:' || i.id)
    limit 500`);
  for (const r of overdue) await notify(db, { orgId: r.org_id }, { type: "overdue", permission: "invoices.view", title: `${r.name} owes ${formatMoney(r.due)}`, body: `${r.number} is past its due date.`, link: `/app/sales/${r.id}`, dedupeKey: `overdue:${r.id}` });
  const expiring = await rows<{ org_id: string; id: string; product_id: string; name: string; unit: string; quantity: number; expiry: string; left: number; place: string }>(db, sql`
    select b.org_id, b.id, p.id as product_id, p.name, p.unit, b.quantity, b.expiry_date::text as expiry, b.expiry_date - (now() at time zone o.timezone)::date as left, l.name as place
    from batches b join products p on p.id = b.product_id join organizations o on o.id = b.org_id join locations l on l.id = b.location_id
    where b.quantity > 0 and p.archived_at is null and b.expiry_date <= (now() at time zone o.timezone)::date + 7
      and not exists (select 1 from notifications n where n.org_id = b.org_id and n.dedupe_key = 'expiry:' || b.id) limit 500`);
  for (const r of expiring) await notify(db, { orgId: r.org_id }, { type: "expiry", permission: "inventory.view", title: r.left < 0 ? `${r.name} has expired` : r.left === 0 ? `${r.name} expires today` : `${r.name} expires in ${r.left} ${r.left === 1 ? "day" : "days"}`, body: `${formatQty(r.quantity, r.unit)} at ${r.place}.`, link: `/app/products/${r.product_id}`, dedupeKey: `expiry:${r.id}` });
  const ending = await rows<{ org_id: string; period_end: string }>(db, sql`
    select org_id, to_char(period_end, 'YYYY-MM-DD') as period_end from subscriptions where plan <> 'free' and period_end between now() and now() + interval '3 days'`);
  for (const r of ending) await notify(db, { orgId: r.org_id }, { type: "billing", permission: "subscription.manage", title: "Your plan ends soon", body: `Renew before ${r.period_end} to keep your limits.`, link: "/app/settings/billing", dedupeKey: `renew:${r.period_end}` });
  for (const orgId of new Set([...overdue, ...expiring, ...ending].map((r) => r.org_id))) publish(orgId, "notifications");
}

/** The hourly work. Each step on its own, so one that fails doesn't stop the backup. */
export async function chores(onError: (e: unknown) => void) { for (const step of [refreshSamples, sweep, dailySummaries, tidy, nightlyBackup]) await step().catch(onError); }

export function startWorker(onError: (e: unknown) => void) {
  let stopped = false;
  const loop = async () => {
    while (!stopped) {
      const worked = await runNextJob().catch((e) => (onError(e), false));
      if (!worked) await new Promise((r) => setTimeout(r, 1500));
    }
  };
  void loop();
  const run = () => chores(onError);
  void run();
  const timer = setInterval(run, 60 * 60_000);
  return () => { stopped = true; clearInterval(timer); };
}
