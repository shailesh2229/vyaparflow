import { z } from "zod";
import { PLAN_IDS, ROLES } from "./access.ts";

export const UNITS = ["pcs", "kg", "g", "ton", "litre", "ml", "pack", "box", "strip", "metre", "sheet", "dozen"] as const;
export const PAYMENT_METHODS = ["cash", "upi", "card", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer" };
export const EXPENSE_CATEGORIES = ["Rent", "Electricity", "Salaries", "Transport", "Maintenance", "Packaging", "Marketing", "Other"] as const;
export const BUSINESS_CATEGORIES = ["Dairy", "Grocery", "Steel & hardware", "Mobile & electronics", "Clothing", "Wholesale", "Small manufacturing", "Other"] as const;
export const ADJUST_REASONS = { count: "Stock count", damage: "Damaged", expired: "Expired", found: "Found stock", own_use: "Own use" } as const;

const key = z.string().min(8).max(80);
const text = (max: number, label = "This") => z.string().trim().max(max, `${label} is too long`);
const required = (max: number, msg: string) => z.string().trim().min(1, msg).max(max, "That is too long");
const optional = (max: number) => text(max).optional().or(z.literal("")).transform((v) => v || null);
/** ₹100 crore in paise: a typo guard, and far inside safe-integer range. */
const MAX = 100_000_000_000;
const paise = z.number({ error: "Enter an amount" }).int("Enter a valid amount").min(0, "Amount can't be negative").max(MAX, "That amount is too large");
const positivePaise = paise.min(1, "Enter an amount above zero");
const qty = z.number({ error: "Enter a quantity" }).positive("Quantity must be above zero").max(10_000_000, "That quantity is too large").refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6, "Use at most 3 decimals");
const level = z.number({ error: "Enter a quantity" }).min(0, "Can't be negative").max(10_000_000).transform((n) => Math.round(n * 1000) / 1000);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date").refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().startsWith(s); }, "Pick a valid date");
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
const optionalEmail = z.union([z.literal(""), email]).optional().transform((v) => v || null);
const password = z.string().min(8, "Use at least 8 characters").max(200, "That is too long");
const gstin = z.string().trim().toUpperCase().regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "A GSTIN has 15 characters, like 24ABCDE1234F1Z5").optional().transform((v) => v || null);

export const registerBody = z.object({ name: required(80, "Enter your name"), email, password });
export const loginBody = z.object({ email, password: z.string().min(1, "Enter your password").max(200) });
export const forgotBody = z.object({ email });
export const resetBody = z.object({ token: z.string().min(10).max(200), password });
export const tokenBody = z.object({ token: z.string().min(10).max(200) });
export const changePasswordBody = z.object({ current: z.string().min(1, "Enter your current password").max(200), password });
export const profileBody = z.object({ name: required(80, "Enter your name") });

export const orgBody = z.object({
  name: required(120, "Enter your business name"),
  category: required(60, "Choose a category"),
  phone: optional(20), email: optionalEmail, address: optional(300), gstin,
  invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,8}$/, "Use up to 8 letters, numbers or dashes").default("INV"),
  taxInclusive: z.boolean().default(false),
  dailyEmail: z.boolean().optional(),
});
export const locationBody = z.object({ name: required(60, "Name this place"), address: optional(300) });
export const inviteBody = z.object({ email, role: z.enum(ROLES).exclude(["owner"]) });
export const memberBody = z.object({ role: z.enum(ROLES).optional(), active: z.boolean().optional() });

