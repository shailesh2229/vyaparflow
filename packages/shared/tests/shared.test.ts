import { describe, expect, it } from "vitest";
import { averageCost, calcInvoice, can, createProductBody, forecastDaily, formatQty, invoiceBody, formatMoney, formatMoneyCompact, lineAmount, parseCsv, productBody, proportion, toCsv, contactBody, isoDate } from "../src/index.ts";

describe("invoice arithmetic", () => {
  it("matches the roadmap's worked example", () => {
    const r = calcInvoice([
      { quantity: 10, unitPrice: 6000, taxBps: 0 }, { quantity: 2, unitPrice: 25000, taxBps: 0 }, { quantity: 3, unitPrice: 30000, taxBps: 0 },
    ], 10000);
    expect([r.subtotal, r.discount, r.tax, r.total]).toEqual([200000, 10000, 0, 190000]);
  });
  it("handles fractional quantities without float drift", () => {
    expect(lineAmount(0.1 + 0.2, 10000)).toBe(3000);
    expect(lineAmount(1.005, 100)).toBe(101);
  });
  it("adds tax on top when prices exclude it", () => expect(calcInvoice([{ quantity: 1, unitPrice: 10000, taxBps: 1800 }]).total).toBe(11800));
  it("carves tax out when prices include it", () => {
    const r = calcInvoice([{ quantity: 1, unitPrice: 11800, taxBps: 1800 }], 0, true);
    expect([r.total, r.tax]).toEqual([11800, 1800]);
  });
  it("taxes the discounted amount", () => expect(calcInvoice([{ quantity: 1, unitPrice: 10000, taxBps: 1000 }], 1000).tax).toBe(900));
  it("spreads a discount so the parts add up exactly", () => {
    const r = calcInvoice([1, 1, 1].map(() => ({ quantity: 1, unitPrice: 3333, taxBps: 0 })), 1000);
    expect(r.lines.reduce((a, l) => a + l.discount, 0)).toBe(1000);
    expect(r.total).toBe(8999);
  });
  it("never discounts below zero", () => expect(calcInvoice([{ quantity: 1, unitPrice: 500, taxBps: 500 }], 9999).total).toBe(0));
  it("returns nothing for an empty bill", () => expect(calcInvoice([], 100).total).toBe(0));
  it("gives back exactly the line amount across several part returns", () => {
    expect(proportion(1000, 3, 0, 1) + proportion(1000, 3, 1, 1) + proportion(1000, 3, 2, 1)).toBe(1000);
  });
});

describe("weighted average cost", () => {
  it("blends old and new stock", () => expect(averageCost(10, 100, 10, 200)).toBe(150));
  it("takes the new cost when the shelf was empty", () => expect(averageCost(0, 100, 5, 240)).toBe(240));
});

describe("formatting", () => {
  it("groups in lakhs", () => expect(formatMoney(12345600)).toBe("₹1,23,456"));
  it("shows paise only when present", () => expect(formatMoney(150)).toBe("₹1.50"));
  it("signs negatives", () => expect(formatMoney(-500)).toBe("−₹5"));
  it("compacts to lakh and crore", () => expect([formatMoneyCompact(24500000), formatMoneyCompact(1200000000)]).toEqual(["₹2.5L", "₹1.2Cr"]));
});

describe("permissions", () => {
  it("keeps staff away from money settings and costs", () => {
    for (const p of ["subscription.manage", "team.manage", "costs.view", "expenses.manage", "invoices.cancel", "products.manage", "reports.view"] as const) expect(can("staff", p)).toBe(false);
    expect(can("staff", "invoices.create")).toBe(true);
  });
  it("lets accountants see profit but not cancel sales", () => { expect(can("accountant", "costs.view")).toBe(true); expect(can("accountant", "invoices.cancel")).toBe(false); });
  it("reserves the team and plan for owners", () => { expect(can("manager", "team.manage")).toBe(false); expect(can("owner", "subscription.manage")).toBe(true); });
});

