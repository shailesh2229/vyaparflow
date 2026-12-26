import type { Role } from "@vyapar/shared";
import { type Db, t, type Tx } from "../db/client.ts";
import type { Change } from "../db/schema.ts";

export type Org = typeof t.organizations.$inferSelect;
/** Who is acting, for which business. Built only after membership has been checked. */
export type Ctx = { org: Org; orgId: string; userId: string; userName: string; role: Role; now?: Date };

export const now = (c: Ctx) => c.now ?? new Date();
/** Calendar date in the business's own time zone. */
export const localDate = (c: { org: Org }, d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: c.org.timezone }).format(d);
export const today = (c: Ctx) => localDate(c, now(c));

export async function audit(db: Db, c: Ctx, action: string, summary: string, entity?: string, entityId?: string, changes?: Change[]) {
  await db.insert(t.auditLogs).values({ orgId: c.orgId, userId: c.userId, action, summary, entity, entityId, changes: changes?.length ? changes : null, createdAt: now(c) });
}

type Watch<T> = { [K in keyof T]?: readonly [label: string, kind: Change["kind"]] };
/** What an edit really changed, for the activity log. Fields that stayed the same are left out. */
export function diff<T extends object>(before: T | undefined, after: T | undefined, watch: Watch<T>): Change[] {
  const val = (x: T | undefined, k: keyof T) => { const v = x?.[k]; return v === undefined || v === "" ? null : (v as Change["before"]); };
  return (Object.entries(watch) as [keyof T, readonly [string, Change["kind"]]][]).flatMap(([k, [field, kind]]) => { const a = val(before, k), b = val(after, k); return a === b ? [] : [{ field, kind, before: a, after: b }]; });
}

export async function notify(tx: Tx | Db, c: { orgId: string; now?: Date }, n: { type: string; permission: string; title: string; body?: string; link?: string; dedupeKey?: string }) {
  await tx.insert(t.notifications).values({ orgId: c.orgId, createdAt: c.now ?? new Date(), ...n }).onConflictDoNothing();
}
