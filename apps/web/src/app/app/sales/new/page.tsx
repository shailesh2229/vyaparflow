"use client";
import { calcInvoice, isWhole, type PaymentMethod } from "@vyapar/shared";
import { AnimatePresence, motion } from "motion/react";
import { Check, MapPin, MessageCircle, Minus, Package, Plus, Printer, Search, ShoppingCart, Trash2, TriangleAlert, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Chips } from "@/components/chips";
import { ContactPick, type Picked } from "@/components/customer-pick";
import { METHODS, type ProductRow } from "@/components/forms";
import { ScanButton } from "@/components/scanner";
import { SharePdf } from "@/components/share-pdf";
import { btn, Button, Empty, Failed, Field, Input, Kbd, LinkButton, MoneyInput, NumberInput, Segmented, Select, Skeleton } from "@/components/ui";
import { newKey } from "@/lib/api";
import { cn } from "@/lib/cn";
import { addDays, plural, price as money, qty, tag, today, unit } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { t } from "@/lib/i18n";
import { typing, useKeyboard } from "@/lib/keyboard";
import { useData, useOrg } from "@/lib/org";
import { useCounter } from "@/lib/places";
import { whatsapp } from "@/lib/share";

/** Choosing "Part paid" adds a field below, which a short screen would otherwise leave out of sight. */
const intoView = (el: HTMLElement | null) => { el?.scrollIntoView({ block: "nearest" }); };
type Line = { p: Pick<ProductRow, "id" | "name" | "unit" | "stock" | "here" | "taxBps">; quantity: number | null; unitPrice: number | null };
const STEP: Record<string, number> = { kg: 0.25, litre: 0.5, metre: 0.5 };

