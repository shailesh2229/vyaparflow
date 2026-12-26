"use client";
import { TrendingUp } from "lucide-react";
import { useState } from "react";
import { TrendChart } from "@/components/charts";
import { Badge, Empty, Failed, Figures, LinkButton, PageHead, PageLoading, Panel, PanelHead, Segmented, Table, Updated } from "@/components/ui";
import { cn } from "@/lib/cn";
import { change, moneyRound, plural, qty } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useData, useOrg } from "@/lib/org";
type Row = { id: string; name: string; unit: string; stock: number; minStock: number; onOrder: number; perDay: number; need: number; daysLeft: number | null; suggest: number };
type Forecast = { ready: false; have: number; need: number } | { ready: true; days: number; total: number; recent: number; recentDays: number; missed: number | null; series: { day: string; net: number | null; expected: number | null }[]; products: Row[] };
const round = (p: number) => moneyRound(Math.round(p / 10000) * 10000);
export default function ForecastPage() {
  const { can } = useOrg(), [days, setDays] = useState("14"), { data: d, error, refetch, isFetching, dataUpdatedAt } = useData<Forecast>("reports", `/reports/forecast?days=${days}`);
  if (error && !d) return <Failed error={error} retry={() => void refetch()} />;
  if (!d) return <PageLoading />;
  if (!d.ready) return <><PageHead title="Forecast" /><Panel><Empty icon={<TrendingUp />} title="Not enough history yet" action={<LinkButton href="/app/sales/new">New sale</LinkButton>}>{t("A forecast needs {need} days of sales. You have {have} so far.", { need: d.need, have: d.have })}</Empty></Panel></>;
  const buy = d.products.filter((p) => p.suggest > 0), soon = d.products.filter((p) => p.daysLeft !== null && p.daysLeft <= 3 && p.suggest > 0), c = d.recentDays === d.days ? change(d.total, d.recent) : null;
  return (
    <><PageHead title="Forecast" sub="An estimate from your last eight weeks, with the latest weeks counting most and each weekday judged on its own."><Updated at={dataUpdatedAt} busy={isFetching} refresh={() => void refetch()} /><Segmented label="Look ahead" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "14", label: "14 days" }, { value: "30", label: "30 days" }]} /></PageHead>
      <Figures items={[{ label: "Expected sales", value: round(d.total), note: c === null ? t("Next {n} days", { n: d.days }) : t("{change}% on the last {n} days", { change: c > 0 ? `+${c}` : c, n: d.days }) }, { label: "A usual day", value: round(d.total / d.days) }, { label: "Running out in 3 days", value: soon.length, tone: soon.length ? "bad" : undefined }, { label: "Off by, last time", value: d.missed === null ? "–" : `${d.missed}%`, note: d.missed === null ? "Needs four weeks of sales" : "Two weeks tested against real sales" }]} />
      <Panel className="mb-5"><PanelHead title="Net sales, past and expected" /><TrendChart data={d.series} series={[{ key: "net", label: "Sold" }, { key: "expected", label: "Expected", dashed: true }]} /></Panel>
      <Panel><PanelHead title="What to reorder" sub={t("Enough for {n} days and your minimum, less what you have and what is on its way", { n: d.days })} />{!buy.length ? <Empty title="You have enough">Nothing should run out in this time.</Empty> : <Table rows={buy} href={(p) => `/app/products/${p.id}`} cols={[
        { key: "n", label: "Product", cell: (p) => <span>{p.name}<span className="block text-[0.8125rem] font-normal text-ink-2 md:hidden">{t("{qty} a day", { qty: qty(Math.round(p.perDay * 10) / 10, p.unit) })}</span></span> },
        { key: "p", label: "Sells a day", num: true, hide: "md", cell: (p) => <span className="text-ink-2">{qty(Math.round(p.perDay * 10) / 10, p.unit)}</span> },
        { key: "s", label: "In stock", num: true, hide: "sm", cell: (p) => <>{qty(p.stock, p.unit)}{p.onOrder > 0 && <span className="block text-[0.8125rem] text-ink-2">{t("{qty} on order", { qty: qty(p.onOrder, p.unit) })}</span>}</> },
        { key: "l", label: "Lasts", num: true, cell: (p) => <Badge tone={p.daysLeft! <= 3 ? "bad" : p.daysLeft! <= 7 ? "warn" : "neutral"}>{p.stock <= 0 ? "Out" : p.daysLeft === 0 ? "Under a day" : plural(p.daysLeft!, "day")}</Badge> },
        { key: "b", label: "Buy", num: true, cell: (p) => <span className="font-semibold">{qty(p.suggest, p.unit)}</span> },
        ...(can("purchases.manage") ? [{ key: "o", label: <span className="sr-only">{t("Order")}</span>, num: true, cell: (p: Row) => <span className={cn("relative z-10 max-sm:hidden")}><LinkButton size="sm" variant="outline" href={`/app/purchases/new?product=${p.id}&qty=${p.suggest}`}>Order</LinkButton></span> }] : [])]} />}</Panel></>
  );
}
