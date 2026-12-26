"use client";
import { addDays, today } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Input, Select } from "./ui";
const first = (d: string) => `${d.slice(0, 7)}-01`;
const PRESETS: Record<string, () => { from: string; to: string }> = {
  "Last 7 days": () => ({ from: addDays(today(), -6), to: today() }), "Last 30 days": () => ({ from: addDays(today(), -29), to: today() }), "This month": () => ({ from: first(today()), to: today() }),
  "Last month": () => { const end = addDays(first(today()), -1); return { from: first(end), to: end }; }, "Last 90 days": () => ({ from: addDays(today(), -89), to: today() }),
  "This financial year": () => { const t = today(), y = Number(t.slice(0, 4)) - (t.slice(5) < "04-01" ? 1 : 0); return { from: `${y}-04-01`, to: t }; },
};
export const defaultRange = () => PRESETS["Last 30 days"]!();
export function RangePick({ from, to, onChange }: { from: string; to: string; onChange: (r: { from: string; to: string }) => void }) {
  const name = Object.keys(PRESETS).find((k) => { const r = PRESETS[k]!(); return r.from === from && r.to === to; }) ?? "Custom";
  return <div className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-[1fr_auto_1fr]"><Select aria-label={t("Period")} className="w-auto max-sm:col-span-3 max-sm:w-full" value={name} onChange={(e) => PRESETS[e.target.value] && onChange(PRESETS[e.target.value]!())}>{Object.keys(PRESETS).map((k) => <option key={k} value={k}>{t(k)}</option>)}{name === "Custom" && <option value="Custom">{t("My own dates")}</option>}</Select><Input aria-label={t("From")} type="date" className="w-auto max-sm:w-full" value={from} max={to} onChange={(e) => e.target.value && onChange({ from: e.target.value, to })} /><span className="text-ink-2" aria-hidden>–</span><Input aria-label={t("To")} type="date" className="w-auto max-sm:w-full" value={to} min={from} max={today()} onChange={(e) => e.target.value && onChange({ from, to: e.target.value })} /></div>;
}
