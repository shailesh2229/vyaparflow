"use client";
import { Archive, ArchiveRestore, Download, FileUp, MoreHorizontal, Package, Percent, Plus, Tag } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ProductForm, type ProductRow } from "@/components/forms";
import { Badge, Button, Empty, Failed, Field, Figures, Input, Loading, Menu, MenuItem, MenuLink, Modal, NumberInput, PageHead, Pager, Panel, SearchBox, Segmented, Select, Table } from "@/components/ui";
import { money, moneyRound, plural, qty } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useSubmit } from "@/lib/form";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";
import { stockStatus } from "@/lib/status";

function ImportForm({ onClose }: { onClose: () => void }) {
  const { send, refresh } = useOrg(), [csv, setCsv] = useState(""), [name, setName] = useState(""), [bad, setBad] = useState<{ row: number; message: string }[]>([]);
  const save = useSubmit(() => send("/products/import", { csv }), (r) => { if (r.errors.length) return setBad(r.errors); toast.success(t("{a} added, {b} updated", { a: r.created, b: r.updated })); void refresh("products"); onClose(); });
  const sample = `data:text/csv;charset=utf-8,${encodeURIComponent("name,sku,barcode,category,unit,purchase_price,selling_price,tax_percent,min_stock,stock\nFull cream milk,MLK-FC,,Milk,litre,56,66,0,80,300\nPaneer,PNR-01,,Cheese,kg,290,370,5,10,40\n")}`;
  return <Modal open wide onClose={onClose} title="Import products" sub="From Excel or Google Sheets, saved as CSV" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!csv} busy={save.busy} onClick={() => void save.submit()}>Import</Button></>}>
    <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-rule-2 px-6 py-8 text-center hover:border-ink-3 focus-within:border-ink"><FileUp className="size-6 text-ink-2" /><span className="font-semibold">{name || t("Choose a CSV file")}</span><span className="text-[0.875rem] text-ink-2">{t("Up to 2,000 products. A row with an SKU you already use updates that product, but not its stock.")}</span><input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setBad([]); if (f.size > 1_900_000) return void toast.error(t("That file is too large. The limit is 2 MB.")); setName(f.name); setCsv(await f.text()); }} /></label>
    <a href={sample} download="vyaparflow-products.csv" className="mt-3 inline-block font-medium underline underline-offset-3">{t("Download a sample file")}</a>
    {bad.length > 0 && <div className="mt-4 rounded-xl bg-bad-wash p-4"><p className="font-semibold text-bad">{t("Nothing was imported. Fix {rows} and try again.", { rows: plural(bad.length, "row") })}</p><ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[0.9375rem]">{bad.map((b, i) => <li key={i}>{t("Row")} {b.row}: {b.message}</li>)}</ul></div>}
  </Modal>;
}
function BulkForm({ ids, action, onClose }: { ids: string[]; action: "price" | "category"; onClose: () => void }) {
  const { send, refresh } = useOrg(), [percent, setPercent] = useState<number | null>(null), [down, setDown] = useState("up"), [category, setCategory] = useState("");
  const save = useSubmit(() => send("/products/bulk", { ids, action, category, percent: percent === null ? undefined : down === "down" ? -percent : percent }), () => { toast.success(`${plural(ids.length, "product")} updated`); void refresh("products"); onClose(); });
  return <Modal open onClose={onClose} title={action === "price" ? "Change selling prices" : "Move to a category"} sub={plural(ids.length, "product")} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.busy} onClick={() => void save.submit()}>Update {plural(ids.length, "product")}</Button></>}>{action === "price" ? <div className="space-y-4"><Segmented full label="Direction" value={down} onChange={setDown} options={[{ value: "up", label: "Raise" }, { value: "down", label: "Lower" }]} /><Field label="By how much" error={save.errors.percent}>{(x) => <NumberInput {...x} autoFocus suffix="%" decimals={2} value={percent} onChange={setPercent} />}</Field></div> : <Field label="Category">{(x) => <Input {...x} autoFocus value={category} onChange={(e) => setCategory(e.target.value)} />}</Field>}</Modal>;
}