export default function NewSale() {
  const { org, send, refresh, get, href } = useOrg(), router = useRouter(), edit = useSearchParams().get("draft");
  const [text, setText] = useState(""), [q, setQ] = useState(""), [cat, setCat] = useState(""), [lines, setLines] = useState<Line[]>([]), [customer, setCustomer] = useState<Picked | null>(null);
  const [discount, setDiscount] = useState<number | null>(null), [method, setMethod] = useState<PaymentMethod>("upi"), [mode, setMode] = useState<"full" | "part" | "credit">("full"), [part, setPart] = useState<number | null>(null), [dueDate, setDue] = useState(addDays(today(), 14)), [notes, setNotes] = useState("");
  const [sheet, setSheet] = useState(false), [done, setDone] = useState<any>(null), [ready, setReady] = useState(!edit), [hot, setHot] = useState<string | null>(null);
  const kb = useKeyboard(), search = useRef<HTMLInputElement>(null), shelf = useRef<HTMLDivElement>(null), key = useRef(newKey());
  useEffect(() => { if (typing()) search.current?.focus(); }, []);
  useEffect(() => { const id = setTimeout(() => setQ(text.trim()), 140); return () => clearTimeout(id); }, [text]);
  const { places, several, place, choose } = useCounter(), at = place ? `&location=${place.id}` : "";
  const list = useData<{ rows: ProductRow[]; categories: string[]; total: number }>("products", `/products?pageSize=60&q=${encodeURIComponent(q)}&category=${encodeURIComponent(cat)}${at}`, !!place);
  // Stock for what is on the bill, kept live: if another counter sells the last packet, this bill says so before anyone pays.
  const ids = lines.map((l) => l.p.id).sort().join(), live = useData<{ rows: ProductRow[] }>("products", `/products?pageSize=100&ids=${ids}${at}`, !!place && !!ids);
  const levels = useMemo(() => new Map([...(list.data?.rows ?? []), ...(live.data?.rows ?? [])].map((p) => [p.id, p.here ?? p.stock])), [list.data, live.data]);
  const left = (p: Line["p"]) => levels.get(p.id) ?? p.here ?? p.stock;
  const calc = useMemo(() => calcInvoice(lines.map((l) => ({ quantity: l.quantity ?? 0, unitPrice: l.unitPrice ?? 0, taxBps: l.p.taxBps })), discount ?? 0, org.taxInclusive), [lines, discount, org.taxInclusive]);

  useEffect(() => { if (!edit) return; get(`/invoices/${edit}`).then(async (i) => {
    if (i.status !== "draft") return router.replace(`/app/sales/${edit}`);
    const found = await Promise.all(i.items.map((x: any) => get(`/products/${x.productId}`)));
    setLines(i.items.map((x: any, n: number) => ({ p: found[n], quantity: x.quantity, unitPrice: x.unitPrice }))); setCustomer(i.customer); setDiscount(i.discount || null); setNotes(i.notes ?? ""); setReady(true);
  }).catch((e) => { toast.error(e.message); router.replace("/app/sales"); }); }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (p: ProductRow) => {
    const have = lines.find((l) => l.p.id === p.id)?.quantity ?? 0;
    const max = left(p);
    if (have >= max) return void toast.error(max <= 0 ? t("{name} is out of stock", { name: p.name }) : t("Only {qty} of {name} left", { qty: qty(max, p.unit), name: p.name }));
    setLines((ls) => (ls.some((l) => l.p.id === p.id) ? ls.map((l) => (l.p.id === p.id ? { ...l, quantity: Math.min(max, (l.quantity ?? 0) + 1) } : l)) : [...ls, { p, quantity: Math.min(1, max), unitPrice: p.sellingPrice }]));
    setHot(p.id); setTimeout(() => setHot(null), 450);
  };
  /** The categories stay on screen while the shelf scrolls, so a new one has to start from its first product. */
  const pickCategory = (c: string) => { setCat(c); const top = shelf.current?.getBoundingClientRect().top ?? 0; if (top < 120) scrollTo({ top: Math.max(0, scrollY + top - 128) }); };
  const patch = (id: string, v: Partial<Line>) => setLines((ls) => ls.map((l) => (l.p.id === id ? { ...l, ...v } : l)));
  const drop = (id: string) => setLines((ls) => ls.filter((l) => l.p.id !== id));
  /** A scanner types the code and presses Enter, so Enter looks for an exact code before falling back to the top match. */
  const enter = async (code = text.trim()) => {
    if (!code) return;
    const r = await get<{ rows: ProductRow[] }>(`/products?pageSize=5&q=${encodeURIComponent(code)}${at}`).catch(() => null);
    const hit = r?.rows.find((p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase()) ?? r?.rows[0];
    if (!hit) return void toast.error(t("Nothing matches “{q}”", { q: code }));
    add(hit); setText(""); setQ("");
  };

  const body = (finalize: boolean) => {
    const pay = mode === "full" ? { amount: calc.total, method } : mode === "part" && part ? { amount: part, method } : null;
    const base = { customerId: customer?.id ?? null, locationId: place?.id ?? null, issueDate: today(), dueDate: mode === "full" || !finalize ? null : dueDate || null, discount: discount ?? 0, notes, items: lines.map((l) => ({ productId: l.p.id, quantity: l.quantity ?? 0, unitPrice: l.unitPrice ?? 0 })) };
    return { base, pay: pay && pay.amount > 0 ? pay : null };
  };
  const save = useSubmit(async (finalize: boolean) => {
    const { base, pay } = body(finalize);
    if (!edit) return send("/invoices", { ...base, finalize, payment: finalize ? pay : null, idempotencyKey: key.current });
    const d = await send(`/invoices/${edit}`, base, "PATCH");
    return finalize ? send(`/invoices/${edit}/finalize`, { payment: pay }) : d;
  }, (r) => { void refresh("products", "invoices", "customers", "reports", "notifications"); if (r.status === "draft") { toast.success(t("Draft saved")); router.push("/app/sales?filter=draft"); } else { setDone(r); setSheet(false); } });
  const reset = () => { setLines([]); setCustomer(null); setDiscount(null); setMode("full"); setPart(null); setNotes(""); setDone(null); save.clear(); key.current = newKey(); if (edit) router.replace("/app/sales/new"); setTimeout(() => typing() && search.current?.focus(), 50); };
  // A changed bill is a new request; only an identical retry may reuse the key.
  useEffect(() => { key.current = newKey(); }, [lines, customer, discount, mode, part, method, dueDate, notes, place?.id]);
  /** What is wrong with one line, if anything. The server checks all of this again. */
  const fault = (l: Line) => { const max = left(l.p); return !l.quantity ? t("Enter a quantity") : isWhole(l.p.unit) && !Number.isInteger(l.quantity) ? t("Whole {unit} only", { unit: unit(l.p.unit, 2) }) : l.quantity > max ? (max <= 0 ? t("None left") : t("Only {qty} left", { qty: qty(max, l.p.unit) })) : l.unitPrice === null ? t("Enter a price") : null; };
  const bad = lines.find(fault), over = (discount ?? 0) > calc.subtotal;
  const problem = !lines.length ? t("Add a product to start the bill") : bad ? `${bad.p.name}: ${fault(bad)}` : over ? t("The discount is more than the bill") : mode !== "full" && !customer ? t("Choose who is buying on credit") : mode === "part" && !part ? t("Enter how much was paid now") : mode === "part" && part! >= calc.total ? t("That covers the whole bill. Choose Paid in full.") : null;
  const blocked = !!problem;
  /** What is handed over now, and what goes on the khata. The same split the server will save. */
  const paidNow = mode === "full" ? calc.total : mode === "part" ? Math.min(part ?? 0, calc.total) : 0, owed = calc.total - paidNow;
  const act = useRef(() => {}); act.current = () => { if (done) reset(); else if (!blocked) void save.submit(true); };
  useEffect(() => { const k = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); act.current(); }
    else if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); search.current?.focus(); }
  }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);

  if (done) return (
    <div className="mx-auto max-w-md pt-6 text-center sm:pt-14" role="status">
      <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 340, damping: 20 }} className="mx-auto grid size-16 place-items-center rounded-full bg-good text-white"><Check className="size-8" strokeWidth={3} /></motion.span>
      <h1 className="mt-5 text-[2.25rem]">{t("{amount} billed", { amount: money(done.total) })}</h1>
      <p className="mt-1.5 text-ink-2">{done.number}, {done.customerName ?? t("Walk-in customer")}.{done.due > 0 && <> <strong className="font-semibold text-bad">{money(done.due)}</strong> {t("added to their khata.")}</>}</p>
      <div className="mt-8 grid gap-2"><Button size="lg" variant="accent" onClick={reset} autoFocus><Plus />Next sale</Button>
        <div className="grid grid-cols-2 gap-2"><a href={href(`/invoices/${done.id}/pdf`)} target="_blank" rel="noreferrer" className={btn({ variant: "outline", size: "lg" })}><Printer />{t("Print")}</a><a href={whatsapp({ ...done, business: org.name, phone: customer?.phone })} target="_blank" rel="noreferrer" className={btn({ variant: "outline", size: "lg" })}><MessageCircle />{t("WhatsApp")}</a></div>
        <SharePdf path={href(`/invoices/${done.id}/pdf`)} name={done.number} />
        <LinkButton href={`/app/sales/${done.id}`} variant="ghost">Open this bill</LinkButton></div>
    </div>
  );

  /** Drawn twice, beside the shelf and as the phone's sheet, so each copy needs ids of its own. */
  const bill = (at: "side" | "sheet") => (
    <div className="flex min-h-0 flex-1 flex-col">
     {/* On a phone or a short laptop screen everything above the button scrolls together, so the button is always in reach. On a tall screen only the items do. */}
     <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain tall:contents">
      <div className="border-b border-rule p-4"><ContactPick kind="customers" value={customer} onChange={setCustomer} empty={t("Walk-in customer")} error={save.errors.customerId ?? (mode !== "full" && !customer ? t("Choose who is buying on credit") : undefined)} /></div>
      <div className="min-h-32 tall:flex-1 tall:overflow-y-auto">
        {!lines.length && <Empty icon={<ShoppingCart />} title="The bill is empty">Tap a product, or scan its barcode.</Empty>}
        <ul><AnimatePresence initial={false}>{lines.map((l) => { const wrong = fault(l), max = left(l.p), step = STEP[l.p.unit] ?? 1; return (
          <motion.li key={l.p.id} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }} className={cn("overflow-hidden border-b border-rule transition-colors duration-300", hot === l.p.id && "bg-marigold/15")}>
            <div className="px-4 py-3"><div className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{l.p.name}</span><button type="button" aria-label={t("Remove {name}", { name: l.p.name })} onClick={() => drop(l.p.id)} className="-mr-1.5 -mt-1 grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-bad-wash hover:text-bad"><Trash2 className="size-4" /></button></div>
              <div className="mt-2 flex items-center gap-2"><div className="flex items-center"><button type="button" aria-label={t("Less {name}", { name: l.p.name })} onClick={() => { const n = Math.round(((l.quantity ?? 0) - step) * 1000) / 1000; n > 0 ? patch(l.p.id, { quantity: n }) : drop(l.p.id); }} className={btn({ variant: "outline", size: "icon" }, "rounded-r-none")}><Minus /></button><NumberInput aria-label={t("Quantity of {name}", { name: l.p.name })} aria-invalid={!!wrong && l.unitPrice !== null || undefined} decimals={isWhole(l.p.unit) ? 0 : 3} value={l.quantity} onChange={(v) => patch(l.p.id, { quantity: v })} className="h-9 w-16 rounded-none px-1 text-center font-semibold" /><button type="button" aria-label={t("More {name}", { name: l.p.name })} disabled={(l.quantity ?? 0) >= max} onClick={() => patch(l.p.id, { quantity: Math.min(max, Math.round(((l.quantity ?? 0) + step) * 1000) / 1000) })} className={btn({ variant: "outline", size: "icon" }, "rounded-l-none")}><Plus /></button></div>
                <span className="text-[0.875rem] text-ink-2">{unit(l.p.unit, l.quantity ?? 1)} ×</span><span className="w-24"><MoneyInput aria-label={t("Price of {name}", { name: l.p.name })} aria-invalid={l.unitPrice === null || undefined} value={l.unitPrice} onChange={(v) => patch(l.p.id, { unitPrice: v })} className="h-9 pr-2" /></span><span className="tnum ml-auto font-semibold">{money(calcInvoice([{ quantity: l.quantity ?? 0, unitPrice: l.unitPrice ?? 0, taxBps: 0 }]).subtotal)}</span></div>
              {(wrong || save.errors[l.p.id]) && <p className="mt-1.5 text-[0.875rem] font-medium text-bad">{wrong ?? save.errors[l.p.id]}</p>}</div>
          </motion.li>); })}</AnimatePresence></ul>
      </div>
      <div className="border-t border-rule bg-wash p-4 tall:pb-3">
        <dl className="space-y-1.5 text-ink-2"><div className="flex justify-between"><dt>{t("Subtotal")}</dt><dd className="tnum">{money(calc.subtotal)}</dd></div>
          <div className="flex items-center justify-between"><dt><label htmlFor={`${at}-disc`}>{t("Discount")}</label></dt><dd className="w-28"><MoneyInput id={`${at}-disc`} value={discount} onChange={setDiscount} aria-invalid={over || undefined} className="h-8 text-right" placeholder="0" /></dd></div>
          {calc.tax > 0 && <div className="flex justify-between"><dt>{org.taxInclusive ? t("Tax, included") : t("Tax")}</dt><dd className="tnum">{money(calc.tax)}</dd></div>}
          <div className="flex items-baseline justify-between border-t border-rule-2 pt-2 text-ink"><dt className="font-semibold">{t("Total")}</dt><dd className="text-[1.75rem] font-bold leading-none tracking-tight [font-stretch:88%]">{money(calc.total)}</dd></div></dl>
        <div className="mt-4 space-y-3"><Segmented full label="Payment" value={mode} onChange={setMode} options={[{ value: "full", label: "Paid in full" }, { value: "part", label: "Part paid" }, { value: "credit", label: "On credit" }]} />
          {mode !== "credit" && <Segmented full label="Paid by" value={method} onChange={setMethod} options={METHODS} />}
          {mode !== "full" && <div ref={intoView} className="grid grid-cols-2 gap-3">{mode === "part" && <Field label="Paid now" error={save.errors.amount}>{(x) => <MoneyInput {...x} value={part} onChange={setPart} />}</Field>}<Field label="Rest due by" error={save.errors.dueDate}>{(x) => <Input {...x} type="date" min={today()} value={dueDate} onChange={(e) => setDue(e.target.value)} />}</Field></div>}
          <div className="flex items-center gap-2"><Input aria-label={t("Note on the bill")} placeholder="Add a note" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-9 flex-1" /><Button variant="ghost" size="sm" disabled={!lines.length || lines.some((l) => !l.quantity || l.unitPrice === null) || over || save.busy} onClick={() => void save.submit(false)}>Save as draft</Button></div></div>
      </div>
     </div>
      <div className={cn("space-y-3 border-t border-rule bg-wash px-4 py-3 lg:rounded-b-xl tall:border-0 tall:pb-4 tall:pt-0", !kb.bottom && "max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))]")}>
          {problem && lines.length > 0 && <p id={`${at}-why`} role="status" className="flex items-start gap-2 rounded-lg bg-warn-wash px-3 py-2 text-[0.875rem] font-medium text-warn"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{problem}</p>}
          {mode !== "full" && lines.length > 0 && <dl aria-label={t("What will be saved")} className="space-y-0.5 text-[0.9375rem] text-ink-2">{[["Invoice total", calc.total], ["Paid now", paidNow], ["Remaining balance", owed]].map(([k, v], i) => <div key={k} className={cn("flex justify-between gap-4", i === 2 ? "font-semibold text-ink" : "[@media(max-height:32rem)]:hidden")}><dt>{t(String(k))}</dt><dd className="tnum">{money(Number(v))}</dd></div>)}</dl>}
          <Button size="lg" className="w-full justify-between" aria-describedby={problem && lines.length ? `${at}-why` : undefined} disabled={blocked} busy={save.busy} onClick={() => void save.submit(true)}><span>{mode === "full" ? t("Take payment") : lines.length ? t("Save {amount} to Khata", { amount: money(owed) }) : t("Save to Khata")}</span><span className="flex items-center gap-3">{mode === "full" && money(calc.total)}<span className="hidden lg:inline"><Kbd>⌘ ↵</Kbd></span></span></Button>
      </div>
    </div>
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-[1.75rem]">{edit ? t("Finish the draft") : t("New sale")}</h1>
          {several && place && <label className="flex items-center gap-2 text-[0.875rem] text-ink-2"><MapPin className="size-4" aria-hidden />{t("Sell from")}<Select className="h-9 w-auto font-medium" value={place.id} onChange={(e) => choose(e.target.value)}>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>}</div>
        <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" /><input ref={search} type="search" enterKeyHint="go" aria-label={t("Search or scan a product")} placeholder={t("Search or scan a product")} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void enter(); } }} className="h-13 w-full rounded-xl bg-page pl-12 pr-24 text-[1.0625rem] shadow-[inset_0_0_0_1px_var(--color-rule-2)] placeholder:text-ink-3 focus:shadow-[inset_0_0_0_2px_var(--color-ink)] focus:outline-none" /><span className="absolute right-14 top-1/2 hidden -translate-y-1/2 text-ink-2 sm:block"><Kbd>↵ {t("adds")}</Kbd></span><ScanButton keepOpen onScan={(c) => void enter(c)} className="absolute right-2 top-1/2 -translate-y-1/2" /></div>
        {(list.data?.categories.length ?? 0) > 1 && <Chips label={t("Category")} value={cat} onChange={pickCategory} options={["", ...list.data!.categories].map((c) => ({ value: c, label: c || t("All") }))} className="mt-2 max-lg:sticky max-lg:top-14 max-lg:z-10 max-lg:-mx-4 max-lg:bg-desk max-lg:px-4 max-lg:py-2" />}
        <div ref={shelf} className="mt-2 lg:mt-4">
          {list.error && !list.data ? <Failed error={list.error} retry={() => void list.refetch()} /> : !list.data || !ready ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 min-[85rem]:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
            : !list.data.rows.length ? <Empty icon={<Package />} title={q ? t("Nothing matches “{q}”", { q }) : "No products yet"} action={!q && <LinkButton href="/app/products?add=1">Add a product</LinkButton>}>{q ? "Try part of the name, the SKU or the barcode." : "Add what you sell, then come back to bill it."}</Empty>
            : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 min-[85rem]:grid-cols-4">{list.data.rows.map((p) => { const n = lines.find((l) => l.p.id === p.id)?.quantity, have = p.here ?? p.stock, out = have <= 0; return <li key={p.id}><button type="button" disabled={out} onClick={() => add(p)} className={cn("relative flex h-full min-h-28 w-full flex-col justify-between gap-1.5 rounded-xl bg-page p-3.5 text-left shadow-[inset_0_0_0_1px_var(--color-rule)] transition-[box-shadow,transform] hover:shadow-[inset_0_0_0_2px_var(--color-ink)] active:scale-[0.98] disabled:bg-transparent disabled:text-ink-3 disabled:hover:shadow-[inset_0_0_0_1px_var(--color-rule)]", n && "shadow-[inset_0_0_0_2px_var(--color-marigold-deep)]")}>
              {!!n && <span className="absolute -right-1.5 -top-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-marigold px-1.5 text-[0.8125rem] font-bold text-on-accent">{qty(n)}</span>}
              <span className="line-clamp-2 font-semibold leading-snug">{p.name}</span><span className="flex flex-wrap items-end justify-between gap-x-2"><span className="whitespace-nowrap font-semibold">{tag(p.sellingPrice)}<span className="font-normal text-ink-2">/{unit(p.unit)}</span></span><span className="ml-auto whitespace-nowrap text-right text-[0.8125rem] leading-snug"><span className={cn(out ? "font-semibold text-bad" : have <= p.minStock ? "font-semibold text-warn" : "text-ink-2")}>{out ? (p.stock > 0 ? t("None here") : t("Out")) : t(several ? "{n} here" : "{n} left", { n: qty(have) })}</span>{several && p.stock > have && <span className="block text-ink-2">{t("{n} in all", { n: qty(p.stock) })}</span>}</span></span></button></li>; })}</ul>}
          {list.data && list.data.total > 60 && <p className="mt-4 text-center text-ink-2">{t("Showing 60 of {n}. Search to find the rest.", { n: list.data.total })}</p>}
        </div>
      </section>
      <aside aria-label={t("Bill")} className="sticky top-20 hidden max-h-[calc(100dvh-9.25rem)] flex-col rounded-xl bg-page shadow-[0_0_0_1px_var(--color-rule)] lg:flex">{bill("side")}</aside>
      <div style={{ bottom: kb.bottom }} className={cn("fixed inset-x-0 z-20 border-t border-rule bg-page p-3 lg:hidden", !kb.bottom && "pb-[max(0.75rem,env(safe-area-inset-bottom))]")}><Button size="lg" variant="accent" className="w-full justify-between" disabled={!lines.length} onClick={() => setSheet(true)}><span>{lines.length ? plural(lines.length, "item") : t("Tap a product to start")}</span>{lines.length > 0 && <span>{t("View bill")}, {money(calc.total)}</span>}</Button></div>
      <AnimatePresence>{sheet && <motion.div initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} role="dialog" aria-modal aria-label={t("Bill")} style={{ top: kb.top, bottom: kb.bottom }} className="fixed inset-x-0 z-40 flex flex-col bg-page lg:hidden"><div className="flex items-center justify-between border-b border-rule px-4 py-2"><h2 className="text-[1.25rem]">{t("Bill")}</h2><Button variant="ghost" size="icon" aria-label="Back to products" onClick={() => setSheet(false)}><X /></Button></div>{bill("sheet")}</motion.div>}</AnimatePresence>
    </div>
  );
}
