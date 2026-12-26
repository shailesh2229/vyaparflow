"use client";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Preparing } from "@/components/demo";
import { HomeLoading } from "@/components/loading";
import { Mark } from "@/components/logo";
import { Shell } from "@/components/shell";
import { Failed, PageLoading, Skeleton } from "@/components/ui";
import { OrgProvider } from "@/lib/org";

/** The app's own outline, so the page doesn't jump when the books open. */
function Opening() {
  const home = usePathname() === "/app";
  return (
  <div role="status" aria-label="Opening your books" className="min-h-dvh lg:pl-60">
    <aside className="cloth fixed inset-y-0 left-0 hidden w-60 lg:block"><div className="flex items-center gap-3 p-5"><Mark className="animate-pulse" /><i className="h-4 w-28 rounded bg-white/15" /></div><div className="mt-3 space-y-5 px-6">{Array.from({ length: 9 }, (_, i) => <i key={i} className="block h-4 rounded bg-white/10" style={{ width: `${50 + ((i * 17) % 40)}%` }} />)}</div><div className="stitch-y absolute inset-y-3 right-1.5 opacity-55" /></aside>
    <div className="flex h-14 items-center gap-3 border-b border-rule px-4 lg:px-8"><Mark className="animate-pulse lg:hidden" /><Skeleton className="h-8 w-72 max-w-[60%] rounded-lg" /></div>
    <div className="mx-auto max-w-[84rem] px-4 py-6 lg:px-8 lg:py-8"><div className="mb-5 empty:hidden"><Preparing /></div>{home ? <HomeLoading /> : <PageLoading />}</div>
  </div>
  );
}
export default function Layout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Opening />}><OrgProvider fallback={<Opening />} failed={(e, retry) => <div className="grid min-h-dvh place-items-center"><Failed error={e} retry={retry} /></div>}><Shell>{children}</Shell></OrgProvider></Suspense>;
}