export default function Products() {
  const s = useListState(), { can, send, refresh, href } = useOrg(), { data: d, error, refetch } = useData<{ rows: ProductRow[]; total: number; categories: string[]; summary: any }>("products", `/products${s.query}`);
  const [open, setOpen] = useState<"" | "add" | "import" | "price" | "category">(""), [picked, setPicked] = useState<Set<string>>(new Set()), { several } = usePlaces(), manage = can("products.manage"), costs = can("costs.view");
  useEffect(() => setPicked(new Set()), [s.query]);
  const wantsAdd = s.get("add") === "1";
  useEffect(() => { if (wantsAdd && manage) { setOpen("add"); s.set({ add: "" }); } }, [wantsAdd]); // eslint-disable-line react-hooks/exhaustive-deps
  const bulk = useSubmit((action: string) => send("/products/bulk", { ids: [...picked], action }).then(() => action), (a) => { toast.success(a === "archive" ? "Archived. Old bills still show them." : "Restored"); setPicked(new Set()); void refresh("products"); });
  const filtered = !!(s.q || s.filter || s.category);
  return (
    <>
      <PageHead title="Products">{manage && <><Menu trigger={<Button variant="outline" aria-label={t("Import or export")}><MoreHorizontal /></Button>}><MenuItem onSelect={() => setOpen("import")}><FileUp />Import from CSV</MenuItem><MenuLink external href={href("/products/export")}><Download />Export to CSV</MenuLink></Menu><Button onClick={() => setOpen("add")}><Plus />Add product</Button></>}</PageHead>
      {d && d.summary.count > 0 && <Figures items={[{ label: "Products", value: d.summary.count }, ...(costs ? [{ label: "Stock value at cost", value: moneyRound(d.summary.value), note: `${t("Sells for")} ${moneyRound(d.summary.retail)}` }] : []), { label: "Running low", value: d.summary.low }, { label: "Out of stock", value: d.summary.out, tone: d.summary.out ? "bad" as const : undefined }]} />}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 p-4">{picked.size > 0 ? <div className="flex min-h-10 flex-wrap items-center gap-2"><span className="mr-2 font-semibold">{t("{n} selected", { n: picked.size })}</span>{s.filter === "archived" ? <Button size="sm" variant="outline" busy={bulk.busy} onClick={() => void bulk.submit("restore")}><ArchiveRestore />Restore</Button> : <><Button size="sm" variant="outline" onClick={() => setOpen("price")}><Percent />Change prices</Button><Button size="sm" variant="outline" onClick={() => setOpen("category")}><Tag />Move category</Button><Button size="sm" variant="outline" busy={bulk.busy} onClick={() => void bulk.submit("archive")}><Archive />Archive</Button></>}<Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button></div> : <>
          <SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Name, SKU or barcode" />
          <Select aria-label={t("Category")} className="w-auto" value={s.category} onChange={(e) => s.set({ category: e.target.value })}><option value="">{t("All categories")}</option>{d?.categories.map((c) => <option key={c}>{c}</option>)}</Select>
          <Segmented label="Stock" value={s.filter} onChange={(filter) => s.set({ filter })} options={[{ value: "", label: "All" }, { value: "attention", label: "Needs stock" }, ...(manage ? [{ value: "archived", label: "Archived" }] : [])]} /></>}</div>
        {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<Package />} title={filtered ? "No products match" : "Your shelf is empty"} action={!filtered && manage && <span className="flex gap-2"><Button onClick={() => setOpen("add")}>Add a product</Button><Button variant="outline" onClick={() => setOpen("import")}>Import a list</Button></span>}>{filtered ? "Try another search or filter." : "Add what you sell one by one, or bring in a list from Excel."}</Empty> : <>
          <Table rows={d.rows} href={(r) => `/app/products/${r.id}`} sort={{ by: s.sort.by || "name", dir: s.sort.dir }} onSort={s.onSort} selected={manage ? picked : undefined} onSelect={manage ? setPicked : undefined} cols={[
            { key: "n", label: "Product", sort: "name", cell: (r) => <span>{r.name}<span className="block text-[0.8125rem] font-normal text-ink-2">{r.sku}</span></span> },
            { key: "c", label: "Category", hide: "lg", cell: (r) => <span className="text-ink-2">{r.category}</span> },
            { key: "s", label: several ? "Total stock" : "In stock", sort: "stock", num: true, cell: (r) => { const b = stockStatus(r); return <span className="inline-flex items-center gap-2">{b && <span className="max-sm:hidden"><Badge tone={b.tone}>{b.label}</Badge></span>}{qty(r.stock, r.unit)}</span>; } },
            ...(costs ? [{ key: "v", label: "Value", sort: "value", num: true, hide: "md" as const, cell: (r: ProductRow) => <span className="text-ink-2">{moneyRound((r.stock * r.avgCost!))}</span> }] : []),
            { key: "p", label: "Price", sort: "price", num: true, cell: (r) => <span className="font-semibold">{money(r.sellingPrice)}</span> }]} />
          <Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}
      </Panel>
      {open === "add" && <ProductForm categories={d?.categories} onClose={() => setOpen("")} />}
      {open === "import" && <ImportForm onClose={() => setOpen("")} />}
      {(open === "price" || open === "category") && <BulkForm ids={[...picked]} action={open} onClose={() => { setOpen(""); setPicked(new Set()); }} />}
    </>
  );
}
