"use client";
import { Pencil, SlidersHorizontal } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AdjustForm, ProductForm } from "@/components/forms";
import { MovementTable } from "@/components/movements";
import { Badge, Button, Failed, Figures, LinkButton, PageHead, PageLoading, Panel, PanelHead } from "@/components/ui";
import { dateLong, expiry, money, qty, unit } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useData, useOrg } from "@/lib/org";
import { usePlaces } from "@/lib/places";
import { stockStatus } from "@/lib/status";
export default function Product() {
  const { id } = useParams<{ id: string }>(), { can } = useOrg(), { data: p, error, refetch } = useData("products", `/products/${id}`), [open, setOpen] = useState(""), { several } = usePlaces();
  if (error && !p) return <Failed error={error} retry={() => void refetch()} />;
  if (!p) return <PageLoading />;
  const b = p.archivedAt ? { tone: "neutral" as const, label: "Archived" } : stockStatus(p), costs = can("costs.view");
  return (
    <>
      <PageHead back={{ href: "/app/products", label: "Products" }} title={<span className="flex flex-wrap items-center gap-3">{p.name}{b && <Badge tone={b.tone}>{b.label}</Badge>}</span>} sub={[p.sku, p.category, p.barcode && `Barcode ${p.barcode}`, p.taxBps ? `${p.taxBps / 100}% tax` : null].filter(Boolean).join(" · ")}>
        {can("inventory.manage") && <Button variant="outline" onClick={() => setOpen("adjust")}><SlidersHorizontal />Correct stock</Button>}{can("purchases.manage") && !p.archivedAt && <LinkButton variant="outline" href={`/app/purchases/new?product=${id}`}>Order more</LinkButton>}{can("products.manage") && <Button onClick={() => setOpen("edit")}><Pencil />Edit</Button>}
      </PageHead>
      <Figures items={[{ label: several ? "Total stock, all locations" : "In stock", value: qty(p.stock, p.unit), note: p.minStock ? t("Warns at {qty}", { qty: qty(p.minStock, p.unit) }) : "No low-stock warning set" }, { label: "Selling price", value: money(p.sellingPrice), note: t("per {unit}", { unit: unit(p.unit) }) }, ...(costs ? [{ label: "Average cost", value: money(Math.round(p.avgCost)), note: p.sellingPrice ? t("{n}% margin", { n: Math.round(((p.sellingPrice - p.avgCost) / p.sellingPrice) * 100) }) : undefined }] : []), { label: "Sold in 30 days", value: qty(p.sold30.qty, p.unit), note: costs ? t("{amount} gross profit", { amount: money(p.sold30.profit) }) : money(p.sold30.revenue) }]} />
      {(several || p.trackBatches) && <div className={p.trackBatches && several ? "mb-5 grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : "mb-5"}>
        {several && <Panel><PanelHead title="Where it is">{can("inventory.manage") && p.stock > 0 && <LinkButton size="sm" variant="outline" href={`/app/inventory?tab=places&move=${id}`}>Move stock</LinkButton>}</PanelHead><ul className="border-t border-rule">{p.locations.map((l: any) => <li key={l.id} className="flex justify-between gap-4 border-b border-rule px-5 py-3 last:border-0"><span className="font-medium">{l.name}</span><span className="tnum">{qty(l.quantity, p.unit)}</span></li>)}</ul></Panel>}
        {p.trackBatches && <Panel><PanelHead title="Batches" sub="The first to expire is sold first" />{!p.batches.length ? <p className="px-5 pb-5 text-ink-2">{t("No batches in stock.")}</p> : <ul className="border-t border-rule">{p.batches.map((b: any) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-rule px-5 py-3 last:border-0"><span><span className="font-medium">{b.code ?? t("No batch number")}</span><span className="block text-[0.875rem] text-ink-2">{[b.expiryDate && dateLong(b.expiryDate), several && b.location].filter(Boolean).join(" · ") || " "}</span></span><span className="flex items-center gap-3"><Badge tone={b.daysLeft === null ? "neutral" : b.daysLeft < 0 ? "bad" : b.daysLeft <= 7 ? "warn" : "good"}>{expiry(b.daysLeft)}</Badge><span className="tnum min-w-16 text-right">{qty(b.quantity, p.unit)}</span></span></li>)}</ul>}</Panel>}</div>}
      <Panel><PanelHead title="Stock ledger" sub="Newest first, last 50 entries" />{p.movements.length ? <MovementTable single rows={p.movements} /> : <p className="border-t border-rule px-5 py-10 text-center text-ink-2">{t("Nothing has moved yet. Receive a purchase or correct the stock to start.")}</p>}</Panel>
      {open === "edit" && <ProductForm product={p} onClose={() => setOpen("")} />}{open === "adjust" && <AdjustForm product={p} onClose={() => setOpen("")} />}
    </>
  );
}
