"use client";
import { t } from "@/lib/i18n";
import { Download, Plus, Receipt } from "lucide-react";
import { btn, Badge, Empty, Failed, Figures, LinkButton, Loading, PageHead, Pager, Panel, SearchBox, Segmented, Table } from "@/components/ui";
import { date, money, plural } from "@/lib/format";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
import { billStatus } from "@/lib/status";
export default function Sales() {
  const s = useListState(), { can, href } = useOrg(), { data: d, error, refetch } = useData("invoices", `/invoices${s.query}`);
  return (
    <>
      <PageHead title="Sales">{can("reports.view") && <a href={href(`/invoices/export${s.query}`)} className={btn({ variant: "outline" })}><Download />{t("Export")}</a>}</PageHead>
      {d && <Figures items={[{ label: "Billed today", value: money(d.summary.today), note: plural(d.summary.todayCount, "bill") }, { label: "Still to collect", value: money(d.summary.unpaid), note: plural(d.summary.unpaidCount, "bill") }, { label: "Overdue", value: money(d.summary.overdue), note: plural(d.summary.overdueCount, "bill"), tone: d.summary.overdue ? "bad" : undefined }, { label: "Drafts", value: d.summary.drafts, note: "Not billed yet" }]} />}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 p-4"><SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Bill number or customer" /><Segmented label="Status" value={s.filter} onChange={(filter) => s.set({ filter })} options={[{ value: "", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "overdue", label: "Overdue" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Drafts" }, { value: "cancelled", label: "Cancelled" }]} /></div>
        {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<Receipt />} title={s.q || s.filter ? "No bills match" : "No sales yet"} action={!s.q && !s.filter && <LinkButton href="/app/sales/new">Make the first bill</LinkButton>}>{s.q || s.filter ? "Try another search or status." : "Every bill you make will be listed here."}</Empty> : <>
          <Table rows={d.rows} href={(r: any) => `/app/sales/${r.id}`} sort={s.sort} onSort={s.onSort} cols={[
            { key: "n", label: "Bill", cell: (r) => <span className="whitespace-nowrap">{r.number ?? t("Draft")}<span className="block text-[0.875rem] font-normal text-ink-2 md:hidden">{r.customerName ?? t("Walk-in")}</span></span> },
            { key: "c", label: "Customer", sort: "customer", hide: "md", cell: (r) => r.customerName ?? <span className="text-ink-2">{t("Walk-in")}</span> },
            { key: "d", label: "Date", hide: "sm", cell: (r) => <span className="whitespace-nowrap text-ink-2">{date(r.issueDate)}</span> },
            { key: "s", label: "Status", cell: (r) => { const b = billStatus(r); return <Badge tone={b.tone}>{b.label}</Badge>; } },
            { key: "due", label: "To collect", sort: "due", num: true, hide: "md", cell: (r) => (r.due > 0 ? money(r.due) : <span className="text-ink-3">–</span>) },
            { key: "t", label: "Total", sort: "total", num: true, cell: (r) => <span className="font-semibold">{money(r.total)}</span> }]} />
          <Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}
      </Panel>
    </>
  );
}
