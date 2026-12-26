import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { changePasswordBody, forgotBody, loginBody, profileBody, registerBody, resetBody, ROLES, tokenBody } from "@vyapar/shared";
import { db, t, type Db } from "../db/client.ts";
import { env } from "../env.ts";
import { queueMail } from "../jobs.ts";
import { checkPassword, hashPassword, hashToken, newToken } from "../lib/crypto.ts";
import { AppError, conflict, invalid, notFound, notInDemo, violated } from "../lib/errors.ts";
import { authed, open } from "../lib/http.ts";
import { dropUser } from "../realtime.ts";
import { clearCookie, startSession, userFromCookie } from "./session.ts";

export const auth = Router();
const pub = open(auth), me = authed(auth);

const limiter = (limit: number, skipSuccessfulRequests: boolean) => rateLimit({
  windowMs: 15 * 60_000, limit, skipSuccessfulRequests, standardHeaders: "draft-8", legacyHeaders: false, skip: () => env.NODE_ENV === "test" && !process.env.TEST_RATE_LIMIT,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "")}:${String(req.body?.email ?? "").toLowerCase()}`,
  handler: (_q, res) => void res.status(429).json({ error: { code: "slow_down", message: "Too many attempts. Wait 15 minutes, then try again." } }),
});
auth.use("/auth/login", limiter(10, true));
auth.use(["/auth/register", "/auth/forgot-password"], limiter(5, false));

async function sendToken(q: Db, user: { id: string; email: string; name: string }, kind: "verify" | "reset") {
  const token = newToken();
  await q.insert(t.verificationTokens).values({ tokenHash: hashToken(token), userId: user.id, kind, expiresAt: new Date(Date.now() + (kind === "verify" ? 48 : 1) * 3600_000) });
  await queueMail(q, kind === "verify"
    ? { key: `verify:${hashToken(token)}`, to: user.email, subject: "Confirm your email for VyaparFlow", body: `Namaste ${user.name},\n\nConfirm this address to invite your team and email bills. The link works for 48 hours.`, link: `${env.WEB_ORIGIN}/verify?token=${token}` }
    : { key: `reset:${hashToken(token)}`, to: user.email, subject: "Reset your VyaparFlow password", body: `Namaste ${user.name},\n\nUse this link within an hour to choose a new password. If you didn't ask for it, ignore this email.`, link: `${env.WEB_ORIGIN}/reset?token=${token}` });
}
/** Marks the token used in the same statement that checks it, so it works once even under a double click. */
async function useToken(q: Db, token: string, kind: "verify" | "reset") {
  const [r] = await q.update(t.verificationTokens).set({ usedAt: new Date() })
    .where(and(eq(t.verificationTokens.tokenHash, hashToken(token)), eq(t.verificationTokens.kind, kind), isNull(t.verificationTokens.usedAt), gt(t.verificationTokens.expiresAt, new Date()))).returning();
  if (!r) throw invalid("This link has expired or was already used. Ask for a new one.");
  return r.userId;
}

pub("post", "/auth/register", { summary: "Create an account", body: registerBody, status: 201 }, async ({ req, res, body }) => {
  const passwordHash = await hashPassword(body.password);
  const user = await db.transaction(async (tx) => {
    const [u] = await tx.insert(t.users).values({ name: body.name, email: body.email, passwordHash }).returning();
    await sendToken(tx, u!, "verify");
    return u!;
  }).catch((e) => { throw violated(e)?.includes("email") ? conflict("An account with this email already exists. Sign in instead.", "email_taken", { email: "This email already has an account" }) : e; });
  await startSession(req, res, user.id);
  return { id: user.id };
});

let decoy: string | undefined;
pub("post", "/auth/login", { summary: "Sign in", body: loginBody }, async ({ req, res, body }) => {
  const [u] = await db.select().from(t.users).where(eq(t.users.email, body.email));
  // Hash even for unknown addresses, so timing doesn't reveal who has an account.
  const ok = await checkPassword(u?.passwordHash ?? (decoy ??= await hashPassword(newToken())), body.password);
  if (!u || !ok) throw new AppError(401, "bad_login", "That email and password don't match.");
  await startSession(req, res, u.id);
  return { id: u.id };
});

pub("post", "/auth/demo", { summary: "Sign in to the sample business as a role (demo mode only)", body: z.object({ role: z.enum([...ROLES, "operator"]) }) }, async ({ req, res, body }) => {
  if (!env.demo) throw notFound();
  const [u] = body.role === "operator" ? await db.select({ id: t.users.id, orgId: sql<string | null>`null` }).from(t.users).where(and(eq(t.users.isDemo, true), eq(t.users.isPlatformAdmin, true))).orderBy(t.users.createdAt).limit(1) : await db.select({ id: t.users.id, orgId: t.memberships.orgId }).from(t.users).innerJoin(t.memberships, eq(t.memberships.userId, t.users.id)).where(and(eq(t.users.isDemo, true), eq(t.memberships.role, body.role))).orderBy(t.users.createdAt).limit(1);
  if (!u) throw notFound("The sample business");
  await startSession(req, res, u.id);
  return u;
});

