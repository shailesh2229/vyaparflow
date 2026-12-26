"use client";
import { Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { Button } from "./ui";
/** On phones, hands the PDF itself to WhatsApp, email or any other app. Hidden where the browser can't share files. */
export function SharePdf({ path, name }: { path: string; name: string }) {
  const [can, setCan] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { try { setCan(!!navigator.canShare?.({ files: [new File(["x"], "bill.pdf", { type: "application/pdf" })] })); } catch { /* not supported */ } }, []);
  if (!can) return null;
  const share = async () => {
    setBusy(true);
    try { const r = await fetch(path); if (!r.ok) throw new Error(); await navigator.share({ title: name, files: [new File([await r.blob()], `${name}.pdf`, { type: "application/pdf" })] }); }
    catch (e) { if ((e as Error).name !== "AbortError") toast.error(t("The PDF couldn't be shared. Use Print instead.")); } finally { setBusy(false); }
  };
  return <Button size="lg" variant="outline" busy={busy} onClick={() => void share()}><Share2 />Share the PDF</Button>;
}
