import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import type { z } from "zod";
import { calcInvoice, can, cancelBody, createInvoiceBody, finalizeBody, formatMoney, invoiceBody, listQuery, paymentBody, proportion, returnBody, roundQty, type PaymentMethod } from "@vyapar/shared";
import { db, rows, t, type Tx } from "../db/client.ts";
import { queueMail } from "../jobs.ts";
import { audit, localDate, notify, now, today, type Ctx } from "../lib/context.ts";
import { AppError, conflict, invalid, notFound, notInDemo, violated } from "../lib/errors.ts";
import { sendCsv, tenant } from "../lib/http.ts";
import { publish } from "../realtime.ts";
import { invoicePdf } from "./pdf.ts";
import { assertLimit } from "./plan.ts";
import { like } from "./products.ts";
import { lockProducts, moveStock, pickLocation } from "./stock.ts";

export const invoices = Router();
const org = tenant(invoices);
const I = t.invoices, L = t.invoiceItems;
export type Invoice = typeof I.$inferSelect;
type Pay = { amount: number; method: PaymentMethod; reference?: string | null };

export const due = (i: Pick<Invoice, "status" | "total" | "returned" | "paid">) => (i.status === "finalized" ? i.total - i.returned - i.paid : 0);

async function lockInvoice(tx: Tx, c: Ctx, id: string) {
  const [i] = await tx.select().from(I).where(and(eq(I.orgId, c.orgId), eq(I.id, id))).for("no key update");
  if (!i) throw notFound("That bill");
  return i;
}

/** Prices the lines and writes them. Used for new drafts and for edits to existing ones. */
async function saveDraft(tx: Tx, c: Ctx, body: z.output<typeof invoiceBody>, existing?: Invoice, idempotencyKey?: string) {
  if (body.issueDate > today(c)) throw invalid("The bill date can't be in the future.", { issueDate: "In the future" });
  let customerName: string | null = null;
  if (body.customerId) {
    const [cust] = await tx.select().from(t.customers).where(and(eq(t.customers.orgId, c.orgId), eq(t.customers.id, body.customerId)));
    if (!cust) throw notFound("That customer");
    customerName = cust.name;
  }
  const found = await tx.select().from(t.products).where(and(eq(t.products.orgId, c.orgId), sql`${t.products.id} in ${body.items.map((i) => i.productId)}`));
  const byId = new Map(found.map((p) => [p.id, p]));
  for (const i of body.items) {
    const p = byId.get(i.productId);
    if (!p) throw notFound("A product on this bill");
    if (p.archivedAt) throw invalid(`${p.name} is archived. Restore it or remove it from the bill.`, { [p.id]: "Archived" });
  }
  const place = await pickLocation(tx, c.orgId, body.locationId ?? existing?.locationId);
  const taxInclusive = existing?.taxInclusive ?? c.org.taxInclusive;
  const calc = calcInvoice(body.items.map((i) => ({ ...i, taxBps: byId.get(i.productId)!.taxBps })), body.discount, taxInclusive);
  if (body.discount > calc.subtotal) throw invalid("The discount is bigger than the bill.", { discount: "Bigger than the bill" });
  const data = { customerId: body.customerId, customerName, locationId: place.id, issueDate: body.issueDate, dueDate: body.dueDate, notes: body.notes, taxInclusive, subtotal: calc.subtotal, discount: calc.discount, tax: calc.tax, total: calc.total };
  const [inv] = existing
    ? await tx.update(I).set(data).where(eq(I.id, existing.id)).returning()
    : await tx.insert(I).values({ ...data, orgId: c.orgId, createdBy: c.userId, createdAt: now(c), idempotencyKey }).returning();
  if (existing) await tx.delete(L).where(eq(L.invoiceId, existing.id));
  await tx.insert(L).values(body.items.map((i, n) => {
    const p = byId.get(i.productId)!, x = calc.lines[n]!;
    return { orgId: c.orgId, invoiceId: inv!.id, productId: p.id, position: n, name: p.name, sku: p.sku, unit: p.unit, category: p.category, quantity: i.quantity, unitPrice: i.unitPrice, taxBps: p.taxBps, ...x };
  }));
  return inv!;
}

