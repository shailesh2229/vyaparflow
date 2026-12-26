"use client";
import { ArrowLeftRight, ArrowRight, MapPin, MoreHorizontal, Pencil, Plus, Star, Store, Trash2, Warehouse } from "lucide-react";
import { isWhole } from "@vyapar/shared";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { newKey } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateTime, money, moneyRound, plural, qty, unit } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { t } from "@/lib/i18n";
import { useData, useOrg } from "@/lib/org";
import { usePlaces, type Place } from "@/lib/places";
import type { ProductRow } from "./forms";
import { Badge, Button, Confirm, Empty, Field, Input, Loading, Menu, MenuItem, Modal, NumberInput, Panel, PanelHead, SearchBox, Select, Skeleton } from "./ui";

function PlaceForm({ place: p, onClose }: { place?: Place; onClose: () => void }) {
  const { send, refresh } = useOrg(), [f, set] = useState({ name: p?.name ?? "", address: p?.address ?? "" });
  const save = useSubmit(() => send(p ? `/locations/${p.id}` : "/locations", f, p ? "PATCH" : "POST"), (r) => { toast.success(t(p ? "Saved {name}" : "Added {name}", { name: r.name })); void refresh("products"); onClose(); });
  return <Modal open onClose={onClose} title={p ? "Edit location" : "Add a location"} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="place" busy={save.busy}>{p ? "Save changes" : "Add location"}</Button></>}><form id="place" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save.submit(); }}><Field label="Name" error={save.errors.name} hint="Like Godown, Cold store or Second shop">{(x) => <Input {...x} autoFocus value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} />}</Field><Field label="Address" optional error={save.errors.address}>{(x) => <Input {...x} value={f.address} onChange={(e) => set({ ...f, address: e.target.value })} />}</Field></form></Modal>;
}

/** Pick two places, then type what goes. Only what is really there can be moved. */
function TransferForm({ places, product, onClose }: { places: Place[]; product?: string; onClose: () => void }) {
  const { send, refresh } = useOrg(), key = useRef(newKey()), main = places.find((p) => p.isDefault)!, [q, setQ] = useState("");
  const [f, set] = useState({ fromId: main.id, toId: places.find((p) => p !== main)!.id, note: "" }), [n, setN] = useState<Record<string, number | null>>({});
  const { data } = useData<{ rows: ProductRow[] }>("products", `/products?pageSize=100&location=${f.fromId}&q=${encodeURIComponent(q)}`), known = useRef(new Map<string, ProductRow>());
  // What was typed stays checked even after a search hides its row.
  for (const p of data?.rows ?? []) known.current.set(p.id, p);
  useEffect(() => { known.current.clear(); setN({}); }, [f.fromId]);
  useEffect(() => { key.current = newKey(); }, [f, n]);
  const rows = (data?.rows ?? []).filter((p) => (p.here ?? 0) > 0).sort((a, b) => Number(b.id === product) - Number(a.id === product)), items = Object.entries(n).filter(([, v]) => v);
  const tooMuch = (id: string) => (n[id] ?? 0) > (known.current.get(id)?.here ?? Infinity), blocked = !items.length || items.some(([id]) => tooMuch(id));
  const save = useSubmit(() => send("/transfers", { ...f, items: items.map(([productId, quantity]) => ({ productId, quantity })), idempotencyKey: key.current }), () => { toast.success(t("{items} moved to {name}", { items: plural(items.length, "product"), name: places.find((p) => p.id === f.toId)!.name })); void refresh("products", "reports"); onClose(); });
  const pick = (k: "fromId" | "toId") => (e: { target: { value: string } }) => { const other = k === "fromId" ? "toId" : "fromId"; set({ ...f, [k]: e.target.value, ...(f[other] === e.target.value ? { [other]: f[k] } : {}) }); };
  return (
    <Modal open wide onClose={onClose} title="Move stock" sub="The total stays the same. Only where it is kept changes." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={blocked} busy={save.busy} onClick={() => void save.submit()}>{items.length ? t("Move {items}", { items: plural(items.length, "product") }) : "Move stock"}</Button></>}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3"><Field label="From">{(x) => <Select {...x} value={f.fromId} onChange={pick("fromId")}>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</Field><ArrowRight className="mb-2.5 size-5 text-ink-3" aria-hidden /><Field label="To" error={save.errors.toId}>{(x) => <Select {...x} value={f.toId} onChange={pick("toId")}>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</Field></div>
      <SearchBox className="mt-4" value={q} onChange={setQ} placeholder="Find a product" />
      {!data ? <Loading rows={4} /> : !rows.length ? <p className="py-8 text-center text-ink-2">{t("Nothing to move from here.")}</p> :
        <ul className="-mx-6 mt-3 max-h-[38dvh] overflow-y-auto border-y border-rule">{rows.map((p) => <li key={p.id} className="flex items-center gap-4 border-b border-rule px-6 py-2.5 last:border-0"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className={cn("text-[0.875rem]", tooMuch(p.id) || save.errors[p.id] ? "font-medium text-bad" : "text-ink-2")}>{save.errors[p.id] ?? t("{qty} here", { qty: qty(p.here!, p.unit) })}</span></span><span className="w-32"><NumberInput aria-label={t("Quantity of {name}", { name: p.name })} placeholder="0" decimals={isWhole(p.unit) ? 0 : 3} suffix={unit(p.unit, 2)} aria-invalid={tooMuch(p.id) || undefined} value={n[p.id] ?? null} onChange={(v) => setN({ ...n, [p.id]: v })} /></span></li>)}</ul>}
      <Field label="Note" optional className="mt-4">{(x) => <Input {...x} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />}</Field>
    </Modal>
  );
}

