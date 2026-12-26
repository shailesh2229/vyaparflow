import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip, createGzip } from "node:zlib";
import pg from "pg";

/**
 * Full backups without pg_dump, which the bundled Postgres doesn't include.
 * One gzipped file: a header line, then every row as Postgres's own JSON, so bigints and decimals are never rounded by JavaScript.
 */
const FORMAT = "vyaparflow-backup";
/** Parents before children, so rows can be put back without switching off foreign keys. */
const TABLES = ["users", "sessions", "verification_tokens", "organizations", "memberships", "invitations", "products", "locations", "location_stock", "batches", "customers", "suppliers", "invoices", "invoice_items", "payments", "sales_returns", "sales_return_items", "purchases", "purchase_items", "purchase_receipts", "supplier_payments", "stock_transfers", "stock_movements", "expenses", "notifications", "notification_reads", "subscriptions", "subscription_payments", "webhook_events", "audit_logs", "jobs", "emails"];
/** Sign-in sessions and one-time links are secrets with a short life; people simply sign in again after a restore. */
const SKIP = new Set(["sessions", "verification_tokens"]);
type Header = { format: string; schema: number; createdAt: string };

const connect = async (url: string) => { const c = new pg.Client({ connectionString: url }); await c.connect(); return c; };
const schemaVersion = async (c: pg.Client) => Number((await c.query("select count(*) as n from drizzle.__drizzle_migrations")).rows[0].n);

export async function backup(url: string, file: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const c = await connect(url), counts: Record<string, number> = {};
  try {
    // One snapshot for every table: sales made while this runs are either fully in or fully out.
    await c.query("begin isolation level repeatable read read only");
    const { rows } = await c.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    const missing = rows.map((r) => r.table_name as string).filter((t) => !TABLES.includes(t));
    if (missing.length) throw new Error(`Add these tables to backup.ts first: ${missing.join(", ")}`);
    async function* lines() {
      yield `${JSON.stringify({ format: FORMAT, schema: await schemaVersion(c), createdAt: new Date().toISOString() } satisfies Header)}\n`;
      for (const table of TABLES) {
        if (SKIP.has(table)) continue;
        counts[table] = 0;
        await c.query(`declare rows no scroll cursor for select row_to_json(t)::text as j from "${table}" t`);
        for (;;) {
          const r = await c.query("fetch 1000 from rows");
          if (!r.rows.length) break;
          counts[table]! += r.rows.length;
          for (const x of r.rows) yield `${table}\t${x.j}\n`;
        }
        await c.query("close rows");
      }
    }
    // Written under a temporary name first, so a crash never leaves half a file that looks like a backup.
    await pipeline(Readable.from(lines()), createGzip(), createWriteStream(`${file}.part`, { mode: 0o600 }));
    await rename(`${file}.part`, file);
    return { file, rows: Object.values(counts).reduce((a, b) => a + b, 0), counts };
  } catch (e) { await rm(`${file}.part`, { force: true }); throw e; } finally { await c.end(); }
}

/**
 * One line at a time, and only when asked for the next. Node's readline starts reading at once and drops lines that
 * arrive while the caller is still waiting on the database, so it can't be used here.
 * A file that is cut short or isn't gzip fails instead of looking like a shorter backup.
 */
async function* linesOf(file: string) {
  const source = createReadStream(file), text = createGunzip();
  source.on("error", (e) => text.destroy(e));
  source.pipe(text).setEncoding("utf8");
  try {
    let rest = "";
    for await (const chunk of text) { const parts = (rest + chunk).split("\n"); rest = parts.pop()!; yield* parts; }
    if (rest) yield rest;
  } finally { source.destroy(); text.destroy(); }
}

/** Replaces everything in the database with the file's contents, in one transaction: it all works or nothing changes. */
export async function restore(url: string, file: string) {
  const c = await connect(url);
  let n = 0;
  try {
    let header: Header | null = null, table = "", rows: string[] = [];
    const flush = async () => { if (rows.length) await c.query(`insert into "${table}" select * from json_populate_recordset(null::"${table}", $1::json)`, [`[${rows.join(",")}]`]); n += rows.length; rows = []; };
    await c.query("begin");
    for await (const line of linesOf(file)) {
      if (!header) {
        try { header = JSON.parse(line) as Header; } catch { /* handled below */ }
        if (header?.format !== FORMAT) throw new Error("This isn't a VyaparFlow backup.");
        const v = await schemaVersion(c);
        if (header.schema !== v) throw new Error(`This backup was made by a different version (${header.schema}, this database is ${v}).`);
        await c.query(`truncate ${TABLES.map((t) => `"${t}"`).join(", ")} cascade`);
        continue;
      }
      const tab = line.indexOf("\t"), t = line.slice(0, tab);
      if (!TABLES.includes(t)) throw new Error("This backup is damaged.");
      if (t !== table || rows.length >= 500) { await flush(); table = t; }
      rows.push(line.slice(tab + 1));
    }
    if (!header) throw new Error("This backup is empty.");
    await flush();
    await c.query("commit");
    return { rows: n, createdAt: header.createdAt };
  } catch (e) { await c.query("rollback").catch(() => undefined); throw e; } finally { await c.end(); }
}

const NAME = /^vyaparflow-[\dTZ-]+\.ndjson\.gz$/;
export const backupName = (d = new Date()) => `vyaparflow-${d.toISOString().slice(0, 19).replaceAll(":", "-")}Z.ndjson.gz`;
export async function listBackups(dir: string) {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => NAME.test(n)).sort().reverse();
  return Promise.all(names.map(async (name) => { const s = await stat(path.join(dir, name)); return { name, size: s.size, createdAt: s.mtime.toISOString() }; }));
}
export async function backupAndPrune(url: string, dir: string, keep = 7) {
  const out = await backup(url, path.join(dir, backupName()));
  for (const old of (await listBackups(dir)).slice(keep)) await rm(path.join(dir, old.name), { force: true });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , cmd, file] = process.argv, { env } = await import("../env.ts");
  if (cmd === "backup") { const r = await backupAndPrune(env.DATABASE_URL, env.BACKUP_DIR); console.log(`Saved ${r.rows.toLocaleString("en-IN")} rows to ${r.file}`); }
  else if (cmd === "restore" && file) {
    const safety = await backup(env.DATABASE_URL, path.join(env.BACKUP_DIR, `before-restore-${backupName()}`));
    console.log(`What was there before is saved in ${safety.file}`);
    const r = await restore(env.DATABASE_URL, path.resolve(process.env.INIT_CWD ?? ".", file)); console.log(`Restored ${r.rows.toLocaleString("en-IN")} rows from ${r.createdAt}. Everyone needs to sign in again.`);
  }
  else { console.error("Usage: backup | restore <file>"); process.exit(1); }
}
