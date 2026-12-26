import { dateLong, price as money } from "./format";
/** Opens WhatsApp with the message ready. The shopkeeper reads it and presses send themselves. */
export function whatsapp(i: { number: string; total: number; due: number; dueDate?: string | null; business: string; phone?: string | null }) {
  const digits = (i.phone ?? "").replace(/\D/g, ""), to = digits.length === 10 ? `91${digits}` : digits;
  const text = `Namaste! Your bill ${i.number} from ${i.business} is ${money(i.total)}. ${i.due > 0 ? `${money(i.due)} is due${i.dueDate ? ` by ${dateLong(i.dueDate)}` : ""}.` : "It is fully paid. Thank you!"}`;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