type Transfer = { id: string; from: string; to: string; user: string | null; note: string | null; createdAt: string; lines: { name: string; unit: string; quantity: number }[] };
export function Places({ move, onMoved }: { move?: string; onMoved: () => void }) {
  const { can, send, refresh } = useOrg(), { places, several } = usePlaces(), manage = can("inventory.manage"), costs = can("costs.view"), { data: moved } = useData<Transfer[]>("products", "/transfers", several);
  const [form, setForm] = useState<"" | "add" | "move">(""), [edit, setEdit] = useState<Place | null>(null), [gone, setGone] = useState<Place | null>(null);
  useEffect(() => { if (move && several && manage) setForm("move"); }, [move, several, manage]);
  const main = useSubmit((p: Place) => send(`/locations/${p.id}/default`).then(() => p), (p) => { toast.success(t("{name} is now the main location", { name: p.name })); void refresh("products"); });
  const close = useSubmit(() => send(`/locations/${gone!.id}`, undefined, "DELETE"), () => { toast.success(t("Location closed")); setGone(null); void refresh("products"); });
  if (!places.length) return <Skeleton className="h-40 rounded-xl" />;
  return (
    <>
      {manage && <div className="mb-4 flex flex-wrap justify-end gap-2">{several && <Button variant="outline" onClick={() => setForm("move")}><ArrowLeftRight />Move stock</Button>}<Button onClick={() => setForm("add")}><Plus />Add location</Button></div>}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{places.map((p) => <li key={p.id}><Panel className="flex h-full flex-col p-5"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-madder/10 text-madder">{p.isDefault ? <Store className="size-5" /> : <Warehouse className="size-5" />}</span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-[1.0625rem] font-semibold">{p.name}{p.isDefault && <Badge tone="good">Main</Badge>}</span>{p.address && <span className="block text-[0.875rem] text-ink-2">{p.address}</span>}</span>
        {manage && <Menu trigger={<Button variant="ghost" size="icon" aria-label={`${t("More")}: ${p.name}`}><MoreHorizontal /></Button>}><MenuItem onSelect={() => setEdit(p)}><Pencil />Edit</MenuItem>{!p.isDefault && <><MenuItem onSelect={() => void main.submit(p)}><Star />Make this the main location</MenuItem><MenuItem danger onSelect={() => setGone(p)}><Trash2 />Close location</MenuItem></>}</Menu>}</div>
        <dl className="mt-5 flex gap-8"><div><dt className="text-[0.875rem] text-ink-2">{t("Products in stock")}</dt><dd className="text-[1.375rem] font-[650] [font-stretch:90%]">{p.products}</dd></div>{costs && p.value !== undefined && <div><dt className="text-[0.875rem] text-ink-2">{t("Value at cost")}</dt><dd className="text-[1.375rem] font-[650] [font-stretch:90%]">{moneyRound(p.value)}</dd></div>}</dl></Panel></li>)}
        {!several && manage && <li><button type="button" onClick={() => setForm("add")} className="flex h-full min-h-36 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-rule-2 p-5 text-center text-ink-2 hover:border-ink-3 hover:text-ink"><MapPin className="size-5" /><span className="font-semibold">{t("Keep stock in a second place?")}</span><span className="text-[0.875rem]">{t("Add a godown, a cold store or another shop.")}</span></button></li>}</ul>
      {several && <Panel className="mt-5"><PanelHead title="Moves between locations" />{!moved ? <Loading rows={3} /> : !moved.length ? <Empty title="Nothing moved yet">Send stock from one place to another and it is listed here.</Empty> : <ol className="border-t border-rule">{moved.map((m) => <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-rule px-5 py-3 last:border-0"><span className="min-w-0 flex-1 basis-72"><span className="flex items-center gap-2 font-medium">{m.from}<ArrowRight className="size-4 text-ink-3" aria-label={t("to")} />{m.to}</span><span className="block text-[0.875rem] text-ink-2">{m.lines.slice(0, 4).map((l) => `${qty(l.quantity, l.unit)} ${l.name}`).join(", ")}{m.lines.length > 4 && `, +${m.lines.length - 4}`}{m.note && `. ${m.note}`}</span></span><span className="text-[0.8125rem] text-ink-2">{dateTime(m.createdAt)}{m.user && `, ${m.user}`}</span></li>)}</ol>}</Panel>}
      {(form === "add" || edit) && <PlaceForm place={edit ?? undefined} onClose={() => { setForm(""); setEdit(null); }} />}
      {form === "move" && several && <TransferForm places={places} product={move} onClose={() => { setForm(""); onMoved(); }} />}
      <Confirm open={!!gone} onClose={() => setGone(null)} title={gone ? t("Close {name}?", { name: gone.name }) : ""} action="Close location" busy={close.busy} onConfirm={() => void close.submit()}>It must be empty first. Its past sales and moves stay in your records.</Confirm>
    </>
  );
}
