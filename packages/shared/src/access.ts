export const ROLES = ["owner", "manager", "accountant", "staff"] as const;
export type Role = (typeof ROLES)[number];

const O: Role[] = ["owner"];
const OM: Role[] = ["owner", "manager"];
const OMA: Role[] = ["owner", "manager", "accountant"];
const ALL: Role[] = [...ROLES];

export const PERMISSIONS = {
  "dashboard.view": ALL,
  "products.view": ALL,
  "products.manage": OM,
  "costs.view": OMA,
  "inventory.view": ALL,
  "inventory.manage": OM,
  "invoices.view": ALL,
  "invoices.create": ALL,
  "invoices.cancel": OM,
  "payments.record": ALL,
  "customers.manage": ALL,
  "suppliers.view": OMA,
  "purchases.manage": OM,
  "purchases.pay": OMA,
  "expenses.manage": OMA,
  "reports.view": OMA,
  "team.manage": O,
  "subscription.manage": O,
  "settings.manage": O,
  "audit.view": OM,
  "data.export": O,
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (role: Role, p: Permission) => (PERMISSIONS[p] as Role[]).includes(role);

export const PLAN_IDS = ["free", "pro", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export type Plan = {
  id: PlanId; name: string; price: number; blurb: string;
  products: number | null; members: number | null; invoicesPerMonth: number | null; advancedReports: boolean;
};
/** price is paise per month; null means unlimited. */
export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", price: 0, blurb: "For a single counter getting off paper.", products: 50, members: 1, invoicesPerMonth: 30, advancedReports: false },
  pro: { id: "pro", name: "Pro", price: 49900, blurb: "For a busy shop with a small team.", products: 1000, members: 5, invoicesPerMonth: 500, advancedReports: true },
  business: { id: "business", name: "Business", price: 99900, blurb: "For wholesalers and larger teams.", products: null, members: 20, invoicesPerMonth: null, advancedReports: true },
};
export const GRACE_DAYS = 7;

export const REPORTS = {
  sales: { label: "Sales", advanced: false, about: "Net of returns, by day" },
  products: { label: "Products", advanced: false, about: "Best sellers and slow movers" },
  inventory: { label: "Stock value", advanced: false, about: "What is on the shelf right now" },
  expenses: { label: "Expenses", advanced: false, about: "Spending by category" },
  payments: { label: "Collections", advanced: false, about: "Money received, by method" },
  profit: { label: "Gross profit", advanced: true, about: "Net sales less cost of goods sold" },
  customers: { label: "Customers", advanced: true, about: "Who buys, and who owes" },
  suppliers: { label: "Suppliers", advanced: true, about: "Purchases and unpaid balances" },
  purchases: { label: "Purchases", advanced: true, about: "Goods received, by day" },
  employees: { label: "Team", advanced: true, about: "Sales by who billed them" },
} as const;
export type ReportKind = keyof typeof REPORTS;
