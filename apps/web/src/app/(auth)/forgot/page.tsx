"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { post } from "@/lib/api";
import { useSubmit } from "@/lib/form";
export default function Forgot() {
  const [email, setEmail] = useState(""), [sent, setSent] = useState(false);
  const save = useSubmit(() => post("/auth/forgot-password", { email }), () => setSent(true));
  return sent ? <><h1 className="text-[2rem]">Check your email</h1><p className="mt-2 text-ink-2">If {email} has an account, a reset link is on its way. It works for one hour.</p><Link href="/login" className="mt-6 inline-block font-semibold underline underline-offset-3">Back to sign in</Link></> : (
    <><h1 className="text-[2rem]">Reset your password</h1><p className="mt-1.5 text-ink-2">Enter your email and we'll send you a link.</p>
      <form className="mt-6 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save.submit(); }}><Field label="Email" error={save.errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field><Button type="submit" size="lg" className="w-full" busy={save.busy}>Send reset link</Button></form>
      <Link href="/login" className="mt-4 inline-block text-ink-2 underline underline-offset-3">Back to sign in</Link></>
  );
}
