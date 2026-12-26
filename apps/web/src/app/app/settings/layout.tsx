"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOrg } from "@/lib/org";
export default function Layout({ children }: { children: React.ReactNode }) {
  const path = usePathname(), { can } = useOrg();
  const tabs = [...(can("settings.manage") ? [["/app/settings", "Business"]] : []), ...(can("subscription.manage") ? [["/app/settings/billing", "Plan and billing"]] : []), ["/app/settings/account", "Your account"]] as [string, string][];
  return <><h1 className="mb-4 text-[1.75rem]">{t("Settings")}</h1><nav aria-label="Settings" className="no-bar mb-6 flex gap-6 overflow-x-auto border-b border-rule-2">{tabs.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent pb-2.5 font-medium text-ink-2 hover:text-ink", path === href && "border-madder text-ink")}>{t(label)}</Link>)}</nav>{children}</>;
}
