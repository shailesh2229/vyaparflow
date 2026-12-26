"use client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { post } from "@/lib/api";
import { useSubmit } from "@/lib/form";
export default function Register() {
  const router = useRouter(), next = useSearchParams().get("next"), client = useQueryClient();
  const [f, set] = useState({ name: "", email: "", password: "" });
  const save = useSubmit(() => post("/auth/register", f), () => { client.clear(); router.replace(next?.startsWith("/invite") ? next : "/onboarding"); });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...f, [k]: e.target.value }) });
  return (
    <>
      <h1 className="text-[2rem]">Create your account</h1><p className="mt-1.5 text-ink-2">Free for one person and 50 products. No card needed.</p>
      <form className="mt-6 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save.submit(); }}>
        <Field label="Your name" error={save.errors.name}>{(p) => <Input {...p} autoComplete="name" {...bind("name")} />}</Field>
        <Field label="Email" error={save.errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" {...bind("email")} />}</Field>
        <Field label="Password" hint="At least 8 characters" error={save.errors.password}>{(p) => <Input {...p} type="password" autoComplete="new-password" {...bind("password")} />}</Field>
        <Button type="submit" size="lg" className="w-full" busy={save.busy}>Create account</Button>
      </form>
      <p className="mt-4 text-ink-2">Already have one? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="font-semibold text-ink underline underline-offset-3">Sign in</Link></p>
    </>
  );
}
