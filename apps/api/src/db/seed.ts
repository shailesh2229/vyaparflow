import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { lineAmount, type PaymentMethod, type Role } from "@vyapar/shared";
import type { Ctx } from "../lib/context.ts";
import { hashPassword, newToken } from "../lib/crypto.ts";
import { cancelInvoice, createInvoice, due, finalizeDraft, returnItems, settleCustomer } from "../modules/invoices.ts";
import { createProduct } from "../modules/products.ts";
import { createPurchase, paySupplier, receivePurchase } from "../modules/purchases.ts";
import { adjustStock, setBatchTracking, transferStock } from "../modules/stock.ts";
import { db, pool, t } from "./client.ts";

/** Fixed random sequence, so every fresh database tells the same story. */
function rng(seed: number) {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(l: readonly T[]) => l[Math.floor(next() * l.length)]!, chance: (p: number) => next() < p };
}
const day = (ago: number, hour: number, minute = 0) => { const d = new Date(Date.now() - ago * 864e5); d.setUTCHours(0, 0, 0, 0); return new Date(+d + (hour * 60 + minute - 330) * 60_000); };
const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

type Item = { name: string; sku: string; unit: string; cost: number; price: number; tax: number; min: number; target: number; category: string; qty: [number, number]; weight: number; supplier: number };
type Shop = {
  name: string; category: string; phone: string; email: string; address: string; gstin: string; plan: "pro" | "business"; days: number; bills: [number, number];
  items: Item[]; suppliers: [string, string][]; customers: [string, string, string][]; walkIns: number; expenses: { category: string; amount: number; every: number; note: string }[]; short: string[];
};

