"use client";
import { ArrowRight, Check, PackageCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RankBars, SplitBar, TrendChart } from "@/components/charts";
import { PaymentForm } from "@/components/forms";
import { HomeLoading } from "@/components/loading";
import { Badge, Button, Delta, Empty, Failed, InfoTip, LinkButton, Money, Panel, PanelHead, Segmented, Updated } from "@/components/ui";
import { cn } from "@/lib/cn";
import { defaultRange, RangePick } from "@/components/range";
import { qs } from "@/lib/api";
import { addDays, ago, change, date, daysFrom, expiry, maskText, money, moneyRound as round, plural, qty, today } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useListState } from "@/lib/list";
import { groupRepeats } from "@/lib/repeats";
import { useData, useOrg } from "@/lib/org";
import { billStatus } from "@/lib/status";

const greeting = () => { const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date())); return t(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"); };

function Start({ counts }: { counts: { products: number; customers: number; bills: number } }) {
  const steps = [{ done: counts.products > 0, title: "Add your first product", text: "Name, price and how much is on the shelf.", href: "/app/products?add=1" }, { done: counts.customers > 0, title: "Add a customer", text: "Only needed for people who buy on credit.", href: "/app/customers?add=1" }, { done: counts.bills > 0, title: "Make your first bill", text: "Stock and profit update by themselves.", href: "/app/sales/new" }];
  const next = steps.findIndex((s) => !s.done);
  return <Panel className="mb-5"><PanelHead title="Three steps and you're billing" />
    <ol className="border-t border-rule">{steps.map((s, i) => <li key={s.title} className="flex items-center gap-4 border-b border-rule px-5 py-4 last:border-0"><span className={cn("grid size-8 shrink-0 place-items-center rounded-full font-semibold", s.done ? "bg-good-wash text-good" : "bg-desk text-ink-2")}>{s.done ? <Check className="size-4" /> : i + 1}</span><span className="flex-1"><span className={cn("block font-semibold", s.done && "text-ink-3 line-through")}>{t(s.title)}</span>{!s.done && <span className="text-ink-2">{t(s.text)}</span>}</span>{!s.done && <LinkButton href={s.href} variant={i === next ? "accent" : "outline"} size="sm">Start</LinkButton>}</li>)}</ol></Panel>;
}

const SeeAll = ({ href }: { href: string }) => <Link href={href} className="text-[0.875rem] font-medium text-ink-2 hover:text-ink hover:underline">{t("See all")}</Link>;
const Group = ({ title, href, children }: { title: string; href: string; children: React.ReactNode }) => <section className="border-t border-rule pb-2"><h3 className="flex justify-between px-5 pb-1 pt-3 text-[0.875rem] font-medium tracking-normal text-ink-2 [font-stretch:100%]">{t(title)}<Link href={href} className="hover:text-ink hover:underline">{t("See all")}</Link></h3>{children}</section>;

export default function Home() {
  const { me, org, can } = useOrg(), s = useListState({ days: "30" }), [collect, setCollect] = useState<any>(null);
  const from = s.get("from"), to = s.get("to"), custom = !!(from && to), days = s.get("days");
  const { data: d, error, refetch, isFetching, isPlaceholderData, dataUpdatedAt } = useData("reports", `/reports/dashboard${qs(custom ? { from, to } : { days })}`);
  if (error && !d) return <Failed error={error} retry={() => void refetch()} />;
  if (!d) return <div role="status" aria-label={t("Loading")}><HomeLoading /></div>;
  const costs = can("costs.view"), now = d.today, c = change(now.net, now.yesterday), fresh = d.counts.bills === 0;
  // Named from the figures on screen. While another period loads, the old figures keep their own name.
  const span = daysFrom(d.range.to) - daysFrom(d.range.from) + 1, period = d.range.to === today() && [7, 30, 90].includes(span) ? t("Last {n} days", { n: span }) : `${date(d.range.from)} – ${date(d.range.to)}`, versus = t("vs the period before");
  const traded = now.bills > 0 || now.returns > 0, attention = d.counts.low + d.counts.overdueCount + d.expiringCount, sold = d.split.cash + d.split.credit;
  const figures = [{ label: "Net sales", v: d.net, p: d.netPrevious, why: "After discounts and returns, before tax" }, ...(costs ? [{ label: "Gross profit", v: d.profit, p: d.profitPrevious, why: "Net sales less what the goods cost you" }, { label: "Expenses", v: d.expenses, p: d.expensesPrevious, bad: true, why: "Rent, wages, power and the rest" }, { label: "Operating profit", v: d.operating, p: d.operatingPrevious, why: "Gross profit less expenses" }] : [])];
  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div><p className="text-ink-2">{greeting()}, {me.user.name.split(" ")[0]}</p>
          <h1 className="mt-1 flex items-center gap-1 text-[clamp(1.75rem,1.2rem+2vw,2.5rem)]">{traded ? <><span>{t("Net sales today")} <span className="whitespace-nowrap text-madder">{money(now.net)}</span></span><InfoTip label="What net sales means">What you earned from sales today, before the cost of the goods. GST is left out because it goes to the government. Goods taken back are shown before GST.</InfoTip></> : fresh ? t("Welcome to {name}", { name: org.name }) : t("No sales yet today")}</h1>
          {traded && <dl className="mt-2 grid w-fit grid-cols-[auto_auto] gap-x-6 gap-y-1 text-[0.9375rem] sm:flex sm:flex-wrap">{[["Today's billing", now.billed], ["Less GST", now.gst], ["Less returns", now.returns], ["Net sales", now.net]].map(([k, v], i) => <div key={k} className={cn("contents sm:flex sm:gap-2", i === 3 && "font-semibold")}><dt className={i === 3 ? undefined : "text-ink-2"}>{t(String(k))}</dt><dd className="tnum max-sm:text-right">{money(Number(v))}</dd></div>)}</dl>}
          {!fresh && <p className="mt-1.5 text-ink-2">{[now.bills ? t("{bills} so far.", { bills: plural(now.bills, "bill") }) : "", now.yesterday > 0 ? t("Yesterday closed at {amount}.", { amount: money(now.yesterday) }) : "", c !== null && now.bills && c >= 0 ? t("You're already ahead.") : ""].filter(Boolean).join(" ")}</p>}</div>
        {!fresh && <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Updated at={dataUpdatedAt} busy={isFetching} refresh={() => void refetch()} />
          <Segmented label="Period" value={custom ? "custom" : days} onChange={(v) => s.set(v === "custom" ? { ...defaultRange(), days: "" } : { days: v, from: "", to: "" })} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "custom", label: "Custom" }]} />
          {custom && <RangePick from={from} to={to} onChange={(r) => s.set({ ...r, days: "" })} />}</div>}
      </div>
      {fresh ? <div className="max-w-3xl"><Start counts={d.counts} /></div> : <div className={cn("transition-opacity duration-200", isPlaceholderData && "opacity-55")}>
        <Panel className={cn("mb-5 grid grid-cols-2 overflow-hidden", costs ? "lg:grid-cols-4" : "sm:max-w-md")}>
          {figures.map((f, i) => <div key={f.label} title={t(f.why)} className={cn("min-w-0 px-5 py-4 shadow-[-1px_-1px_0_var(--color-rule)]", i === 3 && "border-t-2 border-double border-c1/45 bg-wash lg:border-l-4 lg:border-t-0")}><p className="text-[0.875rem] text-ink-2">{t(f.label)}</p><p className={cn("text-[clamp(1.25rem,0.9rem+1.6vw,1.875rem)] font-[650] leading-tight tracking-tight [font-stretch:90%]", f.v < 0 && "text-bad")}>{round(f.v)}</p><Delta now={f.v} before={f.p} upIsGood={!("bad" in f)} note={versus} /></div>)}
          {!costs && <div className="min-w-0 px-5 py-4 shadow-[-1px_-1px_0_var(--color-rule)]"><p className="text-[0.875rem] text-ink-2">{t("Bills")}</p><p className="text-[clamp(1.25rem,0.9rem+1.6vw,1.875rem)] font-[650] leading-tight tracking-tight [font-stretch:90%]">{d.bills}</p><p className="text-[0.8125rem] text-ink-2">{period}</p></div>}
        </Panel>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <Panel><PanelHead title="How trade is going" sub={period} /><TrendChart data={d.series} series={costs ? [{ key: "net", label: "Net sales" }, { key: "profit", label: "Gross profit" }] : [{ key: "net", label: "Net sales" }]} /></Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel><PanelHead title="Paid now or on credit" sub={period} /><div className="px-5 pb-5 pt-2">{sold > 0 ? <><SplitBar rows={[{ key: "cash", label: "Paid at the counter", value: d.split.cash }, { key: "credit", label: "Sold on credit", value: d.split.credit }]} /><p className="mt-3 text-[0.8125rem] text-ink-2">{t("Bills made in this period, tax included. {bills} went to the khata.", { bills: plural(d.split.creditBills, "bill") })}</p></> : <p className="text-ink-2">{t("No bills in this period.")}</p>}</div></Panel>
            <Panel><PanelHead title="How people paid" sub={period} /><div className="px-5 pb-5 pt-2">{d.methods.length ? <><SplitBar rows={d.methods.map((m: any) => ({ key: m.method, label: m.label, value: m.amount }))} /><p className="mt-3 text-[0.8125rem] text-ink-2">{t("All money received, including old dues.")}</p></> : <p className="text-ink-2">{t("Payments will be split by method here.")}</p>}</div></Panel>
            <Panel className={costs ? undefined : "lg:col-span-2"}><PanelHead title="Best sellers" sub={period} />{d.top.length ? <RankBars className="px-5 pb-4" rows={d.top.map((p: any) => ({ key: p.id, label: p.name, value: p.net, note: qty(p.qty, p.unit), href: `/app/products/${p.id}` }))} /> : <p className="px-5 pb-6 text-ink-2">{t("Sell something and it will rank here.")}</p>}</Panel>
            {costs && <Panel><PanelHead title="What your stock is worth" sub="Right now"><SeeAll href="/app/reports?report=inventory" /></PanelHead>
              <dl className="px-5 pb-5"><div><dt className="text-[0.875rem] text-ink-2">{t("At cost")}</dt><dd className="text-[1.625rem] font-[650] leading-tight tracking-tight [font-stretch:90%]">{round(d.stock.cost)}</dd></div>
                {[["At selling price", round(d.stock.retail)], ["Profit still on the shelf", round(d.stock.retail - d.stock.cost)], ["Not sold in 30 days", round(d.stock.idle)], ["Products in stock", d.stock.products]].map(([k, v]) => <div key={k} className="mt-2.5 flex justify-between gap-3 border-t border-rule pt-2.5"><dt className="text-ink-2">{t(String(k))}</dt><dd className="tnum font-semibold">{v}</dd></div>)}</dl></Panel>}
          </div>
        </div>
        <div className="space-y-5">
          <Panel>
            <PanelHead title="Needs attention">{attention > 0 && <Badge tone="warn">{attention}</Badge>}</PanelHead>
            {!attention && <Empty icon={<PackageCheck />} title="All clear">Stock is above its minimums and no bill is overdue.</Empty>}
            {d.overdue.length > 0 && <Group title="Overdue bills" href="/app/sales?filter=overdue">{d.overdue.slice(0, 3).map((o: any) => <div key={o.invoiceId} className="flex items-center gap-3 px-5 py-2"><Link href={o.customerId ? `/app/customers/${o.customerId}` : `/app/sales/${o.invoiceId}`} className="min-w-0 flex-1 hover:underline"><span className="block truncate font-medium">{o.customer ?? t("Walk-in")}</span><span className="block text-[0.875rem] text-bad">{t("{amount}, {days} late", { amount: money(o.due), days: plural(-daysFrom(o.dueDate), "day") })}</span></Link><Button size="sm" variant="outline" onClick={() => setCollect(o)}>Collect</Button></div>)}</Group>}
            {d.expiring.length > 0 && <Group title="Expiring" href="/app/inventory?tab=expiry">{d.expiring.slice(0, 3).map((b: any) => <Link key={b.id} href={`/app/products/${b.productId}`} className="block px-5 py-2 hover:underline"><span className="block truncate font-medium">{b.product}</span><span className={cn("block text-[0.875rem]", b.daysLeft < 0 ? "text-bad" : "text-warn")}>{qty(b.quantity, b.unit)}, {expiry(b.daysLeft).toLowerCase()} <span className="text-ink-2">· {b.location}</span></span></Link>)}</Group>}
            {d.low.length > 0 && <Group title="Running low" href="/app/products?filter=attention">{d.low.slice(0, 3).map((p: any) => <div key={p.id} className="flex items-center gap-3 px-5 py-2"><Link href={`/app/products/${p.id}`} className="min-w-0 flex-1 hover:underline"><span className="block truncate font-medium">{p.name}</span><span className={cn("block text-[0.875rem]", p.stock === 0 ? "text-bad" : "text-warn")}>{p.stock === 0 ? t("Out of stock") : t("{qty} left, minimum {min}", { qty: qty(p.stock, p.unit), min: qty(p.minStock) })}</span></Link>{can("purchases.manage") && <LinkButton size="sm" variant="outline" href={`/app/purchases/new?product=${p.id}`}>Order</LinkButton>}</div>)}</Group>}
          </Panel>
          <Panel className="divide-y divide-rule">{[["/app/customers?filter=owing", "Customers owe you", d.counts.receivable], ...(costs ? [["/app/purchases?filter=unpaid", "You owe suppliers", d.payable]] : [])].map(([href, label, v]) => <Link key={href} href={href} className="group flex items-center justify-between px-5 py-4 first:rounded-t-xl last:rounded-b-xl hover:bg-wash"><span><span className="block text-[0.875rem] text-ink-2">{t(label)}</span><span className="text-[1.375rem] font-[650] [font-stretch:90%]">{round(v)}</span></span><ArrowRight className="size-5 text-ink-3 transition-transform group-hover:translate-x-1" /></Link>)}</Panel>
          <Panel><PanelHead title="Latest bills"><SeeAll href="/app/sales" /></PanelHead>
            {d.recent.length ? <ul className="border-t border-rule">{d.recent.slice(0, 5).map((r: any) => { const b = billStatus(r); return <li key={r.id} className="border-b border-rule last:border-0"><Link href={`/app/sales/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-wash"><span className="min-w-0"><span className="block truncate font-medium">{r.customer ?? t("Walk-in")}</span><span className="text-[0.875rem] text-ink-2">{r.number}</span></span><span className="flex flex-col items-end gap-1"><Money v={r.total} className="font-semibold" />{r.due > 0 && <Badge tone={b.tone}>{b.label}</Badge>}</span></Link></li>; })}</ul> : <p className="px-5 pb-5 text-ink-2">{t("Your bills will be listed here.")}</p>}</Panel>
          {d.activity.length > 0 && <Panel><PanelHead title="Recent activity"><SeeAll href="/app/activity" /></PanelHead>
            <ol className="border-t border-rule px-5 py-3">{groupRepeats<any>(d.activity, (a) => `${a.summary}|${a.user}`).map((a) => <li key={a.id} className="relative border-l border-rule-2 pb-3.5 pl-4 last:pb-0"><i aria-hidden className="absolute -left-[0.28rem] top-1.5 size-2 rounded-full bg-page shadow-[0_0_0_2px_var(--color-c1)]" /><p className="leading-snug">{maskText(a.summary)}{a.times > 1 && <span className="text-ink-2"> · {t("{n} times", { n: a.times })}</span>}</p><p className="text-[0.8125rem] text-ink-2">{[a.user, ago(a.createdAt)].filter(Boolean).join(", ")}</p></li>)}</ol></Panel>}
        </div>
        </div>
      </div>}
      {collect && <PaymentForm title={collect.customer ? t("Collect from {name}", { name: collect.customer }) : "Record a payment"} sub={collect.bills > 1 ? "Settles the oldest bills first" : undefined} due={collect.due} path={collect.customerId ? `/customers/${collect.customerId}/payments` : `/invoices/${collect.invoiceId}/payments`} topics={["invoices", "customers", "reports", "notifications"]} onClose={() => setCollect(null)} />}
    </>
  );
}
