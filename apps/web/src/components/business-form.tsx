"use client";
import { t } from "@/lib/i18n";
import { BUSINESS_CATEGORIES } from "@vyapar/shared";
import { Field, Input, Select, Textarea, Toggle } from "./ui";
export const emptyBusiness = { name: "", category: "", phone: "", email: "", address: "", gstin: "", invoicePrefix: "INV", taxInclusive: false };
export type Business = typeof emptyBusiness;
export function BusinessFields({ f, set, errors, short }: { f: Business; set: (f: Business) => void; errors: Record<string, string>; short?: boolean }) {
  const bind = (k: Exclude<keyof Business, "taxInclusive">) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Business name" error={errors.name} className="sm:col-span-2">{(p) => <Input {...p} autoComplete="organization" {...bind("name")} />}</Field>
      <Field label="What do you sell?" error={errors.category}>{(p) => <Select {...p} {...bind("category")}><option value="" disabled>{t("Choose one")}</option>{BUSINESS_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
      <Field label="Phone" optional error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" {...bind("phone")} />}</Field>
      <Field label="Address" optional hint="Printed on your bills" error={errors.address} className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} {...bind("address")} />}</Field>
      <Field label="GSTIN" optional error={errors.gstin}>{(p) => <Input {...p} className="uppercase" maxLength={15} {...bind("gstin")} />}</Field>
      {!short && <Field label="Business email" optional error={errors.email}>{(p) => <Input {...p} type="email" {...bind("email")} />}</Field>}
      <Field label="Bill number starts with" hint={`Like ${f.invoicePrefix.toUpperCase() || "INV"}-${new Date().getFullYear()}-0001`} error={errors.invoicePrefix}>{(p) => <Input {...p} className="uppercase" maxLength={8} {...bind("invoicePrefix")} />}</Field>
      <div className="sm:col-span-2"><Toggle checked={f.taxInclusive} onChange={(v) => set({ ...f, taxInclusive: v })} label="My prices already include tax" hint="Turn on if you sell at MRP. New bills will show the tax inside the price." /></div>
    </div>
  );
}
