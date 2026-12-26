import { cn } from "@/lib/cn";
/** A small red ledger: stitched spine, and a tick for the V. */
export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)}><rect width="32" height="32" rx="7" fill="#94243a" /><path d="M8.5 5v22" stroke="#f7e9dc" strokeWidth="1.8" strokeDasharray="3 2.4" strokeLinecap="round" /><path d="m13 11 4.6 11L24 9" fill="none" stroke="#f4ab1f" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Logo = ({ className }: { className?: string }) => <span className={cn("inline-flex items-center gap-2.5 text-[1.25rem] font-bold tracking-tight [font-stretch:88%]", className)}><Mark />VyaparFlow</span>;
