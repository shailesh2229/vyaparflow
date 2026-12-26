import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { can, PERMISSIONS, ROLES, type Permission, type Role } from "@vyapar/shared";
import { registry } from "../src/lib/http.ts";
import { as, business, signUp, type Client, type Shop } from "./helpers.ts";

/**
 * Written out by hand on purpose: it says who SHOULD get in, so loosening a permission in the code fails here
 * until someone changes this list as well.
 */
const EXPECTED: Record<Permission, Role[]> = {
  "dashboard.view": ["owner", "manager", "accountant", "staff"], "products.view": ["owner", "manager", "accountant", "staff"], "inventory.view": ["owner", "manager", "accountant", "staff"],
  "invoices.view": ["owner", "manager", "accountant", "staff"], "invoices.create": ["owner", "manager", "accountant", "staff"], "payments.record": ["owner", "manager", "accountant", "staff"], "customers.manage": ["owner", "manager", "accountant", "staff"],
  "costs.view": ["owner", "manager", "accountant"], "suppliers.view": ["owner", "manager", "accountant"], "purchases.pay": ["owner", "manager", "accountant"], "expenses.manage": ["owner", "manager", "accountant"], "reports.view": ["owner", "manager", "accountant"],
  "products.manage": ["owner", "manager"], "inventory.manage": ["owner", "manager"], "invoices.cancel": ["owner", "manager"], "purchases.manage": ["owner", "manager"], "audit.view": ["owner", "manager"],
  "team.manage": ["owner"], "subscription.manage": ["owner"], "settings.manage": ["owner"], "data.export": ["owner"],
};
const routes = registry.filter((r) => r.path.startsWith("/organizations/:orgId"));

describe("every role against every route", () => {
  let shop: Shop;
  const who = {} as Record<Role, Pick<Client, "get" | "post" | "patch" | "del">>;
  beforeAll(async () => {
    shop = await business();
    who.owner = shop;
    for (const role of ROLES) if (role !== "owner") who[role] = await shop.join(role);
  });

  it("the permission table matches the written policy", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(PERMISSIONS).sort());
    for (const [p, roles] of Object.entries(EXPECTED)) expect(ROLES.filter((r) => can(r, p as Permission)), p).toEqual(roles);
  });
  it("every business route names a permission", () => {
    expect(routes.length).toBeGreaterThan(50);
    for (const r of routes) expect(Object.keys(EXPECTED), `${r.method} ${r.path}`).toContain(r.access);
  });
  // Nonsense ids and an empty body: an allowed role gets past the guard to "not found" or "check the form", and nothing is changed.
  for (const role of ROLES) it(`${role}: allowed in exactly where the policy says`, async () => {
    const wrong: string[] = [];
    await Promise.all(routes.map(async (r) => {
      const path = r.path.replace("/organizations/:orgId", "").replace(":kind", "nothing").replace(/:\w+/g, randomUUID());
      const res = await who[role][r.method === "delete" ? "del" : r.method](path, r.method === "get" ? undefined : {});
      const refused = res.status === 403 && res.body.error?.code === "forbidden", allowed = EXPECTED[r.access as Permission].includes(role);
      if (refused === allowed || res.status >= 500 || res.status === 401) wrong.push(`${r.method} ${r.path} (${r.access}): ${res.status} ${res.body.error?.code ?? ""}`);
    }));
    expect(wrong).toEqual([]);
  });
  it("a role in one shop counts for nothing in another", async () => {
    const other = await business(), staffThere = await other.join("staff"), ownerHere = as(shop.user.cookie, `/api/v1/organizations/${other.orgId}`);
    expect((await ownerHere.get("/products")).status).toBe(404);
    expect((await staffThere.get("/members")).status).toBe(403);
  });
  it("platform pages are closed to every shop role, owners included", async () => {
    const admin = registry.filter((r) => r.path.startsWith("/admin"));
    expect(admin.length).toBeGreaterThanOrEqual(3);
    const owner = shop.user, stranger = await signUp();
    for (const r of admin) for (const u of [owner, stranger]) expect((await u[r.method === "delete" ? "del" : r.method](r.path.replace(":id", randomUUID()), r.method === "get" ? undefined : {})).status, r.path).toBe(403);
  });
});
