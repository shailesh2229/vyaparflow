"use client";
import { t } from "@/lib/i18n";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Smartphone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, Input, Loading, Panel, PanelHead } from "@/components/ui";
import { api, post } from "@/lib/api";
import { ago } from "@/lib/format";
import { useSubmit } from "@/lib/form";
import { useOrg } from "@/lib/org";
const device = (ua: string | null) => { const b = /Edg\//.test(ua ?? "") ? "Edge" : /Firefox/.test(ua ?? "") ? "Firefox" : /Chrome/.test(ua ?? "") ? "Chrome" : /Safari/.test(ua ?? "") ? "Safari" : "A browser", o = /iPhone|iPad/.test(ua ?? "") ? "iPhone or iPad" : /Android/.test(ua ?? "") ? "Android" : /Mac/.test(ua ?? "") ? "Mac" : /Windows/.test(ua ?? "") ? "Windows" : /Linux/.test(ua ?? "") ? "Linux" : "an unknown device"; return { name: `${b} on ${o}`, phone: /iPhone|Android/.test(ua ?? "") }; };
export default function Account() {
  const { me } = useOrg(), client = useQueryClient(), [name, setName] = useState(me.user.name), [pw, setPw] = useState({ current: "", password: "" });
  const sessions = useQuery<{ id: string; userAgent: string | null; lastSeenAt: string; current: boolean }[]>({ queryKey: ["sessions"], queryFn: () => api("/auth/sessions") });
  const saveName = useSubmit(() => post("/auth/me", { name }, "PATCH"), () => { toast.success(t("Name saved")); void client.invalidateQueries({ queryKey: ["me"] }); });
  const savePw = useSubmit(() => post("/auth/change-password", pw), () => { toast.success(t("Password changed. Other devices are signed out.")); setPw({ current: "", password: "" }); void sessions.refetch(); });
  const end = useSubmit((id: string) => post(`/auth/sessions/${id}`, undefined, "DELETE"), () => { toast.success(t("Device signed out")); void sessions.refetch(); });
  return (
    <div className="max-w-2xl space-y-5">
      <Panel className="p-6"><form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveName.submit(); }}><Field label="Your name" hint={me.user.isDemo ? "This is a shared sample account, so its name can't be changed." : "Shown on bills you make"} error={saveName.errors.name}>{(x) => <Input {...x} disabled={me.user.isDemo} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field><Field label="Email">{(x) => <Input {...x} value={me.user.email} disabled />}</Field><Button type="submit" busy={saveName.busy} disabled={name === me.user.name || me.user.isDemo}>Save name</Button></form></Panel>
      <Panel className="p-6"><h2 className="mb-4 text-[1.0625rem]">{t("Change password")}</h2>{me.user.isDemo ? <p className="text-ink-2">{t("This is a shared sample account, so its password can't be changed.")}</p> : <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void savePw.submit(); }}><Field label="Current password" error={savePw.errors.current}>{(x) => <Input {...x} type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />}</Field><Field label="New password" hint="At least 8 characters" error={savePw.errors.password}>{(x) => <Input {...x} type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} />}</Field><Button type="submit" busy={savePw.busy}>Change password</Button></form>}</Panel>
      <Panel><PanelHead title="Signed-in devices" sub="Sign out any you don't recognise" />{!sessions.data ? <Loading rows={2} /> : <ul className="border-t border-rule">{sessions.data.map((s) => { const d = device(s.userAgent); return <li key={s.id} className="flex items-center gap-4 border-b border-rule px-5 py-3 last:border-0">{d.phone ? <Smartphone className="size-5 text-ink-2" /> : <Laptop className="size-5 text-ink-2" />}<span className="flex-1"><span className="block font-medium">{d.name}</span><span className="text-[0.875rem] text-ink-2">{t("Active")} {ago(s.lastSeenAt)}</span></span>{s.current ? <Badge tone="good">This device</Badge> : <Button size="sm" variant="outline" busy={end.busy} onClick={() => void end.submit(s.id)}>Sign out</Button>}</li>; })}</ul>}</Panel>
    </div>
  );
}
