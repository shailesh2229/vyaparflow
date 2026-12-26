"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "./api";

/** Runs a save: blocks double submits, keeps field errors next to their inputs, and toasts anything else. */
export function useSubmit<A extends unknown[], R>(run: (...a: A) => Promise<R>, done?: (r: R) => void) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const lock = useRef(false);
  return {
    busy, errors, message,
    clear: () => { setErrors({}); setMessage(null); },
    submit: async (...a: A) => {
      if (lock.current) return;
      lock.current = true; setBusy(true); setErrors({}); setMessage(null);
      try { done?.(await run(...a)); } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, "client", "Something went wrong. Please try again.");
        if (!(e instanceof ApiError)) console.error(e);
        setErrors(err.fields); setMessage(err.message);
        if (!Object.keys(err.fields).length) toast.error(err.message);
      } finally { lock.current = false; setBusy(false); }
    },
  };
}
