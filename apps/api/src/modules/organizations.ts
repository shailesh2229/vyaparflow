import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import { inviteBody, memberBody, orgBody, tokenBody } from "@vyapar/shared";
import { db, rows, t } from "../db/client.ts";
import { env } from "../env.ts";
import { queueMail } from "../jobs.ts";
import { audit, diff, type Ctx } from "../lib/context.ts";
import { hashToken, newToken } from "../lib/crypto.ts";
import { AppError, conflict, forbidden, invalid, notFound, notInDemo } from "../lib/errors.ts";
import { authed, open, tenant } from "../lib/http.ts";
import { dropMember, publish } from "../realtime.ts";
import { assertLimit, currentPlan } from "./plan.ts";

export const organizations = Router();
const me = authed(organizations), org = tenant(organizations), pub = open(organizations);

me("post", "/organizations", { summary: "Create a business; you become its owner", body: orgBody, status: 201 }, async ({ user, body }) => {
  notInDemo(user, "Sample accounts can't open a business. Create your own free account to start one.");
  return db.transaction(async (tx) => {
    const [o] = await tx.insert(t.organizations).values(body).returning();
    await tx.insert(t.memberships).values({ orgId: o!.id, userId: user.id, role: "owner" });
    await tx.insert(t.subscriptions).values({ orgId: o!.id });
    await tx.insert(t.locations).values({ orgId: o!.id, name: "Main shop", isDefault: true });
    await audit(tx, { org: o!, orgId: o!.id, userId: user.id, userName: user.name, role: "owner" }, "business.created", `Created ${o!.name}`);
    return { id: o!.id };
  });
});
me("get", "/organizations", { summary: "Businesses you belong to" }, ({ user }) =>
  db.select({ id: t.organizations.id, name: t.organizations.name, role: t.memberships.role }).from(t.memberships).innerJoin(t.organizations, eq(t.organizations.id, t.memberships.orgId)).where(and(eq(t.memberships.userId, user.id), eq(t.memberships.active, true))));

org("get", "", "dashboard.view", { summary: "Business profile, your role and plan" }, async ({ ctx }) => ({ ...ctx.org, role: ctx.role, plan: await currentPlan(db, ctx.orgId) }));
org("patch", "", "settings.manage", { summary: "Update the business profile", body: orgBody }, async ({ ctx, body }) => {
  const [o] = await db.update(t.organizations).set(body).where(eq(t.organizations.id, ctx.orgId)).returning();
  await audit(db, ctx, "settings.updated", "Updated business settings", undefined, undefined, diff(ctx.org, o, { name: ["Name", "text"], category: ["Category", "text"], phone: ["Phone", "text"], email: ["Email", "text"], address: ["Address", "text"], gstin: ["GSTIN", "text"], invoicePrefix: ["Bill prefix", "text"], taxInclusive: ["Prices include tax", "flag"], dailyEmail: ["Daily summary email", "flag"] }));
  publish(ctx.orgId, "org");
  return { ok: true };
});

org("get", "/members", "team.manage", { summary: "Team members and open invitations" }, async ({ ctx }) => {
  const members = await rows(db, sql`
    select m.id, m.user_id as "userId", u.name, u.email, m.role, m.active,
      to_char((select max(last_seen_at) from sessions s where s.user_id = u.id) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "lastSeenAt",
      (select coalesce(sum(i.total - i.returned), 0) from invoices i where i.org_id = m.org_id and i.finalized_by = u.id and i.status = 'finalized' and i.issue_date > current_date - 30)::int8 as "sales30"
    from memberships m join users u on u.id = m.user_id where m.org_id = ${ctx.orgId} order by m.created_at`);
  const invitations = await db.select({ id: t.invitations.id, email: t.invitations.email, role: t.invitations.role, createdAt: t.invitations.createdAt, expiresAt: t.invitations.expiresAt }).from(t.invitations)
    .where(and(eq(t.invitations.orgId, ctx.orgId), isNull(t.invitations.acceptedAt), isNull(t.invitations.revokedAt), gt(t.invitations.expiresAt, new Date()))).orderBy(desc(t.invitations.createdAt));
  return { members, invitations };
});

org("post", "/invitations", "team.manage", { summary: "Invite someone by email", body: inviteBody, status: 201 }, async ({ ctx, user, body }) => {
  notInDemo(user, "This is a shared sample shop, so it can't send invitations. Create your own free account to invite your team.");
  if (!user.emailVerifiedAt) throw new AppError(403, "verify_email", "Confirm your own email address first, then you can invite people.");
  const token = newToken();
  await db.transaction(async (tx) => {
    await assertLimit(tx, ctx, "members");
    const [existing] = await tx.select().from(t.memberships).innerJoin(t.users, eq(t.users.id, t.memberships.userId)).where(and(eq(t.memberships.orgId, ctx.orgId), eq(t.users.email, body.email)));
    if (existing) throw conflict("This person is already on your team.", "member", { email: "Already on your team" });
    await tx.update(t.invitations).set({ revokedAt: new Date() }).where(and(eq(t.invitations.orgId, ctx.orgId), eq(t.invitations.email, body.email), isNull(t.invitations.acceptedAt), isNull(t.invitations.revokedAt)));
    const [i] = await tx.insert(t.invitations).values({ orgId: ctx.orgId, email: body.email, role: body.role, tokenHash: hashToken(token), invitedBy: ctx.userId, expiresAt: new Date(Date.now() + 7 * 864e5) }).returning();
    await queueMail(tx, { key: `invite:${i!.id}`, to: body.email, subject: `${ctx.userName} invited you to ${ctx.org.name}`, body: `${ctx.userName} added you as ${body.role} at ${ctx.org.name} on VyaparFlow. The link works for 7 days.`, link: `${env.WEB_ORIGIN}/invite?token=${token}` });
    await audit(tx, ctx, "team.invited", `Invited ${body.email} as ${body.role}`);
  });
  publish(ctx.orgId, "team");
  return { ok: true };
});
org("delete", "/invitations/:id", "team.manage", { summary: "Withdraw an invitation" }, async ({ ctx, params }) => {
  await db.update(t.invitations).set({ revokedAt: new Date() }).where(and(eq(t.invitations.orgId, ctx.orgId), eq(t.invitations.id, params.id!)));
  publish(ctx.orgId, "team");
  return { ok: true };
});

