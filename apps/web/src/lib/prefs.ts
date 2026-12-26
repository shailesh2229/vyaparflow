"use client";
import { useEffect, useState } from "react";
export type Theme = "light" | "dark" | "system";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
}
export function useTheme() {
  const [theme, set] = useState<Theme>("light");
  useEffect(() => { const t = read("vyapar.theme"); if (t === "dark" || t === "system") set(t); }, []);
  useEffect(() => {
    if (theme !== "system") return;
    const m = matchMedia("(prefers-color-scheme: dark)"), on = () => applyTheme("system");
    m.addEventListener("change", on); return () => m.removeEventListener("change", on);
  }, [theme]);
  return { theme, setTheme: (t: Theme) => { write("vyapar.theme", t); set(t); applyTheme(t); } };
}
export const readHidden = () => read("vyapar.hidden") === "1";
export const writeHidden = (v: boolean) => write("vyapar.hidden", v ? "1" : "0");
