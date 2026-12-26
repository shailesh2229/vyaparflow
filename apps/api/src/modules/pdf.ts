import { and, eq } from "drizzle-orm";
import PDF from "pdfkit";
import { formatMoney, formatQty } from "@vyapar/shared";
import { db, t } from "../db/client.ts";
import { notFound } from "../lib/errors.ts";

// The PDF base fonts have no rupee sign, so amounts are plain and the header names the currency.
const m = (p: number) => formatMoney(p, { exact: true, symbol: false }).replace("−", "-");
const RED = "#8f1d2c", INK = "#1d1a20", SOFT = "#6b6570", RULE = "#d9d5dc";

const day = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d));
export async function invoicePdf(orgId: string, id: string): Promise<{ buffer: Buffer; number: string }> {
  const [r] = await db.select({ i: t.invoices, o: t.organizations, c: t.customers }).from(t.invoices).innerJoin(t.organizations, eq(t.organizations.id, t.invoices.orgId)).leftJoin(t.customers, eq(t.customers.id, t.invoices.customerId)).where(and(eq(t.invoices.orgId, orgId), eq(t.invoices.id, id)));
  if (!r) throw notFound("That bill");
  const items = await db.select().from(t.invoiceItems).where(eq(t.invoiceItems.invoiceId, id)).orderBy(t.invoiceItems.position);
  const { i, o, c } = r;
  const number = i.number ?? "DRAFT";
  const doc = new PDF({ size: "A4", margin: 48, info: { Title: `${o.name} ${number}` } });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(chunks))));
  const L = 48, R = 547;
  const text = (s: string, x: number, y: number, o: { w?: number; right?: boolean; bold?: boolean; size?: number; color?: string } = {}) =>
    doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9.5).fillColor(o.color ?? INK).text(s, x, y, { width: o.w ?? 240, align: o.right ? "right" : "left", lineBreak: true });

  doc.rect(0, 0, 595, 10).fill(RED);
  text(o.name, L, 40, { size: 20, bold: true, w: 320 });
  text([o.address, o.phone, o.email, o.gstin && `GSTIN ${o.gstin}`].filter(Boolean).join("\n"), L, doc.y + 4, { color: SOFT, w: 280 });
  const leftEnd = doc.y;
  text(i.tax > 0 ? "TAX INVOICE" : "INVOICE", 347, 42, { right: true, w: 200, color: RED, bold: true });
  text(number, 347, 57, { right: true, w: 200, size: 14, bold: true });
  text(`Date ${day(i.issueDate)}${i.dueDate ? `\nDue ${day(i.dueDate)}` : ""}`, 347, 77, { right: true, w: 200, color: SOFT });
  if (i.status === "cancelled") text("CANCELLED", 347, 108, { right: true, w: 200, bold: true, size: 12, color: "#b42318" });
  let y = Math.max(leftEnd, 120) + 18;
  text("Billed to", L, y, { color: SOFT });
  text(i.customerName ?? "Walk-in customer", L, y + 13, { bold: true, size: 11, w: 300 });
  if (c) text([c.address, c.phone, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).join("\n"), L, doc.y + 2, { color: SOFT, w: 300 });
  y = doc.y + 20;

  const cols = [{ x: L, w: 210 }, { x: 262, w: 80 }, { x: 346, w: 65 }, { x: 415, w: 45 }, { x: 464, w: 83 }];
  const head = () => {
    ["Item", "Qty", "Rate", "Tax %", "Amount (INR)"].forEach((h, n) => text(h, cols[n]!.x, y, { w: cols[n]!.w, right: n > 0, color: SOFT, size: 8.5 }));
    y += 15; doc.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(INK).stroke(); y += 8;
  };
  head();
  for (const it of items) {
    const h = doc.font("Helvetica").fontSize(9.5).heightOfString(it.name, { width: 210 }) + 14;
    if (y + h > 750) { doc.addPage(); y = 56; head(); }
    [it.name, formatQty(it.quantity, it.unit), m(it.unitPrice), it.taxBps ? String(it.taxBps / 100) : "-", m(it.gross)].forEach((s, n) => text(s, cols[n]!.x, y, { w: cols[n]!.w, right: n > 0 }));
    y += h - 6; doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(RULE).stroke(); y += 7;
  }
  if (y > 620) { doc.addPage(); y = 56; }
  y += 6;
  const sum = (label: string, v: string, bold = false) => { text(label, 330, y, { w: 120, bold, size: bold ? 11.5 : 9.5, color: bold ? INK : SOFT }); text(v, 440, y, { w: 107, right: true, bold, size: bold ? 11.5 : 9.5 }); y += bold ? 21 : 16; };
  sum("Subtotal", m(i.subtotal));
  if (i.discount) sum("Discount", `-${m(i.discount)}`);
  if (i.tax) sum(i.taxInclusive ? "Tax (included)" : "Tax", m(i.tax));
  doc.moveTo(330, y).lineTo(R, y).lineWidth(1).strokeColor(INK).stroke(); y += 7;
  sum("Total INR", m(i.total), true);
  if (i.returned) sum("Returned", `-${m(i.returned)}`);
  if (i.status === "finalized") { sum("Paid", m(i.paid)); sum("Balance due", m(i.total - i.returned - i.paid), true); }
  if (i.notes) text(i.notes, L, y + 10, { w: 480, color: SOFT });
  doc.end();
  return { buffer: await done, number };
}
