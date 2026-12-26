import { Children, type ReactNode } from "react";

/**
 * English text is its own key: t("Net sales") looks the phrase up and falls back to the English.
 * The language is read once, before the app is drawn, and changing it reloads the page. So this can be a plain
 * function that works anywhere, including in helpers that aren't components.
 */
export type Lang = "en" | "hi" | "gu";
export const LANGS: Record<Lang, string> = { en: "English", hi: "हिन्दी", gu: "ગુજરાતી" };
const KEY = "vyapar.lang";
let lang: Lang = "en", words: Record<string, string> = {};

export const currentLang = () => lang;
export async function loadLang() {
  let l: string | null = null;
  try { l = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (l !== "hi" && l !== "gu") return;
  words = (l === "hi" ? await import("./lang/hi") : await import("./lang/gu")).default;
  lang = l; document.documentElement.lang = l;
}
export function setLang(l: Lang) { try { localStorage.setItem(KEY, l); } catch { /* private mode */ } location.reload(); }

/** t("{n} bills", { n: 4 }) */
export function t(text: string, vars?: Record<string, string | number>): string {
  const s = words[text] ?? text;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}
/** Translates the plain text in an element's children, and leaves icons and markup alone. */
export function tr(node: ReactNode): ReactNode {
  if (lang === "en") return node;
  if (typeof node === "string") { const k = node.trim(); return words[k] ? node.replace(k, words[k]!) : node; }
  return Array.isArray(node) ? Children.map(node, (c) => (typeof c === "string" ? tr(c) : c)) : node;
}