/** "Namuna" means sample. The shops here are invented, so never give one the name of a real business. */
export const DAIRY: Shop = {
  name: "Namuna Dairy", category: "Dairy", phone: "079 4000 1200", email: "hello@namuna.example", address: "12 Relief Road, Ahmedabad 380001", gstin: "24ABCDE1234F1Z5", plan: "business", days: 95, bills: [6, 13], walkIns: 0.55,
  suppliers: [["Sabar Milk Union", "98250 11001"], ["Anand Dairy Supply", "98250 11002"], ["Gokul Packaging", "98250 11003"]],
  customers: [["Hotel Swagat", "98980 22001", "Hotel"], ["Meera Tiffins", "98980 22002", "Caterer"], ["Jalaram Farsan", "98980 22003", "Retailer"], ["Annapurna Canteen", "98980 22004", "Caterer"], ["Kiran Desai", "98980 22005", "Household"], ["Farida Khan", "98980 22006", "Household"], ["Blue Kettle Café", "98980 22007", "Hotel"], ["Joshi Sweets", "98980 22008", "Retailer"], ["Suresh Parmar", "98980 22009", "Household"], ["Little Oaks School", "98980 22010", "Institution"], ["Priya Nair", "98980 22011", "Household"], ["Ganesh Tea Stall", "98980 22012", "Retailer"]],
  items: [
    { name: "Full cream milk", sku: "MLK-FC", unit: "litre", cost: 5600, price: 6600, tax: 0, min: 80, target: 420, category: "Milk", qty: [1, 12], weight: 10, supplier: 0 },
    { name: "Toned milk", sku: "MLK-TN", unit: "litre", cost: 4500, price: 5400, tax: 0, min: 80, target: 380, category: "Milk", qty: [1, 10], weight: 9, supplier: 0 },
    { name: "Buffalo milk", sku: "MLK-BF", unit: "litre", cost: 6400, price: 7600, tax: 0, min: 40, target: 180, category: "Milk", qty: [1, 6], weight: 5, supplier: 0 },
    { name: "Paneer", sku: "PNR-01", unit: "kg", cost: 29000, price: 37000, tax: 500, min: 10, target: 55, category: "Paneer & cheese", qty: [0.25, 2.5], weight: 7, supplier: 1 },
    { name: "Table butter 500 g", sku: "BTR-500", unit: "pack", cost: 24200, price: 28500, tax: 500, min: 20, target: 90, category: "Butter & ghee", qty: [1, 4], weight: 6, supplier: 1 },
    { name: "Cow ghee 1 litre", sku: "GHE-1L", unit: "pack", cost: 56000, price: 66500, tax: 500, min: 12, target: 50, category: "Butter & ghee", qty: [1, 2], weight: 3, supplier: 1 },
    { name: "Fresh curd", sku: "CRD-01", unit: "kg", cost: 6200, price: 8000, tax: 0, min: 25, target: 120, category: "Curd & drinks", qty: [0.5, 5], weight: 8, supplier: 0 },
    { name: "Masala chaas 200 ml", sku: "CHS-200", unit: "pcs", cost: 1000, price: 1500, tax: 500, min: 60, target: 320, category: "Curd & drinks", qty: [2, 12], weight: 6, supplier: 0 },
    { name: "Mango lassi 200 ml", sku: "LSS-200", unit: "pcs", cost: 1700, price: 2500, tax: 500, min: 40, target: 200, category: "Curd & drinks", qty: [1, 8], weight: 4, supplier: 1 },
    { name: "Shrikhand 500 g", sku: "SHK-500", unit: "pack", cost: 11800, price: 15500, tax: 500, min: 12, target: 60, category: "Sweets", qty: [1, 3], weight: 3, supplier: 1 },
    { name: "Mawa", sku: "MWA-01", unit: "kg", cost: 33000, price: 42000, tax: 500, min: 6, target: 30, category: "Sweets", qty: [0.5, 2], weight: 2, supplier: 1 },
    { name: "Cheese slices", sku: "CHZ-10", unit: "pack", cost: 11500, price: 14500, tax: 500, min: 15, target: 70, category: "Paneer & cheese", qty: [1, 3], weight: 3, supplier: 1 },
    { name: "Milk powder 1 kg", sku: "MPW-1K", unit: "pack", cost: 36500, price: 43000, tax: 500, min: 8, target: 25, category: "Milk", qty: [1, 1], weight: 0.6, supplier: 1 },
    { name: "Paper cups, pack of 50", sku: "CUP-50", unit: "pack", cost: 4200, price: 6000, tax: 1800, min: 10, target: 40, category: "Supplies", qty: [1, 3], weight: 1, supplier: 2 },
  ],
  expenses: [{ category: "Rent", amount: 2200000, every: 30, note: "Shop rent" }, { category: "Salaries", amount: 3400000, every: 30, note: "Counter and delivery staff" }, { category: "Electricity", amount: 860000, every: 30, note: "Cold room and shop" }, { category: "Transport", amount: 140000, every: 6, note: "Morning milk van" }, { category: "Packaging", amount: 95000, every: 11, note: "Bags and labels" }, { category: "Maintenance", amount: 240000, every: 41, note: "Chiller service" }],
  short: ["PNR-01", "GHE-1L", "MWA-01", "CHS-200"],
};
const STEEL: Shop = {
  name: "Shakti Steel Traders", category: "Steel & hardware", phone: "079 4000 3400", email: "office@shakti.example", address: "Plot 48, Odhav GIDC, Ahmedabad 382415", gstin: "24PQRST5678K1Z2", plan: "pro", days: 60, bills: [0, 3], walkIns: 0.1,
  suppliers: [["Western Rolling Mills", "98250 33001"]], customers: [["Patel Fabricators", "98980 44001", "Workshop"], ["Om Engineering", "98980 44002", "Workshop"], ["Navkar Builders", "98980 44003", "Contractor"]],
  items: [
    { name: "MS sheet 2 mm, 8×4 ft", sku: "SHT-2MM", unit: "sheet", cost: 268000, price: 312000, tax: 1800, min: 15, target: 90, category: "Sheets", qty: [1, 8], weight: 5, supplier: 0 },
    { name: "GI sheet 1 mm, 8×4 ft", sku: "SHT-1GI", unit: "sheet", cost: 172000, price: 204000, tax: 1800, min: 15, target: 80, category: "Sheets", qty: [1, 6], weight: 4, supplier: 0 },
    { name: "TMT bar 12 mm", sku: "TMT-12", unit: "kg", cost: 5600, price: 6500, tax: 1800, min: 500, target: 4000, category: "Bars", qty: [50, 400], weight: 6, supplier: 0 },
    { name: "Angle 40×40×5", sku: "ANG-40", unit: "metre", cost: 17800, price: 21500, tax: 1800, min: 60, target: 400, category: "Sections", qty: [6, 48], weight: 4, supplier: 0 },
  ],
  expenses: [{ category: "Rent", amount: 4500000, every: 30, note: "Godown rent" }, { category: "Transport", amount: 420000, every: 7, note: "Tempo hire" }, { category: "Salaries", amount: 5200000, every: 30, note: "Yard team" }], short: ["ANG-40"],
};

