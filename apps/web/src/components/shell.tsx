"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Command } from "cmdk";
import { BarChart3, Bell, BookUser, Boxes, Building2, ChevronsUpDown, CreditCard, Download, Eye, EyeOff, History, Home, Languages, LogOut, Menu as MenuIcon, Monitor, Moon, Package, Plus, Receipt, Search, Settings, ShieldCheck, ShoppingCart, Sun, TrendingUp, Truck, UserRound, Users, Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as D, Popover } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import type { Permission } from "@vyapar/shared/access";
import { toast } from "sonner";
import { post } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, maskText, money, qty } from "@/lib/format";
import { currentLang, LANGS, setLang, t, type Lang } from "@/lib/i18n";
import { useFirst } from "@/lib/pick";
import { useData, useOrg } from "@/lib/org";
import { useTheme, type Theme } from "@/lib/prefs";
import { Busy } from "./busy";
import { DemoBar, ROLE_NAME as ROLE } from "./demo";
import { useInstall } from "./install";
import { Mark } from "./logo";
import { Failed, btn, Kbd, Menu, MenuItem, MenuLabel, MenuLine, MenuLink } from "./ui";

type Nav = { href: string; label: string; icon: typeof Home; need: Permission };
const GROUPS: { label?: string; items: Nav[] }[] = [
  { items: [{ href: "/app", label: "Home", icon: Home, need: "dashboard.view" }] },
  { label: "Sell", items: [{ href: "/app/sales", label: "Sales", icon: Receipt, need: "invoices.view" }, { href: "/app/customers", label: "Customers", icon: BookUser, need: "customers.manage" }] },
  { label: "Stock", items: [{ href: "/app/products", label: "Products", icon: Package, need: "products.view" }, { href: "/app/inventory", label: "Inventory", icon: Boxes, need: "inventory.view" }, { href: "/app/purchases", label: "Purchases", icon: Truck, need: "suppliers.view" }, { href: "/app/suppliers", label: "Suppliers", icon: Building2, need: "suppliers.view" }] },
  { label: "Money", items: [{ href: "/app/expenses", label: "Expenses", icon: Wallet, need: "expenses.manage" }, { href: "/app/reports", label: "Reports", icon: BarChart3, need: "reports.view" }, { href: "/app/forecast", label: "Forecast", icon: TrendingUp, need: "reports.view" }] },
  { label: "Business", items: [{ href: "/app/team", label: "Team", icon: Users, need: "team.manage" }, { href: "/app/activity", label: "Activity", icon: History, need: "audit.view" }, { href: "/app/settings", label: "Settings", icon: Settings, need: "settings.manage" }] },
];
const active = (path: string, href: string) => (href === "/app" ? path === href : path.startsWith(href));

function NavLinks({ onGo }: { onGo?: () => void }) {
  const { can } = useOrg(), path = usePathname();
  return (
    <nav aria-label={t("Main")} className="no-bar flex-1 space-y-4 overflow-y-auto px-3 py-4">
      {GROUPS.map((g, i) => { const items = g.items.filter((x) => can(x.need)); return items.length > 0 && (
        <div key={i}>{g.label && <p className="mb-1 px-3 text-[0.8125rem] font-semibold text-[#f5cf8b]">{t(g.label)}</p>}
          {items.map((x) => { const on = active(path, x.href); return <Link key={x.href} href={x.href} onClick={onGo} aria-current={on ? "page" : undefined} className={cn("flex h-9 items-center gap-3 rounded-lg px-3 font-medium text-white transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-marigold", on && "bg-page text-ink hover:bg-page hover:text-ink")}><x.icon className={cn("size-[1.1rem]", on ? "text-madder" : "text-thread")} strokeWidth={2} />{t(x.label)}</Link>; })}
        </div>); })}
    </nav>
  );
}

