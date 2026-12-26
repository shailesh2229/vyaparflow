import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import request from "supertest";
import type { Role } from "@vyapar/shared";
import { createApp } from "../src/app.ts";
import { db, t } from "../src/db/client.ts";

export const app = createApp();
export const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
export const key = () => randomUUID();
export const PASSWORD = "correct horse battery";

export type Client = { cookie: string; email: string; userId: string; get: Call; post: Call; patch: Call; del: Call };
type Call = (path: string, body?: unknown) => Promise<{ status: number; body: any; text: string; headers: any }>;

export function as(cookie: string, base = "/api/v1") {
  const call = (m: "get" | "post" | "patch" | "delete"): Call => async (path, body) => { const r = request(app)[m](base + path).set("Cookie", cookie); return body === undefined ? r : r.send(body as object); };
  return { get: call("get"), post: call("post"), patch: call("patch"), del: call("delete") };
}
export async function signUp(name = "Test"): Promise<Client> {
  const email = `${randomUUID()}@test.example`;
  const r = await request(app).post("/api/v1/auth/register").send({ name, email, password: PASSWORD });
  if (r.status !== 201) throw new Error(r.text);
  const cookie = r.headers["set-cookie"]![0]!.split(";")[0]!;
  await db.update(t.users).set({ emailVerifiedAt: new Date() }).where(eq(t.users.id, r.body.id));
  return { cookie, email, userId: r.body.id, ...as(cookie) };
}
export async function business(plan: "free" | "pro" | "business" = "business", extra = {}) {
  const user = await signUp("Owner");
  const r = await user.post("/organizations", { name: "Shop", category: "Dairy", ...extra });
  const orgId = r.body.id as string;
  if (plan !== "free") await db.update(t.subscriptions).set({ plan, periodEnd: new Date(Date.now() + 864e6) }).where(eq(t.subscriptions.orgId, orgId));
  const scoped = as(user.cookie, `/api/v1/organizations/${orgId}`);
  const join = async (role: Role) => { const u = await signUp(role); await db.insert(t.memberships).values({ orgId, userId: u.userId, role }); return { ...u, ...as(u.cookie, `/api/v1/organizations/${orgId}`) }; };
  return { orgId, user, ...scoped, join };
}
export type Shop = Awaited<ReturnType<typeof business>>;
export const product = async (s: Pick<Shop, "post">, o: Record<string, unknown> = {}) => { const r = await s.post("/products", { name: "Milk", sellingPrice: 6000, purchasePrice: 4000, unit: "litre", openingStock: 100, ...o }); if (r.status !== 201) throw new Error(r.text); return r.body; };
/** Exactly what the edit form sends when nothing was changed. */
export const editable = async (s: Pick<Shop, "get">, id: string) => { const { name, sku, barcode, category, unit, purchasePrice, sellingPrice, taxBps, minStock } = (await s.get(`/products/${id}`)).body; return { name, sku: sku ?? "", barcode: barcode ?? "", category: category ?? "", unit, purchasePrice, sellingPrice, taxBps, minStock }; };
export const sale = (items: { productId: string; quantity: number; unitPrice: number }[], o: Record<string, unknown> = {}) => ({ issueDate: today, items, finalize: true, idempotencyKey: key(), ...o });
export const cash = (amount: number) => ({ amount, method: "cash" });
export const stockOf = async (s: Pick<Shop, "get">, id: string) => (await s.get(`/products/${id}`)).body.stock as number;
export const customer = async (s: Pick<Shop, "post">, name = "Demo Customer") => (await s.post("/customers", { name, email: "c@example.com" })).body.id as string;
