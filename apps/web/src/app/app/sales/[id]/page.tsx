"use client";
import { t } from "@/lib/i18n";
import { isWhole, METHOD_LABEL, type PaymentMethod } from "@vyapar/shared";
import { Ban, Mail, MoreHorizontal, Pencil, Printer, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { METHODS, PaymentForm } from "@/components/forms";
import { Badge, btn, Button, Confirm, Failed, Field, Input, LinkButton, Menu, MenuItem, Modal, NumberInput, PageHead, PageLoading, Panel, PanelHead, Segmented, Toggle } from "@/components/ui";
import { newKey } from "@/lib/api";
import { date, dateLong, dateTime, price as money, qty, unit } from "@/lib/format";
import { usePlaces } from "@/lib/places";
import { useSubmit } from "@/lib/form";
import { useData, useOrg } from "@/lib/org";
import { whatsapp } from "@/lib/share";
import { billStatus } from "@/lib/status";

const TOPICS = ["invoices", "products", "customers", "reports", "notifications"];
function ReturnForm({ inv, onClose }: { inv: any; onClose: () => void }) {
  const { send, refresh } = useOrg(), key = useRef(newKey()), [n, set] = useState<Record<string, number | null>>({}), [restock, setRestock] = useState(true), [reason, setReason] = useState(""), [method, setMethod] = useState<PaymentMethod>("cash");
  const save = useSubmit(() => send(`/invoices/${inv.id}/returns`, { items: Object.entries(n).filter(([, q]) => q).map(([itemId, quantity]) => ({ itemId, quantity })), restock, reason, refundMethod: method, idempotencyKey: key.current }), (r) => { toast.success(r.refunded ? `Refund ${money(r.refunded)} to the customer` : `${money(r.amount)} taken off the bill`); void refresh(...TOPICS); onClose(); });
  const worth = inv.items.reduce((a: number, i: any) => a + Math.round((i.total * (n[i.id] ?? 0)) / i.quantity), 0), refund = Math.max(0, inv.paid - (inv.total - inv.returned - worth));
  return (
    <Modal open wide onClose={onClose} title="Take goods back" sub={inv.number} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!worth || inv.items.some((i: any) => (n[i.id] ?? 0) > Math.round((i.quantity - i.returnedQty) * 1000) / 1000)} busy={save.busy} onClick={() => void save.submit()}>{refund ? t("Refund {amount}", { amount: money(refund) }) : "Record return"}</Button></>}>
      <ul className="-mx-6 -mt-5 mb-4">{inv.items.map((i: any) => { const left = Math.round((i.quantity - i.returnedQty) * 1000) / 1000; return <li key={i.id} className="flex items-center gap-4 border-b border-rule px-6 py-3"><span className="flex-1"><span className="block font-medium">{i.name}</span><span className="text-[0.875rem] text-ink-2">{left ? t("Up to {qty}", { qty: qty(left, i.unit) }) : t("All returned")}</span>{save.errors[i.id] && <span className="block text-[0.875rem] text-bad">{save.errors[i.id]}</span>}</span><span className="w-32"><NumberInput aria-label={`Returning ${i.name}`} disabled={!left} placeholder="0" decimals={isWhole(i.unit) ? 0 : 3} suffix={unit(i.unit, 2)} aria-invalid={(n[i.id] ?? 0) > left || undefined} value={n[i.id] ?? null} onChange={(v) => set({ ...n, [i.id]: v })} /></span></li>; })}</ul>
      <div className="space-y-4"><Toggle checked={restock} onChange={setRestock} label="Put it back on the shelf" hint="Turn off if it is damaged or can't be sold again." />{refund > 0 && <Field label="Refund by">{() => <Segmented full label="Refund by" value={method} onChange={setMethod} options={METHODS} />}</Field>}<Field label="Reason" optional>{(x) => <Input {...x} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field></div>
    </Modal>
  );
}

