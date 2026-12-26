"use client";
import { Boxes, CalendarClock } from "lucide-react";
import { useState } from "react";
import { MOVE, MovementTable, type Movement } from "@/components/movements";
import { AdjustForm } from "@/components/forms";
import { Places } from "@/components/places";
import { Badge, Button, Empty, Failed, LinkButton, Loading, PageHead, Pager, Panel, SearchBox, Segmented, Select, Table } from "@/components/ui";
import { qs } from "@/lib/api";
import { dateLong, expiry, qty } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useListState } from "@/lib/list";
import { useData, useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";

type Batch = { id: string; productId: string; product: string; unit: string; code: string | null; expiryDate: string | null; quantity: number; location: string; daysLeft: number | null };
type State = ReturnType<typeof useListState>;

function Ledger({ s }: { s: State }) {
  const { places, several } = usePlaces(), where = s.get("location"), { data: d, error, refetch } = useData<{ rows: Movement[]; total: number }>("products", `/inventory/movements${s.query}${where ? `${s.query ? "&" : "?"}location=${where}` : ""}`);
  return <Panel><div className="flex flex-wrap gap-3 p-4"><SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Product or bill number" /><Select aria-label={t("Kind")} className="w-auto" value={s.filter} onChange={(e) => s.set({ filter: e.target.value })}><option value="">{t("Everything")}</option>{Object.entries(MOVE).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</Select>{several && <Select aria-label={t("Where")} className="w-auto" value={where} onChange={(e) => s.set({ location: e.target.value })}><option value="">{t("All locations")}</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</div>
    {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<Boxes />} title={s.q || s.filter || where ? "No entries match" : "No stock has moved yet"}>Sales, deliveries and corrections are written here automatically.</Empty> : <><MovementTable rows={d.rows} /><Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}</Panel>;
}
function Expiry({ s }: { s: State }) {
  const { can, get } = useOrg(), { several } = usePlaces(), { data: d, error, refetch } = useData<{ rows: Batch[]; total: number }>("products", `/inventory/batches${qs({ q: s.q, filter: s.filter, page: s.page })}`), [out, setOut] = useState<any>(null);
  return <Panel><div className="flex flex-wrap gap-3 p-4"><SearchBox className="w-full sm:w-72" value={s.q} onChange={(q) => s.set({ q })} placeholder="Product or batch number" /><Segmented label="Show" value={s.filter} onChange={(filter) => s.set({ filter })} options={[{ value: "", label: "All batches" }, { value: "soon", label: "Next 30 days" }, { value: "expired", label: "Expired" }]} /></div>
    {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading /> : !d.rows.length ? <Empty icon={<CalendarClock />} title={s.q || s.filter ? "Nothing here" : "No batches yet"}>{s.filter || s.q ? "No batch in stock matches this." : "Turn on batch tracking for a product to follow its expiry dates."}</Empty> : <>
      <Table rows={d.rows} cols={[
        { key: "p", label: "Product", cell: (b) => <span className="font-medium">{b.product}<span className="block text-[0.8125rem] font-normal text-ink-2">{[b.code ?? t("No batch number"), several && b.location].filter(Boolean).join(" · ")}</span></span> },
        { key: "e", label: "Expiry", cell: (b) => <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1"><Badge tone={b.daysLeft === null ? "neutral" : b.daysLeft < 0 ? "bad" : b.daysLeft <= 7 ? "warn" : "good"}>{expiry(b.daysLeft)}</Badge>{b.expiryDate && <span className="text-[0.875rem] text-ink-2 max-md:hidden">{dateLong(b.expiryDate)}</span>}</span> },
        { key: "q", label: "In stock", num: true, cell: (b) => qty(b.quantity, b.unit) },
        ...(can("inventory.manage") ? [{ key: "a", label: <span className="sr-only">{t("Actions")}</span>, num: true, cell: (b: Batch) => b.daysLeft !== null && b.daysLeft < 0 ? <Button size="sm" variant="outline" onClick={() => void get(`/products/${b.productId}`).then((p) => setOut({ ...p, batch: b.id, at: (b as any).locationId }))}>Write off</Button> : null }] : [])]} />
      <Pager page={s.page} pageSize={20} total={d.total} onPage={(p) => s.set({ page: String(p) })} /></>}
    {out && <AdjustForm product={out} batch={out.batch} place={out.at} onClose={() => setOut(null)} />}</Panel>;
}
export default function Inventory() {
  const s = useListState(), tab = s.get("tab") || "ledger";
  return <><PageHead title="Inventory" sub={tab === "places" ? "Where your stock is kept." : tab === "expiry" ? "What to sell first, and what to take off the shelf." : "Every unit that came in or went out, and why."}><LinkButton href="/app/products?filter=attention" variant="outline">What needs restocking</LinkButton></PageHead>
    <Segmented className="mb-5" label="View" value={tab} onChange={(v) => s.set({ tab: v === "ledger" ? "" : v, q: "", filter: "", location: "", move: "" })} options={[{ value: "ledger", label: "Stock ledger" }, { value: "places", label: "Locations" }, { value: "expiry", label: "Expiry" }]} />
    {tab === "places" ? <Places move={s.get("move") || undefined} onMoved={() => s.set({ move: "" })} /> : tab === "expiry" ? <Expiry key="e" s={s} /> : <Ledger key="l" s={s} />}</>;
}
