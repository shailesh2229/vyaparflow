"use client";
import { Download, MapPin } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BusinessFields, type Business } from "@/components/business-form";
import { btn, Button, Failed, LinkButton, Panel, Toggle } from "@/components/ui";
import { useSubmit } from "@/lib/form";
import { t } from "@/lib/i18n";
import { useOrg } from "@/lib/org";
export default function Settings() {
  const { org, can, send, refresh, href } = useOrg(), [daily, setDaily] = useState(org.dailyEmail);
  const [f, set] = useState<Business>({ name: org.name, category: org.category, phone: org.phone ?? "", email: org.email ?? "", address: org.address ?? "", gstin: org.gstin ?? "", invoicePrefix: org.invoicePrefix, taxInclusive: org.taxInclusive });
  const save = useSubmit(() => send("", { ...f, dailyEmail: daily }, "PATCH"), () => { toast.success(t("Settings saved")); void refresh("org"); });
  if (!can("settings.manage")) return <Failed error={{ status: 403, message: "Only an owner can change business settings." }} />;
  return <div className="max-w-2xl space-y-5"><Panel className="p-6"><form noValidate onSubmit={(e) => { e.preventDefault(); void save.submit(); }}><BusinessFields f={f} set={set} errors={save.errors} /><div className="mt-5 border-t border-rule pt-5"><Toggle checked={daily} onChange={setDaily} label="Email me a summary every morning" hint="Yesterday's sales and profit, overdue bills and what is running low. Goes to every owner." /></div><Button type="submit" className="mt-6" busy={save.busy}>Save settings</Button></form></Panel>
    <Panel className="flex flex-wrap items-center justify-between gap-4 p-6"><div className="max-w-sm"><h2 className="text-[1.0625rem]">{t("Shops and godowns")}</h2><p className="mt-0.5 text-[0.9375rem] text-ink-2">{t("Keep stock in more than one place and move it between them.")}</p></div><LinkButton variant="outline" href="/app/inventory?tab=places"><MapPin />Manage locations</LinkButton></Panel>
    {can("data.export") && <Panel className="flex flex-wrap items-center justify-between gap-4 p-6"><div className="max-w-sm"><h2 className="text-[1.0625rem]">{t("Your data is yours")}</h2><p className="mt-0.5 text-[0.9375rem] text-ink-2">{t("Download every product, bill, payment and entry in one file.")}</p></div><a href={href("/export")} className={btn({ variant: "outline" })}><Download />{t("Download everything")}</a></Panel>}</div>;
}
