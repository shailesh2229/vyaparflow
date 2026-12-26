// Starts everything: Postgres, migrations, sample data, API and web app.
// Set DATABASE_URL (in the shell or .env) to use your own Postgres instead of the bundled one.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { freePort, inUse, startPostgres } from "./postgres.mjs";

const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);
if (existsSync(".env")) process.loadEnvFile(".env");
const flag = (f) => process.argv.includes(f);

let postgres;
if (!process.env.DATABASE_URL) {
  const dir = path.join(root, ".data/postgres"), lock = path.join(dir, "postmaster.pid");
  if (existsSync(lock)) {
    // Line 4 of the lock file is the port. If nothing answers there, Postgres clears the stale lock itself.
    if (await inUse(Number(readFileSync(lock, "utf8").split("\n")[3]))) { console.error("VyaparFlow is already running in another window."); process.exit(1); }
  }
  if (flag("--reset")) rmSync(dir, { recursive: true, force: true });
  console.log("Starting Postgres…");
  postgres = await startPostgres({ dir, port: await freePort(5433), database: "vyapar" });
  process.env.DATABASE_URL = postgres.url;
} else if (flag("--reset")) { console.error("--reset only clears the bundled database, not the one in DATABASE_URL."); process.exit(1); }

if (!flag("--seed-only") && !flag("--reset")) for (const [port, name] of [[3000, "web app"], [4000, "API"]]) if (await inUse(port)) { console.error(`Port ${port} is busy, and the ${name} needs it. Close the program using it and try again.`); await postgres?.stop(); process.exit(1); }

const children = [];
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode ? null : new Promise((ok) => { c.once("exit", ok); setTimeout(ok, 5000); }))));
  await postgres?.stop();
  process.exit(code);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => void stop());

const tsx = path.join(root, "node_modules/.bin/tsx");
for (const step of ["migrate", "seed"]) {
  const r = spawnSync(tsx, [`src/db/${step}.ts`], { cwd: "apps/api", stdio: "inherit", env: process.env });
  if (r.status) await stop(1);
}
if (flag("--seed-only") || flag("--reset")) await stop();

const run = (cwd, cmd, args) => { const c = spawn(cmd, args, { cwd, stdio: "inherit", env: process.env }); c.on("exit", (code) => void stop(code ?? 0)); children.push(c); };
run("apps/api", tsx, ["watch", "--clear-screen=false", "src/server.ts"]);
run("apps/web", path.join(root, "node_modules/.bin/next"), ["dev", "-p", "3000"]);
