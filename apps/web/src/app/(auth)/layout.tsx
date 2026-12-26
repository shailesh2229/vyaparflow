import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/logo";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="cloth relative flex flex-col justify-between p-6 text-thread lg:p-12">
        <Link href="/" className="w-fit rounded text-white focus-visible:outline-marigold"><Logo /></Link>
        <p className="mt-16 hidden max-w-md text-[2.5rem] font-[650] leading-[1.08] tracking-tight text-white [font-stretch:86%] [text-wrap:balance] lg:block">The red book on the counter, without the late-night totals.</p>
        <div className="stitch-y absolute inset-y-5 right-2.5 hidden opacity-60 lg:block" aria-hidden /><div className="stitch-x absolute inset-x-5 bottom-2 opacity-60 lg:hidden" aria-hidden />
      </div>
      <main className="flex items-start justify-center px-5 py-10 lg:items-center"><div className="w-full max-w-[25rem]"><Suspense>{children}</Suspense></div></main>
    </div>
  );
}
