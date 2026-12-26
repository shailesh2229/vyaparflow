"use client";
import { t } from "@/lib/i18n";
import { BookUser, Building2, Download, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ContactForm, PaymentForm } from "@/components/forms";
import { btn, Button, Confirm, Empty, Failed, Figures, LinkButton, Loading, PageHead, Pager, Panel, PanelHead, SearchBox, Segmented, Select, Table } from "@/components/ui";
import { cn } from "@/lib/cn";
import { date, money, plural } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";

type Kind = "customers" | "suppliers";
export function ContactList({ kind }: { kind: Kind }) {
  const cust = kind === "customers", s = useListState(), { can, href } = useOrg(), { data: d, error, refetch } = useData(kind, `/${kind}${s.query}`), [add, setAdd] = useState(false);
  const edit = can(cust ? "customers.manage" : "purchases.manage"), filtered = !!(s.q || s.filter || s.category), one = cust ? "customer" : "supplier";
  const wants = s.get("add") === "1"; useEffect(() => { if (wants && edit) { setAdd(true); s.set({ add: "" }); } }, [wants]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHead title={cust ? "Customers" : "Suppliers"}>{can("reports.view") && <a href={href(`/${kind}/export`)} className={btn({ variant: "outline" })}><Download />{t("Export")}</a>}{edit && <Button onClick={() => setAdd(true)}><Plus />Add {one}</Button>}</PageHead>
      {d && d.summary.balance > 0 && <Figures className="lg:w-fit lg:[&>div]:min-w-56" items={[{ label: cust ? "They owe you" : "You owe them", value: money(d.summary.balance), tone: "bad" }, { label: cust ? "People with a balance" : "Suppliers to pay", value: d.summary.owing }]} />}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 p-4"><SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Name, phone or email" />{cust && d?.tags.length > 0 && <Select aria-label="Group" className="w-auto" value={s.category} onChange={(e) => s.set({ category: e.target.value })}><option value="">{t("All groups")}</option>{d.tags.map((x: string) => <option key={x}>{x}</option>)}</Select>}<Segmented label="Balance" value={s.filter} onChange={(filter) => s.set({ filter })} options={[{ value: "", label: "All" }, { value: "owing", label: cust ? "Owes money" : "To pay" }]} /></div>
        {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={cust ? <BookUser /> : <Building2 />} title={filtered ? cust ? "No customers match" : "No suppliers match" : cust ? "No customers yet" : "No suppliers yet"} action={!filtered && edit && <Button onClick={() => setAdd(true)}>Add a {one}</Button>}>{filtered ? "Try another search or filter." : cust ? "Add the people who buy on credit, and their khata keeps itself." : "Add who you buy from, then place an order."}</Empty> : <>
          <Table rows={d.rows} href={(r: any) => `/app/${kind}/${r.id}`} sort={{ by: s.sort.by || "name", dir: s.sort.dir }} onSort={s.onSort} cols={[
            { key: "n", label: "Name", sort: "name", cell: (r) => <span>{r.name}{r.tag && <span className="block text-[0.8125rem] font-normal text-ink-2">{r.tag}</span>}</span> },
            { key: "p", label: "Phone", hide: "sm", cell: (r) => <span className="text-ink-2">{r.phone}</span> },
            { key: "l", label: cust ? "Last bill" : "Last order", sort: "last", hide: "md", cell: (r) => <span className="text-ink-2">{r.lastBill ? date(r.lastBill) : t("None yet")}</span> },
            { key: "b", label: cust ? "Total billed" : "Total received", sort: "billed", num: true, hide: "md", cell: (r) => money(r.billed) },
            { key: "o", label: cust ? "Owes" : "To pay", sort: "balance", num: true, cell: (r) => (r.balance > 0 ? <span className="font-semibold text-bad">{money(r.balance)}</span> : <span className="text-ink-3">{t("Clear")}</span>) }]} />
          <Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}
      </Panel>
      {add && <ContactForm kind={kind} onClose={() => setAdd(false)} />}
    </>
  );
}

