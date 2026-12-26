import { ApiError } from "./api";
let left = 5;
/** Tells the server a page broke. Problems the app already explains to the person, such as a lost connection, are not errors. */
export function reportError(e: unknown) {
  const x = e as Error | undefined;
  if (!x?.message || x instanceof ApiError || /ResizeObserver loop|^Script error|AbortError/.test(`${x.name} ${x.message}`) || left-- <= 0) return;
  void fetch("/api/v1/client-errors", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: x.name, message: x.message, page: location.pathname }) }).catch(() => undefined);
}
