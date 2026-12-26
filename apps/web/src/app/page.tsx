import { PLANS } from "@vyapar/shared/access";
import { BarChart3, Check, Languages, Package, Plus, Receipt, Truck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { TryDemo } from "@/components/demo";
import { Headline, HeroThreads, LiveBill, RoleView } from "@/components/landing";
import { planLines } from "@/components/plans";
import { DashboardPreview } from "@/components/preview";
import { SiteFooter, SiteHeader } from "@/components/site";
import { LinkButton } from "@/components/ui";
import { tag } from "@/lib/format";

const FEATURES: [LucideIcon, string, string][] = [
  [Receipt, "Billing", "Scan or search, set tax and discount, and take cash, UPI, card or bank. Print the bill, save it as a PDF or send it on WhatsApp."],
  [Users, "Khata", "See who owes what and for how long. A payment clears the oldest bill first, and part payments are fine."],
  [Package, "Stock", "Keep stock in several shops and godowns. Track batches and expiry dates, and hear about it before something runs out."],
  [Truck, "Buying", "Order from suppliers, receive in parts, and always know what you owe them. Your average cost updates with every delivery."],
  [BarChart3, "Reports and forecast", "Ten reports to read, print or open in Excel, and an estimate of what will sell so you know what to reorder."],
  [Languages, "In your language", "Use it in English, Hindi or Gujarati, in light or dark, on a phone or a computer. Install it like an app."],
];
const STEPS = [["Add what you sell", "Type in a few products, or bring your whole list from a CSV file."], ["Make a bill", "Pick the items, choose how they pay, done. Paying later goes on their khata."], ["Read your day", "Stock, dues and profit are already up to date, on every phone and computer in the shop."]];
const HARD = [
  ["She pays half today", "Take what she has. The rest goes to her khata, and her next payment clears the oldest bill first."],
  ["Two counters, one last packet", "Only one sale goes through. The other is told what is left before the customer leaves."],
  ["Forty ordered, thirty arrived", "Receive thirty. Stock rises by thirty, you owe for thirty, and ten stay on order."],
  ["The milk came back", "Take the return, choose whether it goes back on the shelf, and refund or reduce what they owe."],
  ["The supplier raised the price", "Your average cost shifts with each delivery, so the profit you read is the profit you made."],
  ["Wrong bill, already saved", "Cancel it with a reason. Stock and khata go back, and the record shows who did it and when."],
];
const SAFE = [
  ["Your shop is walled off", "Every request is checked against the shop it belongs to. Another shop's bill doesn't open, even with its exact link."],
  ["Passwords are never stored", "Only a one-way argon2id hash is kept. Repeated wrong guesses are slowed down."],
  ["Every change leaves a mark", "Price, stock and settings changes are recorded with who, when, the old value and the new one."],
  ["Backed up every night", "The last seven copies are kept. Restoring from one is covered by our automated tests."],
  ["No double payments", "Press pay twice or lose the connection halfway: the money is recorded once."],
  ["Yours to take away", "The owner can download every product, bill and payment in one file, at any time."],
];
const FAQ = [
  ["Do I need a GST number?", "No. Leave tax at zero if you aren't registered. If you are, set a rate for each product, choose whether your prices already include it, and your GSTIN prints on every bill. VyaparFlow does not file your returns."],
  ["What happens if the internet drops?", "You need a connection to save a bill. If it drops while you are saving, press again when it returns: the same bill is never made twice."],
  ["Can my staff see my profit?", "No. Staff never receive cost or profit figures, not even hidden inside the page. Owners, managers and accountants do."],
  ["Can I bring my existing product list?", "Yes. Import a CSV file with names and prices. Every row is checked first, and you see the mistakes before anything is saved."],
  ["Does it work with a barcode scanner?", "Yes. A USB or Bluetooth scanner types straight into the search box, and a phone can scan with its camera."],
  ["What if I stop paying?", `You get seven days after a plan ends. Then you are back on Free, and everything you entered stays readable and downloadable.`],
];
const h2 = "text-[2rem] sm:text-[2.75rem]", wrap = "mx-auto max-w-[76rem] px-5 lg:px-8", pad = "py-20 lg:py-28";

export default function Landing() {
  return (
    <div className="bg-page [&_section]:scroll-mt-[-4rem]">
      <div className="cloth relative isolate text-thread">
        <HeroThreads />
        <SiteHeader demo />
        <main className="relative mx-auto grid max-w-[76rem] items-center gap-12 px-5 pb-20 pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16 lg:px-8 lg:pb-28 lg:pt-14">
          <div><h1 className="text-[clamp(2.75rem,7vw,4.75rem)] font-bold leading-[0.98] tracking-[-0.025em] text-white [font-stretch:80%]"><Headline text="Make the bill." /><Headline text="The books are done." /></h1><p className="mt-6 max-w-lg text-[1.1875rem] leading-relaxed">Every sale updates your stock, the customer's khata and the day's profit on its own. For Indian shops that buy, sell and give credit.</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4"><TryDemo /><Link href="/register" className="rounded font-semibold text-white underline decoration-thread/50 underline-offset-4 hover:decoration-white focus-visible:outline-marigold">Start free</Link></div></div>
          <LiveBill />
        </main>
        <div className="stitch-x absolute inset-x-5 bottom-3 opacity-60" aria-hidden />
      </div>

      <section id="preview" className={`${wrap} ${pad}`}><h2 className={`max-w-2xl ${h2}`}>Your whole shop on one page</h2><p className="mb-10 mt-3 max-w-xl text-[1.0625rem] text-ink-2">This one works. Change the period, reorder what is low, take a payment.</p><DashboardPreview /></section>

      <section id="features" className="bg-desk"><div className={`${wrap} ${pad}`}><h2 className={`max-w-2xl ${h2}`}>Everything the red book did, and the sums</h2>
        <dl className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">{FEATURES.map(([Icon, t, d]) => <div key={t}><dt className="flex items-center gap-3 border-t-2 border-madder pt-4 text-[1.25rem] font-semibold [font-stretch:92%]"><Icon className="size-5 text-madder" aria-hidden />{t}</dt><dd className="mt-2 text-[1.0625rem] text-ink-2">{d}</dd></div>)}</dl></div></section>

      <section id="how" className={`${wrap} ${pad}`}><h2 className={h2}>How it works</h2>
        <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-0">{STEPS.map(([t, d], i) => <li key={t} className="border-rule-2 max-md:border-t max-md:pt-6 md:border-l md:px-8 md:first:border-l-0 md:first:pl-0"><span className="block text-[4rem] font-bold leading-none text-madder [font-stretch:78%]" aria-hidden>{i + 1}</span><h3 className="mt-4 text-[1.375rem]">{t}</h3><p className="mt-1.5 max-w-xs text-[1.0625rem] text-ink-2">{d}</p></li>)}</ol>
        <figure className="mt-14"><video controls playsInline preload="none" width={1920} height={1200} poster="/walkthrough/poster.jpg" aria-label="Walkthrough: one day in a dairy shop" className="aspect-[8/5] h-auto w-full rounded-xl bg-[#1c1a22] ring-1 ring-rule-2"><source src="/walkthrough/walkthrough.mp4" type="video/mp4" /><track kind="captions" srcLang="en" label="English" src="/walkthrough/captions.vtt" /></video>
          <figcaption className="mt-3 text-ink-2">The real app with its sample shop, in 40 seconds. No sound; the captions are part of the picture.</figcaption></figure>
        <div className="mt-10"><LinkButton href="/register" size="lg">Start free</LinkButton></div></section>

      <section className="border-t border-rule"><div className={`${wrap} ${pad}`}><h2 className={`max-w-2xl ${h2}`}>Built for the days that don't go to plan</h2>
        <dl className="mt-10 grid gap-x-16 md:grid-cols-2">{HARD.map(([t, d]) => <div key={t} className="border-t border-rule-2 py-6"><dt className="text-[1.25rem] font-semibold [font-stretch:92%]">{t}</dt><dd className="mt-1.5 max-w-md text-[1.0625rem] text-ink-2">{d}</dd></div>)}</dl></div></section>

      <section id="security" className="bg-desk"><div className={`${wrap} ${pad}`}><h2 className={`max-w-2xl ${h2}`}>Your books stay yours</h2>
        <dl className="mb-16 mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{SAFE.map(([t, d]) => <div key={t}><dt className="text-[1.125rem] font-semibold">{t}</dt><dd className="mt-1 text-ink-2">{d}</dd></div>)}</dl><div className="border-t border-rule-2 pt-14"><RoleView /></div></div></section>

      <section id="pricing" className={`${wrap} ${pad}`}><h2 className={h2}>Start free. Pay when you outgrow it.</h2>
        <div className="mt-10 grid overflow-hidden rounded-xl bg-page ring-1 ring-rule-2 md:grid-cols-3">{Object.values(PLANS).map((p) => <div key={p.id} className="flex flex-col border-rule-2 p-7 max-md:border-b md:border-r md:last:border-r-0 max-md:last:border-b-0"><h3 className="text-[1.375rem]">{p.name}</h3><p className="mt-1 text-ink-2">{p.blurb}</p><p className="mt-5"><span className="text-[2.5rem] font-bold leading-none tracking-tight [font-stretch:84%]">{tag(p.price)}</span><span className="text-ink-2">{p.price ? " a month" : " for good"}</span></p><ul className="my-6 flex-1 space-y-2.5">{planLines(p).map((l) => <li key={l} className="flex gap-2.5"><Check className="mt-1 size-4 shrink-0 text-good" strokeWidth={3} aria-hidden />{l}</li>)}</ul><LinkButton href="/register" variant={p.id === "pro" ? "primary" : "outline"} className="w-full">{p.price ? `Start free, then ${p.name}` : "Start free"}</LinkButton></div>)}</div></section>

      <section id="faq" className="bg-desk"><div className={`${wrap} ${pad} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16`}><div><h2 className={h2}>Questions shopkeepers ask</h2><p className="mt-3 text-[1.0625rem] text-ink-2">Something else? <Link href="/contact" className="font-semibold text-ink underline underline-offset-4">Write to us</Link>.</p></div>
        <div className="border-t border-rule-2">{FAQ.map(([q, a]) => <details key={q} name="faq" className="group border-b border-rule-2"><summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded py-4 text-[1.125rem] font-semibold [&::-webkit-details-marker]:hidden">{q}<Plus className="size-5 shrink-0 text-ink-2 transition-transform group-open:rotate-45" aria-hidden /></summary><p className="max-w-xl pb-5 text-[1.0625rem] text-ink-2">{a}</p></details>)}</div></div></section>

      <div className="cloth relative text-thread"><div className="stitch-x absolute inset-x-5 top-3 opacity-60" aria-hidden /><section className={`${wrap} flex flex-wrap items-end justify-between gap-8 pt-20 lg:pt-24`}><h2 className="max-w-xl text-[2.25rem] text-white sm:text-[3.25rem] [font-stretch:82%]">Tomorrow's first bill can be here.</h2><div className="flex flex-wrap items-center gap-6"><TryDemo /><Link href="/register" className="rounded font-semibold text-white underline decoration-thread/50 underline-offset-4 hover:decoration-white focus-visible:outline-marigold">Start free</Link></div></section><SiteFooter /></div>
    </div>
  );
}
