"use client";
import { ADJUST_REASONS } from "@vyapar/shared";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { date, dateTime, qty } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";
export type Movement = { id: string; type: string; quantity: number; balanceAfter: number; reason: string | null; location?: string; batches?: { code: string | null; expiry: string | null; quantity: number }[] | null; refType: string | null; refId: string | null; refLabel: string | null; productId: string; product: string; sku: string; unit: string; user: string | null; createdAt: string };
export const MOVE: Record<string, string> = { opening: "Opening stock", purchase: "Goods received", sale: "Sold", return: "Returned", cancel: "Sale cancelled", adjustment: "Correction", transfer: "Moved" };
/** The stock ledger: what went in, what went out, and the running balance, as in a paper stock register. */
export function MovementTable({ rows, single }: { rows: Movement[]; single?: boolean }) {
  const { can } = useOrg(), { several } = usePlaces();
  const why = (m: Movement) => { if (!m.reason) return null; const [k, ...n] = m.reason.split(": "); return [t(ADJUST_REASONS[k as keyof typeof ADJUST_REASONS] ?? k!), ...n].join(": "); };
  const where = (m: Movement) => [several && m.location, ...(m.batches ?? []).filter((b) => b.code || b.expiry).map((b) => `${b.code ?? t("Batch")}${b.expiry ? ` (${date(b.expiry)})` : ""}`)].filter(Boolean).join(", ");
  return <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-y border-rule bg-wash text-[0.8125rem] text-ink-2"><th className="h-10 pl-5 pr-3 text-left font-medium">{single ? t("What happened") : t("Product")}</th>{!single && <th className="px-3 text-left font-medium max-md:hidden">{t("What happened")}</th>}<th className="px-3 text-left font-medium max-lg:hidden">{t("When")}</th><th className="px-3 text-right font-medium">{t("In")}</th><th className="px-3 text-right font-medium">{t("Out")}</th><th className="border-l-2 border-double border-c1/40 px-3 pr-5 text-right font-medium">{t("Balance")}</th></tr></thead>
    <tbody>{rows.map((m) => { const link = m.refType === "invoice" ? `/app/sales/${m.refId}` : m.refType === "purchase" && can("suppliers.view") ? `/app/purchases/${m.refId}` : null;
      const what = <><span className="font-medium">{t(MOVE[m.type]!)}</span>{m.refLabel && <> {link ? <Link href={link} className="text-ink-2 underline decoration-rule-2 underline-offset-3 hover:text-ink">{m.refLabel}</Link> : <span className="text-ink-2">{m.refLabel}</span>}</>}{why(m) && <span className="block text-[0.875rem] text-ink-2">{why(m)}</span>}{where(m) && <span className="block text-[0.8125rem] text-ink-3">{where(m)}</span>}</>;
      return <tr key={m.id} className="border-b border-rule last:border-0"><td className="py-2.5 pl-5 pr-3">{single ? what : <Link href={`/app/products/${m.productId}`} className="font-medium hover:underline">{m.product}</Link>}<span className={cn("block text-[0.8125rem] text-ink-3", single ? "lg:hidden" : "md:hidden")}>{single ? dateTime(m.createdAt) : t(MOVE[m.type]!)}</span></td>{!single && <td className="px-3 max-md:hidden">{what}</td>}<td className="whitespace-nowrap px-3 text-[0.875rem] text-ink-2 max-lg:hidden">{dateTime(m.createdAt)}{m.user && <span className="block text-ink-3">{m.user}</span>}</td><td className="num px-3 font-medium text-good">{m.quantity > 0 && qty(m.quantity)}</td><td className="num px-3 font-medium text-bad">{m.quantity < 0 && qty(-m.quantity)}</td><td className="num border-l-2 border-double border-c1/40 px-3 pr-5">{qty(m.balanceAfter, m.unit)}</td></tr>; })}</tbody></table></div>;
}