const KIND: Record<string, string> = { bill: "Bill", payment: "Payment", refund: "Refund", return: "Goods returned", goods: "Goods received" };
export function ContactDetail({ kind }: { kind: Kind }) {
  const cust = kind === "customers", { id } = useParams<{ id: string }>(), router = useRouter(), { can, send, refresh } = useOrg(), { data: c, error, refetch } = useData(kind, `/${kind}/${id}`), [open, setOpen] = useState("");
  const archive = useSubmit(() => send(`/${kind}/${id}`, undefined, "DELETE"), () => { toast.success(`${c.name} archived`); void refresh(kind); router.replace(`/app/${kind}`); });
  if (error && !c) return <Failed error={error} retry={() => void refetch()} />;
  if (!c) return <Panel><Loading /></Panel>;
  const edit = can(cust ? "customers.manage" : "purchases.manage"), remove = can(cust ? "invoices.cancel" : "purchases.manage"), entries = c.statement.filter((x: any) => x.kind === "bill" || x.kind === "goods");
  return (
    <>
      <PageHead back={{ href: `/app/${kind}`, label: cust ? "Customers" : "Suppliers" }} title={c.name} sub={[c.tag, c.phone, c.email].filter(Boolean).join(" · ")}>
        {remove && !c.archivedAt && <Button variant="ghost" size="icon" aria-label="Archive" className="size-10" onClick={() => setOpen("archive")}><Trash2 /></Button>}{edit && <Button variant="outline" onClick={() => setOpen("edit")}><Pencil />Edit</Button>}
        {cust && c.balance > 0 && <Button onClick={() => setOpen("pay")}>Receive payment</Button>}{!cust && edit && <LinkButton href={`/app/purchases/new?supplier=${id}`}>New order</LinkButton>}
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel><PanelHead title={cust ? "Khata" : "Account"} sub="Newest first" />{!c.statement.length ? <Empty title="A clean page">{cust ? "Bills and payments will be written here." : "Deliveries and payments will be written here."}</Empty> :
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-y border-rule bg-wash text-[0.8125rem] text-ink-2"><th className="h-10 pl-5 pr-3 text-left font-medium">{t("Entry")}</th><th className="px-3 text-left font-medium max-sm:hidden">{t("Date")}</th><th className="px-3 text-right font-medium max-sm:hidden">{cust ? t("Billed") : t("Received")}</th><th className="px-3 text-right font-medium"><span className="max-sm:hidden">{t("Paid")}</span><span className="sm:hidden">{t("Amount")}</span></th><th className="border-l-2 border-double border-c1/40 px-3 pr-5 text-right font-medium">{t("Balance")}</th></tr></thead>
            <tbody>{c.statement.map((x: any, i: number) => <tr key={i} className="border-b border-rule last:border-0"><td className="py-2.5 pl-5 pr-3"><Link href={`/app/${cust ? "sales" : "purchases"}/${x.ref}`} className="font-medium hover:underline">{KIND[x.kind]}</Link><span className="block text-[0.875rem] text-ink-2">{x.label.replaceAll("-", "\u2011")}</span><span className="text-[0.8125rem] text-ink-3 sm:hidden">{date(x.date)}</span></td><td className="whitespace-nowrap px-3 text-ink-2 max-sm:hidden">{date(x.date)}</td><td className="num px-3 max-sm:hidden">{x.amount > 0 && money(x.amount)}</td><td className="num px-3">{x.amount < 0 ? <span className="text-good">{money(-x.amount)}</span> : <span className="sm:hidden">{money(x.amount)}</span>}</td><td className={cn("num border-l-2 border-double border-c1/40 px-3 pr-5 font-medium", x.balance > 0 && "text-bad")}>{money(x.balance)}</td></tr>)}</tbody></table></div>}</Panel>
        <div className="space-y-5"><Panel className="p-5"><p className="text-[0.875rem] text-ink-2">{cust ? t("Owes you") : t("You owe")}</p><p className={cn("text-[2rem] font-bold leading-tight tracking-tight [font-stretch:88%]", c.balance > 0 && "text-bad")}>{money(c.balance)}</p><p className="mt-1 text-ink-2">{t("{amount} over {count}", { amount: money(c.billed), count: plural(entries.length, cust ? "bill" : "delivery", cust ? "bills" : "deliveries") })}</p></Panel>
          {(c.address || c.gstin || c.notes) && <Panel className="space-y-3 p-5">{c.address && <p className="whitespace-pre-line">{c.address}</p>}{c.gstin && <p className="text-ink-2">{t("GSTIN")} {c.gstin}</p>}{c.notes && <p className="whitespace-pre-line border-t border-rule pt-3 text-ink-2">{c.notes}</p>}</Panel>}</div>
      </div>
      {open === "edit" && <ContactForm kind={kind} contact={c} onClose={() => setOpen("")} />}
      {open === "pay" && <PaymentForm title={t("Receive from {name}", { name: c.name })} sub="Settles the oldest bills first" due={c.balance} path={`/customers/${id}/payments`} topics={["customers", "invoices", "reports"]} onClose={() => setOpen("")} />}
      <Confirm open={open === "archive"} onClose={() => setOpen("")} title={t("Archive {name}?", { name: c.name })} action="Archive" busy={archive.busy} onConfirm={() => void archive.submit()}>They leave your lists, but their past entries stay in your records.</Confirm>
    </>
  );
}
