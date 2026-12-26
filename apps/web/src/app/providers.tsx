"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { Pwa } from "@/components/install";
import { ApiError } from "@/lib/api";
import { reportError } from "@/lib/report";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2 } } }));
  useEffect(() => {
    const broke = (e: ErrorEvent) => reportError(e.error), refused = (e: PromiseRejectionEvent) => reportError(e.reason);
    addEventListener("error", broke); addEventListener("unhandledrejection", refused);
    return () => { removeEventListener("error", broke); removeEventListener("unhandledrejection", refused); };
  }, []);
  return <QueryClientProvider client={client}>{children}<Pwa /><Toaster position="bottom-center" toastOptions={{ style: { fontFamily: "inherit", fontSize: "0.9375rem", borderRadius: 12, background: "#1e1a22", color: "#fff", border: 0 } }} /></QueryClientProvider>;
}
