import { env } from "../env.ts";

const seen = new Map<string, number>();
let sent: number[] = [];

/** The innermost error, because database errors arrive wrapped. */
function root(e: unknown) { let x = e as any; while (x?.cause) x = x.cause; return x; }
/** What kind of error, and where in our code. A database error's text can hold a customer's details, so only its code is used. */
export function describe(err: unknown) {
  const e = root(err), plain = ["TypeError", "ReferenceError", "RangeError", "SyntaxError"].includes(e?.name) ? `: ${String(e.message).slice(0, 200)}` : "";
  const line = String((err as any)?.stack ?? "").split("\n").map((l) => /\/src\/([\w./-]+:\d+)/.exec(l)?.[1]).find(Boolean);
  return `${e?.name ?? "Error"}${e?.code ? ` ${e.code}` : ""}${plain}${line ? ` (${line})` : ""}`;
}

/**
 * Tells whoever runs the server that something broke. With ERROR_WEBHOOK_URL set (a Slack, Discord or similar incoming webhook) it sends one line:
 * the same problem at most every ten minutes, and never more than thirty messages an hour. The full error stays in the server's own log.
 */
export async function report(what: string, where: string) {
  if (!env.ERROR_WEBHOOK_URL) return;
  const now = Date.now(), key = `${where}|${what}`;
  if (now - (seen.get(key) ?? 0) < 10 * 60_000) return;
  sent = sent.filter((t) => now - t < 36e5);
  if (sent.length >= 30) return;
  if (seen.size > 500) seen.clear();
  seen.set(key, now); sent.push(now);
  const text = `VyaparFlow: ${what} at ${where}`;
  await fetch(env.ERROR_WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(5000) }).catch((e) => console.warn("error alert not sent:", (e as Error).message));
}
