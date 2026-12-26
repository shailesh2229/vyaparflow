"use client";
import { t } from "@/lib/i18n";
import { Command } from "cmdk";
import { ChevronDown, Plus, UserRound, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { useData, useOrg } from "@/lib/org";
import { useFirst } from "@/lib/pick";
import { ContactForm } from "./forms";

export type Picked = { id: string; name: string; balance?: number; phone?: string | null };
/** Find someone by name or phone, or add them without leaving the bill. */
export function ContactPick({ kind, value, onChange, error, empty }: { kind: "customers" | "suppliers"; value: Picked | null; onChange: (p: Picked | null) => void; error?: string; empty: string }) {
  const { can } = useOrg(), [open, setOpen] = useState(false), [text, setText] = useState(""), [q, setQ] = useState(""), [adding, setAdding] = useState<string | null>(null);
  useEffect(() => { const id = setTimeout(() => setQ(text.trim()), 160); return () => clearTimeout(id); }, [text]);
  const { data, isPlaceholderData } = useData(kind, `/${kind}?pageSize=8&q=${encodeURIComponent(q)}`, open), one = kind === "customers" ? "customer" : "supplier";
  // Until fresh results land, the rows belong to the previous search, so Enter must not pick one.
  const stale = text.trim() !== q || isPlaceholderData, first = useFirst([...(data?.rows.map((c: any) => c.id) ?? []), "__add"]);
  const mayAdd = can(kind === "customers" ? "customers.manage" : "purchases.manage"), row = "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-desk";
  return (
    <>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <div className={cn("flex h-11 items-center rounded-lg bg-page shadow-[inset_0_0_0_1px_var(--color-rule-2)] hover:shadow-[inset_0_0_0_1px_var(--color-ink-3)]", error && "shadow-[inset_0_0_0_2px_var(--color-bad)]")}>
          <Popover.Trigger className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 text-left"><UserRound className="size-4 shrink-0 text-ink-2" /><span className="sr-only">{t(`Choose ${one}`)}: </span><span className={cn("flex-1 truncate", value ? "font-semibold" : "text-ink-2")}>{value?.name ?? empty}</span>{value?.balance ? <span className="text-[0.875rem] text-bad">{t(kind === "suppliers" ? "You owe {amount}" : "Owes {amount}", { amount: money(value.balance) })}</span> : null}{!value && <ChevronDown className="size-4 text-ink-3" />}</Popover.Trigger>
          {value && <button type="button" aria-label={`Remove ${one}`} onClick={() => onChange(null)} className="mr-1.5 grid size-8 place-items-center rounded-md text-ink-3 hover:bg-desk hover:text-ink"><X className="size-4" /></button>}
        </div>
        <Popover.Portal><Popover.Content align="start" sideOffset={6} className="z-50 w-(--radix-popover-trigger-width) min-w-72 rounded-xl bg-page p-1.5 shadow-pop ring-1 ring-rule">
          <Command shouldFilter={false} loop {...first}><Command.Input autoFocus value={text} onValueChange={setText} placeholder={t("Name or phone")} className="mb-1 h-10 w-full rounded-lg bg-desk px-3 outline-none placeholder:text-ink-3" />
            <Command.List className="max-h-72 overflow-y-auto">
              {data?.rows.map((c: any) => <Command.Item key={c.id} value={c.id} onSelect={() => { if (stale) return; onChange(c); setOpen(false); setText(""); }} className={row}><span className="min-w-0"><span className="block truncate font-medium">{c.name}</span>{c.phone && <span className="text-[0.875rem] text-ink-2">{c.phone}</span>}</span>{c.balance > 0 && <span className="text-[0.875rem] text-bad">{money(c.balance)}</span>}</Command.Item>)}
              {data && !data.rows.length && <p className="px-3 py-4 text-ink-2">{t(kind === "customers" ? "No customers match" : "No suppliers match")}</p>}
              {mayAdd && <Command.Item value="__add" onSelect={() => { setAdding(text); setOpen(false); }} className={cn(row, "justify-start font-medium")}><Plus className="size-4" />{text ? t("Add “{name}”", { name: text }) : t(`Add a new ${one}`)}</Command.Item>}
            </Command.List></Command>
        </Popover.Content></Popover.Portal>
      </Popover.Root>
      {error && <p className="mt-1.5 text-[0.8125rem] font-medium text-bad">{error}</p>}
      {adding !== null && <ContactForm kind={kind} name={adding} onClose={() => setAdding(null)} onDone={(c) => { onChange({ id: c.id, name: c.name, phone: c.phone }); setText(""); }} />}
    </>
  );
}
