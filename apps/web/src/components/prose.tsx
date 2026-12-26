import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
const id = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
export type Part = { title: string; id?: string; body: ReactNode };
/** Long reading: a contents list beside one column of text. */
export function Prose({ title, intro, parts }: { title: string; intro: ReactNode; parts: Part[] }) {
  return (
    <div className="grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16">
      <nav aria-label="On this page" className="h-fit max-lg:hidden lg:sticky lg:top-10"><ul className="space-y-2 border-l border-rule-2">{parts.map((p) => <li key={p.title}><a href={`#${p.id ?? id(p.title)}`} className="-ml-px block border-l-2 border-transparent py-0.5 pl-4 text-ink-2 hover:border-madder hover:text-ink">{p.title}</a></li>)}</ul></nav>
      <article className="max-w-[42rem] text-[1.0625rem] leading-relaxed"><h1 className="text-[2.5rem] sm:text-[3rem]">{title}</h1><div className="mt-4 text-[1.1875rem] text-ink-2">{intro}</div>
        {parts.map((p) => <section key={p.title} id={p.id ?? id(p.title)} className={cn("mt-10 scroll-mt-10 border-t border-rule pt-8 text-ink-2", "[&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-4 [&_code]:rounded [&_code]:bg-ink/8 [&_code]:px-1 [&_code]:text-[0.9375rem] [&_code]:text-ink [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-3 [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5")}><h2 className="mb-3 text-[1.5rem] text-ink">{p.title}</h2>{p.body}</section>)}</article>
    </div>
  );
}
