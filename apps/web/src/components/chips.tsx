"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** One row of choices that slides sideways. The edge fades where there is more, and the chosen one is brought into view. */
export function Chips({ label, value, options, onChange, className }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; className?: string }) {
  const row = useRef<HTMLDivElement>(null), [more, setMore] = useState({ left: false, right: false });
  const slide = (left: number) => row.current?.scrollTo({ left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  useEffect(() => {
    const el = row.current!;
    const read = () => { const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4; setMore((m) => (m.left === left && m.right === right ? m : { left, right })); };
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener("scroll", read); };
  }, [options.length]);
  useEffect(() => { const el = row.current!, on = el.querySelector<HTMLElement>("[aria-pressed=true]"); if (on) slide(on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2); }, [value, options.length]);
  const fade = `linear-gradient(to right, ${more.left ? "transparent 1.75rem, #000 4rem" : "#000 0"}, ${more.right ? "#000 calc(100% - 4rem), transparent calc(100% - 1.75rem)" : "#000 100%"})`;
  const arrow = "absolute inset-y-0 z-1 grid w-10 place-items-center text-ink-2 hover:text-ink";
  return (
    <div role="group" aria-label={label} className={cn("relative", className)}>
      {/* The arrows repeat what swiping and Tab already do, so they stay out of the keyboard and screen reader order. */}
      {more.left && <button type="button" tabIndex={-1} aria-hidden onClick={() => slide(row.current!.scrollLeft - row.current!.clientWidth * 0.7)} className={cn(arrow, "left-0")}><ChevronLeft className="size-5" /></button>}
      <div ref={row} className="no-bar relative flex gap-2 overflow-x-auto overscroll-x-contain" style={{ maskImage: fade, WebkitMaskImage: fade }}>
        {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn("h-10 shrink-0 whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--color-rule-2)] hover:text-ink focus-visible:-outline-offset-2 lg:h-8 lg:px-3.5 lg:text-[0.875rem]", value === o.value && "bg-solid text-on-solid shadow-none hover:text-on-solid")}>{o.label}</button>)}
      </div>
      {more.right && <button type="button" tabIndex={-1} aria-hidden title={t("More categories")} onClick={() => slide(row.current!.scrollLeft + row.current!.clientWidth * 0.7)} className={cn(arrow, "right-0")}><ChevronRight className="size-5" /></button>}
    </div>
  );
}
