import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

// Conventions: money is integer paise; quantities are numeric(14,3).
// Every tenant table carries org_id, and links between tenant tables use
// (org_id, id) foreign keys, so the database itself refuses a cross-business link.
const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();
const money = (name: string) => bigint(name, { mode: "number" });
const quantity = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" });
const unitCost = (name: string) => numeric(name, { precision: 18, scale: 4, mode: "number" });
const org = () => uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" });

export const users = pgTable("users", {
  id: id(), name: text("name").notNull(), email: text("email").notNull().unique(), passwordHash: text("password_hash").notNull(),
  emailVerifiedAt: ts("email_verified_at"), isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  isDemo: boolean("is_demo").notNull().default(false), createdAt: created(),
});

export const sessions = pgTable("sessions", {
  id: id(), tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  userAgent: text("user_agent"), ip: text("ip"), createdAt: created(), lastSeenAt: ts("last_seen_at").notNull().defaultNow(), expiresAt: ts("expires_at").notNull(),
}, (t) => [index().on(t.userId)]);

export const verificationTokens = pgTable("verification_tokens", {
  tokenHash: text("token_hash").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["verify", "reset"] }).notNull(), expiresAt: ts("expires_at").notNull(), usedAt: ts("used_at"),
});

export const organizations = pgTable("organizations", {
  id: id(), name: text("name").notNull(), category: text("category").notNull(), phone: text("phone"), email: text("email"), address: text("address"), gstin: text("gstin"),
  currency: text("currency").notNull().default("INR"), timezone: text("timezone").notNull().default("Asia/Kolkata"),
  taxInclusive: boolean("tax_inclusive").notNull().default(false), invoicePrefix: text("invoice_prefix").notNull().default("INV"),
  nextInvoiceNo: integer("next_invoice_no").notNull().default(1), nextPurchaseNo: integer("next_purchase_no").notNull().default(1), nextSkuNo: integer("next_sku_no").notNull().default(1),
  /** Owners can ask for one summary email a day. */
  dailyEmail: boolean("daily_email").notNull().default(false),
  createdAt: created(),
});

export const memberships = pgTable("memberships", {
  id: id(), orgId: org(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "manager", "accountant", "staff"] }).notNull(), active: boolean("active").notNull().default(true), createdAt: created(),
}, (t) => [unique().on(t.orgId, t.userId), index().on(t.userId)]);

export const invitations = pgTable("invitations", {
  id: id(), orgId: org(), email: text("email").notNull(), role: text("role", { enum: ["manager", "accountant", "staff"] }).notNull(),
  tokenHash: text("token_hash").notNull().unique(), invitedBy: uuid("invited_by").references(() => users.id), createdAt: created(),
  expiresAt: ts("expires_at").notNull(), acceptedAt: ts("accepted_at"), revokedAt: ts("revoked_at"),
}, (t) => [index().on(t.orgId)]);

export const products = pgTable("products", {
  id: id(), orgId: org(), name: text("name").notNull(), sku: text("sku").notNull(), barcode: text("barcode"), category: text("category"),
  unit: text("unit").notNull(), purchasePrice: money("purchase_price").notNull().default(0), sellingPrice: money("selling_price").notNull(),
  taxBps: integer("tax_bps").notNull().default(0), minStock: quantity("min_stock").notNull().default(0),
  stock: quantity("stock").notNull().default(0), avgCost: unitCost("avg_cost").notNull().default(0),
  /** When on, every unit belongs to a batch with an optional expiry date, and sales use the earliest expiry first. */
  trackBatches: boolean("track_batches").notNull().default(false),
  archivedAt: ts("archived_at"), createdAt: created(), updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.orgId, t.sku), unique("products_org_id_id").on(t.orgId, t.id),
  uniqueIndex("products_org_barcode").on(t.orgId, t.barcode).where(sql`${t.barcode} is not null`),
  check("stock_not_negative", sql`${t.stock} >= 0`),
]);

/** Shops, godowns and warehouses. Every business has exactly one default. */
export const locations = pgTable("locations", {
  id: id(), orgId: org(), name: text("name").notNull(), address: text("address"), isDefault: boolean("is_default").notNull().default(false),
  archivedAt: ts("archived_at"), createdAt: created(),
}, (t) => [unique("locations_org_id_id").on(t.orgId, t.id), unique("locations_org_name").on(t.orgId, t.name), uniqueIndex("locations_one_default").on(t.orgId).where(sql`${t.isDefault}`)]);

