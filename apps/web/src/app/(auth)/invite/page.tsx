"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, LinkButton, Skeleton } from "@/components/ui";
import { post } from "@/lib/api";
import { useSubmit } from "@/lib/form";
import { rememberOrg, useMe } from "@/lib/org";
export default function Invite() {
  const token = useSearchParams().get("token") ?? "", router = useRouter(), client = useQueryClient(), me = useMe();
  const info = useQuery<{ email: string; role: string; business: string }>({ queryKey: ["invite", token], queryFn: () => post("/invitations/preview", { token }) });
  const accept = useSubmit(() => post("/invitations/accept", { token }), (r) => { rememberOrg(r.orgId); client.clear(); router.replace("/app"); });
  const next = encodeURIComponent(`/invite?token=${token}`);
  if (info.isLoading || me.isLoading) return <div className="space-y-4"><Skeleton className="h-8" /><Skeleton className="w-2/3" /></div>;
  if (info.error) return <><h1 className="text-[2rem]">This invitation is no longer open</h1><p className="mt-2 text-ink-2">{info.error.message}</p></>;
  const i = info.data!, right = me.data?.user.email === i.email;
  return <><h1 className="text-[2rem]">Join {i.business}</h1><p className="mt-2 text-ink-2">You're invited as {i.role}. The invitation is for <strong className="font-semibold text-ink">{i.email}</strong>.</p>
    <div className="mt-6 space-y-3">{right ? <Button size="lg" className="w-full" busy={accept.busy} onClick={() => void accept.submit()}>Join {i.business}</Button> : <>{me.data && <p className="rounded-lg bg-warn-wash px-4 py-3 text-warn">You're signed in as {me.data.user.email}. Use the invited address instead.</p>}<LinkButton size="lg" className="w-full" href={`/register?next=${next}`}>Create an account</LinkButton><LinkButton size="lg" variant="outline" className="w-full" href={`/login?next=${next}`}>I already have one</LinkButton></>}</div></>;
}
