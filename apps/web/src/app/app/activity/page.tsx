"use client";
import Link from "next/link";
import { Empty, Failed, Loading, PageHead, Panel } from "@/components/ui";
import { date, dateLong, maskText, money, qty, time } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useData, useOrg } from "@/lib/org";
import { groupRepeats } from "@/lib/repeats";
const LINK: Record<string, string> = { invoice: "sales", product: "products", customer: "customers", supplier: "suppliers", purchase: "purchases" };
type Change = { field: string; kind: "text" | "money" | "number" | "percent" | "date" | "flag"; before: unknown; after: unknown };
const show = (c: Change, v: unknown) => (v === null || v === undefined || v === "" ? t("empty") : c.kind === "money" ? money(v as number) : c.kind === "number" ? qty(v as number) : c.kind === "percent" ? `${(v as number) / 100}%` : c.kind === "date" ? dateLong(String(v)) : c.kind === "flag" ? t(v ? "On" : "Off") : String(v));
/** What it was, and what it became. */
const Changes = ({ list }: { list: Change[] }) => <dl className="mt-1.5 grid w-fit max-w-full gap-x-4 gap-y-1 text-[0.875rem] sm:grid-cols-[auto_1fr]">{list.map((c, i) => <div key={i} className="contents"><dt className="text-ink-2 max-sm:mt-1">{t(c.field)}</dt><dd className="min-w-0 break-words"><del className="text-ink-2 decoration-bad/60"><span className="sr-only">{t("was")} </span>{show(c, c.before)}</del><span aria-hidden className="mx-1.5 text-ink-3">→</span><ins className="font-medium no-underline"><span className="sr-only">{t("now")} </span>{show(c, c.after)}</ins></dd></div>)}</dl>;
export default function Activity() {
  const { can } = useOrg(), { data: d, error, refetch } = useData<{ id: string; action: string; summary: string; entity: string | null; entityId: string | null; createdAt: string; user: string | null; changes: Change[] | null }[]>("reports", "/activity", can("audit.view"));
  if (error && !d) return <Failed error={error} retry={() => void refetch()} />;
  const days = Map.groupBy(d ?? [], (x) => date(x.createdAt));
  return <><PageHead title="Activity" sub="Who did what, with the values before and after. Entries can't be edited or removed." />{!d ? <Panel><Loading /></Panel> : !d.length ? <Panel><Empty title="Nothing yet">Bills, payments and changes appear here.</Empty></Panel> : <div className="space-y-6">{[...days].map(([day, list]) => <section key={day}><h2 className="mb-2 text-[1.0625rem]">{day}</h2><Panel><ul>{groupRepeats(list, (x) => (x.changes?.length ? x.id : [x.summary, x.user, x.entityId].join("|"))).map((x) => <li key={x.id} className="flex items-baseline gap-4 border-b border-rule px-5 py-3 last:border-0"><span className="w-18 shrink-0 text-[0.875rem] text-ink-2">{time(x.createdAt)}</span><span className="min-w-0 flex-1">{x.entityId && LINK[x.entity ?? ""] ? <Link href={`/app/${LINK[x.entity!]}/${x.entityId}`} className="hover:underline">{maskText(x.summary)}</Link> : maskText(x.summary)}{x.times > 1 && <span className="text-[0.875rem] text-ink-2"> · {t("{n} times", { n: x.times })}</span>}{!!x.changes?.length && <Changes list={x.changes} />}</span><span className="text-[0.875rem] text-ink-2 max-sm:hidden">{x.user}</span></li>)}</ul></Panel></section>)}</div>}</>;
}