/** How the total in products.stock is split. Only written while the product row is locked, so the parts always add up to it. */
export const locationStock = pgTable("location_stock", {
  orgId: org(), locationId: uuid("location_id").notNull(), productId: uuid("product_id").notNull(), quantity: quantity("quantity").notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.locationId, t.productId] }),
  foreignKey({ columns: [t.orgId, t.locationId], foreignColumns: [locations.orgId, locations.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.orgId, t.productId], foreignColumns: [products.orgId, products.id] }).onDelete("cascade"),
  index().on(t.productId), check("location_stock_not_negative", sql`${t.quantity} >= 0`),
]);

export const batches = pgTable("batches", {
  id: id(), orgId: org(), productId: uuid("product_id").notNull(), locationId: uuid("location_id").notNull(),
  code: text("code"), expiryDate: date("expiry_date", { mode: "string" }), quantity: quantity("quantity").notNull(), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.locationId], foreignColumns: [locations.orgId, locations.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.orgId, t.productId], foreignColumns: [products.orgId, products.id] }).onDelete("cascade"),
  index().on(t.productId, t.locationId), index().on(t.orgId, t.expiryDate), check("batch_not_negative", sql`${t.quantity} >= 0`),
]);

export const stockTransfers = pgTable("stock_transfers", {
  id: id(), orgId: org(), fromId: uuid("from_id").notNull(), toId: uuid("to_id").notNull(),
  lines: jsonb("lines").$type<{ productId: string; name: string; unit: string; quantity: number }[]>().notNull(), note: text("note"),
  userId: uuid("user_id").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.fromId], foreignColumns: [locations.orgId, locations.id] }),
  foreignKey({ columns: [t.orgId, t.toId], foreignColumns: [locations.orgId, locations.id] }),
  unique().on(t.orgId, t.idempotencyKey), index().on(t.orgId, t.createdAt),
]);

/** Which batches a movement touched. Negative went out, positive came in. */
export type BatchUse = { id: string; code: string | null; expiry: string | null; quantity: number };
export const stockMovements = pgTable("stock_movements", {
  id: id(), orgId: org(), productId: uuid("product_id").notNull(),
  type: text("type", { enum: ["opening", "purchase", "sale", "return", "cancel", "adjustment", "transfer"] }).notNull(),
  quantity: quantity("quantity").notNull(), balanceAfter: quantity("balance_after").notNull(), unitCost: unitCost("unit_cost").notNull(),
  locationId: uuid("location_id").notNull(), batches: jsonb("batches").$type<BatchUse[]>(),
  reason: text("reason"), refType: text("ref_type"), refId: uuid("ref_id"), refLabel: text("ref_label"),
  userId: uuid("user_id").references(() => users.id), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.productId], foreignColumns: [products.orgId, products.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.orgId, t.locationId], foreignColumns: [locations.orgId, locations.id] }),
  index().on(t.orgId, t.createdAt), index().on(t.productId, t.createdAt), index().on(t.refId),
]);

const contact = () => ({
  id: id(), orgId: org(), name: text("name").notNull(), phone: text("phone"), email: text("email"), address: text("address"), gstin: text("gstin"),
  notes: text("notes"), tag: text("tag"), archivedAt: ts("archived_at"), createdAt: created(),
});
export const customers = pgTable("customers", contact(), (t) => [unique("customers_org_id_id").on(t.orgId, t.id), index().on(t.orgId, t.name)]);
export const suppliers = pgTable("suppliers", contact(), (t) => [unique("suppliers_org_id_id").on(t.orgId, t.id), index().on(t.orgId, t.name)]);

export const invoices = pgTable("invoices", {
  id: id(), orgId: org(), number: text("number"), status: text("status", { enum: ["draft", "finalized", "cancelled"] }).notNull().default("draft"),
  customerId: uuid("customer_id"), customerName: text("customer_name"), locationId: uuid("location_id").notNull(),
  issueDate: date("issue_date", { mode: "string" }).notNull(), dueDate: date("due_date", { mode: "string" }),
  taxInclusive: boolean("tax_inclusive").notNull().default(false),
  subtotal: money("subtotal").notNull(), discount: money("discount").notNull().default(0), tax: money("tax").notNull(), total: money("total").notNull(),
  costTotal: money("cost_total").notNull().default(0), paid: money("paid").notNull().default(0), returned: money("returned").notNull().default(0),
  notes: text("notes"), createdBy: uuid("created_by").references(() => users.id), finalizedBy: uuid("finalized_by").references(() => users.id),
  finalizedAt: ts("finalized_at"), cancelledAt: ts("cancelled_at"), cancelReason: text("cancel_reason"),
  idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  unique().on(t.orgId, t.number), unique("invoices_org_id_id").on(t.orgId, t.id), unique().on(t.orgId, t.idempotencyKey),
  foreignKey({ columns: [t.orgId, t.customerId], foreignColumns: [customers.orgId, customers.id] }),
  foreignKey({ columns: [t.orgId, t.locationId], foreignColumns: [locations.orgId, locations.id] }),
  index().on(t.orgId, t.issueDate), index().on(t.orgId, t.customerId),
]);

