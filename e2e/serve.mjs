// Starts a separate copy of VyaparFlow for the browser tests: its own throwaway database, API on 4187, web on 3187.
// Both run in production mode, as they would on a server: no mail viewer, secure cookies, practice payments for sample shops only.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { freePort, startPostgres } from "../scripts/postgres.mjs";

const root = path.resolve(import.meta.dirname, ".."), bin = (n) => path.join(root, "node_modules/.bin", n), dir = mkdtempSync(path.join(tmpdir(), "vyapar-e2e-"));
const postgres = process.env.E2E_DATABASE_URL ? null : await startPostgres({ dir: path.join(dir, "pg"), port: await freePort(5533), database: "vyapar_e2e", persistent: false });
const env = { ...process.env, DATABASE_URL: process.env.E2E_DATABASE_URL ?? postgres.url, API_PORT: "4187", WEB_ORIGIN: "http://localhost:3187", API_URL: "http://localhost:4187", NEXT_PUBLIC_SOCKET_URL: "http://localhost:4187", DEMO_MODE: "true", AUTO_BACKUP: "off", BACKUP_DIR: path.join(dir, "backups"), NEXT_DIST_DIR: ".next-e2e.nosync", NEXT_TELEMETRY_DISABLED: "1", BILLING_WEBHOOK_SECRET: "e2e-only-webhook-secret", RAZORPAY_KEY_ID: undefined, RESEND_API_KEY: undefined, NEXT_PUBLIC_SUPPORT_EMAIL: "", NEXT_PUBLIC_GITHUB_URL: "", NEXT_PUBLIC_PORTFOLIO_URL: "" };
// The build folder ends in .nosync so that iCloud leaves it alone when the project sits on a synced Desktop.
const children = [];
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode ? null : new Promise((ok) => { c.once("exit", ok); setTimeout(ok, 4000); }))));
  await postgres?.stop();
  rmSync(dir, { recursive: true, force: true });
  process.exit(code);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => void stop());
const once = (cwd, cmd, args) => new Promise((ok) => { const c = spawn(cmd, args, { cwd: path.join(root, cwd), stdio: "inherit", env }); children.push(c); c.once("exit", ok); });

// The build doesn't need the database, so both get ready at the same time.
const [built, seeded] = await Promise.all([
  process.env.E2E_SKIP_BUILD ? 0 : once("apps/web", bin("next"), ["build"]),
  once("apps/api", bin("tsx"), ["src/db/migrate.ts"]).then((code) => code || once("apps/api", bin("tsx"), ["src/db/seed.ts"])),
]);
if (built || seeded) await stop(1);
for (const [cwd, cmd, args] of [["apps/api", bin("tsx"), ["src/server.ts"]], ["apps/web", bin("next"), ["start", "-p", "3187"]]]) { const c = spawn(cmd, args, { cwd: path.join(root, cwd), stdio: "inherit", env: { ...env, NODE_ENV: "production" } }); c.once("exit", (code) => void stop(code ?? 0)); children.push(c); }
