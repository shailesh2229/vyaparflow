"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/cn";
import { date, money, moneyRound, moneyShort, today } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Button } from "./ui";

const COLORS = ["var(--color-c1)", "var(--color-c2)", "var(--color-c3)", "var(--color-c4)"], ON_TIP = ["#f58ea0", "#4fd6c4", "#f2b84a", "#9fb2ff"];
type Series = { key: string; label: string; dashed?: boolean };

function useNarrow() {
  const [narrow, set] = useState(false);
  useEffect(() => { const m = matchMedia("(max-width: 639px)"), on = () => set(m.matches); on(); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return narrow;
}
/** Floats beside the pointer on a computer. On a phone it is a strip above the chart, where a finger can't cover it and the edge can't cut it off. */
function Tip({ active, payload, label, series, docked }: { active?: boolean; payload?: any[]; label?: string; series: Series[]; docked?: boolean }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload, shown = series.map((s, i) => ({ ...s, i })).filter((s) => row[s.key] !== null && row[s.key] !== undefined);
  const swatch = (i: number) => <i className="h-0.5 w-3 shrink-0 rounded" style={{ background: ON_TIP[i] }} />;
  return docked
    ? <div className="flex h-9 items-center gap-x-4 overflow-hidden rounded-lg bg-tip px-3 text-[0.8125rem] text-white"><span className="flex-1 whitespace-nowrap text-white/80">{date(String(label))}</span>{shown.map((s) => <span key={s.key} className="flex items-center gap-1.5 whitespace-nowrap">{series.length > 1 && swatch(s.i)}<span className="sr-only">{t(s.label)}</span><span className="tnum font-semibold">{money(row[s.key])}</span></span>)}</div>
    : <div className="rounded-lg bg-tip px-3 py-2 text-[0.875rem] text-white shadow-pop"><p className="mb-1 text-white/80">{date(String(label))}</p>{shown.map((s) => <p key={s.key} className="flex items-center gap-2 whitespace-nowrap">{swatch(s.i)}<span className="flex-1">{t(s.label)}</span><span className="tnum pl-4 font-semibold">{money(row[s.key])}</span></p>)}</div>;
}

/** Round steps in rupees (1, 2, 2.5, 5, 10…). A small dip below zero gets the room it needs, not a whole extra band. */
function scale(data: Record<string, any>[], series: Series[]) {
  const all = data.flatMap((d) => series.map((s) => Number(d[s.key] ?? 0))), hi = Math.max(0, ...all), lo = Math.min(0, ...all), raw = Math.max(hi, -lo, 400) / 4, p = 10 ** Math.floor(Math.log10(raw)), step = ([1, 2, 2.5, 5].find((m) => m * p >= raw) ?? 10) * p;
  const top = Math.ceil(hi / step) * step, bottom = Math.ceil(-lo / step - 0.2) * step, ticks: number[] = [];
  for (let v = -Math.max(0, bottom); v <= top + step / 2; v += step) ticks.push(Math.round(v));
  return { ticks, domain: [Math.min(lo, ticks[0]!), Math.max(top, ticks.at(-1)!)] as [number, number] };
}
/** Money over time. One axis, a legend for two series, a soft fill under each line, and the same figures as a table on request. */
export function TrendChart({ data: all, series, type = "line", height = 260, table = true }: { data: Record<string, any>[]; series: Series[]; type?: "line" | "bar"; height?: number; table?: boolean }) {
  const [asTable, setTable] = useState(false), [dock, setDock] = useState<HTMLElement | null>(null), narrow = useNarrow(), id = useId().replace(/\W/g, "");
  const n = all.length, last = all[n - 1], prev = all[n - 2], days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5, forecast = series.some((s) => s.dashed);
  // The newest day, week or month isn't over yet. Drawn solid it reads as a crash, so it is dashed.
  const open = !forecast && type === "line" && n > 2 && days(last!.day, today()) < days(prev!.day, last!.day);
  const data = open ? all.map((d, i) => ({ ...d, ...Object.fromEntries(series.flatMap((s) => [[`${s.key}_done`, i < n - 1 ? d[s.key] : null], [`${s.key}_open`, i >= n - 2 ? d[s.key] : null]])) })) : all;
  const y = scale(all, series);
  const axes = <><CartesianGrid vertical={false} stroke="var(--color-rule)" /><XAxis dataKey="day" tickFormatter={date} tickLine={false} axisLine={{ stroke: "var(--color-rule-2)" }} tick={{ fill: "var(--color-ink-2)", fontSize: 13 }} minTickGap={36} tickMargin={8} /><YAxis tickFormatter={moneyShort} tickLine={false} axisLine={false} tick={{ fill: "var(--color-ink-2)", fontSize: 13 }} width={narrow ? 48 : 56} ticks={y.ticks} domain={y.domain} interval={0} /></>;
  const common = { data, margin: { top: 8, right: 8, left: 0, bottom: 0 }, accessibilityLayer: true };
  const tip = (cursor: object) => <Tooltip cursor={cursor} content={<Tip series={series} docked={narrow} />} isAnimationActive={false} offset={14} allowEscapeViewBox={{ x: false, y: false }} portal={narrow ? dock : undefined} wrapperStyle={{ zIndex: 5, pointerEvents: "none" }} />;
  const fill = (i: number) => <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={COLORS[i]} stopOpacity={type === "bar" ? 1 : 0.24} /><stop offset="100%" stopColor={COLORS[i]} stopOpacity={type === "bar" ? 0.62 : 0} /></linearGradient>;
  return (
    <div className="px-5 pb-5 max-sm:px-4">
      <div className="relative mb-3 flex min-h-9 items-center justify-between gap-4">
        <div className="flex flex-wrap gap-x-4 text-[0.875rem] text-ink-2">{series.length > 1 && series.map((s, i) => <span key={s.key} className="flex items-center gap-2"><i className={cn("w-4", s.dashed ? "border-t-2 border-dashed" : "h-0.5 rounded")} style={s.dashed ? { borderColor: COLORS[i] } : { background: COLORS[i] }} />{t(s.label)}</span>)}{open && !asTable && <span className="flex items-center gap-2 max-sm:hidden"><i className="w-4 border-t-2 border-dashed border-ink-3" />{t("Not over yet")}</span>}</div>
        {table && <Button size="sm" variant="ghost" className="-mr-3" onClick={() => setTable(!asTable)}>{asTable ? "Show chart" : "Show as table"}</Button>}
        <div ref={setDock} className="pointer-events-none absolute inset-0 sm:hidden" />
      </div>
      {asTable ? <div className="overflow-y-auto" style={{ maxHeight: height }} tabIndex={0} role="region" aria-label={t("Show as table")}><table className="w-full"><thead className="sticky top-0 bg-page"><tr className="border-b border-rule text-[0.8125rem] text-ink-2"><th className="py-2 text-left font-medium">{t("Period from")}</th>{series.map((s) => <th key={s.key} className="py-2 text-right font-medium">{t(s.label)}</th>)}</tr></thead><tbody>{all.map((d) => <tr key={d.day} className="border-b border-rule last:border-0"><td className="py-1.5">{date(d.day)}</td>{series.map((s) => <td key={s.key} className="num py-1.5">{d[s.key] === null ? "" : money(d[s.key])}</td>)}</tr>)}</tbody></table></div>
        : <ResponsiveContainer width="100%" height={height}>{type === "bar"
          ? <BarChart {...common}><defs>{fill(0)}</defs>{axes}{tip({ fill: "var(--color-ink)", fillOpacity: 0.05 })}<Bar dataKey={series[0]!.key} fill={`url(#${id}-0)`} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} /></BarChart>
          : <AreaChart {...common}><defs>{series.map((_, i) => fill(i))}</defs>{axes}{tip({ stroke: "var(--color-ink-3)", strokeWidth: 1 })}
            {open && series.map((s, i) => <Area key={`${s.key}_open`} type="linear" dataKey={`${s.key}_open`} stroke={COLORS[i]} strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" fill="none" dot={false} activeDot={false} isAnimationActive={false} />)}
            {series.map((s, i) => <Area key={s.key} type="monotone" dataKey={open ? `${s.key}_done` : s.key} stroke={COLORS[i]} strokeWidth={2} strokeDasharray={s.dashed ? "5 5" : undefined} fill={`url(#${id}-${i})`} dot={all.length === 1 ? { r: 4, fill: COLORS[i] } : false} activeDot={{ r: 5, fill: COLORS[i], stroke: "var(--color-page)", strokeWidth: 2 }} strokeLinecap="round" isAnimationActive={false} />)}</AreaChart>}</ResponsiveContainer>}
    </div>
  );
}

/** Ranked amounts. One hue, because the length already carries the size. */
export function RankBars({ rows, className }: { rows: { key: string; label: string; value: number; note?: string; href?: string }[]; className?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <ol className={className}>{rows.map((r) => <li key={r.key} className="py-2"><div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="min-w-0 truncate">{r.href ? <Link href={r.href} className="font-medium hover:underline">{r.label}</Link> : <span className="font-medium">{r.label}</span>}{r.note && <span className="ml-2 text-[0.875rem] text-ink-2">{r.note}</span>}</span><span className="tnum font-semibold">{moneyRound(r.value)}</span></div><div className="h-2 rounded-r bg-c1/10"><div className="h-full rounded-r bg-c1" style={{ width: `${Math.max(0.5, (Math.max(0, r.value) / max) * 100)}%` }} /></div></li>)}</ol>;
}

export function SplitBar({ rows }: { rows: { key: string; label: string; value: number }[] }) {
  const sum = rows.reduce((a, r) => a + r.value, 0) || 1;
  return <div><div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>{rows.map((r, i) => <div key={r.key} style={{ width: `${(r.value / sum) * 100}%`, background: COLORS[i] }} />)}</div><ul className="mt-3 space-y-1.5">{rows.map((r, i) => <li key={r.key} className="flex items-center gap-2.5"><i className="size-2.5 rounded-sm" style={{ background: COLORS[i] }} /><span className="flex-1">{t(r.label)}</span><span className="text-[0.875rem] text-ink-2">{Math.round((r.value / sum) * 100)}%</span><span className="num w-24 font-semibold">{moneyRound(r.value)}</span></li>)}</ul></div>;
}
