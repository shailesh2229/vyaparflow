"use client";
import { useEffect, useState } from "react";

/**
 * How much of the screen the phone's keyboard covers. Android shrinks the page itself (see `interactiveWidget` in the
 * root layout), so this stays at zero there. iPhones slide the page under the keyboard instead, and need this.
 */
export function useKeyboard() {
  const [inset, set] = useState({ top: 0, bottom: 0 });
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const read = () => {
      // Pinch zoom also shrinks the visible area. That is not a keyboard.
      const hidden = v.scale > 1.05 ? 0 : Math.round(window.innerHeight - v.height), open = hidden > 120;
      const next = open ? { top: Math.max(0, Math.round(v.offsetTop)), bottom: Math.max(0, hidden - Math.max(0, Math.round(v.offsetTop))) } : { top: 0, bottom: 0 };
      set((old) => (old.top === next.top && old.bottom === next.bottom ? old : next));
    };
    read();
    v.addEventListener("resize", read); v.addEventListener("scroll", read);
    return () => { v.removeEventListener("resize", read); v.removeEventListener("scroll", read); };
  }, []);
  return inset;
}
/** Focusing a field on a phone throws the keyboard over the screen, so fields are only focused for people with a mouse. */
export const typing = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
