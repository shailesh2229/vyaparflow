"use client";
import { t } from "@/lib/i18n";
import { REPORTS, type ReportKind } from "@vyapar/shared/access";
import { Download, Lock } from "lucide-react";
import { RankBars, TrendChart } from "@/components/charts";
import { RangePick, defaultRange } from "@/components/range";
import { btn, Delta, Empty, Failed, Loading, PageHead, Panel, PanelHead, Select, Skeleton } from "@/components/ui";
import { qs } from "@/lib/api";
import { cn } from "@/lib/cn";
import { date, money, qty } from "@/lib/format";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
type Report = { columns: { key: string; label: string; type: string }[]; rows: Record<string, any>[]; stats: { label: string; value: number; type: string; previous?: number; upIsGood?: boolean }[]; chart?: { type: "bar" | "line" | "rank"; x: string; series: { key: string; label: string }[] }; range: { from: string; to: string }; previous: { from: string; to: string } };
const show = (type: string, v: any, row?: any) => (v === null || v === undefined ? "" : type === "money" ? money(v) : type === "qty" ? qty(v, row?.unit) : type === "percent" ? `${v}%` : type === "date" ? date(v) : type === "number" ? v.toLocaleString("en-IN") : v);
export default function Reports() {
  const s = useListState({ report: "sales", ...defaultRange() }), { org, href } = useOrg(), kind = (s.get("report") in REPORTS ? s.get("report") : "sales") as ReportKind, range = { from: s.get("from"), to: s.get("to") }, locked = REPORTS[kind].advanced && !org.plan.advancedReports;
  const { data: d, error, refetch, isPlaceholderData } = useData<Report>("reports", `/reports/${kind}${qs(range)}`, !locked), r = REPORTS[kind], now = kind === "inventory", ready = d && !isPlaceholderData && !error;
  return (
    <><PageHead title="Reports">{!now && <RangePick {...range} onChange={(x) => s.set(x)} />}{!locked && <a href={href(`/reports/${kind}${qs({ ...range, format: "csv" })}`)} className={btn({ variant: "outline" })}><Download />{t("Export")}</a>}</PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <Select aria-label="Report" className="lg:hidden" value={kind} onChange={(e) => s.set({ report: e.target.value })}>{(Object.keys(REPORTS) as ReportKind[]).map((k) => <option key={k} value={k}>{t(REPORTS[k].label)}{REPORTS[k].advanced && !org.plan.advancedReports ? ` (${t("Pro plan")})` : ""}</option>)}</Select>
        <nav aria-label="Report" className="sticky top-20 hidden flex-col gap-1 lg:flex">{(Object.keys(REPORTS) as ReportKind[]).map((k) => <button key={k} type="button" aria-current={k === kind ? "page" : undefined} onClick={() => s.set({ report: k })} className={cn("flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left font-medium text-ink-2 hover:bg-ink/6 hover:text-ink", k === kind && "bg-solid text-on-solid hover:bg-solid hover:text-on-solid")}>{t(REPORTS[k].label)}{REPORTS[k].advanced && !org.plan.advancedReports && <Lock className="size-3.5" aria-label="Pro plan" />}</button>)}</nav>
        <div className="min-w-0 space-y-5">
          {locked ? <Panel><Failed error={{ status: 402, message: `The ${r.label.toLowerCase()} report comes with the Pro plan. Your data is already being recorded, so it will be complete when you switch.` }} /></Panel> : error && !d ? <Panel><Failed error={error} retry={() => void refetch()} /></Panel> : !ready ? <><Skeleton className="h-24 rounded-xl" /><Panel><Loading rows={8} /></Panel></> : <>
            <Panel><div className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 lg:flex lg:gap-12">{d.stats.map((x) => <div key={x.label}><p className="text-[0.875rem] text-ink-2">{t(x.label)}</p><p className="text-[1.625rem] font-[650] leading-tight tracking-tight [font-stretch:90%]">{show(x.type, x.value)}</p>{x.previous !== undefined && <Delta now={x.value} before={x.previous} upIsGood={x.upIsGood} note={t("vs {from} to {to}", { from: date(d.previous.from), to: date(d.previous.to) })} />}</div>)}</div>
              {d.chart && d.rows.length > 0 && (d.chart.type === "rank" ? <RankBars className="border-t border-rule px-5 py-3" rows={d.rows.filter((x) => x[d.chart!.series[0]!.key] > 0).slice(0, 8).map((x) => ({ key: String(x[d.chart!.x]) + x.sku, label: x[d.chart!.x], value: x[d.chart!.series[0]!.key] }))} /> : <div className="border-t border-rule pt-4"><TrendChart table={false} data={d.rows} series={d.chart.series} type={d.chart.type} /></div>)}</Panel>
            <Panel><PanelHead title={r.label} sub={now ? "As of now" : `${date(d.range.from)} – ${date(d.range.to)}. ${t(r.about)}.`} />{!d.rows.length ? <Empty title="Nothing in this period">Try a longer range.</Empty> : <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t(r.label)}><table className="w-full"><thead><tr className="border-y border-rule bg-wash text-[0.8125rem] text-ink-2">{d.columns.map((c, i) => <th key={c.key} className={cn("h-10 whitespace-nowrap px-3 font-medium first:pl-5 last:pr-5", i ? "text-right" : "text-left", c.type === "text" && "text-left")}>{t(c.label)}</th>)}</tr></thead><tbody>{d.rows.map((x, i) => <tr key={i} className="border-b border-rule last:border-0">{d.columns.map((c, n) => <td key={c.key} className={cn("px-3 py-2.5 first:pl-5 last:pr-5", c.type !== "text" && c.type !== "date" && "num", n === 0 && "font-medium", c.key === "sku" && "text-ink-2", c.key === "role" && "capitalize", (c.key === "balance" && x[c.key] > 0) || (c.type === "money" && x[c.key] < 0) ? "text-bad" : "")}>{show(c.type, x[c.key], x)}</td>)}</tr>)}</tbody></table></div>}</Panel></>}
        </div></div></>
  );
}
