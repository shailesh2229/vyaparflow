"use client";
import { Menu as Bars } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { GITHUB_URL, PORTFOLIO_URL, SUPPORT_EMAIL } from "@/lib/site";
import { TryDemo } from "./demo";
import { Logo } from "./logo";
import { Menu, MenuLink } from "./ui";

const NAV = [["/#features", "Features"], ["/#how", "How it works"], ["/#security", "Security"], ["/#pricing", "Pricing"], ["/docs", "Documentation"]] as const;
const FOOT: [string, [string, string][]][] = [
  ["Product", [["/#features", "Features"], ["/#pricing", "Pricing"], ["/#security", "Security"], ["/#faq", "Questions"]]],
  ["Help", [["/docs", "Documentation"], ["/docs#api", "API reference"], ["/contact", "Contact"]]],
  ["Developers", [["/architecture", "Architecture"], ["/api/v1/docs", "API documentation"], ["/case-study", "Case study"], ...(GITHUB_URL ? [[GITHUB_URL, "GitHub"] as [string, string]] : []), ...(PORTFOLIO_URL ? [[PORTFOLIO_URL, "Portfolio"] as [string, string]] : [])]],
  ["Legal", [["/privacy", "Privacy"], ["/terms", "Terms"]]],
];
const link = "rounded hover:underline underline-offset-4 focus-visible:outline-marigold";

export function SiteHeader({ demo }: { demo?: boolean }) {
  return (
    <header className="relative mx-auto flex max-w-[76rem] items-center justify-between gap-6 px-5 py-5 lg:px-8">
      <Link href="/" className="rounded text-white focus-visible:outline-marigold"><Logo /></Link>
      <nav aria-label="Main" className="flex items-center gap-6 font-medium text-white lg:gap-8">
        {NAV.map(([href, label]) => <Link key={href} href={href} className={cn(link, "max-lg:hidden")}>{label}</Link>)}
        <Link href="/login" className={link}>Sign in</Link>
        {demo && <TryDemo size="md" className="max-sm:hidden" />}
        <span className="lg:hidden"><Menu trigger={<button type="button" aria-label="Menu" className="grid size-10 place-items-center rounded-lg hover:bg-white/10 focus-visible:outline-marigold"><Bars className="size-5" /></button>}>{NAV.map(([href, label]) => <MenuLink key={href} href={href}>{label}</MenuLink>)}</Menu></span>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mx-auto max-w-[76rem] px-5 pb-10 pt-12 text-thread lg:px-8">
      <div className="grid gap-10 border-t border-thread/25 pt-10 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
        <div><Logo className="text-white" /><p className="mt-3 max-w-xs">Billing, stock and khata for Indian shops.</p>{SUPPORT_EMAIL && <a href={`mailto:${SUPPORT_EMAIL}`} className={cn(link, "mt-3 inline-block break-all font-medium text-white")}>{SUPPORT_EMAIL}</a>}</div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4 md:contents">{FOOT.map(([title, links]) => <nav key={title} aria-label={title}><h2 className="text-[0.9375rem] font-semibold text-white">{title}</h2><ul className="mt-3 space-y-2">{links.map(([href, label]) => <li key={href}>{/^\/(?!api)/.test(href) ? <Link href={href} className={link}>{label}</Link> : <a href={href} className={link} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{label}</a>}</li>)}</ul></nav>)}</div>
      </div>
    </footer>
  );
}