export const invoiceItems = pgTable("invoice_items", {
  id: id(), orgId: org(), invoiceId: uuid("invoice_id").notNull(), productId: uuid("product_id").notNull(), position: integer("position").notNull(),
  // Copied at the time of sale, so later price or name edits never rewrite history.
  name: text("name").notNull(), sku: text("sku").notNull(), unit: text("unit").notNull(), category: text("category"),
  quantity: quantity("quantity").notNull(), unitPrice: money("unit_price").notNull(), taxBps: integer("tax_bps").notNull(),
  gross: money("gross").notNull(), discount: money("discount").notNull(), tax: money("tax").notNull(), total: money("total").notNull(),
  unitCost: unitCost("unit_cost").notNull().default(0), cost: money("cost").notNull().default(0), returnedQty: quantity("returned_qty").notNull().default(0),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.invoiceId], foreignColumns: [invoices.orgId, invoices.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.orgId, t.productId], foreignColumns: [products.orgId, products.id] }),
  index().on(t.invoiceId), index().on(t.productId), check("returned_within_sold", sql`${t.returnedQty} >= 0 and ${t.returnedQty} <= ${t.quantity}`),
]);

/** Money received from customers. Refunds are negative rows, so history is only ever added to. */
export const payments = pgTable("payments", {
  id: id(), orgId: org(), invoiceId: uuid("invoice_id").notNull(), amount: money("amount").notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "bank"] }).notNull(), reference: text("reference"),
  date: date("date", { mode: "string" }).notNull(), userId: uuid("user_id").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.invoiceId], foreignColumns: [invoices.orgId, invoices.id] }).onDelete("cascade"),
  unique().on(t.orgId, t.idempotencyKey), index().on(t.invoiceId), index().on(t.orgId, t.date),
]);

export const salesReturns = pgTable("sales_returns", {
  id: id(), orgId: org(), invoiceId: uuid("invoice_id").notNull(), amount: money("amount").notNull(), tax: money("tax").notNull(), cost: money("cost").notNull(),
  restocked: boolean("restocked").notNull(), reason: text("reason"), date: date("date", { mode: "string" }).notNull(),
  userId: uuid("user_id").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.invoiceId], foreignColumns: [invoices.orgId, invoices.id] }).onDelete("cascade"),
  unique().on(t.orgId, t.idempotencyKey), index().on(t.orgId, t.date),
]);
export const salesReturnItems = pgTable("sales_return_items", {
  id: id(), orgId: org(), returnId: uuid("return_id").notNull().references(() => salesReturns.id, { onDelete: "cascade" }),
  invoiceItemId: uuid("invoice_item_id").notNull().references(() => invoiceItems.id, { onDelete: "cascade" }), productId: uuid("product_id").notNull(),
  quantity: quantity("quantity").notNull(), amount: money("amount").notNull(), tax: money("tax").notNull(), cost: money("cost").notNull(),
}, (t) => [index().on(t.returnId)]);