async function addPayment(tx: Tx, c: Ctx, inv: Invoice, pay: Pay, idempotencyKey?: string) {
  await tx.insert(t.payments).values({ orgId: c.orgId, invoiceId: inv.id, amount: pay.amount, method: pay.method, reference: pay.reference, date: today(c), userId: c.userId, idempotencyKey, createdAt: now(c) });
  const [u] = await tx.update(I).set({ paid: sql`${I.paid} + ${pay.amount}` }).where(eq(I.id, inv.id)).returning();
  return u!;
}

/** Stock, number, cost and first payment commit together or not at all. */
async function finalize(tx: Tx, c: Ctx, inv: Invoice, pay: Pay | null) {
  if (inv.status !== "draft") throw conflict(inv.status === "finalized" ? "This bill is already finalized." : "This bill was cancelled.");
  await assertLimit(tx, c, "invoicesPerMonth");
  const items = await tx.select().from(L).where(eq(L.invoiceId, inv.id)).orderBy(L.position);
  const products = await lockProducts(tx, c.orgId, items.map((i) => i.productId));
  const [o] = await tx.update(t.organizations).set({ nextInvoiceNo: sql`${t.organizations.nextInvoiceNo} + 1` }).where(eq(t.organizations.id, c.orgId)).returning();
  const number = `${o!.invoicePrefix}-${inv.issueDate.slice(0, 4)}-${String(o!.nextInvoiceNo - 1).padStart(4, "0")}`;
  let costTotal = 0;
  for (const i of items) {
    const unitCost = products.get(i.productId)!.avgCost;
    const cost = Math.round(unitCost * i.quantity);
    costTotal += cost;
    await tx.update(L).set({ unitCost, cost }).where(eq(L.id, i.id));
  }
  await moveStock(tx, c, products, items.map((i) => ({ productId: i.productId, quantity: -i.quantity })), { type: "sale", locationId: inv.locationId, refType: "invoice", refId: inv.id, refLabel: number });
  let [done] = await tx.update(I).set({ status: "finalized", number, costTotal, finalizedBy: c.userId, finalizedAt: now(c) }).where(eq(I.id, inv.id)).returning();
  if (pay) {
    if (pay.amount > done!.total) throw invalid(`That is more than the bill of ${formatMoney(done!.total)}.`, { amount: "More than the bill" });
    done = await addPayment(tx, c, done!, pay);
  }
  if (due(done!) > 0 && !done!.customerId) throw invalid("Choose a customer to sell on credit, or take the full amount now.", { customerId: "Needed for credit" });
  await audit(tx, c, "sale.finalized", `Billed ${formatMoney(done!.total)} to ${done!.customerName ?? "a walk-in"} (${number})`, "invoice", inv.id);
  return done!;
}

export async function createInvoice(c: Ctx, body: z.output<typeof createInvoiceBody>) {
  const existing = () => db.select().from(I).where(and(eq(I.orgId, c.orgId), eq(I.idempotencyKey, body.idempotencyKey))).then((r) => r[0]);
  const again = await existing();
  if (again) return again;
  return db.transaction(async (tx) => {
    const draft = await saveDraft(tx, c, body, undefined, body.idempotencyKey);
    return body.finalize ? finalize(tx, c, draft, body.payment) : draft;
  }).catch(async (e) => {
    // Two copies of the same request raced: hand back the one that won.
    const won = violated(e)?.includes("idempotency") ? await existing() : undefined;
    if (won) return won;
    throw e;
  });
}

export const finalizeDraft = (c: Ctx, id: string, pay: Pay | null) => db.transaction(async (tx) => finalize(tx, c, await lockInvoice(tx, c, id), pay));

export async function recordPayment(c: Ctx, id: string, pay: Pay, key: string) {
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, c, id);
    const [seen] = await tx.select().from(t.payments).where(and(eq(t.payments.orgId, c.orgId), eq(t.payments.idempotencyKey, key)));
    if (seen) return inv;
    if (inv.status !== "finalized") throw conflict("Only a finalized bill can take a payment.");
    if (pay.amount > due(inv)) throw invalid(due(inv) === 0 ? "This bill is already settled." : `Only ${formatMoney(due(inv))} is due on this bill.`, { amount: `At most ${formatMoney(due(inv))}` });
    const u = await addPayment(tx, c, inv, pay, key);
    await audit(tx, c, "payment.received", `Received ${formatMoney(pay.amount)} for ${inv.number}`, "invoice", inv.id, [{ field: "Still to pay", kind: "money", before: due(inv), after: due(u) }]);
    if (due(u) === 0) await notify(tx, c, { type: "payment", permission: "invoices.view", title: `${inv.number} is settled`, body: `${inv.customerName ?? "Walk-in"} paid the last ${formatMoney(pay.amount)}.`, link: `/app/sales/${inv.id}`, dedupeKey: `settled:${inv.id}:${key}` });
    return u;
  });
}

