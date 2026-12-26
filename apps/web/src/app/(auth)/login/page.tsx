"use client";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { DemoRoles } from "@/components/demo";
import { Button, Field, Input } from "@/components/ui";
import { api, post } from "@/lib/api";
import { useSubmit } from "@/lib/form";

/** Only same-site paths, so a crafted link can't bounce someone elsewhere after sign-in. */
const safe = (n: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : "/app");

export default function Login() {
  const router = useRouter(), next = safe(useSearchParams().get("next")), client = useQueryClient();
  const [f, set] = useState({ email: "", password: "" });
  const health = useQuery<{ demo: boolean }>({ queryKey: ["health"], queryFn: () => api("/health") });
  const go = (to: string) => { client.clear(); router.replace(to); };
  const login = useSubmit(() => post("/auth/login", f), () => go(next));
  return (
    <>
      <h1 className="text-[2rem]">Sign in</h1>
      <form className="mt-6 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void login.submit(); }}>
        <Field label="Email" error={login.errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} />}</Field>
        <Field label="Password" error={login.errors.password}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} />}</Field>
        <Button type="submit" size="lg" className="w-full" busy={login.busy}>Sign in</Button>
      </form>
      <div className="mt-4 flex justify-between text-[0.9375rem]"><Link href="/forgot" className="text-ink-2 underline underline-offset-3 hover:text-ink">Forgot password?</Link><Link href={`/register?next=${encodeURIComponent(next)}`} className="font-semibold underline underline-offset-3">Create an account</Link></div>
      {health.data?.demo && <section className="mt-10 border-t border-rule-2 pt-6"><h2 className="text-[1.125rem]">Or try the live demo</h2><p className="mt-1 text-ink-2">Open a sample dairy with three months of trade. No account needed.</p>
        <DemoRoles className="mt-4" />
      </section>}
    </>
  );
}
