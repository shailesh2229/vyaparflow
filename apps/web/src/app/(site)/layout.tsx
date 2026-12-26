import { SiteFooter, SiteHeader } from "@/components/site";
export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col bg-page"><div className="cloth relative pb-3 text-thread"><SiteHeader /><div className="stitch-x absolute inset-x-5 bottom-2 opacity-60" aria-hidden /></div><main className="mx-auto w-full max-w-[76rem] flex-1 px-5 py-14 lg:px-8 lg:py-20">{children}</main><div className="cloth"><SiteFooter /></div></div>;
}
