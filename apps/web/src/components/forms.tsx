"use client";
import { ADJUST_REASONS, EXPENSE_CATEGORIES, isWhole, METHOD_LABEL, PAYMENT_METHODS, UNITS, type PaymentMethod } from "@vyapar/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { newKey } from "@/lib/api";
import { expiry, price as money, qty, today, unit } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { t } from "@/lib/i18n";
import { useData, useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";
import { ScanButton } from "./scanner";
import { Button, Field, Input, Modal, MoneyInput, NumberInput, Segmented, Select, Textarea, Toggle } from "./ui";

export const METHODS = PAYMENT_METHODS.map((m) => ({ value: m, label: m === "bank" ? "Bank" : METHOD_LABEL[m] }));

/** Every overlay form mounts fresh when opened, so nothing typed earlier leaks into the next one. */
export const Fresh = ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <>{children}</> : null);
const Foot = ({ onClose, busy, label, form, disabled }: { onClose: () => void; busy: boolean; label: string; form: string; disabled?: boolean }) => <><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form={form} busy={busy} disabled={disabled}>{label}</Button></>;

export type ProductRow = { id: string; name: string; sku: string; barcode: string | null; category: string | null; unit: string; sellingPrice: number; purchasePrice?: number; avgCost?: number; taxBps: number; minStock: number; stock: number; here?: number; trackBatches?: boolean; archivedAt: string | null };
export function ProductForm({ product: p, categories = [], onClose, onDone }: { product?: ProductRow; categories?: string[]; onClose: () => void; onDone?: (p: ProductRow) => void }) {
  const { send, refresh, org } = useOrg(), { places, several } = usePlaces();
  const [f, set] = useState({ trackBatches: p?.trackBatches ?? false, locationId: "", batchCode: "", expiryDate: "", name: p?.name ?? "", sku: p?.sku ?? "", barcode: p?.barcode ?? "", category: p?.category ?? "", unit: p?.unit ?? "pcs", purchasePrice: (p?.purchasePrice ?? null) as number | null, sellingPrice: (p?.sellingPrice ?? null) as number | null, tax: p ? p.taxBps / 100 : (0 as number | null), minStock: (p?.minStock ?? null) as number | null, openingStock: null as number | null });
  const save = useSubmit(() => { const { tax, openingStock, locationId, batchCode, expiryDate, ...r } = f; return send(p ? `/products/${p.id}` : "/products", { ...r, sellingPrice: f.sellingPrice ?? undefined, purchasePrice: f.purchasePrice ?? 0, taxBps: Math.round((tax ?? 0) * 100), minStock: f.minStock ?? 0, ...(p ? {} : { openingStock: openingStock ?? 0, locationId: locationId || null, ...(f.trackBatches ? { batchCode, expiryDate: expiryDate || null } : {}) }) }, p ? "PATCH" : "POST"); },
    (r) => { toast.success(t(p ? "Saved {name}" : "Added {name}", { name: r.name })); void refresh("products"); onDone?.(r); onClose(); });
  const bind = (k: "name" | "sku" | "barcode" | "category" | "unit") => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  const e = save.errors, margin = f.sellingPrice && f.purchasePrice ? Math.round(((f.sellingPrice - f.purchasePrice) / f.sellingPrice) * 100) : null;
  return (
    <Modal open side onClose={onClose} title={p ? "Edit product" : "Add a product"} footer={<Foot onClose={onClose} busy={save.busy} label={p ? "Save changes" : "Add product"} form="product" />}>
      <form id="product" noValidate className="grid grid-cols-2 gap-4" onSubmit={(ev) => { ev.preventDefault(); void save.submit(); }}>
        <Field label="Name" error={e.name} className="col-span-2">{(x) => <Input {...x} autoFocus={!p} {...bind("name")} />}</Field>
        <Field label="Selling price" hint={org.taxInclusive ? "Includes tax" : "Before tax"} error={e.sellingPrice}>{(x) => <MoneyInput {...x} value={f.sellingPrice} onChange={(v) => set({ ...f, sellingPrice: v })} />}</Field>
        <Field label="Buying price" error={e.purchasePrice} hint={margin !== null ? (margin < 0 ? t("You would sell at a loss") : t("{n}% margin", { n: margin })) : undefined}>{(x) => <MoneyInput {...x} value={f.purchasePrice} onChange={(v) => set({ ...f, purchasePrice: v })} />}</Field>
        <Field label="Sold by" error={e.unit}>{(x) => <Select {...x} {...bind("unit")}>{UNITS.map((u) => <option key={u} value={u}>{unit(u)}</option>)}</Select>}</Field>
        <Field label="Tax" error={e.taxBps}>{(x) => <NumberInput {...x} decimals={2} suffix="%" value={f.tax} onChange={(v) => set({ ...f, tax: v })} />}</Field>
        {!p && <Field label="Stock right now" error={e.openingStock}>{(x) => <NumberInput {...x} decimals={isWhole(f.unit) ? 0 : 3} suffix={unit(f.unit, 2)} value={f.openingStock} onChange={(v) => set({ ...f, openingStock: v })} />}</Field>}
        <Field label="Warn me at" error={e.minStock} hint="Alerts when stock drops to this">{(x) => <NumberInput {...x} decimals={isWhole(f.unit) ? 0 : 3} suffix={unit(f.unit, 2)} value={f.minStock} onChange={(v) => set({ ...f, minStock: v })} />}</Field>
        {!p && several && <Field label="Kept at" className="col-span-2">{(x) => <Select {...x} value={f.locationId} onChange={(ev) => set({ ...f, locationId: ev.target.value })}>{places.map((l) => <option key={l.id} value={l.isDefault ? "" : l.id}>{l.name}</option>)}</Select>}</Field>}
        <div className="col-span-2 rounded-lg bg-wash p-4"><Toggle checked={f.trackBatches} onChange={(v) => set({ ...f, trackBatches: v })} label="Track batches and expiry dates" hint="Sells what expires first, and never sells what has expired." />
          {!p && f.trackBatches && !!f.openingStock && <div className="mt-4 grid grid-cols-2 gap-4"><Field label="Expiry date" error={e.expiryDate}>{(x) => <Input {...x} type="date" value={f.expiryDate} onChange={(ev) => set({ ...f, expiryDate: ev.target.value })} />}</Field><Field label="Batch number" optional error={e.batchCode}>{(x) => <Input {...x} value={f.batchCode} onChange={(ev) => set({ ...f, batchCode: ev.target.value })} />}</Field></div>}</div>
        <Field label="Category" optional error={e.category} className="col-span-2">{(x) => <><Input {...x} list="cats" {...bind("category")} /><datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
        <Field label="SKU" optional error={e.sku} hint={p ? undefined : "We'll make one if you leave this empty"}>{(x) => <Input {...x} className="uppercase" {...bind("sku")} />}</Field>
        <Field label="Barcode" optional error={e.barcode} hint="Click here, then scan">{(x) => <span className="relative block"><Input {...x} className="pr-10" {...bind("barcode")} onKeyDown={(ev) => ev.key === "Enter" && ev.preventDefault()} /><ScanButton onScan={(barcode) => set((now) => ({ ...now, barcode }))} className="absolute right-0.5 top-0.5" /></span>}</Field>
      </form>
    </Modal>
  );
}

export function AdjustForm({ product: p, batch: startBatch, place: startPlace, onClose }: { batch?: string; place?: string; product: { id: string; name: string; unit: string; stock: number; trackBatches?: boolean }; onClose: () => void }) {
  const { send, refresh } = useOrg(), { places, several } = usePlaces(), { data: full } = useData("products", `/products/${p.id}`);
  const [f, set] = useState({ mode: "remove" as "add" | "remove" | "set", quantity: null as number | null, reason: startBatch ? "expired" : "damage", note: "", locationId: startPlace ?? "", batchId: startBatch ?? "", batchCode: "", expiryDate: "" });
  const place = places.find((l) => l.id === f.locationId) ?? places.find((l) => l.isDefault), here: number = several && full ? (full.locations.find((l: any) => l.id === place?.id)?.quantity ?? 0) : p.stock;
  const batches: any[] = p.trackBatches && full ? full.batches.filter((b: any) => b.locationId === place?.id) : [], batch = f.mode === "remove" ? batches.find((b) => b.id === f.batchId) : undefined;
  const after = f.quantity === null ? null : Math.round((f.mode === "add" ? here + f.quantity : f.mode === "remove" ? here - f.quantity : f.quantity) * 1000) / 1000;
  const tooMuch = f.mode === "remove" && f.quantity !== null && f.quantity > (batch?.quantity ?? here), nothing = f.quantity === null || (f.mode !== "set" && !f.quantity);
  // Opened from an expired batch: the whole batch goes, unless told otherwise.
  useEffect(() => { if (startBatch && batch) set((now) => ({ ...now, quantity: now.quantity ?? batch.quantity })); }, [startBatch, !!batch]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useSubmit(() => send("/inventory/adjustments", { mode: f.mode, reason: f.reason, note: f.note, quantity: f.quantity ?? undefined, productId: p.id, locationId: place?.id ?? null, batchId: batch?.id ?? null, ...(f.mode === "add" && p.trackBatches ? { batchCode: f.batchCode, expiryDate: f.expiryDate || null } : {}) }), (r) => { toast.success(t("{name} is now {qty}", { name: p.name, qty: qty(r.stock, p.unit) })); void refresh("products", "reports"); onClose(); });
  return (
    <Modal open onClose={onClose} title="Correct the stock" sub={`${p.name}: ${qty(here, p.unit)}${several && place ? `, ${place.name}` : ""}`} footer={<Foot onClose={onClose} busy={save.busy} disabled={tooMuch || nothing} label="Save correction" form="adjust" />}>
      <form id="adjust" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save.submit(); }}>
        <Segmented full label="Kind of change" value={f.mode} onChange={(mode) => set({ ...f, mode, reason: mode === "set" ? "count" : mode === "add" ? "found" : "damage" })} options={[{ value: "remove", label: "Take out" }, { value: "add", label: "Put in" }, { value: "set", label: "I counted" }]} />
        {several && <Field label="Where">{(x) => <Select {...x} value={place?.id} onChange={(e) => set({ ...f, locationId: e.target.value, batchId: "" })}>{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}
        {f.mode === "remove" && batches.length > 0 && <Field label="Which batch">{(x) => <Select {...x} value={f.batchId} onChange={(e) => set({ ...f, batchId: e.target.value, reason: (batches.find((b) => b.id === e.target.value)?.daysLeft ?? 0) < 0 ? "expired" : f.reason })}><option value="">{t("Whichever expires first")}</option>{batches.map((b) => <option key={b.id} value={b.id}>{[b.code, b.expiryDate ? expiry(b.daysLeft) : t("No expiry date"), qty(b.quantity, p.unit)].filter(Boolean).join(", ")}</option>)}</Select>}</Field>}
        <Field label={f.mode === "set" ? "Counted quantity" : "Quantity"} error={save.errors.quantity ?? save.errors[p.id]} hint={after !== null ? (tooMuch ? t("Only {qty} there", { qty: qty(batch?.quantity ?? here, p.unit) }) : t("Stock will be {qty}", { qty: qty(after, p.unit) })) : undefined}>{(x) => <NumberInput {...x} aria-invalid={tooMuch || undefined} autoFocus suffix={unit(p.unit, 2)} value={f.quantity} onChange={(v) => set({ ...f, quantity: v })} />}</Field>
        {f.mode === "add" && p.trackBatches && <div className="grid grid-cols-2 gap-4"><Field label="Expiry date" error={save.errors.expiryDate}>{(x) => <Input {...x} type="date" value={f.expiryDate} onChange={(e) => set({ ...f, expiryDate: e.target.value })} />}</Field><Field label="Batch number" optional error={save.errors.batchCode}>{(x) => <Input {...x} value={f.batchCode} onChange={(e) => set({ ...f, batchCode: e.target.value })} />}</Field></div>}
        <Field label="Reason">{(x) => <Select {...x} value={f.reason} onChange={(e) => set({ ...f, reason: e.target.value })}>{Object.entries(ADJUST_REASONS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</Select>}</Field>
        <Field label="Note" optional error={save.errors.note}>{(x) => <Input {...x} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />}</Field>
      </form>
    </Modal>
  );
}

export type Contact = { id: string; name: string; phone: string | null; email: string | null; address: string | null; gstin: string | null; notes: string | null; tag: string | null };
export function ContactForm({ kind, contact: c, name = "", onClose, onDone }: { kind: "customers" | "suppliers"; contact?: Contact; name?: string; onClose: () => void; onDone?: (c: Contact) => void }) {
  const { send, refresh } = useOrg(), one = kind === "customers" ? "customer" : "supplier";
  const [f, set] = useState({ name: c?.name ?? name, phone: c?.phone ?? "", email: c?.email ?? "", address: c?.address ?? "", gstin: c?.gstin ?? "", notes: c?.notes ?? "", tag: c?.tag ?? "" });
  const save = useSubmit(() => send(c ? `/${kind}/${c.id}` : `/${kind}`, f, c ? "PATCH" : "POST"), (r) => { toast.success(t(c ? "Saved {name}" : "Added {name}", { name: r.name })); void refresh(kind); onDone?.(r); onClose(); });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) }), e = save.errors;
  return (
    <Modal open side onClose={onClose} title={c ? `Edit ${one}` : `Add a ${one}`} footer={<Foot onClose={onClose} busy={save.busy} label={c ? "Save changes" : `Add ${one}`} form="contact" />}>
      <form id="contact" noValidate className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); ev.stopPropagation(); void save.submit(); }}>
        <Field label="Name" error={e.name}>{(x) => <Input {...x} autoFocus={!c} {...bind("name")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Phone" optional error={e.phone}>{(x) => <Input {...x} type="tel" {...bind("phone")} />}</Field><Field label="Email" optional error={e.email}>{(x) => <Input {...x} type="email" {...bind("email")} />}</Field></div>
        <Field label="Address" optional error={e.address}>{(x) => <Textarea {...x} rows={2} {...bind("address")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="GSTIN" optional error={e.gstin}>{(x) => <Input {...x} maxLength={15} className="uppercase" {...bind("gstin")} />}</Field><Field label="Group" optional error={e.tag} hint={kind === "customers" ? "Like Hotel or Retailer" : undefined}>{(x) => <Input {...x} {...bind("tag")} />}</Field></div>
        <Field label="Notes" optional error={e.notes}>{(x) => <Textarea {...x} {...bind("notes")} />}</Field>
      </form>
    </Modal>
  );
}

export function PaymentForm({ title, sub, due, path, topics, onClose, verb = "Record payment" }: { title: string; sub?: string; due: number; path: string; topics: string[]; onClose: () => void; verb?: string }) {
  const { send, refresh } = useOrg(), key = useRef(newKey());
  const [f, set] = useState({ amount: due as number | null, method: "upi" as PaymentMethod, reference: "" });
  const save = useSubmit(() => send(path, { ...f, amount: f.amount ?? undefined, idempotencyKey: key.current }), () => { toast.success(t("{amount} recorded", { amount: money(f.amount ?? 0) })); void refresh(...topics); onClose(); });
  return (
    <Modal open onClose={onClose} title={title} sub={sub} footer={<Foot onClose={onClose} busy={save.busy} disabled={!f.amount || f.amount > due} label={verb} form="pay" />}>
      <form id="pay" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save.submit(); }}>
        <Field label="Amount" error={save.errors.amount ?? (f.amount !== null && f.amount > due ? t("That is more than the {amount} due", { amount: money(due) }) : undefined)} hint={f.amount !== null && f.amount > due ? undefined : f.amount !== null && f.amount < due ? t("{amount} will still be due", { amount: money(due - f.amount) }) : t("{amount} is due", { amount: money(due) })}>{(x) => <MoneyInput {...x} autoFocus className="h-12 text-[1.25rem] font-semibold" value={f.amount} onChange={(v) => set({ ...f, amount: v })} />}</Field>
        <Segmented full label="Paid by" value={f.method} onChange={(method) => set({ ...f, method })} options={METHODS} />
        <Field label="Reference" optional error={save.errors.reference} hint="UPI or bank reference number">{(x) => <Input {...x} value={f.reference} onChange={(e) => set({ ...f, reference: e.target.value })} />}</Field>
      </form>
    </Modal>
  );
}

