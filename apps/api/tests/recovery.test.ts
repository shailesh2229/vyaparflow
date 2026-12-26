import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backup, listBackups, backupAndPrune, restore } from "../src/db/backup.ts";

// Restoring empties every table, so this file works in a database of its own.
const main = process.env.DATABASE_URL!, name = `recovery_${process.pid}`, url = Object.assign(new URL(main), { pathname: `/${name}` }).toString(), dir = mkdtempSync(path.join(tmpdir(), "vf-backup-"));
const run = async (u: string, q: string) => { const c = new pg.Client({ connectionString: u }); await c.connect(); try { return (await c.query(q)).rows; } finally { await c.end(); } };
const state = () => run(url, `select (select json_agg(o order by id) from organizations o)::text as o, (select json_agg(p order by id) from products p)::text as p, (select json_agg(a order by id) from audit_logs a)::text as a, (select json_agg(l) from location_stock l)::text as l`);

beforeAll(async () => {
  await run(main, `create database ${name}`);
  execFileSync(path.resolve("../../node_modules/.bin/tsx"), ["src/db/migrate.ts"], { env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" } });
  await run(url, `insert into users (id, name, email, password_hash) values ('00000000-0000-4000-8000-000000000001', 'Áshа "Q" પટેલ', 'a@x.test', 'h');
    insert into sessions (token_hash, user_id, expires_at) values ('secret', '00000000-0000-4000-8000-000000000001', now());
    insert into organizations (id, name, category) values ('00000000-0000-4000-8000-000000000002', E'Tab\\tand\\nline', 'Dairy');
    insert into locations (id, org_id, name, is_default) values ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 'Main', true);
    insert into products (id, org_id, name, sku, unit, selling_price, stock, avg_cost) values ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', 'Milk', 'M', 'litre', 9007199254740993, 1.125, 33.3333);
    insert into location_stock values ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 1.125);
    insert into audit_logs (org_id, action, summary, changes) values ('00000000-0000-4000-8000-000000000002', 'x', 'y', '[{"before":1}]')`);
}, 60000);
afterAll(async () => { await run(main, `drop database if exists ${name} with (force)`); rmSync(dir, { recursive: true, force: true }); });

describe("backup and recovery", () => {
  it("brings back exactly what was lost, to the last digit", async () => {
    const before = await state(), file = path.join(dir, "one.gz");
    expect((await backup(url, file)).rows).toBe(6);
    await run(url, `update products set stock = 0; delete from organizations; insert into users (name, email, password_hash) values ('Later', 'l@x.test', 'h')`);
    expect(await state()).not.toEqual(before);
    await restore(url, file);
    expect(await state()).toEqual(before);
    expect(await run(url, "select email from users")).toEqual([{ email: "a@x.test" }]);
    expect(await run(url, "select 1 from sessions")).toEqual([]);
  });
  it("changes nothing if the file is wrong or damaged", async () => {
    const before = await state(), bad = (n: string, text: string) => { const f = path.join(dir, n); writeFileSync(f, gzipSync(text)); return f; };
    await expect(restore(url, bad("a.gz", "hello\n"))).rejects.toThrow("isn't a VyaparFlow backup");
    await expect(restore(url, bad("b.gz", '{"format":"vyaparflow-backup","schema":999}\n'))).rejects.toThrow("different version");
    const v = Number((await run(url, "select count(*) as n from drizzle.__drizzle_migrations"))[0].n);
    await expect(restore(url, bad("c.gz", `{"format":"vyaparflow-backup","schema":${v}}\nusers\t{"id":"nope"}\n`))).rejects.toThrow();
    const whole = path.join(dir, "whole.gz"); await backup(url, whole);
    const bytes = readFileSync(whole), cut = path.join(dir, "cut.gz"), plain = path.join(dir, "plain.gz");
    writeFileSync(cut, bytes.subarray(0, bytes.length - 40)); writeFileSync(plain, "not compressed");
    await expect(restore(url, cut)).rejects.toThrow();
    await expect(restore(url, plain)).rejects.toThrow();
    await expect(restore(url, path.join(dir, "missing.gz"))).rejects.toThrow();
    expect(await state()).toEqual(before);
  });
  it("brings back every row of a large shop, every time", async () => {
    await run(url, "insert into expenses (org_id, category, amount, method, date, description) select '00000000-0000-4000-8000-000000000002', 'Rent', g, 'cash', '2026-01-01', repeat('દૂધ ', 40) from generate_series(1, 4000) g");
    const file = path.join(dir, "large.gz"), saved = await backup(url, file);
    for (let i = 0; i < 5; i++) expect((await restore(url, file)).rows).toBe(saved.rows);
    expect((await run(url, "select count(*)::int as n, sum(amount)::int as s from expenses"))[0]).toEqual({ n: 4000, s: 8002000 });
  });
  it("keeps only the newest few", async () => {
    const d = path.join(dir, "many");
    for (let i = 0; i < 2; i++) { await backupAndPrune(url, d, 1); await new Promise((r) => setTimeout(r, 1100)); }
    expect(await listBackups(d)).toHaveLength(1);
  });
});
