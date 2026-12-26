"use client";
import { CameraOff, ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { Button, Modal } from "./ui";

type Found = (code: string) => void;
/** Reads barcodes from the camera. Uses the phone's own reader where the browser has one, and a bundled reader elsewhere. */
export function ScanButton({ onScan, keepOpen, className, label = "Scan with the camera" }: { onScan: Found; keepOpen?: boolean; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return <><Button variant="ghost" size="icon" className={className} aria-label={t(label)} title={t(label)} onClick={() => setOpen(true)}><ScanBarcode /></Button>{open && <Scanner onClose={() => setOpen(false)} onScan={(c) => { onScan(c); if (!keepOpen) setOpen(false); }} />}</>;
}
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];
function Scanner({ onScan, onClose }: { onScan: Found; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), found = useRef(onScan), [error, setError] = useState(""), [last, setLast] = useState("");
  found.current = onScan;
  useEffect(() => {
    let over = false, stop = () => {}, seen = { code: "", at: 0 };
    // The same packet stays in view for a while; count it again only after a pause.
    const hit = (code: string) => { const at = Date.now(); if (over || !code || (seen.code === code && at - seen.at < 1800)) { if (seen.code === code) seen.at = at; return; } seen = { code, at }; navigator.vibrate?.(60); setLast(code); found.current(code); };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setError("This browser can't open the camera here. It needs a secure (https) address.");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
        const off = () => stream.getTracks().forEach((x) => x.stop());
        if (over || !video.current) return off();
        stop = off; video.current.srcObject = stream; await video.current.play().catch(() => undefined);
        const Native = (window as any).BarcodeDetector, kinds: string[] = Native ? await Native.getSupportedFormats().catch(() => []) : [];
        if (over) return;
        if (kinds.includes("ean_13")) {
          const reader = new Native({ formats: FORMATS.filter((f) => kinds.includes(f)) });
          const id = setInterval(async () => { const [r] = await reader.detect(video.current).catch(() => []); if (r) hit(r.rawValue); }, 180);
          stop = () => { clearInterval(id); off(); };
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser"); if (over) return;
          const c = await new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150 }).decodeFromStream(stream, video.current!, (r) => r && hit(r.getText()));
          stop = () => { c.stop(); off(); }; if (over) stop();
        }
      } catch (e) { setError((e as Error).name === "NotAllowedError" ? "Allow the camera for this site in your browser, then try again." : "No camera was found on this device."); }
    })();
    return () => { over = true; stop(); };
  }, []);
  return (
    <Modal open onClose={onClose} title="Scan a barcode" sub="Hold the code flat, about a hand's width away">
      {error ? <div className="grid place-items-center gap-3 py-8 text-center text-ink-2"><CameraOff className="size-7" /><p className="max-w-xs">{t(error)}</p></div> : <>
        <div className="relative overflow-hidden rounded-xl bg-black"><video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" /><div aria-hidden className="absolute inset-x-[12%] top-1/2 h-0.5 -translate-y-1/2 rounded bg-marigold shadow-[0_0_12px_var(--color-marigold)]" /></div>
        <p role="status" className="mt-3 min-h-6 text-center text-ink-2">{last ? <>{t("Read")} <strong className="tnum font-semibold text-ink">{last}</strong></> : t("Looking for a barcode…")}</p></>}
    </Modal>
  );
}