pub("post", "/auth/logout", { summary: "Sign out" }, async ({ req, res }) => {
  const u = await userFromCookie(req.headers.cookie);
  if (u) await db.delete(t.sessions).where(eq(t.sessions.id, u.sessionId));
  clearCookie(res);
  return { ok: true };
});

me("get", "/auth/me", { summary: "Current user and their businesses" }, async ({ user }) => {
  const organizations = await db.select({ id: t.organizations.id, name: t.organizations.name, category: t.organizations.category, role: t.memberships.role })
    .from(t.memberships).innerJoin(t.organizations, eq(t.organizations.id, t.memberships.orgId))
    .where(and(eq(t.memberships.userId, user.id), eq(t.memberships.active, true))).orderBy(t.memberships.createdAt);
  return { user: { ...user, verified: !!user.emailVerifiedAt }, organizations, devTools: env.devTools };
});
me("patch", "/auth/me", { summary: "Update your name", body: profileBody }, async ({ user, body }) => { notInDemo(user, "The sample accounts are shared, so their names can't be changed."); await db.update(t.users).set({ name: body.name }).where(eq(t.users.id, user.id)); return { ok: true }; });

pub("post", "/auth/verify-email", { summary: "Confirm an email address", body: tokenBody }, async ({ body }) => {
  await db.transaction(async (tx) => { const id = await useToken(tx, body.token, "verify"); await tx.update(t.users).set({ emailVerifiedAt: new Date() }).where(eq(t.users.id, id)); });
  return { ok: true };
});
me("post", "/auth/resend-verification", { summary: "Send the confirmation email again" }, async ({ user }) => { if (!user.emailVerifiedAt) await sendToken(db, user, "verify"); return { ok: true }; });

pub("post", "/auth/forgot-password", { summary: "Email a reset link", body: forgotBody }, async ({ body }) => {
  const [u] = await db.select().from(t.users).where(eq(t.users.email, body.email));
  if (u && !u.isDemo) await sendToken(db, u, "reset");
  return { ok: true };
});
pub("post", "/auth/reset-password", { summary: "Set a new password from a reset link", body: resetBody }, async ({ body }) => {
  const passwordHash = await hashPassword(body.password);
  const id = await db.transaction(async (tx) => {
    const uid = await useToken(tx, body.token, "reset");
    await tx.update(t.users).set({ passwordHash, emailVerifiedAt: new Date() }).where(eq(t.users.id, uid));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, uid));
    return uid;
  });
  dropUser(id);
  return { ok: true };
});
me("post", "/auth/change-password", { summary: "Change password and sign out other devices", body: changePasswordBody }, async ({ user, body }) => {
  notInDemo(user, "The sample accounts are shared, so their password can't be changed.");
  const [u] = await db.select().from(t.users).where(eq(t.users.id, user.id));
  if (!(await checkPassword(u!.passwordHash, body.current))) throw invalid("Your current password is not right.", { current: "That password is not right" });
  await db.update(t.users).set({ passwordHash: await hashPassword(body.password) }).where(eq(t.users.id, user.id));
  await db.delete(t.sessions).where(and(eq(t.sessions.userId, user.id), ne(t.sessions.id, user.sessionId)));
  return { ok: true };
});

me("get", "/auth/sessions", { summary: "Devices signed in to your account" }, async ({ user }) => {
  const list = await db.select({ id: t.sessions.id, userAgent: t.sessions.userAgent, createdAt: t.sessions.createdAt, lastSeenAt: t.sessions.lastSeenAt }).from(t.sessions)
    // The other devices on a sample account belong to other visitors.
    .where(and(eq(t.sessions.userId, user.id), gt(t.sessions.expiresAt, new Date()), user.isDemo ? eq(t.sessions.id, user.sessionId) : undefined)).orderBy(desc(t.sessions.lastSeenAt)).limit(20);
  return list.map((s) => ({ ...s, current: s.id === user.sessionId }));
});
me("delete", "/auth/sessions/:id", { summary: "Sign out one device" }, async ({ user, params }) => { if (params.id !== user.sessionId) notInDemo(user, "That device belongs to another visitor."); await db.delete(t.sessions).where(and(eq(t.sessions.id, params.id!), eq(t.sessions.userId, user.id))); dropUser(user.id); return { ok: true }; });
