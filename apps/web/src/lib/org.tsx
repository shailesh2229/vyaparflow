"use client";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { can, type Permission, type Plan, type Role } from "@vyapar/shared/access";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { io } from "socket.io-client";
import { api, ApiError, post } from "./api";
import { setMask } from "./format";
import { loadLang } from "./i18n";
import { readHidden, writeHidden } from "./prefs";

export type Me = { user: { id: string; name: string; email: string; verified: boolean; isPlatformAdmin: boolean; isDemo: boolean }; organizations: { id: string; name: string; category: string; role: Role }[]; devTools: boolean };
export type OrgInfo = { id: string; name: string; category: string; phone: string | null; email: string | null; address: string | null; gstin: string | null; taxInclusive: boolean; invoicePrefix: string; dailyEmail: boolean; role: Role; plan: Plan & { status: string; periodEnd: string | null } };
type Value = { me: Me; org: OrgInfo; can: (p: Permission) => boolean; switchTo: (id: string) => void; get: <T = any>(path: string) => Promise<T>; send: <T = any>(path: string, body?: unknown, method?: string) => Promise<T>; href: (path: string) => string; refresh: (...topics: string[]) => Promise<void>; hidden: boolean; setHidden: (v: boolean) => void };

const Ctx = createContext<Value | null>(null);
export const useOrg = () => { const v = useContext(Ctx); if (!v) throw new Error("useOrg outside OrgProvider"); return v; };
const KEY = "vyapar.org", HOME = "/reports/dashboard?days=30";
export const rememberOrg = (id: string) => { try { localStorage.setItem(KEY, id); } catch { /* private mode */ } };
export const useMe = () => useQuery<Me>({ queryKey: ["me"], queryFn: () => api("/auth/me"), staleTime: 60_000 });

export function OrgProvider({ children, fallback, failed }: { children: ReactNode; fallback: ReactNode; failed: (e: unknown, retry: () => void) => ReactNode }) {
  const client = useQueryClient(), router = useRouter(), path = usePathname();
  const me = useMe();
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => { try { setChosen(localStorage.getItem(KEY) ?? ""); } catch { setChosen(""); } }, []);
  const [worded, setWorded] = useState(false), [hidden, setHide] = useState(false);
  useEffect(() => { setHide(readHidden()); void loadLang().catch(() => undefined).then(() => setWorded(true)); }, []);
  // Set while drawing, so the figures on this very pass are already masked. Everyone below re-draws when `hidden` changes.
  setMask(hidden);
  useEffect(() => () => setMask(false), []);
  const list = me.data?.organizations;
  // Until the list of shops arrives, trust the one this device used last. The API refuses it if that's no longer allowed, and the list then decides.
  const id = chosen === null ? undefined : list ? (list.find((o) => o.id === chosen) ?? list[0])?.id : chosen || undefined;
  const org = useQuery<OrgInfo>({ queryKey: [id, "org"], queryFn: () => api(`/organizations/${id}`), enabled: !!id });

  // The home screen's figures don't need to wait for the shop's name.
  useEffect(() => { if (id && path === "/app" && !location.search) void client.prefetchQuery({ queryKey: [id, "reports", HOME], queryFn: () => api(`/organizations/${id}${HOME}`) }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (list && !list.length) router.replace(me.data?.user.isPlatformAdmin ? "/admin" : "/onboarding");
  }, [signedOut, list, router, path, me.data]);

  // The socket only says what changed. Data is refetched through the API, where role checks live.
  useEffect(() => {
    if (!id || !list) return;
    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? `${location.protocol}//${location.hostname}:4000`, { withCredentials: true, auth: { orgId: id }, reconnectionDelayMax: 20_000, transports: ["websocket"] });
    let dropped = false;
    socket.on("changed", (topics: string[]) => { for (const x of topics) void client.invalidateQueries({ queryKey: [id, x] }); });
    socket.on("connect", () => { if (dropped) void client.invalidateQueries({ queryKey: [id] }); dropped = false; });
    socket.on("disconnect", (why) => { dropped = true; if (why === "io server disconnect") { void client.invalidateQueries({ queryKey: ["me"] }); void client.invalidateQueries({ queryKey: [id] }); } });
    // A tab nobody looks at lets go of its connection after a minute, and catches up when it is opened again.
    let rest: ReturnType<typeof setTimeout> | undefined;
    const look = () => { clearTimeout(rest); if (document.hidden) rest = setTimeout(() => { dropped = true; socket.disconnect(); }, 60_000); else if (!socket.active) socket.connect(); };
    document.addEventListener("visibilitychange", look);
    return () => { clearTimeout(rest); document.removeEventListener("visibilitychange", look); socket.close(); };
  }, [id, !list, client]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchTo = useCallback((next: string) => { rememberOrg(next); setChosen(next); router.push("/app"); }, [router]);
  const value = useMemo<Value | null>(() => me.data?.organizations.some((o) => o.id === id) && org.data && id && worded ? {
    me: me.data, org: org.data, switchTo, can: (p) => can(org.data!.role, p),
    get: (p) => api(`/organizations/${id}${p}`), send: (p, body, method) => post(`/organizations/${id}${p}`, body, method), href: (p) => `/api/v1/organizations/${id}${p}`,
    refresh: async (...topics) => { await Promise.all(topics.map((x) => client.invalidateQueries({ queryKey: [id, x] }))); },
    hidden, setHidden: (v) => { writeHidden(v); setHide(v); },
  } : null, [me.data, org.data, id, client, switchTo, worded, hidden]);

  const error = !signedOut && (me.error ?? (list && org.error));
  if (error) return failed(error, () => { void me.refetch(); if (id) void org.refetch(); });
  return value ? <Ctx.Provider key={id} value={value}>{children}</Ctx.Provider> : fallback;
}

/** Reads business data. `topic` ties it to live updates; previous rows stay visible while filters change. */
export function useData<T = any>(topic: string, path: string, enabled = true) {
  const { org, get } = useOrg();
  return useQuery<T>({ queryKey: [org.id, topic, path], queryFn: () => get<T>(path), enabled, placeholderData: keepPreviousData });
}