export const purchases = pgTable("purchases", {
  id: id(), orgId: org(), number: text("number").notNull(), supplierId: uuid("supplier_id").notNull(), locationId: uuid("location_id").notNull(),
  status: text("status", { enum: ["ordered", "partial", "received", "cancelled"] }).notNull().default("ordered"),
  orderDate: date("order_date", { mode: "string" }).notNull(), expectedDate: date("expected_date", { mode: "string" }), supplierInvoiceNo: text("supplier_invoice_no"), notes: text("notes"),
  total: money("total").notNull(), received: money("received").notNull().default(0), paid: money("paid").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  unique().on(t.orgId, t.number), unique("purchases_org_id_id").on(t.orgId, t.id), unique().on(t.orgId, t.idempotencyKey),
  foreignKey({ columns: [t.orgId, t.supplierId], foreignColumns: [suppliers.orgId, suppliers.id] }),
  foreignKey({ columns: [t.orgId, t.locationId], foreignColumns: [locations.orgId, locations.id] }), index().on(t.orgId, t.orderDate),
]);
export const purchaseItems = pgTable("purchase_items", {
  id: id(), orgId: org(), purchaseId: uuid("purchase_id").notNull(), productId: uuid("product_id").notNull(), position: integer("position").notNull(),
  name: text("name").notNull(), sku: text("sku").notNull(), unit: text("unit").notNull(),
  quantity: quantity("quantity").notNull(), receivedQty: quantity("received_qty").notNull().default(0), unitCost: money("unit_cost").notNull(), total: money("total").notNull(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.purchaseId], foreignColumns: [purchases.orgId, purchases.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.orgId, t.productId], foreignColumns: [products.orgId, products.id] }),
  index().on(t.purchaseId), check("received_within_ordered", sql`${t.receivedQty} <= ${t.quantity}`),
]);
export const purchaseReceipts = pgTable("purchase_receipts", {
  id: id(), orgId: org(), purchaseId: uuid("purchase_id").notNull(), value: money("value").notNull(),
  lines: jsonb("lines").$type<{ name: string; unit: string; quantity: number }[]>().notNull(), note: text("note"),
  date: date("date", { mode: "string" }).notNull(), userId: uuid("user_id").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.purchaseId], foreignColumns: [purchases.orgId, purchases.id] }).onDelete("cascade"),
  unique().on(t.orgId, t.idempotencyKey), index().on(t.orgId, t.date),
]);
export const supplierPayments = pgTable("supplier_payments", {
  id: id(), orgId: org(), purchaseId: uuid("purchase_id").notNull(), amount: money("amount").notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "bank"] }).notNull(), reference: text("reference"),
  date: date("date", { mode: "string" }).notNull(), userId: uuid("user_id").references(() => users.id), idempotencyKey: text("idempotency_key"), createdAt: created(),
}, (t) => [
  foreignKey({ columns: [t.orgId, t.purchaseId], foreignColumns: [purchases.orgId, purchases.id] }).onDelete("cascade"),
  unique().on(t.orgId, t.idempotencyKey), index().on(t.purchaseId),
]);

export const expenses = pgTable("expenses", {
  id: id(), orgId: org(), category: text("category").notNull(), amount: money("amount").notNull(), date: date("date", { mode: "string" }).notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "bank"] }).notNull(), description: text("description"),
  userId: uuid("user_id").references(() => users.id), createdAt: created(),
}, (t) => [index().on(t.orgId, t.date)]);

export const notifications = pgTable("notifications", {
  id: id(), orgId: org(), type: text("type").notNull(), permission: text("permission").notNull(), title: text("title").notNull(), body: text("body"), link: text("link"),
  dedupeKey: text("dedupe_key"), createdAt: created(),
}, (t) => [unique().on(t.orgId, t.dedupeKey), index().on(t.orgId, t.createdAt)]);
export const notificationReads = pgTable("notification_reads", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  notificationId: uuid("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.notificationId] })]);

export const subscriptions = pgTable("subscriptions", {
  orgId: uuid("org_id").primaryKey().references(() => organizations.id, { onDelete: "cascade" }),
  plan: text("plan", { enum: ["free", "pro", "business"] }).notNull().default("free"),
  status: text("status", { enum: ["active", "past_due", "cancelling"] }).notNull().default("active"), periodEnd: ts("period_end"), updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const subscriptionPayments = pgTable("subscription_payments", {
  id: id(), orgId: org(), plan: text("plan", { enum: ["pro", "business"] }).notNull(), amount: money("amount").notNull(),
  status: text("status", { enum: ["created", "paid", "failed"] }).notNull().default("created"), orderRef: text("order_ref").notNull().unique(), paymentRef: text("payment_ref"), createdAt: created(),
}, (t) => [index().on(t.orgId)]);
export const webhookEvents = pgTable("webhook_events", { id: text("id").primaryKey(), type: text("type").notNull(), payload: jsonb("payload").notNull(), createdAt: created() });

export type Change = { field: string; kind: "text" | "money" | "number" | "percent" | "date" | "flag"; before: string | number | boolean | null; after: string | number | boolean | null };
/** Append-only: a database trigger refuses edits and deletes. */
export const auditLogs = pgTable("audit_logs", {
  id: id(), orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }), userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(), summary: text("summary").notNull(), entity: text("entity"), entityId: uuid("entity_id"), changes: jsonb("changes").$type<Change[]>(), createdAt: created(),
}, (t) => [index().on(t.orgId, t.createdAt)]);

export const jobs = pgTable("jobs", {
  id: id(), type: text("type").notNull(), payload: jsonb("payload").$type<Record<string, unknown>>().notNull(), uniqueKey: text("unique_key").unique(),
  status: text("status", { enum: ["queued", "done", "failed"] }).notNull().default("queued"), attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"), runAt: ts("run_at").notNull().defaultNow(), createdAt: created(),
}, (t) => [index().on(t.status, t.runAt)]);
export const emails = pgTable("emails", {
  id: id(), uniqueKey: text("unique_key").notNull().unique(), to: text("to").notNull(), subject: text("subject").notNull(), body: text("body").notNull(), link: text("link"),
  sentAt: ts("sent_at"), createdAt: created(),
});