/** Spreads one payment over a customer's unpaid bills, oldest first, the way a khata is settled. */
export async function settleCustomer(c: Ctx, customerId: string, pay: Pay, key: string) {
  return db.transaction(async (tx) => {
    const open = await tx.select().from(I).where(and(eq(I.orgId, c.orgId), eq(I.customerId, customerId), eq(I.status, "finalized"), sql`${I.total} - ${I.returned} - ${I.paid} > 0`)).orderBy(asc(I.issueDate), asc(I.createdAt), asc(I.id)).for("no key update");
    const [seen] = await tx.select().from(t.payments).where(and(eq(t.payments.orgId, c.orgId), eq(t.payments.idempotencyKey, `${key}:0`)));
    if (seen) return { bills: 0 };
    const owed = open.reduce((a, i) => a + due(i), 0);
    if (pay.amount > owed) throw invalid(`Only ${formatMoney(owed)} is outstanding.`, { amount: `At most ${formatMoney(owed)}` });
    let left = pay.amount, n = 0;
    for (const i of open) {
      if (left <= 0) break;
      const part = Math.min(left, due(i));
      await addPayment(tx, c, i, { ...pay, amount: part }, `${key}:${n++}`);
      left -= part;
    }
    await audit(tx, c, "payment.received", `Received ${formatMoney(pay.amount)} from ${open[0]!.customerName}`, "customer", customerId, [{ field: "Khata balance", kind: "money", before: owed, after: owed - pay.amount }]);
    return { bills: n };
  });
}

/** If what is left of the bill is now less than what was paid, the difference goes back as a negative payment. */
async function refundExcess(tx: Tx, c: Ctx, inv: Invoice, method: PaymentMethod) {
  const excess = inv.paid - (inv.status === "cancelled" ? 0 : inv.total - inv.returned);
  if (excess > 0) await addPayment(tx, c, inv, { amount: -excess, method, reference: "Refund" });
  return Math.max(0, excess);
}

export async function cancelInvoice(c: Ctx, id: string, reason: string) {
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, c, id);
    if (inv.status === "cancelled") throw conflict("This bill is already cancelled.");
    if (inv.status === "draft") throw conflict("Delete the draft instead of cancelling it.");
    if (inv.returned > 0) throw conflict("Part of this bill was already returned. Return the remaining items instead.");
    const items = await tx.select().from(L).where(eq(L.invoiceId, id));
    const products = await lockProducts(tx, c.orgId, items.map((i) => i.productId));
    await moveStock(tx, c, products, items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost })), { type: "cancel", locationId: inv.locationId, refType: "invoice", refId: id, refLabel: inv.number });
    const [u] = await tx.update(I).set({ status: "cancelled", cancelledAt: now(c), cancelReason: reason }).where(eq(I.id, id)).returning();
    const [last] = await tx.select().from(t.payments).where(eq(t.payments.invoiceId, id)).orderBy(desc(t.payments.createdAt)).limit(1);
    const refunded = await refundExcess(tx, c, u!, last?.method ?? "cash");
    await audit(tx, c, "sale.cancelled", `Cancelled ${inv.number}${refunded ? ` and refunded ${formatMoney(refunded)}` : ""}: ${reason}`, "invoice", id, [{ field: "Status", kind: "text", before: "Billed", after: "Cancelled" }, { field: "Paid", kind: "money", before: inv.paid, after: inv.paid - refunded }]);
    return { refunded };
  });
}

