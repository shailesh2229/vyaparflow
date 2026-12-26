import type { Metadata, Viewport } from "next";
import "./globals.css";
import { THEME_SCRIPT } from "@/lib/theme-script";
import { Providers } from "./providers";

export const metadata: Metadata = { title: { default: "VyaparFlow: billing, stock and khata for Indian shops", template: "%s · VyaparFlow" }, description: "Bill a customer and the stock, the khata and the day's profit update themselves. Built for shops that buy and sell goods.", applicationName: "VyaparFlow", appleWebApp: { capable: true, title: "VyaparFlow", statusBarStyle: "black-translucent" } };
export const viewport: Viewport = { themeColor: "#7d1728", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head><body><Providers>{children}</Providers></body></html>;
}
