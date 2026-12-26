"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { qs } from "./api";

/** Keeps search, filters, sort and page in the address bar, so Back works and a view can be shared. */
export function useListState(defaults: Record<string, string> = {}) {
  const params = useSearchParams(), router = useRouter(), path = usePathname();
  const get = (k: string) => params.get(k) ?? defaults[k] ?? "";
  const set = useCallback((next: Record<string, string>) => {
    const p = new URLSearchParams(window.location.search);
    if (!("page" in next)) p.delete("page");
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    router.replace(`${path}${p.size ? `?${p}` : ""}`, { scroll: false });
  }, [router, path]);
  const page = Math.max(1, Number(get("page")) || 1), sort = get("sort"), dir = get("dir");
  return { q: get("q"), filter: get("filter"), category: get("category"), page, sort: { by: sort, dir }, get, set, onSort: (by: string) => set({ sort: by, dir: sort === by && dir !== "desc" ? "desc" : "asc" }), query: qs({ q: get("q"), filter: get("filter"), category: get("category"), page, sort, dir }) };
}