export const productBody = z.object({
  name: required(120, "Enter a product name"),
  sku: z.string().trim().toUpperCase().max(40).optional().transform((v) => v || null),
  barcode: optional(40), category: optional(60),
  unit: z.enum(UNITS).default("pcs"),
  purchasePrice: paise.default(0), sellingPrice: paise,
  taxBps: z.number().int().min(0).max(5000, "Tax can't be above 50%").default(0),
  minStock: level.default(0),
  trackBatches: z.boolean().optional(),
});
const locationId = z.uuid().nullable().optional();
const batch = { batchCode: z.string().trim().max(40, "That is too long").nullish(), expiryDate: isoDate.nullable().optional() };
export const createProductBody = productBody.extend({ openingStock: level.default(0), locationId, ...batch });
export const bulkProductBody = z.object({
  ids: z.array(z.uuid()).min(1).max(200),
  action: z.enum(["archive", "restore", "category", "price"]),
  category: optional(60),
  percent: z.number().min(-90).max(500).optional(),
});
export const adjustBody = z.object({
  productId: z.uuid("Choose a product"),
  mode: z.enum(["add", "remove", "set"]),
  quantity: level,
  reason: z.enum(Object.keys(ADJUST_REASONS) as [keyof typeof ADJUST_REASONS]),
  note: optional(200),
  locationId, batchId: z.uuid().nullable().optional(), ...batch,
});
export const transferBody = z.object({
  fromId: z.uuid("Choose where it leaves from"), toId: z.uuid("Choose where it goes"), note: optional(200), idempotencyKey: key,
  items: z.array(z.object({ productId: z.uuid(), quantity: qty })).min(1, "Add at least one item").max(200),
}).refine((v) => v.fromId !== v.toId, { path: ["toId"], message: "Choose a different place" })
  .refine((v) => new Set(v.items.map((i) => i.productId)).size === v.items.length, { path: ["items"], message: "The same product is listed twice" });

export const contactBody = z.object({
  name: required(120, "Enter a name"),
  phone: optional(20), email: optionalEmail, address: optional(300), gstin, notes: optional(1000),
  tag: optional(30),
});

const payment = z.object({ amount: positivePaise, method: z.enum(PAYMENT_METHODS), reference: optional(80) });
export const paymentBody = payment.extend({ idempotencyKey: key });
export const invoiceBody = z.object({
  customerId: z.uuid().nullable().default(null), locationId,
  issueDate: isoDate, dueDate: isoDate.nullable().default(null),
  discount: paise.default(0), notes: optional(500),
  items: z.array(z.object({ productId: z.uuid(), quantity: qty, unitPrice: paise })).min(1, "Add at least one item").max(200),
}).refine((v) => new Set(v.items.map((i) => i.productId)).size === v.items.length, { path: ["items"], message: "The same product is listed twice" })
  .refine((v) => !v.dueDate || v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due date is before the bill date" });
export const createInvoiceBody = z.intersection(invoiceBody, z.object({ finalize: z.boolean().default(false), payment: payment.nullable().default(null), idempotencyKey: key }));
export const finalizeBody = z.object({ payment: payment.nullable().default(null) }).default({ payment: null });
export const cancelBody = z.object({ reason: required(200, "Say why this sale is being cancelled") });
export const returnBody = z.object({
  items: z.array(z.object({ itemId: z.uuid(), quantity: qty })).min(1, "Choose what is coming back").max(200),
  restock: z.boolean().default(true), reason: optional(200), refundMethod: z.enum(PAYMENT_METHODS).default("cash"), idempotencyKey: key,
});

export const purchaseBody = z.object({
  supplierId: z.uuid("Choose a supplier"), locationId,
  orderDate: isoDate, expectedDate: isoDate.nullable().default(null),
  supplierInvoiceNo: optional(60), notes: optional(500),
  items: z.array(z.object({ productId: z.uuid(), quantity: qty, unitCost: paise })).min(1, "Add at least one item").max(200),
  receiveNow: z.boolean().default(false), idempotencyKey: key,
}).refine((v) => new Set(v.items.map((i) => i.productId)).size === v.items.length, { path: ["items"], message: "The same product is listed twice" });
export const receiveBody = z.object({ items: z.array(z.object({ itemId: z.uuid(), quantity: qty, ...batch })).min(1, "Enter what arrived").max(200), locationId, note: optional(200), idempotencyKey: key });

export const expenseBody = z.object({
  category: required(40, "Choose a category"), amount: positivePaise, date: isoDate,
  method: z.enum(PAYMENT_METHODS), description: optional(200),
});
export const checkoutBody = z.object({ plan: z.enum(PLAN_IDS).exclude(["free"]) });
export const verifyPaymentBody = z.object({ orderRef: z.string().min(1).max(60), paymentRef: z.string().min(1).max(60), signature: z.string().min(1).max(200) });

export const listQuery = z.object({
  q: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().max(30).default(""), dir: z.enum(["asc", "desc"]).default("asc"),
  filter: z.string().max(60).default(""), location: z.uuid().optional().or(z.literal("").transform(() => undefined)), category: z.string().max(60).default(""),
  ids: z.string().max(4000).optional().transform((v) => (v ? v.split(",").filter((x) => z.uuid().safeParse(x).success).slice(0, 100) : undefined)),
  from: isoDate.optional(), to: isoDate.optional(),
});
