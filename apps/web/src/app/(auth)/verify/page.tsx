"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LinkButton } from "@/components/ui";
import { post } from "@/lib/api";
export default function Verify() {
  const token = useSearchParams().get("token") ?? "", client = useQueryClient(), ran = useRef(false), [state, set] = useState<"wait" | "ok" | string>("wait");
  useEffect(() => { if (ran.current) return; ran.current = true; post("/auth/verify-email", { token }).then(() => { set("ok"); void client.invalidateQueries({ queryKey: ["me"] }); }, (e) => set(e.message)); }, [token, client]);
  return <div role="status">{state === "wait" ? <h1 className="text-[2rem]">Confirming your email…</h1> : <><h1 className="text-[2rem]">{state === "ok" ? "Your email is confirmed" : "That link didn't work"}</h1><p className="mt-2 text-ink-2">{state === "ok" ? "You can now invite your team and email bills." : state}</p><LinkButton href="/app" size="lg" className="mt-6">Open VyaparFlow</LinkButton></>}</div>;
}
