"use client";
import { ApiError } from "./api";
type Paid = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
let loading: Promise<void> | null = null;
/** Razorpay asks for its script to come from its own address. It is only fetched when someone actually pays. */
const load = () => (loading ??= new Promise<void>((ok, no) => {
  const s = Object.assign(document.createElement("script"), { src: "https://checkout.razorpay.com/v1/checkout.js", onload: () => ok(), onerror: () => { loading = null; s.remove(); no(new ApiError(0, "offline", "The payment window couldn't open. Check your connection and try again.")); } });
  document.head.append(s);
}));
/** Resolves with the signed result, or null if the window was closed without paying. */
export async function payWithRazorpay(o: { key: string; order: string; amount: number; name: string; about: string; email: string }): Promise<Paid | null> {
  await load();
  return new Promise((ok) => new (window as any).Razorpay({ key: o.key, order_id: o.order, amount: o.amount, currency: "INR", name: "VyaparFlow", description: o.about, prefill: { name: o.name, email: o.email }, theme: { color: "#7d1728" }, handler: ok, modal: { ondismiss: () => ok(null) } }).open());
}