export type Expense = { id: string; category: string; amount: number; date: string; method: PaymentMethod; description: string | null; user?: string | null };
export function ExpenseForm({ expense: x, onClose }: { expense?: Expense; onClose: () => void }) {
  const { send, refresh } = useOrg();
  const [f, set] = useState({ category: x?.category ?? "", amount: (x?.amount ?? null) as number | null, date: x?.date ?? today(), method: x?.method ?? ("cash" as PaymentMethod), description: x?.description ?? "" });
  const save = useSubmit(() => send(x ? `/expenses/${x.id}` : "/expenses", { ...f, amount: f.amount ?? undefined }, x ? "PATCH" : "POST"), () => { toast.success(x ? t("Expense saved") : t("{amount} added to {name}", { amount: money(f.amount ?? 0), name: t(f.category) })); void refresh("expenses", "reports"); onClose(); });
  return (
    <Modal open onClose={onClose} title={x ? "Edit expense" : "Add an expense"} footer={<Foot onClose={onClose} busy={save.busy} label={x ? "Save changes" : "Add expense"} form="expense" />}>
      <form id="expense" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save.submit(); }}>
        <Field label="Amount" error={save.errors.amount}>{(p) => <MoneyInput {...p} autoFocus className="h-12 text-[1.25rem] font-semibold" value={f.amount} onChange={(v) => set({ ...f, amount: v })} />}</Field>
        <div className="grid grid-cols-2 gap-4"><Field label="Category" error={save.errors.category}>{(p) => <Select {...p} value={f.category} onChange={(e) => set({ ...f, category: e.target.value })}><option value="" disabled>{t("Choose one")}</option>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}</Select>}</Field><Field label="Date" error={save.errors.date}>{(p) => <Input {...p} type="date" max={today()} value={f.date} onChange={(e) => set({ ...f, date: e.target.value })} />}</Field></div>
        <Segmented full label="Paid by" value={f.method} onChange={(method) => set({ ...f, method })} options={METHODS} />
        <Field label="What was it for?" optional error={save.errors.description}>{(p) => <Input {...p} value={f.description} onChange={(e) => set({ ...f, description: e.target.value })} />}</Field>
      </form>
    </Modal>
  );
}
