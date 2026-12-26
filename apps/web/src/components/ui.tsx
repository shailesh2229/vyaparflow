"use client";
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Info, Loader2, Lock, RefreshCw, Search, X } from "lucide-react";
import Link from "next/link";
import { Dialog as D, DropdownMenu as M, Popover as P } from "radix-ui";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { change, money, moneyRound, time } from "@/lib/format";
import { t, tr } from "@/lib/i18n";

/* ---------- Buttons ---------- */
const VARIANT = {
  primary: "bg-solid text-on-solid hover:bg-solid-2",
  accent: "bg-marigold text-on-accent hover:bg-[#ffba36] active:bg-marigold-deep",
  outline: "bg-page text-ink shadow-[inset_0_0_0_1px_var(--color-rule-2)] hover:bg-wash active:bg-desk",
  ghost: "text-ink-2 hover:bg-ink/6 hover:text-ink active:bg-ink/10",
  danger: "bg-page text-bad shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-bad)_38%,transparent)] hover:bg-bad-wash",
};
const SIZE = { sm: "h-8 px-3 text-[0.875rem] gap-1.5 rounded-md", md: "h-10 px-4 gap-2 rounded-lg", lg: "h-12 px-5 text-[1.0625rem] gap-2 rounded-lg", icon: "size-9 rounded-lg" };
export type BtnLook = { variant?: keyof typeof VARIANT; size?: keyof typeof SIZE };
export const btn = ({ variant = "primary", size = "md" }: BtnLook = {}, className?: string) =>
  cn("inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold transition-colors duration-150 disabled:opacity-50 [&_svg]:size-[1.15em] [&_svg]:shrink-0", VARIANT[variant], SIZE[size], className);
