import { eq, sql } from "drizzle-orm";
import { GRACE_DAYS, PLANS, type Plan } from "@vyapar/shared";
import { rows, t, type Db } from "../db/client.ts";
import { today, type Ctx } from "../lib/context.ts";
import { AppError } from "../lib/errors.ts";

/** The plan in force now. A paid plan runs through its grace period, then limits fall back to Free. Data is never removed. */
export async function currentPlan(q: Db, orgId: string) {
  const [s] = await q.select().from(t.subscriptions).where(eq(t.subscriptions.orgId, orgId));
  const ended = s?.periodEnd ? Date.now() - +s.periodEnd : 0;
  const lapsed = !s || (s.plan !== "free" && ended > (s.status === "cancelling" ? 0 : GRACE_DAYS * 864e5));
  const plan: Plan = lapsed ? PLANS.free : PLANS[s.plan];
  return { ...plan, status: lapsed ? "active" : ended > 0 && s.plan !== "free" ? "past_due" : s.status, periodEnd: lapsed ? null : s.periodEnd };
}

export async function usage(q: Db, c: Ctx) {
  const [u] = await rows<{ products: number; members: number; invoicesPerMonth: number }>(q, sql`select
    (select count(*) from products where org_id = ${c.orgId} and archived_at is null) as products,
    (select count(*) from memberships where org_id = ${c.orgId} and active) + (select count(*) from invitations where org_id = ${c.orgId} and accepted_at is null and revoked_at is null and expires_at > now()) as members,
    (select count(*) from invoices where org_id = ${c.orgId} and number is not null and (finalized_at at time zone ${c.org.timezone})::date >= date_trunc('month', ${today(c)}::date)) as "invoicesPerMonth"`);
  return u!;
}

const NOUN = { products: "products", members: "team members", invoicesPerMonth: "bills a month" };
/** Call inside the transaction that adds the row. The lock on the business row makes the check hold under concurrent requests. */
export async function assertLimit(q: Db, c: Ctx, what: keyof typeof NOUN, alreadyCounted = 0, adding = 1) {
  await q.execute(sql`select 1 from organizations where id = ${c.orgId} for no key update`);
  const plan = await currentPlan(q, c.orgId);
  const limit = plan[what];
  if (limit === null) return;
  if ((await usage(q, c))[what] - alreadyCounted + adding > limit) throw new AppError(402, "plan_limit", `The ${plan.name} plan includes ${limit} ${NOUN[what]}. Move to a bigger plan to add more.`);
}
