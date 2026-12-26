import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../env.ts";
import { AppError } from "../lib/errors.ts";

/**
 * Razorpay in test mode. Off until RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set; the simulated gateway is used until then.
 * env.ts refuses live keys, so this code can never move real money.
 */
export const razorpay = env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? { keyId: env.RAZORPAY_KEY_ID, secret: env.RAZORPAY_KEY_SECRET } : null;

async function call(path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${env.RAZORPAY_API_URL}${path}`, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(10_000), body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Basic ${Buffer.from(`${razorpay!.keyId}:${razorpay!.secret}`).toString("base64")}`, "Content-Type": "application/json" },
  }).catch(() => null);
  if (!res?.ok) throw new AppError(502, "gateway", res?.status === 401 ? "Razorpay didn't accept the keys in .env." : "Razorpay can't be reached right now. Nothing was charged.");
  return res.json();
}
export const createOrder = async (amount: number, receipt: string) => z.object({ id: z.string() }).parse(await call("/v1/orders", { amount, currency: "INR", receipt })).id;
export const fetchPayment = async (id: string) => z.object({ id: z.string(), order_id: z.string(), amount: z.number(), status: z.string() }).parse(await call(`/v1/payments/${encodeURIComponent(id)}`));
export const capture = (id: string, amount: number) => call(`/v1/payments/${encodeURIComponent(id)}/capture`, { amount, currency: "INR" });

/** Checkout hands the browser order|payment signed with our secret, so a forged "success" is refused. */
export function checkoutSignatureMatches(orderRef: string, paymentRef: string, given: string) {
  const a = Buffer.from(createHmac("sha256", razorpay!.secret).update(`${orderRef}|${paymentRef}`).digest("hex")), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
