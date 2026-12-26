import { and, eq, gt } from "drizzle-orm";
import type { Request, Response } from "express";
import { parse } from "cookie";
import { db, t } from "../db/client.ts";
import { env } from "../env.ts";
import type { Ctx } from "../lib/context.ts";
import { hashToken, newToken } from "../lib/crypto.ts";
import { AppError, notFound } from "../lib/errors.ts";
import type { User } from "../lib/http.ts";

export const COOKIE = "vf_session";
const DAYS = 30;

export async function startSession(req: Request, res: Response, userId: string) {
  const token = newToken();
  await db.insert(t.sessions).values({
    tokenHash: hashToken(token), userId, userAgent: req.headers["user-agent"]?.slice(0, 300), ip: req.ip, expiresAt: new Date(Date.now() + DAYS * 864e5),
  });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: env.production, path: "/", maxAge: DAYS * 864e5 });
}
export const clearCookie = (res: Response) => res.clearCookie(COOKIE, { httpOnly: true, sameSite: "lax", secure: env.production, path: "/" });

export async function userFromCookie(header: string | undefined): Promise<User | null> {
  const token = parse(header ?? "")[COOKIE];
  if (!token) return null;
  const [r] = await db.select({ s: t.sessions, u: t.users }).from(t.sessions).innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .where(and(eq(t.sessions.tokenHash, hashToken(token)), gt(t.sessions.expiresAt, new Date())));
  // Switching the demo off also ends the demo sessions that are already open.
  if (!r || (r.u.isDemo && !env.demo)) return null;
  if (Date.now() - +r.s.lastSeenAt > 5 * 60_000) await db.update(t.sessions).set({ lastSeenAt: new Date() }).where(eq(t.sessions.id, r.s.id));
  const { id, name, email, emailVerifiedAt, isPlatformAdmin, isDemo } = r.u;
  return { id, name, email, emailVerifiedAt, isPlatformAdmin, isDemo, sessionId: r.s.id };
}

export async function requireUser(req: Request): Promise<User> {
  const user = await userFromCookie(req.headers.cookie);
  if (!user) throw new AppError(401, "signed_out", "Please sign in to continue.");
  return user;
}

/** A business you don't belong to looks exactly like one that doesn't exist. */
export async function requireMember(user: Pick<User, "id" | "name">, orgId: string): Promise<Ctx> {
  const [r] = await db.select({ org: t.organizations, role: t.memberships.role }).from(t.memberships)
    .innerJoin(t.organizations, eq(t.organizations.id, t.memberships.orgId))
    .where(and(eq(t.memberships.orgId, orgId), eq(t.memberships.userId, user.id), eq(t.memberships.active, true)));
  if (!r) throw notFound("That business");
  return { org: r.org, orgId, userId: user.id, userName: user.name, role: r.role };
}
