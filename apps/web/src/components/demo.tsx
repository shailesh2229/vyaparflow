"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Calculator, ClipboardList, Crown, Loader2, LogOut, Receipt, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Role } from "@vyapar/shared/access";
import { api, ApiError, post } from "@/lib/api";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { rememberOrg, useOrg } from "@/lib/org";
import { Button, Menu, MenuItem, MenuLabel, Modal } from "./ui";

export type DemoRole = Role | "operator";
export const ROLE_NAME: Record<Role, string> = { owner: "Owner", manager: "Manager", accountant: "Accountant", staff: "Staff" };
export const DEMO_ROLES: { role: Role; who: string; what: string; icon: LucideIcon }[] = [
  { role: "owner", who: "Asha Patel", what: "Sees sales, profit, team and settings", icon: Crown },
  { role: "manager", who: "Rohan Mehta", what: "Runs stock, orders and returns", icon: ClipboardList },
  { role: "accountant", who: "Neha Shah", what: "Follows dues, expenses and reports", icon: Calculator },
  { role: "staff", who: "Imran Sheikh", what: "Makes bills. Never sees cost or profit", icon: Receipt },
];
/** A full page load, so nothing one role was shown stays in memory for the next. */
export async function enterDemo(role: DemoRole) {
  const { orgId } = await post<{ orgId: string | null }>("/auth/demo", { role });
  // Knowing the shop already lets the next page ask for everything at once instead of one thing after another.
  if (orgId) { rememberOrg(orgId); try { sessionStorage.setItem(PREPARING, "1"); } catch { /* private mode */ } }
  location.assign(role === "operator" ? "/admin" : "/app");
}
const PREPARING = "vyapar.preparing";
/** Said while the sample shop opens, from the press of the button until its first screen. */
export function Preparing({ now }: { now?: boolean }) {
  const [on, setOn] = useState(!!now);
  useEffect(() => { try { if (sessionStorage.getItem(PREPARING)) setOn(true); } catch { /* private mode */ } }, []);
  return on ? <p className="flex items-center gap-2.5 font-medium text-ink-2"><Loader2 className="size-4 animate-spin" aria-hidden />{t("Preparing your sample business.")}</p> : null;
}

function useEnter() {
  const [busy, setBusy] = useState<DemoRole | null>(null);
  return { busy, enter: (role: DemoRole) => { setBusy(role); void enterDemo(role).catch((e: unknown) => { setBusy(null); toast.error(e instanceof ApiError && e.status === 404 ? "The live demo is switched off on this server." : (e as Error).message); }); } };
}
export function DemoRoles({ className }: { className?: string }) {
  const { busy, enter } = useEnter();
  return (
    <div className={className}>
      <ul className="grid gap-2 sm:grid-cols-2">{DEMO_ROLES.map((r) => <li key={r.role}><button type="button" disabled={!!busy} onClick={() => enter(r.role)} className="group flex h-full w-full items-start gap-3 rounded-xl bg-page p-3.5 text-left shadow-[inset_0_0_0_1px_var(--color-rule-2)] transition-shadow hover:shadow-[inset_0_0_0_2px_var(--color-ink)] disabled:opacity-60">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-madder/10 text-madder">{busy === r.role ? <Loader2 className="size-4 animate-spin" /> : <r.icon className="size-4" />}</span>
        <span className="min-w-0"><span className="flex items-center gap-1 font-semibold">{t(ROLE_NAME[r.role])}<ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden /></span><span className="block text-[0.875rem] leading-snug text-ink-2">{r.what}</span></span></button></li>)}</ul>
      {busy && busy !== "operator" && <div role="status" className="mt-4"><Preparing now /></div>}
      <button type="button" disabled={!!busy} onClick={() => enter("operator")} className="mt-3 inline-flex items-center gap-2 rounded text-[0.875rem] text-ink-2 underline underline-offset-3 hover:text-ink"><ShieldCheck className="size-4" />{t("Open the platform operator's view")}</button>
    </div>
  );
}
/** "Try Live Demo": choose who to be, and go straight in. */
export function TryDemo({ className, variant = "accent", size = "lg", children = "Try Live Demo" }: { className?: string; variant?: "accent" | "primary" | "outline"; size?: "md" | "lg"; children?: string }) {
  const [open, setOpen] = useState(false), health = useQuery<{ demo: boolean }>({ queryKey: ["health"], queryFn: () => api("/health"), enabled: open });
  return <><Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>{children}</Button>
    <Modal open={open} onClose={() => setOpen(false)} wide title="Who would you like to be?" sub="Karnavati Dairy is a made-up shop with three months of trade. No account needed.">{health.data && !health.data.demo ? <p className="py-6 text-center text-ink-2">{t("The live demo is switched off on this server.")}</p> : <DemoRoles />}</Modal></>;
}
export function DemoBar() {
  const { me, org } = useOrg(), { busy, enter } = useEnter(), [leaving, setLeaving] = useState(false);
  useEffect(() => { try { sessionStorage.removeItem(PREPARING); } catch { /* private mode */ } }, []);
  if (!me.user.isDemo) return null;
  const exit = async () => { setLeaving(true); await post("/auth/logout").catch(() => undefined); location.assign("/"); };
  return (
    <div role="region" aria-label={t("Live demo")} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-marigold px-4 py-1.5 text-[0.875rem] text-on-accent lg:px-8">
      <span className="flex min-w-0 flex-1 items-center gap-2"><Users className="size-4 shrink-0" aria-hidden /><span className="min-w-0"><strong className="font-semibold">{t("Live demo")}</strong><span className="max-sm:hidden"> · {t("You are signed in as {name} ({role}). Sample data, so try anything.", { name: me.user.name, role: t(ROLE_NAME[org.role]) })}</span><span className="sm:hidden"> · {t(ROLE_NAME[org.role])}</span></span></span>
      <span className="flex items-center gap-1.5">
        <Menu trigger={<button type="button" disabled={!!busy} className={bar}>{busy && <Loader2 className="size-3.5 animate-spin" />}{t("Switch role")}</button>}><MenuLabel>See the shop as</MenuLabel>{DEMO_ROLES.map((r) => <MenuItem key={r.role} checked={r.role === org.role} onSelect={() => r.role !== org.role && enter(r.role)}><r.icon /><span><span className="block font-medium">{t(ROLE_NAME[r.role])}</span><span className="block text-[0.8125rem] text-ink-2">{r.who}</span></span></MenuItem>)}</Menu>
        <button type="button" disabled={leaving} onClick={() => void exit()} className={bar}><LogOut className="size-3.5" aria-hidden />{t("Exit demo")}</button>
      </span>
    </div>
  );
}
const bar = cn("inline-flex h-7 items-center gap-1.5 rounded-md bg-on-accent/10 px-2.5 font-semibold transition-colors hover:bg-on-accent/20 focus-visible:outline-on-accent");
