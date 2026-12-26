"use client";
import { Check, IndianRupee, LayoutDashboard, Package, Users } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { addDays, tag, today } from "@/lib/format";
import { Badge, Button, Segmented } from "./ui";

const Chart = dynamic(async () => { const { TrendChart } = await import("./charts"); return function Days({ rows }: { rows: { net: number; gross: number }[] }) { const end = today(); return <TrendChart table={false} height={220} data={rows.map((r, i) => ({ ...r, day: addDays(end, i - rows.length) }))} series={[{ key: "net", label: "Net sales" }, { key: "gross", label: "Gross profit" }]} />; }; }, { ssr: false, loading: () => <div className="mx-5 mb-5 h-[16.5rem] rounded-lg bg-wash" /> });

// Thirty made-up days, in rupees. Profit is a steady share of sales with a little movement, as in a real shop.
const DAYS = [118, 96, 104, 131, 152, 176, 142, 109, 101, 98, 137, 149, 181, 150, 112, 94, 121, 128, 158, 189, 161, 117, 103, 115, 139, 163, 197, 168, 124, 133].map((n, i) => ({ net: n * 10000, gross: Math.round(n * (0.19 + (i % 5) * 0.008)) * 10000 }));
const RUNNING = 118000;
const LOW = [{ id: "ghee", name: "Cow ghee, 1 litre", left: "3 packs left", order: 24 }, { id: "lassi", name: "Mango lassi, 200 ml", left: "8 pcs left", order: 60 }, { id: "paneer", name: "Paneer, loose", left: "1.5 kg left", order: 12 }];
const OWED = [{ id: "a", name: "Meera Desai", note: "12 days late", due: 184000 }, { id: "b", name: "Hotel Rajwadi", note: "Due tomorrow", due: 642000 }, { id: "c", name: "Suresh Tea Stall", note: "Due in 6 days", due: 97500 }];
const TABS = [["home", "Home", LayoutDashboard], ["stock", "Stock", Package], ["khata", "Khata", Users]] as const;

/** A working miniature: taking a payment under Khata changes what Home says you are owed. */
export function DashboardPreview() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("home"), [span, setSpan] = useState<"7" | "30">("30"), [ordered, setOrdered] = useState<string[]>([]), [paid, setPaid] = useState<string[]>([]);
  const rows = DAYS.slice(-Number(span)), net = rows.reduce((a, r) => a + r.net, 0), gross = rows.reduce((a, r) => a + r.gross, 0), owed = OWED.filter((o) => !paid.includes(o.id)).reduce((a, o) => a + o.due, 0), low = LOW.length - ordered.length;
  return (
    <div className="overflow-hidden rounded-2xl bg-desk shadow-[0_0_0_1px_var(--color-rule-2),0_40px_80px_-40px_rgb(40_0_10/0.45)] md:grid md:grid-cols-[11.5rem_minmax(0,1fr)]">
      <div role="tablist" aria-label="Preview screens" className="cloth flex gap-1 p-2 md:flex-col md:p-3">{TABS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" id={`pv-${id}`} aria-selected={tab === id} aria-controls="pv-panel" onClick={() => setTab(id)} className={cn("flex h-10 items-center gap-2.5 rounded-lg px-3 font-medium text-white transition-colors focus-visible:outline-marigold max-md:flex-1 max-md:justify-center", tab === id ? "bg-white text-[#1e1a22]" : "hover:bg-white/10")}><Icon className="size-4" aria-hidden />{label}{id === "stock" && low > 0 && <span className={cn("tnum ml-auto rounded-full px-1.5 text-[0.75rem] max-md:ml-0", tab === id ? "bg-black/8" : "bg-white/15")}>{low}</span>}</button>)}</div>
      <div role="tabpanel" id="pv-panel" aria-labelledby={`pv-${tab}`} className="min-h-[29rem] p-4 sm:p-6">
        {tab === "home" && <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-[1.375rem] font-[650] [font-stretch:90%]">Your shop</p><Segmented label="Period" value={span} onChange={setSpan} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} /></div>
          <dl className="grid grid-cols-2 overflow-hidden rounded-xl bg-rule ring-1 ring-rule [gap:1px] lg:grid-cols-4">{[["Net sales", net], ["Gross profit", gross], ["Operating profit", gross - RUNNING * rows.length], ["Owed to you", owed]].map(([k, v]) => <div key={k as string} className="bg-page p-4"><dt className="text-[0.875rem] text-ink-2">{k}</dt><dd className="tnum mt-1 text-[1.375rem] font-bold tracking-tight [font-stretch:88%]">{tag(v as number)}</dd></div>)}</dl>
          <div className="mt-4 rounded-xl bg-page pt-4 ring-1 ring-rule"><Chart rows={rows} /></div></>}
        {tab === "stock" && <><p className="text-[1.375rem] font-[650] [font-stretch:90%]">Running low</p><p className="mb-4 text-ink-2">Below the minimum you set for each product.</p>
          <ul className="rounded-xl bg-page ring-1 ring-rule">{LOW.map((p) => { const done = ordered.includes(p.id); return <li key={p.id} className="flex items-center justify-between gap-4 border-b border-rule px-4 py-3.5 last:border-0 sm:px-5"><span><span className="block font-semibold">{p.name}</span><span className={cn("text-[0.875rem]", done ? "text-ink-2" : "font-medium text-warn")}>{p.left}{done && `, ${p.order} on the way`}</span></span>{done ? <Badge tone="good">Ordered</Badge> : <Button size="sm" variant="outline" onClick={() => setOrdered([...ordered, p.id])}>Order {p.order}</Button>}</li>; })}</ul></>}
        {tab === "khata" && <><p className="text-[1.375rem] font-[650] [font-stretch:90%]">Who owes you</p><p className="mb-4 text-ink-2"><span className="tnum font-semibold text-ink">{tag(owed)}</span> outstanding. Take a payment, then look at Home.</p>
          <ul className="rounded-xl bg-page ring-1 ring-rule">{OWED.map((o) => { const done = paid.includes(o.id); return <li key={o.id} className="flex items-center justify-between gap-4 border-b border-rule px-4 py-3.5 last:border-0 sm:px-5"><span><span className="block font-semibold">{o.name}</span><span className="text-[0.875rem] text-ink-2">{done ? "All settled" : `${tag(o.due)}, ${o.note.toLowerCase()}`}</span></span>{done ? <Badge tone="good"><Check className="size-3.5" />Paid</Badge> : <Button size="sm" variant="outline" onClick={() => setPaid([...paid, o.id])}><IndianRupee />Take payment</Button>}</li>; })}</ul></>}
      </div>
    </div>
  );
}
