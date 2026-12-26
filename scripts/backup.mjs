// npm run db:backup, npm run db:restore -- <file>, and npm run operator -- <email>. Works whether or not the app is running.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { freePort, inUse, startPostgres } from "./postgres.mjs";

const root = path.resolve(import.meta.dirname, ".."), [cmd, ...rest] = process.argv.slice(2), file = rest.find((a) => !a.startsWith("--"));
if (cmd === "restore" && (!file || !existsSync(path.resolve(process.env.INIT_CWD ?? ".", file)))) { console.error("Say which backup to restore: npm run db:restore -- .data/backups/<file>"); process.exit(1); }
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));

let started, url = process.env.DATABASE_URL;
if (!url) {
  const dir = path.join(root, ".data/postgres"), lock = path.join(dir, "postmaster.pid"), port = existsSync(lock) ? Number(readFileSync(lock, "utf8").split("\n")[3]) : 0;
  if (port && (await inUse(port))) url = `postgres://vyapar:vyapar@localhost:${port}/vyapar`;
  else { started = await startPostgres({ dir, port: await freePort(5433), database: "vyapar" }); url = started.url; }
}
let ok = true;
if (cmd === "restore" && !rest.includes("--yes")) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  ok = (await ask.question(`This replaces everything in ${new URL(url).host}${new URL(url).pathname} with the backup. Type "restore" to go on: `)).trim() === "restore";
  ask.close();
  if (!ok) console.log("Nothing was changed.");
}
const r = ok ? spawnSync(path.join(root, "node_modules/.bin/tsx"), cmd === "operator" ? ["src/db/operator.ts", ...rest] : ["src/db/backup.ts", cmd, ...(file ? [file] : [])], { cwd: path.join(root, "apps/api"), stdio: "inherit", env: { ...process.env, DATABASE_URL: url, INIT_CWD: process.env.INIT_CWD ?? process.cwd() } }) : { status: 0 };
await started?.stop();
process.exitCode = r.status ?? 1;
