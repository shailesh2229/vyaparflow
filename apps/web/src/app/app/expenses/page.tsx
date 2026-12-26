"use client";
import { t } from "@/lib/i18n";
import { METHOD_LABEL } from "@vyapar/shared";
import { Download, MoreHorizontal, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { RankBars } from "@/components/charts";
import { ExpenseForm, type Expense } from "@/components/forms";
import { defaultRange, RangePick } from "@/components/range";
import { btn, Button, Confirm, Empty, Failed, Loading, Menu, MenuItem, PageHead, Pager, Panel, PanelHead, SearchBox, Table } from "@/components/ui";
import { qs } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
export default function Expenses() {
  const s = useListState(defaultRange()), { send, refresh, href } = useOrg(), range = { from: s.get("from"), to: s.get("to") }, query = qs({ q: s.q, category: s.category, page: s.page, ...range });
  const { data: d, error, refetch } = useData<{ rows: Expense[]; total: number; summary: { total: number; categories: { category: string; amount: number }[] } }>("expenses", `/expenses${query}`), [edit, setEdit] = useState<Expense | "new" | null>(null), [gone, setGone] = useState<Expense | null>(null);
  const remove = useSubmit(() => send(`/expenses/${gone!.id}`, undefined, "DELETE"), () => { toast.success(t("Expense deleted")); void refresh("expenses", "reports"); setGone(null); });
  return (
    <><PageHead title="Expenses"><a href={href(`/expenses/export${query}`)} className={btn({ variant: "outline" })}><Download />{t("Export")}</a><Button onClick={() => setEdit("new")}><Plus />Add expense</Button></PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel className="max-lg:order-2"><div className="flex flex-wrap gap-3 p-4"><SearchBox className="w-full sm:w-60" value={s.q} onChange={(q) => s.set({ q })} placeholder="Search expenses" /><RangePick {...range} onChange={(r) => s.set(r)} /></div>
          {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<Wallet />} title="Nothing spent here" action={<Button onClick={() => setEdit("new")}>Add an expense</Button>}>No expenses in this period. Rent, power and transport all belong here.</Empty> : <><Table rows={d.rows} cols={[
            { key: "c", label: "Category", cell: (r) => <span className="font-medium">{r.category}{r.description && <span className="block text-[0.875rem] font-normal text-ink-2">{r.description}</span>}</span> }, { key: "d", label: "Date", cell: (r) => <span className="whitespace-nowrap text-ink-2">{date(r.date)}</span> }, { key: "m", label: "Paid by", hide: "sm", cell: (r) => <span className="text-ink-2">{METHOD_LABEL[r.method]}</span> }, { key: "a", label: "Amount", num: true, cell: (r) => <span className="font-semibold">{money(r.amount)}</span> },
            { key: "x", label: <span className="sr-only">{t("Actions")}</span>, className: "w-12", cell: (r) => <Menu trigger={<Button variant="ghost" size="icon" aria-label={`Change ${r.category} expense`}><MoreHorizontal /></Button>}><MenuItem onSelect={() => setEdit(r)}><Pencil />Edit</MenuItem><MenuItem danger onSelect={() => setGone(r)}><Trash2 />Delete</MenuItem></Menu> }]} /><Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}</Panel>
        {d && <Panel><div className="px-5 pt-5"><p className="text-[0.875rem] text-ink-2">{t("Spent in this period")}</p><p className="text-[2rem] font-bold leading-tight tracking-tight [font-stretch:88%]">{money(d.summary.total)}</p></div>{d.summary.categories.length > 0 && <><PanelHead title="Where it went" /><RankBars className="px-5 pb-4" rows={d.summary.categories.map((c) => ({ key: c.category, label: c.category, value: c.amount }))} /></>}</Panel>}
      </div>
      {edit && <ExpenseForm expense={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!gone} onClose={() => setGone(null)} title="Delete this expense?" action="Delete expense" busy={remove.busy} onConfirm={() => void remove.submit()}>{gone && `${t(gone.category)}, ${money(gone.amount)}, ${date(gone.date)}. `}{t("It will no longer count in your reports. This can't be undone.")}</Confirm></>
  );
}
