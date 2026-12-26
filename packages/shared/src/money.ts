/**
 * All money is an integer number of paise. Quantities carry up to 3 decimals
 * (grams, millilitres), so they are scaled to whole thousandths before multiplying.
 */
export const milli = (qty: number) => Math.round(qty * 1000);
export const roundQty = (qty: number) => milli(qty) / 1000;

/** price (paise per unit) x quantity, rounded half-up to a whole paisa. */
export const lineAmount = (qty: number, unitPrice: number) => Math.round((milli(qty) * unitPrice) / 1000);

export type CalcLine = { quantity: number; unitPrice: number; taxBps: number };
export type CalcResult = {
  lines: { gross: number; discount: number; tax: number; total: number }[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
};

/**
 * The only place invoice arithmetic lives: the browser previews with it and the
 * server saves with it. The bill discount is spread by running total, so the
 * parts always add back up to exactly the discount.
 */
export function calcInvoice(lines: CalcLine[], discount = 0, taxInclusive = false): CalcResult {
  const gross = lines.map((l) => lineAmount(l.quantity, l.unitPrice));
  const subtotal = gross.reduce((a, b) => a + b, 0);
  const applied = Math.min(Math.max(0, Math.round(discount)), subtotal);
  let running = 0;
  let allocated = 0;
  const out = lines.map((l, i) => {
    running += gross[i]!;
    const upTo = subtotal === 0 ? 0 : Math.round((applied * running) / subtotal);
    const share = upTo - allocated;
    allocated = upTo;
    const net = gross[i]! - share;
    const tax = taxInclusive
      ? Math.round((net * l.taxBps) / (10000 + l.taxBps))
      : Math.round((net * l.taxBps) / 10000);
    return { gross: gross[i]!, discount: share, tax, total: taxInclusive ? net : net + tax };
  });
  return {
    lines: out,
    subtotal,
    discount: applied,
    tax: out.reduce((a, l) => a + l.tax, 0),
    total: out.reduce((a, l) => a + l.total, 0),
  };
}

/**
 * Value of returning `qty` more units when `already` were returned before.
 * Differences of a running total, so returning everything gives back the exact line amount.
 */
export function proportion(amount: number, soldQty: number, already: number, qty: number): number {
  const at = (q: number) => Math.round((amount * milli(q)) / milli(soldQty));
  return at(already + qty) - at(already);
}

/** Moving weighted-average cost after receiving stock. */
export function averageCost(stock: number, avg: number, received: number, unitCost: number): number {
  const total = stock + received;
  return total <= 0 ? unitCost : Math.round(((stock * avg + received * unitCost) / total) * 10000) / 10000;
}

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** 190000 -> "₹1,900" ; paise shown only when there are any (or when `exact`). */
export function formatMoney(paise: number, opts: { exact?: boolean; symbol?: boolean } = {}): string {
  const abs = Math.abs(paise);
  const body = opts.exact || abs % 100 !== 0 ? inr.format(abs / 100) : inrWhole.format(abs / 100);
  return `${paise < 0 ? "−" : ""}${opts.symbol === false ? "" : "₹"}${body}`;
}

/** ₹1.2L / ₹3.4Cr, for axes and tight tiles. */
export function formatMoneyCompact(paise: number): string {
  const r = Math.abs(paise) / 100;
  const s = paise < 0 ? "−" : "";
  const f = (n: number) => (n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, ""));
  if (r >= 1e7) return `${s}₹${f(r / 1e7)}Cr`;
  if (r >= 1e5) return `${s}₹${f(r / 1e5)}L`;
  if (r >= 1e3) return `${s}₹${f(r / 1e3)}K`;
  return `${s}₹${Math.round(r)}`;
}

const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
/** Units that change with the number. kg, g, ml, ton and dozen read the same either way. */
const UNIT_FORMS: Record<string, [one: string, many: string]> = {
  pcs: ["pc", "pcs"], litre: ["litre", "litres"], pack: ["pack", "packs"], box: ["box", "boxes"], strip: ["strip", "strips"], metre: ["metre", "metres"], sheet: ["sheet", "sheets"],
};
/** "1 pc", "0.5 litre", "2 boxes". Zero takes the plural, as in speech. */
export const unitName = (unit: string, n = 1) => { const f = UNIT_FORMS[unit]; const a = Math.abs(n); return f ? f[a > 0 && a <= 1 ? 0 : 1] : unit; };
/** Things handed over one by one. Loose goods, strips and half dozens can be split. */
export const isWhole = (unit: string) => ["pcs", "pack", "box", "sheet"].includes(unit);
export const formatQty = (n: number, unit?: string) => qtyFmt.format(n) + (unit ? ` ${unitName(unit, n)}` : "");
