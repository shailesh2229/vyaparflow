import { and, desc, eq } from "drizzle-orm";
import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { checkoutBody, PLANS, verifyPaymentBody } from "@vyapar/shared";
import { db, t, type Tx } from "../db/client.ts";
import { env } from "../env.ts";
import { audit, notify } from "../lib/context.ts";
import { sign, signatureMatches } from "../lib/crypto.ts";
import { AppError, conflict, notFound } from "../lib/errors.ts";
import { tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { currentPlan, usage } from "./plan.ts";
import { capture, checkoutSignatureMatches, createOrder, fetchPayment, razorpay } from "./razorpay.ts";

export const subscriptions = Router();
const org = tenant(subscriptions);
const S = t.subscriptions, SP = t.subscriptionPayments;

const event = z.object({ event: z.string(), payload: z.object({ payment: z.object({ entity: z.object({ id: z.string(), order_id: z.string(), amount: z.number() }) }) }) });

/** The practice payment page: for local work, and for the sample shops. A real business on a public server must never be able to upgrade with it. */
const practice = (user: { isDemo: boolean }) => env.devTools || user.isDemo;

type Paid = { id: string; order_id: string; amount: number };
/** Turns a confirmed payment into a plan, once. The webhook and the checkout page may both arrive here, in either order. */
async function applyPayment(tx: Tx, type: "payment.captured" | "payment.failed", pay: Paid, by?: string) {
  const [order] = await tx.select().from(SP).where(eq(SP.orderRef, pay.order_id)).for("no key update");
  // A late failure must never undo a payment that already went through.
  if (!order || order.status === "paid" || (type === "payment.captured" && pay.amount !== order.amount)) return { r: "ignored" as const };
  if (type === "payment.failed") {
    await tx.update(SP).set({ status: "failed", paymentRef: pay.id }).where(eq(SP.id, order.id));
    return { r: "applied" as const, orgId: order.orgId };
  }
  await tx.update(SP).set({ status: "paid", paymentRef: pay.id }).where(eq(SP.id, order.id));
  const [cur] = await tx.select().from(S).where(eq(S.orgId, order.orgId)).for("no key update");
  const renewing = cur?.plan === order.plan && cur.periodEnd && cur.periodEnd > new Date();
  const periodEnd = new Date(renewing ? cur.periodEnd! : new Date());
  periodEnd.setMonth(periodEnd.getMonth() + 1);
  await tx.insert(S).values({ orgId: order.orgId, plan: order.plan, status: "active", periodEnd }).onConflictDoUpdate({ target: S.orgId, set: { plan: order.plan, status: "active", periodEnd, updatedAt: new Date() } });
  // Written with the plan itself, so however many times a payment is reported the log shows it once.
  await tx.insert(t.auditLogs).values({ orgId: order.orgId, userId: by, action: "plan.changed", summary: renewing ? `Renewed the ${PLANS[order.plan].name} plan for a month` : `Moved to the ${PLANS[order.plan].name} plan` });
  await notify(tx, { orgId: order.orgId }, { type: "billing", permission: "subscription.manage", title: `You're on ${PLANS[order.plan].name}`, body: `Your plan runs until ${periodEnd.toISOString().slice(0, 10)}.`, link: "/app/settings/billing", dedupeKey: `paid:${order.id}` });
  return { r: "applied" as const, orgId: order.orgId };
}

/**
 * Applies a payment event once. Follows Razorpay's webhook shape: a signed raw body and an event id header.
 * The event id is inserted first in the same transaction, so a replay stops there and changes nothing.
 */
export async function handleBillingEvent(raw: Buffer, signature: string, eventId: string, by?: string): Promise<"applied" | "duplicate" | "ignored"> {
  if (!eventId || !signatureMatches(raw, env.webhookSecret, signature)) throw new AppError(400, "bad_signature", "The signature does not match.");
  const parsed = event.safeParse(JSON.parse(raw.toString("utf8")));
  if (!parsed.success) return "ignored";
  const { event: type, payload } = parsed.data, pay = payload.payment.entity;
  if (type !== "payment.captured" && type !== "payment.failed") return "ignored";
  const result = await db.transaction(async (tx) => {
    const [fresh] = await tx.insert(t.webhookEvents).values({ id: eventId, type, payload: parsed.data }).onConflictDoNothing().returning();
    if (!fresh) return { r: "duplicate" as const };
    return applyPayment(tx, type, pay, by);
  });
  if ("orgId" in result && result.orgId) publish(result.orgId, "org", "notifications");
  return result.r;
}

/** Mounted before the JSON parser: the signature covers the exact bytes sent. */
export const webhook = Router().post("/webhooks/billing", express.raw({ type: "*/*", limit: "200kb" }), async (req, res) => {
  const outcome = await handleBillingEvent(req.body as Buffer, String(req.headers["x-razorpay-signature"] ?? ""), String(req.headers["x-razorpay-event-id"] ?? ""));
  res.json({ outcome });
});

org("get", "/subscriptions/current", "subscription.manage", { summary: "Plan, limits and usage" }, async ({ ctx }) => ({ plan: await currentPlan(db, ctx.orgId), usage: await usage(db, ctx) }));
org("get", "/subscriptions/history", "subscription.manage", { summary: "Plan payments" }, ({ ctx }) => db.select().from(SP).where(eq(SP.orgId, ctx.orgId)).orderBy(desc(SP.createdAt)).limit(50));
org("post", "/subscriptions/checkout", "subscription.manage", { summary: "Start a plan payment", body: checkoutBody, status: 201 }, async ({ ctx, body, user }) => {
  const amount = PLANS[body.plan].price;
  if (razorpay && !user.isDemo) {
    const orderRef = await createOrder(amount, `plan-${ctx.orgId.slice(0, 8)}-${Date.now()}`);
    await db.insert(SP).values({ orgId: ctx.orgId, plan: body.plan, amount, orderRef });
    return { orderRef, amount, plan: body.plan, simulated: false, keyId: razorpay.keyId };
  }
  if (!practice(user)) throw new AppError(503, "no_gateway", "Online payment isn't connected yet.");
  const [o] = await db.insert(SP).values({ orgId: ctx.orgId, plan: body.plan, amount, orderRef: `order_${randomUUID().replaceAll("-", "").slice(0, 14)}` }).returning();
  return { orderRef: o!.orderRef, amount: o!.amount, plan: o!.plan, simulated: true };
});
/** The browser reports success, but only Razorpay's signature and Razorpay's own record of the payment are believed. */
org("post", "/subscriptions/verify", "subscription.manage", { summary: "Confirm a Razorpay test payment", body: verifyPaymentBody }, async ({ ctx, body }) => {
  if (!razorpay) throw notFound();
  const [o] = await db.select().from(SP).where(and(eq(SP.orgId, ctx.orgId), eq(SP.orderRef, body.orderRef)));
  if (!o) throw notFound("That payment");
  if (!checkoutSignatureMatches(body.orderRef, body.paymentRef, body.signature)) throw new AppError(400, "bad_signature", "This payment couldn't be confirmed.");
  const pay = await fetchPayment(body.paymentRef);
  if (pay.order_id !== o.orderRef || pay.amount !== o.amount) throw new AppError(400, "bad_payment", "This payment doesn't match the order.");
  if (pay.status === "authorized") await capture(pay.id, pay.amount);
  else if (pay.status !== "captured") throw conflict("Razorpay hasn't received this payment yet. Your plan changes as soon as it does.");
  const done = await db.transaction((tx) => applyPayment(tx, "payment.captured", pay, ctx.userId));
  if (done.r === "applied") publish(ctx.orgId, "org", "notifications");
  return { ok: true };
});
/** Stands in for the gateway: it signs an event and sends it through the same handler a real webhook uses. */
org("post", "/subscriptions/simulate", "subscription.manage", { summary: "Finish a simulated payment (no real money)", body: z.object({ orderRef: z.string().max(60), outcome: z.enum(["success", "failure"]) }) }, async ({ ctx, body, user }) => {
  if (!practice(user)) throw notFound();
  const [o] = await db.select().from(SP).where(and(eq(SP.orgId, ctx.orgId), eq(SP.orderRef, body.orderRef)));
  if (!o) throw notFound("That payment");
  if (o.status !== "created") throw conflict("This payment is already finished.");
  const raw = Buffer.from(JSON.stringify({ event: body.outcome === "success" ? "payment.captured" : "payment.failed", payload: { payment: { entity: { id: `pay_${randomUUID().slice(0, 13)}`, order_id: o.orderRef, amount: o.amount } } } }));
  await handleBillingEvent(raw, sign(raw, env.webhookSecret), `evt_${randomUUID()}`, ctx.userId);
  return { ok: true };
});
/** Says which way it should end up rather than "the other way", so a double tap can't undo itself or fill the log. */
org("post", "/subscriptions/cancel", "subscription.manage", { summary: "Stop at the end of the paid period, or keep going", body: z.object({ end: z.boolean() }) }, async ({ ctx, body }) => {
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(S).where(eq(S.orgId, ctx.orgId)).for("no key update");
    if (!s || s.plan === "free") throw conflict("You're already on the Free plan.");
    const status = body.end ? "cancelling" : "active";
    if (s.status === status) return;
    await tx.update(S).set({ status, updatedAt: new Date() }).where(eq(S.orgId, ctx.orgId));
    await audit(tx, ctx, "plan.changed", body.end ? "Set the plan to end after this period" : "Kept the paid plan");
  });
  publish(ctx.orgId, "org");
  return { ok: true };
});