function OrgSwitch() {
  const { me, org, switchTo } = useOrg(), router = useRouter();
  return (
    <Menu align="start" trigger={<button type="button" className="mx-3 mt-3 flex items-center gap-3 rounded-lg p-2 text-left text-white transition-colors hover:bg-white/8 focus-visible:outline-marigold"><Mark /><span className="min-w-0 flex-1"><span className="block truncate font-semibold leading-tight">{org.name}</span><span className="block text-[0.8125rem] text-thread">{t(ROLE[org.role])}</span></span><ChevronsUpDown className="size-4 shrink-0 text-thread" /></button>}>
      <MenuLabel>Your businesses</MenuLabel>
      {me.organizations.map((o) => <MenuItem key={o.id} checked={o.id === org.id} onSelect={() => o.id !== org.id && switchTo(o.id)}><span className="min-w-0"><span className="block truncate font-medium">{o.name}</span><span className="block text-[0.8125rem] text-ink-2">{t(ROLE[o.role])}</span></span></MenuItem>)}
      <MenuLine /><MenuItem onSelect={() => router.push("/onboarding")}><Plus />Add a business</MenuItem>
    </Menu>
  );
}

function Bells() {
  const { send, refresh } = useOrg(), { data } = useData<{ rows: { id: string; type: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean }[]; unread: number }>("notifications", "/notifications");
  const [open, setOpen] = useState(false);
  const unread = data?.unread ?? 0;
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o && unread) void send("/notifications/read").then(() => refresh("notifications")); }}>
      <Popover.Trigger className={btn({ variant: "ghost", size: "icon" }, "relative")}><Bell /><span className="sr-only">{t("Alerts")}</span>{unread > 0 && <span className="absolute right-0.5 top-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-cover-lift px-1 text-[0.6875rem] font-bold leading-none text-white">{unread > 9 ? "9+" : unread}</span>}</Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 flex max-h-[70dvh] w-[min(24rem,calc(100vw-1.5rem))] animate-[rise_140ms_var(--ease-out)] flex-col rounded-xl bg-page shadow-pop ring-1 ring-rule">
        <h2 className="border-b border-rule px-4 py-3 text-[1.0625rem]">{t("Alerts")}</h2>
        <div className="overflow-y-auto">
          {!data?.rows.length && <p className="px-4 py-10 text-center text-ink-2">{t("Nothing yet. Low stock and overdue bills show up here.")}</p>}
          {data?.rows.map((n) => <Link key={n.id} href={n.link ?? "/app"} onClick={() => setOpen(false)} className="flex gap-3 border-b border-rule px-4 py-3 last:border-0 hover:bg-wash"><span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-cover-lift")} aria-label={n.read ? undefined : "New"} /><span className="min-w-0"><span className="block font-medium leading-snug">{maskText(n.title)}</span>{n.body && <span className="block text-[0.875rem] text-ink-2">{maskText(n.body)}</span>}<span className="text-[0.8125rem] text-ink-3">{ago(n.createdAt)}</span></span></Link>)}
        </div>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
  );
}

