import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { env } from "../env.ts";
import { dropUser } from "../realtime.ts";
import { db, pool, rows, t } from "./client.ts";
import { DAIRY, openSamples } from "./seed.ts";

const LOCK = 727_001, HOUR = 36e5;
/** Shops where everyone is a sample account. One real member is enough to leave a shop alone. */
const sampleShops = () => rows<{ id: string }>(db, sql`select m.org_id as id from memberships m join users u on u.id = m.user_id group by m.org_id having bool_and(u.is_demo)`);

/**
 * Replaces the sample shops with fresh ones. The new ones are built first, and visitors keep using the old ones until they are ready,
 * because the demo sign-in picks the oldest sample account. If this stops half way, the next run clears up after it.
 */
export async function replaceSamples() {
  const old = (await sampleShops()).map((s) => s.id), people = (await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.isDemo, true))).map((u) => u.id);
  if (people.length) await db.update(t.users).set({ email: sql`'retired-' || ${t.users.id} || '@demo.vyaparflow.test'` }).where(and(eq(t.users.isDemo, true), inArray(t.users.id, people)));
  await openSamples();
  await db.transaction(async (tx) => {
    if (old.length) await tx.delete(t.organizations).where(inArray(t.organizations.id, old));
    if (people.length) await tx.delete(t.users).where(and(eq(t.users.isDemo, true), inArray(t.users.id, people)));
  });
  for (const id of people) dropUser(id);
}

/** Once a night, in the quiet hours, and not under a visitor's hands. After three days it stops waiting for a quiet moment.
 * A main shop with another name than ours was renamed in the code or by a visitor, so it is replaced as soon as nobody is using it. */
export async function samplesDue(now = new Date()) {
  const [s] = await rows<{ age: number | null }>(db, sql`select extract(epoch from ${now.toISOString()}::timestamptz - min(created_at)) / 3600 as age from users where is_demo`);
  if (s!.age === null) return true;
  if (s!.age > 72) return true;
  const ours = await db.select({ id: t.organizations.id }).from(t.organizations).where(and(inArray(t.organizations.id, (await sampleShops()).map((x) => x.id)), eq(t.organizations.name, DAIRY.name))).limit(1);
  if (ours.length && s!.age < 20) return false;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  if (ours.length && (hour < 3 || hour > 5) && s!.age < 44) return false;
  const busy = await db.select({ id: t.sessions.id }).from(t.sessions).innerJoin(t.users, eq(t.users.id, t.sessions.userId)).where(and(eq(t.users.isDemo, true), gt(t.sessions.lastSeenAt, new Date(+now - HOUR / 3)))).limit(1);
  return !busy.length;
}

/** Runs with the hourly sweep. The lock keeps two servers from doing it at once. */
export async function refreshSamples(now = new Date()) {
  if (!env.demoReset) return false;
  const c = await pool.connect();
  try {
    if (!(await c.query("select pg_try_advisory_lock($1) as ok", [LOCK])).rows[0].ok) return false;
    try { if (!(await samplesDue(now))) return false; await replaceSamples(); return true; } finally { await c.query("select pg_advisory_unlock($1)", [LOCK]); }
  } finally { c.release(); }
}
