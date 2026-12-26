import type { Tone } from "@/components/ui";
import { daysFrom, plural } from "./format";
import { t } from "./i18n";

/** Status is always words plus colour, never colour alone. */
export function billStatus(i: { status: string; due: number; total: number; paid?: number; returned?: number; dueDate?: string | null }): { tone: Tone; label: string } {
  if (i.status === "draft") return { tone: "neutral", label: "Draft" };
  if (i.status === "cancelled") return { tone: "neutral", label: "Cancelled" };
  if (i.due <= 0) return i.returned && i.returned >= i.total ? { tone: "neutral", label: "Returned" } : { tone: "good", label: "Paid" };
  const d = i.dueDate ? daysFrom(i.dueDate) : null;
  if (d !== null && d < 0) return { tone: "bad", label: t("{days} overdue", { days: plural(-d, "day") }) };
  return i.due < i.total - (i.returned ?? 0) ? { tone: "warn", label: "Part paid" } : { tone: "warn", label: d === 0 ? "Due today" : "Unpaid" };
}
export const orderStatus = (s: string): { tone: Tone; label: string } => ({ ordered: { tone: "info", label: "Ordered" }, partial: { tone: "warn", label: "Part received" }, received: { tone: "good", label: "Received" }, cancelled: { tone: "neutral", label: "Cancelled" } } as const)[s as "ordered"];
export const stockStatus = (p: { stock: number; minStock: number }): { tone: Tone; label: string } | null => (p.stock <= 0 ? { tone: "bad", label: "Out of stock" } : p.minStock > 0 && p.stock <= p.minStock ? { tone: "warn", label: "Low" } : null);
