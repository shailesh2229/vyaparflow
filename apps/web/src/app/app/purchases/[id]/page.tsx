"use client";
import { isWhole, METHOD_LABEL, type PaymentMethod } from "@vyapar/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { PaymentForm } from "@/components/forms";
import { Badge, Button, Confirm, Failed, Field, Input, Modal, NumberInput, PageHead, PageLoading, Panel, PanelHead, Select } from "@/components/ui";
import { newKey } from "@/lib/api";
import { cn } from "@/lib/cn";
import { date, dateLong, dateTime, money, qty, unit } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useSubmit } from "@/lib/form";
import { useData, useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";
import { orderStatus } from "@/lib/status";
const TOPICS = ["purchases", "products", "suppliers", "reports"], left = (i: any) => Math.round((i.quantity - i.receivedQty) * 1000) / 1000;
function ReceiveForm({ po, onClose }: { po: any; onClose: () => void }) {
  const { send, refresh } = useOrg(), key = useRef(newKey()), open = po.items.filter((i: any) => left(i) > 0), [n, set] = useState<Record<string, number | null>>(Object.fromEntries(open.map((i: any) => [i.id, left(i)]))), [batch, setBatch] = useState<Record<string, { batchCode?: string; expiryDate?: string }>>({}), { places, several } = usePlaces(), [place, setPlace] = useState<string>(po.locationId ?? "");
  const over = open.some((i: any) => (n[i.id] ?? 0) > left(i));
  const save = useSubmit(() => send(`/purchases/${po.id}/receive`, { items: Object.entries(n).filter(([, q]) => q).map(([itemId, quantity]) => ({ itemId, quantity, batchCode: batch[itemId]?.batchCode || null, expiryDate: batch[itemId]?.expiryDate || null })), locationId: place || null, idempotencyKey: key.current }), (r) => { toast.success(r.status === "received" ? "All in. Order complete." : "Added to stock. The rest stays on order."); void refresh(...TOPICS); onClose(); });
  return <Modal open wide onClose={onClose} title="What arrived?" sub="Change any quantity that came short" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.busy} disabled={over || !Object.values(n).some(Boolean)} onClick={() => void save.submit()}>Add to stock</Button></>}>{several && <Field label="Put it in" className="mb-4">{(x) => <Select {...x} value={place || places.find((l) => l.isDefault)?.id} onChange={(e) => setPlace(e.target.value)}>{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}<ul className={cn("-mx-6 -mb-5", several ? "border-t border-rule" : "-mt-5")}>{open.map((i: any) => <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-rule px-6 py-3.5 last:border-0"><span className="flex-1"><span className="block font-medium">{i.name}</span><span className={cn("text-[0.875rem]", (n[i.id] ?? 0) > left(i) ? "font-medium text-bad" : "text-ink-2")}>{t("{qty} on order", { qty: qty(left(i), i.unit) })}</span>{save.errors[i.id] && <span className="block text-[0.875rem] text-bad">{save.errors[i.id]}</span>}</span><span className="w-36"><NumberInput aria-label={`Received ${i.name}`} suffix={unit(i.unit, 2)} decimals={isWhole(i.unit) ? 0 : 3} aria-invalid={(n[i.id] ?? 0) > left(i) || undefined} value={n[i.id] ?? null} onChange={(v) => set({ ...n, [i.id]: v })} /></span>{i.trackBatches && !!n[i.id] && <span className="grid w-full grid-cols-2 gap-3"><Field label="Expiry date">{(x) => <Input {...x} type="date" value={batch[i.id]?.expiryDate ?? ""} onChange={(e) => setBatch({ ...batch, [i.id]: { ...batch[i.id], expiryDate: e.target.value } })} />}</Field><Field label="Batch number" optional>{(x) => <Input {...x} value={batch[i.id]?.batchCode ?? ""} onChange={(e) => setBatch({ ...batch, [i.id]: { ...batch[i.id], batchCode: e.target.value } })} />}</Field></span>}</li>)}</ul></Modal>;
}
export default function Purchase() {
  const { id } = useParams<{ id: string }>(), { can, send, refresh } = useOrg(), { data: p, error, refetch } = useData("purchases", `/purchases/${id}`), [open, setOpen] = useState("");
  const close = useSubmit(() => send(`/purchases/${id}/close`), () => { toast.success(t("Order closed")); void refresh(...TOPICS); setOpen(""); });
  if (error && !p) return <Failed error={error} retry={() => void refetch()} />;
  if (!p) return <PageLoading side />;
  const b = orderStatus(p.status), waiting = p.status === "ordered" || p.status === "partial";
  const log = [...p.receipts.map((r: any) => ({ id: r.id, at: r.createdAt, title: `Received ${money(r.value)} of goods`, sub: r.lines.map((l: any) => `${qty(l.quantity, l.unit)} ${l.name}`).join(", ") })), ...p.payments.map((r: any) => ({ id: r.id, at: r.createdAt, title: `Paid ${money(r.amount)}`, sub: `${METHOD_LABEL[r.method as PaymentMethod]}${r.reference ? `, ${r.reference}` : ""}` })), { id: "o", at: p.createdAt, title: `Ordered ${money(p.total)}`, sub: p.notes }].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <PageHead back={{ href: "/app/purchases", label: "Purchases" }} title={<span className="flex flex-wrap items-center gap-3">{p.number}<Badge tone={b.tone}>{b.label}</Badge></span>} sub={<>{t("From")} <Link href={`/app/suppliers/${p.supplier.id}`} className="font-medium text-ink hover:underline">{p.supplier.name}</Link> on {dateLong(p.orderDate)}{waiting && p.expectedDate ? `, expected ${date(p.expectedDate)}` : ""}{p.supplierInvoiceNo ? `. Their bill ${p.supplierInvoiceNo}` : ""}</>}>
        {waiting && can("purchases.manage") && <Button variant="ghost" onClick={() => setOpen("close")}>{p.status === "ordered" ? "Cancel order" : "Stop waiting"}</Button>}
        {p.owed > 0 && can("purchases.pay") && <Button variant={waiting ? "outline" : "primary"} onClick={() => setOpen("pay")}>Pay supplier</Button>}
        {waiting && can("purchases.manage") && <Button onClick={() => setOpen("receive")}>Receive goods</Button>}
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel><PanelHead title="Items" /><ul className="border-t border-rule">{p.items.map((i: any) => { const share = Math.min(100, (i.receivedQty / i.quantity) * 100); return <li key={i.id} className="border-b border-rule px-5 py-3.5"><div className="flex items-baseline justify-between gap-4"><Link href={`/app/products/${i.productId}`} className="font-medium hover:underline">{i.name}</Link><span className="tnum font-semibold">{money(i.total)}</span></div><div className="mt-1 flex justify-between gap-4 text-[0.875rem] text-ink-2"><span>{qty(i.quantity, i.unit)} at {money(i.unitCost)}</span><span>{share === 100 ? t("All received") : t("{got} of {all} received", { got: qty(i.receivedQty), all: qty(i.quantity, i.unit) })}</span></div><div className="mt-2 h-1.5 rounded-full bg-good/15"><div className={cn("h-full rounded-full bg-good")} style={{ width: `${share}%` }} /></div></li>; })}</ul>
          <dl className="ml-auto max-w-80 space-y-2 p-5 text-ink-2"><div className="flex justify-between"><dt>{t("Order total")}</dt><dd className="tnum">{money(p.total)}</dd></div><div className="flex justify-between"><dt>{t("Goods received")}</dt><dd className="tnum">{money(p.received)}</dd></div><div className="flex justify-between"><dt>{t("Paid")}</dt><dd className="tnum">{money(p.paid)}</dd></div><div className="flex items-baseline justify-between border-t border-rule-2 pt-2 text-[1.125rem] font-semibold text-ink"><dt>{t("You owe")}</dt><dd className={cn("tnum", p.owed > 0 && "text-bad")}>{money(p.owed)}</dd></div></dl></Panel>
        <Panel><PanelHead title="History" /><ol className="border-t border-rule">{log.map((l) => <li key={l.id} className="border-b border-rule px-5 py-3 last:border-0"><p className="font-medium">{l.title}</p>{l.sub && <p className="text-[0.875rem] text-ink-2">{l.sub}</p>}<p className="text-[0.8125rem] text-ink-3">{dateTime(l.at)}</p></li>)}</ol></Panel>
      </div>
      {open === "receive" && <ReceiveForm po={p} onClose={() => setOpen("")} />}
      {open === "pay" && <PaymentForm title={t("Pay {name}", { name: p.supplier.name })} sub={p.number} due={p.owed} path={`/purchases/${id}/payments`} topics={TOPICS} onClose={() => setOpen("")} />}
      <Confirm open={open === "close"} onClose={() => setOpen("")} title={p.status === "ordered" ? "Cancel this order?" : "Stop waiting for the rest?"} action={p.status === "ordered" ? "Cancel order" : "Close order"} busy={close.busy} onConfirm={() => void close.submit()}>{p.status === "ordered" ? "Nothing has arrived, so stock and your balance stay as they are." : "What already arrived stays in stock. The missing items are no longer expected."}</Confirm>
    </>
  );
}