export function Button({ variant, size, busy, className, children, ...p }: ComponentProps<"button"> & BtnLook & { busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={btn({ variant, size }, className)}>{busy && <Loader2 className="animate-spin" />}{tr(children)}</button>;
}
export function LinkButton({ variant, size, className, children, ...p }: ComponentProps<typeof Link> & BtnLook) { return <Link {...p} className={btn({ variant, size }, className)}>{tr(children)}</Link>; }

/* ---------- Form fields ---------- */
const control = "w-full rounded-lg bg-page px-3 h-10 text-ink shadow-[inset_0_0_0_1px_var(--color-rule-2)] transition-shadow placeholder:text-ink-3 hover:shadow-[inset_0_0_0_1px_var(--color-ink-3)] focus:shadow-[inset_0_0_0_2px_var(--color-ink)] focus:outline-none aria-invalid:shadow-[inset_0_0_0_2px_var(--color-bad)] disabled:bg-wash disabled:text-ink-3";
export function Field({ label, hint, error, optional, className, children }: { label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; className?: string; children: (p: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId(), note = error ?? hint;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 flex items-baseline justify-between text-[0.875rem] font-medium">{tr(label)}{optional && <span className="font-normal text-ink-3">{t("Optional")}</span>}</label>
      {children({ id, ...(error ? { "aria-invalid": true as const } : {}), ...(note ? { "aria-describedby": `${id}-n` } : {}) })}
      {note && <p id={`${id}-n`} className={cn("mt-1.5 text-[0.8125rem] leading-snug", error ? "font-medium text-bad" : "text-ink-2")}>{tr(note)}</p>}
    </div>
  );
}
export function Input({ className, ...p }: ComponentProps<"input">) { return <input {...p} placeholder={p.placeholder && t(p.placeholder)} className={cn(control, className)} />; }
export function Textarea({ className, ...p }: ComponentProps<"textarea">) { return <textarea rows={3} {...p} className={cn(control, "h-auto resize-y py-2", className)} />; }
export function Select({ className, children, ...p }: ComponentProps<"select">) {
  return <select {...p} className={cn(control, "select-caret pr-8", className)}>{children}</select>;
}
/** Holds what was typed, so "12." and "0.0" survive while the parsed number flows up. */
export function NumberInput({ value, onChange, scale = 1, prefix, suffix, className, decimals = 3, ...p }: Omit<ComponentProps<"input">, "value" | "onChange" | "prefix"> & { value: number | null; onChange: (v: number | null) => void; scale?: number; prefix?: string; suffix?: string; decimals?: number }) {
  const show = (v: number | null) => (v === null ? "" : String(v / scale));
  const parse = (s: string) => { const c = s.replace(/[,\s₹]/g, ""); return c === "" || c === "." ? null : Math.round(Number(c) * scale * 1000) / 1000; };
  const [text, setText] = useState(show(value));
  useEffect(() => { setText((t) => (parse(t) === value ? t : show(value))); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = new RegExp(`^[\\d,\\s₹]*(\\.\\d{0,${decimals}})?$`);
  return (
    <span className="relative block">
      {prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3">{prefix}</span>}
      <input {...p} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => { if (!ok.test(e.target.value)) return; setText(e.target.value); onChange(parse(e.target.value)); }} className={cn(control, "tnum", prefix && "pl-7", suffix && "pr-14", className)} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[0.875rem] text-ink-3">{suffix}</span>}
    </span>
  );
}
export const MoneyInput = (p: Omit<ComponentProps<typeof NumberInput>, "scale" | "prefix" | "decimals">) => <NumberInput {...p} scale={100} prefix="₹" decimals={2} />;
export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="mt-0.5 flex h-6 w-10 shrink-0 items-center rounded-full bg-rule-2 p-0.5 transition-colors peer-checked:bg-good peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-info peer-checked:[&>i]:translate-x-4"><i className="size-5 rounded-full bg-white shadow transition-transform" /></span>
      <span><span className="font-medium">{t(label)}</span>{hint && <span className="block text-[0.875rem] text-ink-2">{t(hint)}</span>}</span>
    </label>
  );
}
export function Segmented<T extends string>({ value, onChange, options, label, className, full }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string; full?: boolean }) {
  return (
    <div role="radiogroup" aria-label={t(label)} className={cn("no-bar flex max-w-full gap-0.5 overflow-x-auto rounded-lg bg-ink/7 p-0.5", full ? "w-full" : "w-fit", className)}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={cn("h-8 whitespace-nowrap rounded-[7px] px-3 text-[0.875rem] font-medium text-ink-2 transition-colors hover:text-ink focus-visible:outline-offset-[-2px]", full && "flex-1", value === o.value && "bg-page text-ink shadow-sm dark:bg-rule-2")}>{tr(o.label)}</button>)}
    </div>
  );
}
export function SearchBox({ value, onChange, placeholder, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string; autoFocus?: boolean }) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange); latest.current = onChange;
  useEffect(() => { if (text === value) return; const id = setTimeout(() => latest.current(text), 220); return () => clearTimeout(id); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className={cn("relative block", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <input type="search" aria-label={t(placeholder)} placeholder={t(placeholder)} autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} className={cn(control, "pl-9 pr-9")} />
      {text && <button type="button" aria-label={t("Clear search")} onClick={() => setText("")} className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-desk hover:text-ink"><X className="size-4" /></button>}
    </span>
  );
}

/* ---------- Status ---------- */
const TONE = { neutral: "bg-ink/7 text-ink-2", good: "bg-good-wash text-good", warn: "bg-warn-wash text-warn", bad: "bg-bad-wash text-bad", info: "bg-info-wash text-info" };
export type Tone = keyof typeof TONE;
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => <span className={cn("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[0.8125rem] font-semibold", TONE[tone])}>{tr(children)}</span>;
export function Delta({ now, before, upIsGood = true, note }: { now: number; before: number; upIsGood?: boolean; note?: string }) {
  const c = change(now, before);
  if (c === null) return note ? <span className="text-[0.8125rem] text-ink-3">{before < 0 ? `${moneyRound(before)} ${note.replace(/^vs /, "in ")}` : t("No earlier figure")}</span> : null;
  const Icon = c >= 0 ? ArrowUp : ArrowDown;
  return <span className={cn("inline-flex items-center gap-1 text-[0.8125rem] font-medium", c === 0 ? "text-ink-2" : c > 0 === upIsGood ? "text-good" : "text-bad")}>{c !== 0 && <Icon className="size-3.5" strokeWidth={2.5} aria-label={c > 0 ? t("Up") : t("Down")} />}{Math.abs(c)}%{note && <span className="font-normal text-ink-3">{note}</span>}</span>;
}

/* ---------- Layout ---------- */
export function PageHead({ title, sub, back, children }: { title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {back && <Link href={back.href} className="-ml-1 mb-2 inline-flex items-center gap-0.5 rounded text-[0.875rem] font-medium text-ink-2 hover:text-ink"><ChevronLeft className="size-4" />{t(back.label)}</Link>}
        <h1 className="text-[1.75rem]">{tr(title)}</h1>
        {sub && <p className="mt-1 text-ink-2">{tr(sub)}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
export const Panel = ({ className, ...p }: ComponentProps<"section">) => <section {...p} className={cn("rounded-xl bg-page shadow-[0_0_0_1px_var(--color-rule)]", className)} />;
export const PanelHead = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3"><div><h2 className="text-[1.0625rem]">{tr(title)}</h2>{sub && <p className="mt-0.5 text-[0.875rem] text-ink-2">{tr(sub)}</p>}</div>{children}</div>;
/** Figures set side by side on one ruled strip, like the totals line of a ledger. */
export function Figures({ items, className }: { items: { label: string; value: ReactNode; note?: ReactNode; tone?: "bad" }[]; className?: string }) {
  return (
    <Panel className={cn("mb-5 grid grid-cols-2 overflow-hidden lg:flex", className)}>
      {items.map((i) => <div key={i.label} className="min-w-0 flex-1 border-rule px-5 py-4 shadow-[-1px_-1px_0_var(--color-rule)]"><p className="text-[0.875rem] text-ink-2">{t(i.label)}</p><p className={cn("mt-1 text-[1.5rem] font-[650] leading-tight tracking-tight [font-stretch:90%]", i.tone === "bad" && "text-bad")}>{i.value}</p>{i.note && <p className="mt-1 text-[0.8125rem] text-ink-2">{tr(i.note)}</p>}</div>)}
    </Panel>
  );
}
export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-14 text-center">{icon && <div className="mb-4 grid size-12 place-items-center rounded-full bg-desk text-ink-2 [&_svg]:size-5">{icon}</div>}<h3 className="text-[1.125rem]">{t(title)}</h3>{children && <p className="mt-1.5 max-w-sm text-ink-2">{tr(children)}</p>}{action && <div className="mt-5">{action}</div>}</div>;
}
export function Failed({ error, retry }: { error: unknown; retry?: () => void }) {
  const e = error as ApiError, missing = e?.status === 404, plan = e?.status === 402;
  return <Empty icon={plan ? <Lock /> : <AlertTriangle />} title={missing ? "Not found" : plan ? "Not in your plan" : e?.status === 403 ? "Your role can't open this" : "This didn't load"} action={plan ? <LinkButton href="/app/settings/billing">See plans</LinkButton> : missing || e?.status === 403 ? <LinkButton href="/app" variant="outline">Go to Home</LinkButton> : retry && <Button variant="outline" onClick={retry}>Try again</Button>}>{e?.message && t(e.message)}</Empty>;
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4", className)} />;
export const Loading = ({ rows = 6 }: { rows?: number }) => <div role="status" aria-label={t("Loading")} className="space-y-5 p-5">{Array.from({ length: rows }, (_, i) => <div key={i} className="flex gap-6"><Skeleton className="h-4 flex-1" /><Skeleton className="w-24" /><Skeleton className="w-20" /></div>)}</div>;

/** The shape of a page that is still loading: heading, figures, then a table or two columns. */
export const PageLoading = ({ side }: { side?: boolean }) => (
  <div aria-busy>
    <Skeleton className="mb-3 h-4 w-24" /><Skeleton className="mb-7 h-8 w-64 max-w-full" />
    {!side && <Panel className="mb-5 grid grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((n) => <div key={n} className="space-y-3 px-5 py-4"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-6 w-28" /></div>)}</Panel>}
    <div className={cn("grid items-start gap-5", side && "lg:grid-cols-[minmax(0,1fr)_21rem]")}><Panel><Loading rows={7} /></Panel>{side && <Panel><Loading rows={4} /></Panel>}</div>
  </div>
);
/** Says how fresh the figures are, and fetches new ones on request. */
export function Updated({ at, busy, refresh, className }: { at: number; busy: boolean; refresh: () => void; className?: string }) {
  return <button type="button" onClick={refresh} disabled={busy} className={cn("inline-flex h-8 items-center gap-2 rounded-md px-2 text-[0.8125rem] text-ink-2 transition-colors hover:bg-ink/6 hover:text-ink", className)}><RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden /><span aria-live="polite">{busy ? t("Refreshing…") : at ? t("Updated {time}", { time: time(new Date(at).toISOString()) }) : ""}</span><span className="sr-only">{t("Refresh")}</span></button>;
}

/* ---------- Tables ---------- */
export type Col<R> = { key: string; label: ReactNode; sort?: string; num?: boolean; hide?: "sm" | "md" | "lg"; className?: string; cell: (r: R) => ReactNode };
const HIDE = { sm: "max-sm:hidden", md: "max-md:hidden", lg: "max-lg:hidden" };
export function Table<R extends { id: string }>({ cols, rows, href, sort, onSort, selected, onSelect, foot }: { cols: Col<R>[]; rows: R[]; href?: (r: R) => string; sort?: { by: string; dir: string }; onSort?: (by: string) => void; selected?: Set<string>; onSelect?: (s: Set<string>) => void; foot?: ReactNode }) {
  const all = rows.length > 0 && rows.every((r) => selected?.has(r.id));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead><tr className="border-y border-rule bg-wash text-left text-[0.8125rem] text-ink-2 first:border-t-0">
          {onSelect && <th className="w-10 pl-5"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => onSelect(all ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-ink align-middle" /></th>}
          {cols.map((c) => <th key={c.key} scope="col" aria-sort={sort && c.sort === sort.by ? (sort.dir === "desc" ? "descending" : "ascending") : undefined} className={cn("h-10 px-3 font-medium first:pl-5 last:pr-5", c.num && "text-right", c.hide && HIDE[c.hide], c.className)}>
            {c.sort && onSort ? <button type="button" onClick={() => onSort(c.sort!)} className={cn("inline-flex items-center gap-1 rounded font-medium hover:text-ink", sort?.by === c.sort && "text-ink")}>{tr(c.label)}{sort?.by === c.sort && (sort.dir === "desc" ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />)}</button> : tr(c.label)}
          </th>)}
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={cn("border-b border-rule last:border-0", href && "relative hover:bg-wash", selected?.has(r.id) && "bg-info-wash/50")}>
            {onSelect && <td className="relative z-10 pl-5"><input type="checkbox" aria-label="Select row" checked={selected!.has(r.id)} onChange={() => { const n = new Set(selected); n.has(r.id) ? n.delete(r.id) : n.add(r.id); onSelect(n); }} className="size-4 accent-ink align-middle" /></td>}
            {cols.map((c, i) => <td key={c.key} className={cn("h-13 px-3 py-2 first:pl-5 last:pr-5", c.num && "num", c.hide && HIDE[c.hide], c.className)}>{i === 0 && href ? <Link href={href(r)} className="font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-info">{c.cell(r)}</Link> : c.cell(r)}</td>)}
          </tr>))}</tbody>
        {foot && <tfoot>{foot}</tfoot>}
      </table>
    </div>
  );
}
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  if (total <= pageSize) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between border-t border-rule px-5 py-3 text-[0.875rem] text-ink-2">
      <span className="tnum">{((page - 1) * pageSize + 1).toLocaleString("en-IN")} – {Math.min(page * pageSize, total).toLocaleString("en-IN")} / {total.toLocaleString("en-IN")}</span>
      <span className="flex gap-1"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft />Back</Button><Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>Next<ChevronRight /></Button></span>
    </nav>
  );
}

