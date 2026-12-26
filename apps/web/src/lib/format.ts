import { formatMoney, formatMoneyCompact, formatQty, unitName } from "@vyapar/shared/money";
import { currentLang, t } from "./i18n";

/** While amounts are hidden, every figure on the dashboard, lists and reports is masked. Bills being made or shown to a customer use `price`. */
let hidden = false;
export const setMask = (v: boolean) => { hidden = v; };
/** Two decimals everywhere an amount is part of the books, so columns line up and ₹299.25 never sits beside ₹300. */
export const money: typeof formatMoney = (p, o) => (hidden ? "₹ •••••" : formatMoney(p, { exact: true, ...o }));
/** Whole rupees, for the dashboard and other totals meant to be read at a glance. */
export const moneyRound = (p: number) => (hidden ? "₹ •••••" : formatMoney(Math.round(p / 100) * 100));
export const moneyShort = (p: number) => (hidden ? "•••" : formatMoneyCompact(p));
export const price: typeof formatMoney = (p, o) => formatMoney(p, { exact: true, ...o });
/** A price as it would be written on the shelf: ₹66, or ₹66.50. */
export const tag = (p: number) => formatMoney(p);
/** For sentences written by the server, such as alerts and the activity log. */
export const maskText = (s: string) => (hidden ? s.replace(/₹\s?-?[\d,.]*\d/g, "₹ •••••") : s);

/** Unit names follow the language; "2 packs" keeps its plural in English. */
export const unit = (u: string, n = 1) => (currentLang() === "en" ? unitName(u, n) : t(u));
export const qty = (n: number, u?: string) => (u ? `${formatQty(n)} ${unit(u, n)}` : formatQty(n));

const TZ = "Asia/Kolkata";
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const toDate = (s: string) => new Date(isDay(s) ? `${s}T12:00:00+05:30` : s);
const f = (o: Intl.DateTimeFormatOptions) => {
  const made: Record<string, Intl.DateTimeFormat> = {};
  return (s: string) => { const l = currentLang(); return (made[l] ??= new Intl.DateTimeFormat(`${l}-IN-u-nu-latn`, { timeZone: TZ, ...o })).format(toDate(s)); };
};
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const short = f({ day: "numeric", month: "short" }), long = f({ day: "numeric", month: "short", year: "numeric" });
/** Drops the year when it is this year. */
export const date = (s: string) => (toDate(s).getFullYear() === new Date().getFullYear() ? short(s) : long(s));
export const dateLong = long;
export const weekday = f({ weekday: "short" });
export const time = f({ hour: "numeric", minute: "2-digit" });
export const dateTime = (s: string) => `${date(s)}, ${time(s)}`;
export function ago(s: string) {
  const m = Math.round((Date.now() - +toDate(s)) / 60000);
  if (m < 1) return t("just now");
  if (m < 60) return t("{n} min ago", { n: m });
  if (m < 1440) return t("{n} h ago", { n: Math.floor(m / 60) });
  if (m < 10080) return t("{n} d ago", { n: Math.floor(m / 1440) });
  return date(s);
}
export const daysFrom = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
/** plural(3, "bill") → "3 bills". Other languages look up "{n} bill" and use one form. */
export const plural = (n: number, one: string, many = `${one}s`) => { const s = n.toLocaleString("en-IN"); return currentLang() === "en" ? `${s} ${n === 1 ? one : many}` : t(`{n} ${one}`, { n: s }); };
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
/** "Expires in 3 days" */
export const expiry = (left: number | null) => (left === null ? t("No expiry date") : left < 0 ? (left === -1 ? t("Expired yesterday") : t("Expired {n} days ago", { n: -left })) : left === 0 ? t("Expires today") : left === 1 ? t("Expires tomorrow") : t("Expires in {n} days", { n: left }));