export default function Sale() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), { org, can, send, refresh, href } = useOrg(), { data: i, error, refetch } = useData("invoices", `/invoices/${id}`);
  const [open, setOpen] = useState<"" | "pay" | "return" | "cancel" | "delete">(""), [reason, setReason] = useState(""), { several } = usePlaces();
  const cancel = useSubmit(() => send(`/invoices/${id}/cancel`, { reason }), (r) => { toast.success(r.refunded ? `Cancelled. Refund ${money(r.refunded)} to the customer.` : "Bill cancelled and stock restored"); void refresh(...TOPICS); setOpen(""); });
  const remove = useSubmit(() => send(`/invoices/${id}`, undefined, "DELETE"), () => { toast.success(t("Draft deleted")); void refresh("invoices"); router.replace("/app/sales"); });
  const email = useSubmit(() => send(`/invoices/${id}/email`), () => toast.success(`Sent to ${i.customer.email}`));
  if (error && !i) return <Failed error={error} retry={() => void refetch()} />;
  if (!i) return <PageLoading side />;
  const s = billStatus(i), live = i.status === "finalized", draft = i.status === "draft", profit = i.costTotal !== undefined && live && !i.returned ? i.total - i.tax - i.costTotal : null;
  const log = [...i.payments.map((p: any) => ({ id: p.id, at: p.createdAt, title: p.amount < 0 ? `Refunded ${money(-p.amount)}` : `Received ${money(p.amount)}`, sub: `${METHOD_LABEL[p.method as PaymentMethod]}${p.reference && p.reference !== "Refund" ? `, ${p.reference}` : ""}${p.user ? `, by ${p.user}` : ""}` })), ...i.returns.map((r: any) => ({ id: r.id, at: r.createdAt, title: `Took back ${money(r.amount)} of goods`, sub: `${r.restocked ? "Back in stock" : "Not restocked"}${r.reason ? `. ${r.reason}` : ""}` })), ...(live || i.cancelledAt ? [{ id: "f", at: i.finalizedAt, title: `Billed ${money(i.total)}`, sub: i.by && `by ${i.by}` }] : []), ...(i.cancelledAt ? [{ id: "c", at: i.cancelledAt, title: "Cancelled", sub: i.cancelReason }] : [])].sort((a, b) => b.at.localeCompare(a.at));
  const row = (label: string, v: number, strong = false, neg = false) => <div className={strong ? "flex items-baseline justify-between border-t border-rule-2 pt-2 text-[1.125rem] font-semibold" : "flex justify-between text-ink-2"}><dt>{label}</dt><dd className="tnum">{neg && v ? "−" : ""}{money(v)}</dd></div>;
  return (
    <>
      <PageHead back={{ href: "/app/sales", label: "Sales" }} title={<span className="flex flex-wrap items-center gap-3">{i.number ?? t("Draft bill")}<Badge tone={s.tone}>{s.label}</Badge></span>} sub={`${dateLong(i.issueDate)}${i.dueDate && i.due > 0 ? `, ${t("due {date}", { date: date(i.dueDate) })}` : ""}${several && i.location ? `, ${typeof i.location === "string" ? i.location : i.location.name}` : ""}`}>
        {draft && <><Button variant="outline" onClick={() => setOpen("delete")}><Trash2 />Delete</Button><LinkButton href={`/app/sales/new?draft=${id}`}><Pencil />Finish this bill</LinkButton></>}
        {!draft && <a href={href(`/invoices/${id}/pdf`)} target="_blank" rel="noreferrer" className={btn({ variant: "outline" })}><Printer />{t("Print or PDF")}</a>}
        {live && <a href={whatsapp({ ...i, business: org.name, phone: i.customer?.phone })} target="_blank" rel="noreferrer" className={btn({ variant: "outline" })}>{t("WhatsApp")}</a>}
        {live && i.due > 0 && <Button onClick={() => setOpen("pay")}>Record payment</Button>}
        {live && <Menu trigger={<Button variant="outline" size="icon" aria-label="More" className="size-10"><MoreHorizontal /></Button>}><MenuItem disabled={!i.customer?.email || email.busy} onSelect={() => void email.submit()}><Mail />Email to customer</MenuItem>{can("invoices.cancel") && <><MenuItem disabled={i.returned >= i.total} onSelect={() => setOpen("return")}><RotateCcw />Take goods back</MenuItem><MenuItem danger disabled={i.returned > 0} onSelect={() => setOpen("cancel")}><Ban />Cancel this bill</MenuItem></>}</Menu>}
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel>
          <div className="flex flex-wrap justify-between gap-6 p-6"><div><p className="text-[0.875rem] text-ink-2">{t("Billed to")}</p>{i.customer ? <Link href={`/app/customers/${i.customer.id}`} className="text-[1.125rem] font-semibold hover:underline">{i.customer.name}</Link> : <p className="text-[1.125rem] font-semibold">{t("Walk-in customer")}</p>}{i.customer && <p className="whitespace-pre-line text-ink-2">{[i.customer.phone, i.customer.address, i.customer.gstin && `GSTIN ${i.customer.gstin}`].filter(Boolean).join("\n")}</p>}</div>
            <div className="text-right"><p className="text-[0.875rem] text-ink-2">{live && i.due > 0 ? t("Still to pay") : t("Total")}</p><p className={`text-[2rem] font-bold leading-tight tracking-tight [font-stretch:88%] ${live && i.due > 0 ? "text-bad" : ""}`}>{money(live && i.due > 0 ? i.due : i.total)}</p></div></div>
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-y border-rule bg-wash text-[0.8125rem] text-ink-2"><th className="h-9 pl-6 text-left font-medium">{t("Item")}</th><th className="px-3 text-right font-medium">{t("Quantity")}</th><th className="px-3 text-right font-medium max-sm:hidden">{t("Price")}</th><th className="px-3 text-right font-medium max-sm:hidden">{t("Tax")}</th><th className="pr-6 text-right font-medium">{t("Amount")}</th></tr></thead>
            <tbody>{i.items.map((x: any) => <tr key={x.id} className="border-b border-rule"><td className="py-3 pl-6"><Link href={`/app/products/${x.productId}`} className="font-medium hover:underline">{x.name}</Link>{x.returnedQty > 0 && <span className="block text-[0.875rem] text-warn">{t("{qty} returned", { qty: qty(x.returnedQty, x.unit) })}</span>}</td><td className="num px-3">{qty(x.quantity, x.unit)}</td><td className="num px-3 max-sm:hidden">{money(x.unitPrice)}</td><td className="num px-3 text-ink-2 max-sm:hidden">{x.taxBps ? `${x.taxBps / 100}%` : "–"}</td><td className="num pr-6 font-medium">{money(x.gross)}</td></tr>)}</tbody></table></div>
          <div className="flex flex-wrap justify-between gap-6 p-6"><p className="max-w-xs text-ink-2">{i.notes}</p><dl className="w-full max-w-72 space-y-2">{row("Subtotal", i.subtotal)}{i.discount > 0 && row("Discount", i.discount, false, true)}{i.tax > 0 && row(i.taxInclusive ? "Tax, included" : "Tax", i.tax)}{row("Total", i.total, true)}{i.returned > 0 && row("Returned", i.returned, false, true)}{live && row("Paid", i.paid)}{live && i.due > 0 && row("Still to pay", i.due, true)}</dl></div>
        </Panel>
        <div className="space-y-5">
          {profit !== null && <Panel className="p-5"><p className="text-[0.875rem] text-ink-2">{t("Gross profit on this bill")}</p><p className="text-[1.5rem] font-[650] [font-stretch:90%]">{money(profit)}</p><p className="text-[0.875rem] text-ink-2">{t("Goods cost {amount} when sold", { amount: money(i.costTotal) })}</p></Panel>}
          <Panel><PanelHead title="History" />{log.length ? <ol className="border-t border-rule">{log.map((l: any) => <li key={l.id} className="border-b border-rule px-5 py-3 last:border-0"><p className="font-medium">{l.title}</p><p className="text-[0.875rem] text-ink-2">{l.sub}</p><p className="text-[0.8125rem] text-ink-3">{dateTime(l.at)}</p></li>)}</ol> : <p className="px-5 pb-5 text-ink-2">{t("Stock won't change until you finish this bill.")}</p>}</Panel>
        </div>
      </div>
      {open === "pay" && <PaymentForm title="Record a payment" sub={`${i.customerName ?? "Walk-in"}, ${i.number}`} due={i.due} path={`/invoices/${id}/payments`} topics={TOPICS} onClose={() => setOpen("")} />}
      {open === "return" && <ReturnForm inv={i} onClose={() => setOpen("")} />}
      <Confirm open={open === "delete"} onClose={() => setOpen("")} title="Delete this draft?" action="Delete draft" busy={remove.busy} onConfirm={() => void remove.submit()}>It was never billed, so stock and accounts don't change.</Confirm>
      <Confirm open={open === "cancel"} onClose={() => setOpen("")} title={t("Cancel {number}?", { number: i.number })} action="Cancel bill" busy={cancel.busy} onConfirm={() => void cancel.submit()}><p>{t("The goods go back into stock.")} {i.paid > 0 && `${t("{amount} is recorded as refunded.", { amount: money(i.paid) })} `}{t("The bill stays in your records, marked cancelled. This can't be undone.")}</p><Field className="mt-4 text-ink" label="Why?" error={cancel.errors.reason}>{(x) => <Input {...x} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field></Confirm>
    </>
  );
}
