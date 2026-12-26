import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Replacing the samples deletes every sample shop, so this file works in a database of its own.
const main = process.env.DATABASE_URL!, name = `samples_${process.pid}`, url = Object.assign(new URL(main), { pathname: `/${name}` }).toString();
const admin = async (q: string) => { const c = new pg.Client({ connectionString: main }); await c.connect(); try { await c.query(q); } finally { await c.end(); } };
let h: typeof import("./helpers.ts"), d: typeof import("../src/db/demo.ts"), c: typeof import("../src/db/client.ts"), env: typeof import("../src/env.ts")["env"];
beforeAll(async () => {
  await admin(`create database ${name}`);
  execFileSync(path.resolve("../../node_modules/.bin/tsx"), ["src/db/migrate.ts"], { env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" } });
  process.env.DATABASE_URL = url;
  [h, d, c, { env }] = await Promise.all([import("./helpers.ts"), import("../src/db/demo.ts"), import("../src/db/client.ts"), import("../src/env.ts")]);
  Object.assign(env, { demo: true, demoReset: true });
}, 60_000);
afterAll(async () => { await c.pool.end(); await admin(`drop database if exists ${name} with (force)`); });

const enter = async (role: string) => { const r = await request(h.app).post("/api/v1/auth/demo").send({ role }); return { status: r.status, orgId: r.body.orgId as string, ...h.as(r.headers["set-cookie"]?.[0]?.split(";")[0] ?? "") }; };
const at = (iso: string) => new Date(iso);

describe("the sample shops look after themselves", () => {
  it("are made when missing, then replaced at night without touching a real shop", async () => {
    const real = await h.business("free", { name: "Real shop" }), milk = await h.product(real);
    await real.post("/invoices", h.sale([{ productId: milk.id, quantity: 2, unitPrice: 6000 }], { payment: h.cash(12000) }));
    const books = async () => JSON.stringify((await c.pool.query("select (select json_agg(i order by id) from invoices i where org_id = $1) as i, (select json_agg(a order by id) from audit_logs a where org_id = $1) as a, (select json_agg(p order by id) from products p where org_id = $1) as p", [real.orgId])).rows), before = await books();

    expect(await d.refreshSamples()).toBe(true);
    const visitor = await enter("owner");
    expect(visitor.status).toBe(200);
    // The answer names the shop, so the browser can ask for its figures straight away.
    expect((await visitor.get(`/organizations/${visitor.orgId}`)).body.name).toBe("Namuna Dairy");
    await visitor.post(`/organizations/${visitor.orgId}/customers`, { name: "Something a visitor typed" });

    // Fresh ones are left alone, whatever the hour, unless the main shop goes by another name.
    expect(await d.refreshSamples()).toBe(false);
    await c.pool.query("update organizations set name = 'Old name' where id = $1", [visitor.orgId]);
    expect(await d.samplesDue(), "another name, but a visitor is here").toBe(false);
    await c.pool.query("update sessions set last_seen_at = now() - interval '1 hour'");
    expect(await d.samplesDue(), "another name, and nobody is here").toBe(true);
    await c.pool.query("update organizations set name = 'Namuna Dairy' where id = $1", [visitor.orgId]);
    expect(await d.samplesDue(), "our name again").toBe(false);
    await c.pool.query("update users set created_at = '2026-01-01T06:00:00Z' where is_demo");
    await c.pool.query("update sessions set last_seen_at = '2026-01-01T06:00:00Z'");
    const day2 = "2026-01-02T";
    expect(await d.samplesDue(at(`${day2}06:00:00Z`)), "half past eleven in the morning").toBe(false);
    expect(await d.samplesDue(at(`${day2}22:30:00Z`)), "four at night").toBe(true);
    await c.pool.query("update sessions set last_seen_at = '2026-01-02T22:25:00Z'");
    expect(await d.samplesDue(at(`${day2}22:30:00Z`)), "someone is looking around").toBe(false);
    expect(await d.samplesDue(at("2026-01-05T06:00:00Z")), "waited long enough").toBe(true);

    env.demoReset = false;
    expect(await d.refreshSamples(at("2026-01-05T06:00:00Z")), "switched off").toBe(false);
    env.demoReset = true;
    expect(await d.refreshSamples(at("2026-01-05T06:00:00Z"))).toBe(true);
    expect((await visitor.get("/auth/me")).status).toBe(401);
    const next = await enter("owner");
    expect(next.orgId).not.toBe(visitor.orgId);
    expect((await next.get(`/organizations/${next.orgId}/customers?q=typed`)).body.total).toBe(0);
    expect((await next.get(`/organizations/${next.orgId}/reports/dashboard`)).body.net).toBeGreaterThan(0);
    for (const role of ["manager", "accountant", "staff", "operator"]) expect((await enter(role)).status, role).toBe(200);
    expect((await c.pool.query("select count(*)::int as n from organizations")).rows[0].n).toBe(3);
    expect((await c.pool.query("select count(*)::int as n from users where email like 'retired-%'")).rows[0].n).toBe(0);
    expect(await books()).toBe(before);
  }, 120_000);
  it("a shop with one real member is never treated as a sample", async () => {
    const mixed = await h.business("free", { name: "Mixed" }), other = await mixed.join("staff");
    await c.pool.query("update users set is_demo = true where id = $1", [other.userId]);
    await d.replaceSamples();
    expect((await c.pool.query("select 1 from organizations where id = $1", [mixed.orgId])).rowCount).toBe(1);
  }, 60_000);
});
