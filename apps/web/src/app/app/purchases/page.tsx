"use client";
import { Plus, Truck } from "lucide-react";
import { Badge, Empty, Failed, Figures, LinkButton, Loading, PageHead, Pager, Panel, SearchBox, Segmented, Table } from "@/components/ui";
import { date, money, plural } from "@/lib/format";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
import { orderStatus } from "@/lib/status";
export default function Purchases() {
  const s = useListState(), { can } = useOrg(), { data: d, error, refetch } = useData("purchases", `/purchases${s.query}`), filtered = !!(s.q || s.filter), manage = can("purchases.manage");
  return <><PageHead title="Purchases">{manage && <LinkButton href="/app/purchases/new"><Plus />New order</LinkButton>}</PageHead>
    {d && (d.total > 0 || filtered) && <Figures items={[{ label: "You owe suppliers", value: money(d.summary.owed), tone: d.summary.owed ? "bad" : undefined }, { label: "Open orders", value: d.summary.open }, { label: "Still to arrive", value: money(d.summary.incoming), note: d.summary.open ? `on ${plural(d.summary.open, "order")}` : undefined }]} />}
    <Panel><div className="flex flex-wrap items-center gap-3 p-4"><SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Order, supplier or bill number" /><Segmented label="Status" value={s.filter} onChange={(filter) => s.set({ filter })} options={[{ value: "", label: "All" }, { value: "open", label: "On the way" }, { value: "unpaid", label: "To pay" }, { value: "received", label: "Received" }]} /></div>
      {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<Truck />} title={filtered ? "No orders match" : "No purchases yet"} action={!filtered && manage && <LinkButton href="/app/purchases/new">Place an order</LinkButton>}>{filtered ? "Try another search or status." : "Order goods here, then receive them as they arrive. Stock changes only on arrival."}</Empty> : <><Table rows={d.rows} href={(r: any) => `/app/purchases/${r.id}`} cols={[
        { key: "n", label: "Order", cell: (r) => <span className="whitespace-nowrap">{r.number}<span className="block text-[0.875rem] font-normal text-ink-2 md:hidden">{r.supplier}</span></span> }, { key: "s", label: "Supplier", hide: "md", cell: (r) => r.supplier }, { key: "d", label: "Ordered", hide: "sm", cell: (r) => <span className="text-ink-2">{date(r.orderDate)}</span> },
        { key: "st", label: "Status", cell: (r) => { const b = orderStatus(r.status); return <Badge tone={b.tone}>{b.label}</Badge>; } }, { key: "o", label: "To pay", num: true, hide: "md", cell: (r) => (r.owed > 0 ? <span className="text-bad">{money(r.owed)}</span> : <span className="text-ink-3">–</span>) }, { key: "t", label: "Total", num: true, cell: (r) => <span className="font-semibold">{money(r.total)}</span> }]} /><Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}</Panel></>;
}
