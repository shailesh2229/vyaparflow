"use client";
import { useEffect, useState } from "react";
type Ask = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let waiting: Ask | null = null;
const heard = new Set<() => void>();
/** Mounted once at the root: registers the offline worker and keeps the browser's install offer for later. */
export function Pwa() {
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); waiting = e as Ask; heard.forEach((f) => f()); }, off = () => { waiting = null; heard.forEach((f) => f()); };
    addEventListener("beforeinstallprompt", on); addEventListener("appinstalled", off);
    // In development the worker would serve yesterday's code.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => { removeEventListener("beforeinstallprompt", on); removeEventListener("appinstalled", off); };
  }, []);
  return null;
}
export function useInstall() {
  const [ready, set] = useState(false);
  useEffect(() => { const f = () => set(!!waiting); f(); heard.add(f); return () => void heard.delete(f); }, []);
  return { ready, install: async () => { await waiting?.prompt(); waiting = null; heard.forEach((f) => f()); } };
}