export async function returnItems(c: Ctx, id: string, body: z.output<typeof returnBody>) {
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, c, id);
    const [seen] = await tx.select().from(t.salesReturns).where(and(eq(t.salesReturns.orgId, c.orgId), eq(t.salesReturns.idempotencyKey, body.idempotencyKey)));
    if (seen) return { amount: seen.amount, refunded: 0 };
    if (inv.status !== "finalized") throw conflict("Only a finalized bill can have returns.");
    const items = new Map((await tx.select().from(L).where(eq(L.invoiceId, id))).map((i) => [i.id, i]));
    const back = body.items.map(({ itemId, quantity }) => {
      const i = items.get(itemId);
      if (!i) throw notFound("An item on this return");
      const left = roundQty(i.quantity - i.returnedQty);
      if (quantity > left) throw invalid(`Only ${left} ${i.unit} of ${i.name} can still be returned.`, { [itemId]: `At most ${left}` });
      const part = (v: number) => proportion(v, i.quantity, i.returnedQty, quantity);
      return { i, quantity, amount: part(i.total), tax: part(i.tax), cost: body.restock ? part(i.cost) : 0 };
    });
    if (new Set(back.map((b) => b.i.id)).size !== back.length) throw invalid("The same item is listed twice.");
    const sum = (k: "amount" | "tax" | "cost") => back.reduce((a, b) => a + b[k], 0);
    const [r] = await tx.insert(t.salesReturns).values({ orgId: c.orgId, invoiceId: id, amount: sum("amount"), tax: sum("tax"), cost: sum("cost"), restocked: body.restock, reason: body.reason, date: today(c), userId: c.userId, idempotencyKey: body.idempotencyKey, createdAt: now(c) }).returning();
    for (const b of back) {
      await tx.insert(t.salesReturnItems).values({ orgId: c.orgId, returnId: r!.id, invoiceItemId: b.i.id, productId: b.i.productId, quantity: b.quantity, amount: b.amount, tax: b.tax, cost: b.cost });
      await tx.update(L).set({ returnedQty: roundQty(b.i.returnedQty + b.quantity) }).where(eq(L.id, b.i.id));
    }
    if (body.restock) {
      const products = await lockProducts(tx, c.orgId, back.map((b) => b.i.productId));
      await moveStock(tx, c, products, back.map((b) => ({ productId: b.i.productId, quantity: b.quantity, unitCost: b.i.unitCost })), { type: "return", locationId: inv.locationId, refType: "invoice", refId: id, refLabel: inv.number, reason: body.reason });
    }
    const [u] = await tx.update(I).set({ returned: sql`${I.returned} + ${r!.amount}` }).where(eq(I.id, id)).returning();
    const refunded = await refundExcess(tx, c, u!, body.refundMethod);
    await audit(tx, c, "sale.returned", `Took back ${formatMoney(r!.amount)} of goods on ${inv.number}`, "invoice", id, [{ field: "Bill value", kind: "money", before: inv.total - inv.returned, after: inv.total - inv.returned - r!.amount }]);
    return { amount: r!.amount, refunded };
  });
}

const shape = (c: Ctx, i: Invoice) => { const { costTotal, orgId: _o, idempotencyKey: _k, ...r } = i; return { ...r, due: due(i), ...(can(c.role, "costs.view") ? { costTotal } : {}) }; };
const TOPICS = ["products", "invoices", "customers", "notifications", "reports"] as const;

const DUE = sql`(${I.total} - ${I.returned} - ${I.paid})`;
const where = (c: Ctx, q: z.output<typeof listQuery>) => {
  const day = localDate(c);
  const state = { draft: sql`${I.status} = 'draft'`, cancelled: sql`${I.status} = 'cancelled'`, paid: sql`${I.status} = 'finalized' and ${DUE} <= 0`, unpaid: sql`${I.status} = 'finalized' and ${DUE} > 0`, overdue: sql`${I.status} = 'finalized' and ${DUE} > 0 and ${I.dueDate} < ${day}` }[q.filter];
  return and(eq(I.orgId, c.orgId), state, q.q ? sql`(${I.number} ilike ${like(q.q)} or ${I.customerName} ilike ${like(q.q)})` : undefined, q.from ? sql`${I.issueDate} >= ${q.from}` : undefined, q.to ? sql`${I.issueDate} <= ${q.to}` : undefined);
};

