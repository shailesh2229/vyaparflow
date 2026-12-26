"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Input } from "@/components/ui";
import { post } from "@/lib/api";
import { useSubmit } from "@/lib/form";
export default function Reset() {
  const token = useSearchParams().get("token") ?? "", router = useRouter(), [password, set] = useState("");
  const save = useSubmit(() => post("/auth/reset-password", { token, password }), () => { toast.success("Password changed. Sign in with the new one."); router.replace("/login"); });
  return <><h1 className="text-[2rem]">Choose a new password</h1><p className="mt-1.5 text-ink-2">You'll be signed out on every device.</p><form className="mt-6 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save.submit(); }}><Field label="New password" hint="At least 8 characters" error={save.errors.password ?? (save.errors.token ? "This link is not complete. Ask for a new one." : undefined)}>{(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => set(e.target.value)} />}</Field><Button type="submit" size="lg" className="w-full" busy={save.busy}>Save password</Button></form><Link href="/forgot" className="mt-4 inline-block text-ink-2 underline underline-offset-3">Ask for a new link</Link></>;
}