/* ---------- Overlays ---------- */
export function Modal({ open, onClose, title, sub, children, footer, side, wide }: { open: boolean; onClose: () => void; title: string; sub?: ReactNode; children: ReactNode; footer?: ReactNode; side?: boolean; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 animate-[fade_160ms] bg-scrim" />
        <D.Content {...(sub ? {} : { "aria-describedby": undefined })} className={cn("fixed z-50 flex flex-col bg-page shadow-pop focus:outline-none", side
          ? "inset-y-0 right-0 w-full max-w-[30rem] animate-[slide_260ms_var(--ease-out)]"
          : cn("inset-x-0 bottom-0 max-h-[92dvh] animate-[slide-up_260ms_var(--ease-out)] rounded-t-2xl sm:inset-0 sm:m-auto sm:h-fit sm:animate-[rise_200ms_var(--ease-out)] sm:rounded-2xl", wide ? "sm:max-w-2xl" : "sm:max-w-md"))}>
          <div className="flex items-start justify-between gap-4 border-b border-rule py-4 pl-6 pr-4"><div><D.Title className="text-[1.25rem]">{t(title)}</D.Title>{sub && <D.Description className="mt-0.5 text-[0.9375rem] text-ink-2">{tr(sub)}</D.Description>}</div><D.Close aria-label={t("Close")} className={btn({ variant: "ghost", size: "icon" })}><X /></D.Close></div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-rule px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
export function Confirm({ open, onClose, title, children, action, onConfirm, busy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => void; busy?: boolean }) {
  return <Modal open={open} onClose={onClose} title={title} footer={<><Button variant="outline" onClick={onClose}>Keep it</Button><Button className="bg-bad hover:bg-bad/85" onClick={onConfirm} busy={busy}>{action}</Button></>}><div className="text-ink-2">{tr(children)}</div></Modal>;
}
export function Menu({ trigger, children, align = "end" }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  return <M.Root modal={false}><M.Trigger asChild>{trigger}</M.Trigger><M.Portal><M.Content align={align} sideOffset={6} collisionPadding={12} className="z-50 min-w-52 animate-[rise_140ms_var(--ease-out)] rounded-xl bg-page p-1.5 shadow-pop ring-1 ring-rule">{children}</M.Content></M.Portal></M.Root>;
}
const item = "flex w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.9375rem] outline-none data-[highlighted]:bg-desk data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-2";
export const MenuItem = ({ danger, checked, children, ...p }: ComponentProps<typeof M.Item> & { danger?: boolean; checked?: boolean }) => <M.Item {...p} className={cn(item, danger && "text-bad [&_svg]:text-bad")}>{tr(children)}{checked && <Check className="ml-auto" />}</M.Item>;
export const MenuLink = ({ href, external, children }: { href: string; external?: boolean; children: ReactNode }) => <M.Item asChild className={item}>{external ? <a href={href} target="_blank" rel="noreferrer">{tr(children)}</a> : <Link href={href}>{tr(children)}</Link>}</M.Item>;
export const MenuLabel = ({ children }: { children: ReactNode }) => <M.Label className="px-2.5 py-1.5 text-[0.8125rem] text-ink-3">{tr(children)}</M.Label>;
export const MenuLine = () => <M.Separator className="my-1.5 h-px bg-rule" />;

/** A small "i" that explains the figure beside it. Opens on hover, tap or from the keyboard, unlike a title attribute. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), hover = useRef(false);
  const over = (on: boolean) => (e: { pointerType: string }) => { if (e.pointerType === "mouse") { hover.current = on; setOpen(on); } };
  return <P.Root open={open} onOpenChange={setOpen}><P.Trigger aria-label={t(label)} onPointerEnter={over(true)} onPointerLeave={over(false)} onClick={(e) => { if (hover.current) e.preventDefault(); }} className="inline-grid size-8 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:text-ink [&_svg]:size-[1.125rem]"><Info aria-hidden /></P.Trigger>
    <P.Portal><P.Content side="bottom" align="start" sideOffset={4} collisionPadding={16} onOpenAutoFocus={(e) => e.preventDefault()} className="z-50 w-72 animate-[rise_140ms_var(--ease-out)] rounded-xl bg-page p-4 text-[0.875rem] leading-snug text-ink-2 shadow-pop ring-1 ring-rule">{tr(children)}</P.Content></P.Portal></P.Root>;
}

export const Money = ({ v, className }: { v: number; className?: string }) => <span className={cn("tnum whitespace-nowrap", className)}>{money(v)}</span>;
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-current/25 px-1.5 text-[0.75rem] font-medium leading-5">{children}</kbd>;