org("get", "/invoices", "invoices.view", { summary: "Search and list bills", query: listQuery }, async ({ ctx, query: q }) => {
  const col = { total: I.total, due: DUE, customer: I.customerName }[q.sort];
  const order = col ? [q.dir === "desc" ? desc(col) : asc(col), desc(I.createdAt)] : [desc(I.issueDate), desc(I.createdAt)];
  const day = localDate(ctx);
  const [list, [n], [s]] = await Promise.all([
    db.select().from(I).where(where(ctx, q)).orderBy(...order).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db.select({ n: sql<number>`count(*)` }).from(I).where(where(ctx, q)),
    db.select({
      unpaid: sql<number>`coalesce(sum(${DUE}) filter (where ${I.status} = 'finalized' and ${DUE} > 0), 0)`, unpaidCount: sql<number>`count(*) filter (where ${I.status} = 'finalized' and ${DUE} > 0)`,
      overdue: sql<number>`coalesce(sum(${DUE}) filter (where ${I.status} = 'finalized' and ${DUE} > 0 and ${I.dueDate} < ${day}), 0)`, overdueCount: sql<number>`count(*) filter (where ${I.status} = 'finalized' and ${DUE} > 0 and ${I.dueDate} < ${day})`,
      today: sql<number>`coalesce(sum(${I.total}) filter (where ${I.status} = 'finalized' and ${I.issueDate} = ${day}), 0)`, todayCount: sql<number>`count(*) filter (where ${I.status} = 'finalized' and ${I.issueDate} = ${day})`, drafts: sql<number>`count(*) filter (where ${I.status} = 'draft')`,
    }).from(I).where(eq(I.orgId, ctx.orgId)),
  ]);
  return { rows: list.map((i) => shape(ctx, i)), total: n!.n, summary: s };
});
org("get", "/invoices/export", "reports.view", { summary: "Bills as CSV", query: listQuery }, async ({ ctx, query: q, res }) => {
  const list = await db.select().from(I).where(where(ctx, q)).orderBy(desc(I.issueDate)).limit(20000);
  sendCsv(res, "sales", [["number", "status", "date", "due_date", "customer", "subtotal", "discount", "tax", "total", "returned", "paid", "outstanding"], ...list.map((i) => [i.number, i.status, i.issueDate, i.dueDate, i.customerName ?? "Walk-in", i.subtotal / 100, i.discount / 100, i.tax / 100, i.total / 100, i.returned / 100, i.paid / 100, due(i) / 100])]);
});
org("post", "/invoices", "invoices.create", { summary: "Save a draft, or bill and take payment in one step", body: createInvoiceBody, status: 201 }, async ({ ctx, body }) => {
  const i = await createInvoice(ctx, body);
  publish(ctx.orgId, ...TOPICS);
  return shape(ctx, i);
});
org("get", "/invoices/:id", "invoices.view", { summary: "One bill with items, payments and returns" }, async ({ ctx, params }) => {
  const id = params.id!;
  const [i] = await db.select().from(I).where(and(eq(I.orgId, ctx.orgId), eq(I.id, id)));
  if (!i) throw notFound("That bill");
  const costs = can(ctx.role, "costs.view");
  const [items, pays, returns, [by], [cust], [place]] = await Promise.all([
    db.select().from(L).where(eq(L.invoiceId, id)).orderBy(L.position),
    db.select({ id: t.payments.id, amount: t.payments.amount, method: t.payments.method, reference: t.payments.reference, date: t.payments.date, createdAt: t.payments.createdAt, user: t.users.name }).from(t.payments).leftJoin(t.users, eq(t.users.id, t.payments.userId)).where(eq(t.payments.invoiceId, id)).orderBy(t.payments.createdAt),
    db.select({ id: t.salesReturns.id, amount: t.salesReturns.amount, restocked: t.salesReturns.restocked, reason: t.salesReturns.reason, createdAt: t.salesReturns.createdAt }).from(t.salesReturns).where(eq(t.salesReturns.invoiceId, id)).orderBy(t.salesReturns.createdAt),
    db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, i.finalizedBy ?? i.createdBy!)),
    i.customerId ? db.select().from(t.customers).where(and(eq(t.customers.orgId, ctx.orgId), eq(t.customers.id, i.customerId))) : [],
    db.select({ name: t.locations.name }).from(t.locations).where(eq(t.locations.id, i.locationId)),
  ]);
  return {
    ...shape(ctx, i), by: by?.name, location: place?.name, customer: cust ? { id: cust.id, name: cust.name, phone: cust.phone, email: cust.email, address: cust.address, gstin: cust.gstin } : null,
    items: items.map(({ unitCost, cost, orgId: _o, ...x }) => (costs ? { ...x, unitCost, cost } : x)), payments: pays, returns,
  };
});
org("patch", "/invoices/:id", "invoices.create", { summary: "Edit a draft", body: invoiceBody }, async ({ ctx, params, body }) => {
  const i = await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, ctx, params.id!);
    if (inv.status !== "draft") throw conflict("A finalized bill can't be edited. Cancel it or record a return.");
    return saveDraft(tx, ctx, body, inv);
  });
  publish(ctx.orgId, "invoices");
  return shape(ctx, i);
});
org("delete", "/invoices/:id", "invoices.create", { summary: "Delete a draft" }, async ({ ctx, params }) => {
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, ctx, params.id!);
    if (inv.status !== "draft") throw conflict("Only drafts can be deleted. Cancel this bill instead.");
    await tx.delete(I).where(eq(I.id, inv.id));
  });
  publish(ctx.orgId, "invoices");
  return { ok: true };
});
org("post", "/invoices/:id/finalize", "invoices.create", { summary: "Number the bill and deduct stock", body: finalizeBody }, async ({ ctx, params, body }) => {
  const i = await finalizeDraft(ctx, params.id!, body.payment);
  publish(ctx.orgId, ...TOPICS);
  return shape(ctx, i);
});
org("post", "/invoices/:id/payments", "payments.record", { summary: "Record a payment", body: paymentBody, status: 201 }, async ({ ctx, params, body }) => {
  const i = await recordPayment(ctx, params.id!, body, body.idempotencyKey);
  publish(ctx.orgId, "invoices", "customers", "notifications", "reports");
  return shape(ctx, i);
});
org("post", "/invoices/:id/cancel", "invoices.cancel", { summary: "Cancel a bill, restore stock and refund", body: cancelBody }, async ({ ctx, params, body }) => {
  const out = await cancelInvoice(ctx, params.id!, body.reason);
  publish(ctx.orgId, ...TOPICS);
  return out;
});
org("post", "/invoices/:id/returns", "invoices.cancel", { summary: "Take back some or all items", body: returnBody, status: 201 }, async ({ ctx, params, body }) => {
  const out = await returnItems(ctx, params.id!, body);
  publish(ctx.orgId, ...TOPICS);
  return out;
});
org("get", "/invoices/:id/pdf", "invoices.view", { summary: "The bill as a PDF" }, async ({ ctx, params, res }) => {
  const { buffer, number } = await invoicePdf(ctx.orgId, params.id!);
  res.type("application/pdf").set("Content-Disposition", `inline; filename="${number}.pdf"`).send(buffer);
});
org("post", "/invoices/:id/email", "invoices.create", { summary: "Email the bill to the customer" }, async ({ ctx, params, user }) => {
  notInDemo(user, "This is a shared sample shop, so nothing is emailed. You can still open or print the PDF.");
  if (!user.emailVerifiedAt) throw new AppError(403, "verify_email", "Confirm your own email address first, then you can email bills.");
  const [i] = await db.select({ inv: I, email: t.customers.email }).from(I).leftJoin(t.customers, eq(t.customers.id, I.customerId)).where(and(eq(I.orgId, ctx.orgId), eq(I.id, params.id!)));
  if (!i || i.inv.status !== "finalized") throw notFound("A finalized bill");
  if (!i.email) throw invalid("Add an email address to this customer first.");
  // Same bill, same balance, same day: the key repeats, so a double click sends one email.
  await queueMail(db, { key: `invoice:${i.inv.id}:${i.inv.paid}:${i.inv.returned}:${today(ctx)}`, to: i.email, subject: `${ctx.org.name}: bill ${i.inv.number}`, body: `Namaste ${i.inv.customerName},\n\nYour bill ${i.inv.number} from ${ctx.org.name} is ${formatMoney(i.inv.total)}.${due(i.inv) > 0 ? ` ${formatMoney(due(i.inv))} is still due${i.inv.dueDate ? ` by ${i.inv.dueDate}` : ""}.` : " It is fully paid. Thank you."}`, invoice: { orgId: ctx.orgId, id: i.inv.id } });
  return { ok: true };
});