async function person(name: string, email: string, extra: Partial<typeof t.users.$inferInsert> = {}) {
  // Nobody knows these passwords: sample accounts open only through the one-tap demo sign-in.
  const [u] = await db.insert(t.users).values({ name, email, passwordHash: await hashPassword(newToken()), emailVerifiedAt: new Date(), isDemo: true, ...extra }).returning();
  return u!;
}

async function openShop(shop: Shop, people: { name: string; email: string; role: Role }[], seed: number) {
  const r = rng(seed);
  const [org] = await db.insert(t.organizations).values({ name: shop.name, category: shop.category, phone: shop.phone, email: shop.email, address: shop.address, gstin: shop.gstin, createdAt: day(shop.days, 8) }).returning();
  await db.insert(t.subscriptions).values({ orgId: org!.id, plan: shop.plan, periodEnd: new Date(Date.now() + 21 * 864e5) });
  await db.insert(t.subscriptionPayments).values({ orgId: org!.id, plan: shop.plan, amount: shop.plan === "pro" ? 49900 : 99900, status: "paid", orderRef: `order_seed_${seed}_${org!.id.slice(0, 8)}`, paymentRef: `pay_seed_${seed}`, createdAt: new Date(Date.now() - 9 * 864e5) });
  await db.insert(t.locations).values({ orgId: org!.id, name: "Main shop", address: shop.address, isDefault: true, createdAt: day(shop.days, 8) });
  const team: { id: string; name: string; role: Role }[] = [];
  for (const p of people) { const u = await person(p.name, p.email); await db.insert(t.memberships).values({ orgId: org!.id, userId: u.id, role: p.role, createdAt: day(shop.days, 9) }); team.push({ id: u.id, name: u.name, role: p.role }); }
  const as = (role: Role, now: Date): Ctx => { const m = team.find((x) => x.role === role) ?? team[0]!; return { org: org!, orgId: org!.id, userId: m.id, userName: m.name, role: m.role, now }; };

  const start = as("owner", day(shop.days, 9));
  const stock = new Map<string, { id: string; item: Item }>();
  for (const item of shop.items) {
    const p = await db.transaction((tx) => createProduct(tx, start, { name: item.name, sku: item.sku, barcode: null, category: item.category, unit: item.unit as "kg", purchasePrice: item.cost, sellingPrice: item.price, taxBps: item.tax, minStock: item.min, openingStock: Math.round(item.target * 0.7) }));
    stock.set(p.id, { id: p.id, item });
  }
  const suppliers = await db.insert(t.suppliers).values(shop.suppliers.map(([name, phone]) => ({ orgId: org!.id, name, phone, createdAt: day(shop.days, 10) }))).returning();
  const customers = await db.insert(t.customers).values(shop.customers.map(([name, phone, tag], i) => ({ orgId: org!.id, name, phone, tag, email: `${name.toLowerCase().normalize("NFKD").replace(/[^a-z]+/g, ".")}@example.com`, createdAt: day(Math.max(3, shop.days - i * 6), 11) }))).returning();

  const weights = [...stock.values()].flatMap((s) => Array(Math.max(1, Math.round(s.item.weight * 2))).fill(s) as { id: string; item: Item }[]);
  const nowMs = Date.now();
  let k = 0;
  const key = (p: string) => `seed-${seed}-${p}-${k++}`;
  const orders: { id: string; at: number }[] = [];

  for (let ago = shop.days - 1; ago >= 0; ago--) {
    const at = (h: number, m = 0) => day(ago, h, m);
    const levels = new Map((await db.select({ id: t.products.id, stock: t.products.stock }).from(t.products).where(eq(t.products.orgId, org!.id))).map((p) => [p.id, p.stock]));
    // Morning: reorder what is running low, except a few items left short so the alerts have something to say.
    for (let s = 0; s < suppliers.length; s++) {
      const need = [...stock.values()].filter(({ id, item }) => item.supplier === s && levels.get(id)! <= item.min * 1.7 && !(ago < 9 && shop.short.includes(item.sku)));
      if (!need.length || +at(6, 30) > nowMs) continue;
      const items = need.map(({ id, item }) => ({ productId: id, quantity: Math.ceil(item.target - levels.get(id)!), unitCost: Math.round((item.cost * (100 + r.int(-2, 3))) / 100) }));
      const c = as("manager", at(6, 30));
      const po = await createPurchase(c, { supplierId: suppliers[s]!.id, orderDate: iso(at(6, 30)), expectedDate: null, supplierInvoiceNo: `SB/${r.int(1000, 9999)}`, notes: null, items, receiveNow: true, idempotencyKey: key("po") });
      orders.push({ id: po.id, at: ago });
    }
    for (const o of orders.filter((o) => o.at - ago === 7)) {
      const [po] = await db.select().from(t.purchases).where(eq(t.purchases.id, o.id));
      if (po && po.received > po.paid && +at(16) < nowMs && !(ago < 6 && r.chance(0.4))) await paySupplier(as("accountant", at(16)), po.id, { amount: po.received - po.paid, method: "bank", reference: `NEFT${r.int(100000, 999999)}`, idempotencyKey: key("sp") });
    }
    // Busier at weekends, and slowly growing.
    const weekday = at(12).getUTCDay();
    const n = Math.round(r.int(...shop.bills) * (weekday === 0 || weekday === 6 ? 1.3 : 1) * (0.8 + 0.35 * (1 - ago / shop.days)));
    const times = Array.from({ length: n }, () => r.int(7 * 60, 20 * 60 + 40)).sort((a, b) => a - b);
    for (const m of times) {
      const when = at(0, m);
      if (+when > nowMs) break;
      const walkIn = r.chance(shop.walkIns);
      const cust = walkIn ? null : r.pick(customers);
      const big = cust && cust.tag !== "Household" ? 2.4 : 1;
      const chosen = new Map(Array.from({ length: r.int(1, walkIn ? 3 : 5) }, () => r.pick(weights)).map((s) => [s.id, s]));
      const live = new Map((await db.select({ id: t.products.id, stock: t.products.stock }).from(t.products).where(eq(t.products.orgId, org!.id))).map((p) => [p.id, p.stock]));
      const items = [...chosen.values()].flatMap(({ id, item }) => {
        const [lo, hi] = item.qty, whole = !["kg", "litre"].includes(item.unit);
        let q = (lo + r.next() * (hi - lo)) * big;
        q = whole ? Math.max(1, Math.round(q)) : Math.max(0.25, Math.round(q * 4) / 4);
        q = Math.min(q, Math.floor(live.get(id)! * 0.5));
        return q > 0 ? [{ productId: id, quantity: q, unitPrice: item.price }] : [];
      });
      if (!items.length) continue;
      const credit = cust && cust.tag !== "Household" && r.chance(0.45);
      const gross = items.reduce((a, i) => a + lineAmount(i.quantity, i.unitPrice), 0);
      const c = as(r.chance(0.62) ? "staff" : r.chance(0.7) ? "manager" : "owner", when);
      const inv = await createInvoice(c, { customerId: cust?.id ?? null, issueDate: iso(when), dueDate: credit ? iso(new Date(+when + 14 * 864e5)) : null, discount: gross > 200000 && r.chance(0.3) ? Math.round((gross * 0.03) / 100) * 100 : 0, notes: null, items, finalize: false, payment: null, idempotencyKey: key("inv") });
      const method: PaymentMethod = r.pick(["upi", "upi", "upi", "cash", "cash", "card"] as const);
      const pay = credit ? (r.chance(0.4) ? { amount: Math.round((inv.total * 0.4) / 100) * 100, method, reference: null } : null) : { amount: inv.total, method, reference: null };
      const done = await finalizeDraft(c, inv.id, pay);
      if (due(done) === 0 && ago > 1 && r.chance(0.012)) {
        const [first] = await db.select().from(t.invoiceItems).where(eq(t.invoiceItems.invoiceId, done.id)).limit(1);
        await returnItems(as("manager", new Date(+when + 36e5)), done.id, { items: [{ itemId: first!.id, quantity: Math.min(1, first!.quantity) }], restock: r.chance(0.5), reason: "Customer changed their mind", refundMethod: method, idempotencyKey: key("ret") });
      } else if (due(done) === 0 && r.chance(0.005)) await cancelInvoice(as("manager", new Date(+when + 6e5)), done.id, "Billed twice by mistake");
    }
    // Regular buyers clear their khata every few days. The last few stay open.
    if (ago % 5 === 2 && +at(18) < nowMs) for (const cust of customers.slice(0, -1)) {
      const open = await db.select().from(t.invoices).where(and(eq(t.invoices.orgId, org!.id), eq(t.invoices.customerId, cust.id), eq(t.invoices.status, "finalized"), lt(t.invoices.issueDate, iso(day(ago + r.int(5, 14), 12)))));
      const owed = open.reduce((a, i) => a + due(i), 0);
      const slow = customers.indexOf(cust) === 2 || customers.indexOf(cust) === 7;
      if (owed > 0 && !(slow && ago < 24)) await settleCustomer(as("accountant", at(18)), cust.id, { amount: owed, method: r.pick(["upi", "bank", "cash"] as const), reference: null }, key("st"));
    }
    for (const e of shop.expenses) if ((shop.days - ago) % e.every === Math.min(4, e.every - 1) && +at(11) < nowMs) await db.insert(t.expenses).values({ orgId: org!.id, category: e.category, amount: Math.round((e.amount * (100 + r.int(-6, 8))) / 100 / 100) * 100, date: iso(at(11)), method: e.amount > 500000 ? "bank" : r.pick(["cash", "upi"] as const), description: e.note, userId: team[Math.min(2, team.length - 1)]!.id, createdAt: at(11) });
    if (ago % 17 === 5) { const s = r.pick([...stock.values()].slice(0, 7)); await db.transaction((tx) => adjustStock(tx, as("manager", at(6, 10)), { productId: s.id, mode: "remove", quantity: 1, reason: "damage", note: "Leaking on delivery" })).catch(() => undefined); }
  }
  // One order still partly on its way, so receiving can be tried straight away.
  const first = [...stock.values()].filter((s) => shop.short.includes(s.item.sku)).slice(0, 2), c = as("manager", new Date(nowMs - 20 * 36e5));
  const po = await createPurchase(c, { supplierId: suppliers[first[0]!.item.supplier]!.id, orderDate: iso(c.now!), expectedDate: iso(new Date(nowMs + 2 * 864e5)), supplierInvoiceNo: null, notes: "Call before delivery", items: first.map((s) => ({ productId: s.id, quantity: s.item.target, unitCost: s.item.cost })), receiveNow: false, idempotencyKey: key("po") });
  const [line] = await db.select().from(t.purchaseItems).where(eq(t.purchaseItems.purchaseId, po.id)).orderBy(t.purchaseItems.position).limit(1);
  await receivePurchase({ ...c, now: new Date(nowMs - 3 * 36e5) }, po.id, { items: [{ itemId: line!.id, quantity: Math.max(1, Math.round(first[0]!.item.min * 0.3)) }], note: null, idempotencyKey: key("rc") });
  await db.delete(t.notifications).where(and(eq(t.notifications.orgId, org!.id), lt(t.notifications.createdAt, new Date(nowMs - 3 * 864e5))));
}