describe("csv", () => {
  it("reads quotes, commas, newlines and a BOM", () => expect(parseCsv('\uFEFFa,"b, ""c"""\r\n"x\ny",2\n')).toEqual([["a", 'b, "c"'], ["x\ny", "2"]]));
  it("defuses spreadsheet formulas but leaves numbers alone", () => { const s = toCsv([["=1+1", -5]]); expect(s).toContain("'=1+1,-5"); });
  it("round-trips", () => expect(parseCsv(toCsv([["a,b", 'c"d']]))).toEqual([["a,b", 'c"d']]));
});

describe("validation", () => {
  it("rejects fractional paise and negative prices", () => { expect(productBody.safeParse({ name: "x", sellingPrice: 1.5 }).success).toBe(false); expect(productBody.safeParse({ name: "x", sellingPrice: -1 }).success).toBe(false); });
  it("normalises SKUs and blank optionals", () => { const r = productBody.parse({ name: " Milk ", sku: "mlk-1", barcode: "", sellingPrice: 100 }); expect([r.name, r.sku, r.barcode]).toEqual(["Milk", "MLK-1", null]); });
  it("checks GSTIN shape", () => { expect(contactBody.safeParse({ name: "a", gstin: "24ABCDE1234F1Z5" }).success).toBe(true); expect(contactBody.safeParse({ name: "a", gstin: "123" }).success).toBe(false); });
  it("refuses impossible dates", () => expect(isoDate.safeParse("2026-02-30").success).toBe(false));
});

describe("quantities read as people say them", () => {
  it.each([[1, "pcs", "1 pc"], [5, "pcs", "5 pcs"], [0, "pcs", "0 pcs"], [1, "box", "1 box"], [2, "box", "2 boxes"], [0.5, "litre", "0.5 litre"], [2.5, "litre", "2.5 litres"], [1, "kg", "1 kg"], [3, "kg", "3 kg"], [2, "dozen", "2 dozen"]])("%s %s", (n, unit, text) => expect(formatQty(n, unit)).toBe(text));
});
describe("forecastDaily", () => {
  it("repeats a steady trade", () => expect(forecastDaily(Array(28).fill(100), 3)).toEqual([100, 100, 100]));
  it("knows a busy Sunday from a quiet Monday", () => { const h = Array.from({ length: 56 }, (_, i) => (i % 7 === 6 ? 300 : 100)), f = forecastDaily(h, 7); expect(f.indexOf(Math.max(...f))).toBe(6); expect(f[6]).toBeGreaterThan(200); });
  it("follows recent weeks more than old ones", () => { const f = forecastDaily([...Array(28).fill(100), ...Array(28).fill(200)], 1)[0]!; expect(f).toBeGreaterThan(160); expect(f).toBeLessThan(200); });
  it("copes with nothing to go on", () => { expect(forecastDaily([], 2)).toEqual([0, 0]); expect(forecastDaily([50], 1)).toEqual([50]); expect(forecastDaily(Array(20).fill(0), 1)).toEqual([0]); });
});
describe("what the forms refuse", () => {
  const item = { productId: "00000000-0000-4000-8000-000000000001", quantity: 1, unitPrice: 100 }, bill = (x: object) => invoiceBody.safeParse({ issueDate: "2026-01-01", items: [{ ...item, ...x }] }).success;
  it("negative, zero, absurd or over-precise quantities and prices", () => { expect(bill({})).toBe(true); for (const x of [{ quantity: 0 }, { quantity: -1 }, { quantity: 1.0001 }, { quantity: 1e9 }, { quantity: NaN }, { unitPrice: -1 }, { unitPrice: 1.5 }, { unitPrice: Infinity }]) expect(bill(x)).toBe(false); });
  it("a negative price or stock on a product", () => { const p = { name: "Milk", sellingPrice: 100 }; expect(createProductBody.safeParse(p).success).toBe(true); for (const x of [{ sellingPrice: -1 }, { purchasePrice: -1 }, { openingStock: -1 }, { minStock: -1 }, { taxBps: -1 }]) expect(createProductBody.safeParse({ ...p, ...x }).success).toBe(false); });
});
