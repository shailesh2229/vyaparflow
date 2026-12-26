import { Mail } from "lucide-react";
import Link from "next/link";
import { TryDemo } from "@/components/demo";
import { SUPPORT_EMAIL } from "@/lib/site";
export const metadata = { title: "Contact" };
const ABOUT = [["Something isn't working", "Tell us what you pressed, what you expected and what happened. The bill number helps."], ["A question about your plan", "Include your shop's name as it appears in the app."], ["A security problem", "Write \"Security\" in the subject and don't share it publicly until it is fixed."]];
export default function Contact() {
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
      <div><h1 className="text-[2.5rem] sm:text-[3rem]">{SUPPORT_EMAIL ? "Write to us" : "Contact"}</h1>{SUPPORT_EMAIL ? <><p className="mt-4 max-w-md text-[1.1875rem] text-ink-2">One address for help, billing and everything else.</p><a href={`mailto:${SUPPORT_EMAIL}`} className="mt-8 inline-flex items-center gap-3 break-all rounded text-[1.25rem] font-semibold underline underline-offset-4"><Mail className="size-5 shrink-0" aria-hidden />{SUPPORT_EMAIL}</a></> : <p className="mt-4 max-w-md text-[1.1875rem] text-ink-2">Our support address isn't ready yet. It will appear on this page.</p>}
        <p className="mt-10 text-ink-2">Most answers are in the <Link href="/docs" className="font-semibold text-ink underline underline-offset-4">documentation</Link>.</p><TryDemo variant="outline" size="md" className="mt-4" /></div>
      <dl className={SUPPORT_EMAIL ? undefined : "hidden"}>{ABOUT.map(([t, d]) => <div key={t} className="border-t border-rule-2 py-6"><dt className="text-[1.25rem] font-semibold">{t}</dt><dd className="mt-1 max-w-md text-[1.0625rem] text-ink-2">{d}</dd></div>)}</dl>
    </div>
  );
}
