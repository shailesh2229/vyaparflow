"use client";
import { isWhole, lineAmount } from "@vyapar/shared";
import { Command } from "cmdk";
import { Plus, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ContactPick, type Picked } from "@/components/customer-pick";
import { ProductForm, type ProductRow } from "@/components/forms";
import { Button, Empty, Failed, Field, Input, MoneyInput, NumberInput, PageHead, Panel, PanelHead, Select, Toggle } from "@/components/ui";
import { newKey } from "@/lib/api";
import { money, qty, today, unit } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useSubmit } from "@/lib/form";
import { useData, useOrg } from "@/lib/org";
import { useFirst } from "@/lib/pick";
import { usePlaces } from "@/lib/places";
type Line = { p: ProductRow; quantity: number | null; unitCost: number | null };
/** Enough to reach three times the warning level, as a starting point. */
const suggest = (p: ProductRow) => Math.max(1, Math.ceil(p.minStock * 3 - p.stock));
export default function NewPurchase() {
  const { get, send, refresh, can } = useOrg(), router = useRouter(), params = useSearchParams(), key = useRef(newKey());
  const [supplier, setSupplier] = useState<Picked | null>(null), [lines, setLines] = useState<Line[]>([]), [f, set] = useState({ orderDate: today(), expectedDate: "", supplierInvoiceNo: "", notes: "", receiveNow: false }), { places, several } = usePlaces(), [place, setPlace] = useState("");
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [creating, setCreating] = useState(false), found = useData<{ rows: ProductRow[] }>("products", `/products?pageSize=30&q=${encodeURIComponent(text)}`, open);
  const first = useFirst([...(found.data?.rows.map((p) => p.id) ?? []), "__new"]);
  const add = (p: ProductRow, n?: number) => { setLines((l) => (l.some((x) => x.p.id === p.id) ? l : [...l, { p, quantity: n || suggest(p), unitCost: p.purchasePrice || null }])); setOpen(false); setText(""); };
  useEffect(() => { const s = params.get("supplier"), p = params.get("product"); if (s) void get(`/suppliers/${s}`).then(setSupplier, () => undefined); if (p) void get(`/products/${p}`).then((x) => add(x, Number(params.get("qty")) || undefined), () => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id: string, v: Partial<Line>) => setLines((l) => l.map((x) => (x.p.id === id ? { ...x, ...v } : x))), total = lines.reduce((a, l) => a + lineAmount(l.quantity ?? 0, l.unitCost ?? 0), 0);
  useEffect(() => { key.current = newKey(); }, [lines, supplier, f]);
  const save = useSubmit(() => send("/purchases", { ...f, locationId: place || null, expectedDate: f.expectedDate || null, supplierId: supplier?.id ?? "", items: lines.map((l) => ({ productId: l.p.id, quantity: l.quantity ?? 0, unitCost: l.unitCost ?? 0 })), idempotencyKey: key.current }), (r) => { toast.success(f.receiveNow ? "Goods added to stock" : `${r.number} placed`); void refresh("purchases", "products", "suppliers", "reports"); router.push(`/app/purchases/${r.id}`); });
  if (!can("purchases.manage")) return <Failed error={{ status: 403, message: "Owners and managers place orders." }} />;
  return (
    <>
      <PageHead back={{ href: "/app/purchases", label: "Purchases" }} title="New order" />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel><PanelHead title="What are you buying?">
          <Popover.Root open={open} onOpenChange={setOpen}><Popover.Trigger asChild><Button variant="outline" size="sm"><Plus />Add item</Button></Popover.Trigger><Popover.Portal><Popover.Content align="end" sideOffset={6} className="z-50 w-80 rounded-xl bg-page p-1.5 shadow-pop ring-1 ring-rule"><Command shouldFilter={false} loop {...first}><Command.Input autoFocus value={text} onValueChange={setText} placeholder="Find a product" className="mb-1 h-10 w-full rounded-lg bg-desk px-3 outline-none placeholder:text-ink-3" /><Command.List className="max-h-72 overflow-y-auto">{found.data?.rows.map((p) => <Command.Item key={p.id} value={p.id} onSelect={() => { if (!found.isPlaceholderData) add(p); }} className="flex cursor-pointer justify-between gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-desk"><span className="font-medium">{p.name}</span><span className="whitespace-nowrap text-[0.875rem] text-ink-2">{qty(p.stock, p.unit)}</span></Command.Item>)}<Command.Item value="__new" onSelect={() => { setOpen(false); setCreating(true); }} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 font-medium data-[selected=true]:bg-desk"><Plus className="size-4" />{t("Create a new product")}</Command.Item></Command.List></Command></Popover.Content></Popover.Portal></Popover.Root></PanelHead>
          {!lines.length ? <div className="border-t border-rule"><Empty title="No items yet" action={<Button variant="outline" onClick={() => setOpen(true)}>Add an item</Button>}>{save.errors.items}</Empty></div> :
            <ul className="border-t border-rule">{lines.map((l) => <li key={l.p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-5 py-3 last:border-0"><span className="min-w-40 flex-1"><span className="block font-medium">{l.p.name}</span><span className="text-[0.875rem] text-ink-2">{t("{qty} in stock", { qty: qty(l.p.stock, l.p.unit) })}</span></span><span className="w-32"><NumberInput aria-label={`Quantity of ${l.p.name}`} suffix={unit(l.p.unit, 2)} decimals={isWhole(l.p.unit) ? 0 : 3} aria-invalid={!l.quantity || undefined} value={l.quantity} onChange={(v) => patch(l.p.id, { quantity: v })} /></span><span className="w-32"><MoneyInput aria-label={`Cost per ${unit(l.p.unit)}`} aria-invalid={l.unitCost === null || undefined} value={l.unitCost} onChange={(v) => patch(l.p.id, { unitCost: v })} /></span><span className="num w-24 font-semibold">{money(lineAmount(l.quantity ?? 0, l.unitCost ?? 0))}</span><button type="button" aria-label={`Remove ${l.p.name}`} onClick={() => setLines(lines.filter((x) => x !== l))} className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-bad-wash hover:text-bad"><Trash2 className="size-4" /></button></li>)}</ul>}
        </Panel>
        <Panel className="space-y-4 p-5">
          <div><p className="mb-1.5 text-[0.875rem] font-medium">{t("Supplier")}</p><ContactPick kind="suppliers" value={supplier} onChange={setSupplier} empty="Choose a supplier" error={save.errors.supplierId} /></div>
          <div className="grid grid-cols-2 gap-3"><Field label="Order date" error={save.errors.orderDate}>{(x) => <Input {...x} type="date" max={today()} value={f.orderDate} onChange={(e) => set({ ...f, orderDate: e.target.value })} />}</Field><Field label="Expected" error={save.errors.expectedDate}>{(x) => <Input {...x} type="date" min={f.orderDate} value={f.expectedDate} disabled={f.receiveNow} onChange={(e) => set({ ...f, expectedDate: e.target.value })} />}</Field></div>
          <Field label="Supplier's bill number" optional>{(x) => <Input {...x} value={f.supplierInvoiceNo} onChange={(e) => set({ ...f, supplierInvoiceNo: e.target.value })} />}</Field>
          <Field label="Note" optional>{(x) => <Input {...x} value={f.notes} onChange={(e) => set({ ...f, notes: e.target.value })} />}</Field>
          <Toggle checked={f.receiveNow} onChange={(v) => set({ ...f, receiveNow: v, expectedDate: "" })} label="The goods are already here" hint="Adds everything to stock right away." />
          {several && <Field label="Deliver to">{(x) => <Select {...x} value={place || places.find((l) => l.isDefault)?.id} onChange={(e) => setPlace(e.target.value)}>{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}
          {f.receiveNow && lines.some((l) => l.p.trackBatches) && <p className="rounded-lg bg-warn-wash px-3 py-2 text-[0.875rem] text-warn">{t("To record expiry dates, place the order first, then use Receive goods.")}</p>}
          <div className="flex items-baseline justify-between border-t border-rule pt-4"><span className="font-semibold">{t("Total")}</span><span className="text-[1.75rem] font-bold leading-none [font-stretch:88%]">{money(total)}</span></div>
          <Button size="lg" className="w-full" disabled={!supplier || !lines.length || lines.some((l) => !l.quantity || l.unitCost === null)} busy={save.busy} onClick={() => void save.submit()}>{f.receiveNow ? "Save and add to stock" : "Place order"}</Button>
        </Panel>
      </div>
      {creating && <ProductForm onClose={() => setCreating(false)} onDone={(p) => add(p)} />}
    </>
  );
}
