"use client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BusinessFields, emptyBusiness } from "@/components/business-form";
import { Logo } from "@/components/logo";
import { Button, Panel } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { useSubmit } from "@/lib/form";
import { rememberOrg, useMe } from "@/lib/org";
export default function Onboarding() {
  const router = useRouter(), client = useQueryClient(), me = useMe(), [f, set] = useState(emptyBusiness);
  useEffect(() => { if (me.error instanceof ApiError && me.error.status === 401) router.replace("/login?next=/onboarding"); }, [me.error, router]);
  const save = useSubmit(() => post("/organizations", f), async (r) => { rememberOrg(r.id); await client.invalidateQueries({ queryKey: ["me"] }); router.replace("/app"); });
  const first = !me.data?.organizations.length;
  return (
    <div className="min-h-dvh"><header className="cloth relative px-5 pb-6 pt-5 text-white"><div className="mx-auto flex max-w-2xl items-center justify-between"><Logo />{!first && <Link href="/app" className="rounded text-thread underline underline-offset-3">Cancel</Link>}</div><div className="stitch-x absolute inset-x-5 bottom-2 opacity-60" aria-hidden /></header>
      <main className="mx-auto max-w-2xl px-5 py-10"><h1 className="text-[2rem]">{first ? "Open your book" : "Add another business"}</h1><p className="mb-6 mt-1.5 text-ink-2">{first ? "A few details for your bills. You can change all of this later." : "Its stock, bills and team stay completely separate."}</p>
        <Panel className="p-6"><form noValidate onSubmit={(e) => { e.preventDefault(); void save.submit(); }}><BusinessFields f={f} set={set} errors={save.errors} short /><Button type="submit" size="lg" className="mt-6 w-full sm:w-auto" busy={save.busy}>Create business</Button></form></Panel></main></div>
  );
}