function Palette({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const { can } = useOrg(), router = useRouter();
  const [text, setText] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const id = setTimeout(() => setQ(text.trim()), 160); return () => clearTimeout(id); }, [text]);
  const on = open && q.length > 1, e = encodeURIComponent(q);
  const products = useData("products", `/products?pageSize=5&q=${e}`, on), customers = useData("customers", `/customers?pageSize=5&q=${e}`, on), bills = useData("invoices", `/invoices?pageSize=5&q=${e}`, on);
  const go = (href: string) => { setOpen(false); setText(""); router.push(href); };
  const row = "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 data-[selected=true]:bg-desk [&_svg]:size-4 [&_svg]:text-ink-2";
  const heading = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[0.8125rem] [&_[cmdk-group-heading]]:text-ink-3";
  const pages = [...(can("invoices.create") ? [{ href: "/app/sales/new", label: "New sale", icon: ShoppingCart }] : []), ...(can("purchases.manage") ? [{ href: "/app/purchases/new", label: "New purchase", icon: Truck }] : []), ...GROUPS.flatMap((g) => g.items.filter((i) => can(i.need)))].filter((p) => !text || `${p.label} ${t(p.label)}`.toLowerCase().includes(text.toLowerCase()));
  const first = useFirst([...pages.map((p) => p.href), ...(on ? [products, customers, bills].flatMap((x) => x.data?.rows.map((r: any) => r.id) ?? []) : [])]);
  return (
    <D.Root open={open} onOpenChange={setOpen}><D.Portal><D.Overlay className="fixed inset-0 z-40 animate-[fade_120ms] bg-scrim" />
      <D.Content aria-describedby={undefined} className="fixed inset-x-3 top-[12dvh] z-50 mx-auto max-w-xl animate-[rise_160ms_var(--ease-out)] overflow-hidden rounded-2xl bg-page shadow-pop"><D.Title className="sr-only">{t("Search")}</D.Title>
        <Command shouldFilter={false} loop {...first}>
          <div className="flex items-center gap-3 border-b border-rule px-4"><Search className="size-5 text-ink-3" /><Command.Input value={text} onValueChange={setText} placeholder={t("Find a product, customer, bill or page")} className="h-14 flex-1 bg-transparent text-[1.0625rem] outline-none placeholder:text-ink-3" /></div>
          <Command.List className="max-h-[55dvh] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-8 text-center text-ink-2">{on ? t("No matches.") : t("Keep typing.")}</Command.Empty>
            {pages.length > 0 && <Command.Group heading={t("Go to")} className={heading}>{pages.map((p) => <Command.Item key={p.href} value={p.href} onSelect={() => go(p.href)} className={row}><p.icon />{t(p.label)}</Command.Item>)}</Command.Group>}
            {on && products.data?.rows.length > 0 && <Command.Group heading={t("Products")} className={heading}>{products.data.rows.map((p: any) => <Command.Item key={p.id} value={p.id} onSelect={() => go(`/app/products/${p.id}`)} className={row}><Package /><span className="flex-1">{p.name}</span><span className="text-[0.875rem] text-ink-2">{qty(p.stock, p.unit)}</span></Command.Item>)}</Command.Group>}
            {on && customers.data?.rows.length > 0 && <Command.Group heading={t("Customers")} className={heading}>{customers.data.rows.map((c: any) => <Command.Item key={c.id} value={c.id} onSelect={() => go(`/app/customers/${c.id}`)} className={row}><UserRound /><span className="flex-1">{c.name}</span>{c.balance > 0 && <span className="text-[0.875rem] text-bad">owes {money(c.balance)}</span>}</Command.Item>)}</Command.Group>}
            {on && bills.data?.rows.length > 0 && <Command.Group heading={t("Bills")} className={heading}>{bills.data.rows.map((b: any) => <Command.Item key={b.id} value={b.id} onSelect={() => go(`/app/sales/${b.id}`)} className={row}><Receipt /><span className="flex-1">{b.number ?? t("Draft")} <span className="text-ink-2">{b.customerName ?? t("Walk-in")}</span></span><span className="tnum">{money(b.total)}</span></Command.Item>)}</Command.Group>}
          </Command.List>
        </Command>
      </D.Content></D.Portal></D.Root>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { me, org, can, hidden, setHidden } = useOrg(), { theme, setTheme } = useTheme(), { ready: canInstall, install } = useInstall(), path = usePathname(), router = useRouter(), client = useQueryClient();
  const [find, setFind] = useState(false), [drawer, setDrawer] = useState(false), [sent, setSent] = useState(false), [mac, setMac] = useState(true);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind((o) => !o); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);
  const signOut = async () => { await post("/auth/logout").catch(() => undefined); client.clear(); router.replace("/login"); };
  const selling = path === "/app/sales/new";
  const item = GROUPS.flatMap((g) => g.items).findLast((i) => active(path, i.href)), page = selling ? t("New sale") : item && t(item.label);
  // Settings guards its own tabs, because everyone may open their account. The API checks every request regardless.
  const blocked = item && item.href !== "/app/settings" && !can(item.need);
  // Next puts the site title back whenever the address changes, filters included, so keep ours in place.
  useEffect(() => {
    const title = page ? `${page} · ${org.name}` : "VyaparFlow", keep = () => { if (document.title !== title) document.title = title; };
    keep(); const o = new MutationObserver(keep); o.observe(document.head, { childList: true, subtree: true, characterData: true }); return () => o.disconnect();
  }, [page, org.name]);
  const tabs = GROUPS.flatMap((g) => g.items).filter((i) => ["/app", "/app/sales", "/app/products", "/app/customers"].includes(i.href) && can(i.need));
  return (
    <div className="min-h-dvh lg:pl-60">
      <a href="#main" className="sr-only z-50 rounded-lg bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">{t("Skip to content")}</a>
      <Busy />
      <aside className="cloth fixed inset-y-0 left-0 z-30 hidden w-60 flex-col lg:flex"><OrgSwitch /><NavLinks /><div className="stitch-y absolute inset-y-3 right-1.5 opacity-55" aria-hidden /></aside>
      <DemoBar />
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-rule bg-desk px-4 lg:px-8">
        <button type="button" aria-label={t("Open menu")} onClick={() => setDrawer(true)} className={btn({ variant: "ghost", size: "icon" }, "-ml-2 lg:hidden")}><MenuIcon /></button>
        <span className="min-w-0 flex-1 truncate font-semibold lg:hidden">{org.name}</span>
        <button type="button" onClick={() => setFind(true)} className="hidden h-9 w-80 items-center gap-2.5 rounded-lg bg-page px-3 text-ink-3 shadow-[inset_0_0_0_1px_var(--color-rule-2)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--color-ink-3)] lg:flex"><Search className="size-4" /><span className="flex-1 text-left">{t("Find anything")}</span><Kbd>{mac ? "⌘" : "Ctrl"} K</Kbd></button>
        <button type="button" aria-label={t("Find anything")} onClick={() => setFind(true)} className={btn({ variant: "ghost", size: "icon" }, "lg:hidden")}><Search /></button>
        <span className="hidden flex-1 lg:block" />
        <button type="button" aria-pressed={hidden} aria-label={hidden ? t("Show amounts") : t("Hide amounts")} title={hidden ? t("Show amounts") : t("Hide amounts")} onClick={() => setHidden(!hidden)} className={btn({ variant: "ghost", size: "icon" }, hidden ? "bg-ink/8 text-ink" : undefined)}>{hidden ? <EyeOff /> : <Eye />}</button>
        <Bells />
        <Menu trigger={<button type="button" className="grid size-9 place-items-center rounded-full bg-solid text-[0.875rem] font-semibold text-on-solid"><span className="sr-only">{t("Your account")}</span>{me.user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</button>}>
          <div className="px-2.5 pb-2 pt-1.5"><p className="font-semibold">{me.user.name}</p><p className="text-[0.875rem] text-ink-2">{me.user.email}</p></div><MenuLine />
          <MenuLink href="/app/settings/account"><UserRound />Your account</MenuLink>
          {can("subscription.manage") && <MenuLink href="/app/settings/billing"><CreditCard />Plan and billing</MenuLink>}
          {me.user.isPlatformAdmin && <MenuLink href="/admin"><ShieldCheck />Platform</MenuLink>}
          <MenuLine /><MenuLabel>Look</MenuLabel>
          <div role="group" aria-label={t("Look")} className="flex gap-1 px-1.5 pb-1.5">{([["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Monitor, "Device"]] as const).map(([v, Icon, label]) => <button key={v} type="button" aria-pressed={theme === v} onClick={() => setTheme(v as Theme)} className={cn("flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[0.8125rem] font-medium text-ink-2 hover:bg-desk hover:text-ink", theme === v && "bg-ink/8 text-ink")}><Icon className="size-4" />{t(label)}</button>)}</div>
          <MenuLabel><span className="flex items-center gap-1.5"><Languages className="size-3.5" />{t("Language")}</span></MenuLabel>
          <div role="group" aria-label={t("Language")} className="flex gap-1 px-1.5 pb-1.5">{(Object.keys(LANGS) as Lang[]).map((l) => <button key={l} type="button" lang={l} aria-pressed={currentLang() === l} onClick={() => currentLang() !== l && setLang(l)} className={cn("h-9 flex-1 rounded-lg px-2 text-[0.8125rem] font-medium text-ink-2 hover:bg-desk hover:text-ink", currentLang() === l && "bg-ink/8 text-ink")}>{LANGS[l]}</button>)}</div>
          <MenuLine />{canInstall && <MenuItem onSelect={() => void install()}><Download />Install the app</MenuItem>}<MenuItem onSelect={() => void signOut()}><LogOut />Sign out</MenuItem>
        </Menu>
        {can("invoices.create") && !selling && <Link href="/app/sales/new" className={btn({ variant: "accent" }, "ml-1 hidden h-9 sm:inline-flex")}><Plus />{t("New sale")}</Link>}
      </header>
      {!me.user.verified && <div className="flex flex-wrap items-center justify-center gap-x-3 border-b border-warn/25 bg-warn-wash px-4 py-2 text-[0.9375rem] text-warn">{t("Confirm your email to invite people and email bills.")}<button type="button" disabled={sent} className="font-semibold underline underline-offset-2 disabled:no-underline" onClick={() => void post("/auth/resend-verification").then(() => { setSent(true); toast.success(`Sent to ${me.user.email}`); })}>{sent ? t("Email sent") : t("Send the email again")}</button>{me.devTools && <Link href="/dev/mail" className="font-semibold underline underline-offset-2">{t("Open local inbox")}</Link>}</div>}
      <main id="main" className={cn("mx-auto w-full max-w-[84rem] px-4 py-6 lg:px-8 lg:py-8", selling ? "pb-28 lg:pb-8" : "pb-24 lg:pb-12")}>{blocked ? <Failed error={{ status: 403, message: "Ask an owner if you need this page." }} /> : children}</main>

      {!selling && <nav aria-label={t("Quick")} className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-rule bg-page pb-[env(safe-area-inset-bottom)] lg:hidden">
        {[...tabs.slice(0, 2), null, ...tabs.slice(2)].map((x) => x ? <Link key={x.href} href={x.href} aria-current={active(path, x.href) ? "page" : undefined} className={cn("flex h-15 flex-col items-center justify-center gap-0.5 text-[0.75rem] font-medium text-ink-2", active(path, x.href) && "text-madder")}><x.icon className="size-5" />{t(x.label)}</Link>
          : <Link key="new" href="/app/sales/new" aria-label={t("New sale")} className="grid place-items-center"><span className="grid size-11 place-items-center rounded-full bg-marigold text-on-accent"><Plus className="size-6" /></span></Link>)}
      </nav>}
      <D.Root open={drawer} onOpenChange={setDrawer}><D.Portal><D.Overlay className="fixed inset-0 z-40 animate-[fade_160ms] bg-scrim lg:hidden" /><D.Content aria-describedby={undefined} className="cloth fixed inset-y-0 left-0 z-50 flex w-72 animate-[fade_160ms] flex-col lg:hidden"><D.Title className="sr-only">{t("Menu")}</D.Title><D.Close aria-label={t("Close menu")} className="absolute -right-11 top-3 grid size-9 place-items-center rounded-full bg-page"><X className="size-5" /></D.Close><OrgSwitch /><NavLinks onGo={() => setDrawer(false)} /></D.Content></D.Portal></D.Root>
      <Palette open={find} setOpen={setFind} />
    </div>
  );
}
