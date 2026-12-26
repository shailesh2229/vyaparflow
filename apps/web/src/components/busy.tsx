"use client";
import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useState } from "react";
/** A thin line across the top while anything on the page is being fetched again. Quick answers never flash it. */
export function Busy() {
  const n = useIsFetching(), [on, setOn] = useState(false);
  useEffect(() => { if (!n) return setOn(false); const id = setTimeout(() => setOn(true), 250); return () => clearTimeout(id); }, [n > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-30 h-0.5 overflow-hidden transition-opacity duration-200 lg:left-60" style={{ opacity: on ? 1 : 0 }}>{on && <div className="h-full w-2/5 animate-[sweep_1.1s_ease-in-out_infinite] bg-marigold" />}</div>;
}