org("patch", "/members/:id", "team.manage", { summary: "Change a member's role or access", body: memberBody }, async ({ ctx, user, params, body }) => {
  notInDemo(user, "This is a shared sample shop, so its team stays as it is for the next visitor.");
  const m = await db.transaction(async (tx) => {
    // Locking every membership keeps two owners from demoting each other at the same moment.
    const all = await tx.select().from(t.memberships).where(eq(t.memberships.orgId, ctx.orgId)).for("no key update");
    const m = all.find((x) => x.id === params.id);
    if (!m) throw notFound("That team member");
    if (m.userId === ctx.userId) throw forbidden("You can't change your own access. Ask another owner.");
    const next = { role: body.role ?? m.role, active: body.active ?? m.active };
    if (!all.some((x) => (x.id === m.id ? next.active && next.role === "owner" : x.active && x.role === "owner"))) throw invalid("A business needs at least one active owner.");
    if (next.active && !m.active) await assertLimit(tx, ctx, "members");
    await tx.update(t.memberships).set(next).where(eq(t.memberships.id, m.id));
    const [u] = await tx.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, m.userId));
    await audit(tx, ctx, "team.updated", next.active !== m.active ? `${next.active ? "Restored" : "Removed"} access for ${u!.name}` : `Made ${u!.name} ${next.role}`, undefined, undefined, diff({ role: m.role as string, active: m.active }, next, { role: ["Role", "text"], active: ["Can sign in here", "flag"] }));
    return m;
  });
  dropMember(ctx.orgId, m.userId);
  publish(ctx.orgId, "team");
  return { ok: true };
});

pub("post", "/invitations/preview", { summary: "Read an invitation before accepting", body: tokenBody }, async ({ body }) => {
  const [r] = await db.select({ email: t.invitations.email, role: t.invitations.role, business: t.organizations.name }).from(t.invitations).innerJoin(t.organizations, eq(t.organizations.id, t.invitations.orgId))
    .where(and(eq(t.invitations.tokenHash, hashToken(body.token)), isNull(t.invitations.acceptedAt), isNull(t.invitations.revokedAt), gt(t.invitations.expiresAt, new Date())));
  if (!r) throw invalid("This invitation has expired or was withdrawn. Ask for a new one.");
  return r;
});
me("post", "/invitations/accept", { summary: "Join a business", body: tokenBody }, async ({ user, body }) => {
  notInDemo(user, "You're signed in to a sample account. Sign out, then open the invitation again.");
  const orgId = await db.transaction(async (tx) => {
    const [i] = await tx.select().from(t.invitations).where(eq(t.invitations.tokenHash, hashToken(body.token))).for("no key update");
    if (!i || i.acceptedAt || i.revokedAt || i.expiresAt < new Date()) throw invalid("This invitation has expired or was withdrawn. Ask for a new one.");
    if (i.email !== user.email) throw forbidden(`This invitation is for ${i.email}. Sign in with that address to accept it.`);
    const [o] = await tx.select().from(t.organizations).where(eq(t.organizations.id, i.orgId));
    const ctx: Ctx = { org: o!, orgId: o!.id, userId: user.id, userName: user.name, role: i.role };
    await assertLimit(tx, ctx, "members", 1);
    await tx.insert(t.memberships).values({ orgId: i.orgId, userId: user.id, role: i.role }).onConflictDoUpdate({ target: [t.memberships.orgId, t.memberships.userId], set: { role: i.role, active: true } });
    await tx.update(t.invitations).set({ acceptedAt: new Date() }).where(eq(t.invitations.id, i.id));
    // The link only ever went to this inbox, so opening it proves the address.
    await tx.update(t.users).set({ emailVerifiedAt: user.emailVerifiedAt ?? new Date() }).where(eq(t.users.id, user.id));
    await audit(tx, ctx, "team.joined", `${user.name} joined as ${i.role}`);
    return i.orgId;
  });
  publish(orgId, "team");
  return { orgId };
});

org("get", "/activity", "audit.view", { summary: "Who did what, newest first" }, ({ ctx }) =>
  db.select({ id: t.auditLogs.id, action: t.auditLogs.action, summary: t.auditLogs.summary, entity: t.auditLogs.entity, entityId: t.auditLogs.entityId, changes: t.auditLogs.changes, createdAt: t.auditLogs.createdAt, user: t.users.name })
    .from(t.auditLogs).leftJoin(t.users, eq(t.users.id, t.auditLogs.userId)).where(eq(t.auditLogs.orgId, ctx.orgId)).orderBy(desc(t.auditLogs.createdAt)).limit(100));
