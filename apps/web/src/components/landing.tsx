"use client";
import { calcInvoice } from "@vyapar/shared/money";
import type { Role } from "@vyapar/shared/access";
import { can } from "@vyapar/shared/access";
import { Minus, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import BlurText from "@/components/reactbits/BlurText";
import { Segmented } from "@/components/ui";
import { cn } from "@/lib/cn";
import { tag as money } from "@/lib/format";

const Threads = dynamic(() => import("@/components/reactbits/Threads"), { ssr: false });
export const HeroThreads = () => <div aria-hidden className="absolute inset-0 overflow-hidden opacity-55 max-md:opacity-35"><Threads color="#f7e9dc" accentColor="#f4ab1f" amplitude={0.7} distance={0.25} lineCount={18} speed={0.35} enableMouseInteraction={false} className="size-full" /></div>;
export const Headline = ({ text }: { text: string }) => <BlurText className="block" text={text} delay={55} blur={6} distance={14} stepDuration={0.28} />;

const SHELF = [
  { id: "milk", name: "Milk, 500 ml", unit: "pouch", price: 3300, cost: 2950, stock: 64, warn: 20 },
  { id: "butter", name: "Table butter, 100 g", unit: "pack", price: 6200, cost: 5400, stock: 18, warn: 15 },
  { id: "paneer", name: "Fresh paneer, 200 g", unit: "pack", price: 9500, cost: 7600, stock: 9, warn: 6 },
];
/** A real bill: the same arithmetic the product uses, on three sample items. */
export function LiveBill() {
  const [n, set] = useState<Record<string, number>>({ milk: 2, butter: 1 }), [later, setLater] = useState(false);
  const lines = SHELF.filter((p) => n[p.id]), sum = calcInvoice(lines.map((p) => ({ quantity: n[p.id]!, unitPrice: p.price, taxBps: 0 }))), cost = lines.reduce((a, p) => a + p.cost * n[p.id]!, 0);
  const step = (id: string, by: number) => { const p = SHELF.find((x) => x.id === id)!; set({ ...n, [id]: Math.min(p.stock, Math.max(0, (n[id] ?? 0) + by)) }); };
  return (
    <div className="rounded-xl bg-page text-ink shadow-[0_30px_60px_-20px_rgb(40_0_10/0.55)]">
      <div className="flex items-baseline justify-between px-5 pb-3 pt-4 sm:px-6"><p className="text-[1.0625rem] font-semibold">New bill for Meera Desai</p><p className="text-[0.875rem] text-ink-2">Try it</p></div>
      <ul className="border-y border-rule">{SHELF.map((p) => { const q = n[p.id] ?? 0, left = p.stock - q; return (
        <li key={p.id} className="flex items-center gap-3 border-b border-rule px-5 py-3 last:border-0 sm:px-6"><span className="min-w-0 flex-1"><span className="block font-medium">{p.name}</span><span className={cn("text-[0.875rem] text-ink-2", left <= p.warn && "font-medium text-warn")}>{money(p.price)}, {left} left{left <= p.warn ? ". Time to reorder" : ""}</span></span>
          <span className="flex items-center rounded-lg ring-1 ring-rule-2"><button type="button" aria-label={`One less ${p.name}`} disabled={!q} onClick={() => step(p.id, -1)} className="grid size-10 place-items-center rounded-l-lg text-ink-2 hover:bg-desk disabled:opacity-30"><Minus className="size-4" /></button><span className="tnum w-7 text-center font-semibold" aria-live="polite">{q}</span><button type="button" aria-label={`One more ${p.name}`} disabled={!left} onClick={() => step(p.id, 1)} className="grid size-10 place-items-center rounded-r-lg hover:bg-desk disabled:opacity-30"><Plus className="size-4" /></button></span>
          <span className="num w-14 font-medium max-sm:hidden">{q ? money(p.price * q) : ""}</span></li>); })}</ul>
      <div className="flex items-end justify-between gap-4 px-5 py-4 sm:px-6"><Segmented label="Payment" value={later ? "later" : "now"} onChange={(v) => setLater(v === "later")} options={[{ value: "now", label: "Pays now" }, { value: "later", label: "Pays later" }]} /><p className="text-right"><span className="block text-[0.875rem] text-ink-2">Total</span><span className="text-[2.25rem] font-bold leading-none tracking-tight [font-stretch:86%]">{money(sum.total)}</span></p></div>
      <dl className="grid grid-cols-3 rounded-b-xl border-t-2 border-double border-c1/40 bg-wash">{[["Cash in drawer", money(later ? 0 : sum.total), "text-good"], ["Meera owes", money(later ? sum.total : 0), later && sum.total ? "text-bad" : ""], ["Your profit", money(sum.total - cost), ""]].map(([k, v, tone]) => <div key={k} className="border-r border-rule px-3 py-3 last:border-0 sm:px-6"><dt className="text-[0.8125rem] text-ink-2">{k}</dt><dd className={cn("tnum text-[1.125rem] font-semibold", tone)}>{v}</dd></div>)}</dl>
    </div>
  );
}

const SAYS: Record<Role, string> = { staff: "Staff run the counter. They bill, take money and add customers. What you paid for the stock is never sent to their screen.", accountant: "Accountants close the month. They see cost, profit and dues, and record expenses, but can't change prices.", manager: "Managers keep the shelves full. They order, receive, correct stock and take returns.", owner: "You see all of it, and you alone choose the team, the plan and the settings." };
export function RoleView() {
  const [role, setRole] = useState<Role>("staff"), cost = can(role, "costs.view");
  const rows: [string, string | null][] = [["Selling price", "₹62"], ["In stock", "18 packs"], ["What you paid", cost ? "₹54" : null], ["Profit on each", cost ? "₹8" : null], ["Change the price", can(role, "products.manage") ? "Allowed" : null], ["Cancel a bill", can(role, "invoices.cancel") ? "Allowed" : null], ["Invite people", can(role, "team.manage") ? "Allowed" : null]];
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
      <div><h3 className="text-[1.5rem]">Hand over the counter, not your cost price</h3><div className="no-bar mt-6 overflow-x-auto"><Segmented label="Role" value={role} onChange={(v) => setRole(v as Role)} options={[{ value: "staff", label: "Staff" }, { value: "accountant", label: "Accountant" }, { value: "manager", label: "Manager" }, { value: "owner", label: "Owner" }]} /></div><p className="mt-5 min-h-24 max-w-md text-[1.0625rem] text-ink-2" aria-live="polite">{SAYS[role]}</p></div>
      <div className="rounded-xl bg-page ring-1 ring-rule"><p className="border-b border-rule px-6 py-4 text-[1.125rem] font-semibold">Table butter, 100 g</p><dl>{rows.map(([k, v]) => <div key={k} className="flex items-center justify-between border-b border-rule px-6 py-3 last:border-0"><dt className={cn(!v && "text-ink-3")}>{k}</dt><dd className={cn("tnum", v ? "font-semibold" : "text-ink-3")}>{v ?? "Not shown"}</dd></div>)}</dl></div>
    </div>
  );
}