/** Days until the first and second batch of each perishable expire. */
const PERISHABLE: Record<string, [number, number]> = { "PNR-01": [3, 9], "CRD-01": [2, 6], "BTR-500": [40, 120], "LSS-200": [6, 20], "SHK-500": [5, 25] };
/** Gives the sample dairy a cold store and expiry dates. Also run on sample data made before those existed, and it only ever acts once. */
async function addColdStore() {
  const [owner] = await db.select({ orgId: t.memberships.orgId, userId: t.users.id, userName: t.users.name }).from(t.users).innerJoin(t.memberships, eq(t.memberships.userId, t.users.id)).where(and(eq(t.users.email, "owner@demo.vyaparflow.test"), eq(t.users.isDemo, true)));
  if (!owner) return;
  const today = Date.parse(iso(new Date())), plus = (n: number) => new Date(today + n * 864e5).toISOString().slice(0, 10);
  const places = await db.select().from(t.locations).where(eq(t.locations.orgId, owner.orgId));
  if (places.length > 1) {
    // Sample stock shouldn't all go off just because the project sat unused for a while.
    await db.execute(sql`update batches set expiry_date = expiry_date + (${plus(-1)}::date - m.first) from (select min(expiry_date) as first from batches where org_id = ${owner.orgId} and quantity > 0) m where org_id = ${owner.orgId} and expiry_date is not null and m.first < ${plus(-4)}::date`);
    return;
  }
  const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, owner.orgId)), c: Ctx = { org: org!, ...owner, role: "owner" };
  await db.transaction(async (tx) => {
    const [cold] = await tx.insert(t.locations).values({ orgId: owner.orgId, name: "Cold store", address: "Behind Relief Road market" }).returning();
    const products = await tx.select().from(t.products).where(and(eq(t.products.orgId, owner.orgId), inArray(t.products.sku, [...Object.keys(PERISHABLE), "MLK-FC", "MLK-TN", "MLK-BF", "GHE-1L", "CHZ-10", "MWA-01"])));
    const items = products.flatMap((p) => (Math.floor(p.stock * 0.4) >= 1 ? [{ productId: p.id, quantity: Math.floor(p.stock * 0.4) }] : []));
    if (items.length) await transferStock(tx, c, { fromId: places[0]!.id, toId: cold!.id, note: "Moved to the new cold store", idempotencyKey: "seed-cold-store", items });
    for (const p of products) {
      const days = PERISHABLE[p.sku!];
      if (!days || p.trackBatches) continue;
      await tx.update(t.products).set({ trackBatches: true }).where(eq(t.products.id, p.id));
      await setBatchTracking(tx, c, p, true);
      const undated = await tx.delete(t.batches).where(eq(t.batches.productId, p.id)).returning();
      for (const b of undated) {
        const tag = p.sku!.slice(0, 3), here = b.locationId === places[0]!.id;
        const old = here && p.sku === "CRD-01" && b.quantity > 4 ? 2 : 0, soon = Math.floor((b.quantity - old) * 0.4), late = b.quantity - old - soon;
        await tx.insert(t.batches).values([[old, -1, 1], [soon, days[0], 2], [late, days[1], 3]].filter(([q]) => q! > 0).map(([q, d, n]) => ({ orgId: owner.orgId, productId: p.id, locationId: b.locationId, quantity: q!, expiryDate: plus(d!), code: `${tag}-${plus(d! - days[0]!).slice(5).replace("-", "")}${n}` })));
      }
    }
  });
}

export async function seed() {
  const [{ n }] = (await db.select({ n: sql<number>`count(*)` }).from(t.users)) as [{ n: number }];
  if (n > 0) { await addColdStore(); return false; }
  await openSamples();
  return true;
}
/** Two shops and an operator. Called on an empty database, and each night on a public demo. */
export async function openSamples() {
  await openShop(DAIRY, [{ name: "Asha Patel", email: "owner@demo.vyaparflow.test", role: "owner" }, { name: "Rohan Mehta", email: "manager@demo.vyaparflow.test", role: "manager" }, { name: "Neha Shah", email: "accountant@demo.vyaparflow.test", role: "accountant" }, { name: "Imran Sheikh", email: "staff@demo.vyaparflow.test", role: "staff" }], 7);
  await openShop(STEEL, [{ name: "Vikram Rao", email: "owner@steel.vyaparflow.test", role: "owner" }], 21);
  await person("Platform operator", "operator@demo.vyaparflow.test", { isPlatformAdmin: true });
  await addColdStore();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  console.log((await seed()) ? `Sample businesses ready (${((Date.now() - t0) / 1000).toFixed(1)}s).` : "Database already has data; left as it is.");
  await pool.end();
}
